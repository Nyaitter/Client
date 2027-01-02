import { postTextWithoutUrlAttachments } from '../utils/urlAttachment.js';
import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { cacheUser } from '../modules/cache.js';
import {
    getCurrentUser,
    getPostLoadObserver,
    setPostLoadObserver,
    setIsLoadingMore,
    getIsLoadingMore,
} from '../state.js';
import { sendNotification } from '../modules/notifications.js';
import { openLoginModal } from '../modules/auth.js';
import { getJoinedGroups } from '../modules/joinedGroups.js';
import { createViewportObserver } from '../utils/viewport.js';
import {
    escapeHTML,
    showLoading,
    showAppAlert,
    showAppConfirm,
    showAppPrompt,
    getUserDisplayId,
} from '../utils/helpers.js';
import {
    mountRequestsView,
    renderHeader,
    renderLoading,
} from './admin/view.js';
import { showScreenCompat } from '../screenManager.js';
import { trackModalOpen, trackModalClose } from '../modules/modalHistory.js';
import { renderPost } from '../modules/posts.js';
import { ensureModalsShell } from '../appShell.js';
import '../iconsExtra.js';

export function formatModerationDate(value) {
    if (!value) return t('settings.common.unknown_date');
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? t('settings.common.unknown_date') : date.toLocaleString('ja-JP');
}

let adminReportsStatusTab = 'active';

export function moderationTargetLabel(kind) {
    return { user: t('post.user_fallback'), post: t('composer.submit'), dm: 'DM', hub_emoji_set: t('admin.target_emoji_set'), hub_theme: t('admin.target_theme') }[kind] || t('admin.target_content');
}

export function moderationEvidenceText(value) {
    if (typeof value === 'string') return escapeHTML(value);
    try {
        return escapeHTML(JSON.stringify(value, null, 2));
    } catch (_) {
        return t('admin.cannot_display');
    }
}


// Explicit fields only. Never stringify an E2E envelope or a DM record.
function renderDmEvidenceRow(message, names = new Map(), showAuthor = true) {
    const source = message?.source || (message?.e2e || message?.encrypted ? 'unavailable' : 'server');
    const target = message?.target === true;
    const content = source === 'deleted' || source === 'unavailable'
        ? t(source === 'deleted' ? 'admin.dm_evidence_deleted' : 'admin.encrypted_dm_evidence_unavailable')
        : typeof message?.content === 'string' && message.content.trim()
            ? message.content
            : t(Number(message?.attachment_count || message?.attachments?.length) > 0 ? 'admin.dm_attachment_evidence' : 'admin.no_content_recorded');
    const author = names.get(Number(message?.userid)) || message?.name
        || (message?.userid != null ? '#' + String(message.userid) : t('post.user_fallback'));
    const labels = [target ? t('admin.dm_evidence_target') : '', source === 'reporter' ? t('admin.dm_evidence_unverified') : ''].filter(Boolean);
    const stamp = message?.created_at ? formatModerationDate(message.created_at) : '';
    return `<div class="moderation-message-evidence dm-report-evidence-row${target ? ' is-target' : ''}">
        ${showAuthor || labels.length || stamp ? `<p class="dm-report-evidence-meta">${escapeHTML([showAuthor ? author : '', stamp, ...labels].filter(Boolean).join(' · '))}</p>` : ''}
        <div class="dm-report-evidence-content">${escapeHTML(content)}</div>
    </div>`;
}

function renderReportedDmEvidence(snapshot) {
    const names = new Map((snapshot.dm?.members || []).map(member => [Number(member?.id), member?.name]));
    if (snapshot.subjectUser) names.set(Number(snapshot.subjectUser.id), snapshot.subjectUser.name);
    const groups = Array.isArray(snapshot.dmEvidence) ? snapshot.dmEvidence : [];
    if (groups.length > 0) return groups.map(group => {
        const rows = Array.isArray(group.messages) ? group.messages : [];
        return `<section class="dm-report-evidence-group">
            <p class="moderation-help-text">${escapeHTML(t('admin.dm_evidence_submission', { id: String(group.reporter_id || '') }))}</p>
            <div class="moderation-content-evidence dm-report-evidence-list">
                ${rows.map(row => renderDmEvidenceRow(row, names)).join('') || escapeHTML(t('admin.no_message_evidence'))}
            </div>
        </section>`;
    }).join('');
    // Legacy reports lack the target-anchored context. Never substitute the
    // old "latest 10" unrelated messages or raw ciphertext.
    return `<div class="moderation-content-evidence">${renderDmEvidenceRow(snapshot.message, names, false)}</div>
        <p class="moderation-help-text">${escapeHTML(t('admin.dm_evidence_legacy'))}</p>`;
}


// 旧い報告のスナップショットでも通常のポスト描画へ渡せる形に揃える。
function reportedPostForRender(snapshot) {
    const post = snapshot?.post;
    if (!post || typeof post !== 'object') return null;
    const author = post.author || post.user || snapshot.subjectUser || null;
    let attachments = post.attachments;
    if (typeof attachments === 'string') {
        try { attachments = JSON.parse(attachments); } catch (_) { attachments = []; }
    }
    return {
        ...post,
        userid: post.userid ?? post.userId ?? author?.id,
        userId: post.userId ?? post.userid ?? author?.id,
        created_at: post.created_at ?? post.createdAt ?? null,
        group_id: post.group_id ?? post.groupId ?? null,
        attachments: Array.isArray(attachments) ? attachments : [],
        author,
        user: author,
    };
}

export function renderModerationSubject(user) {
    if (!user) return `<p class="moderation-help-text nui-empty-text">${t('admin.no_user_evidence')}</p>`;
    return `<div class="moderation-content-evidence"><strong>${escapeHTML(user.name || t('settings.general.name_unset'))}</strong><br><span class="moderation-help-text nui-help-text">${escapeHTML(getUserDisplayId(user))}</span></div>`;
}

export function moderationActionSummary(actions = {}) {
    const lines = [];
    if (actions.deletePost) lines.push(t('admin.action_delete_post'));
    if (actions.maskPost) lines.push(t('admin.action_mask_post'));
    if (actions.makePrivate) lines.push(t('admin.action_make_private'));
    if (actions.searchExclude) lines.push(t('admin.action_search_exclude'));
    if (actions.freeze) lines.push(t('admin.action_freeze', { reason: actions.freezeReason }));
    if (actions.removeHandleId) lines.push(t('admin.action_remove_handle_id'));
    if (actions.resetDisplayName) lines.push(t('admin.action_reset_display_name'));
    if (actions.resetBio) lines.push(t('admin.action_reset_bio'));
    if (actions.resetIcon) lines.push(t('admin.action_reset_icon'));
    if (actions.notice) lines.push(t('admin.action_notice'));
    return lines;
}

function renderActionCard({ id, tone, icon, title, description, checked = false }) {
    return `
        <label class="moderation-action-card moderation-action-card--${tone} nui-list-item">
            <input id="${id}" type="checkbox"${checked ? ' checked' : ''}>
            <span class="moderation-action-card__icon" aria-hidden="true">${icon}</span>
            <span class="moderation-action-card__body">
                <span class="moderation-action-card__title nui-list-title">${escapeHTML(title)}</span>
                <span class="moderation-action-card__desc nui-list-meta">${escapeHTML(description)}</span>
            </span>
        </label>`;
}

