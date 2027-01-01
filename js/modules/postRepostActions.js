import { getCurrentUser } from '../state.js';
import { currentIdentity, records, syncDisplayed } from './postRepostPending.js';
import { updateCachedPost } from './cacheIndex.js';
import { showAppAlert } from '../utils/helpers.js';
import { t } from './i18n.js';

export function isCurrentRepost(record) {
    const identity = currentIdentity();
    return record && record.client === identity.client && record.owner === identity.owner;
}

function stateFor(identity,id) {
    const posts=records(identity,true);
    if (!posts) return null;
    let state=posts.get(id);
    if (state) return state;
    if (posts.size>=256) {
        for (const [key,value] of posts) {
            if (!value.pending.size) posts.delete(key);
            if (posts.size<256) break;
        }
    }
    if (posts.size>=256) return null;
    posts.set(id,state={pending:new Set()});
    return state;
}

export function beginRepost(postId, concurrent = false, kind = "repost") {
    const id = Number(postId), identity = currentIdentity();
    if (!Number.isSafeInteger(id) || id<=0) return null;
    const state=stateFor(identity,id);
    if (!state || (!concurrent && state.pending.size)) return null;
    const record = {...identity,postId:id,kind};
    state.pending.add(record);
    syncDisplayed(id);
    return record;
}
export function finishRepost(record) {
    const posts = records(record);
    const state = posts?.get(record.postId);
    if (!state?.pending.delete(record)) return;
    if (!state.pending.size && typeof state.active !== 'boolean') posts.delete(record.postId);
    if (isCurrentRepost(record)) syncDisplayed(record.postId);
}

const actions = new Map();
const early = new Map();
const maxActions = 128;
const resultWaitMs = 12000;
let timer = null;
let reconciling = false;

function applyState(postId, active) {
    if (typeof active !== 'boolean' || !Number.isSafeInteger(Number(postId)) || Number(postId)<=0) return;
    const id=Number(postId), identity=currentIdentity();
    if (!identity.owner || !identity.client) return;
    updateCachedPost(id, {reposted_by_me:active});
    const state=stateFor(identity,id);
    if (state) {
        state.active=active;
        state.expiresAt=Date.now()+30000;
        state.revision=(state.revision||0)+1;
    }
    syncDisplayed(id,active);
}

function scheduleFallback() {
    if (timer) clearTimeout(timer);
    timer=null;
    if (!actions.size || reconciling) return;
    const expires = Math.min(...Array.from(actions.values(), action=>action.expires));
    if (!Number.isFinite(expires)) return;
    timer = setTimeout(reconcile, Math.max(0, expires-Date.now()));
}

async function reconcile() {
    timer=null;
    if (reconciling) return;
    reconciling=true;
    const due = [];
    for (const [id, action] of actions) {
        if (action.expires > Date.now()+2000) continue;
        if (!isCurrentRepost(action.record)) {
            actions.delete(id);
            finishRepost(action.record);
        } else {
            due.push([id, action]);
            action.expires = Infinity;
        }
        if (due.length >= 64) break;
    }
    if (due.length) {
        const identity = due[0][1].record;
        const ids = [...new Set(due.map(([,action])=>action.record.postId))];
        const revisions=new Map(ids.map(id=>[id,records(identity)?.get(id)?.revision]));
        let metrics = [];
        let timeout;
        try {
            const result = await Promise.race([
                identity.client.posts.getMetrics(ids),
                new Promise(resolve => { timeout=setTimeout(resolve,10000); }),
            ]);
            if (Array.isArray(result?.metrics)) metrics = result.metrics;
        } catch (_) {
            // 接続できないときは未確認の表示を戻し、次の取得結果に従う。
        } finally { clearTimeout(timeout); }
        const states = new Map(metrics.map(row=>[Number(row.post_id),row]));
        const {applyRealtimePostMetrics} = metrics.length ? await import('./postActions.js').catch(error=>{console.error(error);return {};}) : {};
        for (const [id, action] of due) {
            if (actions.get(id)!==action) continue;
            actions.delete(id);
            if (isCurrentRepost(action.record)
                && records(identity)?.get(action.record.postId)?.revision===revisions.get(action.record.postId)) {
                const metric=states.get(action.record.postId);
                if (metric) {
                    applyRealtimePostMetrics?.(metric);
                    applyState(action.record.postId,metric.reposted_by_me);
                }
            }
            finishRepost(action.record);
        }
    }
    reconciling=false;
    scheduleFallback();
}

function failAction(record) {
    if (!isCurrentRepost(record) || record.createResultHandled) return;
    const key=record.kind==='delete' ? 'post.delete_failed' : record.kind==='quote' ? 'post.post_failed' : 'post.repost_failed';
    showAppAlert(t(key,{message:t('post.unknown_error')}));
}

function complete(id, action, event) {
    if (event.success === false || typeof event.reposted_by_me === 'boolean') {
        actions.delete(id);
        if (event.success === false) failAction(action.record);
        finishRepost(action.record);
    } else {
        action.expires = Date.now();
    }
    scheduleFallback();
}

export function receiveRepostState(event) {
    const viewer = getCurrentUser()?.id;
    const client = globalThis.NyaitterClientInstance;
    if (!viewer || !client) return;
    if (typeof event.reposted_by_me === 'boolean') applyState(event.post_id,event.reposted_by_me);
    const id = event.action_id;
    if (typeof id !== 'string' || !id) return;
    const action = actions.get(id);
    if (action && isCurrentRepost(action.record)) {
        complete(id,action,event);
        return;
    }
    for (const [key,value] of early) if (value.expires<=Date.now()) early.delete(key);
    if (early.size>=maxActions) early.delete(early.keys().next().value);
    early.set(id,{viewer,client,event,expires:Date.now()+30000});
}

export function acceptRepostAction(record, result) {
    if (!record) return;
    if (!isCurrentRepost(record)) { finishRepost(record); return; }
    // New create results own the success/failure notice for quotes.
    if (record.kind === 'quote' && result?.result_event === true) record.createResultHandled = true;
    const id = result?.action_id;
    if (result?.queued !== true || typeof id !== 'string' || !id) {
        applyState(record.postId,result?.reposted_by_me);
        finishRepost(record);
        return;
    }
    if (actions.size>=maxActions) {
        const [oldId, oldAction] = actions.entries().next().value;
        actions.delete(oldId);
        finishRepost(oldAction.record);
    }
    const action={record,expires:Date.now()+resultWaitMs};
    actions.set(id,action);
    const previous=early.get(id);
    early.delete(id);
    if (previous?.viewer===record.owner && previous.client===record.client && previous.expires>Date.now()) {
        complete(id,action,previous.event);
    } else scheduleFallback();
}
