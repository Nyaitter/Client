import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const origin = 'http://nyaitter-fixture.invalid';
const fixture = `<!doctype html><html lang="ja"><meta charset="utf-8">
<link rel="stylesheet" href="/css/variables.css">
<link rel="stylesheet" href="/css/settings.css">
<link rel="stylesheet" href="/css/core.css">
<link rel="stylesheet" href="/css/markdownFeature.css">
<link rel="stylesheet" href="/css/adaptive.css">
<body>
<div data-settings-panel="status"></div>
<div data-settings-panel="status-factors"></div>
<article class="post">
  <button type="button" class="post-menu-btn">投稿メニュー</button>
  <div class="post-body"></div>
</article>
<script type="module" src="/fixture.mjs"></script>`;

const script = String.raw`
const dictionary = await fetch('/langs/ja.json').then(response => response.json());
globalThis.NyaitterI18n = {
    getLanguage: () => 'ja',
    t: (key, args = {}) => (dictionary[key] || key).replace(/\{(\w+)\}/g, (match, name) => args[name] ?? match),
};
const { setCurrentUser } = await import('/js/state.js');
const { bindSettingsStatus } = await import('/js/screens/settings/status.js');
const { bindSettingsTrustFactors } = await import('/js/screens/settings/trustFactors.js');
const { renderCommunityNoteCard, openCommunityNoteModal } = await import('/js/modules/postActions.js');

setCurrentUser({ id: 1, settings: {} });
const rank = (rank) => ({ rank, label: rank, description: rank + 'の説明', benefits: [], restrictions: [] });
const categories = [
    { axis: 'trust', category: 'post_reactions', count: 2, points: 2.5 },
    { axis: 'risk', category: 'report_approved', count: 1, points: 1 },
];
const calls = globalThis.fixtureCalls = [];
globalThis.NyaitterClientInstance = {
    users: { getStatus: async () => ({ trust: { ...rank('Credible'), ranks: ['Neutral', 'Credible', 'Reliable'].map(rank) } }) },
    request: async (_method, path, { query } = {}) => {
        if (path.endsWith('/summary')) return {
            trust: { rank: 'Credible', score: 14.2, nextRank: 'Reliable', nextAt: 40 },
            risk: { score: 1.5, level: 'caution' },
            categories,
        };
        calls.push(query);
        return {
            items: categories.filter(c => (!query.axis || query.axis === c.axis) && (!query.category || query.category === c.category))
                .map((category, index) => ({ ...category, id: index, occurredAt: '2026-12-24T17:20:00.000Z', effective: category.points })),
            hasMore: false,
        };
    },
    notes: {
        getReasonTags: async () => ({ tags: [
            { side: 'create', code: 'context', label: '背景情報の補足' },
            { side: 'positive', code: 'sources', label: '出典が明確' },
        ] }),
        rate: async (id, data) => {
            calls.push({ id, ...data });
            return { myRating: true, helpfulCount: 2 };
        },
        create: async (id, data) => {
            calls.push({ id, ...data });
            return { note: { id: 2 } };
        },
        list: async () => ({ notes: [] }),
    },
};
const body = document.querySelector('.post-body');
const post = { id: 42, community_notes: [{
    id: 1, userId: 2, status: 'public', content: '冬の観察会。'.repeat(130) + '続きの末尾',
    reasons: [{ code: 'context' }], helpfulCount: 1,
    sources: [
        { url: 'https://example.org/observatory/guide', title: '観察会の公式案内' },
        { url: 'https://example.org/observatory/guide' },
        { url: 'javascript:invalid' },
        { url: 'https://user:pass@example.org/private' },
        { url: 'https://user@example.org/private-user-only' },
    ],
}] };
document.querySelector('.post-menu-btn').addEventListener('click', () => openCommunityNoteModal(post.id, post, body));
await bindSettingsStatus(document)();
await bindSettingsTrustFactors(document)();
await renderCommunityNoteCard(post, body, { immediate: true });
globalThis.fixtureReady = true;
`;

