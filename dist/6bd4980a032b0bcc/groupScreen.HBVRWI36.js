import{a as ye}from"./chunk.I2AD25LZ.js";import{a as ve}from"./chunk.P7XKULPW.js";import{a as me,b as be}from"./chunk.XCXFH75O.js";import"./chunk.2KSN2RPC.js";import{g as X}from"./chunk.CUWNRSFW.js";import"./chunk.UHEXXA6W.js";import"./chunk.MBP3BMK2.js";import"./chunk.TSYXNYGH.js";import"./chunk.UWXVLPIZ.js";import"./chunk.2T5EEFX5.js";import"./chunk.23SXHCFG.js";import{a as fe,b as H}from"./chunk.6HKSLBRM.js";import{h as he}from"./chunk.GCGZRYN6.js";import"./chunk.NTSQDWEL.js";import"./chunk.IHR6Y4UU.js";import{a as D,b as V}from"./chunk.34G27JS6.js";import"./chunk.YFSFT7XE.js";import"./chunk.WWQOPP6K.js";import"./chunk.INE6HVIZ.js";import"./chunk.ZLZYAR47.js";import"./chunk.YMIJXFGF.js";import{d as pe,e as ge}from"./chunk.VVIN4JMR.js";import"./chunk.HY4WP44W.js";import{A as Y,p as Q}from"./chunk.HIHG7KIL.js";import{F as ee,M as b,T as I,x as S,z as R}from"./chunk.LZB4E3KU.js";import"./chunk.WATHSZ6M.js";import"./chunk.HVVGSIT2.js";import"./chunk.BIH5Y7CD.js";import"./chunk.DFZUERM2.js";import"./chunk.3UBBDBPF.js";import"./chunk.YD6VWIJH.js";import"./chunk.HABZBCDR.js";import{c as W}from"./chunk.CU65YFP4.js";import"./chunk.NKBQGVQC.js";import{a as G}from"./chunk.WCGC2MRJ.js";import"./chunk.33FAJ2W7.js";import{b as e}from"./chunk.GUJJLBMJ.js";var Ne={open:e("group.visibility.open"),open_invite:e("group.visibility.open_invite"),private:e("group.visibility.private"),invite:e("group.visibility.invite")},Se=[{id:"admin",label:e("group.perm.all_label"),badge:e("group.perm.all_badge"),description:e("group.perm.all_desc")},{id:"profile",label:e("group.perm.profile_label"),description:e("group.perm.profile_desc")},{id:"invite",label:e("group.perm.invite_label"),description:e("group.perm.invite_desc")},{id:"ban",label:e("group.perm.ban_label"),description:e("group.perm.ban_desc")},{id:"post",label:e("group.perm.post_label"),description:e("group.perm.post_desc")},{id:"announce",label:e("timeline.tab.announcements"),description:e("group.perm.announce_desc")},{id:"delete",label:e("group.perm.delete_label"),description:e("group.perm.delete_desc")}];function Pe(){return document.getElementById("groups-content")}function qe(n){let t=n?.membership?.role_id;return Array.isArray(n?.roles)&&n.roles.find(i=>String(i.id)===String(t))||null}function k(n,t){let i=Number(G()?.id);if(Number(n?.owner_id)===i)return!0;let o=qe(n)?.permissions||[];return o.includes("admin")||o.includes(t)}function U(n){return k(n,"admin")}function ae(n){return Number(n?.owner_id)===Number(G()?.id)}function ue(n,t="nui-avatar"){return V(D(n?.icon_data),t)}function Ge(n){let t=D(n?.header_image);return t?`<div class="nui-cover"><img src="${b(t)}" alt=""></div>`:""}function Ce(n){let t=Ne[n?.visibility]||e("group.visibility.open");return e("group.meta_line",{visibility:t,count:Number(n?.member_count||0)})}function Le(){return`<span class="nui-badge nui-badge-accent">${e("group.joined_badge")}</span>`}function _e(n,{joined:t=!1}={}){let i=b(String(n.id)),o=b(n.name||e("post.group_untitled")),u=b(n.description||e("group.no_description"));return`<article class="nui-list-item" data-nui="list-item" data-group-id="${i}">
        <a class="nui-list-link" href="#group/${i}">
            ${ue(n)}
            <div class="nui-list-copy">
                <span class="nui-list-title"><span class="nui-list-title-text">${o}</span>${t?Le():""}</span>
                <p class="nui-list-meta">${Ce(n)}<br>${u}</p>
            </div>
        </a>
    </article>`}var te=null;function xe(n){let t=G()?.id;if(t==null)return window.location.hash="#",null;pe("groups-screen",n);let i=Pe(),o=ge();if(!i||o?.screenId!=="groups-screen")return null;te?.();let u=new AbortController,s=()=>{u.abort(),r(),te=null},r=o.addCleanup(s);te=s;let{signal:p}=u,m=()=>!p.aborted&&G()?.id===t;return document.addEventListener("current-user-change",()=>{m()||s()},{signal:p}),{content:i,signal:p,isCurrent:m}}function ne(n,t,i=""){return`<section class="nui-section group-${n}-section" data-nui="section"${i?` data-nui-feature="${i}"`:""}>
        <div class="nui-section-heading"><h4 class="nui-section-title" id="group-${n}-title">${b(t)}</h4></div>
        <div class="nui-list group-${n}-list" id="group-${n}-list" role="region" aria-labelledby="group-${n}-title">
            <div class="group-list-feedback">
                <span class="nui-help-text" role="status"></span>
                <button type="button" class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary" hidden></button>
            </div>
        </div>
    </section>`}function De(n){let t=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(String(n||""));if(!t)throw new Error(e("group.image_format_invalid"));let i=t[1].toLowerCase(),o=atob(t[2]),u=new Uint8Array(o.length);for(let r=0;r<o.length;r+=1)u[r]=o.charCodeAt(r);let s={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[i]||"png";return new File([u],`group-image.${s}`,{type:i})}async function re(n,t,i){if(!n?.type?.startsWith("image/"))throw new Error(e("group.image_select_file"));let o=await new Promise((d,v)=>{let f=new FileReader;f.onload=()=>d(String(f.result||"")),f.onerror=()=>v(f.error||new Error(e("group.image_load_failed"))),f.readAsDataURL(n)}),u=await new Promise((d,v)=>{let f=new Image;f.onload=()=>d(f),f.onerror=()=>v(new Error(e("group.image_load_failed"))),f.src=o}),s=Math.min(1,t/u.width,i/u.height),r=Math.max(1,Math.round(u.width*s)),p=Math.max(1,Math.round(u.height*s)),m=document.createElement("canvas");m.width=r,m.height=p,m.getContext("2d")?.drawImage(u,0,0,r,p);let w=["image/jpeg","image/png","image/webp"].includes(n.type)?n.type:"image/png";return m.toDataURL(w)}async function Ae(n,t,i){let o=[],u=!1;try{for(let[r,p]of Object.entries(i)){if(!p)continue;let m=p.source?await me(De(p.source)):null;m&&o.push(m),t[r]=m}let s=globalThis.NyaitterClientInstance.groups;return u=!0,await(n?s.update(n,t):s.create(t))}catch(s){throw(!u||[400,401,403,404].includes(s?.status))&&await be(o),s}}function oe(n,t=""){n.innerHTML=V(t,"",{alt:e("group.icon_preview_alt")})}function se(n,t=""){n.innerHTML=t?`<img src="${b(t)}" alt="${e("group.header_preview_alt")}">`:`<span>${e("group.header_select")}</span>`,n.classList.toggle("is-empty",!t)}function He(){document.getElementById("group-edit-modal")?.remove();let n=null,t=null,i=document.createElement("div");i.id="group-edit-modal",i.className="modal-overlay nui-modal-backdrop group-modal-overlay",i.setAttribute("role","dialog"),i.setAttribute("aria-modal","true"),i.setAttribute("aria-labelledby","group-modal-title"),i.innerHTML=`<div class="modal-content group-modal-content nui-modal" style="width: min(544px, calc(100% - 2rem)); padding: 0;">
        <button type="button" class="modal-close-btn" aria-label="${e("common.close")}">\xD7</button>
        <form id="group-modal-form" class="nui-form group-modal-form">
            <div class="group-modal-body">
                <header class="group-modal-heading"><h3 id="group-modal-title" class="nui-modal-title">${e("group.create_title")}</h3><p class="nui-help-text">${e("group.modal_help_create")}</p></header>
                <div class="group-edit-hero">
                    <button type="button" class="group-edit-banner" id="group-header-picker" title="${e("group.header_select_title")}"></button>
                    <input type="file" id="group-header-input" accept="image/*" class="hidden">
                    <div class="group-edit-main">
                        <button type="button" class="group-edit-avatar" id="group-icon-picker" title="${e("group.icon_select_title")}"></button>
                        <input type="file" id="group-icon-input" accept="image/*" class="hidden">
                        <input name="name" class="group-edit-name" maxlength="100" required placeholder="${e("group.name_label")}" aria-label="${e("group.name_label")}">
                    </div>
                </div>
                <label>${e("report.description_label")}<textarea name="description" class="nui-input" maxlength="2000" rows="4" placeholder="${e("group.description_placeholder")}"></textarea></label>
                <label>${e("group.visibility_label")}</label>
                ${Te()}
            </div>
            <div class="settings-save-row"><button type="button" class="nui-button-secondary group-ui-secondary-button group-modal-cancel-button" data-nui="button-secondary" data-close-group-modal>${e("common.cancel")}</button><button type="submit" class="nui-button settings-primary-button" data-nui="button">${e("common.create")}</button></div>
        </form>
    </div>`,document.body.append(i);let o=i.querySelector("#group-modal-form"),u=i.querySelector("#group-icon-input"),s=i.querySelector("#group-header-input"),r=i.querySelector("#group-icon-picker"),p=i.querySelector("#group-header-picker");oe(r),se(p);let m=()=>{document.removeEventListener("keydown",w),i.remove()},w=d=>{d.key==="Escape"&&m()};document.addEventListener("keydown",w),i.querySelector(".modal-close-btn")?.addEventListener("click",m),i.querySelector("[data-close-group-modal]")?.addEventListener("click",m),i.addEventListener("click",d=>{d.target===i&&m()}),r?.addEventListener("click",()=>u?.click()),p?.addEventListener("click",()=>s?.click()),u?.addEventListener("change",async d=>{try{let v=d.target.files?.[0];if(!v)return;n=await re(v,300,300),oe(r,n)}catch(v){S(v.message||e("group.icon_select_failed"))}}),s?.addEventListener("change",async d=>{try{let v=d.target.files?.[0];if(!v)return;t=await re(v,1500,600),se(p,t)}catch(v){S(v.message||e("group.header_select_failed"))}}),o?.querySelectorAll('input[name="visibility"]').forEach(d=>{d.addEventListener("change",()=>{o.querySelectorAll(".group-visibility-card").forEach(v=>{v.classList.toggle("is-selected",v.dataset.visibilityCard===d.value)})})}),o?.addEventListener("submit",async d=>{if(d.preventDefault(),!o.reportValidity())return;let v=new FormData(o),f={name:v.get("name"),description:v.get("description"),visibility:v.get("visibility")};try{I(!0);let $=await Ae(null,f,{iconData:n?{source:n}:null,headerImage:t?{source:t}:null});H();let C=$.group;if(m(),!C?.id)throw new Error(e("group.updated_fetch_failed"));window.location.hash=`#group/${C.id}`}catch($){S($.message||e("group.create_failed"))}finally{I(!1)}}),requestAnimationFrame(()=>o?.querySelector('[name="name"]')?.focus())}var $e=30,we=30,z=50;function ie(n,t,{fetchPage:i,renderItem:o,pageSize:u=1/0,emptyText:s,onPage:r}){let p=n.content.querySelector(`#group-${t}-list`),m=p.querySelector(".group-list-feedback"),w=m.querySelector('[role="status"]'),d=m.querySelector("button"),v=0,f="idle",$=null,C=async()=>{if(!(!n.isCurrent()||f==="loading"||f==="done")){f="loading",$?.unobserve(m),d.setAttribute("aria-disabled","true"),w.textContent=e("common.loading"),p.setAttribute("aria-busy","true");try{let h=await i(v);if(!n.isCurrent())return;if(!Array.isArray(h))throw new Error(e("group.load_failed"));let E=m.previousElementSibling;if(m.insertAdjacentHTML("beforebegin",h.map(_=>o(_)).join("")),r?.(h,p),v+=h.length,document.activeElement===d&&h.length&&(E?E.nextElementSibling:p.firstElementChild).querySelector("a,button")?.focus(),h.length<u){f="done",v?m.remove():s?(w.textContent=s,d.remove()):p.closest("section").remove();return}f="more",w.textContent="",d.textContent=e("stage.more_button"),d.removeAttribute("data-group-retry"),t==="invites"&&(d.dataset.groupInvitesMore=""),d.hidden=!1,$?.observe(m)}catch(h){if(!n.isCurrent())return;f="failed",console.warn("\u30B0\u30EB\u30FC\u30D7\u4E00\u89A7\u3092\u8AAD\u307F\u8FBC\u3081\u307E\u305B\u3093\u3067\u3057\u305F\u3002",h),w.textContent=e("group.load_failed"),d.textContent=e("common.retry"),d.dataset.groupRetry="",d.hidden=!1}finally{p.removeAttribute("aria-busy"),d.removeAttribute("aria-disabled")}}};return d.addEventListener("click",C),t==="public"&&"IntersectionObserver"in window&&($=new IntersectionObserver(h=>{f==="more"&&h.some(E=>E.isIntersecting)&&C()},{rootMargin:"120px 0px"}),n.signal.addEventListener("abort",()=>$.disconnect(),{once:!0})),C()}function Oe(n){return`<article class="nui-list-item nui-row" data-nui="list-item"><div class="nui-list-copy"><span class="nui-list-title"><span class="nui-list-title-text">${b(n.group?.name||e("nav.groups"))}</span></span><p class="nui-list-meta">${e("group.invite_received_text")}</p></div><div class="nui-actions"><button type="button" class="nui-button settings-primary-button" data-nui="button" data-group-invite="${b(String(n.id))}" data-decision="accept">${e("group.join_short")}</button><button type="button" class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary" data-group-invite="${b(String(n.id))}" data-decision="decline">${e("group.decline")}</button></div></article>`}function Fe(n=document){n.querySelectorAll("[data-group-invite]").forEach(t=>{t.dataset.inviteBound!=="1"&&(t.dataset.inviteBound="1",t.addEventListener("click",async()=>{try{I(!0),await globalThis.NyaitterClientInstance.groups.respondInvite(t.dataset.groupInvite,t.dataset.decision),t.dataset.decision==="accept"&&H(),await Ue()}catch(i){S(i.message||e("group.invite_process_failed"))}finally{I(!1)}}))})}async function Ue(n=null){let t=xe(n);if(!t)return;let{content:i,signal:o}=t;document.getElementById("page-header-main").innerHTML=`<h2 id="page-title">${e("nav.groups")}</h2>`,i.innerHTML=`<main class="nui-page group-ui-page group-ui-index-page" data-nui="page">
        <header class="nui-page-heading settings-detail-heading group-ui-page-heading" data-nui="page-heading">
            <div><h3>${e("nav.groups")}</h3><p class="nui-help-text settings-group-description">${e("group.list_description")}</p></div>
            <button type="button" class="nui-button settings-primary-button" data-nui="button" id="open-create-group" data-nui-feature="groupCreate">${e("group.create_title")}</button>
        </header>
        ${ne("invites",e("group.invites_section"),"groupInvites")}
        ${ne("joined",e("group.joined_section"))}
        ${ne("public",e("group.public_section"),"groupDiscovery")}
    </main>`,i.querySelector("#open-create-group").addEventListener("click",()=>He());let u=globalThis.NyaitterClientInstance.groups,s=new Set;await Promise.all([ie(t,"joined",{fetchPage:async()=>(await fe()).groups,renderItem:r=>_e(r,{joined:!0}),emptyText:e("group.no_joined_groups"),onPage:r=>{r.forEach(p=>s.add(String(p.id)));for(let p of i.querySelectorAll("#group-public-list [data-group-id]"))s.has(p.dataset.groupId)&&p.querySelector(".nui-list-title").insertAdjacentHTML("beforeend",Le())}}),ie(t,"public",{pageSize:$e,fetchPage:async r=>(await u.list({limit:$e,offset:r},{signal:o})).groups,renderItem:r=>_e(r,{joined:s.has(String(r.id))}),emptyText:e("group.no_public_groups")}),ie(t,"invites",{pageSize:we,fetchPage:async r=>(await u.getInvitesMine({limit:we,offset:r})).invites,renderItem:Oe,onPage:(r,p)=>Fe(p)})])}async function Z(n,t="overview",i=null,o=null){let u=xe(i);if(!u)return;let{content:s,isCurrent:r}=u;document.getElementById("page-header-main").innerHTML=`<div class="header-with-back-button"><button class="header-back-btn" type="button" id="group-back-btn" aria-label="${b(e("common.back"))}">${W.back}</button><h2 id="page-title">${e("nav.groups")}</h2></div>`,document.getElementById("group-back-btn").addEventListener("click",()=>{window.location.hash="#groups"}),s.innerHTML=`<div class="group-screen-loading" role="status" aria-label="${b(e("common.loading"))}"><div class="spinner"></div></div>`;try{let p=await globalThis.NyaitterClientInstance.groups.get(n);if(!r())return;let m=p.group;if(!m)throw new Error(e("group.not_found"));document.getElementById("page-title").textContent=m.name||e("nav.groups"),t==="manage"?await Xe(u,m,o||"profile"):Ve(u,m,p.join_request||null)}catch(p){if(!r())return;s.innerHTML=`<div class="group-list-feedback">
            <p class="nui-empty-text" role="status">${e("group.detail_load_failed")}${b(p.message||"")}</p>
            <button type="button" class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary" data-group-retry>${e("common.retry")}</button>
        </div>`,s.querySelector("[data-group-retry]").addEventListener("click",()=>{r()&&Z(n,t,null,o)})}}function de(n){if(!n)return"";let t=je(n),i=String(n.name||"").trim();return t&&Ie[t]&&(!i||i===t)?Ie[t]:i||e("group.role_untitled")}function O(n){return`<div class="nui-section-heading"><h4 class="nui-section-title">${b(n)}</h4></div>`}function Ve(n,t,i=null){let{content:o}=n,u=t.membership,s=u?.status==="active",r=s?qe(t):null,p=s&&ae(t)?e("group.role_owner"):r?de(r):"",m=!!i,w=t.visibility==="open_invite"||t.visibility==="invite",d=!u||u.status==="pending"&&!w,v=U(t)||k(t,"profile")||k(t,"invite")||k(t,"ban"),f=b(String(t.id)),$=w?e("group.join_request_button"):e("group.join_button");if(o.innerHTML=`<main class="nui-page group-ui-page" data-nui="page">
        <section class="nui-card profile-hero" data-nui="card">
            ${Ge(t)}
            <div class="profile-hero-main">
                ${ue(t,"nui-avatar profile-hero-avatar")}
                <div class="profile-hero-copy"><h3>${b(t.name||"")}</h3><p class="nui-help-text settings-group-description">${Ce(t)}</p><p>${b(t.description||e("group.no_description"))}</p>${p?`<p class="group-my-role"><span class="nui-badge nui-badge-accent">${b(p)}</span></p>`:""}</div>
                <div class="profile-hero-actions">
                    ${d&&!m?`<button type="button" class="nui-button settings-primary-button" data-nui="button" id="join-group-btn">${$}</button>`:""}
                    ${m?`<button type="button" class="nui-button settings-primary-button" data-nui="button" disabled aria-disabled="true">${e("group.pending_approval")}</button>`:""}
                    ${u?.status==="invited"?`<span class="nui-badge nui-badge-accent">${e("group.invited_respond")}</span>`:""}
                    ${s&&!ae(t)?`<button type="button" class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary" id="leave-group-btn">${e("group.leave_button")}</button>`:""}
                    ${v?`<a class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary" href="#group/${f}/manage">${e("nav.settings")}</a>`:""}
                    <button type="button" class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary" id="share-group-btn" title="${e("group.share_title")}">${W.share}<span>${e("group.share_text")}</span></button>
                </div>
            </div>
        </section>
        ${s?`<section class="nui-section group-ui-posts"><div class="timeline-tabs-sticky-container group-ui-post-tabs"><div class="timeline-tabs nui-tabs" role="tablist" aria-label="${e("group.posts_view_label")}"><button type="button" class="group-post-tab-button active" data-group-post-mode="all" role="tab" aria-selected="true">${e("timeline.tab.all")}</button><button type="button" class="group-post-tab-button" data-group-post-mode="recommended" role="tab" aria-selected="false">${e("timeline.tab.recommended")}</button><button type="button" class="group-post-tab-button" data-group-post-mode="announcements" role="tab" aria-selected="false">${e("timeline.tab.announcements")}</button></div></div><div id="group-detail-posts"></div></section>`:`<p class="nui-empty-text">${e("group.posts_members_only")}</p>`}
    </main>`,s){let h=o.querySelector("#group-detail-posts"),E=o.querySelector(".group-ui-post-tabs .timeline-tabs"),_=(B="all")=>{h&&(h.replaceChildren(),he(h,"group_posts",{groupId:t.id,mode:B,groupModerator:U(t)}))};if(E){let B=X({container:E,tabSelector:"[data-group-post-mode]",contentContainer:h,getTabKey:l=>l.dataset.groupPostMode||"all",onTabChange:l=>_(l)});n.signal.addEventListener("abort",B.destroy,{once:!0})}_("all")}document.getElementById("join-group-btn")?.addEventListener("click",()=>Je(t)),document.getElementById("leave-group-btn")?.addEventListener("click",()=>ze(t)),document.getElementById("share-group-btn")?.addEventListener("click",()=>{ye("group",t.id).catch(h=>S(h.message||e("group.share_failed")))})}async function Je(n){try{I(!0),(await globalThis.NyaitterClientInstance.groups.join(n.id)).pending&&await S(e("group.join_request_sent")),H(),await Z(n.id)}catch(t){S(t.message||e("group.join_failed"))}finally{I(!1)}}async function ze(n){if(await R(e("group.leave_confirm")))try{I(!0),await globalThis.NyaitterClientInstance.groups.leave(n.id),H(),await Z(n.id)}catch(t){S(t.message||e("group.leave_failed"))}finally{I(!1)}}var Ze=[{id:"open",label:e("group.visibility.open"),description:e("group.visibility.open_desc")},{id:"open_invite",label:e("group.visibility.open_invite"),description:e("group.visibility.open_invite_desc")},{id:"private",label:e("group.visibility.private"),description:e("group.visibility.private_desc")},{id:"invite",label:e("group.visibility.invite"),description:e("group.visibility.invite_desc")}];function Te(n="open"){return`<div class="group-visibility-grid" role="radiogroup" aria-label="${e("group.visibility_label")}">
        ${Ze.map(t=>{let i=t.id===n;return`<label class="group-visibility-card ${i?"is-selected":""}" data-visibility-card="${t.id}">
                <input type="radio" name="visibility" value="${t.id}" ${i?"checked":""}>
                <div class="group-visibility-card-header">
                    <span>${b(t.label)}</span>
                </div>
                <p class="group-visibility-card-desc">${b(t.description)}</p>
            </label>`}).join("")}
    </div>`}function Ke(n){let t=D(n?.icon_data),i=D(n?.header_image),o=n?.visibility||"open";return`<form id="group-profile-form" class="nui-form group-profile-form" data-nui="form">
        <div class="group-edit-hero">
            <button type="button" class="group-edit-banner ${i?"":"is-empty"}" id="group-profile-header-picker" title="${e("group.image_picker_title")}">${i?`<img src="${b(i)}" alt="${e("group.header_preview_alt")}">`:`<span>${e("group.header_select")}</span>`}</button>
            <input type="file" id="group-profile-header-input" accept="image/*" class="hidden">
            <div class="group-edit-main">
                <button type="button" class="group-edit-avatar" id="group-profile-icon-picker" title="${e("group.image_picker_title")}">${V(t,"",{alt:e("group.icon_preview_alt")})}</button>
                <input type="file" id="group-profile-icon-input" accept="image/*" class="hidden">
                <input id="group-profile-name" name="name" class="group-edit-name" maxlength="100" required value="${b(n?.name||"")}" aria-label="${e("group.name_label")}">
            </div>
        </div>
        <div class="group-edit-actions">
            <button type="button" class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary" id="reset-group-profile-icon">${e("group.icon_delete")}</button>
            <button type="button" class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary" id="reset-group-profile-header">${e("group.header_delete")}</button>
        </div>
        <label for="group-profile-description">${e("report.description_label")}</label>
        <textarea id="group-profile-description" name="description" class="nui-input" maxlength="2000" rows="4" placeholder="${e("group.description_placeholder")}">${b(n?.description||"")}</textarea>
        <label>${e("group.visibility_label")}</label>
        ${Te(o)}
        <p class="nui-help-text group-profile-save-status" id="group-profile-save-status" role="status" aria-live="polite">${e("group.autosave_note")}</p>
    </form>`}var Ee={admin:1,member:2},Ie={admin:e("group.role_admin"),member:e("group.role_member")};function je(n){if(!(n?.is_system??n?.isSystem))return null;let t=Number(n?.sort_order??n?.sortOrder);return Object.entries(Ee).find(([,i])=>i===t)?.[0]||Object.keys(Ee).find(i=>n?.name===i)||"system"}function ke(n=null){let t=new Set(Array.isArray(n?.permissions)?n.permissions:[]);return Se.map(i=>{let o=t.has(i.id);return`<label class="group-perm-row nui-toggle">
            <span class="group-perm-copy">
                <span class="group-perm-title"><strong>${b(i.label)}</strong>${i.badge?`<span class="nui-badge">${b(i.badge)}</span>`:""}</span>
                <span class="nui-help-text">${b(i.description)}</span>
            </span>
            <input type="checkbox" name="permissions" value="${b(i.id)}" ${o?"checked":""} class="nui-toggle-input group-role-perm-checkbox" role="switch">
            <span class="nui-toggle-track" aria-hidden="true"><span class="nui-toggle-thumb"></span></span>
        </label>`}).join("")}function Be(n){let t=Array.isArray(n?.permissions)?n.permissions:[];return t.includes("admin")?`<span class="nui-badge nui-badge-accent">${e("group.role_all_permissions")}</span>`:t.length===0?`<span class="nui-badge">${e("group.role_no_permissions")}</span>`:t.map(i=>{let u=Se.find(s=>s.id===i)?.label||i;return`<span class="nui-badge">${b(u)}</span>`}).join("")}function We(n){let t=b(String(n.id)),o=!!je(n),u=b(n.name||e("group.role_untitled"));return`<article class="group-role-row" id="role-card-${t}" data-role-id="${t}">
        <div class="group-role-summary">
            <div class="group-role-summary-main">
                <div class="group-role-title-row">
                    <h5 class="group-role-title" data-role-title="${t}">${b(de(n))}</h5>
                    ${o?"":`<span class="nui-badge">${e("group.role_custom")}</span>`}
                </div>
                <div class="group-role-perm-preview" data-role-preview="${t}">
                    ${Be(n)}
                </div>
            </div>
            <div class="nui-actions group-role-summary-actions">
                    <button type="button" class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary" data-toggle-role="${t}" aria-expanded="false" aria-controls="role-editor-${t}">
                        ${e("post.edit")}
                    </button>
                    ${o?"":`<button type="button" class="nui-button-danger" data-nui="button-danger" data-delete-role="${t}" aria-label="${e("group.role_delete_aria",{name:u})}">${e("post.delete")}</button>`}
            </div>
        </div>
        <div class="group-role-editor-pane hidden" id="role-editor-${t}">
            <form class="group-role-edit-form nui-form" data-nui="form" data-edit-group-role="${t}">
                <div class="nui-field">
                    <label for="role-name-${t}">${e("group.role_name_label")}</label>
                    <input id="role-name-${t}" name="name" maxlength="50" required value="${u}" class="nui-input">
                </div>
                <div class="group-role-perm-section">
                    <div class="group-role-perm-header">
                        <span class="group-role-input-label">${e("group.role_actions_label")}</span>
                        <span class="nui-help-text">${e("group.role_actions_hint_edit")}</span>
                    </div>
                    <div class="group-perm-list">
                        ${ke(n)}
                    </div>
                </div>
                <div class="group-role-card-actions">
                    <span class="group-role-save-status" id="save-status-${t}" role="status" aria-live="polite"></span>
                    <button type="button" class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary" data-cancel-role="${t}">${e("common.close")}</button>
                    <button type="submit" class="nui-button settings-primary-button group-role-save-btn" data-nui="button">${e("group.role_save")}</button>
                </div>
            </form>
        </div>
    </article>`}function Qe(n){let t=Array.isArray(n.roles)?n.roles:[];return`<div class="group-roles-container">
        <div class="nui-toolbar group-roles-toolbar">
            <p class="nui-help-text">${e("group.roles_intro")}</p>
            <button type="button" class="nui-button settings-primary-button" data-nui="button" id="toggle-create-role-btn">
                ${e("group.role_add")}
            </button>
        </div>

        <div id="group-role-create-wrapper" class="group-role-create-wrapper hidden">
            <form id="group-role-form" class="group-role-edit-form nui-form" data-nui="form">
                <div class="group-role-create-header">
                    <h5 class="nui-section-title">${e("group.role_create_title")}</h5>
                    <button type="button" class="modal-close-btn" id="cancel-create-role-btn" aria-label="${e("common.close")}">\xD7</button>
                </div>
                <div class="nui-field">
                    <label for="create-role-name">${e("group.role_name_label")}</label>
                    <input id="create-role-name" name="name" maxlength="50" required placeholder="${e("group.role_name_placeholder")}" class="nui-input">
                </div>
                <div class="group-role-perm-section">
                    <div class="group-role-perm-header">
                        <span class="group-role-input-label">${e("group.role_actions_label")}</span>
                        <span class="nui-help-text">${e("group.role_actions_hint_create")}</span>
                    </div>
                    <div class="group-perm-list">
                        ${ke()}
                    </div>
                </div>
                <div class="group-role-card-actions">
                    <button type="button" class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary" id="cancel-create-role-btn-action">${e("common.cancel")}</button>
                    <button type="submit" class="nui-button settings-primary-button" data-nui="button">${e("group.role_create_title")}</button>
                </div>
            </form>
        </div>

        <div class="group-role-list">
            ${t.map(i=>We(i)).join("")}
        </div>
    </div>`}var J=50;function Me(n,t){let i=Array.isArray(t.roles)?t.roles:[],o=U(t),u=k(t,"ban"),s=n.membership||{},r=n.user||{},p=Number(s.user_id)===Number(t.owner_id),m=b(r.name||e("dm.user_number",{id:s.user_id})),w=b(ee(r)||`#${s.user_id}`);return`<article class="nui-list-item nui-row group-member-item" data-nui="list-item" data-member-id="${Number(s.user_id)}" data-member-search-text="${b((r.name||"").toLowerCase())} ${String(s.user_id)}">
        <div class="group-member-info">
            <img ${Q(r)} ${Y(r)} class="nui-avatar group-member-avatar" alt="">
            <div class="group-member-details">
                <div class="group-member-name-row">
                    <span class="group-member-name">${m}</span>
                    ${p?`<span class="nui-badge nui-badge-accent">${e("group.role_owner")}</span>`:""}
                </div>
                <span class="group-member-handle">${w}</span>
            </div>
        </div>
        <div class="nui-actions group-member-actions">
            ${o&&!p?`<select class="settings-select group-ui-role-select nui-input" data-member-role="${Number(s.user_id)}" aria-label="${e("group.member_role_aria",{name:m})}">${i.map(d=>`<option value="${b(String(d.id))}" ${String(d.id)===String(s.role_id)?"selected":""}>${b(de(d))}</option>`).join("")}</select>`:""}
            ${u&&!p?`<button type="button" class="nui-button-danger settings-session-revoke-button" data-nui="button-danger" data-ban-member="${Number(s.user_id)}" aria-label="${e("group.member_ban_aria",{name:m})}">${e("group.ban_button")}</button>`:""}
        </div>
    </article>`}function Ye(n,{canProfile:t,canMembers:i,canInvite:o,canAdmin:u,canTransfer:s}){let r=[];return t&&r.push({id:"profile",label:e("group.tab_profile_label"),description:e("group.tab_profile_desc")}),i&&r.push({id:"members",label:e("group.role_member"),description:e("group.tab_members_desc")}),o&&r.push({id:"invites",label:e("group.perm.invite_label"),description:e("group.tab_invites_desc")}),u&&r.push({id:"roles",label:e("group.tab_roles_label"),description:e("group.tab_roles_desc")}),s&&r.push({id:"danger",label:e("group.tab_danger_label"),description:e("group.tab_danger_desc")}),r}function Re(n){let t=n.user||{},i=Number(n.userId??n.user_id),o=b(t.name||e("dm.user_number",{id:i}));return`<article class="nui-list-item nui-row group-request-card" data-nui="list-item">
        <div class="group-member-info">
            <img ${Q(t)} ${Y(t)} class="nui-avatar group-member-avatar" alt="">
            <div class="group-member-details">
                <span class="group-member-name">${o}</span>
                <span class="group-member-handle">${b(ee(t)||`#${i}`)}</span>
            </div>
        </div>
        <div class="nui-actions group-request-actions">
            <button type="button" class="nui-button settings-primary-button" data-nui="button" data-join-request="${b(String(n.id))}" data-decision="approve">${e("group.approve")}</button>
            <button type="button" class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary" data-join-request="${b(String(n.id))}" data-decision="decline">${e("group.decline")}</button>
        </div>
    </article>`}async function Xe(n,t,i="profile"){let{content:o}=n;if(!U(t)&&!k(t,"profile")&&!k(t,"invite")&&!k(t,"ban")){o.innerHTML=`<p class="nui-empty-text">${e("group.no_manage_permission")}</p>`;return}let u=k(t,"profile"),s=k(t,"invite"),r=k(t,"ban"),p=U(t),m=p||r,w=ae(t),[d,v]=await Promise.all([m?globalThis.NyaitterClientInstance.groups.getMembers(t.id,{status:"active",limit:J,offset:0}):Promise.resolve({members:[]}),s?globalThis.NyaitterClientInstance.groups.getJoinRequests(t.id,{status:"pending",limit:z,offset:0}):Promise.resolve({join_requests:[]})]);if(!n.isCurrent())return;let f=Array.isArray(d.members)?d.members:[],$=Array.isArray(v.join_requests)?v.join_requests:[],C=b(String(t.id)),h=Ye(t,{canProfile:u,canMembers:m,canInvite:s,canAdmin:p,canTransfer:w}),E=h.some(_=>_.id===i)?i:h[0]?.id||"profile";o.innerHTML=`<main class="nui-page group-ui-page group-ui-manage-page" data-nui="page">
        <header class="nui-page-heading settings-detail-heading group-ui-page-heading" data-nui="page-heading">
            <div class="group-ui-manage-context">
                ${ue(t,"nui-avatar group-ui-manage-avatar")}
                <div class="group-ui-manage-heading-copy">
                    <h3>${e("group.manage_heading",{name:b(t.name||""),tab:e("group.manage_fallback")})}</h3>
                    <p class="nui-help-text settings-group-description">${b(h.find(_=>_.id===E)?.description||"")}</p>
                </div>
            </div>
            <a href="#group/${C}" class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary">${e("group.back_to_group")}</a>
        </header>
        <div class="nui-split settings-layout group-ui-manage-layout">
            <div class="nui-nav settings-group-list group-ui-manage-nav" role="tablist" aria-label="${e("group.manage_eyebrow")}" data-nui="nav">
                ${h.map(_=>`<button type="button" class="nui-nav-item settings-group-button ${_.id===E?"active":""}" id="group-manage-tab-${_.id}" role="tab" aria-selected="${_.id===E?"true":"false"}" aria-controls="group-manage-panel-${_.id}" data-nui="nav-item" data-group-manage-tab="${_.id}" data-group-manage-title="${b(_.label)}" data-group-manage-description="${b(_.description)}">${b(_.label)}</button>`).join("")}
            </div>
            <div class="group-ui-manage-detail">
                ${u?`<section class="nui-section settings-group-panel" id="group-manage-panel-profile" role="tabpanel" aria-labelledby="group-manage-tab-profile" data-group-manage-panel="profile" ${E==="profile"?"":"hidden"}>${O(e("group.tab_profile_label"))}${Ke(t)}</section>`:""}
                ${m?`<section class="nui-section settings-group-panel" id="group-manage-panel-members" role="tabpanel" aria-labelledby="group-manage-tab-members" data-group-manage-panel="members" ${E==="members"?"":"hidden"}>${O(e("group.members_manage_section"))}
                    <div class="nui-toolbar group-members-toolbar">
                        <input type="search" class="group-members-search-input nui-input" id="group-member-search" placeholder="${e("group.members_search_placeholder")}" aria-label="${e("group.members_search_label")}" aria-controls="group-members-list">
                        <span class="nui-help-text" id="group-member-count-label" role="status" aria-live="polite">${e("group.members_total",{count:f.length})}</span>
                    </div>
                    <div class="nui-list group-members-list" id="group-members-list">${f.map(_=>Me(_,t)).join("")||`<p class="nui-empty-text">${e("group.members_none")}</p>`}</div>
                    <p class="nui-empty-text group-members-empty" id="group-members-empty" hidden>${e("group.members_no_match")}</p>
                    <div id="group-members-sentinel"></div>
                </section>`:""}
                ${s?`<section class="nui-section settings-group-panel" id="group-manage-panel-invites" role="tabpanel" aria-labelledby="group-manage-tab-invites" data-group-manage-panel="invites" ${E==="invites"?"":"hidden"}>
                    ${O(e("group.invite_section"))}
                        <form id="group-invite-form" class="user-invite-form">
                            <label for="group-invite-search">${e("group.invite_id_label")}</label>
                            <input id="group-invite-search" type="search" class="nui-input" autocomplete="off" placeholder="${e("group.invite_id_placeholder")}" data-invite-input>
                            <div class="user-invite-suggestions" data-invite-suggestions role="listbox" aria-label="${e("group.invite_suggestions_label")}"></div>
                            <div class="user-invite-selected" data-invite-selected aria-live="polite"></div>
                            <div class="user-invite-actions"><p class="nui-help-text">${e("group.invite_hint")}</p><button type="submit" class="nui-button settings-primary-button" data-nui="button" data-invite-submit disabled>${e("group.invite_send_button")}</button></div>
                        </form>
                    ${O(e("group.join_requests_section"))}
                    ${$.length?`
                        <div class="nui-list group-requests-list">${$.map(_=>Re(_)).join("")}</div>
                        ${$.length>=z?`<div class="group-requests-footer"><button type="button" class="nui-button-secondary group-ui-secondary-button" data-nui="button-secondary" data-join-requests-more>${e("stage.more_button")}</button></div>`:""}
                    `:`<p class="nui-empty-text">${e("group.join_requests_none")}</p>`}
                </section>`:""}
                ${p?`<section class="nui-section settings-group-panel" id="group-manage-panel-roles" role="tabpanel" aria-labelledby="group-manage-tab-roles" data-group-manage-panel="roles" ${E==="roles"?"":"hidden"}>${O(e("group.roles_section"))}${Qe(t)}</section>`:""}
                ${w?`<section class="nui-section settings-group-panel group-manage-panel-plain" id="group-manage-panel-danger" role="tabpanel" aria-labelledby="group-manage-tab-danger" data-group-manage-panel="danger" ${E==="danger"?"":"hidden"}>
                    <div class="group-danger-stack">
                        <div class="nui-card nui-danger-card group-danger-card" data-nui="card">
                            <h4 class="nui-section-title group-danger-card-title">${e("group.danger_transfer_title")}</h4>
                            <p class="nui-help-text group-danger-card-desc">${e("group.danger_transfer_desc")}</p>
                            <form id="group-transfer-owner-form" class="nui-form group-danger-form">
                                <label>${e("group.danger_new_owner_label")}<input name="user_id" class="nui-input" inputmode="numeric" required placeholder="${e("group.danger_new_owner_placeholder")}"></label>
                                <button type="submit" class="nui-button-danger settings-danger-button" data-nui="button-danger">${e("group.danger_transfer_button")}</button>
                            </form>
                        </div>
                        <div class="nui-card nui-danger-card group-danger-card" data-nui="card">
                            <h4 class="nui-section-title group-danger-card-title">${e("group.danger_delete_title")}</h4>
                            <p class="nui-help-text group-danger-card-desc">${e("group.danger_delete_desc")}</p>
                            <div>
                                <button type="button" id="delete-group-button" class="nui-button-danger settings-danger-button" data-nui="button-danger">${e("group.danger_delete_title")}</button>
                            </div>
                        </div>
                    </div>
                </section>`:""}
            </div>
        </div>
    </main>`,tt(t,n)}function F(n,t=null){let i=t||document.querySelector("[data-group-manage-tab].active")?.dataset.groupManageTab||"profile";return Z(n.id,"manage",null,i)}function et(n,t){let i=document.getElementById("group-profile-form");if(!i)return;let o=document.getElementById("group-profile-name"),u=document.getElementById("group-profile-description"),s=document.getElementById("group-profile-icon-input"),r=document.getElementById("group-profile-header-input"),p=document.getElementById("group-profile-icon-picker"),m=document.getElementById("group-profile-header-picker"),w=document.getElementById("group-profile-save-status"),d=null,v=(c,y=!1)=>{w&&(clearTimeout(d),w.textContent=c,y&&(d=setTimeout(()=>{w.textContent=e("group.autosave_note")},2500)))},f={iconData:null,headerImage:null},$=()=>t.isCurrent()&&i.isConnected,C=!1,h=!1,E=String(n?.name||""),_=String(n?.description||""),B=String(n?.visibility||"open"),l=(c={})=>{Object.assign(n,c),E=String(n?.name||""),_=String(n?.description||""),B=String(n?.visibility||"open"),document.getElementById("page-title")?.replaceChildren(document.createTextNode(E||e("nav.groups")));let y=document.querySelector(".group-ui-page-heading h3");y&&(y.textContent=e("group.manage_heading",{name:E,tab:document.querySelector("[data-group-manage-tab].active")?.dataset.groupManageTitle||e("group.manage_fallback")})),le()},a=async()=>{if(!$())return;if(C){h=!0;return}let c=new FormData(i),y={};c.get("name")!==E&&(y.name=c.get("name")),c.get("description")!==_&&(y.description=c.get("description")),c.get("visibility")!==B&&(y.visibility=c.get("visibility"));let q={...f};if(!(!Object.keys(y).length&&!q.iconData&&!q.headerImage||!i.reportValidity())){C=!0,v(e("group.saving_ellipsis"));try{let A=await Ae(n.id,y,q);if(!$())return;for(let L of Object.keys(q))f[L]===q[L]&&(f[L]=null);l(A.group||{}),v(e("group.saved_status"),!0)}catch(A){if(!$())return;v(e("group.save_failed_status")),S(A.message||e("group.update_failed"))}finally{C=!1,h&&(h=!1,a())}}},g=(c,y,q,A,L,[x,T],j)=>{let M=0,N=P=>{f[c]={source:P},L(q,P),a()};q.addEventListener("click",()=>y.click()),y.addEventListener("change",async()=>{let P=y.files?.[0];if(!P)return;let ce=++M;try{let K=await re(P,x,T);$()&&ce===M&&N(K)}catch(K){$()&&ce===M&&S(K.message||j)}}),A.addEventListener("click",()=>{M++,y.value="",N(null)})};g("iconData",s,p,document.getElementById("reset-group-profile-icon"),oe,[300,300],e("group.icon_select_failed")),g("headerImage",r,m,document.getElementById("reset-group-profile-header"),se,[1500,600],e("group.header_select_failed")),o?.addEventListener("blur",()=>{a()}),u?.addEventListener("blur",()=>{a()}),i.querySelectorAll('input[name="visibility"]').forEach(c=>{c.addEventListener("change",()=>{i.querySelectorAll(".group-visibility-card").forEach(y=>{y.classList.toggle("is-selected",y.dataset.visibilityCard===c.value)}),a()})}),i.addEventListener("submit",c=>{c.preventDefault(),a()})}function le(){let n=document.querySelector(".group-ui-manage-page"),t=n?.querySelector(":scope > .group-ui-page-heading");!n||!t||n.style.setProperty("--manage-heading-h",`${t.offsetHeight}px`)}function tt(n,t){let i=document.querySelector(".group-ui-page-heading h3"),o=document.querySelector(".group-ui-page-heading .settings-group-description"),u=document.querySelector(".settings-group-list"),s=document.querySelector(".group-ui-manage-detail");if(le(),u){let l=X({container:u,tabSelector:"[data-group-manage-tab]",contentContainer:s,getTabKey:a=>a.dataset.groupManageTab,onTabChange:(a,g)=>{document.querySelectorAll("[data-group-manage-panel]").forEach(c=>{c.hidden=c.dataset.groupManagePanel!==a}),i&&(i.textContent=e("group.manage_heading",{name:n.name||"",tab:g.dataset.groupManageTitle||e("group.manage_fallback")})),o&&(o.textContent=g.dataset.groupManageDescription||""),le()}});t.signal.addEventListener("abort",l.destroy,{once:!0})}et(n,t);let r=document.getElementById("group-member-search"),p=document.getElementById("group-member-count-label"),m=document.getElementById("group-members-empty"),w=()=>{let l=document.querySelectorAll(".group-member-item"),a=(r?.value||"").trim().toLowerCase(),g=0;l.forEach(c=>{let y=(c.dataset.memberSearchText||"").toLowerCase(),q=!a||y.includes(a);c.style.display=q?"flex":"none",q&&(g+=1)}),p&&(p.textContent=a?e("group.members_fraction",{visible:g,total:l.length}):e("group.members_total",{count:l.length})),m&&(m.hidden=!(a&&g===0&&l.length>0))};r&&r.addEventListener("input",w);let d=document.getElementById("group-invite-form");if(d){let l=d.querySelector("[data-invite-submit]"),a=!1,g=()=>t.isCurrent()&&d.isConnected,c=q=>{l.disabled=a||q===0},y=ve({input:d.querySelector("[data-invite-input]"),suggestions:d.querySelector("[data-invite-suggestions]"),selected:d.querySelector("[data-invite-selected]"),signal:t.signal,onChange:c});d.addEventListener("submit",async q=>{if(q.preventDefault(),a||!y.size||!g())return;let A=y.ids;a=!0,c(y.size),d.setAttribute("aria-busy","true");try{let L=await Promise.allSettled(A.map(async j=>globalThis.NyaitterClientInstance.groups.invite(n.id,j)));if(!g())return;let x=A.filter((j,M)=>L[M].status==="fulfilled");x.length&&y.remove(x);let T=L.filter(j=>j.status==="rejected");T.length?await S(T.map(j=>j.reason?.message||e("group.invite_send_failed")).join(`
`)):await S(e("group.invite_sent"))}finally{a=!1,g()&&(d.removeAttribute("aria-busy"),c(y.size))}})}let v=(l=document)=>{l.querySelectorAll("[data-join-request]").forEach(a=>{a.dataset.joinRequestBound!=="1"&&(a.dataset.joinRequestBound="1",a.addEventListener("click",async()=>{try{I(!0),await globalThis.NyaitterClientInstance.groups.respondJoinRequest(n.id,a.dataset.joinRequest,a.dataset.decision),await F(n)}catch(g){S(g.message||e("group.join_request_process_failed"))}finally{I(!1)}}))})};v(document);let f=document.querySelector("[data-join-requests-more]"),$=document.querySelector(".group-requests-list");if(f&&$){let l=$.querySelectorAll(".group-request-card").length,a=!1;f.addEventListener("click",async()=>{if(!a){a=!0,f.disabled=!0;try{let g=await globalThis.NyaitterClientInstance.groups.getJoinRequests(n.id,{status:"pending",limit:z,offset:l}),c=Array.isArray(g?.join_requests)?g.join_requests:[];l+=c.length,c.length&&($.insertAdjacentHTML("beforeend",c.map(y=>Re(y)).join("")),v($)),c.length<z&&f.closest(".group-requests-footer")?.remove()}catch(g){S(g.message||e("group.load_failed"))}finally{a=!1,f.disabled=!1}}})}let C=document.getElementById("group-members-list");C?.addEventListener("change",async l=>{let a=l.target.closest("[data-member-role]");if(a)try{I(!0),await globalThis.NyaitterClientInstance.groups.updateMember(n.id,a.dataset.memberRole,a.value),await F(n,"members")}catch(g){S(g.message||e("group.role_update_failed"))}finally{I(!1)}}),C?.addEventListener("click",async l=>{let a=l.target.closest("[data-ban-member]");if(a&&await R(e("group.ban_confirm")))try{I(!0),await globalThis.NyaitterClientInstance.groups.banMember(n.id,a.dataset.banMember),await F(n,"members")}catch(g){S(g.message||e("group.ban_failed"))}finally{I(!1)}});let h=document.getElementById("group-members-sentinel");if(C&&h){let l=C.querySelectorAll(".group-member-item").length,a=!1,g=l<J,c,y=()=>{h.getClientRects().length&&h.getBoundingClientRect().top<window.innerHeight+400&&A()},q=()=>{c?.disconnect(),window.removeEventListener("scroll",y,{capture:!0})},A=async()=>{if(!(a||g||!t.isCurrent())){a=!0;try{let L=await globalThis.NyaitterClientInstance.groups.getMembers(n.id,{status:"active",limit:J,offset:l});if(!t.isCurrent())return;let x=Array.isArray(L.members)?L.members:[];l+=x.length,x.length&&(C.insertAdjacentHTML("beforeend",x.map(T=>Me(T,n)).join("")),w()),g=x.length<J,g&&(q(),h.remove())}catch{}finally{a=!1}}};g||(c=new IntersectionObserver(L=>{L.some(x=>x.isIntersecting)&&A()},{rootMargin:"320px 0px"}),c.observe(h),window.addEventListener("scroll",y,{passive:!0,capture:!0}),t.signal.addEventListener("abort",q,{once:!0}),y())}document.querySelectorAll("[data-toggle-role]").forEach(l=>{l.addEventListener("click",()=>{let a=l.dataset.toggleRole,g=document.getElementById(`role-editor-${a}`);if(!g)return;let c=g.classList.contains("hidden");g.classList.toggle("hidden",!c),l.textContent=c?e("common.close"):e("post.edit"),l.setAttribute("aria-expanded",String(c))})}),document.querySelectorAll("[data-cancel-role]").forEach(l=>{l.addEventListener("click",()=>{let a=l.dataset.cancelRole,g=document.getElementById(`role-editor-${a}`),c=document.querySelector(`[data-toggle-role="${CSS.escape(a)}"]`);g&&g.classList.add("hidden"),c&&(c.textContent=e("post.edit"),c.setAttribute("aria-expanded","false"))})});let E=document.getElementById("group-role-create-wrapper"),_=document.getElementById("toggle-create-role-btn"),B=()=>{E?.classList.add("hidden"),_?.classList.remove("hidden")};_?.addEventListener("click",()=>{E?.classList.remove("hidden"),_?.classList.add("hidden"),document.getElementById("create-role-name")?.focus()}),document.getElementById("cancel-create-role-btn")?.addEventListener("click",B),document.getElementById("cancel-create-role-btn-action")?.addEventListener("click",B),document.querySelectorAll("[data-edit-group-role]").forEach(l=>{let a=l.dataset.editGroupRole,g=document.getElementById(`save-status-${a}`),c=l.querySelector(".group-role-save-btn"),y=null;l.addEventListener("submit",async q=>{if(q.preventDefault(),!l.reportValidity())return;let A=new FormData(l),L=String(A.get("name")||"").trim(),x=A.getAll("permissions");c&&(c.disabled=!0,c.textContent=e("common.saving")),g&&(g.textContent="");try{await globalThis.NyaitterClientInstance.groups.updateRole(n.id,a,{name:L,permissions:x});let T=n.roles?.find(N=>String(N.id)===String(a));T&&(T.name=L,T.permissions=x);let j=document.querySelector(`[data-role-title="${CSS.escape(a)}"]`);j&&(j.textContent=L);let M=document.querySelector(`[data-role-preview="${CSS.escape(a)}"]`);M&&(M.innerHTML=Be(T||{permissions:x})),document.querySelectorAll(`select.group-ui-role-select option[value="${CSS.escape(a)}"]`).forEach(N=>{N.textContent=L}),g&&(g.textContent=e("group.role_saved_check"),clearTimeout(y),y=setTimeout(()=>{g&&(g.textContent="")},3e3))}catch(T){S(T.message||e("group.role_update_failed"))}finally{c&&(c.disabled=!1,c.textContent=e("group.role_save"))}})}),document.getElementById("group-role-form")?.addEventListener("submit",async l=>{l.preventDefault();let a=new FormData(l.currentTarget);try{I(!0),await globalThis.NyaitterClientInstance.groups.createRole(n.id,{name:a.get("name"),permissions:a.getAll("permissions")}),await F(n,"roles")}catch(g){S(g.message||e("group.role_add_failed"))}finally{I(!1)}}),document.querySelectorAll("[data-delete-role]").forEach(l=>l.addEventListener("click",async()=>{if(await R(e("group.role_delete_confirm")))try{I(!0),await globalThis.NyaitterClientInstance.groups.deleteRole(n.id,l.dataset.deleteRole),await F(n,"roles")}catch(a){S(a.message||e("group.role_delete_failed"))}finally{I(!1)}})),document.getElementById("group-transfer-owner-form")?.addEventListener("submit",async l=>{l.preventDefault();let a=Number(new FormData(l.currentTarget).get("user_id"));if(await R(e("group.transfer_confirm")))try{I(!0),await globalThis.NyaitterClientInstance.groups.transferOwner(n.id,a),window.location.hash=`#group/${n.id}`}catch(g){S(g.message||e("group.transfer_failed"))}finally{I(!1)}}),document.getElementById("delete-group-button")?.addEventListener("click",async()=>{if(await R(e("group.delete_confirm",{name:n.name||e("group.this_group")}))&&await R(e("group.delete_confirm_final")))try{I(!0),await globalThis.NyaitterClientInstance.groups.delete(n.id),window.location.hash="#groups"}catch(l){S(l.message||e("group.delete_failed"))}finally{I(!1)}})}export{Z as showGroupDetailScreen,Ue as showGroupsScreen};
//# sourceMappingURL=groupScreen.HBVRWI36.js.map
