import { loadStylesheet } from './stylesheets.js';
import { getCurrentUser } from '../state.js';
import { t } from './i18n.js';
import { showAppAlert, showAppConfirm, showToast } from '../utils/helpers.js';

export const ADVANCED_THEME_FORMAT = 'nyaitter-advanced-theme';
export const ADVANCED_THEME_VERSION = 1;

const INDEX_FILE_NAME = 'nyaitter-advanced-themes.json';
const THEME_FILE_PREFIX = 'nyaitter-advanced-theme-';
const APPLIED_STYLE_ID = 'nyaitter-advanced-theme';
const DRAFT_STYLE_ID = 'nyaitter-advanced-theme-draft';
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const MAX_ADVANCED_THEME_RULES = 1000;

export const ADVANCED_THEME_PROP_DEFS = Object.freeze({
    color: { kind: 'color' },
    'background-color': { kind: 'color' },
    'border-color': { kind: 'color' },
    'font-size': { kind: 'number', min: 6, max: 96 },
    scale: { kind: 'number', min: 0.2, max: 3 },
    translate: { kind: 'translate', min: -1000, max: 1000 },
    rotate: { kind: 'number', min: -360, max: 360 },
    opacity: { kind: 'number', min: 0, max: 1 },
});

const ADVANCED_THEME_MODES = ['both', 'light', 'dark'];

function client() {
    return globalThis.NyaitterClientInstance;
}

function newThemeId() {
    const values = new Uint8Array(8);
    crypto.getRandomValues(values);
    return [...values].map((value) => value.toString(16).padStart(2, '0')).join('');
}

function themeFileName(id) {
    return `${THEME_FILE_PREFIX}${id}.nyth`;
}

function clampNumber(value, min, max) {
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    return Math.min(max, Math.max(min, number));
}

export function validateAdvancedThemeProps(props) {
    if (!props || typeof props !== 'object' || Array.isArray(props)) return null;
    const normalized = {};
    for (const [key, raw] of Object.entries(props)) {
        const def = ADVANCED_THEME_PROP_DEFS[key];
        if (!def) return null;
        if (def.kind === 'color') {
            if (typeof raw !== 'string' || !HEX_COLOR_PATTERN.test(raw)) return null;
            normalized[key] = raw.toLowerCase();
        } else if (def.kind === 'translate') {
            if (!raw || typeof raw !== 'object') return null;
            const x = clampNumber(raw.x, def.min, def.max);
            const y = clampNumber(raw.y, def.min, def.max);
            if (x === null || y === null) return null;
            normalized[key] = { x, y };
        } else {
            const number = clampNumber(raw, def.min, def.max);
            if (number === null) return null;
            normalized[key] = number;
        }
    }
    return normalized;
}

export function isValidSelector(selector) {
    if (typeof selector !== 'string') return false;
    const trimmed = selector.trim();
    if (!trimmed || trimmed.length > 500) return false;
    try {
        document.querySelector(trimmed);
        return true;
    } catch (_) {
        return false;
    }
}

export function validateAdvancedThemeData(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error(t('settings.advanced_theme.invalid_file'));
    }
    if (data.format !== ADVANCED_THEME_FORMAT) {
        throw new Error(t('settings.advanced_theme.invalid_file'));
    }
    if (data.version !== ADVANCED_THEME_VERSION) {
        throw new Error(t('settings.advanced_theme.unsupported_version'));
    }
    if (!Array.isArray(data.rules) || data.rules.length > MAX_ADVANCED_THEME_RULES) {
        throw new Error(t('settings.advanced_theme.invalid_file'));
    }
    const rules = [];
    for (const entry of data.rules) {
        if (!entry || typeof entry !== 'object') throw new Error(t('settings.advanced_theme.invalid_file'));
        if (!isValidSelector(entry.selector)) throw new Error(t('settings.advanced_theme.invalid_file'));
        const props = validateAdvancedThemeProps(entry.props);
        if (!props || Object.keys(props).length === 0) throw new Error(t('settings.advanced_theme.invalid_file'));
        rules.push({
            selector: entry.selector.trim(),
            mode: ADVANCED_THEME_MODES.includes(entry.mode) ? entry.mode : 'both',
            props,
        });
    }
    return {
        title: typeof data.title === 'string' && data.title.trim() ? data.title.trim().slice(0, 100) : '',
        rules,
    };
}

