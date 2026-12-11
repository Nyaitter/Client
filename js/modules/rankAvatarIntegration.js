import { t } from './i18n.js';
import { getCurrentUser, getAllUsersCache } from '../state.js';
import { getRankAppearance, RANK_TYPES } from './rankTypes.js';
import { subscribePresence, getPresenceSnapshot } from './presence.js';

const SELECTOR = 'img[data-rank-avatar]';
const RANK_ATTRIBUTES = RANK_TYPES.map(type => `data-rank-${type}`);
const PORTAL = '.rank-avatar-layer';
const records = new Map();
const users = new Map();
// 同期が要る画像だけを集める。配置の変化では表示中のものだけを同期し、
// 画面外のものは表示領域へ入ったときに同期する。
const dirtyImages = new Set();
// ユーザーごとに最後に適用したランク。同じ値の再適用で表示中の全画像を走査しない。
const appliedRankSignatures = new Map();
const visibleImages = new Set();
let layoutDirty = false;
let started = false;
let observer;
let intersections;
let resize;
let frame = 0;
let viewerId = null;
let preference;

// アイコンの重ね表示は、表示するアイコンが出てきた時点で読み込む。
let rankAvatarModule = null;
let rankAvatarPromise = null;
function loadRankAvatar() {
    if (!rankAvatarPromise) {
        rankAvatarPromise = import('./rankAvatar.js').then(
            (module) => {
                rankAvatarModule = module;
                return true;
            },
            (error) => {
                rankAvatarPromise = null;
                console.error(error);
                return false;
            },
        );
    }
    return rankAvatarPromise;
}

const userId = value => {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
};

function publicRankSource(user) {
    if (user && Object.hasOwn(user, 'display_ranks')) return user;
    const cached = getAllUsersCache().get(userId(user?.id ?? user?.user_id));
    return cached && Object.hasOwn(cached, 'display_ranks') ? cached : null;
}

// 表示ランクは差し替えで更新されるため、元のオブジェクトを鍵に
// 変換結果を控え、アイコンごとに作り直さない。
const ranksCache = new WeakMap();
const EMPTY_RANKS = Object.freeze({});

function ranksOf(source) {
    const value = source?.display_ranks;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return EMPTY_RANKS;
    let ranks = ranksCache.get(value);
    if (!ranks) {
        ranks = Object.fromEntries(RANK_TYPES.filter(type => getRankAppearance(type, value[type])).map(type => [type, value[type]]));
        ranksCache.set(value, ranks);
    }
    return ranks;
}

function publicRanks(user) {
    return ranksOf(publicRankSource(user));
}

function rankSignature(ranks) {
    return RANK_TYPES.map(type => ranks?.[type] ?? '').join('\n');
}

function ranksFromImage(image) {
    return Object.fromEntries(RANK_TYPES.flatMap(type => {
        const value = image.getAttribute(`data-rank-${type}`);
        const id = type === 'trust' ? value : (/^[0-5]$/.test(value ?? '') ? Number(value) : null);
        return getRankAppearance(type, id) ? [[type, id]] : [];
    }));
}

function removeRecord(image, record) {
    record.unsubscribe?.();
    record.unsubscribe = null;
    record.presenceFor = null;
    record.handle?.destroy();
    intersections?.unobserve(image);
    records.delete(image);
    dirtyImages.delete(image);
    visibleImages.delete(image);
    const group = users.get(record.userId);
    group?.delete(image);
    if (!group?.size) users.delete(record.userId);
}

