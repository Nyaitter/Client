import { clientBase } from '../utils/clientBase.js';
import { t } from './i18n.js';

import {
    getCurrentUser,
    getPwaRegistrationPromise,
    setPwaRegistrationPromise,
} from '../state.js';
import { showAppAlert } from '../utils/helpers.js';
import { setLoadingButtonContent } from '../utils/loadingIndicator.js';
// Calls are started from user actions / notification clicks only, so the
// call stack is imported on first use instead of during initial page load.
const openCall = async (...args) => (await import('./calls.js')).openCall(...args);

export function supportsWebPush() {
    return (
        'serviceWorker' in navigator &&
        'PushManager' in window &&
        'Notification' in window &&
        window.isSecureContext
    );
}

export function base64UrlToUint8Array(base64UrlData) {
    const padding = '='.repeat((4 - (base64UrlData.length % 4)) % 4);
    const base64 = (base64UrlData + padding)
        .replace(/-/g, '+')
        .replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i += 1) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

let notificationOpenListenerReady = false;

// 通知を押したとき、開いているタブでは再読み込みせず画面だけ切り替える。
function listenNotificationOpen() {
    if (notificationOpenListenerReady || !('serviceWorker' in navigator)) return;
    notificationOpenListenerReady = true;
    navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data?.type !== 'nyaitter:notification-open') return;
        let target;
        try {
            target = new URL(event.data.url, window.location.origin);
        } catch (_) {
            return;
        }
        if (target.origin !== window.location.origin) return;
        if (target.pathname !== window.location.pathname
            || target.search !== window.location.search) {
            window.location.assign(target.href);
            return;
        }
        if (target.hash && target.hash !== window.location.hash) {
            window.location.hash = target.hash;
        } else if (target.hash) {
            window.dispatchEvent(new HashChangeEvent('hashchange'));
        }
    });
}

export function registerPwaServiceWorker() {
    listenNotificationOpen();
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    if (!getPwaRegistrationPromise()) {
        // プロキシ配下のパス接頭辞を保つため、このモジュール (js/modules/pwa.js) からの
        // 相対で sw.js と、その配信ディレクトリを scope に指定する。
        const swUrl = new URL('sw.js', clientBase).href;
        const swScope = new URL('.', clientBase).href;
        const registrationPromise = navigator.serviceWorker
            .register(swUrl, { scope: swScope })
            .catch((error) => {
                console.warn('Service Worker registration failed:', error);
                return null;
            });
        setPwaRegistrationPromise(registrationPromise);
    }
    return getPwaRegistrationPromise();
}

export async function cachePwaStartupAssets(registration) {
    if (!registration) return;
    void import('../../client-version-policy.js').then(module => module.startAutomaticVersionChecks());
    const { active } = await navigator.serviceWorker.ready;
    const scope = registration.scope;
    const assets = performance.getEntriesByType('resource')
        .filter(({ name, initiatorType }) => name.startsWith(scope)
            && (initiatorType !== 'fetch' || name.startsWith(new URL('langs/', scope).href)))
        .map(({ name }) => name);
    active?.postMessage({ type: 'nyaitter:cache-startup', assets: [...new Set(assets)] });
}

// 端末の購読はブラウザで共有されるため、利用者ごとに endpoint を記録し、
// 設定画面では今の利用者のものだけを購読中として扱う。
const PUSH_ENDPOINTS_KEY = 'nyaitter_push_subscription_endpoints';

