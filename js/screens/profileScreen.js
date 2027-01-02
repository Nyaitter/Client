import '../modules/postMenuController.js';
import { isUserId } from '../utils/userIds.js';
import { t } from '../modules/i18n.js';
import { playModernActionMotion, stopModernActionMotion } from '../modules/modernActionMotion.js';
import { DOM } from '../dom.js';
import { ICONS, decorateMenuButtons } from '../icons.js';

import { rankAvatarAttributes } from '../modules/rankAvatarIntegration.js';
import {
    getCurrentUser,
    setCurrentUser,
    getAllUsersCache,
    getPublicProfileCache,
    getPublicProfileCacheKey,
    setIsLoadingMore,
    getPostLoadObserver,
    setCurrentPagination,
} from '../state.js';
import {
    cacheUser,
    invalidateTimelinePageCache,
    userIdListIncludes,
    isCurrentUserProfile,
    normalizePostId,
    invalidateUserProfilePageCaches,
} from '../modules/cache.js';
import { getUserPageCache } from '../modules/auxiliaryCaches.js';
import {
    getProfilePostPageCache,
    invalidateProfileTabPageCache,
} from '../modules/profilePageCache.js';
import {
    ensureMentionedUsersCached,
    renderPost,
    finalizePostSizes,
} from '../modules/posts.js';
// DMと管理者向けの操作は、押された時点で読み込む。
const handleDmButtonClick = async (...args) =>
    (await import('../modules/dm.js')).handleDmButtonClick(...args);
const loadAdminScreen = () => import('./adminScreen.js');
const adminToggleVerify = async (...args) => (await loadAdminScreen()).adminToggleVerify(...args);
const adminSendNotice = async (...args) => (await loadAdminScreen()).adminSendNotice(...args);
const adminToggleShadow = async (...args) => (await loadAdminScreen()).adminToggleShadow(...args);
const adminFreezeAccount = async (...args) => (await loadAdminScreen()).adminFreezeAccount(...args);
const adminUnfreezeAccount = async (...args) => (await loadAdminScreen()).adminUnfreezeAccount(...args);
const openReportModal = async (...args) => (await loadAdminScreen()).openReportModal(...args);
const openModerationModal = async (...args) => (await loadAdminScreen()).openModerationModal(...args);
import { getEmoji } from '../modules/format.js';
import { renderNyarkDown } from '../modules/nyarkdown.js';
import {
    loadPostsWithPagination,
    privateSectionNoticeHtml,
    bindPaginationOptionsToRoute,
    isActivePaginationLoader,
    canResumePostRows,
    incrementRouterGeneration,
} from '../modules/pagination.js';
import { loadUsersWithPagination } from '../modules/userPagination.js';
import { openPostSearch } from '../utils/postSearchOptions.js';
import { animateTabContentSwitch } from '../modules/tabContentMotion.js';
import {
    getScrollRouteKey,
    getSavedScrollTargetY,
    scrollWindowTo,
    saveScrollPosition,
    restoreScrollPosition,
    beginScrollRouteTransition,
    clearSavedScrollPosition,
    isHistoryTraversalNavigation,
} from '../modules/scroll.js';
import { getMediaPerPage } from '../modules/theme.js';
import { isOffline } from '../modules/offlineTimeline.js';
import { updateAccountData } from '../modules/accountActions.js';
import { createViewportObserver } from '../utils/viewport.js';
import { preserveViewportAround } from '../modules/scrollAnchor.js';
import { positionElementRelativeToAnchor } from '../utils/anchorPosition.js';
import { userAvatarAttributes } from '../utils/userAvatar.js';
import {
    escapeHTML,
    getUserDisplayId,
    getSafeHttpUrl,
    showLoading,
    showAppAlert,
    showAppConfirm,
    showLoginGuidance,
    matchesMedia,
    updateFollowButtonState,
} from '../utils/helpers.js';
import { renderUserBadges } from '../utils/userBadges.js';
import { configureAttachmentImage, getUserHeaderImageUrl } from '../utils/deferredHelpers.js';
import '../iconsExtra.js';

import {
    getActiveScreenContext,
    onScreenCleanup,
    showScreenCompat,
} from '../screenManager.js';

let activeProfilePullRefreshUser = null;

let profileScrollCleanup = null;
const profileFollowListRequests = new WeakMap();
let profileMorph = null;

function clampProgress(value) {
    return Math.max(0, Math.min(1, value));
}

function restoreProfileIdentity() {
    if (!profileMorph) return;
    const { identity, anchor, count } = profileMorph;
    identity.classList.remove('profile-morph-identity');
    count.remove();
    identity.querySelectorAll('.profile-morph-name-ellipsis, .profile-morph-id-ellipsis').forEach(node => node.remove());
    identity.querySelectorAll('h2, .user-id').forEach(child => child.removeAttribute('style'));
    identity.removeAttribute('style');
    anchor.replaceWith(identity);
    profileMorph = null;
    document.body.classList.remove('profile-morph-active');
}

function setProfileScrollVars(collapse, reveal) {
    const header = document.getElementById('page-header');
    const card = document.getElementById('profile-header');
    if (collapse != null) card?.style.setProperty('--profile-collapse', String(collapse));
    if (reveal != null) header?.style.setProperty('--profile-header-reveal', String(reveal));
}

function clearProfileScrollVars() {
    document.getElementById('page-header')?.style.removeProperty('--profile-header-reveal');
    document.getElementById('profile-header')?.style.removeProperty('--profile-collapse');
    document.documentElement.style.removeProperty('--profile-collapse');
    document.documentElement.style.removeProperty('--profile-header-reveal');
}

function setClipWidth(element, visibleWidth, boxWidth) {
    if (!element) return;
    const clip = Math.max(0, boxWidth - Math.max(0, visibleWidth));
    element.style.clipPath = clip > 0.05 ? 'inset(0px ' + clip + 'px 0px 0px)' : 'none';
}

function measureTextAdvances(element) {
    if (!element) return [];
    const node = [...element.childNodes].find(child => child.nodeType === Node.TEXT_NODE && child.textContent.trim());
    if (!node) return [];
    const raw = node.textContent;
    const start = raw.search(/\S/);
    const end = raw.trimEnd().length;
    if (start < 0 || end <= start) return [];
    const range = document.createRange();
    const box = element.getBoundingClientRect();
    const scale = element.offsetWidth ? box.width / element.offsetWidth : 1;
    range.setStart(node, start);
    range.setEnd(node, start);
    const origin = range.getBoundingClientRect().left;
    const advances = [];
    for (let index = start + 1; index <= end; index++) {
        range.setEnd(node, index);
        advances.push((range.getBoundingClientRect().right - origin) / scale);
    }
    return advances;
}

function ellipsisPrefix(advances, naturalWidth, maxWidth, ellipsisWidth) {
    if (naturalWidth <= maxWidth + 0.5) return { clipped: false, width: naturalWidth };
    const limit = Math.max(0, maxWidth - ellipsisWidth);
    let width = 0;
    for (const advance of advances) {
        if (advance > limit + 0.01) break;
        width = advance;
    }
    return { clipped: true, width: Math.min(width, limit) };
}

function syncEllipsisStyle(ellipsis, source) {
    if (!ellipsis || !source) return;
    const style = getComputedStyle(source);
    ellipsis.style.font = style.font;
    ellipsis.style.color = style.color;
    ellipsis.style.letterSpacing = style.letterSpacing;
    ellipsis.style.lineHeight = style.lineHeight;
}

function applyProfileMorphLayout() {
    if (!profileMorph?.metrics) return;
    const { identity, count, metrics } = profileMorph;
    const name = identity.querySelector('h2');
    const id = identity.querySelector('.user-id');
    const startLayout = metrics.identityWidth / metrics.scale;
    const endLayout = Math.max(0, metrics.availableWidth / 0.75) / metrics.scale;
    const layoutWidth = Math.max(startLayout, endLayout);
    const layoutHeight = metrics.identityHeight / metrics.scale;
    metrics.startLayout = startLayout;
    metrics.endLayout = endLayout;
    metrics.layoutWidth = layoutWidth;
    identity.style.width = layoutWidth + 'px';
    identity.style.height = layoutHeight + 'px';
    if (name) {
        name.style.maxWidth = 'none';
        name.style.width = 'max-content';
    }
    if (id) {
        id.style.left = '0px';
        id.style.top = '0px';
        id.style.width = 'max-content';
    }
    count.style.left = '0px';
    count.style.top = '0px';
    count.style.opacity = '0';
}