export function toNythData(theme) {
    return {
        format: ADVANCED_THEME_FORMAT,
        version: ADVANCED_THEME_VERSION,
        title: theme.title || '',
        exported_at: new Date().toISOString(),
        rules: (theme.rules || []).map((rule) => ({
            selector: rule.selector,
            mode: rule.mode || 'both',
            props: rule.props,
        })),
    };
}

function propToCssValue(key, value) {
    if (key === 'font-size') return `${value}px`;
    if (key === 'translate') return `${value.x}px ${value.y}px`;
    if (key === 'rotate') return `${value}deg`;
    return String(value);
}

export function buildAdvancedThemeCss(rules) {
    const lines = [];
    for (const rule of (rules || []).slice(0, MAX_ADVANCED_THEME_RULES)) {
        const props = validateAdvancedThemeProps(rule.props);
        if (!props || Object.keys(props).length === 0) continue;
        if (!isValidSelector(rule.selector)) continue;
        const prefix = rule.mode === 'dark' ? 'body.dark ' : rule.mode === 'light' ? 'body.light ' : '';
        const declarations = Object.entries(props)
            .map(([key, value]) => `${key}: ${propToCssValue(key, value)} !important;`)
            .join(' ');
        lines.push(`${prefix}${rule.selector.trim()} { ${declarations} }`);
    }
    return lines.join('\n');
}

function setStyleText(id, css) {
    let element = document.getElementById(id);
    if (!css) {
        element?.remove();
        return;
    }
    if (!element) {
        element = document.createElement('style');
        element.id = id;
        document.head.appendChild(element);
    }
    element.textContent = css;
    // NyaitterUI のシートより後勝ちにするため、常に head の最後へ置き直す。
    document.head.appendChild(element);
}

export function applyAdvancedThemeRules(rules) {
    setStyleText(APPLIED_STYLE_ID, rules && rules.length ? buildAdvancedThemeCss(rules) : '');
}

export function applyAdvancedThemeDraftRules(rules) {
    setStyleText(DRAFT_STYLE_ID, rules && rules.length ? buildAdvancedThemeCss(rules) : '');
}

export function countSelectorMatches(selector) {
    try {
        return document.querySelectorAll(selector).length;
    } catch (_) {
        return 0;
    }
}

// ---------------------------------------------------------------------------
// UserStorage 上の保存
// ---------------------------------------------------------------------------

let sessionUserId = null;
let indexState = null;
let indexKey = null;
let activeThemeState = null;
let sessionLoadPromise = null;
const themeBodyCache = new Map();
const MAX_THEME_BODY_CACHE = 50;

function setThemeBodyCache(id, theme) {
    themeBodyCache.set(id, theme);
    while (themeBodyCache.size > MAX_THEME_BODY_CACHE) {
        themeBodyCache.delete(themeBodyCache.keys().next().value);
    }
}

