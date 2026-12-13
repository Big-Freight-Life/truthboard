// What happens after Interested.
// Recruiter: a Next step area on a revealed profile with contact details, a simulated "Send to my ATS", the existing
// decision and follow-up pieces, and an optional status update for the candidate.
// Candidate: a simple status per application (Viewed, Revealed, the update if one was sent, Access ended).
// Privacy rule: the internal decision and its note never leave the employer side. A candidate update is a separate,
// fixed message that goes out only when the recruiter presses Send. There is no free-text messaging (a v1 non-goal).
// Boundary rule: the ATS stays the system of record, so Truthboard keeps no stages and no tracking beyond "sent".
globalThis.TB??={modals:{},actions:{},forms:{}};
JOB_FIELDS.push('handoff');
// The only updates an employer can send. Candidates see the label and the line under it, nothing else.
const CANDIDATE_UPDATES={
 talk:['We’d like to talk','They’d like to talk with you about this role and will contact you directly.'],
 other:['We’ve moved forward with other applicants','They’re continuing with other applicants for this role. Your evidence and profile are unchanged.'],
 hold:['This role is on hold','Hiring for this role is paused. Your evidence stays as you left it.'],
 filled:['The role was filled','This role has been filled. Thanks for sharing your work.']
};
// Sent automatically when a job closes for another reason. Not offered in the recruiter's update picker.
const ROLE_CLOSED=['This role was closed','The company closed this role. Your evidence and profile are unchanged.'];
const roleNotice=code=>code==='closed'?ROLE_CLOSED:CANDIDATE_UPDATES[code];
const DECISION_LABEL={contact:'Contact',hold:'On hold',pass:'Not moving forward'};
// Handoff entries are per job and per reveal: a later reveal of the same person (after a reopen) starts clean.
function handoffFor(id){
 const r=S.revealed[id];if(!r)return null;S.handoff??={};
 const h=S.handoff[id];if(h&&h.revealAt===r.at)return h;
 return S.handoff[id]={revealAt:r.at,ats:null,update:null};
}
const contactFor=id=>id==='4821'&&S.profile?.name?{name:S.profile.name,link:S.li||''}:null;
const contactText=(id,c)=>[c.name,c.link,`Candidate #${id} · ${S.jobTitle} · revealed in Truthboard`].filter(Boolean).join('\n');

/* ---------- actions (pure enough to test) ---------- */
function sendCandidateUpdate(id,code){
 const u=CANDIDATE_UPDATES[code];
 if(!u)return {error:'Choose an update to send.'};
 if(!S.revealed[id]||S.closed)return {error:'Updates can be sent only while the reveal is active.'};
 const h=handoffFor(id);if(h.update?.code===code)return {error:'This update was already sent.'};
 const at=new Date().toISOString();h.update={code,at};
 // Fixed text only. The decision, its note and follow-up dates are never copied here.
 activity('status-update',id==='4821'?`${S.company.name} sent you an update: “${u[0]}”`:`Sent Candidate #${id} an update: “${u[0]}”`,{cid:id,co:S.company.name,job:S.jobTitle,jobId:S.jobId,code,note:`${S.jobTitle} · ${u[1]}`});
 return {ok:true};
}
function sendToAts(id){
 if(!S.revealed[id]||S.closed)return false;
 const h=handoffFor(id);h.ats=new Date().toISOString();
 activity('ats',`Sent Candidate #${id} to your ATS`,{cid:id,jobId:S.jobId,jobTitle:S.jobTitle});
 return true;
}
// A candidate can see which companies opened their work. Logged once per job, only for the demo candidate.
function noteView(id){
 noteRead(id);if(typeof enhNoteRead==='function')enhNoteRead(id);
 if(id!=='4821'||S.closed||!S.pub)return;
 if(S.activity.some(a=>a.type==='view'&&a.cid==='4821'&&a.jobId===S.jobId))return;
 activity('view',`${S.company.name} viewed your work`,{cid:'4821',co:S.company.name,job:S.jobTitle,jobId:S.jobId,note:S.revealed['4821']?S.jobTitle:`${S.jobTitle} · Your name stays hidden unless they choose Interested.`});
}

