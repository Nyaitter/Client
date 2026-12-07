import{t}from"../../modules/i18n.js";import{DOM as R}from"../../dom.js";import{ICONS as h}from"../../icons.js";import{escapeHTML as r,getUserDisplayId as N,getUserIconUrl as O}from"../../utils/helpers.js";import{rankAvatarAttributes as U}from"../../modules/rankAvatarIntegration.js";const G=1440*60*1e3,E="admin-requests-container";function Z(e){R.pageHeaderMain.innerHTML=`
        <div class="header-with-back-button">
            <button class="header-back-btn" data-action="history-back" aria-label="${t("admin.back_label")}">${h.back}</button>
            <h2 id="page-title">${r(e)}</h2>
        </div>`}function ee(e,n=E){e&&(e.innerHTML=`<div class="${n}"><div class="spinner" aria-label="${t("common.loading")}"></div></div>`)}function ae(e,n,i=E){e&&(e.innerHTML=`<div class="${i}"><p class="error-message nui-empty-text">${r(n)}</p></div>`)}function C(e){return e?.assignment_type==="freeze_appeal"?{key:"freeze_appeal",label:t("admin.freeze_appeal_badge"),tone:"appeal",icon:h.shield}:e?.assignment_type==="verification_application"?{key:"verification_application",label:t("admin.verification_request_badge"),tone:"verify",icon:h.verify}:{key:"report",label:t("admin.report_badge"),tone:"report",icon:h.report}}function F(e){return{user:t("post.user_fallback"),post:t("composer.submit"),dm:"DM",dm_message:t("admin.kind_dm_message")}[e]||t("admin.target_content")}function P(e,n=Date.now()){if(!e)return t("settings.common.unknown_date");const i=new Date(e).getTime();if(!Number.isFinite(i))return t("settings.common.unknown_date");const s=n-i;if(s<=0)return t("admin.time_just_now");const d=60*1e3,l=60*d,m=24*l;return s<d?t("admin.time_just_now"):s<l?t("admin.time_minutes_ago",{count:Math.floor(s/d)}):s<m?t("admin.time_hours_ago",{count:Math.floor(s/l)}):s<30*m?t("admin.time_days_ago",{count:Math.floor(s/m)}):new Date(i).toLocaleDateString("ja-JP")}function w(e,n){const i=String(e??"").replace(/\s+/g," ").trim();return i.length<=n?i:`${i.slice(0,n)}\u2026`}function A(e){return e?e.name||N(e):""}function B(e){return e?N(e):""}function j(e,n=""){return e?`
        <span class="admin-request-subject">
            <span class="admin-request-avatar nui-avatar">
                <img src="${r(O(e))}" alt="" loading="lazy" decoding="async" ${U(e)}>
            </span>
            <span class="admin-request-subject__text">
                <strong>${r(A(e))}</strong>
                <span class="admin-request-subject__handle">${r(B(e))}</span>
                ${n?`<span class="admin-request-subject__sub">${r(n)}</span>`:""}
            </span>
        </span>`:""}function J(e,n){const i=n?.subjectUser||null;if(e.assignment_type==="verification_application")return j(i);if(e.assignment_type==="freeze_appeal"){const s=n?.freezeReason?`<span class="admin-request-card__excerpt">${r(w(n.freezeReason,130))}</span>`:"";return`${j(i,t("admin.subject_frozen_account"))}${s}`}if(e.target_kind==="post"){const s=n?.post?.content?`<span class="admin-request-card__excerpt">${r(w(n.post.content,170))}</span>`:"";return`${j(i)}${s}`}if(e.target_kind==="dm_message"){const s=n?.message?.content?`<span class="admin-request-card__excerpt">${r(w(n.message.content,170))}</span>`:"";return`${j(i)}${s}`}if(e.target_kind==="dm"){const s=(n?.dm?.members||[]).map(d=>A(d)).filter(Boolean).join("\u3001");return`<span class="admin-request-card__excerpt">${r(w(s||t("admin.dm_evidence_default"),170))}</span>`}return j(i)}function V(e,n,i){const s=[];return e.target_kind==="post"&&n?.post&&(n.post.mask&&s.push(`<span class="admin-request-flag admin-request-flag--mask nui-badge">${t("post.mask_title")}</span>`),n.post.lock&&s.push(`<span class="admin-request-flag admin-request-flag--lock nui-badge">${t("group.visibility.private")}</span>`)),i?.freeze&&s.push(`<span class="admin-request-flag admin-request-flag--freeze nui-badge nui-badge-danger">${t("admin.flag_freeze")}</span>`),i?.shadow&&s.push(`<span class="admin-request-flag admin-request-flag--shadow nui-badge">${t("profile.shadow_add")}</span>`),i?.verify&&s.push(`<span class="admin-request-flag admin-request-flag--verify nui-badge nui-badge-accent">${t("settings.verification.verified")}</span>`),s.join("")}function I(e,n={}){const{formatDate:i=()=>t("settings.common.unknown_date"),now:s=Date.now(),groupNames:d={}}=n,l=C(e),m=e.target_snapshot||{},p=m?.subjectUser||null,f=e.status==="resolved"?e.resolved_at||e.assigned_at||e.created_at:e.assigned_at||e.created_at,b=f?s-new Date(f).getTime():0,g=e.status!=="resolved"&&Number.isFinite(b)&&b>=G,x=l.key==="report"?`<span class="admin-request-target">${r(F(e.target_kind))}</span>`:"",y=e.group_id?d[e.group_id]:"",z=y?`<span class="admin-request-target">${r(y)}</span>`:"",$=l.key==="report"?t("admin.report_reason"):l.key==="freeze_appeal"?t("admin.card_label_appeal"):t("admin.card_label_application"),M=e.description?`<span class="admin-request-card__reason">
               <span class="admin-request-card__reason-label">${$}</span>
               ${r(w(e.description,150))}
           </span>`:"",_=V(e,m,p);return`
        <button type="button" class="admin-request-card admin-request-card--${l.tone}${g?" is-overdue":""} nui-card is-interactive" data-action="open-admin-report" data-report-id="${Number(e.id)}">
            <span class="admin-request-card__rail" aria-hidden="true"></span>
            <span class="admin-request-card__head">
                <span class="admin-request-badge admin-request-badge--${l.tone} nui-badge">
                    <span class="admin-request-badge__icon" aria-hidden="true">${l.icon}</span>${r(l.label)}
                </span>
                ${x}
                ${z}
                <span class="admin-request-card__time" title="${r(i(f))}">
                    ${g?`<span class="admin-request-card__overdue">${t("admin.overdue_label")}</span>`:""}
                    ${r(P(f,s))}
                </span>
            </span>
            ${J(e,m)}
            ${M}
            <span class="admin-request-card__foot">
                <span class="admin-request-card__id">${t("admin.request_number",{id:Number(e.id)})}</span>
                <span class="admin-request-card__flags">${_}</span>
            </span>
        </button>`}function te(e,n,i={}){if(!e)return;const{formatDate:s=()=>t("settings.common.unknown_date"),filter:d="all",onFilterChange:l=null,groupFilter:m="all",groupNames:p={},onGroupFilterChange:f=null,statusTab:b="active",onStatusTabChange:g=null,hasMore:x=!1,onLoadMore:y=null,emptyMessage:z=null,summary:$=null,now:M=Date.now()}=i,_=$&&typeof $=="object"?$:null,S=_?Number(_.total)||0:n.length;let v;if(_)v=[{key:"all",label:t("timeline.tab.all"),count:S},...Object.entries(_.by_target_kind||{}).map(([a,o])=>({key:a,label:F(a),count:Number(o)||0}))].filter(a=>a.key==="all"||a.count>0);else{const a={all:n.length,report:0,freeze_appeal:0,verification_application:0};for(const o of n)a[C(o).key]+=1;v=[{key:"all",label:t("timeline.tab.all"),count:a.all},{key:"report",label:t("admin.report_badge"),count:a.report},{key:"freeze_appeal",label:t("admin.freeze_appeal_badge"),count:a.freeze_appeal},{key:"verification_application",label:t("admin.verification_request_badge"),count:a.verification_application}].filter(o=>o.key==="all"||o.count>0)}let q;if(_){const a=Object.entries(_.by_group||{}),o=a.find(([u])=>u===""),c=a.filter(([u])=>u!=="").sort((u,T)=>String(p[u[0]]||"").localeCompare(String(p[T[0]]||"")));q=a.length===0?[]:[{key:"all",label:t("timeline.tab.all"),count:S},...o&&Number(o[1])>0?[{key:"site",label:t("admin.filter_outside_group"),count:Number(o[1])||0}]:[],...c.map(([u,T])=>({key:u,label:p[u]||u,count:Number(T)||0}))]}else{const a=new Map;let o=0;for(const c of n)c.group_id?a.set(c.group_id,(a.get(c.group_id)||0)+1):o+=1;q=a.size===0?[]:[{key:"all",label:t("timeline.tab.all"),count:n.length},...o>0?[{key:"site",label:t("admin.filter_outside_group"),count:o}]:[],...[...a.entries()].sort((c,u)=>String(p[c[0]]||"").localeCompare(String(p[u[0]]||""))).map(([c,u])=>({key:c,label:p[c]||c,count:u}))]}const k=q.some(a=>a.key===m)?m:"all",D=v.some(a=>a.key===d)?d:"all",L=_?n:n.filter(a=>D==="all"||C(a).key===D).filter(a=>k==="all"||(k==="site"?!a.group_id:a.group_id===k)),H=[{key:"active",label:t("admin.tab_active")},{key:"completed",label:t("admin.tab_completed")}];e.innerHTML=`
        <div class="admin-requests-container nui-page" data-nui="page">
            ${typeof g=="function"?`
            <div class="admin-requests-filters nui-tabs" role="tablist" aria-label="${t("admin.filters_label")}" data-nui="tabs">
                ${H.map(a=>`
                    <button type="button" role="tab" aria-selected="${a.key===b}" class="admin-requests-filter nui-tab${a.key===b?" is-active":""}" data-status-tab="${a.key}">
                        ${r(a.label)}
                    </button>`).join("")}
            </div>`:""}
            <div class="admin-requests-overview nui-card" data-nui="card">
                <span class="admin-requests-overview__stat">
                    <span class="admin-requests-overview__number">${S}</span>
                    <span class="admin-requests-overview__label">${t(b==="completed"?"admin.tab_completed":"admin.filter_pending")}</span>
                </span>
            </div>
            ${v.length>1?`
            <div class="admin-requests-filters nui-tabs" role="tablist" aria-label="${t("admin.filters_label")}" data-nui="tabs">
                ${v.map(a=>`
                    <button type="button" role="tab" aria-selected="${a.key===D}" class="admin-requests-filter nui-tab${a.key===D?" is-active":""}" data-request-filter="${a.key}">
                        ${r(a.label)}<span class="admin-requests-filter__count">${a.count}</span>
                    </button>`).join("")}
            </div>`:""}
            ${q.length>1?`
            <div class="admin-requests-filters nui-tabs" role="tablist" aria-label="${t("admin.group_filter_label")}" data-nui="tabs">
                ${q.map(a=>`
                    <button type="button" role="tab" aria-selected="${a.key===k}" class="admin-requests-filter nui-tab${a.key===k?" is-active":""}" data-group-filter="${r(a.key)}">
                        ${r(a.label)}<span class="admin-requests-filter__count">${a.count}</span>
                    </button>`).join("")}
            </div>`:""}
            <div class="admin-requests-list nui-list" data-nui="list">
                ${L.length===0?b!=="completed"&&n.length===0?`<div class="admin-requests-empty">
                    <span class="admin-requests-empty__icon" aria-hidden="true">${h.user_check}</span>
                    <p class="moderation-help-text nui-empty-text">${r(z||t("admin.no_matching_requests"))}</p>
                </div>`:`<p class="moderation-help-text admin-requests-list__empty nui-empty-text">${r(z||t("admin.no_matching_requests"))}</p>`:L.map(a=>I(a,{formatDate:s,now:M,groupNames:p})).join("")}
            </div>
            ${x&&typeof y=="function"?`
            <div class="admin-requests-footer">
                <button type="button" class="settings-secondary-button nui-button-secondary" data-requests-load-more>${t("stage.more_button")}</button>
            </div>`:""}
        </div>`,typeof g=="function"&&e.querySelectorAll("[data-status-tab]").forEach(a=>{a.addEventListener("click",()=>g(a.dataset.statusTab))}),typeof l=="function"&&e.querySelectorAll("[data-request-filter]").forEach(a=>{a.addEventListener("click",()=>l(a.dataset.requestFilter))}),typeof f=="function"&&e.querySelectorAll("[data-group-filter]").forEach(a=>{a.addEventListener("click",()=>f(a.dataset.groupFilter))}),x&&typeof y=="function"&&e.querySelector("[data-requests-load-more]")?.addEventListener("click",a=>{a.currentTarget.disabled=!0,y()})}export{P as formatRelativeTime,F as moderationTargetLabel,ae as renderError,Z as renderHeader,ee as renderLoading,te as renderReportList,I as renderRequestCard,C as requestTypeMeta};
