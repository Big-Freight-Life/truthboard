// Applicant sources and referrals: tagged invite links per job, personal referral links, and counts by source.
// Concepts borrowed from Frappe HR's Job Applicant Source and Employee Referral (ideas only, no code).
// Every tagged link leads to the same invite page for the same job. A link is `inv-<job>.<tag>`; the plain invite
// link (`inv-<job>`) is the ATS auto-reply. A referral link is `inv-<job>.r-<code>` and belongs to one team member.
// Privacy rule: counts only. Truthboard keeps a tally per link, never a list of who came through it, so a recruiter
// can't see which link any one candidate used (it could identify them). The candidate's own invite record notes the
// link (in its invite code) only so its tally moves when they share or stop sharing; no recruiter view reads it.
// Referrer rule: a referrer sees totals for their own link, and only once enough people have used it that no one
// person's choice shows. Shared counts are hidden for any link with fewer than SRC_MIN starts, everywhere.
// Fairness rule: source and referral never change order, visibility or assessment. Candidates stay in neutral order.
globalThis.TB??={modals:{},actions:{},forms:{}};
const SRC_KINDS={ats:'ATS auto-reply',board:'Job board posting',careers:'Careers page',event:'Event'};
const SRC_MIN=3;
// Demo split of INVITE_FIXTURE's j1 totals (9 opened, 5 started, 2 shared). Which link each fixture candidate used
// was never recorded, by design. Priya Shah (t2) made a referral link.
const SRC_FIXTURE={j1:{links:[{tag:'',kind:'ats',label:'',opened:5,started:3,shared:1},{tag:'board',kind:'board',label:'Austin tech jobs board',opened:2,started:1,shared:1},{tag:'careers',kind:'careers',label:'Northfield careers page',opened:1,started:0,shared:0}],refs:[{code:'r-p7k2',member:'t2',opened:1,started:1,shared:0,nameOk:true}]}};
const blankSrc=()=>({links:[{tag:'',kind:'ats',label:'',opened:0,started:0,shared:0}],refs:[]});
// One record per job, rebuilt for a different company so demo counts never follow a new company.
function srcFor(jobId){
 const co=S.company?.domain||'';S.srcLinks??={};
 const cur=S.srcLinks[jobId];if(cur&&cur.co===co)return cur;
 const f=co===defaultCompany().domain?SRC_FIXTURE[jobId]:null;
 return S.srcLinks[jobId]={co,...cloneJson(f||blankSrc())};
}
const srcParse=code=>{const [job,...rest]=String(code||'').replace(/^inv-/,'').split('.');return {job,tag:rest.join('.')};};
const srcUrl=(jobId,tag)=>tag?`${inviteUrl(jobId)}.${tag}`:inviteUrl(jobId);
const srcLabel=l=>l.label?`${SRC_KINDS[l.kind]}: ${l.label}`:SRC_KINDS[l.kind];
// The tally a code counts toward, or null for a tag this job never made.
function srcTally(code){
 const {job,tag}=srcParse(code);if(!allJobs().some(j=>j.id===job))return null;const rec=srcFor(job);
 if(!tag)return rec.links[0];
 return tag.startsWith('r-')?rec.refs.find(r=>r.code===tag)||null:rec.links.find(l=>l.tag===tag)||null;
}
/* ---------- hooks (called from invite.js) ---------- */
const srcJobId=code=>srcParse(code).job;
const srcKnown=code=>!!srcTally(code);
function srcNoteStart(ci){const t=srcTally(ci.code);if(t)t.started++;}
function srcNoteOpen(code){const t=srcTally(code);if(t)t.opened++;}
function srcNoteShare(ci,on){
 const t=srcTally(ci.code);if(!t||!!ci.viaCounted===on)return;
 t.shared=Math.max(0,t.shared+(on?1:-1));ci.viaCounted=on;
}

