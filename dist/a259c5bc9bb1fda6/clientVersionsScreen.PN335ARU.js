import{a as c}from"./chunk.ICCMFAKP.js";import{c as a,f as l}from"./chunk.R74GZN6J.js";import{D as s}from"./chunk.VAGFQ5UD.js";import{c as n}from"./chunk.MLWUGIJF.js";import"./chunk.YD6VWIJH.js";import"./chunk.6DVUOXAJ.js";import"./chunk.OIJKNJBT.js";import{b as t}from"./chunk.GUJJLBMJ.js";async function g(e){typeof e!="function"&&(e=a),s.pageHeaderMain&&(s.pageHeaderMain.innerHTML=`
        <div class="header-with-back-button">
            <button class="header-back-btn" data-action="history-back" aria-label="${t("common.back")}">${n.back}</button>
            <h2 id="page-title">${t("settings.group.client.title")}</h2>
        </div>`);let i=document.getElementById("settings-screen");i&&(i.innerHTML=`
        <section class="nui-section settings-client-option">
            <label class="settings-switch-row nui-toggle">
                <span class="settings-switch-copy nui-toggle-label">
                    <span class="settings-client-option-title">${t("settings.client.always_latest")}</span>
                    <span class="settings-help-text nui-help-text">${t("settings.client.description")}</span>
                </span>
                <input type="checkbox" id="settings-client-always-latest" role="switch">
                <span class="settings-toggle-track" aria-hidden="true"></span>
            </label>
        </section>
        <section class="nui-section settings-client" aria-labelledby="settings-client-title">
            <h4 class="nui-section-title" id="settings-client-title">${t("settings.client.versions")}</h4>
            <div class="settings-client-versions-panel">
                <div class="settings-client-tabs nui-tabs" role="tablist" data-nui="tabs">
                    <button type="button" class="tab-button nui-tab active is-active" data-client-version-tab="stable" role="tab" aria-selected="true">${t("settings.client.tab.stable")}</button>
                    <button type="button" class="tab-button nui-tab" data-client-version-tab="unstable" role="tab" aria-selected="false">${t("settings.client.tab.unstable")}</button>
                    <button type="button" class="tab-button nui-tab" data-client-version-tab="all" role="tab" aria-selected="false">${t("settings.client.tab.all")}</button>
                </div>
                <ul id="settings-client-versions" class="settings-client-version-list nui-list nui-list--flush"></ul>
            </div>
            <div class="settings-client-footer">
                <p id="settings-client-status" class="settings-client-status settings-help-text nui-help-text" role="status" aria-live="polite"></p>
                <div class="settings-client-actions">
                    <button type="button" id="settings-client-check" class="settings-secondary-button nui-button-secondary">${t("settings.client.check_update")}</button>
                </div>
            </div>
        </section>`,e("settings-screen"),document.body.classList.add("client-versions-screen"),l(()=>document.body.classList.remove("client-versions-screen")),await c())}export{g as showClientVersionsScreen};
//# sourceMappingURL=clientVersionsScreen.PN335ARU.js.map
