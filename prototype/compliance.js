// Automated-hiring obligations, met in the product rather than worked around (spec 8.0, 8.1a, 8.2, 8.3, 8.5).
// Product design from published rules, not legal advice. Judgment calls are marked "counsel to confirm".
// The duties sit on the employer (NYC LL 144, California FEHA ADS rules, CPPA ADMT rules); Truthboard makes them default-on.
//  1. Pre-use notice: before a candidate first shares with a job whose state has AI ratings on, a notice step lists the
//     job's published requirements, says specifically what the AI does, and names the opt-out and human-review rights.
//     Seeing it is recorded in the candidate's activity with the notice version and the state.
//  2. Another way to be considered: a candidate asks to be considered without AI ratings for one job. The employer gets a
//     tracked item (requested → acknowledged → completed) and sees that candidate's evidence only, with no ratings, for
//     that job. It never changes order or who is listed. The candidate sees the status, never the employer's handling.
//  3. Bias audit: the DCWP scoring-rate method (share above the median, per requirement) and impact ratio, with
//     intersectional categories, the under-2% exclusion with a justification and the unknown count. A public summary at
//     #/fairness (placeholder figures) and an operator monitoring view in aggregates only, small counts suppressed.
//  4. Records: company Settings → Records lists the 4-year retention and the restricted archive; the candidate's export
//     says the same.
//  5. Posting notice: a ready-to-paste notice for the job posting and invite email, for ratings-on jobs.
//  6. Self-identification: a separate, voluntary candidate step under its own state key, read only by the audit totals.
globalThis.TB??={modals:{},actions:{},forms:{}};
// 1.1 (2026-12-13): lists the job's requirements and names the opt-out and human-review rights. A new version is shown again.
const AI_NOTICE_VERSION='1.1';
// Where ratings are on is the job's state (ratingsOn, data.js). One helper, kept under this name for this file.
const aiRatingsOn=ratingsOn;
const aiJob=jobId=>allJobs().find(j=>j.id===jobId)||null;
const aiJobLoc=jobId=>{const j=aiJob(jobId);return j?(liveOf(j)?.loc||j.loc):null;};
const aiStateName=loc=>LOCS[loc]?.state||LOCS[loc]?.label||loc||'';

/* ---------- 1. pre-use notice ---------- */
// Seeing the notice lives in the candidate's own activity, so a new candidate starts without it.
const aiNoticeFor=jobId=>candLogs().find(a=>a.type==='ai-notice'&&a.jobId===jobId&&a.v===AI_NOTICE_VERSION)||null;
const aiNoticeNeeded=jobId=>aiRatingsOn(aiJobLoc(jobId))&&!aiNoticeFor(jobId);
function recordAiNotice(jobId,choice='ratings'){
 if(aiNoticeFor(jobId))return aiNoticeFor(jobId);
 const j=aiJob(jobId),loc=aiJobLoc(jobId),state=aiStateName(loc),co=S.cInvite?.co||S.company.name,job=j?.jobTitle||S.cInvite?.job||'';
 activity('ai-notice',`Read how AI is used before sharing with ${co} for “${job}”`,{cid:'4821',jobId,co,job,v:AI_NOTICE_VERSION,loc,state,choice,note:`Notice v${AI_NOTICE_VERSION} · ${state}${choice==='alternative'?' · You chose to be considered without AI ratings':''}`});
 return aiNoticeFor(jobId);
}
// The share action runs the notice step first wherever ratings are on. In a ratings-off state nothing extra blocks it.
const aiShareRaw=TB.actions['invite-share'];
TB.actions['invite-share']=(b,id)=>{
 const ci=S.cInvite;if(!ci)return;
 if(approved().length&&prefsReady()&&aiNoticeNeeded(ci.jobId))return void openModal('ai-notice',ci.jobId);
 aiShareRaw(b,id);
};
// The notice names the job's published requirements and says specifically what the AI does (NYC LL 144 notice of the
// qualifications assessed; CPPA ADMT pre-use notice: a specific, plain-language purpose, never generic wording). It names
// the opt-out right and the human-review route, so it doesn't rely on an exception without saying so.
const aiNoticeReqs=jobId=>{const j=aiJob(jobId);return j?reqsOf(liveOf(j)):[];};
TB.modals['ai-notice']=m=>{
 const jobId=m.id,loc=aiJobLoc(jobId),co=esc(S.cInvite?.co||S.company.name),wants=!!S.cInvite?.alt,reqs=aiNoticeReqs(jobId);
 return dialog('Before you share: how AI is used',`<div class="ai-notice">
 <dl class="ai-notice-list">
  <div><dt>What the AI does</dt><dd>It rates the excerpts you approved against each requirement listed below, from 0 to 4, one requirement at a time. There’s no overall score, and no one is rejected automatically.</dd></div>
  <div><dt>What it assesses</dt><dd>This job’s published requirements:<ul class="ai-notice-reqs">${reqs.map(r=>`<li><strong>${esc(r.n)}</strong> ${esc(r.desc)}</li>`).join('')}</ul></dd></div>
  <div><dt>What it uses</dt><dd>Only the excerpts you approved. Not your name, photo, links or self-identification answers.</dd></div>
  <div><dt>Who decides</dt><dd>A person at ${co} reads your work and makes every decision.</dd></div>
  <div><dt>Your right to opt out</dt><dd>You can be considered without AI ratings: a person reads your evidence with no ratings shown, and your place in the list doesn’t change. You can also ask for an accommodation. Or don’t share here; your application continues either way.</dd></div>
  <div><dt>Your right to a human review</dt><dd>Ask a person to review any rating, in <a class="link" href="#/candidate/settings/data" data-act="ai-review">Settings · Your data</a>.</dd></div>
  <div><dt>What’s kept</dt><dd>Your approved excerpts, the ratings and this notice are kept for 4 years after the hiring decision.</dd></div>
 </dl>
 <p class="fine"><a class="link" href="#/fairness" data-act="ai-audit">Read the bias audit summary</a></p>
 <p class="fine ai-notice-ver">Notice v${AI_NOTICE_VERSION} · ${esc(aiStateName(loc))} · Draft wording, final wording for counsel to confirm</p></div>`,
 btn('Not now','close-modal',{class:'ghost'})+(wants?btn('Share with AI ratings','ai-notice-ok',{id:jobId})+btn('Share without AI ratings','ai-notice-alt',{id:jobId,class:'primary'}):btn('Consider me without AI ratings','ai-notice-alt',{id:jobId})+btn('Continue and share','ai-notice-ok',{id:jobId,class:'primary'})));
};
// The audit link leaves the step without sharing; the notice comes back next time they share.
TB.actions['ai-audit']=()=>{closeModal();go('/fairness');};
TB.actions['ai-review']=()=>{closeModal();go('/candidate/settings/data');};
TB.actions['ai-notice-ok']=(b,jobId)=>{recordAiNotice(jobId,'ratings');closeModal();aiShareRaw();};
// The request is made before sharing, so the employer never sees this person's ratings for the job, even briefly.
TB.actions['ai-notice-alt']=(b,jobId)=>{recordAiNotice(jobId,'alternative');requestAiAlt(jobId);closeModal();aiShareRaw();};
// The one plain line for a job, shown on the invite page and the candidate's share banner.
const aiRatingsLine=jobId=>aiRatingsOn(aiJobLoc(jobId))?'':`<p class="ai-line">${icon('info')}<span>AI ratings aren’t used for jobs in this state.</span></p>`;

