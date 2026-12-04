import { ICONS } from '../icons.js';
import { escapeHTML } from '../utils/helpers.js';
import { positionElementRelativeToAnchor } from '../utils/viewport.js';
import { t } from './i18n.js';
import {
    customEmojiFormats,
    customEmojiIds,
    customEmojiPromise,
    customEmojiSet,
    getEmoji,
} from './nyarkdown.js';
import {
    getRecentEmojiValues,
    pushRecentEmojiValue,
    getPickerSetIds,
    loadHubEmojiSets,
    getCachedHubEmojiSets,
    hubEmojiFileUrl,
} from './hub.js';

export {
    customEmojiFormats,
    customEmojiIds,
    customEmojiPromise,
    customEmojiSet,
    getEmoji,
};

// ルート直下絶対パスではなく、このモジュール (js/modules/) からの相対で解決する。
// 配信ベース配下 (任意のリバースプロキシ接頭辞) でも壊れない。
const EMOJI_BASE_URL = new URL('../../emoji/', import.meta.url);
const LOGO_URL = new URL('../../logo.png', import.meta.url).href;

function nyaitterEmojiUrl(id) {
    return `${EMOJI_BASE_URL.href}${encodeURIComponent(id)}.${customEmojiFormats.get(id) || 'svg'}`;
}

function resolveEmojiImage(value) {
    if (typeof value !== 'string') return null;
    const builtIn = /^_([A-Za-z0-9_-]{1,80})_$/.exec(value);
    if (builtIn && customEmojiSet.has(builtIn[1])) {
        return { url: nyaitterEmojiUrl(builtIn[1]), name: builtIn[1] };
    }
    const hub = /^_([A-Za-z0-9_-]{1,40}):([A-Za-z0-9_-]{1,40})_$/.exec(value);
    if (hub) {
        const set = getCachedHubEmojiSets().find((entry) => entry.id === hub[1]);
        const emoji = set?.emojis?.find((entry) => entry.id === hub[2]);
        if (set && emoji) {
            return { url: hubEmojiFileUrl(set.id, emoji.id), name: emoji.name || emoji.id };
        }
    }
    return null;
}

function emojiButtonHtml(value, url, name) {
    return `<button type="button" class="emoji-panel-item" data-value="${escapeHTML(value)}" title="${escapeHTML(name)}" aria-label="${escapeHTML(name)}"><img src="${escapeHTML(url)}" alt="${escapeHTML(name)}" loading="lazy"></button>`;
}

