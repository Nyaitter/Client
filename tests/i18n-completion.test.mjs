import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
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

test('all literal translation keys in Client modules exist in Japanese and English', async () => {
    const source = new URL('../js/', import.meta.url);
    const files = await readdir(source, { recursive: true, withFileTypes: true });
    const packs = await Promise.all(['ja', 'en'].map(readPack));
    const missing = [];
    for (const file of files.filter(entry => entry.isFile() && entry.name.endsWith('.js'))) {
        const code = await readFile(new URL(file.name, 'file://' + file.parentPath + '/'), 'utf8');
        for (const [, , key] of code.matchAll(/(?<![\w.])t\(\s*(['"`])([^'"`]+)\1\s*[,)]/g)) {
            if (key.includes('${')) continue;
            for (const [index, pack] of packs.entries()) {
                if (typeof pack[key] !== 'string') {
                    missing.push(`${languages[index]}: ${file.name}: ${key}`);
                }
            }
        }
    }
    assert.deepEqual(missing, []);
});
