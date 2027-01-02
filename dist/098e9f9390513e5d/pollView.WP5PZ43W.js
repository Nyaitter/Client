import{f as E}from"./chunk.OFFPQCCC.js";import{M as d,z as I}from"./chunk.P6SQIOU7.js";import"./chunk.KOVEIOZX.js";import"./chunk.PZ56YLG6.js";import"./chunk.JAM33BJG.js";import{b as e}from"./chunk.GUJJLBMJ.js";import{a as C}from"./chunk.LZBJYT3P.js";import"./chunk.UE7AA56Q.js";var L=new WeakMap,z=0;function F(c){if(!c)return e("post.poll_no_expiry");let t=new Date(c).getTime()-Date.now();if(t<=0)return e("post.poll_ended");let y=Math.floor(t/6e4),m=Math.floor(t/36e5),o=Math.floor(t/864e5);return o>0?e("post.duration_days",{days:o}):m>0?e("post.duration_hours",{hours:m}):e("post.duration_minutes",{minutes:Math.max(1,y)})}function M(c,t,y=null,m=null){if(!t||!c)return;let o=c.querySelector(`.post-poll-container[data-poll-id="${CSS.escape(String(t.id))}"]`);o||(o=document.createElement("div"),o.className="post-poll-container nui-card",o.dataset.nui="card",o.dataset.pollId=String(t.id),o.addEventListener("click",s=>{s.stopPropagation()}),c.appendChild(o));let n=L.get(o);n||(n={inputName:"poll_choice_"+z++},L.set(o,n));let _=C(),$=_?.id;n.poll=t,n.post=y,n.attachment=m;let x=!!t.is_expired,P=!!t.has_voted,A=!!t.show_results_before_voting,R=!!o._isViewingResults,k=x||P||!_||R,i=`<div class="post-poll-title">${d(t.title||e("post.poll_fallback"))}</div>`;if(k){i+='<div class="post-poll-results">';let s=new Set((t.my_votes||[]).map(Number));for(let l of t.options||[]){let r=s.has(Number(l.id)),p=Number(l.percentage||0);i+=`
                <div class="post-poll-result-row ${r?"voted":""}">
                    <div class="post-poll-progress-fill" style="width: ${p}%;"></div>
                    <div class="post-poll-result-content">
                        <div class="post-poll-result-text">
                            ${r?'<span class="post-poll-result-badge"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg></span>':""}
                            <span>${d(l.text)}</span>
                        </div>
                        <div class="post-poll-result-percent">
                            ${p}% <span style="font-size: 0.8rem; font-weight: normal; color: var(--secondary-text-color);">${e("post.poll_votes",{count:Number(l.votes_count)||0})}</span>
                        </div>
                    </div>
                </div>
            `}if(t.allow_other&&(t.other_count>0||t.other_votes?.length>0)){let l=s.has(-1),r=Number(t.other_percentage||0);i+=`
                <div class="post-poll-result-row ${l?"voted":""}">
                    <div class="post-poll-progress-fill" style="width: ${r}%;"></div>
                    <div class="post-poll-result-content">
                        <div class="post-poll-result-text">
                            ${l?'<span class="post-poll-result-badge"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg></span>':""}
                            <span>${e("post.poll_other")}</span>
                        </div>
                        <div class="post-poll-result-percent">
                            ${r}% <span style="font-size: 0.8rem; font-weight: normal; color: var(--secondary-text-color);">${e("post.poll_votes",{count:Number(t.other_count)||0})}</span>
                        </div>
                    </div>
                </div>
            `,t.other_votes&&t.other_votes.length>0&&(i+=`
                    <div class="post-poll-other-list">
                        <div class="post-poll-other-list-title">${e("post.poll_other_answers")}</div>
                        <div class="post-poll-other-items">
                            ${t.other_votes.map(p=>`<div class="post-poll-other-item">${d(p.text)}</div>`).join("")}
                        </div>
                    </div>
                `)}i+="</div>"}else{let s=t.allow_multiple?"checkbox":"radio",{inputName:l}=n;i+='<form class="post-poll-form">';for(let r of t.options||[])i+=`
                <label class="post-poll-option-label">
                    <input type="${s}" name="${l}" value="${d(r.id)}" class="poll-option-input">
                    <span>${d(r.text)}</span>
                </label>
            `;t.allow_other&&(i+=`
                <div class="post-poll-other-wrapper">
                    <label class="post-poll-option-label">
                        <input type="${s}" name="${l}" value="-1" class="poll-option-input poll-other-radio">
                        <span>${e("post.poll_other")}</span>
                    </label>
                    <input type="text" class="post-poll-other-input nui-input hidden" placeholder="${e("post.poll_other_placeholder")}" maxlength="200">
                </div>
            `),i+=`
            <div class="post-poll-actions">
                <button type="submit" class="post-poll-vote-btn nui-button" data-nui="button" disabled>${e("post.poll_vote")}</button>
                ${A?`<button type="button" class="post-poll-view-results-btn nui-button-secondary" data-nui="button-secondary">${e("post.poll_view_results")}</button>`:""}
            </div>
        </form>`}let D=Number(t.total_votes)||0,j=Number(t.total_voters)||0,b="";if(x?b=e("post.poll_final_results"):t.expires_at?b=e("post.poll_time_left",{time:F(t.expires_at)}):b=e("post.poll_no_expiry_suffix"),i+=`
        <div class="post-poll-footer">
            <span>${e("post.poll_voters",{voters:j,votes:D})} ${b}</span>
            ${k&&!x&&!P&&_&&R?`<button type="button" class="post-poll-back-to-vote-btn nui-button-secondary" data-nui="button-secondary">${e("post.poll_vote")}</button>`:""}
        </div>
    `,n.html===i&&n.viewerId===$)return;n.html=i,n.viewerId=$,o.innerHTML=i;let T=()=>M(c,n.poll,n.post,n.attachment);if(k)o.querySelector(".post-poll-back-to-vote-btn")?.addEventListener("click",l=>{l.preventDefault(),l.stopPropagation(),o._isViewingResults=!1,T()});else{let s=o.querySelector(".post-poll-form"),l=s?.querySelector(".post-poll-vote-btn"),r=s?.querySelector(".poll-other-radio"),p=s?.querySelector(".post-poll-other-input"),v=s?.querySelector(".post-poll-view-results-btn"),h=!1,V=()=>s.isConnected&&C()?.id===$,q=[...s.querySelectorAll(".poll-option-input")],S=()=>{let a=q.reduce((w,N)=>w+Number(N.checked),0),g=r?.checked,f=p?.value.trim()||"";p?.classList.toggle("hidden",!g),l.disabled=h||a===0||g&&a===1&&!f};s.addEventListener("change",a=>{a.target.matches(".poll-option-input")&&S()}),p?.addEventListener("input",S),v?.addEventListener("click",a=>{a.preventDefault(),a.stopPropagation(),!h&&(o._isViewingResults=!0,T())}),s.addEventListener("submit",async a=>{if(a.preventDefault(),a.stopPropagation(),!_)return I(e("post.poll_login_required"));if(h||l.disabled||!V())return;let g=E()?.signal,f=()=>!g?.aborted&&V();if(!f())return;let w=q.filter(u=>u.checked).map(u=>Number(u.value)),N=r?.checked?p?.value.trim():null;if(w.length!==0){h=!0,v&&(v.disabled=!0),s.setAttribute("aria-busy","true"),l.disabled=!0,l.textContent=e("post.sending");try{let B=(await globalThis.NyaitterClientInstance.polls.vote(t.id,{optionIds:w,otherText:N}))?.poll;if(!f())return;if(!B)throw new Error(e("post.unknown_error"));n.attachment&&(n.attachment.poll=B),o._isViewingResults=!1,M(c,B,n.post,n.attachment)}catch(u){f()&&I(e("post.poll_vote_failed",{message:u.message||e("post.unknown_error")}))}finally{h=!1,V()&&(s.removeAttribute("aria-busy"),v&&(v.disabled=!1),l.textContent=e("post.poll_vote"),S())}}})}}export{F as formatPollRemainingTime,M as renderPostPoll};
//# sourceMappingURL=pollView.WP5PZ43W.js.map
