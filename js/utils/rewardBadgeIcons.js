// 描画だけを担当する。獲得条件や公開ラベルはバッジのデータから決まる。
const firstPostIcon = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M5.8 2.4 15.4 1.5c2.5-.2 4.4 1.7 4.4 4.1v8.8l-12 2.2C4 17.2 1.5 14.6 1.5 11.1V7.4c0-2.5 1.8-4.7 4.3-5Z"
        fill="#ffd5a9" stroke="#a9633b" stroke-width="1.2"/>
    <path d="m7.6 5.4 10.2-.7c2.9-.2 4.6 1.6 4.6 4.3v8.3c0 1.9-.7 3.1-2.1 4.6a.9.9 0 0 1-1.3.1l-3.7-3.5-7.6.7c-2.8.3-4.8-1.6-4.8-4.2v-4.5c0-2.7 1.8-4.9 4.7-5.1Z"
        fill="#a54428" stroke="#b56846" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M8.2 10.7 10.6 9v7m-2.1 0h4.2m2.5-4.9h3m-3 3.1h2.2"
        fill="none" stroke="#fff2dc" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

function tenureIcon(months) {
    if (!Number.isSafeInteger(months) || months < 1) return null;
    const digits = String(months);
    // 数字の高さは維持し、3桁以上だけ横に詰める。
    const fit = digits.length > 2 ? ' textLength="16" lengthAdjust="spacingAndGlyphs"' : '';
    return `<svg class="badge-icon--tenure" viewBox="0 0 32 24" aria-hidden="true" focusable="false">
        <path d="M18.9 16.6c2.6.1 3.9-2.4 5.4-3.2 3.2-2 6 .1 6.3 4.3.2 1.7-.7 2.6-2.4 2.6h-9.3Z"
            fill="#29796e" stroke="#29796e" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M2.2 16.2c0-4.3 1.3-6.7 4.4-8.6l2-4.5a.5.5 0 0 1 .9 0l2 4.3h4.6l2.3-4.6a.5.5 0 0 1 .9.1c1.1 2.5 1.7 6 1.7 8.7v6.2c0 1.6-.9 2.8-2.6 2.9l-12.4.5c-2.6.1-3.8-1.2-3.8-5Z"
            fill="#b7f1d9" stroke="#29796e" stroke-width="1.3" stroke-linejoin="round"/>
        <text x="11.55" y="17.95" fill="#103b34" text-anchor="middle" font-family="system-ui, sans-serif"
            font-size="13" font-weight="800" font-variant-numeric="tabular-nums"${fit}>${digits}</text>
        <path d="M22.3 18.55v-3.4l1.45 1.7 1.45-1.7v3.4m3.7-1.15a1.15 1.15 0 1 1-2.3 0 1.15 1.15 0 0 1 2.3 0Z"
            fill="none" stroke="#effff7" stroke-width=".85" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
}

export function rewardBadgeIcon(badge) {
    if (badge.type !== 'reward') return null;
    if (badge.id === 'reward:first_post') return firstPostIcon;
    if (badge.id === 'reward:months_with_nyaitter') return tenureIcon(badge.months);
    return null;
}
