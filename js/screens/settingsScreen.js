import { createLoadingIndicator, showLoadingStatus } from '../utils/loadingIndicator.js';
import { normalizeDmRealtimeSend } from '../modules/dmTyping.js';
import { DOM } from '../dom.js';
import { showMobileDmDock, setShowMobileDmDock } from '../modules/dmDock.js';
import { ICONS } from '../icons.js';
import {
    getCurrentUser,
    setCurrentUser,
    getNewIconDataUrl,
    setNewIconDataUrl,
    getResetIconToDefault,
    setResetIconToDefault,
    getNewHeaderDataUrl,
    setNewHeaderDataUrl,
    getResetHeaderToDefault,
    setResetHeaderToDefault,
    getSettingsSaveInFlight,
    setSettingsSaveInFlight,
    getSettingsSaveQueued,
    setSettingsSaveQueued,
    getPublicProfileCache,
    getPublicProfileCacheKey,
    getAllUsersCache,
} from '../state.js';
import {
    cacheUser,
    clearAccountLocalState,
    invalidateTimelinePageCache,
    invalidateUserProfilePageCaches,
} from '../modules/cache.js';
import { rememberTimelineViewer } from '../modules/offlineTimeline.js';
import { getJoinedGroups } from '../modules/joinedGroups.js';
import {
    applyInterfaceTheme,
    applyColorTheme,
    normalizeColorTheme,
    getSafeColorPalette,
    HEX_COLOR_PATTERN,
    applyDataSaverButtonState,
} from '../modules/theme.js';
import { centerOf, circularViewTransition } from '../modules/viewTransition.js';
import {
    togglePushSubscription,
    loadPushSettingsState,
} from '../modules/pwa.js';
import { updateAccountData, handleLogout } from '../modules/accountActions.js';
import {
    openAccountSwitcherModal,
    checkSession,
    refreshAccountList,
    lookupDeviceLoginRequest,
    openDeviceLoginApprovalModal,
    openLoginModal,
} from '../modules/auth.js';
import {
    updateNavAndSidebars,
    ALL_SIDEBAR_ITEMS,
    SIDEBAR_ITEM_KEYS,
    DEFAULT_SIDEBAR,
    getSavedSideMenu,
    writeSideMenuMirror,
    isSidebarItemAvailable,
} from '../modules/sidebar.js';
import { applyDataSaverRealtimePreference, unsubscribeFromChanges } from '../modules/realtimeClient.js';
import { refreshMarkdownContentEditors } from '../modules/editor.js';
import { renderNyarkDown } from '../modules/nyarkdown.js';
import { isSafeWebUrl } from '../modules/safeUrl.js';
import { getDmKeyState, hasStoredDmKeyCode } from '../modules/dmCrypto.js';
import { renderDmKeyCode } from '../modules/dmKeyCode.js';
import { router } from '../router.js';
import {
    getSettingsGroupFromHash,
    normalizeDmInvitation,
    normalizeLargePostDisplay,
    normalizePostActionLayout,
    SETTINGS_GROUP_DETAILS,
    SETTINGS_CATEGORY_DETAILS,
} from './settings/config.js';
import { readSettingsForm, getCustomColorsFromInputs } from './settings/formModel.js';
import { t, getLanguage, getAvailableLanguages, languageName, setLanguage } from '../modules/i18n.js';
import { rebuildSettings, bindSettingsDiscovery, bindSettingsNetworkUsage, syncSettingsMenu } from './settings/redesign.js';
import { bindSettingsStatus } from './settings/status.js';
import { bindSettingsTrustFactors } from './settings/trustFactors.js';
import { bindSettingsSignupInvites } from './settings/signupInvites.js';
import { bindGithubApplication, requestContributorStatus } from './settings/contributorBadge.js';
import { bindSettingsDisplayRanks } from './settings/displayRanks.js';
import { bindSettingsHandleEditor, bindSettingsProfileEditor } from './settings/profileEditor.js';
import { mountSoundSettings } from '../modules/mcs/sound/soundSettingsView.js';
import { mountPrivacyPanel } from '../modules/mcs/message/privacyView.js';
import { DEFAULT_HOME_TABS, getSavedHomeTabs, getSavedHomeGroupTabs, getSavedHomeListTabs, sortHomeGroupsByOrder, sortHomeTabItemsByOrder, getHomeLists, toHomeTabIds } from './settings/homeTabs.js';
import { ALL_HOME_TABS } from './settings/homeTabDefinitions.js';
import { sanitizeHomeTabs } from '../utils/homeTimelineTabs.js';
import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';
import { initAdvancedThemeSettings } from '../modules/advancedTheme.js';
import {
    handleQuickSpaceSettingChange,
    initQuickSpace,
    syncQuickSpaceSettingsForm,
} from '../modules/quickspace.js';
import { uploadFileViaEdgeFunction, deleteFilesViaEdgeFunction } from '../modules/uploads.js';
import '../iconsExtra.js';
import { setUserAvatarSource, userAvatarAttributes } from '../utils/userAvatar.js';
import {
    escapeHTML,
    getSafeHttpUrl,
    copyTextToClipboard,
    formatNyaitterId,
    normalizePostTimestampFormat,
    normalizeToastDurationSeconds,
    showLoading,
    showAppAlert,
    showAppConfirm,
    showToast,
} from '../utils/helpers.js';
import { formatSecurityTimestamp, getUserHeaderImageUrl } from '../utils/deferredHelpers.js';
import { applyServerInputLimits } from '../utils/inputLimits.js';
import { clientVersionPanel, loadClientSettings } from '../modules/clientVersion.js';

// login.jsからもアプリ共通ダイアログを利用できるように橋渡しする。
if (typeof globalThis.showAppAlert !== 'function') {
    globalThis.showAppAlert = showAppAlert;
}

// The navigation customizers edit settings directly in the live model.
// Track those explicit writes so an older autosave response cannot undo a
// newer queued reorder. Server normalization still wins for untouched keys.
let modelSettingRevision = 0;
const modelSettingWrites = new Map();

function writeModelSetting(user, key, value, rememberHome = false) {
    if (!user.settings) user.settings = {};
    user.settings[key] = value;
    modelSettingWrites.set(key, { userId: user.id, revision: ++modelSettingRevision, value });
    if (rememberHome) rememberTimelineViewer(user);
    requestSettingsSave();
}

function mergeSettingsResponse(user, normalized, submittedRevision) {
    const settings = { ...(user.settings || {}), ...(normalized || {}) };
    for (const [key, write] of modelSettingWrites) {
        if (write.userId !== user.id) continue;
        if (write.revision > submittedRevision) {
            // A later edit is already queued; carry its exact model value
            // into the next request even if this response was normalized.
            settings[key] = write.value;
        } else {
            modelSettingWrites.delete(key);
        }
    }
    return settings;
}

export function saveHomeTabs(tabs) {
    const sanitized = sanitizeHomeTabs(tabs);

    const user = getCurrentUser();
    const userId = user?.id ?? 'guest';
    try {
        localStorage.setItem(`nyaitter_home_tabs_${userId}`, JSON.stringify(sanitized));
    } catch (_) {}

    if (user) {
        writeModelSetting(user, 'home_tabs', sanitized, true);
    }
}

export function saveHomeGroupTabs(prefs) {
    const toIds = (list) => (Array.isArray(list) ? list : [])
        .map((value) => String(value))
        .filter((value, index, array) => value && array.indexOf(value) === index);
    const sanitized = { order: toIds(prefs?.order), hidden: toIds(prefs?.hidden) };

    const user = getCurrentUser();
    const userId = user?.id ?? 'guest';
    try {
        localStorage.setItem(`nyaitter_home_group_tabs_${userId}`, JSON.stringify(sanitized));
    } catch (_) {}

    if (user) {
        writeModelSetting(user, 'home_group_tabs', sanitized, true);
    }
}

export function saveHomeListTabs(prefs) {
    const sanitized = { order: toHomeTabIds(prefs?.order), visible: toHomeTabIds(prefs?.visible) };

    const user = getCurrentUser();
    const userId = user?.id ?? 'guest';
    try {
        localStorage.setItem(`nyaitter_home_list_tabs_${userId}`, JSON.stringify(sanitized));
    } catch (_) {}

    if (user) {
        writeModelSetting(user, 'home_list_tabs', sanitized, true);
    }
}

export function saveSideMenu(outlet, zones) {
    if (outlet !== 'pc' && outlet !== 'mobile') return;

    // 不明キーと重複を落とし、同じキーが両ゾーンにあればbar側を優先する
    const seen = new Set();
    const pickKeys = (keys) => (Array.isArray(keys) ? keys : []).filter((key) => {
        if (!SIDEBAR_ITEM_KEYS.includes(key) || seen.has(key)) return false;
        seen.add(key);
        return true;
    });
    const bar = pickKeys(zones?.bar);
    const more = pickKeys(zones?.more);

    // どちらのゾーンにも無い項目は、その出口の既定のゾーン末尾に補完し、項目を落とさない
    const defaultBar = new Set(DEFAULT_SIDEBAR[outlet].bar);
    SIDEBAR_ITEM_KEYS.forEach((key) => {
        if (seen.has(key)) return;
        seen.add(key);
        (defaultBar.has(key) ? bar : more).push(key);
    });

    const next = { ...getSavedSideMenu(), [outlet]: { bar, more } };

    const user = getCurrentUser();
    const userId = user?.id ?? 'guest';
    writeSideMenuMirror(userId, next);

    if (user) {
        writeModelSetting(user, 'side_menu', next);
    }
}

export function imageDataUrlToFile(dataUrl) {
    const match = /^data:(image\/(?:jpeg|png|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(
        String(dataUrl || ''),
    );
    if (!match) {
        throw new Error(t('settings.profile.image_format_invalid'));
    }

    const mimeType = match[1].toLowerCase();
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
    }

    const extension = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/gif': 'gif',
        'image/webp': 'webp',
    }[mimeType] || 'png';
    return new File([bytes], `upload.${extension}`, { type: mimeType });
}

export function requestSettingsSave(
    form = document.getElementById('settings-form'),
    context = getActiveScreenContext(),
) {
    if (!getCurrentUser() || !form) return;
    if (getSettingsSaveInFlight()) {
        setSettingsSaveQueued(true);
        return;
    }
    void saveSettings(form, context);
}

export async function saveSettings(form, context = getActiveScreenContext()) {
    if (!getCurrentUser() || !form) return;
    if (!form.reportValidity()) return;

    setSettingsSaveInFlight(true);
    const submittedModelRevision = modelSettingRevision;
    const submittingUserId = getCurrentUser().id;

    let submittedSettings;
    try {
        const updatedData = readSettingsForm(form, getCurrentUser().settings || {});
        submittedSettings = updatedData.settings;
        if (!updatedData.name) throw new Error(t('settings.profile.username_required'));

        const previousStoredFileIds = new Set();
        const uploadedFileIds = [];
        const previousStoredIconId =
            typeof getCurrentUser().icon_data === 'string' &&
            !getCurrentUser().icon_data.startsWith('data:image')
                ? getCurrentUser().icon_data
                : null;
        const previousStoredHeaderId =
            typeof getCurrentUser().header_image === 'string' &&
            !getCurrentUser().header_image.startsWith('data:image')
                ? getCurrentUser().header_image
                : null;

        try {
            if (getResetIconToDefault()) {
                updatedData.icon_data = null;
                if (previousStoredIconId) previousStoredFileIds.add(previousStoredIconId);
            } else if (getNewIconDataUrl()) {
                const fileId = await uploadFileViaEdgeFunction(
                    imageDataUrlToFile(getNewIconDataUrl()),
                    { replaceId: previousStoredIconId },
                );
                if (!previousStoredIconId) uploadedFileIds.push(fileId);
                updatedData.icon_data = fileId;
            }
            if (getResetHeaderToDefault()) {
                updatedData.header_image = null;
                if (previousStoredHeaderId) previousStoredFileIds.add(previousStoredHeaderId);
            } else if (getNewHeaderDataUrl()) {
                const fileId = await uploadFileViaEdgeFunction(
                    imageDataUrlToFile(getNewHeaderDataUrl()),
                    { replaceId: previousStoredHeaderId },
                );
                if (!previousStoredHeaderId) uploadedFileIds.push(fileId);
                updatedData.header_image = fileId;
            }
        } catch (error) {
            if (uploadedFileIds.length > 0) await deleteFilesViaEdgeFunction(uploadedFileIds);
            throw error;
        }

        let data;
        try {
            const payload = await globalThis.NyaitterClientInstance.users.updateProfile({
                name: updatedData.name,
                me: updatedData.me,
                handleId: updatedData.handle_id,
                settings: updatedData.settings,
                iconData: updatedData.icon_data,
                headerImage: updatedData.header_image,
            });
            data = payload?.user || payload;
        } catch (error) {
            if (uploadedFileIds.length > 0) await deleteFilesViaEdgeFunction(uploadedFileIds);
            throw error;
        }
        if (previousStoredFileIds.size > 0) {
            await deleteFilesViaEdgeFunction([...previousStoredFileIds]);
        }

        if (!data || typeof data !== 'object') {
            throw new Error(t('settings.account.settings_fetch_failed'));
        }
        const currentUser = getCurrentUser();
        if (context?.signal?.aborted || currentUser?.id !== submittingUserId) return;
        const updatedUser = {
            ...currentUser,
            ...data,
            settings: mergeSettingsResponse(currentUser, data.settings, submittedModelRevision),
        };
        applySettingsUser(updatedUser);
        reconcileDisplaySettings(form, updatedUser.settings, submittedSettings);
        updateAccountData(updatedUser);
        applyInterfaceTheme(updatedUser.settings?.theme || 'light');
        applyColorTheme(updatedUser.settings || {});
        applyDataSaverRealtimePreference();
        applyDataSaverButtonState();
        refreshMarkdownContentEditors();
        await updateNavAndSidebars();
        setNewIconDataUrl(null);
        setResetIconToDefault(false);
        setNewHeaderDataUrl(null);
        setResetHeaderToDefault(false);
    } catch (error) {
        if (context?.signal?.aborted) return;
        console.error('設定の自動保存に失敗:', error);
        const errorItems = Array.isArray(error?.data?.errors) && error.data.errors.length > 0
            ? error.data.errors.map((entry) => String(entry))
            : [error?.message || t('toast.save_failed_title')];
        showToast(null, { title: t('toast.save_failed_title'), items: errorItems });
        if (submittedSettings) reconcileDisplaySettings(form, getCurrentUser()?.settings || {}, submittedSettings, true);
    } finally {
        setSettingsSaveInFlight(false);
        if (getSettingsSaveQueued() && !context?.signal?.aborted) {
            setSettingsSaveQueued(false);
            requestSettingsSave(form, context);
        } else if (context?.signal?.aborted) {
            setSettingsSaveQueued(false);
        }
    }
}

function applySettingsUser(user) {
    const badgeIds = u => u.badges?.map(badge => badge.id);
    if (JSON.stringify(badgeIds(user)) !== JSON.stringify(badgeIds(getCurrentUser()))) {
        invalidateTimelinePageCache();
        invalidateUserProfilePageCaches(user.id);
    }
    setCurrentUser(user);
    cacheUser(user);
    getPublicProfileCache().delete(getPublicProfileCacheKey(Number(user.id)));
}

function reconcileDisplaySettings(form, settings, submitted, failed = false) {
    const checkbox = form.querySelector('#setting-show-ranks');
    if (checkbox && checkbox.checked === submitted.show_ranks) {
        checkbox.checked = settings.show_ranks !== false;
        document.dispatchEvent(new CustomEvent('rank-display-preference-change', {
            detail: { enabled: checkbox.checked },
        }));
    }
    form.dispatchEvent(new CustomEvent('settings-badges-save', {
        detail: { user: getCurrentUser(), submitted, failed },
    }));
    form.dispatchEvent(new CustomEvent('settings-rank-display-save', {
        detail: { settings, submitted, failed },
    }));
}

let disposeSettingsSignupInvites;