// スクロール中にレイアウトを読まないよう、アンカーとヘッダーの形状はここで測って保持する。
function measureProfileMorph() {
    const header = document.getElementById("page-header");
    if (!header || !profileMorph) return;
    const headerRect = header.getBoundingClientRect();
    const scale = headerRect.width / header.offsetWidth || 1;
    const backRect = header.querySelector(".header-back-btn").getBoundingClientRect();
    const identityRect = profileMorph.anchor.getBoundingClientRect();
    const scroll = window.scrollY || 0;
    const targetX = backRect.right - headerRect.left + 12 * scale;
    // ヘッダーは固定表示で文書と一緒に動かないため、文書上の位置はレイアウト位置から取る。
    let headerLayoutTop = 0;
    for (let el = header; el; el = el.offsetParent) headerLayoutTop += el.offsetTop || 0;
    profileMorph.metrics = {
        scale,
        distance: Math.max(180 * scale, identityRect.top + scroll - headerRect.top),
        headerLeft: headerRect.left,
        headerDocTop: headerLayoutTop * scale,
        targetX,
        targetIdentityY: (headerRect.height - identityRect.height * 0.75) / 2,
        availableWidth: headerRect.width - targetX - 16 * scale,
        identityLeft: identityRect.left,
        identityDocTop: identityRect.top + scroll,
        identityWidth: identityRect.width,
        identityHeight: identityRect.height,
        nameWidth: 0,
        nameHeight: 0,
        idWidth: 0,
        idHeight: 0,
        nameAdvances: [],
        idAdvances: [],
        nameEllipsisWidth: 0,
        idEllipsisWidth: 0,
        startLayout: 0,
        endLayout: 0,
        layoutWidth: 0,
    };
    applyProfileMorphLayout();
    const name = profileMorph.identity.querySelector('h2');
    const id = profileMorph.identity.querySelector('.user-id');
    const nameEllipsis = profileMorph.identity.querySelector('.profile-morph-name-ellipsis');
    const idEllipsis = profileMorph.identity.querySelector('.profile-morph-id-ellipsis');
    syncEllipsisStyle(nameEllipsis, name);
    syncEllipsisStyle(idEllipsis, id);
    profileMorph.metrics.nameWidth = name?.offsetWidth || 0;
    profileMorph.metrics.nameHeight = name?.offsetHeight || 0;
    profileMorph.metrics.idWidth = id?.offsetWidth || 0;
    profileMorph.metrics.idHeight = id?.offsetHeight || 0;
    profileMorph.metrics.nameEllipsisWidth = nameEllipsis?.offsetWidth || 0;
    profileMorph.metrics.idEllipsisWidth = idEllipsis?.offsetWidth || 0;
    profileMorph.metrics.nameAdvances = measureTextAdvances(name);
    profileMorph.metrics.idAdvances = measureTextAdvances(id);
    const nameAdvance = profileMorph.metrics.nameAdvances.at(-1) || 0;
    const idAdvance = profileMorph.metrics.idAdvances.at(-1) || 0;
    if (nameAdvance > 0) profileMorph.metrics.nameWidth = Math.max(profileMorph.metrics.nameWidth, nameAdvance);
    if (idAdvance > 0) profileMorph.metrics.idWidth = idAdvance;
    profileMorph.count.style.transform = 'translate3d(0, ' + (profileMorph.metrics.nameHeight + 4) + 'px, 0)';
    profileMorph.stale = false;
}
function updateProfileScrollProgress() {
    const card = document.getElementById('profile-header');
    const header = document.getElementById('page-header');
    if (!matchesMedia('(max-width: 544px)')
        || document.body.dataset.activeScreen !== 'profile-screen'
        || !card || card.classList.contains('hidden') || !header) {
        restoreProfileIdentity();
        setProfileScrollVars(null, '1');
        return;
    }
    // アイコンは本文に残し、名前と ID だけをヘッダーへ移す。
    if ((window.scrollY || 0) <= 2) {
        restoreProfileIdentity();
        setProfileScrollVars('0', '0');
        return;
    }
    if (!profileMorph) {
        const identity = card.querySelector('.profile-identity');
        if (!identity) return;
        // 元の配置を残すことで、変形中も本文とスクロール位置を動かさない。
        const anchor = identity.cloneNode(true);
        anchor.setAttribute('aria-hidden', 'true');
        anchor.classList.add('profile-morph-anchor');
        anchor.querySelectorAll('a').forEach(link => link.tabIndex = -1);
        identity.replaceWith(anchor);
        identity.classList.add('profile-morph-identity');
        header.appendChild(identity);
        const count = document.createElement('div');
        count.className = 'profile-morph-count';
        count.style.opacity = '0';
        identity.appendChild(count);
        const nameEllipsis = document.createElement('span');
        nameEllipsis.className = 'profile-morph-name-ellipsis';
        nameEllipsis.textContent = '…';
        nameEllipsis.setAttribute('aria-hidden', 'true');
        identity.appendChild(nameEllipsis);
        const idEllipsis = document.createElement('span');
        idEllipsis.className = 'profile-morph-id-ellipsis';
        idEllipsis.textContent = '…';
        idEllipsis.setAttribute('aria-hidden', 'true');
        identity.appendChild(idEllipsis);
        profileMorph = { identity, anchor, count, nameEllipsis, idEllipsis, metrics: null, stale: false };
        document.body.classList.add('profile-morph-active');
    }

    if (!profileMorph.metrics || profileMorph.stale) measureProfileMorph();
    const { identity, count, nameEllipsis, idEllipsis, metrics } = profileMorph;
    if (!metrics) return;
    const scale = metrics.scale;
    const scroll = window.scrollY || 0;
    const headerLeft = metrics.headerLeft;
    const headerTop = Math.max(metrics.headerDocTop - scroll, 0);
    const progress = clampProgress(scroll / metrics.distance);
    const identityScale = 1 - progress * 0.25;
    // 旧実装と同じく、途中経過の幅は今の縮小率で割ったヘッダー残り幅へ寄せる。
    const identityLayout = metrics.startLayout * (1 - progress) + (Math.max(0, metrics.availableWidth / identityScale) / metrics.scale) * progress;
    const nameMax = identityLayout * (1 - progress * 0.45);
    const nameClip = ellipsisPrefix(metrics.nameAdvances, metrics.nameWidth, nameMax, metrics.nameEllipsisWidth);
    const visibleName = nameClip.clipped ? Math.min(nameMax, nameClip.width + metrics.nameEllipsisWidth) : nameClip.width;
    const name = identity.querySelector('h2');
    const id = identity.querySelector('.user-id');

    const left = (metrics.identityLeft - headerLeft) * (1 - progress) + metrics.targetX * progress;
    const top = (metrics.identityDocTop - headerTop) * (1 - progress) + metrics.targetIdentityY * progress;
    identity.style.transform = 'translate3d(' + (left / scale) + 'px, ' + (top / scale) + 'px, 0) scale(' + identityScale + ')';
    setClipWidth(identity, identityLayout, metrics.layoutWidth);
    setClipWidth(name, nameClip.width, metrics.nameWidth);
    if (nameEllipsis) {
        nameEllipsis.style.opacity = nameClip.clipped ? '1' : '0';
        nameEllipsis.style.transform = 'translate3d(' + nameClip.width + 'px, 0, 0)';
    }
    const idLeft = (visibleName + 8) * progress;
    const idTop = metrics.nameHeight * (1 - progress) + (metrics.nameHeight - metrics.idHeight) / 2 * progress;
    const idMax = Math.max(0, identityLayout - idLeft);
    const idClip = ellipsisPrefix(metrics.idAdvances, metrics.idWidth, idMax, metrics.idEllipsisWidth);
    if (id) {
        id.style.transform = 'translate3d(' + idLeft + 'px, ' + idTop + 'px, 0)';
        setClipWidth(id, idClip.width, metrics.idWidth);
    }
    if (idEllipsis) {
        idEllipsis.style.opacity = idClip.clipped ? '1' : '0';
        idEllipsis.style.transform = 'translate3d(' + (idLeft + idClip.width) + 'px, ' + idTop + 'px, 0)';
    }
    const countText = document.getElementById('page-title-sub')?.textContent || '';
    if (count.textContent !== countText) count.textContent = countText;
    const countOpacity = progress < 0.02 ? 0 : progress;
    count.style.opacity = countOpacity.toFixed(3);
    count.setAttribute('aria-hidden', countOpacity === 0 ? 'true' : 'false');
    const reveal = clampProgress((scroll - metrics.identityDocTop + metrics.identityHeight * 0.25) / (96 * scale));
    setProfileScrollVars(progress.toFixed(3), (reveal * reveal * (3 - 2 * reveal)).toFixed(3));
}

function teardownProfileScrollTracking() {
    profileScrollCleanup?.();
    profileScrollCleanup = null;
    restoreProfileIdentity();
    document.body.classList.remove('profile-has-banner');
    clearProfileScrollVars();
}

function setupProfileScrollTracking() {
    teardownProfileScrollTracking();
    let frame = null;
    // スクロールでは計測値を取り直さない。計測は配置が変わるときだけ
    // 行い、スクロールは次のフレームにまとめて描く。
    const scheduleUpdate = (markStale = true) => {
        if (markStale && profileMorph) profileMorph.stale = true;
        if (frame !== null) return;
        frame = window.requestAnimationFrame(() => {
            frame = null;
            updateProfileScrollProgress();
        });
    };
    const handleScroll = () => scheduleUpdate(false);
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', scheduleUpdate, { passive: true });
    const observer = new ResizeObserver(scheduleUpdate);
    observer.observe(document.getElementById('profile-header'));
    observer.observe(document.getElementById('page-header'));
    const titleObserver = new MutationObserver(scheduleUpdate);
    titleObserver.observe(document.getElementById('page-title-sub'), { childList: true, characterData: true, subtree: true });
    document.fonts?.ready.then(() => {
        if (profileScrollCleanup && profileMorph) {
            profileMorph.stale = true;
            scheduleUpdate();
        }
    });
    profileScrollCleanup = () => {
        window.removeEventListener('scroll', handleScroll);
        window.removeEventListener('resize', scheduleUpdate);
        if (frame !== null) window.cancelAnimationFrame(frame);
        observer.disconnect();
        titleObserver.disconnect();
    };
    onScreenCleanup(teardownProfileScrollTracking);
    scheduleUpdate();
}
const profileTimelineModes = new Map();
const profilePostOrders = new Map();
const profileGroupOrders = new Map();
const profileMediaModes = new Map();

const PROFILE_MODE_CACHE_LIMIT = 200;

function setProfileMode(map, key, value) {
    map.delete(key);
    map.set(key, value);
    while (map.size > PROFILE_MODE_CACHE_LIMIT) {
        map.delete(map.keys().next().value);
    }
}

function profileModeViewerId() {
    return getCurrentUser()?.id ?? 'guest';
}

function getProfileTimelineMode(userId, tab) {
    return profileTimelineModes.get(`${profileModeViewerId()}:${Number(userId)}:${String(tab)}`) || 'posts_only';
}

