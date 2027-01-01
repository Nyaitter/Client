import { createDetailedTimestampFormatter } from '../utils/detailedTimestamp.js';
import { isPlainRepost } from '../utils/postIdentity.js';
import { syncRepostButton } from './postRepostPending.js';
import { isUserId } from '../utils/userIds.js';
import { lazyModule, lazyAction, dispatchLazy } from '../utils/lazyModule.js';
import { splitUrlAttachmentMode, createUrlCardSkeletonElement, postTextWithoutUrlAttachments } from '../utils/urlAttachment.js';
import { preserveViewportAround } from './scrollAnchor.js';
import { t, getLanguage } from './i18n.js';
import { autoTranslateEnabled, whenVisible } from './translate.js';
import { groupAvatarImage } from '../utils/groupAvatar.js';
import { registerRankAvatar } from './rankAvatarIntegration.js';
import { ICONS, createIconElement } from '../icons.js';
import {
    getCurrentUser,
} from '../state.js';
import {
    cacheUser,
    getCachedUser,
    getCachedUserByHandleId,
    cacheUsers,
    getDisplayedPostElements,
    userIdListIncludes,
} from './cache.js';
import {
    renderNyarkDown,
    attachNyarkDownAnimation,
    observeNyarkDownVisibility,
    getEmoji,
    findAttachReferences,
} from './nyarkdown.js';
// The report modal lives in the admin screen bundle, which is loaded on
// navigation; import it on first use so the timeline does not pay for it.
export const openReportModal = async (...args) => (await import('../screens/adminScreen.js')).openReportModal(...args);
export const openModerationModal = async (...args) => (await import('../screens/adminScreen.js')).openModerationModal(...args);
export const markNotificationsReadForPost = async (...args) =>
    (await import('./notifications.js')).markNotificationsReadForPost(...args);
import { setUserAvatarSource, userAvatarAttributes } from '../utils/userAvatar.js';
import {
    escapeHTML,
    getSafeHttpUrl,
    getUserDisplayId,
    formatPostTimestamp,
    formatScheduledTimestamp,
    appendUrlCard,
    showLoginGuidance,
    getGroupIconUrl,
    updateFollowButtonState,
} from '../utils/helpers.js';

import { renderUserBadges } from '../utils/userBadges.js';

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

export function setActionCount(span, value) {
    if (!span) return;
    const num = Number(value);
    let attribute = null;
    let text;
    if (Number.isFinite(num)) {
        const count = Math.max(0, num);
        if (count === 0) {
            attribute = '0';
            text = '';
        } else {
            ensureActionCountFormatter();
            if (Number.isInteger(count) && count < actionCountPlainLimit) {
                text = String(count);
            } else {
                attribute = String(count);
                text = actionCountFormatter.format(count);
            }
        }
    } else {
        text = value == null ? '' : String(value);
    }

    if (span.getAttribute('data-count') !== attribute) {
        if (attribute === null) span.removeAttribute('data-count');
        else span.setAttribute('data-count', attribute);
    }
    if (span.textContent !== text) span.textContent = text;
}

export function getActionCount(span) {
    if (!span) return NaN;
    return Number.parseInt(span.getAttribute('data-count') ?? span.textContent, 10);
}

function animateActionCountChange(span) {
    if (span.classList.contains('is-count-updated')) {
        span.classList.remove('is-count-updated');
        void span.offsetWidth;
    }
    span.classList.add('is-count-updated');
}

function bindActionCountAnimationEnd(span) {
    if (span.dataset.countAnimationBound) return;
    span.dataset.countAnimationBound = 'true';
    span.addEventListener('animationend', (event) => {
        if (event.animationName === 'post-action-count-pop') span.classList.remove('is-count-updated');
    });
}

