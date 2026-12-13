// Results report: what each job produced, and a company summary for the month. The page an employer renews on.
// Sources: invite totals (invite.js), profile reads (noted when a profile is opened), reveals, decisions and
// candidate updates (S.activity and each job's decisions), and publish and first-invite times kept per job.
// Fairness and privacy rule: counts and timings only. No candidate rows, ids or scores, no ranking, nothing about
// protected characteristics, and nothing that says who responded to an invite (invites are totals by design).
// Candidate ids are kept on the job only so a profile read twice counts once. They never leave this file.
// The time saved figure is an illustrative estimate with its assumption stated and editable, never a result.
globalThis.TB??={modals:{},actions:{},forms:{}};
JOB_FIELDS.push('report');
const DAY=864e5;
// Demo history for the published Northfield job, in days before the report is first built. Reveals, decisions and
// the update came from a teammate: each recruiter's reveals are their own, so they aren't in your review list.
// Invite totals are INVITE_FIXTURE's (9 opened, 5 started, 2 shared). Profiles read are all fixture profiles.
// Offsets are short so most of the history falls inside the current month for the Admin summary.
const REPORT_FIXTURE={j1:{published:9,firstInvite:8,reads:{'1193':7,'3307':6,'5590':6,'2048':4},reveals:[6,2],decisions:[5,1],updates:[4]}};
const REPORT_ASSUME={screen:8,read:3};
const reportAssume=()=>S.reportAssume??={...REPORT_ASSUME};
function reportFor(jobId){
 const home=jobId===S.jobId?S:S.jobs?.[jobId];if(!home)return null;
 const co=S.company?.domain||'';
 if(home.report&&home.report.co===co)return home.report;
 // Demo history belongs to the demo company only. A new company starts with an empty report.
 const f=co===defaultCompany().domain?REPORT_FIXTURE[jobId]:null,now=Date.now(),ago=d=>new Date(now-d*DAY).toISOString();
 return home.report={co,publishedAt:f?ago(f.published):null,firstInviteAt:f?ago(f.firstInvite):null,
  read:f?Object.fromEntries(Object.entries(f.reads).map(([id,d])=>[id,ago(d)])):{},
  team:{reveals:(f?.reveals||[]).map(ago),decisions:(f?.decisions||[]).map(ago),updates:(f?.updates||[]).map(ago)}};
}
/* ---------- hooks (called from app.js, invite.js and handoff.js) ---------- */
function markPublished(){const r=reportFor(S.jobId);if(r)r.publishedAt??=new Date().toISOString();}
function markInvited(jobId){const r=reportFor(jobId);if(r)r.firstInviteAt??=new Date().toISOString();}
// A profile counts as read once per job, the first time anyone opens it while the job is live.
function noteRead(id){if(!S.pub||S.closed||!id)return;const r=reportFor(S.jobId);if(r&&!r.read[id])r.read[id]=new Date().toISOString();}

/* ---------- numbers ---------- */
const earliest=list=>list.filter(Boolean).reduce((a,b)=>a&&a<b?a:b,null);
function jobResults(j){
 const r=reportFor(j.id),acts=(S.activity||[]).filter(a=>a.jobId===j.id),v=inviteFor(j.id);
 const reveals=[...r.team.reveals,...acts.filter(a=>a.type==='reveal').map(a=>a.at)];
 const updates=[...r.team.updates,...acts.filter(a=>a.type==='status-update'&&!a.auto).map(a=>a.at)];
 const decisions=[...r.team.decisions,...Object.values(j.decisions||{}).map(d=>d.at||null)];
 return {jobId:j.id,title:j.jobTitle,status:jobStatus(j),opened:v.opened,started:v.started,shared:invitedCount(j),
  reads:Object.values(r.read),reveals,decisions,updates,publishedAt:r.publishedAt,firstInviteAt:r.firstInviteAt,firstReveal:earliest(reveals)};
}
const sameMonth=(iso,now=new Date())=>{if(!iso)return false;const d=new Date(iso);return d.getFullYear()===now.getFullYear()&&d.getMonth()===now.getMonth();};
const monthName=(now=new Date())=>now.toLocaleDateString('en-US',{month:'long',year:'numeric'});
function companyResults(now=new Date()){
 const jobs=allJobs().filter(j=>j.pub||j.closed||reportFor(j.id)?.publishedAt).map(jobResults);
 const month=list=>list.filter(x=>sameMonth(x,now)).length;
 const rows=jobs.map(m=>({title:m.title,status:m.status,reads:month(m.reads),reveals:month(m.reveals),decisions:month(m.decisions),updates:month(m.updates)}));
 const sum=k=>rows.reduce((n,r)=>n+r[k],0),isum=k=>jobs.reduce((n,m)=>n+m[k],0);
 return {month:monthName(now),rows,reads:sum('reads'),reveals:sum('reveals'),decisions:sum('decisions'),updates:sum('updates'),opened:isum('opened'),started:isum('started'),shared:isum('shared'),open:jobs.filter(m=>m.status==='Published').length};
}
// Days, or hours inside the first day. Never negative.
function span(from,to){
 if(!from||!to)return null;const ms=Math.max(0,new Date(to)-new Date(from));
 if(ms<36e5)return 'under an hour';if(ms<DAY)return plural(Math.round(ms/36e5),'hour');return plural(Math.round(ms/DAY),'day');
}
function timeSaved(reads,a=reportAssume()){const per=Math.max(0,a.screen-a.read),min=reads*per;return {per,min,text:min<60?plural(min,'minute'):plural(Math.round(min/6)/10,'hour')};}
const assumptionText=(a=reportAssume())=>`Assumes a resume screen takes ${plural(a.screen,'minute')} and reading a Truthboard profile takes ${plural(a.read,'minute')}, so each profile read saves ${plural(Math.max(0,a.screen-a.read),'minute')}.`;

