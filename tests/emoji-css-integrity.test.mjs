import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import bundles from '../tools/stylesheetBundles.mjs';

test('vendored EmojiOne CSS preserves the pinned source and cascade order', () => {
    const css = readFileSync(new URL('../css/emojione-4.0.0.css', import.meta.url));
    assert.equal(createHash('sha384').update(css).digest('base64'),
        '+JoywCPFwbtS2KrNLFu8EJHK+r5KPfqww25+fIBceLuhRk4muZy4TZR/4gXrk3qX');
    const emoji = bundles.shell.indexOf('emojione-4.0.0');
    assert.ok(emoji >= 0 && emoji < bundles.shell.indexOf('core'));
});
