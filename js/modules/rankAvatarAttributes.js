import { getAllUsersCache } from '../state.js';
import { getRankAppearance, RANK_TYPES } from './rankTypes.js';

const RANK_ATTRIBUTES = RANK_TYPES.map(type => `data-rank-${type}`);

export const rankUserId = value => {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export function publicRankSource(user) {
    if (user && Object.hasOwn(user, 'display_ranks')) return user;
    const cached = getAllUsersCache().get(rankUserId(user?.id ?? user?.user_id));
    return cached && Object.hasOwn(cached, 'display_ranks') ? cached : null;
}

// 表示ランクは差し替えで更新されるため、元のオブジェクトを鍵に
// 変換結果を控え、アイコンごとに作り直さない。
const ranksCache = new WeakMap();
const EMPTY_RANKS = Object.freeze({});

export function ranksOf(source) {
    const value = source?.display_ranks;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return EMPTY_RANKS;
    let ranks = ranksCache.get(value);
    if (!ranks) {
        ranks = Object.fromEntries(RANK_TYPES.filter(type => getRankAppearance(type, value[type])).map(type => [type, value[type]]));
        ranksCache.set(value, ranks);
    }
    return ranks;
}

export function publicRanks(user) {
    return ranksOf(publicRankSource(user));
}

export function rankSignature(ranks) {
    return RANK_TYPES.map(type => ranks?.[type] ?? '').join('\n');
}

export function writeRankAttributes(image, ranks, resolved = true) {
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

export function rankAvatarAttributeText(user) {
    const id = rankUserId(user?.id ?? user?.user_id);
    if (!id) return null;
    const source = publicRankSource(user);
    const ranks = ranksOf(source);
    return `data-rank-avatar="${source ? '' : 'pending'}" data-rank-user-id="${id}" ${Object.entries(ranks).map(([type, rank]) => `data-rank-${type}="${rank}"`).join(' ')}`;
}
