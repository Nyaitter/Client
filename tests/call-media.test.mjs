import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCapture } from '../js/modules/mcs/call/capture.js';
import { createAudioPlayback, watchRemoteTrack } from '../js/modules/mcs/call/playback.js';
import { createRecovery, pendingSenders } from '../js/modules/mcs/call/recovery.js';
import { tuneOpusSdp } from '../js/modules/mcs/call/rtc.js';

const connected = () => ({
    connectionState: 'connected', iceConnectionState: 'connected', signalingState: 'stable', restartIce() {},
});
const stats = (packets) => new Map(Object.entries(packets).map(([id, count]) => [id, {
    type: 'inbound-rtp', kind: 'audio', trackIdentifier: id, packetsReceived: count, audioLevel: 0,
}]));
const tracks = (...ids) => ids.map(userId => ({ userId, track: { id: userId } }));

test('audio counters separate silence, muted publishers and a publisher that stops delivering packets', () => {
    const recovery = createRecovery();
    const pc = connected();
    const check = (now, expected, counts) => recovery.check({
        pc, report: stats(counts), expected, received: tracks('one', 'two'), now,
    });
    assert.equal(check(0, ['one', 'two'], { one: 4, two: 4 }), undefined);
    assert.equal(check(4000, ['one', 'two'], { one: 5, two: 5 }), undefined);
    assert.equal(check(11_000, ['one'], { one: 6, two: 5 }), undefined);
    assert.equal(check(12_000, ['one', 'two'], { one: 7, two: 5 }), undefined);
    assert.equal(check(18_500, ['one', 'two'], { one: 8, two: 5 }), 'reset');
    assert.equal(check(19_000, ['one', 'two'], { one: 9, two: 6 }), 'recovered');
    assert.equal(recovery.recovering, false);
});

test('ICE recovery waits for transient disconnection and bounds repeated restarts', () => {
    const recovery = createRecovery();
    const pc = connected();
    const check = now => recovery.check({ pc, report: stats({}), now });
    pc.connectionState = 'disconnected';
    assert.equal(check(0), undefined);
    assert.equal(check(2799), undefined);
    assert.equal(check(2800), 'ice');
    assert.equal(check(6000), undefined);
    assert.equal(check(11_800), 'reset');
    assert.equal(check(20_800), 'reset');
    assert.equal(check(29_800), 'failed');
    assert.equal(check(38_800), undefined);
    pc.connectionState = 'connected';
    assert.equal(check(39_000), 'recovered');
    assert.equal(check(51_000), undefined);
    pc.connectionState = 'disconnected';
    assert.equal(check(52_000), undefined);
    assert.equal(check(54_800), 'ice');
});

test('pending senders require a live track and a negotiated send direction', () => {
    const live = { readyState: 'live' };
    const pc = { getTransceivers: () => [
        { sender: { track: { readyState: 'ended' } }, currentDirection: 'recvonly' },
        { sender: { track: live }, currentDirection: 'sendrecv' },
    ] };
    assert.equal(pendingSenders(pc), false);
    pc.getTransceivers = () => [{ sender: { track: live }, currentDirection: 'recvonly' }];
    assert.equal(pendingSenders(pc), true);
});

class Track extends EventTarget {
    constructor(id, kind = 'audio') {
        super();
        this.id = id;
        this.kind = kind;
        this.readyState = 'live';
        this.enabled = true;
    }
    stop() { this.readyState = 'ended'; }
}

class Stream extends EventTarget {
    constructor(members = []) {
        super();
        this.members = [...members];
    }
    getTracks() { return [...this.members]; }
    addTrack(track) { this.members.push(track); }
    removeTrack(track) {
        this.members = this.members.filter(member => member !== track);
        this.dispatchEvent(Object.assign(new Event('removetrack'), { track }));
    }
}

const replaceGlobal = (t, key, value) => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else delete globalThis[key];
    });
};

test('switching microphone rolls back earlier peers when a later peer rejects', async (t) => {
    const old = new Track('old');
    const next = new Track('next');
    const extra = new Track('extra', 'video');
    const stream = new Stream([old]);
    const history = [];
    const senderOne = { track: old, async replaceTrack(track) { history.push(track.id); this.track = track; } };
    const senderTwo = { track: old, async replaceTrack() { throw new DOMException('Rejected', 'InvalidModificationError'); } };
    const peers = new Map([senderOne, senderTwo].map((sender, index) => [index, { pc: { getSenders: () => [sender] } }]));
    replaceGlobal(t, 'navigator', { mediaDevices: { getUserMedia: async () => new Stream([next, extra]) } });
    const phases = [];
    const capture = createCapture({
        stream, peers, allowed: () => true, constraints: (_, device) => ({ deviceId: { exact: device } }),
        hint: () => 'speech', changed: (_, phase) => phases.push(phase),
    });
    await assert.rejects(capture.start('audio', 'new', { replace: true }), { name: 'InvalidModificationError' });
    assert.deepEqual(history, ['next', 'old']);
    assert.deepEqual(stream.getTracks(), [old]);
    assert.equal(capture.active('audio'), true);
    assert.equal(next.readyState, 'ended');
    assert.equal(extra.readyState, 'ended');
    assert.deepEqual(phases, ['pending', 'cancelled']);
});