function moderationFormFieldsHTML({
    prefix = '',
    targetUsers = [],
    postAvailable = false,
    alreadyPrivate = false,
    maskReason = '',
    groupRestricted = false,
    isPost = true,
}) {
    const postCards = [
        postAvailable ? {
            id: `${prefix}moderation-delete-post`,
            tone: 'delete',
            icon: ICONS.trash,
            title: t('admin.action_delete_post'),
            description: t('admin.action_delete_post_desc'),
        } : null,
        postAvailable ? {
            id: `${prefix}moderation-mask-post`,
            tone: 'mask',
            icon: ICONS.preview,
            title: t('admin.action_mask_post'),
            description: t('admin.action_mask_post_desc'),
        } : null,
        postAvailable && !alreadyPrivate && !groupRestricted ? {
            id: `${prefix}moderation-make-private`,
            tone: 'lock',
            icon: ICONS.lock,
            title: t('admin.action_make_private'),
            description: t('admin.action_make_private_desc'),
        } : null,
    ].filter(Boolean);
    const userCards = groupRestricted ? [] : [
        {
            id: `${prefix}moderation-search-exclude`,
            tone: 'shadow',
            icon: ICONS.search_off,
            title: t('admin.action_search_exclude'),
            description: t('admin.action_search_exclude_desc'),
        },
        {
            id: `${prefix}moderation-freeze`,
            tone: 'freeze',
            icon: ICONS.freeze,
            title: t('admin.action_freeze_title'),
            description: t('admin.action_freeze_desc'),
        },
        {
            id: `${prefix}moderation-remove-handle-id`,
            tone: 'profile',
            icon: ICONS.mention,
            title: t('admin.action_remove_handle_id'),
            description: t('admin.action_remove_handle_id_desc'),
        },
        {
            id: `${prefix}moderation-reset-display-name`,
            tone: 'profile',
            icon: ICONS.edit,
            title: t('admin.action_reset_display_name'),
            description: t('admin.action_reset_display_name_desc'),
        },
        {
            id: `${prefix}moderation-reset-bio`,
            tone: 'profile',
            icon: ICONS.post,
            title: t('admin.action_reset_bio'),
            description: t('admin.action_reset_bio_desc'),
        },
        {
            id: `${prefix}moderation-reset-icon`,
            tone: 'profile',
            icon: ICONS.profile_outline,
            title: t('admin.action_reset_icon'),
            description: t('admin.action_reset_icon_desc'),
        },
    ];
    const targetOptions = targetUsers
        .map(
            (u) =>
                `<option value="${Number(u.id)}"${targetUsers.length === 1 ? ' selected' : ''}>${escapeHTML(u.name || `@${u.id}`)} (${escapeHTML(getUserDisplayId(u))})</option>`,
        )
        .join('');
    return `
        ${targetUsers.length > 0 ? `<div class="moderation-action-field nui-field"><label for="${prefix}moderation-target-user">${t('admin.target_user_label')}</label><select id="${prefix}moderation-target-user" class="moderation-target-select nui-input"><option value="">${t('admin.select_placeholder')}</option>${targetOptions}</select><p class="moderation-help-text nui-help-text">${t('admin.target_user_hint')}</p></div>` : ''}
        ${isPost && postCards.length > 0 ? `<fieldset class="moderation-action-group"><legend>${t('admin.group_post_actions')}</legend><div class="moderation-action-grid">${postCards.map((card) => renderActionCard(card)).join('')}</div>${postAvailable ? `<div class="moderation-action-field nui-field"><label for="${prefix}moderation-mask-reason">${t('admin.mask_reason_label')}</label><input id="${prefix}moderation-mask-reason" class="moderation-target-select nui-input" type="text" maxlength="100" value="${escapeHTML(maskReason || '')}"></div>` : ''}</fieldset>` : ''}
        ${userCards.length > 0 ? `<fieldset class="moderation-action-group"><legend>${t('admin.group_user_actions')}</legend><div class="moderation-action-grid">${userCards.map((card) => renderActionCard(card)).join('')}</div><div class="moderation-action-field nui-field"><label for="${prefix}moderation-freeze-reason">${t('admin.freeze_reason_label')}</label><input id="${prefix}moderation-freeze-reason" class="moderation-target-select nui-input" type="text" maxlength="2000" placeholder="${t('admin.freeze_reason_placeholder')}"></div></fieldset>` : ''}
        <fieldset class="moderation-action-group"><legend>${t('admin.notice_label')}</legend><div class="moderation-action-field nui-field"><textarea id="${prefix}moderation-notice" class="moderation-textarea nui-input" maxlength="2000" rows="4" placeholder="${t('admin.notice_placeholder')}"></textarea></div></fieldset>`;
}

function readModerationActions(form, prefix = '', { alreadyMasked = false, currentMaskReason = '' } = {}) {
    const field = (id) => form?.querySelector(`#${CSS.escape(prefix + id)}`);
    const targetUserId = field('moderation-target-user')?.value || null;
    const maskReasonValue = field('moderation-mask-reason')?.value || '';
    const maskPost = Boolean(field('moderation-mask-post')?.checked)
        || (alreadyMasked && maskReasonValue.trim() !== String(currentMaskReason || '').trim());
    return {
        deletePost: Boolean(field('moderation-delete-post')?.checked),
        maskPost,
        maskReason: maskReasonValue,
        makePrivate: Boolean(field('moderation-make-private')?.checked),
        searchExclude: Boolean(field('moderation-search-exclude')?.checked),
        freeze: Boolean(field('moderation-freeze')?.checked),
        freezeReason: field('moderation-freeze-reason')?.value || '',
        removeHandleId: Boolean(field('moderation-remove-handle-id')?.checked),
        resetDisplayName: Boolean(field('moderation-reset-display-name')?.checked),
        resetBio: Boolean(field('moderation-reset-bio')?.checked),
        resetIcon: Boolean(field('moderation-reset-icon')?.checked),
        notice: field('moderation-notice')?.value || '',
        targetUserId: targetUserId ? Number(targetUserId) : null,
    };
}

function renderCurrentPostState(targetState, snapshot) {
    const exists = targetState ? targetState.exists !== false : true;
    const mask = targetState ? Boolean(targetState.mask) : Boolean(snapshot?.post?.mask);
    const lock = targetState ? Boolean(targetState.lock) : Boolean(snapshot?.post?.lock);
    if (!exists) {
        return `<div class="moderation-post-state"><span class="moderation-state-badge moderation-state-badge--deleted nui-badge nui-badge-danger">${t('admin.state_deleted')}</span></div>`;
    }
    const badges = [];
    if (mask) badges.push(`<span class="moderation-state-badge moderation-state-badge--mask nui-badge">${t('admin.state_masked')}</span>`);
    if (lock) badges.push(`<span class="moderation-state-badge moderation-state-badge--lock nui-badge">${t('post.private')}</span>`);
    const ageRating = targetState ? Number(targetState.age_rating || 0) : 0;
    if (ageRating > 0) badges.push(`<span class="moderation-state-badge moderation-state-badge--age nui-badge">${t('admin.state_age_rating', { age: ageRating })}</span>`);
    if (badges.length === 0) {
        return `<p class="moderation-help-text nui-help-text">${t('admin.no_visibility_limit')}</p>`;
    }
    const maskReason = mask && targetState?.mask_reason ? String(targetState.mask_reason).trim() : '';
    const reasonLine = maskReason
        ? `<p class="moderation-help-text nui-help-text">${escapeHTML(maskReason)}</p>`
        : '';
    return `<div class="moderation-post-state">${badges.join('')}</div>${reasonLine}`;
}

