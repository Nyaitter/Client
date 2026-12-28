import {
    getMarkdownEditorValue,
    getMarkdownEditorSelectionSnapshot,
    setMarkdownEditorValue,
} from './editor.js';
import { getUrlCardOccurrences, resolveUrlAttachment } from './urlCard.js';
import { getUrlAttachments, urlAttachmentSource } from '../utils/urlAttachment.js';
import { escapeHTML } from '../utils/helpers.js';

const editors = new WeakMap();

function changedRange(previous, next) {
    let start = 0;
    while (start < previous.length && previous[start] === next[start]) start++;
    let oldEnd = previous.length;
    let newEnd = next.length;
    while (oldEnd > start && newEnd > start && previous[oldEnd - 1] === next[newEnd - 1]) {
        oldEnd--;
        newEnd--;
    }
    return { start, oldEnd, newEnd };
}

function movePosition(position, { start, oldEnd, newEnd }) {
    if (position <= start) return position;
    if (position >= oldEnd) return position + newEnd - oldEnd;
    return newEnd;
}

function cardPreview(url, details) {
    const hostname = details?.siteName || details?.hostname || new URL(url).hostname;
    return '<span class="url-card nui-card">'
        + `<span class="url-card-hostname">${escapeHTML(hostname)}</span>`
        + `<strong class="url-card-title">${escapeHTML(details?.title || url)}</strong>`
        + (details?.description ? `<span class="url-card-description">${escapeHTML(details.description)}</span>` : '')
        + '</span>';
}

export function renderComposerUrlAttachment(editor, card, forEditor) {
    const preview = cardPreview(card.url, editors.get(editor)?.details.get(card.url));
    if (!forEditor) return preview;
    return `<span class="markdown-attach-block markdown-url-attachment" tabindex="0" contenteditable="false" data-attach-source="${escapeHTML(card.source)}">${preview}</span>`;
}

