// Page enhancements (docs/page-enhancements.md, the High rows; concepts borrowed from Frappe HR and the Frappe desk,
// no code). One file, with small anchored hooks in the pages it improves:
// - Jobs list: status counts that filter, location and AI-ratings filters, title search (job fields only).
// - Job editor: Closes on (a warning before, then the existing close path with reason "other" and its candidate notice),
//   Show pay range on the invite page (required in pay-transparency states), Changes since publishing and a per-job
//   change history (who, what, when; employer-only).
// - Job requests: status counts and filters, and how long each open request has waited.
// - Interviews: feedback status per interviewer (Waiting, Given, Overdue), a due date and reminders. Never content.
// - Review: a history for this candidate on this job, and neutral filters. Never a filter or sort by rating,
//   confidence, source or referrer, and the neutral order is kept.
// - Hiring manager inbox: New, Feedback owed and Commented, grouped by job.
// - Company settings: Reminders (toggles, lead times, templates with locked lines, live preview) and an audit log with
//   filters, old → new values and a simulated CSV export.
// - Compliance: "considered without AI ratings" requests get an assignee, an age, a due date and a reminder.
// Reminders are simulated: an in-app item plus an activity entry ('reminder', employer-only). Nothing is sent.
globalThis.TB??={modals:{},actions:{},forms:{}};

/* ---------- shared ---------- */
const enh=()=>{S.enh??={};const e=S.enh;e.reads??={};e.events??=[];e.reminders??=[];e.sent??={};e.fbDue??={};e.mSeen??={};return e;};
const isoDay=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const validDay=s=>/^\d{4}-\d{2}-\d{2}$/.test(String(s||''))&&!Number.isNaN(new Date(s+'T12:00:00').getTime());
const addDays=(iso,n)=>{const d=new Date(iso+'T12:00:00');d.setDate(d.getDate()+n);return isoDay(d);};
const daysUntil=iso=>Math.round((new Date(iso+'T12:00:00')-new Date(isoDay()+'T12:00:00'))/864e5);
const fmtDay=iso=>validDay(iso)?new Date(iso+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'';
const daysAgo=at=>Math.max(0,Math.floor((Date.now()-new Date(at).getTime())/864e5));
const ageText=n=>n===0?'today':plural(n,'day');
const jobRef=id=>id===S.jobId?S:S.jobs?.[id]||null;
const meName=()=>viewerMember()?.name||'Sam Rivera';
// The recruiter who owns the demo's jobs (you). Jobs have no owner field yet (a Medium item).
const jobOwner=()=>(S.team||[]).find(m=>m.you)||(S.team||[]).find(m=>m.role==='Admin')||null;

// Older saved workspaces and the demo company get a few starting values once; removing them afterwards sticks.
function ensureEnh(){
 enh();if(S.enhSeeded)return;S.enhSeeded=true;
 if(S.company?.name!=='Northfield Freight')return;
 const j1=jobRef('j1'),j2=jobRef('j2'),j3=jobRef('j3');
 if(j1){j1.showPay??=true;j1.closesOn||=addDays(isoDay(),45);}
 if(j3)j3.showPay??=true;
 if(j2&&!j2.closed)j2.closesOn||=addDays(isoDay(),2);
 const seed=(jobId,title,text,at,from='',to='')=>S.activity.push({type:'job-change',text,at,jobId,jobTitle:title,by:'Sam Rivera',from,to,area:'Jobs'});
 if(j1)seed('j1',j1.jobTitle,'Published the job','2026-11-06T16:00:00.000Z');
 if(j2){seed('j2',j2.jobTitle,'Changed the emphasis of AI judgment','2026-11-04T17:30:00.000Z','10%','15%');seed('j2',j2.jobTitle,'Published the job','2026-10-30T15:00:00.000Z');}
}

/* ---------- reminders (simulated) ---------- */
// Each kind: a toggle and a lead time in Settings > Reminders, and a template with locked lines. Employer-facing only.
const REM_KINDS={
 interview:{name:'Interview reminder',help:'Before a scheduled interview round.',lead:1,leads:[0,1,2],subject:'Interview for {job} coming up',intro:'You have an interview round coming up for {job} at {company}. The kit and its suggested questions are ready.',sample:'Work walkthrough with Candidate #1193 is tomorrow at 10:00.'},
 feedback:{name:'Feedback reminder',help:'Before interview feedback is due, and again once it’s overdue.',lead:1,leads:[0,1,2,3],subject:'Interview feedback for {job}',intro:'Your interview feedback helps your team decide. Add it while the round is fresh.',sample:'Interview feedback for Candidate #1193 (Work walkthrough) is due Dec 18, 2026.'},
 closing:{name:'Job-closing warning',help:'Before a job’s Closes on date. Extend the date to keep it open.',lead:3,leads:[1,2,3,5,7],subject:'{job} closes soon',intro:'{job} at {company} is set to close. When it closes, candidates are told the role was closed.',sample:'“Support Automation Engineer” closes Dec 16, 2026 (in 3 days).'},
 request:{name:'Request waiting',help:'After a job request has waited this long for approval.',lead:3,leads:[1,2,3,5,7],subject:'A job request is waiting for you',intro:'A hiring manager at {company} is waiting for a decision on a job request.',sample:'“Freight Exceptions Analyst” has waited 3 days for approval.'},
 followup:{name:'Follow-up due',help:'Before a follow-up you set on a decision is due.',lead:1,leads:[0,1,2,3],subject:'A follow-up for {job} is due',intro:'You set a follow-up on a decision for {job}.',sample:'Follow-up for Candidate #4821 on “Support Automation Engineer” is due Dec 15, 2026.'}
};
const REM_LOCKED=['{what}','Only your team gets this reminder. Candidates never do.'];
const ALT_KIND={name:'Considered without AI ratings',subject:'A request is due soon'};
const remLeadText=(k,n)=>k==='request'?`After ${plural(n,'day')}`:n===0?(k==='interview'?'Same day':'On the due date'):`${plural(n,'day')} before`;
function remSettings(){const s=ensureSettings();s.reminders??={};s.remTemplates??={};for(const [k,d] of Object.entries(REM_KINDS))s.reminders[k]??={on:true,lead:d.lead};return s;}
const remOn=k=>!!remSettings().reminders[k]?.on;
const remLead=k=>Number(remSettings().reminders[k]?.lead??REM_KINDS[k]?.lead??0);
// One path for every reminder: an in-app item for the person and an activity entry. Auto reminders go once per key and
// only when the kind is on; a reminder someone sends by hand (force) always goes.
function remind({kind,key,to,text,jobId='',cid='',force=false}){
 const e=enh();if(!to)return null;
 if(!force&&(e.sent[key]||(REM_KINDS[kind]&&!remOn(kind))))return null;
 const at=new Date().toISOString();if(key)e.sent[key]=at;
 const r={id:'rm'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),kind,to:to.id,toName:to.name,text,jobId,cid,at,by:force?meName():'Truthboard'};
 e.reminders.unshift(r);
 activity('reminder',`Reminder to ${to.name}: ${text}`,{kind,jobId,...(cid?{cid}:{}),note:`In-app reminder to ${to.name}. Nothing was emailed.`});
 return r;
}
const remindersFor=id=>enh().reminders.filter(r=>r.to===id);
const remKindName=k=>(REM_KINDS[k]||TB.remKinds?.[k]||ALT_KIND).name;
function remindersQueue(){
 const list=enh().reminders.slice(0,6);
 return `<section class="sheet enh-rem-queue"><h2>Reminders</h2>${list.length?list.map(r=>`<div class="co-row"><div><strong>${esc(r.text)}</strong><span>To ${esc(r.toName)} · ${esc(remKindName(r.kind))} · ${prettyTime(r.at)}</span></div>${badge('In-app')}</div>`).join(''):'<p class="fine">No reminders yet.</p>'}</section>`;
}

