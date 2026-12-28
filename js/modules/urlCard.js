import { postTextWithoutUrlAttachments } from '../utils/urlAttachment.js';
import { getCurrentUser } from '../state.js';
import { getSafeHttpUrl } from '../utils/helpers.js';

const urlCardCache = new Map();
const URL_CARD_CACHE_LIMIT = 200;

function scanUrlCardOccurrences(content, maskCode) {
    if (!content || !String(content).includes('https://')) return [];
    const source = String(content || '')
        .replace(maskCode ? /```[\s\S]*?(?:```|$)/g : /```[\s\S]*?```/g, block => maskCode ? ' '.repeat(block.length) : '')
        .replace(/`[^`\r\n]{0,500}`/g, block => maskCode ? ' '.repeat(block.length) : '');
    const urlPattern =
        /https:\/\/(?:www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,63}\b(?:[-a-zA-Z0-9()@:%_+.~#?&//=;]*)/g;
    const targets = [];
    let match;
    while ((match = urlPattern.exec(source)) !== null) {
        const candidate = match[0];
        const before = source[match.index - 1] || '';
        const after = source[match.index + candidate.length] || '';
        if (before === '<' && after === '>') continue;

        const safeUrl = getSafeHttpUrl(candidate);
        if (!safeUrl) continue;
        try {
            const parsed = new URL(safeUrl);
            if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
                targets.push({ url: parsed.href, start: match.index, end: match.index + candidate.length });
            }
        } catch (_) {
            // 次の候補を検査する。
        }
    }
    return targets;
}

export function getUrlCardOccurrences(content) {
    return scanUrlCardOccurrences(content, true);
}

export function getUrlCardTargets(content) {
    return scanUrlCardOccurrences(content, false).map(({ url }) => url);
}

export function getUrlCard(url) {
    if (urlCardCache.has(url)) return urlCardCache.get(url);

    const requestPromise = globalThis.NyaitterClientInstance.urlCards
        .get(url)
        .then((data) => {
            if (!data?.card || typeof data.card !== 'object') return null;
            const safeUrl = getSafeHttpUrl(data.card.url) || url;

            if (data.card.type === 'nyaitter_post' && data.card.post) {
                return {
                    type: 'nyaitter_post',
                    url: safeUrl,
                    postId: Number(data.card.post_id || data.card.post?.id),
                    post: data.card.post,
                };
            }

            const title = String(data.card.title || '').trim().slice(0, 160);
            if (!title) return null;
            return {
                type: 'link',
                url: safeUrl,
                hostname: String(data.card.hostname || '').trim().slice(0, 253),
                title,
                description: String(data.card.description || '').trim().slice(0, 280),
                siteName: String(data.card.site_name || '').trim().slice(0, 100),
            };
        })
        .catch(() => null);

    urlCardCache.set(url, requestPromise);
    while (urlCardCache.size > URL_CARD_CACHE_LIMIT) {
        urlCardCache.delete(urlCardCache.keys().next().value);
    }
    return requestPromise;
}

const YOUTUBE_HOSTS = new Set([
    'www.youtube.com',
    'youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'www.youtube-nocookie.com',
]);
const NICOVIDEO_HOSTS = new Set(['www.nicovideo.jp', 'nicovideo.jp', 'nico.ms']);
const SOUNDCLOUD_HOSTS = new Set(['soundcloud.com', 'www.soundcloud.com']);
const SOUNDCLOUD_RESERVED_SEGMENTS = new Set([
    'you',
    'discover',
    'stream',
    'upload',
    'settings',
    'notifications',
    'messages',
    'people',
    'pages',
    'charts',
    'search',
]);

function parseEmbedStartSeconds(value) {
    if (!value) return 0;
    if (/^\d+$/.test(value)) return Number(value);
    const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
    if (!match || (!match[1] && !match[2] && !match[3])) return 0;
    return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
}

// 対応サービスのURLから埋め込みプレイヤーの情報を返す。対象外は null。
export function getMediaEmbed(rawUrl) {
    let parsed;
    try {
        parsed = new URL(rawUrl);
    } catch (_) {
        return null;
    }
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();

    if (host === 'youtu.be' || YOUTUBE_HOSTS.has(host)) {
        let id = '';
        if (host === 'youtu.be') {
            id = parsed.pathname.split('/').filter(Boolean)[0] || '';
        } else if (parsed.pathname === '/watch') {
            id = parsed.searchParams.get('v') || '';
        } else {
            const match = /^\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]+)/.exec(parsed.pathname);
            if (match) id = match[1];
        }
        if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
        const start = parseEmbedStartSeconds(
            parsed.searchParams.get('t') || parsed.searchParams.get('start'),
        );
        return {
            provider: 'youtube',
            title: 'YouTube',
            embedUrl:
                `https://www.youtube-nocookie.com/embed/${id}` +
                (start > 0 ? `?start=${start}` : ''),
        };
    }

    if (NICOVIDEO_HOSTS.has(host)) {
        const match =
            /^\/watch\/([a-z]{2}\d+)$/.exec(parsed.pathname) ||
            (host === 'nico.ms' ? /^\/([a-z]{2}\d+)$/.exec(parsed.pathname) : null);
        const id = match?.[1] || '';
        if (!/^(?:sm|nm|so)\d+$/.test(id)) return null;
        return {
            provider: 'nicovideo',
            title: 'ニコニコ動画',
            embedUrl: `https://embed.nicovideo.jp/watch/${id}`,
        };
    }

    if (SOUNDCLOUD_HOSTS.has(host)) {
        const segments = parsed.pathname
            .split('/')
            .filter(Boolean)
            .map((segment) => {
                try {
                    return decodeURIComponent(segment);
                } catch (_) {
                    return segment;
                }
            });
        const owner = (segments[0] || '').toLowerCase();
        const isTrack = segments.length === 2 && !SOUNDCLOUD_RESERVED_SEGMENTS.has(owner);
        const isSet = segments.length === 3 && segments[1] === 'sets' && !SOUNDCLOUD_RESERVED_SEGMENTS.has(owner);
        if (!isTrack && !isSet) return null;
        const pageUrl = `https://soundcloud.com/${segments.map(encodeURIComponent).join('/')}`;
        return {
            provider: 'soundcloud',
            title: 'SoundCloud',
            embedUrl: `https://w.soundcloud.com/player/?url=${encodeURIComponent(pageUrl)}&auto_play=false&visual=false`,
        };
    }

    return null;
}

