import { withRequestTimeout } from '../utils/requestTimeout.js';

const empty = () => ({full:null,quick:null,manual:[]});
const clone = value => JSON.parse(JSON.stringify(value));
const record = value => value && typeof value.content==='string' && Array.isArray(value.files)
    && Array.isArray(value.polls) ? value : null;
export function postDraftsKey(accountId) { return 'nyaitter-composer-drafts:'+accountId; }
export function composerDraftKey(accountId) { return 'nyaitter-composer-draft:'+accountId; }
export function readPostDrafts(accountId,storage=globalThis.localStorage) {
    try {
        const data=JSON.parse(storage.getItem(postDraftsKey(accountId))||'[]');
        return Array.isArray(data)?data.filter(x=>typeof x?.id==='string'&&x.id&&record(x)):[];
    } catch (_) {return [];}
}
export function readLegacyWorkingDraft(accountId,storage=globalThis.localStorage) {
    try{return record(JSON.parse(storage.getItem(composerDraftKey(accountId))||'null'));}
    catch(_){return null;}
}
function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value&&typeof value==='object') return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
    return value;
}
export function sameDraft(a,b) {
    return JSON.stringify(canonical(a??null))===JSON.stringify(canonical(b??null));
}
const normalize = state => ({
    full: record(state?.full),
    quick: record(state?.quick),
    manual: (Array.isArray(state?.manual)?state.manual:[]).filter(x=>record(x)&&typeof x.id==='string'&&x.id),
});
function comparable(draft) {
    if(!draft)return null;
    const {id,savedAt,settings,...body}=draft;
    return {...body,settings:{lock:false,mask:false,announcement:false,maskReason:'',group:null,
        replyControl:'everyone',scheduledAt:null,...settings}};
}
export function sameDraftContent(a,b) {return sameDraft(comparable(a),comparable(b));}
function hash(value) {
    let h=2166136261;
    for(const c of JSON.stringify(canonical(value)))h=Math.imul(h^c.charCodeAt(0),16777619);
    return (h>>>0).toString(36);
}
// The same content is never archived twice by a retry. If two devices edited
// the same manually saved ID, keep both under different IDs rather than lose.
export function archiveDraft(manual,draft) {
    if(!record(draft)||manual.some(entry=>sameDraftContent(entry,draft)))return manual;
    let id='conflict-'+hash(comparable(draft)), n=0;
    while(manual.some(entry=>entry.id===id))id='conflict-'+hash(comparable(draft))+'-'+(++n);
    return [{...clone(comparable(draft)),id,savedAt:Date.now()},...manual];
}
export function mergeDraftStates(baseState,localState,remoteState) {
    const base=normalize(baseState),local=normalize(localState),remote=normalize(remoteState);
    let manual=clone(remote.manual);
    for(const draft of local.manual){
        const existing=manual.find(entry=>entry.id===draft.id);
        if(!existing)manual.push(clone(draft));
        else if(!sameDraft(existing,draft))manual=archiveDraft(manual,draft);
    }
    const merged={full:null,quick:null,manual:[]};
    for(const scope of ['full','quick']){
        const b=base[scope], l=local[scope], r=remote[scope];
        if(sameDraft(l,r)||sameDraft(r,b))merged[scope]=l;
        else if(sameDraft(l,b))merged[scope]=r;
        else if(!l)merged[scope]=r; // a stale clear cannot clear someone else's edit
        else if(!r)merged[scope]=l;
        else {
            merged[scope]=l;
            manual=archiveDraft(manual,r);
        }
    }
    merged.manual=manual;
    return clone(merged);
}

// Pending-only File staging. It allows a browser reload while an attachment
// upload is in flight to recover the raw bytes. The cloud record never
// contains this ID, and committed attachments are not copied here.
let stagingDb;
const stagingWrites=new Map();
function openStaging(){
    if(!stagingDb)stagingDb=new Promise((resolve,reject)=>{
        const req=indexedDB.open('nyaitter-pending-draft-files',1);
        req.onupgradeneeded=()=>req.result.createObjectStore('files');
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);
        req.onblocked=()=>reject(Error('draft staging blocked'));
    }).catch(error=>{stagingDb=null;throw error;});
    return stagingDb;
}
async function stageTransaction(mode,operate){
    const db=await openStaging();
    return new Promise((resolve,reject)=>{
        const tx=db.transaction('files',mode),req=operate(tx.objectStore('files'));
        tx.oncomplete=()=>resolve(req?.result);
        tx.onerror=()=>reject(tx.error||req?.error);
        tx.onabort=()=>reject(tx.error||Error('pending file transaction aborted'));
    });
}
function writeStagedFile(id,file){
    const existing=stagingWrites.get(id);
    if(existing)return existing;
    const promise=stageTransaction('readwrite',store=>store.put(file,id))
        .then(()=>true,error=>{console.warn('Draft local upload staging failed',error);stagingWrites.delete(id);return false;});
    stagingWrites.set(id,promise);
    return promise;
}
async function readStagedFile(id){
    await stagingWrites.get(id);
    try{const value=await stageTransaction('readonly',store=>store.get(id));return value instanceof Blob?value:null;}
    catch(error){console.warn('Draft local staging read failed',error);return null;}
}

