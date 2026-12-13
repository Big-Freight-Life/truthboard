// Job requests (requisitions): a hiring manager asks for a role, an Admin or Recruiter decides, and an approved
// request becomes a draft job pre-filled from it. The idea is borrowed from HR tools' "job requisition"; no code is.
// States: draft -> submitted -> approved | changes (back to the manager, who edits and resubmits) | declined.
// Rules:
// - Requests are employer-internal. Their activity type ('requisition') is in EMPLOYER_ONLY, they hold no candidate
//   data, and the job they create is an unpublished draft, so nothing here ever reaches a candidate (spec 6.6).
// - Every request carries the four core requirements, always; the manager may suggest up to four of their own, with
//   the same rules as the job editor (requirements.js): a name and a "what evidence shows this" line, distinct names,
//   and no wording that describes the person. The reason for the role is held to the same person-wording check.
// - Only an Admin or Recruiter decides. Asking for changes and declining need a note. A declined request creates nothing.
// - Every step is kept in the request's history: who did what, and when.
globalThis.TB??={modals:{},actions:{},forms:{}};
const RQ_STATES={draft:['Draft',''],submitted:['Waiting for approval','live'],changes:['Changes requested','warn'],approved:['Approved','ok'],declined:['Declined',''],withdrawn:['Withdrawn','']};
const RQ_DECIDERS=['Admin','Recruiter'];
const RQ_WHY_MAX=600;
const rqBadge=r=>badge(RQ_STATES[r.status][0],RQ_STATES[r.status][1]);
const rqList=()=>(S.requisitions||=[]);
const rqOf=id=>rqList().find(r=>r.id===id)||null;
const rqNewId=()=>'rq'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const rqStart=d=>{const t=new Date(String(d||'')+'T12:00:00');return Number.isNaN(t.getTime())?'':t.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});};
const rqMoney=n=>'$'+Number(n).toLocaleString('en-US');
const rqPay=r=>r.payMin&&r.payMax?`${rqMoney(r.payMin)} to ${rqMoney(r.payMax)} ${r.payPeriod==='hour'?'an hour':'a year'}`:'';
const rqEditable=r=>!!r&&S.role==='manager'&&managerMember()?.id===r.by&&['draft','changes'].includes(r.status);
// Who decides: an Admin or Recruiter in the recruiter workspace. A hiring manager never approves their own request.
// Who may decide follows company Settings (settings.js): an active Admin, or the named approver if one is set.
const rqDecider=()=>{if(S.role==='manager')return null;const m=viewerMember();if(!m||m.status!=='active')return null;return (typeof mayApproveJobRequest==='function'?mayApproveJobRequest(m):RQ_DECIDERS.includes(m.role))?m:null;};
function rqLog(r,action,note='',who=null){
 const m=who||(S.role==='manager'?managerMember():viewerMember());
 r.history.push({at:new Date().toISOString(),by:m?.id||'',byName:m?.name||'',byRole:m?.role||'',action,note});
 activity('requisition',`${m?.name||'A teammate'}: ${action} · “${r.title}”`,{rqId:r.id});
}

