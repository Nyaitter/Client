import"./chunk.J4BMHLB3.js";import{a as j}from"./chunk.T4ULISAH.js";import{m as B}from"./chunk.H7CRTALV.js";import"./chunk.XCXFH75O.js";import"./chunk.2KSN2RPC.js";import{b as F}from"./chunk.LTWQ2BBR.js";import"./chunk.LZAJQCBG.js";import"./chunk.LEPFCXFR.js";import"./chunk.MBJGNCBF.js";import"./chunk.F52DGDJF.js";import"./chunk.YP5K273W.js";import"./chunk.632ELEGI.js";import"./chunk.FE3TV32L.js";import"./chunk.6HKSLBRM.js";import"./chunk.SKKG3OTB.js";import"./chunk.R74GZN6J.js";import{o as I}from"./chunk.CZTE6B5Q.js";import{P as k,Q as T,S as q,j as w,l as C,m as v}from"./chunk.XKEYEQSK.js";import"./chunk.5TAK7P2M.js";import"./chunk.33FAJ2W7.js";import"./chunk.BIH5Y7CD.js";import"./chunk.DFZUERM2.js";import"./chunk.YD6VWIJH.js";import"./chunk.XAOYMQMA.js";import{b as x,c as U,e as X}from"./chunk.DKOMRFFE.js";import"./chunk.MO55OK44.js";import{D as R,K as _,R as H,v as y,x as K}from"./chunk.Z63WB7Q6.js";import{b as A}from"./chunk.3TCIABLW.js";import"./chunk.77NQ65KH.js";import"./chunk.B6G7BQ47.js";import{a as S}from"./chunk.WCGC2MRJ.js";import{b as i}from"./chunk.GUJJLBMJ.js";async function G(t){return(await j(t,{limit:1}))?.dm?.[0]}async function J(t,s){await Y(t,s),await s?.()}async function O(t,s,d,n){try{await globalThis.NyaitterClientInstance.dm.updateRoom(t,s),await J(t,d)}catch(a){y(a.message||i(n))}}async function P(t,s,d,n){let a=Number(s);if(d&&(!Number.isSafeInteger(a)||a<=0))return y(i("dm.valid_id_required"));try{let l=await G(t);if(!l)return;let b=(l.member||l.users||[]).map(Number);if(d&&b.includes(a))return y(i("dm.already_member"));let c=d?[...new Set([...b,a])]:b.filter(u=>u!==a);await globalThis.NyaitterClientInstance.dm.updateRoom(t,{member:c}),await B(t,c).catch(u=>console.error(u)),await J(t,n)}catch(l){y(l.message||i(d?"dm.member_add_failed":"dm.member_remove_failed"))}}async function W(t,s,d){if(await K(i(s?"dm.disband_confirm":"dm.leave_group_confirm")))try{let n=globalThis.NyaitterClientInstance.dm;s?await n.delete(t):await n.leave(t),A.dmManageModal.classList.add("hidden"),X("dm-manage"),window.location.hash="#dm",await F(),await d?.()}catch(n){y(n.message||i(s?"dm.disband_failed":"dm.leave_group_failed"))}}function V(t,s,d){let n=typeof t?.icon_data=="string"&&t.icon_data.trim()!==""?t.icon_data.trim():null;if(n)return`<img ${C(n)} class="dm-list-item-avatar nui-avatar" alt="">`;let a=Array.isArray(s)?s.filter(Boolean):[];if(a.length===0)return d?`<img ${w(d)} ${v(d)} class="dm-list-item-avatar nui-avatar" alt="">`:"";if(a.length===1)return`<img ${w(a[0])} ${v(a[0])} class="dm-list-item-avatar nui-avatar" alt="">`;let l=new Map(a.map(p=>[Number(p.id),p])),c=(Array.isArray(t?.icon_member_ids)&&t.icon_member_ids.length>0?t.icon_member_ids:a.map(p=>p.id)).map(p=>l.get(Number(p))).filter(Boolean).slice(0,3);if(c.length<=1){let p=c[0]||a[0];return`<img ${v(p)} class="dm-list-item-avatar nui-avatar" alt="">`}let u=c.slice(1),$=u.length===1?`<img ${v(u[0])} class="dm-composite-sub dm-composite-sub-right" alt="">`:`<img ${v(u[0])} class="dm-composite-sub dm-composite-sub-center" alt="">
            <img ${v(u[1])} class="dm-composite-sub dm-composite-sub-right" alt="">`;return`<div class="dm-group-avatar-composite">
            <img ${v(c[0])} class="dm-composite-main" alt="">
            ${$}
        </div>`}function z(){A.dmManageModal.classList.add("hidden"),U("dm-manage")}async function Y(t,s=null){let d=A.dmManageModal,n=A.dmManageModalContent;if(!(!d||!n)){H(!0);try{let a=await G(t);if(!a)throw new Error(i("dm.info_fetch_failed"));let l=S()?.id,b=Number(a.host_id??a.host)===Number(l),c=(a.member||a.users||[]).map(Number),u=await globalThis.NyaitterClientInstance.users.getBatch(c).catch(()=>null),$=Array.isArray(u?.users)?u.users:null;if($){for(let e of $)e&&Number.isInteger(Number(e.id))&&k(e);T($)}let p=($||c.map(e=>q(e)).filter(Boolean)).filter(e=>Number(e.id)!==Number(l));n.innerHTML=`
            <div class="dm-modal-body nui-modal-body">
                <div class="modal-heading">
                    <h3 id="dm-manage-modal-title" class="nui-modal-title">${i("dm.manage_title")}</h3>
                </div>
                ${b?`
                <div class="nui-field">
                    <label for="dm-manage-title-input">${i("dm.group_name_label")}</label>
                    <input id="dm-manage-title-input" class="nui-input" type="text" value="${_(a.title||"")}" placeholder="${i("dm.title_unset_placeholder")}">
                </div>`:a.title?`
                <div class="nui-field">
                    <label>${i("dm.group_name_label")}</label>
                    <p class="dm-manage-title-text">${I(_(a.title))}</p>
                </div>`:""}
                ${b?`
                <div class="dm-manage-section">
                    <h4 class="nui-section-title">${i("dm.icon_heading")}</h4>
                    <div class="dm-manage-icon-row">
                        <button type="button" class="dm-manage-icon-preview" id="dm-manage-icon-pick-btn" title="${i("group.icon_select_title")}" aria-label="${i("group.icon_select_title")}">${V(a,p,S())}</button>
                        ${a.icon_data?`<div class="dm-manage-icon-actions"><button type="button" id="dm-manage-icon-remove-btn" class="nui-button-secondary" data-nui="button-secondary">${i("dm.icon_remove")}</button></div>`:""}
                        <input type="file" id="dm-manage-icon-input" accept="image/*" hidden>
                    </div>
                </div>`:""}
                <div class="dm-manage-section">
                    <h4 class="nui-section-title">${i("dm.members_heading",{count:c.length})}</h4>
                    <div class="dm-manage-member-list nui-list" data-nui="list"></div>
                </div>
                ${b?`
                <div class="dm-manage-section">
                    <div class="nui-field">
                        <label for="dm-manage-add-input">${i("dm.add_member_label")}</label>
                        <input id="dm-manage-add-input" class="nui-input" type="text" placeholder="${i("dmscreen.search_placeholder")}">
                    </div>
                    <div class="dm-manage-add-results nui-list" data-nui="list"></div>
                </div>`:""}
                <div class="dm-manage-actions-footer nui-actions">
                    <button type="button" id="dm-manage-leave-btn" class="nui-button-danger" data-nui="button-danger">${i("dm.leave_group_button")}</button>
                    ${b?`<button type="button" id="dm-manage-disband-btn" class="nui-button-danger" data-nui="button-danger">${i("dm.disband_button")}</button>`:""}
                </div>
            </div>
        `;let Q=n.querySelector(".dm-manage-member-list");c.forEach(e=>{let m=q(e)||{id:e,name:`user${e}`},o=Number(a.host_id??a.host)===Number(e),g=Number(e)===Number(l),h=document.createElement("div");h.className="dm-manage-member-item nui-list-item nui-row",h.setAttribute("data-nui","list-item"),h.innerHTML=`
                <img ${w(m)} ${v(m)} class="user-icon nui-avatar" alt="">
                <div class="nui-list-copy">
                    <span class="nui-list-title">${I(_(m.name))}</span>
                    <span class="nui-list-meta">${_(R(m))}</span>
                </div>
                ${o?`<span class="nui-badge nui-badge-accent">${i("dm.host_badge")}</span>`:""}
                ${b&&!g?`
                <div class="dm-manage-member-actions">
                    <button type="button" class="set-host-btn nui-button-secondary" data-nui="button-secondary" data-uid="${e}">${i("dm.make_host_button")}</button>
                    <button type="button" class="remove-member-btn nui-button-danger" data-nui="button-danger" data-uid="${e}">${i("post.delete")}</button>
                </div>`:""}
            `,Q.appendChild(h)});let L=n.querySelector("#dm-manage-add-input"),M=n.querySelector(".dm-manage-add-results");if(L&&M){let e;L.addEventListener("input",()=>{clearTimeout(e),e=setTimeout(async()=>{let m=L.value.trim();if(m.length<1){M.innerHTML="";return}let o=await globalThis.NyaitterClientInstance.users.search({query:m,limit:8}).catch(()=>null),g=Array.isArray(o?.users)?o.users:[];for(let r of g)r&&Number.isInteger(Number(r.id))&&k(r);let h=(g||[]).filter(r=>!c.includes(Number(r.id)));h.length>0?(T(h),M.innerHTML=h.map(r=>`
                        <div class="dm-search-user-item nui-list-item" data-nui="list-item" data-user-id="${_(String(r.id))}">
                            <img ${w(r)} ${v(r)} class="user-icon dm-search-user-icon nui-avatar" alt="">
                            <div class="dm-search-user-info nui-list-copy">
                                <span class="dm-search-user-name nui-list-title">${I(_(r.name))}</span>
                                <span class="dm-search-user-handle nui-list-meta">${_(R(r))}</span>
                            </div>
                        </div>`).join("")):M.innerHTML=`<div class="dm-search-empty nui-empty-text">${i("dmscreen.no_matching_users")}</div>`},250)}),M.addEventListener("click",m=>{let o=m.target.closest("[data-user-id]");o&&P(t,o.dataset.userId,!0,s)})}n.querySelectorAll(".set-host-btn").forEach(e=>{e.addEventListener("click",()=>{O(t,{hostId:Number(e.dataset.uid)},s,"dm.host_change_failed")})}),n.querySelectorAll(".remove-member-btn").forEach(e=>{e.addEventListener("click",()=>{P(t,e.dataset.uid,!1,s)})}),n.querySelector("#dm-manage-leave-btn")?.addEventListener("click",()=>{W(t,!1,s)}),n.querySelector("#dm-manage-disband-btn")?.addEventListener("click",()=>{W(t,!0,s)});let N=n.querySelector("#dm-manage-title-input");if(N){let e=a.title||"",m=async()=>{let o=N.value.trim();if(!(!o||o===e))try{await globalThis.NyaitterClientInstance.dm.updateRoom(t,{title:o}),await s?.(),e=o}catch(g){y(g.message||i("dm.title_update_failed"))}};N.addEventListener("blur",()=>{m()}),N.addEventListener("keydown",o=>{o.key==="Enter"&&(o.preventDefault(),N.blur())})}let D=n.querySelector("#dm-manage-icon-input");n.querySelector("#dm-manage-icon-pick-btn")?.addEventListener("click",()=>D?.click()),D?.addEventListener("change",()=>{let e=D.files?.[0];if(!e||!e.type.startsWith("image/"))return;let m=new FileReader;m.onload=o=>{let g=new Image;g.onload=async()=>{let{width:r,height:f}=g;(r>300||f>300)&&(r>f?(f=Math.round(f*300/r),r=300):(r=Math.round(r*300/f),f=300));let E=document.createElement("canvas");E.width=r,E.height=f,E.getContext("2d").drawImage(g,0,0,r,f),await O(t,{iconData:E.toDataURL(e.type)},s,"dm.icon_update_failed")},g.src=o.target.result},m.readAsDataURL(e)}),n.querySelector("#dm-manage-icon-remove-btn")?.addEventListener("click",()=>{O(t,{iconData:""},s,"dm.icon_update_failed")}),d.querySelector(".modal-close-btn")?.addEventListener("click",z),d.classList.remove("hidden"),x("dm-manage",z)}catch(a){y(a.message||i("dm.manage_show_failed"))}finally{H(!1)}}}export{Y as openDmManageModal};
//# sourceMappingURL=dmModals.WKMLRVOH.js.map