function syncImage(image, record) {
    if (!image.isConnected || !image.matches(SELECTOR)) {
        removeRecord(image, record);
        return;
    }
    const id = userId(image.dataset.rankUserId);
    if (id !== record.userId) {
        const old = users.get(record.userId);
        old?.delete(image);
        if (!old?.size) users.delete(record.userId);
        record.userId = id;
        appliedRankSignatures.delete(id);
        if (!users.has(id)) users.set(id, new Set());
        users.get(id).add(image);
    }
    const current = getCurrentUser();
    const ranksEnabled = (preference ?? current?.settings?.show_ranks) !== false;
    // ボタンとして使うアイコンには付けない。
    const eligible = id !== null && !image.closest('.profile-morph-anchor') && !image.closest('button');
    if (!eligible) {
        record.unsubscribe?.();
        record.unsubscribe = null;
        record.presenceFor = null;
        record.handle?.destroy();
        record.handle = null;
        record.signature = null;
        return;
    }
    // 画面外に出ても既存の表示は DOM 内に残す（スクロールで自然に隠れる）。
    // 再配置は表示領域へ入ったときに行い、配置から消えた場合だけ畳む。
    if (!record.visible) {
        if (record.handle && !image.getClientRects().length) record.handle.refresh();
        return;
    }
    if (record.presenceFor !== id) {
        record.unsubscribe?.();
        record.presenceFor = id;
        record.unsubscribe = subscribePresence(id, presence => record.handle?.setPresence(presence));
    }
    const ranks = ranksEnabled ? ranksFromImage(image) : {};
    // プロフィール画面のヒーローアイコンは常時拡張にする。モーフ中は要素が
    // ヘッダーの外へ移動するため、置き場所ではなくヒーロー用の印で判定する。
    const alwaysExpanded = image.classList.contains('profile-hero-avatar');
    const signature = JSON.stringify([id, ranks, ranksEnabled, alwaysExpanded]);
    if (!record.handle || record.signature !== signature) {
        const container = image.closest('.dm-message-container, .call-person, .call-message');
        const candidate = image.closest('a[href], button');
        const focusTarget = candidate && !candidate.closest('[aria-hidden="true"]')
            ? candidate : container?.querySelector('.dm-user-name[href]') || container;
        const options = {
            enabled: ranksEnabled, ranks, focusTarget, alwaysExpanded,
            label: t('rankavatarintegration.user_rank_label', { id }),
            presence: getPresenceSnapshot(id),
        };
        if (!rankAvatarModule) {
            void loadRankAvatar().then((loaded) => {
                if (loaded && records.get(image) === record) {
                    dirtyImages.add(image);
                    schedule();
                }
            });
            return;
        }
        if (record.handle) record.handle.update(options);
        else record.handle = rankAvatarModule.attachRankAvatar(image, options);
        record.signature = signature;
    } else record.handle.refresh();
}

function flush() {
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0;
    const targets = new Set(dirtyImages);
    dirtyImages.clear();
    if (layoutDirty) {
        layoutDirty = false;
        for (const image of visibleImages) targets.add(image);
    }
    for (const image of targets) {
        const record = records.get(image);
        if (record) syncImage(image, record);
    }
}

function schedule() {
    if (!started || frame) return;
    frame = window.requestAnimationFrame(flush);
}

export function refreshRankAvatars() {
    layoutDirty = true;
    schedule();
}

function discover(root) {
    if (root.nodeType !== 1 || root.closest(PORTAL)) return;
    const add = image => {
        if (records.has(image)) {
            dirtyImages.add(image);
            return;
        }
        if (image.closest('.profile-morph-anchor')) return;
        const id = userId(image.dataset.rankUserId);
        const cached = getAllUsersCache().get(id);
        if (image.getAttribute('data-rank-avatar') === 'pending') {
            appliedRankSignatures.delete(id);
            if (publicRankSource(cached)) {
                writeRanks(image, publicRanks(cached));
            }
        }
        const record = { handle: null, signature: null, visible: !intersections, userId: id, unsubscribe: null, presenceFor: null };
        records.set(image, record);
        if (!users.has(record.userId)) users.set(record.userId, new Set());
        users.get(record.userId).add(image);
        if (!intersections) visibleImages.add(image);
        intersections?.observe(image);
        dirtyImages.add(image);
    };
    if (root.matches(SELECTOR)) add(root);
    root.querySelectorAll(SELECTOR).forEach(add);
}