/* ---------- the clock: warnings, auto-close and due reminders ---------- */
function autoCloseJob(id){
 const back=S.jobId;if(id!==back&&!switchJob(id))return false;
 const title=S.jobTitle,date=S.closesOn;
 closeCurrentJob('other');
 jobLog(S.jobId,`Closed automatically on its Closes on date (${fmtDay(date)})`,'Published','Closed',{by:'Truthboard',auto:true});
 if(id!==back)switchJob(back);
 return title;
}
function enhTick(){
 if(!S.company||!Array.isArray(S.activity))return;enh();
 for(const j of allJobs())if(j.pub&&!j.closed&&validDay(j.closesOn)&&daysUntil(j.closesOn)<0)autoCloseJob(j.id);
 const owner=jobOwner();
 for(const j of allJobs()){
  if(!j.pub||j.closed||!validDay(j.closesOn))continue;const d=daysUntil(j.closesOn);
  if(d<=remLead('closing'))remind({kind:'closing',key:`closing:${j.id}:${j.closesOn}`,to:(typeof jobOwnerOf==='function'&&jobOwnerOf(j))||owner,jobId:j.id,text:`“${j.jobTitle}” closes ${fmtDay(j.closesOn)}${d===0?' (today)':` (in ${plural(d,'day')})`}. Extend the date to keep it open.`});
 }
 for(const r of (S.requisitions||[]).filter(r=>r.status==='submitted')){
  const since=rqOpenSince(r),days=daysAgo(since);
  if(days>=remLead('request')){const to=(typeof namedApprover==='function'&&namedApprover())||(S.team||[]).find(m=>m.role==='Admin'&&m.status==='active');remind({kind:'request',key:`rq:${r.id}:${since}`,to,text:`“${r.title}” has waited ${plural(days,'day')} for approval.`});}
 }
 for(const j of allJobs()){
  for(const [cid,d] of Object.entries(j.decisions||{})){
   if(!['contact','hold'].includes(d.choice)||d.followUpDone||!validDay(d.dueAt))continue;
   if(daysUntil(d.dueAt)<=remLead('followup'))remind({kind:'followup',key:`fu:${j.id}:${cid}:${d.dueAt}`,to:(typeof fuAssignee==='function'&&fuAssignee(j.id,cid,d))||(typeof jobOwnerOf==='function'&&jobOwnerOf(j))||owner,jobId:j.id,cid,text:`Follow-up for Candidate #${cid} on “${j.jobTitle}” is due ${fmtDay(d.dueAt)}.`});
  }
  if(!j.pub||j.closed)continue;
  for(const cid of Object.keys(j.revealed||{}))for(const x of fbStatus(cid,j.id).filter(x=>!x.given)){
   const d=daysUntil(x.due),over=d<0;if(!over&&d>remLead('feedback'))continue;
   remind({kind:'feedback',key:`fb:${j.id}:${cid}:${x.rd.id}:${x.m.id}:${x.due}:${over?'over':'soon'}`,to:x.m,jobId:j.id,cid,text:fbText(cid,x)});
  }
 }
 for(const r of (typeof altReqs==='function'?altReqs():[]).filter(r=>r.status!=='completed'&&altVisible(r))){
  const due=altDueOf(r),d=daysUntil(due);if(d>ALT_REMIND_DAYS)continue;
  remind({kind:'alt',key:`alt:${r.id}:${due}:${d<0?'over':'soon'}`,to:altAssignee(r)||jobOwner(),jobId:r.jobId,cid:r.cid,text:`Candidate #${r.cid} asked to be considered without AI ratings for “${r.job}”. ${d<0?`It was due ${fmtDay(due)}.`:`Due ${fmtDay(due)}.`}`});
 }
}

/* ---------- jobs list ---------- */
const jobsF=()=>S.jobsF??={status:'all',loc:'all',ai:'all',q:''};
const JOB_STATUS_TABS=[['all','All'],['Published','Published'],['Draft','Draft'],['Closed','Closed']];
// Filters on job fields only: status, location, whether AI ratings are on there, and the title.
function jobsFiltered(jobs){
 const f=jobsF(),q=String(f.q||'').trim().toLowerCase();
 return jobs.filter(j=>(f.status==='all'||jobStatus(j)===f.status)&&(f.loc==='all'||j.loc===f.loc)&&(f.ai==='all'||(f.ai==='on')===ratingsOn(j.loc))&&(!q||String(j.jobTitle||'').toLowerCase().includes(q)));
}
function jobsToolbar(){
 const f=jobsF(),jobs=allJobs(),locs=[...new Set(jobs.map(j=>j.loc))].filter(l=>LOCS[l]).sort((a,b)=>locationOptionLabel(a,LOCS[a]).localeCompare(locationOptionLabel(b,LOCS[b])));
 const n=s=>s==='all'?jobs.length:jobs.filter(j=>jobStatus(j)===s).length;
 return `<div class="filters enh-toolbar"><div class="tabs" role="group" aria-label="Job status">${JOB_STATUS_TABS.map(([id,l])=>`<button class="${f.status===id?'active':''}" data-act="jobs-status" data-id="${id}" aria-pressed="${f.status===id}">${l}<i>${n(id)}</i></button>`).join('')}</div><label class="enh-select"><span class="sr">Location</span><select id="jobs-loc"><option value="all">All locations</option>${locs.map(l=>`<option value="${l}" ${f.loc===l?'selected':''}>${esc(locationOptionLabel(l,LOCS[l]))}</option>`).join('')}</select></label><label class="enh-select"><span class="sr">AI ratings</span><select id="jobs-ai">${[['all','AI ratings: any'],['on','AI ratings on'],['off','AI ratings off']].map(([v,l])=>`<option value="${v}" ${f.ai===v?'selected':''}>${l}</option>`).join('')}</select></label><label class="search enh-search" role="search">${icon('search')}<input id="jobs-search" aria-label="Search job titles" placeholder="Search titles" value="${esc(f.q)}"></label></div>`;
}
TB.actions['jobs-status']=(b,id)=>{jobsF().status=JOB_STATUS_TABS.some(t=>t[0]===id)?id:'all';render();};
function closesLine(j){
 if(j.closed||!validDay(j.closesOn))return '';const d=daysUntil(j.closesOn);
 return ` · Closes ${esc(fmtDay(j.closesOn))}${j.pub&&d>=0&&d<=remLead('closing')?` ${badge(d===0?'Closes today':`Closes in ${plural(d,'day')}`,'warn','clock')}`:''}`;
}

