import { threadIdentity } from './model.js';
import { escapeAttr, escapeHTML, getInitial, userIconUrl, sanitizeMediaUrl } from './util.js';

// The API ranks up to three other members for the automatic group icon.
export function resolveDmRoomAvatar(dm, currentUser, getUser, identity = threadIdentity(dm, { currentUserId: currentUser?.id, getUser })) {
    const icon = String(dm?.icon_data ?? dm?.iconData ?? '').trim();
    const direct = /^(?:data:image\/|https?:\/\/|\/(?!\/))/i.test(icon) ? sanitizeMediaUrl(icon) : '';
    const custom = direct || (icon && !/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(icon) && !/[<>"']/.test(icon)
        ? sanitizeMediaUrl(globalThis.NyaitterClientConfig?.userFileUrl?.(icon)) : '');
    if (custom) return { urls: [custom], initial: '' };

    const members = [...new Set(identity.otherIds)];
    const ranked = Array.isArray(dm?.icon_member_ids)
        ? [...new Set(dm.icon_member_ids.map(Number))].filter(id => members.includes(id))
        : [];
    const ids = (ranked.length ? ranked : members).slice(0, 3);
    const urls = ids.map(id => userIconUrl(getUser(id) || { id }));
    if (!urls.length && identity.kind === 'self' && currentUser) {
        urls.push(userIconUrl(currentUser));
    }
    return { urls: urls.filter(Boolean), initial: getInitial(identity.title) };
}

export function renderDmRoomAvatar({ urls = [], initial = '?' } = {}) {
    const image = (url, className) => `<img data-user-avatar class="${className}" src="${escapeAttr(url)}" alt="" decoding="async">`;
    if (urls.length > 1) {
        return `<span class="dm-room-avatar dm-room-avatar-composite" aria-hidden="true">${image(urls[0], 'dm-composite-main')}${urls.length === 3 ? image(urls[1], 'dm-composite-sub dm-composite-sub-center') : ''}${image(urls.at(-1), 'dm-composite-sub dm-composite-sub-right')}</span>`;
    }
    return `<span class="dm-room-avatar" aria-hidden="true">${urls[0] ? image(urls[0], 'dm-room-avatar-single') : `<span class="dm-room-avatar-initial">${escapeHTML(initial)}</span>`}</span>`;
}

// Only identity fields are synchronized from a room metadata response; never
// overwrite unread state or the currently loaded conversation window.
export function dmRoomIdentityPatch(dm) {
    const patch = {};
    for (const key of ['title', 'member', 'icon_data', 'icon_member_ids', 'host_id']) {
        if (Object.hasOwn(dm || {}, key)) patch[key] = dm[key];
    }
    return patch;
}

const identityListeners = new Set();
export function subscribeDmRoomIdentity(listener) {
    identityListeners.add(listener);
    return () => identityListeners.delete(listener);
}
export function publishDmRoomIdentity(room) {
    for (const listener of identityListeners) listener(room);
}
