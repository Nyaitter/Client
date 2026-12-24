// Call quality model: Fast / Auto / Super selector with continuous quality for Auto.

export const QUALITY_MODES = ['fast', 'auto', 'super'];
export const DEFAULT_QUALITY_MODE = 'auto';
export const QUALITY_SLIDER_STEPS = QUALITY_MODES.length - 1;

const ANCHORS = [
    { q: 0.00, audioBitrate: 24000, ptime: 10, minptime: 10, baseJitterMs: 30, videoHeight: 480, framerate: 24, videoBitrate: 300000, screenBitrate: 900000, screenFramerate: 15 },
    { q: 0.25, audioBitrate: 48000, ptime: 20, minptime: 10, baseJitterMs: 40, videoHeight: 720, framerate: 30, videoBitrate: 1000000, screenBitrate: 2000000, screenFramerate: 15 },
    { q: 0.50, audioBitrate: 96000, ptime: 20, minptime: 10, baseJitterMs: 60, videoHeight: 1080, framerate: 30, videoBitrate: 2200000, screenBitrate: 3500000, screenFramerate: 30 },
    { q: 0.75, audioBitrate: 160000, ptime: 20, minptime: 10, baseJitterMs: 80, videoHeight: 1080, framerate: 30, videoBitrate: 4000000, screenBitrate: 5500000, screenFramerate: 30 },
    { q: 1.00, audioBitrate: 256000, ptime: 20, minptime: 10, baseJitterMs: 110, videoHeight: 1440, framerate: 60, videoBitrate: 7000000, screenBitrate: 9000000, screenFramerate: 30 },
];

const NUMERIC_KEYS = ['audioBitrate', 'ptime', 'minptime', 'baseJitterMs', 'videoHeight', 'framerate', 'videoBitrate', 'screenBitrate', 'screenFramerate'];

const AUTO_CENTER = 0.5;
const AUTO_SPAN = 0.9;
const AUTO_MIN_Q = 0.05;
const AUTO_MAX_Q = 0.95;
const AUTO_STEP_LIMIT = 0.08;
const AUTO_DEADBAND = 0.02;
// Super stays fixed unless the link is failing at this level.
const SUPER_FALLBACK_Q = 0.85;
const SUPER_FAILURE_LOSS = 0.2;
const SUPER_FAILURE_RTT = 1.2;
const SUPER_FAILURE_S = 0.15;

const finiteNumber = (value, fallback = 0) => {
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) ? n : fallback;
};

const nonNegative = (value) => Math.max(0, finiteNumber(value, 0));

const positive = (value, fallback) => {
    const n = finiteNumber(value, fallback);
    return n > 0 ? n : fallback;
};

export function clamp01(value) {
    const n = finiteNumber(value, 0);
    if (Number.isNaN(n)) return 0;
    return Math.min(1, Math.max(0, n));
}

export function normalizeQualityMode(value) {
    if (typeof value === 'string') {
        const lower = value.trim().toLowerCase();
        if (QUALITY_MODES.includes(lower)) return lower;
        if (lower === '0' || lower === '1' || lower === '2') return QUALITY_MODES[Number(lower)];
    }
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= QUALITY_SLIDER_STEPS) {
        return QUALITY_MODES[value];
    }
    return DEFAULT_QUALITY_MODE;
}

export function modeToSlider(mode) {
    return QUALITY_MODES.indexOf(normalizeQualityMode(mode));
}

export function sliderToMode(value) {
    const n = finiteNumber(value, NaN);
    if (Number.isNaN(n)) return DEFAULT_QUALITY_MODE;
    const index = Math.max(0, Math.min(QUALITY_SLIDER_STEPS, Math.round(n)));
    return QUALITY_MODES[index];
}

export function modeLabel(mode) {
    const normalized = normalizeQualityMode(mode);
    return normalized === 'fast' ? 'Fast' : normalized === 'super' ? 'Super' : 'Auto';
}

function interpolateNumeric(q, key) {
    for (let i = 1; i < ANCHORS.length; i++) {
        const prev = ANCHORS[i - 1];
        const next = ANCHORS[i];
        if (q <= next.q) {
            const ratio = (q - prev.q) / (next.q - prev.q);
            return prev[key] + (next[key] - prev[key]) * ratio;
        }
    }
    return ANCHORS[ANCHORS.length - 1][key];
}

/**
 * Continuous parameter set for q ∈ [0, 1]. 0 = Fast, 0.5 = Auto center, 1 = Super.
 */
