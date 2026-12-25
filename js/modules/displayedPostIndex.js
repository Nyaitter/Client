// 表示中のポスト要素の索引。反応の反映のたびに文書全体を走査しないため、
// 表示要素の増減を見ている側が登録と解除を行う。索引が無い間は null を返す。
const displayedPostElements = new Map();
const displayedRepostsByTarget = new Map();
const displayedPostElementsByAuthor = new Map();
let displayedPostIndexActive = false;

export function activateDisplayedPostIndex() {
    displayedPostIndexActive = true;
}

// ブロックとミュートで見る投稿者は少し違うため、両方の候補で引けるようにする。
// 実際に当たるかどうかは呼び出し側が要素ごとに確かめる。
function displayedPostAuthorIds(element) {
    const ids = new Set();
    const postAuthorId = Number(element?._nyaitterPost?.userid || element?._nyaitterPost?.userId);
    if (Number.isInteger(postAuthorId) && postAuthorId > 0) ids.add(postAuthorId);
    const shownAuthorId = Number(element?._displayAuthor?.id ?? element?._nyaitterPost?.userid ?? element?._nyaitterPost?.userId);
    if (Number.isInteger(shownAuthorId) && shownAuthorId > 0) ids.add(shownAuthorId);
    return ids;
}

export function registerDisplayedPostElement(element) {
    const postId = Number(element?.dataset?.postId);
    if (!Number.isInteger(postId) || postId <= 0) return;
    let elements = displayedPostElements.get(postId);
    if (!elements) {
        elements = new Set();
        displayedPostElements.set(postId, elements);
    }
    elements.add(element);
    const targetId = Number(element.dataset.actionTargetId);
    if (Number.isInteger(targetId) && targetId > 0 && targetId !== postId) {
        let reposts = displayedRepostsByTarget.get(targetId);
        if (!reposts) displayedRepostsByTarget.set(targetId, reposts = new Set());
        reposts.add(element);
    }
    for (const authorId of displayedPostAuthorIds(element)) {
        let authorElements = displayedPostElementsByAuthor.get(authorId);
        if (!authorElements) {
            authorElements = new Set();
            displayedPostElementsByAuthor.set(authorId, authorElements);
        }
        authorElements.add(element);
    }
}

export function unregisterDisplayedPostElement(element) {
    const postId = Number(element?.dataset?.postId);
    const elements = displayedPostElements.get(postId);
    if (elements) {
        elements.delete(element);
        if (elements.size === 0) displayedPostElements.delete(postId);
    }
    const targetId = Number(element?.dataset?.actionTargetId);
    const reposts = displayedRepostsByTarget.get(targetId);
    if (reposts?.delete(element) && reposts.size === 0) displayedRepostsByTarget.delete(targetId);
    for (const authorId of displayedPostAuthorIds(element)) {
        const authorElements = displayedPostElementsByAuthor.get(authorId);
        if (!authorElements) continue;
        authorElements.delete(element);
        if (authorElements.size === 0) displayedPostElementsByAuthor.delete(authorId);
    }
}

export function getDisplayedPostElementsByAuthor(authorId) {
    if (!displayedPostIndexActive) return null;
    const elements = displayedPostElementsByAuthor.get(Number(authorId));
    if (!elements) return [];
    const connected = [];
    for (const element of elements) {
        if (element.isConnected && element.dataset.actionTargetId !== undefined) {
            connected.push(element);
        } else {
            elements.delete(element);
        }
    }
    if (elements.size === 0) displayedPostElementsByAuthor.delete(Number(authorId));
    return connected;
}

export function getDisplayedPostElements(postId) {
    if (!displayedPostIndexActive) return null;
    const elements = displayedPostElements.get(Number(postId));
    if (!elements) return [];
    const connected = [];
    for (const element of elements) {
        if (element.isConnected && Number(element.dataset.postId) === Number(postId)) {
            connected.push(element);
        } else {
            elements.delete(element);
        }
    }
    if (elements.size === 0) displayedPostElements.delete(Number(postId));
    return connected;
}

export function getDisplayedPostActionElements(postId) {
    const targetId = Number(postId);
    const originals = getDisplayedPostElements(targetId);
    if (originals === null) return null;
    const result = originals.filter((element) => Number(element.dataset.actionTargetId) === targetId);
    const reposts = displayedRepostsByTarget.get(targetId);
    if (reposts) {
        for (const element of reposts) {
            if (element.isConnected && Number(element.dataset.actionTargetId) === targetId) {
                result.push(element);
            } else {
                reposts.delete(element);
            }
        }
        if (reposts.size === 0) displayedRepostsByTarget.delete(targetId);
    }
    return result;
}
