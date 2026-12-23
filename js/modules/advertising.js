import { t } from './i18n.js';

let advertisingScriptPromise = null;

function getAdvertisingConfig() {
    const config = globalThis.NyaitterClientConfig?.advertising;
    if (!config || typeof config !== 'object' || config.enabled === false) return null;
    const interval = Number(config.interval);
    const provider = config.provider === 'adsense' ? 'adsense' : config.provider === 'generic' ? 'generic' : null;
    if (!provider || !Number.isSafeInteger(interval) || interval < 1) {
        console.error('[advertising] invalid provider or interval in manifest.json');
        return null;
    }
    const configuredScriptUrl = String(config.script_url || '').trim();
    const defaultScriptUrl = provider === 'adsense'
        ? 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'
        : '';
    if (!configuredScriptUrl && !defaultScriptUrl) {
        console.error('[advertising] script_url is required for the generic provider');
        return null;
    }
    let scriptUrl;
    try {
        scriptUrl = new URL(configuredScriptUrl || defaultScriptUrl, globalThis.location.href);
    } catch (_) {
        console.error('[advertising] invalid script_url in manifest.json');
        return null;
    }
    if (scriptUrl.protocol !== 'https:' || scriptUrl.username || scriptUrl.password
        || (provider === 'adsense'
            && (scriptUrl.hostname !== 'pagead2.googlesyndication.com'
                || scriptUrl.pathname !== '/pagead/js/adsbygoogle.js'))) {
        console.error('[advertising] script_url must be an allowed HTTPS URL');
        return null;
    }
    if (provider === 'adsense'
        && (!/^ca-pub-\d+$/.test(String(config.client || ''))
            || !/^\d+$/.test(String(config.slot || '')))) {
        console.error('[advertising] AdSense client and slot must be configured');
        return null;
    }
    if (config.init_function != null
        && (provider !== 'generic'
            || !/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(String(config.init_function)))) {
        console.error('[advertising] init_function must be a generic provider function path');
        return null;
    }
    return { ...config, interval, scriptUrl: scriptUrl.href, provider };
}

function loadAdvertisingScript(config) {
    if (advertisingScriptPromise) return advertisingScriptPromise;
    advertisingScriptPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.async = true;
        script.src = config.scriptUrl;
        script.onload = resolve;
        script.onerror = () => reject(new Error(t('pagination.ad_script_failed')));
        document.head.appendChild(script);
    }).catch((error) => {
        advertisingScriptPromise = null;
        console.error('[advertising] script load failed:', error);
        throw error;
    });
    return advertisingScriptPromise;
}

function createAdvertisingPost(config) {
    const post = document.createElement('article');
    post.className = 'post advertising-post nui-card';
    post.dataset.nui = 'card';
    post.setAttribute('aria-label', t('pagination.ad_label'));
    const label = document.createElement('span');
    label.className = 'advertising-post-label nui-badge';
    label.textContent = t('pagination.ad_label');
    const slot = document.createElement(config.provider === 'adsense' ? 'ins' : 'div');
    slot.className = config.provider === 'adsense'
        ? 'adsbygoogle nyaitter-ad-slot'
        : 'nyaitter-ad-slot';
    if (config.provider === 'adsense') {
        slot.style.display = 'block';
        slot.setAttribute('data-ad-client', config.client);
        slot.setAttribute('data-ad-slot', config.slot);
        slot.setAttribute('data-ad-format', String(config.format || 'auto'));
        if (config.full_width_responsive !== false) {
            slot.setAttribute('data-full-width-responsive', 'true');
        }
    } else if (config.attributes && typeof config.attributes === 'object') {
        for (const [name, value] of Object.entries(config.attributes)) {
            if (/^data-[a-z0-9_-]+$/.test(name) && typeof value === 'string') {
                slot.setAttribute(name, value);
            }
        }
    }
    post.append(label, slot);
    void loadAdvertisingScript(config).then(() => {
        try {
            if (config.provider === 'adsense') {
                globalThis.adsbygoogle = globalThis.adsbygoogle || [];
                globalThis.adsbygoogle.push({});
            } else if (config.init_function) {
                const path = String(config.init_function).split('.');
                const functionName = path.pop();
                const owner = path.reduce((value, key) => value?.[key], globalThis);
                const initialize = owner?.[functionName];
                if (typeof initialize !== 'function') {
                    throw new Error(t('pagination.ad_init_missing', { name: config.init_function }));
                }
                initialize.call(owner, slot);
            }
        } catch (error) {
            console.error('[advertising] ad slot initialization failed:', error);
            post.remove();
        }
    }).catch(() => {
        console.error('[advertising] 広告枠を表示できませんでした。manifest の広告設定と CSP の許可オリジンが一致しているか確認してください。');
        post.remove();
    });
    return post;
}

export { getAdvertisingConfig, createAdvertisingPost };
