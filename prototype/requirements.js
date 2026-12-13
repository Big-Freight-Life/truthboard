// Custom job requirements: each job has its own 3 to 8 requirements, each with a short name, a one-line
// "what evidence shows this" description and an emphasis weight.
// Rules: every requirement is read on its own. There is no combined score, and nothing orders candidates by score.
// A requirement with no assessment yet (new, or renamed or re-described since the evidence was read) shows
// "Not assessed yet", which is a gap in the assessment and never a low score. Requirements that describe the
// person (age, personality, "culture fit", protected traits) are a must-fix that blocks publishing.
// Assessments are keyed by requirement: a library requirement used unchanged keeps its key, so its assessments
// carry across jobs. Changing a requirement's name or description gives it a new key, so old ratings never stick to new wording.
// Editing a published job changes the draft only. Review, the invite page and the candidate's preview read the
// published version (publishedSnapshot) until the recruiter updates the job.
globalThis.TB??={modals:{},actions:{},forms:{}};
JOB_FIELDS.push('reqs');
// Middle path (decided 2026-12-13): every job has the four core AI-readiness requirements, always present, never
// renamed or removed; the recruiter only sets their emphasis. On top, a job may add up to four role-specific
// requirements of its own (5–20% each, 30% together). Those are marked as the employer's own and carry a review
// status (ownreview.js): where the location requires review, each needs an operator's approval before the job publishes.
const CORE_KEYS=['ai_tool_depth','shipped_work','ai_judgment','recency'];
const ROLE_MAX=4,ROLE_TOTAL=30,REQ_MIN=CORE_KEYS.length,REQ_MAX=CORE_KEYS.length+ROLE_MAX,NOT_ASSESSED='Not assessed yet';
const isCore=r=>!!r&&CORE_KEYS.includes(r.id)&&CORE_KEYS.includes(reqKey(r));
const coreReqs=()=>CORE_KEYS.map(fromLib);
const roleReqs=cfg=>reqsOf(cfg).filter(r=>!isCore(r));
const roleTag=r=>isCore(r)?'':ownTag(r);

