// DOM builders for MCS Message thread list items and timeline rows.
// Layout is driven by plain markup + delegated events on the container.

import { t } from '../../i18n.js';
import { createLoadingIndicator } from '../../../utils/loadingIndicator.js';
import { ICONS } from '../../../icons.js';
import '../../../iconsExtra.js';
import { renderDmRoomAvatar } from './roomAvatar.js';
import { isCustomReaction, reactionSignature } from './reactions.js';
import { resolveEmojiImage } from '../../emojiAssets.js';
import { getEmoji } from '../../nyarkdown.js';
import { svgEmojiAttr } from '../../../utils/helpers.js';
import {
    escapeHTML,
    escapeAttr,
    truncate,
    attachmentKind,
    formatBytes,
    isSafeLinkHref,
    sanitizeMediaUrl,
} from './util.js';

export function threadItemClass(vm) {
    return [
        'mcs-thread-item',
        vm.unread > 0 ? 'is-unread' : '',
        vm.active ? 'is-active' : '',
        vm.pending ? 'is-pending' : '',
        vm.typingText ? 'is-typing' : '',
    ].filter(Boolean).join(' ');
}

export function threadItemInner(vm) {
    const title = escapeHTML(vm.title || t('dm.fallback_title'));
    const preview = `<span class="mcs-thread-preview" data-role="preview">${escapeHTML(vm.preview || t('dm.new_message_received'))}</span>`;
    const avatar = renderDmRoomAvatar(vm.avatar);
    const badge = vm.unread > 0
        ? `<span class="mcs-thread-badge" aria-hidden="true">${vm.unread > 99 ? '99+' : vm.unread}</span>`
        : '';
    const requestTag = vm.showRequestTag
        ? `<span class="mcs-thread-tag">${escapeHTML(t('dm.tab_requests'))}</span>`
        : '';
    const pin = vm.pinned
        ? `<span class="mcs-thread-pin" aria-hidden="true">${ICONS.pin}</span>`
        : '';
    const time = vm.timeText ? `<time class="mcs-thread-time">${escapeHTML(vm.timeText)}</time>` : '';
    const typing = vm.typingText
        ? `<span class="mcs-thread-typing" data-role="typing">${escapeHTML(vm.typingText)}</span>`
        : '';
    return `<span class="mcs-thread-avatar${vm.isGroup ? ' is-group' : ''}">${avatar}</span>
        <span class="mcs-thread-main">
            <span class="mcs-thread-top">
                <span class="mcs-thread-title">${title}</span>
                ${requestTag}
                <span class="mcs-thread-meta">${pin}${time}</span>
            </span>
            <span class="mcs-thread-preview-row">${typing || preview}${badge}</span>
        </span>
        <button type="button" class="mcs-icon-button mcs-thread-manage" data-msg-room-menu data-dm-id="${escapeAttr(vm.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="${escapeAttr(t('dm.manage'))}" title="${escapeAttr(t('dm.manage'))}">${ICONS.more}</button>`;
}

export function createThreadItem(vm, { onActivate = null } = {}) {
    const node = document.createElement('article');
    node.className = threadItemClass(vm);
    node.dataset.key = vm.key;
    node.dataset.dmId = String(vm.id);
    node.dataset.sig = vm.sig || '';
    node.setAttribute('data-action', 'open-dm');
    node.setAttribute('role', 'button');
    node.tabIndex = 0;
    node.setAttribute('aria-label', `${vm.title || t('dm.fallback_title')}${vm.unread > 0 ? ` · ${t('mcsmsg.unread_count', { count: vm.unread })}` : ''}`);
    node.innerHTML = threadItemInner(vm);
    if (onActivate) {
        node.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onActivate(vm);
            }
        });
    }
    return node;
}

export function updateThreadItem(node, vm) {
    node.className = threadItemClass(vm);
    node.dataset.sig = vm.sig || '';
    node.setAttribute('aria-label', `${vm.title || t('dm.fallback_title')}${vm.unread > 0 ? ` · ${t('mcsmsg.unread_count', { count: vm.unread })}` : ''}`);
    node.innerHTML = threadItemInner(vm);
}

// ---- message rows ---------------------------------------------------------

function replyQuoteHTML(reply) {
    if (!reply) return '';
    const name = escapeHTML(reply.name || t('dm.unknown_name'));
    const snippet = escapeHTML(reply.snippet || t('dm.message_fallback'));
    return `<button type="button" class="mcs-msg-reply" data-msg-action="jump" data-target-id="${escapeAttr(reply.targetId)}" title="${escapeAttr(t('dm.jump_to_original'))}">
        <span class="mcs-msg-reply-name">${name}</span>
        <span class="mcs-msg-reply-text">${snippet}</span>
    </button>`;
}

