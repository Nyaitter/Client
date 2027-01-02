import { test } from 'node:test';
import assert from 'node:assert/strict';
import { removePostOnlyFilters } from '../js/utils/postSearchOptions.js';

test('ユーザー・グループ検索は投稿専用条件だけの分岐を除く', () => {
    assert.equal(removePostOnlyFilters('猫 has:media OR -HAS:"Link" OR 犬 has:links'), '猫 OR 犬');
    assert.equal(removePostOnlyFilters('has:"MEDIA" OR -has:link'), '');
    assert.equal(removePostOnlyFilters('"猫 has:media" OR from:"犬 は" -has:links'), '"猫 has:media" OR from:"犬 は"');
    assert.equal(removePostOnlyFilters('CONTENT:"猫 の写真" OR 犬 -content:猫 has:links'), '犬');
    assert.equal(removePostOnlyFilters('猫 me:"水彩 が好き" OR -ME:猫'), '猫');
    assert.equal(removePostOnlyFilters('-"犬  写真" content:"猫 \\"写真\\""'), '-"犬  写真"');
});

test('検索条件を除かないときは空白や引用符を維持する', () => {
    for (const input of ['', ' 猫  OR  犬 ', 'has:other  "has:media"', 'has:mediaX OR has:"links', '"content:猫"  犬']) {
        assert.equal(removePostOnlyFilters(input), input);
    }
});