/* ---------- demo ---------- */
const rqDemo=()=>[
 {id:'rq-demo1',title:'Freight Exceptions Analyst',why:'Exception volume on the overnight shift doubled since August. We need someone to build the rules and small tools that decide what gets flagged for a person.',headcount:1,start:'2027-02-01',loc:'TX',city:'Austin',payMin:'90000',payMax:'115000',payPeriod:'year',reqs:[{id:'rqr-d1',n:'Exception flagging',desc:'Rules or tools that decide what gets flagged for a person, and how those rules were checked.'},{id:'rqr-d2',n:'Reporting and dashboards',desc:'A dashboard or report other people rely on to plan or track work.'}],status:'submitted',by:'t3',byName:'Morgan Hale',jobId:null,history:[{at:'2026-11-30T15:10:00.000Z',by:'t3',byName:'Morgan Hale',byRole:HM_ROLE,action:'Started a draft',note:''},{at:'2026-12-01T16:45:00.000Z',by:'t3',byName:'Morgan Hale',byRole:HM_ROLE,action:'Submitted for approval',note:''}]},
 {id:'rq-demo2',title:'Support Knowledge Engineer',why:'',headcount:1,start:'',loc:'TX',city:'Austin',payMin:'',payMax:'',payPeriod:'year',reqs:[],status:'draft',by:'t3',byName:'Morgan Hale',jobId:null,history:[{at:'2026-12-10T14:05:00.000Z',by:'t3',byName:'Morgan Hale',byRole:HM_ROLE,action:'Started a draft',note:''}]}
];
// Older saved workspaces get the demo requests once; a new company starts with none.
function ensureRqDemo(){
 S.requisitions??=[];if(S.rqSeeded)return;S.rqSeeded=true;
 if(S.company?.name==='Northfield Freight'&&!S.requisitions.length)S.requisitions=rqDemo();
}

