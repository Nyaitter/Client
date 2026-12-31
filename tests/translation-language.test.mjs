import { test } from 'node:test';
import assert from 'node:assert/strict';
import { languageDisplayName } from '../js/modules/translateText.js';

test('翻訳元の言語名は表示言語を切り替えたときだけ書式を作り直す', t => {
    let locale = 'ja';
    const DisplayNames = Intl.DisplayNames;
    let count = 0;
    t.after(() => {
        Intl.DisplayNames = DisplayNames;
        delete globalThis.NyaitterI18n;
    });
    globalThis.NyaitterI18n = { getLanguage: () => locale, languageName: () => 'fallback' };
    Intl.DisplayNames = class extends DisplayNames {
        constructor(...args) {
            super(...args);
            count++;
        }
    };
    for (locale of ['ja', 'en']) {
        const expected = new DisplayNames([locale], { type: 'language' });
        for (const code of ['fr', 'ko', 'fr']) {
            assert.equal(languageDisplayName(code), expected.of(code));
        }
        assert.equal(languageDisplayName('invalid!'), 'fallback');
    }
    assert.equal(count, 2);
});
