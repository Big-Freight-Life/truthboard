// Interview kit and structured interview feedback (ideas borrowed from Frappe HR's Interview Round and Interview
// Feedback; concepts only, no code).
// Kit: each job has up to five interview rounds. A round has a name, a type, interviewers picked from the team on the
// job (hiring managers included) and the requirements it focuses on, taken from the job's own requirements. Its
// suggested questions come from those requirements plus the "Questions to ask" rules run on the candidate's evidence
// for each one (authorship.js questionsFor).
// Feedback rule: only for a candidate the recruiter has revealed for this job, and tied to that reveal (like the Next
// step area), so a later reveal after a reopen starts clean. Each assigned interviewer gives, per focus requirement, a
// short note and one of four statuses. There is no overall score, no hire or no-hire, and no stars.
// Wording rule: notes go through the comment check (manager.js commentError), so they describe the work, not the person.
// Privacy rule: feedback and kit changes are employer-internal ('feedback' and 'kit' are in EMPLOYER_ONLY) and never
// reach the candidate. A hiring manager still sees the masked evidence only, so their form names Candidate #id.
// Summary rule: notes are grouped by requirement, side by side, with no totals, no counts of statuses and no winner
// styling. "Not covered" is a gap in what the interview reached, never a low rating. The recruiter records the decision.
globalThis.TB??={modals:{},actions:{},forms:{}};
const ROUND_TYPES=['Work walkthrough','Technical deep dive','Live exercise','Systems design','Other'];
const ROUND_MAX=5,ROUND_NAME_MAX=60,FB_NOTE_MAX=COMMENT_MAX;
const FB_STATUS={supported:'Supported in interview',partly:'Partly',not_shown:'Not shown',not_covered:'Not covered'};
const FB_ORDER=['supported','partly','not_shown','not_covered'];
const FB_GAP='not_covered';

/* ---------- kit ---------- */
// The demo job gets two rounds once; removing them afterwards sticks.
function ensureInterviewDemo(){
 S.kits??={};S.feedback??=[];
 if(S.kitSeeded)return;S.kitSeeded=true;
 if(S.company?.name!=='Northfield Freight'||S.kits.j1||!jobOf('j1'))return;
 const keys=reqsOf(cfgFor('j1')).map(reqKey),on=id=>onJob((S.team||[]).find(m=>m.id===id),'j1');
 const round=(id,name,by,focus)=>({id,name,type:name,by:by.filter(on),focus:focus.filter(k=>keys.includes(k))});
 S.kits.j1=[round('rd-walk','Work walkthrough',['t1','t3'],['shipped_work','ai_tool_depth']),round('rd-deep','Technical deep dive',['t2'],['ai_judgment',keys.find(k=>!CORE_KEYS.includes(k))].filter(Boolean))];
}
const kitFor=(jobId=S.jobId)=>{ensureInterviewDemo();return S.kits[jobId]||[];};
const kitReqs=jobId=>reqsOf(cfgFor(jobId));
const roundFocus=(rd,jobId)=>kitReqs(jobId).filter(r=>rd.focus.includes(reqKey(r)));
const memberById=id=>(S.team||[]).find(m=>m.id===id)||null;
const roundPeople=(rd,jobId)=>rd.by.map(memberById).filter(m=>onJob(m,jobId));
const kitPeople=jobId=>(S.team||[]).filter(m=>onJob(m,jobId));
const canEditKit=()=>S.role!=='manager'&&viewerMayReveal()&&!S.closed;
function roundError({name,type,by=[],focus=[]},jobId=S.jobId){
 const n=String(name||'').trim();
 if(!n)return 'Name the round.';
 if(n.length>ROUND_NAME_MAX)return `Keep the name to ${ROUND_NAME_MAX} characters.`;
 const hit=personWording({n,desc:''});if(hit)return `“${hit.word}” is about ${hit.what}, not the work. Name the round for the work it looks at.`;
 if(!ROUND_TYPES.includes(type))return 'Choose a round type.';
 if(!by.length)return 'Pick at least one interviewer.';
 if(by.some(id=>!onJob(memberById(id),jobId)))return 'Interviewers must be on the team for this job.';
 if(!focus.length)return 'Pick at least one requirement for this round to focus on.';
 const keys=kitReqs(jobId).map(reqKey);if(focus.some(k=>!keys.includes(k)))return 'Choose requirements from this job.';
 return '';
}
function saveRound(data,rid='',jobId=S.jobId){
 if(!canEditKit())return 'Only a recruiter on an open job can change the interview kit.';
 const err=roundError(data,jobId);if(err)return err;
 const kit=[...kitFor(jobId)],i=kit.findIndex(r=>r.id===rid);
 if(i<0&&kit.length>=ROUND_MAX)return `A kit holds up to ${ROUND_MAX} rounds.`;
 const clean={name:String(data.name).trim(),type:data.type,by:[...new Set(data.by)],focus:kitReqs(jobId).map(reqKey).filter(k=>data.focus.includes(k))};
 if(i>=0)kit[i]={...kit[i],...clean};else kit.push({id:'rd'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),...clean});
 S.kits[jobId]=kit;
 activity('kit',`${i>=0?'Updated':'Added'} the interview round “${clean.name}”`,{jobId});
 return '';
}
function removeRound(rid,jobId=S.jobId){
 if(!canEditKit())return 'Only a recruiter on an open job can change the interview kit.';
 const kit=kitFor(jobId),rd=kit.find(r=>r.id===rid);if(!rd)return '';
 if((S.feedback||[]).some(f=>f.jobId===jobId&&f.roundId===rid))return 'Feedback was given in this round, so it stays in the kit.';
 S.kits[jobId]=kit.filter(r=>r!==rd);activity('kit',`Removed the interview round “${rd.name}”`,{jobId});
 return '';
}

