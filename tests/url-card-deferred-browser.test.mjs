import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

for (const mobile of [true,false]) {
    test(`unreached url cards wait without delaying a visible card (${mobile?'mobile':'desktop'})`, async t => {
        const posts = makePosts(16).map((p,i)=>({...p,community_notes:[],content:'行を含む投稿本文。\n'.repeat(16)+'https://example.com/card/'+i,translation_noop_language:'ja'}));
        const calls=[];
        const c=await openClient({mobile,posts,onApi:async({api,url,json})=>{
            if(api==='/url-cards'){
                const target=new URL(url.searchParams.get('url'));
                calls.push(target.pathname);
                await json({card:{type:'link',title:'Preview '+target.pathname,url:target.href,hostname:target.hostname}});
                return true;
            }
            return false;
        }});
        t.after(c.close);
        const first=c.page.locator('#timeline > .post[data-post-id="100"]');
        const last=c.page.locator('#timeline > .post[data-post-id="115"]');
        await last.waitFor({state:'attached'});
        await first.locator('.url-card').waitFor({state:'attached'});
        assert.ok(await last.evaluate(e=>e.getBoundingClientRect().top>innerHeight+160));
        assert.equal(await last.locator('.url-card-skeleton').count(),1);
        assert.ok(!calls.includes('/card/15'));
        const before=calls.length;
        assert.ok(before<16);
        await last.scrollIntoViewIfNeeded();
        await last.locator('.url-card').waitFor({state:'attached'});
        assert.equal(await last.locator('.url-card').getAttribute('href'),'https://example.com/card/15');
        assert.equal(calls.filter(p=>p==='/card/15').length,1);
        assert.ok(calls.length<16);
        assert.deepEqual(c.errors,[]);
    });
}

test('URL card discovery parses each candidate once and keeps canonical URLs and body offsets', async t => {
    const client = await openClient();
    t.after(client.close);
    const result = await client.page.evaluate(async () => {
        const { getUrlCardOccurrences, getUrlCardTargets } = await import('/js/modules/urlCard.js');
        const first = 'https://EXAMPLE.com:443/old/../article?x=1&amp;y=2';
        const second = 'https://EXAMPLE.org';
        const content = [
            '`https://example.com/inline-code`',
            '```\nhttps://example.com/fenced-code\n```',
            '<https://example.com/no-preview>',
            'https://viewer:secret@example.com/private',
            'https://example.com/encoded%0Acontrol',
            first,
            second,
            first,
        ].join('\n');

        const NativeURL = globalThis.URL;
        let parses = 0;
        globalThis.URL = new Proxy(NativeURL, {
            construct(target, args, newTarget) {
                parses += 1;
                return Reflect.construct(target, args, newTarget);
            },
        });
        try {
            const occurrences = getUrlCardOccurrences(content).map(({ url, start, end }) => ({
                url, start, end, source: content.slice(start, end),
            }));
            const occurrenceParses = parses;
            parses = 0;
            const targets = getUrlCardTargets(content);
            return { occurrences, occurrenceParses, targets, targetParses: parses };
        } finally {
            globalThis.URL = NativeURL;
        }
    });

    assert.deepEqual(result.occurrences, [
        { url: 'https://example.com/article?x=1&y=2', start: 187, end: 237, source: 'https://EXAMPLE.com:443/old/../article?x=1&amp;y=2' },
        { url: 'https://example.org/', start: 238, end: 257, source: 'https://EXAMPLE.org' },
        { url: 'https://example.com/article?x=1&y=2', start: 258, end: 308, source: 'https://EXAMPLE.com:443/old/../article?x=1&amp;y=2' },
    ]);
    assert.deepEqual(result.targets, result.occurrences.map(({ url }) => url));
    // The encoded control character is rejected before parsing.
    assert.equal(result.occurrenceParses, 4);
    assert.equal(result.targetParses, 4);
    assert.deepEqual(client.errors, []);
});
