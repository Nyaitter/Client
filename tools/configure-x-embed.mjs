import { readFile, writeFile } from 'node:fs/promises';
import { normalizeXEmbedBridgeUrl } from '../js/utils/xEmbedUrl.js';

const raw = process.argv[2] || '';
const disabled = raw === '--disable';
const bridge = disabled ? null : normalizeXEmbedBridgeUrl(raw, null);
if (!disabled && !bridge) throw new Error('Use the exact HTTPS NAP raw /owner/repo/ref/x-embed/ URL or --disable');
const parents = disabled ? [] : [...new Set(String(process.env.X_EMBED_PARENT_ORIGINS || '').split(',').map(s=>s.trim()).filter(Boolean))];
if (!disabled && (!parents.length || parents.some(s=>{
    try { const u=new URL(s); return u.origin!==s || u.protocol!=='https:' || u.port || u.username || u.password || u.origin===bridge.origin; }
    catch (_) { return true; }
}))) throw new Error('X_EMBED_PARENT_ORIGINS must contain exact, distinct HTTPS origins');

const root = new URL('../', import.meta.url);
const manifestPath = new URL('manifest.json',root), htmlPath = new URL('index.html',root);
const configPath = new URL('x-embed/bridge-config.js',root);
const manifest = JSON.parse(await readFile(manifestPath,'utf8'));
const previous = normalizeXEmbedBridgeUrl(manifest.x_embed_bridge_url, null)?.href ?? null;
const html = await readFile(htmlPath,'utf8');
let updated = false;
const nextHtml = html.replace(/(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]+)(")/i,
    (_,start,csp,end) => {
        const directives = csp.split(';').map(x=>x.trim());
        const index = directives.findIndex(x=>x.startsWith('frame-src '));
        if (index < 0) throw new Error('Client frame-src directive missing');
        const tokens = directives[index].split(/\s+/).filter(x=>x!==previous);
        if (bridge && !tokens.includes(bridge.href)) tokens.push(bridge.href);
        directives[index] = tokens.join(' ');
        updated = true;
        return start + directives.join('; ') + end;
    });
if (!updated) throw new Error('Client CSP meta not found');
if (disabled) delete manifest.x_embed_bridge_url;
else manifest.x_embed_bridge_url = bridge.href;
await writeFile(manifestPath, JSON.stringify(manifest,null,2)+'\n');
await writeFile(htmlPath,nextHtml);
await writeFile(configPath, 'export const BRIDGE_URL = '+JSON.stringify(bridge?.href || '')+';\nexport const PARENT_ORIGINS = Object.freeze('+JSON.stringify(parents)+');\n');

if (bridge) {
    const [,owner,repo,ref] = bridge.pathname.split('/');
    const scope = { host: bridge.hostname, repo: owner+'/'+repo, ref };
    const csp = [
        "default-src 'none'", "base-uri 'none'", "object-src 'none'", "form-action 'none'",
        'frame-ancestors ' + parents.join(' '),
        'script-src ' + bridge.href + 'bridge.js ' + bridge.href + 'bridge-config.js https://platform.x.com https://platform.twitter.com',
        'frame-src https://platform.x.com https://platform.twitter.com',
        'connect-src https://platform.x.com https://platform.twitter.com https://syndication.twitter.com',
        'img-src https://platform.x.com https://platform.twitter.com https://syndication.twitter.com',
        "style-src " + bridge.href + "bridge.css 'unsafe-inline'", "worker-src 'none'", "manifest-src 'none'",
    ].join('; ');
    const headers = {
        'Content-Security-Policy': csp,
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()',
        'Cache-Control': 'no-store',
    };
    console.log(JSON.stringify({
        NAP_PAGE_FRAME_SOURCES: Object.fromEntries(parents.map(s=>[new URL(s).hostname,[bridge.href]])),
        NAP_RAW_STATIC_POLICIES: ['index.html','bridge.js','bridge.css','bridge-config.js'].map(name=>({
            ...scope, asset:'x-embed/'+name, headers,
        })),
    }));
}
