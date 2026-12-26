import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const origin = 'http://127.0.0.1:18476';

const fixture = `<!doctype html><html lang="ja"><meta charset="utf-8"><body>
<script type="module" src="/fixture.mjs"></script>`;

const script = `
Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
const { setCurrentUser } = await import('/js/state.js');
const dm = await import('/js/modules/dmCrypto.js');
const store = globalThis.NyaitterDmKeyCodeStore;

const kdfParams = { algorithm: 'PBKDF2-HMAC-SHA256', iterations: 1000 };
const b64u = (bytes) => btoa(String.fromCharCode(...bytes))
    .replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
const bytes = (value) => {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};
async function derive(code, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
        base,
        512,
    ));
    const wrapKey = await crypto.subtle.importKey('raw', bits.slice(0, 32), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const proofKey = await crypto.subtle.importKey('raw', bits.slice(32), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return { wrapKey, proofKey };
}
async function seal(key, plain) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
    const out = new Uint8Array(iv.length + cipher.length);
    out.set(iv);
    out.set(cipher, iv.length);
    return out;
}
async function materialFor(code, version, { proved = true, configure = true } = {}) {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey', 'deriveBits']);
    const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
    const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const { wrapKey } = await derive(code, salt, kdfParams.iterations);
    const material = {
        configured: configure,
        proved,
        version,
        public_key: b64u(new Uint8Array(spki)),
        wrapped_private_key: b64u(await seal(wrapKey, pkcs8)),
        salt: b64u(salt),
        kdf_params: kdfParams,
    };
    return { material, wrapKey, salt };
}

let state = { material: null, answered: null, proofKey: null, version: 1 };
const api = {
    async getKeyMaterial() { return state.material; },
    async getKeyChallenge() {
        const salt = bytes(state.material.salt);
        const { proofKey } = await derive('123456', salt, kdfParams.iterations);
        state.proofKey = proofKey;
        state.answered = crypto.getRandomValues(new Uint8Array(32));
        return { salt: b64u(salt), kdf_params: kdfParams, challenge: b64u(await seal(proofKey, state.answered)) };
    },
    async proveKey(answerB64) {
        if (answerB64 !== b64u(state.answered)) throw Object.assign(new Error('wrong'), { status: 403 });
        state.material = { ...state.material, proved: true };
        return { answer: b64u(crypto.getRandomValues(new Uint8Array(32))), version: state.material.version };
    },
    async rotateKeyChallenge() {},
    async issueKeyAnswer() { return { answer: b64u(crypto.getRandomValues(new Uint8Array(32))) }; },
    async changeKey(payload) {
        state.material = { ...state.material, version: state.material.version + 1, wrapped_private_key: payload.wrapped_private_key, salt: payload.salt, kdf_params: payload.kdf_params };
        return { version: state.material.version };
    },
};
globalThis.NyaitterClientInstance = { dm: api };
function useUser(id) { setCurrentUser({ id, settings: {} }); }

const results = {};
// 1. 静か復元: proved === true・メモリコードなし・同じ版の導出鍵あり
{
    useUser(1);
    const built = await materialFor('123456', 3);
    state.material = built.material;
    await store.saveDerivedKey(1, 3, built.wrapKey);
    const first = await dm.getDmKeyState(1);
    await store.clearCaches(1);
    const second = await dm.getDmKeyState(1);
    results.restore = {
        first,
        second,
        hasCode: dm.hasStoredDmKeyCode(1),
        localStorageCode: localStorage.getItem('nyaitter_dm_key_code_1'),
        leaked: Object.keys(localStorage).some((key) => String(localStorage.getItem(key)).includes('123456')),
    };
}
// 2a. 版違い
{
    useUser(2);
    const built = await materialFor('123456', 3);
    state.material = built.material;
    await store.saveDerivedKey(2, 2, built.wrapKey);
    results.versionMismatch = await dm.getDmKeyState(2);
}
// 2b. 導出鍵なし
{
    useUser(3);
    state.material = (await materialFor('123456', 3)).material;
    await store.clearCaches(3);
    results.noDerived = await dm.getDmKeyState(3);
}
// 2c. proved === false
{
    useUser(4);
    const built = await materialFor('123456', 3, { proved: false });
    state.material = built.material;
    await store.saveDerivedKey(4, 3, built.wrapKey);
    results.notProved = await dm.getDmKeyState(4);
}
// 2d. 復号失敗（別コードの導出鍵）
{
    useUser(5);
    const built = await materialFor('123456', 3);
    const other = await materialFor('999999', 3);
    state.material = built.material;
    await store.saveDerivedKey(5, 3, other.wrapKey);
    results.decryptFailed = await dm.getDmKeyState(5);
}
// 3. 静か復元後の ready（メモリコードなし）→ 変更は入れず、unlock してから変更へ
{
    useUser(6);
    const built = await materialFor('123456', 3);
    state.material = built.material;
    await store.saveDerivedKey(6, 3, built.wrapKey);
    const restored = await dm.getDmKeyState(6);
    const changeNeedsUnlock = restored === 'ready' && !dm.hasStoredDmKeyCode(6);
    let changeBefore = false;
    try { await dm.changeDmKeyCode(6, '654321'); } catch (_) { changeBefore = true; }
    await dm.unlockDmKeyCode(6, '123456');
    const afterUnlock = dm.hasStoredDmKeyCode(6);
    let changeAfter = false;
    try { await dm.changeDmKeyCode(6, '654321'); changeAfter = true; } catch (_) {}
    results.changeFlow = { restored, changeNeedsUnlock, changeBefore, afterUnlock, changeAfter };
    results.leakedAfter = Object.keys(localStorage).some((key) => String(localStorage.getItem(key)).includes('654321'));
}
globalThis.fixtureResults = results;
`;

test('DMキーコードは導出鍵で静かに戻り、条件外は unlock のまま', { skip: !deps, timeout: 120_000 }, async (t) => {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/chromium',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => { errors.push(error.message); t.diagnostic('pageerror: ' + (error.stack || error.message)); });
    await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: fixture });
        if (url.pathname === '/fixture.mjs') return route.fulfill({ contentType: 'text/javascript', body: script });
        if (!/^\/(?:dm-key-code-store\.js|js\/[a-zA-Z0-9_./-]+\.js)$/.test(url.pathname)) {
            return route.fulfill({ status: 404, body: '' });
        }
        return route.fulfill({
            contentType: 'text/javascript',
            body: await readFile(new URL('..' + url.pathname, import.meta.url)),
        });
    });
    await page.goto(origin);
    await page.waitForFunction(() => globalThis.fixtureResults, null, { timeout: 30_000 });
    const results = await page.evaluate(() => globalThis.fixtureResults);
    assert.deepEqual(errors, []);
    assert.equal(results.restore.first, 'ready');
    assert.equal(results.restore.second, 'ready');
    assert.equal(results.restore.hasCode, false);
    assert.equal(results.restore.localStorageCode, null);
    assert.equal(results.restore.leaked, false);
    assert.equal(results.versionMismatch, 'unlock');
    assert.equal(results.noDerived, 'unlock');
    assert.equal(results.notProved, 'unlock');
    assert.equal(results.decryptFailed, 'unlock');
    assert.equal(results.changeFlow.restored, 'ready');
    assert.equal(results.changeFlow.changeNeedsUnlock, true);
    assert.equal(results.changeFlow.changeBefore, true);
    assert.equal(results.changeFlow.afterUnlock, true);
    assert.equal(results.changeFlow.changeAfter, true);
    assert.equal(results.leakedAfter, false);
});
