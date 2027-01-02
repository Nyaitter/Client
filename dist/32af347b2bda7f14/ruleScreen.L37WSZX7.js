import{d,f as m}from"./chunk.OFFPQCCC.js";import{K as f}from"./chunk.MX6ZO5EH.js";import"./chunk.2OBQTB7J.js";import{M as p,T as l}from"./chunk.447PEWUB.js";import{c as s}from"./chunk.74ESYWML.js";import"./chunk.36RU6LZA.js";import"./chunk.33FAJ2W7.js";import"./chunk.BYYR3BAE.js";import"./chunk.DFZUERM2.js";import"./chunk.YD6VWIJH.js";import"./chunk.HABZBCDR.js";import{c as u}from"./chunk.XKZOPHV2.js";import"./chunk.PZ56YLG6.js";import"./chunk.JAM33BJG.js";import{b as t}from"./chunk.GUJJLBMJ.js";import{K as c}from"./chunk.LZBJYT3P.js";import"./chunk.UE7AA56Q.js";async function b(e){w(s.pageHeaderMain),typeof e=="function"&&e("rule-screen");let r=document.getElementById("rule-content")||s.mainContent;if(!r)return;let n=m()?.signal;x(r),l(!0);try{let a=await globalThis.NyaitterClientInstance.system.getRulesResponse({signal:n});if(!a.ok)throw new Error(`HTTP ${a.status}`);let i=await a.json();if(n?.aborted)return;let g=i?.rules||t("rulecontroller.fallback_text"),y=i?.updated_at?new Date(i.updated_at).toLocaleDateString("ja-JP",{year:"numeric",month:"long",day:"numeric"}):"",v=f(g,c(),{allowMarkdown:!0,allowContentDecorations:!0,allowHeadings:!0,allowBlockquotes:!0});h(r,v,y)}catch(a){if(a?.name==="AbortError"||n?.aborted)return;console.error("[rules] Failed to load rules:",a),k(r)}finally{n?.aborted||l(!1)}}function w(e){e&&(e.innerHTML=`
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
//# sourceMappingURL=ruleScreen.L37WSZX7.js.map
