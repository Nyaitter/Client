import './postMenuController.js';
import { isRepostPending } from './postRepostPending.js';
import { DOM } from '../dom.js';
import { t } from './i18n.js';
import { registerRankAvatar } from './rankAvatarIntegration.js';
import { decorateMenuButtons } from '../icons.js';
import { getCurrentUser, setReplyingTo, setQuotingPost } from '../state.js';
import { getCachedUser } from './cache.js';
import { getEmoji } from './format.js';
import { renderNyarkDown } from './nyarkdown.js';
import { trackModalOpen, trackModalClose } from './modalHistory.js';
import { setModalTransitionOrigin } from './modalAnimate.js';
import { setUserAvatarSource } from '../utils/userAvatar.js';
import { escapeHTML, showLoginGuidance } from '../utils/helpers.js';
import { positionElementRelativeToAnchor } from '../utils/anchorPosition.js';
import { attachDockKeyboardInset, detachDockKeyboardInset, observeComposerViewport } from './dockKeyboard.js';
import '../iconsExtra.js';

import {
    applyPostGroupSelection,
    attachPostFormListeners,
    closeComposerDrafts,
    closePostOptions,
    handleSimpleRepost,
    preloadComposerSubmit,
    scheduleComposerDraftSave,
    promoteQuickAutomaticDraft,
    setPostingGroup,
    updatePostLockButton,
    updatePostToolsOverflow,
} from './composer.js';
import { preparePostEditor, prepareDockComposerSurface } from './dockComposerSurface.js';
import { createPostFormHTML, renderPost, renderUnknownPostReference, filterBlockedPosts, disconnectPostAnimation } from './posts.js';

let postModalReturnFocus = null;
let postViewportController = null;

// 下部メニューを広げて使う投稿エディタの状態。
let dockComposerOpen = false;
let dockComposerRequestClose = null;

let dockTouchStart = null;

