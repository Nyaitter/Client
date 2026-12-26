// Client-side privacy controls for MCS Message.
// Everything here is applied on the client without changing the server API:
// - read receipts / typing indicators are suppressed by not calling the API
// - image attachments are only fetched after an explicit tap
// - links drop known tracking parameters before opening or copying
// - drafts can be kept in memory / localStorage or erased

import { safeStorage } from './util.js';

export const PRIVACY_STORAGE_KEY = 'nyaitter_mcs_message_privacy_v1';
export const LOCAL_DATA_KEYS = Object.freeze([
    'nyaitter_mcs_message_drafts_v1',
    'nyaitter_mcs_message_reactions_v1',
    'nyaitter_mcs_message_previews_v1',
]);

export const DEFAULT_PRIVACY = Object.freeze({
    sendReadReceipts: true,
    sendTyping: true,
    autoLoadImages: true,
    linkPreviews: false,
    stripTracking: true,
    saveDrafts: true,
    enterToSend: true,
});

export function normalizePrivacy(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const result = {};
    for (const key of Object.keys(DEFAULT_PRIVACY)) {
        result[key] = typeof source[key] === 'boolean' ? source[key] : DEFAULT_PRIVACY[key];
    }
    return result;
}

export function loadPrivacy(storage = safeStorage()) {
    try {
        const text = (storage ?? safeStorage())?.getItem?.(PRIVACY_STORAGE_KEY);
        if (!text) return { ...DEFAULT_PRIVACY };
        return normalizePrivacy(JSON.parse(text));
    } catch (_) {
        return { ...DEFAULT_PRIVACY };
    }
}

export function savePrivacy(prefs, storage = safeStorage()) {
    const normalized = normalizePrivacy(prefs);
    try {
        (storage ?? safeStorage())?.setItem?.(PRIVACY_STORAGE_KEY, JSON.stringify(normalized));
    } catch (_) {}
    return normalized;
}

export function updatePrivacy(patch, storage = safeStorage()) {
    return savePrivacy({ ...loadPrivacy(storage), ...(patch || {}) }, storage);
}

export function shouldSendReadReceipt(prefs) {
    return (prefs || DEFAULT_PRIVACY).sendReadReceipts !== false;
}

export function shouldSendTyping(prefs) {
    return (prefs || DEFAULT_PRIVACY).sendTyping !== false;
}

export function shouldAutoLoadImages(prefs) {
    return (prefs || DEFAULT_PRIVACY).autoLoadImages !== false;
}

export function shouldShowLinkPreviews(prefs) {
    return (prefs || DEFAULT_PRIVACY).linkPreviews === true;
}

export function shouldStripTracking(prefs) {
    return (prefs || DEFAULT_PRIVACY).stripTracking !== false;
}

export function shouldSaveDrafts(prefs) {
    return (prefs || DEFAULT_PRIVACY).saveDrafts !== false;
}

// 既読送信の判定はこの 1 か所に集約する（単体テストの対象）。
export function shouldMarkRead(prefs, { isOwnMessage = false, pageVisible = true } = {}) {
    return !isOwnMessage && pageVisible !== false && shouldSendReadReceipt(prefs);
}

// 入力中表示の判定も同じく 1 か所に集約する。
export function shouldEmitTyping(prefs) {
    return shouldSendTyping(prefs);
}

const TRACKING_PARAM_PATTERNS = [
    /^utm_[a-z0-9_]*$/i,
    /^fbclid$/i,
    /^gclid$/i,
    /^dclid$/i,
    /^gbraid$/i,
    /^wbraid$/i,
    /^msclkid$/i,
    /^igshid$/i,
    /^mc_cid$/i,
    /^mc_eid$/i,
    /^yclid$/i,
    /^_hsenc$/i,
    /^_hsmi$/i,
    /^twclid$/i,
    /^ttclid$/i,
    /^li_fat_id$/i,
    /^srsltid$/i,
    /^ref_src$/i,
    /^ref_url$/i,
    /^spm$/i,
    /^scm$/i,
    /^si$/i,
    /^vero_conv$/i,
    /^vero_id$/i,
    /^wickedid$/i,
];

