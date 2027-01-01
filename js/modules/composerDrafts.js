import { positionElementRelativeToAnchor, trackAnchoredElement } from '../utils/anchorPosition.js';
import { getUrlAttachments } from '../utils/urlAttachment.js';
import { t } from './i18n.js';
import { getActiveScreenContext } from '../screenManager.js';
import { escapeHTML, showAppAlert, showToast } from '../utils/helpers.js';
import { getComposerFiles, setComposerFiles } from './composerFiles.js';
import { findAttachReferences, createAttachElementRegex, resolveStandaloneTagName } from './nyarkdown.js';
import { createDraftSyncStore, archiveDraft, sameDraft, sameDraftContent, readPostDrafts, readLegacyWorkingDraft } from './postDraftStorage.js';

let D = {};

export function registerComposerDraftsDeps(nextDeps) {
    D = nextDeps;
}

const latestDraftSelections = new WeakMap();
const restoringComposers = new WeakSet();
const stores = new Map();
const uploadStates = new WeakMap();

function accountStore(container, account = D.getPostingAccountId(container)) {
    const viewer=Number(container?._composerViewerId || D.getCurrentUser()?.id);
    account=Number(account);
    if(!viewer||!account||Number(D.getCurrentUser()?.id)!==viewer)return null;
    const key=viewer+':'+account;
    if(!stores.has(key)) stores.set(key,createDraftSyncStore({
        viewer,account,getClient:()=>globalThis.NyaitterClientInstance,
        canUse:()=>Number(D.getCurrentUser()?.id)===viewer,
    }));
    return stores.get(key);
}

// Resume only the current viewer's pending sync on actual connectivity
// restoration; no polling loop or requests for previously signed-in users.
if (typeof window !== 'undefined') window.addEventListener('online', () => {
    const viewer=Number(D.getCurrentUser?.()?.id);
    if(!viewer)return;
    for(const [key,store] of stores){
        if(!key.startsWith(viewer+':'))continue;
        for(const entry of Object.values(uploadsFor(store))){
            if(entry?.failed&&entry.start){
                entry.promise=null;
                void entry.start();
            }
        }
        void store.flush({refresh:true});
    }
});

function scopeOf(container) {
    return container?._composerDraftScope==='dock'?'quick':'full';
}
function autoTarget(container) {
    return Boolean(container?._ordinaryComposer&&!container._composerDiscarded);
}
function uploadsFor(store) {
    if(!uploadStates.has(store))uploadStates.set(store,{});
    return uploadStates.get(store);
}
function freshToken(){return D.createAttachmentId(new Set())}
function localDraftRecord(snapshot,store,account) {
    return {content:snapshot.content,files:snapshot.files.map(file=>{
        const entry=draftFileEntry(file,true);
        if(entry){
            const pendingId=store.getStagedId(file)||((!file._attachKey||file._attachUserId!==Number(account))?store.stageFile(file):null);
            if(pendingId)entry.pendingId=pendingId;
        }
        return entry;
    }).filter(Boolean),polls:snapshot.polls,settings:snapshot.settings};
}
function completeDraftRecord(snapshot,files) {
    return {content:snapshot.content,files,polls:snapshot.polls,settings:snapshot.settings};
}
function nonempty(snapshot) {
    return Boolean(snapshot?.content||snapshot?.files?.length||snapshot?.polls?.length);
}
function publishWorking(store,scope,draft,expected){
    store.transact(state=>{
        // The cloud may have changed while a local attachment upload was
        // pending. Preserve the other working revision before replacing it.
        if(state[scope]&&!sameDraft(state[scope],expected)&&!sameDraft(state[scope],draft))
            state.manual=archiveDraft(state.manual,state[scope]);
        state[scope]=draft;return state;
    });
}

export function isReferencedDraftFile(fileKey,account) {
    if(!fileKey||!account)return false;
    const references=draft=>(draft?.files||[]).some(file=>file.key===fileKey);
    if(readPostDrafts(account).some(references)||references(readLegacyWorkingDraft(account)))return true;
    for(const [key,store] of stores){
        if(!key.endsWith(':'+account))continue;
        const state=store.getState();
        if(references(state.full)||references(state.quick)||state.manual.some(references)
            ||references(store.getPending('full')?.draft)||references(store.getPending('quick')?.draft))return true;
    }
    return false;
}