function readPushEndpoints() {
    try {
        const parsed = JSON.parse(localStorage.getItem(PUSH_ENDPOINTS_KEY) || '{}');
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
}

function writePushEndpoints(endpoints) {
    try {
        localStorage.setItem(PUSH_ENDPOINTS_KEY, JSON.stringify(endpoints));
    } catch (_) {}
}

function storePushEndpoint(userId, endpoint) {
    if (userId == null || !endpoint) return;
    const endpoints = readPushEndpoints();
    const key = String(userId);
    const value = String(endpoint);
    for (const other of Object.keys(endpoints)) {
        if (other !== key && endpoints[other] === value) delete endpoints[other];
    }
    endpoints[key] = value;
    writePushEndpoints(endpoints);
}

function clearStoredPushEndpoint(userId) {
    if (userId == null) return;
    const endpoints = readPushEndpoints();
    if (endpoints[String(userId)] === undefined) return;
    delete endpoints[String(userId)];
    writePushEndpoints(endpoints);
}

// ブラウザの購読が今の利用者のものかを見る。記録のある購読だけを自分の
// ものとして扱う。記録のない購読は未購読と表示し、購読ボタンの明示操作で
// 引き継ぐ。サーバー側の件数だけでの推定はしない。
function isOwnedPushSubscription(subscription) {
    const userId = getCurrentUser()?.id;
    if (!subscription?.endpoint || userId == null) return false;
    const endpoint = String(subscription.endpoint);
    const endpoints = readPushEndpoints();
    return endpoints[String(userId)] === endpoint;
}

export function setPushSettingsUi({
    status = '',
    actionLabel = t('pwa.unavailable'),
    actionDisabled = true,
    loading = false,
} = {}) {
    const statusEl = document.getElementById('push-notification-status');
    const button = document.getElementById('push-notification-action');
    if (statusEl) statusEl.textContent = status;
    if (button) {
        setLoadingButtonContent(button, loading ? null : actionLabel);
        button.disabled = actionDisabled;
    }
}

// WebKit ではタップから直接 subscribe するため、表示中の操作に必要な情報を先に揃える。
const pushActions = new WeakMap();

export async function loadPushSettingsState() {
    const button = document.getElementById('push-notification-action');
    if (!button || pushActions.get(button)?.pending) return null;
    const action = { userId: getCurrentUser()?.id };
    pushActions.set(button, action);
    const isCurrent = () => pushActions.get(button) === action
        && button.isConnected && action.userId === getCurrentUser()?.id;

    if (!supportsWebPush()) {
        setPushSettingsUi({
            status: t('pwa.push_unsupported'),
        });
        return null;
    }

    setPushSettingsUi({
        status: t('settings.notifications.checking'),
        loading: true,
    });
    try {
        const [registration, configResult] = await Promise.all([
            registerPwaServiceWorker(),
            globalThis.NyaitterClientInstance.push.getConfig().then(
                (data) => ({ data, error: null }),
                (error) => ({ data: null, error }),
            ),
        ]);
        if (!isCurrent()) return null;
        if (!registration) {
            setPushSettingsUi({
                status: t('pwa.sw_failed'),
                actionLabel: t('pwa.action_unavailable'),
            });
            return null;
        }
        if (typeof registration.pushManager?.getSubscription !== 'function'
            || typeof registration.pushManager?.subscribe !== 'function') {
            setPushSettingsUi({ status: t('pwa.push_unsupported') });
            return null;
        }
        if (
            configResult.error ||
            !configResult.data?.enabled ||
            !configResult.data?.vapid_public_key
        ) {
            setPushSettingsUi({
                status: t('pwa.server_not_configured'),
                actionLabel: t('pwa.action_waiting_server'),
            });
            return null;
        }

        const subscription = await registration.pushManager.getSubscription();
        if (!isCurrent()) return null;
        const permission = Notification.permission;
        const owned = isOwnedPushSubscription(subscription);
        const state = { registration, config: configResult.data, subscription, permission, owned };
        if (permission === 'denied') {
            setPushSettingsUi({
                status: t('pwa.permission_denied'),
                actionLabel: t('pwa.action_denied'),
            });
            return state;
        }

        action.state = state;
        setPushSettingsUi({
            status: owned && subscription
                ? t('pwa.subscribed')
                : t('pwa.not_subscribed'),
            actionLabel: owned && subscription
                ? t('pwa.action_unsubscribe')
                : t('pwa.action_subscribe'),
            actionDisabled: false,
        });
        return state;
    } catch (error) {
        if (!isCurrent()) return null;
        console.error('Failed to load push notification state:', error);
        setPushSettingsUi({
            status: t('pwa.settings_fetch_failed'),
            actionLabel: t('common.reload'),
            actionDisabled: false,
        });
        return null;
    }
}

export async function togglePushSubscription() {
    const button = document.getElementById('push-notification-action');
    if (!button || button.disabled) return;
    button.disabled = true;
    const action = pushActions.get(button);
    const state = action?.state;
    if (!state || action.userId !== getCurrentUser()?.id
        || !supportsWebPush() || Notification.permission === 'denied') {
        await loadPushSettingsState();
        return;
    }

    action.pending = true;
    try {
        if (state.subscription && state.owned) {
            const endpoint = state.subscription.endpoint;
            const unsubscribed = await state.subscription.unsubscribe();
            if (!unsubscribed) throw new Error(t('pwa.unsubscribe_failed'));
            if (action.userId === getCurrentUser()?.id) {
                await globalThis.NyaitterClientInstance.push.unsubscribe(endpoint);
                clearStoredPushEndpoint(action.userId);
            }
        } else {
            // 他の利用者の購読が残っているときは、ブラウザの購読をそのまま
            // 今の利用者の分として登録する。解除はしない。
            const existingSubscription = state.subscription || null;
            const subscription = existingSubscription || await state.registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: base64UrlToUint8Array(state.config.vapid_public_key),
            });
            if (action.userId !== getCurrentUser()?.id) {
                if (!existingSubscription) await subscription.unsubscribe();
            } else {
                try {
                    await globalThis.NyaitterClientInstance.push.subscribe({ subscription });
                    storePushEndpoint(action.userId, subscription.endpoint);
                } catch (error) {
                    if (!existingSubscription) await subscription.unsubscribe();
                    throw error;
                }
            }
        }
    } catch (error) {
        const permissionDismissed = !state.subscription && error?.name === 'NotAllowedError'
            && Notification.permission !== 'granted';
        if (!permissionDismissed && button.isConnected) {
            console.error('Failed to toggle push notifications:', error);
            pushActions.delete(button);
            setPushSettingsUi({
                status: t('pwa.update_failed'),
                actionLabel: t('common.reload'),
                actionDisabled: false,
            });
            return;
        }
    } finally {
        action.pending = false;
    }
    if (button.isConnected) await loadPushSettingsState();
}

