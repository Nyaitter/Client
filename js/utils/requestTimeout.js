// AbortSignal.timeout がない WebKit でも、通信の終了時にタイマーを解放する。
export async function withRequestTimeout(ms, request) {
    if (typeof globalThis.AbortSignal?.timeout === 'function') {
        return request(AbortSignal.timeout(ms));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
        controller.abort(new DOMException('Request timed out', 'TimeoutError'));
    }, ms);
    try {
        return await request(controller.signal);
    } finally {
        clearTimeout(timer);
    }
}
