import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

async function setVisualViewport(page, event, height, offsetTop) {
    return page.evaluate(async ({ event, height, offsetTop }) => {
        const viewport = window.visualViewport;
        Object.defineProperties(viewport, {
            height: { configurable: true, get: () => height },
            offsetTop: { configurable: true, get: () => offsetTop },
        });
        const layoutHeight = window.innerHeight;
        viewport.dispatchEvent(new Event(event));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return { before: layoutHeight, after: window.innerHeight };
    }, { event, height, offsetTop });
}

async function assertInVisualViewport(locator, { atBottom = false, hitTest = false } = {}) {
    const metrics = await locator.evaluate(element => {
        const { top, bottom, left, width } = element.getBoundingClientRect();
        const viewport = window.visualViewport;
        return {
            top, bottom, viewportTop: viewport.offsetTop,
            viewportBottom: viewport.offsetTop + viewport.height,
            hits: element.contains(document.elementFromPoint(left + width / 2, (top + bottom) / 2)),
        };
    });
    const { top, bottom, viewportTop, viewportBottom, hits } = metrics;
    assert.ok(top >= viewportTop - 1 && bottom <= viewportBottom + 1, JSON.stringify(metrics));
    if (atBottom) assert.ok(Math.abs(bottom - viewportBottom) <= 1, JSON.stringify(metrics));
    if (hitTest) assert.ok(hits, JSON.stringify(metrics));
}

const engines = ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])];

for (const engine of engines) {
    test(`${engine} advanced search sheets track the keyboard and viewport panning`, { timeout: 60000 }, async t => {
        const client = await openClient({
            initialHash: '#search/' + encodeURIComponent('猫 犬 写真 散歩 映画 旅行 自然'),
            engine,
        });
        t.after(client.close);
        const { page } = client;
        const open = page.locator('.advanced-search-button');
        await open.waitFor();
        await page.locator('#search-input').focus();
        const layout = await setVisualViewport(page, 'resize', 295, 0);
        assert.equal(layout.before, layout.after);
        await open.click();

        const sheet = page.locator('.advanced-search-sheet');
        const submit = sheet.locator('[data-action="search"]');
        await assertInVisualViewport(sheet, { atBottom: true });
        await assertInVisualViewport(submit, { hitTest: true });
        await sheet.locator('[data-add="content"]').click();

        const editor = page.locator('.advanced-search-editor');
        const input = editor.locator('[data-editor-text]');
        const add = editor.locator('[data-editor-done]');
        await input.fill('今日の 猫');

        await setVisualViewport(page, 'resize', 260, 0);
        await assertInVisualViewport(editor, { atBottom: true });
        await assertInVisualViewport(input, { hitTest: true });
        await assertInVisualViewport(add, { hitTest: true });

        await setVisualViewport(page, 'scroll', 260, 104);
        await assertInVisualViewport(editor, { atBottom: true });
        await assertInVisualViewport(input, { hitTest: true });
        await assertInVisualViewport(add, { hitTest: true });
        assert.equal(await input.evaluate(element => document.activeElement === element), true);
        await add.click();
        await editor.waitFor({ state: 'detached' });
        await sheet.locator('[data-edit="content"]').getByText('今日の 猫').waitFor();
        await assertInVisualViewport(sheet, { atBottom: true });
        await assertInVisualViewport(submit, { hitTest: true });

        await setVisualViewport(page, 'resize', layout.before, 0);
        await assertInVisualViewport(sheet, { atBottom: true });
        await assertInVisualViewport(submit, { hitTest: true });

        await sheet.locator('[data-add="date"]').click();
        await editor.locator('[data-date-preset="custom"]').click();
        const date = editor.locator('[data-date-field="at"]');
        await date.evaluate(element => element.focus({ preventScroll: true }));
        await setVisualViewport(page, 'resize', 220, 0);
        await assertInVisualViewport(date, { hitTest: true });
        assert.ok(await editor.locator('.adv-editor-body').evaluate(body => body.scrollTop > 0));
        await editor.locator('[data-editor-close]').click();
        await sheet.locator('.advanced-search-close').click();
        await sheet.waitFor({ state: 'detached' });
        assert.deepEqual(client.errors, []);
    });
}
