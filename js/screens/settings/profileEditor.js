import { t } from '../../modules/i18n.js';
import { getCurrentUser } from '../../state.js';
import { trackModalOpen, trackModalClose, trackModalForget } from '../../modules/modalHistory.js';
import { setUserAvatarSource } from '../../utils/userAvatar.js';
import { getGroupIconUrl, getUserDisplayId } from '../../utils/helpers.js';
import { badgeSummary, badgeTitle, displayableBadges, legacyGroupRoles, renderBadge, renderUserBadges } from '../../utils/userBadges.js';

function getDragAfterElement(container, y, selector) {
    const draggableElements = [...container.querySelectorAll(`${selector}:not(.dragging)`)];
    return draggableElements.reduce((closest, child) => {
        const box = child.getBoundingClientRect();
        const offset = y - box.top - box.height / 2;
        if (offset < 0 && offset > closest.offset) {
            return { offset, element: child };
        } else {
            return closest;
        }
    }, { offset: Number.NEGATIVE_INFINITY }).element;
}

export function bindSettingsHandleEditor(root, requestSave) {
    const display = root.querySelector('.profile-edit-id__display');
    const hidden = root.querySelector('#setting-handle-id');
    if (!display || !hidden) return;
    const user = getCurrentUser();
    if (!user) return;
    const suffix = getUserDisplayId({ ...user, handle_id: null });
    let editing = false;

    const startEdit = () => {
        if (editing) return;
        editing = true;
        display.textContent = '';
        const wrap = document.createElement('span');
        wrap.className = 'profile-edit-handle';
        const prefix = document.createElement('span');
        prefix.className = 'profile-edit-handle__prefix';
        prefix.textContent = '@';
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'profile-edit-handle__input';
        input.maxLength = 32;
        input.autocomplete = 'off';
        input.placeholder = 'HandleID';
        input.setAttribute('aria-label', 'HandleID');
        input.value = hidden.value;
        wrap.append(prefix, input);
        display.append(wrap, document.createTextNode(suffix));
        const fit = () => {
            input.style.width = `${Math.max(4, input.value.length + 1)}ch`;
        };
        fit();
        input.addEventListener('input', fit);
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                input.blur();
            } else if (event.key === 'Escape') {
                input.value = hidden.value;
                input.blur();
            }
        });
        input.addEventListener('blur', () => {
            const next = input.value.trim();
            const changed = next !== hidden.value.trim();
            hidden.value = next;
            editing = false;
            render();
            if (changed) requestSave?.();
        });
        input.focus();
        input.select();
    };

    const render = () => {
        editing = false;
        const value = hidden.value.trim();
        display.textContent = '';
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('aria-label', 'HandleID');
        if (value) {
            button.className = 'profile-edit-id__handle';
            button.textContent = `@${value}`;
        } else {
            button.className = 'profile-edit-id__add';
            const at = document.createElement('span');
            at.textContent = '@';
            const plus = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            plus.setAttribute('viewBox', '0 0 24 24');
            plus.setAttribute('aria-hidden', 'true');
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', 'M12 5v14M5 12h14');
            path.setAttribute('stroke', 'currentColor');
            path.setAttribute('stroke-width', '2.4');
            path.setAttribute('stroke-linecap', 'round');
            path.setAttribute('fill', 'none');
            plus.appendChild(path);
            button.append(at, plus);
        }
        button.addEventListener('click', startEdit);
        display.append(button, document.createTextNode(suffix));
    };

    render();
}

const detailModalPrefix = 'profile-badge:';

function profileBadgeInventory(user) {
    return Array.isArray(user?.available_badges) ? displayableBadges(user.available_badges)
        : legacyGroupRoles(user?.group_badges).filter(b => getGroupIconUrl(b));
}

