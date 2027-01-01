import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import bundles from '../../tools/stylesheetBundles.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const origin = 'http://127.0.0.1:18527';
// Exercise source changes before generating the release's immutable assets.
async function fixtureAsset(file, source) {
    if (source) {
        if (/^dist\/[a-f0-9]+\/startup\.js$/.test(file)) return Buffer.from('import "/bootstrap.js";');
        const name = /^css\/(\w+)\.[a-f0-9]+\.min\.css$/.exec(file)?.[1];
        if (Object.hasOwn(bundles, name)) {
            const parts = await Promise.all(bundles[name].map(part => readFile(join(root, 'css', `${part}.css`), 'utf8')));
            return Buffer.from(parts.join('\n'));
        }
    }
    return readFile(join(root, file));
}
const mime = {
    '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png',
};

async function loadPlaywright() {
    const candidates = [
        process.env.NYAITTER_BROWSER_DEPS,
        '/workspace/nyaitter-tasks/browser-deps/node_modules',
        '/workspace/work/nlaser_browser_deps/node_modules',
        '/workspace/work/pw-deps',
    ].filter(Boolean);
    for (const base of candidates) {
        for (const entry of ['playwright-core/index.mjs', 'playwright/index.mjs', 'node_modules/playwright-core/index.mjs', 'node_modules/playwright/index.mjs']) {
            try {
                return await import(pathToFileURL(join(base, entry)));
            } catch (_) {}
        }
    }
    throw new Error('playwright-core was not found');
}

export function makePosts(count, { startId = 100, urlEvery = 0 } = {}) {
    const posts = [];
    for (let i = 0; i < count; i += 1) {
        const id = startId + i;
        const content = urlEvery && i % urlEvery === 1
            ? `ポスト ${id} のリンク付き本文です。\nhttps://example.com/article/${id}`
            : `ポスト ${id} の本文です。`;
        posts.push({
            id,
            userid: 17,
            content,
            author: { id: 17, name: 'Viewer', handle_id: 'viewer' },
            created_at: `2026-12-28T00:${String(i).padStart(2, '0')}:00Z`,
        });
    }
    return posts;
}

export function postRoutes(postById) {
    return async ({ api, json }) => {
        let match;
        if ((match = api.match(/^\/posts\/(\d+)\/thread$/))) {
            return json({
                post: postById.get(match[1]),
                ancestors: [],
                replies: [],
                has_more: false,
                list_page: { order: 'related', posts: [], has_more: false },
            }), true;
        }
        if ((match = api.match(/^\/posts\/(\d+)\/activity$/))) return json({ counts: { quotes: 0 } }), true;
        if ((match = api.match(/^\/posts\/(\d+)\/replies$/))) return json({ replies: [], has_more: false }), true;
        if ((match = api.match(/^\/posts\/(\d+)\/related$/))) return json({ posts: [], has_more: false }), true;
        if (api === '/notes/bulk') return json({ notes: {} }), true;
        if ((match = api.match(/^\/posts\/(\d+)$/))) return json({ post: postById.get(match[1]) }), true;
        return false;
    };
}

// Shared simulated private draft CAS API for adjacent composer tests.
// Explicit onApi fixtures can override it to exercise real conflicts/failures.
export function createDraftFixture() {
    const records = new Map();
    function get(account) {
        if (!records.has(account)) records.set(account,{revision:0,state:{full:null,quick:null,manual:[]}});
        return records.get(account);
    }
    return {
        async handle({api,url,route}) {
            if(api!=='/post-drafts')return false;
            const request=route.request(),method=request.method();
            const data=method==='PUT'?request.postDataJSON():null;
            const account=Number(data?.as_user_id??url.searchParams.get('as_user_id')??17);
            const record=get(account);
            if(method==='GET'){await route.fulfill({json:record});return true;}
            if(method==='PUT'){
                if(data.base_revision!==record.revision){
                    await route.fulfill({status:409,json:{error:'draft_revision_conflict',...record}});
                }else{
                    record.revision++;record.state=data.state;
                    await route.fulfill({json:record});
                }
                return true;
            }
            return false;
        },
        prependManual(account,drafts){const record=get(account);record.state.manual.unshift(...drafts);record.revision++;},
        state(account=17){return structuredClone(get(account).state);},
    };
}

