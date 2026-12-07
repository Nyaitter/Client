import{t as r}from"../modules/i18n.js";import{DOM as g}from"../dom.js";import{ICONS as o}from"../icons.js";import{escapeHTML as a,getSafeConfiguredFileUrl as y,showLoading as f}from"../utils/helpers.js";import{showScreenCompat as h}from"../screenManager.js";let n=null,d="all",p="";function b(l){return o[l]||o.book||""}function u(l){const e=document.getElementById("docs-portal-list");if(!e)return;const s=p.trim().toLowerCase(),c=(l||[]).filter(t=>d!=="all"&&t.category!==d?!1:s?t.title&&t.title.toLowerCase().includes(s)||t.description&&t.description.toLowerCase().includes(s):!0);if(c.length===0){e.innerHTML=`
            <div class="docs-empty nui-empty-text">
                <p>${r("docsportal.no_documents")}</p>
            </div>
        `;return}e.innerHTML=c.map(t=>{const i=typeof t.url=="string"?t.url.trim():"",m=/^#[^\u0000-\u001F\u007F"'<>]+$/.test(i)?i:y(i)||"#",v=/^https?:\/\//i.test(m);return`
        <a href="${a(m)}" class="docs-portal-item nui-list-item nui-list-link" ${v?'target="_blank" rel="noopener noreferrer"':""}>
            <div class="docs-portal-item-icon">
                ${b(t.icon)}
            </div>
            <div class="docs-portal-item-main nui-list-copy">
                <div class="docs-portal-item-header">
                    <h4 class="docs-portal-item-title nui-list-title">${a(t.title)}</h4>
                </div>
                <p class="docs-portal-item-desc nui-list-meta">${a(t.description||"")}</p>
            </div>
            <div class="docs-portal-item-arrow">
                ${v?o.external_link:o.chevron_down?`<span style="transform: rotate(-90deg); display:inline-flex;">${o.chevron_down}</span>`:"\u2192"}
            </div>
        </a>
    `}).join("")}async function _(l){g.pageHeaderMain.innerHTML=`
        <div style="display: flex; align-items: center; gap: 0.8rem;">
            <button type="button" class="back-button" onclick="history.back()" title="${r("admin.back_label")}" style="border:none; background:none; cursor:pointer; color:var(--text-color); display:flex; align-items:center; justify-content:center; padding:0.4rem; border-radius:50%;">
                ${o.back}
            </button>
            <h2 style="margin: 0; font-size: 1.25rem;">${r("docsportal.title")}</h2>
        </div>
    `,h("docs-portal-screen",l);const e=document.getElementById("docs-portal-content");if(e){e.innerHTML='<div class="spinner" style="margin: 3rem auto;"></div>',f(!0);try{if(!n){const t=await globalThis.NyaitterClientInstance.system.getDocsResponse();if(!t.ok)throw new Error(`HTTP ${t.status}`);n=(await t.json()).documents||[]}const s=[{id:"all",label:r("timeline.tab.all")},...[...new Set(n.map(t=>t.category).filter(Boolean))].map(t=>({id:t,label:t==="developer"?r("docsportal.cat_developer"):t==="guidelines"?r("docsportal.cat_guidelines"):t}))];e.innerHTML=`
            <div class="docs-controls">
                <div class="docs-search-wrapper">
                    <span class="docs-search-icon">${o.search}</span>
                    <input type="search" id="docs-portal-search-input" class="docs-search-input" placeholder="${r("settings.account.search_button")}" value="${a(p)}" />
                </div>
                ${s.length>2?`
                    <div class="docs-category-tags" role="tablist">
                        ${s.map(t=>`
                            <button type="button" class="docs-tag-btn ${t.id===d?"active":""}" data-cat="${a(t.id)}">
                                ${a(t.label)}
                            </button>
                        `).join("")}
                    </div>
                `:""}
            </div>

            <div class="docs-portal-list nui-list" id="docs-portal-list" data-nui="list"></div>
        `;const c=document.getElementById("docs-portal-search-input");c&&c.addEventListener("input",t=>{p=t.target.value,u(n)}),e.querySelectorAll(".docs-tag-btn").forEach(t=>{t.addEventListener("click",()=>{e.querySelectorAll(".docs-tag-btn").forEach(i=>i.classList.remove("active")),t.classList.add("active"),d=t.getAttribute("data-cat")||"all",u(n)})}),u(n)}catch(s){console.error("[docs] Failed to load documents from server:",s),e.innerHTML=`
            <div class="docs-empty nui-empty-text">
                <p class="error-message">${r("docsportal.load_failed")}</p>
            </div>
        `}finally{f(!1)}}}export{_ as showDocsPortalScreen};