function createBadgeDetailDialog(badge) {
    const dialog = document.createElement('dialog');
    dialog.className = 'profile-badge-dialog nui-card';
    dialog.setAttribute('aria-labelledby', 'profile-badge-dialog-title');
    const hero = document.createElement('header');
    hero.className = 'profile-badge-dialog-hero';
    const icon = renderBadge(badge, { link: false });
    icon.removeAttribute('title');
    icon.setAttribute('aria-hidden', 'true');
    const kind = document.createElement('span');
    kind.className = 'nui-list-meta';
    kind.textContent = t('badges.' + badge.type);
    const title = document.createElement('h3');
    title.id = 'profile-badge-dialog-title';
    title.textContent = badgeTitle(badge);
    hero.append(icon, kind, title);
    if (typeof badge.flavor === 'string' && badge.flavor.trim()) {
        const flavor = document.createElement('p');
        flavor.className = 'profile-badge-dialog-flavor';
        flavor.textContent = badge.flavor;
        hero.append(flavor);
    }
    const summary = document.createElement('section');
    summary.className = 'profile-badge-dialog-summary';
    const heading = document.createElement('h4');
    heading.textContent = t('badges.summary');
    const summaryText = document.createElement('p');
    summaryText.textContent = badgeSummary(badge);
    summary.append(heading, summaryText);
    const close = document.createElement('button');
    close.className = 'nui-button-secondary';
    close.type = 'button';
    close.autofocus = true;
    close.textContent = t('common.close');
    dialog.append(hero, summary, close);
    return { dialog, close };
}

function keepBadgeMoveFocus(picker, draw) {
    const button = document.activeElement;
    const action = button?.dataset.action;
    const row = button?.closest('[data-badge-id]');
    const remember = row && picker.contains(row) && (action === 'move-up' || action === 'move-down');
    draw();
    if (!remember) return;
    const next = [...picker.querySelectorAll('[data-badge-id]')].find(item => item.dataset.badgeId === row.dataset.badgeId);
    const same = next?.querySelector(`[data-action="${action}"]:enabled`);
    const other = next?.querySelector('[data-action^="move-"]:enabled');
    (same || other || next?.querySelector('[data-badge-detail]'))?.focus({ preventScroll: true });
}

export function bindSettingsProfileEditor(root, requestSave, syncBadges, context) {
    const heroRow = root.querySelector('#settings-profile-badges');
    const picker = root.querySelector('#settings-post-badges');
    if (!heroRow || !picker) return;
    const form = picker.closest('form');
    let revision = 0;
    let savedUser = getCurrentUser();
    const ownerId = savedUser.id;
    const active = () => picker.isConnected && !context?.signal.aborted && getCurrentUser()?.id === ownerId
        && !picker.closest('[data-settings-panel]')?.hidden;
    let detail = null;

    const findBadge = id => profileBadgeInventory(savedUser).find(b => String(b.id) === id);
    const findTrigger = id => [...picker.querySelectorAll('[data-badge-detail]')].find(button => button.dataset.badgeDetail === id);
    const openDetails = (id, trigger, { reuse = false } = {}) => {
        if (!active() || detail) return;
        const badge = findBadge(id);
        if (!badge) return;
        const modalId = detailModalPrefix + id;
        const { dialog, close } = createBadgeDetailDialog(badge);
        const finish = reason => {
            if (!detail) return;
            detail = null;
            if (reason === 'button') trackModalClose(modalId);
            else trackModalForget(modalId);
            dialog.close();
            dialog.remove();
            if (reason !== 'navigate' && active()) {
                const focusBack = trigger?.isConnected ? trigger : findTrigger(id) || picker;
                focusBack.focus({ preventScroll: true });
            }
        };
        detail = { id, finish };
        close.addEventListener('click', () => finish('button'));
        dialog.addEventListener('cancel', event => {
            event.preventDefault();
            finish('button');
        });
        document.body.append(dialog);
        dialog.showModal();
        trackModalOpen(modalId, () => finish('history'), { reuse });
    };

    const restoreDetail = () => {
        const id = history.state?.nyaitterModal;
        if (active() && /^#settings\/profile(?:[/?]|$)/.test(location.hash) && typeof id === 'string' && id.startsWith(detailModalPrefix)) {
            openDetails(id.slice(detailModalPrefix.length), null, { reuse: true });
        }
    };
    window.addEventListener('popstate', restoreDetail, { signal: context?.signal });
    context?.addCleanup(() => detail?.finish('navigate'));

    const draw = user => keepBadgeMoveFocus(picker, () => {
        revision++;
        savedUser = user;
        picker.replaceChildren();
        renderBadgeEditor(user, heroRow, picker, () => {
            revision++;
            requestSave();
        }, openDetails);
        if (detail && !findBadge(detail.id)) detail.finish('button');
    });

    draw(savedUser);
    form.addEventListener('settings-badges-save', ({ detail }) => {
        const { submitted, user, failed } = detail;
        const list = picker.querySelector('[data-badge-shown-list]');
        if (!list?.dataset.selection) return;
        if (!failed) savedUser = user;
        const key = list.dataset.badgeShownList;
        // 保存待ちの間に次の変更が行われていたら上書きしない。
        if (list.dataset.selection === JSON.stringify(submitted[key])) draw(savedUser);
    });

    // 初ポストやグループ参加の直後も、ログインし直さずに選択できるようにする。
    return async (requestedId = null) => {
        if (!active() || picker.querySelector('[data-selection]')) return;
        const request = ++revision;
        const hash = location.hash;
        let refreshed = false;
        try {
            const { user } = await globalThis.NyaitterClientInstance.auth.getMe({ signal: context?.signal });
            if (request !== revision || !active() || location.hash !== hash) return;
            if (user?.id === ownerId && Array.isArray(user.available_badges)) {
                syncBadges(user);
                draw(user);
                refreshed = true;
            }
        } catch (error) {
            if (!active() || request !== revision || location.hash !== hash) return;
            console.warn('バッジを更新できませんでした', error);
        }
        if (requestedId) {
            if (refreshed && findBadge(requestedId)) {
                openDetails(requestedId);
            } else {
                const note = document.createElement('p');
                note.className = 'settings-help-text nui-help-text';
                note.setAttribute('role', 'status');
                note.textContent = t(refreshed ? 'badges.details_unavailable' : 'badges.details_load_failed');
                picker.prepend(note);
            }
        } else {
            restoreDetail();
        }
    };
}