// Every input writes local metadata immediately; file upload is a single
// coalesced operation using ensureFileAttachKey (shared with manual save/send).
export function saveAutomaticComposerDraft(container, {account=D.getPostingAccountId(container), immediate=false}={}) {
    if(!autoTarget(container)||restoringComposers.has(container))return null;
    const form=container.querySelector('.post-form');
    if(!form||form._composerAccepted||form.hasAttribute('aria-busy'))return null;
    const store=accountStore(container,account);
    if(!store)return null;
    const scope=scopeOf(container), states=uploadsFor(store), prior=states[scope];
    const snapshot=composerDraftSnapshot(container);
    const token=freshToken();
    if(prior?.timer)clearTimeout(prior.timer);
    const expected=container._draftWorkingExpected!==undefined ? container._draftWorkingExpected : (prior?.expected ?? store.getState()[scope]);
    const entry={token,snapshot,expected,store,scope,timer:null,promise:null};
    states[scope]=entry;
    container._draftWorkingToken=token;
    if(!nonempty(snapshot)){
        publishWorking(store,scope,null,expected);
        container._draftWorkingExpected=null;entry.expected=null;
        store.setPending(scope,null);
        entry.promise=Promise.resolve(true);
        return entry;
    }
    const missing=snapshot.files.some(file=>!file._attachKey||file._attachUserId!==Number(account));
    if(!missing){
        const draft=completeDraftRecord(snapshot,snapshot.files.map(file=>draftFileEntry(file)).filter(Boolean));
        publishWorking(store,scope,draft,expected);
        container._draftWorkingExpected=draft;entry.expected=draft;
        store.setPending(scope,null);
        entry.promise=Promise.resolve(true);
        return entry;
    }
    store.setPending(scope,{token,draft:localDraftRecord(snapshot,store,account)});
    function start(){
        if(entry.promise)return entry.promise;
        if(entry.timer)clearTimeout(entry.timer);
        entry.timer=null;
        entry.promise=(async()=>{
            const {files,skipped}=await serializeComposerDraftFiles(snapshot,Number(account));
            if(states[scope]!==entry)return false;
            if(skipped){
                entry.failed=true;
                store.setPending(scope,{token,draft:localDraftRecord(snapshot,store,account)});
                return false;
            }
            entry.failed=false;
            const draft=completeDraftRecord(snapshot,files);
            publishWorking(store,scope,draft,entry.expected);
            entry.expected=draft;
            if(container._draftWorkingToken===token)container._draftWorkingExpected=draft;
            store.setPending(scope,null);
            return true;
        })();
        return entry.promise;
    }
    entry.start=start;
    if(immediate)void start();
    else entry.timer=setTimeout(()=>void start(),350);
    return entry;
}

export function clearSubmittedAutomaticDraft(container,submission) {
    if(!submission)return;
    const {store,scope,token}=submission;
    const active=uploadsFor(store)[scope];
    if(active?.token!==token)return; // editing after submit is a new draft.
    if(active.timer)clearTimeout(active.timer);
    delete uploadsFor(store)[scope];
    store.setPending(scope,null);
    store.transact(state=>{
        // If a different cloud version arrived, do not clear it.
        if(sameDraft(state[scope],submission.expected))state[scope]=null;
        return state;
    });
    void store.flush();
}

async function restoreWorking(container,store,scope) {
    if(accountStore(container)!==store)return false;
    const draft=store.getWorking(scope);
    container._draftWorkingExpected=store.getState()[scope];
    if(!draft)return false;
    const account=D.getPostingAccountId(container),entry=uploadsFor(store)[scope];
    const pending=store.getPending(scope);
    const selection={automatic:true,store,scope,pendingFiles:pending && entry && pending.token===entry.token ? entry.snapshot.files : []};
    latestDraftSelections.set(container,selection);
    restoringComposers.add(container);
    try{
        const applied=await applyComposerDraft(container,draft,account,selection);
        if(applied)D.updatePostLimitIndicator(container);
        if(applied && container._autoDraftInitialized && container._resumePendingDraftUpload) {
            container._resumePendingDraftUpload=false;
            queueMicrotask(()=>saveAutomaticComposerDraft(container,{immediate:true}));
        }
        return applied;
    }finally{
        if(latestDraftSelections.get(container)===selection)restoringComposers.delete(container);
    }
}
export async function restoreAutomaticComposerDraft(container) {
    if(!autoTarget(container))return false;
    const account=D.getPostingAccountId(container);
    const store=accountStore(container,account);
    if(!store)return false;
    const scope=scopeOf(container),form=container.querySelector('.post-form');
    const syncing=store.flush({refresh:true});
    // Online GET normally finishes immediately; avoid making editor startup
    // wait on an unusable connection when we already have the local cache.
    await Promise.race([syncing,new Promise(resolve=>setTimeout(resolve,1500))]);
    if(!canApplyTo(container,form,account)||accountStore(container)!==store)return false;
    const applied=await restoreWorking(container,store,scope);
    if(!applied)void syncing.then(()=>{
        if(form.isConnected&&!form.closest('[inert]')&&!D.hasComposerDraftInput(container)&&
            accountStore(container)===store)void restoreWorking(container,store,scope);
    });
    return applied;
}

