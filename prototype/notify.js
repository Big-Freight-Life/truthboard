// Notifications, email sender and company branding (gap analysis build order 4 and 5). Nothing is ever sent.
//  1. Notification center: a bell in the top bar with an unread count and a list. Items are derived from what each
//     person can already see, so nothing new is exposed:
//     - Candidates: built only from candLogs() (which drops every EMPLOYER_ONLY type), their own requests, a policy
//       change and an open invite. Employer-internal events (shares, comments, reminders, requests) can't reach them.
//     - Admins and Recruiters: requests waiting for them, a hiring manager asking to talk, comments on their jobs,
//       reminders and feedback due addressed to them, reveal OKs, and jobs they're on being filled or closed.
//     - Hiring managers: shares with them, comments on candidates shared with them, decisions on their own job
//       requests, their reminders, and their jobs being filled or closed. Never anything about other jobs.
//     - Operators: data requests due or overdue, new data requests, a company waiting for review, open candidate requests.
//     Each item follows the person's in-app preference (employers: Your account; candidates: Settings > Notifications).
//     Read state is per person and lives in this browser.
//  2. Wider candidate notification settings: updates, request replies, policy changes and invites, each in-app or email.
//  3. Settings > Email (Admin only): sender display name ("<name> via Truthboard") and a reply-to on the verified
//     domain, shown in the template previews. Mail goes from the operator's sending domain.
//  4. Settings > Branding (Admin only): a simulated logo and an accent colour that must reach 4.5:1 against white
//     text. Applied only to the candidate-facing invite page and email previews (BRAND_SURFACES), never to masked
//     evidence, review, compare or candidate detail, so no candidate is ever styled differently from another.
globalThis.TB??={modals:{},actions:{},forms:{}};
TB.rsetTabs??={};

/* ---------- preferences ---------- */
// One more employer preference for job-level events. Older saved accounts without it count as on.
if(typeof AC_NOTIF!=='undefined'&&!AC_NOTIF.some(([k])=>k==='jobs'))AC_NOTIF.push(['jobs','Jobs and reveals','A job you’re on is filled or closed, or a reveal waits for your OK.']);
const CN_PREFS=[
 ['updates','Updates about your work','A company viewed or revealed your work, sent an update, or its access ended.'],
 ['replies','Replies to your requests','A reply to a review, correction or accommodation request, or to being considered without AI ratings.'],
 ['policy','Policy changes','The privacy notice or terms change. Changes that need your OK are always emailed.'],
 ['invites','Invites','A company asks to see your work.']];
const CN_ALWAYS=['Sign-in links and codes','A company revealing your profile','Changes to the terms or privacy notice that need your OK','Account deletion and data export confirmations','Privacy request confirmations and replies'];
const candNotif=()=>{S.cNotif??={};for(const [k] of CN_PREFS)S.cNotif[k]??={app:true,email:k!=='policy'};return S.cNotif;};
function saveCandNotif(prefs){
 if(S.role!=='candidate')return 'Only the candidate can change these.';
 const cur=candNotif();for(const [k] of CN_PREFS)cur[k]={app:!!prefs?.[k]?.app,email:!!prefs?.[k]?.email};return '';
}
TB.candNotif=()=>{
 const p=candNotif();
 return `<form id="cn-notif-form" class="sheet"><h2>What reaches you, and where</h2><p class="fine">Choose in-app, email or both for each kind of update. This prototype sends no email.</p><div class="set-matrix-wrap"><table class="set-matrix ac-notif"><caption class="sr">Candidate notification preferences</caption><thead><tr><th scope="col">Update</th><th scope="col">In-app</th><th scope="col">Email</th></tr></thead><tbody>${CN_PREFS.map(([k,t,d])=>`<tr><th scope="row">${esc(t)}<small>${esc(d)}</small></th><td><label class="check-option"><input type="checkbox" name="${k}.app" ${p[k].app?'checked':''}><span class="sr">${esc(t)} in-app</span></label></td><td><label class="check-option"><input type="checkbox" name="${k}.email" ${p[k].email?'checked':''}><span class="sr">${esc(t)} by email</span></label></td></tr>`).join('')}</tbody></table></div><p class="fine">Always sent by email, whatever you choose: ${CN_ALWAYS.map(esc).join('; ')}.</p><div class="row end"><button class="btn primary" type="submit">Save preferences</button></div></form>`;
};
TB.forms['cn-notif-form']=(f,fd)=>{const err=saveCandNotif(Object.fromEntries(CN_PREFS.map(([k])=>[k,{app:fd.has(k+'.app'),email:fd.has(k+'.email')}])));render();toast(err||'Preferences saved.');};

