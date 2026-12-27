import { readComposerPostOptions, setComposerPostOptions } from './composerPostOptions.js';
import { isTimelineReadOnly } from './offlineTimeline.js';
import { DOM } from '../dom.js';
import { withRequestTimeout } from '../utils/requestTimeout.js';
import { t } from './i18n.js';
import { getComposerFiles, setComposerFiles } from './composerFiles.js';
import {
    getCurrentUser,
    getCurrentTimelineTab,
    getAllUsersCache,
    getReplyingTo,
    getQuotingPost,
} from '../state.js';
import {
    getDisplayedPostElements,
    invalidateTimelinePageCache,
} from './cache.js';
import { invalidateProfileTabPageCache } from './profilePageCache.js';
import { findCachedPost, updateCachedPost } from './cacheIndex.js';
import { showAppAlert, showLoading, showToast } from '../utils/helpers.js';

let D = {};

export function registerComposerSubmitDeps(nextDeps) {
    D = nextDeps;
}

const POST_CREATE_TIMEOUT_MS = 30000;
const sendingForms = new WeakSet();

function isMainAllTimelineShown() {
    return (
        document.body.dataset.activeScreen === 'main-screen' &&
        getCurrentTimelineTab() === 'all' &&
        Boolean(DOM.timeline?.isConnected)
    );
}

// 投稿はキューで非同期に作成されるため、実体化した自分のポストを
// 「すべて」タブの先頭へ差し込み、トーストのクリック先にも設定する。
async function insertOwnPostAtTimelineTop(content, postingAccountId, toastEntry = null) {
    if (!content) return;
    // 「すべて」タブを表示していないときはポーリングしない。
    if (!isMainAllTimelineShown()) return;
    const timelineEl = DOM.timeline;
    if (!timelineEl) return;
    for (let attempt = 0; attempt < 6; attempt++) {
        if (attempt > 0) {
            await new Promise((resolve) => setTimeout(resolve, 800));
        }
        let pageData = null;
        try {
            pageData = await globalThis.NyaitterClientInstance.posts.getPage({
                limit: 10,
                offset: 0,
                mode: 'timeline',
                tab: 'all',
            });
        } catch (_) {
            continue;
        }
        const renderedIds = timelineEl._renderedPostIds;
        const mine = (Array.isArray(pageData?.posts) ? pageData.posts : []).find((post) => {
            if (!post || String(post.content ?? '') !== content) return false;
            if (post.reply_to ?? post.reply_id ?? post.replyTo) return false;
            const authorId = Number(post.author?.id ?? post.user_id ?? post.userid);
            if (authorId !== Number(postingAccountId)) return false;
            const id = Number(post.id);
            return !Number.isInteger(id) || !renderedIds?.has(id);
        });
        if (!mine) continue;
        toastEntry?.setOnClick(() => {
            window.location.hash = `#post/${mine.id}`;
        });
        if (!isMainAllTimelineShown()) return;
        const postEl = await D.renderPost(mine, mine.author, {
            userCache: getAllUsersCache(),
            clampHeight: true,
        });
        if (!postEl || !isMainAllTimelineShown()) return;
        const postId = Number(mine.id);
        if (Number.isInteger(postId)) {
            if (renderedIds?.has(postId)) return;
            renderedIds?.add(postId);
        }
        const trigger = timelineEl.querySelector('.load-more-trigger');
        if (!timelineEl.querySelector('.post') && trigger) {
            trigger.textContent = '';
        }
        const anchor = [...timelineEl.children].find((el) => el !== trigger) || trigger;
        if (anchor) timelineEl.insertBefore(postEl, anchor);
        else timelineEl.appendChild(postEl);
        D.finalizePostSizes(postEl);
        return;
    }
}

function createPostNonce() {
    if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
}

function isCreateOutcomeUnknown(error) {
    const status = Number(error?.status);
    // SDK はサーバーが返したエラーにだけ HTTP ステータスを付ける。
    return !(status >= 400 && status < 500 && status !== 408);
}

function reportPostUiError(error) {
    console.warn('受付後のポスト表示を更新できませんでした:', error);
}