export function switchAutomaticComposerAccount(container,previousAccount) {
    if(!autoTarget(container)||!container._autoDraftInitialized)return;
    saveAutomaticComposerDraft(container,{account:previousAccount,immediate:true});
    restoringComposers.add(container);
    try{
        clearComposerDraftInput(container);
        D.restoreDraftSettings?.(container,{});
        container._draftWorkingExpected=null;
    }finally{restoringComposers.delete(container);}
    void restoreAutomaticComposerDraft(container).catch(console.error);
}

// Promotion moves the same working state to the full editor. Never wait
// for that editor's own attachment upload just to finish a UI gesture;
// transfer its pending draft and share the existing upload promise.
export async function promoteQuickAutomaticComposerDraft(container) {
    if(!autoTarget(container))return true;
    const store=accountStore(container),form=container.querySelector('.post-form');
    if(!store)return false;
    const fullPending=uploadsFor(store).full;
    // A separate older full draft still uploading cannot be archived as a
    // valid cloud manual draft until its attachments have verified keys.
    if(store.getPending('full')){
        if(!fullPending||!await (fullPending.promise||fullPending.start?.()||Promise.resolve(false))){
            showAppAlert(t('composer.draft_save_failed'));return false;
        }
    }
    if(!form?.isConnected||form.closest('[inert]')||accountStore(container)!==store)return false;
    saveAutomaticComposerDraft(container,{immediate:true});
    const pendingQuick=store.getPending('quick');
    const inherited=pendingQuick?.draft || store.getState().quick;
    if(inherited){
        store.transact(state=>{
            if(state.full&&!sameDraftContent(state.full,inherited))state.manual=archiveDraft(state.manual,state.full);
            // The pending local record has no verified attachment key yet;
            // do not put it in cloud state until the common serializer finishes.
            state.full=pendingQuick?null:inherited;
            state.quick=null;return state;
        });
    } else store.transact(state=>{state.quick=null;return state;});
    const oldQuick=uploadsFor(store).quick;
    if(oldQuick?.timer)clearTimeout(oldQuick.timer);
    if(pendingQuick)store.setPending('full',pendingQuick);
    delete uploadsFor(store).quick;
    store.setPending('quick',null);
    container._composerDraftScope='modal';
    container._draftWorkingExpected=store.getState().full;
    if(pendingQuick)saveAutomaticComposerDraft(container,{immediate:true});
    else if(!inherited)void restoreWorking(container,store,'full').catch(console.error);
    void store.flush();
    return true;
}

function composerDraftSnapshot(container) {
    const editor = container.querySelector('#post-content');
    return {
        content: editor ? D.getMarkdownEditorValue(editor) : '',
        files: [...getComposerFiles(container)],
        polls: (container._attachedPolls || []).map((poll) => ({ ...poll })),
        settings: D.captureDraftSettings?.(container) || {},
    };
}

function draftFileEntry(file,pending=false) {
    if(!file._attachId||(!pending&&!file._attachKey))return null;
    return {id:file._attachId,...(file._attachKey?{key:file._attachKey}:{}),name:file.name,type:file.type||'application/octet-stream',
        mask:Boolean(file._nyaitterMask),
        ...(Number.isInteger(file._attachWidth)&&file._attachWidth>0?{width:file._attachWidth}:{}),
        ...(Number.isInteger(file._attachHeight)&&file._attachHeight>0?{height:file._attachHeight}:{})};
}

// Shared manual/automatic attachment serialization. No unverified key is sent
// to the cloud draft metadata endpoint.
async function serializeComposerDraftFiles(state, accountId) {
    const files = [];
    let skipped = 0;
    for (const file of state.files) {
        try {
            await D.ensureFileAttachKey(file, accountId);
        } catch (_) {
            skipped += 1;
            continue;
        }
        const entry=draftFileEntry(file);
        if(!entry){skipped++;continue;}
        files.push(entry);
    }
    return { files, skipped };
}

