import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    URL_ATTACH_MODE,
    getUrlAttachments,
    postTextWithoutUrlAttachments,
    serializePostUrlAttachments,
    urlAttachmentSource,
} from '../js/utils/urlAttachment.js';

test('plain composition and links keep their URL attachment serialization', () => {
    const plain = '日本語と絵文字 🐈\n[attach=image /]';
    assert.deepEqual(getUrlAttachments(plain), []);
    assert.equal(serializePostUrlAttachments(plain), plain);
    const linked = plain + '\nhttps://example.com/';
    assert.equal(serializePostUrlAttachments(linked), URL_ATTACH_MODE + linked);
});

test('encoded URL cards are recognized outside fenced code', () => {
    const card = urlAttachmentSource('https://example.com/', false);
    assert.equal(getUrlAttachments(card)[0].url, 'https://example.com/');
    assert.equal(serializePostUrlAttachments(card), URL_ATTACH_MODE + card);
    assert.deepEqual(getUrlAttachments('~~~\ntext\n~~~'), []);
    const fenced = '```\n' + card + '\n```';
    assert.deepEqual(getUrlAttachments(fenced), []);
    assert.equal(serializePostUrlAttachments(fenced), fenced);
});

test('カードの行だけを取り除き、空行、改行コード、コードブロックを保つ', () => {
    const card = urlAttachmentSource('https://example.com/');
    const text = postTextWithoutUrlAttachments;
    assert.equal(text(URL_ATTACH_MODE + '本文'), '本文');
    assert.equal(text(card + '\n' + card), '');
    assert.equal(text('前\n\n' + card + '\n' + card + '\n後\n'), '前\n\n後\n');
    assert.equal(text('前\n' + card + '\n' + card), '前');
    assert.equal(text('前\r\n' + card + '\r\n後'), '前\r\n後');
    const code = '```\n' + card + '\n```';
    assert.equal(text(code + '\n' + card), code);
    assert.equal(text(null), '');
});
