// Review of an employer's own requirements (spec 6a, 8.1a, 8.5 C1, 13a).
// Each location carries an ownReqs setting in data.js ('off', 'review' or 'open'). In a 'review' location every own
// requirement needs an operator's approval against counsel's checklist before the job can publish; the core four never
// need review. In an 'off' location own requirements can be saved, but a job that has any can't be published.
// A requirement's review belongs to its exact wording (its reqKey): editing the name or description makes it a new
// requirement, so it goes back to "Not reviewed yet". Approved wording joins a library, and an exact match picked
// later, by any company, arrives already approved.
// Review status is employer- and operator-side only. Candidates see requirements on published jobs and nothing else.
globalThis.TB??={modals:{},actions:{},forms:{}};
const OWN_STATUS={draft:['Not reviewed yet',''],review:['In review','live'],approved:['Approved','ok'],changes:['Needs changes','warn'],rejected:['Not approved','ux-problem']};
const OWN_CHECKLIST=['Relates to the job','Work evidence can show it','Not a stand-in for age, gender or another protected trait','Clear and specific'];
const OWN_REVIEWER='Taylor Brooks';
const ownMode=loc=>LOCS[loc]?.ownReqs||'off';

/* ---------- approved library ---------- */
// Wording approved in earlier reviews (sample): the demo job's Support-queue automation and the Warehouse job's
// first published three. Approvals made in this browser are added to S.ownLib.
const OWN_LIB_SEED=['custom_support_ops','ops_automation','dashboards','exception_flags'];
const ownLib=()=>S.ownLib??=[];
const inOwnLib=k=>OWN_LIB_SEED.includes(k)||ownLib().some(x=>x.key===k);

/* ---------- status ---------- */
// null for the core four; otherwise the review status of the requirement's current wording.
function ownStatus(r){
 if(!r||isCore(r))return null;
 const k=reqKey(r);
 if(r.rv&&r.rv.key===k)return r.rv.s;
 return inOwnLib(k)?'approved':'draft';
}
const ownLabel=r=>OWN_STATUS[ownStatus(r)]?.[0]||'';
// The reviewer's last note stays under the requirement while it's being fixed, even after the wording changes.
const ownNote=r=>{const s=ownStatus(r);return r?.rv?.note&&s!=='approved'&&s!=='review'?r.rv.note:'';};
function ownTag(r){
 const s=ownStatus(r);if(!s)return '';
 const [l,t]=OWN_STATUS[s],note=ownNote(r);
 return `<div class="own-st">${badge(l,t)}${note?`<p class="own-note">${icon('info')}<span><strong>Reviewer’s note:</strong> ${esc(note)}</span></p>`:''}</div>`;
}
const ownCounts=cfg=>{const c={draft:0,review:0,approved:0,changes:0,rejected:0};roleReqs(cfg).forEach(r=>c[ownStatus(r)]++);return c;};
// Whether the job's own requirements allow publishing in its location.
function ownReady(cfg=S){
 const own=roleReqs(cfg);if(!own.length)return true;
 const m=ownMode(cfg.loc);
 return m==='open'||(m==='review'&&own.every(r=>ownStatus(r)==='approved'));
}
function ownFindings(){
 const own=roleReqs(S);if(!own.length)return [];
 const m=ownMode(S.loc),out=[];
 if(m==='off')out.push({id:'own-off',required:true,title:'Your own requirements aren’t available here yet',text:`Jobs in ${esc(LOCS[S.loc]?.state||'this location')} can use the four core requirements only. Your own stay saved; remove them to publish.`});
 if(m==='review'){const n=ownCounts(S).rejected;if(n)out.push({id:'own-rejected',required:true,title:n===1?'Remove or rewrite the requirement that wasn’t approved':'Remove or rewrite the requirements that weren’t approved',text:'The reviewer’s reason is under each one.'});}
 return out;
}

