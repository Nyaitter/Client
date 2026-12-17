// WebKit のクリップボードはユーザー操作の中で直接呼ぶ。
export async function copyTextToClipboard(text) {
    const value = String(text);
    if (typeof navigator.clipboard?.writeText === 'function') {
        try {
            await navigator.clipboard.writeText(value);
            return;
        } catch (error) {
            if (navigator.userActivation?.isActive === false) throw error;
        }
    }

    const focused = document.activeElement;
    const selection = document.getSelection();
    const ranges = Array.from({ length: selection?.rangeCount || 0 }, (_, i) => selection.getRangeAt(i));
    const field = document.createElement('textarea');
    field.value = value;
    field.readOnly = true;
    field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none;font-size:16px';
    try {
        document.body.appendChild(field);
        field.focus({ preventScroll: true });
        field.select();
        field.setSelectionRange(0, value.length);
        if (!document.execCommand?.('copy')) throw new Error('Clipboard API is not available');
    } finally {
        field.remove();
        if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
        if (selection && ranges.length) {
            selection.removeAllRanges();
            for (const range of ranges) selection.addRange(range);
        }
    }
}
