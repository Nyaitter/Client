import { postTextWithoutUrlAttachments } from '../../utils/urlAttachment.js';
import { t } from '../../modules/i18n.js';
import { DOM } from '../../dom.js';
import { ICONS } from '../../icons.js';
import { userAvatarAttributes } from '../../utils/userAvatar.js';
import { escapeHTML, getUserDisplayId } from '../../utils/helpers.js';
import { rankAvatarAttributes } from '../../modules/rankAvatarIntegration.js';
import '../../iconsExtra.js';

const OVERDUE_MS = 24 * 60 * 60 * 1000;
const DEFAULT_CONTAINER_CLASS = 'admin-requests-container';

export function renderHeader(title) {
    DOM.pageHeaderMain.innerHTML = `
        <div class="header-with-back-button">
            <button class="header-back-btn" data-action="history-back" aria-label="${t('admin.back_label')}">${ICONS.back}</button>
            <h2 id="page-title">${escapeHTML(title)}</h2>
        </div>`;
}

export function renderLoading(content, className = DEFAULT_CONTAINER_CLASS) {
    if (content) {
        content.innerHTML = `<div class="${className}"><div class="spinner" aria-label="${t('common.loading')}"></div></div>`;
    }
}

export function renderError(content, message, className = DEFAULT_CONTAINER_CLASS) {
    if (content) {
        content.innerHTML = `<div class="${className}"><p class="error-message nui-empty-text">${escapeHTML(message)}</p></div>`;
    }
}

export function requestTypeMeta(report) {
    if (report?.assignment_type === 'freeze_appeal') {
        return { key: 'freeze_appeal', label: t('admin.freeze_appeal_badge'), tone: 'appeal', icon: ICONS.shield };
    }
    if (report?.assignment_type === 'verification_application') {
        return { key: 'verification_application', label: t('admin.verification_request_badge'), tone: 'verify', icon: ICONS.verify };
    }
    return { key: 'report', label: t('admin.report_badge'), tone: 'report', icon: ICONS.report };
}

export function moderationTargetLabel(kind) {
    return { user: t('post.user_fallback'), post: t('composer.submit'), dm: 'DM', dm_message: t('admin.kind_dm_message') }[kind] || t('admin.target_content');
}

export function formatRelativeTime(value, now = Date.now()) {
    if (!value) return t('settings.common.unknown_date');
    const time = new Date(value).getTime();
    if (!Number.isFinite(time)) return t('settings.common.unknown_date');
    const diff = now - time;
    if (diff <= 0) return t('admin.time_just_now');
    const minute = 60 * 1000;
    const hour = 60 * minute;
    const day = 24 * hour;
    if (diff < minute) return t('admin.time_just_now');
    if (diff < hour) return t('admin.time_minutes_ago', { count: Math.floor(diff / minute) });
    if (diff < day) return t('admin.time_hours_ago', { count: Math.floor(diff / hour) });
    if (diff < 30 * day) return t('admin.time_days_ago', { count: Math.floor(diff / day) });
    return new Date(time).toLocaleDateString('ja-JP');
}

function truncate(value, maxLength) {
    const text = String(value ?? '').replace(/\s+/g, ' ').trim();
    return text.length <= maxLength ? text : `${text.slice(0, maxLength)}…`;
}

function subjectName(user) {
    if (!user) return '';
    return user.name || getUserDisplayId(user);
}

function subjectHandle(user) {
    if (!user) return '';
    return getUserDisplayId(user);
}

function renderSubjectRow(user, subtitle = '') {
    if (!user) return '';
    return `
        <span class="admin-request-subject">
            <span class="admin-request-avatar nui-avatar">
                <img ${userAvatarAttributes(user)} alt="" loading="lazy" decoding="async" ${rankAvatarAttributes(user)}>
            </span>
            <span class="admin-request-subject__text">
                <strong>${escapeHTML(subjectName(user))}</strong>
                <span class="admin-request-subject__handle">${escapeHTML(subjectHandle(user))}</span>
                ${subtitle ? `<span class="admin-request-subject__sub">${escapeHTML(subtitle)}</span>` : ''}
            </span>
        </span>`;
}

