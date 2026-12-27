import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkBootFiles, checkBuiltAssets } from './static-boot-check.mjs';

test('the checker rejects the boot regression and accepts its clean copy', t => {
    const dir = mkdtempSync(join(tmpdir(), 'nyaitter-static-boot-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const clean = 'const app = { memberUrl: location.href };\nconsole.log(app.memberUrl);\n';
    const regression = "void import(memberUrl('fixture/library', 'index.js')).catch(() => {});\n";
    writeFileSync(join(dir, 'bootstrap.js'), clean + regression);
    writeFileSync(join(dir, 'sw.js'), "importScripts('./config.js'); clients.matchAll(); self.skipWaiting();");
    writeFileSync(join(dir, 'config.js'), 'window.config = new URL(document.baseURI);');
    writeFileSync(join(dir, 'i18n.js'), "navigator.language; indexedDB.open('fixture');");
    writeFileSync(join(dir, 'index.html'), `
        <!-- <script>ignoreComment()</script> -->
        <script type="application/json">{"notJavaScript":true}</script>
        <script src="external.js">ignoreExternal()</script>
        <script type="module">const { href } = new URL(location.href); fetch(href);</script>
    `);

    const diagnostics = checkBootFiles(dir);
    assert.deepEqual(diagnostics.map(({ file, line, identifier }) => ({ file, line, identifier })), [
        { file: 'bootstrap.js', line: 3, identifier: 'memberUrl' },
    ]);
    writeFileSync(join(dir, 'bootstrap.js'), clean);
    assert.deepEqual(checkBootFiles(dir), []);
});

test('the checker resolves bindings and reports references in each boot script', t => {
    const dir = mkdtempSync(join(tmpdir(), 'nyaitter-static-boot-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const files = {
        'bootstrap.js': `
            const { prop: local = bootDefault } = window.options;
            const record = { property: local, shorthand, [computed]: 0 };
            /notAReference/.test(\`also text \${record.property}\`);
            function install(parameter = configValue) {
                if (parameter) { var saved = parameter; }
                return saved;
            }
            if (false) unreachable();
        `,
        'sw.js': 'clients.matchAll(); window.close(); missingWorker();',
        'config.js': 'const configValue = () => missingConfig;',
        'i18n.js': 'try { configValue(); } catch (error) { console.error(error); }\nerror;',
        'index.html': `<script type="module">
            import { external as imported } from './fixture.js';
            export const result = imported(configValue, missingInline);
        </script><script>result;</script>`,
    };
    for (const [file, source] of Object.entries(files)) writeFileSync(join(dir, file), source);

    assert.deepEqual(checkBootFiles(dir).map(({ file, identifier }) => [file, identifier]), [
        ['bootstrap.js', 'bootDefault'],
        ['bootstrap.js', 'shorthand'],
        ['bootstrap.js', 'computed'],
        ['bootstrap.js', 'unreachable'],
        ['sw.js', 'window'],
        ['sw.js', 'missingWorker'],
        ['config.js', 'missingConfig'],
        ['i18n.js', 'error'],
        ['index.html', 'missingInline'],
        ['index.html', 'result'],
    ]);
});

test('built stylesheets cover all CSS sources and built module imports resolve', checkBuiltAssets);
