import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchProfileSearchPage } from '../js/modules/scopedListSearch.js';

function stub(t, request) {
    const previous = globalThis.NyaitterClientInstance;
    globalThis.NyaitterClientInstance = { request };
    t.after(() => { globalThis.NyaitterClientInstance = previous; });
}

for (const section of ['following', 'followers', 'friends']) {
    test(section + ' search uses its scoped API for both pages', async t => {
        const signal = new AbortController().signal;
        const options = { userId: 0, scopedQuery: '#0000', signal };
        const requests = [];
        const next = 'opaque/next+';
        stub(t, (...args) => {
            requests.push(args);
            const first = requests.length === 1;
            return { [section]: first ? [{ id: 0 }] : [], search_applied: true,
                has_more: first, next_cursor: first ? next : null };
        });
        assert.deepEqual(await fetchProfileSearchPage(section, options, 20, null),
            { rows: [{ id: 0 }], hasMore: true, nextCursor: next });
        assert.deepEqual(await fetchProfileSearchPage(section, options, 20, next),
            { rows: [], hasMore: false, nextCursor: null });
        assert.deepEqual(requests, [
            ['GET', '/users/0/' + section, { query: { q: '#0000', limit: 20, offset: 0 }, signal }],
            ['GET', '/users/0/' + section, { query: { q: '#0000', limit: 20, cursor: next }, signal }],
        ]);
    });
}

test('rejects old unfiltered, malformed or non-advancing pages without extra requests', async t => {
    const base = { following: [{ id: 4 }], search_applied: true, has_more: false, next_cursor: null };
    const responses = [
        { ...base, search_applied: undefined }, { ...base, search_applied: false },
        { ...base, following: undefined }, { ...base, has_more: undefined },
        { ...base, next_cursor: 'extra' }, { ...base, has_more: true },
        { ...base, has_more: true, next_cursor: 'same' },
    ];
    const expectedRequests = responses.length;
    let requests = 0;
    stub(t, () => { requests++; return responses.shift(); });
    for (let i = 0; i < expectedRequests; i++) {
        await assert.rejects(fetchProfileSearchPage('following', { userId: 1, scopedQuery: 'xyz' }, 20, 'same'), /Invalid profile search page/);
    }
    assert.equal(requests, expectedRequests);
});

for (const section of ['likes', 'stars']) {
    test(section + ' post search still accepts the existing contract', async t => {
        stub(t, () => ({ posts: [], has_more: false, next_cursor: null }));
        assert.deepEqual(await fetchProfileSearchPage(section, { userId: 1, scopedQuery: 'abc' }, 20, null),
            { rows: [], hasMore: false, nextCursor: null });
    });
}
