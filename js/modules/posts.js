import { DOM, openImageModal } from '../dom.js';
import { t, getLanguage } from './i18n.js';
import { autoTranslateEnabled, languageDisplayName, sameLanguage, translateText, whenVisible } from './translate.js';
import { registerRankAvatar } from './rankAvatarIntegration.js';
import { ICONS, decorateMenuButtons } from '../icons.js';
import {
    getCurrentUser,
    getCurrentTimelineTab,
    getAllUsersCache,
    getSelectedFiles,
    setSelectedFiles,
    getReplyingTo,
    setReplyingTo,
    getQuotingPost,
    setQuotingPost,
    getPublicProfileCache,
} from '../state.js';
import {
    cacheUser,
    getCachedUser,
    getCachedUserByHandleId,
    cacheUsers,
    isPinnedPost,
    invalidateTimelinePageCache,
    invalidateProfileTabPageCache,
    invalidateUserProfilePageCaches,
    normalizePostId,
    updateCachedPost,
    deleteCachedPost,
} from './cache.js';
import { getEmoji, emoji_picker_create } from './format.js';
import { renderNyarkDown, attachNyarkDownAnimation, observeNyarkDownVisibility } from './nyarkdown.js';
import { findAttachReferences, resolveStandaloneTagName, createAttachElementRegex, countEffectiveCharacters } from './nyarkdown.js';
import { router } from '../router.js';
import { trackModalOpen, trackModalClose } from './modalHistory.js';
// The report modal lives in the admin screen bundle, which is loaded on
// navigation; import it on first use so the timeline does not pay for it.
const openReportModal = async (...args) => (await import('../screens/adminScreen.js')).openReportModal(...args);
const openModerationModal = async (...args) => (await import('../screens/adminScreen.js')).openModerationModal(...args);
// The markdown editor is only needed once a composer is used, so it is
// imported on first use instead of during initial page load. Reads and
// writes on a not-yet-converted textarea below mirror the editor module's
// own textarea handling, so drafts and the character counter keep working
// before the module arrives.
let markdownEditorModule = null;
let markdownEditorPromise = null;
function loadMarkdownEditor() {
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

const MARKDOWN_ATTACH_DND_TYPE = 'application/x-nyaitter-attach';

function normalizeMarkdownEditorValue(value) {
    return String(value ?? '').replace(/\r\n?/g, '\n');
}

function getMarkdownEditorValue(editor) {
    if (markdownEditorModule) return markdownEditorModule.getMarkdownEditorValue(editor);
    if (editor instanceof HTMLTextAreaElement) return normalizeMarkdownEditorValue(editor.value);
    if (editor instanceof HTMLElement) {
        void loadMarkdownEditor();
        return normalizeMarkdownEditorValue(editor.textContent || '');
    }
    return '';
}

function setMarkdownEditorValue(editor, value, options = {}) {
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

function insertMarkdownEditorText(editor, value) {
    if (markdownEditorModule) {
        markdownEditorModule.insertMarkdownEditorText(editor, value);
        return;
    }
    void loadMarkdownEditor().then((module) => module.insertMarkdownEditorText(editor, value));
}

function insertMarkdownEditorBlockText(editor, value) {
    if (markdownEditorModule) {
        markdownEditorModule.insertMarkdownEditorBlockText(editor, value);
        return;
    }
    void loadMarkdownEditor().then((module) => module.insertMarkdownEditorBlockText(editor, value));
}

function attachMarkdownContentEditor(editor) {
    return markdownEditorModule ? markdownEditorModule.attachMarkdownContentEditor(editor) : editor;
}

function autoResizeMarkdownEditor(editor) {
    if (markdownEditorModule) markdownEditorModule.autoResizeMarkdownEditor(editor);
}

function setupMarkdownEditorPreviewButton(container, editor) {
    if (markdownEditorModule) {
        markdownEditorModule.setupMarkdownEditorPreviewButton(container, editor);
        return;
    }
    void loadMarkdownEditor().then((module) => module.setupMarkdownEditorPreviewButton(container, editor));
}

function setMarkdownEditorAttachmentProvider(editor, provider) {
    if (markdownEditorModule) {
        markdownEditorModule.setMarkdownEditorAttachmentProvider(editor, provider);
        return;
    }
    void loadMarkdownEditor().then((module) => module.setMarkdownEditorAttachmentProvider(editor, provider));
}

function setMarkdownEditorAttachDropHandler(editor, handler) {
    if (markdownEditorModule) {
        markdownEditorModule.setMarkdownEditorAttachDropHandler(editor, handler);
        return;
    }
    void loadMarkdownEditor().then((module) => module.setMarkdownEditorAttachDropHandler(editor, handler));
}

function getPageZoom() {
    if (markdownEditorModule) return markdownEditorModule.getPageZoom();
    const root = document.documentElement;
    const width = root?.offsetWidth || 0;
    return width > 0 ? root.getBoundingClientRect().width / width : 1;
}

function previewMarkdownAttachDrop(editor, clientX, clientY) {
    if (markdownEditorModule) return markdownEditorModule.previewMarkdownAttachDrop(editor, clientX, clientY);
    void loadMarkdownEditor();
    return false;
}

function commitMarkdownAttachDrop(editor, clientX, clientY) {
    if (markdownEditorModule) return markdownEditorModule.commitMarkdownAttachDrop(editor, clientX, clientY);
    void loadMarkdownEditor().then((module) => module.commitMarkdownAttachDrop(editor, clientX, clientY));
    return false;
}

function cancelMarkdownAttachDrop(editor) {
    if (markdownEditorModule) markdownEditorModule.cancelMarkdownAttachDrop(editor);
}
import { getAccountList, refreshAccountList } from './auth.js';
import { markNotificationsReadForPost } from './notifications.js';
import {
    escapeHTML,
    getUserIconUrl,
    getSafeHttpUrl,
    getUserDisplayId,
    formatPostTimestamp,
    formatScheduledTimestamp,
    configureAttachmentImage,
    appendUrlCard,
    compressImage,
    showLoading,
    showAppAlert,
    showAppConfirm,
    downloadUserFile,
    showToast,
    showLoginGuidance,
    copyTextToClipboard,
    renderGroupBadgesElement,
    getGroupIconUrl,
    getServerClientLimits,
    normalizeClientInputRange,
} from '../utils/helpers.js';
import { positionElementRelativeToAnchor } from '../utils/viewport.js';

export const METRICS_FALLBACK = '?';

// アクションボタンの数値は 0 のとき表示しない。実数は dataset に保持する。
// 大きな数値は表示言語の慣習で丸める（日本語は万・億、英語などは K・M）。
let actionCountFormatter = null;
let actionCountFormatterLang = null;

export function formatActionCount(count) {
    const lang = getLanguage();
    if (!actionCountFormatter || actionCountFormatterLang !== lang) {
        actionCountFormatter = new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 1 });
        actionCountFormatterLang = lang;
    }
    return actionCountFormatter.format(count);
}

export function setActionCount(span, value) {
    if (!span) return;
    const num = Number(value);
    if (Number.isFinite(num)) {
        const count = Math.max(0, num);
        span.dataset.count = String(count);
        span.textContent = count > 0 ? formatActionCount(count) : '';
    } else {
        delete span.dataset.count;
        span.textContent = value == null ? '' : String(value);
    }
}

export function getActionCount(span) {
    if (!span) return NaN;
    return Number.parseInt(span.dataset.count ?? span.textContent, 10);
}

let postModalReturnFocus = null;

/* モーダル表示中は背面（タイムライン）をスクロールさせないためのロック。
   グレーアウト部分へのスワイプも含め、背面側へスクロールを伝播させない */
let postModalScrollLock = null;

function lockPostModalScroll() {
    if (postModalScrollLock) return;
    const root = document.documentElement;
    const body = document.body;
    postModalScrollLock = {
        rootOverflow: root.style.overflow,
        bodyOverflow: body ? body.style.overflow : '',
    };
    root.style.overflow = 'hidden';
    if (body) body.style.overflow = 'hidden';
}

function unlockPostModalScroll() {
    if (!postModalScrollLock) return;
    document.documentElement.style.overflow = postModalScrollLock.rootOverflow;
    if (document.body) document.body.style.overflow = postModalScrollLock.bodyOverflow;
    postModalScrollLock = null;
}

