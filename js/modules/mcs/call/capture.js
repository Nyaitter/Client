// Device requests can outlive a room, a permission change or the next user action.
export function createCapture({ stream, peers, allowed, constraints, hint, changed }) {
    const requests = new Map();
    const replacing = new Map();
    let closed = false;
    const current = kind => stream?.getTracks().find(track => track.kind === kind);
    const active = kind => {
        const track = current(kind);
        return track?.readyState === 'live' && track.enabled;
    };
    const starting = kind => requests.get(kind)?.starting === true;

    function detach(track) {
        track.enabled = false;
        for (const peer of peers.values()) {
            if (peer.closed) continue;
            const sender = peer.pc.getSenders().find(item => item.track === track);
            if (sender) peer.pc.removeTrack(sender);
        }
        track.stop();
        stream.removeTrack(track);
    }

    function stop(kind, { mute = false, ended = false } = {}) {
        const pending = requests.delete(kind);
        const track = current(kind);
        if (track) {
            if (mute && track.readyState === 'live') track.enabled = false;
            else detach(track);
        }
        if (!closed && (pending || track)) changed(kind, ended ? 'ended' : 'off');
    }

    async function install(track, valid) {
        const { kind } = track;
        const previous = current(kind);
        const applied = [];
        try {
            // A peer can join while replaceTrack is in flight.
            for (const peer of peers.values()) {
                if (!valid()) return false;
                if (peer.closed) continue;
                const sender = previous && peer.pc.getSenders().find(item => item.track === previous);
                if (sender) {
                    try { await sender.replaceTrack(track); }
                    catch (error) { if (peer.closed) continue; throw error; }
                    applied.push({ peer, sender, previous });
                } else {
                    applied.push({ peer, sender: peer.pc.addTrack(track, stream) });
                }
            }
            if (!valid() || previous !== current(kind) || track.readyState !== 'live') return false;
            track.enabled = previous ? previous.enabled : true;
            if (previous) {
                stream.removeTrack(previous);
                previous.stop();
            }
            stream.addTrack(track);
            track.addEventListener('ended', () => {
                if (current(kind) === track) stop(kind, { ended: true });
            }, { once: true });
            return true;
        } finally {
            if (current(kind) !== track) {
                for (const { peer, sender, previous: prior } of applied) {
                    if (peer.closed || sender.track !== track) continue;
                    if (prior && current(kind) === prior && prior.readyState === 'live') {
                        try { await sender.replaceTrack(prior); }
                        catch (error) {
                            if (peer.closed) continue;
                            peer.pc.removeTrack(sender);
                            peer.pc.addTrack(prior, stream);
                        }
                    } else peer.pc.removeTrack(sender);
                }
            }
        }
    }

    async function start(kind, deviceId = '', { replace = false } = {}) {
        if (closed || !stream || !allowed(kind)) return false;
        const previous = current(kind);
        if (previous?.readyState === 'ended') stop(kind);
        else if (previous && !replace) {
            previous.enabled = true;
            changed(kind, 'on');
            return true;
        }
        if (replace && !current(kind)) return false;
        const token = { starting: !replace };
        const valid = () => !closed && requests.get(kind) === token && allowed(kind);
        requests.set(kind, token);
        changed(kind, 'pending');
        let next;
        let installed = false;
        try {
            const devices = await navigator.mediaDevices.getUserMedia({ [kind]: constraints(kind, deviceId) });
            for (const track of devices.getTracks()) {
                if (track.kind !== kind || next) track.stop();
                else next = track;
            }
            if (!valid()) return false;
            if (!next) throw new DOMException('Device unavailable', 'NotFoundError');
            next.enabled = false;
            next.contentHint = hint(kind);
            const pending = replacing.get(kind);
            if (pending) await pending;
            if (!valid()) return false;
            const operation = install(next, valid);
            const settled = operation.then(() => {}, () => {});
            replacing.set(kind, settled);
            try { installed = await operation; }
            finally { if (replacing.get(kind) === settled) replacing.delete(kind); }
            if (!installed && valid()) throw new DOMException('Device unavailable', 'NotReadableError');
            return installed;
        } catch (error) {
            if (valid()) throw error;
            return false;
        } finally {
            if (!installed) next?.stop();
            if (requests.get(kind) === token) {
                requests.delete(kind);
                if (!closed) changed(kind, installed ? 'started' : 'cancelled');
            }
        }
    }

    function destroy() {
        closed = true;
        requests.clear();
        for (const track of stream?.getTracks() || []) {
            track.stop();
            stream.removeTrack(track);
        }
    }

    return { active, starting, start, stop, destroy };
}
