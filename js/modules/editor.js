import { t } from './i18n.js';
import { getCurrentUser } from '../state.js';
import { customEmojiPromise, renderNyarkDown } from './nyarkdown.js';
import { detectCodeLanguage, isLikelyCode } from './codeLanguage.js';
import { getCachedUser, getCachedUserByHandleId } from './cache.js';
import { applyServerInputLimits, scheduleNextFrame } from '../utils/helpers.js';
import { ICONS } from '../icons.js';

let nyaitterImeReadyPromise = null;
let nyaitterIme = null;
const NYAITTER_IME_STORAGE_KEY = 'nyaitter-ime-enabled';
const NYAITTER_IME_SCRIPT_URL = new URL(
    'nap_modules/nyaitter/nyaitterime/dist/nyaitter-ime.min.js',
    new URL('../../', import.meta.url).href,
).href;
const NYAITTER_IME_DICTIONARY_URL = new URL(
    'nap_modules/nyaitter/nyaitterime/data/nyaitter-ime-core.bin.gz',
    new URL('../../', import.meta.url).href,
).href;

function readNyaitterImePreference() {
    try { return localStorage.getItem(NYAITTER_IME_STORAGE_KEY) === 'true'; }
    catch (_) { return false; }
}

function saveNyaitterImePreference(enabled) {
    try { localStorage.setItem(NYAITTER_IME_STORAGE_KEY, String(enabled)); }
    catch (_) { /* Editing also works when storage is unavailable. */ }
}

function getNyaitterImeScriptUrls() {
    return [NYAITTER_IME_SCRIPT_URL];
}

function loadNyaitterImeScript(urls) {
    return new Promise((resolve, reject) => {
        const attempt = (index) => {
            if (index >= urls.length) {
                reject(new Error(t('editor.ime_load_failed')));
                return;
            }
            const script = document.createElement('script');
            script.src = urls[index];
            script.onload = () => {
                const ime = globalThis.NyaitterIME;
                if (!ime?.ready) {
                    attempt(index + 1);
                    return;
                }
                ime.ready.then(() => resolve(ime), reject);
            };
            script.onerror = () => attempt(index + 1);
            document.head.append(script);
        };
        attempt(0);
    });
}

const NYAITTER_IME_REF = 'nyaitter/nyaitterime';
let nyaitterImePackagePromise = null;

function ensureNyaitterImePackage() {
    if (nyaitterImePackagePromise) return nyaitterImePackagePromise;
    nyaitterImePackagePromise = (async () => {
        const root = new URL('../../', import.meta.url).href;
        const manifest = await fetch(new URL('version-manifest.json', root).href)
            .then((res) => (res.ok ? res.json() : null))
            .catch(() => null);
        const versionId = manifest?.externals?.[NYAITTER_IME_REF];
        if (!versionId) return;
        const mod = await import(new URL('nap_modules/nyaitter/nap/client/nap-page.js', root).href);
        const page = mod.createNapPage({ source: NYAITTER_IME_REF });
        const stored = await page.storedVersions().catch(() => []);
        if (!stored.includes(versionId)) {
            const result = await page.fetchVersion(versionId);
            await page.store(result);
        }
        await page.activate(versionId);
    })().catch((error) => {
        nyaitterImePackagePromise = null;
        throw error;
    });
    return nyaitterImePackagePromise;
}

function ensureNyaitterImeReady() {
    if (nyaitterIme) return Promise.resolve(nyaitterIme);
    if (nyaitterImeReadyPromise) return nyaitterImeReadyPromise;
    nyaitterImeReadyPromise = (async () => {
        await ensureNyaitterImePackage();
        globalThis.NYAITTER_IME_DICTIONARY_URL = NYAITTER_IME_DICTIONARY_URL;
        const ime = await loadNyaitterImeScript(getNyaitterImeScriptUrls());
        nyaitterIme = ime;
        return ime;
    })().catch((error) => {
        nyaitterImeReadyPromise = null;
        throw error;
    });
    return nyaitterImeReadyPromise;
}

export function normalizeMarkdownEditorValue(value) {
    return String(value ?? '').replace(/\r\n?/g, '\n');
}

function isContentEditableEditor(editor) {
    return editor instanceof HTMLElement && editor.isContentEditable;
}

const DIRECT_EDITOR_BLOCK_TAGS = new Set([
    'P',
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'BLOCKQUOTE',
    'PRE',
    'UL',
    'OL',
    'DIV',
]);

function shouldJoinDirectEditorChildrenWithNewline(node, children) {
    if (node instanceof Element && (node.tagName === 'UL' || node.tagName === 'OL')) {
        return true;
    }
    return (
        (node instanceof DocumentFragment || node instanceof HTMLElement) &&
        children.some(
            (child) =>
                child instanceof Element &&
                DIRECT_EDITOR_BLOCK_TAGS.has(child.tagName),
        )
    );
}

function isRenderedEmptyLinePlaceholder(node) {
    if (!(node instanceof Element)) {
        return false;
    }
    const isEmptyLineElement =
        node.classList.contains('markdown-empty-line') ||
        DIRECT_EDITOR_BLOCK_TAGS.has(node.tagName);
    if (!isEmptyLineElement) return false;
    return Array.from(node.childNodes).every((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
            return !(child.nodeValue || '').length;
        }
        return child instanceof HTMLBRElement;
    });
}

function serializeRubyBase(node) {
    return Array.from(node.childNodes)
        .filter(
            (child) =>
                !(child instanceof Element) ||
                !['RT', 'RP'].includes(child.tagName),
        )
        .map(serializeDirectEditorNode)
        .join('');
}

function getRenderedUnicodeEmojiSource(node) {
    if (!(node instanceof HTMLImageElement)) return null;
    if (!node.classList.contains('emoji')) return null;
    const source = node.getAttribute('alt');
    return source || null;
}

function getRenderedMentionSource(node) {
    if (!(node instanceof Element) || node.tagName !== 'A') return null;
    const match = /^#profile\/(\d+)$/.exec(node.getAttribute('href') || '');
    if (!match) return null;
    return node.classList.contains('hashtag-mention') ? `#${match[1]}` : `@${match[1]}`;
}

function serializeDirectEditorNode(node) {
    if (!node) return '';
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
    if (!(node instanceof Element || node instanceof DocumentFragment)) return '';
    if (node instanceof Element) {
        const unicodeEmoji = getRenderedUnicodeEmojiSource(node);
        if (unicodeEmoji !== null) return unicodeEmoji;
        const mentionSource = getRenderedMentionSource(node);
        if (mentionSource !== null) return mentionSource;
        if (node.classList.contains('markdown-editor-emoji')) {
            const id = node.dataset.emojiId || node.querySelector('img.nyaitter-emoji')?.dataset.emojiId || '';
            return `_${id}_`;
        }
        if (node.matches('ruby.markdown-ruby, ruby.nyarkdown-ruby, ruby.nyaitter-ime-ruby')) {
            return serializeRubyBase(node);
        }
        if (node.tagName === 'BR') {
            const parent = node.parentElement;
            // Browsers keep a trailing <br> as a caret placeholder after typing
            // into an empty contenteditable block. It is not a source newline.
            if (
                parent &&
                DIRECT_EDITOR_BLOCK_TAGS.has(parent.tagName) &&
                node === parent.lastChild &&
                parent.childNodes.length > 1
            ) {
                return '';
            }
            return '\n';
        }
        if (isRenderedEmptyLinePlaceholder(node)) return '';
        if (node.tagName === 'LI') {
            return Array.from(node.childNodes).map(serializeDirectEditorNode).join('');
        }
    }
    const children = Array.from(node.childNodes);
    const serialized = children.map(serializeDirectEditorNode);
    if (shouldJoinDirectEditorChildrenWithNewline(node, children)) {
        return serialized.join('\n');
    }
    return serialized.join('');
}

function serializeDirectEditorRange(editor, range) {
    const fragment = range.cloneContents();
    return normalizeMarkdownEditorValue(serializeDirectEditorNode(fragment));
}

function getDirectEditorSourceOffset(editor, container, offset) {
    const { segments } = getMarkdownEditorSourceSegments(editor);
    const element = container instanceof Element ? container : container?.parentElement;
    const emptyLine = element?.closest('.markdown-empty-line');
    if (emptyLine && editor.contains(emptyLine) && isRenderedEmptyLinePlaceholder(emptyLine)) {
        const precedingNewline = segments.find(segment => segment.boundaryAfter?.container === emptyLine);
        if (precedingNewline) return precedingNewline.end;
        return 0;
    }
    const directSegment = segments.find((segment) => segment.node === container);
    if (directSegment) {
        return directSegment.start + Math.max(
            0,
            Math.min(Number(offset) || 0, directSegment.length || 0),
        );
    }
    for (const segment of segments) {
        if (segment.boundaryAfter?.container === container && segment.boundaryAfter.offset === offset) {
            return segment.end;
        }
        if (segment.boundaryBefore?.container === container && segment.boundaryBefore.offset === offset) {
            return segment.start;
        }
    }
    return null;
}

export function getMarkdownEditorValue(editor) {
    if (editor instanceof HTMLTextAreaElement) {
        return normalizeMarkdownEditorValue(editor.value);
    }
    if (editor instanceof HTMLElement) {
        if (editor.dataset.directContentEditor === 'true' && editor._markdownPreviewEnabled) {
            return normalizeMarkdownEditorValue(editor._markdownEditorSource || '');
        }
        const value = normalizeMarkdownEditorValue(serializeDirectEditorNode(editor));
        // Chromium keeps a <br> or <div><br></div> in an emptied contenteditable.
        // Treat those browser-only placeholders as an actually empty editor.
        return /^\n*$/.test(value) ? '' : value;
    }
    return '';
}

