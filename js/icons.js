import logoSvg from './logoAsset.js';

export const svgIcon = (body, strokeWidth = 2, ariaHidden = false) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${ariaHidden ? ' aria-hidden="true"' : ''}>${body}</svg>`;
export const filledSvgIcon = (body) => `<svg viewBox="0 0 24 24">${body}</svg>`;

export function renderNyaitterLogo(placement) {
    const logo = logoSvg.replaceAll('ny-sh-', `ny-${placement}-sh-`).replaceAll('ny-clip', `ny-${placement}-clip`);
    return `<span class="nyaitter-logo-image" role="img" aria-label="Nyaitter">${logo}</span>`;
}

export const ICONS = {
    home: filledSvgIcon(`<path d="M21 9V20C21 20.5304 20.7891 21.039 20.4141 21.4141C20.039 21.7891 19.5304 22 19 22H15V12H9V22H5C4.46957 22 3.96101 21.7891 3.58594 21.4141C3.21086 21.039 3 20.5304 3 20V9L12 2L21 9Z"></path>`),
    dm: filledSvgIcon(`<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline>`),
    inbox: svgIcon(`<path d="M22 12h-6l-2 3h-4l-2-3H2"></path><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path>`, 2, true),
    send: filledSvgIcon(`<path d="M2 21l21-9L2 3v7l15 2-15 2v7Z"></path>`),
    explore: filledSvgIcon(`<circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line>`),
    notifications: filledSvgIcon(`<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path>`),
    likes: filledSvgIcon(`<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>`),
    stars: svgIcon(`<path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>`, 2, true),
    badge: svgIcon(`<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>`),
    profile: filledSvgIcon(`<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle>`),
    group: svgIcon(`<path d="M15 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M21 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path>`, 2, true),
    schedule: svgIcon(`<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 10h18"/><path d="M12 13v4l3 1"/>`, 2, true),
    check: svgIcon(`<polyline points="20 6 9 17 4 12"/>`, 2, true),
    settings: filledSvgIcon(`<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0-.33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0 .33 1.82V12a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path><circle cx="12" cy="12" r="3"></circle>`),
    attachment: svgIcon(`<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path>`),
    back: svgIcon(`<line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline>`),
    arrowUp: svgIcon(`<line x1="12" y1="19" x2="12" y2="5"></line><polyline points="5 12 12 5 19 12"></polyline>`, 2, true),
    copy: svgIcon(`<rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>`),
    repost: svgIcon(`<path d="M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3"></path>`),
    pin: svgIcon(`<path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17z"></path><line x1="12" y1="17" x2="12" y2="22"></line>`),
    emoji: svgIcon(`<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>`, 2, true),
    hub: svgIcon(`<path d="M4.2 1.4 H19.8 A2 2 0 0 1 21.8 3.4 V7.6 A2 2 0 0 1 19.8 9.6 H4.9 L2.2 12.3 V3.4 A2 2 0 0 1 4.2 1.4 Z"/><path d="M4.2 14.4 H19.1 L21.8 11.7 V20.6 A2 2 0 0 1 19.8 22.6 H4.2 A2 2 0 0 1 2.2 20.6 V16.4 A2 2 0 0 1 4.2 14.4 Z"/><g transform="translate(9.1 3.05) scale(0.33847)"><g transform="translate(-231.43107 -172.76144)" fill="none" stroke="currentColor" stroke-width="3.55" stroke-linejoin="round"><path d="M239.94712,186.81929c-0.0507,0.41926 -0.49531,0.41927 -0.49531,0.41927c-3.96787,0 -8.01249,-0.68535 -8.02074,-5.61285c0.17538,-2.64023 1.74956,-4.43331 2.70713,-6.82761c0.16542,-0.41362 0.45628,-1.91295 0.94891,-2.02221c1.10065,-0.2441 2.66273,2.67451 2.86873,3.4552c0.31374,0.81649 3.15293,0.99792 3.94628,0.24025c0.52177,-0.4983 0.89896,-3.42207 1.84402,-3.42151c1.12146,0.00067 2.30001,2.5981 2.70772,3.35984c0.28978,1.21395 1.21609,1.24536 1.72418,2.54303c1.5838,4.04503 -1.95067,5.61523 -5.12606,6.89251c-1.04106,0.43359 -1.98213,0.90597 -3.10486,0.97409z"/></g></g><g fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5.6" y="16.6" width="6" height="1.8" rx="0.8"/><rect x="5.6" y="18.9" width="6" height="1.8" rx="0.8"/><rect x="12.4" y="16.6" width="6" height="4.1" rx="0.8"/></g>`, 2.4, true),
    mask: svgIcon(`<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>`, 2, true),
    lock: svgIcon(`<path d="M6 10h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2ZM8 10V7a4 4 0 0 1 8 0v3"/>`),
    eyeOff: svgIcon(`<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12ZM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0M4 4l16 16"/>`, 2, true),
    megaphone: svgIcon(`<path d="M3 10v4a1 1 0 0 0 1 1h3l10 4V5L7 9H4a1 1 0 0 0-1 1z"/><path d="M17 9c1.6.7 3 1.7 4 3-1 1.3-2.4 2.3-4 3"/><path d="m7 15 1.6 5H6.5a1.5 1.5 0 0 1-1.4-1L4 15"/>`, 2, true),
    reply_control: svgIcon(`<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path>`),
    poll: svgIcon(`<path d="M4 12h2a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1ZM11 4h2a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM18 8h2a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"></path>`),
    lists: svgIcon(`<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1.2" fill="currentColor" stroke="none"/>`, 2, true),
    analytics: svgIcon(`<path d="M4 19V5"/><path d="M4 19h16"/><path d="M7 15l4-5 3 3 5-7"/>`, 2, true),
    article: svgIcon(`<path d="M7 3h8l4 4v14H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M15 3v5h5"/><path d="M9 13h6M9 17h4"/>`, 2, true),
    folder: svgIcon(`<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>`, 2, true),
};

