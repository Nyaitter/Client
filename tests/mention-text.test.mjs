import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeMentionsWithResolvers, scanMentionOccurrences } from '../js/modules/mentionText.js';

test('複数の宛先を置換しても引用やリンクと未解決の宛先を維持する', () => {
    const untouched = ['https://example.invalid/@one', '\\@one', '`@one`', '\n```\n@one\n```\n', '@missing', '@@one', '@#42', '##42'].join(' ');
    const prefix = '🌸'.repeat(1000);
    const text = prefix + ' @one ' + untouched + ' #42 @one#12 @one#42';
    const result = normalizeMentionsWithResolvers(text, name => name === 'one' ? 12 : undefined, id => id === 42);
    assert.equal(result, prefix + ' @12 ' + untouched + ' @42 @12 @one#42');
    assert.deepEqual(scanMentionOccurrences(prefix), []);
});