/* ---------- library ---------- */
// Common requirements, with the keyword rules that suggest them from a job description. min/max are emphasis bounds in %.
const REQ_LIBRARY=[
 {k:'ai_tool_depth',n:'AI tool depth',desc:'Work that connects a model to other tools, data or steps, and compares approaches.',min:10,max:50,re:/\b(ai|llms?|generative|machine learning|models?)\b/i},
 {k:'shipped_work',n:'Shipped work',desc:'Something other people use, with a result that can be checked.',min:10,max:50,re:/\b(ship\w*|launch\w*|deliver\w*|in production|roll(ed)? out)\b/i,common:true},
 {k:'ai_judgment',n:'AI judgment',desc:'Examples of checking, correcting or escalating model output, and of deciding when not to use AI.',min:10,max:50,re:/\b(never answer|need a person|needs a person|human review|escalat\w*|evaluate model)\b/i},
 {k:'recency',n:'Recency',desc:'How recent the newest approved work is.',min:10,max:50,common:true},
 {k:'custom_support_ops',n:'Support-queue automation',desc:'Work that routes, triages or answers a customer support queue.',min:5,max:20,re:/\b(support|tickets?|helpdesk|customer service)\b/i},
 {k:'ops_automation',n:'Operations automation',desc:'Scripts or tools that remove repeat work in operations, shown in a repo, demo or write-up.',re:/\b(automat\w*|scripts?|workflows?)\b/i},
 {k:'dashboards',n:'Reporting and dashboards',desc:'A dashboard or report other people rely on to plan or track work.',re:/\b(dashboards?|reports?|reporting|analytics|metrics)\b/i},
 {k:'exception_flags',n:'Exception flagging',desc:'Rules or tools that decide what gets flagged for a person, and how those rules were checked.',re:/\b(exceptions?|flag\w*|alerts?|anomal\w*)\b/i},
 {k:'testing',n:'Testing and evaluation',desc:'Tests, test sets or evaluations that show how the work was checked before people relied on it.',re:/\b(test\w*|evaluat\w*|qa)\b/i,common:true},
 {k:'integrations',n:'Systems integration',desc:'Work that connects two or more systems through APIs, data feeds or webhooks.',re:/\b(apis?|integrat\w*|webhooks?)\b/i},
 {k:'data_quality',n:'Data quality',desc:'Work that cleans, checks or reconciles data, including how errors were caught.',re:/\b(data|spreadsheets?|sql|databases?|reconcil\w*)\b/i},
 {k:'written_explanation',n:'Written explanations',desc:'Write-ups or docs that explain a system or a decision to other people.',re:/\b(document\w*|write-ups?|writing|explain\w*)\b/i,common:true},
 {k:'user_collab',n:'Building with users',desc:'Evidence of turning what operators or users asked for into a working tool.',re:/\b(work with|partner\w*|stakeholders?|shift leads|support leads)\b/i}
];
const libReq=k=>REQ_LIBRARY.find(x=>x.k===k);
const fromLib=k=>{const l=libReq(k);return {id:k,n:l.n,desc:l.desc};};
// The demo job keeps the five requirements in DIMS. The warehouse job (j2) is the second demo job with its own set.
const J2_ROLE=['ops_automation','dashboards','exception_flags'];
const demoReqs=id=>id==='j2'?[...coreReqs(),...J2_ROLE.map(fromLib)]:DIMS.map(d=>fromLib(d.k));
const J2_W=[20,20,15,15,10,10,10];
const norm=s=>String(s??'').trim().toLowerCase().replace(/\s+/g,' ');
// A requirement's key comes from its wording, so an edit back to the library wording restores its assessments.
function reqKey(r){const lib=REQ_LIBRARY.find(l=>norm(l.n)===norm(r.n)&&norm(l.desc)===norm(r.desc));return lib?lib.k:'c-'+hash32(norm(r.n)+'|'+norm(r.desc)).toString(36);}
const reqBounds=r=>isCore(r)?[libReq(r.id).min,libReq(r.id).max]:[5,20];
const reqsOf=cfg=>Array.isArray(cfg?.reqs)?cfg.reqs:demoReqs('j1');
const weightsOf=cfg=>Array.isArray(cfg?.w)?cfg.w:[];
// What candidates and reviewers see for a job: its published version while it has unpublished edits.
const liveOf=j=>j&&j.pub&&j.dirty&&j.publishedSnapshot?{...j,...j.publishedSnapshot}:j;
function reqWeightsValid(cfg){
 const rs=reqsOf(cfg),w=weightsOf(cfg);
 const roleSum=w.reduce((a,x,i)=>a+(isCore(rs[i])?0:x),0);
 return w.length===rs.length&&w.every((x,i)=>{const [lo,hi]=reqBounds(rs[i]);return Number.isFinite(x)&&x>=lo&&x<=hi;})&&w.reduce((a,b)=>a+b,0)===100&&roleSum<=ROLE_TOTAL;
}
// Spread 100% as evenly as the bounds allow: clamp, then hand the remainder to the requirements that still have room.
function balancedWeights(rs){
 if(!rs.length)return [];
 const nRole=rs.filter(r=>!isCore(r)).length,nCore=rs.length-nRole;
 if(nCore===CORE_KEYS.length){const each=nRole?Math.min(20,Math.floor(ROLE_TOTAL/nRole)):0,coreLeft=100-each*nRole,base=Math.floor(coreLeft/nCore);let extra=coreLeft-base*nCore;return rs.map(r=>isCore(r)?base+(extra-->0?1:0):each);}
 const b=rs.map(reqBounds),w=b.map(([lo])=>lo);let left=100-w.reduce((a,x)=>a+x,0);
 for(let guard=0;left>0&&guard<200;guard++){const open=w.map((x,i)=>x<b[i][1]?i:-1).filter(i=>i>=0);if(!open.length)break;const share=Math.max(1,Math.floor(left/open.length));for(const i of open){if(left<=0)break;const add=Math.min(share,b[i][1]-w[i],left);w[i]+=add;left-=add;}}
 return w;
}