function setProfileTimelineMode(userId, tab, mode) {
    if (!['posts_only', 'replies_only'].includes(mode)) return;
    setProfileMode(profileTimelineModes, `${profileModeViewerId()}:${Number(userId)}:${String(tab)}`, mode);
}

function getProfilePostOrder(userId) {
    return profilePostOrders.get(`${profileModeViewerId()}:${Number(userId)}`) || 'latest';
}

function setProfilePostOrder(userId, order) {
    if (!['latest', 'oldest', 'recommended'].includes(order)) return;
    setProfileMode(profilePostOrders, `${profileModeViewerId()}:${Number(userId)}`, order);
}

function getProfileGroupOrder(userId, groupId) {
    return profileGroupOrders.get(`${profileModeViewerId()}:${Number(userId)}:${String(groupId)}`) || 'latest';
}

function setProfileGroupOrder(userId, groupId, order) {
    if (!['latest', 'oldest', 'recommended'].includes(order)) return;
    setProfileMode(profileGroupOrders, `${profileModeViewerId()}:${Number(userId)}:${String(groupId)}`, order);
}

function getProfileMediaMode(userId) {
    return profileMediaModes.get(`${profileModeViewerId()}:${Number(userId)}`) || 'all';
}

function setProfileMediaMode(userId, mode) {
    if (!['all', 'image', 'video'].includes(mode)) return;
    setProfileMode(profileMediaModes, `${profileModeViewerId()}:${Number(userId)}`, mode);
}

function closeProfileTimelineModeMenu() {
    document.querySelector('.profile-timeline-mode-menu')?.remove();
}

function openProfileTimelineModeMenu(button, user, tab) {
    closeProfileTimelineModeMenu();
    const menu = document.createElement('div');
    menu.className = 'group-timeline-mode-menu profile-timeline-mode-menu';
    const isGroupTab = String(tab).startsWith('group:');
    const groupId = isGroupTab ? String(tab).slice('group:'.length) : null;
    const mode = tab === 'posts'
        ? getProfilePostOrder(user.id)
        : isGroupTab
          ? getProfileGroupOrder(user.id, groupId)
          : getProfileTimelineMode(user.id, tab);
    const options = (tab === 'posts' || isGroupTab) ? [
        { value: 'latest', label: t('profile.sort_latest'), icon: 'post' },
        { value: 'oldest', label: t('profile.sort_oldest'), icon: 'post' },
        { value: 'recommended', label: t('timeline.tab.recommended'), icon: 'stars' },
    ] : [
        { value: 'posts_only', label: t('composer.submit'), icon: 'post' },
        { value: 'replies_only', label: t('dm.reply_button'), icon: 'reply' },
    ];
    menu.innerHTML = options.map((option) => `<button type="button" class="${option.value === mode ? 'active' : ''}" data-profile-timeline-mode="${option.value}"><span class="menu-item-icon" aria-hidden="true">${ICONS[option.icon]}</span><span class="menu-item-label">${option.label}</span></button>`).join('');
    document.body.appendChild(menu);
    positionElementRelativeToAnchor(menu, button, { placement: 'bottom-start', gap: 6 });
    menu.querySelectorAll('[data-profile-timeline-mode]').forEach((item) => item.addEventListener('click', () => {
        if (tab === 'posts') setProfilePostOrder(user.id, item.dataset.profileTimelineMode);
        else if (isGroupTab) setProfileGroupOrder(user.id, groupId, item.dataset.profileTimelineMode);
        else setProfileTimelineMode(user.id, tab, item.dataset.profileTimelineMode);
        closeProfileTimelineModeMenu();
        void loadProfileTabContent(user, tab);
    }));
    setTimeout(() => document.addEventListener('click', closeProfileTimelineModeMenu, { once: true }), 0);
}

function closeProfileMediaModeMenu() {
    document.querySelector('.profile-media-mode-menu')?.remove();
}

function updateProfileMediaLabel(user) {
    const pageTitleSub = document.getElementById('page-title-sub');
    if (!pageTitleSub) return;
    pageTitleSub.textContent = t('profile.media_subtitle', { count: user.mediaCount || 0 });
}

function openProfileMediaModeMenu(button, user) {
    closeProfileMediaModeMenu();
    const menu = document.createElement('div');
    menu.className = 'group-timeline-mode-menu profile-media-mode-menu';
    const mode = getProfileMediaMode(user.id);
    const options = [
        { value: 'all', label: t('timeline.tab.all'), icon: 'home' },
        { value: 'image', label: t('profile.media_image'), icon: 'attachment' },
        { value: 'video', label: t('profile.media_video'), icon: 'preview' },
    ];
    menu.innerHTML = options.map((option) => `<button type="button" class="${option.value === mode ? 'active' : ''}" data-profile-media-mode="${option.value}"><span class="menu-item-icon" aria-hidden="true">${ICONS[option.icon]}</span><span class="menu-item-label">${option.label}</span></button>`).join('');
    document.body.appendChild(menu);
    positionElementRelativeToAnchor(menu, button, { placement: 'bottom-start', gap: 6 });
    menu.querySelectorAll('[data-profile-media-mode]').forEach((item) => item.addEventListener('click', () => {
        setProfileMediaMode(user.id, item.dataset.profileMediaMode);
        closeProfileMediaModeMenu();
        updateProfileMediaLabel(user);
        void loadProfileTabContent(user, 'media');
    }));
    setTimeout(() => document.addEventListener('click', closeProfileMediaModeMenu, { once: true }), 0);
}

function isFullUserProfile(user) {
    if (!user || typeof user !== 'object') return false;
    return (
        Number.isInteger(Number(user.id)) &&
        (user.name || user.handle) &&
        typeof user.follower_count !== 'undefined' &&
        typeof user.following_count !== 'undefined' &&
        typeof user.post_count !== 'undefined'
    );
}

const pendingPublicProfiles = new WeakMap();

export async function getPublicProfile(userId, { forceRefresh = false } = {}) {
    const normalizedId = Number(userId);
    if (!isUserId(normalizedId)) {
        return { data: null, error: new Error('Invalid user id') };
    }
    const cacheKey = getPublicProfileCacheKey(normalizedId);
    if (!forceRefresh) {
        const cached = getPublicProfileCache().get(cacheKey);
        if (isFullUserProfile(cached)) {
            return {
                data: cached,
                error: null,
            };
        }
    }
    const client = globalThis.NyaitterClientInstance;
    let pending = pendingPublicProfiles.get(client);
    if (!pending) {
        pending = new Map();
        pendingPublicProfiles.set(client, pending);
    }
    if (!forceRefresh && pending.has(cacheKey)) return pending.get(cacheKey);
    const request = client.users.get(normalizedId).then(data => {
        const user = data?.user;
        if (user && pending.get(cacheKey) === request && client === globalThis.NyaitterClientInstance
            && cacheKey === getPublicProfileCacheKey(normalizedId)) {
            const publicProfileCache = getPublicProfileCache();
            if (publicProfileCache.size >= 200 && !publicProfileCache.has(cacheKey)) {
                publicProfileCache.delete(publicProfileCache.keys().next().value);
            }
            publicProfileCache.set(cacheKey, user);
            cacheUser(user);
        }
        return { data: user || null, error: null };
    }, error => ({ data: null, error })).finally(() => {
        if (pending.get(cacheKey) === request) pending.delete(cacheKey);
    });
    pending.set(cacheKey, request);
    return request;
}

let currentProfileTab = 'posts';
let renderedProfile = null;

function profilePostList(user, subpage) {
    switch (subpage) {
        case 'posts':
        case 'replies': {
            const subType = subpage === 'replies' ? 'replies_only' : 'posts_only';
            const order = subpage === 'replies' ? 'latest' : getProfilePostOrder(user.id);
            const pinId = subType === 'posts_only' ? normalizePostId(user.pinned_post_id) : '';
            return { type: 'profile_posts', options: {
                userId: user.id, subType, order, pinId,
                pageCache: getProfilePostPageCache(user.id, `${subType}:${order}`, pinId),
            } };
        }
        case 'likes':
        case 'stars':
            if (user.visibility?.[subpage] !== 'public') return null;
            return { type: subpage, options: {
                userId: user.id, pageCache: getProfilePostPageCache(user.id, subpage),
            } };
        default:
            return null;
    }
}

function profileViewerScope() {
    const viewer = getCurrentUser();
    return JSON.stringify([viewer?.id, viewer?.admin, viewer?.follow, viewer?.block,
        viewer?.mute, viewer?.settings?.user_notifications]);
}

function renderProfileTitle(user, subpage) {
    document.getElementById('page-title-main').innerHTML = getEmoji(escapeHTML(user.name));
    document.getElementById('page-title-sub').textContent =
        ['following', 'followers', 'friends'].includes(subpage)
            ? getUserDisplayId(user)
            : subpage === 'media'
                ? t('profile.media_subtitle', { count: user.mediaCount || 0 })
                : t('profile.posts_subtitle', { count: user.postCount || 0 });
}

async function resumeProfileDetailBack(userId, subpage, context, isCurrent) {
    const retained = renderedProfile;
    const routeKey = getScrollRouteKey();
    if (!context?.present || !isHistoryTraversalNavigation() || !retained
        || Number(userId) !== Number(retained.user.id) || subpage !== currentProfileTab
        || routeKey !== retained.routeKey || retained.viewerScope !== profileViewerScope()
        || retained.client !== globalThis.NyaitterClientInstance
        || getPublicProfileCache().get(getPublicProfileCacheKey(userId)) !== retained.data
        || isOffline() || document.documentElement.dataset.offlineSession === 'true') return false;

    const { user } = retained;
    const list = profilePostList(user, subpage);
    const content = document.getElementById('profile-content');
    if (!list || !list.options.pageCache.pages.has(0)
        || !canResumePostRows(content, list.options.pageCache)) return false;

    profileGroupsState = { ...profileGroupsState, isCurrent, signal: context.signal, loading: false };
    activeProfilePullRefreshUser = user;
    const profileHeader = document.getElementById('profile-header');
    document.body.classList.toggle('profile-has-banner', profileHeader.classList.contains('has-profile-banner'));
    renderProfileTitle(user, subpage);
    restoreScrollPosition(routeKey, null, { retainedViewport: true });
    updateProfileScrollProgress();
    context.earlyScrollKey = routeKey;
    context.present();

    const loader = await loadPostsWithPagination(content, list.type, {
        ...list.options, signal: context.signal, rememberRows: true, resumeRows: true,
    });
    if (!isCurrent()) return true;
    // If the cache was superseded while the observer was being attached, the
    // normal loader already rendered the new page. Restore its position.
    if (!loader?.resumed) {
        delete context.earlyScrollKey;
        restoreScrollPosition(routeKey);
    }
    return true;
}

