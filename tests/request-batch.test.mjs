import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getCurrentUser, setCurrentUser } from '../js/state.js';
import { createBatchedRequest, getRequestScope } from '../js/modules/requestBatch.js';
import { clearTranslationCache, translateText } from '../js/modules/translateText.js';

test('request waves preserve response order, keys and bounded chunk size', async () => {
    const originals = { client: globalThis.NyaitterClientInstance, viewer: getCurrentUser() };
    globalThis.NyaitterClientInstance = {};
    setCurrentUser({ id: 1 });
    try {
        const requests = [];
        const batch = createBatchedRequest({ limit: 2, delay: 5 });
        const scope = getRequestScope();
        const fn = async ids => { requests.push(ids); return ids.map(id => `result-${id}`); };
        assert.deepEqual(await Promise.all([
            batch(scope, 'ja', 'a', fn), batch(scope, 'ja', 'b', fn),
            batch(scope, 'ja', 'c', fn), batch(scope, 'en', 'd', fn),
        ]), ['result-a', 'result-b', 'result-c', 'result-d']);
        assert.deepEqual(requests, [['a','b'], ['c'], ['d']]);
        const queued = batch(scope, 'ja', 'secret', fn);
        setCurrentUser({ id: 2 });
        assert.equal(await queued, null);
        assert.equal(requests.length, 3);
        const begun = Promise.withResolvers();
        const reply = Promise.withResolvers();
        const request = batch(getRequestScope(), 'ja', 'pending', async () => {
            begun.resolve();
            return reply.promise;
        });
        await begun.promise;
        setCurrentUser({ id: 3 });
        reply.resolve(['old user data']);
        assert.equal(await request, null);
    } finally {
        globalThis.NyaitterClientInstance = originals.client;
        setCurrentUser(originals.viewer);
    }
});

test('translation keeps language scopes, de-duplicates, restores cached texts and falls back on a rejected batch', async () => {
    const originals = { client: globalThis.NyaitterClientInstance, viewer: getCurrentUser(), i18n: globalThis.NyaitterI18n };
    let lang = 'ja';
    let rejectBatch = false;
    const calls = [];
    const result = text => ({ translated_text: '訳:' + text, source_language: 'en' });
    globalThis.NyaitterClientInstance = { translate: {
        async translateMany({ texts, targetLanguage, sourceLanguage }) {
            calls.push({ texts, targetLanguage, sourceLanguage });
            if (rejectBatch) throw Object.assign(new Error('invalid item'), { status: 400 });
            return { translations: texts.map(result) };
        },
        async translate({ text, targetLanguage, sourceLanguage }) {
            calls.push({ text, targetLanguage, sourceLanguage });
            return result(text);
        },
    }};
    setCurrentUser({ id: 17 });
    globalThis.NyaitterI18n = { getLanguage: () => lang };
    clearTranslationCache();
    try {
        const options = { persist: false };
        const translated = await Promise.all([
            translateText('one', options), translateText('two', options), translateText('one', options),
        ]);
        assert.deepEqual(translated.map(x => x.translatedText), ['訳:one', '訳:two', '訳:one']);
        assert.equal(calls.length, 1);
        assert.deepEqual(new Set(calls[0].texts), new Set(['one', 'two']));
        await translateText('one', options);
        assert.equal(calls.length, 1);
        await Promise.all([
            translateText('hint', { ...options, sourceLanguage: 'en' }),
            translateText('other', { ...options, sourceLanguage: 'fr' }),
        ]);
        assert.equal(calls.length, 3);
        assert.deepEqual(new Set(calls.slice(1).map(c => c.sourceLanguage)), new Set(['en','fr']));
        lang = 'ko';
        rejectBatch = true;
        const fallback = await Promise.all([translateText('one', options), translateText('two', options)]);
        assert.deepEqual(fallback.map(x => x.translatedText), ['訳:one', '訳:two']);
        assert.equal(calls.length, 6);
        assert.ok(calls.slice(3).every(c => c.targetLanguage === 'ko'));
        rejectBatch = false;
        const pending = translateText('private text', options);
        setCurrentUser({ id: 18 });
        assert.equal(await pending, null);
        assert.equal(calls.length, 6);
    } finally {
        clearTranslationCache();
        globalThis.NyaitterClientInstance = originals.client;
        globalThis.NyaitterI18n = originals.i18n;
        setCurrentUser(originals.viewer);
    }
});