/* ---------- rules ---------- */
// What has to be true before a request can go for approval. Same requirement rules as the job editor.
function rqFindings(r){
 const out=[],add=(id,text)=>out.push({id,text});
 if(!String(r.title||'').trim())add('title','Add the role title.');
 if(!String(r.why||'').trim())add('why','Say why the role is needed.');
 else if(String(r.why).length>RQ_WHY_MAX)add('why-long',`Keep the reason to ${RQ_WHY_MAX} characters.`);
 const t=personWording({n:r.title||'',desc:r.why||''});if(t)add('why-person',`“${t.word}” is about ${t.what}, not the work. Describe the work the role needs.`);
 if(!Number.isInteger(Number(r.headcount))||Number(r.headcount)<1)add('headcount','Enter a headcount of one or more.');
 if(!rqStart(r.start))add('start','Choose a target start date.');
 if(!LOCS[r.loc])add('loc','Choose a U.S. state for the role.');
 if(r.payMin===''||r.payMax===''||!(Number(r.payMin)>0)||Number(r.payMax)<Number(r.payMin))add('pay','Enter a pay range: both amounts, with the maximum at least the minimum.');
 const rs=r.reqs||[];
 if(rs.length>ROLE_MAX)add('req-max',`Suggest up to ${ROLE_MAX} of your own requirements.`);
 rs.forEach((q,i)=>{
  const label=`Requirement ${i+1}`;
  if(!String(q.n||'').trim())add('req-name-'+i,`${label} needs a short name.`);
  else if(!String(q.desc||'').trim())add('req-desc-'+i,`${label} needs a line on what evidence shows it.`);
  const hit=personWording(q);if(hit)add('req-person-'+i,`${label} uses “${hit.word}”, which is about ${hit.what}, not the work.`);
 });
 const names=[...coreReqs(),...rs].map(q=>norm(q.n)).filter(Boolean);if(new Set(names).size<names.length)add('req-dup','Make each requirement distinct from the others and from the core four.');
 return out;
}
function rqNew(title){
 const me=managerMember();
 if(S.role!=='manager'||!me)return {error:'Only a hiring manager can request a role.'};
 const t=String(title||'').trim();if(!t)return {error:'Enter a role title.'};
 const hit=personWording({n:t,desc:''});if(hit)return {error:`“${hit.word}” is about ${hit.what}, not the work. Name the role instead.`};
 const r={id:rqNewId(),title:t,why:'',headcount:1,start:'',loc:'TX',city:LOCS.TX.city,payMin:'',payMax:'',payPeriod:'year',reqs:[],status:'draft',by:me.id,byName:me.name,jobId:null,history:[]};
 rqList().unshift(r);rqLog(r,'Started a draft');return {id:r.id};
}
function rqSet(r,field,value){
 if(!rqEditable(r))return false;
 if(field==='headcount')r.headcount=value===''?'':Number(value);
 else if(field==='loc'){r.loc=value;r.city=LOCS[value]?.city||'';}
 else if(['title','why','start','city','payMin','payMax','payPeriod'].includes(field))r[field]=String(value);
 else return false;
 return true;
}
function rqAddReq(r){if(!rqEditable(r)||r.reqs.length>=ROLE_MAX)return false;r.reqs.push({id:newReqId(),n:'',desc:''});return true;}
function rqRemoveReq(r,i){if(!rqEditable(r)||!r.reqs[i])return false;r.reqs.splice(i,1);return true;}
// The manager who wrote a request can withdraw it while it's open. Nothing is deleted; the history keeps it.
function rqWithdraw(id){
 const r=rqOf(id),me=managerMember();
 if(!r||S.role!=='manager'||!me||me.id!==r.by)return 'Only the hiring manager who wrote it can withdraw it.';
 if(!['draft','submitted','changes'].includes(r.status))return 'Only an open request can be withdrawn.';
 r.status='withdrawn';rqLog(r,'Withdrawn');return '';
}
// A declined or withdrawn request isn't reopened; the manager starts a new draft from it, so each decision stays on record.
function rqCopy(id){
 const r=rqOf(id),me=managerMember();
 if(!r||S.role!=='manager'||!me||me.id!==r.by)return {error:'Only the hiring manager who wrote it can start again from it.'};
 if(!['declined','withdrawn'].includes(r.status))return {error:'Only a declined or withdrawn request can be started again.'};
 const n={...JSON.parse(JSON.stringify(r)),id:rqNewId(),status:'draft',jobId:null,history:[],from:r.id};
 rqList().unshift(n);rqLog(n,`Started again from “${r.title}”`);rqLog(r,'Started again as a new draft');return {id:n.id};
}
function rqSubmit(id){
 const r=rqOf(id);if(!r)return 'Request not found.';
 if(!rqEditable(r))return 'Only the hiring manager who wrote it can send a draft for approval.';
 const f=rqFindings(r);if(f.length)return f[0].text;
 const again=r.status==='changes';r.status='submitted';rqLog(r,again?'Resubmitted with changes':'Submitted for approval');return '';
}
// Approve, ask for changes or decline. Only approving creates anything: one draft job, pre-filled, never published.
function rqDecide(id,choice,note=''){
 const r=rqOf(id),me=rqDecider();
 if(!me)return 'Only an Admin or Recruiter can decide on a request.';
 if(!r||r.status!=='submitted')return 'Only a request waiting for approval can be decided.';
 const text=String(note||'').trim();
 if(choice==='approve'){const f=rqFindings(r);if(f.length)return f[0].text;r.jobId=rqCreateJob(r);r.status='approved';rqLog(r,'Approved · draft job created',text);return '';}
 if(choice!=='changes'&&choice!=='decline')return 'Choose approve, ask for changes or decline.';
 if(!text)return choice==='changes'?'Say what should change.':'Add a reason for declining.';
 const hit=personWording({n:text,desc:''});if(hit)return `“${hit.word}” is about ${hit.what}, not the work.`;
 r.status=choice==='changes'?'changes':'declined';rqLog(r,choice==='changes'?'Asked for changes':'Declined',text);return '';
}
// The draft job: the request's title, reason, location, pay and headcount, the core four plus the manager's
// suggestions, emphasis spread evenly. It is stored next to the current job, unpublished, with no candidates.
function rqCreateJob(r){
 const id='j'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
 const reqs=[...coreReqs(),...r.reqs.slice(0,ROLE_MAX).map(q=>({id:newReqId(),n:q.n.trim(),desc:q.desc.trim()}))];
 const desc=`${r.why.trim()}\n\n${locationLabel(r.loc,r.city)}\nPay range: ${rqPay(r)}.`;
 S.jobs[id]={jobTitle:r.title.trim(),desc,reqs,w:balancedWeights(reqs),min:2,loc:r.loc,city:r.city||LOCS[r.loc]?.city||'',employmentType:'Full-time',workMode:'Hybrid',payMin:String(r.payMin),payMax:String(r.payMax),payPeriod:r.payPeriod,openings:Number(r.headcount),pub:false,dirty:false,closed:false,closedAt:null,publishedSnapshot:null,revealed:{},decisions:{},saved:[],updated:todayStr(),invite:null,handoff:null,report:null};
 activity('job',`Created “${r.title.trim()}” from ${r.byName}’s request`);
 return id;
}
const rqJob=r=>r.jobId?allJobs().find(j=>j.id===r.jobId)||null:null;

