// Promises with screens, part 1 (claims audit, 2026-12-13). Everything the copy offers a candidate or employer has a flow:
//  1. Requests about a job go to that job's employer, who decides. Human reviews and accommodations sit in a queue beside
//     "Without AI ratings" (compliance.js altQueue). The reviewer reads the masked evidence for the requirement and records
//     "Reviewed, no change" or "Corrected": a teammate rating (humanratings.js) that replaces the AI rating for that
//     requirement on that job, with a reason. The candidate gets a notice with the outcome. The operator keeps oversight
//     (status, age, overdue) on Candidate requests, never the evidence or the candidate's words.
//     Requests that aren't about a job (correct my profile) stay with the operator's request and data-request flows.
//  2. "Be considered without AI ratings" is a request type in Settings → Your data, for any job the work is shared with.
//  3. Re-consent: the operator publishes a new policy version (Operator → Instance → Policies). Signed-in candidates, and
//     employer users for the employer terms, see a short page before continuing: what changed, Accept, or the way out.
//  4. Agent access (agents.js) is reachable: candidate Settings → Agent access and the recruiter's Your account.
//  5. Company review outcomes reach the company's Admins in the bell. A Global Privacy Control signal is recorded on the
//     account (Activity and export).
// Hooks are guarded and wrap functions from earlier files; app.js functions are wrapped once app.js has loaded
// (ensureInstance runs from app.js).
globalThis.TB??={modals:{},actions:{},forms:{}};
TB.pubRoutes??={};TB.opPages??={};TB.rolePages??={};TB.rsetTabs??={};
const CL_DUE_DAYS=14;
const clId=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const clAge=at=>Math.max(0,Math.floor((Date.now()-new Date(at).getTime())/864e5));
const clErr=(sel,err)=>{const e=$(sel);if(e)e.textContent=err;else toast(err);};

