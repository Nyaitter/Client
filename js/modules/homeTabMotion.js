import { getCurrentUser } from '../state.js';
import { markPresentationSnapshot } from '../utils/presentationSnapshot.js';
// Home uses one document scroller. Animating that document or putting two
// lists in the same flex strip gives both tabs the outgoing scrollY. Render
// only the visible part of each list in an independent, clipped viewport
// during the gesture; the live timeline is never reparented or transformed.
const PAN = 'translate3d';
const EASE = 'cubic-bezier(.16, 1, .3, 1)';
const SETTLE_MS = 260;
let motion = null;

export function timelineMotionBounds(timeline) {
    const rect = timeline.getBoundingClientRect();
    // Keep the moving rows beneath the existing z-index:100 glass bars,
    // including the portion behind their blur. Cutting the crop off at the
    // sticky tabs would flash a white header whenever the live list is hidden.
    return { left: rect.left, top: 0, width: rect.width, height: window.innerHeight };
}

function decorativeCopy(node) {
    const copy = node.cloneNode(true);
    for (const el of [copy, ...copy.querySelectorAll('[id], [data-post-id], [data-foryou-source-id]')]) {
        if (el.dataset.postId != null) el.dataset.motionPostId = el.dataset.postId;
        el.removeAttribute('id');
        el.removeAttribute('data-post-id');
        el.removeAttribute('data-foryou-source-id');
    }
    // Never instantiate a second media player or embed during a gesture.
    // Keep the geometry; a poster image can still cover the media box.
    const originals = node.querySelectorAll('iframe, video, audio');
    const media = copy.querySelectorAll('iframe, video, audio');
    media.forEach((element, index) => {
        const placeholder = document.createElement('div');
        const original = originals[index];
        const rect = original.getBoundingClientRect();
        placeholder.style.width = rect.width + 'px';
        placeholder.style.height = rect.height + 'px';
        if (original.tagName === 'VIDEO' && original.poster) {
            const poster = document.createElement('img');
            poster.src = original.poster;
            poster.style.cssText = 'width:100%;height:100%;object-fit:contain';
            placeholder.append(poster);
        }
        element.replaceWith(placeholder);
    });
    for (const img of copy.querySelectorAll('img')) img.loading = 'eager';
    return copy;
}

// The viewport crop has its own measured y coordinates, not the current
// document scroll offset. Only rows intersecting the viewport are cloned.
export function captureTimelineViewport(timeline) {
    const bounds = timelineMotionBounds(timeline);
    if (!(bounds.width > 0 && bounds.height > 0)) return null;
    const rows = [];
    const elements = Array.from(timeline.children);
    let low = 0, high = elements.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (elements[middle].getBoundingClientRect().bottom < bounds.top - 16) low = middle + 1;
        else high = middle;
    }
    for (let i = low; i < elements.length; i++) {
        const element = elements[i];
        const rect = element.getBoundingClientRect();
        if (rect.top > bounds.top + bounds.height + 16) break;
        if (!rect.height || rect.bottom < bounds.top - 16) continue;
        rows.push({ element, rect });
    }
    const pane = document.createElement('div');
    pane.className = 'home-tab-motion-rows post-list';
    for (const { element, rect } of rows) {
        const copy = decorativeCopy(element);
        copy.style.position = 'absolute';
        copy.style.left = (rect.left - bounds.left) + 'px';
        copy.style.top = (rect.top - bounds.top) + 'px';
        copy.style.width = rect.width + 'px';
        copy.style.height = rect.height + 'px';
        copy.style.margin = '0';
        pane.appendChild(copy);
    }
    return { bounds, pane };
}

// During a rapid reversal the live document can still be restoring while
// the saved crop is the only thing actually visible. Cache that crop, not an
// invisible and potentially temporary scroll coordinate.
export function getHomeMotionViewport(key) {
    const session = motion;
    const rows = session?.slots.get(key)?.pane.querySelector(':scope > .home-tab-motion-rows');
    return rows ? { bounds: session.bounds, pane: rows.cloneNode(true) } : null;
}

function matchesBounds(snapshot, bounds) {
    return snapshot && Math.abs(snapshot.bounds.width - bounds.width) <= 1
        && Math.abs(snapshot.bounds.height - bounds.height) <= 1;
}

function updateIndicatorCenters(session) {
    if (!session.indicator?.isConnected) return;
    for (const [key, info] of session.slots) {
        const button = session.tabs.querySelector(`.timeline-tab-button[data-tab="${CSS.escape(key)}"]`);
        if (button) info.center = button.offsetLeft + button.offsetWidth / 2;
    }
}