/* ---------- shared pieces ---------- */
const rqFact=(k,v)=>`<div><dt>${k}</dt><dd>${v||'<span class="rq-none">Not set</span>'}</dd></div>`;
function rqFacts(r){
 const loc=LOCS[r.loc];
 return `<dl class="rq-facts">${rqFact('Headcount',esc(r.headcount))}${rqFact('Target start',esc(rqStart(r.start)))}${rqFact('Location',loc?esc(locationLabel(r.loc,r.city))+(loc.ratings?' · AI ratings on':' · AI ratings off'):'')}${rqFact('Pay range',esc(rqPay(r)))}</dl>`;
}
function rqReqsView(r){
 const core=coreReqs().map(q=>`<li class="rq-req"><div><strong>${esc(q.n)}</strong><span>${esc(q.desc)}</span></div>${badge('Core','ok','lock')}</li>`).join('');
 const own=r.reqs.map(q=>`<li class="rq-req"><div><strong>${esc(q.n||'Unnamed')}</strong><span>${esc(q.desc)}</span></div>${badge('Suggested')}</li>`).join('');
 return `<ul class="rq-reqs">${core}${own}</ul>`;
}
function rqHistory(r){
 return `<ol class="rq-hist">${r.history.slice().reverse().map(h=>`<li><span class="rq-dot" aria-hidden="true"></span><div><p><strong>${esc(h.byName)}</strong> <span>${esc(h.byRole)}</span></p><p>${esc(h.action)}</p>${h.note?`<p class="rq-note">${esc(h.note)}</p>`:''}</div><time datetime="${esc(h.at)}">${prettyTime(h.at)}</time></li>`).join('')}</ol>`;
}
function rqJobLine(r,recruiter){
 const j=rqJob(r);if(!j)return '';
 return `<div class="rq-job">${icon('briefcase')}<div><strong>${esc(j.jobTitle)}</strong><span>${jobStatus(j)} job made from this request</span></div>${recruiter?btn('Open job','rq-open-job',{id:j.id,class:'small'}):''}</div>`;
}
function rqLatestNote(r){
 const h=r.history.slice().reverse().find(x=>x.note&&(x.action==='Asked for changes'||x.action==='Declined'));
 if(!h||!['changes','declined'].includes(r.status))return '';
 return `<p class="callout ${r.status==='changes'?'warn':''}">${icon('info')}<span><strong>${esc(h.byName)}:</strong> ${esc(h.note)}</span></p>`;
}
const rqRow=(r,sel,act)=>`<li><button class="cand ${r.id===sel?'active':''}" data-act="${act}" data-id="${esc(r.id)}" aria-pressed="${r.id===sel}"><span class="row between"><strong>${esc(r.title||'Untitled request')}</strong>${rqBadge(r)}</span><span>${plural(Number(r.headcount)||0,'opening')}${rqStart(r.start)?` · from ${rqStart(r.start)}`:''}</span><span class="cand-foot"><span>${esc(r.byName)} · ${prettyTime(r.history.at(-1)?.at||new Date())}</span>${typeof rqAgeTag==='function'?rqAgeTag(r):''}</span></button></li>`;
function rqDetailView(r,recruiter){
 const decide=recruiter&&r.status==='submitted'&&rqDecider();
 const bar=decide?`<div class="actionbar">${btn('Approve','rq-approve',{id:r.id,class:'primary',icon:'check'})}${btn('Ask for changes','rq-changes',{id:r.id})}${btn('Decline','rq-decline',{id:r.id,class:'ghost'})}</div>`:'';
 return `<article class="profile"><header class="profile-head"><div><h2>${esc(r.title)}</h2><p class="fine">Requested by ${esc(r.byName)}</p></div>${rqBadge(r)}</header>${rqLatestNote(r)}${rqJobLine(r,recruiter)}<section class="rq-sec"><h3>Why it’s needed</h3><p class="rq-why">${esc(r.why)||'<span class="rq-none">Not written yet</span>'}</p></section><section class="rq-sec"><h3>Role details</h3>${rqFacts(r)}</section><section class="rq-sec"><h3>Requirements</h3>${rqReqsView(r)}</section><section class="rq-sec"><h3>History</h3>${rqHistory(r)}</section>${bar}</article>`;
}