let reactionSvgReady = false;
function reactionEmojiHTML(value) {
    const image = resolveEmojiImage(value);
    if (image) {
        if (image.format === 'svg' && !reactionSvgReady) {
            reactionSvgReady = true;
            void import('../../svgEmoji.js').catch(() => { reactionSvgReady = false; });
        }
        return `<img src="${escapeAttr(image.url)}" alt=""${svgEmojiAttr(image.format)} loading="lazy">`;
    }
    // Existing Hub resolution requests and rehydrates only the referenced set.
    if (/^_[A-Za-z0-9_-]{1,40}:[A-Za-z0-9_-]{1,40}_$/.test(value)) return getEmoji(escapeHTML(value));
    return escapeHTML(value);
}

export function messageReactionsHTML(list, meId) {
    if (list.length === 0) return '';
    const viewerId = Number(meId);
    return `<div class="mcs-msg-reactions">${list.map(({ emoji, users }) => {
        const mine = users.includes(viewerId);
        const label = mine
            ? t('mcsmsg.reaction_remove', { emoji })
            : t('mcsmsg.reaction_add', { emoji });
        const content = `<span class="mcs-msg-reaction-emoji">${reactionEmojiHTML(emoji)}</span><span class="mcs-msg-reaction-count">${users.length}</span>`;
        if (!mine && !isCustomReaction(emoji)) return `<span class="mcs-msg-reaction is-legacy" data-emoji="${escapeAttr(emoji)}">${content}</span>`;
        return `<button type="button" class="mcs-msg-reaction${mine ? ' is-mine' : ''}" data-msg-action="reaction-toggle" data-emoji="${escapeAttr(emoji)}" aria-label="${escapeAttr(label)}" aria-pressed="${mine ? 'true' : 'false'}">${content}</button>`;
    }).join('')}</div>`;
}

