// Page enhancements, part 2 (docs/page-enhancements.md, the Medium rows; concepts borrowed from Frappe HR and the
// Frappe desk, no code). Small anchored hooks in the pages they improve, each guarded where it's called:
// - Jobs list: sort by Last updated, Published on or Closes on; the job's recruiter (owner); a "My jobs" view.
//   Never a sort by candidate count or by score.
// - Job editor: a Linked records strip (request, interview kit, invite and referral links, Results) and a hiring team
//   on the job (owner, recruiters, hiring managers). Access is still checked on the server in the product.
// - Job requests: a reminder to the hiring manager when changes were asked for, and the resulting job's live status
//   (Draft, Published, Closed or Filled). Never anything about candidates.
// - Interviews: an optional date and from/to time per round per revealed candidate (a note: the calendar or ATS stays
//   the scheduler), an .ics file built in the browser, interview reminders, and a round status (Planned, Done,
//   Cancelled) with no outcome.
// - Review: an "Evidence changed since you last read" marker and an optional follow; bulk Save, Share with a hiring
//   manager and Add to compare. No bulk reveal, bulk decision or bulk "not moving forward". The neutral order is kept.
// - Hiring manager inbox: an optional "please read by" date on a share, with a reminder naming Candidate #id only.
// - Follow-ups: an assignee on each, an Overdue group, and the due-date reminder goes to the assignee.
// - Invite and sources: each tagged or referral link can be switched off, with an end date that defaults to the job's
//   Closes on. Tallies stay as they are.
// - Admin: the team list gets a role filter, jobs-on count, last active, and pending invites grouped.
// - Operator company review: an assignee, internal operator notes on the record's history, and more filters.
// - Results: a period picker and group by job, location or recruiter. Counts only; small counts are hidden.
// - Candidate: per-sample version history with a wording compare, and Activity filters.
// - Ratings off: each card says how many requirements have cited evidence (coverage only, never a rating).
// Reminders use enhance.js remind(): an in-app item plus an employer-only activity entry. Nothing is sent.
globalThis.TB??={modals:{},actions:{},forms:{}};
JOB_FIELDS.push('owner','publishedOn','closeReason');
Object.assign(JOB_DEFAULTS,{owner:'',publishedOn:'',closeReason:''});
TB.remKinds=Object.assign(TB.remKinds||{},{evidence:{name:'Evidence changed'},readby:{name:'Please read by'}});

/* ---------- shared ---------- */
const e2=()=>{S.e2??={};const x=S.e2;for(const k of ['lastRead','follow','sched','ver','opAssign','opNotes','active','evAt'])x[k]??={};x.bulk??=[];return x;};
const e2Me=()=>viewerMember();
const e2Member=id=>(S.team||[]).find(m=>m.id===id)||null;
const e2Active=()=>(S.team||[]).filter(m=>m.status==='active'&&!m.pending);
const e2AllJobs=m=>(m?.jobIds||['all']).includes('all');
const e2Admin=()=>S.role!=='manager'&&viewerMember()?.role==='Admin';
const e2Ms=iso=>{if(!iso)return NaN;return validDay(iso)?new Date(iso+'T12:00:00').getTime():new Date(iso).getTime();};
const OWNER_ROLES=['Admin','Recruiter'];
const ownerChoices=jobId=>e2Active().filter(m=>OWNER_ROLES.includes(m.role)&&onJob(m,jobId));
// The job's owner: the recruiter it belongs to. Jobs made before owners existed belong to you.
function jobOwnerOf(j){if(!j)return null;return (S.team||[]).find(m=>m.id===j.owner&&m.status==='active')||jobOwner();}

function e2Seed(){
 e2();if(S.e2Seeded)return;S.e2Seeded=true;
 if(S.company?.name!=='Northfield Freight')return;
 const j2=jobRef('j2');if(j2&&!j2.owner&&(S.team||[]).some(m=>m.id==='t2'))j2.owner='t2';
 e2().active.t2??='2026-12-11T15:20:00.000Z';
}
if(typeof ensureEnh==='function'){const e2EnsureRaw=ensureEnh;ensureEnh=function(){e2EnsureRaw();e2Seed();};}
// The first publish (and a publish after reopening) sets Published on.
if(typeof logPublishChanges==='function'){const e2PubRaw=logPublishChanges;logPublishChanges=function(prev){e2PubRaw(prev);if(!prev)S.publishedOn=new Date().toISOString();};}
// Closing keeps its reason on the job, so a request can show Filled.
if(typeof closeCurrentJob==='function'){const e2CloseRaw=closeCurrentJob;closeCurrentJob=function(reason='filled',...rest){const out=e2CloseRaw.call(this,reason,...rest);S.closeReason=CLOSE_REASONS[reason]?reason:'filled';return out;};}
if(typeof reopenCurrentJob==='function'){const e2ReopenRaw=reopenCurrentJob;reopenCurrentJob=function(...a){const out=e2ReopenRaw.apply(this,a);S.closeReason='';return out;};}

/* ---------- jobs list: sort, owner, My jobs ---------- */
const JOB_SORTS=[['updated','Last updated'],['published','Published on'],['closes','Closes on']];
function publishedOnOf(j){
 if(!j||!(j.pub||j.closed))return '';if(j.publishedOn)return j.publishedOn;
 const logged=(S.activity||[]).filter(a=>a.type==='job-change'&&a.jobId===j.id&&a.text==='Published the job').map(a=>a.at).sort().at(-1);
 return logged||(typeof reportFor==='function'?reportFor(j.id)?.publishedAt:'')||'';
}
function jobSortKey(j,by){
 if(by==='published')return e2Ms(publishedOnOf(j));
 if(by==='closes')return j.closed?NaN:e2Ms(j.closesOn);
 return e2Ms(j.closed?j.closedAt:j.updated);
}
// Newest first for Updated and Published on, soonest first for Closes on. Jobs with no date go last, in their order.
function sortJobs(list,by='updated'){
 const dir=by==='closes'?1:-1;
 return list.map((j,i)=>({j,i,k:jobSortKey(j,by)})).sort((a,b)=>{const an=Number.isNaN(a.k),bn=Number.isNaN(b.k);if(an||bn)return an&&bn?a.i-b.i:an?1:-1;return a.k===b.k?a.i-b.i:(a.k-b.k)*dir;}).map(x=>x.j);
}
const myJob=j=>!!e2Me()&&jobOwnerOf(j)?.id===e2Me().id;
if(typeof jobsFiltered==='function'){const e2JfRaw=jobsFiltered;jobsFiltered=function(jobs){const f=jobsF();let out=e2JfRaw(jobs);if(f.mine)out=out.filter(myJob);return sortJobs(out,JOB_SORTS.some(s=>s[0]===f.sort)?f.sort:'updated');};}
function jobsToolbarMore(){
 const f=jobsF(),all=allJobs(),mine=all.filter(myJob).length,sort=JOB_SORTS.some(s=>s[0]===f.sort)?f.sort:'updated';
 return `<div class="tabs" role="group" aria-label="Whose jobs"><button class="${f.mine?'':'active'}" data-act="jobs-mine" data-id="all" aria-pressed="${!f.mine}">Everyone’s<i>${all.length}</i></button><button class="${f.mine?'active':''}" data-act="jobs-mine" data-id="mine" aria-pressed="${!!f.mine}">My jobs<i>${mine}</i></button></div><label class="enh-select"><span class="sr">Sort jobs</span><select id="jobs-sort">${JOB_SORTS.map(([v,l])=>`<option value="${v}" ${sort===v?'selected':''}>Sort: ${l}</option>`).join('')}</select></label>`;
}
if(typeof jobsToolbar==='function'){const e2TbRaw=jobsToolbar;jobsToolbar=function(){return e2TbRaw().replace(/<\/div>$/,jobsToolbarMore()+'</div>');};}
// The recruiter sits on its own line under the meta line for every job, so rows line up however long the meta is.
function jobOwnerLine(j){const o=jobOwnerOf(j);return `<p class="job-owner e2-owner">${o?`Recruiter ${esc(o.name)}`:'No recruiter'}</p>`;}
TB.actions['jobs-mine']=(b,id)=>{jobsF().mine=id==='mine';render();};

