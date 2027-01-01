// A visual transition copy is not a second live component. Its existing
// decorations are a static snapshot and it must never acquire focus or
// enroll duplicate interactive/runtime observers.
export function markPresentationSnapshot(element) {
    element.dataset.presentationSnapshot = '';
    element.setAttribute('aria-hidden', 'true');
    element.inert = true;
}

export function isPresentationSnapshot(element) {
    return Boolean(element?.closest?.('[data-presentation-snapshot]'));
}
