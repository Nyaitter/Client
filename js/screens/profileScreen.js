import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS, decorateMenuButtons } from '../icons.js';

import { rankAvatarAttributes, refreshRankAvatars } from '../modules/rankAvatarIntegration.js';
import {
    getCurrentUser,
    setCurrentUser,
    getAllUsersCache,
    getPublicProfileCache,
    getPublicProfileCacheKey,
    setIsLoadingMore,
    getPostLoadObserver,
} from '../state.js';
import {
    setCurrentPagination,
} from '../state.js';
import {
    cacheUser,
    invalidateTimelinePageCache,
    invalidateDmCaches,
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
    bindPaginationOptionsToRoute,
    isActivePaginationLoader,
    incrementRouterGeneration,
} from '../modules/pagination.js';
import { loadUsersWithPagination } from '../modules/userPagination.js';
import { animateTabContentSwitch } from '../modules/tabSwipe.js';
import {
    getScrollRouteKey,
    saveScrollPosition,
    restoreScrollPosition,
    beginScrollRouteTransition,
    clearSavedScrollPosition,
} from '../modules/scroll.js';
import { getMediaPerPage } from '../modules/theme.js';
import { updateAccountData } from '../modules/accountActions.js';
import { createViewportObserver } from '../utils/viewport.js';
import { positionElementRelativeToAnchor } from '../utils/anchorPosition.js';
import {
    escapeHTML,
    getUserIconUrl,
    getNyaitterId,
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
let profileMorph = null;

function clampProgress(value) {
    return Math.max(0, Math.min(1, value));
}

function restoreProfileIdentity() {
    if (!profileMorph) return;
    for (const [element, anchor] of profileMorph.parts) {
        element.classList.remove('profile-morph-avatar', 'profile-morph-identity');
        element.querySelector('.profile-morph-count')?.remove();
        element.querySelectorAll('h2, .user-id').forEach(child => child.removeAttribute('style'));
        element.removeAttribute('style');
        anchor.replaceWith(element);
    }
    profileMorph = null;
    document.body.classList.remove('profile-morph-active');
    refreshRankAvatars();
}

// スクロール中にレイアウトを読まないよう、アンカーとヘッダーの形状はここで測って保持する。
function measureProfileMorph() {
    const header = document.getElementById("page-header");
    if (!header || !profileMorph) return;
    const [avatarAnchorPart, identityAnchorPart] = profileMorph.parts;
    const headerRect = header.getBoundingClientRect();
    const scale = headerRect.width / header.offsetWidth || 1;
    const backRect = header.querySelector(".header-back-btn").getBoundingClientRect();
    const avatarRect = avatarAnchorPart[1].getBoundingClientRect();
    const identityRect = identityAnchorPart[1].getBoundingClientRect();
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
        avatarLeft: avatarRect.left,
        avatarDocTop: avatarRect.top + scroll,
        avatarWidth: avatarRect.width,
        avatarHeight: avatarRect.height,
        identityLeft: identityRect.left,
        identityDocTop: identityRect.top + scroll,
        identityWidth: identityRect.width,
        identityHeight: identityRect.height,
    };
    profileMorph.stale = false;
}
function updateProfileScrollProgress() {
    const root = document.documentElement;
    const card = document.getElementById('profile-header');
    const header = document.getElementById('page-header');
    if (!matchesMedia('(max-width: 544px)')
        || document.body.dataset.activeScreen !== 'profile-screen'
        || !card || card.classList.contains('hidden') || !header) {
        restoreProfileIdentity();
        root.style.setProperty('--profile-header-reveal', '1');
        return;
    }
    // 先頭では名前もアイコンも元の位置のまま。スクロールし始めてから
    // ヘッダーへ移し、先頭へ戻ったら元に戻す。
    if ((window.scrollY || 0) <= 2) {
        if (profileMorph) {
            restoreProfileIdentity();
            document.body.classList.remove('profile-morph-active');
        }
        root.style.setProperty('--profile-collapse', '0');
        root.style.setProperty('--profile-header-reveal', '0');
        return;
    }
    if (!profileMorph) {
        const avatar = card.querySelector('.user-icon-large');
        const identity = card.querySelector('.profile-identity');
        if (!avatar || !identity) return;
        const avatarElement = avatar.closest(".rank-avatar-wrap") || avatar;
        const parts = [avatarElement, identity].map((element, index) => {
            // 元の配置を残すことで、変形中も本文とスクロール位置を動かさない。
            const anchor = element.cloneNode(true);
            anchor.setAttribute('aria-hidden', 'true');
            anchor.classList.add('profile-morph-anchor');
            anchor.querySelectorAll('a').forEach(link => link.tabIndex = -1);
            element.replaceWith(anchor);
            element.classList.add(index === 0 ? 'profile-morph-avatar' : 'profile-morph-identity');
            (index === 0 ? document.body : header).appendChild(element);
            return [element, anchor];
        });
        const count = document.createElement('div');
        count.className = 'profile-morph-count';
        identity.appendChild(count);
        profileMorph = { parts, count, metrics: null, stale: false, avatarTarget: null };
        document.body.classList.add('profile-morph-active');
    }

    if (!profileMorph.metrics || profileMorph.stale) measureProfileMorph();
    // ランク用ラッパーがある間はラッパーを変形させ、リングも一緒に動かす。
    const rawAvatar = profileMorph.parts[0][0];
    let avatarEl = rawAvatar;
    if (rawAvatar.tagName === "IMG") {
        const wrap = rawAvatar.closest(".rank-avatar-wrap");
        if (wrap) {
            wrap.classList.add("profile-morph-avatar");
            avatarEl = wrap;
        }
    }
    if (profileMorph.avatarTarget !== avatarEl) {
        if (avatarEl !== rawAvatar) {
            rawAvatar.style.width = "";
            rawAvatar.style.height = "";
            rawAvatar.style.transform = "";
        }
        profileMorph.avatarTarget = avatarEl;
    }

    const metrics = profileMorph.metrics;
    const scale = metrics.scale;
    const scroll = window.scrollY || 0;
    const headerLeft = metrics.headerLeft;
    const headerTop = Math.max(metrics.headerDocTop - scroll, 0);
    const [avatarPart, identityPart] = profileMorph.parts;
    const avatarRect = { left: metrics.avatarLeft, top: metrics.avatarDocTop - scroll, width: metrics.avatarWidth, height: metrics.avatarHeight };
    const identityRect = { left: metrics.identityLeft, top: metrics.identityDocTop - scroll, width: metrics.identityWidth, height: metrics.identityHeight };
    const progress = clampProgress(scroll / metrics.distance);
    const avatarScale = 1 - progress * 0.5;
    const identityScale = 1 - progress * 0.25;
    const targetIdentityX = metrics.targetX;
    const targetIdentityY = metrics.targetIdentityY;
    const identityWidthValue = identityRect.width * (1 - progress) + Math.max(0, metrics.availableWidth / identityScale) * progress;

    // 名前と ID の大きさは、書き込みの前に読む。前のフレームの配置で
    // 読むため 1 フレームの遅れはあるが、書き込みの直後の読み取りで
    // 配置計算が走るのを避ける。
    const identity = identityPart[0];
    const name = identity.querySelector("h2");
    const id = identity.querySelector(".user-id");
    const nameRect = name.getBoundingClientRect();
    const idRect = id.getBoundingClientRect();
    const nameWidth = nameRect.width / (scale * identityScale);
    const nameHeight = nameRect.height / (scale * identityScale);
    const idHeight = idRect.height / (scale * identityScale);
    const identityWidth = identityWidthValue / scale;

    for (const [part, rect, targetLeft, targetTop, shrink, width] of [
        [avatarPart, avatarRect, 0, 0, avatarScale, avatarRect.width],
        [identityPart, identityRect, targetIdentityX, targetIdentityY, identityScale, identityWidthValue],
    ]) {
        const element = part === avatarPart ? avatarEl : part[0];
        const isAvatar = part === avatarPart;
        const left = isAvatar
            ? rect.left - headerLeft + rect.width * (1 - shrink) / 2
            : (rect.left - headerLeft) * (1 - progress) + targetLeft * progress;
        const top = isAvatar
            ? rect.top - headerTop + rect.height * (1 - shrink) / 2
            : (rect.top + scroll - headerTop) * (1 - progress) + targetTop * progress;
        element.style.width = (width / scale) + "px";
        element.style.height = (rect.height / scale) + "px";
        element.style.transform = "translate(" + (left / scale) + "px, " + (top / scale) + "px) scale(" + shrink + ")";
    }
    name.style.maxWidth = `${identityWidth * (1 - progress * 0.45)}px`;
    const idLeft = (nameWidth + 8) * progress;
    id.style.left = `${idLeft}px`;
    id.style.top = `${nameHeight * (1 - progress) + (nameHeight - idHeight) / 2 * progress}px`;
    id.style.width = `${Math.max(0, identityWidth - idLeft)}px`;
    const countText = document.getElementById('page-title-sub')?.textContent || '';
    if (profileMorph.count.textContent !== countText) profileMorph.count.textContent = countText;
    profileMorph.count.style.top = `${nameHeight + 4}px`;
    refreshRankAvatars();
    profileMorph.count.style.opacity = progress.toFixed(3);
    profileMorph.count.setAttribute('aria-hidden', progress === 0 ? 'true' : 'false');
    root.style.setProperty('--profile-collapse', progress.toFixed(3));
    const reveal = clampProgress((-identityRect.top + identityRect.height * 0.25) / (96 * scale));
    root.style.setProperty('--profile-header-reveal', (reveal * reveal * (3 - 2 * reveal)).toFixed(3));
}