const PROFILE_GROUPS_PAGE_SIZE = 30;
let profileGroupsState = null;

export async function switchProfileTab(
    user,
    subpage,
    { forceRefresh = false, resetScroll = false } = {},
) {
    if (!user?.id) return;
    const context = getActiveScreenContext();
    const normalizedUserId = Number(user.id);
    const normalizedTab = String(subpage || 'posts');
    const previousTab = currentProfileTab;
    const previousHash =
        previousTab === 'posts'
            ? `#profile/${normalizedUserId}`
            : `#profile/${normalizedUserId}/${previousTab}`;
    const targetHash =
        normalizedTab === 'posts'
            ? `#profile/${normalizedUserId}`
            : `#profile/${normalizedUserId}/${normalizedTab}`;

    const previousRouteKey = getScrollRouteKey(previousHash);
    const targetRouteKey = getScrollRouteKey(targetHash);

    // 異なるタブへ切り替える場合のみ、直前のタブのスクロール位置を保存する
    if (previousTab && previousTab !== normalizedTab) {
        saveScrollPosition(previousRouteKey);
        beginScrollRouteTransition();
    }

    if (forceRefresh) {
        invalidateProfileTabPageCache(normalizedUserId, normalizedTab);
    }

    if (resetScroll) {
        clearSavedScrollPosition(targetRouteKey);
        window.scrollTo({ left: 0, top: 0, behavior: 'auto' });
    }

    currentProfileTab = normalizedTab;

    if (window.location.hash !== targetHash) {
        window.history.replaceState(window.history.state, '', targetHash);
    }

    // タブの切替は、ホームのタイムラインと同じスクロールで動く。
    // 向きは画面のタブの並びから決める。同じ列にない切替は動かさない。
    const tabOrders = [
        [...document.querySelectorAll('#profile-tabs .tab-button')].map((btn) => btn.dataset.tab),
        [...document.querySelectorAll('#profile-sub-tabs-container .tab-button')].map((btn) => btn.dataset.subTab),
    ];
    let direction = 0;
    for (const order of tabOrders) {
        const prevIndex = order.indexOf(previousTab);
        const nextIndex = order.indexOf(normalizedTab);
        if (prevIndex >= 0 && nextIndex >= 0 && prevIndex !== nextIndex) {
            direction = nextIndex > prevIndex ? 1 : -1;
            break;
        }
    }
    await animateTabContentSwitch(
        document.getElementById('profile-content'),
        direction,
        () => loadProfileTabContent(user, normalizedTab),
    );

    if (context !== getActiveScreenContext() || context?.signal.aborted
        || currentProfileTab !== normalizedTab || window.location.hash !== targetHash
        || getScrollRouteKey(targetHash) !== targetRouteKey) return;
    restoreScrollPosition(targetRouteKey);
}

export function resetProfileTabNavigation(userId, subpage) {
    const activeProfile = activeProfilePullRefreshUser;
    if (activeProfile && Number(activeProfile.id) === Number(userId)) {
        void switchProfileTab(activeProfile, subpage, { forceRefresh: true, resetScroll: true });
    } else {
        const normalizedTab = String(subpage || 'posts');
        const hash =
            normalizedTab === 'posts'
                ? `#profile/${Number(userId)}`
                : `#profile/${Number(userId)}/${normalizedTab}`;
        window.location.hash = hash;
    }
}

export async function refreshActiveProfileTab({ userId, subpage } = {}) {
    const activeProfile = activeProfilePullRefreshUser;
    if (activeProfile && Number(activeProfile.id) === Number(userId)) {
        await switchProfileTab(activeProfile, subpage, { forceRefresh: true, resetScroll: true });
    }
}