function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('read failed'));
        reader.readAsDataURL(blob);
    });
}

function stripUnresolvedAttachElements(content, validIds) {
    let next = content;
    const urlIds = new Set(getUrlAttachments(content).flatMap(card => findAttachReferences(card.source)));
    for (const id of findAttachReferences(content)) {
        if (urlIds.has(id)) continue;
        if (validIds.has(id)) continue;
        const pattern = createAttachElementRegex();
        next = next.replace(pattern, (match, name, attachId) =>
            resolveStandaloneTagName(name) === 'attach' && attachId === id ? '' : match);
    }
    return next;
}

// 保存済みの下書きデータ（本文・添付・投票）をコンポーザーへ戻す。
function canApplyTo(container, form, accountId) {
    return form?.isConnected && !form.closest('[inert]') && D.getPostingAccountId(container) === accountId &&
        Number(container._composerViewerId || D.getCurrentUser()?.id)===Number(D.getCurrentUser()?.id);
}

async function applyComposerDraft(container, draft, accountId, selection) {
    const form = container.querySelector('.post-form');

    const restoredFiles = [];
    for (const entry of draft.files || []) {
        if (!entry?.id) continue;
        try {
            const pendingFile=selection?.pendingFiles?.find(file=>file._attachId===entry.id);
            if(pendingFile){restoredFiles.push(pendingFile);continue;}
            let blob=entry.pendingId&&selection?.automatic?await selection.store.readStagedFile(entry.pendingId):null;
            if(!blob&&entry.key){
                const api=globalThis.NyaitterClientInstance;
                let response=await api.requestResponse('GET','/post-drafts/attachment',{
                    query:{file_id:entry.key,as_user_id:accountId},cache:'no-store'
                });
                if(!response.ok && response.status===404){
                    const url=globalThis.NyaitterClientConfig?.userFileDownloadUrl?.(entry.key);
                    if(url)response=await fetch(url,{credentials:'include',cache:'no-store'});
                }
                if(response.ok)blob=await response.blob();
            }
            if(!blob)continue;
            const file=new File([blob],entry.name||'file',{type:entry.type||blob.type});
            file._attachId=entry.id;
            if(entry.pendingId)file._draftPendingIds=new Map([[Number(D.getCurrentUser()?.id)+':'+accountId+':',entry.pendingId]]);
            if(entry.key){file._attachKey=entry.key;file._attachUserId=accountId;}
            else if(entry.pendingId){
                file._draftPreparation=import('../utils/imageFile.js').then(async module=>{
                    const prepared=await module.compressImage(file);
                    if(prepared!==file){prepared._attachId=file._attachId;prepared._nyaitterMask=Boolean(file._nyaitterMask);prepared._draftPendingIds=file._draftPendingIds;}
                    return prepared;
                }).catch(()=>file);
            }
            if (Number.isInteger(entry.width) && entry.width > 0) file._attachWidth = entry.width;
            if (Number.isInteger(entry.height) && entry.height > 0) file._attachHeight = entry.height;
            file._nyaitterMask = Boolean(entry.mask);
            if (file.type.startsWith('image/')) {
                file._previewDataUrl = await blobToDataUrl(blob);
            }
            restoredFiles.push(file);
        } catch (_) {
            continue;
        }
    }
    const restoredPolls = Array.isArray(draft.polls)
        ? draft.polls.filter((poll) => poll && poll.id)
        : [];
    const validIds = new Set([
        ...restoredFiles.map((file) => file._attachId),
        ...restoredPolls.map((poll) => poll.id),
    ]);
    if (!canApplyTo(container, form, accountId)) return false;
    if (latestDraftSelections.get(container) !== selection || selection.signal?.aborted
        || D.hasComposerDraftInput(container)) return false;
    if (restoredFiles.length !== (draft.files?.length ?? 0)) {
        showAppAlert(t('post.attachment_download_failed'));
        if(!selection?.automatic)return false;
    }
    // 参照できなかったアタッチメントの要素は本文に残さない。
    const content = stripUnresolvedAttachElements(String(draft.content || ''), validIds);
    setComposerFiles(container, restoredFiles);
    container._attachedPolls = restoredPolls;
    const editor = container.querySelector('#post-content');
    if (editor) {
        editor.setAttribute?.('data-composer-draft-restored', 'true');
        D.setMarkdownEditorValue(editor, content);
    }
    const fileInput = container.querySelector('#file-input');
    if (fileInput && typeof DataTransfer !== 'undefined') {
        try {
            const list = new DataTransfer();
            restoredFiles.forEach((file) => list.items.add(file));
            fileInput.files = list.files;
        } catch (error) {
            // The composer model is authoritative; Safari may reject
            // synthetic FileList assignment, but must still render/send.
            console.warn('Draft file input restoration unavailable',error);
        }
    }
    D.renderSelectedFilePreviews(container);
    if(draft.settings)await D.restoreDraftSettings?.(container,draft.settings);
    if(selection?.automatic&&selection.store.getPending(selection.scope)&&restoredFiles.length===(draft.files?.length??0))
        container._resumePendingDraftUpload=true;
    return true;
}