/* ---------- events that can't be derived ---------- */
// Closing a job keeps no reason on the job, so note it here for the team on that job.
const ntfEvents=()=>S.ntfEvents??=[];
if(typeof closeCurrentJob==='function'){
 const ntfCloseRaw=closeCurrentJob;
 closeCurrentJob=function(reason='filled',...rest){
  const jobId=S.jobId,jobTitle=S.jobTitle,by=viewerMember()?.id||'',out=ntfCloseRaw.call(this,reason,...rest);
  ntfEvents().unshift({id:'ev'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),kind:reason==='other'?'closed':'filled',jobId,jobTitle,by,at:new Date().toISOString()});
  return out;
 };
}
// A demo policy change so the candidate list shows one. Draft documents, so it is informational only.
const NTF_POLICY=[{id:'pol-2026-12',at:'2026-12-13T15:00:00.000Z',text:'The draft privacy notice was updated',sub:'What we collect, and how long we keep it',href:'/privacy'}];

/* ---------- items per role ---------- */
const NTF_ICON={viewed:'eye',revealed:'user',update:'info',access:'lock',reply:'check',policy:'file',invite:'briefcase',share:'user',ask:'user',comment:'edit',request:'list',decided:'check',feedback:'list',reminder:'clock',okwait:'eye',okdone:'eye',filled:'briefcase',closed:'lock',datareq:'shield',company:'shield',cRequest:'info'};
const ntfId=(...p)=>'n'+hash32(p.join('|')).toString(36);
const jobTitleOf=id=>(id===S.jobId?S.jobTitle:S.jobs?.[id]?.jobTitle)||'';
function candItems(){
 const out=[];
 // candLogs() already removes every employer-only type and other candidates' entries.
 for(const a of candLogs()){
  const kind=a.type==='view'?'viewed':a.type==='reveal'?'revealed':a.type==='status-update'?'update':a.type==='access-ended'?'access':a.type==='ai-alt'&&/\b(acknowledged|completed)\b/.test(a.text)?'reply':null;
  if(!kind)continue;
  out.push({id:ntfId(a.type,a.at,a.text),kind,pref:kind==='reply'?'replies':'updates',text:a.text,sub:a.job||'',at:a.at,href:'/candidate/activity'});
 }
 for(const q of S.requests||[])if(q.status==='Resolved')out.push({id:ntfId('q',q.id),kind:'reply',pref:'replies',text:`Your request has a reply: ${REQUEST_TYPES[q.type]?.[0]||'Request'}`,sub:'',at:q.resolvedAt||new Date(q.at).toISOString(),href:'/candidate/settings/data'});
 for(const p of NTF_POLICY)out.push({...p,id:ntfId('pol',p.id),kind:'policy',pref:'policy'});
 const ci=S.cInvite;if(ci&&!ci.shared)out.push({id:ntfId('inv',ci.code,ci.at),kind:'invite',pref:'invites',text:`${ci.co} asked to see your work for “${ci.job}”`,sub:'Optional. Your application continues either way.',at:ci.at||new Date().toISOString(),href:'/candidate/evidence'});
 return out;
}
const DECIDED=/^(Approved|Asked for changes|Declined)/;
function teamItems(m){
 if(!m)return [];
 const out=[],mgr=isHM(m),home=mgr?'/manager/inbox':'/recruiter/review';
 for(const s of S.shares||[]){
  if(s.to===m.id)out.push({id:ntfId('sh',s.id),kind:'share',pref:'shares',text:`${s.fromName} shared Candidate #${s.cid} with you`,sub:s.jobTitle||jobTitleOf(s.jobId),at:s.at,href:'/manager/inbox',cid:s.cid,jobId:s.jobId});
  if(!mgr&&s.from===m.id&&s.ask&&!s.ask.declined)out.push({id:ntfId('ask',s.id,s.ask.at),kind:'ask',pref:'shares',text:`${s.toName} asked you to talk to Candidate #${s.cid}`,sub:s.jobTitle||jobTitleOf(s.jobId),at:s.ask.at,href:'/recruiter/review',cid:s.cid,jobId:s.jobId});
 }
 for(const c of S.comments||[]){
  if(c.by===m.id)continue;
  const sees=mgr?(S.shares||[]).some(s=>s.to===m.id&&s.cid===c.cid&&s.jobId===c.jobId):onJob(m,c.jobId);
  if(sees)out.push({id:ntfId('cm',c.id),kind:'comment',pref:'comments',text:`${c.byName||'A teammate'} commented on Candidate #${c.cid}`,sub:jobTitleOf(c.jobId),at:c.at,href:home,cid:c.cid,jobId:c.jobId});
 }
 for(const r of typeof rqList==='function'?rqList():[]){
  if(r.by===m.id)r.history.forEach((h,i)=>{if(h.by!==m.id&&DECIDED.test(h.action))out.push({id:ntfId('rq',r.id,i,h.at),kind:'decided',pref:'requests',text:`Your request “${r.title}”: ${h.action.split(' · ')[0].toLowerCase()}`,sub:`By ${h.byName}`,at:h.at,href:'/manager/requests'});});
  if(!mgr&&r.status==='submitted'&&mayApproveJobRequest(m)){const h=[...r.history].reverse().find(x=>/Submitted|Resubmitted/.test(x.action))||r.history.at(-1);out.push({id:ntfId('rqw',r.id,h?.at),kind:'request',pref:'requests',text:`“${r.title}” is waiting for your decision`,sub:`Requested by ${r.byName}`,at:h?.at||new Date().toISOString(),href:'/recruiter/requests'});}
 }
 const remHref={closing:'/recruiter/jobs',request:'/recruiter/requests',followup:'/recruiter/review',interview:'/recruiter/review',feedback:'/recruiter/review',alt:'/recruiter/activity'};
 for(const r of typeof remindersFor==='function'?remindersFor(m.id):[]){
  const fb=r.kind==='feedback';
  out.push({id:ntfId('rm',r.id),kind:fb?'feedback':'reminder',pref:fb?'feedback':'reminders',text:r.text,sub:fb?'Feedback due':'Reminder',at:r.at,href:mgr?'/manager/inbox':remHref[r.kind]||'/recruiter/activity',cid:r.cid||'',jobId:r.jobId||''});
 }
 if(!mgr)for(const r of S.revealOks||[]){
  if(r.status==='waiting'&&typeof secondOkers==='function'&&secondOkers(r).some(x=>x.id===m.id))out.push({id:ntfId('ok',r.id),kind:'okwait',pref:'jobs',text:`${r.byName} asked for your OK to reveal Candidate #${r.cid}`,sub:r.jobTitle||jobTitleOf(r.jobId),at:r.at,href:'/recruiter/review',cid:r.cid,jobId:r.jobId});
  if(r.by===m.id&&['approved','declined'].includes(r.status)&&r.okBy!==m.id)out.push({id:ntfId('okd',r.id,r.status),kind:'okdone',pref:'jobs',text:`${r.okByName} ${r.status} your reveal of Candidate #${r.cid}`,sub:r.jobTitle||jobTitleOf(r.jobId),at:r.okAt,href:'/recruiter/review',cid:r.cid,jobId:r.jobId});
 }
 for(const e of ntfEvents())if(e.by!==m.id&&onJob(m,e.jobId))out.push({id:ntfId('ev',e.id),kind:e.kind,pref:'jobs',text:e.kind==='filled'?`“${e.jobTitle}” was filled`:`“${e.jobTitle}” was closed`,sub:'Candidates were told the role closed',at:e.at,href:mgr?'/manager/inbox':'/recruiter/jobs'});
 return out;
}
function operatorItems(){
 const out=[],now=Date.now();
 if(typeof drAll==='function')for(const r of drAll()){
  const due=drDue(r);
  if(due)out.push({id:ntfId('dr',r.ref,due),kind:'datareq',pref:'datarequests',text:due==='overdue'?`${r.ref} is overdue`:`${r.ref} is due in ${plural(drDaysLeft(r),'day')}`,sub:`${DR_TYPES[r.type][0]} request · due ${acDate(drDueAt(r))}`,at:new Date(Math.min(now,new Date(drDueAt(r)).getTime()-(due==='overdue'?0:DR_SOON_DAYS*AC_DAY))).toISOString(),href:'/operator/data-requests'});
  if(r.status==='received'&&!r.selfServe)out.push({id:ntfId('drn',r.ref),kind:'datareq',pref:'datarequests',text:`New data request ${r.ref}`,sub:`${DR_TYPES[r.type][0]} · ${DR_KINDS[r.kind][0]}`,at:r.at,href:'/operator/data-requests'});
 }
 if(S.company?.status==='unreviewed')out.push({id:ntfId('co',S.company.name,S.company.submittedAt),kind:'company',pref:'companies',text:`${S.company.name} is waiting for review`,sub:'Company review',at:new Date().toISOString(),href:'/operator/companies'});
 for(const q of S.requests||[])if(q.status!=='Resolved')out.push({id:ntfId('cq',q.id),kind:'cRequest',pref:'requests',text:`A candidate asked: ${REQUEST_TYPES[q.type]?.[0]||'Request'}`,sub:'Candidate request',at:new Date(q.at).toISOString(),href:'/operator/requests'});
 return out;
}
// Who is reading: one key per person, so read state never crosses people.
const ntfViewer=(role=S.role)=>role==='candidate'?{key:'cand'}:role==='operator'?{key:'op'}:(m=>m?{key:m.id,m}:null)(role==='manager'?managerMember():viewerMember());
function ntfPrefOn(role,v,pref){
 if(role==='candidate')return candNotif()[pref]?.app!==false;
 if(role==='operator')return true;
 return acctOf(v.m)?.notif?.[pref]?.app!==false;
}
const ntfReadSet=key=>(S.ntfRead??={})[key]??={};
function ntfItems(role=S.role){
 const v=ntfViewer(role);if(!v)return [];
 const raw=role==='candidate'?candItems():role==='operator'?operatorItems():teamItems(v.m);
 const read=ntfReadSet(v.key),seen=new Set();
 return raw.filter(i=>i.at&&ntfPrefOn(role,v,i.pref)&&!seen.has(i.id)&&seen.add(i.id))
  .sort((a,b)=>new Date(b.at)-new Date(a.at)).slice(0,30).map(i=>({...i,read:!!read[i.id]}));
}
const ntfUnread=(role=S.role)=>ntfItems(role).filter(i=>!i.read).length;
function ntfMarkRead(id,role=S.role){const v=ntfViewer(role);if(!v||!ntfItems(role).some(i=>i.id===id))return false;ntfReadSet(v.key)[id]=new Date().toISOString();return true;}
function ntfMarkAll(role=S.role){const v=ntfViewer(role);if(!v)return 0;const set=ntfReadSet(v.key),todo=ntfItems(role).filter(i=>!i.read);for(const i of todo)set[i.id]=new Date().toISOString();return todo.length;}

