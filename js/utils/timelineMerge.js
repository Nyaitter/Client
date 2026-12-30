// 新しい先頭ページから、既存の一覧にまだない先頭側のポストだけを取り出す。
// 既存のポストに当たった時点で、一覧とつながったとみなす。
export function selectLeadingNewPosts(posts, displayedIds) {
    const seen = new Set();
    const fresh = [];
    let connected = false;
    for (const post of Array.isArray(posts) ? posts : []) {
        const id = Number(post?.id);
        if (displayedIds?.has(id)) {
            connected = true;
            break;
        }
        if (seen.has(id)) continue;
        seen.add(id);
        fresh.push(post);
    }
    return { posts: fresh, connected };
}