function clearComposerDraftInput(container) {
    const editor = container.querySelector('#post-content');
    for (const file of getComposerFiles(container)) D.revokeFilePreviewUrl(file);
    setComposerFiles(container, []);
    container._attachedPolls = [];
    if (editor) D.setMarkdownEditorValue(editor, '');
    const fileInput = container.querySelector('#file-input');
    if (fileInput && typeof DataTransfer !== 'undefined') {
        fileInput.files = new DataTransfer().files;
    }
    D.renderSelectedFilePreviews(container);
    D.updatePostLimitIndicator(container);
}

export async function savePostDraftFromComposer(container) {
    const accountId=D.getPostingAccountId(container);
    const store=accountStore(container,accountId);
    if(!store)return;
    const form=container.querySelector('.post-form');
    const snapshot=composerDraftSnapshot(container);
    if(!nonempty(snapshot))return;
    const {files,skipped}=await serializeComposerDraftFiles(snapshot,accountId);
    if(skipped){showAppAlert(t('composer.draft_save_failed'));return;}
    const draft=completeDraftRecord(snapshot,files);
    const sameCurrent=()=>{
        if(!canApplyTo(container,form,accountId))return false;
        const current=composerDraftSnapshot(container);
        return current.content===snapshot.content&&current.files.length===snapshot.files.length&&
            current.files.every((file,index)=>file===snapshot.files[index])&&sameDraft(current.polls,snapshot.polls)&&
            sameDraft(current.settings,snapshot.settings);
    };
    const wasCurrent=sameCurrent();
    const scope=scopeOf(container);
    const active=uploadsFor(store)[scope];
    if(wasCurrent&&active?.timer)clearTimeout(active.timer);
    if(wasCurrent){delete uploadsFor(store)[scope];store.setPending(scope,null);}
    store.transact(state=>{
        // Explicit save and clear of its working slot are atomic in one CAS.
        if(!state.manual.some(item=>sameDraft({...item,id:undefined,savedAt:undefined},draft))){
            state.manual.unshift({...draft,id:D.createAttachmentId(new Set(state.manual.map(x=>x.id))),savedAt:Date.now()});
        }
        if(wasCurrent&&autoTarget(container)&&
            (sameDraft(state[scope],container._draftWorkingExpected)||sameDraftContent(state[scope],draft)))state[scope]=null;
        return state;
    });
    const synced=await store.flush();
    if(!synced){showAppAlert(t('composer.draft_save_failed'));return;}
    if(sameCurrent()){
        restoringComposers.add(container);
        try{clearComposerDraftInput(container);container._draftWorkingExpected=null;}
        finally{restoringComposers.delete(container);}
    }
    showToast(t('composer.draft_saved'));
}

