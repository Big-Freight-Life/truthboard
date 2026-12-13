// Human ratings per requirement (owner request; the idea of human-entered ratings borrowed from Frappe HR, concepts only).
// Who: each teammate who can read the candidate for the job (Admin, Recruiter, and a Hiring manager on a shared candidate)
// can rate each requirement on the Requirements tab, or on the evidence-by-requirement view where AI ratings are off.
// Scale: 0-4 with the rubric's generic anchors (spec 7.2), the same scale as the AI, plus "Can't tell from this evidence".
// A rating needs a short reason about the work (max 280), run through the comment check (manager.js commentError).
// Rate first: where AI ratings are on for this candidate, a reviewer who hasn't rated a requirement sees its AI rating
// only after rating it or choosing "Skip and show AI rating", which is logged. This keeps the human read unanchored.
// Side by side, never combined: every reviewer's rating and reason sit next to each other per requirement, beside the
// AI's where it's on. No average, no overall, no sort or filter by any rating, nothing on list cards or the grid. Detail
// and Compare only. Like interview feedback, a reviewer sees others' ratings for a requirement only after giving theirs.
// Wording: a rating is tied to the requirement's exact wording (reqKey). If the requirement changes, earlier ratings stay,
// marked "On earlier wording", and the reviewer can rate the new wording.
// Employer-internal: 'human-rating' is in EMPLOYER_ONLY; no candidate view, preview or export reads S.hr. Ratings are
// assessment records (Records, 4 years: removed ratings are marked, not erased) and reach operator monitoring only as a
// separate "Human ratings" series of suppressed aggregates.
globalThis.TB??={modals:{},actions:{},forms:{}};
const HR_SCALE=[[0,'No evidence'],[1,'Claimed, not specific'],[2,'One specific, checkable example'],[3,'Several specific, checkable examples'],[4,'Sustained and checkable, with outcomes']];
const HR_CANT='cant',HR_CANT_LABEL='Can’t tell from this evidence',HR_REASON_MAX=280,HR_EARLIER='On earlier wording';
const HR_ROLES=['Admin','Recruiter',HM_ROLE];
const hrAll=()=>S.hr??=[];
const hrSkips=()=>S.hrSkips??=[];
const hrValid=s=>s===HR_CANT||(Number.isInteger(s)&&s>=0&&s<=4);
const hrReqOf=(jobId,reqId)=>reqsOf(cfgFor(jobId)).find(r=>r.id===reqId)||null;
// Who may rate: a teammate on the job who can read this candidate; a hiring manager only on a live share.
const hrMayRate=(m,cid,jobId)=>!!m&&HR_ROLES.includes(m.role)&&onJob(m,jobId)&&canSeeCandidate(m,cid,jobId);
// Active ratings for one requirement of one job, current wording or earlier. Removed ones stay in the records only.
const hrFor=(cid,jobId,r)=>hrAll().filter(x=>x.cid===cid&&x.jobId===jobId&&x.reqId===r.id&&!x.removedAt);
const hrCurrent=(x,r)=>x.key===reqKey(r);
const hrMine=(m,cid,jobId,r)=>m?hrFor(cid,jobId,r).find(x=>x.by===m.id&&hrCurrent(x,r))||null:null;
const hrSkipped=(m,cid,jobId,r)=>!!m&&hrSkips().some(x=>x.cid===cid&&x.jobId===jobId&&x.reqId===r.id&&x.key===reqKey(r)&&x.by===m.id);
// Rate first: the AI rating for this requirement stays hidden until the viewer rates its current wording or skips.
function hrAiHidden(c,cfg,r,jobId){
 const m=viewerMember();
 return showRatings(c,cfg)&&hrMayRate(m,c.id,jobId)&&!hrMine(m,c.id,jobId,r)&&!hrSkipped(m,c.id,jobId,r);
}
// Others' ratings show once the viewer has given theirs for the current wording. Their own always show.
const hrMaySeeOthers=(m,cid,jobId,r)=>!!hrMine(m,cid,jobId,r);
const hrVisible=(m,cid,jobId,r)=>{const all=hrFor(cid,jobId,r);return hrMaySeeOthers(m,cid,jobId,r)?all:all.filter(x=>x.by===m?.id);};

