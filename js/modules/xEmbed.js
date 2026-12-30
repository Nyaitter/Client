import { getCurrentUser } from '../state.js';
import { getActiveScreenContext } from '../screenManager.js';
import { parseXPostUrl, normalizeXEmbedBridgeUrl } from '../utils/xEmbedUrl.js';

export { parseXPostUrl };

const records = new Map();
const attempted = new WeakSet();
let removalObserver = null;

export function getXEmbedBridgeUrl() {
    return normalizeXEmbedBridgeUrl(globalThis.NyaitterClientConfig?.xEmbedBridgeUrl, globalThis.location?.origin);
}

function makeNonce() {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function currentMode() {
    const theme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const language = String(globalThis.NyaitterI18n?.getLanguage?.() || document.documentElement.lang || 'en');
    const lang = /^[a-z]{2,3}(?:-[A-Za-z]{2,8})?$/.test(language) ? language : 'en';
    return { theme, lang };
}

function cleanup(record) {
    if (record.done) return;
    record.done = true;
    clearTimeout(record.timeout);
    window.removeEventListener('message', record.onMessage);
    record.signal?.removeEventListener('abort', record.onAbort);
    const reset = () => { record.frame?.remove(); if (record.slot) record.slot.hidden = false; };
    if (record.ready && isCurrent(record) && record.onLayout) record.onLayout(record.host, reset); else reset();
    records.delete(record.host);
    if (!records.size) {
        removalObserver?.disconnect();
        removalObserver = null;
    }
}

function isCurrent(r) {
    return r.host.isConnected && !r.signal?.aborted && !getCurrentUser()?.settings?.data_saver && getCurrentUser()?.id === r.owner
        && globalThis.NyaitterClientInstance === r.client;
}
function fail(r) {
    const current = isCurrent(r);
    cleanup(r);
    if (current) r.onFailure?.(r.host);
}

function mount(record) {
    if (!isCurrent(record)) { cleanup(record); return; }
    if (record.frame) return;
    if (!globalThis.crypto?.getRandomValues || !record.host.attachShadow) { fail(record); return; }
    const shadow = record.host.shadowRoot || record.host.attachShadow({ mode: 'open' });
    shadow.replaceChildren();
    const slot = document.createElement('slot');
    const frame = document.createElement('iframe');
    record.slot = slot;
    record.frame = frame;
    record.nonce = makeNonce();
    frame.title = 'X';
    frame.referrerPolicy = 'no-referrer';
    frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-popups');
    frame.setAttribute('credentialless','');
    frame.setAttribute('allow',"camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'");
    Object.assign(frame.style, { width:'100%', height:'1px', display:'block', border:'0', opacity:'0',
        position:'absolute', pointerEvents:'none' });
    const initialize = () => {
        if (!isCurrent(record)) { cleanup(record); return; }
        if (record.initialized) { fail(record); return; }
        record.initialized = true;
        frame.contentWindow?.postMessage({
            type:'nyaitter:x-embed:init', nonce:record.nonce, id:record.post.id, ...currentMode(),
        }, record.bridge.origin);
    };
    frame.addEventListener('load', initialize);
    frame.addEventListener('error', () => fail(record), { once:true });
    record.onMessage = event => {
        if (!isCurrent(record)) { cleanup(record); return; }
        if (event.source !== frame.contentWindow || event.origin !== record.bridge.origin) return;
        const d = event.data;
        if (!d || d.nonce !== record.nonce || typeof d.type !== 'string') return;
        if (d.type === 'nyaitter:x-embed:error') { fail(record); return; }
        if (!['nyaitter:x-embed:ready','nyaitter:x-embed:resize'].includes(d.type)
            || !Number.isInteger(d.height) || d.height < 60 || d.height > 2400) return;
        if (d.type === 'nyaitter:x-embed:resize' && !record.ready) return;
        if (record.height === d.height && record.ready) return;
        const apply = () => {
            record.height = d.height;
            frame.style.height = d.height + 'px';
            frame.style.opacity = '1';
            frame.style.position = 'static';
            frame.style.marginBottom = '1rem';
            frame.style.pointerEvents = 'auto';
            slot.hidden = true;
        };
        if (record.onLayout) record.onLayout(record.host, apply); else apply();
        record.ready = true;
        clearTimeout(record.timeout);
    };
    window.addEventListener('message', record.onMessage);
    record.timeout = setTimeout(() => fail(record), 16000);
    frame.src = record.bridge.href;
    shadow.append(slot,frame);
}

export function activateXEmbed(host, { onLayout, onFailure } = {}) {
    if (!host?.isConnected || attempted.has(host) || getCurrentUser()?.settings?.data_saver) return;
    const post = parseXPostUrl(host.dataset.xEmbedUrl);
    const bridge = getXEmbedBridgeUrl();
    if (!post || !bridge || post.id !== host.dataset.xEmbedId) return;
    const record = { host, post, bridge, onLayout, onFailure, owner:getCurrentUser()?.id,
        client:globalThis.NyaitterClientInstance, signal:getActiveScreenContext()?.signal, done:false };
    record.onAbort = () => cleanup(record);
    record.signal?.addEventListener('abort',record.onAbort,{once:true});
    attempted.add(host);
    records.set(host,record);
    if (!removalObserver && typeof MutationObserver !== 'undefined') {
        removalObserver = new MutationObserver(() => {
            for (const item of records.values()) if (!isCurrent(item)) cleanup(item);
        });
        removalObserver.observe(document.documentElement,{childList:true,subtree:true});
    }
    mount(record);
}