/* ---------- job editor: linked records ---------- */
function jobLinksStrip(jobId=S.jobId){
 const j=jobOf(jobId);if(!j)return '';
 const rq=(S.requisitions||[]).find(r=>r.jobId===jobId),kit=typeof kitFor==='function'?kitFor(jobId):[];
 const src=typeof srcFor==='function'?srcFor(jobId):null,links=src?[...src.links,...src.refs]:[],on=links.filter(l=>!srcLinkEnded(l)).length;
 const live=j.pub&&!j.closed,results=j.pub||j.closed;
 const item=(ic,label,value,action='')=>`<li class="e2-link">${icon(ic)}<div><span>${label}</span><strong>${value}</strong></div>${action}</li>`;
 return `<nav class="sheet e2-links" aria-label="Linked records"><ul>${[
  item('file','Job request',rq?`${esc(rq.title)} · ${esc(rq.byName)}`:'Not from a request',rq?btn('Open','e2-open-rq',{id:rq.id,class:'small ghost'}):''),
  item('list','Interview kit',plural(kit.length,'round'),btn(kit.length?'Open':'Set up','e2-scroll',{id:'kit-editor',class:'small ghost'})),
  item('link','Invite and referral links',links.length?`${plural(links.length,'link')} · ${on} on`:'None yet',live?btn('Open','invite-applicants',{class:'small ghost'}):''),
  item('grid','Results',results?esc(jobStatus(j)):'After publishing',results?resultsButton(jobId,'small ghost'):'')].join('')}</ul></nav>`;
}
TB.actions['e2-open-rq']=(b,id)=>{if(!(S.requisitions||[]).some(r=>r.id===id))return;S.rqFilter='all';S.rqSel=id;go('/recruiter/requests');};
TB.actions['e2-scroll']=(b,id)=>{try{document.getElementById?.(id)?.scrollIntoView?.({behavior:'smooth',block:'start'});}catch{}};

/* ---------- job editor: hiring team ---------- */
function setJobOwner(jobId,mid){
 const j=jobRef(jobId),cur=jobOwnerOf(jobOf(jobId));if(!j)return 'Job not found.';
 if(!(e2Admin()||(S.role!=='manager'&&e2Me()?.id===cur?.id)))return 'Only an Admin or the job’s owner can change the owner.';
 const m=ownerChoices(jobId).find(x=>x.id===mid);if(!m)return 'Choose an active Admin or Recruiter on this job.';
 if(cur?.id===m.id){j.owner=m.id;return '';}
 j.owner=m.id;jobLog(jobId,'Changed the job’s owner',cur?.name||'None',m.name);return '';
}
function addToJob(jobId,mid){
 if(!e2Admin())return 'Only an Admin can change who works on a job.';
 const m=e2Active().find(x=>x.id===mid),j=jobOf(jobId);if(!m||!j)return 'Choose an active teammate.';
 if(onJob(m,jobId))return `${m.name} already works on this job.`;
 m.jobIds=[...(m.jobIds||[]).filter(x=>x!=='all'),jobId];
 activity('team',`Gave ${m.name} access to “${j.jobTitle}”`,{jobId,by:meName()});jobLog(jobId,`Added ${m.name} to the hiring team`,'',m.role);return '';
}
function removeFromJob(jobId,mid){
 if(!e2Admin())return 'Only an Admin can change who works on a job.';
 const m=e2Active().find(x=>x.id===mid),j=jobOf(jobId);if(!m||!j)return 'Choose an active teammate.';
 if(e2AllJobs(m))return `${m.name} works on all jobs. Change that in Admin.`;
 if(jobOwnerOf(j)?.id===m.id)return 'Choose another owner first.';
 if(!onJob(m,jobId))return '';
 m.jobIds=(m.jobIds||[]).filter(x=>x!==jobId);
 activity('team',`Removed ${m.name}’s access to “${j.jobTitle}”`,{jobId,by:meName()});jobLog(jobId,`Removed ${m.name} from the hiring team`,m.role,'');return '';
}
function jobTeamSheet(jobId=S.jobId){
 const j=jobOf(jobId);if(!j)return '';
 const owner=jobOwnerOf(j),admin=e2Admin(),mayOwner=(admin||e2Me()?.id===owner?.id)&&S.role!=='manager'&&!j.closed;
 const on=e2Active().filter(m=>onJob(m,jobId)),off=e2Active().filter(m=>!onJob(m,jobId));
 const row=m=>`<li><span><strong>${esc(m.name)}</strong> <small>${esc(m.role)}${m.id===owner?.id?' · Owner':''}</small></span><span class="fine">${e2AllJobs(m)?'All jobs':'This job'}</span>${admin&&!e2AllJobs(m)&&m.id!==owner?.id?btn('Remove','e2-team-remove',{id:`${jobId}|${m.id}`,class:'ghost small'}):''}</li>`;
 const group=(label,list)=>list.length?`<h3 class="sec">${label} <i>${list.length}</i></h3><ul class="e2-team">${list.map(row).join('')}</ul>`:'';
 const ownerCtl=mayOwner?`<label class="field e2-owner-field"><span>Owner</span><select data-e2="job-owner" data-id="${esc(jobId)}">${ownerChoices(jobId).map(m=>`<option value="${esc(m.id)}" ${m.id===owner?.id?'selected':''}>${esc(m.name)} · ${esc(m.role)}</option>`).join('')}</select></label>`:`<p class="fine">Owner: <strong>${esc(owner?.name||'Not set')}</strong></p>`;
 const add=admin&&off.length&&!j.closed?`<form id="e2-team-form" class="e2-team-add"><input type="hidden" name="job" value="${esc(jobId)}"><label class="field"><span>Add to this job</span><select name="member">${off.map(m=>`<option value="${esc(m.id)}">${esc(m.name)} · ${esc(m.role)}</option>`).join('')}</select></label><button class="btn small" type="submit">${icon('plus')}Add</button></form>`:'';
 return `<div class="sheet e2-team-sheet" id="job-team"><div class="row between"><h2>Hiring team</h2><span class="fine">${admin?'Changes job access for each person':'Only an Admin changes access'}</span></div>${ownerCtl}${group('Recruiters',on.filter(m=>!isHM(m)))}${group('Hiring managers',on.filter(isHM))}${add}<div id="e2-team-error" class="error" role="alert"></div></div>`;
}
TB.forms['e2-team-form']=(f,fd)=>{const err=addToJob(String(fd.get('job')||S.jobId),String(fd.get('member')||''));if(err){const e=$('#e2-team-error');if(e)e.textContent=err;return;}render();paintJob();toast('Added to the hiring team.');};
TB.actions['e2-team-remove']=(b,id)=>{const [jobId,mid]=String(id).split('|');const err=removeFromJob(jobId,mid);render();paintJob();toast(err||'Removed from this job.');};

/* ---------- job requests: the job's live status, and the manager's reminder ---------- */
// Job status only: never anything about candidates.
function jobLiveStatus(j){
 if(!j)return null;
 if(j.closed)return j.closeReason==='filled'?{label:'Filled',tone:'ok'}:{label:'Closed',tone:''};
 return j.pub?{label:'Published',tone:'ok'}:{label:'Draft',tone:'warn'};
}
if(typeof rqJobLine==='function'){const e2RqLineRaw=rqJobLine;rqJobLine=function(r,recruiter){const html=e2RqLineRaw(r,recruiter),st=jobLiveStatus(rqJob(r));return html&&st?html.replace('</span></div>',`</span></div>${badge(st.label,st.tone)}`):html;};}
if(typeof rqAgeTag==='function'){const e2RqAgeRaw=rqAgeTag;rqAgeTag=function(r){const st=r.jobId?jobLiveStatus(rqJob(r)):null;return e2RqAgeRaw(r)+(st?`<span class="e2-rq-job">Job: ${esc(st.label)}</span>`:'');};}

