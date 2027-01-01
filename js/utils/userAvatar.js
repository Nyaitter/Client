import { isUserId } from './userIds.js';
import { clientBase } from './clientBase.js';
import {
    escapeHTML,
    getSafeConfiguredFileUrl,
    getSafeHttpUrl,
    getSafeImageDataUrl,
} from './helpers.js';

const DEFAULT_AVATAR_URL = new URL('icons/default-avatar.svg', clientBase).href;
const AVATAR_ATTR = 'data-user-avatar';

export function getUserIconUrl(user) {
    if (user?.icon_available === false) {
        return DEFAULT_AVATAR_URL;
    }

    const iconData =
        typeof user?.icon_data === 'string' ? user.icon_data.trim() : '';
    if (iconData) {
        const imageDataUrl = getSafeImageDataUrl(iconData);
        if (imageDataUrl) return imageDataUrl;
        if (/^https?:\/\//i.test(iconData)) {
            return getSafeHttpUrl(iconData) || DEFAULT_AVATAR_URL;
        }
        const configuredUrl = /^data:/i.test(iconData)
            ? null
            : globalThis.NyaitterClientConfig?.userFileUrl?.(iconData);
        const safeConfiguredUrl = getSafeConfiguredFileUrl(configuredUrl);
        if (safeConfiguredUrl) return safeConfiguredUrl;
    }

    const userId = Number(user?.id);
    if (isUserId(userId)) {
        const fallbackUrl = globalThis.NyaitterClientConfig?.apiUrl?.(
            `/server/api/users/${encodeURIComponent(String(userId))}/icon`,
        );
        // apiUrlが解決できない場合は同一オリジンのAPIへ直書きせず、同梱のプレースホルダーを使う。
        return fallbackUrl || DEFAULT_AVATAR_URL;
    }

    return DEFAULT_AVATAR_URL;
}

export function avatarImageAttributes(url) {
    return `${AVATAR_ATTR}${url === DEFAULT_AVATAR_URL ? ' data-default-avatar' : ''} src="${escapeHTML(url)}"`;
}

export function userAvatarAttributes(user) {
    return avatarImageAttributes(getUserIconUrl(user));
}

export function setUserAvatarSource(image, user) {
    image.setAttribute(AVATAR_ATTR, '');
    const url = getUserIconUrl(user);
    image.toggleAttribute('data-default-avatar', url === DEFAULT_AVATAR_URL);
    image.src = url;
}

export function handleUserAvatarError({ target: image }) {
    if (!(image instanceof HTMLImageElement) || !image.hasAttribute(AVATAR_ATTR)) return;
    image.setAttribute('data-default-avatar', '');
    if (image.src !== DEFAULT_AVATAR_URL) image.src = DEFAULT_AVATAR_URL;
}
