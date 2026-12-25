import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const root = new URL('..', import.meta.url).pathname;
const load = (rel) => import(pathToFileURL(join(root, rel)).href);

function memoryStorage() {
    const map = new Map();
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => { map.set(key, String(value)); },
        removeItem: (key) => { map.delete(key); },
        clear: () => map.clear(),
    };
}

globalThis.localStorage = memoryStorage();
const ringtones = await load('js/modules/mcs/sound/ringtones.js');

test('既定の着信音は Dusk、コール音は Dawn', () => {
    localStorage.clear();
    assert.equal(ringtones.DEFAULT_INCOMING_RINGTONE_ID, 'pack:dusk');
    assert.equal(ringtones.DEFAULT_OUTGOING_RINGTONE_ID, 'pack:dawn');
    assert.equal(ringtones.getSelectedRingtone(), 'pack:dusk');
    assert.equal(ringtones.getSelectedRingtone('incoming'), 'pack:dusk');
    assert.equal(ringtones.getSelectedRingtone('outgoing'), 'pack:dawn');
});

test('古い合成音 ID（classic など）は安全に既定へフォールバックする', () => {
    localStorage.clear();
    localStorage.setItem('nyaitter_call_ringtone', 'classic');
    localStorage.setItem('nyaitter_call_calling_sound', 'chime');
    assert.equal(ringtones.getSelectedRingtone('incoming'), 'pack:dusk');
    assert.equal(ringtones.getSelectedRingtone('outgoing'), 'pack:dawn');
    assert.equal(ringtones.setSelectedRingtone('classic', 'incoming'), 'pack:dusk');
    assert.equal(ringtones.setSelectedRingtone('retro', 'outgoing'), 'pack:dawn');
    for (const legacy of ['classic', 'chime', 'soft', 'pulse', 'retro', '', null, undefined, 42]) {
        assert.equal(ringtones.isKnownRingtoneId(legacy), false);
        assert.equal(ringtones.normalizeRingtoneId(legacy, 'incoming'), 'pack:dusk');
        assert.equal(ringtones.normalizeRingtoneId(legacy, 'outgoing'), 'pack:dawn');
    }
});

test('着信音とコール音は別々に保存できる', () => {
    localStorage.clear();
    ringtones.setSelectedRingtone('pack:blue-hour', 'incoming');
    ringtones.setSelectedRingtone('pack:mist', 'outgoing');
    assert.equal(localStorage.getItem('nyaitter_call_ringtone'), 'pack:blue-hour');
    assert.equal(localStorage.getItem('nyaitter_call_calling_sound'), 'pack:mist');
    assert.equal(ringtones.getSelectedRingtone('incoming'), 'pack:blue-hour');
    assert.equal(ringtones.getSelectedRingtone('outgoing'), 'pack:mist');
    ringtones.setSelectedRingtone('pack:dawn', 'incoming');
    assert.equal(ringtones.getSelectedRingtone('incoming'), 'pack:dawn');
    assert.equal(ringtones.getSelectedRingtone('outgoing'), 'pack:mist');
    assert.equal(ringtones.setSelectedRingtone('mute', 'incoming'), 'mute');
    assert.equal(ringtones.getSelectedRingtone('incoming'), 'mute');
});

test('カスタム音は両方で選べ、削除すると既定へ戻る', () => {
    localStorage.clear();
    ringtones.setSelectedRingtone('custom:abc', 'incoming');
    assert.equal(ringtones.getSelectedRingtone('incoming'), 'custom:abc');
    ringtones.setSelectedRingtone('custom:abc', 'outgoing');
    assert.equal(ringtones.getSelectedRingtone('outgoing'), 'custom:abc');
    assert.equal(ringtones.isKnownRingtoneId('custom:abc'), true);
    assert.equal(ringtones.isKnownRingtoneId('pack:dusk'), true);
    assert.equal(ringtones.isKnownRingtoneId('pack:'), false);
    assert.equal(ringtones.isKnownRingtoneId('custom:'), false);
});

test('古い合成音プリセットはソースから完全に削除されている', async () => {
    assert.equal('BUILTIN_RINGTONES' in ringtones, false);
    const source = await readFile(join(root, 'js/modules/mcs/sound/ringtones.js'), 'utf8');
    for (const preset of ['classic', 'chime', 'pulse', 'retro', 'createOscillator', 'PATTERNS', 'playTone']) {
        assert.equal(source.includes(preset), false, preset);
    }
    assert.equal(source.includes('nyaitter_call_calling_sound'), true);
});
