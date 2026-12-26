import{c as d,e as m}from"./chunk.HKDC6VYH.js";import{o as f}from"./chunk.ZYMXM3KY.js";import"./chunk.2W6OG4IE.js";import"./chunk.EC6LACI4.js";import"./chunk.33FAJ2W7.js";import"./chunk.DQYB4OHL.js";import"./chunk.DFZUERM2.js";import{A as l,C as s,t as p}from"./chunk.H4UMV4MC.js";import{b as u}from"./chunk.IPHS23N7.js";import"./chunk.YD6VWIJH.js";import"./chunk.HODJ4QF3.js";import{b as t}from"./chunk.GUJJLBMJ.js";import{S as c}from"./chunk.OIJKNJBT.js";async function b(e){w(s.pageHeaderMain),typeof e=="function"&&e("rule-screen");let r=document.getElementById("rule-content")||s.mainContent;if(!r)return;let n=m()?.signal;x(r),l(!0);try{let a=await globalThis.NyaitterClientInstance.system.getRulesResponse({signal:n});if(!a.ok)throw new Error(`HTTP ${a.status}`);let i=await a.json();if(n?.aborted)return;let g=i?.rules||t("rulecontroller.fallback_text"),y=i?.updated_at?new Date(i.updated_at).toLocaleDateString("ja-JP",{year:"numeric",month:"long",day:"numeric"}):"",v=f(g,c(),{allowMarkdown:!0,allowContentDecorations:!0,allowHeadings:!0,allowBlockquotes:!0});h(r,v,y)}catch(a){if(a?.name==="AbortError"||n?.aborted)return;console.error("[rules] Failed to load rules:",a),k(r)}finally{n?.aborted||l(!1)}}function w(e){e&&(e.innerHTML=`
        <div class="header-with-back-button">
            <button type="button" class="header-back-btn" data-action="history-back" aria-label="${t("admin.back_label")}">
                ${u.back||"\u2190"}
            </button>
            <h2 id="page-title">${t("ruleview.title")}</h2>
        </div>
    `)}function x(e){e&&(e.innerHTML=`<div class="spinner" aria-label="${t("common.loading")}"></div>`)}function h(e,r,o){e&&(e.innerHTML=`
        <div class="rule-container nui-page" data-nui="page">
            <article class="nui-card rule-markdown-body" data-nui="card">${r}</article>
            ${o?`<div class="rule-footer-meta nui-help-text"><small>${t("docsdetail.last_updated",{date:p(o)})}</small></div>`:""}
        </div>
    `)}function k(e){e&&(e.innerHTML=`
        <div class="rule-container nui-page" data-nui="page">
            <p class="error-message nui-empty-text">${t("ruleview.load_failed")}</p>
        </div>
    `)}async function S(e){return typeof e!="function"&&(e=d),b(e)}export{S as showRuleScreen};
//# sourceMappingURL=ruleScreen.QSVAF3P5.js.map