function renderCardPreview(report, snapshot) {
    const subject = snapshot?.subjectUser || null;
    if (report.assignment_type === 'verification_application') {
        return renderSubjectRow(subject);
    }
    if (report.assignment_type === 'freeze_appeal') {
        const reason = snapshot?.freezeReason
            ? `<span class="admin-request-card__excerpt">${escapeHTML(truncate(snapshot.freezeReason, 130))}</span>`
            : '';
        return `${renderSubjectRow(subject, t('admin.subject_frozen_account'))}${reason}`;
    }
    if (report.target_kind === 'post') {
        const content = snapshot?.post?.content
            ? `<span class="admin-request-card__excerpt">${escapeHTML(truncate(postTextWithoutUrlAttachments(snapshot.post.content), 170))}</span>`
            : '';
        return `${renderSubjectRow(subject)}${content}`;
    }
    if (report.target_kind === 'dm_message') {
        const content = snapshot?.message?.content
            ? `<span class="admin-request-card__excerpt">${escapeHTML(truncate(snapshot.message.content, 170))}</span>`
            : '';
        return `${renderSubjectRow(subject)}${content}`;
    }
    if (report.target_kind === 'dm') {
        const members = (snapshot?.dm?.members || []).map((member) => subjectName(member)).filter(Boolean).join('、');
        return `<span class="admin-request-card__excerpt">${escapeHTML(truncate(members || t('admin.dm_evidence_default'), 170))}</span>`;
    }
    return renderSubjectRow(subject);
}

function renderCardFlags(report, snapshot, subject) {
    const flags = [];
    if (report.target_kind === 'post' && snapshot?.post) {
        if (snapshot.post.mask) flags.push(`<span class="admin-request-flag admin-request-flag--mask nui-badge">${t('post.mask_title')}</span>`);
        if (snapshot.post.lock) flags.push(`<span class="admin-request-flag admin-request-flag--lock nui-badge">${t('group.visibility.private')}</span>`);
    }
    if (subject?.freeze) flags.push(`<span class="admin-request-flag admin-request-flag--freeze nui-badge nui-badge-danger">${t('admin.flag_freeze')}</span>`);
    if (subject?.shadow) flags.push(`<span class="admin-request-flag admin-request-flag--shadow nui-badge">${t('profile.shadow_add')}</span>`);
    if (subject?.verify) flags.push(`<span class="admin-request-flag admin-request-flag--verify nui-badge nui-badge-accent">${t('settings.verification.verified')}</span>`);
    return flags.join('');
}

export function renderRequestCard(report, options = {}) {
    const { formatDate = () => t('settings.common.unknown_date'), now = Date.now(), groupNames = {} } = options;
    const meta = requestTypeMeta(report);
    const snapshot = report.target_snapshot || {};
    const subject = snapshot?.subjectUser || null;
    const assignedAt = report.status === 'resolved'
        ? (report.resolved_at || report.assigned_at || report.created_at)
        : (report.assigned_at || report.created_at);
    const age = assignedAt ? now - new Date(assignedAt).getTime() : 0;
    const overdue = report.status !== 'resolved' && Number.isFinite(age) && age >= OVERDUE_MS;

    const targetChip = meta.key === 'report'
        ? `<span class="admin-request-target">${escapeHTML(moderationTargetLabel(report.target_kind))}</span>`
        : '';
    const groupName = report.group_id ? groupNames[report.group_id] : '';
    const groupChip = groupName
        ? `<span class="admin-request-target">${escapeHTML(groupName)}</span>`
        : '';

    const reasonLabel = meta.key === 'report'
        ? t('admin.report_reason')
        : meta.key === 'freeze_appeal'
            ? t('admin.card_label_appeal')
            : t('admin.card_label_application');
    const reason = report.description
        ? `<span class="admin-request-card__reason">
               <span class="admin-request-card__reason-label">${reasonLabel}</span>
               ${escapeHTML(truncate(report.description, 150))}
           </span>`
        : '';

    const flags = renderCardFlags(report, snapshot, subject);

    return `
        <button type="button" class="admin-request-card admin-request-card--${meta.tone}${overdue ? ' is-overdue' : ''} nui-card is-interactive" data-action="open-admin-report" data-report-id="${Number(report.id)}">
            <span class="admin-request-card__rail" aria-hidden="true"></span>
            <span class="admin-request-card__head">
                <span class="admin-request-badge admin-request-badge--${meta.tone} nui-badge">
                    <span class="admin-request-badge__icon" aria-hidden="true">${meta.icon}</span>${escapeHTML(meta.label)}
                </span>
                ${targetChip}
                ${groupChip}
                <span class="admin-request-card__time" title="${escapeHTML(formatDate(assignedAt))}">
                    ${overdue ? `<span class="admin-request-card__overdue">${t('admin.overdue_label')}</span>` : ''}
                    ${escapeHTML(formatRelativeTime(assignedAt, now))}
                </span>
            </span>
            ${renderCardPreview(report, snapshot)}
            ${reason}
            <span class="admin-request-card__foot">
                <span class="admin-request-card__id">${t('admin.request_number', { id: Number(report.id) })}</span>
                <span class="admin-request-card__flags">${flags}</span>
            </span>
        </button>`;
}

