// The hiring manager's view: recruiters share a candidate's masked evidence with a hiring manager on the job,
// teammates comment on the evidence, and anyone on the job can compare 2 or 3 candidates side by side.
// Privacy rule: a share is a pointer to (candidate, job), never a copy of identity. The manager's screens render
// the masked view only and never read S.revealed for identity, because a reveal belongs to one recruiter,
// one company and one job (spec 6.5). Even after the recruiter reveals, the manager still sees "Candidate #id".
// Reveal rule: a hiring manager can't reveal. They can ask the recruiter who shared the candidate to talk to the
// person; the recruiter decides, and if they choose Interested it is their own logged, one-job reveal.
// Comment rule: comments are employer-internal (types 'share' and 'comment' are in EMPLOYER_ONLY), stay on the
// evidence, and are refused when they describe the person (requirements.js person wording plus a few comment rules).
// Compare rule (spec 1a): per-requirement cells only, no combined score, no winner, no sorting by score. Columns keep
// the neutral order whatever order they were picked in, and "No evidence" / "Not assessed yet" are gaps, not low scores.
globalThis.TB??={modals:{},actions:{},forms:{}};
const HM_ROLE='Hiring manager';
const REVEAL_ROLES=['Admin','Recruiter'];
const COMMENT_MAX=280,COMPARE_MAX=3;
const isHM=m=>!!m&&m.role===HM_ROLE;
const demoManager=()=>({id:'t3',name:'Morgan Hale',email:'morgan@northfieldfreight.example',role:HM_ROLE,status:'active',jobIds:['j1']});
// A demo share so the manager's inbox has something in it on first look. It names a candidate number and a job, nothing else.
const demoShares=()=>[{id:'sh-demo',cid:'1193',jobId:'j1',jobTitle:'Support Automation Engineer',to:'t3',toName:'Morgan Hale',from:'t1',fromName:'Sam Rivera',at:'2026-11-07T16:20:00.000Z',ask:null}];
const demoComments=()=>[{id:'cm-demo',cid:'1193',jobId:'j1',about:'',aboutName:'Overall',by:'t1',byName:'Sam Rivera',byRole:'Admin',text:'The exceptions routing work is the clearest evidence here. Nothing approved yet shows a measured outcome.',at:'2026-11-07T16:20:00.000Z'}];
// Older saved workspaces get the demo hiring manager once; removing them afterwards sticks.
function ensureManagerDemo(){
 S.shares??=[];S.comments??=[];S.cmp??={};
 if(S.hmSeeded)return;S.hmSeeded=true;
 if(S.company?.name==='Northfield Freight'&&Array.isArray(S.team)&&!S.team.some(isHM)){S.team.push(demoManager());if(!S.shares.length){S.shares=demoShares();S.comments=demoComments();}}
}
const onJob=(m,jobId)=>!!m&&m.status==='active'&&!m.pending&&(m.jobIds||['all']).some(x=>x==='all'||x===jobId);
const managerMember=()=>(S.team||[]).find(m=>m.id===S.mgrId&&isHM(m)&&m.status==='active')||(S.team||[]).find(m=>isHM(m)&&m.status==='active')||null;
// Who is looking: the hiring manager in their workspace, otherwise the signed-in recruiter (you).
const viewerMember=()=>S.role==='manager'?managerMember():((S.team||[]).find(m=>m.you)||(S.team||[])[0]||null);
const viewerMayReveal=()=>{if(S.role==='manager')return false;const m=viewerMember();return !m||REVEAL_ROLES.includes(m.role);};
const companyOpen=()=>S.company.status==='approved';
const jobOf=id=>allJobs().find(j=>j.id===id)||null;
const cfgFor=jobId=>jobId===S.jobId?reviewConfig():liveOf(jobOf(jobId));
const hmsFor=jobId=>(S.team||[]).filter(m=>isHM(m)&&onJob(m,jobId));
const firstName=n=>String(n||'').split(/\s+/)[0]||'the recruiter';