/* ---------- assessments ---------- */
// Fixture ratings for the second demo job's own requirements: [what the evidence shows, citation, quote, what would raise it].
// Candidates and requirements missing here have no assessment yet and show "Not assessed yet".
const EXTRA_ASSESS={
 '1193':{
  ops_automation:{s:3,stats:{n:1,src:1,direct:1},v:['Automates an invoice exceptions queue: matches, drafts a reply and hands unclear cases to a person.','Repo README','“The assistant works the invoice exceptions queue: it matches, drafts a reply, and hands anything unclear to a person.”','A second automation from a different source.']},
  dashboards:{s:null,v:[null,'No receipt covers this.',null,'A dashboard or report other people rely on.']},
  exception_flags:{s:3,stats:{n:2,src:2,direct:2},v:['Sends low-confidence output to a person, and retries or falls back when the model fails.','Video 11:20','“Anything under 0.7 confidence goes to [hidden] for a human check before it is sent.”','How the 0.7 cut-off was chosen and checked.']}},
 '3307':{
  ops_automation:{s:2,stats:{n:1,src:1,direct:1},v:['Generates reply macros from help articles. It does not route or close work.','Repo README','“Generates reply macros. It does not close or route tickets.”','Automation that removes a whole repeat task, not one step.']},
  dashboards:{s:null,v:[null,'No receipt covers this.',null,'A dashboard or report other people rely on.']},
  exception_flags:{s:null,v:[null,'No receipt covers this.',null,'Rules that decide what goes to a person.']}},
 '2048':{
  ops_automation:{s:2,stats:{n:1,src:1,direct:1},v:['Connects a model to a spreadsheet that sorts rows into categories.','Video 02:00','“It reads a row, asks the model for a category, and writes it back.”','The automation in use by other people.']}},
 '7712':{
  ops_automation:{s:null,v:null},dashboards:{s:null,v:null},exception_flags:{s:null,v:null}}
};
// The demo candidate's own ratings for those requirements follow their approved, assessed excerpts.
function ownExtra(c,k){
 const ready=c.rows.filter(r=>r.scoreReady),r1=ready.find(r=>r.id==='r1'),r2=ready.find(r=>r.id==='r2');
 const mk=(s,r,shows,raise)=>s===null?{s:null,v:[null,'No supporting excerpt',null,raise]}:{s,stats:{n:1,src:1,direct:r.kind==='Writeup'?0:1},v:[shows,r.at,r.text,raise]};
 if(k==='ops_automation')return r1?mk(3,r1,'Routes every ticket through a small classifier and sends only the hard cases to a larger model.','Automation used outside a support queue.'):r2?mk(2,r2,'Builds a scoring script and failure table for a support bot.','A tool that removes repeat work for other people.'):mk(null,null,'','A sample of automation that removes repeat work.');
 if(k==='dashboards')return mk(null,null,'','A dashboard or report other people rely on.');
 if(k==='exception_flags')return r1?mk(2,r1,'Sends the hardest tickets on for more handling and reviews the failures weekly.','How the cut-off for what gets flagged was checked.'):mk(null,null,'','Rules that decide what goes to a person.');
 return null;
}
// One requirement for one candidate: scored (1-4 with confidence), gap (assessed, no evidence) or unassessed.
function assess(c,r){
 const k=reqKey(r),i=DIMS.findIndex(d=>d.k===k);
 if(i>=0){const s=c.scores[i];return s===null?{state:'gap',v:c.v?.[i]}:{state:'scored',score:s,conf:confidence(c,i),v:c.v?.[i]};}
 const x=c.id==='4821'&&c.rows?ownExtra(c,k):EXTRA_ASSESS[c.id]?.[k];
 if(!x)return {state:'unassessed'};
 return x.s===null?{state:'gap',v:x.v||undefined}:{state:'scored',score:x.s,conf:confOf(x.stats),v:x.v};
}
// A requirement has assessments when it is one of the demo job's five or has fixture ratings for any candidate.
const knownKey=k=>DIMS.some(d=>d.k===k)||Object.values(EXTRA_ASSESS).some(x=>k in x);
function jobRows(c,cfg){const w=weightsOf(cfg);return reqsOf(cfg).map((d,i)=>{const a=assess(c,d);return {d,i,a,score:a.state==='scored'?a.score:null,conf:a.state==='scored'?a.conf:null,v:a.v,na:a.state==='unassessed',w:w[i]};});}
const meterFor=(c,cfg,cls='')=>!showRatings(c,cfg)?'':`<span class="cov ${cls}" aria-hidden="true">${jobRows(c,cfg).map(r=>`<i class="${r.score!==null?'on':r.na?'na':''}"></i>`).join('')}</span>`;
function supportLine(c,cfg){if(!showRatings(c,cfg))return evidenceCountLine(c);const rows=jobRows(c,cfg),na=rows.filter(r=>r.na).length;return `${rows.filter(r=>r.score!==null).length} of ${rows.length} supported${na?` · ${na} ${NOT_ASSESSED.toLowerCase()}`:''}`;}
const naNote='This requirement hasn’t been assessed against this evidence yet. That is a gap in the assessment, not a low rating.';
const scoreText=(row,sep=' / ')=>row.na?NOT_ASSESSED:row.score===null?'No evidence':`${row.score}${sep}4`;

