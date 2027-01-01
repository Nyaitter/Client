import { randomUUID } from '../utils/requestId.js';
import { serializePostUrlAttachments } from '../utils/urlAttachment.js';
import { isTimelineReadOnly } from './offlineTimeline.js';
import { withRequestTimeout } from '../utils/requestTimeout.js';
import { t } from './i18n.js';
import { getComposerFiles, setComposerFiles } from './composerFiles.js';
import {
    getCurrentUser,
    getReplyingTo,
    getQuotingPost,
} from '../state.js';
import {
    invalidateTimelinePageCache,
    getPostDetailCacheKey,
} from './cache.js';
import { updatePostDetailReplyCache } from './auxiliaryCaches.js';
import { invalidateProfileTabPageCache } from './profilePageCache.js';
import { updateCachedPost } from './cacheIndex.js';
import { showAppAlert, showToast } from '../utils/helpers.js';
import { beginRepost, finishRepost, isCurrentRepost, acceptRepostAction } from './postRepostActions.js';
import { capturePostCreateIdentity, observePostCreateResult } from './postCreateResults.js';

import {
    closeAttachSettings,
    saveAutomaticDraftBeforeSubmit,
    clearSubmittedAutomaticDraft,
    closeComposerDrafts,
    closePostMaskMenu,
    ensureFileAttachKey,
    getMaskReason,
    getPostingAccountId,
    getPostingGroup,
    getPostingReplyControl,
    isFileKeyInPostDrafts,
    revokeFilePreviewUrl,
    setPostMaskActive,
    setPostingGroup,
    setPostingReplyControl,
    updatePostLimitIndicator,
    updatePostScheduleButton,
} from './composer.js';
import {
    closePostModal,
    deleteFilesViaEdgeFunction,
    markNotificationsReadForPost,
} from './posts.js';
import { getMarkdownEditorValue, setMarkdownEditorValue } from './markdownEditorShim.js';

const POST_CREATE_TIMEOUT_MS = 30000;
const sendingForms = new WeakSet();

function isCreateOutcomeUnknown(error) {
    const status = Number(error?.status);
    // SDK はサーバーが返したエラーにだけ HTTP ステータスを付ける。
    return !(status >= 400 && status < 500 && status !== 408);
}

function reportPostUiError(error) {
    console.warn('受付後のポスト表示を更新できませんでした:', error);
}

