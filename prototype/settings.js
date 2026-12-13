// Company settings (Admin only): roles and permissions, approvals, notification templates, company defaults and
// the company audit log. Ideas borrowed (concepts only) from HR settings, workflow and notification tools.
// Privacy rule: nothing here can loosen a candidate privacy rule. The permissions matrix is read-only and mirrors what
// the prototype enforces (probePermissions checks it against the real rules). Approvals can only add a check, never
// remove one. Templates keep their required lines whatever is saved. Defaults are bounded. Every change is audited.
// Reveal rule with a second OK: the reveal still belongs to the person who asked, for one job (spec 6.5). It waits,
// unrevealed and unannounced to the candidate, until a different teammate who can reveal approves; only then does the
// normal reveal run (safety limit, company, job and candidate checks all apply at that moment).
globalThis.TB??={modals:{},actions:{},forms:{}};
const RSET_TABS=[['roles','Roles and permissions'],['approvals','Approvals'],['templates','Notification templates'],['defaults','Company defaults'],['reminders','Reminders'],['records','Records'],['audit','Audit log']];
const SETTINGS_AUDIT=['settings','reveal-ok','team','company'];
const TIME_ZONES=[['America/New_York','Eastern'],['America/Chicago','Central'],['America/Denver','Mountain'],['America/Phoenix','Arizona'],['America/Los_Angeles','Pacific'],['America/Anchorage','Alaska'],['Pacific/Honolulu','Hawaii']];
const DEFAULT_TZ='America/Chicago';
function ensureSettings(){
 S.settings??={};const s=S.settings;
 s.approvals??={};s.approvals.jobApprover??='any';s.approvals.secondReveal??=false;
 s.templates??={};s.defaults??={};s.defaults.min??=2;s.defaults.tz??=DEFAULT_TZ;
 S.revealOks??=[];return s;
}
const companyTz=()=>S.role==='candidate'?DEFAULT_TZ:(S.settings?.defaults?.tz||DEFAULT_TZ);
const defaultMin=()=>ensureSettings().defaults.min;
const tzLabel=tz=>TIME_ZONES.find(t=>t[0]===tz)?.[1]||tz;

/* ---------- who may change settings ---------- */
const settingsAllowed=()=>S.role==='recruiter'&&viewerMember()?.role==='Admin';
const settingsGuard=()=>settingsAllowed()?'':'Only Admins can change settings.';
function audit(text,extra={}){activity('settings',text,{by:viewerMember()?.name||'Sam Rivera',...extra});}

