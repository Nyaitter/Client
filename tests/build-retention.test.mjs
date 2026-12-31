import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retainedBuilds, shellAssetPriority } from '../tools/buildRetention.mjs';

const dir = n => 'dist/' + String(n).padStart(16, '0');
const html = n => '<script id="boot-module" src="./' + dir(n) + '/startup.js"></script>';
test('a checkout with misleading timestamps keeps the previous boot and grace window', () => {
    const previous = [1, 2, 3, 4, 5].map(dir);
    assert.deepEqual(retainedBuilds(dir(6), previous, html(5), 2),
        new Set([6, 5, 1].map(dir)));
});

test('a rebuild already named by the HTML still keeps two previous builds', () => {
    assert.deepEqual(retainedBuilds(dir(6), [4, 5].map(dir), html(6), 2),
        new Set([6, 4, 5].map(dir)));
});

test('both halves of the previous boot and shell stylesheet survive misleading timestamps', () => {
    const html = '<link id="shell-styles" href="./css/old.min.css"><script id="boot-globals" src="./old.js"></script>';
    const priority = shellAssetPriority(html);
    assert.deepEqual(['new.js','old.js.map','old.js'].sort(priority).slice(0, 2), ['old.js.map','old.js']);
    assert.equal(['css/new.min.css','css/old.min.css'].sort(priority)[0], 'css/old.min.css');
});
