import { ICONS } from '../icons.js';
import { t } from './i18n.js';
import { showAppAlert, showAppConfirm, showToast } from '../utils/helpers.js';
import {
    applyAdvancedThemeDraftRules,
    countSelectorMatches,
    isValidSelector,
    loadAdvancedThemeBody,
    saveAdvancedTheme,
    setActiveAdvancedTheme,
    validateAdvancedThemeProps,
} from './advancedTheme.js';
import '../iconsExtra.js';

const PANEL_ID = 'advanced-theme-editor';
const HANDLE_ID = 'advtheme-rotate-handle';
const SELECTED_ATTR = 'data-advtheme-selected';
const TAP_THRESHOLD_PX = 8;
const COLOR_PROPS = ['color', 'background-color', 'border-color'];

let panel = null;
let refs = {};
let state = null;

function freshState() {
    return {
        themeId: null,
        rules: new Map(),
        selectedEl: null,
        chain: [],
        depth: 0,
        selector: '',
        mode: 'both',
        editMode: false,
        dirty: false,
        titleDirty: false,
        history: [],
        baseline: '[]',
        historyGestureKey: null,
        historyGestureAt: 0,
        historySuspended: false,
        abort: null,
        dragging: null,
        rotating: null,
        pendingTap: null,
    };
}

function ruleKey(selector, mode) {
    return `${mode}\n${selector}`;
}

function currentRule() {
    if (!state?.selector) return null;
    return state.rules.get(ruleKey(state.selector, state.mode)) || null;
}

function visualScale(element) {
    if (!element || !element.offsetWidth) return 1;
    const ratio = element.getBoundingClientRect().width / element.offsetWidth;
    return ratio > 0 ? ratio : 1;
}

// translate の効き具合。translate は要素自身の倍率や回転の外側に効くため、
// 要素自身ではなく親側の倍率で測る（親の倍率と全体の縮小だけが効く）。
function translateScale(element) {
    const parent = element?.parentElement;
    if (!parent || !parent.offsetWidth) return appScale();
    const ratio = parent.getBoundingClientRect().width / parent.offsetWidth;
    return ratio > 0 ? ratio : appScale();
}

function appScale() {
    const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-scale'));
    return Number.isFinite(value) && value > 0 ? value : visualScale(document.body);
}

function stableClasses(element) {
    const excluded = /^(hidden|active|is-active|selected|open|show|visible|current|disabled|loading|liked|playing|dragging)$/;
    return [...element.classList].filter((name) => (
        /^[A-Za-z][\w-]*$/.test(name)
        && !excluded.test(name)
        && !name.startsWith('is-')
        && !name.startsWith('has-')
        && !name.startsWith('advtheme')
    ));
}

function simpleCandidates(element) {
    const tag = element.tagName.toLowerCase();
    const classes = stableClasses(element);
    const candidates = [];
    if (element.id && /^[A-Za-z][\w-]*$/.test(element.id)) candidates.push(`#${CSS.escape(element.id)}`);
    for (const name of classes) {
        candidates.push(`${tag}.${CSS.escape(name)}`);
        candidates.push(`.${CSS.escape(name)}`);
    }
    if (classes.length > 1) {
        candidates.push(tag + classes.map((name) => `.${CSS.escape(name)}`).join(''));
    }
    candidates.push(tag);
    return candidates;
}

function matchesExactly(selector, element) {
    try {
        const nodes = document.querySelectorAll(selector);
        return nodes.length === 1 && nodes[0] === element;
    } catch (_) {
        return false;
    }
}

function structuralSelector(element) {
    const path = [];
    let node = element;
    while (node && node !== document.body && node.nodeType === 1) {
        const tag = node.tagName.toLowerCase();
        const parent = node.parentElement;
        if (!parent) {
            path.unshift(tag);
            break;
        }
        const sameTag = [...parent.children].filter((sibling) => sibling.tagName === node.tagName);
        path.unshift(sameTag.length > 1 ? `${tag}:nth-of-type(${sameTag.indexOf(node) + 1})` : tag);
        node = parent;
    }
    // body 自体は含めない。モード別の接頭辞（body.light / body.dark）と重なるため。
    return path.join(' > ');
}

export function generateElementSelector(element) {
    for (const candidate of simpleCandidates(element)) {
        if (matchesExactly(candidate, element)) return candidate;
    }
    const childCandidates = simpleCandidates(element).slice(0, 4);
    let ancestor = element.parentElement;
    while (ancestor && ancestor !== document.body && ancestor.nodeType === 1) {
        for (const parentCandidate of simpleCandidates(ancestor)) {
            for (const childCandidate of childCandidates) {
                const selector = `${parentCandidate} > ${childCandidate}`;
                if (matchesExactly(selector, element)) return selector;
            }
        }
        ancestor = ancestor.parentElement;
    }
    return structuralSelector(element);
}