export async function showProfileScreen(userId, subpage = 'posts', showScreenFn = null) {
    const context = showScreenCompat('profile-screen', showScreenFn);
    if (!context) return;
    incrementRouterGeneration();
    const viewerId = getCurrentUser()?.id;
    const client = globalThis.NyaitterClientInstance;
    const { isCurrent } = bindPaginationOptionsToRoute({
        signal: context.signal,
        isCurrent: () => getCurrentUser()?.id === viewerId,
    });
    renderHeader();
    setupProfileScrollTracking();

    if (await resumeProfileDetailBack(userId, subpage, context, isCurrent)) {
        if (isCurrent()) showLoading(false);
        return;
    }
    if (!isCurrent()) return;
    renderedProfile = null;

    const profileHeader = document.getElementById('profile-header');
    const profileTabs = document.getElementById('profile-tabs');

    document.querySelectorAll('#profile-screen .freeze-notice').forEach((el) => el.remove());
    document.getElementById('profile-content').innerHTML = '';
    profileHeader.innerHTML = '<div class="spinner"></div>';
    profileTabs.innerHTML = '';
    // 前回表示の名残で持ち上げ（has-profile-banner）が残らないよう、描画前に必ず外す。
    profileHeader.classList.remove('has-profile-banner');
    if (getSavedScrollTargetY() === 0) scrollWindowTo(0);

    try {
        const userResult = await getPublicProfile(userId);
        if (!isCurrent()) return;
        const { data, error } = userResult;
        if (error || !data) {
            profileHeader.innerHTML = `<h2>${t('profile.user_not_found')}</h2>`;
            showLoading(false);
            return;
        }
        const user = { ...data, groups: [...(data.groups || [])] };
        user.lock = user.visibility?.posts === 'followers_only';
        user.postCount = Number(user.post_count || 0);
        user.mediaCount = Number(user.media_count || 0);
        const followerCount = Number(user.follower_count || 0);

        const updateRelationLabel = () => {
            const relationLabel = profileHeader.querySelector('.user-relation-label');
            if (!relationLabel) return;
            const viewer = getCurrentUser();
            const followsViewer = user.follows_viewer === true;
            const isFollowing = Boolean(viewer) && userIdListIncludes(viewer.follow, user.id);
            if (!viewer || isCurrentUserProfile(user)) {
                relationLabel.hidden = true;
            } else if (followsViewer && isFollowing) {
                relationLabel.textContent = t('profile.relation_friend');
                relationLabel.hidden = false;
            } else if (followsViewer) {
                relationLabel.textContent = t('profile.relation_follower');
                relationLabel.hidden = false;
            } else {
                relationLabel.hidden = true;
            }
        };

        if (user.account_state === 'frozen') {
            document.getElementById('page-title-main').innerHTML = getEmoji(
                escapeHTML(user.name),
            );
            document.getElementById('page-title-sub').textContent = `${getUserDisplayId(user)}`;
            profileHeader.classList.add('profile-hero');
            profileHeader.setAttribute('data-nui', 'card');
            profileHeader.innerHTML = `
                <div class="profile-hero-main">
                    <img ${rankAvatarAttributes(user)} ${userAvatarAttributes(user)} class="user-icon-large nui-avatar profile-hero-avatar" alt="${escapeHTML(user.name)}'s icon">
                    <div class="profile-info profile-hero-copy">
                        <div class="profile-identity"><h2>${getEmoji(escapeHTML(user.name))}</h2>
                        <div class="user-id" title="Nyaitter ID">${escapeHTML(getUserDisplayId(user))} <span class="user-relation-label" hidden></span></div></div>
                    </div>
                    <div id="profile-actions" class="profile-actions profile-hero-actions"></div>
                </div>`;
            const actionsContainer = profileHeader.querySelector('#profile-actions');
            if (actionsContainer && getCurrentUser()?.admin && !isCurrentUserProfile(user)) {
                const menuButton = document.createElement('button');
                menuButton.type = 'button';
                menuButton.className = 'profile-menu-button dm-button';
                menuButton.innerHTML = ICONS.more;
                menuButton.title = t('profile.admin_menu');
                menuButton.setAttribute('aria-label', t('profile.admin_menu'));
                menuButton.onclick = (event) => {
                    event.stopPropagation();
                    openProfileMenu(user, menuButton);
                };
                actionsContainer.appendChild(menuButton);
            }
            const freezeNotice = document.createElement('div');
            freezeNotice.className = 'freeze-notice';
            freezeNotice.innerHTML = t('profile.frozen_notice', { link: `<a href="rule" target="_blank" rel="noopener noreferrer">${t('profile.rules_link_text')}</a>` });
            profileTabs.innerHTML = '';
            profileTabs.insertAdjacentElement('afterend', freezeNotice);

            updateRelationLabel();
            showLoading(false);
            return;
        }

        let blockNoticeHtml = '';
        if (getCurrentUser() && !isCurrentUserProfile(user)) {
            if (userIdListIncludes(getCurrentUser().block, user.id)) {
                blockNoticeHtml += `<div class="freeze-notice">${t('profile.blocking_notice')}</div>`;
            }
            if (user.is_muted === true || userIdListIncludes(getCurrentUser().mute, user.id)) {
                blockNoticeHtml += `<div class="freeze-notice">${t('profile.muting_notice')}</div>`;
            }
            if (user.relationship?.profile_blocks_viewer) {
                blockNoticeHtml += `<div class="freeze-notice">${t('profile.blocked_by_notice')}</div>`;
            }
            const isFriend = user.follows_viewer === true
                && userIdListIncludes(getCurrentUser().follow, user.id);
            if (user.lock && !isFriend) {
                blockNoticeHtml += `<div class="freeze-notice">${t('profile.private_posts_mutual_notice')}</div>`;
            }
        } else if (!getCurrentUser()) {
            if (user.lock) {
                blockNoticeHtml += `<div class="freeze-notice">${t('profile.private_posts_notice')}</div>`;
            }
        }
        if (blockNoticeHtml) {
            document.querySelectorAll('.freeze-notice').forEach((el) => el.remove());
            profileTabs.insertAdjacentHTML('afterend', blockNoticeHtml);
        }

        const headerImageUrl = getUserHeaderImageUrl(user);
        const renderBiography = () => renderNyarkDown(user.me || '', getAllUsersCache(), { allowMarkdown: true, allowContentDecorations: true });
        const userMeHtml = renderBiography();
        profileHeader.classList.toggle('has-profile-banner', Boolean(headerImageUrl));
        document.body.classList.toggle('profile-has-banner', Boolean(headerImageUrl));
        const profileBannerHtml = headerImageUrl
            ? `<div class="profile-banner nui-cover"><img src="${escapeHTML(headerImageUrl)}" alt="${t('profile.header_image_alt', { name: escapeHTML(user.name) })}"></div>`
            : '';

        profileHeader.classList.add('profile-hero');
        profileHeader.setAttribute('data-nui', 'card');
        profileHeader.innerHTML = `
            ${profileBannerHtml}
            <div class="profile-hero-main">
                <img ${rankAvatarAttributes(user)} ${userAvatarAttributes(user)} class="user-icon-large nui-avatar profile-hero-avatar" alt="${escapeHTML(user.name)}'s icon">
                <div class="profile-info profile-hero-copy">
                    <div class="profile-identity"><h2>
                        ${getEmoji(escapeHTML(user.name))}
                        ${user.is_imposter ? `<span class="imposter-badge" title="${t('profile.imposter_title')}">${t('post.imposter_badge')}</span>` : ''}
                    </h2>
                    <div class="user-id" title="Nyaitter ID">${escapeHTML(getUserDisplayId(user))} <span class="user-relation-label" hidden></span></div>
                    </div>
                    <div class="user-me">${userMeHtml}</div>
                    <div class="profile-joined" aria-label="${t('profile.joined_label')}">
                        <span class="calendar-icon" aria-hidden="true">${ICONS.schedule}</span>
                        <span class="profile-joined-text">${(() => {
                            const value = user.created_at;
                            const d = value ? new Date(value) : null;
                            if (!d || Number.isNaN(d.getTime())) {
                                return t('profile.using_nyaitter');
                            }
                            const parts = new Intl.DateTimeFormat('ja-JP', {
                                timeZone: 'Asia/Tokyo',
                                year: 'numeric',
                                month: 'numeric',
                                day: 'numeric',
                            }).formatToParts(d);
                            const get = (type) => parts.find((part) => part.type === type)?.value;
                            return t('profile.using_since', { year: get('year'), month: get('month'), day: get('day') });
                        })()}</span>
                    </div>
                    <div class="user-stats">
                        <a href="#profile/${encodeURIComponent(user.id)}/following"><strong>${escapeHTML(user.following_count || 0)}</strong> ${t('timeline.tab.following')}</a>
                        <a href="#profile/${encodeURIComponent(user.id)}/followers" id="follower-count"><strong>${escapeHTML(followerCount)}</strong> ${t('profile.followers_label')}</a>
                    </div>
                </div>
                <div id="profile-actions" class="profile-actions profile-hero-actions"></div>
            </div>`;

        const biography = profileHeader.querySelector('.user-me');
        const badges = renderUserBadges(user, { profile: true });
        if (badges) biography.before(badges);
        // Resolve uncached biography mentions without holding the profile and its first page.
        void ensureMentionedUsersCached([user.me]).then(() => {
            if (context.signal.aborted || getActiveScreenContext() !== context
                || getCurrentUser()?.id !== viewerId || globalThis.NyaitterClientInstance !== client
                || !profileHeader.contains(biography)) return;
            const resolved = renderBiography();
            if (resolved !== userMeHtml) preserveViewportAround(biography, () => { biography.innerHTML = resolved; });
        });

        if (getCurrentUser() && !isCurrentUserProfile(user)) {
            const actionsContainer = profileHeader.querySelector('#profile-actions');
            if (actionsContainer) {
                const notifyButton = document.createElement('button');
                notifyButton.type = 'button';
                notifyButton.className = 'profile-notify-button dm-button';
                const currentMode = getCurrentUser()?.settings?.user_notifications?.[user.id] || 'none';
                updateNotifyButtonState(notifyButton, currentMode);
                notifyButton.onclick = (e) => {
                    e.stopPropagation();
                    openNotificationMenu(user, notifyButton);
                };
                actionsContainer.appendChild(notifyButton);

                const dmButton = document.createElement('button');
                dmButton.className = 'dm-button';
                dmButton.title = t('profile.dm_send_title');
                dmButton.innerHTML = ICONS.dm;
                dmButton.onclick = () => handleDmButtonClick(userId);
                actionsContainer.appendChild(dmButton);

                const followButton = document.createElement('button');
                const isFollowing = userIdListIncludes(getCurrentUser().follow, userId);
                updateFollowButtonState(followButton, isFollowing, user.lock);
                followButton.classList.add('profile-follow-button');
                followButton.onclick = async () => {
                    await window.handleFollowToggle(userId, followButton, user.lock);
                    updateRelationLabel();
                };
                actionsContainer.appendChild(followButton);
            }
        } else if (!getCurrentUser()) {
            const actionsContainer = profileHeader.querySelector('#profile-actions');
            if (actionsContainer) {
                const followButton = document.createElement('button');
                updateFollowButtonState(followButton, false, user.lock);
                followButton.classList.add('profile-follow-button');
                followButton.onclick = () => { void showLoginGuidance(); };
                actionsContainer.appendChild(followButton);
            }
        }
        const menuButton = document.createElement('button');
        menuButton.type = 'button';
        menuButton.className = 'profile-menu-button dm-button';
        menuButton.innerHTML = ICONS.more;
        menuButton.title = t('profile.menu_title');
        menuButton.setAttribute('aria-label', menuButton.title);
        menuButton.onclick = (event) => {
            event.stopPropagation();
            openProfileMenu(user, menuButton);
        };
        profileHeader.querySelector('#profile-actions').append(menuButton);
        updateRelationLabel();

        profileGroupsState = {
            userId: Number(user.id),
            isCurrent,
            offset: 0, signal: context.signal,
            hasMore: Boolean(user.groups_has_more),
            loading: false,
        };
        const requestedGroupId = String(subpage || '').startsWith('group:')
            ? String(subpage).slice('group:'.length)
            : '';
        if (requestedGroupId) {
            await ensureProfileGroupLoaded(user, requestedGroupId);
            if (!isCurrent()) return;
        }
        const sharedGroups = Array.isArray(user.groups) ? user.groups : [];
        if (
            requestedGroupId &&
            !sharedGroups.some((group) => String(group.id) === requestedGroupId && profileGroupHasPosts(group))
        ) {
            resetProfileTabNavigation(user.id, 'posts');
            return;
        }

        renderTabs(profileTabs, user, subpage);
        bindProfileTabButtons(profileTabs, user);
        profileTabs.onscroll = () => {
            if (profileTabs.scrollLeft + profileTabs.clientWidth >= profileTabs.scrollWidth - 160) {
                void appendNextProfileGroupPage(user, profileTabs).catch(console.error);
            }
        };
        if (!sharedGroups.some(profileGroupHasPosts) || profileGroupTabsFit(profileTabs)) {
            void appendNextProfileGroupPage(user, profileTabs).catch(console.error);
        }

        activeProfilePullRefreshUser = user;
        currentProfileTab = subpage;
        renderedProfile = { user, data, client, viewerScope: profileViewerScope(), routeKey: null };
        await loadProfileTabContent(user, subpage);
        if (!isCurrent() || currentProfileTab !== subpage) return;
        const currentHash = window.location.hash || `#profile/${user.id}`;
        restoreScrollPosition(getScrollRouteKey(currentHash));
        updateProfileScrollProgress();
    } catch (err) {
        if (!isCurrent()) return;
        profileHeader.innerHTML = `<h2>${t('profile.load_failed')}</h2>`;
        console.error(err);
    } finally {
        if (isCurrent()) showLoading(false);
    }
}

