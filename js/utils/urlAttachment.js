export const URL_ATTACH_MODE = '[attach=@url-v1 /]\n';
// A URL can span several attach IDs. Each ID fits the server's NyarkDown limit.
const payload = String.raw`\[attach=@([A-Za-z0-9_-]{1,31}) /\]`;
const cardPattern = String.raw`^\[attach=@url([+-]) /\]((?:${payload})+)$`;

export function urlAttachmentSource(url, linked = true) {
    const encoded = btoa(url).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    return `[attach=@url${linked ? '+' : '-'} /]`
        + encoded.match(/.{1,31}/g).map(chunk => `[attach=@${chunk} /]`).join('');
}

export function getUrlAttachments(source) {
    if (!source.includes('[attach=@url')) return [];
    const cards = [];
    const visible = source.replace(/^```[^\n]*\n[\s\S]*?(?:^```[^\n]*$|(?![\s\S]))/gm, code => code.replace(/[^\n]/g, ' '));
    for (const match of visible.matchAll(new RegExp(cardPattern, 'gm'))) {
        const encoded = Array.from(match[2].matchAll(new RegExp(payload, 'g')), part => part[1]).join('');
        try {
            const url = new URL(atob(encoded.replaceAll('-', '+').replaceAll('_', '/')));
            if (url.protocol !== 'https:' || url.username || url.password) continue;
            cards.push({
                url: url.href, linked: match[1] === '+', source: match[0],
                start: match.index, end: match.index + match[0].length,
            });
        } catch {
            continue;
        }
    }
    return cards;
}

export function splitUrlAttachmentMode(content) {
    const explicit = content.startsWith(URL_ATTACH_MODE);
    return { explicit, content: explicit ? content.slice(URL_ATTACH_MODE.length) : content };
}

export function serializeUrlAttachments(content) {
    return content && !content.startsWith(URL_ATTACH_MODE) ? URL_ATTACH_MODE + content : content;
}

// リンクカードの取得を待つ間に、カードと同じ形の場所を確保しておく。
export function createUrlCardSkeletonElement() {
    const skeleton = document.createElement('div');
    skeleton.className = 'url-card-skeleton';
    skeleton.setAttribute('aria-hidden', 'true');
    for (const variant of ['hostname', 'title', 'description', 'description-short']) {
        const line = document.createElement('span');
        line.className = `url-card-skeleton-line url-card-skeleton-${variant}`;
        skeleton.appendChild(line);
    }
    return skeleton;
}

export function postTextWithoutUrlAttachments(value) {
    const { content } = splitUrlAttachmentMode(String(value ?? ''));
    const cards = getUrlAttachments(content);
    if (!cards.length) return content;
    let result = '';
    let offset = 0;
    for (const { start, end } of cards) {
        if (start > 0 && content[start - 1] !== '\n') continue;
        result += content.slice(offset, start);
        const newline = content.indexOf('\n', end);
        if (newline === -1) return result.slice(0, -1);
        offset = newline + 1;
    }
    return result + content.slice(offset);
}

export function serializePostUrlAttachments(content, explicit = false) {
    return explicit || content.includes('https://') || getUrlAttachments(content).length
        ? serializeUrlAttachments(content) : content;
}
