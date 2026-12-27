import { lazyModule } from '../utils/lazyModule.js';
// The markdown editor is only needed once a composer is used, so it is
// imported on first use instead of during initial page load. Reads and
// writes on a not-yet-converted textarea below mirror the editor module's
// own textarea handling, so drafts and the character counter keep working
// before the module arrives.
export const loadMarkdownEditor = lazyModule(() => import('./editor.js'));

export const MARKDOWN_ATTACH_DND_TYPE = 'application/x-nyaitter-attach';

function normalizeMarkdownEditorValue(value) {
    return String(value ?? '').replace(/\r\n?/g, '\n');
}

export function getMarkdownEditorValue(editor) {
    if (loadMarkdownEditor.current) return loadMarkdownEditor.current.getMarkdownEditorValue(editor);
    if (editor instanceof HTMLTextAreaElement) return normalizeMarkdownEditorValue(editor.value);
    if (editor instanceof HTMLElement) {
        void loadMarkdownEditor();
        return normalizeMarkdownEditorValue(editor.textContent || '');
    }
    return '';
}

export function setMarkdownEditorValue(editor, value, options = {}) {
    if (loadMarkdownEditor.current) {
        loadMarkdownEditor.current.setMarkdownEditorValue(editor, value, options);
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
    if (loadMarkdownEditor.current) {
        loadMarkdownEditor.current.insertMarkdownEditorText(editor, value);
        return;
    }
    void loadMarkdownEditor().then((module) => module.insertMarkdownEditorText(editor, value));
}

export function insertMarkdownEditorBlockText(editor, value) {
    if (loadMarkdownEditor.current) {
        loadMarkdownEditor.current.insertMarkdownEditorBlockText(editor, value);
        return;
    }
    void loadMarkdownEditor().then((module) => module.insertMarkdownEditorBlockText(editor, value));
}

export function attachMarkdownContentEditor(editor) {
    return loadMarkdownEditor.current ? loadMarkdownEditor.current.attachMarkdownContentEditor(editor) : editor;
}

export function autoResizeMarkdownEditor(editor) {
    if (loadMarkdownEditor.current) loadMarkdownEditor.current.autoResizeMarkdownEditor(editor);
}

export function getMarkdownEditorSelectionSnapshot(editor) {
    if (loadMarkdownEditor.current) return loadMarkdownEditor.current.getMarkdownEditorSelectionSnapshot(editor);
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
    if (loadMarkdownEditor.current) {
        loadMarkdownEditor.current.replaceMarkdownEditorRange(editor, replacement, start, end, selectionMode);
        return;
    }
    void loadMarkdownEditor().then((module) => module.replaceMarkdownEditorRange(editor, replacement, start, end, selectionMode));
}

export function setupMarkdownEditorPreviewButton(container, editor) {
    if (loadMarkdownEditor.current) {
        loadMarkdownEditor.current.setupMarkdownEditorPreviewButton(container, editor);
        return;
    }
    void loadMarkdownEditor().then((module) => module.setupMarkdownEditorPreviewButton(container, editor));
}

export function setMarkdownEditorAttachmentProvider(editor, provider) {
    if (loadMarkdownEditor.current) {
        loadMarkdownEditor.current.setMarkdownEditorAttachmentProvider(editor, provider);
        return;
    }
    void loadMarkdownEditor().then((module) => module.setMarkdownEditorAttachmentProvider(editor, provider));
}

export function setMarkdownEditorAttachDropHandler(editor, handler) {
    if (loadMarkdownEditor.current) {
        loadMarkdownEditor.current.setMarkdownEditorAttachDropHandler(editor, handler);
        return;
    }
    void loadMarkdownEditor().then((module) => module.setMarkdownEditorAttachDropHandler(editor, handler));
}

export function previewMarkdownAttachDrop(editor, clientX, clientY) {
    if (loadMarkdownEditor.current) return loadMarkdownEditor.current.previewMarkdownAttachDrop(editor, clientX, clientY);
    void loadMarkdownEditor();
    return false;
}

export function commitMarkdownAttachDrop(editor, clientX, clientY) {
    if (loadMarkdownEditor.current) return loadMarkdownEditor.current.commitMarkdownAttachDrop(editor, clientX, clientY);
    void loadMarkdownEditor().then((module) => module.commitMarkdownAttachDrop(editor, clientX, clientY));
    return false;
}

export function cancelMarkdownAttachDrop(editor) {
    if (loadMarkdownEditor.current) loadMarkdownEditor.current.cancelMarkdownAttachDrop(editor);
}
