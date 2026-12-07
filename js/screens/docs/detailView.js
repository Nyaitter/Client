import{t as a}from"../../modules/i18n.js";import{DOM as n}from"../../dom.js";import{ICONS as o}from"../../icons.js";import{escapeHTML as l}from"../../utils/helpers.js";function u(){n.pageHeaderMain.innerHTML=`
        <div class="header-with-action-button">
            <button type="button" class="back-button" onclick="history.back()" aria-label="${a("admin.back_label")}">${o.back}</button>
            <h2 id="doc-detail-header-title">${a("docsportal.title")}</h2>
        </div>`}function f(e){e&&(e.innerHTML=`<div class="spinner" aria-label="${a("common.loading")}"></div>`)}function b(e,t,d,i){const r=document.getElementById("doc-detail-header-title");r&&t&&(r.textContent=t),e&&(e.innerHTML=`
        <article class="doc-detail-container nui-page" data-nui="page">
            <div class="nui-card rule-markdown-body" data-nui="card">${d}</div>
            ${i?`<div class="rule-footer-meta nui-help-text"><small>${a("docsdetail.last_updated",{date:l(i)})}</small></div>`:""}
        </article>
    `)}function v(e){e&&(e.innerHTML=`<div class="docs-empty nui-page" data-nui="page"><p class="error-message nui-empty-text">${a("docsdetail.load_failed")}</p></div>`)}export{b as renderDocument,v as renderError,u as renderHeader,f as renderLoading};
