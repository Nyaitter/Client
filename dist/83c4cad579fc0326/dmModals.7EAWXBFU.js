import{b as U,c as H,e as x}from"./chunk.MRVILLVJ.js";import"./chunk.4U73SDI3.js";import{F as j,G as F,J as B}from"./chunk.7QKQKADA.js";import"./chunk.V6HLRXEG.js";import{a as C}from"./chunk.6FO343N2.js";import{m as X}from"./chunk.U2ORXJLT.js";import"./chunk.XCXFH75O.js";import"./chunk.2KSN2RPC.js";import{e as K}from"./chunk.KZQLFDWV.js";import"./chunk.MN6TFDLQ.js";import"./chunk.OGBRNXER.js";import"./chunk.BI74IJG5.js";import"./chunk.VWVXEFVU.js";import"./chunk.MVXPDV2W.js";import"./chunk.5LUUFGHF.js";import"./chunk.ZC2R6RGO.js";import"./chunk.QBMOICTJ.js";import"./chunk.OKPA4XI2.js";import"./chunk.2AA6JTGF.js";import"./chunk.UBYJMVKN.js";import"./chunk.Y4ABEQLJ.js";import"./chunk.OFFPQCCC.js";import"./chunk.55VQBDUZ.js";import"./chunk.A3J54ZPF.js";import"./chunk.PZOTYJE4.js";import"./chunk.P7ZKZO3H.js";import{o as w}from"./chunk.GIQM7QQ2.js";import{C as S,Z as I,_ as k,aa as T,r as L}from"./chunk.OJ2ASE7X.js";import{B as P,G as R,M as p,T as q,z as v}from"./chunk.B4EQXXC4.js";import{c as M}from"./chunk.JPW6ZBFX.js";import"./chunk.Y7BFAIUN.js";import"./chunk.33FAJ2W7.js";import"./chunk.VEBRAVI5.js";import"./chunk.DFZUERM2.js";import"./chunk.AZJ6TTJ7.js";import"./chunk.YD6VWIJH.js";import"./chunk.HABZBCDR.js";import"./chunk.XKZOPHV2.js";import"./chunk.AXIGB5UZ.js";import"./chunk.JAM33BJG.js";import{b as t}from"./chunk.GUJJLBMJ.js";import{a as D}from"./chunk.JQK4DDU3.js";import"./chunk.UE7AA56Q.js";async function J(a){return(await C(a,{limit:1}))?.dm?.[0]}async function Q(a,s){await Z(a,s),await s?.()}async function O(a,s,m,i){try{await globalThis.NyaitterClientInstance.dm.updateRoom(a,s),await Q(a,m)}catch(n){v(n.message||t(i))}}async function W(a,s,m,i){let n=Number(s);if(m&&(!Number.isSafeInteger(n)||n<=0))return v(t("dm.valid_id_required"));try{let b=await J(a);if(!b)return;let l=(b.member||b.users||[]).map(Number);if(m&&l.includes(n))return v(t("dm.already_member"));let g=m?[...new Set([...l,n])]:l.filter(f=>f!==n);await globalThis.NyaitterClientInstance.dm.updateRoom(a,{member:g}),await X(a,g).catch(f=>console.error(f)),await Q(a,i)}catch(b){v(b.message||t(m?"dm.member_add_failed":"dm.member_remove_failed"))}}async function z(a,s,m){if(await P(t(s?"dm.disband_confirm":"dm.leave_group_confirm")))try{let i=globalThis.NyaitterClientInstance.dm;s?await i.delete(a):await i.leave(a),M.dmManageModal.classList.add("hidden"),x("dm-manage"),window.location.hash="#dm",await K(),await m?.()}catch(i){v(i.message||t(s?"dm.disband_failed":"dm.leave_group_failed"))}}function G(){M.dmManageModal.classList.add("hidden"),H("dm-manage")}async function Z(a,s=null){let m=M.dmManageModal,i=M.dmManageModalContent;if(!(!m||!i)){q(!0);try{let n=await J(a);if(!n)throw new Error(t("dm.info_fetch_failed"));let b=D()?.id,l=Number(n.host_id??n.host)===Number(b),g=(n.member||n.users||[]).map(Number),f=await globalThis.NyaitterClientInstance.users.getBatch(g).catch(()=>null),N=Array.isArray(f?.users)?f.users:null;if(N){for(let e of N)e&&Number.isInteger(Number(e.id))&&I(e);k(N)}let V=j({...n,member:g},D(),T);B(n),i.innerHTML=`
            <div class="dm-modal-body nui-modal-body">
                <div class="modal-heading">
                    <h3 id="dm-manage-modal-title" class="nui-modal-title">${t("dm.manage_title")}</h3>
                </div>
                ${l?`
                <div class="nui-field">
                    <label for="dm-manage-title-input">${t("dm.group_name_label")}</label>
                    <input id="dm-manage-title-input" class="nui-input" type="text" value="${p(n.title||"")}" placeholder="${t("dm.title_unset_placeholder")}">
                </div>`:n.title?`
                <div class="nui-field">
                    <label>${t("dm.group_name_label")}</label>
                    <p class="dm-manage-title-text">${w(p(n.title))}</p>
                </div>`:""}
                ${l?`
                <div class="dm-manage-section">
                    <h4 class="nui-section-title">${t("dm.icon_heading")}</h4>
                    <div class="dm-manage-icon-row">
                        <button type="button" class="dm-manage-icon-preview" id="dm-manage-icon-pick-btn" title="${t("group.icon_select_title")}" aria-label="${t("group.icon_select_title")}">${F(V)}</button>
                        ${n.icon_data?`<div class="dm-manage-icon-actions"><button type="button" id="dm-manage-icon-remove-btn" class="nui-button-secondary" data-nui="button-secondary">${t("dm.icon_remove")}</button></div>`:""}
                        <input type="file" id="dm-manage-icon-input" accept="image/*" hidden>
                    </div>
                </div>`:""}
                <div class="dm-manage-section">
                    <h4 class="nui-section-title">${t("dm.members_heading",{count:g.length})}</h4>
                    <div class="dm-manage-member-list nui-list" data-nui="list"></div>
                </div>
                ${l?`
                <div class="dm-manage-section">
                    <div class="nui-field">
                        <label for="dm-manage-add-input">${t("dm.add_member_label")}</label>
                        <input id="dm-manage-add-input" class="nui-input" type="text" placeholder="${t("dmscreen.search_placeholder")}">
                    </div>
                    <div class="dm-manage-add-results nui-list" data-nui="list"></div>
                </div>`:""}
                <div class="dm-manage-actions-footer nui-actions">
                    <button type="button" id="dm-manage-leave-btn" class="nui-button-danger" data-nui="button-danger">${t("dm.leave_group_button")}</button>
                    ${l?`<button type="button" id="dm-manage-disband-btn" class="nui-button-danger" data-nui="button-danger">${t("dm.disband_button")}</button>`:""}
                </div>
            </div>
        `;let Y=i.querySelector(".dm-manage-member-list");g.forEach(e=>{let d=T(e)||{id:e,name:`user${e}`},o=Number(n.host_id??n.host)===Number(e),c=Number(e)===Number(b),u=document.createElement("div");u.className="dm-manage-member-item nui-list-item nui-row",u.setAttribute("data-nui","list-item"),u.innerHTML=`
                <img ${L(d)} ${S(d)} class="user-icon nui-avatar" alt="">
                <div class="nui-list-copy">
                    <span class="nui-list-title">${w(p(d.name))}</span>
                    <span class="nui-list-meta">${p(R(d))}</span>
                </div>
                ${o?`<span class="nui-badge nui-badge-accent">${t("dm.host_badge")}</span>`:""}
                ${l&&!c?`
                <div class="dm-manage-member-actions">
                    <button type="button" class="set-host-btn nui-button-secondary" data-nui="button-secondary" data-uid="${e}">${t("dm.make_host_button")}</button>
                    <button type="button" class="remove-member-btn nui-button-danger" data-nui="button-danger" data-uid="${e}">${t("post.delete")}</button>
                </div>`:""}
            `,Y.appendChild(u)});let E=i.querySelector("#dm-manage-add-input"),y=i.querySelector(".dm-manage-add-results");if(E&&y){let e;E.addEventListener("input",()=>{clearTimeout(e),e=setTimeout(async()=>{let d=E.value.trim();if(d.length<1){y.innerHTML="";return}let o=await globalThis.NyaitterClientInstance.users.search({query:d,limit:8}).catch(()=>null),c=Array.isArray(o?.users)?o.users:[];for(let r of c)r&&Number.isInteger(Number(r.id))&&I(r);let u=(c||[]).filter(r=>!g.includes(Number(r.id)));u.length>0?(k(u),y.innerHTML=u.map(r=>`
                        <div class="dm-search-user-item nui-list-item" data-nui="list-item" data-user-id="${p(String(r.id))}">
                            <img ${L(r)} ${S(r)} class="user-icon dm-search-user-icon nui-avatar" alt="">
                            <div class="dm-search-user-info nui-list-copy">
                                <span class="dm-search-user-name nui-list-title">${w(p(r.name))}</span>
                                <span class="dm-search-user-handle nui-list-meta">${p(R(r))}</span>
                            </div>
                        </div>`).join("")):y.innerHTML=`<div class="dm-search-empty nui-empty-text">${t("dmscreen.no_matching_users")}</div>`},250)}),y.addEventListener("click",d=>{let o=d.target.closest("[data-user-id]");o&&W(a,o.dataset.userId,!0,s)})}i.querySelectorAll(".set-host-btn").forEach(e=>{e.addEventListener("click",()=>{O(a,{hostId:Number(e.dataset.uid)},s,"dm.host_change_failed")})}),i.querySelectorAll(".remove-member-btn").forEach(e=>{e.addEventListener("click",()=>{W(a,e.dataset.uid,!1,s)})}),i.querySelector("#dm-manage-leave-btn")?.addEventListener("click",()=>{z(a,!1,s)}),i.querySelector("#dm-manage-disband-btn")?.addEventListener("click",()=>{z(a,!0,s)});let _=i.querySelector("#dm-manage-title-input");if(_){let e=n.title||"",d=async()=>{let o=_.value.trim();if(!(!o||o===e))try{await globalThis.NyaitterClientInstance.dm.updateRoom(a,{title:o}),await s?.(),e=o}catch(c){v(c.message||t("dm.title_update_failed"))}};_.addEventListener("blur",()=>{d()}),_.addEventListener("keydown",o=>{o.key==="Enter"&&(o.preventDefault(),_.blur())})}let A=i.querySelector("#dm-manage-icon-input");i.querySelector("#dm-manage-icon-pick-btn")?.addEventListener("click",()=>A?.click()),A?.addEventListener("change",()=>{let e=A.files?.[0];if(!e||!e.type.startsWith("image/"))return;let d=new FileReader;d.onload=o=>{let c=new Image;c.onload=async()=>{let{width:r,height:h}=c;(r>300||h>300)&&(r>h?(h=Math.round(h*300/r),r=300):(r=Math.round(r*300/h),h=300));let $=document.createElement("canvas");$.width=r,$.height=h,$.getContext("2d").drawImage(c,0,0,r,h),await O(a,{iconData:$.toDataURL(e.type)},s,"dm.icon_update_failed")},c.src=o.target.result},d.readAsDataURL(e)}),i.querySelector("#dm-manage-icon-remove-btn")?.addEventListener("click",()=>{O(a,{iconData:""},s,"dm.icon_update_failed")}),m.querySelector(".modal-close-btn")?.addEventListener("click",G),m.classList.remove("hidden"),U("dm-manage",G)}catch(n){v(n.message||t("dm.manage_show_failed"))}finally{q(!1)}}}export{Z as openDmManageModal};
//# sourceMappingURL=dmModals.7EAWXBFU.js.map
