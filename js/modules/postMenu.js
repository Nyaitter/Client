import './postMenuController.js';
import { isPlainRepost } from '../utils/postIdentity.js';
import { t } from './i18n.js';
import { decorateMenuButtons } from '../icons.js';
import {
    isPinnedPost,
    invalidateTimelinePageCache,
    getDisplayedPostElements,
} from './cache.js';
import { updateCachedPost, deleteCachedPost } from './cacheIndex.js';
import '../iconsExtra.js';

import {
    closePostMenu,
    openReportModal,
    openModerationModal,
    openCommunityNoteModal,
    removePostFromTimeline,
    renderPost,
} from './posts.js';

export function buildRepostMenu(postHeader, post) {
    const menu = document.createElement('div');
    menu.className = 'post-menu nui-menu-surface';
    menu.inert = true;
    menu.setAttribute('aria-hidden', 'true');
    const activityBtn = document.createElement('button');
    activityBtn.className = 'activity-btn';
    activityBtn.textContent = t('post.show_activity');
    activityBtn.onclick = (e) => {
        e.stopPropagation();
        closePostMenu(menu);
        const targetId = post.repost_to || post.repostTo || post.id;
        window.location.hash = `#post/${targetId}/activity`;
    };
    menu.appendChild(activityBtn);
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'delete-btn';
    deleteBtn.textContent = t('post.delete_repost');
    menu.appendChild(deleteBtn);
    postHeader.appendChild(menu);
    return menu;
}

