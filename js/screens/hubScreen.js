import{DOM as he}from"../dom.js";import{showScreenCompat as pe,getActiveScreenContext as fe}from"../screenManager.js";import{initTabGroup as ye}from"../modules/tabSwipe.js";import{getCurrentUser as j,setCurrentUser as ve}from"../state.js";import{ICONS as v}from"../icons.js";import{t as r}from"../modules/i18n.js";import{escapeHTML as l,showAppConfirm as X,showLoading as Y,showToast as L,showLoginGuidance as Z,copyTextToClipboard as ee}from"../utils/helpers.js";import{cacheUser as ge}from"../modules/cache.js";import{applyColorTheme as $e,getSafeColorPalette as te}from"../modules/theme.js";import{positionElementRelativeToAnchor as we}from"../utils/viewport.js";import{loadHubTheme as ke,loadMyHubEmojiSets as Se,loadMyHubThemes as Te,loadLikedHubEmojiSets as Le,loadLikedHubThemes as Ee,lookupHubEmojiSets as ie,getCachedHubEmojiSets as _,getCachedHubThemes as H,mergeHubEmojiSets as ae,mergeHubThemes as je,toggleHubEmojiSetLike as _e,toggleHubThemeLike as He,createHubEmojiSet as xe,updateHubEmojiSet as Me,deleteHubEmojiSet as qe,createHubTheme as Ie,updateHubTheme as Ce,deleteHubTheme as Ae,hubEmojiFileUrl as I,isPickerSetAdded as se,addPickerSet as Pe,removePickerSet as Be,getPickerSetIds as ne}from"../modules/hub.js";const Re=async(...e)=>(await import("./adminScreen.js")).openReportModal(...e);import{createZipBlob as Ue,readZipEntries as Ne}from"../utils/zip.js";import{svgEmojiAttr as G}from"../modules/svgEmoji.js";const P=[["primary_color","settings.color.primary"],["primary_hover_color","settings.color.primary_hover"],["light_primary_color","settings.color.light_primary"],["dark_light_primary_color","settings.color.dark_light_primary"],["light_background_color","settings.color.light_background"],["light_surface_color","settings.color.light_surface"],["dark_background_color","settings.color.dark_background"],["dark_surface_color","settings.color.dark_surface"]];let m="emoji",b="recommended",x="my",M="";const k=new Map;let B=!1,V=0,c=null,$=!1,w=!1,g=null,f=null,p=[],R=null;function K(){R?.destroy(),R=null}function De(e){e.querySelectorAll("[data-hub-tab]").forEach(i=>{const t=i.dataset.hubTab===m;i.classList.toggle("active",t),i.classList.toggle("is-active",t),i.setAttribute("aria-selected",t?"true":"false")})}function J(e){e.querySelectorAll("[data-hub-sort]").forEach(i=>{const t=i.dataset.hubSort===b;i.classList.toggle("active",t),i.classList.toggle("is-active",t),i.setAttribute("aria-selected",t?"true":"false")})}function U(){document.querySelector(".hub-my-mode-menu")?.remove()}function re(e,i){U();const t=document.createElement("div");t.className="group-timeline-mode-menu hub-my-mode-menu";const a=[{value:"my",label:"My",icon:"profile_outline"},...m==="emoji"?[{value:"pocketed",label:"Pocketed",icon:"pocket"}]:[],{value:"liked",label:r("hub.sort.liked"),icon:"likes_outline"}];t.innerHTML=a.map(s=>`<button type="button" class="${s.value===x?"active":""}" data-hub-my-mode="${s.value}"><span class="menu-item-icon" aria-hidden="true">${v[s.icon]}</span><span class="menu-item-label">${s.label}</span></button>`).join(""),document.body.appendChild(t),we(t,e,{placement:"bottom-start",gap:6}),t.querySelectorAll("[data-hub-my-mode]").forEach(s=>s.addEventListener("click",()=>{x=s.dataset.hubMyMode,U(),b!=="my"&&(b="my",R?.switchTab("my",!1),J(i)),q()})),setTimeout(()=>document.addEventListener("click",U,{once:!0}),0)}function ze(e,i){let t=null,a=!1,s=!1;const n=()=>{t&&window.clearTimeout(t),t=null};e.addEventListener("contextmenu",o=>{o.preventDefault(),n(),a&&(s=!0),re(e,i)}),e.addEventListener("touchstart",()=>{a=!0,t=window.setTimeout(()=>{s=!0,re(e,i)},600)},{passive:!0}),["touchend","touchcancel"].forEach(o=>e.addEventListener(o,()=>{a=!1,n(),s&&window.setTimeout(()=>{s=!1},500)},{passive:!0})),e.addEventListener("touchmove",n,{passive:!0}),e.addEventListener("click",o=>{s&&(s=!1,o.preventDefault(),o.stopPropagation())},!0)}function Oe(e){const i=new Date(e),t=a=>String(a).padStart(2,"0");return`${i.getFullYear()}/${t(i.getMonth()+1)}/${t(i.getDate())}`}function Fe(e){const i=`@${e.owner?.name||""}`;return e.creditSuffix?`${i}, ${e.creditSuffix}`:i}function N(e,i=!1){return`
        <div class="hub-card-meta">
            <span class="hub-card-meta-item">${i?`${v.profile_outline}<span><a class="hub-creator-link" href="#profile/${l(String(e.owner?.id??""))}">@${l(e.owner?.name||"")}</a>${e.creditSuffix?`<span>, ${l(e.creditSuffix)}</span>`:""}</span>`:`${v.profile}<span>${l(Fe(e))}</span>`}</span>
            <span class="hub-card-meta-item">${v.clock}<span>${Oe(e.createdAt)}</span></span>
            <span class="hub-card-meta-item">#${l(e.id)}</span>
        </div>`}function D(e,i){return`
        <button type="button" class="hub-like-button ${e.liked?"liked":""}" data-like="${i}:${l(e.id)}" aria-label="${r("nav.likes")}">
            ${v.likes}<span>${e.likes}</span>
        </button>`}function Ze(e){const i=[0,1,2].map(t=>{const a=e.emojis?.[t];return`<div class="hub-card-mosaic-cell">${a?`<img src="${l(I(e.id,a.id))}" alt="${l(a.name||a.id)}"${G(a.format)} loading="lazy">`:""}</div>`}).join("");return`
        <article class="hub-card" data-open="emoji:${l(e.id)}" tabindex="0" role="button">
            <div class="hub-card-mosaic">${i}</div>
            <h3 class="hub-card-name">${l(e.name)}</h3>
            ${e.summary?`<p class="hub-card-summary">${l(e.summary)}</p>`:""}
            ${N(e)}
            <div class="hub-card-footer">${D(e,"emoji")}</div>
        </article>`}function oe(e,i=!1){return`
        <div class="hub-theme-preview" ${i?'style="height:100%"':""}>
            <div class="hub-theme-preview-bar" style="background:${l(e.primary_color)}"></div>
            <div class="hub-theme-preview-body" style="background:${l(e.light_background_color)}">
                <span class="hub-theme-preview-post" style="background:${l(e.primary_color)}; width:64px; height:26px; border-radius:9999px;"></span>
                <span style="background:${l(e.light_surface_color)}; width:96px; height:26px; border-radius:6px; margin-left:8px;"></span>
            </div>
        </div>`}function Ge(e){return`
        <article class="hub-card" data-open="theme:${l(e.id)}" tabindex="0" role="button">
            <div class="hub-card-mosaic">
                <div class="hub-card-mosaic-cell hub-theme-cell" style="grid-column: span 2; grid-row: span 2;">${oe(e.colors)}</div>
            </div>
            <h3 class="hub-card-name">${l(e.name)}</h3>
            ${e.summary?`<p class="hub-card-summary">${l(e.summary)}</p>`:""}
            ${N(e)}
            <div class="hub-card-footer" style="justify-content: space-between;">
                <span class="hub-theme-swatches">${P.slice(0,4).map(([i])=>`<span style="background:${l(e.colors[i])}"></span>`).join("")}</span>
                ${D(e,"theme")}
            </div>
        </article>`}function ue(){let e=`${m}|${b}|${M}`;return b==="my"&&(e+=`|${x}|${j()?.id??""}`,x==="pocketed"&&(e+=`|${ne().join(",")}`)),e}async function Ve(){if(b==="my"){if(x==="pocketed"){if(m!=="emoji")return[];const n=ne();if(n.length===0)return[];const o=M.trim();if(o){const u=await globalThis.NyaitterClientInstance.request("GET","/hub/emoji-sets",{query:{sort:"latest",q:o}}),h=Array.isArray(u?.sets)?u.sets:[];return ae(h),h.filter(T=>n.includes(T.id))}return(await ie(n)).sort((u,h)=>h.createdAt-u.createdAt)}if(!j())return[];const s=M.trim();return x==="liked"?m==="emoji"?Le({query:s}):Ee({query:s}):m==="emoji"?Se({query:s}):Te({query:s})}const e={sort:b},i=M.trim();i&&(e.q=i);const t=await globalThis.NyaitterClientInstance.request("GET",m==="emoji"?"/hub/emoji-sets":"/hub/themes",{query:e}),a=m==="emoji"?Array.isArray(t?.sets)?t.sets:[]:Array.isArray(t?.themes)?t.themes:[];return m==="emoji"?ae(a):je(a),a}async function q({force:e=!1}={}){const i=ue(),t=++V;if(!e&&k.has(i)){B=!1,z();return}B=!0,z();try{const a=await Ve();if(t!==V)return;k.set(i,a)}catch{if(t!==V)return}B=!1,z()}function Q(){return q({force:!0})}function le(){if(B)return'<div class="spinner"></div>';const e=k.get(ue())||[];return e.length===0?`<p class="hub-empty">${r("hub.empty")}</p>`:e.map(m==="emoji"?Ze:Ge).join("")}function z(){const e=document.getElementById("hub-cards");e&&(e.innerHTML=le())}function O(){return`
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
            ${v.search}
            <input type="search" id="hub-search-input" placeholder="${r("nav.search_placeholder")}" value="${l(M)}" aria-label="${r("nav.search_placeholder")}">
        </div>
        <div class="hub-cards" id="hub-cards">${le()}</div>
    </div>`}function Ke(){return`
    <div class="hub-container">
        <div class="hub-detail-header">
            <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${r("common.back")}">${v.back}</button>
        </div>
        <h1 class="hub-title" style="font-size: 1.5rem;">${g?r("post.edit"):r("hub.form.emoji_title")}</h1>
        <form class="hub-form" id="hub-publish-form" style="margin-top: 1rem;">
            <label>${r("hub.form.name")}
                <input type="text" class="nui-input" name="name" maxlength="50" required>
            </label>
            <label>${r("hub.form.summary")}
                <textarea class="nui-input" name="summary" rows="2" maxlength="200"></textarea>
            </label>
            ${de()}
            <div class="hub-form-upload">
                <label>${r("hub.form.files")}</label>
                <input type="file" id="hub-publish-files" class="hidden" accept=".svg,.png,.jpg,.jpeg,.gif,.webp,.zip,image/*,application/zip" multiple>
                <button type="button" class="nui-button" id="hub-publish-upload">+ \u30A2\u30C3\u30D7\u30ED\u30FC\u30C9</button>
            </div>
            <div class="hub-form-files">
                <div class="hub-form-file-header" id="hub-publish-header" hidden>
                    <span class="hub-file-header-cell hub-file-header-preview" role="img" title="${r("hub.form.files")}" aria-label="${r("hub.form.files")}">${v.emoji}</span>
                    <span class="hub-file-header-cell hub-file-header-field" role="img" title="${r("hub.form.emoji_id")}" aria-label="${r("hub.form.emoji_id")}">${v.code}</span>
                    <span class="hub-file-header-cell hub-file-header-field" role="img" title="${r("hub.form.name")}" aria-label="${r("hub.form.name")}">${v.edit}</span>
                    <span class="hub-file-header-cell hub-file-header-button"></span>
                    <span class="hub-file-header-cell hub-file-header-button"></span>
                    <span class="hub-file-header-cell hub-file-header-button"></span>
                </div>
                <div class="hub-form-file-list nui-list" id="hub-publish-rows"></div>
            </div>
            <p class="hub-form-error hidden" id="hub-publish-error" role="alert"></p>
            <button type="submit" class="settings-primary-button nui-button">${g?r("common.save"):r("hub.form.submit")}</button>
            ${g?`<button type="button" class="nui-button-danger" data-nui="button-danger" id="hub-delete-set">${r("post.delete")}</button>`:""}
        </form>
    </div>`}function Je(){const e=j()?.settings||{};return te(e.color_theme,e.custom_colors)}function Qe(){const e=f?H().find(t=>t.id===f):null,i=e?te("custom",e.colors):Je();return`
    <div class="hub-container">
        <div class="hub-detail-header">
            <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${r("common.back")}">${v.back}</button>
        </div>
        <h1 class="hub-title" style="font-size: 1.5rem;">${f?r("post.edit"):r("hub.form.theme_title")}</h1>
        <form class="hub-form" id="hub-theme-publish-form" style="margin-top: 1rem;">
            <label>${r("hub.form.name")}
                <input type="text" class="nui-input" name="name" maxlength="50" required>
            </label>
            <label>${r("hub.form.summary")}
                <textarea class="nui-input" name="summary" rows="2" maxlength="200"></textarea>
            </label>
            ${de()}
            <div class="hub-color-inputs">
                ${P.map(([t,a])=>`
                    <label><input type="color" name="color_${t}" value="${i[t]}"><span>${r(a)}</span></label>`).join("")}
            </div>
            <p class="hub-form-error hidden" id="hub-publish-error" role="alert"></p>
            <button type="submit" class="settings-primary-button nui-button">${f?r("common.save"):r("hub.form.submit")}</button>
            ${f?`<button type="button" class="nui-button-danger" data-nui="button-danger" id="hub-delete-theme">${r("post.delete")}</button>`:""}
        </form>
    </div>`}function We(){if(c?.type==="emoji"){const e=_().find(t=>t.id===c.id);if(!e)return c=null,O();const i=[0,1,2].map(t=>{const a=e.emojis?.[t];return`<div class="hub-card-mosaic-cell">${a?`<img src="${l(I(e.id,a.id))}" alt="${l(a.name||a.id)}"${G(a.format)}>`:""}</div>`}).join("");return`
        <div class="hub-container hub-set-detail">
            <div class="hub-detail-header">
                <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${r("common.back")}">${v.back}</button>
            </div>
            <div class="hub-detail-actions">
                <button type="button" class="nui-button" id="hub-add-picker">${se(e.id)?r("hub.picker_remove"):"+ Picker\u306B\u8FFD\u52A0"}</button>
                <button type="button" class="nui-button-secondary" id="hub-download-package">\u30D1\u30C3\u30B1\u30FC\u30B8\u3092\u30C0\u30A6\u30F3\u30ED\u30FC\u30C9</button>
                <div class="hub-detail-actions-row">
                    <button type="button" class="nui-button-secondary" id="hub-share">${r("hub.share")}</button>
                    <button type="button" class="nui-button-secondary" id="hub-report">${r("hub.report")}</button>
                </div>
                ${ce(e)?`<button type="button" class="nui-button-secondary" id="hub-edit-set">${r("post.edit")}</button>`:""}
            </div>
            <div class="hub-card-mosaic hub-detail-mosaic">${i}</div>
            <h1 class="hub-title" style="font-size: 1.5rem;">${l(e.name)}</h1>
            ${e.summary?`<p class="hub-card-summary" style="display:block;">${l(e.summary)}</p>`:""}
            ${N(e,!0)}
            <div class="hub-card-footer">${D(e,"emoji")}</div>
            <div class="hub-emoji-grid">
                ${(e.emojis||[]).map(t=>`
                    <button type="button" class="hub-emoji-cell" data-copy="_${l(e.id)}:${l(t.id)}_">
                        <img src="${l(I(e.id,t.id))}" alt="${l(t.name||t.id)}"${G(t.format)}>
                        <code>_${l(e.id)}:${l(t.id)}_</code>
                    </button>`).join("")}
            </div>
        </div>`}if(c?.type==="theme"){const e=H().find(i=>i.id===c.id);return e?`
        <div class="hub-container hub-theme-detail">
            <div class="hub-detail-header">
                <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${r("common.back")}">${v.back}</button>
            </div>
            <div class="hub-detail-actions">
                <button type="button" class="nui-button" id="hub-apply-theme">${r("hub.use_theme")}</button>
                ${ce(e)?`<button type="button" class="nui-button-secondary" id="hub-edit-theme">${r("post.edit")}</button>`:""}
                <div class="hub-detail-actions-row">
                    <button type="button" class="nui-button-secondary" id="hub-share">${r("hub.share")}</button>
                    <button type="button" class="nui-button-secondary" id="hub-report">${r("hub.report")}</button>
                </div>
            </div>
            <div class="hub-card-mosaic hub-detail-mosaic">
                <div class="hub-card-mosaic-cell hub-theme-cell" style="grid-column: span 2; grid-row: span 2;">${oe(e.colors,!0)}</div>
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
        </div>`:(c=null,O())}return O()}function ce(e){const i=j()?.id;return i!=null&&String(e.owner?.id??"")===String(i)}function Xe(e){g=e.id,p=(e.emojis||[]).map(t=>({blob:null,fileName:`${t.id}.${t.format||"svg"}`,id:t.id,name:t.name||t.id,previewUrl:I(e.id,t.id),existing:!0})),$=!0,y();const i=document.getElementById("hub-publish-form");i&&(i.elements.name.value=e.name||"",i.elements.summary.value=e.summary||"",i.elements.creditSuffix.value=e.creditSuffix||"")}function Ye(e){f=e.id,w=!0,y();const i=document.getElementById("hub-theme-publish-form");i&&(i.elements.name.value=e.name||"",i.elements.summary.value=e.summary||"",i.elements.creditSuffix.value=e.creditSuffix||"")}function y(){const e=document.getElementById("hub-content");e&&(K(),U(),e.innerHTML=$?Ke():w?Qe():c?We():O(),et(e),$&&A(),!$&&!w&&!c&&q())}function et(e){e.querySelector("#hub-back-button")?.addEventListener("click",()=>{if(g){g=null,$=!1,C(),y();return}if(f){f=null,w=!1,y();return}$||w||window.location.hash==="#hub"?(c=null,$=!1,w=!1,y()):window.location.hash="#hub"}),e.querySelector("#hub-apply-theme")?.addEventListener("click",()=>{it()}),e.querySelector("#hub-add-picker")?.addEventListener("click",a=>{const s=_().find(o=>o.id===c?.id);if(!s)return;const n=a.currentTarget;se(s.id)?(Be(s.id),n.textContent="+ Picker\u306B\u8FFD\u52A0"):(Pe(s.id),n.textContent=r("hub.picker_remove"))}),e.querySelector("#hub-share")?.addEventListener("click",async()=>{const a=c?.type==="theme",s=a?H().find(o=>o.id===c?.id):_().find(o=>o.id===c?.id);if(!s)return;const n=`${window.location.origin}${window.location.pathname}#hub/${a?"themes":"emojis"}/${s.id}`;await ee(n),L(r("share.copied"))}),e.querySelector("#hub-report")?.addEventListener("click",()=>{const a=c?.type==="theme",s=a?H().find(n=>n.id===c?.id):_().find(n=>n.id===c?.id);s&&Re({targetKind:a?"hub_theme":"hub_emoji_set",targetId:s.id,targetLabel:r(a?"hub.this_theme":"hub.this_set")})}),e.querySelector("#hub-edit-set")?.addEventListener("click",()=>{const a=_().find(s=>s.id===c?.id);a&&Xe(a)}),e.querySelector("#hub-edit-theme")?.addEventListener("click",()=>{const a=H().find(s=>s.id===c?.id);a&&Ye(a)}),e.querySelector("#hub-download-package")?.addEventListener("click",async a=>{const s=_().find(d=>d.id===c?.id);if(!s)return;const n=a.currentTarget,o=n.innerHTML;n.disabled=!0,n.innerHTML='<div class="spinner"></div>';try{await bt(s)}finally{n.disabled=!1,n.innerHTML=o}}),$&&ot(e),w&&ut(e);const i=e.querySelector("#hub-search-input");if(i){let a=null;i.addEventListener("input",()=>{clearTimeout(a),a=setTimeout(()=>{M=i.value,q()},200)})}e.querySelector("#hub-publish-button")?.addEventListener("click",()=>{if(!j())return void Z();m==="emoji"?(C(),g=null,c=null,$=!0,y()):(c=null,f=null,w=!0,y())}),e.querySelectorAll("[data-hub-tab]").forEach(a=>{a.addEventListener("click",()=>{if(a.dataset.hubTab===m){window.scrollTo({top:0,behavior:"smooth"}),Q();return}m=a.dataset.hubTab,c=null,m==="theme"&&b==="my"&&x==="pocketed"&&(x="my"),De(e),J(e),q()})});const t=e.querySelector(".hub-sort-tabs");if(t){t.querySelectorAll("[data-hub-sort]").forEach(s=>{s.addEventListener("click",n=>{s.dataset.hubSort===b&&(n.stopPropagation(),window.scrollTo({top:0,behavior:"smooth"}),Q())})}),R=ye({container:t,tabSelector:".tab-button",contentContainer:e.querySelector("#hub-cards"),getTabKey:s=>s.dataset.hubSort,groupId:"hub-sort-tabs",onRefresh:Q,onTabChange:s=>{s!=="recommended"&&s!=="popular"&&s!=="latest"&&s!=="my"||(b=s,J(e),q())}});const a=t.querySelector('[data-hub-sort="my"]');a&&ze(a,e)}e.dataset.hubDelegated!=="1"&&(e.dataset.hubDelegated="1",e.addEventListener("click",a=>{const s=a.target.closest("[data-like]");if(s){a.stopPropagation(),tt(s);return}const n=a.target.closest("[data-copy]");if(n){ee(n.dataset.copy).then(()=>L(r("common.copied")));return}const o=a.target.closest("[data-open]");if(o){const[d,u]=o.dataset.open.split(":");window.location.hash=d==="emoji"?`#hub/emojis/${encodeURIComponent(u)}`:`#hub/themes/${encodeURIComponent(u)}`}}))}async function tt(e){if(!j())return void Z();const[i,t]=e.dataset.like.split(":");try{const a=i==="emoji"?await _e(t):await He(t);if(a)for(const s of k.values()){const n=s.findIndex(o=>o.id===t);n>=0&&(s[n]=a)}c?y():z()}catch{}}async function it(){const e=j();if(!e)return void Z();const i=H().find(t=>t.id===c?.id);if(i)try{const t=await globalThis.NyaitterClientInstance.users.updateProfile({settings:{color_theme:"custom",custom_colors:{...i.colors}}}),a={...e,...t&&typeof t=="object"?t:{},settings:{...e.settings||{},...t?.settings||{},color_theme:"custom",custom_colors:{...i.colors}}};ve(a),ge(a),$e(a.settings),L(r("hub.theme_applied"))}catch(t){L(t?.message||r("common.error"))}}function de(){const e=j();return`
        <label>${r("hub.form.creator")}
            <span style="display: flex; align-items: center; gap: 0.4rem;">
                <span style="color: var(--secondary-text-color); white-space: nowrap;">@${l(e?.name||"")}, </span>
                <input type="text" class="nui-input" name="creditSuffix" maxlength="100" style="flex: 1;">
            </span>
        </label>`}function at(e){return new Promise((i,t)=>{const a=new FileReader;a.onload=()=>i(String(a.result).split(",")[1]||""),a.onerror=t,a.readAsDataURL(e)})}function st(e){return new Promise((i,t)=>{const a=new FileReader;a.onload=()=>i(String(a.result)||""),a.onerror=t,a.readAsDataURL(e)})}const be=["svg","png","jpg","jpeg","gif","webp"],nt={svg:"image/svg+xml",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",gif:"image/gif",webp:"image/webp"};function F(e){const i=/\.([A-Za-z0-9]{1,10})$/.exec(String(e||"")),t=i?i[1].toLowerCase():"";return be.includes(t)?t:""}function C(){p=[]}function me(e,i,t,a){const s={blob:e,fileName:i,id:t||"",name:a||t||"",previewUrl:""};p.push(s),st(e).then(n=>{s.previewUrl=n,p.includes(s)&&A()}).catch(()=>{})}function A(){const e=document.getElementById("hub-publish-rows");if(!e)return;const i=document.getElementById("hub-publish-header");i&&(i.hidden=p.length===0),e.innerHTML=p.map((t,a)=>`
        <div class="hub-form-file-row nui-list-item" data-nui="list-item" data-row-index="${a}">
            <img ${t.previewUrl?`src="${t.previewUrl}"`:""} alt="">
            <input type="text" class="nui-input" data-emoji-id value="${l(t.id)}" maxlength="40" aria-label="${r("hub.form.emoji_id")}">
            <input type="text" class="nui-input" data-emoji-name value="${l(t.name)}" maxlength="50" aria-label="${r("hub.form.name")}">
            <button type="button" class="hub-row-button" data-move="-1" ${a===0?"disabled":""} aria-label="${r("settings.menu.up")}">\u2191</button>
            <button type="button" class="hub-row-button" data-move="1" ${a===p.length-1?"disabled":""} aria-label="${r("settings.menu.down")}">\u2193</button>
            <button type="button" class="hub-row-button" data-remove aria-label="${r("post.delete")}">${v.trash}</button>
        </div>`).join(""),e.querySelectorAll(".hub-form-file-row").forEach(t=>{const a=Number(t.dataset.rowIndex);t.querySelector("[data-emoji-id]")?.addEventListener("input",s=>{p[a].id=s.target.value}),t.querySelector("[data-emoji-name]")?.addEventListener("input",s=>{p[a].name=s.target.value}),t.querySelectorAll("[data-move]").forEach(s=>{s.addEventListener("click",()=>{const n=a+Number(s.dataset.move);n<0||n>=p.length||([p[a],p[n]]=[p[n],p[a]],A())})}),t.querySelector("[data-remove]")?.addEventListener("click",()=>{p.splice(a,1),A()})})}function S(e){const i=document.getElementById("hub-publish-error");i&&(i.textContent=e||"",i.classList.toggle("hidden",!e))}async function rt(e){const i=await Ne(e),t=u=>String(u).split("/").pop()||"",a=i.find(u=>t(u.name).toLowerCase()==="list.json");let s=null;if(a)try{const u=JSON.parse(new TextDecoder().decode(a.data));Array.isArray(u)&&(s=u)}catch{}const n=i.filter(u=>F(t(u.name))),o=new Set,d=[];if(s)for(const u of s){const h=String(u?.id||""),T=n.find(E=>!o.has(E)&&t(E.name).replace(/\.[A-Za-z0-9]{1,10}$/,"")===h);T&&(o.add(T),d.push({entry:T,id:h,name:String(u?.name||h)}))}for(const u of n){if(o.has(u))continue;const h=t(u.name).replace(/\.[A-Za-z0-9]{1,10}$/,"");d.push({entry:u,id:h,name:h})}for(const{entry:u,id:h,name:T}of d){const E=t(u.name);me(new Blob([u.data],{type:nt[F(E)]||"application/octet-stream"}),E,h,T)}}function ot(e){const i=e.querySelector("#hub-publish-files");e.querySelector("#hub-publish-upload")?.addEventListener("click",()=>i?.click()),i?.addEventListener("change",async()=>{const s=[...i.files||[]];i.value="",S("");for(const n of s)try{if(/\.zip$/i.test(n.name)||n.type==="application/zip")await rt(n);else if(F(n.name)||n.type.startsWith("image/")){const o=n.name.replace(/\.[A-Za-z0-9]{1,10}$/,"");me(n,n.name,o,o)}}catch(o){S(o?.message||r("common.error"))}A()});const t=e.querySelector("#hub-delete-set");t?.addEventListener("click",async()=>{if(!g||!await X(r("hub.delete_confirm")))return;const s=g,n=t.innerHTML;t.disabled=!0,t.innerHTML='<div class="spinner"></div>';try{await qe(s),k.clear(),C(),g=null,$=!1,c=null,y()}catch(o){S(o?.message||r("common.error")),t.disabled=!1,t.innerHTML=n}});const a=e.querySelector("#hub-publish-form");a?.addEventListener("submit",s=>{s.preventDefault(),dt(a)})}function ut(e){const i=e.querySelector("#hub-delete-theme");i?.addEventListener("click",async()=>{if(!f||!await X(r("hub.theme_delete_confirm")))return;const a=f,s=i.innerHTML;i.disabled=!0,i.innerHTML='<div class="spinner"></div>';try{await Ae(a),k.clear(),f=null,w=!1,c=null,y()}catch(n){S(n?.message||r("common.error")),i.disabled=!1,i.innerHTML=s}});const t=e.querySelector("#hub-theme-publish-form");t?.addEventListener("submit",a=>{a.preventDefault(),lt(t)})}async function lt(e){S("");const i=e.querySelector('button[type="submit"]'),t=i?.innerHTML;i&&(i.disabled=!0,i.innerHTML='<div class="spinner"></div>');try{const a={};for(const[n]of P)a[n]=e.elements[`color_${n}`].value;const s={name:e.elements.name.value.trim(),summary:e.elements.summary.value.trim(),creditSuffix:e.elements.creditSuffix.value.trim(),colors:a};if(f){const n=f,o=await Ce(n,s);k.clear(),f=null,w=!1,c={type:"theme",id:o?.id||n},y(),L(r("hub.updated"));return}await Ie(s),k.clear(),w=!1,b="latest",y(),L(r("hub.uploaded"))}catch(a){S(a?.message||r("common.error")),i&&(i.disabled=!1,i.innerHTML=t)}}function ct(){const e="abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",i=new Uint8Array(16);return crypto.getRandomValues(i),[...i].map(t=>e[t%e.length]).join("")}async function dt(e){if(p.length===0)return S(r("hub.form.file_required"));if(p.some(a=>!a.id.trim()))return S(r("common.error"));S("");const i=e.querySelector('button[type="submit"]'),t=i?.innerHTML;i&&(i.disabled=!0,i.innerHTML='<div class="spinner"></div>');try{const a=[];for(const d of p){const u=d.id.trim();if(d.existing&&!d.blob){a.push({id:u,name:d.name.trim()||u});continue}const h=F(d.fileName)==="svg"||d.blob.type==="image/svg+xml",T=await at(d.blob),E=await globalThis.NyaitterClientInstance.request("POST","/uploads",{body:{file:T,fileName:d.fileName,contentType:h?"image/svg+xml":d.blob.type||"application/octet-stream"}}),W=E?.key||E?.id;if(!W)throw new Error(r("common.error"));a.push({id:u,name:d.name.trim()||u,key:W,format:h?"svg":"webp"})}const s={name:e.elements.name.value.trim(),summary:e.elements.summary.value.trim(),creditSuffix:e.elements.creditSuffix.value.trim(),emojis:a};if(g){const d=g,u=await Me(d,s);k.clear(),C(),g=null,$=!1,c={type:"emoji",id:u?.id||d},y(),L(r("hub.updated"));return}let n=null,o=null;for(let d=0;d<5&&!n;d+=1)try{n=await xe({...s,id:ct()})}catch(u){if(o=u,u?.status!==409)throw u}if(!n)throw o||new Error(r("common.error"));k.clear(),C(),$=!1,b="latest",y(),L(r("hub.uploaded"))}catch(a){S(a?.message||r("common.error")),i&&(i.disabled=!1,i.innerHTML=t)}}async function bt(e){try{const i=[],t=[];for(const o of e.emojis||[]){const d=await fetch(I(e.id,o.id));if(!d.ok)throw new Error(r("common.error"));const u=new Uint8Array(await d.arrayBuffer()),h=be.includes(o.format)?o.format:"svg";i.push({name:`${o.id}.${h}`,data:u}),t.push({id:o.id,name:o.name||o.id})}i.push({name:"list.json",data:JSON.stringify(t,null,2)});const a=await Ue(i),s=URL.createObjectURL(a),n=document.createElement("a");n.href=s,n.download=`${e.id}.zip`,document.body.appendChild(n),n.click(),n.remove(),setTimeout(()=>URL.revokeObjectURL(s),1e3)}catch(i){L(i?.message||r("common.error"))}}async function Et(e={},i=null){he.pageHeaderMain.innerHTML="",pe("hub-screen",i),fe()?.addCleanup(K);const t=e.hubKind==="emojis"&&e.hubId?{type:"emoji",id:e.hubId}:e.hubKind==="themes"&&e.hubId?{type:"theme",id:e.hubId}:null;if(t&&(m=t.type),c=null,$=!1,w=!1,g=null,f=null,t){K();const a=document.getElementById("hub-content");a&&(a.innerHTML='<div class="spinner"></div>'),Y(!1),t.type==="emoji"?_().some(n=>n.id===t.id)||await ie([t.id]).catch(()=>[]):H().some(n=>n.id===t.id)||await ke(t.id).catch(()=>null),c=(t.type==="emoji"?_().some(n=>n.id===t.id):H().some(n=>n.id===t.id))?t:null}y(),Y(!1)}export{Et as showHubScreen};