/* ---------- recruiter ---------- */
function nextStepPanel(c){
 const h=handoffFor(c.id);if(!h)return '';
 const d=S.decisions[c.id],contact=contactFor(c.id),u=h.update&&CANDIDATE_UPDATES[h.update.code];
 const due=d&&['contact','hold'].includes(d.choice)?(d.followUpDone?'Follow-up completed':d.dueAt?`Follow-up due ${new Date(d.dueAt+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'})}`:'No follow-up date'):'';
 const row=(k,body,action)=>`<div class="ns-row"><span class="ns-k">${k}</span><div class="ns-v">${body}</div><div class="ns-a">${action}</div></div>`;
 return `<section class="next-step" aria-labelledby="next-step-${c.id}"><div class="ns-head"><h3 class="sec" id="next-step-${c.id}">${icon('arrow')}Next step</h3><p class="fine">Take it from here in your own process. Your ATS stays the record for stages and interviews.</p></div>
 ${row('Contact',contact?`<strong>${esc(contact.name)}</strong>${contact.link?`<a class="link" href="${esc(contact.link)}" target="_blank" rel="noopener noreferrer">${esc(contact.link.replace(/^https?:\/\/(www\.)?/,''))}</a>`:''}`:'<span class="fine">This demo profile has no contact details. In the product, the name and profile link the candidate gave appear here.</span>',btn('Copy contact details','copy-contact',{id:c.id,class:'small',disabled:!contact}))}
 ${row('Your ATS',h.ats?`<strong>Sent ${prettyTime(h.ats)}</strong><span class="fine">Name, profile link and a link back to this evidence.</span>`:'<span class="fine">Adds the name, profile link and a link back to this evidence. Nothing in Truthboard changes.</span>',h.ats?badge('Sent','ok','check'):btn('Send to my ATS','send-ats',{id:c.id,class:'small'}))}
 ${interviewRow(c,row)}
 ${row('Your decision',d?`${badge(DECISION_LABEL[d.choice],'ok','check')}${due?`<span class="fine">${esc(due)}</span>`:''}`:'<span class="fine">Not recorded yet. Contact, Hold or Not moving forward.</span>',d?`${due&&!d.followUpDone?`<button class="btn small" data-act="followup-complete" data-id="${esc(c.id)}" data-job="${esc(S.jobId)}">Complete follow-up</button>`:''}${btn('View decision','decision',{id:c.id,class:'small'})}`:btn('Record a decision','decision',{id:c.id,class:'primary small',icon:'check'}))}
 ${row('Candidate update',u?`<strong>“${esc(u[0])}”</strong><span class="fine">Sent ${prettyTime(h.update.at)}. The candidate sees this in their Activity.</span>`:'<span class="fine">Optional. Nothing is sent unless you send it.</span>',btn(u?'Send another update':'Send an update','send-update',{id:c.id,class:'small'}))}
 <p class="ns-note">${icon('shield')}<span>A person records every decision: you. Truthboard never makes or infers one. Your decision and notes stay with your team; the candidate sees only an update you choose to send.</span></p></section>`;
}
TB.actions['copy-contact']=(b,id)=>{const c=contactFor(id);if(!c)return;copyText(contactText(id,c),'Contact details copied.');};
TB.actions['send-ats']=(b,id)=>{if(!sendToAts(id))return;render();toast('Sent to your ATS. Prototype only: nothing was sent.');};
TB.modals['send-update']=m=>{
 const h=handoffFor(m.id),cur=h?.update?.code;
 return dialog(`Send Candidate #${esc(m.id)} an update`,`<form id="update-form"><input type="hidden" name="cid" value="${esc(m.id)}">
 <p>Pick one. The candidate sees it in their Activity with your company and job.</p>
 <div class="choices" role="radiogroup" aria-label="Update">${Object.entries(CANDIDATE_UPDATES).map(([v,[t,s]])=>`<label class="choice"><input type="radio" name="update" value="${v}" ${v===cur?'disabled':''}><span><strong>${esc(t)}${v===cur?' (sent)':''}</strong><small>${esc(s)}</small></span></label>`).join('')}</div>
 <p class="callout">${icon('lock')}<span>Separate from your decision. Your decision, notes and follow-up dates are never sent. There are no free-text messages.</span></p>
 <div id="update-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Send update</button></div></form>`);
};
TB.forms['update-form']=(f,fd)=>{
 const id=String(fd.get('cid')||''),res=sendCandidateUpdate(id,String(fd.get('update')||''));
 if(res.error){const e=$('#update-error');if(e)e.textContent=res.error;return;}
 closeModal();render();toast('Update sent to the candidate.');
};

/* ---------- candidate ---------- */
const APP_STEP_TYPES=['view','reveal','status-update','access-ended'];
function applicationStatuses(){
 const groups=new Map();
 for(const a of candLogs()){ // newest first
  if(!APP_STEP_TYPES.includes(a.type)||a.cid!=='4821'||!a.co)continue;
  const key=`${a.co}|${a.job||''}`;if(!groups.has(key))groups.set(key,{co:a.co,job:a.job||'',events:[]});
  groups.get(key).events.push(a);
 }
 const label=a=>a.type==='view'?'Viewed':a.type==='reveal'?'Revealed':a.type==='access-ended'?'Access ended':roleNotice(a.code)?.[0]||'Update';
 return [...groups.values()].map(g=>{
  const cur=g.events[0];
  // One step per kind, oldest first; only the latest update is kept.
  const seen=new Set(),steps=[];
  for(const a of [...g.events].reverse()){const k=a.type;if(k==='status-update'){const i=steps.findIndex(s=>s.type===k);if(i>=0)steps.splice(i,1);}else if(seen.has(k))continue;seen.add(k);steps.push(a);}
  return {co:g.co,job:g.job,status:label(cur),type:cur.type,detail:cur.type==='status-update'?roleNotice(cur.code)?.[1]||'':cur.type==='access-ended'?'They can no longer see your name or profile for this job.':cur.type==='reveal'?'They chose Interested and can see your name and profile for this job.':'They read your approved work. Your name is still hidden.',steps:steps.map(a=>({label:label(a),at:a.at}))};
 });
}
function applicationStatusSection(){
 const apps=applicationStatuses();if(!apps.length)return '';
 const tone={reveal:'ok','status-update':'live'};
 return `<section class="sheet app-status"><h2>Your applications</h2><p class="fine">Where each company is with your work. A company may send a short update. Their internal notes stay with them.</p>${apps.map(a=>`<article class="app-row"><div class="app-main"><div class="row between"><div><strong>${esc(a.co)}</strong><span>${esc(a.job)}</span></div><div class="row">${typeof muteBtn==='function'?muteBtn(a.co):''}${badge(a.status,tone[a.type]||'')}</div></div><p class="fine">${esc(a.detail)}</p><ol class="app-steps">${a.steps.map((s,i)=>`<li class="${i===a.steps.length-1?'current':''}"><span>${esc(s.label)}</span><time datetime="${s.at}">${prettyTime(s.at)}</time></li>`).join('')}</ol></div></article>`).join('')}</section>`;
}
