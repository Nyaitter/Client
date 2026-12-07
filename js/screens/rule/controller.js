import{t as a}from"../../modules/i18n.js";import{DOM as l}from"../../dom.js";import{renderNyarkDown as m}from"../../modules/nyarkdown.js";import{getAllUsersCache as p}from"../../state.js";import{getActiveScreenContext as f}from"../../screenManager.js";import{showLoading as s,escapeHTML as b}from"../../utils/helpers.js";import{ICONS as g}from"../../icons.js";async function C(e){w(l.pageHeaderMain),typeof e=="function"&&e("rule-screen");const t=document.getElementById("rule-content")||l.mainContent;if(!t)return;const n=f()?.signal;y(t),s(!0);try{const r=await globalThis.NyaitterClientInstance.system.getRulesResponse({signal:n});if(!r.ok)throw new Error(`HTTP ${r.status}`);const i=await r.json();if(n?.aborted)return;const c=i?.rules||a("rulecontroller.fallback_text"),d=i?.updated_at?new Date(i.updated_at).toLocaleDateString("ja-JP",{year:"numeric",month:"long",day:"numeric"}):"",u=m(c,p(),{allowMarkdown:!0,allowContentDecorations:!0,allowHeadings:!0,allowBlockquotes:!0});v(t,u,d)}catch(r){if(r?.name==="AbortError"||n?.aborted)return;console.error("[rules] Failed to load rules:",r),h(t)}finally{n?.aborted||s(!1)}}function w(e){e&&(e.innerHTML=`
        <div class="header-with-back-button">
            <button type="button" class="header-back-btn" data-action="history-back" aria-label="${a("admin.back_label")}">
                ${g.back||"\u2190"}
            </button>
            <h2 id="page-title">${a("ruleview.title")}</h2>
        </div>
    `)}function y(e){e&&(e.innerHTML=`<div class="spinner" aria-label="${a("common.loading")}"></div>`)}function v(e,t,o){e&&(e.innerHTML=`
        <div class="rule-container nui-page" data-nui="page">
            <article class="nui-card rule-markdown-body" data-nui="card">${t}</article>
            ${o?`<div class="rule-footer-meta nui-help-text"><small>${a("docsdetail.last_updated",{date:b(o)})}</small></div>`:""}
        </div>
    `)}function h(e){e&&(e.innerHTML=`
        <div class="rule-container nui-page" data-nui="page">
            <p class="error-message nui-empty-text">${a("ruleview.load_failed")}</p>
        </div>
    `)}export{C as mountRuleScreen,h as renderError,w as renderHeader,y as renderLoading,v as renderRules};