/* ---------- jobs where AI ratings are off ---------- */
// ratingsOn (data.js) decides per job location. Where it's off, every rating surface becomes evidence by requirement:
// the cited excerpt and where it came from, in the job's requirement order and the neutral candidate order. No score,
// confidence, meter, "supported" count, "what would raise it" or enough/not-enough grouping, and no gap-as-score wording.
const cfgRatings=cfg=>ratingsOn(cfg?.loc);
// The one rule for showing a candidate's ratings on a job: the job's state has ratings on, and the candidate hasn't asked
// to be considered without AI ratings for that job (aiOffFor, compliance.js). Off either way, the view is evidence by
// requirement; ratingsOffReason gives the state's reason, altCallout (compliance.js) the candidate's request.
const showRatings=(c,cfg)=>cfgRatings(cfg)&&!(typeof aiOffFor==='function'&&aiOffFor(c));
// The one-line reason under a ratings-off view: the state's where the job has ratings off. A candidate's request has
// its own callout at the top of the profile, so it adds nothing here.
const ratingsOffReason=cfg=>cfgRatings(cfg)?'':ratingsOffNote(cfg);
const NO_EV='No approved evidence for this requirement yet';
const ratingsOffNote=cfg=>`<p class="fine ratings-off">AI ratings aren’t available for jobs in ${esc(LOCS[cfg?.loc]?.state||'this location')} yet. Read the evidence and decide.</p>`;
// The candidate's own view of a job with ratings off says the same thing in their terms.
const ratingsOffMine=cfg=>`<p class="fine ratings-off">AI ratings aren’t available for jobs in ${esc(LOCS[cfg?.loc]?.state||'this location')} yet. Recruiters read your evidence by requirement.</p>`;
// The approved excerpt cited for a requirement, or null. Never the rating, its rationale or what would raise it.
function reqEvidence(c,r){const v=assess(c,r).v;return v?.[2]?{quote:v[2],cite:v[1]||''}:null;}
const evidenceCell=(c,r)=>{const e=reqEvidence(c,r);return e?`<blockquote class="excerpt">${masked(e.quote)}</blockquote>${e.cite?`<p class="fine">${esc(e.cite)}</p>`:''}`:`<p class="fine ev-none">${NO_EV}</p>`;};
// One block per requirement: name, what evidence shows it, then the cited excerpt. extra(d) adds e.g. comments.
const evidenceByReq=(c,cfg,extra=()=>'')=>reqsOf(cfg).map(d=>`<div class="req ev-req"><div class="req-top"><div><h4>${esc(d.n)}</h4>${d.desc?`<p class="req-what">${esc(d.desc)}</p>`:''}</div></div>${evidenceCell(c,d)}${extra(d)}</div>`).join('');
const evidenceCountLine=c=>`${plural(c.n,'approved sample')} · ${plural(c.src,'source')}`;

