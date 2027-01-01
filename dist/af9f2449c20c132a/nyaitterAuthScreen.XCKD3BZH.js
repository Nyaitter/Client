import{l as O,r as nt,y as at}from"./chunk.5VSWCKMV.js";import"./chunk.MN6TFDLQ.js";import"./chunk.EGMMJADP.js";import"./chunk.7YF4X5C3.js";import"./chunk.J432K54V.js";import"./chunk.TCR7KQLE.js";import"./chunk.5LUUFGHF.js";import"./chunk.ZC2R6RGO.js";import"./chunk.KGVCHXOE.js";import"./chunk.OKPA4XI2.js";import"./chunk.327NN7DU.js";import"./chunk.Z56W6EJU.js";import"./chunk.Y4ABEQLJ.js";import{e as Z,f as F}from"./chunk.OFFPQCCC.js";import"./chunk.55VQBDUZ.js";import"./chunk.23OWWAFL.js";import"./chunk.PHH2MEGF.js";import"./chunk.P7ZKZO3H.js";import"./chunk.5A6HOS3H.js";import{B as V}from"./chunk.KGBAJHBT.js";import{G as B,M as n,O as z,T as _}from"./chunk.XQWZDYG6.js";import{c as j}from"./chunk.3VTTQGHL.js";import"./chunk.Y7BFAIUN.js";import"./chunk.33FAJ2W7.js";import"./chunk.VEBRAVI5.js";import"./chunk.DFZUERM2.js";import"./chunk.AZJ6TTJ7.js";import"./chunk.YD6VWIJH.js";import"./chunk.HABZBCDR.js";import{c as Q}from"./chunk.XKZOPHV2.js";import"./chunk.AXIGB5UZ.js";import"./chunk.JAM33BJG.js";import{b as t}from"./chunk.GUJJLBMJ.js";import{a as E}from"./chunk.JQK4DDU3.js";import"./chunk.UE7AA56Q.js";var st="login-methods:request",J="continuous_access",it="\u30BB\u30F3\u30B7\u30C6\u30A3\u30D6\u306A\u6A29\u9650\u304C\u8981\u6C42\u3055\u308C\u3066\u3044\u307E\u3059!\u3053\u306E\u30A2\u30D7\u30EA\u30B1\u30FC\u30B7\u30E7\u30F3\u306E\u767A\u884C\u5143\u304C\u4FE1\u983C\u3067\u304D\u306A\u3044\u5834\u5408\u306F\u30AD\u30E3\u30F3\u30BB\u30EB\u3057\u3066\u304F\u3060\u3055\u3044!!";function rt(c){if(typeof c!="string"||!c.startsWith("https://"))return"";let u=z(c);if(!u)return"";let o=new URL(u);return o.protocol==="https:"&&u===o.origin+"/"?o.origin:""}function ot(c){return c===it?c:it}var G=0;function K(c){let u=String(c||"").trim();if(!u)return"";try{let o=new URL(u,window.location.origin);return!["http:","https:"].includes(o.protocol)||o.username||o.password?"":o.href}catch{return""}}function ut(){let u=new URL(window.location.href).searchParams.get("request_id");if(u)return u;let o=window.location.hash||"",h=o.indexOf("?");if(h!==-1&&(u=new URLSearchParams(o.substring(h+1)).get("request_id"),u))return u;let s=o.match(/^#nyaitter-auth\/([A-Za-z0-9_-]+)/);return s?s[1]:null}async function dt(c){j.pageHeaderMain.innerHTML=`
        <div style="display: flex; align-items: center; gap: 0.8rem;">
            <h2 style="margin: 0; font-size: 1.25rem;">${t("nyauth.title")}</h2>
        </div>
    `,Z("nyaitter-auth-screen",c);let u=++G,o=F(),h=()=>G===u&&!o?.signal.aborted,s=document.getElementById("nyaitter-auth-content")||j.mainContent;if(!s)return;s.innerHTML='<div class="spinner" style="margin: 3rem auto;"></div>',_(!0);let p=ut();if(!p){_(!1),s.innerHTML=`
            <div class="nyauth-container nui-page" data-nui="page">
                <div class="nyauth-card nyauth-error-card nui-card nui-danger-card" data-nui="card">
                    <h3>${t("nyauth.invalid_request")}</h3>
                    <p class="settings-help-text nui-help-text">${t("nyauth.missing_request_id")}</p>
                    <a href="#" class="settings-primary-button nui-button" style="display:inline-block; margin-top:1rem; text-decoration:none;">${t("nyauth.back_home")}</a>
                </div>
            </div>
        `;return}try{let L=await globalThis.NyaitterClientInstance.nyaitterAuth.getRequestResponse(p,{signal:o?.signal}),d=await L.json().catch(()=>({}));if(!L.ok||!d.success||!d.request)throw new Error(d.error||t("nyauth.request_not_found"));let i=d.request,N=Array.isArray(i.scopes)?i.scopes:[],v=new Set(N.filter(e=>e.sensitive===!0||e.scope===st).map(e=>e.scope)),f=v.size>0,$=rt(i.publisher),y=z(i.redirect_uri),C=!!($&&y&&new URL(y).origin===$),M=$?`
            <p class="nyauth-publisher">${n(t("nyauth.publisher"))}: <bdi dir="ltr">${n($)}</bdi></p>
        `:"",A=f?`
            <div class="nyauth-sensitive-warning" role="note">
                <p id="nyauth-sensitive-warning">${n(ot(i.sensitive_warning))}</p>
                ${C?"":`<p>${n(t("nyauth.publisher_unavailable"))}</p>`}
            </div>
        `:"",l=E(),w=l?await nt():[];if(!h()||l?.id!==E()?.id)return;if(!l){_(!1),s.innerHTML=`
                <div class="nyauth-container nui-page" data-nui="page">
                    <div class="nyauth-card nui-card" data-nui="card">
                        <div class="nyauth-app-header">
                            ${i.icon_url?`<img src="${n(z(i.icon_url))}" class="nyauth-app-icon" alt="${n(i.name)}">`:`<div class="nyauth-app-icon-placeholder">${Q.apps||"\u{1F4F1}"}</div>`}
                            <div>
                                <h3 class="nyauth-app-title">${n(i.name)}</h3>
                                ${M}
                            </div>
                        </div>
                        ${A}
                        <div class="nyauth-login-notice" style="margin: 1.5rem 0; padding: 1rem; background: color-mix(in srgb, var(--primary-color) 10%, transparent); border-radius: 6.4px;">
                            <p style="margin: 0 0 0.75rem 0;">${t("nyauth.login_to_connect")}</p>
                            <button type="button" id="nyauth-login-btn" class="settings-primary-button nui-button" style="width: 100%;">${t("nyauth.login_button")}</button>
                        </div>
                    </div>
                </div>
            `,document.getElementById("nyauth-login-btn")?.addEventListener("click",()=>{O()});return}if(!f&&w.length===1&&i.can_pass_through){let e=await globalThis.NyaitterClientInstance.nyaitterAuth.autoPass(p).then(a=>({data:a,error:null}),a=>({data:null,error:a}));if(!h()||l.id!==E()?.id)return;let r=K(e.data?.redirect_uri);if(!e.error&&e.data?.success&&r){window.location.href=r;return}}let R=new Set(Array.isArray(i.existing_scopes)?i.existing_scopes:[]),S=!!i.already_authorized,D=N.map((e,r)=>{let a=v.has(e.scope),g=a||f&&e.scope===J,m=!g&&!!e.required,q=!g&&(m||!S||R.has(e.scope)),I=e.scope===J||e.scope==="offline_access",W=e.scope===st?t("nyauth.login_methods_request_desc"):e.description;return`
                <div class="nyauth-scope-choice${a?" is-sensitive":""}">
                    <label class="nyauth-scope-item${I?" is-continuous":""}">
                        <input type="checkbox" name="nyauth_scope" autocomplete="off" value="${n(e.scope)}"
                            ${q?"checked":""}
                            ${m?"disabled":""}
                            ${a?`aria-describedby="nyauth-sensitive-warning${W?` nyauth-scope-desc-${r}`:""}"`:""}
                            ${a&&!C?"disabled":""}>
                        <span class="nyauth-scope-info">
                            <span class="nyauth-scope-name">
                                <strong>${n(e.name||e.scope)}</strong>
                                ${m?`<span class="nyauth-badge-required nui-badge nui-badge-danger">${t("nyauth.badge_required")}</span>`:""}
                                ${I?`<span class="nyauth-badge-continuous nui-badge">${t("nyauth.badge_continuous")}</span>`:""}
                                ${a?`<span class="nyauth-badge-required nui-badge nui-badge-danger">${t("nyauth.badge_sensitive")}</span>`:""}
                            </span>
                            ${W?`<span id="nyauth-scope-desc-${r}" class="nyauth-scope-desc">${n(W)}</span>`:""}
                        </span>
                    </label>
                    ${a&&C?`
                        <label class="nyauth-scope-confirm" hidden>
                            <input type="checkbox" name="nyauth_confirm_sensitive" autocomplete="off" value="${n(e.scope)}"
                                aria-describedby="nyauth-sensitive-warning">
                            <span>${n(t("nyauth.sensitive_confirm",{scope:e.name||e.scope,publisher:$}))}</span>
                        </label>
                    `:""}
                </div>
            `}).join(""),H=w.length>1,x="";H?x=`
                <div class="nyauth-account-section">
                    <div class="nyauth-account-section-header">
                        <label class="settings-help-text nui-help-text" style="font-weight: 600; color: var(--text-color);">${t("nyauth.select_account")}</label>
                        <button type="button" id="nyauth-add-account-btn" class="settings-bot-secondary-button nui-button-secondary" style="font-size: 0.8rem; padding: 0.2rem 0.5rem;">${t("nyauth.add_account")}</button>
                    </div>
                    <div class="nyauth-account-list">
                        ${w.map(e=>{let r=Number(e.id)===Number(l.id);return`
                                <div class="nyauth-account-option ${r?"selected":""}" data-account-id="${n(String(e.id))}" data-imposter="${e.is_imposter?"true":"false"}">
                                    <img ${V(e)} class="nyauth-account-avatar" alt="${n(e.name||"")}">
                                    <div class="nyauth-account-details">
                                        <div class="nyauth-account-name">
                                            <strong>${n(e.name||t("composer.account_unknown"))}</strong>
                                            ${e.is_imposter?`<span class="settings-session-current nui-badge" style="font-size:0.7rem; padding: 0.1rem 0.3rem;">${t("post.imposter_badge")}</span>`:""}
                                        </div>
                                        <span class="nyauth-account-id">${n(B(e))}</span>
                                    </div>
                                    <div class="nyauth-account-radio">
                                        <input type="radio" name="nyauth_selected_account" value="${n(String(e.id))}" ${r?"checked":""}>
                                    </div>
                                </div>
                            `}).join("")}
                    </div>
                </div>
            `:x=`
                <div class="nyauth-account-section">
                    <div class="nyauth-account-section-header">
                        <span class="settings-help-text nui-help-text" style="font-weight: 600; color: var(--text-color);">${t("nyauth.select_account")}</span>
                        <button type="button" id="nyauth-add-account-btn" class="settings-bot-secondary-button nui-button-secondary" style="font-size: 0.8rem; padding: 0.2rem 0.5rem;">${t("nyauth.add_account")}</button>
                    </div>
                    <div class="nyauth-account-option selected" style="cursor: default;">
                        <img ${V(l)} class="nyauth-account-avatar" alt="${n(l.name||"")}">
                        <div class="nyauth-account-details">
                            <div class="nyauth-account-name">
                                <strong>${n(l.name||t("composer.account_unknown"))}</strong>
                            </div>
                            <span class="nyauth-account-id">${n(B(l))}</span>
                        </div>
                    </div>
                </div>
            `,s.innerHTML=`
            <div class="nyauth-container nui-page" data-nui="page">
                <div class="nyauth-card nui-card" data-nui="card">
                    <div class="nyauth-app-header">
                        ${i.icon_url?`<img src="${n(z(i.icon_url))}" class="nyauth-app-icon" alt="${n(i.name)}">`:`<div class="nyauth-app-icon-placeholder">${Q.apps||"\u{1F4F1}"}</div>`}
                        <div style="flex: 1;">
                            <h3 class="nyauth-app-title">${n(i.name)}</h3>
                            ${M}
                            ${i.application_id?`<small>ID: ${n(i.application_id)}</small>`:""}
                        </div>
                    </div>

                    ${S?`
                        <div class="nyauth-already-authorized-badge">
                            <span>${t("nyauth.connected")}</span>
                        </div>
                    `:""}

                    <div class="nyauth-prompt-text">
                        <p>${t("nyauth.request_text",{name:n(i.name)})}</p>
                    </div>

                    ${x}

                    <p class="settings-help-text nui-help-text" style="margin-top: 1rem; margin-bottom: 0.5rem; font-weight: 600; color: var(--text-color);">${t("nyauth.permissions_heading")}</p>
                    ${A}
                    <div class="nyauth-scopes-list">
                        ${D}
                    </div>

                    <p id="nyauth-sensitive-status" class="nyauth-sensitive-status settings-help-text nui-help-text" role="status" hidden></p>
                    <div id="nyauth-error-msg" role="alert" class="error-message nui-help-text hidden" style="margin-top: 1rem;"></div>

                    <div class="nyauth-actions nui-actions" style="margin-top: 1.5rem; display: flex; gap: 0.75rem; justify-content: flex-end;">
                        <button type="button" id="nyauth-deny-btn" class="login-secondary-button nui-button-secondary">${t("common.cancel")}</button>
                        <button type="button" id="nyauth-approve-btn" class="settings-primary-button nui-button">${t("nyauth.approve_button")}</button>
                    </div>
                </div>
            </div>
        `;let b=!1,k=()=>h()&&l.id===E()?.id;s.querySelectorAll(".nyauth-account-option").forEach(e=>{let r=Number(e.dataset.accountId);if(!r||r===Number(l.id))return;let a=e.dataset.imposter==="true";e.addEventListener("click",async()=>{if(!(b||!k())){b=!0,_(!0);try{a?await globalThis.NyaitterClientInstance.auth.switchImposter(r):await globalThis.NyaitterClientInstance.auth.switchAccount({userId:r}),await at({route:!1,refreshAccounts:!1}),h()&&await dt(c)}catch(g){if(!h())return;_(!1),U.textContent=g.message||t("nyauth.switch_failed"),U.classList.remove("hidden")}finally{b=!1}}})}),s.querySelector("#nyauth-add-account-btn").addEventListener("click",()=>{!b&&k()&&O()});let X=s.querySelector("#nyauth-approve-btn"),Y=s.querySelector("#nyauth-deny-btn"),U=s.querySelector("#nyauth-error-msg"),tt=s.querySelector("#nyauth-sensitive-status"),ct=Array.from(s.querySelectorAll('[name="nyauth_scope"]')),P=new Map(Array.from(s.querySelectorAll('[name="nyauth_confirm_sensitive"]')).map(e=>[e.value,e])),et=()=>ct.filter(e=>e.checked).map(e=>e.value),T=()=>{let e=et(),r=e.filter(q=>v.has(q)),a=r.length>0&&!e.includes(J);for(let[q,I]of P)I.closest("label").hidden=!e.includes(q),I.disabled=!e.includes(q)||a,I.disabled&&(I.checked=!1);let g=r.some(q=>!P.get(q)?.checked),m=a?t("nyauth.sensitive_continuous_required"):g?t("nyauth.sensitive_confirm_required"):"";return tt.textContent=m,tt.hidden=!m,X.disabled=b||!!m,Y.disabled=b,!m};s.querySelector(".nyauth-scopes-list").addEventListener("change",T),T(),X.addEventListener("click",async()=>{if(b||!k()||!T())return;let e=et(),r=e.filter(a=>P.get(a)?.checked);b=!0,T(),U.classList.add("hidden"),_(!0);try{let a=await globalThis.NyaitterClientInstance.nyaitterAuth.approveResponse({request_id:p,granted_scopes:e,...r.length>0&&{confirmed_sensitive_scopes:r}}),g=await a.json().catch(()=>({}));if(!k())return;if(!a.ok||!g.success||!g.redirect_uri)throw new Error(g.error||t("nyauth.approve_failed"));let m=K(g.redirect_uri);if(!m||r.length>0&&new URL(m).origin!==$)throw new Error(t("nyauth.invalid_redirect"));s.innerHTML=`
                    <div class="nyauth-container nui-page" data-nui="page">
                        <div class="nyauth-card nui-card" data-nui="card" style="text-align: center; padding: 3rem 1.5rem;">
                            <div class="spinner" style="margin: 0 auto 1.5rem;"></div>
                            <h3>${t("nyauth.connected_title")}</h3>
                            <p class="settings-help-text nui-help-text">${t("nyauth.redirecting")}</p>
                        </div>
                    </div>
                `,window.location.href=m}catch(a){if(!k())return;b=!1;for(let g of P.values())g.checked=!1;T(),_(!1),U.textContent=a.message||t("nyauth.error_generic"),U.classList.remove("hidden")}}),Y.addEventListener("click",async()=>{if(!(b||!k())){b=!0,T(),_(!0);try{let r=await(await globalThis.NyaitterClientInstance.nyaitterAuth.denyResponse({request_id:p})).json().catch(()=>({}));if(!k())return;let a=K(r.redirect_uri);a?window.location.href=a:window.location.hash="#"}catch{k()&&(window.location.hash="#")}finally{k()&&_(!1)}}})}catch(L){if(!h())return;console.error("[nyaitter-auth] Error loading auth request:",L),s.innerHTML=`
            <div class="nyauth-container nui-page" data-nui="page">
                <div class="nyauth-card nyauth-error-card nui-card nui-danger-card" data-nui="card">
                    <h3>${t("nyauth.error_title")}</h3>
                    <p class="settings-help-text nui-help-text">${n(L.message||t("nyauth.fetch_failed"))}</p>
                    <a href="#" class="settings-primary-button nui-button" style="display:inline-block; margin-top:1rem; text-decoration:none;">${t("nyauth.back_home")}</a>
                </div>
            </div>
        `}finally{h()&&_(!1)}}var lt=new Set(["passkey","email","scratch","whatsapp","atten","github","google","microsoft"]);async function _t(c,u){j.pageHeaderMain.innerHTML=`<h2>${n(t("nyauth.link_request"))}</h2>`,Z("nyaitter-auth-screen",u);let o=++G,h=F(),s=E(),p=document.getElementById("nyaitter-auth-content");if(!p||!s)return;let L=()=>G===o&&!h?.signal.aborted,d=()=>L()&&E()?.id===s.id,i=`<a href="#settings/login" class="nui-button-secondary">${n(t("common.cancel"))}</a>`,N=f=>{p.innerHTML=`<div class="nyauth-container nui-page"><div class="nyauth-card nui-card">${f}</div></div>`},v=f=>N(`<h3>${n(f)}</h3><div class="nyauth-actions nui-actions">${i}</div>`);if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(c||"")){v(t("nyauth.request_not_found"));return}N('<div class="spinner"></div>');try{let f=globalThis.NyaitterClientInstance,$=await f.requestResponse(`/auth/link-requests/${encodeURIComponent(c)}`,{signal:h?.signal,cache:"no-store"}),y=await $.json().catch(()=>({}));if(!d())return;if(!$.ok||!y.app_name||!(Date.parse(y.expires_at)>Date.now())){v(t("nyauth.request_not_found"));return}let C=rt(y.publisher)||(/^[a-z][a-z0-9_-]{0,31}$/.test(y.publisher||"")?y.publisher:"");if(!C){v(t("nyauth.publisher_unavailable"));return}if(!lt.has(y.provider)){v(t("settings.providers.none_available"));return}let{providers:M}=await f.auth.getProviders();if(!d())return;let A=Array.isArray(M)&&M.find(x=>x.name===y.provider);if(!A){v(t("settings.providers.none_available"));return}let l=A.displayName||A.name;N(`
            <div class="nyauth-app-header">
                <div>
                    <h3 class="nyauth-app-title">${n(y.app_name)}</h3>
                    <p class="nyauth-publisher">${n(t("nyauth.publisher"))}: <bdi dir="ltr">${n(C)}</bdi></p>
                </div>
            </div>
            <dl class="nyauth-link-details">
                <dt>${n(t("nyauth.owner_account"))}</dt>
                <dd>${n(s.name)} <bdi dir="ltr">${n(B(s))}</bdi></dd>
                <dt>${n(t("settings.providers.link_title"))}</dt>
                <dd>${n(l)}</dd>
            </dl>
            <div class="nyauth-sensitive-warning" role="note">
                <p id="nyauth-sensitive-warning">${n(ot(y.sensitive_warning))}</p>
                <p>${n(t("nyauth.login_methods_request_desc"))}</p>
            </div>
            <label class="nyauth-scope-confirm">
                <input type="checkbox" id="nyauth-link-confirm" autocomplete="off" aria-describedby="nyauth-sensitive-warning">
                <span>${n(t("nyauth.sensitive_confirm",{scope:l,publisher:C}))}</span>
            </label>
            <p id="nyauth-link-status" role="status" hidden></p>
            <div class="nyauth-actions nui-actions">
                ${i}
                <button type="button" id="nyauth-link-start" class="nui-button" disabled>${n(t("settings.providers.link"))}</button>
                <button type="button" id="nyauth-link-reauth" class="nui-button" hidden>${n(t("nyauth.login_button"))}</button>
            </div>
        `);let w=p.querySelector("#nyauth-link-confirm"),R=p.querySelector("#nyauth-link-start"),S=p.querySelector("#nyauth-link-reauth"),D=p.querySelector("#nyauth-link-status"),H=x=>{D.textContent=x,D.hidden=!1};w.addEventListener("change",()=>{R.disabled=!w.checked}),R.addEventListener("click",async()=>{if(!d()||!w.checked||R.disabled)return;if(!(Date.parse(y.expires_at)>Date.now())){v(t("nyauth.request_not_found"));return}w.checked=!1,R.disabled=!0,!await O({mode:"link",provider:A,extensionRequestId:c,onSuccess:()=>{d()&&(window.location.hash="#settings/login")},onRecentLoginRequired:()=>{d()&&(w.closest("label").hidden=!0,R.hidden=!0,S.hidden=!1,H(t("nyauth.recent_login_required")),S.focus())}})&&d()&&H(t("settings.providers.modal_unavailable"))}),S.addEventListener("click",async()=>{!d()||S.disabled||(S.disabled=!0,!await O({existingAccountOnly:!0})&&d()&&H(t("settings.providers.modal_unavailable")),S.disabled=!1)})}catch{d()&&v(t("nyauth.fetch_failed"))}}export{_t as showLinkRequestScreen,dt as showNyaitterAuthScreen};
//# sourceMappingURL=nyaitterAuthScreen.XCKD3BZH.js.map