/* ---------- 1. requests about a job go to its employer ---------- */
// Jobs the demo candidate's approved work is listed for: the job they shared through an invite, and the current job
// whose review list includes them. Never a company they blocked.
function candSharedJobs(){
 if((S.blocked||[]).some(n=>acNorm(n)===acNorm(S.company?.name)))return [];
 return publishedJobs().filter(j=>(typeof ownSharedWith==='function'&&ownSharedWith(j.id))||(j.id===S.jobId&&ownCandidate().n>0));
}
if(typeof REQUEST_TYPES!=='undefined')REQUEST_TYPES.noai??=['Be considered without AI ratings','A person reads your evidence for one job, with no AI ratings shown.'];
const ER_STATUS={requested:['Requested','live'],acknowledged:['Acknowledged','live'],completed:['Completed','ok']};
const ER_KIND={review:'Human review',accommodation:'Accommodation'};
const empReqs=()=>S.empReqs??=[];
const erFind=id=>empReqs().find(x=>x.id===id)||null;
const erCo=jobId=>S.cInvite?.jobId===jobId?S.cInvite.co:S.company.name;
// Creates the employer's item. source is who sent it: the candidate, or the operator forwarding a report.
function sendEmpRequest({kind,cid='4821',jobId,reqId='',detail='',source='Candidate'}){
 if(!ER_KIND[kind])return {error:'Choose a review or an accommodation.'};
 const j=allJobs().find(x=>x.id===jobId);if(!j)return {error:'Choose a job.'};
 const r=reqId?reqsOf(cfgFor(jobId)).find(x=>x.id===reqId):null;if(reqId&&!r)return {error:'Choose a requirement from that job.'};
 const at=new Date().toISOString(),co=erCo(jobId);
 const x={id:clId('er'),kind,cid:cid||'',jobId,job:j.jobTitle,co,reqId:r?.id||'',reqName:r?.n||'',detail:String(detail||'').trim(),at,status:'requested',source,history:[{s:'requested',at,by:source}]};
 empReqs().unshift(x);
 if(x.cid)activity(kind==='review'?'review-req':'accommodation',kind==='review'?`Asked ${co} for a human review${x.reqName?` of “${x.reqName}”`:''} for “${x.job}”`:`Asked ${co} for an accommodation for “${x.job}”`,{cid:x.cid,co,job:x.job,jobId});
 activity('ai-alt-emp',`${x.cid?`Candidate #${x.cid}`:'An applicant'} asked for ${kind==='review'?'a human review':'an accommodation'}`,{cid:x.cid,jobId,job:x.job,note:x.job});
 return {item:x};
}
// The candidate's request form (account.js) asks this first. null: not about a job, so it goes to the operator.
function routeCandRequest({type,jobId='',reqId='',detail=''}){
 const j=jobId?candSharedJobs().find(x=>x.id===jobId):null;
 if(jobId&&!j)return {error:'Choose a job you’ve shared your work with.'};
 if(type==='noai'){
  if(!j)return {error:'Choose the job to be considered for without AI ratings.'};
  if(altFor('4821',jobId))return {error:'You’ve already asked for this job.'};
  const r=requestAiAlt(jobId);if(!r)return {error:'That job isn’t open.'};r.direct=true;
  return {toast:`Sent to ${r.co}. They’ll consider you without AI ratings for this job.`};
 }
 if((type==='review'||type==='accommodation')&&j){const res=sendEmpRequest({kind:type,jobId,reqId,detail});return res.error?res:{toast:`Sent to ${res.item.co}, who decides on this job.`};}
 const req=j&&reqId?reqsOf(cfgFor(jobId)).find(r=>r.id===reqId):null;
 return {operator:true,about:j?`${j.jobTitle}${req?` · ${req.n}`:''}`:''};
}
// The request form's About list: each shared job, whole or one requirement, or not about a job.
function requestAboutOptions(pre){
 const jobs=candSharedJobs();
 return `<option value="">Not about a job</option>${jobs.map(j=>`<optgroup label="${esc(j.jobTitle)}"><option value="job:${esc(j.id)}" ${pre&&pre===j.id?'selected':''}>${esc(j.jobTitle)}: the whole job</option>${reqsOf(liveOf(j)).map(r=>`<option value="req:${esc(j.id)}:${esc(r.id)}" ${pre===r.n?'selected':''}>${esc(r.n)}</option>`).join('')}</optgroup>`).join('')}`;
}

// Employer handling of an accommodation: requested → acknowledged → completed, with the candidate told each step.
function stepEmpRequest(id,note=''){
 const x=erFind(id);if(!x||x.kind!=='accommodation')return 'That request wasn’t found.';
 const m=viewerMember();if(S.role!=='recruiter'||!m||!onJob(m,x.jobId))return 'Only an Admin or Recruiter on this job can do this.';
 const to={requested:'acknowledged',acknowledged:'completed'}[x.status];if(!to)return 'This request is already completed.';
 note=String(note||'').trim();const at=new Date().toISOString();
 x.status=to;x.history.push({s:to,at,by:m.name,note});if(to==='completed')x.outcome={result:'done',reason:note,by:m.name,at};
 activity('ai-alt-emp',`${ER_STATUS[to][0]}: ${x.cid?`Candidate #${x.cid}`:'An applicant'} asked for an accommodation`,{cid:x.cid,jobId:x.jobId,job:x.job,note:x.job});
 if(x.cid)activity('request-outcome',`${x.co} ${to} your accommodation request for “${x.job}”${note?`: ${note}`:''}`,{cid:x.cid,co:x.co,job:x.job,jobId:x.jobId});
 return '';
}
// The employer's review. Corrected: a teammate rating with the reason, which replaces the AI rating for that requirement.
function resolveEmpReview(id,{result,reqId,s,reason}={}){
 const x=erFind(id);if(!x||x.kind!=='review')return 'That request wasn’t found.';
 if(x.status==='completed')return 'This review is already recorded.';
 const m=viewerMember();if(S.role!=='recruiter'||!m||!['Admin','Recruiter'].includes(m.role)||!onJob(m,x.jobId))return 'Only an Admin or Recruiter on this job can record a review.';
 if(result!=='nochange'&&result!=='corrected')return 'Choose Reviewed, no change or Corrected.';
 reason=String(reason||'').trim();if(reason.length<10)return 'Add a reason the candidate can read.';
 const at=new Date().toISOString();let line;
 if(result==='corrected'){
  const r=hrReqOf(x.jobId,reqId||x.reqId);if(!r)return 'Choose the requirement you corrected.';
  const v=s===''||s===null||s===undefined?NaN:Number(s);if(!Number.isInteger(v)||v<0||v>4)return 'Choose the corrected rating, 0 to 4.';
  const err=rateRequirement({cid:x.cid,jobId:x.jobId,reqId:r.id,s:v,reason});if(err)return err;
  (S.aiCorrections??=[]).push({cid:x.cid,jobId:x.jobId,key:reqKey(r),reqName:r.n,s:v,reason,by:m.id,byName:m.name,at,item:x.id});
  x.outcome={result,reqName:r.n,s:v,reason,by:m.name,at};line=`${x.co} corrected the rating of “${r.n}” for “${x.job}” to ${v}/4. ${reason}`;
 }else{x.outcome={result,reason,by:m.name,at};line=`${x.co} reviewed your assessment for “${x.job}”: no change. ${reason}`;}
 x.status='completed';x.history.push({s:'completed',at,by:m.name});
 activity('ai-alt-emp',`${m.name} recorded a human review for Candidate #${x.cid}: ${result==='corrected'?'corrected':'no change'}`,{cid:x.cid,jobId:x.jobId,job:x.job,note:x.job});
 activity('request-outcome',line,{cid:x.cid,co:x.co,job:x.job,jobId:x.jobId});
 return '';
}
// A correction replaces the AI rating for that candidate, job and requirement wording, in every employer view.
const clCorrection=(cid,jobId,key)=>(S.aiCorrections||[]).filter(x=>x.cid===cid&&x.jobId===jobId&&x.key===key).at(-1)||null;
const clJobCtx=()=>S.role==='candidate'?previewConfig()?.id:(typeof aiJobCtx==='function'?aiJobCtx():S.jobId);
if(typeof assess==='function'){const clAssessRaw=assess;assess=function(c,r){
 const a=clAssessRaw(c,r);if(!c||!r)return a;
 const x=clCorrection(c.id,clJobCtx(),reqKey(r));if(!x)return a;
 const v=[`Corrected after a human review: ${x.reason}`,...(a.v||[null,'',null,'']).slice(1)];
 return x.s===0?{state:'gap',v,corrected:x}:{state:'scored',score:x.s,conf:a.conf||'Medium',v,corrected:x};
};}

const erWho=x=>x.cid?`Candidate #${esc(x.cid)}`:'An applicant';
const erWhat=x=>x.kind==='review'?`${erWho(x)} asked for a human review${x.reqName?` of ${esc(x.reqName)}`:''}`:`${erWho(x)} asked for an accommodation`;
function erRow(x){
 const act=x.kind==='review'?btn('Review','er-review',{id:x.id,class:'primary small'}):btn(x.status==='requested'?'Acknowledge':'Mark completed','er-step',{id:x.id,class:'small'});
 return `<div class="co-row"><div><strong>${erWhat(x)}</strong><span>${esc(x.job)} · ${prettyTime(x.at)}${x.source!=='Candidate'?` · ${esc(x.source)}`:''}</span>${x.kind==='accommodation'&&x.detail?`<span>“${esc(x.detail)}”</span>`:''}</div>${badge(...ER_STATUS[x.status])}${S.role==='recruiter'?act:''}</div>`;
}
// Recruiter Activity: beside "Without AI ratings". Only jobs the viewer is on.
function empReqQueue(){
 const m=viewerMember(),open=empReqs().filter(x=>x.status!=='completed'&&(!m||onJob(m,x.jobId)));
 return `<section class="sheet cl-er-queue"><h2>Reviews and accommodations</h2>${open.length?`<div class="co-list">${open.map(erRow).join('')}</div>`:'<p class="fine">No open requests.</p>'}</section>`;
}
if(typeof altQueue==='function'){const clAltRaw=altQueue;altQueue=function(){return clAltRaw()+empReqQueue();};}
TB.actions['er-review']=(b,id)=>openModal('er-review',id);
TB.actions['er-step']=(b,id)=>{const x=erFind(id);if(x?.status==='acknowledged')return openModal('er-complete',id);const err=stepEmpRequest(id);render();toast(err||'Acknowledged. The candidate sees the new status.');};
TB.modals['er-complete']=m=>{const x=erFind(m.id);if(!x)return '';return dialog('Mark the accommodation completed',`<form id="er-complete-form"><input type="hidden" name="id" value="${esc(x.id)}"><p class="fine">${erWhat(x)} · ${esc(x.job)}</p><label class="field"><span>What you arranged</span><textarea class="input" name="note" rows="3" maxlength="600" required></textarea><small>The candidate sees this.</small></label><div id="er-complete-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Mark completed</button></div></form>`);};
TB.forms['er-complete-form']=(f,fd)=>{const note=String(fd.get('note')||'').trim();if(note.length<5)return clErr('#er-complete-error','Say what you arranged.');const err=stepEmpRequest(String(fd.get('id')),note);if(err)return clErr('#er-complete-error',err);closeModal();render();toast('Completed. The candidate was told.');};
TB.modals['er-review']=m=>{
 const x=erFind(m.id);if(!x)return dialog('Request not found','<p>That request no longer exists.</p>',btn('Close','close-modal',{class:'primary'}));
 const c=candidateById(x.cid),cfg=cfgFor(x.jobId),reqs=reqsOf(cfg),focus=reqs.filter(r=>!x.reqId||r.id===x.reqId);
 const ev=c?focus.map(r=>{const a=assess(c,r),now=a.state==='scored'?`${a.score}/4${a.corrected?' (corrected)':''}`:a.state==='gap'?'No evidence':NOT_ASSESSED;return `<div class="req ev-req"><div class="req-top"><div><h4>${esc(r.n)}</h4>${r.desc?`<p class="req-what">${esc(r.desc)}</p>`:''}</div><div class="score"><small>Rating now</small><b>${esc(now)}</b></div></div>${evidenceCell(c,r)}</div>`;}).join(''):'<p class="fine">This candidate’s evidence isn’t available for this job now.</p>';
 const opts=reqs.map(r=>`<option value="${esc(r.id)}" ${r.id===x.reqId?'selected':''}>${esc(r.n)}</option>`).join('');
 return dialog(`Human review · Candidate #${esc(x.cid)}`,`<form id="er-review-form"><input type="hidden" name="id" value="${esc(x.id)}"><p class="fine">${esc(x.job)} · asked ${prettyTime(x.at)}</p>${x.detail?`<p class="callout">${icon('info')}<span>“${esc(x.detail)}”</span></p>`:''}<h3 class="sec">Evidence</h3><div class="cl-er-ev">${ev}</div>
 <fieldset class="field"><legend>Outcome</legend><div class="choices" role="radiogroup" aria-label="Outcome"><label class="choice"><input type="radio" name="result" value="nochange" checked><span><strong>Reviewed, no change</strong><small>The rating stands. Tell the candidate why.</small></span></label><label class="choice"><input type="radio" name="result" value="corrected"><span><strong>Corrected</strong><small>Your rating replaces the AI rating for this requirement on this job.</small></span></label></div></fieldset>
 <div class="form-grid"><label class="field"><span>Requirement</span><select name="req">${opts}</select></label><label class="field"><span>Corrected rating</span><select name="s"><option value="">Choose</option>${HR_SCALE.map(([v,l])=>`<option value="${v}">${v} · ${esc(l)}</option>`).join('')}</select></label></div>
 <label class="field"><span>Reason</span><textarea class="input" name="reason" rows="3" maxlength="${HR_REASON_MAX}" required placeholder="Point to the work."></textarea><small>The candidate sees this with the outcome.</small></label><div id="er-review-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Record outcome</button></div></form>`);
};
TB.forms['er-review-form']=(f,fd)=>{const err=resolveEmpReview(String(fd.get('id')),{result:String(fd.get('result')||''),reqId:String(fd.get('req')||''),s:String(fd.get('s')??''),reason:String(fd.get('reason')||'')});if(err)return clErr('#er-review-error',err);closeModal();render();toast('Recorded. The candidate gets the outcome.');};

// Candidate: Settings → Your data lists these with their outcome.
const claimsCandRows=()=>empReqs().filter(x=>x.cid==='4821').map(x=>{const o=x.outcome;const out=!o?'':o.result==='corrected'?`Corrected ${esc(o.reqName)} to ${o.s}/4. ${esc(o.reason)}`:o.result==='nochange'?`Reviewed, no change. ${esc(o.reason)}`:esc(o.reason||'Completed');return `<div class="co-row"><div><strong>${ER_KIND[x.kind]} · ${esc(x.co)}</strong><span>${esc(x.job)}${x.reqName?` · ${esc(x.reqName)}`:''}</span><span>${prettyTime(x.at)}</span>${out?`<span>Outcome: ${out}</span>`:''}</div>${badge(...ER_STATUS[x.status])}</div>`;}).join('');

// Operator oversight on Candidate requests: status, age and overdue only. No evidence, no candidate words.
function empOversight(){
 const rows=[...empReqs().map(x=>({kind:ER_KIND[x.kind],co:x.co,job:x.job,at:x.at,status:x.status})),...(typeof altReqs==='function'?altReqs().filter(r=>altVisible(r)).map(r=>({kind:'Without AI ratings',co:r.co,job:r.job,at:r.at,status:r.status})):[])];
 const late=x=>x.status!=='completed'&&clAge(x.at)>CL_DUE_DAYS;
 return `<section class="sheet cl-oversight"><h2>With employers</h2><p class="fine">Reviews, accommodations and AI opt-outs for a job are decided by that employer. You see status and age only.</p>${rows.length?`<div class="co-list">${rows.map(x=>`<div class="co-row"><div><strong>${esc(x.kind)} · ${esc(x.co)}</strong><span>${esc(x.job)} · open ${clAge(x.at)===0?'today':plural(clAge(x.at),'day')}</span></div>${late(x)?badge(`Overdue, over ${CL_DUE_DAYS} days`,'warn','clock'):''}${badge(...ER_STATUS[x.status])}</div>`).join('')}</div>`:'<p class="fine">Nothing sent to employers yet.</p>'}</section>`;
}
if(typeof requestQueuePage==='function'){const clRqRaw=requestQueuePage;requestQueuePage=function(){return clRqRaw()+empOversight();};}

// Accessibility page: "we'll pass it on" sends an accommodation request to the employer.
function a11yAskForm(){
 if(!S.signedIn||S.role!=='candidate'||!S.onboarded)return `<p class="fine"><a class="link" href="#/signin/candidate">Sign in</a> to send it to the employer for a job you’ve shared with.</p>`;
 const jobs=candSharedJobs();if(!jobs.length)return '<p class="fine">Once you share your work with a job, you can ask its employer here.</p>';
 return `<form id="a11y-ask-form" class="sheet legal-form"><label class="field"><span>Which job?</span><select name="job">${jobs.map(j=>`<option value="${esc(j.id)}">${esc(j.jobTitle)}</option>`).join('')}</select></label><label class="field"><span>What would work for you?</span><textarea class="input" name="detail" rows="3" required maxlength="2000"></textarea></label><div id="a11y-ask-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Send to the employer</button></div></form>`;
}
TB.forms['a11y-ask-form']=(f,fd)=>{const detail=String(fd.get('detail')||'').trim();if(detail.length<10)return clErr('#a11y-ask-error','Add a little more detail.');const res=sendEmpRequest({kind:'accommodation',jobId:String(fd.get('job')||''),detail});if(res.error)return clErr('#a11y-ask-error',res.error);render();toast(`Sent to ${res.item.co}. Track it in Settings · Your data.`);};

/* ---------- 3. re-consent ---------- */
const POL_AUD={candidate:['Privacy notice and candidate terms','Candidates'],employer:['Employer terms','Employer users']};
const policies=()=>{S.policies??={};for(const k of Object.keys(POL_AUD))S.policies[k]??={v:'1.0',summary:'',effective:'',at:''};S.policies.history??=[];return S.policies;};
const polVer=k=>policies()[k].v;
const verGt=(a,b)=>{const x=String(a).split('.').map(Number),y=String(b).split('.').map(Number);for(let i=0;i<Math.max(x.length,y.length);i++){const d=(x[i]||0)-(y[i]||0);if(d)return d>0;}return false;};
const polAcc=()=>{S.policyAcc??={};S.policyAcc.candidate??='1.0';S.policyAcc.employer??={};return S.policyAcc;};
const polAccepted=(k,m)=>k==='candidate'?polAcc().candidate:polAcc().employer[m?.id]||'1.0';
const polMember=a=>a==='manager'?managerMember():(S.team||[]).find(m=>m.you)||null;
function publishPolicy(k,{v,summary,effective}={}){
 if(!POL_AUD[k])return 'Choose which policy changed.';
 v=String(v||'').trim();summary=String(summary||'').trim().replace(/\s+/g,' ');effective=String(effective||'').trim();
 if(!/^\d+(\.\d+){0,2}$/.test(v))return 'Use a version number like 1.1.';
 if(!verGt(v,polVer(k)))return `Use a version after ${polVer(k)}.`;
 if(summary.length<10)return 'Say what changed, so people can decide.';if(summary.length>400)return 'Keep the summary to 400 characters.';
 if(!/^\d{4}-\d{2}-\d{2}$/.test(effective))return 'Choose the date it takes effect.';
 const at=new Date().toISOString();Object.assign(policies()[k],{v,summary,effective,at});policies().history.unshift({k,v,summary,effective,at});
 instLog('Published a policy version',POL_AUD[k][0],`v${v}, effective ${effective}: ${summary}`);return '';
}
// Which policy this signed-in person must accept before continuing, or null.
function policyDue(a){
 if(!S.signedIn)return null;
 if(a==='candidate')return S.onboarded&&verGt(polVer('candidate'),polAccepted('candidate'))?'candidate':null;
 if(a==='recruiter'||a==='manager'){const m=polMember(a);return m&&verGt(polVer('employer'),polAccepted('employer',m))?'employer':null;}
 return null;
}
function acceptPolicy(k,next=''){
 const v=polVer(k);
 if(k==='candidate'){polAcc().candidate=v;activity('consent',`Accepted the privacy notice and candidate terms v${v}`,{cid:'4821'});return '';}
 const m=polMember(String(next).startsWith('/manager')?'manager':'recruiter');if(!m)return 'There’s no account to record this for.';
 polAcc().employer[m.id]=v;activity('settings',`${m.name} accepted the employer terms v${v}`,{by:m.name});return '';
}
const clDay=iso=>{const d=new Date(iso+'T12:00:00');return Number.isFinite(d.getTime())?d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):iso;};
function policyUpdatePage(){
 const k=R.aud||(S.role==='candidate'?'candidate':'employer'),p=policies()[k],next=sysSafePath(R.next)||homeHash(S.role||'candidate');
 const read=k==='candidate'?'<a class="link" href="#/privacy">privacy notice</a> and <a class="link" href="#/terms">candidate terms</a>':'<a class="link" href="#/terms/employers">employer terms</a>';
 const out=k==='candidate'?`<div class="row sys-actions">${btn('Download my data','export',{class:'ghost'})}${btn('Delete my account','delete',{class:'ghost'})}</div>`:`<p class="fine">Don’t agree? An Admin can close the company account in Settings → Data.</p><div class="row sys-actions">${btn('Sign out','signout',{class:'ghost'})}</div>`;
 return sysDoc(`<span class="sys-ico">${icon('file')}</span><h1>We updated the ${esc(POL_AUD[k][0].toLowerCase())}</h1>
 <p class="lead">Version ${esc(p.v)}${p.effective?`, effective ${esc(clDay(p.effective))}`:''}. Accept to continue.</p>
 <div class="sheet cl-pol"><h2>What changed</h2><p>${esc(p.summary||'Wording changes.')}</p><p class="fine">Read the full ${read}.</p></div>
 <div class="row sys-actions">${btn('Accept and continue','policy-accept',{id:`${k}|${next}`,class:'primary'})}</div>${out}`,'sys-policy');
}
sysRoute('policy-update','Policy update',policyUpdatePage);
TB.actions['policy-accept']=(b,id)=>{const [k,next]=String(id).split('|');const err=acceptPolicy(k,next);if(err)return toast(err);go(sysSafePath(next)||homeHash(S.role||'candidate'));toast('Accepted. Thanks.');};
function policiesSection(){
 const ps=policies(),rows=Object.entries(POL_AUD).map(([k,[t,who]])=>`<div class="co-row"><div><strong>${esc(t)}</strong><span>${esc(who)} · v${esc(ps[k].v)}${ps[k].effective?` · effective ${esc(clDay(ps[k].effective))}`:''}</span>${ps[k].summary?`<span>${esc(ps[k].summary)}</span>`:''}</div>${badge('v'+ps[k].v)}</div>`).join('');
 return `<form id="pol-form" class="sheet cl-pol-form"><h2>Policies</h2><p class="fine">Publish a new version. People who accepted an older one are asked again before they continue.</p><div class="co-list">${rows}</div><div class="form-grid"><label class="field"><span>Policy</span><select name="k">${Object.entries(POL_AUD).map(([k,[t]])=>`<option value="${k}">${esc(t)}</option>`).join('')}</select></label><label class="field"><span>Version</span><input class="input" name="v" maxlength="10" placeholder="1.1" required></label><label class="field"><span>Effective</span><input class="input" name="effective" type="date" required></label></div><label class="field"><span>What changed</span><textarea class="input" name="summary" rows="2" maxlength="400" required></textarea><small>Shown to people before they accept.</small></label><div id="pol-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Publish version</button></div></form>`;
}
TB.forms['pol-form']=(f,fd)=>{const err=publishPolicy(String(fd.get('k')||''),{v:fd.get('v'),summary:fd.get('summary'),effective:fd.get('effective')});if(err)return clErr('#pol-error',err);render();toast('Published. People are asked to accept it before they continue.');};
if(TB.opPages.instance){const clInstRaw=TB.opPages.instance.page;TB.opPages.instance.page=()=>clInstRaw()+policiesSection();}

/* ---------- 5. GPC on the account ---------- */
function noteGpc(a){
 if(!S.signedIn||S.gpc||typeof gpcOn!=='function'||!gpcOn())return;
 S.gpc={at:new Date().toISOString(),role:a};
 activity('privacy','Global Privacy Control signal recorded: opted out of selling and sharing',a==='candidate'?{cid:'4821'}:{});
}
// The routing gate (system.js): after the system pages, record GPC and ask for any policy acceptance.
if(typeof sysGate==='function'){const clGateRaw=sysGate;sysGate=function(a,page,path){const g=clGateRaw(a,page,path);if(g)return g;noteGpc(a);const k=policyDue(a);return k?{name:'pub',key:'policy-update',aud:k,next:path}:null;};}

/* ---------- bell items ---------- */
const CO_OUTCOME={Approved:'Your company was approved. You can read evidence and reveal.','Needs info':'The reviewer needs more information about your company.',Rejected:'Your company wasn’t approved.',Suspended:'Your company’s account was suspended.',Reinstated:'Your company was reinstated.'};
if(typeof teamItems==='function'){const clTeamRaw=teamItems;teamItems=function(m){
 const out=clTeamRaw(m);if(!m||m.role!=='Admin')return out;
 (S.company?.reviewHistory||[]).forEach((h,i)=>{if(h.actor==='Operator'&&CO_OUTCOME[h.action])out.push({id:ntfId('cor',i,h.at,h.action),kind:'company',pref:'company',text:CO_OUTCOME[h.action],sub:'Company review',at:h.at,href:'/recruiter/company'});});
 for(const q of typeof coDataReqs==='function'?coDataReqs():[])if(q.status==='open'&&q.company===S.company.name)out.push({id:ntfId('cdr',q.id),kind:'datareq',pref:'datarequests',text:`The team that runs this Truthboard asked about information you hold (${q.ref})`,sub:'Data request',at:q.at,href:'/recruiter/settings/datareqs'});
 return out;
};}
if(typeof candItems==='function'){const clCandRaw=candItems;candItems=function(){
 const out=clCandRaw();
 for(const a of candLogs())if(['request-outcome','takedown-notice'].includes(a.type))out.push({id:ntfId(a.type,a.at,a.text),kind:a.type==='takedown-notice'?'access':'reply',pref:a.type==='takedown-notice'?'updates':'replies',text:a.text,sub:a.job||'',at:a.at,href:a.type==='takedown-notice'?'/candidate/evidence':'/candidate/settings/data'});
 for(const p of policies().history.filter(x=>x.k==='candidate'))out.push({id:ntfId('polv',p.v),kind:'policy',pref:'policy',text:`The privacy notice and terms changed (v${p.v})`,sub:p.summary,at:p.at,href:'/privacy'});
 return out;
};}

/* ---------- 4. agent access ---------- */
TB.rolePages.recruiter??={};
TB.rolePages.recruiter.agents={id:'ragents',title:'Agent access',page:()=>agentsPage()};
{const clMenuRaw=TB.accountMenu;TB.accountMenu=role=>(clMenuRaw?.(role)||'')+(role==='recruiter'?'<a role="menuitem" href="#/recruiter/agents">Agent access</a>':'');}

/* ---------- app.js functions, wrapped once app.js has loaded ---------- */
// A hidden excerpt (fulfil.js, report actions) leaves every employer view and the candidate's preview. A suspended
// candidate account shows no excerpts to anyone else.
let clAppWrapped=false;
function clWrapApp(){
 if(clAppWrapped||typeof ownCandidate!=='function')return;clAppWrapped=true;
 const raw=ownCandidate;
 ownCandidate=function(only){
  if(only)return raw(only);
  if(!prefsReady())return raw();
  if(S.candSusp)return raw([]);
  return S.receipts.some(r=>r.hiddenBy)?raw(approved().filter(r=>!r.hiddenBy)):raw();
 };
}
if(typeof ensureInstance==='function'){const clEnsureRaw=ensureInstance;ensureInstance=function(){clEnsureRaw();clWrapApp();};}
