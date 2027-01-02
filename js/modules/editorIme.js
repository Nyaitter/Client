import { t } from './i18n.js';

let coreReadyPromise = null;
let fullReadyPromise = null;
let initialFullResult = null;
export let nyaitterImeCore = null;
export let nyaitterIme = null;
const NYAITTER_IME_STORAGE_KEY = 'nyaitter-ime-enabled';
// NyaitterIME の配信版。スクリプトと辞書はこのコミットに固定して CDN から読み込む。
const NYAITTER_IME_COMMIT = 'dba2b0526c028e34d2d7f1ca867735dbc6dbb207';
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
                script.remove();
                reject(new Error(t('editor.ime_load_failed')));
                return;
            }
            // Retain the first full-load result even while the editor uses kana.
            initialFullResult = ime.ready.then(() => ({ ok: true }), error => ({ ok: false, error }));
            Promise.resolve(ime.coreReady ?? ime.ready).then(() => resolve(ime), error => {
                script.remove();
                reject(error);
            });
        };
        script.onerror = () => {
            script.remove();
            reject(new Error(t('editor.ime_load_failed')));
        };
        document.head.append(script);
    });
}

export function ensureNyaitterImeCoreReady() {
    if (nyaitterImeCore) return Promise.resolve(nyaitterImeCore);
    if (!coreReadyPromise) {
        coreReadyPromise = loadNyaitterImeScript().then(ime => {
            nyaitterImeCore = ime;
            return ime;
        }).catch(error => {
            coreReadyPromise = null;
            initialFullResult = null;
            throw error;
        });
    }
    return coreReadyPromise;
}

export function ensureNyaitterImeReady() {
    if (nyaitterIme) return Promise.resolve(nyaitterIme);
    if (!fullReadyPromise) {
        fullReadyPromise = ensureNyaitterImeCoreReady().then(async ime => {
            if (initialFullResult) {
                const result = await initialFullResult;
                initialFullResult = null;
                if (!result.ok) throw result.error;
            } else {
                await (typeof ime.ensureReady === 'function' ? ime.ensureReady() : ime.ready);
            }
            nyaitterIme = ime;
            return ime;
        }).catch(error => {
            fullReadyPromise = null;
            throw error;
        });
    }
    return fullReadyPromise;
}
