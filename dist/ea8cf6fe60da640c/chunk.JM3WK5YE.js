import{a as $}from"./chunk.Y42NREZW.js";import{M as r}from"./chunk.2V5YCNIW.js";import{c as p}from"./chunk.XKZOPHV2.js";import{b as d}from"./chunk.GUJJLBMJ.js";function y({listId:s,searchId:n,query:i,options:l,selected:o,title:c}){let e=r(d("nav.search_placeholder"));return`<div class="docs-controls">
        <label class="docs-search-wrapper"><span class="docs-search-icon" aria-hidden="true">${p.search}</span>
            <input type="search" id="${n}" class="docs-search-input nui-input" aria-label="${e}" placeholder="${e}" value="${r(i)}">
        </label>
        ${l.length>1?`<div class="docs-category-tags nui-tabs" role="tablist" aria-label="${r(c)}">
            ${l.map(({id:a,label:b},t)=>`<button type="button" role="tab" id="${s}-tab-${t}" data-tab="${r(a)}"
                aria-controls="${s}" aria-selected="${a===o}" tabindex="${a===o?0:-1}"
                class="nui-tab${a===o?" active":""}">${r(b)}</button>`).join("")}
        </div>`:""}
    </div>`}function g(s,n,i,l,o){let c=s.querySelector('input[type="search"]');c.addEventListener("input",()=>l(c.value),{signal:i?.signal});let e=s.querySelector('[role="tablist"]');if(!e)return;n.setAttribute("role","tabpanel");function a(t){for(let u of e.children)u.tabIndex=u===t?0:-1;n.setAttribute("aria-labelledby",t.id)}a(e.querySelector('[aria-selected="true"]'));let b=$({container:e,groupId:n.id,enableSwipe:!1,onTabChange(t,u){a(u),o(t)}});i?.addCleanup(b.destroy)}export{y as a,g as b};
//# sourceMappingURL=chunk.JM3WK5YE.js.map
