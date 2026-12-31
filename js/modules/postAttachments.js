import { openImageModal, openVideoModal } from '../dom.js';
import { t } from './i18n.js';
import { createIconElement } from '../icons.js';
import '../iconsExtra.js';
import {
    getSafeHttpUrl,
    downloadUserFile,
} from '../utils/helpers.js';

export function buildPostAttachmentItem(attachment, context) {
    const { post, readOnly, imageIndexById, allImageUrls, attachmentImageUrls, renderPostPoll } = context;
    if (attachment.type === 'poll') {
        if (!attachment.poll) return null;
        const itemDiv = document.createElement('div');
        itemDiv.className = 'attachment-item';
        renderPostPoll(itemDiv, attachment.poll, post, attachment);
        if (readOnly) {
            itemDiv.querySelectorAll('button, input, select, textarea').forEach((control) => { control.disabled = true; });
        }
        return itemDiv;
    }
    const fileUrl = attachment.type === 'image'
        ? attachmentImageUrls.get(attachment)
        : getSafeHttpUrl(globalThis.NyaitterClientConfig.attachmentFileUrl(attachment.key));
    if (!fileUrl) return null;
    const attachmentName = String(attachment.name || t('post.attachment_fallback')).slice(0, 255);
    const itemDiv = document.createElement('div');
    itemDiv.className = 'attachment-item';
    let previewImage = null;
    let videoPlayer = null;
    let enlargeButton = null;
    if (attachment.type === 'image') {
        const img = document.createElement('img');
        img.loading = 'lazy';
        img.decoding = 'async';
        img.src = fileUrl;
        img.alt = attachment.alt ?? attachmentName;
        img.className = 'attachment-image';
        if (!attachment.mask) img.tabIndex = 0;
        img.setAttribute('role', 'button');
        if (attachment.mask) img.setAttribute('aria-hidden', 'true');
        previewImage = img;
        // 寸法が分かる画像は、読み込み前に最終表示と同じ大きさで枠を予約する。
        if (Number.isInteger(attachment.width) && attachment.width > 0
            && Number.isInteger(attachment.height) && attachment.height > 0) {
            itemDiv.classList.add('attachment-item-sized');
            itemDiv.style.setProperty('--attachment-width', attachment.width);
            itemDiv.style.setProperty('--attachment-height', attachment.height);
        }
        const targetIndex = imageIndexById.get(String(attachment.id)) ?? 0;
        img.onclick = (e) => {
            e.stopPropagation();
            if (itemDiv.classList.contains('attachment-item-masked')) return;
            openImageModal(fileUrl, { images: allImageUrls, index: targetIndex, origin: img, opener: img });
        };
        img.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) img.click();
        });
        itemDiv.appendChild(img);
    } else if (attachment.type === 'video') {
        const video = document.createElement('video');
        video.src = fileUrl;
        video.controls = !attachment.mask;
        video.playsInline = true;
        video.preload = 'metadata';
        video.tabIndex = attachment.mask ? -1 : 0;
        video.setAttribute('aria-label', attachmentName);
        if (attachment.mask) video.setAttribute('aria-hidden', 'true');
        video.onclick = e => e.stopPropagation();
        videoPlayer = video;
        itemDiv.classList.add('attachment-item-video');
        const enlarge = document.createElement('button');
        enlarge.type = 'button';
        enlarge.className = 'attachment-video-enlarge';
        enlarge.dataset.mediaControl = '';
        enlarge.dataset.i18nAriaLabel = enlarge.dataset.i18nTitle = 'video.enlarge';
        enlarge.title = t('video.enlarge');
        enlarge.setAttribute('aria-label', enlarge.title);
        enlarge.appendChild(createIconElement('callExpand'));
        enlarge.hidden = Boolean(attachment.mask);
        enlarge.onclick = e => {
            e.stopPropagation();
            if (!itemDiv.classList.contains('attachment-item-masked')) openVideoModal(video, enlarge);
        };
        enlargeButton = enlarge;
        itemDiv.append(video, enlarge);
    } else if (attachment.type === 'audio') {
        const audio = document.createElement('audio');
        audio.src = fileUrl;
        audio.controls = true;
        audio.onclick = (e) => e.stopPropagation();
        itemDiv.appendChild(audio);
    } else {
        const downloadLink = document.createElement('a');
        downloadLink.href = '#';
        downloadLink.className = 'attachment-download-link';
        downloadLink.textContent = `📄 ${attachmentName}`;
        downloadLink.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            downloadUserFile(attachment.key, attachmentName);
        };
        itemDiv.appendChild(downloadLink);
    }
    if (attachment.mask && (attachment.type === 'image' || attachment.type === 'video')) {
        itemDiv.classList.add('attachment-item-masked');
        const revealButton = document.createElement('button');
        revealButton.type = 'button';
        revealButton.className = 'attachment-mask-reveal';
        revealButton.title = t('post.mask_title');
        revealButton.setAttribute('aria-label', t('post.mask_title'));
        revealButton.appendChild(createIconElement('eyeOff'));
        revealButton.onclick = (e) => {
            e.stopPropagation();
            itemDiv.classList.remove('attachment-item-masked');
            if (previewImage) {
                previewImage.tabIndex = 0;
                previewImage.removeAttribute('aria-hidden');
                if (document.activeElement === revealButton) previewImage.focus({ preventScroll: true });
            }
            if (videoPlayer) {
                videoPlayer.controls = true;
                videoPlayer.tabIndex = 0;
                videoPlayer.removeAttribute('aria-hidden');
                enlargeButton.hidden = false;
                if (document.activeElement === revealButton) videoPlayer.focus({ preventScroll: true });
            }
            revealButton.remove();
        };
        itemDiv.appendChild(revealButton);
    }
    return itemDiv;
}
