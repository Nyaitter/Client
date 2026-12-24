// Rate uses the two engagement channels; reaching a post itself is not engagement.
export function engagementRatePercent(reach, reaction, detail) {
    if (!(Number(reach) > 0) || !Number.isFinite(Number(reach))) return null;
    const counts = [reaction, detail].map(value => Number(value ?? 0));
    if (counts.some(value => !Number.isFinite(value) || value < 0)) return null;
    return (counts[0] + counts[1]) * 50 / Number(reach);
}

const formatters = new Map();
export function formatEngagementRate(percent, locale) {
    if (!Number.isFinite(percent) || percent < 0) return '—';
    const key = locale === 'emoji' ? 'ja' : locale;
    if (!formatters.has(key)) formatters.set(key, new Intl.NumberFormat(key, { style: 'percent', maximumFractionDigits: 2 }));
    return formatters.get(key).format(percent / 100);
}
