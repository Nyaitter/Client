// http/https と相対 URL だけを通す。javascript: や data: などは弾く。
export function isSafeWebUrl(url) {
    if (typeof url !== 'string') return false;
    const value = url.trim();
    if (!value || /[\u0000-\u0020\u007f]/.test(value)) return false;
    try {
        const parsed = new URL(value, window.location.href);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch (_) {
        return false;
    }
}