/* ---------- 2. another way to be considered ---------- */
const ALT_STATUS={requested:['Requested','live'],acknowledged:['Acknowledged','live'],completed:['Completed','ok']};
const altReqs=()=>S.altReqs??=[];
const altFor=(cid,jobId)=>altReqs().find(r=>r.cid===cid&&r.jobId===jobId)||null;
// The employer side learns of a request only once the candidate's work is shared with that job, so the invite still
// tells the employer totals only about people who started but didn't share.
// A request the candidate sent from Settings → Your data (direct, claims.js) is sent to that employer on purpose.
const altVisible=r=>!!r&&(r.cid!=='4821'||!!r.direct||(typeof ownSharedWith==='function'&&ownSharedWith(r.jobId)));
function requestAiAlt(jobId){
 const have=altFor('4821',jobId);if(have)return have;
 const j=aiJob(jobId);if(!j)return null;
 const at=dateForHistory(),co=S.cInvite?.jobId===jobId?S.cInvite.co:S.company.name;
 const r={id:'alt-'+hash32(jobId+at).toString(36),cid:'4821',jobId,job:j.jobTitle,co,status:'requested',at,history:[{s:'requested',at,by:'Candidate'}]};
 altReqs().unshift(r);
 activity('ai-alt',`Asked ${co} to consider you without AI ratings for “${j.jobTitle}”`,{cid:'4821',co,job:j.jobTitle,jobId});
 activity('ai-alt-emp',`Candidate #4821 asked to be considered without AI ratings`,{cid:'4821',jobId,job:j.jobTitle,note:j.jobTitle});
 return r;
}
// Employer handling. Returns an error, or '' once the step is recorded. The candidate sees the new status only.
function advanceAiAlt(id,to){
 const r=altReqs().find(x=>x.id===id);if(!r||!altVisible(r))return 'That request wasn’t found.';
 const next={requested:'acknowledged',acknowledged:'completed'}[r.status];
 if(to!==next)return 'That step isn’t available.';
 const at=dateForHistory();r.status=to;r.history.push({s:to,at,by:'Sam Rivera'});
 activity('ai-alt-emp',`${ALT_STATUS[to][0]}: Candidate #${r.cid} asked to be considered without AI ratings`,{cid:r.cid,jobId:r.jobId,job:r.job,note:r.job});
 activity('ai-alt',`${r.co} ${to==='acknowledged'?'acknowledged':'completed'} your request to be considered without AI ratings for “${r.job}”`,{cid:r.cid,co:r.co,job:r.job,jobId:r.jobId});
 return '';
}
TB.actions['ai-alt-ask']=(b,jobId)=>{const ci=S.cInvite;if(!ci||ci.jobId!==jobId)return;if(!ci.shared){ci.alt=!ci.alt;render();toast(ci.alt?'Noted. When you share, you can share without AI ratings.':'Okay. You can still choose when you share.');return;}requestAiAlt(jobId);render();toast(`Sent. ${ci.co} will consider you without AI ratings for this job.`);};
TB.actions['ai-alt-step']=(b,id)=>{const [rid,to]=String(id).split(':');const err=advanceAiAlt(rid,to);if(err)return void toast(err);render();toast(to==='acknowledged'?'Acknowledged. The candidate sees the new status.':'Marked completed. The candidate sees the new status.');};
// Invite page: ask before starting. The choice is carried into the share step.
TB.actions['invite-alt']=()=>{S.inviteAlt=S.inviteAlt===R.code?null:R.code;render();};
const aiStartRaw=TB.actions['invite-start'];
TB.actions['invite-start']=(b,kind)=>{const want=S.inviteAlt===R.code;aiStartRaw(b,kind);if(want&&S.cInvite)S.cInvite.alt=true;S.inviteAlt=null;};