test('cancelling capture discards a device that becomes available after leaving', async (t) => {
    let grant;
    replaceGlobal(t, 'navigator', {
        mediaDevices: { getUserMedia: () => new Promise(resolve => { grant = resolve; }) },
    });
    const stream = new Stream();
    const phases = [];
    const capture = createCapture({
        stream, peers: new Map(), allowed: () => true, constraints: () => true,
        hint: () => 'speech', changed: (_, phase) => phases.push(phase),
    });
    const pending = capture.start('audio');
    assert.equal(capture.starting('audio'), true);
    capture.destroy();
    const late = new Track('late');
    grant(new Stream([late]));
    assert.equal(await pending, false);
    assert.equal(late.readyState, 'ended');
    assert.deepEqual(stream.getTracks(), []);
    assert.deepEqual(phases, ['pending']);
});

test('a temporary remote mute preserves playback until the stream removes the track', () => {
    const track = new Track('remote');
    const stream = new Stream([track]);
    let removed = 0;
    watchRemoteTrack(track, stream, () => { removed++; });
    track.dispatchEvent(new Event('mute'));
    track.dispatchEvent(new Event('unmute'));
    assert.equal(removed, 0);
    stream.removeTrack(track);
    track.dispatchEvent(new Event('ended'));
    assert.equal(removed, 1);
});

test('playback keeps one sink per track and combines independent participant and master volumes', async (t) => {
    const elements = [];
    class AudioElement extends EventTarget {
        paused = true;
        muted = false;
        volume = 1;
        dataset = {};
        playCount = 0;
        async play() { this.playCount++; this.paused = false; }
        pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
        remove() { elements.splice(elements.indexOf(this), 1); }
    }
    replaceGlobal(t, 'document', Object.assign(new EventTarget(), { createElement: () => new AudioElement() }));
    replaceGlobal(t, 'window', new EventTarget());
    replaceGlobal(t, 'MediaStream', Stream);
    const playback = createAudioPlayback({ append: el => elements.push(el) }, () => {});
    const one = new Track('first');
    const two = new Track('second');
    playback.attach(one, 11, { volume: 0.8 });
    playback.attach(one, 11, { volume: 0.8 });
    playback.attach(two, 22, { volume: 0.5 });
    await playback.resume();
    assert.equal(elements.length, 2);
    assert.deepEqual(elements.map(el => el.playCount), [1, 1]);
    playback.setMaster({ volume: 0.5 });
    assert.deepEqual(elements.map(el => el.volume), [0.4, 0.25]);
    playback.configure(11, { volume: 0.6, muted: true });
    assert.deepEqual(elements.map(el => [el.volume, el.muted]), [[0.3, true], [0.25, false]]);
    playback.setMaster({ muted: true });
    assert.deepEqual(elements.map(el => el.muted), [true, true]);
    playback.setMaster({ muted: false });
    assert.deepEqual(elements.map(el => el.muted), [true, false]);
    playback.destroy();
    assert.equal(elements.length, 0);
});

test('Opus tuning applies separately to each relayed audio section and leaves video intact', () => {
    const first = ['m=audio 9 UDP/TLS/RTP/SAVPF 111 63', 'a=mid:alice',
        'a=rtpmap:111 opus/48000/2', 'a=fmtp:111 minptime=10;vendor-mode=1',
        'a=rtpmap:63 red/48000/2', 'a=ptime:10', 'a=ptime:60', ''].join('\r\n');
    const video = ['m=video 9 UDP/TLS/RTP/SAVPF 111', 'a=mid:camera',
        'a=rtpmap:111 VP8/90000', 'a=fmtp:111 vendor-mode=2', ''].join('\r\n');
    const second = ['m=audio 9 UDP/TLS/RTP/SAVPF 111 63', 'a=mid:bob',
        'a=rtpmap:111 opus/48000/2', 'a=rtpmap:63 red/48000/2', ''].join('\r\n');
    const tuned = tuneOpusSdp('v=0\r\n' + first + video + second, {
        audioBitrate: 96000, ptime: 20, fec: true, red: true,
    }, 'music');
    const [, audioOne, videoSection, audioTwo] = tuned.split(/(?=^m=)/m);
    for (const audio of [audioOne, audioTwo]) {
        assert.match(audio, /^m=audio 9 UDP\/TLS\/RTP\/SAVPF 63 111\r\n/);
        assert.match(audio, /^a=fmtp:111 .*useinbandfec=1.*maxaveragebitrate=96000.*stereo=1/m);
        assert.equal([...audio.matchAll(/^a=ptime:20\r?$/gm)].length, 1);
    }
    assert.match(audioOne, /vendor-mode=1/);
    assert.equal(videoSection, video);
});
