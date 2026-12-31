import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const CLIENT_VERSIONS_PATH = 'client-versions.json';
const MAX_TRACKED_VERSIONS = 50;
const TRACKED_BRANCHES = ['main', 'beta', 'dev'];
const BOOT_MODULE_PATTERN = /id="boot-module"\s+src="\.\/(dist\/[0-9a-f]{16})\/startup\.js"/;

function git(args, cwd) {
    return execFileSync('git', args, {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        maxBuffer: 32 * 1024 * 1024,
    }).trim();
}

function currentBranch(cwd) {
    try {
        const name = git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
        return name && name !== 'HEAD' ? name : 'main';
    } catch (_) {
        return 'main';
    }
}

const COMMIT_PATTERN = /^[0-9a-f]{40}$/;
const DIST_PATTERN = /^dist\/[0-9a-f]{16}$/;

export function shellAssetPriority(html) {
    const previous = new Set();
    for (const match of html.matchAll(/id="(?:shell-styles|boot-globals)"\s+(?:src|href)="\.\/([^"]+)"/g)) {
        previous.add(match[1]);
        previous.add(match[1] + '.map');
    }
    return (a, b) => Number(previous.has(b)) - Number(previous.has(a));
}

// Checkout timestamps are not publication order. Preserve locally available immutable
// releases and the pre-build HTML target before filling the minimum grace window.
export function retainedBuilds(current, previousByMtime, previousHtml, published, minimum) {
    const live = previousHtml.match(BOOT_MODULE_PATTERN)?.[1];
    const pins = new Set([live]);
    for (const entry of (Array.isArray(published) ? published : []).slice(0, MAX_TRACKED_VERSIONS)) {
        if (COMMIT_PATTERN.test(entry?.commit) && DIST_PATTERN.test(entry?.dist)) pins.add(entry.dist);
    }
    const kept = new Set([current, ...previousByMtime.filter(dir => pins.has(dir))]);
    for (const dir of previousByMtime) {
        if (kept.size >= 1 + minimum) break;
        kept.add(dir);
    }
    return kept;
}

function commitDist(commit, cwd) {
    try {
        const dist = git(['show', `${commit}:index.html`], cwd).match(BOOT_MODULE_PATTERN)?.[1] || '';
        if (!dist || git(['cat-file', '-t', `${commit}:${dist}/startup.js`], cwd) !== 'blob') return '';
        return dist;
    } catch (_) {
        return '';
    }
}

function committedVersions(cwd, shallow) {
    try {
        const saved = JSON.parse(git(['show', `HEAD:${CLIENT_VERSIONS_PATH}`], cwd));
        return (Array.isArray(saved.versions) ? saved.versions : []).filter(entry => {
            if (!entry || typeof entry.commit !== 'string' || !COMMIT_PATTERN.test(entry.commit)
                || entry.short !== entry.commit.slice(0, 7) || typeof entry.dist !== 'string' || !DIST_PATTERN.test(entry.dist)
                || typeof entry.date !== 'string' || !Number.isFinite(Date.parse(entry.date))
                || typeof entry.branch !== 'string' || !entry.branch
                || typeof entry.message !== 'string' || !entry.message) return false;
            try {
                git(['cat-file', '-e', `${entry.commit}^{commit}`], cwd);
            } catch (_) {
                // shallow取得で既に公開された履歴が見えない場合は、その記録を維持する。
                return shallow;
            }
            return commitDist(entry.commit, cwd) === entry.dist;
        });
    } catch (_) {
        return [];
    }
}

// index.htmlのdist変更を基準に1つのブランチの版を新しい順に数える。
function collectRefVersions(ref, branch, cwd) {
    const log = git(['log', '--format=%H%x1f%cI%x1f%s', ref, '--', 'index.html'], cwd);
    const entries = log.split('\n').map(line => {
        const [commit, date, ...message] = line.split('\x1f');
        return { commit, date, message: message.join('\x1f').trim() };
    }).filter(entry => COMMIT_PATTERN.test(entry.commit));
    const generated = new Map();
    let previous = null;
    const finishVersion = () => {
        if (previous && !generated.has(previous.dist)) generated.set(previous.dist, previous);
    };
    for (const entry of entries) {
        const dist = commitDist(entry.commit, cwd);
        if (!dist) continue;
        if (previous && previous.dist !== dist) {
            finishVersion();
            if (generated.size >= MAX_TRACKED_VERSIONS) break;
        }
        previous = { commit: entry.commit, short: entry.commit.slice(0, 7), date: entry.date, branch,
            message: entry.message, dist };
    }
    if (generated.size < MAX_TRACKED_VERSIONS) finishVersion();
    return generated;
}

function resolveTrackedRef(name, current, cwd) {
    if (name === current) return 'HEAD';
    for (const ref of [`refs/heads/${name}`, `refs/remotes/origin/${name}`]) {
        try {
            git(['rev-parse', '--verify', '--quiet', ref], cwd);
            return ref;
        } catch (_) {}
    }
    return '';
}

// index.htmlのdist変更を基準に数える。metadata-only commitは新しい版ではない。
// main / beta / dev の各ブランチにある版を集め、複数のブランチにある版は branches を持つ。
export function collectClientVersions(cwd) {
    const current = currentBranch(cwd);
    const running = commitDist('HEAD', cwd);
    if (!running) return [];
    const branchNames = [...TRACKED_BRANCHES];
    if (!branchNames.includes(current)) branchNames.push(current);
    const generated = new Map();
    let headVersions = null;
    for (const branch of branchNames) {
        const ref = resolveTrackedRef(branch, current, cwd);
        if (!ref) continue;
        const versions = collectRefVersions(ref, branch, cwd);
        if (ref === 'HEAD') headVersions = versions;
        for (const entry of versions.values()) {
            const known = generated.get(entry.dist);
            if (!known) {
                generated.set(entry.dist, { ...entry });
                continue;
            }
            const branches = [...(Array.isArray(known.branches) ? known.branches : [known.branch])];
            if (!branches.includes(branch)) branches.push(branch);
            if (branches.length > 1) known.branches = branches;
        }
    }
    if (!headVersions) return [];
    const shallow = git(['rev-parse', '--is-shallow-repository'], cwd) === 'true';
    const currentBuild = headVersions.get(running);
    // 完全履歴のsourceを優先。shallow境界では以前公開した正規sourceを維持する。
    for (const entry of committedVersions(cwd, shallow)) {
        const known = generated.get(entry.dist);
        if (!known || (shallow && Date.parse(entry.date) <= Date.parse(known.date))) {
            generated.set(entry.dist, entry);
        }
    }
    if (!generated.has(running) && currentBuild) {
        // 以前のビルドへ戻した場合は、実際に現在の版を指定したコミットを入れる。
        generated.set(running, currentBuild);
    }
    if (!generated.has(running)) return [];
    return [...generated.values()]
        .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
        .slice(0, MAX_TRACKED_VERSIONS);
}

export function writeClientVersions(cwd) {
    try {
        const versions = collectClientVersions(cwd);
        if (!versions.length) return null;
        const content = `${JSON.stringify({ versions }, null, 2)}\n`;
        const path = join(cwd, CLIENT_VERSIONS_PATH);
        if (existsSync(path) && readFileSync(path, 'utf8') === content) {
            return { path, content, changed: false };
        }
        writeFileSync(path, content);
        return { path, content, changed: true };
    } catch (_) {
        return null;
    }
}
