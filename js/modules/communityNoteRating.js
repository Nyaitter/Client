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

// 選んだ理由の内訳から helpful を決める。
// positive が多い → true、negative が多い → false。
// 未選択 (empty) と同数 (tie) は helpful を決めない。
export function getNoteRatingVerdict(selectedCodes, tags) {
    const sideByCode = new Map();
    for (const tag of Array.isArray(tags) ? tags : []) {
        const code = String(tag?.code ?? '').trim();
        if (code) sideByCode.set(code, String(tag?.side ?? ''));
    }
    const source = selectedCodes instanceof Set || Array.isArray(selectedCodes) ? [...selectedCodes] : [];
    const codes = [...new Set(
        source
            .map((code) => String(code ?? '').trim())
            .filter(Boolean),
    )].slice(0, NOTE_RATING_MAX_REASONS);
    let positiveCount = 0;
    let negativeCount = 0;
    for (const code of codes) {
        const side = sideByCode.get(code);
        if (side === 'positive') positiveCount += 1;
        else if (side === 'negative') negativeCount += 1;
    }
    if (positiveCount === 0 && negativeCount === 0) {
        return { status: 'empty', helpful: null, positiveCount, negativeCount };
    }
    if (positiveCount === negativeCount) {
        return { status: 'tie', helpful: null, positiveCount, negativeCount };
    }
    return {
        status: 'ready',
        helpful: positiveCount > negativeCount,
        positiveCount,
        negativeCount,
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
