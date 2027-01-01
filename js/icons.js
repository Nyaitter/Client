import logoSvg from './logoAsset.js';

const STROKE = 1.9;

export const svgIcon = (body, strokeWidth = STROKE, ariaHidden = false) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${ariaHidden ? ' aria-hidden="true"' : ''}>${body}</svg>`;
export const filledSvgIcon = (body) =>
    `<svg viewBox="0 0 24 24" fill="currentColor" data-filled="true">${body}</svg>`;

export function renderNyaitterLogo(placement) {
    const logo = logoSvg.replaceAll('ny-clip-', `ny-${placement}-clip-`);
    return `<span class="nyaitter-logo-image" role="img" aria-label="Nyaitter">${logo}</span>`;
}

const GEAR = 'M9.94 3.59Q9.85 2.69 10.75 2.69L13.25 2.69Q14.15 2.69 14.06 3.59L13.98 4.31Q13.89 5.21 14.67 5.66L16.16 6.52Q16.94 6.97 17.67 6.44L18.26 6.01Q18.98 5.49 19.43 6.27L20.68 8.43Q21.13 9.21 20.31 9.58L19.65 9.87Q18.83 10.24 18.83 11.14L18.83 12.86Q18.83 13.76 19.65 14.13L20.31 14.42Q21.13 14.79 20.68 15.57L19.43 17.73Q18.98 18.51 18.26 17.99L17.67 17.56Q16.94 17.03 16.16 17.48L14.67 18.34Q13.89 18.79 13.98 19.69L14.06 20.41Q14.15 21.31 13.25 21.31L10.75 21.31Q9.85 21.31 9.94 20.41L10.02 19.69Q10.11 18.79 9.33 18.34L7.84 17.48Q7.06 17.03 6.33 17.56L5.74 17.99Q5.02 18.51 4.57 17.73L3.32 15.57Q2.87 14.79 3.69 14.42L4.35 14.13Q5.17 13.76 5.17 12.86L5.17 11.14Q5.17 10.24 4.35 9.87L3.69 9.58Q2.87 9.21 3.32 8.43L4.57 6.27Q5.02 5.49 5.74 6.01L6.33 6.44Q7.06 6.97 7.84 6.52L9.33 5.66Q10.11 5.21 10.02 4.31Z';

const BADGE_GLYPH = `<g transform="translate(0 1.55)"><path d="M12 3.2 14.35 8l5.25.76-3.8 3.7.9 5.24L12 15.3 7.3 17.7l.9-5.24-3.8-3.7L9.65 8z"/></g>`;

export const ICONS = {
    home: svgIcon(`<g transform="translate(0 -0.2)"><path d="M4.2 10.6 12 4.2l7.8 6.4"/><path d="M6.2 9.7V19a1.2 1.2 0 0 0 1.2 1.2h3.1v-5.4h3V20.2h3.1A1.2 1.2 0 0 0 17.8 19V9.7"/></g>`, STROKE, true),
    home_fill: filledSvgIcon(`<g transform="translate(0 -0.062)"><path fill-rule="evenodd" d="M11.35 3.55a1.05 1.05 0 0 1 1.3 0l8.05 6.55c.48.39.2 1.15-.4 1.15h-1.05V19.1A1.7 1.7 0 0 1 17.55 20.8h-3.2v-5.55h-4.7V20.8H6.45A1.7 1.7 0 0 1 4.75 19.1v-7.85H3.7c-.6 0-.88-.76-.4-1.15z"/></g>`),
    dm: svgIcon(`<rect x="3.2" y="5.4" width="17.6" height="13.2" rx="2.4"/><path d="M4.4 7.3 12 12.7 19.6 7.3"/>`, STROKE, true),
    dm_fill: filledSvgIcon(`<path fill-rule="evenodd" d="M5.4 4.8h13.2A2.8 2.8 0 0 1 21.4 7.6v8.8a2.8 2.8 0 0 1-2.8 2.8H5.4A2.8 2.8 0 0 1 2.6 16.4V7.6A2.8 2.8 0 0 1 5.4 4.8zm.55 2.55 5.55 4.15a.9.9 0 0 0 1.1 0l5.55-4.15a.7.7 0 0 0-.85-1.12L12 10.05 6.8 6.23a.7.7 0 0 0-.85 1.12z"/>`),
    inbox: svgIcon(`<g transform="translate(0 -0.15)"><path d="M4.2 13.2h4.1l1.5 2.2h4.4l1.5-2.2h4.1"/><path d="M5.3 5.6 3.4 12.4V18a1.8 1.8 0 0 0 1.8 1.8h13.6A1.8 1.8 0 0 0 20.6 18v-5.6L18.7 5.6A1.8 1.8 0 0 0 17.05 4.5H6.95A1.8 1.8 0 0 0 5.3 5.6z"/></g>`, STROKE, true),
    inbox_fill: filledSvgIcon(`<g transform="translate(0 -0.15)"><path d="M6.95 3.7h10.1c.86 0 1.64.5 2.02 1.27l2.05 4.15c.2.4.3.84.3 1.28V18a2.6 2.6 0 0 1-2.6 2.6H5.18A2.6 2.6 0 0 1 2.58 18v-7.6c0-.44.1-.88.3-1.28L4.93 4.97A2.25 2.25 0 0 1 6.95 3.7zM8.7 13.2l1.28 1.88c.22.32.58.52.97.52h2.1c.39 0 .75-.2.97-.52L15.3 13.2H19v4.8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-4.8z"/></g>`),
    send: filledSvgIcon(`<g transform="translate(0.248 0)"><path d="M3.15 4.35c-.55-.28-1.16.3-.9.86L5.4 12 2.25 18.79c-.26.56.35 1.14.9.86l17.7-7.15c.62-.25.62-1.15 0-1.4z"/></g>`),
    explore: svgIcon(`<g transform="translate(-0.3 -0.3)"><circle cx="10.8" cy="10.8" r="6.4"/><path d="M15.6 15.6 20.2 20.2"/></g>`, STROKE, true),
    explore_fill: filledSvgIcon(`<g transform="translate(-0.18 -0.068)"><path fill-rule="evenodd" d="M10.8 3.3a7.5 7.5 0 1 0 4.55 13.48l3.72 3.72a1.15 1.15 0 0 0 1.63-1.63l-3.72-3.72A7.5 7.5 0 0 0 10.8 3.3zm0 2.3a5.2 5.2 0 1 1 0 10.4 5.2 5.2 0 0 1 0-10.4z"/></g>`),
    notifications: svgIcon(`<g transform="translate(0 -0.35)"><path d="M6.3 9.3a5.7 5.7 0 0 1 11.4 0c0 4.15 1.35 5.85 2.05 6.55H4.25c.7-.7 2.05-2.4 2.05-6.55z"/><path d="M10.05 19.15a1.95 1.95 0 0 0 3.9 0"/></g>`, STROKE, true),
    notifications_fill: filledSvgIcon(`<g transform="translate(0 -0.175)"><path d="M12 3.15a6.15 6.15 0 0 0-6.15 6.15c0 3.85-1.2 5.5-1.95 6.25A1.05 1.05 0 0 0 4.65 17.4h14.7a1.05 1.05 0 0 0 .75-1.85c-.75-.75-1.95-2.4-1.95-6.25A6.15 6.15 0 0 0 12 3.15z"/><path d="M9.85 19.05a2.15 2.15 0 0 0 4.3 0z"/></g>`),
    likes: svgIcon(`<g transform="translate(0 -0.739)"><path d="M12 20.15S4.35 15.5 4.35 9.85A4.2 4.2 0 0 1 12 7.15a4.2 4.2 0 0 1 7.65 2.7c0 5.65-7.65 10.3-7.65 10.3z"/></g>`, STROKE, true),
    likes_fill: filledSvgIcon(`<g transform="translate(0 -0.748)"><path d="M12 20.35S3.9 15.45 3.9 9.7A4.55 4.55 0 0 1 12 6.85a4.55 4.55 0 0 1 8.1 2.85c0 5.75-8.1 10.65-8.1 10.65z"/></g>`),
    stars: svgIcon(`<g transform="translate(0 -0.275)"><path d="M7.1 4.3h9.8A1.4 1.4 0 0 1 18.3 5.7v14.55L12 16.4 5.7 20.25V5.7A1.4 1.4 0 0 1 7.1 4.3z"/></g>`, STROKE, true),
    stars_fill: filledSvgIcon(`<g transform="translate(0 -0.613)"><path d="M7.1 3.9h9.8A1.8 1.8 0 0 1 18.7 5.7v14.85c0 .62-.68.99-1.2.64L12 16.85l-5.5 4.34c-.52.35-1.2-.02-1.2-.64V5.7A1.8 1.8 0 0 1 7.1 3.9z"/></g>`),
    badge: svgIcon(BADGE_GLYPH, STROKE, true),
    badge_fill: filledSvgIcon(BADGE_GLYPH),
    profile: svgIcon(`<circle cx="12" cy="8" r="3.35"/><path d="M5.3 19.35c.55-3.05 3.05-4.85 6.7-4.85s6.15 1.8 6.7 4.85"/>`, STROKE, true),
    profile_fill: filledSvgIcon(`<g transform="translate(0 -0.7)"><circle cx="12" cy="8" r="3.7"/><path d="M4.7 20.15c.35-3.55 3.2-5.7 7.3-5.7s6.95 2.15 7.3 5.7c.05.55-.38.95-.92.95H5.62c-.54 0-.97-.4-.92-.95z"/></g>`),
    group: svgIcon(`<g transform="translate(0.4 -0.1)"><circle cx="9" cy="8" r="3"/><path d="M3.7 19.2c.45-2.7 2.5-4.25 5.3-4.25s4.85 1.55 5.3 4.25"/><circle cx="16.7" cy="8.7" r="2.35"/><path d="M15.35 14.85c2.05.35 3.55 1.7 4.15 4.15"/></g>`, STROKE, true),
    group_fill: filledSvgIcon(`<g transform="translate(0.366 -0.5)"><circle cx="9" cy="8" r="3.25"/><path d="M3.35 19.35c.4-3.05 2.7-4.85 5.65-4.85s5.25 1.8 5.65 4.85c.05.5-.35.9-.85.9H4.2c-.5 0-.9-.4-.85-.9z"/><circle cx="16.85" cy="8.75" r="2.55"/><path d="M15.2 14.7c2.35.4 4.05 1.95 4.7 4.45.12.48-.24.9-.74.9h-3.05c.2-1.55-.2-3.05-1.2-4.2.1-.4.2-.78.29-1.15z"/></g>`),
    schedule: svgIcon(`<g transform="translate(0 0.15)"><rect x="3.4" y="5.1" width="17.2" height="15.4" rx="2.2"/><path d="M7.4 3.2v4.2M16.6 3.2v4.2M3.4 10.1h17.2"/><path d="M12 13.1v3.5l2.6.9"/></g>`, STROKE, true),
    check: svgIcon(`<g transform="translate(0 0.2)"><path d="M5 12.4 9.4 16.8 19 6.8"/></g>`, STROKE, true),
    settings: svgIcon(`<path d="${GEAR}"/><circle cx="12" cy="12" r="3.05"/>`, STROKE, true),
    settings_fill: filledSvgIcon(`<path fill-rule="evenodd" d="${GEAR}M15.05 12A3.05 3.05 0 1 0 8.95 12 3.05 3.05 0 1 0 15.05 12Z"/>`),
    attachment: svgIcon(`<g transform="translate(0.09 0.114)"><path d="M20.3 11.35 12.15 19.5a5.05 5.05 0 0 1-7.15-7.15l8.7-8.7a3.4 3.4 0 0 1 4.8 4.8l-8.7 8.7a1.75 1.75 0 1 1-2.47-2.47l7.85-7.85"/></g>`, STROKE, true),
    back: svgIcon(`<path d="M19 12H5.4"/><path d="M11.2 18.2 5 12l6.2-6.2"/>`, STROKE, true),
    arrowUp: svgIcon(`<g transform="translate(0 -0.2)"><path d="M12 19.2V5.2"/><path d="M6.2 11 12 5.2 17.8 11"/></g>`, STROKE, true),
    copy: svgIcon(`<g transform="translate(0.15 0.15)"><rect x="8.6" y="8.6" width="11.6" height="11.6" rx="2"/><path d="M6.4 15.4H5.5A2 2 0 0 1 3.5 13.4V5.5A2 2 0 0 1 5.5 3.5h7.9A2 2 0 0 1 15.4 5.5v.9"/></g>`, STROKE, true),
    repost: svgIcon(`<path d="M4 12v-1.5A3.5 3.5 0 0 1 7.5 7H20m-4-4 4 4-4 4M20 12v1.5a3.5 3.5 0 0 1-3.5 3.5H4m4 4-4-4 4-4"/>`, STROKE, true),
    pin: svgIcon(`<g transform="translate(0 -0.1)"><path d="M8.2 3.6h7.6a1.7 1.7 0 0 1 0 3.4h-.7v4.35c0 .7.36 1.35.96 1.72l1.55.96A1.7 1.7 0 0 1 18.5 15.5v.7H5.5v-.7a1.7 1.7 0 0 1 .93-1.47l1.55-.96A2 2 0 0 0 8.9 11.35V7h-.7a1.7 1.7 0 0 1 0-3.4z"/><path d="M12 16.2v4.4"/></g>`, STROKE, true),
    emoji: svgIcon(`<circle cx="12" cy="12" r="8.3"/><path d="M8.5 14.15c.85 1.2 2.05 1.85 3.5 1.85s2.65-.65 3.5-1.85"/><circle cx="9.15" cy="10" r=".85" fill="currentColor" stroke="none"/><circle cx="14.85" cy="10" r=".85" fill="currentColor" stroke="none"/>`, STROKE, true),
    hub: svgIcon(`<path d="M4.2 1.4 H19.8 A2 2 0 0 1 21.8 3.4 V7.6 A2 2 0 0 1 19.8 9.6 H4.9 L2.2 12.3 V3.4 A2 2 0 0 1 4.2 1.4 Z"/><path d="M4.2 14.4 H19.1 L21.8 11.7 V20.6 A2 2 0 0 1 19.8 22.6 H4.2 A2 2 0 0 1 2.2 20.6 V16.4 A2 2 0 0 1 4.2 14.4 Z"/><g transform="translate(9.1 3.05) scale(0.33847)"><g transform="translate(-231.43107 -172.76144)" fill="none" stroke="currentColor" stroke-width="3.55" stroke-linejoin="round"><path d="M239.94712,186.81929c-0.0507,0.41926 -0.49531,0.41927 -0.49531,0.41927c-3.96787,0 -8.01249,-0.68535 -8.02074,-5.61285c0.17538,-2.64023 1.74956,-4.43331 2.70713,-6.82761c0.16542,-0.41362 0.45628,-1.91295 0.94891,-2.02221c1.10065,-0.2441 2.66273,2.67451 2.86873,3.4552c0.31374,0.81649 3.15293,0.99792 3.94628,0.24025c0.52177,-0.4983 0.89896,-3.42207 1.84402,-3.42151c1.12146,0.00067 2.30001,2.5981 2.70772,3.35984c0.28978,1.21395 1.21609,1.24536 1.72418,2.54303c1.5838,4.04503 -1.95067,5.61523 -5.12606,6.89251c-1.04106,0.43359 -1.98213,0.90597 -3.10486,0.97409z"/></g></g><g fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5.6" y="16.6" width="6" height="1.8" rx="0.8"/><rect x="5.6" y="18.9" width="6" height="1.8" rx="0.8"/><rect x="12.4" y="16.6" width="6" height="4.1" rx="0.8"/></g>`, 2.4, true),
    mask: svgIcon(`<circle cx="12" cy="12" r="8.3"/><path d="M12 8.1v4.3"/><path d="M12 16h.01"/>`, STROKE, true),
    lock: svgIcon(`<g transform="translate(0 0.149)"><rect x="5.2" y="10.4" width="13.6" height="9.4" rx="2"/><path d="M8.2 10.4V7.7a3.8 3.8 0 0 1 7.6 0v2.7"/></g>`, STROKE, true),
    eyeOff: svgIcon(`<path d="M3.2 12s3.3-5.6 8.8-5.6S20.8 12 20.8 12s-3.3 5.6-8.8 5.6S3.2 12 3.2 12z"/><circle cx="12" cy="12" r="2.6"/><path d="M4.4 4.4 19.6 19.6"/>`, STROKE, true),
    megaphone: svgIcon(`<g transform="translate(-0.05 -0.425)"><path d="M4.1 10.3v3.4A1.3 1.3 0 0 0 5.4 15h2.15l8.55 3.55V5.45L7.55 9H5.4A1.3 1.3 0 0 0 4.1 10.3z"/><path d="M16.7 9.15c1.35.55 2.5 1.5 3.3 2.85-.8 1.35-1.95 2.3-3.3 2.85"/><path d="M8.05 15.15 9.4 19.4H7.55a1.4 1.4 0 0 1-1.32-.95L5.3 15.15"/></g>`, STROKE, true),
    megaphone_fill: filledSvgIcon(`<g transform="translate(-0.45 -0.55)"><path d="M4 10.2v3.6c0 .94.76 1.7 1.7 1.7h1.85l8.7 3.6V5l-8.7 3.6H5.7A1.7 1.7 0 0 0 4 10.2z"/><path d="M17.15 8.7c1.55.62 2.85 1.7 3.75 3.3-.9 1.6-2.2 2.68-3.75 3.3z"/><path d="M7.85 15.5 9.3 20.1H7.4a1.7 1.7 0 0 1-1.6-1.15L4.7 15.5z"/></g>`),
    reply_control: svgIcon(`<g transform="translate(0 -0.1)"><path d="M20.4 11.6a7.7 7.7 0 0 1-.85 3.5 7.8 7.8 0 0 1-7 4.3 7.7 7.7 0 0 1-3.5-.85L3.6 20.4l1.75-5.25a7.7 7.7 0 0 1-.85-3.5 7.8 7.8 0 0 1 4.3-7 7.7 7.7 0 0 1 3.5-.85h.45a7.75 7.75 0 0 1 7.65 7.35z"/></g>`, STROKE, true),
    lists: svgIcon(`<g transform="translate(0.325 0)"><path d="M9 7h10.4M9 12h10.4M9 17h10.4"/><circle cx="5.1" cy="7" r="1.15" fill="currentColor" stroke="none"/><circle cx="5.1" cy="12" r="1.15" fill="currentColor" stroke="none"/><circle cx="5.1" cy="17" r="1.15" fill="currentColor" stroke="none"/></g>`, STROKE, true),
    lists_fill: filledSvgIcon(`<g transform="translate(0.275 0)"><circle cx="5.1" cy="7" r="1.45"/><circle cx="5.1" cy="12" r="1.45"/><circle cx="5.1" cy="17" r="1.45"/><rect x="8.6" y="5.85" width="11.2" height="2.3" rx="1.15"/><rect x="8.6" y="10.85" width="11.2" height="2.3" rx="1.15"/><rect x="8.6" y="15.85" width="11.2" height="2.3" rx="1.15"/></g>`),
    analytics: svgIcon(`<g transform="translate(0 -0.9)"><path d="M4.2 19.2h15.6"/><path d="M4.6 15.1 9.3 10.2l3.3 3.15L19.4 6.6"/><path d="M15.5 6.6h3.9v3.9"/></g>`, STROKE, true),
    analytics_fill: filledSvgIcon(`<g transform="translate(0 -1.1)"><path d="M4.2 18.3h15.6a.9.9 0 0 1 0 1.8H4.2a.9.9 0 0 1 0-1.8z"/><path d="M5.05 15.55 9.3 11.1l3.25 3.1 5.55-5.7 1.3 1.26-6.55 6.72-3.25-3.1-3.55 3.7z"/><path d="M15.2 6.1h4.7v4.7h-1.8V9.15l-1.55 1.6-1.27-1.28 1.52-1.57H15.2z"/></g>`),
    more: svgIcon(`<circle cx="6" cy="12" r="1.35" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.35" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.35" fill="currentColor" stroke="none"/>`, STROKE, true),
    more_fill: filledSvgIcon(`<circle cx="6" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18" cy="12" r="1.7"/>`),
    poll: svgIcon(`<rect x="4.1" y="12.4" width="3.8" height="7.2" rx="1.2"/><rect x="10.1" y="7.4" width="3.8" height="12.2" rx="1.2"/><rect x="16.1" y="4.4" width="3.8" height="15.2" rx="1.2"/>`, STROKE, true),
    poll_fill: filledSvgIcon(`<rect x="4.1" y="12.4" width="3.8" height="7.2" rx="1.2"/><rect x="10.1" y="7.4" width="3.8" height="12.2" rx="1.2"/><rect x="16.1" y="4.4" width="3.8" height="15.2" rx="1.2"/>`),
};

const MENU_ICON_KEYS = {
    'share-btn': 'share', 'activity-btn': 'activity', 'dislike-btn': 'dislike',
    'community-note-menu-btn': 'book',
    'follow-menu-btn': 'follow', 'mute-menu-btn': 'mute', 'block-menu-btn': 'block', 'report-btn': 'report',
    'moderate-btn': 'shield',
    'edit-btn': 'edit', 'profile-search-menu-btn': 'explore', 'shadow-btn': 'search_off', 'freeze-btn': 'freeze',
    'delete-btn': 'trash', 'pin-btn': 'pin',
    'reply-control-menu-btn': 'reply_control',
    'report-dm-message-btn': 'report',
    'verify-btn': 'verify', 'notice-btn': 'notice', 'repost-btn': 'repost', 'quote-btn': 'quote',
};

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