/* ---------- sharing ---------- */
const sharesTo=id=>(S.shares||[]).filter(s=>s.to===id).sort((a,b)=>new Date(b.at)-new Date(a.at));
const shareOf=id=>(S.shares||[]).find(s=>s.id===id)||null;
function shareLive(sh){
 const m=(S.team||[]).find(x=>x.id===sh.to),j=jobOf(sh.jobId);
 if(!onJob(m,sh.jobId))return 'Your access to this job ended.';
 if(!companyOpen())return 'Candidate evidence is paused for your company.';
 if(!j||!j.pub||j.closed)return 'The job closed, so this shared evidence is no longer available.';
 if(!allCandidates().some(c=>c.id===sh.cid))return 'This candidate’s evidence is no longer available for this job.';
 return '';
}
// The share record carries a candidate number and a job. It has no field for a name, profile or source.
function shareCandidate(cid,toId,note=''){
 const me=viewerMember(),m=(S.team||[]).find(x=>x.id===toId);
 if(!viewerMayReveal())return 'Only the recruiter on this job can share a candidate.';
 if(!companyOpen()||!S.pub||S.closed)return 'Share from a published, open job.';
 if(!allCandidates().some(c=>c.id===cid))return 'This candidate isn’t available for this job.';
 if(!isHM(m))return 'Choose a hiring manager.';
 if(!onJob(m,S.jobId))return `${m.name} doesn’t have access to this job. Give them access in Admin first.`;
 if((S.shares||[]).some(s=>s.cid===cid&&s.jobId===S.jobId&&s.to===toId))return `Already shared with ${m.name}.`;
 const text=String(note||'').trim();if(text){const err=commentError(text);if(err)return err;}
 const at=new Date().toISOString();
 S.shares??=[];S.shares.unshift({id:'sh'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),cid,jobId:S.jobId,jobTitle:reviewConfig().jobTitle||S.jobTitle,to:m.id,toName:m.name,from:me?.id||'t1',fromName:me?.name||'Sam Rivera',at,ask:null});
 if(text)pushComment({cid,jobId:S.jobId,about:'',text,by:me});
 activity('share',`Shared Candidate #${cid} with ${m.name}`,{cid,jobId:S.jobId,note:`${m.name} sees the masked evidence only.`});
 return '';
}
// A hiring manager asks the recruiter who shared the candidate to talk to the person. Nothing is revealed by asking.
function askReveal(shareId){
 const sh=shareOf(shareId),me=managerMember();
 if(!sh||S.role!=='manager'||!me||sh.to!==me.id)return 'Only the hiring manager it was shared with can ask.';
 const why=shareLive(sh);if(why)return why;
 if(sh.ask)return 'Already asked.';
 sh.ask={at:new Date().toISOString()};
 activity('share',`${me.name} asked ${sh.fromName} to talk to Candidate #${sh.cid}`,{cid:sh.cid,jobId:sh.jobId});
 return '';
}
const revealedFor=(cid,jobId)=>jobId===S.jobId?S.revealed[cid]:jobOf(jobId)?.revealed?.[cid];
const openAsks=()=>(S.shares||[]).filter(s=>s.jobId===S.jobId&&s.ask&&!s.ask.declined&&!S.revealed[s.cid]&&!shareLive(s));

/* ---------- comments ---------- */
// Comments that describe the person, guess at identity or judge character are refused. Requirements' rules come first.
const COMMENT_RULES=[
 [/\b(he|she|him|her|his|hers|himself|herself|guy|girl|lady|gentleman)\b/i,'the person, and their gender isn’t something the evidence shows. Call them “the candidate”'],
 [/\b(smart|intelligent|bright|clever|lazy|arrogant|humble|confident|shy|nice|weird|awkward|accent|good hire|great hire|bad hire|fit|qualified|overqualified|underqualified|seems like a)\b/i,'a judgment about the person'],
 [/\b(linkedin|github profile|i think (?:this|they|it) is|i know (?:them|this person)|recogni[sz]e (?:them|this person|the name))\b/i,'who the person might be, and identity stays masked']
];
function commentError(text){
 const t=String(text||'').trim();
 if(!t)return 'Write a comment first.';
 if(t.length>COMMENT_MAX)return `Keep it to ${COMMENT_MAX} characters.`;
 if(/https?:\/\/|www\.|\S+@\S+\.\S+|(^|\s)@\w|\.(com|io|dev|org|net)\b/i.test(t))return 'Leave out links, emails and handles. Identity stays masked.';
 const hit=personWording({n:t,desc:''});
 if(hit)return `“${hit.word}” is about ${hit.what}, not the work. Say what the evidence shows or what’s missing.`;
 for(const [re,what] of COMMENT_RULES){const m=t.match(re);if(m)return `“${m[0]}” is about ${what}. Comment on what the evidence shows or what’s missing.`;}
 return '';
}
const canSeeCandidate=(m,cid,jobId)=>isHM(m)?(S.shares||[]).some(s=>s.to===m.id&&s.cid===cid&&s.jobId===jobId&&!shareLive(s)):onJob(m,jobId)&&companyOpen()&&!!jobOf(jobId)?.pub&&!jobOf(jobId)?.closed&&allCandidates().some(c=>c.id===cid);
function pushComment({cid,jobId,about,text,by}){
 const r=about?reqsOf(cfgFor(jobId)).find(d=>reqKey(d)===about):null;
 S.comments??=[];S.comments.push({id:'cm'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),cid,jobId,about:r?about:'',aboutName:r?r.n:'Overall',by:by?.id||'',byName:by?.name||'',byRole:by?.role||'',text,at:new Date().toISOString()});
 activity('comment',`${by?.name||'A teammate'} commented on Candidate #${cid}`,{cid,jobId});
}
// One path for every comment: the author must be on the job and able to see the candidate, and the words must be about the work.
function addComment({cid,jobId=S.jobId,about='',text}){
 const by=viewerMember();
 if(!by||!onJob(by,jobId))return 'Only teammates on this job can comment.';
 if(!canSeeCandidate(by,cid,jobId))return 'This candidate isn’t available to you for this job.';
 if(about&&!reqsOf(cfgFor(jobId)).some(d=>reqKey(d)===about))return 'Choose a requirement from this job.';
 const t=String(text||'').trim(),err=commentError(t);if(err)return err;
 pushComment({cid,jobId,about,text:t,by});return '';
}
const commentsFor=(cid,jobId)=>(S.comments||[]).filter(c=>c.cid===cid&&c.jobId===jobId);
const COMMENT_NOTE='Comment on the evidence: what the work shows, what’s missing, what you’d ask about. Not on the person. Comments stay with your team and never reach the candidate.';
const commentItem=c=>`<li class="cmt"><div class="cmt-meta"><strong>${esc(c.byName)}</strong><span>${esc(c.byRole)} · ${prettyTime(c.at)}</span>${c.about?`<span class="cmt-about">${esc(c.aboutName)}</span>`:''}</div><p>${esc(c.text)}</p></li>`;
const commentList=(list,emptyText='')=>list.length?`<ul class="cmt-list">${list.map(commentItem).join('')}</ul>`:emptyText?`<p class="fine">${emptyText}</p>`:'';
function commentForm(cid,jobId,cfg){
 const me=viewerMember();if(!me||!canSeeCandidate(me,cid,jobId))return '';
 return `<form id="comment-form" class="cmt-form"><input type="hidden" name="cid" value="${esc(cid)}"><input type="hidden" name="job" value="${esc(jobId)}"><p class="cmt-note">${icon('info')}<span>${COMMENT_NOTE}</span></p><div class="cmt-row"><label class="field"><span>About</span><select name="about"><option value="">The evidence overall</option>${reqsOf(cfg).map(d=>`<option value="${esc(reqKey(d))}" ${S.cmtAbout===reqKey(d)?'selected':''}>${esc(d.n)}</option>`).join('')}</select></label><label class="field grow"><span>Comment</span><textarea class="input" name="text" rows="2" maxlength="${COMMENT_MAX}" placeholder="e.g. The routing write-up shows the rules but not how they were tested."></textarea></label></div><div id="comment-error" class="error" role="alert"></div><div class="row end"><span class="fine">As ${esc(me.name)} · ${esc(me.role)}</span><button class="btn primary small" type="submit">Add comment</button></div></form>`;
}
function commentsPanel(c,jobId,cfg){
 const all=commentsFor(c.id,jobId),overall=all.filter(x=>!x.about),byReq=reqsOf(cfg).map(d=>[d,all.filter(x=>x.about===reqKey(d))]).filter(([,l])=>l.length);
 const shared=(S.shares||[]).filter(s=>s.cid===c.id&&s.jobId===jobId);
 return `<div class="cmt-panel">${shared.length?`<p class="fine">${shared.map(s=>`Shared with ${esc(s.toName)} ${prettyTime(s.at)}${s.ask?` · ${esc(firstName(s.toName))} asked to talk to this person`:''}`).join('<br>')}</p>`:''}<h3 class="sec">On the evidence overall</h3>${commentList(overall,'No overall comments yet.')}${byReq.map(([d,l])=>`<h3 class="sec">${esc(d.n)}</h3>${commentList(l)}`).join('')}${commentForm(c.id,jobId,cfg)}</div>`;
}
TB.forms['comment-form']=(f,fd)=>{
 const err=addComment({cid:String(fd.get('cid')),jobId:String(fd.get('job')),about:String(fd.get('about')||''),text:String(fd.get('text')||'')});
 if(err){const e=$('#comment-error');if(e)e.textContent=err;return;}
 S.cmtAbout=String(fd.get('about')||'');render();toast('Comment added. Only your team sees it.');
};