/* ---------- recruiter: per-job results ---------- */
const DOESNT_SHOW=['Individual candidates, their scores or their evidence','Any ranking or comparison of people','Age, gender, race, disability or any other protected characteristic','Who responded to an invite. Invites are counted, never listed','Your decision notes, or which way any decision went'];
const doesntShow=()=>`<div class="rp-not"><h3>${icon('shield')}What this report doesn’t show</h3><ul>${DOESNT_SHOW.map(x=>`<li>${esc(x)}</li>`).join('')}</ul><p class="fine">Counts and timings only. A small count can still point to a person, so share the report with care.</p></div>`;
const funnelRows=rows=>{const max=Math.max(1,...rows.map(r=>r[1]));return `<ol class="rp-funnel">${rows.map(([l,n,note])=>`<li><span class="rp-l">${esc(l)}${note?`<small>${esc(note)}</small>`:''}</span><span class="rp-bar" aria-hidden="true"><i style="width:${Math.round(n/max*100)}%"></i></span><b>${n}</b></li>`).join('')}</ol>`;};
function jobReportBody(m,print=false){
 const saved=timeSaved(m.reads.length);
 const fromPub=span(m.publishedAt,m.firstReveal),fromInvite=span(m.firstInviteAt,m.firstReveal);
 const timing=(l,v,none)=>`<div><span>${l}</span><b>${v||'—'}</b>${v?'':`<small>${none}</small>`}</div>`;
 return `<section class="sheet rp-sheet"><h2>Invite</h2><p class="fine">Totals from your invite links. Truthboard doesn’t record who opened them or who shared.</p>${funnelRows([['Opened the link',m.opened],['Started',m.started],['Shared work',m.shared]])}</section>
 ${typeof srcReportSection==='function'?srcReportSection(m.jobId):''}
 <section class="sheet rp-sheet"><h2>Review</h2><p class="fine">Everyone on your team who reviewed this job. Each profile counts once, from any source.</p>${funnelRows([['Profiles read',m.reads.length],['Reveals',m.reveals.length,'Chose Interested'],['Decisions recorded',m.decisions.length],['Candidate updates sent',m.updates.length,'Fixed messages you chose to send']])}</section>
 <section class="sheet rp-sheet"><h2>Time to first reveal</h2><div class="rp-timing">${timing('From publishing',fromPub,m.publishedAt?'No reveal yet':'Not published yet')}${timing('From the first invite',fromInvite,m.firstInviteAt?'No reveal yet':'No invite sent yet')}</div></section>
 <section class="sheet rp-sheet rp-estimate"><div class="row between"><h2>Time saved</h2>${badge('Estimate','warn')}</div><p class="rp-big"><b>${esc(saved.text)}</b> <span>illustrative estimate</span></p><p class="fine">${esc(assumptionText())} ${plural(m.reads.length,'profile')} read × ${plural(saved.per,'minute')}. Not a measured result.</p>${print?'':assumeForm()}</section>`;
}
const assumeForm=()=>{const a=reportAssume();return `<details class="rp-assume"><summary>Change the assumption</summary><form id="report-assume-form"><div class="rp-assume-grid"><label class="field"><span>Minutes per resume screen</span><input class="input" name="screen" type="number" min="0" max="120" step="1" value="${a.screen}" required></label><label class="field"><span>Minutes to read a profile</span><input class="input" name="read" type="number" min="0" max="120" step="1" value="${a.read}" required></label></div><div id="report-assume-error" class="error" role="alert"></div><button class="btn small" type="submit">Update estimate</button></form></details>`;};
TB.forms['report-assume-form']=(f,fd)=>{
 const screen=Number(fd.get('screen')),read=Number(fd.get('read')),ok=n=>Number.isInteger(n)&&n>=0&&n<=120;
 if(!ok(screen)||!ok(read)){const e=$('#report-assume-error');if(e)e.textContent='Enter whole minutes from 0 to 120.';return;}
 S.reportAssume={screen,read};render();toast('Estimate updated. It’s still an estimate.');
};
function resultsPage(){
 if(S.company.status==='none')return `${head('Results','Set up your company and publish a job to see results.')}${empty('No results yet.','Results appear once a job is published.',btn('Set up company','nav',{id:'company',class:'primary'}))}`;
 const j=allJobs().find(x=>x.id===S.jobId),m=jobResults(j);
 const actions=btn('Download summary','report-csv',{id:'job',icon:'file'})+btn('Printable view','report-print',{id:'job'})+btn('All jobs','nav',{id:'jobs',class:'ghost'});
 return `${head('Results',`${jobPicker()} · ${esc(m.status)}. Team-wide counts and timings.`,actions)}
 <div class="split report"><div class="stack">${jobReportBody(m)}</div><aside class="rail">${doesntShow()}<div class="rail-block"><h3>Where these numbers come from</h3><p>Invite totals, profiles your team opened, reveals, recorded decisions and updates sent for this job. Nothing here is a judgement about a person.</p></div></aside></div>`;
}
TB.actions['job-results']=(b,id)=>{if(id)switchJob(id);go('/recruiter/results');};
const resultsButton=(id,cls='small')=>btn('Results','job-results',{id,class:cls});