export function isTrackingParam(name) {
    const key = String(name || '');
    if (!key) return false;
    return TRACKING_PARAM_PATTERNS.some((pattern) => pattern.test(key));
}

export function stripTrackingParams(rawUrl) {
    const source = String(rawUrl ?? '');
    if (!source) return source;
    let url;
    try {
        url = new URL(source);
    } catch (_) {
        return source;
    }
    if (!/^https?:$/i.test(url.protocol)) return source;
    let removed = 0;
    for (const key of [...url.searchParams.keys()]) {
        if (isTrackingParam(key)) {
            url.searchParams.delete(key);
            removed += 1;
        }
    }
    if (removed === 0) return source;
    return url.href.replace(/\?$/, '');
}

export function sanitizeOutgoingUrl(rawUrl, prefs) {
    const source = String(rawUrl ?? '');
    if (!/^https?:\/\//i.test(source)) return source;
    return shouldStripTracking(prefs) ? stripTrackingParams(source) : source;
}

// 描画済みリンクの href を最終チェックする。http(s) とページ内ハッシュ以外は空にする。
export function sanitizeLinkUrl(rawUrl, prefs) {
    const source = String(rawUrl ?? '').trim();
    if (!source || /[\u0000-\u001f\u007f]/.test(source)) return '';
    if (source.startsWith('#')) return source;
    if (!/^https?:\/\//i.test(source)) return '';
    const cleaned = sanitizeOutgoingUrl(source, prefs);
    try {
        const url = new URL(cleaned);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
        if (url.username || url.password) return '';
        return url.href;
    } catch (_) {
        return '';
    }
}

// 本文から最初の URL を取り出す（末尾の句読点・括弧は落とす）。
export function findFirstUrl(text) {
    const match = String(text ?? '').match(/https?:\/\/[^\s<>"'\u3000]+/i);
    if (!match) return '';
    return match[0].replace(/[.,;:!?\u3001\u3002\uFF09\uFF1E\]\}]+$/u, '');
}

// リンクプレビューは外部へ取りに行かず、本文中の URL から作るだけ。
// オフのときは null（本文内のリンク表示のみ）。
export function linkPreviewFor(text, prefs) {
    if (!shouldShowLinkPreviews(prefs)) return null;
    const found = findFirstUrl(text);
    if (!found) return null;
    const href = sanitizeOutgoingUrl(found, prefs);
    try {
        const url = new URL(href);
        if (!/^https?:$/.test(url.protocol)) return null;
        return {
            href,
            host: url.hostname.replace(/^www\./i, ''),
            path: decodeURIComponent(url.pathname || '').replace(/\/+$/, ''),
        };
    } catch (_) {
        return null;
    }
}

// コピーする本文中の URL からも追跡パラメータを外す。
export function sanitizeOutgoingText(text, prefs) {
    const source = String(text ?? '');
    if (!shouldStripTracking(prefs)) return source;
    return source.replace(/https?:\/\/[^\s<>"'\u3000]+/gi, (match) => {
        const trailing = match.match(/[.,;:!?\u3001\u3002\uFF09\uFF1E\]\}]+$/u);
        const suffix = trailing ? trailing[0] : '';
        const core = suffix ? match.slice(0, match.length - suffix.length) : match;
        return stripTrackingParams(core) + suffix;
    });
}

// 端末に残した下書き・ローカルリアクション等をまとめて消す。
export function eraseLocalMessageData(storage = safeStorage()) {
    const removed = [];
    const store = storage ?? safeStorage();
    for (const key of LOCAL_DATA_KEYS) {
        try {
            if (store?.getItem?.(key) != null) removed.push(key);
            store?.removeItem?.(key);
        } catch (_) {}
    }
    return removed;
}