/* ---------- counts, with small shared counts hidden ---------- */
// A shared count is hidden when fewer than SRC_MIN people started from that row. If that leaves exactly one hidden
// row, the smallest shown row is hidden too, so the hidden one can't be worked out from the total.
function srcGuard(rows){
 rows.forEach(r=>{r.hide=r.started>0&&r.started<SRC_MIN;});
 if(rows.filter(r=>r.hide).length===1){const next=rows.filter(r=>!r.hide&&r.started>0).sort((a,b)=>a.started-b.started)[0];if(next)next.hide=true;}
 return rows;
}
const sumRows=(list,keys=['opened','started','shared'])=>Object.fromEntries(keys.map(k=>[k,list.reduce((n,x)=>n+(x[k]||0),0)]));
// Rows for one job: each link, team referrals pooled into one row, and anything not tied to a link.
function srcJobRows(jobId){
 const rec=srcFor(jobId),j=allJobs().find(x=>x.id===jobId),v=inviteFor(jobId);
 const rows=rec.links.map(l=>({label:srcLabel(l),opened:l.opened,started:l.started,shared:l.shared}));
 if(rec.refs.length)rows.push({label:`Team referrals (${plural(rec.refs.length,'link')})`,...sumRows(rec.refs)});
 const all=sumRows(rows),rest={opened:v.opened-all.opened,started:v.started-all.started,shared:(j?invitedCount(j):0)-all.shared};
 if(rest.opened>0||rest.started>0||rest.shared>0)rows.push({label:'Not linked to a source',opened:Math.max(0,rest.opened),started:Math.max(0,rest.started),shared:Math.max(0,rest.shared)});
 return srcGuard(rows);
}
const reportJobs=()=>allJobs().filter(j=>j.pub||j.closed||reportFor(j.id)?.publishedAt);
// Company-wide rows: links grouped by kind across jobs, and all referrals pooled.
function srcCompanyRows(){
 const recs=reportJobs().map(j=>srcFor(j.id)),links=recs.flatMap(r=>r.links),refs=recs.flatMap(r=>r.refs);
 const rows=Object.keys(SRC_KINDS).filter(k=>k==='ats'||links.some(l=>l.kind===k)).map(k=>({label:SRC_KINDS[k],...sumRows(links.filter(l=>l.kind===k))}));
 rows.push({label:'Team referrals',...sumRows(refs)});
 return srcGuard(rows);
}
const srcCell=r=>r.hide?'<span class="src-hidden" title="Fewer than 3 started">–</span><span class="sr">hidden, fewer than 3 started</span>':String(r.shared);
const srcTable=(rows,caption)=>`<table class="rp-table src-table"><caption class="sr">${esc(caption)}</caption><thead><tr><th scope="col">Source</th><th scope="col">Opened</th><th scope="col">Started</th><th scope="col">Shared</th></tr></thead><tbody>${rows.map(r=>`<tr><th scope="row">${esc(r.label)}</th><td>${r.opened}</td><td>${r.started}</td><td>${srcCell(r)}</td></tr>`).join('')}</tbody></table>`;
const srcCaution=()=>`<p class="fine">– Hidden where fewer than ${SRC_MIN} people started, so a number can’t point to one person. A small count can still point to a person, so share this with care.</p>`;

/* ---------- results ---------- */
DOESNT_SHOW.push('Which link or referral any one candidate came through');
const srcReportSection=jobId=>`<section class="sheet rp-sheet src-sheet"><h2>Where candidates came from</h2><p class="fine">Totals by link. Truthboard doesn’t record which link any one person used.</p>${srcTable(srcJobRows(jobId),'Invite totals by source for this job')}${srcCaution()}</section>`;
const srcCompanySection=()=>`<h3 class="src-co-head">Where candidates came from</h3><p class="fine">All jobs, to date. Totals by kind of link.</p>${srcTable(srcCompanyRows(),'Invite totals by source, all jobs')}${srcCaution()}`;
function srcCsvRows(scope){
 const rows=scope==='company'?srcCompanyRows():srcJobRows(S.jobId);
 return rows.flatMap(r=>[[`Source: ${r.label}`,'Opened',r.opened,'Totals only'],[`Source: ${r.label}`,'Started',r.started,'Totals only'],[`Source: ${r.label}`,'Shared work',r.hide?'':r.shared,r.hide?`Hidden: fewer than ${SRC_MIN} started`:'Totals only']]);
}

/* ---------- recruiter: links by source, in the invite dialog ---------- */
function srcLinksBlock(jobId){
 const rec=srcFor(jobId),rows=srcJobRows(jobId);
 const count=(l,i)=>{const r=rows[i];return `${r.opened} opened · ${r.started} started · ${r.hide?'shared hidden':`${r.shared} shared`}`;};
 const items=rec.links.map((l,i)=>`<li class="src-item"><div class="src-item-head"><strong>${esc(srcLabel(l))}</strong><small>${count(l,i)}</small></div>${l.tag?`<span class="copy-row"><input class="input" readonly aria-label="${esc(srcLabel(l))} link" value="${esc(srcUrl(jobId,l.tag))}">${btn('Copy link','src-copy',{id:l.tag,class:'small'})}${l.opened?'':btn('Remove','src-remove',{id:l.tag,class:'ghost small'})}</span>`:'<small class="fine">Uses the invite link above.</small>'}</li>`).join('');
 const opts=Object.entries(SRC_KINDS).filter(([k])=>k!=='ats').map(([k,l])=>`<option value="${k}">${l}</option>`).join('');
 return `<div class="src-block"><h3>Links by source</h3><p class="fine">Every link opens the same invite. You see totals per link, never who used which.</p><ul class="src-list">${items}</ul>
 <form id="src-add-form" class="src-add"><label class="field"><span>Kind</span><select name="kind">${opts}</select></label><label class="field"><span>Name <em>(optional)</em></span><input class="input" name="label" maxlength="60" placeholder="e.g. Austin AI meetup"></label><button class="btn" type="submit">${icon('plus')}Add link</button></form><div id="src-add-error" class="error" role="alert"></div></div>`;
}
const srcRefresh=()=>{render();paintModal();};
TB.forms['src-add-form']=(f,fd)=>{
 const kind=String(fd.get('kind')||''),label=String(fd.get('label')||'').trim().slice(0,60);
 if(!SRC_KINDS[kind]||kind==='ats'){const e=$('#src-add-error');if(e)e.textContent='Choose a kind of link.';return;}
 const rec=srcFor(S.jobId);let tag=kind,n=1;while(rec.links.some(l=>l.tag===tag))tag=`${kind}-${++n}`;
 rec.links.push({tag,kind,label,opened:0,started:0,shared:0});
 activity('job',`Added a ${SRC_KINDS[kind].toLowerCase()} link for “${S.jobTitle}”`);srcRefresh();toast(`${SRC_KINDS[kind]} link added.`);
};
TB.actions['src-copy']=(b,tag)=>{markInvited(S.jobId);copyText(srcUrl(S.jobId,tag),'Link copied.');};
TB.actions['src-remove']=(b,tag)=>{const rec=srcFor(S.jobId),l=rec.links.find(x=>x.tag===tag);if(!l||!tag||l.opened)return;rec.links=rec.links.filter(x=>x!==l);srcRefresh();toast('Link removed. It no longer opens the invite.');};

