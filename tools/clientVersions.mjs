import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const CLIENT_VERSIONS_PATH = 'client-versions.json';
const MAX_TRACKED_VERSIONS = 50;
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

function commitDist(commit, cwd) {
    try {
        return git(['show', `${commit}:index.html`], cwd).match(BOOT_MODULE_PATTERN)?.[1] || '';
    } catch (_) {
        return '';
    }
}

// 履歴を古い順にたどり、ビルド (dist) が変わったコミットを1版として記録する。
export function collectClientVersions(cwd) {
    const branch = currentBranch(cwd);
    const log = git(['log', `--max-count=${MAX_TRACKED_VERSIONS}`, '--format=%H%x1f%cI%x1f%s', 'HEAD'], cwd);
    if (!log) return [];
    const commits = log.split('\n').map((line) => {
        const [commit, date, ...message] = line.split('\x1f');
        return { commit, date, message: message.join('\x1f').trim() };
    }).filter((entry) => /^[0-9a-f]{40}$/.test(entry.commit)).reverse();
    const versions = [];
    let previousDist = '';
    for (const entry of commits) {
        const dist = commitDist(entry.commit, cwd);
        if (!dist || dist === previousDist) continue;
        previousDist = dist;
        versions.push({
            commit: entry.commit,
            short: entry.commit.slice(0, 7),
            date: entry.date,
            branch,
            message: entry.message,
            dist,
        });
    }
    return versions.reverse();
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
