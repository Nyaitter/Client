import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
function parseScripts(scripts) {
    const result = spawnSync(process.execPath, ['--expose-internals', '-e', `
        const { readFileSync } = require('node:fs');
        const { parse } = require('internal/deps/acorn/acorn/dist/acorn');
        const scripts = JSON.parse(readFileSync(0, 'utf8'));
        process.stdout.write(JSON.stringify(scripts.map(({ source, module }) => {
            try {
                return { ast: parse(source, {
                    ecmaVersion: 'latest',
                    sourceType: module ? 'module' : 'script',
                    locations: true,
                }) };
            } catch (error) {
                if (!(error instanceof SyntaxError)) throw error;
                return { syntax: { loc: { start: error.loc }, message: error.message } };
            }
        }), (_, value) => typeof value === 'bigint' ? null : value));
    `], { input: JSON.stringify(scripts), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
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

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    const diagnostics = checkBootFiles(process.argv[2] ?? root);
    for (const { file, line, column, message } of diagnostics) {
        console.error(`${file}:${line}:${column}: ${message}`);
    }
    if (diagnostics.length) process.exitCode = 1;
}
