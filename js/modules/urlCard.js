import { createUrlCardSkeletonElement, postTextWithoutUrlAttachments } from '../utils/urlAttachment.js';
import { getCurrentUser } from '../state.js';
import { getSafeHttpUrl } from '../utils/helpers.js';
import { preserveViewportAround } from './scrollAnchor.js';
import { whenVisible } from './translate.js';
import { parseXPostUrl, getXEmbedBridgeUrl, activateXEmbed } from './xEmbed.js';
import { getActiveScreenContext } from '../screenManager.js';

const urlCardCache = new Map();
const resolvedUrlCards = new Map();
const URL_CARD_CACHE_LIMIT = 200;
const URL_CARD_STORAGE_KEY = 'nyaitter_url_card_cache_v1';
const URL_CARD_STORAGE_LIMIT = 150;
const URL_CARD_STORAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
let persistentUrlCards = null;
let persistentFlushTimer = null;

function normalizeUrlCard(data, fallbackUrl) {
    if (!data?.card || typeof data.card !== 'object') return null;
    const source = data.card;
    const safeUrl = getSafeHttpUrl(source.url) || fallbackUrl;

    if (source.type === 'nyaitter_post' && source.post) {
        return {
            type: 'nyaitter_post',
            url: safeUrl,
            postId: Number(source.post_id || source.post?.id),
            post: source.post,
        };
    }

    const title = String(source.title || '').trim().slice(0, 160);
    if (!title) return null;
    return {
        type: 'link',
        url: safeUrl,
        hostname: String(source.hostname || '').trim().slice(0, 253),
        title,
        description: String(source.description || '').trim().slice(0, 280),
        siteName: String(source.site_name || '').trim().slice(0, 100),
    };
}

function loadPersistentUrlCards() {
    if (persistentUrlCards) return persistentUrlCards;
    persistentUrlCards = new Map();
    try {
        const parsed = JSON.parse(localStorage.getItem(URL_CARD_STORAGE_KEY) || '[]');
        if (!Array.isArray(parsed)) return persistentUrlCards;
        const now = Date.now();
        for (const entry of parsed) {
            if (!entry || typeof entry.url !== 'string' || typeof entry.at !== 'number') continue;
            if (now - entry.at > URL_CARD_STORAGE_TTL_MS) continue;
            const card = normalizeUrlCard({ card: { ...entry.card, type: 'link' } }, entry.url);
            if (card) persistentUrlCards.set(entry.url, { card, at: entry.at });
        }
    } catch (_) {
        // 保存領域が使えない場合はメモリ上のキャッシュだけで動かす。
    }
    return persistentUrlCards;
}

function schedulePersistentSave() {
    if (persistentFlushTimer) return;
    persistentFlushTimer = setTimeout(() => {
        persistentFlushTimer = null;
        if (!persistentUrlCards) return;
        try {
            const entries = [...persistentUrlCards.entries()].map(([url, entry]) => ({ url, ...entry }));
            localStorage.setItem(URL_CARD_STORAGE_KEY, JSON.stringify(entries));
        } catch (_) {
            // 保存できなくても表示は続ける。
        }
    }, 250);
}

function rememberResolvedUrlCard(url, card) {
    resolvedUrlCards.delete(url);
    resolvedUrlCards.set(url, card);
    while (resolvedUrlCards.size > URL_CARD_CACHE_LIMIT) {
        resolvedUrlCards.delete(resolvedUrlCards.keys().next().value);
    }
    if (card?.type !== 'link') return;
    const store = loadPersistentUrlCards();
    store.delete(url);
    store.set(url, {
        card: {
            url: card.url,
            hostname: card.hostname,
            title: card.title,
            description: card.description,
            site_name: card.siteName,
        },
        at: Date.now(),
    });
    while (store.size > URL_CARD_STORAGE_LIMIT) store.delete(store.keys().next().value);
    schedulePersistentSave();
}