/* ---------- suggested questions ---------- */
const lowerFirst=s=>s?s[0].toLowerCase()+s.slice(1):s;
const reqQuestion=r=>`Walk me through work of yours that shows ${lowerFirst(String(r.desc||r.n).trim().replace(/\.$/,''))}.`;
// Per focus requirement: one question from the requirement, plus the evidence questions for the excerpt behind it.
function roundQuestions(rd,jobId,c=null){
 const seen=new Set(),fresh=q=>!seen.has(q)&&!!seen.add(q);
 return roundFocus(rd,jobId).map(r=>{
  const a=c?assess(c,r):null,quote=a?.state==='scored'?a.v?.[2]:null;
  const qs=[reqQuestion(r),...(quote?questionsFor(quote).slice(1):[])].filter(fresh);
  return {r,qs,covered:!c||!!quote};
 });
}

/* ---------- feedback ---------- */
const feedbackOpen=(cid,jobId)=>{const j=jobOf(jobId);return companyOpen()&&!!revealedFor(cid,jobId)&&!!j&&j.pub&&!j.closed;};
const feedbackFor=(cid,jobId)=>{const r=revealedFor(cid,jobId);return r?(S.feedback||[]).filter(f=>f.cid===cid&&f.jobId===jobId&&f.revealAt===r.at):[];};
const myRounds=(m,jobId)=>m?kitFor(jobId).filter(rd=>rd.by.includes(m.id)):[];
function mayGiveFeedback(m,cid,jobId){
 if(!m||!onJob(m,jobId))return 'Only interviewers on this job can give feedback.';
 if(!feedbackOpen(cid,jobId))return 'Interview feedback opens after the recruiter chooses Interested for this job.';
 if(isHM(m)&&!canSeeCandidate(m,cid,jobId))return 'The recruiter needs to share this candidate with you first.';
 return '';
}
// items: {reqKey:{status,note}}. Every focus requirement needs a status; a note is needed unless it wasn't covered.
function submitFeedback({cid,jobId=S.jobId,roundId,items={},overall=''}){
 const by=viewerMember(),why=mayGiveFeedback(by,cid,jobId);if(why)return why;
 const rd=kitFor(jobId).find(r=>r.id===roundId);if(!rd)return 'Choose a round from this job’s interview kit.';
 if(!rd.by.includes(by.id))return `You aren’t an interviewer in “${rd.name}”.`;
 const focus=roundFocus(rd,jobId);if(!focus.length)return 'This round has no requirements to give feedback on.';
 const out=[];
 for(const r of focus){
  const k=reqKey(r),x=items[k]||{},status=String(x.status||''),note=String(x.note||'').trim();
  if(!FB_STATUS[status])return `Choose what the interview showed for “${r.n}”.`;
  if(!note&&status!==FB_GAP)return `Add a short note on the work for “${r.n}”.`;
  if(note){const e=commentError(note);if(e)return `${r.n}: ${e}`;}
  out.push({req:k,reqName:r.n,status,note});
 }
 const ov=String(overall||'').trim();if(ov){const e=commentError(ov);if(e)return `Overall note: ${e}`;}
 const revealAt=revealedFor(cid,jobId).at;S.feedback??=[];
 const i=S.feedback.findIndex(f=>f.cid===cid&&f.jobId===jobId&&f.roundId===roundId&&f.by===by.id&&f.revealAt===revealAt);
 const rec={id:i>=0?S.feedback[i].id:'fb'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),cid,jobId,revealAt,roundId,roundName:rd.name,by:by.id,byName:by.name,byRole:by.role,items:out,overall:ov,at:new Date().toISOString()};
 if(i>=0)S.feedback[i]=rec;else S.feedback.push(rec);
 activity('feedback',`${by.name} ${i>=0?'updated':'added'} interview feedback for Candidate #${cid}`,{cid,jobId,note:`${rd.name} · internal to your team`});
 return '';
}