// Which job the employer view is showing: a hiring manager's shared candidate or compare job, else the current job.
let aiCtx=null;
const aiJobCtx=()=>aiCtx??(S.role==='manager'&&S.mpage==='mcompare'&&typeof cmpJobId==='function'?cmpJobId():S.jobId);
// Employer views hide ratings for a candidate who asked, for that job only. The candidate's own preview is unchanged.
// showRatings (requirements.js) combines this with the job's state; every rating surface goes through it, and both
// cases render the same evidence by requirement.
const aiOffFor=c=>!!c&&S.role!=='candidate'&&altVisible(altFor(c.id,aiJobCtx()));
if(typeof managerDetail==='function'){const raw=managerDetail;managerDetail=function(sh){const was=aiCtx;aiCtx=sh?.jobId??null;try{return raw(sh);}finally{aiCtx=was;}};}
const aiCardText=c=>aiOffFor(c)?'Evidence only. This candidate asked to be considered without AI ratings.':c.sum;
function altCallout(c){
 const r=altFor(c.id,aiJobCtx());if(!altVisible(r))return '';
 const next={requested:['Acknowledge','acknowledged'],acknowledged:['Mark completed','completed']}[r.status];
 return `<div class="callout live ai-alt">${icon('info')}<span>Candidate #${esc(r.cid)} asked to be considered without AI ratings. ${badge(...ALT_STATUS[r.status])}</span>${next&&S.role==='recruiter'?btn(next[0],'ai-alt-step',{id:`${r.id}:${next[1]}`,class:'small'}):''}</div>`;
}
// Recruiter Activity: the open requests, next to follow-ups.
function altQueue(){
 const open=altReqs().filter(r=>altVisible(r)&&r.status!=='completed');
 return `<section class="sheet ai-alt-queue"><h2>Without AI ratings</h2>${open.length?open.map(r=>{const next={requested:['Acknowledge','acknowledged'],acknowledged:['Mark completed','completed']}[r.status];return `<div class="co-row"><div><strong>Candidate #${esc(r.cid)} asked to be considered without AI ratings</strong><span>${esc(r.job)} · ${prettyTime(r.at)}</span>${typeof altMeta==='function'?altMeta(r):''}</div>${badge(...ALT_STATUS[r.status])}${btn(next[0],'ai-alt-step',{id:`${r.id}:${next[1]}`,class:'small'})}</div>`;}).join(''):'<p class="fine">No open requests.</p>'}</section>`;
}
// Candidate side: the share banner line and the Reviews and requests list.
function altBannerLine(ci){
 if(!ci||!aiRatingsOn(aiJobLoc(ci.jobId)))return aiRatingsLine(ci?.jobId);
 const r=ci.shared?altFor('4821',ci.jobId):null;
 if(r)return `<p class="ai-line">${icon('info')}<span>Considered without AI ratings · ${esc(ALT_STATUS[r.status][0])}</span></p>`;
 if(ci.shared)return `<p class="ai-line"><button class="link" data-act="ai-alt-ask" data-id="${esc(ci.jobId)}">Ask to be considered without AI ratings</button></p>`;
 return `<p class="ai-line"><button class="link" data-act="ai-alt-ask" data-id="${esc(ci.jobId)}" aria-pressed="${!!ci.alt}">${ci.alt?'You’ll share without AI ratings. Undo':'Be considered without AI ratings'}</button></p>`;
}
const altCandRows=()=>altReqs().filter(r=>r.cid==='4821').map(r=>`<div class="co-row"><div><strong>Considered without AI ratings · ${esc(r.co)}</strong><span>${esc(r.job)}</span><span>${prettyTime(r.at)}</span></div>${badge(...ALT_STATUS[r.status])}</div>`).join('');
// Invite page: what is assessed and how to opt out, or the plain line where ratings are off.
function aiInviteLine(j){
 if(!aiRatingsOn(liveOf(j)?.loc||j.loc))return `<p class="fine">They read your evidence against each of these. AI ratings aren’t used for jobs in this state. There’s no overall score, and no one is rejected automatically. A person makes every decision.</p>`;
 const on=S.inviteAlt===R.code;
 return `<p class="fine">Your evidence is assessed against each of these. There’s no overall score, and no one is rejected automatically. A person makes every decision. <a class="link" href="#/fairness">Bias audit</a></p><p class="fine"><button class="link" data-act="invite-alt" aria-pressed="${on}">${on?'You asked to be considered without AI ratings. Undo':'Be considered without AI ratings'}</button></p>`;
}