/* ---------- roles and permissions (read-only) ---------- */
// What each role can do. 'shared' means only for candidates a recruiter shared with them.
const PERMS=[['read','Read evidence'],['reveal','Reveal identity'],['share','Share with a hiring manager'],['comment','Comment on evidence'],['approve','Approve job requests'],['jobs','Manage jobs'],['results','See results'],['settings','Manage settings']];
const PERM_ROLES=['Admin','Recruiter',HM_ROLE];
const PERM_MATRIX={
 Admin:{read:true,reveal:true,share:true,comment:true,approve:true,jobs:true,results:true,settings:true},
 Recruiter:{read:true,reveal:true,share:true,comment:true,approve:false,jobs:true,results:true,settings:false},
 [HM_ROLE]:{read:'shared',reveal:false,share:false,comment:'shared',approve:false,jobs:false,results:false,settings:false}
};
// Job requests: any active Admin, or one named Admin. If the named Admin leaves or changes role, any Admin can approve.
const namedApprover=()=>{const id=ensureSettings().approvals.jobApprover;return id==='any'?null:(S.team||[]).find(m=>m.id===id&&m.role==='Admin'&&m.status==='active'&&!m.pending)||null;};
const mayApproveJobRequest=m=>!!m&&m.role==='Admin'&&m.status==='active'&&!m.pending&&(!namedApprover()||namedApprover().id===m.id);
// Asks the real rules what a role can do, without leaving any trace. The test compares this with PERM_MATRIX.
function probePermissions(role){
 const you=(S.team||[]).find(m=>m.you),was={role:S.role,you:you?.role},keep={shares:[...(S.shares||[])],comments:[...(S.comments||[])],activity:[...S.activity]};
 const hmRole=role===HM_ROLE;
 try{
  if(hmRole)S.role='manager';else{S.role='recruiter';if(you)you.role=role;}
  const me=viewerMember(),hm=hmRole?me:hmsFor(S.jobId)[0],ids=allCandidates().map(c=>c.id);
  // Read and comment: give the hiring manager one share, then see which of two candidates each role can reach.
  const [a,b]=ids.filter(id=>!(S.shares||[]).some(s=>s.cid===id&&s.jobId===S.jobId));
  if(hmRole)S.shares.push({id:'probe',cid:a,jobId:S.jobId,to:me.id,toName:me.name,from:'t1',fromName:'',at:new Date().toISOString(),ask:null});
  const reach=cid=>canSeeCandidate(me,cid,S.jobId),level=(x,y)=>x&&y?true:x?'shared':false;
  const read=level(reach(a),reach(b));
  const comment=level(addComment({cid:a,jobId:S.jobId,text:'The evidence covers routing.'})==='',addComment({cid:b,jobId:S.jobId,text:'The evidence covers routing.'})==='');
  const share=!!hm&&shareCandidate(b,hm.id)==='';
  const ws=hmRole?'manager':'recruiter';
  return {read,reveal:viewerMayReveal(),share,comment,approve:mayApproveJobRequest(me),jobs:'jobs' in SLUGS[ws],results:'results' in SLUGS[ws],settings:settingsAllowed()};
 }finally{S.role=was.role;if(you)you.role=was.you;S.shares=keep.shares;S.comments=keep.comments;S.activity=keep.activity;}
}
const permCell=v=>v===true?`<span class="set-yes">${icon('check')}Yes</span>`:v==='shared'?`<span class="set-some">${icon('user')}Shared with them</span>`:`<span class="set-no">${icon('minus')}No</span>`;
function rolesTab(){
 return `<div class="sheet"><h2>Roles and permissions</h2><p class="fine">Read-only. Change someone’s role from Admin.</p><div class="set-matrix-wrap"><table class="set-matrix"><caption class="sr">What each role can do</caption><thead><tr><th scope="col">Can</th>${PERM_ROLES.map(r=>`<th scope="col">${esc(r)}</th>`).join('')}</tr></thead><tbody>${PERMS.map(([k,l])=>`<tr><th scope="row">${esc(l)}</th>${PERM_ROLES.map(r=>`<td>${permCell(PERM_MATRIX[r][k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="fine">Reveals also need an approved company, an open job and a reveal left today.</p></div>`;
}

/* ---------- approvals ---------- */
const needsSecondOk=()=>!!ensureSettings().approvals.secondReveal;
const revealers=()=>(S.team||[]).filter(m=>m.status==='active'&&!m.pending&&REVEAL_ROLES.includes(m.role));
function setJobApprover(id){
 const g=settingsGuard();if(g)return g;const s=ensureSettings();
 const m=id==='any'?null:(S.team||[]).find(x=>x.id===id);
 if(id!=='any'&&!(m&&m.role==='Admin'&&m.status==='active'&&!m.pending))return 'Choose any Admin or an active Admin.';
 if(s.approvals.jobApprover===id)return '';
 const was=s.approvals.jobApprover==='any'?'Any Admin':(S.team||[]).find(x=>x.id===s.approvals.jobApprover)?.name||'Any Admin';
 s.approvals.jobApprover=id;audit(`Job requests are now approved by ${m?m.name:'any Admin'}`,{area:'Approvals',changes:[{field:'Job request approver',from:was,to:m?m.name:'Any Admin'}]});return '';
}
function setSecondReveal(on){
 const g=settingsGuard();if(g)return g;const s=ensureSettings();on=!!on;
 if(s.approvals.secondReveal===on)return '';
 if(on&&revealers().length<2)return 'A second OK needs at least two Admins or Recruiters on the team.';
 s.approvals.secondReveal=on;audit(on?'Turned on a second OK for reveals':'Turned off the second OK for reveals',{area:'Approvals',changes:[{field:'Second OK for reveals',from:on?'Off':'On',to:on?'On':'Off'}]});return '';
}
const revealWaiting=(cid,jobId=S.jobId)=>(S.revealOks||[]).find(r=>r.cid===cid&&r.jobId===jobId&&r.status==='waiting')||null;
// Called from revealCandidate when a second OK is on. The candidate is not told; nothing is revealed or counted yet.
function requestSecondOk(cid,via){
 ensureSettings();const had=revealWaiting(cid);if(had)return had;
 const me=viewerMember(),r={id:'ro'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),cid,jobId:S.jobId,jobTitle:S.jobTitle,via,by:me?.id||'t1',byName:me?.name||'Sam Rivera',at:new Date().toISOString(),status:'waiting'};
 S.revealOks.unshift(r);
 activity('reveal-ok',`${r.byName} asked for a second OK to reveal Candidate #${cid}`,{cid,jobId:S.jobId,by:r.byName});
 return r;
}
const secondOkers=r=>revealers().filter(m=>m.id!==r.by&&onJob(m,r.jobId));
function decideSecondOk(id,approverId,approve){
 const r=(S.revealOks||[]).find(x=>x.id===id);
 if(!r||r.status!=='waiting')return 'This request isn’t waiting any more.';
 const m=(S.team||[]).find(x=>x.id===approverId);
 if(!m||m.id===r.by)return 'A different teammate must approve. You can’t approve your own reveal.';
 if(!secondOkers(r).some(x=>x.id===m.id))return `${m.name} can’t approve reveals for this job.`;
 if(approve){
  if(r.jobId!==S.jobId)switchJob(r.jobId);
  if(!revealCandidate(r.cid,r.via,true))return 'This candidate can’t be revealed right now. Check your company status, reveal limit and job.';
 }
 Object.assign(r,{status:approve?'approved':'declined',okBy:m.id,okByName:m.name,okAt:new Date().toISOString()});
 activity('reveal-ok',`${m.name} ${approve?'approved':'declined'} ${r.byName}’s reveal of Candidate #${r.cid}`,{cid:r.cid,jobId:r.jobId,by:m.name});
 return '';
}
function cancelSecondOk(id){
 const r=(S.revealOks||[]).find(x=>x.id===id),me=viewerMember();
 if(!r||r.status!=='waiting')return 'This request isn’t waiting any more.';
 if(r.by!==me?.id)return 'Only the person who asked can cancel.';
 r.status='cancelled';activity('reveal-ok',`${r.byName} cancelled the reveal request for Candidate #${r.cid}`,{cid:r.cid,jobId:r.jobId,by:r.byName});return '';
}
const okButtons=r=>{const me=viewerMember(),okers=secondOkers(r);return `${okers.map(m=>btn(`Approve as ${esc(m.name)}`,'reveal-ok',{id:`${r.id}|${m.id}`,class:'small'})).join('')}${okers.map(m=>btn(`Decline as ${esc(m.name)}`,'reveal-ok-decline',{id:`${r.id}|${m.id}`,class:'ghost small'})).join('')}${r.by===me?.id?btn('Cancel request','reveal-ok-cancel',{id:r.id,class:'ghost small'}):''}`;};
// The candidate detail shows a waiting reveal here, in place of the reveal itself.
function secondOkCallout(c){
 const r=revealWaiting(c.id);if(!r)return '';
 return `<div class="set-wait"><p class="callout live">${icon('clock')}<span>Waiting for a teammate’s OK to reveal. Asked by ${esc(r.byName)} ${prettyTime(r.at)}.</span></p><div class="row">${okButtons(r)}</div></div>`;
}
function approvalsTab(){
 const s=ensureSettings().approvals,admins=(S.team||[]).filter(m=>m.role==='Admin'&&m.status==='active'&&!m.pending);
 const waiting=(S.revealOks||[]).filter(r=>r.status==='waiting');
 return `<form id="set-approvals-form" class="sheet"><h2>Approvals</h2><label class="field"><span>Job requests are approved by</span><select name="jobApprover"><option value="any" ${s.jobApprover==='any'?'selected':''}>Any Admin</option>${admins.map(m=>`<option value="${esc(m.id)}" ${s.jobApprover===m.id?'selected':''}>${esc(m.name)}</option>`).join('')}</select></label><label class="check-option"><input type="checkbox" name="secondReveal" value="on" ${s.secondReveal?'checked':''}> Require a second teammate’s OK before a reveal</label><small class="field-help set-help">Identity stays hidden until a different Admin or Recruiter on the job approves.</small><div id="set-approvals-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Save approvals</button></div></form><div class="sheet"><h2>Reveals waiting for an OK</h2>${waiting.length?`<div class="co-list">${waiting.map(r=>`<article class="set-wait-row"><div class="co-row"><div><strong>Candidate #${esc(r.cid)}</strong><span>${esc(r.jobTitle)} · asked by ${esc(r.byName)} ${prettyTime(r.at)}</span></div></div><div class="row">${okButtons(r)}</div></article>`).join('')}</div>`:'<p class="fine">Nothing waiting.</p>'}</div>`;
}
TB.forms['set-approvals-form']=(f,fd)=>{
 const err=setJobApprover(String(fd.get('jobApprover')||'any'))||setSecondReveal(fd.get('secondReveal')==='on');
 if(err){const e=$('#set-approvals-error');if(e)e.textContent=err;return;}
 render();toast('Approvals saved.');
};
const splitIds=id=>String(id||'').split('|');
TB.actions['reveal-ok']=(b,id)=>{const [rid,mid]=splitIds(id),err=decideSecondOk(rid,mid,true);render();toast(err||'Approved. The reveal is logged.');};
TB.actions['reveal-ok-decline']=(b,id)=>{const [rid,mid]=splitIds(id),err=decideSecondOk(rid,mid,false);render();toast(err||'Declined. Identity stays hidden.');};
TB.actions['reveal-ok-cancel']=(b,id)=>{const err=cancelSecondOk(id);render();toast(err||'Request cancelled.');};

/* ---------- notification templates ---------- */
// Subject and intro are editable. Required paragraphs are locked: they are added on every send and can't be edited.
const TEMPLATES={
 invite:{name:'Invite message',subject:'Show the work behind your application for {job}',intro:"Thanks for applying for {job} at {company}.\n\nIf you'd like, you can show us work you've done: a repository, a walkthrough video or a write-up. You choose what to share, and we read the work before we see who you are.",locked:['{link}',"Taking part is optional. Your application continues either way. If you'd like another way to show your skills, reply to this email."]},
 referral:{name:'Referral message',subject:'{company} invites you to show your work for {job}',intro:'Someone at {company} suggested we invite you to show your work for our {job} role. You choose what to share, and we read the work before we see who you are.',locked:['{link}',"Taking part is optional. Nothing changes if you don’t. If you'd like another way to show your skills, reply to this email."]},
 update:{name:'Candidate updates',subject:'An update from {company} about {job}',intro:'Here’s an update on your application for {job} at {company}.',locked:['{update}']}
};
const LOCKED_LABEL={'{link}':'The invite link','{update}':'The update, in its fixed wording'};
const SUBJECT_MAX=120,INTRO_MAX=600;
const tplOf=kind=>{const t=TEMPLATES[kind],saved=ensureSettings().templates[kind]||{};return {subject:saved.subject||t.subject,intro:saved.intro||t.intro,locked:t.locked};};
const fill=(text,ctx,keys)=>keys.reduce((s,k)=>s.split(`{${k}}`).join(ctx[k]??''),String(text));
// One composer for every employer-sent message. Saved text fills only {job} and {company}; locked lines come from code.
function composeEmail(kind,ctx,draft){
 const t={...tplOf(kind),...(draft||{}),locked:TEMPLATES[kind].locked};
 const user=s=>fill(s,ctx,['job','company']);
 const locked=t.locked.map(p=>fill(p,ctx,['job','company','link','update']));
 return {subject:user(t.subject),intro:user(t.intro),locked,body:[user(t.intro),...locked].join('\n\n')};
}
function templateError(subject,intro){
 if(!subject)return 'Add a subject.';
 if(!intro)return 'Add an intro.';
 if(subject.length>SUBJECT_MAX)return `Keep the subject to ${SUBJECT_MAX} characters.`;
 if(intro.length>INTRO_MAX)return `Keep the intro to ${INTRO_MAX} characters.`;
 if(/https?:\/\/|www\./i.test(subject+intro))return 'Leave out links. Truthboard adds the invite link.';
 if(/\b(mandatory|you must|is required|are required|required to|have to)\b/i.test(subject+' '+intro))return 'Taking part is optional. Remove wording that says it’s required.';
 const left=(subject+intro).match(/\{(?!job\}|company\})[^}]*\}/);if(left)return `${left[0]} isn’t available here. Use {job} or {company}.`;
 return '';
}
function saveTemplate(kind,{subject,intro}={}){
 const g=settingsGuard();if(g)return g;if(!TEMPLATES[kind])return 'Choose a template.';
 subject=String(subject||'').trim();intro=String(intro||'').replace(/\r/g,'').trim();
 const err=templateError(subject,intro);if(err)return err;
 const cur=tplOf(kind),changed=[subject!==cur.subject&&'subject',intro!==cur.intro&&'intro'].filter(Boolean);
 if(!changed.length)return '';
 ensureSettings().templates[kind]={subject,intro};
 audit(`Edited the ${TEMPLATES[kind].name.toLowerCase()} ${changed.join(' and ')}`,{note:`Subject: ${subject}`,area:'Templates',changes:[subject!==cur.subject&&{field:'Subject',from:cur.subject,to:subject},intro!==cur.intro&&{field:'Intro',from:cur.intro,to:intro}].filter(Boolean)});return '';
}
function resetTemplate(kind){
 const g=settingsGuard();if(g)return g;const s=ensureSettings();if(!TEMPLATES[kind])return 'Choose a template.';
 if(!s.templates[kind])return '';const was=s.templates[kind];delete s.templates[kind];audit(`Restored the default ${TEMPLATES[kind].name.toLowerCase()}`,{area:'Templates',changes:[{field:'Subject',from:was.subject,to:TEMPLATES[kind].subject}]});return '';
}
const tplKind=()=>TEMPLATES[S.tplKind]?S.tplKind:'invite';
const previewCtx=kind=>({job:S.jobTitle||'Your job',company:S.company.name||'Your company',link:typeof inviteUrl==='function'?inviteUrl(S.jobId):'',update:kind==='update'?`${CANDIDATE_UPDATES.talk[0]}. ${CANDIDATE_UPDATES.talk[1]}`:''});
const paras=t=>String(t).split(/\n{2,}/).map(p=>`<p>${esc(p).replace(/\n/g,'<br>')}</p>`).join('');
function previewHtml(kind,draft){
 const m=composeEmail(kind,previewCtx(kind),draft),frame=TB.emailFrame||(x=>x);
 return frame(`<p class="set-pv-subject"><span>Subject</span>${esc(m.subject)}</p><div class="set-pv-body">${paras(m.intro)}${m.locked.map(p=>`<div class="set-pv-locked">${icon('lock')}<div>${paras(p)}</div></div>`).join('')}</div>`);
}
function templatesTab(){
 const kind=tplKind(),t=tplOf(kind);
 return `<div class="filters"><div class="tabs" role="group" aria-label="Template">${Object.entries(TEMPLATES).map(([k,x])=>`<button class="${k===kind?'active':''}" data-act="set-tpl" data-id="${k}" aria-pressed="${k===kind}">${esc(x.name)}</button>`).join('')}</div></div><form id="set-tpl-form" class="sheet"><input type="hidden" name="kind" value="${kind}"><h2>${esc(TEMPLATES[kind].name)}</h2><label class="field"><span>Subject</span><input class="input" name="subject" maxlength="${SUBJECT_MAX}" value="${esc(t.subject)}" required></label><label class="field"><span>Intro</span><textarea class="input" name="intro" rows="5" maxlength="${INTRO_MAX}" required>${esc(t.intro)}</textarea><small>Use {job} and {company} to fill in the job and your company.</small></label><div class="field"><span>Required lines</span><ul class="set-locked">${t.locked.map(p=>`<li>${icon('lock')}<span>${esc(LOCKED_LABEL[p]||p)}</span></li>`).join('')}</ul></div><div id="set-tpl-error" class="error" role="alert"></div><div class="row end">${ensureSettings().templates[kind]?btn('Restore default','set-tpl-reset',{id:kind,class:'secondary'}):''}<button class="btn primary" type="submit">Save template</button></div></form><div class="sheet"><h2>Preview</h2><div id="set-preview" class="set-pv">${previewHtml(kind)}</div></div>`;
}
TB.actions['set-tpl']=(b,id)=>{S.tplKind=TEMPLATES[id]?id:'invite';render();};
TB.actions['set-tpl-reset']=(b,id)=>{const err=resetTemplate(id);render();toast(err||'Default restored.');};
TB.forms['set-tpl-form']=(f,fd)=>{
 const kind=String(fd.get('kind')),err=saveTemplate(kind,{subject:fd.get('subject'),intro:fd.get('intro')});
 if(err){const e=$('#set-tpl-error');if(e)e.textContent=err;return;}
 render();toast('Template saved.');
};
// Live preview while typing. Required lines always come from the template, never the form.
document.addEventListener?.('input',e=>{
 const f=e.target?.closest?.('#set-tpl-form'),pv=$('#set-preview');if(!f||!pv)return;
 const fd=new FormData(f),kind=String(fd.get('kind'));if(!TEMPLATES[kind])return;
 pv.innerHTML=previewHtml(kind,{subject:String(fd.get('subject')||''),intro:String(fd.get('intro')||'')});
});

