import { ICONS } from '../icons.js';
import { escapeHTML, getSafeConfiguredFileUrl } from './helpers.js';

export function getGroupImageUrl(value) {
    const image = typeof value === 'string' ? value.trim() : '';
    if (!image) return '';
    if (/^data:image\/(?:jpeg|png|gif|webp);base64,[a-z0-9+/]+=*$/i.test(image)) return image;
    if (/^https?:\/\/[^\s"'<>]+$/i.test(image)) return getSafeConfiguredFileUrl(image);
    const configuredUrl = globalThis.NyaitterClientConfig?.userFileUrl?.(image);
    const safeConfiguredUrl = getSafeConfiguredFileUrl(configuredUrl);
    if (safeConfiguredUrl) return safeConfiguredUrl;
    return /^attachments\/[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(image) && !image.includes('..') ? image : '';
}

function placeholder(className, fallbackClass) {
    const classes = [className, fallbackClass].filter(Boolean).join(' ');
    const avatar = className.split(/\s+/).includes('nui-avatar');
    const tag = avatar ? 'div' : 'span';
    return `<${tag} class="${escapeHTML(classes)}"${avatar ? ' data-nui="avatar"' : ''} aria-hidden="true">${ICONS.group}</${tag}>`;
}

export function groupAvatarImage(url, className = '', { fallbackClass = '', alt = '' } = {}) {
    return url
        ? `<img class="${escapeHTML(className)}" data-group-avatar="${escapeHTML(fallbackClass)}" src="${escapeHTML(url)}" alt="${escapeHTML(alt)}">`
        : placeholder(className, fallbackClass);
}

export function handleGroupAvatarError({ target }) {
    if (!(target instanceof HTMLImageElement) || !target.hasAttribute('data-group-avatar')) return;
    target.outerHTML = placeholder(target.className, target.dataset.groupAvatar);
}
