import { t } from './i18n.js';
import { closeButton } from '../utils/uiControls.js';
import { showLoadingStatus } from '../utils/loadingIndicator.js';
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
import { updateCachedPost, deleteCachedPost, findCachedPost } from './cacheIndex.js';
import { beginRepost, finishRepost, acceptRepostAction } from './postRepostActions.js';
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
import {
    NOTE_RATING_MAX_REASONS,
    buildNoteRatingPayload,
    getNoteRatingEligibility,
    getNoteRatingVerdict,
    splitNoteReasonTags,
} from './communityNoteRating.js';

const markNotificationsReadForPost = async (...args) =>
    (await import('./notifications.js')).markNotificationsReadForPost(...args);

import {
    closePostMenu,
    finalizePostSizes,
    getActionCount,
    hidePost,
    removePostFromTimeline,
    renderPost,
    setActionCount,
    setActionCountAnimated,
} from './posts.js';
import { removeOfflineTimelinePost } from './offlineTimeline.js';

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
    closePostMenu(button?.closest('.post-menu'));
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
const realtimeMetricButtons = Object.entries(REALTIME_METRIC_BUTTON_CLASSES);

const pendingMetricPatches = new WeakMap();
const metricElementNear = new WeakMap();
let metricObserver = null;

function actionCards(postId) {
    return getDisplayedPostActionElements(postId)
        ?? document.querySelectorAll(`.post[data-action-target-id="${postId}"]`);
}

function ownedActionButton(element, className) {
    return element.querySelector(`:scope > .post-main > .post-actions > .post-action > .${className}`);
}

function actionCountSpan(button) {
    return button?.closest('.post-action')?.querySelector('.post-action-count') ?? null;
}

const metricSpanCache = new WeakMap();
function applyMetricPatchToElement(element, patch, animate = true) {
    let spans = metricSpanCache.get(element);
    if (!spans) {
        spans = {};
        metricSpanCache.set(element, spans);
    }
    for (const [key, className] of realtimeMetricButtons) {
        if (!(key in patch)) continue;
        if (!(key in spans)) {
            spans[key] = actionCountSpan(ownedActionButton(element, className));
        }
        const span = spans[key];
        if (!span) continue;
        if (animate) setActionCountAnimated(span, patch[key]);
        else setActionCount(span, patch[key]);
    }
}