/* ---------- referrals ---------- */
const srcMe=()=>(S.team||[]).find(m=>m.you)?.id||'t1';
const refMine=jobId=>srcFor(jobId).refs.find(r=>r.member===srcMe())||null;
// What a referrer may see about their own link: nothing until SRC_MIN people opened it, and a shared count only
// once SRC_MIN people started. Never anything about one person.
function refView(r){
 if(!r)return null;
 if(r.opened<SRC_MIN)return {ready:false};
 return {ready:true,opened:r.opened,started:r.started,shared:r.started>=SRC_MIN?r.shared:null};
}
function refBlock(jobId){
 const r=refMine(jobId),v=refView(r);
 const counts=!r?'':!v.ready?`<p class="fine">Counts appear once ${SRC_MIN} or more people open your link, so no one’s choice can be singled out.</p>`:`<p class="invite-funnel"><span><b>${v.opened}</b> opened</span><span><b>${v.started}</b> started</span><span>${v.shared===null?'Shared shows at 3 starts':`<b>${v.shared}</b> shared`}</span></p>`;
 const nameOpt=r?`<label class="check ref-name-opt"><input type="checkbox" data-act="ref-name-toggle" ${r.nameOk?'checked':''}><span>Let people I refer see my name if they ask</span></label>`:'';
 return `<div class="ref-block"><h3>Refer someone</h3><p class="fine">Get your own link for this job and send it yourself. Truthboard sends nothing.</p>${nameOpt}${r?`<span class="copy-row"><input class="input" readonly aria-label="Your referral link" value="${esc(srcUrl(jobId,r.code))}">${btn('Copy link','ref-copy',{class:'small'})}</span>${counts}`:btn('Get my referral link','ref-get',{class:'small',icon:'link'})}</div>`;
}
TB.actions['ref-get']=()=>{
 const rec=srcFor(S.jobId);if(refMine(S.jobId))return;
 let code;do code='r-'+Math.random().toString(36).slice(2,6);while(rec.refs.some(r=>r.code===code));
 rec.refs.push({code,member:srcMe(),opened:0,started:0,shared:0});
 activity('job',`Made a referral link for “${S.jobTitle}”`);srcRefresh();toast('Referral link ready. Send it yourself.');
};
TB.actions['ref-copy']=()=>{const r=refMine(S.jobId);if(r)copyText(srcUrl(S.jobId,r.code),'Referral link copied. Prototype only: nothing was sent.');};

/* ---------- applicant: who referred you, only if they ask ---------- */
function refNotice(code){
 const {job,tag}=srcParse(code);if(!tag.startsWith('r-'))return '';
 const r=srcFor(job).refs.find(x=>x.code===tag);if(!r)return '';
 const co=esc(S.company.name),who=r.nameOk?(S.team||[]).find(m=>m.id===r.member)?.name:null;
 const shown=S.refShown?.[tag]&&who;
 return `<div class="ref-note">${icon('user')}<div><p>${shown?`<strong>${esc(who)}</strong> at ${co} referred you for this job.`:`Someone at ${co} referred you for this job.`}</p><small>${shown?'They see totals for their link, never whether you shared.':'You can see who, if you’d like. It changes nothing else.'}</small></div>${shown||!who?'':btn('Show who referred me','ref-show',{class:'small'})}</div>`;
}
TB.actions['ref-show']=()=>{const {tag}=srcParse(R.code);if(!tag.startsWith('r-'))return;S.refShown??={};S.refShown[tag]=true;render();};

// The referrer chooses whether a candidate who asks may see their name. Off by default.
TB.actions['ref-name-toggle']=()=>{const r=refMine(S.jobId);if(!r)return;r.nameOk=!r.nameOk;activity('job',r.nameOk?'Allowed referred candidates to see my name':'Stopped showing my name to referred candidates');srcRefresh();};