function teardownProfileScrollTracking() {
    profileScrollCleanup?.();
    profileScrollCleanup = null;
    restoreProfileIdentity();
    document.body.classList.remove('profile-has-banner');
    document.documentElement.style.setProperty('--profile-collapse', '0');
    document.documentElement.style.setProperty('--profile-header-reveal', '0');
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

function getProfileTimelineMode(userId, tab) {
    return profileTimelineModes.get(`${Number(userId)}:${String(tab)}`) || 'posts_only';
}

function setProfileTimelineMode(userId, tab, mode) {
    if (!['posts_only', 'replies_only'].includes(mode)) return;
    setProfileMode(profileTimelineModes, `${Number(userId)}:${String(tab)}`, mode);
}

function getProfileGroupOrder(userId, groupId) {
    return profileGroupOrders.get(`${Number(userId)}:${String(groupId)}`) || 'latest';
}

function setProfileGroupOrder(userId, groupId, order) {
    if (!['latest', 'oldest', 'recommended'].includes(order)) return;
    setProfileMode(profileGroupOrders, `${Number(userId)}:${String(groupId)}`, order);
}

function getProfileMediaMode(userId) {
    return profileMediaModes.get(Number(userId)) || 'all';
}

function setProfileMediaMode(userId, mode) {
    if (!['all', 'image', 'video'].includes(mode)) return;
    setProfileMode(profileMediaModes, Number(userId), mode);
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
        ? (profilePostOrders.get(Number(user.id)) || 'latest')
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
        if (tab === 'posts') setProfileMode(profilePostOrders, Number(user.id), item.dataset.profileTimelineMode);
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

export async function getPublicProfile(userId, { forceRefresh = false } = {}) {
    const normalizedId = Number(userId);
    if (!Number.isInteger(normalizedId) || normalizedId < 0) {
        return { data: null, error: new Error('Invalid user id') };
    }
    const cacheKey = getPublicProfileCacheKey(normalizedId);
    if (!forceRefresh && getPublicProfileCache().has(cacheKey)) {
        const cached = getPublicProfileCache().get(cacheKey);
        if (isFullUserProfile(cached)) {
            return {
                data: cached,
                error: null,
            };
        }
    }
    const result = await globalThis.NyaitterClientInstance.users.get(normalizedId).then(
        (data) => ({ data, error: null }),
        (error) => ({ data: null, error }),
    );
    if (!result.error && result.data?.user) {
        const publicProfileCache = getPublicProfileCache();
        if (publicProfileCache.size >= 200 && !publicProfileCache.has(cacheKey)) {
            publicProfileCache.delete(publicProfileCache.keys().next().value);
        }
        publicProfileCache.set(cacheKey, result.data.user);
        cacheUser(result.data.user);
    }
    return { data: result.data?.user || null, error: result.error };
}

let currentProfileTab = 'posts';

const PROFILE_GROUPS_PAGE_SIZE = 30;
let profileGroupsState = null;

export async function switchProfileTab(
    user,
    subpage,
    { forceRefresh = false, resetScroll = false } = {},
) {
    if (!user?.id) return;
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

    if (!resetScroll) {
        restoreScrollPosition(targetRouteKey);
    }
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
    incrementRouterGeneration();
    renderHeader();

    showScreenCompat('profile-screen', showScreenFn);
    setupProfileScrollTracking();

    const profileHeader = document.getElementById('profile-header');
    const profileTabs = document.getElementById('profile-tabs');

    document.querySelectorAll('#profile-screen .freeze-notice').forEach((el) => el.remove());
    document.getElementById('profile-content').innerHTML = '';
    profileHeader.innerHTML = '<div class="spinner"></div>';
    profileTabs.innerHTML = '';
    // 前回表示の名残で持ち上げ（has-profile-banner）が残らないよう、描画前に必ず外す。
    profileHeader.classList.remove('has-profile-banner');

    try {
        const userResult = await getPublicProfile(userId);
        const { data: user, error } = userResult;
        if (error || !user) {
            profileHeader.innerHTML = `<h2>${t('profile.user_not_found')}</h2>`;
            showLoading(false);
            return;
        }
        user.lock = user.visibility?.posts === 'followers_only';
        user.postCount = Number(user.post_count || 0);
        user.mediaCount = Number(user.media_count || 0);
        const followerCount = Number(user.follower_count || 0);
        await ensureMentionedUsersCached([user.me]);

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
                    <img ${rankAvatarAttributes(user)} src="${getUserIconUrl(user)}" class="user-icon-large nui-avatar profile-hero-avatar" alt="${escapeHTML(user.name)}'s icon">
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
        const userMeHtml = renderNyarkDown(user.me || '', getAllUsersCache(), { allowMarkdown: true, allowContentDecorations: true });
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
                <img ${rankAvatarAttributes(user)} src="${getUserIconUrl(user)}" class="user-icon-large nui-avatar profile-hero-avatar" alt="${escapeHTML(user.name)}'s icon">
                <div class="profile-info profile-hero-copy">
                    <div class="profile-identity"><h2>
                        ${getEmoji(escapeHTML(user.name))}
                        ${user.is_imposter ? `<span class="imposter-badge" title="${t('profile.imposter_title')}">${t('post.imposter_badge')}</span>` : ''}
                    </h2>
                    <div class="user-id" title="Nyaitter ID">${escapeHTML(getUserDisplayId(user))} <span class="user-relation-label" hidden></span></div>
                    </div>
                    <div class="user-me">${userMeHtml}</div>
                    <div class="profile-joined" aria-label="${t('profile.joined_label')}">
                        <svg class="calendar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" focusable="false">
                            <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                            <line x1="16" y1="2" x2="16" y2="6"></line>
                            <line x1="8" y1="2" x2="8" y2="6"></line>
                            <line x1="3" y1="10" x2="21" y2="10"></line>
                        </svg>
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
                        <a href="#profile/${user.id}/following"><strong>${user.following_count || 0}</strong> ${t('timeline.tab.following')}</a>
                        <a href="#profile/${user.id}/followers" id="follower-count"><strong>${followerCount}</strong> ${t('profile.followers_label')}</a>
                    </div>
                </div>
                <div id="profile-actions" class="profile-actions profile-hero-actions"></div>
            </div>`;

        const badges = renderUserBadges(user, { profile: true });
        if (badges) profileHeader.querySelector('.user-me').before(badges);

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

                const menuButton = document.createElement('button');
                menuButton.type = 'button';
                menuButton.className = 'profile-menu-button dm-button';
                menuButton.innerHTML = ICONS.more;
                menuButton.title = t('profile.menu_title');
                menuButton.setAttribute('aria-label', t('profile.menu_title'));
                menuButton.onclick = (e) => {
                    e.stopPropagation();
                    openProfileMenu(user, menuButton);
                };
                actionsContainer.appendChild(menuButton);
            }
        } else if (getCurrentUser() && isCurrentUserProfile(user)) {
            const actionsContainer = profileHeader.querySelector('#profile-actions');
            if (actionsContainer) {
                if (Array.isArray(user.badges)) {
                    const editBadges = document.createElement('a');
                    editBadges.className = 'profile-edit-badges-link nui-button-secondary';
                    editBadges.href = '#settings/profile/badges';
                    editBadges.textContent = t('badges.edit');
                    actionsContainer.append(editBadges);
                }
                const menuButton = document.createElement('button');
                menuButton.type = 'button';
                menuButton.className = 'profile-menu-button dm-button';
                menuButton.innerHTML = ICONS.more;
                menuButton.title = t('profile.menu_title');
                menuButton.setAttribute('aria-label', t('profile.menu_title'));
                menuButton.onclick = (e) => {
                    e.stopPropagation();
                    openProfileMenu(user, menuButton);
                };
                actionsContainer.appendChild(menuButton);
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
        updateRelationLabel();

        profileGroupsState = {
            userId: Number(user.id),
            total: Number(user.groups_total ?? (Array.isArray(user.groups) ? user.groups.length : 0)),
            hasMore: Boolean(user.groups_has_more),
            loading: false,
        };
        const requestedGroupId = String(subpage || '').startsWith('group:')
            ? String(subpage).slice('group:'.length)
            : '';
        if (requestedGroupId) {
            await ensureProfileGroupLoaded(user, requestedGroupId);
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
        profileTabs.onscroll = () => { void loadMoreProfileGroupsOnScroll(user, profileTabs); };
        if (!sharedGroups.some(profileGroupHasPosts)) {
            void fillProfileGroupTabs(user, profileTabs);
        }

        activeProfilePullRefreshUser = user;
        currentProfileTab = subpage;
        await loadProfileTabContent(user, subpage);
        const currentHash = window.location.hash || `#profile/${user.id}`;
        restoreScrollPosition(getScrollRouteKey(currentHash));
        updateProfileScrollProgress();
    } catch (err) {
        profileHeader.innerHTML = `<h2>${t('profile.load_failed')}</h2>`;
        console.error(err);
    } finally {
        showLoading(false);
    }
}

function followListPrivateNoticeHtml(messageKey) {
    return `<div class="profile-private-notice nui-empty-text"><span class="profile-private-notice-icon" aria-hidden="true">${ICONS.lock}</span><p>${t(messageKey)}</p></div>`;
}

export async function loadProfileTabContent(user, subpage, options = {}) {
    const signal = getActiveScreenContext()?.signal;
    const mediaSubType = getProfileMediaMode(user.id);
    const profileHeader = document.getElementById('profile-header');
    const profileTabs = document.getElementById('profile-tabs');
    const contentDiv = document.getElementById('profile-content');

    setIsLoadingMore(false);
    if (getPostLoadObserver()) getPostLoadObserver().disconnect();
    contentDiv.innerHTML = '';

    const isFollowListActive =
        subpage === 'following' || subpage === 'followers' || subpage === 'friends';

    profileHeader.classList.toggle('hidden', isFollowListActive);
    profileTabs.classList.toggle('hidden', isFollowListActive);
    document.querySelectorAll('#profile-screen .freeze-notice').forEach((el) => {
        el.classList.toggle('hidden', isFollowListActive);
    });
    contentDiv.classList.toggle('profile-follow-list', isFollowListActive);

    const pageTitleMain = document.getElementById('page-title-main');
    const pageTitleSub = document.getElementById('page-title-sub');
    pageTitleMain.innerHTML = getEmoji(escapeHTML(user.name));
    if (isFollowListActive) {
        pageTitleSub.textContent = `${getUserDisplayId(user)}`;
    } else if (subpage === 'media') {
        pageTitleSub.textContent = t('profile.media_subtitle', { count: user.mediaCount || 0 });
    } else {
        pageTitleSub.textContent = t('profile.posts_subtitle', { count: user.postCount || 0 });
    }

    const existingSubTabs = document.getElementById('profile-sub-tabs-container');
    if (existingSubTabs) existingSubTabs.remove();

    const isMediaTab = subpage === 'media';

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
            case 'replies': {
                const subType = subpage === 'replies' ? 'replies_only' : 'posts_only';
                const order = subpage === 'replies' ? 'latest' : (profilePostOrders.get(Number(user.id)) || 'latest');
                const pinnedPostId = subType === 'posts_only'
                    ? normalizePostId(user.pinned_post_id)
                    : '';
                await loadPostsWithPagination(contentDiv, 'profile_posts', {
                    userId: user.id,
                    subType,
                    order,
                    pinId: pinnedPostId,
                    pageCache: getProfilePostPageCache(user.id, `${subType}:${order}`, pinnedPostId),
                    signal,
                });
                break;
            }
            case 'likes':
                if (user.visibility?.likes !== 'public') {
                    contentDiv.innerHTML =
                        `<p class="nui-empty-text" style="padding: 2rem; text-align:center;">${t('profile.likes_private')}</p>`;
                    break;
                }
                await loadPostsWithPagination(contentDiv, 'likes', {
                    userId: user.id,
                    pageCache: getProfilePostPageCache(user.id, 'likes'),
                    signal,
                });
                break;
            case 'stars':
                if (user.visibility?.stars !== 'public') {
                    contentDiv.innerHTML =
                        `<p class="nui-empty-text" style="padding: 2rem; text-align:center;">${t('profile.stars_private')}</p>`;
                    break;
                }
                await loadPostsWithPagination(contentDiv, 'stars', {
                    userId: user.id,
                    pageCache: getProfilePostPageCache(user.id, 'stars'),
                    signal,
                });
                break;
            case 'following':
                if (user.visibility?.following !== 'public') {
                    contentDiv.innerHTML = followListPrivateNoticeHtml('profile.following_private');
                    break;
                }
                await loadUsersWithPagination(contentDiv, 'follows', {
                    userId: user.id,
                    pageCache: getUserPageCache(
                        `${getCurrentUser()?.id ?? 'guest'}:profile-users:${user.id}:following`,
                    ),
                    signal,
                });
                break;
            case 'followers':
                if (user.visibility?.followers !== 'public') {
                    contentDiv.innerHTML = followListPrivateNoticeHtml('profile.followers_private');
                    break;
                }
                await loadUsersWithPagination(contentDiv, 'followers', {
                    userId: user.id,
                    pageCache: getUserPageCache(
                        `${getCurrentUser()?.id ?? 'guest'}:profile-users:${user.id}:followers`,
                    ),
                    signal,
                });
                break;
            case 'friends':
                if (user.visibility?.friends !== 'public') {
                    contentDiv.innerHTML = followListPrivateNoticeHtml('profile.friends_private');
                    break;
                }
                await loadUsersWithPagination(contentDiv, 'friends', {
                    userId: user.id,
                    pageCache: getUserPageCache(
                        `${getCurrentUser()?.id ?? 'guest'}:profile-users:${user.id}:friends`,
                    ),
                    signal,
                });
                break;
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
                        gridContainer.querySelectorAll('.media-grid-item').length === 0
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

export function openProfileMenu(targetUser, triggerElement) {
    document.getElementById('profile-menu')?.remove();

    const menu = document.createElement('div');
    menu.id = 'profile-menu';
    menu.className = 'post-menu is-visible';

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

    if (!isCurrentUserProfile(targetUser)) {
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
                invalidateDmCaches();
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
                invalidateDmCaches();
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
    menu.className = 'post-menu profile-notify-menu is-visible';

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
        updateNotifyButtonState(trigger, mode);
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

async function fetchNextProfileGroupsPage(user) {
    const state = profileGroupsState;
    if (!state || state.userId !== Number(user.id) || !state.hasMore || state.loading) return false;
    state.loading = true;
    try {
        const offset = Array.isArray(user.groups) ? user.groups.length : 0;
        const data = await globalThis.NyaitterClientInstance.users.getGroups(user.id, { limit: PROFILE_GROUPS_PAGE_SIZE, offset });
        const page = Array.isArray(data?.groups) ? data.groups : [];
        const known = new Set((user.groups || []).map((group) => String(group.id)));
        const fresh = page.filter((group) => !known.has(String(group.id)));
        if (fresh.length > 0) {
            user.groups = [...(user.groups || []), ...fresh];
        }
        if (data && Number.isFinite(Number(data.total))) state.total = Number(data.total);
        state.hasMore = page.length > 0 && Boolean(data?.has_more);
        return fresh.length > 0;
    } catch (e) {
        console.error(e);
        return false;
    } finally {
        state.loading = false;
    }
}

async function loadMoreProfileGroupsOnScroll(user, container) {
    const state = profileGroupsState;
    if (!state || state.userId !== Number(user.id) || !state.hasMore || state.loading) return;
    if (container.scrollLeft + container.clientWidth < container.scrollWidth - 160) return;
    let before = Array.isArray(user.groups) ? user.groups.length : 0;
    let loaded = await fetchNextProfileGroupsPage(user);
    while (loaded) {
        const fresh = (user.groups || []).slice(before);
        appendProfileGroupTabs(container, user, fresh);
        if (fresh.some(profileGroupHasPosts) || !state.hasMore) break;
        before = Array.isArray(user.groups) ? user.groups.length : 0;
        loaded = await fetchNextProfileGroupsPage(user);
    }
}

async function fillProfileGroupTabs(user, container) {
    const state = profileGroupsState;
    if (!state || state.userId !== Number(user.id)) return;
    while (
        state.hasMore &&
        !(Array.isArray(user.groups) && user.groups.some(profileGroupHasPosts))
    ) {
        const before = Array.isArray(user.groups) ? user.groups.length : 0;
        const loaded = await fetchNextProfileGroupsPage(user);
        if (!loaded) break;
        appendProfileGroupTabs(container, user, (user.groups || []).slice(before));
    }
}

async function ensureProfileGroupLoaded(user, groupId) {
    const state = profileGroupsState;
    if (!state || state.userId !== Number(user.id)) return;
    while (
        state.hasMore &&
        !(Array.isArray(user.groups) && user.groups.some((group) => String(group.id) === String(groupId)))
    ) {
        const loaded = await fetchNextProfileGroupsPage(user);
        if (!loaded) break;
    }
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