function ensureMetricObserver() {
    if (metricObserver || typeof IntersectionObserver === 'undefined') return metricObserver;
    metricObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (!entry.target.isConnected || !metricElementNear.has(entry.target)) continue;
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

export function releaseRealtimePostMetrics(element) {
    if (!metricElementNear.delete(element)) return;
    metricObserver?.unobserve(element);
    const pending = pendingMetricPatches.get(element);
    if (pending) {
        pendingMetricPatches.delete(element);
        // タブのキャッシュへ戻る場合も、最新の数値をアニメーションなしで残す。
        applyMetricPatchToElement(element, pending, false);
    }
}

export function applyRealtimePostMetrics(event) {
    const postId = Number(event?.post_id);
    if (!Number.isInteger(postId) || postId <= 0) return;
    const patch = {};
    for (const [key] of realtimeMetricButtons) {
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
        const replacement = await renderPost(post, post.author || post.user || context.author, {
            ...context.options,
            mentionsCached: false,
        });
        if (!isCurrent()) return;
        if (!replacement || !element.isConnected || displayedPostWrites.get(element) !== write) continue;
        for (const name of postLayoutClasses) {
            replacement.classList.toggle(name, element.classList.contains(name));
        }
        element.replaceWith(replacement);
        finalizePostSizes(replacement);
    }
}

function mergePostResponse(existing, incoming) {
    return {
        ...existing,
        ...incoming,
        translation_noop_language: incoming.translation_noop_language,
        translation_noop_mask_language: incoming.translation_noop_mask_language,
    };
}

export function applySavedPostEdit(post, isCurrent) {
    const id = Number(post.id);
    if (!Number.isInteger(id) || id <= 0) return;
    return applyPostChange(id, existing => ({
        ...mergePostResponse(existing, post),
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

            await applyPostChange(id, post => mergePostResponse(post, freshPost), () => isCurrent() && !pending.dirty);
        } while (pending.dirty && isCurrent() && cardsForPostRefresh(id).size > 0);
    } finally {
        if (pendingPostRefreshes.get(id) === pending) pendingPostRefreshes.delete(id);
    }
}

export async function deletePost(postId) {
    if (!getCurrentUser()) return showAppAlert(t('common.login_required'));
    if (!(await showAppConfirm(t('post.delete_confirm')))) return;
    showLoading(true);
    const currentUser = getCurrentUser();
    const client = globalThis.NyaitterClientInstance;
    const post = findCachedPost(postId)
        || getDisplayedPostElements(postId)?.[0]?._nyaitterPost
        || document.querySelector(`.post[data-post-id="${Number(postId)}"]`)?._nyaitterPost;
    const ownerId = Number(post?.userid ?? post?.userId ?? post?.author?.id);
    const pending = ownerId===Number(currentUser?.id) && post?.repost_to
        ? beginRepost(post.repost_to,true,"delete") : null;
    try {
        const result = currentUser?.admin
            ? await client.posts.adminDelete(String(postId))
            : await client.posts.delete(postId);
        acceptRepostAction(pending,result);
        if (getCurrentUser()?.id!==currentUser?.id || globalThis.NyaitterClientInstance!==client) return;

        invalidateTimelinePageCache();
        deleteCachedPost(postId);
        removePostFromTimeline(postId);
    } catch (e) {
        if (pending) finishRepost(pending);
        if (getCurrentUser()?.id!==currentUser?.id || globalThis.NyaitterClientInstance!==client) return;
        console.error(e);
        showAppAlert(t('post.delete_failed'));
    } finally {
        showLoading(false);
    }
}

function postCardsForId(postId) {
    const cards = new Set();
    for (const element of getDisplayedPostElements(postId) || []) cards.add(element);
    for (const element of getDisplayedPostActionElements(postId) || []) cards.add(element);
    for (const element of document.querySelectorAll(
        `.post[data-post-id="${postId}"], .post[data-action-target-id="${postId}"], .post-card[data-post-id="${postId}"], .post-card[data-action-target-id="${postId}"]`,
    )) cards.add(element);
    return cards;
}

function leaveHiddenDetailPost() {
    if (document.body.dataset.activeScreen !== 'post-detail-screen') return;
    if (window.history.length === 1 || window.navigation?.canGoBack === false) {
        window.location.replace('#');
    } else {
        window.history.back();
    }
}

export async function handleDislikePost(postId, menu = null) {
    if (!getCurrentUser()) return showAppAlert(t('common.login_required'));
    closePostMenu(menu);
    const targetId = Number(postId);
    try {
        await globalThis.NyaitterClientInstance.posts.dislike(String(postId));
        hidePost(targetId);
        deleteCachedPost(targetId);
        invalidateTimelinePageCache();
        removeOfflineTimelinePost(targetId);
        const cards = postCardsForId(targetId);
        let removedDetailMain = false;
        for (const card of cards) {
            if (card.classList.contains('post-detail-main')) removedDetailMain = true;
            card.remove();
        }
        if (removedDetailMain) leaveHiddenDetailPost();
        showToast(t('post.low_relevance_toast'));
    } catch (e) {
        console.error('Dislike error:', e);
        showToast(t('post.rating_send_failed'));
    }
}

export async function handleFollowMenuToggle(author, menu = null) {
    const currentUser = getCurrentUser();
    if (!currentUser || !author?.id) return showAppAlert(t('common.login_required'));
    closePostMenu(menu);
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
    closePostMenu(menu);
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
    closePostMenu(menu);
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
            ${closeButton()}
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
                    const replacement = await renderPost(renderedPost, renderedPost.author || renderedPost.user || null, {});
                    if (replacement) {
                        element.replaceWith(replacement);
                        finalizePostSizes(replacement);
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

// 理由コードから表示ラベルを引く。マスタ未取得でもコードをそのまま表示できる。
async function getCommunityNoteReasonLabel(code) {
    const key = String(code || '').trim();
    if (!key) return '';
    const { data } = await fetchCommunityNoteReasonTags();
    const tags = Array.isArray(data?.tags) ? data.tags : [];
    const hit = tags.find((tag) => String(tag?.code) === key);
    return String(hit?.label || key);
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
                (typeof postBody.querySelector === 'function' &&
                    postBody.querySelector('.attachments-container')) ||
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
            .querySelectorAll('.community-note-card')
            .forEach((el) => el.remove());

        const card = document.createElement('div');
        card.className = 'community-note-card';
        card.dataset.noteId = String(note.id);

        const header = document.createElement('div');
        header.className = 'community-note-header';

        const title = document.createElement('strong');
        title.className = 'community-note-title';
        const currentUser = getCurrentUser();
        const { canRate, isOwnNote, isPostAuthor } = getNoteRatingEligibility({ currentUser, note, post });
        const noteStatus = String(note.status || '');
        title.textContent = isOwnNote
            ? t('post.note_yours')
            : noteStatus === 'public'
                ? t('post.note_added_by_others')
                : t('post.note_suggested_by_others');

        header.append(title);

        const contentWrap = document.createElement('div');
        contentWrap.className = 'community-note-content';
        const contentText = document.createElement('blockquote');
        contentText.className = 'community-note-text';
        const fullContent = String(note.content || '');
        const CONTENT_LIMIT = 500;
        let textExpanded = false;

        const updateContentText = () => {
            if (textExpanded || fullContent.length <= CONTENT_LIMIT) {
                contentText.textContent = fullContent;
            } else {
                contentText.textContent = fullContent.slice(0, CONTENT_LIMIT) + '…';
            }
        };
        updateContentText();
        contentWrap.appendChild(contentText);

        const readMoreWrap = document.createElement('div');
        readMoreWrap.className = 'community-note-readmore-wrap';
        if (fullContent.length > CONTENT_LIMIT) {
            const readMoreBtn = document.createElement('button');
            readMoreBtn.type = 'button';
            readMoreBtn.className = 'community-note-readmore';
            readMoreBtn.textContent = t('post.read_more');
            readMoreBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                textExpanded = !textExpanded;
                updateContentText();
                readMoreBtn.textContent = textExpanded
                    ? t('common.close')
                    : t('post.read_more');
            });
            readMoreWrap.appendChild(readMoreBtn);
        }

        const reasons = Array.isArray(note.reasons) ? note.reasons : [];
        const tagsWrap = document.createElement('div');
        tagsWrap.className = 'community-note-tags';
        const tagCodes = reasons.map((reason) => String(
            (reason && (reason.code || reason.label || reason.side)) || reason || '',
        ));
        const tagLabels = new Map(tagCodes.map((code) => [code, code]));
        const renderTags = () => {
            tagsWrap.textContent = [...tagLabels.values()].join(' / ');
            tagsWrap.hidden = tagLabels.size === 0;
        };
        renderTags();
        // 定義テーブルの表示ラベルに置き換える（取得できない場合はコードのまま）。
        if (reasons.length > 0) {
            void Promise.all(
                reasons.map(async (reason) => {
                    const code = String(
                        (reason && (reason.code || reason.label || reason.side)) ||
                            reason ||
                            '',
                    );
                    const label = await getCommunityNoteReasonLabel(code);
                    if (label) tagLabels.set(code, label);
                }),
            ).then(renderTags).catch(() => {});
        }

        const ratingWrap = document.createElement('div');
        ratingWrap.className = 'community-note-rating';

        const ratingQuestion = document.createElement('span');
        ratingQuestion.className = 'community-note-rating-question';
        ratingQuestion.textContent = t('post.note_helpful_question');

        const evaluateBtn = document.createElement('button');
        evaluateBtn.type = 'button';
        evaluateBtn.className = 'community-note-evaluate-btn nui-button-secondary';
        evaluateBtn.textContent = t('post.note_rate');
        let ratingPanelVisible = false;

        const ratedLabel = document.createElement('span');
        ratedLabel.className = 'community-note-rated-label';
        ratedLabel.textContent = t('post.note_rated');
        ratedLabel.hidden = true;

        const countLabel = document.createElement('span');
        countLabel.className = 'community-note-rating-count';

        const ratePanel = document.createElement('div');
        ratePanel.className = 'community-note-rate-panel';
        ratePanel.hidden = true;

        const selectedReasonCodes = new Set();
        let reasonTags = [];
        let reasonChipButtons = [];
        let reasonsLoaded = false;
        let reasonsBusy = false;

        const reasonsWrap = document.createElement('div');
        reasonsWrap.className = 'community-note-reasons';

        const ratingHint = document.createElement('span');
        ratingHint.className = 'community-note-rate-hint';
        ratingHint.setAttribute('aria-live', 'polite');
        ratingHint.textContent = t('post.note_rating_tie_hint');
        ratingHint.hidden = true;

        const actions = document.createElement('div');
        actions.className = 'community-note-reason-actions';

        const submitBtn = document.createElement('button');
        submitBtn.type = 'button';
        submitBtn.className = 'community-note-submit nui-button';
        submitBtn.textContent = t('post.note_rate_with_reason');

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'community-note-cancel nui-button-secondary';
        cancelBtn.textContent = t('common.cancel');

        actions.append(submitBtn, cancelBtn);
        ratePanel.append(reasonsWrap, ratingHint, actions);

        const syncSubmit = () => {
            const verdict = getNoteRatingVerdict(selectedReasonCodes, reasonTags);
            submitBtn.disabled = reasonsBusy || verdict.helpful === null;
            ratingHint.hidden = reasonsBusy || verdict.status !== 'tie';
            cancelBtn.disabled = reasonsBusy;
        };

        const syncChipStates = () => {
            reasonChipButtons.forEach((button) => {
                const selected = selectedReasonCodes.has(button.dataset.reasonCode);
                button.classList.toggle('is-selected', selected);
                button.setAttribute('aria-pressed', selected ? 'true' : 'false');
                button.disabled = reasonsBusy;
            });
            syncSubmit();
        };

        const appendReasonGroup = (side, labelKey, tags) => {
            if (tags.length === 0) return;
            const group = document.createElement('div');
            group.className = `community-note-reason-group is-${side}`;
            const labelText = t(labelKey);
            group.setAttribute('role', 'group');
            group.setAttribute('aria-label', labelText);
            const label = document.createElement('span');
            label.className = 'community-note-reason-group-label';
            label.textContent = labelText;
            const chips = document.createElement('div');
            chips.className = 'community-note-reason-chips';
            tags.forEach((tag) => {
                const code = String(tag?.code ?? '').trim();
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'community-note-reason-chip';
                chip.dataset.reasonCode = code;
                chip.dataset.reasonSide = side;
                chip.setAttribute('aria-pressed', 'false');
                if (tag?.description) chip.title = String(tag.description);
                const check = document.createElement('span');
                check.className = 'community-note-reason-chip-check';
                check.setAttribute('aria-hidden', 'true');
                check.textContent = '✓';
                const chipText = document.createElement('span');
                chipText.className = 'community-note-reason-chip-text';
                chipText.textContent = String(tag?.label || code);
                chip.append(check, chipText);
                chip.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (reasonsBusy) return;
                    if (selectedReasonCodes.has(code)) {
                        selectedReasonCodes.delete(code);
                    } else if (selectedReasonCodes.size >= NOTE_RATING_MAX_REASONS) {
                        showToast(t('post.note_reasons_max'));
                        return;
                    } else {
                        selectedReasonCodes.add(code);
                    }
                    syncChipStates();
                });
                chips.appendChild(chip);
                reasonChipButtons.push(chip);
            });
            group.append(label, chips);
            reasonsWrap.appendChild(group);
        };

        const renderReasonChips = (tags) => {
            reasonsWrap.textContent = '';
            reasonChipButtons = [];
            reasonTags = Array.isArray(tags) ? tags : [];
            const { positive, negative } = splitNoteReasonTags(tags);
            if (positive.length === 0 && negative.length === 0) {
                const empty = document.createElement('span');
                empty.className = 'community-note-reason-loading';
                empty.textContent = t('post.note_reasons_failed');
                reasonsWrap.appendChild(empty);
                syncSubmit();
                return;
            }
            appendReasonGroup('positive', 'post.note_reasons_positive', positive);
            appendReasonGroup('negative', 'post.note_reasons_negative', negative);
            syncChipStates();
        };

        const loadReasonChips = async () => {
            const loading = document.createElement('div');
            loading.className = 'community-note-reason-loading';
            loading.setAttribute('role', 'status');
            showLoadingStatus(loading, true, t('post.note_reasons_loading'));
            reasonsWrap.replaceChildren(loading);
            const { data, error } = await fetchCommunityNoteReasonTags();
            if (error || !data) {
                if (ratePanel.hidden) return;
                renderReasonChips([]);
                return;
            }
            reasonsLoaded = true;
            if (ratePanel.hidden) return;
            renderReasonChips(data.tags);
        };

        const syncRating = () => {
            const myRating = note.myRating;
            const rated = myRating === true || myRating === false;
            if (rated) ratingPanelVisible = false;
            const hideRating = isOwnNote || isPostAuthor;
            const panelOpen = ratingPanelVisible && canRate && !rated;
            ratePanel.hidden = !panelOpen;
            ratingQuestion.hidden = rated || hideRating;
            evaluateBtn.hidden = rated || panelOpen || hideRating;
            ratedLabel.hidden = !rated;
            countLabel.textContent =
                note.helpfulCount != null && note.helpfulCount > 0
                    ? t('post.note_helpful_with_count', { count: note.helpfulCount })
                    : '';
            if (rated) {
                selectedReasonCodes.clear();
                reasonChipButtons.forEach((button) => {
                    button.classList.remove('is-selected');
                    button.setAttribute('aria-pressed', 'false');
                });
                syncChipStates();
            }
            if (!canRate && !hideRating) {
                evaluateBtn.disabled = true;
                evaluateBtn.title = t('post.note_login_to_rate');
            }
            ratingWrap.hidden =
                ratingQuestion.hidden &&
                evaluateBtn.hidden &&
                ratePanel.hidden &&
                ratedLabel.hidden &&
                countLabel.textContent === '';
        };
        syncRating();
        syncChipStates();

        evaluateBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!canRate) return;
            ratingPanelVisible = true;
            syncRating();
            if (!reasonsLoaded) void loadReasonChips();
        });

        const handleRate = async (helpful, reasonCodes = []) => {
            try {
                const payload = buildNoteRatingPayload(helpful, reasonCodes);
                let rateData = null;
                try {
                    rateData = await globalThis.NyaitterClientInstance.notes.rate(note.id, payload);
                } catch {
                    return false;
                }
                if (!rateData) return false;
                if (typeof rateData.helpfulCount !== 'undefined') {
                    note.helpfulCount = rateData.helpfulCount;
                }
                if (typeof rateData.totalRatingCount !== 'undefined') {
                    note.totalRatingCount = rateData.totalRatingCount;
                }
                if (typeof rateData.myRating !== 'undefined') {
                    note.myRating = rateData.myRating;
                } else {
                    note.myRating = Boolean(helpful);
                }
                syncRating();
                return true;
            } catch (e) {
                console.error(e);
                return false;
            }
        };

        const setBusy = (busy) => {
            reasonsBusy = busy;
            syncChipStates();
        };

        submitBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (reasonsBusy) return;
            const verdict = getNoteRatingVerdict(selectedReasonCodes, reasonTags);
            if (verdict.helpful === null) return;
            setBusy(true);
            const ok = await handleRate(verdict.helpful, [...selectedReasonCodes]);
            if (!ok) {
                setBusy(false);
                showAppAlert(t('post.note_rate_failed'));
            }
        });

        cancelBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (reasonsBusy) return;
            ratingPanelVisible = false;
            selectedReasonCodes.clear();
            syncChipStates();
            syncRating();
        });

        ratingWrap.append(
            ratingQuestion,
            evaluateBtn,
            ratedLabel,
            countLabel,
            ratePanel,
        );

        const sources = Array.isArray(note.sources) ? note.sources : [];
        const sourceLinks = [];
        for (const source of sources) {
            const rawUrl = String((source && (source.url || source)) || '').trim();
            if (!rawUrl || sourceLinks.some((item) => item.url === rawUrl)) continue;
            let parsed;
            try {
                parsed = new URL(rawUrl);
            } catch (_) {
                continue;
            }
            if (parsed.protocol !== 'https:') continue;
            if (parsed.username || parsed.password) continue;
            sourceLinks.push({ url: parsed.href, title: String(source?.title || '').trim() });
        }
        let sourcesWrap = null;
        if (sourceLinks.length > 0) {
            sourcesWrap = document.createElement('div');
            sourcesWrap.className = 'community-note-sources';
            const sourcesLabel = document.createElement('span');
            sourcesLabel.className = 'community-note-sources-label';
            sourcesLabel.textContent = t('post.note_sources');
            sourcesWrap.appendChild(sourcesLabel);
            sourceLinks.forEach(({ url, title }, index) => {
                if (index > 0) sourcesWrap.appendChild(document.createTextNode(' / '));
                const link = document.createElement('a');
                link.className = 'community-note-source-link';
                link.href = url;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.textContent = title || url;
                link.addEventListener('click', (e) => e.stopPropagation());
                sourcesWrap.appendChild(link);
            });
        }

        card.append(
            header,
            contentWrap,
            readMoreWrap,
            tagsWrap,
            ...(sourcesWrap ? [sourcesWrap] : []),
            ratingWrap,
        );

        if (container.firstChild) {
            container.insertBefore(card, container.firstChild);
        } else {
            container.appendChild(card);
        }
    } catch (e) {
        console.error('renderCommunityNoteCard error:', e);
    }
}