export async function openClient({
    mobile = true,
    engine = process.env.NYAITTER_TEST_ENGINE || 'chromium',
    source = process.env.NYAITTER_TEST_SOURCE === '1',
    width,
    height,
    theme = 'light',
    posts = [],
    urlCardDelay = 0,
    onApi = null,
    onExternalRoute = null,
    onRealtime = null,
    manifestOverrides = {},
    transformAsset = null,
    accountSettings = {},
    initialHash = '',
    initialLocalStorage = null,
    reducedMotion = 'reduce',
} = {}) {
    const { [engine]: browserType } = await loadPlaywright();
    const browser = await browserType.launch(engine === 'chromium' ? {
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || process.env.CHROME_PATH || '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    } : { executablePath: process.env.NYAITTER_WEBKIT_PATH });
    const viewport = {
        width: width || (mobile ? 390 : 1280),
        height: height || (mobile ? 844 : 720),
    };
    const context = await browser.newContext({
        viewport,
        isMobile: mobile,
        hasTouch: mobile,
        locale: 'ja',
        serviceWorkers: 'block',
        reducedMotion,
    });
    if (onRealtime) await context.routeWebSocket(/\/realtime/, onRealtime);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    if(initialLocalStorage) await page.addInitScript(values=>{
        for(const [key,value] of Object.entries(values))localStorage.setItem(key,value);
    },initialLocalStorage);
    const account = {
        id: 17,
        name: 'Viewer',
        handle_id: 'viewer',
        settings: { theme, large_post_display: 'clamp', ...accountSettings },
    };
    const errors = [];
    const draftFixture=createDraftFixture();
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
        window.__cls = 0;
        window.__shifts = [];
        try {
            new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                    if (entry.hadRecentInput) continue;
                    window.__cls += entry.value;
                    const sources = (entry.sources || []).slice(0, 4).map((source) => ({
                        className: typeof source.node?.className === 'string' ? source.node.className : '',
                        id: source.node?.id || '',
                    }));
                    window.__shifts.push({ value: entry.value, sources });
                }
            }).observe({ type: 'layout-shift', buffered: true });
        } catch (_) {}
    });
    await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) {
            if (onExternalRoute && await onExternalRoute({route,url})) return;
            return route.abort();
        }
        const path = url.pathname;
        if (!path.startsWith('/fixture-api/')) {
            const file = path === '/' ? 'index.html' : path.slice(1);
            if (file === 'manifest.json') {
                const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
                return route.fulfill({ json: { ...manifest, api_url: '/fixture-api', client_nap: 'fixture/client', ...manifestOverrides } });
            }
            try {
                let body = await fixtureAsset(file, source);
                if (transformAsset) body = transformAsset(file, body);
                return route.fulfill({ contentType: mime[extname(file)] || 'application/octet-stream', body });
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
                return route.fulfill({ status: 404, body: '' });
            }
        }
        const api = path.slice('/fixture-api'.length);
        const json = (value) => route.fulfill({ json: value });
        if (onApi && await onApi({ api, url, json, route })) return;
        if (await draftFixture.handle({api,url,route})) return;
        let body = {};
        if (api === '/status') body = { client_limits: {}, client_config: {} };
        if (api === '/auth/me') body = { user: account };
        if (api === '/auth/providers') body = { providers: [], guestBrowsingAllowed: true };
        if (api === '/posts/page') body = { posts, context: { users: [account] }, has_more: false };
        if (api === '/url-cards') {
            if (urlCardDelay) await new Promise((resolve) => setTimeout(resolve, urlCardDelay));
            const target = new URL(url.searchParams.get('url'));
            body = {
                card: {
                    type: 'link',
                    title: `Preview ${target.pathname} の長いタイトルです`,
                    description: '説明文です。カードの縦幅を増やすための二行ぶんの説明がここに入ります。さらに文字を足しています。',
                    url: target.href,
                    hostname: target.hostname,
                },
            };
        }
        return json(body);
    });
    await page.goto(`${origin}/${initialHash}`);
    const close = () => browser.close();
    return { browser, context, page, errors, account, close };
}

export async function topVisiblePostId(page) {
    return page.evaluate(() => {
        for (const element of document.querySelectorAll('#timeline > .post[data-post-id]')) {
            if (element.getBoundingClientRect().bottom > 0) return element.dataset.postId;
        }
        return null;
    });
}

export async function postTop(page, id) {
    return page.evaluate((postId) => {
        const element = document.querySelector(`#timeline > .post[data-post-id="${postId}"]`);
        return element ? Math.round(element.getBoundingClientRect().top * 10) / 10 : null;
    }, id);
}

export function dispatchPostClick(page, id) {
    return page.evaluate((postId) => {
        const element = document.querySelector(`#timeline > .post[data-post-id="${postId}"] .post-content`);
        element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    }, id);
}

export async function openNewPostComposer(page) {
    const desktop = page.locator('#left-nav .nav-item-post:visible');
    if (page.viewportSize().width > 544) {
        await desktop.click();
    } else {
        await page.locator('#page-header > #account-button').click();
        await page.locator('.mobile-sidebar-panel .nav-item-post').click();
    }
    const modal = page.locator('#post-modal:not(.hidden)');
    await modal.locator('#post-content').waitFor();
    return modal;
}