function handlePostModalKeydown(event) {
    const modal = DOM.postModal;
    if (!modal || modal.classList.contains('hidden')) return;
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

const POST_CREATE_TIMEOUT_MS = 30000;
const UPLOAD_PREPARE_TIMEOUT_MS = 30000;

// アップロード本体の制限時間。細い回線でも送れるよう、ファイルサイズに応じて伸ばす。
function uploadPartTimeoutMs(file) {
    const size = Number(file?.size) || 0;
    return 60000 + Math.ceil(size / (100 * 1024)) * 1000;
}

export async function uploadFileViaEdgeFunction(file, { asUserId = null, replaceId = null } = {}) {
    const normalizedAsUserId = Number(asUserId);
    let prepareData = null;
    try {
        prepareData = await globalThis.NyaitterClientInstance.uploads.prepare({
            fileName: file.name,
            contentType: file.type,
            ...(replaceId ? { replaceId } : {}),
            ...(Number.isInteger(normalizedAsUserId) && normalizedAsUserId > 0
                ? { asUserId: normalizedAsUserId }
                : {}),
        }, { signal: AbortSignal.timeout(UPLOAD_PREPARE_TIMEOUT_MS) });
    } catch (prepareError) {
        if (prepareError?.name === 'AbortError' || prepareError?.name === 'TimeoutError') throw prepareError;
        throw new Error(t('post.upload_prepare_failed', { message: prepareError.message }));
    }

    const uploadId = prepareData?.id || prepareData?.data?.id;
    if (!uploadId) {
        throw new Error(t('post.upload_id_failed'));
    }

    const response = await globalThis.NyaitterClientInstance.uploads.uploadPartResponse(uploadId, file, {
        contentType: file.type || 'application/octet-stream',
        asUserId: normalizedAsUserId,
        signal: AbortSignal.timeout(uploadPartTimeoutMs(file)),
    });
    const responseData = await response.json().catch(() => ({}));
    if (!response.ok || responseData.error) {
        throw new Error(t('post.upload_failed', { message: responseData.error || `HTTP ${response.status}` }));
    }
    if (Number.isInteger(responseData.width) && responseData.width > 0
        && Number.isInteger(responseData.height) && responseData.height > 0) {
        file._attachWidth = responseData.width;
        file._attachHeight = responseData.height;
    }
    // 戻り値はファイルの保存先キー。アタッチメントIDとは別に保持する。
    return prepareData?.key || prepareData?.data?.key || uploadId;
}

export async function deleteFilesViaEdgeFunction(fileIds, { asUserId = null } = {}) {
    if (!fileIds || fileIds.length === 0) return;
    const normalizedAsUserId = Number(asUserId);
    try {
        await globalThis.NyaitterClientInstance.uploads.delete({
            fileIds,
            ...(Number.isInteger(normalizedAsUserId) && normalizedAsUserId > 0
                ? { asUserId: normalizedAsUserId }
                : {}),
        });
    } catch (error) {
        console.error('ファイルの削除に失敗しました:', error.message);
    }
}

export function filterBlockedPosts(posts) {
    const currentUser = getCurrentUser();
    if (!currentUser || !Array.isArray(posts)) return posts || [];
    const blockedIds = new Set(
        (currentUser.block || []).map((id) => Number(id)),
    );
    return posts.filter((post) => {
        const authorId = Number(post?.author?.id ?? post?.userid);
        return !blockedIds.has(authorId);
    });
}

// 同時描画で同じハンドルを重ねて取得しないよう、進行中の取得を共有する。
const handleFetchInFlight = new Map();
function fetchUserByHandle(handle) {
    let inFlight = handleFetchInFlight.get(handle);
    if (!inFlight) {
        inFlight = globalThis.NyaitterClientInstance.users.get(`@${handle}`).catch(() => null);
        handleFetchInFlight.set(handle, inFlight);
        inFlight.then(() => {
            if (handleFetchInFlight.get(handle) === inFlight) handleFetchInFlight.delete(handle);
        });
    }
    return inFlight;
}

export async function ensureMentionedUsersCached(contents = []) {
    const mentionRegex = /@(\d+)/g;
    const handleMentionRegex = /@([A-Za-z0-9._~!$()*,-]{1,32})/g;
    const numericHashtagRegex = /#(\d+)(?=$|[<>\/@#\s])/g;
    const missingUserIds = new Set();
    const missingHandles = new Set();

    contents.forEach((content) => {
        if (!content || typeof content !== 'string') return;
        for (const regex of [mentionRegex, numericHashtagRegex]) {
            regex.lastIndex = 0;
            let match;
            while ((match = regex.exec(content)) !== null) {
                const userId = parseInt(match[1], 10);
                if (Number.isInteger(userId) && !getCachedUser(userId)) {
                    missingUserIds.add(userId);
                }
            }
        }
        handleMentionRegex.lastIndex = 0;
        let handleMatch;
        while ((handleMatch = handleMentionRegex.exec(content)) !== null) {
            const token = handleMatch[1];
            if (/^\d+$/.test(token)) continue;
            if (!getCachedUserByHandleId(token)) missingHandles.add(token);
        }
    });

    if (missingUserIds.size === 0 && missingHandles.size === 0) return;

    try {
        if (missingUserIds.size > 0) {
            const data = await globalThis.NyaitterClientInstance.users.getBatch(Array.from(missingUserIds)).catch(() => null);
            const users = Array.isArray(data?.users) ? data.users : [];
            for (const u of users) {
                if (u && Number.isInteger(Number(u.id))) cacheUser(u);
            }
            if (users.length > 0) cacheUsers(users);
        }
        // 言及の多いページの初回描画が件数分の往復だけ遅れないよう並列に取得する。
        if (missingHandles.size > 0) {
            const resolved = await Promise.all(
                [...missingHandles].map((handle) => fetchUserByHandle(handle)),
            );
            for (const data of resolved) {
                const user = data?.user || data;
                if (user && Number.isInteger(Number(user.id))) cacheUsers([user]);
            }
        }
    } catch (_) {}
}

export function isPostReactionActive(post, serverField, accountField) {
    const serverState = post?.[serverField];
    if (typeof serverState === 'boolean') return serverState;

    const currentUser = getCurrentUser();
    const postId = Number(post?.id);
    return (
        Number.isFinite(postId) &&
        Array.isArray(currentUser?.[accountField]) &&
        currentUser[accountField].some((id) => Number(id) === postId)
    );
}

export function renderUnknownPostReference(post) {
    const postEl = document.createElement('div');
    postEl.className = 'post unknown-post nui-card';
    postEl.dataset.nui = 'card';
    if (Number.isInteger(Number(post?.id))) {
        postEl.dataset.postId = String(post.id);
    }

    const postMain = document.createElement('div');
    postMain.className = 'post-main';
    const postHeader = document.createElement('div');
    postHeader.className = 'post-header';
    const authorName = document.createElement('span');
    authorName.className = 'post-author-name';
    authorName.textContent = 'UnknownPost';
    const account = document.createElement('span');
    account.className = 'post-time';
    account.textContent = '@unknown';
    postHeader.append(authorName, account);

    const message = document.createElement('div');
    message.className = 'deleted-post-container nui-help-text';
    message.textContent = t('post.unknown_post');
    postMain.append(postHeader, message);
    postEl.appendChild(postMain);
    return postEl;
}

function setupPostTranslation(post, postBody, userCache) {
    if (!autoTranslateEnabled()) return;
    whenVisible(postBody, () => setupPostTranslationNow(post, postBody, userCache));
}

function disconnectPostAnimation(contentEl) {
    const handle = contentEl.__ndAnim;
    if (!handle) return;
    contentEl.__ndAnim = null;
    if (typeof handle.unobserve === 'function') handle.unobserve();
    handle.controller.destroy();
}

function connectPostAnimation(contentEl) {
    disconnectPostAnimation(contentEl);
    if (!contentEl.querySelector('.nd-animation-data')) return;
    const controller = attachNyarkDownAnimation(contentEl, {
        reducedMotion: () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    });
    const unobserve = observeNyarkDownVisibility(contentEl, controller);
    contentEl.__ndAnim = { controller, unobserve };
    controller.start();
}

function setupPostTranslationNow(post, postBody, userCache) {
    const maskTextEl = postBody.querySelector('.post-mask-alert-text');
    const maskReason = typeof post.mask_reason === 'string' ? post.mask_reason.trim() : '';
    if (maskReason && maskTextEl) {
        translateText(maskReason).then((result) => {
            if (!result || !maskTextEl.isConnected) return;
            if (!result.sourceLanguage || sameLanguage(result.sourceLanguage, getLanguage())) return;
            if (result.translatedText === maskReason) return;
            maskTextEl.textContent = result.translatedText;
            maskTextEl.closest('.post-mask-alert')?.setAttribute('title', result.translatedText);
        }).catch(() => {});
    }

    const contentEl = postBody.querySelector('.post-content');
    if (!contentEl || !post.content) return;
    translateText(post.content).then((result) => {
        if (!result || !contentEl.isConnected) return;
        if (!result.sourceLanguage || sameLanguage(result.sourceLanguage, getLanguage())) return;
        if (result.translatedText === post.content) return;
        const name = languageDisplayName(result.sourceLanguage);
        const bar = document.createElement('div');
        bar.className = 'post-translation-bar';
        const label = document.createElement('span');
        label.className = 'post-translation-label';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'post-translation-toggle';
        let showingTranslation = true;
        const originalHtml = contentEl.innerHTML;
        const translatedHtml = renderNyarkDown(
            result.translatedText,
            userCache,
            { allowMarkdown: true, allowContentDecorations: true, allowAnimations: true },
        );
        const apply = () => {
            disconnectPostAnimation(contentEl);
            contentEl.innerHTML = showingTranslation ? translatedHtml : originalHtml;
            connectPostAnimation(contentEl);
            label.textContent = showingTranslation
                ? t('post.translated_from', { language: name })
                : t('post.original_post', { language: name });
            toggle.textContent = showingTranslation ? t('post.show_original') : t('post.show_translation');
            const root = postBody.closest('[data-post-id]');
            if (root && typeof root.__finalizeSize === 'function') root.__finalizeSize();
        };
        toggle.addEventListener('click', (event) => {
            event.stopPropagation();
            showingTranslation = !showingTranslation;
            apply();
        });
        bar.append(label, toggle);
        postBody.insertBefore(bar, postBody.firstChild);
        apply();
    }).catch(() => {});
}

export async function renderPost(post, author, options = {}) {
    if (!post) return null;
    if (post.unknown) return renderUnknownPostReference(post);
    if (filterBlockedPosts([post]).length === 0) return null;
    await ensureMentionedUsersCached([post.content]);

    const {
        isNested = false,
        isDirectReply = false,
        userCache = new Map(),
        metricsPromise,
        isPinned = false,
        clampHeight = false,
        quoteDepth = 0,
        onReportClick,
        hideGroupIndicator = false,
        forceDetailedDate = false,
    } = options;

    const baseAuthor = author || post.author || post.user;
    if (!baseAuthor) return null;
    const displayAuthor = cacheUser(baseAuthor) || baseAuthor;

    const isSimpleRepost = post.repost_to && !post.content;

    if (isSimpleRepost) {
        const authorOfRepost = displayAuthor;
        const originalPost = post.reposted_post;

        if (!originalPost) {
            const deletedPostWrapper = document.createElement('div');
            deletedPostWrapper.className = 'post nui-card';
            deletedPostWrapper.dataset.nui = 'card';
            deletedPostWrapper.dataset.postId = post.id;

            const deletedPostMain = document.createElement('div');
            deletedPostMain.className = 'post-main';

            const repostIndicator = document.createElement('div');
            repostIndicator.className = 'repost-indicator nui-help-text';
            repostIndicator.innerHTML = `${ICONS.repost} <a href="#profile/${authorOfRepost.id}">${getEmoji(escapeHTML(authorOfRepost.name))}</a><span>${t('post.reposted_by_suffix')}</span>`;
            deletedPostMain.appendChild(repostIndicator);

            const deletedContainer = document.createElement('div');
            deletedContainer.className = 'deleted-post-container nui-help-text';
            deletedContainer.textContent = t('post.deleted');
            deletedPostMain.appendChild(deletedContainer);

            deletedPostWrapper.appendChild(deletedPostMain);
            return deletedPostWrapper;
        }

        const postEl = await renderPost(originalPost, originalPost.author, {
            ...options,
            isNested: false,
            metricsPromise,
        });
        if (!postEl) return null;

        postEl.dataset.postId = post.id;
        postEl.dataset.actionTargetId = originalPost.id;

        const repostedPostMain = postEl.querySelector('.post-main');
        if (repostedPostMain) {
            const repostIndicator = document.createElement('div');
            repostIndicator.className = 'repost-indicator nui-help-text';
            repostIndicator.innerHTML = `${ICONS.repost} <a href="#profile/${authorOfRepost.id}">${getEmoji(escapeHTML(authorOfRepost.name))}</a><span>${t('post.reposted_by_suffix')}</span>`;
            repostedPostMain.prepend(repostIndicator);

            const postHeader = repostedPostMain.querySelector('.post-header');
            if (postHeader) {
                postHeader.querySelector('.post-menu-btn')?.remove();
                postHeader.querySelector('.post-menu')?.remove();
                postHeader.classList.remove('has-post-menu');

                if (
                    getCurrentUser() &&
                    !isNested &&
                    (Number(getCurrentUser().id) === Number(post.userid) || getCurrentUser().admin)
                ) {
                    postHeader.classList.add('has-post-menu');
                    const menuBtn = document.createElement('button');
                    menuBtn.type = 'button';
                    menuBtn.className = 'post-menu-btn';
                    menuBtn.title = t('post.menu');
                    menuBtn.setAttribute('aria-label', t('post.menu'));
                    menuBtn.innerHTML = ICONS.more;
                    const menu = document.createElement('div');
                    menu.className = 'post-menu';
                    let repostMenuBuilt = false;
                    menu._ensureBuilt = () => {
                        if (repostMenuBuilt) return;
                        repostMenuBuilt = true;
                        const activityBtn = document.createElement('button');
                        activityBtn.className = 'activity-btn';
                        activityBtn.textContent = t('post.show_activity');
                        activityBtn.onclick = (e) => {
                            e.stopPropagation();
                            menu.classList.remove('is-visible');
                            const targetId = post.repost_to || post.repostTo || post.id;
                            window.location.hash = `#post/${targetId}/activity`;
                        };
                        menu.appendChild(activityBtn);
                        const deleteBtn = document.createElement('button');
                        deleteBtn.className = 'delete-btn';
                        deleteBtn.textContent = t('post.delete_repost');
                        menu.appendChild(deleteBtn);
                    };
                    postHeader.appendChild(menuBtn);
                    postHeader.appendChild(menu);
                }
            }
        }
        return postEl;
    }

    if (!author && !post.author) return null;

    const postEl = document.createElement('div');
    postEl.className = 'post nui-card';
    postEl.dataset.nui = 'card';
    postEl.dataset.postId = post.id;
    postEl.dataset.actionTargetId = post.id;
    postEl._nyaitterPost = post;
    postEl._displayAuthor = displayAuthor;

    const userIconLink = document.createElement('a');
    userIconLink.href = `#profile/${displayAuthor.id}`;
    userIconLink.className = 'user-icon-link';
    const userIcon = document.createElement('img');
    userIcon.src = getUserIconUrl(displayAuthor);
    registerRankAvatar(userIcon, displayAuthor);
    userIcon.className = 'user-icon nui-avatar';
    userIcon.alt = `${displayAuthor.name}'s icon`;
    userIconLink.appendChild(userIcon);
    postEl.appendChild(userIconLink);

    const postMain = document.createElement('div');
    postMain.className = 'post-main';

    if (isPinned) {
        const pinnedDiv = document.createElement('div');
        pinnedDiv.className = 'pinned-indicator nui-help-text';
        pinnedDiv.innerHTML = `${ICONS.pin} <span>${t('post.pinned')}</span>`;
        postMain.appendChild(pinnedDiv);
    } else if (!isDirectReply) {
        if (post.reply_to_post && post.reply_to_post.author) {
            const replyDiv = document.createElement('div');
            replyDiv.className = 'replying-to nui-help-text';
            replyDiv.innerHTML = `<span>${t('post.replying_to_prefix')}</span><a href="#profile/${post.reply_to_post.author.id}">@${getEmoji(escapeHTML(post.reply_to_post.author.name))}</a><span>${t('post.replying_to_suffix')}</span>`;
            postMain.appendChild(replyDiv);
        } else if (post.reply_to_user_id && post.reply_to_user_name) {
            const replyDiv = document.createElement('div');
            replyDiv.className = 'replying-to nui-help-text';
            replyDiv.innerHTML = `<span>${t('post.replying_to_prefix')}</span><a href="#profile/${post.reply_to_user_id}">@${getEmoji(escapeHTML(post.reply_to_user_name))}</a><span>${t('post.replying_to_suffix')}</span>`;
            postMain.appendChild(replyDiv);
        } else if (post.reply_to_post?.unknown) {
            const replyDiv = document.createElement('div');
            replyDiv.className = 'replying-to nui-help-text';
            replyDiv.innerHTML = `<span>${t('post.reply_unknown')}</span>`;
            postMain.appendChild(replyDiv);
        } else if (post.reply_to_post || post.reply_to || post.reply_id || post.replyTo) {
            const replyDiv = document.createElement('div');
            replyDiv.className = 'replying-to nui-help-text';
            replyDiv.innerHTML = `<span>${t('post.reply_generic')}</span>`;
            postMain.appendChild(replyDiv);
        }
    }

    const postHeader = document.createElement('div');
    postHeader.className = 'post-header';
    const authorLink = document.createElement('a');
    authorLink.href = `#profile/${displayAuthor.id}`;
    authorLink.className = 'post-author';
    const authorName = document.createElement('span');
    authorName.className = 'post-author-name';
    authorName.innerHTML = getEmoji(escapeHTML(displayAuthor.name || t('dm.unknown_name')));
    authorLink.appendChild(authorName);
    postHeader.appendChild(authorLink);

    if (displayAuthor.admin) {
        const adminBadge = document.createElement('img');
        adminBadge.src = 'icons/admin.png';
        adminBadge.className = 'admin-badge';
        adminBadge.title = 'NyaitterTeam';
        authorLink.appendChild(adminBadge);
    } else if (displayAuthor.verify) {
        const verifyBadge = document.createElement('img');
        verifyBadge.src = 'icons/verify.png';
        verifyBadge.className = 'verify-badge';
        verifyBadge.title = t('settings.verification.verified');
        authorLink.appendChild(verifyBadge);
    }

    const authorBlock = document.createElement('div');
    authorBlock.className = 'post-author-block';
    authorBlock.appendChild(authorLink);

    const authorExtra = document.createElement('span');
    authorExtra.className = 'post-author-extra';
    const groupBadgesEl = renderGroupBadgesElement(displayAuthor, { maxCount: Infinity });
    if (groupBadgesEl) {
        authorExtra.appendChild(groupBadgesEl);
    }
    const authorId = document.createElement('span');
    authorId.className = 'post-author-id nui-list-meta';
    authorId.textContent = getUserDisplayId(displayAuthor);
    authorExtra.appendChild(authorId);
    authorBlock.appendChild(authorExtra);
    postHeader.appendChild(authorBlock);

    const postTime = document.createElement('span');
    postTime.className = 'post-time nui-list-meta';
    const postScheduledAt = post.scheduled_at || post.scheduledAt || null;
    postTime.textContent = postScheduledAt
        ? formatScheduledTimestamp(postScheduledAt, forceDetailedDate ? 'absolute_24' : undefined)
        : formatPostTimestamp(post, forceDetailedDate ? 'absolute_24' : undefined);
    postHeader.appendChild(postTime);

    if (!hideGroupIndicator && (post.groupId || post.group_id)) {
        const groupIndicator = document.createElement('a');
        groupIndicator.className = 'group-post-indicator';
        const group = post.group || { id: post.groupId || post.group_id, name: post.group_name || t('nav.groups'), icon_data: post.group_icon_data || null };
        groupIndicator.href = `#group/${encodeURIComponent(group.id)}`;
        groupIndicator.innerHTML = renderPostGroupMenuIcon(group);
        const groupLabel = document.createElement('span');
        groupLabel.textContent = group.name;
        groupIndicator.append(groupLabel);
        groupIndicator.title = `${group.name}${post.group_announcement || post.groupAnnouncement ? t('post.announcement_suffix') : ''}`;
        postHeader.appendChild(groupIndicator);
    } else if (post.announcement) {
        const announcementIndicator = document.createElement('span');
        announcementIndicator.className = 'group-post-indicator';
        const announcementLabel = document.createElement('span');
        announcementLabel.textContent = t('timeline.tab.announcements');
        announcementIndicator.appendChild(announcementLabel);
        postHeader.appendChild(announcementIndicator);
    }

    if (post.private || post.lock) {
        const lockIndicator = document.createElement('span');
        lockIndicator.className = 'post-lock-indicator';
        lockIndicator.title = t('post.private');
        lockIndicator.setAttribute('aria-label', t('post.private'));
        lockIndicator.innerHTML = ICONS.lock;
        postHeader.appendChild(lockIndicator);
    }

    const scheduledAt = post.scheduled_at || post.scheduledAt || null;
    if (scheduledAt) {
        const indicator = document.createElement('span');
        indicator.className = 'post-scheduled-indicator';
        const scheduledDate = new Date(scheduledAt);
        const scheduledLabel = Number.isNaN(scheduledDate.getTime())
            ? ''
            : formatScheduledTimestamp(scheduledDate, forceDetailedDate ? 'absolute_24' : undefined);
        indicator.title = scheduledLabel ? t('post.scheduled_for', { label: scheduledLabel }) : t('composer.schedule');
        indicator.setAttribute('aria-label', scheduledLabel
            ? t('post.scheduled_private_for', { label: scheduledLabel })
            : t('post.scheduled_private'));
        indicator.innerHTML = `
            <span class="post-scheduled-indicator-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="5" width="18" height="16" rx="2"></rect>
                    <path d="M7 2v6m10-6v6M3 10h18"></path>
                    <path d="M12 13v4l3 1"></path>
                </svg>
            </span>
            <span class="post-scheduled-indicator-label">${t('composer.schedule')}</span>`;
        postHeader.appendChild(indicator);
    }

    if (getCurrentUser()) {
        const currentUser = getCurrentUser();
        const isPostOwner = Number(currentUser.id) === Number(post.userid || post.userId);
        const postGroupId = post.groupId ?? post.group_id ?? null;
        const canModeratePost = postGroupId
            ? (post.group?.can_moderate ?? Boolean(options.groupModerator))
            : Boolean(currentUser.admin);

        postHeader.classList.add('has-post-menu');
        const menuBtn = document.createElement('button');
        menuBtn.type = 'button';
        menuBtn.className = 'post-menu-btn';
        menuBtn.title = t('post.menu');
        menuBtn.setAttribute('aria-label', t('post.menu'));
        menuBtn.innerHTML = ICONS.more;
        const menu = document.createElement('div');
        menu.className = 'post-menu';
        let postMenuBuilt = false;
        menu._ensureBuilt = () => {
            if (postMenuBuilt) return;
            postMenuBuilt = true;

            const shareBtn = document.createElement('button');
            shareBtn.className = 'share-btn';
            shareBtn.textContent = t('post.copy_url');
            menu.appendChild(shareBtn);

            const activityBtn = document.createElement('button');
            activityBtn.className = 'activity-btn';
            activityBtn.textContent = t('post.show_activity');
            activityBtn.onclick = (e) => {
                e.stopPropagation();
                menu.classList.remove('is-visible');
                const targetId = Number(post?.id ?? post?.postId ?? post?.post_id);
                if (targetId) {
                    window.location.hash = `#post/${targetId}/activity`;
                }
            };
            menu.appendChild(activityBtn);

            const communityNoteMenuBtn = document.createElement('button');
            communityNoteMenuBtn.type = 'button';
            communityNoteMenuBtn.className = 'community-note-menu-btn';
            communityNoteMenuBtn.textContent = t('post.note_add');
            communityNoteMenuBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                menu.classList.remove('is-visible');
                const target = isSimpleRepost && post.reposted_post ? post.reposted_post : post;
                const targetBody = postEl.querySelector('.post-body');
                openCommunityNoteModal(
                    Number(target?.id ?? target?.postId ?? target?.post_id ?? post?.id),
                    target || post,
                    targetBody,
                );
            });
            menu.appendChild(communityNoteMenuBtn);

            if (!isPostOwner) {
                const dislikeBtn = document.createElement('button');
                dislikeBtn.className = 'dislike-btn';
                dislikeBtn.textContent = t('post.rate_low_relevance');
                menu.appendChild(dislikeBtn);

                const authorRawName = String(displayAuthor.name || t('post.user_fallback')).trim();
                const authorShortName = authorRawName.length > 12 ? authorRawName.slice(0, 12) : authorRawName;

                const isFollowing = Array.isArray(currentUser.follow) && currentUser.follow.some((id) => Number(id) === Number(displayAuthor.id));
                const followBtn = document.createElement('button');
                followBtn.className = 'follow-menu-btn';
                followBtn.title = isFollowing ? t('post.unfollow', { name: authorRawName }) : t('post.follow', { name: authorRawName });
                followBtn.textContent = isFollowing
                    ? t('post.unfollow', { name: authorShortName })
                    : t('post.follow', { name: authorShortName });
                menu.appendChild(followBtn);

                const isBlocked = Array.isArray(currentUser.block) && currentUser.block.some((id) => Number(id) === Number(displayAuthor.id));
                const blockBtn = document.createElement('button');
                blockBtn.className = 'block-menu-btn';
                blockBtn.title = isBlocked ? t('post.unblock', { name: authorRawName }) : t('post.block', { name: authorRawName });
                blockBtn.textContent = isBlocked
                    ? t('post.unblock', { name: authorShortName })
                    : t('post.block', { name: authorShortName });
                menu.appendChild(blockBtn);

                const reportBtn = document.createElement('button');
                reportBtn.className = 'report-btn';
                reportBtn.textContent = t('report.title');
                reportBtn.onclick = (event) => {
                    event.stopPropagation();
                    if (typeof onReportClick === 'function') {
                        onReportClick(post);
                    } else {
                        openReportModal({
                            targetKind: 'post',
                            targetId: post.id,
                            targetLabel: t('post.this_post'),
                        });
                    }
                    menu.classList.remove('is-visible');
                };
                menu.appendChild(reportBtn);
            } else {
                const pinBtn = document.createElement('button');
                pinBtn.className = 'pin-btn';
                pinBtn.textContent = isPinnedPost(post.id) ? t('post.unpin') : t('post.pin');
                menu.appendChild(pinBtn);

                if (!post.repost_to || post.content) {
                    const editBtn = document.createElement('button');
                    editBtn.className = 'edit-btn';
                    editBtn.textContent = t('post.edit');
                    menu.appendChild(editBtn);

                    const isReply = Boolean(post.reply_id || post.replyTo || post.reply_to || post.reply_to_post);
                    if (!isReply) {
                        const replyControlBtn = document.createElement('button');
                        replyControlBtn.className = 'reply-control-menu-btn';
                        replyControlBtn.textContent = t('post.reply_control_change');
                        menu.appendChild(replyControlBtn);
                    }
                }
            }

            if (isPostOwner) {
                const deleteBtn = document.createElement('button');
                deleteBtn.className = 'delete-btn';
                deleteBtn.textContent = t('post.delete');
                menu.appendChild(deleteBtn);
            } else if (canModeratePost) {
                const moderateBtn = document.createElement('button');
                moderateBtn.className = 'moderate-btn';
                moderateBtn.textContent = t('admin.start_moderation');
                moderateBtn.onclick = (event) => {
                    event.stopPropagation();
                    menu.classList.remove('is-visible');
                    openModerationModal({
                        post,
                        onDone: async (applied) => {
                            invalidateTimelinePageCache();
                            if (applied?.deletePost) {
                                deleteCachedPost(post.id);
                                removePostFromTimeline(post.id);
                                return;
                            }
                            updateCachedPost(post.id, (cached) => {
                                if (applied?.maskPost) cached.mask = true;
                                if (applied?.makePrivate) cached.lock = true;
                            });
                            const data = await globalThis.NyaitterClientInstance.posts.get(String(post.id)).catch(() => null);
                            const freshPost = data?.post || data;
                            if (freshPost && Number(freshPost.id) === Number(post.id)) {
                                for (const element of document.querySelectorAll(`.post[data-post-id="${Number(post.id)}"]`)) {
                                    const replacement = await renderPost(freshPost, author, options);
                                    if (replacement) element.replaceWith(replacement);
                                }
                            }
                        },
                    });
                };
                menu.appendChild(moderateBtn);
            }
            decorateMenuButtons(menu);
        };
        postHeader.appendChild(menuBtn);
        postHeader.appendChild(menu);
        decorateMenuButtons(menu);
    }
    postMain.appendChild(postHeader);

    const postBody = document.createElement('div');
    postBody.className = 'post-body';

    // 本文中のアタッチメント要素が参照する添付は、本文の位置に表示し、下部には出さない。
    const postAttachments = Array.isArray(post.attachments) ? post.attachments : [];
    const attachmentsById = new Map(
        postAttachments.map((attachment) => [String(attachment.id), attachment]),
    );
    const referencedAttachIds = new Set(
        findAttachReferences(post.content || '').filter((id) => attachmentsById.has(id)),
    );
    const remainingAttachments = postAttachments.filter(
        (attachment) => !referencedAttachIds.has(String(attachment.id)),
    );
    const allImageUrls = postAttachments
        .filter((attachment) => attachment.type === 'image')
        .map((attachment) => getSafeHttpUrl(globalThis.NyaitterClientConfig.userFileUrl(attachment.key)))
        .filter(Boolean);
    const imageIndexById = new Map();
    {
        let nextImageIndex = 0;
        for (const attachment of postAttachments) {
            if (attachment.type !== 'image') continue;
            if (!getSafeHttpUrl(globalThis.NyaitterClientConfig.userFileUrl(attachment.key))) continue;
            imageIndexById.set(String(attachment.id), nextImageIndex);
            nextImageIndex += 1;
        }
    }
    const buildPostAttachmentItem = (attachment) => {
        if (attachment.type === 'poll') {
            if (!attachment.poll) return null;
            const itemDiv = document.createElement('div');
            itemDiv.className = 'attachment-item';
            renderPostPoll(itemDiv, attachment.poll, post, attachment);
            return itemDiv;
        }
        const publicURL = getSafeHttpUrl(globalThis.NyaitterClientConfig.userFileUrl(attachment.key));
        if (!publicURL) return null;
        const attachmentName = String(attachment.name || t('post.attachment_fallback')).slice(0, 255);
        const itemDiv = document.createElement('div');
        itemDiv.className = 'attachment-item';
        if (attachment.type === 'image') {
            const img = document.createElement('img');
            configureAttachmentImage(img, attachment, publicURL);
            img.alt = attachmentName;
            img.className = 'attachment-image';
            // 寸法が分かる画像は、読み込み前に最終表示と同じ大きさで枠を予約する。
            if (Number.isInteger(attachment.width) && attachment.width > 0
                && Number.isInteger(attachment.height) && attachment.height > 0) {
                itemDiv.classList.add('attachment-item-sized');
                itemDiv.style.setProperty('--attachment-width', attachment.width);
                itemDiv.style.setProperty('--attachment-height', attachment.height);
            }
            const targetIndex = imageIndexById.get(String(attachment.id)) ?? 0;
            img.onclick = (e) => {
                e.stopPropagation();
                openImageModal(publicURL, { images: allImageUrls, index: targetIndex });
            };
            itemDiv.appendChild(img);
        } else if (attachment.type === 'video') {
            const video = document.createElement('video');
            video.src = publicURL;
            video.controls = true;
            video.preload = 'metadata';
            video.onclick = (e) => e.stopPropagation();
            itemDiv.appendChild(video);
        } else if (attachment.type === 'audio') {
            const audio = document.createElement('audio');
            audio.src = publicURL;
            audio.controls = true;
            audio.onclick = (e) => e.stopPropagation();
            itemDiv.appendChild(audio);
        } else {
            const downloadLink = document.createElement('a');
            downloadLink.href = '#';
            downloadLink.className = 'attachment-download-link';
            downloadLink.textContent = `📄 ${attachmentName}`;
            downloadLink.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                downloadUserFile(attachment.key, attachmentName);
            };
            itemDiv.appendChild(downloadLink);
        }
        if (attachment.mask && (attachment.type === 'image' || attachment.type === 'video')) {
            itemDiv.classList.add('attachment-item-masked');
            const revealButton = document.createElement('button');
            revealButton.type = 'button';
            revealButton.className = 'attachment-mask-reveal';
            revealButton.title = t('post.mask_title');
            revealButton.setAttribute('aria-label', t('post.mask_title'));
            revealButton.innerHTML = ICONS.eyeOff;
            revealButton.onclick = (e) => {
                e.stopPropagation();
                itemDiv.classList.remove('attachment-item-masked');
                revealButton.remove();
            };
            itemDiv.appendChild(revealButton);
        }
        return itemDiv;
    };
    const inlineAttachUsed = new Set();
    const renderInlineAttachment = (id) => {
        if (!attachmentsById.has(id)) return null;
        if (inlineAttachUsed.has(id)) return '';
        inlineAttachUsed.add(id);
        return `<span class="markdown-attach-slot" data-attach-id="${escapeHTML(id)}"></span>`;
    };

    if (post.content) {
        const postContent = document.createElement('div');
        postContent.className = 'post-content';

        if (post.mask) {
            postContent.classList.add('hidden');
            postContent.innerHTML = renderNyarkDown(
                post.content,
                userCache,
                { allowMarkdown: true, allowContentDecorations: true, allowAnimations: true, renderAttachment: renderInlineAttachment },
            );
        } else {
            postContent.innerHTML = renderNyarkDown(
                post.content,
                userCache,
                { allowMarkdown: true, allowContentDecorations: true, allowAnimations: true, renderAttachment: renderInlineAttachment },
            );
        }
        postContent.querySelectorAll('.markdown-attach-slot').forEach((slot) => {
            const attachment = attachmentsById.get(slot.dataset.attachId || '');
            const item = attachment ? buildPostAttachmentItem(attachment) : null;
            if (item) slot.replaceWith(item);
            else slot.remove();
        });
        connectPostAnimation(postContent);
        postBody.appendChild(postContent);
        if (!post.mask) {
            appendUrlCard(postBody, post.content, {
                hasExistingQuote: Boolean(post.repost_to && post.reposted_post),
                renderPost,
                options,
            });
        }
    }

    if (post.mask) {
        const postAlert = document.createElement('button');
        postAlert.className = 'post-mask-alert nui-button-secondary';
        const maskReason = typeof post.mask_reason === 'string' ? post.mask_reason.trim() : '';
        const maskIcon = document.createElement('span');
        maskIcon.className = 'post-mask-alert-icon';
        maskIcon.innerHTML = ICONS.eyeOff;
        const maskText = document.createElement('span');
        maskText.className = 'post-mask-alert-text';
        maskText.textContent = maskReason || t('post.cushion_attached');
        postAlert.append(maskIcon, maskText);
        if (maskReason) postAlert.title = maskReason;
        postBody.appendChild(postAlert);
    }

    if (remainingAttachments.length > 0) {
        const attachmentsContainer = document.createElement('div');
        attachmentsContainer.className = 'attachments-container';
        if (post.mask) {
            attachmentsContainer.classList.add('hidden');
        }

        if (isNested) {
            const itemDiv = document.createElement('div');
            itemDiv.className = 'attachment-item';
            const fileinfo = document.createElement('p');
            fileinfo.className = 'attachment-fileinfo';
            fileinfo.textContent = t('post.files_count', { count: remainingAttachments.length });
            itemDiv.appendChild(fileinfo);
            attachmentsContainer.appendChild(itemDiv);
        } else {
            for (const attachment of remainingAttachments) {
                const itemDiv = buildPostAttachmentItem(attachment);
                if (itemDiv) attachmentsContainer.appendChild(itemDiv);
            }
        }
        // 伝播を止めるのはアタッチメント本体の範囲だけ。横の空白はポスト自体のタップとして扱う。
        attachmentsContainer.addEventListener('click', (e) => {
            if (e.target.closest('.attachment-item')) {
                e.stopPropagation();
            }
        });
        postBody.appendChild(attachmentsContainer);
    } else {
        const attachmentsContainer = document.createElement('div');
        attachmentsContainer.className = 'attachments-container';
        postBody.appendChild(attachmentsContainer);
    }

    renderCommunityNoteCard(post, postBody);

    if ((post.repost_to || post.reposted_post) && post.content && quoteDepth < 2) {
        const nestedContainer = document.createElement('div');
        nestedContainer.className = 'nested-repost-container';
        if (post.reposted_post) {
            const nestedPostEl = await renderPost(
                post.reposted_post,
                post.reposted_post.author,
                { ...options, isNested: true, clampHeight: true, quoteDepth: quoteDepth + 1 },
            );
            if (nestedPostEl) {
                nestedContainer.appendChild(nestedPostEl);
            }
        } else {
            const deletedContainer = document.createElement('div');
            deletedContainer.className = 'deleted-post-container nui-help-text';
            deletedContainer.textContent = t('post.deleted');
            nestedContainer.appendChild(deletedContainer);
        }
        postBody.appendChild(nestedContainer);
    }

    setupPostTranslation(post, postBody, userCache);
    postMain.appendChild(postBody);

    if (!isNested) {
        const actionsDiv = document.createElement('div');
        actionsDiv.className = 'post-actions nui-actions';
        const actionTargetPost = isSimpleRepost && post.reposted_post ? post.reposted_post : post;

        if (actionTargetPost) {
            // ボタンはアイコンだけを持ち、件数はボタンの外の表示専用要素にする。
            const createAction = (btn, icon) => {
                btn.innerHTML = icon;
                const wrap = document.createElement('span');
                wrap.className = 'post-action';
                const count = document.createElement('span');
                count.className = 'post-action-count';
                count.textContent = '---';
                wrap.append(btn, count);
                return { wrap, count };
            };

            const replyBtn = document.createElement('button');
            replyBtn.className = 'reply-button nui-button-secondary';
            replyBtn.setAttribute('aria-label', t('post.reply_generic'));
            const replyAuthor = actionTargetPost.author
                || actionTargetPost.user
                || displayAuthor;
            replyBtn.dataset.username = String(replyAuthor?.name || '');
            replyBtn.dataset.isPrivate = String(
                Boolean(actionTargetPost.private || actionTargetPost.lock || replyAuthor?.settings?.lock),
            );
            replyBtn._nyaitterPost = actionTargetPost;

            const currentUser = getCurrentUser();
            let canReply = true;
            if (!currentUser) {
                canReply = true;
            } else if (actionTargetPost.can_reply !== undefined) {
                canReply = Boolean(actionTargetPost.can_reply);
            } else if (Number(actionTargetPost.userid || actionTargetPost.userId) === Number(currentUser.id)) {
                canReply = true;
            } else {
                const replyControl = actionTargetPost.reply_control || actionTargetPost.replyControl || 'everyone';
                if (replyControl === 'mentioned') {
                    canReply = Boolean(actionTargetPost.content && new RegExp(`@${currentUser.id}\\b`).test(actionTargetPost.content));
                }
            }

            if (!canReply) {
                replyBtn.disabled = true;
                replyBtn.classList.add('disabled');
                replyBtn.title = t('post.reply_limited');
                replyBtn.setAttribute('aria-disabled', 'true');
            }

            const replyAction = createAction(replyBtn, ICONS.reply);

            const likeBtn = document.createElement('button');
            likeBtn.className = `like-button nui-button-secondary ${isPostReactionActive(actionTargetPost, 'liked_by_me', 'like') ? 'liked' : ''}`;
            likeBtn.setAttribute('aria-label', t('nav.likes'));
            const likeAction = createAction(likeBtn, ICONS.likes);

            const starBtn = document.createElement('button');
            starBtn.className = `star-button nui-button-secondary ${isPostReactionActive(actionTargetPost, 'starred_by_me', 'star') ? 'starred' : ''}`;
            starBtn.setAttribute('aria-label', t('nav.stars'));
            const starAction = createAction(starBtn, ICONS.stars);

            const repostBtn = document.createElement('button');
            repostBtn.className = 'repost-button nui-button-secondary';
            repostBtn.setAttribute('aria-label', t('post.repost'));
            repostBtn._nyaitterPost = actionTargetPost;
            const repostAction = createAction(repostBtn, ICONS.repost);

            const impressionBtn = document.createElement('button');
            impressionBtn.className = 'impression-button nui-button-secondary';
            impressionBtn.title = t('post.average_engagement');
            impressionBtn.setAttribute('aria-label', t('post.average_engagement'));
            impressionBtn._nyaitterPost = actionTargetPost;
            const impressionAction = createAction(impressionBtn, ICONS.impressions);

            const useLegacyLayout = getCurrentUser()?.settings?.post_action_layout === 'legacy';
            if (useLegacyLayout) {
                actionsDiv.append(replyAction.wrap, likeAction.wrap, starAction.wrap, repostAction.wrap);
            } else {
                actionsDiv.append(replyAction.wrap, repostAction.wrap, likeAction.wrap, impressionAction.wrap, starAction.wrap);
            }

            (async () => {
                await metricsPromise;
                const replyCount = actionTargetPost.reply_count ?? METRICS_FALLBACK;
                const likeCount = actionTargetPost.like_count ?? METRICS_FALLBACK;
                const starCount = actionTargetPost.star_count ?? METRICS_FALLBACK;
                const repostCount = actionTargetPost.repost_count ?? METRICS_FALLBACK;
                const impressionCount = Math.round(Number(actionTargetPost.impression_count) || 0);

                setActionCount(replyAction.count, replyCount);
                setActionCount(likeAction.count, likeCount);
                setActionCount(starAction.count, starCount);
                setActionCount(repostAction.count, repostCount);
                setActionCount(impressionAction.count, impressionCount);
            })();
        }

        postMain.appendChild(actionsDiv);
    }

    postEl.appendChild(postMain);

    const hasVideoAttachment = Array.isArray(post.attachments)
        && post.attachments.some((attachment) => attachment?.type === 'video');
    // 動画はコントロールごと表示するため、高さ制限の対象にしない。
    if (clampHeight && !post.mask && !hasVideoAttachment) {
        const targetEl = postBody || postMain.querySelector('.post-body, .post-content');
        if (targetEl && (post.content || (post.attachments && post.attachments.length > 0) || post.reposted_post)) {
            const useShrink = getCurrentUser()?.settings?.large_post_display === 'shrink';

            if (useShrink) {
                postEl.dataset.shrinkContent = '1';
                postEl.__finalizeSize = () => {
                    let inner = targetEl.querySelector(':scope > .post-scale-inner');
                    if (!inner) {
                        inner = document.createElement('div');
                        inner.className = 'post-scale-inner';
                        while (targetEl.firstChild) inner.appendChild(targetEl.firstChild);
                        targetEl.appendChild(inner);
                    }

                    const isNested = Boolean(postEl.closest('.nested-repost-container'));
                    const heightLimit = isNested ? 180 : 240;
                    // 画像の読み込みなどで測り直すときは、前回の縮小を戻してから測る。
                    inner.style.width = '';
                    inner.style.transform = '';
                    targetEl.style.height = '';
                    const naturalHeight = inner.scrollHeight || 0;
                    if (naturalHeight <= heightLimit) return;

                    let scale = heightLimit / naturalHeight;
                    let laidOutHeight = naturalHeight;
                    for (let i = 0; i < 3; i++) {
                        inner.style.width = `${100 / scale}%`;
                        laidOutHeight = inner.scrollHeight || 0;
                        const visualHeight = laidOutHeight * scale;
                        if (visualHeight <= heightLimit + 1) break;
                        if (i === 0) {
                            // 幅を広げても見た目の高さが半分も減らない内容は
                            // 幅補正なしの縮小に切り替える。
                            const reduced =
                                (naturalHeight - visualHeight) / (naturalHeight - heightLimit);
                            if (reduced < 0.5) {
                                inner.style.width = '';
                                laidOutHeight = naturalHeight;
                                scale = heightLimit / naturalHeight;
                                break;
                            }
                        }
                        scale *= heightLimit / visualHeight;
                    }
                    inner.style.transformOrigin = 'top left';
                    inner.style.transform = `scale(${scale})`;
                    targetEl.style.height = `${Math.min(laidOutHeight * scale, heightLimit)}px`;
                };
            } else {
                postEl.dataset.clampContent = '1';
                const toggleBtn = document.createElement('button');
                toggleBtn.type = 'button';
                toggleBtn.className = 'post-clamp-toggle';
                toggleBtn.textContent = t('post.show_more');
                toggleBtn.addEventListener('click', () => {
                    const expanded = targetEl.classList.toggle('post-content-expanded');
                    postEl.classList.toggle('post-expanded', expanded);
                    targetEl.querySelectorAll('.post-content').forEach((c) => {
                        c.classList.toggle('post-content-expanded', expanded);
                    });
                    toggleBtn.textContent = expanded ? t('common.close') : t('post.show_more');
                    toggleBtn.classList.toggle('expanded', expanded);
                });
                targetEl.after(toggleBtn);

                postEl.__finalizeSize = () => {
                    if (targetEl.classList.contains('post-content-expanded')) {
                        toggleBtn.classList.add('is-visible');
                        return;
                    }
                    const scrollHeight = targetEl.scrollHeight || 0;
                    const clientHeight = targetEl.clientHeight || 0;
                    const clampLimit = Number.parseFloat(window.getComputedStyle(targetEl).maxHeight);

                    const isOverflowing = (Number.isFinite(clampLimit) && scrollHeight > clampLimit + 1) ||
                                          (clientHeight > 0 && scrollHeight > clientHeight + 1);

                    toggleBtn.classList.toggle('is-visible', isOverflowing);
                };
            }
        }
    }

    return postEl;
}

// 非表示の間は高さを正しく測れないため最終計測を保留し、画面に近づいたときに
// やり直す。画像の読み込み完了は待たない。切り取られた範囲の外にある遅延読み込み
// 画像は読み込みが始まらないことがあり、完了を待つと計測自体が行われなくなる。
// 画像が読み込まれるたびに測り直し、結果を更新する。
const pendingPostSizes = new Set();
let postSizeObserver = null;

function postSizeMeasurable(postEl) {
    if (!postEl.isConnected) return false;
    if (postEl.getClientRects().length === 0) return false;
    return true;
}

function stopWatchingPostSize(postEl) {
    pendingPostSizes.delete(postEl);
    postSizeObserver?.unobserve(postEl);
}

function retryPostSize(postEl) {
    if (!postEl.isConnected) {
        stopWatchingPostSize(postEl);
        return;
    }
    finalizePostSizes(postEl);
}

function watchPostSize(postEl) {
    if (pendingPostSizes.has(postEl)) return;
    pendingPostSizes.add(postEl);
    if (!postSizeObserver) {
        postSizeObserver = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (entry.isIntersecting) retryPostSize(entry.target);
                }
            },
            { rootMargin: '600px 0px' },
        );
    }
    postSizeObserver.observe(postEl);
    postEl.querySelectorAll('img').forEach((img) => {
        if (img.complete) return;
        const retry = () => retryPostSize(postEl);
        img.addEventListener('load', retry, { once: true });
        img.addEventListener('error', retry, { once: true });
    });
}

export function finalizePostSizes(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    const targets = [];
    if (typeof root.__finalizeSize === 'function') targets.push(root);
    root.querySelectorAll('.post').forEach((el) => {
        if (typeof el.__finalizeSize === 'function') targets.push(el);
    });
    if (targets.length === 0) return;
    // 画像の完了状態はこの処理の間は変わらないため、未完了の画像を含む対象を先にまとめて求める。
    const targetSet = new Set(targets);
    const unsettledTargets = new Set();
    root.querySelectorAll('img').forEach((img) => {
        if (img.complete) return;
        let node = img.parentElement;
        while (node) {
            if (targetSet.has(node)) unsettledTargets.add(node);
            if (node === root) break;
            node = node.parentElement;
        }
    });
    for (let i = targets.length - 1; i >= 0; i--) {
        const postEl = targets[i];
        if (!postSizeMeasurable(postEl)) {
            watchPostSize(postEl);
            continue;
        }
        const finalize = postEl.__finalizeSize;
        finalize();
        if (!unsettledTargets.has(postEl)) {
            delete postEl.__finalizeSize;
            stopWatchingPostSize(postEl);
        } else {
            watchPostSize(postEl);
        }
    }
}

