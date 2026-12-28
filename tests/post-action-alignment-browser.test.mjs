import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const deps = process.env.NYAITTER_BROWSER_DEPS || '/workspace/nyaitter-tasks/browser-deps';
const origin = 'http://127.0.0.1';
const mime = {
    '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
};

const author = { id: 2, name: 'あおい', handle_id: 'aoi', scid: 'aoi' };
const post = {
    id: 101, userid: author.id, author, content: '散歩の途中で猫に会いました。',
    created_at: '2026-12-27T02:40:00.000Z', attachments: [],
    reply_count: 2, repost_count: 3, like_count: 4, star_count: 0,
    liked_by_me: false, starred_by_me: false,
};
const actions = ['reply-button', 'repost-button', 'like-button', 'impression-button', 'star-button'];

async function openTimeline(context, style, theme) {
    const user = {
        id: 1, name: 'みけ', handle_id: 'mike', scid: 'mike', like: [], star: [], follow: [author.id],
        settings: {
            language: 'ja', ui_style: style, theme,
            color_theme: style === 'nyax' ? 'nyax' : 'nyaitter', home_tabs: ['foryou', 'following'],
        },
    };
    const timeline = { posts: [post], has_more: false, context: { users: [user, author] } };
    const api = {
        '/status': { client_limits: {}, client_config: {} },
        '/auth/me': { user },
        '/auth/accounts': { accounts: [{ user }] },
        '/auth/providers': { providers: [] },
        '/posts/page': timeline,
        '/posts/recommended': timeline,
        '/posts/101/like': { liked: true, count: 5 },
        '/posts/101/star': { starred: true, count: 1 },
    };

    await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith('/server/')) {
            return route.fulfill({ json: api[url.pathname.slice('/server'.length)] || {} });
        }
        const file = url.pathname === '/' ? '/index.html' : url.pathname;
        try {
            const body = await readFile(join(root, file));
            return route.fulfill({ body, contentType: mime[extname(file)] || 'application/octet-stream' });
        } catch (err) {
            if (err.code !== 'ENOENT') throw err;
            return route.fulfill({ status: 404 });
        }
    });

    const page = await context.newPage();
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    const row = page.locator('#timeline .post-actions').first();
    await row.waitFor();
    await page.locator('#loading-overlay.hidden').waitFor({ state: 'attached' });
    assert.equal(await page.locator('html').getAttribute('data-ui-style'), style);
    return row;
}

async function actionBoxes(cdp, rootNodeId, action) {
    const { nodeId } = await cdp.send('DOM.querySelector', {
        nodeId: rootNodeId,
        selector: `#timeline .post-actions .${action}`,
    });
    const { node } = await cdp.send('DOM.describeNode', { nodeId });
    const boxes = {};
    for (const box of [node, ...(node.pseudoElements || [])]) {
        const { model: { border } } = await cdp.send('DOM.getBoxModel', { backendNodeId: box.backendNodeId });
        boxes[box.pseudoType || 'button'] = {
            x: (border[0] + border[4]) / 2,
            y: (border[1] + border[5]) / 2,
        };
    }
    return boxes;
}

function assertCentered(box, center, label) {
    assert.ok(box, `${label} must exist`);
    for (const axis of ['x', 'y']) {
        const offset = box[axis] - center[axis];
        assert.ok(Math.abs(offset) < 0.25, `${label} ${axis.toUpperCase()} offset is ${offset.toFixed(2)}px`);
    }
}

async function pauseReactionMotion(row) {
    await row.evaluate((el) => {
        const observer = new MutationObserver((mutations) => {
            for (const { target } of mutations) {
                const effect = target.dataset.modernAction;
                const animation = target.getAnimations({ subtree: true })
                    .find(({ animationName }) => animationName === `modern-action-${effect}`);
                if (animation) {
                    animation.pause();
                    animation.currentTime = 0;
                }
            }
        });
        observer.observe(el, { subtree: true, attributeFilter: ['data-modern-action'] });
    });
}

test('post action icons and reaction fills stay centered', { timeout: 90_000 }, async (t) => {
    const { chromium } = await import(pathToFileURL(join(deps, 'node_modules/playwright/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || process.env.CHROME_PATH || '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());

    for (const style of ['modern', 'nyax']) {
        for (const [width, height] of [[390, 844], [1440, 900]]) {
            await t.test(`${style} ${width}×${height}`, async (t) => {
                const modern = style === 'modern';
                const mobile = width === 390;
                const theme = mobile ? 'light' : 'dark';
                const context = await browser.newContext({
                    viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
                    reducedMotion: 'no-preference', colorScheme: theme, serviceWorkers: 'block',
                });
                t.after(() => context.close());
                const row = await openTimeline(context, style, theme);
                const cdp = await context.newCDPSession(row.page());
                const { root: { nodeId } } = await cdp.send('DOM.getDocument');
                const idleCenters = new Map();

                for (const action of actions) {
                    const boxes = await actionBoxes(cdp, nodeId, action);
                    assertCentered(boxes.before, boxes.button, `${action} idle icon`);
                    if (modern) assertCentered(boxes.after, boxes.button, `${action} idle tap area`);
                    idleCenters.set(action, boxes.button);
                }

                await pauseReactionMotion(row);
                for (const [action, activeClass, effect] of [
                    ['like-button', 'liked', 'like'],
                    ['star-button', 'starred', 'bookmark'],
                ]) {
                    const button = row.locator(`.${action}`);
                    const outline = await button.evaluate((el) => getComputedStyle(el, '::before').maskImage);
                    await (mobile ? button.tap() : button.click());
                    await row.locator(`.${action}.${activeClass}:enabled`).waitFor();
                    if (modern) {
                        await row.locator(`.${action}[data-modern-action="${effect}"]`).waitFor();
                        for (const progress of [0.25, 0.5, 0.75]) {
                            const masks = await button.evaluate((el, progress) => {
                                const motion = el.getAnimations({ subtree: true })
                                    .find(({ animationName }) => animationName === `modern-action-${el.dataset.modernAction}`);
                                motion.currentTime = motion.effect.getTiming().duration * progress;
                                return [getComputedStyle(el, '::before').maskImage, getComputedStyle(el, '::after').maskImage];
                            }, progress);
                            assert.equal(masks[0], outline);
                            assert.notEqual(masks[1], 'none');
                            const boxes = await actionBoxes(cdp, nodeId, action);
                            assertCentered(boxes.before, boxes.button, `${action} icon at ${progress}`);
                            assertCentered(boxes.after, boxes.before, `${action} fill at ${progress}`);
                        }
                        await button.evaluate((el) => el.getAnimations({ subtree: true })
                            .find(({ animationName }) => animationName === `modern-action-${el.dataset.modernAction}`).finish());
                        await row.locator(`.${action}:not([data-modern-action])`).waitFor();
                    } else {
                        assert.equal(await button.getAttribute('data-modern-action'), null);
                    }
                    const boxes = await actionBoxes(cdp, nodeId, action);
                    assertCentered(boxes.button, idleCenters.get(action), `${action} active button`);
                    assertCentered(boxes.before, boxes.button, `${action} active icon`);
                    if (modern) assertCentered(boxes.after, boxes.button, `${action} active tap area`);
                    else assert.equal(boxes.after, undefined);
                    const fill = await button.evaluate((el) => getComputedStyle(el, '::before').maskImage);
                    assert.notEqual(fill, 'none');
                    assert.notEqual(fill, outline);
                }
            });
        }
    }
});