function getContentEditableSelection(editor) {
    const selection = window.getSelection?.();
    if (!selection || selection.rangeCount === 0 || !editor.contains(selection.anchorNode)) {
        const length = getMarkdownEditorValue(editor).length;
        return { start: length, end: length, direction: 'none' };
    }
    const range = selection.getRangeAt(0);
    const directStart = getDirectEditorSourceOffset(
        editor,
        range.startContainer,
        range.startOffset,
    );
    const directEnd = getDirectEditorSourceOffset(
        editor,
        range.endContainer,
        range.endOffset,
    );
    if (directStart !== null && directEnd !== null) {
        return {
            start: directStart,
            end: directEnd,
            direction: 'none',
        };
    }
    const startRange = document.createRange();
    startRange.selectNodeContents(editor);
    startRange.setEnd(range.startContainer, range.startOffset);
    const endRange = document.createRange();
    endRange.selectNodeContents(editor);
    endRange.setEnd(range.endContainer, range.endOffset);
    return {
        start: serializeDirectEditorRange(editor, startRange).length,
        end: serializeDirectEditorRange(editor, endRange).length,
        direction: 'none',
    };
}

function setContentEditableSelection(editor, start, end = start) {
    const startBoundary = getMarkdownEditorBoundary(editor, start);
    const endBoundary = getMarkdownEditorBoundary(editor, end);
    if (!startBoundary?.container || !endBoundary?.container) return;
    const range = document.createRange();
    range.setStart(startBoundary.container, startBoundary.offset);
    range.setEnd(endBoundary.container, endBoundary.offset);
    const selection = window.getSelection?.();
    selection?.removeAllRanges();
    selection?.addRange(range);
}

function getAdjacentMentionSegment(editor, inputType, selection) {
    if (!selection || selection.start !== selection.end) return null;
    if (inputType !== 'deleteContentBackward' && inputType !== 'deleteContentForward') return null;
    const { segments } = getMarkdownEditorSourceSegments(editor);
    return segments.find((segment) => getRenderedMentionSource(segment.node) !== null
        && (inputType === 'deleteContentBackward'
            ? segment.end === selection.start
            : segment.start === selection.start)) || null;
}

function getDirectEditorDeleteCaret(editor, inputType, selection) {
    if (!selection) return null;
    if (selection.start !== selection.end) return selection.start;
    if (inputType !== 'deleteContentBackward') return selection.start;

    const { segments } = getMarkdownEditorSourceSegments(editor);
    const previousSegment = segments.find(
        (segment) =>
            segment.end === selection.start &&
            segment.node instanceof Element &&
            segment.node.classList.contains('markdown-editor-emoji'),
    );
    if (previousSegment) return previousSegment.start;
    return Math.max(0, selection.start - 1);
}

const EDITOR_MENTION_TOKEN_REGEX = /@(\d+|[A-Za-z0-9._~!$()*,-]{1,32})/g;

function scheduleEditorMentionResolution(editor, value) {
    if (editor._mentionResolveInFlight) return;
    const attempted = editor._mentionResolveAttempted || (editor._mentionResolveAttempted = new Set());
    let hasUnresolved = false;
    for (const match of value.matchAll(EDITOR_MENTION_TOKEN_REGEX)) {
        const token = match[1];
        const resolved = /^\d+$/.test(token) ? getCachedUser(Number(token)) : getCachedUserByHandleId(token);
        if (!resolved && !attempted.has(token)) {
            attempted.add(token);
            hasUnresolved = true;
        }
    }
    if (!hasUnresolved) return;
    editor._mentionResolveInFlight = true;
    import('./posts.js')
        .then(({ ensureMentionedUsersCached }) => ensureMentionedUsersCached([value]))
        .then(() => {
            editor._mentionResolveInFlight = false;
            if (!editor.isConnected || editor._nyaitterImeComposition?.active) return;
            if (getMarkdownEditorValue(editor) === value) {
                renderDirectContentEditor(editor);
            } else {
                scheduleEditorMentionResolution(editor, getMarkdownEditorValue(editor));
            }
        })
        .catch(() => {
            editor._mentionResolveInFlight = false;
        });
}

function renderDirectContentEditor(editor, selection = null) {
    if (!(editor instanceof HTMLElement) || editor._markdownPreviewEnabled) return;
    const value = getMarkdownEditorValue(editor);
    const snapshot = selection || getContentEditableSelection(editor);
    editor.innerHTML = value
        ? renderNyarkDown(value, new Map(), {
              allowMarkdown: true,
              editorSyntax: true,
              allowContentDecorations: true,
              codeBlockChrome: false,
          })
        : '';
    if (!value) {
        editor.replaceChildren();
    }
    editor.classList.toggle('is-logically-empty', !value);
    editor.querySelectorAll('ruby rt, ruby rp').forEach((rubyAnnotation) => {
        rubyAnnotation.contentEditable = 'false';
        rubyAnnotation.setAttribute('aria-hidden', 'true');
    });
    if (value) scheduleEditorMentionResolution(editor, value);
    setContentEditableSelection(editor, snapshot.start, snapshot.end);
    decorateNyaitterImeComposition(editor);
    if (editor._nyaitterImeComposition?.active) {
        setContentEditableSelection(editor, snapshot.start, snapshot.end);
    }
}

function decorateNyaitterImeComposition(editor) {
    const composition = editor._nyaitterImeComposition;
    if (!composition?.active || composition.start >= composition.end) return;
    const { segments } = getMarkdownEditorSourceSegments(editor);
    const textSegments = segments.filter(segment => segment.node?.nodeType === Node.TEXT_NODE &&
        segment.end > composition.start && segment.start < composition.end);
    // Wrap inline text only. Extracting a range across paragraph boundaries
    // moves empty-line blocks into ruby and loses their source newline.
    for (let index = textSegments.length - 1; index >= 0; index -= 1) {
    const segment = textSegments[index];
    try {
        const range = document.createRange();
        range.setStart(segment.node, Math.max(0, composition.start - segment.start));
        range.setEnd(segment.node, Math.min(segment.length, composition.end - segment.start));
        if (!range.toString()) return;
        const ruby = document.createElement('ruby');
        ruby.className = 'nyaitter-ime-ruby';
        ruby.append(range.extractContents());
        const rt = document.createElement('rt');
        rt.textContent = index === textSegments.length - 1 ? composition.source : '';
        rt.contentEditable = 'false';
        rt.setAttribute('aria-hidden', 'true');
        ruby.append(rt);
        range.insertNode(ruby);
    } catch (_) {
        continue;
    }
    }
}

function updateNyaitterImeButton(button, enabled) {
    button.classList.toggle('active', enabled);
    button.setAttribute('aria-pressed', String(enabled));
    button.title = enabled ? t('editor.ime_on') : t('editor.ime_off');
    button.setAttribute('aria-label', button.title);
}

function commitNyaitterImeComposition(editor) {
    const composition = editor?._nyaitterImeComposition;
    if (!composition?.active) return;
    delete editor._nyaitterImeComposition;
    renderDirectContentEditor(editor, {
        start: composition.end,
        end: composition.end,
    });
    autoResizeMarkdownEditor(editor);
}

function removeNyaitterImeSelection(editor, start, end) {
    delete editor._nyaitterImeComposition;
    replaceMarkdownEditorRange(editor, '', start, end, 'end');
    autoResizeMarkdownEditor(editor);
}

function applyNyaitterImeComposition(editor, composition, ime) {
    if (editor._nyaitterImeComposition !== composition || !composition.active) return;
    if (ime && !composition.session) composition.session = ime.createSession({
        ignoredTexts: ['*', '#', '_', '~', '`', '[', ']', '(', ')', '{', '}', '>', '|', '\\'],
        customDictionary: [
            { reading: 'にゃいったー', surface: 'Nyaitter' },
            { reading: 'あってん', surface: 'Atten' },
            { reading: 'すくらっちゃー', surface: 'Scratcher' },
            { reading: 'ぶいあーるちゃっと', surface: 'VRChat' },
            { reading: 'ゔいあーるちゃっと', surface: 'VRChat' },
            { reading: 'ちゃっぴー', surface: 'ChatGPT' },
        ],
    });
    const converted = composition.source ? (ime ? composition.session.convert(composition.source) : composition.source) : '';
    const previousEnd = composition.end;
    composition.converted = converted;
    composition.end = composition.start + converted.length;
    replaceMarkdownEditorRange(
        editor,
        converted,
        composition.start,
        previousEnd,
        'select',
    );
    autoResizeMarkdownEditor(editor);
}

function handleNyaitterImeBeforeInput(editor, event) {
    const activeComposition = editor._nyaitterImeComposition;
    if (activeComposition?.active && event.inputType === 'deleteContentBackward') {
        event.preventDefault();
        activeComposition.source = Array.from(activeComposition.source).slice(0, -1).join('');
        if (!activeComposition.source) {
            activeComposition.active = false;
            activeComposition.session?.reset();
            removeNyaitterImeSelection(editor, activeComposition.start, activeComposition.end);
            return;
        }
        applyNyaitterImeComposition(editor, activeComposition, nyaitterIme);
        return;
    }
    if (activeComposition?.active && event.inputType?.startsWith('delete')) {
        event.preventDefault();
        const selection = getContentEditableSelection(editor);
        const start = selection.start === activeComposition.start && selection.end === activeComposition.end
            ? activeComposition.start
            : selection.start;
        const end = selection.start === activeComposition.start && selection.end === activeComposition.end
            ? activeComposition.end
            : selection.end;
        removeNyaitterImeSelection(editor, start, end);
        return;
    }
    if (!editor._nyaitterImeEnabled || event.inputType !== 'insertText' || !event.data || event.isComposing) return;

    event.preventDefault();
    const selection = getContentEditableSelection(editor);
    let composition = editor._nyaitterImeComposition;
    if (
        !composition?.active ||
        selection.start !== composition.start ||
        selection.end !== composition.end
    ) {
        composition = {
            active: true,
            start: selection.start,
            end: selection.end,
            source: '',
            converted: '',
        };
    }
    composition.source += event.data;
    editor._nyaitterImeComposition = composition;

    if (nyaitterIme) {
        applyNyaitterImeComposition(editor, composition, nyaitterIme);
        return;
    }

    const previousEnd = composition.end;
    composition.converted = composition.source;
    composition.end = composition.start + composition.source.length;
    replaceMarkdownEditorRange(
        editor,
        composition.source,
        composition.start,
        previousEnd,
        'select',
    );
    void ensureNyaitterImeReady()
        .then((ime) => applyNyaitterImeComposition(editor, composition, ime))
        .catch(() => {
            editor._nyaitterImeEnabled = false;
            delete editor._nyaitterImeComposition;
            const button = editor
                .closest('.markdown-textarea-editor')
                ?.parentElement?.querySelector('.nyaitter-ime-button');
            if (button) {
                updateNyaitterImeButton(button, false);
                button.title = t('editor.ime_load_failed');
                button.setAttribute('aria-label', button.title);
            }
            renderDirectContentEditor(editor);
        });
}