/* ---------- admin: company summary ---------- */
function companyReportBody(c,print=false){
 const saved=timeSaved(c.reads);
 const tiles=[[c.reads,'Profiles read'],[c.reveals,'Reveals'],[c.decisions,'Decisions recorded'],[c.updates,'Candidate updates sent']];
 return `<div class="plan-stats rp-tiles">${tiles.map(([n,l])=>`<div><b>${n}</b><span>${l}</span></div>`).join('')}</div>
 ${c.rows.length?`<table class="rp-table"><caption class="sr">Results by job, ${esc(c.month)}</caption><thead><tr><th scope="col">Job</th><th scope="col">Read</th><th scope="col">Reveals</th><th scope="col">Decisions</th><th scope="col">Updates</th></tr></thead><tbody>${c.rows.map(r=>`<tr><th scope="row">${esc(r.title)}<small>${esc(r.status)}</small></th><td>${r.reads}</td><td>${r.reveals}</td><td>${r.decisions}</td><td>${r.updates}</td></tr>`).join('')}</tbody></table>`:'<p class="fine">No published jobs yet.</p>'}
 <p class="fine">Invites to date, all jobs: ${c.opened} opened, ${c.started} started, ${c.shared} shared work. Invite totals aren’t dated, so they aren’t split by month.</p>
 ${typeof srcCompanySection==='function'?srcCompanySection():''}
 <p class="fine"><strong>Time saved this month: ${esc(saved.text)}</strong> ${badge('Estimate','warn')} ${esc(assumptionText())}${print?'':' Change it on any job’s Results page.'}</p>`;
}
function resultsSummarySheet(){
 if(S.company.status==='none')return '';
 const c=companyResults();
 return `<div class="sheet rp-company"><div class="row between"><div><h2>Results this month</h2><p class="fine">${esc(c.month)} · all jobs · counts and timings only.</p></div><div class="row">${btn('Download summary','report-csv',{id:'company',class:'small',icon:'file'})}${btn('Printable view','report-print',{id:'company',class:'small'})}</div></div>${companyReportBody(c)}<details class="rp-not-inline"><summary>What this report doesn’t show</summary><ul>${DOESNT_SHOW.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></details></div>`;
}