/* ---------- rules ---------- */
function hrReasonError(s,reason){
 const t=String(reason||'').trim();
 if(!t)return s===HR_CANT?'':'Add a short reason: what in the work supports this rating.';
 if(t.length>HR_REASON_MAX)return `Keep the reason to ${HR_REASON_MAX} characters.`;
 return commentError(t);
}
const hrLog=(text,cid,jobId,note)=>activity('human-rating',text,{cid,jobId,note:note||'Internal to your team'});
// Rate (or change) the viewer's rating of a requirement's current wording. Returns an error, or '' once saved and logged.
function rateRequirement({cid,jobId=S.jobId,reqId,s,reason}){
 const m=viewerMember();if(!hrMayRate(m,cid,jobId))return 'Only teammates who can read this candidate for this job can rate.';
 const r=hrReqOf(jobId,reqId);if(!r)return 'Choose a requirement from this job.';
 const v=s===HR_CANT||s==='cant'?HR_CANT:Number(s);
 if(s===''||s===null||s===undefined||!hrValid(v))return 'Choose a rating from 0 to 4, or “Can’t tell from this evidence”.';
 const err=hrReasonError(v,reason);if(err)return err;
 const t=String(reason||'').trim(),at=new Date().toISOString(),mine=hrMine(m,cid,jobId,r);
 if(mine){
  if(mine.s===v&&mine.reason===t)return '';
  mine.history=[...(mine.history||[]),{s:mine.s,reason:mine.reason,at:mine.at}];Object.assign(mine,{s:v,reason:t,at,edited:true});
  hrLog(`${m.name} changed their rating of ${r.n} for Candidate #${cid}`,cid,jobId);return '';
 }
 hrAll().push({id:'hr'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),cid,jobId,reqId:r.id,key:reqKey(r),reqName:r.n,reqDesc:r.desc,by:m.id,byName:m.name,byRole:m.role,s:v,reason:t,at,history:[]});
 hrLog(`${m.name} rated ${r.n} for Candidate #${cid}`,cid,jobId);
 return '';
}
// A reviewer removes their own rating. It leaves every view but stays in the assessment records, and the removal is logged.
function removeRating(id){
 const m=viewerMember(),x=hrAll().find(y=>y.id===id&&!y.removedAt);
 if(!x||!m||x.by!==m.id)return 'You can remove only your own rating.';
 x.removedAt=new Date().toISOString();
 hrLog(`${m.name} removed their rating of ${x.reqName} for Candidate #${x.cid}`,x.cid,x.jobId);
 return '';
}
// "Skip and show AI rating": recorded per reviewer, requirement wording and candidate, and logged.
function skipToAi({cid,jobId=S.jobId,reqId}){
 const m=viewerMember(),r=hrReqOf(jobId,reqId);
 if(!r||!hrMayRate(m,cid,jobId))return 'Only teammates who can read this candidate for this job can do this.';
 if(hrSkipped(m,cid,jobId,r))return '';
 hrSkips().push({cid,jobId,reqId:r.id,key:reqKey(r),by:m.id,at:new Date().toISOString()});
 hrLog(`${m.name} chose to see the AI rating of ${r.n} for Candidate #${cid} before rating it`,cid,jobId);
 return '';
}

