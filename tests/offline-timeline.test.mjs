import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
    clearOfflineTimelineViewer,
    getOfflineTimeline,
    getOfflineTimelineGroups,
    getOfflineTimelineViewer,
    isOffline,
    rememberTimelineViewer,
    saveOfflineTimeline,
} from '../js/modules/offlineTimeline.js';

const viewer = { id: 12, name: 'Viewer' };
const home = JSON.stringify(['foryou', null, null]);
const group = JSON.stringify(['group:9', null, 'all']);

beforeEach(() => {
    const entries = new Map();
    globalThis.localStorage = {
        getItem: (key) => entries.get(key) ?? null,
        setItem: (key, value) => entries.set(key, value),
        removeItem: (key) => entries.delete(key),
    };
});

test('keeps recent timeline posts by viewer, tab and mode across reloads', () => {
    rememberTimelineViewer(viewer);
    const posts = Array.from({ length: 60 }, (_, id) => ({ id }));
    saveOfflineTimeline(viewer.id, home, posts, []);
    saveOfflineTimeline(viewer.id, group, [{ id: 99 }], [], 'Group');
    assert.deepEqual(getOfflineTimelineViewer(), viewer);
    assert.deepEqual(getOfflineTimeline(viewer.id, home).posts, posts.slice(0, 50));
    assert.deepEqual(getOfflineTimeline(viewer.id, group).posts, [{ id: 99 }]);
    assert.deepEqual(getOfflineTimelineGroups(viewer.id), [{ id: '9', name: 'Group' }]);
    assert.equal(getOfflineTimeline(viewer.id, JSON.stringify(['group:9', null, 'recommended'])), undefined);
    assert.equal(getOfflineTimeline(7, home), undefined);
});

test('obsolete global feed cache cannot be read or resaved', () => {
    const obsolete = JSON.stringify(['all', null, null]);
    localStorage.setItem('nyaitter_offline_timeline', JSON.stringify({
        viewer, tabs: [{key: obsolete, posts: [{id: 99}]}],
    }));
    assert.equal(getOfflineTimeline(viewer.id, obsolete), undefined);
    assert.equal(getOfflineTimelineViewer(), null);
    saveOfflineTimeline(viewer.id, obsolete, [{id: 22}], []);
    assert.equal(getOfflineTimeline(viewer.id, obsolete), undefined);
    saveOfflineTimeline(viewer.id, group, [{id: 1}], [], 'Group');
    assert.equal(getOfflineTimeline(viewer.id, group).posts[0].id, 1);
    assert.equal(JSON.parse(localStorage.getItem('nyaitter_offline_timeline')).tabs.length, 1);
});

test('drops the previous account on switch and clears local timelines on logout', () => {
    rememberTimelineViewer(viewer);
    saveOfflineTimeline(viewer.id, home, [{ id: 1 }], []);
    rememberTimelineViewer({ id: 7, name: 'Other' });
    saveOfflineTimeline(viewer.id, home, [{ id: 2 }], []);
    assert.equal(getOfflineTimeline(viewer.id, home), undefined);
    saveOfflineTimeline(7, home, [], []);
    clearOfflineTimelineViewer(7);
    assert.equal(getOfflineTimeline(7, home), undefined);
    assert.equal(getOfflineTimelineViewer(), null);
});

test('keeps a saved view if storage becomes unavailable', () => {
    rememberTimelineViewer(viewer);
    saveOfflineTimeline(viewer.id, home, [{ id: 1 }], []);
    globalThis.localStorage.setItem = () => { throw new Error('Storage is full'); };
    saveOfflineTimeline(viewer.id, home, [{ id: 2 }], []);
    assert.deepEqual(getOfflineTimeline(viewer.id, home).posts, [{ id: 1 }]);
});

test('recognizes failed fetches and the browser offline state', () => {
    assert.equal(isOffline(new TypeError('Failed to fetch')), true);
    assert.equal(isOffline({ status: 503 }), true);
    assert.equal(isOffline({ status: 403 }), false);
    assert.equal(isOffline(new DOMException('Aborted', 'AbortError')), false);
    Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true });
    try {
        assert.equal(isOffline(), true);
    } finally {
        delete globalThis.navigator.onLine;
    }
});

test('offline drafts serialize locally without uploading files and restore the text', async (context) => {
    context.mock.method(globalThis, 'fetch', async () => Response.json([]));
    globalThis.document = {
        addEventListener() {},
        getElementById: (id) => id === 'app-root' ? {} : null,
        querySelector: () => null,
        querySelectorAll: () => [],
    };
    globalThis.window = { addEventListener() {} };
    const { registerComposerDraftsDeps, saveComposerDraft, restoreComposerDraft } =
        await import('../js/modules/composerDrafts.js');
    const editor = { value: 'Draft written offline' };
    const form = { isConnected: true, closest: () => null };
    const container = {
        closest: () => ({}),
        querySelector(selector) {
            return { '.post-form': form, '#post-content': editor }[selector];
        },
    };
    registerComposerDraftsDeps({
        getPostingAccountId: () => viewer.id,
        getMarkdownEditorValue: (element) => element.value,
        setMarkdownEditorValue: (element, value) => { element.value = value; },
        renderSelectedFilePreviews: () => {},
        isComposerDraftTarget: () => true,
        composerDraftKey: (id) => `draft:${id}`,
    });
    const { setComposerFiles } = await import('../js/modules/composerFiles.js');
    setComposerFiles(container, [{ name: 'local.txt' }]);
    await saveComposerDraft(container);
    assert.deepEqual(JSON.parse(localStorage.getItem('draft:12')), {
        content: editor.value,
        files: [],
        polls: [],
    });
    editor.value = '';
    await restoreComposerDraft(container);
    assert.equal(editor.value, 'Draft written offline');
});
