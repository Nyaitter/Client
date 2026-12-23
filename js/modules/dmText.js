import { getCachedUser, getCachedUserByHandleId } from './cache.js';
import { ensureMentionedUsersCached } from './posts.js';
import { ensureNyarkDownReady, expandAbbreviatedTags } from './nyarkdown.js';
import { normalizeMentionsWithResolvers } from './mentionText.js';

// DM の送信・編集の前に、送信側で本文を整える。暗号化の前に行うため、
// 暗号化された DM でも平文の DM でも同じ本文が送られる。
// 省略形のタグを広げてから、メンションを番号付きの形へ書き直す。
// 解決できない宛先や取得に失敗したときは、元の本文をそのまま返す。
export async function prepareDmText(content) {
    const source = String(content ?? '');
    if (!source) return source;
    try {
        await ensureNyarkDownReady().catch(() => null);
        const expanded = expandAbbreviatedTags(source);
        await ensureMentionedUsersCached([expanded]);
        return normalizeMentionsWithResolvers(
            expanded,
            (handle) => {
                const id = Number(getCachedUserByHandleId(handle)?.id);
                return Number.isSafeInteger(id) && id > 0 ? id : undefined;
            },
            (id) => getCachedUser(id) != null,
        );
    } catch (_) {
        return source;
    }
}