/* ---------- 3. bias audit: the calculation ---------- */
// NYC Local Law 144 and the DCWP rules (6 RCNY § 5-300 et seq., April 2023), for a tool that scores:
//  - scoring rate: the share of a category whose score is above the median score of everyone in the data;
//  - impact ratio: a category's scoring rate divided by the highest category's scoring rate;
//  - categories: sex, race or ethnicity, and sex by race or ethnicity (intersectional);
//  - a category under 2% of the data may be left out of the impact ratios, only with a written justification,
//    and its count is still reported; the number of candidates in an unknown category is reported.
// Truthboard has no overall score, so every requirement is computed on its own, with its own median.
// 0.8 is the four-fifths rule of thumb: a screening line that prompts a look, not a legal threshold.
const SEX_CATS=['Female','Male'];
const RACE_CATS=['Hispanic or Latino','White','Black or African American','Asian','Native Hawaiian or Other Pacific Islander','American Indian or Alaska Native','Two or more races'];
const NOT_SAID='Prefer not to say';
const FOUR_FIFTHS=.8,EXCLUDE_UNDER=.02,FAIR_MIN=5;
const FOUR_FIFTHS_LABEL='four-fifths rule of thumb (screening line, not a legal threshold)';
const AUDIT_GROUPS=[
 ['Sex',SEX_CATS.map(c=>[c,r=>r.sex===c])],
 ['Race or ethnicity',RACE_CATS.map(c=>[c,r=>r.race===c])],
 ['Sex by race or ethnicity',SEX_CATS.flatMap(x=>RACE_CATS.map(c=>[`${x} · ${c}`,r=>r.sex===x&&r.race===c]))]];
function median(xs){const s=[...xs].sort((a,b)=>a-b),n=s.length;return n?(n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2):null;}
// records: [{sex, race, scores:{[requirement key]: 0-4 or null}}]. Only aggregates come out: no record is returned.
// why(cat) gives the written justification for leaving a category out; it applies only under 2% of the data.
// Rates for categories with fewer than minN candidates aren't computed (small-count suppression); their count stays.
function auditCalc(records,req,why=()=>'',minN=FAIR_MIN){
 const rated=records.filter(r=>Number.isFinite(r.scores?.[req])),total=rated.length,med=median(rated.map(r=>r.scores[req]));
 const groups=AUDIT_GROUPS.map(([g,cats])=>{
  const rows=cats.map(([cat,f])=>{
   const m=rated.filter(f),n=m.length,share=total?n/total:0,small=share<EXCLUDE_UNDER,just=small?String(why(cat)||'').trim():'';
   const sup=n<minN,rate=sup||!n?null:m.filter(r=>r.scores[req]>med).length/n;
   return {cat,n,share,rate,sup,canExclude:small,excluded:!!just,why:just};});
  const top=Math.max(0,...rows.filter(r=>!r.excluded&&r.rate!==null).map(r=>r.rate));
  rows.forEach(r=>{r.ratio=!r.excluded&&r.rate!==null&&top>0?r.rate/top:null;r.below=r.ratio!==null&&r.ratio<FOUR_FIFTHS;});
  return {g,rows};});
 const unknown={sex:rated.filter(r=>!SEX_CATS.includes(r.sex)).length,race:rated.filter(r=>!RACE_CATS.includes(r.race)).length};
 unknown.either=rated.filter(r=>!SEX_CATS.includes(r.sex)||!RACE_CATS.includes(r.race)).length;
 return {req,total,median:med,groups,unknown};
}
// Fixture data for design only: deterministic made-up records. No audit has been run.
const FAIR_REQS=DIMS.filter(d=>!d.custom);
const RACE_CUT=[.15,.49,.63,.79,.796,.801,.83];
function fairRecords(seed,n){
 const out=[];
 for(let i=0;i<n;i++){
  const h=k=>(hash32(`${seed}|${i}|${k}`)%10000)/10000,sx=h('s'),rc=h('r'),ri=RACE_CUT.findIndex(c=>rc<c);
  const scores=Object.fromEntries(FAIR_REQS.map(d=>{const v=h('q'+d.k);return [d.k,v<.12?null:Math.min(4,Math.floor((v-.12)/.88*5))];}));
  out.push({sex:sx<.43?'Female':sx<.94?'Male':NOT_SAID,race:ri<0?NOT_SAID:RACE_CATS[ri],scores});
 }
 return out;
}

