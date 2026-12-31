import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDetailedTimestampFormatter } from '../js/utils/detailedTimestamp.js';

test('履歴の日時は一覧ごとの言語で表示し、不明な日付は区別する', () => {
    for (const language of ['ja', 'en']) {
        globalThis.NyaitterI18n = { getLanguage: () => language, t: key => key };
        try {
            const format = createDetailedTimestampFormatter();
            for (const value of ['2026-01-02T01:23:00Z', '2025-02-20T14:50:00Z']) {
                const date = new Date(value);
                const time = new Intl.DateTimeFormat(language, { hour: 'numeric', minute: '2-digit', hour12: true });
                const day = new Intl.DateTimeFormat(language, { year: 'numeric', month: 'short', day: 'numeric' });
                assert.equal(format(value), `${time.format(date)} · ${day.format(date)}`);
            }
            assert.equal(format('invalid'), 'settings.common.unknown_date');
            assert.equal(format(null), 'settings.common.unknown_date');
        } finally {
            delete globalThis.NyaitterI18n;
        }
    }
});
