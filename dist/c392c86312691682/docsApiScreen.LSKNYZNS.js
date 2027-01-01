import{a as w}from"./chunk.6Z2IJMZ2.js";import{d as L}from"./chunk.OVW75XB7.js";import{M as s,T as g,v as b,z as T}from"./chunk.BSR6ORDI.js";import"./chunk.XPPH3Z2T.js";import"./chunk.AZJ6TTJ7.js";import{c as y}from"./chunk.XKZOPHV2.js";import"./chunk.OI4R54SA.js";import"./chunk.JQK4DDU3.js";import{b as a}from"./chunk.GUJJLBMJ.js";import"./chunk.UE7AA56Q.js";var p=null,h={},m="all",$="";function E(c){if(!c)return`<span class="docs-api-auth-tag nui-badge">${a("docsapi.auth_not_required")}</span>`;let i=c.type==="required"?"docs-api-auth-required":c.type==="admin"?"docs-api-auth-admin":"";return`<span class="docs-api-auth-tag nui-badge${c.type==="required"?" nui-badge-danger":c.type==="admin"?" nui-badge-accent":""} ${i}">${s(c.label||a("docsapi.auth_not_required"))}</span>`}function v(c){let i=document.getElementById("docs-api-endpoints-list");if(!i)return;let o=$.trim().toLowerCase(),d=c.filter(t=>m!=="all"&&t.tag!==m?!1:o?t.fullPath&&t.fullPath.toLowerCase().includes(o)||t.summary&&t.summary.toLowerCase().includes(o)||t.description&&t.description.toLowerCase().includes(o)||t.method&&t.method.toLowerCase().includes(o)||t.tag&&t.tag.toLowerCase().includes(o)||t.tagLabel&&t.tagLabel.toLowerCase().includes(o):!0),e=document.getElementById("docs-api-count-badge");if(e&&(e.textContent=a("docsapi.endpoint_count",{count:d.length})),d.length===0){i.innerHTML=`
            <div class="docs-empty nui-empty-text">
                <p>${a("docsapi.no_endpoints")}</p>
            </div>
        `;return}i.innerHTML=d.map((t,n)=>{let r=String(t.method||"GET").toUpperCase(),l=t.snippets?.sdk||"",u=t.snippets?.curl||"",f=t.tagLabel||h[t.tag]||t.tag;return`
            <article class="docs-api-item nui-list-item" data-index="${n}" data-nui="list-item">
                <div class="docs-api-item-header" role="button" tabindex="0" aria-expanded="false">
                    <div class="docs-api-item-left">
                        <span class="docs-api-method-badge docs-api-method-${s(r)} nui-badge">${s(r)}</span>
                        <span class="docs-api-path">${s(t.fullPath)}</span>
                        ${t.summary?`<span class="docs-api-summary" title="${s(t.summary)}">${s(t.summary)}</span>`:""}
                    </div>
                    <div class="docs-api-item-right">
                        ${E(t.authBadge)}
                        <span class="docs-api-chevron">${y.chevron_down}</span>
                    </div>
                </div>
                <div class="docs-api-item-body">
                    ${t.description?`<p style="margin:0 0 0.75rem; color:var(--text-color);">${s(t.description)}</p>`:""}
                    <div class="docs-api-section-title nui-section-title">${a("docsapi.category")}</div>
                    <p style="margin:0 0 0.5rem; font-weight:600;">${s(f)}${f!==t.tag?` (<code>${s(t.tag)}</code>)`:""}</p>

                    ${l?`
                        <div class="docs-api-section-title nui-section-title">${a("docsapi.sdk_example")}</div>
                        <div class="docs-api-code-block">
                            <button type="button" class="docs-api-copy-btn nui-button-secondary" data-copy="${s(l)}">${a("docsapi.copy")}</button>
                            <pre><code>${s(l)}</code></pre>
                        </div>
                    `:""}

                    ${u?`
                        <div class="docs-api-section-title nui-section-title">${a("docsapi.curl_example")}</div>
                        <div class="docs-api-code-block">
                            <button type="button" class="docs-api-copy-btn nui-button-secondary" data-copy="${s(u)}">${a("docsapi.copy")}</button>
                            <pre><code>${s(u)}</code></pre>
                        </div>
                    `:""}
                </div>
            </article>
        `}).join(""),i.querySelectorAll(".docs-api-item-header").forEach(t=>{t.addEventListener("click",()=>{let r=t.closest(".docs-api-item").classList.toggle("open");t.setAttribute("aria-expanded",String(r))}),t.addEventListener("keydown",n=>{(n.key==="Enter"||n.key===" ")&&(n.preventDefault(),t.click())})}),i.querySelectorAll(".docs-api-copy-btn").forEach(t=>{let n;t.addEventListener("click",async r=>{r.stopPropagation();let l=t.getAttribute("data-copy");if(l)try{await b(l),clearTimeout(n),t.textContent=a("docsapi.copied"),n=setTimeout(()=>{t.textContent=a("docsapi.copy")},1500)}catch{await T(a("common.copy_failed"))}})})}async function q(c){w("api"),L("docs-api-screen",c);let i=document.getElementById("docs-api-content");if(i){i.innerHTML='<div class="spinner" style="margin: 3rem auto;"></div>',g(!0);try{if(!p){let e=await globalThis.NyaitterClientInstance.system.getApiSpecResponse();if(!e.ok)throw new Error(`HTTP ${e.status}`);let t=await e.json();p=t.endpoints||[],h=t.tagLabels||{}}let o=["all",...new Set(p.map(e=>e.tag))];i.innerHTML=`
            <div class="docs-controls">
                <div class="docs-search-wrapper">
                    <span class="docs-search-icon">${y.search}</span>
                    <input type="search" id="docs-api-search-input" class="docs-search-input" placeholder="${a("settings.account.search_button")}" value="${s($)}" />
                </div>
                <div class="docs-category-tags" role="tablist">
                    ${o.map(e=>`
                        <button type="button" class="docs-tag-btn ${e===m?"active":""}" data-tag="${s(e)}">
                            ${s(e==="all"?a("timeline.tab.all"):h[e]||e)}
                        </button>
                    `).join("")}
                </div>
            </div>

            <div class="docs-api-list nui-list" id="docs-api-endpoints-list" data-nui="list"></div>
        `;let d=document.getElementById("docs-api-search-input");d&&d.addEventListener("input",e=>{$=e.target.value,v(p)}),i.querySelectorAll(".docs-tag-btn").forEach(e=>{e.addEventListener("click",()=>{i.querySelectorAll(".docs-tag-btn").forEach(t=>t.classList.remove("active")),e.classList.add("active"),m=e.getAttribute("data-tag")||"all",v(p)})}),v(p)}catch(o){console.error("[docs] Failed to load API spec:",o),i.innerHTML=`
            <div class="docs-empty nui-empty-text">
                <p class="error-message">${a("docsapi.spec_load_failed")}</p>
            </div>
        `}finally{g(!1)}}}export{q as showDocsApiScreen};
//# sourceMappingURL=docsApiScreen.LSKNYZNS.js.map