export function buildQualityParams(q, options = {}) {
    const audioMode = options && options.audioMode === 'music' ? 'music' : 'voice';
    const quality = clamp01(q);
    const numeric = {};
    for (const key of NUMERIC_KEYS) numeric[key] = interpolateNumeric(quality, key);
    const stereo = quality >= 0.625 || audioMode === 'music';
    const params = {
        q: quality,
        audioBitrate: Math.round(numeric.audioBitrate / 1000) * 1000,
        audioBitrateKbps: Math.round(numeric.audioBitrate / 1000),
        stereo,
        channels: stereo ? 2 : 1,
        ptime: numeric.ptime < 15 ? 10 : 20,
        minptime: Math.round(numeric.minptime),
        dtx: audioMode === 'voice' && quality < 0.375 && !stereo,
        fec: true,
        red: quality >= 0.5,
        baseJitterMs: Math.round(numeric.baseJitterMs),
        videoHeight: Math.round(numeric.videoHeight / 2) * 2,
        framerate: Math.round(numeric.framerate),
        videoBitrate: Math.round(numeric.videoBitrate),
        screenBitrate: Math.round(numeric.screenBitrate),
        screenFramerate: Math.round(numeric.screenFramerate),
        degradationPreference: quality < 0.375 ? 'maintain-framerate' : quality < 0.625 ? 'balanced' : 'maintain-resolution',
        screenDegradationPreference: 'maintain-resolution',
    };
    return params;
}

/**
 * Network health s ∈ [0, 1] from loss, RTT, jitter and available outgoing bitrate.
 */
export function computeHealthScore(sample = {}, options = {}) {
    const data = sample && typeof sample === 'object' ? sample : {};
    const requiredBitrate = positive(options?.requiredBitrate, 96000);
    const loss = clamp01(nonNegative(data.loss));
    const rtt = nonNegative(data.rtt);
    const jitter = nonNegative(data.jitter);
    const rawAvailable = typeof data.availableOutgoingBitrate === 'number' ? data.availableOutgoingBitrate : NaN;
    const available = Number.isNaN(rawAvailable) ? Infinity : Number.isFinite(rawAvailable) ? Math.max(0, rawAvailable) : Infinity;
    const pLoss = clamp01(loss / 0.10);
    const pRtt = clamp01((rtt - 0.08) / 0.42);
    const pJitter = clamp01((jitter - 0.01) / 0.09);
    const pBw = Number.isFinite(available)
        ? clamp01(1 - available / requiredBitrate)
        : 0;
    return clamp01(1 - (0.35 * pLoss + 0.25 * pRtt + 0.20 * pJitter + 0.20 * pBw));
}

export function autoQualityForHealth(s) {
    return Math.max(AUTO_MIN_Q, Math.min(AUTO_MAX_Q, AUTO_CENTER + (clamp01(s) - 0.5) * AUTO_SPAN));
}

export function isSuperFallback(sample = {}, s = 1) {
    const data = sample && typeof sample === 'object' ? sample : {};
    const loss = nonNegative(data.loss);
    const rtt = nonNegative(data.rtt);
    return loss >= SUPER_FAILURE_LOSS || rtt >= SUPER_FAILURE_RTT || clamp01(s) <= SUPER_FAILURE_S;
}

export function computeAdaptiveJitterMs(rttSec = 0, loss = 0, jitterSec = 0, baseMs = 60, q = 0.5) {
    const rtt = nonNegative(rttSec);
    const lossRate = clamp01(nonNegative(loss));
    const jitter = nonNegative(jitterSec);
    const base = nonNegative(baseMs);
    const jitterTerm = Math.max(0, jitter * 1000 * 3);
    const lossTerm = lossRate >= 0.08 ? 50 : lossRate >= 0.04 ? 25 : lossRate >= 0.015 ? 10 : 0;
    const rttTerm = rtt >= 0.35 ? 25 : rtt >= 0.2 ? 10 : 0;
    const floor = clamp01(q) >= 0.85 ? 40 : 20;
    return Math.max(floor, Math.min(260, Math.round(base + jitterTerm + lossTerm + rttTerm)));
}

/**
 * Controller for the three-way selector.
 * fast: fixed low-latency profile. auto: continuous q from 1-second getStats samples.
 * super: fixed high quality profile with an extreme-failure safety fallback.
 */
