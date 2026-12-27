import { t } from './i18n.js';
import { ICONS } from '../icons.js';
import { positionElementRelativeToAnchor } from '../utils/anchorPosition.js';

const VISIBILITY = ['public', 'followers', 'mutual', 'private'];

export function renderComposerPostOptions() {
    const items = VISIBILITY.map((value) =>
        `<button type="button" role="menuitemradio" data-visibility="${value}" aria-checked="${value === 'public' ? 'true' : 'false'}">${t('composer.visibility.' + value)}</button>`,
    ).join('');
    return `
        <button type="button" class="post-tool-btn post-article-button" title="${t('composer.article')}" aria-label="${t('composer.article')}" aria-pressed="false">${ICONS.article}</button>
        <div class="post-visibility-menu hidden" role="menu" aria-label="${t('composer.visibility')}">${items}</div>
        <label class="post-article-title-field" hidden>
            <span class="hidden">${t('composer.article_title')}</span>
            <input name="articleTitle" maxlength="200" placeholder="${t('composer.article_title_placeholder')}" autocomplete="off">
        </label>`;
}

export function readComposerPostOptions(container) {
    const visibility = container?.dataset.postVisibility || 'public';
    const isArticle = container?.dataset.articleComposer === 'true';
    return {
        visibility: VISIBILITY.includes(visibility) ? visibility : 'public',
        isArticle,
        articleTitle: container?.querySelector('[name="articleTitle"]')?.value || '',
    };
}

export function setComposerPostOptions(container, { visibility, isArticle, articleTitle } = {}) {
    if (!container) return;
    const nextVisibility = VISIBILITY.includes(visibility) ? visibility : 'public';
    container.dataset.postVisibility = nextVisibility;
    container.dataset.articleComposer = String(Boolean(isArticle));
    const title = container.querySelector('[name="articleTitle"]');
    if (title) title.value = articleTitle || '';
    const titleField = container.querySelector('.post-article-title-field');
    if (titleField) titleField.hidden = !isArticle;
    syncComposerPostOptionButtons(container);
}

export function syncComposerPostOptionButtons(container) {
    if (!container) return;
    const { visibility, isArticle } = readComposerPostOptions(container);
    const lockButton = container.querySelector('.post-lock-button');
    if (lockButton) {
        const restricted = visibility !== 'public';
        lockButton.classList.toggle('active', restricted);
        lockButton.setAttribute('aria-pressed', String(restricted));
        lockButton.setAttribute('aria-haspopup', 'menu');
        const label = t('composer.visibility.' + visibility);
        lockButton.title = label;
        lockButton.setAttribute('aria-label', label);
    }
    const articleButton = container.querySelector('.post-article-button');
    if (articleButton) {
        articleButton.classList.toggle('active', isArticle);
        articleButton.setAttribute('aria-pressed', String(isArticle));
    }
    visibilityMenu(container)?.querySelectorAll('[data-visibility]').forEach((button) => {
        const active = button.dataset.visibility === visibility;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-checked', String(active));
    });
}

function visibilityMenu(container) {
    return container?.querySelector('.post-visibility-menu')
        || document.querySelector('.post-visibility-menu[data-owner="' + (container?.dataset.postOptionsBound || '') + '"]')
        || document.querySelector('.post-visibility-menu:not(.hidden)');
}

function placeVisibilityMenu(container) {
    const menu = visibilityMenu(container);
    const button = container?.querySelector('.post-lock-button');
    if (!menu || !button || menu.classList.contains('hidden')) return;
    menu.style.width = 'max-content';
    positionElementRelativeToAnchor(menu, button, { placement: 'bottom-start', gap: 8, useFixed: true, margin: 12 });
    requestAnimationFrame(() => {
        if (!menu.isConnected || menu.classList.contains('hidden')) return;
        positionElementRelativeToAnchor(menu, button, { placement: 'bottom-start', gap: 8, useFixed: true, margin: 12, settled: true });
    });
}

export function toggleComposerVisibilityMenu(container) {
    const menu = visibilityMenu(container);
    const button = container?.querySelector('.post-lock-button');
    if (!menu || !button) return;
    const open = menu.classList.contains('hidden');
    document.querySelectorAll('.post-visibility-menu').forEach((entry) => entry.classList.add('hidden'));
    menu.classList.toggle('hidden', !open);
    button.setAttribute('aria-expanded', String(open));
    if (open) {
        if (menu.parentElement !== document.body) document.body.append(menu);
        menu.dataset.owner = container.dataset.postOptionsBound || 'true';
        placeVisibilityMenu(container);
    }
}

export function closeComposerVisibilityMenu(container) {
    const menu = visibilityMenu(container);
    menu?.classList.add('hidden');
    if (menu && container && menu.parentElement === document.body) container.append(menu);
    container?.querySelector('.post-lock-button')?.setAttribute('aria-expanded', 'false');
}

export function bindComposerPostOptions(container, { onChange } = {}) {
    if (!container || container.dataset.postOptionsBound === 'true') return;
    container.dataset.postOptionsBound = 'true';
    if (!container.dataset.postVisibility) container.dataset.postVisibility = 'public';
    if (!container.dataset.articleComposer) container.dataset.articleComposer = 'false';
    syncComposerPostOptionButtons(container);

    container.querySelector('.post-lock-button')?.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        toggleComposerVisibilityMenu(container);
    });
    const onVisibilityPick = (event) => {
        const button = event.target.closest('[data-visibility]');
        if (!button) return;
        setComposerPostOptions(container, {
            ...readComposerPostOptions(container),
            visibility: button.dataset.visibility,
        });
        closeComposerVisibilityMenu(container);
        onChange?.();
    };
    const menu = container.querySelector('.post-visibility-menu');
    menu?.addEventListener('click', onVisibilityPick);
    container.querySelector('.post-article-button')?.addEventListener('click', () => {
        const current = readComposerPostOptions(container);
        setComposerPostOptions(container, { ...current, isArticle: !current.isArticle });
        onChange?.();
    });
    container.querySelector('[name="articleTitle"]')?.addEventListener('input', () => onChange?.());
    container.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeComposerVisibilityMenu(container);
    });
    document.addEventListener('pointerdown', (event) => {
        const menu = container.querySelector('.post-visibility-menu')
            || document.querySelector('.post-visibility-menu:not(.hidden)');
        if (!menu || menu.classList.contains('hidden')) return;
        if (menu.contains(event.target) || event.target.closest?.('.post-lock-button')) return;
        closeComposerVisibilityMenu(container);
    });
    window.addEventListener('resize', () => placeVisibilityMenu(container), { passive: true });
}