/* ---------- recruiter hooks ---------- */
const commentCount=c=>commentsFor(c.id,S.jobId).length;
const recruiterCommentsTab=c=>`<p class="fine">Your team’s notes on this evidence. Internal only: the candidate never sees them.</p>${commentsPanel(c,S.jobId,reviewConfig())}`;
const shareButton=c=>viewerMayReveal()&&S.pub&&!S.closed?btn('Share','share-hm',{id:c.id,icon:'user',class:'ghost'}):'';
const compareButton=c=>btn(cmpIds(cmpKey()).includes(c.id)?'In compare':'Compare','cmp-add',{id:c.id,icon:'grid',class:'ghost'});
function askCallout(c){
 const asks=openAsks().filter(s=>s.cid===c.id);if(!asks.length)return '';
 return `<p class="callout live">${icon('user')}<span>${asks.map(s=>esc(s.toName)).join(' and ')} asked you to talk to this person. Revealing is still your call, and it stays yours: they keep seeing the masked evidence.</span></p>`;
}
function askBanner(){
 const asks=openAsks();if(!asks.length)return '';
 return `<div class="ask-banner">${icon('user')}<div><strong>${asks.length===1?'A hiring manager asked you to talk to a candidate':`${asks.length} requests from hiring managers`}</strong>${asks.map(s=>`<span class="ask-row">${esc(s.toName)} · Candidate #${esc(s.cid)} · ${prettyTime(s.ask.at)} ${btn('Open','select',{id:s.cid,class:'small'})}${btn('Not now','ask-decline',{id:s.id,class:'ghost small'})}</span>`).join('')}</div></div>`;
}
TB.actions['ask-decline']=(b,id)=>{const sh=shareOf(id);if(!sh?.ask)return;sh.ask.declined=new Date().toISOString();activity('share',`Did not reveal Candidate #${sh.cid} for ${sh.toName} for now`,{cid:sh.cid,jobId:sh.jobId});render();toast(`${sh.toName} will see that you haven’t revealed this person for now.`);};
TB.actions['share-hm']=(b,id)=>openModal('share-hm',id);
TB.modals['share-hm']=m=>{
 const hms=hmsFor(S.jobId),done=new Set((S.shares||[]).filter(s=>s.cid===m.id&&s.jobId===S.jobId).map(s=>s.to));
 const privacy=`<p class="callout">${icon('shield')}<span>They see the masked evidence only: the requirements, excerpts and your team’s comments. No name, profile or source links, even if you’ve revealed this person. Your reveal stays yours.</span></p>`;
 if(!hms.length)return dialog(`Share Candidate #${esc(m.id)}`,`<p>No hiring manager has access to <strong>${esc(reviewConfig().jobTitle)}</strong> yet. Invite one from Admin with the Hiring manager role, or give an existing one access to this job.</p>${privacy}`,btn('Open Admin','nav',{id:'company'})+btn('Close','close-modal',{class:'primary'}));
 return dialog(`Share Candidate #${esc(m.id)} with a hiring manager`,`<form id="share-form"><input type="hidden" name="cid" value="${esc(m.id)}"><fieldset class="field"><legend>Hiring manager</legend><div class="choices">${hms.map((h,i)=>`<label class="choice"><input type="radio" name="to" value="${esc(h.id)}" ${i===0?'checked':''} ${done.has(h.id)?'disabled':''}><span><strong>${esc(h.name)}</strong><small>${done.has(h.id)?'Already shared':esc(h.email)}</small></span></label>`).join('')}</div></fieldset><label class="field"><span>Note <em>(optional)</em></span><textarea class="input" name="note" rows="2" maxlength="${COMMENT_MAX}" placeholder="e.g. Look at the routing evidence; the evaluation side is thin."></textarea><small>Added as an overall comment. Keep it on the evidence.</small></label>${privacy}<div id="share-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Share masked evidence</button></div></form>`);
};
TB.forms['share-form']=(f,fd)=>{
 const cid=String(fd.get('cid')),to=String(fd.get('to')||''),err=shareCandidate(cid,to,String(fd.get('note')||''));
 if(err){const e=$('#share-error');if(e)e.textContent=err;return;}
 const m=S.team.find(x=>x.id===to);closeModal();render();toast(`Shared with ${m.name}. They see the masked evidence only.`);
};