/* ---------- 3. bias audit: public summary ---------- */
// Placeholder figures for design only. The auditor, dates and justifications are fixtures.
const AUDIT={date:'Nov 30, 2026',next:'Nov 30, 2027',auditor:'Independent auditor (placeholder)',independence:'No financial interest in [Operator name] or any employer using it, and not involved in building or selling the tool',period:'Jun 1 – Oct 31, 2026',total:1240,
 why:()=>'Under 2% of the data, too few candidates for a stable rate (placeholder justification).'};
const auditRecords=()=>fairRecords('audit',AUDIT.total);
const ph=()=>badge('Placeholder','warn');
const auditPct=x=>x===null?'–':(x*100).toFixed(1)+'%';
function auditTable(a,{op=false,trend=null}={}){
 const cols=op?6:4;
 return `<div class="fair-wrap"><table class="fair-t"><caption class="sr">Scoring rate and impact ratio by category. ${op?'Counts only.':'Placeholder figures.'}</caption><thead><tr><th scope="col">Category</th><th scope="col">Candidates</th>${op?'<th scope="col">Share of data</th>':''}<th scope="col">Scoring rate</th><th scope="col">Impact ratio</th>${op?'<th scope="col">Scoring rate, by quarter</th>':''}</tr></thead>${a.groups.map(({g,rows})=>`<tbody><tr class="grp"><th colspan="${cols}" scope="colgroup">${esc(g)}</th></tr>${rows.map(r=>{
  const tr=op&&trend?`<td>${trend(g,r.cat)}</td>`:'';
  if(op&&r.sup)return `<tr><th scope="row">${esc(r.cat)}</th><td colspan="4" class="fair-sup">Fewer than ${FAIR_MIN}, not shown</td>${tr}</tr>`;
  const lead=`<tr><th scope="row">${esc(r.cat)}</th><td>${r.n}</td>${op?`<td>${auditPct(r.share)}</td>`:''}`;
  if(r.excluded)return `${lead}<td colspan="2" class="fair-sup">Left out of impact ratios: ${esc(r.why)}</td>${tr}</tr>`;
  if(r.sup)return `${lead}<td colspan="2" class="fair-sup">Fewer than ${FAIR_MIN}, rate not shown</td>${tr}</tr>`;
  return `${lead}<td>${auditPct(r.rate)}</td><td>${r.ratio===null?'–':r.ratio.toFixed(2)}${r.below?` ${badge('Below 0.8','warn')}`:''}</td>${tr}</tr>`;}).join('')}</tbody>`).join('')}</table></div>
 <p class="fine fair-unknown">Unknown category (didn’t self-identify): ${a.unknown.sex} for sex, ${a.unknown.race} for race or ethnicity, ${a.unknown.either} for sex by race or ethnicity. They aren’t in the rates.</p>`;
}
const fairTabs=(label,list,cur,act)=>`<div class="tabs" role="group" aria-label="${label}">${list.map((l,i)=>`<button class="${i===cur?'active':''}" data-act="${act}" data-id="${i}" aria-pressed="${i===cur}">${esc(l)}</button>`).join('')}</div>`;
function fairnessPage(){
 const ri=Math.min(Number(S.auditReq)||0,FAIR_REQS.length-1),a=auditCalc(auditRecords(),FAIR_REQS[ri].k,AUDIT.why);
 return pubPage(`<section class="doc fairness"><p class="eyebrow">FAIRNESS</p><h1>Bias audit</h1><p class="lead">How Truthboard’s AI ratings compare across groups of candidates.</p>
 <p class="callout warn">${icon('info')}<span><strong>Placeholder figures.</strong> No audit has been run yet. The auditor, dates and numbers below are stand-ins for the layout.</span></p>
 <dl class="fair-facts"><div><dt>Latest audit</dt><dd>${esc(AUDIT.date)} ${ph()}</dd></div><div><dt>Auditor</dt><dd>${esc(AUDIT.auditor)}</dd></div><div><dt>Auditor independence</dt><dd>${esc(AUDIT.independence)} ${ph()}</dd></div><div><dt>Data period</dt><dd>${esc(AUDIT.period)} ${ph()}</dd></div><div><dt>Next audit due</dt><dd>${esc(AUDIT.next)} ${ph()}</dd></div></dl>
 <h2>What was tested</h2><p>The AI rates approved evidence against each requirement of a job, from 0 to 4. There’s no overall score and no automatic rejection, so each requirement is tested on its own. The <strong>scoring rate</strong> is the share of candidates in a category whose rating is above the median rating of all ${a.total} rated candidates (median ${a.median}). The <strong>impact ratio</strong> divides each category’s scoring rate by the highest category’s scoring rate in its group. 0.8 is the ${FOUR_FIFTHS_LABEL}.</p>
 <p>Categories are sex, race or ethnicity, and sex by race or ethnicity, from candidates who chose to self-identify. A category under 2% of the data may be left out of the impact ratios, only with the auditor’s written justification; its count is still shown.</p>
 <h2>Results ${ph()}</h2>${fairTabs('Requirement',FAIR_REQS.map(d=>d.n),ri,'audit-req')}${auditTable(a)}
 <p class="fine">Employers who use AI ratings for jobs in New York City publish this summary, or link to it, before use, and the audit repeats every year. Candidates can always ask to be considered without AI ratings. The method, categories and pooled data are to be confirmed by counsel and the auditor.</p></section>`,'docpage fairpage');
}
TB.actions['audit-req']=(b,id)=>{S.auditReq=Number(id);render();};

