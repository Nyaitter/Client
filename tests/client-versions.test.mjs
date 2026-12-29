import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { collectClientVersions } from '../tools/clientVersions.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const versionsDoc = JSON.parse(await readFile(join(ROOT, 'client-versions.json'), 'utf8'));
const indexHtml = await readFile(join(ROOT, 'index.html'), 'utf8');

test('client-versions.json tracks commit, date, branch, message and dist for each version', () => {
    assert.ok(Array.isArray(versionsDoc.versions) && versionsDoc.versions.length > 0);
    const commits = new Set();
    const dists = new Set();
    let previousTime = Infinity;
    for (const entry of versionsDoc.versions) {
        assert.match(entry.commit, /^[0-9a-f]{40}$/);
        assert.equal(entry.short, entry.commit.slice(0, 7));
        const time = new Date(entry.date).getTime();
        assert.ok(!Number.isNaN(time), entry.date);
        assert.ok(time <= previousTime, `sorted newest first: ${entry.short}`);
        previousTime = time;
        assert.equal(entry.branch, 'main');
        assert.ok(entry.message.length > 0, entry.short);
        assert.match(entry.dist, /^dist\/[0-9a-f]{16}$/);
        assert.ok(!commits.has(entry.commit));
        assert.ok(!dists.has(entry.dist));
        commits.add(entry.commit);
        dists.add(entry.dist);
    }
    const runningDist = indexHtml.match(/id="boot-module" src="\.\/(dist\/[0-9a-f]{16})\/startup\.js"/)?.[1];
    assert.equal(versionsDoc.versions[0].dist, runningDist);
});

test('collectClientVersions keeps one version per build and uses the commit that built it', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'nyaitter-versions-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args], { stdio: 'pipe' });
    const commit = (message, dist) => {
        writeFileSync(join(dir, 'index.html'), `<script type="module" id="boot-module" src="./${dist}/startup.js"></script>\n`);
        git('add', '.');
        git('commit', '-q', '--allow-empty', '-m', message);
    };
    git('init', '-q');
    git('checkout', '-q', '-b', 'main');
    commit('最初の版', 'dist/1111111111111111');
    git('commit', '-q', '--allow-empty', '-m', '記録だけの更新');
    commit('次の版', 'dist/2222222222222222');
    commit('次の版の追記', 'dist/2222222222222222');
    const versions = collectClientVersions(dir);
    assert.equal(versions.length, 2);
    assert.equal(versions[0].message, '次の版');
    assert.equal(versions[0].dist, 'dist/2222222222222222');
    assert.equal(versions[0].branch, 'main');
    assert.equal(versions[1].message, '最初の版');
    const commits = git('log', '--reverse', '--format=%H').toString('utf8').trim().split('\n');
    assert.equal(commits.length, 4);
    assert.equal(versions[1].commit, commits[0]);
    assert.equal(versions[0].commit, commits[2]);
});
