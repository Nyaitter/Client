const systemUserIds = new Set([-1]);

export function isUserId(value) {
    const id = Number(value);
    return Number.isSafeInteger(id) && ((id > 0) || systemUserIds.has(id));
}

export function isSystemUserId(value) {
    return systemUserIds.has(Number(value));
}

export function parseUserId(value) {
    const raw = String(value ?? '').trim();
    return /^-?\d+$/.test(raw) && isUserId(raw) ? Number(raw) : null;
}

export function formatNyaitterId(user) {
    const sourceId = String(user?.nyaitter_id ?? user?.id ?? '')
        .trim()
        .replace(/^#/, '')
        .split('@', 1)[0];
    const rawId = Number(sourceId);
    if (!isUserId(rawId)) return '#?';
    if (isSystemUserId(rawId)) return `#${rawId}`;
    return `#${String(rawId).padStart(4, '0')}`;
}