export function setActionCountAnimated(span, value) {
    if (!span) return;
    const previousCount = getActionCount(span);
    setActionCount(span, value);
    const nextCount = getActionCount(span);
    if (Number.isFinite(previousCount) && Number.isFinite(nextCount) && previousCount !== nextCount) {
        bindActionCountAnimationEnd(span);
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

const hiddenPostIdsByViewer = new Map();

function hiddenPostIdsForViewer(viewerId) {
    const key = viewerId ?? 'guest';
    let ids = hiddenPostIdsByViewer.get(key);
    if (!ids) hiddenPostIdsByViewer.set(key, ids = new Set());
    return ids;
}

export function hidePost(postId) {
    const id = Number(postId);
    if (!Number.isInteger(id) || id <= 0) return;
    hiddenPostIdsForViewer(getCurrentUser()?.id ?? 'guest').add(id);
}

export function filterBlockedPosts(posts, { includeHidden = true } = {}) {
    const currentUser = getCurrentUser();
    if (!Array.isArray(posts)) return [];
    if (!currentUser) return posts;
    const blockedIds = blockedIdsFor(currentUser);
    const hiddenIds = includeHidden ? hiddenPostIdsForViewer(currentUser.id ?? 'guest') : null;
    return posts.filter((post) => {
        const authorId = Number(post?.author?.id ?? post?.userid);
        if (blockedIds.has(authorId)) return false;
        if (!hiddenIds?.size) return true;
        if (hiddenIds.has(Number(post?.id))) return false;
        const repostTargetId = Number(post?.repost_to ?? post?.reposted_post?.id);
        return !hiddenIds.has(repostTargetId);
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

// コードとリンク先の文字列は表示名へ変換しない。曖昧な記法は除外しない。
function mentionLookupText(source) {
    const text = source.includes('[attach=@') ? postTextWithoutUrlAttachments(source) : source;
    return text.replace(/^```[^`\r\n]*\r?\n[\s\S]*?^```[ \t]*\r?$|`[^`\r\n]+`|\[[^\]\r\n]{1,200}\]\((https?:\/\/[^\s<>"'()]{1,2048})\)|https?:\/\/(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,6}\b(?::\d+)?(?:[/?#][A-Za-z0-9._~:@%/#?&=+-]*)?/gm,
        (token, href, index) => {
            if (token[0] === '`' && (text[index - 1] === '\\' || text[index - 1] === '`' || text[index + token.length] === '`')) return token;
            if (href && !getSafeHttpUrl(href)) return token;
            const start = href ? token.length - href.length - 1 : 0;
            return token.slice(0, start) + token.slice(start).replace(/[@#]/g, ' ');
        });
}

export async function ensureMentionedUsersCached(contents = []) {
    const mentionRegex = /@(-?\d+)/g;
    const handleMentionRegex = /@([A-Za-z0-9._~!$()*,-]{1,32})/g;
    const numericHashtagRegex = /#(-?\d+)(?=$|[<>\/@#\s])/g;
    const missingUserIds = new Set();
    const missingHandles = new Set();

    contents.forEach((source) => {
        if (!source || typeof source !== 'string') return;
        if (!source.includes('@') && !source.includes('#')) return;
        const content = mentionLookupText(source);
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
                    isUserId(userId)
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
            if (/^-?\d+$/.test(token)) continue;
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
const loadPostTranslation = lazyModule(() => import('./postTranslation.js'));

function setupPostTranslationNow(post, postBody, userCache) {
    void dispatchLazy(loadPostTranslation, 'setupPostTranslationNow', post, postBody, userCache);
}

function setupPostTranslation(post, postBody, userCache) {
    if (!autoTranslateEnabled()) return;
    const maskReason = typeof post.mask_reason === 'string' ? post.mask_reason.trim() : '';
    if (!post.content && !maskReason) return;
    whenVisible(postBody, () => setupPostTranslationNow(post, postBody, userCache));
}

export function disconnectPostAnimation(contentEl) {
    const handle = contentEl.__ndAnim;
    if (!handle) return;
    contentEl.__ndAnim = null;
    if (typeof handle.unobserve === 'function') handle.unobserve();
    handle.controller.destroy();
}

export function connectPostAnimation(contentEl) {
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
const loadPostMenu = lazyModule(() => import('./postMenu.js'));

// 添付の表示は添付のあるポストを描くときに読み込む。
const loadPostAttachments = lazyModule(() => import('./postAttachments.js'));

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
    const impressionLabel = t('activity.impressions');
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
            '<span class="post-author-identity"><a class="post-author"><span class="post-author-name"></span></a></span>' +
            '<span class="post-author-extra"><span class="post-author-id nui-list-meta"></span></span>' +
            '</div>' +
            '<a class="post-time nui-list-meta"></a>' +
            `<button type="button" class="post-menu-btn" aria-expanded="false" title="${escapeHTML(menuLabel)}" aria-label="${escapeHTML(menuLabel)}"></button>` +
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
    if (filterBlockedPosts([post], { includeHidden: false }).length === 0) return null;
    const postAttachmentsLoad = Array.isArray(post.attachments) && post.attachments.length > 0
        ? loadPostAttachments().catch(() => null)
        : null;
    if (Array.isArray(post.attachments) && post.attachments.some((attachment) => attachment?.type === 'poll' && attachment.poll)) {
        await loadPollView().catch(() => null);
    }
    // 呼び出し側で本文一式の言及先を確保済みのときは、同じ走査を繰り返さない。
    if (!options.mentionsCached
        && typeof post.content === 'string' && (post.content.includes('@') || post.content.includes('#'))) {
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
        detailTimestamp = false,
        readOnly = false,
    } = options;

    const baseAuthor = author || post.author || post.user;
    if (!baseAuthor) return null;
    const displayAuthor = cacheUser(baseAuthor) || baseAuthor;

    const isSimpleRepost = isPlainRepost(post);

    if (isSimpleRepost) {
        const authorOfRepost = displayAuthor;
        const originalPost = post.reposted_post;

        if (!originalPost) {
            const deletedPostWrapper = document.createElement('div');
            deletedPostWrapper.className = 'post nui-card';
            deletedPostWrapper.dataset.nui = 'card';
            if (!readOnly) {
                deletedPostWrapper.dataset.postId = post.id;
                deletedPostWrapper._postRenderContext = { post, author: displayAuthor, options };
            }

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
            mentionsCached: options.readOnly && options.mentionsCached,
            isNested: false,
        });
        if (!postEl) return null;

        if (!readOnly) {
            postEl.dataset.postId = post.id;
            postEl.dataset.actionTargetId = originalPost.id;
            if (!originalPost.unknown && !postEl.classList.contains('unknown-post') && !isPlainRepost(originalPost)) {
                postEl.dataset.foryouSourceId = originalPost.id;
            }
            postEl._postRenderContext = { post, author: displayAuthor, options };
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
                    menuBtn.setAttribute('aria-expanded', 'false');
                    let menu = null;
                    menuBtn._ensurePostMenu = () => {
                        if (menu) return menu;
                        if (loadPostMenu.current) {
                            menu = loadPostMenu.current.buildRepostMenu(postHeader, post);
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
        postEl._postRenderContext = { post, author: displayAuthor, options };
    }
    postEl._nyaitterPost = post;
    postEl._displayAuthor = displayAuthor;

    const userIconLink = postEl.children[0];
    userIconLink.setAttribute('href', `#profile/${displayAuthor.id}`);
    const userIcon = userIconLink.children[0];
    setUserAvatarSource(userIcon, displayAuthor);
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
    const authorIdentity = authorBlock.children[0];
    const authorLink = authorIdentity.children[0];
    authorLink.setAttribute('href', `#profile/${displayAuthor.id}`);
    const authorName = authorLink.children[0];
    const authorNameHtml = getEmoji(escapeHTML(displayAuthor.name || t('dm.unknown_name')));
    if (authorNameHtml.includes('<') || authorNameHtml.includes('&')) {
        authorName.innerHTML = authorNameHtml;
    } else {
        authorName.textContent = authorNameHtml;
    }

    const authorExtra = authorBlock.children[1];
    const authorId = authorExtra.children[0];
    const badges = renderUserBadges(displayAuthor);
    if (badges) authorIdentity.append(badges);
    authorId.textContent = getUserDisplayId(displayAuthor);

    const postTime = postHeader.children[1];
    const postScheduledAt = post.scheduled_at || post.scheduledAt || null;
    if (detailTimestamp && !isNested) {
        // 詳細の注目ポストは時刻をヘッダーから本文左下へ移し、詳細表記にする。
        postTime.textContent = createDetailedTimestampFormatter()(postScheduledAt || post.created_at);
        postTime.classList.add('post-detail-time');
        postMain.insertBefore(postTime, actionsDiv);
    } else {
        postTime.textContent = postScheduledAt
            ? formatScheduledTimestamp(postScheduledAt, forceDetailedDate ? 'absolute_24' : undefined)
            : formatPostTimestamp(post, forceDetailedDate ? 'absolute_24' : undefined);
        const postId = Number(post.id);
        if (!readOnly && Number.isInteger(postId) && postId > 0) {
            // 通常カードからは日時を投稿へのリンクにする。簡易リポストは原文のIDを使う。
            postTime.href = `#post/${postId}`;
            postTime.setAttribute('aria-label', t('post.open_detail', { time: postTime.textContent }));
        }
    }

    if (!hideGroupIndicator && (post.groupId || post.group_id)) {
        const groupIndicator = document.createElement('a');
        groupIndicator.className = 'group-post-indicator';
        const group = post.group || { id: post.groupId || post.group_id, name: post.group_name || t('nav.groups'), icon_data: post.group_icon_data || null };
        groupIndicator.href = `#group/${encodeURIComponent(group.id)}`;
        groupIndicator.innerHTML = renderPostGroupMenuIcon(group);
        const groupLabel = document.createElement('span');
        groupLabel.className = 'group-post-label';
        groupLabel.textContent = group.name;
        groupIndicator.append(groupLabel);
        groupIndicator.title = `${group.name}${post.group_announcement || post.groupAnnouncement ? t('post.announcement_suffix') : ''}`;
        groupIndicator.setAttribute('aria-label', groupIndicator.title);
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
                ${ICONS.schedule}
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
            if (loadPostMenu.current) {
                menu = loadPostMenu.current.buildPostMenu(context);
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

    if (detailTimestamp && !isNested && !readOnly && menuCurrentUser
        && Number(menuCurrentUser.id) !== Number(displayAuthor.id)) {
        const authorLock = displayAuthor.lock === true
            || displayAuthor.visibility?.posts === 'followers_only';
        const followButton = document.createElement('button');
        followButton.type = 'button';
        followButton.className = 'profile-follow-button post-detail-follow-button';
        updateFollowButtonState(
            followButton,
            userIdListIncludes(menuCurrentUser.follow, displayAuthor.id),
            authorLock,
        );
        followButton.addEventListener('click', (event) => {
            event.stopPropagation();
            void handleFollowToggle(displayAuthor.id, followButton, authorLock);
        });
        postHeader.insertBefore(followButton, menuBtn);
    }

    // 本文中のアタッチメント要素が参照する添付は、本文の位置に表示し、下部には出さない。
    const postAttachments = Array.isArray(post.attachments) ? post.attachments : [];
    const attachmentsById = postAttachments.length > 0 ? new Map() : null;
    const allImageUrls = [];
    const attachmentImageUrls = postAttachments.length > 0 ? new Map() : null;
    const imageIndexById = postAttachments.length > 0 ? new Map() : null;
    for (const attachment of postAttachments) {
        attachmentsById.set(String(attachment.id), attachment);
        if (attachment.type !== 'image') continue;
        const imageUrl = getSafeHttpUrl(globalThis.NyaitterClientConfig.attachmentFileUrl(attachment.key));
        attachmentImageUrls.set(attachment, imageUrl);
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
        || remainingAttachments.length > 0) {
        const attachmentsModule = loadPostAttachments.current
            || (await postAttachmentsLoad);
        if (attachmentsModule) {
            buildPostAttachmentItem = (attachment) => attachmentsModule.buildPostAttachmentItem(
                attachment,
                { post, readOnly, imageIndexById, allImageUrls, attachmentImageUrls, renderPostPoll },
            );
        }
    }
    let inlineAttachUsed = null;
    const urlSlots = [];
    const renderInlineAttachment = (id, source, card) => {
        if (card) {
            const index = urlSlots.push(card.url) - 1;
            return `<span class="post-url-attachment" data-url-attachment="${index}"></span>`;
        }
        if (!attachmentsById?.has(id)) return null;
        if (!inlineAttachUsed) inlineAttachUsed = new Set();
        if (inlineAttachUsed.has(id)) return '';
        inlineAttachUsed.add(id);
        return `<span class="markdown-attach-slot" data-attach-id="${escapeHTML(id)}"></span>`;
    };

    const postContent = postBody.children[0];
    const urlCardVisibilityTarget = !readOnly && !detailTimestamp && !isNested ? postEl : null;
    if (post.content || post.isArticle) {
        if (post.mask) postContent.classList.add('hidden');
        const contentHtml = renderNyarkDown(
            post.content || '',
            userCache,
            { allowMarkdown: true, allowContentDecorations: true, allowAnimations: true, renderAttachment: renderInlineAttachment },
        );
        postContent.innerHTML = contentHtml;
        if (post.isArticle && post.articleTitle) {
            const title = document.createElement('h3');
            title.textContent = post.articleTitle;
            postContent.prepend(title);
        }
        if (referencedAttachIds && referencedAttachIds.size > 0) {
            postContent.querySelectorAll('.markdown-attach-slot').forEach((slot) => {
                const attachment = attachmentsById.get(slot.dataset.attachId || '');
                const item = attachment && buildPostAttachmentItem ? buildPostAttachmentItem(attachment) : null;
                if (item) slot.replaceWith(item);
                else slot.remove();
            });
        }
        if (contentHtml.includes('nd-animation-data')) connectPostAnimation(postContent);
        if (urlSlots.length) {
            postContent.classList.add('has-url-attachment');
            const slots = [...postContent.querySelectorAll('.post-url-attachment[data-url-attachment]')];
            for (const slot of slots) slot.appendChild(createUrlCardSkeletonElement());
            void import('./urlCard.js').then(({ appendUrlAttachment }) => {
                preserveViewportAround(postBody, () => {
                    for (const slot of slots) {
                        if (!slot.isConnected) continue;
                        const url = urlSlots[Number(slot.dataset.urlAttachment)];
                        slot.replaceChildren();
                        if (url) appendUrlAttachment(slot, url, {
                            visibilityTarget: urlCardVisibilityTarget,
                            renderPost: quoteDepth < 2 ? renderPost : null,
                            options: { ...options, quoteDepth: quoteDepth + 1 },
                        });
                    }
                });
            });
        }
        if (post.content && !post.mask && !splitUrlAttachmentMode(post.content).explicit && !urlSlots.length) {
            appendUrlCard(postBody, post.content, {
                visibilityTarget: urlCardVisibilityTarget,
                hasExistingQuote: Boolean(post.repost_to && post.reposted_post),
                renderPost,
                options,
            });
        }
        if (post.isArticle && !options.fullArticle && !post.mask) {
            const articleLink = document.createElement('a');
            articleLink.href = '#post/' + post.id;
            articleLink.textContent = t('wave2.read_article');
            postContent.append(articleLink);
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

        for (const attachment of remainingAttachments) {
            const itemDiv = buildPostAttachmentItem ? buildPostAttachmentItem(attachment) : null;
            if (itemDiv) attachmentsContainer.appendChild(itemDiv);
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

    if ((post.repost_to || post.reposted_post) && !isSimpleRepost && quoteDepth < 2) {
        const nestedContainer = document.createElement('div');
        nestedContainer.className = 'nested-repost-container';
        if (post.reposted_post) {
            const nestedPostEl = await renderPost(
                post.reposted_post,
                post.reposted_post.author,
                { ...options, mentionsCached: options.readOnly && options.mentionsCached, isNested: true, clampHeight: true, quoteDepth: quoteDepth + 1, detailTimestamp: false },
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
            repostBtn._repostViewer = currentUser?.id;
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
            syncRepostButton(repostBtn, actionTargetPost.id);
            setActionCount(impressionWrap.children[1], Math.max(0, Math.trunc(Number(actionTargetPost.impression_raw_count) || 0)));
        } else {
            actionsDiv.replaceChildren();
        }
    }

    const hasVideoAttachment = Array.isArray(post.attachments)
        && post.attachments.some((attachment) => attachment?.type === 'video');
    // 動画はコントロールごと表示するため、高さ制限の対象にしない。
    if (clampHeight && !post.mask && !hasVideoAttachment) {
        const targetEl = postBody || postMain.querySelector(':scope > .post-body, :scope > .post-content');
        if (targetEl && (post.content || (post.attachments && post.attachments.length > 0) || post.reposted_post)) {
            const useShrink = getCurrentUser()?.settings?.large_post_display === 'shrink';

            if (useShrink) {
                postEl.dataset.shrinkContent = '1';
                if (!targetEl.querySelector('.attachment-item-video')) targetEl.dataset.postSizeTarget = 'shrink';
                postEl.__finalizeImagesRoot = targetEl;
                postEl.__finalizeSize = () => {
                    let inner = targetEl.querySelector(':scope > .post-scale-inner');
                    // A quoted video may be added asynchronously; native controls must remain unscaled.
                    if (targetEl.querySelector('.attachment-item-video')) {
                        if (inner) {
                            inner.style.width = '';
                            inner.style.transform = '';
                        }
                        targetEl.style.height = '';
                        delete targetEl.dataset.postSizeTarget;
                        return;
                    }
                    targetEl.dataset.postSizeTarget = 'shrink';
                    if (!inner) {
                        inner = document.createElement('div');
                        inner.className = 'post-scale-inner';
                        while (targetEl.firstChild) inner.appendChild(targetEl.firstChild);
                        targetEl.appendChild(inner);
                    } else {
                        // URLカードなど、計測後に本文へ足された要素も縮小の対象に含める。
                        for (const child of [...targetEl.childNodes]) {
                            if (child !== inner) inner.appendChild(child);
                        }
                    }

                    // CSS が実際に切り取る高さを使い、テーマや入れ子で上限がずれないようにする。
                    const heightLimit = Number.parseFloat(getComputedStyle(targetEl).maxHeight);
                    // 画像の読み込みなどで測り直すときは、前回の縮小を戻してから測る。
                    inner.style.width = '';
                    inner.style.transform = '';
                    targetEl.style.height = '';
                    const naturalHeight = inner.scrollHeight || 0;
                    if (!Number.isFinite(heightLimit) || heightLimit <= 0 || naturalHeight <= heightLimit) return;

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
                // Only the post's own text is collapsed; attachments and quoted posts have independent layout.
                const clampEl = targetEl.querySelector(':scope > .post-content') ||
                    (targetEl.classList.contains('post-content') ? targetEl : null);
                if (!clampEl) return postEl;
                postEl.dataset.clampContent = '1';
                clampEl.dataset.postSizeTarget = 'clamp';
                // 切り取られていないポストに開閉ボタンを置かない。溢れたときに作る。
                let toggleBtn = null;
                const ensureToggleBtn = () => {
                    if (!toggleBtn?.isConnected) toggleBtn = getPostClampButton(clampEl);
                    return toggleBtn;
                };

                postEl.__finalizeImagesRoot = targetEl;
                postEl.__clampTargetEl = clampEl;
                postEl.__hideClampToggle = () => toggleBtn?.classList.remove('is-visible');
                postEl.__finalizeSize = () => {
                    if (clampEl.querySelector('.attachment-item-video')) {
                        delete clampEl.dataset.postSizeTarget;
                        clampEl.classList.remove('post-content-expanded');
                        if (toggleBtn) {
                            toggleBtn.classList.remove('is-visible', 'expanded');
                            toggleBtn.setAttribute('aria-expanded', 'false');
                            toggleBtn.textContent = t('post.show_more');
                        }
                        return;
                    }
                    clampEl.dataset.postSizeTarget = 'clamp';
                    if (clampEl.classList.contains('post-content-expanded')) {
                        ensureToggleBtn().classList.add('is-visible');
                        return;
                    }
                    const scrollHeight = clampEl.scrollHeight || 0;
                    const clientHeight = clampEl.clientHeight || 0;
                    const clampLimit = Number.parseFloat(window.getComputedStyle(clampEl).maxHeight);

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
            { rootMargin: '480px 0px' },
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
const queuedClampEntries = new Map();
let clampMeasureFrame = null;

function settlePostSize(postEl) {
    // URLカードは計測のあとで差し込まれるので、確定後も測り直せるように残す。
    if (typeof postEl.__finalizeSize === 'function') postEl.__remeasureSize = postEl.__finalizeSize;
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
            for (const entry of entries) queuedClampEntries.set(entry.target, entry);
            if (clampMeasureFrame !== null) return;
            clampMeasureFrame = requestAnimationFrame(() => {
                clampMeasureFrame = null;
                const pending = [...queuedClampEntries.values()];
                queuedClampEntries.clear();
                for (const entry of pending) {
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
        });
    }
    clampSizeTargets.add(postEl);
    postEl.__clampTargetEl.__clampPostEl = postEl;
    clampSizeObserver.observe(postEl.__clampTargetEl);
    return true;
}


function getPostClampButton(target) {
    const body = target.parentElement?.matches('.post-body') ? target.parentElement : target;
    const existing = body.nextElementSibling;
    if (existing?.matches('.post-clamp-toggle')) return existing;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'post-clamp-toggle';
    button.dataset.action = 'toggle-post-clamp';
    button.textContent = t('post.show_more');
    button.setAttribute('aria-expanded', 'false');
    body.after(button);
    return button;
}

function setPostClampExpanded(target, expanded) {
    const button = getPostClampButton(target);
    target.classList.toggle('post-content-expanded', expanded);
    button.setAttribute('aria-expanded', String(expanded));
    button.textContent = expanded ? t('common.close') : t('post.show_more');
    button.classList.toggle('expanded', expanded);
    button.classList.add('is-visible');
}

export function togglePostClamp(button) {
    const body = button?.previousElementSibling;
    const target = body?.matches('[data-post-size-target="clamp"]')
        ? body : body?.querySelector(':scope > [data-post-size-target="clamp"]');
    if (!target || target.closest('.post') !== button.closest('.post')) return;
    setPostClampExpanded(target, !target.classList.contains('post-content-expanded'));
}

// A clipped link remains in sequential keyboard focus. Reveal only clipping ancestors.
export function revealClippedPostFocus(element) {
    if (!(element instanceof Element)) return;
    const selector = '[data-post-size-target="clamp"]:not(.post-content-expanded)';
    let target = element.closest(selector);
    let expanded = false;
    while (target) {
        const bounds = target.getBoundingClientRect();
        const focus = element.getBoundingClientRect();
        if (focus.width > 0 && focus.height > 0
            && (focus.bottom > bounds.bottom + 1 || focus.top < bounds.top - 1)) {
            setPostClampExpanded(target, true);
            expanded = true;
        }
        target = target.parentElement?.closest(selector);
    }
    if (expanded) requestAnimationFrame(() => {
        if (element.isConnected && element === document.activeElement) {
            element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
        }
    });
}

export function remeasurePostSize(node) {
    const postEl = node instanceof Element ? node.closest('.post') : null;
    if (!postEl) return;
    const measure = typeof postEl.__finalizeSize === 'function'
        ? postEl.__finalizeSize
        : postEl.__remeasureSize;
    if (typeof measure !== 'function') return;
    measure();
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
    return groupAvatarImage(getGroupIconUrl(group), 'post-group-menu-icon', { fallbackClass: 'post-group-menu-icon-fallback' });
}

const loadPollView = lazyModule(() => import('./pollView.js'));

export function renderPostPoll(...args) {
    void dispatchLazy(loadPollView, 'renderPostPoll', ...args);
}

// All composer tools use the same visible tooltip, accessible name and button semantics.
function composerToolButton(classes, icon, label, control) {
    const name = escapeHTML(label);
    const state = control === 'toggle' ? ' aria-pressed="false"'
        : control === 'expand' ? ' aria-expanded="false"'
        : control ? ` aria-haspopup="${control}" aria-expanded="false"` : '';
    return `<button type="button" class="${classes}" title="${name}" aria-label="${name}"${state}>${ICONS[icon]}</button>`;
}

export function createPostFormHTML(isModal = false, { draftScope = null } = {}) {
    const currentUser = getCurrentUser();
    const draftMenu = !isModal || draftScope
        ? `<div ${draftScope ? `id="${draftScope}-post-drafts" data-draft-scope="${draftScope}"` : ''} class="post-drafts-menu hidden" role="group" aria-label="${t('composer.drafts')}"></div>`
        : '';
    return `
        <div class="post-form">
            <button type="button" class="post-account-selector" title="${t('composer.account', { name: escapeHTML(currentUser?.name || t('composer.account_unknown')) })}" aria-label="${t('composer.account', { name: escapeHTML(currentUser?.name || t('composer.account_unknown')) })}" aria-haspopup="menu" aria-expanded="false">
                <img ${userAvatarAttributes(currentUser)} class="user-icon nui-avatar" alt="${t('composer.account_icon_alt', { name: escapeHTML(currentUser?.name || t('composer.account_fallback')) })}">
            </button>
            <div class="post-account-menu hidden" role="menu"></div>
            ${isModal ? '<button type="button" class="modal-close-btn" aria-label="' + t('common.close') + '">×</button>' : ''}
            <div class="form-content">
                <div class="post-compose-body">
                <div id="reply-info" class="hidden" style="margin-bottom: 0.5rem; color: var(--secondary-text-color);"></div>
                <div class="markdown-textarea-editor post-content-editor"><textarea id="post-content" class="markdown-content-editor" rows="1" spellcheck="true" data-markdown-content-editor data-server-input-limit="post_content_length" placeholder="${t('composer.placeholder')}"></textarea><div class="markdown-editor-paint" aria-hidden="true"><div class="markdown-editor-placeholder"></div><div class="markdown-editor-preview hidden"></div><div class="markdown-editor-selection"></div><div class="markdown-editor-composition"></div><div class="markdown-editor-caret"></div></div></div>
                <div class="file-preview-container"></div>
                ${isModal ? '<div id="quoting-preview-container"></div>' : ''}
                </div>
                <div class="post-form-actions post-composer-actions">
                    <div class="post-form-tools-row">
                        <div class="post-edit-tools">
                            <div class="post-tool-subgroup post-insert-tools">
                                ${composerToolButton('attachment-button', 'attachment', t('composer.attach'), 'expand')}
                                ${composerToolButton('emoji-pic-button', 'emoji', t('composer.emoji'))}
                            </div>
                            <div class="post-tool-subgroup post-editor-mode-tools"></div>
                        </div>
                        <div class="post-tools-group post-tools-right-start post-composer-options" role="group" aria-label="${t('composer.options')}">
                            <div class="post-tool-subgroup post-audience-tools">
                                ${composerToolButton('post-tool-btn post-group-button', 'group', t('composer.destination', { name: 'Nyaitter' }), 'menu')}
                                ${composerToolButton('post-tool-btn post-lock-button', 'lock', t('group.visibility.open'), 'toggle')}
                                ${composerToolButton('post-tool-btn post-reply-control-button', 'reply_control', t('composer.reply_control.everyone'), 'menu')}
                            </div>
                            <div class="post-tool-subgroup post-attribute-tools">
                                ${composerToolButton('post-tool-btn post-mask-button', 'mask', t('composer.mask'), 'menu')}
                                ${composerToolButton('post-tool-btn post-announcement-button hidden', 'megaphone', t('composer.announcement'), 'toggle')}
                            </div>
                            <div class="post-tool-subgroup post-timing-tools">
                                ${composerToolButton('post-tool-btn post-schedule-button', 'schedule', t('composer.schedule'), 'dialog')}
                            </div>
                        </div>
                    </div>
                    <div class="post-form-submit-row">
                        <button id="post-submit-button" class="nui-button" data-nui="button">${t('composer.submit')}</button>
                    </div>
                    <div class="post-attachment-expansion hidden">
                        ${composerToolButton('post-poll-button', 'poll', t('composer.poll'))}
                    </div>
                    <input type="file" id="file-input" class="hidden" multiple>
                    <div id="emoji-picker" class="hidden"></div>
                    <div class="post-group-menu hidden" role="menu"></div>
                    <div class="post-reply-control-menu hidden" role="menu"></div>
                    <div class="post-mask-menu hidden" role="menu"></div>
                    <div class="post-schedule-menu hidden" role="dialog" aria-label="${t('composer.schedule.dialog')}"></div>
                    ${draftMenu}
                </div>
            </div>
        </div>`;
}

// 投稿欄の操作は表示の後で読み込む。入口は呼び出し順を保ったまま渡す。
const loadComposer = lazyModule(() => import('./composer.js'));

function composerCall(name, args) {
    if (loadComposer.current) return loadComposer.current[name](...args);
    void loadComposer().then(
        (module) => module[name](...args),
        (error) => console.error(error),
    );
    return undefined;
}

export function attachPostFormListeners(container, onPostSuccess = null, onPostConfirmed = null) {
    if (loadComposer.current) return loadComposer.current.attachPostFormListeners(container, onPostSuccess, onPostConfirmed);
    const ready = loadComposer().then(
        (module) => module.attachPostFormListeners(container, onPostSuccess, onPostConfirmed),
    );
    return () => ready.then((ensure) => (ensure ? ensure() : undefined));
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

// 投稿モーダルは開く操作が起きてから読み込む。
const loadPostModal = lazyModule(async () => {
    const [module] = await Promise.all([import('./postModal.js'), loadComposer()]);
    return module;
});

export function openPostModal(replyTo = null, quotingPost = null, options = {}) {
    const open = (module) => {
        if (!options.isCurrent || options.isCurrent()) module.openPostModal(replyTo, quotingPost, options);
    };
    if (loadPostModal.current) {
        open(loadPostModal.current);
        return;
    }
    void loadPostModal().then(
        open,
        (error) => console.error(error),
    );
}

export function closePostModal() {
    loadPostModal.current?.closePostModal();
}

// 下部メニューを広げて使う投稿エディタ。通常の投稿モーダルと同じ依存を
// 先に読み込んでから開く。
export function openDockComposer(options = {}) {
    if (loadPostModal.current) return loadPostModal.current.openDockComposer(options);
    return loadPostModal().then((module) => module.openDockComposer(options));
}

export function expandDockComposer() {
    return loadPostModal.current?.expandDockComposer() ?? false;
}

export function closeDockComposer() {
    if (loadPostModal.current) {
        loadPostModal.current.closeDockComposer();
        return Promise.resolve();
    }
    return Promise.resolve();
}

export function openRepostModal(post, triggerButton) {
    void dispatchLazy(loadPostModal, 'openRepostModal', post, triggerButton);
}

const loadEditPost = lazyModule(async () => {
    const [module, composer] = await Promise.all([import('./editPost.js'), loadComposer()]);
    await composer.loadComposerAttach();
    return module;
});

export const openEditPostModal = lazyAction(loadEditPost, 'openEditPostModal');

const loadPostActions = lazyModule(() => import('./postActions.js'));

export const copyPost = lazyAction(loadPostActions, 'copyPost');

export const pinPost = lazyAction(loadPostActions, 'pinPost');

export function applyRealtimePostMetrics(...args) {
    void dispatchLazy(loadPostActions, 'applyRealtimePostMetrics', ...args);
}

export const applySavedPostEdit = lazyAction(loadPostActions, 'applySavedPostEdit');

export const refreshDisplayedPost = lazyAction(loadPostActions, 'refreshDisplayedPost');

export const deletePost = lazyAction(loadPostActions, 'deletePost');

export const handleDislikePost = lazyAction(loadPostActions, 'handleDislikePost');

export const handleFollowMenuToggle = lazyAction(loadPostActions, 'handleFollowMenuToggle');

export const handleBlockMenuToggle = lazyAction(loadPostActions, 'handleBlockMenuToggle');

export const handleMuteMenuToggle = lazyAction(loadPostActions, 'handleMuteMenuToggle');

export function openReplyControlModal(...args) {
    void dispatchLazy(loadPostActions, 'openReplyControlModal', ...args);
}

export function renderCommunityNoteCard(...args) {
    // ノートを非表示にしている場合はモジュール自体を読み込まない。
    if (getCurrentUser()?.settings?.show_community_notes === false) return undefined;
    if (loadPostActions.current) return loadPostActions.current.renderCommunityNoteCard(...args);
    return loadPostActions().then(
        (module) => module.renderCommunityNoteCard(...args),
        (error) => {
            console.error('renderCommunityNoteCard error:', error);
            return undefined;
        },
    );
}

export function openCommunityNoteModal(...args) {
    void dispatchLazy(loadPostActions, 'openCommunityNoteModal', ...args);
}

export function removePostFromTimeline(postId) {
    const normalizedPostId = Number(postId);
    if (!Number.isInteger(normalizedPostId) || normalizedPostId <= 0) return;

    const displayed = getDisplayedPostElements(normalizedPostId)
        ?? document.querySelectorAll(`.post[data-post-id="${normalizedPostId}"]`);
    displayed.forEach((postElement) => postElement.remove());
}

const postMenuCloseTimers = new WeakMap();
const postMenuTriggers = new WeakMap();
const POST_MENU_CLOSE_MS = 260;

export function preparePostMenuOpen(menu, trigger) {
    if (!menu?.classList) return;
    const timer = postMenuCloseTimers.get(menu);
    if (timer) {
        clearTimeout(timer);
        postMenuCloseTimers.delete(menu);
    }
    menu.classList.remove('is-closing');
    menu.inert = false;
    menu.removeAttribute('aria-hidden');
    if (trigger) {
        postMenuTriggers.set(menu, trigger);
        trigger.setAttribute('aria-expanded', 'true');
    }
}

export function closePostMenu(menu) {
    if (!menu?.classList || !menu.classList.contains('is-visible') || menu.classList.contains('is-closing')) return;
    const trigger = postMenuTriggers.get(menu);
    trigger?.setAttribute('aria-expanded', 'false');
    if (menu.contains(document.activeElement) && trigger?.isConnected && trigger.getClientRects().length) {
        trigger.focus({preventScroll:true});
    }
    menu.inert = true;
    menu.setAttribute('aria-hidden', 'true');
    menu.classList.add('is-closing');
    const finish = () => {
        postMenuCloseTimers.delete(menu);
        menu.classList.remove('is-visible', 'is-closing', 'post-menu-popover');
        menu.style.inset = '';
        menu.style.maxHeight = '';
        menu.style.maxWidth = '';
        menu.style.minWidth = '';
        menu.style.removeProperty('--post-menu-origin');
        menu.style.removeProperty('--post-menu-offset');
    };
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        finish();
        return;
    }
    const timer = postMenuCloseTimers.get(menu);
    if (timer) clearTimeout(timer);
    postMenuCloseTimers.set(menu, setTimeout(finish, POST_MENU_CLOSE_MS));
}

export function handleReplyClick(postId, username, isPrivate = false) {
    if (!getCurrentUser()) return void showLoginGuidance();
    openPostModal({ id: postId, name: username, isPrivate });
}

export const handleLike = lazyAction(loadPostActions, 'handleLike');

export const handleStar = lazyAction(loadPostActions, 'handleStar');

export const handleFollowToggle = lazyAction(loadPostActions, 'handleFollowToggle');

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