function convertTextareaToDirectEditor(textarea) {
    const editor = document.createElement('div');
    const placeholder =
        textarea.dataset.markdownPlaceholder ??
        textarea.getAttribute('placeholder') ??
        '';
    editor.id = textarea.id;
    editor.className = textarea.className;
    Array.from(textarea.attributes).forEach((attribute) => {
        if (['id', 'class', 'rows', 'placeholder'].includes(attribute.name)) return;
        editor.setAttribute(attribute.name, attribute.value);
    });
    editor.contentEditable = 'true';
    editor.setAttribute('role', 'textbox');
    editor.setAttribute('aria-multiline', 'true');
    editor.spellcheck = textarea.spellcheck;
    editor.dataset.markdownPlaceholder = placeholder;
    editor.dataset.placeholder = placeholder;
    editor.dataset.directContentEditor = 'true';
    editor.textContent = normalizeMarkdownEditorValue(textarea.value);
    const host = textarea.closest('.markdown-textarea-editor');
    textarea.replaceWith(editor);
    host?.querySelector('.markdown-editor-paint')?.remove();
    return editor;
}

function replaceMarkdownEditorRange(editor, replacement, start, end, selectionMode = 'end') {
    delete editor._directEditorBeforeInput;
    const value = getMarkdownEditorValue(editor);
    const next = `${value.slice(0, start)}${replacement}${value.slice(end)}`;
    editor.textContent = next;
    const replacementEnd = start + replacement.length;
    const selectionStart = selectionMode === 'select' ? start : replacementEnd;
    setContentEditableSelection(editor, selectionStart, replacementEnd);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}

function enforceDirectEditorMaxLength(editor) {
    const limit = editor.getAttribute('maxlength');
    if (limit === null) return;
    const maxLength = Number(limit);
    if (!Number.isInteger(maxLength) || maxLength < 0) return;
    const value = getMarkdownEditorValue(editor);
    if (value.length <= maxLength) return;
    const selection = getContentEditableSelection(editor);
    editor.textContent = value.slice(0, maxLength);
    const caret = Math.min(selection.start, maxLength);
    setContentEditableSelection(editor, caret);
}

export function getMarkdownEditorPreview(editor) {
    return editor?.parentElement?.querySelector?.('.markdown-editor-preview') || null;
}

export function getMarkdownEditorPaint(editor) {
    return editor?.parentElement?.querySelector?.('.markdown-editor-paint') || null;
}

export function getMarkdownEditorSourceLength(node) {
    if (!node) return 0;
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue.length;
    if (node instanceof Element) {
        const unicodeEmoji = getRenderedUnicodeEmojiSource(node);
        if (unicodeEmoji !== null) return unicodeEmoji.length;
        const mentionSource = getRenderedMentionSource(node);
        if (mentionSource !== null) return mentionSource.length;
        if (node.classList.contains('markdown-syntax')) return node.textContent.length;
        if (node.classList.contains('markdown-editor-emoji')) {
            const id = node.dataset.emojiId || node.querySelector('img.nyaitter-emoji')?.dataset.emojiId || '';
            return id.length + 2;
        }
        if (node.matches('ruby.markdown-ruby, ruby.nyarkdown-ruby, ruby.nyaitter-ime-ruby')) {
            return Array.from(node.childNodes)
                .filter(
                    (child) =>
                        !(child instanceof Element) ||
                        !['RT', 'RP'].includes(child.tagName),
                )
                .reduce(
                    (total, child) => total + getMarkdownEditorSourceLength(child),
                    0,
                );
        }
        if (node.tagName === 'BR') return 1;
        let total = 0;
        node.childNodes.forEach((child) => {
            total += getMarkdownEditorSourceLength(child);
        });
        return total;
    }
    return 0;
}

export function getMarkdownEditorSourceSegments(root) {
    const segments = [];
    let currentPosition = 0;

    const getNodeStartBoundary = (node) => {
        if (node?.nodeType === Node.TEXT_NODE) {
            return { container: node, offset: 0 };
        }
        if (node instanceof Element) {
            return { container: node, offset: 0 };
        }
        return null;
    };

    const getNodeEndBoundary = (node) => {
        if (node?.nodeType === Node.TEXT_NODE) {
            return { container: node, offset: node.nodeValue?.length || 0 };
        }
        if (node instanceof Element) {
            if (isRenderedEmptyLinePlaceholder(node)) {
                return { container: node, offset: 0 };
            }
            return { container: node, offset: node.childNodes.length };
        }
        return null;
    };

    const appendVirtualNewline = (container, childIndex, previousChild, nextChild) => {
        segments.push({
            node: null,
            start: currentPosition,
            end: currentPosition + 1,
            length: 1,
            boundaryBefore:
                getNodeEndBoundary(previousChild) ||
                { container, offset: childIndex },
            boundaryAfter:
                getNodeStartBoundary(nextChild) ||
                { container, offset: childIndex + 1 },
        });
        currentPosition += 1;
    };

    const traverse = (node) => {
        if (!node) return;
        if (node.nodeType === Node.TEXT_NODE) {
            const length = node.nodeValue.length;
            if (length > 0) {
                segments.push({
                    node,
                    start: currentPosition,
                    end: currentPosition + length,
                    length,
                });
                currentPosition += length;
            }
            return;
        }

        if (node instanceof Element) {
            if (isRenderedEmptyLinePlaceholder(node)) return;
            const unicodeEmoji = getRenderedUnicodeEmojiSource(node);
            if (unicodeEmoji !== null) {
                const emojiParent = node.parentNode;
                const emojiIndex = emojiParent
                    ? Array.from(emojiParent.childNodes).indexOf(node)
                    : -1;
                if (emojiParent && emojiIndex >= 0) {
                    segments.push({
                        node,
                        start: currentPosition,
                        end: currentPosition + unicodeEmoji.length,
                        length: unicodeEmoji.length,
                        boundaryBefore: { container: emojiParent, offset: emojiIndex },
                        boundaryAfter: { container: emojiParent, offset: emojiIndex + 1 },
                    });
                }
                currentPosition += unicodeEmoji.length;
                return;
            }
            if (node.classList.contains('markdown-editor-emoji')) {
                const idText = node.dataset.emojiId || node.querySelector('img.nyaitter-emoji')?.dataset.emojiId || '';
                const tokenLength = idText.length + 2;
                const tokenParent = node.parentNode;
                const tokenIndex = tokenParent
                    ? Array.from(tokenParent.childNodes).indexOf(node)
                    : -1;
                if (tokenParent && tokenIndex >= 0) {
                    segments.push({
                        node,
                        start: currentPosition,
                        end: currentPosition + tokenLength,
                        length: tokenLength,
                        boundaryBefore: { container: tokenParent, offset: tokenIndex },
                        boundaryAfter: { container: tokenParent, offset: tokenIndex + 1 },
                    });
                }
                currentPosition += tokenLength;
                return;
            }
            const mentionSource = getRenderedMentionSource(node);
            if (mentionSource !== null) {
                const mentionParent = node.parentNode;
                const mentionIndex = mentionParent
                    ? Array.from(mentionParent.childNodes).indexOf(node)
                    : -1;
                if (mentionParent && mentionIndex >= 0) {
                    segments.push({
                        node,
                        start: currentPosition,
                        end: currentPosition + mentionSource.length,
                        length: mentionSource.length,
                        boundaryBefore: { container: mentionParent, offset: mentionIndex },
                        boundaryAfter: { container: mentionParent, offset: mentionIndex + 1 },
                    });
                }
                currentPosition += mentionSource.length;
                return;
            }

            if (node.matches('ruby.markdown-ruby, ruby.nyarkdown-ruby, ruby.nyaitter-ime-ruby')) {
                Array.from(node.childNodes)
                    .filter(
                        (child) =>
                            !(child instanceof Element) ||
                            !['RT', 'RP'].includes(child.tagName),
                    )
                    .forEach(traverse);
                return;
            }

            if (node.tagName === 'BR') {
                const parent = node.parentNode;
                const index = parent ? Array.from(parent.childNodes).indexOf(node) : -1;
                segments.push({
                    node,
                    start: currentPosition,
                    end: currentPosition + 1,
                    length: 1,
                    ...(index >= 0 ? {
                        boundaryBefore: { container: parent, offset: index },
                        boundaryAfter: { container: parent, offset: index + 1 },
                    } : {}),
                });
                currentPosition += 1;
                return;
            }
        }

        if (!(node instanceof Element || node instanceof DocumentFragment)) return;
        const children = Array.from(node.childNodes);
        const joinWithNewline = shouldJoinDirectEditorChildrenWithNewline(node, children);
        children.forEach((child, index) => {
            traverse(child);
            if (joinWithNewline && index < children.length - 1) {
                appendVirtualNewline(
                    node,
                    index + 1,
                    child,
                    children[index + 1],
                );
            }
        });
    };

    traverse(root);
    return { segments, totalLength: currentPosition };
}

