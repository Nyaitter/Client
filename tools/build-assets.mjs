import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const siblingEsbuild = '../Nyaitter_Nyaitter/node_modules/.bin/esbuild';
const esbuild = process.env.ESBUILD || (existsSync(siblingEsbuild) ? siblingEsbuild : 'esbuild');
const bundles = {
    shell: [
        'variables', 'core', 'components', 'shellDetails', 'adaptive', 'rankAvatar', 'modernStyle',
        '../vendor/nyaitterui/dist/nyaitter-ui',
    ],
    timeline: ['timeline', 'markdownFeature', '../vendor/nyarkdown/dist/nyarkdown'],
    navigationMotion: ['navigationMotion'],
    communityNote: ['communityNote'],
    markdownSyntax: ['markdownSyntax'],
    postSchedule: ['postSchedule'],
    imageModal: ['imageModal'],
    auth: ['misc'],
    dm: ['interaction', 'dmModern', 'mcs-base', 'mcs-message'],
    call: ['callFeature', 'mcs-base', 'mcs-call', 'mcs-sound'],
    stage: ['mcs-base', 'mcs-stage'],
    settings: ['settings'],
    sound: ['mcs-base', 'mcs-sound'],
    advancedTheme: ['advancedTheme'],
    admin: ['admin', 'adminBridge'],
    docs: ['docs'],
    social: ['social'],
    notifications: ['notifications'],
    rule: ['rule'],
    nyaitterAuth: ['nyaitterAuth'],
    postDetail: ['postDetail'],
    emojiPicker: ['emojiPicker'],
    poll: ['poll'],
    hub: ['hub'],
    ranking: ['ranking'],
};

const assets = {};
const sizes = {};
for (const [name, files] of Object.entries(bundles)) {
    const source = files.map(file => readFileSync(`css/${file}.css`, 'utf8')).join('\n');
    const css = execFileSync(esbuild, ['--minify', '--loader=css', '--log-level=warning'], { input: source });
    const hash = createHash('sha256').update(css).digest('hex').slice(0, 16);
    const filename = `${name}.${hash}.min.css`;
    assets[name] = filename;
    sizes[name] = css.length;
    writeFileSync(`css/${filename}`, css);
}
const index = readFileSync('index.html', 'utf8');
writeFileSync('index.html', index.replace(/(id="shell-styles" href="\.\/css\/)[^"]+/, `$1${assets.shell}`));
writeFileSync('js/stylesheetAssets.js', `export default ${JSON.stringify(assets, null, 4)};\n`);

const emojiFiles = new Map(readdirSync('emoji')
    .filter(file => /\.(?:svg|png|gif|webp)$/.test(file))
    .map(file => [file.slice(0, file.lastIndexOf('.')), file.slice(file.lastIndexOf('.') + 1)]));
const emojiCatalog = Object.fromEntries(JSON.parse(readFileSync('emoji/list.json', 'utf8')).map(({ id }) => {
    const format = emojiFiles.get(id);
    if (!format) throw new Error(`Emoji image missing: ${id}`);
    return [id, format];
}));
writeFileSync('js/customEmojiCatalog.js', `export default ${JSON.stringify(emojiCatalog, null, 4)};\n`);

for (const file of readdirSync('css')) {
    if (/\.[a-f0-9]{16}\.min\.css$/.test(file) && !Object.values(assets).includes(file)) {
        unlinkSync(`css/${file}`);
    }
}
console.table(sizes);
