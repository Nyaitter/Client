import {
    customEmojiFormats,
    customEmojiIds,
    customEmojiPromise,
    customEmojiSet,
    getEmoji,
} from './nyarkdown.js';

export {
    customEmojiFormats,
    customEmojiIds,
    customEmojiPromise,
    customEmojiSet,
    getEmoji,
};

// 絵文字ピッカーは開くときにだけ必要なため、生成の時点で読み込む。
export async function emoji_picker_create(...args) {
    return (await import('./emojiPicker.js')).emoji_picker_create(...args);
}
