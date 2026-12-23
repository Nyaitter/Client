import { t } from '../modules/i18n.js';
import { ICONS } from '../icons.js';
import {
    escapeHTML,
    getGroupIconUrl,
    getSafeConfiguredFileUrl,
    getSafeHttpUrl,
    getSafeImageDataUrl,
    groupBadgesFor,
    showLoading,
    adjustLoadingScreenHold,
} from './helpers.js';

// 初期表示では使わない補助処理。使う画面や操作の時点で読み込む。

export function formatSecurityTimestamp(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return t('helpers.unknown_datetime');
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    return `${year}/${month}/${day} ${hours}:${minutes}:${seconds}`;
}

export function getAttachmentImagePreviewUrl(url) {
    const safeUrl = getSafeHttpUrl(url);
    if (!safeUrl) return '';
    return safeUrl;
}

export function configureAttachmentImage(img, previewUrl, originalUrl) {
    if (!img) return;
    const safeOriginal = getSafeHttpUrl(originalUrl);
    const safePreview = getSafeHttpUrl(previewUrl) || safeOriginal;
    if (!safeOriginal && !safePreview) return;

    img.loading = 'lazy';
    img.decoding = 'async';
    img.src = safePreview || safeOriginal;
    if (safeOriginal && safePreview && safeOriginal !== safePreview) {
        img.addEventListener(
            'error',
            () => {
                if (img.src !== safeOriginal) img.src = safeOriginal;
            },
            { once: true },
        );
    }
}

export function getUserHeaderImageUrl(user) {
    const headerData =
        typeof user?.header_image === 'string' ? user.header_image.trim() : '';
    if (headerData) {
        const imageDataUrl = getSafeImageDataUrl(headerData);
        if (imageDataUrl) return imageDataUrl;
        if (/^https?:\/\//i.test(headerData)) {
            return getSafeHttpUrl(headerData) || '';
        }
        const configuredUrl = /^data:/i.test(headerData)
            ? null
            : globalThis.NyaitterClientConfig?.userFileUrl?.(headerData);
        const safeConfiguredUrl = getSafeConfiguredFileUrl(configuredUrl);
        if (safeConfiguredUrl) return safeConfiguredUrl;
    }
    return '';
}

export function getGroupBadgesHtml(user, { maxCount = 5, all = false } = {}) {
    if (!user) return '';
    const badges = groupBadgesFor(user, all);
    const validBadges = badges
        .map((b) => [b, b ? getGroupIconUrl(b) : ''])
        .filter(([b, iconUrl]) => b && (maxCount === Infinity || iconUrl))
        .slice(0, maxCount);
    if (validBadges.length === 0) return '';
    return `<span class="user-group-badges">${validBadges
        .map(([b, iconUrl]) => `<a href="#group/${encodeURIComponent(b.id)}" class="user-group-badge-link" title="${escapeHTML(b.name || t('helpers.joined_group'))}" onclick="event.stopPropagation();">${iconUrl ? `<img src="${escapeHTML(iconUrl)}" class="user-group-badge" alt="${escapeHTML(b.name || t('nav.groups'))}">` : `<span class="user-group-badge user-group-badge-default" aria-label="${escapeHTML(b.name || t('nav.groups'))}">${ICONS.group}</span>`}</a>`)
        .join('')}</span>`;
}

export function holdLoadingScreen() {
    adjustLoadingScreenHold(1);
    showLoading(true);
    let released = false;

    return () => {
        if (released) return;
        released = true;
        if (adjustLoadingScreenHold(-1) === 0) showLoading(false);
    };
}

