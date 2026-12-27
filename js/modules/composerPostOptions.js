import { t } from './i18n.js';

export function renderComposerPostOptions() {
    const visibility = ['public', 'followers', 'mutual', 'private'].map(value =>
        `<option value="${value}">${t('wave2.visibility.' + value)}</option>`,
    ).join('');
    return `<details class="post-options">
        <summary>${t('wave2.post_options')}</summary>
        <label>${t('wave2.visibility_label')} <select name="visibility">${visibility}</select></label>
        <label><input type="checkbox" name="isArticle"> ${t('wave2.article')}</label>
        <label class="post-article-title" hidden>${t('wave2.article_title')} <input name="articleTitle" maxlength="200"></label>
    </details>`;
}

export function readComposerPostOptions(container) {
    const options = container?.querySelector('.post-options');
    return {
        visibility: options?.querySelector('[name="visibility"]').value || 'public',
        isArticle: Boolean(options?.querySelector('[name="isArticle"]').checked),
        articleTitle: options?.querySelector('[name="articleTitle"]').value || '',
    };
}

export function setComposerPostOptions(container, { visibility, isArticle, articleTitle } = {}) {
    const options = container?.querySelector('.post-options');
    if (!options) return;
    const select = options.querySelector('[name="visibility"]');
    select.value = visibility || 'public';
    if (!select.value) select.value = 'public';
    options.querySelector('[name="isArticle"]').checked = Boolean(isArticle);
    options.querySelector('[name="articleTitle"]').value = articleTitle || '';
    options.querySelector('.post-article-title').hidden = !isArticle;
    options.open = Boolean(isArticle || select.value !== 'public');
}
