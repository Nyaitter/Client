import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { collectClientVersions } from '../tools/clientVersions.mjs';
import { entryBranches, latestForBranch } from '../client-version-policy.js';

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
        assert.ok(['main', 'beta', 'dev'].includes(entry.branch), entry.short);
        if (entry.branches !== undefined) {
            assert.ok(Array.isArray(entry.branches) && entry.branches.includes(entry.branch), entry.short);
            assert.equal(new Set(entry.branches).size, entry.branches.length, entry.short);
        }
        assert.ok(entry.message.length > 0, entry.short);
        assert.match(entry.dist, /^dist\/[0-9a-f]{16}$/);
        assert.ok(!commits.has(entry.commit));
        assert.ok(!dists.has(entry.dist));
        commits.add(entry.commit);
        dists.add(entry.dist);
    }
    const runningDist = indexHtml.match(/id="boot-module" src="\.\/(dist\/[0-9a-f]{16})\/startup\.js"/)?.[1];
    assert.equal(latestForBranch(versionsDoc.versions, 'main').dist, runningDist);
});

test('collectClientVersions keeps one version per build and uses the commit that built it', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'nyaitter-versions-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args], { stdio: 'pipe' });
    const commit = (message, dist) => {
        writeFileSync(join(dir, 'index.html'), `<script type="module" id="boot-module" src="./${dist}/startup.js"></script>\n`);
        mkdirSync(join(dir, dist), { recursive: true });
        writeFileSync(join(dir, dist, 'startup.js'), 'export const fixture = ' + JSON.stringify(dist));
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


test('50 generations are counted independently of metadata-only commits; saved source entries survive a shallow checkout', t => {
    const dir=mkdtempSync(join(tmpdir(),'nyaitter-generation-'));
    const mirror=mkdtempSync(join(tmpdir(),'nyaitter-generation-mirror-'));
    t.after(()=>{rmSync(dir,{recursive:true,force:true});rmSync(mirror,{recursive:true,force:true});});
    let date=0;
    const git=(...args)=>execFileSync('git',['-C',dir,'-c','user.name=Fixture','-c','user.email=fixture@example.test',...args],{
        stdio:'pipe',env:{...process.env,GIT_COMMITTER_DATE:new Date(Date.UTC(2026,0,1,0,0,date)).toISOString(),
            GIT_AUTHOR_DATE:new Date(Date.UTC(2026,0,1,0,0,date++)).toISOString()},
    });
    function build(n) {
        const dist='dist/'+String(n).padStart(16,'0');
        mkdirSync(join(dir,dist),{recursive:true});
        writeFileSync(join(dir,dist,'startup.js'),`export const fixture = ${n};`);
        writeFileSync(join(dir,'index.html'),`<script type="module" id="boot-module" src="./${dist}/startup.js"></script>`);
        git('add','.');git('commit','-qm','build '+n);
    }
    git('init','-q');git('checkout','-q','-b','main');
    for(let n=1;n<=55;n++)build(n);
    // More than 50 commits that do not change the build must not replace
    // the true source commit or shrink the number of recorded generations.
    for(let i=0;i<54;i++)git('commit','-q','--allow-empty','-m','metadata '+i);
    const versions=collectClientVersions(dir);
    assert.equal(versions.length,50);
    assert.equal(versions[0].message,'build 55');
    assert.equal(versions.at(-1).message,'build 6');
    assert.equal(new Set(versions.map(v=>v.dist)).size,50);
    // Explicit version selection addresses the historical commit + its own build.
    const picked=versions.at(-1);
    assert.match(git('show',picked.commit+':index.html').toString(),new RegExp(picked.dist+'/startup.js'));
    assert.equal(git('show',picked.commit+':'+picked.dist+'/startup.js').toString(),'export const fixture = 6;');
    const invalid={...versions[0],dist:'dist/9999999999999999'};
    writeFileSync(join(dir,'client-versions.json'),JSON.stringify({versions:[invalid,...versions]}));
    git('add','client-versions.json');git('commit','-qm','stored metadata');
    assert.deepEqual(collectClientVersions(dir), versions);
    execFileSync('git',['clone','--depth=1','--quiet','file://'+dir,mirror],{stdio:'pipe'});
    // The invalid entry is locally verifiable before publication; store only the
    // validated history on the repository before relying on a shallow mirror.
    writeFileSync(join(dir,'client-versions.json'),JSON.stringify({versions}));
    git('add','client-versions.json');git('commit','-qm','validated metadata');
    execFileSync('git',['-C',mirror,'fetch','--depth=1','--quiet','origin','main'],{stdio:'pipe'});
    execFileSync('git',['-C',mirror,'checkout','--quiet','--detach','FETCH_HEAD'],{stdio:'pipe'});
    assert.deepEqual(collectClientVersions(mirror),versions);
    build(56);
    execFileSync('git',['-C',mirror,'fetch','--depth=2','--quiet','origin','main'],{stdio:'pipe'});
    execFileSync('git',['-C',mirror,'checkout','--quiet','--detach','FETCH_HEAD'],{stdio:'pipe'});
    const next=collectClientVersions(mirror);
    assert.equal(next.length,50);
    assert.equal(next[0].message,'build 56');
    assert.equal(next[1].commit,versions[0].commit);
    assert.equal(next.at(-1).message,'build 7');
    writeFileSync(join(dir,'index.html'),'<script id="boot-module" src="./dist/9999999999999999/startup.js"></script>');
    git('add','index.html');git('commit','-qm','broken reference');
    assert.deepEqual(collectClientVersions(dir),[]);
});

test('collectClientVersions gathers main, beta and dev branch versions and resolves each branch latest', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'nyaitter-branches-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    let clock = 0;
    const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args], {
        stdio: 'pipe',
        env: { ...process.env,
            GIT_COMMITTER_DATE: new Date(Date.UTC(2026, 0, 1, 0, 0, clock)).toISOString(),
            GIT_AUTHOR_DATE: new Date(Date.UTC(2026, 0, 1, 0, 0, clock++)).toISOString() },
    });
    const commit = (message, dist) => {
        writeFileSync(join(dir, 'index.html'), `<script type="module" id="boot-module" src="./${dist}/startup.js"></script>\n`);
        mkdirSync(join(dir, dist), { recursive: true });
        writeFileSync(join(dir, dist, 'startup.js'), 'export const fixture = ' + JSON.stringify(dist));
        git('add', '.');
        git('commit', '-q', '--allow-empty', '-m', message);
    };
    git('init', '-q');
    git('checkout', '-q', '-b', 'main');
    commit('main v1', 'dist/1111111111111111');
    commit('main v2', 'dist/2222222222222222');
    git('checkout', '-q', '-b', 'beta');
    commit('beta v3', 'dist/3333333333333333');
    git('checkout', '-q', '-b', 'dev');
    commit('dev v4', 'dist/4444444444444444');
    git('checkout', '-q', 'main');

    const versions = collectClientVersions(dir);
    assert.deepEqual(versions.map(v => v.message), ['dev v4', 'beta v3', 'main v2', 'main v1']);
    assert.deepEqual(versions.map(v => v.branch), ['dev', 'beta', 'main', 'main']);
    assert.deepEqual(entryBranches(versions.find(v => v.message === 'main v2')), ['main', 'beta', 'dev']);
    assert.deepEqual(entryBranches(versions.find(v => v.message === 'beta v3')), ['beta', 'dev']);
    assert.deepEqual(entryBranches(versions.find(v => v.message === 'dev v4')), ['dev']);
    assert.equal(latestForBranch(versions, 'main').message, 'main v2');
    assert.equal(latestForBranch(versions, 'beta').message, 'beta v3');
    assert.equal(latestForBranch(versions, 'dev').message, 'dev v4');
    assert.equal(entryBranches(versions.find(v => v.message === 'main v1')).join(','), 'main,beta,dev');
    assert.equal(latestForBranch(versions, 'unknown'), versions.find(v => v.message === 'main v2'));

    const mainOnly = versions.filter(v => v.branch === 'main').map(({ branches, ...rest }) => rest);
    assert.equal(latestForBranch(mainOnly, 'main').message, 'main v2');
    assert.equal(latestForBranch(mainOnly, 'beta'), undefined);
    assert.equal(latestForBranch([], 'beta'), undefined);
});
