import { showLoadingStatus } from '../../../utils/loadingIndicator.js';
import { t } from '../../i18n.js';
import { getCurrentUser, getAllUsersCache, getDmUnreadCounts } from '../../../state.js';
import { cacheUsers } from '../../cache.js';
import { renderNyarkDown } from '../../nyarkdown.js';
import { getDmKeyState } from '../../dmCrypto.js';
import { renderDmKeyCode } from '../../dmKeyCode.js';
import { handleAcceptDmRequest, handleDeclineDmRequest } from '../../dm.js';
import { updateNavAndSidebars } from '../../sidebar.js';
import { applyThreadRead, dmUnreadRevision, watchDmRoomCounts } from '../../dmUnread.js';
import { observeKeyboardInset } from '../../dockKeyboard.js';
import { showAppConfirm, showToast } from '../../../utils/helpers.js';
import { createMessageApi } from './api.js';
import { subscribeDmEvents } from './bridge.js';
import { mountThread } from './threadView.js';
import { subscribeDmRoomIdentity } from './roomAvatar.js';

// The normal conversation surface, mounted inside the active call only.
export function mountCallConversation(host, { dmId, headerEl, onUnread, onClose } = {}) {
    const user = getCurrentUser();
    const client = globalThis.NyaitterClientInstance;
    const roomId = String(dmId);
    const hash = window.location.hash;
    const lifetime = new AbortController();
    const isOwner = () => user != null && getCurrentUser()?.id === user.id && globalThis.NyaitterClientInstance === client;
    const isCurrent = () => !lifetime.signal.aborted && isOwner() && host.isConnected && window.location.hash === hash
        && document.body.dataset.activeScreen === 'call-screen';
    observeKeyboardInset(host.closest('.call-panel'), '--call-message-keyboard-inset', lifetime.signal);
    const api = createMessageApi();
    let visible = false;
    let thread = null;
    let checking = false;
    let keyGate = false;
    let keyGeneration = 0;
    const getUser = id => getAllUsersCache().get(Number(id)) || null;
    const setUnread = count => {
        if (!isCurrent()) return;
        const unread = Math.max(0, Number(count) || 0);
        thread?.setUnread(unread);
        onUnread?.(unread);
    };
    const receive = event => {
        if (!isCurrent()) return;
        if (event.type === 'dm_reconnected') {
            if (visible) void thread?.reconnect();
            else reconnectNeeded = true;
            return;
        }
        if (String(event.dm_id) !== roomId) return;
        if (event.sender) cacheUsers([event.sender]);
        if (event.type === 'dm_unread_count' && event.room_unread_count != null) setUnread(event.room_unread_count);
        thread?.applyRealtime(event);
    };
    let reconnectNeeded = false;
    const unsubscribe = subscribeDmEvents(receive);
    const unsubscribeIdentity = subscribeDmRoomIdentity(room => { if (isCurrent()) thread?.updateRoomIdentity(room); });
    watchDmRoomCounts({ signal: lifetime.signal, isCurrent, initial: !getDmUnreadCounts().has(roomId) }, counts => setUnread(counts.get(roomId) || 0));
    setUnread(getDmUnreadCounts().get(roomId) || 0);

    async function boot() {
        if (!visible || !isCurrent() || checking || keyGate || thread) return;
        checking = true;
        const status = document.createElement('p');
        status.className = 'nui-empty-text';
        status.setAttribute('role', 'status');
        showLoadingStatus(status);
        host.replaceChildren(status);
        let keyState = 'unlock';
        try { keyState = await getDmKeyState(user.id); }
        catch (error) { console.warn('[mcs-message] key state check failed', error); }
        checking = false;
        if (!visible || !isCurrent()) return;
        if (['setup', 'unlock', 'locked'].includes(keyState)) {
            keyGate = true;
            const generation = ++keyGeneration;
            renderDmKeyCode(host, {
                mode: keyState,
                onDone: () => {
                    if (!isCurrent() || generation !== keyGeneration) return;
                    keyGate = false;
                    void boot();
                },
                onCancel: () => onClose?.(),
            });
            return;
        }
        const revision = dmUnreadRevision();
        thread = mountThread(host, {
            dmId: roomId, currentUser: user, getUser, api, headerEl,
            embeddedInCall: true, isCurrent,
            renderMarkdown: text => renderNyarkDown(text, getAllUsersCache(), { allowMarkdown: true }),
            handlers: {
                onToast: message => { if (isCurrent() && message) showToast(message); },
                onConfirm: message => showAppConfirm(message),
                onAccept: async id => handleAcceptDmRequest(id, async () => { if (isCurrent()) await thread?.reconnect(); }),
                onDecline: async id => handleDeclineDmRequest(id, () => { if (isCurrent()) onClose?.(); }),
                onRead: (id, count) => {
                    if (!isCurrent()) return;
                    applyThreadRead(id, count);
                    onUnread?.(count);
                    void updateNavAndSidebars();
                },
                onMeta: meta => {
                    if (isCurrent() && revision === dmUnreadRevision()) {
                        const count = Math.max(0, Number(meta.unread_count) || 0);
                        getDmUnreadCounts().set(roomId, count);
                        onUnread?.(count);
                    }
                },
            },
        });
        thread.setVisible(visible);
    }
    const destroy = () => {
        if (lifetime.signal.aborted) return;
        lifetime.abort();
        ++keyGeneration;
        unsubscribe();
        unsubscribeIdentity();
        thread?.destroy({ allowNetworkCleanup: isOwner() });
        thread = null;
        host.replaceChildren();
        headerEl?.replaceChildren();
    };
    document.addEventListener('current-user-change', () => { if (!isOwner()) destroy(); }, { signal: lifetime.signal });
    return {
        setVisible(show) {
            if (!isCurrent()) return;
            visible = Boolean(show);
            thread?.setVisible(visible);
            if (!visible && keyGate) { keyGate = false; ++keyGeneration; host.replaceChildren(); }
            if (visible) {
                if (reconnectNeeded && thread) {
                    reconnectNeeded = false;
                    void thread.reconnect();
                }
                void boot();
            }
        },
        destroy,
    };
}
