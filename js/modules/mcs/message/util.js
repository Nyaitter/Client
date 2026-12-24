// Browser helpers for MCS Message (escaping, time, avatars, fallback markdown).

export function escapeHTML(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function escapeAttr(value) {
    return escapeHTML(value).replace(/`/g, '&#96;');
}

export function truncate(value, max = 80) {
    const chars = Array.from(String(value ?? ''));
    if (chars.length <= max) return chars.join('');
    return `${chars.slice(0, Math.max(0, max - 1)).join('')}…`;
}

const pad2 = (number) => String(number).padStart(2, '0');

export function formatClock(value) {
    const ts = typeof value === 'number' ? value : Date.parse(value || '');
    if (!Number.isFinite(ts) || ts <= 0) return '';
    const date = new Date(ts);
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatDayLabel(value, now = Date.now()) {
    const ts = typeof value === 'number' ? value : Date.parse(value || '');
    if (!Number.isFinite(ts) || ts <= 0) return '';
    const date = new Date(ts);
    const today = new Date(now);
    const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((startOfDay(today) - startOfDay(date)) / 86400000);
    if (diffDays === 0) return '今日';
    if (diffDays === 1) return '昨日';
    if (date.getFullYear() === today.getFullYear()) {
        return `${date.getMonth() + 1}月${date.getDate()}日`;
    }
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatThreadTime(value, now = Date.now()) {
    const ts = typeof value === 'number' ? value : Date.parse(value || '');
    if (!Number.isFinite(ts) || ts <= 0) return '';
    const date = new Date(ts);
    const today = new Date(now);
    const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((startOfDay(today) - startOfDay(date)) / 86400000);
    if (diffDays === 0) return formatClock(ts);
    if (diffDays === 1) return '昨日';
    if (date.getFullYear() === today.getFullYear()) {
        return `${date.getMonth() + 1}/${date.getDate()}`;
    }
    return `${String(date.getFullYear()).slice(-2)}/${date.getMonth() + 1}/${date.getDate()}`;
}

export function getInitial(name) {
    const chars = Array.from(String(name || '').trim());
    return chars.length ? chars[0].toUpperCase() : '?';
}

const NEKO_PATH = new URL('../../../../emoji/neko.svg', import.meta.url).href;

export function userIconUrl(user) {
    if (!user || typeof user !== 'object') return NEKO_PATH;
    if (user.icon_available === false) return NEKO_PATH;
    const iconData = typeof user.icon_data === 'string' ? user.icon_data.trim() : '';
    if (iconData) {
        if (/^data:image\//i.test(iconData) || /^https?:\/\//i.test(iconData)) return iconData;
        const configured = globalThis.NyaitterClientConfig?.userFileUrl?.(iconData);
        if (configured) return configured;
        if (iconData.startsWith('/')) return iconData;
    }
    const id = Number(user.id ?? user.user_id);
    if (Number.isSafeInteger(id) && id > 0) {
        const configured = globalThis.NyaitterClientConfig?.apiUrl?.(
            `/server/api/users/${encodeURIComponent(String(id))}/icon`,
        );
        return configured || NEKO_PATH;
    }
    return NEKO_PATH;
}

export function userDisplayId(user) {
    if (!user) return '';
    if (user.handle_id) return `@${user.handle_id}`;
    if (user.id != null) return `#${user.id}`;
    return '';
}

export function safeHttpUrl(value) {
    const text = String(value ?? '').trim();
    if (!text) return '';
    try {
        const url = new URL(text, globalThis.location?.href || 'https://nyaitter.jp/');
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
        return url.href;
    } catch (_) {
        return '';
    }
}

export function createId(prefix = 'id') {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return `${prefix}_${crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function randomUUID() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
        const value = (Math.random() * 16) | 0;
        return (char === 'x' ? value : (value & 0x3) | 0x8).toString(16);
    });
}

// Markdown 描画が渡されない環境（単体ハーネス等）での簡易フォールバック。
export function fallbackMarkdown(text) {
    const escaped = escapeHTML(String(text ?? ''));
    const linked = escaped.replace(
        /(https?:\/\/[^\s<]+)/g,
        (url) => {
            const href = escapeAttr(url.replace(/&amp;/g, '&'));
            return `<a href="${href}" target="_blank" rel="noopener noreferrer nofollow">${url}</a>`;
        },
    );
    return linked.replace(/\r?\n/g, '<br>');
}

export function formatBytes(bytes) {
    const value = Number(bytes || 0);
    if (!Number.isFinite(value) || value <= 0) return '';
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export function attachmentKind(attachment) {
    const type = String(attachment?.type || attachment?.kind || '').toLowerCase();
    if (type === 'image' || type.startsWith('image/')) return 'image';
    if (type === 'video' || type.startsWith('video/')) return 'video';
    if (type === 'audio' || type.startsWith('audio/')) return 'audio';
    return 'file';
}
