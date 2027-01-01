import{M as a}from"./chunk.BSR6ORDI.js";import{c as l}from"./chunk.XPPH3Z2T.js";import{c as e}from"./chunk.XKZOPHV2.js";import{b as o}from"./chunk.GUJJLBMJ.js";function f(t){let i=a(o("admin.back_label")),n=t==="portal"?"#":"#docs",r=o(t==="api"?"docsapi.title":"docsportal.title"),d=t==="api"?`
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
//# sourceMappingURL=chunk.6Z2IJMZ2.js.map