function formatPostDraftDate(savedAt) {
    const date = new Date(savedAt);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function postDraftSummary(draft, attachPattern) {
    const content = String(draft.content || '');
    const lines = /[^\n]+/g;
    let match;
    while ((match = lines.exec(content))) {
        const line = match[0];
        const text = (line.includes('[') ? line.replace(attachPattern, '') : line).trim();
        if (text) return text;
    }
    return draft.files?.[0]?.name || '';
}

let activeDraftMenu = null;

export function closePostDraftsMenu(container, { restoreFocus = false } = {}) {
    if (activeDraftMenu?.container !== container) return false;
    const { menu, button, controller } = activeDraftMenu;
    activeDraftMenu = null;
    controller.abort();
    button.setAttribute('aria-expanded', 'false');
    menu.classList.add('hidden');
    if (restoreFocus && button.isConnected) button.focus({ preventScroll: true });
    return true;
}

function renderPostDraftsMenu(menu, drafts) {
    if (!drafts.length) {
        menu.innerHTML = `<p class="post-drafts-menu-empty">${t('composer.drafts_empty')}</p>`;
        return;
    }
    const attachPattern = createAttachElementRegex();
    menu.innerHTML = drafts.map((draft) => {
        const summary = postDraftSummary(draft, attachPattern);
        return `<button type="button" class="post-drafts-menu-item" data-draft-id="${escapeHTML(draft.id)}">
            <span class="post-drafts-menu-date">${escapeHTML(formatPostDraftDate(draft.savedAt))}</span>
            ${summary ? `<span class="post-drafts-menu-summary">${escapeHTML(summary)}</span>` : ''}
        </button>`;
    }).join('');
}

export function openPostDraftsMenu(container, { keyboard = false } = {}) {
    if (activeDraftMenu) {
        const sameComposer = activeDraftMenu.container === container;
        closePostDraftsMenu(activeDraftMenu.container);
        if (sameComposer) return;
    }
    const menu = container.querySelector('.post-drafts-menu');
    const button = container.querySelector('#post-submit-button');
    if (!menu || !button) return;
    D.closePostGroupMenu(container);
    D.closePostReplyControlMenu(container);
    D.closePostMaskMenu(container);
    D.closePostAccountMenu(container);
    D.closePostScheduleMenu(container);
    const accountId = D.getPostingAccountId(container);
    const store=accountStore(container,accountId);
    let shownDrafts=store?.getState().manual || [];
    renderPostDraftsMenu(menu,shownDrafts);

    const controller = new AbortController();
    const { signal } = controller;
    activeDraftMenu = { container, menu, button, controller };
    menu.classList.remove('hidden');
    button.setAttribute('aria-expanded', 'true');

    const position=()=>positionElementRelativeToAnchor(menu, button, {
        useFixed: true,
        useVisualViewport: true,
        avoidAnchor: true,
        gap: 10, signal,
    });
    trackAnchoredElement(position, signal, { defer: true, ignoreScrollWithin: menu, anchor: button });
    void store?.flush({refresh:true}).then(()=>{
        if(activeDraftMenu?.controller!==controller || signal.aborted)return;
        const next=store.getState().manual;
        if(sameDraft(shownDrafts,next))return;
        const focused=document.activeElement;
        const focusId=menu.contains(focused)?focused?.dataset?.draftId:null;
        const focusInside=menu.contains(focused)||(keyboard&&focused===button);
        shownDrafts=next;
        renderPostDraftsMenu(menu,shownDrafts);
        position();
        if(focusInside){
            const target=[...menu.querySelectorAll('button[data-draft-id]')].find(item=>item.dataset.draftId===focusId)
                ||menu.querySelector('button')||button;
            target.focus({preventScroll:true});
        }
    });
    menu.addEventListener('click', (event) => {
        const item = event.target.closest('[data-draft-id]');
        if (item) void restorePostDraft(container, item.dataset.draftId).catch((error) => console.error(error));
    }, { signal });
    const dismiss = () => closePostDraftsMenu(container);
    document.addEventListener('pointerdown', (event) => {
        if (event.target === container.closest('.modal-overlay')) return;
        if (!menu.contains(event.target) && !button.contains(event.target)) dismiss();
    }, { capture: true, signal });
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || event.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        closePostDraftsMenu(container, { restoreFocus: true });
    }, { capture: true, signal });
    window.addEventListener('hashchange', dismiss, { signal });
    getActiveScreenContext()?.signal.addEventListener('abort', dismiss, { once: true, signal });
    if (keyboard && activeDraftMenu?.container === container) menu.querySelector('button')?.focus({ preventScroll: true });
}

async function restorePostDraft(container, draftId) {
    const accountId = D.getPostingAccountId(container);
    if (activeDraftMenu?.container !== container) return;
    const { menu } = activeDraftMenu;
    if (!accountId || D.hasComposerDraftInput(container)) return;
    const store=accountStore(container,accountId);
    const drafts=store?.getState().manual||[];
    const draft=drafts.find(entry=>entry.id===draftId);
    closePostDraftsMenu(container, { restoreFocus: menu.contains(document.activeElement) });
    if (!draft) return;
    const selection = { signal: getActiveScreenContext()?.signal };
    latestDraftSelections.set(container, selection);
    if (!await applyComposerDraft(container, draft, accountId, selection)) return;
    D.updatePostLimitIndicator(container);
    saveAutomaticComposerDraft(container,{immediate:true});
}
