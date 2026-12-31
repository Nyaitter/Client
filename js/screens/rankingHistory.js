import { getLanguage, t } from '../modules/i18n.js';
import { formatEngagementRate } from '../utils/engagementRate.js';

const DAY = 86400000;
const JST_OFFSET = 9 * 3600000;
const SVG_NS = 'http://www.w3.org/2000/svg';
const X0 = 8;
const X1 = 272;
const Y0 = 7;
const Y1 = 45;
const SERIES = [
    { key: 'rank', label: 'ranking.rank', valid: value => Number.isSafeInteger(value) && value > 0 },
    { key: 'score', label: 'ranking.score', valid: value => Number.isFinite(value) },
];

export function formatRankingScore(number, value) {
    return Number.isFinite(value) && value >= 0 ? number.format(value) : '—';
}

function dayInJapan(value) {
    if (typeof value !== 'string' || !value.trim()) return NaN;
    return Math.floor((Date.parse(value) + JST_OFFSET) / DAY);
}

export function getRankingHistoryDays({ asOf, history } = {}) {
    const endDay = dayInJapan(asOf);
    if (!Number.isFinite(endDay)) return [];
    const records = new Map();
    for (const record of Array.isArray(history) ? history : []) {
        const day = dayInJapan(record?.asOf);
        if (day >= endDay - 6 && day <= endDay) records.set(day, record);
    }
    return Array.from({ length: 7 }, (_, index) => {
        const day = endDay - 6 + index;
        const record = records.get(day);
        const values = Object.fromEntries(SERIES.map(({ key, valid }) => [
            key, valid(record?.[key]) ? record[key] : null,
        ]));
        return { date: new Date(day * DAY - JST_OFFSET), ...values };
    });
}

function html(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function svg(tag, attributes) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
}

function chart(days, series, format) {
    const row = html('div', 'ranking-history-chart');
    row.dataset.series = series.key;
    row.append(html('div', 'ranking-history-chart-label', t(series.label)));
    const values = days.map(day => day[series.key]);
    const present = values.filter(value => value !== null);
    if (!present.length) {
        row.append(html('p', 'ranking-history-missing', '—'));
        return row;
    }
    const low = Math.min(...present);
    const high = Math.max(...present);
    const axes = html('div', 'ranking-history-axis');
    const top = series.key === 'rank' ? low : high;
    const bottom = series.key === 'rank' ? high : low;
    axes.append(html('span', null, format(series.key, top)));
    if (top !== bottom) axes.append(html('span', null, format(series.key, bottom)));

    const plot = svg('svg', { 'aria-hidden': 'true' });
    const xPercent = x => `${100 * x / 280}%`;
    for (const y of top === bottom ? [(Y0 + Y1) / 2] : [Y0, Y1]) {
        plot.append(svg('line', { class: 'ranking-history-guide', x1: xPercent(X0), y1: y, x2: xPercent(X1), y2: y }));
    }
    let previous = null;
    const dots = [];
    values.forEach((value, i) => {
        if (value === null) {
            previous = null;
            return;
        }
        const x = xPercent(X0 + i * (X1 - X0) / 6);
        const y = top === bottom ? (Y0 + Y1) / 2 : Y0 + ((value - top) / (bottom - top)) * (Y1 - Y0);
        if (previous) {
            plot.append(svg('line', { x1: previous.x, y1: previous.y, x2: x, y2: y, class: 'ranking-history-line' }));
        }
        dots.push(svg('circle', { cx: x, cy: y, r: 2.75, class: 'ranking-history-dot' }));
        previous = { x, y };
    });
    plot.append(...dots);
    const plotWithDates = html('div', 'ranking-history-plot');
    const dates = html('div', 'ranking-history-dates');
    dates.append(html('span', null, days[0].dateLabel), html('span', null, days[6].dateLabel));
    plotWithDates.append(plot, dates);
    const layout = html('div', 'ranking-history-chart-layout');
    layout.dir = 'ltr';
    layout.setAttribute('aria-hidden', 'true');
    layout.append(axes, plotWithDates);
    row.append(layout);
    return row;
}

