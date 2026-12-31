import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, openNewPostComposer } from './support/client-harness.mjs';

const URL_CARD = 'https://example.com/article';
const TABLE = '| 見出しA | 見出しB |\n| --- | --- |\n| セル1 | セル2 |';

async function openEditor(t, { mobile = true } = {}) {
    const client = await openClient({
        mobile,
        posts: [{ id: 1, userid: 17, content: 'タイムラインの投稿です。', author: { id: 17, name: 'Viewer', handle_id: 'viewer' }, created_at: '2026-12-30T00:00:00Z' }],
        onApi: async ({ api, url, json }) => {
            if (api !== '/url-cards') return false;
            json({ card: { type: 'link', title: '怪しいユーザー', description: 'にゃい軽くなったね', url: url.searchParams.get('url'), hostname: 'example.com' } });
            return true;
        },
    });
    t.after(client.close);
    const { page, context } = client;
    await page.locator('#timeline > .post').first().waitFor();
    const editor = (await openNewPostComposer(page)).locator('#post-content');
    await editor.waitFor();
    await editor.focus();
    await editor.and(page.locator('[contenteditable="true"]')).waitFor();
    const cdp = await context.newCDPSession(page);
    const point = (x, y) => ({ x: Math.round(x), y: Math.round(y), id: 1 });
    const touch = {
        start: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(x, y)] }),
        move: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(x, y)] }),
        end: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
    };
    const recordEvents = () => page.evaluate(() => {
        window.__events = [];
        for (const type of ['pointerup', 'pointercancel', 'selectstart', 'contextmenu']) {
            document.addEventListener(type, (event) => {
                window.__events.push({ type, defaultPrevented: event.defaultPrevented });
            });
        }
    });
    return { ...client, editor, touch, recordEvents };
}

async function pasteUrl(editor, url) {
    await editor.evaluate((element, text) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', text);
        element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    }, url);
}

async function insertTable(page, editor) {
    await page.keyboard.insertText(TABLE);
    await editor.locator('.markdown-table').waitFor();
    await page.waitForTimeout(50);
}

async function centerOf(locator) {
    const box = await locator.boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function syntheticSelectStart(page, selector) {
    return page.evaluate((target) => {
        const element = document.querySelector(target);
        const event = new Event('selectstart', { bubbles: true, cancelable: true });
        element.dispatchEvent(event);
        return event.defaultPrevented;
    }, selector);
}

test('URLカードは長押ししても文字選択の対象にならず、ドラッグ状態が続く', { timeout: 60000 }, async (t) => {
    const { page, editor, touch, errors } = await openEditor(t);
    await pasteUrl(editor, URL_CARD);
    const card = editor.locator('.markdown-url-attachment');
    await card.getByText('怪しいユーザー').waitFor();

    const styles = await editor.evaluate((element) => {
        const block = element.querySelector('.markdown-url-attachment');
        const title = block.querySelector('.url-card-title');
        const style = (node) => {
            const computed = getComputedStyle(node);
            return {
                userSelect: computed.userSelect,
                webkitUserSelect: computed.getPropertyValue('-webkit-user-select'),
                touchCallout: computed.getPropertyValue('-webkit-touch-callout'),
            };
        };
        return { block: style(block), title: style(title) };
    });
    assert.equal(styles.block.userSelect, 'none');
    assert.equal(styles.block.webkitUserSelect, 'none');
    if (await page.evaluate(() => CSS.supports('-webkit-touch-callout', 'none'))) {
        assert.equal(styles.block.touchCallout, 'none');
    }
    assert.equal(styles.title.userSelect, 'none');

    const center = await centerOf(card.locator('.url-card-title'));
    await touch.start(center.x, center.y);
    await page.waitForTimeout(120);
    assert.equal(await syntheticSelectStart(page, '.markdown-url-attachment .url-card-title'), true);
    await page.waitForTimeout(330);
    assert.equal(await card.evaluate((block) => block.classList.contains('is-drag-source')), true);
    await page.waitForTimeout(300);
    assert.equal(await card.evaluate((block) => block.classList.contains('is-drag-source')), true, 'hold stays active past the browser long-press delay');
    assert.equal(await page.evaluate(() => getSelection().toString()), '');
    assert.equal(await page.evaluate(() => getSelection().rangeCount), 0);
    await touch.end();
    await page.waitForTimeout(150);
    assert.equal(await card.evaluate((block) => block.classList.contains('is-drag-source')), false);
    assert.deepEqual(errors, []);
});

test('URLカードは長押しドラッグで本文中の位置を移動できる', { timeout: 60000 }, async (t) => {
    const { page, editor, touch, errors } = await openEditor(t);
    await pasteUrl(editor, URL_CARD);
    const card = editor.locator('.markdown-url-attachment');
    await card.getByText('怪しいユーザー').waitFor();
    const link = editor.locator('a').first();
    const linkBox = await link.boundingBox();
    const cardBox = await card.boundingBox();
    assert.ok(linkBox.y + linkBox.height <= cardBox.y + 1, 'link sits above the card');

    const start = await centerOf(card.locator('.url-card-title'));
    await touch.start(start.x, start.y);
    await page.waitForTimeout(420);
    assert.equal(await card.evaluate((block) => block.classList.contains('is-drag-source')), true);
    await touch.move(linkBox.x + 4, linkBox.y + linkBox.height / 2);
    await page.waitForTimeout(80);
    const indicator = await page.locator('.markdown-attach-drop-indicator').evaluate((element) => getComputedStyle(element).display);
    assert.notEqual(indicator, 'none');
    await touch.end();
    await page.waitForTimeout(200);
    const order = await editor.evaluate((element) => {
        const block = element.querySelector('.markdown-url-attachment');
        const anchor = element.querySelector('a');
        return block.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING ? 'block-first' : 'link-first';
    });
    assert.equal(order, 'block-first');
    assert.equal(await editor.locator('a').first().textContent(), URL_CARD);
    assert.deepEqual(errors, []);
});

test('テーブルの長押しでは文字選択が始まらず、操作メニューが出る', { timeout: 60000 }, async (t) => {
    const { page, editor, touch, errors, recordEvents } = await openEditor(t);
    await insertTable(page, editor);
    await recordEvents();
    const cell = editor.locator('.markdown-table td').first();
    const center = await centerOf(cell);
    await touch.start(center.x, center.y);
    await page.waitForTimeout(120);
    assert.equal(await syntheticSelectStart(page, '.markdown-table td'), true);
    await page.waitForTimeout(420);
    assert.equal(await page.locator('.markdown-table-controls').evaluate((element) => element.hidden), false);
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.markdown-table-controls').evaluate((element) => element.hidden), false);
    assert.equal(await page.evaluate(() => getSelection().toString()), '');
    const contextPrevented = await page.evaluate(({ x, y }) => {
        const cell = document.querySelector('.markdown-table-wrapper td');
        const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y });
        cell.dispatchEvent(event);
        return event.defaultPrevented;
    }, center);
    assert.equal(contextPrevented, true);
    await touch.end();
    await page.waitForTimeout(150);
    assert.deepEqual(errors, []);
});