function buildChain(element) {
    const chain = [element];
    let parent = element.parentElement;
    while (parent && parent !== document.body && parent.nodeType === 1) {
        chain.push(parent);
        parent = parent.parentElement;
    }
    return chain;
}

function isInPanel(node) {
    return Boolean(node instanceof Element && (node.closest(`#${PANEL_ID}`) || node.closest(`#${HANDLE_ID}`)));
}

function panelHtml() {
    const colorRows = COLOR_PROPS.map((key) => `
        <div class="advtheme-prop-row">
            <span class="advtheme-prop-label">${t(`advtheme.prop.${key}`)}</span>
            <input type="color" class="advtheme-color-picker" data-color-picker="${key}">
            <input type="text" class="nui-input advtheme-color-text" data-color-text="${key}" maxlength="7" placeholder="#000000">
            <button type="button" class="advtheme-clear-button" data-color-clear="${key}" aria-label="${t('advtheme.clear')}">×</button>
        </div>`).join('');
    const numberRow = (key, min, max, step) => `
        <div class="advtheme-prop-row">
            <label class="advtheme-prop-label" for="advtheme-prop-${key}">${t(`advtheme.prop.${key}`)}</label>
            <input type="range" class="advtheme-range" data-number-range="${key}" min="${min}" max="${max}" step="${step}">
            <input type="number" class="nui-input advtheme-number" id="advtheme-prop-${key}" data-number-input="${key}" min="${min}" max="${max}" step="${step}">
        </div>`;
    return `
    <div class="advtheme-panel-header" id="advtheme-drag-handle">
        <span class="advtheme-panel-title">${t('settings.advanced_theme')}</span>
        <button type="button" class="advtheme-icon-button" id="advtheme-collapse" aria-label="${t('advtheme.collapse')}">${ICONS.minimize}</button>
        <button type="button" class="advtheme-icon-button" id="advtheme-close" aria-label="${t('common.close')}">${ICONS.close}</button>
    </div>
    <div class="advtheme-panel-body" id="advtheme-panel-body">
        <div class="advtheme-action-row">
            <button type="button" class="nui-button-secondary advtheme-edit-mode-button" id="advtheme-edit-mode">${t('advtheme.edit_mode')}: ${t('advtheme.off')}</button>
            <button type="button" class="nui-button-secondary advtheme-undo-button" id="advtheme-undo" disabled>${ICONS.undo || ''}<span>${t('advtheme.undo')}</span></button>
        </div>
        <p class="advtheme-hint">${t('advtheme.select_hint')}</p>
        <label class="advtheme-field">
            <span>${t('advtheme.selector')}</span>
            <input type="text" class="nui-input" id="advtheme-selector" autocomplete="off" spellcheck="false">
        </label>
        <label class="advtheme-field">
            <span>${t('advtheme.range')}</span>
            <input type="range" class="advtheme-range" id="advtheme-depth" min="0" max="0" step="1" value="0">
        </label>
        <p class="advtheme-match" id="advtheme-match" role="status"></p>
        <fieldset class="advtheme-props-fieldset" id="advtheme-props-fieldset">
            <div class="advtheme-mode-row" role="group" aria-label="${t('advtheme.mode')}">
                <button type="button" data-advtheme-mode="both">${t('advtheme.mode.both')}</button>
                <button type="button" data-advtheme-mode="light">${t('settings.theme.light')}</button>
                <button type="button" data-advtheme-mode="dark">${t('settings.theme.dark')}</button>
            </div>
            <div class="advtheme-props">
                ${colorRows}
                ${numberRow('font-size', 8, 40, 1)}
                ${numberRow('scale', 0.2, 3, 0.05)}
                <div class="advtheme-prop-row">
                    <span class="advtheme-prop-label">${t('advtheme.prop.translate')}</span>
                    <input type="number" class="nui-input advtheme-number" id="advtheme-translate-x" step="1" aria-label="x">
                    <input type="number" class="nui-input advtheme-number" id="advtheme-translate-y" step="1" aria-label="y">
                </div>
                ${numberRow('rotate', -180, 180, 1)}
                ${numberRow('opacity', 0, 1, 0.05)}
            </div>
            <button type="button" class="nui-button-secondary advtheme-remove-button" id="advtheme-remove-rules">${t('advtheme.remove_rules')}</button>
        </fieldset>
    </div>
    <div class="advtheme-panel-footer" id="advtheme-panel-footer">
        <label class="advtheme-field">
            <span>${t('advtheme.theme_title')}</span>
            <input type="text" class="nui-input" id="advtheme-title" maxlength="100">
        </label>
        <div class="advtheme-panel-actions">
            <button type="button" class="nui-button" id="advtheme-save">${t('common.save')}</button>
            <button type="button" class="nui-button-secondary" id="advtheme-close-bottom">${t('common.close')}</button>
        </div>
    </div>`;
}

