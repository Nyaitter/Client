import{t as a}from"../modules/i18n.js";import{DOM as $}from"../dom.js";import{ICONS as u}from"../icons.js";import{escapeHTML as i,showLoading as b}from"../utils/helpers.js";import{showScreenCompat as L}from"../screenManager.js";let p=null,g={},m="all",v="";function w(n){if(!n)return`<span class="docs-api-auth-tag nui-badge">${a("docsapi.auth_not_required")}</span>`;const s=n.type==="required"?"docs-api-auth-required":n.type==="admin"?"docs-api-auth-admin":"";return`<span class="docs-api-auth-tag nui-badge${n.type==="required"?" nui-badge-danger":n.type==="admin"?" nui-badge-accent":""} ${s}">${i(n.label||a("docsapi.auth_not_required"))}</span>`}function h(n){const s=document.getElementById("docs-api-endpoints-list");if(!s)return;const o=v.trim().toLowerCase(),l=n.filter(t=>m!=="all"&&t.tag!==m?!1:o?t.fullPath&&t.fullPath.toLowerCase().includes(o)||t.summary&&t.summary.toLowerCase().includes(o)||t.description&&t.description.toLowerCase().includes(o)||t.method&&t.method.toLowerCase().includes(o)||t.tag&&t.tag.toLowerCase().includes(o)||t.tagLabel&&t.tagLabel.toLowerCase().includes(o):!0),e=document.getElementById("docs-api-count-badge");if(e&&(e.textContent=a("docsapi.endpoint_count",{count:l.length})),l.length===0){s.innerHTML=`
            <div class="docs-empty nui-empty-text">
                <p>${a("docsapi.no_endpoints")}</p>
            </div>
        `;return}s.innerHTML=l.map((t,c)=>{const d=String(t.method||"GET").toUpperCase(),r=t.snippets?.sdk||"",y=t.snippets?.curl||"",f=t.tagLabel||g[t.tag]||t.tag;return`
            <article class="docs-api-item nui-list-item" data-index="${c}" data-nui="list-item">
                <div class="docs-api-item-header" role="button" tabindex="0" aria-expanded="false">
                    <div class="docs-api-item-left">
                        <span class="docs-api-method-badge docs-api-method-${d} nui-badge">${d}</span>
                        <span class="docs-api-path">${i(t.fullPath)}</span>
                        ${t.summary?`<span class="docs-api-summary" title="${i(t.summary)}">${i(t.summary)}</span>`:""}
                    </div>
                    <div class="docs-api-item-right">
                        ${w(t.authBadge)}
                        <span class="docs-api-chevron">${u.chevron_down}</span>
                    </div>
                </div>
                <div class="docs-api-item-body">
                    ${t.description?`<p style="margin:0 0 0.75rem; color:var(--text-color);">${i(t.description)}</p>`:""}
                    <div class="docs-api-section-title nui-section-title">${a("docsapi.category")}</div>
                    <p style="margin:0 0 0.5rem; font-weight:600;">${i(f)} (<code>${i(t.tag)}</code>)</p>

                    ${r?`
                        <div class="docs-api-section-title nui-section-title">${a("docsapi.sdk_example")}</div>
                        <div class="docs-api-code-block">
                            <button type="button" class="docs-api-copy-btn nui-button-secondary" data-copy="${i(r)}">${a("docsapi.copy")}</button>
                            <pre><code>${i(r)}</code></pre>
                        </div>
                    `:""}

                    ${y?`
                        <div class="docs-api-section-title nui-section-title">${a("docsapi.curl_example")}</div>
                        <div class="docs-api-code-block">
                            <button type="button" class="docs-api-copy-btn nui-button-secondary" data-copy="${i(y)}">${a("docsapi.copy")}</button>
                            <pre><code>${i(y)}</code></pre>
                        </div>
                    `:""}
                </div>
            </article>
        `}).join(""),s.querySelectorAll(".docs-api-item-header").forEach(t=>{t.addEventListener("click",()=>{const d=t.closest(".docs-api-item").classList.toggle("open");t.setAttribute("aria-expanded",String(d))}),t.addEventListener("keydown",c=>{(c.key==="Enter"||c.key===" ")&&(c.preventDefault(),t.click())})}),s.querySelectorAll(".docs-api-copy-btn").forEach(t=>{t.addEventListener("click",async c=>{c.stopPropagation();const d=t.getAttribute("data-copy");if(d)try{await navigator.clipboard.writeText(d);const r=t.textContent;t.textContent=a("docsapi.copied"),setTimeout(()=>{t.textContent=r},1500)}catch(r){console.error("Copy failed:",r)}})})}async function _(n){$.pageHeaderMain.innerHTML=`
        <div style="display: flex; align-items: center; justify-content: space-between; width: 100%;">
            <div style="display: flex; align-items: center; gap: 0.8rem;">
                <button type="button" class="back-button" onclick="history.back()" title="${a("admin.back_label")}" style="border:none; background:none; cursor:pointer; color:var(--text-color); display:flex; align-items:center; justify-content:center; padding:0.4rem; border-radius:50%;">
                    ${u.back}
                </button>
                <h2 style="margin: 0; font-size: 1.25rem;">${a("docsapi.title")}</h2>
            </div>
            <a href="${i(globalThis.NyaitterClientConfig.apiUrl("/api/spec"))}" target="_blank" rel="noopener noreferrer" download="nyaitter-openapi.json" class="docs-btn-outline" title="${a("docsapi.download_title")}">
                ${u.download}
            </a>
        </div>
    `,L("docs-api-screen",n);const s=document.getElementById("docs-api-content");if(s){s.innerHTML='<div class="spinner" style="margin: 3rem auto;"></div>',b(!0);try{if(!p){const e=await globalThis.NyaitterClientInstance.system.getApiSpecResponse();if(!e.ok)throw new Error(`HTTP ${e.status}`);const t=await e.json();p=t.endpoints||[],g=t.tagLabels||{}}const o=["all",...new Set(p.map(e=>e.tag))];s.innerHTML=`
            <div class="docs-controls">
                <div class="docs-search-wrapper">
                    <span class="docs-search-icon">${u.search}</span>
                    <input type="search" id="docs-api-search-input" class="docs-search-input" placeholder="${a("settings.account.search_button")}" value="${i(v)}" />
                </div>
                <div class="docs-category-tags" role="tablist">
                    ${o.map(e=>`
                        <button type="button" class="docs-tag-btn ${e===m?"active":""}" data-tag="${i(e)}">
                            ${i(e==="all"?a("timeline.tab.all"):g[e]||e)}
                        </button>
                    `).join("")}
                </div>
            </div>

            <div class="docs-api-list nui-list" id="docs-api-endpoints-list" data-nui="list"></div>
        `;const l=document.getElementById("docs-api-search-input");l&&l.addEventListener("input",e=>{v=e.target.value,h(p)}),s.querySelectorAll(".docs-tag-btn").forEach(e=>{e.addEventListener("click",()=>{s.querySelectorAll(".docs-tag-btn").forEach(t=>t.classList.remove("active")),e.classList.add("active"),m=e.getAttribute("data-tag")||"all",h(p)})}),h(p)}catch(o){console.error("[docs] Failed to load API spec:",o),s.innerHTML=`
            <div class="docs-empty nui-empty-text">
                <p class="error-message">${a("docsapi.spec_load_failed")}</p>
            </div>
        `}finally{b(!1)}}}export{_ as showDocsApiScreen};