/* ---------- markup ---------- */
const hrId=(cid,jobId,reqId)=>`${cid}:${jobId}:${reqId}`;
const hrValue=x=>x.s===HR_CANT?`<span class="gap">${HR_CANT_LABEL}</span>`:`<span class="hr-val"><b>${x.s}/4</b> ${esc(HR_SCALE[x.s][1])}</span>`;
function hrCell(x,r,me){
 const own=x.by===me?.id,old=!hrCurrent(x,r);
 return `<div class="fb-cell hr-cell ${x.s===HR_CANT?'is-gap':''}"><div class="fb-who"><strong>${esc(x.byName)}${own?' (you)':''}</strong><small>${esc(x.byRole)}</small></div>${hrValue(x)}${x.reason?`<p>${esc(x.reason)}</p>`:''}<span class="hr-meta">${old?badge(HR_EARLIER):''}<small>${x.edited?'Edited ':''}${prettyTime(x.at)}</small></span>${own&&!old?`<span class="hr-acts"><button class="link" data-act="hr-rate" data-id="${esc(hrId(x.cid,x.jobId,x.reqId))}">Edit</button><button class="link" data-act="hr-remove" data-id="${esc(x.id)}">Remove</button></span>`:own?`<span class="hr-acts"><button class="link" data-act="hr-remove" data-id="${esc(x.id)}">Remove</button></span>`:''}</div>`;
}
// The team's ratings for one requirement, side by side, with the actions for the viewer. extra: nothing else is added.
function hrPanel(c,cfg,r,jobId){
 const me=viewerMember();if(!hrMayRate(me,c.id,jobId))return '';
 const id=hrId(c.id,jobId,r.id),mine=hrMine(me,c.id,jobId,r),hidden=hrAiHidden(c,cfg,r,jobId);
 const shown=hrVisible(me,c.id,jobId,r),held=hrFor(c.id,jobId,r).length-shown.length;
 const acts=mine?'':hidden?`${btn('Rate it yourself first','hr-rate',{id,class:'primary small'})}<button class="link" data-act="hr-skip" data-id="${esc(id)}">Skip and show AI rating</button>`:btn('Add your rating','hr-rate',{id,class:'small'});
 return `<div class="hr" aria-label="Team ratings for ${esc(r.n)}"><div class="hr-head"><h5>Team ratings</h5>${acts?`<span class="hr-head-acts">${acts}</span>`:''}</div>${shown.length?`<div class="fb-cells hr-cells">${shown.map(x=>hrCell(x,r,me)).join('')}</div>`:''}${held>0?'<p class="fine">Teammates’ ratings show after you give yours.</p>':''}</div>`;
}
// A requirement row whose AI rating is held back: the requirement, the cited evidence, and the team ratings panel.
const hrGatedRow=(c,cfg,r,jobId,note='',extra='')=>`<div class="req hr-held"><div class="req-top"><div><h4>${esc(r.n)}</h4>${note}${r.desc?`<p class="req-what">${esc(r.desc)}</p>`:''}</div><div class="score"><span class="gap">AI rating hidden until you rate</span></div></div>${evidenceCell(c,r)}${hrPanel(c,cfg,r,jobId)}${extra}</div>`;
// Compare: each visible reviewer as a separate chip. Never a total.
function hrCompareChips(c,r,jobId){
 const me=viewerMember();if(!hrMayRate(me,c.id,jobId))return '';
 const shown=hrVisible(me,c.id,jobId,r),held=hrFor(c.id,jobId,r).length-shown.length;
 if(!shown.length&&!held)return '';
 return `<div class="hr-chips" aria-label="Team ratings">${shown.map(x=>`<span class="iv-chip hr-chip" title="${esc(x.reason)}"><strong>${esc(firstName(x.byName))}</strong>&nbsp;${x.s===HR_CANT?'Can’t tell':`${x.s}/4`}${hrCurrent(x,r)?'':' · earlier wording'}</span>`).join('')}${held>0?'<small class="cmp-why">Teammates’ ratings show after you give yours.</small>':''}</div>`;
}

