import{a as h,b as w}from"./chunk.WIKW2JGA.js";import{a as C}from"./chunk.WCYCU3N5.js";import"./chunk.XN3BVCYW.js";import"./chunk.M7NNK63D.js";import"./chunk.6PL4XOW4.js";import"./chunk.ZEV3KCYY.js";import"./chunk.MBP3BMK2.js";import"./chunk.WYIR2PTI.js";import"./chunk.S46LHQWL.js";import"./chunk.O3LBHZCM.js";import"./chunk.LUMXGTFH.js";import"./chunk.BQRFAYNF.js";import"./chunk.OKPA4XI2.js";import"./chunk.YKV7KZ7J.js";import"./chunk.CUWRA5AL.js";import"./chunk.SXGBPDDO.js";import{e as v,f as y}from"./chunk.OFFPQCCC.js";import"./chunk.55VQBDUZ.js";import"./chunk.IG5EDQTI.js";import"./chunk.3D5ROQHS.js";import"./chunk.P7ZKZO3H.js";import"./chunk.XUNPMV3Y.js";import"./chunk.LT2PQ3PS.js";import{M as c,Q as L,T as $}from"./chunk.WFCFX7WY.js";import"./chunk.IBSPXUYZ.js";import"./chunk.36RU6LZA.js";import"./chunk.33FAJ2W7.js";import"./chunk.BYYR3BAE.js";import"./chunk.DFZUERM2.js";import{a as g}from"./chunk.7OZDWYHZ.js";import"./chunk.AZJ6TTJ7.js";import"./chunk.YD6VWIJH.js";import"./chunk.HABZBCDR.js";import{c as n}from"./chunk.XKZOPHV2.js";import"./chunk.PZ56YLG6.js";import"./chunk.JAM33BJG.js";import{b as s}from"./chunk.GUJJLBMJ.js";import"./chunk.LZBJYT3P.js";import"./chunk.UE7AA56Q.js";var l=null,d="all",u="";function b(a){return n[a]||n.book||""}function m(a){let o=document.getElementById("docs-portal-list");if(!o)return;let r=u.trim().toLowerCase(),i=(a||[]).filter(e=>d!=="all"&&e.category!==d?!1:r?e.title&&e.title.toLowerCase().includes(r)||e.description&&e.description.toLowerCase().includes(r):!0);if(i.length===0){o.innerHTML=`
            <div class="docs-empty nui-empty-text">
                <p>${s("docsportal.no_documents")}</p>
            </div>
        `;return}o.innerHTML=i.map(e=>{let t=typeof e.url=="string"?e.url.trim():"",p=/^#[^\u0000-\u001F\u007F"'<>]+$/.test(t)?t:L(t)||"#",f=/^https?:\/\//i.test(p);return`
        <a href="${c(p)}" class="docs-portal-item nui-list-item nui-list-link" ${f?'target="_blank" rel="noopener noreferrer"':""}>
            <div class="docs-portal-item-icon">
                ${b(e.icon)}
            </div>
            <div class="docs-portal-item-main nui-list-copy">
                <div class="docs-portal-item-header">
                    <h4 class="docs-portal-item-title nui-list-title">${c(e.title)}</h4>
                </div>
                <p class="docs-portal-item-desc nui-list-meta">${c(e.description||"")}</p>
            </div>
            <div class="docs-portal-item-arrow">
                ${f?n.external_link:n.chevron_down?`<span style="transform: rotate(-90deg); display:inline-flex;">${n.chevron_down}</span>`:"\u2192"}
            </div>
        </a>
    `}).join("")}async function k(a){C("portal"),v("docs-portal-screen",a);let o=y(),r=document.getElementById("docs-portal-content");if(r){r.replaceChildren(g()),$(!1);try{if(!l){let t=await globalThis.NyaitterClientInstance.system.getDocsResponse();if(!t.ok)throw new Error(`HTTP ${t.status}`);l=(await t.json()).documents||[]}let i=[{id:"all",label:s("timeline.tab.all")},...[...new Set(l.map(t=>t.category).filter(Boolean))].map(t=>({id:t,label:t==="developer"?s("docsportal.cat_developer"):t==="guidelines"?s("docsportal.cat_guidelines"):t}))];if(o?.signal.aborted)return;let e=i.length>2?i:[];r.innerHTML=h({listId:"docs-portal-list",searchId:"docs-portal-search-input",query:u,options:e,selected:d,title:s("docsportal.title")})+'<div class="docs-portal-list nui-list" id="docs-portal-list" data-nui="list"></div>',w(r,document.getElementById("docs-portal-list"),o,t=>{u=t,m(l)},t=>{d=t,m(l)}),m(l)}catch(i){if(o?.signal.aborted)return;console.error("[docs] Failed to load documents from server:",i),r.innerHTML=`
            <div class="docs-empty nui-empty-text">
                <p class="error-message">${s("docsportal.load_failed")}</p>
            </div>
        `}}}export{k as showDocsPortalScreen};
//# sourceMappingURL=docsPortalScreen.S4BVT2KT.js.map