const MENU_ICON_KEYS = {
    'share-btn': 'share', 'activity-btn': 'activity', 'dislike-btn': 'dislike',
    'community-note-menu-btn': 'book',
    'follow-menu-btn': 'follow', 'mute-menu-btn': 'mute', 'block-menu-btn': 'block', 'report-btn': 'report',
    'moderate-btn': 'shield',
    'edit-btn': 'edit', 'shadow-btn': 'search_off', 'freeze-btn': 'freeze',
    'delete-btn': 'trash', 'pin-btn': 'pin',
    'reply-control-menu-btn': 'reply_control', 'edit-dm-msg-btn': 'edit',
    'delete-dm-msg-btn': 'trash', 'report-dm-message-btn': 'report',
    'verify-btn': 'verify', 'notice-btn': 'notice', 'repost-btn': 'repost', 'quote-btn': 'quote',
};

// 同じアイコンを何度も HTML として解釈せず、解釈済みの要素を複製する。
const iconTemplates = new Map();
export function createIconElement(name) {
    let template = iconTemplates.get(name);
    if (!template) {
        const holder = document.createElement('template');
        holder.innerHTML = ICONS[name] || '';
        template = holder.content.firstChild;
        iconTemplates.set(name, template);
    }
    return template ? template.cloneNode(true) : document.createTextNode('');
}

export function decorateMenuButtons(menu) {
    if (!menu) return;
    menu.querySelectorAll(':scope > button').forEach((button) => {
        if (button.dataset.menuIconApplied === 'true' || button.classList.contains('profile-notify-menu-item')) return;
        const className = Object.keys(MENU_ICON_KEYS).find((name) => button.classList.contains(name));
        if (!className) return;
        const label = button.textContent;
        button.replaceChildren();
        const icon = document.createElement('span');
        icon.className = 'menu-item-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.appendChild(createIconElement(MENU_ICON_KEYS[className]));
        const text = document.createElement('span');
        text.className = 'menu-item-label';
        text.textContent = label;
        button.append(icon, text);
        button.dataset.menuIconApplied = 'true';
    });
}