/* ---------- job editor: Closes on and pay on the invite page ---------- */
const payTransparent=loc=>PAY_TRANSPARENCY.includes(loc);
// Unset means the location's default: on in a pay-transparency state, off elsewhere.
const showPayOf=j=>!!j&&(j.showPay??payTransparent(j.loc));
const payKnown=j=>Number(j?.payMin)>0&&Number(j?.payMax)>=Number(j?.payMin);
const payText=j=>`$${Number(j.payMin).toLocaleString('en-US')} to $${Number(j.payMax).toLocaleString('en-US')} ${j.payPeriod==='hour'?'an hour':'a year'} (USD)`;
function enhFindings(){
 const out=[];
 if(payTransparent(S.loc)&&!showPayOf(S))out.push({id:'pay-show',required:true,title:'Show the pay range on the invite page',text:`${esc(LOCS[S.loc]?.state||'This state')} expects pay in job postings. Turn on Show pay range on the invite page.`});
 if(!S.closed&&validDay(S.closesOn)&&daysUntil(S.closesOn)<0)out.push({id:'closes-past',required:true,title:'Choose a later Closes on date',text:'The Closes on date has passed. Pick a later date or clear it.'});
 return out;
}
function postingFields(ro){
 const d=validDay(S.closesOn)?daysUntil(S.closesOn):null,warn=S.pub&&!S.closed&&d!==null&&d>=0&&d<=remLead('closing');
 const req=payTransparent(S.loc);
 return `<label class="field"><span>Closes on <em>(optional)</em></span><input class="input" id="job-closes" type="date" min="${isoDay()}" value="${esc(S.closesOn||'')}" ${ro}><small>${remOn('closing')?`You get a reminder ${plural(remLead('closing'),'day')} before. Then it closes and candidates are told.`:'It closes on this date and candidates are told.'}</small></label>
 <div class="field enh-pay-toggle"><span>Invite page</span><label class="check-option"><input type="checkbox" id="job-show-pay" ${showPayOf(S)?'checked':''} ${ro}> Show pay range on the invite page</label>${req?`<small>${esc(LOCS[S.loc]?.state||'')} requires it.</small>`:''}</div>
 ${warn?`<div class="field enh-closing"><p class="callout warn">${icon('clock')}<span>Closes ${d===0?'today':`in ${plural(d,'day')}`}.</span>${btn('Extend 7 days','closes-extend',{id:S.jobId,class:'small'})}</p></div>`:''}`;
}
// Clearing, setting or extending the date applies straight away (it isn't part of the posting) and is in the history.
function setClosesOn(iso,jobId=S.jobId){
 const j=jobRef(jobId);if(!j)return 'Job not found.';if(j.closed)return 'Reopen the job first.';
 const v=String(iso||'');if(v&&!validDay(v))return 'Choose a date.';
 if(v&&daysUntil(v)<0)return 'Choose today or a later date.';
 const was=j.closesOn||'';if(was===v)return '';
 j.closesOn=v;
 jobLog(jobId,!v?'Removed the Closes on date':!was?'Set a Closes on date':daysUntil(v)>daysUntil(was)?'Extended the Closes on date':'Moved the Closes on date earlier',fmtDay(was)||'None',fmtDay(v)||'None');
 return '';
}
function extendClosesOn(jobId=S.jobId,days=7){const j=jobRef(jobId);if(!j)return 'Job not found.';const base=validDay(j.closesOn)&&daysUntil(j.closesOn)>=0?j.closesOn:isoDay();return setClosesOn(addDays(base,days),jobId);}
function setShowPay(on,jobId=S.jobId){
 const j=jobRef(jobId);if(!j)return 'Job not found.';on=!!on;
 if(showPayOf(j)===on&&j.showPay!==null&&j.showPay!==undefined)return '';
 const was=showPayOf(j);j.showPay=on;
 if(was!==on)jobLog(jobId,on?'Showed the pay range on the invite page':'Hid the pay range on the invite page',was?'Shown':'Hidden',on?'Shown':'Hidden');
 return '';
}
TB.actions['closes-extend']=(b,id)=>{const err=extendClosesOn(id||S.jobId);render();paintJob();toast(err||`Extended. It now closes ${fmtDay(jobRef(id||S.jobId)?.closesOn)}.`);};
function invitePayLine(j){return showPayOf(j)&&payKnown(j)?`<p class="invite-pay"><strong>Pay range</strong> ${esc(payText(j))}</p>`:'';}

