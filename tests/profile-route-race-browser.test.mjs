import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const webkitPath = process.env.NYAITTER_WEBKIT_PATH;
const origin = 'http://nyaitter-fixture.invalid';
const fixture = `<!doctype html><html lang="ja"><meta charset="utf-8">
<style>.hidden{display:none}</style><body>
<div id="loading-overlay" aria-hidden="true" class="hidden"></div><div id="app-root"></div>
<a id="fixture-a">A</a><a id="fixture-b">B</a><a id="fixture-home" href="#">Home</a>
<script type="module" src="/fixture.mjs"></script>`;
const script = `
globalThis.NyaitterServerStatus = {};
document.documentElement.dataset.guestAccess = 'ready';
const pending = globalThis.fixturePending = {};
const requests = globalThis.fixtureRequests = [];
function deferred(key) {
    return new Promise((resolve, reject) => {
        pending[key] = {
            resolve(value) { delete pending[key]; resolve(value); },
            reject(error) { delete pending[key]; reject(error); },
        };
        requests.push(key);
    });
}
globalThis.fixtureUser = (id, name, me = '') => ({
    user: { id, name, me, handle: 'fixture-' + id, following_count: 1, follower_count: 2,
        post_count: 3, groups_total: 0, visibility: { following: 'public', followers: 'public', friends: 'public' } },
});
globalThis.NyaitterClientInstance = {
    request: (_method, path) => deferred('groups:' + path.split('/')[2]),
    users: {
        get: id => deferred('profile:' + id),
        getBatch: ids => deferred('mentions:' + ids.join(',')),
        getFollowing: async () => ({ users: [], has_more: false }),
        getFollowers: async () => ({ users: [], has_more: false }),
        getFriends: async () => ({ users: [], has_more: false }),
    },
    posts: { getPage: async () => ({ posts: [], has_more: false }) },
};
const { setupGlobalEventListeners } = await import('/js/events.js');
const { router } = await import('/js/router.js');
setupGlobalEventListeners();
await router();
globalThis.fixtureReady = true;
`;