// ドックを開いている間は背面のタイムラインを動かさない。html/body の
// overflow を変えると、スクロールした位置では sticky なヘッダーとタブが
// 画面外へ飛ぶため、指とホイールの既定動作だけを止める。
function findDockScroller(target, root, horizontal) {
    let node = target instanceof Element ? target : null;
    while (node && node !== root) {
        const style = getComputedStyle(node);
        if (horizontal ? /(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1
            : /(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) return node;
        node = node.parentElement;
    }
    return null;
}

// ドック内のスクロール領域が、その向きにまだ動けるか。
function dockScrollerMoves(scroller, deltaY) {
    if (!scroller) return false;
    if (deltaY < 0) return scroller.scrollTop > 0;
    if (deltaY > 0) return scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1;
    return false;
}

function handleDockScrollGuard(event) {
    if (!dockComposerOpen || event.defaultPrevented) return;
    const nav = document.getElementById('left-nav');
    const target = event.target;
    const insideDock = target instanceof Node && nav?.contains(target);
    const touch = event.touches?.[0];
    if (insideDock && event.touches?.length > 1) return;
    const dx = event.type === 'wheel' ? event.deltaX : (dockTouchStart?.x ?? touch?.clientX) - touch?.clientX;
    const dy = event.type === 'wheel' ? event.deltaY : (dockTouchStart?.y ?? touch?.clientY) - touch?.clientY;
    const horizontal = Math.abs(dx) > Math.abs(dy);
    const scroller = insideDock ? findDockScroller(target, nav, horizontal) : null;
    if (horizontal ? Boolean(scroller) : dockScrollerMoves(scroller, dy)) return;
    event.preventDefault();
}

function handleDockTouchStart(event) {
    const touch = event.touches[0];
    dockTouchStart = touch ? { x: touch.clientX, y: touch.clientY } : null;
}

function handleDockTouchEnd() {
    dockTouchStart = null;
}

function attachDockScrollGuard() {
    window.addEventListener('wheel', handleDockScrollGuard, { passive: false, capture: true });
    window.addEventListener('touchstart', handleDockTouchStart, { passive: true, capture: true });
    window.addEventListener('touchmove', handleDockScrollGuard, { passive: false, capture: true });
    window.addEventListener('touchend', handleDockTouchEnd, { passive: true, capture: true });
    window.addEventListener('touchcancel', handleDockTouchEnd, { passive: true, capture: true });
}

function detachDockScrollGuard() {
    window.removeEventListener('wheel', handleDockScrollGuard, { capture: true });
    window.removeEventListener('touchstart', handleDockTouchStart, { capture: true });
    window.removeEventListener('touchmove', handleDockScrollGuard, { capture: true });
    window.removeEventListener('touchend', handleDockTouchEnd, { capture: true });
    window.removeEventListener('touchcancel', handleDockTouchEnd, { capture: true });
    dockTouchStart = null;
}

function handleDockComposerKeydown(event) {
    if (!dockComposerOpen || event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    dockComposerRequestClose?.();
}

// 閉じる動きが始まったら、入力中の面からフォーカスを外す。閉じる途中で
// 入力欄に戻ったままだと、ドックが縮んでもキーボードが出たままになる。
function handleDockComposerClosing() {
    const active = document.activeElement;
    if (active instanceof HTMLElement && typeof active.blur === 'function') {
        active.blur();
    }
    const host = document.querySelector('#left-nav > .modern-dock-composer');
    if (host) {
        host.inert = true;
        const container = host.querySelector('.post-form-container-modal');
        scheduleComposerDraftSave(container, { immediate: true });
        closePostOptions(container);
        closeComposerDrafts(container);
    }
    for (const field of host?.querySelectorAll('textarea, input, [contenteditable="true"]') || []) {
        if (typeof field.blur === 'function') field.blur();
    }
}

export function openDockComposer(options = {}) {
    const nav = document.getElementById('left-nav');
    if (!nav || dockComposerOpen) return;
    if (typeof createPostFormHTML !== 'function' || typeof attachPostFormListeners !== 'function') {
        throw new Error('post composer dependencies are not ready');
    }
    if (DOM.postModal && !DOM.postModal.classList.contains('hidden')) closePostModal();

    const {host,container,pending} = options.surface || prepareDockComposerSurface(options) || {};
    pending?.abort();
    if (!host?.isConnected || host.inert || !container) return;

    setReplyingTo(null);
    setQuotingPost(null);
    try {
        const ensureMarkdownEditor = attachPostFormListeners(container, () => {
            if (!container.closest('#post-modal')) dockComposerRequestClose?.();
        });
        container.querySelector('.modal-close-btn')?.addEventListener('click', () => {
            if (container.closest('#post-modal')) closePostModal();
            else dockComposerRequestClose?.();
        });
        dockComposerRequestClose = typeof options.requestClose === 'function' ? options.requestClose : null;
        dockComposerOpen = true;
        attachDockScrollGuard();
        attachDockKeyboardInset();
        document.addEventListener('keydown', handleDockComposerKeydown);
        document.addEventListener('nyaitter:dock-composer-closing', handleDockComposerClosing);
        updatePostToolsOverflow(container);
        void ensureMarkdownEditor?.()?.catch(() => null);
    } catch (error) {
        // 途中で失敗したときは、空のままの投稿欄を残さない。
        dockComposerOpen = false;
        dockComposerRequestClose = null;
        detachDockKeyboardInset();
        detachDockScrollGuard();
        container.replaceChildren();
        host.remove();
        setReplyingTo(null);
        setQuotingPost(null);
        throw error;
    }
}

function releaseDockComposer() {
    if (!dockComposerOpen) return;
    dockComposerOpen = false;
    dockComposerRequestClose = null;
    document.removeEventListener('keydown', handleDockComposerKeydown);
    document.removeEventListener('nyaitter:dock-composer-closing', handleDockComposerClosing);
    detachDockKeyboardInset();
    detachDockScrollGuard();
}

export function closeDockComposer() {
    if (!dockComposerOpen) return;
    releaseDockComposer();
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
    const host = document.querySelector('#left-nav > .modern-dock-composer');
    const container = host?.querySelector('.post-form-container-modal');
    scheduleComposerDraftSave(container,{immediate:true});
    closePostOptions(container);
    closeComposerDrafts(container);
    container?.replaceChildren();
    host?.remove();
    setReplyingTo(null);
    setQuotingPost(null);
}

export async function expandDockComposer() {
    const postModal = DOM.postModal;
    const host = document.querySelector('#left-nav > .modern-dock-composer');
    const container = host?.querySelector('.post-form-container-modal');
    const previous = postModal?.querySelector('.post-form-container-modal');
    if (!dockComposerOpen || !previous || !postModal.classList.contains('hidden')
        || !container?.querySelector('.post-form') || container.querySelector('[aria-busy="true"]')) return false;
    if (!await promoteQuickAutomaticDraft(container)) return false;
    if (!dockComposerOpen || !host?.contains(container) || !postModal.classList.contains('hidden')) return false;
    const editor = container.querySelector('#post-content');
    const focused = document.activeElement === editor;
    const nativeSelection = focused && editor instanceof HTMLTextAreaElement
        ? [editor.selectionStart, editor.selectionEnd, editor.selectionDirection] : null;
    const selection = window.getSelection();
    const range = focused && selection?.rangeCount && editor.contains(selection.anchorNode)
        ? selection.getRangeAt(0).cloneRange() : null;
    closePostOptions(container);
    closeComposerDrafts(container);
    setModalTransitionOrigin(postModal, host.closest('#left-nav'));
    releaseDockComposer();
    previous.replaceWith(container);
    host.remove();
    container.inert = false;
    const menu = container.querySelector('.post-drafts-menu');
    if (menu) {
        menu.id = 'modal-post-drafts';
        menu.dataset.draftScope = 'modal';
        container.querySelector('#post-submit-button')?.setAttribute('aria-controls', menu.id);
    }
    postModalReturnFocus = document.querySelector('#left-nav .nav-item.active');
    showPostModal(postModal, container);
    if (editor && focused) {
        editor.focus({ preventScroll: true });
        if (nativeSelection) editor.setSelectionRange(...nativeSelection);
        else if (range) {
            selection.removeAllRanges();
            selection.addRange(range);
        }
    }
    return true;
}

function handlePostModalKeydown(event) {
    const modal = DOM.postModal;
    if (!modal || modal.classList.contains('hidden') || event.defaultPrevented) return;
    if (event.key === 'Escape') {
        event.preventDefault();
        closePostModal();
        return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...modal.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')]
        .filter(element => !element.closest('[hidden], .hidden'));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
    }
}

function renderQuotingPostPreview(container, quotingPost) {
    const previewContainer = container.querySelector('#quoting-preview-container');
    if (!previewContainer || !quotingPost) return;

    const author = quotingPost.author
        || quotingPost.user
        || getCachedUser(quotingPost.userid)
        || { name: t('composer.account_unknown') };
    const nestedPost = document.createElement('div');
    nestedPost.className = 'nested-repost-container quoting-post-preview nui-card';

    const header = document.createElement('div');
    header.className = 'post-header';
    const icon = document.createElement('img');
    icon.className = 'user-icon nui-avatar';
    setUserAvatarSource(icon, author);
    registerRankAvatar(icon, author);
    icon.alt = t('composer.account_icon_alt', { name: author.name || t('composer.account_unknown') });
    header.appendChild(icon);

    const authorName = document.createElement('span');
    authorName.className = 'post-author';
    authorName.innerHTML = getEmoji(escapeHTML(author.name || t('composer.account_unknown')));
    header.appendChild(authorName);
    nestedPost.appendChild(header);

    const content = document.createElement('div');
    content.className = 'post-content';
    content.innerHTML = renderNyarkDown(
        String(quotingPost.content || ''),
        new Map(),
        { allowMarkdown: true, allowContentDecorations: true, allowAnimations: true },
    );
    nestedPost.appendChild(content);

    if (Array.isArray(quotingPost.attachments) && quotingPost.attachments.length > 0) {
        const attachmentInfo = document.createElement('div');
        attachmentInfo.className = 'attachment-fileinfo';
        attachmentInfo.textContent = t('post.attachments_count', { count: quotingPost.attachments.length });
        nestedPost.appendChild(attachmentInfo);
    }

    previewContainer.replaceChildren(nestedPost);
}

// 返信元のポストと自分の入力欄を同じスクロール領域に置く。
// 投稿者切替・本文・添付・各ツールは通常のコンポーザーの実要素をそのまま使う。
function prepareReplyContext(container) {
    const form = container.querySelector('.post-form');
    const body = form.querySelector('.post-compose-body');
    const account = form.querySelector('.post-account-selector');
    const entry = document.createElement('div');
    entry.className = 'post-reply-entry';
    const input = document.createElement('div');
    input.className = 'post-reply-input';
    input.append(...body.childNodes);
    entry.append(account, input);

    const reference = document.createElement('section');
    reference.className = 'post-reply-reference';
    reference.setAttribute('aria-label', t('post.replying_to_label'));
    reference.setAttribute('aria-busy', 'true');
    const loading = document.createElement('div');
    loading.className = 'spinner';
    loading.setAttribute('role', 'status');
    loading.setAttribute('aria-label', t('common.loading'));
    reference.append(loading);
    body.append(reference, entry);
    form.classList.add('is-reply-composer');
    return reference;
}

function applyReplyTargetSettings(container, replyTo) {
    const groupId = replyTo.groupId || replyTo.group_id || null;
    const group = groupId ? {
        id: groupId,
        name: replyTo.group?.name || replyTo.group_name || t('nav.groups'),
        canAnnounce: false,
    } : null;
    setPostingGroup(container, group, { locked: true });
    if (groupId) void applyPostGroupSelection(container, groupId).catch(() => {});
    container.querySelector('.post-reply-control-button')?.classList.add('hidden');

    if (!group && (replyTo.isPrivate || replyTo.private || replyTo.lock)) {
        const lockButton = container.querySelector('.post-lock-button');
        lockButton?.classList.add('active');
        updatePostLockButton(lockButton);
    }
}

function replyTargetAuthor(post) {
    return post?.author || post?.user || getCachedUser(post?.userid ?? post?.userId);
}

function completeReplyTarget(post) {
    return post && (typeof post.content === 'string' || Array.isArray(post.attachments))
        && replyTargetAuthor(post);
}

function updateReplyLabel(container, replyTo) {
    const replyInfo = container.querySelector('#reply-info');
    const name = replyTargetAuthor(replyTo)?.name || replyTo?.name || replyTo?.username;
    replyInfo.classList.remove('hidden');
    if (!name) {
        replyInfo.textContent = t('post.reply_unknown');
        replyInfo.removeAttribute('title');
        return;
    }
    const label = document.createElement('strong');
    label.textContent = '@' + name;
    replyInfo.replaceChildren(t('post.replying_to_label'), label);
    replyInfo.title = replyInfo.textContent;
}

// A normal reply action already owns the authorized source post. Only an
// incomplete reference requires a single GET, and a late result may never
// repaint a different composer/viewer or change that composer's target.
async function populateReplyContext(container, reference, replyTo) {
    const viewerId = getCurrentUser()?.id;
    const client = globalThis.NyaitterClientInstance;
    const isCurrent = () => container.isConnected && !container.inert
        && !DOM.postModal.classList.contains('hidden')
        && getCurrentUser()?.id === viewerId && globalThis.NyaitterClientInstance === client;
    const submit = container.querySelector('#post-submit-button');
    let source = replyTo;
    const needsFetch = !source.unknown && !completeReplyTarget(source);
    if (needsFetch) submit.disabled = true;
    let rendered = null;
    let targetResolved = !needsFetch && !source.unknown
        && Boolean(filterBlockedPosts([source], { includeHidden: false }).length);
    try {
        if (needsFetch) {
            const data = await client.posts.get(String(source.id));
            if (!isCurrent()) return;
            // Never select content for a different post, even in a malformed response.
            source = String(data?.post?.id) === String(replyTo.id) ? data.post : null;
            if (source && !source.unknown && completeReplyTarget(source)
                && filterBlockedPosts([source], { includeHidden: false }).length) {
                source = { ...source, isPrivate: replyTo.isPrivate };
                setReplyingTo(source);
                applyReplyTargetSettings(container, source);
                targetResolved = true;
                submit.disabled = false;
            }
        }
        if (targetResolved) {
            const author = replyTargetAuthor(source);
            rendered = await renderPost(source, author, {
                readOnly: true, isNested: true, isDirectReply: true,
                // The source timeline has already resolved its mentions. Do
                // not trigger the lookup again just to show a reply preview.
                mentionsCached: !needsFetch,
            });
        }
    } catch (_) {
        // A missing or inaccessible target must not make the composer fail.
        // A rendering failure alone does not revoke an already resolved
        // reply target or prevent the existing submission path.
    }
    if (!isCurrent()) {
        rendered?.querySelectorAll('.post-content').forEach(disconnectPostAnimation);
        return;
    }
    if (!rendered) {
        if (!targetResolved) {
            submit.disabled = true;
            source = null;
        }
        rendered = renderUnknownPostReference(replyTo);
        // An unknown reference has no interactive post target.
        delete rendered.dataset.postId;
    }
    reference.replaceChildren(rendered);
    reference.removeAttribute('aria-busy');
    updateReplyLabel(container, source);
}

// Keyboard resize or late media layout should not leave the focused input
// underneath the fixed tools. Move only this composer body, without
// refocusing the editor or changing scroll during the user's reading gesture.
function observeReplyInputVisibility(container, signal) {
    const reference = container.querySelector('.post-reply-reference');
    const body = reference?.parentElement;
    if (!body || !window.ResizeObserver) return;
    const observer = new ResizeObserver(() => {
        const editor = container.querySelector('#post-content');
        if (document.activeElement !== editor) return;
        const input = editor.getBoundingClientRect();
        const viewport = body.getBoundingClientRect();
        const required = Math.min(48, input.height, viewport.height);
        const hidden = input.top + required - viewport.bottom;
        if (hidden > 0) body.scrollTop += Math.ceil(hidden);
    });
    observer.observe(body);
    observer.observe(reference);
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
}

function showPostModal(postModal, container) {
    postModal.classList.remove('hidden');
    postViewportController?.abort();
    postViewportController = new AbortController();
    observeComposerViewport(postModal, postViewportController.signal);
    observeReplyInputVisibility(container, postViewportController.signal);
    window.matchMedia('(max-width: 544px)').addEventListener('change',
        () => updatePostToolsOverflow(container), { signal: postViewportController.signal });
    const wrapper = container.querySelector('.markdown-textarea-editor');
    wrapper?.addEventListener('click', (event) => {
        if (event.target === wrapper && window.matchMedia('(max-width: 544px)').matches) {
            wrapper.querySelector('#post-content')?.focus();
        }
    }, { signal: postViewportController.signal });
    trackModalOpen('post', closePostModal);
    document.addEventListener('keydown', handlePostModalKeydown);
    postModal.onclick = event => {
        if (event.target === postModal && !closeComposerDrafts(container)) closePostModal();
    };
    updatePostToolsOverflow(container);
}

export function openPostModal(replyTo = null, quotingPost = null, { initialContent = '', isPrivate = false } = {}) {
    const postModal = DOM.postModal;
    let modalFormContainer = postModal?.querySelector('.post-form-container-modal');
    if (!postModal || !modalFormContainer) return;
    if (initialContent && (dockComposerOpen || !postModal.classList.contains('hidden'))) return;
    // 下部メニューのエディタが開いていれば閉じてから、モーダルを開く。
    if (dockComposerOpen) dockComposerRequestClose?.();
    if (replyTo && isPrivate) replyTo = { ...replyTo, isPrivate: true };
    setReplyingTo(replyTo);
    setQuotingPost(quotingPost);
    postModalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (!postModal.classList.contains('hidden')) scheduleComposerDraftSave(modalFormContainer,{immediate:true});
    closePostOptions(modalFormContainer);
    closeComposerDrafts(modalFormContainer);
    modalFormContainer.querySelectorAll('.post-reply-reference .post-content').forEach(disconnectPostAnimation);
    const nextContainer = document.createElement('div');
    nextContainer.className = modalFormContainer.className;
    modalFormContainer.replaceWith(nextContainer);
    modalFormContainer = nextContainer;
    const draftScope = replyTo || quotingPost ? null : 'modal';
    modalFormContainer.inert = false;
    modalFormContainer.innerHTML = createPostFormHTML(true, { draftScope });
    modalFormContainer._ordinaryComposer = Boolean(draftScope) && !initialContent;
    modalFormContainer._composerViewerId = Number(getCurrentUser()?.id);
    modalFormContainer._composerDraftScope = 'modal';
    const form = modalFormContainer.querySelector('.post-form');
    if (initialContent) {
        const editor = form?.querySelector('#post-content');
        if (editor instanceof HTMLTextAreaElement) editor.value = initialContent;
    }
    const editor = preparePostEditor(modalFormContainer);
    const ensureMarkdownEditor = attachPostFormListeners(modalFormContainer);

    let replyReference = null;
    if (replyTo) {
        replyReference = prepareReplyContext(modalFormContainer);
        applyReplyTargetSettings(modalFormContainer, replyTo);
        updateReplyLabel(modalFormContainer,
            replyTo.unknown || !filterBlockedPosts([replyTo], { includeHidden: false }).length ? null : replyTo);
    } else if (quotingPost) {
        renderQuotingPostPreview(modalFormContainer, quotingPost);
    }

    modalFormContainer.querySelector('.modal-close-btn')?.addEventListener('click', closePostModal);
    showPostModal(postModal, modalFormContainer);
    if (replyReference) void populateReplyContext(modalFormContainer, replyReference, replyTo);
    editor?.focus({ preventScroll: true });
    if (initialContent && editor instanceof HTMLTextAreaElement) {
        editor.setSelectionRange(editor.value.length, editor.value.length);
    } else if (initialContent && editor) {
        window.getSelection()?.collapse(editor, editor.childNodes.length);
    }
    void ensureMarkdownEditor?.()?.catch(() => null);
}

export function closePostModal() {
    const postModal = DOM.postModal;
    if (!postModal || postModal.classList.contains('hidden')) return;
    scheduleComposerDraftSave(postModal.querySelector('.post-form-container-modal'),{immediate:true});
    const viewportHeight = postModal.style.getPropertyValue('--composer-viewport-height');
    const viewportTop = postModal.style.getPropertyValue('--composer-viewport-top');
    postModal.classList.add('hidden');
    postViewportController?.abort();
    postViewportController = null;
    if (viewportHeight) {
        postModal.style.setProperty('--composer-viewport-height', viewportHeight);
        postModal.style.setProperty('--composer-viewport-top', viewportTop);
    }
    const container = postModal.querySelector('.post-form-container-modal');
    if (container) {
        container.inert = true;
        container.querySelectorAll('.post-reply-reference .post-content').forEach(disconnectPostAnimation);
        closePostOptions(container);
        closeComposerDrafts(container);
    }
    trackModalClose('post');
    postModal.onclick = null;
    document.removeEventListener('keydown', handlePostModalKeydown);
    setReplyingTo(null);
    setQuotingPost(null);
    if (postModalReturnFocus?.isConnected) postModalReturnFocus.focus();
    postModalReturnFocus = null;
}

window.addEventListener('pagehide', () => {
    const modal = DOM.postModal;
    if (modal && !modal.classList.contains('hidden'))
        scheduleComposerDraftSave(modal.querySelector('.post-form-container-modal'),{immediate:true});
    if (dockComposerOpen)
        scheduleComposerDraftSave(document.querySelector('#left-nav > .modern-dock-composer .post-form-container-modal'),{immediate:true});
});
document.addEventListener('current-user-change', () => {
    const viewer=Number(getCurrentUser()?.id);
    const modal=DOM.postModal?.querySelector('.post-form-container-modal');
    const dock=document.querySelector('#left-nav > .modern-dock-composer .post-form-container-modal');
    if (modal?._composerViewerId != null && modal._composerViewerId !== viewer) {
        modal._composerDiscarded=true;
        closePostModal();
        modal.replaceChildren();
    }
    if (dock?._composerViewerId != null && dock._composerViewerId !== viewer) {
        dock._composerDiscarded=true;
        dockComposerRequestClose?.();
        closeDockComposer();
    }
});

export function openRepostModal(post, triggerButton) {
    if (!getCurrentUser()) return void showLoginGuidance();
    if (isRepostPending(post.id)) return;
    preloadComposerSubmit();
    closePostModal();
    const modalId = `repost-menu-${post.id}`;
    if (document.getElementById(modalId)) return;

    const menu = document.createElement('div');
    menu.id = modalId;
    menu.className = 'post-menu nui-menu-surface is-visible';
    menu.setAttribute('role', 'menu');

    const simpleRepostBtn = document.createElement('button');
    simpleRepostBtn.className = 'repost-btn';
    simpleRepostBtn.setAttribute('role', 'menuitem');
    simpleRepostBtn.textContent = t('post.repost');
    simpleRepostBtn.onclick = (e) => {
        e.stopPropagation();
        void handleSimpleRepost(post.id).catch(console.error);
        menu.remove();
    };

    const quotePostBtn = document.createElement('button');
    quotePostBtn.className = 'quote-btn';
    quotePostBtn.setAttribute('role', 'menuitem');
    quotePostBtn.textContent = t('post.quote');
    quotePostBtn.onclick = (e) => {
        e.stopPropagation();
        openPostModal(null, post);
        menu.remove();
    };

    menu.appendChild(simpleRepostBtn);
    menu.appendChild(quotePostBtn);
    decorateMenuButtons(menu);

    if (triggerButton) {
        document.body.appendChild(menu);
        positionElementRelativeToAnchor(menu, triggerButton, {
            placement: 'top-start',
            gap: 6,
            useFixed: true,
        });
    }

    setTimeout(() => {
        document.addEventListener('click', () => menu.remove(), { once: true });
    }, 0);
}