async function readStorageText(key) {
    const response = await client().requestResponse('/uploads/download', {
        method: 'GET',
        query: { file_id: key },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
}

async function createStorageFile(fileName, text) {
    const blob = new Blob([text], { type: 'application/json' });
    const result = await client().uploads.upload({
        file: blob,
        fileName,
        contentType: 'application/json',
    });
    const key = result?.key || result?.id || result?.data?.key || result?.data?.id;
    if (!key) throw new Error(t('settings.advanced_theme.save_failed'));
    return key;
}

async function replaceStorageFile(key, fileName, text) {
    // application/json だとサーバー側で生アップロードとして受け付けられないため、この型で送る。
    const partContentType = 'text/plain';
    await client().uploads.prepare({
        fileName,
        contentType: partContentType,
        replaceId: key,
    });
    const blob = new Blob([text], { type: partContentType });
    const response = await client().uploads.uploadPartResponse(key, blob, {
        contentType: partContentType,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

async function writeStorageFile(fileName, text, existingKey) {
    if (existingKey) {
        await replaceStorageFile(existingKey, fileName, text);
        return existingKey;
    }
    return createStorageFile(fileName, text);
}

function emptyIndex() {
    return { activeId: null, themes: [] };
}

async function persistIndex() {
    if (!indexState) return;
    const body = JSON.stringify({
        format: 'nyaitter-advanced-theme-index',
        version: 1,
        active_id: indexState.activeId,
        themes: indexState.themes,
    }, null, 2);
    indexKey = await writeStorageFile(INDEX_FILE_NAME, body, indexKey);
}

async function findThemeIndex(owner) {
    const read = async query => {
        const result = await client().request('GET', '/uploads/storage', { query });
        if (getCurrentUser()?.id !== owner) throw new Error(t('settings.advanced_theme.load_failed'));
        return result?.data || result;
    };
    let page = await read({ lookup_name: INDEX_FILE_NAME });
    if (page && Object.hasOwn(page, 'file')) return page.file;
    // ファイル名検索に未対応の配信元では、返された先頭ページから続ける。
    let offset = 0;
    while (Array.isArray(page?.files) && Number.isSafeInteger(page.total_files) && page.total_files >= 0) {
        const match = page.files.find(file => file?.name === INDEX_FILE_NAME);
        if (match) return match;
        offset += page.files.length;
        if (offset >= page.total_files) return null;
        if (!page.files.length) break;
        page = await read({ limit: 1000, offset });
    }
    throw new Error(t('settings.advanced_theme.load_failed'));
}

async function loadIndexFromStorage() {
    const owner = getCurrentUser()?.id;
    const file = await findThemeIndex(owner);
    if (getCurrentUser()?.id !== owner) throw new Error(t('settings.advanced_theme.load_failed'));
    let next = emptyIndex();
    if (file !== null) {
        if (!file?.id || file.name !== INDEX_FILE_NAME) throw new Error(t('settings.advanced_theme.load_failed'));
        const parsed = JSON.parse(await readStorageText(file.id));
        if (!Array.isArray(parsed?.themes) || getCurrentUser()?.id !== owner) {
            throw new Error(t('settings.advanced_theme.load_failed'));
        }
        next = {
            activeId: typeof parsed.active_id === 'string' ? parsed.active_id : null,
            themes: parsed.themes.filter((entry) => entry && typeof entry.id === 'string'
                && typeof entry.key === 'string' && typeof entry.title === 'string'),
        };
    }
    indexState = next;
    indexKey = file?.id ?? null;
    return indexState;
}

export async function loadAdvancedThemeIndex({ force = false } = {}) {
    if (!getCurrentUser()) return emptyIndex();
    if (indexState && !force) return indexState;
    if (sessionLoadPromise) {
        await sessionLoadPromise;
        if (indexState && !force) return indexState;
    }
    await loadIndexFromStorage();
    return indexState;
}

export function getActiveAdvancedTheme() {
    return activeThemeState;
}

export async function loadAdvancedThemeBody(id) {
    if (themeBodyCache.has(id)) return themeBodyCache.get(id);
    const index = await loadAdvancedThemeIndex();
    const entry = index.themes.find((theme) => theme.id === id);
    if (!entry) return null;
    const parsed = JSON.parse(await readStorageText(entry.key));
    const validated = validateAdvancedThemeData(parsed);
    const theme = { id, title: validated.title || entry.title, rules: validated.rules };
    setThemeBodyCache(id, theme);
    return theme;
}

function notifyAdvancedThemesChanged() {
    window.dispatchEvent(new CustomEvent('nyaitter:advanced-themes-changed'));
}

export async function saveAdvancedTheme({ id = null, title, rules }) {
    const index = await loadAdvancedThemeIndex();
    const now = new Date().toISOString();
    const themeTitle = String(title || '').trim().slice(0, 100);
    const body = toNythData({ title: themeTitle, rules });
    if (id) {
        const entry = index.themes.find((theme) => theme.id === id);
        if (!entry) throw new Error(t('settings.advanced_theme.invalid_file'));
        await replaceStorageFile(entry.key, themeFileName(id), JSON.stringify(body, null, 2));
        entry.title = themeTitle;
        entry.updated_at = now;
        setThemeBodyCache(id, { id, title: themeTitle, rules: body.rules });
        await persistIndex();
        if (index.activeId === id) {
            activeThemeState = { id, title: themeTitle, rules: body.rules };
            applyAdvancedThemeRules(body.rules);
        }
        notifyAdvancedThemesChanged();
        return entry;
    }
    const themeId = newThemeId();
    const key = await createStorageFile(themeFileName(themeId), JSON.stringify(body, null, 2));
    const entry = { id: themeId, title: themeTitle, created_at: now, updated_at: now, key };
    index.themes.push(entry);
    setThemeBodyCache(themeId, { id: themeId, title: themeTitle, rules: body.rules });
    await persistIndex();
    notifyAdvancedThemesChanged();
    return entry;
}

export async function importAdvancedThemeData(data) {
    const validated = validateAdvancedThemeData(data);
    return saveAdvancedTheme({ title: validated.title, rules: validated.rules });
}

export async function deleteAdvancedTheme(id) {
    const index = await loadAdvancedThemeIndex();
    const entry = index.themes.find((theme) => theme.id === id);
    if (!entry) return;
    await client().uploads.delete({ fileIds: [entry.key] });
    index.themes = index.themes.filter((theme) => theme.id !== id);
    themeBodyCache.delete(id);
    if (index.activeId === id) {
        index.activeId = null;
        activeThemeState = null;
        applyAdvancedThemeRules(null);
    }
    await persistIndex();
    notifyAdvancedThemesChanged();
}

export async function setActiveAdvancedTheme(id) {
    const index = await loadAdvancedThemeIndex();
    if (!id) {
        index.activeId = null;
        activeThemeState = null;
        applyAdvancedThemeRules(null);
        await persistIndex();
        notifyAdvancedThemesChanged();
        return;
    }
    const theme = await loadAdvancedThemeBody(id);
    if (!theme) throw new Error(t('settings.advanced_theme.invalid_file'));
    index.activeId = id;
    activeThemeState = theme;
    applyAdvancedThemeRules(theme.rules);
    await persistIndex();
    notifyAdvancedThemesChanged();
}

export function clearAdvancedThemeState() {
    sessionUserId = null;
    indexState = null;
    indexKey = null;
    activeThemeState = null;
    sessionLoadPromise = null;
    themeBodyCache.clear();
    applyAdvancedThemeRules(null);
    applyAdvancedThemeDraftRules(null);
}

// ログイン状態に合わせて、索引と適用中テーマを読み込む。
export function syncAdvancedThemeSession() {
    const user = getCurrentUser();
    if (!user) {
        if (sessionUserId !== null) clearAdvancedThemeState();
        return Promise.resolve();
    }
    if (sessionUserId === user.id && (indexState || sessionLoadPromise)) {
        return sessionLoadPromise || Promise.resolve();
    }
    clearAdvancedThemeState();
    sessionUserId = user.id;
    sessionLoadPromise = (async () => {
        try {
            const index = await loadIndexFromStorage();
            if (sessionUserId !== user.id) return;
            if (index.activeId) {
                const theme = await loadAdvancedThemeBody(index.activeId).catch(() => null);
                if (sessionUserId !== user.id) return;
                if (theme) {
                    activeThemeState = theme;
                    applyAdvancedThemeRules(theme.rules);
                }
            }
        } catch (_) {
            // テーマの読み込みに失敗しても、通常の利用は止めない。
        } finally {
            if (sessionUserId === user.id) sessionLoadPromise = null;
        }
    })();
    return sessionLoadPromise;
}

// ---------------------------------------------------------------------------
// 設定画面の高度なテーマ欄
// ---------------------------------------------------------------------------

function formatThemeDate(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString();
}

function downloadNyth(entry, theme) {
    const blob = new Blob([JSON.stringify(toNythData(theme), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${(entry.title || 'theme').replace(/[\\/:*?"<>|]/g, '_')}.nyth`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openEditor(options) {
    const section = document.getElementById('settings-advanced-themes');
    const heading = section?.closest('.settings-detail')?.querySelector('.settings-detail-heading');
    if (heading && section.getBoundingClientRect().top < heading.getBoundingClientRect().bottom) {
        section.scrollIntoView({ block: 'nearest' });
    }
    Promise.all([import('./advancedThemeEditor.js'), loadStylesheet('advancedTheme')])
        .then(([{ openAdvancedThemeEditor }]) => openAdvancedThemeEditor(options))
        .catch(() => {
            showAppAlert(t('advtheme.open_failed'));
        });
}

let settingsChangedListenerBound = false;
let activeSettingsRender = null;

export function initAdvancedThemeSettings(root) {
    const container = root.querySelector('#settings-advanced-themes');
    if (!container || container.dataset.bound === 'true') return;
    container.dataset.bound = 'true';
    const listElement = container.querySelector('#settings-advanced-theme-list');
    const resetButton = container.querySelector('#settings-advanced-theme-reset');
    const openEditorButton = container.querySelector('#settings-advanced-theme-open-editor');
    const importButton = container.querySelector('#settings-advanced-theme-import');
    const importInput = container.querySelector('#settings-advanced-theme-import-input');
    if (!listElement) return;

    const render = async () => {
        listElement.replaceChildren();
        if (!getCurrentUser()) return;
        let index;
        try {
            index = await loadAdvancedThemeIndex();
        } catch (_) {
            const error = document.createElement('p');
            error.className = 'settings-help-text nui-help-text';
            error.textContent = t('settings.advanced_theme.load_failed');
            listElement.appendChild(error);
            return;
        }
        if (resetButton) resetButton.disabled = !index.activeId;
        if (index.themes.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'settings-help-text nui-help-text';
            empty.textContent = t('settings.advanced_theme.empty');
            listElement.appendChild(empty);
            return;
        }
        const activeTheme = getActiveAdvancedTheme();
        for (const entry of index.themes) {
            const item = document.createElement('article');
            item.className = 'settings-session-item nui-list-item';
            const details = document.createElement('div');
            details.className = 'settings-session-details nui-list-copy';
            const title = document.createElement('div');
            title.className = 'settings-session-title nui-list-title';
            title.textContent = entry.title || t('settings.advanced_theme.untitled');
            if (index.activeId === entry.id) {
                const badge = document.createElement('span');
                badge.className = 'settings-session-current nui-badge';
                badge.textContent = t('settings.advanced_theme.applied');
                title.appendChild(badge);
            }
            const meta = document.createElement('p');
            meta.className = 'settings-session-dates nui-list-meta';
            meta.textContent = formatThemeDate(entry.updated_at);
            details.append(title, meta);
            if (index.activeId === entry.id && activeTheme) {
                const unmatched = activeTheme.rules.filter((rule) => countSelectorMatches(rule.selector) === 0).length;
                if (unmatched > 0) {
                    const label = document.createElement('p');
                    label.className = 'settings-session-dates nui-list-meta';
                    label.textContent = t('settings.advanced_theme.unmatched', { count: unmatched });
                    details.appendChild(label);
                }
            }
            const actions = document.createElement('div');
            actions.className = 'settings-session-actions nui-actions';
            const makeButton = (label, handler, primary = false) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = primary
                    ? 'settings-primary-button nui-button'
                    : 'settings-bot-secondary-button nui-button-secondary';
                button.textContent = label;
                button.addEventListener('click', handler);
                return button;
            };
            if (index.activeId !== entry.id) {
                actions.appendChild(makeButton(t('settings.advanced_theme.apply'), async (event) => {
                    event.currentTarget.disabled = true;
                    try {
                        await setActiveAdvancedTheme(entry.id);
                    } catch (_) {
                        showAppAlert(t('settings.advanced_theme.load_failed'));
                    }
                    void render();
                }, true));
            }
            actions.appendChild(makeButton(t('settings.advanced_theme.edit'), () => {
                openEditor({ themeId: entry.id });
            }));
            actions.appendChild(makeButton(t('settings.advanced_theme.export'), async () => {
                try {
                    const theme = await loadAdvancedThemeBody(entry.id);
                    if (theme) downloadNyth(entry, theme);
                } catch (_) {
                    showAppAlert(t('settings.advanced_theme.load_failed'));
                }
            }));
            actions.appendChild(makeButton(t('post.delete'), async (event) => {
                const button = event.currentTarget;
                if (!(await showAppConfirm(t('settings.advanced_theme.delete_confirm', { title: entry.title || '' })))) return;
                button.disabled = true;
                try {
                    await deleteAdvancedTheme(entry.id);
                } catch (_) {
                    showAppAlert(t('settings.advanced_theme.save_failed'));
                }
                void render();
            }));
            item.append(details, actions);
            listElement.appendChild(item);
        }
    };

    resetButton?.addEventListener('click', async () => {
        try {
            await setActiveAdvancedTheme(null);
        } catch (_) {
            showAppAlert(t('settings.advanced_theme.save_failed'));
        }
        void render();
    });
    openEditorButton?.addEventListener('click', () => {
        openEditor();
    });
    importButton?.addEventListener('click', () => importInput?.click());
    importInput?.addEventListener('change', async () => {
        const file = importInput.files?.[0];
        importInput.value = '';
        if (!file) return;
        try {
            const data = JSON.parse(await file.text());
            await importAdvancedThemeData(data);
            showToast(t('settings.advanced_theme.imported'));
        } catch (error) {
            showAppAlert(error?.message || t('settings.advanced_theme.invalid_file'));
        }
        void render();
    });
    activeSettingsRender = render;
    if (!settingsChangedListenerBound) {
        settingsChangedListenerBound = true;
        window.addEventListener('nyaitter:advanced-themes-changed', () => {
            void activeSettingsRender?.();
        });
    }
    void render();
}
