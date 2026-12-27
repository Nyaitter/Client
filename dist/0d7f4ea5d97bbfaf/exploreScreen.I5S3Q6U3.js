import{e as U,j}from"./chunk.P6VS3DMH.js";import"./chunk.SOH3TVRT.js";import"./chunk.WXVMP2Q6.js";import"./chunk.4CA4BWBT.js";import{a as P}from"./chunk.ANAKZMGS.js";import{b as $,c as R,d as q,e as B}from"./chunk.JZUBUDWO.js";import"./chunk.5626BHJG.js";import{g as N}from"./chunk.A7S6XIMS.js";import"./chunk.L3FOQ7XI.js";import"./chunk.VPORC5JR.js";import"./chunk.X7ZVAJSW.js";import"./chunk.BPURYB63.js";import{a as k}from"./chunk.ALOJGBRI.js";import"./chunk.5FMQUZ52.js";import"./chunk.MXXLLTJC.js";import"./chunk.LYLFNUVG.js";import"./chunk.VXC2BHJH.js";import"./chunk.RJUD7SNJ.js";import{c as M,e as I}from"./chunk.R74GZN6J.js";import"./chunk.GILXNJBP.js";import"./chunk.4EMFOLYA.js";import{r as L}from"./chunk.ZR2EEU5X.js";import"./chunk.EC6LACI4.js";import"./chunk.33FAJ2W7.js";import"./chunk.DQYB4OHL.js";import"./chunk.DFZUERM2.js";import"./chunk.DKOMRFFE.js";import"./chunk.6V4SUTOZ.js";import{C as b,n as D,t as x}from"./chunk.TVZTAYVX.js";import"./chunk.TTDBAAHL.js";import"./chunk.MLWUGIJF.js";import"./chunk.YD6VWIJH.js";import"./chunk.6DVUOXAJ.js";import{a as v}from"./chunk.OIJKNJBT.js";import{b as n}from"./chunk.GUJJLBMJ.js";var p="tags",z=60*1e3,G=[["tags","explore.tab_topics"],["hashtags","explore.tab_trending"],["people","explore.tab_people"]];function W(e){let s=Array.isArray(e?.trends)?e.trends:Array.isArray(e)?e:[];return{hashtags:Array.isArray(e?.hashtags)&&e.hashtags.length?e.hashtags:s.filter(a=>String(a.tag_name||"").startsWith("#")),tags:Array.isArray(e?.tags)&&e.tags.length?e.tags:s.filter(a=>!String(a.tag_name||"").startsWith("#"))}}async function O(e){K(),typeof e=="function"&&e("explore-screen");let s=I(),a=s?.signal;U(b.pageHeader,s);let i=document.getElementById("search-input"),u=i&&k(i);i?.addEventListener("keydown",t=>{if(t.key!=="Enter"||u(t))return;let o=i.value.trim();o&&(window.location.hash=`#search/${encodeURIComponent(o)}`)}),V(p);let c=document.getElementById("explore-tabs"),r=document.getElementById("explore-trends-container");if(!c||!r)return;let l=R(),h=null,C=v()?.id??null,T=!1,d=null,y=!1,m=!1,g=()=>!a?.aborted&&r.isConnected;function f(){if(!g())return;let t=p==="people";r.setAttribute("aria-labelledby",`explore-tab-${p}`),t?F(r,h,m):l?X(r,l,p):y?J(r):r.innerHTML=E()}async function S(){if(T||l||!g())return;T=!0,y=!1,f();let t=$();try{let o=await B(async()=>W(await globalThis.NyaitterClientInstance.posts.getTrendingHashtags({limit:30})));if(!g()||t!==$())return;l=o,q(o,z)}catch(o){if(!g()||t!==$())return;console.error("\u30C8\u30EC\u30F3\u30C9\u306E\u53D6\u5F97\u306B\u5931\u6557:",o),y=!0}finally{T=!1,p!=="people"&&f()}}async function _(){if(d||h||!g())return;let t=P();d=t,m=!1,f();try{let o=await t;d===t&&(h=o)}catch{d===t&&(m=!0)}finally{d===t&&(d=null,p==="people"&&f())}}function w(t){p=t;for(let o of c.querySelectorAll("button"))o.tabIndex=o.dataset.exploreTab===t?0:-1;f(),t==="people"&&!m?_():t!=="people"&&!y&&S()}let H=N({container:c,contentContainer:r,getTabKey:t=>t.dataset.exploreTab,onTabChange:w});s?.addCleanup(()=>H.destroy()),document.addEventListener("current-user-change",()=>{let t=v()?.id??null;C!==t&&(C=t,h=null,m=!1,d=null,f(),p==="people"&&_())},{signal:a}),r.addEventListener("click",t=>{let o=t.target.closest("[data-explore-action]")?.dataset.exploreAction;o==="people"&&H.switchTab("people")?.focus(),o==="search"&&i?.focus(),(o==="retry-people"||o==="retry-trends")&&(r.focus({preventScroll:!0}),o==="retry-people"?_():S())},{signal:a}),w(p)}function E(){return`<div class="spinner" role="status" aria-label="${n("common.loading")}"></div>`}function A({retry:e="",findPeople:s=!1}={}){return`<div class="explore-discovery-actions">
        ${e?`<button type="button" class="nui-button-secondary" data-explore-action="${e}">${n("common.retry")}</button>`:""}
        ${s?`<button type="button" class="nui-button-secondary" data-explore-action="people">${n("explore.find_people")}</button>`:""}
        ${v()?`<a class="nui-button-secondary" href="#groups">${n("explore.browse_groups")}</a>`:`<button type="button" class="nui-button-secondary" data-explore-action="search">${n("settings.account.search_button")}</button>`}
    </div>`}function F(e,s,a){let i=new Set,u=(s||[]).flatMap(r=>{let l=Number(r?.id);return!Number.isSafeInteger(l)||l<=0||i.has(l)?[]:(i.add(l),`<li><a class="explore-person nui-list-link" href="#profile/${l}">
            <img class="nui-avatar" alt="" width="40" height="40" loading="lazy" ${L(r)}>
            <span><strong>${x(r.name||n("post.user_fallback"))}</strong>
                <small>${x(D(r))}</small></span>
        </a></li>`)}),c=a?`<p class="explore-empty-message" role="status">${n("explore.people_load_failed")}</p>`:s===null?E():u.length?`<ul class="explore-people-list nui-list">${u.join("")}</ul>`:`<p class="explore-empty-message" role="status">${n("explore.people_empty")}</p>`;e.innerHTML=`<h2 class="trends-widget-title nui-section-title">${n("nav.recommended_users")}</h2>
        ${c}${A({retry:a?"retry-people":""})}`}function K(){b.pageHeaderMain.innerHTML=`
        <div class="header-search-bar">
            <input type="search" id="search-input" placeholder="${n("settings.account.search_button")}" aria-label="${n("settings.account.search_button")}">
            ${j()}
        </div>`}function V(e){b.exploreContent&&(b.exploreContent.innerHTML=`
        <div class="explore-tabs nui-tabs" id="explore-tabs" role="tablist" aria-label="${n("nav.explore")}">
            ${G.map(([s,a])=>{let i=s===e;return`<button type="button" id="explore-tab-${s}" role="tab" aria-selected="${i}"
                    aria-controls="explore-trends-container" tabindex="${i?0:-1}"
                    class="tab-button nui-tab${i?" active":""}" data-explore-tab="${s}">${n(a)}</button>`}).join("")}
        </div>
        <div id="explore-trends-container" class="trends-widget-container" role="tabpanel"
            tabindex="0" aria-labelledby="explore-tab-${e}">
            ${E()}
        </div>
    `)}function X(e,s,a){let i=a==="hashtags"?s.hashtags:s.tags,u=a==="hashtags"?n("explore.tab_trending"):n("explore.tab_topics"),c=a==="hashtags"?n("explore.no_trending"):n("explore.no_topics");if(!i.length){e.innerHTML=`<p class="explore-empty-message nui-empty-text" role="status">${c}</p>${A({findPeople:!0})}`;return}e.innerHTML=`
        <div class="trends-widget-title nui-section-title">${x(u)}</div>
        <div class="nui-list">
        ${i.map((r,l)=>`
            <a href="#search/${encodeURIComponent(r.tag_name)}" class="trend-item nui-list-item">
                <div class="trend-item-meta nui-list-meta"><span>${n("explore.rank",{rank:l+1})}</span></div>
                <div class="trend-item-name nui-list-title">${x(r.tag_name)}</div>
                <div class="trend-item-count nui-list-meta">${n("explore.post_count",{count:Number(r.occurrence_count)||0})}</div>
            </a>
        `).join("")}
        </div>
    `}function J(e){e&&(e.innerHTML=`<p class="explore-empty-message nui-empty-text" role="status">${n("explore.load_failed")}</p>${A({retry:"retry-trends",findPeople:!0})}`)}async function fe(e){return O(e||M)}export{fe as showExploreScreen};
//# sourceMappingURL=exploreScreen.I5S3Q6U3.js.map
