import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openClient, makePosts } from './support/client-harness.mjs';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

for (const aggregated of [true, false]) {
    test(`visible timeline work uses batched requests (${aggregated ? 'embedded notes' : 'legacy response'})`, async t => {
        const foreignId = 100;
        const posts = makePosts(25).map(p => ({
            ...p,
            ...(aggregated ? { community_notes: [], community_notes_eligible: false } : {}),
            content: p.id === foreignId ? 'English text for visible translation' : p.content,
        }));
        const calls = [];
        let phase = 'startup';
        const c = await openClient({
            posts,
            onApi: async ({ api, route, json }) => {
                const data = route.request().postDataJSON();
                if (api === '/translate') {
                    const texts = data.texts || [data.text];
                    calls.push({ phase, type: 'translation', count: texts.length, items: texts });
                    const result = text => ({
                        translated_text: text === posts[0].content ? '翻訳済みの文章' : text,
                        source_language: text === posts[0].content ? 'en' : 'ja',
                        target_language: 'ja',
                    });
                    await json(data.texts ? { translations: texts.map(result) } : result(texts[0]));
                    return true;
                }
                if (/^\/posts\/\d+\/notes$/.test(api)) {
                    calls.push({ phase, type: 'notes', count: 1 });
                    await json({ notes: [], eligible: false });
                    return true;
                }
                if (api === '/notes/bulk') {
                    calls.push({ phase, type: 'notes', count: data.post_ids.length });
                    await json({ notes_by_post: Object.fromEntries(data.post_ids.map(id => [id, { notes: [], eligible: false }])), missing_post_ids: [] });
                    return true;
                }
                return false;
            },
        });
        t.after(c.close);
        await c.page.locator('#timeline > .post').first().waitFor();
        await c.page.locator('#timeline > .post[data-post-id="100"] .post-translation-bar').waitFor();
        assert.equal(await c.page.locator('#timeline > .post[data-post-id="100"] .post-content').textContent(), '翻訳済みの文章');
        await pause(1200);
        phase = 'scroll';
        await c.page.evaluate(() => scrollTo(0, 600));
        await c.page.waitForFunction(() => scrollY > 0);
        await pause(1400);
        const summary = Object.fromEntries(['startup','scroll'].map(stage => [stage, Object.fromEntries(['translation','notes'].map(type => {
            const selected = calls.filter(x => x.phase === stage && x.type === type);
            return [type, { calls: selected.length, items: selected.reduce((n, x) => n + x.count, 0) }];
        }))]));
        console.log(JSON.stringify({ aggregated, summary }));
        assert.ok(summary.scroll.translation.items > 1);
        for (const stage of ['startup', 'scroll']) {
            assert.ok(summary[stage].translation.calls <= 2, JSON.stringify(summary[stage]));
            if (!aggregated) {
                assert.ok(summary[stage].notes.calls <= 2, JSON.stringify(summary[stage]));
                assert.equal(summary[stage].notes.items, summary[stage].translation.items, stage);
            }
        }
        if (aggregated) assert.equal(summary.startup.notes.calls + summary.scroll.notes.calls, 0);
        assert.equal(c.errors.length, 0, c.errors.join('\n'));
    });
}

test('batched notes preserve visible cards while missing posts are not individually retrieved', async t => {
    const posts = makePosts(3);
    const requests = [];
    const note = { id: 901, userId: 22, status: 'public', content: '表示可能なノート', reasons: [], sources: [] };
    const c = await openClient({
        posts,
        onApi: async ({ api, route, json }) => {
            if (api === '/notes/bulk') {
                const ids = route.request().postDataJSON().post_ids;
                requests.push(ids);
                await json({
                    notes_by_post: Object.fromEntries(ids.filter(id => id !== 101).map(id => [
                        id, { notes: id === 100 ? [note] : [], eligible: false },
                    ])),
                    missing_post_ids: ids.filter(id => id === 101),
                });
                return true;
            }
            if (/^\/posts\/\d+\/notes$/.test(api)) {
                requests.push(api);
                await json({ notes: [], eligible: false });
                return true;
            }
            return false;
        },
    });
    t.after(c.close);
    const card = c.page.locator('#timeline > .post[data-post-id="100"] .community-note-card');
    await card.waitFor();
    assert.equal(await card.locator('.community-note-text').textContent(), note.content);
    await pause(250);
    assert.deepEqual(requests, [[100, 101, 102]]);
    assert.equal(await c.page.locator('#timeline > .post[data-post-id="101"] .community-note-card').count(), 0);
    assert.equal(c.errors.length, 0, c.errors.join('\n'));
});

test('turning automatic translation and notes off does not request or display either', async t => {
    const posts = makePosts(10);
    const requests = [];
    const c = await openClient({
        posts,
        onApi: async ({ api, json }) => {
            if (api === '/auth/me') {
                await json({ user: { id: 17, name: 'Viewer', handle_id: 'viewer', settings: {
                    auto_translate: false,
                    show_community_notes: false,
                    theme: 'light',
                } } });
                return true;
            }
            if (api === '/translate' || api === '/notes/bulk' || /^\/posts\/\d+\/notes$/.test(api)) {
                requests.push(api);
                return false;
            }
            return false;
        },
    });
    t.after(c.close);
    await c.page.locator('#timeline > .post').first().waitFor();
    await c.page.evaluate(() => scrollTo(0, 600));
    await pause(1000);
    assert.deepEqual(requests, []);
    assert.equal(c.errors.length, 0, c.errors.join('\n'));
});