for (const engine of ['Chromium','WPE WebKit']) test(engine + ' keeps the current profile/subtab or home after stale profile work',
    { skip: !deps || (engine === 'WPE WebKit' && !webkitPath), timeout: 120_000 }, async t => {
    const { chromium, webkit } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = engine === 'Chromium'
        ? await chromium.launch({ executablePath: process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/chromium',
            args: ['--no-sandbox','--disable-dev-shm-usage'] })
        : await webkit.launch({ executablePath: webkitPath });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 390, height: 780 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(12_000);
    await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: fixture });
        if (url.pathname === '/fixture.mjs') return route.fulfill({ contentType: 'text/javascript', body: script });
        if (/^\/css\/[a-zA-Z0-9.]+\.min\.css$/.test(url.pathname)) {
            const body = await readFile(new URL('..' + url.pathname, import.meta.url));
            return route.fulfill({ contentType: 'text/css', body });
        }
        if (!/^\/(?:js|vendor)\/[a-zA-Z0-9_./-]+\.js$/.test(url.pathname)) return route.fulfill({ status: 404, body: '' });
        const body = await readFile(new URL('..' + url.pathname, import.meta.url));
        return route.fulfill({ contentType: 'text/javascript', body });
    });
    const issues = [];
    page.on('pageerror', err => issues.push(err.message));
    await page.goto(origin);
    await page.waitForFunction(() => window.fixtureReady, null, { polling: 40 });
    const navigate = async (anchor, hash, request) => {
        const link = page.locator('#fixture-' + anchor);
        await link.evaluate((element, href) => element.href = href, hash);
        await link.click();
        if (request) await page.waitForFunction(key => window.fixturePending[key], request, { polling: 40 });
    };
    const settle = () => page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const resolveUser = (id, name, me = '') => page.evaluate(([id,name,me]) =>
        window.fixturePending['profile:' + id].resolve(window.fixtureUser(id,name,me)), [id,name,me]);
    const displayed = () => page.locator('#page-title-main').textContent();
    const active = () => page.locator('body').getAttribute('data-active-screen');
    const showing = name => page.waitForFunction(expected => document.querySelector('#page-title-main')?.textContent === expected,
        name, { polling: 40 });

    // A's normal profile response finishes after B has rendered.
    await navigate('a', '#profile/101', 'profile:101');
    await navigate('b', '#profile/102', 'profile:102');
    await resolveUser(102, 'Fixture B');
    await showing('Fixture B');
    await resolveUser(101, 'Fixture stale A');
    await settle();
    assert.equal(await displayed(), 'Fixture B', 'late A must not overwrite visible B');
    assert.equal(await active(), 'profile-screen');

    // Actual follow-list subtab: hash, title, and one selected tab stay aligned.
    await navigate('b', '#profile/102/following', 'profile:102');
    await resolveUser(102, 'Fixture B');
    const followers = page.locator('#profile-sub-tabs-container [data-sub-tab="followers"]');
    await followers.click();
    assert.equal(await followers.evaluate(element => element.classList.contains('active')), true);
    assert.equal(new URL(page.url()).hash, '#profile/102/followers');
    assert.equal(await displayed(), 'Fixture B');

    // Leaving while mention resolution is pending must not recreate the
    // profile header, its subtabs or the global loading state.
    await navigate('a', '#profile/103', 'profile:103');
    await resolveUser(103, 'Fixture mentioned A', '@8765');
    await page.waitForFunction(() => window.fixturePending['mentions:8765'], null, { polling: 40 });
    await navigate('home','#');
    await page.waitForFunction(() => document.body.dataset.activeScreen === 'main-screen', null, { polling: 40 });
    const home = await page.locator('#page-header-main').innerHTML();
    const departedProfile = await page.locator('#profile-header').innerHTML();
    await page.evaluate(() => window.fixturePending['mentions:8765'].resolve({ users: [] }));
    await settle();
    assert.equal(await page.locator('#page-header-main').innerHTML(), home);
    assert.equal(await page.locator('#profile-header').innerHTML(), departedProfile);
    assert.equal(await active(), 'main-screen');
    assert.equal(await page.locator('#profile-sub-tabs-container').count(), 0);

    // A failed response only appears if it is still the active profile.
    await navigate('a', '#profile/104', 'profile:104');
    await navigate('b', '#profile/105', 'profile:105');
    await resolveUser(105,'Fixture latest');
    await showing('Fixture latest');
    await page.evaluate(() => window.fixturePending['profile:104'].reject(new Error('synthetic stale error')));
    await settle();
    assert.equal(await displayed(), 'Fixture latest');
    assert.equal(await page.locator('#profile-header .profile-identity h2').textContent().then(s => s.trim()), 'Fixture latest');
    await navigate('a', '#profile/106', 'profile:106');
    await page.evaluate(() => window.fixturePending['profile:106'].reject(new Error('synthetic current error')));
    await page.getByText('profile.user_not_found', { exact: true }).waitFor();
    await navigate('b', '#profile/107', 'profile:107');
    await resolveUser(107, 'Fixture recovered');
    await showing('Fixture recovered');
    assert.equal(await page.locator('#loading-overlay').getAttribute('aria-hidden'), 'true');
    assert.deepEqual(issues, []);
    // A delayed group-tab lookup from the departed profile cannot navigate
    // back to its posts, or append its tab to the current user's profile.
    await navigate('a', '#profile/108/group:missing', 'profile:108');
    await page.evaluate(() => {
        const payload = window.fixtureUser(108, 'Fixture group owner');
        payload.user.groups_has_more = true;
        window.fixturePending['profile:108'].resolve(payload);
    });
    await page.waitForFunction(() => window.fixturePending['groups:108'], null, { polling: 40 });
    await navigate('b', '#profile/109', 'profile:109');
    await resolveUser(109, 'Fixture after group');
    await showing('Fixture after group');
    await page.evaluate(() => window.fixturePending['groups:108'].resolve({ groups: [], has_more: false }));
    await settle();
    assert.equal(new URL(page.url()).hash, '#profile/109');
    assert.equal(await displayed(), 'Fixture after group');
    assert.deepEqual(issues, []);
});