/* ---------- job editor: changes since publishing, and the job's history ---------- */
function jobLog(jobId,text,from='',to='',extra={}){
 const j=jobRef(jobId);
 activity('job-change',text,{jobId,jobTitle:j?.jobTitle||'',by:extra.by||meName(),from:String(from??''),to:String(to??''),area:'Jobs',...extra});
}
const jobHistory=jobId=>S.activity.filter(a=>a.type==='job-change'&&a.jobId===jobId);
const shorten=(s,n=140)=>{s=String(s||'').replace(/\s+/g,' ').trim();return s.length>n?s.slice(0,n-1)+'…':s;};
// What differs between the live posting and the draft: title, description, location, samples, and each requirement's
// name, description and emphasis (added, removed or changed).
function jobDiff(a,b){
 if(!a||!b)return [];const out=[],add=(label,from,to,kind='')=>out.push({label,from,to,kind});
 if(a.jobTitle!==b.jobTitle)add('Title',a.jobTitle,b.jobTitle);
 if(String(a.desc||'').trim()!==String(b.desc||'').trim())add('Description',a.desc,b.desc,'long');
 if(a.loc!==b.loc||(a.city||'')!==(b.city||''))add('Location',locationLabel(a.loc,a.city),locationLabel(b.loc,b.city));
 if(Number(a.min)!==Number(b.min))add('Samples for enough evidence',String(a.min),String(b.min));
 const ra=reqsOf(a),rb=reqsOf(b),wa=weightsOf(a),wb=weightsOf(b);
 rb.forEach((r,i)=>{const j=ra.findIndex(x=>x.id===r.id);
  if(j<0)return add(`Requirement added: ${r.n||'Unnamed'}`,'',`${r.n} · ${wb[i]??0}%`);
  const o=ra[j];
  if(o.n!==r.n)add('Requirement name',o.n,r.n);
  if(String(o.desc||'')!==String(r.desc||''))add(`What shows ${r.n}`,o.desc,r.desc);
  if(Number(wa[j])!==Number(wb[i]))add(`Emphasis: ${r.n}`,`${wa[j]}%`,`${wb[i]}%`,'emphasis');
 });
 ra.forEach((o,j)=>{if(!rb.some(r=>r.id===o.id))add(`Requirement removed: ${o.n}`,`${o.n} · ${wa[j]??0}%`,'');});
 return out;
}
const currentJobConfig=()=>({jobTitle:S.jobTitle,desc:S.desc,reqs:reqsOf(S),w:S.w,min:S.min,loc:S.loc,city:S.city});
const diffItem=x=>`<li class="enh-diff-row"><strong>${esc(x.label)}</strong>${x.kind==='long'?`<details><summary>Show both versions</summary><p class="enh-from"><span class="sr">Published: </span>${esc(x.from)}</p><p class="enh-to"><span class="sr">Draft: </span>${esc(x.to)}</p></details>`:`<span class="enh-ft"><span class="enh-from">${esc(x.from||'None')}</span><span aria-hidden="true"> → </span><span class="sr"> changes to </span><span class="enh-to">${esc(x.to||'None')}</span></span>`}</li>`;
function jobChangesInner(){
 if(!(S.pub&&S.dirty&&S.publishedSnapshot)||S.closed)return '';
 const rows=jobDiff(S.publishedSnapshot,currentJobConfig());
 return `<div class="sheet enh-changes"><div class="row between"><h2>Changes since publishing</h2><span class="fine">${rows.length?plural(rows.length,'change'):'No changes'}</span></div>${rows.length?`<ul class="enh-diff">${rows.map(diffItem).join('')}</ul><p class="fine">Candidates see the published version until you update the posting.</p>`:'<p class="fine">The draft matches what’s published.</p>'}</div>`;
}
const jobChangesSheet=()=>`<div id="job-changes">${jobChangesInner()}</div>`;
function paintJobChanges(){const el=$('#job-changes');if(el)el.innerHTML=jobChangesInner();}
// Called on Publish. A first publish is one entry; an update records each change with its old and new value.
function logPublishChanges(prev){
 if(!prev){jobLog(S.jobId,'Published the job','Draft','Published');return;}
 const rows=jobDiff(prev,S.publishedSnapshot);
 rows.forEach(x=>jobLog(S.jobId,`Changed ${x.label.charAt(0).toLowerCase()+x.label.slice(1)}`,x.kind==='long'?shorten(x.from):x.from,x.kind==='long'?shorten(x.to):x.to));
 jobLog(S.jobId,rows.length?`Published an update (${plural(rows.length,'change')})`:'Published an update');
}
function jobHistorySheet(jobId){
 const list=jobHistory(jobId);
 return `<div class="sheet enh-history"><div class="row between"><h2>Change history</h2><span class="fine">Only your team sees this</span></div>${list.length?`<ol class="enh-hist">${list.map(a=>`<li><div><strong>${esc(a.text)}</strong>${a.from||a.to?`<span class="enh-ft"><span class="enh-from">${esc(a.from||'None')}</span><span aria-hidden="true"> → </span><span class="sr"> changed to </span><span class="enh-to">${esc(a.to||'None')}</span></span>`:''}<span class="fine">${esc(a.by||'Sam Rivera')}</span></div><time datetime="${esc(a.at)}">${prettyTime(a.at)}</time></li>`).join('')}</ol>`:'<p class="fine">No changes yet.</p>'}</div>`;
}

/* ---------- job requests ---------- */
const RQ_TABS=[['open','Waiting','submitted'],['changes','Changes requested','changes'],['approved','Approved','approved'],['all','All','']];
const rqFilterId=()=>RQ_TABS.some(t=>t[0]===S.rqFilter)?S.rqFilter:'open';
const rqFilterItems=(sent,f)=>{const t=RQ_TABS.find(x=>x[0]===f);return !t||!t[2]?sent:sent.filter(r=>r.status===t[2]);};
const rqFilterTabs=sent=>RQ_TABS.map(([id,l])=>[id,l,rqFilterItems(sent,id).length]);
// How long an open request has been where it is: waiting since it was (re)submitted, or with the manager since
// changes were asked for.
function rqOpenSince(r){
 const acts=r.status==='changes'?['Asked for changes']:['Submitted for approval','Resubmitted with changes'];
 return (r.history||[]).slice().reverse().find(h=>acts.includes(h.action))?.at||r.history?.at(-1)?.at||new Date().toISOString();
}
const rqAgeDays=r=>daysAgo(rqOpenSince(r));
function rqAgeTag(r){
 if(!['submitted','changes'].includes(r.status))return '';const n=rqAgeDays(r);
 return `<span class="enh-age ${r.status==='submitted'&&n>=remLead('request')?'is-late':''}">${r.status==='submitted'?'Waiting':'With the manager'} ${ageText(n)}</span>`;
}

/* ---------- interview feedback status ---------- */
const FB_DUE_DAYS=5;
const fbKey=(cid,jobId)=>`${jobId}:${cid}:${revealedFor(cid,jobId)?.at||''}`;
const fbDueOf=(cid,jobId)=>{const r=revealedFor(cid,jobId);if(!r)return '';return enh().fbDue[fbKey(cid,jobId)]||addDays(isoDay(new Date(r.at)),FB_DUE_DAYS);};
// Who still owes feedback, per round. Status only: never anyone's notes or statuses.
function fbStatus(cid,jobId){
 const due=fbDueOf(cid,jobId);if(!due)return [];
 const fb=feedbackFor(cid,jobId);
 return kitFor(jobId).flatMap(rd=>roundPeople(rd,jobId).map(m=>{const f=fb.find(x=>x.roundId===rd.id&&x.by===m.id);return {m,rd,given:f?f.at:'',due,overdue:!f&&daysUntil(due)<0};}));
}
const fbText=(cid,x)=>`Interview feedback for Candidate #${cid} (${x.rd.name}) ${x.overdue?'was':'is'} due ${fmtDay(x.due)}.`;
function setFbDue(cid,jobId,iso){
 if(S.role==='manager'||!viewerMayReveal())return 'Only the recruiter on this job can set the due date.';
 if(!revealedFor(cid,jobId))return 'Feedback opens after a reveal.';
 if(!validDay(iso))return 'Choose a date.';
 const was=fbDueOf(cid,jobId);if(was===iso)return '';
 enh().fbDue[fbKey(cid,jobId)]=iso;
 activity('feedback',`Set the feedback due date for Candidate #${cid} to ${fmtDay(iso)}`,{cid,jobId,note:`Was ${fmtDay(was)} · internal to your team`});
 return '';
}
function remindOverdue(cid,jobId){
 if(S.role==='manager'||!viewerMayReveal())return 0;
 return fbStatus(cid,jobId).filter(x=>x.overdue).map(x=>remind({kind:'feedback',force:true,to:x.m,jobId,cid,text:fbText(cid,x)})).filter(Boolean).length;
}
function fbStatusPanel(c,jobId){
 const rows=fbStatus(c.id,jobId);if(!rows.length)return '';
 const due=rows[0].due,over=rows.filter(x=>x.overdue),edit=S.role!=='manager'&&viewerMayReveal();
 const st=x=>x.given?badge('Given','ok','check'):x.overdue?badge('Overdue','warn','clock'):badge('Waiting');
 return `<section class="enh-fb" aria-label="Feedback status"><div class="row between"><h3 class="sec">Feedback status</h3>${edit?`<label class="enh-inline"><span>Due</span><input class="input" type="date" data-enh="fb-due" data-id="${esc(c.id)}|${esc(jobId)}" value="${esc(due)}"></label>`:`<span class="fine">Due ${esc(fmtDay(due))}</span>`}</div><ul class="enh-fb-list">${rows.map(x=>`<li><span><strong>${esc(x.m.name)}</strong> <small>${esc(x.m.role)} · ${esc(x.rd.name)}</small></span>${st(x)}</li>`).join('')}</ul>${over.length&&edit?`<div class="row">${btn(`Remind ${over.length===1?esc(firstName(over[0].m.name)):`${over.length} people`}`,'fb-remind',{id:`${c.id}|${jobId}`,class:'small',icon:'clock'})}</div>`:''}</section>`;
}
TB.actions['fb-remind']=(b,id)=>{const [cid,jobId]=String(id).split('|');const n=remindOverdue(cid,jobId);render();toast(n?`${plural(n,'reminder')} added in Truthboard. Nothing was emailed.`:'No one is overdue.');};