export function getMarkdownEditorSegmentBoundary(segment, offset) {
    if (!segment) return null;
    const clampedOffset = Math.max(
        0,
        Math.min(offset, segment.length || 0),
    );

    if (segment.boundaryBefore && segment.boundaryAfter) {
        return clampedOffset === 0
            ? segment.boundaryBefore
            : segment.boundaryAfter;
    }

    if (segment.node?.nodeType === Node.TEXT_NODE) {
        return {
            container: segment.node,
            offset: clampedOffset,
        };
    }

    if (segment.node instanceof Element) {
        const parent = segment.node.parentNode;
        if (!parent) return null;
        const index = Array.from(parent.childNodes).indexOf(segment.node);
        if (index === -1) return null;
        return {
            container: parent,
            offset: clampedOffset === 0 ? index : index + 1,
        };
    }

    return null;
}

export function getMarkdownEditorBoundary(root, targetOffset) {
    if (!root) return null;
    const { segments, totalLength } = getMarkdownEditorSourceSegments(root);
    const clamped = Math.max(0, Math.min(targetOffset, totalLength));

    if (segments.length === 0) {
        return { container: root, offset: 0 };
    }

    for (const segment of segments) {
        if (clamped >= segment.start && clamped <= segment.end) {
            return getMarkdownEditorSegmentBoundary(
                segment,
                clamped - segment.start,
            );
        }
    }

    const last = segments[segments.length - 1];
    return getMarkdownEditorSegmentBoundary(last, last.length);
}

export function getMarkdownEditorCaretRect(preview, offset) {
    if (!preview) return null;
    const boundary = getMarkdownEditorBoundary(preview, offset);
    if (!boundary?.container) return null;

    try {
        const range = document.createRange();
        range.setStart(boundary.container, boundary.offset);
        range.collapse(true);
        const rects = range.getClientRects();
        if (rects.length > 0) return rects[0];
        const bounds = range.getBoundingClientRect();
        if (bounds && (bounds.width > 0 || bounds.height > 0)) return bounds;
    } catch (_) {}

    return null;
}

export function getMarkdownEditorSelectionRects(preview, start, end) {
    if (!preview || start >= end) return [];
    const startBoundary = getMarkdownEditorBoundary(preview, start);
    const endBoundary = getMarkdownEditorBoundary(preview, end);
    if (!startBoundary?.container || !endBoundary?.container) return [];

    try {
        const range = document.createRange();
        range.setStart(startBoundary.container, startBoundary.offset);
        range.setEnd(endBoundary.container, endBoundary.offset);
        return Array.from(range.getClientRects());
    } catch (_) {
        return [];
    }
}

export function getMarkdownEditorSelectionSnapshot(editor) {
    if (isContentEditableEditor(editor)) {
        return getContentEditableSelection(editor);
    }
    return {
        start: editor?.selectionStart ?? 0,
        end: editor?.selectionEnd ?? 0,
        direction: editor?.selectionDirection ?? 'none',
    };
}

export function getMarkdownEditorCompositionRange(editor) {
    const active = editor?._markdownEditorComposition?.active;
    if (!active) return null;
    const start = editor._markdownEditorComposition.start;
    const data = editor._markdownEditorComposition.data || '';
    return {
        start,
        end: start + data.length,
    };
}

export function getMarkdownEditorSelectedCompositionClause(editor, composition) {
    if (!composition) return null;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    if (start === end) return null;
    if (start < composition.start || end > composition.end) return null;
    return { start, end };
}

export function appendMarkdownEditorRect(layer, className, rect, paintRect) {
    const element = document.createElement('span');
    element.className = className;
    element.style.left = `${rect.left - paintRect.left}px`;
    element.style.top = `${rect.top - paintRect.top}px`;
    element.style.width = `${Math.max(rect.width, 1)}px`;
    element.style.height = `${rect.height}px`;
    layer.append(element);
}

export function syncMarkdownEditorCompositionDecoration(editor, preview, paint) {
    const layer = paint.querySelector('.markdown-editor-composition');
    if (!layer) return;
    layer.replaceChildren();
    const composition = getMarkdownEditorCompositionRange(editor);
    if (!composition) return;
    const paintRect = paint.getBoundingClientRect();
    getMarkdownEditorSelectionRects(
        preview,
        composition.start,
        composition.end,
    ).forEach((rect) => {
        appendMarkdownEditorRect(
            layer,
            'markdown-editor-composition-underline',
            rect,
            paintRect,
        );
    });

    const selectedClause = getMarkdownEditorSelectedCompositionClause(
        editor,
        composition,
    );
    if (!selectedClause) return;
    getMarkdownEditorSelectionRects(
        preview,
        selectedClause.start,
        selectedClause.end,
    ).forEach((rect) => {
        appendMarkdownEditorRect(
            layer,
            'markdown-editor-selection-rect',
            rect,
            paintRect,
        );
    });
}

export function syncMarkdownEditorEmojiLabels(editor, preview, selection) {
    // Completed custom emoji are atomic editor tokens and stay icon-only.
}

export function syncMarkdownEditorDecoration(editor) {
    const preview = getMarkdownEditorPreview(editor);
    const paint = getMarkdownEditorPaint(editor);
    if (!preview || !paint) return;
    const selectionLayer = paint.querySelector('.markdown-editor-selection');
    const caret = paint.querySelector('.markdown-editor-caret');
    if (!selectionLayer || !caret) return;

    const selection = getMarkdownEditorSelectionSnapshot(editor);
    const expectedMode =
        selection.start === selection.end &&
        !editor._markdownEditorComposition?.active
            ? 'formatted'
            : 'raw';
    if (preview.dataset.markdownEditorMode !== expectedMode) {
        updateMarkdownEditorPreview(editor, selection);
        return;
    }
    syncMarkdownEditorEmojiLabels(editor, preview, selection);
    paint.style.transform = `translate(${-editor.scrollLeft}px, ${-editor.scrollTop}px)`;
    selectionLayer.replaceChildren();
    syncMarkdownEditorCompositionDecoration(editor, preview, paint);
    caret.hidden = true;

    if (document.activeElement !== editor) return;

    const { start, end } = selection;
    const paintRect = paint.getBoundingClientRect();
    if (start !== end) {
        getMarkdownEditorSelectionRects(preview, start, end).forEach((rect) => {
            appendMarkdownEditorRect(
                selectionLayer,
                'markdown-editor-selection-rect',
                rect,
                paintRect,
            );
        });
        return;
    }

    const rect = getMarkdownEditorCaretRect(preview, start);
    if (!rect || rect.height === 0) return;
    caret.hidden = false;
    caret.style.left = `${rect.left - paintRect.left}px`;
    caret.style.top = `${rect.top - paintRect.top}px`;
    caret.style.height = `${rect.height}px`;
}

export function autoResizeMarkdownEditor(editor) {
    if (!(editor instanceof HTMLElement)) return;
    const host = editor.closest('.markdown-textarea-editor');
    if (isContentEditableEditor(editor)) {
        editor.style.height = 'auto';
        if (host) {
            host.style.height = 'auto';
            host.style.minHeight = window.getComputedStyle(editor).minHeight || '60px';
        }
        return;
    }
    if (!(editor instanceof HTMLTextAreaElement)) return;
    const preview = getMarkdownEditorPreview(editor);
    const paint = getMarkdownEditorPaint(editor);

    editor.style.height = 'auto';
    const computed = window.getComputedStyle(editor);
    const minHeight = parseFloat(computed.minHeight) || 60;

    let targetHeight = Math.max(editor.scrollHeight, minHeight);

    if (editor._markdownPreviewEnabled && preview) {
        const previewHeight = preview.scrollHeight || preview.offsetHeight || 0;
        targetHeight = Math.max(targetHeight, previewHeight, minHeight);
    }

    editor.style.height = `${targetHeight}px`;
    if (host) {
        host.style.height = `${targetHeight}px`;
        host.style.minHeight = `${minHeight}px`;
    }
    if (preview) {
        preview.style.minHeight = `${targetHeight}px`;
    }
    if (paint) {
        paint.style.height = `${targetHeight}px`;
    }
}

export function syncMarkdownEditorPreviewHeight(editor, preview) {
    autoResizeMarkdownEditor(editor);
}

export function setMarkdownEditorPreview(preview, html, mode) {
    if (!preview) return;
    preview.dataset.markdownEditorMode = mode;
    preview.innerHTML = html;
}

