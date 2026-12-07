import{activateScreen as n,onScreenCleanup as a}from"../screenManager.js";import{t}from"../modules/i18n.js";import{DOM as i}from"../dom.js";import{ICONS as l}from"../icons.js";import{loadClientSettings as c}from"../modules/clientVersion.js";async function p(e){typeof e!="function"&&(e=n),i.pageHeaderMain&&(i.pageHeaderMain.innerHTML=`
        <div class="header-with-back-button">
            <button class="header-back-btn" data-action="history-back" aria-label="${t("common.back")}">${l.back}</button>
            <h2 id="page-title">${t("settings.group.client.title")}</h2>
        </div>`);const s=document.getElementById("settings-screen");s&&(s.innerHTML=`
        <section class="nui-section settings-client" aria-label="${t("settings.group.client.title")}">
            <p class="settings-help-text nui-help-text">${t("settings.client.description")}</p>
            <div class="settings-client-option">
                <label><input type="checkbox" id="settings-client-always-latest"> ${t("settings.client.always_latest")}</label>
            </div>
            <div class="settings-client-tabs nui-tabs" role="tablist" data-nui="tabs">
                <button type="button" class="tab-button nui-tab active is-active" data-client-version-tab="stable" role="tab" aria-selected="true">Stable</button>
                <button type="button" class="tab-button nui-tab" data-client-version-tab="unstable" role="tab" aria-selected="false">Unstable</button>
                <button type="button" class="tab-button nui-tab" data-client-version-tab="all" role="tab" aria-selected="false">All</button>
            </div>
            <ul id="settings-client-versions" class="settings-client-version-list nui-list nui-list--flush"></ul>
            <p id="settings-client-status" class="settings-help-text nui-help-text" role="status" aria-live="polite"></p>
            <div class="settings-client-actions">
                <button type="button" id="settings-client-check" class="settings-secondary-button nui-button-secondary">${t("settings.client.check_update")}</button>
            </div>
        </section>`,e("settings-screen"),document.body.classList.add("client-versions-screen"),a(()=>document.body.classList.remove("client-versions-screen")),await c())}export{p as showClientVersionsScreen};
