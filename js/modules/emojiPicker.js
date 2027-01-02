import { nyaitterEmojiUrl, resolveEmojiImage } from './emojiAssets.js';
import { ICONS } from '../icons.js';
import { escapeHTML, showAppConfirm, svgEmojiAttr } from '../utils/helpers.js';
import { positionElementRelativeToAnchor, trackAnchoredElement } from '../utils/anchorPosition.js';
import { t } from './i18n.js';
import {
    customEmojiFormats,
    customEmojiIds,
    loadCustomEmojiList,
} from './nyarkdown.js';
import {
    getRecentEmojiValues,
    pushRecentEmojiValue,
    getPickerSetIds,
    loadPickerSets,
    removePickerSet,
} from './hub.js';
import {
    lookupHubEmojiSets,
    getCachedHubEmojiSets,
    hubEmojiFileUrl,
} from './hubEmoji.js';
import './svgEmoji.js';
import '../iconsExtra.js';

// NEmoji のID一覧。ビルトインのうち、ここに無いものは NXEmoji として扱う
const nEmojiIds = [
    'neko',
    'smile',
    'he-',
    'huh',
    'angry',
    'good',
    'bad',
    'right',
    'left',
    'sinu',
    'what',
    'paper',
    'x',
    'write',
    'semicolon',
    'star',
    'reply',
    'nyaitterteam-bug',
    'nyaitterteam',
    'repost',
    'like',
    'explosion',
    'veryx2-long-cat',
    'exclamation',
    'tmt',
    'vrc',
    'emoji',
    'question',
    'nemui',
    'kirakira',
    'danger',
    'dame',
    'nyax',
    'nyaitter',
    'crew',
    'nekochat',
    'sitai',
    'ecb',
    'srb',
    'onigiri',
    'sushi',
];
const nEmojiIdSet = new Set(nEmojiIds);

function emojiButtonHtml(value, url, name, format) {
    return `<button type="button" class="emoji-panel-item" data-value="${escapeHTML(value)}" title="${escapeHTML(name)}" aria-label="${escapeHTML(name)}"><img src="${escapeHTML(url)}" alt="${escapeHTML(name)}"${svgEmojiAttr(format)} loading="lazy"></button>`;
}

// 生成したピッカーの document リスナーと監視の登録控え。
// ピッカーが破棄されたまま登録が残ると要素ごと保持され続けるため、
// 次の生成時に破棄済みの登録をまとめて解除する。
const pickerRegistrations = new Set();

function sweepPickerRegistrations() {
    for (const registration of pickerRegistrations) {
        if (!registration.picker.isConnected) {
            registration.cleanup();
            pickerRegistrations.delete(registration);
        }
    }
}

export function disposeEmojiPicker(picker, { remove = true } = {}) {
    for (const registration of pickerRegistrations) {
        if (registration.picker !== picker) continue;
        registration.cleanup();
        pickerRegistrations.delete(registration);
        break;
    }
    if (remove) picker?.remove();
}