export function toggleMarkdownEditorPreview(editor) {
    if (!(editor instanceof HTMLElement)) return;
    const host = editor.closest('.markdown-textarea-editor');
    if (!host) return;
    const previewEnabled = !editor._markdownPreviewEnabled;
    if (previewEnabled) commitNyaitterImeComposition(editor);
    const directEditorSource =
        previewEnabled && editor.dataset.directContentEditor === 'true'
            ? getMarkdownEditorValue(editor)
            : null;

    editor._markdownPreviewEnabled = previewEnabled;
    const toolbarContainer = host.closest('.post-form, .form-content, .dm-message-form');
    const emojiButton = toolbarContainer?.querySelector('.emoji-pic-button');
    const imeButton = toolbarContainer?.querySelector('.nyaitter-ime-button');
    if (previewEnabled) {
        delete editor._markdownEditorComposition;
        editor._nyaitterImeWasEnabled = Boolean(editor._nyaitterImeEnabled);
        editor._nyaitterImeEnabled = false;
        if (imeButton) {
            imeButton.disabled = true;
            updateNyaitterImeButton(imeButton, false);
        }
        if (emojiButton) {
            editor._markdownPreviewEmojiWasDisabled = emojiButton.disabled;
            emojiButton.disabled = true;
        }
    } else {
        editor._nyaitterImeEnabled = Boolean(editor._nyaitterImeWasEnabled);
        delete editor._nyaitterImeWasEnabled;
        if (imeButton) {
            imeButton.disabled = false;
            updateNyaitterImeButton(imeButton, editor._nyaitterImeEnabled);
        }
        if (emojiButton) {
            emojiButton.disabled = Boolean(editor._markdownPreviewEmojiWasDisabled);
            delete editor._markdownPreviewEmojiWasDisabled;
        }
    }
    if (isContentEditableEditor(editor) || editor.dataset.directContentEditor === 'true') {
        if (previewEnabled) {
            editor._markdownEditorSource = normalizeMarkdownEditorValue(
                directEditorSource ?? getMarkdownEditorValue(editor),
            );
            editor.contentEditable = 'false';
            editor.classList.remove('is-logically-empty');
            editor.innerHTML = editor._markdownEditorSource
                ? renderNyarkDown(editor._markdownEditorSource, new Map(), {
                      allowMarkdown: true,
                      editorSyntax: false,
                      allowContentDecorations: true,
                  })
                : '';
        } else {
            editor.textContent = normalizeMarkdownEditorValue(editor._markdownEditorSource || '');
            editor.contentEditable = 'true';
            delete editor._markdownEditorSource;
            renderDirectContentEditor(editor);
        }
    } else {
        editor.disabled = previewEnabled;
    }
    host.classList.toggle('is-markdown-previewing', previewEnabled);
    const button = toolbarContainer?.querySelector('.markdown-preview-button');
    if (button) {
        button.classList.toggle('active', previewEnabled);
        button.title = previewEnabled ? t('editor.back_to_edit') : t('editor.show_preview');
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-pressed', String(previewEnabled));
    }
    if (!editor.dataset.directContentEditor) {
        updateMarkdownEditorPreview(editor, undefined, { published: previewEnabled });
    }
    if (!previewEnabled) {
        editor.focus();
        scheduleNextFrame(() => {
            syncMarkdownEditorDecoration(editor);
            autoResizeMarkdownEditor(editor);
        });
    }
}

export function setupMarkdownEditorPreviewButton(container, editor) {
    if (!container || !(editor instanceof HTMLElement)) return;
    let previewButton = container.querySelector('.markdown-preview-button');
    if (!previewButton) {
        previewButton = document.createElement('button');
        previewButton.type = 'button';
        previewButton.className = 'markdown-preview-button float-left';
        previewButton.innerHTML = ICONS.preview;
        previewButton.title = t('editor.show_preview');
        previewButton.setAttribute('aria-label', t('editor.show_preview'));
        previewButton.setAttribute('aria-pressed', 'false');
        const emojiButton = container.querySelector('.emoji-pic-button');
        if (emojiButton) {
            emojiButton.insertAdjacentElement('afterend', previewButton);
        } else {
            const actions = container.querySelector('.post-form-actions, .dm-form-actions');
            if (actions) actions.prepend(previewButton);
        }
        previewButton.addEventListener('click', () => {
            const picker = container.querySelector('#emoji-picker');
            if (picker) picker.classList.add('hidden');
            toggleMarkdownEditorPreview(editor);
        });
    }

    const host = editor.closest('.markdown-textarea-editor');
    const imeEnabledForEditor = host?.classList.contains('is-nyaitter-editor');
    let imeButton = container.querySelector('.nyaitter-ime-button');
    if (!imeEnabledForEditor) {
        imeButton?.remove();
        editor._nyaitterImeEnabled = false;
        commitNyaitterImeComposition(editor);
        return;
    }
    if (imeButton) return;

    imeButton = document.createElement('button');
    imeButton.type = 'button';
    imeButton.className = 'nyaitter-ime-button float-left';
    imeButton.innerHTML = ICONS.ime;
    editor._nyaitterImeEnabled = readNyaitterImePreference();
    updateNyaitterImeButton(imeButton, editor._nyaitterImeEnabled);
    const loadImeAssets = async () => {
        imeButton.setAttribute('aria-busy', 'true');
        imeButton.innerHTML = '<span class="nyaitter-ime-spinner" aria-hidden="true"></span>';
        try {
            const ime = await ensureNyaitterImeReady();
            if (editor._nyaitterImeComposition?.active) {
                applyNyaitterImeComposition(editor, editor._nyaitterImeComposition, ime);
            }
        } catch (_) {
            editor._nyaitterImeEnabled = false;
            updateNyaitterImeButton(imeButton, false);
            imeButton.title = t('editor.ime_load_failed');
            imeButton.setAttribute('aria-label', imeButton.title);
        } finally {
            imeButton.removeAttribute('aria-busy');
            imeButton.innerHTML = ICONS.ime;
        }
    };
    imeButton.addEventListener('pointerdown', (event) => event.preventDefault());
    imeButton.addEventListener('click', async () => {
        const enabled = !editor._nyaitterImeEnabled;
        editor._nyaitterImeEnabled = enabled;
        saveNyaitterImePreference(enabled);
        updateNyaitterImeButton(imeButton, enabled);
        if (!enabled) {
            commitNyaitterImeComposition(editor);
            editor.focus();
            return;
        }
        await loadImeAssets();
        editor.focus();
    });
    previewButton.insertAdjacentElement('afterend', imeButton);
    // The IME engine (~830KB plus its dictionary) is intentionally not
    // preloaded when an editor is built: it loads on demand when the user
    // toggles the IME button or starts a conversion (the composition path
    // replays the in-progress composition once the engine is ready).
}

export function updateMarkdownEditorPreview(
    editor,
    selectionSnapshot = null,
    { published = false } = {},
) {
    const preview = getMarkdownEditorPreview(editor);
    if (!preview) return;
    const selection = selectionSnapshot || getMarkdownEditorSelectionSnapshot(editor);
    const rawValue = getMarkdownEditorValue(editor);
    const rawTextMode =
        !published &&
        (selection.start !== selection.end ||
            Boolean(editor._markdownEditorComposition?.active));
    const mode = published ? 'published' : rawTextMode ? 'raw' : 'formatted';

    if (rawTextMode) {
        preview.textContent = rawValue;
    } else {
        preview.innerHTML = rawValue
            ? renderNyarkDown(rawValue, new Map(), {
                  allowMarkdown: true,
                  editorSyntax: !published,
                  allowContentDecorations: true,
              })
            : '';
    }
    preview.classList.remove('hidden');
    preview.dataset.markdownEditorMode = mode;

    const placeholder = getMarkdownEditorPaint(editor)?.querySelector(
        '.markdown-editor-placeholder',
    );
    if (placeholder) {
        placeholder.textContent = editor.dataset.markdownPlaceholder || '';
        placeholder.hidden = published || Boolean(rawValue);
    }

    autoResizeMarkdownEditor(editor);

    if (published) {
        scheduleNextFrame(() => autoResizeMarkdownEditor(editor));
    } else {
        scheduleNextFrame(() => {
            syncMarkdownEditorDecoration(editor);
            autoResizeMarkdownEditor(editor);
        });
    }
}

export function getContentEditorPreference() {
    return getCurrentUser()?.settings?.content_editor !== 'textarea';
}

export function applyContentEditorPreference(editor) {
    if (!(editor instanceof HTMLElement)) return false;
    const container = editor.closest('.markdown-textarea-editor');
    const enabled = getContentEditorPreference();
    if (!container) return enabled;
    if (editor.dataset.markdownPlaceholder === undefined) {
        editor.dataset.markdownPlaceholder = editor.dataset.placeholder || editor.placeholder || '';
    }
    container.classList.toggle('is-plain-textarea', !enabled);
    container.classList.toggle('is-nyaitter-editor', enabled);
    if (editor instanceof HTMLTextAreaElement) {
        editor.placeholder = enabled ? '' : editor.dataset.markdownPlaceholder || '';
    } else {
        editor.dataset.placeholder = editor.dataset.markdownPlaceholder || '';
    }
    return enabled;
}

export function refreshMarkdownContentEditors(root = document) {
    const selector = '[data-markdown-content-editor]';
    const editors = [];
    if (root instanceof HTMLElement && root.matches(selector)) {
        editors.push(root);
    }
    if (root?.querySelectorAll) {
        editors.push(...root.querySelectorAll(selector));
    }
    editors.forEach((editor) => {
        applyContentEditorPreference(editor);
        if (editor.dataset.markdownContentEditor === 'true') {
            updateMarkdownEditorPreview(editor);
        }
    });
}

// Single global selectionchange listener to avoid leaking listeners
let globalSelectionChangeBound = false;
function ensureGlobalSelectionChangeListener() {
    if (globalSelectionChangeBound) return;
    globalSelectionChangeBound = true;
    document.addEventListener('selectionchange', () => {
        const active = document.activeElement;
        if (active instanceof HTMLTextAreaElement && active.dataset.markdownContentEditor === 'true') {
            syncMarkdownEditorDecoration(active);
        }
        updateMarkdownSelectionToolbar();
    });
    document.addEventListener('scroll', hideMarkdownSelectionToolbarOnScroll, true);
    window.addEventListener('resize', () => hideMarkdownSelectionToolbar());
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') hideMarkdownSelectionToolbar();
    });
    document.addEventListener('mousedown', (event) => {
        if (
            markdownSelectionToolbar
            && !markdownSelectionToolbar.hidden
            && !markdownSelectionToolbar.contains(event.target)
            && !markdownSyntaxPanel?.contains(event.target)
        ) {
            hideMarkdownSelectionToolbar();
        }
    });
}

