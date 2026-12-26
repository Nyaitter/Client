import { t } from './i18n.js';
import { createViewportObserver } from '../utils/viewport.js';

/**
 * 一覧と過去ログは同じ状態遷移を使う。次のページ位置は取得側が成功時だけ進める。
 * @param {HTMLElement} parent
 * @param {{signal: AbortSignal, isCurrent: () => boolean, label: string,
 *   load: (marker: HTMLElement) => Promise<'ready'|'manual'|'done'>}} options
 */
export function createDmPager(parent, { signal, isCurrent, label, load }) {
    const marker = document.createElement('div');
    marker.className = 'dm-load-more-container';
    marker.setAttribute('aria-live', 'polite');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dm-load-more-btn';
    button.textContent = label;
    marker.append(button);
    parent.append(marker);

    let phase = 'ready';
    let pending = null;
    let resumePending = false;
    const active = () => isCurrent() && marker.isConnected;
    const observer = createViewportObserver((entries) => {
        if (phase === 'ready' && entries.at(-1)?.isIntersecting) void next();
    });

    const run = async () => {
        observer.disconnect();
        phase = 'loading';
        marker.setAttribute('aria-busy', 'true');
        button.textContent = t('common.loading');
        button.disabled = true;
        try {
            phase = await load(marker);
            if (!active()) return false;
            if (phase === 'done') {
                marker.remove();
                return false;
            }
            button.textContent = label;
            return phase === 'ready';
        } catch (error) {
            if (!active()) return false;
            console.error('DMの読み込みに失敗:', error);
            phase = error?.status >= 400 && error.status < 500 ? 'manual' : 'failed';
            button.textContent = t('dmscreen.load_failed_retry');
            return false;
        } finally {
            marker.removeAttribute('aria-busy');
            button.disabled = false;
        }
    };

    const next = () => {
        if (pending) return pending;
        if (!active()) return Promise.resolve(false);
        pending = run().finally(() => {
            pending = null;
            const resume = resumePending;
            resumePending = false;
            if (!active()) return;
            // タブで絞ると次ページ取得後も末尾が画面内に残る。毎回交差を判定し直す。
            if (phase === 'ready') observer.observe(marker);
            if (resume && phase === 'failed') recover();
        });
        return pending;
    };

    const recover = () => {
        if (!active() || !navigator.onLine || document.visibilityState !== 'visible') return;
        if (phase === 'loading') resumePending = true;
        if (phase === 'failed') void next();
    };
    button.addEventListener('click', next, { signal });
    window.addEventListener('online', recover, { signal });
    window.addEventListener('pageshow', (event) => { if (event.persisted) recover(); }, { signal });
    document.addEventListener('visibilitychange', recover, { signal });
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    observer.observe(marker);
    return { marker, next };
}
