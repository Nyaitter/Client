import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchProfileReactionPage } from '../js/modules/profileReactionSearch.js';

function stub(t, request) {
    const previous = globalThis.NyaitterClientInstance;
    globalThis.NyaitterClientInstance = { request };
    t.after(() => { globalThis.NyaitterClientInstance = previous; });
}

test('rejects malformed or non-advancing reaction search pages without extra requests', async t => {
    const base = { posts: [{ id: 4 }], has_more: false, next_cursor: null };
    const responses = [
        { ...base, posts: undefined }, { ...base, has_more: undefined },
        { ...base, next_cursor: 'extra' }, { ...base, has_more: true },
        { ...base, has_more: true, next_cursor: 'same' },
    ];
    const expectedRequests = responses.length;
    let requests = 0;
    stub(t, () => { requests++; return responses.shift(); });
    for (let i = 0; i < expectedRequests; i++) {
        await assert.rejects(fetchProfileReactionPage('likes', { userId: 1, scopedQuery: 'xyz' }, 20, 'same'), /Invalid profile reaction page/);
    }
    assert.equal(requests, expectedRequests);
});

for (const section of ['likes', 'stars']) {
    test(section + ' post search still accepts the existing contract', async t => {
        stub(t, () => ({ posts: [], has_more: false, next_cursor: null }));
        assert.deepEqual(await fetchProfileReactionPage(section, { userId: 1, scopedQuery: 'abc' }, 20, null),
            { rows: [], hasMore: false, nextCursor: null });
    });
}


test('ordinary reaction pages use the same opaque cursor and never fall back to offset rescans', async t => {
    const calls = [];
    stub(t, (method, path, { query }) => {
        calls.push({ method, path, query });
        return calls.length === 1
            ? { posts: [{ id: 10 }], has_more: true, next_cursor: 'opaque' }
            : { posts: [{ id: 23 }], has_more: false, next_cursor: null };
    });
    const first = await fetchProfileReactionPage('likes', { userId: 31 }, 20, null);
    assert.equal(first.nextCursor, 'opaque');
    assert.deepEqual(await fetchProfileReactionPage('likes', { userId: 31 }, 20, first.nextCursor),
        { rows: [{ id: 23 }], hasMore: false, nextCursor: null });
    assert.deepEqual(calls, [
        {method:'GET',path:'/users/31/likes',query:{q:'',limit:20,offset:0}},
        {method:'GET',path:'/users/31/likes',query:{q:'',limit:20,cursor:'opaque'}},
    ]);
});