export async function emoji_picker_create({
    onEmojiSelect = () => {},
    onClickOutside = () => {},
    triggerButton = null,
    normalizeUnicode = null,
} = {}) {
    sweepPickerRegistrations();
    await loadPickerSets();
    const recentSetIds = getRecentEmojiValues()
        .map((value) => /^_([A-Za-z0-9_-]{1,40}):/.exec(value)?.[1])
        .filter(Boolean);
    const wantedSetIds = [...new Set([...getPickerSetIds(), ...recentSetIds])];
    const [emojiList] = await Promise.all([
        loadCustomEmojiList(),
        wantedSetIds.length > 0 ? lookupHubEmojiSets(wantedSetIds).catch(() => []) : Promise.resolve([]),
    ]);
    const nameById = new Map(
        (Array.isArray(emojiList) ? emojiList : []).map((emoji) => [
            String(emoji?.id || ''),
            String(emoji?.name || emoji?.id || ''),
        ]),
    );
    const buildRecentItems = () => getRecentEmojiValues()
        .map((value) => {
            const image = resolveEmojiImage(value);
            return image ? emojiButtonHtml(value, image.url, image.name, image.format) : '';
        })
        .join('');

    const composerForm = triggerButton?.closest('.post-form');
    const composerPicker = Boolean(composerForm);
    const picker = document.createElement('div');
    picker.id = 'emoji-picker';
    picker.className = 'emoji-panel';
    picker.style.position = 'absolute';
    picker.style.zIndex = '1000';
    // The composer knows the picker height from CSS and the anchor before
    // it is shown. Do not let WebKit build an unbounded first flex layout.
    if (composerPicker) picker.style.display = 'none';

    let pickerSets = [];
    let activeTab = null;
    let sections = [];
    const tabs = new Map();

    const tabInnerHtml = (key) => {
        if (key === 'unicode') return `<span>Unicode</span>`;
        if (key === 'recent') {
            return `<span class="emoji-panel-tab-icon">${ICONS.clock}</span><span>${t('emoji.recent')}</span>`;
        }
        if (key === 'nemoji') {
            return `<img class="emoji-panel-tab-thumb" src="${escapeHTML(nyaitterEmojiUrl('nyaitter'))}" alt=""><span>NEmoji</span>`;
        }
        if (key === 'nxemoji') {
            return `<img class="emoji-panel-tab-thumb" src="${escapeHTML(nyaitterEmojiUrl('nyax'))}" alt=""><span>NXEmoji</span>`;
        }
        const set = pickerSets.find((entry) => `set-${entry.id}` === key);
        if (!set) return '';
        const first = set.emojis?.[0];
        return `${first ? `<img class="emoji-panel-tab-thumb" src="${escapeHTML(hubEmojiFileUrl(set.id, first.id))}" alt=""${svgEmojiAttr(first.format)}>` : ''}<span class="emoji-panel-tab-label">${escapeHTML(set.name)}</span>`;
    };

    const sectionHtml = (key, recentItems) => {
        if (key === 'unicode') {
            return `<section class="emoji-panel-section" data-section="unicode">
                <h3 class="emoji-panel-section-title">Unicode</h3>
                <form class="emoji-panel-unicode-form">
                    <input class="nui-input" type="text" inputmode="text" maxlength="16" placeholder="😺" aria-label="${escapeHTML(t('dm.emoji_select_title'))}" autocomplete="off">
                    <button type="submit" class="nui-button" disabled aria-label="${escapeHTML(t('mcsmsg.reaction_picker'))}">${ICONS.plus}</button>
                </form>
            </section>`;
        }
        if (key === 'recent') {
            return `
            <section class="emoji-panel-section" data-section="recent">
                <h3 class="emoji-panel-section-title">${t('emoji.recent')}</h3>
                <div class="emoji-panel-grid">${recentItems}</div>
            </section>`;
        }
        if (key === 'nemoji' || key === 'nxemoji') {
            const isNEmoji = key === 'nemoji';
            const label = isNEmoji ? 'NEmoji' : 'NXEmoji';
            const ids = customEmojiIds.filter((id) => nEmojiIdSet.has(id) === isNEmoji);
            return `
            <section class="emoji-panel-section" data-section="${key}">
                <h3 class="emoji-panel-section-title">${label}</h3>
                <div class="emoji-panel-grid">${ids
                    .map((id) => emojiButtonHtml(`_${id}_`, nyaitterEmojiUrl(id), nameById.get(id) || id, customEmojiFormats.get(id) || 'svg'))
                    .join('')}</div>
            </section>`;
        }
        const set = pickerSets.find((entry) => `set-${entry.id}` === key);
        if (!set) return '';
        return `
            <section class="emoji-panel-section" data-section="set-${escapeHTML(set.id)}">
                <div class="emoji-panel-section-header">
                    <h3 class="emoji-panel-section-title">${escapeHTML(set.name)}</h3>
                    <button type="button" class="emoji-panel-set-remove" data-remove-picker-set="${escapeHTML(set.id)}" aria-label="${t('hub.picker_remove')}">${ICONS.trash}</button>
                </div>
                <div class="emoji-panel-grid">${(set.emojis || [])
                    .map((emoji) => emojiButtonHtml(
                        `_${set.id}:${emoji.id}_`,
                        hubEmojiFileUrl(set.id, emoji.id),
                        emoji.name || emoji.id,
                        String(emoji.format || '').toLowerCase(),
                    ))
                    .join('')}</div>
            </section>`;
    };

    const setTabState = (key, selected) => {
        const tab = tabs.get(key);
        tab.classList.toggle('active', selected);
        tab.classList.toggle('is-active', selected);
        tab.setAttribute('aria-selected', String(selected));
    };

    const setActiveTab = (key) => {
        if (activeTab === key) return;
        setTabState(activeTab, false);
        setTabState(key, true);
        activeTab = key;
    };

    let scrollSpySuppressed = false;
    let scrollSpyTimer = null;

    const updateActiveFromScroll = () => {
        if (scrollSpySuppressed) return;
        const body = picker.querySelector('.emoji-panel-body');
        if (!body || !picker.isConnected || body.clientHeight === 0) return;
        if (!sections.length) return;
        const bodyTop = body.getBoundingClientRect().top;
        let current = sections[0].dataset.section;
        for (const section of sections) {
            if (section.getBoundingClientRect().top - bodyTop > 8) break;
            current = section.dataset.section;
        }
        if (body.scrollTop > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight - 2) {
            current = sections[sections.length - 1].dataset.section;
        }
        if (current) setActiveTab(current);
    };

    // offsetTop はズームの影響を受けないレイアウト座標で、scrollTop と同じ系になる。
    const offsetTopFromRoot = (el) => {
        let top = 0;
        let node = el;
        while (node) {
            top += node.offsetTop;
            node = node.offsetParent;
        }
        return top;
    };

    const sectionScrollTarget = (body, section) => {
        const maxScroll = Math.max(0, body.scrollHeight - body.clientHeight);
        const top = offsetTopFromRoot(section) - offsetTopFromRoot(body) - body.clientTop;
        return Math.min(Math.max(0, top), maxScroll);
    };

    const clearScrollSpy = () => {
        scrollSpySuppressed = false;
        if (scrollSpyTimer !== null) {
            clearTimeout(scrollSpyTimer);
            scrollSpyTimer = null;
        }
    };

    const resumeScrollSpy = () => {
        if (!scrollSpySuppressed) return;
        scrollSpySuppressed = false;
        if (scrollSpyTimer !== null) {
            clearTimeout(scrollSpyTimer);
            scrollSpyTimer = null;
        }
        updateActiveFromScroll();
    };

    const handleBodyScroll = () => {
        if (scrollSpySuppressed) return;
        updateActiveFromScroll();
    };

    const cancelScrollAnimation = () => {
        resumeScrollSpy();
    };

    const scrollToSection = (key) => {
        const body = picker.querySelector('.emoji-panel-body');
        const section = body
            ? sections.find((entry) => entry.dataset.section === key)
            : null;
        if (!body || !section) return;
        setActiveTab(key);
        clearScrollSpy();
        const target = sectionScrollTarget(body, section);
        if (Math.abs(body.scrollTop - target) <= 1) {
            body.scrollTop = target;
            return;
        }
        // 選んだタブを保ったまま、画面のスムーズスクロールで目的の節へ移る。
        scrollSpySuppressed = true;
        scrollSpyTimer = setTimeout(resumeScrollSpy, 700);
        body.scrollTo({ top: target, behavior: 'smooth' });
    };

    const renderPicker = () => {
        const scrollTop = picker.querySelector('.emoji-panel-body')?.scrollTop || 0;
        const pickerSetIds = getPickerSetIds();
        pickerSets = getCachedHubEmojiSets().filter((set) => pickerSetIds.includes(set.id));
        const keys = [];
        const recentItems = buildRecentItems();
        if (recentItems) keys.push('recent');
        if (normalizeUnicode) keys.push('unicode');
        keys.push('nemoji');
        keys.push('nxemoji');
        for (const set of pickerSets) keys.push(`set-${set.id}`);
        if (!keys.includes(activeTab)) activeTab = keys[0];
        picker.innerHTML = `
        <div class="emoji-panel-header">
            <div class="emoji-panel-tabs nui-tabs" role="tablist" data-nui="tabs">${keys.map((key) => `
                <button type="button" class="tab-button nui-tab ${key.startsWith('set-') ? 'emoji-panel-tab-set ' : ''}${key === activeTab ? 'active is-active' : ''}" data-picker-tab="${escapeHTML(key)}" role="tab" aria-selected="${key === activeTab}">${tabInnerHtml(key)}</button>`).join('')}
            </div>
            <button type="button" class="emoji-panel-add" aria-label="${t('hub.title')}">${ICONS.plus}</button>
        </div>
        <div class="emoji-panel-body">${keys.map((key) => sectionHtml(key, recentItems)).join('')}</div>`;
        const body = picker.querySelector('.emoji-panel-body');
        tabs.clear();
        for (const tab of picker.querySelectorAll('[data-picker-tab]')) tabs.set(tab.dataset.pickerTab, tab);
        if (body) {
            sections = [...body.querySelectorAll('.emoji-panel-section')];
            clearScrollSpy();
            body.scrollTop = scrollTop;
            body.addEventListener('scroll', handleBodyScroll, { passive: true });
            body.addEventListener('pointerdown', cancelScrollAnimation);
            body.addEventListener('wheel', cancelScrollAnimation, { passive: true });
            body.addEventListener('touchstart', cancelScrollAnimation, { passive: true });
        }
        updateActiveFromScroll();
    };
    renderPicker();

    if (normalizeUnicode) {
        picker.addEventListener('input', event => {
            const form = event.target.closest('.emoji-panel-unicode-form');
            if (form) form.querySelector('button').disabled = !normalizeUnicode(event.target.value);
        });
        picker.addEventListener('submit', event => {
            if (!event.target.matches('.emoji-panel-unicode-form')) return;
            event.preventDefault();
            event.stopPropagation();
            const value = normalizeUnicode(event.target.querySelector('input').value);
            if (value) onEmojiSelect(value);
        });
    }

    picker.addEventListener('click', async (event) => {
        const addButton = event.target.closest('.emoji-panel-add');
        if (addButton) {
            window.location.hash = '#hub';
            onClickOutside(event);
            return;
        }
        const removeButton = event.target.closest('[data-remove-picker-set]');
        if (removeButton) {
            const setId = removeButton.dataset.removePickerSet;
            if (await showAppConfirm(t('hub.picker_remove_confirm'))) {
                removePickerSet(setId);
                renderPicker();
            }
            return;
        }
        const tab = event.target.closest('[data-picker-tab]');
        if (tab) {
            scrollToSection(tab.dataset.pickerTab);
            return;
        }
        const item = event.target.closest('.emoji-panel-item');
        if (item) {
            const value = item.dataset.value || '';
            if (!value) return;
            pushRecentEmojiValue(value);
            renderPicker();
            onEmojiSelect(value);
        }
    });

    let classObserver = null;
    let anchorTracking = null;
    const stopTracking = () => { anchorTracking?.abort(); anchorTracking = null; };
    const registration = {
        picker,
        cleanup: () => {
            document.removeEventListener('pointerdown', handleOutsidePointer, true);
            classObserver?.disconnect();
            stopTracking();
            clearScrollSpy();
        },
    };
    const handleOutsidePointer = (event) => {
        if (!picker.isConnected) {
            registration.cleanup();
            pickerRegistrations.delete(registration);
            return;
        }
        if (picker.classList.contains('hidden')) return;
        if (picker.contains(event.target)) return;
        if (triggerButton && triggerButton.contains(event.target)) return;
        if (event.target.closest?.('#app-dialog-modal')) return;
        onClickOutside(event);
    };
    document.addEventListener('pointerdown', handleOutsidePointer, true);
    pickerRegistrations.add(registration);

    if (triggerButton) {
        if (composerPicker) picker.addEventListener('pointerdown', event => {
            if (document.activeElement === composerForm.querySelector('#post-content')) event.preventDefault();
        });
        const isVisible = () => picker.isConnected && !picker.classList.contains('hidden')
            && triggerButton.isConnected && !triggerButton.closest('[inert]') && triggerButton.getClientRects().length;
        const reposition = () => {
            if (!isVisible()) {
                if (composerPicker) picker.classList.add('hidden');
                stopTracking(); return;
            }
            const header = picker.querySelector('.emoji-panel-header');
            const item = picker.querySelector('.emoji-panel-item');
            positionElementRelativeToAnchor(picker, triggerButton, {
                placement: composerPicker ? 'bottom-start' : 'top-start', gap: 6, useFixed: true,
                useVisualViewport: composerPicker, avoidAnchor: composerPicker,
                constrainHeightWithCss: composerPicker,
                minUsableHeight: (header?.offsetHeight ?? 0) + (item?.offsetHeight ?? 0) + 8,
                signal: anchorTracking?.signal,
            });
        };
        const syncPosition = () => {
            if (!isVisible()) { stopTracking(); return; }
            if (!composerPicker) { reposition(); return; }
            if (anchorTracking) { reposition(); return; }
            anchorTracking = new AbortController();
            const { signal } = anchorTracking;
            // Establish the shared height budget before the first visible
            // layout (also on reopening). Then measure the real panel width
            // and position it using the same anchor after enabling display.
            picker.style.display = 'none';
            try {
                reposition();
            } finally {
                picker.style.removeProperty('display');
            }
            trackAnchoredElement(reposition, signal, { defer: true, ignoreScrollWithin: picker, anchor: triggerButton });
            window.addEventListener('hashchange', () => { picker.classList.add('hidden'); stopTracking(); }, { signal });
        };
        requestAnimationFrame(syncPosition);
        classObserver = new MutationObserver(syncPosition);
        classObserver.observe(picker, { attributes: true, attributeFilter: ['class'] });
    }

    return picker;
}
