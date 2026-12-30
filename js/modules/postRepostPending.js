import { getCurrentUser } from '../state.js';
import { getDisplayedPostActionElements } from './displayedPostIndex.js';

const clients = new WeakMap();
export function currentIdentity() {
    return { client: globalThis.NyaitterClientInstance, owner: getCurrentUser()?.id };
}
export function records(identity, create = false) {
    if (!identity.client || !identity.owner) return null;
    let owners = clients.get(identity.client);
    if (!owners && create) { owners = new Map(); clients.set(identity.client, owners); }
    let posts = owners?.get(identity.owner);
    if (!posts && create) { posts = new Map(); owners.set(identity.owner, posts); }
    return posts;
}
function currentState(postId) {
    const posts = records(currentIdentity());
    const state = posts?.get(Number(postId));
    if (state?.expiresAt <= Date.now()) {
        delete state.active;
        if (!state.pending.size) posts.delete(Number(postId));
    }
    return state;
}
export function isRepostPending(postId) {
    return Boolean(currentState(postId)?.pending.size);
}
export function syncRepostButton(button, postId) {
    const state = currentState(postId);
    const pending = Boolean(state?.pending.size);
    const viewer = getCurrentUser()?.id;
    const active = Boolean(viewer && (state?.active ?? (button._repostViewer === viewer && button._nyaitterPost?.reposted_by_me === true)));
    button.classList.toggle('reposted', active);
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
export function syncDisplayed(postId, active) {
    const indexed = getDisplayedPostActionElements(postId);
    const elements = indexed?.length ? indexed : document.querySelectorAll(`.post[data-action-target-id="${postId}"],.post[data-post-id="${postId}"]`);
    for (const card of elements) {
        const button = [...card.querySelectorAll('.repost-button')].find(el=>el.closest('.post')===card);
        if (!button) continue;
        if (typeof active === 'boolean' && button._nyaitterPost && button._repostViewer === getCurrentUser()?.id) {
            button._nyaitterPost.reposted_by_me = active;
        }
        syncRepostButton(button, postId);
    }
}
