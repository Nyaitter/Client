import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const origin = 'http://127.0.0.1:18539';
const indexName = 'nyaitter-advanced-themes.json';

for (const engine of ['chromium', 'webkit']) test(`Advanced theme index lookup, no full-list fallback and account isolation (${engine})`, {
    skip: !deps || (engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH), timeout: 30000,
}, async t => {
    const { [engine]: browserType } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await browserType.launch(engine === 'chromium' ? {
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/chromium',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    } : { executablePath: process.env.NYAITTER_WEBKIT_PATH });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' });
        if (!/^\/(?:js|css|vendor)\/[a-zA-Z0-9_./-]+\.(?:js|css)$/.test(url.pathname)) return route.fulfill({ status: 404, body: '' });
        const body = await readFile(new URL('..' + url.pathname, import.meta.url));
        return route.fulfill({ contentType: extname(url.pathname) === '.css' ? 'text/css' : 'application/javascript', body });
    });
    await page.goto(origin);
    const result = await page.evaluate(async name => {
        const { setCurrentUser } = await import('/js/state.js');
        const theme = await import('/js/modules/advancedTheme.js');
        const calls = [];
        const payload = id => ({ active_id: null, themes: [{ id, key: id + '-key', title: id }] });
        const api = (label, lookup, read) => ({
            request: async (method, path, options) => {
                calls.push([label, method, path, options.query]);
                return lookup(options.query);
            },
            requestResponse: async (path, options) => {
                calls.push([label, 'download', path, options.query]);
                return { ok: true, text: async () => JSON.stringify(await read(options.query.file_id)) };
            },
        });
        function change(id, client) {
            setCurrentUser({ id });
            globalThis.NyaitterClientInstance = client;
            theme.clearAdvancedThemeState();
        }

        const current = api('current', () => ({ file: { id: 'index-current', name } }), () => payload('current'));
        change(1, current);
        const found = await theme.loadAdvancedThemeIndex();
        const foundCalls = calls.splice(0);

        const missingApi = api('missing', () => ({ file: null }), () => { throw new Error('unexpected download'); });
        change(2, missingApi);
        const missing = await theme.loadAdvancedThemeIndex();
        const missingCalls = calls.splice(0);

        const legacyApi = api('legacy', q => q.offset
            ? { files: [{ id: 'index-old', name }], total_files: 1001 }
            : { files: Array.from({ length: 1000 }, (_, i) => ({ id: String(i), name: 'file-' + i })), total_files: 1001 },
        () => payload('legacy'));
        change(3, legacyApi);
        const legacyRejected = await theme.loadAdvancedThemeIndex().then(() => false, () => true);
        const legacyCalls = calls.splice(0);

        let release, started;
        const blocker = new Promise(resolve => { release = resolve; });
        const downloadStarted = new Promise(resolve => { started = resolve; });
        const prior = api('prior', () => ({ file: { id: 'index-prior', name } }), async () => {
            started();
            await blocker;
            return payload('prior');
        });
        change(4, prior);
        const pending = theme.syncAdvancedThemeSession();
        await downloadStarted;
        change(5, current);
        await theme.syncAdvancedThemeSession();
        release();
        await pending;
        const afterRace = await theme.loadAdvancedThemeIndex();
        return { found, foundCalls, missing, missingCalls, legacyRejected, legacyCalls, afterRace };
    }, indexName);
    assert.deepEqual(result.found.themes.map(x => x.id), ['current']);
    assert.deepEqual(result.foundCalls, [
        ['current', 'GET', '/uploads/storage', { lookup_name: indexName }],
        ['current', 'download', '/uploads/download', { file_id: 'index-current' }],
    ]);
    assert.deepEqual(result.missing.themes, []);
    assert.equal(result.missingCalls.length, 1);
    assert.equal(result.legacyRejected, true);
    assert.deepEqual(result.legacyCalls, [['legacy', 'GET', '/uploads/storage', { lookup_name: indexName }]]);
    assert.deepEqual(result.afterRace.themes.map(x => x.id), ['current']);
});