/* ---------- which job the candidate side shows ---------- */
const publishedJobs=()=>allJobs().filter(j=>j.pub&&!j.closed).map(liveOf);
function previewConfig(){const js=publishedJobs();return js.find(j=>j.id===S.prevJob)||js.find(j=>j.id===S.cInvite?.jobId)||js.find(j=>j.id===S.jobId)||js[0]||{reqs:demoReqs('j1'),w:[30,25,15,10,20],jobTitle:'Sample job',loc:'TX'};}
function previewJobPicker(){const js=publishedJobs(),cur=previewConfig();if(js.length<2)return '';return `<div class="tabs line prev-jobs" role="group" aria-label="Job">${js.map(j=>`<button class="${j.id===cur.id?'active':''}" data-act="prev-job" data-id="${esc(j.id)}" aria-pressed="${j.id===cur.id}">${esc(j.jobTitle)}</button>`).join('')}</div>`;}
TB.actions['prev-job']=(b,id)=>{if(publishedJobs().some(j=>j.id===id)){S.prevJob=id;render();}};
// The evidence check offers the job a company invited the candidate to share work for, using its published requirements.
function jobCheckRoles(){
 const ci=S.cInvite;if(!ci)return [];const j=allJobs().find(x=>x.id===ci.jobId);if(!inviteOpen(j))return [];
 const l=liveOf(j);return [{id:'job',title:l.jobTitle,blurb:`The job ${ci.co} invited you to share work for.`,reqs:reqsOf(l),loc:l.loc}];
}
// The evidence check for a job with ratings off: the cited excerpt per requirement, and what to add where there's none.
function jobCheckEvidenceRow(c,r){
 const e=reqEvidence(c,r);
 return `<div class="req check-req ev-req"><div class="req-top"><div><h4>${esc(r.n)}</h4>${r.desc?`<p class="req-what">${esc(r.desc)}</p>`:''}</div></div>${evidenceCell(c,r)}${e?'':`<p class="check-tip">${icon('plus')}<span><strong>What would show this:</strong> ${esc(r.desc||r.n)}</span></p>`}</div>`;
}
function jobCheckRow(c,r,pending){
 const a=assess(c,r),row={na:a.state==='unassessed',score:a.state==='scored'?a.score:null};
 const shows=row.na?naNote:row.score===null?(pending?'No assessed evidence yet. Approved samples waiting for an assessment don’t count until it’s ready.':'No approved evidence covers this yet.'):a.v?.[0]||'';
 const rating=row.na?`<span class="gap unassessed">${NOT_ASSESSED}</span>`:row.score===null?'<span class="gap">No evidence</span>':`<b>${row.score} / 4</b><span class="pips" aria-label="${esc(r.n)}: ${row.score} of 4">${[1,2,3,4].map(n=>`<i class="${row.score>=n?'on':''}"></i>`).join('')}</span><small><span class="conf ${a.conf.toLowerCase()}">${a.conf} confidence</span></small>`;
 const tip=row.na?'Nothing to do yet. Your evidence will be read against this requirement.':row.score===null?`Add a sample that shows: ${r.desc}`:row.score<4?(a.v?.[3]||'Add another sample that shows this.'):'Keep it current: add new work here as you do it.';
 return `<div class="req check-req"><div class="req-top"><div><h4>${esc(r.n)}</h4><p>${esc(shows)}</p></div><div class="score">${rating}</div></div><p class="check-tip">${icon('plus')}<span><strong>What would strengthen this:</strong> ${esc(tip)}</span></p></div>`;
}

