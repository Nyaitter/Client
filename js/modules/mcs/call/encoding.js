// setParameters transactions are invalidated by a second getParameters or SDP
// change. Only keep the latest requested profile while a write is pending.
const jobs = new WeakMap();

export function tuneEncoding(sender, profile, { screen = false, videoCap = Infinity } = {}) {
    if (!sender?.track || !profile || !sender.setParameters || !sender.getParameters) return;
    const job = jobs.get(sender) || {};
    jobs.set(sender, job);
    job.next = { profile, screen, videoCap };
    if (job.busy) return;
    job.busy = true;
    void apply(sender, job);
}

async function apply(sender, job) {
    while (job.next && sender.track) {
        const { profile, screen, videoCap } = job.next;
        const track = sender.track;
        job.next = null;
        try {
            const params = sender.getParameters();
            const encoding = params.encodings?.[0];
            if (!encoding) continue;
            const audio = track.kind === 'audio';
            const bitrate = audio ? profile.audioBitrate : Math.max(100000, Math.round(Math.min(videoCap, screen ? profile.screenBitrate : profile.videoBitrate)));
            const fps = screen ? profile.screenFramerate : videoCap < 500000 ? Math.min(15, profile.framerate) : profile.framerate;
            const degradation = screen ? profile.screenDegradationPreference : videoCap < 500000 ? 'maintain-framerate' : profile.degradationPreference;
            const priority = audio ? 'high' : screen ? 'medium' : 'low';
            if (encoding.maxBitrate === bitrate && encoding.priority === priority &&
                (audio || (encoding.maxFramerate === fps && params.degradationPreference === degradation))) continue;
            encoding.maxBitrate = bitrate;
            encoding.networkPriority = priority;
            encoding.priority = priority;
            if (!audio) {
                encoding.maxFramerate = fps;
                params.degradationPreference = degradation;
            }
            await sender.setParameters(params);
            job.warned = false;
        } catch (error) {
            if (sender.track !== track || track.readyState === 'ended') continue;
            if (error.name === 'InvalidStateError' || error.name === 'InvalidModificationError') {
                // The next stable negotiation applies the current profile.
                continue;
            }
            if (!job.warned) console.warn('[media] sender tuning failed', error);
            job.warned = true;
        }
    }
    job.busy = false;
}
