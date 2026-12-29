import { t } from './i18n.js';

let nyaitterImeReadyPromise = null;
export let nyaitterIme = null;
const NYAITTER_IME_STORAGE_KEY = 'nyaitter-ime-enabled';
// NyaitterIME の配信版。スクリプトと辞書はこのコミットに固定して CDN から読み込む。
const NYAITTER_IME_COMMIT = '6d9fc1985e7e54e310629a0d9362961e2a514c64';
const NYAITTER_IME_SCRIPT_URL =
    `https://cdn.nyaitter.jp/nyaitter/nyaitterime/${NYAITTER_IME_COMMIT}/dist/nyaitter-ime.min.js`;

export function readNyaitterImePreference() {
    try { return localStorage.getItem(NYAITTER_IME_STORAGE_KEY) === 'true'; }
    catch (_) { return false; }
}

export function saveNyaitterImePreference(enabled) {
    try { localStorage.setItem(NYAITTER_IME_STORAGE_KEY, String(enabled)); }
    catch (_) { /* Editing also works when storage is unavailable. */ }
}

function loadNyaitterImeScript() {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = NYAITTER_IME_SCRIPT_URL;
        script.onload = () => {
            const ime = globalThis.NyaitterIME;
            if (!ime?.ready) {
                reject(new Error(t('editor.ime_load_failed')));
                return;
            }
            ime.ready.then(() => resolve(ime), reject);
        };
        script.onerror = () => reject(new Error(t('editor.ime_load_failed')));
        document.head.append(script);
    });
}

export function ensureNyaitterImeReady() {
    if (nyaitterIme) return Promise.resolve(nyaitterIme);
    if (nyaitterImeReadyPromise) return nyaitterImeReadyPromise;
    nyaitterImeReadyPromise = loadNyaitterImeScript()
        .then((ime) => {
            nyaitterIme = ime;
            return ime;
        })
        .catch((error) => {
            nyaitterImeReadyPromise = null;
            throw error;
        });
    return nyaitterImeReadyPromise;
}
