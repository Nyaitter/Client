import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
export function embedBootSurface(directory = root) {
    const read = name => readFileSync(resolve(directory, name), 'utf8');
    const write = (name, body) => writeFileSync(resolve(directory, name), body);
    const style = read('tools/boot-surface.css').trim();
    const theme = read('tools/boot-reload.js').trim();
    const hash = 'sha256-' + createHash('sha256').update(theme).digest('base64');
    const script = '<script>' + theme + '</script>';
    const index = read('index.html')
        .replace(/<style id="boot-surface">[\s\S]*?<\/style>/, '<style id="boot-surface">' + style + '</style>');
    if (!index.includes('<style id="boot-surface">' + style)) throw new Error('Missing boot surface marker');
    write('index.html', index);
    const worker = read('sw.js').replace(
        /\/\* boot surface:generated \*\/[\s\S]*?\/\* boot surface:end \*\//,
        '/* boot surface:generated */\nconst BOOT_SURFACE = ' + JSON.stringify({style, script, hash}) + ';\n/* boot surface:end */',
    );
    if (!worker.includes(hash)) throw new Error('Missing worker boot surface marker');
    write('sw.js', worker);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) embedBootSurface();