export async function openCommunityNoteModal(postId, post, postBody) {
    const numericPostId = Number(postId);
    if (!Number.isFinite(numericPostId)) return;

    let existingModal = document.getElementById('community-note-create-modal');
    if (existingModal) existingModal.remove();

    const modal = document.createElement('div');
    modal.id = 'community-note-create-modal';
    modal.className = 'modal-overlay nui-modal-backdrop community-note-create-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');

    modal.innerHTML = `
        <div class="community-note-modal-content nui-modal" style="width: min(448px, calc(100% - 2rem)); padding: 1.5rem;">
            ${closeButton({ id: 'community-note-modal-close' })}
            <div class="community-note-modal-title nui-modal-title">${t('post.note_create_title')}</div>

            <div class="community-note-modal-field">
                <label class="community-note-modal-label" for="community-note-content">${t('post.note_content_label')}</label>
                <textarea id="community-note-content" class="community-note-modal-textarea nui-input" rows="6" maxlength="1000" placeholder="${t('post.note_content_placeholder')}"></textarea>
                <div class="community-note-modal-count" id="community-note-content-count">0 / 1000</div>
            </div>

            <div class="community-note-modal-field" id="community-note-reasons-field">
                <label class="community-note-modal-label">${t('post.note_reason_label')}</label>
                <div class="community-note-modal-reasons" id="community-note-reasons-list">
                    <div class="community-note-modal-reasons-loading" role="status"></div>
                </div>
            </div>

            <div class="community-note-modal-actions">
                <button type="button" class="community-note-modal-cancel nui-button-secondary" id="community-note-cancel">${t('common.cancel')}</button>
                <button type="button" class="community-note-modal-submit nui-button" id="community-note-submit">${t('common.send')}</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const contentTextarea = modal.querySelector('#community-note-content');
    const contentCount = modal.querySelector('#community-note-content-count');
    const reasonsList = modal.querySelector('#community-note-reasons-list');
    showLoadingStatus(reasonsList.firstElementChild, true, t('post.note_reasons_loading'));
    const reasonsField = modal.querySelector('#community-note-reasons-field');
    const closeBtn = modal.querySelector('#community-note-modal-close');
    const cancelBtn = modal.querySelector('#community-note-cancel');
    const submitBtn = modal.querySelector('#community-note-submit');

    let createReasonTags = [];

    const syncContentCount = () => {
        const len = [...String(contentTextarea.value || '')].length;
        contentCount.textContent = `${len} / 1000`;
    };
    contentTextarea.addEventListener('input', syncContentCount);
    syncContentCount();

    const renderCreateReasons = async () => {
        const { data, error } = await fetchCommunityNoteReasonTags();
        if (!modal.isConnected) return;
        const tags =
            !error && Array.isArray(data?.tags)
                ? data.tags
                      .filter((tag) => String(tag?.side) === 'create')
                      .slice()
                      .sort(
                          (a, b) =>
                              (Number(a?.sortOrder) || 0) -
                              (Number(b?.sortOrder) || 0),
                      )
                : [];
        if (tags.length === 0) {
            // 取得できない場合は理由欄自体を出さず、理由なしで送信できる。
            reasonsField.style.display = 'none';
            return;
        }
        createReasonTags = tags;
        reasonsList.innerHTML = '';
        tags.forEach((tag) => {
            const code = String(tag?.code || '').trim();
            if (!code) return;
            const label = document.createElement('label');
            label.className = 'community-note-modal-reason';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.value = code;
            checkbox.dataset.reasonCode = code;
            label.appendChild(checkbox);
            const span = document.createElement('span');
            span.textContent = String(tag?.label || code);
            if (tag?.description) label.title = String(tag.description);
            label.appendChild(span);
            reasonsList.appendChild(label);
        });
        if (reasonsList.childElementCount === 0) {
            reasonsField.style.display = 'none';
        }
    };
    renderCreateReasons();

    const closeModal = () => modal.remove();
    closeBtn.addEventListener('click', closeModal);
    cancelBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    submitBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const content = String(contentTextarea.value || '').trim();
        const contentLen = [...content].length;
        if (contentLen < 1 || contentLen > 1000) {
            showAppAlert(t('post.note_content_length'));
            return;
        }

        const selectedReasons = [];
        reasonsList.querySelectorAll('input[type="checkbox"]:checked').forEach((cb) => {
            const code = String(cb.dataset.reasonCode || '');
            const tag = createReasonTags.find(
                (item) => String(item?.code || '') === code,
            );
            if (!tag || !code) return;
            selectedReasons.push(code);
        });

        submitBtn.disabled = true;
        showLoading(true);
        try {
            try {
                await globalThis.NyaitterClientInstance.notes.create(numericPostId, {
                    content,
                    reasons: selectedReasons
                        .slice(0, 3)
                        .map((item) => String((item && (item.code || item.label)) || item || '').trim())
                        .filter(Boolean),
                });
            } catch (error) {
                showAppAlert(error.message || t('post.note_create_failed'));
                return;
            }
            closeModal();
            await renderCommunityNoteCard(post, postBody, { immediate: true, force: true });
        } catch (err) {
            console.error('create community note error:', err);
            showAppAlert(err?.message || t('post.note_create_failed'));
        } finally {
            submitBtn.disabled = false;
            showLoading(false);
        }
    });
}

const pendingReactionToggles = new Set();

function applyOptimisticPostToggle(button, postId, { activeClass, accountField, buttonClass }) {
    const currentUser = getCurrentUser();
    const targetId = Number(postId);
    const key = `${currentUser.id}:${accountField}:${targetId}`;
    if (button.disabled || !Number.isInteger(targetId) || targetId <= 0 || pendingReactionToggles.has(key)) return null;
    pendingReactionToggles.add(key);
    stopModernActionMotion(button);

    const originalCount = getActionCount(actionCountSpan(button));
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
            if (Number.isFinite(count)) setActionCountAnimated(actionCountSpan(target), Math.max(0, count));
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
