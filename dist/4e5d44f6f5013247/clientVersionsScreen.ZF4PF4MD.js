import{a as s,b as c}from"./chunk.JJRKCAVV.js";import"./chunk.U6KPBJ6X.js";import{d as a,g as r}from"./chunk.OFFPQCCC.js";import{c as n}from"./chunk.6HMIZMMV.js";import{c as o}from"./chunk.XKZOPHV2.js";import"./chunk.AXIGB5UZ.js";import"./chunk.JAM33BJG.js";import{b as t}from"./chunk.GUJJLBMJ.js";import"./chunk.JQK4DDU3.js";import"./chunk.UE7AA56Q.js";async function f(e){typeof e!="function"&&(e=a),n.pageHeaderMain&&(n.pageHeaderMain.innerHTML=`
        <div class="header-with-back-button">
            <button class="header-back-btn" data-action="history-back" aria-label="${t("common.back")}">${o.back}</button>
            <h2 id="page-title">${t("settings.group.client.title")}</h2>
        </div>`);let i=document.getElementById("settings-screen");i&&(i.innerHTML=s(),e("settings-screen"),document.body.classList.add("client-versions-screen"),r(()=>document.body.classList.remove("client-versions-screen")),await c())}export{f as showClientVersionsScreen};
//# sourceMappingURL=clientVersionsScreen.ZF4PF4MD.js.map