/* ---------- review: neutral filters ---------- */
// What a teammate has done with a candidate, never what the evidence scored. Never by rating, confidence, source or
// referrer. The list keeps its neutral order; a filter only leaves people out.
const WORK_FILTERS=[['all','All'],['unread','Not yet read by me'],['saved','Saved'],['shared','Shared with a hiring manager'],['decided','Has a decision'],['noai','Asked to be considered without AI']];
const readKey=(jobId=S.jobId)=>`${viewerMember()?.id||'you'}:${jobId}`;
const readByMe=(cid,jobId=S.jobId)=>!!enh().reads[readKey(jobId)]?.[cid];
function enhNoteRead(cid){
 if(S.role==='manager'||!cid)return;const e=enh(),k=readKey(),m=viewerMember();
 e.reads[k]??={};if(e.reads[k][cid])return;
 const at=new Date().toISOString();e.reads[k][cid]=at;
 e.events.push({kind:'viewed',cid,jobId:S.jobId,by:m?.id||'',byName:m?.name||'',at});
}
function enhEvent(kind,cid){const m=viewerMember();enh().events.push({kind,cid,jobId:S.jobId,by:m?.id||'',byName:m?.name||'',at:new Date().toISOString()});}
const workFilter=()=>WORK_FILTERS.some(f=>f[0]===S.reviewWork)?S.reviewWork:'all';
const workFilterActive=()=>workFilter()!=='all';
function workMatch(c,f){
 if(f==='unread')return !readByMe(c.id);
 if(f==='saved')return S.saved.includes(c.id);
 if(f==='shared')return (S.shares||[]).some(s=>s.cid===c.id&&s.jobId===S.jobId);
 if(f==='decided')return !!S.decisions[c.id];
 if(f==='noai')return typeof altFor==='function'&&altVisible(altFor(c.id,S.jobId));
 return true;
}
const workFilterOk=c=>workMatch(c,workFilter());
function workFilterBlock(){
 const all=allCandidates(),f=workFilter();
 return `<strong>Show</strong><div class="tabs" role="group" aria-label="Show">${WORK_FILTERS.map(([id,l])=>`<button class="${f===id?'active':''}" data-act="work-filter" data-id="${id}" aria-pressed="${f===id}">${l}<i>${all.filter(c=>workMatch(c,id)).length}</i></button>`).join('')}</div>`;
}
TB.actions['work-filter']=(b,id)=>{S.reviewWork=WORK_FILTERS.some(f=>f[0]===id)?id:'all';S.sel=null;render();};

/* ---------- review: a history for this candidate on this job ---------- */
// Everything the team did with this candidate for this job, in one place. Masked the same way as the viewer's view:
// a hiring manager never sees reveal, contact, decision or update entries. Never anything from the candidate's side.
const HIST_RECRUITER_ONLY=['reveal','reveal-ok','decision','ats','status-update','follow-up'];
const HIST_TYPES=['share','comment','human-rating','feedback','ai-alt-emp','reminder',...HIST_RECRUITER_ONLY];
function histLabel(a){
 if(a.type==='reveal')return 'Revealed: chose Interested';
 if(a.type==='decision')return `Recorded a decision${a.choice&&typeof DECISION_LABEL!=='undefined'?`: ${DECISION_LABEL[a.choice]}`:''}`;
 if(a.type==='ats')return 'Sent to your ATS';
 if(a.type==='status-update'){const u=typeof roleNotice==='function'?roleNotice(a.code):null;return `${a.auto?'Sent the job-closed notice':'Sent an update'}${u?`: “${u[0]}”`:''}`;}
 return a.text;
}
function candidateHistory(cid,jobId=S.jobId,{manager=S.role==='manager'}={}){
 const e=enh(),out=[];
 e.events.filter(x=>x.cid===cid&&x.jobId===jobId).forEach(x=>out.push({at:x.at,kind:x.kind,text:x.kind==='viewed'?`Read by ${x.byName||'a teammate'}`:x.kind==='saved'?`Saved by ${x.byName||'a teammate'}`:`Removed from saved by ${x.byName||'a teammate'}`}));
 S.activity.filter(a=>a.cid===cid&&a.jobId===jobId&&HIST_TYPES.includes(a.type)&&!(manager&&HIST_RECRUITER_ONLY.includes(a.type))).forEach(a=>out.push({at:a.at,kind:a.type,text:histLabel(a)}));
 return out.sort((a,b)=>new Date(b.at)-new Date(a.at));
}
const historyTabs=c=>S.role==='manager'?[]:[['history','History']];
const HIST_ICON={viewed:'search',saved:'bookmark',unsaved:'bookmark',share:'user',comment:'edit',reveal:'eye',decision:'check',ats:'arrow','status-update':'info',feedback:'list',reminder:'clock','ai-alt-emp':'info','human-rating':'check'};
function historyTab(c){
 const list=candidateHistory(c.id,S.jobId);
 return list.length?`<p class="fine">Everything your team did with Candidate #${esc(c.id)} for this job. Internal to your team.</p><div class="timeline enh-cand-hist">${list.map(x=>`<article class="tl"><span class="tl-ico">${icon(HIST_ICON[x.kind]||'file')}</span><div><h3>${esc(x.text)}</h3></div><time datetime="${esc(x.at)}">${prettyTime(x.at)}</time></article>`).join('')}</div>`:empty('Nothing yet.','Reads, saves, shares, comments and decisions on this candidate appear here.');
}