test('TrustRank and community notes support narrow layouts and keyboard controls', {
    skip: !deps, timeout: 45_000,
}, async (t) => {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/chromium',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 340, height: 800 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(7_000);
    await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: fixture });
        if (url.pathname === '/fixture.mjs') return route.fulfill({ contentType: 'text/javascript', body: script });
        const contentType = { '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
        const extension = url.pathname.match(/\.[a-z]+$/)?.[0];
        if (!/^\/(js|css|langs)\/[a-zA-Z0-9_./-]+$/.test(url.pathname) || !contentType[extension]) {
            return route.fulfill({ status: 404, body: '' });
        }
        const body = await readFile(new URL('..' + url.pathname, import.meta.url));
        return route.fulfill({ contentType: contentType[extension], body });
    });
    const issues = [];
    page.on('pageerror', (error) => issues.push(error.message));
    await page.goto(origin);
    await page.waitForFunction(() => globalThis.fixtureReady);

    const rank = page.getByRole('button', { name: 'Reliable', exact: true });
    await rank.press('Enter');
    assert.equal(await rank.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.settings-status-card > h4').textContent(), 'Reliable');
    assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuenow'), '14.2');

    const category = page.getByRole('button', { name: /^確認された違反/ });
    await category.press('Space');
    assert.equal(await category.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.role), 'list-heading');
    assert.equal(await page.locator('.settings-trustfactors-factor-meta').getAttribute('datetime'), '2026-12-24T17:20:00.000Z');
    await page.getByRole('button', { name: '「確認された違反」の絞り込みを解除' }).press('Enter');
    assert.equal(await category.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(await page.evaluate(() => globalThis.fixtureCalls.slice(0, 3)), [
        { limit: 20 }, { limit: 20, axis: 'risk', category: 'report_approved' }, { limit: 20, axis: 'risk' },
    ]);

    const card = page.locator('.community-note-card');
    // https の出典だけを出し、同じURLは1回にまとめ、認証情報付きURL（user:pass@ / user@）は除外する。
    const links = card.getByRole('link');
    assert.deepEqual(await links.evaluateAll((els) => els.map((el) => el.getAttribute('href'))), [
        'https://example.org/observatory/guide',
    ]);
    assert.equal(await links.first().textContent(), '観察会の公式案内');
    const expand = card.getByRole('button', { name: '続きを読む' });
    await expand.press('Enter');
    assert.equal(await card.getByRole('button', { name: '閉じる' }).count(), 1);
    assert.match(await card.locator('.community-note-text').textContent(), /続きの末尾$/);
    await card.getByRole('button', { name: '閉じる' }).press('Enter');
    assert.equal(await card.getByRole('button', { name: '続きを読む' }).count(), 1);
    assert.doesNotMatch(await card.locator('.community-note-text').textContent(), /続きの末尾$/);
    await card.getByRole('button', { name: '続きを読む' }).press('Enter');

    // 評価パネル: 2択ボタンはなく、選んだ理由の多数派から helpful を自動算出する。
    const panel = card.locator('.community-note-rate-panel');
    await card.getByRole('button', { name: 'ノートを評価' }).press('Enter');
    await panel.waitFor({ state: 'visible' });
    assert.equal(await card.getByRole('button', { name: 'ノートを評価' }).isVisible(), false);
    const submitRating = card.getByRole('button', { name: 'この内容で評価' });
    assert.equal(await submitRating.isDisabled(), true);
    const reason = card.getByRole('button', { name: '出典が明確' });
    await reason.press('Space');
    assert.equal(await reason.getAttribute('aria-pressed'), 'true');
    assert.equal(await submitRating.isDisabled(), false);
    await reason.press('Space');
    assert.equal(await reason.getAttribute('aria-pressed'), 'false');
    assert.equal(await submitRating.isDisabled(), true);
    await card.getByRole('button', { name: 'キャンセル' }).press('Enter');
    await panel.waitFor({ state: 'hidden' });
    assert.equal(await card.getByRole('button', { name: 'ノートを評価' }).isVisible(), true);

    await card.getByRole('button', { name: 'ノートを評価' }).press('Enter');
    await reason.press('Space');
    await submitRating.press('Enter');
    await card.locator('.community-note-rated-label').waitFor({ state: 'visible' });
    assert.equal(await card.locator('.community-note-rated-label').textContent(), '評価済み ✓');
    assert.equal(await panel.isVisible(), false);
    assert.deepEqual(await page.evaluate(() => globalThis.fixtureCalls.at(-1)), { id: 1, helpful: true, reasons: ['sources'] });

    // 作成モーダル: 出典URL欄はなく「内容・ソース」にまとめて入力する。Escape では閉じない。
    const menu = page.getByRole('button', { name: '投稿メニュー' });
    const modal = page.locator('#community-note-create-modal');
    await menu.press('Enter');
    await modal.waitFor({ state: 'visible' });
    assert.equal(await modal.getAttribute('role'), 'dialog');
    assert.equal(await modal.locator('.community-note-modal-title').textContent(), 'コミュニティノートを作成');
    assert.equal(await modal.locator('#community-note-source').count(), 0);
    await page.keyboard.press('Escape');
    assert.equal(await modal.count(), 1);
    await modal.locator('#community-note-cancel').press('Enter');
    await modal.waitFor({ state: 'detached' });

    await menu.press('Enter');
    await modal.waitFor({ state: 'visible' });
    await modal.getByLabel('内容・ソース').fill('公式案内を確認しました。');
    assert.equal(await modal.locator('#community-note-content-count').textContent(), '12 / 1000');
    await modal.getByRole('checkbox', { name: '背景情報の補足' }).check();
    await modal.getByRole('button', { name: '送信' }).click();
    await modal.waitFor({ state: 'detached' });
    assert.deepEqual(await page.evaluate(() => globalThis.fixtureCalls.at(-1)), {
        id: 42, content: '公式案内を確認しました。', reasons: ['context'],
    });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(issues, []);
});