/* ---------- job page: Send for review ---------- */
const needsOwnReview=()=>!S.closed&&ownMode(S.loc)==='review'&&roleReqs(S).some(r=>ownStatus(r)!=='approved');
const ownSendable=()=>roleReqs(S).filter(r=>['draft','changes'].includes(ownStatus(r)));
const canSendReview=()=>needsOwnReview()&&ownSendable().length>0&&!reqFindings().some(f=>f.required);
const publishReady=()=>needsOwnReview()?canSendReview():canPublish();
function publishButton(){
 if(needsOwnReview())return `<button class="btn primary wide" id="publish-job" data-act="send-review" ${canSendReview()?'':'disabled'}>Send for review</button>`;
 return `<button class="btn primary wide" id="publish-job" data-act="publish" ${canPublish()?'':'disabled'}>${S.pub?'Update job':'Publish job'}</button>`;
}
// The rail line under the button while own requirements are waiting on review.
function ownRailLine(){
 if(!needsOwnReview())return '';
 const c=ownCounts(S),send=c.draft+c.changes,parts=[];
 if(send)parts.push(reqFindings().some(f=>f.required)?'Resolve the required items, then send for review.':`${send} of your requirements ${send===1?'needs':'need'} review before publishing.`);
 else if(c.review)parts.push(`${c.review} in review. Publish returns once ${c.review===1?'it’s':'they’re'} approved.`);
 if(c.rejected)parts.push(`${c.rejected} not approved: remove or rewrite ${c.rejected===1?'it':'them'}.`);
 return parts.join(' ');
}
// Sends every draft or changes-requested requirement to the operator. Returns how many were sent.
function sendOwnForReview(){
 if(!canSendReview())return 0;
 const list=ownSendable(),sentAt=todayStr(),sentIso=dateForHistory();
 list.forEach(r=>{r.rv={s:'review',key:reqKey(r),sentAt,sentIso,by:'Sam Rivera'};});
 activity('job',`Sent ${plural(list.length,'requirement')} for review`);
 return list.length;
}
TB.actions['send-review']=()=>{const n=sendOwnForReview();if(!n)return;render();paintJob();toast(`Sent ${plural(n,'requirement')} for review.`);};

