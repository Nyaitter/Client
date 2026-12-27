import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import bundles from '../tools/stylesheetBundles.mjs';
import assets, { compatibilityStylesheets, sourceHashes } from '../js/stylesheetAssets.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const bootFiles = ['bootstrap.js', 'sw.js', 'config.js', 'i18n.js', 'index.html'];

function inlineScripts(html) {
    const scripts = [];
    const tags = /<!--[\s\S]*?-->|<script\b((?:"[^"]*"|'[^']*'|[^'">])*)>([\s\S]*?)<\/script\s*>/gi;
    for (const match of html.matchAll(tags)) {
        if (match[1] === undefined) continue;
        const attrs = new Map();
        for (const [, name, doubleQuoted, singleQuoted, unquoted] of
            match[1].matchAll(/([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?/g)) {
            const key = name.toLowerCase();
            if (!attrs.has(key)) attrs.set(key, doubleQuoted ?? singleQuoted ?? unquoted ?? '');
        }
        const type = (attrs.get('type') ?? '').trim().toLowerCase();
        if (attrs.has('src') || (type && type !== 'module' &&
            !/^(?:text|application)\/(?:x-)?(?:java|ecma)script(?:;|$)/.test(type) &&
            !/^text\/(?:jscript|livescript|javascript1\.[0-5])$/.test(type))) continue;
        const start = match.index + '<script'.length + match[1].length + 1;
        const prefix = html.slice(0, start).replace(/[^\r\n]/g, ' ');
        scripts.push({ source: prefix + match[2], module: type === 'module' });
    }
    return scripts;
}

// Use the parser shipped with the Node runtime used by the startup checks.
function parseScripts(scripts, importsOnly = false) {
    const result = spawnSync(process.execPath, ['--expose-internals', '-e', `
        const { readFileSync } = require('node:fs');
        const { parse } = require('internal/deps/acorn/acorn/dist/acorn');
        const scripts = JSON.parse(readFileSync(0, 'utf8'));
        process.stdout.write(JSON.stringify(scripts.map(({ source, module, importsOnly }) => {
            try {
                const ast = parse(source, {
                    ecmaVersion: 'latest',
                    sourceType: module ? 'module' : 'script',
                    locations: true,
                });
                if (!importsOnly) return { ast };
                const imports = [];
                function visit(node) {
                    if (node.source && ['ImportDeclaration', 'ExportNamedDeclaration',
                        'ExportAllDeclaration', 'ImportExpression'].includes(node.type)) {
                        const source = node.source;
                        const url = source.type === 'MemberExpression' && !source.computed &&
                            source.property.name === 'href' && source.object.type === 'NewExpression' &&
                            source.object.callee.name === 'URL' && source.object.arguments[0]?.type === 'Literal';
                        imports.push({
                            specifier: url ? source.object.arguments[0].value : source.value,
                            clientUrl: Boolean(url),
                            line: node.loc.start.line,
                        });
                    }
                    for (const value of Object.values(node)) {
                        if (Array.isArray(value)) {
                            for (const child of value) if (child?.type) visit(child);
                        } else if (value?.type) visit(value);
                    }
                }
                visit(ast);
                return { imports };
            } catch (error) {
                if (!(error instanceof SyntaxError)) throw error;
                return { syntax: { loc: { start: error.loc }, message: error.message } };
            }
        }), (_, value) => typeof value === 'bigint' ? null : value));
    `], { input: JSON.stringify(scripts.map(script => ({ ...script, importsOnly }))), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stderr);
    return JSON.parse(result.stdout);
}

const builtins = runInNewContext('Object.getOwnPropertyNames(globalThis)');
const webGlobals = `
    AbortController AbortSignal Blob BroadcastChannel Cache CacheStorage CloseEvent
    CompressionStream console CountQueuingStrategy crypto CustomEvent DecompressionStream
    DOMException Event EventTarget fetch File FileReader FormData Headers IDBCursor IDBDatabase
    IDBFactory IDBIndex IDBKeyRange IDBObjectStore IDBOpenDBRequest IDBRequest IDBTransaction
    IDBVersionChangeEvent indexedDB MessageChannel MessageEvent MessagePort navigator
    performance Performance PromiseRejectionEvent ReadableStream Request Response
    structuredClone TextDecoder TextDecoderStream TextEncoder TextEncoderStream
    TransformStream URL URLSearchParams WebSocket WritableStream atob btoa caches
    clearInterval clearTimeout isSecureContext location origin queueMicrotask self
    setInterval setTimeout addEventListener dispatchEvent removeEventListener
`.trim().split(/\s+/);
const pageGlobals = `
    window document history localStorage sessionStorage screen frames parent top opener
    alert confirm prompt matchMedia getComputedStyle requestAnimationFrame cancelAnimationFrame
    requestIdleCallback cancelIdleCallback HTMLElement Element Node Document DOMParser
    Image Audio MutationObserver ResizeObserver IntersectionObserver Worker SharedWorker
    XMLHttpRequest CSS customElements visualViewport
`.trim().split(/\s+/);
const workerGlobals = ['clients', 'registration', 'skipWaiting', 'importScripts',
    'Client', 'Clients', 'ExtendableEvent', 'FetchEvent', 'ServiceWorkerGlobalScope'];

function scope(parent, variableScope = false) {
    const bindings = new Set();
    const current = { parent, bindings, variables: variableScope ? bindings : parent.variables };
    return current;
}

function inspectScript(ast, root, references) {
    function bind(pattern, current, declarations = current.bindings) {
        if (!pattern) return;
        switch (pattern.type) {
            case 'Identifier':
                declarations.add(pattern.name);
                break;
            case 'AssignmentPattern':
                bind(pattern.left, current, declarations);
                visit(pattern.right, current);
                break;
            case 'RestElement':
                bind(pattern.argument, current, declarations);
                break;
            case 'ArrayPattern':
                for (const element of pattern.elements) bind(element, current, declarations);
                break;
            case 'ObjectPattern':
                for (const property of pattern.properties) {
                    if (property.computed) visit(property.key, current);
                    bind(property.value ?? property.argument, current, declarations);
                }
                break;
        }
    }

    function visit(node, current) {
        if (!node) return;
        switch (node.type) {
            case 'Identifier':
                references.push({ node, current });
                return;
            case 'Program':
            case 'BlockStatement':
            case 'StaticBlock': {
                const block = node.type === 'Program' ? current : scope(current, node.type === 'StaticBlock');
                for (const statement of node.body) visit(statement, block);
                return;
            }
            case 'VariableDeclaration':
                for (const { id, init } of node.declarations) {
                    bind(id, current, node.kind === 'var' ? current.variables : current.bindings);
                    visit(init, current);
                }
                return;
            case 'FunctionDeclaration':
            case 'FunctionExpression':
            case 'ArrowFunctionExpression': {
                if (node.type === 'FunctionDeclaration') bind(node.id, current);
                const parameters = scope(current, true);
                bind(node.id, parameters);
                if (node.type !== 'ArrowFunctionExpression') parameters.bindings.add('arguments');
                for (const parameter of node.params) bind(parameter, parameters);
                visit(node.body, scope(parameters, true));
                return;
            }
            case 'ClassDeclaration':
            case 'ClassExpression': {
                if (node.type === 'ClassDeclaration') bind(node.id, current);
                const classScope = scope(current);
                bind(node.id, classScope);
                visit(node.superClass, classScope);
                visit(node.body, classScope);
                return;
            }
            case 'CatchClause': {
                const handler = scope(current);
                bind(node.param, handler);
                visit(node.body, handler);
                return;
            }
            case 'SwitchStatement': {
                visit(node.discriminant, current);
                const cases = scope(current);
                for (const branch of node.cases) visit(branch, cases);
                return;
            }
            case 'ForStatement':
            case 'ForInStatement':
            case 'ForOfStatement':
                current = scope(current);
                break;
            case 'ImportDeclaration':
                for (const specifier of node.specifiers) bind(specifier.local, current);
                return;
            case 'ExportNamedDeclaration':
                if (node.declaration) visit(node.declaration, current);
                else if (!node.source) {
                    for (const specifier of node.specifiers) visit(specifier.local, current);
                }
                return;
            case 'Property':
            case 'PropertyDefinition':
            case 'MethodDefinition':
                if (node.computed) visit(node.key, current);
                visit(node.value, current);
                return;
            case 'MemberExpression':
                visit(node.object, current);
                if (node.computed) visit(node.property, current);
                return;
            case 'LabeledStatement':
                visit(node.body, current);
                return;
            case 'BreakStatement':
            case 'ContinueStatement':
            case 'MetaProperty':
                return;
        }
        for (const value of Object.values(node)) {
            if (Array.isArray(value)) {
                for (const child of value) if (child?.type) visit(child, current);
            } else if (value?.type) {
                visit(value, current);
            }
        }
    }

    visit(ast, root);
}

function defined(name, current) {
    for (let frame = current; frame; frame = frame.parent) {
        if (frame.bindings.has(name)) return true;
    }
    return false;
}

export function checkBootFiles(dir) {
    const scripts = bootFiles.flatMap(file => {
        const source = readFileSync(join(dir, file), 'utf8');
        return (file === 'index.html' ? inlineScripts(source) : [{ source, module: file === 'bootstrap.js' }])
            .map(script => ({ ...script, file }));
    });
    const page = scope(null, true);
    const worker = scope(null, true);
    for (const name of [...builtins, ...webGlobals, ...pageGlobals]) page.bindings.add(name);
    for (const name of [...builtins, ...webGlobals, ...workerGlobals]) worker.bindings.add(name);

    const checks = parseScripts(scripts).map(({ ast, syntax }, index) => {
        const script = scripts[index];
        const globals = script.file === 'sw.js' ? worker : page;
        const references = [];
        if (ast) inspectScript(ast, script.module ? scope(globals, true) : globals, references);
        return { ...script, syntax, references };
    });
    return checks.flatMap(({ file, syntax, references }) => {
        const diagnostics = syntax ? [syntax] : references
            .filter(({ node, current }) => !defined(node.name, current))
            .map(({ node }) => ({ ...node, message: `Cannot find name '${node.name}'.` }))
            .sort((left, right) => left.start - right.start);
        return diagnostics.map(({ loc, name, message }) => ({
            file,
            line: loc.start.line,
            column: loc.start.column + 1,
            identifier: name ?? '',
            message,
        }));
    });
}

export function checkBuiltAssets() {
    const cssDir = join(root, 'css');
    const index = readFileSync(join(root, 'index.html'), 'utf8');
    const hash = source => createHash('sha256').update(source).digest('hex');

    assert.deepEqual(Object.keys(assets).sort(), Object.keys(bundles).sort());
    const sourceFiles = new Set(Object.values(bundles).flat().map(file => `${file}.css`));
    for (const file of compatibilityStylesheets) {
        const source = readFileSync(join(cssDir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').trim();
        const imports = [...source.matchAll(/@import\s+['"]\.\/([^/'"]+\.css)['"];\s*/g)];
        assert.ok(imports.length && imports.map(match => match[0]).join('') === source,
            `Expected only local stylesheet imports in css/${file}`);
        for (const [, target] of imports) {
            assert.ok(sourceFiles.has(target) && statSync(join(cssDir, target), { throwIfNoEntry: false })?.isFile(),
                `Missing bundled stylesheet css/${target} imported by css/${file}`);
        }
    }
    for (const file of readdirSync(cssDir)) {
        if (file.endsWith('.css') && !/\.[a-f0-9]{16}\.min\.css$/.test(file)) {
            assert.ok(sourceFiles.has(file) || compatibilityStylesheets.includes(file), `Unbundled stylesheet: css/${file}`);
        }
    }
    for (const [name, files] of Object.entries(bundles)) {
        const source = files.map(file => readFileSync(join(cssDir, `${file}.css`), 'utf8')).join('\n');
        assert.equal(hash(source), sourceHashes[name], `Rebuild stylesheet: ${name}`);
        const built = readFileSync(join(cssDir, assets[name]));
        assert.equal(assets[name], `${name}.${hash(built).slice(0, 16)}.min.css`);
    }
    assert.equal(index.match(/id="shell-styles" href="\.\/css\/([^"]+)"/)?.[1], assets.shell);

    const entry = index.match(/id="boot-module" src="\.\/([^"]+)"/)?.[1];
    assert.ok(entry && statSync(join(root, entry)).isFile(), 'Missing built boot module');
    const dist = join(root, dirname(entry));
    const scripts = readdirSync(dist).filter(file => file.endsWith('.js'))
        .map(file => ({ file, source: readFileSync(join(dist, file), 'utf8'), module: true }));
    const parsed = parseScripts(scripts, true);
    for (const [i, { file }] of scripts.entries()) {
        const { imports, syntax } = parsed[i];
        assert.ok(!syntax, `${file}: ${syntax?.message}`);
        for (const { specifier, clientUrl, line } of imports) {
            assert.equal(typeof specifier, 'string', `${file}:${line}: Unverifiable dynamic import`);
            const base = clientUrl ? join(root, 'index.html') : join(dist, file);
            if (clientUrl || specifier.startsWith('./') || specifier.startsWith('../')) {
                const target = fileURLToPath(new URL(specifier, pathToFileURL(base)));
                assert.ok(statSync(target, { throwIfNoEntry: false })?.isFile(),
                    `${file}:${line}: Missing import ${specifier}`);
            }
        }
    }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    const diagnostics = checkBootFiles(process.argv[2] ?? root);
    for (const { file, line, column, message } of diagnostics) {
        console.error(`${file}:${line}:${column}: ${message}`);
    }
    if (diagnostics.length) process.exitCode = 1;
    if (!process.argv[2]) checkBuiltAssets();
}