/* ---------- the rating form ---------- */
TB.actions['hr-rate']=(b,id)=>openModal('hr-rate',id);
TB.actions['hr-skip']=(b,id)=>{const [cid,jobId,reqId]=String(id).split(':');const err=skipToAi({cid,jobId,reqId});render();if(err)toast(err);};
TB.actions['hr-remove']=(b,id)=>{const err=removeRating(id);render();toast(err||'Rating removed. The change is logged.');};
TB.modals['hr-rate']=m=>{
 const [cid,jobId,reqId]=String(m.id).split(':'),r=hrReqOf(jobId,reqId);if(!r)return '';
 const prev=hrMine(viewerMember(),cid,jobId,r),cur=prev?prev.s:null;
 const opts=[...HR_SCALE.map(([v,l])=>[String(v),`${v} · ${l}`]),[HR_CANT,HR_CANT_LABEL]];
 return dialog(`${esc(r.n)} · Candidate #${esc(cid)}`,`<form id="hr-form"><input type="hidden" name="cid" value="${esc(cid)}"><input type="hidden" name="job" value="${esc(jobId)}"><input type="hidden" name="req" value="${esc(reqId)}">${r.desc?`<p class="fine">${esc(r.desc)}</p>`:''}<fieldset class="field"><legend>Your rating</legend><div class="fb-opts hr-opts" role="radiogroup" aria-label="Your rating for ${esc(r.n)}">${opts.map(([v,l])=>`<label class="fb-opt"><input type="radio" name="s" value="${v}" ${cur!==null&&String(cur)===v?'checked':''}><span>${esc(l)}</span></label>`).join('')}</div></fieldset><label class="field"><span>Reason</span><textarea class="input" name="reason" rows="2" maxlength="${HR_REASON_MAX}" placeholder="e.g. The routing write-up shows one tested cut-off, with its results.">${esc(prev?.reason||'')}</textarea><small>Point to the work. Only your team sees this.</small></label><div id="hr-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">${prev?'Save rating':'Add rating'}</button></div></form>`);
};
TB.forms['hr-form']=(f,fd)=>{
 const raw=String(fd.get('s')??''),s=raw===HR_CANT?HR_CANT:raw===''?'':Number(raw);
 const err=rateRequirement({cid:String(fd.get('cid')),jobId:String(fd.get('job')),reqId:String(fd.get('req')),s,reason:String(fd.get('reason')||'')});
 if(err){const e=$('#hr-error');if(e)e.textContent=err;return;}
 closeModal();render();toast('Rating saved. Only your team sees it.');
};

/* ---------- records and monitoring (compliance.js) ---------- */
// Human ratings are assessment outputs: kept 4 years with their reasons, wording, edits, removals and skips.
{const row=RECORDS.find(r=>r[0]==='Assessment outputs');if(row&&!/Teammates’ ratings/.test(row[1]))row[1]+=' Teammates’ ratings per requirement, with their reasons, the wording rated, and every edit, removal and skip to the AI rating.';}
// A separate "Human ratings" series in operator monitoring: the same calculation, from human ratings of a requirement's
// library wording only, aggregates only, groups under FAIR_MIN suppressed. Fixture records stand in for real volume; the
// prototype's own ratings count in the latest quarter, the demo candidate's under their self-identification.
const HR_FAIR_SIZES=[120,140,160];
function hrFairRecords(pi){
 const recs=fairRecords('hr'+pi,HR_FAIR_SIZES[pi]);
 if(pi===FAIR_PERIODS.length-1)for(const x of hrAll())if(!x.removedAt&&x.s!==HR_CANT&&FAIR_REQS.some(d=>d.k===x.key))recs.push({...(x.cid==='4821'?selfIdForAudit():{sex:NOT_SAID,race:NOT_SAID}),scores:{[x.key]:x.s}});
 return recs;
}
const hrFairCalc=(ri,pi)=>auditCalc(hrFairRecords(pi),FAIR_REQS[ri].k);
{const raw=fairnessOpPage;fairnessOpPage=function(){
 const html=raw(),ri=Math.min(Number(S.fairReq)||0,FAIR_REQS.length-1),pi=S.fairPeriod===undefined?FAIR_PERIODS.length-1:Math.min(Number(S.fairPeriod)||0,FAIR_PERIODS.length-1);
 const a=hrFairCalc(ri,pi),byQ=FAIR_PERIODS.map((_,p)=>hrFairCalc(ri,p));
 const trend=(g,cat)=>byQ.map(q=>{const r=q.groups.find(x=>x.g===g).rows.find(x=>x.cat===cat);return r.sup||r.rate===null?'–':auditPct(r.rate);}).join(' → ');
 return html+`<section class="sheet hr-fair"><h2>Human ratings</h2><p class="fine">Teammates’ ratings of ${esc(FAIR_REQS[ri].n)}, ${esc(FAIR_PERIODS[pi])}, as a separate series. Sample data; groups under ${FAIR_MIN} hidden; median ${a.median ?? '–'}.</p>${auditTable(a,{op:true,trend})}</section>`;
};}