/* ---------- export: simulated CSV and a printable view ---------- */
const csvCell=v=>{const s=String(v??'');return /[",\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;};
const toCsv=rows=>rows.map(r=>r.map(csvCell).join(',')).join('\n');
function reportRows(scope){
 const a=reportAssume(),note=`Illustrative estimate. ${assumptionText(a)}`;
 if(scope==='company'){
  const c=companyResults(),saved=timeSaved(c.reads);
  // Small counts are hidden as in the grouped export (rpHideCounts, enhance2.js): "–" where fewer than 3, and the
  // next smallest or the total too, so a hidden count can't be worked out.
  const h=typeof rpHideCounts==='function'?rpHideCounts(c):{tot:{},rows:[]};
  const T=(k,note)=>h.tot[k]?['–','Hidden: would reveal a count under 3']:[c[k],note];
  const J=(i,k,note)=>h.rows[i]?.[k]?['–',note?`${note} · Hidden: fewer than 3`:'Hidden: fewer than 3']:[c.rows[i][k],note];
  return [['Section','Metric','Value','Note'],['Company','Name',S.company.name,''],['Company','Period',c.month,'All jobs'],
   ['This month','Profiles read',...T('reads','Each profile counted once per job')],['This month','Reveals',...T('reveals','Whole team')],['This month','Decisions recorded',...T('decisions','')],['This month','Candidate updates sent',...T('updates','')],
   ['Invites to date','Opened the link',c.opened,'Totals only'],['Invites to date','Started',c.started,'Totals only'],['Invites to date','Shared work',c.shared,'Totals only'],
   ...c.rows.flatMap((r,i)=>[[`Job: ${r.title}`,'Profiles read',...J(i,'reads',r.status)],[`Job: ${r.title}`,'Reveals',...J(i,'reveals','')],[`Job: ${r.title}`,'Decisions recorded',...J(i,'decisions','')],[`Job: ${r.title}`,'Candidate updates sent',...J(i,'updates','')]]),
   ...(typeof srcCsvRows==='function'?srcCsvRows('company'):[]),
   h.tot.reads?['Estimate','Time saved this month','–','Hidden: based on a count under 3']:['Estimate','Time saved this month',saved.text,note]];
 }
 const j=allJobs().find(x=>x.id===S.jobId),m=jobResults(j),saved=timeSaved(m.reads.length);
 return [['Section','Metric','Value','Note'],['Job','Title',m.title,''],['Job','Status',m.status,''],
  ['Invite','Opened the link',m.opened,'Totals only'],['Invite','Started',m.started,'Totals only'],['Invite','Shared work',m.shared,'Totals only'],
  ['Review','Profiles read',m.reads.length,'Each profile counted once'],['Review','Reveals',m.reveals.length,'Whole team'],['Review','Decisions recorded',m.decisions.length,''],['Review','Candidate updates sent',m.updates.length,''],
  ['Timing','Publishing to first reveal',span(m.publishedAt,m.firstReveal)||'',m.firstReveal?'':'No reveal yet'],['Timing','First invite to first reveal',span(m.firstInviteAt,m.firstReveal)||'',m.firstReveal?'':'No reveal yet'],
  ...(typeof srcCsvRows==='function'?srcCsvRows('job'):[]),
  ['Estimate','Time saved',saved.text,note]];
}
function reportFile(scope){return `truthboard-${scope==='company'?'company-summary':'job-results'}-${new Date().toISOString().slice(0,7)}.csv`;}
TB.modals['report-csv']=m=>{
 const scope=m.id==='company'?'company':'job',csv=toCsv(reportRows(scope));
 return dialog('Download summary',`<div class="rp-csv"><p>Preview of <strong>${esc(reportFile(scope))}</strong>. Counts and timings only: no candidate rows, no scores and no names.</p><pre class="rp-pre" tabindex="0" aria-label="CSV rows">${esc(csv)}</pre><p class="callout">${icon('info')}<span>Prototype only: nothing is downloaded.</span></p></div>`,btn('Done','close-modal',{class:'primary'}));
};
TB.modals['report-print']=m=>{
 const scope=m.id==='company'?'company':'job';
 let body;
 if(scope==='company'){const c=companyResults();body=`<p class="fine">${esc(S.company.name)} · ${esc(c.month)} · all jobs</p>${companyReportBody(c,true)}`;}
 else{const j=allJobs().find(x=>x.id===S.jobId),mm=jobResults(j);body=`<p class="fine">${esc(S.company.name)} · ${esc(mm.title)} · ${esc(mm.status)}</p>${jobReportBody(mm,true)}`;}
 return dialog(scope==='company'?'Results this month':'Job results',`<div class="rp-print">${body}${doesntShow()}<p class="fine">Printed ${esc(todayStr())} from Truthboard.</p></div>`,btn('Done','close-modal',{class:'ghost'})+btn('Print','report-print-now',{class:'primary'}));
};
TB.actions['report-print-now']=()=>{try{window.print();}catch{toast('Printing isn’t available here.');}};
