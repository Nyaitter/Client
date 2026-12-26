import { t } from './i18n.js';
import { createIconElement, svgIcon } from '../icons.js';
import { getCurrentUser, getPublicProfileCache, getPublicProfileCacheKey } from '../state.js';
import {
    isPinnedPost,
    normalizePostId,
    invalidateTimelinePageCache,
    getDisplayedPostElements,
    getDisplayedPostActionElements,
    getDisplayedPostElementsByAuthor,
    invalidateUserProfilePageCaches,
} from './cache.js';
import { invalidateProfileTabPageCache } from './profilePageCache.js';
import { confirmReactionId, restoreReactionId } from './postReactionIds.js';
import { beginReactionSearchMutation } from './reactionSearchCache.js';
import { updateCachedPost, deleteCachedPost } from './cacheIndex.js';
import { router } from '../router.js';
import { whenVisible } from './translate.js';
import {
    escapeHTML,
    copyTextToClipboard,
    showAppAlert,
    showAppConfirm,
    showLoading,
    showLoginGuidance,
    showToast,
    updateFollowButtonState,
} from '../utils/helpers.js';
import { REPLY_CONTROL_OPTIONS } from './replyControlOptions.js';
import { playModernActionMotion, stopModernActionMotion } from './modernActionMotion.js';

const markNotificationsReadForPost = async (...args) =>
    (await import('./notifications.js')).markNotificationsReadForPost(...args);

let D = {};

export function registerPostActionsDeps(nextDeps) {
    D = nextDeps;
}

export async function copyPost(postId, button) {
    const customBase =
        globalThis.NyaitterClientConfig?.shareUrl ||
        globalThis.NyaitterClientConfig?.postShareUrl;
    let postUrl;
    if (customBase) {
        const cleanBase = String(customBase).trim().replace(/\/+$/, '');
        postUrl = cleanBase.includes('#')
            ? `${cleanBase}/#post/${postId}`
            : `${cleanBase}/posts/${postId}`;
    } else {
        postUrl = `${window.location.origin}${window.location.pathname}#post/${postId}`;
    }
    await copyTextToClipboard(postUrl);
    const menu = button?.closest('.post-menu');
    if (menu) {
        menu.classList.remove('is-visible', 'post-menu-popover');
        menu.style.top = '';
        menu.style.bottom = '';
        menu.style.left = '';
        menu.style.right = '';
    }
    showToast(t('post.link_copied'));
}

export async function pinPost(postId) {
    let cmessage, emessage;

    if (!getCurrentUser()) return showAppAlert(t('common.login_required'));
    if (!isPinnedPost(postId)) {
        cmessage = t('post.pin_confirm');
        emessage = t('post.pin_title');
    } else {
        cmessage = t('post.unpin_confirm');
        emessage = t('post.unpin_title');
    }
    if (!(await showAppConfirm(cmessage))) return;
    showLoading(true);
    try {
        let pinId = null;
        try {
            const pinData = await globalThis.NyaitterClientInstance.posts.pin(postId);
            pinId = pinData?.pin_id;
        } catch (fetchError) {
            throw new Error(t('post.pin_failed', { message: fetchError.message }));
        }
        const normalizedPinId = normalizePostId(pinId);
        getCurrentUser().pin = normalizedPinId;
        const currentUserId = Number(getCurrentUser().id);
        if (Number.isInteger(currentUserId)) {
            getPublicProfileCache().delete(getPublicProfileCacheKey(currentUserId));
            invalidateProfileTabPageCache(currentUserId, 'posts');
        }
        await router();
    } catch (e) {
        console.error(e);
        showAppAlert(t('post.action_failed', { action: emessage }));
    } finally {
        showLoading(false);
    }
}

const REALTIME_METRIC_BUTTON_CLASSES = {
    reply_count: 'reply-button',
    repost_count: 'repost-button',
    like_count: 'like-button',
    star_count: 'star-button',
    impression_raw_count: 'impression-button',
};

const pendingMetricPatches = new WeakMap();
const metricElementNear = new WeakMap();
let metricObserver = null;

function actionCards(postId) {
    return getDisplayedPostActionElements(postId)
        ?? document.querySelectorAll(`.post[data-action-target-id="${postId}"]`);
}

function ownedActionButton(element, className) {
    for (const button of element.querySelectorAll(`.${className}`)) {
        if (button.closest('.post') === element) return button;
    }
    return null;
}

function actionCountSpan(button) {
    return button?.closest('.post-action')?.querySelector('.post-action-count') ?? null;
}

const metricSpanCache = new WeakMap();
function applyMetricPatchToElement(element, patch) {
    let spans = metricSpanCache.get(element);
    if (!spans) {
        spans = {};
        metricSpanCache.set(element, spans);
    }
    for (const [key, className] of Object.entries(REALTIME_METRIC_BUTTON_CLASSES)) {
        if (!(key in patch)) continue;
        if (!(key in spans)) {
            spans[key] = actionCountSpan(ownedActionButton(element, className));
        }
        const span = spans[key];
        if (!span) continue;
        D.setActionCountAnimated(span, patch[key]);
    }
}

function ensureMetricObserver() {
    if (metricObserver || typeof IntersectionObserver === 'undefined') return metricObserver;
    metricObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            metricElementNear.set(entry.target, entry.isIntersecting);
            if (!entry.isIntersecting) continue;
            const pending = pendingMetricPatches.get(entry.target);
            if (pending) {
                pendingMetricPatches.delete(entry.target);
                if (entry.target.isConnected) applyMetricPatchToElement(entry.target, pending);
            }
        }
    }, { rootMargin: '480px 0px' });
    return metricObserver;
}

export function applyRealtimePostMetrics(event) {
    const postId = Number(event?.post_id);
    if (!Number.isInteger(postId) || postId <= 0) return;
    const patch = {};
    for (const key of Object.keys(REALTIME_METRIC_BUTTON_CLASSES)) {
        if (event[key] === undefined) continue;
        const value = Number(event[key]);
        if (!Number.isFinite(value)) continue;
        patch[key] = Math.max(0, Math.trunc(value));
    }
    if (Object.keys(patch).length === 0) return;

    updateCachedPost(postId, patch);
    for (const element of actionCards(postId)) {
        if (element._nyaitterPost && Number(element._nyaitterPost.id) === postId) {
            Object.assign(element._nyaitterPost, patch);
        }
        // 画面から離れたポストへ触れると描画を強制するため、近づくまで遅らせる。
        if (!metricElementNear.has(element)) {
            metricElementNear.set(element, true);
            ensureMetricObserver()?.observe(element);
        }
        if (metricElementNear.get(element) === false) {
            pendingMetricPatches.set(element, { ...pendingMetricPatches.get(element), ...patch });
            continue;
        }
        applyMetricPatchToElement(element, patch);
    }
}