function getPostingAccountId(container) {
    const selectedId = Number(container?.dataset.postAsUserId);
    if (Number.isInteger(selectedId) && selectedId > 0) return selectedId;
    return Number(getCurrentUser()?.id) || null;
}

function closePostAccountMenu(container) {
    const menu = container.querySelector('.post-account-menu');
    if (!menu) return;
    menu.classList.add('hidden');
    menu.innerHTML = '';
    container.querySelector('.post-account-selector')?.setAttribute('aria-expanded', 'false');
    if (container._postAccountMenuOutsideHandler) {
        document.removeEventListener('pointerdown', container._postAccountMenuOutsideHandler, true);
        delete container._postAccountMenuOutsideHandler;
    }
}

function setPostingAccount(container, account) {
    const accountId = Number(account?.id);
    if (!Number.isInteger(accountId) || accountId <= 0) return;
    const previousAccountId = Number(container?.dataset.postAsUserId);
    const accountChanged = !Number.isInteger(previousAccountId) || previousAccountId !== accountId;
    container.dataset.postAsUserId = String(accountId);
    container._postingAccount = account;
    const selector = container.querySelector('.post-account-selector');
    const icon = selector?.querySelector('.user-icon');
    if (icon) {
        icon.src = getUserIconUrl(account);
        icon.alt = t('composer.account_icon_alt', { name: account.name || t('composer.account_fallback') });
    }
    if (selector) {
        selector.title = t('post.posting_account', { name: account.name || t('composer.account_unknown') });
        selector.setAttribute('aria-label', selector.title);
    }
    const announcementButton = container.querySelector('.post-announcement-button');
    if (announcementButton && !getPostingGroup(container)) {
        announcementButton.hidden = !account.admin;
        announcementButton.classList.toggle('hidden', !account.admin);
        announcementButton.title = t('composer.announcement');
        announcementButton.setAttribute('aria-label', announcementButton.title);
    }
    if (accountChanged) {
        const postingAccountVersion = Number(container._postingAccountVersion || 0) + 1;
        container._postingAccountVersion = postingAccountVersion;
        void syncPostGroupDestinationsForPostingAccount(container, postingAccountVersion);
        if (container._composerDraftInitialized && isComposerDraftTarget(container)) {
            // 切り替え前の内容は前のアカウントの下書きへ残し、新しいアカウントの下書きを復元する。
            clearTimeout(container._composerDraftTimer);
            if (Number.isInteger(previousAccountId) && previousAccountId > 0) {
                const snapshot = composerDraftSnapshot(container);
                void saveComposerDraft(container, previousAccountId, snapshot)
                    .then(() => restoreComposerDraft(container, { clearWhenMissing: true }));
            } else {
                void restoreComposerDraft(container, { clearWhenMissing: true });
            }
        }
    }
}

async function openPostAccountMenu(container) {
    const menu = container.querySelector('.post-account-menu');
    const selector = container.querySelector('.post-account-selector');
    const form = container.querySelector('.post-form');
    if (!menu || !selector || !form) return;
    if (!menu.classList.contains('hidden')) {
        closePostAccountMenu(container);
        return;
    }

    menu.classList.remove('hidden');
    menu.innerHTML = '<div class="post-account-menu-loading"><span class="spinner" aria-label="' + t('composer.loading_accounts') + '"></span></div>';
    selector.setAttribute('aria-expanded', 'true');
    const outsideHandler = (event) => {
        if (!form.contains(event.target)) closePostAccountMenu(container);
    };
    container._postAccountMenuOutsideHandler = outsideHandler;
    document.addEventListener('pointerdown', outsideHandler, true);

    try {
        let accounts = getAccountList();
        if (accounts.length === 0) {
            accounts = await refreshAccountList();
            if (menu.classList.contains('hidden')) return;
        }
        if (accounts.length === 0 && getCurrentUser()) {
            accounts = [getCurrentUser()];
        }
        const selectedId = getPostingAccountId(container);
        if (accounts.length === 0) {
            menu.innerHTML = `<p class="post-account-menu-empty">${t('post.no_accounts_available')}</p>`;
            return;
        }

        menu.innerHTML = '';
        accounts.forEach((account) => {
            const accountId = Number(account.id);
            if (!Number.isInteger(accountId) || accountId <= 0) return;
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'post-account-menu-item';
            item.classList.toggle('active', accountId === selectedId);
            item.setAttribute('aria-pressed', String(accountId === selectedId));
            item.innerHTML = `
                <img src="${escapeHTML(getUserIconUrl(account))}" alt="" class="post-account-menu-icon">
                <span class="post-account-menu-user">
                    <strong>${getEmoji(escapeHTML(account.name || t('composer.account_unknown')))}</strong>
                    <small>${escapeHTML(getUserDisplayId(account))}</small>
                </span>
                ${account.is_imposter ? `<span class="settings-session-current">${t('post.imposter_badge')}</span>` : ''}
                ${accountId === selectedId ? `<span class="post-menu-check" aria-hidden="true">${ICONS.check}</span>` : ''}
            `;
            item.addEventListener('click', () => {
                setPostingAccount(container, account);
                closePostAccountMenu(container);
            });
            menu.appendChild(item);
        });
    } catch (error) {
        if (!menu.classList.contains('hidden')) {
            menu.innerHTML = `<p class="post-account-menu-empty">${t('post.accounts_load_failed')}</p>`;
        }
    }
}

export function createPostFormHTML(isModal = false) {
    const currentUser = getCurrentUser();
    return `
        <div class="post-form">
            <button type="button" class="post-account-selector" title="${t('composer.account', { name: escapeHTML(currentUser?.name || t('composer.account_unknown')) })}" aria-label="${t('composer.account', { name: escapeHTML(currentUser?.name || t('composer.account_unknown')) })}" aria-haspopup="menu" aria-expanded="false">
                <img src="${getUserIconUrl(currentUser)}" class="user-icon nui-avatar" alt="${t('composer.account_icon_alt', { name: escapeHTML(currentUser?.name || t('composer.account_fallback')) })}">
            </button>
            <div class="post-account-menu hidden" role="menu"></div>
            ${isModal ? '<button type="button" class="modal-close-btn" aria-label="' + t('common.close') + '">×</button>' : ''}
            <div class="form-content">
                <div id="reply-info" class="hidden" style="margin-bottom: 0.5rem; color: var(--secondary-text-color);"></div>
                <div class="markdown-textarea-editor post-content-editor"><textarea id="post-content" class="markdown-content-editor" rows="3" spellcheck="true" data-markdown-content-editor data-server-input-limit="post_content_length" placeholder="${t('composer.placeholder')}"></textarea><div class="markdown-editor-paint" aria-hidden="true"><div class="markdown-editor-placeholder"></div><div class="markdown-editor-preview hidden"></div><div class="markdown-editor-selection"></div><div class="markdown-editor-composition"></div><div class="markdown-editor-caret"></div></div></div>
                <div class="file-preview-container"></div>
                ${isModal ? '<div id="quoting-preview-container"></div>' : ''}
                <div class="post-form-actions">
                    <div class="post-form-tools-row">
                        <div class="post-attach-pill">
                            <button type="button" class="attachment-button" title="${t('composer.attach')}" aria-label="${t('composer.attach')}" aria-expanded="false">
                                ${ICONS.attachment}
                            </button>
                            <span class="post-attach-pill-reveal">
                                <button type="button" class="post-poll-button" title="${t('composer.poll')}" aria-label="${t('composer.poll')}" tabindex="-1">
                                    ${ICONS.poll}
                                </button>
                            </span>
                        </div>
                        <button type="button" class="emoji-pic-button" title="${t('composer.emoji')}" aria-label="${t('composer.emoji')}">
                            ${ICONS.emoji}
                        </button>
                        <div class="post-tools-right-group post-tools-right-start">
                            <button type="button" class="post-tool-btn post-announcement-button hidden" title="${t('composer.announcement')}" aria-label="${t('composer.announcement')}" aria-pressed="false">${ICONS.megaphone}</button>
                            <button type="button" class="post-tool-btn post-lock-button" title="${t('group.visibility.open')}" aria-label="${t('group.visibility.open')}" aria-pressed="false">
                                ${ICONS.lock}
                            </button>
                            <button type="button" class="post-tool-btn post-mask-button" title="${t('composer.mask')}" aria-label="${t('composer.mask')}" aria-haspopup="menu" aria-expanded="false">
                                ${ICONS.mask}
                            </button>
                            <button type="button" class="post-tool-btn post-reply-control-button" title="${t('composer.reply_control.everyone')}" aria-label="${t('composer.reply_control.everyone')}" aria-haspopup="menu" aria-expanded="false">${ICONS.reply_control}</button>
                            <button type="button" class="post-tool-btn post-schedule-button" title="${t('composer.schedule')}" aria-label="${t('composer.schedule')}" aria-haspopup="dialog" aria-expanded="false">${ICONS.schedule}</button>
                            <button type="button" class="post-tool-btn post-group-button" title="${t('composer.destination', { name: 'Nyaitter' })}" aria-label="${t('composer.destination', { name: 'Nyaitter' })}" aria-haspopup="menu" aria-expanded="false">${ICONS.group}</button>
                        </div>
                    </div>
                    <div class="post-form-submit-row">
                        <button id="post-submit-button" class="nui-button" data-nui="button">${t('composer.submit')}</button>
                    </div>
                    <input type="file" id="file-input" class="hidden" multiple>
                    <div id="emoji-picker" class="hidden"></div>
                    <div class="post-group-menu hidden" role="menu"></div>
                    <div class="post-reply-control-menu hidden" role="menu"></div>
                    <div class="post-mask-menu hidden" role="menu"></div>
                    <div class="post-schedule-menu hidden" role="dialog" aria-label="${t('composer.schedule.dialog')}"></div>
                    <div class="post-drafts-menu hidden" role="menu" aria-label="${t('composer.drafts')}"></div>
                </div>
            </div>
        </div>`;
}

function closePostScheduleMenu(container) {
    const menu = container?.querySelector('.post-schedule-menu');
    const button = container?.querySelector('.post-schedule-button');
    menu?.classList.add('hidden');
    button?.setAttribute('aria-expanded', 'false');
    if (container?._postScheduleOutsideHandler) {
        document.removeEventListener('pointerdown', container._postScheduleOutsideHandler, true);
        container._postScheduleOutsideHandler = null;
    }
}

function updatePostScheduleButton(container) {
    const button = container?.querySelector('.post-schedule-button');
    if (!button) return;
    const active = Boolean(container?._scheduledAt);
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    button.title = active
        ? t('post.scheduled_colon', { date: formatScheduledTimestamp(container._scheduledAt) })
        : t('composer.schedule');
    const submitButton = container?.querySelector('#post-submit-button');
    if (submitButton && !submitButton.disabled) {
        submitButton.textContent = active ? t('composer.schedule') : t('composer.submit');
    }
    updatePostLimitIndicator(container);
}

// ポストボタンのアウトラインに制限に対する使用割合を示し、
// 残りが1割以下になったらボタンの文字列を残り文字数へ変える。
function updatePostLimitIndicator(container) {
    const button = container?.querySelector('#post-submit-button');
    if (!button) return;
    const range = normalizeClientInputRange(getServerClientLimits()?.input?.post_content_length);
    if (!range?.max) return;
    const editor = container.querySelector('#post-content');
    const used = countEffectiveCharacters(editor ? getMarkdownEditorValue(editor) : '');
    const remaining = range.max - used;
    button.style.setProperty(
        '--post-limit-progress',
        String(Math.min(1, Math.max(0, used / range.max))),
    );
    button.classList.toggle('post-limit-over', remaining < 0);
    if (button.disabled) return;
    button.textContent = remaining <= range.max / 10
        ? String(remaining)
        : (container._scheduledAt ? t('composer.schedule') : t('composer.submit'));
}

function renderPostScheduleMenu(container) {
    const menu = container?.querySelector('.post-schedule-menu');
    if (!menu) return;
    const now = new Date();
    const defaultAbsolute = new Date(Math.ceil((now.getTime() + 10 * 60 * 1000) / 60000) * 60000);
    const localAbsolute = new Date(defaultAbsolute.getTime() - defaultAbsolute.getTimezoneOffset() * 60000)
        .toISOString().slice(0, 16);
    const currentSchedule = container?._scheduledAt
        ? formatScheduledTimestamp(container._scheduledAt)
        : null;
    menu.innerHTML = `
        <div class="post-schedule-header">
            <div class="post-schedule-heading">
                <span class="post-schedule-heading-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="3" y="5" width="18" height="16" rx="2"></rect>
                        <path d="M7 2v6m10-6v6M3 10h18"></path>
                        <path d="M12 13v4l3 1"></path>
                    </svg>
                </span>
                <span>
                    <strong>${t('composer.schedule')}</strong>
                    <small>${t('post.schedule_hint')}</small>
                </span>
            </div>
            ${currentSchedule ? `<div class="post-schedule-current">${t('post.schedule_set')} <strong>${escapeHTML(currentSchedule)}</strong></div>` : ''}
        </div>

        <div class="post-schedule-tabs" role="tablist" aria-label="${t('post.schedule_method_label')}">
            <button type="button" class="active" data-schedule-mode="relative" role="tab" aria-selected="true">${t('post.schedule_relative')}</button>
            <button type="button" data-schedule-mode="absolute" role="tab" aria-selected="false">${t('post.schedule_absolute')}</button>
        </div>

        <div class="post-schedule-panel" data-schedule-panel="relative">
            <label class="post-schedule-field">
                <span class="post-schedule-field-label">${t('post.schedule_until')}</span>
                <span class="post-schedule-relative-control">
                    <input type="number" min="1" step="1" value="10" data-schedule-relative-value>
                    <select data-schedule-relative-unit>
                        <option value="minute">${t('post.schedule_unit_minute')}</option>
                        <option value="hour">${t('post.schedule_unit_hour')}</option>
                        <option value="day">${t('post.schedule_unit_day')}</option>
                    </select>
                </span>
            </label>
        </div>
        <div class="post-schedule-panel hidden" data-schedule-panel="absolute">
            <label class="post-schedule-field">
                <span class="post-schedule-field-label">${t('post.schedule_datetime')}</span>
                <input type="datetime-local" value="${localAbsolute}" data-schedule-absolute>
            </label>
        </div>
        <div class="post-schedule-actions">
            <button type="button" class="post-schedule-clear">${t('post.schedule_clear')}</button>
            <button type="button" class="post-schedule-apply">${t('post.schedule_apply')}</button>
        </div>`;

    let mode = 'relative';
    const setMode = (nextMode) => {
        mode = nextMode === 'absolute' ? 'absolute' : 'relative';
        menu.querySelectorAll('[data-schedule-mode]').forEach((button) => {
            const selected = button.dataset.scheduleMode === mode;
            button.classList.toggle('active', selected);
            button.setAttribute('aria-selected', String(selected));
        });
        menu.querySelectorAll('[data-schedule-panel]').forEach((panel) => {
            panel.classList.toggle('hidden', panel.dataset.schedulePanel !== mode);
        });
    };
    menu.querySelectorAll('[data-schedule-mode]').forEach((button) => {
        button.addEventListener('click', () => setMode(button.dataset.scheduleMode));
    });
    menu.querySelector('.post-schedule-clear')?.addEventListener('click', () => {
        container._scheduledAt = null;
        updatePostScheduleButton(container);
        closePostScheduleMenu(container);
    });
    menu.querySelector('.post-schedule-apply')?.addEventListener('click', () => {
        let targetTime = null;
        if (mode === 'absolute') {
            const value = menu.querySelector('[data-schedule-absolute]')?.value;
            targetTime = value ? new Date(value).getTime() : NaN;
        } else {
            const amount = Number(menu.querySelector('[data-schedule-relative-value]')?.value);
            const unit = menu.querySelector('[data-schedule-relative-unit]')?.value || 'minute';
            const unitMs = unit === 'day' ? 86400000 : unit === 'hour' ? 3600000 : 60000;
            targetTime = Date.now() + amount * unitMs;
        }
        if (!Number.isFinite(targetTime) || targetTime <= Date.now()) {
            showAppAlert(t('post.schedule_future_required'));
            return;
        }
        container._scheduledAt = new Date(targetTime).toISOString();
        updatePostScheduleButton(container);
        closePostScheduleMenu(container);
    });
}

function togglePostScheduleMenu(container) {
    const menu = container?.querySelector('.post-schedule-menu');
    const button = container?.querySelector('.post-schedule-button');
    if (!menu || !button) return;
    closePostGroupMenu(container);
    closePostReplyControlMenu(container);
    closePostMaskMenu(container);
    closePostAccountMenu(container);
    closePostAttachPill(container);
    const willOpen = menu.classList.contains('hidden');
    if (!willOpen) {
        closePostScheduleMenu(container);
        return;
    }
    renderPostScheduleMenu(container);
    menu.classList.remove('hidden');
    button.setAttribute('aria-expanded', 'true');
    positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
    const handler = (event) => {
        if (menu.contains(event.target) || button.contains(event.target)) return;
        closePostScheduleMenu(container);
    };
    container._postScheduleOutsideHandler = handler;
    document.addEventListener('pointerdown', handler, true);
}

export function updatePostToolsOverflow(container) {
    if (!container) return;
    const actions = container.querySelector('.post-form-actions');
    const toolsRow = container.querySelector('.post-form-tools-row');
    const submitRow = container.querySelector('.post-form-submit-row');
    if (!actions || !toolsRow || !submitRow) return;

    const visibleToolButtons = Array.from(toolsRow.querySelectorAll('button:not(.hidden)'));
    let toolsRequiredWidth = 0;
    visibleToolButtons.forEach((btn) => {
        const w = Math.max(btn.getBoundingClientRect?.().width || btn.offsetWidth || 0, 36);
        toolsRequiredWidth += w + 6;
    });

    const submitBtn = submitRow.querySelector('#post-submit-button, #update-post-button');
    const submitRequiredWidth = Math.max(submitBtn?.getBoundingClientRect?.().width || submitBtn?.offsetWidth || 0, 72) + 8;
    const totalRequired = toolsRequiredWidth + submitRequiredWidth;

    const availableWidth = actions.clientWidth || container.clientWidth || 0;

    if (availableWidth > 0) {
        if (availableWidth < totalRequired) {
            actions.classList.add('post-form-stacked');
        } else if (availableWidth >= totalRequired + 10) {
            actions.classList.remove('post-form-stacked');
        }
    }
}

export function setupPostToolsOverflowObserver(container) {
    if (!container || container._postToolsResizeObserver) return;
    const actions = container.querySelector('.post-form-actions');
    if (!actions) return;

    const runUpdate = () => {
        window.requestAnimationFrame(() => updatePostToolsOverflow(container));
    };

    if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(() => {
            runUpdate();
        });
        observer.observe(actions);
        observer.observe(container);
        container._postToolsResizeObserver = observer;
    }

    window.addEventListener('resize', runUpdate);
    setTimeout(runUpdate, 0);
    setTimeout(runUpdate, 50);
    setTimeout(runUpdate, 150);
}

const REPLY_CONTROL_OPTIONS = [
    {
        id: 'everyone',
        title: t('post.reply_all_title'),
        description: t('post.reply_all_desc'),
        icon: ICONS.globe,
        buttonTitle: t('composer.reply_control.everyone'),
    },
    {
        id: 'following',
        title: t('post.reply_follow_mention_title'),
        description: t('post.reply_follow_mention_desc'),
        icon: ICONS.user_check,
        buttonTitle: t('post.reply_follow_mention_button'),
    },
    {
        id: 'mentioned',
        title: t('post.reply_mention_title'),
        description: t('post.reply_mention_desc'),
        icon: ICONS.mention,
        buttonTitle: t('post.reply_mention_button'),
    },
];

function getPostingReplyControl(container) {
    return container?._replyControl || 'everyone';
}

function setPostingReplyControl(container, control = 'everyone') {
    if (!container) return;
    const normalized = ['everyone', 'following', 'mentioned'].includes(control) ? control : 'everyone';
    container._replyControl = normalized;
    const button = container.querySelector('.post-reply-control-button');
    const option = REPLY_CONTROL_OPTIONS.find((opt) => opt.id === normalized) || REPLY_CONTROL_OPTIONS[0];
    if (button) {
        button.title = option.buttonTitle;
        button.setAttribute('aria-label', option.buttonTitle);
        button.classList.toggle('active', normalized !== 'everyone');
    }
}

function closePostReplyControlMenu(container) {
    const menu = container?.querySelector('.post-reply-control-menu');
    const button = container?.querySelector('.post-reply-control-button');
    menu?.classList.add('hidden');
    button?.setAttribute('aria-expanded', 'false');
    if (container?._postReplyControlMenuOutsideHandler) {
        document.removeEventListener('pointerdown', container._postReplyControlMenuOutsideHandler, true);
        container._postReplyControlMenuOutsideHandler = null;
    }
}

