import { t } from '../modules/i18n.js';
import {
    getSafeConfiguredFileUrl,
    getSafeHttpUrl,
    getSafeImageDataUrl,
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