const pendingPostRefreshes = new Map();
const postLayoutClasses = ['post-detail-main', 'thread-line-up', 'thread-line-down'];

function cardsForPostRefresh(postId) {
    const own = getDisplayedPostElements(postId)
        ?? document.querySelectorAll(`.post[data-post-id="${postId}"]`);
    return new Set([...own, ...actionCards(postId)]);
}

const displayedPostWrites = new WeakMap();

async function applyPostChange(id, mergePost, isCurrent) {
    if (!isCurrent()) return;
    updateCachedPost(id, post => Object.assign(post, mergePost(post)));
    const write = {};
    const cards = cardsForPostRefresh(id);
    for (const element of cards) displayedPostWrites.set(element, write);
    for (const element of cards) {
        if (!isCurrent()) return;
        const context = element._postRenderContext;
        if (!context || !element.isConnected || displayedPostWrites.get(element) !== write) continue;
        const ownId = Number(element.dataset.postId);
        const post = ownId === id
            ? mergePost(context.post)
            : { ...context.post, reposted_post: mergePost(context.post.reposted_post) };
        const replacement = await D.renderPost(post, post.author || post.user || context.author, {
            ...context.options,
            mentionsCached: false,
        });
        if (!isCurrent()) return;
        if (!replacement || !element.isConnected || displayedPostWrites.get(element) !== write) continue;
        for (const name of postLayoutClasses) {
            replacement.classList.toggle(name, element.classList.contains(name));
        }
        element.replaceWith(replacement);
        D.finalizePostSizes(replacement);
    }
}

export function applySavedPostEdit(post, isCurrent) {
    const id = Number(post.id);
    if (!Number.isInteger(id) || id <= 0) return;
    return applyPostChange(id, existing => ({
        ...existing,
        ...post,
        attachments: post.attachments.map(attachment => {
            if (attachment?.type !== 'poll') return attachment;
            const previous = Array.isArray(existing.attachments) && existing.attachments.find(item =>
                item?.type === 'poll' && String(item.poll_id) === String(attachment.poll_id));
            return previous?.poll ? { ...attachment, poll: previous.poll } : attachment;
        }),
    }), isCurrent);
}

export async function refreshDisplayedPost(postId) {
    const id = Number(postId);
    if (!Number.isInteger(id) || id <= 0 || cardsForPostRefresh(id).size === 0) return;

    const viewer = getCurrentUser();
    const client = globalThis.NyaitterClientInstance;
    const existing = pendingPostRefreshes.get(id);
    if (existing && existing.viewer === viewer && existing.client === client) {
        existing.dirty = true;
        return;
    }

    const pending = { viewer, client, dirty: false };
    pendingPostRefreshes.set(id, pending);
    const isCurrent = () => pendingPostRefreshes.get(id) === pending
        && getCurrentUser() === viewer
        && globalThis.NyaitterClientInstance === client;

    try {
        do {
            pending.dirty = false;
            let freshPost;
            try {
                const data = await client.posts.get(String(id));
                freshPost = data?.post || data;
            } catch (_) {
                // 取得失敗時は表示中の内容を保つ。
            }
            if (!isCurrent()) return;
            if (pending.dirty || Number(freshPost?.id) !== id) continue;

            await applyPostChange(id, post => ({ ...post, ...freshPost }), () => isCurrent() && !pending.dirty);
        } while (pending.dirty && isCurrent() && cardsForPostRefresh(id).size > 0);
    } finally {
        if (pendingPostRefreshes.get(id) === pending) pendingPostRefreshes.delete(id);
    }
}

export async function deletePost(postId) {
    if (!getCurrentUser()) return showAppAlert(t('common.login_required'));
    if (!(await showAppConfirm(t('post.delete_confirm')))) return;
    showLoading(true);
    try {
        const currentUser = getCurrentUser();
        if (currentUser?.admin) {
            await globalThis.NyaitterClientInstance.posts.adminDelete(String(postId));
        } else {
            await globalThis.NyaitterClientInstance.posts.delete(postId);
        }

        invalidateTimelinePageCache();
        deleteCachedPost(postId);
        D.removePostFromTimeline(postId);
    } catch (e) {
        console.error(e);
        showAppAlert(t('post.delete_failed'));
    } finally {
        showLoading(false);
    }
}

export async function handleDislikePost(postId, menu = null) {
    if (!getCurrentUser()) return showAppAlert(t('common.login_required'));
    menu?.classList.remove('is-visible');
    try {
        await globalThis.NyaitterClientInstance.posts.dislike(String(postId));
        showToast(t('post.low_relevance_toast'));
    } catch (e) {
        console.error('Dislike error:', e);
        showToast(t('post.rating_send_failed'));
    }
}

export async function handleFollowMenuToggle(author, menu = null) {
    const currentUser = getCurrentUser();
    if (!currentUser || !author?.id) return showAppAlert(t('common.login_required'));
    menu?.classList.remove('is-visible');
    const targetUserId = Number(author.id);
    const isFollowing = Array.isArray(currentUser.follow) && currentUser.follow.some((id) => Number(id) === targetUserId);
    const originalFollows = Array.isArray(currentUser.follow) ? [...currentUser.follow] : [];

    const nextFollows = new Set(originalFollows.map(Number));
    if (!isFollowing) nextFollows.add(targetUserId);
    else nextFollows.delete(targetUserId);
    currentUser.follow = [...nextFollows];

    try {
        const data = await globalThis.NyaitterClientInstance.users.follow(targetUserId);
        if (Array.isArray(data?.updated_follows)) {
            currentUser.follow = data.updated_follows;
        }
        invalidateTimelinePageCache();
        invalidateUserProfilePageCaches(targetUserId);
    } catch (e) {
        currentUser.follow = originalFollows;
        console.error('フォロー切り替えエラー:', e);
        showAppAlert(t('post.follow_update_failed'));
    }
}