export function createAdaptiveQualityController({ onChange } = {}) {
    let mode = DEFAULT_QUALITY_MODE;
    let initialized = false;
    let s = 1;
    let q = 0.5;
    let emaRtt = 0;
    let emaLoss = 0;
    let emaJitter = 0;
    let audioMode = 'voice';
    let lastKey = '';

    const baseQFor = (nextMode) => nextMode === 'fast' ? 0 : nextMode === 'super' ? 1 : (initialized ? autoQualityForHealth(s) : 0.5);

    const snapshotOf = () => {
        const params = buildQualityParams(q, { audioMode });
        return {
            mode,
            q,
            health: s,
            auto: mode === 'auto',
            audioBitrate: params.audioBitrate,
            audioBitrateKbps: params.audioBitrateKbps,
            jitterBufferMs: computeAdaptiveJitterMs(emaRtt, emaLoss, emaJitter, params.baseJitterMs, q),
            rttMs: Math.round(emaRtt * 1000),
            lossPct: Number((emaLoss * 100).toFixed(1)),
            jitterMs: Math.round(emaJitter * 1000),
            params,
            superFallback: mode === 'super' && q < 1,
        };
    };

    const emit = (snapshot) => {
        const key = `${snapshot.mode}:${snapshot.q.toFixed(3)}:${audioMode}`;
        if (key === lastKey) return snapshot;
        lastKey = key;
        try { onChange?.(snapshot); } catch (error) { console.warn('[quality] change handler failed:', error); }
        return snapshot;
    };

    const reset = () => {
        initialized = false;
        s = 1;
        q = baseQFor(mode);
        emaRtt = 0;
        emaLoss = 0;
        emaJitter = 0;
        lastKey = '';
    };

    const setMode = (next, options = {}) => {
        const opts = options && typeof options === 'object' ? options : {};
        mode = normalizeQualityMode(next);
        if (opts.audioMode) audioMode = opts.audioMode === 'music' ? 'music' : 'voice';
        q = baseQFor(mode);
        const snapshot = snapshotOf();
        lastKey = `${snapshot.mode}:${snapshot.q.toFixed(3)}:${audioMode}`;
        return snapshot;
    };

    const update = (sample = {}, options = {}) => {
        const data = sample && typeof sample === 'object' ? sample : {};
        const opts = options && typeof options === 'object' ? options : {};
        if (opts.mode) mode = normalizeQualityMode(opts.mode);
        if (opts.audioMode) audioMode = opts.audioMode === 'music' ? 'music' : 'voice';
        const rtt = nonNegative(data.rtt);
        const loss = clamp01(nonNegative(data.loss));
        const jitter = nonNegative(data.jitter);
        const available = typeof data.availableOutgoingBitrate === 'number' && !Number.isNaN(data.availableOutgoingBitrate)
            ? Math.max(0, data.availableOutgoingBitrate)
            : Infinity;
        const firstSample = !initialized;

        const rawS = computeHealthScore({ loss, rtt, jitter, availableOutgoingBitrate: available }, {
            requiredBitrate: Math.max(48000, buildQualityParams(q, { audioMode }).audioBitrate),
        });

        if (firstSample) {
            initialized = true;
            s = rawS;
            emaRtt = rtt;
            emaLoss = loss;
            emaJitter = jitter;
        } else {
            const alpha = rawS < s ? 0.5 : 0.15;
            s = clamp01(s + (rawS - s) * alpha);
            emaRtt += (rtt - emaRtt) * alpha;
            emaLoss += (loss - emaLoss) * alpha;
            emaJitter += (jitter - emaJitter) * alpha;
        }

        if (mode === 'fast') {
            q = 0;
        } else if (mode === 'super') {
            q = isSuperFallback(sample, s) ? SUPER_FALLBACK_Q : 1;
        } else {
            const target = autoQualityForHealth(s);
            if (firstSample) {
                q = target;
            } else if (Math.abs(target - q) >= AUTO_DEADBAND) {
                const delta = Math.max(-AUTO_STEP_LIMIT, Math.min(AUTO_STEP_LIMIT, target - q));
                q = clamp01(q + delta);
            }
        }

        return emit(snapshotOf());
    };

    const getSnapshot = () => snapshotOf();
    const getMode = () => mode;
    const getQ = () => q;
    const getParams = () => buildQualityParams(q, { audioMode });

    return { update, setMode, reset, getSnapshot, getMode, getQ, getParams };
}
