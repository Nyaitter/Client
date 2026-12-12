// The markdown editor is only needed once a composer is used, so it is
// imported on first use instead of during initial page load. Reads and
// writes on a not-yet-converted textarea below mirror the editor module's
// own textarea handling, so drafts and the character counter keep working
// before the module arrives.
export let markdownEditorModule = null;
let markdownEditorPromise = null;
export function loadMarkdownEditor() {
    if (!markdownEditorPromise) {
        markdownEditorPromise = import('./editor.js').then(
            (module) => {
                markdownEditorModule = module;
                return module;
            },
            (error) => {
                markdownEditorPromise = null;
                throw error;
            },
        );
    }
    return markdownEditorPromise;
}

export const MARKDOWN_ATTACH_DND_TYPE = 'application/x-nyaitter-attach';

function normalizeMarkdownEditorValue(value) {
    return String(value ?? '').replace(/\r\n?/g, '\n');
}

export function getMarkdownEditorValue(editor) {
    if (markdownEditorModule) return markdownEditorModule.getMarkdownEditorValue(editor);
    if (editor instanceof HTMLTextAreaElement) return normalizeMarkdownEditorValue(editor.value);
    if (editor instanceof HTMLElement) {
        void loadMarkdownEditor();
        return normalizeMarkdownEditorValue(editor.textContent || '');
    }
    return '';
}

export function setMarkdownEditorValue(editor, value, options = {}) {
    if (markdownEditorModule) {
        markdownEditorModule.setMarkdownEditorValue(editor, value, options);
        return;
    }
    if (editor instanceof HTMLTextAreaElement) {
        editor.value = normalizeMarkdownEditorValue(value);
        if (options.focus) editor.focus();
        editor.dispatchEvent(new Event('input', { bubbles: true }));
        return;
    }
    if (editor instanceof HTMLElement) {
        void loadMarkdownEditor().then((module) => module.setMarkdownEditorValue(editor, value, options));
    }
}

export function insertMarkdownEditorText(editor, value) {
    if (markdownEditorModule) {
        markdownEditorModule.insertMarkdownEditorText(editor, value);
        return;
    }
    void loadMarkdownEditor().then((module) => module.insertMarkdownEditorText(editor, value));
}

export function insertMarkdownEditorBlockText(editor, value) {
    if (markdownEditorModule) {
        markdownEditorModule.insertMarkdownEditorBlockText(editor, value);
        return;
    }
    void loadMarkdownEditor().then((module) => module.insertMarkdownEditorBlockText(editor, value));
}

export function attachMarkdownContentEditor(editor) {
    return markdownEditorModule ? markdownEditorModule.attachMarkdownContentEditor(editor) : editor;
}

export function autoResizeMarkdownEditor(editor) {
    if (markdownEditorModule) markdownEditorModule.autoResizeMarkdownEditor(editor);
}

export function getMarkdownEditorSelectionSnapshot(editor) {
    if (markdownEditorModule) return markdownEditorModule.getMarkdownEditorSelectionSnapshot(editor);
    if (editor instanceof HTMLTextAreaElement) {
        return {
            start: editor.selectionStart ?? 0,
            end: editor.selectionEnd ?? 0,
            direction: editor.selectionDirection ?? 'none',
        };
    }
    return { start: 0, end: 0, direction: 'none' };
}

export function replaceMarkdownEditorRange(editor, replacement, start, end, selectionMode = 'end') {
    if (editor instanceof HTMLTextAreaElement) {
        editor.focus();
        editor.setRangeText(replacement, start, end, 'end');
        editor.dispatchEvent(new Event('input', { bubbles: true }));
        return;
    }
    if (markdownEditorModule) {
        markdownEditorModule.replaceMarkdownEditorRange(editor, replacement, start, end, selectionMode);
        return;
    }
    void loadMarkdownEditor().then((module) => module.replaceMarkdownEditorRange(editor, replacement, start, end, selectionMode));
}

export function setupMarkdownEditorPreviewButton(container, editor) {
    if (markdownEditorModule) {
        markdownEditorModule.setupMarkdownEditorPreviewButton(container, editor);
        return;
    }
    void loadMarkdownEditor().then((module) => module.setupMarkdownEditorPreviewButton(container, editor));
}

export function setMarkdownEditorAttachmentProvider(editor, provider) {
    if (markdownEditorModule) {
        markdownEditorModule.setMarkdownEditorAttachmentProvider(editor, provider);
        return;
    }
    void loadMarkdownEditor().then((module) => module.setMarkdownEditorAttachmentProvider(editor, provider));
}

export function setMarkdownEditorAttachDropHandler(editor, handler) {
    if (markdownEditorModule) {
        markdownEditorModule.setMarkdownEditorAttachDropHandler(editor, handler);
        return;
    }
    void loadMarkdownEditor().then((module) => module.setMarkdownEditorAttachDropHandler(editor, handler));
}

export function getPageZoom() {
    if (markdownEditorModule) return markdownEditorModule.getPageZoom();
    const root = document.documentElement;
    const width = root?.offsetWidth || 0;
    return width > 0 ? root.getBoundingClientRect().width / width : 1;
}

export function previewMarkdownAttachDrop(editor, clientX, clientY) {
    if (markdownEditorModule) return markdownEditorModule.previewMarkdownAttachDrop(editor, clientX, clientY);
    void loadMarkdownEditor();
    return false;
}

export function commitMarkdownAttachDrop(editor, clientX, clientY) {
    if (markdownEditorModule) return markdownEditorModule.commitMarkdownAttachDrop(editor, clientX, clientY);
    void loadMarkdownEditor().then((module) => module.commitMarkdownAttachDrop(editor, clientX, clientY));
    return false;
}

export function cancelMarkdownAttachDrop(editor) {
    if (markdownEditorModule) markdownEditorModule.cancelMarkdownAttachDrop(editor);
}
