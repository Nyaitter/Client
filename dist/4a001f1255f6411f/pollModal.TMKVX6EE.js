import{f as r,t as _}from"./chunk.H4UMV4MC.js";import"./chunk.YD6VWIJH.js";import"./chunk.HODJ4QF3.js";import{b as t}from"./chunk.GUJJLBMJ.js";import"./chunk.OIJKNJBT.js";var f={};function H(a){f=a}function z(a,y=null){let g=document.getElementById("create-poll-modal");g&&g.remove();let l=document.createElement("div");l.id="create-poll-modal",l.className="modal-overlay nui-modal-backdrop",l.setAttribute("role","dialog"),l.setAttribute("aria-modal","true");let n=y&&(a._attachedPolls||[]).find(e=>e.id===y)||null,L=n?.title||"",s=n?.options&&n.options.length>=2?n.options.map(e=>e.text):["",""],E=n?.allow_multiple||!1,A=n?.allow_other||!1,D=n?.show_results_before_voting??!0;l.innerHTML=`
        <div class="poll-modal-content nui-modal">
            <button type="button" class="modal-close-btn" id="poll-modal-close-btn">\xD7</button>
            <div class="poll-modal-title nui-modal-title">${t("post.poll_create")}</div>
            
            <div class="poll-field-group">
                <label class="poll-field-label" for="poll-title-input">${t("post.poll_title_label")}</label>
                <input type="text" id="poll-title-input" class="poll-text-input nui-input" placeholder="${t("post.poll_title_placeholder")}" value="${_(L)}">
            </div>

            <div class="poll-field-group">
                <label class="poll-field-label">${t("post.poll_options_label")}</label>
                <div class="poll-options-list" id="poll-options-list"></div>
                <button type="button" class="poll-add-option-btn" id="poll-add-option-btn">${t("post.poll_add_option")}</button>
            </div>

            <div class="poll-field-group">
                <label class="poll-field-label">${t("post.poll_duration_label")}</label>
                <div class="poll-duration-tabs">
                    <button type="button" class="poll-duration-tab-btn active" data-duration-tab="relative">${t("post.poll_duration_relative")}</button>
                    <button type="button" class="poll-duration-tab-btn" data-duration-tab="absolute">${t("post.schedule_absolute")}</button>
                    <button type="button" class="poll-duration-tab-btn" data-duration-tab="unlimited">${t("post.poll_unlimited")}</button>
                </div>
                <div id="poll-duration-relative" class="poll-duration-content">
                    <select id="poll-relative-select" class="poll-text-input nui-input">
                        <option value="1h">${t("post.duration_1h")}</option>
                        <option value="6h">${t("post.duration_6h")}</option>
                        <option value="12h">${t("post.duration_12h")}</option>
                        <option value="1d" selected>${t("post.duration_1d")}</option>
                        <option value="3d">${t("post.duration_3d")}</option>
                        <option value="7d">${t("post.duration_7d")}</option>
                    </select>
                </div>
                <div id="poll-duration-absolute" class="poll-duration-content hidden">
                    <input type="datetime-local" id="poll-datetime-input" class="poll-text-input nui-input">
                </div>
                <div id="poll-duration-unlimited" class="poll-duration-content hidden">
                    <p style="font-size: 0.85rem; color: var(--secondary-text-color); margin: 0.4rem 0;">${t("post.poll_unlimited_desc")}</p>
                </div>
            </div>

            <div class="poll-field-group">
                <label class="poll-field-label">${t("post.poll_settings_label")}</label>
                <label class="poll-checkbox-label">
                    <input type="checkbox" id="poll-allow-multiple" ${E?"checked":""}>
                    <span>${t("post.poll_allow_multiple")}</span>
                </label>
                <label class="poll-checkbox-label">
                    <input type="checkbox" id="poll-allow-other" ${A?"checked":""}>
                    <span>${t("post.poll_allow_other")}</span>
                </label>
                <label class="poll-checkbox-label">
                    <input type="checkbox" id="poll-show-results" ${D?"checked":""}>
                    <span>${t("post.poll_show_results_before")}</span>
                </label>
            </div>

            <div class="poll-modal-actions">
                <button type="button" class="poll-btn-cancel nui-button-secondary" data-nui="button-secondary" id="poll-btn-cancel">${t("common.cancel")}</button>
                <button type="button" class="poll-btn-submit nui-button" data-nui="button" id="poll-btn-submit">${t("post.poll_add")}</button>
            </div>
        </div>
    `,document.body.appendChild(l);let b=l.querySelector("#poll-options-list"),v=l.querySelector("#poll-add-option-btn"),O=l.querySelector("#poll-title-input");function h(){b.innerHTML="",s.forEach((e,o)=>{let i=document.createElement("div");i.className="poll-option-input-row",i.innerHTML=`
                <input type="text" class="poll-text-input poll-opt-input nui-input" placeholder="${t("post.poll_option_placeholder",{n:o+1})}" value="${_(e)}">
                ${s.length>2?`<button type="button" class="poll-option-remove-btn" title="${t("post.delete")}">\xD7</button>`:""}
            `,i.querySelector(".poll-opt-input").addEventListener("input",m=>{s[o]=m.target.value}),i.querySelector(".poll-option-remove-btn")?.addEventListener("click",()=>{s.splice(o,1),h()}),b.appendChild(i)}),s.length>=10?v.classList.add("hidden"):v.classList.remove("hidden")}h(),v.addEventListener("click",()=>{if(s.length<10){s.push(""),h();let e=b.querySelectorAll(".poll-opt-input");e[e.length-1]?.focus()}});let u="relative",w=l.querySelectorAll(".poll-duration-tab-btn"),$={relative:l.querySelector("#poll-duration-relative"),absolute:l.querySelector("#poll-duration-absolute"),unlimited:l.querySelector("#poll-duration-unlimited")};w.forEach(e=>{e.addEventListener("click",()=>{u=e.dataset.durationTab,w.forEach(o=>o.classList.toggle("active",o===e)),Object.keys($).forEach(o=>{$[o].classList.toggle("hidden",o!==u)})})});let S=l.querySelector("#poll-datetime-input"),k=new Date(Date.now()+24*3600*1e3),T=k.getTimezoneOffset()*6e4;S.value=new Date(k.getTime()-T).toISOString().slice(0,16);let c=()=>l.remove();l.querySelector("#poll-modal-close-btn").addEventListener("click",c),l.querySelector("#poll-btn-cancel").addEventListener("click",c),l.addEventListener("click",e=>{e.target===l&&c()}),l.querySelector("#poll-btn-submit").addEventListener("click",()=>{let e=O.value.trim(),o=s.map((p,d)=>({id:d+1,text:p.trim()})).filter(p=>p.text.length>0);if(o.length<2)return r(t("post.poll_options_required"));let i=null;if(u==="relative"){let p=l.querySelector("#poll-relative-select").value,d=Date.now(),x={"1h":1*3600*1e3,"6h":6*3600*1e3,"12h":12*3600*1e3,"1d":24*3600*1e3,"3d":3*24*3600*1e3,"7d":7*24*3600*1e3};i=new Date(d+(x[p]||x["1d"])).toISOString()}else if(u==="absolute"){let p=S.value;if(!p)return r(t("post.poll_deadline_required"));let d=new Date(p);if(d.getTime()<=Date.now())return r(t("post.poll_future_required"));i=d.toISOString()}else i=null;let m=l.querySelector("#poll-allow-multiple").checked,M=l.querySelector("#poll-allow-other").checked,P=l.querySelector("#poll-show-results").checked,q={title:e||t("post.poll_fallback"),options:o,allow_multiple:m,allow_other:M,show_results_before_voting:P,expires_at:i};n?Object.assign(n,q):(Array.isArray(a._attachedPolls)||(a._attachedPolls=[]),a._attachedPolls.push({id:f.generateComposerAttachmentId(a),...q})),f.renderPollAttachmentPreviews(a),c()})}export{z as openCreatePollModal,H as registerPollModalDeps};
//# sourceMappingURL=pollModal.TMKVX6EE.js.map