export async function handlePostSubmit(container, onPostSuccess = null) {
    const form = container.querySelector('.post-form');
    if (!form?.isConnected || form.closest('[inert]') || sendingForms.has(form)) return;
    if (isTimelineReadOnly(container)) return;
    const viewerId = getCurrentUser()?.id;
    if (!viewerId) return showAppAlert(t('common.login_required'));
    const postingAccountId = D.getPostingAccountId(container);
    if (!postingAccountId) return showAppAlert(t('post.posting_account_unknown'));
    const content = D.getMarkdownEditorValue(form.querySelector('#post-content')).trim();
    const files = [...getComposerFiles(container)];
    const polls = (container._attachedPolls || []).map((poll) => ({ ...poll }));
    const isHomeComposer = container === DOM.postFormContainer;
    const replyTargetId = isHomeComposer ? null : getReplyingTo()?.id || null;
    const quoteTargetId = isHomeComposer ? null : getQuotingPost()?.id || null;
    if (!content && !files.length && !polls.length && !quoteTargetId) {
        return showAppAlert(t('post.content_required'));
    }

    const maskActive = container.querySelector('.post-mask-button')?.classList.contains('active') || false;
    const lockActive = container.querySelector('.post-lock-button')?.classList.contains('active') || false;
    const announcementActive = container.querySelector('.post-announcement-button')?.classList.contains('active') || false;
    const postingGroup = D.getPostingGroup(container);
    const scheduledGroupId = postingGroup?.id || null;
    const groupAnnouncementActive = Boolean(postingGroup && announcementActive);

    const { visibility, isArticle, articleTitle } = readComposerPostOptions(container);
    if (isArticle && !content) return showAppAlert(t('post.content_required'));
    const createParams = {
        ...(visibility !== 'public' ? { visibility } : {}),
        ...(isArticle ? { isArticle, articleTitle: articleTitle.trim() || null } : {}),
        content,
        replyToId: replyTargetId,
        quoteId: quoteTargetId,
        mask: maskActive,
        maskReason: maskActive ? D.getMaskReason(container).trim() : '',
        lock: lockActive,
        announcement: Boolean(!postingGroup && announcementActive),
        groupId: scheduledGroupId,
        scheduledAt: container._scheduledAt || null,
        groupAnnouncement: groupAnnouncementActive,
        replyControl: D.getPostingReplyControl(container),
        postAsUserId: postingAccountId,
    };
    const sameComposer = () => form.isConnected && container.contains(form)
        && !container.closest('[inert]') && getCurrentUser()?.id === viewerId;
    const submitHref = location.href;
    const button = form.querySelector('#post-submit-button');
    const wasDisabled = button?.disabled || false;
    const announcement = document.createElement('span');
    announcement.className = 'post-submit-status';
    announcement.setAttribute('role', 'status');
    form.after(announcement);
    // 元の送信欄だけ操作を止め、スクロールや画面移動は妨げない。
    sendingForms.add(form);
    form.setAttribute('aria-busy', 'true');
    form.inert = true;
    if (button) {
        button.disabled = true;
        button.textContent = t('post.sending');
    }
    announcement.textContent = t('post.sending');
    const draftVersion = (container._composerDraftSnapshotVersion || 0) + 1;
    container._composerDraftSnapshotVersion = draftVersion;
    clearTimeout(container._composerDraftTimer);
    let storedDraft;
    try {
        storedDraft = D.readComposerDraftStorage(container, postingAccountId);
    } catch (_) {
        // ストレージが使えない場合も送信は続ける。
    }

    const attachmentsData = [];
    const uploadedFileKeys = [];
    let createAttempted = false;
    let accepted = false;

    try {
        D.closeAttachSettings();
        D.closeComposerDrafts(container);
        for (const file of files) {
            const key = await D.ensureFileAttachKey(file, postingAccountId);
            uploadedFileKeys.push(key);
            const fileType = file.type.startsWith('image/')
                ? 'image'
                : file.type.startsWith('video/')
                  ? 'video'
                  : file.type.startsWith('audio/')
                    ? 'audio'
                    : 'file';
            attachmentsData.push({
                type: fileType,
                id: file._attachId,
                key,
                name: file.name,
                ...(fileType === 'image' && Number.isInteger(file._attachWidth) && file._attachWidth > 0
                    && Number.isInteger(file._attachHeight) && file._attachHeight > 0
                    ? { width: file._attachWidth, height: file._attachHeight }
                    : {}),
                ...(fileType === 'image' && file._attachAlt ? { alt: file._attachAlt } : {}),
                ...(file._nyaitterMask ? { mask: true } : {}),
            });
        }

        for (const poll of polls) attachmentsData.push({ type: 'poll', ...poll });
        createParams.attachments = attachmentsData;

        // 同じ内容の再送では同じ nonce を使い、受理状態が不明なまま再送しても二重投稿にしない。
        const submitSignature = JSON.stringify(createParams);
        if (form._submitNonce && form._submitSignature === submitSignature) {
            createParams.clientNonce = form._submitNonce;
        } else {
            createParams.clientNonce = createPostNonce();
            form._submitNonce = createParams.clientNonce;
            form._submitSignature = submitSignature;
        }
        createAttempted = true;
        const newPost = await withRequestTimeout(POST_CREATE_TIMEOUT_MS, (signal) =>
            globalThis.NyaitterClientInstance.posts.create(createParams, { signal }),
        );
        accepted = true;

        const wasScheduled = Boolean(createParams.scheduledAt);
        const toastEntry = showToast(t(wasScheduled ? 'post.scheduled_posted' : 'post.posted'));
        if (!wasScheduled) {
            if (replyTargetId) void D.markNotificationsReadForPost(replyTargetId).catch(reportPostUiError);
            if (quoteTargetId) void D.markNotificationsReadForPost(quoteTargetId).catch(reportPostUiError);
        }
        if (replyTargetId && !wasScheduled) {
            updateCachedPost(replyTargetId, (p) => {
                const currentCount = Number(p.reply_count ?? p.replyCount) || 0;
                p.reply_count = currentCount + 1;
                p.replyCount = currentCount + 1;
            });
        }
        invalidateTimelinePageCache();
        invalidateProfileTabPageCache(postingAccountId, 'posts');
        if (scheduledGroupId) {
            invalidateProfileTabPageCache(postingAccountId, `group:${scheduledGroupId}`);
        }
        for (const file of files) D.revokeFilePreviewUrl(file);
        const current = sameComposer();
        if (current) {
            try {
                if (storedDraft !== undefined) D.clearComposerDraft(container, storedDraft);
            } catch (error) {
                console.warn('投稿済みの下書きを消せませんでした:', error);
            }
            setComposerFiles(container, []);
            container._attachedPolls = [];
            container._scheduledAt = null;
            setComposerPostOptions(container);
            D.setMarkdownEditorValue(form.querySelector('#post-content'), '');
            form._submitNonce = null;
            form._submitSignature = null;
            D.updatePostScheduleButton(container);
            if (D.getPostingGroup(container) === postingGroup) D.setPostingGroup(container, null);
            D.setPostingReplyControl(container, 'everyone');
            D.setPostMaskActive(container, false);
            container._maskReason = '';
            D.closePostMaskMenu(container);
            const previewContainer = form.querySelector('.file-preview-container');
            if (previewContainer) previewContainer.replaceChildren();
            const fileInput = form.querySelector('#file-input');
            if (fileInput) fileInput.value = '';

            if (container.closest('.modal-overlay')) D.closePostModal();
        }

        if (getCurrentUser()?.id === viewerId && !replyTargetId && !wasScheduled
            && !scheduledGroupId && isMainAllTimelineShown()) {
            void insertOwnPostAtTimelineTop(content, postingAccountId, toastEntry).catch(reportPostUiError);
        }

        if (current && location.href === submitHref) {
            if (typeof onPostSuccess === 'function') {
                await onPostSuccess({ replyTargetId, newPost });
            } else if (replyTargetId) {
                window.location.hash = `#post/${replyTargetId}`;
            }
        }
    } catch (e) {
        if (accepted) {
            reportPostUiError(e);
            return;
        }
        console.error('ポスト送信に失敗しました:', e);
        const timedOut = e?.name === 'AbortError' || e?.name === 'TimeoutError';
        // 受付を確認できないときは、同じ nonce で再送できるように添付を残す。
        const unconfirmed = createAttempted && isCreateOutcomeUnknown(e);
        if (uploadedFileKeys.length > 0 && !unconfirmed) {
            const keysToDelete = uploadedFileKeys.filter((key) => !D.isFileKeyInPostDrafts(key, postingAccountId));
            if (keysToDelete.length > 0) {
                await D.deleteFilesViaEdgeFunction(keysToDelete, {
                    asUserId: postingAccountId,
                });
            }
            for (const file of files) {
                if (file._attachKey && keysToDelete.includes(file._attachKey)) {
                    file._attachKey = null;
                    file._attachUserId = null;
                }
            }
        }
        if (unconfirmed) {
            showAppAlert(t('post.post_unconfirmed'));
        } else if (timedOut) {
            showAppAlert(t('post.post_timeout'));
        } else {
            showAppAlert(t('post.post_failed', { message: e?.message || t('post.unknown_error') }));
        }
    } finally {
        sendingForms.delete(form);
        form.removeAttribute('aria-busy');
        form.inert = false;
        announcement.remove();
        if (button) {
            button.disabled = wasDisabled;
            button.textContent = t('composer.submit');
        }
        if (sameComposer()) {
            D.updatePostLimitIndicator(container);
            if (!accepted && container._composerDraftSnapshotVersion === draftVersion) {
                D.scheduleComposerDraftSave(container);
            }
        }
    }
}

