import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { embedBootSurface } from './bootSurface.mjs';
import bundles, { compatibilityStylesheets } from './stylesheetBundles.mjs';
import { retainedBuilds, retainedGitBuilds, shellAssetPriority } from './buildRetention.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const index = readFileSync('index.html', 'utf8');
const prioritizePreviousAsset = shellAssetPriority(index);
const versionEntryHash = createHash('sha256').update(readFileSync('client-version-entry.js')).digest('hex').slice(0, 16);
const siblingEsbuild = '../Nyaitter_Nyaitter/node_modules/.bin/esbuild';
const executable = process.env.ESBUILD || (existsSync(siblingEsbuild) ? siblingEsbuild : 'esbuild');
const esbuild = executable.includes('/') ? resolve(executable) : executable;
const assets = {};
const sizes = {};
const sourceHashes = {};
for (const [name, files] of Object.entries(bundles)) {
    const source = files.map(file => readFileSync(`css/${file}.css`, 'utf8')).join('\n');
    sourceHashes[name] = createHash('sha256').update(source).digest('hex');
    const css = execFileSync(esbuild, ['--minify', '--loader=css', '--log-level=warning'], { input: source });
    const hash = createHash('sha256').update(css).digest('hex').slice(0, 16);
    const filename = `${name}.${hash}.min.css`;
    assets[name] = filename;
    sizes[name] = css.length;
    writeFileSync(`css/${filename}`, css);
}
writeFileSync('js/stylesheetAssets.js', `export default ${JSON.stringify(assets, null, 4)};\nexport const compatibilityStylesheets = ${JSON.stringify(compatibilityStylesheets)};\nexport const sourceHashes = ${JSON.stringify(sourceHashes, null, 4)};\n`);
const logo = readFileSync('nyaitter-logo-final.svg', 'utf8').trim().replace(/>\s+</g, '><');
writeFileSync('js/logoAsset.js', `export default ${JSON.stringify(logo)};\n`);
const emojiFiles = new Map(readdirSync('emoji')
    .filter(file => /\.(?:svg|png|gif|webp)$/.test(file))
    .map(file => [file.slice(0, file.lastIndexOf('.')), file.slice(file.lastIndexOf('.') + 1)]));
const emojiCatalog = Object.fromEntries(JSON.parse(readFileSync('emoji/list.json', 'utf8')).map(({ id }) => {
    const format = emojiFiles.get(id);
    if (!format) throw new Error(`Emoji image missing: ${id}`);
    return [id, format];
}));
writeFileSync('js/customEmojiCatalog.js', `export default ${JSON.stringify(emojiCatalog, null, 4)};\n`);

const globals = [
    'js/bootRecovery.js', 'tools/boot-reload.js', 'js/zipWriter.js', 'js/debugSession.js', 'config.js', 'i18n.js', 'dm-key-code-store.js',
    'vendor/nyaitter.js/dist/nyaitter.js', 'vendor/nyaitterui/dist/nyaitter-ui.js',
];
const globalSource = globals.map(file => readFileSync(file, 'utf8')).join('\n;\n') +
    '\nObject.assign(globalThis, { Nyaitter, NyaitterUI });\n' + readFileSync('js/startupPreflight.js', 'utf8');
const globalDefines = ['--define:NYAITTER_BUNDLED=true'];
const globalHash = createHash('sha256').update(globalSource).update(globalDefines.join(' ')).digest('hex').slice(0, 16);
const globalFile = `boot-globals.${globalHash}.js`;
execFileSync(esbuild, [
    '--bundle', '--format=iife', '--minify', '--loader=js', '--sourcemap', '--sourcefile=boot-globals.js', `--outfile=${globalFile}`, ...globalDefines,
], { input: globalSource });

