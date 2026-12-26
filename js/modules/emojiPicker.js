import { clientBase } from '../utils/clientBase.js';
import { loadStylesheets } from './stylesheets.js';
import { ICONS } from '../icons.js';
import { escapeHTML, showAppConfirm, svgEmojiAttr } from '../utils/helpers.js';
import { positionElementRelativeToAnchor } from '../utils/anchorPosition.js';
import { t } from './i18n.js';
import {
    customEmojiFormats,
    customEmojiIds,
    loadCustomEmojiList,
    customEmojiSet,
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


// ルート直下絶対パスではなく、このモジュール (js/modules/) からの相対で解決する。
// 配信ベース配下 (任意のリバースプロキシ接頭辞) でも壊れない。
const EMOJI_BASE_URL = new URL('emoji/', clientBase);

function nyaitterEmojiUrl(id) {
    return `${EMOJI_BASE_URL.href}${encodeURIComponent(id)}.${customEmojiFormats.get(id) || 'svg'}`;
}

function resolveEmojiImage(value) {
    if (typeof value !== 'string') return null;
    const builtIn = /^_([A-Za-z0-9_-]{1,80})_$/.exec(value);
    if (builtIn && customEmojiSet.has(builtIn[1])) {
        return {
            url: nyaitterEmojiUrl(builtIn[1]),
            name: builtIn[1],
            format: customEmojiFormats.get(builtIn[1]) || 'svg',
        };
    }
    const hub = /^_([A-Za-z0-9_-]{1,40}):([A-Za-z0-9_-]{1,40})_$/.exec(value);
    if (hub) {
        const set = getCachedHubEmojiSets().find((entry) => entry.id === hub[1]);
        const emoji = set?.emojis?.find((entry) => entry.id === hub[2]);
        if (set && emoji) {
            return {
                url: hubEmojiFileUrl(set.id, emoji.id),
                name: emoji.name || emoji.id,
                format: String(emoji.format || '').toLowerCase(),
            };
        }
    }
    return null;
}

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

export async function emoji_picker_create({
    onEmojiSelect = () => {},
    onClickOutside = () => {},
    triggerButton = null,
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
        loadStylesheets('emojiPicker'),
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

    const picker = document.createElement('div');
    picker.id = 'emoji-picker';
    picker.className = 'emoji-panel';
    picker.style.position = 'absolute';
    picker.style.zIndex = '1000';

    let pickerSets = [];
    let activeTab = null;

    const tabInnerHtml = (key) => {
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

    const sectionHtml = (key) => {
        if (key === 'recent') {
            return `
            <section class="emoji-panel-section" data-section="recent">
                <h3 class="emoji-panel-section-title">${t('emoji.recent')}</h3>
                <div class="emoji-panel-grid">${buildRecentItems()}</div>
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

    const setActiveTab = (key) => {
        activeTab = key;
        picker.querySelectorAll('[data-picker-tab]').forEach((tab) => {
            const isActive = tab.dataset.pickerTab === key;
            tab.classList.toggle('active', isActive);
            tab.classList.toggle('is-active', isActive);
            tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
        });
    };

    let scrollAnimation = null;

    const updateActiveFromScroll = () => {
        if (scrollAnimation) return;
        const body = picker.querySelector('.emoji-panel-body');
        if (!body || !picker.isConnected || body.clientHeight === 0) return;
        const sections = [...body.querySelectorAll('.emoji-panel-section')];
        if (!sections.length) return;
        const bodyTop = body.getBoundingClientRect().top;
        let current = sections[0].dataset.section;
        for (const section of sections) {
            if (section.getBoundingClientRect().top - bodyTop <= 8) {
                current = section.dataset.section;
            }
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

    const stopScrollAnimation = () => {
        if (!scrollAnimation) return;
        cancelAnimationFrame(scrollAnimation.frame);
        scrollAnimation = null;
    };

    const handleBodyScroll = () => {
        if (scrollAnimation) return;
        updateActiveFromScroll();
    };

    const cancelScrollAnimation = () => {
        if (!scrollAnimation) return;
        stopScrollAnimation();
        updateActiveFromScroll();
    };

    const scrollToSection = (key) => {
        const body = picker.querySelector('.emoji-panel-body');
        const section = body
            ? [...body.querySelectorAll('.emoji-panel-section')].find((entry) => entry.dataset.section === key)
            : null;
        if (!body || !section) return;
        setActiveTab(key);
        stopScrollAnimation();
        if (Math.abs(body.scrollTop - sectionScrollTarget(body, section)) <= 1) {
            body.scrollTop = sectionScrollTarget(body, section);
            return;
        }
        const animation = { frame: 0, start: performance.now(), last: performance.now() };
        scrollAnimation = animation;
        const step = (now) => {
            if (scrollAnimation !== animation) return;
            const dt = Math.min(50, Math.max(1, now - animation.last));
            animation.last = now;
            // 目標は毎フレーム取り直し、途中のレイアウト変化を同じ動きの中で吸収する。
            const target = sectionScrollTarget(body, section);
            const remaining = target - body.scrollTop;
            if (Math.abs(remaining) <= 1 || now - animation.start > 1500) {
                body.scrollTop = target;
                scrollAnimation = null;
                return;
            }
            body.scrollTop += remaining * (1 - Math.exp(-dt / 60));
            animation.frame = requestAnimationFrame(step);
        };
        animation.frame = requestAnimationFrame(step);
    };

    const renderPicker = () => {
        const scrollTop = picker.querySelector('.emoji-panel-body')?.scrollTop || 0;
        const pickerSetIds = getPickerSetIds();
        pickerSets = getCachedHubEmojiSets().filter((set) => pickerSetIds.includes(set.id));
        const keys = [];
        if (buildRecentItems()) keys.push('recent');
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
        <div class="emoji-panel-body">${keys.map((key) => sectionHtml(key)).join('')}</div>`;
        const body = picker.querySelector('.emoji-panel-body');
        if (body) {
            stopScrollAnimation();
            body.scrollTop = scrollTop;
            body.addEventListener('scroll', handleBodyScroll, { passive: true });
            body.addEventListener('pointerdown', cancelScrollAnimation);
            body.addEventListener('wheel', cancelScrollAnimation, { passive: true });
            body.addEventListener('touchstart', cancelScrollAnimation, { passive: true });
        }
        updateActiveFromScroll();
    };
    renderPicker();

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
    const registration = {
        picker,
        cleanup: () => {
            document.removeEventListener('pointerdown', handleOutsidePointer, true);
            classObserver?.disconnect();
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
        const reposition = () => {
            if (!picker.isConnected || picker.classList.contains('hidden')) return;
            positionElementRelativeToAnchor(picker, triggerButton, { placement: 'top-start', gap: 6, useFixed: true });
        };
        requestAnimationFrame(reposition);
        classObserver = new MutationObserver(reposition);
        classObserver.observe(picker, { attributes: true, attributeFilter: ['class'] });
    }

    return picker;
}
