import { t, getLanguage } from './i18n.js';
import { autoTranslateEnabled, whenVisible } from './translate.js';
import { registerRankAvatar } from './rankAvatarIntegration.js';
import { ICONS, createIconElement } from '../icons.js';
import {
    getCurrentUser,
    getSelectedFiles,
} from '../state.js';
import {
    cacheUser,
    getCachedUser,
    getCachedUserByHandleId,
    cacheUsers,
    getDisplayedPostElements,
} from './cache.js';
import { getEmoji, emoji_picker_create } from './format.js';
import { renderNyarkDown, attachNyarkDownAnimation, observeNyarkDownVisibility } from './nyarkdown.js';
import { findAttachReferences, countEffectiveCharacters } from './nyarkdown.js';
// The report modal lives in the admin screen bundle, which is loaded on
// navigation; import it on first use so the timeline does not pay for it.
const openReportModal = async (...args) => (await import('../screens/adminScreen.js')).openReportModal(...args);
const openModerationModal = async (...args) => (await import('../screens/adminScreen.js')).openModerationModal(...args);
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
export const markNotificationsReadForPost = async (...args) =>
    (await import('./notifications.js')).markNotificationsReadForPost(...args);
import {
    escapeHTML,
    getUserIconUrl,
    getSafeHttpUrl,
    getUserDisplayId,
    formatPostTimestamp,
    formatScheduledTimestamp,
    appendUrlCard,
    showLoginGuidance,
    renderGroupBadgesElement,
    getGroupIconUrl,
    getServerClientLimits,
    normalizeClientInputRange,
} from '../utils/helpers.js';
import { positionElementRelativeToAnchor } from '../utils/viewport.js';

export const METRICS_FALLBACK = '?';

// アクションボタンの数値は 0 のとき表示しない。
// 大きな数値は表示言語の慣習で丸める（日本語は万・億、英語などは K・M）。
// 丸めた数値と 0 は、表示から実数を戻せるよう属性にも保持する。
let actionCountFormatter = null;
let actionCountFormatterLang = null;
let actionCountPlainLimit = 0;

function ensureActionCountFormatter() {
    const lang = getLanguage();
    if (!actionCountFormatter || actionCountFormatterLang !== lang) {
        actionCountFormatter = new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 1 });
        actionCountFormatterLang = lang;
        // 丸めも区切りも入らず数字のまま出る範囲を、言語ごとに確かめる。
        actionCountPlainLimit = actionCountFormatter.format(9999) === '9999'
            ? 10000
            : actionCountFormatter.format(999) === '999' ? 1000 : 0;
    }
}

export function formatActionCount(count) {
    ensureActionCountFormatter();
    if (Number.isInteger(count) && count >= 0 && count < actionCountPlainLimit) {
        return String(count);
    }
    return actionCountFormatter.format(count);
}

export function setActionCount(span, value) {
    if (!span) return;
    const num = Number(value);
    if (Number.isFinite(num)) {
        const count = Math.max(0, num);
        if (count === 0) {
            span.setAttribute('data-count', count);
            if (span.firstChild) span.textContent = '';
            return;
        }
        ensureActionCountFormatter();
        if (count > 0 && Number.isInteger(count) && count < actionCountPlainLimit) {
            if (span.hasAttribute('data-count')) span.removeAttribute('data-count');
            span.textContent = String(count);
            return;
        }
        span.setAttribute('data-count', count);
        if (count > 0) span.textContent = actionCountFormatter.format(count);
        else if (span.firstChild) span.textContent = '';
    } else {
        span.removeAttribute('data-count');
        span.textContent = value == null ? '' : String(value);
    }
}

export function getActionCount(span) {
    if (!span) return NaN;
    return Number.parseInt(span.getAttribute('data-count') ?? span.textContent, 10);
}