/* ---------- hiring manager inbox ---------- */
const INBOX_FILTERS=[['all','All'],['new','New'],['owed','Feedback owed'],['commented','Commented']];
function inboxMatch(sh,f,me=managerMember()){
 if(f==='new')return !enh().mSeen[sh.id];
 if(f==='owed')return !!me&&!shareLive(sh)&&feedbackOpen(sh.cid,sh.jobId)&&myRounds(me,sh.jobId).some(rd=>!feedbackFor(sh.cid,sh.jobId).some(fb=>fb.roundId===rd.id&&fb.by===me.id));
 if(f==='commented')return commentsFor(sh.cid,sh.jobId).length>0;
 return true;
}
function inboxList(items,row){
 const me=managerMember(),f=INBOX_FILTERS.some(x=>x[0]===S.mFilter)?S.mFilter:'all',shown=items.filter(s=>inboxMatch(s,f,me));
 const tabs=`<div class="tabs enh-inbox-tabs" role="group" aria-label="Show">${INBOX_FILTERS.map(([id,l])=>`<button class="${f===id?'active':''}" data-act="m-filter" data-id="${id}" aria-pressed="${f===id}">${l}<i>${items.filter(s=>inboxMatch(s,id,me)).length}</i></button>`).join('')}</div>`;
 const jobs=[...new Set(shown.map(s=>s.jobId))];
 const groups=jobs.map(id=>{const list=shown.filter(s=>s.jobId===id);return `<section class="enh-group" aria-label="${esc(list[0].jobTitle)}"><h3 class="enh-group-h">${esc(jobOf(id)?.jobTitle||list[0].jobTitle)}<i>${list.length}</i></h3><ul class="cand-list">${list.map(row).join('')}</ul></section>`;}).join('');
 const rem=me?remindersFor(me.id).slice(0,3):[];
 return `${rem.length?`<div class="enh-mrem"><strong>Reminders for you</strong>${rem.map(r=>`<p>${icon('clock')}<span>${esc(r.text)}</span></p>`).join('')}</div>`:''}${tabs}${groups||`<p class="fine enh-none">Nothing here.</p>`}`;
}
TB.actions['m-filter']=(b,id)=>{S.mFilter=INBOX_FILTERS.some(x=>x[0]===id)?id:'all';S.mSel=null;render();};
{const open=TB.actions['m-open'];if(open)TB.actions['m-open']=(b,id)=>{enh().mSeen[id]??=new Date().toISOString();open(b,id);};}

/* ---------- considered without AI ratings: assignee, age, due date ---------- */
// Due in 10 days from the request by default; counsel to confirm the right period for each state.
const ALT_DUE_DAYS=10,ALT_REMIND_DAYS=2;
const altDueOf=r=>validDay(r.due)?r.due:addDays(isoDay(new Date(r.at)),ALT_DUE_DAYS);
const altAssignees=()=>(S.team||[]).filter(m=>['Admin','Recruiter'].includes(m.role)&&m.status==='active'&&!m.pending);
const altAssignee=r=>altAssignees().find(m=>m.id===r.assignee)||null;
function setAltAssignee(id,mid){
 const r=(S.altReqs||[]).find(x=>x.id===id);if(!r||!altVisible(r))return 'That request wasn’t found.';
 if(S.role==='manager'||!viewerMayReveal())return 'Only an Admin or Recruiter can assign it.';
 const m=mid?altAssignees().find(x=>x.id===mid):null;if(mid&&!m)return 'Choose an active Admin or Recruiter.';
 if((r.assignee||'')===(mid||''))return '';
 const was=altAssignee(r)?.name||'Unassigned';r.assignee=m?.id||'';
 activity('ai-alt-emp',`Assigned Candidate #${r.cid}’s request to be considered without AI ratings to ${m?.name||'no one'}`,{cid:r.cid,jobId:r.jobId,job:r.job,note:`${was} → ${m?.name||'Unassigned'}`});
 return '';
}
function setAltDue(id,iso){
 const r=(S.altReqs||[]).find(x=>x.id===id);if(!r||!altVisible(r))return 'That request wasn’t found.';
 if(S.role==='manager'||!viewerMayReveal())return 'Only an Admin or Recruiter can change it.';
 if(!validDay(iso))return 'Choose a date.';
 const was=altDueOf(r);if(was===iso)return '';r.due=iso;
 activity('ai-alt-emp',`Set the due date for Candidate #${r.cid}’s request to be considered without AI ratings`,{cid:r.cid,jobId:r.jobId,job:r.job,note:`${fmtDay(was)} → ${fmtDay(iso)}`});
 return '';
}
function altMeta(r){
 const due=altDueOf(r),d=daysUntil(due),done=r.status==='completed';
 const flag=done?'':d<0?badge('Overdue','warn','clock'):d<=ALT_REMIND_DAYS?badge('Due soon','warn','clock'):'';
 return `<span class="enh-alt-meta">Open ${ageText(daysAgo(r.at))} · Due ${esc(fmtDay(due))} ${flag}</span><span class="enh-alt-edit"><label><span>Assignee</span><select data-enh="alt-assign" data-id="${esc(r.id)}"><option value="">Unassigned</option>${altAssignees().map(m=>`<option value="${esc(m.id)}" ${r.assignee===m.id?'selected':''}>${esc(m.name)}</option>`).join('')}</select></label><label><span>Due</span><input class="input" type="date" data-enh="alt-due" data-id="${esc(r.id)}" value="${esc(due)}"></label></span>`;
}

