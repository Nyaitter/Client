import { ICONS } from '../../icons.js';
import { t } from '../../modules/i18n.js';
import { getCurrentUser, setCurrentUser } from '../../state.js';
import { positionElementRelativeToAnchor } from '../../utils/anchorPosition.js';
import { getSavedHomeGroupTabs } from '../settings/homeTabs.js';
import '../../iconsExtra.js';

function closeFollowingTimelineMenu() {
    document.querySelector('.following-timeline-mode-menu')?.remove();
}

export function openFollowingTimelineMenu(button, { mode, onSelect }) {
    closeFollowingTimelineMenu();
    const menu = document.createElement('div');
    menu.className = 'group-timeline-mode-menu following-timeline-mode-menu';
    const options = [
        { value: 'following', label: t('timeline.tab.following'), icon: 'group' },
        { value: 'friends', label: t('timeline.tab.friends'), icon: 'user_check' },
    ];
    menu.innerHTML = options.map((option) => `<button type="button" class="${option.value === mode ? 'active' : ''}" data-following-mode="${option.value}"><span class="menu-item-icon" aria-hidden="true">${ICONS[option.icon]}</span><span class="menu-item-label">${option.label}</span></button>`).join('');
    document.body.appendChild(menu);
    positionElementRelativeToAnchor(menu, button, { placement: 'bottom-start', gap: 6 });
    menu.querySelectorAll('[data-following-mode]').forEach((item) => item.addEventListener('click', () => {
        closeFollowingTimelineMenu();
        onSelect(item.dataset.followingMode);
    }));
    setTimeout(() => document.addEventListener('click', closeFollowingTimelineMenu, { once: true }), 0);
}

function closeGroupTimelineMenu() {
    document.querySelector('.group-timeline-mode-menu')?.remove();
}

export function openGroupTimelineMenu(button, groupId, { mode, onSelect, onHide }) {
    closeGroupTimelineMenu();
    const menu = document.createElement('div');
    menu.className = 'group-timeline-mode-menu';
    const options = [
        { value: 'all', label: t('timeline.tab.all'), icon: 'home_outline' },
        { value: 'recommended', label: t('timeline.tab.recommended'), icon: 'stars' },
        { value: 'announcements', label: t('timeline.tab.announcements'), icon: 'megaphone' },
    ];
    menu.innerHTML = options.map((option) => `<button type="button" class="${option.value === mode ? 'active' : ''}" data-group-mode="${option.value}"><span class="menu-item-icon" aria-hidden="true">${ICONS[option.icon]}</span><span class="menu-item-label">${option.label}</span></button>`).join('')
        + `<button type="button" class="group-tab-hide-button" data-group-hide><span class="menu-item-icon" aria-hidden="true">${ICONS.trash}</span><span class="menu-item-label">${t('settings.home_tabs.hidden_state')}</span></button>`;
    document.body.appendChild(menu);
    positionElementRelativeToAnchor(menu, button, { placement: 'bottom-start', gap: 6 });
    menu.querySelectorAll('[data-group-mode]').forEach((item) => item.addEventListener('click', () => {
        closeGroupTimelineMenu();
        onSelect(item.dataset.groupMode);
    }));
    menu.querySelector('[data-group-hide]')?.addEventListener('click', () => {
        closeGroupTimelineMenu();
        void hideGroupTimelineTab(groupId, onHide);
    });
    setTimeout(() => document.addEventListener('click', closeGroupTimelineMenu, { once: true }), 0);
}

async function hideGroupTimelineTab(groupId, onHide) {
    const user = getCurrentUser();
    if (!user) return;
    const prefs = getSavedHomeGroupTabs();
    const hidden = prefs.hidden.includes(String(groupId))
        ? prefs.hidden
        : [...prefs.hidden, String(groupId)];
    const sanitized = { order: prefs.order, hidden };
    try {
        localStorage.setItem(`nyaitter_home_group_tabs_${user.id ?? 'guest'}`, JSON.stringify(sanitized));
    } catch (_) {}
    if (!user.settings) user.settings = {};
    user.settings.home_group_tabs = sanitized;
    try {
        const data = await globalThis.NyaitterClientInstance.users.updateProfile({
            settings: { ...user.settings, home_group_tabs: sanitized },
        });
        setCurrentUser({
            ...user,
            settings: { ...(user.settings || {}), ...(data?.settings || {}), home_group_tabs: sanitized },
        });
    } catch (_) {}
    document
        .querySelector(`.group-timeline-tab[data-group-id="${CSS.escape(String(groupId))}"]`)
        ?.remove();
    await onHide();
}