export function attachMarkdownContentEditor(editor) {
    if (!(editor instanceof HTMLElement)) return editor;
    applyServerInputLimits(editor);
    const useNyaitterEditor = applyContentEditorPreference(editor);
    if (editor instanceof HTMLTextAreaElement && useNyaitterEditor) {
        editor = convertTextareaToDirectEditor(editor);
    }
    if (isContentEditableEditor(editor)) {
        editor.dataset.directContentEditor = 'true';
        editor.dataset.markdownContentEditor = 'true';
        editor.spellcheck = true;
        ensureGlobalSelectionChangeListener();
        if (!Object.prototype.hasOwnProperty.call(editor, 'disabled')) {
            let disabled = false;
            Object.defineProperty(editor, 'disabled', {
                configurable: true,
                get: () => disabled,
                set: (value) => {
                    disabled = Boolean(value);
                    editor.contentEditable = disabled ? 'false' : 'true';
                    editor.setAttribute('aria-disabled', String(disabled));
                },
            });
        }
        if (editor.dataset.directEditorBound !== 'true') {
            editor.dataset.directEditorBound = 'true';
            editor.addEventListener('beforeinput', (event) => {
                editor._directEditorInputRevision = (editor._directEditorInputRevision || 0) + 1;
                if (!/Composition/.test(event.inputType || '')) {
                    delete editor._directEditorPendingCompositionSelection;
                }
                const selection = getContentEditableSelection(editor);
                editor._directEditorBeforeInput = {
                    inputType: event.inputType || '',
                    selection,
                    deleteCaret: event.inputType?.startsWith('delete')
                        ? getDirectEditorDeleteCaret(editor, event.inputType, selection)
                        : null,
                };
                handleNyaitterImeBeforeInput(editor, event);
                if (!event.defaultPrevented) {
                    const mentionSegment = getAdjacentMentionSegment(editor, event.inputType, selection);
                    if (mentionSegment) {
                        event.preventDefault();
                        replaceMarkdownEditorRange(editor, '', mentionSegment.start, mentionSegment.end);
                    }
                }
            });
            editor.addEventListener('keydown', (event) => {
                if (event.defaultPrevented) return;
                if (
                    editor._nyaitterImeComposition?.active &&
                    ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)
                ) {
                    commitNyaitterImeComposition(editor);
                    return;
                }
                if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
                    event.preventDefault();
                    if (editor._nyaitterImeComposition?.active) {
                        commitNyaitterImeComposition(editor);
                        return;
                    }
                    insertMarkdownEditorText(editor, '\n');
                }
            });
            editor.addEventListener('paste', (event) => {
                if (event.defaultPrevented) return;
                commitNyaitterImeComposition(editor);
                const clipboardData = event.clipboardData;
                const items = Array.from(clipboardData?.items || []);
                const hasFiles = items.some((item) => item.kind === 'file')
                    || (clipboardData?.files?.length || 0) > 0;
                if (hasFiles) {
                    event.preventDefault();
                    const text = clipboardData?.getData('text/plain');
                    if (typeof text === 'string' && text) {
                        insertMarkdownEditorText(editor, text);
                    }
                    return;
                }
                const text = clipboardData?.getData('text/plain');
                if (typeof text === 'string' && text) {
                    event.preventDefault();
                    if (isLikelyCode(text)) {
                        insertPastedCodeBlock(editor, text);
                    } else {
                        insertMarkdownEditorText(editor, text);
                    }
                }
            });
            editor.addEventListener('compositionstart', () => {
                delete editor._directEditorPendingCompositionSelection;
                editor._directEditorInputRevision = (editor._directEditorInputRevision || 0) + 1;
                commitNyaitterImeComposition(editor);
                const selection = getContentEditableSelection(editor);
                editor._directEditorSystemComposition = {
                    start: selection.start,
                    end: selection.end,
                    sourceLength: getMarkdownEditorValue(editor).length,
                };
                editor._markdownEditorCompositionActive = true;
                editor.classList.add('is-system-ime-composing');
                editor.classList.remove('is-logically-empty');
            });
            editor.addEventListener('compositionend', () => {
                editor._markdownEditorCompositionActive = false;
                editor.classList.remove('is-system-ime-composing');

                const composition = editor._directEditorSystemComposition;
                const currentLength = getMarkdownEditorValue(editor).length;
                const replacedLength = composition
                    ? Math.max(0, composition.end - composition.start)
                    : 0;
                const insertedLength = composition
                    ? Math.max(
                          0,
                          currentLength - (composition.sourceLength - replacedLength),
                      )
                    : 0;
                const caret = composition
                    ? Math.min(currentLength, composition.start + insertedLength)
                    : currentLength;
                const selection = {
                    start: caret,
                    end: caret,
                    direction: 'none',
                };

                delete editor._directEditorSystemComposition;
                delete editor._directEditorBeforeInput;
                editor._directEditorPendingCompositionSelection = selection;
                renderDirectContentEditor(editor, selection);
                const revision = editor._directEditorInputRevision;
                scheduleNextFrame(() => {
                    if (
                        document.activeElement === editor &&
                        !editor._markdownEditorCompositionActive &&
                        editor._directEditorInputRevision === revision
                    ) {
                        setContentEditableSelection(
                            editor,
                            selection.start,
                            selection.end,
                        );
                    }
                    if (editor._directEditorPendingCompositionSelection === selection) {
                        delete editor._directEditorPendingCompositionSelection;
                    }
                });
                autoResizeMarkdownEditor(editor);
            });
            editor.addEventListener('input', () => {
                enforceDirectEditorMaxLength(editor);
                if (!editor._markdownEditorCompositionActive) {
                    const pending = editor._directEditorBeforeInput;
                    let selection =
                        editor._directEditorPendingCompositionSelection || null;
                    if (!selection && pending?.inputType?.startsWith('delete')) {
                        const previous = pending.selection;
                        const caret =
                            Number.isInteger(pending.deleteCaret)
                                ? pending.deleteCaret
                                : previous.start;
                        selection = { start: caret, end: caret, direction: 'none' };
                    }
                    delete editor._directEditorPendingCompositionSelection;
                    delete editor._directEditorBeforeInput;
                    renderDirectContentEditor(editor, selection);
                }
                autoResizeMarkdownEditor(editor);
            });
            editor.addEventListener('click', (event) => {
                if (!editor.isContentEditable) return;
                if (event.target instanceof Element && event.target.closest('a')) {
                    event.preventDefault();
                    event.stopPropagation();
                }
            });
            editor.addEventListener('auxclick', (event) => {
                if (!editor.isContentEditable) return;
                if (event.target instanceof Element && event.target.closest('a')) {
                    event.preventDefault();
                    event.stopPropagation();
                }
            });
            editor.addEventListener('focus', () => autoResizeMarkdownEditor(editor));
            editor.addEventListener('blur', () => commitNyaitterImeComposition(editor));
        }
        renderDirectContentEditor(editor, { start: getMarkdownEditorValue(editor).length, end: getMarkdownEditorValue(editor).length });
        autoResizeMarkdownEditor(editor);
        void customEmojiPromise.then(() => renderDirectContentEditor(editor));
        return editor;
    }
    if (!(editor instanceof HTMLTextAreaElement)) return editor;
    if (!useNyaitterEditor) {
        editor.addEventListener('input', () => autoResizeMarkdownEditor(editor));
        editor.addEventListener('focus', () => autoResizeMarkdownEditor(editor));
        editor.addEventListener('paste', (event) => handleMarkdownEditorPaste(editor, event));
        ensureGlobalSelectionChangeListener();
        autoResizeMarkdownEditor(editor);
        scheduleNextFrame(() => autoResizeMarkdownEditor(editor));
        return editor;
    }
    if (editor.dataset.markdownContentEditor === 'true') {
        updateMarkdownEditorPreview(editor);
        scheduleNextFrame(() => autoResizeMarkdownEditor(editor));
        return editor;
    }
    editor.dataset.markdownContentEditor = 'true';
    editor.spellcheck = true;
    ensureGlobalSelectionChangeListener();

    const sync = () => {
        syncMarkdownEditorDecoration(editor);
        autoResizeMarkdownEditor(editor);
    };
    const updateComposition = (event) => {
        const previous = editor._markdownEditorComposition;
        editor._markdownEditorComposition = {
            active: true,
            start: previous?.start ?? editor.selectionStart,
            data: String(event.data || ''),
        };
        updateMarkdownEditorPreview(editor);
    };

    editor.addEventListener('compositionstart', updateComposition);
    editor.addEventListener('compositionupdate', updateComposition);
    editor.addEventListener('compositionend', () => {
        delete editor._markdownEditorComposition;
        updateMarkdownEditorPreview(editor);
    });
    editor.addEventListener('input', () => updateMarkdownEditorPreview(editor));
    editor.addEventListener('paste', (event) => handleMarkdownEditorPaste(editor, event));
    editor.addEventListener('select', sync);
    editor.addEventListener('keyup', sync);
    editor.addEventListener('focus', sync);
    editor.addEventListener('blur', sync);
    editor.addEventListener('scroll', sync);
    getMarkdownEditorPreview(editor)?.addEventListener('load', sync, true);

    if (typeof ResizeObserver !== 'undefined') {
        const host = editor.closest('.markdown-textarea-editor');
        if (host && !host._markdownResizeObserver) {
            const observer = new ResizeObserver(() => {
                if (editor.offsetParent !== null) {
                    autoResizeMarkdownEditor(editor);
                }
            });
            observer.observe(host);
            host._markdownResizeObserver = observer;
        }
    }

    void customEmojiPromise.then(() => updateMarkdownEditorPreview(editor));
    updateMarkdownEditorPreview(editor);
    scheduleNextFrame(() => {
        autoResizeMarkdownEditor(editor);
        syncMarkdownEditorDecoration(editor);
    });
    return editor;
}

export function setMarkdownEditorValue(editor, value, { focus = false } = {}) {
    if (!(editor instanceof HTMLElement)) return;
    const normalized = normalizeMarkdownEditorValue(value);
    if (editor instanceof HTMLTextAreaElement) {
        editor.value = normalized;
    } else {
        editor.textContent = normalized;
    }
    if (focus) editor.focus();
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}

