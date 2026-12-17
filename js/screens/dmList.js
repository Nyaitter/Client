import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { getAllUsersCache, getCurrentUser, getDmUnreadCounts } from '../state.js';
import { t } from '../modules/i18n.js';
import { getDmRoomAvatarHtml } from '../modules/dm.js';
import { dmE2EDecryptMessage } from '../modules/dmCrypto.js';
import { createDmInbox, describeDmRoom, isDmPending } from '../modules/dmRooms.js';
import { watchDmRoomCounts } from '../modules/dmUnread.js';
import { createDmPager } from '../modules/dmPaging.js';
import { getEmoji } from '../modules/format.js';
import { initTabGroup } from '../modules/tabSwipe.js';
import { getScrollRouteKey, saveScrollPosition, restoreScrollPosition } from '../modules/scroll.js';
import { escapeHTML, formatPostTimestamp } from '../utils/helpers.js';

let activeDmListTab = 'inbox';
let tabOwnerId = null;

function formatDmPreviewText(content) {
    const text = String(content || '').replace(/\s+/g, ' ').trim();
    if (!text) return t('dm.new_message_received');
    return text.replace(/@(\d+)/g, (match, id) => {
        const user = getAllUsersCache().get(Number(id));
        return user?.name ? `@${user.name}` : match;
    });
}

function getDmLatestPreview(dm, decryptedPreviewCache) {
    const latest = dm?.latest_message;
    if (!latest) return '';
    if (latest.e2e) {
        const decrypted = decryptedPreviewCache.get(String(latest.id));
        return decrypted ? formatDmPreviewText(decrypted) : t('dm.new_message_received');
    }
    return formatDmPreviewText(latest.content);
}

// 暗号化メッセージのプレビューを復号して一覧へ反映する。
// 会話鍵は dmCrypto 側でキャッシュされるため、同じ会話で取得を繰り返さない。
async function fillEncryptedDmPreviews(dms, listItemsWrapper, decryptedPreviewCache, isCurrent) {
    const currentUserId = getCurrentUser()?.id;
    if (currentUserId == null) return;
    const targets = dms.filter((dm) => (
        dm?.latest_message?.e2e
        && typeof dm.latest_message.e2e === 'object'
        && !decryptedPreviewCache.has(String(dm.latest_message.id))
    ));
    await Promise.all(targets.map(async (dm) => {
        const latest = dm.latest_message;
        const decrypted = await dmE2EDecryptMessage(dm.id, latest, currentUserId)
            .catch(() => null);
        if (decrypted == null || !isCurrent()) return;
        if (decryptedPreviewCache.size >= 500) decryptedPreviewCache.clear();
        decryptedPreviewCache.set(String(latest.id), decrypted);
        const item = listItemsWrapper.querySelector(
            `.dm-list-item[data-dm-id="${CSS.escape(String(dm.id))}"] .dm-list-item-preview`,
        );
        if (item) item.textContent = formatDmPreviewText(decrypted);
    }));
}

function renderDmListItem(dm, unreadCount, decryptedPreviewCache) {
    const { title, subtitle, otherUsers } = describeDmRoom(dm);
    const avatarHtml = getDmRoomAvatarHtml(dm, otherUsers, getCurrentUser());

    const description = isDmPending(dm)
        ? (subtitle ? `${subtitle} · ${t('dm.request_suffix')}` : t('dm.request'))
        : subtitle;

    const dmIdStr = escapeHTML(String(dm.id));
    const titleEscaped = getEmoji(escapeHTML(title || t('dm.fallback_title')));
    const latestPreview = getDmLatestPreview(dm, decryptedPreviewCache);
    const latestTime = dm?.latest_message?.created_at
        ? formatPostTimestamp({ created_at: dm.latest_message.created_at })
        : '';

    return `
        <article class="dm-list-item nui-list-item ${unreadCount > 0 ? 'is-unread' : ''}" data-nui="list-item" data-dm-id="${dmIdStr}">
            <a class="dm-list-item-link" href="#dm/${encodeURIComponent(String(dm.id))}">
                <div class="dm-list-item-avatar-wrap">
                    ${avatarHtml}
                    ${unreadCount > 0 ? `<span class="dm-avatar-unread-badge">${unreadCount}</span>` : ''}
                </div>
                <div class="dm-list-item-main nui-list-copy">
                    <div class="dm-list-item-header">
                        <span class="dm-list-item-title nui-list-title">${titleEscaped}</span>
                        ${latestTime ? `<span class="dm-list-item-time nui-list-meta">${escapeHTML(latestTime)}</span>` : ''}
                    </div>
                    ${description ? `<div class="dm-list-item-sub nui-list-meta">${escapeHTML(description)}</div>` : ''}
                    ${latestPreview ? `<div class="dm-list-item-preview nui-list-meta">${escapeHTML(latestPreview)}</div>` : ''}
                </div>
            </a>
            <button type="button" class="dm-manage-btn" title="${t('dm.manage')}" aria-label="${t('dm.manage')}" data-action="open-dm-manage" data-dm-id="${dmIdStr}">${ICONS.more}</button>
        </article>
    `;
}

