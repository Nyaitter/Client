import{c as G}from"./chunk.QIVHIKXS.js";import{a as z}from"./chunk.NTMTDTIX.js";import{p as F}from"./chunk.PFZN23PB.js";import{n as x}from"./chunk.LHQ5T5FU.js";import"./chunk.4EMFOLYA.js";import{U as R,V as B,X,ba as J,ca as K,i as U,r as O}from"./chunk.RTGGAWGL.js";import"./chunk.EC6LACI4.js";import"./chunk.33FAJ2W7.js";import"./chunk.DQYB4OHL.js";import"./chunk.DFZUERM2.js";import{b as P,c as I}from"./chunk.DKOMRFFE.js";import{B as N,D as q,f as L,n as V,u as _}from"./chunk.GD36EVXQ.js";import{c as W}from"./chunk.MLWUGIJF.js";import"./chunk.YD6VWIJH.js";import"./chunk.6DVUOXAJ.js";import{a as $}from"./chunk.OIJKNJBT.js";import{b as a}from"./chunk.GUJJLBMJ.js";var h={};function ve(t){h=t}var M=null,H=null;function j(){return H||(H=import("./editor.RKMKQSL4.js").then(t=>(M=t,t),t=>{throw H=null,t})),H}function Z(t){return M?M.getMarkdownEditorValue(t):t instanceof HTMLTextAreaElement?String(t.value??"").replace(/\r\n?/g,`
`):t instanceof HTMLElement?(j(),String(t.textContent||"").replace(/\r\n?/g,`
`)):""}function ee(t,n){if(M){M.insertMarkdownEditorText(t,n);return}j().then(p=>p.insertMarkdownEditorText(t,n))}function te(t){return M?M.attachMarkdownContentEditor(t):t}function ae(t,n){if(M){M.setupMarkdownEditorPreviewButton(t,n);return}j().then(p=>p.setupMarkdownEditorPreviewButton(t,n))}function Q(){h.hideDmManageModal(),I("dm-manage")}async function Y(t,n=null){let p=q.dmManageModal,u=q.dmManageModalContent;if(!(!p||!u)){N(!0);try{let d=await h.fetchDmRoom(t,{limit:1});if(!d)throw new Error(a("dm.info_fetch_failed"));let m=$()?.id,i=Number(d.host_id??d.host)===Number(m),k=(d.member||d.users||[]).map(Number),A=await globalThis.NyaitterClientInstance.users.getBatch(k).catch(()=>null),f=Array.isArray(A?.users)?A.users:null;if(f){for(let e of f)e&&Number.isInteger(Number(e.id))&&R(e);B(f)}let D=(f||k.map(e=>X(e)).filter(Boolean)).filter(e=>Number(e.id)!==Number(m));u.innerHTML=`
            <div class="dm-modal-body nui-modal-body">
                <div class="modal-heading">
                    <h3 id="dm-manage-modal-title" class="nui-modal-title">${a("dm.manage_title")}</h3>
                </div>
                ${i?`
                <div class="nui-field">
                    <label for="dm-manage-title-input">${a("dm.group_name_label")}</label>
                    <input id="dm-manage-title-input" class="nui-input" type="text" value="${_(d.title||"")}" placeholder="${a("dm.title_unset_placeholder")}">
                </div>`:d.title?`
                <div class="nui-field">
                    <label>${a("dm.group_name_label")}</label>
                    <p class="dm-manage-title-text">${x(_(d.title))}</p>
                </div>`:""}
                ${i?`
                <div class="dm-manage-section">
                    <h4 class="nui-section-title">${a("dm.icon_heading")}</h4>
                    <div class="dm-manage-icon-row">
                        <button type="button" class="dm-manage-icon-preview" id="dm-manage-icon-pick-btn" title="${a("group.icon_select_title")}" aria-label="${a("group.icon_select_title")}">${h.getDmRoomAvatarHtml(d,D,$())}</button>
                        ${d.icon_data?`<div class="dm-manage-icon-actions"><button type="button" id="dm-manage-icon-remove-btn" class="nui-button-secondary" data-nui="button-secondary">${a("dm.icon_remove")}</button></div>`:""}
                        <input type="file" id="dm-manage-icon-input" accept="image/*" hidden>
                    </div>
                </div>`:""}
                <div class="dm-manage-section">
                    <h4 class="nui-section-title">${a("dm.members_heading",{count:k.length})}</h4>
                    <div class="dm-manage-member-list nui-list" data-nui="list"></div>
                </div>
                ${i?`
                <div class="dm-manage-section">
                    <div class="nui-field">
                        <label for="dm-manage-add-input">${a("dm.add_member_label")}</label>
                        <input id="dm-manage-add-input" class="nui-input" type="text" placeholder="${a("dmscreen.search_placeholder")}">
                    </div>
                    <div class="dm-manage-add-results nui-list" data-nui="list"></div>
                </div>`:""}
                <div class="dm-manage-actions-footer nui-actions">
                    <button type="button" id="dm-manage-leave-btn" class="nui-button-danger" data-nui="button-danger">${a("dm.leave_group_button")}</button>
                    ${i?`<button type="button" id="dm-manage-disband-btn" class="nui-button-danger" data-nui="button-danger">${a("dm.disband_button")}</button>`:""}
                </div>
            </div>
        `;let S=u.querySelector(".dm-manage-member-list");k.forEach(e=>{let s=X(e)||{id:e,name:`user${e}`},o=Number(d.host_id??d.host)===Number(e),y=Number(e)===Number(m),w=document.createElement("div");w.className="dm-manage-member-item nui-list-item nui-row",w.setAttribute("data-nui","list-item"),w.innerHTML=`
                <img ${U(s)} ${O(s)} class="user-icon nui-avatar" alt="">
                <div class="nui-list-copy">
                    <span class="nui-list-title">${x(_(s.name))}</span>
                    <span class="nui-list-meta">${_(V(s))}</span>
                </div>
                ${o?`<span class="nui-badge nui-badge-accent">${a("dm.host_badge")}</span>`:""}
                ${i&&!y?`
                <div class="dm-manage-member-actions">
                    <button type="button" class="set-host-btn nui-button-secondary" data-nui="button-secondary" data-uid="${e}">${a("dm.make_host_button")}</button>
                    <button type="button" class="remove-member-btn nui-button-danger" data-nui="button-danger" data-uid="${e}">${a("post.delete")}</button>
                </div>`:""}
            `,S.appendChild(w)});let r=u.querySelector("#dm-manage-add-input"),l=u.querySelector(".dm-manage-add-results");if(r&&l){let e;r.addEventListener("input",()=>{clearTimeout(e),e=setTimeout(async()=>{let s=r.value.trim();if(s.length<1){l.innerHTML="";return}let o=await globalThis.NyaitterClientInstance.users.search({query:s,limit:8}).catch(()=>null),y=Array.isArray(o?.users)?o.users:[];for(let c of y)c&&Number.isInteger(Number(c.id))&&R(c);let w=(y||[]).filter(c=>!k.includes(Number(c.id)));w.length>0?(B(w),l.innerHTML=w.map(c=>`
                        <div class="dm-search-user-item nui-list-item" data-nui="list-item" data-user-id="${_(String(c.id))}">
                            <img ${U(c)} ${O(c)} class="user-icon dm-search-user-icon nui-avatar" alt="">
                            <div class="dm-search-user-info nui-list-copy">
                                <span class="dm-search-user-name nui-list-title">${x(_(c.name))}</span>
                                <span class="dm-search-user-handle nui-list-meta">${_(V(c))}</span>
                            </div>
                        </div>`).join("")):l.innerHTML=`<div class="dm-search-empty nui-empty-text">${a("dmscreen.no_matching_users")}</div>`},250)}),l.addEventListener("click",s=>{let o=s.target.closest("[data-user-id]");o&&h.handleAddDmMember(t,o.dataset.userId,n)})}u.querySelectorAll(".set-host-btn").forEach(e=>{e.addEventListener("click",()=>{h.handleSetHostDmMember(t,e.dataset.uid,n)})}),u.querySelectorAll(".remove-member-btn").forEach(e=>{e.addEventListener("click",()=>{h.handleRemoveDmMember(t,e.dataset.uid,n)})}),u.querySelector("#dm-manage-leave-btn")?.addEventListener("click",()=>{h.handleLeaveDm(t,n)}),u.querySelector("#dm-manage-disband-btn")?.addEventListener("click",()=>{h.handleDisbandDm(t,n)});let v=u.querySelector("#dm-manage-title-input");if(v){let e=d.title||"",s=async()=>{let o=v.value.trim();!o||o===e||await h.handleUpdateDmTitle(t,o,n)&&(e=o)};v.addEventListener("blur",()=>{s()}),v.addEventListener("keydown",o=>{o.key==="Enter"&&(o.preventDefault(),v.blur())})}let g=u.querySelector("#dm-manage-icon-input"),b=e=>{if(!e)return;let s=document.querySelector(`.dm-list-item[data-dm-id="${CSS.escape(String(t))}"] .dm-list-item-avatar-wrap`);if(!s)return;let o=s.querySelector(".dm-avatar-unread-badge");s.innerHTML=h.getDmRoomAvatarHtml({...d,icon_data:e.icon_data},D,$()),o&&s.appendChild(o)};u.querySelector("#dm-manage-icon-pick-btn")?.addEventListener("click",()=>g?.click()),g?.addEventListener("change",()=>{let e=g.files?.[0];if(!e||!e.type.startsWith("image/"))return;let s=new FileReader;s.onload=o=>{let y=new Image;y.onload=async()=>{let{width:c,height:E}=y;(c>300||E>300)&&(c>E?(E=Math.round(E*300/c),c=300):(c=Math.round(c*300/E),E=300));let T=document.createElement("canvas");T.width=c,T.height=E,T.getContext("2d").drawImage(y,0,0,c,E);try{let C=await globalThis.NyaitterClientInstance.dm.updateRoom(t,{iconData:T.toDataURL(e.type)});b(C?.dm),K(t),await Y(t,n),typeof n=="function"&&await n()}catch(C){L(C.message||a("dm.icon_update_failed"))}},y.src=o.target.result},s.readAsDataURL(e)}),u.querySelector("#dm-manage-icon-remove-btn")?.addEventListener("click",async()=>{try{let e=await globalThis.NyaitterClientInstance.dm.updateRoom(t,{iconData:""});b(e?.dm),K(t),await Y(t,n),typeof n=="function"&&await n()}catch(e){L(e.message||a("dm.icon_update_failed"))}}),p.querySelector(".modal-close-btn")?.addEventListener("click",()=>{Q()}),p.classList.remove("hidden"),P("dm-manage",Q)}catch(d){L(d.message||a("dm.manage_show_failed"))}finally{N(!1)}}}async function be(t,n,p=null,u=null){let d=q.editDmMessageModal,m=q.editDmMessageModalContent;if(!(!d||!m)){N(!0);try{let i=u&&String(u.id)===String(n)?u:null,k=J("conversation",String(t));if(!i){let r=G(k),l=Array.isArray(r?.dm)?r.dm[0]:r?.dm;i=(Array.isArray(l?.post)?l.post:Array.isArray(l?.messages)?l.messages:[]).find(g=>String(g.id)===String(n))}if(!i){let r=null;for(let l=0;l<10&&!i;l+=1){let v=await h.fetchDmRoomPage(t,{limit:100,before:r}).catch(()=>null);if(!h.isActiveDmConversation(t))return;if(!v)throw new Error(a("dm.messages_fetch_failed"));let g=Array.isArray(v.dm)?v.dm[0]:null,b=Array.isArray(g?.post)?g.post:[];if(i=b.find(e=>String(e.id)===String(n)),i||!g?.has_more_messages||b.length===0)break;r=b[0].id}}if(!i)throw new Error(a("dm.message_not_found"));if(Number(i.userid)!==Number($()?.id)||i.type!=="user"||i.deleted||i.deleted_at)throw new Error(a("dm.message_not_editable"));let A=i.content||i.message||"";if(i.e2e){let r=await F(t,i,$()?.id);if(r===null)throw new Error(a("dm.message_not_editable"));A=r}m.innerHTML=`
            <div class="dm-modal-body nui-modal-body">
                <div class="modal-heading">
                    <h3 id="edit-dm-modal-title" class="nui-modal-title">${a("dm.edit_message_title")}</h3>
                </div>
                <div class="dm-edit-content">
                    <div class="markdown-textarea-editor dm-edit-editor">
                        <textarea id="edit-dm-textarea" class="markdown-content-editor dm-edit-textarea" rows="4" spellcheck="true" data-markdown-content-editor data-server-input-limit="dm_content_length">${_(A)}</textarea>
                        <div class="markdown-editor-paint" aria-hidden="true">
                            <div class="markdown-editor-placeholder"></div>
                            <div class="markdown-editor-preview hidden"></div>
                            <div class="markdown-editor-selection"></div>
                            <div class="markdown-editor-composition"></div>
                            <div class="markdown-editor-caret"></div>
                        </div>
                    </div>
                    <div class="dm-edit-footer">
                        <div class="dm-edit-tools">
                            <button type="button" class="emoji-pic-button dm-edit-tool-btn" title="${a("dm.emoji_select_title")}">${W.emoji}</button>
                            <div id="emoji-picker" class="hidden"></div>
                        </div>
                        <div class="dm-edit-actions">
                            <button type="button" class="login-secondary-button dm-edit-cancel-btn nui-button-secondary" data-nui="button-secondary">${a("common.cancel")}</button>
                            <button type="button" id="update-dm-btn" class="settings-primary-button nui-button" data-nui="button">${a("common.save")}</button>
                        </div>
                    </div>
                </div>
            </div>
        `;let f=()=>{d.classList.add("hidden"),I("edit-dm-message")},D=m.querySelector(".emoji-pic-button");if(D){let r=null,l=!1;D.addEventListener("click",async v=>{v.stopPropagation();let g=m.querySelector("#emoji-picker");if(g&&!g.classList.contains("hidden")){g.classList.add("hidden");return}if(g&&r){g.classList.remove("hidden");return}if(!l){l=!0;try{r=await z({triggerButton:D,onEmojiSelect:e=>{let s=m.querySelector("#edit-dm-textarea");s&&e&&ee(s,e),m.querySelector("#emoji-picker")?.classList.add("hidden")},onClickOutside:()=>{m.querySelector("#emoji-picker")?.classList.add("hidden")}});let b=m.querySelector("#emoji-picker");b?(b.replaceWith(r),r.classList.remove("hidden")):m.querySelector(".dm-edit-tools")?.appendChild(r)}catch(b){console.error("\u7D75\u6587\u5B57\u30D4\u30C3\u30AB\u30FC\u306E\u521D\u671F\u5316\u306B\u5931\u6557\u3057\u307E\u3057\u305F:",b)}finally{l=!1}}})}await j();let S=m.querySelector("#edit-dm-textarea");S=te(S)||S,ae(m,S),m.querySelector("#update-dm-btn")?.addEventListener("click",async()=>{let r=Z(m.querySelector("#edit-dm-textarea")).trim(),l=Array.isArray(i.attachments)&&i.attachments.length>0;if(!r&&!(i.e2e&&l))return L(a("dm.message_required"));f(),await h.handleUpdateDmMessage(t,n,r,p,i)}),m.querySelector(".dm-edit-cancel-btn")?.addEventListener("click",()=>{f()}),d.querySelector(".modal-close-btn")?.addEventListener("click",()=>{f()}),d.classList.remove("hidden"),P("edit-dm-message",f)}catch(i){L(i.message||a("post.edit_load_failed"))}finally{N(!1)}}}export{be as openDmEditModal,Y as openDmManageModal,ve as registerDmModalsDeps};
//# sourceMappingURL=dmModals.DHNJESSD.js.map
