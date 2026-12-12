import {
    rankUserId,
    publicRankSource,
    ranksOf,
    writeRankAttributes,
    rankAvatarAttributeText,
} from './rankAvatarAttributes.js';

// アイコンの重ね表示の監視と配置は、アイコンが出てきた時点で読み込む。
// 属性は先に書いておき、読み込み後に監視側がそのまま拾う。
let runtime = null;
let runtimePromise = null;
const pendingUsers = new Map();
let pendingSessionSync = null;
let pendingPreference;
let iconsSeen = false;

if (typeof document !== 'undefined') {
    document.addEventListener('rank-display-preference-change', (event) => {
        if (!runtime && typeof event.detail?.enabled === 'boolean') {
            pendingPreference = event.detail.enabled;
        }
    });
}

function loadRuntime() {
    if (!runtimePromise) {
        runtimePromise = import('./rankAvatarRuntime.js').then(
            (module) => {
                runtime = module;
                // 先に届いていた更新は、監視を始めてから適用する。
                module.syncRankAvatarSession(pendingSessionSync || {});
                pendingSessionSync = null;
                for (const user of pendingUsers.values()) {
                    module.updateRankAvatarUser(user);
                }
                pendingUsers.clear();
                if (pendingPreference !== undefined) {
                    const enabled = pendingPreference;
                    pendingPreference = undefined;
                    document.dispatchEvent(new CustomEvent('rank-display-preference-change', {
                        detail: { enabled },
                    }));
                }
                return module;
            },
            (error) => {
                runtimePromise = null;
                console.error(error);
                return null;
            },
        );
    }
    return runtimePromise;
}

// 読み込みの開始は初回だけ行う。ポストごとに import を呼ぶと、
// 読み込みが終わるまでの描画がその分だけ遅くなる。
let runtimeLoadStarted = false;
function ensureRuntimeLoading() {
    if (runtimeLoadStarted) return;
    runtimeLoadStarted = true;
    // 重ね表示の本体も並行して読み、表示までの待ちを増やさない。
    void import('./rankAvatar.js').catch(() => {});
    void loadRuntime().then((module) => {
        if (!module) runtimeLoadStarted = false;
    });
}

export function registerRankAvatar(image, user) {
    if (runtime) {
        runtime.registerRankAvatar(image, user);
        return;
    }
    const id = rankUserId(user?.id ?? user?.user_id);
    if (!id) {
        image.removeAttribute('data-rank-avatar');
        return;
    }
    iconsSeen = true;
    pendingUsers.delete(id);
    image.setAttribute('data-rank-user-id', id);
    const source = publicRankSource(user);
    writeRankAttributes(image, ranksOf(source), Boolean(source));
    ensureRuntimeLoading();
}

export function rankAvatarAttributes(user) {
    if (runtime) return runtime.rankAvatarAttributes(user);
    const text = rankAvatarAttributeText(user);
    if (text === null) return '';
    iconsSeen = true;
    pendingUsers.delete(rankUserId(user?.id ?? user?.user_id));
    ensureRuntimeLoading();
    return text;
}

export function updateRankAvatarUser(user) {
    if (runtime) {
        runtime.updateRankAvatarUser(user);
        return;
    }
    const id = rankUserId(user?.id);
    if (!id || !Object.hasOwn(user, 'display_ranks')) return;
    pendingUsers.set(id, user);
    // 既に出ているアイコンは属性をその場で書き換え、読み込み後の監視に拾わせる。
    if (iconsSeen && typeof document !== 'undefined') {
        const ranks = ranksOf(user);
        document.querySelectorAll(`img[data-rank-user-id="${id}"]`).forEach((image) => {
            writeRankAttributes(image, ranks);
        });
    }
}

export function syncRankAvatarSession(options = {}) {
    if (runtime) {
        runtime.syncRankAvatarSession(options);
        return;
    }
    pendingSessionSync = {
        resetPreference: Boolean(pendingSessionSync?.resetPreference || options.resetPreference),
    };
}

export function refreshRankAvatars() {
    if (runtime) {
        runtime.refreshRankAvatars();
        return;
    }
    void loadRuntime().then((module) => module?.refreshRankAvatars());
}