function ensurePanel() {
    if (panel && !panel.isConnected) {
        // パネルが画面側から取り除かれていたら、作り直す。
        panel = null;
        refs = {};
    }
    if (panel) return panel;
    const element = document.createElement('div');
    element.id = PANEL_ID;
    element.className = 'advtheme-panel';
    element.hidden = true;
    try {
        element.innerHTML = panelHtml();
        document.body.appendChild(element);
        panel = element;
        refs = {
            body: element.querySelector('#advtheme-panel-body'),
            footer: element.querySelector('#advtheme-panel-footer'),
            propsFieldset: element.querySelector('#advtheme-props-fieldset'),
            header: element.querySelector('#advtheme-drag-handle'),
            collapse: element.querySelector('#advtheme-collapse'),
            close: element.querySelector('#advtheme-close'),
            closeBottom: element.querySelector('#advtheme-close-bottom'),
            editMode: element.querySelector('#advtheme-edit-mode'),
            undo: element.querySelector('#advtheme-undo'),
            selector: element.querySelector('#advtheme-selector'),
            depth: element.querySelector('#advtheme-depth'),
            match: element.querySelector('#advtheme-match'),
            title: element.querySelector('#advtheme-title'),
            save: element.querySelector('#advtheme-save'),
            removeRules: element.querySelector('#advtheme-remove-rules'),
            modeButtons: [...element.querySelectorAll('[data-advtheme-mode]')],
            colorPickers: Object.fromEntries([...element.querySelectorAll('[data-color-picker]')].map((el) => [el.dataset.colorPicker, el])),
            colorTexts: Object.fromEntries([...element.querySelectorAll('[data-color-text]')].map((el) => [el.dataset.colorText, el])),
            numberInputs: Object.fromEntries([...element.querySelectorAll('[data-number-input]')].map((el) => [el.dataset.numberInput, el])),
            numberRanges: Object.fromEntries([...element.querySelectorAll('[data-number-range]')].map((el) => [el.dataset.numberRange, el])),
            translateX: element.querySelector('#advtheme-translate-x'),
            translateY: element.querySelector('#advtheme-translate-y'),
        };
        bindPanelEvents();
    } catch (error) {
        // 作りかけのパネルを残すと、次に開くときも同じ所で失敗し続ける。捨てて作り直せる状態に戻す。
        element.remove();
        panel = null;
        refs = {};
        throw error;
    }
    return panel;
}

function ensureHandle() {
    let handle = document.getElementById(HANDLE_ID);
    if (!handle) {
        handle = document.createElement('div');
        handle.id = HANDLE_ID;
        handle.className = 'advtheme-rotate-handle';
        handle.innerHTML = ICONS.rotate || '';
        handle.hidden = true;
        document.body.appendChild(handle);
    }
    return handle;
}

function draftRulesArray() {
    return [...state.rules.values()];
}

function applyDraft() {
    applyAdvancedThemeDraftRules(draftRulesArray());
}

const HISTORY_LIMIT = 100;
const HISTORY_COALESCE_MS = 2000;

function snapshotRules() {
    return draftRulesArray().map((rule) => ({
        selector: rule.selector,
        mode: rule.mode,
        props: JSON.parse(JSON.stringify(rule.props)),
    }));
}

function serializeRules() {
    return JSON.stringify(snapshotRules());
}

function markDirty() {
    state.dirty = state.titleDirty || serializeRules() !== state.baseline;
}

function syncUndoButton() {
    if (refs.undo) refs.undo.disabled = !state?.history?.length;
}

// 変更前の状態を履歴に積む。同じ操作の連続入力は1手にまとめる。
function recordHistory(before, coalesceKey = null) {
    if (state.historySuspended) return;
    const now = Date.now();
    if (coalesceKey && state.historyGestureKey === coalesceKey && now - state.historyGestureAt < HISTORY_COALESCE_MS) {
        state.historyGestureAt = now;
        return;
    }
    state.history.push(before);
    if (state.history.length > HISTORY_LIMIT) state.history.shift();
    state.historyGestureKey = coalesceKey;
    state.historyGestureAt = now;
    syncUndoButton();
}