export async function loadProfileTabContent(user, subpage, options = {}) {
    const signal = getActiveScreenContext()?.signal;
    const profileHeader = document.getElementById('profile-header');
    const profileTabs = document.getElementById('profile-tabs');
    const contentDiv = document.getElementById('profile-content');

    setIsLoadingMore(false);
    if (getPostLoadObserver()) getPostLoadObserver().disconnect();
    profileFollowListRequests.get(contentDiv)?.abort();
    profileFollowListRequests.delete(contentDiv);
    contentDiv.innerHTML = '';

    const isFollowListActive =
        subpage === 'following' || subpage === 'followers' || subpage === 'friends';
    document.getElementById('profile-menu')?.remove();
    const menuButton = document.querySelector('#profile-header .profile-menu-button, #page-header .profile-menu-button');
    if (menuButton) {
        const actions = isFollowListActive
            ? DOM.pageHeaderMain.querySelector('.header-with-back-button')
            : profileHeader.querySelector('#profile-actions');
        actions?.append(menuButton);
        const canSearch = !isFollowListActive && Boolean(profilePostSearch(user, subpage));
        menuButton.classList.toggle('hidden', !getCurrentUser() && !canSearch);
    }

    profileHeader.classList.toggle('hidden', isFollowListActive);
    profileTabs.classList.toggle('hidden', isFollowListActive);
    document.querySelectorAll('#profile-screen .freeze-notice').forEach((el) => {
        el.classList.toggle('hidden', isFollowListActive);
    });
    contentDiv.classList.toggle('profile-follow-list', isFollowListActive);

    renderProfileTitle(user, subpage);

    const existingSubTabs = document.getElementById('profile-sub-tabs-container');
    if (existingSubTabs) existingSubTabs.remove();

    if (isFollowListActive) {
        const subTabsContainer = document.createElement('div');
        subTabsContainer.id = 'profile-sub-tabs-container';
        subTabsContainer.innerHTML = `
            <div class="profile-sub-tabs nui-tabs" data-nui="tabs">
                <button class="tab-button nui-tab ${subpage === 'following' ? 'active is-active' : ''}" data-sub-tab="following">${t('timeline.tab.following')}</button>
                <button class="tab-button nui-tab ${subpage === 'followers' ? 'active is-active' : ''}" data-sub-tab="followers">${t('profile.followers_label')}</button>
                <button class="tab-button nui-tab ${subpage === 'friends' ? 'active is-active' : ''}" data-sub-tab="friends">${t('timeline.tab.friends')}</button>
            </div>`;

        DOM.pageHeader.parentNode.insertBefore(
            subTabsContainer,
            DOM.pageHeader.nextSibling,
        );

        subTabsContainer.querySelectorAll('.tab-button').forEach((button) => {
            button.onclick = (e) => {
                e.stopPropagation();
                const subTab = button.dataset.subTab;
                const isSameTab = currentProfileTab === subTab;
                if (isSameTab) {
                    void switchProfileTab(user, subTab, { forceRefresh: true, resetScroll: true });
                } else {
                    void switchProfileTab(user, subTab);
                }
            };
        });
    } else {
        document
            .querySelectorAll('#profile-tabs .tab-button')
            .forEach((btn) => {
                const isActive = btn.dataset.tab === subpage;
                btn.classList.toggle('active', isActive);
                btn.classList.toggle('is-active', isActive);
            });
    }

    try {
        switch (subpage) {
            case 'posts':
            case 'replies':
            case 'likes':
            case 'stars': {
                const list = profilePostList(user, subpage);
                if (!list) {
                    contentDiv.innerHTML = privateSectionNoticeHtml(`profile.${subpage}_private`);
                    break;
                }
                const loader = await loadPostsWithPagination(contentDiv, list.type, {
                    ...list.options, signal, rememberRows: true,
                });
                if (loader?.isActive() && renderedProfile?.user === user
                    && currentProfileTab === subpage && !signal?.aborted) {
                    renderedProfile.routeKey = getScrollRouteKey();
                }
                break;
            }
            case 'following':
            case 'followers':
            case 'friends': {
                if (user.visibility?.[subpage] !== 'public') {
                    contentDiv.innerHTML = privateSectionNoticeHtml(`profile.${subpage}_private`);
                    break;
                }
                if (!contentDiv.isConnected || signal?.aborted) break;
                const viewerId = getCurrentUser()?.id;
                const request = new AbortController();
                profileFollowListRequests.set(contentDiv, request);
                const abort = () => request.abort();
                signal?.addEventListener('abort', abort, { once: true });
                request.signal.addEventListener('abort', () => signal?.removeEventListener('abort', abort), { once: true });
                await loadUsersWithPagination(contentDiv, subpage === 'following' ? 'follows' : subpage, {
                    userId: user.id,
                    pageCache: getUserPageCache(`${viewerId ?? 'guest'}:profile-users:${user.id}:${subpage}`),
                    isCurrent: () => getCurrentUser()?.id === viewerId,
                    signal: request.signal,
                });
                break;
            }
            case 'media': {
                const mediaSubType = getProfileMediaMode(user.id);
                await loadMediaGrid(contentDiv, { userId: user.id, type: mediaSubType === 'all' ? null : mediaSubType });
                break;
            }
            case 'scheduled': {
                if (!isCurrentUserProfile(user)) {
                    contentDiv.innerHTML =
                        `<p class="nui-empty-text" style="padding: 2rem; text-align:center;">${t('profile.no_scheduled_posts')}</p>`;
                    break;
                }
                const data = await globalThis.NyaitterClientInstance.users.getScheduled(user.id, { limit: 50, offset: 0 }, { signal });
                const scheduledPosts = data?.posts || [];
                if (scheduledPosts.length === 0) {
                    contentDiv.innerHTML =
                        `<p class="nui-empty-text" style="padding: 2rem; text-align:center;">${t('profile.no_scheduled_posts')}</p>`;
                    break;
                }
                await ensureMentionedUsersCached(scheduledPosts.map((post) => post.content));
                const scheduledEls = (await Promise.all(
                    scheduledPosts.map((post) => renderPost(post, post.author, { mentionsCached: true, forceDetailedDate: true })),
                )).filter(Boolean);
                const scheduledList = document.createElement('div');
                scheduledList.className = 'post-list';
                scheduledList.append(...scheduledEls);
                contentDiv.appendChild(scheduledList);
                finalizePostSizes(scheduledEls);
                break;
            }
            default:
                if (String(subpage).startsWith('group:')) {
                    const groupId = String(subpage).slice('group:'.length);
                    if (!groupId) throw new Error(t('profile.group_id_invalid'));
                    const order = getProfileGroupOrder(user.id, groupId);
                    await loadPostsWithPagination(contentDiv, 'group_posts', {
                        groupId,
                        authorId: user.id,
                        subType: 'posts_only',
                        order,
                        hideGroupIndicator: true,
                        pageCache: getProfilePostPageCache(user.id, `group:${groupId}:posts_only:${order}`),
                        signal,
                    });
                }
                break;
        }
    } catch (err) {
        contentDiv.innerHTML = `<p class="error-message">${t('profile.content_load_failed')}</p>`;
        console.error('loadProfileTabContent error:', err);
    }
}

export async function loadMediaGrid(container, options = {}) {
    options = bindPaginationOptionsToRoute(options);
    setCurrentPagination({ page: 0, hasMore: true, type: 'media', options });
    const gridContainer = document.createElement('div');
    gridContainer.className = 'media-grid-container';
    container.appendChild(gridContainer);

    let trigger = container.querySelector('.load-more-trigger');
    if (trigger) trigger.remove();

    trigger = document.createElement('div');
    trigger.className = 'load-more-trigger';
    container.appendChild(trigger);

    const MEDIA_PER_PAGE = getMediaPerPage();
    let page = 0;
    let hasMore = true;
    let isLoading = false;
    let preloadMediaPromise = null;

    const fetchMedia = (from) => globalThis.NyaitterClientInstance.users
        .getMedia(options.userId, {
            limit: MEDIA_PER_PAGE,
            offset: from,
            type: options.type || undefined,
        })
        .then(
            (data) => ({ data, error: null }),
            (error) => ({ data: null, error }),
        );

    const triggerPreloadNextMedia = (nextPage) => {
        if (!hasMore || !isActivePaginationLoader(container, trigger, options)) return;
        const nextFrom = nextPage * MEDIA_PER_PAGE;
        preloadMediaPromise = fetchMedia(nextFrom).catch(() => null);
    };

    const loadMore = async () => {
        if (!isActivePaginationLoader(container, trigger, options) || isLoading || !hasMore) {
            return;
        }
        isLoading = true;
        trigger.innerHTML = '<div class="spinner"></div>';

        try {
            const from = page * MEDIA_PER_PAGE;
            let mediaResponse;
            let error;
            if (preloadMediaPromise) {
                const res = await preloadMediaPromise;
                preloadMediaPromise = null;
                mediaResponse = res?.data;
                error = res?.error;
            } else {
                const res = await fetchMedia(from);
                mediaResponse = res?.data;
                error = res?.error;
            }
            const mediaItems = Array.isArray(mediaResponse?.media_items)
                ? mediaResponse.media_items
                : [];

            if (!isActivePaginationLoader(container, trigger, options)) return;

            if (error) {
                console.error('メディアの読み込みに失敗:', error);
                trigger.innerHTML = t('profile.load_failed_short');
            } else {
                if (mediaItems && mediaItems.length > 0) {
                    for (const item of mediaItems) {
                        const itemLink = document.createElement('a');
                        itemLink.href = `#post/${item.post_id}`;
                        itemLink.className = 'media-grid-item';

                        const fileUrl = getSafeHttpUrl(globalThis.NyaitterClientConfig.attachmentFileUrl(item.file_id));
                        if (!fileUrl) continue;
                        if (item.file_type === 'image') {
                            const image = document.createElement('img');
                            configureAttachmentImage(image, fileUrl);
                            image.alt = t('profile.post_media_alt');
                            itemLink.appendChild(image);
                        } else if (item.file_type === 'video') {
                            const video = document.createElement('video');
                            video.src = fileUrl;
                            video.muted = true;
                            video.playsInline = true;
                            video.preload = 'metadata';
                            itemLink.appendChild(video);
                        }
                        gridContainer.appendChild(itemLink);
                    }
                    page++;
                    if (mediaItems.length < MEDIA_PER_PAGE) {
                        hasMore = false;
                    } else if (isActivePaginationLoader(container, trigger, options)) {
                        triggerPreloadNextMedia(page);
                    }
                } else {
                    hasMore = false;
                }

                if (!hasMore) {
                    trigger.innerHTML =
                        !gridContainer.firstElementChild
                            ? `<p class="nui-empty-text" style="padding:2rem;text-align:center;">${t('profile.no_media')}</p>`
                            : t('profile.all_media_loaded');
                    mediaObserver?.disconnect();
                } else {
                    trigger.innerHTML = '';
                    requestAnimationFrame(() => {
                        if (!hasMore || isLoading) return;
                        if (!isActivePaginationLoader(container, trigger, options)) return;
                        const rect = trigger.getBoundingClientRect();
                        const vh = window.innerHeight || document.documentElement.clientHeight || 0;
                        if (rect.top <= vh + 300 && rect.bottom >= -300) {
                            void loadMore();
                        }
                    });
                }
            }
        } finally {
            isLoading = false;
        }
    };

    const mediaObserver = createViewportObserver(
        (entries) => {
            if (entries[0].isIntersecting && isActivePaginationLoader(container, trigger, options)) {
                void loadMore();
            }
        },
        { rootMargin: '300px' },
    );
    mediaObserver.observe(trigger);
    await loadMore();
}

