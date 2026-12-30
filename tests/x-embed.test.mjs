import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseXPostUrl, normalizeXEmbedBridgeUrl } from '../js/utils/xEmbedUrl.js';

test('X status URLs are exact host and bounded decimal ID, without tracking', () => {
    assert.deepEqual(parseXPostUrl('https://twitter.com/jack/status/20?s=20#foo'), {
        id:'20', handle:'jack', url:'https://x.com/jack/status/20',
    });
    assert.deepEqual(parseXPostUrl('https://x.com/i/web/status/20/photo/1'), {
        id:'20',handle:'',url:'https://x.com/i/status/20',
    });
    for (const u of ['http://x.com/jack/status/20','https://x.com.evil.test/jack/status/20','https://x.com@evil.test/jack/status/20',
        'https://evil@x.com/jack/status/20','https://x.com:9443/jack/status/20','https://x.com/jack/status/0',
        'https://x.com/jack/status/99999999999999999999','https://x.com/jack/status/20/other','https://x.com/jack/status/%32%30',
        'https://x.com/jack/status/20evil','https://x.com/jack']) assert.equal(parseXPostUrl(u),null,u);
});

test('bridge is only an exact different HTTPS CDN path',()=>{
    const origin='https://client.example.test';
    const bridge='https://cdn.example.test/example/client/latest/x-embed/';
    assert.equal(normalizeXEmbedBridgeUrl(bridge,origin).origin,'https://cdn.example.test');
    for(const u of ['https://cdn.example.test','http://cdn.example.test/example/client/latest/x-embed/','https://cdn.example.test/path',
        'https://cdn.example.test/x-embed','https://cdn.example.test/example/client/latest/x-embed/?id=20','https://cdn.example.test/example/client/latest/x-embed/#id',
        'https://cdn.example.test@evil.test/example/client/latest/x-embed/','https://cdn.example.test:8443/example/client/latest/x-embed/',
        'https://client.example.test/example/client/latest/x-embed/','https://cdn.example.test/%78-embed/','https://cdn.example.test/example/client/latest/x-embed/../x-embed/'])
        assert.equal(normalizeXEmbedBridgeUrl(u,origin),null,u);
});