// ドラッグや回転ドラッグの開始時に呼ぶ。確定までを1手として扱う。
function beginGestureHistory() {
    state.history.push(snapshotRules());
    if (state.history.length > HISTORY_LIMIT) state.history.shift();
    state.historyGestureKey = null;
    state.historySuspended = true;
    syncUndoButton();
}

function endGestureHistory() {
    if (!state.historySuspended) return;
    state.historySuspended = false;
    // 動かさずに終わった場合は履歴に残さない。
    const top = state.history[state.history.length - 1];
    if (top && JSON.stringify(top) === serializeRules()) {
        state.history.pop();
        syncUndoButton();
    }
}

function undoLastEdit() {
    if (!state?.history?.length) return;
    const snapshot = state.history.pop();
    state.rules = new Map(snapshot.map((rule) => [ruleKey(rule.selector, rule.mode), {
        selector: rule.selector,
        mode: rule.mode,
        props: JSON.parse(JSON.stringify(rule.props)),
    }]));
    state.historyGestureKey = null;
    markDirty();
    applyDraft();
    syncFormFromRule();
    positionHandle();
    syncUndoButton();
}

function updateRule(mutator, historyKey = null) {
    if (!state.selector) return;
    const before = snapshotRules();
    const key = ruleKey(state.selector, state.mode);
    const rule = state.rules.get(key) || { selector: state.selector, mode: state.mode, props: {} };
    mutator(rule.props);
    const props = validateAdvancedThemeProps(rule.props) || {};
    // 範囲外や不正な値は検証側で丸め・除外される。空になったらルール自体を消す。
    for (const propKey of Object.keys(rule.props)) {
        if (!(propKey in props)) delete rule.props[propKey];
    }
    Object.assign(rule.props, props);
    if (Object.keys(rule.props).length === 0) state.rules.delete(key);
    else state.rules.set(key, rule);
    if (JSON.stringify(before) !== serializeRules()) recordHistory(before, historyKey);
    markDirty();
    applyDraft();
}

function syncMatchLabel() {
    if (!state.selector) {
        refs.match.textContent = '';
        return;
    }
    const count = countSelectorMatches(state.selector);
    refs.match.textContent = count === 0
        ? t('advtheme.no_match')
        : t('advtheme.matches', { count });
}

function syncModeButtons() {
    for (const button of refs.modeButtons) {
        button.classList.toggle('is-active', button.dataset.advthemeMode === state.mode);
        button.setAttribute('aria-pressed', String(button.dataset.advthemeMode === state.mode));
    }
}

function syncFormFromRule() {
    const rule = currentRule();
    const props = rule?.props || {};
    for (const key of COLOR_PROPS) {
        const value = typeof props[key] === 'string' ? props[key] : '';
        refs.colorTexts[key].value = value;
        refs.colorPickers[key].value = value || '#000000';
        refs.colorPickers[key].classList.toggle('is-unset', !value);
    }
    for (const [key, input] of Object.entries(refs.numberInputs)) {
        const value = typeof props[key] === 'number' ? String(props[key]) : '';
        input.value = value;
        refs.numberRanges[key].value = value || refs.numberRanges[key].min;
    }
    refs.translateX.value = props.translate ? String(props.translate.x) : '';
    refs.translateY.value = props.translate ? String(props.translate.y) : '';
    refs.propsFieldset.disabled = !state.selector;
    refs.removeRules.disabled = ![...state.rules.values()].some((entry) => entry.selector === state.selector);
    syncMatchLabel();
    syncModeButtons();
}

function clearSelectionHighlight() {
    if (state?.selectedEl) state.selectedEl.removeAttribute(SELECTED_ATTR);
    const handle = document.getElementById(HANDLE_ID);
    if (handle) handle.hidden = true;
}

// 要素にかかっている回転の合計（個別プロパティと transform の両方を見る）。
function elementRotationDeg(element) {
    const style = getComputedStyle(element);
    let deg = 0;
    const rotate = style.rotate;
    if (rotate && rotate !== 'none') {
        const value = Number.parseFloat(rotate);
        if (Number.isFinite(value)) {
            if (rotate.includes('turn')) deg += value * 360;
            else if (rotate.includes('rad')) deg += (value * 180) / Math.PI;
            else deg += value;
        }
    }
    const transform = style.transform;
    if (transform && transform !== 'none') {
        const matrix = transform.match(/matrix\(([^)]+)\)/);
        if (matrix) {
            const [a, b] = matrix[1].split(',').map(Number);
            if (Number.isFinite(a) && Number.isFinite(b)) deg += (Math.atan2(b, a) * 180) / Math.PI;
        }
    }
    return deg;
}

