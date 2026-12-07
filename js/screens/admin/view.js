import{t}from"../../modules/i18n.js";import{DOM as S}from"../../dom.js";import{ICONS as v}from"../../icons.js";import{escapeHTML as r,getUserDisplayId as T,getUserIconUrl as F}from"../../utils/helpers.js";import{rankAvatarAttributes as E}from"../../modules/rankAvatarIntegration.js";const N=1440*60*1e3,M="admin-requests-container";function K(e){S.pageHeaderMain.innerHTML=`
        <div class="header-with-back-button">
            <button class="header-back-btn" data-action="history-back" aria-label="${t("admin.back_label")}">${v.back}</button>
            <h2 id="page-title">${r(e)}</h2>
        </div>`}function Q(e,n=M){e&&(e.innerHTML=`<div class="${n}"><div class="spinner" aria-label="${t("common.loading")}"></div></div>`)}function W(e,n,i=M){e&&(e.innerHTML=`<div class="${i}"><p class="error-message nui-empty-text">${r(n)}</p></div>`)}function z(e){return e?.assignment_type==="freeze_appeal"?{key:"freeze_appeal",label:t("admin.freeze_appeal_badge"),tone:"appeal",icon:v.shield}:e?.assignment_type==="verification_application"?{key:"verification_application",label:t("admin.verification_request_badge"),tone:"verify",icon:v.verify}:{key:"report",label:t("admin.report_badge"),tone:"report",icon:v.report}}function A(e){return{user:t("post.user_fallback"),post:t("composer.submit"),dm:"DM",dm_message:t("admin.kind_dm_message")}[e]||t("admin.target_content")}function H(e,n=Date.now()){if(!e)return t("settings.common.unknown_date");const i=new Date(e).getTime();if(!Number.isFinite(i))return t("settings.common.unknown_date");const s=n-i;if(s<=0)return t("admin.time_just_now");const o=60*1e3,l=60*o,d=24*l;return s<o?t("admin.time_just_now"):s<l?t("admin.time_minutes_ago",{count:Math.floor(s/o)}):s<d?t("admin.time_hours_ago",{count:Math.floor(s/l)}):s<30*d?t("admin.time_days_ago",{count:Math.floor(s/d)}):new Date(i).toLocaleDateString("ja-JP")}function q(e,n){const i=String(e??"").replace(/\s+/g," ").trim();return i.length<=n?i:`${i.slice(0,n)}\u2026`}function C(e){return e?e.name||T(e):""}function R(e){return e?T(e):""}function y(e,n=""){return e?`
        <span class="admin-request-subject">
            <span class="admin-request-avatar nui-avatar">
                <img src="${r(F(e))}" alt="" loading="lazy" decoding="async" ${E(e)}>
            </span>
            <span class="admin-request-subject__text">
                <strong>${r(C(e))}</strong>
                <span class="admin-request-subject__handle">${r(R(e))}</span>
                ${n?`<span class="admin-request-subject__sub">${r(n)}</span>`:""}
            </span>
        </span>`:""}function U(e,n){const i=n?.subjectUser||null;if(e.assignment_type==="verification_application")return y(i);if(e.assignment_type==="freeze_appeal"){const s=n?.freezeReason?`<span class="admin-request-card__excerpt">${r(q(n.freezeReason,130))}</span>`:"";return`${y(i,t("admin.subject_frozen_account"))}${s}`}if(e.target_kind==="post"){const s=n?.post?.content?`<span class="admin-request-card__excerpt">${r(q(n.post.content,170))}</span>`:"";return`${y(i)}${s}`}if(e.target_kind==="dm_message"){const s=n?.message?.content?`<span class="admin-request-card__excerpt">${r(q(n.message.content,170))}</span>`:"";return`${y(i)}${s}`}if(e.target_kind==="dm"){const s=(n?.dm?.members||[]).map(o=>C(o)).filter(Boolean).join("\u3001");return`<span class="admin-request-card__excerpt">${r(q(s||t("admin.dm_evidence_default"),170))}</span>`}return y(i)}function O(e,n,i){const s=[];return e.target_kind==="post"&&n?.post&&(n.post.mask&&s.push(`<span class="admin-request-flag admin-request-flag--mask nui-badge">${t("post.mask_title")}</span>`),n.post.lock&&s.push(`<span class="admin-request-flag admin-request-flag--lock nui-badge">${t("group.visibility.private")}</span>`)),i?.freeze&&s.push(`<span class="admin-request-flag admin-request-flag--freeze nui-badge nui-badge-danger">${t("admin.flag_freeze")}</span>`),i?.shadow&&s.push(`<span class="admin-request-flag admin-request-flag--shadow nui-badge">${t("profile.shadow_add")}</span>`),i?.verify&&s.push(`<span class="admin-request-flag admin-request-flag--verify nui-badge nui-badge-accent">${t("settings.verification.verified")}</span>`),s.join("")}function G(e,n={}){const{formatDate:i=()=>t("settings.common.unknown_date"),now:s=Date.now(),groupNames:o={}}=n,l=z(e),d=e.target_snapshot||{},m=d?.subjectUser||null,c=e.status==="resolved"?e.resolved_at||e.assigned_at||e.created_at:e.assigned_at||e.created_at,u=c?s-new Date(c).getTime():0,_=e.status!=="resolved"&&Number.isFinite(u)&&u>=N,k=l.key==="report"?`<span class="admin-request-target">${r(A(e.target_kind))}</span>`:"",h=e.group_id?o[e.group_id]:"",p=h?`<span class="admin-request-target">${r(h)}</span>`:"",g=l.key==="report"?t("admin.report_reason"):l.key==="freeze_appeal"?t("admin.card_label_appeal"):t("admin.card_label_application"),f=e.description?`<span class="admin-request-card__reason">
               <span class="admin-request-card__reason-label">${g}</span>
               ${r(q(e.description,150))}
           </span>`:"",b=O(e,d,m);return`
        <button type="button" class="admin-request-card admin-request-card--${l.tone}${_?" is-overdue":""} nui-card is-interactive" data-action="open-admin-report" data-report-id="${Number(e.id)}">
            <span class="admin-request-card__rail" aria-hidden="true"></span>
            <span class="admin-request-card__head">
                <span class="admin-request-badge admin-request-badge--${l.tone} nui-badge">
                    <span class="admin-request-badge__icon" aria-hidden="true">${l.icon}</span>${r(l.label)}
                </span>
                ${k}
                ${p}
                <span class="admin-request-card__time" title="${r(i(c))}">
                    ${_?`<span class="admin-request-card__overdue">${t("admin.overdue_label")}</span>`:""}
                    ${r(H(c,s))}
                </span>
            </span>
            ${U(e,d)}
            ${f}
            <span class="admin-request-card__foot">
                <span class="admin-request-card__id">${t("admin.request_number",{id:Number(e.id)})}</span>
                <span class="admin-request-card__flags">${b}</span>
            </span>
        </button>`}function X(e,n,i={}){if(!e)return;const{formatDate:s=()=>t("settings.common.unknown_date"),filter:o="all",onFilterChange:l=null,groupFilter:d="all",groupNames:m={},onGroupFilterChange:c=null,statusTab:u="active",onStatusTabChange:_=null,emptyMessage:k=null,now:h=Date.now()}=i,p={all:n.length,report:0,freeze_appeal:0,verification_application:0};for(const a of n)p[z(a).key]+=1;const g=[{key:"all",label:t("timeline.tab.all"),count:p.all},{key:"report",label:t("admin.report_badge"),count:p.report},{key:"freeze_appeal",label:t("admin.freeze_appeal_badge"),count:p.freeze_appeal},{key:"verification_application",label:t("admin.verification_request_badge"),count:p.verification_application}].filter(a=>a.key==="all"||a.count>0),f=new Map;let b=0;for(const a of n)a.group_id?f.set(a.group_id,(f.get(a.group_id)||0)+1):b+=1;const j=f.size===0?[]:[{key:"all",label:t("timeline.tab.all"),count:n.length},...b>0?[{key:"site",label:t("admin.filter_outside_group"),count:b}]:[],...[...f.entries()].sort((a,x)=>String(m[a[0]]||"").localeCompare(String(m[x[0]]||""))).map(([a,x])=>({key:a,label:m[a]||a,count:x}))],$=j.some(a=>a.key===d)?d:"all",w=g.some(a=>a.key===o)?o:"all",D=n.filter(a=>w==="all"||z(a).key===w).filter(a=>$==="all"||($==="site"?!a.group_id:a.group_id===$)),L=[{key:"active",label:t("admin.tab_active")},{key:"completed",label:t("admin.tab_completed")}];e.innerHTML=`
        <div class="admin-requests-container nui-page" data-nui="page">
            ${typeof _=="function"?`
            <div class="admin-requests-filters nui-tabs" role="tablist" aria-label="${t("admin.filters_label")}" data-nui="tabs">
                ${L.map(a=>`
                    <button type="button" role="tab" aria-selected="${a.key===u}" class="admin-requests-filter nui-tab${a.key===u?" is-active":""}" data-status-tab="${a.key}">
                        ${r(a.label)}
                    </button>`).join("")}
            </div>`:""}
            <div class="admin-requests-overview nui-card" data-nui="card">
                <span class="admin-requests-overview__stat">
                    <span class="admin-requests-overview__number">${n.length}</span>
                    <span class="admin-requests-overview__label">${t(u==="completed"?"admin.tab_completed":"admin.filter_pending")}</span>
                </span>
            </div>
            ${g.length>1?`
            <div class="admin-requests-filters nui-tabs" role="tablist" aria-label="${t("admin.filters_label")}" data-nui="tabs">
                ${g.map(a=>`
                    <button type="button" role="tab" aria-selected="${a.key===w}" class="admin-requests-filter nui-tab${a.key===w?" is-active":""}" data-request-filter="${a.key}">
                        ${r(a.label)}<span class="admin-requests-filter__count">${a.count}</span>
                    </button>`).join("")}
            </div>`:""}
            ${j.length>1?`
            <div class="admin-requests-filters nui-tabs" role="tablist" aria-label="${t("admin.group_filter_label")}" data-nui="tabs">
                ${j.map(a=>`
                    <button type="button" role="tab" aria-selected="${a.key===$}" class="admin-requests-filter nui-tab${a.key===$?" is-active":""}" data-group-filter="${r(a.key)}">
                        ${r(a.label)}<span class="admin-requests-filter__count">${a.count}</span>
                    </button>`).join("")}
            </div>`:""}
            <div class="admin-requests-list nui-list" data-nui="list">
                ${D.length===0?u!=="completed"&&n.length===0?`<div class="admin-requests-empty">
                    <span class="admin-requests-empty__icon" aria-hidden="true">${v.user_check}</span>
                    <p class="moderation-help-text nui-empty-text">${r(k||t("admin.no_matching_requests"))}</p>
                </div>`:`<p class="moderation-help-text admin-requests-list__empty nui-empty-text">${r(k||t("admin.no_matching_requests"))}</p>`:D.map(a=>G(a,{formatDate:s,now:h,groupNames:m})).join("")}
            </div>
        </div>`,typeof _=="function"&&e.querySelectorAll("[data-status-tab]").forEach(a=>{a.addEventListener("click",()=>_(a.dataset.statusTab))}),typeof l=="function"&&e.querySelectorAll("[data-request-filter]").forEach(a=>{a.addEventListener("click",()=>l(a.dataset.requestFilter))}),typeof c=="function"&&e.querySelectorAll("[data-group-filter]").forEach(a=>{a.addEventListener("click",()=>c(a.dataset.groupFilter))})}export{H as formatRelativeTime,A as moderationTargetLabel,W as renderError,K as renderHeader,Q as renderLoading,X as renderReportList,G as renderRequestCard,z as requestTypeMeta};