export async function handleSimpleRepost(postId, onComplete = null) {
    if (!getCurrentUser()) return showAppAlert(t('common.login_required'));
    const cachedBefore = findCachedPost(postId);
    const beforeRepostCount = Number(cachedBefore?.repost_count ?? cachedBefore?.reposts);
    showLoading(true);
    let accepted = false;
    try {
        await withRequestTimeout(POST_CREATE_TIMEOUT_MS, (signal) =>
            globalThis.NyaitterClientInstance.posts.create({
                content: null,
                replyToId: null,
                quoteId: postId,
                attachments: [],
                mask: false,
            }, { signal }),
        );
        accepted = true;

        updateCachedPost(postId, (p) => {
            const current = Number(p.repost_count ?? p.reposts) || 0;
            const next = Number.isFinite(beforeRepostCount)
                ? Math.max(current, beforeRepostCount + 1)
                : current + 1;
            p.repost_count = next;
            p.reposts = next;
        });
        const updatedRepostCount = Number(findCachedPost(postId)?.repost_count);
        if (Number.isFinite(updatedRepostCount)) {
            const displayed = getDisplayedPostElements(postId)
                ?? document.querySelectorAll(`.post[data-post-id="${Number(postId)}"]`);
            for (const element of displayed) {
                if (element._nyaitterPost && Number(element._nyaitterPost.id) === Number(postId)) {
                    element._nyaitterPost.repost_count = updatedRepostCount;
                    element._nyaitterPost.reposts = updatedRepostCount;
                }
                const span = element.querySelector('.repost-button')?.closest('.post-action')?.querySelector('.post-action-count');
                if (span) D.setActionCountAnimated(span, updatedRepostCount);
            }
        }
        invalidateTimelinePageCache();
        void D.markNotificationsReadForPost(postId).catch(reportPostUiError);
        if (typeof onComplete === 'function') {
            await onComplete();
        }
    } catch (e) {
        if (accepted) {
            reportPostUiError(e);
            return;
        }
        console.error(e);
        if (isCreateOutcomeUnknown(e)) {
            showAppAlert(t('post.post_unconfirmed'));
        } else {
            const friendlyMessage = String(e?.message || t('post.unknown_error')).replace(/^Error: /, '');
            showAppAlert(t('post.repost_failed', { message: friendlyMessage }));
        }
    } finally {
        showLoading(false);
    }
}