/* ---------- operator: Requirements queue ---------- */
// Every own requirement that has been sent or decided, across the company's jobs. Items point at the live objects.
function ownItems(){
 const jobs=[[S.jobId,S],...Object.entries(S.jobs||{})],out=[];
 for(const [jobId,j] of jobs){
  for(const r of (Array.isArray(j.reqs)?j.reqs:[])){
   const s=ownStatus(r);if(!s||s==='draft')continue;
   out.push({id:`${jobId}|${r.id}`,jobId,r,s,jobTitle:j.jobTitle||'Untitled job',desc:j.desc||'',co:S.company?.name||'Your company',sentAt:r.rv?.key===reqKey(r)?r.rv.sentAt:'',sentIso:r.rv?.key===reqKey(r)?r.rv.sentIso:''});
  }
 }
 return out;
}
const ownChecks=id=>(S.oqChecks??={})[id]??=OWN_CHECKLIST.map(()=>false);
// Returns an error message, or '' once the decision is recorded and logged.
function decideOwnReq(id,choice,note=''){
 note=String(note||'').trim();
 const it=ownItems().find(x=>x.id===id);if(!it)return 'That requirement wasn’t found.';
 if(it.s!=='review')return 'This requirement isn’t waiting for review.';
 if(!['approve','changes','reject'].includes(choice))return 'That decision isn’t available.';
 if(choice==='approve'&&!ownChecks(id).every(Boolean))return 'Tick every checklist item to approve.';
 if(choice==='changes'){
  if(!note)return 'Say what needs to change.';
  // No person-wording check: a reviewer's note often has to name the problem ("this stands in for age").
 }
 if(choice==='reject'&&!note)return 'Give the reason it isn’t approved.';
 const r=it.r,k=reqKey(r),s={approve:'approved',changes:'changes',reject:'rejected'}[choice];
 r.rv={...r.rv,s,key:k,note:choice==='approve'?'':note,at:todayStr(),by:OWN_REVIEWER,...(choice==='approve'?{checks:OWN_CHECKLIST.slice()}:{})};
 if(choice==='approve'&&!inOwnLib(k))ownLib().push({key:k,n:r.n,desc:r.desc,at:todayStr(),co:it.co});
 if(S.oqChecks)delete S.oqChecks[id];
 const label={approve:'Requirement approved',changes:'Requirement needs changes',reject:'Requirement not approved'}[choice];
 S.opLog.unshift({at:dateForHistory(),action:label,company:it.co,note:`${it.jobTitle} · “${r.n}”${choice==='approve'?'. All checklist items met.':`: ${note}`}`});
 return '';
}
const ownRow=(x,sel)=>`<li><button class="cand ${x.id===sel?'active':''}" data-act="oq-open" data-id="${esc(x.id)}" aria-pressed="${x.id===sel}"><span class="row between"><strong>${esc(x.r.n)}</strong>${badge(...OWN_STATUS[x.s])}</span><span>${esc(x.r.desc)}</span><span class="cand-foot"><span>${esc(x.co)} · ${esc(x.jobTitle)}</span><span>${x.sentAt?`Sent ${esc(x.sentAt)}`:'From the approved library'}</span></span></button></li>`;
function ownDetail(x){
 const r=x.r,open=x.s==='review',checks=ownChecks(x.id),all=checks.every(Boolean);
 const decided=!open&&r.rv?.key===reqKey(r)&&r.rv.at?`<p class="callout ${x.s==='approved'?'ok':'warn'}">${icon(x.s==='approved'?'check':'info')}<span>${esc(OWN_STATUS[x.s][0])} by ${esc(r.rv.by||OWN_REVIEWER)} on ${esc(r.rv.at)}.${r.rv.note?` ${esc(r.rv.note)}`:''}</span></p>`:'';
 const form=open?`<section class="rq-sec"><h3>Counsel-approved checklist</h3><ul class="oq-checks">${OWN_CHECKLIST.map((t,i)=>`<li><label class="check-option"><input type="checkbox" data-act="oq-tick" data-id="${i}:${esc(x.id)}" ${checks[i]?'checked':''}> ${esc(t)}</label></li>`).join('')}</ul></section><section class="rq-sec"><label class="field"><span>Note to the employer</span><textarea class="input" id="oq-note" rows="3" maxlength="600" placeholder="Required to ask for changes or reject"></textarea></label><div id="oq-error" class="error" role="alert"></div></section><div class="actionbar">${btn('Approve','oq-approve',{id:x.id,class:'primary',icon:'check',disabled:!all})}${btn('Ask for changes','oq-changes',{id:x.id})}${btn('Reject','oq-reject',{id:x.id,class:'ghost'})}</div>`:'';
 return `<article class="profile"><header class="profile-head"><div><h2>${esc(r.n)}</h2><p class="fine">${esc(x.co)} · ${esc(x.jobTitle)}${x.sentAt?` · sent ${esc(x.sentAt)}`:''}</p></div>${badge(...OWN_STATUS[x.s])}</header>${decided}<section class="rq-sec"><h3>Wording</h3><p class="oq-wording"><strong>${esc(r.n)}</strong><span>${esc(r.desc)}</span></p></section><section class="rq-sec"><h3>Job</h3><p><strong>${esc(x.jobTitle)}</strong></p><p class="rq-why">${esc(x.desc)}</p></section>${form}</article>`;
}
function ownQueuePage(){
 const all=ownItems(),waiting=all.filter(x=>x.s==='review'),f=S.oqFilter==='all'?'all':'open',items=f==='all'?all:waiting;
 if(!items.some(x=>x.id===S.oqSel))S.oqSel=innerWidth>720?items[0]?.id||null:null;
 const x=items.find(y=>y.id===S.oqSel);
 const tabs=`<div class="tabs rq-tabs" role="group" aria-label="Requirement status">${[['open','Waiting',waiting.length],['all','All',all.length]].map(([id,l,n])=>`<button class="${f===id?'active':''}" data-act="oq-filter" data-id="${id}" aria-pressed="${f===id}">${l}<i>${n}</i></button>`).join('')}</div>`;
 const list=items.length?`<ul class="cand-list">${items.map(y=>ownRow(y,S.oqSel)).join('')}</ul>`:empty(f==='open'?'Nothing waiting.':'Nothing reviewed yet.','Employers’ own requirements appear here when they’re sent for review.');
 const detail=x?`<button class="link back" data-act="oq-back">${icon('back')}Requirements</button>${ownDetail(x)}`:empty('Pick a requirement.','Open one to check it and decide.');
 return `${head('Requirements','Check each employer’s own requirement before it’s used.')}<div class="review rq-split ${x?'has-sel':''}"><section class="cands" aria-label="Requirements">${tabs}${list}</section><section class="detail" id="review-detail" aria-label="Selected requirement">${detail}</section></div>`;
}
TB.actions['oq-open']=(b,id)=>{S.oqSel=id;render();showDetail();};
TB.actions['oq-back']=()=>{S.oqSel=null;render();};
TB.actions['oq-filter']=(b,id)=>{S.oqFilter=id;S.oqSel=null;render();};
TB.actions['oq-tick']=(b,id)=>{const at=String(id).indexOf(':'),i=Number(String(id).slice(0,at)),item=String(id).slice(at+1);if(!ownItems().some(x=>x.id===item&&x.s==='review')||!(i>=0&&i<OWN_CHECKLIST.length))return;const c=ownChecks(item);c[i]=!c[i];render();};
const ownDecide=(id,choice,done)=>{const err=decideOwnReq(id,choice,$('#oq-note')?.value);if(err){const e=$('#oq-error');if(e)e.textContent=err;return;}render();toast(done);};
TB.actions['oq-approve']=(b,id)=>ownDecide(id,'approve','Approved. The wording joins the approved library.');
TB.actions['oq-changes']=(b,id)=>ownDecide(id,'changes','Sent back for changes.');
TB.actions['oq-reject']=(b,id)=>ownDecide(id,'reject','Not approved. The employer sees your reason.');