function profilePostSearch(user, tab) {
    if (user.account_state === 'frozen') return null;
    if (tab === 'likes' || tab === 'stars') {
        if (user.visibility?.[tab] !== 'public') return null;
        return {
            query: '',
            options: {
                liked: tab === 'likes',
                bookmarked: tab === 'stars',
                reaction_user_id: isCurrentUserProfile(user) ? undefined : user.id,
            },
        };
    }
    if (user.relationship?.profile_blocks_viewer
        || (user.lock && !isCurrentUserProfile(user)
            && !(user.follows_viewer && userIdListIncludes(getCurrentUser()?.follow, user.id)))) return null;
    return { query: `from:#${user.id} ` };
}

export function openProfileMenu(targetUser, triggerElement) {
    document.getElementById('profile-menu')?.remove();

    const menu = document.createElement('div');
    menu.id = 'profile-menu';
    menu.className = 'post-menu nui-menu-surface is-visible';

    const content = document.getElementById('profile-content');
    const postSearch = content.classList.contains('profile-follow-list') ? null : profilePostSearch(targetUser, currentProfileTab);
    if (postSearch) {
        const searchButton = document.createElement('button');
        searchButton.type = 'button';
        searchButton.className = 'profile-search-menu-btn';
        searchButton.textContent = t('profile.search_posts');
        searchButton.onclick = () => {
            menu.remove();
            openPostSearch(postSearch.query, postSearch.options);
        };
        menu.appendChild(searchButton);
    }


    if (isCurrentUserProfile(targetUser)) {
        const editBtn = document.createElement('button');
        editBtn.className = 'edit-btn';
        editBtn.textContent = t('profile.edit');
        editBtn.onclick = () => {
            menu.remove();
            location.hash = '#settings/profile';
        };
        menu.appendChild(editBtn);
    }

    if (getCurrentUser() && !isCurrentUserProfile(targetUser)) {
        const isMuted = targetUser.is_muted === true
            || userIdListIncludes(getCurrentUser()?.mute, targetUser.id);
        const muteBtn = document.createElement('button');
        muteBtn.className = 'mute-menu-btn';
        muteBtn.textContent = isMuted ? t('profile.unmute') : t('profile.mute');
        muteBtn.onclick = async () => {
            const actionLabel = isMuted ? t('profile.unmute_action') : t('profile.mute_action');
            if (!(await showAppConfirm(t('profile.mute_confirm', { action: actionLabel })))) return;

            muteBtn.disabled = true;
            const currentUser = getCurrentUser();
            try {
                const client = globalThis.NyaitterClientInstance;
                const res = await client.users.toggleMute(targetUser.id);
                const nowMuted = Boolean(res?.muted);
                const updatedMute = Array.isArray(res?.mute)
                    ? res.mute
                    : (nowMuted
                        ? [...(currentUser?.mute || []).filter((id) => Number(id) !== Number(targetUser.id)), Number(targetUser.id)]
                        : (currentUser?.mute || []).filter((id) => Number(id) !== Number(targetUser.id)));
                setCurrentUser({
                    ...currentUser,
                    mute: updatedMute,
                });
                updateAccountData(getCurrentUser());
                invalidateTimelinePageCache();
                invalidateUserProfilePageCaches(targetUser.id);
                getPublicProfileCache().clear();
                menu.remove();
                const { router } = await import('../router.js');
                await router();
            } catch (e) {
                console.error('ミュート操作失敗:', e);
                showAppAlert(t('profile.mute_failed'));
                muteBtn.disabled = false;
            }
        };
        menu.appendChild(muteBtn);

        const isBlocked =
            Array.isArray(getCurrentUser()?.block) &&
            userIdListIncludes(getCurrentUser().block, targetUser.id);
        const blockBtn = document.createElement('button');
        blockBtn.className = 'block-menu-btn';
        blockBtn.textContent = isBlocked ? t('profile.unblock') : t('profile.block');
        blockBtn.onclick = async () => {
            const actionLabel = isBlocked ? t('profile.unblock_action') : t('profile.block_action');
            if (!(await showAppConfirm(t('profile.block_confirm', { action: actionLabel })))) return;

            blockBtn.disabled = true;
            const currentUser = getCurrentUser();
            try {
                const client = globalThis.NyaitterClientInstance;
                const res = await client.users.toggleBlock(targetUser.id);
                const nowBlocked = Boolean(res?.blocked);
                const updatedBlock = Array.isArray(res?.block)
                    ? res.block
                    : (nowBlocked
                        ? [...(currentUser?.block || []).filter((id) => Number(id) !== Number(targetUser.id)), Number(targetUser.id)]
                        : (currentUser?.block || []).filter((id) => Number(id) !== Number(targetUser.id)));
                setCurrentUser({
                    ...currentUser,
                    block: updatedBlock,
                });
                updateAccountData(getCurrentUser());
                invalidateTimelinePageCache();
                invalidateUserProfilePageCaches(targetUser.id);
                getPublicProfileCache().clear();
                menu.remove();
                const { router } = await import('../router.js');
                await router();
            } catch (e) {
                console.error('ブロック操作失敗:', e);
                showAppAlert(t('profile.block_failed'));
                blockBtn.disabled = false;
            }
        };
        menu.appendChild(blockBtn);

        const reportBtn = document.createElement('button');
        reportBtn.className = 'report-btn';
        reportBtn.textContent = t('report.title');
        reportBtn.onclick = () => {
            openReportModal({
                targetKind: 'user',
                targetId: targetUser.id,
                targetLabel: t('profile.report_target_user', { id: getUserDisplayId(targetUser) }),
            });
            menu.remove();
        };
        menu.appendChild(reportBtn);
    }

    if (getCurrentUser()?.admin) {
        if (!isCurrentUserProfile(targetUser)) {
            const moderateBtn = document.createElement('button');
            moderateBtn.className = 'moderate-btn';
            moderateBtn.textContent = t('admin.start_moderation');
            moderateBtn.onclick = () => {
                menu.remove();
                openModerationModal({
                    user: targetUser,
                    onDone: async () => {
                        getPublicProfileCache().clear();
                        const { router } = await import('../router.js');
                        await router();
                    },
                });
            };
            menu.appendChild(moderateBtn);
        }

        const verifyBtn = document.createElement('button');
        verifyBtn.className = 'verify-btn';
        verifyBtn.textContent = targetUser.verify ? t('profile.verify_remove') : t('profile.verify_user');
        verifyBtn.onclick = () => void adminToggleVerify(targetUser);

        const sendNoticeBtn = document.createElement('button');
        sendNoticeBtn.className = 'notice-btn';
        sendNoticeBtn.textContent = t('profile.send_notice');
        sendNoticeBtn.onclick = () => void adminSendNotice(targetUser.id);

        const shadowBtn = document.createElement('button');
        shadowBtn.className = 'delete-btn shadow-btn';
        shadowBtn.textContent = targetUser.shadow ? t('profile.shadow_remove') : t('profile.shadow_add');
        shadowBtn.onclick = () => void adminToggleShadow(targetUser);

        const isFrozen = targetUser.account_state === 'frozen' || Boolean(targetUser.freeze);
        const freezeBtn = document.createElement('button');
        freezeBtn.className = isFrozen ? 'freeze-btn' : 'delete-btn freeze-btn';
        freezeBtn.textContent = isFrozen ? t('profile.unfreeze') : t('admin.action_freeze_title');
        freezeBtn.onclick = () => {
            if (isFrozen) {
                void adminUnfreezeAccount(targetUser.id);
            } else {
                void adminFreezeAccount(targetUser.id);
            }
        };

        menu.appendChild(verifyBtn);
        menu.appendChild(sendNoticeBtn);
        menu.appendChild(shadowBtn);
        menu.appendChild(freezeBtn);
    }

    decorateMenuButtons(menu);

    document.body.appendChild(menu);
    const trigger = triggerElement || document.querySelector('.profile-menu-button');
    if (trigger) {
        positionElementRelativeToAnchor(menu, trigger, { placement: 'bottom-end', gap: 6 });
    }

    setTimeout(() => {
        document.addEventListener('click', (e) => {
            if (!menu.contains(e.target)) {
                menu.remove();
            }
        }, { once: true });
    }, 0);
}

export function updateNotifyButtonState(button, mode = 'none') {
    if (!button) return;
    const isActive = mode && mode !== 'none';
    button.classList.toggle('is-active', isActive);

    let title = t('profile.notify_none_title');
    if (mode === 'important') title = t('profile.notify_important_title');
    else if (mode === 'media') title = t('profile.notify_media_title');
    else if (mode === 'all') title = t('profile.notify_all_title');

    button.title = title;
    button.setAttribute('aria-label', title);
    button.innerHTML = ICONS.notifications;
}

