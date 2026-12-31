import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    URL_ATTACH_MODE,
    getUrlAttachments,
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
