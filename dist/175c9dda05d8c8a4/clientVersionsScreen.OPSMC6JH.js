import{a as s,b as c}from"./chunk.G4IGGL5J.js";import"./chunk.Z7RMLGTT.js";import{c as a,f as r}from"./chunk.OVW75XB7.js";import{b as n}from"./chunk.JZTOAH5N.js";import{c as o}from"./chunk.XKZOPHV2.js";import"./chunk.D2SEAH4H.js";import"./chunk.WCGC2MRJ.js";import{b as t}from"./chunk.GUJJLBMJ.js";import"./chunk.UE7AA56Q.js";async function f(e){typeof e!="function"&&(e=a),n.pageHeaderMain&&(n.pageHeaderMain.innerHTML=`
        <div class="header-with-back-button">
            <button class="header-back-btn" data-action="history-back" aria-label="${t("common.back")}">${o.back}</button>
            <h2 id="page-title">${t("settings.group.client.title")}</h2>
        </div>`);let i=document.getElementById("settings-screen");i&&(i.innerHTML=s(),e("settings-screen"),document.body.classList.add("client-versions-screen"),r(()=>document.body.classList.remove("client-versions-screen")),await c())}export{f as showClientVersionsScreen};
//# sourceMappingURL=clientVersionsScreen.OPSMC6JH.js.map