function setX(session, x) {
    session.track.style.transform = `${PAN}(${x}px, 0, 0)`;
    if (!session.indicator?.isConnected) return;
    const slot = -x / session.bounds.width;
    const points = [...session.slots.values()].filter(info => Number.isFinite(info.center))
        .sort((a, b) => a.slot - b.slot);
    if (!points.length) return;
    const before = points.slice().reverse().find(info => info.slot <= slot) || points[0];
    const after = points.find(info => info.slot >= slot) || points.at(-1);
    const progress = before.slot === after.slot ? 0 : (slot - before.slot) / (after.slot - before.slot);
    const center = before.center + (after.center - before.center) * progress;
    session.indicator.style.transform = `${PAN}(${center - 24}px, 0, 0)`;
}

function freeze(session) {
    const transform = getComputedStyle(session.track).transform;
    const x = transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41;
    clearTimeout(session.timer);
    session.track.removeEventListener('transitionend', session.onEnd);
    session.onEnd = null;
    session.generation += 1;
    session.track.style.transition = 'none';
    if (session.indicator) session.indicator.style.transition = 'none';
    setX(session, x);
    // Commit the current compositor position once before a new transition.
    // Do not read layout in the touchmove path.
    void session.track.offsetWidth;
    return x;
}

function dispose(session = motion) {
    if (!session) return;
    clearTimeout(session.timer);
    session.track.removeEventListener('transitionend', session.onEnd);
    session.layer.remove();
    session.indicator?.remove();
    if (motion === session) {
        motion = null;
        document.body.classList.remove('home-tab-motion-active');
    }
}

function newSession(timeline, key) {
    const snapshot = captureTimelineViewport(timeline);
    if (!snapshot) return null;
    const { bounds } = snapshot;
    const layer = document.createElement('div');
    layer.className = 'home-tab-motion-layer';
    markPresentationSnapshot(layer);
    Object.assign(layer.style, {
        left: bounds.left + 'px', top: bounds.top + 'px',
        width: bounds.width + 'px', height: bounds.height + 'px',
    });
    const track = document.createElement('div');
    track.className = 'home-tab-motion-track';
    layer.appendChild(track);
    document.body.appendChild(layer);
    const tabs = timeline.closest('#main-screen')?.querySelector('.timeline-tabs');
    let indicator = null;
    if (tabs) {
        indicator = document.createElement('span');
        indicator.className = 'home-tab-motion-indicator';
        indicator.setAttribute('aria-hidden', 'true');
        tabs.append(indicator);
    }
    const session = { timeline, viewer: getCurrentUser()?.id, bounds, layer, track, tabs, indicator,
        slots: new Map(), pending: new Map(), x: 0, timer: null, onEnd: null, generation: 0 };
    addPane(session, key, 0, snapshot, { clone: false });
    setX(session, 0);
    document.body.classList.add('home-tab-motion-active');
    motion = session;
    return session;
}

function addPane(session, key, slot, snapshot, { clone = true } = {}) {
    const pane = document.createElement('div');
    pane.className = 'home-tab-motion-pane';
    pane.dataset.tabMotionKey = key;
    pane.style.left = `${slot * session.bounds.width}px`;
    if (matchesBounds(snapshot, session.bounds)) {
        pane.appendChild(clone ? snapshot.pane.cloneNode(true) : snapshot.pane);
    } else {
        pane.innerHTML = '<div class="spinner" aria-hidden="true"></div>';
    }
    session.track.appendChild(pane);
    const info = { slot, pane };
    session.slots.set(key, info);
    updateIndicatorCenters(session);
    return info;
}

function paneFor(session, currentKey, targetKey, direction, snapshot) {
    if (session.slots.has(targetKey)) return session.slots.get(targetKey);
    const old = session.slots.get(currentKey);
    let slot = old.slot + direction;
    // On an interrupted distant tap, an earlier pane may still occupy the
    // adjacent slot. Never replace any pane that is currently visible.
    const occupied = new Set([...session.slots.values()].map(info => info.slot));
    while (occupied.has(slot)) slot += direction;
    return addPane(session, targetKey, slot, snapshot);
}

export function beginHomeTabGesture(timeline, key) {
    if (!timeline || !key) return null;
    if (motion && (motion.timeline !== timeline || !motion.slots.has(key))) dispose();
    const session = motion || newSession(timeline, key);
    if (!session) return null;
    session.x = freeze(session);
    return { session, key, origin: session.x };
}