/* ---------- interviews: schedule note, .ics, round status ---------- */
const ROUND_STATUS={planned:'Planned',done:'Done',cancelled:'Cancelled'};
const schedKey=(cid,jobId,rid)=>`${jobId}:${cid}:${revealedFor(cid,jobId)?.at||''}:${rid}`;
const schedOf=(cid,jobId,rid)=>e2().sched[schedKey(cid,jobId,rid)]||null;
const validTime=t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(String(t||''));
function schedGuard(cid,jobId,rid){
 if(S.role==='manager'||!viewerMayReveal())return 'Only the recruiter on this job can schedule rounds.';
 if(!revealedFor(cid,jobId))return 'Rounds open after a reveal.';
 if(!kitFor(jobId).some(r=>r.id===rid))return 'Choose a round from this job’s interview kit.';
 return '';
}
// A note for the team, not a booking: the calendar or ATS stays the scheduler. Clearing the date clears the note.
function setRoundSchedule(cid,jobId,rid,{date='',from='',to=''}={}){
 const g=schedGuard(cid,jobId,rid);if(g)return g;
 const rd=kitFor(jobId).find(r=>r.id===rid),k=schedKey(cid,jobId,rid),cur=e2().sched[k];
 if(!date){if(cur){delete e2().sched[k];activity('kit',`Cleared the date for “${rd.name}” with Candidate #${cid}`,{cid,jobId});}return '';}
 if(!validDay(date))return 'Choose a date.';
 if((from&&!validTime(from))||(to&&!validTime(to)))return 'Use a time like 10:00.';
 if(to&&!from)return 'Add a start time first.';
 if(from&&to&&to<=from)return 'The end time must be after the start.';
 e2().sched[k]={date,from,to,status:cur?.status||'planned'};
 activity('kit',`Scheduled “${rd.name}” with Candidate #${cid}`,{cid,jobId,note:`${fmtDay(date)}${from?` · ${from}${to?`–${to}`:''}`:''} · a note for your team; your calendar stays the scheduler`});
 return '';
}
// Planned, Done or Cancelled. Whether it happened, never how it went.
function setRoundStatus(cid,jobId,rid,status){
 const g=schedGuard(cid,jobId,rid);if(g)return g;
 if(!ROUND_STATUS[status])return 'Choose Planned, Done or Cancelled.';
 const rd=kitFor(jobId).find(r=>r.id===rid),k=schedKey(cid,jobId,rid),cur=e2().sched[k]||{date:'',from:'',to:'',status:'planned'};
 if(cur.status===status&&e2().sched[k])return '';
 e2().sched[k]={...cur,status};
 activity('kit',`Marked “${rd.name}” with Candidate #${cid} as ${ROUND_STATUS[status].toLowerCase()}`,{cid,jobId});
 return '';
}
const icsEsc=s=>String(s||'').replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');
const icsStamp=d=>d.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
// Built in the browser from the note. Candidate #id only: never a name, even after a reveal.
function roundIcs(cid,jobId,rid){
 const s=schedOf(cid,jobId,rid),rd=kitFor(jobId).find(r=>r.id===rid),j=jobOf(jobId);if(!s||!validDay(s.date)||!rd||!j)return '';
 const day=s.date.replace(/-/g,''),t=x=>x.replace(':','')+'00';
 const when=s.from?[`DTSTART:${day}T${t(s.from)}`,`DTEND:${day}T${t(s.to||s.from)}`]:[`DTSTART;VALUE=DATE:${day}`];
 const focus=roundFocus(rd,jobId).map(r=>r.n).join(', ');
 return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Truthboard//Interview note//EN','BEGIN:VEVENT',`UID:${rid}-${cid}-${jobId}-${day}@truthboard.local`,`DTSTAMP:${icsStamp(new Date())}`,...when,`SUMMARY:${icsEsc(`${rd.name} · Candidate #${cid}`)}`,`DESCRIPTION:${icsEsc(`${j.jobTitle} at ${S.company.name}. Focus: ${focus||'see the kit'}. Open Truthboard for the kit and suggested questions.`)}`,`STATUS:${s.status==='cancelled'?'CANCELLED':'CONFIRMED'}`,'END:VEVENT','END:VCALENDAR'].join('\r\n');
}
const icsFile=(cid,rid)=>`truthboard-interview-${cid}-${rid}.ics`;
function schedBlock(rd,c,jobId){
 if(!revealedFor(c.id,jobId))return '';
 const s=schedOf(c.id,jobId,rd.id),edit=!schedGuard(c.id,jobId,rd.id),id=`${c.id}|${jobId}|${rd.id}`,st=s?.status||'planned';
 const when=s?.date?`${esc(fmtDay(s.date))}${s.from?` · ${esc(s.from)}${s.to?`–${esc(s.to)}`:''}`:''}`:'No date yet';
 const status=edit?`<div class="tabs e2-round-st" role="group" aria-label="Round status">${Object.entries(ROUND_STATUS).map(([v,l])=>`<button class="${st===v?'active':''}" data-act="e2-round-st" data-id="${id}|${v}" aria-pressed="${st===v}">${l}</button>`).join('')}</div>`:badge(ROUND_STATUS[st]);
 const inputs=edit?`<div class="e2-sched-in" data-id="${id}"><label class="e2-inline"><span>Date</span><input class="input" type="date" name="date" data-e2="sched" value="${esc(s?.date||'')}"></label><label class="e2-inline"><span>From</span><input class="input" type="time" name="from" data-e2="sched" value="${esc(s?.from||'')}"></label><label class="e2-inline"><span>To</span><input class="input" type="time" name="to" data-e2="sched" value="${esc(s?.to||'')}"></label></div>`:'';
 return `<div class="e2-sched"><div class="row between"><span class="fine">${icon('clock')} ${when}</span>${status}</div>${inputs}${s?.date?`<div class="row">${btn('Calendar file (.ics)','e2-ics',{id,class:'small ghost',icon:'file'})}<span class="fine">A note for your team. Your calendar or ATS stays the scheduler.</span></div>`:''}</div>`;
}
if(typeof roundCard==='function'){const e2RoundRaw=roundCard;roundCard=function(rd,c,jobId){const html=e2RoundRaw(rd,c,jobId),at=html.indexOf('<ul class="iv-people">');return at<0?html:html.slice(0,at)+schedBlock(rd,c,jobId)+html.slice(at);};}
TB.actions['e2-round-st']=(b,id)=>{const [cid,jobId,rid,st]=String(id).split('|');const err=setRoundStatus(cid,jobId,rid,st);render();toast(err||`Marked ${ROUND_STATUS[st]?.toLowerCase()}.`);};
TB.actions['e2-ics']=(b,id)=>openModal('e2-ics',id);
TB.modals['e2-ics']=m=>{const [cid,jobId,rid]=String(m.id).split('|'),ics=roundIcs(cid,jobId,rid);if(!ics)return '';return dialog('Calendar file',`<div class="rp-csv"><p>Preview of <strong>${esc(icsFile(cid,rid))}</strong>. It names Candidate #${esc(cid)} only, never a name.</p><pre class="rp-pre" tabindex="0" aria-label="Calendar file">${esc(ics)}</pre><p class="callout">${icon('info')}<span>Made in your browser. Nothing is sent or synced.</span></p></div>`,`${btn('Done','close-modal',{class:'ghost'})}<a class="btn primary" download="${esc(icsFile(cid,rid))}" href="data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}">Save .ics</a>`);};

/* ---------- review: evidence changed since you last read, and follow ---------- */
// Only the candidate's own actions change their evidence (approving, withdrawing, restoring a sample).
const EV_CHANGE_TYPES=['approval','withdrawal','restored'];
function evChangedAt(cid){
 const seed=e2().evAt[cid]||'';if(cid!=='4821')return seed;
 const at=(S.activity||[]).filter(a=>EV_CHANGE_TYPES.includes(a.type)).map(a=>a.at).sort().at(-1)||'';
 return [seed,at].sort().at(-1)||'';
}
const lastReadOf=(cid,jobId=S.jobId,key=readKey(jobId))=>e2().lastRead[key]?.[cid]?.at||enh().reads[key]?.[cid]||'';
const evChangedSinceRead=(cid,jobId=S.jobId)=>{const r=lastReadOf(cid,jobId),c=evChangedAt(cid);return !!r&&!!c&&e2Ms(c)>e2Ms(r);};
// Every open is a read: keep the latest and the one before it, so the profile can say what changed since then.
if(typeof enhNoteRead==='function'){const e2ReadRaw=enhNoteRead;enhNoteRead=function(cid){e2ReadRaw(cid);if(S.role==='manager'||!cid)return;const k=readKey(),x=e2().lastRead;x[k]??={};const prev=lastReadOf(cid);x[k][cid]={at:new Date().toISOString(),prev};};}
const evChangedTag=cid=>S.role==='recruiter'&&evChangedSinceRead(cid)?`<span class="e2-changed">${badge('Evidence changed','live')}</span>`:'';
const following=(cid,jobId=S.jobId)=>!!e2().follow[readKey(jobId)]?.[cid];
function toggleFollow(cid,jobId=S.jobId){
 if(S.role!=='recruiter')return 'Only recruiters can follow a profile.';
 if(!allCandidates().some(c=>c.id===cid))return 'This candidate isn’t available for this job.';
 const k=readKey(jobId),f=e2().follow;f[k]??={};
 if(f[k][cid])delete f[k][cid];else f[k][cid]=new Date().toISOString();
 return '';
}
function detailWatch(c){
 if(S.role!=='recruiter')return '';
 const lr=e2().lastRead[readKey()]?.[c.id],ch=evChangedAt(c.id),since=lr?.prev&&ch&&e2Ms(ch)>e2Ms(lr.prev);
 const on=following(c.id);
 return `<div class="e2-watch">${since?`<span class="fine">${icon('info')}The evidence changed since you last read it on ${esc(prettyTime(lr.prev))}.</span>`:'<span class="fine">Follow to get an in-app note when this evidence changes.</span>'}<button class="btn small ${on?'':'ghost'}" data-act="e2-follow" data-id="${esc(c.id)}" aria-pressed="${on}">${icon(on?'check':'bell')}${on?'Following':'Follow'}</button></div>`;
}
TB.actions['e2-follow']=(b,id)=>{const err=toggleFollow(id);render();toast(err||(following(id)?'Following. You’ll get an in-app note when the evidence changes.':'Stopped following.'));};

