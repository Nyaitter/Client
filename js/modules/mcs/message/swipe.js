// Pure swipe-gesture rules for message rows.
// Left swipe answers with "reply" (own and received), right swipe answers with
// "edit" only on own, editable messages. No DOM here so it can be unit tested.

export const SWIPE_LOCK_PX = 9;
export const SWIPE_THRESHOLD_PX = 60;
export const SWIPE_MAX_PX = 96;
export const SWIPE_SLOP_RATIO = 1.1;

// 最初の 9px の動きで、横スワイプにするか縦スクロールへ譲るかを決める。
export function swipeIntent(dx, dy) {
    const ax = Math.abs(Number(dx) || 0);
    const ay = Math.abs(Number(dy) || 0);
    if (Math.max(ax, ay) < SWIPE_LOCK_PX) return null;
    return ax > ay * SWIPE_SLOP_RATIO ? 'horizontal' : 'vertical';
}

export function swipeEligibility(message, { meId = null, plaintextReady = false } = {}) {
    if (!message || typeof message !== 'object') return { canReply: false, canEdit: false };
    if (message.type === 'system') return { canReply: false, canEdit: false };
    if (message.deleted || message.deleted_at) return { canReply: false, canEdit: false };
    const own = Number(message.userid) === Number(meId);
    const canEdit = own && !message._optimistic && (!message.e2e || plaintextReady === true);
    return { canReply: true, canEdit };
}

export function swipeActionFor({ dx, own = false, canReply = false, canEdit = false } = {}) {
    if (!Number.isFinite(dx) || dx === 0) return null;
    if (dx < 0) return canReply ? 'reply' : null;
    return own && canEdit ? 'edit' : null;
}

// その向きのドラッグを画面に追従させるか。
// 左は返信できるメッセージ、右は自分の編集できるメッセージだけ。
// 相手のメッセージや編集不可のメッセージへの右スワイプは、抵抗も含めて一切動かさない。
export function swipeTracksDrag({ dx = 0, own = false, canReply = false, canEdit = false } = {}) {
    return swipeActionFor({ dx, own, canReply, canEdit }) !== null;
}

// 指の位置から、行のずらし量・しきい値到達・発火する操作を求める。
export function swipeFeedback({ dx = 0, own = false, canReply = false, canEdit = false } = {}) {
    const side = dx < 0 ? 'left' : 'right';
    const distance = Math.abs(Number(dx) || 0);
    const action = swipeActionFor({ dx, own, canReply, canEdit });
    if (!action) {
        // 追従しない向きはラバーバンドも含めて完全に無視する（動かさない）。
        return { side, action: null, offset: 0, progress: 0, armed: false, ignored: true };
    }
    const offset = Math.min(SWIPE_MAX_PX, distance) * (dx < 0 ? -1 : 1);
    return {
        side,
        action,
        offset,
        progress: Math.min(1, distance / SWIPE_THRESHOLD_PX),
        armed: distance >= SWIPE_THRESHOLD_PX,
        ignored: false,
    };
}

// 指を離したときに発火する操作。しきい値未満なら null（元の位置へ戻るだけ）。
export function settleSwipe(options = {}) {
    const feedback = swipeFeedback(options);
    return feedback.armed ? feedback.action : null;
}
