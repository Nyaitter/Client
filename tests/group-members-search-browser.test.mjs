import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const entries = Array.from({ length: 220 }, (_, index) => {
    const id = index + 1;
    return { membership: { user_id: id, role_id: id === 2 ? 'owner' : 'member', status: 'active' },
        user: { id, name: id === 211 ? 'Late Target' : id >= 101 && id <= 165 ? 'Match ' + id : 'User ' + id } };
});
const group = id => ({ id, name: 'Fixture ' + id, owner_id: 17, visibility: 'open',
    member_count: entries.length, membership: { status: 'active', role_id: 'owner' },
    roles: [{ id: 'owner', name: 'Owner', permissions: ['admin'] }, { id: 'member', name: 'Member', permissions: [] }] });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

for (const engine of ['chromium', 'webkit']) test(`group member server search and pagination (${engine})`, {
    skip: engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH, timeout: 90000,
}, async t => {
    const requests = [];
    let failed = false, roleUpdated = false, releaseMissing, releaseSlow;
    const missing = new Promise(resolve => { releaseMissing = resolve; });
    const slow = new Promise(resolve => { releaseSlow = resolve; });
    const client = await openClient({ engine, mobile: true, initialHash: '#group/fixture/manage/members',
        onApi: async ({ api, url, json, route }) => {
            if (api === '/groups/fixture/members/211' && route.request().method() === 'PATCH') {
                assert.equal(route.request().postDataJSON().role_id, 'owner');
                roleUpdated = true;
                await json({ member: { user_id: 211, role_id: 'owner' } });
                return true;
            }
            const groupMatch = api.match(/^\/groups\/(fixture|other)(?:\/(members|join-requests))?$/);
            if (!groupMatch) return false;
            const [, id, path] = groupMatch;
            if (!path) return json({ group: group(id) }), true;
            if (path === 'join-requests') return json({ join_requests: [] }), true;
            const status = url.searchParams.get('status'), limit = Number(url.searchParams.get('limit'));
            const offset = Number(url.searchParams.get('offset')), q = url.searchParams.get('q') || '';
            requests.push({ id, status, limit, offset, q });
            if (q === 'retry' && !failed) { failed = true; await route.fulfill({ status: 500, json: { error: 'Fixture failure' } }); return true; }
            if (q === 'missing') await missing;
            if (q === 'slow') await slow;
            const matched = entries.filter(entry => `${entry.user.name} ${entry.user.id}`.toLowerCase().includes(q.toLowerCase()));
            const members = matched.slice(offset, offset + limit);
            const has_more = offset + members.length < matched.length;
            try { await json({ members, has_more, next_offset: has_more ? offset + members.length : null }); } catch (_) {}
            return true;
        },
    });
    t.after(client.close);
    const { page, errors } = client;
    const search = page.locator('#group-member-search');
    const rows = page.locator('#group-members-list .group-member-item');
    const feedback = page.locator('#group-members-list .group-list-feedback');
    const expectRows = async n => page.waitForFunction(n => document.querySelectorAll('#group-members-list .group-member-item').length === n, n);
    await search.waitFor();
    await expectRows(50);
    assert.equal(await page.locator('[data-member-role="1"]').inputValue(), 'member');
    assert.equal(await page.locator('[data-member-role="2"]').inputValue(), 'owner');
    assert.equal(await page.locator('[data-member-role="3"]').inputValue(), 'member');
    assert.equal(await page.locator('[data-member-role="17"]').count(), 0);
    assert.deepEqual(requests[0], { id: 'fixture', status: 'active', limit: 50, offset: 0, q: '' });
    await search.fill('Late Target');
    await expectRows(1);
    assert.equal(await rows.first().getAttribute('data-member-id'), '211');
    await search.fill('Match');
    await expectRows(50);
    await feedback.scrollIntoViewIfNeeded();
    await expectRows(65);
    assert.deepEqual(requests.filter(r => r.q === 'Match').map(r => r.offset), [0, 50]);
    await search.fill('');
    await expectRows(50);

    await search.fill('missing');
    for (let i=0;i<30&&!requests.some(r=>r.q==='missing');i++) await page.waitForTimeout(50);
    assert.ok(requests.some(r => r.q === 'missing'));
    assert.equal(await page.locator('#group-members-list').getAttribute('aria-busy'), 'true');
    const circle = feedback.locator('[role="status"] > .spinner');
    await circle.waitFor({ state: 'visible' });
    assert.deepEqual(await circle.evaluate(el => {
        const rect = el.getBoundingClientRect();
        const label = el.nextElementSibling;
        return [getComputedStyle(el).borderRadius, rect.width > 0 && Math.abs(rect.width - rect.height) < 1,
            el.getAttribute('aria-hidden'), label?.textContent, label?.getBoundingClientRect().width <= 1];
    }), ['50%', true, 'true', '読み込み中', true]);
    assert.notEqual(await feedback.textContent(), '該当するメンバーはいません。');
    releaseMissing();
    await circle.waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.querySelector('#group-members-list [role=status]')?.textContent === '該当するメンバーはいません。');
    await search.fill('retry');
    const retry = feedback.locator('[data-group-retry]');
    await retry.waitFor({ state: 'visible' });
    await retry.click();
    await page.waitForFunction(() => document.querySelector('#group-members-list [role=status]')?.textContent === '該当するメンバーはいません。');
    assert.deepEqual(requests.filter(r => r.q === 'retry').map(r => r.offset), [0, 0]);

    await search.fill('slow');
    for (let i=0;i<30&&!requests.some(r=>r.q==='slow');i++) await page.waitForTimeout(50);
    assert.ok(requests.some(r=>r.q==='slow'));
    await search.fill('Late Target');
    await expectRows(1);
    releaseSlow();
    await delay(300);
    assert.equal(await rows.first().getAttribute('data-member-id'), '211');

    const beforeIme = requests.length;
    await search.evaluate(el => {
        el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        el.value='Ma';
        el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
    });
    await delay(450);
    assert.equal(requests.length, beforeIme);
    await search.evaluate(el => {
        el.value='Late Target';
        el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
        el.dispatchEvent(new InputEvent('input',{bubbles:true}));
    });
    await expectRows(1);
    assert.equal(requests.length, beforeIme + 1);
    assert.ok(requests.every(r => r.limit === 50 && r.status === 'active'));
    const beforeRole = requests.filter(r => r.q === 'Late Target').length;
    await rows.first().locator('[data-member-role]').selectOption('owner');
    await page.waitForFunction(() => document.querySelector('#group-member-search')?.value === 'Late Target'
        && document.querySelector('#group-members-list [data-member-id="211"]'));
    for (let i=0;i<30&&requests.filter(r=>r.q==='Late Target').length===beforeRole;i++) await page.waitForTimeout(50);
    assert.equal(roleUpdated,true);
    assert.equal(requests.filter(r=>r.q==='Late Target').length,beforeRole+1);
    assert.equal(await search.inputValue(),'Late Target');

    await page.evaluate(() => { location.hash='#group/other/manage/profile'; });
    await page.locator('#group-manage-panel-profile').waitFor({state:'visible'});
    await delay(350);
    assert.equal(requests.filter(r=>r.id==='other').length,0,'hidden members panel does not fetch');
    await page.locator('#group-manage-tab-members').click();
    await expectRows(50);
    assert.equal(requests.filter(r=>r.id==='other').length,1);
    assert.deepEqual(errors,[]);
});