/* ---------- review: bulk Save, Share and Add to compare ---------- */
// Only these three. Reveals, decisions and "not moving forward" stay one person at a time.
const BULK_ACTS=[['e2-bulk-save','Save'],['e2-bulk-share','Share with a hiring manager'],['e2-bulk-cmp','Add to compare']];
function bulkSel(){const x=e2();if(x.bulkJob!==S.jobId){x.bulk=[];x.bulkJob=S.jobId;}const ok=new Set(allCandidates().map(c=>c.id));x.bulk=x.bulk.filter(id=>ok.has(id));return x.bulk;}
function bulkToggle(cid){const sel=bulkSel(),i=sel.indexOf(cid);if(i>=0)sel.splice(i,1);else if(allCandidates().some(c=>c.id===cid))sel.push(cid);return sel.length;}
function bulkSave(ids){let n=0;for(const id of ids){if(!allCandidates().some(c=>c.id===id)||S.saved.includes(id))continue;S.saved=[...S.saved,id];enhEvent('saved',id);n++;}return n;}
function bulkShare(ids,to){const out={shared:0,skipped:[]};for(const id of ids){const err=shareCandidate(id,to);if(err)out.skipped.push({id,err});else out.shared++;}return out;}
function bulkCompare(ids){const key=cmpKey(),pool=cmpPool(S.jobId).map(c=>c.id);let added=0,left=0;for(const id of ids){if(cmpIds(key).includes(id))continue;if(cmpToggle(key,id,pool))left++;else added++;}return {added,left};}
function bulkBar(list){
 if(S.role!=='recruiter'||!list.length)return '';
 if(!S.e2BulkOn)return `<div class="e2-bulk">${btn('Select several','e2-bulk',{id:'on',class:'small ghost',icon:'check'})}</div>`;
 const sel=bulkSel().filter(id=>list.some(c=>c.id===id)),n=sel.length,share=viewerMayReveal()&&S.pub&&!S.closed;
 return `<div class="e2-bulk is-on" role="region" aria-label="Selected profiles"><strong>${n} selected</strong><span class="row">${btn('Save','e2-bulk-save',{class:'small',disabled:!n})}${share?btn('Share with a hiring manager','e2-bulk-share',{class:'small',disabled:!n}):''}${btn('Add to compare','e2-bulk-cmp',{class:'small',disabled:!n})}${btn('Done','e2-bulk',{id:'off',class:'small ghost'})}</span><span class="fine">Reveals and decisions stay one person at a time.</span></div>`;
}
const bulkPick=cid=>{if(S.role!=='recruiter'||!S.e2BulkOn)return '';const on=bulkSel().includes(cid);return `<button class="e2-pick ${on?'on':''}" data-act="e2-pick" data-id="${esc(cid)}" aria-pressed="${on}" aria-label="Select #${esc(cid)}">${on?icon('check'):''}</button>`;};
TB.actions['e2-bulk']=(b,id)=>{S.e2BulkOn=id==='on';if(!S.e2BulkOn)e2().bulk=[];render();};
TB.actions['e2-pick']=(b,id)=>{bulkToggle(id);render();};
TB.actions['e2-bulk-save']=()=>{const n=bulkSave(bulkSel());render();toast(n?`${plural(n,'profile')} saved. Identity stays protected.`:'Already saved.');};
TB.actions['e2-bulk-cmp']=()=>{const r=bulkCompare(bulkSel());render();toast(`${plural(r.added,'profile')} added to compare.${r.left?` Compare holds ${COMPARE_MAX}, so ${r.left} didn’t fit.`:''}`,cmpIds(cmpKey()).length>=2?{label:'Open compare',act:'nav',id:'compare'}:undefined);};
TB.actions['e2-bulk-share']=()=>openModal('e2-bulk-share');
TB.modals['e2-bulk-share']=()=>{
 const hms=hmsFor(S.jobId),ids=bulkSel();
 const privacy=`<p class="callout">${icon('shield')}<span>They see the masked evidence only. No name, profile or source links, even for people you revealed.</span></p>`;
 if(!hms.length)return dialog('Share with a hiring manager',`<p>No hiring manager has access to this job yet. Add one from the job’s hiring team.</p>${privacy}`,btn('Close','close-modal',{class:'primary'}));
 return dialog(`Share ${plural(ids.length,'profile')} with a hiring manager`,`<form id="e2-bulk-share-form"><p class="fine">${ids.map(id=>'Candidate #'+esc(id)).join(', ')}</p><fieldset class="field"><legend>Hiring manager</legend><div class="choices">${hms.map((h,i)=>`<label class="choice"><input type="radio" name="to" value="${esc(h.id)}" ${i===0?'checked':''}><span><strong>${esc(h.name)}</strong><small>${esc(h.email||'')}</small></span></label>`).join('')}</div></fieldset>${privacy}<div id="e2-bulk-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Share</button></div></form>`);
};
TB.forms['e2-bulk-share-form']=(f,fd)=>{const r=bulkShare(bulkSel(),String(fd.get('to')||''));if(!r.shared&&r.skipped.length){const e=$('#e2-bulk-error');if(e)e.textContent=r.skipped[0].err;return;}closeModal();render();toast(`Shared ${plural(r.shared,'profile')}.${r.skipped.length?` ${r.skipped.length} skipped (already shared or not available).`:''}`);};

/* ---------- hiring manager: please read by ---------- */
function setShareReadBy(id,iso){
 const sh=shareOf(id);if(!sh)return 'Share not found.';
 if(S.role==='manager'||!viewerMayReveal())return 'Only the recruiter who shares can set a date.';
 if(!iso){if(sh.readBy){sh.readBy='';}return '';}
 if(!validDay(iso))return 'Choose a date.';if(daysUntil(iso)<0)return 'Choose today or a later date.';
 sh.readBy=iso;activity('share',`Asked ${sh.toName} to read Candidate #${sh.cid} by ${fmtDay(iso)}`,{cid:sh.cid,jobId:sh.jobId});return '';
}
const readByField=()=>`<label class="field"><span>Please read by <em>(optional)</em></span><input class="input" type="date" name="readBy" min="${isoDay()}"><small>They get an in-app reminder the day before. It names Candidate #id only.</small></label>`;
if(TB.modals['share-hm']){const e2ShareRaw=TB.modals['share-hm'];TB.modals['share-hm']=m=>{const html=e2ShareRaw(m);return html.includes('<div id="share-error"')?html.replace('<div id="share-error"',readByField()+'<div id="share-error"'):html;};}
if(TB.forms['share-form']){const e2ShareForm=TB.forms['share-form'];TB.forms['share-form']=(f,fd)=>{const before=(S.shares||[]).length,iso=String(fd.get('readBy')||'');if(iso&&(!validDay(iso)||daysUntil(iso)<0)){const e=$('#share-error');if(e)e.textContent='Choose today or a later date to read by.';return;}e2ShareForm(f,fd);if(iso&&(S.shares||[]).length>before)setShareReadBy(S.shares[0].id,iso);};}
function readByTag(sh){
 if(!validDay(sh.readBy))return '';const d=daysUntil(sh.readBy),seen=!!enh().mSeen[sh.id];
 return `<span class="e2-readby ${!seen&&d<0?'is-late':''}">Requested ${esc(fmtDay(isoDay(new Date(sh.at))))} · read by ${esc(fmtDay(sh.readBy))}</span>`;
}
if(typeof inboxList==='function'){const e2InboxRaw=inboxList;inboxList=function(items,row){return e2InboxRaw(items,s=>{const html=row(s),tag=readByTag(s);return tag?html.replace(/<\/span><\/span><\/button>/,`</span>${tag}</span></button>`):html;});};}

/* ---------- follow-ups: assignee, overdue group ---------- */
const decisionOf=(jobId,cid)=>jobId===S.jobId?S.decisions?.[cid]:S.jobs?.[jobId]?.decisions?.[cid];
function fuAssignee(jobId,cid,d=decisionOf(jobId,cid)){return d?.assignee?altAssignees().find(m=>m.id===d.assignee)||null:null;}
function setFollowAssignee(jobId,cid,mid){
 if(S.role==='manager'||!viewerMayReveal())return 'Only an Admin or Recruiter can assign a follow-up.';
 const d=decisionOf(jobId,cid);if(!d||!['contact','hold'].includes(d.choice)||d.followUpDone)return 'That follow-up wasn’t found.';
 const m=mid?altAssignees().find(x=>x.id===mid):null;if(mid&&!m)return 'Choose an active Admin or Recruiter.';
 if((d.assignee||'')===(mid||''))return '';
 const was=fuAssignee(jobId,cid,d)?.name||'Unassigned';d.assignee=m?.id||'';
 activity('follow-up',`Assigned the follow-up for Candidate #${cid} to ${m?.name||'no one'}`,{cid,jobId,jobTitle:jobOf(jobId)?.jobTitle||'',note:`${was} → ${m?.name||'Unassigned'}`});
 return '';
}
const fuGroupOf=x=>!validDay(x.dueAt)?'none':daysUntil(x.dueAt)<0?'overdue':'upcoming';
const FU_GROUPS=[['overdue','Overdue'],['upcoming','Due'],['none','No date set']];
function followQueue(list){
 const row=x=>{const d=decisionOf(x.jobId,x.id),a=fuAssignee(x.jobId,x.id,d),over=fuGroupOf(x)==='overdue';return `<div class="co-row"><div><strong>Candidate #${esc(x.id)} · ${x.choice==='hold'?'Hold':'Contact'}</strong><span>${esc(x.jobTitle)} · ${validDay(x.dueAt)?`Due ${esc(fmtDay(x.dueAt))}`:'No date set'} ${over?badge('Overdue','warn','clock'):''}</span><label class="e2-inline"><span>Assignee</span><select data-e2="fu-assign" data-id="${esc(x.jobId)}|${esc(x.id)}"><option value="">Unassigned</option>${altAssignees().map(m=>`<option value="${esc(m.id)}" ${a?.id===m.id?'selected':''}>${esc(m.name)}</option>`).join('')}</select></label></div><button class="btn small" data-act="followup-complete" data-id="${esc(x.id)}" data-job="${esc(x.jobId)}">Complete</button></div>`;};
 const groups=FU_GROUPS.map(([g,l])=>[l,list.filter(x=>fuGroupOf(x)===g)]).filter(([,l])=>l.length);
 return `<section class="sheet follow-up-queue"><h2>Follow-ups</h2>${groups.length?groups.map(([l,xs])=>`<h3 class="enh-group-h">${l}<i>${xs.length}</i></h3>${xs.map(row).join('')}`).join(''):'<p class="fine">No follow-ups waiting.</p>'}</section>`;
}

