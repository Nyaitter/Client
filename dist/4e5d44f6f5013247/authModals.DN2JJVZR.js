import{b as P}from"./chunk.EYDILFC4.js";import{b as B,c as D}from"./chunk.MRVILLVJ.js";import"./chunk.D2UXZ4EQ.js";import{e as F}from"./chunk.MVZXVQDV.js";import{a as f,b as $,c as U,e as j,k as W,m as O,p as z,r as I,y as S}from"./chunk.5BSO7Z45.js";import"./chunk.MN6TFDLQ.js";import"./chunk.LHVT4LYZ.js";import"./chunk.E5JZS3M3.js";import"./chunk.ARMK53WM.js";import{f as L}from"./chunk.F66ES7TW.js";import"./chunk.5LUUFGHF.js";import"./chunk.ZC2R6RGO.js";import"./chunk.F3R52UD2.js";import"./chunk.OKPA4XI2.js";import"./chunk.2NGMM3VP.js";import"./chunk.RGZXRVXR.js";import"./chunk.Y4ABEQLJ.js";import"./chunk.OFFPQCCC.js";import"./chunk.55VQBDUZ.js";import"./chunk.TIZQVS76.js";import"./chunk.KVCE452K.js";import"./chunk.P7ZKZO3H.js";import{o as R}from"./chunk.JQYMCFFP.js";import{B as H,ia as G}from"./chunk.FPXMQK5N.js";import{B as A,G as E,M as c,T as y,z as d}from"./chunk.SXMLAIW3.js";import"./chunk.6HMIZMMV.js";import"./chunk.Y7BFAIUN.js";import"./chunk.33FAJ2W7.js";import"./chunk.VEBRAVI5.js";import"./chunk.DFZUERM2.js";import"./chunk.AZJ6TTJ7.js";import"./chunk.YD6VWIJH.js";import"./chunk.HABZBCDR.js";import"./chunk.XKZOPHV2.js";import{e as w}from"./chunk.AXIGB5UZ.js";import"./chunk.JAM33BJG.js";import{b as t}from"./chunk.GUJJLBMJ.js";import{J as q,a as x,b as M}from"./chunk.JQK4DDU3.js";import"./chunk.UE7AA56Q.js";var C=null;async function Q(){await w().catch(()=>{});let n=document.getElementById("account-switcher-modal"),a=document.getElementById("account-switcher-modal-content");if(!n||!a)return;let r=()=>{n.classList.add("hidden"),D("account-switcher")},o=()=>{r(),O()};n.classList.remove("hidden"),B("account-switcher",r,{reuse:!0}),n.querySelector(".modal-close-btn").onclick=r,n.onclick=e=>{e.target===n&&r()},a.innerHTML=`
        <button type="button" class="account-switcher-add-btn nui-button">${t("auth.account_add")}</button>
        <ul class="account-switcher-list">
            <li class="account-switcher-empty"><div class="spinner" aria-label="${t("auth.accounts_loading_label")}"></div></li>
        </ul>
    `,a.querySelector(".account-switcher-add-btn").onclick=o;let l=z();if((l.length===0||l.some(e=>$(e)&&f(e)===void 0))&&(l=await I(),n.classList.contains("hidden")))return;let p=x(),u=p?Number(p.id):null,m=U(l.map(e=>{if(Number(e.id)!==u)return e;let i=f(e)===void 0?f(p):f(e);return{...e,is_imposter:$(e)||$(p),...i!==void 0?{imposter_parent_id:i}:{}}}));a.innerHTML=`
        <button type="button" class="account-switcher-add-btn nui-button">${t("auth.account_add")}</button>
        <ul class="account-switcher-list">
            ${m.length>0?m.map(({account:e,indented:i})=>{let _=Number(e.id)===u,s=$(e);return`
                    <li class="account-switcher-item${_?" active":""}${i?" is-imposter-child":""}" data-id="${c(String(e.id))}" data-automatic-imposter="${e.automatic_imposter?"true":"false"}" data-imposter="${s?"true":"false"}">
                        <span class="switcher-user-info">
                            <img class="switcher-user-icon" ${H(e)} alt="${c(e.name||"")}">
                            <span class="switcher-user-name" title="${c(e.name||t("composer.account_unknown"))}">${R(c(e.name||t("composer.account_unknown")))}</span>
                            <span class="switcher-user-handle" title="${c(E(e))}">${c(E(e))}</span>
                            ${s?`<span class="settings-session-current switcher-imposter-badge">${t("post.imposter_badge")}</span>`:""}
                        </span>
                        ${e.automatic_imposter||s?"":`<button type="button" class="switcher-delete-btn" title="${t("auth.account_remove_title")}">\xD7</button>`}
                    </li>`}).join(""):`<li class="account-switcher-empty">${t("auth.accounts_none")}</li>`}
        </ul>
    `,a.querySelector(".account-switcher-add-btn").onclick=o,a.querySelectorAll(".account-switcher-item").forEach(e=>{let i=Number(e.dataset.id),_=e.dataset.automaticImposter==="true",s=e.dataset.imposter==="true";e.onclick=async h=>{if(!s&&h.target.closest(".switcher-delete-btn")){if(!await A(t("auth.account_remove_confirm")))return;let{data:g,error:T}=await globalThis.NyaitterClientInstance.auth.unlinkAccount(i).then(b=>({data:b,error:null}),b=>({data:null,error:b}));if(T){await d(t("auth.account_remove_failed",{message:T.message}));return}if(P(i),g?.active_removed){M(null),L();let b=await I();if(b.length>0){let J=b[0],{error:N}=await globalThis.NyaitterClientInstance.auth.switchAccount({userId:Number(J.id)}).then(()=>({error:null}),K=>({error:K}));N&&await d(t("auth.account_switch_failed",{message:N.message}))}await S()}await Q();return}if(i===u){r();return}if(C)return;C=!0,r();let k=F(),v=null;try{W(),v=await(_?globalThis.NyaitterClientInstance.auth.switchImposter(i):globalThis.NyaitterClientInstance.auth.switchAccount({userId:i})).then(()=>null,g=>g),v||(L(),await S({route:!1,refreshAccounts:!1})?(q(null),G(),await j()):v=new Error(t("auth.account_switch_verify_failed")))}catch(g){v=g instanceof Error?g:new Error(t("auth.account_switch_network_error"))}finally{C=null,k()}v&&await d(t("auth.account_switch_failed",{message:v.message}))}})}async function dt(n){await w().catch(()=>{});let a=document.getElementById("login-approval-modal"),r=document.getElementById("login-approval-modal-body");if(!a||!r)return;let o=n;if(typeof n=="string"){let u=n.trim();if(!u)return;let{data:m,error:e}=await globalThis.NyaitterClientInstance.auth.getLoginApproval(u).then(i=>({data:i,error:null}),i=>({data:null,error:i}));if(e||!m?.approval){await d(e?.message||t("auth.approval_fetch_failed"));return}o=m.approval}if(!o?.id){await d(t("auth.approval_invalid"));return}let l=()=>{a.classList.add("hidden"),window.location.hash.startsWith("#login-approval/")&&window.history.replaceState(window.history.state,"","#notifications")};a.querySelector(".modal-close-btn").onclick=l,a.onclick=u=>{u.target===a&&l()},r.innerHTML=`
        <h3 id="login-approval-modal-title" class="nui-modal-title">${t("auth.approval_title")}</h3>
        <p class="settings-help-text nui-help-text">${t("auth.approval_desc")}</p>
        <div class="login-approval-details">
            <p><strong>${t("auth.ip_address_label")}</strong> ${c(o.ip_masked||o.ip||t("dm.unknown_name"))}</p>
            <p><strong>${t("auth.device_info_label")}</strong> ${c(o.user_agent||t("dm.unknown_name"))}</p>
            <p><strong>${t("auth.request_date_label")}</strong> ${new Date(o.created_at).toLocaleString()}</p>
        </div>
        <div class="login-approval-actions">
            <button type="button" class="login-secondary-button login-approval-deny-btn nui-button-secondary">${t("auth.deny_button")}</button>
            <button type="button" class="settings-primary-button login-approval-approve-btn nui-button">${t("auth.approve_login_button")}</button>
        </div>
    `;let p=async u=>{y(!0);try{await globalThis.NyaitterClientInstance.auth.decideLoginApproval(o.id,u),l()}catch(m){console.error("\u30ED\u30B0\u30A4\u30F3\u8A31\u53EF\u306E\u9001\u4FE1\u306B\u5931\u6557:",m),await d(t("auth.process_failed"))}finally{y(!1)}};r.querySelector(".login-approval-deny-btn")?.addEventListener("click",()=>p("deny")),r.querySelector(".login-approval-approve-btn")?.addEventListener("click",()=>p("approve")),a.classList.remove("hidden")}async function pt(n){let r=(await globalThis.NyaitterClientInstance.auth.lookupDeviceLoginRequest(n).catch(o=>{throw new Error(o?.message||t("settings.device_login.not_found"))})).request;if(!r?.id)throw new Error(t("settings.device_login.not_found"));return r}async function ht(n){await w().catch(()=>{});let a=document.getElementById("login-approval-modal"),r=document.getElementById("login-approval-modal-body");if(!a||!r||!n)return;let o=()=>{a.classList.add("hidden")};a.querySelector(".modal-close-btn").onclick=o,a.onclick=p=>{p.target===a&&o()},r.innerHTML=`
        <h3 id="login-approval-modal-title" class="nui-modal-title">${t("auth.approval_title")}</h3>
        <p class="settings-help-text nui-help-text">${t("auth.approval_desc")}</p>
        <div class="login-approval-details">
            <p><strong>${t("auth.ip_address_label")}</strong> ${c(n.ip_masked||t("dm.unknown_name"))}</p>
            <p><strong>${t("auth.device_info_label")}</strong> ${c(n.user_agent||t("dm.unknown_name"))}</p>
            <p><strong>${t("auth.request_date_label")}</strong> ${new Date(n.created_at).toLocaleString()}</p>
        </div>
        <div class="login-approval-actions">
            <button type="button" class="login-secondary-button login-approval-deny-btn nui-button-secondary">${t("auth.deny_button")}</button>
            <button type="button" class="settings-primary-button login-approval-approve-btn nui-button">${t("auth.approve_login_button")}</button>
        </div>
    `;let l=async p=>{y(!0);try{await globalThis.NyaitterClientInstance.auth.decideDeviceLoginRequest(n.id,p),o()}catch(u){await d(u?.message||t("auth.process_failed"))}finally{y(!1)}};r.querySelector(".login-approval-deny-btn")?.addEventListener("click",()=>l("deny")),r.querySelector(".login-approval-approve-btn")?.addEventListener("click",()=>l("approve")),a.classList.remove("hidden")}function V(n){switch(n){case"waiting":return t("auth.status_waiting");case"approved":return t("auth.status_approved");case"blocked":return t("auth.status_blocked");case"consumed":return t("auth.status_consumed");default:return t("dm.unknown_name")}}async function mt(n){await w().catch(()=>{});let a=document.getElementById("account-recovery-modal"),r=document.getElementById("account-recovery-modal-body");if(!a||!r)return;let o=n;if(typeof n=="string"){let s=n.trim();if(!s)return;let{data:h,error:k}=await globalThis.NyaitterClientInstance.auth.getAccountRecovery(s).then(v=>({data:v,error:null}),v=>({data:null,error:v}));if(k||!h?.recovery){await d(k?.message||t("auth.recovery_fetch_failed"));return}o=h.recovery}if(!o?.id){await d(t("auth.recovery_invalid"));return}let l=()=>{a.classList.add("hidden"),window.location.hash.startsWith("#account-recovery/")&&window.history.replaceState(window.history.state,"","#notifications")};a.querySelector(".modal-close-btn").onclick=l,a.onclick=s=>{s.target===a&&l()};let p=o.auth_provider_display_name||o.auth_provider||t("auth.unknown_provider"),u=String(o.status||""),m=u==="waiting",e=o.is_your_current_ip===!0,i=s=>{let h=new Date(s);return Number.isNaN(h.getTime())?t("dm.unknown_name"):h.toLocaleString()};r.innerHTML=`
        <h3 id="account-recovery-modal-title" class="nui-modal-title">${t("auth.recovery_title")}</h3>
        <p class="settings-help-text nui-help-text">${t("auth.recovery_desc")}</p>
        <dl class="account-recovery-facts">
            <div><dt>${t("auth.recovery_source_label")}</dt><dd>${c(o.ip_masked||t("dm.unknown_name"))}</dd></div>
            <div><dt>${t("auth.recovery_device_label")}</dt><dd>${c(o.user_agent||t("dm.unknown_name"))}</dd></div>
            <div><dt>${t("auth.recovery_method_label")}</dt><dd>${c(p)}</dd></div>
            <div><dt>${t("auth.recovery_date_label")}</dt><dd>${c(i(o.started_at))}</dd></div>
            ${m?`<div><dt>${t("auth.recovery_wait_end_label")}</dt><dd>${c(i(o.wait_until))}</dd></div>`:""}
        </dl>
        ${e?`<p class="account-recovery-warning" role="alert">${t("auth.recovery_current_ip_warning")}</p>`:""}
        ${m?`
            <p class="settings-help-text nui-help-text">${t("auth.recovery_choose_hint")}</p>
            <div class="login-approval-actions">
                <button type="button" class="login-secondary-button account-recovery-block-btn nui-button-secondary">${t("profile.block")}</button>
                <button type="button" class="settings-primary-button account-recovery-approve-btn nui-button">${t("group.approve")}</button>
            </div>
            <details class="account-recovery-more">
                <summary>${t("auth.recovery_block_summary")}</summary>
                <p>${t("auth.recovery_block_explain")}</p>
            </details>
        `:`<p class="settings-help-text nui-help-text">${t("auth.recovery_already_processed",{status:c(V(u))})}</p>`}
    `;let _=async s=>{if(!(s==="block"&&!await A(e?t("auth.recovery_block_confirm_current"):t("auth.recovery_block_confirm")))){y(!0);try{let h=await globalThis.NyaitterClientInstance.auth.decideAccountRecovery(o.id,s);l(),s==="approve"?await d(t("auth.recovery_approved")):h?.current_ip_blocked?await d(t("auth.recovery_blocked_current")):await d(t("auth.recovery_blocked"))}catch(h){console.error("\u5FA9\u65E7\u4F9D\u983C\u306E\u51E6\u7406\u306B\u5931\u6557:",h),await d(t("auth.process_failed"))}finally{y(!1)}}};r.querySelector(".account-recovery-block-btn")?.addEventListener("click",()=>_("block")),r.querySelector(".account-recovery-approve-btn")?.addEventListener("click",()=>_("approve")),a.classList.remove("hidden")}export{pt as lookupDeviceLoginRequest,mt as openAccountRecoveryModal,Q as openAccountSwitcherModal,ht as openDeviceLoginApprovalModal,dt as openLoginApprovalModal};
//# sourceMappingURL=authModals.DN2JJVZR.js.map