/* ---------- markup ---------- */
const actBtn=(label,act,id,cls,aria)=>`<button class="btn ${cls||''}" data-act="${act}" data-id="${esc(id)}" aria-label="${esc(aria)}">${label}</button>`;
const focusChips=(rd,jobId)=>`<div class="iv-focus">${roundFocus(rd,jobId).map(r=>`<span class="iv-chip">${esc(r.n)}</span>`).join('')||'<span class="fine">No requirements from this job yet.</span>'}</div>`;
function roundCard(rd,c,jobId){
 const me=viewerMember(),fb=feedbackFor(c.id,jobId).filter(f=>f.roundId===rd.id),mine=!!me&&rd.by.includes(me.id),done=mine&&fb.some(f=>f.by===me.id);
 const person=m=>{const f=fb.find(x=>x.by===m.id),needShare=isHM(m)&&!canSeeCandidate(m,c.id,jobId);
  return `<li><span><strong>${esc(m.name)}</strong> <small>${esc(m.role)}</small></span>${f?badge(`Submitted ${prettyTime(f.at)}`,'ok','check'):needShare?(viewerMayReveal()?actBtn(`Share with ${esc(firstName(m.name))}`,'share-hm',c.id,'small',`Share Candidate #${c.id} with ${m.name}`):badge('Not shared yet')):badge('Waiting')}</li>`;};
 const qs=roundQuestions(rd,jobId,c);
 return `<section class="iv-round"><div class="iv-round-head"><div><h4>${esc(rd.name)}</h4><span class="fine">${esc(rd.type)}</span></div>${mine?actBtn(done?'Edit your feedback':'Add your feedback','iv-feedback',`${c.id}:${rd.id}:${jobId}`,done?'small':'primary small',`${done?'Edit':'Add'} your feedback for ${rd.name}`):''}</div>${focusChips(rd,jobId)}<ul class="iv-people">${roundPeople(rd,jobId).map(person).join('')}</ul><details class="iv-qs"><summary>Suggested questions</summary>${qs.map(q=>`<div class="iv-q"><h5>${esc(q.r.n)}</h5>${q.covered?'':'<p class="fine">No approved evidence covers this yet. Ask for an example.</p>'}<ol class="q-list">${q.qs.map(x=>`<li>${esc(x)}</li>`).join('')}</ol></div>`).join('')}</details></section>`;
}
// Side by side per requirement. No totals, no counts of statuses, the same tone for every status, and "Not covered" as a gap.
function feedbackSummary(c,jobId){
 const kit=kitFor(jobId),fb=feedbackFor(c.id,jobId);
 const keys=new Set([...kit.flatMap(rd=>rd.focus),...fb.flatMap(f=>f.items.map(x=>x.req))]);
 const who=(name,round)=>`<div class="fb-who"><strong>${esc(name)}</strong><small>${esc(round)}</small></div>`;
 const given=(f,x)=>`<div class="fb-cell ${x.status===FB_GAP?'is-gap':''}">${who(f.byName,f.roundName)}${x.status===FB_GAP?'<span class="gap">Not covered</span><small class="fb-why">A gap in what the interview reached, not a low rating.</small>':`<span class="fb-st">${FB_STATUS[x.status]}</span>`}${x.note?`<p>${esc(x.note)}</p>`:''}</div>`;
 const rows=kitReqs(jobId).filter(r=>keys.has(reqKey(r))).map(r=>{
  const k=reqKey(r),got=fb.flatMap(f=>f.items.filter(x=>x.req===k).map(x=>given(f,x)));
  const waiting=kit.filter(rd=>rd.focus.includes(k)).flatMap(rd=>roundPeople(rd,jobId).filter(m=>!fb.some(f=>f.roundId===rd.id&&f.by===m.id)).map(m=>`<div class="fb-cell is-waiting">${who(m.name,rd.name)}<span class="fine">Waiting for feedback</span></div>`));
  return `<div class="fb-req"><h4>${esc(r.n)}</h4><div class="fb-cells">${[...got,...waiting].join('')}</div></div>`;
 });
 const notes=fb.filter(f=>f.overall);
 return `<section class="fb-summary" aria-label="Interview feedback by requirement"><h3 class="sec">Feedback by requirement</h3>${rows.length?rows.join(''):'<p class="fine">No requirements are set for these rounds.</p>'}${notes.length?`<h3 class="sec">Overall notes</h3><ul class="cmt-list">${notes.map(f=>`<li class="cmt"><div class="cmt-meta"><strong>${esc(f.byName)}</strong><span>${esc(f.byRole)} · ${esc(f.roundName)} · ${prettyTime(f.at)}</span></div><p>${esc(f.overall)}</p></li>`).join('')}</ul>`:''}</section>`;
}

/* ---------- recruiter hooks ---------- */
const interviewTabs=c=>S.revealed[c.id]?[['interviews','Interviews']]:[];
function interviewsTab(c){
 const jobId=S.jobId;
 if(!feedbackOpen(c.id,jobId))return empty('Interview feedback opens after a reveal.','Choose Interested to set up interviews with this person.');
 const kit=kitFor(jobId);
 if(!kit.length)return empty('No interview rounds for this job yet.','Set up rounds on the job page: who interviews and which requirements each round looks at.',btn('Set up interview kit','nav',{id:'job',class:'primary'}));
 const d=S.decisions[c.id];
 return `<p class="fine">Rounds from this job’s interview kit. Feedback stays with your team.</p>${typeof fbStatusPanel==='function'?fbStatusPanel(c,jobId):''}${kit.map(rd=>roundCard(rd,c,jobId)).join('')}${interviewerMaySeeOthers(c.id,jobId)?feedbackSummary(c,jobId):'<p class="fine">You’ll see the other interviewers’ notes after you give yours.</p>'}<div class="iv-decision"><span class="fine">You record the decision. Feedback informs it; nothing here makes it.</span>${d?btn('View decision','decision',{id:c.id,class:'small'}):btn('Record a decision','decision',{id:c.id,class:'primary small',icon:'check'})}</div>`;
}
// A row in the Next step area (handoff.js) that points to the Interviews tab.
function interviewRow(c,row){
 const kit=kitFor(S.jobId);
 if(!kit.length)return row('Interviews','<span class="fine">No interview kit for this job yet.</span>',btn('Set up rounds','nav',{id:'job',class:'small'}));
 const names=[...new Set(feedbackFor(c.id,S.jobId).map(f=>f.byName))];
 return row('Interviews',names.length?`<strong>Feedback from ${esc(names.join(', '))}</strong>`:'<span class="fine">No feedback yet.</span>',btn('Open interviews','detail-tab',{id:'interviews',class:'small'}));
}

/* ---------- hiring manager hooks ---------- */
const hmInterviewTabs=sh=>{const me=managerMember();return me&&feedbackOpen(sh.cid,sh.jobId)&&myRounds(me,sh.jobId).length?[['interview','Interview feedback']]:[];};
// Interviewers read each other's notes only after giving their own, so the first impressions stay independent.
// This applies to anyone assigned to a round, recruiters included; a teammate who isn't interviewing sees them all.
function interviewerMaySeeOthers(cid,jobId){const me=viewerMember();if(!me||!myRounds(me,jobId).length)return true;return feedbackFor(cid,jobId).some(f=>f.by===me.id);}
function hmInterviewTab(c,sh){
 const me=managerMember(),why=mayGiveFeedback(me,sh.cid,sh.jobId);
 if(why)return `<p class="callout">${icon('lock')}<span>${esc(why)}</span></p>`;
 const gave=feedbackFor(sh.cid,sh.jobId).some(f=>f.by===me.id);
 return `${myRounds(me,sh.jobId).map(rd=>roundCard(rd,c,sh.jobId)).join('')}${gave?feedbackSummary(c,sh.jobId):'<p class="fine">You’ll see the other interviewers’ notes after you give yours.</p>'}`;
}

/* ---------- job page: the kit editor ---------- */
function kitEditor(ro){
 const kit=kitFor(S.jobId),edit=!ro&&canEditKit();
 const round=rd=>{const people=roundPeople(rd,S.jobId);return `<li class="kit-round"><div class="kit-round-main"><div class="kit-round-name"><strong>${esc(rd.name)}</strong>${badge(rd.type)}</div><p class="fine">${people.length?people.map(m=>`${esc(m.name)} · ${esc(m.role)}`).join(', '):'No interviewers on this job'}</p>${focusChips(rd,S.jobId)}<details class="iv-qs"><summary>Suggested questions</summary><ol class="q-list">${roundQuestions(rd,S.jobId).flatMap(q=>q.qs).map(q=>`<li>${esc(q)}</li>`).join('')}</ol><p class="fine">On a revealed candidate, questions from their evidence are added.</p></details></div>${edit?`<div class="kit-round-acts">${actBtn('Edit','kit-round',rd.id,'small',`Edit ${rd.name}`)}${actBtn('Remove','kit-remove',rd.id,'ghost small',`Remove ${rd.name}`)}</div>`:''}</li>`;};
 return `<div class="sheet kit-editor" id="kit-editor"><div class="row between"><h2>Interview kit</h2><span class="fine">${kit.length} of ${ROUND_MAX} rounds</span></div><p class="fine">Rounds for revealed candidates, each focused on some of this job’s requirements.</p>${kit.length?`<ol class="kit-list">${kit.map(round).join('')}</ol>`:'<p class="fine">No rounds yet.</p>'}${edit?`<div class="row">${btn('Add a round','kit-round',{id:'new',class:'small',icon:'plus',disabled:kit.length>=ROUND_MAX})}</div>`:''}</div>`;
}
TB.modals['kit-round']=m=>{
 const rd=kitFor(S.jobId).find(r=>r.id===m.id)||{name:'',type:ROUND_TYPES[0],by:[],focus:[]},isNew=!rd.id;
 const people=kitPeople(S.jobId),reqs=kitReqs(S.jobId);
 return dialog(isNew?'Add an interview round':`Edit “${esc(rd.name)}”`,`<form id="kit-form"><input type="hidden" name="rid" value="${esc(rd.id||'')}"><div class="kit-form-row"><label class="field"><span>Name</span><input class="input" name="name" value="${esc(rd.name)}" maxlength="${ROUND_NAME_MAX}" placeholder="e.g. Routing walkthrough" autofocus></label><label class="field"><span>Type</span><select name="type">${ROUND_TYPES.map(t=>`<option ${t===rd.type?'selected':''}>${esc(t)}</option>`).join('')}</select></label></div><fieldset class="field"><legend>Interviewers</legend><div class="kit-checks">${people.map(p=>`<label class="check-option"><input type="checkbox" name="by" value="${esc(p.id)}" ${rd.by.includes(p.id)?'checked':''}> ${esc(p.name)} <small class="fine">${esc(p.role)}</small></label>`).join('')}</div></fieldset><fieldset class="field"><legend>Requirements this round focuses on</legend><div class="kit-checks">${reqs.map(r=>`<label class="check-option"><input type="checkbox" name="focus" value="${esc(reqKey(r))}" ${rd.focus.includes(reqKey(r))?'checked':''}> ${esc(r.n)}</label>`).join('')}</div></fieldset><div id="kit-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">${isNew?'Add round':'Save round'}</button></div></form>`);
};
TB.forms['kit-form']=(f,fd)=>{
 const rid=String(fd.get('rid')||''),err=saveRound({name:String(fd.get('name')||''),type:String(fd.get('type')||''),by:fd.getAll('by').map(String),focus:fd.getAll('focus').map(String)},rid);
 if(err){const e=$('#kit-error');if(e)e.textContent=err;return;}
 closeModal();render();toast(rid?'Round saved.':'Round added.');
};
TB.actions['kit-remove']=(b,id)=>{const err=removeRound(id);render();toast(err||'Round removed.');};

/* ---------- the feedback form ---------- */
TB.modals['iv-feedback']=m=>{
 const [cid,rid,jobId=S.jobId]=String(m.id).split(':'),rd=kitFor(jobId).find(r=>r.id===rid);if(!rd)return '';
 const me=viewerMember(),prev=feedbackFor(cid,jobId).find(f=>f.roundId===rid&&f.by===me?.id),val=k=>prev?.items.find(x=>x.req===k)||{};
 const rows=roundFocus(rd,jobId).map(r=>{const k=reqKey(r),v=val(k);return `<fieldset class="fb-form-req"><legend>${esc(r.n)}</legend><p class="fine">${esc(r.desc)}</p><div class="fb-opts" role="radiogroup" aria-label="What the interview showed for ${esc(r.n)}">${FB_ORDER.map(s=>`<label class="fb-opt"><input type="radio" name="st-${esc(k)}" value="${s}" ${v.status===s?'checked':''}><span>${FB_STATUS[s]}</span></label>`).join('')}</div><label class="field"><span>Note on the work</span><textarea class="input" name="note-${esc(k)}" rows="2" maxlength="${FB_NOTE_MAX}" placeholder="e.g. Showed how the routing cut-off was tested on last month’s tickets.">${esc(v.note||'')}</textarea></label></fieldset>`;}).join('');
 return dialog(`${esc(rd.name)} · Candidate #${esc(cid)}`,`<form id="feedback-form"><input type="hidden" name="cid" value="${esc(cid)}"><input type="hidden" name="round" value="${esc(rid)}"><input type="hidden" name="job" value="${esc(jobId)}"><p class="fine">Note what the work and answers showed, not the person. Only your team sees this.</p>${rows}<label class="field"><span>Overall note <em>(optional)</em></span><textarea class="input" name="overall" rows="2" maxlength="${FB_NOTE_MAX}">${esc(prev?.overall||'')}</textarea></label><div id="feedback-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">${prev?'Update feedback':'Submit feedback'}</button></div></form>`);
};
TB.forms['feedback-form']=(f,fd)=>{
 const cid=String(fd.get('cid')||''),jobId=String(fd.get('job')||S.jobId),rid=String(fd.get('round')||''),rd=kitFor(jobId).find(r=>r.id===rid);if(!rd)return;
 const items=Object.fromEntries(roundFocus(rd,jobId).map(r=>{const k=reqKey(r);return [k,{status:String(fd.get('st-'+k)||''),note:String(fd.get('note-'+k)||'')}];}));
 const err=submitFeedback({cid,jobId,roundId:rid,items,overall:String(fd.get('overall')||'')});
 if(err){const e=$('#feedback-error');if(e)e.textContent=err;return;}
 closeModal();render();toast('Feedback saved. Only your team sees it.');
};
