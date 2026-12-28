import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { setCurrentUser } from '../js/state.js';
import {
    applyHomeGroupTabPrefs,
    applyHomeListTabPrefs,
    getHomeLists,
    getSavedHomeGroupTabs,
    getSavedHomeListTabs,
    getSavedHomeTabs,
    sortHomeTabItemsByOrder,
} from '../js/screens/settings/homeTabs.js';

beforeEach(() => {
    const entries = new Map();
    globalThis.localStorage = {
        getItem: (key) => entries.get(key) ?? null,
        setItem: (key, value) => entries.set(key, String(value)),
        removeItem: (key) => entries.delete(key),
    };
    setCurrentUser({ id: 17, settings: {} });
});

test('saved Home tabs stay intact and lists default to hidden', () => {
    setCurrentUser({
        id: 17,
        settings: {
            home_tabs: ['announce', 'all'],
            home_group_tabs: { order: ['24'], hidden: [] },
        },
    });
    assert.deepEqual(getSavedHomeTabs(), ['announce', 'all']);
    assert.deepEqual(getSavedHomeGroupTabs(), { order: ['24'], hidden: [] });
    assert.deepEqual(getSavedHomeListTabs(), { order: [], visible: [] });
    assert.deepEqual(
        applyHomeListTabPrefs([{ id: 'news', name: 'ニュース' }, { id: 'mine', name: '自分' }], getSavedHomeListTabs()),
        [],
    );
    assert.deepEqual(
        applyHomeGroupTabPrefs([{ id: 24, name: '読書会' }], getSavedHomeGroupTabs()).map((group) => group.id),
        [24],
    );
});

test('enabled list tabs keep saved order and ignore unknown ids', () => {
    setCurrentUser({
        id: 17,
        settings: {
            home_list_tabs: { order: ['mine', 'gone', 'news'], visible: ['news', 'mine'] },
        },
    });
    const lists = [
        { id: 'news', name: 'ニュース' },
        { id: 'mine', name: '自分' },
        { id: 'hidden', name: '非表示' },
    ];
    assert.deepEqual(
        applyHomeListTabPrefs(lists, getSavedHomeListTabs()).map((list) => list.id),
        ['mine', 'news'],
    );
    assert.deepEqual(
        sortHomeTabItemsByOrder(lists, ['mine']).map((list) => list.id),
        ['mine', 'news', 'hidden'],
    );
});

test('owned and subscribed lists are collected without dropping either source', async () => {
    const pages = {
        owned: [
            { lists: [{ id: 'mine', name: '自分', owner_id: 17 }], next_cursor: 'o2' },
            { lists: [{ id: 'shared', name: '共有', owner_id: 17 }], next_cursor: null },
        ],
        subscribed: [
            { lists: [{ id: 'news', name: 'ニュース', owner_id: 18 }, { id: 'shared', name: '共有', owner_id: 17 }], next_cursor: null },
        ],
    };
    globalThis.NyaitterClientInstance = {
        lists: {
            async list({ cursor } = {}) {
                return cursor === 'o2' ? pages.owned[1] : pages.owned[0];
            },
            async subscriptions() {
                return pages.subscribed[0];
            },
        },
    };
    const lists = await getHomeLists();
    assert.deepEqual(lists.map((list) => list.id), ['mine', 'shared', 'news']);
});
