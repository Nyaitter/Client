export function isPlainRepost(post) {
    return Boolean(post?.repost_to && !post.content && !post.attachments?.length && !post.isArticle && !post.is_article);
}