export function buildPostMenu(context) {
    const {
        post,
        displayAuthor,
        currentUser,
        isPostOwner,
        canModeratePost,
        isSimpleRepost,
        onReportClick,
        author,
        options,
        postEl,
        postHeader,
    } = context;
    const menu = document.createElement('div');
    menu.className = 'post-menu nui-menu-surface';
    menu.inert = true;
    menu.setAttribute('aria-hidden', 'true');

    const shareBtn = document.createElement('button');
    shareBtn.className = 'share-btn';
    shareBtn.textContent = t('post.copy_url');
    menu.appendChild(shareBtn);

    const activityBtn = document.createElement('button');
    activityBtn.className = 'activity-btn';
    activityBtn.textContent = t('post.show_activity');
    activityBtn.onclick = (e) => {
        e.stopPropagation();
        closePostMenu(menu);
        const targetId = Number(post?.id ?? post?.postId ?? post?.post_id);
        if (targetId) {
            window.location.hash = `#post/${targetId}/activity`;
        }
    };
    menu.appendChild(activityBtn);

    const communityNoteMenuBtn = document.createElement('button');
    communityNoteMenuBtn.type = 'button';
    communityNoteMenuBtn.className = 'community-note-menu-btn';
    communityNoteMenuBtn.textContent = t('post.note_add');
    communityNoteMenuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        closePostMenu(menu);
        const target = isSimpleRepost && post.reposted_post ? post.reposted_post : post;
        const targetBody = postEl.querySelector('.post-body');
        openCommunityNoteModal(
            Number(target?.id ?? target?.postId ?? target?.post_id ?? post?.id),
            target || post,
            targetBody,
        );
    });
    menu.appendChild(communityNoteMenuBtn);

    if (!isPostOwner) {
        const dislikeBtn = document.createElement('button');
        dislikeBtn.className = 'dislike-btn';
        dislikeBtn.textContent = t('post.rate_low_relevance');
        menu.appendChild(dislikeBtn);

        const authorRawName = String(displayAuthor.name || t('post.user_fallback')).trim();
        const authorShortName = authorRawName.length > 12 ? authorRawName.slice(0, 12) : authorRawName;

        const isFollowing = Array.isArray(currentUser.follow) && currentUser.follow.some((id) => Number(id) === Number(displayAuthor.id));
        const followBtn = document.createElement('button');
        followBtn.className = 'follow-menu-btn';
        followBtn.title = isFollowing ? t('post.unfollow', { name: authorRawName }) : t('post.follow', { name: authorRawName });
        followBtn.textContent = isFollowing
            ? t('post.unfollow', { name: authorShortName })
            : t('post.follow', { name: authorShortName });
        menu.appendChild(followBtn);

        const isMuted = displayAuthor.is_muted === true
            || (Array.isArray(currentUser.mute) && currentUser.mute.some((id) => Number(id) === Number(displayAuthor.id)));
        const muteBtn = document.createElement('button');
        muteBtn.className = 'mute-menu-btn';
        muteBtn.title = isMuted ? t('post.unmute', { name: authorRawName }) : t('post.mute', { name: authorRawName });
        muteBtn.textContent = isMuted
            ? t('post.unmute', { name: authorShortName })
            : t('post.mute', { name: authorShortName });
        menu.appendChild(muteBtn);

        const isBlocked = Array.isArray(currentUser.block) && currentUser.block.some((id) => Number(id) === Number(displayAuthor.id));
        const blockBtn = document.createElement('button');
        blockBtn.className = 'block-menu-btn';
        blockBtn.title = isBlocked ? t('post.unblock', { name: authorRawName }) : t('post.block', { name: authorRawName });
        blockBtn.textContent = isBlocked
            ? t('post.unblock', { name: authorShortName })
            : t('post.block', { name: authorShortName });
        menu.appendChild(blockBtn);

        const reportBtn = document.createElement('button');
        reportBtn.className = 'report-btn';
        reportBtn.textContent = t('report.title');
        reportBtn.onclick = (event) => {
            event.stopPropagation();
            if (typeof onReportClick === 'function') {
                onReportClick(post);
            } else {
                openReportModal({
                    targetKind: 'post',
                    targetId: post.id,
                    targetLabel: t('post.this_post'),
                });
            }
            closePostMenu(menu);
        };
        menu.appendChild(reportBtn);
    } else {
        const pinBtn = document.createElement('button');
        pinBtn.className = 'pin-btn';
        pinBtn.textContent = isPinnedPost(post.id) ? t('post.unpin') : t('post.pin');
        menu.appendChild(pinBtn);

        if (!isPlainRepost(post)) {
            const editBtn = document.createElement('button');
            editBtn.className = 'edit-btn';
            editBtn.textContent = t('post.edit');
            menu.appendChild(editBtn);

            const isReply = Boolean(post.reply_id || post.replyTo || post.reply_to || post.reply_to_post);
            if (!isReply) {
                const replyControlBtn = document.createElement('button');
                replyControlBtn.className = 'reply-control-menu-btn';
                replyControlBtn.textContent = t('post.reply_control_change');
                menu.appendChild(replyControlBtn);
            }
        }
    }

    if (isPostOwner) {
        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'delete-btn';
        deleteBtn.textContent = t('post.delete');
        menu.appendChild(deleteBtn);
    } else if (canModeratePost) {
        const moderateBtn = document.createElement('button');
        moderateBtn.className = 'moderate-btn';
        moderateBtn.textContent = t('admin.start_moderation');
        moderateBtn.onclick = (event) => {
            event.stopPropagation();
            closePostMenu(menu);
            openModerationModal({
                post,
                onDone: async (applied) => {
                    invalidateTimelinePageCache();
                    if (applied?.deletePost) {
                        deleteCachedPost(post.id);
                        removePostFromTimeline(post.id);
                        return;
                    }
                    updateCachedPost(post.id, (cached) => {
                        if (applied?.maskPost) cached.mask = true;
                        if (applied?.makePrivate) cached.lock = true;
                    });
                    const data = await globalThis.NyaitterClientInstance.posts.get(String(post.id)).catch(() => null);
                    const freshPost = data?.post || data;
                    if (freshPost && Number(freshPost.id) === Number(post.id)) {
                        const displayed = getDisplayedPostElements(post.id)
                            ?? document.querySelectorAll(`.post[data-post-id="${Number(post.id)}"]`);
                        for (const element of displayed) {
                            const replacement = await renderPost(freshPost, author, options);
                            if (replacement) element.replaceWith(replacement);
                        }
                    }
                },
            });
        };
        menu.appendChild(moderateBtn);
    }
    decorateMenuButtons(menu);
    postHeader.appendChild(menu);
    return menu;
}
