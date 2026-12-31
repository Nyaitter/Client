import{f as Ne,g as ee,l as Ue,n as Re,p as De}from"./chunk.KSMPDQEF.js";import{a as fe}from"./chunk.5YTJSSIV.js";import{a as ve,b as Y,c as ye,d as ge,e as $e,f as we,g as ke,h as j,j as Se,k as Te,l as _e,m as Ee,n as Le,o as je,p as xe,q as He,r as qe,u as Ie,v as Ce,w as R,x as Me,y as Ae}from"./chunk.KDIA7BKT.js";import"./chunk.IBOMT3PF.js";import{c as Pe,g as Be}from"./chunk.JXBXALJI.js";import"./chunk.2MPO32VV.js";import"./chunk.MBP3BMK2.js";import"./chunk.F4ZZMEP5.js";import"./chunk.UWXVLPIZ.js";import{a as pe}from"./chunk.6W6LU2KT.js";import"./chunk.Q5TIWJHK.js";import"./chunk.6HKSLBRM.js";import"./chunk.NWTCKXIH.js";import"./chunk.NTSQDWEL.js";import"./chunk.OSJABRJW.js";import"./chunk.RCXWOHV3.js";import"./chunk.YMIJXFGF.js";import{d as ce,e as de}from"./chunk.VVIN4JMR.js";import"./chunk.OVQIONLZ.js";import"./chunk.OKPA4XI2.js";import"./chunk.55VQBDUZ.js";import{h as A,i as he}from"./chunk.XLX6K2HD.js";import"./chunk.INE6HVIZ.js";import"./chunk.KCGIZ47B.js";import{X as ze}from"./chunk.3R6RP4OU.js";import{C as x,D as P,L as u,M as D,S as ae,t as X,x as Oe,z as te}from"./chunk.JJBTBFES.js";import{b as Fe}from"./chunk.WLVHUL4T.js";import"./chunk.HVVGSIT2.js";import{a as M,e as be,f as q,h as me}from"./chunk.BIH5Y7CD.js";import"./chunk.DFZUERM2.js";import{a as le,b as ue}from"./chunk.OU6OOG7I.js";import"./chunk.3UBBDBPF.js";import"./chunk.YD6VWIJH.js";import"./chunk.HABZBCDR.js";import{c as g}from"./chunk.CU65YFP4.js";import"./chunk.5F6Y4CL5.js";import{a as E,b as re}from"./chunk.WCGC2MRJ.js";import"./chunk.33FAJ2W7.js";import{b as o}from"./chunk.GUJJLBMJ.js";var Ye=async(...e)=>(await import("./adminScreen.NH5KV5L7.js")).openReportModal(...e),W=[["primary_color","settings.color.primary"],["primary_hover_color","settings.color.primary_hover"],["light_primary_color","settings.color.light_primary"],["dark_light_primary_color","settings.color.dark_light_primary"],["light_background_color","settings.color.light_background"],["light_surface_color","settings.color.light_surface"],["dark_background_color","settings.color.dark_background"],["dark_surface_color","settings.color.dark_surface"]],h="emoji",m="recommended",H="my",B="",k=new Map,et=20;function Ft(){k.clear()}var z=!1,ie=0,c=null,S=!1,L=!1,_=null,y=null,w=null,f=[],Z=null;function oe(){Z?.destroy(),Z=null}function tt(e){e.querySelectorAll("[data-hub-tab]").forEach(i=>{let t=i.dataset.hubTab===h;i.classList.toggle("active",t),i.classList.toggle("is-active",t),i.setAttribute("aria-selected",t?"true":"false")})}function se(e){e.querySelectorAll("[data-hub-sort]").forEach(i=>{let t=i.dataset.hubSort===m;i.classList.toggle("active",t),i.classList.toggle("is-active",t),i.setAttribute("aria-selected",t?"true":"false")})}function O(){document.querySelector(".hub-my-mode-menu")?.remove()}function Ve(e,i){O();let t=document.createElement("div");t.className="group-timeline-mode-menu hub-my-mode-menu";let a=[{value:"my",label:o("hub.sort.my"),icon:"profile_outline"},...h==="emoji"?[{value:"pocketed",label:o("hub.sort.pocketed"),icon:"pocket"}]:[],{value:"liked",label:o("hub.sort.liked"),icon:"likes_outline"}];t.innerHTML=a.map(n=>`<button type="button" class="${n.value===H?"active":""}" data-hub-my-mode="${n.value}"><span class="menu-item-icon" aria-hidden="true">${g[n.icon]}</span><span class="menu-item-label">${n.label}</span></button>`).join(""),document.body.appendChild(t),fe(t,e,{placement:"bottom-start",gap:6}),t.querySelectorAll("[data-hub-my-mode]").forEach(n=>n.addEventListener("click",()=>{H=n.dataset.hubMyMode,O(),m!=="my"&&(m="my",Z?.switchTab("my",!1),se(i)),C()})),setTimeout(()=>document.addEventListener("click",O,{once:!0}),0)}function at(e,i){let t=null,a=!1,n=!1,s=()=>{t&&window.clearTimeout(t),t=null};e.addEventListener("contextmenu",r=>{r.preventDefault(),s(),a&&(n=!0),Ve(e,i)}),e.addEventListener("touchstart",()=>{a=!0,t=window.setTimeout(()=>{n=!0,Ve(e,i)},600)},{passive:!0}),["touchend","touchcancel"].forEach(r=>e.addEventListener(r,()=>{a=!1,s(),n&&window.setTimeout(()=>{n=!1},500)},{passive:!0})),e.addEventListener("touchmove",s,{passive:!0}),e.addEventListener("click",r=>{n&&(n=!1,r.preventDefault(),r.stopPropagation())},!0)}function it(e){let i=new Date(e),t=a=>String(a).padStart(2,"0");return`${i.getFullYear()}/${t(i.getMonth()+1)}/${t(i.getDate())}`}function nt(e){let i=`@${e.owner?.name||""}`;return e.creditSuffix?`${i}, ${e.creditSuffix}`:i}function K(e,i=!1){return`
        <div class="hub-card-meta">
            <span class="hub-card-meta-item">${i?`${g.profile_outline}<span><a class="hub-creator-link" href="#profile/${u(String(e.owner?.id??""))}">@${u(e.owner?.name||"")}</a>${e.creditSuffix?`<span>, ${u(e.creditSuffix)}</span>`:""}</span>`:`${g.profile_outline}<span>${u(nt(e))}</span>`}</span>
            <span class="hub-card-meta-item">${g.clock}<span>${it(e.createdAt)}</span></span>
            <span class="hub-card-meta-item">#${u(e.id)}</span>
        </div>`}function G(e,i){return`
        <button type="button" class="hub-like-button ${e.liked?"liked":""}" data-like="${i}:${u(e.id)}" aria-label="${o("nav.likes")}">
            ${g.likes}<span>${u(String(e.likes??0))}</span>
        </button>`}function ot(e){let i=[0,1,2].map(t=>{let a=e.emojis?.[t];return`<div class="hub-card-mosaic-cell">${a?`<img src="${u(M(e.id,a.id))}" alt="${u(a.name||a.id)}"${D(a.format)} loading="lazy">`:""}</div>`}).join("");return`
        <article class="hub-card" data-open="emoji:${u(e.id)}" tabindex="0" role="button">
            <div class="hub-card-mosaic">${i}</div>
            <h3 class="hub-card-name">${u(e.name)}</h3>
            ${e.summary?`<p class="hub-card-summary">${u(e.summary)}</p>`:""}
            ${K(e)}
            <div class="hub-card-footer">${G(e,"emoji")}</div>
        </article>`}function Ke(e,i=!1,t=null){let a=t||A("custom",e||{});return`
        <div class="hub-theme-preview" ${i?'style="height:100%"':""}>
            <div class="hub-theme-preview-bar" style="background:${u(a.primary_color)}"></div>
            <div class="hub-theme-preview-body" style="background:${u(a.light_background_color)}">
                <span class="hub-theme-preview-post" style="background:${u(a.primary_color)}; width:64px; height:26px; border-radius:9999px;"></span>
                <span style="background:${u(a.light_surface_color)}; width:76.8px; height:20.8px; border-radius:4.8px; margin-left:6.4px;"></span>
            </div>
        </div>`}function st(e){let i=A("custom",e.colors||{});return`
        <article class="hub-card" data-open="theme:${u(e.id)}" tabindex="0" role="button">
            <div class="hub-card-mosaic">
                <div class="hub-card-mosaic-cell hub-theme-cell" style="grid-column: span 2; grid-row: span 2;">${Ke(e.colors,!1,i)}</div>
            </div>
            <h3 class="hub-card-name">${u(e.name)}</h3>
            ${e.summary?`<p class="hub-card-summary">${u(e.summary)}</p>`:""}
            ${K(e)}
            <div class="hub-card-footer" style="justify-content: space-between;">
                <span class="hub-theme-swatches">${W.slice(0,4).map(([t])=>`<span style="background:${u(i[t])}"></span>`).join("")}</span>
                ${G(e,"theme")}
            </div>
        </article>`}function Ge(){let e=`${h}|${m}|${B}|${E()?.id??""}`;return m==="my"&&(e+=`|${H}`,H==="pocketed"&&(e+=`|${Ce().join(",")}`)),e}async function rt(){if(m==="my"){if(H==="pocketed")return h!=="emoji"||!E()?[]:ke({query:B});if(!E())return[];let n=B.trim();return H==="liked"?h==="emoji"?$e({query:n}):we({query:n}):h==="emoji"?ye({query:n}):ge({query:n})}let e={sort:m},i=B.trim();i&&(e.q=i);let t=E()?.id??null,a=h==="emoji"?await Y(n=>globalThis.NyaitterClientInstance.hub.listEmojiSets(n),e,"sets"):await Y(n=>globalThis.NyaitterClientInstance.hub.listThemes(n),e,"themes");return h==="emoji"?me(a,t):Se(a,t),a}async function C({force:e=!1}={}){m==="my"&&H==="pocketed"&&await Ie();let i=Ge(),t=++ie;if(!e&&k.has(i)){z=!1,F();return}z=!0,F();try{let a=await rt();if(t!==ie)return;for(k.set(i,a);k.size>et;)k.delete(k.keys().next().value)}catch{if(t!==ie)return}z=!1,F()}function ne(){return C({force:!0})}typeof window<"u"&&window.addEventListener("nyaitter:pocket-changed",()=>{if(!document.getElementById("hub-content"))return;let e=document.getElementById("hub-add-picker");e&&c?.type==="emoji"&&(e.textContent=R(c.id)?o("hub.picker_remove"):o("hub.picker_add")),!c&&!S&&!L&&m==="my"&&H==="pocketed"&&C()});function Je(){if(z)return'<div class="spinner"></div>';let e=k.get(Ge())||[];return e.length===0?`<p class="hub-empty">${o("hub.empty")}</p>`:e.map(h==="emoji"?ot:st).join("")}function F(){let e=document.getElementById("hub-cards");e&&(e.innerHTML=Je())}function V(){return`
    <div class="hub-container hub-catalog">
        <div class="hub-title-row">
            <h1 class="hub-title">NyaitterHub</h1>
            <p class="hub-tagline">${o("hub.tagline")}</p>
        </div>
        <div class="hub-tabs nui-tabs" role="tablist" data-nui="tabs">
            <button type="button" class="tab-button nui-tab ${h==="emoji"?"active is-active":""}" data-hub-tab="emoji" role="tab" aria-selected="${h==="emoji"}">${o("hub.tab.emoji")}</button>
            <button type="button" class="tab-button nui-tab ${h==="theme"?"active is-active":""}" data-hub-tab="theme" role="tab" aria-selected="${h==="theme"}">${o("hub.tab.theme")}</button>
        </div>
        <button type="button" class="nui-button hub-publish-button" id="hub-publish-button">+ \u30B3\u30F3\u30C6\u30F3\u30C4\u3092\u516C\u958B</button>
        <div class="hub-sort-tabs nui-tabs" id="hub-sort-tabs" role="tablist" data-nui="tabs">
            <button type="button" class="tab-button nui-tab ${m==="recommended"?"active is-active":""}" data-hub-sort="recommended" role="tab" aria-selected="${m==="recommended"}">${o("hub.sort.recommended")}</button>
            <button type="button" class="tab-button nui-tab ${m==="popular"?"active is-active":""}" data-hub-sort="popular" role="tab" aria-selected="${m==="popular"}">${o("hub.sort.popular")}</button>
            <button type="button" class="tab-button nui-tab ${m==="latest"?"active is-active":""}" data-hub-sort="latest" role="tab" aria-selected="${m==="latest"}">${o("hub.sort.latest")}</button>
            <button type="button" class="tab-button nui-tab ${m==="my"?"active is-active":""}" data-hub-sort="my" role="tab" aria-selected="${m==="my"}">${o("hub.sort.my")}</button>
        </div>
        <div class="hub-list-scroll">
            <div class="hub-search">
                ${g.search}
                <input type="search" id="hub-search-input" placeholder="${o("nav.search_placeholder")}" value="${u(B)}" aria-label="${o("nav.search_placeholder")}">
            </div>
            <div class="hub-cards" id="hub-cards">${Je()}</div>
        </div>
    </div>`}function lt(){return`
    <div class="hub-container hub-form-view">
        <div class="hub-detail-header">
            <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${o("common.back")}">${g.back}</button>
        </div>
        <h1 class="hub-title" style="font-size: 1.5rem;">${_?o("post.edit"):o("hub.form.emoji_title")}</h1>
        <form class="hub-form" id="hub-publish-form" style="margin-top: 1rem;">
            <label>${o("hub.form.name")}
                <input type="text" class="nui-input" name="name" maxlength="50" required>
            </label>
            <label>${o("hub.form.summary")}
                <textarea class="nui-input" name="summary" rows="2" maxlength="200"></textarea>
            </label>
            ${We()}
            <div class="hub-form-upload">
                <label>${o("hub.form.files")}</label>
                <input type="file" id="hub-publish-files" class="hidden" accept=".svg,.png,.jpg,.jpeg,.gif,.webp,.zip,image/*,application/zip" multiple>
                <button type="button" class="nui-button" id="hub-publish-upload">+ \u30A2\u30C3\u30D7\u30ED\u30FC\u30C9</button>
            </div>
            <div class="hub-form-files">
                <div class="hub-form-file-header" id="hub-publish-header" hidden>
                    <span class="hub-file-header-cell hub-file-header-preview" role="img" title="${o("hub.form.files")}" aria-label="${o("hub.form.files")}">${g.emoji}</span>
                    <span class="hub-file-header-cell hub-file-header-field" role="img" title="${o("hub.form.emoji_id")}" aria-label="${o("hub.form.emoji_id")}">${g.code}</span>
                    <span class="hub-file-header-cell hub-file-header-field" role="img" title="${o("hub.form.name")}" aria-label="${o("hub.form.name")}">${g.edit}</span>
                    <span class="hub-file-header-cell hub-file-header-button"></span>
                    <span class="hub-file-header-cell hub-file-header-button"></span>
                    <span class="hub-file-header-cell hub-file-header-button"></span>
                </div>
                <div class="hub-form-file-list nui-list" id="hub-publish-rows"></div>
            </div>
            <p class="hub-form-error hidden" id="hub-publish-error" role="alert"></p>
            <button type="submit" class="settings-primary-button nui-button">${_?o("common.save"):o("hub.form.submit")}</button>
            ${_?`<button type="button" class="nui-button-danger" data-nui="button-danger" id="hub-delete-set">${o("post.delete")}</button>`:""}
        </form>
    </div>`}function ut(){let e=E()?.settings||{};return A(e.color_theme,e.custom_colors)}function ct(){let e=y?j().find(t=>t.id===y):null,i=e?A("custom",e.colors):ut();return`
    <div class="hub-container hub-form-view">
        <div class="hub-detail-header">
            <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${o("common.back")}">${g.back}</button>
        </div>
        <h1 class="hub-title" style="font-size: 1.5rem;">${y?o("post.edit"):o("hub.form.theme_title")}</h1>
        <form class="hub-form" id="hub-theme-publish-form" style="margin-top: 1rem;">
            <label>${o("hub.form.name")}
                <input type="text" class="nui-input" name="name" maxlength="50" required>
            </label>
            <label>${o("hub.form.summary")}
                <textarea class="nui-input" name="summary" rows="2" maxlength="200"></textarea>
            </label>
            ${We()}
            <div class="hub-color-inputs">
                ${W.map(([t,a])=>`
                    <label><input type="color" name="color_${t}" value="${i[t]}"><span>${o(a)}</span></label>`).join("")}
            </div>
            <div class="hub-advanced-theme">
                <label>${o("hub.form.advanced_theme")}
                    <select class="nui-input" id="hub-advanced-source">
                        <option value="none">${o("hub.form.advanced_none")}</option>
                        ${e?.advancedTheme?`<option value="keep">${o("hub.form.advanced_keep")}: ${u(e.advancedTheme.title||"")}</option>`:""}
                        <option value="file">${o("hub.form.advanced_file")}</option>
                        <option value="mine">${o("hub.form.advanced_mine")}</option>
                    </select>
                </label>
                <input type="file" id="hub-advanced-file" accept=".nyth,application/json" class="hidden">
                <div class="hub-advanced-file-pick" id="hub-advanced-file-pick" hidden>
                    <button type="button" class="nui-button-secondary" id="hub-advanced-file-button">${o("hub.form.advanced_file_select")}</button>
                    <span class="hub-advanced-file-name" id="hub-advanced-file-name"></span>
                </div>
                <select class="nui-input" id="hub-advanced-mine" hidden></select>
            </div>
            <p class="hub-form-error hidden" id="hub-publish-error" role="alert"></p>
            <button type="submit" class="settings-primary-button nui-button">${y?o("common.save"):o("hub.form.submit")}</button>
            ${y?`<button type="button" class="nui-button-danger" data-nui="button-danger" id="hub-delete-theme">${o("post.delete")}</button>`:""}
        </form>
    </div>`}function dt(){if(c?.type==="emoji"){let e=q().find(t=>t.id===c.id);if(!e)return c=null,V();let i=[0,1,2].map(t=>{let a=e.emojis?.[t];return`<div class="hub-card-mosaic-cell">${a?`<img src="${u(M(e.id,a.id))}" alt="${u(a.name||a.id)}"${D(a.format)}>`:""}</div>`}).join("");return`
        <div class="hub-container hub-set-detail">
            <div class="hub-detail-header">
                <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${o("common.back")}">${g.back}</button>
            </div>
            <div class="hub-detail-actions">
                <button type="button" class="nui-button" id="hub-add-picker">${R(e.id)?o("hub.picker_remove"):o("hub.picker_add")}</button>
                <button type="button" class="nui-button-secondary" id="hub-download-package">\u30D1\u30C3\u30B1\u30FC\u30B8\u3092\u30C0\u30A6\u30F3\u30ED\u30FC\u30C9</button>
                <div class="hub-detail-actions-row">
                    <button type="button" class="nui-button-secondary" id="hub-share">${o("hub.share")}</button>
                    <button type="button" class="nui-button-secondary" id="hub-report">${o("hub.report")}</button>
                </div>
                ${Ze(e)?`<button type="button" class="nui-button-secondary" id="hub-edit-set">${o("post.edit")}</button>`:""}
            </div>
            <div class="hub-card-mosaic hub-detail-mosaic">${i}</div>
            <h1 class="hub-title" style="font-size: 1.5rem;">${u(e.name)}</h1>
            ${e.summary?`<p class="hub-card-summary" style="display:block;">${u(e.summary)}</p>`:""}
            ${K(e,!0)}
            <div class="hub-card-footer">${G(e,"emoji")}</div>
            <div class="hub-emoji-grid">
                ${(e.emojis||[]).map(t=>`
                    <button type="button" class="hub-emoji-cell" data-copy="_${u(e.id)}:${u(t.id)}_">
                        <img src="${u(M(e.id,t.id))}" alt="${u(t.name||t.id)}"${D(t.format)}>
                        <code>_${u(e.id)}:${u(t.id)}_</code>
                    </button>`).join("")}
            </div>
        </div>`}if(c?.type==="theme"){let e=j().find(t=>t.id===c.id);if(!e)return c=null,V();let i=A("custom",e.colors||{});return`
        <div class="hub-container hub-theme-detail">
            <div class="hub-detail-header">
                <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${o("common.back")}">${g.back}</button>
            </div>
            <div class="hub-detail-actions">
                <button type="button" class="nui-button" id="hub-apply-theme">${o("hub.use_theme")}</button>
                ${Ze(e)?`<button type="button" class="nui-button-secondary" id="hub-edit-theme">${o("post.edit")}</button>`:""}
                ${e.advancedTheme?`<button type="button" class="nui-button-secondary" id="hub-import-advanced">${o("hub.import_advanced")}</button>`:""}
                <div class="hub-detail-actions-row">
                    <button type="button" class="nui-button-secondary" id="hub-share">${o("hub.share")}</button>
                    <button type="button" class="nui-button-secondary" id="hub-report">${o("hub.report")}</button>
                </div>
            </div>
            <div class="hub-card-mosaic hub-detail-mosaic">
                <div class="hub-card-mosaic-cell hub-theme-cell" style="grid-column: span 2; grid-row: span 2;">${Ke(e.colors,!0,i)}</div>
            </div>
            <h1 class="hub-title" style="font-size: 1.5rem;">${u(e.name)}</h1>
            ${e.summary?`<p class="hub-card-summary" style="display:block;">${u(e.summary)}</p>`:""}
            ${K(e,!0)}
            <div class="hub-card-footer">${G(e,"theme")}</div>
            <div class="hub-theme-colors nui-list nui-list--flush">
                ${W.map(([t,a])=>`
                    <div class="hub-theme-color-row nui-list-item" data-nui="list-item">
                        <span class="hub-theme-swatches"><span style="background:${u(i[t])}"></span></span>
                        <span>${o(a)}</span>
                        <code>${u(e.colors[t])}</code>
                    </div>`).join("")}
            </div>
        </div>`}return V()}function Ze(e){let i=E()?.id;return i!=null&&String(e.owner?.id??"")===String(i)}function bt(e){_=e.id,f=(e.emojis||[]).map(t=>({blob:null,fileName:`${t.id}.${t.format||"svg"}`,id:t.id,name:t.name||t.id,previewUrl:M(e.id,t.id),existing:!0})),S=!0,$();let i=document.getElementById("hub-publish-form");i&&(i.elements.name.value=e.name||"",i.elements.summary.value=e.summary||"",i.elements.creditSuffix.value=e.creditSuffix||"")}function mt(e){y=e.id,w=e.advancedTheme||null,L=!0,$();let i=document.getElementById("hub-theme-publish-form");i&&(i.elements.name.value=e.name||"",i.elements.summary.value=e.summary||"",i.elements.creditSuffix.value=e.creditSuffix||"");let t=document.getElementById("hub-advanced-source");t&&e.advancedTheme&&(t.value="keep")}function $(){let e=document.getElementById("hub-content");e&&(oe(),O(),e.innerHTML=S?lt():L?ct():c?dt():V(),ht(e),S&&U(),!S&&!L&&!c&&C())}function ht(e){e.querySelector("#hub-back-button")?.addEventListener("click",()=>{if(_){_=null,S=!1,N(),$();return}if(y){y=null,L=!1,w=null,$();return}S||L||window.location.hash==="#hub"?(c=null,S=!1,L=!1,$()):window.location.hash="#hub"}),e.querySelector("#hub-apply-theme")?.addEventListener("click",()=>{ft()}),e.querySelector("#hub-import-advanced")?.addEventListener("click",async()=>{let a=j().find(n=>n.id===c?.id);if(a?.advancedTheme){if(!E())return void P();try{await De(a.advancedTheme),x(o("hub.advanced_imported"))}catch(n){Oe(n?.message||o("common.error"))}}}),e.querySelector("#hub-add-picker")?.addEventListener("click",a=>{let n=q().find(r=>r.id===c?.id);if(!n)return;if(!E())return void P();let s=a.currentTarget;R(n.id)?(Ae(n.id),s.textContent=o("hub.picker_add")):(Me(n.id),s.textContent=o("hub.picker_remove"))}),e.querySelector("#hub-share")?.addEventListener("click",async()=>{let a=c?.type==="theme",n=a?j().find(r=>r.id===c?.id):q().find(r=>r.id===c?.id);if(!n)return;let s=`${window.location.origin}${window.location.pathname}#hub/${a?"themes":"emojis"}/${n.id}`;await X(s),x(o("share.copied"))}),e.querySelector("#hub-report")?.addEventListener("click",()=>{let a=c?.type==="theme",n=a?j().find(s=>s.id===c?.id):q().find(s=>s.id===c?.id);n&&Ye({targetKind:a?"hub_theme":"hub_emoji_set",targetId:n.id,targetLabel:o(a?"hub.this_theme":"hub.this_set")})}),e.querySelector("#hub-edit-set")?.addEventListener("click",()=>{let a=q().find(n=>n.id===c?.id);a&&bt(a)}),e.querySelector("#hub-edit-theme")?.addEventListener("click",()=>{let a=j().find(n=>n.id===c?.id);a&&mt(a)}),e.querySelector("#hub-download-package")?.addEventListener("click",async a=>{let n=q().find(d=>d.id===c?.id);if(!n)return;let s=a.currentTarget,r=s.innerHTML;s.disabled=!0,s.innerHTML='<div class="spinner"></div>';try{await Et(n)}finally{s.disabled=!1,s.innerHTML=r}}),S&&wt(e),L&&kt(e);let i=e.querySelector("#hub-search-input");if(i){let a=null;i.addEventListener("input",()=>{clearTimeout(a),a=setTimeout(()=>{B=i.value,C()},200)})}e.querySelector("#hub-publish-button")?.addEventListener("click",()=>{if(!E())return void P();h==="emoji"?(N(),_=null,c=null,S=!0,$()):(c=null,y=null,w=null,L=!0,$())}),e.querySelectorAll("[data-hub-tab]").forEach(a=>{a.addEventListener("click",()=>{if(a.dataset.hubTab===h){e.querySelector(".hub-list-scroll")?.scrollTo({top:0,behavior:"smooth"}),ne();return}let n=["emoji","theme"],s=n.indexOf(a.dataset.hubTab)>n.indexOf(h)?1:-1;h=a.dataset.hubTab,c=null,h==="theme"&&m==="my"&&H==="pocketed"&&(H="my"),tt(e),se(e),Pe(document.getElementById("hub-cards"),s,()=>C())})});let t=e.querySelector(".hub-sort-tabs");if(t){t.querySelectorAll("[data-hub-sort]").forEach(n=>{n.addEventListener("click",s=>{n.dataset.hubSort===m&&(s.stopPropagation(),e.querySelector(".hub-list-scroll")?.scrollTo({top:0,behavior:"smooth"}),ne())})}),Z=Be({container:t,tabSelector:".tab-button",contentContainer:e.querySelector("#hub-cards"),getTabKey:n=>n.dataset.hubSort,groupId:"hub-sort-tabs",onRefresh:ne,onTabChange:n=>{n!=="recommended"&&n!=="popular"&&n!=="latest"&&n!=="my"||(m=n,se(e),C())}});let a=t.querySelector('[data-hub-sort="my"]');a&&at(a,e)}e.dataset.hubDelegated!=="1"&&(e.dataset.hubDelegated="1",e.addEventListener("click",a=>{let n=a.target.closest("[data-like]");if(n){a.stopPropagation(),pt(n);return}let s=a.target.closest("[data-copy]");if(s){X(s.dataset.copy).then(()=>x(o("common.copied")));return}let r=a.target.closest("[data-open]");if(r){let[d,l]=r.dataset.open.split(":");window.location.hash=d==="emoji"?`#hub/emojis/${encodeURIComponent(l)}`:`#hub/themes/${encodeURIComponent(l)}`}}))}async function pt(e){if(!E())return void P();let[i,t]=e.dataset.like.split(":");try{let a=i==="emoji"?await Te(t):await _e(t);if(a)for(let n of k.values()){let s=n.findIndex(r=>r.id===t);s>=0&&(n[s]=a)}c?$():F()}catch{}}async function ft(){let e=E();if(!e)return void P();let i=j().find(t=>t.id===c?.id);if(i)try{let t=await globalThis.NyaitterClientInstance.users.updateProfile({settings:{color_theme:"custom",custom_colors:{...i.colors}}}),a={...e,...t&&typeof t=="object"?t:{},settings:{...e.settings||{},...t?.settings||{},color_theme:"custom",custom_colors:{...i.colors}}};re(a),ze(a),he(a.settings),x(o("hub.theme_applied"))}catch(t){x(t?.message||o("common.error"))}}function We(){let e=E();return`
        <label>${o("hub.form.creator")}
            <span style="display: flex; align-items: center; gap: 0.4rem;">
                <span style="color: var(--secondary-text-color); white-space: nowrap;">@${u(e?.name||"")}, </span>
                <input type="text" class="nui-input" name="creditSuffix" maxlength="100" style="flex: 1;">
            </span>
        </label>`}function vt(e){return new Promise((i,t)=>{let a=new FileReader;a.onload=()=>i(String(a.result).split(",")[1]||""),a.onerror=t,a.readAsDataURL(e)})}function yt(e){return new Promise((i,t)=>{let a=new FileReader;a.onload=()=>i(String(a.result)||""),a.onerror=t,a.readAsDataURL(e)})}var Qe=["svg","png","jpg","jpeg","gif","webp"],gt={svg:"image/svg+xml",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",gif:"image/gif",webp:"image/webp"};function J(e){let i=/\.([A-Za-z0-9]{1,10})$/.exec(String(e||"")),t=i?i[1].toLowerCase():"";return Qe.includes(t)?t:""}function N(){f=[]}function Xe(e,i,t,a){let n={blob:e,fileName:i,id:t||"",name:a||t||"",previewUrl:""};f.push(n),yt(e).then(s=>{n.previewUrl=s,f.includes(n)&&U()}).catch(()=>{})}function U(){let e=document.getElementById("hub-publish-rows");if(!e)return;let i=document.getElementById("hub-publish-header");i&&(i.hidden=f.length===0),e.innerHTML=f.map((t,a)=>`
        <div class="hub-form-file-row nui-list-item" data-nui="list-item" data-row-index="${a}">
            <img ${t.previewUrl?`src="${u(t.previewUrl)}"`:""} alt="">
            <input type="text" class="nui-input" data-emoji-id value="${u(t.id)}" maxlength="40" aria-label="${o("hub.form.emoji_id")}">
            <input type="text" class="nui-input" data-emoji-name value="${u(t.name)}" maxlength="50" aria-label="${o("hub.form.name")}">
            <button type="button" class="hub-row-button" data-move="-1" ${a===0?"disabled":""} aria-label="${o("settings.menu.up")}">\u2191</button>
            <button type="button" class="hub-row-button" data-move="1" ${a===f.length-1?"disabled":""} aria-label="${o("settings.menu.down")}">\u2193</button>
            <button type="button" class="hub-row-button" data-remove aria-label="${o("post.delete")}">${g.trash}</button>
        </div>`).join(""),e.querySelectorAll(".hub-form-file-row").forEach(t=>{let a=Number(t.dataset.rowIndex);t.querySelector("[data-emoji-id]")?.addEventListener("input",n=>{f[a].id=n.target.value}),t.querySelector("[data-emoji-name]")?.addEventListener("input",n=>{f[a].name=n.target.value}),t.querySelectorAll("[data-move]").forEach(n=>{n.addEventListener("click",()=>{let s=a+Number(n.dataset.move);s<0||s>=f.length||([f[a],f[s]]=[f[s],f[a]],U())})}),t.querySelector("[data-remove]")?.addEventListener("click",()=>{f.splice(a,1),U()})})}function T(e){let i=document.getElementById("hub-publish-error");i&&(i.textContent=e||"",i.classList.toggle("hidden",!e))}async function $t(e){let i=await ue(e),t=l=>String(l).split("/").pop()||"",a=i.find(l=>t(l.name).toLowerCase()==="list.json"),n=null;if(a)try{let l=JSON.parse(new TextDecoder().decode(a.data));Array.isArray(l)&&(n=l)}catch{}let s=i.filter(l=>J(t(l.name))),r=new Set,d=[];if(n)for(let l of n){let v=String(l?.id||""),b=s.find(p=>!r.has(p)&&t(p.name).replace(/\.[A-Za-z0-9]{1,10}$/,"")===v);b&&(r.add(b),d.push({entry:b,id:v,name:String(l?.name||v)}))}for(let l of s){if(r.has(l))continue;let v=t(l.name).replace(/\.[A-Za-z0-9]{1,10}$/,"");d.push({entry:l,id:v,name:v})}for(let{entry:l,id:v,name:b}of d){let p=t(l.name);Xe(new Blob([l.data],{type:gt[J(p)]||"application/octet-stream"}),p,v,b)}}function wt(e){let i=e.querySelector("#hub-publish-files");e.querySelector("#hub-publish-upload")?.addEventListener("click",()=>i?.click()),i?.addEventListener("change",async()=>{let n=[...i.files||[]];i.value="",T("");for(let s of n)try{if(/\.zip$/i.test(s.name)||s.type==="application/zip")await $t(s);else if(J(s.name)||s.type.startsWith("image/")){let r=s.name.replace(/\.[A-Za-z0-9]{1,10}$/,"");Xe(s,s.name,r,r)}}catch(r){T(r?.message||o("common.error"))}U()});let t=e.querySelector("#hub-delete-set");t?.addEventListener("click",async()=>{if(!_||!await te(o("hub.delete_confirm")))return;let n=_,s=t.innerHTML;t.disabled=!0,t.innerHTML='<div class="spinner"></div>';try{await je(n),k.clear(),N(),_=null,S=!1,c=null,$()}catch(r){T(r?.message||o("common.error")),t.disabled=!1,t.innerHTML=s}});let a=e.querySelector("#hub-publish-form");a?.addEventListener("submit",n=>{n.preventDefault(),_t(a)})}function kt(e){let i=e.querySelector("#hub-delete-theme");i?.addEventListener("click",async()=>{if(!y||!await te(o("hub.theme_delete_confirm")))return;let l=y,v=i.innerHTML;i.disabled=!0,i.innerHTML='<div class="spinner"></div>';try{await qe(l),k.clear(),y=null,L=!1,c=null,$()}catch(b){T(b?.message||o("common.error")),i.disabled=!1,i.innerHTML=v}});let t=e.querySelector("#hub-advanced-source"),a=e.querySelector("#hub-advanced-file"),n=e.querySelector("#hub-advanced-file-pick"),s=e.querySelector("#hub-advanced-file-name"),r=e.querySelector("#hub-advanced-mine");if(t){let l=()=>{a&&(a.value=""),s&&(s.textContent="")},v=async()=>{let b=t.value;if(n&&(n.hidden=b!=="file"),r&&(r.hidden=b!=="mine"),b==="none"&&(w=null),b==="keep"&&(w=j().find(I=>I.id===y)?.advancedTheme||null),b==="mine"&&r&&r.options.length===0)try{let p=await Ue();for(let I of p.themes){let Q=document.createElement("option");Q.value=I.id,Q.textContent=I.title||"",r.appendChild(Q)}p.themes.length>0&&(r.value=p.themes[0].id,r.dispatchEvent(new Event("change")))}catch{T(o("settings.advanced_theme.load_failed"))}};t.addEventListener("change",()=>{w=null,l(),v()}),e.querySelector("#hub-advanced-file-button")?.addEventListener("click",()=>{a?.click()}),a?.addEventListener("change",async()=>{let b=a.files?.[0];if(b){s&&(s.textContent=b.name);try{let p=Ne(JSON.parse(await b.text()));w=ee(p)}catch(p){w=null,l(),T(p?.message||o("settings.advanced_theme.invalid_file"))}}}),r?.addEventListener("change",async()=>{if(r.value)try{let b=await Re(r.value);w=b?ee(b):null}catch{w=null,T(o("settings.advanced_theme.load_failed"))}})}let d=e.querySelector("#hub-theme-publish-form");d?.addEventListener("submit",l=>{l.preventDefault(),St(d)})}async function St(e){T("");let i=e.querySelector('button[type="submit"]'),t=i?.innerHTML;i&&(i.disabled=!0,i.innerHTML='<div class="spinner"></div>');try{let a={};for(let[r]of W)a[r]=e.elements[`color_${r}`].value;let n=e.querySelector("#hub-advanced-source")?.value||"none";if(n!=="none"&&!w){T(o("hub.form.advanced_not_selected"));return}let s={name:e.elements.name.value.trim(),summary:e.elements.summary.value.trim(),creditSuffix:e.elements.creditSuffix.value.trim(),colors:a,advancedTheme:n==="none"?null:w};if(y){let r=y,d=await He(r,s);k.clear(),y=null,L=!1,w=null,c={type:"theme",id:d?.id||r},$(),x(o("hub.updated"));return}await xe(s),k.clear(),L=!1,w=null,m="latest",$(),x(o("hub.uploaded"))}catch(a){T(a?.message||o("common.error")),i&&(i.disabled=!1,i.innerHTML=t)}}function Tt(){let e="abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",i=new Uint8Array(16);return crypto.getRandomValues(i),[...i].map(t=>e[t%e.length]).join("")}async function _t(e){if(f.length===0)return T(o("hub.form.file_required"));if(f.some(a=>!a.id.trim()))return T(o("common.error"));T("");let i=e.querySelector('button[type="submit"]'),t=i?.innerHTML;i&&(i.disabled=!0,i.innerHTML='<div class="spinner"></div>');try{let a=[];for(let d of f){let l=d.id.trim();if(d.existing&&!d.blob){a.push({id:l,name:d.name.trim()||l});continue}let v=J(d.fileName)==="svg"||d.blob.type==="image/svg+xml",b=await vt(d.blob),p=await globalThis.NyaitterClientInstance.uploads.upload({file:b,fileName:d.fileName,contentType:v?"image/svg+xml":d.blob.type||"application/octet-stream"}),I=p?.key||p?.id;if(!I)throw new Error(o("common.error"));a.push({id:l,name:d.name.trim()||l,key:I,format:v?"svg":"webp"})}let n={name:e.elements.name.value.trim(),summary:e.elements.summary.value.trim(),creditSuffix:e.elements.creditSuffix.value.trim(),emojis:a};if(_){let d=_,l=await Le(d,n);k.clear(),N(),_=null,S=!1,c={type:"emoji",id:l?.id||d},$(),x(o("hub.updated"));return}let s=null,r=null;for(let d=0;d<5&&!s;d+=1)try{s=await Ee({...n,id:Tt()})}catch(l){if(r=l,l?.status!==409)throw l}if(!s)throw r||new Error(o("common.error"));k.clear(),N(),S=!1,m="latest",$(),x(o("hub.uploaded"))}catch(a){T(a?.message||o("common.error")),i&&(i.disabled=!1,i.innerHTML=t)}}async function Et(e){try{let i=[],t=[];for(let r of e.emojis||[]){let d=await fetch(M(e.id,r.id));if(!d.ok)throw new Error(o("common.error"));let l=new Uint8Array(await d.arrayBuffer()),v=Qe.includes(r.format)?r.format:"svg";i.push({name:`${r.id}.${v}`,data:l}),t.push({id:r.id,name:r.name||r.id})}i.push({name:"list.json",data:JSON.stringify(t,null,2)});let a=await le(i),n=URL.createObjectURL(a),s=document.createElement("a");s.href=n,s.download=`${e.id}.zip`,document.body.appendChild(s),s.click(),s.remove(),setTimeout(()=>URL.revokeObjectURL(n),1e3)}catch(i){x(i?.message||o("common.error"))}}async function Vt(e={},i=null){await pe("advancedTheme"),Fe.pageHeaderMain.innerHTML="",ce("hub-screen",i),de()?.addCleanup(oe);let t=e.hubKind==="emojis"&&e.hubId?{type:"emoji",id:e.hubId}:e.hubKind==="themes"&&e.hubId?{type:"theme",id:e.hubId}:null;if(t&&(h=t.type),c=null,S=!1,L=!1,_=null,y=null,t){oe();let a=document.getElementById("hub-content");a&&(a.innerHTML='<div class="spinner"></div>'),ae(!1),t.type==="emoji"?q().some(s=>s.id===t.id)||await be([t.id]).catch(()=>[]):j().some(s=>s.id===t.id)||await ve(t.id).catch(()=>null),c=(t.type==="emoji"?q().some(s=>s.id===t.id):j().some(s=>s.id===t.id))?t:null}$(),ae(!1)}export{Ft as clearHubViewCache,Vt as showHubScreen};
//# sourceMappingURL=hubScreen.GMGGOIEP.js.map