/* ---------- invite and referral links: switch off, end date ---------- */
const srcLinkEnded=l=>!!l&&(!!l.off||(validDay(l.endsOn)&&daysUntil(l.endsOn)<0));
const srcLinkOf=(jobId,tag)=>{const rec=srcFor(jobId);return tag.startsWith('r-')?rec.refs.find(r=>r.code===tag)||null:rec.links.find(l=>l.tag===tag)||null;};
function srcLinkMay(l){if(S.role==='manager')return false;return viewerMayReveal()||(l&&l.member&&l.member===srcMe());}
function setSrcLinkOff(jobId,tag,off){
 if(!tag)return 'The main invite link closes with the job.';
 const l=srcLinkOf(jobId,tag);if(!l)return 'Link not found.';if(!srcLinkMay(l))return 'Only a recruiter on this job can switch links off.';
 off=!!off;if(!!l.off===off)return '';l.off=off;
 activity('job',`${off?'Switched off':'Switched on'} ${tag.startsWith('r-')?'a referral link':`the ${SRC_KINDS[l.kind]?.toLowerCase()||'tagged'} link`} for “${jobOf(jobId)?.jobTitle||''}”`,{jobId});return '';
}
function setSrcLinkEnd(jobId,tag,iso){
 if(!tag)return 'The main invite link closes with the job.';
 const l=srcLinkOf(jobId,tag);if(!l)return 'Link not found.';if(!srcLinkMay(l))return 'Only a recruiter on this job can change links.';
 if(iso&&!validDay(iso))return 'Choose a date.';if(iso&&daysUntil(iso)<0)return 'Choose today or a later date.';
 l.endsOn=iso||'';return '';
}
// A switched-off or ended link opens "This invite isn't active". Its tallies stay as they are.
if(typeof jobForInvite==='function'){const e2InvRaw=jobForInvite;jobForInvite=function(code){const {tag}=srcParse(code);if(tag&&srcLinkEnded(srcTally(code)))return null;return e2InvRaw(code);};}
if(typeof srcNoteOpen==='function'){const e2OpenRaw=srcNoteOpen;srcNoteOpen=function(code){const {tag}=srcParse(code);if(tag&&srcLinkEnded(srcTally(code)))return;return e2OpenRaw(code);};}
// New links end with the job by default: the job's Closes on date, if it has one.
const defaultEnd=jobId=>{const j=jobRef(jobId);return validDay(j?.closesOn)?j.closesOn:'';};
if(TB.forms['src-add-form']){const e2SrcAddRaw=TB.forms['src-add-form'];TB.forms['src-add-form']=(f,fd)=>{const rec=srcFor(S.jobId),n=rec.links.length;e2SrcAddRaw(f,fd);if(rec.links.length>n)rec.links.at(-1).endsOn??=defaultEnd(S.jobId);};}
if(TB.actions['ref-get']){const e2RefRaw=TB.actions['ref-get'];TB.actions['ref-get']=(...a)=>{const rec=srcFor(S.jobId),n=rec.refs.length;e2RefRaw(...a);if(rec.refs.length>n)rec.refs.at(-1).endsOn??=defaultEnd(S.jobId);};}
function linkCtl(jobId,l,tag){
 const ended=srcLinkEnded(l),may=srcLinkMay(l),id=`${jobId}|${tag}`;
 return `<div class="e2-link-ctl">${l.off?badge('Switched off'):ended?badge('Ended'):badge('On','ok')}${may?`<label class="e2-inline"><span>Ends</span><input class="input" type="date" data-e2="link-end" data-id="${esc(id)}" value="${esc(l.endsOn||'')}"></label>${btn(l.off?'Switch on':'Switch off','e2-link-toggle',{id,class:'small ghost'})}`:l.endsOn?`<span class="fine">Ends ${esc(fmtDay(l.endsOn))}</span>`:''}</div>`;
}
// Referral links are listed by who made them, never with their own counts (referral totals stay pooled).
if(typeof srcLinksBlock==='function'){const e2LinksRaw=srcLinksBlock;srcLinksBlock=function(jobId){
 const html=e2LinksRaw(jobId),rec=srcFor(jobId),parts=html.split('<li class="src-item">');
 for(let i=1;i<parts.length;i++){const l=rec.links[i-1];if(l?.tag)parts[i]=parts[i].replace('</li>',linkCtl(jobId,l,l.tag)+'</li>');}
 const refs=rec.refs.length?`<h4 class="e2-ref-h">Referral links</h4><ul class="src-list">${rec.refs.map(r=>`<li class="src-item"><div class="src-item-head"><strong>Referral link · ${esc(e2Member(r.member)?.name||'A teammate')}</strong><small>Counts are pooled with the team’s referrals.</small></div>${linkCtl(jobId,r,r.code)}</li>`).join('')}</ul>`:'';
 return parts.join('<li class="src-item">').replace('</ul>','</ul>'+refs);
};}
TB.actions['e2-link-toggle']=(b,id)=>{const [jobId,tag]=String(id).split('|');const l=srcLinkOf(jobId,tag),err=setSrcLinkOff(jobId,tag,!l?.off);render();paintModal();toast(err||(l?.off?'Switched off. It now opens “This invite isn’t active”.':'Switched on.'));};

/* ---------- Admin: team list ---------- */
const TEAM_ROLES=[['all','Everyone'],['Admin','Admins'],['Recruiter','Recruiters'],[HM_ROLE,'Hiring managers']];
const jobsOnCount=m=>e2AllJobs(m)?allJobs().length:(m.jobIds||[]).filter(id=>allJobs().some(j=>j.id===id)).length;
function lastActiveOf(m){
 if(m.you)return 'Active now';
 const logged=(S.activity||[]).filter(a=>a.by===m.name||a.byName===m.name||a.by===m.id).map(a=>a.at);
 const hist=(S.requisitions||[]).flatMap(r=>(r.history||[]).filter(h=>h.by===m.id).map(h=>h.at));
 const at=[e2().active[m.id],...logged,...hist].filter(Boolean).sort().at(-1);
 return at?`Last active ${fmtDay(isoDay(new Date(at)))}`:'Not active yet';
}
function teamPanelEnh(team){
 const f=TEAM_ROLES.some(t=>t[0]===S.teamRole)?S.teamRole:'all',pend=m=>m.status==='invited'||m.pending;
 const active=team.filter(m=>!pend(m)),pending=team.filter(pend),shown=active.filter(m=>f==='all'||m.role===f);
 const tabs=`<div class="tabs" role="group" aria-label="Role">${TEAM_ROLES.map(([id,l])=>`<button class="${f===id?'active':''}" data-act="e2-team-role" data-id="${esc(id)}" aria-pressed="${f===id}">${l}<i>${active.filter(m=>id==='all'||m.role===id).length}</i></button>`).join('')}</div>`;
 const row=m=>`<article class="team-member"><div class="co-row"><div><strong>${esc(m.name)}${m.you?' (you)':''}</strong><span>${esc(m.email||'No email')}</span></div>${badge(m.role||'Recruiter')}${m.you?'':btn('Remove','remove-member',{id:m.id,class:'ghost small'})}</div><p class="fine team-scope">${plural(jobsOnCount(m),'job')}${e2AllJobs(m)?' (all jobs)':''} · ${esc(lastActiveOf(m))}</p></article>`;
 const prow=m=>`<article class="team-member"><div class="co-row"><div><strong>${esc(m.name)}</strong><span>${esc(m.email||'No email')}</span></div>${badge(m.role||'Recruiter')}${btn('Cancel invite','cancel-invite',{id:m.id,class:'ghost small'})}</div><p class="fine team-scope">${plural(jobsOnCount(m),'job')} · Invited${m.invitedAt?` ${esc(fmtDay(isoDay(new Date(m.invitedAt))))}`:''}</p>${btn('Accept invitation','accept-invite',{id:m.id,class:'small'})}</article>`;
 return `<div class="sheet team-sheet"><div class="row between"><div><h2>Team</h2><p class="fine">Roles, job access and who’s active.</p></div>${btn('Invite teammate','invite',{icon:'plus'})}</div>${tabs}<div class="co-list">${shown.map(row).join('')||'<p class="fine">No one with this role.</p>'}</div>${pending.length?`<h3 class="enh-group-h e2-pending-h">Pending invites<i>${pending.length}</i></h3><div class="co-list">${pending.map(prow).join('')}</div>`:''}</div>`;
}
TB.actions['e2-team-role']=(b,id)=>{S.teamRole=TEAM_ROLES.some(t=>t[0]===id)?id:'all';render();};

