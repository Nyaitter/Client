import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient, postRoutes } from './support/client-harness.mjs';

for (const engine of ['chromium', 'webkit']) {
  test(`stale related cursor restarts once without losing replies or duplicating rows: ${engine}`, async t => {
    const [root, reply, oldRow, fresh, last] = makePosts(5);
    const requests = [];
    const common = postRoutes(new Map([[String(root.id), root]]));
    let allowRetry = false;
    const ctx = await openClient({ engine, height: 1000, initialHash: '#post/' + root.id, onApi: async args => {
      const {api, url, json, route} = args;
      if (api === '/posts/' + root.id + '/replies') return json({ replies:[reply], has_more:false }), true;
      if (api === '/posts/' + root.id + '/thread') return json({ post:root, ancestors:[], replies:[],
        list_page:{order:'related',posts:[reply],has_more:false} }), true;
      if (api !== '/posts/' + root.id + '/related') return common(args);
      const position = url.searchParams.get('cursor') || 'start';
      assert.equal(Number(url.searchParams.get('offset') || 0), 0);
      requests.push(position);
      if (position !== 'start') return route.fulfill({status:400,json:{error:'Invalid cursor',code:'INVALID_RELATED_CURSOR'}}), true;
      if (allowRetry) return json({posts:[oldRow, fresh, last],has_more:false}), true;
      const first = requests.length === 1;
      return json({posts:first?[oldRow]:[oldRow, fresh],has_more:true,next_cursor:first?'rel1.old':'rel2.second'}), true;
    }});
    t.after(() => ctx.close());
    const {page} = ctx;
    const detail = page.locator('#post-detail-screen:not(.hidden)');
    const trigger = detail.locator('.load-more-trigger').last();
    await trigger.waitFor();
    await trigger.scrollIntoViewIfNeeded();
    const retry = trigger.getByRole('button');
    await retry.waitFor();
    assert.deepEqual(requests, ['start','rel1.old','start','rel2.second']);
    for (const post of [reply,oldRow,fresh]) assert.equal(await detail.locator('.post[data-post-id="'+post.id+'"]').count(),1);
    await page.evaluate(() => {window.scrollBy(0,-80); window.scrollBy(0,160);});
    await page.waitForTimeout(300);
    assert.equal(requests.length,4);
    allowRetry = true;
    await retry.click();
    await detail.locator('.post[data-post-id="'+last.id+'"]').waitFor();
    assert.deepEqual(requests,['start','rel1.old','start','rel2.second','start']);
    for (const post of [reply,oldRow,fresh,last]) assert.equal(await detail.locator('.post[data-post-id="'+post.id+'"]').count(),1);
    assert.deepEqual(ctx.errors,[]);
  });
}