function linkPreviewHTML(preview) {
    if (!preview?.href || !/^https?:\/\//i.test(String(preview.href)) || !isSafeLinkHref(preview.href)) return '';
    const host = escapeHTML(preview.host || '');
    const path = escapeHTML(truncate(preview.path || '', 60));
    return `<a class="mcs-msg-linkpreview" href="${escapeAttr(preview.href)}" target="_blank" rel="noopener noreferrer nofollow">
        <span class="mcs-msg-linkpreview-host">${host}</span>
        <span class="mcs-msg-linkpreview-path">${path || escapeHTML(preview.href)}</span>
    </a>`;
}

function attachmentsHTML(vm, ctx) {
    if (!Array.isArray(vm.attachments) || vm.attachments.length === 0) return '';
    const items = vm.attachments.map((attachment) => {
        const id = escapeAttr(attachment.id);
        const rawName = String(attachment.name || t('post.attachment_fallback'));
        const name = escapeHTML(rawName);
        const kind = attachment.kind;
        const url = sanitizeMediaUrl(attachment.url || '');
        let media = '';
        if (kind === 'image') {
            if (url) {
                media = `<button type="button" class="mcs-msg-att-image" data-msg-action="lightbox" data-att-id="${id}" aria-label="${escapeAttr(rawName)}">
                    <img src="${escapeAttr(url)}" alt="${escapeAttr(attachment.name || '')}" loading="lazy" decoding="async">
                </button>`;
            } else if (attachment.state === 'loading') {
                media = `<div class="mcs-msg-att-placeholder">${createLoadingIndicator(true).outerHTML}</div>`;
            } else {
                media = `<button type="button" class="mcs-msg-att-load" data-msg-action="load-image" data-att-id="${id}">${ICONS.preview || ICONS.attachment}<span>${escapeHTML(t('mcsmsg.show_image'))}</span></button>`;
            }
        } else if (kind === 'video' || kind === 'audio') {
            if (url) {
                media = kind === 'video'
                    ? `<div class="attachment-item-video mcs-msg-att-video-wrap"><video class="mcs-msg-att-video" src="${escapeAttr(url)}" controls playsinline preload="metadata" aria-label="${escapeAttr(rawName)}"></video><button type="button" class="attachment-video-enlarge" data-media-control data-msg-action="open-video" data-att-id="${id}" aria-label="${escapeAttr(t('video.enlarge'))}" title="${escapeAttr(t('video.enlarge'))}">${ICONS.callExpand}</button></div>`
                    : `<audio class="mcs-msg-att-audio" src="${escapeAttr(url)}" controls preload="metadata"></audio>`;
            } else if (attachment.state === 'loading') {
                media = `<div class="mcs-msg-att-placeholder">${createLoadingIndicator(true).outerHTML}</div>`;
            } else {
                media = `<button type="button" class="mcs-msg-att-load" data-msg-action="load-media" data-att-id="${id}" data-kind="${kind}">${ICONS.preview || ICONS.attachment}<span>${escapeHTML(t('dm.attachment_load'))}</span></button>`;
            }
        }
        const download = `<button type="button" class="mcs-msg-att-file" data-msg-action="download-attachment" data-att-id="${id}" data-name="${escapeAttr(attachment.name || '')}">
            ${ICONS.download}<span class="mcs-msg-att-name">${name}</span>${attachment.sizeText ? `<span class="mcs-msg-att-size">${escapeHTML(attachment.sizeText)}</span>` : ''}
        </button>`;
        return `<div class="mcs-msg-att" data-att-id="${id}" data-kind="${kind}">${media}${download}</div>`;
    }).join('');
    return `<div class="mcs-msg-attachments">${items}</div>`;
}

export function rowSignature(vm) {
    return [
        vm.key,
        vm.isGroupStart ? 1 : 0,
        vm.isGroupEnd ? 1 : 0,
        vm.isDayStart ? 1 : 0,
        vm.isHighlight ? 1 : 0,
        vm.isSearchHit ? 1 : 0,
        vm.isEditing ? 1 : 0,
        vm.text == null ? '' : vm.text,
        vm.decryptFailed ? 'x' : '',
        vm.deleted ? 'd' : '',
        vm.edited ? 'e' : '',
        vm.status || '',
        reactionSignature(vm.reactions),
        vm.readCount,
        vm.showRead ? 1 : 0,
        vm.reply ? `${vm.reply.targetId}:${vm.reply.name}:${vm.reply.snippet}` : '',
        vm.linkPreview ? `${vm.linkPreview.host}:${vm.linkPreview.href}` : '',
        vm.attachments.map((a) => `${a.id}:${a.state}:${a.url || ''}`).join('|'),
        vm.timeText,
        vm.dayLabel,
        vm.authorName,
        vm.avatarUrl,
    ].join('\u0001');
}

export function messageRowClass(vm) {
    return [
        'mcs-msg-row',
        vm.system ? 'is-system' : (vm.own ? 'is-own' : 'is-received'),
        vm.isGroupStart ? 'is-group-start' : 'is-grouped',
        vm.isGroupEnd ? 'is-group-end' : '',
        vm.isDayStart ? 'is-day-start' : '',
        vm.isHighlight ? 'is-highlight' : '',
        vm.isSearchHit ? 'is-search-hit' : '',
        vm.isEditing ? 'is-editing' : '',
        vm.deleted ? 'is-deleted' : '',
        vm.pending ? 'is-pending' : '',
        vm.failed ? 'is-failed' : '',
        vm.typingPreview ? 'is-typing-preview' : '',
    ].filter(Boolean).join(' ');
}

export function messageRowInner(vm, ctx) {
    const daySeparator = vm.isDayStart && !vm.system && vm.dayLabel
        ? `<div class="mcs-msg-day" role="separator"><span>${escapeHTML(vm.dayLabel)}</span></div>`
        : '';
    if (vm.system) {
        let html = '';
        if (vm.text) {
            try {
                html = ctx.markdown(vm.text);
            } catch (_) {
                html = escapeHTML(vm.text);
            }
            if (typeof html !== 'string') html = escapeHTML(vm.text);
        }
        return `${daySeparator}<div class="mcs-msg-system">${html}</div>`;
    }
    if (vm.isEditing) {
        return `${daySeparator}<div class="mcs-msg-editbox">
            <textarea class="mcs-msg-editinput" data-role="edit-input" rows="2" maxlength="${ctx.maxLength}">${escapeHTML(vm.text || '')}</textarea>
            <div class="mcs-msg-editactions">
                <button type="button" class="mcs-btn mcs-btn-secondary mcs-btn-sm nui-button-secondary" data-msg-action="edit-cancel">${escapeHTML(t('common.cancel'))}</button>
                <button type="button" class="mcs-btn mcs-btn-primary mcs-btn-sm nui-button" data-msg-action="edit-save">${escapeHTML(t('common.save'))}</button>
            </div>
        </div>`;
    }

    const profileHref = `#profile/${escapeAttr(encodeURIComponent(String(vm.authorId ?? '')))}`;
    const avatarSrc = vm.avatarUrl ? sanitizeMediaUrl(vm.avatarUrl) : '';
    const avatar = vm.own ? '' : (vm.showAvatar
        ? `<a class="mcs-msg-avatar" href="${profileHref}" tabindex="-1" aria-hidden="true">${avatarSrc
            ? `<img data-user-avatar src="${escapeAttr(avatarSrc)}" alt="" loading="lazy" decoding="async">`
            : `<span>${escapeHTML(vm.authorInitial)}</span>`}</a>`
        : '<span class="mcs-msg-avatar is-empty" aria-hidden="true"></span>');

    const authorLine = vm.isGroupStart
        ? `<div class="mcs-msg-authorline">
            <a class="mcs-msg-author" href="${profileHref}">${escapeHTML(vm.authorName)}</a>
            ${vm.typingPreview ? '' : `<time class="mcs-msg-time">${escapeHTML(vm.timeText)}</time>`}
          </div>`
        : '';

    let textHTML = '';
    if (vm.typingPreview) {
        // The unsent fragment is plain text, not executable markdown or media.
        textHTML = `<span data-role="typing-text">${escapeHTML(vm.text)}</span><svg class="mcs-msg-typing-dots" viewBox="0 0 20 8" aria-hidden="true" focusable="false"><circle cx="3" cy="4" r="2.4"/><circle cx="10" cy="4" r="2.4"/><circle cx="17" cy="4" r="2.4"/></svg>`;
    } else if (vm.deleted) {
        textHTML = `<span class="mcs-msg-deleted">${escapeHTML(t('mcsmsg.deleted_message'))}</span>`;
    } else if (vm.text == null) {
        textHTML = vm.decryptFailed
            ? `<span class="mcs-msg-decryptfail"><span class="mcs-msg-decryptfail-text">${escapeHTML(t('dm.key_code.encrypted_unavailable'))}</span><button type="button" class="mcs-msg-retry" data-msg-action="retry-decrypt">${escapeHTML(t('common.retry'))}</button></span>`
            : `<span class="mcs-msg-decrypting">${createLoadingIndicator(true).outerHTML}</span>`;
    } else if (vm.text) {
        let html;
        try {
            html = ctx.markdown(vm.text, vm);
        } catch (_) {
            html = escapeHTML(vm.text);
        }
        textHTML = typeof html === 'string' ? html : escapeHTML(vm.text);
    }
    const edited = vm.edited && !vm.deleted
        ? `<span class="mcs-msg-edited">${escapeHTML(t('mcsmsg.edited'))}</span>`
        : '';
    const status = vm.own && !vm.deleted
        ? (vm.failed
            ? `<button type="button" class="mcs-msg-retry" data-msg-action="retry">${escapeHTML(t('mcsmsg.retry'))}</button>`
            : vm.pending
                ? `<span class="mcs-msg-status is-pending">${escapeHTML(t('mcsmsg.sending'))}</span>`
                : (vm.showRead ? `<span class="mcs-msg-status is-read">${escapeHTML(t('dm.read_status'))}</span>` : ''))
        : '';
    const footnote = `${status}${edited}` ? `<div class="mcs-msg-foot">${status}${edited}</div>` : '';
    const bubble = `<div class="mcs-msg-bubble">
        ${replyQuoteHTML(vm.reply)}
        ${textHTML ? `<div class="mcs-msg-text">${textHTML}</div>` : ''}
        ${linkPreviewHTML(vm.linkPreview)}
        ${attachmentsHTML(vm, ctx)}
    </div>`;
    const reactionStrip = messageReactionsHTML(vm.reactions, ctx?.meId);
    const moreButton = vm.typingPreview ? '' : `<button type="button" class="mcs-icon-button mcs-msg-more" data-msg-action="menu" aria-haspopup="menu" aria-expanded="false" aria-label="${escapeAttr(t('dm.message_menu'))}" title="${escapeAttr(t('dm.message_menu'))}">${ICONS.more}</button>`;
    // 自分のメッセージ: `…` は吹き出し本体と同じ行（own-line）に置き、
    // 既読やリアクションを含む列の中心に引っ張られないようにする。
    const ownContent = `<div class="mcs-msg-own-line">
            ${moreButton}
            <div class="mcs-msg-bubble-wrap">
                ${bubble}
            </div>
        </div>
        ${reactionStrip}
        ${footnote}`;
    const receivedContent = `${avatar}
        <div class="mcs-msg-body">
            ${authorLine}
            <div class="mcs-msg-received-line">
                ${bubble}
                ${moreButton}
            </div>
            ${reactionStrip}
            ${footnote}
        </div>`;
    return `${daySeparator}<div class="mcs-msg-row-inner">${vm.own ? ownContent : receivedContent}</div>`;
}

export function createMessageRow(vm, ctx) {
    const node = document.createElement('article');
    node.className = messageRowClass(vm);
    node.dataset.key = vm.key;
    node.dataset.msgId = String(vm.id);
    node.dataset.sig = vm.sig;
    node.innerHTML = messageRowInner(vm, ctx);
    return node;
}

export function updateMessageRow(node, vm, ctx) {
    node.className = messageRowClass(vm);
    node.dataset.msgId = String(vm.id);
    node.dataset.sig = vm.sig;
    const html = messageRowInner(vm, ctx);
    const previews = node.querySelectorAll('.mcs-msg-att-video-wrap > .attachment-video-placeholder');
    if (!previews.length) {
        node.innerHTML = html;
        return;
    }
    const template = document.createElement('template');
    template.innerHTML = html;
    // Keep the live preview's original slot while unrelated row fields change.
    for (const placeholder of previews) {
        const wrap = placeholder.parentElement;
        const id = wrap.parentElement.dataset.attId;
        const replacement = [...template.content.querySelectorAll('.mcs-msg-att-video-wrap')]
            .find(candidate => candidate.parentElement.dataset.attId === id);
        if (replacement?.querySelector('video')?.getAttribute('src')
            === placeholder.dataset.previewSrc) replacement.replaceWith(wrap);
    }
    node.replaceChildren(template.content);
}

// Same bubble markup as received messages, but no persisted message ID or actions.
export function createTypingMessageRow(vm, ctx) {
    const node = document.createElement('article');
    node.className = messageRowClass(vm);
    node.setAttribute('data-debug-private', '');
    node.innerHTML = messageRowInner(vm, ctx);
    return node;
}

// ---- composer / privacy shared markup --------------------------------------

export function attachmentPreviewItem(file, url, index) {
    const kind = attachmentKind({ type: file.type });
    const name = escapeHTML(truncate(file.name || t('post.attachment_fallback'), 40));
    const size = escapeHTML(formatBytes(file.size));
    const thumbUrl = sanitizeMediaUrl(url || '');
    const thumb = kind === 'image' && thumbUrl
        ? `<img src="${escapeAttr(thumbUrl)}" alt="" loading="lazy">`
        : (kind === 'video' && thumbUrl
            ? `<video src="${escapeAttr(thumbUrl)}" muted playsinline preload="metadata"></video>`
            : `<span class="mcs-msg-attach-icon">${kind === 'audio' ? ICONS.preview : ICONS.attachment}</span>`);
    return `<div class="mcs-msg-attach" data-index="${index}">
        <span class="mcs-msg-attach-thumb">${thumb}</span>
        <span class="mcs-msg-attach-meta">
            <span class="mcs-msg-attach-name">${name}</span>
            <span class="mcs-msg-attach-size">${size}</span>
        </span>
        <button type="button" class="mcs-icon-button mcs-msg-attach-remove" data-msg-action="remove-attachment" aria-label="${escapeAttr(t('common.close'))}">${ICONS.close}</button>
    </div>`;
}

export function reactionPickerInner(activeEmojis, suggestions = []) {
    const active = new Set(Array.isArray(activeEmojis) ? activeEmojis.filter((item) => typeof item === 'string') : []);
    return suggestions.filter(isCustomReaction).slice(0, 6).map((emoji) => (
        `<button type="button" class="mcs-msg-emoji-btn${active.has(emoji) ? ' is-mine' : ''}" data-msg-action="reaction-toggle" data-emoji="${escapeAttr(emoji)}" aria-label="${escapeAttr(emoji)}" aria-pressed="${active.has(emoji) ? 'true' : 'false'}"><span class="mcs-msg-reaction-emoji">${reactionEmojiHTML(emoji)}</span></button>`
    )).join('') + `<button type="button" class="mcs-msg-emoji-btn mcs-msg-emoji-more" data-msg-action="reaction-picker" aria-label="${escapeAttr(t('dm.emoji_select_title'))}" title="${escapeAttr(t('dm.emoji_select_title'))}">${ICONS.plus}</button>`;
}