function renderBadgeEditor(user, heroRow, picker, requestSave, openDetails) {
    const unified = Array.isArray(user.available_badges);
    const key = unified ? 'display_badges' : 'display_group_badges';
    const available = profileBadgeInventory(user);
    const byId = new Map(available.map(b => [String(b.id), b]));
    const defaults = unified ? user.default_badges : available.slice(0, 5).map(b => b.id);
    const selected = user.settings?.[key];
    const split = ids => {
        const shown = ids.map(id => byId.get(String(id))).filter(Boolean);
        const picked = new Set(shown);
        return { shown, hidden: available.filter(b => !picked.has(b)) };
    };
    let customized = Array.isArray(selected) || (unified && Array.isArray(user.settings?.display_group_badges));
    let zones = split(unified ? user.badges.map(b => b.id) : selected ?? defaults);
    const renderHero = () => {
        const row = renderUserBadges(unified ? { badges: zones.shown } : user, { profile: true, tips: false });
        heroRow.replaceChildren(...(row ? [row] : []));
    };
    if (!available.length) {
        renderHero();
        if (unified) {
            const empty = document.createElement('p');
            empty.className = 'settings-help-text nui-help-text';
            empty.textContent = t('badges.empty');
            picker.append(empty);
        }
        return;
    }

    const createItemElement = (badge, zone) => {
        const item = document.createElement('div');
        item.className = 'side-menu-item nui-list-item';
        item.draggable = true;
        item.dataset.badgeId = JSON.stringify(badge.id);
        item.dataset.zone = zone;

        const main = document.createElement('div');
        main.className = 'side-menu-item-main';
        const handle = document.createElement('span');
        handle.className = 'side-menu-handle';
        handle.title = t('settings.menu.drag');
        handle.textContent = '⠿';
        const label = document.createElement('span');
        label.className = 'side-menu-name nui-list-title';
        label.textContent = badgeTitle(badge);
        const type = document.createElement('small');
        type.textContent = t('badges.' + badge.type);
        label.append(type);
        const info = document.createElement('button');
        info.type = 'button';
        info.className = 'profile-badge-detail-button';
        info.dataset.badgeDetail = String(badge.id);
        info.setAttribute('aria-haspopup', 'dialog');
        info.setAttribute('aria-label', t('badges.details_for', { name: badgeTitle(badge) }));
        const icon = renderBadge(badge, { link: false });
        icon.removeAttribute('title');
        icon.setAttribute('aria-hidden', 'true');
        info.append(icon, label);
        info.addEventListener('click', () => openDetails(info.dataset.badgeDetail, info));
        main.append(handle, info);

        const actions = document.createElement('div');
        actions.className = 'side-menu-actions nui-actions';
        const up = document.createElement('button');
        up.type = 'button';
        up.className = 'side-menu-action-btn nui-button-secondary';
        up.dataset.action = 'move-up';
        up.title = t('settings.menu.up');
        up.setAttribute('aria-label', up.title + ': ' + badgeTitle(badge));
        up.textContent = '↑';
        const down = document.createElement('button');
        down.type = 'button';
        down.className = 'side-menu-action-btn nui-button-secondary';
        down.dataset.action = 'move-down';
        down.title = t('settings.menu.down');
        down.setAttribute('aria-label', down.title + ': ' + badgeTitle(badge));
        down.textContent = '↓';
        const zoneBtn = document.createElement('button');
        zoneBtn.type = 'button';
        zoneBtn.className = 'side-menu-action-btn nui-button-secondary';
        if (zone === 'shown') {
            zoneBtn.dataset.action = 'to-hidden';
            zoneBtn.textContent = t('settings.profile.post_badge_hide');
        } else {
            zoneBtn.dataset.action = 'to-shown';
            zoneBtn.textContent = t('settings.profile.post_badge_show');
        }
        zoneBtn.setAttribute('aria-label', zoneBtn.textContent + ': ' + badgeTitle(badge));
        const items = zones[zone];
        const index = items.indexOf(badge);
        up.disabled = index === 0;
        down.disabled = index === items.length - 1;
        if (!up.disabled || !down.disabled) actions.append(up, down);
        actions.append(zoneBtn);

        item.append(main, actions);
        return item;
    };

    const createZoneElement = (zone, titleKey, emptyKey) => {
        const zoneEl = document.createElement('div');
        zoneEl.className = 'side-menu-zone nui-section';
        zoneEl.dataset.zone = zone;
        const title = document.createElement('h4');
        title.className = 'side-menu-zone-title nui-section-title';
        title.textContent = t(titleKey);
        const list = document.createElement('div');
        list.className = 'side-menu-list nui-list';
        list.dataset.nui = 'list';
        list.dataset.zone = zone;
        list.dataset.emptyText = t(emptyKey);
        if (zone === 'shown') list.dataset.badgeShownList = key;
        zoneEl.append(title, list);
        return { zoneEl, list };
    };

    const shownZone = createZoneElement('shown', 'settings.profile.post_badges', 'settings.profile.post_badges_empty');
    const hiddenZone = createZoneElement('hidden', 'settings.profile.post_badges_hidden', 'settings.profile.post_badges_hidden_empty');
    const customizer = document.createElement('div');
    customizer.className = 'side-menu-customizer';
    customizer.append(shownZone.zoneEl, hiddenZone.zoneEl);
    const resetRow = document.createElement('div');
    resetRow.className = 'profile-edit-actions';
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'nui-button-secondary';
    resetBtn.textContent = t('settings.profile.post_badges_reset');
    resetRow.append(resetBtn);

    const preview = document.createElement('div');
    preview.className = 'post-badge-preview';
    const previewLabel = document.createElement('div');
    previewLabel.className = 'post-badge-preview-label nui-section-title';
    previewLabel.textContent = t('settings.profile.post_badges_preview');
    const previewPost = document.createElement('article');
    previewPost.className = 'post';
    const previewIconLink = document.createElement('span');
    previewIconLink.className = 'user-icon-link';
    const previewIcon = document.createElement('img');
    previewIcon.className = 'user-icon nui-avatar';
    setUserAvatarSource(previewIcon, user);
    previewIcon.alt = '';
    previewIconLink.appendChild(previewIcon);
    const previewMain = document.createElement('div');
    previewMain.className = 'post-main';
    const previewHeader = document.createElement('div');
    previewHeader.className = 'post-header';
    const previewAuthor = document.createElement('span');
    previewAuthor.className = 'post-author';
    const previewName = document.createElement('span');
    previewName.className = 'post-author-name';
    previewName.textContent = user?.name || '';
    previewAuthor.appendChild(previewName);
    const previewIdentity = document.createElement('span');
    previewIdentity.className = 'post-author-identity';
    previewIdentity.append(previewAuthor);
    const previewBlock = document.createElement('div');
    previewBlock.className = 'post-author-block';
    const previewExtra = document.createElement('span');
    previewExtra.className = 'post-author-extra';
    const previewId = document.createElement('span');
    previewId.className = 'post-author-id nui-list-meta';
    previewId.textContent = user ? getUserDisplayId(user) : '';
    previewExtra.append(previewId);
    previewBlock.append(previewIdentity, previewExtra);
    previewHeader.appendChild(previewBlock);
    const previewBody = document.createElement('div');
    previewBody.className = 'post-body';
    const previewContent = document.createElement('div');
    previewContent.className = 'post-content';
    previewContent.textContent = t('settings.profile.post_badges_preview_text');
    previewBody.appendChild(previewContent);
    previewMain.append(previewHeader, previewBody);
    previewPost.append(previewIconLink, previewMain);
    preview.append(previewLabel, previewPost);
    picker.append(preview, customizer, resetRow);

    const renderPreview = () => {
        renderHero();
        const badges = renderUserBadges(unified ? { badges: zones.shown } : { ...user, post_group_badges: zones.shown }, { tips: false });
        previewIdentity.replaceChildren(previewAuthor, ...(badges ? [badges] : []));
    };

    const render = () => keepBadgeMoveFocus(picker, () => {
        for (const [zone, list] of [['shown', shownZone.list], ['hidden', hiddenZone.list]]) {
            list.innerHTML = '';
            zones[zone].forEach((badge) => list.appendChild(createItemElement(badge, zone)));
        }
        resetRow.hidden = !customized;
        renderPreview();
    });

    resetBtn.addEventListener('click', () => {
        customized = false;
        zones = split(defaults);
        shownZone.list.dataset.selection = 'null';
        render();
        requestSave?.();
    });

    const readZones = () => {
        const read = (list) => [...list.querySelectorAll(':scope > .side-menu-item')]
            .map((item) => byId.get(String(JSON.parse(item.dataset.badgeId))))
            .filter(Boolean);
        return { shown: read(shownZone.list), hidden: read(hiddenZone.list) };
    };

    const commit = (next) => {
        customized = true;
        zones = next;
        shownZone.list.dataset.selection = JSON.stringify(zones.shown.map(b => b.id));
        render();
        requestSave?.();
    };

    render();

    let draggedItem = null;
    const clearDragOver = () => {
        customizer.querySelectorAll('.side-menu-list').forEach((list) => list.classList.remove('drag-over'));
    };

    customizer.addEventListener('dragstart', (e) => {
        const item = e.target.closest('.side-menu-item');
        if (!item) return;
        draggedItem = item;
        item.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', item.dataset.badgeId);
    });

    customizer.addEventListener('dragend', () => {
        if (draggedItem) {
            draggedItem.classList.remove('dragging');
            draggedItem = null;
        }
        clearDragOver();
        render();
    });

    customizer.addEventListener('dragover', (e) => {
        e.preventDefault();
        const list = e.target.closest('.side-menu-list');
        if (!list) return;
        e.dataTransfer.dropEffect = 'move';
        clearDragOver();
        list.classList.add('drag-over');
        const afterElement = getDragAfterElement(list, e.clientY, '.side-menu-item');
        if (draggedItem) {
            if (afterElement == null) {
                list.appendChild(draggedItem);
            } else {
                list.insertBefore(draggedItem, afterElement);
            }
        }
    });

    customizer.addEventListener('dragleave', (e) => {
        const list = e.target.closest('.side-menu-list');
        if (list && !list.contains(e.relatedTarget)) {
            list.classList.remove('drag-over');
        }
    });

    customizer.addEventListener('drop', (e) => {
        e.preventDefault();
        clearDragOver();
        commit(readZones());
    });

    customizer.addEventListener('click', (e) => {
        const actionBtn = e.target.closest('[data-action]');
        if (!actionBtn || actionBtn.disabled) return;
        const item = actionBtn.closest('.side-menu-item');
        if (!item) return;
        const badgeId = String(JSON.parse(item.dataset.badgeId));
        const action = actionBtn.dataset.action;

        const next = { shown: [...zones.shown], hidden: [...zones.hidden] };
        const fromZone = item.closest('.side-menu-list')?.dataset.zone === 'hidden' ? 'hidden' : 'shown';
        const keys = next[fromZone];
        const index = keys.findIndex((b) => String(b.id) === badgeId);
        if (index < 0) return;

        if (action === 'move-up' || action === 'move-down') {
            const target = action === 'move-up' ? index - 1 : index + 1;
            if (target < 0 || target >= keys.length) return;
            keys[target] = keys.splice(index, 1, keys[target])[0];
        } else if (action === 'to-hidden' || action === 'to-shown') {
            const toZone = action === 'to-shown' ? 'shown' : 'hidden';
            next[toZone].push(keys.splice(index, 1)[0]);
        } else {
            return;
        }
        commit(next);
    });
}