const RETAIN_PREVIOUS_BUILDS = 2;
const stage = 'dist/.build';
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
const metadataFile = `${stage}/meta.json`;
let entry;
try {
    execFileSync(esbuild, [
        'bootstrap.js', '--bundle', '--minify', '--format=esm', '--splitting', '--sourcemap',
        '--entry-names=[name].[hash]', '--chunk-names=[name].[hash]',
        `--outdir=${stage}`, `--metafile=${metadataFile}`, '--log-level=warning',
    ]);
    const { outputs } = JSON.parse(readFileSync(metadataFile, 'utf8'));
    unlinkSync(metadataFile);
    const byEntry = new Map(Object.keys(outputs).map(file => [outputs[file].entryPoint, file]));
    const startup = new Set();
    function includeStatic(file) {
        if (startup.has(file)) return;
        startup.add(file);
        for (const dependency of outputs[file].imports) {
            if (dependency.kind === 'import-statement') includeStatic(dependency.path);
        }
    }
    for (const source of ['bootstrap.js', 'js/appShellLogin.js', 'js/modules/tabSwipe.js', 'js/utils/inputLimits.js', 'js/modules/pullToRefresh.js']) {
        includeStatic(byEntry.get(source));
    }
    // Merge startup chunks while keeping their live exports available to lazy imports.
    const name = file => file.slice(stage.length + 1);
    const bridges = new Map();
    const internalEntries = new Set(['js/appShellLogin.js']);
    let symbolId = 0;
    const coreSource = [...startup].map(file => {
        if (internalEntries.has(outputs[file].entryPoint)) return '';
        const source = readFileSync(file, 'utf8');
        const exports = source.match(/export\{([^{}]+)\};\s*\/\/# sourceMappingURL=[^\n]+\s*$/)?.[1];
        if (!exports) return `import './${name(file)}';`;
        const bindings = exports.split(',').map(binding => ({
            name: binding.split(' as ').at(-1), symbol: 's' + (symbolId++).toString(36),
        }));
        const outward = bindings.map(({ name, symbol }) => `${symbol} as ${name}`);
        const inward = bindings.map(({ name, symbol }) => `${name} as ${symbol}`);
        bridges.set(file, `export { ${outward.join(', ')} } from './startup.js';\n`);
        return `export { ${inward.join(', ')} } from './${name(file)}';`;
    }).join('\n');
    execFileSync(esbuild, [
        '--bundle', '--format=esm', '--minify', '--sourcemap', '--sourcefile=startup-entry.js',
        '--outfile=startup.js', ...Object.keys(outputs)
            .filter(file => file.endsWith('.js') && !startup.has(file))
            .map(file => `--external:./${name(file)}`),
    ], { cwd: stage, input: coreSource });
    const lazyReferenced = new Set();
    for (const [outFile, info] of Object.entries(outputs)) {
        if (startup.has(outFile)) continue;
        for (const dep of info.imports || []) {
            if (startup.has(dep.path)) lazyReferenced.add(dep.path);
        }
    }
    for (const file of startup) {
        unlinkSync(`${file}.map`);
        if (bridges.has(file)) writeFileSync(file, bridges.get(file));
        else if (lazyReferenced.has(file)) writeFileSync(file, `import './startup.js';\n`);
        else unlinkSync(file);
    }
    const version = createHash('sha256');
    for (const file of readdirSync(stage).sort()) version.update(file).update(readFileSync(`${stage}/${file}`));
    const directory = `dist/${version.digest('hex').slice(0, 16)}`;
    rmSync(directory, { recursive: true, force: true });
    renameSync(stage, directory);
    for (const file of readdirSync('dist')) {
        if (`dist/${file}` !== directory && /\.js(?:\.map)?$/.test(file)) {
            rmSync(`dist/${file}`, { recursive: true, force: true });
        }
    }
    // 配信中に開いているタブが古いビルドの遅延チャンクを読み込めるよう、直近のビルドは残す。
    const previousBuilds = readdirSync('dist')
        .filter(file => /^[a-f0-9]{16}$/.test(file) && `dist/${file}` !== directory)
        .map(file => `dist/${file}`)
        .sort((a, b) => statSync(`${b}/startup.js`).mtimeMs - statSync(`${a}/startup.js`).mtimeMs);
    const keptBuilds = retainedBuilds(directory, previousBuilds, index, RETAIN_PREVIOUS_BUILDS, retainedGitBuilds(process.cwd()));
    for (const file of readdirSync('dist')) {
        const path = `dist/${file}`;
        if (/^[a-f0-9]{16}$/.test(file) && !keptBuilds.has(path)) {
            rmSync(path, { recursive: true, force: true });
        }
    }
    const builtFiles = new Set(readdirSync(directory));
    for (const f of builtFiles) {
        if (!f.endsWith('.js')) continue;
        const txt = readFileSync(`${directory}/${f}`, 'utf8');
        for (const m of txt.matchAll(/(?:from|import)\s*\(?\s*["']\.\/([^"']+\.js)["']/g)) {
            if (!builtFiles.has(m[1])) throw new Error(`Missing built chunk ${m[1]} referenced by ${f}`);
        }
    }
    entry = `${directory}/startup.js`;
} finally {
    rmSync(stage, { recursive: true, force: true });
}
const previousGlobals = readdirSync('.')
    .filter(file => /^boot-globals\.[a-f0-9]{16}\.js(?:\.map)?$/.test(file) && file !== globalFile && file !== `${globalFile}.map`)
    .sort((a, b) => prioritizePreviousAsset(a, b) || statSync(b).mtimeMs - statSync(a).mtimeMs);
for (const file of previousGlobals.slice(RETAIN_PREVIOUS_BUILDS * 2)) unlinkSync(file);
writeFileSync('index.html', index
    .replace(/(id="shell-styles" href="\.\/css\/)[^"]+/, `$1${assets.shell}`)
    .replace(/(id="boot-globals" src="\.\/)[^"]+/, `$1${globalFile}`)
    .replace(/(id="boot-module" src="\.\/)[^"]+/, `$1${entry}`)
    .replace(/(id="client-version-bridge" data-default type="module" src="\.\/)client-version-entry\.js[^"]*/, `$1client-version-entry.js?v=${versionEntryHash}`));

const keptCss = new Set(Object.values(assets));
const cssByBundle = new Map();
for (const file of readdirSync('css')) {
    const match = /^(.+)\.[a-f0-9]{16}\.min\.css$/.exec(file);
    if (!match || keptCss.has(file)) continue;
    const list = cssByBundle.get(match[1]) || [];
    list.push(file);
    cssByBundle.set(match[1], list);
}
for (const list of cssByBundle.values()) {
    list.sort((a, b) => prioritizePreviousAsset(`css/${a}`, `css/${b}`) || statSync(`css/${b}`).mtimeMs - statSync(`css/${a}`).mtimeMs);
    for (const file of list.slice(RETAIN_PREVIOUS_BUILDS)) unlinkSync(`css/${file}`);
}
console.table(sizes);

// Keep offline HTML and the SW fallback generated from the same critical source.
embedBootSurface();