/* ---------- company defaults ---------- */
function saveDefaults({min,tz}={}){
 const g=settingsGuard();if(g)return g;const d=ensureSettings().defaults;
 const n=Number(min);if(!Number.isInteger(n)||n<1||n>4)return 'Choose 1 to 4 samples.';
 if(!TIME_ZONES.some(t=>t[0]===tz))return 'Choose a U.S. time zone.';
 const notes=[];if(n!==d.min)notes.push(`enough evidence from ${d.min} to ${n} samples for new jobs`);if(tz!==d.tz)notes.push(`time zone from ${tzLabel(d.tz)} to ${tzLabel(tz)}`);
 if(!notes.length)return '';
 const changes=[n!==d.min&&{field:'Samples for enough evidence',from:String(d.min),to:String(n)},tz!==d.tz&&{field:'Time zone',from:tzLabel(d.tz),to:tzLabel(tz)}].filter(Boolean);
 d.min=n;d.tz=tz;audit(`Changed company defaults: ${notes.join('; ')}`,{area:'Defaults',changes});return '';
}
function defaultsTab(){
 const d=ensureSettings().defaults;
 return `<form id="set-defaults-form" class="sheet"><h2>Company defaults</h2><label class="field"><span>Samples needed for enough evidence</span><select name="min">${[1,2,3,4].map(n=>`<option value="${n}" ${n===d.min?'selected':''}>${n} ${n===1?'sample':'samples'}</option>`).join('')}</select><small>Applies to new jobs. Each job can still change it.</small></label><div class="field"><span>Reveals</span><p class="set-readonly">${revealsIncludedLine()}</p></div><label class="field"><span>Time zone</span><select name="tz">${TIME_ZONES.map(([v,l])=>`<option value="${v}" ${v===d.tz?'selected':''}>${l}</option>`).join('')}</select></label><div id="set-defaults-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Save defaults</button></div></form>`;
}
TB.forms['set-defaults-form']=(f,fd)=>{
 const err=saveDefaults({min:fd.get('min'),tz:String(fd.get('tz'))});
 if(err){const e=$('#set-defaults-error');if(e)e.textContent=err;return;}
 render();toast('Defaults saved.');
};