export async function emoji_picker_create({
    onEmojiSelect = () => {},
    onClickOutside = () => {},
    triggerButton = null,
} = {}) {
    const [emojiList] = await Promise.all([customEmojiPromise, loadHubEmojiSets()]);
    const nameById = new Map(
        (Array.isArray(emojiList) ? emojiList : []).map((emoji) => [
            String(emoji?.id || ''),
            String(emoji?.name || emoji?.id || ''),
        ]),
    );
    const pickerSetIds = getPickerSetIds();
    const sets = getCachedHubEmojiSets().filter((set) => pickerSetIds.includes(set.id));

    const buildRecentItems = () => getRecentEmojiValues()
        .map((value) => {
            const image = resolveEmojiImage(value);
            return image ? emojiButtonHtml(value, image.url, image.name) : '';
        })
        .join('');
    const recentItems = buildRecentItems();

    const sections = [];
    if (recentItems) {
        sections.push(`
            <section class="emoji-panel-section" data-section="recent">
                <h3 class="emoji-panel-section-title">${t('emoji.recent')}</h3>
                <div class="emoji-panel-grid">${recentItems}</div>
            </section>`);
    }
    sections.push(`
        <section class="emoji-panel-section" data-section="nyaitter">
            <h3 class="emoji-panel-section-title">Nyaitter</h3>
            <div class="emoji-panel-grid">${customEmojiIds
                .map((id) => emojiButtonHtml(`_${id}_`, nyaitterEmojiUrl(id), nameById.get(id) || id))
                .join('')}</div>
        </section>`);
    for (const set of sets) {
        sections.push(`
            <section class="emoji-panel-section" data-section="set-${escapeHTML(set.id)}">
                <h3 class="emoji-panel-section-title">${escapeHTML(set.name)}</h3>
                <div class="emoji-panel-grid">${(set.emojis || [])
                    .map((emoji) => emojiButtonHtml(
                        `_${set.id}:${emoji.id}_`,
                        hubEmojiFileUrl(set.id, emoji.id),
                        emoji.name || emoji.id,
                    ))
                    .join('')}</div>
            </section>`);
    }

    const shortcuts = [];
    if (recentItems) {
        shortcuts.push(`
            <button type="button" class="emoji-panel-shortcut" data-target="recent">
                <span class="emoji-panel-shortcut-icon">${ICONS.clock}</span><span>${t('emoji.recent')}</span>
            </button>`);
    }
    shortcuts.push(`
        <button type="button" class="emoji-panel-shortcut" data-target="nyaitter">
            <img class="emoji-panel-shortcut-thumb" src="${LOGO_URL}" alt=""><span>Nyaitter</span>
        </button>`);
    for (const set of sets) {
        const first = set.emojis?.[0];
        shortcuts.push(`
            <button type="button" class="emoji-panel-shortcut" data-target="set-${escapeHTML(set.id)}">
                ${first ? `<img class="emoji-panel-shortcut-thumb" src="${escapeHTML(hubEmojiFileUrl(set.id, first.id))}" alt="">` : ''}
                <span>${escapeHTML(set.name)}</span>
            </button>`);
    }
    if (sets.length > 0) {
        shortcuts.push(`
            <button type="button" class="emoji-panel-shortcut" data-target="set-${escapeHTML(sets[0].id)}" aria-label="${t('emoji.custom_sets')}">
                <span class="emoji-panel-shortcut-more">…</span>
            </button>`);
    }

    const picker = document.createElement('div');
    picker.id = 'emoji-picker';
    picker.className = 'emoji-panel';
    picker.style.position = 'absolute';
    picker.style.zIndex = '1000';
    picker.innerHTML = `
        <div class="emoji-panel-shortcuts">
            <div class="emoji-panel-shortcut-list">${shortcuts.join('')}</div>
            <button type="button" class="emoji-panel-add" aria-label="${t('hub.title')}">${ICONS.plus}</button>
        </div>
        <div class="emoji-panel-body">${sections.join('')}</div>`;

    const body = picker.querySelector('.emoji-panel-body');
    const refreshRecent = () => {
        const items = buildRecentItems();
        if (!items) return;
        const section = body.querySelector('[data-section="recent"]');
        if (section) {
            section.querySelector('.emoji-panel-grid').innerHTML = items;
            return;
        }
        body.insertAdjacentHTML('afterbegin', `
            <section class="emoji-panel-section" data-section="recent">
                <h3 class="emoji-panel-section-title">${t('emoji.recent')}</h3>
                <div class="emoji-panel-grid">${items}</div>
            </section>`);
        picker.querySelector('.emoji-panel-shortcut-list')?.insertAdjacentHTML('afterbegin', `
            <button type="button" class="emoji-panel-shortcut" data-target="recent">
                <span class="emoji-panel-shortcut-icon">${ICONS.clock}</span><span>${t('emoji.recent')}</span>
            </button>`);
    };
    picker.addEventListener('click', (event) => {
        const addButton = event.target.closest('.emoji-panel-add');
        if (addButton) {
            window.location.hash = '#hub';
            onClickOutside(event);
            return;
        }
        const shortcut = event.target.closest('.emoji-panel-shortcut');
        if (shortcut) {
            const section = body.querySelector(`[data-section="${shortcut.dataset.target}"]`);
            if (section) body.scrollTo({ top: section.offsetTop - body.offsetTop, behavior: 'smooth' });
            return;
        }
        const item = event.target.closest('.emoji-panel-item');
        if (item) {
            const value = item.dataset.value || '';
            if (!value) return;
            pushRecentEmojiValue(value);
            refreshRecent();
            onEmojiSelect(value);
        }
    });

    body.addEventListener('scroll', () => {
        const sectionElements = [...body.querySelectorAll('.emoji-panel-section')];
        let current = sectionElements[0]?.dataset.section;
        for (const section of sectionElements) {
            if (section.offsetTop - body.offsetTop <= body.scrollTop + 12) {
                current = section.dataset.section;
            }
        }
        picker.querySelectorAll('.emoji-panel-shortcut').forEach((button) => {
            button.classList.toggle('active', button.dataset.target === current);
        });
    }, { passive: true });

    const handleOutsidePointer = (event) => {
        if (!picker.isConnected) {
            document.removeEventListener('pointerdown', handleOutsidePointer, true);
            return;
        }
        if (picker.classList.contains('hidden')) return;
        if (picker.contains(event.target)) return;
        if (triggerButton && triggerButton.contains(event.target)) return;
        onClickOutside(event);
    };
    document.addEventListener('pointerdown', handleOutsidePointer, true);

    if (triggerButton) {
        const reposition = () => {
            if (!picker.isConnected || picker.classList.contains('hidden')) return;
            positionElementRelativeToAnchor(picker, triggerButton, { placement: 'top-start', gap: 6, useFixed: true });
        };
        requestAnimationFrame(reposition);
        new MutationObserver(reposition).observe(picker, { attributes: true, attributeFilter: ['class'] });
    }

    return picker;
}