/* ---------- the bell ---------- */
let ntfOpen=false;
const ntfSettingsHref={candidate:'#/candidate/settings/notifications',recruiter:'#/recruiter/account',manager:'#/manager/account'};
const ntfRow=i=>`<li class="ntf-item ${i.read?'':'is-unread'}"><button class="ntf-open" data-act="ntf-open" data-id="${esc(i.id)}" data-href="#${esc(i.href)}"><span class="ntf-ico">${icon(NTF_ICON[i.kind]||'info')}</span><span class="ntf-txt"><strong>${esc(i.text)}</strong><small>${i.sub?`${esc(i.sub)} · `:''}${prettyTime(i.at)}</small></span>${i.read?'':'<span class="sr">Unread</span>'}</button>${i.read?'':`<button class="ntf-mark" data-act="ntf-read" data-id="${esc(i.id)}" aria-label="Mark read" title="Mark read">${icon('check')}</button>`}</li>`;
function ntfPanel(role,items){
 const n=items.filter(i=>!i.read).length,set=ntfSettingsHref[role];
 return `<div class="ntf-pop" id="ntf-pop" role="region" aria-label="Notifications"><div class="ntf-head"><h2>Notifications</h2>${n?`<button class="btn ghost small" data-act="ntf-all-read">Mark all read</button>`:''}</div>${items.length?`<ul class="ntf-list">${items.map(ntfRow).join('')}</ul>`:'<p class="ntf-empty">You’re all caught up.</p>'}${set?`<div class="ntf-foot"><a class="link" href="${set}">Notification settings</a></div>`:''}</div>`;
}
TB.bell=role=>{
 const items=ntfItems(role),n=items.filter(i=>!i.read).length,open=ntfOpen&&!menuOpen;
 return `<div class="ntf-wrap"><button class="ntf-bell" data-act="ntf-toggle" aria-expanded="${open}"${open?' aria-controls="ntf-pop"':''} aria-label="${n?`Notifications, ${n} unread`:'Notifications'}">${icon('bell')}${n?`<span class="ntf-n" aria-hidden="true">${n>9?'9+':n}</span>`:''}</button>${open?ntfPanel(role,items):''}</div>`;
};
TB.actions['ntf-toggle']=()=>{ntfOpen=!ntfOpen;menuOpen=false;render();if(ntfOpen)document.querySelector?.('.ntf-pop .ntf-open,.ntf-pop a')?.focus?.();};
TB.actions['ntf-read']=(b,id)=>{ntfMarkRead(id);render();document.querySelector?.('[data-act="ntf-toggle"]')?.focus?.();};
TB.actions['ntf-all-read']=()=>{const n=ntfMarkAll();render();toast(n?`Marked ${plural(n,'notification')} read.`:'Nothing unread.');};
TB.actions['ntf-open']=(b,id)=>{
 const it=ntfItems().find(i=>i.id===id);ntfOpen=false;if(!it){render();return;}
 ntfMarkRead(id);
 if(S.role==='recruiter'&&it.jobId&&it.jobId!==S.jobId&&S.jobs?.[it.jobId])switchJob(it.jobId);
 if(S.role==='recruiter'&&it.cid)S.sel=it.cid;
 if(S.role==='manager'&&it.cid){const sh=(S.shares||[]).find(s=>s.to===managerMember()?.id&&s.cid===it.cid&&s.jobId===it.jobId);if(sh)S.mSel=sh.id;}
 go(it.href);
};
document.addEventListener?.('click',e=>{if(ntfOpen&&!e.target?.closest?.('.ntf-wrap')&&!e.target?.closest?.('[data-act="menu"]')){ntfOpen=false;render();}});
document.addEventListener?.('keydown',e=>{if(e.key==='Escape'&&ntfOpen&&!modalState){ntfOpen=false;render();document.querySelector('[data-act="ntf-toggle"]')?.focus();}});
if(typeof window!=='undefined')window.addEventListener?.('hashchange',()=>{ntfOpen=false;});