export function insertMarkdownEditorText(editor, value) {
    if (!(editor instanceof HTMLElement) || !value) return;
    editor.focus();
    const text = String(value);
    if (isContentEditableEditor(editor)) {
        const { start, end } = getContentEditableSelection(editor);
        replaceMarkdownEditorRange(editor, text, start, end, 'end');
        return;
    }
    if (!(editor instanceof HTMLTextAreaElement)) return;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    editor.setRangeText(text, start, end, 'end');
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}

function handleMarkdownEditorPaste(editor, event) {
    if (event.defaultPrevented) return;
    const clipboardData = event.clipboardData;
    const hasFiles = Array.from(clipboardData?.items || []).some((item) => item.kind === 'file')
        || (clipboardData?.files?.length || 0) > 0;
    if (hasFiles) return;
    const text = clipboardData?.getData('text/plain');
    if (typeof text === 'string' && text && isLikelyCode(text)) {
        event.preventDefault();
        insertPastedCodeBlock(editor, text);
    }
}

export function insertPastedCodeBlock(editor, text) {
    if (!(editor instanceof HTMLElement) || !text) return;
    editor.focus();
    const pasted = String(text).replace(/\r\n?/g, '\n');
    if (/^```/.test(pasted.trimStart())) {
        insertMarkdownEditorText(editor, pasted);
        return;
    }
    const language = detectCodeLanguage(pasted);
    const code = pasted.replace(/^\n+/, '').replace(/\n+$/, '');
    const fence = language.id === 'text' ? '' : language.id;
    const block = `\`\`\`${fence}\n${code}\n\`\`\``;
    const value = getMarkdownEditorValue(editor);
    const snapshot = getMarkdownEditorSelectionSnapshot(editor);
    const before = value.slice(0, snapshot.start);
    const after = value.slice(snapshot.end);
    const prefix = before && !before.endsWith('\n') ? '\n' : '';
    const suffix = after && !after.startsWith('\n') ? '\n' : '';
    const insertion = `${prefix}${block}${suffix}`;
    if (isContentEditableEditor(editor)) {
        replaceMarkdownEditorRange(editor, insertion, snapshot.start, snapshot.end, 'end');
        return;
    }
    if (!(editor instanceof HTMLTextAreaElement)) return;
    editor.setRangeText(insertion, snapshot.start, snapshot.end, 'end');
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}

function applyMarkdownEditorReplacement(editor, start, end, replacement, caretStart, caretEnd) {
    if (isContentEditableEditor(editor)) {
        replaceMarkdownEditorRange(editor, replacement, start, end, 'select');
        setContentEditableSelection(editor, caretStart, caretEnd);
        return;
    }
    if (!(editor instanceof HTMLTextAreaElement)) return;
    editor.setRangeText(replacement, start, end, 'select');
    editor.setSelectionRange(caretStart, caretEnd);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}

export function wrapMarkdownEditorSelection(editor, before, after, { between = '', caretAfterBefore = false } = {}) {
    if (!(editor instanceof HTMLElement)) return;
    editor.focus();
    const value = getMarkdownEditorValue(editor);
    const { start, end } = getMarkdownEditorSelectionSnapshot(editor);
    const selection = value.slice(start, end);
    let replacement;
    let caretStart;
    let caretEnd;
    if (
        start !== end
        && !between
        && selection.startsWith(before)
        && selection.endsWith(after)
        && selection.length >= before.length + after.length
    ) {
        replacement = selection.slice(before.length, selection.length - after.length);
        caretStart = start;
        caretEnd = start + replacement.length;
    } else {
        replacement = `${before}${between}${selection}${after}`;
        if (caretAfterBefore) {
            caretStart = start + before.length;
            caretEnd = caretStart;
        } else {
            caretStart = start;
            caretEnd = start + replacement.length;
        }
    }
    applyMarkdownEditorReplacement(editor, start, end, replacement, caretStart, caretEnd);
}

export function prefixMarkdownEditorLines(editor, prefix) {
    if (!(editor instanceof HTMLElement)) return;
    editor.focus();
    const value = getMarkdownEditorValue(editor);
    const { start, end } = getMarkdownEditorSelectionSnapshot(editor);
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const foundEnd = value.indexOf('\n', end);
    const lineEnd = foundEnd === -1 ? value.length : foundEnd;
    const lines = value.slice(lineStart, lineEnd).split('\n');
    const allPrefixed = lines.length > 0 && lines.every((line) => line.startsWith(prefix));
    const nextLines = allPrefixed
        ? lines.map((line) => line.slice(prefix.length))
        : lines.map((line) => `${prefix}${line}`);
    const replacement = nextLines.join('\n');
    applyMarkdownEditorReplacement(editor, lineStart, lineEnd, replacement, lineStart, lineStart + replacement.length);
}

export function insertMarkdownEditorTemplate(editor, template) {
    if (!(editor instanceof HTMLElement)) return;
    editor.focus();
    const value = getMarkdownEditorValue(editor);
    const { start, end } = getMarkdownEditorSelectionSnapshot(editor);
    const selection = value.slice(start, end);
    const caretIndex = template.indexOf('{caret}');
    const text = template.replace('{caret}', '').replace('{sel}', selection);
    const caret = caretIndex === -1 ? start + text.length : start + caretIndex;
    applyMarkdownEditorReplacement(editor, start, end, text, caret, caret);
}

const MARKDOWN_SYNTAX_ITEMS = [
    { id: 'bold', example: '**太字**', kind: 'wrap', before: '**', after: '**', quick: true },
    { id: 'italic', example: '*斜体*', kind: 'wrap', before: '*', after: '*', quick: true },
    { id: 'boldItalic', example: '***太字斜体***', kind: 'wrap', before: '***', after: '***' },
    { id: 'strikethrough', example: '~~取り消し線~~', kind: 'wrap', before: '~~', after: '~~', quick: true },
    { id: 'highlight', example: '==ハイライト==', kind: 'wrap', before: '==', after: '==' },
    { id: 'underline', example: '++下線++', kind: 'wrap', before: '++', after: '++' },
    { id: 'code', example: '`コード`', kind: 'wrap', before: '`', after: '`', quick: true },
    { id: 'codeblock', example: '```\nコード\n```', kind: 'template', template: '```\n{caret}{sel}\n```', quick: true },
    { id: 'spoiler', example: '||ネタバレ||', kind: 'wrap', before: '||', after: '||', quick: true },
    { id: 'superscript', example: '^上付き^', kind: 'wrap', before: '^', after: '^' },
    { id: 'subscript', example: '~下付き~', kind: 'wrap', before: '~', after: '~' },
    { id: 'kbd', example: '[[キー]]', kind: 'wrap', before: '[[', after: ']]' },
    { id: 'ruby', example: '[ruby=読み]漢字[/ruby]', kind: 'wrap', before: '[ruby=', between: ']', after: '[/ruby]', caretAfterBefore: true },
    { id: 'link', example: '[表示する文字](https://example.com)', kind: 'template', template: '[{sel}]({caret})', quick: true },
    { id: 'heading', example: '# 見出し', kind: 'template', template: '# {sel}' },
    { id: 'quote', example: '> 引用', kind: 'line', prefix: '> ', quick: true },
    { id: 'list', example: '- 箇条書き', kind: 'line', prefix: '- ', quick: true },
    { id: 'orderedList', example: '1. 番号付きリスト', kind: 'line', prefix: '1. ' },
    { id: 'rule', example: '---', kind: 'template', template: '\n---\n' },
    { id: 'table', example: '| A | B |', kind: 'template', template: '| {caret} |  |\n| --- | --- |\n|  |  |' },
    { id: 'color', example: '[color=red]赤い文字[/color]', kind: 'wrap', before: '[color=red]', after: '[/color]' },
    { id: 'size', example: '[size=1.5]大きい文字[/size]', kind: 'wrap', before: '[size=1.5]', after: '[/size]' },
    { id: 'rotate', example: '[rotate=10]傾いた文字[/rotate]', kind: 'wrap', before: '[rotate=10]', after: '[/rotate]' },
    { id: 'moveX', example: '[x=1]右にずれた文字[/x]', kind: 'wrap', before: '[x=1]', after: '[/x]' },
    { id: 'moveY', example: '[y=1]上にずれた文字[/y]', kind: 'wrap', before: '[y=1]', after: '[/y]' },
    { id: 'emoji', example: '_neko_', kind: 'wrap', before: '_', after: '_' },
    { id: 'mention', example: '@ユーザー', kind: 'template', template: '@{sel}' },
    { id: 'hashtag', example: '#ハッシュタグ', kind: 'template', template: '#{sel}' },
];

export function applyMarkdownSyntax(editor, syntaxId) {
    const item = MARKDOWN_SYNTAX_ITEMS.find((entry) => entry.id === syntaxId);
    if (!item || !(editor instanceof HTMLElement)) return;
    if (item.kind === 'wrap') {
        wrapMarkdownEditorSelection(editor, item.before, item.after, {
            between: item.between || '',
            caretAfterBefore: Boolean(item.caretAfterBefore),
        });
        return;
    }
    if (item.kind === 'line') {
        prefixMarkdownEditorLines(editor, item.prefix);
        return;
    }
    insertMarkdownEditorTemplate(editor, item.template);
}

let markdownSelectionToolbar = null;
let markdownSyntaxPanel = null;
let markdownSelectionToolbarEditor = null;
let markdownSelectionToolbarTimer = null;

function getMarkdownSyntaxItemLabel(item) {
    return t(`editor.syntax_desc_${item.id}`);
}

function ensureMarkdownSelectionToolbar() {
    if (markdownSelectionToolbar) return markdownSelectionToolbar;
    const toolbar = document.createElement('div');
    toolbar.className = 'markdown-selection-toolbar';
    toolbar.hidden = true;
    toolbar.setAttribute('role', 'toolbar');
    const quickItems = MARKDOWN_SYNTAX_ITEMS.filter((item) => item.quick);
    for (const item of quickItems) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'markdown-selection-toolbar-button';
        button.dataset.syntax = item.id;
        button.title = getMarkdownSyntaxItemLabel(item);
        button.setAttribute('aria-label', getMarkdownSyntaxItemLabel(item));
        if (item.id === 'bold') button.innerHTML = '<strong>B</strong>';
        else if (item.id === 'italic') button.innerHTML = '<em>I</em>';
        else if (item.id === 'strikethrough') button.innerHTML = '<del>S</del>';
        else if (item.id === 'code') button.innerHTML = ICONS.code;
        else if (item.id === 'spoiler') button.textContent = '||';
        else if (item.id === 'link') button.innerHTML = ICONS.external_link;
        else if (item.id === 'quote') button.innerHTML = ICONS.quote;
        else if (item.id === 'list') button.textContent = '–';
        else if (item.id === 'codeblock') button.textContent = '```';
        else button.textContent = item.before || item.id;
        toolbar.appendChild(button);
    }
    const moreButton = document.createElement('button');
    moreButton.type = 'button';
    moreButton.className = 'markdown-selection-toolbar-button markdown-selection-toolbar-more';
    moreButton.dataset.syntax = '__more__';
    moreButton.title = t('editor.syntax_list_title');
    moreButton.setAttribute('aria-label', t('editor.syntax_list_title'));
    moreButton.textContent = '…';
    toolbar.appendChild(moreButton);

    toolbar.addEventListener('mousedown', (event) => event.preventDefault());
    toolbar.addEventListener('click', (event) => {
        const button = event.target.closest('button');
        if (!button || !markdownSelectionToolbarEditor) return;
        const syntaxId = button.dataset.syntax;
        if (syntaxId === '__more__') {
            toggleMarkdownSyntaxPanel();
            return;
        }
        hideMarkdownSyntaxPanel();
        applyMarkdownSyntax(markdownSelectionToolbarEditor, syntaxId);
    });
    document.body.appendChild(toolbar);
    markdownSelectionToolbar = toolbar;
    return toolbar;
}