export async function handleBlockMenuToggle(author, menu = null) {
    const currentUser = getCurrentUser();
    if (!currentUser || !author?.id) return showAppAlert(t('common.login_required'));
    menu?.classList.remove('is-visible');
    const targetUserId = Number(author.id);
    const isBlocked = Array.isArray(currentUser.block) && currentUser.block.some((id) => Number(id) === targetUserId);

    if (!isBlocked) {
        if (!(await showAppConfirm(t('post.block_confirm', { name: `@${author.name || t('post.user_fallback')}` })))) {
            return;
        }
    }

    try {
        const client = globalThis.NyaitterClientInstance;
        const res = await client.users.toggleBlock(targetUserId);
        const nowBlocked = Boolean(res?.blocked);
        currentUser.block = Array.isArray(res?.block)
            ? res.block
            : (nowBlocked
                ? [...(currentUser.block || []).filter((id) => Number(id) !== targetUserId), targetUserId]
                : (currentUser.block || []).filter((id) => Number(id) !== targetUserId));
        invalidateTimelinePageCache();
        invalidateUserProfilePageCaches(targetUserId);
        showAppAlert(nowBlocked ? t('post.blocked', { name: author.name || t('post.user_fallback') }) : t('post.unblocked', { name: author.name || t('post.user_fallback') }));
        if (nowBlocked) {
            const displayed = getDisplayedPostElementsByAuthor(targetUserId)
                ?? document.querySelectorAll('.post[data-action-target-id]');
            displayed.forEach((el) => {
                if (Number(el._nyaitterPost?.userid || el._nyaitterPost?.userId) === targetUserId) {
                    el.style.opacity = '0.3';
                }
            });
        }
    } catch (e) {
        console.error('ブロック切り替えエラー:', e);
        showAppAlert(t('post.block_failed'));
    }
}

export async function handleMuteMenuToggle(author, menu = null) {
    const currentUser = getCurrentUser();
    if (!currentUser || !author?.id) return showAppAlert(t('common.login_required'));
    menu?.classList.remove('is-visible');
    const targetUserId = Number(author.id);
    const isMuted = author.is_muted === true
        || (Array.isArray(currentUser.mute) && currentUser.mute.some((id) => Number(id) === targetUserId));

    if (!isMuted) {
        if (!(await showAppConfirm(t('post.mute_confirm', { name: `@${author.name || t('post.user_fallback')}` })))) {
            return;
        }
    }

    try {
        const client = globalThis.NyaitterClientInstance;
        const res = await client.users.toggleMute(targetUserId);
        const nowMuted = Boolean(res?.muted);
        currentUser.mute = Array.isArray(res?.mute)
            ? res.mute
            : (nowMuted
                ? [...(currentUser.mute || []).filter((id) => Number(id) !== targetUserId), targetUserId]
                : (currentUser.mute || []).filter((id) => Number(id) !== targetUserId));
        invalidateTimelinePageCache();
        invalidateUserProfilePageCaches(targetUserId);
        showAppAlert(nowMuted ? t('post.muted', { name: author.name || t('post.user_fallback') }) : t('post.unmuted', { name: author.name || t('post.user_fallback') }));
        if (nowMuted) {
            const displayed = getDisplayedPostElementsByAuthor(targetUserId)
                ?? document.querySelectorAll('.post[data-action-target-id]');
            displayed.forEach((el) => {
                const shownAuthorId = Number(el._displayAuthor?.id ?? el._nyaitterPost?.userid ?? el._nyaitterPost?.userId);
                if (shownAuthorId === targetUserId) {
                    el.remove();
                }
            });
        }
    } catch (e) {
        console.error('ミュート切り替えエラー:', e);
        showAppAlert(t('post.mute_failed'));
    }
}