export function setupComposerUrlAttachments(editor, openAttachSettings, { legacy = false } = {}) {
    if (editors.has(editor)) return;
    const details = new Map();
    editors.set(editor, { details });
    const plain = editor instanceof HTMLTextAreaElement;

    let source = '';
    let links = [];
    let cards = [];
    let timer;
    let revision = 0;
    let applying = false;
    let restored = true;
    let removal = null;

    function apply(changes, focus = false) {
        if (!changes.length) return;
        const selection = getMarkdownEditorSelectionSnapshot(editor);
        let next = source;
        for (const { start, end, text } of changes.sort((a, b) => b.start - a.start)) {
            next = next.slice(0, start) + text + next.slice(end);
            const change = { start, oldEnd: end, newEnd: start + text.length };
            selection.start = movePosition(selection.start, change);
            selection.end = movePosition(selection.end, change);
        }
        applying = true;
        setMarkdownEditorValue(editor, next, { focus, selection });
        applying = false;
    }

    function refreshPreviews() {
        for (const block of editor.querySelectorAll('.markdown-url-attachment')) {
            const [card] = getUrlAttachments(block.dataset.attachSource || '');
            if (card) block.innerHTML = cardPreview(card.url, details.get(card.url));
        }
    }

    async function resolve(currentRevision) {
        const pending = links.filter(link => !link.checked);
        const urls = new Set([...pending, ...cards].map(item => item.url));
        await Promise.all([...urls].map(async url => {
            if (!details.has(url)) details.set(url, await resolveUrlAttachment(url));
        }));
        if (currentRevision !== revision || !editor.isConnected || editor.closest('[inert]')
            || editor._markdownEditorCompositionActive || !(plain ? !editor.disabled && !editor.readOnly : editor.isContentEditable)
            || source !== getMarkdownEditorValue(editor)) return;
        refreshPreviews();
        const changes = [];
        const insertions = new Map();
        for (const link of pending) {
            link.checked = true;
            if (!details.get(link.url)) continue;
            const text = urlAttachmentSource(link.url);
            if (link.card) {
                if (link.card.source !== text) changes.push({ ...link.card, text });
            } else {
                const lineBreak = source.indexOf('\n', link.end);
                const start = lineBreak < 0 ? source.length : lineBreak;
                const batch = insertions.get(start) || [];
                batch.push(text);
                insertions.set(start, batch);
            }
        }
        for (const [start, batch] of insertions) {
            changes.push({ start, end: start, text: '\n' + batch.join('\n') });
        }
        apply(changes);
    }

    function sync(delay = 575) {
        clearTimeout(timer);
        const restoringDraft = editor.dataset.composerDraftRestored === 'true';
        delete editor.dataset.composerDraftRestored;
        const next = getMarkdownEditorValue(editor);
        if (removal && next !== removal.before.source && next !== removal.after.source) removal = null;
        const change = changedRange(source, next);
        const nextCards = getUrlAttachments(next);
        const nextLinks = getUrlCardOccurrences(next);
        const matched = new Set();
        for (const link of nextLinks) {
            const old = links.find(candidate => {
                if (matched.has(candidate)) return false;
                const start = candidate.start >= change.oldEnd && candidate.start >= change.start
                    ? candidate.start + change.newEnd - change.oldEnd : Math.min(candidate.start, change.start);
                const end = movePosition(candidate.end, change);
                return start < link.end && end > link.start;
            });
            if (!old) continue;
            matched.add(old);
            link.checked = old.url === link.url && old.checked;
            if (old.card) {
                const position = old.card.start >= change.oldEnd
                    ? old.card.start + change.newEnd - change.oldEnd : old.card.start;
                link.card = nextCards.find(card => card.start === position);
                if (!link.card) link.checked = true;
            }
        }
        let lineStart = 0;
        let lineEnd = 0;
        let previousCard = null;
        for (const card of nextCards) {
            if (previousCard?.end !== card.start - 1) {
                lineEnd = card.start - 1;
                lineStart = next.lastIndexOf('\n', lineEnd - 1) + 1;
            }
            previousCard = card;
            if (!card.linked || nextLinks.some(link => link.card === card)) continue;
            const link = nextLinks.find(link => !link.card && link.url === card.url
                && link.start >= lineStart && link.end <= lineEnd);
            if (link) {
                link.card = card;
                link.checked = true;
            }
        }
        if (restoringDraft || (legacy && restored)) {
            for (const link of nextLinks) link.checked = true;
        }
        const detach = links.filter(link => !matched.has(link) && link.card && !applying)
            .map(({ card }) => {
                const start = card.start >= change.oldEnd
                    ? card.start + change.newEnd - change.oldEnd : card.start;
                return nextCards.find(item => item.start === start && item.source === card.source);
            })
            .filter(card => card && !nextLinks.some(link => link.card === card))
            .map(card => ({ ...card, text: urlAttachmentSource(card.url, false) }));
        restored = false;
        source = next;
        links = nextLinks;
        cards = nextCards;
        revision++;
        if (detach.length) apply(detach);
        clearTimeout(timer);
        const currentRevision = revision;
        timer = setTimeout(() => void resolve(currentRevision), delay);
    }

    function removeCard(card, focus = false) {
        if (!card) return;
        const before = { source, selection: getMarkdownEditorSelectionSnapshot(editor) };
        const after = source[card.end] === '\n';
        apply([{
            start: !after && source[card.start - 1] === '\n' ? card.start - 1 : card.start,
            end: after ? card.end + 1 : card.end,
            text: '',
        }], focus);
        removal = { before, after: { source, selection: getMarkdownEditorSelectionSnapshot(editor) } };
    }

    function restoreRemoval(event, redo) {
        if (!removal || event.defaultPrevented || event.isComposing) return;
        const from = redo ? removal.before : removal.after;
        const to = redo ? removal.after : removal.before;
        if (source !== from.source) return;
        event.preventDefault();
        setMarkdownEditorValue(editor, to.source, { focus: true, selection: to.selection });
    }

    function cardAtBlock(block) {
        const blocks = [...editor.querySelectorAll('.markdown-url-attachment')];
        return cards[blocks.indexOf(block)];
    }

    function removeAtCaret(event) {
        if (event.isComposing || event.defaultPrevented || !(plain ? !editor.disabled && !editor.readOnly : editor.isContentEditable)) return;
        const focused = event.target.closest?.('.markdown-url-attachment');
        const { start, end } = getMarkdownEditorSelectionSnapshot(editor);
        const card = focused ? cardAtBlock(focused) : cards.find(card =>
            (start === card.start && end === card.end)
            || (start === end && (start === card.end || (start === card.end + 1 && source[card.end] === '\n'))));
        if (!card) return;
        event.preventDefault();
        removeCard(card, true);
    }

    let pasted = false;
    editor.addEventListener('paste', () => {
        pasted = true;
        queueMicrotask(() => { pasted = false; });
    }, true);
    editor.addEventListener('input', () => sync(pasted ? 180 : 575));
    editor.addEventListener('compositionend', () => sync());
    editor.addEventListener('keydown', event => {
        if ((event.ctrlKey || event.metaKey) && !event.altKey) {
            const key = event.key.toLowerCase();
            if (key === 'z' || key === 'y') restoreRemoval(event, key === 'y' || event.shiftKey);
        }
        if (event.key === 'Backspace') removeAtCaret(event);
    }, true);
    editor.addEventListener('beforeinput', event => {
        if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
            restoreRemoval(event, event.inputType === 'historyRedo');
        }
        if (event.inputType === 'deleteContentBackward') removeAtCaret(event);
    }, true);
    function showMenu(block) {
        openAttachSettings(block, { onRemove: () => removeCard(cardAtBlock(block), true) });
    }
    editor.addEventListener('contextmenu', event => {
        const block = event.target.closest?.('.markdown-url-attachment');
        if (!block || !editor.isContentEditable) return;
        event.preventDefault();
        // タッチの長押しはホールド移動に使う。マウスの右クリックだけ設定を開く。
        if (block._attachHoldPending || block._attachHoldActivated) return;
        if (event.pointerType === 'touch' || event.pointerType === 'pen') return;
        showMenu(block);
    });
    editor.addEventListener('nyaitter-attach-action', event => {
        const block = event.detail.block;
        if (block.matches('.markdown-url-attachment')) showMenu(block);
    });
    sync();
    if (!plain && cards.length) {
        setMarkdownEditorValue(editor, source, { selection: getMarkdownEditorSelectionSnapshot(editor) });
    }
}
