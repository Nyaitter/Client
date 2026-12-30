import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const GROUPS = [
    { id: 101, name: '芋芋芋', description: '' },
    { id: 102, name: 'Nyaitter', description: '' },
    { id: 103, name: 'その他', description: '' },
    { id: 104, name: 'ねこねこねこねこ', description: '' },
];

function readTimelineTabs(page) {
    return page.evaluate(() => {
        const read = (el) => {
            const style = getComputedStyle(el);
            return {
                scrollWidth: el.scrollWidth,
                clientWidth: el.clientWidth,
                overflowX: style.overflowX,
                scrollbarWidth: style.scrollbarWidth,
                maxWidth: style.maxWidth,
            };
        };
        const inner = document.querySelector('.timeline-tabs.nui-tabs');
        const outer = document.querySelector('.timeline-tabs-sticky-container');
        return {
            inner: read(inner),
            outer: read(outer),
            tabs: [...document.querySelectorAll('.timeline-tabs .timeline-tab-button')].map((b) => b.textContent.trim()),
            stickyScrollbarRule: [...document.styleSheets].flatMap((sheet) => {
                try { return [...sheet.cssRules].map((rule) => rule.cssText); } catch (_) { return []; }
            }).some((text) => text.includes('.timeline-tabs-sticky-container::-webkit-scrollbar')),
        };
    });
}

for (const [label, options] of [
    ['mobile light', { mobile: true, width: 390, height: 844, theme: 'light' }],
    ['mobile dark', { mobile: true, width: 390, height: 844, theme: 'dark' }],
]) {
    test(`home timeline tabs scroll in the sticky container without a visible scrollbar (${label})`, { timeout: 60000 }, async (t) => {
        const client = await openClient({
            ...options,
            initialHash: '',
            accountSettings: {
                home_tabs: ['foryou', 'following', 'groups'],
                home_group_tabs: { order: GROUPS.map((group) => String(group.id)), hidden: [] },
            },
            onApi: async ({ api, json }) => {
                if (api === '/groups/mine') return json({ groups: GROUPS, home_tab_limit: 0 }), true;
                if (api === '/groups') return json({ groups: GROUPS }), true;
                return false;
            },
        });
        t.after(client.close);
        const { page, errors } = client;
        await page.locator('.timeline-tabs .timeline-tab-button').nth(4).waitFor({ timeout: 10000 });
        await page.waitForTimeout(300);

        const state = await readTimelineTabs(page);
        assert.deepEqual(state.tabs, ['おすすめ', 'フォロー中', '芋芋芋', 'Nyaitter', 'その他', 'ねこねこねこねこ']);
        assert.ok(state.inner.scrollWidth > options.width, 'タブは画面幅より広い');
        assert.ok(Math.abs(state.inner.clientWidth - state.inner.scrollWidth) <= 1, '内側のタブ列は幅に制限されず中身の幅になる');
        assert.equal(state.inner.overflowX, 'visible', '内側のタブ列は横スクロールコンテナにならない');
        assert.equal(state.inner.maxWidth, 'none', '内側のタブ列は幅に制限されない');
        assert.ok(state.outer.scrollWidth > state.outer.clientWidth, '外側の固定タブ列が横スクロールコンテナになる');
        assert.equal(state.outer.overflowX, 'auto');
        assert.equal(state.outer.scrollbarWidth, 'none', 'スクロールする要素のネイティブスクロールバーを隠す');
        assert.ok(state.stickyScrollbarRule, '::-webkit-scrollbar の非表示ルールが適用されている');

        const scroll = await page.evaluate(() => {
            const inner = document.querySelector('.timeline-tabs.nui-tabs');
            const outer = document.querySelector('.timeline-tabs-sticky-container');
            outer.scrollLeft = 0;
            outer.scrollLeft = 160;
            const outerMoved = outer.scrollLeft;
            outer.scrollLeft = 0;
            inner.scrollLeft = 0;
            inner.scrollLeft = 160;
            const innerMoved = inner.scrollLeft;
            inner.scrollLeft = 0;
            return { outerMoved, innerMoved };
        });
        assert.equal(scroll.outerMoved, 160, '外側のスクロールでタブを送れる');
        assert.equal(scroll.innerMoved, 0, '内側では横スクロールしない');

        await page.locator('.timeline-tabs .timeline-tab-button').first().click();
        await page.waitForTimeout(200);
        for (let i = 0; i < 4; i += 1) {
            await page.keyboard.press('ArrowRight');
            await page.waitForTimeout(160);
        }
        const afterKey = await page.evaluate(() => {
            const inner = document.querySelector('.timeline-tabs.nui-tabs');
            const outer = document.querySelector('.timeline-tabs-sticky-container');
            return { outerScrollLeft: outer.scrollLeft, innerScrollLeft: inner.scrollLeft };
        });
        assert.ok(afterKey.outerScrollLeft > 0, 'タブ移動時は外側のスクロールでアクティブタブを表示する');
        assert.equal(afterKey.innerScrollLeft, 0);
        assert.deepEqual(errors, []);
    });
}
