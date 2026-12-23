import { t, getLanguage } from './i18n.js';
import { languageDisplayName, sameLanguage, translateText } from './translateText.js';
import { renderNyarkDown } from './nyarkdown.js';
import { centerOf, circularViewTransition } from './viewTransition.js';

let D = {};

export function registerPostTranslationDeps(nextDeps) {
    D = nextDeps;
}

export function setupPostTranslationNow(post, postBody, userCache) {
    const maskTextEl = postBody.querySelector('.post-mask-alert-text');
    const maskReason = typeof post.mask_reason === 'string' ? post.mask_reason.trim() : '';
    if (maskReason && maskTextEl) {
        translateText(maskReason).then((result) => {
            if (!result || !maskTextEl.isConnected) return;
            if (!result.sourceLanguage || sameLanguage(result.sourceLanguage, getLanguage())) return;
            if (result.translatedText === maskReason) return;
            maskTextEl.textContent = result.translatedText;
            maskTextEl.closest('.post-mask-alert')?.setAttribute('title', result.translatedText);
        }).catch(() => {});
    }

    const contentEl = postBody.querySelector('.post-content');
    if (!contentEl || !post.content) return;
    translateText(post.content).then((result) => {
        if (!result || !contentEl.isConnected) return;
        if (!result.sourceLanguage || sameLanguage(result.sourceLanguage, getLanguage())) return;
        if (result.translatedText === post.content) return;
        const name = languageDisplayName(result.sourceLanguage);
        const bar = document.createElement('div');
        bar.className = 'post-translation-bar';
        const label = document.createElement('span');
        label.className = 'post-translation-label';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'post-translation-toggle';
        let showingTranslation = true;
        const originalHtml = contentEl.innerHTML;
        const translatedHtml = renderNyarkDown(
            result.translatedText,
            userCache,
            { allowMarkdown: true, allowContentDecorations: true, allowAnimations: true },
        );
        const apply = () => {
            D.disconnectPostAnimation(contentEl);
            contentEl.innerHTML = showingTranslation ? translatedHtml : originalHtml;
            D.connectPostAnimation(contentEl);
            label.textContent = showingTranslation
                ? t('post.translated_from', { language: name })
                : t('post.original_post', { language: name });
            toggle.textContent = showingTranslation ? t('post.show_original') : t('post.show_translation');
            const root = postBody.closest('[data-post-id]');
            if (root && typeof root.__finalizeSize === 'function') root.__finalizeSize();
        };
        toggle.addEventListener('click', (event) => {
            event.stopPropagation();
            showingTranslation = !showingTranslation;
            const rawId = post.id ?? postBody.closest('[data-post-id]')?.dataset.postId;
            const postId = rawId === undefined || rawId === null
                ? ''
                : String(rawId).replace(/[^a-zA-Z0-9_-]/g, '');
            if (!postId) {
                apply();
                return;
            }
            contentEl.style.viewTransitionName = `post-translation-${postId}`;
            const contentRect = contentEl.getBoundingClientRect();
            const toggleCenter = centerOf(toggle);
            const transition = circularViewTransition(
                {
                    x: toggleCenter.x - contentRect.left,
                    y: toggleCenter.y - contentRect.top,
                },
                apply,
                { scope: 'element', durationMs: 350 },
            );
            const clearName = () => {
                contentEl.style.viewTransitionName = '';
            };
            if (transition) transition.finished.then(clearName, clearName);
            else clearName();
        });
        bar.append(label, toggle);
        postBody.insertBefore(bar, postBody.firstChild);
        apply();
    }).catch(() => {});
}
