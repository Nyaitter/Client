import{a as s,b as c}from"./chunk.KCFFSCDM.js";import"./chunk.PLUCBXYV.js";import{c as a,f as r}from"./chunk.OVW75XB7.js";import{b as n}from"./chunk.TTYFMHHS.js";import{c as o}from"./chunk.CU65YFP4.js";import"./chunk.OL5HZ2LQ.js";import"./chunk.WCGC2MRJ.js";import{b as t}from"./chunk.GUJJLBMJ.js";async function f(e){typeof e!="function"&&(e=a),n.pageHeaderMain&&(n.pageHeaderMain.innerHTML=`
        <div class="header-with-back-button">
            <button class="header-back-btn" data-action="history-back" aria-label="${t("common.back")}">${o.back}</button>
            <h2 id="page-title">${t("settings.group.client.title")}</h2>
        </div>`);let i=document.getElementById("settings-screen");i&&(i.innerHTML=s(),e("settings-screen"),document.body.classList.add("client-versions-screen"),r(()=>document.body.classList.remove("client-versions-screen")),await c())}export{f as showClientVersionsScreen};
//# sourceMappingURL=clientVersionsScreen.LZREXKRJ.js.map
