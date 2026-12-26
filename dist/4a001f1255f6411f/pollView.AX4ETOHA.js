import{e as E}from"./chunk.HKDC6VYH.js";import{f as V,t as d}from"./chunk.H4UMV4MC.js";import"./chunk.YD6VWIJH.js";import"./chunk.HODJ4QF3.js";import{b as e}from"./chunk.GUJJLBMJ.js";import{a as S}from"./chunk.OIJKNJBT.js";function C(a){if(!a)return e("post.poll_no_expiry");let t=new Date(a).getTime()-Date.now();if(t<=0)return e("post.poll_ended");let v=Math.floor(t/6e4),c=Math.floor(t/36e5),l=Math.floor(t/864e5);return l>0?e("post.duration_days",{days:l}):c>0?e("post.duration_hours",{hours:c}):e("post.duration_minutes",{minutes:Math.max(1,v)})}function B(a,t,v=null,c=null){if(!t||!a)return;let l=a.querySelector(`.post-poll-container[data-poll-id="${CSS.escape(String(t.id))}"]`);l||(l=document.createElement("div"),l.className="post-poll-container nui-card",l.dataset.nui="card",l.dataset.pollId=String(t.id),l.addEventListener("click",o=>{o.stopPropagation()}),a.appendChild(l));let m=S(),g=!!t.is_expired,N=!!t.has_voted,L=!!t.show_results_before_voting,q=!!l._isViewingResults,y=g||N||!m||q,n=`<div class="post-poll-title">${d(t.title||e("post.poll_fallback"))}</div>`;if(y){n+='<div class="post-poll-results">';let o=new Set((t.my_votes||[]).map(Number));for(let s of t.options||[]){let i=o.has(Number(s.id)),r=Number(s.percentage||0);n+=`
                <div class="post-poll-result-row ${i?"voted":""}">
                    <div class="post-poll-progress-fill" style="width: ${r}%;"></div>
                    <div class="post-poll-result-content">
                        <div class="post-poll-result-text">
                            ${i?'<span class="post-poll-result-badge"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg></span>':""}
                            <span>${d(s.text)}</span>
                        </div>
                        <div class="post-poll-result-percent">
                            ${r}% <span style="font-size: 0.8rem; font-weight: normal; color: var(--secondary-text-color);">${e("post.poll_votes",{count:Number(s.votes_count)||0})}</span>
                        </div>
                    </div>
                </div>
            `}if(t.allow_other&&(t.other_count>0||t.other_votes?.length>0)){let s=o.has(-1),i=Number(t.other_percentage||0);n+=`
                <div class="post-poll-result-row ${s?"voted":""}">
                    <div class="post-poll-progress-fill" style="width: ${i}%;"></div>
                    <div class="post-poll-result-content">
                        <div class="post-poll-result-text">
                            ${s?'<span class="post-poll-result-badge"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg></span>':""}
                            <span>${e("post.poll_other")}</span>
                        </div>
                        <div class="post-poll-result-percent">
                            ${i}% <span style="font-size: 0.8rem; font-weight: normal; color: var(--secondary-text-color);">${e("post.poll_votes",{count:Number(t.other_count)||0})}</span>
                        </div>
                    </div>
                </div>
            `,t.other_votes&&t.other_votes.length>0&&(n+=`
                    <div class="post-poll-other-list">
                        <div class="post-poll-other-list-title">${e("post.poll_other_answers")}</div>
                        <div class="post-poll-other-items">
                            ${t.other_votes.map(r=>`<div class="post-poll-other-item">${d(r.text)}</div>`).join("")}
                        </div>
                    </div>
                `)}n+="</div>"}else{let o=t.allow_multiple?"checkbox":"radio",s=`poll_choice_${d(t.id)}_${Math.random().toString(36).slice(2,7)}`;n+='<form class="post-poll-form">';for(let i of t.options||[])n+=`
                <label class="post-poll-option-label">
                    <input type="${o}" name="${s}" value="${d(i.id)}" class="poll-option-input">
                    <span>${d(i.text)}</span>
                </label>
            `;t.allow_other&&(n+=`
                <div class="post-poll-other-wrapper">
                    <label class="post-poll-option-label">
                        <input type="${o}" name="${s}" value="-1" class="poll-option-input poll-other-radio">
                        <span>${e("post.poll_other")}</span>
                    </label>
                    <input type="text" class="post-poll-other-input nui-input hidden" placeholder="${e("post.poll_other_placeholder")}" maxlength="200">
                </div>
            `),n+=`
            <div class="post-poll-actions">
                <button type="submit" class="post-poll-vote-btn nui-button" data-nui="button" disabled>${e("post.poll_vote")}</button>
                ${L?`<button type="button" class="post-poll-view-results-btn nui-button-secondary" data-nui="button-secondary">${e("post.poll_view_results")}</button>`:""}
            </div>
        </form>`}let R=Number(t.total_votes)||0,T=Number(t.total_voters)||0,_="";if(g?_=e("post.poll_final_results"):t.expires_at?_=e("post.poll_time_left",{time:C(t.expires_at)}):_=e("post.poll_no_expiry_suffix"),n+=`
        <div class="post-poll-footer">
            <span>${e("post.poll_voters",{voters:T,votes:R})} ${_}</span>
            ${y&&!g&&!N&&m&&q?`<button type="button" class="post-poll-back-to-vote-btn nui-button-secondary" data-nui="button-secondary">${e("post.poll_vote")}</button>`:""}
        </div>
    `,l.innerHTML=n,y)l.querySelector(".post-poll-back-to-vote-btn")?.addEventListener("click",s=>{s.preventDefault(),s.stopPropagation(),l._isViewingResults=!1,B(a,t,v,c)});else{let o=l.querySelector(".post-poll-form"),s=o?.querySelector(".post-poll-vote-btn"),i=o?.querySelector(".poll-other-radio"),r=o?.querySelector(".post-poll-other-input"),h=o?.querySelector(".post-poll-view-results-btn"),u=!1,w=()=>o.isConnected&&S()?.id===m?.id,$=()=>{let p=Array.from(o.querySelectorAll(".poll-option-input:checked")),k=i?.checked,f=r?.value.trim()||"";k?(r.classList.remove("hidden"),s.disabled=u||p.length===0||p.length===1&&!f):(r&&r.classList.add("hidden"),s.disabled=u||p.length===0)};o.querySelectorAll(".poll-option-input").forEach(p=>{p.addEventListener("change",$)}),r?.addEventListener("input",$),h?.addEventListener("click",p=>{p.preventDefault(),p.stopPropagation(),!u&&(l._isViewingResults=!0,B(a,t,v,c))}),o.addEventListener("submit",async p=>{if(p.preventDefault(),p.stopPropagation(),!m)return V(e("post.poll_login_required"));if(u||s.disabled||!w())return;let k=E()?.signal,f=()=>!k?.aborted&&w();if(!f())return;let A=Array.from(o.querySelectorAll(".poll-option-input:checked")).map(b=>Number(b.value)),M=i?.checked?r?.value.trim():null;if(A.length!==0){u=!0,h&&(h.disabled=!0),o.setAttribute("aria-busy","true"),s.disabled=!0,s.textContent=e("post.sending");try{let x=(await globalThis.NyaitterClientInstance.polls.vote(t.id,{optionIds:A,otherText:M}))?.poll;if(!f())return;if(!x)throw new Error(e("post.unknown_error"));c&&(c.poll=x),l._isViewingResults=!1,B(a,x,v,c)}catch(b){f()&&V(e("post.poll_vote_failed",{message:b.message||e("post.unknown_error")}))}finally{u=!1,w()&&(o.removeAttribute("aria-busy"),h&&(h.disabled=!1),s.textContent=e("post.poll_vote"),$())}}})}}export{C as formatPollRemainingTime,B as renderPostPoll};
//# sourceMappingURL=pollView.AX4ETOHA.js.map
