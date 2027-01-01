import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source=readFileSync(new URL('../js/startupPreflight.js',import.meta.url),'utf8');
function fixture({user=null,query='',hash='',offline=false,insideFrame=false,manual=false,sessionError=null}={}){
    const calls=[];
    let finish;
    const config={apiEndpoint:'https://fixture.test/app/api/',ready:new Promise(resolve=>{finish=resolve;})};
    const sandbox={
        URL,Promise,Map,globalThis:null,NyaitterClientConfig:config,
        location:{href:'https://fixture.test/app/'+query+hash,search:query,hash},
        navigator:{onLine:!offline},
        localStorage:{getItem:()=>manual?'0':null},
        Nyaitter:{NyaitterClient:class {
            constructor({baseUrl}){
                calls.push(['client',baseUrl]);
                this.system={getStatus:async()=>{calls.push(['status']);return {client_limits:{}};}};
                this.auth={
                    getMe:async()=>{calls.push(['session']);if(sessionError)throw sessionError;return {user};},
                    getProvidersResponse:async()=>{calls.push(['providers']);return {ok:true};},
                };
            }
        }},
    };
    sandbox.window={};sandbox.window.top=insideFrame?{}:sandbox.window;
    sandbox.globalThis=sandbox;
    vm.runInNewContext(source,sandbox);
    return {config,calls,finish,state:sandbox.NyaitterStartupPreflight};
}
test('guest preflight awaits known config, makes each existing request once, and is consumed once',async()=>{
    const {calls,finish,state}=fixture();
    assert.deepEqual(calls,[]);
    finish();
    const client=await state.ready;
    const status=await state.take('status',client);
    const session=await state.take('session',client);
    const providers=await state.take('providers',client);
    assert.equal(status.error,null);
    assert.equal(Object.keys(status.data.client_limits).length,0);
    assert.equal(session.data.user,null);
    assert.equal(providers.data.ok,true);
    assert.deepEqual(calls,[['client','https://fixture.test/app/api'],['status'],['session'],['providers']]);
    assert.equal(state.take('status',client),undefined);
    assert.equal(state.take('session',client),undefined);
    assert.equal(state.take('providers',client),undefined);
});
test('authenticated preflight does not request guest policy',async()=>{
    const {calls,finish,state}=fixture({user:{id:1}});
    finish();const client=await state.ready;
    assert.equal((await state.take('session',client)).data.user.id,1);
    assert.equal(state.take('providers',client),undefined);
    assert.deepEqual(calls,[['client','https://fixture.test/app/api'],['status'],['session']]);
});
for(const options of [{query:'?oauth=1'},{query:'?quickspace=1'},{hash:'#nyaitter-auth/foo'},
    {offline:true},{manual:true},{insideFrame:true}]){
    test('no preflight on restricted startup '+JSON.stringify(options),async()=>{
        const {calls,finish,state}=fixture(options);
        finish();const client=await state.ready;
        assert.equal(state.take('session',client),undefined);
        assert.deepEqual(calls,[['client','https://fixture.test/app/api']]);
    });
}
test('stale configured endpoint or different SDK client discards the early results',async()=>{
    const {config,finish,state}=fixture();
    finish();const client=await state.ready;
    config.apiEndpoint='https://other.invalid/api/';
    assert.equal(state.isCurrent(client),false);
    assert.equal(state.take('status',client),null);
    assert.equal(state.take('session',{}),null);
});
test('a rejected session is settled without a guest policy request except valid authentication rejection',async()=>{
    for(const code of [401,503]){
        const error=Object.assign(new Error('fixture'),{status:code});
        const {calls,finish,state}=fixture({sessionError:error});
        finish();const client=await state.ready;
        assert.equal((await state.take('session',client)).error,error);
        if(code===401) assert.equal((await state.take('providers',client)).data.ok,true);
        else assert.equal(state.take('providers',client),undefined);
        assert.equal(calls.filter(([name])=>name==='providers').length,code===401?1:0);
    }
});