/* ---------- 3. bias audit: operator monitoring ---------- */
// The same calculation per requirement and quarter, from aggregates only: no candidate ids, groups under FAIR_MIN
// suppressed. Groups come only from the separate self-identification step (section 6); the demo candidate's own answers
// count in the latest quarter, as one more record in the totals.
const FAIR_PERIODS=['Q2 2026','Q3 2026','Q4 2026'],FAIR_SIZES=[260,290,320];
function fairPeriodRecords(pi){
 const recs=fairRecords('q'+pi,FAIR_SIZES[pi]);
 if(pi===FAIR_PERIODS.length-1){const own=ownCandidate();recs.push({...selfIdForAudit(),scores:Object.fromEntries(FAIR_REQS.map(d=>[d.k,own.scores[DIMS.indexOf(d)]??null]))});}
 return recs;
}
const fairExcl=pi=>(S.fairExcl??={})[pi]??={};
const fairCalc=(ri,pi)=>auditCalc(fairPeriodRecords(pi),FAIR_REQS[ri].k,cat=>fairExcl(pi)[cat]);
// Leave a small category out of the impact ratios for a quarter. Needs a written justification; logged.
function excludeCategory(pi,cat,why){
 why=String(why||'').trim();
 if(!FAIR_PERIODS[pi])return 'Pick a quarter.';
 const row=fairCalc(0,pi).groups.flatMap(g=>g.rows).find(r=>r.cat===cat);
 if(!row)return 'Pick a category.';
 if(!row.canExclude)return 'Only a category under 2% of the data can be excluded.';
 if(why.length<10)return 'Write the justification.';
 fairExcl(pi)[cat]=why;
 S.opLog.unshift({at:dateForHistory(),action:'Excluded a category from impact ratios',company:'Truthboard',note:`${cat} · ${FAIR_PERIODS[pi]}: ${why}`});
 return '';
}
const fairFlags=()=>S.fairFlags??=[];
function flagFairness(ri,pi,note){
 note=String(note||'').trim();if(!note)return 'Say what looks wrong.';
 if(!FAIR_REQS[ri]||!FAIR_PERIODS[pi])return 'Pick a requirement and quarter.';
 const at=dateForHistory(),what=`${FAIR_REQS[ri].n} · ${FAIR_PERIODS[pi]}`;
 fairFlags().unshift({at,what,note});
 S.opLog.unshift({at,action:'Flagged for fairness review',company:'Truthboard',note:`${what}: ${note}`});
 return '';
}
function fairnessOpPage(){
 const ri=Math.min(Number(S.fairReq)||0,FAIR_REQS.length-1),pi=S.fairPeriod===undefined?FAIR_PERIODS.length-1:Math.min(Number(S.fairPeriod)||0,FAIR_PERIODS.length-1);
 const a=fairCalc(ri,pi),byQ=FAIR_PERIODS.map((_,p)=>fairCalc(ri,p));
 const trend=(g,cat)=>byQ.map(q=>{const r=q.groups.find(x=>x.g===g).rows.find(x=>x.cat===cat);return r.sup||r.rate===null?'–':auditPct(r.rate);}).join(' → ');
 const small=a.groups.flatMap(g=>g.rows).filter(r=>r.canExclude&&!r.excluded&&!r.sup);
 const flags=fairFlags();
 return `${head('Fairness','Scoring rate and impact ratio by group for each requirement, in counts only.',`<a class="btn" href="#/fairness">Public summary</a>`)}
 <div class="filters fair-filters">${fairTabs('Requirement',FAIR_REQS.map(d=>d.n),ri,'fair-req')}${fairTabs('Quarter',FAIR_PERIODS,pi,'fair-period')}</div>
 <section class="sheet">${auditTable(a,{op:true,trend})}<p class="fine">Sample data. Groups come only from voluntary self-identification, stored apart from profiles. Groups with fewer than ${FAIR_MIN} candidates are hidden. Scoring rate: the share rated above the median (${a.median}) for this requirement. Impact ratio: a group’s scoring rate divided by the highest in its group. 0.8 is the ${FOUR_FIFTHS_LABEL}.</p></section>
 <section class="sheet"><h2>Exclude a small category</h2><p class="fine">A category under 2% of this quarter’s data can be left out of the impact ratios with a written justification. Its count stays.</p>${small.length?`<label class="field"><span>Category</span><select class="input" id="fair-excl-cat">${small.map(r=>`<option>${esc(r.cat)}</option>`).join('')}</select></label><label class="field"><span>Justification</span><textarea class="input" id="fair-excl-why" rows="2" maxlength="600"></textarea></label><div id="fair-excl-error" class="error" role="alert"></div><div class="row end">${btn('Exclude with justification','fair-exclude',{id:String(pi)})}</div>`:'<p class="fine">No shown category is under 2% this quarter, or all are already excluded.</p>'}</section>
 <section class="sheet"><h2>Flag for review</h2><label class="field"><span>What looks wrong in ${esc(FAIR_REQS[ri].n)}, ${esc(FAIR_PERIODS[pi])}</span><textarea class="input" id="fair-note" rows="2" maxlength="600"></textarea></label><div id="fair-error" class="error" role="alert"></div><div class="row end">${btn('Flag for review','fair-flag',{id:`${ri}:${pi}`,class:'primary',icon:'info'})}</div>${flags.length?`<div class="co-list">${flags.map(f=>`<div class="co-row"><div><strong>${esc(f.what)}</strong><span>${esc(f.note)}</span></div><time datetime="${f.at}">${prettyTime(f.at)}</time></div>`).join('')}</div>`:''}</section>`;
}
TB.actions['fair-req']=(b,id)=>{S.fairReq=Number(id);render();};
TB.actions['fair-period']=(b,id)=>{S.fairPeriod=Number(id);render();};
TB.actions['fair-flag']=(b,id)=>{const [ri,pi]=String(id).split(':').map(Number);const err=flagFairness(ri,pi,$('#fair-note')?.value);if(err){const e=$('#fair-error');if(e)e.textContent=err;return;}render();toast('Flagged. It’s in the audit log.');};
TB.actions['fair-exclude']=(b,id)=>{const err=excludeCategory(Number(id),$('#fair-excl-cat')?.value,$('#fair-excl-why')?.value);if(err){const e=$('#fair-excl-error');if(e)e.textContent=err;return;}render();toast('Excluded. The justification is in the audit log.');};