function start() {
    if (started || typeof document === 'undefined') return;
    if (!document.body) {
        document.addEventListener('DOMContentLoaded', start, { once: true });
        return;
    }
    started = true;
    if (typeof IntersectionObserver === 'function') {
        intersections = new IntersectionObserver(entries => {
            for (const entry of entries) {
                const record = records.get(entry.target);
                if (!record) continue;
                record.visible = entry.isIntersecting;
                if (entry.isIntersecting) {
                    visibleImages.add(entry.target);
                    dirtyImages.add(entry.target);
                } else {
                    visibleImages.delete(entry.target);
                    // 配置から消えたものは畳むため同期する。画面外へ出ただけのものは省く。
                    const rect = entry.boundingClientRect;
                    if (record.handle && rect.width === 0 && rect.height === 0) dirtyImages.add(entry.target);
                }
            }
            if (dirtyImages.size) schedule();
        });
    }
    observer = new MutationObserver(mutations => {
        for (const mutation of mutations) {
            const target = mutation.target.nodeType === 1 ? mutation.target : mutation.target.parentElement;
            if (target?.closest(PORTAL)) continue;
            if (mutation.type === 'characterData') {
                layoutDirty = true;
                continue;
            }
            if (mutation.type === 'attributes') {
                if (mutation.target.matches(SELECTOR)) discover(mutation.target);
                layoutDirty = true;
                continue;
            }
            for (const node of mutation.addedNodes) {
                if (node.nodeType === 3) {
                    layoutDirty = true;
                    continue;
                }
                if (node.nodeType !== 1 || node.matches(PORTAL)) continue;
                discover(node);
                // ラッパーの差し込みは表示の生成そのものなので、周囲の再配置は要らない。
                if (!node.classList.contains('rank-avatar-wrap')) layoutDirty = true;
            }
            for (const node of mutation.removedNodes) {
                if (node.nodeType === 3) {
                    layoutDirty = true;
                    continue;
                }
                if (node.nodeType !== 1 || node.matches(PORTAL)) continue;
                const mark = image => {
                    if (records.has(image)) dirtyImages.add(image);
                };
                if (node.matches(SELECTOR)) mark(node);
                node.querySelectorAll(SELECTOR).forEach(mark);
                if (!node.classList.contains('rank-avatar-wrap')) layoutDirty = true;
            }
        }
        if (layoutDirty || dirtyImages.size) schedule();
    });
    observer.observe(document.body, {
        childList: true, subtree: true, attributes: true, characterData: true,
        attributeFilter: ['data-rank-avatar', 'data-rank-user-id', 'data-rank-trust', 'class', 'style', 'hidden', 'aria-hidden', 'src'],
    });
    resize = new ResizeObserver(refreshRankAvatars);
    resize.observe(document.body);
    document.addEventListener('rank-display-preference-change', event => {
        if (typeof event.detail?.enabled !== 'boolean') return;
        preference = event.detail.enabled;
        refreshRankAvatars();
    });
    document.addEventListener('current-user-change', () => syncRankAvatarSession({ resetPreference: true }));
    document.addEventListener('load', event => {
        if (event.target?.nodeType === 1 && records.has(event.target)) dirtyImages.add(event.target);
        refreshRankAvatars();
    }, true);
    discover(document.body);
    syncRankAvatarSession();
}

export function syncRankAvatarSession({ resetPreference = false } = {}) {
    start();
    const nextId = userId(getCurrentUser()?.id);
    const viewerChanged = nextId !== viewerId || resetPreference;
    if (viewerChanged) {
        viewerId = nextId;
        preference = undefined;
    }
    if (!started) return;
    layoutDirty = true;
    // 同じ利用者のままの再同期は次の描画にまとめる。ポストごとの著者登録で
    // 表示中の全画像を同期し直さない。
    if (viewerChanged) flush();
    else schedule();
}

export function updateRankAvatarUser(user) {
    const id = userId(user?.id);
    if (!id || !Object.hasOwn(user, 'display_ranks')) return;
    const images = users.get(id);
    if (!images || images.size === 0) return;
    const signature = rankSignature(user.display_ranks);
    if (appliedRankSignatures.get(id) === signature) return;
    appliedRankSignatures.set(id, signature);
    const ranks = ranksOf(user);
    let changed = false;
    for (const image of images) {
        // 表示が変わらない画像は同期し直さない。
        if (writeRanks(image, ranks)) {
            dirtyImages.add(image);
            changed = true;
        }
    }
    if (changed) schedule();
}

function writeRanks(image, ranks, resolved = true) {
    const status = resolved ? '' : 'pending';
    let changed = false;
    if (image.getAttribute('data-rank-avatar') !== status) {
        image.setAttribute('data-rank-avatar', status);
        changed = true;
    }
    for (let index = 0; index < RANK_TYPES.length; index++) {
        const value = ranks[RANK_TYPES[index]];
        const attribute = RANK_ATTRIBUTES[index];
        const current = image.getAttribute(attribute);
        if (value === undefined) {
            if (current !== null) {
                image.removeAttribute(attribute);
                changed = true;
            }
        } else if (current !== String(value)) {
            image.setAttribute(attribute, String(value));
            changed = true;
        }
    }
    return changed;
}


export function registerRankAvatar(image, user) {
    start();
    const id = userId(user?.id ?? user?.user_id);
    if (!id) {
        image.removeAttribute('data-rank-avatar');
        return;
    }
    image.setAttribute('data-rank-user-id', id);
    const source = publicRankSource(user);
    const ranks = ranksOf(source);
    // 未解決の画像や適用済みと違うランクの画像がある間は、次回の更新で全画像へ適用する。
    if (!source || appliedRankSignatures.get(id) !== rankSignature(ranks)) {
        appliedRankSignatures.delete(id);
    }
    writeRanks(image, ranks, Boolean(source));
    void loadRankAvatar();
    if (image.isConnected) {
        discover(image);
        schedule();
    }
}

export function rankAvatarAttributes(user) {
    start();
    const id = userId(user?.id ?? user?.user_id);
    if (!id) return '';
    const source = publicRankSource(user);
    const ranks = ranksOf(source);
    return `data-rank-avatar="${source ? '' : 'pending'}" data-rank-user-id="${id}" ${Object.entries(ranks).map(([type, rank]) => `data-rank-${type}="${rank}"`).join(' ')}`;
}
