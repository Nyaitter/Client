import{t as e}from"../modules/i18n.js";import{DOM as w}from"../dom.js";import{ICONS as x}from"../icons.js";import{getCurrentUser as A}from"../state.js";import{refreshAccountList as S,checkSession as N}from"../modules/auth.js";import{escapeHTML as a,showLoading as c,getSafeHttpUrl as I,getUserIconUrl as L,getUserDisplayId as q}from"../utils/helpers.js";import{showScreenCompat as C}from"../screenManager.js";function $(y){const i=String(y||"").trim();if(!i)return"";try{const r=new URL(i,window.location.origin);return!["http:","https:"].includes(r.protocol)||r.username||r.password?"":r.href}catch{return""}}function T(){let i=new URL(window.location.href).searchParams.get("request_id");if(i)return i;const r=window.location.hash||"",u=r.indexOf("?");if(u!==-1&&(i=new URLSearchParams(r.substring(u+1)).get("request_id"),i))return i;const d=r.match(/^#nyaitter-auth\/([A-Za-z0-9_-]+)/);return d?d[1]:null}async function H(y){w.pageHeaderMain.innerHTML=`
        <div style="display: flex; align-items: center; gap: 0.8rem;">
            <h2 style="margin: 0; font-size: 1.25rem;">${e("nyauth.title")}</h2>
        </div>
    `,C("nyaitter-auth-screen",y);const i=document.getElementById("nyaitter-auth-content")||w.mainContent;if(!i)return;i.innerHTML='<div class="spinner" style="margin: 3rem auto;"></div>',c(!0);const r=T();if(!r){c(!1),i.innerHTML=`
            <div class="nyauth-container nui-page" data-nui="page">
                <div class="nyauth-card nyauth-error-card nui-card nui-danger-card" data-nui="card">
                    <h3>${e("nyauth.invalid_request")}</h3>
                    <p class="settings-help-text nui-help-text">${e("nyauth.missing_request_id")}</p>
                    <a href="#" class="settings-primary-button nui-button" style="display:inline-block; margin-top:1rem; text-decoration:none;">${e("nyauth.back_home")}</a>
                </div>
            </div>
        `;return}try{const u=await globalThis.NyaitterClientInstance.nyaitterAuth.getRequestResponse(r),d=await u.json().catch(()=>({}));if(!u.ok||!d.success||!d.request)throw new Error(d.error||e("nyauth.request_not_found"));const s=d.request,l=A(),v=await S();if(!l){c(!1),i.innerHTML=`
                <div class="nyauth-container nui-page" data-nui="page">
                    <div class="nyauth-card nui-card" data-nui="card">
                        <div class="nyauth-app-header">
                            ${s.icon_url?`<img src="${a(I(s.icon_url))}" class="nyauth-app-icon" alt="${a(s.name)}">`:`<div class="nyauth-app-icon-placeholder">${x.apps||"\u{1F4F1}"}</div>`}
                            <div>
                                <h3 class="nyauth-app-title">${a(s.name)}</h3>
                            </div>
                        </div>
                        <div class="nyauth-login-notice" style="margin: 1.5rem 0; padding: 1rem; background: color-mix(in srgb, var(--primary-color) 10%, transparent); border-radius: 8px;">
                            <p style="margin: 0 0 0.75rem 0;">${e("nyauth.login_to_connect")}</p>
                            <button type="button" id="nyauth-login-btn" class="settings-primary-button nui-button" style="width: 100%;">${e("nyauth.login_button")}</button>
                        </div>
                    </div>
                </div>
            `,document.getElementById("nyauth-login-btn")?.addEventListener("click",()=>{typeof window.openNyaitterLoginModal=="function"&&window.openNyaitterLoginModal()});return}if(v.length===1&&s.can_pass_through){const t=await globalThis.NyaitterClientInstance.nyaitterAuth.autoPass(r).then(o=>({data:o,error:null}),o=>({data:null,error:o})),n=$(t.data?.redirect_uri);if(!t.error&&t.data?.success&&n){window.location.href=n;return}}const k=Array.isArray(s.scopes)?s.scopes:[],E=new Set(Array.isArray(s.existing_scopes)?s.existing_scopes:[]),_=!!s.already_authorized;let M=k.map(t=>{const n=!!t.required,o=n||(_?E.has(t.scope):!0),h=t.scope==="continuous_access"||t.scope==="offline_access";return`
                <label class="nyauth-scope-item ${h?"is-continuous":""}">
                    <input type="checkbox" name="nyauth_scope" value="${a(t.scope)}" ${o?"checked":""} ${n?'disabled data-required="true"':""}>
                    <div class="nyauth-scope-info">
                        <div class="nyauth-scope-name">
                            <strong>${a(t.name||t.scope)}</strong>
                            ${n?`<span class="nyauth-badge-required nui-badge nui-badge-danger">${e("nyauth.badge_required")}</span>`:""}
                            ${h?`<span class="nyauth-badge-continuous nui-badge">${e("nyauth.badge_continuous")}</span>`:""}
                        </div>
                        ${t.description?`<p class="nyauth-scope-desc">${a(t.description)}</p>`:""}
                    </div>
                </label>
            `}).join("");const R=v.length>1;let f="";R?f=`
                <div class="nyauth-account-section">
                    <div class="nyauth-account-section-header">
                        <label class="settings-help-text nui-help-text" style="font-weight: 600; color: var(--text-color);">${e("nyauth.select_account")}</label>
                        <button type="button" id="nyauth-add-account-btn" class="settings-bot-secondary-button nui-button-secondary" style="font-size: 0.8rem; padding: 0.2rem 0.5rem;">${e("nyauth.add_account")}</button>
                    </div>
                    <div class="nyauth-account-list">
                        ${v.map(t=>{const n=Number(t.id)===Number(l.id);return`
                                <div class="nyauth-account-option ${n?"selected":""}" data-account-id="${a(String(t.id))}" data-imposter="${t.is_imposter?"true":"false"}">
                                    <img src="${a(L(t))}" class="nyauth-account-avatar" alt="${a(t.name||"")}">
                                    <div class="nyauth-account-details">
                                        <div class="nyauth-account-name">
                                            <strong>${a(t.name||e("composer.account_unknown"))}</strong>
                                            ${t.is_imposter?`<span class="settings-session-current nui-badge" style="font-size:0.7rem; padding: 0.1rem 0.3rem;">${e("post.imposter_badge")}</span>`:""}
                                        </div>
                                        <span class="nyauth-account-id">${a(q(t))}</span>
                                    </div>
                                    <div class="nyauth-account-radio">
                                        <input type="radio" name="nyauth_selected_account" value="${a(String(t.id))}" ${n?"checked":""}>
                                    </div>
                                </div>
                            `}).join("")}
                    </div>
                </div>
            `:f=`
                <div class="nyauth-account-section">
                    <div class="nyauth-account-section-header">
                        <span class="settings-help-text nui-help-text" style="font-weight: 600; color: var(--text-color);">${e("nyauth.select_account")}</span>
                        <button type="button" id="nyauth-add-account-btn" class="settings-bot-secondary-button nui-button-secondary" style="font-size: 0.8rem; padding: 0.2rem 0.5rem;">${e("nyauth.add_account")}</button>
                    </div>
                    <div class="nyauth-account-option selected" style="cursor: default;">
                        <img src="${a(L(l))}" class="nyauth-account-avatar" alt="${a(l.name||"")}">
                        <div class="nyauth-account-details">
                            <div class="nyauth-account-name">
                                <strong>${a(l.name||e("composer.account_unknown"))}</strong>
                            </div>
                            <span class="nyauth-account-id">${a(q(l))}</span>
                        </div>
                    </div>
                </div>
            `,i.innerHTML=`
            <div class="nyauth-container nui-page" data-nui="page">
                <div class="nyauth-card nui-card" data-nui="card">
                    <div class="nyauth-app-header">
                        ${s.icon_url?`<img src="${a(I(s.icon_url))}" class="nyauth-app-icon" alt="${a(s.name)}">`:`<div class="nyauth-app-icon-placeholder">${x.apps||"\u{1F4F1}"}</div>`}
                        <div style="flex: 1;">
                            <h3 class="nyauth-app-title">${a(s.name)}</h3>
                            ${s.application_id?`<small>ID: ${a(s.application_id)}</small>`:""}
                        </div>
                    </div>

                    ${_?`
                        <div class="nyauth-already-authorized-badge">
                            <span>${e("nyauth.connected")}</span>
                        </div>
                    `:""}

                    <div class="nyauth-prompt-text">
                        <p>${e("nyauth.request_text",{name:a(s.name)})}</p>
                    </div>

                    ${f}

                    <p class="settings-help-text nui-help-text" style="margin-top: 1rem; margin-bottom: 0.5rem; font-weight: 600; color: var(--text-color);">${e("nyauth.permissions_heading")}</p>
                    <div class="nyauth-scopes-list">
                        ${M}
                    </div>

                    <div id="nyauth-error-msg" class="error-message nui-help-text hidden" style="margin-top: 1rem;"></div>

                    <div class="nyauth-actions nui-actions" style="margin-top: 1.5rem; display: flex; gap: 0.75rem; justify-content: flex-end;">
                        <button type="button" id="nyauth-deny-btn" class="login-secondary-button nui-button-secondary">${e("common.cancel")}</button>
                        <button type="button" id="nyauth-approve-btn" class="settings-primary-button nui-button">${e("nyauth.approve_button")}</button>
                    </div>
                </div>
            </div>
        `,document.querySelectorAll(".nyauth-account-option").forEach(t=>{const n=Number(t.dataset.accountId);if(!n||n===Number(l.id))return;const o=t.dataset.imposter==="true";t.addEventListener("click",async()=>{c(!0);try{o?await globalThis.NyaitterClientInstance.auth.switchImposter(n):await globalThis.NyaitterClientInstance.auth.switchAccount({userId:n}),await N({route:!1,refreshAccounts:!1}),await H(y)}catch(h){c(!1);const b=document.getElementById("nyauth-error-msg");b&&(b.textContent=h.message||e("nyauth.switch_failed"),b.classList.remove("hidden"))}})}),document.getElementById("nyauth-add-account-btn")?.addEventListener("click",()=>{typeof window.openNyaitterLoginModal=="function"&&window.openNyaitterLoginModal()});const m=document.getElementById("nyauth-approve-btn"),p=document.getElementById("nyauth-deny-btn"),g=document.getElementById("nyauth-error-msg");m?.addEventListener("click",async()=>{m.disabled=!0,p&&(p.disabled=!0),g&&g.classList.add("hidden"),c(!0);const t=[];document.querySelectorAll('input[name="nyauth_scope"]').forEach(n=>{(n.checked||n.dataset.required==="true")&&t.push(n.value)});try{const n=await globalThis.NyaitterClientInstance.nyaitterAuth.approveResponse({request_id:r,granted_scopes:t}),o=await n.json().catch(()=>({}));if(!n.ok||!o.success||!o.redirect_uri)throw new Error(o.error||e("nyauth.approve_failed"));const h=$(o.redirect_uri);if(!h)throw new Error(e("nyauth.invalid_redirect"));i.innerHTML=`
                    <div class="nyauth-container nui-page" data-nui="page">
                        <div class="nyauth-card nui-card" data-nui="card" style="text-align: center; padding: 3rem 1.5rem;">
                            <div class="spinner" style="margin: 0 auto 1.5rem;"></div>
                            <h3>${e("nyauth.connected_title")}</h3>
                            <p class="settings-help-text nui-help-text">${e("nyauth.redirecting")}</p>
                        </div>
                    </div>
                `,window.location.href=h}catch(n){c(!1),m.disabled=!1,p&&(p.disabled=!1),g&&(g.textContent=n.message||e("nyauth.error_generic"),g.classList.remove("hidden"))}}),p?.addEventListener("click",async()=>{p.disabled=!0,m&&(m.disabled=!0),c(!0);try{const n=await(await globalThis.NyaitterClientInstance.nyaitterAuth.denyResponse({request_id:r})).json().catch(()=>({})),o=$(n.redirect_uri);o?window.location.href=o:window.location.hash="#"}catch{window.location.hash="#"}finally{c(!1)}})}catch(u){console.error("[nyaitter-auth] Error loading auth request:",u),i.innerHTML=`
            <div class="nyauth-container nui-page" data-nui="page">
                <div class="nyauth-card nyauth-error-card nui-card nui-danger-card" data-nui="card">
                    <h3>${e("nyauth.error_title")}</h3>
                    <p class="settings-help-text nui-help-text">${a(u.message||e("nyauth.fetch_failed"))}</p>
                    <a href="#" class="settings-primary-button nui-button" style="display:inline-block; margin-top:1rem; text-decoration:none;">${e("nyauth.back_home")}</a>
                </div>
            </div>
        `}finally{c(!1)}}export{H as showNyaitterAuthScreen};