export async function showSettingsScreen(hash, showScreenFn) {
    disposeSettingsSignupInvites?.();
    const initialGroup = getSettingsGroupFromHash(hash);
    if (!getCurrentUser()) {
        window.location.hash = '#';
        return;
    }
    document.body.classList.remove('client-versions-screen');
    DOM.pageHeaderMain.innerHTML = `
        <h2 id="page-title">${t('settings.group.overview.title')}</h2>`;
    const wasSettingsActive = document.body.dataset.activeScreen === 'settings-screen';
    showScreenCompat('settings-screen', showScreenFn);
    const settingsScreenContext = getActiveScreenContext();

    const bottomNav = document.getElementById('left-nav');
    const updateSettingsInset = () => {
        const inset = bottomNav && getComputedStyle(bottomNav).position === 'fixed'
            ? bottomNav.offsetHeight : 0;
        DOM.mainContent.style.setProperty('--settings-bottom-inset', `${inset}px`);
    };
    const bottomNavObserver = bottomNav && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateSettingsInset) : null;
    bottomNavObserver?.observe(bottomNav);
    window.addEventListener('resize', updateSettingsInset, { passive: true });
    updateSettingsInset();
    settingsScreenContext?.addCleanup(() => {
        bottomNavObserver?.disconnect();
        window.removeEventListener('resize', updateSettingsInset);
        DOM.mainContent.style.removeProperty('--settings-bottom-inset');
    });

    setNewIconDataUrl(null);
    setResetIconToDefault(false);
    setNewHeaderDataUrl(null);
    setResetHeaderToDefault(false);

    document.getElementById('settings-screen').innerHTML = `
        <div class="settings-layout nui-split" data-nui="split">
            <nav class="settings-group-list nui-nav" aria-label="${t('settings.nav.group_label')}" data-nui="nav"></nav>
            <form id="settings-form" class="settings-detail nui-form" data-nui="form">
                <div class="settings-detail-heading nui-section-heading">
                    <div class="settings-heading-row">
                        <button type="button" class="header-back-btn" id="settings-back-btn" data-action="history-back" aria-label="${t('common.back')}" hidden>${ICONS.back}</button>
                        <h3 id="settings-group-title" class="nui-section-title">${t('nav.profile')}</h3>
                    </div>
                </div>
                <section class="nui-section settings-group-panel" data-settings-panel="profile" hidden>
                    <div class="profile-hero profile-edit-hero nui-card" data-nui="card">
                        <div id="setting-header-preview" class="profile-banner setting-header-preview ${getUserHeaderImageUrl(getCurrentUser()) ? '' : 'is-empty'}" title="${t('settings.profile.click_to_select')}">
                            ${getUserHeaderImageUrl(getCurrentUser()) ? `<img src="${escapeHTML(getUserHeaderImageUrl(getCurrentUser()))}" alt="${t('settings.profile.header_preview')}">` : '<span>' + t('settings.profile.header_select') + '</span>'}
                        </div>
                        <div class="profile-edit-main">
                            <div class="profile-edit-toprow">
                                <img id="setting-icon-preview" class="nui-avatar" ${userAvatarAttributes(getCurrentUser())} alt="${t('settings.profile.icon_preview')}" title="${t('settings.profile.click_to_select')}">
                            </div>
                            <div class="profile-info profile-hero-copy">
                                <div class="profile-identity">
                                    <div class="profile-edit-name-row">
                                        <input type="text" id="setting-username" class="profile-edit-name" required data-server-input-limit="user_name_length" value="${escapeHTML(getCurrentUser().name)}" aria-label="${t('login.email.username')}">
                                        ${getCurrentUser().is_imposter ? `<span class="imposter-badge" title="${t('profile.imposter_title')}">${t('post.imposter_badge')}</span>` : ''}
                                    </div>
                                    <div class="user-id profile-edit-id" title="Nyaitter ID"><span class="profile-edit-id__display"></span><input type="hidden" id="setting-handle-id" value="${escapeHTML(getCurrentUser().handle_id || '')}"></div>
                                </div>
                                <div id="settings-profile-badges" class="profile-edit-badges"></div>
                                <textarea id="setting-me" class="profile-edit-bio" rows="3" data-server-input-limit="profile_bio_length" aria-label="${t('settings.profile.bio')}" placeholder="${t('settings.profile.bio')}">${escapeHTML(getCurrentUser().me || '')}</textarea>
                            </div>
                            <div class="profile-edit-actions">
                                <button type="button" id="reset-icon-btn" class="nui-button-secondary">${t('settings.profile.reset_default')}</button>
                                <button type="button" id="reset-header-btn" class="nui-button-secondary">${t('settings.profile.header_delete')}</button>
                            </div>
                        </div>
                    </div>
                    <input type="file" id="setting-icon-input" accept="image/*" class="hidden">
                    <input type="file" id="setting-header-input" accept="image/*" class="hidden">
                    <div id="settings-post-badges"></div>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="presence" hidden>
                    <fieldset class="nui-card settings-presence"><legend>${t('settings.presence')}</legend>
                        <label for="setting-presence-status">${t('settings.presence_status')}</label>
                        <select id="setting-presence-status" class="settings-select nui-input">
                            <option value="online" ${getCurrentUser().settings?.presence_status === 'online' || !getCurrentUser().settings?.presence_status ? 'selected' : ''}>${t('presence.online')}</option>
                            <option value="afk" ${getCurrentUser().settings?.presence_status === 'afk' ? 'selected' : ''}>${t('presence.afk')}</option>
                            <option value="dnd" ${getCurrentUser().settings?.presence_status === 'dnd' ? 'selected' : ''}>${t('presence.dnd')}</option>
                            <option value="private" ${getCurrentUser().settings?.presence_status === 'private' ? 'selected' : ''}>${t('presence.private')}</option>
                        </select>
                        <label for="setting-presence-text">${t('settings.presence_text')}</label>
                        <input type="text" id="setting-presence-text" class="nui-input" data-server-input-limit="presence_text_length" value="${escapeHTML(getCurrentUser().settings?.presence_text || '')}">
                    </fieldset>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="imposter" hidden>
                    <section class="nui-section settings-imposter" aria-labelledby="settings-imposter-title">
                        <h4 class="nui-section-title" id="settings-imposter-title">${t('settings.imposter.title')}</h4>
                        <p class="settings-help-text nui-help-text">${t('settings.imposter.description')}</p>
                        <div id="settings-imposter-create" class="settings-bot-create-container">
                            <label for="settings-imposter-name" style="font-weight: 600; font-size: 0.9rem;">${t('settings.imposter.new_name_label')}</label>
                            <div class="settings-bot-create-form">
                                <input type="search" id="settings-imposter-name" class="nui-input" placeholder="${t('settings.profile.display_name')}" maxlength="50" autocomplete="off">
                                <button type="button" id="settings-imposter-create-btn" class="settings-primary-button nui-button">${t('common.create')}</button>
                            </div>
                            <p id="settings-imposter-limit" class="settings-help-text nui-help-text" role="status"></p>
                        </div>
                        <div id="settings-imposter-list" class="settings-sessions-list nui-list nui-list--flush" aria-live="polite"></div>
                    </section>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="status" hidden>
                    <fieldset class="nui-card settings-rank-display"><legend>${t('settings.rank')}</legend>
                        <label><input type="checkbox" id="setting-show-ranks" ${getCurrentUser().settings?.show_ranks !== false ? 'checked' : ''}> ${t('settings.show_ranks')}</label>
                        <p class="settings-help-text nui-help-text">${t('settings.show_ranks.help')}</p>
                    </fieldset>
                        <div id="settings-display-ranks" hidden></div>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="verification" hidden>
                    <section class="nui-section settings-verification-application" aria-labelledby="settings-verification-title">
                        <h4 class="nui-section-title" id="settings-verification-title">${t('settings.verification.title')}</h4>
                        <p class="settings-help-text nui-help-text">${t('settings.verification.description')}</p>
                        <button type="button" id="open-verification-application-btn" class="settings-bot-secondary-button nui-button-secondary" ${getCurrentUser().verify ? 'disabled' : ''}>${getCurrentUser().verify ? t('settings.verification.verified') : t('settings.verification.apply_title')}</button>
                        <p id="verification-application-status" class="settings-help-text nui-help-text hidden" role="status"></p>
                    </section>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="account" hidden>
                    <div class="settings-danger-zone nui-card nui-danger-card" data-nui="card"></div>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="privacy" hidden>
                    <fieldset class="nui-card"><legend>${t('settings.profile.visibility')}</legend>
                        <label><input type="checkbox" id="setting-show-like" ${getCurrentUser().settings?.show_like ? 'checked' : ''}> ${t('settings.profile.show_like')}</label>
                        <label><input type="checkbox" id="setting-show-follow" ${getCurrentUser().settings?.show_follow ? 'checked' : ''}> ${t('settings.profile.show_follow')}</label>
                        <label><input type="checkbox" id="setting-show-follower" ${(getCurrentUser().settings?.show_follower ?? true) ? 'checked' : ''}> ${t('settings.profile.show_follower')}</label>
                        <label><input type="checkbox" id="setting-show-star" ${getCurrentUser().settings?.show_star ? 'checked' : ''}> ${t('settings.profile.show_star')}</label>
                                                <label><input type="checkbox" id="setting-lock" ${getCurrentUser().settings?.lock ? 'checked' : ''}> ${t('settings.profile.lock')}</label>
                    </fieldset>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="filters" hidden>
                    <fieldset class="nui-card settings-ng-words"><legend>${t('settings.privacy.mute_filter')}</legend>
                        <label for="setting-ng-words">${t('settings.privacy.ng_words')}</label>
                        <textarea id="setting-ng-words" class="nui-input" placeholder="${t('settings.privacy.ng_words_placeholder')}">${escapeHTML(Array.isArray(getCurrentUser().settings?.ng_words) ? getCurrentUser().settings.ng_words.join('\n') : (getCurrentUser().settings?.ng_words || ''))}</textarea>
                        <p class="settings-help-text nui-help-text">${t('settings.privacy.ng_words_hint')}</p>
                    </fieldset>
                    <section class="nui-section settings-muted-users" aria-labelledby="settings-muted-users-title">
                        <h4 class="nui-section-title" id="settings-muted-users-title">${t('settings.privacy.muted_users')}</h4>
                        <div id="settings-muted-users-list" class="settings-sessions-list nui-list nui-list--flush" aria-live="polite"></div>
                    </section>
                    <section class="nui-section settings-blocked-users" aria-labelledby="settings-blocked-users-title">
                        <h4 class="nui-section-title" id="settings-blocked-users-title">${t('settings.privacy.blocked_users')}</h4>
                        <div id="settings-blocked-users-list" class="settings-sessions-list nui-list nui-list--flush" aria-live="polite"></div>
                    </section>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="community-notes" hidden>
                    <fieldset class="nui-card settings-community-notes"><legend>${t('settings.community_notes')}</legend>
                        <label><input type="checkbox" id="setting-show-community-notes" ${getCurrentUser().settings?.show_community_notes !== false ? 'checked' : ''}> ${t('settings.show_community_notes')}</label>
                        <p class="settings-help-text nui-help-text">${t('settings.community_notes.help')}</p>
                    </fieldset>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="login" hidden>
                    ${Boolean(getCurrentUser()?.is_imposter || getCurrentUser()?.auth_provider === 'imposter' || getCurrentUser()?.settings?.imposter?.parent_id) ? '' : `
                    <fieldset class="nui-card settings-login-security"><legend>${t('settings.security.login_safety')}</legend>
                        <label><input type="checkbox" id="setting-reject-unknown-login" ${(getCurrentUser().settings?.reject_unknown_login ?? false) ? 'checked' : ''}> ${t('settings.security.reject_unknown_location')}</label>
                        <p class="settings-help-text nui-help-text">${t('settings.security.login_safety_hint')}</p>
                    </fieldset>
                    <section class="nui-section settings-auth-providers" aria-labelledby="settings-auth-providers-title">
                        <h4 class="nui-section-title" id="settings-auth-providers-title">${t('settings.providers.link_title')}</h4>
                        <p class="settings-help-text nui-help-text">${t('settings.providers.description')}</p>
                        <div id="settings-auth-providers-list" class="settings-auth-providers-list nui-list nui-list--flush" aria-live="polite"></div>
                    </section>
                    <section class="nui-section settings-device-login" aria-labelledby="settings-device-login-title">
                        <h4 class="nui-section-title" id="settings-device-login-title">${t('settings.device_login.title')}</h4>
                        <p class="settings-help-text nui-help-text">${t('settings.device_login.description')}</p>
                        <label for="setting-device-login-code">${t('settings.device_login.code')}</label>
                        <input type="text" id="setting-device-login-code" class="nui-input" maxlength="16" autocomplete="off">
                        <button type="button" id="setting-device-login-check-btn" class="settings-bot-secondary-button nui-button-secondary">${t('settings.device_login.check')}</button>
                    </section>
                    `}
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="sessions" hidden>
                    ${Boolean(getCurrentUser()?.is_imposter || getCurrentUser()?.auth_provider === 'imposter' || getCurrentUser()?.settings?.imposter?.parent_id) ? '' : `
                    <section class="nui-section settings-sessions" aria-labelledby="settings-sessions-title">
                        <h4 class="nui-section-title" id="settings-sessions-title">${t('settings.sessions.session')}</h4>
                        <p class="settings-help-text nui-help-text">${t('settings.sessions.description')}</p>
                        <div id="settings-sessions-list" class="settings-sessions-list nui-list nui-list--flush" aria-live="polite"></div>
                    </section>
                    <section class="nui-section settings-blocked-ips" aria-labelledby="settings-blocked-ips-title">
                        <h4 class="nui-section-title" id="settings-blocked-ips-title">${t('settings.sessions.blocked_ips')}</h4>
                        <p class="settings-help-text nui-help-text">${t('settings.sessions.blocked_ip_note')}</p>
                        <div id="settings-blocked-ips-list" class="settings-sessions-list nui-list nui-list--flush" aria-live="polite"></div>
                    </section>
                    `}
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="appearance" hidden>
                    <label for="setting-theme">${t('settings.theme')}</label>
                    <select id="setting-theme" class="settings-select nui-input">
                        <option value="auto">${t('settings.theme.auto')}</option>
                        <option value="light">${t('settings.theme.light')}</option>
                        <option value="dark">${t('settings.theme.dark')}</option>
                    </select>
                    <label for="setting-color-theme">${t('settings.color_theme')}</label>
                    <select id="setting-color-theme" class="settings-select nui-input">
                        <option value="nyaitter">Nyaitter</option>
                        <option value="nyax">NyaX</option>
                        <option value="custom">${t('settings.color_theme.custom')}</option>
                    </select>
                    <p class="settings-help-text nui-help-text">${t('settings.color_theme.help')}</p>
                    <section id="settings-custom-colors" class="settings-custom-colors" hidden aria-labelledby="settings-custom-colors-title">
                        <h4 class="nui-section-title" id="settings-custom-colors-title">${t('settings.custom_colors')}</h4>
                        <p class="settings-help-text nui-help-text">${t('settings.custom_colors.help')}</p>
                        <div class="settings-color-grid">
                            <label class="settings-color-field">${t('settings.color.primary')}
                                <span class="settings-color-control"><input type="color" id="setting-color-primary-picker" data-color-key="primary_color"><input type="text" id="setting-color-primary" data-color-key="primary_color" class="settings-color-code nui-input" maxlength="7"></span>
                            </label>
                            <label class="settings-color-field">${t('settings.color.primary_hover')}
                                <span class="settings-color-control"><input type="color" id="setting-color-primary-hover-picker" data-color-key="primary_hover_color"><input type="text" id="setting-color-primary-hover" data-color-key="primary_hover_color" class="settings-color-code nui-input" maxlength="7"></span>
                            </label>
                            <label class="settings-color-field">${t('settings.color.light_primary')}
                                <span class="settings-color-control"><input type="color" id="setting-color-light-primary-picker" data-color-key="light_primary_color"><input type="text" id="setting-color-light-primary" data-color-key="light_primary_color" class="settings-color-code nui-input" maxlength="7"></span>
                            </label>
                            <label class="settings-color-field">${t('settings.color.dark_light_primary')}
                                <span class="settings-color-control"><input type="color" id="setting-color-dark-light-primary-picker" data-color-key="dark_light_primary_color"><input type="text" id="setting-color-dark-light-primary" data-color-key="dark_light_primary_color" class="settings-color-code nui-input" maxlength="7"></span>
                            </label>
                            <label class="settings-color-field">${t('settings.color.light_background')}
                                <span class="settings-color-control"><input type="color" id="setting-color-light-background-picker" data-color-key="light_background_color"><input type="text" id="setting-color-light-background" data-color-key="light_background_color" class="settings-color-code nui-input" maxlength="7"></span>
                            </label>
                            <label class="settings-color-field">${t('settings.color.light_surface')}
                                <span class="settings-color-control"><input type="color" id="setting-color-light-surface-picker" data-color-key="light_surface_color"><input type="text" id="setting-color-light-surface" data-color-key="light_surface_color" class="settings-color-code nui-input" maxlength="7"></span>
                            </label>
                            <label class="settings-color-field">${t('settings.color.dark_background')}
                                <span class="settings-color-control"><input type="color" id="setting-color-dark-background-picker" data-color-key="dark_background_color"><input type="text" id="setting-color-dark-background" data-color-key="dark_background_color" class="settings-color-code nui-input" maxlength="7"></span>
                            </label>
                            <label class="settings-color-field">${t('settings.color.dark_surface')}
                                <span class="settings-color-control"><input type="color" id="setting-color-dark-surface-picker" data-color-key="dark_surface_color"><input type="text" id="setting-color-dark-surface" data-color-key="dark_surface_color" class="settings-color-code nui-input" maxlength="7"></span>
                            </label>
                        </div>
                    </section>
                    <section id="settings-advanced-themes" class="settings-advanced-themes" aria-labelledby="settings-advanced-themes-title">
                        <h4 class="nui-section-title" id="settings-advanced-themes-title">${t('settings.advanced_theme')}</h4>
                        <div class="settings-advanced-themes-actions">
                            <button type="button" id="settings-advanced-theme-reset" class="settings-bot-secondary-button nui-button-secondary">${t('settings.advanced_theme.reset')}</button>
                            <button type="button" id="settings-advanced-theme-open-editor" class="settings-primary-button nui-button">${t('settings.advanced_theme.open_editor')}</button>
                            <button type="button" id="settings-advanced-theme-import" class="settings-bot-secondary-button nui-button-secondary">${t('settings.advanced_theme.import')}</button>
                            <input type="file" id="settings-advanced-theme-import-input" accept=".nyth,application/json" class="hidden">
                        </div>
                        <div id="settings-advanced-theme-list" class="settings-sessions-list nui-list nui-list--flush" aria-live="polite"></div>
                    </section>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="fonts" hidden>
                    <label for="setting-emoji-kind">${t('settings.emoji_font')}</label>
                    <select id="setting-emoji-kind" class="settings-select nui-input">
                        <option value="twemoji">Twemoji</option>
                        <option value="emojione">Emoji One</option>
                        <option value="default">${t('settings.emoji.default')}</option>
                    </select>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="language" hidden>
                    <label for="setting-language">${t('settings.language')}</label>
                    <select id="setting-language" class="settings-select nui-input"></select>
                    <p class="settings-help-text nui-help-text">${t('settings.language_help')}</p>
                    <fieldset class="nui-card settings-auto-translate"><legend>${t('settings.translation')}</legend>
                        <label><input type="checkbox" id="setting-auto-translate" ${getCurrentUser().settings?.auto_translate !== false ? 'checked' : ''}> ${t('settings.auto_translate')}</label>
                    </fieldset>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="home" hidden>
                    <div class="home-tabs-customizer">
                        <div class="home-tabs-section nui-card" data-nui="card">
                            <h4 class="home-tabs-section-title nui-section-title">${t('settings.home_tabs.tabs')}</h4>
                            <p class="settings-help-text nui-help-text">${t('settings.home_tabs.groups_hint')}</p>
                            <div id="home-tabs-list" class="home-tabs-list nui-list" data-nui="list"></div>
                        </div>

                        <div class="home-tabs-section nui-card" data-nui="card">
                            <h4 class="home-tabs-section-title nui-section-title">${t('settings.home_tabs.groups')}</h4>
                            <p class="settings-help-text nui-help-text">${t('settings.home_tabs.groups_hint')}</p>
                            <div id="home-group-tabs-list" class="home-tabs-list nui-list" data-nui="list"></div>
                        </div>

                        <div class="home-tabs-section nui-card" data-nui="card">
                            <h4 class="home-tabs-section-title nui-section-title">${t('settings.home_tabs.lists')}</h4>
                            <p class="settings-help-text nui-help-text">${t('settings.home_tabs.lists_hint')}</p>
                            <div id="home-list-tabs-list" class="home-tabs-list nui-list" data-nui="list"></div>
                        </div>
                        <button type="button" id="reset-home-tabs-btn" class="settings-secondary-button nui-button-secondary" style="align-self: flex-start;">${t('settings.menu.reset_order')}</button>
                    </div>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="menu" hidden>
                    <div class="side-menu-outlet-tabs nui-tabs" role="tablist" aria-label="${t('settings.menu.kind_label')}" data-nui="tabs">
                        <button type="button" role="tab" id="side-menu-tab-pc" class="side-menu-outlet-tab nui-tab" data-outlet="pc" aria-selected="true" aria-controls="side-menu-pc-bar side-menu-pc-more">${t('settings.menu.pc_tablet')}</button>
                        <button type="button" role="tab" id="side-menu-tab-mobile" class="side-menu-outlet-tab nui-tab" data-outlet="mobile" aria-selected="false" tabindex="-1" aria-controls="side-menu-mobile-bar side-menu-mobile-more">${t('settings.menu.mobile_bar')}</button>
                    </div>
                    <div class="side-menu-customizer">
                        <div class="side-menu-zone nui-section" id="side-menu-pc-bar" data-outlet="pc" data-zone="bar">
                            <h4 class="side-menu-zone-title nui-section-title">${t('settings.menu.show_in_bar')}</h4>
                            <p class="settings-help-text nui-help-text">${t('settings.menu.order_hint_menu')}</p>
                            <div class="side-menu-list nui-list" data-nui="list" data-zone="bar" data-empty-text="${t('settings.menu.bar_empty')}"></div>
                        </div>
                        <div class="side-menu-zone nui-section" id="side-menu-pc-more" data-outlet="pc" data-zone="more">
                            <h4 class="side-menu-zone-title nui-section-title">${t('settings.menu.move_to_more')}</h4>
                            <p class="settings-help-text nui-help-text">${t('settings.menu.moved_hint_menu')}</p>
                            <div class="side-menu-list nui-list" data-nui="list" data-zone="more" data-empty-text="${t('settings.menu.more_empty')}"></div>
                        </div>
                        <div class="side-menu-zone nui-section" id="side-menu-mobile-bar" data-outlet="mobile" data-zone="bar" hidden>
                            <h4 class="side-menu-zone-title nui-section-title">${t('settings.menu.show_in_bar')}</h4>
                            <p class="settings-help-text nui-help-text">${t('settings.menu.order_hint_bar')}</p>
                            <div class="side-menu-list nui-list" data-nui="list" data-zone="bar" data-empty-text="${t('settings.menu.bar_empty')}"></div>
                        </div>
                        <div class="side-menu-zone nui-section" id="side-menu-mobile-more" data-outlet="mobile" data-zone="more" hidden>
                            <h4 class="side-menu-zone-title nui-section-title">${t('settings.menu.move_to_more')}</h4>
                            <p class="settings-help-text nui-help-text">${t('settings.menu.moved_hint_drawer')}</p>
                            <div class="side-menu-list nui-list" data-nui="list" data-zone="more" data-empty-text="${t('settings.menu.more_empty')}"></div>
                        </div>
                        <button type="button" id="side-menu-reset-btn" class="settings-secondary-button nui-button-secondary" style="align-self: flex-start;">${t('settings.menu.reset_order')}</button>
                    </div>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="editor" hidden>
                    <label for="setting-content-editor">${t('settings.content_editor')}</label>
                    <select id="setting-content-editor" class="settings-select nui-input">
                        <option value="textarea">${t('settings.content_editor.simple')}</option>
                        <option value="nyaitter">${t('settings.content_editor.nyaitter_full')}</option>
                    </select>
                    <p class="settings-help-text nui-help-text">${t('settings.content_editor.help_redesign')}</p>
                    <label for="setting-post-timestamp-format">${t('settings.post_timestamp')}</label>
                    <select id="setting-post-timestamp-format" class="settings-select nui-input">
                        <option value="relative">${t('settings.timestamp.elapsed')}</option>
                        <option value="relative_detailed">${t('settings.timestamp.elapsed_detailed')}</option>
                        <option value="absolute_24">${t('settings.timestamp.datetime24')}</option>
                        <option value="absolute_12">${t('settings.timestamp.datetime12')}</option>
                    </select>
                    <p class="settings-help-text nui-help-text">${t('settings.timestamp.help')}</p>
                    <label for="setting-large-post-display">${t('settings.large_post_display')}</label>
                    <select id="setting-large-post-display" class="settings-select nui-input">
                        <option value="clamp">${t('settings.large_post_display_clamp')}</option>
                        <option value="shrink">${t('settings.large_post_display_shrink')}</option>
                    </select>
                    <label for="setting-post-action-layout">${t('settings.post_action_layout')}</label>
                    <select id="setting-post-action-layout" class="settings-select nui-input">
                        <option value="standard">${t('settings.post_action_layout_standard')}</option>
                        <option value="legacy">${t('settings.post_action_layout_legacy')}</option>
                    </select>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="controls" hidden>
                    <div class="settings-quickspace">
                        <label><input type="checkbox" id="setting-quickspace"> <span data-i18n="settings.quickspace">${t('settings.quickspace')}</span></label>
                        <div class="settings-quickspace-options">
                            <label><input type="checkbox" id="setting-quickspace-detail"> <span data-i18n="settings.quickspace.detail">${t('settings.quickspace.detail')}</span></label>
                            <label><input type="checkbox" id="setting-quickspace-mmb"> <span data-i18n="settings.quickspace.mmb">${t('settings.quickspace.mmb')}</span></label>
                        </div>
                    </div>
                    <label for="setting-toast-duration-controls">${t('settings.toast_duration')}</label>
                    <div class="settings-toast-duration-row">
                        <input type="number" id="setting-toast-duration-controls" class="nui-input settings-toast-duration-input" data-setting="toast_duration" step="any">
                        <span>${t('helpers.unit_seconds')}</span>
                    </div>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="dm" hidden>
                    <fieldset class="nui-card settings-dm-privacy"><legend>${t('settings.privacy.dm')}</legend>
                        <label for="setting-dm-invitation">${t('settings.apps.scope.dm_invite')}</label>
                        <select id="setting-dm-invitation" class="settings-select nui-input">
                            <option value="always" ${(getCurrentUser().settings?.dm_invitation === 'always' || getCurrentUser().settings?.dm_invitation === 'allow') ? 'selected' : ''}>${t('settings.privacy.dm_always_allow')}</option>
                            <option value="require_approval" ${(getCurrentUser().settings?.dm_invitation === 'require_approval' || !getCurrentUser().settings?.dm_invitation || getCurrentUser().settings?.dm_invitation === 'approval') ? 'selected' : ''}>${t('settings.privacy.dm_require_approval')}</option>
                            <option value="deny" ${(getCurrentUser().settings?.dm_invitation === 'deny' || getCurrentUser().settings?.dm_invitation === 'reject') ? 'selected' : ''}>${t('settings.privacy.dm_always_reject')}</option>
                        </select>
                        <p class="settings-help-text nui-help-text">${t('settings.privacy.dm_invitation_hint')}</p>
                        <label for="setting-dm-realtime-send">${t('settings.dm.realtime_send')}</label>
                        <select id="setting-dm-realtime-send" class="settings-select nui-input" aria-describedby="setting-dm-realtime-hint">
                            <option value="content">${t('settings.dm.realtime_send_content')}</option>
                            <option value="typing">${t('settings.dm.realtime_send_typing')}</option>
                            <option value="none">${t('settings.dm.realtime_send_none')}</option>
                        </select>
                        <p id="setting-dm-realtime-hint" class="settings-help-text nui-help-text">${t('settings.dm.realtime_send_hint')}</p>
                    </fieldset>
                    <fieldset class="nui-card settings-message-privacy"><legend>${t('mcsmsg.privacy.title')}</legend>
                        <div id="settings-message-privacy" data-message-settings="privacy"></div>
                    </fieldset>
                    <fieldset class="nui-card" aria-labelledby="settings-group-title">
                        <div id="settings-message-display" data-message-settings="messages"></div>
                        <div class="mcs-msg-privacy-panel">
                            <label class="mcs-msg-toggle nui-toggle">
                                <span class="mcs-msg-toggle-text">
                                    <span class="mcs-msg-toggle-label" data-settings-search-title>${t('settings.dm.show_mobile_dock')}</span>
                                </span>
                                <input type="checkbox" class="nui-toggle-input" role="switch" id="setting-show-mobile-dm-dock" ${showMobileDmDock() ? 'checked' : ''}>
                                <span class="nui-toggle-track" aria-hidden="true"><span class="nui-toggle-thumb"></span></span>
                            </label>
                        </div>
                    </fieldset>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="dm-key" hidden>
                    <fieldset class="nui-card settings-dm-key-code"><legend>${t('settings.dm_key_code.title')}</legend>
                        <button type="button" id="setting-dm-key-code-change-btn" class="settings-bot-secondary-button nui-button-secondary">${t('settings.dm_key_code.change')}</button>
                        <button type="button" id="setting-dm-key-code-reset-btn" class="settings-bot-secondary-button nui-button-secondary">${t('settings.dm_key_code.reset')}</button>
                    </fieldset>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="notifications" hidden>
                    <section class="nui-section settings-push-notifications" aria-labelledby="push-notification-title">
                        <h4 class="nui-section-title" id="push-notification-title">${t('settings.notifications.push')}</h4>
                        <p id="push-notification-status" role="status">${t('settings.notifications.checking')}</p>
                        <button type="button" id="push-notification-action" class="settings-primary-button nui-button" disabled aria-busy="true" aria-label="${t('common.loading')}">${createLoadingIndicator(true, false).outerHTML}</button>
                        <p class="settings-help-text nui-help-text">${t('settings.notifications.description')}</p>
                    </section>
                    <label for="setting-toast-duration">${t('settings.toast_duration')}</label>
                    <div class="settings-toast-duration-row">
                        <input type="number" id="setting-toast-duration" class="nui-input settings-toast-duration-input" data-setting="toast_duration" step="any">
                        <span>${t('helpers.unit_seconds')}</span>
                    </div>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="sound" hidden>
                    <div id="settings-sound-root"></div>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="usage" hidden>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="datasaver" hidden>
                    <fieldset class="nui-card settings-data-saver"><legend>${t('settings.data_usage')}</legend>
                        <label><input type="checkbox" id="setting-data-saver" ${getCurrentUser().settings?.data_saver ? 'checked' : ''}> ${t('settings.data_saver')}</label>
                        <p class="settings-help-text nui-help-text">${t('settings.data_saver.help')}</p>
                    </fieldset>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="storage" hidden>
                    <fieldset class="nui-card"><legend>${t('settings.storage.device_messages')}</legend>
                        <div id="settings-message-storage" data-message-settings="storage"></div>
                    </fieldset>
                    <section class="nui-section settings-storage" aria-labelledby="settings-storage-title">
                        <div class="settings-storage-heading">
                            <div>
                                <h4 class="nui-section-title" id="settings-storage-title">${t('settings.storage.saved_files')}</h4>
                                <p id="settings-storage-summary" class="settings-help-text nui-help-text" role="status"></p>
                            </div>
                            <button type="button" id="settings-storage-refresh-btn" class="settings-bot-secondary-button nui-button-secondary">${t('common.update')}</button>
                        </div>
                        <div class="settings-storage-progress" aria-hidden="true"><div id="settings-storage-progress-value" class="settings-storage-progress-value"></div></div>
                        <div id="settings-storage-tabs" class="settings-storage-tabs nui-tabs" role="tablist" aria-label="${t('settings.storage.tabs_label')}" data-nui="tabs" hidden></div>
                        <section id="settings-storage-orphans" class="settings-storage-orphans" aria-labelledby="settings-storage-orphans-title" hidden>
                            <h5 class="settings-storage-orphans-title" id="settings-storage-orphans-title">${t('settings.storage.orphans.title')}</h5>
                            <p class="settings-storage-orphans-help nui-help-text">${t('settings.storage.orphans.description')}</p>
                            <div id="settings-storage-orphan-files" class="settings-sessions-list nui-list nui-list--flush" aria-live="polite"></div>
                        </section>
                        <div id="settings-storage-files" class="settings-sessions-list nui-list nui-list--flush" aria-live="polite"></div>
                    </section>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="apps" hidden>
                    <div id="settings-integrated-apps-list" class="settings-sessions-list nui-list nui-list--flush" aria-live="polite"></div>
                    <section class="nui-section settings-authorized-apps" aria-labelledby="settings-authorized-apps-title">
                        <h4 class="nui-section-title" id="settings-authorized-apps-title">${t('settings.apps.community')}</h4>
                        <p class="settings-help-text nui-help-text">${t('settings.apps.description')}</p>
                        <div id="settings-authorized-apps-list" class="settings-sessions-list nui-list nui-list--flush" aria-live="polite"></div>
                    </section>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="api" hidden>
                    <div class="settings-bot-section">
                        <h4 class="nui-section-title" id="settings-bot-title">${t('settings.api.key')}</h4>
                        <p class="settings-help-text nui-help-text">${t('settings.api.description')}</p>
                        <div class="settings-bot-create-container">
                            <label for="setting-bot-token-name" style="font-weight: 600; font-size: 0.9rem;">${t('settings.api.name_label')}</label>
                            <div class="settings-bot-create-form">
                                <input type="text" id="setting-bot-token-name" class="nui-input" placeholder="${t('settings.api.name_placeholder')}" maxlength="50" autocomplete="off">
                                <button type="button" id="setting-bot-token-create-btn" class="nui-button">${t('settings.api.create')}</button>
                            </div>
                        </div>
                        <div id="settings-bot-token-newly-created" class="settings-bot-new-key-box" hidden>
                            <div class="settings-bot-new-key-header">
                                <strong>${t('settings.api.created')}</strong>
                                <p class="settings-bot-new-key-warning">${t('settings.api.key_once')}</p>
                            </div>
                            <div class="settings-bot-new-key-display">
                                <input type="text" id="settings-bot-new-key-value" class="nui-input" readonly spellcheck="false" autocomplete="off">
                                <button type="button" id="settings-bot-copy-key-btn" class="settings-bot-copy-button nui-button">${t('common.copy')}</button>
                            </div>
                            <div style="margin-top: 0.5rem; text-align: right;">
                                <button type="button" id="settings-bot-close-new-key-btn" class="settings-bot-secondary-button nui-button-secondary">${t('common.done')}</button>
                            </div>
                        </div>
                        <div class="settings-bot-list-section">
                            <h4 style="margin-top: 1.5rem; font-size: 1rem;">${t('settings.api.existing')}</h4>
                            <div id="settings-bot-tokens-list" class="settings-sessions-list nui-list nui-list--flush" aria-live="polite"></div>
                        </div>
                    </div>
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="client" hidden>
                    ${clientVersionPanel()}
                </section>
                <section class="nui-section settings-group-panel" data-settings-panel="resources" hidden>
                    <section class="nui-section settings-credits" aria-labelledby="settings-credits-title">
                        <h4 class="nui-section-title" id="settings-credits-title">${t('settings.credits.title')}</h4>
                        <div id="settings-credits-content" class="settings-credits-content"></div>
                    </section>
                    <section class="nui-section settings-resource-links" aria-labelledby="settings-resource-links-title">
                        <h4 class="nui-section-title" id="settings-resource-links-title">${t('nav.link')}</h4>
                        <div id="settings-resource-links" class="settings-sessions-list nui-list nui-list--flush"></div>
                    </section>
                </section>
            </form>
            <div id="verification-application-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true">
                <section class="modal-content verification-application-modal-content nui-modal" data-nui="modal">
                    <button type="button" class="modal-close-btn" data-action="close-verification-application">×</button>
                    <h3 class="nui-modal-title">${t('settings.verification.apply_title')}</h3>
                    <p class="settings-help-text nui-help-text">${t('settings.verification.review_note')}</p>
                    <div class="verification-application-actions nui-actions" style="margin-top: 1rem; display: flex; gap: 0.5rem; justify-content: flex-end;">
                        <button type="button" class="login-secondary-button nui-button-secondary" data-action="close-verification-application">${t('common.cancel')}</button>
                        <button type="button" id="submit-verification-application-btn" class="settings-primary-button nui-button">${t('settings.verification.apply')}</button>
                    </div>
                </section>
            </div>
            <div id="edit-app-scopes-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true">
                <section class="modal-content nui-modal" data-nui="modal" style="max-width: 416px; width: min(384px, calc(100% - 2rem));">
                    <button type="button" class="modal-close-btn">×</button>
                    <h3 id="edit-app-scopes-title" class="nui-modal-title">${t('settings.apps.change_permissions')}</h3>
                    <p class="settings-help-text nui-help-text">${t('settings.apps.select_permissions')}</p>
                    <div id="edit-app-scopes-container" style="margin: 1.25rem 0; max-height: 272px; overflow-y: auto;"></div>
                    <div id="edit-app-scopes-new-token-box" class="settings-bot-new-key-box" hidden>
                        <div class="settings-bot-new-key-header">
                            <strong>${t('settings.api.created')}</strong>
                            <p class="settings-bot-new-key-warning">${t('settings.api.key_once')}</p>
                        </div>
                        <div class="settings-bot-new-key-display">
                            <input type="text" id="edit-app-scopes-new-token-value" class="nui-input" readonly spellcheck="false" autocomplete="off">
                            <button type="button" id="edit-app-scopes-copy-token-btn" class="settings-bot-copy-button nui-button">${t('common.copy')}</button>
                        </div>
                        <div style="margin-top: 0.5rem; text-align: right;">
                            <button type="button" id="edit-app-scopes-close-token-btn" class="settings-bot-secondary-button nui-button-secondary">${t('common.done')}</button>
                        </div>
                    </div>
                    <div class="nui-actions" style="margin-top: 1.25rem; display: flex; gap: 0.5rem; justify-content: flex-end;">
                        <button type="button" id="edit-app-scopes-cancel-btn" class="login-secondary-button nui-button-secondary">${t('common.cancel')}</button>
                        <button type="button" id="edit-app-scopes-save-btn" class="settings-primary-button nui-button">${t('common.save')}</button>
                    </div>
                </section>
            </div>
        </div>
    `;

    document.getElementById('setting-dm-realtime-send').value = normalizeDmRealtimeSend(getCurrentUser().settings?.dm_realtime_send);
    const dmInvitationSelect = document.getElementById('setting-dm-invitation');
    if (dmInvitationSelect) {
        dmInvitationSelect.value = normalizeDmInvitation(getCurrentUser().settings?.dm_invitation);
    }
    document.getElementById('setting-post-timestamp-format').value =
        normalizePostTimestampFormat(getCurrentUser().settings?.post_timestamp_format);
    document.getElementById('setting-large-post-display').value =
        normalizeLargePostDisplay(getCurrentUser().settings?.large_post_display);
    document.getElementById('setting-post-action-layout').value =
        normalizePostActionLayout(getCurrentUser().settings?.post_action_layout);
    const toastDurationInputs = [...document.querySelectorAll('.settings-toast-duration-input')];
    const savedToastDuration = normalizeToastDurationSeconds(getCurrentUser().settings?.toast_duration);
    for (const input of toastDurationInputs) input.value = savedToastDuration;
    document.getElementById('setting-emoji-kind').value =
        getCurrentUser().settings?.emoji || 'twemoji';
    document.getElementById('setting-content-editor').value =
        getCurrentUser().settings?.content_editor === 'textarea' ? 'textarea' : 'nyaitter';
    initQuickSpace();
    syncQuickSpaceSettingsForm(document);
    document.getElementById('setting-theme').value =
        getCurrentUser().settings?.theme || 'light';
    const languageSelect = document.getElementById('setting-language');
    if (languageSelect) {
        languageSelect.replaceChildren(
            ...getAvailableLanguages().map((code) => {
                const option = document.createElement('option');
                option.value = code;
                option.textContent = languageName(code);
                return option;
            }),
        );
        languageSelect.value = getLanguage();
    }

    const colorThemeSelect = document.getElementById('setting-color-theme');
    const customColorsSection = document.getElementById('settings-custom-colors');
    const savedColorTheme = normalizeColorTheme(getCurrentUser().settings?.color_theme);
    const savedCustomColors = getSafeColorPalette('custom', getCurrentUser().settings?.custom_colors);
    colorThemeSelect.value = savedColorTheme;

    document.querySelectorAll('.settings-color-code[data-color-key]').forEach((codeInput) => {
        const colorKey = codeInput.dataset.colorKey;
        const colorPicker = document.getElementById(`${codeInput.id}-picker`);
        const color = savedCustomColors[colorKey];
        codeInput.value = color;
        if (colorPicker) colorPicker.value = color;
    });

    const updateColorThemeSettingsUi = () => {
        const isCustom = colorThemeSelect.value === 'custom';
        customColorsSection.hidden = !isCustom;
        document.querySelectorAll('#settings-custom-colors input').forEach((input) => {
            input.disabled = !isCustom;
        });
        applyColorTheme({
            color_theme: colorThemeSelect.value,
            custom_colors: getCustomColorsFromInputs(document),
        });
    };

    // カラーピッカーはドラッグ中に input が連続発火するため、保存は束ねる。
    let colorPickerSaveTimer;
    document.querySelectorAll('.settings-color-code[data-color-key]').forEach((codeInput) => {
        const colorPicker = document.getElementById(`${codeInput.id}-picker`);
        colorPicker?.addEventListener('input', () => {
            codeInput.value = colorPicker.value.toLowerCase();
            if (colorThemeSelect.value === 'custom') updateColorThemeSettingsUi();
            clearTimeout(colorPickerSaveTimer);
            colorPickerSaveTimer = setTimeout(() => requestSettingsSave(document.getElementById('settings-form')), 500);
        });
        codeInput.addEventListener('input', () => {
            const color = codeInput.value.trim();
            if (HEX_COLOR_PATTERN.test(color)) {
                colorPicker.value = color.toLowerCase();
                if (colorThemeSelect.value === 'custom') updateColorThemeSettingsUi();
            }
        });
    });
    colorThemeSelect.addEventListener('change', () => {
        // カラーテーマの切替は、選んだ場所を中心に円が広がって変わる。
        circularViewTransition(centerOf(colorThemeSelect), updateColorThemeSettingsUi);
    });
    updateColorThemeSettingsUi();

    const verificationApplicationButton = document.getElementById('open-verification-application-btn');
    const verificationApplicationModal = document.getElementById('verification-application-modal');
    const verificationApplicationStatus = document.getElementById('verification-application-status');
    const verificationApplicationError = document.getElementById('verification-application-error');
    const verificationApplicationSubmit = document.getElementById('submit-verification-application-btn');

    const closeVerificationApplicationModal = () => verificationApplicationModal?.classList.add('hidden');
    const updateVerificationApplicationStatus = (application) => {
        if (!verificationApplicationButton || !verificationApplicationStatus) return;
        if (getCurrentUser().verify) {
            verificationApplicationButton.disabled = true;
            verificationApplicationButton.textContent = t('settings.verification.verified');
            verificationApplicationStatus.classList.add('hidden');
            return;
        }
        if (!application) {
            verificationApplicationButton.disabled = false;
            verificationApplicationButton.textContent = t('settings.verification.apply_title');
            verificationApplicationStatus.classList.add('hidden');
            verificationApplicationStatus.textContent = '';
            return;
        }
        verificationApplicationButton.disabled = true;
        verificationApplicationButton.textContent = t('settings.verification.checking');
        verificationApplicationStatus.textContent = application.status === 'assigned'
            ? t('settings.verification.in_review')
            : t('settings.verification.pending_assignment');
        verificationApplicationStatus.classList.remove('hidden');
    };

    const refreshVerificationApplicationStatus = async () => {
        if (getCurrentUser().verify) return updateVerificationApplicationStatus(null);
        const data = await globalThis.NyaitterClientInstance.verification.getStatus().catch(() => null);
        if (data) updateVerificationApplicationStatus(data?.application || null);
    };

    verificationApplicationButton?.addEventListener('click', () => {
        if (!verificationApplicationButton.disabled) {
            verificationApplicationError?.classList.add('hidden');
            verificationApplicationModal?.classList.remove('hidden');
        }
    });
    verificationApplicationModal?.querySelectorAll('[data-action="close-verification-application"]').forEach((button) => {
        button.addEventListener('click', closeVerificationApplicationModal);
    });
    verificationApplicationModal?.addEventListener('click', (event) => {
        if (event.target === verificationApplicationModal) closeVerificationApplicationModal();
    });
    verificationApplicationSubmit?.addEventListener('click', async () => {
        verificationApplicationSubmit.disabled = true;
        verificationApplicationError?.classList.add('hidden');
        const { data, error } = await globalThis.NyaitterClientInstance.verification.apply().then(
            (data) => ({ data, error: null }),
            (error) => ({ data: null, error }),
        );
        verificationApplicationSubmit.disabled = false;
        if (error) {
            if (verificationApplicationError) {
                verificationApplicationError.textContent = error.message || t('settings.verification.submit_failed');
                verificationApplicationError.classList.remove('hidden');
            }
            return;
        }
        closeVerificationApplicationModal();
        updateVerificationApplicationStatus(data?.application || null);
    });
    void refreshVerificationApplicationStatus();

    const sessionsList = document.getElementById('settings-sessions-list');
    const loadLoginSecuritySessions = async () => {
        if (!sessionsList) return;
        const { data, error } = await globalThis.NyaitterClientInstance.auth.getSessions().then(
            (data) => ({ data, error: null }),
            (error) => ({ data: null, error }),
        );
        sessionsList.replaceChildren();
        if (error) return;
        const sessions = Array.isArray(data?.sessions) ? data.sessions : [];
        if (sessions.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'settings-help-text nui-help-text';
            empty.textContent = t('settings.sessions.none_active');
            sessionsList.appendChild(empty);
            return;
        }
        sessions.forEach((session) => {
            const item = document.createElement('article');
            item.className = 'settings-session-item nui-list-item';
            const details = document.createElement('div');
            details.className = 'settings-session-details nui-list-copy';
            const title = document.createElement('div');
            title.className = 'settings-session-title nui-list-title';
            title.textContent = session.ip_masked || t('settings.sessions.old_session');
            if (session.current) {
                const currentBadge = document.createElement('span');
                currentBadge.className = 'settings-session-current nui-badge';
                currentBadge.textContent = t('settings.sessions.this_device');
                title.appendChild(currentBadge);
            }
            const device = document.createElement('p');
            device.className = 'settings-session-device';
            device.textContent = session.user_agent || t('settings.sessions.unknown_device');
            const dates = document.createElement('p');
            dates.className = 'settings-session-dates nui-list-meta';
            dates.textContent = t('settings.sessions.period', { start: formatSecurityTimestamp(session.created_at), expires: formatSecurityTimestamp(session.expires_at) });
            details.append(title, device, dates);

            const actions = document.createElement('div');
            actions.className = 'settings-session-actions nui-actions';
            const invalidateButton = document.createElement('button');
            invalidateButton.type = 'button';
            invalidateButton.className = 'settings-session-invalidate-button';
            invalidateButton.textContent = t('settings.general.disable');
            invalidateButton.addEventListener('click', async () => {
                if (!(await showAppConfirm(session.current ? t('settings.sessions.invalidate_current_confirm') : t('settings.sessions.invalidate_confirm')))) return;
                const { data: result, error: invalidateError } = await globalThis.NyaitterClientInstance.auth.revokeSession(session.id).then(
                    (data) => ({ data, error: null }),
                    (error) => ({ data: null, error }),
                );
                if (invalidateError) return showAppAlert(t('settings.sessions.invalidate_failed', { message: invalidateError.message }));
                if (result?.active_removed) {
                    setCurrentUser(null);
                    unsubscribeFromChanges();
                    window.location.hash = '#';
                    await checkSession();
                    return;
                }
                await loadLoginSecuritySessions();
            });
            actions.appendChild(invalidateButton);

            if (session.can_revoke_trust) {
                const revokeButton = document.createElement('button');
                revokeButton.type = 'button';
                revokeButton.className = 'settings-session-revoke-button nui-button-danger';
                revokeButton.textContent = t('settings.sessions.revoke_trust');
                revokeButton.addEventListener('click', async () => {
                    if (!(await showAppConfirm(t('settings.sessions.revoke_trust_confirm')))) return;
                    const { data: result, error: revokeError } = await globalThis.NyaitterClientInstance.auth.revokeSessionIp(session.id).then(
                        (data) => ({ data, error: null }),
                        (error) => ({ data: null, error }),
                    );
                    if (revokeError) return showAppAlert(t('settings.sessions.revoke_trust_failed', { message: revokeError.message }));
                    if (result?.active_removed) {
                        setCurrentUser(null);
                        unsubscribeFromChanges();
                        window.location.hash = '#';
                        await checkSession();
                        return;
                    }
                    await loadLoginSecuritySessions();
                });
                actions.appendChild(revokeButton);
            }

            item.append(details, actions);
            sessionsList.appendChild(item);
        });
    };

    const blockedIpsList = document.getElementById('settings-blocked-ips-list');
    const loadBlockedLoginIps = async () => {
        if (!blockedIpsList) return;
        const { data, error } = await globalThis.NyaitterClientInstance.auth.getBlockedIps().then(
            (data) => ({ data, error: null }),
            (error) => ({ data: null, error }),
        );
        blockedIpsList.replaceChildren();
        if (error) return;
        const blockedIps = Array.isArray(data?.blocked_ips) ? data.blocked_ips : [];
        if (blockedIps.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'settings-help-text nui-help-text';
            empty.textContent = t('settings.sessions.no_blocked_ips');
            blockedIpsList.appendChild(empty);
            return;
        }
        blockedIps.forEach((blocked) => {
            const isCurrentIp = Boolean(blocked.is_current_ip);
            const item = document.createElement('article');
            item.className = 'settings-session-item nui-list-item';
            const details = document.createElement('div');
            details.className = 'settings-session-details nui-list-copy';
            const title = document.createElement('div');
            title.className = 'settings-session-title nui-list-title';
            title.textContent = blocked.ip_masked || t('settings.sessions.unknown_ip');
            if (isCurrentIp) {
                const currentBadge = document.createElement('span');
                currentBadge.className = 'settings-session-current nui-badge';
                currentBadge.textContent = t('settings.sessions.same_ip');
                title.appendChild(currentBadge);
            }
            const dates = document.createElement('p');
            dates.className = 'settings-session-dates nui-list-meta';
            dates.textContent = t('settings.sessions.blocked_at', { date: formatSecurityTimestamp(blocked.created_at) });
            details.append(title, dates);

            const actions = document.createElement('div');
            actions.className = 'settings-session-actions nui-actions';
            if (blocked.ip_hash) {
                const unblockButton = document.createElement('button');
                unblockButton.type = 'button';
                unblockButton.className = 'settings-blocked-ip-unblock-button';
                unblockButton.textContent = t('settings.sessions.unblock');
                unblockButton.addEventListener('click', async () => {
                    const message = isCurrentIp
                        ? t('settings.sessions.unblock_current_ip_confirm')
                        : t('settings.sessions.unblock_ip_confirm');
                    if (!(await showAppConfirm(message))) return;
                    const { error: unblockError } = await globalThis.NyaitterClientInstance.auth.deleteBlockedIp(blocked.ip_hash).then(
                        () => ({ error: null }),
                        (error) => ({ error }),
                    );
                    if (unblockError) {
                        if (unblockError.status === 404) {
                            await showAppAlert(t('settings.sessions.unblock_stale'));
                            await loadBlockedLoginIps();
                        } else {
                            showAppAlert(t('settings.sessions.unblock_failed', { message: unblockError.message }));
                        }
                        return;
                    }
                    await loadBlockedLoginIps();
                });
                actions.appendChild(unblockButton);
            }

            item.append(details, actions);
            blockedIpsList.appendChild(item);
        });
    };

    async function loadPrivacyUsers(field) {
        const muted = field === 'mute';
        const state = muted ? 'muted' : 'blocked';
        const action = muted ? 'unmute' : 'unblock';
        const list = document.getElementById(`settings-${state}-users-list`);
        if (!list) return;
        const users = globalThis.NyaitterClientInstance.users;
        let entries;
        try {
            entries = muted ? (await users.getMutes())?.mutes : (await users.getBlocks())?.blocks;
        } catch (error) {
            list.replaceChildren();
            console.error(error);
            return;
        }
        list.replaceChildren();
        if (!Array.isArray(entries)) entries = [];
        const profiles = await Promise.all(entries.map(async (entry) => {
            if (entry && typeof entry === 'object' && entry.name) return entry;
            const userId = Number(entry?.id ?? entry?.user_id ?? entry);
            if (!Number.isInteger(userId) || userId <= 0) return null;
            const fetched = await users.get(userId).catch(() => null);
            return fetched?.user || { id: userId };
        }));
        const visibleUsers = profiles.filter(Boolean);
        const currentUser = getCurrentUser();
        if (currentUser) {
            currentUser[field] = visibleUsers.map((user) => Number(user.id ?? user.user_id));
        }
        if (visibleUsers.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'settings-help-text nui-help-text';
            empty.textContent = t(`settings.privacy.no_${state}_users`);
            list.appendChild(empty);
            return;
        }
        visibleUsers.forEach((user) => {
            const userId = Number(user.id ?? user.user_id);
            const name = user.name || t('post.user_fallback');
            const item = document.createElement('article');
            item.className = 'settings-session-item nui-list-item';
            const details = document.createElement('div');
            details.className = 'settings-session-details nui-list-copy';
            const title = document.createElement('div');
            title.className = 'settings-session-title nui-list-title';
            const icon = document.createElement('img');
            icon.className = 'nui-avatar';
            setUserAvatarSource(icon, user);
            icon.alt = '';
            icon.width = 32;
            icon.height = 32;
            const nameText = document.createElement('span');
            nameText.textContent = name;
            title.append(icon, nameText);
            details.append(title);

            const actions = document.createElement('div');
            actions.className = 'settings-session-actions nui-actions';
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `settings-${state}-user-${action}-button`;
            button.textContent = t(`settings.privacy.${action}`);
            button.addEventListener('click', async () => {
                if (!(await showAppConfirm(t(`settings.privacy.${action}_confirm`, { name })))) return;
                button.disabled = true;
                let result;
                try {
                    result = await users[action](userId);
                } catch {
                    showAppAlert(t(`settings.privacy.${action}_failed`));
                    button.disabled = false;
                    return;
                }
                const latestUser = getCurrentUser();
                if (latestUser) {
                    latestUser[field] = Array.isArray(result?.[field])
                        ? result[field]
                        : (latestUser[field] || []).filter((id) => Number(id) !== userId);
                }
                invalidateTimelinePageCache();
                await loadPrivacyUsers(field);
            });
            actions.appendChild(button);

            item.append(details, actions);
            list.appendChild(item);
        });
    }

    const authProvidersList = document.getElementById('settings-auth-providers-list');
    let providerRequest;
    settingsScreenContext?.addCleanup(() => providerRequest?.abort());
    const loadAuthProvidersSettings = async () => {
        const user = getCurrentUser();
        if (!user || !authProvidersList?.isConnected || authProvidersList.closest('[data-settings-panel]')?.hidden) return;
        providerRequest?.abort();
        providerRequest = new AbortController();
        const { signal } = providerRequest;
        const userId = user.id;
        authProvidersList.replaceChildren();

        const [serverResult, linkedResult] = await Promise.all([
            globalThis.NyaitterClientInstance.auth.getProviders({ signal }).then(
                (data) => ({ data, error: null }),
                (error) => ({ data: null, error }),
            ),
            globalThis.NyaitterClientInstance.auth.getLinkedProviders({ signal }).then(
                (data) => ({ data, error: null }),
                (error) => ({ data: null, error }),
            ),
        ]);

        if (signal.aborted || !authProvidersList.isConnected || getCurrentUser()?.id !== userId) return;
        if (serverResult.error && linkedResult.error) {
            const errorP = document.createElement('p');
            errorP.className = 'settings-help-text nui-help-text';
            errorP.textContent = t('settings.providers.load_failed');
            authProvidersList.appendChild(errorP);
            return;
        }

        const deviceLoginSection = document.querySelector('.settings-device-login');
        if (deviceLoginSection) {
            const deviceEnabled = (Array.isArray(serverResult.data?.providers) ? serverResult.data.providers : [])
                .some((provider) => String(provider.name).toLowerCase() === 'device');
            deviceLoginSection.classList.toggle('hidden', !deviceEnabled);
        }

        const serverProviders = (Array.isArray(serverResult.data?.providers) ? serverResult.data.providers : [])
            .filter((provider) => String(provider.name).toLowerCase() !== 'device');
        const linkedProviders = Array.isArray(linkedResult.data?.linked_providers) ? linkedResult.data.linked_providers : [];
        const isGitHubProvider = provider => String(provider.name).toLowerCase() === 'github';
        const canCreateAccount = link => link?.canCreateAccount;
        const creatorCount = linkedProviders.filter(canCreateAccount).length;

        if (serverProviders.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'settings-help-text nui-help-text';
            empty.textContent = t('settings.providers.none_available');
            authProvidersList.appendChild(empty);
            return;
        }

        serverProviders.forEach((provider) => {
            const isGitHub = isGitHubProvider(provider);
            const linkedInfo = linkedProviders.find(
                (p) => String(p.provider).toLowerCase() === String(provider.name).toLowerCase()
                    && (!isGitHub || p.canSignIn === true)
            );
            const isLinked = Boolean(linkedInfo);

            const item = document.createElement('article');
            item.className = 'settings-session-item settings-auth-provider-item nui-list-item';

            const details = document.createElement('div');
            details.className = 'settings-session-details nui-list-copy';

            const title = document.createElement('div');
            title.className = 'settings-session-title nui-list-title';
            title.textContent = provider.displayName || provider.name;

            const badge = document.createElement('span');
            badge.className = isLinked ? 'settings-session-current' : 'settings-provider-unlinked';
            badge.textContent = isLinked ? t('settings.providers.linked') : t('settings.providers.not_linked');
            title.appendChild(badge);

            const desc = document.createElement('p');
            if (isLinked && linkedInfo?.providerUserId) {
                desc.textContent = t('settings.providers.linked_account', { id: linkedInfo.providerUserId });
            } else if (provider.name === 'scratch') {
                desc.textContent = t('settings.providers.signin_scratch');
            } else if (provider.name === 'email') {
                desc.textContent = t('settings.providers.signin_otp');
            } else if (provider.name === 'passkey') {
                desc.textContent = t('settings.providers.signin_passkey');
            } else if (provider.name === 'google') {
                desc.textContent = t('settings.providers.signin_google');
            } else if (provider.name === 'microsoft') {
                desc.textContent = t('settings.providers.signin_microsoft');
            } else if (isGitHub) {
                desc.textContent = t('settings.providers.signin_github');
            } else if (provider.name === 'telegram') {
                desc.textContent = t('settings.providers.signin_telegram');
            } else if (provider.name === 'whatsapp') {
                desc.textContent = t('settings.providers.signin_whatsapp');
            } else if (provider.name === 'atten') {
                desc.textContent = t('settings.providers.signin_otp');
            } else {
                desc.textContent = t('settings.providers.signin_with', { name: provider.displayName || provider.name });
            }

            details.append(title);
            if (desc.textContent) details.append(desc);

            const actions = document.createElement('div');
            actions.className = 'settings-session-actions nui-actions';

            if (isLinked) {
                const unlinkBtn = document.createElement('button');
                unlinkBtn.type = 'button';
                unlinkBtn.className = 'settings-session-revoke-button nui-button-danger';
                unlinkBtn.textContent = t('settings.providers.unlink');
                if (!linkedInfo || (canCreateAccount(linkedInfo) && creatorCount <= 1)) {
                    unlinkBtn.disabled = true;
                }
                unlinkBtn.addEventListener('click', async () => {
                    if (linkedProviders.length <= 1) {
                        return showAppAlert(t('settings.providers.last_method'));
                    }
                    if (!(await showAppConfirm(t('settings.providers.unlink_confirm', { name: provider.displayName || provider.name })))) return;

                    showLoading(true);
                    const client = globalThis.NyaitterClientInstance;
                    const request = isGitHub
                        ? client.request('DELETE', '/auth/link/github', { body: { purpose: 'login', provider_user_id: linkedInfo?.providerUserId }, signal })
                        : client.auth.unlinkProvider(provider.name, linkedInfo?.providerUserId);
                    const { error: unlinkError } = await request.then(
                        () => ({ error: null }),
                        (error) => ({ error }),
                    );
                    showLoading(false);

                    if (unlinkError) {
                        return showAppAlert(t('settings.providers.unlink_failed', { message: unlinkError.message }));
                    }
                    if (signal.aborted || getCurrentUser()?.id !== userId) return;
                    providerRequest.abort();
                    if (isGitHub) void loadProfileBadges?.();
                    await showAppAlert(t('settings.providers.unlinked', { name: provider.displayName || provider.name }));
                    await loadAuthProvidersSettings();
                });
                actions.appendChild(unlinkBtn);
            } else {
                const linkBtn = document.createElement('button');
                linkBtn.type = 'button';
                linkBtn.className = 'settings-session-link-button';
                linkBtn.textContent = t('settings.providers.link');
                linkBtn.addEventListener('click', async () => {
                    const opened = await openLoginModal({
                        mode: 'link',
                        provider: isGitHub ? { ...provider, linkPurpose: 'login' } : provider.name,
                    });
                    if (!opened) showAppAlert(t('settings.providers.modal_unavailable'));
                });
                actions.appendChild(linkBtn);
            }

            item.append(details, actions);
            authProvidersList.appendChild(item);
        });
    };

    // モーダルとリダイレクトのどちらでも、現在の画面だけを一度更新する。
    window.addEventListener('nyaitter:link-success', loadAuthProvidersSettings, { signal: settingsScreenContext?.signal });

    const deviceLoginCodeInput = document.getElementById('setting-device-login-code');
    const deviceLoginCheckBtn = document.getElementById('setting-device-login-check-btn');
    deviceLoginCheckBtn?.addEventListener('click', async () => {
        const code = deviceLoginCodeInput?.value.trim();
        if (!code) {
            await showAppAlert(t('settings.device_login.code_required'));
            return;
        }
        showLoading(true);
        try {
            const request = await lookupDeviceLoginRequest(code);
            await openDeviceLoginApprovalModal(request);
        } catch (error) {
            await showAppAlert(error?.message || t('settings.device_login.not_found'));
        } finally {
            showLoading(false);
        }
    });

    const openDmKeyCodeModal = (mode, doneMessage, nextMode = null) => {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.innerHTML = '<div class="modal-content"></div>';
        document.body.appendChild(overlay);
        const close = () => overlay.remove();
        overlay.addEventListener('click', (event) => {
            if (event.target === overlay) close();
        });
        renderDmKeyCode(overlay.querySelector('.modal-content'), {
            mode,
            onDone: async () => {
                close();
                if (nextMode) {
                    openDmKeyCodeModal(nextMode, doneMessage);
                    return;
                }
                await showAppAlert(doneMessage);
            },
            onCancel: close,
        });
    };
    document.getElementById('setting-dm-key-code-change-btn')?.addEventListener('click', async () => {
        const userId = getCurrentUser().id;
        const state = await getDmKeyState(userId);
        // 導出鍵だけで開いた端末は、先にコードを入力してもらう。
        const nextState = state === 'ready' && !hasStoredDmKeyCode(userId) ? 'unlock' : state;
        const flows = {
            ready: { mode: 'change', done: 'settings.dm_key_code.changed' },
            setup: { mode: 'setup', done: 'settings.dm_key_code.changed', nextMode: 'change' },
            unlock: { mode: 'unlock', done: 'settings.dm_key_code.changed', nextMode: 'change' },
            unavailable: { mode: 'unlock', done: 'settings.dm_key_code.changed', nextMode: 'change' },
            locked: { mode: 'locked', done: 'settings.dm_key_code.reset_done' },
        };
        const flow = flows[nextState];
        if (flow) openDmKeyCodeModal(flow.mode, t(flow.done), flow.nextMode ?? null);
    });
    document.getElementById('setting-dm-key-code-reset-btn')?.addEventListener('click', async () => {
        const confirmed = await showAppConfirm(t('dm.key_code.reset_confirm'));
        if (!confirmed) return;
        openDmKeyCodeModal('reset', t('settings.dm_key_code.reset_done'));
    });

    const botTokensList = document.getElementById('settings-bot-tokens-list');
    const createBotTokenBtn = document.getElementById('setting-bot-token-create-btn');
    const botTokenNameInput = document.getElementById('setting-bot-token-name');
    const newlyCreatedBox = document.getElementById('settings-bot-token-newly-created');
    const newlyCreatedValue = document.getElementById('settings-bot-new-key-value');
    const copyBotKeyBtn = document.getElementById('settings-bot-copy-key-btn');
    const closeNewKeyBtn = document.getElementById('settings-bot-close-new-key-btn');

    const loadUserBotTokens = async () => {
        if (!botTokensList) return;
        const { data, error } = await globalThis.NyaitterClientInstance.auth.getBotTokens().then(
            (data) => ({ data, error: null }),
            (error) => ({ data: null, error }),
        );
        botTokensList.replaceChildren();
        if (error) {
            const errP = document.createElement('p');
            errP.className = 'settings-help-text nui-help-text';
            errP.textContent = t('settings.api.list_failed');
            botTokensList.appendChild(errP);
            return;
        }
        const tokens = Array.isArray(data?.tokens) ? data.tokens : [];
        if (tokens.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'settings-help-text nui-help-text';
            empty.textContent = t('settings.api.none');
            botTokensList.appendChild(empty);
            return;
        }
        tokens.forEach((token) => {
            const item = document.createElement('article');
            item.className = 'settings-session-item nui-list-item';
            const details = document.createElement('div');
            details.className = 'settings-session-details nui-list-copy';
            const title = document.createElement('div');
            title.className = 'settings-session-title nui-list-title';
            title.textContent = token.name || t('settings.general.name_unset');
            const idBadge = document.createElement('span');
            idBadge.className = 'settings-bot-token-id';
            idBadge.textContent = `ID: ${token.tokenId}`;
            title.appendChild(idBadge);
            const dates = document.createElement('p');
            dates.className = 'settings-session-dates nui-list-meta';
            const createdStr = token.createdAt ? formatSecurityTimestamp(token.createdAt) : t('settings.common.unknown_date');
            const lastUsedStr = token.lastUsedAt ? formatSecurityTimestamp(token.lastUsedAt) : t('settings.general.unused');
            dates.textContent = t('settings.api.created_lastused', { created: createdStr, lastUsed: lastUsedStr });
            details.append(title, dates);

            const actions = document.createElement('div');
            actions.className = 'settings-session-actions nui-actions';
            const revokeBtn = document.createElement('button');
            revokeBtn.type = 'button';
            revokeBtn.className = 'settings-session-revoke-button nui-button-danger';
            revokeBtn.textContent = t('settings.general.disable');
            revokeBtn.addEventListener('click', async () => {
                if (!(await showAppConfirm(t('settings.api.disable_confirm', { name: token.name || token.tokenId })))) return;
                revokeBtn.disabled = true;
                const { error: revokeError } = await globalThis.NyaitterClientInstance.auth.deleteBotToken(token.tokenId).then(
                    () => ({ error: null }),
                    (error) => ({ error }),
                );
                if (revokeError) {
                    showAppAlert(t('settings.api.disable_failed', { message: revokeError.message }));
                    revokeBtn.disabled = false;
                    return;
                }
                await loadUserBotTokens();
            });
            actions.appendChild(revokeBtn);
            item.append(details, actions);
            botTokensList.appendChild(item);
        });
    };

    if (createBotTokenBtn) {
        createBotTokenBtn.addEventListener('click', async () => {
            const name = (botTokenNameInput?.value || '').trim();
            createBotTokenBtn.disabled = true;
            createBotTokenBtn.textContent = t('settings.api.creating');
            try {
                const { data, error } = await globalThis.NyaitterClientInstance.auth.createBotToken(name || undefined).then(
                    (data) => ({ data, error: null }),
                    (error) => ({ data: null, error }),
                );
                if (error) {
                    showAppAlert(t('settings.api.create_failed', { message: error.message }));
                    return;
                }
                if (data?.token) {
                    if (botTokenNameInput) botTokenNameInput.value = '';
                    if (newlyCreatedValue) newlyCreatedValue.value = data.token;
                    if (newlyCreatedBox) {
                        newlyCreatedBox.hidden = false;
                        newlyCreatedBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }
                    if (copyBotKeyBtn) copyBotKeyBtn.textContent = t('common.copy');
                    await loadUserBotTokens();
                }
            } finally {
                createBotTokenBtn.disabled = false;
                createBotTokenBtn.textContent = t('settings.api.create');
            }
        });
    }

    if (copyBotKeyBtn) {
        copyBotKeyBtn.addEventListener('click', async () => {
            if (!newlyCreatedValue?.value) return;
            try {
                await copyTextToClipboard(newlyCreatedValue.value);
                copyBotKeyBtn.textContent = t('common.copied');
                setTimeout(() => {
                    if (copyBotKeyBtn) copyBotKeyBtn.textContent = t('common.copy');
                }, 2000);
            } catch (_) {
                newlyCreatedValue.select();
                document.execCommand('copy');
                copyBotKeyBtn.textContent = t('common.copied');
                setTimeout(() => {
                    if (copyBotKeyBtn) copyBotKeyBtn.textContent = t('common.copy');
                }, 2000);
            }
        });
    }

    if (closeNewKeyBtn) {
        closeNewKeyBtn.addEventListener('click', () => {
            if (newlyCreatedBox) newlyCreatedBox.hidden = true;
            if (newlyCreatedValue) newlyCreatedValue.value = '';
        });
    }

    // ==================== Authorized Apps (NyaitterAuth) ====================
    const authorizedAppsList = document.getElementById('settings-authorized-apps-list');
    const openEditAppScopesModal = async (app, onUpdated) => {
        const modal = document.getElementById('edit-app-scopes-modal');
        if (!modal) return;
        const appTitle = document.getElementById('edit-app-scopes-title');
        const scopesContainer = document.getElementById('edit-app-scopes-container');
        const saveBtn = document.getElementById('edit-app-scopes-save-btn');
        const cancelBtn = document.getElementById('edit-app-scopes-cancel-btn');
        const closeBtn = modal.querySelector('.modal-close-btn');
        const newTokenBox = document.getElementById('edit-app-scopes-new-token-box');
        const newTokenValue = document.getElementById('edit-app-scopes-new-token-value');
        const copyTokenBtn = document.getElementById('edit-app-scopes-copy-token-btn');
        const closeTokenBtn = document.getElementById('edit-app-scopes-close-token-btn');
        if (newTokenBox) newTokenBox.hidden = true;
        if (newTokenValue) newTokenValue.value = '';
        if (copyTokenBtn) copyTokenBtn.textContent = t('common.copy');

        if (appTitle) appTitle.textContent = t('settings.apps.permissions_title', { name: app.app_name || t('settings.apps.app') });

        const availableScopes = [
            { id: 'profile:read', label: t('settings.apps.scope.basic_info_read'), desc: t('settings.apps.scope.basic_info'), required: true },
            { id: 'posts:read', label: t('settings.apps.scope.timeline_read_short'), desc: t('settings.apps.scope.timeline_read') },
            { id: 'posts:write', label: t('settings.apps.scope.post_write_short'), desc: t('settings.apps.scope.post_write') },
            { id: 'dm:read', label: t('settings.apps.scope.dm_read_long'), desc: t('settings.apps.scope.dm_read') },
            { id: 'dm:write', label: t('settings.apps.scope.dm_send_long'), desc: t('settings.apps.scope.dm_send') },
            { id: 'notifications:read', label: t('settings.apps.scope.notifications_read'), desc: t('settings.notifications.check_title') },
            { id: 'storage:access', label: t('settings.apps.scope.storage'), desc: t('settings.apps.scope.files') },
            { id: 'imposters:manage', label: t('settings.apps.scope.imposters_manage'), desc: t('settings.apps.scope.imposters_manage_desc') },
            { id: 'continuous_access', label: t('settings.apps.scope.background_short'), desc: t('settings.apps.scope.background') },
        ];

        const currentScopesSet = new Set(Array.isArray(app.scopes) ? app.scopes : []);

        if (scopesContainer) {
            scopesContainer.innerHTML = availableScopes.map((s) => `
                <label class="nyauth-scope-item nui-field" style="display: flex; gap: 0.75rem; margin: 0.75rem 0; cursor: pointer;">
                    <input type="checkbox" name="edit_nyauth_scope" value="${s.id}" ${currentScopesSet.has(s.id) || s.required ? 'checked' : ''} ${s.required ? 'disabled data-required="true"' : ''}>
                    <div>
                        <strong style="font-size: 0.95rem;">${escapeHTML(s.label)}</strong> ${s.required ? '<span class="nyauth-badge-required nui-badge nui-badge-danger">' + t('common.required') + '</span>' : ''}
                        <p class="nui-help-text" style="margin: 0.2rem 0 0; font-size: 0.82rem; color: var(--secondary-text-color);">${escapeHTML(s.desc)}</p>
                    </div>
                </label>
            `).join('');
        }

        const closeModal = () => {
            modal.classList.add('hidden');
            if (newTokenBox) newTokenBox.hidden = true;
            if (newTokenValue) newTokenValue.value = '';
        };

        const handleSave = async () => {
            saveBtn.disabled = true;
            saveBtn.textContent = t('common.saving');
            const selectedScopes = [];
            modal.querySelectorAll('input[name="edit_nyauth_scope"]').forEach((cb) => {
                if (cb.checked || cb.dataset.required === 'true') {
                    selectedScopes.push(cb.value);
                }
            });

            try {
                const { data, error } = await globalThis.NyaitterClientInstance.nyaitterAuth.updateAuthorizedApp(app.id, selectedScopes).then(
                    (data) => ({ data, error: null }),
                    (error) => ({ data: null, error }),
                );
                if (error) {
                    showAppAlert(t('settings.apps.permissions_update_failed', { message: error.message }));
                    return;
                }
                const accessToken = typeof data?.app?.access_token === 'string' ? data.app.access_token : '';
                if (accessToken) {
                    if (newTokenValue) newTokenValue.value = accessToken;
                    if (newTokenBox) {
                        newTokenBox.hidden = false;
                        newTokenBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }
                } else {
                    closeModal();
                }
                if (typeof onUpdated === 'function') await onUpdated();
            } finally {
                saveBtn.disabled = false;
                saveBtn.textContent = t('common.save');
            }
        };

        if (closeBtn) closeBtn.onclick = closeModal;
        if (cancelBtn) cancelBtn.onclick = closeModal;
        if (saveBtn) saveBtn.onclick = handleSave;
        if (copyTokenBtn) {
            copyTokenBtn.onclick = async () => {
                if (!newTokenValue?.value) return;
                try {
                    await copyTextToClipboard(newTokenValue.value);
                    copyTokenBtn.textContent = t('common.copied');
                    setTimeout(() => {
                        if (copyTokenBtn) copyTokenBtn.textContent = t('common.copy');
                    }, 2000);
                } catch (_) {
                    newTokenValue.select();
                    document.execCommand('copy');
                    copyTokenBtn.textContent = t('common.copied');
                    setTimeout(() => {
                        if (copyTokenBtn) copyTokenBtn.textContent = t('common.copy');
                    }, 2000);
                }
            };
        }
        if (closeTokenBtn) closeTokenBtn.onclick = closeModal;
        modal.classList.remove('hidden');
    };

    const githubAppsList = document.getElementById('settings-integrated-apps-list');
    let githubAppsRequest;
    settingsScreenContext?.addCleanup(() => githubAppsRequest?.abort());
    const loadGithubApplication = async () => {
        const user = getCurrentUser();
        if (!user || user.is_imposter || user.auth_provider === 'imposter' || !githubAppsList || githubAppsList.closest('[data-settings-panel]')?.hidden) return;
        githubAppsRequest?.abort();
        githubAppsRequest = new AbortController();
        const { signal } = githubAppsRequest;
        const active = () => !signal.aborted && githubAppsList.isConnected && getCurrentUser()?.id === user.id;
        try {
            const status = await requestContributorStatus(signal);
            if (!active()) return;
            githubAppsList.replaceChildren();
            if (!status.enabled) return;
            bindGithubApplication(githubAppsList, status, {
                signal,
                openLoginModal,
                showAppConfirm,
                showAppAlert,
                reload: loadGithubApplication,
                reloadBadges: () => { void loadProfileBadges?.(); },
            });
        } catch (error) {
            if (!active() || [401, 403, 404].includes(error?.status)) return;
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'nui-button-secondary';
            retry.textContent = t('common.retry');
            retry.addEventListener('click', loadGithubApplication, { once: true });
            githubAppsList.replaceChildren(retry);
        }
    };
    window.addEventListener('nyaitter:link-success', loadGithubApplication, { signal: settingsScreenContext?.signal });

    const loadAuthorizedApps = async () => {
        if (!authorizedAppsList) return;
        const { data, error } = await globalThis.NyaitterClientInstance.nyaitterAuth.getAuthorizedApps().then(
            (data) => ({ data, error: null }),
            (error) => ({ data: null, error }),
        );
        authorizedAppsList.replaceChildren();
        if (error) {
            const errP = document.createElement('p');
            errP.className = 'settings-help-text nui-help-text';
            errP.textContent = t('settings.apps.load_failed', { message: error.message });
            authorizedAppsList.appendChild(errP);
            return;
        }
        const apps = Array.isArray(data?.apps) ? data.apps : [];
        if (apps.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'settings-help-text nui-help-text';
            empty.textContent = t('settings.apps.none_linked');
            authorizedAppsList.appendChild(empty);
            return;
        }
        apps.forEach((app) => {
            const item = document.createElement('article');
            item.className = 'settings-session-item nyauth-app-item nui-list-item';
            item.style.cssText = 'display: flex; gap: 1rem; align-items: center; padding: 0.85rem;';

            const iconDiv = document.createElement('div');
            iconDiv.className = 'nyauth-settings-app-icon';
            if (app.app_icon_url) {
                const img = document.createElement('img');
                img.src = getSafeHttpUrl(app.app_icon_url);
                img.alt = app.app_name;
                img.style.cssText = 'width: 35.2px; height: 35.2px; border-radius: 8px; object-fit: cover;';
                iconDiv.appendChild(img);
            } else {
                iconDiv.innerHTML = `<div style="width: 35.2px; height: 35.2px; border-radius: 8px; background: color-mix(in srgb, var(--primary-color) 15%, transparent); display: flex; align-items: center; justify-content: center; font-size: 1.4rem;">📱</div>`;
            }

            const details = document.createElement('div');
            details.className = 'settings-session-details nui-list-copy';
            details.style.flex = '1';

            const title = document.createElement('div');
            title.className = 'settings-session-title nui-list-title';
            title.textContent = app.app_name || t('settings.general.name_unset');

            const idBadge = document.createElement('span');
            idBadge.className = 'settings-bot-token-id';
            idBadge.textContent = `ID: ${app.application_id || `grant:${app.id}`}`;
            title.appendChild(idBadge);

            if (app.has_continuous_access) {
                const contBadge = document.createElement('span');
                contBadge.className = 'nyauth-badge-continuous';
                contBadge.style.cssText = 'margin-left: 0.5rem; font-size: 0.75rem; padding: 0.15rem 0.4rem; border-radius: 4px; background: color-mix(in srgb, var(--primary-color) 20%, transparent); color: var(--primary-color); font-weight: 600;';
                contBadge.textContent = t('settings.apps.scope.background_short');
                title.appendChild(contBadge);
            }

            const scopesDiv = document.createElement('div');
            scopesDiv.className = 'nyauth-scopes-badges';
            scopesDiv.style.cssText = 'margin: 0.4rem 0; display: flex; flex-wrap: wrap; gap: 0.35rem;';
            const scopeLabels = {
                'profile:read': t('settings.profile.basic_info'),
                'posts:read': t('settings.apps.scope.post_read_short'),
                'posts:write': t('settings.apps.scope.post_create_short'),
                'dm:read': t('settings.apps.scope.dm_read_short'),
                'dm:write': t('settings.apps.scope.dm_send_short'),
                'notifications:read': t('settings.apps.scope.notifications_read_short'),
                'storage:access': t('settings.group.storage.title'),
                'imposters:manage': t('settings.apps.scope.imposters_manage_short'),
                'continuous_access': t('settings.apps.scope.background_short'),
            };
            const scopesList = Array.isArray(app.scopes) ? app.scopes : [];
            scopesList.forEach((sc) => {
                const badge = document.createElement('span');
                badge.style.cssText = 'font-size: 0.75rem; padding: 0.1rem 0.4rem; border-radius: 4px; background: color-mix(in srgb, var(--secondary-text-color) 15%, transparent); color: var(--text-color);';
                badge.textContent = scopeLabels[sc] || sc;
                scopesDiv.appendChild(badge);
            });

            const dates = document.createElement('p');
            dates.className = 'settings-session-dates nui-list-meta';
            const createdStr = app.created_at ? formatSecurityTimestamp(app.created_at) : t('settings.common.unknown_date');
            const lastUsedStr = app.last_used_at ? formatSecurityTimestamp(app.last_used_at) : t('settings.general.unused');
            dates.textContent = t('settings.apps.linked_lastused', { created: createdStr, lastUsed: lastUsedStr });

            details.append(title, scopesDiv, dates);

            const actions = document.createElement('div');
            actions.className = 'settings-session-actions nui-actions';
            actions.style.cssText = 'display: flex; gap: 0.5rem; align-items: center;';

            // Edit scopes button
            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'settings-bot-secondary-button';
            editBtn.textContent = t('settings.apps.change_permissions');
            editBtn.addEventListener('click', async () => {
                await openEditAppScopesModal(app, loadAuthorizedApps);
            });

            // Revoke button
            const revokeBtn = document.createElement('button');
            revokeBtn.type = 'button';
            revokeBtn.className = 'settings-session-revoke-button nui-button-danger';
            revokeBtn.textContent = t('settings.providers.unlink');
            revokeBtn.addEventListener('click', async () => {
                if (!(await showAppConfirm(t('settings.apps.unlink_confirm', { name: app.app_name })))) return;
                revokeBtn.disabled = true;
                const { error: revokeError } = await globalThis.NyaitterClientInstance.nyaitterAuth.revokeAuthorizedApp(app.id).then(
                    () => ({ error: null }),
                    (error) => ({ error }),
                );
                if (revokeError) {
                    showAppAlert(t('settings.apps.unlink_failed', { message: revokeError.message }));
                    revokeBtn.disabled = false;
                    return;
                }
                await loadAuthorizedApps();
            });

            actions.append(editBtn, revokeBtn);
            item.append(iconDiv, details, actions);
            authorizedAppsList.appendChild(item);
        });
    };

    const imposterList = document.getElementById('settings-imposter-list');
    const imposterLimit = document.getElementById('settings-imposter-limit');
    const imposterCreateContainer = document.getElementById('settings-imposter-create');
    const imposterNameInput = document.getElementById('settings-imposter-name');
    const imposterCreateButton = document.getElementById('settings-imposter-create-btn');
    const formatImposterId = (value) => formatNyaitterId({ nyaitter_id: value });
    const imposterRoleLabel = (role) => ({
        owner: t('settings.imposter.owner'),
        manager: t('settings.imposter.role_admin'),
        editor: t('settings.imposter.role_editor'),
    }[role] || t('settings.imposter.role_editor'));

    const loadImposters = async () => {
        if (!imposterList || !imposterLimit) return;
        imposterList.replaceChildren();
        showLoadingStatus(imposterLimit, true, t('settings.imposter.loading'));
        const { data, error } = await globalThis.NyaitterClientInstance.imposters.list().then(
            (data) => ({ data, error: null }),
            (error) => ({ data: null, error }),
        );
        if (error) {
            imposterLimit.textContent = t('settings.imposter.load_failed');
            const message = document.createElement('p');
            message.className = 'settings-help-text nui-help-text';
            message.textContent = error.message || t('settings.imposter.unavailable');
            imposterList.appendChild(message);
            return;
        }

        const imposters = Array.isArray(data?.imposters) ? data.imposters : [];
        const ownedCount = imposters.filter((imposter) => imposter?.imposter?.role === 'owner').length;
        const limit = Math.max(0, Number(data?.limit) || 0);
        const isCurrentImposter = Boolean(getCurrentUser()?.is_imposter);
        if (imposterCreateContainer) imposterCreateContainer.hidden = isCurrentImposter;
        imposterLimit.textContent = isCurrentImposter
            ? t('settings.imposter.cannot_create')
            : t('settings.imposter.created_count', { count: ownedCount, limit });

        if (imposters.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'settings-help-text nui-help-text';
            empty.textContent = t('settings.imposter.none_available');
            imposterList.appendChild(empty);
            return;
        }

        imposters.forEach((imposter) => {
            const metadata = imposter?.imposter || {};
            const canManage = metadata.role === 'owner' || metadata.role === 'manager';
            const item = document.createElement('article');
            item.className = 'settings-session-item nui-list-item';
            const details = document.createElement('div');
            details.className = 'settings-session-details nui-list-copy';
            const title = document.createElement('div');
            title.className = 'settings-session-title nui-list-title';
            title.textContent = imposter.name || `NyaitterID ${formatImposterId(imposter.id)}`;
            const idBadge = document.createElement('span');
            idBadge.className = 'settings-bot-token-id';
            idBadge.textContent = `NyaitterID: ${formatImposterId(imposter.nyaitter_id || imposter.id)}`;
            const roleBadge = document.createElement('span');
            roleBadge.className = 'settings-session-current nui-badge';
            roleBadge.textContent = imposterRoleLabel(metadata.role);
            title.append(' ', idBadge, ' ', roleBadge);
            details.appendChild(title);

            const memberSection = document.createElement('div');
            memberSection.className = 'settings-sessions-list';
            const members = Array.isArray(metadata.members) ? metadata.members : [];
            const memberHeading = document.createElement('p');
            memberHeading.className = 'settings-help-text nui-help-text';
            memberHeading.textContent = members.length > 0 ? t('settings.imposter.cooperators') : t('settings.imposter.no_cooperators');
            memberSection.appendChild(memberHeading);

            members.forEach((member) => {
                const memberRow = document.createElement('div');
                memberRow.className = 'settings-session-item nui-list-item';
                const memberDetails = document.createElement('div');
                memberDetails.className = 'settings-session-details nui-list-copy';
                memberDetails.textContent = `NyaitterID: ${formatImposterId(member.user_id)}`;
                memberRow.appendChild(memberDetails);
                if (canManage) {
                    const actions = document.createElement('div');
                    actions.className = 'settings-session-actions nui-actions';
                    const roleSelect = document.createElement('select');
                    roleSelect.dataset.imposterControl = 'true';
                    ['manager', 'editor'].forEach((role) => {
                        const option = document.createElement('option');
                        option.value = role;
                        option.textContent = imposterRoleLabel(role);
                        option.selected = member.role === role;
                        roleSelect.appendChild(option);
                    });
                    roleSelect.addEventListener('change', async () => {
                        roleSelect.disabled = true;
                        const { error: updateError } = await globalThis.NyaitterClientInstance.imposters.updateMemberRole(imposter.id, member.user_id, { role: roleSelect.value }).then(
                            () => ({ error: null }),
                            (error) => ({ error }),
                        );
                        if (updateError) showAppAlert(t('settings.imposter.permissions_failed', { message: updateError.message }));
                        await loadImposters();
                    });
                    const removeButton = document.createElement('button');
                    removeButton.type = 'button';
                    removeButton.className = 'settings-session-revoke-button nui-button-danger';
                    removeButton.textContent = t('settings.imposter.remove');
                    removeButton.addEventListener('click', async () => {
                        if (!(await showAppConfirm(t('settings.imposter.remove_cooperator_confirm', { id: formatImposterId(member.user_id) })))) return;
                        removeButton.disabled = true;
                        const { error: removeError } = await globalThis.NyaitterClientInstance.imposters.removeMember(imposter.id, member.user_id).then(
                            () => ({ error: null }),
                            (error) => ({ error }),
                        );
                        if (removeError) showAppAlert(t('settings.imposter.remove_cooperator_failed', { message: removeError.message }));
                        await loadImposters();
                    });
                    actions.append(roleSelect, removeButton);
                    memberRow.appendChild(actions);
                } else {
                    const roleText = document.createElement('span');
                    roleText.className = 'settings-help-text nui-help-text';
                    roleText.textContent = imposterRoleLabel(member.role);
                    memberRow.appendChild(roleText);
                }
                memberSection.appendChild(memberRow);
            });

            if (canManage) {
                const inviteRow = document.createElement('div');
                inviteRow.className = 'settings-bot-create-form';
                const memberIdInput = document.createElement('input');
                memberIdInput.type = 'number';
                memberIdInput.min = '1';
                memberIdInput.placeholder = t('settings.imposter.cooperator_id');
                memberIdInput.dataset.imposterControl = 'true';
                const memberRoleSelect = document.createElement('select');
                memberRoleSelect.dataset.imposterControl = 'true';
                ['editor', 'manager'].forEach((role) => {
                    const option = document.createElement('option');
                    option.value = role;
                    option.textContent = imposterRoleLabel(role);
                    memberRoleSelect.appendChild(option);
                });
                const inviteButton = document.createElement('button');
                inviteButton.type = 'button';
                inviteButton.textContent = t('settings.imposter.invite');
                inviteButton.addEventListener('click', async () => {
                    const userId = Number(memberIdInput.value);
                    if (!Number.isInteger(userId) || userId <= 0) {
                        showAppAlert(t('settings.imposter.cooperator_prompt'));
                        return;
                    }
                    inviteButton.disabled = true;
                    const { error: inviteError } = await globalThis.NyaitterClientInstance.imposters.addMember(imposter.id, { userId, role: memberRoleSelect.value }).then(
                        () => ({ error: null }),
                        (error) => ({ error }),
                    );
                    if (inviteError) showAppAlert(t('settings.imposter.invite_failed', { message: inviteError.message }));
                    await loadImposters();
                });
                inviteRow.append(memberIdInput, memberRoleSelect, inviteButton);
                memberSection.appendChild(inviteRow);
            }
            details.appendChild(memberSection);

            const actions = document.createElement('div');
            actions.className = 'settings-session-actions nui-actions';
            if (metadata.role === 'owner') {
                const deleteButton = document.createElement('button');
                deleteButton.type = 'button';
                deleteButton.className = 'settings-danger-button';
                deleteButton.textContent = t('settings.imposter.delete');
                deleteButton.addEventListener('click', async () => {
                    if (!(await showAppConfirm(t('settings.imposter.delete_confirm', { name: imposter.name || formatImposterId(imposter.id) })))) return;
                    deleteButton.disabled = true;
                    const { error: deleteError } = await globalThis.NyaitterClientInstance.imposters.delete(imposter.id).then(
                        () => ({ error: null }),
                        (error) => ({ error }),
                    );
                    if (deleteError) showAppAlert(t('settings.imposter.delete_failed', { message: deleteError.message }));
                    else await refreshAccountList();
                    await loadImposters();
                });
                actions.appendChild(deleteButton);
            }
            item.append(details, actions);
            imposterList.appendChild(item);
        });
    };

    imposterCreateButton?.addEventListener('click', async () => {
        const name = (imposterNameInput?.value || '').trim();
        if (!name) {
            showAppAlert(t('settings.imposter.name_prompt'));
            return;
        }
        imposterCreateButton.disabled = true;
        const { error } = await globalThis.NyaitterClientInstance.imposters.create({ name }).then(
            () => ({ error: null }),
            (error) => ({ error }),
        );
        if (error) showAppAlert(t('settings.imposter.create_failed', { message: error.message }));
        else {
            if (imposterNameInput) imposterNameInput.value = '';
            await refreshAccountList();
        }
        imposterCreateButton.disabled = false;
        await loadImposters();
    });

    const formatStorageSize = (value) => {
        const bytes = Math.max(0, Number(value) || 0);
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
        return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    };

    const STORAGE_PAGE_SIZE = 100;
    const STORAGE_IMAGE_EXTENSIONS = new Set(['PNG', 'JPG', 'JPEG', 'GIF', 'WEBP', 'AVIF', 'BMP']);
    const storageState = {
        app: 'all',
        apps: [],
        files: [],
        offset: 0,
        hasMore: false,
        loading: false,
        requestId: 0,
        usedBytes: 0,
        limitBytes: 1,
        percent: 0,
    };

    const storageUsageHref = (usage) => {
        const id = usage && usage.id != null ? String(usage.id) : '';
        if (!id) return null;
        switch (usage.type) {
            case 'post':
                return /^\d+$/.test(id) ? `#post/${id}` : null;
            case 'dm':
                return `#dm/${encodeURIComponent(id)}`;
            case 'profile':
                return /^\d+$/.test(id) ? `#profile/${id}` : null;
            case 'group':
                return `#group/${encodeURIComponent(id)}`;
            case 'hub_emoji':
                return `#hub/emojis/${encodeURIComponent(id)}`;
            default:
                return null;
        }
    };

    const storageUsageLabel = (type) => {
        const key = `settings.storage.usage.${type}`;
        const label = t(key);
        return label === key ? String(type || '') : label;
    };

    const storageFileExtension = (name) => {
        const match = /\.([A-Za-z0-9]{1,8})$/.exec(String(name || ''));
        return match ? match[1].toUpperCase() : '';
    };

    const createStorageThumb = (file) => {
        const thumb = document.createElement('span');
        thumb.className = 'settings-storage-thumb';
        thumb.setAttribute('aria-hidden', 'true');
        const extension = storageFileExtension(file.name);
        const showFallback = () => {
            thumb.replaceChildren();
            thumb.classList.add('settings-storage-thumb--file');
            thumb.textContent = extension || '?';
        };
        const previewUrl = globalThis.NyaitterClientInstance?.uploads?.getPreviewUrl?.(file.id);
        if (STORAGE_IMAGE_EXTENSIONS.has(extension) && previewUrl) {
            const image = document.createElement('img');
            image.loading = 'lazy';
            image.decoding = 'async';
            image.alt = '';
            image.src = previewUrl;
            image.addEventListener('error', showFallback, { once: true });
            thumb.appendChild(image);
        } else {
            showFallback();
        }
        return thumb;
    };

    const createStorageDeleteButton = (file) => {
        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'settings-session-revoke-button nui-button-danger';
        deleteButton.textContent = t('post.delete');
        deleteButton.addEventListener('click', async (event) => {
            event.stopPropagation();
            if (!file.id || !(await showAppConfirm(t('settings.storage.delete_file_confirm', { name: file.name || file.id })))) return;
            deleteButton.disabled = true;
            const { error: deleteError } = await globalThis.NyaitterClientInstance.uploads.delete({ fileIds: [file.id] }).then(
                () => ({ error: null }),
                (error) => ({ error }),
            );
            if (deleteError) {
                showAppAlert(t('settings.storage.delete_file_failed', { message: deleteError.message }));
                deleteButton.disabled = false;
                return;
            }
            await loadUserStorage();
        });
        return deleteButton;
    };

    const createStorageUsage = (file, { compact = false } = {}) => {
        const usages = Array.isArray(file.usages) ? file.usages.filter((usage) => usage && typeof usage === 'object') : [];
        if (usages.length === 0) {
            if (compact || file.usage_count == null) return null;
            const note = document.createElement('span');
            note.className = 'settings-storage-usage-note';
            note.textContent = t(file.usage_count === 0 ? 'settings.storage.unused' : 'settings.storage.in_use');
            return note;
        }
        const wrapper = document.createElement('div');
        wrapper.className = 'settings-storage-usages';
        usages.forEach((usage) => {
            const href = storageUsageHref(usage);
            const element = document.createElement(href ? 'a' : 'span');
            element.className = href ? 'settings-storage-usage-chip' : 'settings-storage-usage-chip is-static';
            if (href) element.href = href;
            element.textContent = storageUsageLabel(usage.type);
            if (usage.name) element.title = String(usage.name);
            wrapper.appendChild(element);
        });
        return wrapper;
    };

    const createStorageFileRow = (file, { inOrphanSection = false } = {}) => {
        const item = document.createElement('article');
        item.className = 'settings-session-item settings-storage-file nui-list-item';

        const body = document.createElement('div');
        body.className = 'settings-storage-file-body';

        const usages = Array.isArray(file.usages) ? file.usages : [];
        const primaryUsage = usages.find((usage) => storageUsageHref(usage));
        const primaryHref = primaryUsage ? storageUsageHref(primaryUsage) : null;
        const main = document.createElement(primaryHref ? 'a' : 'div');
        main.className = primaryHref ? 'settings-storage-file-main settings-storage-file-link' : 'settings-storage-file-main';
        if (primaryHref) main.href = primaryHref;

        const details = document.createElement('div');
        details.className = 'settings-session-details nui-list-copy settings-storage-file-details';
        const title = document.createElement('div');
        title.className = 'settings-session-title nui-list-title';
        title.textContent = file.name || file.id || t('settings.storage.unnamed_file');
        const meta = document.createElement('p');
        meta.className = 'settings-storage-file-meta nui-list-meta';
        const updatedAt = file.updatedAt ? formatSecurityTimestamp(file.updatedAt) : t('settings.common.unknown_date');
        meta.textContent = t('settings.storage.file_meta', { size: formatStorageSize(file.size), updated: updatedAt });
        details.append(title, meta);
        main.append(createStorageThumb(file), details);
        body.appendChild(main);

        const usageElement = createStorageUsage(file, { compact: inOrphanSection });
        if (usageElement) body.appendChild(usageElement);

        const actions = document.createElement('div');
        actions.className = 'settings-session-actions nui-actions';
        actions.appendChild(createStorageDeleteButton(file));
        item.append(body, actions);
        return item;
    };

    const storageTabDefinitions = () => {
        const tabs = [{ id: 'all', name: t('settings.storage.tab.all'), kind: 'all' }];
        const apps = Array.isArray(storageState.apps) && storageState.apps.length > 0
            ? storageState.apps
            : [{ id: 'nyaitter', name: t('settings.storage.tab.nyaitter'), kind: 'nyaitter' }];
        apps.forEach((app) => {
            if (!app || typeof app.id !== 'string') return;
            tabs.push(app);
        });
        return tabs;
    };

    const renderStorageTabs = () => {
        const tabsContainer = document.getElementById('settings-storage-tabs');
        if (!tabsContainer) return;
        const tabs = storageTabDefinitions();
        if (!tabs.some((tab) => tab.id === storageState.app)) storageState.app = 'all';
        tabsContainer.replaceChildren();
        tabs.forEach((tab) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'tab-button nui-tab settings-storage-tab';
            button.setAttribute('role', 'tab');
            const active = tab.id === storageState.app;
            button.classList.toggle('active', active);
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-selected', active ? 'true' : 'false');
            if (tab.id === 'all') button.textContent = t('settings.storage.tab.all');
            else if (tab.id === 'nyaitter') button.textContent = t('settings.storage.tab.nyaitter');
            else button.textContent = tab.name || tab.id;
            button.addEventListener('click', () => {
                if (storageState.app === tab.id) return;
                storageState.app = tab.id;
                void loadUserStorage();
            });
            tabsContainer.appendChild(button);
        });
        tabsContainer.hidden = false;
    };

    const renderStorageState = () => {
        renderStorageTabs();
        const summary = document.getElementById('settings-storage-summary');
        const progress = document.getElementById('settings-storage-progress-value');
        const fileList = document.getElementById('settings-storage-files');
        const orphanSection = document.getElementById('settings-storage-orphans');
        const orphanList = document.getElementById('settings-storage-orphan-files');
        if (!summary || !progress || !fileList) return;

        summary.textContent = `${formatStorageSize(storageState.usedBytes)} / ${formatStorageSize(storageState.limitBytes)}`;
        progress.style.width = `${storageState.percent}%`;
        fileList.replaceChildren();
        if (orphanList) orphanList.replaceChildren();
        if (orphanSection) orphanSection.hidden = true;

        const files = Array.isArray(storageState.files) ? storageState.files : [];
        if (files.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'settings-help-text nui-help-text';
            empty.textContent = t(storageState.app === 'all' ? 'settings.storage.no_saved_files' : 'settings.storage.empty_app_files');
            fileList.appendChild(empty);
            return;
        }

        const nyaitterTab = storageState.app === 'nyaitter';
        const orphanFiles = nyaitterTab ? files.filter((file) => file && file.usage_count === 0) : [];
        const usedFiles = nyaitterTab ? files.filter((file) => !file || file.usage_count !== 0) : files;

        if (orphanSection && orphanList && orphanFiles.length > 0) {
            orphanFiles.forEach((file) => orphanList.appendChild(createStorageFileRow(file, { inOrphanSection: true })));
            orphanSection.hidden = false;
        }
        usedFiles.forEach((file) => fileList.appendChild(createStorageFileRow(file)));

        if (storageState.hasMore) {
            const moreWrap = document.createElement('div');
            moreWrap.className = 'settings-storage-more';
            const moreButton = document.createElement('button');
            moreButton.type = 'button';
            moreButton.className = 'settings-session-revoke-button nui-button-secondary';
            moreButton.textContent = t('stage.more_button');
            moreButton.addEventListener('click', () => {
                void loadMoreStorage();
            });
            moreWrap.appendChild(moreButton);
            fileList.appendChild(moreWrap);
        }
    };

    const fetchStoragePage = async (offset, app) => {
        const instance = globalThis.NyaitterClientInstance;
        const query = { limit: STORAGE_PAGE_SIZE, offset };
        if (app && app !== 'all') query.app = app;
        if (typeof instance?.request === 'function') {
            return instance.request('GET', '/uploads/storage', { query });
        }
        return instance.uploads.getStorage({ limit: STORAGE_PAGE_SIZE, offset });
    };

    const applyStoragePayload = (payload) => {
        const data = payload?.data || payload || {};
        storageState.usedBytes = Math.max(0, Number(data.used_bytes) || 0);
        storageState.limitBytes = Math.max(1, Number(data.limit_bytes) || 1);
        storageState.percent = Math.min(100, Math.max(0, Number(data.used_percent) || (storageState.usedBytes / storageState.limitBytes) * 100));
        if (Array.isArray(data.apps)) storageState.apps = data.apps;
        return data;
    };

    const loadUserStorage = async () => {
        const summary = document.getElementById('settings-storage-summary');
        const progress = document.getElementById('settings-storage-progress-value');
        const fileList = document.getElementById('settings-storage-files');
        const orphanSection = document.getElementById('settings-storage-orphans');
        const orphanList = document.getElementById('settings-storage-orphan-files');
        if (!summary || !progress || !fileList) return;

        const requestId = ++storageState.requestId;
        storageState.loading = true;
        showLoadingStatus(summary, true, t('settings.storage.loading'));
        fileList.replaceChildren();
        if (orphanSection) orphanSection.hidden = true;
        if (orphanList) orphanList.replaceChildren();

        const { data, error } = await fetchStoragePage(0, storageState.app).then(
            (data) => ({ data, error: null }),
            (error) => ({ data: null, error }),
        );
        if (requestId !== storageState.requestId) return;
        storageState.loading = false;
        if (error) {
            summary.textContent = t('settings.storage.load_failed');
            progress.style.width = '0%';
            return;
        }

        const payload = applyStoragePayload(data);
        const files = Array.isArray(payload.files) ? payload.files : [];
        storageState.files = files;
        storageState.offset = files.length;
        const totalFiles = Number(payload.total_files);
        storageState.hasMore = Number.isFinite(totalFiles) ? storageState.offset < totalFiles : files.length >= STORAGE_PAGE_SIZE;
        renderStorageState();
    };

    const loadMoreStorage = async () => {
        if (storageState.loading || !storageState.hasMore) return;
        const requestId = storageState.requestId;
        const app = storageState.app;
        storageState.loading = true;
        try {
            const moreData = await fetchStoragePage(storageState.offset, app);
            if (requestId !== storageState.requestId) return;
            const morePayload = applyStoragePayload(moreData);
            const moreFiles = Array.isArray(morePayload.files) ? morePayload.files : [];
            if (moreFiles.length > 0) {
                storageState.files = storageState.files.concat(moreFiles);
                storageState.offset += moreFiles.length;
                const totalFiles = Number(morePayload.total_files);
                storageState.hasMore = Number.isFinite(totalFiles) ? storageState.offset < totalFiles : moreFiles.length >= STORAGE_PAGE_SIZE;
            } else {
                storageState.hasMore = false;
            }
            renderStorageState();
        } catch (moreError) {
            if (requestId === storageState.requestId) showAppAlert(moreError.message || t('settings.storage.load_failed'));
        } finally {
            if (requestId === storageState.requestId) storageState.loading = false;
        }
    };

    document.getElementById('settings-storage-refresh-btn')?.addEventListener('click', () => {
        void loadUserStorage();
    });

    const renderCredits = () => {
        const creditsContent = document.getElementById('settings-credits-content');
        if (!creditsContent) return;
        creditsContent.innerHTML = renderNyarkDown(t('settings.credits.content'), getAllUsersCache(), { allowMarkdown: true });
    };

    const renderResourceLinks = () => {
        const resourceLinksList = document.getElementById('settings-resource-links');
        if (!resourceLinksList) return;

        resourceLinksList.replaceChildren();
        const resourceLinks = globalThis.NyaitterClientConfig?.resourceLinks;
        const resources = Array.isArray(resourceLinks) ? resourceLinks : [];
        if (resources.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'settings-help-text nui-help-text';
            empty.textContent = t('settings.resources.none');
            resourceLinksList.appendChild(empty);
            return;
        }

        resources.forEach((resource) => {
            if (
                !resource ||
                typeof resource.name !== 'string' ||
                typeof resource.url !== 'string'
            ) {
                return;
            }
            const item = document.createElement('article');
            item.className = 'settings-session-item nui-list-item';
            if (isSafeWebUrl(resource.url)) {
                const link = document.createElement('a');
                link.className = 'settings-session-title nui-list-title';
                link.textContent = resource.name;
                link.href = resource.url;
                if (/^https:\/\//i.test(resource.url)) {
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                }
                item.appendChild(link);
            } else {
                const label = document.createElement('span');
                label.className = 'settings-session-title nui-list-title';
                label.textContent = resource.name;
                item.appendChild(label);
            }
            resourceLinksList.appendChild(item);
        });
    };

    let homeTabItems = null;

    function buildHomeTabItems() {
        const activeKeys = getSavedHomeTabs();
        const activeSet = new Set(activeKeys);
        const items = activeKeys
            .map((key) => ALL_HOME_TABS.find((tab) => tab.key === key))
            .filter(Boolean)
            .map((def) => ({ key: def.key, hidden: false }));
        ALL_HOME_TABS.forEach((def) => {
            if (!activeSet.has(def.key)) items.push({ key: def.key, hidden: true });
        });
        return items;
    }

    function createHomeTabItemElement(item) {
        const def = ALL_HOME_TABS.find((tab) => tab.key === item.key);
        const element = document.createElement('div');
        element.className = 'home-tab-item nui-list-item';
        if (item.hidden) element.classList.add('is-hidden');
        element.draggable = true;
        element.dataset.tabKey = item.key;

        element.innerHTML = `
            <div class="home-tab-item-main">
                <span class="home-tab-handle" title="${t('settings.menu.drag')}">⠿</span>
                <div class="home-tab-info">
                    <span class="home-tab-name nui-list-title">${escapeHTML(def.name)}</span>
                    <span class="home-tab-description nui-list-meta">${escapeHTML(def.description)}</span>
                    ${item.hidden ? `<span class="home-tab-description nui-list-meta">${t('settings.home_tabs.hidden_state')}</span>` : ''}
                </div>
            </div>
            <div class="home-tab-actions nui-actions">
                <button type="button" class="home-tab-action-btn nui-button-secondary" data-action="move-up" title="${t('settings.menu.up')}">↑</button>
                <button type="button" class="home-tab-action-btn nui-button-secondary" data-action="move-down" title="${t('settings.menu.down')}">↓</button>
                <button type="button" class="home-tab-action-btn nui-button-secondary" data-action="toggle-visibility">${item.hidden ? t('settings.home_tabs.show_button') : t('settings.home_tabs.hide_button')}</button>
            </div>
        `;

        return element;
    }

    function renderHomeTabsCustomizer() {
        const list = document.getElementById('home-tabs-list');
        if (!list || !homeTabItems) return;
        list.innerHTML = '';
        homeTabItems.forEach((item) => list.appendChild(createHomeTabItemElement(item)));
    }

    function persistHomeTabItems() {
        if (!homeTabItems) return;
        saveHomeTabs(homeTabItems.filter((item) => !item.hidden).map((item) => item.key));
    }

    function getDragAfterElement(container, y, selector = '.home-tab-item') {
        const draggableElements = [...container.querySelectorAll(`${selector}:not(.dragging)`)];
        return draggableElements.reduce((closest, child) => {
            const box = child.getBoundingClientRect();
            const offset = y - box.top - box.height / 2;
            if (offset < 0 && offset > closest.offset) {
                return { offset, element: child };
            } else {
                return closest;
            }
        }, { offset: Number.NEGATIVE_INFINITY }).element;
    }

    function setupHomeTabTouchReorder(list, selector, commitOrder) {
        let gesture = null;
        let holdTimer;

        function finishTouch(commit = false) {
            if (!gesture) return;
            clearTimeout(holdTimer);
            const { item, next, active } = gesture;
            gesture = null;
            item.draggable = true;
            if (!active) return;
            item.classList.remove('dragging', 'is-touch-dragging');
            item.style.removeProperty('translate');
            list.classList.remove('drag-over');
            if (item.parentElement !== list || item.nextElementSibling === next) return;
            if (commit) {
                commitOrder();
            } else {
                list.insertBefore(item, next?.parentElement === list ? next : null);
            }
        }

        list.addEventListener('touchstart', (event) => {
            finishTouch();
            const item = event.target.closest(selector);
            if (!item || event.target.closest('button') || event.touches.length !== 1) return;
            const { identifier, clientX, clientY } = event.touches[0];
            gesture = { item, identifier, clientX, clientY, lastY: clientY, active: false };
            item.draggable = false;
            holdTimer = setTimeout(() => {
                if (item.parentElement !== list || !list.isConnected) {
                    finishTouch();
                    return;
                }
                gesture.active = true;
                gesture.next = item.nextElementSibling;
                gesture.top = item.offsetTop;
                item.classList.add('dragging', 'is-touch-dragging');
                list.classList.add('drag-over');
            }, 400);
        }, { passive: true });

        list.addEventListener('contextmenu', (event) => {
            if (gesture) event.preventDefault();
        });

        list.addEventListener('touchmove', (event) => {
            if (!gesture) return;
            const { item, identifier, clientX, clientY, active } = gesture;
            const touch = Array.from(event.changedTouches).find((point) => point.identifier === identifier);
            if (!touch) return;
            const y = touch.clientY;
            if (!active) {
                if (Math.hypot(touch.clientX - clientX, y - clientY) > 5) finishTouch();
                return;
            }
            if (!event.cancelable || item.parentElement !== list) {
                finishTouch();
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            const movingDown = y > gesture.lastY;
            if (y !== gesture.lastY) {
                while (true) {
                    const neighbor = movingDown ? item.nextElementSibling : item.previousElementSibling;
                    if (!neighbor) break;
                    const box = neighbor.getBoundingClientRect();
                    const midpoint = box.top + box.height / 2;
                    if (movingDown ? y < midpoint : y > midpoint) break;
                    list.insertBefore(item, movingDown ? neighbor.nextElementSibling : neighbor);
                }
            }
            gesture.lastY = y;
            item.style.translate = `0 ${y - clientY + gesture.top - item.offsetTop}px`;
        }, { passive: false });

        list.addEventListener('touchend', (event) => {
            if (!gesture || !Array.from(event.changedTouches).some((point) => point.identifier === gesture.identifier)) return;
            if (gesture.active) {
                event.preventDefault();
                event.stopPropagation();
            }
            finishTouch(true);
        }, { passive: false });

        list.addEventListener('touchcancel', () => finishTouch());
    }

    function bindTabReordering(list, { selector, id, key, actionKey, getItems, save }) {
        if (list.dataset.dndInitialized) return;
        list.dataset.dndInitialized = 'true';

        let draggedItem = null;

        list.addEventListener('dragstart', (e) => {
            const item = e.target.closest(selector);
            if (!item) return;
            draggedItem = item;
            item.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', item.dataset[id]);
        });

        list.addEventListener('dragend', () => {
            if (draggedItem) {
                draggedItem.classList.remove('dragging');
                draggedItem = null;
            }
            list.classList.remove('drag-over');
        });

        list.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            list.classList.add('drag-over');
            if (!draggedItem) return;
            const afterElement = getDragAfterElement(list, e.clientY, selector);
            list.insertBefore(draggedItem, afterElement ?? null);
        });

        list.addEventListener('dragleave', (e) => {
            if (!list.contains(e.relatedTarget)) {
                list.classList.remove('drag-over');
            }
        });

        function commitOrder() {
            const items = getItems();
            if (!items) return;
            const order = Array.from(list.querySelectorAll(selector))
                .map((el) => el.dataset[id])
                .filter(Boolean);
            items.sort((a, b) => order.indexOf(a[key]) - order.indexOf(b[key]));
            save();
        }

        list.addEventListener('drop', (e) => {
            e.preventDefault();
            e.stopPropagation();
            list.classList.remove('drag-over');
            if (draggedItem) {
                draggedItem.classList.remove('dragging');
                draggedItem = null;
            }
            commitOrder();
        });

        setupHomeTabTouchReorder(list, selector, commitOrder);

        list.addEventListener('click', (e) => {
            const actionBtn = e.target.closest('[data-action], [data-group-action], [data-list-action]');
            const items = getItems();
            if (!actionBtn || !items) return;
            const itemEl = actionBtn.closest(selector);
            if (!itemEl) return;
            const index = items.findIndex((item) => item[key] === itemEl.dataset[id]);
            if (index < 0) return;
            const action = actionBtn.dataset[actionKey];
            if (action === 'move-up' && index > 0) {
                [items[index - 1], items[index]] = [items[index], items[index - 1]];
            } else if (action === 'move-down' && index < items.length - 1) {
                [items[index + 1], items[index]] = [items[index], items[index + 1]];
            } else if (action === 'toggle-visibility') {
                items[index].hidden = !items[index].hidden;
            } else {
                return;
            }
            save();
        });
    }

    function setupHomeTabsCustomizer() {
        const list = document.getElementById('home-tabs-list');
        if (!list) return;
        homeTabItems = buildHomeTabItems();
        renderHomeTabsCustomizer();
        setupHomeGroupTabsCustomizer();
        setupHomeListTabsCustomizer();

        bindTabReordering(list, {
            selector: '.home-tab-item', id: 'tabKey', key: 'key', actionKey: 'action',
            getItems: () => homeTabItems,
            save() {
                persistHomeTabItems();
                renderHomeTabsCustomizer();
            },
        });

        const resetBtn = document.getElementById('reset-home-tabs-btn');
        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                saveHomeTabs([...DEFAULT_HOME_TABS]);
                homeTabItems = buildHomeTabItems();
                renderHomeTabsCustomizer();
            });
        }
    }

    let homeGroupTabItems = null;

    function createHomeGroupTabItemElement(item) {
        const element = document.createElement('div');
        element.className = 'home-group-tab-item nui-list-item';
        if (item.hidden) element.classList.add('is-hidden');
        element.draggable = true;
        element.dataset.groupId = item.id;

        element.innerHTML = `
            <div class="home-tab-item-main">
                <span class="home-tab-handle" title="${t('settings.menu.drag')}">⠿</span>
                <div class="home-tab-info">
                    <span class="home-tab-name nui-list-title">${escapeHTML(item.name)}</span>
                    ${item.hidden ? `<span class="home-tab-description nui-list-meta">${t('settings.home_tabs.hidden_state')}</span>` : ''}
                </div>
            </div>
            <div class="home-tab-actions nui-actions">
                <button type="button" class="home-tab-action-btn nui-button-secondary" data-group-action="move-up" title="${t('settings.menu.up')}">↑</button>
                <button type="button" class="home-tab-action-btn nui-button-secondary" data-group-action="move-down" title="${t('settings.menu.down')}">↓</button>
                <button type="button" class="home-tab-action-btn nui-button-secondary" data-group-action="toggle-visibility">${item.hidden ? t('settings.home_tabs.show_button') : t('settings.home_tabs.hide_button')}</button>
            </div>
        `;

        return element;
    }

    function renderHomeGroupTabsCustomizer() {
        const list = document.getElementById('home-group-tabs-list');
        if (!list) return;
        list.innerHTML = '';
        if (!homeGroupTabItems) return;
        if (homeGroupTabItems.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'home-group-tabs-empty nui-help-text';
            empty.textContent = t('settings.home_tabs.groups_empty');
            list.appendChild(empty);
            return;
        }
        homeGroupTabItems.forEach((item) => list.appendChild(createHomeGroupTabItemElement(item)));
    }

    function persistHomeGroupTabItems() {
        if (!homeGroupTabItems) return;
        saveHomeGroupTabs({
            order: homeGroupTabItems.map((item) => item.id),
            hidden: homeGroupTabItems.filter((item) => item.hidden).map((item) => item.id),
        });
    }

    async function loadHomeGroupTabsCustomizer() {
        if (!getCurrentUser()) return;
        let groups = [];
        try {
            const data = await getJoinedGroups();
            groups = Array.isArray(data?.groups) ? data.groups : [];
        } catch (_) {}
        if (!document.getElementById('home-group-tabs-list')) return;
        const prefs = getSavedHomeGroupTabs();
        const hidden = new Set(prefs.hidden);
        homeGroupTabItems = sortHomeGroupsByOrder(groups, prefs.order).map((group) => ({
            id: String(group.id),
            name: group.name || t('timeline.untitled_group'),
            hidden: hidden.has(String(group.id)),
        }));
        renderHomeGroupTabsCustomizer();
    }

    function setupHomeGroupTabsCustomizer() {
        const list = document.getElementById('home-group-tabs-list');
        if (!list) return;
        void loadHomeGroupTabsCustomizer();

        bindTabReordering(list, {
            selector: '.home-group-tab-item', id: 'groupId', key: 'id', actionKey: 'groupAction',
            getItems: () => homeGroupTabItems,
            save() {
                persistHomeGroupTabItems();
                renderHomeGroupTabsCustomizer();
            },
        });
    }

    let homeListTabItems = null;

    function createHomeListTabItemElement(item) {
        const element = document.createElement('div');
        element.className = 'home-list-tab-item nui-list-item';
        if (item.hidden) element.classList.add('is-hidden');
        element.draggable = true;
        element.dataset.listId = item.id;

        element.innerHTML = `
            <div class="home-tab-item-main">
                <span class="home-tab-handle" title="${t('settings.menu.drag')}">⠿</span>
                <div class="home-tab-info">
                    <span class="home-tab-name nui-list-title">${escapeHTML(item.name)}</span>
                    ${item.hidden ? `<span class="home-tab-description nui-list-meta">${t('settings.home_tabs.hidden_state')}</span>` : ''}
                </div>
            </div>
            <div class="home-tab-actions nui-actions">
                <button type="button" class="home-tab-action-btn nui-button-secondary" data-list-action="move-up" title="${t('settings.menu.up')}">↑</button>
                <button type="button" class="home-tab-action-btn nui-button-secondary" data-list-action="move-down" title="${t('settings.menu.down')}">↓</button>
                <button type="button" class="home-tab-action-btn nui-button-secondary" data-list-action="toggle-visibility">${item.hidden ? t('settings.home_tabs.show_button') : t('settings.home_tabs.hide_button')}</button>
            </div>
        `;

        return element;
    }

    function renderHomeListTabsCustomizer() {
        const list = document.getElementById('home-list-tabs-list');
        if (!list) return;
        list.innerHTML = '';
        if (!homeListTabItems) return;
        if (homeListTabItems.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'home-list-tabs-empty nui-help-text';
            empty.textContent = t('settings.home_tabs.lists_empty');
            list.appendChild(empty);
            return;
        }
        homeListTabItems.forEach((item) => list.appendChild(createHomeListTabItemElement(item)));
    }

    function persistHomeListTabItems() {
        if (!homeListTabItems) return;
        saveHomeListTabs({
            order: homeListTabItems.map((item) => item.id),
            visible: homeListTabItems.filter((item) => !item.hidden).map((item) => item.id),
        });
    }

    async function loadHomeListTabsCustomizer() {
        if (!getCurrentUser()) return;
        let lists = [];
        try {
            lists = await getHomeLists();
        } catch (_) {}
        if (!document.getElementById('home-list-tabs-list')) return;
        const prefs = getSavedHomeListTabs();
        const visible = new Set(prefs.visible);
        homeListTabItems = sortHomeTabItemsByOrder(lists, prefs.order).map((list) => ({
            id: String(list.id),
            name: list.name || t('nav.lists'),
            hidden: !visible.has(String(list.id)),
        }));
        renderHomeListTabsCustomizer();
    }

    function setupHomeListTabsCustomizer() {
        const list = document.getElementById('home-list-tabs-list');
        if (!list) return;
        void loadHomeListTabsCustomizer();

        bindTabReordering(list, {
            selector: '.home-list-tab-item', id: 'listId', key: 'id', actionKey: 'listAction',
            getItems: () => homeListTabItems,
            save() {
                persistHomeListTabItems();
                renderHomeListTabsCustomizer();
            },
        });
    }

    const SIDE_MENU_ZONES = ['bar', 'more'];
    let sideMenuOutlet = 'pc';

    function getSideMenuItemDef(key) {
        return ALL_SIDEBAR_ITEMS.find((item) => item.key === key);
    }

    function getSideMenuList(container, outlet, zone) {
        return container.querySelector(
            `.side-menu-zone[data-outlet="${outlet}"] .side-menu-list[data-zone="${zone}"]`,
        );
    }

    function readSideMenuZones(container, outlet) {
        const readZone = (zone) => {
            const list = getSideMenuList(container, outlet, zone);
            if (!list) return [];
            return [...list.querySelectorAll(':scope > .side-menu-item')]
                .map((item) => item.dataset.itemKey)
                .filter(Boolean);
        };
        return { bar: readZone('bar'), more: readZone('more') };
    }

    function createSideMenuItemElement(itemDef, zone = 'bar') {
        const item = document.createElement('div');
        item.className = 'side-menu-item nui-list-item';
        item.draggable = true;
        item.dataset.itemKey = itemDef.key;
        item.dataset.zone = zone;

        const zoneAction = zone === 'more'
            ? `<button type="button" class="side-menu-action-btn side-menu-to-bar-btn nui-button-secondary" data-action="to-bar" title="${t('settings.menu.to_bar_title')}">${t('settings.menu.to_bar')}</button>`
            : `<button type="button" class="side-menu-action-btn side-menu-to-more-btn nui-button-secondary" data-action="to-more" title="${t('settings.menu.to_more_title')}">${t('settings.menu.to_more')}</button>`;

        // バー側の下限は設けないので、全項目を「その他」に移せる
        item.innerHTML = `
            <div class="side-menu-item-main">
                <span class="side-menu-handle" title="${t('settings.menu.drag')}">⠿</span>
                <span class="side-menu-name nui-list-title">${escapeHTML(itemDef.labelKey ? t(itemDef.labelKey) : itemDef.name)}</span>
            </div>
            <div class="side-menu-actions nui-actions">
                <button type="button" class="side-menu-action-btn nui-button-secondary" data-action="move-up" title="${t('settings.menu.up')}">↑</button>
                <button type="button" class="side-menu-action-btn nui-button-secondary" data-action="move-down" title="${t('settings.menu.down')}">↓</button>
                ${zoneAction}
            </div>
        `;

        return item;
    }

    function renderSideMenuCustomizer(container) {
        const zones = getSavedSideMenu()[sideMenuOutlet];

        SIDE_MENU_ZONES.forEach((zone) => {
            const list = getSideMenuList(container, sideMenuOutlet, zone);
            if (!list) return;
            list.innerHTML = '';
            zones[zone].forEach((key) => {
                if (!isSidebarItemAvailable(key)) return;
                list.appendChild(createSideMenuItemElement(getSideMenuItemDef(key), zone));
            });
        });
    }

    function setupSideMenuCustomizer() {
        // The badge picker shares these list styles. Bind only this settings
        // panel's own menu editor, never the first matching global element.
        const panel = document.querySelector('#settings-screen [data-settings-panel="menu"]');
        const container = panel?.querySelector(':scope > .side-menu-customizer');
        if (!container) return;
        renderSideMenuCustomizer(container);

        if (container.dataset.dndInitialized) return;
        container.dataset.dndInitialized = 'true';

        let draggedItem = null;

        const clearDragOver = () => {
            container.querySelectorAll('.side-menu-list').forEach((list) => list.classList.remove('drag-over'));
        };
        const commit = (zones) => {
            saveSideMenu(sideMenuOutlet, zones);
            renderSideMenuCustomizer(container);
        };

        container.addEventListener('dragstart', (e) => {
            const item = e.target.closest('.side-menu-item');
            if (!item) return;
            draggedItem = item;
            item.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', item.dataset.itemKey);
        });

        container.addEventListener('dragend', () => {
            if (draggedItem) {
                draggedItem.classList.remove('dragging');
                draggedItem = null;
            }
            clearDragOver();
            // ドロップを放棄するとDOMだけ並びが変わる。保存済みモデルから描き直す
            renderSideMenuCustomizer(container);
        });

        container.addEventListener('dragover', (e) => {
            e.preventDefault();
            const list = e.target.closest('.side-menu-list');
            if (!list) return;
            e.dataTransfer.dropEffect = 'move';
            clearDragOver();
            list.classList.add('drag-over');

            const afterElement = getDragAfterElement(list, e.clientY, '.side-menu-item');
            if (draggedItem) {
                if (afterElement == null) {
                    list.appendChild(draggedItem);
                } else {
                    list.insertBefore(draggedItem, afterElement ?? null);
                }
            }
        });

        container.addEventListener('dragleave', (e) => {
            const list = e.target.closest('.side-menu-list');
            if (list && !list.contains(e.relatedTarget)) {
                list.classList.remove('drag-over');
            }
        });

        container.addEventListener('drop', (e) => {
            e.preventDefault();
            clearDragOver();
            // ドラッグ中にDOMが移動済みなので、現在の並びを読み取って保存する。
            commit(readSideMenuZones(container, sideMenuOutlet));
        });

        container.addEventListener('click', (e) => {
            const actionBtn = e.target.closest('[data-action]');
            if (!actionBtn || actionBtn.disabled) return;
            const item = actionBtn.closest('.side-menu-item');
            if (!item) return;
            const itemKey = item.dataset.itemKey;
            if (!itemKey) return;
            const action = actionBtn.dataset.action;

            const zones = readSideMenuZones(container, sideMenuOutlet);
            const fromZone = item.closest('.side-menu-list')?.dataset.zone === 'more' ? 'more' : 'bar';
            const keys = zones[fromZone];
            const index = keys.indexOf(itemKey);
            if (index < 0) return;

            if (action === 'move-up' || action === 'move-down') {
                const target = action === 'move-up' ? index - 1 : index + 1;
                if (target < 0 || target >= keys.length) return;
                keys[target] = keys.splice(index, 1, keys[target])[0];
            } else if (action === 'to-more' || action === 'to-bar') {
                const toZone = action === 'to-bar' ? 'bar' : 'more';
                keys.splice(index, 1);
                zones[toZone].push(itemKey);
            } else {
                return;
            }

            commit(zones);
        });

        const tabButtons = [...panel.querySelectorAll('.side-menu-outlet-tab')];
        const zoneElements = [...container.querySelectorAll(':scope > .side-menu-zone[data-outlet]')];
        const activateOutlet = (outlet) => {
            sideMenuOutlet = outlet === 'mobile' ? 'mobile' : 'pc';
            tabButtons.forEach((tab) => {
                const active = tab.dataset.outlet === sideMenuOutlet;
                tab.setAttribute('aria-selected', active ? 'true' : 'false');
                tab.tabIndex = active ? 0 : -1;
            });
            zoneElements.forEach((zone) => {
                zone.hidden = zone.dataset.outlet !== sideMenuOutlet;
            });
            renderSideMenuCustomizer(container);
        };
        tabButtons.forEach((tab) => {
            tab.addEventListener('click', () => activateOutlet(tab.dataset.outlet));
        });

        const resetBtn = container.querySelector('#side-menu-reset-btn');
        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                commit(DEFAULT_SIDEBAR[sideMenuOutlet]);
            });
        }
    }

    let soundPickerCleanup = null;
    const messageSettings = new Map();
    settingsScreenContext?.addCleanup(() => {
        soundPickerCleanup?.();
        soundPickerCleanup = null;
    });
    const selectSettingsGroup = (group, requestedBadge = null) => {
        const resolved = group;
        const isCategory = Boolean(SETTINGS_CATEGORY_DETAILS[resolved]);
        const activeGroup = (SETTINGS_GROUP_DETAILS[resolved] || isCategory) ? resolved : 'overview';
        const desktopMasterDetail = activeGroup === 'overview'
            && window.matchMedia('(min-width: 609px)').matches;
        const viewGroup = desktopMasterDetail ? 'profile' : activeGroup;
        const menuGroup = viewGroup === 'status-factors' ? 'status' : viewGroup;
        const details = SETTINGS_GROUP_DETAILS[viewGroup] || SETTINGS_CATEGORY_DETAILS[viewGroup];
        const settingsRootEl = document.getElementById('settings-screen');
        if (settingsRootEl) settingsRootEl.dataset.settingsGroup = activeGroup;
        const title = document.getElementById('settings-group-title');
        if (title) title.textContent = details.title;
        const backButton = document.getElementById('settings-back-btn');
        if (backButton) backButton.hidden = activeGroup === 'overview';
        syncSettingsMenu(document, menuGroup);

        document.querySelectorAll('.settings-group-button').forEach((button) => {
            const active = button.dataset.settingsGroup === menuGroup;
            button.classList.toggle('active', active);
            if (active) button.setAttribute('aria-current', 'page');
            else button.removeAttribute('aria-current');
        });
        document.querySelectorAll('.settings-group-panel').forEach((panel) => {
            panel.hidden = panel.dataset.settingsPanel !== viewGroup;
        });
        const searchResults = settingsRootEl?.querySelector('#settings-search-results');
        if (searchResults) searchResults.hidden = true;
        signupInvites.select(viewGroup);
        if (viewGroup === 'profile') void loadProfileBadges?.(requestedBadge);
        if (viewGroup === 'home') setupHomeTabsCustomizer();
        if (viewGroup === 'menu') setupSideMenuCustomizer();
        if (viewGroup === 'sessions') {
            void loadLoginSecuritySessions();
            void loadBlockedLoginIps();
        }
        if (viewGroup === 'login') void loadAuthProvidersSettings();
        else providerRequest?.abort();
        if (viewGroup === 'filters') {
            void loadPrivacyUsers('mute');
            void loadPrivacyUsers('block');
        }
        if (viewGroup === 'notifications') void loadPushSettingsState();
        const soundHost = document.getElementById('settings-sound-root');
        if (viewGroup === 'sound' && soundHost && !soundPickerCleanup) {
            soundPickerCleanup = mountSoundSettings(soundHost);
        } else if (viewGroup !== 'sound' && soundPickerCleanup) {
            soundPickerCleanup();
            soundPickerCleanup = null;
            soundHost?.replaceChildren();
        }
        for (const host of settingsRootEl.querySelectorAll('.settings-group-panel:not([hidden]) [data-message-settings]')) {
            messageSettings.get(host.dataset.messageSettings)?.refresh();
        }
        if (viewGroup === 'storage') void loadUserStorage();
        if (viewGroup === 'apps') {
            void loadGithubApplication();
            void loadAuthorizedApps();
        }
        if (viewGroup === 'api') void loadUserBotTokens();
        if (viewGroup === 'imposter') void loadImposters();
        if (viewGroup === 'resources') {
            renderCredits();
            renderResourceLinks();
        }
        if (viewGroup === 'client') void loadClientSettings();
        if (viewGroup === 'status') {
            void loadSettingsStatus();
            void loadSettingsDisplayRanks();
        }
        if (viewGroup === 'status-factors') void loadSettingsTrustFactors();
    };

    const dangerZone = document.querySelector('.settings-danger-zone');
    if (dangerZone) {
        const isImposter = Boolean(getCurrentUser()?.is_imposter);
        let dangerZoneHTML = `
            ${isImposter ? '' : `
                <section class="nui-section settings-account-delete" aria-labelledby="settings-account-delete-title">
                    <h4 class="nui-section-title" id="settings-account-delete-title">${t('settings.account.destroy_title')}</h4>
                    <p class="settings-help-text nui-help-text">${t('settings.account.destroy_confirm')}</p>
                    <button type="button" id="settings-delete-account-btn" class="settings-danger-button nui-button-danger">${t('settings.account.destroy')}</button>
                </section>
            `}
            <button type="button" id="settings-account-switcher-btn" class="nui-button-secondary">${t('settings.account.switch')}</button>
            ${isImposter ? '' : '<button type="button" id="settings-logout-btn" class="nui-button-secondary">' + t('settings.account.logout') + '</button>'}
        `;
        if (getCurrentUser().admin) {
            dangerZoneHTML += `<a href="#admin/logs" id="settings-showlog-btn" class="nui-link" style="display:block;margin-top:0.5rem;">${t('settings.apps.scope.access_log')}</a>`;
        }
        dangerZone.innerHTML = dangerZoneHTML;
    }

    const settingsRoot = document.getElementById('settings-screen');
    rebuildSettings(settingsRoot);
    for (const host of settingsRoot.querySelectorAll('[data-message-settings]')) {
        const group = host.dataset.messageSettings;
        const panel = mountPrivacyPanel(host, { group, confirm: showAppConfirm, toast: showToast });
        messageSettings.set(group, panel);
        settingsScreenContext?.addCleanup(panel.destroy);
    }
    const signupInvites = bindSettingsSignupInvites(settingsRoot, settingsScreenContext);
    disposeSettingsSignupInvites = signupInvites.dispose;
    const loadSettingsStatus = bindSettingsStatus(settingsRoot, settingsScreenContext);
    const loadSettingsTrustFactors = bindSettingsTrustFactors(settingsRoot, settingsScreenContext);
    const loadSettingsDisplayRanks = bindSettingsDisplayRanks(settingsRoot, settingsScreenContext, () => requestSettingsSave(document.getElementById('settings-form')));
    const loadProfileBadges = bindSettingsProfileEditor(settingsRoot,
        () => requestSettingsSave(document.getElementById('settings-form')),
        ({ badges, available_badges, default_badges }) => {
            applySettingsUser({ ...getCurrentUser(), badges, available_badges, default_badges });
        },
        settingsScreenContext,
    );
    bindSettingsHandleEditor(settingsRoot, () => requestSettingsSave(document.getElementById('settings-form')));
    const stopUsageUpdates = bindSettingsNetworkUsage(settingsRoot);
    settingsScreenContext?.addCleanup(stopUsageUpdates);
    const detail = settingsRoot.querySelector('#settings-form');
    const detailHeading = detail.querySelector('.settings-detail-heading');
    const updateHeadingHeight = () => {
        detail.style.setProperty('--settings-heading-height', `${detailHeading.offsetHeight}px`);
    };
    const headingObserver = new ResizeObserver(updateHeadingHeight);
    headingObserver.observe(detailHeading);
    updateHeadingHeight();
    settingsScreenContext?.addCleanup(() => headingObserver.disconnect());
    detail.addEventListener('focusin', (event) => {
        const target = event.target;
        if (detailHeading.contains(target)) return;
        if (target.getBoundingClientRect().top < detailHeading.getBoundingClientRect().bottom) {
            target.scrollIntoView({ block: 'nearest' });
        }
    });

    bindSettingsDiscovery(settingsRoot, selectSettingsGroup, settingsScreenContext?.signal);
    initAdvancedThemeSettings(settingsRoot);
    const badgeRoute = /^#settings\/profile\/badges(?:\?([^#]*))?$/.exec(location.hash);
    const requestedBadge = badgeRoute && new URLSearchParams(badgeRoute[1]).get('badge');
    if (badgeRoute?.[1]) history.replaceState(history.state, '', '#settings/profile/badges');
    selectSettingsGroup(initialGroup, requestedBadge);
    const settingsViewport = window.matchMedia('(min-width: 609px)');
    const syncSettingsViewport = () => {
        if (getSettingsGroupFromHash() === 'overview') selectSettingsGroup('overview', requestedBadge);
    };
    settingsViewport.addEventListener('change', syncSettingsViewport);
    settingsScreenContext?.addCleanup(() => {
        settingsViewport.removeEventListener('change', syncSettingsViewport);
    });
    if (badgeRoute) {
        const picker = settingsRoot.querySelector('#settings-post-badges');
        picker.tabIndex = -1;
        requestAnimationFrame(() => {
            if (!picker.isConnected || location.hash !== '#settings/profile/badges') return;
            updateHeadingHeight();
            const form = document.getElementById('settings-form');
            const heading = form?.querySelector('.settings-detail-heading');
            const margin = (heading?.offsetHeight || 0) + 12;
            picker.style.scrollMarginTop = `${margin}px`;
            if (form) {
                const pickerOffset = picker.getBoundingClientRect().top - form.getBoundingClientRect().top + form.scrollTop;
                const targetScroll = Math.max(0, pickerOffset - margin);
                const maxScroll = form.scrollHeight - form.clientHeight;
                if (maxScroll < targetScroll) {
                    const spacer = document.createElement('div');
                    spacer.setAttribute('aria-hidden', 'true');
                    spacer.style.flex = '0 0 auto';
                    spacer.style.height = `${targetScroll - maxScroll}px`;
                    form.append(spacer);
                }
            }
            picker.scrollIntoView({ block: 'start' });
            if (form && heading) {
                const headingTop = heading.getBoundingClientRect().top;
                const clipped = [...form.querySelectorAll('p, button, input, textarea, label')].find((element) => {
                    if (heading.contains(element)) return false;
                    const box = element.getBoundingClientRect();
                    return box.height > 0 && box.bottom > headingTop && box.top < headingTop;
                });
                if (clipped) {
                    form.scrollTop += Math.ceil(clipped.getBoundingClientRect().bottom - headingTop + 8);
                }
            }
            picker.focus({ preventScroll: true });
        });
    }
    // 項目の切替では画面は動かさず、右の表示だけが入る。
    if (
        wasSettingsActive &&
        window.matchMedia('(min-width: 609px)').matches &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
        const form = document.getElementById('settings-form');
        if (form) {
            form.classList.remove('settings-detail-enter');
            void form.offsetWidth;
            form.classList.add('settings-detail-enter');
            const clearDetailEnter = () => form.classList.remove('settings-detail-enter');
            form.addEventListener('animationend', clearDetailEnter, { once: true });
            window.setTimeout(clearDetailEnter, 400);
        }
    }

    // Profile icons & header
    const iconInput = document.getElementById('setting-icon-input');
    const iconPreview = document.getElementById('setting-icon-preview');
    iconPreview?.addEventListener('click', () => iconInput?.click());
    iconInput?.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file || !file.type.startsWith('image/')) return;
        setResetIconToDefault(false);
        const reader = new FileReader();
        reader.onload = (event) => {
            const img = new Image();
            img.onload = () => {
                const MAX_DIMENSION = 300;
                let { width, height } = img;
                if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
                    if (width > height) {
                        height = Math.round((height * MAX_DIMENSION) / width);
                        width = MAX_DIMENSION;
                    } else {
                        width = Math.round((width * MAX_DIMENSION) / height);
                        height = MAX_DIMENSION;
                    }
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                setNewIconDataUrl(canvas.toDataURL(file.type));
                if (iconPreview) iconPreview.src = getNewIconDataUrl();
                requestSettingsSave(document.getElementById('settings-form'));
            };
            img.src = event.target.result;
        };
        reader.readAsDataURL(file);
    });

    document.getElementById('reset-icon-btn')?.addEventListener('click', () => {
        setResetIconToDefault(true);
        setNewIconDataUrl(null);
        if (iconInput) iconInput.value = '';
        if (iconPreview) setUserAvatarSource(iconPreview, { icon_available: false });
        requestSettingsSave(document.getElementById('settings-form'));
    });

    const headerInput = document.getElementById('setting-header-input');
    const headerPreview = document.getElementById('setting-header-preview');
    headerPreview?.addEventListener('click', () => headerInput?.click());
    headerInput?.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file || !file.type.startsWith('image/')) return;
        setResetHeaderToDefault(false);
        const reader = new FileReader();
        reader.onload = (event) => {
            const img = new Image();
            img.onload = () => {
                const maxWidth = 1500;
                const maxHeight = 600;
                const scale = Math.min(1, maxWidth / img.width, maxHeight / img.height);
                const width = Math.max(1, Math.round(img.width * scale));
                const height = Math.max(1, Math.round(img.height * scale));
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                setNewHeaderDataUrl(canvas.toDataURL(file.type));
                if (headerPreview) {
                    const previewImage = document.createElement('img');
                    previewImage.src = getNewHeaderDataUrl();
                    previewImage.alt = 'header image preview';
                    headerPreview.replaceChildren(previewImage);
                    headerPreview.classList.remove('is-empty');
                }
                requestSettingsSave(document.getElementById('settings-form'));
            };
            img.src = event.target.result;
        };
        reader.readAsDataURL(file);
    });

    document.getElementById('reset-header-btn')?.addEventListener('click', () => {
        setResetHeaderToDefault(true);
        setNewHeaderDataUrl(null);
        if (headerInput) headerInput.value = '';
        if (headerPreview) {
            headerPreview.replaceChildren();
            headerPreview.classList.add('is-empty');
        }
        requestSettingsSave(document.getElementById('settings-form'));
    });

    applyServerInputLimits(document.getElementById('settings-screen'));
    const settingsForm = document.getElementById('settings-form');
    settingsForm?.addEventListener('submit', (e) => e.preventDefault());
    let settingsChangeDebouncetimer;
    settingsScreenContext?.addCleanup(() => {
        if (settingsChangeDebouncetimer) clearTimeout(settingsChangeDebouncetimer);
    });
    const syncToastDurationInputs = (source) => {
        for (const input of toastDurationInputs) if (input !== source) input.value = source.value;
    };
    for (const input of toastDurationInputs) {
        input.addEventListener('input', () => syncToastDurationInputs(input));
        input.addEventListener('change', () => {
            syncToastDurationInputs(input);
            clearTimeout(settingsChangeDebouncetimer);
            settingsChangeDebouncetimer = setTimeout(() => requestSettingsSave(settingsForm), 400);
        });
    }
    settingsForm?.querySelectorAll('select, input[type="checkbox"]:not([data-privacy-key])').forEach((control) => {
        control.addEventListener('change', async () => {
            if (control.dataset.imposterControl === 'true') return;
            if (control.id === 'setting-show-mobile-dm-dock') {
                if (!setShowMobileDmDock(control.checked)) {
                    control.checked = showMobileDmDock();
                    showAppAlert(t('usage.save_failed_retry'));
                }
                return;
            }
            if (handleQuickSpaceSettingChange(control)) return;
            if (control.id === 'setting-language') {
                if (await setLanguage(control.value)) window.location.reload();
                else control.value = getLanguage();
                return;
            }
            if (control.id === 'setting-theme') applyInterfaceTheme(control.value);
            if (control.id === 'setting-data-saver') applyDataSaverButtonState(control.checked);
            if (control.id === 'setting-show-ranks') {
                document.dispatchEvent(new CustomEvent('rank-display-preference-change', {
                    detail: { enabled: control.checked },
                }));
            }
            if (control.id === 'setting-ip-trust-enabled' && control.checked) {
                const { error } = await globalThis.NyaitterClientInstance.auth.trustCurrentIp().then(
                    () => ({ error: null }),
                    (error) => ({ error }),
                );
                if (error) {
                    control.checked = false;
                    showAppAlert(t('settings.security.trust_failed'));
                }
            }
            clearTimeout(settingsChangeDebouncetimer);
            settingsChangeDebouncetimer = setTimeout(() => requestSettingsSave(settingsForm), 400);
        });
    });
    settingsForm?.querySelectorAll('input[type="text"], input[type="number"], textarea').forEach((control) => {
        // 1文字入力するごとに保存すると自動保存が連打され、保存 API の
        // レート制限に達してしまう。入力の確定時（blur / Enter による blur）
        // にのみ保存する。
        control.addEventListener('blur', () => {
            clearTimeout(settingsChangeDebouncetimer);
            requestSettingsSave(settingsForm);
        });
    });
    settingsForm?.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && event.target.matches('input[type="text"], input[type="number"]')) {
            event.preventDefault();
            event.target.blur();
        }
    });

    document.getElementById('push-notification-action')?.addEventListener('click', togglePushSubscription);
    document.getElementById('settings-account-switcher-btn')?.addEventListener('click', openAccountSwitcherModal);
    document.getElementById('settings-logout-btn')?.addEventListener('click', handleLogout);

    document.getElementById('settings-delete-account-btn')?.addEventListener('click', async (event) => {
        const button = event.currentTarget;
        if (!(await showAppConfirm(t('settings.account.delete_confirm')))) return;
        button.disabled = true;

        const { data: prepared, error: prepareError } = await globalThis.NyaitterClientInstance.users.prepareAccountDeletion().then(
            (data) => ({ data, error: null }),
            (error) => ({ data: null, error }),
        );
        if (prepareError || !prepared?.confirmation_token) {
            button.disabled = false;
            showAppAlert(prepareError?.message || t('settings.account.delete_start_failed'));
            return;
        }
        if (!(await showAppConfirm(t('settings.account.delete_final_confirm')))) {
            button.disabled = false;
            return;
        }
        const { error } = await globalThis.NyaitterClientInstance.users.deleteAccount(prepared.confirmation_token).then(
            () => ({ error: null }),
            (error) => ({ error }),
        );
        if (error) {
            button.disabled = false;
            showAppAlert(error.message || t('settings.account.delete_failed'));
            return;
        }
        await globalThis.NyaitterClientInstance.auth.logout().catch(() => {});
        const deletedUserId = getCurrentUser()?.id;
        if (deletedUserId != null) await clearAccountLocalState(deletedUserId);
        setCurrentUser(null);
        unsubscribeFromChanges();
        window.location.hash = '#';
        await router();
    });

    applyDataSaverButtonState();
    showLoading(false);
}