function dailyValues(days, format) {
    const details = html('details', 'ranking-history-values');
    details.append(html('summary', null, t('ranking.history_values')));
    const table = html('table');
    const head = table.createTHead().insertRow();
    for (const key of ['ranking.history_date', ...SERIES.map(series => series.label)]) {
        const th = html('th', null, t(key));
        th.scope = 'col';
        head.append(th);
    }
    const body = table.createTBody();
    for (const day of days) {
        const row = body.insertRow();
        const th = html('th', null, day.dateLabel);
        th.scope = 'row';
        row.append(th);
        for (const { key } of SERIES) row.insertCell().textContent = format(key, day[key]);
    }
    details.append(table);
    return details;
}

let historyFormatters;

export function formatRankingHistoryDays(days, metric, language) {
    if (!historyFormatters || historyFormatters.language !== language) {
        historyFormatters = {
            language,
            number: new Intl.NumberFormat(language, { maximumSignificantDigits: 21 }),
            date: new Intl.DateTimeFormat(language, {
                timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric',
            }),
        };
    }
    const { number, date } = historyFormatters;
    const formatted = Object.fromEntries(SERIES.map(({ key }) => [key, new Map()]));
    const format = (key, value) => {
        const values = formatted[key];
        if (!values.has(value)) {
            values.set(value, key === 'score' && metric === 'aneus_rate'
                ? formatEngagementRate(value, language) : formatRankingScore(number, value));
        }
        return values.get(value);
    };
    const labels = days.map(day => ({ ...day, dateLabel: date.format(day.date) }));
    return { labels, format };
}

function render(panel, data) {
    const days = getRankingHistoryDays(data);
    const title = html('div', 'ranking-history-title', t('ranking.history_title'));
    title.id = `${panel.id}-title`;
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-labelledby', title.id);
    if (!days.some(day => SERIES.some(({ key }) => day[key] !== null))) {
        panel.replaceChildren(title, html('p', 'ranking-history-missing', t('ranking.history_empty')));
        return;
    }
    const { labels, format } = formatRankingHistoryDays(days, data.metric, getLanguage());
    panel.replaceChildren(title, ...SERIES.map(series => chart(labels, series, format)), dailyValues(labels, format));
}

export function bindRankingHistory(trigger, panel, data, signal) {
    if (signal?.aborted) return () => {};
    const events = new AbortController();
    const options = { signal: events.signal };
    panel.classList.add('ranking-history');
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', panel.id);

    let hovered = false;
    let focused = false;
    let pinned = false;
    let dismissed = false;
    let rendered = false;
    let leaveTimer;
    const contains = node => node instanceof Node && (trigger.contains(node) || panel.contains(node));
    function update() {
        const open = !dismissed && (pinned || focused || hovered);
        if (open && !rendered) {
            render(panel, data);
            rendered = true;
        }
        panel.hidden = !open;
        trigger.setAttribute('aria-expanded', String(open));
    }
    function close(restoreFocus = false) {
        pinned = false;
        dismissed = true;
        if (restoreFocus && panel.contains(document.activeElement)) trigger.focus();
        update();
    }
    for (const target of [trigger, panel]) {
        target.addEventListener('pointerenter', event => {
            if (event.pointerType !== 'mouse' && (event.pointerType !== 'pen' || event.buttons !== 0)) return;
            clearTimeout(leaveTimer);
            if (!hovered && !contains(event.relatedTarget)) dismissed = false;
            hovered = true;
            update();
        }, options);
        target.addEventListener('pointerleave', event => {
            if (!hovered || event.pointerType === 'touch' || contains(event.relatedTarget)) return;
            clearTimeout(leaveTimer);
            leaveTimer = setTimeout(() => {
                hovered = false;
                update();
            }, 100);
        }, options);
        target.addEventListener('focusin', event => {
            if (target === trigger && !trigger.matches(':focus-visible')) return;
            if (!contains(event.relatedTarget)) dismissed = false;
            focused = true;
            update();
        }, options);
        target.addEventListener('focusout', event => {
            if (contains(event.relatedTarget)) return;
            focused = false;
            update();
        }, options);
    }
    trigger.addEventListener('click', () => {
        if (pinned) close();
        else {
            dismissed = false;
            pinned = true;
            update();
        }
    }, options);
    document.addEventListener('pointerdown', event => {
        if (!panel.hidden && !contains(event.target)) close();
    }, options);
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || panel.hidden || event.defaultPrevented) return;
        if (contains(document.activeElement)) event.preventDefault();
        close(true);
    }, options);
    function cleanup() {
        signal?.removeEventListener('abort', cleanup);
        events.abort();
        clearTimeout(leaveTimer);
        close();
    }
    signal?.addEventListener('abort', cleanup, { once: true });
    return cleanup;
}