/* ---------- operator company review: assignee, internal notes, filters ---------- */
// Demo operator staff. Operators still never see candidate data; notes stay with operators.
const OP_STAFF=[{id:'op1',name:'Alex Kim',you:true},{id:'op2',name:'Jamie Ortiz'}];
const OP_TABS=[['queue','Needs review','unreviewed'],['needs-info','Needs info','needs-info'],['suspended','Suspended','suspended'],['mine','Assigned to me',''],['all','All companies','']];
const opMe=()=>OP_STAFF.find(o=>o.you);
const opAssigneeOf=c=>OP_STAFF.find(o=>o.id===e2().opAssign[c.id])||null;
function opMatchE2(c,f){
 if(f==='all')return true;if(f==='mine')return opAssigneeOf(c)?.id===opMe().id;
 const t=OP_TABS.find(x=>x[0]===f);return c.status===(t?.[2]||'unreviewed');
}
function opTabsE2(all){
 const f=OP_TABS.some(t=>t[0]===S.opFilter)?S.opFilter:'queue';
 return `<div class="tabs" role="group" aria-label="Filter">${OP_TABS.map(([id,l])=>`<button class="${f===id?'active':''}" data-act="op-filter" data-id="${id}" aria-pressed="${f===id}">${l}<i>${all.filter(c=>opMatchE2(c,id)).length}</i></button>`).join('')}</div>`;
}
const opCardE2=c=>{const a=opAssigneeOf(c);return a?`<p class="fine e2-op-who">Assigned to ${esc(a.name)}</p>`:'';};
function setOpAssignee(coId,opId){
 if(S.role!=='operator')return 'Only operators assign company reviews.';
 const c=opCompanies().find(x=>x.id===coId);if(!c)return 'Company not found.';
 const o=opId?OP_STAFF.find(x=>x.id===opId):null;if(opId&&!o)return 'Choose an operator.';
 if((e2().opAssign[coId]||'')===(opId||''))return '';
 if(o)e2().opAssign[coId]=o.id;else delete e2().opAssign[coId];
 S.opLog.unshift({at:new Date().toISOString(),action:o?'Assigned':'Unassigned',company:c.name,note:o?`To ${o.name}`:'No one is assigned',internal:true});return '';
}
const OP_NOTE_MAX=500;
function addOpNote(coId,text){
 if(S.role!=='operator')return 'Only operators add internal notes.';
 const c=opCompanies().find(x=>x.id===coId);if(!c)return 'Company not found.';
 const t=String(text||'').trim();if(!t)return 'Write a note first.';if(t.length>OP_NOTE_MAX)return `Keep it to ${OP_NOTE_MAX} characters.`;
 const at=new Date().toISOString();(e2().opNotes[coId]??=[]).push({at,by:opMe().name,text:t});
 S.opLog.unshift({at,action:'Internal note',company:c.name,note:t,internal:true});return '';
}
function opDetailE2(c){
 const a=opAssigneeOf(c),hist=(S.opLog||[]).filter(x=>x.company===c.name).slice().sort((x,y)=>new Date(y.at)-new Date(x.at));
 return `<section class="e2-op"><h3 class="sec">Assignee</h3><label class="e2-inline"><span class="sr">Assignee</span><select data-e2="op-assign" data-id="${esc(c.id)}"><option value="">Unassigned</option>${OP_STAFF.map(o=>`<option value="${o.id}" ${a?.id===o.id?'selected':''}>${esc(o.name)}${o.you?' (you)':''}</option>`).join('')}</select></label>
 <h3 class="sec">Record history</h3><p class="fine">Internal to operators. The company never sees these notes.</p>${hist.length?`<div class="timeline">${hist.map(x=>`<article class="tl"><span class="tl-ico">${icon(x.action==='Internal note'?'edit':x.action==='Assigned'||x.action==='Unassigned'?'user':'check')}</span><div><h3>${esc(x.action)}</h3><p>${esc(x.note||'No note.')}</p></div><time datetime="${esc(x.at)}">${prettyTime(x.at)}</time></article>`).join('')}</div>`:'<p class="fine">Nothing yet.</p>'}
 <form id="e2-op-note-form" class="e2-op-note"><input type="hidden" name="company" value="${esc(c.id)}"><label class="field"><span>Internal note</span><textarea class="input" name="note" rows="2" maxlength="${OP_NOTE_MAX}" placeholder="e.g. Called the registered number; waiting on a reply."></textarea></label><div id="e2-op-error" class="error" role="alert"></div><div class="row end"><button class="btn small" type="submit">Add note</button></div></form></section>`;
}
TB.forms['e2-op-note-form']=(f,fd)=>{const err=addOpNote(String(fd.get('company')||''),fd.get('note'));if(err){const e=$('#e2-op-error');if(e)e.textContent=err;return;}render();toast('Note added. Only operators see it.');};