/* ---------- hiring manager: Requests ---------- */
function rqFlag(q){const hit=personWording(q);return hit?`<p class="req-warn">${icon('info')}<span>“${esc(hit.word)}” is about ${hit.what}, not the work. Say what the work should show.</span></p>`:'';}
const rqCheck=r=>{const f=rqFindings(r);return f.length?`<ul class="rq-check">${f.map(x=>`<li>${icon('info')}<span>${esc(x.text)}</span></li>`).join('')}</ul>`:`<p class="rq-ready">${icon('check')}<span>Ready to send for approval.</span></p>`;};
function rqEditor(r){
 const locs=Object.entries(LOCS).sort((a,b)=>locationOptionLabel(a[0],a[1]).localeCompare(locationOptionLabel(b[0],b[1]))).map(([k,l])=>`<option value="${k}" ${r.loc===k?'selected':''}>${locationOptionLabel(k,l)}${l.ratings?' · AI ratings on':''}</option>`).join('');
 const reqRow=(q,i)=>`<li class="req-ed"><span class="req-ed-n" aria-hidden="true">${i+5}</span><div class="req-ed-main"><label class="field"><span>Name</span><input class="input" data-rq="rn" data-i="${i}" value="${esc(q.n)}" maxlength="60" placeholder="e.g. Reporting and dashboards"></label><label class="field"><span>What evidence shows this</span><input class="input" data-rq="rd" data-i="${i}" value="${esc(q.desc)}" maxlength="160" placeholder="e.g. A dashboard other people rely on to plan work"></label><div id="rq-flag-${i}">${rqFlag(q)}</div></div><div class="req-ed-side"><button class="icon-btn" data-act="rq-req-remove" data-id="${i}" aria-label="Remove ${esc(q.n||`requirement ${i+5}`)}">${icon('close')}</button></div></li>`;
 const again=r.status==='changes';
 return `<article class="profile rq-edit"><header class="profile-head"><div><h2>${esc(r.title||'Untitled request')}</h2><p class="fine">Requested by ${esc(r.byName)}</p></div>${rqBadge(r)}</header>${rqLatestNote(r)}
 <section class="rq-sec"><h3>The role</h3><label class="field"><span>Role title</span><input class="input" data-rq="title" value="${esc(r.title)}" maxlength="120"></label><label class="field"><span>Why it’s needed</span><textarea class="input" data-rq="why" rows="3" maxlength="${RQ_WHY_MAX}" placeholder="e.g. Overnight exceptions doubled; we need tools that decide what a person checks.">${esc(r.why)}</textarea></label>
 <div class="job-details-grid"><label class="field"><span>Headcount</span><input class="input" data-rq="headcount" type="number" min="1" step="1" value="${esc(r.headcount)}"></label><label class="field"><span>Target start</span><input class="input" data-rq="start" type="date" value="${esc(r.start)}"></label><label class="field"><span>State or territory</span><select class="input" data-rq="loc">${locs}</select></label><label class="field"><span>City <em>(optional)</em></span><input class="input" data-rq="city" value="${esc(r.city)}" maxlength="80"></label><div class="field"><span>Pay range</span><div class="pay-range"><label><span class="sr">Minimum pay in dollars</span><input class="input" data-rq="payMin" type="number" min="0" step="1" placeholder="Minimum" value="${esc(r.payMin)}"></label><span>to</span><label><span class="sr">Maximum pay in dollars</span><input class="input" data-rq="payMax" type="number" min="0" step="1" placeholder="Maximum" value="${esc(r.payMax)}"></label></div></div><label class="field"><span>Pay period</span><select class="input" data-rq="payPeriod"><option value="year" ${r.payPeriod!=='hour'?'selected':''}>Per year</option><option value="hour" ${r.payPeriod==='hour'?'selected':''}>Per hour</option></select></label></div></section>
 <section class="rq-sec"><div class="row between"><h3>Requirements</h3><span class="fine">4 core · ${r.reqs.length} of ${ROLE_MAX} suggested</span></div><ul class="rq-reqs">${coreReqs().map(q=>`<li class="rq-req"><div><strong>${esc(q.n)}</strong><span>${esc(q.desc)}</span></div>${badge('Core','ok','lock')}</li>`).join('')}</ul>${r.reqs.length?`<ol class="req-ed-list">${r.reqs.map(reqRow).join('')}</ol>`:''}<div class="rq-add">${btn('Suggest a requirement','rq-req-add',{class:'small',icon:'plus',disabled:r.reqs.length>=ROLE_MAX})}</div></section>
 <section class="rq-sec"><h3>Before you send</h3><div id="rq-check">${rqCheck(r)}</div></section>
 <section class="rq-sec"><h3>History</h3>${rqHistory(r)}</section>
 <div class="actionbar">${btn(again?'Resubmit for approval':'Send for approval','rq-submit',{id:r.id,class:'primary'})}<span class="fine">Changes save as you type.</span></div></article>`;
}
function managerRqPage(){
 ensureRqDemo();
 const sub='Ask for a role. An Admin or Recruiter approves it.';
 const me=managerMember();
 if(!me)return `${head('Requests',sub)}<div class="gate">${icon('lock')}<h2>No hiring manager on this team</h2><p>Invite one from Admin with the Hiring manager role.</p></div>`;
 const items=rqList().filter(r=>r.by===me.id);
 if(!items.some(r=>r.id===S.mRqSel))S.mRqSel=innerWidth>720?items[0]?.id||null:null;
 const r=rqOf(S.mRqSel);
 const list=items.length?`<ul class="cand-list">${items.map(x=>rqRow(x,S.mRqSel,'rq-m-open')).join('')}</ul>`:empty('No requests yet.','Request a role and it appears here.');
 const mine=r&&managerMember()?.id===r.by,mgrBar=r&&mine?(['draft','submitted','changes'].includes(r.status)?`<div class="rq-mgr-actions">${btn('Withdraw request','rq-withdraw',{id:r.id})}</div>`:['declined','withdrawn'].includes(r.status)?`<div class="rq-mgr-actions">${btn('Start again from this','rq-copy',{id:r.id,class:'primary'})}</div>`:''):'';
 const detail=r?`<button class="link back" data-act="rq-m-back">${icon('back')}Requests</button>${rqEditable(r)?rqEditor(r):rqDetailView(r,false)}${mgrBar}`:empty('Pick a request.','Open one to see where it is.');
 return `${head('Requests',sub,btn('Request a role','rq-new',{class:'primary',icon:'plus'}))}<div class="review rq-split ${r?'has-sel':''}"><section class="cands" aria-label="Your requests">${list}</section><section class="detail" id="review-detail" aria-label="Selected request">${detail}</section></div>`;
}