test('テーブル端の行ドラッグは文字選択に邪魔されず、行を追加できる', { timeout: 60000 }, async (t) => {
    const { page, editor, touch, errors, recordEvents } = await openEditor(t);
    await insertTable(page, editor);
    await recordEvents();
    const wrapper = await editor.locator('.markdown-table-wrapper').boundingBox();
    const startX = wrapper.x + wrapper.width / 2;
    const startY = wrapper.y + wrapper.height - 3;
    await touch.start(startX, startY);
    for (let step = 1; step <= 6; step += 1) {
        await touch.move(startX, startY + step * 6);
        await page.waitForTimeout(16);
    }
    const dragging = await editor.evaluate(() => ({
        body: document.body.classList.contains('is-table-dragging'),
        rows: document.body.classList.contains('table-drag-rows'),
        line: !!document.querySelector('.markdown-table-drag-line') && getComputedStyle(document.querySelector('.markdown-table-drag-line')).display !== 'none',
    }));
    assert.deepEqual(dragging, { body: true, rows: true, line: true });
    assert.equal(await syntheticSelectStart(page, '.markdown-table td'), true);
    await touch.end();
    await page.waitForTimeout(200);
    assert.equal(await editor.locator('.markdown-table tbody tr').count(), 2);
    assert.equal(await editor.evaluate(() => document.body.classList.contains('is-table-dragging')), false);
    const cancelled = await page.evaluate(() => window.__events.some((event) => event.type === 'pointercancel'));
    assert.equal(cancelled, false);
    assert.deepEqual(errors, []);
});

test('テーブルの見出し列ドラッグはタッチでも続き、列を入れ替えられる', { timeout: 60000 }, async (t) => {
    const { page, editor, touch, errors, recordEvents } = await openEditor(t);
    await insertTable(page, editor);
    await recordEvents();
    const headers = editor.locator('.markdown-table th');
    const first = await centerOf(headers.nth(0));
    const second = await centerOf(headers.nth(1));
    const targetX = second.x + 20;
    await touch.start(first.x, first.y);
    for (let step = 1; step <= 8; step += 1) {
        await touch.move(first.x + (targetX - first.x) * (step / 8), first.y);
        await page.waitForTimeout(16);
    }
    const dragging = await editor.evaluate(() => ({
        body: document.body.classList.contains('is-table-dragging'),
        cols: document.body.classList.contains('table-drag-cols'),
        source: document.querySelectorAll('.markdown-table th.is-drag-source').length,
        line: !!document.querySelector('.markdown-table-insert-line') && getComputedStyle(document.querySelector('.markdown-table-insert-line')).display !== 'none',
    }));
    assert.deepEqual(dragging, { body: true, cols: true, source: 1, line: true });
    assert.equal(await syntheticSelectStart(page, '.markdown-table th'), true);
    const cancelled = await page.evaluate(() => window.__events.some((event) => event.type === 'pointercancel'));
    assert.equal(cancelled, false);
    await touch.end();
    await page.waitForTimeout(200);
    assert.deepEqual(await headers.allTextContents(), ['見出しB', '見出しA']);
    assert.deepEqual(errors, []);
});

