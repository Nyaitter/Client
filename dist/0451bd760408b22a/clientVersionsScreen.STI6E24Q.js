import{a as s,b as c}from"./chunk.FUZZMKRR.js";import{c as a,f as r}from"./chunk.VVIN4JMR.js";import{b as n}from"./chunk.4UMTZWDQ.js";import{c as o}from"./chunk.77NQ65KH.js";import"./chunk.S6EUNTWD.js";import{b as t}from"./chunk.GUJJLBMJ.js";async function f(e){typeof e!="function"&&(e=a),n.pageHeaderMain&&(n.pageHeaderMain.innerHTML=`
        <div class="header-with-back-button">
            <button class="header-back-btn" data-action="history-back" aria-label="${t("common.back")}">${o.back}</button>
            <h2 id="page-title">${t("settings.group.client.title")}</h2>
        </div>`);let i=document.getElementById("settings-screen");i&&(i.innerHTML=s(),e("settings-screen"),document.body.classList.add("client-versions-screen"),r(()=>document.body.classList.remove("client-versions-screen")),await c())}export{f as showClientVersionsScreen};
//# sourceMappingURL=clientVersionsScreen.STI6E24Q.js.map
