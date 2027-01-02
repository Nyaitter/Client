// The server supplies an exact target-anchored window. Only decryption runs
// locally; neither conversation keys nor attachment keys leave this path.
import { dmE2EDecryptMessage } from './dmCrypto.js';
import { getCurrentUser } from '../state.js';

export async function prepareDmReportEvidence(client, targetId, { signal, decrypt = dmE2EDecryptMessage } = {}) {
    const owner = getCurrentUser()?.id;
    const assertCurrent = () => {
        if (signal?.aborted || owner == null || getCurrentUser()?.id !== owner || globalThis.NyaitterClientInstance !== client) {
            throw new Error('Report session changed');
        }
    };
    assertCurrent();
    const [dmId, messageId] = String(targetId).split(':');
    const response = await client.request('GET', '/reports/dm-message-context', {
        query: { target_id: String(targetId) }, signal,
    });
    assertCurrent();
    const messages = response?.messages;
    if (!Array.isArray(messages) || messages.length < 1 || messages.length > 11
        || response.target_id !== messageId || messages.at(-1)?.id !== messageId
        || messages.filter(m => m.target).length !== 1 || !messages.at(-1).target
        || new Set(messages.map(m => m.id)).size !== messages.length
        || messages.some(m => typeof m.id !== 'string' || !/^[a-f0-9]{64}$/.test(m.version))) {
        throw new Error('Invalid report context');
    }
    const names = new Map((response.authors || []).map(user => [Number(user.id), String(user.name || '')]));
    const rows = [];
    const submission = [];
    // Sequential decryption avoids starting several key fetches at once and
    // never schedules further work after close/account change.
    for (const message of messages) {
        assertCurrent();
        let plaintext = null;
        if (message.encrypted && !message.deleted && message.e2e) {
            try { plaintext = await decrypt(dmId, message, owner); } catch (_) {}
        }
        assertCurrent();
        if (typeof plaintext !== 'string') plaintext = null;
        const content = message.deleted ? null : message.encrypted ? plaintext
            : typeof message.content === 'string' ? message.content : null;
        rows.push({
            id: message.id,
            userid: message.userid,
            name: names.get(Number(message.userid)) || '',
            target: message.target,
            content,
            source: message.deleted ? 'deleted' : message.encrypted ? plaintext === null ? 'unavailable' : 'reporter' : 'server',
            attachment_count: message.attachment_count,
            created_at: message.created_at,
        });
        submission.push({ id: message.id, version: message.version, plaintext });
    }
    return {
        rows,
        targetReadable: typeof rows.at(-1)?.content === 'string' && rows.at(-1).content.trim().length > 0,
        submission: { confirmed: true, messages: submission },
    };
}