export async function showAdminReportsScreen(showScreenFn = null) {
    renderHeader(t('nav.admin_reports'), { back: false });
    showScreenCompat('admin-reports-screen', showScreenFn);

    const contentDiv = document.getElementById('admin-reports-content');
    if (!contentDiv) return;

    const REPORTS_PAGE_SIZE = 50;
    let statusTab = adminReportsStatusTab;
    let filter = 'all';
    let groupFilter = 'all';
    let listGeneration = 0;

    const groupNames = {};
    const listCache = new Map();
    const summaryCache = new Map();
    const summaryRequests = new Map();

    const stateKey = (tab, kind, group) => `${tab}\u0000${kind}\u0000${group}`;
    let activeKey = stateKey(statusTab, filter, groupFilter);

    const fetchAssignedPage = async ({ tab, kind, group, offset }) => {
        const params = { limit: REPORTS_PAGE_SIZE, offset };
        if (tab === 'completed') params.status = 'resolved';
        if (kind !== 'all') params.targetKind = kind;
        if (group !== 'all') params.groupId = group === 'site' ? '' : group;
        return globalThis.NyaitterClientInstance.reports.listAssigned(params);
    };

    const resolveGroupNames = async (reports = []) => {
        const groupIds = new Set(reports.map((report) => report.group_id).filter(Boolean));
        for (const summary of summaryCache.values()) {
            for (const groupId of Object.keys(summary?.by_group || {})) {
                if (groupId) groupIds.add(groupId);
            }
        }
        const missingIds = [...groupIds].filter((groupId) => !groupNames[groupId]);
        if (missingIds.length === 0) return;
        const mineData = await getJoinedGroups().catch(() => null);
        for (const group of Array.isArray(mineData?.groups) ? mineData.groups : []) {
            if (group?.id && group?.name) groupNames[group.id] = group.name;
        }
        for (const groupId of missingIds) {
            if (groupNames[groupId]) continue;
            const groupData = await globalThis.NyaitterClientInstance.groups.get(groupId).catch(() => null);
            if (groupData?.group?.name) groupNames[groupId] = groupData.group.name;
        }
    };

    const currentEntry = () => listCache.get(activeKey) || null;

    const paintChrome = () => {
        view.update({
            statusTab,
            filter,
            groupFilter,
            summary: summaryCache.get(statusTab) || null,
            reports: currentEntry()?.reports || null,
            groupNames,
        });
    };

    const paintList = () => {
        const entry = currentEntry();
        if (!entry) {
            view.showListLoading();
            return;
        }
        view.renderList({
            reports: entry.reports,
            statusTab,
            groupNames,
            hasMore: entry.hasMore,
            emptyMessage: statusTab === 'completed'
                ? t('admin.no_completed_requests')
                : t('admin.no_assigned_requests'),
            formatDate: formatModerationDate,
        });
    };

    const refreshSummary = (tab) => {
        const pending = summaryRequests.get(tab);
        if (pending) return pending;
        const request = (async () => {
            try {
                const data = await globalThis.NyaitterClientInstance.reports.getAssignedSummary({
                    status: tab === 'completed' ? 'resolved' : 'assigned',
                });
                summaryCache.set(tab, data?.summary && typeof data.summary === 'object'
                    ? data.summary
                    : { total: 0, by_target_kind: {}, by_group: {} });
                await resolveGroupNames();
                if (tab === statusTab) paintChrome();
            } catch (_) {
                // 一覧はサマリーが取れなくても表示する。
            } finally {
                summaryRequests.delete(tab);
            }
        })();
        summaryRequests.set(tab, request);
        return request;
    };

    const selectState = () => {
        activeKey = stateKey(statusTab, filter, groupFilter);
        listGeneration += 1;
        paintChrome();
        const cached = listCache.get(activeKey);
        paintList();
        if (cached) return Promise.resolve();

        const generation = listGeneration;
        const key = activeKey;
        const request = { tab: statusTab, kind: filter, group: groupFilter };
        return fetchAssignedPage({ ...request, offset: 0 }).then(async (data) => {
            if (generation !== listGeneration) return;
            const reports = Array.isArray(data?.reports) ? data.reports : [];
            const entry = {
                ...request,
                reports,
                nextOffset: reports.length,
                hasMore: reports.length >= REPORTS_PAGE_SIZE,
                loadingMore: false,
            };
            listCache.set(key, entry);
            await resolveGroupNames(reports);
            if (generation !== listGeneration) return;
            if (key === activeKey) {
                paintChrome();
                paintList();
            }
        }).catch((error) => {
            if (generation !== listGeneration) return;
            console.error('リクエスト一覧の取得に失敗:', error);
            view.showListError(t('admin.requests_load_failed'));
        });
    };

    const loadMore = async () => {
        const key = activeKey;
        const entry = listCache.get(key);
        if (!entry || entry.loadingMore || !entry.hasMore) return;
        entry.loadingMore = true;
        try {
            const moreData = await fetchAssignedPage({
                tab: entry.tab,
                kind: entry.kind,
                group: entry.group,
                offset: entry.nextOffset,
            });
            const moreReports = Array.isArray(moreData?.reports) ? moreData.reports : [];
            const knownIds = new Set(entry.reports.map((report) => String(report.id)));
            entry.reports = [...entry.reports, ...moreReports.filter((report) => !knownIds.has(String(report.id)))];
            entry.nextOffset += moreReports.length;
            entry.hasMore = moreReports.length >= REPORTS_PAGE_SIZE;
            await resolveGroupNames(moreReports);
            if (key === activeKey) {
                paintChrome();
                paintList();
            }
        } catch (error) {
            console.error('リクエスト一覧の追加読み込みに失敗:', error);
            if (key === activeKey) paintList();
        } finally {
            entry.loadingMore = false;
        }
    };

    const view = mountRequestsView(contentDiv, {
        onStatusTabChange: (nextTab) => {
            if (nextTab === statusTab) return;
            statusTab = nextTab;
            adminReportsStatusTab = nextTab;
            filter = 'all';
            groupFilter = 'all';
            void selectState();
            void refreshSummary(nextTab);
        },
        onFilterChange: (nextFilter) => {
            if (nextFilter === filter) return;
            filter = nextFilter;
            void selectState();
        },
        onGroupFilterChange: (nextGroupFilter) => {
            if (nextGroupFilter === groupFilter) return;
            groupFilter = nextGroupFilter;
            void selectState();
        },
        onLoadMore: () => {
            void loadMore();
        },
    });

    void refreshSummary(statusTab);
    await selectState();
    showLoading(false);
}

