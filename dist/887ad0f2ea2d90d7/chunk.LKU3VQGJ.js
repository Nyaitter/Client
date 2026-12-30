import{M as a}from"./chunk.7O6RLZTT.js";import{b as l}from"./chunk.7Z4QNUCD.js";import{c as e}from"./chunk.CU65YFP4.js";import{b as o}from"./chunk.GUJJLBMJ.js";function f(t){let i=a(o("admin.back_label")),n=t==="portal"?"#":"#docs",r=o(t==="api"?"docsapi.title":"docsportal.title"),d=t==="api"?`
        <a href="${a(globalThis.NyaitterClientConfig.apiUrl("/api/spec"))}" target="_blank" rel="noopener noreferrer"
           download="nyaitter-openapi.json" class="docs-btn-outline" title="${a(o("docsapi.download_title"))}">
            ${e.download}
        </a>`:"";l.pageHeaderMain.innerHTML=`
        <div class="header-with-back-button">
            <button type="button" class="header-back-btn" data-action="history-back" data-back-fallback="${n}"
                    aria-label="${i}" title="${i}">${e.back}</button>
            <h2 id="${t==="detail"?"doc-detail-header-title":"page-title"}">${a(r)}</h2>
            ${d}
        </div>`}export{f as a};
//# sourceMappingURL=chunk.LKU3VQGJ.js.map
