import { createPostFormHTML } from './posts.js';
import { convertTextareaToDirectEditor } from './editorElement.js';
import { attachDockKeyboardInset } from './dockKeyboard.js';
import { getCurrentUser } from '../state.js';

function getDockComposerHost() {
    const nav = document.getElementById('left-nav');
    if (!nav) return null;
    let host = nav.querySelector(':scope > .modern-dock-composer');
    if (!host) {
        host = document.createElement('div');
        host.className = 'modern-dock-composer';
        host.innerHTML =
            '<div class="modern-dock-composer-grab" aria-hidden="true"><span></span></div>' +
            '<div class="post-form-container-modal"></div>';
        nav.appendChild(host);
    }
    return host;
}

export function preparePostEditor(container) {
    let editor = container.querySelector('#post-content');
    if (editor instanceof HTMLTextAreaElement && getCurrentUser()?.settings?.content_editor !== 'textarea') {
        editor = convertTextareaToDirectEditor(editor);
        editor.closest('.markdown-textarea-editor')?.classList.add('is-nyaitter-editor');
        // The rich editor module may arrive after the user's opening gesture.
        // Keep browser paste plain until its normal handlers are installed.
        const abort = new AbortController();
        editor._earlyEditorInput = abort;
        editor.addEventListener('paste', event => {
            if (!event.clipboardData || event.defaultPrevented) return;
            event.preventDefault();
            const text = event.clipboardData.getData('text/plain');
            if (text) document.execCommand('insertText', false, text);
        }, { signal: abort.signal });
        editor.addEventListener('drop', event => event.preventDefault(), { signal: abort.signal });
        let settleComposition;
        editor.addEventListener('compositionstart', () => {
            editor._earlyCompositionFinished = new Promise(resolve => { settleComposition = resolve; });
        }, { signal: abort.signal });
        const endComposition = () => {
            if (!settleComposition) return;
            const settle = settleComposition;
            settleComposition = null;
            requestAnimationFrame(() => {
                settle();
                if (!settleComposition) delete editor._earlyCompositionFinished;
            });
        };
        editor.addEventListener('compositionend', endComposition, { signal: abort.signal });
        editor.addEventListener('blur', endComposition, { signal: abort.signal });
    }
    return editor;
}

export function prepareDockComposerSurface(options = {}) {
    const host = getDockComposerHost();
    const container = host?.querySelector('.post-form-container-modal');
    if (!container) return null;
    // Reopening during the close morph reuses the still-live editor and
    // its listeners, rather than replacing draft content and leaving stale
    // async initialization attached to a different input.
    let surface = container._dockSurface;
    if (!surface) {
        container.innerHTML = createPostFormHTML(true, { draftScope: 'dock' });
        container._ordinaryComposer = true;
        container._composerViewerId = Number(getCurrentUser()?.id);
        container._composerDraftScope = 'dock';
        container.querySelector('#reply-info')?.classList.add('hidden');
        const editor = preparePostEditor(container);
        const pending = new AbortController();
        container.querySelector('.modal-close-btn')?.addEventListener('click',
            () => options.requestClose?.(), { signal: pending.signal });
        surface = container._dockSurface = { host, container, editor, pending };
    }
    host.inert = false;
    options.reveal?.();
    // Observe before the trusted touch-end focus, including when postModal is cold.
    attachDockKeyboardInset();
    surface.editor?.focus({ preventScroll: true });
    return surface;
}
