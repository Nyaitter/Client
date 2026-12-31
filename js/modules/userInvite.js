import { showLoadingStatus } from '../utils/loadingIndicator.js';
import { t } from './i18n.js';
import { cacheUser } from './cache.js';
import { getCurrentUser } from '../state.js';
import { userAvatarAttributes } from '../utils/userAvatar.js';
import { escapeHTML, getUserDisplayId } from '../utils/helpers.js';
import { rankAvatarAttributes } from './rankAvatarIntegration.js';

const SEARCH_DEBOUNCE_MS = 250;

function renderChip(user) {
    return `<span class="user-invite-chip"><span class="user-invite-chip-name">${escapeHTML(user.name || `#${user.id}`)}</span> <small>${escapeHTML(getUserDisplayId(user))}</small><button type="button" data-invite-remove="${Number(user.id)}" aria-label="${t('userinvite.deselect_label', { name: escapeHTML(user.name || `#${user.id}`) })}">×</button></span>`;
}

function renderUser(user) {
    return `<img ${rankAvatarAttributes(user)} ${userAvatarAttributes(user)} alt=""><span><strong>${escapeHTML(user.name || `#${user.id}`)}</strong><small>${escapeHTML(getUserDisplayId(user))}</small></span>`;
}

function renderOption(user, action, added) {
    const id = Number(user.id);
    const content = renderUser(user);
    if (action?.href) {
        return `<a class="user-invite-option" href="${escapeHTML(action.href(user))}">${content}</a>`;
    }
    if (action) {
        return `<div class="user-invite-option user-invite-action-row">${content}<button type="button" class="nui-button-secondary user-invite-action" data-invite-user="${id}" ${added ? 'disabled' : ''}>${escapeHTML(added ? action.addedLabel : action.label)}</button></div>`;
    }
    return `<button type="button" class="user-invite-option" role="option" data-invite-user="${id}">${content}</button>`;
}

export function createUserInvitePicker({ input, suggestions, selected, signal, excludeIds = [], initialUsers = [], emptyText = t('userinvite.empty_text_default'), onChange, action } = {}) {
    const selectedUsers = new Map();
    const excluded = new Set((excludeIds || []).map(Number));
    const currentUserId = Number(getCurrentUser()?.id);
    let searchTimer;
    let searchVersion = 0;
    const pending = new Set();
    const addedHere = new Set();
    let added = new Set();
    const isAdded = id => addedHere.has(id) || added.has(id);
    signal?.addEventListener('abort', () => clearTimeout(searchTimer), { once: true });
    for (const user of initialUsers || []) if (user && user.id !== undefined) selectedUsers.set(Number(user.id), user);

    function renderSelected() {
        if (selected) {
            selected.innerHTML = selectedUsers.size
                ? [...selectedUsers.values()].map(renderChip).join('')
                : `<span class="user-invite-empty">${escapeHTML(emptyText)}</span>`;
            for (const button of selected.querySelectorAll('[data-invite-remove]')) {
                button.onclick = () => {
                    selectedUsers.delete(Number(button.dataset.inviteRemove));
                    renderSelected();
                };
            }
        }
        if (typeof onChange === 'function') onChange(selectedUsers.size);
    }

    function drawSuggestions(users) {
        if (!suggestions) return;
        const matches = (users || []).filter((user) => !selectedUsers.has(Number(user.id)) && !excluded.has(Number(user.id)) && (action || Number(user.id) !== currentUserId));
        suggestions.innerHTML = matches.length
            ? matches.map(user => renderOption(user, action, isAdded(Number(user.id)))).join('')
            : `<p class="user-invite-empty">${t('userinvite.no_match')}</p>`;
        for (const option of suggestions.querySelectorAll('[data-invite-user]')) {
            const id = Number(option.dataset.inviteUser);
            const user = matches.find(item => Number(item.id) === id);
            if (action) {
                option.disabled = pending.has(id) || isAdded(id);
                option.onclick = async () => {
                    if (pending.has(id) || isAdded(id)) return;
                    pending.add(id);
                    option.disabled = true;
                    try {
                        if ((await action.add(user)) !== false) addedHere.add(id);
                    } finally {
                        pending.delete(id);
                        const current = suggestions.querySelector(`[data-invite-user="${id}"]`);
                        if (!signal?.aborted && current) {
                            current.disabled = isAdded(id);
                            current.textContent = current.disabled ? action.addedLabel : action.label;
                        }
                    }
                };
                continue;
            }
            option.onclick = () => {
                if (user) selectedUsers.set(Number(user.id), user);
                if (input) input.value = '';
                suggestions.innerHTML = '';
                renderSelected();
                input?.focus();
            };
        }
    }

    if (input) {
        input.oninput = () => {
            clearTimeout(searchTimer);
            const query = input.value.trim().replace(/^@/, '');
            const version = ++searchVersion;
            if (!query) { if (suggestions) suggestions.innerHTML = ''; return; }
            if (action?.getAdded && suggestions) showLoadingStatus(suggestions, true);
            searchTimer = setTimeout(async () => {
                try {
                    const { users } = await globalThis.NyaitterClientInstance.users.search({ query, limit: 8 });
                    if (signal?.aborted || version !== searchVersion) return;
                    for (const u of users || []) {
                        if (u && Number.isInteger(Number(u.id))) cacheUser(u);
                    }
                    if (action?.getAdded) {
                        // Only accounts that the list can accept may be selected.
                        const eligible = (users || []).filter(user => Number.isInteger(user.id) && user.id > 0);
                        const ids = eligible.map(user => user.id);
                        const matched = ids.length ? await action.getAdded(ids, signal) : [];
                        if (signal?.aborted || version !== searchVersion) return;
                        added = new Set(matched);
                        drawSuggestions(eligible);
                    } else {
                        drawSuggestions(users);
                    }
                } catch (error) {
                    if (!signal?.aborted && version === searchVersion && suggestions) suggestions.innerHTML = `<p class="user-invite-empty" role="alert">${escapeHTML(action?.getAdded ? t('common.action_failed') : error.message)}</p>`;
                }
            }, SEARCH_DEBOUNCE_MS);
        };
    }

    renderSelected();

    return {
        get size() { return selectedUsers.size; },
        get ids() { return [...selectedUsers.keys()]; },
        get users() { return [...selectedUsers.values()]; },
        add(user) { if (user) { selectedUsers.set(Number(user.id), user); renderSelected(); } },
        remove(ids) {
            for (const id of ids) selectedUsers.delete(Number(id));
            renderSelected();
        },
        clear() {
            selectedUsers.clear();
            if (input) input.value = '';
            if (suggestions) suggestions.innerHTML = '';
            searchVersion += 1;
            renderSelected();
        },
    };
}