// 解決済みのカードは、非同期の差し込みを待たずに初回描画から出せる。
export function peekUrlCard(url) {
    if (resolvedUrlCards.has(url)) return { found: true, card: resolvedUrlCards.get(url) };
    const store = loadPersistentUrlCards();
    const stored = store.get(url);
    if (!stored) return { found: false, card: null };
    if (Date.now() - stored.at > URL_CARD_STORAGE_TTL_MS) {
        store.delete(url);
        return { found: false, card: null };
    }
    resolvedUrlCards.set(url, stored.card);
    while (resolvedUrlCards.size > URL_CARD_CACHE_LIMIT) {
        resolvedUrlCards.delete(resolvedUrlCards.keys().next().value);
    }
    return { found: true, card: stored.card };
}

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
    if (resolvedUrlCards.has(url)) return Promise.resolve(resolvedUrlCards.get(url));
    const known = peekUrlCard(url);
    if (known.found) return Promise.resolve(known.card);
    if (urlCardCache.has(url)) return urlCardCache.get(url);

    const requestPromise = globalThis.NyaitterClientInstance.urlCards
        .get(url)
        .then((data) => normalizeUrlCard(data, url))
        .catch(() => null)
        .then((card) => {
            rememberResolvedUrlCard(url, card);
            return card;
        });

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
    void import('./posts.js').then(({ finalizePostSizes, remeasurePostSize }) => {
        if (node instanceof Element && node.matches('.nested-repost-container')) finalizePostSizes(node);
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

function buildLinkCardElement(card) {
    const cardLink = document.createElement('a');
    cardLink.className = 'url-card';
    cardLink.href = card.url;
    cardLink.target = '_blank';
    cardLink.rel = 'noopener noreferrer';

    const hostname = document.createElement('span');
    hostname.className = 'url-card-hostname';
    hostname.textContent = card.siteName || card.hostname || '';
    const title = document.createElement('strong');
    title.className = 'url-card-title';
    title.textContent = card.title || '';
    cardLink.append(hostname, title);

    if (card.description) {
        const description = document.createElement('span');
        description.className = 'url-card-description';
        description.textContent = card.description;
        cardLink.appendChild(description);
    }
    return cardLink;
}

function asLinkCard(card) {
    if (card.type !== 'nyaitter_post') return card;
    let hostname = '';
    try {
        hostname = new URL(card.url).hostname;
    } catch (_) {}
    const post = card.post || {};
    return {
        type: 'link',
        url: card.url,
        hostname,
        title: post.author?.name || post.user?.name || hostname,
        description: postTextWithoutUrlAttachments(post.content || '').slice(0, 280),
        siteName: '',
    };
}

async function replaceWithNestedPost(placeholder, card, contextOptions, isCurrent = () => true) {
    const nestedContainer = document.createElement('div');
    nestedContainer.className = 'nested-repost-container';
    const nestedPostEl = await contextOptions.renderPost(
        card.post,
        card.post.author || card.post.user,
        { ...(contextOptions.options || {}), isNested: true, clampHeight: true },
    );
    if (!isCurrent()) return;
    if (!nestedPostEl || !placeholder.parentElement) {
        if (placeholder.parentElement) preserveViewportAround(placeholder, () => placeholder.remove());
        return;
    }
    nestedContainer.appendChild(nestedPostEl);
    preserveViewportAround(placeholder, () => placeholder.replaceWith(nestedContainer));
    remeasureUrlAttachment(nestedContainer);
}

function activateXUrlCard(host) {
    const owner = getCurrentUser()?.id, client = globalThis.NyaitterClientInstance, signal = getActiveScreenContext()?.signal;
    const isCurrent = node => !signal?.aborted && node.isConnected
        && getCurrentUser()?.id === owner && globalThis.NyaitterClientInstance === client;
    whenVisible(host, () => {
        if (!isCurrent(host)) return;
        activateXEmbed(host, {
            onLayout(node, apply) {
                preserveViewportAround(node, apply);
                remeasureUrlAttachment(node);
            },
            onFailure(node) {
                void getUrlCard(node.dataset.xEmbedUrl).then(card => {
                    if (!card || !isCurrent(node)) return;
                    const link = buildLinkCardElement({ ...asLinkCard(card), url: node.dataset.xEmbedUrl });
                    preserveViewportAround(node, () => node.replaceChildren(link));
                    remeasureUrlAttachment(node);
                }).catch(() => {});
            },
        });
    });
}

export function hydrateXUrlCards(container) {
    for (const node of container?.querySelectorAll('[data-x-embed-url][data-x-embed-id]') || []) activateXUrlCard(node);
}

export function appendUrlAttachment(container, targetUrl, contextOptions = {}) {
    const x = !getCurrentUser()?.settings?.data_saver && getXEmbedBridgeUrl() && parseXPostUrl(targetUrl);
    if (x && typeof HTMLElement.prototype.attachShadow === 'function') {
        const host = document.createElement('div');
        host.className = 'post-embed-x';
        host.dataset.xEmbedUrl = x.url;
        host.dataset.xEmbedId = x.id;
        const known = peekUrlCard(targetUrl);
        const fallback = known.card ? asLinkCard(known.card) : {
            type: 'link', url: x.url, hostname: 'X', title: x.handle ? '@' + x.handle : x.id,
        };
        host.appendChild(buildLinkCardElement({ ...fallback, url: x.url }));
        container.appendChild(host);
        // Posts can be built before insertion; their shared visibility waiter fires once attached.
        activateXUrlCard(host);
        return;
    }
    const embed = !getCurrentUser()?.settings?.data_saver ? getMediaEmbed(targetUrl) : null;
    if (embed) {
        const embedElement = buildMediaEmbedElement(embed);
        container.appendChild(embedElement);
        remeasureUrlAttachment(embedElement);
        return;
    }

    const known = peekUrlCard(targetUrl);
    if (known.found) {
        if (!known.card) return;
        if (known.card.type === 'nyaitter_post' && known.card.post
            && typeof contextOptions.renderPost === 'function') {
            const placeholder = createUrlCardSkeletonElement();
            container.appendChild(placeholder);
            void replaceWithNestedPost(placeholder, known.card, contextOptions);
            return;
        }
        const cardLink = buildLinkCardElement(asLinkCard(known.card));
        container.appendChild(cardLink);
        remeasureUrlAttachment(cardLink);
        return;
    }

    const placeholder = createUrlCardSkeletonElement();
    container.appendChild(placeholder);

    const visibilityTarget = contextOptions.visibilityTarget;
    const deferred = visibilityTarget && typeof IntersectionObserver !== 'undefined';
    const viewerId = getCurrentUser()?.id;
    const client = globalThis.NyaitterClientInstance;
    const isCurrent = () => !deferred || (placeholder.isConnected
        && getCurrentUser()?.id === viewerId && globalThis.NyaitterClientInstance === client);
    const load = () => {
        if (!isCurrent()) return;
        void getUrlCard(targetUrl).then(async (card) => {
            if (!isCurrent() || !placeholder.parentElement) return;
            if (!card) {
                preserveViewportAround(placeholder, () => placeholder.remove());
                return;
            }
            if (card.type === 'nyaitter_post' && card.post
                && typeof contextOptions.renderPost === 'function') {
                await replaceWithNestedPost(placeholder, card, contextOptions, isCurrent);
                return;
            }
            const cardLink = buildLinkCardElement(asLinkCard(card));
            preserveViewportAround(placeholder, () => placeholder.replaceWith(cardLink));
            remeasureUrlAttachment(cardLink);
        });
    };
    // クランプしたURLカードではなく、ポスト全体の表示を待つ。
    if (deferred) whenVisible(visibilityTarget, load);
    else load();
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
