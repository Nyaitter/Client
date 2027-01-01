import{a as h}from"./chunk.TC3RPEN3.js";import{d as g}from"./chunk.OVW75XB7.js";import{M as i,Q as y,T as p}from"./chunk.PKDRTKAF.js";import"./chunk.U2BHDQDN.js";import"./chunk.AZJ6TTJ7.js";import{c as o}from"./chunk.XKZOPHV2.js";import"./chunk.YL4H3KL7.js";import{b as r}from"./chunk.GUJJLBMJ.js";import"./chunk.JQK4DDU3.js";import"./chunk.UE7AA56Q.js";var n=null,d="all",m="";function $(l){return o[l]||o.book||""}function u(l){let e=document.getElementById("docs-portal-list");if(!e)return;let s=m.trim().toLowerCase(),c=(l||[]).filter(t=>d!=="all"&&t.category!==d?!1:s?t.title&&t.title.toLowerCase().includes(s)||t.description&&t.description.toLowerCase().includes(s):!0);if(c.length===0){e.innerHTML=`
            <div class="docs-empty nui-empty-text">
                <p>${r("docsportal.no_documents")}</p>
            </div>
        `;return}e.innerHTML=c.map(t=>{let a=typeof t.url=="string"?t.url.trim():"",v=/^#[^\u0000-\u001F\u007F"'<>]+$/.test(a)?a:y(a)||"#",f=/^https?:\/\//i.test(v);return`
        <a href="${i(v)}" class="docs-portal-item nui-list-item nui-list-link" ${f?'target="_blank" rel="noopener noreferrer"':""}>
            <div class="docs-portal-item-icon">
                ${$(t.icon)}
            </div>
            <div class="docs-portal-item-main nui-list-copy">
                <div class="docs-portal-item-header">
                    <h4 class="docs-portal-item-title nui-list-title">${i(t.title)}</h4>
                </div>
                <p class="docs-portal-item-desc nui-list-meta">${i(t.description||"")}</p>
            </div>
            <div class="docs-portal-item-arrow">
                ${f?o.external_link:o.chevron_down?`<span style="transform: rotate(-90deg); display:inline-flex;">${o.chevron_down}</span>`:"\u2192"}
            </div>
        </a>
    `}).join("")}async function _(l){h("portal"),g("docs-portal-screen",l);let e=document.getElementById("docs-portal-content");if(e){e.innerHTML='<div class="spinner" style="margin: 3rem auto;"></div>',p(!0);try{if(!n){let t=await globalThis.NyaitterClientInstance.system.getDocsResponse();if(!t.ok)throw new Error(`HTTP ${t.status}`);n=(await t.json()).documents||[]}let s=[{id:"all",label:r("timeline.tab.all")},...[...new Set(n.map(t=>t.category).filter(Boolean))].map(t=>({id:t,label:t==="developer"?r("docsportal.cat_developer"):t==="guidelines"?r("docsportal.cat_guidelines"):t}))];e.innerHTML=`
            <div class="docs-controls">
                <div class="docs-search-wrapper">
                    <span class="docs-search-icon">${o.search}</span>
                    <input type="search" id="docs-portal-search-input" class="docs-search-input" placeholder="${r("settings.account.search_button")}" value="${i(m)}" />
                </div>
                ${s.length>2?`
                    <div class="docs-category-tags" role="tablist">
                        ${s.map(t=>`
                            <button type="button" class="docs-tag-btn ${t.id===d?"active":""}" data-cat="${i(t.id)}">
                                ${i(t.label)}
                            </button>
                        `).join("")}
                    </div>
                `:""}
            </div>

            <div class="docs-portal-list nui-list" id="docs-portal-list" data-nui="list"></div>
        `;let c=document.getElementById("docs-portal-search-input");c&&c.addEventListener("input",t=>{m=t.target.value,u(n)}),e.querySelectorAll(".docs-tag-btn").forEach(t=>{t.addEventListener("click",()=>{e.querySelectorAll(".docs-tag-btn").forEach(a=>a.classList.remove("active")),t.classList.add("active"),d=t.getAttribute("data-cat")||"all",u(n)})}),u(n)}catch(s){console.error("[docs] Failed to load documents from server:",s),e.innerHTML=`
            <div class="docs-empty nui-empty-text">
                <p class="error-message">${r("docsportal.load_failed")}</p>
            </div>
        `}finally{p(!1)}}}export{_ as showDocsPortalScreen};
//# sourceMappingURL=docsPortalScreen.5HWV24XC.js.map
