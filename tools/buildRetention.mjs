import { execFileSync } from 'node:child_process';

const BOOT_MODULE_PATTERN = /id="boot-module"\s+src="\.\/(dist\/[0-9a-f]{16})\/startup\.js"/;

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
export function retainedGitBuilds(cwd) {
    const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore','pipe','ignore'] }).trim();
    try {
        // A shallow checkout cannot establish that a tracked build is unreferenced.
        if (git('rev-parse','--is-shallow-repository') === 'true')
            return new Set(git('ls-files','dist/*/startup.js').split('\n').filter(Boolean).map(path=>path.replace(/\/startup\.js$/, '')));
        const commits = git('log','-100','--format=%H','--','index.html').split('\n').filter(Boolean);
        const dist = new Set();
        for (const commit of commits) {
            const path = git('show',commit+':index.html').match(BOOT_MODULE_PATTERN)?.[1];
            if (path) dist.add(path);
            if (dist.size >= 50) break;
        }
        return dist;
    } catch (_) { return new Set(); }
}

export function retainedBuilds(current, previousByMtime, previousHtml, minimum, published = new Set()) {
    const live = previousHtml.match(BOOT_MODULE_PATTERN)?.[1];
    const kept = new Set([current, ...previousByMtime.filter(dir => dir === live || published.has(dir))]);
    for (const dir of previousByMtime) {
        if (kept.size >= 1 + minimum) break;
        kept.add(dir);
    }
    return kept;
}

