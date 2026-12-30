import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveDmRoomAvatar, renderDmRoomAvatar, dmRoomIdentityPatch } from '../js/modules/mcs/message/roomAvatar.js';
import { threadListSignature } from '../js/modules/mcs/message/model.js';

const me = { id: 1, name: 'Me', icon_data: '/avatars/me.png' };
const users = new Map([me, { id: 2, name: 'Two', icon_data: '/avatars/two.png' },
    { id: 3, name: 'Three', icon_data: '/avatars/three.png' }, { id: 4, name: 'Four', icon_data: '/avatars/four.png' }].map(u => [u.id, u]));
const getUser = id => users.get(id);
const room = { member: [1, 2, 3, 4], icon_member_ids: [3, 2, 4] };

test('room icon uses exactly the server-ranked other members across surfaces', () => {
    const avatar = resolveDmRoomAvatar(room, me, getUser);
    assert.deepEqual(avatar.urls, ['/avatars/three.png', '/avatars/two.png', '/avatars/four.png']);
    const html = renderDmRoomAvatar(avatar);
    assert.match(html, /dm-composite-main.*three.png/);
    assert.match(html, /dm-composite-sub-center.*two.png/);
    assert.match(html, /dm-composite-sub-right.*four.png/);
    assert.doesNotMatch(html, /me.png/);
    assert.notEqual(threadListSignature({ avatar }), threadListSignature({ avatar: resolveDmRoomAvatar({ ...room, icon_member_ids: [2, 3, 4] }, me, getUser) }));
});

test('custom icon overrides rank; invalid and removed icons fall back safely', () => {
    const prior = globalThis.NyaitterClientConfig;
    globalThis.NyaitterClientConfig = { userFileUrl: key => key === 'stored-icon' ? '/files/room-icon.png' : '' };
    try {
        assert.deepEqual(resolveDmRoomAvatar({ ...room, icon_data: 'stored-icon' }, me, getUser).urls, ['/files/room-icon.png']);
        for (const icon_data of ['javascript:alert(1)', '<img onerror=alert(1)>', null, '']) {
            assert.deepEqual(resolveDmRoomAvatar({ ...room, icon_data }, me, getUser).urls, ['/avatars/three.png', '/avatars/two.png', '/avatars/four.png']);
        }
    } finally { globalThis.NyaitterClientConfig = prior; }
});

test('direct, self, partial-cache, and obsolete ranked-member states have deterministic icons', () => {
    assert.deepEqual(resolveDmRoomAvatar({ member: [1, 2] }, me, getUser).urls, ['/avatars/two.png']);
    assert.deepEqual(resolveDmRoomAvatar({ member: [1] }, me, getUser).urls, ['/avatars/me.png']);
    assert.deepEqual(resolveDmRoomAvatar({ ...room, member: [1, 2, 4], icon_member_ids: [3, 1, 4, 2, 4] }, me, getUser).urls, ['/avatars/four.png', '/avatars/two.png']);
    const partial = resolveDmRoomAvatar(room, me, id => id === 3 ? null : getUser(id));
    assert.equal(partial.urls.length, 3);
    assert.equal(partial.urls[1], '/avatars/two.png');
    assert.equal(partial.urls[2], '/avatars/four.png');
    assert.deepEqual(dmRoomIdentityPatch({ ...room, icon_data: null, post: [1], unread_count: 1 }), { member: room.member, icon_data: null, icon_member_ids: room.icon_member_ids });
});
