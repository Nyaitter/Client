import { DOM } from '../dom.js';
import { showScreenCompat } from '../screenManager.js';
import { getCurrentUser } from '../state.js';
import { t } from '../modules/i18n.js';
import { showLoading } from '../utils/helpers.js';

export function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
}

export function collectionButton(label) {
    const button = element('button', label, 'nui-button-secondary');
    button.type = 'button';
    return button;
}

export function bindCollectionAction(button, status, isCurrent, action) {
    button.addEventListener('click', async () => {
        if (!isCurrent()) return;
        button.disabled = true;
        status.textContent = '';
        try {
            await action();
        } catch (error) {
            console.error(error);
            if (isCurrent()) status.textContent = t('common.action_failed');
        } finally {
            button.disabled = false;
        }
    });
    return button;
}

export function openCollectionScreen(type, label, showScreenFn) {
    const screen = document.getElementById(type + '-screen');
    const context = showScreenCompat(screen.id, showScreenFn);
    if (!context) return null;
    screen.classList.add('collection-screen');
    const title = element('h2', label, 'nui-heading');
    title.id = 'page-title';
    const actions = element('div', null, 'collection-actions');
    const status = element('p', null, 'nui-empty-text');
    status.setAttribute('role', 'status');
    const body = element('div', null, 'collection-body');
    DOM.pageHeaderMain.replaceChildren(title);
    const userId = getCurrentUser()?.id;
    screen.replaceChildren(actions, status, body);
    showLoading(false);
    const isCurrent = () => body.isConnected && !context?.signal.aborted && getCurrentUser()?.id === userId;
    function button(target, label, run) {
        const control = bindCollectionAction(collectionButton(label), status, isCurrent, run);
        target.append(control);
        return control;
    }
    return { actions, status, body, button, isCurrent, userId, signal: context.signal };
}

export async function appendCollectionPage({ target, status, isCurrent, fetchPage, renderPage, empty, onAppend, rowsClass }) {
    const rows = element('div', null, rowsClass);
    const more = collectionButton(t('nav.more'));
    more.hidden = true;
    target.append(rows, more);
    let cursor;

    async function next() {
        const page = await fetchPage({ cursor });
        if (!isCurrent() || !rows.isConnected) return;
        const nodes = await renderPage(page);
        if (!isCurrent() || !rows.isConnected) return;
        if (page.next_cursor && page.next_cursor === cursor) throw new Error('Repeated collection cursor');
        rows.append(...nodes);
        onAppend?.(nodes);
        cursor = page.next_cursor;
        more.hidden = !cursor;
        if (empty && !cursor && !rows.childElementCount) rows.append(element('p', empty, 'nui-empty-text'));
    }

    bindCollectionAction(more, status, isCurrent, next);
    await next();
}