// 画面上の寸法と回転。scale はレイアウト px から画面 px への倍率（拡大と要素自身の倍率を含む）。
function elementVisualMetrics(element) {
    const rect = element.getBoundingClientRect();
    const width = element.offsetWidth || 0;
    const height = element.offsetHeight || 0;
    const deg = elementRotationDeg(element);
    const rad = (deg * Math.PI) / 180;
    const denom = width * Math.abs(Math.cos(rad)) + height * Math.abs(Math.sin(rad));
    const scale = denom > 0 && rect.width > 0 ? rect.width / denom : appScale();
    return { rect, width, height, deg, rad, scale };
}

// 要素の中心を原点としたローカル座標を、回転を込めて画面上のずれへ変える。
function rotatedOffset(metrics, localX, localY) {
    const cos = Math.cos(metrics.rad);
    const sin = Math.sin(metrics.rad);
    return {
        x: (localX * cos - localY * sin) * metrics.scale,
        y: (localX * sin + localY * cos) * metrics.scale,
    };
}

function visualCenter(metrics) {
    return {
        x: (metrics.rect.left + metrics.rect.right) / 2,
        y: (metrics.rect.top + metrics.rect.bottom) / 2,
    };
}

// 回転の中心の画面上の位置。transform-origin が中心でない要素でも正しく求める。
function rotationCenterVisual(element, origin) {
    const metrics = elementVisualMetrics(element);
    const center = visualCenter(metrics);
    if (!origin || !metrics.width || !metrics.height) return center;
    const offset = rotatedOffset(metrics, origin.x - metrics.width / 2, origin.y - metrics.height / 2);
    return { x: center.x + offset.x, y: center.y + offset.y };
}

function parseTransformOrigin(element) {
    const raw = getComputedStyle(element).transformOrigin || '';
    const [x, y] = raw.split(/\s+/).map((part) => Number.parseFloat(part));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
}

function positionHandle() {
    const handle = ensureHandle();
    if (!state?.selectedEl || !state.selectedEl.isConnected) {
        handle.hidden = true;
        return;
    }
    const element = state.selectedEl;
    handle.hidden = false;
    const metrics = elementVisualMetrics(element);
    const zoom = appScale();
    const half = (handle.offsetWidth || 40) / 2;
    let anchor;
    if (metrics.width && metrics.height) {
        // 要素の右上角に追随させる。角から要素の上方向へ少し離す。
        const center = visualCenter(metrics);
        const corner = rotatedOffset(metrics, metrics.width / 2, -metrics.height / 2);
        anchor = {
            x: center.x + corner.x + Math.sin(metrics.rad) * 10,
            y: center.y + corner.y - Math.cos(metrics.rad) * 10,
        };
    } else {
        anchor = { x: metrics.rect.right - 12, y: metrics.rect.top - 34 };
    }
    const clampedX = Math.min(Math.max(anchor.x, 20), window.innerWidth - 20);
    const clampedY = Math.min(Math.max(anchor.y, 20), window.innerHeight - 20);
    handle.style.left = `${clampedX / zoom - half}px`;
    handle.style.top = `${clampedY / zoom - half}px`;
    handle.style.rotate = metrics.deg ? `${metrics.deg}deg` : '';
}

function setSelection(element, depth = 0) {
    clearSelectionHighlight();
    state.chain = buildChain(element);
    state.depth = Math.min(depth, state.chain.length - 1);
    const target = state.chain[state.depth];
    state.selectedEl = target;
    target.setAttribute(SELECTED_ATTR, '');
    state.selector = generateElementSelector(target);
    refs.selector.value = state.selector;
    refs.depth.max = String(state.chain.length - 1);
    refs.depth.value = String(state.depth);
    positionHandle();
    syncFormFromRule();
}

function setEditMode(on) {
    state.editMode = on;
    refs.editMode.textContent = `${t('advtheme.edit_mode')}: ${t(on ? 'advtheme.on' : 'advtheme.off')}`;
    refs.editMode.classList.toggle('is-active', on);
    document.body.classList.toggle('advtheme-editing', on);
    if (!on) {
        state.pendingTap = null;
        state.dragging = null;
        state.rotating = null;
        endGestureHistory();
        clearSelectionHighlight();
    }
}

