import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const languages = ['ja', 'en', 'ar', 'de', 'es', 'fr', 'it', 'ko', 'pt', 'ru', 'zh-Hans', 'zh-Hant'];

async function readPack(language) {
    const json = await readFile(new URL(`../langs/${language}.json`, import.meta.url), 'utf8');
    return JSON.parse(json);
}

function placeholders(value) {
    return (value.match(/\{[\w.-]+\}|%(?:\d+\$)?[sdif]/g) || []).sort();
}

function tags(value) {
    return value.match(/<\/?[a-z][a-z0-9]*(?=\s|\/?\s*>)[^>]*>/gi) || [];
}

const reference = { ...await readPack('ja'), ...await readPack('en') };
const keys = Object.keys(reference).sort();

for (const language of languages) {
    test(`${language} has valid JSON and all translation keys with matching placeholders and tags`, async () => {
        const pack = await readPack(language);
        assert.deepEqual(Object.keys(pack).sort(), keys);
        for (const key of keys) {
            const message = `${language}:${key}`;
            assert.equal(typeof pack[key], 'string', message);
            assert.deepEqual(placeholders(pack[key]), placeholders(reference[key]), message);
            assert.deepEqual(tags(pack[key]), tags(reference[key]), message);
        }
    });
}
