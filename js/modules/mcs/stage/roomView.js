// Stage room DOM. Reuses stable tile elements per participant (keyed), a
// virtualized listener list, keyed chat log and one generic sheet layer.
// No innerHTML rebuild of the whole room on roster changes.

import { t } from '../../i18n.js';
import { ICONS } from '../../../icons.js';
import { escapeHTML, getUserDisplayId } from '../../../utils/helpers.js';
import { getUserIconUrl } from '../../../utils/userAvatar.js';
import { rankAvatarAttributes } from '../../rankAvatarIntegration.js';
import { createVirtualList } from './virtual.js';
import { pickMainTile, canModerate, viewerCount, isRestrictedGuest } from './roomModel.js';
import { permissionsFor, roleLabelKey } from './roles.js';
import { bufferToJitterMs, presetLabel } from './settings.js';
import { changeVolume, preferenceButton, trapFocus, volumeControl } from '../call/controls.js';
import '../../../iconsExtra.js';

export const REACTIONS = ['👏', '❤️', '😂', '😮', '🔥', '🎉'];
const MAX_FLOATS = 30;

const initial = (name) => escapeHTML(Array.from(String(name || '?').trim() || '?')[0]);

function avatarMarkup(entry, extra = '') {
    const id = entry?.user_id ?? entry?.id;
    const name = entry?.name || '';
    const image = id != null && !String(id).startsWith('guest:') && !entry?.guest
        ? `<img data-user-avatar ${rankAvatarAttributes({ ...entry, id })} src="${escapeHTML(getUserIconUrl({ ...entry, id }))}" alt="" loading="lazy">`
        : initial(name);
    return `<span class="mcs-avatar ${extra}" aria-hidden="true">${image}</span>`;
}

function displayName(entry) {
    if (!entry) return '';
    if (entry.guest) return entry.name || t('stage.role_guest');
    return `@${entry.name || t('call.participant_fallback')}`;
}