function bindPostReplyControlMenuOutsideHandler(container) {
    if (!container || container._postReplyControlMenuOutsideHandler) return;
    const handler = (event) => {
        const menu = container.querySelector('.post-reply-control-menu');
        const button = container.querySelector('.post-reply-control-button');
        if (!menu || menu.classList.contains('hidden') || menu.contains(event.target) || button?.contains(event.target)) return;
        closePostReplyControlMenu(container);
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    container._postReplyControlMenuOutsideHandler = handler;
    document.addEventListener('pointerdown', handler, true);
}

function renderPostReplyControlMenu(container) {
    const menu = container?.querySelector('.post-reply-control-menu');
    if (!menu) return;
    const current = getPostingReplyControl(container);
    menu.innerHTML = REPLY_CONTROL_OPTIONS.map((opt) => {
        const selected = opt.id === current;
        return `<button type="button" class="post-reply-control-menu-item ${selected ? 'active' : ''}" data-reply-control="${opt.id}" aria-pressed="${String(selected)}">
            <span class="post-reply-control-menu-icon" aria-hidden="true">${opt.icon}</span>
            <span class="post-reply-control-menu-copy">
                <strong>${escapeHTML(opt.title)}</strong>
                <small>${escapeHTML(opt.description)}</small>
            </span>
            ${selected ? `<span class="post-menu-check" aria-hidden="true">${ICONS.check}</span>` : ''}
        </button>`;
    }).join('');
    menu.querySelectorAll('[data-reply-control]').forEach((item) => item.addEventListener('click', () => {
        const control = item.dataset.replyControl;
        setPostingReplyControl(container, control);
        closePostReplyControlMenu(container);
    }));
}

function getMaskReason(container) {
    return typeof container?._maskReason === 'string' ? container._maskReason : '';
}

function setPostMaskActive(container, active) {
    const button = container?.querySelector('.post-mask-button');
    if (!button) return;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
}

function closePostMaskMenu(container) {
    const menu = container?.querySelector('.post-mask-menu');
    const button = container?.querySelector('.post-mask-button');
    menu?.classList.add('hidden');
    button?.setAttribute('aria-expanded', 'false');
    if (container?._postMaskMenuOutsideHandler) {
        document.removeEventListener('pointerdown', container._postMaskMenuOutsideHandler, true);
        container._postMaskMenuOutsideHandler = null;
    }
}

function bindPostMaskMenuOutsideHandler(container) {
    if (!container || container._postMaskMenuOutsideHandler) return;
    const handler = (event) => {
        const menu = container.querySelector('.post-mask-menu');
        const button = container.querySelector('.post-mask-button');
        if (!menu || menu.classList.contains('hidden') || menu.contains(event.target) || button?.contains(event.target)) return;
        closePostMaskMenu(container);
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    container._postMaskMenuOutsideHandler = handler;
    document.addEventListener('pointerdown', handler, true);
}

function renderPostMaskMenu(container) {
    const menu = container?.querySelector('.post-mask-menu');
    if (!menu) return;
    const active = container.querySelector('.post-mask-button')?.classList.contains('active') || false;
    menu.innerHTML = `
        <div class="post-mask-menu-row">
            <span class="post-mask-menu-label">${t('composer.mask')}</span>
            <label class="nui-toggle">
                <input type="checkbox" class="nui-toggle-input post-mask-toggle" role="switch" ${active ? 'checked' : ''}>
                <span class="nui-toggle-track" aria-hidden="true"><span class="nui-toggle-thumb"></span></span>
            </label>
        </div>
        <input type="text" class="post-mask-reason-input" maxlength="100" placeholder="${t('composer.mask_reason')}" value="${escapeHTML(getMaskReason(container))}" ${active ? '' : 'disabled'}>
    `;
    const toggle = menu.querySelector('.post-mask-toggle');
    const input = menu.querySelector('.post-mask-reason-input');
    toggle?.addEventListener('change', () => {
        setPostMaskActive(container, toggle.checked);
        if (input) {
            input.disabled = !toggle.checked;
            if (toggle.checked) input.focus();
        }
    });
    input?.addEventListener('input', () => {
        container._maskReason = input.value;
    });
}

function togglePostMaskMenu(container) {
    const menu = container?.querySelector('.post-mask-menu');
    const button = container?.querySelector('.post-mask-button');
    if (!menu || !button) return;
    closePostGroupMenu(container);
    closePostReplyControlMenu(container);
    closePostAccountMenu(container);
    closePostAttachPill(container);
    const willOpen = menu.classList.contains('hidden');
    if (willOpen) {
        renderPostMaskMenu(container);
        menu.classList.remove('hidden');
        button.setAttribute('aria-expanded', 'true');
        bindPostMaskMenuOutsideHandler(container);
        positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
        window.requestAnimationFrame(() => {
            positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
        });
    } else {
        closePostMaskMenu(container);
    }
}

function togglePostReplyControlMenu(container) {
    const menu = container?.querySelector('.post-reply-control-menu');
    const button = container?.querySelector('.post-reply-control-button');
    if (!menu || !button) return;
    closePostGroupMenu(container);
    closePostMaskMenu(container);
    closePostAccountMenu(container);
    closePostAttachPill(container);
    const willOpen = menu.classList.contains('hidden');
    if (willOpen) {
        renderPostReplyControlMenu(container);
        menu.classList.remove('hidden');
        button.setAttribute('aria-expanded', 'true');
        bindPostReplyControlMenuOutsideHandler(container);
        positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
        window.requestAnimationFrame(() => {
            positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
        });
    } else {
        closePostReplyControlMenu(container);
    }
}

function renderPostGroupMenuIcon(group) {
    const iconUrl = getGroupIconUrl(group);
    if (iconUrl) {
        return `<img src="${escapeHTML(iconUrl)}" alt="" class="post-group-menu-icon">`;
    }
    return `<span class="post-group-menu-icon post-group-menu-icon-fallback" aria-hidden="true">${ICONS.group}</span>`;
}

function renderNyaitterPostMenuIcon() {
    return '<img src="logo.png" alt="" class="post-group-menu-icon post-group-menu-nyaitter-logo">';
}

function getPostingGroup(container) {
    return container?._postingGroup || null;
}

export function setPostingGroup(container, group = null, { locked = false } = {}) {
    if (!container) return;
    container._postingGroup = group;
    container._postGroupLocked = locked;
    const destinationButton = container.querySelector('.post-group-button');
    const lockButton = container.querySelector('.post-lock-button');
    const announcementButton = container.querySelector('.post-announcement-button');
    const groupName = group?.name || 'Nyaitter';
    if (destinationButton) {
        destinationButton.disabled = locked;
        destinationButton.title = locked
            ? t('post.reply_group', { name: groupName })
            : t('post.posting_group', { name: groupName });
        destinationButton.setAttribute('aria-label', destinationButton.title);
        destinationButton.classList.toggle('active', Boolean(group));
    }
    if (lockButton) {
        lockButton.disabled = Boolean(group);
        lockButton.classList.toggle('hidden', Boolean(group));
        if (group) {
            lockButton.classList.remove('active');
            updatePostLockButton(lockButton);
        }
    }
    if (announcementButton) {
        const visible = group ? Boolean(group.canAnnounce) : Boolean(container?._postingAccount?.admin ?? getCurrentUser()?.admin);
        announcementButton.hidden = !visible;
        announcementButton.classList.toggle('hidden', !visible);
        announcementButton.title = group ? t('post.group_announcement') : t('composer.announcement');
        announcementButton.setAttribute('aria-label', announcementButton.title);
        announcementButton.classList.remove('active');
        announcementButton.setAttribute('aria-pressed', 'false');
    }
    const tools = container.querySelector('.post-form-tools-row');
    const rightGroup = tools?.querySelector('.post-tools-right-group');
    // 右寄せツール群は常にひとまとまりとして扱い、右寄せのままにする。
    rightGroup?.classList.add('post-tools-right-start');
    updatePostToolsOverflow(container);
}

function closePostGroupMenu(container) {
    const menu = container?.querySelector('.post-group-menu');
    const button = container?.querySelector('.post-group-button');
    menu?.classList.add('hidden');
    button?.setAttribute('aria-expanded', 'false');
    if (container?._postGroupMenuOutsideHandler) {
        document.removeEventListener('pointerdown', container._postGroupMenuOutsideHandler, true);
        container._postGroupMenuOutsideHandler = null;
    }
}

function bindPostGroupMenuOutsideHandler(container) {
    if (!container || container._postGroupMenuOutsideHandler) return;
    const handler = (event) => {
        const menu = container.querySelector('.post-group-menu');
        const button = container.querySelector('.post-group-button');
        if (!menu || menu.classList.contains('hidden') || menu.contains(event.target) || button?.contains(event.target)) return;
        closePostGroupMenu(container);
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    container._postGroupMenuOutsideHandler = handler;
    document.addEventListener('pointerdown', handler, true);
}

async function getPostingAccountGroups(container) {
    const data = await globalThis.NyaitterClientInstance.groups.listMine({ limit: 200 });
    return Array.isArray(data?.groups) ? data.groups : [];
}

async function applyPostGroupSelection(container, groupId, { timelineSyncVersion = null, postingAccountVersion = null } = {}) {
    const requestedAccountVersion = postingAccountVersion ?? Number(container?._postingAccountVersion || 0);
    const postingAccountId = getPostingAccountId(container);
    let data = null;
    let error = null;
    try {
        data = await globalThis.NyaitterClientInstance.groups.get(groupId, { postAsUserId: postingAccountId ?? undefined });
    } catch (e) {
        error = e;
    }
    if (error || !data?.group?.membership || data.group.membership.status !== 'active') {
        throw error || new Error(t('post.groups_check_failed'));
    }
    if (container?._postingAccountVersion !== requestedAccountVersion) return;
    if (timelineSyncVersion != null && container?._timelinePostingDestinationVersion !== timelineSyncVersion) return;
    const group = data.group;
    const role = (group.roles || []).find((candidate) => String(candidate.id) === String(group.membership.role_id));
    const permissions = role?.permissions || [];
    setPostingGroup(container, {
        id: group.id,
        name: group.name || t('nav.groups'),
        canAnnounce: Number(group.owner_id) === Number(getPostingAccountId(container))
            || permissions.includes('admin')
            || permissions.includes('announce'),
    }, { locked: Boolean(container?._postGroupLocked) });
}

function renderPostGroupMenu(container, groups) {
    const menu = container?.querySelector('.post-group-menu');
    if (!menu) return;
    const nyaitterItem = `<button type="button" class="post-group-menu-item ${!getPostingGroup(container) ? 'active' : ''}" data-group-id="" aria-pressed="${String(!getPostingGroup(container))}">${renderNyaitterPostMenuIcon()}<span class="post-group-menu-copy"><strong>Nyaitter</strong><small>${t('post.group_menu_normal')}</small></span>${!getPostingGroup(container) ? `<span class="post-menu-check" aria-hidden="true">${ICONS.check}</span>` : ''}</button>`;
    const groupItems = groups.map((group) => {
        const selected = String(group.id) === String(getPostingGroup(container)?.id);
        return `<button type="button" class="post-group-menu-item ${selected ? 'active' : ''}" data-group-id="${escapeHTML(String(group.id))}" aria-pressed="${String(selected)}">${renderPostGroupMenuIcon(group)}<span class="post-group-menu-copy"><strong>${escapeHTML(group.name || t('post.group_untitled'))}</strong><small>${t('post.group_menu_group_post')}</small></span>${selected ? `<span class="post-menu-check" aria-hidden="true">${ICONS.check}</span>` : ''}</button>`;
    }).join('');
    menu.innerHTML = `${nyaitterItem}${groupItems || `<p class="post-group-menu-empty">${t('post.no_groups_joined')}</p>`}`;
    menu.querySelectorAll('[data-group-id]').forEach((item) => item.addEventListener('click', async () => {
        try {
            container._timelinePostingDestinationVersion = Number(container._timelinePostingDestinationVersion || 0) + 1;
            const groupId = item.dataset.groupId;
            if (groupId) await applyPostGroupSelection(container, groupId);
            else setPostingGroup(container, null);
            closePostGroupMenu(container);
        } catch (error) {
            showAppAlert(error.message || t('post.group_select_failed'));
        }
    }));
}

async function syncPostGroupDestinationsForPostingAccount(container, postingAccountVersion) {
    if (!container || container._postGroupLocked) return;
    try {
        const groups = await getPostingAccountGroups(container);
        if (container._postingAccountVersion !== postingAccountVersion) return;
        container._postingAccountGroups = groups;
        const selectedGroup = getPostingGroup(container);
        if (selectedGroup && !groups.some((group) => String(group.id) === String(selectedGroup.id))) {
            setPostingGroup(container, null);
        } else if (selectedGroup) {
            try {
                await applyPostGroupSelection(container, selectedGroup.id, { postingAccountVersion });
            } catch (_) {
                if (container._postingAccountVersion === postingAccountVersion) setPostingGroup(container, null);
            }
        }
        if (!container.querySelector('.post-group-menu')?.classList.contains('hidden')) {
            renderPostGroupMenu(container, groups);
            const button = container.querySelector('.post-group-button');
            const menu = container.querySelector('.post-group-menu');
            if (menu && button) {
                positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
            }
        }
    } catch (_) {
        const menu = container.querySelector('.post-group-menu');
        if (container._postingAccountVersion === postingAccountVersion && menu && !menu.classList.contains('hidden')) {
            menu.innerHTML = `<p class="post-group-menu-empty">${t('post.groups_load_failed')}</p>`;
            const button = container.querySelector('.post-group-button');
            if (button) {
                positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
            }
        }
    }
}

export function syncPostFormDestinationWithTimeline(container, groupId = null, groupName = '') {
    if (!container || container._postGroupLocked) return;
    const timelineSyncVersion = Number(container._timelinePostingDestinationVersion || 0) + 1;
    container._timelinePostingDestinationVersion = timelineSyncVersion;
    if (!groupId) {
        setPostingGroup(container, null);
        return;
    }

    const postingAccountVersion = Number(container._postingAccountVersion || 0);
    setPostingGroup(container, {
        id: String(groupId),
        name: groupName || t('nav.groups'),
        canAnnounce: false,
    });
    void applyPostGroupSelection(container, groupId, { timelineSyncVersion, postingAccountVersion }).catch(() => {
        if (
            container._postingAccountVersion === postingAccountVersion
            && container._timelinePostingDestinationVersion === timelineSyncVersion
        ) {
            setPostingGroup(container, null);
        }
    });
}

async function openPostGroupMenu(container) {
    const menu = container?.querySelector('.post-group-menu');
    const button = container?.querySelector('.post-group-button');
    if (!menu || !button || container?._postGroupLocked) return;
    if (!menu.classList.contains('hidden')) {
        closePostGroupMenu(container);
        return;
    }
    closePostReplyControlMenu(container);
    closePostMaskMenu(container);
    closePostAccountMenu(container);
    closePostAttachPill(container);
    const postingAccountVersion = Number(container._postingAccountVersion || 0);
    menu.classList.remove('hidden');
    button.setAttribute('aria-expanded', 'true');
    bindPostGroupMenuOutsideHandler(container);
    menu.innerHTML = '<div class="post-group-menu-loading"><div class="spinner"></div></div>';
    positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
    try {
        const groups = await getPostingAccountGroups(container);
        if (container._postingAccountVersion !== postingAccountVersion || menu.classList.contains('hidden')) return;
        container._postingAccountGroups = groups;
        renderPostGroupMenu(container, groups);
        positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
        window.requestAnimationFrame(() => {
            positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
        });
    } catch (_) {
        if (container._postingAccountVersion === postingAccountVersion) {
            menu.innerHTML = `<p class="post-group-menu-empty">${t('post.groups_load_failed')}</p>`;
            positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
            window.requestAnimationFrame(() => {
                positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
            });
        }
    }
}

export function formatPollRemainingTime(expiresAt) {
    if (!expiresAt) return t('post.poll_no_expiry');
    const diff = new Date(expiresAt).getTime() - Date.now();
    if (diff <= 0) return t('post.poll_ended');
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    if (days > 0) return t('post.duration_days', { days });
    if (hours > 0) return t('post.duration_hours', { hours });
    return t('post.duration_minutes', { minutes: Math.max(1, minutes) });
}

export function renderPostPoll(parentContainer, poll, post = null, attachment = null) {
    if (!poll || !parentContainer) return;

    let pollContainer = parentContainer.querySelector(`.post-poll-container[data-poll-id="${poll.id}"]`);
    if (!pollContainer) {
        pollContainer = document.createElement('div');
        pollContainer.className = 'post-poll-container nui-card';
        pollContainer.dataset.nui = 'card';
        pollContainer.dataset.pollId = String(poll.id);
        pollContainer.addEventListener('click', (e) => {
            e.stopPropagation();
        });
        parentContainer.appendChild(pollContainer);
    }

    const currentUser = getCurrentUser();
    const isExpired = Boolean(poll.is_expired);
    const hasVoted = Boolean(poll.has_voted);
    const showResultsBeforeVoting = Boolean(poll.show_results_before_voting);
    const isViewingResults = Boolean(pollContainer._isViewingResults);

    // 結果表示モード条件:
    // 1. 期限終了
    // 2. 投票済み
    // 3. 未ログイン
    // 4. 結果閲覧可能 かつ 閲覧ボタンを押下
    const showResults = isExpired || hasVoted || !currentUser || isViewingResults;

    let html = `<div class="post-poll-title">${escapeHTML(poll.title || t('post.poll_fallback'))}</div>`;

    if (!showResults) {
        const inputType = poll.allow_multiple ? 'checkbox' : 'radio';
        const inputName = `poll_choice_${poll.id}_${Math.random().toString(36).slice(2, 7)}`;

        html += `<form class="post-poll-form">`;
        for (const opt of (poll.options || [])) {
            html += `
                <label class="post-poll-option-label">
                    <input type="${inputType}" name="${inputName}" value="${opt.id}" class="poll-option-input">
                    <span>${escapeHTML(opt.text)}</span>
                </label>
            `;
        }

        if (poll.allow_other) {
            html += `
                <div class="post-poll-other-wrapper">
                    <label class="post-poll-option-label">
                        <input type="${inputType}" name="${inputName}" value="-1" class="poll-option-input poll-other-radio">
                        <span>${t('post.poll_other')}</span>
                    </label>
                    <input type="text" class="post-poll-other-input nui-input hidden" placeholder="${t('post.poll_other_placeholder')}" maxlength="200">
                </div>
            `;
        }

        html += `
            <div class="post-poll-actions">
                <button type="submit" class="post-poll-vote-btn nui-button" data-nui="button" disabled>${t('post.poll_vote')}</button>
                ${showResultsBeforeVoting ? `<button type="button" class="post-poll-view-results-btn nui-button-secondary" data-nui="button-secondary">${t('post.poll_view_results')}</button>` : ''}
            </div>
        </form>`;
    } else {
        html += `<div class="post-poll-results">`;
        const myVotes = new Set((poll.my_votes || []).map(Number));

        for (const opt of (poll.options || [])) {
            const isMyVote = myVotes.has(Number(opt.id));
            const percent = Number(opt.percentage || 0);
            html += `
                <div class="post-poll-result-row ${isMyVote ? 'voted' : ''}">
                    <div class="post-poll-progress-fill" style="width: ${percent}%;"></div>
                    <div class="post-poll-result-content">
                        <div class="post-poll-result-text">
                            ${isMyVote ? '<span class="post-poll-result-badge"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg></span>' : ''}
                            <span>${escapeHTML(opt.text)}</span>
                        </div>
                        <div class="post-poll-result-percent">
                            ${percent}% <span style="font-size: 0.8rem; font-weight: normal; color: var(--secondary-text-color);">${t('post.poll_votes', { count: opt.votes_count || 0 })}</span>
                        </div>
                    </div>
                </div>
            `;
        }

        if (poll.allow_other && (poll.other_count > 0 || poll.other_votes?.length > 0)) {
            const isMyVote = myVotes.has(-1);
            const percent = Number(poll.other_percentage || 0);
            html += `
                <div class="post-poll-result-row ${isMyVote ? 'voted' : ''}">
                    <div class="post-poll-progress-fill" style="width: ${percent}%;"></div>
                    <div class="post-poll-result-content">
                        <div class="post-poll-result-text">
                            ${isMyVote ? '<span class="post-poll-result-badge"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg></span>' : ''}
                            <span>${t('post.poll_other')}</span>
                        </div>
                        <div class="post-poll-result-percent">
                            ${percent}% <span style="font-size: 0.8rem; font-weight: normal; color: var(--secondary-text-color);">${t('post.poll_votes', { count: poll.other_count || 0 })}</span>
                        </div>
                    </div>
                </div>
            `;

            if (poll.other_votes && poll.other_votes.length > 0) {
                html += `
                    <div class="post-poll-other-list">
                        <div class="post-poll-other-list-title">${t('post.poll_other_answers')}</div>
                        <div class="post-poll-other-items">
                            ${poll.other_votes.map((v) => `<div class="post-poll-other-item">${escapeHTML(v.text)}</div>`).join('')}
                        </div>
                    </div>
                `;
            }
        }

        html += `</div>`;
    }

    const totalVotes = poll.total_votes || 0;
    const totalVoters = poll.total_voters || 0;
    let expiryText = '';
    if (isExpired) {
        expiryText = t('post.poll_final_results');
    } else if (poll.expires_at) {
        expiryText = t('post.poll_time_left', { time: formatPollRemainingTime(poll.expires_at) });
    } else {
        expiryText = t('post.poll_no_expiry_suffix');
    }

    html += `
        <div class="post-poll-footer">
            <span>${t('post.poll_voters', { voters: totalVoters, votes: totalVotes })} ${expiryText}</span>
            ${showResults && !isExpired && !hasVoted && currentUser && isViewingResults ? `<button type="button" class="post-poll-back-to-vote-btn nui-button-secondary" data-nui="button-secondary">${t('post.poll_vote')}</button>` : ''}
        </div>
    `;

    pollContainer.innerHTML = html;

    // イベント設定
    if (!showResults) {
        const form = pollContainer.querySelector('.post-poll-form');
        const voteBtn = form?.querySelector('.post-poll-vote-btn');
        const otherRadio = form?.querySelector('.poll-other-radio');
        const otherInput = form?.querySelector('.post-poll-other-input');
        const viewResultsBtn = form?.querySelector('.post-poll-view-results-btn');

        const updateVoteButtonState = () => {
            const checkedInputs = Array.from(form.querySelectorAll('.poll-option-input:checked'));
            const isOtherChecked = otherRadio?.checked;
            const otherVal = otherInput?.value.trim() || '';

            if (isOtherChecked) {
                otherInput.classList.remove('hidden');
                voteBtn.disabled = checkedInputs.length === 0 || (checkedInputs.length === 1 && !otherVal);
            } else {
                if (otherInput) otherInput.classList.add('hidden');
                voteBtn.disabled = checkedInputs.length === 0;
            }
        };

        form.querySelectorAll('.poll-option-input').forEach((input) => {
            input.addEventListener('change', updateVoteButtonState);
        });
        otherInput?.addEventListener('input', updateVoteButtonState);

        viewResultsBtn?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            pollContainer._isViewingResults = true;
            renderPostPoll(parentContainer, poll, post, attachment);
        });

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!currentUser) return showAppAlert(t('post.poll_login_required'));

            const checkedInputs = Array.from(form.querySelectorAll('.poll-option-input:checked'));
            const selectedOptionIds = checkedInputs.map((i) => Number(i.value));
            const otherText = otherRadio?.checked ? otherInput?.value.trim() : null;

            if (selectedOptionIds.length === 0) return;

            voteBtn.disabled = true;
            voteBtn.textContent = t('post.sending');

            try {
                const data = await globalThis.NyaitterClientInstance.polls.vote(poll.id, {
                    optionIds: selectedOptionIds,
                    otherText,
                });
                const updatedPoll = data?.poll;
                if (updatedPoll) {
                    if (attachment) attachment.poll = updatedPoll;
                    pollContainer._isViewingResults = false;
                    renderPostPoll(parentContainer, updatedPoll, post, attachment);
                }
            } catch (err) {
                showAppAlert(t('post.poll_vote_failed', { message: err.message || t('post.unknown_error') }));
                voteBtn.disabled = false;
                voteBtn.textContent = t('post.poll_vote');
            }
        });
    } else {
        const backToVoteBtn = pollContainer.querySelector('.post-poll-back-to-vote-btn');
        backToVoteBtn?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            pollContainer._isViewingResults = false;
            renderPostPoll(parentContainer, poll, post, attachment);
        });
    }
}

// 投票アタッチメントの表示は、トレイでも本文への挿入でも同じ形にする。
function pollAttachmentCardHtml(poll) {
    let durationLabel = t('post.poll_no_expiry');
    if (poll.expires_at) {
        durationLabel = t('post.poll_expires', { date: new Date(poll.expires_at).toLocaleString() });
    }
    const metaTags = [
        `<span class="poll-preview-tag">${escapeHTML(durationLabel)}</span>`,
        poll.allow_multiple ? `<span class="poll-preview-tag">${t('post.poll_multiple')}</span>` : `<span class="poll-preview-tag">${t('post.poll_single')}</span>`,
        poll.allow_other ? `<span class="poll-preview-tag">${t('post.poll_other_allowed')}</span>` : '',
        poll.show_results_before_voting ? `<span class="poll-preview-tag">${t('post.poll_results_visible')}</span>` : `<span class="poll-preview-tag">${t('post.poll_results_after')}</span>`,
    ].filter(Boolean).join(' ');
    const options = Array.isArray(poll.options) ? poll.options : [];
    // 要素の間に空白を入れない。本文の編集領域は空白をそのまま表示するため、
    // 改行や字下げがあるとトレイ側の表示と高さがずれる。
    return `<span class="poll-attachment-preview-header"><span class="poll-attachment-preview-title">${escapeHTML(poll.title || t('post.poll_fallback'))}</span></span>`
        + `<span class="poll-attachment-preview-options">${options.map((opt, i) => `<span class="poll-attachment-preview-opt">${i + 1}. ${escapeHTML(typeof opt === 'string' ? opt : (opt.text || ''))}</span>`).join('')}${poll.allow_other ? `<span class="poll-attachment-preview-opt">${t('post.poll_other')}</span>` : ''}</span>`
        + `<span class="poll-attachment-preview-meta">${metaTags}</span>`;
}

export function renderPollAttachmentPreviews(container) {
    const previewContainer = container?.querySelector('.file-preview-container');
    if (!previewContainer) return;

    previewContainer.querySelectorAll('.poll-attachment-preview').forEach((el) => el.remove());

    for (const poll of container._attachedPolls || []) {
        const pollPreview = document.createElement('div');
        pollPreview.className = 'poll-attachment-preview nui-card';
        pollPreview.dataset.attachId = poll.id;
        pollPreview.draggable = true;
        previewContainer.appendChild(pollPreview);

        pollPreview.innerHTML = pollAttachmentCardHtml(poll);

        pollPreview.addEventListener('click', () => {
            if (attachTrayClickSuppressed()) return;
            openAttachSettings(pollPreview, {
                onEdit: () => openCreatePollModal(container, poll.id),
                onRemove: () => {
                    container._attachedPolls = (container._attachedPolls || []).filter((entry) => entry.id !== poll.id);
                    const editor = container.querySelector('#post-content');
                    if (editor) removeAttachElements(editor, poll.id);
                    renderPollAttachmentPreviews(container);
                    renderSelectedFilePreviews(container);
                },
            });
        });
    }

    wireComposerTrayHandlers(container, previewContainer);
    setupComposerTrayDrag(container, previewContainer);
    const editor = container.querySelector('#post-content');
    if (editor) syncAttachTray(container, editor);
    scheduleComposerDraftSave(container);
}

