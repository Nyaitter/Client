let trendsCache = null;
let trendsRequest = null;
let trendsGeneration = 0;

export function invalidateExploreTrends() {
    trendsCache = null;
    trendsRequest = null;
    trendsGeneration += 1;
}

export function getExploreTrendsGeneration() {
    return trendsGeneration;
}

export function readExploreTrendsCache() {
    return trendsCache && trendsCache.expiresAt > Date.now()
        ? trendsCache.value
        : null;
}

export function writeExploreTrendsCache(value, ttlMs) {
    trendsCache = {
        value,
        expiresAt: Date.now() + ttlMs,
    };
}

export function getOrStartExploreTrendsRequest(factory) {
    if (!trendsRequest) {
        const request = factory().finally(() => {
            if (trendsRequest === request) trendsRequest = null;
        });
        trendsRequest = request;
    }
    return trendsRequest;
}