const actionCountAnimatedAt = new WeakMap();
function animateActionCountChange(span) {
    // 連続で変わる間はアニメーションを作り直さない。数値自体は毎回更新する。
    const now = performance.now();
    if (now - (actionCountAnimatedAt.get(span) || 0) < 250) return;
    actionCountAnimatedAt.set(span, now);
    span.animate(
        [
            { opacity: 0.25, transform: 'translateY(4px)' },
            { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 250, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
    );
}

export function setActionCountAnimated(span, value) {
    if (!span) return;
    const previousCount = getActionCount(span);
    setActionCount(span, value);
    const nextCount = getActionCount(span);
    if (Number.isFinite(previousCount) && Number.isFinite(nextCount) && previousCount !== nextCount) {
        animateActionCountChange(span);
    }
}

// アップロードはファイルを選んだ時点で読み込む。
export async function uploadFileViaEdgeFunction(...args) {
    return (await import('./uploads.js')).uploadFileViaEdgeFunction(...args);
}

export async function deleteFilesViaEdgeFunction(...args) {
    return (await import('./uploads.js')).deleteFilesViaEdgeFunction(...args);
}

let blockedIdsCacheSource = null;
let mutedIdsCacheSource = null;
let blockedIdsCache = null;
function blockedIdsFor(currentUser) {
    const block = currentUser.block || [];
    const mute = currentUser.mute || [];
    if (blockedIdsCacheSource !== block || mutedIdsCacheSource !== mute) {
        blockedIdsCacheSource = block;
        mutedIdsCacheSource = mute;
        blockedIdsCache = new Set([...block, ...mute].map((id) => Number(id)));
    }
    return blockedIdsCache;
}

export function filterBlockedPosts(posts) {
    const currentUser = getCurrentUser();
    if (!currentUser || !Array.isArray(posts)) return posts || [];
    const blockedIds = blockedIdsFor(currentUser);
    return posts.filter((post) => {
        const authorId = Number(post?.author?.id ?? post?.userid);
        return !blockedIds.has(authorId);
    });
}

// 同時描画で同じ言及先を重ねて取得しないよう、進行中の取得を共有する。
// 解決できなかった言及先はしばらく再取得しない。存在しないIDや
// メールアドレスのような文字列が、描画のたびに取得待ちを起こすため。
const handleFetchInFlight = new Map();
const userIdFetchInFlight = new Map();
const unresolvedMentionUntil = new Map();
const UNRESOLVED_MENTION_TTL_MS = 60000;
let unresolvedCleanupAtSize = 1000;
let unresolvedCleanupAtTime = 0;

function isMentionUnresolved(key) {
    const until = unresolvedMentionUntil.get(key);
    if (until === undefined) return false;
    if (until > Date.now()) return true;
    unresolvedMentionUntil.delete(key);
    return false;
}

function markMentionUnresolved(key) {
    // 控えが多い間は登録のたびに全件を走査しない。件数が増えたときか、
    // 前回の掃除から時間が経ったときだけ期限切れを掃除する。
    if (unresolvedMentionUntil.size >= unresolvedCleanupAtSize
        || (unresolvedMentionUntil.size > 1000 && Date.now() - unresolvedCleanupAtTime > UNRESOLVED_MENTION_TTL_MS)) {
        const now = Date.now();
        unresolvedCleanupAtTime = now;
        for (const [entryKey, until] of unresolvedMentionUntil) {
            if (until <= now) unresolvedMentionUntil.delete(entryKey);
        }
        unresolvedCleanupAtSize = Math.max(1000, unresolvedMentionUntil.size + 1000);
    }
    unresolvedMentionUntil.set(key, Date.now() + UNRESOLVED_MENTION_TTL_MS);
}

function fetchUserByHandle(handle) {
    const key = handle.toLowerCase();
    let inFlight = handleFetchInFlight.get(key);
    if (!inFlight) {
        inFlight = globalThis.NyaitterClientInstance.users.get(`@${handle}`).catch(() => null);
        handleFetchInFlight.set(key, inFlight);
        inFlight.then((data) => {
            if (handleFetchInFlight.get(key) === inFlight) handleFetchInFlight.delete(key);
            const user = data?.user || data;
            if (user && Number.isInteger(Number(user.id))) cacheUsers([user]);
            if (!getCachedUserByHandleId(handle)) {
                markMentionUnresolved(`handle:${key}`);
            }
        });
    }
    return inFlight;
}

function fetchUsersByIds(userIds) {
    const waits = [];
    const newIds = [];
    for (const userId of userIds) {
        const inFlight = userIdFetchInFlight.get(userId);
        if (inFlight) waits.push(inFlight);
        else newIds.push(userId);
    }
    if (newIds.length > 0) {
        const batch = globalThis.NyaitterClientInstance.users
            .getBatch(newIds)
            .catch(() => null)
            .then((data) => {
                const users = Array.isArray(data?.users) ? data.users : [];
                for (const user of users) {
                    if (user && Number.isInteger(Number(user.id))) cacheUser(user);
                }
                for (const userId of newIds) {
                    if (!getCachedUser(userId)) markMentionUnresolved(`id:${userId}`);
                }
            });
        for (const userId of newIds) {
            userIdFetchInFlight.set(userId, batch);
            batch.then(() => {
                if (userIdFetchInFlight.get(userId) === batch) {
                    userIdFetchInFlight.delete(userId);
                }
            });
            waits.push(batch);
        }
    }
    return Promise.all(waits);
}

export async function ensureMentionedUsersCached(contents = []) {
    const mentionRegex = /@(\d+)/g;
    const handleMentionRegex = /@([A-Za-z0-9._~!$()*,-]{1,32})/g;
    const numericHashtagRegex = /#(\d+)(?=$|[<>\/@#\s])/g;
    const missingUserIds = new Set();
    const missingHandles = new Set();

    contents.forEach((content) => {
        if (!content || typeof content !== 'string') return;
        const hasAt = content.includes('@');
        const hasHash = content.includes('#');
        if (!hasAt && !hasHash) return;
        for (const regex of [mentionRegex, numericHashtagRegex]) {
            if (regex === mentionRegex && !hasAt) continue;
            if (regex === numericHashtagRegex && !hasHash) continue;
            regex.lastIndex = 0;
            let match;
            while ((match = regex.exec(content)) !== null) {
                const userId = parseInt(match[1], 10);
                if (
                    Number.isInteger(userId)
                    && !getCachedUser(userId)
                    && !isMentionUnresolved(`id:${userId}`)
                ) {
                    missingUserIds.add(userId);
                }
            }
        }
        if (!hasAt) return;
        handleMentionRegex.lastIndex = 0;
        let handleMatch;
        while ((handleMatch = handleMentionRegex.exec(content)) !== null) {
            const token = handleMatch[1];
            if (/^\d+$/.test(token)) continue;
            if (
                !getCachedUserByHandleId(token)
                && !isMentionUnresolved(`handle:${token.toLowerCase()}`)
            ) {
                missingHandles.add(token);
            }
        }
    });

    if (missingUserIds.size === 0 && missingHandles.size === 0) return;

    try {
        // IDとハンドルは互いに待たず、並列に取得する。
        const waits = [];
        if (missingUserIds.size > 0) {
            waits.push(fetchUsersByIds([...missingUserIds]));
        }
        if (missingHandles.size > 0) {
            waits.push(Promise.all(
                [...missingHandles].map((handle) => fetchUserByHandle(handle)),
            ).then((resolved) => {
                for (const data of resolved) {
                    const user = data?.user || data;
                    if (user && Number.isInteger(Number(user.id))) cacheUsers([user]);
                }
            }));
        }
        await Promise.all(waits);
    } catch (_) {}
}

// いいね・スターのID一覧は差し替えで更新されるため、一覧そのものを
// 鍵に集合を控え、ポストごとに一覧を走査しない。
const reactionIdSets = new WeakMap();

export function isPostReactionActive(post, serverField, accountField) {
    const serverState = post?.[serverField];
    if (typeof serverState === 'boolean') return serverState;

    const currentUser = getCurrentUser();
    const postId = Number(post?.id);
    const ids = currentUser?.[accountField];
    if (!Number.isFinite(postId) || !Array.isArray(ids)) return false;
    let idSet = reactionIdSets.get(ids);
    if (!idSet) {
        idSet = new Set(ids.map((id) => Number(id)));
        reactionIdSets.set(ids, idSet);
    }
    return idSet.has(postId);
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

// 翻訳の表示は、対象のポストが見えてから読み込む。
let postTranslationModule = null;
let postTranslationPromise = null;
function loadPostTranslation() {
    if (!postTranslationPromise) {
        postTranslationPromise = import('./postTranslation.js').then(
            (module) => {
                module.registerPostTranslationDeps({
                    connectPostAnimation,
                    disconnectPostAnimation,
                });
                postTranslationModule = module;
                return module;
            },
            (error) => {
                postTranslationPromise = null;
                throw error;
            },
        );
    }
    return postTranslationPromise;
}

function setupPostTranslationNow(post, postBody, userCache) {
    if (postTranslationModule) {
        postTranslationModule.setupPostTranslationNow(post, postBody, userCache);
        return;
    }
    void loadPostTranslation().then(
        (module) => module.setupPostTranslationNow(post, postBody, userCache),
        (error) => console.error(error),
    );
}

function setupPostTranslation(post, postBody, userCache) {
    if (!autoTranslateEnabled()) return;
    const maskReason = typeof post.mask_reason === 'string' ? post.mask_reason.trim() : '';
    if (!post.content && !maskReason) return;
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

// ポストメニューは開く操作が起きてから読み込む。
let postMenuModule = null;
let postMenuPromise = null;
function loadPostMenu() {
    if (!postMenuPromise) {
        postMenuPromise = import('./postMenu.js').then(
            (module) => {
                module.registerPostMenuDeps({
                    openReportModal,
                    openModerationModal,
                    openCommunityNoteModal,
                    removePostFromTimeline,
                    renderPost,
                });
                postMenuModule = module;
                return module;
            },
            (error) => {
                postMenuPromise = null;
                throw error;
            },
        );
    }
    return postMenuPromise;
}

// 添付の表示は添付のあるポストを描くときに読み込む。
let postAttachmentsModule = null;
let postAttachmentsPromise = null;
function loadPostAttachments() {
    if (!postAttachmentsPromise) {
        postAttachmentsPromise = import('./postAttachments.js').then(
            (module) => {
                postAttachmentsModule = module;
                return module;
            },
            (error) => {
                postAttachmentsPromise = null;
                throw error;
            },
        );
    }
    return postAttachmentsPromise;
}

export function preloadPostAttachments() {
    void loadPostAttachments().catch(() => {});
}

// いいねやメニューなどの操作が始まる前に、必要な分を先に読み込む。
export function preloadPostInteractions() {
    void loadPostMenu().catch(() => {});
    void loadPostActions().catch(() => {});
}

// ポストの骨格は表示言語の文言が変わらない間、解釈済みの要素を複製して使う。
let postSkeleton = null;
let postSkeletonKey = null;
function clonePostSkeleton() {
    const menuLabel = t('post.menu');
    const replyLabel = t('post.reply_generic');
    const likeLabel = t('nav.likes');
    const starLabel = t('nav.stars');
    const repostLabel = t('post.repost');
    const impressionLabel = t('post.average_engagement');
    if (!postSkeleton
        || postSkeletonKey[0] !== menuLabel
        || postSkeletonKey[1] !== replyLabel
        || postSkeletonKey[2] !== likeLabel
        || postSkeletonKey[3] !== starLabel
        || postSkeletonKey[4] !== repostLabel
        || postSkeletonKey[5] !== impressionLabel) {
        const action = (className, label, title) =>
            `<span class="post-action"><button class="${className} nui-button-secondary"${title ? ` title="${escapeHTML(title)}"` : ''} aria-label="${escapeHTML(label)}"></button><span class="post-action-count"></span></span>`;
        const holder = document.createElement('template');
        holder.innerHTML =
            '<div class="post nui-card" data-nui="card">' +
            '<a class="user-icon-link"><img class="user-icon nui-avatar"></a>' +
            '<div class="post-main">' +
            '<div class="post-header has-post-menu">' +
            '<div class="post-author-block">' +
            '<a class="post-author"><span class="post-author-name"></span></a>' +
            '<span class="post-author-extra"><span class="post-author-id nui-list-meta"></span></span>' +
            '</div>' +
            '<span class="post-time nui-list-meta"></span>' +
            `<button type="button" class="post-menu-btn" title="${escapeHTML(menuLabel)}" aria-label="${escapeHTML(menuLabel)}"></button>` +
            '</div>' +
            '<div class="post-body"><div class="post-content"></div></div>' +
            '<div class="post-actions nui-actions">' +
            action('reply-button', replyLabel) +
            action('repost-button', repostLabel) +
            action('like-button', likeLabel) +
            action('impression-button', impressionLabel, impressionLabel) +
            action('star-button', starLabel) +
            '</div>' +
            '</div></div>';
        postSkeleton = holder.content.firstChild;
        postSkeletonKey = [menuLabel, replyLabel, likeLabel, starLabel, repostLabel, impressionLabel];
    }
    return postSkeleton.cloneNode(true);
}

export async function renderPost(post, author, options = {}) {
    if (!post) return null;
    if (post.unknown) return renderUnknownPostReference(post);
    if (filterBlockedPosts([post]).length === 0) return null;
    const postAttachmentsLoad = Array.isArray(post.attachments) && post.attachments.length > 0
        ? loadPostAttachments().catch(() => null)
        : null;
    if (Array.isArray(post.attachments) && post.attachments.some((attachment) => attachment?.type === 'poll' && attachment.poll)) {
        await loadPollView().catch(() => null);
    }
    if (typeof post.content === 'string' && (post.content.includes('@') || post.content.includes('#'))) {
        await ensureMentionedUsersCached([post.content]);
    }

    const {
        isNested = false,
        isDirectReply = false,
        userCache = new Map(),
        isPinned = false,
        clampHeight = false,
        quoteDepth = 0,
        onReportClick,
        hideGroupIndicator = false,
        forceDetailedDate = false,
        readOnly = false,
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
            if (!readOnly) deletedPostWrapper.dataset.postId = post.id;

            const deletedPostMain = document.createElement('div');
            deletedPostMain.className = 'post-main';

            const repostIndicator = document.createElement('div');
            repostIndicator.className = 'repost-indicator nui-help-text';
            repostIndicator.innerHTML = `${ICONS.repost} <a href="#profile/${encodeURIComponent(authorOfRepost.id)}">${getEmoji(escapeHTML(authorOfRepost.name))}</a><span>${t('post.reposted_by_suffix')}</span>`;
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
        });
        if (!postEl) return null;

        if (!readOnly) {
            postEl.dataset.postId = post.id;
            postEl.dataset.actionTargetId = originalPost.id;
        }

        const repostedPostMain = postEl.querySelector('.post-main');
        if (repostedPostMain) {
            const repostIndicator = document.createElement('div');
            repostIndicator.className = 'repost-indicator nui-help-text';
            repostIndicator.innerHTML = `${ICONS.repost} <a href="#profile/${encodeURIComponent(authorOfRepost.id)}">${getEmoji(escapeHTML(authorOfRepost.name))}</a><span>${t('post.reposted_by_suffix')}</span>`;
            repostedPostMain.prepend(repostIndicator);

            const postHeader = repostedPostMain.querySelector('.post-header');
            if (postHeader) {
                postHeader.querySelector('.post-menu-btn')?.remove();
                postHeader.querySelector('.post-menu')?.remove();
                postHeader.classList.remove('has-post-menu');

                if (
                    getCurrentUser() &&
                    !readOnly &&
                    !isNested &&
                    (Number(getCurrentUser().id) === Number(post.userid) || getCurrentUser().admin)
                ) {
                    postHeader.classList.add('has-post-menu');
                    const menuBtn = document.createElement('button');
                    menuBtn.type = 'button';
                    menuBtn.className = 'post-menu-btn';
                    menuBtn.title = t('post.menu');
                    menuBtn.setAttribute('aria-label', t('post.menu'));
                    let menu = null;
                    menuBtn._ensurePostMenu = () => {
                        if (menu) return menu;
                        if (postMenuModule) {
                            menu = postMenuModule.buildRepostMenu(postHeader, post);
                            return menu;
                        }
                        return loadPostMenu().then((module) => {
                            if (!menu) menu = module.buildRepostMenu(postHeader, post);
                            return menu;
                        });
                    };
                    postHeader.appendChild(menuBtn);
                }
            }
        }
        return postEl;
    }

    if (!author && !post.author) return null;

    const postEl = clonePostSkeleton();
    if (!readOnly) {
        postEl.setAttribute('data-post-id', post.id);
        postEl.setAttribute('data-action-target-id', post.id);
    }
    postEl._nyaitterPost = post;
    postEl._displayAuthor = displayAuthor;

    const userIconLink = postEl.children[0];
    userIconLink.setAttribute('href', `#profile/${displayAuthor.id}`);
    const userIcon = userIconLink.children[0];
    userIcon.setAttribute('src', getUserIconUrl(displayAuthor));
    registerRankAvatar(userIcon, displayAuthor);
    userIcon.setAttribute('alt', `${displayAuthor.name}'s icon`);

    const postMain = postEl.children[1];
    const postHeader = postMain.children[0];
    const postBody = postMain.children[1];
    const actionsDiv = postMain.children[2];
    const menuBtn = postHeader.children[2];

    if (isPinned) {
        const pinnedDiv = document.createElement('div');
        pinnedDiv.className = 'pinned-indicator nui-help-text';
        pinnedDiv.innerHTML = `${ICONS.pin} <span>${t('post.pinned')}</span>`;
        postMain.insertBefore(pinnedDiv, postHeader);
    } else if (!isDirectReply) {
        if (post.reply_to_post && post.reply_to_post.author) {
            const replyDiv = document.createElement('div');
            replyDiv.className = 'replying-to nui-help-text';
            replyDiv.innerHTML = `<span>${t('post.replying_to_prefix')}</span><a href="#profile/${encodeURIComponent(post.reply_to_post.author.id)}">@${getEmoji(escapeHTML(post.reply_to_post.author.name))}</a><span>${t('post.replying_to_suffix')}</span>`;
            postMain.insertBefore(replyDiv, postHeader);
        } else if (post.reply_to_user_id && post.reply_to_user_name) {
            const replyDiv = document.createElement('div');
            replyDiv.className = 'replying-to nui-help-text';
            replyDiv.innerHTML = `<span>${t('post.replying_to_prefix')}</span><a href="#profile/${encodeURIComponent(post.reply_to_user_id)}">@${getEmoji(escapeHTML(post.reply_to_user_name))}</a><span>${t('post.replying_to_suffix')}</span>`;
            postMain.insertBefore(replyDiv, postHeader);
        } else if (post.reply_to_post?.unknown) {
            const replyDiv = document.createElement('div');
            replyDiv.className = 'replying-to nui-help-text';
            replyDiv.innerHTML = `<span>${t('post.reply_unknown')}</span>`;
            postMain.insertBefore(replyDiv, postHeader);
        } else if (post.reply_to_post || post.reply_to || post.reply_id || post.replyTo) {
            const replyDiv = document.createElement('div');
            replyDiv.className = 'replying-to nui-help-text';
            replyDiv.innerHTML = `<span>${t('post.reply_generic')}</span>`;
            postMain.insertBefore(replyDiv, postHeader);
        }
    }

    const authorBlock = postHeader.children[0];
    const authorLink = authorBlock.children[0];
    authorLink.setAttribute('href', `#profile/${displayAuthor.id}`);
    const authorName = authorLink.children[0];
    const authorNameHtml = getEmoji(escapeHTML(displayAuthor.name || t('dm.unknown_name')));
    if (authorNameHtml.includes('<') || authorNameHtml.includes('&')) {
        authorName.innerHTML = authorNameHtml;
    } else {
        authorName.textContent = authorNameHtml;
    }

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

    const authorExtra = authorBlock.children[1];
    const authorId = authorExtra.children[0];
    const groupBadgesEl = renderGroupBadgesElement(displayAuthor, { maxCount: Infinity });
    if (groupBadgesEl) {
        authorExtra.insertBefore(groupBadgesEl, authorId);
    }
    authorId.textContent = getUserDisplayId(displayAuthor);

    const postTime = postHeader.children[1];
    const postScheduledAt = post.scheduled_at || post.scheduledAt || null;
    postTime.textContent = postScheduledAt
        ? formatScheduledTimestamp(postScheduledAt, forceDetailedDate ? 'absolute_24' : undefined)
        : formatPostTimestamp(post, forceDetailedDate ? 'absolute_24' : undefined);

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
        postHeader.insertBefore(groupIndicator, menuBtn);
    } else if (post.announcement) {
        const announcementIndicator = document.createElement('span');
        announcementIndicator.className = 'group-post-indicator';
        const announcementLabel = document.createElement('span');
        announcementLabel.textContent = t('timeline.tab.announcements');
        announcementIndicator.appendChild(announcementLabel);
        postHeader.insertBefore(announcementIndicator, menuBtn);
    }

    if (post.private || post.lock) {
        const lockIndicator = document.createElement('span');
        lockIndicator.className = 'post-lock-indicator';
        lockIndicator.title = t('post.private');
        lockIndicator.setAttribute('aria-label', t('post.private'));
        lockIndicator.appendChild(createIconElement('lock'));
        postHeader.insertBefore(lockIndicator, menuBtn);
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
        postHeader.insertBefore(indicator, menuBtn);
    }

    const menuCurrentUser = getCurrentUser();
    if (menuCurrentUser && !readOnly) {
        const currentUser = menuCurrentUser;
        const isPostOwner = Number(currentUser.id) === Number(post.userid || post.userId);
        const postGroupId = post.groupId ?? post.group_id ?? null;
        const canModeratePost = postGroupId
            ? (post.group?.can_moderate ?? Boolean(options.groupModerator))
            : Boolean(currentUser.admin);

        let menu = null;
        menuBtn._ensurePostMenu = () => {
            if (menu) return menu;
            const context = {
                post,
                displayAuthor,
                currentUser,
                isPostOwner,
                canModeratePost,
                isSimpleRepost,
                onReportClick,
                author,
                options,
                postEl,
                postHeader,
            };
            if (postMenuModule) {
                menu = postMenuModule.buildPostMenu(context);
                return menu;
            }
            return loadPostMenu().then((module) => {
                if (!menu) menu = module.buildPostMenu(context);
                return menu;
            });
        };
    } else {
        postHeader.classList.remove('has-post-menu');
        menuBtn.remove();
    }

    // 本文中のアタッチメント要素が参照する添付は、本文の位置に表示し、下部には出さない。
    const postAttachments = Array.isArray(post.attachments) ? post.attachments : [];
    const attachmentsById = postAttachments.length > 0 ? new Map() : null;
    const allImageUrls = [];
    const imageIndexById = postAttachments.length > 0 ? new Map() : null;
    for (const attachment of postAttachments) {
        attachmentsById.set(String(attachment.id), attachment);
        if (attachment.type !== 'image') continue;
        const imageUrl = getSafeHttpUrl(globalThis.NyaitterClientConfig.userFileUrl(attachment.key));
        if (!imageUrl) continue;
        imageIndexById.set(String(attachment.id), allImageUrls.length);
        allImageUrls.push(imageUrl);
    }
    const referencedAttachIds = postAttachments.length > 0
        ? new Set(findAttachReferences(post.content || '').filter((id) => attachmentsById.has(id)))
        : null;
    const remainingAttachments = referencedAttachIds && referencedAttachIds.size > 0
        ? postAttachments.filter((attachment) => !referencedAttachIds.has(String(attachment.id)))
        : postAttachments;
    let buildPostAttachmentItem = null;
    if ((referencedAttachIds && referencedAttachIds.size > 0)
        || (!isNested && remainingAttachments.length > 0)) {
        const attachmentsModule = postAttachmentsModule
            || (await postAttachmentsLoad);
        if (attachmentsModule) {
            buildPostAttachmentItem = (attachment) => attachmentsModule.buildPostAttachmentItem(
                attachment,
                { post, readOnly, imageIndexById, allImageUrls, renderPostPoll },
            );
        }
    }
    let inlineAttachUsed = null;
    const renderInlineAttachment = attachmentsById ? (id) => {
        if (!attachmentsById.has(id)) return null;
        if (!inlineAttachUsed) inlineAttachUsed = new Set();
        if (inlineAttachUsed.has(id)) return '';
        inlineAttachUsed.add(id);
        return `<span class="markdown-attach-slot" data-attach-id="${escapeHTML(id)}"></span>`;
    } : () => null;

    const postContent = postBody.children[0];
    if (post.content) {
        if (post.mask) postContent.classList.add('hidden');
        const contentHtml = renderNyarkDown(
            post.content,
            userCache,
            { allowMarkdown: true, allowContentDecorations: true, allowAnimations: true, renderAttachment: renderInlineAttachment },
        );
        postContent.innerHTML = contentHtml;
        if (referencedAttachIds && referencedAttachIds.size > 0) {
            postContent.querySelectorAll('.markdown-attach-slot').forEach((slot) => {
                const attachment = attachmentsById.get(slot.dataset.attachId || '');
                const item = attachment && buildPostAttachmentItem ? buildPostAttachmentItem(attachment) : null;
                if (item) slot.replaceWith(item);
                else slot.remove();
            });
        }
        if (contentHtml.includes('nd-animation-data')) connectPostAnimation(postContent);
        if (!post.mask) {
            appendUrlCard(postBody, post.content, {
                hasExistingQuote: Boolean(post.repost_to && post.reposted_post),
                renderPost,
                options,
            });
        }
    } else {
        postContent.remove();
    }

    if (post.mask) {
        const postAlert = document.createElement('button');
        postAlert.className = 'post-mask-alert nui-button-secondary';
        const maskReason = typeof post.mask_reason === 'string' ? post.mask_reason.trim() : '';
        const maskIcon = document.createElement('span');
        maskIcon.className = 'post-mask-alert-icon';
        maskIcon.appendChild(createIconElement('eyeOff'));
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
                const itemDiv = buildPostAttachmentItem ? buildPostAttachmentItem(attachment) : null;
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
    }

    // 集約済みでノートが無いポストは、可視監視も取得も要らない。
    if (!readOnly && !(Array.isArray(post.community_notes) && post.community_notes.length === 0)) {
        renderCommunityNoteCard(post, postBody);
    }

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

    if (!readOnly) setupPostTranslation(post, postBody, userCache);
    if (isNested) {
        actionsDiv.remove();
    } else {
        const actionTargetPost = isSimpleRepost && post.reposted_post ? post.reposted_post : post;

        if (actionTargetPost) {
            // ボタンはアイコンだけを持ち、件数はボタンの外の表示専用要素にする。
            const replyWrap = actionsDiv.children[0];
            const repostWrap = actionsDiv.children[1];
            const likeWrap = actionsDiv.children[2];
            const impressionWrap = actionsDiv.children[3];
            const starWrap = actionsDiv.children[4];
            const replyBtn = replyWrap.children[0];
            const repostBtn = repostWrap.children[0];
            const likeBtn = likeWrap.children[0];
            const impressionBtn = impressionWrap.children[0];
            const starBtn = starWrap.children[0];

            const replyAuthor = actionTargetPost.author
                || actionTargetPost.user
                || displayAuthor;
            replyBtn.setAttribute('data-username', String(replyAuthor?.name || ''));
            replyBtn.setAttribute('data-is-private', String(
                Boolean(actionTargetPost.private || actionTargetPost.lock || replyAuthor?.settings?.lock),
            ));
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

            if (isPostReactionActive(actionTargetPost, 'liked_by_me', 'like')) likeBtn.classList.add('liked');
            if (isPostReactionActive(actionTargetPost, 'starred_by_me', 'star')) starBtn.classList.add('starred');
            repostBtn._nyaitterPost = actionTargetPost;
            impressionBtn._nyaitterPost = actionTargetPost;

            if (currentUser?.settings?.post_action_layout === 'legacy') {
                impressionWrap.remove();
                actionsDiv.append(replyWrap, likeWrap, starWrap, repostWrap);
            }

            if (readOnly) {
                for (const button of [replyBtn, likeBtn, starBtn, repostBtn, impressionBtn]) {
                    button.disabled = true;
                }
            }

            setActionCount(replyWrap.children[1], actionTargetPost.reply_count ?? METRICS_FALLBACK);
            setActionCount(likeWrap.children[1], actionTargetPost.like_count ?? METRICS_FALLBACK);
            setActionCount(starWrap.children[1], actionTargetPost.star_count ?? METRICS_FALLBACK);
            setActionCount(repostWrap.children[1], actionTargetPost.repost_count ?? METRICS_FALLBACK);
            setActionCount(impressionWrap.children[1], Math.round(Number(actionTargetPost.impression_count) || 0));
        } else {
            actionsDiv.replaceChildren();
        }
    }

    const hasVideoAttachment = Array.isArray(post.attachments)
        && post.attachments.some((attachment) => attachment?.type === 'video');
    // 動画はコントロールごと表示するため、高さ制限の対象にしない。
    if (clampHeight && !post.mask && !hasVideoAttachment) {
        const targetEl = postBody || postMain.querySelector('.post-body, .post-content');
        if (targetEl && (post.content || (post.attachments && post.attachments.length > 0) || post.reposted_post)) {
            const useShrink = getCurrentUser()?.settings?.large_post_display === 'shrink';

            if (useShrink) {
                postEl.dataset.shrinkContent = '1';
                postEl.__finalizeImagesRoot = targetEl;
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
                // 切り取られていないポストに開閉ボタンを置かない。溢れたときに作る。
                let toggleBtn = null;
                const ensureToggleBtn = () => {
                    if (toggleBtn) return toggleBtn;
                    toggleBtn = document.createElement('button');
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
                    return toggleBtn;
                };

                postEl.__finalizeImagesRoot = targetEl;
                postEl.__clampTargetEl = targetEl;
                postEl.__hideClampToggle = () => toggleBtn?.classList.remove('is-visible');
                postEl.__finalizeSize = () => {
                    if (targetEl.classList.contains('post-content-expanded')) {
                        ensureToggleBtn().classList.add('is-visible');
                        return;
                    }
                    const scrollHeight = targetEl.scrollHeight || 0;
                    const clientHeight = targetEl.clientHeight || 0;
                    const clampLimit = Number.parseFloat(window.getComputedStyle(targetEl).maxHeight);

                    const isOverflowing = (Number.isFinite(clampLimit) && scrollHeight > clampLimit + 1) ||
                                          (clientHeight > 0 && scrollHeight > clientHeight + 1);

                    if (isOverflowing) ensureToggleBtn().classList.add('is-visible');
                    else toggleBtn?.classList.remove('is-visible');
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
    const rect = postEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    // 画面外のポストの計測は近づくまで遅らせる。計測が画面外の
    // 描画を強制すると、一覧へまとめて差し込むときの負荷になる。
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
    return rect.bottom >= 0 && rect.top <= viewportHeight;
}

function stopWatchingPostSize(postEl) {
    pendingPostSizes.delete(postEl);
    postSizeObserver?.unobserve(postEl);
}

function retryPostSize(postEl, force = false) {
    if (!postEl.isConnected) {
        stopWatchingPostSize(postEl);
        return;
    }
    finalizePostSizes(postEl, force, true);
}

function watchPostSize(postEl) {
    if (pendingPostSizes.has(postEl)) return;
    pendingPostSizes.add(postEl);
    if (!postSizeObserver) {
        postSizeObserver = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (entry.isIntersecting) retryPostSize(entry.target, true);
                }
            },
            { rootMargin: '600px 0px' },
        );
    }
    postSizeObserver.observe(postEl);
    // 高さに効くのは本文内の画像だけ。アイコン等の読み込みでは測り直さない。
    for (const img of (postEl.__finalizeImagesRoot || postEl).getElementsByTagName('img')) {
        if (img.complete) continue;
        const retry = () => retryPostSize(postEl);
        img.addEventListener('load', retry, { once: true });
        img.addEventListener('error', retry, { once: true });
    }
}

let clampSizeObserver = null;
const clampSizeTargets = new Set();

function settlePostSize(postEl) {
    delete postEl.__finalizeSize;
    delete postEl.__finalizeImagesRoot;
    if (postEl.__clampTargetEl) {
        clampSizeObserver?.unobserve(postEl.__clampTargetEl);
        delete postEl.__clampTargetEl.__clampPostEl;
        clampSizeTargets.delete(postEl);
        delete postEl.__clampTargetEl;
        delete postEl.__hideClampToggle;
    }
    stopWatchingPostSize(postEl);
}

function hasUnsettledPostImages(postEl) {
    const imagesRoot = postEl.__finalizeImagesRoot || postEl;
    for (const img of imagesRoot.getElementsByTagName('img')) {
        if (!img.complete) return true;
    }
    return false;
}

// 高さ制限のあるポストは、差し込み直後に測ると一覧の描画を止めるため、
// レイアウトが済んだ時点で届く大きさで判定する。制限に届いていない
// ポストは溢れていないことが分かり、届いたポストだけ中身の高さを測る。
function watchClampPostSize(postEl) {
    if (typeof ResizeObserver === 'undefined' || !postEl.__clampTargetEl) return false;
    if (clampSizeTargets.has(postEl)) return true;
    if (!clampSizeObserver) {
        clampSizeObserver = new ResizeObserver((entries) => {
            for (const entry of entries) {
                const target = entry.target.__clampPostEl;
                if (!target || typeof target.__finalizeSize !== 'function') {
                    clampSizeObserver.unobserve(entry.target);
                    if (target) clampSizeTargets.delete(target);
                    continue;
                }
                if (!target.isConnected) {
                    clampSizeObserver.unobserve(entry.target);
                    clampSizeTargets.delete(target);
                    continue;
                }
                // 非表示の間は大きさが取れない。表示された時点で届く分で判定する。
                if (entry.contentRect.width === 0 || entry.contentRect.height === 0) continue;
                const clampLimit = Number.parseFloat(window.getComputedStyle(entry.target).maxHeight);
                if (Number.isFinite(clampLimit) && entry.contentRect.height < clampLimit - 1) {
                    target.__hideClampToggle?.();
                } else {
                    target.__finalizeSize();
                }
                if (!hasUnsettledPostImages(target)) settlePostSize(target);
                else watchPostSize(target);
            }
        });
    }
    clampSizeTargets.add(postEl);
    postEl.__clampTargetEl.__clampPostEl = postEl;
    clampSizeObserver.observe(postEl.__clampTargetEl);
    return true;
}

export function finalizePostSizes(root, force = false, fromRetry = false) {
    const roots = Array.isArray(root) ? root : [root];
    const targets = [];
    const seen = new Set();
    for (const entry of roots) {
        if (!entry || typeof entry.querySelectorAll !== 'function') continue;
        if (typeof entry.__finalizeSize === 'function' && !seen.has(entry)) {
            seen.add(entry);
            targets.push(entry);
        }
        for (const el of entry.getElementsByClassName('post')) {
            if (typeof el.__finalizeSize === 'function' && !seen.has(el)) {
                seen.add(el);
                targets.push(el);
            }
        }
    }
    if (targets.length === 0) return;
    if (!fromRetry) {
        for (let i = targets.length - 1; i >= 0; i--) {
            if (targets[i].dataset.clampContent === '1' && watchClampPostSize(targets[i])) {
                targets.splice(i, 1);
            }
        }
        if (targets.length === 0) return;
    }
    // 位置の読み取りを先にまとめ、書き換えと交錯させない。
    const measurable = targets.map((postEl) => force
        ? postEl.isConnected && postEl.getBoundingClientRect().height > 0
        : postSizeMeasurable(postEl));
    // 本文内の画像が未完了の対象は、読み込み後に測り直す。
    const unsettledTargets = new Set();
    for (const postEl of targets) {
        const imagesRoot = postEl.__finalizeImagesRoot || postEl;
        for (const img of imagesRoot.getElementsByTagName('img')) {
            if (!img.complete) {
                unsettledTargets.add(postEl);
                break;
            }
        }
    }
    for (let i = targets.length - 1; i >= 0; i--) {
        const postEl = targets[i];
        if (!measurable[i]) {
            watchPostSize(postEl);
            continue;
        }
        const finalize = postEl.__finalizeSize;
        finalize();
        if (!unsettledTargets.has(postEl)) {
            settlePostSize(postEl);
        } else {
            watchPostSize(postEl);
        }
    }
}

export function renderPostGroupMenuIcon(group) {
    const iconUrl = getGroupIconUrl(group);
    if (iconUrl) {
        return `<img src="${escapeHTML(iconUrl)}" alt="" class="post-group-menu-icon">`;
    }
    return `<span class="post-group-menu-icon post-group-menu-icon-fallback" aria-hidden="true">${ICONS.group}</span>`;
}

export const REPLY_CONTROL_OPTIONS = [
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

let pollViewModule = null;
let pollViewPromise = null;
function loadPollView() {
    if (!pollViewPromise) {
        pollViewPromise = import('./pollView.js').then(
            (module) => {
                pollViewModule = module;
                return module;
            },
            (error) => {
                pollViewPromise = null;
                throw error;
            },
        );
    }
    return pollViewPromise;
}

export function renderPostPoll(...args) {
    if (pollViewModule) {
        pollViewModule.renderPostPoll(...args);
        return;
    }
    void loadPollView().then(
        (module) => module.renderPostPoll(...args),
        (error) => console.error(error),
    );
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
                <div class="markdown-textarea-editor post-content-editor"><textarea id="post-content" class="markdown-content-editor" rows="1" spellcheck="true" data-markdown-content-editor data-server-input-limit="post_content_length" placeholder="${t('composer.placeholder')}"></textarea><div class="markdown-editor-paint" aria-hidden="true"><div class="markdown-editor-placeholder"></div><div class="markdown-editor-preview hidden"></div><div class="markdown-editor-selection"></div><div class="markdown-editor-composition"></div><div class="markdown-editor-caret"></div></div></div>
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

// 投稿欄の操作は表示の後で読み込む。入口は呼び出し順を保ったまま渡す。
let composerModule = null;
let composerPromise = null;
function loadComposer() {
    if (!composerPromise) {
        composerPromise = import('./composer.js').then(
            (module) => {
                composerModule = module;
                return module;
            },
            (error) => {
                composerPromise = null;
                throw error;
            },
        );
    }
    return composerPromise;
}

function composerCall(name, args) {
    if (composerModule) return composerModule[name](...args);
    void loadComposer().then(
        (module) => module[name](...args),
        (error) => console.error(error),
    );
    return undefined;
}

export function attachPostFormListeners(container, onPostSuccess = null) {
    if (composerModule) return composerModule.attachPostFormListeners(container, onPostSuccess);
    const ready = loadComposer().then(
        (module) => module.attachPostFormListeners(container, onPostSuccess),
    );
    return () => ready.then((ensure) => (ensure ? ensure() : undefined));
}

export function syncPostFormDestinationWithTimeline(...args) {
    return composerCall('syncPostFormDestinationWithTimeline', args);
}

export function setPostingGroup(...args) {
    return composerCall('setPostingGroup', args);
}

export function updatePostLockButton(...args) {
    return composerCall('updatePostLockButton', args);
}

export function updatePostToolsOverflow(...args) {
    return composerCall('updatePostToolsOverflow', args);
}

export function updateEditPostLimitIndicator(...args) {
    return composerCall('updateEditPostLimitIndicator', args);
}

export function setupPostToolsOverflowObserver(...args) {
    return composerCall('setupPostToolsOverflowObserver', args);
}

export function openCreatePollModal(...args) {
    return composerCall('openCreatePollModal', args);
}

export function handleCtrlEnter(...args) {
    return composerCall('handleCtrlEnter', args);
}

export function handleFileSelection(...args) {
    return composerCall('handleFileSelection', args);
}

export function renderPollAttachmentPreviews(...args) {
    return composerCall('renderPollAttachmentPreviews', args);
}

export function handlePostMask(...args) {
    return composerCall('handlePostMask', args);
}

export function handlePostLock(...args) {
    return composerCall('handlePostLock', args);
}

export function handlePostAnnouncement(...args) {
    return composerCall('handlePostAnnouncement', args);
}

export async function handlePostSubmit(...args) {
    const module = composerModule || await loadComposer();
    return module.handlePostSubmit(...args);
}

export async function handleSimpleRepost(...args) {
    const module = composerModule || await loadComposer();
    return module.handleSimpleRepost(...args);
}

// 投稿モーダルは開く操作が起きてから読み込む。
let postModalModule = null;
let postModalPromise = null;
function loadPostModal() {
    if (!postModalPromise) {
        postModalPromise = Promise.all([import('./postModal.js'), loadComposer()]).then(
            ([module, composer]) => {
                module.registerPostModalDeps({
                    applyPostGroupSelection: composer.applyPostGroupSelection,
                    attachPostFormListeners: composer.attachPostFormListeners,
                    autoResizeMarkdownEditor,
                    createPostFormHTML,
                    handleSimpleRepost: composer.handleSimpleRepost,
                    preloadComposerSubmit: composer.preloadComposerSubmit,
                    setPostingGroup: composer.setPostingGroup,
                    updatePostLockButton: composer.updatePostLockButton,
                    updatePostToolsOverflow: composer.updatePostToolsOverflow,
                });
                postModalModule = module;
                return module;
            },
            (error) => {
                postModalPromise = null;
                throw error;
            },
        );
    }
    return postModalPromise;
}

export function openPostModal(replyTo = null, quotingPost = null) {
    if (postModalModule) {
        postModalModule.openPostModal(replyTo, quotingPost);
        return;
    }
    void loadPostModal().then(
        (module) => module.openPostModal(replyTo, quotingPost),
        (error) => console.error(error),
    );
}

export function closePostModal() {
    postModalModule?.closePostModal();
}

export function openRepostModal(post, triggerButton) {
    if (postModalModule) {
        postModalModule.openRepostModal(post, triggerButton);
        return;
    }
    void loadPostModal().then(
        (module) => module.openRepostModal(post, triggerButton),
        (error) => console.error(error),
    );
}

export function updateFollowButtonState(button, isFollowing, isLock = false) {
    if (!button) return;
    button.classList.toggle('follow-button-following', isFollowing);
    button.classList.toggle('follow-button-not-following', !isFollowing);
    button.textContent = isFollowing ? t('timeline.tab.following') : isLock ? t('post.follow_request') : t('nav.follow');
}

let editPostModule = null;
let editPostPromise = null;
function loadEditPost() {
    if (!editPostPromise) {
        editPostPromise = Promise.all([import('./editPost.js'), loadComposer()]).then(
            async ([module, composer]) => {
                const attach = await composer.loadComposerAttach();
                module.registerEditPostDeps({
                    MARKDOWN_ATTACH_DND_TYPE,
                    attachFileType: attach.attachFileType,
                    attachMarkdownContentEditor,
                    autoResizeMarkdownEditor,
                    closeAttachSettings: composer.closeAttachSettings,
                    createAttachProvider: attach.createAttachProvider,
                    createAttachmentId: composer.createAttachmentId,
                    deleteFilesViaEdgeFunction,
                    ensureAttachPreviewDataUrl: attach.ensureAttachPreviewDataUrl,
                    finalizePostSizes,
                    getAttachFilePreviewUrl: attach.getAttachFilePreviewUrl,
                    getMarkdownEditorValue,
                    getMaskReason: composer.getMaskReason,
                    getPostingReplyControl: composer.getPostingReplyControl,
                    handlePostLock: composer.handlePostLock,
                    handlePostMask: composer.handlePostMask,
                    insertAttachItem: attach.insertAttachItem,
                    insertMarkdownEditorText,
                    loadMarkdownEditor,
                    markAttachTrayDropTarget: attach.markAttachTrayDropTarget,
                    openAttachSettings: composer.openAttachSettings,
                    pollAttachmentCardHtml: attach.pollAttachmentCardHtml,
                    removeAttachElements: attach.removeAttachElements,
                    renderPost,
                    revokeFilePreviewUrl: attach.revokeFilePreviewUrl,
                    setMarkdownEditorAttachDropHandler,
                    setMarkdownEditorAttachmentProvider,
                    setPostingReplyControl: composer.setPostingReplyControl,
                    setupAttachTrayDrag: attach.setupAttachTrayDrag,
                    setupMarkdownEditorPreviewButton,
                    setupPostToolsOverflowObserver: composer.setupPostToolsOverflowObserver,
                    syncAttachTray: attach.syncAttachTray,
                    togglePostReplyControlMenu: composer.togglePostReplyControlMenu,
                    updateEditPostLimitIndicator: composer.updateEditPostLimitIndicator,
                    updatePostToolsOverflow: composer.updatePostToolsOverflow,
                    uploadFileViaEdgeFunction
                });
                editPostModule = module;
                return module;
            },
            (error) => {
                editPostPromise = null;
                throw error;
            },
        );
    }
    return editPostPromise;
}

export async function openEditPostModal(...args) {
    const module = await loadEditPost();
    return module.openEditPostModal(...args);
}

export async function handleUpdatePost(...args) {
    const module = await loadEditPost();
    return module.handleUpdatePost(...args);
}

let postActionsModule = null;
let postActionsPromise = null;
function loadPostActions() {
    if (!postActionsPromise) {
        postActionsPromise = import('./postActions.js').then(
            (module) => {
                module.registerPostActionsDeps({
                    REPLY_CONTROL_OPTIONS,
                    finalizePostSizes,
                    getActionCount,
                    removePostFromTimeline,
                    renderPost,
                    setActionCountAnimated,
                    updateFollowButtonState,
                });
                postActionsModule = module;
                return module;
            },
            (error) => {
                postActionsPromise = null;
                throw error;
            },
        );
    }
    return postActionsPromise;
}

export async function copyPost(...args) {
    const module = await loadPostActions();
    return module.copyPost(...args);
}

export async function pinPost(...args) {
    const module = await loadPostActions();
    return module.pinPost(...args);
}

export function applyRealtimePostMetrics(...args) {
    if (postActionsModule) {
        postActionsModule.applyRealtimePostMetrics(...args);
        return;
    }
    void loadPostActions().then(
        (module) => module.applyRealtimePostMetrics(...args),
        (error) => console.error(error),
    );
}

export async function refreshDisplayedPost(...args) {
    const module = await loadPostActions();
    return module.refreshDisplayedPost(...args);
}

export async function deletePost(...args) {
    const module = await loadPostActions();
    return module.deletePost(...args);
}

export async function handleDislikePost(...args) {
    const module = await loadPostActions();
    return module.handleDislikePost(...args);
}

export async function handleFollowMenuToggle(...args) {
    const module = await loadPostActions();
    return module.handleFollowMenuToggle(...args);
}

export async function handleBlockMenuToggle(...args) {
    const module = await loadPostActions();
    return module.handleBlockMenuToggle(...args);
}

export async function handleMuteMenuToggle(...args) {
    const module = await loadPostActions();
    return module.handleMuteMenuToggle(...args);
}

export function openReplyControlModal(...args) {
    if (postActionsModule) {
        postActionsModule.openReplyControlModal(...args);
        return;
    }
    void loadPostActions().then(
        (module) => module.openReplyControlModal(...args),
        (error) => console.error(error),
    );
}

export function renderCommunityNoteCard(...args) {
    // ノートを非表示にしている場合はモジュール自体を読み込まない。
    if (getCurrentUser()?.settings?.show_community_notes === false) return undefined;
    if (postActionsModule) return postActionsModule.renderCommunityNoteCard(...args);
    return loadPostActions().then(
        (module) => module.renderCommunityNoteCard(...args),
        (error) => {
            console.error('renderCommunityNoteCard error:', error);
            return undefined;
        },
    );
}

export function openCommunityNoteModal(...args) {
    if (postActionsModule) {
        postActionsModule.openCommunityNoteModal(...args);
        return;
    }
    void loadPostActions().then(
        (module) => module.openCommunityNoteModal(...args),
        (error) => console.error(error),
    );
}

export function removePostFromTimeline(postId) {
    const normalizedPostId = Number(postId);
    if (!Number.isInteger(normalizedPostId) || normalizedPostId <= 0) return;

    const displayed = getDisplayedPostElements(normalizedPostId)
        ?? document.querySelectorAll(`.post[data-post-id="${normalizedPostId}"]`);
    displayed.forEach((postElement) => postElement.remove());
}

export function handleReplyClick(postId, username, isPrivate = false) {
    if (!getCurrentUser()) return void showLoginGuidance();
    openPostModal({ id: postId, name: username, isPrivate });
}

export async function handleLike(...args) {
    const module = await loadPostActions();
    return module.handleLike(...args);
}

export async function handleStar(...args) {
    const module = await loadPostActions();
    return module.handleStar(...args);
}

export async function handleFollowToggle(...args) {
    const module = await loadPostActions();
    return module.handleFollowToggle(...args);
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

// サイドバー/プロフィールが動的ハンドラから window 経由で参照する。
window.handleFollowToggle = handleFollowToggle;
