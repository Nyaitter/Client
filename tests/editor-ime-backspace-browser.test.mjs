import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts, openNewPostComposer } from './support/client-harness.mjs';

test('変換中の後退削除は末尾の絵文字を分割せず、最後の文字で変換を終了する', async t => {
    const client = await openClient({ posts: makePosts(1) });
    t.after(client.close);
    // Open the actual composer; beta no longer mounts an editor in the timeline.
    const composer = await openNewPostComposer(client.page);
    const editor = composer.locator('#post-content');
    await editor.focus();
    await editor.and(client.page.locator('[contenteditable="true"]')).waitFor();
    const states = await editor.evaluate(async el => {
        const { getMarkdownEditorValue, setMarkdownEditorValue } = await import('/js/modules/editor.js');
        const source = '猫🐈あ';
        setMarkdownEditorValue(el, source);
        el._nyaitterImeComposition = {
            active: true, source, converted: source, start: 0, end: source.length,
            session: { convert: value => value, reset() {} },
        };
        return Array.from({ length: 3 }, () => {
            const event = new InputEvent('beforeinput', {
                bubbles: true, cancelable: true, inputType: 'deleteContentBackward',
            });
            el.dispatchEvent(event);
            return [event.defaultPrevented, el._nyaitterImeComposition?.source ?? null, getMarkdownEditorValue(el)];
        });
    });
    assert.deepEqual(states, [[true, '猫🐈', '猫🐈'], [true, '猫', '猫'], [true, null, '']]);
    assert.deepEqual(client.errors, []);
});