export function openCreatePollModal(container, pollId = null) {
    let existingModal = document.getElementById('create-poll-modal');
    if (existingModal) existingModal.remove();

    const modal = document.createElement('div');
    modal.id = 'create-poll-modal';
    modal.className = 'modal-overlay nui-modal-backdrop';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');

    const initialPoll = pollId
        ? (container._attachedPolls || []).find((poll) => poll.id === pollId) || null
        : null;
    const initialTitle = initialPoll?.title || '';
    let initialOptions = initialPoll?.options && initialPoll.options.length >= 2
        ? initialPoll.options.map((o) => o.text)
        : ['', ''];
    const initialAllowMultiple = initialPoll?.allow_multiple || false;
    const initialAllowOther = initialPoll?.allow_other || false;
    const initialShowResults = initialPoll?.show_results_before_voting ?? true;

    modal.innerHTML = `
        <div class="poll-modal-content nui-modal">
            <button type="button" class="modal-close-btn" id="poll-modal-close-btn">×</button>
            <div class="poll-modal-title nui-modal-title">${t('post.poll_create')}</div>
            
            <div class="poll-field-group">
                <label class="poll-field-label" for="poll-title-input">${t('post.poll_title_label')}</label>
                <input type="text" id="poll-title-input" class="poll-text-input nui-input" placeholder="${t('post.poll_title_placeholder')}" value="${escapeHTML(initialTitle)}">
            </div>

            <div class="poll-field-group">
                <label class="poll-field-label">${t('post.poll_options_label')}</label>
                <div class="poll-options-list" id="poll-options-list"></div>
                <button type="button" class="poll-add-option-btn" id="poll-add-option-btn">${t('post.poll_add_option')}</button>
            </div>

            <div class="poll-field-group">
                <label class="poll-field-label">${t('post.poll_duration_label')}</label>
                <div class="poll-duration-tabs">
                    <button type="button" class="poll-duration-tab-btn active" data-duration-tab="relative">${t('post.poll_duration_relative')}</button>
                    <button type="button" class="poll-duration-tab-btn" data-duration-tab="absolute">${t('post.schedule_absolute')}</button>
                    <button type="button" class="poll-duration-tab-btn" data-duration-tab="unlimited">${t('post.poll_unlimited')}</button>
                </div>
                <div id="poll-duration-relative" class="poll-duration-content">
                    <select id="poll-relative-select" class="poll-text-input nui-input">
                        <option value="1h">${t('post.duration_1h')}</option>
                        <option value="6h">${t('post.duration_6h')}</option>
                        <option value="12h">${t('post.duration_12h')}</option>
                        <option value="1d" selected>${t('post.duration_1d')}</option>
                        <option value="3d">${t('post.duration_3d')}</option>
                        <option value="7d">${t('post.duration_7d')}</option>
                    </select>
                </div>
                <div id="poll-duration-absolute" class="poll-duration-content hidden">
                    <input type="datetime-local" id="poll-datetime-input" class="poll-text-input nui-input">
                </div>
                <div id="poll-duration-unlimited" class="poll-duration-content hidden">
                    <p style="font-size: 0.85rem; color: var(--secondary-text-color); margin: 0.4rem 0;">${t('post.poll_unlimited_desc')}</p>
                </div>
            </div>

            <div class="poll-field-group">
                <label class="poll-field-label">${t('post.poll_settings_label')}</label>
                <label class="poll-checkbox-label">
                    <input type="checkbox" id="poll-allow-multiple" ${initialAllowMultiple ? 'checked' : ''}>
                    <span>${t('post.poll_allow_multiple')}</span>
                </label>
                <label class="poll-checkbox-label">
                    <input type="checkbox" id="poll-allow-other" ${initialAllowOther ? 'checked' : ''}>
                    <span>${t('post.poll_allow_other')}</span>
                </label>
                <label class="poll-checkbox-label">
                    <input type="checkbox" id="poll-show-results" ${initialShowResults ? 'checked' : ''}>
                    <span>${t('post.poll_show_results_before')}</span>
                </label>
            </div>

            <div class="poll-modal-actions">
                <button type="button" class="poll-btn-cancel nui-button-secondary" data-nui="button-secondary" id="poll-btn-cancel">${t('common.cancel')}</button>
                <button type="button" class="poll-btn-submit nui-button" data-nui="button" id="poll-btn-submit">${t('post.poll_add')}</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const optionsList = modal.querySelector('#poll-options-list');
    const addOptionBtn = modal.querySelector('#poll-add-option-btn');
    const titleInput = modal.querySelector('#poll-title-input');

    function renderOptions() {
        optionsList.innerHTML = '';
        initialOptions.forEach((optText, index) => {
            const row = document.createElement('div');
            row.className = 'poll-option-input-row';
            row.innerHTML = `
                <input type="text" class="poll-text-input poll-opt-input nui-input" placeholder="${t('post.poll_option_placeholder', { n: index + 1 })}" value="${escapeHTML(optText)}">
                ${initialOptions.length > 2 ? `<button type="button" class="poll-option-remove-btn" title="${t('post.delete')}">×</button>` : ''}
            `;
            row.querySelector('.poll-opt-input').addEventListener('input', (e) => {
                initialOptions[index] = e.target.value;
            });
            row.querySelector('.poll-option-remove-btn')?.addEventListener('click', () => {
                initialOptions.splice(index, 1);
                renderOptions();
            });
            optionsList.appendChild(row);
        });

        if (initialOptions.length >= 10) {
            addOptionBtn.classList.add('hidden');
        } else {
            addOptionBtn.classList.remove('hidden');
        }
    }

    renderOptions();

    addOptionBtn.addEventListener('click', () => {
        if (initialOptions.length < 10) {
            initialOptions.push('');
            renderOptions();
            const inputs = optionsList.querySelectorAll('.poll-opt-input');
            inputs[inputs.length - 1]?.focus();
        }
    });

    // 期限タブ切り替え
    let activeDurationTab = 'relative';
    const durationTabBtns = modal.querySelectorAll('.poll-duration-tab-btn');
    const durationContents = {
        relative: modal.querySelector('#poll-duration-relative'),
        absolute: modal.querySelector('#poll-duration-absolute'),
        unlimited: modal.querySelector('#poll-duration-unlimited'),
    };

    durationTabBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            activeDurationTab = btn.dataset.durationTab;
            durationTabBtns.forEach((b) => b.classList.toggle('active', b === btn));
            Object.keys(durationContents).forEach((key) => {
                durationContents[key].classList.toggle('hidden', key !== activeDurationTab);
            });
        });
    });

    // 初期の日時指定値を設定
    const dtInput = modal.querySelector('#poll-datetime-input');
    const defaultDate = new Date(Date.now() + 24 * 3600 * 1000);
    const tzOffset = defaultDate.getTimezoneOffset() * 60000;
    dtInput.value = new Date(defaultDate.getTime() - tzOffset).toISOString().slice(0, 16);

    const closeModal = () => modal.remove();
    modal.querySelector('#poll-modal-close-btn').addEventListener('click', closeModal);
    modal.querySelector('#poll-btn-cancel').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    // 投票追加ボタン押下
    modal.querySelector('#poll-btn-submit').addEventListener('click', () => {
        const title = titleInput.value.trim();
        const validOptions = initialOptions
            .map((t, idx) => ({ id: idx + 1, text: t.trim() }))
            .filter((o) => o.text.length > 0);

        if (validOptions.length < 2) {
            return showAppAlert(t('post.poll_options_required'));
        }

        let expiresAt = null;
        if (activeDurationTab === 'relative') {
            const relVal = modal.querySelector('#poll-relative-select').value;
            const now = Date.now();
            const durations = {
                '1h': 1 * 3600 * 1000,
                '6h': 6 * 3600 * 1000,
                '12h': 12 * 3600 * 1000,
                '1d': 24 * 3600 * 1000,
                '3d': 3 * 24 * 3600 * 1000,
                '7d': 7 * 24 * 3600 * 1000,
            };
            expiresAt = new Date(now + (durations[relVal] || durations['1d'])).toISOString();
        } else if (activeDurationTab === 'absolute') {
            const dtVal = dtInput.value;
            if (!dtVal) return showAppAlert(t('post.poll_deadline_required'));
            const targetDate = new Date(dtVal);
            if (targetDate.getTime() <= Date.now()) {
                return showAppAlert(t('post.poll_future_required'));
            }
            expiresAt = targetDate.toISOString();
        } else {
            expiresAt = null; // 無制限
        }

        const allowMultiple = modal.querySelector('#poll-allow-multiple').checked;
        const allowOther = modal.querySelector('#poll-allow-other').checked;
        const showResults = modal.querySelector('#poll-show-results').checked;

        const pollData = {
            title: title || t('post.poll_fallback'),
            options: validOptions,
            allow_multiple: allowMultiple,
            allow_other: allowOther,
            show_results_before_voting: showResults,
            expires_at: expiresAt,
        };

        if (initialPoll) {
            Object.assign(initialPoll, pollData);
        } else {
            if (!Array.isArray(container._attachedPolls)) container._attachedPolls = [];
            container._attachedPolls.push({
                id: generateComposerAttachmentId(container),
                ...pollData,
            });
        }

        renderPollAttachmentPreviews(container);
        closeModal();
    });
}

export function handleCtrlEnter(e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.ctrlKey && e.key === 'Enter') {
        e.target
            .closest('.post-form')
            ?.querySelector('button[id^="post-submit-button"]')
            ?.click();
    }
}

function setupComposerAttach(container, editor) {
    setMarkdownEditorAttachmentProvider(editor, createAttachProvider((id) => {
        const file = getSelectedFiles().find((entry) => entry._attachId === id);
        if (file) {
            return {
                type: attachFileType(file),
                name: file.name,
                url: getAttachFilePreviewUrl(file),
                mask: Boolean(file._nyaitterMask),
            };
        }
        const poll = (container._attachedPolls || []).find((entry) => entry.id === id);
        if (poll) {
            return { ...poll, type: 'poll' };
        }
        return null;
    }));
    const dropInsert = () => {
        if (!attachDragItem) return;
        const dragItem = attachDragItem;
        attachDragItem = null;
        // ドラッグ元のフォームが違うものや、既に外されたものは挿入しない。
        if (dragItem.source && dragItem.source !== container) return;
        if (dragItem.kind === 'new' && !getSelectedFiles().includes(dragItem.file)) return;
        if (dragItem.kind === 'poll' && !(container._attachedPolls || []).includes(dragItem.poll)) return;
        void insertAttachItem(container, editor, dragItem, {
            onInserted: () => renderSelectedFilePreviews(container),
        });
    };
    setMarkdownEditorAttachDropHandler(editor, dropInsert);
    editor.addEventListener('input', () => syncAttachTray(container, editor));
    editor.addEventListener('nyaitter-attach-dragstart', () => {
        closeAttachSettings();
        markAttachTrayDropTarget(container);
    });
    editor.addEventListener('nyaitter-attach-dragout', (event) => {
        // 本文の外へ持ち出したアタッチメントは、トレイの上で離したら本文から外す。
        const { id, clientX, clientY } = event.detail || {};
        if (!id) return;
        const tray = container.querySelector('.file-preview-container');
        const rect = tray?.getBoundingClientRect();
        if (!rect || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return;
        removeAttachElements(editor, id);
        renderSelectedFilePreviews(container);
        syncAttachTray(container, editor);
    });
    editor.addEventListener('nyaitter-attach-action', (event) => {
        const id = event.detail?.id || '';
        const block = event.detail?.block;
        if (!block) return;
        const file = getSelectedFiles().find((entry) => entry._attachId === id);
        if (file) {
            openAttachSettings(block, {
                masked: Boolean(file._nyaitterMask),
                onToggleMask: () => {
                    file._nyaitterMask = !file._nyaitterMask;
                    block.classList.toggle('is-masked', Boolean(file._nyaitterMask));
                    renderSelectedFilePreviews(container);
                },
                onRemove: () => {
                    removeAttachElements(editor, id);
                    removeComposerFile(container, file);
                    syncAttachTray(container, editor);
                },
            });
            return;
        }
        const poll = (container._attachedPolls || []).find((entry) => entry.id === id);
        if (!poll) return;
        openAttachSettings(block, {
            onRemove: () => {
                removeAttachElements(editor, id);
                container._attachedPolls = container._attachedPolls.filter((entry) => entry.id !== id);
                renderPollAttachmentPreviews(container);
                renderSelectedFilePreviews(container);
                syncAttachTray(container, editor);
            },
        });
    });
    syncAttachTray(container, editor);
}

function closePostAttachPill(container) {
    if (container) container._attachPillHoverOpened = false;
    if (container?._postAttachPillOutsideHandler) {
        document.removeEventListener('pointerdown', container._postAttachPillOutsideHandler, true);
        container._postAttachPillOutsideHandler = null;
    }
    const pill = container?.querySelector('.post-attach-pill');
    if (!pill) return;
    pill.classList.remove('expanded');
    const reveal = pill.querySelector('.post-attach-pill-reveal');
    if (reveal) reveal.style.width = '0px';
    pill.querySelector('.attachment-button')?.setAttribute('aria-expanded', 'false');
    const pollButton = pill.querySelector('.post-poll-button');
    if (pollButton) pollButton.tabIndex = -1;
}

function expandPostAttachPill(container) {
    const pill = container?.querySelector('.post-attach-pill');
    if (!pill || pill.classList.contains('expanded')) return;
    closePostGroupMenu(container);
    closePostReplyControlMenu(container);
    closePostMaskMenu(container);
    closePostScheduleMenu(container);
    closePostAccountMenu(container);
    pill.classList.add('expanded');
    const reveal = pill.querySelector('.post-attach-pill-reveal');
    const pollButton = pill.querySelector('.post-poll-button');
    if (reveal) reveal.style.width = `${pill.offsetWidth + (pollButton?.offsetWidth || 0)}px`;
    pill.querySelector('.attachment-button')?.setAttribute('aria-expanded', 'true');
    if (pollButton) pollButton.tabIndex = 0;
    if (!container._postAttachPillOutsideHandler) {
        const handler = (event) => {
            if (pill.contains(event.target)) return;
            closePostAttachPill(container);
        };
        container._postAttachPillOutsideHandler = handler;
        document.addEventListener('pointerdown', handler, true);
    }
}

function setupPostAttachPillHover(container) {
    const pill = container?.querySelector('.post-attach-pill');
    if (!pill) return;
    if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    let closeTimer = null;
    pill.addEventListener('pointerenter', (event) => {
        if (event.pointerType === 'touch') return;
        if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
        }
        if (!pill.classList.contains('expanded')) {
            expandPostAttachPill(container);
            container._attachPillHoverOpened = true;
        }
    });
    pill.addEventListener('pointerleave', (event) => {
        if (event.pointerType === 'touch') return;
        if (!container._attachPillHoverOpened) return;
        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
            closeTimer = null;
            closePostAttachPill(container);
        }, 300);
    });
}

export function attachPostFormListeners(container, onPostSuccess = null) {
    const currentUser = getCurrentUser();
    if (currentUser) setPostingAccount(container, currentUser);
    container.querySelector('.post-account-selector')?.addEventListener('click', () => {
        void openPostAccountMenu(container);
    });
    container.querySelector('.attachment-button')?.addEventListener('click', () => {
        const pill = container.querySelector('.post-attach-pill');
        if (pill && !pill.classList.contains('expanded')) {
            expandPostAttachPill(container);
            return;
        }
        if (pill && container._attachPillHoverOpened) {
            container._attachPillHoverOpened = false;
            return;
        }
        closePostAttachPill(container);
        container.querySelector('#file-input')?.click();
    });
    container.querySelector('.post-poll-button')?.addEventListener('click', () => {
        closePostAttachPill(container);
        openCreatePollModal(container);
    });
    setupPostAttachPillHover(container);
    container.querySelector('#file-input')?.addEventListener('change', (e) => {
        handleFileSelection(e, container);
    });
    container.querySelector('.post-mask-button')?.addEventListener('click', () => {
        handlePostMask(container);
    });
    container.querySelector('.post-lock-button')?.addEventListener('click', () => {
        handlePostLock(container);
    });
    container.querySelector('.post-announcement-button')?.addEventListener('click', () => {
        handlePostAnnouncement(container);
    });
    container.querySelector('.post-group-button')?.addEventListener('click', () => {
        void openPostGroupMenu(container);
    });
    container.querySelector('.post-reply-control-button')?.addEventListener('click', () => {
        togglePostReplyControlMenu(container);
    });
    container.querySelector('.post-schedule-button')?.addEventListener('click', () => {
        togglePostScheduleMenu(container);
    });
    setupPostToolsOverflowObserver(container);
    container.querySelector('#post-submit-button')?.addEventListener('click', () => {
        handlePostSubmit(container, onPostSuccess);
    });
    setupPostDraftButton(container);

    const editor = container.querySelector('#post-content');
    let ensureMarkdownEditor = null;
    if (editor) {
        const handleEditorPaste = (event) => {
            const clipboardFiles = [];
            const items = Array.from(event.clipboardData?.items || []);
            items.forEach((item, index) => {
                if (item.kind !== 'file') return;
                const file = item.getAsFile();
                if (!file) return;
                if (file.name) {
                    clipboardFiles.push(file);
                    return;
                }
                const extension = item.type.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'bin';
                clipboardFiles.push(new File(
                    [file],
                    `pasted-file-${Date.now()}-${index}.${extension}`,
                    { type: item.type },
                ));
            });
            if (clipboardFiles.length === 0) {
                Array.from(event.clipboardData?.files || []).forEach((file, index) => {
                    if (!file.name) {
                        const extension = file.type.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'bin';
                        clipboardFiles.push(new File(
                            [file],
                            `pasted-file-${Date.now()}-${index}.${extension}`,
                            { type: file.type },
                        ));
                        return;
                    }
                    clipboardFiles.push(file);
                });
            }

            if (clipboardFiles.length > 0) {
                void handleFileSelection(
                    { target: { files: clipboardFiles } },
                    container,
                );
            }
        };
        const draftTarget = isComposerDraftTarget(container);
        const bindEditorEvents = (target) => {
            target.addEventListener('keydown', handleCtrlEnter);
            target.addEventListener('paste', handleEditorPaste);
            target.addEventListener('input', () => updatePostLimitIndicator(container));
            if (draftTarget) {
                target.addEventListener('input', () => scheduleComposerDraftSave(container));
            }
        };
        bindEditorEvents(editor);
        updatePostLimitIndicator(container);
        if (draftTarget) {
            window.addEventListener('pagehide', () => {
                void saveComposerDraft(container);
            });
            container._composerDraftInitialized = true;
            void restoreComposerDraft(container).then(() => updatePostLimitIndicator(container));
        }
        // The textarea works as a plain textarea until the editor module
        // arrives; conversion replaces it, so events are bound again to the
        // converted element and focus is restored when the user is in it.
        let editorSetupPromise = null;
        let editorWantsFocus = false;
        ensureMarkdownEditor = () => {
            if (!editorSetupPromise) {
                editorSetupPromise = loadMarkdownEditor().then(() => {
                    if (!editor.isConnected) return;
                    const hadFocus = editorWantsFocus
                        && (document.activeElement === editor || document.activeElement === document.body);
                    const attached = attachMarkdownContentEditor(editor) || editor;
                    if (attached !== editor) bindEditorEvents(attached);
                    setupMarkdownEditorPreviewButton(container, attached);
                    setupComposerAttach(container, attached);
                    updatePostLimitIndicator(container);
                    if (hadFocus) attached.focus();
                });
            }
            return editorSetupPromise;
        };
        if (markdownEditorModule) {
            void ensureMarkdownEditor();
        } else {
            editor.addEventListener('focus', () => {
                editorWantsFocus = true;
                void ensureMarkdownEditor();
            });
            editor.addEventListener('pointerdown', () => {
                editorWantsFocus = true;
                void ensureMarkdownEditor();
            });
        }
    }

    const emojiButton = container.querySelector('.emoji-pic-button');
    if (emojiButton) {
        let pickerInstance = null;
        let pickerLoading = false;
        emojiButton.addEventListener('click', async (event) => {
            event.stopPropagation();
            const existingPicker = container.querySelector('#emoji-picker');
            if (existingPicker && !existingPicker.classList.contains('hidden')) {
                existingPicker.classList.add('hidden');
                return;
            }
            if (existingPicker && pickerInstance) {
                existingPicker.classList.remove('hidden');
                return;
            }
            if (pickerLoading) return;
            pickerLoading = true;
            try {
                pickerInstance = await emoji_picker_create({
                    triggerButton: emojiButton,
                    onEmojiSelect: (value) => {
                        const targetEditor = container.querySelector('#post-content');
                        if (targetEditor && value) {
                            insertMarkdownEditorText(targetEditor, value);
                        }
                        container.querySelector('#emoji-picker')?.classList.add('hidden');
                    },
                    onClickOutside: () => {
                        container.querySelector('#emoji-picker')?.classList.add('hidden');
                    },
                });
                const pickerPlaceholder = container.querySelector('#emoji-picker');
                if (pickerPlaceholder) {
                    pickerPlaceholder.replaceWith(pickerInstance);
                    pickerInstance.classList.remove('hidden');
                } else {
                    container.querySelector('.post-form-actions')?.appendChild(pickerInstance);
                }
            } catch (error) {
                console.error('絵文字ピッカーの初期化に失敗しました:', error);
            } finally {
                pickerLoading = false;
            }
        });
    }
    return ensureMarkdownEditor;
}

// --- 新規投稿の下書き ---
// 作成中の内容をアカウントごとにローカルへ残し、画面を離れて戻っても復元できるようにする。
// 対象は新規投稿のコンポーザーだけ。返信や引用のモーダルと投稿の編集は対象外。
const COMPOSER_DRAFT_KEY_PREFIX = 'nyaitter-composer-draft:';
let composerDraftRestoring = false;

function composerDraftKey(accountId) {
    return `${COMPOSER_DRAFT_KEY_PREFIX}${accountId}`;
}

function isComposerDraftTarget(container) {
    if (!container || container.closest('.modal-overlay')) return false;
    if (!container.classList.contains('post-form-container')) return false;
    return Boolean(container.querySelector('#post-content'));
}

function scheduleComposerDraftSave(container) {
    if (composerDraftRestoring || !isComposerDraftTarget(container)) return;
    clearTimeout(container._composerDraftTimer);
    container._composerDraftTimer = setTimeout(() => {
        void saveComposerDraft(container);
    }, 300);
}

function composerDraftSnapshot(container) {
    const editor = container.querySelector('#post-content');
    return {
        content: editor ? getMarkdownEditorValue(editor) : '',
        files: [...getSelectedFiles()],
        polls: (container._attachedPolls || []).map((poll) => ({ ...poll })),
    };
}

// 添付はアップロード済みのキーで表し、下書きからそのまま戻せるようにする。
async function serializeComposerDraftFiles(state, accountId, { retryFailed = false } = {}) {
    const files = [];
    let skipped = 0;
    for (const file of state.files) {
        // 先行アップロード済みのキーで復元する。まだならここで上げる。
        // アップロードに失敗した直後は、下書き保存のたびに再試行しない。
        if (!retryFailed && !file._attachKey && file._attachKeyFailedAt && Date.now() - file._attachKeyFailedAt < 30000) {
            skipped += 1;
            continue;
        }
        try {
            await ensureFileAttachKey(file, accountId);
        } catch (_) {
            skipped += 1;
            continue;
        }
        if (!file._attachKey || !file._attachId) {
            skipped += 1;
            continue;
        }
        files.push({
            id: file._attachId,
            key: file._attachKey,
            name: file.name,
            type: file.type,
            mask: Boolean(file._nyaitterMask),
            ...(Number.isInteger(file._attachWidth) && file._attachWidth > 0 ? { width: file._attachWidth } : {}),
            ...(Number.isInteger(file._attachHeight) && file._attachHeight > 0 ? { height: file._attachHeight } : {}),
        });
    }
    return { files, skipped };
}

async function saveComposerDraft(container, accountId = getPostingAccountId(container), snapshot = null) {
    if (!isComposerDraftTarget(container) || !accountId) return;
    const state = snapshot || composerDraftSnapshot(container);
    const { files } = await serializeComposerDraftFiles(state, accountId);
    if (!state.content && files.length === 0 && state.polls.length === 0) {
        localStorage.removeItem(composerDraftKey(accountId));
        return;
    }
    try {
        localStorage.setItem(composerDraftKey(accountId), JSON.stringify({
            content: state.content,
            files,
            polls: state.polls,
        }));
    } catch (_) {}
}

function clearComposerDraft(container) {
    if (!isComposerDraftTarget(container)) return;
    const accountId = getPostingAccountId(container);
    if (!accountId) return;
    clearTimeout(container._composerDraftTimer);
    localStorage.removeItem(composerDraftKey(accountId));
}

function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('read failed'));
        reader.readAsDataURL(blob);
    });
}

function stripUnresolvedAttachElements(content, validIds) {
    let next = content;
    for (const id of findAttachReferences(content)) {
        if (validIds.has(id)) continue;
        const pattern = createAttachElementRegex();
        next = next.replace(pattern, (match, name, attachId) =>
            resolveStandaloneTagName(name) === 'attach' && attachId === id ? '' : match);
    }
    return next;
}

async function restoreComposerDraft(container, { clearWhenMissing = false } = {}) {
    if (!isComposerDraftTarget(container)) return;
    const accountId = getPostingAccountId(container);
    if (!accountId) return;
    let draft = null;
    try {
        draft = JSON.parse(localStorage.getItem(composerDraftKey(accountId)) || 'null');
    } catch (_) {
        draft = null;
    }
    if (!draft) {
        if (clearWhenMissing) {
            composerDraftRestoring = true;
            try {
                const editor = container.querySelector('#post-content');
                setSelectedFiles([]);
                container._attachedPolls = [];
                if (editor) setMarkdownEditorValue(editor, '');
                renderSelectedFilePreviews(container);
            } finally {
                composerDraftRestoring = false;
            }
        }
        return;
    }
    await applyComposerDraft(container, draft, accountId);
}

// 保存済みの下書きデータ（本文・添付・投票）をコンポーザーへ戻す。
async function applyComposerDraft(container, draft, accountId = getPostingAccountId(container)) {
    composerDraftRestoring = true;
    try {
        const restoredFiles = [];
        for (const entry of draft.files || []) {
            if (!entry?.key || !entry?.id) continue;
            try {
                const response = await fetch(globalThis.NyaitterClientConfig.userFileUrl(entry.key));
                if (!response.ok) continue;
                const blob = await response.blob();
                const file = new File([blob], entry.name || 'file', { type: entry.type || blob.type });
                file._attachId = entry.id;
                file._attachKey = entry.key;
                file._attachUserId = accountId;
                if (Number.isInteger(entry.width) && entry.width > 0) file._attachWidth = entry.width;
                if (Number.isInteger(entry.height) && entry.height > 0) file._attachHeight = entry.height;
                file._nyaitterMask = Boolean(entry.mask);
                if (file.type.startsWith('image/')) {
                    file._previewDataUrl = await blobToDataUrl(blob);
                }
                restoredFiles.push(file);
            } catch (_) {
                continue;
            }
        }
        const restoredPolls = Array.isArray(draft.polls)
            ? draft.polls.filter((poll) => poll && poll.id)
            : [];
        const validIds = new Set([
            ...restoredFiles.map((file) => file._attachId),
            ...restoredPolls.map((poll) => poll.id),
        ]);
        // 参照できなかったアタッチメントの要素は本文に残さない。
        const content = stripUnresolvedAttachElements(String(draft.content || ''), validIds);
        setSelectedFiles(restoredFiles);
        container._attachedPolls = restoredPolls;
        const editor = container.querySelector('#post-content');
        if (editor) setMarkdownEditorValue(editor, content);
        const fileInput = container.querySelector('#file-input');
        if (fileInput && typeof DataTransfer !== 'undefined') {
            const list = new DataTransfer();
            restoredFiles.forEach((file) => list.items.add(file));
            fileInput.files = list.files;
        }
        renderSelectedFilePreviews(container);
    } finally {
        composerDraftRestoring = false;
    }
}

// --- 下書きの一覧 ---
// 投稿ボタンの右クリックか長押しで、作成中の内容を下書きとして残す。
// 空のときの同じ操作では、残した下書きの一覧から選んで戻せる。
const POST_DRAFTS_KEY_PREFIX = 'nyaitter-composer-drafts:';

function postDraftsKey(accountId) {
    return `${POST_DRAFTS_KEY_PREFIX}${accountId}`;
}

function isPostDraftListTarget(container) {
    if (!container || container.closest('.modal-overlay')) return false;
    return Boolean(container.querySelector('#post-content') && container.querySelector('#post-submit-button'));
}

function readPostDrafts(accountId) {
    try {
        const parsed = JSON.parse(localStorage.getItem(postDraftsKey(accountId)) || 'null');
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((draft) => draft && typeof draft.id === 'string' && draft.id);
    } catch (_) {
        return [];
    }
}

function writePostDrafts(accountId, drafts) {
    try {
        localStorage.setItem(postDraftsKey(accountId), JSON.stringify(drafts));
        return true;
    } catch (_) {
        return false;
    }
}

// 下書きが参照している添付は、コンポーザー側の片付けで消さない。
function isFileKeyInPostDrafts(key, accountId) {
    if (!key || !accountId) return false;
    return readPostDrafts(accountId).some((draft) => (draft.files || []).some((file) => file.key === key));
}

function hasComposerInput(container) {
    const state = composerDraftSnapshot(container);
    return Boolean(state.content) || state.files.length > 0 || state.polls.length > 0;
}

// 下書きへ移した内容はコンポーザーから消す。添付の実ファイルは下書きが参照するため、
// 状態を空にするだけで削除はしない。自動保存の書きかけも消し、再読み込みで戻らないようにする。
function clearComposerAfterPostDraftSave(container) {
    const editor = container.querySelector('#post-content');
    composerDraftRestoring = true;
    try {
        for (const file of getSelectedFiles()) revokeFilePreviewUrl(file);
        setSelectedFiles([]);
        container._attachedPolls = [];
        if (editor) setMarkdownEditorValue(editor, '');
        const fileInput = container.querySelector('#file-input');
        if (fileInput && typeof DataTransfer !== 'undefined') {
            fileInput.files = new DataTransfer().files;
        }
        renderSelectedFilePreviews(container);
    } finally {
        composerDraftRestoring = false;
    }
    clearComposerDraft(container);
    updatePostLimitIndicator(container);
}

async function savePostDraftFromComposer(container) {
    const accountId = getPostingAccountId(container);
    if (!accountId) return;
    const state = composerDraftSnapshot(container);
    if (!state.content && state.files.length === 0 && state.polls.length === 0) return;
    const { files, skipped } = await serializeComposerDraftFiles(state, accountId, { retryFailed: true });
    if (skipped > 0) {
        showAppAlert(t('composer.draft_save_failed'));
        return;
    }
    const drafts = readPostDrafts(accountId);
    const draft = {
        id: createAttachmentId(new Set(drafts.map((entry) => entry.id))),
        savedAt: Date.now(),
        content: state.content,
        files,
        polls: state.polls,
    };
    if (!writePostDrafts(accountId, [draft, ...drafts])) {
        showAppAlert(t('composer.draft_save_failed'));
        return;
    }
    clearComposerAfterPostDraftSave(container);
    showToast(t('composer.draft_saved'));
}

function formatPostDraftDate(savedAt) {
    const date = new Date(savedAt);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function postDraftSummary(draft) {
    for (const line of String(draft.content || '').split('\n')) {
        const text = line.replace(createAttachElementRegex(), '').trim();
        if (text) return text;
    }
    return draft.files?.[0]?.name || '';
}

function closePostDraftsMenu(container) {
    const menu = container?.querySelector('.post-drafts-menu');
    if (!menu) return;
    menu.classList.add('hidden');
    container?.querySelector('#post-submit-button')?.setAttribute('aria-expanded', 'false');
    if (container?._postDraftsOutsideHandler) {
        document.removeEventListener('pointerdown', container._postDraftsOutsideHandler, true);
        container._postDraftsOutsideHandler = null;
    }
}

function renderPostDraftsMenu(container, drafts) {
    const menu = container?.querySelector('.post-drafts-menu');
    if (!menu) return;
    if (drafts.length === 0) {
        menu.innerHTML = `<p class="post-drafts-menu-empty">${t('composer.drafts_empty')}</p>`;
        return;
    }
    menu.innerHTML = drafts.map((draft) => {
        const summary = postDraftSummary(draft);
        return `<button type="button" class="post-drafts-menu-item" data-draft-id="${escapeHTML(draft.id)}">
            <span class="post-drafts-menu-date">${escapeHTML(formatPostDraftDate(draft.savedAt))}</span>
            ${summary ? `<span class="post-drafts-menu-summary">${escapeHTML(summary)}</span>` : ''}
        </button>`;
    }).join('');
    menu.querySelectorAll('[data-draft-id]').forEach((item) => {
        item.addEventListener('click', () => {
            void restorePostDraft(container, item.dataset.draftId);
        });
    });
}

function positionPostDraftsMenu(menu, x, y) {
    const zoom = getPageZoom() || 1;
    const rect = menu.getBoundingClientRect();
    const menuWidth = rect.width || 0;
    const menuHeight = rect.height || 0;
    // 固定ヘッダーの裏に回らないよう、上に開くとヘッダーへ食い込む場合は下に開く。
    let headerBottom = 8;
    for (const headerEl of document.querySelectorAll('#page-header, .timeline-tabs-sticky-container')) {
        const headerRect = headerEl.getBoundingClientRect();
        if (headerRect.height > 0) headerBottom = Math.max(headerBottom, headerRect.bottom);
    }
    let left = x - 12;
    let top = y - menuHeight - 10;
    if (top < headerBottom) top = y + 18;
    left = Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8));
    top = Math.max(8, Math.min(top, window.innerHeight - menuHeight - 8));
    menu.style.left = `${left / zoom}px`;
    menu.style.top = `${top / zoom}px`;
}

function openPostDraftsMenu(container, x, y) {
    const menu = container?.querySelector('.post-drafts-menu');
    const button = container?.querySelector('#post-submit-button');
    if (!menu) return;
    if (!menu.classList.contains('hidden')) {
        closePostDraftsMenu(container);
        return;
    }
    closePostGroupMenu(container);
    closePostReplyControlMenu(container);
    closePostMaskMenu(container);
    closePostAccountMenu(container);
    closePostScheduleMenu(container);
    closePostAttachPill(container);
    const accountId = getPostingAccountId(container);
    renderPostDraftsMenu(container, accountId ? readPostDrafts(accountId) : []);
    menu.classList.remove('hidden');
    button?.setAttribute('aria-expanded', 'true');
    positionPostDraftsMenu(menu, x, y);
    const handler = (event) => {
        if (menu.contains(event.target) || button?.contains(event.target)) return;
        closePostDraftsMenu(container);
    };
    container._postDraftsOutsideHandler = handler;
    document.addEventListener('pointerdown', handler, true);
}

async function restorePostDraft(container, draftId) {
    const accountId = getPostingAccountId(container);
    if (!accountId) return;
    const drafts = readPostDrafts(accountId);
    const draft = drafts.find((entry) => entry.id === draftId);
    closePostDraftsMenu(container);
    if (!draft) return;
    writePostDrafts(accountId, drafts.filter((entry) => entry.id !== draftId));
    await applyComposerDraft(container, draft, accountId);
    updatePostLimitIndicator(container);
    void saveComposerDraft(container);
}

function setupPostDraftButton(container) {
    const button = container?.querySelector('#post-submit-button');
    if (!button || !isPostDraftListTarget(container)) return;
    const runAction = (x, y) => {
        container._postDraftActionAt = Date.now();
        if (hasComposerInput(container)) {
            void savePostDraftFromComposer(container);
        } else {
            openPostDraftsMenu(container, x, y);
        }
    };
    button.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        // 長押しと右クリックが重なった場合は、先に動いた方だけを扱う。
        if (Date.now() - (container._postDraftActionAt || 0) < 500) return;
        runAction(event.clientX, event.clientY);
    });
    button.addEventListener('pointerdown', (event) => {
        if (event.button !== undefined && event.button !== 0) return;
        const startX = event.clientX;
        const startY = event.clientY;
        const cleanup = () => {
            clearTimeout(timer);
            document.removeEventListener('pointermove', onMove, true);
            document.removeEventListener('pointerup', onUp, true);
            document.removeEventListener('pointercancel', onUp, true);
        };
        const onMove = (moveEvent) => {
            if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) > 10) cleanup();
        };
        const onUp = () => cleanup();
        const timer = setTimeout(() => {
            cleanup();
            if (Date.now() - (container._postDraftActionAt || 0) < 500) return;
            container._postDraftSuppressClickUntil = Date.now() + 600;
            runAction(startX, startY);
        }, 380);
        document.addEventListener('pointermove', onMove, true);
        document.addEventListener('pointerup', onUp, true);
        document.addEventListener('pointercancel', onUp, true);
    });
    // 長押しの直後に届くクリックは投稿として扱わない。
    container.addEventListener('click', (event) => {
        if (Date.now() < (container._postDraftSuppressClickUntil || 0) && button.contains(event.target)) {
            event.preventDefault();
            event.stopPropagation();
        }
    }, true);
}

// --- アタッチメントの本文挿入 ---

// ドラッグ中のトレイアイテム。ドラッグが終わるたびに必ず空へ戻す。
// { kind: 'new', file, source } / { kind: 'existing', attachment, source } / { kind: 'poll', poll, source }
let attachDragItem = null;

document.addEventListener('dragend', () => { attachDragItem = null; });
window.addEventListener('hashchange', () => { attachDragItem = null; });

function clearAttachDragItem() {
    attachDragItem = null;
}

function revokeFilePreviewUrl(file) {
    if (file?._previewUrl) {
        URL.revokeObjectURL(file._previewUrl);
        file._previewUrl = null;
    }
}

// 長押しドラッグの直後に届くクリックは、メニュー表示として扱わない。
let attachTraySuppressClickUntil = 0;

function attachTrayClickSuppressed() {
    return Date.now() < attachTraySuppressClickUntil;
}

function suppressAttachTrayClick() {
    attachTraySuppressClickUntil = Date.now() + 600;
}

function attachElementSource(id) {
    return `[attach=${id} /]`;
}

const attachTrayDragWired = new WeakSet();

// トレイの並べ替えと、長押しからのポインタドラッグを担う。
// マウスの本文へのドラッグは既存の HTML5 ドラッグが担い、ここでは壊さない。
function setupAttachTrayDrag(containerEl, { getEditor, resolveDragItem, commitOrder, restoreOrder }) {
    if (!containerEl || attachTrayDragWired.has(containerEl)) return;
    attachTrayDragWired.add(containerEl);
    containerEl.classList.add('attach-drag-tray');
    const itemSelector = '.file-preview-item, .poll-attachment-preview';
    const findItem = (target) => {
        const item = target instanceof Element ? target.closest(itemSelector) : null;
        return item && containerEl.contains(item) ? item : null;
    };
    const domOrderIds = () => Array.from(containerEl.querySelectorAll(itemSelector))
        .map((el) => el.dataset.attachId || '')
        .filter(Boolean);
    const pointInRect = (rect, x, y) => Boolean(rect) && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    const moveItemBeside = (dragEl, overEl, clientX) => {
        if (!overEl || overEl === dragEl) return;
        const rect = overEl.getBoundingClientRect();
        const before = clientX < rect.left + rect.width / 2;
        if (before) {
            if (overEl.previousElementSibling !== dragEl) containerEl.insertBefore(dragEl, overEl);
        } else if (overEl.nextElementSibling !== dragEl) {
            containerEl.insertBefore(dragEl, overEl.nextElementSibling);
        }
    };

    // HTML5 ドラッグでの並べ替え。
    let html5DragEl = null;
    let html5Dropped = false;
    containerEl.addEventListener('dragstart', (e) => {
        html5DragEl = findItem(e.target);
        html5Dropped = false;
    });
    containerEl.addEventListener('dragover', (e) => {
        if (!html5DragEl) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        moveItemBeside(html5DragEl, findItem(e.target), e.clientX);
    });
    containerEl.addEventListener('drop', (e) => {
        if (!html5DragEl) return;
        e.preventDefault();
        html5Dropped = true;
        commitOrder(domOrderIds());
    });
    document.addEventListener('dragend', () => {
        if (html5DragEl && !html5Dropped) restoreOrder();
        html5DragEl = null;
        html5Dropped = false;
    });

    // 長押しを移動開始に使うため、ブラウザ側のメニューは出さない。
    containerEl.addEventListener('contextmenu', (e) => {
        if (findItem(e.target)) e.preventDefault();
    });

    // 長押しからのポインタドラッグ。本文への挿入と並べ替えに使う。
    let watch = null;
    function cancelWatch() {
        if (!watch) return;
        clearTimeout(watch.timer);
        document.removeEventListener('pointermove', onPointerMove, true);
        document.removeEventListener('pointerup', onPointerUp, true);
        document.removeEventListener('pointercancel', onPointerUp, true);
        watch.ghost?.remove();
        watch.itemEl.classList.remove('is-drag-source');
        watch.itemEl.draggable = true;
        watch = null;
    }
    function positionGhost(x, y) {
        if (!watch?.ghost) return;
        const zoom = getPageZoom();
        watch.ghost.style.left = `${x / zoom}px`;
        watch.ghost.style.top = `${y / zoom}px`;
    }
    function activateWatch() {
        if (!watch) return;
        watch.activated = true;
        watch.itemEl.draggable = false;
        watch.itemEl.classList.add('is-drag-source');
        const ghost = watch.itemEl.cloneNode(true);
        ghost.classList.add('attach-drag-ghost');
        const rect = watch.itemEl.getBoundingClientRect();
        ghost.style.width = `${rect.width / getPageZoom()}px`;
        document.body.appendChild(ghost);
        watch.ghost = ghost;
        positionGhost(watch.startX, watch.startY);
    }
    function onPointerMove(e) {
        if (!watch) return;
        if (!watch.activated) {
            if (Math.hypot(e.clientX - watch.startX, e.clientY - watch.startY) > 10) cancelWatch();
            return;
        }
        e.preventDefault();
        positionGhost(e.clientX, e.clientY);
        const editor = getEditor();
        if (editor && pointInRect(editor.getBoundingClientRect(), e.clientX, e.clientY)) {
            watch.overEditor = previewMarkdownAttachDrop(editor, e.clientX, e.clientY);
        } else {
            if (watch.overEditor) cancelMarkdownAttachDrop(editor);
            watch.overEditor = false;
        }
    }
    function onPointerUp(e) {
        if (!watch) return;
        const wasActivated = watch.activated;
        const data = watch.data;
        const itemEl = watch.itemEl;
        const editor = getEditor();
        const x = e.clientX;
        const y = e.clientY;
        cancelWatch();
        if (!wasActivated) return;
        suppressAttachTrayClick();
        if (editor && pointInRect(editor.getBoundingClientRect(), x, y)) {
            attachDragItem = data;
            commitMarkdownAttachDrop(editor, x, y);
            attachDragItem = null;
            return;
        }
        if (editor) cancelMarkdownAttachDrop(editor);
        const over = findItem(document.elementFromPoint(x, y));
        if (!over || over === itemEl) return;
        const dragId = itemEl.dataset.attachId || '';
        const overId = over.dataset.attachId || '';
        if (!dragId || !overId) return;
        const rect = over.getBoundingClientRect();
        const before = x < rect.left + rect.width / 2;
        const next = domOrderIds().filter((id) => id !== dragId);
        let index = next.indexOf(overId);
        if (index < 0) return;
        if (!before) index += 1;
        next.splice(index, 0, dragId);
        commitOrder(next);
    }
    containerEl.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        const itemEl = findItem(e.target);
        if (!itemEl) return;
        const data = resolveDragItem(itemEl);
        if (!data) return;
        cancelWatch();
        watch = {
            itemEl,
            data,
            startX: e.clientX,
            startY: e.clientY,
            activated: false,
            overEditor: false,
            ghost: null,
            timer: setTimeout(activateWatch, 380),
        };
        document.addEventListener('pointermove', onPointerMove, true);
        document.addEventListener('pointerup', onPointerUp, true);
        document.addEventListener('pointercancel', onPointerUp, true);
    });
    containerEl.addEventListener('dragstart', () => {
        if (watch && !watch.activated) cancelWatch();
    }, true);
    window.addEventListener('hashchange', cancelWatch);
}

// アタッチメントIDはポスト内で一意な短い文字列。ファイルと投票で共通の採番を使う。
function createAttachmentId(usedIds = new Set()) {
    let id = '';
    do {
        id = `${Math.random().toString(36).slice(2, 8)}${Math.random().toString(36).slice(2, 6)}`;
    } while (!id || usedIds.has(id));
    usedIds.add(id);
    return id;
}

function composerUsedAttachmentIds(container) {
    const used = new Set();
    for (const file of getSelectedFiles()) {
        if (file._attachId) used.add(file._attachId);
    }
    for (const poll of container?._attachedPolls || []) {
        if (poll.id) used.add(poll.id);
    }
    return used;
}

function generateComposerAttachmentId(container) {
    return createAttachmentId(composerUsedAttachmentIds(container));
}

// 画像のプレビューは blob: が CSP の img-src に含まれないため、トレイと同じ data URL で出す。
function ensureAttachPreviewDataUrl(file) {
    if (!file.type?.startsWith('image/') || file._previewDataUrl || file._previewDataUrlLoading) return;
    file._previewDataUrlLoading = true;
    const reader = new FileReader();
    reader.onload = (e) => { file._previewDataUrl = e.target.result; };
    reader.onerror = () => { file._previewDataUrlLoading = false; };
    reader.readAsDataURL(file);
}

function getAttachFilePreviewUrl(file) {
    ensureAttachPreviewDataUrl(file);
    if (file._previewDataUrl) return file._previewDataUrl;
    if (!file._previewUrl) file._previewUrl = URL.createObjectURL(file);
    return file._previewUrl;
}

function attachFileType(file) {
    if (file.type.startsWith('image/')) return 'image';
    if (file.type.startsWith('video/')) return 'video';
    if (file.type.startsWith('audio/')) return 'audio';
    return 'file';
}

function attachMediaHtml({ type, name, url }, forEditor) {
    const safeUrl = escapeHTML(url);
    const safeName = escapeHTML(name || '');
    if (type === 'image') {
        return `<img class="${forEditor ? 'markdown-attach-media' : 'attachment-image'}" src="${safeUrl}" alt="${safeName}" loading="lazy" decoding="async">`;
    }
    if (type === 'video') {
        return forEditor
            ? `<video class="markdown-attach-media" src="${safeUrl}" preload="metadata"></video>`
            : `<video src="${safeUrl}" controls preload="metadata"></video>`;
    }
    if (type === 'audio') {
        return forEditor
            ? `<span class="markdown-attach-file">🎵 ${safeName}</span>`
            : `<audio src="${safeUrl}" controls></audio>`;
    }
    return `<span class="markdown-attach-file">📄 ${safeName}</span>`;
}

// エディタとプレビュー向けのアタッチメント描画。getItem(id) は
// ファイルなら { type, name, url, mask }、投票なら { type: 'poll', title, options }、
// どちらでもなければ null を返す。
function createAttachProvider(getItem) {
    return (id, source, forEditor) => {
        const item = getItem(id);
        if (!item) return null;
        if (item.type === 'poll') {
            const card = `<span class="poll-attachment-preview nui-card markdown-attach-poll-card">${pollAttachmentCardHtml(item)}</span>`;
            if (forEditor) {
                return `<span class="markdown-attach-block" contenteditable="false" data-attach-id="${escapeHTML(id)}" data-attach-source="${escapeHTML(source)}">${card}</span>`;
            }
            return `<span class="attachment-item markdown-attach-inline">${card}</span>`;
        }
        if (!item.url) return null;
        const media = attachMediaHtml(item, forEditor);
        if (forEditor) {
            return `<span class="markdown-attach-block${item.mask ? ' is-masked' : ''}" contenteditable="false" data-attach-id="${escapeHTML(id)}" data-attach-source="${escapeHTML(source)}">${media}</span>`;
        }
        return `<span class="attachment-item markdown-attach-inline${item.mask ? ' attachment-item-masked' : ''}">${media}</span>`;
    };
}

// ファイルをアップロードし、保存先キーをファイルに覚えさせる。
async function ensureFileAttachKey(file, asUserId) {
    const accountId = Number(asUserId);
    const normalizedId = Number.isInteger(accountId) && accountId > 0 ? accountId : null;
    if (file._attachKey && file._attachUserId === normalizedId) return file._attachKey;
    // 進行中のアップロードは共有し、同じファイルを多重に上げない。
    if (file._attachPromise && file._attachPromiseUserId === normalizedId) return file._attachPromise;
    if (file._attachKey) {
        if (!isFileKeyInPostDrafts(file._attachKey, file._attachUserId)) {
            void deleteFilesViaEdgeFunction([file._attachKey], { asUserId: file._attachUserId });
        }
        file._attachKey = null;
        file._attachUserId = null;
    }
    const promise = (async () => {
        const key = await uploadFileViaEdgeFunction(file, { asUserId: normalizedId });
        file._attachKey = key;
        file._attachUserId = normalizedId;
        file._attachKeyFailedAt = 0;
        return key;
    })();
    file._attachPromise = promise;
    file._attachPromiseUserId = normalizedId;
    try {
        return await promise;
    } catch (error) {
        file._attachKeyFailedAt = Date.now();
        throw error;
    } finally {
        if (file._attachPromise === promise) {
            file._attachPromise = null;
            file._attachPromiseUserId = null;
        }
    }
}

// ドラッグ中はトレイを落下先として示し、空でも高さを持たせる。
// 解除は dragout の判定が終わった後に回すため、ポインタを離した直後には行わない。
function markAttachTrayDropTarget(container) {
    const tray = container?.querySelector('.file-preview-container');
    if (!tray) return;
    tray.classList.add('attach-drop-target');
    const onEnd = () => {
        document.removeEventListener('pointerup', onEnd, true);
        document.removeEventListener('pointercancel', onEnd, true);
        setTimeout(() => tray.classList.remove('attach-drop-target'), 0);
    };
    document.addEventListener('pointerup', onEnd, true);
    document.addEventListener('pointercancel', onEnd, true);
}

// 本文が参照しているアタッチメントは、トレイに出さない。
function syncAttachTray(container, editor) {
    if (!container || !editor) return;
    const referenced = new Set(findAttachReferences(getMarkdownEditorValue(editor)));
    container.querySelectorAll('.file-preview-item, .poll-attachment-preview').forEach((item) => {
        const id = item.dataset.attachId;
        item.classList.toggle('hidden', Boolean(id && referenced.has(id)));
    });
}

async function insertAttachItem(container, editor, dragItem, { onInserted = null } = {}) {
    try {
        await loadMarkdownEditor();
        let id;
        if (dragItem.kind === 'existing') {
            id = String(dragItem.attachment.id);
        } else if (dragItem.kind === 'poll') {
            id = dragItem.poll.id;
        } else {
            if (!dragItem.file._attachId) {
                dragItem.file._attachId = generateComposerAttachmentId(container);
            }
            id = dragItem.file._attachId;
        }
        insertMarkdownEditorBlockText(editor, attachElementSource(id));
        if (typeof onInserted === 'function') onInserted(id);
        syncAttachTray(container, editor);
    } catch (error) {
        console.error('アタッチメントの挿入に失敗しました:', error);
        showAppAlert(t('post.upload_failed', { message: error.message || t('post.unknown_error') }));
    }
}

function removeAttachElements(editor, id) {
    const value = getMarkdownEditorValue(editor);
    const pattern = createAttachElementRegex();
    let next = '';
    let lastIndex = 0;
    let changed = false;
    for (const match of value.matchAll(pattern)) {
        if (resolveStandaloneTagName(match[1]) !== 'attach' || match[2] !== id) continue;
        next += value.slice(lastIndex, match.index);
        lastIndex = match.index + match[0].length;
        changed = true;
    }
    if (!changed) return;
    next += value.slice(lastIndex);
    setMarkdownEditorValue(editor, next);
}

let attachSettingsPopover = null;
let attachSettingsDismiss = null;

function closeAttachSettings() {
    attachSettingsPopover?.remove();
    attachSettingsPopover = null;
    if (attachSettingsDismiss) {
        document.removeEventListener('pointerdown', attachSettingsDismiss, true);
        document.removeEventListener('keydown', attachSettingsDismiss, true);
        attachSettingsDismiss = null;
    }
}

window.addEventListener('hashchange', () => closeAttachSettings());

// アタッチメントの設定を、押して直接開く。本文中のものもトレイのものも同じ形にする。
// マスク切替はファイルのアタッチメントだけにあり、onToggleMask がある場合だけ出す。
// 編集は投票のトレイ表示だけにあり、onEdit がある場合だけ出す。
function openAttachSettings(anchor, { masked, onToggleMask, onEdit, onRemove }) {
    closeAttachSettings();
    const popover = document.createElement('div');
    popover.className = 'attach-settings-popover';
    if (typeof onToggleMask === 'function') {
        const maskButton = document.createElement('button');
        maskButton.type = 'button';
        maskButton.className = `attach-settings-item attach-settings-mask${masked ? ' active' : ''}`;
        maskButton.setAttribute('aria-pressed', String(Boolean(masked)));
        const maskIcon = document.createElement('span');
        maskIcon.className = 'attach-settings-icon';
        maskIcon.innerHTML = ICONS.eyeOff;
        const maskLabel = document.createElement('span');
        maskLabel.textContent = t('composer.mask');
        maskButton.append(maskIcon, maskLabel);
        maskButton.addEventListener('click', () => {
            closeAttachSettings();
            onToggleMask();
        });
        popover.appendChild(maskButton);
    }
    if (typeof onEdit === 'function') {
        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.className = 'attach-settings-item attach-settings-edit';
        const editIcon = document.createElement('span');
        editIcon.className = 'attach-settings-icon';
        editIcon.innerHTML = ICONS.edit;
        const editLabel = document.createElement('span');
        editLabel.textContent = t('post.edit');
        editButton.append(editIcon, editLabel);
        editButton.addEventListener('click', () => {
            closeAttachSettings();
            onEdit();
        });
        popover.appendChild(editButton);
    }
    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'attach-settings-item attach-settings-remove';
    const removeIcon = document.createElement('span');
    removeIcon.className = 'attach-settings-icon';
    removeIcon.innerHTML = ICONS.trash;
    const removeLabel = document.createElement('span');
    removeLabel.textContent = t('post.delete');
    removeButton.append(removeIcon, removeLabel);
    removeButton.addEventListener('click', () => {
        closeAttachSettings();
        onRemove();
    });
    popover.append(removeButton);
    document.body.appendChild(popover);
    const zoom = getPageZoom();
    const rect = anchor.getBoundingClientRect();
    const layoutRect = {
        left: rect.left / zoom,
        top: rect.top / zoom,
        bottom: rect.bottom / zoom,
    };
    popover.style.left = `${Math.max(8, Math.min(layoutRect.left, window.innerWidth - popover.offsetWidth - 8))}px`;
    const below = layoutRect.bottom + 8;
    popover.style.top = below + popover.offsetHeight <= window.innerHeight
        ? `${below}px`
        : `${Math.max(8, layoutRect.top - popover.offsetHeight - 8)}px`;
    attachSettingsPopover = popover;
    attachSettingsDismiss = (event) => {
        if (event.type === 'keydown' && event.key !== 'Escape') return;
        if (event.type === 'pointerdown' && popover.contains(event.target)) return;
        closeAttachSettings();
    };
    document.addEventListener('pointerdown', attachSettingsDismiss, true);
    document.addEventListener('keydown', attachSettingsDismiss, true);
}

export async function handleFileSelection(event, container) {
    const previewContainer = container.querySelector('.file-preview-container');
    if (!previewContainer) return;
    previewContainer.innerHTML = '<div class="spinner" style="margin: 1rem;"></div>';

    const files = Array.from(event.target.files);
    const compressedFiles = [];

    for (const file of files) {
        try {
            const compressed = await compressImage(file);
            compressedFiles.push(compressed);
        } catch (error) {
            console.error('ファイル処理エラー:', error);
            compressedFiles.push(file);
        }
    }

    setSelectedFiles([...getSelectedFiles(), ...compressedFiles]);

    // アタッチメントIDは追加した時点で採番する。アップロードは送信時に行う。
    for (const file of getSelectedFiles()) {
        if (!file._attachId) file._attachId = generateComposerAttachmentId(container);
    }

    const fileInput = container.querySelector('#file-input');
    if (fileInput && typeof DataTransfer !== 'undefined') {
        const selectedFileList = new DataTransfer();
        getSelectedFiles().forEach((file) => selectedFileList.items.add(file));
        fileInput.files = selectedFileList.files;
    }

    renderSelectedFilePreviews(container);
}

function removeComposerFile(container, file) {
    const index = getSelectedFiles().indexOf(file);
    if (index < 0) return;
    getSelectedFiles().splice(index, 1);
    revokeFilePreviewUrl(file);
    if (file._attachKey) {
        if (!isFileKeyInPostDrafts(file._attachKey, file._attachUserId)) {
            void deleteFilesViaEdgeFunction([file._attachKey], { asUserId: file._attachUserId });
        }
        file._attachKey = null;
        file._attachUserId = null;
    }
    renderSelectedFilePreviews(container);
    const fileInput = container.querySelector('#file-input');
    if (fileInput && typeof DataTransfer !== 'undefined') {
        const newFiles = new DataTransfer();
        getSelectedFiles().forEach((entry) => newFiles.items.add(entry));
        fileInput.files = newFiles.files;
    }
}

// トレイのドラッグ開始と単押しの配線。ファイルと投票のどちらの描画からでも必ず張る。
function wireComposerTrayHandlers(container, previewContainer) {
    previewContainer.ondragstart = (e) => {
        const pollItem = e.target.closest?.('.poll-attachment-preview');
        if (pollItem) {
            const poll = (container._attachedPolls || []).find((entry) => entry.id === pollItem.dataset.attachId);
            if (!poll) return;
            attachDragItem = { kind: 'poll', poll, source: container };
            e.dataTransfer?.setData(MARKDOWN_ATTACH_DND_TYPE, 'attach');
            e.dataTransfer?.setData('text/plain', '');
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
            return;
        }
        const item = e.target.closest?.('.file-preview-item');
        if (!item) return;
        const file = getSelectedFiles().find((entry) => entry._attachId === item.dataset.attachId);
        if (!file) return;
        attachDragItem = { kind: 'new', file, source: container };
        e.dataTransfer?.setData(MARKDOWN_ATTACH_DND_TYPE, 'attach');
        e.dataTransfer?.setData('text/plain', '');
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
    };

    previewContainer.onclick = (e) => {
        if (attachTrayClickSuppressed()) return;
        const item = e.target.closest?.('.file-preview-item');
        if (!item || !previewContainer.contains(item)) return;
        const file = getSelectedFiles().find((entry) => entry._attachId === item.dataset.attachId);
        if (!file) return;
        const maskable = file.type.startsWith('image/') || file.type.startsWith('video/');
        openAttachSettings(item, {
            masked: Boolean(file._nyaitterMask),
            onToggleMask: maskable ? () => {
                file._nyaitterMask = !file._nyaitterMask;
                renderSelectedFilePreviews(container);
            } : null,
            onRemove: () => removeComposerFile(container, file),
        });
    };
}

function setupComposerTrayDrag(container, previewContainer) {
    setupAttachTrayDrag(previewContainer, {
        getEditor: () => container.querySelector('#post-content'),
        resolveDragItem: (itemEl) => {
            if (itemEl.classList.contains('poll-attachment-preview')) {
                const poll = (container._attachedPolls || []).find((entry) => entry.id === itemEl.dataset.attachId);
                return poll ? { kind: 'poll', poll, source: container } : null;
            }
            const file = getSelectedFiles().find((entry) => entry._attachId === itemEl.dataset.attachId);
            return file ? { kind: 'new', file, source: container } : null;
        },
        commitOrder: (orderedIds) => {
            const byId = new Map();
            for (const file of getSelectedFiles()) byId.set(file._attachId, { kind: 'file', file });
            for (const poll of container._attachedPolls || []) byId.set(poll.id, { kind: 'poll', poll });
            const seen = new Set(orderedIds);
            const nextFiles = [];
            const nextPolls = [];
            for (const id of orderedIds) {
                const entry = byId.get(id);
                if (!entry) continue;
                if (entry.kind === 'file') nextFiles.push(entry.file);
                else nextPolls.push(entry.poll);
            }
            for (const file of getSelectedFiles()) if (!seen.has(file._attachId)) nextFiles.push(file);
            for (const poll of container._attachedPolls || []) if (!seen.has(poll.id)) nextPolls.push(poll);
            setSelectedFiles(nextFiles);
            container._attachedPolls = nextPolls;
            renderSelectedFilePreviews(container);
        },
        restoreOrder: () => renderSelectedFilePreviews(container),
    });
}

function renderSelectedFilePreviews(container) {
    const previewContainer = container.querySelector('.file-preview-container');
    if (!previewContainer) return;
    const syncTray = () => {
        const editor = container.querySelector('#post-content');
        if (editor) syncAttachTray(container, editor);
    };
    previewContainer.innerHTML = '';
    getSelectedFiles().forEach((file) => {
        const previewItem = document.createElement('div');
        previewItem.className = 'file-preview-item';
        if (file._attachId) previewItem.dataset.attachId = file._attachId;
        if (file._nyaitterMask) previewItem.classList.add('is-masked');
        previewItem.draggable = true;

        if (file.type.startsWith('image/')) {
            const reader = new FileReader();
            reader.onload = (e) => {
                file._previewDataUrl = e.target.result;
                previewItem.innerHTML = `<img src="${e.target.result}" alt="${escapeHTML(file.name)}">`;
                previewContainer.appendChild(previewItem);
                syncTray();
            };
            reader.readAsDataURL(file);
        } else if (file.type.startsWith('video/')) {
            const reader = new FileReader();
            reader.onload = (e) => {
                previewItem.innerHTML = `<video src="${e.target.result}" preload="metadata"></video>`;
                previewContainer.appendChild(previewItem);
                syncTray();
            };
            reader.readAsDataURL(file);
        } else if (file.type.startsWith('audio/')) {
            previewItem.innerHTML = `<span>${getEmoji('🎵')} ${getEmoji(escapeHTML(file.name))}</span>`;
            previewContainer.appendChild(previewItem);
            syncTray();
        } else {
            previewItem.innerHTML = `<span>${getEmoji('📄')} ${getEmoji(escapeHTML(file.name))}</span>`;
            previewContainer.appendChild(previewItem);
            syncTray();
        }
    });

    wireComposerTrayHandlers(container, previewContainer);
    setupComposerTrayDrag(container, previewContainer);

    renderPollAttachmentPreviews(container);
    syncTray();
    scheduleComposerDraftSave(container);
}

export function handlePostMask(container) {
    togglePostMaskMenu(container);
}

export function updatePostLockButton(button) {
    if (!button) return;
    const active = button.classList.contains('active');
    button.setAttribute('aria-pressed', String(active));
    const label = active ? t('composer.private') : t('group.visibility.open');
    button.title = label;
    button.setAttribute('aria-label', label);
}

export function handlePostLock(container) {
    const button = container.querySelector('.post-lock-button');
    if (!button) return;
    button.classList.toggle('active');
    updatePostLockButton(button);
}

export function handlePostAnnouncement(container) {
    const button = container.querySelector('.post-announcement-button');
    if (!button) return;
    button.classList.toggle('active');
    button.setAttribute('aria-pressed', String(button.classList.contains('active')));
}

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
        const postEl = await renderPost(mine, mine.author, {
            userCache: getAllUsersCache(),
            metricsPromise: Promise.resolve(),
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
        finalizePostSizes(postEl);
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

export async function handlePostSubmit(container, onPostSuccess = null) {
    if (!getCurrentUser()) return showAppAlert(t('common.login_required'));
    const postingAccountId = getPostingAccountId(container);
    if (!postingAccountId) return showAppAlert(t('post.posting_account_unknown'));
    const contentEl = container.querySelector('#post-content');
    const content = getMarkdownEditorValue(contentEl).trim();
    const hasAttachments = getSelectedFiles().length > 0 || (container._attachedPolls || []).length > 0;
    if (!content && !hasAttachments && !getQuotingPost()) {
        return showAppAlert(t('post.content_required'));
    }

    const maskActive = container.querySelector('.post-mask-button')?.classList.contains('active') || false;
    const lockActive = container.querySelector('.post-lock-button')?.classList.contains('active') || false;
    const announcementActive = container.querySelector('.post-announcement-button')?.classList.contains('active') || false;
    const postingGroup = getPostingGroup(container);
    const scheduledGroupId = postingGroup?.id || null;
    const groupAnnouncementActive = Boolean(postingGroup && announcementActive);

    const button = container.querySelector('#post-submit-button');
    if (button) {
        button.disabled = true;
        button.textContent = t('post.sending');
    }
    showLoading(true);

    let attachmentsData = [];
    let uploadedFileKeys = [];
    let createAttempted = false;

    try {
        for (const file of getSelectedFiles()) {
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

        for (const poll of container._attachedPolls || []) {
            attachmentsData.push({
                type: 'poll',
                ...poll,
            });
        }

        const quoteTargetId = getQuotingPost()?.id || null;
        const createParams = {
            content,
            replyToId: getReplyingTo()?.id || null,
            quoteId: quoteTargetId,
            attachments: attachmentsData,
            mask: maskActive,
            maskReason: maskActive ? getMaskReason(container).trim() : '',
            lock: lockActive,
            announcement: Boolean(!postingGroup && announcementActive),
            groupId: postingGroup?.id || null,
            scheduledAt: container._scheduledAt || null,
            groupAnnouncement: groupAnnouncementActive,
            replyControl: getPostingReplyControl(container),
            postAsUserId: postingAccountId,
        };
        // 同じ内容の再送では同じ nonce を使い、受理状態が不明なまま再送しても二重投稿にしない。
        const submitSignature = JSON.stringify(createParams);
        if (container._submitNonce && container._submitSignature === submitSignature) {
            createParams.clientNonce = container._submitNonce;
        } else {
            createParams.clientNonce = createPostNonce();
            container._submitNonce = createParams.clientNonce;
            container._submitSignature = submitSignature;
        }
        createAttempted = true;
        const newPost = await globalThis.NyaitterClientInstance.posts.create(createParams, {
            signal: AbortSignal.timeout(POST_CREATE_TIMEOUT_MS),
        });

        const wasScheduled = Boolean(container._scheduledAt);
        const replyTargetId = getReplyingTo()?.id || null;
        if (!wasScheduled) {
            if (replyTargetId) void markNotificationsReadForPost(replyTargetId);
            if (quoteTargetId) void markNotificationsReadForPost(quoteTargetId);
        }
        if (replyTargetId && !container._scheduledAt) {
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
        for (const file of getSelectedFiles()) revokeFilePreviewUrl(file);
        clearComposerDraft(container);
        container._submitNonce = null;
        container._submitSignature = null;
        setSelectedFiles([]);
        container._attachedPolls = [];
        container._scheduledAt = null;
        updatePostScheduleButton(container);
        setMarkdownEditorValue(contentEl, '');
        setPostingGroup(container, null);
        setPostingReplyControl(container, 'everyone');
        setPostMaskActive(container, false);
        container._maskReason = '';
        closePostMaskMenu(container);
        const previewContainer = container.querySelector('.file-preview-container');
        if (previewContainer) previewContainer.innerHTML = '';

        if (container.closest('.modal-overlay')) {
            closePostModal();
        }

        const toastEntry = showToast(t(wasScheduled ? 'post.scheduled_posted' : 'post.posted'));
        if (!replyTargetId && !wasScheduled && !scheduledGroupId) {
            void insertOwnPostAtTimelineTop(content, postingAccountId, toastEntry);
        }

        if (typeof onPostSuccess === 'function') {
            await onPostSuccess({ replyTargetId, newPost });
        } else if (replyTargetId) {
            window.location.hash = `#post/${replyTargetId}`;
        }
    } catch (e) {
        console.error('ポスト送信に失敗しました:', e);
        const timedOut = e?.name === 'AbortError' || e?.name === 'TimeoutError';
        // 作成リクエストのタイムアウトは受理状態が不明なため、添付ファイルは消さずに残す。
        // 再送は同じ nonce で送られ、サーバー側が重複を弾く。
        if (uploadedFileKeys.length > 0 && !(createAttempted && timedOut)) {
            const keysToDelete = uploadedFileKeys.filter((key) => !isFileKeyInPostDrafts(key, postingAccountId));
            if (keysToDelete.length > 0) {
                await deleteFilesViaEdgeFunction(keysToDelete, {
                    asUserId: postingAccountId,
                });
            }
            for (const file of getSelectedFiles()) {
                if (file._attachKey && keysToDelete.includes(file._attachKey)) {
                    file._attachKey = null;
                    file._attachUserId = null;
                }
            }
        }
        if (timedOut) {
            showAppAlert(t('post.post_timeout'));
        } else {
            showAppAlert(t('post.post_failed', { message: e.message || t('post.unknown_error') }));
        }
    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = t('composer.submit');
        }
        updatePostLimitIndicator(container);
        showLoading(false);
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
    icon.src = getUserIconUrl(author);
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