/* ---------- 4. records ---------- */
// What Truthboard keeps for employers and for how long. Set by Truthboard, not the company.
// California Civil Rights Council FEHA ADS rules (effective Oct 1, 2025): employment records, including automated-
// decision system data, are kept at least 4 years from the later of the record's creation or the personnel action.
// Truthboard applies 4 years to every hiring record below so one period holds everywhere.
const REC_PERIOD='4 years from the later of creation or the hiring decision';
const RECORDS=[
 ['Assessment inputs','The approved excerpts that were rated, and the job requirements and the version they were rated against.',REC_PERIOD,'California FEHA ADS rules (Civil Rights Council, effective Oct 1, 2025).'],
 ['Assessment outputs','The ratings and the reasons for them: what the evidence shows and the excerpts each rating cites.',REC_PERIOD,'California FEHA ADS rules.'],
 ['Reveal and decision records','Who read or revealed whom, for which job and when, and the decisions and updates recorded.',REC_PERIOD,'California FEHA ADS rules.'],
 ['Notice and alternative-request records','Which notice version a candidate saw, in which state, and every request to be considered without AI ratings or for an accommodation, with its handling.',REC_PERIOD,'California FEHA ADS rules; NYC Local Law 144 notice.'],
 ['Bias audits','Audit results and the aggregate data behind them.','4 years from the audit','NYC Local Law 144 and DCWP rules; California FEHA ADS rules.'],
 ['Self-identification','Candidates’ voluntary answers, stored apart from profiles and never shown to employers. Used only in audit totals.','4 years from creation','Uniform Guidelines record keeping. Counsel to confirm the period.'],
 ['Company audit log','Changes to company settings, roles and approvals.','While the account is open, then 4 years','Operator policy.'],
 ['Candidate profile and evidence','Profile, approved excerpts and sharing choices.','Until the candidate deletes them','Hiring records above then move to the restricted archive.']];
const ARCHIVE_LINE='When a candidate deletes their account, their hiring records leave every product view at once and move to a restricted archive: every access is logged, employers can’t see it, and it’s purged when the 4 years end.';
function recordsTab(){
 return `<div class="sheet"><div class="row between"><h2>Records</h2>${badge('Set by this copy’s operator')}</div><p class="fine">What’s kept about your hiring on Truthboard, and for how long. Read-only.</p><div class="rec-list">${RECORDS.map(([t,d,k,b])=>`<div class="rec-row"><div><strong>${esc(t)}</strong><span>${esc(d)}</span></div><div><b>${esc(k)}</b><small>${esc(b)}</small></div></div>`).join('')}</div>
 <p class="callout">${icon('lock')}<span>${esc(ARCHIVE_LINE)} Counsel to confirm how deletion and the 4-year rule fit together.</span></p></div>`;
}
// The candidate's export says what is kept after deletion.
const exportRetention=()=>({note:'If you delete your account, your profile and evidence leave every product view at once. Some records are kept for a set time, 4 years, because the law requires it.',archive:ARCHIVE_LINE,kept:RECORDS.filter(r=>r[0]!=='Company audit log'&&r[0]!=='Candidate profile and evidence').map(([what,,period])=>({what,period}))});