/* ---------- settings: reminders ---------- */
const REM_SUBJECT_MAX=120,REM_INTRO_MAX=400;
const remTplOf=k=>{const d=REM_KINDS[k],saved=remSettings().remTemplates[k]||{};return {subject:saved.subject||d.subject,intro:saved.intro||d.intro,locked:REM_LOCKED};};
function remCompose(k,ctx,draft){
 const t={...remTplOf(k),...(draft||{})},user=s=>fill(s,ctx,['job','company']);
 return {subject:user(t.subject),intro:user(t.intro),locked:REM_LOCKED.map(p=>fill(p,ctx,['what']))};
}
function remTemplateError(subject,intro){
 if(!subject)return 'Add a subject.';if(!intro)return 'Add an intro.';
 if(subject.length>REM_SUBJECT_MAX)return `Keep the subject to ${REM_SUBJECT_MAX} characters.`;
 if(intro.length>REM_INTRO_MAX)return `Keep the intro to ${REM_INTRO_MAX} characters.`;
 if(/https?:\/\/|www\./i.test(subject+intro))return 'Leave out links. Truthboard adds the link to the page.';
 const left=(subject+intro).match(/\{(?!job\}|company\})[^}]*\}/);if(left)return `${left[0]} isn’t available here. Use {job} or {company}.`;
 return '';
}
const remState=k=>{const r=remSettings().reminders[k];return r.on?`On · ${remLeadText(k,r.lead)}`:'Off';};
function saveReminders(input={}){
 const g=settingsGuard();if(g)return g;const s=remSettings(),changes=[],next={};
 for(const [k,d] of Object.entries(REM_KINDS)){
  const x=input[k]||{},lead=Number(x.lead??s.reminders[k].lead);
  if(!d.leads.includes(lead))return `Choose a lead time for the ${d.name.toLowerCase()}.`;
  next[k]={on:!!x.on,lead};
 }
 for(const k of Object.keys(REM_KINDS)){const was=remState(k),cur=s.reminders[k];if(cur.on===next[k].on&&cur.lead===next[k].lead)continue;s.reminders[k]=next[k];changes.push({field:REM_KINDS[k].name,from:was,to:remState(k)});}
 if(!changes.length)return '';
 audit(`Changed reminders: ${changes.map(c=>c.field.toLowerCase()).join(', ')}`,{area:'Reminders',changes});return '';
}
function saveRemTemplate(k,{subject,intro}={}){
 const g=settingsGuard();if(g)return g;if(!REM_KINDS[k])return 'Choose a reminder.';
 subject=String(subject||'').trim();intro=String(intro||'').replace(/\r/g,'').trim();
 const err=remTemplateError(subject,intro);if(err)return err;
 const cur=remTplOf(k),changes=[subject!==cur.subject&&{field:'Subject',from:cur.subject,to:subject},intro!==cur.intro&&{field:'Intro',from:cur.intro,to:intro}].filter(Boolean);
 if(!changes.length)return '';
 remSettings().remTemplates[k]={subject,intro};
 audit(`Edited the ${REM_KINDS[k].name.toLowerCase()} template`,{area:'Reminders',changes});return '';
}
function resetRemTemplate(k){
 const g=settingsGuard();if(g)return g;const s=remSettings();if(!REM_KINDS[k])return 'Choose a reminder.';
 const was=s.remTemplates[k];if(!was)return '';delete s.remTemplates[k];
 audit(`Restored the default ${REM_KINDS[k].name.toLowerCase()} template`,{area:'Reminders',changes:[{field:'Subject',from:was.subject,to:REM_KINDS[k].subject}]});return '';
}
const remKind=()=>REM_KINDS[S.remKind]?S.remKind:'feedback';
const remCtx=k=>({job:S.jobTitle||'Your job',company:S.company.name||'Your company',what:REM_KINDS[k].sample});
function remPreviewHtml(k,draft){
 const m=remCompose(k,remCtx(k),draft);
 return `<p class="set-pv-subject"><span>Subject</span>${esc(m.subject)}</p><div class="set-pv-body">${paras(m.intro)}${m.locked.map(p=>`<div class="set-pv-locked">${icon('lock')}<div>${paras(p)}</div></div>`).join('')}</div>`;
}
function remindersTab(){
 const s=remSettings(),k=remKind(),t=remTplOf(k);
 const row=([id,d])=>{const r=s.reminders[id];return `<div class="enh-rem-row"><label class="check-option"><input type="checkbox" name="on-${id}" value="on" ${r.on?'checked':''}> <strong>${esc(d.name)}</strong></label><label class="enh-rem-lead"><span class="sr">When to send the ${esc(d.name.toLowerCase())}</span><select name="lead-${id}">${d.leads.map(n=>`<option value="${n}" ${n===r.lead?'selected':''}>${remLeadText(id,n)}</option>`).join('')}</select></label><small class="fine">${esc(d.help)}</small></div>`;};
 return `<form id="set-rem-form" class="sheet"><h2>Reminders</h2><p class="fine">Reminders go to your team in Truthboard. Candidates never get them.</p><div class="enh-rem-list">${Object.entries(REM_KINDS).map(row).join('')}</div><div id="set-rem-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Save reminders</button></div></form>
 <div class="filters"><div class="tabs" role="group" aria-label="Reminder template">${Object.entries(REM_KINDS).map(([id,d])=>`<button class="${id===k?'active':''}" data-act="set-rem-tpl" data-id="${id}" aria-pressed="${id===k}">${esc(d.name)}</button>`).join('')}</div></div>
 <form id="set-rem-tpl-form" class="sheet"><input type="hidden" name="kind" value="${k}"><h2>${esc(REM_KINDS[k].name)} template</h2><label class="field"><span>Subject</span><input class="input" name="subject" maxlength="${REM_SUBJECT_MAX}" value="${esc(t.subject)}" required></label><label class="field"><span>Intro</span><textarea class="input" name="intro" rows="3" maxlength="${REM_INTRO_MAX}" required>${esc(t.intro)}</textarea><small>Use {job} and {company} to fill in the job and your company.</small></label><div class="field"><span>Required lines</span><ul class="set-locked">${REM_LOCKED.map(p=>`<li>${icon('lock')}<span>${esc(p==='{what}'?'The reminder, in its fixed wording':p)}</span></li>`).join('')}</ul></div><div id="set-rem-tpl-error" class="error" role="alert"></div><div class="row end">${s.remTemplates[k]?btn('Restore default','set-rem-tpl-reset',{id:k,class:'secondary'}):''}<button class="btn primary" type="submit">Save template</button></div></form>
 <div class="sheet"><h2>Preview</h2><div id="set-rem-preview" class="set-pv">${remPreviewHtml(k)}</div></div>`;
}
TB.forms['set-rem-form']=(f,fd)=>{
 const input=Object.fromEntries(Object.keys(REM_KINDS).map(k=>[k,{on:fd.get('on-'+k)==='on',lead:fd.get('lead-'+k)}]));
 const err=saveReminders(input);if(err){const e=$('#set-rem-error');if(e)e.textContent=err;return;}
 render();toast('Reminders saved.');
};
TB.actions['set-rem-tpl']=(b,id)=>{S.remKind=REM_KINDS[id]?id:'feedback';render();};
TB.actions['set-rem-tpl-reset']=(b,id)=>{const err=resetRemTemplate(id);render();toast(err||'Default restored.');};
TB.forms['set-rem-tpl-form']=(f,fd)=>{
 const err=saveRemTemplate(String(fd.get('kind')),{subject:fd.get('subject'),intro:fd.get('intro')});
 if(err){const e=$('#set-rem-tpl-error');if(e)e.textContent=err;return;}
 render();toast('Template saved.');
};