export function openPostModal(replyTo = null, quotingPost = null) {
    setReplyingTo(replyTo);
    setQuotingPost(quotingPost);

    const postModal = DOM.postModal;
    const modalFormContainer = postModal?.querySelector('.post-form-container-modal');
    if (!postModal || !modalFormContainer) return;
    postModalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    modalFormContainer.innerHTML = createPostFormHTML(true);
    const ensureMarkdownEditor = attachPostFormListeners(modalFormContainer);

    if (replyTo) {
        const replyGroupId = replyTo?.groupId || replyTo?.group_id || null;
        if (replyGroupId) {
            setPostingGroup(modalFormContainer, {
                id: replyGroupId,
                name: replyTo?.group_name || t('nav.groups'),
                canAnnounce: false,
            }, { locked: true });
            void applyPostGroupSelection(modalFormContainer, replyGroupId).catch(() => {});
        } else {
            setPostingGroup(modalFormContainer, null, { locked: true });
        }
        modalFormContainer.querySelector('.post-reply-control-button')?.classList.add('hidden');
    }

    if (replyTo?.isPrivate || replyTo?.lock) {
        const lockButton = modalFormContainer.querySelector('.post-lock-button');
        lockButton?.classList.add('active');
        updatePostLockButton(lockButton);
    }

    const replyInfo = modalFormContainer.querySelector('#reply-info');
    if (replyTo && replyInfo) {
        replyInfo.innerHTML = `${t('post.replying_to_label')}<strong>@${escapeHTML(replyTo.username || replyTo.name || '')}</strong>`;
        replyInfo.classList.remove('hidden');
    } else if (quotingPost && replyInfo) {
        replyInfo.classList.add('hidden');
        renderQuotingPostPreview(modalFormContainer, quotingPost);
    } else if (replyInfo) {
        replyInfo.classList.add('hidden');
    }

    modalFormContainer.querySelector('.modal-close-btn')?.addEventListener('click', closePostModal);
    lockPostModalScroll();
    postModal.classList.remove('hidden');
    trackModalOpen('post', closePostModal);
    document.addEventListener('keydown', handlePostModalKeydown);
    postModal.onclick = event => {
        if (event.target === postModal) closePostModal();
    };
    updatePostToolsOverflow(modalFormContainer);
    const editorReady = ensureMarkdownEditor ? ensureMarkdownEditor() : Promise.resolve();
    void editorReady.catch(() => null).then(() => {
        if (postModal.classList.contains('hidden')) return;
        const postEditor = modalFormContainer.querySelector('#post-content');
        if (!postEditor) return;
        autoResizeMarkdownEditor(postEditor);
        postEditor.focus();
    });
}

