import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const root = new URL('..', import.meta.url).pathname;
const swipe = await import(pathToFileURL(join(root, 'js/modules/mcs/message/swipe.js')).href);

test('最初の 9px は縦横どちらにも決めず、縦優勢ならスクロールへ譲る', () => {
    assert.equal(swipe.SWIPE_LOCK_PX, 9);
    assert.equal(swipe.swipeIntent(4, 3), null);
    assert.equal(swipe.swipeIntent(8, 0), null);
    assert.equal(swipe.swipeIntent(12, 2), 'horizontal');
    assert.equal(swipe.swipeIntent(-14, 5), 'horizontal');
    assert.equal(swipe.swipeIntent(2, 12), 'vertical');
    assert.equal(swipe.swipeIntent(9, 9), 'vertical');
    assert.equal(swipe.swipeIntent(10, 10), 'vertical');
    assert.equal(swipe.swipeIntent(10, 8), 'horizontal');
});

test('左スワイプは相手・自分の両方で返信、右スワイプは自分のみ編集', () => {
    assert.equal(swipe.swipeActionFor({ dx: -80, own: false, canReply: true, canEdit: false }), 'reply');
    assert.equal(swipe.swipeActionFor({ dx: -80, own: true, canReply: true, canEdit: true }), 'reply');
    assert.equal(swipe.swipeActionFor({ dx: 80, own: true, canReply: true, canEdit: true }), 'edit');
    assert.equal(swipe.swipeActionFor({ dx: 80, own: false, canReply: true, canEdit: false }), null);
    assert.equal(swipe.swipeActionFor({ dx: 80, own: true, canReply: true, canEdit: false }), null);
    assert.equal(swipe.swipeActionFor({ dx: 0, own: true, canReply: true, canEdit: true }), null);
});

test('しきい値 60px を超えたときだけ発火し、未満は元に戻るだけ', () => {
    assert.equal(swipe.SWIPE_THRESHOLD_PX, 60);
    const base = { own: true, canReply: true, canEdit: true };
    assert.equal(swipe.settleSwipe({ ...base, dx: -59 }), null);
    assert.equal(swipe.settleSwipe({ ...base, dx: -60 }), 'reply');
    assert.equal(swipe.settleSwipe({ ...base, dx: 60 }), 'edit');
    assert.equal(swipe.settleSwipe({ ...base, dx: 59 }), null);
    const small = swipe.swipeFeedback({ ...base, dx: -30 });
    assert.equal(small.armed, false);
    assert.equal(small.offset, -30);
    assert.equal(small.progress, 0.5);
    const large = swipe.swipeFeedback({ ...base, dx: -120 });
    assert.equal(large.armed, true);
    assert.equal(large.offset, -swipe.SWIPE_MAX_PX);
    assert.equal(large.action, 'reply');
    // 相手の右スワイプは発火せず、少しだけ抵抗して動く。
    const blocked = swipe.swipeFeedback({ dx: 120, own: false, canReply: true, canEdit: false });
    assert.equal(blocked.action, null);
    assert.equal(blocked.armed, false);
    assert.ok(blocked.offset > 0 && blocked.offset < 30);
});

test('system・削除済み・編集中・復号失敗メッセージでは発火しない', () => {
    const me = 1;
    assert.deepEqual(swipe.swipeEligibility({ type: 'system', userid: 2 }, { meId: me }), { canReply: false, canEdit: false });
    assert.deepEqual(swipe.swipeEligibility({ type: 'user', userid: 2, deleted: true }, { meId: me }), { canReply: false, canEdit: false });
    assert.deepEqual(swipe.swipeEligibility({ type: 'user', userid: 2, deleted_at: 'x' }, { meId: me }), { canReply: false, canEdit: false });
    assert.deepEqual(swipe.swipeEligibility({ type: 'user', userid: 2 }, { meId: me }), { canReply: true, canEdit: false });
    assert.deepEqual(swipe.swipeEligibility({ type: 'user', userid: 1, _optimistic: true }, { meId: me }), { canReply: true, canEdit: false });
    assert.deepEqual(swipe.swipeEligibility({ type: 'user', userid: 1, e2e: true, _plaintext: null }, { meId: me, plaintextReady: false }), { canReply: true, canEdit: false });
    assert.deepEqual(swipe.swipeEligibility({ type: 'user', userid: 1, e2e: true }, { meId: me, plaintextReady: true }), { canReply: true, canEdit: true });
    assert.deepEqual(swipe.swipeEligibility(null, { meId: me }), { canReply: false, canEdit: false });
});