/* ---------- audit log ---------- */
function auditTab(){
 if(typeof auditTabEnh==='function')return auditTabEnh();
 const logs=S.activity.filter(a=>SETTINGS_AUDIT.includes(a.type));
 return `<div class="sheet"><h2>Audit log</h2>${logs.length?`<div class="timeline">${logs.map(a=>`<article class="tl"><span class="tl-ico">${icon(a.type==='reveal-ok'?'eye':a.type==='team'?'user':'check')}</span><div><h3>${esc(a.text)}</h3><p>${esc(a.by||'Sam Rivera')}${a.note?` · ${esc(a.note)}`:''}</p></div><time datetime="${a.at}">${prettyTime(a.at)}</time></article>`).join('')}</div>`:'<p class="fine">No changes yet.</p>'}</div>`;
}

/* ---------- page ---------- */
const rsetTab=()=>RSET_TABS.some(t=>t[0]===S.rsetTab)?S.rsetTab:'roles';
const rsetTitle=()=>`Settings · ${RSET_TABS.find(t=>t[0]===rsetTab())[1]}`;
const settingsButton=()=>settingsAllowed()?btn('Settings','nav',{id:'rsettings'}):'';
function companySettingsPage(){
 ensureSettings();
 const back=btn('Back to Admin','nav',{id:'company'});
 if(!settingsAllowed())return `${head('Settings','Company settings are managed by Admins.',back)}${empty('Only Admins can open Settings.','Ask an Admin on your team to make a change.')}`;
 const tab=rsetTab(),body=(TB.rsetTabs?.[tab]||{roles:rolesTab,approvals:approvalsTab,templates:templatesTab,defaults:defaultsTab,reminders:typeof remindersTab==='function'?remindersTab:auditTab,records:typeof recordsTab==='function'?recordsTab:auditTab,audit:auditTab}[tab])();
 return `${head('Settings','Roles, approvals, messages and defaults for your company.',back)}<div class="settings"><nav class="subnav" aria-label="Company settings">${RSET_TABS.map(([id,l])=>`<a href="#/recruiter/settings/${id}" class="${tab===id?'active':''}" ${tab===id?'aria-current="page"':''}>${l}</a>`).join('')}</nav><section class="settings-body stack">${body}</section></div>`;
}