export function closePostModal() {
    const postModal = DOM.postModal;
    if (!postModal || postModal.classList.contains('hidden')) return;
    postModal.classList.add('hidden');
    trackModalClose('post');
    unlockPostModalScroll();
    postModal.onclick = null;
    document.removeEventListener('keydown', handlePostModalKeydown);
    setReplyingTo(null);
    setQuotingPost(null);
    if (postModalReturnFocus?.isConnected) postModalReturnFocus.focus();
    postModalReturnFocus = null;
}

export function openRepostModal(post, triggerButton) {
    if (!getCurrentUser()) return void showLoginGuidance();
    closePostModal();
    const modalId = `repost-menu-${post.id}`;
    if (document.getElementById(modalId)) return;

    const menu = document.createElement('div');
    menu.id = modalId;
    menu.className = 'post-menu is-visible';
    menu.setAttribute('role', 'menu');

    const simpleRepostBtn = document.createElement('button');
    simpleRepostBtn.className = 'repost-btn';
    simpleRepostBtn.setAttribute('role', 'menuitem');
    simpleRepostBtn.textContent = t('post.repost');
    simpleRepostBtn.onclick = (e) => {
        e.stopPropagation();
        handleSimpleRepost(post.id);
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

export async function handleSimpleRepost(postId, onComplete = null) {
    if (!getCurrentUser()) return showAppAlert(t('common.login_required'));
    showLoading(true);
    try {
        await globalThis.NyaitterClientInstance.posts.create({
            content: null,
            replyToId: null,
            quoteId: postId,
            attachments: [],
            mask: false,
        }, { signal: AbortSignal.timeout(POST_CREATE_TIMEOUT_MS) });

        updateCachedPost(postId, (p) => {
            p.repost_count = (Number(p.repost_count ?? p.reposts) || 0) + 1;
            p.reposts = p.repost_count;
        });
        invalidateTimelinePageCache();
        void markNotificationsReadForPost(postId);
        if (typeof onComplete === 'function') {
            await onComplete();
        }
    } catch (e) {
        console.error(e);
        const friendlyMessage = e.message.replace(/^Error: /, '');
        showAppAlert(t('post.repost_failed', { message: friendlyMessage }));
    } finally {
        showLoading(false);
    }
}

export function updateFollowButtonState(button, isFollowing, isLock = false) {
    if (!button) return;
    button.classList.toggle('follow-button-following', isFollowing);
    button.classList.toggle('follow-button-not-following', !isFollowing);
    button.textContent = isFollowing ? t('timeline.tab.following') : isLock ? t('post.follow_request') : t('nav.follow');
}

export function applyOptimisticPostToggle(button, postId, { activeClass, accountField }) {
    const countSpan = button.closest('.post-action')?.querySelector('.post-action-count') ?? null;
    const originalCount = getActionCount(countSpan);
    const wasActive = button.classList.contains(activeClass);
    const isActive = !wasActive;
    const currentUser = getCurrentUser();
    const originalIds = Array.isArray(currentUser?.[accountField])
        ? [...currentUser[accountField]]
        : [];
    const nextIds = new Set(originalIds.map(Number));
    if (isActive) nextIds.add(Number(postId));
    else nextIds.delete(Number(postId));

    button.classList.toggle(activeClass, isActive);
    if (countSpan && Number.isFinite(originalCount)) {
        setActionCount(countSpan, originalCount + (isActive ? 1 : -1));
    }
    if (currentUser) currentUser[accountField] = [...nextIds];

    return {
        isActive,
        restore() {
            button.classList.toggle(activeClass, wasActive);
            if (countSpan && Number.isFinite(originalCount)) {
                setActionCount(countSpan, originalCount);
            }
            if (currentUser) currentUser[accountField] = originalIds;
        },
        applyServerState(serverIsActive, serverIds, serverCount) {
            button.classList.toggle(activeClass, Boolean(serverIsActive));
            if (countSpan && Number.isFinite(Number(serverCount))) {
                setActionCount(countSpan, serverCount);
            }
            if (currentUser && Array.isArray(serverIds)) currentUser[accountField] = serverIds;
        },
    };
}

function hideEditPostModal() {
    DOM.editPostModal.classList.add('hidden');
}

function closeEditPostModal() {
    hideEditPostModal();
    trackModalClose('edit-post');
}

export async function openEditPostModal(postId, onSaved = null) {
    showLoading(true);
    try {
        let post = null;
        try {
            ({ post } = await globalThis.NyaitterClientInstance.posts.get(postId));
        } catch (_) {
            post = null;
        }
        if (!post) throw new Error(t('post.fetch_failed'));

        const isReply = Boolean(post.reply_id || post.replyTo || post.reply_to || post.reply_to_post);
        let currentAttachments = post.attachments || [];
        DOM.editPostModalContent._maskReason = post.mask_reason || '';
        let filesToDelete = new Set();
        let filesToAdd = [];
        // トレイの表示順。既存と新規をまたいだ並べ替えを保存順へ反映するための並び。
        let attachmentOrder = currentAttachments.map((attachment) => String(attachment.id));

        const renderAttachments = () => {
            let html = '';
            for (const id of attachmentOrder) {
                const attachment = currentAttachments.find((entry) => String(entry.id) === id);
                if (attachment) {
                    if (filesToDelete.has(String(attachment.id))) continue;
                    const publicUrlData = { publicUrl: globalThis.NyaitterClientConfig.userFileUrl(attachment.key) };
                    const publicURL = getSafeHttpUrl(publicUrlData?.publicUrl);
                    let mediaHTML;
                    if (attachment.type === 'poll') {
                        mediaHTML = `<span class="poll-attachment-preview nui-card markdown-attach-poll-card">${pollAttachmentCardHtml(attachment.poll || { title: attachment.name || '' })}</span>`;
                    } else if (attachment.type === 'image' && publicURL) {
                        mediaHTML = `<img src="${escapeHTML(publicURL)}" alt="${escapeHTML(attachment.name || '')}">`;
                    } else if (attachment.type === 'video' && publicURL) {
                        mediaHTML = `<video src="${escapeHTML(publicURL)}" preload="metadata"></video>`;
                    } else {
                        mediaHTML = `<span>${attachment.type === 'audio' ? '🎵' : '📄'} ${escapeHTML(attachment.name)}</span>`;
                    }
                    html += `
                        <div class="file-preview-item${attachment.mask ? ' is-masked' : ''}" data-attach-id="${escapeHTML(String(attachment.id))}" draggable="true">
                            ${mediaHTML}
                        </div>`;
                    continue;
                }
                const file = filesToAdd.find((entry) => entry._attachId === id);
                if (!file) continue;
                let mediaHTML;
                if (file.type.startsWith('image/') || file.type.startsWith('video/')) {
                    if (!file._previewUrl) file._previewUrl = URL.createObjectURL(file);
                    mediaHTML = file.type.startsWith('image/')
                        ? `<img src="${file._previewUrl}" alt="${escapeHTML(file.name)}">`
                        : `<video src="${file._previewUrl}" preload="metadata"></video>`;
                } else {
                    mediaHTML = `<span>${file.type.startsWith('audio/') ? '🎵' : '📄'} ${escapeHTML(file.name)}</span>`;
                }
                html += `
                    <div class="file-preview-item${file._nyaitterMask ? ' is-masked' : ''}" data-attach-id="${escapeHTML(file._attachId)}" draggable="true">
                        ${mediaHTML}
                    </div>`;
            }
            return html;
        };

        const updatePreview = () => {
            const container = DOM.editPostModalContent.querySelector('.file-preview-container');
            if (container) {
                container.innerHTML = renderAttachments();
                setupAttachTrayDrag(container, {
                    getEditor: () => editPostEditor,
                    resolveDragItem: (itemEl) => {
                        const id = itemEl.dataset.attachId || '';
                        const attachment = currentAttachments.find(
                            (a) => String(a.id) === id && !filesToDelete.has(String(a.id)),
                        );
                        if (attachment) return { kind: 'existing', attachment, source: DOM.editPostModalContent };
                        const file = filesToAdd.find((entry) => entry._attachId === id);
                        return file ? { kind: 'new', file, source: DOM.editPostModalContent } : null;
                    },
                    commitOrder: (orderedIds) => {
                        const known = new Set(attachmentOrder);
                        const next = orderedIds.filter((id) => known.has(id));
                        for (const id of attachmentOrder) {
                            if (!next.includes(id)) next.push(id);
                        }
                        attachmentOrder = next;
                        updatePreview();
                    },
                    restoreOrder: () => updatePreview(),
                });
            }
            const editorEl = DOM.editPostModalContent.querySelector('#edit-post-textarea');
            if (editorEl) syncAttachTray(DOM.editPostModalContent, editorEl);
        };

        DOM.editPostModalContent.innerHTML = `
            <div class="post-form" style="padding: 1rem;">
                <img src="${getUserIconUrl(getCurrentUser())}" class="user-icon nui-avatar" alt="your icon">
                <button class="modal-close-btn">×</button>
                <div class="form-content">
                    <div class="markdown-textarea-editor post-form-textarea"><textarea id="edit-post-textarea" class="markdown-content-editor" rows="5" spellcheck="true" data-markdown-content-editor data-server-input-limit="post_content_length">${escapeHTML(String(post.content || ''))}</textarea><div class="markdown-editor-paint" aria-hidden="true"><div class="markdown-editor-placeholder"></div><div class="markdown-editor-preview hidden"></div><div class="markdown-editor-selection"></div><div class="markdown-editor-composition"></div><div class="markdown-editor-caret"></div></div></div>
                    <div class="file-preview-container" style="display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 1rem;">${renderAttachments()}</div>
                    <div class="post-form-actions" style="padding-top: 1rem;">
                        <div class="post-form-tools-row">
                            <button type="button" class="attachment-button" title="${t('post.add_file')}" aria-label="${t('post.add_file')}">${ICONS.attachment}</button>
                            <button type="button" class="emoji-pic-button" title="${t('composer.emoji')}" aria-label="${t('composer.emoji')}">${ICONS.emoji}</button>
                            <div class="post-tools-right-group post-tools-right-start">
                                <button type="button" class="post-tool-btn post-lock-button ${post.lock ? 'active' : ''}" title="${post.lock ? t('composer.private') : t('group.visibility.open')}" aria-label="${post.lock ? t('composer.private') : t('group.visibility.open')}" aria-pressed="${post.lock ? 'true' : 'false'}">${ICONS.lock}</button>
                                <button type="button" class="post-tool-btn post-mask-button ${post.mask ? 'active' : ''}" title="${t('post.mask_title')}" aria-label="${t('post.mask_title')}" aria-haspopup="menu" aria-expanded="false">${ICONS.mask}</button>
                                ${!isReply ? `<button type="button" class="post-tool-btn post-reply-control-button" title="${t('composer.reply_control.everyone')}" aria-label="${t('composer.reply_control.everyone')}" aria-haspopup="menu" aria-expanded="false">${ICONS.reply_control}</button>` : ''}
                            </div>
                        </div>
                        <div class="post-form-submit-row">
                            <button id="update-post-button" class="nui-button" data-nui="button" style="padding: 0.5rem 1.5rem; border-radius: 9999px; border: none; background-color: var(--primary-color); color: white; font-weight: 700;">${t('common.save')}</button>
                        </div>
                        <input type="file" id="edit-file-input" class="hidden" multiple>
                        <div id="emoji-picker" class="hidden"></div>
                        <div class="post-reply-control-menu hidden" role="menu"></div>
                        <div class="post-mask-menu hidden" role="menu"></div>
                    </div>
                </div>
            </div>
        `;

        setPostingReplyControl(DOM.editPostModalContent, post.reply_control || post.replyControl || 'everyone');
        const editEmojiBtn = DOM.editPostModalContent.querySelector('.emoji-pic-button');
        if (editEmojiBtn) {
            let editPickerInstance = null;
            let editPickerLoading = false;
            editEmojiBtn.addEventListener('click', async (event) => {
                event.stopPropagation();
                const existingPicker = DOM.editPostModalContent.querySelector('#emoji-picker');
                if (existingPicker && !existingPicker.classList.contains('hidden')) {
                    existingPicker.classList.add('hidden');
                    return;
                }
                if (existingPicker && editPickerInstance) {
                    existingPicker.classList.remove('hidden');
                    return;
                }
                if (editPickerLoading) return;
                editPickerLoading = true;
                try {
                    editPickerInstance = await emoji_picker_create({
                        triggerButton: editEmojiBtn,
                        onEmojiSelect: (value) => {
                            const targetEditor = DOM.editPostModalContent.querySelector('#edit-post-textarea');
                            if (targetEditor && value) {
                                insertMarkdownEditorText(targetEditor, value);
                            }
                            DOM.editPostModalContent.querySelector('#emoji-picker')?.classList.add('hidden');
                        },
                        onClickOutside: () => {
                            DOM.editPostModalContent.querySelector('#emoji-picker')?.classList.add('hidden');
                        },
                    });
                    const pickerPlaceholder = DOM.editPostModalContent.querySelector('#emoji-picker');
                    if (pickerPlaceholder) {
                        pickerPlaceholder.replaceWith(editPickerInstance);
                        editPickerInstance.classList.remove('hidden');
                    } else {
                        DOM.editPostModalContent.querySelector('.post-form-actions')?.appendChild(editPickerInstance);
                    }
                } catch (error) {
                    console.error('絵文字ピッカーの初期化に失敗しました:', error);
                } finally {
                    editPickerLoading = false;
                }
            });
        }
        await loadMarkdownEditor();
        let editPostEditor = DOM.editPostModalContent.querySelector('#edit-post-textarea');
        editPostEditor = attachMarkdownContentEditor(editPostEditor) || editPostEditor;
        setupMarkdownEditorPreviewButton(DOM.editPostModalContent, editPostEditor);
        if (editPostEditor) {
            setMarkdownEditorAttachmentProvider(editPostEditor, createAttachProvider((id) => {
                const attachment = currentAttachments.find(
                    (a) => String(a.id) === id && !filesToDelete.has(a.id) && !filesToDelete.has(String(a.id)),
                );
                if (attachment) {
                    if (attachment.type === 'poll') {
                        return {
                            ...(attachment.poll || {}),
                            type: 'poll',
                            title: attachment.poll?.title || attachment.name || '',
                            options: attachment.poll?.options || [],
                        };
                    }
                    return {
                        type: attachment.type,
                        name: attachment.name || '',
                        url: getSafeHttpUrl(globalThis.NyaitterClientConfig.userFileUrl(attachment.key)),
                        mask: Boolean(attachment.mask),
                    };
                }
                const file = filesToAdd.find((entry) => entry._attachId === id);
                if (file) {
                    return {
                        type: attachFileType(file),
                        name: file.name,
                        url: getAttachFilePreviewUrl(file),
                        mask: Boolean(file._nyaitterMask),
                    };
                }
                return null;
            }));
            const editDropInsert = () => {
                if (!attachDragItem) return;
                const dragItem = attachDragItem;
                attachDragItem = null;
                // ドラッグ元のフォームが違うものや、既に外されたものは挿入しない。
                if (dragItem.source && dragItem.source !== DOM.editPostModalContent) return;
                if (dragItem.kind === 'existing') {
                    const stillAttached = currentAttachments.some(
                        (a) => String(a.id) === String(dragItem.attachment.id) && !filesToDelete.has(String(a.id)),
                    );
                    if (!stillAttached) return;
                }
                if (dragItem.kind === 'new' && !filesToAdd.includes(dragItem.file)) return;
                void insertAttachItem(DOM.editPostModalContent, editPostEditor, dragItem, { onInserted: () => updatePreview() });
            };
            setMarkdownEditorAttachDropHandler(editPostEditor, editDropInsert);
            editPostEditor.addEventListener('input', () => syncAttachTray(DOM.editPostModalContent, editPostEditor));
            editPostEditor.addEventListener('nyaitter-attach-action', (event) => {
                const id = event.detail?.id || '';
                const block = event.detail?.block;
                if (!block) return;
                const attachment = currentAttachments.find(
                    (a) => String(a.id) === id && !filesToDelete.has(a.id) && !filesToDelete.has(String(a.id)),
                );
                if (attachment) {
                    openAttachSettings(block, {
                        masked: Boolean(attachment.mask),
                        onToggleMask: attachment.type === 'poll' ? null : () => {
                            attachment.mask = !attachment.mask;
                            block.classList.toggle('is-masked', Boolean(attachment.mask));
                            updatePreview();
                        },
                        onRemove: () => {
                            filesToDelete.add(String(attachment.id));
                            attachmentOrder = attachmentOrder.filter((entry) => entry !== String(attachment.id));
                            removeAttachElements(editPostEditor, id);
                            updatePreview();
                        },
                    });
                    return;
                }
                const file = filesToAdd.find((entry) => entry._attachId === id);
                if (!file) return;
                openAttachSettings(block, {
                    masked: Boolean(file._nyaitterMask),
                    onToggleMask: () => {
                        file._nyaitterMask = !file._nyaitterMask;
                        block.classList.toggle('is-masked', Boolean(file._nyaitterMask));
                        updatePreview();
                    },
                    onRemove: () => {
                        removeAttachElements(editPostEditor, id);
                        const index = filesToAdd.indexOf(file);
                        if (index >= 0) filesToAdd.splice(index, 1);
                        attachmentOrder = attachmentOrder.filter((entry) => entry !== file._attachId);
                        revokeFilePreviewUrl(file);
                        if (file._attachKey) {
                            void deleteFilesViaEdgeFunction([file._attachKey], { asUserId: file._attachUserId });
                            file._attachKey = null;
                            file._attachUserId = null;
                        }
                        updatePreview();
                    },
                });
            });
            editPostEditor.addEventListener('nyaitter-attach-dragstart', () => {
                closeAttachSettings();
                markAttachTrayDropTarget(DOM.editPostModalContent);
            });
            editPostEditor.addEventListener('nyaitter-attach-dragout', (event) => {
                // 本文の外へ持ち出したアタッチメントは、トレイの上で離したら本文から外す。
                const { id, clientX, clientY } = event.detail || {};
                if (!id) return;
                const tray = DOM.editPostModalContent.querySelector('.file-preview-container');
                const rect = tray?.getBoundingClientRect();
                if (!rect || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return;
                removeAttachElements(editPostEditor, id);
                updatePreview();
            });
            updatePreview();
        }
        DOM.editPostModalContent.querySelector('.post-reply-control-button')?.addEventListener('click', () => {
            togglePostReplyControlMenu(DOM.editPostModalContent);
        });
        DOM.editPostModalContent.querySelector('.post-mask-button')?.addEventListener('click', () => {
            handlePostMask(DOM.editPostModalContent);
        });
        DOM.editPostModalContent.querySelector('.post-lock-button')?.addEventListener('click', () => {
            handlePostLock(DOM.editPostModalContent);
        });
        setupPostToolsOverflowObserver(DOM.editPostModalContent);

        DOM.editPostModal.querySelector('#update-post-button').onclick = () =>
            handleUpdatePost(postId, currentAttachments, filesToAdd, Array.from(filesToDelete), onSaved, attachmentOrder);
        DOM.editPostModal.querySelector('.modal-close-btn').onclick = () =>
            closeEditPostModal();

        DOM.editPostModal.querySelector('.attachment-button').onclick = () => {
            DOM.editPostModal.querySelector('#edit-file-input').click();
        };

        DOM.editPostModal.querySelector('#edit-file-input').onchange = (e) => {
            const files = Array.from(e.target.files);
            const usedIds = new Set([
                ...currentAttachments.map((attachment) => String(attachment.id)),
                ...filesToAdd.map((file) => file._attachId).filter(Boolean),
            ]);
            files.forEach((file) => {
                ensureAttachPreviewDataUrl(file);
                if (!file._attachId) file._attachId = createAttachmentId(usedIds);
            });
            filesToAdd.push(...files);
            attachmentOrder.push(...files.map((file) => file._attachId).filter(Boolean));
            updatePreview();
        };

        DOM.editPostModalContent.querySelector('.file-preview-container').onclick = (e) => {
            if (attachTrayClickSuppressed()) return;
            const item = e.target.closest?.('.file-preview-item');
            if (!item) return;
            const id = item.dataset.attachId || '';
            const attachment = currentAttachments.find(
                (a) => String(a.id) === id && !filesToDelete.has(String(a.id)),
            );
            if (attachment) {
                openAttachSettings(item, {
                    masked: Boolean(attachment.mask),
                    onToggleMask: attachment.type === 'poll' ? null : () => {
                        attachment.mask = !attachment.mask;
                        updatePreview();
                    },
                    onRemove: () => {
                        filesToDelete.add(String(attachment.id));
                        attachmentOrder = attachmentOrder.filter((entry) => entry !== String(attachment.id));
                        removeAttachElements(editPostEditor, String(attachment.id));
                        updatePreview();
                    },
                });
                return;
            }
            const file = filesToAdd.find((entry) => entry._attachId === id);
            if (!file) return;
            openAttachSettings(item, {
                masked: Boolean(file._nyaitterMask),
                onToggleMask: () => {
                    file._nyaitterMask = !file._nyaitterMask;
                    updatePreview();
                },
                onRemove: () => {
                    const index = filesToAdd.indexOf(file);
                    if (index >= 0) filesToAdd.splice(index, 1);
                    attachmentOrder = attachmentOrder.filter((entry) => entry !== file._attachId);
                    removeAttachElements(editPostEditor, file._attachId);
                    revokeFilePreviewUrl(file);
                    if (file._attachKey) {
                        void deleteFilesViaEdgeFunction([file._attachKey], { asUserId: file._attachUserId });
                        file._attachKey = null;
                        file._attachUserId = null;
                    }
                    updatePreview();
                },
            });
        };

        DOM.editPostModalContent.querySelector('.file-preview-container').ondragstart = (e) => {
            const item = e.target.closest?.('.file-preview-item');
            if (!item) return;
            const id = item.dataset.attachId || '';
            const attachment = currentAttachments.find(
                (a) => String(a.id) === id && !filesToDelete.has(String(a.id)),
            );
            if (attachment) {
                attachDragItem = { kind: 'existing', attachment, source: DOM.editPostModalContent };
            } else {
                const file = filesToAdd.find((entry) => entry._attachId === id);
                if (!file) return;
                attachDragItem = { kind: 'new', file, source: DOM.editPostModalContent };
            }
            e.dataTransfer?.setData(MARKDOWN_ATTACH_DND_TYPE, 'attach');
            e.dataTransfer?.setData('text/plain', '');
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
        };

        DOM.editPostModal.classList.remove('hidden');
        trackModalOpen('edit-post', hideEditPostModal);
        updatePostToolsOverflow(DOM.editPostModalContent);
        if (editPostEditor) {
            autoResizeMarkdownEditor(editPostEditor);
            editPostEditor.focus();
        }
    } catch (error) {
        console.error(error);
        showAppAlert(error.message || t('post.edit_load_failed'));
    } finally {
        showLoading(false);
    }
}

export async function handleUpdatePost(postId, originalAttachments, filesToAdd, filesToDeleteIds, onSaved = null, attachmentOrder = []) {
    const newContent = getMarkdownEditorValue(
        DOM.editPostModal.querySelector('#edit-post-textarea'),
    ).trim();
    const maskActive = DOM.editPostModal.querySelector('.post-mask-button')?.classList.contains('active') || false;
    const lockActive = DOM.editPostModal.querySelector('.post-lock-button')?.classList.contains('active') || false;
    const replyControlValue = getPostingReplyControl(DOM.editPostModalContent);

    if (!newContent) return showAppAlert(t('post.edit_content_required'));

    const button = DOM.editPostModal.querySelector('#update-post-button');
    if (button) {
        button.disabled = true;
        button.textContent = t('common.saving');
    }
    showLoading(true);

    try {
        if (filesToDeleteIds.length > 0) {
            const keysToDelete = originalAttachments
                .filter((att) => filesToDeleteIds.includes(String(att.id)) && att.key)
                .map((att) => att.key);
            if (keysToDelete.length > 0) {
                await deleteFilesViaEdgeFunction(keysToDelete);
            }
        }

        let newUploadedAttachments = [];
        if (filesToAdd.length > 0) {
            for (const file of filesToAdd) {
                const key = file._attachKey ? file._attachKey : await uploadFileViaEdgeFunction(file);
                file._attachKey = key;
                const fileType = file.type.startsWith('image/')
                    ? 'image'
                    : file.type.startsWith('video/')
                      ? 'video'
                      : file.type.startsWith('audio/')
                        ? 'audio'
                        : 'file';
                newUploadedAttachments.push({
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
        }

        let finalAttachments = originalAttachments
            .filter((att) => !filesToDeleteIds.includes(String(att.id)))
            .map((att) => (att.type === 'poll'
                ? { id: att.id, type: 'poll', poll_id: att.poll_id }
                : att));
        finalAttachments.push(...newUploadedAttachments);
        if (Array.isArray(attachmentOrder) && attachmentOrder.length > 0) {
            const orderIndex = new Map(attachmentOrder.map((id, index) => [String(id), index]));
            finalAttachments = finalAttachments
                .map((att, index) => ({ att, index }))
                .sort((a, b) => {
                    const aOrder = orderIndex.has(String(a.att.id)) ? orderIndex.get(String(a.att.id)) : Number.MAX_SAFE_INTEGER;
                    const bOrder = orderIndex.has(String(b.att.id)) ? orderIndex.get(String(b.att.id)) : Number.MAX_SAFE_INTEGER;
                    return aOrder - bOrder || a.index - b.index;
                })
                .map(({ att }) => att);
        }

        const maskReasonValue = maskActive ? getMaskReason(DOM.editPostModalContent).trim() || null : null;
        await globalThis.NyaitterClientInstance.posts.update(postId, {
            content: newContent,
            attachments: finalAttachments,
            mask: maskActive,
            maskReason: maskReasonValue,
            lock: lockActive,
            replyControl: replyControlValue,
        });

        // 編集結果を全キャッシュと表示中の要素へ即時に反映する
        updateCachedPost(postId, (p) => {
            p.content = newContent;
            p.attachments = finalAttachments.map((att) => {
                if (att?.type === 'poll') {
                    const prev = (Array.isArray(p.attachments) ? p.attachments : [])
                        .find((a) => a?.type === 'poll' && String(a.poll_id) === String(att.poll_id));
                    return prev?.poll ? { ...att, poll: prev.poll } : att;
                }
                return att;
            });
            p.mask = maskActive;
            p.mask_reason = maskReasonValue;
            p.lock = lockActive;
            if (!(p.reply_id || p.replyTo || p.reply_to)) {
                p.reply_control = replyControlValue;
                p.replyControl = replyControlValue;
            }
        });
        for (const element of document.querySelectorAll(`.post[data-post-id="${Number(postId)}"]`)) {
            const renderedPost = element._nyaitterPost;
            if (!renderedPost || Number(renderedPost.id) !== Number(postId)) continue;
            const replacement = await renderPost(renderedPost, renderedPost.author || renderedPost.user || null, {});
            if (replacement) {
                element.replaceWith(replacement);
                finalizePostSizes(replacement);
            }
        }

        closeEditPostModal();
        invalidateTimelinePageCache();
        if (typeof onSaved === 'function') {
            await onSaved();
        }
    } catch (e) {
        console.error(e);
        showAppAlert(t('post.update_failed'));
    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = t('common.save');
        }
        showLoading(false);
    }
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
    if (button) {
        button.innerText = t('post.link_copied');
    }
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
            getPublicProfileCache().delete(currentUserId);
            invalidateProfileTabPageCache(currentUserId, 'posts');
        }
        invalidateTimelinePageCache();
        await router();
    } catch (e) {
        console.error(e);
        showAppAlert(t('post.action_failed', { action: emessage }));
    } finally {
        showLoading(false);
    }
}

export function removePostFromTimeline(postId) {
    const normalizedPostId = Number(postId);
    if (!Number.isInteger(normalizedPostId) || normalizedPostId <= 0) return;

    document
        .querySelectorAll(`.post[data-post-id="${normalizedPostId}"]`)
        .forEach((postElement) => postElement.remove());
}

const REALTIME_METRIC_BUTTON_CLASSES = {
    reply_count: 'reply-button',
    repost_count: 'repost-button',
    like_count: 'like-button',
    star_count: 'star-button',
};

function animateActionCountChange(span) {
    span.classList.remove('post-action-count-changed');
    void span.offsetWidth;
    span.classList.add('post-action-count-changed');
    span.addEventListener(
        'animationend',
        () => span.classList.remove('post-action-count-changed'),
        { once: true },
    );
}

export function applyRealtimePostMetrics(event) {
    const postId = Number(event?.post_id);
    if (!Number.isInteger(postId) || postId <= 0) return;
    const patch = {};
    for (const key of Object.keys(REALTIME_METRIC_BUTTON_CLASSES)) {
        if (event[key] === undefined) continue;
        const value = Number(event[key]);
        if (Number.isFinite(value)) patch[key] = Math.max(0, Math.trunc(value));
    }
    if (Object.keys(patch).length === 0) return;

    updateCachedPost(postId, patch);
    for (const element of document.querySelectorAll(`.post[data-post-id="${postId}"]`)) {
        if (element._nyaitterPost && Number(element._nyaitterPost.id) === postId) {
            Object.assign(element._nyaitterPost, patch);
        }
        for (const [key, className] of Object.entries(REALTIME_METRIC_BUTTON_CLASSES)) {
            if (!(key in patch)) continue;
            const span = element.querySelector(`.${className}`)?.closest('.post-action')?.querySelector('.post-action-count');
            if (!span) continue;
            const previousCount = getActionCount(span);
            setActionCount(span, patch[key]);
            if (Number.isFinite(previousCount) && previousCount !== patch[key]) {
                animateActionCountChange(span);
            }
        }
    }
}

export async function refreshDisplayedPost(postId) {
    const normalizedPostId = Number(postId);
    if (!Number.isInteger(normalizedPostId) || normalizedPostId <= 0) return;
    if (!document.querySelector(`.post[data-post-id="${normalizedPostId}"]`)) return;
    let freshPost = null;
    try {
        const data = await globalThis.NyaitterClientInstance.posts.get(String(normalizedPostId));
        freshPost = data?.post || data;
    } catch (_) {
        return;
    }
    if (!freshPost || Number(freshPost.id) !== normalizedPostId) return;

    updateCachedPost(normalizedPostId, freshPost);
    for (const element of document.querySelectorAll(`.post[data-post-id="${normalizedPostId}"]`)) {
        if (!element.isConnected) continue;
        const renderedPost = element._nyaitterPost && Number(element._nyaitterPost.id) === normalizedPostId
            ? Object.assign(element._nyaitterPost, freshPost)
            : freshPost;
        const replacement = await renderPost(renderedPost, renderedPost.author || renderedPost.user || null, {});
        if (replacement) {
            element.replaceWith(replacement);
            finalizePostSizes(replacement);
        }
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
        removePostFromTimeline(postId);
    } catch (e) {
        console.error(e);
        showAppAlert(t('post.delete_failed'));
    } finally {
        showLoading(false);
    }
}

export function handleReplyClick(postId, username, isPrivate = false) {
    if (!getCurrentUser()) return void showLoginGuidance();
    openPostModal({ id: postId, name: username, isPrivate });
}

export async function handleLike(button, postId) {
    if (!getCurrentUser()) return void showLoginGuidance();
    if (button.disabled) return;
    const optimistic = applyOptimisticPostToggle(button, postId, {
        activeClass: 'liked',
        accountField: 'like',
    });
    button.disabled = true;

    // 楽観的にキャッシュのいいね状態とカウントを更新
    updateCachedPost(postId, (p) => {
        p.liked_by_me = optimistic.isActive;
        p.liked = optimistic.isActive;
        const currentCount = Number(p.like_count ?? p.likes) || 0;
        const newCount = Math.max(0, currentCount + (optimistic.isActive ? 1 : -1));
        p.like_count = newCount;
        p.likes = newCount;
    });

    try {
        const data = await globalThis.NyaitterClientInstance.posts.like(postId);

        optimistic.applyServerState(data.liked, data.updated_likes, data.count);
        // サーバー確定値でキャッシュを更新
        updateCachedPost(postId, (p) => {
            p.liked_by_me = Boolean(data.liked);
            p.liked = Boolean(data.liked);
            p.like_count = Number(data.count) || 0;
            p.likes = Number(data.count) || 0;
        });
        // いいね一覧は所属自体が変わるため、ページキャッシュは丸ごと捨てる
        invalidateProfileTabPageCache(getCurrentUser()?.id, 'likes');
        invalidateTimelinePageCache();
        void markNotificationsReadForPost(postId);
    } catch (e) {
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
        button.disabled = false;
    }
}

export async function handleStar(button, postId) {
    if (!getCurrentUser()) return void showLoginGuidance();
    if (button.disabled) return;
    const optimistic = applyOptimisticPostToggle(button, postId, {
        activeClass: 'starred',
        accountField: 'star',
    });
    button.disabled = true;

    // 楽観的にキャッシュのお気に入り状態とカウントを更新
    updateCachedPost(postId, (p) => {
        p.starred_by_me = optimistic.isActive;
        p.starred = optimistic.isActive;
        const currentCount = Number(p.star_count ?? p.stars) || 0;
        const newCount = Math.max(0, currentCount + (optimistic.isActive ? 1 : -1));
        p.star_count = newCount;
        p.stars = newCount;
    });

    try {
        const data = await globalThis.NyaitterClientInstance.posts.star(postId);

        optimistic.applyServerState(data.starred, data.updated_stars, data.count);
        // サーバー確定値でキャッシュを更新
        updateCachedPost(postId, (p) => {
            p.starred_by_me = Boolean(data.starred);
            p.starred = Boolean(data.starred);
            p.star_count = Number(data.count) || 0;
            p.stars = Number(data.count) || 0;
        });
        // スター一覧は所属自体が変わるため、ページキャッシュは丸ごと捨てる
        invalidateProfileTabPageCache(getCurrentUser()?.id, 'stars');
        invalidateTimelinePageCache();
        void markNotificationsReadForPost(postId);
    } catch (e) {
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
        button.disabled = false;
    }
}

export function handleShowMaskedPost(button) {
    button.disabled = true;
    const postMain = button.parentElement;

    button.remove();

    const postContent = postMain.querySelector('.post-content');
    const postAttach = postMain.querySelector('.attachments-container');

    if (postAttach) {
        postAttach.classList.remove('hidden');

    }
    if (postContent) postContent.classList.remove('hidden');
}

export async function handleFollowToggle(targetUserId, button, isLock = false) {
    if (!getCurrentUser()) return void showLoginGuidance();
    if (button.disabled) return;

    const currentUser = getCurrentUser();
    const originalFollows = Array.isArray(currentUser.follow) ? [...currentUser.follow] : [];
    const wasFollowing = button.classList.contains('follow-button-following');
    const optimisticFollowing = !wasFollowing;
    const followerCountSpan = document.querySelector('#follower-count strong');
    const originalFollowerCount = Number.parseInt(followerCountSpan?.textContent, 10);

    button.disabled = true;
    updateFollowButtonState(button, optimisticFollowing, isLock);

    const nextFollows = new Set(originalFollows.map(Number));
    if (optimisticFollowing) nextFollows.add(Number(targetUserId));
    else nextFollows.delete(Number(targetUserId));
    currentUser.follow = [...nextFollows];

    if (followerCountSpan && Number.isFinite(originalFollowerCount)) {
        followerCountSpan.textContent = String(Math.max(0, originalFollowerCount + (optimisticFollowing ? 1 : -1)));
    }

    try {
        const data = await globalThis.NyaitterClientInstance.users.follow(targetUserId);

        const serverFollowing = Boolean(data?.following);
        updateFollowButtonState(button, serverFollowing, isLock);
        if (Array.isArray(data?.updated_follows)) {
            currentUser.follow = data.updated_follows;
        }
        if (followerCountSpan && Number.isFinite(Number(data?.follower_count))) {
            followerCountSpan.textContent = String(data.follower_count);
        }
        invalidateTimelinePageCache();
        invalidateUserProfilePageCaches(targetUserId);
    } catch (e) {
        updateFollowButtonState(button, wasFollowing, isLock);
        currentUser.follow = originalFollows;
        if (followerCountSpan && Number.isFinite(originalFollowerCount)) {
            followerCountSpan.textContent = String(originalFollowerCount);
        }
        console.error('フォロー切り替えエラー:', e);
        showAppAlert(t('post.follow_update_failed'));
    } finally {
        button.disabled = false;
    }
}

export async function handleDislikePost(postId, menu = null) {
    if (!getCurrentUser()) return showAppAlert(t('common.login_required'));
    menu?.classList.remove('is-visible');
    try {
        await globalThis.NyaitterClientInstance.posts.dislike(String(postId));
        invalidateTimelinePageCache();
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
            document.querySelectorAll('.post[data-action-target-id]').forEach((el) => {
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
        <div class="modal-content nui-modal" style="max-width: 440px; padding: 1.25rem;">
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
                invalidateTimelinePageCache();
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

// サイドバー/プロフィールが動的ハンドラから window 経由で参照する。
window.handleFollowToggle = handleFollowToggle;

const communityNoteCache = new Map();
const communityNoteRequests = new Map();
const COMMUNITY_NOTE_CACHE_TTL_MS = 60_000;
const communityNoteLazyPending = new Map();
let communityNoteLazyObserver = null;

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
    const pending = communityNoteLazyPending.get(postBody);
    if (pending && pending.postId === postId) return;
    communityNoteLazyPending.set(postBody, { post, postId });
    if (!communityNoteLazyObserver) {
        communityNoteLazyObserver = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                const item = communityNoteLazyPending.get(entry.target);
                communityNoteLazyPending.delete(entry.target);
                communityNoteLazyObserver.unobserve(entry.target);
                if (item) void renderCommunityNoteCard(item.post, entry.target, { immediate: true });
            }
        }, { rootMargin: '200px' });
    }
    communityNoteLazyObserver.observe(postBody);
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
        if (typeof postBody.prepend === 'function') {
            postBody.prepend(container);
        } else {
            postBody.appendChild(container);
        }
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
        const noteAuthorId = Number(note.userId);
        const isOwnNote = Boolean(currentUser) && Number.isFinite(noteAuthorId) &&
            Number(currentUser.id) === noteAuthorId;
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
        evaluateBtn.className = 'community-note-evaluate-btn';
        evaluateBtn.textContent = t('post.note_rate');
        let ratingChoicesVisible = false;

        const helpfulBtn = document.createElement('button');
        helpfulBtn.type = 'button';
        helpfulBtn.className = 'community-note-rating-btn';
        helpfulBtn.textContent = t('post.note_helpful');

        const unhelpfulBtn = document.createElement('button');
        unhelpfulBtn.type = 'button';
        unhelpfulBtn.className = 'community-note-rating-btn';
        unhelpfulBtn.textContent = t('post.note_unhelpful');

        const countLabel = document.createElement('span');
        countLabel.className = 'community-note-rating-count';

        const ratedLabel = document.createElement('span');
        ratedLabel.className = 'community-note-rated-label';
        ratedLabel.textContent = t('post.note_rated');
        ratedLabel.hidden = true;

        const canRate =
            Boolean(currentUser) &&
            (!Number.isFinite(noteAuthorId) ||
                Number(currentUser.id) !== noteAuthorId);

        const reasonPanel = document.createElement('div');
        reasonPanel.className = 'community-note-reason-panel';
        reasonPanel.hidden = true;
        let reasonPanelSide = null;
        const selectedReasonCodes = new Set();

        const syncRating = () => {
            const myRating = note.myRating;
            const rated = myRating === true || myRating === false;
            helpfulBtn.classList.toggle(
                'is-active',
                myRating === true,
            );
            unhelpfulBtn.classList.toggle(
                'is-active',
                myRating === false,
            );
            helpfulBtn.hidden = rated || !ratingChoicesVisible;
            unhelpfulBtn.hidden = rated || !ratingChoicesVisible;
            evaluateBtn.hidden = rated || ratingChoicesVisible;
            ratingQuestion.hidden = rated;
            ratedLabel.hidden = !rated;
            if (rated) {
                ratingChoicesVisible = false;
                reasonPanel.hidden = true;
                reasonPanel.innerHTML = '';
                reasonPanelSide = null;
                selectedReasonCodes.clear();
            }
            if (!canRate) {
                evaluateBtn.disabled = true;
                helpfulBtn.disabled = true;
                unhelpfulBtn.disabled = true;
                const reason = currentUser ? t('post.note_own_cannot_rate') : t('post.note_login_to_rate');
                evaluateBtn.title = reason;
                helpfulBtn.title = reason;
                unhelpfulBtn.title = reason;
            }
            if (note.helpfulCount != null) {
                countLabel.textContent =
                    note.helpfulCount > 0
                        ? t('post.note_helpful_with_count', { count: note.helpfulCount })
                        : '';
            }
        };
        syncRating();

        evaluateBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!canRate) return;
            ratingChoicesVisible = true;
            syncRating();
        });

        const handleRate = async (helpful, reasons = []) => {
            try {
                let rateData = null;
                try {
                    rateData = await globalThis.NyaitterClientInstance.notes.rate(note.id, {
                        helpful: Boolean(helpful),
                        ...(Array.isArray(reasons) && reasons.length > 0
                            ? { reasons: reasons.slice(0, 3).map(String) }
                            : {}),
                    });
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

        const renderReasonPanel = async (helpful) => {
            if (!canRate) return;
            const side = helpful ? 'positive' : 'negative';
            if (reasonPanelSide === side && !reasonPanel.hidden) {
                reasonPanel.hidden = true;
                reasonPanel.innerHTML = '';
                reasonPanelSide = null;
                selectedReasonCodes.clear();
                return;
            }
            reasonPanelSide = side;
            selectedReasonCodes.clear();
            reasonPanel.hidden = false;
            reasonPanel.innerHTML = '';

            const loading = document.createElement('span');
            loading.className = 'community-note-reason-loading';
            loading.textContent = t('post.note_reasons_loading');
            reasonPanel.appendChild(loading);

            const { data, error } = await fetchCommunityNoteReasonTags();
            if (reasonPanelSide !== side) return;

            reasonPanel.innerHTML = '';
            const tags =
                !error && Array.isArray(data?.tags)
                    ? data.tags
                          .filter((tag) => String(tag?.side) === side)
                          .slice()
                          .sort(
                              (a, b) =>
                                  (Number(a?.sortOrder) || 0) -
                                  (Number(b?.sortOrder) || 0),
                          )
                    : [];

            const chipWrap = document.createElement('div');
            chipWrap.className = 'community-note-reason-chips';

            const chipButtons = [];
            // 理由の確定ボタン。syncChips から参照するため chips 生成前に宣言する。
            const confirmBtn = document.createElement('button');
            const syncChips = () => {
                const atLimit = selectedReasonCodes.size >= 3;
                chipButtons.forEach((btn) => {
                    const code = btn.dataset.reasonCode;
                    const selected = selectedReasonCodes.has(code);
                    btn.classList.toggle('is-selected', selected);
                    btn.setAttribute(
                        'aria-pressed',
                        selected ? 'true' : 'false',
                    );
                    btn.disabled = !selected && atLimit;
                });
                if (confirmBtn) {
                    confirmBtn.disabled = selectedReasonCodes.size === 0;
                }
            };

            tags.forEach((tag) => {
                const code = String(tag?.code || '').trim();
                if (!code) return;
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'community-note-reason-chip';
                chip.dataset.reasonCode = code;
                chip.textContent = String(tag?.label || code);
                if (tag?.description) chip.title = String(tag.description);
                chip.setAttribute('aria-pressed', 'false');
                chip.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (selectedReasonCodes.has(code)) {
                        selectedReasonCodes.delete(code);
                    } else if (selectedReasonCodes.size < 3) {
                        selectedReasonCodes.add(code);
                    } else {
                        showToast(t('post.note_reasons_max'));
                    }
                    syncChips();
                });
                chipButtons.push(chip);
                chipWrap.appendChild(chip);
            });

            if (chipButtons.length > 0) {
                reasonPanel.appendChild(chipWrap);
            } else {
                const empty = document.createElement('span');
                empty.className = 'community-note-reason-loading';
                empty.textContent =
                    t('post.note_reasons_failed');
                reasonPanel.appendChild(empty);
            }

            const actions = document.createElement('div');
            actions.className = 'community-note-reason-actions';

            confirmBtn.type = 'button';
            confirmBtn.className =
                'community-note-reason-confirm nui-button';
            confirmBtn.textContent = t('post.note_rate_with_reason');
            confirmBtn.disabled = true;

            const noReasonBtn = document.createElement('button');
            noReasonBtn.type = 'button';
            noReasonBtn.className = 'community-note-reason-skip';
            noReasonBtn.textContent = t('post.note_rate_without_reason');

            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'community-note-reason-cancel';
            cancelBtn.textContent = t('common.cancel');

            const setBusy = (busy) => {
                confirmBtn.disabled = busy || selectedReasonCodes.size === 0;
                noReasonBtn.disabled = busy;
                cancelBtn.disabled = busy;
                chipButtons.forEach((btn) => {
                    btn.disabled =
                        busy ||
                        (!selectedReasonCodes.has(btn.dataset.reasonCode) &&
                            selectedReasonCodes.size >= 3);
                });
            };

            confirmBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (selectedReasonCodes.size === 0) return;
                setBusy(true);
                const ok = await handleRate(helpful, [
                    ...selectedReasonCodes,
                ]);
                if (!ok) {
                    setBusy(false);
                    showAppAlert(t('post.note_rate_failed'));
                }
            });
            noReasonBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                setBusy(true);
                const ok = await handleRate(helpful, []);
                if (!ok) {
                    setBusy(false);
                    showAppAlert(t('post.note_rate_failed'));
                }
            });
            cancelBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                reasonPanel.hidden = true;
                reasonPanel.innerHTML = '';
                reasonPanelSide = null;
                selectedReasonCodes.clear();
            });

            actions.append(confirmBtn, noReasonBtn, cancelBtn);
            reasonPanel.appendChild(actions);
            syncChips();
        };

        helpfulBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (helpfulBtn.disabled) return;
            renderReasonPanel(true);
        });
        unhelpfulBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (unhelpfulBtn.disabled) return;
            renderReasonPanel(false);
        });

        ratingWrap.append(
            ratingQuestion,
            evaluateBtn,
            helpfulBtn,
            unhelpfulBtn,
            ratedLabel,
            countLabel,
            reasonPanel,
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

export function openCommunityNoteModal(postId, post, postBody) {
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
        <div class="community-note-modal-content nui-modal" style="width: min(560px, calc(100vw - 2rem)); padding: 1.5rem;">
            <button type="button" class="modal-close-btn" id="community-note-modal-close" aria-label="${t('common.close')}">×</button>
            <div class="community-note-modal-title nui-modal-title">${t('post.note_create_title')}</div>

            <div class="community-note-modal-field">
                <label class="community-note-modal-label" for="community-note-content">${t('post.note_content_label')}</label>
                <textarea id="community-note-content" class="community-note-modal-textarea nui-input" rows="6" maxlength="1000" placeholder="${t('post.note_content_placeholder')}"></textarea>
                <div class="community-note-modal-count" id="community-note-content-count">0 / 1000</div>
            </div>

            <div class="community-note-modal-field" id="community-note-reasons-field">
                <label class="community-note-modal-label">${t('post.note_reason_label')}</label>
                <div class="community-note-modal-reasons" id="community-note-reasons-list">
                    <div class="community-note-modal-reasons-loading">${t('post.loading_ellipsis')}</div>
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