export async function showAdminReportDetailScreen(reportId, showScreenFn = null) {
    const normalizedReportId = Number(reportId);
    if (!Number.isInteger(normalizedReportId) || normalizedReportId < 1) {
        window.location.hash = '#admin/reports';
        return;
    }
    renderHeader(t('admin.review_report_header'));
    showScreenCompat('admin-reports-screen', showScreenFn);

    const contentDiv = document.getElementById('admin-reports-content');
    if (!contentDiv) return;
    renderLoading(contentDiv);

    try {
        const data = await globalThis.NyaitterClientInstance.reports.get(normalizedReportId);
        const report = data?.report;
        if (!report) throw new Error(t('admin.report_not_found'));
        const snapshot = report.target_snapshot || {};
        const isCompleted = report.status === 'resolved';
        const resolvedDateLine = isCompleted && (report.resolved_at || report.resolution?.handledAt)
            ? `<p class="moderation-help-text nui-help-text">${escapeHTML(formatModerationDate(report.resolved_at || report.resolution.handledAt))}</p>`
            : '';

        if (report.assignment_type === 'verification_application') {
            DOM.pageHeader.querySelector('#page-title').textContent = t('admin.review_verification_title');
            contentDiv.innerHTML = `
                <div class="moderation-review-layout nui-page" data-nui="page">
                    <header class="moderation-detail-head nui-page-heading" data-nui="page-heading">
                        <span class="admin-request-badge admin-request-badge--verify nui-badge">
                            <span class="admin-request-badge__icon" aria-hidden="true">${ICONS.verify}</span>${t('admin.verification_request_badge')}
                        </span>
                        <span class="moderation-detail-head__meta">${t('admin.request_number', { id: Number(report.id) })}</span>
                    </header>
                    <section class="moderation-review-section nui-section" data-nui="section">
                        <h3 class="nui-section-title">${t('admin.applicant')}</h3>
                        ${renderModerationSubject(snapshot.subjectUser)}
                    </section>
                    ${isCompleted ? `
                    <section class="moderation-review-section nui-section" data-nui="section">
                        <h3 class="nui-section-title">${t('admin.resolution_result')}</h3>
                        <div class="moderation-content-evidence">${escapeHTML(report.resolution?.verificationDecision === 'approved' ? t('admin.verification_approved') : t('admin.verification_rejected'))}</div>
                        ${resolvedDateLine}
                    </section>` : `
                    <section class="moderation-review-section nui-section" data-nui="section">
                        <h3 class="nui-section-title">${t('admin.decision')}</h3>
                        <p class="moderation-help-text nui-help-text">${t('admin.verification_approve_note')}</p>
                        <div class="moderation-form-actions nui-actions">
                            <button type="button" class="moderation-submit-button nui-button" data-verification-decision="approved">${t('admin.approve_and_verify')}</button>
                            <button type="button" class="delete-btn nui-button-danger" data-verification-decision="rejected">${t('admin.reject_button')}</button>
                        </div>
                        <p id="verification-decision-error" class="login-modal-message login-modal-error nui-help-text hidden" role="alert"></p>
                    </section>`}
                </div>`;

            document.querySelectorAll('[data-verification-decision]').forEach((button) => {
                button.addEventListener('click', async () => {
                    const decision = button.dataset.verificationDecision;
                    if (
                        !(await showAppConfirm(
                            decision === 'approved'
                                ? t('admin.verification_approve_confirm')
                                : t('admin.verification_reject_confirm'),
                        ))
                    )
                        return;
                    const errorElement = document.getElementById('verification-decision-error');
                    const { error: decisionError } = await globalThis.NyaitterClientInstance.reports.resolve(Number(report.id), { decision }).then(
                        () => ({ error: null }),
                        (error) => ({ error }),
                    );
                    if (decisionError) {
                        if (errorElement) {
                            errorElement.textContent = decisionError.message || t('admin.verification_process_failed');
                            errorElement.classList.remove('hidden');
                        }
                        return;
                    }
                    await showAppAlert(
                        decision === 'approved' ? t('admin.verification_approved') : t('admin.verification_rejected'),
                    );
                    window.location.hash = '#admin/reports';
                });
            });
            return;
        }

        if (report.assignment_type === 'freeze_appeal') {
            DOM.pageHeader.querySelector('#page-title').textContent = t('admin.review_appeal_title');
            contentDiv.innerHTML = `
                <div class="moderation-review-layout nui-page" data-nui="page">
                    <header class="moderation-detail-head nui-page-heading" data-nui="page-heading">
                        <span class="admin-request-badge admin-request-badge--appeal nui-badge">
                            <span class="admin-request-badge__icon" aria-hidden="true">${ICONS.shield}</span>${t('admin.freeze_appeal_badge')}
                        </span>
                        <span class="moderation-detail-head__meta">${t('admin.request_number', { id: Number(report.id) })}</span>
                    </header>
                    <section class="moderation-review-section nui-section" data-nui="section">
                        <h3 class="nui-section-title">${t('admin.appeal_account')}</h3>
                        ${renderModerationSubject(snapshot.subjectUser)}
                    </section>
                    <section class="moderation-review-section nui-section" data-nui="section">
                        <h3 class="nui-section-title">${t('admin.current_freeze_reason')}</h3>
                        <div class="moderation-content-evidence">${escapeHTML(snapshot.freezeReason || t('admin.no_reason_recorded'))}</div>
                    </section>
                    <section class="moderation-review-section nui-section" data-nui="section">
                        <h3 class="nui-section-title">${t('admin.appeal_description')}</h3>
                        <div class="moderation-content-evidence">${escapeHTML(report.description || t('admin.no_description_attached'))}</div>
                    </section>
                    ${isCompleted ? `
                    <section class="moderation-review-section nui-section" data-nui="section">
                        <h3 class="nui-section-title">${t('admin.resolution_result')}</h3>
                        <div class="moderation-content-evidence">${escapeHTML(report.resolution?.appealDecision === 'approved' ? t('admin.appeal_approved') : t('admin.appeal_rejected'))}</div>
                        ${resolvedDateLine}
                    </section>` : `
                    <section class="moderation-review-section nui-section" data-nui="section">
                        <h3 class="nui-section-title">${t('admin.decision')}</h3>
                        <div class="moderation-form-actions nui-actions" id="appeal-decision-actions">
                            <button type="button" class="moderation-submit-button nui-button" data-appeal-decision="approved">${t('admin.approve_and_unfreeze')}</button>
                            <button type="button" class="delete-btn nui-button-danger" data-appeal-decision="rejected">${t('admin.reject_button')}</button>
                        </div>
                        <p id="appeal-decision-error" class="login-modal-message login-modal-error nui-help-text hidden" role="alert"></p>
                    </section>`}
                </div>`;

            document.querySelectorAll('[data-appeal-decision]').forEach((button) => {
                button.addEventListener('click', async () => {
                    const decision = button.dataset.appealDecision;
                    if (
                        !(await showAppConfirm(
                            decision === 'approved'
                                ? t('admin.appeal_approve_confirm')
                                : t('admin.appeal_reject_confirm'),
                        ))
                    )
                        return;
                    const errorElement = document.getElementById('appeal-decision-error');
                    const { error: decisionError } = await globalThis.NyaitterClientInstance.reports.resolve(Number(report.id), { decision }).then(
                        () => ({ error: null }),
                        (error) => ({ error }),
                    );
                    if (decisionError) {
                        if (errorElement) {
                            errorElement.textContent = decisionError.message || t('admin.appeal_process_failed');
                            errorElement.classList.remove('hidden');
                        }
                        return;
                    }
                    await showAppAlert(
                        decision === 'approved'
                            ? t('admin.appeal_approved')
                            : t('admin.appeal_rejected'),
                    );
                    window.location.hash = '#admin/reports';
                });
            });
            return;
        }

        const targetUsers = snapshot.subjectUser ? [snapshot.subjectUser] : snapshot.dm?.members || [];
        const selectableUsers = targetUsers.filter((u) => Number.isInteger(Number(u?.id)));

        const dmEvidence =
            (snapshot.dm?.recentMessages || [])
                .map((m) => renderDmEvidenceRow(m, new Map((snapshot.dm?.members || []).map(member => [Number(member?.id), member?.name]))))
                .join('') || t('admin.no_message_evidence');

        const hubSetEvidence = snapshot.hubEmojiSet
            ? `<div class="moderation-content-evidence">${escapeHTML(snapshot.hubEmojiSet.name || '')}${snapshot.hubEmojiSet.summary ? `<br>${escapeHTML(snapshot.hubEmojiSet.summary)}` : ''}</div>${(snapshot.hubEmojiSet.emojis || []).length > 0 ? `<div class="moderation-content-evidence">${(snapshot.hubEmojiSet.emojis || []).map((emoji) => escapeHTML(emoji.name || emoji.id)).join('、')}</div>` : ''}`
            : '';
        const hubThemeEvidence = snapshot.hubTheme
            ? `<div class="moderation-content-evidence">${escapeHTML(snapshot.hubTheme.name || '')}${snapshot.hubTheme.summary ? `<br>${escapeHTML(snapshot.hubTheme.summary)}` : ''}</div>${Object.keys(snapshot.hubTheme.colors || {}).length > 0 ? `<div class="moderation-content-evidence">${Object.entries(snapshot.hubTheme.colors || {}).map(([key, value]) => `${escapeHTML(key)}: ${escapeHTML(String(value))}`).join('<br>')}</div>` : ''}`
            : '';

        const isPost = report.target_kind === 'post';
        const targetState = report.target_state || null;
        const postAvailable = isPost && (!targetState || targetState.exists !== false);
        const alreadyMasked = targetState ? Boolean(targetState.mask) : Boolean(snapshot.post?.mask);
        const alreadyPrivate = targetState ? Boolean(targetState.lock) : Boolean(snapshot.post?.lock);
        const groupId = report.group_id || snapshot.post?.groupId || null;
        const isGroupReport = Boolean(groupId);
        const groupRestricted = isGroupReport;
        let groupName = '';
        if (groupId) {
            const groupData = await globalThis.NyaitterClientInstance.groups.get(groupId).catch(() => null);
            groupName = groupData?.group?.name || '';
        }

        const postStateSection = isPost
            ? `<section class="moderation-review-section nui-section" data-nui="section">
                   <h3 class="nui-section-title">${t('admin.post_current_state')}</h3>
                   ${renderCurrentPostState(targetState, snapshot)}
               </section>`
            : '';

        const reasonEntries = Array.isArray(report.reports) && report.reports.length > 0
            ? report.reports
            : [{ description: report.description || '', created_at: report.created_at || null }];
        const reasonsSection = `
                <section class="moderation-review-section nui-section" data-nui="section">
                    <h3 class="nui-section-title">${t('admin.report_reason')}</h3>
                    ${reasonEntries.map((entry) => `
                    <div class="moderation-content-evidence">${escapeHTML(entry.description || t('admin.no_description_attached'))}</div>
                    ${reasonEntries.length > 1 && entry.created_at ? `<p class="moderation-help-text nui-help-text">${escapeHTML(formatModerationDate(entry.created_at))}</p>` : ''}`).join('')}
                </section>`;

        const applied = report.resolution?.applied || {};
        const resultLines = [];
        if (applied.deletePost) resultLines.push(t('admin.action_delete_post'));
        if (applied.maskPost) resultLines.push(t('admin.action_mask_post'));
        if (applied.makePrivate) resultLines.push(t('admin.action_make_private'));
        if (applied.searchExclude) resultLines.push(t('admin.action_search_exclude'));
        if (applied.freeze) resultLines.push(t('admin.action_freeze_title'));
        if (applied.removeHandleId) resultLines.push(t('admin.action_remove_handle_id'));
        if (applied.resetDisplayName) resultLines.push(t('admin.action_reset_display_name'));
        if (applied.resetBio) resultLines.push(t('admin.action_reset_bio'));
        if (applied.resetIcon) resultLines.push(t('admin.action_reset_icon'));
        if (applied.notice) resultLines.push(t('admin.action_notice'));
        if (report.resolution?.falseReport) resultLines.push(t('admin.resolution_false_report'));
        if (resultLines.length === 0) resultLines.push(t('admin.resolution_no_action'));
        const undoneInfo = report.resolution?.undone || null;
        const hasReversibleAction = Boolean(applied.maskPost || applied.makePrivate || applied.searchExclude || applied.freeze || applied.removeHandleId || applied.resetDisplayName || applied.resetBio || applied.resetIcon);
        const resultSection = `
                <section class="moderation-review-section nui-section" data-nui="section">
                    <h3 class="nui-section-title">${t('admin.resolution_result')}</h3>
                    <div class="moderation-content-evidence">${resultLines.map((line) => escapeHTML(line)).join('<br>')}</div>
                    ${resolvedDateLine}
                    ${undoneInfo ? `<p class="moderation-help-text nui-help-text">${t('admin.undone_label')}${undoneInfo.at ? ` · ${escapeHTML(formatModerationDate(undoneInfo.at))}` : ''}</p>` : hasReversibleAction ? `<div class="moderation-form-actions nui-actions"><button type="button" id="moderation-undo-button" class="nui-button-secondary">${t('admin.undo_resolution')}</button></div><p id="moderation-undo-error" class="login-modal-message login-modal-error nui-help-text hidden" role="alert"></p>` : ''}
                </section>`;

        const evidence =
            isPost
                ? `<div class="moderation-review-section nui-section" data-nui="section"><h3 class="nui-section-title">${t('admin.reported_post')}</h3><div class="moderation-reported-post" id="moderation-reported-post"></div></div>`
                : report.target_kind === 'dm_message'
                  ? `<div class="moderation-review-section nui-section" data-nui="section"><h3 class="nui-section-title">${t('admin.reported_dm_message')}</h3>${renderModerationSubject(snapshot.subjectUser)}${renderReportedDmEvidence(snapshot)}</div>`
                  : report.target_kind === 'dm'
                    ? `<div class="moderation-review-section nui-section" data-nui="section"><h3 class="nui-section-title">${t('admin.reported_dm')}</h3><div class="moderation-content-evidence">${dmEvidence}</div></div>`
                    : report.target_kind === 'hub_emoji_set'
                      ? `<div class="moderation-review-section nui-section" data-nui="section"><h3 class="nui-section-title">${t('admin.reported_emoji_set')}</h3>${renderModerationSubject(snapshot.subjectUser)}${hubSetEvidence}</div>`
                      : report.target_kind === 'hub_theme'
                        ? `<div class="moderation-review-section nui-section" data-nui="section"><h3 class="nui-section-title">${t('admin.reported_theme')}</h3>${renderModerationSubject(snapshot.subjectUser)}${hubThemeEvidence}</div>`
                        : `<div class="moderation-review-section nui-section" data-nui="section"><h3 class="nui-section-title">${t('admin.reported_user')}</h3>${renderModerationSubject(snapshot.subjectUser)}</div>`;



        contentDiv.innerHTML = `
            <div class="moderation-review-layout nui-page" data-nui="page">
                <header class="moderation-detail-head nui-page-heading" data-nui="page-heading">
                    <span class="admin-request-badge admin-request-badge--report nui-badge">
                        <span class="admin-request-badge__icon" aria-hidden="true">${ICONS.report}</span>${snapshot.direct ? t('admin.direct_badge') : snapshot.automod ? t('admin.automod_badge') : t('admin.report_badge')}
                    </span>
                    <span class="admin-request-target">${escapeHTML(moderationTargetLabel(report.target_kind))}</span>
                    ${groupName ? `<span class="admin-request-target">${escapeHTML(groupName)}</span>` : ''}
                    <span class="moderation-detail-head__meta">${t('admin.request_number', { id: Number(report.id) })}</span>
                </header>
                ${reasonsSection}
                ${evidence}
                ${postStateSection}
                ${isCompleted ? resultSection : `
                <section class="moderation-review-section moderation-review-section--actions nui-section" data-nui="section">
                    <h3 class="nui-section-title">${t('admin.response')}</h3>
                    <p class="moderation-help-text nui-help-text">${t('admin.response_hint')}</p>
                    <form id="moderation-resolution-form" class="nui-form" data-report-id="${Number(report.id)}" data-nui="form">
                        ${moderationFormFieldsHTML({
                            targetUsers: selectableUsers,
                            postAvailable,
                            alreadyPrivate,
                            maskReason: targetState?.mask_reason || '',
                            groupRestricted,
                            isPost,
                        })}
                        <div class="moderation-form-actions nui-actions"><button type="submit" class="moderation-submit-button nui-button">${t('admin.complete_response')}</button></div>
                        <p id="moderation-resolution-error" class="login-modal-message login-modal-error nui-help-text hidden" role="alert"></p>
                    </form>
                </section>`}
            </div>`;

        if (isPost) {
            const host = document.getElementById('moderation-reported-post');
            const reportedPost = reportedPostForRender(snapshot);
            const postElement = reportedPost
                ? await renderPost(reportedPost, reportedPost.author, { readOnly: true }).catch(() => null)
                : null;
            if (host && postElement) {
                host.replaceChildren(postElement);
            } else if (host) {
                host.innerHTML = `${renderModerationSubject(snapshot.subjectUser)}<div class="moderation-content-evidence">${moderationEvidenceText(postTextWithoutUrlAttachments(snapshot.post?.content))}</div>`;
            }
        }

        const form = document.getElementById('moderation-resolution-form');
        form?.addEventListener('submit', async (event) => {
            event.preventDefault();
            const errorElement = document.getElementById('moderation-resolution-error');
            const actions = readModerationActions(form, '', {
                alreadyMasked,
                currentMaskReason: targetState?.mask_reason || '',
            });

            if (errorElement) errorElement.classList.add('hidden');
            const summary = moderationActionSummary(actions);
            const confirmation = summary.length > 0
                ? t('admin.resolve_confirm', { items: summary.join('\n・') })
                : t('admin.resolve_confirm_none');
            if (!(await showAppConfirm(confirmation))) return;

            const submit = form.querySelector('button[type="submit"]');
            if (submit) submit.disabled = true;
            const { error: resolveError } = await globalThis.NyaitterClientInstance.reports.resolve(Number(report.id), { actions }).then(
                () => ({ error: null }),
                (error) => ({ error }),
            );
            if (submit) submit.disabled = false;
            if (resolveError) {
                if (errorElement) {
                    errorElement.textContent = resolveError.message || t('admin.resolve_failed');
                    errorElement.classList.remove('hidden');
                }
                return;
            }
            await showAppAlert(t('admin.resolve_done'));
            window.location.hash = '#admin/reports';
        });

        document.getElementById('moderation-undo-button')?.addEventListener('click', async () => {
            if (!(await showAppConfirm(t('admin.undo_confirm')))) return;
            const errorElement = document.getElementById('moderation-undo-error');
            const { error: undoError } = await globalThis.NyaitterClientInstance.reports.undo(Number(report.id)).then(
                () => ({ error: null }),
                (error) => ({ error }),
            );
            if (undoError) {
                if (errorElement) {
                    errorElement.textContent = undoError.message || t('admin.undo_failed');
                    errorElement.classList.remove('hidden');
                }
                return;
            }
            await showAppAlert(t('admin.undo_done'));
            await showAdminReportDetailScreen(Number(report.id));
        });
    } catch (error) {
        console.error('報告詳細の取得に失敗:', error);
        contentDiv.innerHTML = `<div class="admin-requests-container nui-page" data-nui="page"><p class="error-message nui-empty-text">${t('admin.report_detail_failed')}</p></div>`;
    } finally {
        showLoading(false);
    }
}