function bindPanelEvents() {
    refs.editMode.addEventListener('click', () => {
        setEditMode(!state.editMode);
    });
    refs.undo.addEventListener('click', () => {
        undoLastEdit();
    });
    refs.selector.addEventListener('change', () => {
        const value = refs.selector.value.trim();
        if (!value) return;
        if (!isValidSelector(value)) {
            refs.selector.value = state.selector;
            showAppAlert(t('advtheme.invalid_selector'));
            return;
        }
        let target = null;
        try {
            target = [...document.querySelectorAll(value)].find((el) => !isInPanel(el)) || null;
        } catch (_) {
            target = null;
        }
        state.selector = value;
        if (target) {
            clearSelectionHighlight();
            state.chain = buildChain(target);
            state.depth = 0;
            state.selectedEl = target;
            target.setAttribute(SELECTED_ATTR, '');
            refs.depth.max = String(state.chain.length - 1);
            refs.depth.value = '0';
            positionHandle();
        }
        syncFormFromRule();
    });
    refs.depth.addEventListener('input', () => {
        const depth = Number(refs.depth.value) || 0;
        if (!state.chain.length || depth === state.depth) return;
        state.depth = depth;
        const target = state.chain[depth];
        clearSelectionHighlight();
        state.selectedEl = target;
        target.setAttribute(SELECTED_ATTR, '');
        state.selector = generateElementSelector(target);
        refs.selector.value = state.selector;
        positionHandle();
        syncFormFromRule();
    });
    for (const button of refs.modeButtons) {
        button.addEventListener('click', () => {
            state.mode = button.dataset.advthemeMode;
            syncFormFromRule();
        });
    }
    for (const key of COLOR_PROPS) {
        refs.colorPickers[key].addEventListener('input', () => {
            const value = refs.colorPickers[key].value.toLowerCase();
            refs.colorTexts[key].value = value;
            updateRule((props) => { props[key] = value; }, `color:${key}`);
        });
        refs.colorTexts[key].addEventListener('change', () => {
            const value = refs.colorTexts[key].value.trim().toLowerCase();
            if (!value) {
                updateRule((props) => { delete props[key]; });
                syncFormFromRule();
                return;
            }
            if (!/^#[0-9a-fA-F]{6}$/.test(value)) {
                syncFormFromRule();
                return;
            }
            refs.colorPickers[key].value = value;
            updateRule((props) => { props[key] = value; });
        });
        panel.querySelector(`[data-color-clear="${key}"]`).addEventListener('click', () => {
            updateRule((props) => { delete props[key]; });
            syncFormFromRule();
        });
    }
    for (const [key, input] of Object.entries(refs.numberInputs)) {
        const apply = (raw, historyKey = null) => {
            if (raw === '' || raw === null) {
                updateRule((props) => { delete props[key]; }, historyKey);
                return;
            }
            const number = Number(raw);
            if (!Number.isFinite(number)) return;
            updateRule((props) => { props[key] = number; }, historyKey);
            syncFormFromRule();
        };
        input.addEventListener('change', () => apply(input.value));
        refs.numberRanges[key].addEventListener('input', () => apply(refs.numberRanges[key].value, `range:${key}`));
    }
    const applyTranslate = () => {
        const xRaw = refs.translateX.value;
        const yRaw = refs.translateY.value;
        if (xRaw === '' && yRaw === '') {
            updateRule((props) => { delete props.translate; });
            return;
        }
        const x = Number(xRaw) || 0;
        const y = Number(yRaw) || 0;
        updateRule((props) => { props.translate = { x, y }; });
    };
    refs.translateX.addEventListener('change', applyTranslate);
    refs.translateY.addEventListener('change', applyTranslate);
    refs.removeRules.addEventListener('click', () => {
        if (!state.selector) return;
        const before = snapshotRules();
        for (const [key, rule] of [...state.rules.entries()]) {
            if (rule.selector === state.selector) state.rules.delete(key);
        }
        if (JSON.stringify(before) !== serializeRules()) recordHistory(before);
        markDirty();
        applyDraft();
        syncFormFromRule();
    });
    refs.title.addEventListener('input', () => {
        state.titleDirty = true;
        state.dirty = true;
    });
    refs.save.addEventListener('click', () => {
        void saveAndClose();
    });
    refs.close.addEventListener('click', () => {
        void requestClose();
    });
    refs.closeBottom.addEventListener('click', () => {
        void requestClose();
    });
    refs.collapse.addEventListener('click', () => {
        const collapsed = refs.body.hidden;
        refs.body.hidden = !collapsed;
        refs.footer.hidden = !collapsed;
        panel.classList.toggle('is-collapsed', !collapsed);
        refs.collapse.innerHTML = collapsed ? (ICONS.minimize || '') : (ICONS.plus || '');
    });
    // パネルの移動。見出しを掴む間は画面側へスクロールを渡さない。
    refs.header.addEventListener('pointerdown', (event) => {
        if (event.target.closest('button')) return;
        const scale = visualScale(panel);
        const rect = panel.getBoundingClientRect();
        const start = {
            x: event.clientX,
            y: event.clientY,
            left: rect.left / scale,
            top: rect.top / scale,
            scale,
        };
        panel.style.left = `${start.left}px`;
        panel.style.top = `${start.top}px`;
        panel.style.right = 'auto';
        panel.style.bottom = 'auto';
        const move = (moveEvent) => {
            panel.style.left = `${start.left + (moveEvent.clientX - start.x) / start.scale}px`;
            panel.style.top = `${start.top + (moveEvent.clientY - start.y) / start.scale}px`;
        };
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    });
}