/* ---------- settings: audit log ---------- */
const AUDIT_TYPES=()=>[...SETTINGS_AUDIT,'job-change'];
const AUDIT_AREAS=['Approvals','Templates','Defaults','Reminders','Reveals','Team','Company','Jobs','Settings'];
function auditArea(a){
 if(a.area)return a.area;
 if(a.type==='reveal-ok')return 'Reveals';if(a.type==='team')return 'Team';if(a.type==='company')return 'Company';if(a.type==='job-change')return 'Jobs';
 const t=String(a.text||'');return /template/i.test(t)?'Templates':/default/i.test(t)?'Defaults':/approv|second OK/i.test(t)?'Approvals':/remind/i.test(t)?'Reminders':'Settings';
}
const auditWho=a=>a.by||'Sam Rivera';
const auditChanges=a=>Array.isArray(a.changes)?a.changes:(a.from||a.to)?[{field:a.type==='job-change'?'Value':'Change',from:a.from,to:a.to}]:[];
const auditF=()=>S.auditF??={who:'all',area:'all',when:'all'};
const AUDIT_WHEN=[['all','Any time'],['1','Today'],['7','Last 7 days'],['30','Last 30 days']];
function auditRows(f=auditF()){
 const days=Number(f.when),since=f.when==='all'?0:new Date(isoDay()+'T00:00:00').getTime()-(days-1)*864e5;
 return S.activity.filter(a=>AUDIT_TYPES().includes(a.type)).filter(a=>(f.who==='all'||auditWho(a)===f.who)&&(f.area==='all'||auditArea(a)===f.area)&&(!since||new Date(a.at).getTime()>=since)).sort((a,b)=>new Date(b.at)-new Date(a.at));
}
const changeList=a=>{const ch=auditChanges(a);return ch.length?`<ul class="enh-chg">${ch.map(c=>`<li><span class="enh-field">${esc(c.field)}</span><span class="enh-ft"><span class="enh-from">${esc(shorten(c.from)||'None')}</span><span aria-hidden="true"> → </span><span class="sr"> changed to </span><span class="enh-to">${esc(shorten(c.to)||'None')}</span></span></li>`).join('')}</ul>`:'';};
function auditTabEnh(){
 const f=auditF(),all=S.activity.filter(a=>AUDIT_TYPES().includes(a.type)),people=[...new Set(all.map(auditWho))].sort(),rows=auditRows(f);
 const sel=(id,label,opts,v)=>`<label class="enh-select"><span class="sr">${label}</span><select id="${id}">${opts.map(([o,l])=>`<option value="${esc(o)}" ${v===o?'selected':''}>${esc(l)}</option>`).join('')}</select></label>`;
 const icoFor=a=>a.type==='reveal-ok'?'eye':a.type==='team'?'user':a.type==='job-change'?'briefcase':'check';
 return `<div class="sheet"><div class="row between"><h2>Audit log</h2>${btn('Export CSV','audit-csv',{class:'small',icon:'file'})}</div><div class="filters enh-toolbar">${sel('audit-who','Person',[['all','Everyone'],...people.map(p=>[p,p])],f.who)}${sel('audit-area','Area',[['all','All areas'],...AUDIT_AREAS.filter(x=>all.some(a=>auditArea(a)===x)).map(x=>[x,x])],f.area)}${sel('audit-when','Date',AUDIT_WHEN,f.when)}<span class="fine">${plural(rows.length,'change')}</span></div>${rows.length?`<div class="timeline">${rows.map(a=>`<article class="tl"><span class="tl-ico">${icon(icoFor(a))}</span><div><h3>${esc(a.text)}${a.type==='job-change'&&a.jobTitle?` · ${esc(a.jobTitle)}`:''}</h3><p>${esc(auditWho(a))} · ${esc(auditArea(a))}${a.note&&!auditChanges(a).length?` · ${esc(a.note)}`:''}</p>${changeList(a)}</div><time datetime="${a.at}">${prettyTime(a.at)}</time></article>`).join('')}</div>`:'<p class="fine">No changes match.</p>'}</div>`;
}
function auditCsvRows(f=auditF()){
 const head=['When','Person','Area','Change','Field','From','To'];
 return [head,...auditRows(f).flatMap(a=>{const base=[new Date(a.at).toISOString(),auditWho(a),auditArea(a),a.text+(a.type==='job-change'&&a.jobTitle?` · ${a.jobTitle}`:'')],ch=auditChanges(a);return ch.length?ch.map(c=>[...base,c.field,c.from||'',c.to||'']):[[...base,'','','']];})];
}
TB.actions['audit-csv']=()=>openModal('audit-csv');
TB.modals['audit-csv']=()=>{const file=`truthboard-audit-log-${isoDay()}.csv`;return dialog('Export audit log',`<div class="rp-csv"><p>Preview of <strong>${esc(file)}</strong>, with the filters you chose. No candidate data.</p><pre class="rp-pre" tabindex="0" aria-label="CSV rows">${esc(toCsv(auditCsvRows()))}</pre><p class="callout">${icon('info')}<span>Prototype only: nothing is downloaded.</span></p></div>`,btn('Done','close-modal',{class:'primary'}));};

/* ---------- inputs that aren't clicks ---------- */
if(typeof document!=='undefined'){
 document.addEventListener?.('change',e=>{
  const t=e.target;if(!t)return;
  if(t.id==='jobs-loc'||t.id==='jobs-ai'){jobsF()[t.id==='jobs-loc'?'loc':'ai']=t.value;render();return;}
  if(t.id==='audit-who'||t.id==='audit-area'||t.id==='audit-when'){auditF()[t.id.slice(6)]=t.value;render();return;}
  if(t.id==='job-closes'){const err=setClosesOn(t.value);render();paintJob();toast(err||(t.value?`Closes ${fmtDay(t.value)}.`:'Closes on date removed.'));return;}
  if(t.id==='job-show-pay'){setShowPay(t.checked);render();paintJob();return;}
  const k=t.dataset?.enh;if(!k)return;
  if(k==='fb-due'){const [cid,jobId]=String(t.dataset.id).split('|');const err=setFbDue(cid,jobId,t.value);render();toast(err||'Due date saved.');return;}
  if(k==='alt-assign'){const err=setAltAssignee(t.dataset.id,t.value);render();toast(err||'Assigned.');return;}
  if(k==='alt-due'){const err=setAltDue(t.dataset.id,t.value);render();toast(err||'Due date saved.');}
 });
 document.addEventListener?.('input',e=>{
  const t=e.target;if(!t)return;
  if(t.id==='jobs-search'){jobsF().q=t.value;const pos=t.selectionStart;render();const el=$('#jobs-search');if(el){el.focus();try{el.setSelectionRange(pos,pos);}catch{}}return;}
  const f=t.closest?.('#set-rem-tpl-form'),pv=$('#set-rem-preview');if(!f||!pv)return;
  const fd=new FormData(f),k=String(fd.get('kind'));if(!REM_KINDS[k])return;
  pv.innerHTML=remPreviewHtml(k,{subject:String(fd.get('subject')||''),intro:String(fd.get('intro')||'')});
 });
}
