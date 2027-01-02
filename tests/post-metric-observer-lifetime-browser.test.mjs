import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('realtime post metrics release detached cards and keep deferred counts for a retained card', { timeout: 45000 }, async (t) => {
    let connection;
    let subscribed;
    const ready = new Promise(resolve => { subscribed = resolve; });
    const client = await openClient({
        transformAsset: (file, body) => file !== 'index.html' ? body : `<!doctype html><body><div id="rows"></div><script>
            window.metricTargets = new Map();
            window.metricNear = new WeakMap();
            window.IntersectionObserver = class extends IntersectionObserver {
                constructor(callback, options) {
                    super((entries, observer) => {
                        if (options?.rootMargin === '480px 0px') {
                            for (const entry of entries) window.metricNear.set(entry.target, entry.isIntersecting);
                        }
                        callback(entries, observer);
                    }, options);
                    this.isMetricFixture = options?.rootMargin === '480px 0px';
                }
                observe(target) {
                    if (this.isMetricFixture) window.metricTargets.set(target, true);
                    return super.observe(target);
                }
                unobserve(target) {
                    if (this.isMetricFixture) window.metricTargets.delete(target);
                    return super.unobserve(target);
                }
            };
        </script></body>`,
        onRealtime: socket => {
            connection = socket;
            socket.onMessage(data => {
                if (JSON.parse(data).type === 'posts:subscribe') subscribed();
            });
        },
    });
    t.after(client.close);
    const { page, errors } = client;
    await page.evaluate(async () => {
        window.NyaitterClientConfig = { apiWebSocketUrl: () => `ws://${location.host}/realtime` };
        window.NyaitterClientInstance = { ui: { getSummary: async () => null } };
        const { setCurrentUser } = await import('/js/state.js');
        const { subscribeToChanges } = await import('/js/modules/realtime.js');
        setCurrentUser({ id: 17 });
        subscribeToChanges();
        window.mountMetricCard = (top = 0) => {
            const rows = document.getElementById('rows');
            rows.style.paddingTop = top + 'px';
            rows.innerHTML = '<article class="post" data-post-id="100" data-action-target-id="100"><main class="post-main"><div class="post-actions"><div class="post-action"><button class="like-button"></button><span class="post-action-count">1</span></div></div></main></article>';
            rows.firstElementChild._nyaitterPost = { id: 100, like_count: 1 };
        };
    });
    await ready;
    const sendCount = count => connection.send(JSON.stringify({ type: 'post_metrics', post_id: 100, like_count: count }));
    const row = page.locator('.post');
    const count = row.locator('.post-action-count');
    for (let i = 2; i < 8; i++) {
        await page.evaluate(() => window.mountMetricCard());
        sendCount(i);
        await page.waitForFunction(i => document.querySelector('.post-action-count')?.textContent === String(i), i);
    }
    assert.equal(await page.evaluate(() => window.metricTargets.size), 1);

    await page.evaluate(() => window.mountMetricCard(3000));
    sendCount(8);
    await page.waitForFunction(() => {
        const card = document.querySelector('.post');
        return card.querySelector('.post-action-count').textContent === '8'
            && window.metricNear.get(card) === false;
    });
    sendCount(9);
    await page.waitForFunction(() => document.querySelector('.post')._nyaitterPost.like_count === 9);
    assert.equal(await count.textContent(), '8');

    await page.evaluate(async () => {
        const card = document.querySelector('.post');
        card.dataset.retained = '';
        window.retainedMetricCard = card;
        card.remove();
        await new Promise(resolve => requestAnimationFrame(resolve));
    });
    assert.equal(await page.evaluate(() => window.metricTargets.size), 0);
    await page.evaluate(() => {
        const rows = document.getElementById('rows');
        rows.style.paddingTop = '0';
        rows.append(window.retainedMetricCard);
    });
    assert.equal(await count.textContent(), '9');
    sendCount(10);
    await page.waitForFunction(() => document.querySelector('.post-action-count').textContent === '10');
    assert.deepEqual(errors, []);
});