/* ---------- recruiter: the approval queue ---------- */
function recruiterRqPage(){
 ensureRqDemo();
 const sub='Roles your hiring managers asked for.';
 const sent=rqList().filter(r=>r.status!=='draft'),waiting=sent.filter(r=>r.status==='submitted');
 const f=typeof rqFilterId==='function'?rqFilterId():S.rqFilter==='all'?'all':'open',items=typeof rqFilterItems==='function'?rqFilterItems(sent,f):f==='all'?sent:waiting;
 if(!items.some(r=>r.id===S.rqSel))S.rqSel=innerWidth>720?items[0]?.id||null:null;
 const r=rqOf(S.rqSel);
 const tabs=`<div class="tabs rq-tabs" role="group" aria-label="Request status">${(typeof rqFilterTabs==='function'?rqFilterTabs(sent):[['open','Waiting',waiting.length],['all','All',sent.length]]).map(([id,l,n])=>`<button class="${f===id?'active':''}" data-act="rq-filter" data-id="${id}" aria-pressed="${f===id}">${l}<i>${n}</i></button>`).join('')}</div>`;
 const list=items.length?`<ul class="cand-list">${items.map(x=>rqRow(x,S.rqSel,'rq-open')).join('')}</ul>`:empty(f==='open'?'Nothing waiting.':'No requests yet.',f==='open'?'New requests from hiring managers appear here.':'When a hiring manager sends a request, it appears here.');
 const detail=r?`<button class="link back" data-act="rq-back">${icon('back')}Requests</button>${rqDetailView(r,true)}`:empty('Pick a request.','Open one to approve it, ask for changes or decline it.');
 return `${head('Requests',sub,btn('Jobs','nav',{id:'jobs',icon:'briefcase'}))}<div class="review rq-split ${r?'has-sel':''}"><section class="cands" aria-label="Requests">${tabs}${list}</section><section class="detail" id="review-detail" aria-label="Selected request">${detail}</section></div>`;
}
const rqNavButton=()=>btn('Requests','nav',{id:'reqs',class:'ghost'});

