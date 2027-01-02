import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const staleChunkReload = readFileSync(new URL('../js/modules/staleChunkReload.js', import.meta.url));
const bootstrap = readFileSync(new URL('../bootstrap.js', import.meta.url));

for (const query of ['', '?code=fixture']) {
    test(`static startup leaves version selection alone ${query || '(default)'}`, async t => {
        const dir = mkdtempSync(join(tmpdir(), 'nyaitter-bootstrap-'));
        t.after(() => rmSync(dir, { recursive: true, force: true }));
        mkdirSync(join(dir, 'js/modules'), { recursive: true });
        writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
        writeFileSync(join(dir, 'bootstrap.js'), bootstrap);
        writeFileSync(join(dir, 'js/modules/staleChunkReload.js'), staleChunkReload);
        writeFileSync(join(dir, 'js/modules/stylesheets.js'), 'export function loadStylesheets() {}');
        writeFileSync(join(dir, 'login.js'), 'globalThis.fixtureLogin = true;');
        writeFileSync(join(dir, 'js/main.js'), 'export function startAppWhenReady() { globalThis.fixtureStarted(); }');

        const { promise: started, resolve: start, reject: fail } = Promise.withResolvers();
        const touched = [];
        const globals = {
            document: {
                documentElement: { dataset: {} },
                getElementById: () => ({ addEventListener() {} }),
            },
            location: {
                href: 'https://client.test/prefix/' + query,
                reload: () => touched.push('reload'),
            },
            window: { nuiBootCheck() {}, addEventListener() {}, dispatchEvent: ({ detail }) => fail(detail) },
            caches: { open: () => touched.push('version cache') },
            Nyaitter: { NyaitterClient: class {} },
            NyaitterClientConfig: {
                clientNap: 'nyantorusabu/Client',
                apiEndpoint: 'https://client.test/prefix/api',
                ready: Promise.resolve(),
            },
            fixtureStarted: start,
            fixtureLogin: false,
            NyaitterClientInstance: undefined,
        };
        for (const [name, value] of Object.entries(globals)) {
            const previous = Object.getOwnPropertyDescriptor(globalThis, name);
            Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
            t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
        }
        await import(pathToFileURL(join(dir, 'bootstrap.js')).href);
        await started;

        assert.deepEqual(touched, []);
        assert.equal(globalThis.fixtureLogin, Boolean(query));
    });
}