function suppressNextClick() {
    const handler = (event) => {
        event.stopPropagation();
        event.preventDefault();
    };
    document.addEventListener('click', handler, { capture: true, once: true });
    setTimeout(() => document.removeEventListener('click', handler, { capture: true }), 400);
}

function bindDocumentEvents() {
    state.abort = new AbortController();
    const { signal } = state.abort;
    document.addEventListener('pointerdown', (event) => {
        if (!state.editMode || isInPanel(event.target)) return;
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;
        state.pendingTap = {
            x: event.clientX,
            y: event.clientY,
            target,
            withinSelected: Boolean(state.selectedEl && state.selectedEl.contains(target)),
            baseTranslate: currentRule()?.props.translate ? { ...currentRule().props.translate } : { x: 0, y: 0 },
            scale: state.selectedEl ? translateScale(state.selectedEl) : 1,
        };
    }, { capture: true, signal });
    document.addEventListener('pointermove', (event) => {
        const pending = state.pendingTap;
        if (!pending || !state.editMode) return;
        const dx = event.clientX - pending.x;
        const dy = event.clientY - pending.y;
        if (!state.dragging && Math.hypot(dx, dy) > TAP_THRESHOLD_PX) {
            if (pending.withinSelected && state.selectedEl) {
                beginGestureHistory();
                state.dragging = pending;
            } else {
                state.pendingTap = null;
                return;
            }
        }
        if (state.dragging) {
            event.preventDefault();
            const moveX = Math.round(dx / pending.scale);
            const moveY = Math.round(dy / pending.scale);
            updateRule((props) => {
                props.translate = {
                    x: pending.baseTranslate.x + moveX,
                    y: pending.baseTranslate.y + moveY,
                };
            });
            refs.translateX.value = String(pending.baseTranslate.x + moveX);
            refs.translateY.value = String(pending.baseTranslate.y + moveY);
            positionHandle();
        }
    }, { capture: true, signal });
    document.addEventListener('pointerup', (event) => {
        const pending = state.pendingTap;
        state.pendingTap = null;
        if (state.dragging) {
            state.dragging = null;
            endGestureHistory();
            suppressNextClick();
            return;
        }
        if (!pending || !state.editMode) return;
        const moved = Math.hypot(event.clientX - pending.x, event.clientY - pending.y);
        if (moved > TAP_THRESHOLD_PX) return;
        const target = pending.target;
        if (!target || isInPanel(target)) return;
        setSelection(target);
        suppressNextClick();
    }, { capture: true, signal });
    document.addEventListener('scroll', () => positionHandle(), { capture: true, passive: true, signal });
    window.addEventListener('resize', () => positionHandle(), { signal });
    document.addEventListener('pointercancel', () => {
        state.pendingTap = null;
        state.dragging = null;
        state.rotating = null;
        endGestureHistory();
    }, { capture: true, signal });

    // 編集モード中は、パネル外のタッチを画面側へ渡さない（スクロール・タブ移動・更新の抑止）。
    const blockBackgroundTouch = (event) => {
        if (!state.editMode || isInPanel(event.target)) return;
        event.stopPropagation();
    };
    document.addEventListener('touchstart', blockBackgroundTouch, { capture: true, signal });
    document.addEventListener('touchend', blockBackgroundTouch, { capture: true, signal });
    document.addEventListener('touchmove', (event) => {
        if (!state.editMode || isInPanel(event.target)) return;
        event.stopPropagation();
        event.preventDefault();
    }, { capture: true, passive: false, signal });

    const handle = ensureHandle();
    handle.addEventListener('pointerdown', (event) => {
        if (!state.selectedEl) return;
        event.preventDefault();
        event.stopPropagation();
        const origin = parseTransformOrigin(state.selectedEl);
        const center = rotationCenterVisual(state.selectedEl, origin);
        state.rotating = {
            origin,
            startAngle: Math.atan2(event.clientY - center.y, event.clientX - center.x),
            baseRotate: typeof currentRule()?.props.rotate === 'number' ? currentRule().props.rotate : 0,
        };
        beginGestureHistory();
    }, { signal });
    document.addEventListener('pointermove', (event) => {
        if (!state.rotating || !state.selectedEl) return;
        event.preventDefault();
        const { origin, startAngle, baseRotate } = state.rotating;
        // 中心は毎回求め直す。画面が動いても角度の基準がずれない。
        const center = rotationCenterVisual(state.selectedEl, origin);
        const angle = Math.atan2(event.clientY - center.y, event.clientX - center.x);
        const delta = ((angle - startAngle) * 180) / Math.PI;
        let rotate = Math.round(baseRotate + delta);
        while (rotate > 180) rotate -= 360;
        while (rotate < -180) rotate += 360;
        updateRule((props) => { props.rotate = rotate; });
        refs.numberInputs.rotate.value = String(rotate);
        refs.numberRanges.rotate.value = String(rotate);
        positionHandle();
    }, { capture: true, signal });
    document.addEventListener('pointerup', () => {
        if (state.rotating) {
            state.rotating = null;
            endGestureHistory();
            suppressNextClick();
        }
    }, { capture: true, signal });
}

