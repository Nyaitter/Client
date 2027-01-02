import{a as C,b as T}from"./chunk.LTSEIQJ7.js";import{a as x}from"./chunk.ZP6UEI3M.js";import"./chunk.PBI33GUD.js";import"./chunk.3Z5UJR5W.js";import"./chunk.6PL4XOW4.js";import"./chunk.NGMO3IBY.js";import"./chunk.MBP3BMK2.js";import"./chunk.ZQU33LUB.js";import"./chunk.QZIUKVMV.js";import"./chunk.O3LBHZCM.js";import"./chunk.LUMXGTFH.js";import"./chunk.IPL44NLT.js";import"./chunk.OKPA4XI2.js";import"./chunk.UP5G7HQ5.js";import"./chunk.RRZMN3P3.js";import"./chunk.SXGBPDDO.js";import{e as L,f as w}from"./chunk.OFFPQCCC.js";import"./chunk.55VQBDUZ.js";import"./chunk.6N4Q34YR.js";import"./chunk.BF6NFRVO.js";import"./chunk.P7ZKZO3H.js";import"./chunk.4PAQSUNY.js";import"./chunk.WF42433O.js";import{M as a,T as S,v,z as _}from"./chunk.JDPVI56P.js";import"./chunk.LOETDOSS.js";import"./chunk.36RU6LZA.js";import"./chunk.33FAJ2W7.js";import"./chunk.BYYR3BAE.js";import"./chunk.DFZUERM2.js";import{a as $}from"./chunk.7OZDWYHZ.js";import"./chunk.AZJ6TTJ7.js";import"./chunk.YD6VWIJH.js";import"./chunk.HABZBCDR.js";import{c as b}from"./chunk.XKZOPHV2.js";import"./chunk.PZ56YLG6.js";import"./chunk.JAM33BJG.js";import{b as e}from"./chunk.GUJJLBMJ.js";import"./chunk.LZBJYT3P.js";import"./chunk.UE7AA56Q.js";var r=null,g={},m="all",h="";function E(o){if(!o)return`<span class="docs-api-auth-tag nui-badge">${e("docsapi.auth_not_required")}</span>`;let i=o.type==="required"?"docs-api-auth-required":o.type==="admin"?"docs-api-auth-admin":"";return`<span class="docs-api-auth-tag nui-badge${o.type==="required"?" nui-badge-danger":o.type==="admin"?" nui-badge-accent":""} ${i}">${a(o.label||e("docsapi.auth_not_required"))}</span>`}function y(o){let i=document.getElementById("docs-api-endpoints-list");if(!i)return;let s=h.trim().toLowerCase(),n=o.filter(t=>m!=="all"&&t.tag!==m?!1:s?t.fullPath&&t.fullPath.toLowerCase().includes(s)||t.summary&&t.summary.toLowerCase().includes(s)||t.description&&t.description.toLowerCase().includes(s)||t.method&&t.method.toLowerCase().includes(s)||t.tag&&t.tag.toLowerCase().includes(s)||t.tagLabel&&t.tagLabel.toLowerCase().includes(s):!0),l=document.getElementById("docs-api-count-badge");if(l&&(l.textContent=e("docsapi.endpoint_count",{count:n.length})),n.length===0){i.innerHTML=`
            <div class="docs-empty nui-empty-text">
                <p>${e("docsapi.no_endpoints")}</p>
            </div>
        `;return}i.innerHTML=n.map((t,c)=>{let p=String(t.method||"GET").toUpperCase(),d=t.snippets?.sdk||"",u=t.snippets?.curl||"",f=t.tagLabel||g[t.tag]||t.tag;return`
            <details class="docs-api-item nui-list-item" data-index="${c}" data-nui="list-item">
                <summary class="docs-api-item-header">
                    <span class="docs-api-item-left">
                        <span class="docs-api-method-badge docs-api-method-${a(p)} nui-badge">${a(p)}</span>
                        <span class="docs-api-path">${a(t.fullPath)}</span>
                        ${t.summary?`<span class="docs-api-summary" title="${a(t.summary)}">${a(t.summary)}</span>`:""}
                    </span>
                    <span class="docs-api-item-right">
                        ${E(t.authBadge)}
                        <span class="docs-api-chevron">${b.chevron_down}</span>
                    </span>
                </summary>
                <div class="docs-api-item-body">
                    ${t.description?`<p style="margin:0 0 0.75rem; color:var(--text-color);">${a(t.description)}</p>`:""}
                    <div class="docs-api-section-title nui-section-title">${e("docsapi.category")}</div>
                    <p style="margin:0 0 0.5rem; font-weight:600;">${a(f)}${f!==t.tag?` (<code>${a(t.tag)}</code>)`:""}</p>

                    ${d?`
                        <div class="docs-api-section-title nui-section-title">${e("docsapi.sdk_example")}</div>
                        <div class="docs-api-code-block">
                            <button type="button" class="docs-api-copy-btn nui-button-secondary" data-copy="${a(d)}">${e("docsapi.copy")}</button>
                            <pre><code>${a(d)}</code></pre>
                        </div>
                    `:""}

                    ${u?`
                        <div class="docs-api-section-title nui-section-title">${e("docsapi.curl_example")}</div>
                        <div class="docs-api-code-block">
                            <button type="button" class="docs-api-copy-btn nui-button-secondary" data-copy="${a(u)}">${e("docsapi.copy")}</button>
                            <pre><code>${a(u)}</code></pre>
                        </div>
                    `:""}
                </div>
            </details>
        `}).join(""),i.querySelectorAll(".docs-api-copy-btn").forEach(t=>{let c;t.addEventListener("click",async p=>{p.stopPropagation();let d=t.getAttribute("data-copy");if(d)try{await v(d),clearTimeout(c),t.textContent=e("docsapi.copied"),c=setTimeout(()=>{t.textContent=e("docsapi.copy")},1500)}catch{await _(e("common.copy_failed"))}})})}async function M(o){x("api"),L("docs-api-screen",o);let i=w(),s=document.getElementById("docs-api-content");if(s){s.replaceChildren($()),S(!1);try{if(!r){let t=await globalThis.NyaitterClientInstance.system.getApiSpecResponse();if(!t.ok)throw new Error(`HTTP ${t.status}`);let c=await t.json();r=c.endpoints||[],g=c.tagLabels||{}}let n=["all",...new Set(r.map(t=>t.tag))];if(i?.signal.aborted)return;let l=n.map(t=>({id:t,label:t==="all"?e("timeline.tab.all"):g[t]||t}));s.innerHTML=C({listId:"docs-api-endpoints-list",searchId:"docs-api-search-input",query:h,options:l,selected:m,title:e("docsapi.title")})+'<div class="docs-api-list nui-list" id="docs-api-endpoints-list" data-nui="list"></div>',T(s,document.getElementById("docs-api-endpoints-list"),i,t=>{h=t,y(r)},t=>{m=t,y(r)}),y(r)}catch(n){if(i?.signal.aborted)return;console.error("[docs] Failed to load API spec:",n),s.innerHTML=`
            <div class="docs-empty nui-empty-text">
                <p class="error-message">${e("docsapi.spec_load_failed")}</p>
            </div>
        `}}}export{M as showDocsApiScreen};
//# sourceMappingURL=docsApiScreen.WQBI563Q.js.map
