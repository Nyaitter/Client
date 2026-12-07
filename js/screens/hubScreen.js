import{DOM as be}from"../dom.js";import{showScreenCompat as me,getActiveScreenContext as he}from"../screenManager.js";import{initTabGroup as pe}from"../modules/tabSwipe.js";import{getCurrentUser as E,setCurrentUser as fe}from"../state.js";import{ICONS as y}from"../icons.js";import{t as r}from"../modules/i18n.js";import{escapeHTML as l,showAppConfirm as X,showLoading as Y,showToast as L,showLoginGuidance as Z,copyTextToClipboard as ee}from"../utils/helpers.js";import{cacheUser as ye}from"../modules/cache.js";import{applyColorTheme as ve,getSafeColorPalette as te}from"../modules/theme.js";import{positionElementRelativeToAnchor as ge}from"../utils/viewport.js";import{loadHubEmojiSets as $e,loadHubThemes as we,loadMyHubEmojiSets as ke,loadMyHubThemes as Se,loadLikedHubEmojiSets as Le,loadLikedHubThemes as Te,lookupHubEmojiSets as Ee,getCachedHubEmojiSets as H,getCachedHubThemes as x,mergeHubEmojiSets as je,mergeHubThemes as _e,toggleHubEmojiSetLike as He,toggleHubThemeLike as xe,createHubEmojiSet as Me,updateHubEmojiSet as qe,deleteHubEmojiSet as Ie,createHubTheme as Ce,updateHubTheme as Ae,deleteHubTheme as Pe,hubEmojiFileUrl as I,isPickerSetAdded as ie,addPickerSet as Be,removePickerSet as Re,getPickerSetIds as ae}from"../modules/hub.js";const Ue=async(...e)=>(await import("./adminScreen.js")).openReportModal(...e);import{createZipBlob as Ne,readZipEntries as De}from"../utils/zip.js";import{svgEmojiAttr as V}from"../modules/svgEmoji.js";const P=[["primary_color","settings.color.primary"],["primary_hover_color","settings.color.primary_hover"],["light_primary_color","settings.color.light_primary"],["dark_light_primary_color","settings.color.dark_light_primary"],["light_background_color","settings.color.light_background"],["light_surface_color","settings.color.light_surface"],["dark_background_color","settings.color.dark_background"],["dark_surface_color","settings.color.dark_surface"]];let m="emoji",b="recommended",j="my",M="";const k=new Map;let B=!1,G=0,c=null,$=!1,w=!1,v=null,p=null,h=[],R=null;function K(){R?.destroy(),R=null}function ze(e){e.querySelectorAll("[data-hub-tab]").forEach(i=>{const t=i.dataset.hubTab===m;i.classList.toggle("active",t),i.classList.toggle("is-active",t),i.setAttribute("aria-selected",t?"true":"false")})}function J(e){e.querySelectorAll("[data-hub-sort]").forEach(i=>{const t=i.dataset.hubSort===b;i.classList.toggle("active",t),i.classList.toggle("is-active",t),i.setAttribute("aria-selected",t?"true":"false")})}function U(){document.querySelector(".hub-my-mode-menu")?.remove()}function ne(e,i){U();const t=document.createElement("div");t.className="group-timeline-mode-menu hub-my-mode-menu";const a=[{value:"my",label:"My",icon:"profile_outline"},...m==="emoji"?[{value:"pocketed",label:"Pocketed",icon:"pocket"}]:[],{value:"liked",label:r("hub.sort.liked"),icon:"likes_outline"}];t.innerHTML=a.map(n=>`<button type="button" class="${n.value===j?"active":""}" data-hub-my-mode="${n.value}"><span class="menu-item-icon" aria-hidden="true">${y[n.icon]}</span><span class="menu-item-label">${n.label}</span></button>`).join(""),document.body.appendChild(t),ge(t,e,{placement:"bottom-start",gap:6}),t.querySelectorAll("[data-hub-my-mode]").forEach(n=>n.addEventListener("click",()=>{j=n.dataset.hubMyMode,U(),b!=="my"&&(b="my",R?.switchTab("my",!1),J(i)),q()})),setTimeout(()=>document.addEventListener("click",U,{once:!0}),0)}function Oe(e,i){let t=null,a=!1,n=!1;const s=()=>{t&&window.clearTimeout(t),t=null};e.addEventListener("contextmenu",o=>{o.preventDefault(),s(),a&&(n=!0),ne(e,i)}),e.addEventListener("touchstart",()=>{a=!0,t=window.setTimeout(()=>{n=!0,ne(e,i)},600)},{passive:!0}),["touchend","touchcancel"].forEach(o=>e.addEventListener(o,()=>{a=!1,s(),n&&window.setTimeout(()=>{n=!1},500)},{passive:!0})),e.addEventListener("touchmove",s,{passive:!0}),e.addEventListener("click",o=>{n&&(n=!1,o.preventDefault(),o.stopPropagation())},!0)}function Fe(e){const i=new Date(e),t=a=>String(a).padStart(2,"0");return`${i.getFullYear()}/${t(i.getMonth()+1)}/${t(i.getDate())}`}function Ze(e){const i=`@${e.owner?.name||""}`;return e.creditSuffix?`${i}, ${e.creditSuffix}`:i}function Ve(e){const i=M.trim().toLowerCase();return i?e.filter(t=>[t.name,t.summary,t.owner?.name].some(a=>String(a||"").toLowerCase().includes(i))):e}function N(e,i=!1){return`
        <div class="hub-card-meta">
            <span class="hub-card-meta-item">${i?`${y.profile_outline}<span><a class="hub-creator-link" href="#profile/${l(String(e.owner?.id??""))}">@${l(e.owner?.name||"")}</a>${e.creditSuffix?`<span>, ${l(e.creditSuffix)}</span>`:""}</span>`:`${y.profile}<span>${l(Ze(e))}</span>`}</span>
            <span class="hub-card-meta-item">${y.clock}<span>${Fe(e.createdAt)}</span></span>
            <span class="hub-card-meta-item">#${l(e.id)}</span>
        </div>`}function D(e,i){return`
        <button type="button" class="hub-like-button ${e.liked?"liked":""}" data-like="${i}:${l(e.id)}" aria-label="${r("nav.likes")}">
            ${y.likes}<span>${e.likes}</span>
        </button>`}function Ge(e){const i=[0,1,2].map(t=>{const a=e.emojis?.[t];return`<div class="hub-card-mosaic-cell">${a?`<img src="${l(I(e.id,a.id))}" alt="${l(a.name||a.id)}"${V(a.format)} loading="lazy">`:""}</div>`}).join("");return`
        <article class="hub-card" data-open="emoji:${l(e.id)}" tabindex="0" role="button">
            <div class="hub-card-mosaic">${i}</div>
            <h3 class="hub-card-name">${l(e.name)}</h3>
            ${e.summary?`<p class="hub-card-summary">${l(e.summary)}</p>`:""}
            ${N(e)}
            <div class="hub-card-footer">${D(e,"emoji")}</div>
        </article>`}function se(e,i=!1){return`
        <div class="hub-theme-preview" ${i?'style="height:100%"':""}>
            <div class="hub-theme-preview-bar" style="background:${l(e.primary_color)}"></div>
            <div class="hub-theme-preview-body" style="background:${l(e.light_background_color)}">
                <span class="hub-theme-preview-post" style="background:${l(e.primary_color)}; width:64px; height:26px; border-radius:9999px;"></span>
                <span style="background:${l(e.light_surface_color)}; width:96px; height:26px; border-radius:6px; margin-left:8px;"></span>
            </div>
        </div>`}function Ke(e){return`
        <article class="hub-card" data-open="theme:${l(e.id)}" tabindex="0" role="button">
            <div class="hub-card-mosaic">
                <div class="hub-card-mosaic-cell hub-theme-cell" style="grid-column: span 2; grid-row: span 2;">${se(e.colors)}</div>
            </div>
            <h3 class="hub-card-name">${l(e.name)}</h3>
            ${e.summary?`<p class="hub-card-summary">${l(e.summary)}</p>`:""}
            ${N(e)}
            <div class="hub-card-footer" style="justify-content: space-between;">
                <span class="hub-theme-swatches">${P.slice(0,4).map(([i])=>`<span style="background:${l(e.colors[i])}"></span>`).join("")}</span>
                ${D(e,"theme")}
            </div>
        </article>`}function re(){let e=`${m}|${b}|${M}`;return b==="my"&&(e+=`|${j}|${E()?.id??""}`,j==="pocketed"&&(e+=`|${ae().join(",")}`)),e}async function Je(){if(b==="my"){if(j==="pocketed"){if(m!=="emoji")return[];const s=ae();if(s.length===0)return[];const o=await Ee(s);return Ve(o).sort((d,u)=>u.createdAt-d.createdAt)}if(!E())return[];const n=M.trim();return j==="liked"?m==="emoji"?Le({query:n}):Te({query:n}):m==="emoji"?ke({query:n}):Se({query:n})}const e={sort:b},i=M.trim();i&&(e.q=i);const t=await globalThis.NyaitterClientInstance.request("GET",m==="emoji"?"/hub/emoji-sets":"/hub/themes",{query:e}),a=m==="emoji"?Array.isArray(t?.sets)?t.sets:[]:Array.isArray(t?.themes)?t.themes:[];return m==="emoji"?je(a):_e(a),a}async function q({force:e=!1}={}){const i=re(),t=++G;if(!e&&k.has(i)){B=!1,z();return}B=!0,z();try{const a=await Je();if(t!==G)return;k.set(i,a)}catch{if(t!==G)return}B=!1,z()}function Q(){return q({force:!0})}function oe(){if(B)return'<div class="spinner"></div>';const e=k.get(re())||[];return e.length===0?`<p class="hub-empty">${r("hub.empty")}</p>`:e.map(m==="emoji"?Ge:Ke).join("")}function z(){const e=document.getElementById("hub-cards");e&&(e.innerHTML=oe())}function O(){return`
    <div class="hub-container">
        <div class="hub-title-row">
            <h1 class="hub-title">NyaitterHub</h1>
            <p class="hub-tagline">Create, Share, Discover</p>
        </div>
        <div class="hub-tabs nui-tabs" role="tablist" data-nui="tabs">
            <button type="button" class="tab-button nui-tab ${m==="emoji"?"active is-active":""}" data-hub-tab="emoji" role="tab" aria-selected="${m==="emoji"}">Emoji</button>
            <button type="button" class="tab-button nui-tab ${m==="theme"?"active is-active":""}" data-hub-tab="theme" role="tab" aria-selected="${m==="theme"}">Theme</button>
        </div>
        <button type="button" class="nui-button hub-publish-button" id="hub-publish-button">+ \u30B3\u30F3\u30C6\u30F3\u30C4\u3092\u516C\u958B</button>
        <div class="hub-sort-tabs nui-tabs" id="hub-sort-tabs" role="tablist" data-nui="tabs">
            <button type="button" class="tab-button nui-tab ${b==="recommended"?"active is-active":""}" data-hub-sort="recommended" role="tab" aria-selected="${b==="recommended"}">${r("hub.sort.recommended")}</button>
            <button type="button" class="tab-button nui-tab ${b==="popular"?"active is-active":""}" data-hub-sort="popular" role="tab" aria-selected="${b==="popular"}">${r("hub.sort.popular")}</button>
            <button type="button" class="tab-button nui-tab ${b==="latest"?"active is-active":""}" data-hub-sort="latest" role="tab" aria-selected="${b==="latest"}">${r("hub.sort.latest")}</button>
            <button type="button" class="tab-button nui-tab ${b==="my"?"active is-active":""}" data-hub-sort="my" role="tab" aria-selected="${b==="my"}">My</button>
        </div>
        <div class="hub-search">
            ${y.search}
            <input type="search" id="hub-search-input" placeholder="${r("nav.search_placeholder")}" value="${l(M)}" aria-label="${r("nav.search_placeholder")}">
        </div>
        <div class="hub-cards" id="hub-cards">${oe()}</div>
    </div>`}function Qe(){return`
    <div class="hub-container">
        <div class="hub-detail-header">
            <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${r("common.back")}">${y.back}</button>
        </div>
        <h1 class="hub-title" style="font-size: 1.5rem;">${v?r("post.edit"):r("hub.form.emoji_title")}</h1>
        <form class="hub-form" id="hub-publish-form" style="margin-top: 1rem;">
            <label>${r("hub.form.name")}
                <input type="text" class="nui-input" name="name" maxlength="50" required>
            </label>
            <label>${r("hub.form.summary")}
                <textarea class="nui-input" name="summary" rows="2" maxlength="200"></textarea>
            </label>
            ${le()}
            <div class="hub-form-upload">
                <label>${r("hub.form.files")}</label>
                <input type="file" id="hub-publish-files" class="hidden" accept=".svg,.png,.jpg,.jpeg,.gif,.webp,.zip,image/*,application/zip" multiple>
                <button type="button" class="nui-button" id="hub-publish-upload">+ \u30A2\u30C3\u30D7\u30ED\u30FC\u30C9</button>
            </div>
            <div class="hub-form-files">
                <div class="hub-form-file-header" id="hub-publish-header" hidden>
                    <span class="hub-file-header-cell hub-file-header-preview" role="img" title="${r("hub.form.files")}" aria-label="${r("hub.form.files")}">${y.emoji}</span>
                    <span class="hub-file-header-cell hub-file-header-field" role="img" title="${r("hub.form.emoji_id")}" aria-label="${r("hub.form.emoji_id")}">${y.code}</span>
                    <span class="hub-file-header-cell hub-file-header-field" role="img" title="${r("hub.form.name")}" aria-label="${r("hub.form.name")}">${y.edit}</span>
                    <span class="hub-file-header-cell hub-file-header-button"></span>
                    <span class="hub-file-header-cell hub-file-header-button"></span>
                    <span class="hub-file-header-cell hub-file-header-button"></span>
                </div>
                <div class="hub-form-file-list nui-list" id="hub-publish-rows"></div>
            </div>
            <p class="hub-form-error hidden" id="hub-publish-error" role="alert"></p>
            <button type="submit" class="settings-primary-button nui-button">${v?r("common.save"):r("hub.form.submit")}</button>
            ${v?`<button type="button" class="nui-button-danger" data-nui="button-danger" id="hub-delete-set">${r("post.delete")}</button>`:""}
        </form>
    </div>`}function We(){const e=E()?.settings||{};return te(e.color_theme,e.custom_colors)}function Xe(){const e=p?x().find(t=>t.id===p):null,i=e?te("custom",e.colors):We();return`
    <div class="hub-container">
        <div class="hub-detail-header">
            <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${r("common.back")}">${y.back}</button>
        </div>
        <h1 class="hub-title" style="font-size: 1.5rem;">${p?r("post.edit"):r("hub.form.theme_title")}</h1>
        <form class="hub-form" id="hub-theme-publish-form" style="margin-top: 1rem;">
            <label>${r("hub.form.name")}
                <input type="text" class="nui-input" name="name" maxlength="50" required>
            </label>
            <label>${r("hub.form.summary")}
                <textarea class="nui-input" name="summary" rows="2" maxlength="200"></textarea>
            </label>
            ${le()}
            <div class="hub-color-inputs">
                ${P.map(([t,a])=>`
                    <label><input type="color" name="color_${t}" value="${i[t]}"><span>${r(a)}</span></label>`).join("")}
            </div>
            <p class="hub-form-error hidden" id="hub-publish-error" role="alert"></p>
            <button type="submit" class="settings-primary-button nui-button">${p?r("common.save"):r("hub.form.submit")}</button>
            ${p?`<button type="button" class="nui-button-danger" data-nui="button-danger" id="hub-delete-theme">${r("post.delete")}</button>`:""}
        </form>
    </div>`}function Ye(){if(c?.type==="emoji"){const e=H().find(t=>t.id===c.id);if(!e)return c=null,O();const i=[0,1,2].map(t=>{const a=e.emojis?.[t];return`<div class="hub-card-mosaic-cell">${a?`<img src="${l(I(e.id,a.id))}" alt="${l(a.name||a.id)}"${V(a.format)}>`:""}</div>`}).join("");return`
        <div class="hub-container hub-set-detail">
            <div class="hub-detail-header">
                <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${r("common.back")}">${y.back}</button>
            </div>
            <div class="hub-detail-actions">
                <button type="button" class="nui-button" id="hub-add-picker">${ie(e.id)?r("hub.picker_remove"):"+ Picker\u306B\u8FFD\u52A0"}</button>
                <button type="button" class="nui-button-secondary" id="hub-download-package">\u30D1\u30C3\u30B1\u30FC\u30B8\u3092\u30C0\u30A6\u30F3\u30ED\u30FC\u30C9</button>
                <div class="hub-detail-actions-row">
                    <button type="button" class="nui-button-secondary" id="hub-share">${r("hub.share")}</button>
                    <button type="button" class="nui-button-secondary" id="hub-report">${r("hub.report")}</button>
                </div>
                ${ue(e)?`<button type="button" class="nui-button-secondary" id="hub-edit-set">${r("post.edit")}</button>`:""}
            </div>
            <div class="hub-card-mosaic hub-detail-mosaic">${i}</div>
            <h1 class="hub-title" style="font-size: 1.5rem;">${l(e.name)}</h1>
            ${e.summary?`<p class="hub-card-summary" style="display:block;">${l(e.summary)}</p>`:""}
            ${N(e,!0)}
            <div class="hub-card-footer">${D(e,"emoji")}</div>
            <div class="hub-emoji-grid">
                ${(e.emojis||[]).map(t=>`
                    <button type="button" class="hub-emoji-cell" data-copy="_${l(e.id)}:${l(t.id)}_">
                        <img src="${l(I(e.id,t.id))}" alt="${l(t.name||t.id)}"${V(t.format)}>
                        <code>_${l(e.id)}:${l(t.id)}_</code>
                    </button>`).join("")}
            </div>
        </div>`}if(c?.type==="theme"){const e=x().find(i=>i.id===c.id);return e?`
        <div class="hub-container hub-theme-detail">
            <div class="hub-detail-header">
                <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${r("common.back")}">${y.back}</button>
            </div>
            <div class="hub-detail-actions">
                <button type="button" class="nui-button" id="hub-apply-theme">${r("hub.use_theme")}</button>
                ${ue(e)?`<button type="button" class="nui-button-secondary" id="hub-edit-theme">${r("post.edit")}</button>`:""}
                <div class="hub-detail-actions-row">
                    <button type="button" class="nui-button-secondary" id="hub-share">${r("hub.share")}</button>
                    <button type="button" class="nui-button-secondary" id="hub-report">${r("hub.report")}</button>
                </div>
            </div>
            <div class="hub-card-mosaic hub-detail-mosaic">
                <div class="hub-card-mosaic-cell hub-theme-cell" style="grid-column: span 2; grid-row: span 2;">${se(e.colors,!0)}</div>
            </div>
            <h1 class="hub-title" style="font-size: 1.5rem;">${l(e.name)}</h1>
            ${e.summary?`<p class="hub-card-summary" style="display:block;">${l(e.summary)}</p>`:""}
            ${N(e,!0)}
            <div class="hub-card-footer">${D(e,"theme")}</div>
            <div class="hub-theme-colors nui-list nui-list--flush">
                ${P.map(([i,t])=>`
                    <div class="hub-theme-color-row nui-list-item" data-nui="list-item">
                        <span class="hub-theme-swatches"><span style="background:${l(e.colors[i])}"></span></span>
                        <span>${r(t)}</span>
                        <code>${l(e.colors[i])}</code>
                    </div>`).join("")}
            </div>
        </div>`:(c=null,O())}return O()}function ue(e){const i=E()?.id;return i!=null&&String(e.owner?.id??"")===String(i)}function et(e){v=e.id,h=(e.emojis||[]).map(t=>({blob:null,fileName:`${t.id}.${t.format||"svg"}`,id:t.id,name:t.name||t.id,previewUrl:I(e.id,t.id),existing:!0})),$=!0,f();const i=document.getElementById("hub-publish-form");i&&(i.elements.name.value=e.name||"",i.elements.summary.value=e.summary||"",i.elements.creditSuffix.value=e.creditSuffix||"")}function tt(e){p=e.id,w=!0,f();const i=document.getElementById("hub-theme-publish-form");i&&(i.elements.name.value=e.name||"",i.elements.summary.value=e.summary||"",i.elements.creditSuffix.value=e.creditSuffix||"")}function f(){const e=document.getElementById("hub-content");e&&(K(),U(),e.innerHTML=$?Qe():w?Xe():c?Ye():O(),it(e),$&&A(),!$&&!w&&!c&&q())}function it(e){e.querySelector("#hub-back-button")?.addEventListener("click",()=>{if(v){v=null,$=!1,C(),f();return}if(p){p=null,w=!1,f();return}$||w||window.location.hash==="#hub"?(c=null,$=!1,w=!1,f()):window.location.hash="#hub"}),e.querySelector("#hub-apply-theme")?.addEventListener("click",()=>{nt()}),e.querySelector("#hub-add-picker")?.addEventListener("click",a=>{const n=H().find(o=>o.id===c?.id);if(!n)return;const s=a.currentTarget;ie(n.id)?(Re(n.id),s.textContent="+ Picker\u306B\u8FFD\u52A0"):(Be(n.id),s.textContent=r("hub.picker_remove"))}),e.querySelector("#hub-share")?.addEventListener("click",async()=>{const a=c?.type==="theme",n=a?x().find(o=>o.id===c?.id):H().find(o=>o.id===c?.id);if(!n)return;const s=`${window.location.origin}${window.location.pathname}#hub/${a?"themes":"emojis"}/${n.id}`;await ee(s),L(r("share.copied"))}),e.querySelector("#hub-report")?.addEventListener("click",()=>{const a=c?.type==="theme",n=a?x().find(s=>s.id===c?.id):H().find(s=>s.id===c?.id);n&&Ue({targetKind:a?"hub_theme":"hub_emoji_set",targetId:n.id,targetLabel:r(a?"hub.this_theme":"hub.this_set")})}),e.querySelector("#hub-edit-set")?.addEventListener("click",()=>{const a=H().find(n=>n.id===c?.id);a&&et(a)}),e.querySelector("#hub-edit-theme")?.addEventListener("click",()=>{const a=x().find(n=>n.id===c?.id);a&&tt(a)}),e.querySelector("#hub-download-package")?.addEventListener("click",async a=>{const n=H().find(d=>d.id===c?.id);if(!n)return;const s=a.currentTarget,o=s.innerHTML;s.disabled=!0,s.innerHTML='<div class="spinner"></div>';try{await ht(n)}finally{s.disabled=!1,s.innerHTML=o}}),$&&lt(e),w&&ct(e);const i=e.querySelector("#hub-search-input");if(i){let a=null;i.addEventListener("input",()=>{clearTimeout(a),a=setTimeout(()=>{M=i.value,q()},200)})}e.querySelector("#hub-publish-button")?.addEventListener("click",()=>{if(!E())return void Z();m==="emoji"?(C(),v=null,c=null,$=!0,f()):(c=null,p=null,w=!0,f())}),e.querySelectorAll("[data-hub-tab]").forEach(a=>{a.addEventListener("click",()=>{if(a.dataset.hubTab===m){window.scrollTo({top:0,behavior:"smooth"}),Q();return}m=a.dataset.hubTab,c=null,m==="theme"&&b==="my"&&j==="pocketed"&&(j="my"),ze(e),J(e),q()})});const t=e.querySelector(".hub-sort-tabs");if(t){t.querySelectorAll("[data-hub-sort]").forEach(n=>{n.addEventListener("click",s=>{n.dataset.hubSort===b&&(s.stopPropagation(),window.scrollTo({top:0,behavior:"smooth"}),Q())})}),R=pe({container:t,tabSelector:".tab-button",contentContainer:e.querySelector("#hub-cards"),getTabKey:n=>n.dataset.hubSort,groupId:"hub-sort-tabs",onRefresh:Q,onTabChange:n=>{n!=="recommended"&&n!=="popular"&&n!=="latest"&&n!=="my"||(b=n,J(e),q())}});const a=t.querySelector('[data-hub-sort="my"]');a&&Oe(a,e)}e.dataset.hubDelegated!=="1"&&(e.dataset.hubDelegated="1",e.addEventListener("click",a=>{const n=a.target.closest("[data-like]");if(n){a.stopPropagation(),at(n);return}const s=a.target.closest("[data-copy]");if(s){ee(s.dataset.copy).then(()=>L(r("common.copied")));return}const o=a.target.closest("[data-open]");if(o){const[d,u]=o.dataset.open.split(":");window.location.hash=d==="emoji"?`#hub/emojis/${encodeURIComponent(u)}`:`#hub/themes/${encodeURIComponent(u)}`}}))}async function at(e){if(!E())return void Z();const[i,t]=e.dataset.like.split(":");try{const a=i==="emoji"?await He(t):await xe(t);if(a)for(const n of k.values()){const s=n.findIndex(o=>o.id===t);s>=0&&(n[s]=a)}c?f():z()}catch{}}async function nt(){const e=E();if(!e)return void Z();const i=x().find(t=>t.id===c?.id);if(i)try{const t=await globalThis.NyaitterClientInstance.users.updateProfile({settings:{color_theme:"custom",custom_colors:{...i.colors}}}),a={...e,...t&&typeof t=="object"?t:{},settings:{...e.settings||{},...t?.settings||{},color_theme:"custom",custom_colors:{...i.colors}}};fe(a),ye(a),ve(a.settings),L(r("hub.theme_applied"))}catch(t){L(t?.message||r("common.error"))}}function le(){const e=E();return`
        <label>${r("hub.form.creator")}
            <span style="display: flex; align-items: center; gap: 0.4rem;">
                <span style="color: var(--secondary-text-color); white-space: nowrap;">@${l(e?.name||"")}, </span>
                <input type="text" class="nui-input" name="creditSuffix" maxlength="100" style="flex: 1;">
            </span>
        </label>`}function st(e){return new Promise((i,t)=>{const a=new FileReader;a.onload=()=>i(String(a.result).split(",")[1]||""),a.onerror=t,a.readAsDataURL(e)})}function rt(e){return new Promise((i,t)=>{const a=new FileReader;a.onload=()=>i(String(a.result)||""),a.onerror=t,a.readAsDataURL(e)})}const ce=["svg","png","jpg","jpeg","gif","webp"],ot={svg:"image/svg+xml",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",gif:"image/gif",webp:"image/webp"};function F(e){const i=/\.([A-Za-z0-9]{1,10})$/.exec(String(e||"")),t=i?i[1].toLowerCase():"";return ce.includes(t)?t:""}function C(){h=[]}function de(e,i,t,a){const n={blob:e,fileName:i,id:t||"",name:a||t||"",previewUrl:""};h.push(n),rt(e).then(s=>{n.previewUrl=s,h.includes(n)&&A()}).catch(()=>{})}function A(){const e=document.getElementById("hub-publish-rows");if(!e)return;const i=document.getElementById("hub-publish-header");i&&(i.hidden=h.length===0),e.innerHTML=h.map((t,a)=>`
        <div class="hub-form-file-row nui-list-item" data-nui="list-item" data-row-index="${a}">
            <img ${t.previewUrl?`src="${t.previewUrl}"`:""} alt="">
            <input type="text" class="nui-input" data-emoji-id value="${l(t.id)}" maxlength="40" aria-label="${r("hub.form.emoji_id")}">
            <input type="text" class="nui-input" data-emoji-name value="${l(t.name)}" maxlength="50" aria-label="${r("hub.form.name")}">
            <button type="button" class="hub-row-button" data-move="-1" ${a===0?"disabled":""} aria-label="${r("settings.menu.up")}">\u2191</button>
            <button type="button" class="hub-row-button" data-move="1" ${a===h.length-1?"disabled":""} aria-label="${r("settings.menu.down")}">\u2193</button>
            <button type="button" class="hub-row-button" data-remove aria-label="${r("post.delete")}">${y.trash}</button>
        </div>`).join(""),e.querySelectorAll(".hub-form-file-row").forEach(t=>{const a=Number(t.dataset.rowIndex);t.querySelector("[data-emoji-id]")?.addEventListener("input",n=>{h[a].id=n.target.value}),t.querySelector("[data-emoji-name]")?.addEventListener("input",n=>{h[a].name=n.target.value}),t.querySelectorAll("[data-move]").forEach(n=>{n.addEventListener("click",()=>{const s=a+Number(n.dataset.move);s<0||s>=h.length||([h[a],h[s]]=[h[s],h[a]],A())})}),t.querySelector("[data-remove]")?.addEventListener("click",()=>{h.splice(a,1),A()})})}function S(e){const i=document.getElementById("hub-publish-error");i&&(i.textContent=e||"",i.classList.toggle("hidden",!e))}async function ut(e){const i=await De(e),t=u=>String(u).split("/").pop()||"",a=i.find(u=>t(u.name).toLowerCase()==="list.json");let n=null;if(a)try{const u=JSON.parse(new TextDecoder().decode(a.data));Array.isArray(u)&&(n=u)}catch{}const s=i.filter(u=>F(t(u.name))),o=new Set,d=[];if(n)for(const u of n){const g=String(u?.id||""),_=s.find(T=>!o.has(T)&&t(T.name).replace(/\.[A-Za-z0-9]{1,10}$/,"")===g);_&&(o.add(_),d.push({entry:_,id:g,name:String(u?.name||g)}))}for(const u of s){if(o.has(u))continue;const g=t(u.name).replace(/\.[A-Za-z0-9]{1,10}$/,"");d.push({entry:u,id:g,name:g})}for(const{entry:u,id:g,name:_}of d){const T=t(u.name);de(new Blob([u.data],{type:ot[F(T)]||"application/octet-stream"}),T,g,_)}}function lt(e){const i=e.querySelector("#hub-publish-files");e.querySelector("#hub-publish-upload")?.addEventListener("click",()=>i?.click()),i?.addEventListener("change",async()=>{const n=[...i.files||[]];i.value="",S("");for(const s of n)try{if(/\.zip$/i.test(s.name)||s.type==="application/zip")await ut(s);else if(F(s.name)||s.type.startsWith("image/")){const o=s.name.replace(/\.[A-Za-z0-9]{1,10}$/,"");de(s,s.name,o,o)}}catch(o){S(o?.message||r("common.error"))}A()});const t=e.querySelector("#hub-delete-set");t?.addEventListener("click",async()=>{if(!v||!await X(r("hub.delete_confirm")))return;const n=v,s=t.innerHTML;t.disabled=!0,t.innerHTML='<div class="spinner"></div>';try{await Ie(n),k.clear(),C(),v=null,$=!1,c=null,f()}catch(o){S(o?.message||r("common.error")),t.disabled=!1,t.innerHTML=s}});const a=e.querySelector("#hub-publish-form");a?.addEventListener("submit",n=>{n.preventDefault(),mt(a)})}function ct(e){const i=e.querySelector("#hub-delete-theme");i?.addEventListener("click",async()=>{if(!p||!await X(r("hub.theme_delete_confirm")))return;const a=p,n=i.innerHTML;i.disabled=!0,i.innerHTML='<div class="spinner"></div>';try{await Pe(a),k.clear(),p=null,w=!1,c=null,f()}catch(s){S(s?.message||r("common.error")),i.disabled=!1,i.innerHTML=n}});const t=e.querySelector("#hub-theme-publish-form");t?.addEventListener("submit",a=>{a.preventDefault(),dt(t)})}async function dt(e){S("");const i=e.querySelector('button[type="submit"]'),t=i?.innerHTML;i&&(i.disabled=!0,i.innerHTML='<div class="spinner"></div>');try{const a={};for(const[s]of P)a[s]=e.elements[`color_${s}`].value;const n={name:e.elements.name.value.trim(),summary:e.elements.summary.value.trim(),creditSuffix:e.elements.creditSuffix.value.trim(),colors:a};if(p){const s=p,o=await Ae(s,n);k.clear(),p=null,w=!1,c={type:"theme",id:o?.id||s},f(),L(r("hub.updated"));return}await Ce(n),k.clear(),w=!1,b="latest",f(),L(r("hub.uploaded"))}catch(a){S(a?.message||r("common.error")),i&&(i.disabled=!1,i.innerHTML=t)}}function bt(){const e="abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",i=new Uint8Array(16);return crypto.getRandomValues(i),[...i].map(t=>e[t%e.length]).join("")}async function mt(e){if(h.length===0)return S(r("hub.form.file_required"));if(h.some(a=>!a.id.trim()))return S(r("common.error"));S("");const i=e.querySelector('button[type="submit"]'),t=i?.innerHTML;i&&(i.disabled=!0,i.innerHTML='<div class="spinner"></div>');try{const a=[];for(const d of h){const u=d.id.trim();if(d.existing&&!d.blob){a.push({id:u,name:d.name.trim()||u});continue}const g=F(d.fileName)==="svg"||d.blob.type==="image/svg+xml",_=await st(d.blob),T=await globalThis.NyaitterClientInstance.request("POST","/uploads",{body:{file:_,fileName:d.fileName,contentType:g?"image/svg+xml":d.blob.type||"application/octet-stream"}}),W=T?.key||T?.id;if(!W)throw new Error(r("common.error"));a.push({id:u,name:d.name.trim()||u,key:W,format:g?"svg":"webp"})}const n={name:e.elements.name.value.trim(),summary:e.elements.summary.value.trim(),creditSuffix:e.elements.creditSuffix.value.trim(),emojis:a};if(v){const d=v,u=await qe(d,n);k.clear(),C(),v=null,$=!1,c={type:"emoji",id:u?.id||d},f(),L(r("hub.updated"));return}let s=null,o=null;for(let d=0;d<5&&!s;d+=1)try{s=await Me({...n,id:bt()})}catch(u){if(o=u,u?.status!==409)throw u}if(!s)throw o||new Error(r("common.error"));k.clear(),C(),$=!1,b="latest",f(),L(r("hub.uploaded"))}catch(a){S(a?.message||r("common.error")),i&&(i.disabled=!1,i.innerHTML=t)}}async function ht(e){try{const i=[],t=[];for(const o of e.emojis||[]){const d=await fetch(I(e.id,o.id));if(!d.ok)throw new Error(r("common.error"));const u=new Uint8Array(await d.arrayBuffer()),g=ce.includes(o.format)?o.format:"svg";i.push({name:`${o.id}.${g}`,data:u}),t.push({id:o.id,name:o.name||o.id})}i.push({name:"list.json",data:JSON.stringify(t,null,2)});const a=await Ne(i),n=URL.createObjectURL(a),s=document.createElement("a");s.href=n,s.download=`${e.id}.zip`,document.body.appendChild(s),s.click(),s.remove(),setTimeout(()=>URL.revokeObjectURL(n),1e3)}catch(i){L(i?.message||r("common.error"))}}async function _t(e={},i=null){be.pageHeaderMain.innerHTML="",me("hub-screen",i),he()?.addCleanup(K);const t=e.hubKind==="emojis"&&e.hubId?{type:"emoji",id:e.hubId}:e.hubKind==="themes"&&e.hubId?{type:"theme",id:e.hubId}:null;if(t&&(m=t.type),c=null,$=!1,w=!1,v=null,p=null,t){K();const a=document.getElementById("hub-content");a&&(a.innerHTML='<div class="spinner"></div>'),Y(!1),await(t.type==="emoji"?$e():we()),c=(t.type==="emoji"?H().some(s=>s.id===t.id):x().some(s=>s.id===t.id))?t:null}f(),Y(!1)}export{_t as showHubScreen};
