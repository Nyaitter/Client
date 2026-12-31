import { t } from './i18n.js';
import { getCurrentUser } from '../state.js';
import { getActiveScreenContext } from '../screenManager.js';
import { escapeHTML, showAppAlert } from '../utils/helpers.js';

const pollViews = new WeakMap();
let nextPollFormId = 0;

export function formatPollRemainingTime(expiresAt) {
    if (!expiresAt) return t('post.poll_no_expiry');
    const diff = new Date(expiresAt).getTime() - Date.now();
    if (diff <= 0) return t('post.poll_ended');
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    if (days > 0) return t('post.duration_days', { days });
    if (hours > 0) return t('post.duration_hours', { hours });
    return t('post.duration_minutes', { minutes: Math.max(1, minutes) });
}

export function renderPostPoll(parentContainer, poll, post = null, attachment = null) {
    if (!poll || !parentContainer) return;

    let pollContainer = parentContainer.querySelector(`.post-poll-container[data-poll-id="${CSS.escape(String(poll.id))}"]`);
    if (!pollContainer) {
        pollContainer = document.createElement('div');
        pollContainer.className = 'post-poll-container nui-card';
        pollContainer.dataset.nui = 'card';
        pollContainer.dataset.pollId = String(poll.id);
        pollContainer.addEventListener('click', (e) => {
            e.stopPropagation();
        });
        parentContainer.appendChild(pollContainer);
    }

    let view = pollViews.get(pollContainer);
    if (!view) {
        view = { inputName: 'poll_choice_' + nextPollFormId++ };
        pollViews.set(pollContainer, view);
    }
    const currentUser = getCurrentUser();
    const viewerId = currentUser?.id;
    view.poll = poll;
    view.post = post;
    view.attachment = attachment;
    const isExpired = Boolean(poll.is_expired);
    const hasVoted = Boolean(poll.has_voted);
    const showResultsBeforeVoting = Boolean(poll.show_results_before_voting);
    const isViewingResults = Boolean(pollContainer._isViewingResults);

    // 結果表示モード条件:
    // 1. 期限終了
    // 2. 投票済み
    // 3. 未ログイン
    // 4. 結果閲覧可能 かつ 閲覧ボタンを押下
    const showResults = isExpired || hasVoted || !currentUser || isViewingResults;

    let html = `<div class="post-poll-title">${escapeHTML(poll.title || t('post.poll_fallback'))}</div>`;

    if (!showResults) {
        const inputType = poll.allow_multiple ? 'checkbox' : 'radio';
        const { inputName } = view;

        html += `<form class="post-poll-form">`;
        for (const opt of (poll.options || [])) {
            html += `
                <label class="post-poll-option-label">
                    <input type="${inputType}" name="${inputName}" value="${escapeHTML(opt.id)}" class="poll-option-input">
                    <span>${escapeHTML(opt.text)}</span>
                </label>
            `;
        }

        if (poll.allow_other) {
            html += `
                <div class="post-poll-other-wrapper">
                    <label class="post-poll-option-label">
                        <input type="${inputType}" name="${inputName}" value="-1" class="poll-option-input poll-other-radio">
                        <span>${t('post.poll_other')}</span>
                    </label>
                    <input type="text" class="post-poll-other-input nui-input hidden" placeholder="${t('post.poll_other_placeholder')}" maxlength="200">
                </div>
            `;
        }

        html += `
            <div class="post-poll-actions">
                <button type="submit" class="post-poll-vote-btn nui-button" data-nui="button" disabled>${t('post.poll_vote')}</button>
                ${showResultsBeforeVoting ? `<button type="button" class="post-poll-view-results-btn nui-button-secondary" data-nui="button-secondary">${t('post.poll_view_results')}</button>` : ''}
            </div>
        </form>`;
    } else {
        html += `<div class="post-poll-results">`;
        const myVotes = new Set((poll.my_votes || []).map(Number));

        for (const opt of (poll.options || [])) {
            const isMyVote = myVotes.has(Number(opt.id));
            const percent = Number(opt.percentage || 0);
            html += `
                <div class="post-poll-result-row ${isMyVote ? 'voted' : ''}">
                    <div class="post-poll-progress-fill" style="width: ${percent}%;"></div>
                    <div class="post-poll-result-content">
                        <div class="post-poll-result-text">
                            ${isMyVote ? '<span class="post-poll-result-badge"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg></span>' : ''}
                            <span>${escapeHTML(opt.text)}</span>
                        </div>
                        <div class="post-poll-result-percent">
                            ${percent}% <span style="font-size: 0.8rem; font-weight: normal; color: var(--secondary-text-color);">${t('post.poll_votes', { count: Number(opt.votes_count) || 0 })}</span>
                        </div>
                    </div>
                </div>
            `;
        }

        if (poll.allow_other && (poll.other_count > 0 || poll.other_votes?.length > 0)) {
            const isMyVote = myVotes.has(-1);
            const percent = Number(poll.other_percentage || 0);
            html += `
                <div class="post-poll-result-row ${isMyVote ? 'voted' : ''}">
                    <div class="post-poll-progress-fill" style="width: ${percent}%;"></div>
                    <div class="post-poll-result-content">
                        <div class="post-poll-result-text">
                            ${isMyVote ? '<span class="post-poll-result-badge"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg></span>' : ''}
                            <span>${t('post.poll_other')}</span>
                        </div>
                        <div class="post-poll-result-percent">
                            ${percent}% <span style="font-size: 0.8rem; font-weight: normal; color: var(--secondary-text-color);">${t('post.poll_votes', { count: Number(poll.other_count) || 0 })}</span>
                        </div>
                    </div>
                </div>
            `;

            if (poll.other_votes && poll.other_votes.length > 0) {
                html += `
                    <div class="post-poll-other-list">
                        <div class="post-poll-other-list-title">${t('post.poll_other_answers')}</div>
                        <div class="post-poll-other-items">
                            ${poll.other_votes.map((v) => `<div class="post-poll-other-item">${escapeHTML(v.text)}</div>`).join('')}
                        </div>
                    </div>
                `;
            }
        }

        html += `</div>`;
    }

    const totalVotes = Number(poll.total_votes) || 0;
    const totalVoters = Number(poll.total_voters) || 0;
    let expiryText = '';
    if (isExpired) {
        expiryText = t('post.poll_final_results');
    } else if (poll.expires_at) {
        expiryText = t('post.poll_time_left', { time: formatPollRemainingTime(poll.expires_at) });
    } else {
        expiryText = t('post.poll_no_expiry_suffix');
    }

    html += `
        <div class="post-poll-footer">
            <span>${t('post.poll_voters', { voters: totalVoters, votes: totalVotes })} ${expiryText}</span>
            ${showResults && !isExpired && !hasVoted && currentUser && isViewingResults ? `<button type="button" class="post-poll-back-to-vote-btn nui-button-secondary" data-nui="button-secondary">${t('post.poll_vote')}</button>` : ''}
        </div>
    `;

    if (view.html === html && view.viewerId === viewerId) return;
    view.html = html;
    view.viewerId = viewerId;
    pollContainer.innerHTML = html;
    const renderCurrentPoll = () => renderPostPoll(parentContainer, view.poll, view.post, view.attachment);

    // イベント設定
    if (!showResults) {
        const form = pollContainer.querySelector('.post-poll-form');
        const voteBtn = form?.querySelector('.post-poll-vote-btn');
        const otherRadio = form?.querySelector('.poll-other-radio');
        const otherInput = form?.querySelector('.post-poll-other-input');
        const viewResultsBtn = form?.querySelector('.post-poll-view-results-btn');
        let submitting = false;
        const sameFormAndViewer = () => form.isConnected && getCurrentUser()?.id === viewerId;

        const choiceInputs = [...form.querySelectorAll('.poll-option-input')];
        const updateVoteButtonState = () => {
            const count = choiceInputs.reduce((sum, input) => sum + Number(input.checked), 0);
            const isOtherChecked = otherRadio?.checked;
            const otherVal = otherInput?.value.trim() || '';

            otherInput?.classList.toggle('hidden', !isOtherChecked);
            voteBtn.disabled = submitting || count === 0 || (isOtherChecked && count === 1 && !otherVal);
        };

        form.addEventListener('change', (event) => {
            if (event.target.matches('.poll-option-input')) updateVoteButtonState();
        });
        otherInput?.addEventListener('input', updateVoteButtonState);

        viewResultsBtn?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (submitting) return;
            pollContainer._isViewingResults = true;
            renderCurrentPoll();
        });

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!currentUser) return showAppAlert(t('post.poll_login_required'));
            if (submitting || voteBtn.disabled || !sameFormAndViewer()) return;
            const signal = getActiveScreenContext()?.signal;
            const isCurrent = () => !signal?.aborted && sameFormAndViewer();
            if (!isCurrent()) return;

            const selectedOptionIds = choiceInputs.filter(input => input.checked).map(input => Number(input.value));
            const otherText = otherRadio?.checked ? otherInput?.value.trim() : null;

            if (selectedOptionIds.length === 0) return;

            submitting = true;
            if (viewResultsBtn) viewResultsBtn.disabled = true;
            form.setAttribute('aria-busy', 'true');
            voteBtn.disabled = true;
            voteBtn.textContent = t('post.sending');

            try {
                const data = await globalThis.NyaitterClientInstance.polls.vote(poll.id, {
                    optionIds: selectedOptionIds,
                    otherText,
                });
                const updatedPoll = data?.poll;
                if (!isCurrent()) return;
                if (!updatedPoll) throw new Error(t('post.unknown_error'));
                if (view.attachment) view.attachment.poll = updatedPoll;
                pollContainer._isViewingResults = false;
                renderPostPoll(parentContainer, updatedPoll, view.post, view.attachment);
            } catch (err) {
                if (isCurrent()) showAppAlert(t('post.poll_vote_failed', { message: err.message || t('post.unknown_error') }));
            } finally {
                submitting = false;
                if (sameFormAndViewer()) {
                    form.removeAttribute('aria-busy');
                    if (viewResultsBtn) viewResultsBtn.disabled = false;
                    voteBtn.textContent = t('post.poll_vote');
                    updateVoteButtonState();
                }
            }
        });
    } else {
        const backToVoteBtn = pollContainer.querySelector('.post-poll-back-to-vote-btn');
        backToVoteBtn?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            pollContainer._isViewingResults = false;
            renderCurrentPoll();
        });
    }
}

