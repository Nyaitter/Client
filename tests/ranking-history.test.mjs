import assert from 'node:assert/strict';
import test from 'node:test';
import { getRankingHistoryDays } from '../js/screens/rankingHistory.js';

test('keeps all seven JST calendar dates, separately preserving missing rank and score', () => {
    const days = getRankingHistoryDays({
        asOf: '2026-12-20T00:00:00Z',
        history: [
            { asOf: '2026-12-13T00:00:00Z', rank: 4, score: 12 },
            { asOf: '2026-12-13T23:59:00Z', rank: 7, score: null },
            { asOf: '2026-12-15T00:00:00Z', rank: null, score: 4 },
            { asOf: '2026-12-18T00:00:00Z', rank: 2, score: 9 },
            { asOf: '2026-12-20T00:00:00Z', rank: 3, score: 0 },
            { asOf: '2026-12-20T15:00:00Z', rank: 1, score: 13 },
            { asOf: null, rank: 9, score: 99 },
        ],
    });
    assert.deepEqual(days.map(({ rank, score }) => [rank, score]), [
        [7, null], [null, 4], [null, null], [null, null], [2, 9], [null, null], [3, 0],
    ]);
    const formatDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format;
    assert.equal(formatDate(days[0].date), '2026-12-14');
    assert.equal(formatDate(days.at(-1).date), '2026-12-20');
});

test('rejects missing asOf and leaves unsupported values empty', () => {
    assert.deepEqual(getRankingHistoryDays({ asOf: null }), []);
    const days = getRankingHistoryDays({
        asOf: '2027-01-03T00:00:00Z',
        history: [{ asOf: '2027-01-03T00:00:00Z', rank: 0, score: '27' }],
    });
    assert.equal(days[0].date.toISOString(), '2026-12-27T15:00:00.000Z');
    assert.deepEqual(days.map(({ rank, score }) => [rank, score]), Array.from({ length: 7 }, () => [null, null]));
});