// One authenticated account state, one local cache, one serialized cloud queue.
// Text and pending upload metadata are saved synchronously. The cloud journal
// contains only complete drafts with verified attachment keys.
export function createDraftSyncStore({viewer,account=viewer,storage=globalThis.localStorage,getClient,
    canUse=()=>true,delay=600,clock=()=>Date.now()}){
    const key='nyaitter-draft-sync:'+viewer+':'+account;
    let cached=null;
    try{cached=JSON.parse(storage.getItem(key)||'null');}catch(_){}
    let revision=Number.isSafeInteger(cached?.revision)&&cached.revision>=0?cached.revision:null;
    let base=normalize(cached?.base), state=normalize(cached?.state), pending=cached?.pending||{};
    let migration=cached?.migration||[];
    let stagedIds=new Set(Array.isArray(cached?.stagedIds)?cached.stagedIds:[]);
    const stagingPrefix=viewer+':'+account+':';
    if(!cached&&viewer===account){
        // Old local storage keys are read, not destroyed or moved into the
        // manual list. They are removed only after independently verified cloud sync.
        const oldKey=composerDraftKey(account), manualKey=postDraftsKey(account);
        try{
            const fullRaw=storage.getItem(oldKey), manualRaw=storage.getItem(manualKey);
            const oldFull=readLegacyWorkingDraft(account,storage), oldManual=readPostDrafts(account,storage);
            state={full:oldFull,quick:null,manual:oldManual};
            if(oldFull&&fullRaw)migration.push({key:oldKey,raw:fullRaw});
            if(oldManual.length&&manualRaw&&Array.isArray(JSON.parse(manualRaw))&&JSON.parse(manualRaw).length===oldManual.length)migration.push({key:manualKey,raw:manualRaw});
        }catch(_){}
    }
    let timer=null,flight=null,refreshRequested=false,changed=0,nextRetry=0;
    let lastError=null;
    function persist(){
        try{storage.setItem(key,JSON.stringify({revision,base,state,pending,migration,stagedIds:[...stagedIds]}));return true;}
        catch(error){lastError=error;return false;}
    }
    persist();
    const query=viewer===account?{}:{as_user_id:account};
    function assertPayload(value){
        if(!value||!Number.isSafeInteger(value.revision)||value.revision<0||!value.state||
            !('full'in value.state)||!('quick'in value.state)||!Array.isArray(value.state.manual))
            throw Error('Invalid post-drafts response');
        return {revision:value.revision,state:normalize(value.state)};
    }
    async function request(method,body){
        const api=getClient();
        if(!api||!canUse())throw Error('Draft account no longer active');
        const response=await withRequestTimeout(10000,signal=>api.requestResponse(method,'/post-drafts',{
            query:method==='GET'?query:undefined,body:method==='PUT'?{...body,...query}:undefined,signal,cache:'no-store'
        }));
        const payload=await response.json().catch(()=>null);
        if(!canUse())throw Error('Draft account no longer active');
        if(!response.ok&&response.status!==409)throw Object.assign(Error('Draft sync HTTP '+response.status),{status:response.status});
        return {conflict:response.status===409,...assertPayload(payload)};
    }
    async function verifyMigration(){
        if(!migration.length||!canUse())return;
        const verified=await request('GET');
        // A newer device edit is possible: take remote state through the same
        // merge and retain old local keys until their contents are confirmed.
        if(verified.revision!==revision||!sameDraft(verified.state,base)){
            state=mergeDraftStates(base,state,verified.state);base=verified.state;revision=verified.revision;
            persist();return;
        }
        try{
            if(!persist())return;
            for(const item of migration)if(storage.getItem(item.key)===item.raw)storage.removeItem(item.key);
            migration=[];persist();
        }catch(_){}
    }
    function schedule(){
        if(timer!=null)clearTimeout(timer);
        timer=setTimeout(()=>{timer=null;void flush();},Math.max(delay,nextRetry-clock()));
    }
    async function cleanupStaging(){
        if(!sameDraft(state,base)||revision===null)return;
        const referenced=id=>{
            const inPending=values=>Object.values(values||{}).some(item=>(item?.draft?.files||[]).some(file=>file.pendingId===id));
            if(inPending(pending))return true;
            try{return inPending(JSON.parse(storage.getItem(key)||'null')?.pending);}catch(_){return true;}
        };
        for(const id of [...stagedIds]){
            if(referenced(id))continue;
            await stagingWrites.get(id);
            if(referenced(id))continue;
            try{
                await stageTransaction('readwrite',store=>store.delete(id));
                stagingWrites.delete(id);stagedIds.delete(id);
            }catch(error){console.warn('Draft staging cleanup failed',error);}
        }
        persist();
    }
    async function run(){
        try{
            if(refreshRequested||revision===null){
                refreshRequested=false;
                const result=await request('GET');
                state=mergeDraftStates(base,state,result.state);base=result.state;revision=result.revision;
                persist();
            }
            for(let n=0;n<4&&!sameDraft(state,base);n++){
                const submitted=clone(state), lastBase=clone(base);
                const result=await request('PUT',{base_revision:revision,state:submitted});
                if(result.conflict){
                    state=mergeDraftStates(lastBase,state,result.state);
                }else{
                    state=mergeDraftStates(submitted,state,result.state);
                }
                base=result.state;revision=result.revision;persist();
                if(!result.conflict&&sameDraft(state,base)&&migration.length)await verifyMigration();
            }
            if(sameDraft(state,base)&&migration.length)await verifyMigration();
            lastError=null;nextRetry=0;
            if(sameDraft(state,base))void cleanupStaging();
        }catch(error){
            lastError=error;
            // Old Server API and offline connections must not be hammered.
            nextRetry=clock()+(error.status===404?60000:15000);
            persist();
        }
    }
    const flushResult=()=>!lastError&&sameDraft(state,base);
    function flush({refresh=false}={}){
        if(refresh)refreshRequested=true;
        if(flight)return flight.then(()=>{
            // A caller joining an active save still receives a confirmed
            // boolean. An explicit refresh may arrive after the current
            // GET started: wait for its queued read before rendering results.
            if(refresh&&!lastError){
                if(refreshRequested)return flush({refresh:true});
                if(flight)return flight.then(flushResult);
            }
            return flushResult();
        });
        if(timer!=null){clearTimeout(timer);timer=null;}
        if(!canUse()||(!refresh&&clock()<nextRetry))return Promise.resolve(false);
        flight=run().finally(()=>{
            flight=null;
            // Retry a CAS collision after a capped run; offline only retries
            // on new input or an explicit reopen/online event.
            if(!lastError&&(refreshRequested||!sameDraft(state,base)))schedule();
        });
        return flight.then(flushResult);
    }
    function transact(update){
        const next=normalize(update(clone(state)));
        if(!sameDraft(next,state)){state=next;changed++;persist();schedule();}
        return clone(state);
    }
    return {
        getState:()=>clone(state),
        getStagedId(file){return file._draftPendingIds?.get(stagingPrefix)||null;},
        stageFile(file){
            if(!file._draftPendingIds)file._draftPendingIds=new Map();
            let id=file._draftPendingIds.get(stagingPrefix);
            if(!id){
                id=stagingPrefix+(typeof crypto.randomUUID==='function'?crypto.randomUUID():
                    Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2));
                file._draftPendingIds.set(stagingPrefix,id);
            }
            stagedIds.add(id);persist();
            void writeStagedFile(id,file);
            return id;
        },
        readStagedFile:id=>typeof id==='string'&&id.startsWith(stagingPrefix)?readStagedFile(id):null,
        getPending:scope=>pending[scope]||null,
        setPending(scope,value){
            if(value)pending={...pending,[scope]:value};
            else {const next={...pending};delete next[scope];pending=next;}
            persist();
            if(!value&&stagedIds.size)schedule();
        },
        getWorking:scope=>pending[scope]?.draft||state[scope],
        transact,flush,
        getError:()=>lastError,
        getVersion:()=>changed,
        isSynced:()=>!lastError&&revision!==null&&sameDraft(state,base)&&Object.keys(pending).length===0,
    };
}
