import { postTextWithoutUrlAttachments } from '../utils/urlAttachment.js';
import { t, getLanguage } from './i18n.js';
import { languageDisplayName, sameLanguage, translateText } from './translateText.js';
import { renderNyarkDown } from './nyarkdown.js';

import { connectPostAnimation, disconnectPostAnimation } from './posts.js';

export function setupPostTranslationNow(post, postBody, userCache) {
    const targetLanguage = getLanguage();
    const maskTextEl = postBody.querySelector('.post-mask-alert-text');
    const maskReason = typeof post.mask_reason === 'string' ? post.mask_reason.trim() : '';
    if (maskReason && maskTextEl && !sameLanguage(post.translation_noop_mask_language, targetLanguage)) {
        translateText(maskReason).then((result) => {
            if (!result || !maskTextEl.isConnected) return;
            if (!result.sourceLanguage || sameLanguage(result.sourceLanguage, getLanguage())) return;
            if (result.translatedText === maskReason) return;
            maskTextEl.textContent = result.translatedText;
            maskTextEl.closest('.post-mask-alert')?.setAttribute('title', result.translatedText);
        }).catch(() => {});
    }

    const contentEl = postBody.querySelector('.post-content');
    if (!contentEl) return;
    const text = postTextWithoutUrlAttachments(post.content);
    if (!text) return;
    if (text === post.content && sameLanguage(post.translation_noop_language, targetLanguage)) return;
    translateText(text).then((result) => {
        if (!result || !contentEl.isConnected) return;
        if (!result.sourceLanguage || sameLanguage(result.sourceLanguage, getLanguage())) return;
        if (result.translatedText === text) return;
        const name = languageDisplayName(result.sourceLanguage);
        const bar = document.createElement('div');
        bar.className = 'post-translation-bar';
        const label = document.createElement('span');
        label.className = 'post-translation-label';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'post-translation-toggle';
        let showingTranslation = true;
        const cards = [...contentEl.querySelectorAll('.post-url-attachment')].map(card => {
            const anchor = document.createComment('');
            card.before(anchor);
            return { anchor, card };
        });
        const originalNodes = [...contentEl.childNodes];
        const cardNodes = cards.map(({ card }) => card);
        const translatedHtml = renderNyarkDown(
            result.translatedText,
            userCache,
            { allowMarkdown: true, allowContentDecorations: true, allowAnimations: true },
        );
        let translatedNodes;
        const apply = () => {
            disconnectPostAnimation(contentEl);
            if (showingTranslation) {
                if (translatedNodes) {
                    contentEl.replaceChildren(...translatedNodes, ...cardNodes);
                } else {
                    contentEl.innerHTML = translatedHtml;
                    translatedNodes = [...contentEl.childNodes];
                    if (cardNodes.length) contentEl.append(...cardNodes);
                }
            } else {
                contentEl.replaceChildren(...originalNodes);
                for (const { anchor, card } of cards) anchor.after(card);
            }
            connectPostAnimation(contentEl);
            label.textContent = showingTranslation
                ? t('post.translated_from', { language: name })
                : t('post.original_post', { language: name });
            toggle.textContent = showingTranslation ? t('post.show_original') : t('post.show_translation');
            const root = postBody.closest('[data-post-id]');
            if (root && typeof root.__finalizeSize === 'function') root.__finalizeSize();
        };
        let reveal = null;
        toggle.addEventListener('click', (event) => {
            event.stopPropagation();
            reveal?.cancel();
            showingTranslation = !showingTranslation;
            apply();
            // 背景が透明な本文は旧スナップショットを残さず、新しい内容だけを表示する。
            if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                reveal = contentEl.animate?.([{ opacity: 0.72 }, { opacity: 1 }], {
                    duration: 160,
                    easing: 'ease-out',
                });
            }
        });
        bar.append(label, toggle);
        postBody.insertBefore(bar, postBody.firstChild);
        apply();
    }).catch(() => {});
}