/* ---------- Results: period and group by ---------- */
const RP_RANGES=[['month','This month'],['last','Last month'],['90','Last 90 days'],['year','This year'],['custom','Custom dates']];
const RP_GROUPS=[['job','Job'],['location','Location'],['recruiter','Recruiter']];
const RP_KEYS=[['reads','Read'],['reveals','Reveals'],['decisions','Decisions'],['updates','Updates']];
const rpF=()=>S.rpF??={range:'month',group:'job',from:'',to:''};
function rpPeriod(f=rpF(),now=new Date()){
 const y=now.getFullYear(),m=now.getMonth(),start=new Date(y,m,now.getDate());
 if(f.range==='last')return {from:new Date(y,m-1,1),to:new Date(y,m,1),label:monthName(new Date(y,m-1,1))};
 if(f.range==='90'){const from=new Date(start);from.setDate(from.getDate()-89);return {from,to:new Date(start.getTime()+864e5),label:'Last 90 days'};}
 if(f.range==='year')return {from:new Date(y,0,1),to:new Date(y+1,0,1),label:String(y)};
 if(f.range==='custom'&&validDay(f.from)&&validDay(f.to)&&f.from<=f.to)return {from:new Date(f.from+'T00:00:00'),to:new Date(new Date(f.to+'T00:00:00').getTime()+864e5),label:`${fmtDay(f.from)} to ${fmtDay(f.to)}`};
 return {from:new Date(y,m,1),to:new Date(y,m+1,1),label:monthName(now)};
}
const inPeriod=(iso,p)=>{if(!iso)return false;const t=new Date(iso).getTime();return t>=p.from.getTime()&&t<p.to.getTime();};
// Job, location (state) or recruiter (the job's owner). Never a candidate attribute, and never source per person.
const rpGroupOf=(j,g)=>g==='location'?(LOCS[j.loc]?.state||'Unknown'):g==='recruiter'?(jobOwnerOf(j)?.name||'No owner'):j.jobTitle;
// The same rule as Sources: a count under SRC_MIN is hidden, and if only one cell in a column is hidden, the next
// smallest is hidden too (or the total, if there is none) so the hidden one can't be worked out.
function rpHide(rows,tot){
 const min=typeof SRC_MIN==='number'?SRC_MIN:3;tot.hide={};
 for(const [k] of RP_KEYS){
  rows.forEach(r=>{r.hide??={};r.hide[k]=r[k]>0&&r[k]<min;});
  if(rows.filter(r=>r.hide[k]).length===1){const next=rows.filter(r=>!r.hide[k]&&r[k]>0).sort((a,b)=>a[k]-b[k])[0];if(next)next.hide[k]=true;else if(rows.length>1)tot.hide[k]=true;}
 }
}
function rpGrouped(f=rpF(),now=new Date()){
 const p=rpPeriod(f,now),map=new Map();
 for(const j of allJobs().filter(j=>j.pub||j.closed||reportFor(j.id)?.publishedAt)){
  const m=jobResults(j),k=rpGroupOf(j,f.group);if(!map.has(k))map.set(k,{label:k,jobs:0,reads:0,reveals:0,decisions:0,updates:0});
  const g=map.get(k);g.jobs++;for(const [key] of RP_KEYS)g[key]+=m[key].filter(x=>inPeriod(x,p)).length;
 }
 const rows=[...map.values()].sort((a,b)=>a.label.localeCompare(b.label)),tot=Object.fromEntries(RP_KEYS.map(([k])=>[k,rows.reduce((n,r)=>n+r[k],0)]));
 rpHide(rows,tot);return {period:p,rows,tot};
}
const rpCell=(v,hide)=>hide?'<span class="src-hidden" title="Fewer than 3">–</span><span class="sr">hidden, fewer than 3</span>':String(v);
function rpControls(){
 const f=rpF(),sel=(id,label,opts,v,fmt=l=>l)=>`<label class="enh-select"><span class="sr">${label}</span><select id="${id}">${opts.map(([o,l])=>`<option value="${o}" ${v===o?'selected':''}>${esc(fmt(l))}</option>`).join('')}</select></label>`;
 const custom=f.range==='custom'?`<label class="e2-inline"><span>From</span><input class="input" type="date" id="e2-rp-from" value="${esc(f.from)}"></label><label class="e2-inline"><span>To</span><input class="input" type="date" id="e2-rp-to" value="${esc(f.to)}"></label>${validDay(f.from)&&validDay(f.to)&&f.from<=f.to?'':'<span class="fine">Pick both dates. Showing this month.</span>'}`:'';
 return `<div class="filters enh-toolbar e2-rp-ctl">${sel('e2-rp-range','Period',RP_RANGES,f.range)}${custom}${sel('e2-rp-group','Group by',RP_GROUPS,f.group,l=>`Group by ${l.toLowerCase()}`)}</div>`;
}
function rpGroupedBody(g,f){
 const head=RP_GROUPS.find(x=>x[0]===f.group)?.[1]||'Job';
 return `<div class="plan-stats rp-tiles">${[['reads','Profiles read'],['reveals','Reveals'],['decisions','Decisions recorded'],['updates','Candidate updates sent']].map(([k,l])=>`<div><b>${g.tot.hide[k]?'–':g.tot[k]}</b><span>${l}</span></div>`).join('')}</div>
 ${g.rows.length?`<table class="rp-table e2-rp-table"><caption class="sr">Results by ${esc(head.toLowerCase())}, ${esc(g.period.label)}</caption><thead><tr><th scope="col">${esc(head)}</th>${RP_KEYS.map(([,l])=>`<th scope="col">${l}</th>`).join('')}</tr></thead><tbody>${g.rows.map(r=>`<tr><th scope="row">${esc(r.label)}<small>${plural(r.jobs,'job')}</small></th>${RP_KEYS.map(([k])=>`<td>${rpCell(r[k],r.hide[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`:'<p class="fine">No published jobs yet.</p>'}
 <p class="fine">– Hidden where fewer than 3, so a number can’t point to one person. Invite totals aren’t dated, so they aren’t split by period.</p>`;
}
if(typeof resultsSummarySheet==='function'){const e2RpRaw=resultsSummarySheet;resultsSummarySheet=function(){
 const html=e2RpRaw();if(!html)return html;const f=rpF();
 if(f.range==='month'&&f.group==='job')return html.replace('<div class="plan-stats rp-tiles">',rpControls()+'<div class="plan-stats rp-tiles">');
 const g=rpGrouped(f);
 return `<div class="sheet rp-company"><div class="row between"><div><h2>Results</h2><p class="fine">${esc(g.period.label)} · by ${esc((RP_GROUPS.find(x=>x[0]===f.group)?.[1]||'Job').toLowerCase())} · counts only.</p></div><div class="row">${btn('Download summary','report-csv',{id:'company',class:'small',icon:'file'})}</div></div>${rpControls()}${rpGroupedBody(g,f)}<details class="rp-not-inline"><summary>What this report doesn’t show</summary><ul>${DOESNT_SHOW.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></details></div>`;
};}

// Download summary follows the period and group-by on screen. The default (this month, by job) keeps the original
// export's rows; any other choice exports the grouped table. Both hide small counts ("–" where fewer than 3).
// For the default export (report.js reportRows): which of this month's per-job counts and totals to hide.
function rpHideCounts(c){
 const rows=c.rows.map(r=>({...r})),tot=Object.fromEntries(RP_KEYS.map(([k])=>[k,c[k]]));rpHide(rows,tot);
 return {tot:tot.hide,rows:rows.map(r=>r.hide)};
}
const rpDefault=(f=rpF())=>f.range==='month'&&f.group==='job';
function rpCsvRows(f=rpF(),now=new Date()){
 const g=rpGrouped(f,now),head=RP_GROUPS.find(x=>x[0]===f.group)?.[1]||'Job',c=companyResults(now),v=(n,h)=>h?'–':n;
 return [['Section','Metric','Value','Note'],['Company','Name',S.company.name,''],['Company','Period',g.period.label,''],['Company','Group by',head,'Counts only'],
  ...[['reads','Profiles read'],['reveals','Reveals'],['decisions','Decisions recorded'],['updates','Candidate updates sent']].map(([k,l])=>['Total',l,v(g.tot[k],g.tot.hide[k]),g.tot.hide[k]?'Hidden: would reveal a count under 3':'']),
  ...g.rows.flatMap(r=>[['reads','Profiles read'],['reveals','Reveals'],['decisions','Decisions recorded'],['updates','Candidate updates sent']].map(([k,l],i)=>[`${head}: ${r.label}`,l,v(r[k],r.hide[k]),r.hide[k]?'Hidden: fewer than 3':i===0?plural(r.jobs,'job'):''])),
  ['Invites to date','Opened the link',c.opened,'Totals only, not split by period'],['Invites to date','Started',c.started,'Totals only, not split by period'],['Invites to date','Shared work',c.shared,'Totals only, not split by period']];
}
if(typeof reportRows==='function'){const e2RrRaw=reportRows;reportRows=function(scope){return scope==='company'&&!rpDefault()?rpCsvRows():e2RrRaw(scope);};}
if(typeof reportFile==='function'){const e2RfRaw=reportFile;reportFile=function(scope){if(scope!=='company'||rpDefault())return e2RfRaw(scope);const f=rpF(),p=rpPeriod(f),d=x=>`${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`,to=new Date(p.to.getTime()-864e5);return `truthboard-company-summary-${d(p.from)}-to-${d(to)}-by-${f.group}.csv`;};}

/* ---------- candidate: version history per sample ---------- */
// The candidate's own record of what was shared and when. Never shown on any employer page.
const VER_EVENTS={added:'Added',edited:'Edited',approved:'Approved',withdrawn:'Withdrawn'};
function sampleVerSeed(r){const l=e2().ver[r.id]??=[];if(!l.length&&r.text)l.push({ver:r.ver,title:r.title,text:r.text,event:r.state==='approved'?'approved':'added',at:''});return l;}
function sampleVerLog(r,event){
 if(!r||!VER_EVENTS[event])return;const l=sampleVerSeed(r),last=l.at(-1);
 if(last&&last.event===event&&last.ver===r.ver&&last.text===r.text)return;
 l.push({ver:r.ver,title:r.title,text:r.text,event,at:new Date().toISOString()});
}
const verList=r=>{const l=e2().ver[r.id];return l?.length?l:r.text?[{ver:r.ver,title:r.title,text:r.text,event:r.state==='approved'?'approved':'added',at:''}]:[];};
const verButton=r=>r.text&&(verList(r).length>1||r.ver>1)?btn('Versions','e2-versions',{id:r.id,class:'small ghost',icon:'clock'}):'';
// Word-level compare: what was removed and what was added. Falls back to whole texts for very long excerpts.
function wordDiff(a,b){
 const A=String(a||'').split(/(\s+)/).filter(Boolean),B=String(b||'').split(/(\s+)/).filter(Boolean),n=A.length,m=B.length;
 if(n*m>250000)return [{t:'del',s:A.join('')},{t:'ins',s:B.join('')}];
 const dp=Array.from({length:n+1},()=>new Uint16Array(m+1));
 for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)dp[i][j]=A[i]===B[j]?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1]);
 const out=[],push=(t,s)=>{const x=out.at(-1);if(x&&x.t===t)x.s+=s;else out.push({t,s});};
 let i=0,j=0;while(i<n&&j<m){if(A[i]===B[j]){push('eq',A[i]);i++;j++;}else if(dp[i+1][j]>=dp[i][j+1])push('del',A[i++]);else push('ins',B[j++]);}
 while(i<n)push('del',A[i++]);while(j<m)push('ins',B[j++]);return out;
}
const diffHtml=parts=>parts.map(p=>p.t==='eq'?esc(p.s):p.t==='del'?`<del>${esc(p.s)}</del>`:`<ins>${esc(p.s)}</ins>`).join('');
function versionsBody(r){
 const l=verList(r),vers=[...new Map(l.map(x=>[x.ver,x])).values()];
 const pair=S.e2VerPair?.rid===r.id?S.e2VerPair:null,b=vers.find(v=>v.ver===pair?.b)||vers.at(-1),a=vers.find(v=>v.ver===pair?.a)||vers.at(-2);
 const pick=(side,cur)=>`<label class="e2-inline"><span>${side==='a'?'Earlier':'Later'}</span><select data-e2="ver-${side}" data-id="${esc(r.id)}">${vers.map(v=>`<option value="${v.ver}" ${v.ver===cur?.ver?'selected':''}>Version ${v.ver}</option>`).join('')}</select></label>`;
 return `<ol class="e2-ver">${l.map(x=>`<li><strong>v${x.ver} · ${VER_EVENTS[x.event]}</strong><span class="fine">${x.at?esc(prettyTime(x.at)):'Before history was kept'}</span></li>`).join('')}</ol>${a&&b&&a!==b?`<h3 class="sec">Compare the wording</h3><div class="row">${pick('a',a)}${pick('b',b)}</div><p class="e2-diff">${diffHtml(wordDiff(a.text,b.text))}</p><p class="fine"><del>Struck</del> was in version ${a.ver}; <ins>underlined</ins> is in version ${b.ver}.</p>`:'<p class="fine">Only one version so far.</p>'}`;
}
TB.actions['e2-versions']=(b,id)=>openModal('e2-versions',id);
TB.modals['e2-versions']=m=>{const r=S.receipts.find(x=>x.id===m.id);if(!r)return '';return dialog(`Versions of “${esc(r.title)}”`,`<p class="fine">What you shared and when. Recruiters only ever see the version you approved.</p><div id="e2-ver-body">${versionsBody(r)}</div>`,btn('Done','close-modal',{class:'primary'}));};

/* ---------- candidate: activity filters ---------- */
const CAND_ACT=[['all','All'],['evidence','Evidence'],['reveals','Reveals'],['updates','Updates'],['notices','Notices']];
const CAND_ACT_TYPES={evidence:['added','processed','approval','edit','withdrawal','archive','restored','verified','github','explain','share-link'],reveals:['reveal','view','access-ended'],updates:['status-update','invite-share']};
const candActKind=a=>Object.keys(CAND_ACT_TYPES).find(k=>CAND_ACT_TYPES[k].includes(a.type))||'notices';
const candActF=()=>CAND_ACT.some(x=>x[0]===S.candActF)?S.candActF:'all';
const candActFilter=logs=>{const f=candActF();return f==='all'?logs:logs.filter(a=>candActKind(a)===f);};
const candActTabs=logs=>`<div class="filters"><div class="tabs" role="group" aria-label="Show">${CAND_ACT.map(([id,l])=>`<button class="${candActF()===id?'active':''}" data-act="e2-cand-act" data-id="${id}" aria-pressed="${candActF()===id}">${l}<i>${id==='all'?logs.length:logs.filter(a=>candActKind(a)===id).length}</i></button>`).join('')}</div></div>`;
TB.actions['e2-cand-act']=(b,id)=>{S.candActF=CAND_ACT.some(x=>x[0]===id)?id:'all';render();};

/* ---------- ratings off: a per-candidate coverage line ---------- */
// How many of the job's requirements have a cited excerpt. Coverage only: never a rating, and it changes no order.
function evCoverageLine(c,cfg=reviewConfig()){
 const rs=reqsOf(cfg),n=rs.filter(r=>reqEvidence(c,r)).length;
 if(!rs.length)return 'Open to read the evidence.';
 if(!n)return `No cited evidence yet for the ${plural(rs.length,'requirement')}`;
 if(n===rs.length)return `Evidence cited for all ${plural(n,'requirement')}`;
 return `Evidence cited for ${plural(n,'requirement')} · none yet for ${rs.length-n}`;
}

/* ---------- the clock: reminders ---------- */
function e2Tick(){
 if(!S.company||!Array.isArray(S.activity))return;e2();
 // A request sent back for changes: the hiring manager who wrote it, once per round of changes.
 for(const r of (S.requisitions||[]).filter(r=>r.status==='changes')){const since=rqOpenSince(r),to=e2Active().find(m=>m.id===r.by);remind({kind:'request',key:`rqc:${r.id}:${since}`,to,text:`“${r.title}” came back to you with changes asked for. Edit it and resubmit.`});}
 // Interview rounds with a date: each interviewer, the lead time before.
 for(const j of allJobs()){
  if(!j.pub||j.closed)continue;
  for(const cid of Object.keys(j.revealed||{}))for(const rd of kitFor(j.id)){
   const s=schedOf(cid,j.id,rd.id);if(!s||s.status!=='planned'||!validDay(s.date))continue;const d=daysUntil(s.date);if(d<0||d>remLead('interview'))continue;
   for(const m of roundPeople(rd,j.id))remind({kind:'interview',key:`iv:${j.id}:${cid}:${rd.id}:${m.id}:${s.date}:${s.from}`,to:m,jobId:j.id,cid,text:`“${rd.name}” with Candidate #${cid} for “${j.jobTitle}” is ${d===0?'today':`on ${fmtDay(s.date)}`}${s.from?` at ${s.from}`:''}.`});
  }
 }
 // Please read by: the day before, and once it's past, while still unopened.
 for(const sh of S.shares||[]){
  if(!validDay(sh.readBy)||enh().mSeen[sh.id]||shareLive(sh))continue;const d=daysUntil(sh.readBy);if(d>1)continue;
  remind({kind:'readby',key:`rb:${sh.id}:${sh.readBy}:${d<0?'over':'soon'}`,to:e2Member(sh.to),jobId:sh.jobId,cid:sh.cid,text:`Please read Candidate #${sh.cid} for “${sh.jobTitle}” by ${fmtDay(sh.readBy)}.`});
 }
 // Followed profiles whose evidence changed since the follow and since the last read.
 for(const [k,map] of Object.entries(e2().follow)){
  const [mid,jobId]=k.split(':'),m=e2Member(mid);if(!m||isHM(m))continue;
  for(const [cid,since] of Object.entries(map)){
   const at=evChangedAt(cid),lr=lastReadOf(cid,jobId,k);if(!at||e2Ms(at)<=e2Ms(since)||(lr&&e2Ms(at)<=e2Ms(lr)))continue;
   remind({kind:'evidence',key:`ev:${k}:${cid}:${at}`,to:m,jobId,cid,text:`Candidate #${cid}’s evidence changed for “${jobOf(jobId)?.jobTitle||''}”. Open the profile to read the latest.`});
  }
 }
}
if(typeof enhTick==='function'){const e2TickRaw=enhTick;enhTick=function(){e2TickRaw();e2Tick();};}

/* ---------- inputs that aren't clicks ---------- */
if(typeof document!=='undefined'){
 document.addEventListener?.('change',e=>{
  const t=e.target;if(!t)return;
  if(t.id==='jobs-sort'){jobsF().sort=t.value;render();return;}
  if(t.id==='e2-rp-range'||t.id==='e2-rp-group'){rpF()[t.id==='e2-rp-range'?'range':'group']=t.value;render();return;}
  if(t.id==='e2-rp-from'||t.id==='e2-rp-to'){rpF()[t.id.slice(6)]=t.value;render();return;}
  const k=t.dataset?.e2;if(!k)return;const id=String(t.dataset.id||'');
  if(k==='job-owner'){const err=setJobOwner(id,t.value);render();paintJob();toast(err||'Owner changed.');return;}
  if(k==='sched'){const box=t.closest?.('.e2-sched-in');if(!box)return;const [cid,jobId,rid]=String(box.dataset.id).split('|'),v=n=>box.querySelector(`[name="${n}"]`)?.value||'';const err=setRoundSchedule(cid,jobId,rid,{date:v('date'),from:v('from'),to:v('to')});if(err)return toast(err);render();toast('Saved as a note for your team.');return;}
  if(k==='fu-assign'){const [jobId,cid]=id.split('|');const err=setFollowAssignee(jobId,cid,t.value);render();toast(err||'Assigned.');return;}
  if(k==='link-end'){const [jobId,tag]=id.split('|');const err=setSrcLinkEnd(jobId,tag,t.value);render();paintModal();toast(err||(t.value?`Ends ${fmtDay(t.value)}.`:'End date removed.'));return;}
  if(k==='op-assign'){const err=setOpAssignee(id,t.value);render();toast(err||'Assigned.');return;}
  if(k==='ver-a'||k==='ver-b'){const r=S.receipts.find(x=>x.id===id);if(!r)return;const cur=S.e2VerPair?.rid===id?S.e2VerPair:{rid:id};S.e2VerPair={...cur,[k.slice(4)]:Number(t.value)};const el=$('#e2-ver-body');if(el)el.innerHTML=versionsBody(r);}
 });
}