/* ---------- 5. posting notice (employer side) ---------- */
// NYC Local Law 144: the employer tells candidates the tool is used, the job qualifications and characteristics it
// assesses, and how to ask for an alternative process or accommodation, at least 10 business days before use, on the
// careers site, in the job posting or by mail (timing to verify). Truthboard writes the notice from the job's published
// requirements; the employer posts it. Only for jobs where AI ratings are on.
const fairnessUrl=()=>`${location.origin}${location.pathname}#/fairness`;
const postingNoticeOn=jobId=>{const j=aiJob(jobId);return !!j&&aiRatingsOn(liveOf(j).loc);};
function postingNoticeText(jobId){
 const j=liveOf(aiJob(jobId));if(!j)return '';
 const where=locationLabel(j.loc,j.city),reqs=reqsOf(j);
 return [`${S.company.name} uses Truthboard AI ratings, an automated employment decision tool, for the ${j.jobTitle} role${where?` (${where})`:''}.`,'',
  'What it assesses: work samples you choose and approve, against these job requirements:',...reqs.map(r=>`- ${r.n}: ${r.desc}`),'',
  'How it works: the AI rates your approved excerpts against each requirement above, from 0 to 4. There is no overall score and no one is rejected automatically. A person reads your work and makes every decision.','',
  `Your choices: taking part is optional. You can ask to be considered without AI ratings (an alternative process) or ask for an accommodation at ${inviteUrl(jobId)}, or by replying to this message. You can ask a person to review any rating.`,'',
  `Bias audit summary: ${fairnessUrl()}`,
  'What data is collected, where it comes from and how long it is kept is available on request.'].join('\n');
}
const POSTING_TIMING='Post at least 10 business days before using AI ratings where NYC rules apply (verify).';
function postingNoticeBlock(jobId){
 if(!postingNoticeOn(jobId))return '';
 return `<div class="field posting-notice"><div class="row between"><label for="posting-notice-${esc(jobId)}">Notice for your job posting and invite email</label>${btn('Copy notice','copy-posting-notice',{id:jobId,class:'small'})}</div><textarea class="input invite-msg" id="posting-notice-${esc(jobId)}" rows="8" readonly>${esc(postingNoticeText(jobId))}</textarea><small>${esc(POSTING_TIMING)}</small></div>`;
}
const postingNoticeSheet=jobId=>postingNoticeOn(jobId)?`<div class="sheet"><h2>AI ratings notice</h2><p class="fine">Paste this into the job posting and the invite email. It lists the published requirements.</p>${postingNoticeBlock(jobId)}</div>`:'';
TB.actions['copy-posting-notice']=(b,id)=>copyText(postingNoticeText(id),'Notice copied.');

/* ---------- 6. voluntary self-identification (candidate side) ---------- */
// EEOC / Uniform Guidelines practice and California guidance: a separate, voluntary form, for record keeping and fairness
// audits only, never used in decisions, stored apart from the profile, never shown to decision makers, and no penalty
// for declining. Stored under its own key (S.selfId). This file is the only reader: the form, the candidate's own export
// and the audit totals (section 3). No employer or hiring-manager view reads it.
const SELF_ID_FIELDS=[['sex','Sex',SEX_CATS],['race','Race or ethnicity',RACE_CATS]];
const selfIdForAudit=()=>({sex:SEX_CATS.includes(S.selfId?.sex)?S.selfId.sex:NOT_SAID,race:RACE_CATS.includes(S.selfId?.race)?S.selfId.race:NOT_SAID});
const selfIdExport=()=>S.selfId?{...S.selfId}:null;
function selfIdTab(){
 const v=S.selfId||{};
 return `<form id="selfid-form" class="sheet"><h2>Self-identification</h2><p class="fine">Voluntary, for fairness audits only. Never shown to employers, and no effect on anything.</p>
 <ul class="selfid-facts"><li>It’s for record keeping and fairness audits, not decisions.</li><li>Employers and hiring managers never see it, and it doesn’t change your evidence, ratings, order or who sees you.</li><li>It’s kept apart from your profile and counted only in totals, with small groups hidden.</li><li>“Prefer not to say” is always fine. Declining has no effect.</li></ul>
 ${SELF_ID_FIELDS.map(([k,l,opts])=>`<label class="field"><span>${l} <em>(optional)</em></span><select class="input" name="${k}">${[NOT_SAID,...opts].map(o=>`<option ${(opts.includes(v[k])?v[k]:NOT_SAID)===o?'selected':''}>${esc(o)}</option>`).join('')}</select></label>`).join('')}
 <div class="row end">${S.selfId?btn('Remove my answers','selfid-clear',{class:'ghost'}):''}<button class="btn primary" type="submit">Save</button></div></form>`;
}
TB.forms['selfid-form']=(f,fd)=>{const pick=(k,opts)=>{const x=String(fd.get(k)||'');return opts.includes(x)?x:NOT_SAID;};S.selfId={sex:pick('sex',SEX_CATS),race:pick('race',RACE_CATS),at:dateForHistory()};render();toast('Saved. Used only in fairness totals.');};
TB.actions['selfid-clear']=()=>{delete S.selfId;render();toast('Removed.');};