/* ---------- demo data ---------- */
// The Warehouse job went live with its three own requirements approved. Since then the recruiter has reworded two in
// the draft: one is in review, one came back needing changes. Candidates keep seeing the approved, published version.
function withOwnReviewDemo(j){
 const live=demoReqs('j2'),draft=cloneJson(live),byId=id=>draft.find(r=>r.id===id);
 live.filter(r=>!isCore(r)).forEach(r=>{r.rv={s:'approved',key:reqKey(r),sentAt:'Oct 28, 2026',at:'Oct 30, 2026',by:OWN_REVIEWER};});
 byId('ops_automation').rv={s:'approved',key:'ops_automation',sentAt:'Oct 28, 2026',at:'Oct 30, 2026',by:OWN_REVIEWER};
 const dash=byId('dashboards');dash.desc='A dashboard or report shift leads use to plan labor each week.';dash.rv={s:'review',key:reqKey(dash),sentAt:'Dec 11, 2026',sentIso:'2026-12-11T16:00:00Z',by:'Sam Rivera'};
 const flags=byId('exception_flags');flags.desc='Good judgment about which warehouse exceptions matter.';flags.rv={s:'changes',key:reqKey(flags),sentAt:'Dec 9, 2026',sentIso:'2026-12-09T15:00:00Z',at:'Dec 10, 2026',by:OWN_REVIEWER,note:'Say what work would show this, for example the rules that decide what gets flagged and how they were checked.'};
 return {...j,reqs:draft,dirty:true,publishedSnapshot:{jobTitle:j.jobTitle,desc:j.desc,reqs:live,w:j.w.slice(),min:j.min,loc:j.loc,city:j.city}};
}
