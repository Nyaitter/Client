// コミュニティノートの評価パネルで使う判定と入力の組み立て。

export const NOTE_RATING_MAX_REASONS = 3;

function positiveId(value) {
    const id = Number(value);
    return Number.isFinite(id) && id > 0 ? id : null;
}

export function resolveNoteAuthorId(note) {
    return positiveId(note?.userId ?? note?.user_id ?? note?.userid ?? note?.author?.id);
}

export function resolvePostAuthorId(post) {
    return positiveId(post?.author?.id ?? post?.user_id ?? post?.userId ?? post?.userid);
}

export function getNoteRatingEligibility({ currentUser, note, post } = {}) {
    const currentUserId = positiveId(currentUser?.id);
    const noteAuthorId = resolveNoteAuthorId(note);
    const postAuthorId = resolvePostAuthorId(post);
    const isOwnNote = currentUserId !== null && noteAuthorId !== null && currentUserId === noteAuthorId;
    const isPostAuthor = currentUserId !== null && postAuthorId !== null && currentUserId === postAuthorId;
    return {
        canRate: currentUserId !== null && !isOwnNote && !isPostAuthor,
        isOwnNote,
        isPostAuthor,
    };
}

export function splitNoteReasonTags(tags) {
    const list = Array.isArray(tags) ? tags : [];
    const byOrder = (a, b) => (Number(a?.sortOrder) || 0) - (Number(b?.sortOrder) || 0);
    const pick = (side) => list
        .filter((tag) => String(tag?.side) === side && String(tag?.code ?? '').trim() !== '')
        .slice()
        .sort(byOrder);
    return {
        positive: pick('positive'),
        negative: pick('negative'),
    };
}

export function buildNoteRatingPayload(helpful, reasonCodes) {
    const codes = [...new Set(
        (Array.isArray(reasonCodes) ? reasonCodes : [])
            .map((code) => String(code ?? '').trim())
            .filter(Boolean),
    )].slice(0, NOTE_RATING_MAX_REASONS);
    return {
        helpful: helpful === true,
        ...(codes.length > 0 ? { reasons: codes } : {}),
    };
}

export function getNoteRatingSubmitLabelKey(selectedCount) {
    return Number(selectedCount) > 0
        ? 'post.note_rate_with_reason'
        : 'post.note_rate_without_reason';
}