export async function handlePostSubmit(container, onPostSuccess = null, onPostConfirmed = null) {
    const form = container.querySelector('.post-form');
    if (!form?.isConnected || form.closest('[inert]') || sendingForms.has(form)) return;
    if (isTimelineReadOnly(container)) return;
    const viewerId = getCurrentUser()?.id;
    if (!viewerId) return showAppAlert(t('common.login_required'));
    const postCreateIdentity = capturePostCreateIdentity();
    const postingAccountId = getPostingAccountId(container);
    if (!postingAccountId) return showAppAlert(t('post.posting_account_unknown'));
    const content = getMarkdownEditorValue(form.querySelector('#post-content')).trim();
    const files = [...getComposerFiles(container)];
    const polls = (container._attachedPolls || []).map((poll) => ({ ...poll }));
    const replyTargetId = getReplyingTo()?.id || null;
    const quoteTargetId = getQuotingPost()?.id || null;
    if (!content && !files.length && !polls.length && !quoteTargetId) {
        return showAppAlert(t('post.content_required'));
    }

    const maskActive = container.querySelector('.post-mask-button')?.classList.contains('active') || false;
    const lockActive = container.querySelector('.post-lock-button')?.classList.contains('active') || false;
    const announcementActive = container.querySelector('.post-announcement-button')?.classList.contains('active') || false;
    const postingGroup = getPostingGroup(container);
    const scheduledGroupId = postingGroup?.id || null;
    const groupAnnouncementActive = Boolean(postingGroup && announcementActive);

    const createParams = {
        content: serializePostUrlAttachments(content),
        replyToId: replyTargetId,
        quoteId: quoteTargetId,
        mask: maskActive,
        maskReason: maskActive ? getMaskReason(container).trim() : '',
        lock: lockActive,
        announcement: Boolean(!postingGroup && announcementActive),
        groupId: scheduledGroupId,
        scheduledAt: container._scheduledAt || null,
        groupAnnouncement: groupAnnouncementActive,
        replyControl: getPostingReplyControl(container),
        postAsUserId: postingAccountId,
    };
    const sameViewer = () => {
        const identity = capturePostCreateIdentity();
        return identity.owner === postCreateIdentity.owner && identity.client === postCreateIdentity.client
            && identity.epoch === postCreateIdentity.epoch;
    };
    const sameComposer = () => form.isConnected && container.contains(form)
        && !container.closest('[inert]') && sameViewer();
    const submissionDraft = saveAutomaticDraftBeforeSubmit(container);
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
    const attachmentsData = [];
    const uploadedFileKeys = [];
    let createAttempted = false;
    let accepted = false;
    let repostRecord = null;

    try {
        closeAttachSettings();
        closeComposerDrafts(container);
        for (const file of files) {
            const key = await ensureFileAttachKey(file, postingAccountId);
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
            createParams.clientNonce = randomUUID();
            form._submitNonce = createParams.clientNonce;
            form._submitSignature = submitSignature;
        }
        if (quoteTargetId && !createParams.scheduledAt && Number(postingAccountId)===Number(viewerId)
            && Number(getCurrentUser()?.id)===Number(viewerId)) {
            repostRecord=beginRepost(quoteTargetId,true,"quote");
        }
        if (!sameViewer()) return;
        createAttempted = true;
        const newPost = await withRequestTimeout(POST_CREATE_TIMEOUT_MS, (signal) =>
            postCreateIdentity.client.posts.create(createParams, { signal }),
        );
        accepted = true;
        form._composerAccepted = true;
        acceptRepostAction(repostRecord,newPost);

        const wasScheduled = Boolean(createParams.scheduledAt);
        observePostCreateResult(newPost, {
            identity: postCreateIdentity, scheduled: wasScheduled,
            onConfirmed: async (event) => {
                if (typeof onPostConfirmed === 'function') {
                    // A route-specific update cannot delay global success feedback
                    // or definitive draft cleanup.
                    void Promise.resolve().then(() => {
                        if (sameViewer()) return onPostConfirmed({
                            replyTargetId, postingAccountId, postId: Number(event.post_id),
                            scheduled: wasScheduled || event.scheduled === true,
                        });
                    }).catch(reportPostUiError);
                }
                await submissionDraft?.promise;
                clearSubmittedAutomaticDraft(container,submissionDraft);
            },
        });
        if (!wasScheduled && sameViewer()) {
            if (replyTargetId) void markNotificationsReadForPost(replyTargetId).catch(reportPostUiError);
            if (quoteTargetId) void markNotificationsReadForPost(quoteTargetId).catch(reportPostUiError);
        }
        if (replyTargetId && !wasScheduled && sameViewer()) {
            // Invalidate even if this detail was left before HTTP acceptance.
            // Legacy servers with no exact receipt still refetch on Back/Forward.
            updatePostDetailReplyCache(getPostDetailCacheKey(replyTargetId));
            updateCachedPost(replyTargetId, (p) => {
                const currentCount = Number(p.reply_count ?? p.replyCount) || 0;
                p.reply_count = currentCount + 1;
                p.replyCount = currentCount + 1;
            });
        }
        if (sameViewer()) {
            invalidateTimelinePageCache();
            invalidateProfileTabPageCache(postingAccountId, 'posts');
            if (scheduledGroupId) {
                invalidateProfileTabPageCache(postingAccountId, `group:${scheduledGroupId}`);
            }
        }
        for (const file of files) revokeFilePreviewUrl(file);
        const current = sameComposer();
        if (current) {
            setComposerFiles(container, []);
            container._attachedPolls = [];
            container._scheduledAt = null;
            setMarkdownEditorValue(form.querySelector('#post-content'), '');
            form._submitNonce = null;
            form._submitSignature = null;
            updatePostScheduleButton(container);
            if (getPostingGroup(container) === postingGroup) setPostingGroup(container, null);
            setPostingReplyControl(container, 'everyone');
            setPostMaskActive(container, false);
            container._maskReason = '';
            closePostMaskMenu(container);
            const previewContainer = form.querySelector('.file-preview-container');
            if (previewContainer) previewContainer.replaceChildren();
            const fileInput = form.querySelector('#file-input');
            if (fileInput) fileInput.value = '';

            if (container.closest('.modal-overlay')) closePostModal();
        }

        if (current && location.href === submitHref) {
            if (typeof onPostSuccess === 'function') {
                await onPostSuccess({ replyTargetId, newPost, scheduled: wasScheduled });
            } else if (replyTargetId) {
                window.location.hash = `#post/${replyTargetId}`;
            }
        }
    } catch (e) {
        if (accepted) {
            reportPostUiError(e);
            return;
        }
        if (repostRecord) finishRepost(repostRecord);
        console.error('ポスト送信に失敗しました:', e);
        const timedOut = e?.name === 'AbortError' || e?.name === 'TimeoutError';
        // 受付を確認できないときは、同じ nonce で再送できるように添付を残す。
        const unconfirmed = createAttempted && isCreateOutcomeUnknown(e);
        if (uploadedFileKeys.length > 0 && !unconfirmed) {
            const keysToDelete = uploadedFileKeys.filter((key) => !isFileKeyInPostDrafts(key, postingAccountId));
            if (keysToDelete.length > 0) {
                await deleteFilesViaEdgeFunction(keysToDelete, {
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
            updatePostLimitIndicator(container);
        }
    }
}

export async function handleSimpleRepost(postId, onComplete = null) {
    const record = beginRepost(postId);
    if (!record) return;
    postId=record.postId;
    let accepted = false;
    try {
        const result = await withRequestTimeout(POST_CREATE_TIMEOUT_MS, (signal) =>
            record.client.posts.create({
                content: null,
                replyToId: null,
                quoteId: postId,
                attachments: [],
                mask: false,
            }, { signal }),
        );
        accepted = true;
        acceptRepostAction(record,result);
        if (!isCurrentRepost(record)) return;
        invalidateTimelinePageCache();
        void markNotificationsReadForPost(postId).catch(reportPostUiError);
        if (typeof onComplete === 'function') {
            await onComplete();
        }
    } catch (e) {
        if (!accepted) finishRepost(record);
        if (!isCurrentRepost(record)) return;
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
    }
}
