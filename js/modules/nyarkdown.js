import { createNyarkDownRenderer } from '../../nap_modules/nyaitter/nyarkdown/dist/index.js';

export {
    findAttachReferences,
    resolveBracketTagName,
    resolveStandaloneTagName,
    createAttachElementRegex,
    attachNyarkDownAnimation,
    observeNyarkDownVisibility,
    countEffectiveCharacters,
} from '../../nap_modules/nyaitter/nyarkdown/dist/index.js';
import { getCurrentUser } from '../state.js';
import { ICONS } from '../icons.js';
import { getCachedUser, getCachedUserByHandleId } from './cache.js';
import { t } from './i18n.js';

// ルート直下絶対パス (/emoji/...) ではなく、このモジュール (js/modules/) からの
// 相対で解決する。プロキシ配下のパス接頭辞を保つ。
const EMOJI_BASE_URL = new URL('../../emoji/', import.meta.url);

export let customEmojiIds = [];
export let customEmojiSet = new Set();
export let customEmojiFormats = new Map();

export const customEmojiPromise = (async () => {
    try {
        const res = await fetch(new URL('list.json', EMOJI_BASE_URL), { credentials: 'same-origin' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const list = await res.json();
        const emojiList = Array.isArray(list) ? list : [];
        customEmojiIds = [
            ...new Set(
                emojiList
                    .map((emoji) => String(emoji?.id || ''))
                    .filter((id) => /^[A-Za-z0-9_-]{1,80}$/.test(id)),
            ),
        ].sort((a, b) => b.length - a.length || a.localeCompare(b));
        customEmojiSet = new Set(customEmojiIds);
        customEmojiFormats = new Map();
        for (const emoji of emojiList) {
            const id = String(emoji?.id || '');
            const ext = String(emoji?.ext || '').toLowerCase();
            if (customEmojiSet.has(id) && /^[a-z0-9]{1,10}$/.test(ext)) {
                customEmojiFormats.set(id, ext);
            }
        }
        return emojiList;
    } catch (error) {
        console.warn('[emoji] Custom emoji list could not be loaded:', error);
        customEmojiIds = [];
        customEmojiSet = new Set();
        customEmojiFormats = new Map();
        return [];
    }
})();

const renderer = createNyarkDownRenderer({
    resolveUserById: (id, userCache) => getCachedUser(id, userCache),
    resolveUserByHandleId: (handleId, userCache) => getCachedUserByHandleId(handleId, userCache),
    getEmojiSetting: () => getCurrentUser()?.settings?.emoji || 'twemoji',
    getCustomEmojiSet: () => customEmojiSet,
    getCustomEmojiFormats: () => customEmojiFormats,
    customEmojiBaseUrl: EMOJI_BASE_URL.href,
    spoilerLabel: () => t('nyarkdown.spoiler_label'),
    alertLabels: () => ({
        note: t('nyarkdown.alert_note'),
        tip: t('nyarkdown.alert_tip'),
        important: t('nyarkdown.alert_important'),
        warning: t('nyarkdown.alert_warning'),
        caution: t('nyarkdown.alert_caution'),
    }),
    copyLabel: () => t('common.copy'),
    copyIcon: ICONS.copy,
});

export function getEmoji(str) {
    return renderer.getEmoji(str);
}

/**
 * NyarkDown本文を安全なHTMLへ変換します。
 *
 * @param {string} text 変換対象の本文
 * @param {Map} userCache メンション解決に利用するユーザーキャッシュ
 * @param {object} options 表示場所ごとの機能設定
 * @returns {string} サニタイズ済みHTML
 */
export function renderNyarkDown(text, userCache = new Map(), options = {}) {
    return renderer.renderNyarkDown(text, { ...options, userCache });
}

export function validateNyarkDown(source) {
    return renderer.validateNyarkDown(source);
}