export function openReplyControlModal(post, onUpdated = null) {
    const existing = document.getElementById('reply-control-modal');
    if (existing) existing.remove();

    const currentControl = post.reply_control || post.replyControl || 'everyone';
    const modal = document.createElement('div');
    modal.id = 'reply-control-modal';
    modal.className = 'modal-overlay nui-modal-backdrop';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `
        <div class="modal-content nui-modal" style="max-width: 352px; padding: 1.25rem;">
            <button type="button" class="modal-close-btn" aria-label="${t('common.close')}">×</button>
            <div style="margin-bottom: 1rem;">
                <h3 style="margin: 0 0 0.4rem 0; font-size: 1.15rem;">${t('post.reply_control_title')}</h3>
                <p class="nui-help-text" style="margin: 0; font-size: 0.85rem; color: var(--secondary-text-color);">
                    ${t('post.reply_control_desc')}
                </p>
            </div>
            <div class="reply-control-modal-options" style="display: flex; flex-direction: column; gap: 0.5rem; margin-bottom: 0.5rem;">
                ${REPLY_CONTROL_OPTIONS.map((opt) => `
                    <button type="button" class="post-reply-control-menu-item ${opt.id === currentControl ? 'active' : ''}" data-control="${opt.id}" style="padding: 0.75rem; border: 1px solid var(--border-color); border-radius: 10px; width: 100%; text-align: left;">
                        <span class="post-reply-control-menu-icon" aria-hidden="true" style="margin-right: 0.5rem;">${opt.icon}</span>
                        <span class="post-reply-control-menu-copy">
                            <strong>${escapeHTML(opt.title)}</strong>
                            <small>${escapeHTML(opt.description)}</small>
                        </span>
                    </button>
                `).join('')}
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const closeModal = () => modal.remove();
    modal.querySelector('.modal-close-btn')?.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    modal.querySelectorAll('[data-control]').forEach((item) => {
        item.addEventListener('click', async () => {
            const nextControl = item.dataset.control;
            if (nextControl === currentControl) {
                closeModal();
                return;
            }
            item.disabled = true;
            try {
                await globalThis.NyaitterClientInstance.posts.update(post.id, {
                    content: post.content,
                    attachments: post.attachments,
                    mask: post.mask,
                    lock: post.lock,
                    replyControl: nextControl,
                });
                post.reply_control = nextControl;
                post.replyControl = nextControl;
                updateCachedPost(post.id, (p) => {
                    p.reply_control = nextControl;
                    p.replyControl = nextControl;
                });
                const displayed = getDisplayedPostElements(post.id)
                    ?? document.querySelectorAll(`.post[data-post-id="${Number(post.id)}"]`);
                for (const element of displayed) {
                    const renderedPost = element._nyaitterPost;
                    if (!renderedPost || Number(renderedPost.id) !== Number(post.id)) continue;
                    renderedPost.reply_control = nextControl;
                    renderedPost.replyControl = nextControl;
                    const replacement = await D.renderPost(renderedPost, renderedPost.author || renderedPost.user || null, {});
                    if (replacement) {
                        element.replaceWith(replacement);
                        D.finalizePostSizes(replacement);
                    }
                }
                closeModal();
                showAppAlert(t('post.reply_control_updated'));
                if (typeof onUpdated === 'function') {
                    await onUpdated(nextControl);
                }
            } catch (err) {
                console.error(err);
                showAppAlert(t('post.reply_control_failed'));
                item.disabled = false;
            }
        });
    });
}

const communityNoteCache = new Map();
const communityNoteRequests = new Map();
const COMMUNITY_NOTE_CACHE_TTL_MS = 60_000;
const communityNoteLazyPending = new WeakMap();

// コミュニティノートの理由タグは全画面で共通のマスタデータなので、
// モジュール内で一度だけ取得して使い回す。
let communityNoteReasonTagsCache = null;
let communityNoteReasonTagsRequest = null;

async function fetchCommunityNoteReasonTags() {
    if (communityNoteReasonTagsCache) {
        return { data: { tags: communityNoteReasonTagsCache }, error: null };
    }
    if (!communityNoteReasonTagsRequest) {
        communityNoteReasonTagsRequest = globalThis.NyaitterClientInstance.notes
            .getReasonTags()
            .then(
                (data) => ({ data, error: null }),
                (error) => ({ data: null, error }),
            );
    }
    const result = await communityNoteReasonTagsRequest;
    if (result.error) {
        // 失敗時は次回呼び出しで再取得できるようにする。
        communityNoteReasonTagsRequest = null;
        return { data: null, error: result.error };
    }
    const tags = Array.isArray(result.data?.tags) ? result.data.tags : [];
    communityNoteReasonTagsCache = tags;
    return { data: { tags }, error: null };
}

let communityNoteControlId = 0;
const noteEmblemIcon = svgIcon('<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>', 1.8, true);

function createNoteEmblem() {
    const emblem = document.createElement('span');
    emblem.className = 'community-note-emblem';
    emblem.innerHTML = noteEmblemIcon;
    return emblem;
}

function communityNoteButton(className, text) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = text;
    return button;
}

function parseCommunityNoteSource(value) {
    try {
        const url = new URL(String(value ?? '').trim());
        return url.protocol === 'https:' && !url.username && !url.password ? url : null;
    } catch {
        return null;
    }
}

function communityNoteTagsForSide(data, side) {
    return (data?.tags || [])
        .filter((tag) => tag?.side === side && String(tag.code || '').trim())
        .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
}

async function renderNoteRatingReasons(panel, helpful, closePanel, sendRating, choiceButtons) {
    const heading = document.createElement('p');
    heading.className = 'community-note-reason-heading';
    heading.textContent = t('post.note_reason_optional');
    const loading = document.createElement('p');
    loading.className = 'community-note-reason-loading';
    loading.setAttribute('role', 'status');
    loading.textContent = t('post.note_reasons_loading');
    panel.replaceChildren(heading, loading);

    const { data } = await fetchCommunityNoteReasonTags();
    if (!loading.isConnected) return;

    const chips = document.createElement('div');
    chips.className = 'community-note-reason-chips';
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', heading.textContent);
    const selection = new Set();
    const confirm = communityNoteButton('community-note-reason-confirm nui-button', t('post.note_rate_with_reason'));
    const skip = communityNoteButton('community-note-reason-skip', t('post.note_rate_without_reason'));
    const cancel = communityNoteButton('community-note-reason-cancel', t('common.cancel'));
    const error = document.createElement('p');
    error.className = 'community-note-error';
    error.setAttribute('role', 'alert');
    error.hidden = true;
    let busy = false;

    const sync = () => {
        confirm.disabled = busy || !selection.size;
        for (const button of chips.children) {
            const selected = selection.has(button.dataset.reasonCode);
            button.setAttribute('aria-pressed', String(selected));
            button.disabled = busy || (!selected && selection.size >= 3);
        }
        for (const button of [...choiceButtons, skip, cancel]) button.disabled = busy;
        panel.toggleAttribute('aria-busy', busy);
    };

    const submit = async (codes, button) => {
        busy = true;
        error.hidden = true;
        sync();
        try {
            await sendRating(codes);
        } catch {
            busy = false;
            sync();
            error.hidden = false;
            error.textContent = t('post.note_rate_failed');
            button.focus();
        }
    };

    for (const tag of communityNoteTagsForSide(data, helpful ? 'positive' : 'negative')) {
        const code = String(tag.code);
        const chip = communityNoteButton('community-note-reason-chip', String(tag.label || code));
        chip.dataset.reasonCode = code;
        if (tag.description) chip.title = String(tag.description);
        chip.addEventListener('click', () => {
            if (!selection.delete(code)) selection.add(code);
            sync();
        });
        chips.append(chip);
    }

    if (chips.childElementCount) loading.replaceWith(chips);
    else loading.textContent = t('post.note_reasons_failed');

    confirm.hidden = !chips.childElementCount;
    confirm.addEventListener('click', () => void submit([...selection], confirm));
    skip.addEventListener('click', () => void submit([], skip));
    cancel.addEventListener('click', closePanel);
    const actions = document.createElement('div');
    actions.className = 'community-note-reason-actions';
    actions.append(confirm, skip, cancel);
    panel.append(error, actions);
    sync();
}

function fetchCommunityNotes(postId, { force = false } = {}) {
    if (!force) {
        const hit = communityNoteCache.get(postId);
        if (hit && hit.expiresAt > Date.now()) {
            return Promise.resolve({ data: hit.data, error: null });
        }
        const pending = communityNoteRequests.get(postId);
        if (pending) return pending;
    }
    const request = globalThis.NyaitterClientInstance.notes.list(postId).then(
        (data) => ({ data, error: null }),
        (error) => ({ data: null, error }),
    ).then((result) => {
        if (!result?.error && result?.data) {
            if (communityNoteCache.size >= 500 && !communityNoteCache.has(postId)) {
                communityNoteCache.delete(communityNoteCache.keys().next().value);
            }
            communityNoteCache.set(postId, {
                data: result.data,
                expiresAt: Date.now() + COMMUNITY_NOTE_CACHE_TTL_MS,
            });
        }
        return result;
    });
    communityNoteRequests.set(postId, request);
    request.then(
        () => { if (communityNoteRequests.get(postId) === request) communityNoteRequests.delete(postId); },
        () => { if (communityNoteRequests.get(postId) === request) communityNoteRequests.delete(postId); },
    );
    return request;
}

function deferCommunityNoteCard(post, postBody, postId) {
    if (postBody.querySelector?.('.community-note-card')) return;
    if (communityNoteLazyPending.get(postBody) === postId) return;
    communityNoteLazyPending.set(postBody, postId);
    whenVisible(postBody, () => {
        if (communityNoteLazyPending.get(postBody) !== postId) return;
        communityNoteLazyPending.delete(postBody);
        void renderCommunityNoteCard(post, postBody, { immediate: true });
    });
}

export async function renderCommunityNoteCard(post, postBody, { immediate = false, force = false } = {}) {
    if (!post || !postBody) return;
    const postId = Number(post?.id);
    if (!Number.isFinite(postId)) return;
    // 設定でコミュニティノートを非表示にしている場合は、
    // API 呼び出しもカード描画も行わない。
    if (getCurrentUser()?.settings?.show_community_notes === false) return;

    // 一覧では表示領域に入るまで取得を遅らせ、投稿ごとの即時取得 (N+1) を避ける。
    if (!immediate && typeof IntersectionObserver === 'function' && postBody instanceof Element) {
        deferCommunityNoteCard(post, postBody, postId);
        return;
    }

    try {
        // posts レスポンスに集約済みのノートがあれば個別取得しない。
        // force 時 (ノート作成・評価直後の再描画) は最新を取り直す。
        let data;
        if (!force && Array.isArray(post.community_notes)) {
            data = {
                notes: post.community_notes,
                eligible: Boolean(post.community_notes_eligible),
            };
        } else {
            const result = await fetchCommunityNotes(postId, { force });
            if (result.error || !result.data) return;
            data = result.data;
        }
        const notes = Array.isArray(data?.notes) ? data.notes : [];
        const note =
            notes.find((n) => String(n?.status) === 'public') || notes[0];
        if (!note) return;

        let container = null;
        try {
            container =
                postBody.querySelector(':scope > .attachments-container') ||
                null;
        } catch (e) {
            container = null;
        }
        if (!container) {
            container = document.createElement('div');
            container.className = 'attachments-container';
            const nested = typeof postBody.querySelector === 'function'
                ? postBody.querySelector(':scope > .nested-repost-container')
                : null;
            if (nested) postBody.insertBefore(container, nested);
            else postBody.appendChild(container);
        }

        // 既存のノートカードを除去
        container
            .querySelectorAll(':scope > .community-note-card')
            .forEach((el) => el.remove());

        const card = document.createElement('article');
        card.className = 'community-note-card';
        card.dataset.noteId = String(note.id);
        card.addEventListener('click', (event) => event.stopPropagation());

        const currentUser = getCurrentUser();
        const isOwnNote = Boolean(currentUser) && Number(currentUser.id) === Number(note.userId);
        const noteStatus = String(note.status || '');
        card.dataset.status = noteStatus;

        const header = document.createElement('header');
        header.className = 'community-note-header';
        const title = document.createElement('strong');
        title.className = 'community-note-title';
        title.textContent = t('settings.community_notes');
        const heading = document.createElement('div');
        heading.className = 'community-note-heading';
        heading.append(createNoteEmblem(), title);
        header.append(heading);
        if (isOwnNote || noteStatus !== 'public') {
            const state = document.createElement('span');
            state.className = 'community-note-state';
            state.textContent = t(isOwnNote ? 'post.note_yours' : 'post.note_suggested_by_others');
            header.append(state);
        }

        const content = document.createElement('p');
        content.className = 'community-note-text';
        const fullContent = String(note.content || '');
        const chars = [...fullContent];
        const contentLimit = 500;
        content.textContent = chars.length > contentLimit
            ? `${chars.slice(0, contentLimit).join('')}…`
            : fullContent;
        card.append(header, content);

        if (chars.length > contentLimit) {
            content.id = `community-note-text-${++communityNoteControlId}`;
            const readMore = communityNoteButton('community-note-readmore', t('post.read_more'));
            readMore.setAttribute('aria-controls', content.id);
            readMore.setAttribute('aria-expanded', 'false');
            const preview = content.textContent;
            readMore.addEventListener('click', () => {
                const expanded = readMore.getAttribute('aria-expanded') === 'true';
                readMore.setAttribute('aria-expanded', String(!expanded));
                content.textContent = expanded ? preview : fullContent;
                readMore.textContent = t(expanded ? 'post.read_more' : 'post.note_read_less');
            });
            card.append(readMore);
        }

        const reasons = Array.isArray(note.reasons) ? note.reasons : [];
        if (reasons.length > 0) {
            const codes = new Map();
            for (const reason of reasons) {
                const code = typeof reason === 'string' ? reason.trim() : String(reason?.code || '').trim();
                const label = String(reason?.label || '').trim();
                if (code || label) codes.set(code || label, label);
            }
            const tags = document.createElement('ul');
            tags.className = 'community-note-tags';
            tags.hidden = true;
            card.append(tags);
            void fetchCommunityNoteReasonTags().then(({ data }) => {
                const labels = new Map((data?.tags || []).map((tag) => [tag.code, tag.label]));
                const displayLabels = new Set([...codes].map(([code, label]) => label || labels.get(code)));
                for (const label of displayLabels) {
                    if (!label) continue;
                    const tag = document.createElement('li');
                    tag.textContent = label;
                    tags.append(tag);
                }
                tags.hidden = !tags.childElementCount;
            });
        }

        const sources = document.createElement('ul');
        sources.className = 'community-note-source-list';
        const linksSeen = new Set();
        for (const source of Array.isArray(note.sources) ? note.sources : []) {
            const parsed = parseCommunityNoteSource(source?.url ?? source);
            if (!parsed || linksSeen.has(parsed.href)) continue;
            linksSeen.add(parsed.href);
            const entry = document.createElement('li');
            const link = document.createElement('a');
            link.className = 'community-note-source-link';
            link.href = parsed.href;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            const text = document.createElement('span');
            text.className = 'community-note-source-text';
            const name = document.createElement('span');
            name.className = 'community-note-source-name';
            const label = String(source?.title || '').trim();
            name.textContent = label || parsed.hostname;
            const address = document.createElement('span');
            address.className = 'community-note-source-address';
            address.textContent = label ? parsed.hostname : parsed.href;
            text.append(name, address);
            const icon = createIconElement('attachment');
            icon.setAttribute('aria-hidden', 'true');
            link.append(icon, text);
            entry.append(link);
            sources.append(entry);
        }
        if (sources.childElementCount > 0) {
            const sourceBlock = document.createElement('div');
            sourceBlock.className = 'community-note-sources';
            const sourcesLabel = document.createElement('p');
            sourcesLabel.className = 'community-note-sources-label';
            sourcesLabel.textContent = t('post.note_sources');
            sourceBlock.append(sourcesLabel, sources);
            card.append(sourceBlock);
        }

        const rating = document.createElement('div');
        rating.className = 'community-note-rating';
        const count = document.createElement('span');
        count.className = 'community-note-rating-count';
        const updateCount = () => {
            count.hidden = !(Number(note.helpfulCount) > 0);
            count.textContent = count.hidden ? '' : t('post.note_helpful_with_count', { count: note.helpfulCount });
        };
        updateCount();

        const canRate = Boolean(currentUser) && !isOwnNote;
        const ratedLabel = document.createElement('span');
        ratedLabel.className = 'community-note-rated-label';
        ratedLabel.setAttribute('role', 'status');
        ratedLabel.tabIndex = -1;
        ratedLabel.textContent = t('post.note_rated');
        const hasRating = note.myRating === true || note.myRating === false;
        ratedLabel.hidden = !hasRating;
        rating.append(ratedLabel);

        if (canRate && !hasRating) {
            const question = document.createElement('p');
            question.className = 'community-note-rating-question';
            question.textContent = t('post.note_helpful_question');
            const evaluate = communityNoteButton('community-note-evaluate-btn', t('post.note_rate'));
            const choices = document.createElement('div');
            choices.className = 'community-note-rating-choices';
            choices.hidden = true;
            choices.setAttribute('role', 'group');
            choices.setAttribute('aria-label', question.textContent);
            const helpful = communityNoteButton('community-note-rating-btn', t('post.note_helpful'));
            const unhelpful = communityNoteButton('community-note-rating-btn', t('post.note_unhelpful'));
            const panel = document.createElement('div');
            panel.className = 'community-note-reason-panel';
            panel.id = `community-note-reasons-${++communityNoteControlId}`;
            panel.hidden = true;
            choices.append(helpful, unhelpful);
            for (const button of [helpful, unhelpful]) {
                button.setAttribute('aria-controls', panel.id);
                button.setAttribute('aria-expanded', 'false');
            }
            let activeChoice = null;
            const closePanel = () => {
                activeChoice?.setAttribute('aria-expanded', 'false');
                activeChoice?.focus();
                activeChoice = null;
                panel.replaceChildren();
                panel.hidden = true;
            };

            evaluate.addEventListener('click', () => {
                evaluate.hidden = true;
                choices.hidden = false;
                helpful.focus();
            });
            for (const [button, value] of [[helpful, true], [unhelpful, false]]) {
                button.addEventListener('click', () => {
                    if (activeChoice === button) {
                        closePanel();
                        return;
                    }
                    activeChoice?.setAttribute('aria-expanded', 'false');
                    activeChoice = button;
                    button.setAttribute('aria-expanded', 'true');
                    panel.hidden = false;
                    void renderNoteRatingReasons(panel, value, closePanel, async (codes) => {
                        const response = await globalThis.NyaitterClientInstance.notes.rate(note.id, {
                            helpful: value,
                            ...(codes.length ? { reasons: codes } : {}),
                        });
                        if (!response) throw new Error('Missing note rating response');
                        note.myRating = value;
                        note.helpfulCount = response.helpfulCount ?? note.helpfulCount;
                        note.totalRatingCount = response.totalRatingCount ?? note.totalRatingCount;
                        panel.remove();
                        question.remove();
                        choices.remove();
                        evaluate.remove();
                        ratedLabel.hidden = false;
                        ratedLabel.focus();
                        updateCount();
                    }, [helpful, unhelpful]);
                });
            }
            rating.prepend(question, evaluate, choices);
            rating.append(count, panel);
        } else {
            rating.append(count);
        }

        rating.hidden = !canRate && !hasRating && count.hidden;
        card.append(rating);
        container.prepend(card);
    } catch (e) {
        console.error('renderCommunityNoteCard error:', e);
    }
}

export function openCommunityNoteModal(postId, post, postBody) {
    const numericPostId = Number(postId);
    if (!Number.isSafeInteger(numericPostId) || numericPostId <= 0) return;

    const existing = document.getElementById('community-note-create-modal');
    if (existing?.open) return;
    const launchButton = postBody?.closest('.post')?.querySelector('.post-menu-btn');
    const modal = document.createElement('dialog');
    modal.id = 'community-note-create-modal';
    modal.className = 'community-note-create-modal';
    modal.setAttribute('aria-labelledby', 'community-note-modal-title');

    modal.innerHTML = `
        <form class="community-note-modal-content">
            <header class="community-note-modal-header">
                <div class="community-note-heading">
                    <h2 class="community-note-modal-title" id="community-note-modal-title">${t('post.note_create_title')}</h2>
                </div>
                <button type="button" class="community-note-modal-close" aria-label="${t('common.close')}">×</button>
            </header>
            <div class="community-note-modal-fields">
                <div class="community-note-modal-field">
                    <label class="community-note-modal-label" for="community-note-content">${t('post.note_content_label')}</label>
                    <textarea id="community-note-content" class="community-note-modal-textarea nui-input" rows="5" autofocus placeholder="${t('post.note_content_placeholder')}"></textarea>
                    <p class="community-note-modal-count"></p>
                </div>
                <div class="community-note-modal-field">
                    <label class="community-note-modal-label" for="community-note-source">${t('post.note_source_optional')}</label>
                    <input type="url" id="community-note-source" class="community-note-modal-input nui-input" inputmode="url" placeholder="https://…" dir="ltr" />
                </div>
                <fieldset class="community-note-modal-field community-note-modal-reasons-field">
                    <legend class="community-note-modal-label">${t('post.note_reason_optional')}</legend>
                    <div class="community-note-modal-reasons">
                        <p class="community-note-reason-loading" role="status">${t('post.note_reasons_loading')}</p>
                    </div>
                </fieldset>
                <p class="community-note-error" role="alert" hidden></p>
            </div>
            <footer class="community-note-modal-actions">
                <button type="button" class="community-note-modal-cancel nui-button-secondary">${t('common.cancel')}</button>
                <button type="submit" class="nui-button">${t('common.send')}</button>
            </footer>
        </form>
    `;

    const form = modal.querySelector('form');
    form.noValidate = true;
    modal.querySelector('.community-note-heading').prepend(createNoteEmblem());
    const content = modal.querySelector('#community-note-content');
    const source = modal.querySelector('#community-note-source');
    const count = modal.querySelector('.community-note-modal-count');
    const reasons = modal.querySelector('.community-note-modal-reasons');
    const reasonsField = modal.querySelector('.community-note-modal-reasons-field');
    const close = modal.querySelector('.community-note-modal-close');
    const cancel = modal.querySelector('.community-note-modal-cancel');
    const submit = modal.querySelector('[type="submit"]');
    const error = modal.querySelector('.community-note-error');
    let pending = false;

    const showError = (message, input) => {
        error.textContent = message;
        error.hidden = false;
        if (input) {
            input.setAttribute('aria-invalid', 'true');
            input.focus();
        }
    };

    const syncContent = () => {
        const length = [...content.value].length;
        count.textContent = `${length} / 1000`;
        count.classList.toggle('is-over-limit', length > 1000);
    };
    const clearError = (event) => {
        const field = event.currentTarget;
        if (field.getAttribute('aria-invalid') === 'true') {
            field.removeAttribute('aria-invalid');
            error.hidden = true;
        }
    };
    content.addEventListener('input', syncContent);
    content.addEventListener('input', clearError);
    source.addEventListener('input', clearError);
    syncContent();

    void fetchCommunityNoteReasonTags().then(({ data }) => {
        if (!modal.isConnected) return;
        reasons.replaceChildren();
        for (const tag of communityNoteTagsForSide(data, 'create')) {
            const label = document.createElement('label');
            label.className = 'community-note-modal-reason';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.value = String(tag.code);
            const text = document.createElement('span');
            text.textContent = String(tag.label || tag.code);
            if (tag.description) label.title = String(tag.description);
            label.append(checkbox, text);
            reasons.append(label);
        }
        reasonsField.hidden = !reasons.childElementCount;
    });
    reasons.addEventListener('change', () => {
        const atLimit = reasons.querySelectorAll('input:checked').length >= 3;
        for (const input of reasons.querySelectorAll('input')) input.disabled = atLimit && !input.checked;
    });

    for (const button of [close, cancel]) {
        button.addEventListener('click', () => modal.close());
    }
    modal.addEventListener('cancel', (event) => {
        if (pending) event.preventDefault();
    });
    modal.addEventListener('close', () => {
        modal.remove();
        launchButton?.focus();
    }, { once: true });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (pending) return;
        error.hidden = true;
        content.removeAttribute('aria-invalid');
        source.removeAttribute('aria-invalid');
        const value = content.value.trim();
        if (!value || [...value].length > 1000) {
            showError(t('post.note_content_length'), content);
            return;
        }

        const url = source.value.trim() ? parseCommunityNoteSource(source.value) : null;
        if (source.value.trim() && !url) {
            showError(t('post.note_source_invalid'), source);
            return;
        }

        const reasonCodes = [...reasons.querySelectorAll('input:checked')].map((checkbox) => checkbox.value);
        pending = true;
        for (const button of [close, cancel, submit]) button.disabled = true;
        reasonsField.disabled = true;
        content.readOnly = true;
        source.readOnly = true;
        form.setAttribute('aria-busy', 'true');
        try {
            await globalThis.NyaitterClientInstance.notes.create(numericPostId, {
                content: value,
                ...(url ? { sources: [{ url: url.href }] } : {}),
                reasons: reasonCodes,
            });
        } catch (exception) {
            showError(exception?.message || t('post.note_create_failed'));
            return;
        } finally {
            pending = false;
            for (const button of [close, cancel, submit]) button.disabled = false;
            reasonsField.disabled = false;
            content.readOnly = false;
            source.readOnly = false;
            form.removeAttribute('aria-busy');
        }
        modal.close();
        await renderCommunityNoteCard(post, postBody, { immediate: true, force: true });
    });

    document.body.append(modal);
    modal.showModal();
}

const pendingReactionToggles = new Set();

function applyOptimisticPostToggle(button, postId, { activeClass, accountField, buttonClass }) {
    const currentUser = getCurrentUser();
    const targetId = Number(postId);
    const key = `${currentUser.id}:${accountField}:${targetId}`;
    if (button.disabled || !Number.isInteger(targetId) || targetId <= 0 || pendingReactionToggles.has(key)) return null;
    pendingReactionToggles.add(key);
    stopModernActionMotion(button);

    const originalCount = D.getActionCount(actionCountSpan(button));
    const wasActive = button.classList.contains(activeClass);
    const isActive = !wasActive;
    const originalIds = Array.isArray(currentUser[accountField]) ? currentUser[accountField] : [];
    const controlled = new Set();
    function paint(active, count, lock = false) {
        const buttons = new Set([button]);
        for (const card of actionCards(targetId)) {
            const peer = ownedActionButton(card, buttonClass);
            if (peer) buttons.add(peer);
        }
        for (const target of buttons) {
            target.classList.toggle(activeClass, active);
            if (Number.isFinite(count)) D.setActionCountAnimated(actionCountSpan(target), Math.max(0, count));
            if (lock && !target.disabled) {
                target.disabled = true;
                controlled.add(target);
            }
        }
    }
    const optimisticCount = originalCount + (isActive ? 1 : -1);
    paint(isActive, optimisticCount, true);
    currentUser[accountField] = confirmReactionId(originalIds, originalIds, targetId, isActive);

    return {
        isActive,
        restore() {
            paint(wasActive, originalCount);
            const ids = Array.isArray(currentUser[accountField]) ? currentUser[accountField] : [];
            currentUser[accountField] = restoreReactionId(ids, originalIds, targetId);
        },
        applyServerState(serverIsActive, serverCount) {
            const active = Boolean(serverIsActive);
            paint(active, serverCount == null ? NaN : Number(serverCount));
            const ids = Array.isArray(currentUser[accountField]) ? currentUser[accountField] : [];
            currentUser[accountField] = confirmReactionId(ids, originalIds, targetId, active);
        },
        finish() {
            pendingReactionToggles.delete(key);
            for (const target of controlled) target.disabled = false;
        },
    };
}

export async function handleLike(button, postId) {
    const viewerId = getCurrentUser()?.id;
    if (viewerId == null) return void showLoginGuidance();
    const optimistic = applyOptimisticPostToggle(button, postId, {
        activeClass: 'liked',
        accountField: 'like',
        buttonClass: 'like-button',
    });
    if (!optimistic) return;

    // 楽観的にキャッシュのいいね状態とカウントを更新
    updateCachedPost(postId, (p) => {
        p.liked_by_me = optimistic.isActive;
        p.liked = optimistic.isActive;
        const currentCount = Number(p.like_count ?? p.likes) || 0;
        const newCount = Math.max(0, currentCount + (optimistic.isActive ? 1 : -1));
        p.like_count = newCount;
        p.likes = newCount;
    });

    const finishReactionMutation = beginReactionSearchMutation(viewerId);
    try {
        const data = await globalThis.NyaitterClientInstance.posts.like(postId);

        if (getCurrentUser()?.id !== viewerId) return;
        optimistic.applyServerState(data.liked, data.count);
        if (optimistic.isActive && data.liked) playModernActionMotion(button, 'like');
        // サーバー確定値でキャッシュを更新
        updateCachedPost(postId, (p) => {
            p.liked_by_me = Boolean(data.liked);
            p.liked = Boolean(data.liked);
            p.like_count = Number(data.count) || 0;
            p.likes = Number(data.count) || 0;
        });
        // いいね一覧は所属自体が変わるため、ページキャッシュは丸ごと捨てる
        invalidateProfileTabPageCache(viewerId, 'likes');
        void markNotificationsReadForPost(postId);
    } catch (e) {
        if (getCurrentUser()?.id !== viewerId) return;
        optimistic.restore();
        // 失敗時は元に戻す
        updateCachedPost(postId, (p) => {
            p.liked_by_me = !optimistic.isActive;
            p.liked = !optimistic.isActive;
            const currentCount = Number(p.like_count ?? p.likes) || 0;
            const restoredCount = Math.max(0, currentCount + (!optimistic.isActive ? 1 : -1));
            p.like_count = restoredCount;
            p.likes = restoredCount;
        });
        console.error('いいね更新エラー:', e);
        showAppAlert(t('post.like_failed'));
    } finally {
        finishReactionMutation();
        optimistic.finish();
    }
}

export async function handleStar(button, postId) {
    const viewerId = getCurrentUser()?.id;
    if (viewerId == null) return void showLoginGuidance();
    const optimistic = applyOptimisticPostToggle(button, postId, {
        activeClass: 'starred',
        accountField: 'star',
        buttonClass: 'star-button',
    });
    if (!optimistic) return;

    // 楽観的にキャッシュのお気に入り状態とカウントを更新
    updateCachedPost(postId, (p) => {
        p.starred_by_me = optimistic.isActive;
        p.starred = optimistic.isActive;
        const currentCount = Number(p.star_count ?? p.stars) || 0;
        const newCount = Math.max(0, currentCount + (optimistic.isActive ? 1 : -1));
        p.star_count = newCount;
        p.stars = newCount;
    });

    const finishReactionMutation = beginReactionSearchMutation(viewerId);
    try {
        const data = await globalThis.NyaitterClientInstance.posts.star(postId);

        if (getCurrentUser()?.id !== viewerId) return;
        optimistic.applyServerState(data.starred, data.count);
        if (optimistic.isActive && data.starred) playModernActionMotion(button, 'bookmark');
        // サーバー確定値でキャッシュを更新
        updateCachedPost(postId, (p) => {
            p.starred_by_me = Boolean(data.starred);
            p.starred = Boolean(data.starred);
            p.star_count = Number(data.count) || 0;
            p.stars = Number(data.count) || 0;
        });
        // スター一覧は所属自体が変わるため、ページキャッシュは丸ごと捨てる
        invalidateProfileTabPageCache(viewerId, 'stars');
        void markNotificationsReadForPost(postId);
    } catch (e) {
        if (getCurrentUser()?.id !== viewerId) return;
        optimistic.restore();
        // 失敗時は元に戻す
        updateCachedPost(postId, (p) => {
            p.starred_by_me = !optimistic.isActive;
            p.starred = !optimistic.isActive;
            const currentCount = Number(p.star_count ?? p.stars) || 0;
            const restoredCount = Math.max(0, currentCount + (!optimistic.isActive ? 1 : -1));
            p.star_count = restoredCount;
            p.stars = restoredCount;
        });
        console.error('お気に入り更新エラー:', e);
        showAppAlert(t('post.star_failed'));
    } finally {
        finishReactionMutation();
        optimistic.finish();
    }
}

export async function handleFollowToggle(targetUserId, button, isLock = false) {
    const currentUser = getCurrentUser();
    if (!currentUser) return void showLoginGuidance();
    if (button.disabled || button.getAttribute('aria-disabled') === 'true') return;

    const userId = Number(targetUserId);
    const wasFollowing = button.classList.contains('follow-button-following');
    const followerCount = button.closest('#profile-header')?.querySelector('#follower-count strong');
    const originalCount = Number.parseInt(followerCount?.textContent, 10);
    const originalAriaLabel = button.getAttribute('aria-label');
    const label = document.createElement('span');
    label.className = 'follow-sync-label';
    label.append(...button.childNodes);
    const spinner = document.createElement('span');
    spinner.className = 'spinner follow-sync-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    button.append(label, spinner);
    button.setAttribute('aria-label', `${originalAriaLabel || label.textContent} (${t('common.loading')})`);
    button.setAttribute('aria-disabled', 'true');
    button.setAttribute('aria-busy', 'true');

    try {
        const data = await globalThis.NyaitterClientInstance.users.follow(targetUserId);
        if (getCurrentUser() !== currentUser) return;

        const serverFollowing = Boolean(data?.following);
        updateFollowButtonState(button, serverFollowing, isLock);
        if (Array.isArray(data?.updated_follows)) {
            currentUser.follow = data.updated_follows;
        } else {
            const follows = new Set((currentUser.follow || []).map(Number));
            if (serverFollowing) follows.add(userId);
            else follows.delete(userId);
            currentUser.follow = [...follows];
        }
        if (followerCount) {
            if (Number.isFinite(data?.follower_count)) {
                followerCount.textContent = String(data.follower_count);
            } else if (Number.isFinite(originalCount) && serverFollowing !== wasFollowing) {
                followerCount.textContent = String(Math.max(0, originalCount + (serverFollowing ? 1 : -1)));
            }
        }
        invalidateTimelinePageCache();
        invalidateUserProfilePageCaches(targetUserId);
    } catch (e) {
        if (getCurrentUser() !== currentUser) return;
        console.error('フォロー切り替えエラー:', e);
        showAppAlert(t('post.follow_update_failed'));
    } finally {
        if (label.parentNode === button) label.replaceWith(...label.childNodes);
        spinner.remove();
        if (originalAriaLabel == null) button.removeAttribute('aria-label');
        else button.setAttribute('aria-label', originalAriaLabel);
        button.removeAttribute('aria-disabled');
        button.removeAttribute('aria-busy');
    }
}