export function getPendingPushNotificationOpen() {
    const currentUrl = new URL(window.location.href);
    const pushNotificationId = currentUrl.searchParams.get('push_notification_id');
    const pushUserId = currentUrl.searchParams.get('push_user_id');
    const openType = currentUrl.searchParams.get('push_open_type');
    const openTarget = currentUrl.searchParams.get('push_open_target');
    const pushHandoffSignature = currentUrl.searchParams.get('push_handoff_signature');
    const pushHandoffExp = currentUrl.searchParams.get('push_handoff_exp');
    if (!pushNotificationId && !pushUserId && !openType && !openTarget) return null;
    return { pushNotificationId, pushUserId, openType, openTarget, pushHandoffSignature, pushHandoffExp, currentUrl };
}

async function verifyPushHandoff({ pushUserId, pushNotificationId, openType, openTarget, pushHandoffSignature, pushHandoffExp }) {
    try {
        const result = await globalThis.NyaitterClientInstance.push.verifyHandoff({
            userId: pushUserId,
            notificationId: pushNotificationId,
            type: openType,
            targetId: openTarget,
            exp: pushHandoffExp,
            signature: pushHandoffSignature,
        });
        return result?.valid === true;
    } catch (_) {
        return false;
    }
}

export function replaceCurrentLocation(url) {
    const target = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState({}, document.title, target);
}

export async function handlePendingPushNotificationOpen() {
    const pending = getPendingPushNotificationOpen();
    if (!pending) return false;
    const { pushNotificationId, pushUserId, openType, openTarget, pushHandoffSignature, pushHandoffExp, currentUrl } = pending;

    // クエリパラメータをクリーンアップ
    currentUrl.searchParams.delete('push_notification_id');
    currentUrl.searchParams.delete('push_user_id');
    currentUrl.searchParams.delete('push_open_type');
    currentUrl.searchParams.delete('push_open_target');
    currentUrl.searchParams.delete('push_handoff_signature');
    currentUrl.searchParams.delete('push_handoff_exp');

    // Service Worker が付けた引き継ぎ情報が、ログイン中の本人宛である場合だけ
    // プッシュ通知からの起動として扱う。
    const currentUser = getCurrentUser();
    const isPushHandoff = Boolean(
        pushNotificationId &&
        pushUserId &&
        currentUser &&
        Number(pushUserId) === Number(currentUser.id),
    );

    if (openType === 'dm_call') {
        const dmId = String(openTarget || '').trim();
        if (dmId) {
            // 通話の参加前画面へ行く前に、引き継ぎの署名をサーバーで確かめる。
            // 通らなければ DM 画面へ回す。
            const verified = isPushHandoff
                && await verifyPushHandoff({ pushUserId, pushNotificationId, openType, openTarget, pushHandoffSignature, pushHandoffExp });
            if (verified) {
                // プッシュ通知を開いたときは自動でその通知を既読(clicked)にする。記録は遷移を待たせない。
                void globalThis.NyaitterClientInstance.notifications.markAsClicked(String(pushNotificationId))
                    .catch((error) => {
                        console.warn('[pwa] Failed to auto-mark push notification as clicked:', error);
                    });
                // コール通知を開いたら、DM画面ではなく通話の参加前画面へ直接移動する。
                // openCall はハッシュを #call/dm/:id に切り替えるため、後段の
                // replaceState も同じハッシュに合わせる。ここで #dm/:id のまま
                // 上書きすると参加前画面に到達できない。
                currentUrl.hash = `#call/dm/${encodeURIComponent(dmId)}`;
                void openCall('dm', dmId, { requireActive: true }).catch(error => showAppAlert(error.message));
            } else {
                // 未ログイン時や署名が通らないときはDMへハッシュ遷移してログインへ誘導し、通話参加はログイン後に任せる
                currentUrl.hash = `#dm/${encodeURIComponent(dmId)}`;
            }
        }
        replaceCurrentLocation(currentUrl);
        return false;
    }

    // プッシュ通知を開いたときは自動でその通知を既読(clicked)にする。記録は遷移を待たせない。
    if (isPushHandoff) {
        void globalThis.NyaitterClientInstance.notifications.markAsClicked(String(pushNotificationId))
            .catch((error) => {
                console.warn('[pwa] Failed to auto-mark push notification as clicked:', error);
            });
    }

    if (openType === 'dm') {
        const dmId = String(openTarget || '').trim();
        if (dmId) currentUrl.hash = `#dm/${encodeURIComponent(dmId)}`;
        replaceCurrentLocation(currentUrl);
        return false;
    }
    if (openType === 'post') {
        const postId = String(openTarget || '').trim();
        if (postId) currentUrl.hash = `#post/${encodeURIComponent(postId)}`;
        replaceCurrentLocation(currentUrl);
        return false;
    }
    if (openType === 'notifications') {
        currentUrl.hash = '#notifications';
        replaceCurrentLocation(currentUrl);
        return false;
    }
    replaceCurrentLocation(currentUrl);
    return false;
}