function clockOf(iso) {
    const date = iso ? new Date(iso) : new Date();
    if (Number.isNaN(date.getTime())) return '';
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function isEmojiOnly(text) {
    const value = String(text || '').trim();
    if (!value || value.length > 16) return false;
    return /^[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f\s]+$/u.test(value) && /\p{Extended_Pictographic}/u.test(value);
}

export function createRoomView({ container, stageId, settings, onAction = () => {} }) {
    const root = document.createElement('section');
    root.className = 'mcs-stage-room';
    root.dataset.stageId = String(stageId);
    root.dataset.chatOpen = 'false';
    root.dataset.listenersOpen = 'true';
    root.dataset.phase = 'joining';
    root.innerHTML = `
        <header class="mcs-stage-top">
            <button type="button" class="mcs-icon-button mcs-stage-back" data-stage-action="minimize" aria-label="${t('call.minimize')}" title="${t('call.minimize')}">${ICONS.back}</button>
            <div class="mcs-stage-heading">
                <h1 class="mcs-stage-heading-title" data-stage-title></h1>
                <div class="mcs-stage-heading-meta">
                    <span class="mcs-stage-state" data-stage-state></span>
                    <span class="mcs-stage-count" data-stage-count></span>
                    <span class="mcs-stage-conn" data-stage-conn hidden><span class="mcs-stage-conn-dot" aria-hidden="true"></span><span data-stage-conn-text></span></span>
                </div>
            </div>
            <div class="mcs-stage-top-actions">
                <button type="button" class="mcs-stage-preset" data-stage-preset hidden data-stage-action="open-settings"></button>
            </div>
        </header>
        <div class="mcs-stage-notices" data-stage-notices>
            <button type="button" class="mcs-stage-hands" data-stage-hands data-stage-action="open-manage" aria-live="polite" hidden></button>
            <p class="mcs-stage-status" data-stage-status role="status" aria-live="polite"></p>
            <div class="mcs-stage-retry" data-stage-retry hidden><button type="button" class="mcs-btn mcs-btn-secondary" data-stage-action="retry-join">${t('common.retry')}</button></div>
            <div class="mcs-stage-playback" data-stage-playback hidden><button type="button" class="mcs-btn mcs-btn-primary" data-stage-action="resume-audio">${t('callview.tool_play_audio')}</button></div>
        </div>
        <section class="mcs-stage-waiting" data-stage-waiting hidden>
            <span class="mcs-stage-waiting-icon" aria-hidden="true">${ICONS.activity}</span>
            <h2>${t('callview.waiting_title')}</h2>
            <p>${t('stageroom.waiting_note')}</p>
            <button type="button" class="mcs-btn mcs-btn-secondary" data-stage-action="leave">${t('common.cancel')}</button>
        </section>
        <div class="mcs-stage-ended" data-stage-ended hidden>
            <h2 data-stage-ended-title>${t('call.stage_ended')}</h2>
            <p data-stage-ended-message></p>
            <a class="mcs-btn mcs-btn-primary" href="#stage/${encodeURIComponent(String(stageId))}">${t('stage.join_open')}</a>
        </div>
        <div class="mcs-stage-layout" data-stage-layout>
            <main class="mcs-stage-main">
                <div class="mcs-stage-hero">
                    <div class="mcs-stage-big" data-stage-big></div>
                    <aside class="mcs-stage-speakers" aria-label="${t('stageroom.speakers')}">
                        <h2 class="mcs-stage-section-title">${t('stageroom.speakers')}<span class="mcs-count" data-stage-speaker-count>0</span></h2>
                        <ul class="mcs-stage-speaker-strip" data-stage-speakers></ul>
                    </aside>
                </div>
                <section class="mcs-stage-listeners" data-stage-listeners-section>
                    <button type="button" class="mcs-stage-listeners-head" data-stage-action="toggle-listeners" aria-expanded="true">
                        <span>${t('stageroom.listeners')}</span>
                        <span class="mcs-count" data-stage-listener-count>0</span>
                        <span class="mcs-stage-listeners-chevron" aria-hidden="true">${ICONS.chevron_down}</span>
                    </button>
                    <div class="mcs-stage-listeners-body" data-stage-listeners-body></div>
                    <div class="mcs-stage-listeners-empty" data-stage-listeners-empty hidden>
                        <span class="mcs-stage-listeners-empty-icon" aria-hidden="true">${ICONS.group}</span>
                        <div class="mcs-stage-listeners-empty-copy">
                            <p class="mcs-stage-listeners-empty-title">${t('stageroom.listeners_empty')}</p>
                            <p class="mcs-stage-listeners-empty-hint">${t('stageroom.listeners_empty_hint')}</p>
                        </div>
                        <button type="button" class="mcs-btn mcs-btn-primary mcs-stage-empty-action" data-stage-action="share-stage">${ICONS.share}<span>${t('stageroom.listeners_empty_share')}</span></button>
                    </div>
                </section>
            </main>
            <div class="mcs-stage-chat-scrim" data-stage-action="close-chat" aria-hidden="true"></div>
            <aside class="mcs-stage-chat" id="mcs-stage-chat" data-stage-chat aria-label="${t('stageroom.comments')}">
                <header class="mcs-stage-chat-head">
                    <h2>${t('stageroom.comments')}</h2>
                    <button type="button" class="mcs-icon-button" data-stage-action="toggle-chat" aria-label="${t('common.close')}">${ICONS.close}</button>
                </header>
                <div class="mcs-stage-chat-content">
                    <div class="mcs-stage-chat-log" data-stage-chat-log role="log" aria-label="${t('stageroom.comments')}" tabindex="0"></div>
                    <button type="button" class="mcs-stage-chat-latest" data-stage-chat-latest data-stage-action="latest-chat" hidden></button>
                </div>
                <p class="mcs-stage-chat-note" data-stage-chat-note hidden></p>
                <form class="mcs-stage-chat-form" data-stage-chat-form>
                    <label class="mcs-sr-only" for="mcs-stage-chat-input">${t('stageroom.comment_placeholder')}</label>
                    <input id="mcs-stage-chat-input" class="nui-input" name="message" maxlength="2000" autocomplete="off" placeholder="${t('stageroom.comment_placeholder')}">
                    <button class="mcs-send" type="submit" aria-label="${t('common.send')}">${ICONS.send}</button>
                </form>
            </aside>
        </div>
        <footer class="mcs-stage-dock" data-stage-dock>
            <div class="mcs-stage-dock-inner">
                <button type="button" class="mcs-dock-btn" data-stage-action="toggle-mic" hidden>${ICONS.microphone}<span>${t('stageroom.action_mic')}</span></button>
                <button type="button" class="mcs-dock-btn" data-stage-action="toggle-camera" hidden>${ICONS.camera}<span>${t('stageroom.action_camera')}</span></button>
                <button type="button" class="mcs-dock-btn" data-stage-action="toggle-hand" hidden>${ICONS.megaphone}<span data-stage-hand-label>${t('stageroom.action_raise')}</span></button>
                <button type="button" class="mcs-dock-btn mcs-dock-secondary" data-stage-action="toggle-share" hidden>${ICONS.screenShare}<span>${t('stageroom.action_share')}</span></button>
                <button type="button" class="mcs-dock-btn" data-stage-action="toggle-chat" data-stage-chat-button aria-controls="mcs-stage-chat" aria-expanded="false">${ICONS.reply_control}<span>${t('stageroom.action_chat')}</span><span class="mcs-stage-unread" data-stage-chat-unread aria-hidden="true" hidden></span></button>
                <button type="button" class="mcs-dock-btn mcs-dock-secondary" data-stage-action="toggle-reactions">${ICONS.emoji}<span>${t('stageroom.action_react')}</span></button>
                <button type="button" class="mcs-dock-btn mcs-dock-secondary" data-stage-action="open-manage" hidden>${ICONS.shield}<span>${t('stageroom.action_manage')}</span></button>
                <button type="button" class="mcs-dock-btn" data-stage-action="open-settings">${ICONS.settings}<span>${t('stageroom.action_settings')}</span></button>
                <button type="button" class="mcs-dock-btn mcs-dock-more" data-stage-action="open-more">${ICONS.lists}<span>${t('stageroom.action_menu')}</span></button>
                <button type="button" class="mcs-dock-btn mcs-dock-leave" data-stage-action="leave">${ICONS.exit}<span>${t('stageroom.action_leave')}</span></button>
            </div>
            <div class="mcs-stage-reaction-picker" data-stage-reaction-picker hidden>
                ${REACTIONS.map((emoji) => `<button type="button" class="mcs-stage-reaction-btn" data-stage-action="react" data-emoji="${emoji}" aria-label="${emoji}">${emoji}</button>`).join('')}
            </div>
        </footer>
        <div class="mcs-stage-sink" data-stage-sink aria-hidden="true"></div>
        <div class="mcs-stage-floats" data-stage-floats aria-hidden="true"></div>
        <div class="mcs-stage-sheet" data-stage-sheet="settings" hidden>
            <div class="mcs-stage-sheet-backdrop" data-stage-action="close-sheet"></div>
            <div class="mcs-stage-sheet-card" role="dialog" aria-modal="true" aria-label="${t('stageroom.settings_title')}" tabindex="-1">
                <header class="mcs-stage-sheet-head"><h2>${t('stageroom.settings_title')}</h2><button type="button" class="mcs-icon-button" data-stage-action="close-sheet" aria-label="${t('common.close')}">${ICONS.close}</button></header>
                <div class="mcs-stage-sheet-body" data-stage-sheet-body="settings"></div>
            </div>
        </div>
        <div class="mcs-stage-sheet" data-stage-sheet="manage" hidden>
            <div class="mcs-stage-sheet-backdrop" data-stage-action="close-sheet"></div>
            <div class="mcs-stage-sheet-card" role="dialog" aria-modal="true" aria-label="${t('stageroom.manage_title')}" tabindex="-1">
                <header class="mcs-stage-sheet-head"><h2>${t('stageroom.manage_title')}</h2><button type="button" class="mcs-icon-button" data-stage-action="close-sheet" aria-label="${t('common.close')}">${ICONS.close}</button></header>
                <div class="mcs-stage-sheet-body" data-stage-sheet-body="manage"></div>
            </div>
        </div>
        <div class="mcs-stage-sheet" data-stage-sheet="person" hidden>
            <div class="mcs-stage-sheet-backdrop" data-stage-action="close-sheet"></div>
            <div class="mcs-stage-sheet-card" role="dialog" aria-modal="true" aria-label="${t('stageroom.person_title')}" tabindex="-1">
                <header class="mcs-stage-sheet-head"><h2 data-stage-sheet-name></h2><button type="button" class="mcs-icon-button" data-stage-action="close-sheet" aria-label="${t('common.close')}">${ICONS.close}</button></header>
                <div class="mcs-stage-sheet-body" data-stage-sheet-body="person"></div>
            </div>
        </div>
        <div class="mcs-stage-sheet" data-stage-sheet="more" hidden>
            <div class="mcs-stage-sheet-backdrop" data-stage-action="close-sheet"></div>
            <div class="mcs-stage-sheet-card" role="dialog" aria-modal="true" aria-label="${t('stageroom.action_more')}" tabindex="-1">
                <header class="mcs-stage-sheet-head"><h2>${t('stageroom.action_more')}</h2><button type="button" class="mcs-icon-button" data-stage-action="close-sheet" aria-label="${t('common.close')}">${ICONS.close}</button></header>
                <div class="mcs-stage-sheet-body" data-stage-sheet-body="more"></div>
            </div>
        </div>`;
    container.replaceChildren(root);

    const $ = (selector) => root.querySelector(selector);
    const els = {
        title: $('[data-stage-title]'),
        state: $('[data-stage-state]'),
        count: $('[data-stage-count]'),
        conn: $('[data-stage-conn]'),
        connText: $('[data-stage-conn-text]'),
        status: $('[data-stage-status]'),
        retry: $('[data-stage-retry]'),
        playback: $('[data-stage-playback]'),
        waiting: $('[data-stage-waiting]'),
        ended: $('[data-stage-ended]'),
        endedTitle: $('[data-stage-ended-title]'),
        endedMessage: $('[data-stage-ended-message]'),
        layout: $('[data-stage-layout]'),
        big: $('[data-stage-big]'),
        hero: $('.mcs-stage-hero'),
        speakers: $('[data-stage-speakers]'),
        speakerCount: $('[data-stage-speaker-count]'),
        listenerCount: $('[data-stage-listener-count]'),
        listenersSection: $('[data-stage-listeners-section]'),
        listenersHead: $('.mcs-stage-listeners-head'),
        listenersChevron: $('.mcs-stage-listeners-chevron'),
        listenersBody: $('[data-stage-listeners-body]'),
        listenersEmpty: $('[data-stage-listeners-empty]'),
        chatLog: $('[data-stage-chat-log]'),
        chatLatest: $('[data-stage-chat-latest]'),
        chatNote: $('[data-stage-chat-note]'),
        chatForm: $('[data-stage-chat-form]'),
        dock: $('[data-stage-dock]'),
        reactionPicker: $('[data-stage-reaction-picker]'),
        sink: $('[data-stage-sink]'),
        floats: $('[data-stage-floats]'),
        preset: $('[data-stage-preset]'),
        handLabel: $('[data-stage-hand-label]'),
    };
    let currentState = null;
    let localMedia = { audioOn: false, videoOn: false, sharing: false };
    let currentSettings = settings;
    let openSheetName = null;
    let personTarget = null;
    const personPreferences = new Map();

    // --- tiles ---------------------------------------------------------------
    const tiles = new Map(); // key -> { el, video, sig, visible, stream }
    const pendingStreams = new Map(); // key -> stream attached before the tile existed
    let lastTileState;

    const videoObserver = typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            for (const entry of entries) {
                const key = entry.target.dataset.tileKey;
                const tile = tiles.get(key);
                if (!tile) continue;
                tile.visible = entry.isIntersecting;
                applyTilePlayback(tile);
            }
        }, { root: null, rootMargin: '80px' })
        : null;

    function applyTilePlayback(tile) {
        if (!tile?.video) return;
        const shouldPlay = Boolean(tile.stream) && tile.visible !== false && !document.hidden;
        if (shouldPlay) {
            if (tile.video.paused) {
                const played = tile.video.play();
                if (played && typeof played.catch === 'function') played.catch(() => {});
            }
        } else if (!tile.video.paused) {
            tile.video.pause();
        }
    }

    function tileSignature(entry, state, { screen, isMain }) {
        const isSelf = String(entry.user_id) === String(state.selfId) && !screen;
        const muted = screen ? true : (isSelf ? !localMedia.audioOn : entry.muted);
        const camera = screen ? true : (isSelf ? localMedia.videoOn : entry.camera);
        const pinned = state.localPinnedId === String(entry.user_id) || Boolean(entry.force_pinned);
        return [entry.name, entry.guest ? 'g' : 'u', entry.role, muted, camera, entry.force_pinned, pinned, isSelf, screen ? 's' : 'u', isMain ? 'm' : 'r', entry.screen_label || '', entry.nyaitter_id || ''].join('|');
    }

    function createTile(key, data) {
        const el = document.createElement('li');
        el.className = 'mcs-stage-tile';
        el.dataset.tileKey = key;
        el.tabIndex = 0;
        el.setAttribute('role', 'button');
        el.innerHTML = `<div class="mcs-stage-tile-media">
                <video class="mcs-stage-video" muted playsinline autoplay></video>
                <span class="mcs-stage-tile-avatar" data-tile-avatar></span>
                <div class="mcs-stage-tile-badges"><span class="mcs-stage-tile-tag" data-tile-tag></span>
                    <span class="mcs-stage-tile-pin" data-tile-pin hidden>${ICONS.pin}</span></div>
            </div>
            <div class="mcs-stage-tile-bar">
                <span class="mcs-stage-tile-identity">
                    <span class="mcs-stage-tile-name" data-tile-name></span>
                    <span class="mcs-stage-tile-role" data-tile-role hidden></span>
                </span>
                <span class="mcs-stage-tile-state" data-tile-state></span>
            </div>`;
        el.querySelector('[data-tile-state]').innerHTML = tileStateMarkup(data, key);
        const video = el.querySelector('video');
        video.addEventListener('loadeddata', () => { el.dataset.hasVideo = String(video.videoWidth > 0); });
        video.addEventListener('playing', () => { el.dataset.hasVideo = String(video.videoWidth > 0); });
        const tile = { el, video, sig: '', visible: true, stream: null };
        videoObserver?.observe(el);
        // Move the video element out of the big slot cleanly when a tile is repositioned.
        tiles.set(key, tile);
        patchTile(tile, data);
        if (pendingStreams.has(key)) {
            const pending = pendingStreams.get(key);
            pendingStreams.delete(key);
            attachVideo(key, pending);
        }
        return tile;
    }

    function tileStateMarkup(data, key) {
        const label = data.muted ? t('call.mic_off') : t('stageroom.action_mic');
        const cls = `mcs-stage-tile-ctrl mcs-stage-tile-mic ${data.muted ? 'is-muted' : 'is-active'}`;
        const icon = data.muted ? ICONS.mute : ICONS.microphone;
        const mic = data.screen ? '' : data.isSelf
            ? `<button type="button" class="${cls}" data-tile-mic data-stage-action="toggle-mic" aria-pressed="${Boolean(!data.muted)}" aria-label="${escapeHTML(label)}" title="${escapeHTML(label)}">${icon}</button>`
            : `<span class="${cls}" data-tile-mic aria-hidden="true" title="${escapeHTML(label)}">${icon}</span>`;
        const moreLabel = escapeHTML(t('call.more'));
        const more = `<button type="button" class="mcs-stage-tile-ctrl mcs-stage-tile-more" data-stage-action="tile-menu" data-tile-key="${escapeHTML(key)}" aria-label="${moreLabel}" title="${moreLabel}">${ICONS.more}</button>`;
        return mic + more;
    }

    function patchTile(tile, data) {
        const { el } = tile;
        el.dataset.userId = String(data.userId);
        el.dataset.role = data.role;
        el.dataset.muted = String(data.muted);
        el.dataset.camera = String(data.camera);
        el.dataset.self = String(data.isSelf);
        el.dataset.screen = String(data.screen);
        el.dataset.pinned = String(data.pinned);
        el.dataset.speaking = String(Boolean(data.speaking));
        el.dataset.main = String(Boolean(data.isMain));
        el.setAttribute('aria-label', `${data.name}${data.screen ? ` ${t('callview.share_screen_label')}` : ''}`);
        el.querySelector('[data-tile-avatar]').innerHTML = avatarMarkup(data.entry);
        el.querySelector('[data-tile-name]').textContent = data.screen
            ? (data.label || t('callview.share_screen_label'))
            : data.name;
        const tag = el.querySelector('[data-tile-tag]');
        tag.textContent = data.screen ? t('callview.share_screen_label') : (data.role === 'host' ? t('dm.host_badge') : '');
        tag.hidden = !data.screen && data.role !== 'host';
        const roleEl = el.querySelector('[data-tile-role]');
        if (roleEl) {
            const roleText = !data.screen && data.role === 'host' ? t('dm.host_badge') : '';
            roleEl.textContent = roleText;
            roleEl.hidden = !roleText;
        }
        const pin = el.querySelector('[data-tile-pin]');
        pin.hidden = !data.pinned;
        if (data.pinned) pin.title = t('stageroom.manage_unpin');
        const mic = el.querySelector('[data-tile-mic]');
        if (mic) {
            const label = data.muted ? t('call.mic_off') : t('stageroom.action_mic');
            mic.className = `mcs-stage-tile-ctrl mcs-stage-tile-mic ${data.muted ? 'is-muted' : 'is-active'}`;
            mic.innerHTML = data.muted ? ICONS.mute : ICONS.microphone;
            mic.title = label;
            if (mic.tagName === 'BUTTON') {
                mic.setAttribute('aria-pressed', String(!data.muted));
                mic.setAttribute('aria-label', label);
            }
        }
        const more = el.querySelector('.mcs-stage-tile-more');
        if (more) more.dataset.tileKey = el.dataset.tileKey || '';
        tile.sig = data.sig;
    }

    function removeTile(key) {
        const tile = tiles.get(key);
        if (!tile) return;
        videoObserver?.unobserve(tile.el);
        try { tile.video.pause(); tile.video.srcObject = null; } catch (_) {}
        tile.el.remove();
        tiles.delete(key);
    }

    function syncTiles(state) {
        const { speakers, screens, selfId, localPinnedId } = state;
        const { audioOn, videoOn, sharing } = localMedia;
        if (lastTileState?.speakers === speakers && lastTileState?.screens === screens &&
            lastTileState?.selfId === selfId && lastTileState?.localPinnedId === localPinnedId &&
            lastTileState?.audioOn === audioOn && lastTileState?.videoOn === videoOn &&
            lastTileState?.sharing === sharing) return;
        lastTileState = { speakers, screens, selfId, localPinnedId, audioOn, videoOn, sharing };

        const main = pickMainTile(state);
        const mainKey = main ? `${main.kind === 'screen' ? 's' : 'u'}:${main.userId}` : null;
        const cameraKeys = [];
        const screenKeys = [];
        const desired = new Set();
        function syncTile(key, entry, screen) {
            desired.add(key);
            const isMain = key === mainKey;
            const data = tileDataFor(entry, state, { screen, isMain });
            let tile = tiles.get(key);
            if (!tile) tile = createTile(key, data);
            else if (tile.sig !== data.sig) patchTile(tile, data);
            if (tile.el.classList.contains('mcs-stage-tile-main') !== isMain) {
                tile.el.classList.toggle('mcs-stage-tile-main', isMain);
            }
            if (!isMain) (screen ? screenKeys : cameraKeys).push(key);
        }
        for (const entry of speakers || []) {
            const id = String(entry.user_id);
            syncTile(`u:${id}`, entry, false);
            if (screens[id]?.streamId || (id === String(selfId) && sharing)) syncTile(`s:${id}`, entry, true);
        }
        for (const key of tiles.keys()) {
            if (!desired.has(key)) removeTile(key);
        }
        const mainNode = tiles.get(mainKey)?.el;
        if (mainNode && els.big.firstElementChild !== mainNode) els.big.replaceChildren(mainNode);
        const stripOrder = cameraKeys.concat(screenKeys);
        for (let index = 0; index < stripOrder.length; index += 1) {
            const node = tiles.get(stripOrder[index]).el;
            const current = els.speakers.children[index] || null;
            if (node !== current) els.speakers.insertBefore(node, current);
        }
        for (const tile of tiles.values()) applyTilePlayback(tile);
        const empty = String(!mainNode);
        const hasStrip = String(Boolean(stripOrder.length));
        const count = String(speakers?.length || 0);
        if (els.big.dataset.empty !== empty) els.big.dataset.empty = empty;
        if (els.hero.dataset.hasStrip !== hasStrip) els.hero.dataset.hasStrip = hasStrip;
        if (els.speakerCount.textContent !== count) els.speakerCount.textContent = count;
    }

    function tileDataFor(entry, state, { screen, isMain }) {
        const userId = String(entry.user_id);
        const isSelf = userId === String(state.selfId);
        const sig = tileSignature(entry, state, { screen, isMain });
        return {
            entry, userId, role: entry.role, screen, isMain, isSelf,
            name: displayName(entry),
            label: state.screens[userId]?.label || t('callview.share_screen_label'),
            muted: screen ? true : (isSelf ? !localMedia.audioOn : entry.muted),
            camera: screen ? true : (isSelf ? localMedia.videoOn : entry.camera),
            pinned: state.localPinnedId === userId || Boolean(entry.force_pinned),
            speaking: Boolean(state.speaking?.[userId]),
            sig,
        };
    }

    function attachVideo(key, stream) {
        const videoTracks = stream ? stream.getTracks().filter((track) => track.kind === 'video') : [];
        if (!videoTracks.length) return;
        const tile = tiles.get(key);
        if (!tile) { pendingStreams.set(key, stream); return; }
        if (tile.stream === stream && tile.video.srcObject?.getVideoTracks()[0] === videoTracks[0]) return;
        tile.stream = stream;
        tile.video.srcObject = new globalThis.MediaStream(videoTracks);
        tile.video.muted = true;
        applyTilePlayback(tile);
    }

    function detachVideo(key) {
        pendingStreams.delete(key);
        const tile = tiles.get(key);
        if (!tile) return;
        tile.stream = null;
        try { tile.video.pause(); tile.video.srcObject = null; } catch (_) {}
        tile.el.dataset.hasVideo = 'false';
    }

    // --- listeners virtual list ------------------------------------------------
    const listenersList = createVirtualList({
        container: els.listenersBody,
        rowHeight: 48,
        overscan: 4,
        emptyText: t('stageroom.listeners_empty'),
        renderRow: (item) => `<div class="mcs-stage-listener" data-listener-id="${escapeHTML(item.entry.user_id)}" role="button" tabindex="0">
            ${avatarMarkup(item.entry)}
            <span class="mcs-stage-listener-copy">
                <span class="mcs-stage-listener-name">${escapeHTML(displayName(item.entry))}</span>
                <span class="mcs-stage-listener-id">${item.entry.guest ? t('stage.role_guest') : escapeHTML(getUserDisplayId({ id: item.entry.user_id, nyaitter_id: item.entry.nyaitter_id, handle_id: item.entry.handle_id }))}</span>
            </span>
            ${item.entry.muted ? `<span class="mcs-stage-listener-mute" aria-hidden="true">${ICONS.mute}</span>` : ''}
        </div>`,
    });

    let lastListeners = null;

    // --- chat keyed log --------------------------------------------------------
    const chatNodes = new Map();
    const unreadChat = new Set();
    const chatButtons = [...root.querySelectorAll('[data-stage-chat-button]')];
    let followChat = true;
    let chatInitialized = false;
    let chatOpener = null;

    function refreshChatIndicator() {
        const count = unreadChat.size;
        const open = root.dataset.chatOpen === 'true';
        for (const button of chatButtons) {
            const badge = button.querySelector('[data-stage-chat-unread]');
            badge.hidden = !count;
            badge.textContent = count ? (count > 99 ? '99+' : String(count)) : '';
            button.setAttribute('aria-expanded', String(open));
            const unreadText = count ? `, ${t('mcsmsg.unread_count', { count })}` : '';
            button.setAttribute('aria-label', `${t('stageroom.action_chat')}${unreadText}`);
        }
        els.chatLatest.hidden = followChat && !count;
        els.chatLatest.textContent = count
            ? t('stageroom.unread_comments', { count })
            : t('stageroom.latest_comment');
    }

    function jumpToLatestChat() {
        els.chatLog.scrollTop = els.chatLog.scrollHeight;
        followChat = true;
        unreadChat.clear();
        refreshChatIndicator();
    }

    function onChatScroll() {
        if (root.dataset.chatOpen !== 'true' || document.hidden) return;
        const { scrollHeight, scrollTop, clientHeight } = els.chatLog;
        followChat = scrollHeight - scrollTop - clientHeight < 36;
        if (followChat) unreadChat.clear();
        refreshChatIndicator();
    }

    function chatRow(message, state) {
        const isSelf = String(message.userId) === String(state.selfId);
        const author = message.guest ? (message.name || t('stage.role_guest')) : `@${message.name || t('call.participant_fallback')}`;
        const canDelete = canModerate(state) || isSelf;
        return `<div class="mcs-stage-chat-item${isSelf ? ' is-self' : ''}" data-chat-id="${escapeHTML(message.id)}" data-user-id="${escapeHTML(String(message.userId ?? ''))}">
            <span class="mcs-stage-chat-avatar">${message.userId != null && !message.guest && !String(message.userId).startsWith('guest:')
                ? `<img data-user-avatar ${rankAvatarAttributes({ id: message.userId, display_ranks: message.displayRanks })} src="${escapeHTML(getUserIconUrl({ id: message.userId }))}" alt="" loading="lazy">`
                : initial(message.name)}</span>
            <div class="mcs-stage-chat-copy">
                <div class="mcs-stage-chat-meta"><strong>${escapeHTML(author)}</strong><span class="mcs-stage-chat-time">${escapeHTML(clockOf(message.at))}</span></div>
                <p class="mcs-stage-chat-text">${escapeHTML(message.text)}</p>
            </div>
            ${canDelete ? `<button type="button" class="mcs-stage-chat-delete" data-stage-action="delete-chat" data-chat-id="${escapeHTML(message.id)}" aria-label="${t('stageroom.action_delete_comment')}">${ICONS.trash}</button>` : ''}
        </div>`;
    }

    function syncChat(state) {
        const list = state.chat || [];
        const seen = new Set();
        if (list.length === 0) {
            if (!chatNodes.has('__empty')) {
                els.chatLog.innerHTML = `<p class="mcs-stage-empty">${escapeHTML(t('callview.chat_empty'))}</p>`;
                chatNodes.set('__empty', true);
            }
        } else if (chatNodes.has('__empty')) {
            els.chatLog.replaceChildren();
            chatNodes.delete('__empty');
        }
        const canFollow = root.dataset.chatOpen === 'true' && !document.hidden && followChat;
        for (const message of list) {
            const key = String(message.id);
            seen.add(key);
            if (chatNodes.has(key)) continue;
            const tpl = document.createElement('template');
            tpl.innerHTML = chatRow(message, state).trim();
            const node = tpl.content.firstElementChild;
            chatNodes.set(key, node);
            els.chatLog.append(node);
            if (chatInitialized && !canFollow && String(message.userId) !== String(state.selfId)) {
                unreadChat.add(key);
            }
        }
        for (const [key, node] of [...chatNodes.entries()]) {
            if (key === '__empty' || seen.has(key)) continue;
            node.remove?.();
            chatNodes.delete(key);
            unreadChat.delete(key);
        }
        chatInitialized = true;
        if (canFollow) jumpToLatestChat();
        else refreshChatIndicator();
    }

    // --- floating reactions ------------------------------------------------------
    const reactionTimers = new Set();
    function spawnReaction(emoji, { self = false } = {}) {
        const value = String(emoji || '').trim();
        if (!value) return;
        while (els.floats.childElementCount >= MAX_FLOATS) els.floats.firstElementChild.remove();
        const node = document.createElement('span');
        node.className = `mcs-stage-float${self ? ' is-self' : ''}`;
        node.textContent = value;
        node.style.left = `${10 + Math.round(Math.random() * 80)}%`;
        els.floats.append(node);
        node.addEventListener('animationend', () => node.remove(), { once: true });
        const timer = setTimeout(() => { reactionTimers.delete(timer); node.remove(); }, 2400);
        reactionTimers.add(timer);
    }

    // --- sheets -------------------------------------------------------------------
    function renderSettingsSheet() {
        const body = $('[data-stage-sheet-body="settings"]');
        const s = currentSettings;
        const role = currentState?.role || 'listener';
        const showPreset = Boolean(permissionsFor(role).setPreset);
        const showDevices = Boolean(permissionsFor(role).publish) && !(Boolean(currentState?.guest) && role !== 'host');
        body.innerHTML = `
            ${showPreset ? `<section class="mcs-stage-sheet-section">
                <h3>${t('stageroom.settings_quality')}</h3>
                <div class="mcs-segmented" role="radiogroup" aria-label="${t('stageroom.settings_quality')}" data-stage-preset-group>
                    ${['fast', 'auto', 'super'].map((mode) => `<button type="button" class="mcs-seg-btn${s.preset === mode ? ' is-active' : ''}" data-stage-action="set-preset" data-preset="${mode}" aria-pressed="${s.preset === mode}">${presetLabel(mode)}</button>`).join('')}
                </div>
            </section>` : ''}
            <section class="mcs-stage-sheet-section">
                <h3>${t('stageroom.settings_viewer')}</h3>
                <label class="mcs-stage-slider-row"><span>${t('stageroom.settings_volume')}</span><output data-stage-volume-value>${s.volume}%</output>
                    <input type="range" min="0" max="100" step="5" value="${s.volume}" data-stage-action="set-volume" aria-label="${t('stageroom.settings_volume')}">
                </label>
                <label class="mcs-stage-slider-row"><span>${t('stageroom.settings_buffer')}</span><output data-stage-buffer-value>${bufferToJitterMs(s.buffer)} ms</output>
                    <input type="range" min="0" max="100" step="5" value="${s.buffer}" data-stage-action="set-buffer" aria-label="${t('stageroom.settings_buffer')}">
                </label>
                <div class="mcs-stage-slider-legend"><span>${t('stageroom.buffer_fast')}</span><span>${t('stageroom.buffer_stable')}</span></div>
            </section>
            <section class="mcs-stage-sheet-section">
                <h3>${t('stageroom.settings_metrics')}</h3>
                <div class="mcs-stage-metrics">
                    <div class="mcs-stage-metric"><span>${t('stageroom.metric_bitrate')}</span><strong data-stage-metric="bitrate">--</strong></div>
                    <div class="mcs-stage-metric"><span>${t('stageroom.metric_buffer')}</span><strong data-stage-metric="buffer">--</strong></div>
                    <div class="mcs-stage-metric"><span>${t('stageroom.metric_rtt')}</span><strong data-stage-metric="rtt">--</strong></div>
                    <div class="mcs-stage-metric"><span>${t('stageroom.metric_loss')}</span><strong data-stage-metric="loss">--</strong></div>
                </div>
            </section>
            ${showDevices ? `<section class="mcs-stage-sheet-section" data-stage-devices>
                <label class="mcs-field"><span>${t('call.device_microphone')}</span><span class="mcs-select-wrap"><select class="mcs-select nui-input" data-stage-device="audio" aria-label="${t('call.device_microphone')}"><option value="">${escapeHTML(t('call.device_default'))}</option></select><span class="mcs-select-arrow" aria-hidden="true">${ICONS.chevron_down}</span></span></label>
                <label class="mcs-field"><span>${t('call.device_camera')}</span><span class="mcs-select-wrap"><select class="mcs-select nui-input" data-stage-device="video" aria-label="${t('call.device_camera')}"><option value="">${escapeHTML(t('call.device_default'))}</option></select><span class="mcs-select-arrow" aria-hidden="true">${ICONS.chevron_down}</span></span></label>
            </section>` : ''}`;
        if (lastStats) updateStats(lastStats);
    }

    const renderedSheets = new WeakMap();
    function updateSheet(body, html) {
        if (renderedSheets.get(body) === html) return false;
        const focused = body.contains(document.activeElement) ? document.activeElement : null;
        const picker = body.querySelector('[data-stage-manage-invite]');
        body.innerHTML = html;
        renderedSheets.set(body, html);
        if (picker) body.querySelector('[data-stage-manage-invite]')?.replaceWith(picker);
        if (focused) {
            const next = focused.isConnected ? focused : [...body.querySelectorAll('[data-stage-action], [data-person-volume], a[href]')].find(element => {
                if (focused.matches('[data-person-volume]')) return element.matches('[data-person-volume]');
                if (focused.matches('a[href]')) return element.matches('a[href]') && element.href === focused.href;
                return element.matches('[data-stage-action]') && element.dataset.stageAction === focused.dataset.stageAction
                    && element.dataset.userId === focused.dataset.userId;
            });
            (next || body.closest('.mcs-stage-sheet-card'))?.focus({ preventScroll: true });
        }
        return true;
    }

    function renderManageSheet(state) {
        const body = $('[data-stage-sheet-body="manage"]');
        if (!canModerate(state)) { updateSheet(body, ''); return; }
        const queue = state.handQueue || [];
        const speakers = (state.speakers || []).filter((entry) => String(entry.user_id) !== String(state.hostId));
        const html = `
            <section class="mcs-stage-sheet-section">
                <div class="mcs-stage-manage-row">
                    <span>${state.status === 'live' ? t('stage.status_live') : state.status === 'ended' ? t('stageroom.ended') : t('stage.tab_scheduled')}</span>
                    ${state.status === 'scheduled' ? `<button type="button" class="mcs-btn mcs-btn-primary" data-stage-action="start-stage">${t('stageroom.manage_start')}</button>` : ''}
                </div>
                ${state.guestHost
                    ? `<p class="mcs-stage-hint" data-stage-guest-locked>${t('stage.guest_locked_note')}</p>`
                    : `<label class="mcs-stage-toggle nui-toggle"><span class="nui-toggle-label">${t('stage.guest_toggle_label')}</span><input type="checkbox" class="nui-toggle-input" role="switch" data-stage-action="toggle-guest-join" ${state.allowGuestJoin ? 'checked' : ''}><span class="nui-toggle-track" aria-hidden="true"><span class="nui-toggle-thumb"></span></span></label>`}
            </section>
            <section class="mcs-stage-sheet-section">
                <h3>${t('stageroom.manage_hands')} <span class="mcs-count">${queue.length}</span></h3>
                ${queue.length ? `<ul class="mcs-stage-queue">${queue.map((entry) => `<li class="mcs-stage-queue-row" data-queue-user="${escapeHTML(entry.userId)}">
                    <span class="mcs-stage-queue-name">${escapeHTML(entry.name || `#${entry.userId}`)}</span>
                    <span class="mcs-stage-queue-actions">
                        <button type="button" class="mcs-btn mcs-btn-primary mcs-stage-btn-sm" data-stage-action="approve-hand" data-user-id="${escapeHTML(entry.userId)}">${t('stageroom.manage_approve')}</button>
                        <button type="button" class="mcs-btn mcs-btn-secondary mcs-stage-btn-sm" data-stage-action="reject-hand" data-user-id="${escapeHTML(entry.userId)}">${t('stageroom.manage_reject')}</button>
                    </span>
                </li>`).join('')}</ul>` : `<p class="mcs-stage-empty">${t('stageroom.manage_hands_empty')}</p>`}
            </section>
            <section class="mcs-stage-sheet-section">
                <h3>${t('stageroom.speakers')} <span class="mcs-count">${speakers.length}</span></h3>
                ${speakers.length ? `<ul class="mcs-stage-speaker-list">${speakers.map((entry) => `<li class="mcs-stage-speaker-row">
                    ${avatarMarkup(entry)}
                    <span class="mcs-stage-speaker-name">${escapeHTML(displayName(entry))}</span>
                    <button type="button" class="mcs-btn mcs-btn-secondary mcs-stage-btn-sm" data-stage-action="demote-user" data-user-id="${escapeHTML(entry.user_id)}">${t('stageroom.manage_demote')}</button>
                </li>`).join('')}</ul>` : ''}
                <div class="mcs-stage-invite" data-stage-manage-invite></div>
            </section>
            ${state.status !== 'ended' ? `<section class="mcs-stage-sheet-section mcs-stage-danger-section">
                <button type="button" class="mcs-btn mcs-btn-secondary mcs-stage-danger-button" data-stage-action="end-stage">${t('stageroom.manage_end')}</button>
            </section>` : ''}`;
        updateSheet(body, html);
    }

    function renderPersonSheet(state) {
        const body = $('[data-stage-sheet-body="person"]');
        const nameEl = $('[data-stage-sheet-name]');
        const target = personTarget;
        if (!target) { updateSheet(body, ''); return; }
        const entry = state.rosterMap?.get(String(target.userId)) || null;
        if (!entry) { nameEl.textContent = ''; updateSheet(body, `<p class="mcs-stage-empty">${escapeHTML(t('stageroom.person_left'))}</p>`); return; }
        const rows = [];
        const userId = String(entry.user_id);
        const isSelf = userId === String(state.selfId);
        const isHost = canModerate(state);
        const isOnStage = entry.role === 'host' || entry.role === 'speaker';
        const pinned = state.localPinnedId === userId;
        const prefs = personPreferences.get(userId) || { volume: 1, muted: false };
        const row = (action, icon, label, extra = '') => `<button type="button" class="mcs-stage-sheet-row" data-stage-action="${action}" data-user-id="${escapeHTML(userId)}" ${extra}>${icon}<span>${escapeHTML(label)}</span></button>`;
        if (isOnStage) {
            rows.push(row('pin-user', ICONS.pin, t(pinned ? 'stageroom.manage_unpin' : 'stageroom.manage_pin'), `aria-pressed="${pinned}"`));
            if (!isSelf && state.joined) rows.push(row('repair', ICONS.repost, t('call.repair')));
        }
        if (isHost && !isSelf && entry.role !== 'host') {
            rows.push(row('moderate-mute', ICONS.mute, t(entry.force_muted ? 'stageroom.manage_force_mute_off' : 'stageroom.manage_force_mute')));
            rows.push(row('moderate-camera', ICONS.camera, t(entry.force_camera_off ? 'stageroom.manage_force_camera_off_undo' : 'stageroom.manage_force_camera_off')));
            rows.push(row('moderate-chat', ICONS.dm, t(entry.chat_disabled ? 'stageroom.manage_chat_allow' : 'stageroom.manage_chat_disable')));
            if (entry.role === 'speaker') rows.push(row('demote-user', ICONS.group, t('stageroom.manage_demote')));
            else if (entry.role === 'listener' && !entry.guest) rows.push(row('promote-user', ICONS.group, t('stageroom.manage_promote')));
            rows.push(row('kick-user', ICONS.exit, t('stageroom.manage_kick'), 'data-danger="true"'));
        }
        const roleLabel = t(roleLabelKey(isOnStage ? entry.role : 'listener'));
        const displayId = !entry.guest ? getUserDisplayId({ id: entry.user_id, nyaitter_id: entry.nyaitter_id, handle_id: entry.handle_id }) : '';
        const profileCopy = `${avatarMarkup(entry)}<span class="mcs-stage-person-copy"><strong>${escapeHTML(displayName(entry))}</strong><span>${escapeHTML(displayId ? `${roleLabel} · ${displayId}` : roleLabel)}</span></span>`;
        const profile = entry.guest
            ? `<div class="mcs-stage-person-identity">${profileCopy}</div>`
            : `<a class="mcs-stage-person-identity" href="#profile/${encodeURIComponent(userId)}" aria-label="${escapeHTML(`${displayName(entry)} · ${t('stageroom.manage_profile')}`)}">${profileCopy}${ICONS.external_link}</a>`;
        const audioControls = isOnStage && !isSelf ? `<div class="mcs-stage-person-audio">${volumeControl(displayName(entry), 1)}
            ${preferenceButton('stage-mute', ICONS.mute, t('call.muted_by_me'), false, `data-stage-action="toggle-person-mute" data-user-id="${escapeHTML(userId)}"`)}</div>` : '';
        nameEl.textContent = t('stageroom.person_title');
        const changed = updateSheet(body, `${profile}${audioControls}<div class="mcs-stage-sheet-rows">${rows.join('')}</div>`);
        if (changed && audioControls) {
            const slider = body.querySelector('[data-person-volume]');
            slider.value = String(Math.round(prefs.volume * 100));
            changeVolume(slider);
            body.querySelector('[data-stage-action="toggle-person-mute"]').setAttribute('aria-pressed', String(prefs.muted));
        }
    }

    function updatePersonPreferences(userId, changes) {
        if (!userId) return;
        const next = { volume: 1, muted: false, ...personPreferences.get(userId), ...changes };
        personPreferences.set(userId, next);
        onAction('person-volume', { userId, prefs: next });
        return next;
    }

    function renderMoreSheet(state) {
        const body = $('[data-stage-sheet-body="more"]');
        const perms = permissionsFor(state.role);
        const buttons = [];
        const add = (action, label) => buttons.push(`<button type="button" class="mcs-stage-sheet-row" data-stage-action="${action}" data-close-sheet="true"><span>${escapeHTML(label)}</span></button>`);
        if (perms.screenShare && !isRestrictedGuest(state)) add('toggle-share', localMedia.sharing ? t('stageroom.action_share_stop') : t('stageroom.action_share'));
        if (perms.react && !isRestrictedGuest(state) && !state.chatDisabled) add('toggle-reactions', t('stageroom.action_react'));
        if (perms.moderate) add('open-manage', t('stageroom.action_manage'));
        if (perms.endStage) add('end-stage', t('stageroom.action_end'));
        updateSheet(body, `<div class="mcs-stage-sheet-rows">${buttons.join('')}</div>`);
    }

    let sheetOpener = null;
    function openSheet(name) {
        if (!openSheetName && name) sheetOpener = document.activeElement;
        openSheetName = name;
        for (const sheet of root.querySelectorAll('[data-stage-sheet]')) sheet.hidden = sheet.dataset.stageSheet !== name;
        if (!name) {
            if (sheetOpener?.isConnected) sheetOpener.focus({ preventScroll: true });
            sheetOpener = null;
            return;
        }
        if (name === 'settings') renderSettingsSheet();
        if (name === 'manage' && currentState) renderManageSheet(currentState);
        if (name === 'person' && currentState) renderPersonSheet(currentState);
        if (name === 'more' && currentState) renderMoreSheet(currentState);
        // Focus the sheet card itself (not the close button) so the initial render
        // never paints an accent focus ring on ×; Tab still reaches every control.
        const card = root.querySelector(`[data-stage-sheet="${name}"] .mcs-stage-sheet-card`);
        card?.focus?.({ preventScroll: true });
    }

    // --- stats ----------------------------------------------------------------------
    let lastStats = null;
    function updateStats(stats = {}) {
        lastStats = stats;
        const setMetric = (key, value) => {
            const el = root.querySelector(`[data-stage-metric="${key}"]`);
            if (el) el.textContent = value;
        };
        setMetric('bitrate', stats.audioBitrateKbps != null ? `${stats.audioBitrateKbps} kbps` : '--');
        setMetric('buffer', stats.bufferMs != null ? `${stats.bufferMs} ms` : '--');
        setMetric('rtt', stats.rttMs != null ? `${stats.rttMs} ms` : '--');
        setMetric('loss', stats.lossPct != null ? `${stats.lossPct}%` : '--');
        if (stats.connection) {
            els.conn.hidden = false;
            els.conn.dataset.state = stats.connection;
            els.connText.textContent = stats.connection === 'connected' ? t('stageroom.conn_connected')
                : stats.connection === 'reconnecting' ? t('stageroom.conn_reconnecting')
                    : stats.connection === 'connecting' ? t('stageroom.conn_connecting') : '';
        }
    }

    function updatePresetPill() {
        const state = currentState;
        if (!state) return;
        const perms = permissionsFor(state.role);
        els.preset.hidden = !perms.setPreset;
        if (perms.setPreset) els.preset.textContent = presetLabel(currentSettings.preset);
    }

    function updateDock(state) {
        const perms = permissionsFor(state.role);
        const setVisible = (action, visible, disabled = false) => {
            const btn = root.querySelector(`[data-stage-dock] [data-stage-action="${action}"]`);
            if (!btn) return;
            btn.hidden = !visible;
            btn.disabled = disabled;
            btn.classList.toggle('is-active', action === 'toggle-hand' ? state.handRaised
                : action === 'toggle-chat' ? root.dataset.chatOpen === 'true'
                    : action === 'toggle-share' ? localMedia.sharing
                        : false);
            if (action === 'toggle-mic') btn.classList.toggle('is-active', localMedia.audioOn && !state.forceMuted);
            if (action === 'toggle-mic') btn.classList.toggle('is-off', !localMedia.audioOn || state.forceMuted);
            if (action === 'toggle-camera') btn.classList.toggle('is-active', localMedia.videoOn && !state.forceCameraOff);
            if (action === 'toggle-camera') btn.classList.toggle('is-off', !localMedia.videoOn || state.forceCameraOff);
            if (action === 'toggle-mic' || action === 'toggle-camera') {
                btn.setAttribute('aria-busy', String(Boolean(action === 'toggle-mic' ? localMedia.audioPending : localMedia.videoPending)));
            }
            if (action.startsWith('toggle-')) btn.setAttribute('aria-pressed', String(btn.classList.contains('is-active')));
        };
        const restrictedGuest = isRestrictedGuest(state);
        setVisible('toggle-mic', perms.publish && !restrictedGuest, state.forceMuted);
        setVisible('toggle-camera', perms.publish && !restrictedGuest, state.forceCameraOff);
        setVisible('toggle-hand', perms.raiseHand && !restrictedGuest && state.capabilities.handQueue);
        const hands = $('[data-stage-hands]');
        hands.hidden = !perms.moderate || !state.handQueue.length;
        if (!hands.hidden) hands.textContent = t('stageroom.hands_waiting', { count: state.handQueue.length });
        setVisible('toggle-share', perms.screenShare && !restrictedGuest, state.forceCameraOff);
        setVisible('toggle-chat', true);
        setVisible('toggle-reactions', perms.react && !restrictedGuest && !state.chatDisabled);
        setVisible('open-manage', perms.moderate);
        setVisible('open-settings', true);
        setVisible('leave', true);
        if (els.handLabel) els.handLabel.textContent = state.handRaised ? t('stageroom.action_lower') : t('stageroom.action_raise');
        const chatDisabled = state.chatDisabled || restrictedGuest;
        const input = els.chatForm.querySelector('input');
        const submit = els.chatForm.querySelector('button');
        if (input) input.disabled = chatDisabled || !state.joined;
        if (submit) submit.disabled = chatDisabled || !state.joined;
        els.chatNote.hidden = !chatDisabled;
        els.chatNote.textContent = restrictedGuest ? t('call.guest_chat_note') : state.chatDisabled ? t('call.host_chat_disabled') : '';
        // The "more" button only exists on narrow layouts; hide when nothing is behind it.
        const more = root.querySelector('[data-dock="more"], [data-stage-action="open-more"]');
        if (more) more.hidden = !(perms.screenShare || (perms.react && !restrictedGuest && !state.chatDisabled) || perms.moderate || perms.endStage) || state.ended;
    }

    function update(state) {
        currentState = state;
        els.title.textContent = state.title || t('stage.page_title');
        const status = state.ended || state.status === 'ended' ? 'ended'
            : state.status === 'live' ? 'live' : 'scheduled';
        // 通常ライブ中はルーム内に「接続済み」があるため、ヘッダーの状態ピルは出さない。
        els.state.hidden = status === 'live';
        els.state.textContent = status === 'live' ? ''
            : status === 'ended' ? t('stageroom.ended') : t('stage.tab_scheduled');
        els.state.dataset.status = status;
        els.count.textContent = t('callview.count_people', { count: viewerCount(state) });
        const phase = state.ended || state.connection === 'ended' ? 'ended'
            : state.watching && !state.joined ? 'waiting'
                : state.joined ? 'live' : 'joining';
        root.dataset.phase = phase;
        root.dataset.role = state.role;
        els.waiting.hidden = phase !== 'waiting';
        els.ended.hidden = phase !== 'ended';
        els.layout.hidden = phase !== 'live';
        els.dock.hidden = phase !== 'live';
        if (phase !== 'live') {
            $('[data-stage-hands]').hidden = true;
            openSheet(null);
        }
        if (phase === 'ended') {
            els.endedTitle.textContent = state.ended ? t('call.stage_ended') : state.error || t('call.stage_ended');
            els.endedMessage.textContent = state.error && state.ended ? state.error : '';
        }
        if (phase === 'live') {
            syncTiles(state);
            if (state.listeners !== lastListeners) {
                lastListeners = state.listeners;
                const listenerItems = state.listeners || [];
                listenersList?.setItems(listenerItems.map((entry) => ({
                    key: String(entry.user_id),
                    signature: [entry.name, entry.guest ? 'g' : 'u', entry.muted, entry.nyaitter_id || '', entry.handle_id || ''].join('|'),
                    entry,
                })));
                const noListeners = listenerItems.length === 0;
                const listenerCount = String(listenerItems.length);
                if (els.listenerCount.textContent !== listenerCount) els.listenerCount.textContent = listenerCount;
                const empty = String(noListeners);
                if (els.listenersSection.dataset.empty !== empty) els.listenersSection.dataset.empty = empty;
                if (els.listenersHead.disabled !== noListeners) els.listenersHead.disabled = noListeners;
                if (els.listenersChevron.hidden !== noListeners) els.listenersChevron.hidden = noListeners;
                if (els.listenersEmpty.hidden === noListeners) els.listenersEmpty.hidden = !noListeners;
                if (els.listenersBody.hidden !== noListeners) els.listenersBody.hidden = noListeners;
                if (noListeners && root.dataset.listenersOpen !== 'true') root.dataset.listenersOpen = 'true';
            }
            syncChat(state);
            updateDock(state);
            updatePresetPill();
            if (openSheetName === 'manage') renderManageSheet(state);
            if (openSheetName === 'person') renderPersonSheet(state);
            if (openSheetName === 'more') renderMoreSheet(state);
            // If the person we were moderating left, close the sheet.
            if (openSheetName === 'person' && personTarget && !state.rosterMap?.get(String(personTarget.userId))) {
                personTarget = null;
                openSheet(null);
            }
        }
        const expanded = String(Boolean(state.listeners?.length) && root.dataset.listenersOpen === 'true');
        if (els.listenersHead.getAttribute('aria-expanded') !== expanded) els.listenersHead.setAttribute('aria-expanded', expanded);
    }

    // --- events ------------------------------------------------------------------
    const onRootClick = (event) => {
        const target = event.target.closest('[data-stage-action]');
        if (target) {
            // Range / checkbox / select controls report through input or change so
            // their value is always present and the action fires only once.
            if (target.matches('input, select, textarea')) return;
            const action = target.dataset.stageAction;
            if (action === 'close-sheet') { openSheet(null); return; }
            if (action === 'latest-chat') {
                els.chatLog.focus({ preventScroll: true });
                jumpToLatestChat();
                return;
            }
            if (action === 'toggle-person-mute') {
                const prefs = updatePersonPreferences(target.dataset.userId, {
                    muted: target.getAttribute('aria-pressed') !== 'true',
                });
                target.setAttribute('aria-pressed', String(prefs.muted));
                return;
            }
            if (target.matches('[data-stage-chat-button]') && root.dataset.chatOpen !== 'true') chatOpener = target;
            if (target.dataset.closeSheet === 'true') openSheet(null);
            onAction(action, { ...target.dataset, element: target });
            return;
        }
        const tileEl = event.target.closest('.mcs-stage-tile');
        if (tileEl) { onAction('tile-menu', { tileKey: tileEl.dataset.tileKey }); return; }
        const listener = event.target.closest('.mcs-stage-listener');
        if (listener) { onAction('listener-menu', { userId: listener.dataset.listenerId }); }
    };
    const onRootKeydown = (event) => {
        if (openSheetName) trapFocus(event, root.querySelector('[data-stage-sheet]:not([hidden]) .mcs-stage-sheet-card'));
        if (event.key !== 'Escape') return;
        if (openSheetName) { event.stopPropagation(); openSheet(null); return; }
        if (root.dataset.chatOpen === 'true' && event.target.closest('[data-stage-chat]')) {
            event.stopPropagation();
            setChatOpen(false);
            return;
        }
        if (!els.reactionPicker.hidden) { els.reactionPicker.hidden = true; }
    };
    const onRootInput = (event) => {
        const target = event.target;
        if (target.matches('[data-person-volume]')) {
            updatePersonPreferences(personTarget?.userId, { volume: changeVolume(target) });
        } else if (target.matches('[data-stage-action="set-volume"]')) {
            onAction('set-volume', { value: Number(target.value) });
        } else if (target.matches('[data-stage-action="set-buffer"]')) {
            onAction('set-buffer', { value: Number(target.value) });
        }
    };
    const onRootChange = (event) => {
        const target = event.target;
        if (target.matches('[data-stage-action="toggle-guest-join"]')) {
            onAction('toggle-guest-join', { checked: target.checked });
        } else if (target.matches('[data-stage-device]')) {
            onAction('set-device', { kind: target.dataset.stageDevice, deviceId: target.value });
        }
    };
    const onRootSubmit = (event) => {
        if (!event.target.matches('[data-stage-chat-form]')) return;
        event.preventDefault();
        const input = els.chatForm.querySelector('input');
        const text = input.value.trim();
        if (!text) return;
        onAction('send-chat', { text });
        input.value = '';
    };
    const onKeyTile = (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (event.target.closest?.('button, a, input, select, textarea')) return;
        const participant = event.target.closest?.('.mcs-stage-tile, .mcs-stage-listener');
        if (!participant) return;
        event.preventDefault();
        if (participant.dataset.tileKey) onAction('tile-menu', { tileKey: participant.dataset.tileKey });
        else onAction('listener-menu', { userId: participant.dataset.listenerId });
    };
    const onVisibilityChange = () => {
        for (const tile of tiles.values()) applyTilePlayback(tile);
        if (!document.hidden && root.dataset.chatOpen === 'true' && followChat) jumpToLatestChat();
    };
    function setChatOpen(open) {
        if ((root.dataset.chatOpen === 'true') === open) return;
        root.dataset.chatOpen = String(open);
        if (open) {
            if (followChat) jumpToLatestChat();
            els.chatLog.focus({ preventScroll: true });
        } else if (chatOpener?.isConnected) {
            chatOpener.focus({ preventScroll: true });
            chatOpener = null;
        }
        refreshChatIndicator();
        if (currentState) updateDock(currentState);
    }
    root.addEventListener('click', onRootClick);
    root.addEventListener('keydown', onRootKeydown);
    root.addEventListener('keydown', onKeyTile);
    els.chatLog.addEventListener('scroll', onChatScroll, { passive: true });
    refreshChatIndicator();
    root.addEventListener('input', onRootInput);
    root.addEventListener('change', onRootChange);
    root.addEventListener('submit', onRootSubmit);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return {
        root,
        audioSink: els.sink,
        openSheet,
        closeSheet: () => openSheet(null),
        getOpenSheet: () => openSheetName,
        openPersonSheet: (userId) => { personTarget = { userId: String(userId) }; openSheet('person'); },
        update,
        updateStats,
        spawnReaction,
        attachVideo,
        detachVideo,
        setLocalMedia: (next) => {
            localMedia = { ...localMedia, ...next };
            if (currentState) update(currentState);
        },
        setSettings: (next) => {
            currentSettings = next;
            for (const button of root.querySelectorAll('[data-stage-preset-group] button')) {
                const selected = button.dataset.preset === next.preset;
                button.classList.toggle('is-active', selected);
                button.setAttribute('aria-pressed', String(selected));
            }
            updatePresetPill();
        },
        setStatus: (text, tone = '') => {
            els.status.textContent = text || '';
            els.status.dataset.tone = tone;
        },
        setPlaybackHint: (visible) => { els.playback.hidden = !visible; },
        setRetryVisible: (visible) => { els.retry.hidden = !visible; },
        setChatOpen,
        toggleListeners: () => {
            if (!(currentState?.listeners?.length)) return;
            root.dataset.listenersOpen = root.dataset.listenersOpen === 'true' ? 'false' : 'true';
            const expanded = root.dataset.listenersOpen === 'true';
            els.listenersHead?.setAttribute('aria-expanded', String(expanded));
            if (expanded) requestAnimationFrame(() => listenersList?.refresh());
        },
        toggleReactionPicker: () => { els.reactionPicker.hidden = !els.reactionPicker.hidden; },
        closeReactionPicker: () => { els.reactionPicker.hidden = true; },
        setSpeaking: (userId, speaking) => {
            const tile = tiles.get(`u:${userId}`);
            if (tile) tile.el.dataset.speaking = String(Boolean(speaking));
        },
        getTileKeys: () => [...tiles.keys()],
        focusChatInput: () => { els.chatForm.querySelector('input')?.focus(); },
        destroy: () => {
            videoObserver?.disconnect();
            listenersList?.destroy();
            root.removeEventListener('click', onRootClick);
            root.removeEventListener('keydown', onRootKeydown);
            root.removeEventListener('keydown', onKeyTile);
            els.chatLog.removeEventListener('scroll', onChatScroll);
            root.removeEventListener('input', onRootInput);
            root.removeEventListener('change', onRootChange);
            root.removeEventListener('submit', onRootSubmit);
            document.removeEventListener('visibilitychange', onVisibilityChange);
            for (const timer of reactionTimers) clearTimeout(timer);
            reactionTimers.clear();
            for (const tile of tiles.values()) { try { tile.video.pause(); tile.video.srcObject = null; } catch (_) {} }
            tiles.clear();
            pendingStreams.clear();
            chatNodes.clear();
            root.remove();
        },
    };
}