function buildMediaEmbedElement(embed) {
    const embedWrap = document.createElement('div');
    embedWrap.className = `post-embed post-embed-${embed.provider}`;
    const frame = document.createElement('iframe');
    frame.src = embed.embedUrl;
    frame.title = embed.title;
    frame.loading = 'lazy';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.setAttribute(
        'sandbox',
        'allow-scripts allow-same-origin allow-presentation allow-popups',
    );
    frame.setAttribute(
        'allow',
        'accelerometer; encrypted-media; picture-in-picture; web-share',
    );
    frame.allowFullscreen = true;
    embedWrap.appendChild(frame);
    return embedWrap;
}


function remeasureUrlAttachment(node) {
    // URLカードは非同期で差し込まれるため、大きいポストの縮小・省略をやり直す。
    void import('./posts.js').then(({ remeasurePostSize }) => {
        let post = node instanceof Element ? node.closest('.post') : null;
        while (post) {
            remeasurePostSize(post);
            post = post.parentElement?.closest('.post') || null;
        }
    });
}

export function appendUrlCard(container, content, contextOptions = {}) {
    if (!container) return;
    // If post already has an explicit quote, skip embedded URL quote card
    if (contextOptions.hasExistingQuote) return;
    const targets = getUrlCardTargets(content);
    if (targets.length === 0) return;

    for (const targetUrl of targets) appendUrlAttachment(container, targetUrl, contextOptions);
}

export function appendUrlAttachment(container, targetUrl, contextOptions = {}) {
    const embed = !getCurrentUser()?.settings?.data_saver ? getMediaEmbed(targetUrl) : null;
    if (embed) {
        const embedElement = buildMediaEmbedElement(embed);
        container.appendChild(embedElement);
        remeasureUrlAttachment(embedElement);
        return;
    }
    const placeholder = document.createElement('div');
    placeholder.className = 'url-card-placeholder';
    placeholder.setAttribute('aria-live', 'polite');
    container.appendChild(placeholder);

    void getUrlCard(targetUrl).then(async (card) => {
        if (!card || !placeholder.parentElement) {
            placeholder.remove();
            return;
        }

        if (card.type === 'nyaitter_post' && card.post && typeof contextOptions.renderPost === 'function') {
            const nestedContainer = document.createElement('div');
            nestedContainer.className = 'nested-repost-container';
            const nestedPostEl = await contextOptions.renderPost(
                card.post,
                card.post.author || card.post.user,
                { ...(contextOptions.options || {}), isNested: true, clampHeight: true },
            );
            if (nestedPostEl) {
                nestedContainer.appendChild(nestedPostEl);
                placeholder.replaceWith(nestedContainer);
                remeasureUrlAttachment(nestedContainer);
                return;
            }
        }

        const cardLink = document.createElement('a');
        cardLink.className = 'url-card';
        cardLink.href = card.url;
        cardLink.target = '_blank';
        cardLink.rel = 'noopener noreferrer';

        const hostname = document.createElement('span');
        hostname.className = 'url-card-hostname';
        hostname.textContent = card.siteName || card.hostname;
        const title = document.createElement('strong');
        title.className = 'url-card-title';
        title.textContent = card.title;
        cardLink.append(hostname, title);

        if (card.description) {
            const description = document.createElement('span');
            description.className = 'url-card-description';
            description.textContent = card.description;
            cardLink.appendChild(description);
        }
        placeholder.replaceWith(cardLink);
        remeasureUrlAttachment(cardLink);
    });
}

export async function resolveUrlAttachment(url) {
    const card = await getUrlCard(url);
    if (!card) {
        const media = !getCurrentUser()?.settings?.data_saver && getMediaEmbed(url);
        return media ? { title: media.title } : null;
    }
    if (card.type === 'nyaitter_post') {
        const author = card.post.author || card.post.user;
        return { title: author?.name || new URL(url).hostname, description: postTextWithoutUrlAttachments(card.post.content) };
    }
    return card;
}
