import{bindAdvancedSearch as C,renderAdvancedSearchButton as A}from"../searchScreen.js";import{DOM as g}from"../../dom.js";import{initTabGroup as E}from"../../modules/tabSwipe.js";import{getActiveScreenContext as H}from"../../screenManager.js";import{trackSearchComposition as M}from"../../utils/searchIme.js";import{t as e}from"../../modules/i18n.js";import{escapeHTML as v}from"../../utils/helpers.js";let b="tags",p=null,d=null,x=0;const L=60*1e3;function j(){p=null,d=null,x+=1}function T(t,n,s,i){const c=o=>{b=o,w(n,i,o)};if(t){const o=E({container:t,tabSelector:".tab-button",contentContainer:n,getTabKey:r=>r.dataset.exploreTab,onTabChange:c});s?.addCleanup(()=>o.destroy())}c(b)}async function K(t){S(),typeof t=="function"&&t("explore-screen");const n=H(),s=n?.signal;C(g.pageHeader,n);const i=document.getElementById("search-input"),c=i&&M(i);i?.addEventListener("keydown",l=>{if(l.key!=="Enter"||c(l))return;const u=i.value.trim();u&&(window.location.hash=`#search/${encodeURIComponent(u)}`)}),I(b);const o=document.getElementById("explore-tabs"),r=document.getElementById("explore-trends-container");if(!r)return;const m=x,f=p&&p.expiresAt>Date.now()?p.value:null;if(f){T(o,r,n,f);return}try{if(!d){const u=globalThis.NyaitterClientInstance.posts.getTrendingHashtags({limit:30}).then(a=>{const y=Array.isArray(a?.trends)?a.trends:Array.isArray(a)?a:[],_=Array.isArray(a?.hashtags)&&a.hashtags.length>0?a.hashtags:y.filter(h=>String(h.tag_name||"").startsWith("#")),$=Array.isArray(a?.tags)&&a.tags.length>0?a.tags:y.filter(h=>!String(h.tag_name||"").startsWith("#"));return{hashtags:_,tags:$}}).finally(()=>{d===u&&(d=null)});d=u}const l=await d;if(s?.aborted||m!==x)return;p={value:l,expiresAt:Date.now()+L},T(o,r,n,l)}catch(l){if(l?.name==="AbortError"||s?.aborted)return;console.error("\u30C8\u30EC\u30F3\u30C9\u306E\u53D6\u5F97\u306B\u5931\u6557:",l),k(r)}}function S(){g.pageHeaderMain.innerHTML=`
        <div class="header-search-bar">
            <input type="search" id="search-input" placeholder="${e("settings.account.search_button")}" aria-label="${e("settings.account.search_button")}">
            ${A()}
        </div>`}function I(t){g.exploreContent&&(g.exploreContent.innerHTML=`
        <div class="explore-tabs nui-tabs" id="explore-tabs">
            <button type="button" class="tab-button nui-tab ${t==="tags"?"active":""}" data-explore-tab="tags">${e("explore.tab_topics")}</button>
            <button type="button" class="tab-button nui-tab ${t==="hashtags"?"active":""}" data-explore-tab="hashtags">${e("explore.tab_trending")}</button>
        </div>
        <div id="explore-trends-container" class="trends-widget-container">
            <div class="spinner" aria-label="${e("common.loading")}"></div>
        </div>
    `)}function w(t,n,s){const i=s==="hashtags"?n.hashtags:n.tags,c=s==="hashtags"?e("explore.tab_trending"):e("explore.tab_topics"),o=s==="hashtags"?e("explore.no_trending"):e("explore.no_topics");if(!i.length){t.innerHTML=`<p class="explore-empty-message nui-empty-text">${o}</p>`;return}t.innerHTML=`
        <div class="trends-widget-title nui-section-title">${v(c)}</div>
        <div class="nui-list">
        ${i.map((r,m)=>`
            <a href="#search/${encodeURIComponent(r.tag_name)}" class="trend-item nui-list-item">
                <div class="trend-item-meta nui-list-meta"><span>${e("explore.rank",{rank:m+1})}</span></div>
                <div class="trend-item-name nui-list-title">${v(r.tag_name)}</div>
                <div class="trend-item-count nui-list-meta">${e("explore.post_count",{count:r.occurrence_count})}</div>
            </a>
        `).join("")}
        </div>
    `}function k(t){t&&(t.innerHTML=`<p class="explore-empty-message nui-empty-text">${e("explore.load_failed")}</p>`)}export{j as invalidateExploreTrends,K as mountExploreScreen,k as renderError,S as renderHeader,I as renderInitial,w as renderTrends};
