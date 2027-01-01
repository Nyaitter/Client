import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
test('the self-contained boot and offline navigation use one generated source and CSP-approved SW retry script',()=>{
    const html=read('index.html'),worker=read('sw.js'),style=read('tools/boot-surface.css').trim(),theme=read('tools/boot-reload.js').trim();
    const script='<script>'+theme+'</script>';
    const hash='sha256-'+createHash('sha256').update(theme).digest('base64');
    const sw=JSON.parse(worker.match(/const BOOT_SURFACE = (.*);\n\/\* boot surface:end/)[1]);
    assert.equal(sw.style,style);assert.equal(sw.script,script);assert.equal(sw.hash,hash);
    assert.ok(html.includes('<style id="boot-surface">'+style+'</style>'));
    assert.ok(!html.includes(script));assert.ok(!html.includes("script-src 'self' 'sha256-"));
    assert.ok(read('tools/build-assets.mjs').includes('js/bootRecovery.js'));
    assert.ok(!/@import\s|url\s*\(/i.test(style),'recovery must not fetch another stylesheet or image');
});
