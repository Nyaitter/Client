import { clientBase } from '../utils/clientBase.js';
import { t } from './i18n.js';

let nyaitterImeReadyPromise = null;
export let nyaitterIme = null;
const NYAITTER_IME_STORAGE_KEY = 'nyaitter-ime-enabled';
const NYAITTER_IME_SCRIPT_URL = new URL(
    'nap_modules/nyaitter/nyaitterime/dist/nyaitter-ime.min.js',
    new URL('.', clientBase).href,
).href;
const NYAITTER_IME_DICTIONARY_URL = new URL(
    'nap_modules/nyaitter/nyaitterime/data/nyaitter-ime-core.bin.gz',
    new URL('.', clientBase).href,
).href;

export function readNyaitterImePreference() {
    try { return localStorage.getItem(NYAITTER_IME_STORAGE_KEY) === 'true'; }
    catch (_) { return false; }
}

export function saveNyaitterImePreference(enabled) {
    try { localStorage.setItem(NYAITTER_IME_STORAGE_KEY, String(enabled)); }
    catch (_) { /* Editing also works when storage is unavailable. */ }
}

function getNyaitterImeScriptUrls() {
    return [NYAITTER_IME_SCRIPT_URL];
}

function loadNyaitterImeScript(urls) {
    return new Promise((resolve, reject) => {
        const attempt = (index) => {
            if (index >= urls.length) {
                reject(new Error(t('editor.ime_load_failed')));
                return;
            }
            const script = document.createElement('script');
            script.src = urls[index];
            script.onload = () => {
                const ime = globalThis.NyaitterIME;
                if (!ime?.ready) {
                    attempt(index + 1);
                    return;
                }
                ime.ready.then(() => resolve(ime), reject);
            };
            script.onerror = () => attempt(index + 1);
            document.head.append(script);
        };
        attempt(0);
    });
}

const NYAITTER_IME_REF = 'nyaitter/nyaitterime';
let nyaitterImePackagePromise = null;

function ensureNyaitterImePackage() {
    if (nyaitterImePackagePromise) return nyaitterImePackagePromise;
    nyaitterImePackagePromise = (async () => {
        const root = new URL('.', clientBase).href;
        const manifest = await fetch(new URL('version-manifest.json', root).href)
            .then((res) => (res.ok ? res.json() : null))
            .catch(() => null);
        const versionId = manifest?.externals?.[NYAITTER_IME_REF];
        if (!versionId) return;
        const mod = await import(new URL('vendor/nap/client/nap-page.js', root).href);
        const page = mod.createNapPage({ source: NYAITTER_IME_REF });
        const stored = await page.storedVersions().catch(() => []);
        if (!stored.includes(versionId)) {
            const result = await page.fetchVersion(versionId);
            await page.store(result);
        }
        await page.activate(versionId);
    })().catch((error) => {
        nyaitterImePackagePromise = null;
        throw error;
    });
    return nyaitterImePackagePromise;
}

export function ensureNyaitterImeReady() {
    if (nyaitterIme) return Promise.resolve(nyaitterIme);
    if (nyaitterImeReadyPromise) return nyaitterImeReadyPromise;
    nyaitterImeReadyPromise = (async () => {
        await ensureNyaitterImePackage();
        globalThis.NYAITTER_IME_DICTIONARY_URL = NYAITTER_IME_DICTIONARY_URL;
        const ime = await loadNyaitterImeScript(getNyaitterImeScriptUrls());
        nyaitterIme = ime;
        return ime;
    })().catch((error) => {
        nyaitterImeReadyPromise = null;
        throw error;
    });
    return nyaitterImeReadyPromise;
}