export function dragHomeTabGesture(gesture, targetKey, direction, dx, snapshot) {
    const { session, key, origin } = gesture;
    if (motion !== session) return;
    const width = session.bounds.width;
    if (targetKey) paneFor(session, key, targetKey, direction, snapshot);
    // The current animation position is the gesture origin. Reversing an
    // in-flight transition must not jump to the logical tab's x=0 first.
    const desired = origin + dx;
    const slots = [...session.slots.values()].map(info => -info.slot * width);
    const min = Math.min(...slots), max = Math.max(...slots);
    session.x = Math.min(max, Math.max(min, desired));
    setX(session, session.x);
}

function settle(session, key, frozenX = null) {
    const target = session.slots.get(key);
    if (!target || motion !== session) return;
    const destination = -target.slot * session.bounds.width;
    const from = frozenX ?? freeze(session);
    const generation = session.generation;
    let arrived = false;
    let ready = !session.pending.has(key);
    const current = () => motion === session && session.generation === generation;
    const release = () => {
        if (current() && arrived && ready) dispose(session);
    };
    // A cold destination starts moving immediately. If its rows must be
    // reconstructed, keep its actual loading pane at the endpoint until
    // pagination and restoration have finished. Never expose an unanchored
    // first page midway through the loading/restoration process.
    if (!ready) session.pending.get(key).then(() => { ready = true; release(); });
    const finish = (event) => {
        if (event && (event.target !== session.track || event.propertyName !== 'transform')) return;
        if (!current() || arrived) return;
        arrived = true;
        clearTimeout(session.timer);
        session.track.removeEventListener('transitionend', finish);
        release();
    };
    session.onEnd = finish;
    session.track.addEventListener('transitionend', finish);
    if (Math.abs(from - destination) < .5) {
        setX(session, destination);
        session.timer = setTimeout(finish, 0);
    } else {
        const transition = `transform ${SETTLE_MS}ms ${EASE}`;
        session.track.style.transition = transition;
        if (session.indicator) session.indicator.style.transition = transition;
        setX(session, destination);
        session.timer = setTimeout(finish, SETTLE_MS + 65);
    }
}

export function cancelHomeTabGesture(gesture) {
    if (gesture && motion === gesture.session) settle(gesture.session, gesture.key);
}

export function switchHomeTabMotion(timeline, currentKey, targetKey, direction, snapshot, change) {
    if (!timeline || !direction || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        dispose();
        return Promise.resolve(change());
    }
    if (motion && (motion.timeline !== timeline || !motion.slots.has(currentKey))) dispose();
    const session = motion || newSession(timeline, currentKey);
    if (!session) return Promise.resolve(change());
    // Stop any existing compositor animation at the instant of the new
    // input, before potentially expensive row attachment/anchor restoration.
    const from = freeze(session);
    const target = paneFor(session, currentKey, targetKey, direction, snapshot);
    let result;
    try {
        result = change();
    } catch (error) {
        dispose(session);
        throw error;
    }
    // The transition itself only transforms the viewport track. The live
    // target is already restored synchronously when its rows were retained.
    // For a cold pane keep its loading state until the actual rows arrive.
    if (!matchesBounds(snapshot, session.bounds) && target.pane.querySelector('.spinner')) {
        const captured = captureTimelineViewport(timeline);
        if (captured?.pane.querySelector('.post, .timeline-skeleton')) {
            target.pane.replaceChildren(captured.pane);
        }
    }
    updateIndicatorCenters(session);
    const ready = Promise.resolve(result).catch(() => {});
    session.pending.set(targetKey, ready);
    void ready.then(() => {
        if (session.pending.get(targetKey) === ready) session.pending.delete(targetKey);
    });
    settle(session, targetKey, from);
    return Promise.resolve(result);
}

// Route exit, rotation, and modal/navigation changes cannot leave a stale
// visual overlay covering another account/screen.
window.addEventListener('hashchange', () => dispose(), true);
window.addEventListener('pagehide', () => dispose());
window.addEventListener('resize', () => dispose());
document.addEventListener('current-user-change', () => {
    if (motion && motion.viewer !== getCurrentUser()?.id) dispose();
});
new MutationObserver(() => {
    if (document.body.dataset.activeScreen !== 'main-screen') dispose();
}).observe(document.body, { attributes: true, attributeFilter: ['data-active-screen'] });
document.addEventListener('click', event => {
    if (motion && event.target.closest?.('#timeline')) {
        event.preventDefault();
        event.stopImmediatePropagation();
    }
}, true);