test('セルのタップ編集とキャレット移動はそのまま使える', { timeout: 60000 }, async (t) => {
    const { page, editor, touch, errors, recordEvents } = await openEditor(t);
    await insertTable(page, editor);
    await recordEvents();
    const second = editor.locator('.markdown-table td').nth(1);
    const center = await centerOf(second);
    await touch.start(center.x, center.y);
    await page.waitForTimeout(40);
    await touch.end();
    await page.waitForTimeout(200);
    const caretInCell = await page.evaluate(() => {
        const cell = document.querySelectorAll('.markdown-table td')[1];
        const selection = getSelection();
        return selection.rangeCount > 0 && cell.contains(selection.anchorNode);
    });
    assert.equal(caretInCell, true);
    await page.keyboard.insertText('あ');
    await page.waitForTimeout(100);
    assert.match(await second.textContent(), /あ/);
    const selectStarts = await page.evaluate(() => window.__events.filter((event) => event.type === 'selectstart'));
    assert.ok(selectStarts.length > 0);
    assert.equal(selectStarts.every((event) => event.defaultPrevented === false), true);
    assert.deepEqual(errors, []);
});

test('デスクトップではセル内のドラッグ選択とマウス押下時の選択がそのまま使える', { timeout: 60000 }, async (t) => {
    const { page, editor, errors } = await openEditor(t, { mobile: false });
    await insertTable(page, editor);
    const cell = editor.locator('.markdown-table td').first();
    const box = await cell.boundingBox();
    await page.mouse.move(box.x + 6, box.y + box.height / 2);
    await page.mouse.down();
    const duringPress = await page.evaluate(() => {
        const cell = document.querySelector('.markdown-table-wrapper td');
        const event = new Event('selectstart', { bubbles: true, cancelable: true });
        cell.dispatchEvent(event);
        return event.defaultPrevented;
    });
    assert.equal(duringPress, false);
    await page.mouse.move(box.x + box.width - 6, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    const selected = await page.evaluate(() => getSelection().toString());
    assert.match(selected, /セル/);
    assert.deepEqual(errors, []);
});

test('通常テキストの選択とURLカードのタップ操作はそのまま使える', { timeout: 60000 }, async (t) => {
    const { page, editor, touch, errors } = await openEditor(t);
    await page.keyboard.insertText('通常の文章です。長押しで選べることを確かめます。');
    await page.waitForTimeout(100);
    const paragraphStyle = await editor.locator('p').first().evaluate((element) => getComputedStyle(element).userSelect);
    assert.equal(paragraphStyle, 'text');
    assert.equal(await syntheticSelectStart(page, '#post-modal #post-content p'), false);
    const selected = await editor.evaluate((element) => {
        const text = element.querySelector('p').firstChild;
        const range = document.createRange();
        range.setStart(text, 0);
        range.setEnd(text, 5);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        return selection.toString();
    });
    assert.equal(selected, '通常の文章');

    await pasteUrl(editor, URL_CARD);
    const card = editor.locator('.markdown-url-attachment');
    await card.getByText('怪しいユーザー').waitFor();
    const center = await centerOf(card);
    await touch.start(center.x, center.y);
    await page.waitForTimeout(60);
    await touch.end();
    await page.locator('.attach-settings-popover').waitFor();
    assert.equal(await card.evaluate((block) => block.classList.contains('is-drag-source')), false);
    assert.deepEqual(errors, []);
});

test('URLカード以外のアタッチブロックも文字選択の対象にならない', { timeout: 60000 }, async (t) => {
    const { page, editor, errors } = await openEditor(t);
    await editor.evaluate((element) => {
        const block = document.createElement('span');
        block.className = 'markdown-attach-block';
        block.contentEditable = 'false';
        block.innerHTML = '<img class="markdown-attach-media" alt="添付画像" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">';
        element.appendChild(block);
    });
    const style = await editor.evaluate((element) => {
        const computed = getComputedStyle(element.querySelector('.markdown-attach-block:not(.markdown-url-attachment)'));
        return { userSelect: computed.userSelect, touchAction: computed.touchAction };
    });
    assert.deepEqual(style, { userSelect: 'none', touchAction: 'none' });
    assert.deepEqual(errors, []);
});