export function renderReportList(content, reports, options = {}) {
    if (!content) return;
    const {
        formatDate = () => t('settings.common.unknown_date'),
        filter = 'all',
        onFilterChange = null,
        groupFilter = 'all',
        groupNames = {},
        onGroupFilterChange = null,
        statusTab = 'active',
        onStatusTabChange = null,
        hasMore = false,
        onLoadMore = null,
        emptyMessage = null,
        summary = null,
        now = Date.now(),
    } = options;

    const serverSummary = summary && typeof summary === 'object' ? summary : null;
    const totalCount = serverSummary ? (Number(serverSummary.total) || 0) : reports.length;

    let filterDefs;
    if (serverSummary) {
        filterDefs = [
            { key: 'all', label: t('timeline.tab.all'), count: totalCount },
            ...Object.entries(serverSummary.by_target_kind || {})
                .map(([kind, count]) => ({ key: kind, label: moderationTargetLabel(kind), count: Number(count) || 0 })),
        ].filter((def) => def.key === 'all' || def.count > 0);
    } else {
        const counts = { all: reports.length, report: 0, freeze_appeal: 0, verification_application: 0 };
        for (const report of reports) counts[requestTypeMeta(report).key] += 1;
        filterDefs = [
            { key: 'all', label: t('timeline.tab.all'), count: counts.all },
            { key: 'report', label: t('admin.report_badge'), count: counts.report },
            { key: 'freeze_appeal', label: t('admin.freeze_appeal_badge'), count: counts.freeze_appeal },
            { key: 'verification_application', label: t('admin.verification_request_badge'), count: counts.verification_application },
        ].filter((def) => def.key === 'all' || def.count > 0);
    }

    let groupFilterDefs;
    if (serverSummary) {
        const groupEntries = Object.entries(serverSummary.by_group || {});
        const outsideEntry = groupEntries.find(([groupId]) => groupId === '');
        const groupEntriesOnly = groupEntries
            .filter(([groupId]) => groupId !== '')
            .sort((a, b) => String(groupNames[a[0]] || '').localeCompare(String(groupNames[b[0]] || '')));
        groupFilterDefs = groupEntries.length === 0 ? [] : [
            { key: 'all', label: t('timeline.tab.all'), count: totalCount },
            ...(outsideEntry && Number(outsideEntry[1]) > 0 ? [{ key: 'site', label: t('admin.filter_outside_group'), count: Number(outsideEntry[1]) || 0 }] : []),
            ...groupEntriesOnly.map(([groupId, count]) => ({ key: groupId, label: groupNames[groupId] || groupId, count: Number(count) || 0 })),
        ];
    } else {
        const groupCounts = new Map();
        let outsideGroupCount = 0;
        for (const report of reports) {
            if (report.group_id) groupCounts.set(report.group_id, (groupCounts.get(report.group_id) || 0) + 1);
            else outsideGroupCount += 1;
        }
        groupFilterDefs = groupCounts.size === 0 ? [] : [
            { key: 'all', label: t('timeline.tab.all'), count: reports.length },
            ...(outsideGroupCount > 0 ? [{ key: 'site', label: t('admin.filter_outside_group'), count: outsideGroupCount }] : []),
            ...[...groupCounts.entries()]
                .sort((a, b) => String(groupNames[a[0]] || '').localeCompare(String(groupNames[b[0]] || '')))
                .map(([groupId, count]) => ({ key: groupId, label: groupNames[groupId] || groupId, count })),
        ];
    }
    const activeGroupFilter = groupFilterDefs.some((def) => def.key === groupFilter) ? groupFilter : 'all';

    const activeFilter = filterDefs.some((def) => def.key === filter) ? filter : 'all';
    const visible = serverSummary
        ? reports
        : reports
            .filter((report) => activeFilter === 'all' || requestTypeMeta(report).key === activeFilter)
            .filter((report) => activeGroupFilter === 'all'
                || (activeGroupFilter === 'site' ? !report.group_id : report.group_id === activeGroupFilter));

    const statusTabDefs = [
        { key: 'active', label: t('admin.tab_active') },
        { key: 'completed', label: t('admin.tab_completed') },
    ];

    content.innerHTML = `
        <div class="admin-requests-container nui-page" data-nui="page">
            ${typeof onStatusTabChange === 'function' ? `
            <div class="admin-requests-filters nui-tabs" role="tablist" aria-label="${t('admin.filters_label')}" data-nui="tabs">
                ${statusTabDefs.map((def) => `
                    <button type="button" role="tab" aria-selected="${def.key === statusTab}" class="admin-requests-filter nui-tab${def.key === statusTab ? ' is-active' : ''}" data-status-tab="${def.key}">
                        ${escapeHTML(def.label)}
                    </button>`).join('')}
            </div>` : ''}
            <div class="admin-requests-overview nui-card" data-nui="card">
                <span class="admin-requests-overview__stat">
                    <span class="admin-requests-overview__number">${totalCount}</span>
                    <span class="admin-requests-overview__label">${t(statusTab === 'completed' ? 'admin.tab_completed' : 'admin.filter_pending')}</span>
                </span>
            </div>
            ${filterDefs.length > 1 ? `
            <div class="admin-requests-filters nui-tabs" role="tablist" aria-label="${t('admin.filters_label')}" data-nui="tabs">
                ${filterDefs.map((def) => `
                    <button type="button" role="tab" aria-selected="${def.key === activeFilter}" class="admin-requests-filter nui-tab${def.key === activeFilter ? ' is-active' : ''}" data-request-filter="${escapeHTML(def.key)}">
                        ${escapeHTML(def.label)}<span class="admin-requests-filter__count">${def.count}</span>
                    </button>`).join('')}
            </div>` : ''}
            ${groupFilterDefs.length > 1 ? `
            <div class="admin-requests-filters nui-tabs" role="tablist" aria-label="${t('admin.group_filter_label')}" data-nui="tabs">
                ${groupFilterDefs.map((def) => `
                    <button type="button" role="tab" aria-selected="${def.key === activeGroupFilter}" class="admin-requests-filter nui-tab${def.key === activeGroupFilter ? ' is-active' : ''}" data-group-filter="${escapeHTML(def.key)}">
                        ${escapeHTML(def.label)}<span class="admin-requests-filter__count">${def.count}</span>
                    </button>`).join('')}
            </div>` : ''}
            <div class="admin-requests-list nui-list" data-nui="list">
                ${visible.length === 0
                    ? (statusTab !== 'completed' && reports.length === 0
                        ? `<div class="admin-requests-empty">
                    <span class="admin-requests-empty__icon" aria-hidden="true">${ICONS.user_check}</span>
                    <p class="moderation-help-text nui-empty-text">${escapeHTML(emptyMessage || t('admin.no_matching_requests'))}</p>
                </div>`
                        : `<p class="moderation-help-text admin-requests-list__empty nui-empty-text">${escapeHTML(emptyMessage || t('admin.no_matching_requests'))}</p>`)
                    : visible.map((report) => renderRequestCard(report, { formatDate, now, groupNames })).join('')}
            </div>
            ${hasMore && typeof onLoadMore === 'function' ? `
            <div class="admin-requests-footer">
                <button type="button" class="settings-secondary-button nui-button-secondary" data-requests-load-more>${t('stage.more_button')}</button>
            </div>` : ''}
        </div>`;

    if (typeof onStatusTabChange === 'function') {
        content.querySelectorAll('[data-status-tab]').forEach((button) => {
            button.addEventListener('click', () => onStatusTabChange(button.dataset.statusTab));
        });
    }
    if (typeof onFilterChange === 'function') {
        content.querySelectorAll('[data-request-filter]').forEach((button) => {
            button.addEventListener('click', () => onFilterChange(button.dataset.requestFilter));
        });
    }
    if (typeof onGroupFilterChange === 'function') {
        content.querySelectorAll('[data-group-filter]').forEach((button) => {
            button.addEventListener('click', () => onGroupFilterChange(button.dataset.groupFilter));
        });
    }
    if (hasMore && typeof onLoadMore === 'function') {
        content.querySelector('[data-requests-load-more]')?.addEventListener('click', (event) => {
            event.currentTarget.disabled = true;
            void onLoadMore();
        });
    }
}