/* ---------- actions ---------- */
const rqErr=(sel,msg)=>{const e=$(sel);if(e)e.textContent=msg;};
TB.actions['rq-m-open']=(b,id)=>{S.mRqSel=id;anchor=null;render();showDetail();};
TB.actions['rq-open']=(b,id)=>{S.rqSel=id;anchor=null;render();showDetail();};
TB.actions['rq-m-back']=()=>{S.mRqSel=null;render();};
TB.actions['rq-back']=()=>{S.rqSel=null;render();};
TB.actions['rq-filter']=(b,id)=>{S.rqFilter=id;S.rqSel=null;render();};
TB.actions['rq-req-add']=()=>{const r=rqOf(S.mRqSel);if(rqAddReq(r)){render();$(`[data-rq="rn"][data-i="${r.reqs.length-1}"]`)?.focus?.();}};
TB.actions['rq-req-remove']=(b,i)=>{if(rqRemoveReq(rqOf(S.mRqSel),Number(i)))render();};
TB.actions['rq-submit']=(b,id)=>{const err=rqSubmit(id);render();toast(err||'Sent for approval. You’ll see the decision here.');};
TB.actions['rq-open-job']=(b,id)=>{if(!allJobs().some(j=>j.id===id))return;switchJob(id);go('/recruiter/job');};
TB.actions['rq-new']=()=>openModal('rq-new');
TB.modals['rq-new']=()=>dialog('Request a role',`<form id="rq-new-form"><label class="field"><span>Role title</span><input class="input" name="title" required maxlength="120" autofocus placeholder="e.g. Freight Exceptions Analyst"></label><p class="fine">Next, add why it’s needed, headcount, start, location, pay and any requirements you’d suggest.</p><div id="rq-new-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Start a draft</button></div></form>`);
TB.forms['rq-new-form']=(f,fd)=>{const out=rqNew(fd.get('title'));if(out.error)return rqErr('#rq-new-error',out.error);S.mRqSel=out.id;closeModal();render();toast('Draft started. Only your team sees it.');};
TB.actions['rq-approve']=(b,id)=>openModal('rq-approve',id);
TB.modals['rq-approve']=m=>{const r=rqOf(m.id);if(!r)return '';return dialog(`Approve “${esc(r.title)}”?`,`<ul class="ticks plain"><li>A draft job is created from this request: title, reason, location, pay, headcount and requirements.</li><li>Nothing is published. You edit and publish the job when it’s ready.</li><li>${esc(r.byName)} sees it was approved.</li></ul><div id="rq-approve-error" class="error" role="alert"></div>`,btn('Cancel','close-modal',{class:'ghost'})+btn('Approve and create draft job','rq-approve-confirm',{id:r.id,class:'primary'}));};
TB.actions['rq-approve-confirm']=(b,id)=>{const err=rqDecide(id,'approve');if(err)return rqErr('#rq-approve-error',err);closeModal();render();toast('Approved. A draft job is ready to edit.',{label:'Open job',act:'rq-open-job',id:rqOf(id).jobId});};
const rqNoteDialog=(m,choice)=>{const r=rqOf(m.id);if(!r)return '';const changes=choice==='changes';return dialog(changes?`Ask for changes to “${esc(r.title)}”`:`Decline “${esc(r.title)}”?`,`<form id="rq-note-form"><input type="hidden" name="id" value="${esc(r.id)}"><input type="hidden" name="choice" value="${choice}"><label class="field"><span>${changes?'What should change':'Reason'}</span><textarea class="input" name="note" rows="3" maxlength="400" required placeholder="${changes?'e.g. Confirm the pay range with finance before we draft the job.':'e.g. The budget for this role moved to next year.'}"></textarea><small>${esc(r.byName)} sees this note.${changes?'':' Declining creates nothing.'}</small></label><div id="rq-note-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">${changes?'Ask for changes':'Decline request'}</button></div></form>`);};
TB.actions['rq-changes']=(b,id)=>openModal('rq-changes',id);
TB.actions['rq-decline']=(b,id)=>openModal('rq-decline',id);
TB.modals['rq-changes']=m=>rqNoteDialog(m,'changes');
TB.modals['rq-decline']=m=>rqNoteDialog(m,'decline');
TB.forms['rq-note-form']=(f,fd)=>{const choice=String(fd.get('choice')),err=rqDecide(String(fd.get('id')),choice,String(fd.get('note')||''));if(err)return rqErr('#rq-note-error',err);closeModal();render();toast(choice==='changes'?'Sent back for changes.':'Declined. Nothing was created.');};
// Typing in the editor saves to the request and refreshes only the checks, so focus stays where it is.
function rqInput(t){
 const r=rqOf(S.mRqSel);if(!rqEditable(r))return;const k=t.dataset.rq,i=Number(t.dataset.i);
 if(k==='rn'||k==='rd'){const q=r.reqs[i];if(!q)return;q[k==='rn'?'n':'desc']=t.value;const el=$('#rq-flag-'+i);if(el)el.innerHTML=rqFlag(q);}
 else rqSet(r,k,t.value);
 if(k==='loc'){const c=$('[data-rq="city"]');if(c)c.value=r.city;}
 const ck=$('#rq-check');if(ck)ck.innerHTML=rqCheck(r);
}

TB.actions['rq-withdraw']=(b,id)=>{const err=rqWithdraw(id);render();toast(err||'Request withdrawn. It stays in your list with its history.');};
TB.actions['rq-copy']=(b,id)=>{const res=rqCopy(id);if(res.error)return toast(res.error);S.mRqSel=res.id;render();toast('New draft started from the earlier request.');};
