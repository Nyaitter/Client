// Unicode 絵文字と絵文字ショートコードの検出。Twemoji / Emoji One の変換は
// 本文の高速描画では行わないため、変換が要る本文かどうかをここで判定する。
export const UNICODE_EMOJI_PATTERN = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/u;
export const EMOJI_SHORTCODE_PATTERN = /:[a-zA-Z0-9_+]+:/;

/**
 * 本文を絵文字レンダラー（Twemoji / Emoji One 変換を含む通常の解釈）へ
 * 回す必要があるかを返す。OS標準の絵文字表示（'default'）では変換しない。
 *
 * @param {string} text 変換対象の本文
 * @param {string} [setting] ユーザー設定の絵文字種別（未設定は 'twemoji'）
 * @returns {boolean}
 */
export function needsEmojiRenderer(text, setting = 'twemoji') {
    if (typeof text !== 'string' || !text) return false;
    const emojiSetting = setting || 'twemoji';
    if (emojiSetting === 'default') return false;
    if (UNICODE_EMOJI_PATTERN.test(text)) return true;
    return emojiSetting === 'emojione' && EMOJI_SHORTCODE_PATTERN.test(text);
}
