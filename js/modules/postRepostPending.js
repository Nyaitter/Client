import { getCurrentUser } from '../state.js';
import { getDisplayedPostActionElements } from './displayedPostIndex.js';

const clients = new WeakMap();
function currentIdentity() {
    return { client: globalThis.NyaitterClientInstance, owner: getCurrentUser()?.id };
}
function records(identity, create = false) {
    if (!identity.client || !identity.owner) return null;
    let owners = clients.get(identity.client);
    if (!owners && create) { owners = new Map(); clients.set(identity.client, owners); }
    let posts = owners?.get(identity.owner);
    if (!posts && create) { posts = new Map(); owners.set(identity.owner, posts); }
    return posts;
}
export function isCurrentRepost(record) {
    const identity = currentIdentity();
    return record && record.client === identity.client && record.owner === identity.owner;
}
export function isRepostPending(postId) {
    return Boolean(records(currentIdentity())?.has(Number(postId)));
}
export function syncRepostButton(button, postId) {
    const pending = isRepostPending(postId);
    if (pending && !button.hasAttribute('data-repost-pending')) {
        button.dataset.repostPending = button.getAttribute('aria-disabled') || '';
        button.setAttribute('aria-busy','true');
        button.setAttribute('aria-disabled','true');
    } else if (!pending && button.hasAttribute('data-repost-pending')) {
        const original = button.dataset.repostPending;
        delete button.dataset.repostPending;
        button.removeAttribute('aria-busy');
        if (original) button.setAttribute('aria-disabled',original);
        else if (!button.disabled) button.removeAttribute('aria-disabled');
    }
}
export function syncRepostButtons(root) {
    for (const button of root.querySelectorAll('.repost-button')) {
        const card = button.closest('.post');
        if (card) syncRepostButton(button, card.dataset.actionTargetId || card.dataset.postId);
    }
}
function syncDisplayed(postId) {
    const indexed=getDisplayedPostActionElements(postId);
    const elements=indexed?.length ? indexed : document.querySelectorAll(`.post[data-action-target-id="${postId}"],.post[data-post-id="${postId}"]`);
    for(const card of elements) {
        const button=[...card.querySelectorAll('.repost-button')].find(el=>el.closest('.post')===card);
        if(button)syncRepostButton(button,postId);
    }
}
export function beginRepost(postId) {
    const id=Number(postId),identity=currentIdentity();
    if (!Number.isSafeInteger(id) || id<=0 || !identity.owner || !identity.client) return null;
    const posts=records(identity,true);
    if (posts.has(id)) return null;
    const record={...identity,postId:id};
    posts.set(id,record);
    syncDisplayed(id);
    return record;
}
export function finishRepost(record) {
    const posts=records(record);
    if (posts?.get(record.postId)!==record) return;
    posts.delete(record.postId);
    if (!posts.size) clients.get(record.client)?.delete(record.owner);
    if (isCurrentRepost(record)) syncDisplayed(record.postId);
}
