import { BRIDGE_URL, PARENT_ORIGINS } from './bridge-config.js';

const widget = document.getElementById('widget');
const parents = new Set(PARENT_ORIGINS);
const noncePattern = /^[A-Za-z0-9_-]{22,64}$/;
const idPattern = /^[1-9][0-9]{0,19}$/;
const langPattern = /^[a-z]{2,3}(?:-[A-Za-z]{2,8})?$/;
const minHeight = 60, maxHeight = 2400;
let session = null, observer = null, deadline = null, frame = null, announced = false, stopped = false;

function send(type, fields = {}) {
    if (!session || stopped) return;
    parent.postMessage({ type: 'nyaitter:x-embed:' + type, nonce: session.nonce, ...fields }, session.origin);
}

function fail() {
    if (stopped) return;
    send('error');
    stopped = true;
    clearTimeout(deadline);
    observer?.disconnect();
    widget.replaceChildren();
}

function measure() {
    if (!frame?.isConnected || stopped) return;
    const height = Math.ceil(widget.getBoundingClientRect().height);
    if (!Number.isFinite(height) || height > maxHeight) { fail(); return; }
    if (height < minHeight) return;
    if (!announced) {
        announced = true;
        clearTimeout(deadline);
        send('ready', { height });
    } else send('resize', { height });
}

function officialWidgets() {
    return new Promise((resolve, reject) => {
        const api = window.twttr = { _e: [] };
        api.ready = fn => api._e.push(fn);
        const script = document.createElement('script');
        script.id = 'twitter-wjs';
        script.async = true;
        script.src = 'https://platform.x.com/widgets.js';
        script.onerror = reject;
        api.ready(twttr => resolve(twttr || window.twttr));
        document.head.append(script);
    });
}

async function render() {
    deadline = setTimeout(fail, 12000);
    try {
        const api = await officialWidgets();
        if (stopped || typeof api?.widgets?.createTweet !== 'function') { fail(); return; }
        const result = await api.widgets.createTweet(session.id, widget, {
            theme: session.theme, lang: session.lang, dnt: true, align: 'center',
        });
        if (stopped) return;
        if (!(result instanceof Element) || !widget.contains(result)) { fail(); return; }
        frame = result;
        observer = new ResizeObserver(measure);
        observer.observe(widget);
        measure();
    } catch (_) { fail(); }
}

// The embedded page is inert until its exact parent authorizes one widget.
if (window.parent !== window && window.location.href === BRIDGE_URL) {
    window.addEventListener('message', event => {
        const data = event.data;
        if (session || stopped || event.source !== window.parent || !parents.has(event.origin)
            || !data || data.type !== 'nyaitter:x-embed:init'
            || typeof data.nonce !== 'string' || !noncePattern.test(data.nonce)
            || typeof data.id !== 'string' || !idPattern.test(data.id)
            || BigInt(data.id) > 18446744073709551615n
            || !['light','dark'].includes(data.theme)
            || typeof data.lang !== 'string' || !langPattern.test(data.lang)) return;
        session = { origin: event.origin, nonce: data.nonce, id: data.id, theme: data.theme, lang: data.lang };
        void render();
    });
}
