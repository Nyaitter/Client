import assert from 'node:assert/strict';
import test from 'node:test';
import { formatRankingScore, getRankingHistoryDays } from '../js/screens/rankingHistory.js';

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

test('fractional ANEUs remain distinct from an unavailable score in the rank card and history', () => {
    const number = new Intl.NumberFormat('ja-JP');
    assert.equal(formatRankingScore(number, 1.67), '1.67');
    assert.equal(formatRankingScore(number, 0), '0');
    assert.equal(formatRankingScore(number, null), '—');
    assert.equal(formatRankingScore(number, -1), '—');
    const asOf = '2026-12-20T00:00:00.000Z';
    assert.equal(getRankingHistoryDays({ asOf, history: [{ asOf, rank: 2, score: 1.67 }] }).at(-1).score, 1.67);
});

test('reach-based rate excludes reach from the engagement numerator and formats percentages', async () => {
    const { engagementRatePercent, formatEngagementRate } = await import('../js/utils/engagementRate.js');
    assert.equal(engagementRatePercent(10, 2, 4), 30);
    assert.equal(engagementRatePercent(2, 1, 1), 50);
    assert.equal(engagementRatePercent(10, 0, 0), 0);
    assert.equal(engagementRatePercent(0, 2, 0), null);
    assert.equal(engagementRatePercent(1, 3, 2), 250);
    assert.equal(formatEngagementRate(12.34, 'ja'), '12.34%');
    assert.equal(formatEngagementRate(null, 'ja'), '—');
});

test('chart axes and daily rows share localized labels for the same values', async () => {
    const { formatRankingHistoryDays } = await import('../js/screens/rankingHistory.js');
    const asOf = '2026-12-20T19:00:00Z';
    const days = getRankingHistoryDays({
        asOf,
        history: [{ asOf, rank: 1234, score: 12.34 }],
    });
    const { labels, format } = formatRankingHistoryDays(days, 'aneus_rate', 'de-DE');
    assert.equal(labels[0].dateLabel, '15.12.');
    assert.equal(labels.at(-1).dateLabel, '21.12.');
    assert.equal(format('rank', labels.at(-1).rank), '1.234');
    assert.equal(format('score', labels.at(-1).score), '12,34 %');
    assert.equal(format('score', labels[0].score), '—');
    assert.equal(format('score', labels.at(-1).score), '12,34 %');
    const english = formatRankingHistoryDays(days, "aneus_rate", "en-US");
    assert.equal(english.format("rank", 1234), "1,234");
    assert.equal(english.labels.at(-1).dateLabel, "12/21");
});
