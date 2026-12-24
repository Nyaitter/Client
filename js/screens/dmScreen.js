// Message screen entry point.
// The UI, state and rendering live in js/modules/mcs/message/ (zero-base rebuild).
// This file only keeps the historical exports that router / events / cache import.

import {
    showMessageScreen,
    openCreateDmModal as openMcsCreateDmModal,
    renderListHeader as renderMcsListHeader,
    renderConversationShell as renderMcsConversationShell,
    renderListShell as renderMcsListShell,
    clearMessageCaches,
} from '../modules/mcs/message/screen.js';

export async function showDmScreen(dmId = null, showScreenFn = null) {
    return showMessageScreen(dmId, showScreenFn);
}

export async function showDmConversation(dmId, options = {}) {
    return showMessageScreen(dmId, options?.showScreenFn ?? null);
}

export function openCreateDmModal(...args) {
    return openMcsCreateDmModal(...args);
}

export function renderListHeader(...args) {
    return renderMcsListHeader(...args);
}

export function renderConversationShell(...args) {
    return renderMcsConversationShell(...args);
}

export function renderListShell(...args) {
    return renderMcsListShell(...args);
}

export function clearDecryptedDmPreviews() {
    clearMessageCaches();
}