/* ---------- editing ---------- */
// Keep the published version current while the job has no unpublished edits, so the first edit never changes what's live.
function syncLive(){if(S.pub&&!S.dirty&&!S.closed)S.publishedSnapshot=publishedConfig();}
function editJob(){syncLive();S.dirty=true;}
function ensureJobReqs(){
 const fix=(j,id)=>{
  if(!Array.isArray(j.reqs)){j.reqs=demoReqs(id);if(id==='j2')j.w=J2_W.slice();}
  // The core four always come first, unchanged; role-specific ones follow, at most four.
  const role=j.reqs.filter(r=>!isCore(r)).slice(0,ROLE_MAX),had=j.reqs.filter(isCore).length===CORE_KEYS.length&&j.reqs.slice(0,4).every(isCore)&&j.reqs.length===4+role.length;
  if(!had){const old=j.reqs,ow=j.w||[];j.reqs=[...coreReqs(),...role];j.w=j.reqs.map(r=>{const i=old.findIndex(o=>o.id===r.id&&reqKey(o)===reqKey(r));return i>=0?ow[i]:undefined;});if(j.w.some(x=>x===undefined))j.w=null;}
  if(!Array.isArray(j.w)||j.w.length!==j.reqs.length)j.w=id==='j2'&&j.reqs.length===7?J2_W.slice():balancedWeights(j.reqs);
 };
 fix(S,S.jobId);Object.entries(S.jobs||{}).forEach(([id,j])=>fix(j,id));syncLive();
}
// Wording that describes the person rather than the work. Evidence of work can't show any of these, and most are proxies for protected traits.
const PERSON_RULES=[
 [/\b(young\w*|youthful|energetic|digital natives?|recent (?:college )?grad\w*|\d+\s*years? old|mature|millennials?|gen[- ]?z|ages?|aged)\b/i,'age'],
 [/\b(culture[- ]?(?:fit|add)|fits? (?:in )?(?:with )?(?:our|the) (?:culture|team)|fit in)\b/i,'whether someone fits in'],
 [/\b(personalit\w*|attitude|passionate|passion|charism\w*|outgoing|introvert\w*|extrovert\w*|likeab\w*|(?<!-)friendly|bubbly|rock ?stars?|ninjas?|self-starters?|hungry|hustle\w*|go-getters?|team players?|people person|vibes?)\b/i,'personality'],
 [/\b(native (?:english )?speakers?|gender|male|female|men|women|married|single parent|pregnan\w*|maternity|religio\w*|christian|muslim|church|nationality|citizens? only|race(?!\s+conditions?)|racial|ethnic\w*|able-bodied|physically fit|healthy|childless|no kids|family status)\b/i,'a personal characteristic'],
 [/\b(attractive|good-looking|appearance|well-groomed)\b/i,'appearance']
];
function personWording(r){const t=`${r.n} ${r.desc}`;for(const [re,what] of PERSON_RULES){const m=t.match(re);if(m)return {word:m[0],what};}return null;}
function reqFindings(){
 const rs=reqsOf(S),out=[];
 if(rs.filter(isCore).length<CORE_KEYS.length)out.push({id:'req-core',required:true,title:'Keep the four core requirements',text:'AI tool depth, Shipped work, AI judgment and Recency are part of every job.'});
 if(roleReqs(S).length>ROLE_MAX)out.push({id:'req-count-max',required:true,title:`Keep it to ${ROLE_MAX} of your own requirements`,text:'Remove or merge requirements so each one stays distinct.'});
 const roleSum=reqsOf(S).reduce((a,r,i)=>a+(isCore(r)?0:Number(S.w[i])||0),0);if(roleSum>ROLE_TOTAL)out.push({id:'req-role-total',required:true,title:`Keep your own requirements to ${ROLE_TOTAL}% together`,text:`They add up to ${roleSum}%. The four core requirements carry the rest.`});
 if(rs.some(r=>!r.n.trim()))out.push({id:'req-name',required:true,title:'Name every requirement',text:'Give each requirement a short name.'});
 if(rs.some(r=>r.n.trim()&&!r.desc.trim()))out.push({id:'req-desc',required:true,title:'Say what evidence shows each requirement',text:'Add one line on what work would show it, for example “A dashboard other people rely on”.'});
 const names=rs.map(r=>norm(r.n)).filter(Boolean);if(new Set(names).size<names.length)out.push({id:'req-dup',required:true,title:'Make each requirement distinct',text:'Two requirements have the same name.'});
 rs.forEach((r,i)=>{const hit=personWording(r);if(hit)out.push({id:'req-person-'+i,required:true,title:'Describe the work, not the person',text:`Requirement ${i+1} (“${esc(r.n||'unnamed')}”) uses “${esc(hit.word)}”, which is about ${hit.what}, not the work. Say what the work should show instead.`});});
 return out;
}
function suggestions(){
 const have=reqsOf(S),keys=new Set(have.map(reqKey)),names=new Set(have.map(r=>norm(r.n)));
 const fresh=l=>!CORE_KEYS.includes(l.k)&&!keys.has(l.k)&&!names.has(norm(l.n))&&!dismissedSugs.has(l.k);
 const matched=REQ_LIBRARY.filter(l=>l.re&&l.re.test(S.desc||'')&&fresh(l));
 return {fromDesc:matched.length>0,list:(matched.length?matched:REQ_LIBRARY.filter(l=>l.common&&fresh(l))).slice(0,6)};
}
let dismissedSugs=new Set();
function suggestMarkup(ro){
 if(ro)return '';
 const {fromDesc,list}=suggestions(),full=roleReqs(S).length>=ROLE_MAX;
 if(!list.length)return '';
 return `<div class="req-sugs"><h3>${fromDesc?'Suggested for this role':'Common role requirements'}</h3><p class="fine">Add up to ${ROLE_MAX} of your own, as they are or edited. Nothing is added until you choose.</p>${list.map(l=>`<div class="req-sug"><div><strong>${esc(l.n)}</strong><span>${esc(l.desc)}</span></div><div class="row">${btn('Add','req-sug-add',{id:l.k,class:'small',disabled:full})}${btn('Add and edit','req-sug-edit',{id:l.k,class:'ghost small',disabled:full})}<button class="icon-btn" data-act="req-sug-dismiss" data-id="${esc(l.k)}" aria-label="Dismiss ${esc(l.n)}">${icon('close')}</button></div></div>`).join('')}</div>`;
}
function reqFlag(r){
 const hit=personWording(r);
 if(hit)return `<p class="req-warn">${icon('info')}<span>“${esc(hit.word)}” is about ${hit.what}, not the work. Say what the work should show.</span></p>`;
 if(r.n.trim()&&r.desc.trim()&&!knownKey(reqKey(r)))return `<p class="fine req-new">Candidates show “${NOT_ASSESSED}” for this until their evidence is assessed against it. It never counts as a low rating.</p>`;
 return '';
}
function reqEditor(ro){
 const rs=reqsOf(S),n=rs.length;
 const nCore=rs.filter(isCore).length;
 const coreRow=(r,i)=>{const [lo,hi]=reqBounds(r);return `<li class="req-ed req-core"><span class="req-ed-n" aria-hidden="true">${i+1}</span><div class="req-ed-main"><div class="req-core-name"><strong>${esc(r.n)}</strong>${badge('Core','ok','lock')}</div><p class="fine">${esc(r.desc)}</p></div><div class="req-ed-side"><label class="wrow"><span>Emphasis<small>${lo}–${hi}%</small></span><input class="input" data-weight="${i}" aria-label="${esc(r.n)} emphasis" type="number" ${ro} min="${lo}" max="${hi}" value="${S.w[i]??''}"></label></div></li>`;};
 const row=(r,i)=>{if(isCore(r))return coreRow(r,i);const [lo,hi]=reqBounds(r),label=esc(r.n||`requirement ${i+1}`);return `<li class="req-ed"><span class="req-ed-n" aria-hidden="true">${i+1}</span><div class="req-ed-main"><label class="field"><span>Name</span><input class="input" data-req="n" data-i="${i}" value="${esc(r.n)}" maxlength="60" placeholder="e.g. Reporting and dashboards" ${ro}></label><label class="field"><span>What evidence shows this</span><input class="input" data-req="desc" data-i="${i}" value="${esc(r.desc)}" maxlength="160" placeholder="e.g. A dashboard other people rely on to plan work" ${ro}></label><div class="req-tag" id="req-tag-${i}">${roleTag(r)}</div><div class="req-flag" id="req-flag-${i}">${reqFlag(r)}</div></div><div class="req-ed-side"><label class="wrow"><span>Emphasis<small>${lo}–${hi}%</small></span><input class="input" data-weight="${i}" aria-label="${label} emphasis" type="number" ${ro} min="${lo}" max="${hi}" value="${S.w[i]??''}"></label><div class="req-ed-moves"><button class="icon-btn" data-act="req-up" data-id="${i}" aria-label="Move ${label} up" ${ro||i<=nCore?'disabled':''}>↑</button><button class="icon-btn" data-act="req-down" data-id="${i}" aria-label="Move ${label} down" ${ro||i===n-1?'disabled':''}>↓</button><button class="icon-btn" data-act="req-remove" data-id="${i}" aria-label="Remove ${label}" ${ro?'disabled':''}>${icon('close')}</button></div></div></li>`;};
 return `<div class="sheet req-editor" id="req-editor"><div class="row between"><h2>Requirements</h2><span class="fine">4 core · ${n-nCore} of ${ROLE_MAX} your own</span></div><p class="fine">Every job is read against the four core AI-readiness requirements. Add up to ${ROLE_MAX} of your own for this role. Each requirement is assessed on its own. Emphasis shows how much each one matters to this job; it never adds up to an overall score and never orders candidates.</p>${S.pub&&!S.closed?`<p class="callout">${icon('info')}<span>Candidates and reviewers keep seeing the published requirements until you update the job.</span></p>`:''}${n?`<ol class="req-ed-list">${rs.map(row).join('')}</ol>`:'<p class="fine req-empty">No requirements yet. Add the suggestions that fit, or write your own.</p>'}<div class="row between req-ed-foot">${btn('Add your own requirement','req-add',{class:'small',icon:'plus',disabled:!!ro||n-nCore>=ROLE_MAX})}<span id="weight-status" class="fine"></span>${ro?'':'<button type="button" class="link" data-act="req-balance">Spread evenly</button>'}</div><div id="req-suggest">${suggestMarkup(ro)}</div></div>`;
}
function paintReqs(){
 const rs=reqsOf(S);rs.forEach((r,i)=>{const el=$('#req-flag-'+i);if(el)el.innerHTML=reqFlag(r);const tag=$('#req-tag-'+i);if(tag&&!isCore(r))tag.innerHTML=roleTag(r);});
 const sug=$('#req-suggest');if(sug)sug.innerHTML=suggestMarkup(S.closed);
}
function reqInput(t){const r=reqsOf(S)[Number(t.dataset.i)];if(!r||isCore(r)||S.closed)return;editJob();r[t.dataset.req]=t.value;paintJob();}
// Adding or removing changes how 100% splits, so emphasis is spread evenly again and the recruiter adjusts from there.
function changeReqs(fn,msg){if(S.closed)return;editJob();S.reqs=cloneJson(reqsOf(S));fn(S.reqs);if(msg)S.w=balancedWeights(S.reqs);render();paintJob();if(msg)toast(msg);}
const newReqId=()=>'q'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const SPREAD='Emphasis spread evenly. Adjust it if some requirements matter more.';
TB.actions['req-add']=()=>{if(roleReqs(S).length>=ROLE_MAX)return;changeReqs(rs=>rs.push({id:newReqId(),n:'',desc:''}),SPREAD);$(`[data-req="n"][data-i="${S.reqs.length-1}"]`)?.focus?.();};
function addSuggestion(k,edit){const l=libReq(k);if(!l||CORE_KEYS.includes(k)||roleReqs(S).length>=ROLE_MAX)return;changeReqs(rs=>rs.push({id:newReqId(),n:l.n,desc:l.desc}),SPREAD);if(edit)$(`[data-req="n"][data-i="${S.reqs.length-1}"]`)?.focus?.();}
TB.actions['req-sug-add']=(b,k)=>addSuggestion(k,false);
TB.actions['req-sug-edit']=(b,k)=>addSuggestion(k,true);
TB.actions['req-sug-dismiss']=(b,k)=>{dismissedSugs.add(k);const el=$('#req-suggest');if(el)el.innerHTML=suggestMarkup(S.closed);};
TB.actions['req-remove']=(b,id)=>{const i=Number(id);if(!reqsOf(S)[i]||isCore(reqsOf(S)[i]))return;changeReqs(rs=>rs.splice(i,1),SPREAD);};
const moveReq=(i,d)=>{const j=i+d,rs=reqsOf(S);if(!rs[i]||!rs[j]||isCore(rs[i])||isCore(rs[j])||S.closed)return;editJob();S.reqs=cloneJson(rs);[S.reqs[i],S.reqs[j]]=[S.reqs[j],S.reqs[i]];[S.w[i],S.w[j]]=[S.w[j],S.w[i]];render();paintJob();};
TB.actions['req-up']=(b,id)=>moveReq(Number(id),-1);
TB.actions['req-down']=(b,id)=>moveReq(Number(id),1);
TB.actions['req-balance']=()=>{if(S.closed)return;editJob();S.w=balancedWeights(reqsOf(S));render();paintJob();};