/* ---------- compare ---------- */
const cmpKey=(jobId=S.jobId)=>`${viewerMember()?.id||'you'}:${jobId}`;
const cmpIds=key=>(S.cmp||{})[key]||[];
function cmpToggle(key,id,pool){
 S.cmp??={};const cur=cmpIds(key).filter(x=>pool.includes(x));
 if(cur.includes(id)){S.cmp[key]=cur.filter(x=>x!==id);return '';}
 if(cur.length>=COMPARE_MAX)return `Compare holds up to ${COMPARE_MAX}. Remove one first.`;
 if(!pool.includes(id))return 'That candidate isn’t available to compare for this job.';
 S.cmp[key]=[...cur,id];return '';
}
// Who can be compared: for a recruiter, everyone listed for the job; for a hiring manager, only what was shared with them.
function cmpPool(jobId){
 const me=viewerMember();
 if(S.role==='manager'){const ids=new Set(sharesTo(me?.id).filter(s=>s.jobId===jobId&&!shareLive(s)).map(s=>s.cid));return allCandidates().filter(c=>ids.has(c.id));}
 return allCandidates();
}
// The job the compare page shows: for a hiring manager, a job with live shares to them.
const managerCmpJobs=()=>[...new Set(sharesTo(managerMember()?.id).filter(s=>!shareLive(s)).map(s=>s.jobId))].map(jobOf).filter(Boolean);
function cmpJobId(){if(S.role!=='manager')return S.jobId;const js=managerCmpJobs();return js.some(j=>j.id===S.mCmpJob)?S.mCmpJob:js[0]?.id||null;}
// Columns always follow the neutral order of the pool, never the order they were picked in and never a score.
const cmpColumns=(jobId,key)=>{const sel=new Set(cmpIds(key));return cmpPool(jobId).filter(c=>sel.has(c.id));};
// rated=false (the job's state has AI ratings off): the cited excerpt only, never a score or a gap-as-score.
function cmpCell(c,d,rated=true){
 if(!rated)return reeval(c)?`<span class="gap">Being updated after a change</span>`:evidenceCell(c,d);
 if(reeval(c))return `<span class="gap">Being re-evaluated</span><small class="cmp-why">Scores return when the new assessment is ready.</small>`;
 const a=assess(c,d);
 if(a.state==='unassessed')return `<span class="gap unassessed">${NOT_ASSESSED}</span><small class="cmp-why">A gap in the assessment, not a low rating.</small>`;
 if(a.state==='gap')return `<span class="gap">No evidence</span><small class="cmp-why">Nothing approved covers this yet. That’s a gap, not a low rating.</small>`;
 return `<span class="pips" aria-hidden="true">${[1,2,3,4].map(n=>`<i class="${a.score>=n?'on':''}"></i>`).join('')}</span><b>${a.score}/4</b><span class="conf ${a.conf.toLowerCase()}">${a.conf} confidence</span>${a.v?.[0]?`<small class="cmp-why">${esc(a.v[0])}</small>`:''}`;
}
function cmpIdentity(c,jobId){
 if(S.role!=='manager'&&jobId===S.jobId&&S.revealed[c.id])return badge('Revealed to you','ok');
 return `${bar()}<span class="fine">Identity hidden</span>`;
}
function compareTable(jobId,cfg,cols){
 const rs=reqsOf(cfg),w=weightsOf(cfg),rated=cfgRatings(cfg);
 return `<div class="grid-wrap cmp-wrap"><table class="grid-t cmp-t ${rated?'':'ev-grid'}"><caption class="sr">Evidence for each requirement, side by side. Candidates are in a neutral order. Each requirement is read on its own.</caption><thead><tr><th scope="col">Requirement</th>${cols.map(c=>`<th scope="col"><span class="cmp-head"><strong>Candidate #${esc(c.id)}</strong><span class="cmp-ident">${cmpIdentity(c,jobId)}</span><small>${plural(c.n,'sample')} · ${plural(c.src,'source')}</small>${showRatings(c,cfg)?`<p class="cmp-sum">${esc(reeval(c)?'Being re-evaluated after a change.':c.sum)}</p>`:rated?`<p class="cmp-sum">${esc(aiCardText(c))}</p>`:''}<button class="link" data-act="cmp-open" data-id="${esc(c.id)}">Open</button></span></th>`).join('')}</tr></thead><tbody>${rs.map((d,i)=>`<tr><th scope="row"><span>${esc(d.n)}</span></th>${cols.map(c=>`<td data-label="Candidate #${esc(c.id)}">${cmpCell(c,d,showRatings(c,cfg))}${typeof hrCompareChips==='function'?hrCompareChips(c,d,jobId):''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function comparePage(){
 const mgr=S.role==='manager',sub='Pick 2 or 3 candidates for the same job and read their evidence per requirement, side by side.';
 if(mgr&&!managerMember())return `${head('Compare',sub)}${empty('No hiring manager on this team.','Invite one from Admin with the Hiring manager role.')}`;
 let jobId=S.jobId,cfg,picker='';
 if(mgr){
  const js=managerCmpJobs();
  if(!js.length)return `${head('Compare',sub)}${empty('Nothing to compare yet.','When a recruiter shares candidates with you, you can read them side by side here.',btn('Shared with you','nav',{id:'minbox',class:'primary'}))}`;
  jobId=cmpJobId();cfg=cfgFor(jobId);
  picker=js.length>1?`<div class="tabs line" role="group" aria-label="Job">${js.map(j=>`<button class="${j.id===jobId?'active':''}" data-act="m-cmp-job" data-id="${esc(j.id)}" aria-pressed="${j.id===jobId}">${esc(cfgFor(j.id).jobTitle)}</button>`).join('')}</div>`:`<p class="cmp-job">${icon('briefcase')}<strong>${esc(cfg.jobTitle)}</strong></p>`;
 }else{
  const gate=reviewGate();if(gate)return `${head('Compare',sub)}<div class="gate">${icon('lock')}<h2>${gate.title}</h2><p>${gate.desc}</p>${gate.cta}</div>`;
  cfg=reviewConfig();picker='';
 }
 const key=cmpKey(jobId),pool=cmpPool(jobId),cols=cmpColumns(jobId,key),sel=new Set(cols.map(c=>c.id)),full=sel.size>=COMPARE_MAX;
 // Only what was picked is shown: never a list of the whole pool, which can run to hundreds.
 const picked=cols.length?`<div class="cmp-sel" aria-label="Picked to compare">${cols.map(c=>`<span class="cmp-chip">#${esc(c.id)}<button class="cmp-x" data-act="cmp-toggle" data-id="${esc(c.id)}" aria-label="Remove #${esc(c.id)} from compare">${icon('close')}</button></span>`).join('')}${btn('Clear','cmp-clear',{class:'small cmp-clear-btn'})}</div>`:'';
 const body=!pool.length?empty('No candidates for this job.',mgr?'Candidates appear here once a recruiter shares them with you.':'Candidates appear here once their evidence is available for the job.'):cols.length<2?`<div class="cmp-empty">${icon('grid')}<p>${cols.length?'Add one or two more to compare.':`Pick 2 or ${COMPARE_MAX} candidates to read side by side.`}</p>${mgr?'':`<p class="fine">Use the Compare button on each profile in Review, or add by ID above.</p>${btn('Pick in Review','nav',{id:'review',class:'primary small'})}`}</div>`:compareTable(jobId,cfg,cols);
 const subline=`<span class="cmp-subjob">${mgr?`<strong>${esc(cfg.jobTitle)}</strong>`:jobPicker()}</span> · Up to ${COMPARE_MAX} side by side.`;
 return `${head('Compare',subline,pool.length?`<div class="cmp-head-tools">${cmpAddControl(jobId,full)}${picked}</div>`:'')}${mgr&&managerCmpJobs().length>1?picker:''}${cfg&&!cfgRatings(cfg)&&pool.length?ratingsOffNote(cfg):''}${body}<p class="fine ruled">${cfg&&!cfgRatings(cfg)?'Each requirement is read on its own. There is no automatic decision.':`Each requirement is read on its own. There is no overall score and no automatic decision. “No evidence” and “${NOT_ASSESSED}” are gaps in what’s been shared or assessed, not low ratings.`}</p>`;
}
// Adding to compare scales to hundreds of candidates: search by ID, plus short lists the viewer made themselves.
// Nothing here filters or orders by score; results keep the neutral order.
let cmpQuery='';
const CMP_LIST_MAX=8;
const cmpOpt=(c,rated=true)=>`<li><button class="cmp-opt" data-act="cmp-toggle" data-id="${esc(c.id)}"><span class="cmp-opt-main"><strong>#${esc(c.id)}</strong><span class="cmp-opt-sum">${esc(rated?c.sum:evidenceCountLine(c))}</span></span>${icon('plus')}</button></li>`;
function cmpResults(jobId){
 if(!jobId)return '';
 const pool=cmpPool(jobId),sel=new Set(cmpIds(cmpKey(jobId))),q=cmpQuery.trim().replace(/^#/,'');
 if(!q){
  const groups=cmpShortcuts(pool,sel);
  const tip=S.role==='manager'?'':'<p class="fine cmp-tip">Or pick while you read: every profile in Review has a Compare toggle.</p>';
  return groups.length?groups.map(g=>`<div class="cmp-group"><h3>${esc(g.label)} <i>${g.list.length}</i></h3><ul class="cmp-opts">${g.list.slice(0,CMP_LIST_MAX).map(c=>cmpOpt(c,cfgRatings(cfgFor(jobId)))).join('')}</ul>${g.list.length>CMP_LIST_MAX?`<p class="fine">${g.list.length-CMP_LIST_MAX} more. Type an ID to find them.</p>`:''}</div>`).join('')+tip:`<p class="fine cmp-none">Type a candidate ID.</p>${tip}`;
 }
 const hits=pool.filter(c=>c.id.includes(q)&&!sel.has(c.id));
 if(!hits.length)return '<p class="fine cmp-none">No candidate with that ID for this job.</p>';
 return `<ul class="cmp-opts">${hits.slice(0,CMP_LIST_MAX).map(c=>cmpOpt(c,cfgRatings(cfgFor(jobId)))).join('')}</ul>${hits.length>CMP_LIST_MAX?`<p class="fine">${hits.length-CMP_LIST_MAX} more match. Type more of the ID.</p>`:''}`;
}
function cmpShortcuts(pool,sel){
 const groups=S.role==='manager'?[['Shared with you',pool.map(c=>c.id)]]:[['Saved',S.saved||[]],['Revealed to you',Object.keys(S.revealed||{})]];
 return groups.map(([label,ids])=>({label,list:pool.filter(c=>ids.includes(c.id)&&!sel.has(c.id))})).filter(g=>g.list.length);
}
// A compact search in the page header, like Review's "Find an ID". Its dropdown holds the short lists when empty.
function cmpAddControl(jobId,full){
 return `<div class="cmp-add-wrap"><label class="search candidate-search cmp-search">${icon('search')}<input id="cmp-search" aria-label="Add a candidate by ID" placeholder="${full?`Compare holds ${COMPARE_MAX}`:'Add by ID'}" value="${esc(cmpQuery)}" autocomplete="off" ${full?'disabled':''}></label>${full?'':`<div id="cmp-results" class="cmp-pop" aria-live="polite">${cmpResults(jobId)}</div>`}</div>`;
}
/* ---------- compare from the review list ---------- */
function cmpCardToggle(id){
 if(S.role!=='recruiter'||!S.jobId)return '';
 const ids=cmpIds(cmpKey(S.jobId)),on=ids.includes(id),full=!on&&ids.length>=COMPARE_MAX;
 if(full)return `<button class="cand-cmp" disabled aria-disabled="true" title="Compare holds ${COMPARE_MAX}. Remove one to add another." aria-label="Add #${esc(id)} to compare (compare is full)">${icon('plus')}Compare</button>`;
 return `<button class="cand-cmp ${on?'on':''}" data-act="cmp-add" data-id="${esc(id)}" aria-pressed="${on}" aria-label="${on?'Remove':'Add'} #${esc(id)} ${on?'from':'to'} compare">${icon(on?'check':'plus')}${on?'Comparing':'Compare'}</button>`;
}
function compareStrip(){
 if(S.role!=='recruiter'||!S.jobId)return '';
 const ids=cmpColumns(S.jobId,cmpKey(S.jobId)).map(c=>c.id);if(!ids.length)return '';
 const full=ids.length>=COMPARE_MAX;
 return `<div class="cmp-strip ${full?'is-full':''}" role="region" aria-label="Compare" aria-live="polite"><span><strong>${full?`Compare is full · ${COMPARE_MAX} of ${COMPARE_MAX}`:`Comparing ${ids.length} of ${COMPARE_MAX}`}</strong><span class="cmp-strip-ids">${ids.map(id=>'#'+esc(id)).join(', ')}</span>${full?'<span class="cmp-strip-note">Remove one to add another.</span>':ids.length<2?'<span class="cmp-strip-note">Pick one or two more.</span>':''}</span><span class="row">${btn('Clear','cmp-clear',{class:'small'})}${btn('Compare','nav',{id:'compare',class:'primary small',disabled:ids.length<2})}</span></div>`;
}
TB.actions['cmp-toggle']=(b,id)=>{const jobId=cmpJobId();if(!jobId)return;const err=cmpToggle(cmpKey(jobId),id,cmpPool(jobId).map(c=>c.id));render();if(err)toast(err);};
TB.actions['cmp-clear']=()=>{const jobId=cmpJobId();S.cmp??={};S.cmp[cmpKey(jobId)]=[];render();};
TB.actions['m-cmp-job']=(b,id)=>{S.mCmpJob=id;render();};
TB.actions['cmp-add']=(b,id)=>{
 const jobId=S.role==='manager'?shareOf(S.mSel)?.jobId:S.jobId;if(!jobId)return;if(S.role==='manager')S.mCmpJob=jobId;
 const key=cmpKey(jobId),pool=cmpPool(jobId).map(c=>c.id),had=cmpIds(key).includes(id);
 const err=cmpToggle(key,id,pool);render();if(err)return toast(err);
 const n=cmpIds(key).length,open={label:'Open compare',act:'nav',id:S.role==='manager'?'mcompare':'compare'};toast(had?`Removed from compare (${n} of ${COMPARE_MAX}).`:n>=COMPARE_MAX?`${COMPARE_MAX} of ${COMPARE_MAX} picked. Compare is full: open it, or remove one to add another.`:`Added to compare (${n} of ${COMPARE_MAX}).`,n>=2&&!had?open:undefined);
};
TB.actions['cmp-open']=(b,id)=>{
 if(S.role==='manager'){const sh=sharesTo(managerMember()?.id).find(s=>s.cid===id&&s.jobId===(S.mCmpJob||s.jobId));if(sh){S.mSel=sh.id;S.mTab='overview';}go('/manager/inbox');return;}
 noteView(id);S.view='list';S.sel=id;S.detailTab='overview';go('/recruiter/review');
};

/* ---------- hiring manager workspace ---------- */
const managerPage=()=>S.mpage==='mcompare'?comparePage():S.mpage==='mreqs'?managerRqPage():inboxPage();
function managerGate(){
 if(!managerMember())return {title:'No hiring manager on this team',desc:'Invite one from Admin with the Hiring manager role. Then come back here to see their view.'};
 if(!companyOpen())return {title:'Candidate evidence is paused',desc:'Your company needs to be approved before anyone on the team reads candidate evidence.'};
 return null;
}
function inboxPage(){
 const sub='Candidates your recruiters shared with you.';
 const gate=managerGate();if(gate)return `${head('Shared with you',sub)}<div class="gate">${icon('lock')}<h2>${gate.title}</h2><p>${gate.desc}</p></div>`;
 const me=managerMember(),items=sharesTo(me.id);
 if(!items.some(s=>s.id===S.mSel))S.mSel=innerWidth>720?items[0]?.id||null:null;
 const row=s=>{const why=shareLive(s),n=commentsFor(s.cid,s.jobId).length;return `<li><button class="cand ${s.id===S.mSel?'active':''}" data-act="m-open" data-id="${esc(s.id)}" aria-pressed="${s.id===S.mSel}"><span class="row between"><strong>Candidate #${esc(s.cid)}</strong>${why?badge('No longer available'):s.ask?badge(askState(s).label,askState(s).tone):''}</span><span>${esc(s.jobTitle)}</span><span class="cand-foot"><span>Shared by ${esc(s.fromName)} · ${prettyTime(s.at)}${n?` · ${plural(n,'comment')}`:''}</span></span></button></li>`;};
 const list=items.length?(typeof inboxList==='function'?inboxList(items,row):`<ul class="cand-list">${items.map(row).join('')}</ul>`):empty('Nothing shared yet.','When a recruiter shares a candidate’s evidence with you, it appears here.');
 const sh=shareOf(S.mSel);if(sh)managerViewed(sh);
 return `${head('Shared with you',sub)}<div class="review ${sh?'has-sel':''}"><section class="cands" aria-label="Shared candidates">${list}</section><section class="detail" id="review-detail" aria-label="Selected candidate">${sh?managerDetail(sh):empty('Pick a candidate.','Open one to read the evidence and your team’s comments.')}</section></div>`;
}
function askState(sh){
 const r=revealedFor(sh.cid,sh.jobId),who=firstName(sh.fromName);
 if(r)return {label:`${who} is talking to them`,tone:'ok',text:`${esc(sh.fromName)} chose Interested ${prettyTime(r.at)} and sets up next steps. The name stays with ${esc(who)}, so it isn’t shown here.`};
 if(sh.ask?.declined)return {label:'Not revealed for now',tone:'',text:`${esc(sh.fromName)} hasn’t revealed this person for now. Talk to ${esc(who)} if you’d like to know why.`};
 if(sh.ask)return {label:`Asked ${who}`,tone:'live',text:`You asked ${esc(sh.fromName)} ${prettyTime(sh.ask.at)}. ${esc(who)} decides whether to reveal.`};
 return null;
}
function managerReqs(c,cfg,jobId){
 const all=commentsFor(c.id,jobId);
 const hr=d=>typeof hrPanel==='function'?hrPanel(c,cfg,d,jobId):'';
 const cmts=d=>{const cm=all.filter(x=>x.about===reqKey(d));return `${cm.length?`<div class="req-cmts">${commentList(cm)}</div>`:''}<div class="req-act">${btn('Comment on this','m-comment-on',{id:reqKey(d),class:'ghost small'})}</div>`;};
 const reqCmts=d=>hr(d)+cmts(d);
 if(!showRatings(c,cfg))return `${ratingsOffReason(cfg)}${evidenceByReq(c,cfg,reqCmts)}`;
 return `<p class="fine">Each rating includes its rationale, confidence and the supporting excerpt. Your team’s comments sit under each requirement.</p>${jobRows(c,cfg).map(row=>{const {d,score,v,conf,na,w}=row,cm=all.filter(x=>x.about===reqKey(d));if(typeof hrAiHidden==='function'&&hrAiHidden(c,cfg,d,jobId))return hrGatedRow(c,cfg,d,jobId,'',cmts(d));return `<div class="req ${na?'is-na':''}"><div class="req-top"><div><h4>${esc(d.n)}</h4>${d.desc?`<p class="req-what">${esc(d.desc)}</p>`:''}<p>${esc(na?naNote:v?.[0]||'No approved evidence for this requirement.')}</p></div><div class="score"><b>${scoreText(row)}</b>${na?'':`<span class="pips" aria-label="${esc(d.n)}: ${score===null?'no evidence':score+' of 4'}">${[1,2,3,4].map(n=>`<i class="${score!==null&&score>=n?'on':''}"></i>`).join('')}</span>`}<small>${conf?`<span class="conf ${conf.toLowerCase()}">${conf} confidence</span> · `:''}${w}% emphasis</small></div></div>${na?'':`<details><summary>See the evidence</summary>${v?.[2]?`<blockquote class="excerpt">${masked(v[2])}</blockquote><p class="fine">${esc(v[1])}</p>`:'<p class="fine">No supporting excerpt is approved.</p>'}</details>`}${hr(d)}${cm.length?`<div class="req-cmts">${commentList(cm)}</div>`:''}<div class="req-act">${btn('Comment on this','m-comment-on',{id:reqKey(d),class:'ghost small'})}</div></div>`;}).join('')}`;
}
// Never the revealed branch of sources(): the demo candidate's excerpts are shown with their source hidden.
const maskedSources=c=>c.id==='4821'?`<p class="fine">Exactly the versions the candidate approved. Source names and links stay hidden.</p>${c.rows.map(r=>excerptCard({...r,host:'Source hidden',url:''})).join('')}`:sources(c);
function managerDetail(sh){
 const why=shareLive(sh);
 if(why)return `<article class="profile"><header class="profile-head"><div><h2>Candidate #${esc(sh.cid)}</h2><p class="fine">${esc(sh.jobTitle)} · shared by ${esc(sh.fromName)}</p></div></header><p class="callout">${icon('lock')}<span>${esc(why)}</span></p></article>`;
 const c=candidateById(sh.cid),cfg=cfgFor(sh.jobId),rated=showRatings(c,cfg),t=S.mTab||'overview',n=commentsFor(c.id,sh.jobId).length;
 const tabs=[['overview','Overview'],['criteria','Requirements'],['sources','Evidence',c.n],['comments','Comments',n],...hmInterviewTabs(sh)];
 const body=t==='interview'?hmInterviewTab(c,sh):t==='sources'?maskedSources(c):t==='comments'?commentsPanel(c,sh.jobId,cfg):reeval(c)?reevalNote:t==='criteria'?managerReqs(c,cfg,sh.jobId)+commentForm(c.id,sh.jobId,cfg):summary(c,!rated,cfg);
 const st=askState(sh),inCmp=cmpIds(cmpKey(sh.jobId)).includes(c.id);
 return `<button class="link back" data-act="m-back">${icon('back')}Shared with you</button><article class="profile">${profileHeader(c,true,cfg)}<p class="fine m-from">${esc(cfg.jobTitle)} · shared by ${esc(sh.fromName)} ${prettyTime(sh.at)} · read-only</p>${typeof altCallout==='function'?altCallout(c):''}${st?`<p class="callout ${st.tone}">${icon('user')}<span>${st.text}</span></p>`:''}${rated&&c.n<(cfg.min||2)?`<p class="callout warn">${icon('info')}<span>Not enough evidence yet: fewer than ${cfg.min||2} approved samples. This describes how much evidence exists, not the person’s qualifications.</span></p>`:''}<div class="tabs line" role="group" aria-label="Candidate detail">${tabs.map(([id,l,k])=>`<button class="${t===id?'active':''}" data-act="m-tab" data-id="${id}" aria-pressed="${t===id}">${l}${k!==undefined?`<i>${k}</i>`:''}</button>`).join('')}</div>${body}<p class="fine ruled">${rated?'Assessments describe the evidence, never the person. There is no overall score and no automatic decision.':'There is no automatic decision. People make every decision.'}</p><div class="actionbar">${st?'':btn(`Ask ${esc(firstName(sh.fromName))} to talk to this person`,'m-ask',{id:sh.id,class:'primary',icon:'user'})}${btn(inCmp?'In compare':'Compare','cmp-add',{id:c.id,icon:'grid',class:'ghost'})}<span class="grow"></span><span class="fine hint">You can’t reveal identity. Reveals stay with the recruiter.</span></div></article>`;
}
// The candidate sees that the company viewed their work, as with a recruiter's view. Once per job; nothing about who.
function managerViewed(sh){
 if(sh.cid!=='4821')return;
 if(S.activity.some(a=>a.type==='view'&&a.cid==='4821'&&a.jobId===sh.jobId))return;
 const job=allJobs().find(j=>j.id===sh.jobId)?.jobTitle||'';
 activity('view',`${S.company.name} viewed your work`,{cid:'4821',co:S.company.name,job,jobId:sh.jobId,note:`${job} · Your name stays hidden unless they choose Interested.`});
}
TB.actions['m-open']=(b,id)=>{S.mSel=id;S.mTab='overview';anchor=null;render();showDetail();};
TB.actions['m-back']=()=>{S.mSel=null;render();};
TB.actions['m-tab']=(b,id)=>{S.mTab=id;render();};
TB.actions['m-comment-on']=(b,k)=>{S.cmtAbout=k;render();const f=document.querySelector('#comment-form textarea');f?.focus?.();};
TB.actions['m-ask']=(b,id)=>openModal('m-ask',id);
TB.modals['m-ask']=m=>{const sh=shareOf(m.id);if(!sh)return '';const who=esc(firstName(sh.fromName));return dialog(`Ask ${who} to talk to Candidate #${esc(sh.cid)}?`,`<p>Hiring managers don’t reveal identity. ${esc(sh.fromName)} reads your request and decides.</p><ul class="ticks plain"><li>If ${who} chooses Interested, it’s ${who}’s reveal for this job, it uses one of the team’s reveals, and the candidate is told who revealed them.</li><li>${who} then sets up next steps with the person. Their name isn’t shown to you here.</li><li>Asking reveals nothing and the candidate isn’t notified.</li></ul>`,btn('Not now','close-modal',{class:'ghost'})+btn(`Ask ${who}`,'m-ask-confirm',{id:sh.id,class:'primary'}));};
TB.actions['m-ask-confirm']=(b,id)=>{const err=askReveal(id);closeModal();render();toast(err||`Asked ${shareOf(id)?.fromName}. They decide whether to reveal.`);};

/* ---------- sign in as the hiring manager ---------- */
const managerSignin=()=>`${btn('Continue as a hiring manager','start',{id:'manager:demo',class:'primary lg wide'})}<p class="fine">Hiring managers read candidates their recruiters share with them, comment on the evidence and compare side by side. They don’t reveal identity.</p>`;
