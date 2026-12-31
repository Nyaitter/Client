import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

async function exploreTabBoxes(page) {
    return page.evaluate(async () => {
        const container = document.getElementById('explore-tabs');
        const transitions = container.getAnimations({ subtree: true })
            .filter(animation => animation instanceof CSSTransition);
        await Promise.all(transitions.map(transition => transition.finished));
        const rect = container.getBoundingClientRect();
        const buttons = [...container.querySelectorAll('button')].map((button) => {
            const box = button.getBoundingClientRect();
            const style = getComputedStyle(button);
            const colorMatch = style.borderBottomColor.match(/rgba?\(([^)]+)\)/);
            const colorParts = colorMatch ? colorMatch[1].split(',').map((part) => parseFloat(part)) : [0, 0, 0, 0];
            const underlineAlpha = colorParts.length > 3 ? colorParts[3] : 1;
            return {
                text: button.textContent.trim(),
                active: button.classList.contains('active'),
                left: box.left,
                right: box.right,
                width: box.width,
                borderBottomWidth: parseFloat(style.borderBottomWidth) || 0,
                underlineAlpha,
            };
        });
        return {
            container: { left: rect.left, right: rect.right, width: rect.width },
            scrollWidth: container.scrollWidth,
            clientWidth: container.clientWidth,
            buttons,
        };
    });
}

for (const [label, options] of [
    ['mobile light', { mobile: true, width: 390, height: 844, theme: 'light' }],
    ['mobile dark', { mobile: true, width: 390, height: 844, theme: 'dark' }],
    ['pc light', { mobile: false, width: 1280, height: 800, theme: 'light' }],
]) {
    test(`explore tabs divide the full tab bar equally (${label})`, { timeout: 60000 }, async (t) => {
        const client = await openClient({ ...options, initialHash: '#explore' });
        t.after(client.close);
        const { page, errors } = client;
        await page.locator('#explore-tabs .tab-button').first().waitFor();

        const initial = await exploreTabBoxes(page);
        assert.equal(initial.buttons.length, 3, '話題 / トレンド / ユーザーの3タブ');
        assert.ok(Math.abs(initial.buttons[0].left - initial.container.left) <= 1, '最初のタブは左端から始まる');
        assert.ok(Math.abs(initial.buttons.at(-1).right - initial.container.right) <= 1, '最後のタブは右端まで伸びる（右余白なし）');
        for (const button of initial.buttons) {
            const expected = initial.container.width / initial.buttons.length;
            assert.ok(Math.abs(button.width - expected) <= 1, `${button.text} が等分幅 ${expected.toFixed(2)}px から外れている: ${button.width}`);
        }
        assert.ok(initial.scrollWidth <= initial.clientWidth + 1, '横スクロールは出ない');

        const tabs = await page.locator('#explore-tabs .tab-button').all();
        for (const button of tabs) {
            await button.click();
            const current = await exploreTabBoxes(page);
            assert.equal(current.buttons.length, 3);
            const expected = current.container.width / current.buttons.length;
            for (const entry of current.buttons) {
                assert.ok(Math.abs(entry.width - expected) <= 1, 'タブ切替後も等幅を維持する');
                assert.ok(Math.abs(entry.right - (entry.left + entry.width)) <= 0.5, 'タブは隙間なく並ぶ');
            }
            const active = current.buttons.filter((entry) => entry.active);
            assert.equal(active.length, 1, '選択中のタブは1つ');
            assert.ok(active[0].borderBottomWidth > 0 && active[0].underlineAlpha > 0, '選択中のタブに下線が表示される');
            assert.ok(Math.abs(active[0].width - expected) <= 1, '下線（border-bottom）はタブ全幅に付く');
            for (const entry of current.buttons) {
                if (!entry.active) assert.equal(entry.underlineAlpha, 0, '非選択タブに下線は出ない');
            }
        }
        assert.deepEqual(errors, []);
    });
}
