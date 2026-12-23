// 添付ドラッグの共有状態。ドラッグが終わるたびに必ず空へ戻す。
// { kind: 'new', file, source } / { kind: 'existing', attachment, source } / { kind: 'poll', poll, source }
let attachDragItem = null;

export function getAttachDragItem() {
    return attachDragItem;
}

export function setAttachDragItem(item) {
    attachDragItem = item;
}

export function clearAttachDragItem() {
    attachDragItem = null;
}

document.addEventListener('dragend', () => { attachDragItem = null; });
window.addEventListener('hashchange', () => { attachDragItem = null; });

// 長押しドラッグの直後に届くクリックは、メニュー表示として扱わない。
let attachTraySuppressClickUntil = 0;

export function attachTrayClickSuppressed() {
    return Date.now() < attachTraySuppressClickUntil;
}

export function suppressAttachTrayClick() {
    attachTraySuppressClickUntil = Date.now() + 600;
}

const attachTrayDragWired = new WeakSet();

export function isAttachTrayDragWired(containerEl) {
    return attachTrayDragWired.has(containerEl);
}

export function markAttachTrayDragWired(containerEl) {
    attachTrayDragWired.add(containerEl);
}
