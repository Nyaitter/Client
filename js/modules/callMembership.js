import { t } from './i18n.js';

let requestSequence = 0;

// ルーム1つの参加状態。接続待ちから応答まで同じ要求を持ち、古い応答は採用しない。
export function createCallMembership({ waitForOpen, send, mediaState, onChange, onRejoin, onJoined }) {
    let phase = 'idle';
    let pending = null;

    function transition(next, message = '') {
        clearTimeout(pending?.timeout);
        pending = null;
        phase = next;
        if (next !== 'closed') onChange(message);
    }

    function leave() {
        try { send('call:leave'); }
        catch (_) { /* 切断時も手元では退出を完了する。 */ }
    }

    function decline(message) {
        transition(phase === 'rejoining' ? 'rejoin-failed' : 'join-failed', message);
    }

    function watch() {
        if (phase !== 'idle' && phase !== 'watch-interrupted') return;
        transition('watching');
        try { send('call:watch'); }
        catch (error) { transition('watch-interrupted', error.message); }
    }

    async function join() {
        if (!['idle', 'watching', 'join-failed', 'rejoin-failed', 'interrupted'].includes(phase)) return;
        const recovering = membership.retained;
        transition(recovering ? 'rejoining' : 'joining');
        const request = {};
        pending = request;
        try {
            if (recovering) onRejoin();
            await waitForOpen();
            if (pending !== request) return;
            request.id = `${Date.now()}-${++requestSequence}`;
            request.timeout = setTimeout(() => {
                if (pending !== request) return;
                leave();
                decline(t('call.join_failed_retry'));
            }, 10000);
            send('call:join', { request_id: request.id, ...mediaState() });
        } catch (error) {
            if (pending === request) decline(error.message);
        }
    }

    const membership = {
        watch,
        join,
        get joined() { return phase === 'joined'; },
        // サーバーに再参加する間もバー・音声・チャットの下書きは同じ通話に属する。
        get retained() { return ['joined', 'interrupted', 'rejoining', 'rejoin-failed'].includes(phase); },
        get joining() { return phase === 'joining' || phase === 'rejoining'; },
        get canRetry() { return phase === 'join-failed' || phase === 'rejoin-failed'; },
        get connectionStatus() {
            if (phase === 'rejoin-failed') return t('call.disconnected');
            if (['interrupted', 'rejoining', 'watch-interrupted'].includes(phase)) return t('call.reconnecting');
            return '';
        },
        accept(event) {
            if (!pending?.id || pending.id !== event.request_id) return;
            const recovered = phase === 'rejoining';
            transition('joined');
            onJoined(event, recovered);
        },
        reject(event) {
            if (!pending?.id || pending.id !== event.request_id) return false;
            decline(event.message);
            return true;
        },
        interrupt() {
            if (phase === 'joined' || phase === 'rejoining') transition('interrupted');
            else if (phase === 'watching') transition('watch-interrupted');
            else if (pending?.id) decline(t('call.disconnected'));
        },
        restore() {
            if (phase === 'interrupted') return join();
            if (phase === 'watch-interrupted') watch();
        },
        close() {
            const notify = membership.joined || pending?.id || phase === 'watching';
            transition('closed');
            if (notify) leave();
        },
    };
    return membership;
}
