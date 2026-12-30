import assert from 'node:assert/strict';
import { test } from 'node:test';
import { needsEmojiRenderer } from '../js/utils/emojiRendering.js';

test('Twemoji設定では絵文字を含む本文を絵文字レンダラーへ回す', () => {
    assert.equal(needsEmojiRenderer('🖕', 'twemoji'), true);
    assert.equal(needsEmojiRenderer('てすと🖕', 'twemoji'), true);
    assert.equal(needsEmojiRenderer('**太字** 🖕', 'twemoji'), true);
    assert.equal(needsEmojiRenderer('[color=red]赤🖕[/color]', 'twemoji'), true);
    assert.equal(needsEmojiRenderer('[リンク](https://example.com) 🖕', 'twemoji'), true);
    assert.equal(needsEmojiRenderer('1️⃣', 'twemoji'), true);
    assert.equal(needsEmojiRenderer('👨‍👩‍👧', 'twemoji'), true);
    assert.equal(needsEmojiRenderer('☀', 'twemoji'), true);
});

test('絵文字を含まない本文は高速表示のままでよい', () => {
    assert.equal(needsEmojiRenderer('通常の本文です。', 'twemoji'), false);
    assert.equal(needsEmojiRenderer('**太字** と [リンク](https://example.com)', 'twemoji'), false);
    assert.equal(needsEmojiRenderer('12:30 に会おう', 'twemoji'), false);
    assert.equal(needsEmojiRenderer('', 'twemoji'), false);
    assert.equal(needsEmojiRenderer(null, 'twemoji'), false);
    assert.equal(needsEmojiRenderer(undefined, 'twemoji'), false);
});

test('設定が未指定なら既定のTwemojiとして扱う', () => {
    assert.equal(needsEmojiRenderer('🖕'), true);
    assert.equal(needsEmojiRenderer('🖕', ''), true);
    assert.equal(needsEmojiRenderer('通常の本文です。'), false);
});

test('OS標準（default）は絵文字を変換しないため高速表示のまま', () => {
    assert.equal(needsEmojiRenderer('🖕', 'default'), false);
    assert.equal(needsEmojiRenderer('てすと🖕 :smile:', 'default'), false);
});

test('Emoji One設定はUnicode絵文字とショートコードの両方でレンダラーへ回す', () => {
    assert.equal(needsEmojiRenderer('🖕', 'emojione'), true);
    assert.equal(needsEmojiRenderer('てすと :smile:', 'emojione'), true);
    assert.equal(needsEmojiRenderer(':+1:', 'emojione'), true);
    assert.equal(needsEmojiRenderer('通常の本文です。', 'emojione'), false);
    assert.equal(needsEmojiRenderer(':smile:', 'twemoji'), false);
});