function ensureMarkdownSyntaxPanel() {
    if (markdownSyntaxPanel) return markdownSyntaxPanel;
    const panel = document.createElement('div');
    panel.className = 'markdown-syntax-panel';
    panel.hidden = true;
    const title = document.createElement('div');
    title.className = 'markdown-syntax-panel-title';
    title.textContent = t('editor.syntax_list_title');
    panel.appendChild(title);
    const list = document.createElement('div');
    list.className = 'markdown-syntax-list';
    for (const item of MARKDOWN_SYNTAX_ITEMS) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'markdown-syntax-item';
        button.dataset.syntax = item.id;
        const example = document.createElement('code');
        example.className = 'markdown-syntax-example';
        example.textContent = item.example;
        const description = document.createElement('span');
        description.className = 'markdown-syntax-description';
        description.textContent = getMarkdownSyntaxItemLabel(item);
        button.appendChild(example);
        button.appendChild(description);
        list.appendChild(button);
    }
    panel.appendChild(list);
    panel.addEventListener('mousedown', (event) => event.preventDefault());
    panel.addEventListener('click', (event) => {
        const button = event.target.closest('button');
        if (!button || !markdownSelectionToolbarEditor) return;
        hideMarkdownSyntaxPanel();
        applyMarkdownSyntax(markdownSelectionToolbarEditor, button.dataset.syntax);
    });
    document.body.appendChild(panel);
    markdownSyntaxPanel = panel;
    return panel;
}

export function hideMarkdownSelectionToolbar() {
    if (markdownSelectionToolbarTimer) {
        window.clearTimeout(markdownSelectionToolbarTimer);
        markdownSelectionToolbarTimer = null;
    }
    hideMarkdownSyntaxPanel();
    if (markdownSelectionToolbar) markdownSelectionToolbar.hidden = true;
    markdownSelectionToolbarEditor = null;
}

function hideMarkdownSyntaxPanel() {
    if (markdownSyntaxPanel) markdownSyntaxPanel.hidden = true;
}

function toggleMarkdownSyntaxPanel() {
    const panel = ensureMarkdownSyntaxPanel();
    const toolbar = ensureMarkdownSelectionToolbar();
    if (!panel.hidden) {
        panel.hidden = true;
        return;
    }
    panel.hidden = false;
    const toolbarRect = toolbar.getBoundingClientRect();
    const panelWidth = Math.min(320, window.innerWidth - 16);
    let left = Math.max(8, Math.min(toolbarRect.left, window.innerWidth - panelWidth - 8));
    let top = toolbarRect.bottom + 8;
    if (top + panel.offsetHeight > window.innerHeight - 8) {
        top = Math.max(8, toolbarRect.top - panel.offsetHeight - 8);
    }
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    panel.style.width = `${panelWidth}px`;
}

function getMarkdownEditorSelectionRect(editor) {
    if (isContentEditableEditor(editor)) {
        const selection = window.getSelection?.();
        if (!selection || selection.rangeCount === 0) return null;
        const rect = selection.getRangeAt(0).getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return null;
        return rect;
    }
    if (editor instanceof HTMLTextAreaElement) {
        const snapshot = getMarkdownEditorSelectionSnapshot(editor);
        const preview = getMarkdownEditorPreview(editor);
        const rects = getMarkdownEditorSelectionRects(preview, snapshot.start, snapshot.end);
        if (rects.length > 0) return rects[0];
        return editor.getBoundingClientRect();
    }
    return null;
}

function isMarkdownEditorField(element) {
    if (!(element instanceof HTMLElement)) return false;
    if (element.dataset.markdownContentEditor === 'true' || element.dataset.directContentEditor === 'true') return true;
    return element instanceof HTMLTextAreaElement && Boolean(element.closest('.markdown-textarea-editor'));
}

function updateMarkdownSelectionToolbar() {
    if (markdownSelectionToolbarTimer) {
        window.clearTimeout(markdownSelectionToolbarTimer);
        markdownSelectionToolbarTimer = null;
    }
    const active = document.activeElement;
    const selection = window.getSelection?.();
    const editor = isMarkdownEditorField(active) ? active : null;
    const isDirectEditor = editor ? isContentEditableEditor(editor) : false;
    const hasSelection = editor
        ? isDirectEditor
            ? selection
                && selection.rangeCount > 0
                && editor.contains(selection.anchorNode)
                && !selection.isCollapsed
                && Boolean(selection.toString().trim())
            : editor instanceof HTMLTextAreaElement
                && editor.selectionStart !== editor.selectionEnd
        : false;
    if (
        !editor
        || editor._markdownPreviewEnabled
        || editor._markdownEditorCompositionActive
        || editor._nyaitterImeComposition?.active
        || !hasSelection
    ) {
        hideMarkdownSelectionToolbar();
        return;
    }
    markdownSelectionToolbarEditor = editor;
    markdownSelectionToolbarTimer = window.setTimeout(() => {
        const rect = getMarkdownEditorSelectionRect(editor);
        if (!rect || document.activeElement !== editor) {
            hideMarkdownSelectionToolbar();
            return;
        }
        const toolbar = ensureMarkdownSelectionToolbar();
        toolbar.hidden = false;
        const toolbarWidth = toolbar.offsetWidth || 320;
        const toolbarHeight = toolbar.offsetHeight || 40;
        let left = rect.left + rect.width / 2 - toolbarWidth / 2;
        left = Math.max(8, Math.min(left, window.innerWidth - toolbarWidth - 8));
        let top = rect.top - toolbarHeight - 8;
        if (top < 8) top = rect.bottom + 8;
        toolbar.style.left = `${left}px`;
        toolbar.style.top = `${top}px`;
    }, 120);
}

function hideMarkdownSelectionToolbarOnScroll(event) {
    if (markdownSelectionToolbar && !markdownSelectionToolbar.hidden) {
        if (markdownSelectionToolbar.contains(event.target) || markdownSyntaxPanel?.contains(event.target)) return;
        hideMarkdownSelectionToolbar();
    }
}



export function toggleMarkdownSpoiler(editor) {
    if (!(editor instanceof HTMLElement)) return;
    editor.focus();
    const value = getMarkdownEditorValue(editor);
    const snapshot = getMarkdownEditorSelectionSnapshot(editor);
    const start = snapshot.start;
    const end = snapshot.end;
    const hasSelection = start !== end;
    const selection = value.slice(start, end);

    if (isContentEditableEditor(editor)) {
        if (hasSelection) {
            if (selection.startsWith('||') && selection.endsWith('||') && selection.length >= 4) {
                replaceMarkdownEditorRange(editor, selection.slice(2, -2), start, end, 'select');
            } else {
                replaceMarkdownEditorRange(editor, `||${selection}||`, start, end, 'select');
            }
        } else {
            const before = value.slice(0, start);
            const after = value.slice(start);
            if (before.endsWith('||') && after.startsWith('||')) {
                replaceMarkdownEditorRange(editor, '', start - 2, start + 2, 'end');
            } else {
                replaceMarkdownEditorRange(editor, '||||', start, start, 'end');
                setContentEditableSelection(editor, start + 2);
            }
        }
        return;
    }
    if (!(editor instanceof HTMLTextAreaElement)) return;

    if (hasSelection) {
        if (selection.startsWith('||') && selection.endsWith('||') && selection.length >= 4) {
            const inner = selection.slice(2, -2);
            editor.setRangeText(inner, start, end, 'select');
        } else {
            editor.setRangeText(`||${selection}||`, start, end, 'select');
        }
    } else {
        const before = value.slice(0, start);
        const after = value.slice(start);
        if (before.endsWith('||') && after.startsWith('||')) {
            editor.setRangeText('', start - 2, start + 2, 'end');
        } else {
            editor.setRangeText('||||', start, start, 'end');
            editor.setSelectionRange(start + 2, start + 2);
        }
    }
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}