export function openNotificationMenu(targetUser, trigger) {
    document.getElementById('profile-notification-menu')?.remove();
    document.getElementById('profile-menu')?.remove();

    const currentUser = getCurrentUser();
    if (!currentUser) return;

    const currentMode = currentUser.settings?.user_notifications?.[targetUser.id] || 'none';
    const menu = document.createElement('div');
    menu.id = 'profile-notification-menu';
    menu.className = 'post-menu nui-menu-surface profile-notify-menu is-visible';

    const options = [
        { mode: 'none', title: t('profile.notify_none'), desc: '', icon: 'notifications_outline' },
        { mode: 'important', title: t('profile.notify_important'), desc: t('profile.notify_important_desc'), icon: 'megaphone' },
        { mode: 'media', title: t('profile.notify_media'), desc: t('profile.notify_media_desc'), icon: 'attachment' },
        { mode: 'all', title: t('profile.notify_all'), desc: t('profile.notify_all_desc'), icon: 'reply' },
    ];

    options.forEach((opt) => {
        const itemBtn = document.createElement('button');
        itemBtn.type = 'button';
        itemBtn.className = `profile-notify-menu-item${currentMode === opt.mode ? ' is-active' : ''}`;

        const contentDiv = document.createElement('div');
        contentDiv.className = 'profile-notify-item-content';

        const iconSpan = document.createElement('span');
        iconSpan.className = 'menu-item-icon';
        iconSpan.setAttribute('aria-hidden', 'true');
        iconSpan.innerHTML = ICONS[opt.icon];
        itemBtn.appendChild(iconSpan);

        const labelDiv = document.createElement('div');
        labelDiv.className = 'profile-notify-item-label';
        labelDiv.textContent = opt.title;
        contentDiv.appendChild(labelDiv);

        if (opt.desc) {
            const descDiv = document.createElement('div');
            descDiv.className = 'profile-notify-item-desc';
            descDiv.textContent = opt.desc;
            contentDiv.appendChild(descDiv);
        }

        itemBtn.appendChild(contentDiv);

        if (currentMode === opt.mode) {
            const checkSpan = document.createElement('span');
            checkSpan.className = 'profile-notify-check';
            checkSpan.textContent = '✓';
            itemBtn.appendChild(checkSpan);
        }

        itemBtn.onclick = async (e) => {
            e.stopPropagation();
            menu.remove();
            await setUserNotificationMode(targetUser, opt.mode, trigger);
        };

        menu.appendChild(itemBtn);
    });

    document.body.appendChild(menu);
    if (trigger) {
        positionElementRelativeToAnchor(menu, trigger, { placement: 'bottom-end', gap: 6 });
    }

    setTimeout(() => {
        document.addEventListener('click', (e) => {
            if (!menu.contains(e.target)) {
                menu.remove();
            }
        }, { once: true });
    }, 0);
}

async function setUserNotificationMode(targetUser, mode, trigger) {
    const currentUser = getCurrentUser();
    if (!currentUser) return;

    const currentNotifications = { ...(currentUser.settings?.user_notifications || {}) };
    if (mode === 'none') {
        delete currentNotifications[targetUser.id];
    } else {
        currentNotifications[targetUser.id] = mode;
    }

    const updatedSettings = {
        ...(currentUser.settings || {}),
        user_notifications: currentNotifications,
    };

    let updatePayload = null;
    let error = null;
    try {
        updatePayload = await globalThis.NyaitterClientInstance.users.updateProfile({ settings: updatedSettings });
    } catch (e) {
        error = e;
    }

    if (!error) {
        setCurrentUser(
            updatePayload?.user || {
                ...currentUser,
                settings: updatedSettings,
            },
        );
        updateAccountData(getCurrentUser());
        const wasActive = trigger?.classList.contains('is-active');
        if (trigger) stopModernActionMotion(trigger);
        updateNotifyButtonState(trigger, mode);
        if (!wasActive && mode !== 'none') playModernActionMotion(trigger, 'bell');
    } else {
        showAppAlert(t('profile.notify_save_failed'));
    }
}

export function renderHeader() {
    DOM.pageHeaderMain.innerHTML = `
        <div class="header-with-back-button">
            <button class="header-back-btn" data-action="history-back" aria-label="${t('admin.back_label')}">${ICONS.back}</button>
            <h2 id="page-title">
                <div id="page-title-main">${t('nav.profile')}</div>
                <small id="page-title-sub"></small>
            </h2>
        </div>`;
}

function bindProfileTabButtons(container, user) {
    container.querySelectorAll('.tab-button').forEach((button) => {
        if (button.dataset.bound) return;
        button.dataset.bound = '1';
        const tab = button.dataset.tab;
        const canSwitchTimelineMode = tab === 'posts' || String(tab).startsWith('group:');
        const canSwitchMediaMode = tab === 'media';
        let longPressTimer = null;
        let suppressNextClick = false;
        const openModeMenu = (event) => {
            event?.preventDefault();
            suppressNextClick = !event || event.type !== 'contextmenu';
            if (canSwitchTimelineMode) openProfileTimelineModeMenu(button, user, tab);
            else if (canSwitchMediaMode) openProfileMediaModeMenu(button, user);
        };
        if (canSwitchTimelineMode || canSwitchMediaMode) {
            button.addEventListener('contextmenu', openModeMenu);
            button.addEventListener('touchstart', () => {
                longPressTimer = window.setTimeout(() => openModeMenu(), 600);
            }, { passive: true });
            ['touchend', 'touchcancel', 'touchmove'].forEach((eventName) => button.addEventListener(eventName, () => {
                if (longPressTimer) window.clearTimeout(longPressTimer);
                longPressTimer = null;
            }, { passive: true }));
        }
        button.onclick = (e) => {
            e.stopPropagation();
            if (suppressNextClick) {
                suppressNextClick = false;
                return;
            }
            const isSameTab = currentProfileTab === tab;
            if (isSameTab) {
                void switchProfileTab(user, tab, { forceRefresh: true, resetScroll: true });
            } else {
                void switchProfileTab(user, tab);
            }
        };
    });
}

function profileGroupTabButtonHtml(group, activeTab) {
    const key = `group:${group.id}`;
    const name = group.name || t('nav.groups');
    return `<button class="tab-button nui-tab profile-group-tab ${key === activeTab ? 'active is-active' : ''}" data-tab="${escapeHTML(key)}" title="${escapeHTML(name)}">${escapeHTML(name)}</button>`;
}

function profileGroupHasPosts(group) {
    return group?.has_posts === true || group?.hasPosts === true;
}

function appendProfileGroupTabs(container, user, groups) {
    const visible = (groups || []).filter(profileGroupHasPosts);
    if (visible.length === 0) return;
    container.insertAdjacentHTML(
        'beforeend',
        visible.map((group) => profileGroupTabButtonHtml(group, currentProfileTab)).join(''),
    );
    bindProfileTabButtons(container, user);
}

function queryProfileGroups(userId, state, query) {
    return globalThis.NyaitterClientInstance.request('GET', `/users/${encodeURIComponent(userId)}/groups`, {
        query: { has_posts: '1', ...query }, signal: state.signal,
    });
}

// A row that fits has no scroll event to request the remaining visible tabs.
function profileGroupTabsFit(container) {
    return container.clientWidth > 0 && container.scrollWidth <= container.clientWidth;
}

async function appendNextProfileGroupPage(user, container) {
    const state = profileGroupsState;
    if (!state?.isCurrent() || state.userId !== Number(user.id) || !state.hasMore || state.loading) return;
    state.loading = true;
    try {
        // The first filtered page may overlap the groups included in the profile.
        do {
            const page = await queryProfileGroups(user.id, state, { offset: state.offset, limit: PROFILE_GROUPS_PAGE_SIZE });
            if (!state.isCurrent() || profileGroupsState !== state) return;
            const rows = page.groups;
            state.offset += rows.length;
            state.hasMore = rows.length > 0 && Boolean(page.has_more);
            const known = new Set(user.groups.map(group => String(group.id)));
            const fresh = rows.filter(group => !known.has(String(group.id)));
            user.groups.push(...fresh);
            appendProfileGroupTabs(container, user, fresh);
            if (fresh.length && !profileGroupTabsFit(container)) return;
        } while (state.hasMore && (state.offset === PROFILE_GROUPS_PAGE_SIZE || profileGroupTabsFit(container)));
    } finally {
        state.loading = false;
    }
}

async function ensureProfileGroupLoaded(user, groupId) {
    const state = profileGroupsState;
    if (!state?.hasMore || user.groups.some(group => String(group.id) === groupId)) return;
    let page;
    try {
        page = await queryProfileGroups(user.id, state, { group_id: groupId, limit: 1 });
    } catch (error) {
        // An invalid shared route behaves like an absent or inaccessible group.
        if (error.status === 400) return;
        throw error;
    }
    if (!state.isCurrent() || profileGroupsState !== state) return;
    user.groups.push(...page.groups);
}

export function renderTabs(container, user, activeTab) {
    if (!container) return;
    const sharedGroups = Array.isArray(user?.groups) ? user.groups : [];
    const tabs = [
        { key: 'posts', name: t('composer.submit') },
        { key: 'replies', name: t('dm.reply_button') },
        { key: 'media', name: t('profileview.tab_media') },
        { key: 'likes', name: t('nav.likes') },
        { key: 'stars', name: t('nav.stars') },
        ...(isCurrentUserProfile(user)
            ? [{ key: 'scheduled', name: t('profileview.tab_scheduled') }]
            : []),
        ...sharedGroups.filter(profileGroupHasPosts).map((group) => ({
            key: `group:${group.id}`,
            name: group.name || t('nav.groups'),
            className: 'profile-group-tab',
            title: group.name || t('nav.groups'),
        })),
    ];
    container.classList.add('nui-tabs');
    container.setAttribute('data-nui', 'tabs');
    container.innerHTML = tabs.map((tab) => (
        `<button class="tab-button nui-tab ${tab.className || ''} ${tab.key === activeTab ? 'active is-active' : ''}" data-tab="${escapeHTML(tab.key)}" title="${escapeHTML(tab.title || tab.name)}">${escapeHTML(tab.name)}</button>`
    )).join('');
    return tabs;
}