export function renderListHeader() {
    DOM.pageHeaderMain.innerHTML = `
        <div class="header-with-action-button">
            <h2 id="page-title">${t('nav.dm')}</h2>
            <button type="button" class="header-action-btn nui-button-secondary" data-nui="button-secondary" data-action="open-create-dm">${t('dm.new_short')}</button>
        </div>`;
}

function renderListShell(content, activeTab) {
    if (!content) return;
    content.innerHTML = `
        <div class="dm-tabs-container nui-tabs" data-nui="tabs">
            <button type="button" class="dm-tab-button nui-tab ${activeTab === 'inbox' ? 'active is-active' : ''}" data-dm-tab="inbox">
                <span>${t('nav.dm')}</span>
            </button>
            <button type="button" class="dm-tab-button nui-tab ${activeTab === 'requests' ? 'active is-active' : ''}" data-dm-tab="requests">
                <span>${t('dm.tab_requests')}</span>
                <span class="dm-tab-badge hidden" id="dm-request-tab-badge">0</span>
            </button>
        </div>
        <div id="dm-list-container" class="dm-list-container">
            <div id="dm-list-items-wrapper" class="dm-list-items-wrapper nui-list nui-list--flush" data-nui="list"></div>
        </div>`;
}

export async function showDmList(content, keyState, { signal, isCurrent }, refresh) {
    if (tabOwnerId !== getCurrentUser().id) activeDmListTab = 'inbox';
    tabOwnerId = getCurrentUser().id;
    renderListHeader();
    renderListShell(content, activeDmListTab);
    const tabs = content.querySelector('.dm-tabs-container');
    const badge = content.querySelector('#dm-request-tab-badge');
    const wrapper = content.querySelector('#dm-list-items-wrapper');
    const inbox = createDmInbox(keyState, isCurrent);
    const decryptedPreviewCache = new Map();

    watchDmRoomCounts({ signal, isCurrent }, (counts) => {
        for (const row of wrapper.querySelectorAll('.dm-list-item')) {
            const count = counts.get(row.dataset.dmId) || 0;
            row.classList.toggle('is-unread', count > 0);
            let badge = row.querySelector('.dm-avatar-unread-badge');
            if (!count) {
                badge?.remove();
                continue;
            }
            if (!badge) {
                badge = document.createElement('span');
                badge.className = 'dm-avatar-unread-badge';
                row.querySelector('.dm-list-item-avatar-wrap').append(badge);
            }
            badge.textContent = String(count);
        }
    });

    function appendRooms(items, marker) {
        const visible = items.filter((room) => isDmPending(room) === (activeDmListTab === 'requests'));
        if (visible.length) {
            const html = visible.map((room) => renderDmListItem(room, getDmUnreadCounts().get(String(room.id)), decryptedPreviewCache)).join('');
            marker.insertAdjacentHTML('beforebegin', html);
            void fillEncryptedDmPreviews(visible, wrapper, decryptedPreviewCache, isCurrent);
        }
        if (!inbox.hasMore && !wrapper.querySelector('.dm-list-item')) {
            const isInbox = activeDmListTab === 'inbox';
            marker.insertAdjacentHTML('beforebegin', `
                <div class="dm-empty-state nui-empty-text">
                    <p class="settings-help-text nui-help-text">${t(isInbox ? 'dm.empty' : 'dm.no_requests')}</p>
                    ${isInbox ? `<button type="button" class="settings-primary-button dm-empty-create-btn nui-button" data-nui="button" data-action="open-create-dm">${t('dm.new')}</button>` : ''}
                </div>`);
        }
    }

    async function load(marker) {
        const page = await inbox.loadNextPage();
        if (!page || !isCurrent()) return 'done';
        badge.textContent = String(page.requestCount);
        badge.classList.toggle('hidden', !page.requestCount);
        appendRooms(page.fresh, marker);
        if (page.first) restoreScrollPosition(getScrollRouteKey('#dm', activeDmListTab));
        if (!inbox.hasMore) return 'done';
        // 全件が重複した時は自動取得を止め、手動で先へ進める。
        return page.fresh.length ? 'ready' : 'manual';
    }

    const pager = createDmPager(wrapper, { signal, isCurrent, label: t('post.show_more'), load });
    const tabGroup = initTabGroup({
        container: tabs,
        tabSelector: '.dm-tab-button',
        contentContainer: wrapper,
        getTabKey: (btn) => btn.dataset.dmTab,
        onTabChange: (tab) => {
            if (!isCurrent() || tab === activeDmListTab) return;
            saveScrollPosition(getScrollRouteKey('#dm', activeDmListTab));
            activeDmListTab = tab;
            tabs.querySelectorAll('.dm-tab-button').forEach((btn) => {
                btn.classList.toggle('is-active', btn.dataset.dmTab === tab);
            });
            wrapper.replaceChildren(pager.marker);
            appendRooms(inbox.rooms, pager.marker);
            if (!inbox.hasMore) pager.marker.remove();
            restoreScrollPosition(getScrollRouteKey('#dm', tab));
        },
        onRefresh: async () => {
            if (!isCurrent()) return;
            inbox.invalidate();
            await refresh();
        },
    });
    signal.addEventListener('abort', () => tabGroup.destroy(), { once: true });
    await pager.next();
}