/* ---------- Settings > Email: sender name and reply-to ---------- */
const SENDER_SUFFIX=' via Truthboard',SENDER_MAX=40,SEND_ADDRESS='invites@[Operator sending domain]';
const emailSettings=()=>{const s=ensureSettings();s.email??={};return s.email;};
const adminEmail=()=>(S.team||[]).find(m=>m.you)?.email||'';
const onDomain=email=>{const d=String(S.company.domain||'').toLowerCase();return !!d&&String(email||'').toLowerCase().split('@')[1]===d;};
const senderBase=()=>emailSettings().senderName||S.company.name||'Your company';
const senderName=()=>senderBase()+SENDER_SUFFIX;
// The saved reply-to, or the Admin's own work email while it's still on the verified domain.
const replyTo=()=>{const e=emailSettings();if(e.replyTo&&onDomain(e.replyTo))return e.replyTo;const a=adminEmail();return S.company.verified&&onDomain(a)?a:'';};
function senderError(name){
 if(!name)return 'Add a sender name.';
 if(name.length>SENDER_MAX)return `Keep the sender name to ${SENDER_MAX} characters.`;
 if(/truthboard/i.test(name))return '“via Truthboard” is added for you. Leave it out.';
 if(/[<>"@]|https?:|www\./i.test(name))return 'Use a plain name, without an email address or link.';
 return '';
}
function replyToError(addr){
 if(!S.company.verified)return 'Verify your company’s domain before setting a reply-to.';
 if(!AC_EMAIL.test(addr))return 'Enter an email address.';
 if(!onDomain(addr))return `Use an address at your verified domain, ${S.company.domain}.`;
 return '';
}
function saveEmailSettings({senderName:name,replyTo:addr}={}){
 const g=settingsGuard();if(g)return g;
 name=String(name??'').trim().replace(/\s+/g,' ');addr=String(addr??'').trim().toLowerCase();
 const err=senderError(name)||replyToError(addr);if(err)return err;
 const e=emailSettings(),wasName=senderName(),wasReply=replyTo()||'Not set',changes=[];
 if(name+SENDER_SUFFIX!==wasName)changes.push({field:'Sender name',from:wasName,to:name+SENDER_SUFFIX});
 if(addr!==replyTo())changes.push({field:'Reply-to',from:wasReply,to:addr});
 if(!changes.length)return '';
 e.senderName=name;e.replyTo=addr;audit(`Changed the email ${changes.map(c=>c.field.toLowerCase()).join(' and ')}`,{area:'Email',changes});return '';
}
const emailHead=()=>`<dl class="em-head"><div><dt>From</dt><dd>${esc(senderName())} &lt;${SEND_ADDRESS}&gt;</dd></div><div><dt>Reply-to</dt><dd>${replyTo()?esc(replyTo()):'<span class="em-none">Not set</span>'}</dd></div></dl>`;
// Wraps every candidate-facing email preview (settings.js previewHtml). Branding applies here and on the invite page only.
TB.emailFrame=inner=>`<div class="em-frame"${brandAttr('email')}>${emailHead()}${brandLogo('email')}${inner}</div>`;
function emailTab(){
 const e=emailSettings(),c=S.company;
 return `<form id="set-email-form" class="sheet"><h2>Sender and reply-to</h2><p class="fine">How emails to candidates show who they’re from.</p><label class="field"><span>Sender name</span><span class="em-sender"><input class="input" name="senderName" maxlength="${SENDER_MAX}" value="${esc(e.senderName||c.name||'')}" required><span class="em-suffix">${SENDER_SUFFIX.trim()}</span></span><small>Candidates see “${esc(senderName())}”.</small></label><label class="field"><span>Reply-to address</span><input class="input" name="replyTo" type="email" value="${esc(replyTo())}" placeholder="hiring@${esc(c.domain||'yourcompany.com')}" ${c.verified?'':'disabled'} required><small>${c.verified?`Must be at your verified domain, ${esc(c.domain)}. Candidates’ replies go here.`:'Verify your domain in Admin first.'}</small></label><div class="co-list">${acRow('Sending address',`${SEND_ADDRESS}. Set by the team that runs this Truthboard, on their verified sending domain.`,badge('Operator','','lock'))}</div><div id="set-email-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Save</button></div></form><div class="sheet"><h2>Preview</h2><div class="set-pv">${previewHtml('invite')}</div></div>`;
}
TB.forms['set-email-form']=(f,fd)=>{const err=saveEmailSettings({senderName:fd.get('senderName'),replyTo:fd.get('replyTo')});if(err){const el=$('#set-email-error');if(el)el.textContent=err;return;}render();toast('Email settings saved. Nothing is sent from the prototype.');};

/* ---------- Settings > Branding ---------- */
// Only these surfaces may carry a company's logo and colour. Anything a reviewer reads stays neutral.
const BRAND_SURFACES=['invite','email'];
const BRAND_MIN_CONTRAST=4.5,HEX=/^#[0-9a-f]{6}$/i;
const brandSettings=()=>{const s=ensureSettings();s.brand??={logo:null,accent:''};return s.brand;};
const lumOf=hex=>{const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=.03928?c/12.92:((c+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};
const contrastWithWhite=hex=>HEX.test(hex)?Math.round(1.05/(lumOf(hex)+.05)*100)/100:0;
function accentError(hex){
 if(!HEX.test(hex))return 'Enter a colour as six hex digits, like #1F4E79.';
 const c=contrastWithWhite(hex);
 if(c<BRAND_MIN_CONTRAST)return `White text on ${hex.toUpperCase()} has a contrast of ${c.toFixed(2)}:1. Choose a darker colour (${BRAND_MIN_CONTRAST}:1 or more).`;
 return '';
}
// The brand for a surface, or null. Review, evidence, compare and candidate detail always get null.
function brandFor(surface){
 if(!BRAND_SURFACES.includes(surface))return null;
 const b=S.settings?.brand;if(!b||(!b.logo&&!b.accent))return null;
 return {logo:b.logo,accent:HEX.test(b.accent||'')&&contrastWithWhite(b.accent)>=BRAND_MIN_CONTRAST?b.accent:''};
}
const brandAttr=surface=>{const b=brandFor(surface);return b?` data-brand${b.accent?` style="--tb-accent:${esc(b.accent)}"`:''}`:'';};
const logoMark=l=>`<span class="tb-logo" role="img" aria-label="${esc(l.alt)}">${esc(l.initials)}</span>`;
const brandLogo=surface=>{const b=brandFor(surface);return b?.logo?`<div class="tb-logo-row">${logoMark(b.logo)}<span>${esc(S.company.name)}</span></div>`:'';};
TB.brandAttr=brandAttr;TB.brandLogo=brandLogo;
function setLogo(on){
 const g=settingsGuard();if(g)return g;const b=brandSettings();on=!!on;if(!!b.logo===on)return '';
 const name=S.company.name||'Your company',initials=name.split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase();
 b.logo=on?{file:'logo.png',initials,alt:`${name} logo`}:null;
 audit(on?'Uploaded a company logo':'Removed the company logo',{area:'Branding',changes:[{field:'Logo',from:on?'None':'logo.png',to:on?'logo.png':'None'}]});return '';
}
function saveAccent(hex){
 const g=settingsGuard();if(g)return g;hex=String(hex||'').trim();if(hex&&!hex.startsWith('#'))hex='#'+hex;
 const b=brandSettings();
 if(!hex){if(!b.accent)return '';const was=b.accent;b.accent='';audit('Removed the accent colour',{area:'Branding',changes:[{field:'Accent colour',from:was,to:'Truthboard green'}]});return '';}
 const err=accentError(hex);if(err)return err;hex=hex.toUpperCase();if(hex===b.accent)return '';
 const was=b.accent||'Truthboard green';b.accent=hex;audit('Changed the accent colour',{area:'Branding',changes:[{field:'Accent colour',from:was,to:hex}]});return '';
}
const contrastLine=hex=>{if(!HEX.test(hex))return '';const c=contrastWithWhite(hex),ok=c>=BRAND_MIN_CONTRAST;return `${badge(`${c.toFixed(2)}:1 with white text`,ok?'ok':'warn',ok?'check':'info')}`;};
function brandPreview(){
 return `<div class="tb-pv"><div class="tb-pv-col"><h3 class="sec">Invite page</h3><div class="tb-pv-invite"${brandAttr('invite')}>${brandLogo('invite')}<p class="eyebrow">INVITATION FROM ${esc((S.company.name||'Your company').toUpperCase())}</p><p class="tb-pv-title">Show the work behind your application</p><span class="btn primary">Show my work</span></div></div><div class="tb-pv-col"><h3 class="sec">Email</h3><div class="set-pv">${previewHtml('invite')}</div></div></div><p class="fine">Only the invite page and emails use your brand. Evidence, review and candidate pages stay the same for every candidate.</p>`;
}
function brandingTab(){
 const b=brandSettings(),accent=b.accent||'#0F3B31';
 const logo=`<div class="sheet"><div class="row between"><div><h2>Logo</h2><p class="fine">PNG or SVG, at least 128 pixels square.</p></div>${b.logo?btn('Remove','brand-logo',{id:'off',class:'secondary small'}):btn('Upload logo','brand-logo',{id:'on',class:'secondary',icon:'plus'})}</div>${b.logo?`<div class="tb-logo-row">${logoMark(b.logo)}<span>${esc(b.logo.file)} · simulated, nothing was uploaded</span></div>`:''}</div>`;
 const colour=`<form id="set-brand-form" class="sheet"><h2>Accent colour</h2><p class="fine">Used for buttons and headings on your invite page and emails.</p><div class="row tb-accent"><label class="field"><span class="sr">Pick a colour</span><input type="color" id="brand-swatch" value="${esc(accent)}" aria-label="Pick a colour"></label><label class="field"><span>Hex</span><input class="input" id="brand-hex" name="accent" maxlength="7" value="${esc(b.accent)}" placeholder="#0F3B31"></label><span id="brand-contrast">${contrastLine(b.accent)}</span></div><small class="field-help">White text on it needs ${BRAND_MIN_CONTRAST}:1 contrast or more. Leave blank for Truthboard green.</small><div id="set-brand-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Save colour</button></div></form>`;
 return `${logo}${colour}<div class="sheet"><h2>Preview</h2>${brandPreview()}</div>`;
}
TB.actions['brand-logo']=(b,id)=>{const err=setLogo(id==='on');render();toast(err||(id==='on'?'Logo added. Simulated: nothing was uploaded.':'Logo removed.'));};
TB.forms['set-brand-form']=(f,fd)=>{const err=saveAccent(fd.get('accent'));if(err){const el=$('#set-brand-error');if(el)el.textContent=err;return;}render();toast('Accent colour saved.');};
// Live contrast check while picking. Saving runs the same check.
document.addEventListener?.('input',e=>{
 const t=e.target;if(t?.id!=='brand-swatch'&&t?.id!=='brand-hex')return;
 const hex=t.id==='brand-swatch'?t.value.toUpperCase():t.value.trim();
 if(t.id==='brand-swatch'){const h=$('#brand-hex');if(h)h.value=hex;}else if(HEX.test(hex)){const s=$('#brand-swatch');if(s)s.value=hex;}
 const c=$('#brand-contrast');if(c)c.innerHTML=contrastLine(hex.startsWith('#')?hex:'#'+hex);
});

/* ---------- company settings tabs ---------- */
if(typeof RSET_TABS!=='undefined'){
 const at=RSET_TABS.findIndex(t=>t[0]==='templates')+1;
 if(!RSET_TABS.some(t=>t[0]==='email'))RSET_TABS.splice(at,0,['email','Email'],['branding','Branding']);
}
TB.rsetTabs.email=emailTab;TB.rsetTabs.branding=brandingTab;
if(typeof AUDIT_AREAS!=='undefined')for(const a of ['Email','Branding'])if(!AUDIT_AREAS.includes(a))AUDIT_AREAS.push(a);