export async function showAdminLogsScreen(showScreenFn = null) {
    renderHeader(t('settings.apps.scope.access_log'));
    showScreenCompat('admin-logs-screen', showScreenFn);

    const contentDiv = document.getElementById('admin-logs-content');
    if (!contentDiv) return;
    contentDiv.innerHTML = '';

    setIsLoadingMore(false);
    const LOGS_PER_PAGE = 30;
    const timestamps = new Intl.DateTimeFormat('ja-JP', {
        timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    let currentPage = 0;
    let hasMore = true;

    const trigger = document.createElement('div');
    trigger.className = 'load-more-trigger';
    contentDiv.appendChild(trigger);

    let preloadLogsPromise = null;
    const triggerPreloadNextLogs = (nextPage) => {
        if (!hasMore) return;
        const nextOffset = nextPage * LOGS_PER_PAGE;
        preloadLogsPromise = globalThis.NyaitterClientInstance.users
            .getLogs({ limit: LOGS_PER_PAGE, offset: nextOffset })
            .then(
                (data) => ({ data: data?.logs || [], error: null }),
                (error) => ({ data: null, error }),
            )
            .catch(() => null);
    };

    const loadMoreLogs = async () => {
        if (getIsLoadingMore() || !hasMore) return;
        setIsLoadingMore(true);
        trigger.innerHTML = '<div class="spinner"></div>';

        try {
            const offset = currentPage * LOGS_PER_PAGE;
            let data;
            let error;
            if (preloadLogsPromise) {
                const res = await preloadLogsPromise;
                preloadLogsPromise = null;
                data = res?.data;
                error = res?.error;
            } else {
                const res = await globalThis.NyaitterClientInstance.users
                    .getLogs({ limit: LOGS_PER_PAGE, offset })
                    .then(
                        (data) => ({ data: data?.logs || [], error: null }),
                        (error) => ({ data: null, error }),
                    );
                data = res?.data;
                error = res?.error;
            }

            if (error) {
                console.error('ログの取得に失敗:', error);
                trigger.innerHTML = `<p class="error-message nui-empty-text">${escapeHTML(error.message)}</p>`;
                hasMore = false;
                return;
            }

            if (data && data.length > 0) {
                const rows = document.createDocumentFragment();
                data.forEach((log) => {
                    const date = new Date(log.log_time);
                    const timestamp = Number.isNaN(date.getTime()) ? date.toString() : timestamps.format(date);
                    const logItem = document.createElement('div');
                    logItem.className = 'widget-item nui-list-item admin-log-row';
                    logItem.innerHTML = `
                        <div><strong>SCID:</strong> ${escapeHTML(log.scratch_id)} (#${escapeHTML(log.nyaitter_id)})</div>
                        <time class="nui-help-text"${Number.isNaN(date.getTime()) ? '' : ` datetime="${date.toISOString()}"`}>${timestamp}</time>
                        <code class="nui-help-text">${t('admin.identifier_label')}${escapeHTML(log.masked_ip_uuid)}</code>
                    `;
                    rows.appendChild(logItem);
                });
                contentDiv.insertBefore(rows, trigger);
                currentPage++;
            }

            if (!data || data.length < LOGS_PER_PAGE) {
                hasMore = false;
                trigger.innerHTML =
                    contentDiv.children.length > 1
                        ? t('admin.logs_all_loaded')
                        : t('admin.logs_none');
                if (getPostLoadObserver()) getPostLoadObserver().disconnect();
            } else {
                trigger.innerHTML = '';
                triggerPreloadNextLogs(currentPage);
                requestAnimationFrame(() => {
                    if (!hasMore || getIsLoadingMore()) return;
                    const rect = trigger.getBoundingClientRect();
                    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
                    if (rect.top <= vh + 300 && rect.bottom >= -300) {
                        void loadMoreLogs();
                    }
                });
            }
        } finally {
            setIsLoadingMore(false);
        }
    };

    setPostLoadObserver(
        createViewportObserver(
            (entries) => {
                if (entries[0].isIntersecting) void loadMoreLogs();
            },
            { rootMargin: '240px' },
        ),
    );
    getPostLoadObserver().observe(trigger);
    showLoading(false);
}

export async function adminToggleVerify(targetUser) {
    const newVerifyStatus = !targetUser.verify;
    const actionText = newVerifyStatus ? t('settings.verification.title') : t('admin.verify_revoke');

    if (await showAppConfirm(t('admin.verify_confirm', { action: actionText }))) {
        const { error } = await globalThis.NyaitterClientInstance.users
            .updateUser(targetUser.id, { verify: newVerifyStatus })
            .then(
                (data) => {
                    const user = data?.user || data;
                    if (user && Number.isInteger(Number(user.id))) cacheUser(user);
                    return { error: null };
                },
                (error) => ({ error }),
            );
        if (error) {
            showAppAlert(t('admin.action_failed', { action: actionText, message: error.message }));
        } else {
            await showAppAlert(t('admin.verify_done', { action: actionText }));
            window.location.reload();
        }
    }
}

export async function adminSendNotice(targetUserId) {
    if (!(await showAppConfirm(t('admin.notice_confirm')))) return;
    await sendNotification(targetUserId, 'admin_notice', { kind: 'route', value: '#notifications' });
    showAppAlert(t('admin.notice_sent'));
}

export async function adminToggleShadow(targetUser) {
    const newShadowStatus = !targetUser.shadow;
    const actionText = newShadowStatus ? t('admin.enable') : t('settings.general.disable');

    if (await showAppConfirm(t('admin.shadow_confirm', { action: actionText }))) {
        const { data, error } = await globalThis.NyaitterClientInstance.users
            .updateUserStatus(targetUser.id, { shadow: newShadowStatus })
            .then(
                (data) => ({ data, error: null }),
                (error) => ({ data: null, error }),
            );
        if (error) {
            showAppAlert(t('admin.action_failed', { action: actionText, message: error.message }));
        } else {
            targetUser.shadow = data?.status?.shadow === undefined
                ? newShadowStatus
                : Boolean(data.status.shadow);
            await showAppAlert(t('admin.shadow_done', { action: actionText }));
            window.location.reload();
        }
    }
}

export async function adminFreezeAccount(targetUserId) {
    const reason = await showAppPrompt(t('admin.freeze_reason_prompt'));
    if (reason && reason.trim()) {
        if (await showAppConfirm(t('admin.freeze_confirm', { reason }))) {
            try {
                await globalThis.NyaitterClientInstance.users.updateUser(targetUserId, { freeze: reason.trim() });
                await showAppAlert(t('admin.freeze_done'));
                window.location.reload();
            } catch (error) {
                showAppAlert(t('admin.freeze_failed', { message: error.message }));
            }
        }
    } else {
        showAppAlert(t('admin.freeze_reason_required'));
    }
}

export async function adminUnfreezeAccount(targetUserId) {
    if (!(await showAppConfirm(t('admin.unfreeze_confirm')))) return;
    try {
        await globalThis.NyaitterClientInstance.users.updateUser(targetUserId, { freeze: null });
    } catch (error) {
        showAppAlert(t('admin.unfreeze_failed', { message: error.message }));
        return;
    }
    await showAppAlert(t('admin.unfreeze_done'));
    window.location.reload();
}

let reportPreviewSession = null;
globalThis.document?.addEventListener('current-user-change', () => {
    if (reportPreviewSession && (getCurrentUser()?.id !== reportPreviewSession.owner
        || globalThis.NyaitterClientInstance !== reportPreviewSession.client)) closeReportModal();
});

export async function openReportModal({ targetKind, targetId, targetLabel }) {
    if (!getCurrentUser()) {
        openLoginModal();
        return;
    }
    await ensureModalsShell().catch(() => {});
    const modal = document.getElementById('report-modal');
    const form = document.getElementById('report-form');
    const description = document.getElementById('report-description');
    const target = document.getElementById('report-modal-target');
    const errorElement = document.getElementById('report-modal-error');
    if (!modal || !form || !description || !target) return;

    reportPreviewSession?.controller.abort();
    reportPreviewSession?.container?.remove();
    const controller = new AbortController();
    const client = globalThis.NyaitterClientInstance;
    const owner = getCurrentUser()?.id;
    const session = { controller, container: null, owner, client };
    reportPreviewSession = session;
    const current = () => reportPreviewSession === session && !controller.signal.aborted
        && getCurrentUser()?.id === owner && globalThis.NyaitterClientInstance === client;
    const isDmMessage = targetKind === 'dm_message';
    const submit = form.querySelector('button[type="submit"]');
    let prepared = null;
    let confirmation = null;
    let submitting = false;
    document.getElementById('report-dm-evidence')?.remove();
    form.reset();
    errorElement?.classList.add('hidden');
    if (submit) submit.disabled = isDmMessage;
    target.textContent = t('admin.report_target', { target: targetLabel });
    modal.classList.remove('hidden');
    trackModalOpen('report', closeReportModal);
    if (!isDmMessage) description.focus();

    modal.querySelector('.modal-close-btn').onclick = closeReportModal;
    modal.querySelector('[data-action="close-report-modal"]').onclick = closeReportModal;
    modal.onclick = (event) => {
        if (event.target === modal) closeReportModal();
    };
    const showError = message => {
        if (!current() || !errorElement) return;
        errorElement.textContent = message;
        errorElement.classList.remove('hidden');
    };

    form.onsubmit = async (event) => {
        event.preventDefault();
        if (!current() || submitting || (isDmMessage && (!prepared?.targetReadable || !confirmation?.checked))) return;
        submitting = true;
        if (submit) submit.disabled = true;
        errorElement?.classList.add('hidden');
        const payload = isDmMessage
            ? client.request('POST', '/reports', { body: {
                target_kind: targetKind,
                target_id: String(targetId),
                description: description.value,
                dm_message_evidence: prepared.submission,
            }, signal: controller.signal })
            : client.reports.create({
                targetKind,
                targetId: ['dm', 'hub_emoji_set', 'hub_theme'].includes(targetKind) ? String(targetId) : Number(targetId),
                description: description.value,
            });
        const { error } = await payload.then(() => ({ error: null }), error => ({ error }));
        if (!current()) return;
        submitting = false;
        if (submit) submit.disabled = isDmMessage && !confirmation?.checked;
        if (error) {
            showError(error.message || String(error) || t('admin.report_send_failed'));
            return;
        }
        closeReportModal();
        await showAppAlert(t('admin.report_sent'));
    };

    if (isDmMessage) {
        const container = document.createElement('section');
        container.id = 'report-dm-evidence';
        container.className = 'dm-report-evidence-preview';
        container.setAttribute('aria-live', 'polite');
        session.container = container;
        container.textContent = t('admin.dm_evidence_loading');
        form.insertBefore(container, form.firstElementChild);
        try {
            const { prepareDmReportEvidence } = await import('../modules/dmReportEvidence.js');
            prepared = await prepareDmReportEvidence(client, targetId, { signal: controller.signal });
            if (!current()) return;
            container.innerHTML = `
                <p class="report-modal-note">${escapeHTML(t('admin.dm_evidence_disclosure'))}</p>
                <div class="dm-report-evidence-list">${prepared.rows.map(row => renderDmEvidenceRow(row)).join('')}</div>
                <label class="dm-report-evidence-confirm"><input type="checkbox" ${prepared.targetReadable ? '' : 'disabled'}> <span>${escapeHTML(t('admin.dm_evidence_confirm'))}</span></label>
            `;
            confirmation = container.querySelector('input');
            confirmation.addEventListener('change', () => {
                if (submit && current()) submit.disabled = submitting || !prepared.targetReadable || !confirmation.checked;
            });
            if (!prepared.targetReadable) showError(t('admin.dm_evidence_target_required'));
        } catch (_) {
            if (!current()) return;
            container.textContent = t('admin.dm_evidence_load_failed');
            showError(t('admin.dm_evidence_target_required'));
        }
    }
}

export function closeReportModal() {
    const session = reportPreviewSession;
    reportPreviewSession = null;
    session?.controller.abort();
    session?.container?.remove();
    const form = document.getElementById('report-form');
    if (form) { form.onsubmit = null; form.reset(); }
    const modal = document.getElementById('report-modal');
    modal?.classList.add('hidden');
    trackModalClose('report');
}

export async function openModerationModal({ post, user, onDone } = {}) {
    const currentUser = getCurrentUser();
    if (!currentUser || (!post && !user)) return;
    if (user && !currentUser.admin) return;
    await ensureModalsShell().catch(() => {});
    const modal = document.getElementById('moderation-modal');
    const form = document.getElementById('moderation-direct-form');
    const fields = document.getElementById('moderation-direct-fields');
    const target = document.getElementById('moderation-modal-target');
    const errorElement = document.getElementById('moderation-direct-error');
    if (!modal || !form || !fields) return;

    const targetUser = post ? (post.author || post.user || {}) : user;
    const targetUserId = Number(targetUser.id ?? post?.userId ?? post?.userid);
    const targetUsers = Number.isInteger(targetUserId) && targetUserId > 0
        ? [{ id: targetUserId, name: targetUser.name || '', handle_id: targetUser.handle_id || null, handle: targetUser.handle || null }]
        : [];
    fields.innerHTML = moderationFormFieldsHTML({
        prefix: 'direct-',
        targetUsers,
        postAvailable: Boolean(post),
        alreadyPrivate: Boolean(post?.lock),
        maskReason: post?.mask_reason || '',
        groupRestricted: Boolean(post && (post.groupId ?? post.group_id)),
        isPost: Boolean(post),
    });
    if (target) target.textContent = targetUser.name || '';
    errorElement?.classList.add('hidden');
    modal.classList.remove('hidden');
    trackModalOpen('moderation', closeModerationModal);

    modal.querySelector('.modal-close-btn').onclick = closeModerationModal;
    modal.querySelector('[data-action="close-moderation-modal"]').onclick = closeModerationModal;
    modal.onclick = (event) => {
        if (event.target === modal) closeModerationModal();
    };

    form.onsubmit = async (event) => {
        event.preventDefault();
        const actions = readModerationActions(form, 'direct-', {
            alreadyMasked: Boolean(post?.mask),
            currentMaskReason: post?.mask_reason || '',
        });
        if (actions.targetUserId == null && targetUsers.length === 1) {
            actions.targetUserId = targetUsers[0].id;
        }
        const summary = moderationActionSummary(actions);
        const confirmation = summary.length > 0
            ? t('admin.resolve_confirm', { items: summary.join('\n・') })
            : t('admin.resolve_confirm_none');
        if (!(await showAppConfirm(confirmation))) return;
        const submit = form.querySelector('button[type="submit"]');
        if (submit) submit.disabled = true;
        errorElement?.classList.add('hidden');
        const { data, error } = await globalThis.NyaitterClientInstance.reports.moderateDirectly(
            post ? { postId: Number(post.id), actions } : { targetUserId, actions },
        ).then(
            (data) => ({ data, error: null }),
            (error) => ({ data: null, error }),
        );
        if (submit) submit.disabled = false;
        if (error) {
            if (errorElement) {
                errorElement.textContent = error.message || t('admin.resolve_failed');
                errorElement.classList.remove('hidden');
            }
            return;
        }
        closeModerationModal();
        await showAppAlert(t('admin.resolve_done'));
        if (typeof onDone === 'function') await onDone(data?.report?.resolution?.applied || {});
    };
}

export function closeModerationModal() {
    const modal = document.getElementById('moderation-modal');
    modal?.classList.add('hidden');
    trackModalClose('moderation');
}
