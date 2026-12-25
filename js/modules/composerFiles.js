const filesByForm = new WeakMap();

export function getComposerFiles(container) {
    return filesByForm.get(container?.querySelector('.post-form')) || [];
}

export function setComposerFiles(container, files) {
    const form = container?.querySelector('.post-form');
    if (form) filesByForm.set(form, files);
}
