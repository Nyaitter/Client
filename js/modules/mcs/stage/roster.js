// Stage roster helpers: normalization, keyed diff and speaker/listener partition.
// There is intentionally no audience cap anywhere in this module.

import { serverRoleOf } from './roles.js';

export function normalizeRosterEntry(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const userId = raw.user_id ?? raw.userId ?? raw.id;
    if (userId === undefined || userId === null || userId === '') return null;
    // Reject structured ids (objects/arrays/functions) that would otherwise collapse to
    // the same "[object Object]" key and merge unrelated participants.
    if (typeof userId === 'object' || typeof userId === 'function' || typeof userId === 'symbol') return null;
    const safeString = (value, fallback = '') => (typeof value === 'symbol' ? fallback : String(value ?? fallback));
    return {
        user_id: typeof userId === 'string' ? userId.trim() : userId,
        name: safeString(raw.name),
        handle: safeString(raw.handle ?? raw.name),
        nyaitter_id: raw.nyaitter_id ?? null,
        handle_id: raw.handle_id ?? null,
        guest: Boolean(raw.guest),
        role: serverRoleOf(raw),
        muted: Boolean(raw.muted),
        camera: Boolean(raw.camera),
        chat_disabled: Boolean(raw.chat_disabled),
        force_muted: Boolean(raw.force_muted),
        force_camera_off: Boolean(raw.force_camera_off),
        force_pinned: Boolean(raw.force_pinned),
        screen_stream_id: raw.screen_stream_id ?? null,
        screen_track_id: raw.screen_track_id ?? null,
        screen_label: raw.screen_label ?? null,
        display_ranks: Array.isArray(raw.display_ranks) ? raw.display_ranks : [],
    };
}

export function normalizeRoster(roster) {
    const list = Array.isArray(roster) ? roster : [];
    const seen = new Set();
    const out = [];
    for (const raw of list) {
        let entry = null;
        try { entry = normalizeRosterEntry(raw); } catch (_) { entry = null; }
        if (!entry) continue;
        const key = String(entry.user_id);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push(entry);
    }
    return out;
}

export function rosterMap(roster) {
    const map = new Map();
    for (const entry of Array.isArray(roster) ? roster : []) {
        if (entry && typeof entry === 'object') map.set(String(entry.user_id), entry);
    }
    return map;
}

function signatureOf(entry) {
    return [
        entry.name, entry.handle, entry.nyaitter_id ?? '', entry.handle_id ?? '', entry.guest ? 'g' : 'u',
        entry.role, entry.muted, entry.camera, entry.chat_disabled, entry.force_muted,
        entry.force_camera_off, entry.force_pinned, entry.screen_stream_id ?? '', entry.screen_label ?? '',
    ].join('|');
}

const DIFF_FIELDS = ['name', 'handle', 'nyaitter_id', 'handle_id', 'guest', 'role', 'muted', 'camera', 'chat_disabled', 'force_muted', 'force_camera_off', 'force_pinned', 'screen_stream_id', 'screen_track_id', 'screen_label', 'display_ranks'];

/** Keyed diff between two rosters. Unchanged entries are not returned. */
export function diffRoster(prevRoster = [], nextRoster = []) {
    const prev = rosterMap(prevRoster);
    const next = rosterMap(nextRoster);
    const added = [];
    const removed = [];
    const updated = [];
    let unchanged = 0;
    for (const [key, entry] of next) {
        const before = prev.get(key);
        if (!before) { added.push(entry); continue; }
        const fields = [];
        for (const field of DIFF_FIELDS) {
            const a = field === 'display_ranks' ? JSON.stringify(before.display_ranks || []) : before[field];
            const b = field === 'display_ranks' ? JSON.stringify(entry.display_ranks || []) : entry[field];
            if (a !== b) fields.push(field);
        }
        if (fields.length) updated.push({ userId: key, fields, entry });
        else unchanged += 1;
    }
    for (const key of prev.keys()) if (!next.has(key)) removed.push(prev.get(key));
    return { added, removed, updated, unchanged, total: next.size };
}

/**
 * Applies an additive server patch ({revision, changed:{upsert,remove}}) on top of the
 * current roster. Old servers send the full roster only; callers fall back to diffRoster.
 */
export function applyRosterPatch(roster = [], patch = {}) {
    const changed = patch && typeof patch === 'object' ? patch.changed : null;
    const base = normalizeRoster(roster);
    if (!changed || typeof changed !== 'object') return base;
    const map = rosterMap(base);
    const upserts = Array.isArray(changed.upsert) ? changed.upsert : [];
    for (const raw of upserts) {
        const entry = normalizeRosterEntry(raw);
        if (entry) map.set(String(entry.user_id), entry);
    }
    for (const id of Array.isArray(changed.remove) ? changed.remove : []) {
        if (id === null || id === undefined || typeof id === 'object') continue;
        map.delete(String(id));
    }
    return [...map.values()];
}

/** Separates the roster into host / speakers / listeners (no size limit). */
export function partitionRoster(roster = []) {
    let host = null;
    const speakers = [];
    const listeners = [];
    for (const entry of Array.isArray(roster) ? roster : []) {
        if (!entry || typeof entry !== 'object') continue;
        if (entry.role === 'host') { if (!host) host = entry; speakers.push(entry); }
        else if (entry.role === 'speaker') speakers.push(entry);
        else listeners.push(entry);
    }
    // Host first, then speakers in roster order.
    speakers.sort((a, b) => (a.role === 'host' ? -1 : 0) - (b.role === 'host' ? -1 : 0));
    return { host, speakers, listeners, total: Array.isArray(roster) ? roster.length : 0 };
}

export function findRosterEntry(roster, userId) {
    if (userId === null || userId === undefined) return null;
    const key = String(userId);
    return (Array.isArray(roster) ? roster : []).find((entry) => String(entry?.user_id) === key) || null;
}

export function rosterSignature(roster = []) {
    return (Array.isArray(roster) ? roster : []).map((entry) => `${entry?.user_id}:${entry ? signatureOf(entry) : ''}`).join('\n');
}