async function saveAndClose() {
    const title = refs.title.value.trim();
    if (!title) {
        showAppAlert(t('advtheme.title_required'));
        refs.title.focus();
        return;
    }
    refs.save.disabled = true;
    try {
        const entry = await saveAdvancedTheme({
            id: state.themeId,
            title,
            rules: draftRulesArray(),
        });
        await setActiveAdvancedTheme(entry.id);
        state.dirty = false;
        closePanel();
        showToast(t('advtheme.saved'));
    } catch (_) {
        showAppAlert(t('settings.advanced_theme.save_failed'));
    } finally {
        refs.save.disabled = false;
    }
}

async function requestClose() {
    if (state.dirty) {
        const discard = await showAppConfirm(t('advtheme.discard_confirm'));
        if (!discard) return;
    }
    closePanel();
}

function closePanel() {
    if (state?.abort) state.abort.abort();
    clearSelectionHighlight();
    document.body.classList.remove('advtheme-editing');
    applyAdvancedThemeDraftRules(null);
    if (panel) panel.hidden = true;
    state = freshState();
}

export async function openAdvancedThemeEditor({ themeId = null } = {}) {
    ensurePanel();
    if (state) {
        if (state.abort) state.abort.abort();
        clearSelectionHighlight();
        applyAdvancedThemeDraftRules(null);
    }
    state = freshState();
    state.mode = document.body.classList.contains('dark') ? 'dark' : 'light';
    if (themeId) {
        try {
            const theme = await loadAdvancedThemeBody(themeId);
            if (theme) {
                state.themeId = themeId;
                for (const rule of theme.rules) {
                    state.rules.set(ruleKey(rule.selector, rule.mode), {
                        selector: rule.selector,
                        mode: rule.mode,
                        props: JSON.parse(JSON.stringify(rule.props)),
                    });
                }
                refs.title.value = theme.title || '';
            }
        } catch (_) {
            showAppAlert(t('settings.advanced_theme.load_failed'));
        }
    } else {
        refs.title.value = '';
    }
    state.baseline = serializeRules();
    state.titleDirty = false;
    refs.selector.value = '';
    refs.depth.max = '0';
    refs.depth.value = '0';
    refs.editMode.textContent = `${t('advtheme.edit_mode')}: ${t('advtheme.off')}`;
    refs.editMode.classList.remove('is-active');
    document.body.classList.remove('advtheme-editing');
    refs.body.hidden = false;
    refs.footer.hidden = false;
    panel.classList.remove('is-collapsed');
    panel.style.left = '';
    panel.style.top = '';
    panel.style.right = '';
    panel.style.bottom = '';
    panel.hidden = false;
    state.dirty = false;
    bindDocumentEvents();
    applyDraft();
    syncFormFromRule();
    syncUndoButton();
}
