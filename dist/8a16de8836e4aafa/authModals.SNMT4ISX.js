import{b as H}from"./chunk.BNW3F55O.js";import{b as N,c as M}from"./chunk.MRVILLVJ.js";import"./chunk.6Z6QIY7Y.js";import{e as D}from"./chunk.VUSJZCDJ.js";import{b as U,h as R,j as F,m as j,o as k,v as L}from"./chunk.OFGUA6NH.js";import"./chunk.UWXVLPIZ.js";import"./chunk.PTHWGCA3.js";import{e as $}from"./chunk.3D6UQ5Q4.js";import"./chunk.6HKSLBRM.js";import"./chunk.DZZJPZ2A.js";import"./chunk.NTSQDWEL.js";import"./chunk.LUJVFMQ3.js";import"./chunk.KX36B6HN.js";import"./chunk.YMIJXFGF.js";import"./chunk.VVIN4JMR.js";import"./chunk.4SMOIKGR.js";import"./chunk.OKPA4XI2.js";import"./chunk.55VQBDUZ.js";import"./chunk.27PEBXRP.js";import"./chunk.INE6HVIZ.js";import{o as B}from"./chunk.3B7M7CET.js";import{B as q,ia as P}from"./chunk.4BAZGWPZ.js";import{F as W,L as l,S as y,x as d,z as I}from"./chunk.RFBADM65.js";import"./chunk.Y7ZZNHYX.js";import"./chunk.HVVGSIT2.js";import"./chunk.SCJEZHGL.js";import"./chunk.DFZUERM2.js";import"./chunk.YD6VWIJH.js";import"./chunk.HABZBCDR.js";import"./chunk.CU65YFP4.js";import{f as w}from"./chunk.5F6Y4CL5.js";import{J as x,a as C,b as T}from"./chunk.WCGC2MRJ.js";import"./chunk.33FAJ2W7.js";import{b as t}from"./chunk.GUJJLBMJ.js";var S=null;async function G(){await w().catch(()=>{});let a=document.getElementById("account-switcher-modal"),e=document.getElementById("account-switcher-modal-content");if(!a||!e)return;let r=()=>{a.classList.add("hidden"),M("account-switcher")},o=()=>{r(),F()};a.classList.remove("hidden"),N("account-switcher",r),a.querySelector(".modal-close-btn").onclick=r,a.onclick=n=>{n.target===a&&r()},e.innerHTML=`
        <button type="button" class="account-switcher-add-btn nui-button">${t("auth.account_add")}</button>
        <ul class="account-switcher-list">
            <li class="account-switcher-empty"><div class="spinner" aria-label="${t("auth.accounts_loading_label")}"></div></li>
        </ul>
    `,e.querySelector(".account-switcher-add-btn").onclick=o;let i=j();if(i.length===0&&(i=await k(),a.classList.contains("hidden")))return;let c=C(),u=c?Number(c.id):null,v=!!(c?.is_imposter||c?.auth_provider==="imposter"||c?.account_provider==="imposter"||c?.settings?.imposter?.parent_id);e.innerHTML=`
        <button type="button" class="account-switcher-add-btn nui-button">${t("auth.account_add")}</button>
        <ul class="account-switcher-list">
            ${i.length>0?i.map(n=>{let s=Number(n.id)===u,_=!!(n.is_imposter||n.auth_provider==="imposter"||n.account_provider==="imposter"||n.settings?.imposter?.parent_id||s&&v);return`
                    <li class="account-switcher-item${s?" active":""}" data-id="${l(String(n.id))}" data-automatic-imposter="${n.automatic_imposter?"true":"false"}" data-imposter="${_?"true":"false"}">
                        <span class="switcher-user-info">
                            <img class="switcher-user-icon" ${q(n)} alt="${l(n.name||"")}">
                            <span>${B(l(n.name||t("composer.account_unknown")))}</span>
                            <span style="color:var(--secondary-text-color); font-size:0.95em;">${l(W(n))}</span>
                            ${_?`<span class="settings-session-current">${t("post.imposter_badge")}</span>`:""}
                        </span>
                        ${n.automatic_imposter||_?"":`<button type="button" class="switcher-delete-btn" title="${t("auth.account_remove_title")}">\xD7</button>`}
                    </li>`}).join(""):`<li class="account-switcher-empty">${t("auth.accounts_none")}</li>`}
        </ul>
    `,e.querySelector(".account-switcher-add-btn").onclick=o,e.querySelectorAll(".account-switcher-item").forEach(n=>{let s=Number(n.dataset.id),_=n.dataset.automaticImposter==="true",p=n.dataset.imposter==="true";n.onclick=async h=>{if(!p&&h.target.closest(".switcher-delete-btn")){if(!await I(t("auth.account_remove_confirm")))return;let{data:g,error:A}=await globalThis.NyaitterClientInstance.auth.unlinkAccount(s).then(b=>({data:b,error:null}),b=>({data:null,error:b}));if(A){await d(t("auth.account_remove_failed",{message:A.message}));return}if(H(s),g?.active_removed){T(null),$();let b=await k();if(b.length>0){let z=b[0],{error:E}=await globalThis.NyaitterClientInstance.auth.switchAccount({userId:Number(z.id)}).then(()=>({error:null}),O=>({error:O}));E&&await d(t("auth.account_switch_failed",{message:E.message}))}await L()}await G();return}if(s===u){r();return}if(S)return;S=!0,r();let f=D(),m=null;try{R(),m=await(_?globalThis.NyaitterClientInstance.auth.switchImposter(s):globalThis.NyaitterClientInstance.auth.switchAccount({userId:s})).then(()=>null,g=>g),m||($(),await L({route:!1,refreshAccounts:!1})?(x(null),P(),await U()):m=new Error(t("auth.account_switch_verify_failed")))}catch(g){m=g instanceof Error?g:new Error(t("auth.account_switch_network_error"))}finally{S=null,f()}m&&await d(t("auth.account_switch_failed",{message:m.message}))}})}async function ct(a){await w().catch(()=>{});let e=document.getElementById("login-approval-modal"),r=document.getElementById("login-approval-modal-body");if(!e||!r)return;let o=a;if(typeof a=="string"){let u=a.trim();if(!u)return;let{data:v,error:n}=await globalThis.NyaitterClientInstance.auth.getLoginApproval(u).then(s=>({data:s,error:null}),s=>({data:null,error:s}));if(n||!v?.approval){await d(n?.message||t("auth.approval_fetch_failed"));return}o=v.approval}if(!o?.id){await d(t("auth.approval_invalid"));return}let i=()=>{e.classList.add("hidden"),window.location.hash.startsWith("#login-approval/")&&window.history.replaceState(window.history.state,"","#notifications")};e.querySelector(".modal-close-btn").onclick=i,e.onclick=u=>{u.target===e&&i()},r.innerHTML=`
        <h3 id="login-approval-modal-title" class="nui-modal-title">${t("auth.approval_title")}</h3>
        <p class="settings-help-text nui-help-text">${t("auth.approval_desc")}</p>
        <div class="login-approval-details">
            <p><strong>${t("auth.ip_address_label")}</strong> ${l(o.ip_masked||o.ip||t("dm.unknown_name"))}</p>
            <p><strong>${t("auth.device_info_label")}</strong> ${l(o.user_agent||t("dm.unknown_name"))}</p>
            <p><strong>${t("auth.request_date_label")}</strong> ${new Date(o.created_at).toLocaleString()}</p>
        </div>
        <div class="login-approval-actions">
            <button type="button" class="login-secondary-button login-approval-deny-btn nui-button-secondary">${t("auth.deny_button")}</button>
            <button type="button" class="settings-primary-button login-approval-approve-btn nui-button">${t("auth.approve_login_button")}</button>
        </div>
    `;let c=async u=>{y(!0);try{await globalThis.NyaitterClientInstance.auth.decideLoginApproval(o.id,u),i()}catch(v){console.error("\u30ED\u30B0\u30A4\u30F3\u8A31\u53EF\u306E\u9001\u4FE1\u306B\u5931\u6557:",v),await d(t("auth.process_failed"))}finally{y(!1)}};r.querySelector(".login-approval-deny-btn")?.addEventListener("click",()=>c("deny")),r.querySelector(".login-approval-approve-btn")?.addEventListener("click",()=>c("approve")),e.classList.remove("hidden")}async function st(a){let r=(await globalThis.NyaitterClientInstance.auth.lookupDeviceLoginRequest(a).catch(o=>{throw new Error(o?.message||t("settings.device_login.not_found"))})).request;if(!r?.id)throw new Error(t("settings.device_login.not_found"));return r}async function lt(a){await w().catch(()=>{});let e=document.getElementById("login-approval-modal"),r=document.getElementById("login-approval-modal-body");if(!e||!r||!a)return;let o=()=>{e.classList.add("hidden")};e.querySelector(".modal-close-btn").onclick=o,e.onclick=c=>{c.target===e&&o()},r.innerHTML=`
        <h3 id="login-approval-modal-title" class="nui-modal-title">${t("auth.approval_title")}</h3>
        <p class="settings-help-text nui-help-text">${t("auth.approval_desc")}</p>
        <div class="login-approval-details">
            <p><strong>${t("auth.ip_address_label")}</strong> ${l(a.ip_masked||t("dm.unknown_name"))}</p>
            <p><strong>${t("auth.device_info_label")}</strong> ${l(a.user_agent||t("dm.unknown_name"))}</p>
            <p><strong>${t("auth.request_date_label")}</strong> ${new Date(a.created_at).toLocaleString()}</p>
        </div>
        <div class="login-approval-actions">
            <button type="button" class="login-secondary-button login-approval-deny-btn nui-button-secondary">${t("auth.deny_button")}</button>
            <button type="button" class="settings-primary-button login-approval-approve-btn nui-button">${t("auth.approve_login_button")}</button>
        </div>
    `;let i=async c=>{y(!0);try{await globalThis.NyaitterClientInstance.auth.decideDeviceLoginRequest(a.id,c),o()}catch(u){await d(u?.message||t("auth.process_failed"))}finally{y(!1)}};r.querySelector(".login-approval-deny-btn")?.addEventListener("click",()=>i("deny")),r.querySelector(".login-approval-approve-btn")?.addEventListener("click",()=>i("approve")),e.classList.remove("hidden")}function J(a){switch(a){case"waiting":return t("auth.status_waiting");case"approved":return t("auth.status_approved");case"blocked":return t("auth.status_blocked");case"consumed":return t("auth.status_consumed");default:return t("dm.unknown_name")}}async function ut(a){await w().catch(()=>{});let e=document.getElementById("account-recovery-modal"),r=document.getElementById("account-recovery-modal-body");if(!e||!r)return;let o=a;if(typeof a=="string"){let p=a.trim();if(!p)return;let{data:h,error:f}=await globalThis.NyaitterClientInstance.auth.getAccountRecovery(p).then(m=>({data:m,error:null}),m=>({data:null,error:m}));if(f||!h?.recovery){await d(f?.message||t("auth.recovery_fetch_failed"));return}o=h.recovery}if(!o?.id){await d(t("auth.recovery_invalid"));return}let i=()=>{e.classList.add("hidden"),window.location.hash.startsWith("#account-recovery/")&&window.history.replaceState(window.history.state,"","#notifications")};e.querySelector(".modal-close-btn").onclick=i,e.onclick=p=>{p.target===e&&i()};let c=o.auth_provider_display_name||o.auth_provider||t("auth.unknown_provider"),u=String(o.status||""),v=u==="waiting",n=o.is_your_current_ip===!0,s=p=>{let h=new Date(p);return Number.isNaN(h.getTime())?t("dm.unknown_name"):h.toLocaleString()};r.innerHTML=`
        <h3 id="account-recovery-modal-title" class="nui-modal-title">${t("auth.recovery_title")}</h3>
        <p class="settings-help-text nui-help-text">${t("auth.recovery_desc")}</p>
        <dl class="account-recovery-facts">
            <div><dt>${t("auth.recovery_source_label")}</dt><dd>${l(o.ip_masked||t("dm.unknown_name"))}</dd></div>
            <div><dt>${t("auth.recovery_device_label")}</dt><dd>${l(o.user_agent||t("dm.unknown_name"))}</dd></div>
            <div><dt>${t("auth.recovery_method_label")}</dt><dd>${l(c)}</dd></div>
            <div><dt>${t("auth.recovery_date_label")}</dt><dd>${l(s(o.started_at))}</dd></div>
            ${v?`<div><dt>${t("auth.recovery_wait_end_label")}</dt><dd>${l(s(o.wait_until))}</dd></div>`:""}
        </dl>
        ${n?`<p class="account-recovery-warning" role="alert">${t("auth.recovery_current_ip_warning")}</p>`:""}
        ${v?`
            <p class="settings-help-text nui-help-text">${t("auth.recovery_choose_hint")}</p>
            <div class="login-approval-actions">
                <button type="button" class="login-secondary-button account-recovery-block-btn nui-button-secondary">${t("profile.block")}</button>
                <button type="button" class="settings-primary-button account-recovery-approve-btn nui-button">${t("group.approve")}</button>
            </div>
            <details class="account-recovery-more">
                <summary>${t("auth.recovery_block_summary")}</summary>
                <p>${t("auth.recovery_block_explain")}</p>
            </details>
        `:`<p class="settings-help-text nui-help-text">${t("auth.recovery_already_processed",{status:l(J(u))})}</p>`}
    `;let _=async p=>{if(!(p==="block"&&!await I(n?t("auth.recovery_block_confirm_current"):t("auth.recovery_block_confirm")))){y(!0);try{let h=await globalThis.NyaitterClientInstance.auth.decideAccountRecovery(o.id,p);i(),p==="approve"?await d(t("auth.recovery_approved")):h?.current_ip_blocked?await d(t("auth.recovery_blocked_current")):await d(t("auth.recovery_blocked"))}catch(h){console.error("\u5FA9\u65E7\u4F9D\u983C\u306E\u51E6\u7406\u306B\u5931\u6557:",h),await d(t("auth.process_failed"))}finally{y(!1)}}};r.querySelector(".account-recovery-block-btn")?.addEventListener("click",()=>_("block")),r.querySelector(".account-recovery-approve-btn")?.addEventListener("click",()=>_("approve")),e.classList.remove("hidden")}export{st as lookupDeviceLoginRequest,ut as openAccountRecoveryModal,G as openAccountSwitcherModal,lt as openDeviceLoginApprovalModal,ct as openLoginApprovalModal};
//# sourceMappingURL=authModals.SNMT4ISX.js.map
