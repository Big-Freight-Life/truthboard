// Accounts, security and data requests (gap analysis Must: employer user account, company data export, data-request
// tracker; Should: admin security policy, self-serve company closure). Product design, not legal advice.
// Simulation rule: real sign-in (Clerk) stays dormant until launch. No link, code, passkey, Google account or session
// here is real; nothing is sent, and everything lives in this browser's demo state.
//  1. Your account (avatar menu, Admin, Recruiter and Hiring manager): name, work email, sign-in methods, passkeys,
//     two-step verification, sessions, notification preferences, and a personal security log.
//  2. Settings → Security (Admin only): the company security policy and who doesn't meet it yet. Audited.
//  3. Data requests: a public form (#/privacy/request) with a simulated email check, and an operator queue (TB.opPages)
//     with a 45-day due date, one extension, status steps and an assignee, each step in the operator audit log.
//  4. Settings → Data (Admin only): a simulated company export that never includes an unrevealed candidate's identity,
//     then self-serve company closure with a typed confirmation and a grace period. Audited.
globalThis.TB??={modals:{},actions:{},forms:{}};
TB.pubRoutes??={};TB.opPages??={};TB.rolePages??={};TB.rsetTabs??={};
const AC_DAY=864e5;
const acIso=(days,from=Date.now())=>new Date(from+days*AC_DAY).toISOString();
const acDate=iso=>new Date(iso).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
const acNorm=s=>String(s??'').trim().toLowerCase().replace(/\s+/g,' ');
const AC_EMAIL=/^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/* ---------- 1. your account ---------- */
const AC_NOTIF=[
 ['requests','Job requests','A role is requested, or a request you’re part of changes.'],
 ['shares','Shares','A teammate shares a candidate with you.'],
 ['comments','Comments','A teammate comments on evidence you can see.'],
 ['feedback','Feedback due','Interview feedback you owe is due.'],
 ['datarequests','Data requests','Someone asks about information your company holds.'],
 ['reminders','Reminders','Follow-ups and reminders you set.']];
const AC_TRANSACTIONAL=['Sign-in links and codes','Security alerts: a new sign-in, passkey or two-step change','Invitations to join a team'];
// Demo teammates start with some security already set up, so the policy has someone to flag.
const AC_SEED={t1:{twoStep:true,passkeys:[['MacBook Pro (Touch ID)',40]],sessions:[['Safari on iPhone','Austin, TX',2],['Edge on Windows','Dallas, TX',5]]},t2:{google:true,sessions:[['Chrome on Windows','Austin, TX',1]]}};
function acctOf(m){
 if(!m)return null;S.acct??={};
 const seed=AC_SEED[m.id]||{};
 return S.acct[m.id]??={twoStep:!!seed.twoStep,google:!!seed.google,
  passkeys:(seed.passkeys||[]).map(([name,d],i)=>({id:'pk'+i,name,addedAt:acIso(-d)})),
  sessions:[{id:'s0',device:'This browser',where:'Austin, TX',at:acIso(0),current:true},...(seed.sessions||[]).map(([device,where,d],i)=>({id:'s'+(i+1),device,where,at:acIso(-d)}))],
  notif:Object.fromEntries(AC_NOTIF.map(([k])=>[k,{app:true,email:k!=='comments'}])),log:[]};
}
const acctMe=()=>viewerMember();
const mayReveal=m=>!!m&&REVEAL_ROLES.includes(m.role);
// Every simulated security change goes to the person's own log and to the company audit log.
function acctLog(m,text){acctOf(m).log.unshift({at:new Date().toISOString(),text});activity('settings',`${m.name} ${text}`,{by:m.name});}
function saveAcctName(name){
 const m=acctMe();if(!m)return 'No account to change.';name=String(name||'').trim();
 if(!name)return 'Enter your name.';if(name.length>80)return 'Keep your name to 80 characters.';
 if(name===m.name)return '';const was=m.name;m.name=name;acctLog(m,`changed their name from ${was}`);return '';
}
function setGoogle(on){
 const m=acctMe(),a=acctOf(m);if(!a)return 'No account to change.';on=!!on;if(a.google===on)return '';
 a.google=on;acctLog(m,on?'connected Google sign-in':'disconnected Google sign-in');return '';
}
function addPasskey(name){
 const m=acctMe(),a=acctOf(m);if(!a)return 'No account to change.';name=String(name||'').trim()||'This device';
 if(name.length>60)return 'Keep the name to 60 characters.';if(a.passkeys.length>=10)return 'You can keep up to 10 passkeys.';
 a.passkeys.push({id:'pk'+Date.now().toString(36)+a.passkeys.length,name,addedAt:new Date().toISOString()});acctLog(m,`added a passkey: ${name}`);return '';
}
function removePasskey(id){
 const m=acctMe(),a=acctOf(m),p=a?.passkeys.find(x=>x.id===id);if(!p)return 'That passkey is already gone.';
 a.passkeys=a.passkeys.filter(x=>x.id!==id);acctLog(m,`removed a passkey: ${p.name}`);return '';
}
const twoStepRequired=m=>secPolicy().require2fa&&mayReveal(m);
function setTwoStep(on){
 const m=acctMe(),a=acctOf(m);if(!a)return 'No account to change.';on=!!on;if(a.twoStep===on)return '';
 if(!on&&twoStepRequired(m))return 'Your company requires two-step verification for everyone who can reveal.';
 a.twoStep=on;acctLog(m,on?'turned on two-step verification':'turned off two-step verification');return '';
}
// A session older than the company's session length has ended. The current one is this browser.
const liveSessions=m=>{const hrs=secPolicy().sessionHours,a=acctOf(m);return a.sessions.filter(s=>s.current||Date.now()-new Date(s.at)<=hrs*36e5);};
function signOutSession(id){
 const m=acctMe(),a=acctOf(m),s=a?.sessions.find(x=>x.id===id);if(!s)return 'That session has already ended.';
 if(s.current)return 'Use Sign out in the menu to end this session.';
 a.sessions=a.sessions.filter(x=>x.id!==id);acctLog(m,`signed out ${s.device} in ${s.where}`);return '';
}
function signOutOthers(){
 const m=acctMe(),a=acctOf(m);if(!a)return 0;const n=a.sessions.filter(s=>!s.current).length;if(!n)return 0;
 a.sessions=a.sessions.filter(s=>s.current);acctLog(m,`signed out ${plural(n,'other session')}`);return n;
}
function saveNotif(prefs){
 const m=acctMe(),a=acctOf(m);if(!a)return 'No account to change.';
 a.notif=Object.fromEntries(AC_NOTIF.map(([k])=>[k,{app:!!prefs?.[k]?.app,email:!!prefs?.[k]?.email}]));return '';
}
const acRow=(title,sub,right)=>`<div class="co-row"><div><strong>${title}</strong>${sub?`<span>${sub}</span>`:''}</div>${right}</div>`;
function accountPage(){
 const m=acctMe();
 if(!m)return `${head('Your account','Your sign-in, security and notifications.')}${empty('No account here yet.','Invite a teammate with this role from Admin.')}`;
 const a=acctOf(m),p=secPolicy(),dom=S.company.domain,managed=S.company.verified&&String(m.email||'').toLowerCase().endsWith('@'+dom);
 const need2=twoStepRequired(m)&&!a.twoStep;
 const profile=`<form id="acct-profile-form" class="sheet"><h2>Profile</h2><p class="fine">${esc(m.role)} · ${esc(S.company.name||'No company yet')}</p><label class="field"><span>Name</span><input class="input" name="name" required maxlength="80" value="${esc(m.name)}" autocomplete="name"></label><label class="field"><span>Work email</span><input class="input" value="${esc(m.email||'Not set')}" readonly><small>${managed?`Managed by your company’s verified domain, ${esc(dom)}. An Admin can change it.`:'Set when you were invited.'}</small></label><div id="acct-profile-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Save</button></div></form>`;
 const methods=`<div class="sheet"><h2>Sign-in methods</h2><p class="fine">Prototype only: sign-in is simulated and nothing is sent.</p><div class="co-list">${acRow('Work email link',`A one-time link sent to ${esc(m.email||'your work email')}`,badge('On','ok'))}${acRow('Google',a.google?`Your Google account at ${esc(dom||'your work domain')}`:'Sign in with your company’s Google account',`${a.google?badge('Connected','ok'):''}${btn(a.google?'Disconnect':'Connect','acct-google',{id:a.google?'off':'on',class:'small'})}`)}</div>${p.domainOnly?`<p class="fine">Your company allows sign-in only with an email at ${esc(dom)}.</p>`:''}</div>`;
 const passkeys=`<div class="sheet"><h2>Passkeys</h2><p class="fine">Sign in with your device’s fingerprint, face or screen lock.</p><div class="co-list">${a.passkeys.map(k=>acRow(esc(k.name),`Added ${acDate(k.addedAt)}`,btn('Remove','acct-passkey-remove',{id:k.id,class:'ghost small'}))).join('')||'<p class="fine">No passkeys yet.</p>'}</div><form id="acct-passkey-form" class="row ac-inline"><label class="field"><span class="sr">Passkey name</span><input class="input" name="name" maxlength="60" placeholder="Name it, for example Work laptop"></label><button class="btn secondary" type="submit">${icon('plus')}Add a passkey</button></form><div id="acct-passkey-error" class="error" role="alert"></div></div>`;
 const twoStep=`<div class="sheet"><div class="row between"><div><h2>Two-step verification</h2><p class="fine">Ask for a code from an authenticator app after your sign-in link.</p></div>${badge(a.twoStep?'On':'Off',a.twoStep?'ok':'warn')}</div>${need2?`<p class="callout warn">${icon('info')}<span>Your company requires it for everyone who can reveal.</span></p>`:''}<div class="row end">${a.twoStep?btn('Turn off','acct-2fa',{id:'off',class:'secondary',disabled:twoStepRequired(m)}):btn('Turn on','acct-2fa',{id:'on',class:'primary'})}</div>${a.twoStep&&twoStepRequired(m)?'<p class="fine">Required by your company’s security policy.</p>':''}</div>`;
 const live=liveSessions(m),others=live.filter(s=>!s.current).length;
 const sessions=`<div class="sheet"><div class="row between"><div><h2>Sessions and devices</h2><p class="fine">Where you’re signed in. Sessions last ${esc(sessionLabel(p.sessionHours))}.</p></div>${btn('Sign out other sessions','acct-signout-others',{class:'secondary small',disabled:!others})}</div><div class="co-list">${live.map(s=>acRow(esc(s.device),`${esc(s.where)} · ${s.current?'Active now':`Last active ${acDate(s.at)}`}`,s.current?badge('This session','ok'):btn('Sign out','acct-signout',{id:s.id,class:'ghost small'}))).join('')}</div></div>`;
 const notif=`<form id="acct-notif-form" class="sheet"><h2>Notifications</h2><p class="fine">Choose where each kind of update reaches you.</p><div class="set-matrix-wrap"><table class="set-matrix ac-notif"><caption class="sr">Notification preferences</caption><thead><tr><th scope="col">Update</th><th scope="col">In-app</th><th scope="col">Email</th></tr></thead><tbody>${AC_NOTIF.filter(([k])=>!(k==='datarequests'&&m.role!=='Admin')).map(([k,t,d])=>`<tr><th scope="row">${esc(t)}<small>${esc(d)}</small></th><td><label class="check-option"><input type="checkbox" name="${k}.app" ${a.notif[k]?.app?'checked':''}><span class="sr">${esc(t)} in-app</span></label></td><td><label class="check-option"><input type="checkbox" name="${k}.email" ${a.notif[k]?.email?'checked':''}><span class="sr">${esc(t)} by email</span></label></td></tr>`).join('')}</tbody></table></div><p class="fine">Always sent by email, whatever you choose: ${AC_TRANSACTIONAL.map(esc).join('; ')}.</p><div class="row end"><button class="btn primary" type="submit">Save preferences</button></div></form>`;
 const log=`<div class="sheet"><h2>Recent security activity</h2>${a.log.length?`<div class="co-list">${a.log.slice(0,8).map(x=>acRow(esc(x.text[0].toUpperCase()+x.text.slice(1)),prettyTime(x.at),'')).join('')}</div>`:'<p class="fine">No changes yet.</p>'}</div>`;
 const agents=S.role==='recruiter'?`<div class="sheet"><div class="row between"><div><h2>Agent access</h2><p class="fine">Let an AI agent act for you, within your permissions.</p></div><a class="btn secondary" href="#/recruiter/agents">Manage agents</a></div></div>`:'';
 return `${head('Your account','Your sign-in, security and notifications.')}<div class="stack ac-page">${profile}${methods}${passkeys}${twoStep}${sessions}${notif}${agents}${log}</div>`;
}
TB.rolePages.recruiter={account:{id:'racct',title:'Your account',page:accountPage}};
TB.rolePages.manager={account:{id:'macct',title:'Your account',page:accountPage}};
TB.accountMenu=role=>role==='recruiter'||role==='manager'?`<a role="menuitem" href="#/${role}/account">Your account</a>`:'';
const acDone=(err,ok)=>{render();toast(err||ok);};
TB.forms['acct-profile-form']=(f,fd)=>{const err=saveAcctName(fd.get('name'));if(err){const e=$('#acct-profile-error');if(e)e.textContent=err;return;}acDone('','Saved.');};
TB.forms['acct-passkey-form']=(f,fd)=>{const err=addPasskey(fd.get('name'));if(err){const e=$('#acct-passkey-error');if(e)e.textContent=err;return;}acDone('','Passkey added. Simulated: no device was asked.');};
TB.forms['acct-notif-form']=(f,fd)=>{saveNotif(Object.fromEntries(AC_NOTIF.map(([k])=>[k,{app:fd.has(k+'.app'),email:fd.has(k+'.email')}])));acDone('','Preferences saved.');};
TB.actions['acct-google']=(b,id)=>acDone(setGoogle(id==='on'),id==='on'?'Google connected. Simulated.':'Google disconnected.');
TB.actions['acct-passkey-remove']=(b,id)=>acDone(removePasskey(id),'Passkey removed.');
TB.actions['acct-2fa']=(b,id)=>acDone(setTwoStep(id==='on'),id==='on'?'Two-step verification is on. Simulated.':'Two-step verification is off.');
TB.actions['acct-signout']=(b,id)=>acDone(signOutSession(id),'Signed out of that session.');
TB.actions['acct-signout-others']=()=>{const n=signOutOthers();acDone('',n?`Signed out ${plural(n,'other session')}.`:'No other sessions.');};

/* ---------- 2. security policy (Settings → Security, Admin only) ---------- */
const SESSION_HOURS=[[8,'8 hours'],[24,'1 day'],[168,'7 days'],[720,'30 days']];
const sessionLabel=h=>SESSION_HOURS.find(x=>x[0]===h)?.[1]||`${h} hours`;
const secPolicy=()=>S.secPolicy??={require2fa:false,sessionHours:168,domainOnly:false};
function saveSecPolicy({require2fa,sessionHours,domainOnly}={}){
 const g=settingsGuard();if(g)return g;
 const p=secPolicy(),h=Number(sessionHours??p.sessionHours),dom=S.company.domain;require2fa=!!require2fa;domainOnly=!!domainOnly;
 if(!SESSION_HOURS.some(([v])=>v===h))return 'Choose a session length.';
 if(domainOnly&&!S.company.verified)return 'Verify your domain before limiting sign-in to it.';
 const notes=[];
 if(require2fa!==p.require2fa)notes.push(require2fa?'two-step verification required for everyone who can reveal':'two-step verification no longer required');
 if(h!==p.sessionHours)notes.push(`session length from ${sessionLabel(p.sessionHours)} to ${sessionLabel(h)}`);
 if(domainOnly!==p.domainOnly)notes.push(domainOnly?`sign-in only from ${dom}`:'sign-in no longer limited to the verified domain');
 if(!notes.length)return '';
 Object.assign(p,{require2fa,sessionHours:h,domainOnly});audit(`Changed the security policy: ${notes.join('; ')}`);return '';
}
// Active teammates who don't meet the policy yet, and why. Invitations are checked when they're accepted.
function policyGaps(){
 const p=secPolicy(),dom=String(S.company.domain||'').toLowerCase();
 return (S.team||[]).filter(m=>m.status==='active'&&!m.pending).map(m=>{
  const why=[];
  if(p.require2fa&&mayReveal(m)&&!acctOf(m).twoStep)why.push('Two-step verification is off');
  if(p.domainOnly&&!String(m.email||'').toLowerCase().endsWith('@'+dom))why.push(`Email isn’t at ${dom}`);
  return {id:m.id,name:m.name,role:m.role,why};
 }).filter(x=>x.why.length);
}
function securityTab(){
 const p=secPolicy(),gaps=policyGaps(),c=S.company;
 return `<form id="set-security-form" class="sheet"><h2>Security policy</h2><p class="fine">Applies to everyone on your team at their next sign-in.</p><label class="check-option"><input type="checkbox" name="require2fa" value="on" ${p.require2fa?'checked':''}> Require two-step verification for everyone who can reveal</label><small class="field-help set-help">Admins and Recruiters. Hiring managers can’t reveal.</small><label class="field"><span>Session length</span><select name="sessionHours">${SESSION_HOURS.map(([v,l])=>`<option value="${v}" ${v===p.sessionHours?'selected':''}>${l}</option>`).join('')}</select><small>After this, people sign in again.</small></label><label class="check-option"><input type="checkbox" name="domainOnly" value="on" ${p.domainOnly?'checked':''} ${c.verified?'':'disabled'}> Allow sign-in only with an email at ${esc(c.domain||'your verified domain')}</label>${c.verified?'':'<small class="field-help set-help">Verify your domain first.</small>'}<div id="set-security-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Save policy</button></div></form>
 <div class="sheet"><h2>Who doesn’t meet it yet</h2>${gaps.length?`<div class="co-list">${gaps.map(x=>acRow(esc(x.name),`${esc(x.role)} · ${esc(x.why.join('; '))}`,badge('Not yet','warn'))).join('')}</div><p class="fine">They’re asked to fix this at their next sign-in.</p>`:'<p class="fine">Everyone meets the policy.</p>'}</div>`;
}
TB.forms['set-security-form']=(f,fd)=>{const err=saveSecPolicy({require2fa:fd.get('require2fa')==='on',sessionHours:fd.get('sessionHours'),domainOnly:fd.get('domainOnly')==='on'});if(err){const e=$('#set-security-error');if(e)e.textContent=err;return;}acDone('','Security policy saved.');};

/* ---------- 3. data requests ---------- */
const DR_TYPES={access:['Access','See what’s held about you, and get a copy.'],delete:['Delete','Delete your information, except records the law requires us to keep.'],correct:['Correct','Fix information that’s wrong.']};
const DR_KINDS={candidate:['Candidate with an account','I use Truthboard to share my work.'],nonuser:['Person without an account','For example, I’m named in someone’s work sample.'],employer:['Employer user','I use Truthboard at a company.'],agent:['Authorized agent','I’m acting for someone else, with their signed permission.']};
const DR_STATUS={received:['Received','live'],verifying:['Verifying','live'],progress:['In progress','live'],done:['Done','ok'],refused:['Refused','warn']};
const DR_NEXT={received:['verifying','Start verifying'],verifying:['progress','Identity confirmed'],progress:['done','Mark done']};
const DR_DUE_DAYS=45,DR_EXTEND_DAYS=45,DR_SOON_DAYS=7;
const DR_TEAM=['Taylor Brooks','Jamie Ortiz','Robin Park'];
const DR_OPERATOR='Taylor Brooks';
const drOpen=r=>!['done','refused'].includes(r.status);
const drRef=seed=>'DR-'+String(10000+hash32(String(seed))%89999);
// Two demo requests so the queue isn't empty: one nearly due, one just in.
function drSeed(){
 const a=acIso(-40),b=acIso(-6);
 return [
  {ref:'DR-20431',type:'access',kind:'nonuser',name:'Casey Nguyen',email:'casey@example.com',detail:'My name appears in a write-up a candidate shared. I’d like to know what you hold about me.',at:a,status:'verifying',assignee:'Taylor Brooks',extended:false,emailVerified:true,history:[{at:acIso(-39),text:'Moved to Verifying',by:'Taylor Brooks'},{at:a,text:'Received from the request form. Email confirmed.',by:'Requester'}]},
  {ref:'DR-20587',type:'delete',kind:'agent',name:'Morgan Ellis',email:'requests@privacyhelp.example',forName:'Riley Grant',permission:true,detail:'Acting for Riley Grant. Please delete her information.',at:b,status:'received',assignee:'',extended:false,emailVerified:true,history:[{at:b,text:'Received from the request form. Email confirmed.',by:'Requester'}]}];
}
const dataRequests=()=>S.dataRequests??=drSeed();
const drDueAt=r=>new Date(new Date(r.at).getTime()+(DR_DUE_DAYS+(r.extended?DR_EXTEND_DAYS:0))*AC_DAY).toISOString();
const drDaysLeft=(r,now=Date.now())=>Math.ceil((new Date(drDueAt(r))-now)/AC_DAY);
// 'overdue', 'soon' (within 7 days) or null. Closed requests are never due.
function drDue(r,now=Date.now()){if(!drOpen(r))return null;const d=drDaysLeft(r,now);return d<0?'overdue':d<=DR_SOON_DAYS?'soon':null;}
function drLog(r,text,by=DR_OPERATOR){const at=new Date().toISOString();r.history.unshift({at,text,by});S.opLog.unshift({at,action:`Data request ${r.ref}`,company:text,note:`${DR_TYPES[r.type][0]} · ${DR_KINDS[r.kind][0]}${by?` · ${by}`:''}`});}
function drValidate(x){
 if(!DR_TYPES[x.type])return 'Choose what you’re asking for.';
 if(!DR_KINDS[x.kind])return 'Say who’s asking.';
 if(!String(x.name||'').trim())return 'Enter your name.';
 if(!AC_EMAIL.test(String(x.email||'').trim()))return 'Enter an email address we can reach you at.';
 if(x.kind==='agent'&&!String(x.forName||'').trim())return 'Enter the name of the person you’re acting for.';
 if(x.kind==='agent'&&!x.permission)return 'Confirm you have their signed permission.';
 if(String(x.detail||'').trim().length<10)return 'Add a little more detail so we can find the information.';
 return '';
}
const drCode=email=>String(100000+hash32('dr|'+acNorm(email))%900000);
// Called once the requester has confirmed their email (simulated). Creates the operator item.
function createDataRequest(x){
 const err=drValidate(x);if(err)return {error:err};
 const at=new Date().toISOString(),list=dataRequests();let ref=drRef(x.email+at+list.length);while(list.some(r=>r.ref===ref))ref=drRef(ref+'x');
 const r={ref,type:x.type,kind:x.kind,name:String(x.name).trim(),email:String(x.email).trim(),forName:x.kind==='agent'?String(x.forName).trim():'',permission:x.kind==='agent'&&!!x.permission,detail:String(x.detail).trim(),at,status:'received',assignee:'',extended:false,emailVerified:true,history:[]};
 list.unshift(r);drLog(r,'Received from the request form. Email confirmed.','Requester');return {ref,due:drDueAt(r)};
}
function drFind(ref){return dataRequests().find(r=>r.ref===ref)||null;}
function drStep(ref,to,note=''){
 const r=drFind(ref);if(!r)return 'That request isn’t in the queue.';if(!drOpen(r))return 'This request is closed.';
 note=String(note||'').trim();
 if(to==='refused'){if(!note)return 'Give the reason for refusing. The requester is told it.';r.status='refused';r.reason=note;r.closedAt=new Date().toISOString();drLog(r,`Refused: ${note}`);return '';}
 if(DR_NEXT[r.status]?.[0]!==to)return 'Take the steps in order.';
 r.status=to;if(to==='done')r.closedAt=new Date().toISOString();drLog(r,`Moved to ${DR_STATUS[to][0]}${note?`: ${note}`:''}`);return '';
}
function drAssign(ref,name){
 const r=drFind(ref);if(!r)return 'That request isn’t in the queue.';name=String(name||'');
 if(name&&!DR_TEAM.includes(name))return 'Choose someone on the privacy team.';if(r.assignee===name)return '';
 r.assignee=name;drLog(r,name?`Assigned to ${name}`:'Unassigned');return '';
}
function drExtend(ref,reason){
 const r=drFind(ref);if(!r)return 'That request isn’t in the queue.';if(!drOpen(r))return 'This request is closed.';
 if(r.extended)return 'A request can be extended once.';reason=String(reason||'').trim();if(!reason)return 'Give the reason for the extension. The requester is told it.';
 r.extended=true;r.extendReason=reason;drLog(r,`Extended by ${DR_EXTEND_DAYS} days: ${reason}`);return '';
}
// A candidate's own self-serve requests: corrections sent from Settings → Your data (handled under Requests) and
// exports they downloaded (done at once). Shown in the queue, linked, never duplicated.
function noteSelfServe(type,text){const at=new Date().toISOString(),r={ref:drRef('self'+at+dataRequests().length),type,kind:'candidate',name:'Candidate #4821',email:'',detail:text,at,status:'done',assignee:'',extended:false,emailVerified:true,selfServe:true,closedAt:at,history:[]};dataRequests().unshift(r);drLog(r,'Done by the candidate in Settings → Your data','Candidate');return r.ref;}
const drLinked=()=>(S.requests||[]).filter(q=>q.type==='correct').map(q=>({ref:'SELF-'+q.id,type:'correct',kind:'candidate',name:'Candidate #4821',email:'',detail:q.detail,at:new Date(q.at).toISOString(),status:q.status==='Resolved'?'done':'progress',assignee:'',extended:false,emailVerified:true,selfServe:true,linked:'orequests',history:[]}));
const drAll=()=>[...dataRequests(),...drLinked()];
const drSorted=list=>[...list.filter(drOpen).sort((a,b)=>new Date(drDueAt(a))-new Date(drDueAt(b))),...list.filter(r=>!drOpen(r)).sort((a,b)=>new Date(b.at)-new Date(a.at))];
const drDueBadge=r=>{const d=drDue(r),n=drDaysLeft(r);return d==='overdue'?badge(`Overdue by ${plural(-n,'day')}`,'warn','clock'):d==='soon'?badge(`Due in ${plural(n,'day')}`,'warn','clock'):'';};
const drRow=(r,sel)=>`<li><button class="cand ${r.ref===sel?'active':''} ${drDue(r)?'dr-due':''}" data-act="dr-open" data-id="${esc(r.ref)}" aria-pressed="${r.ref===sel}"><span class="row between"><strong>${esc(DR_TYPES[r.type][0])} · ${esc(r.ref)}</strong>${badge(...DR_STATUS[r.status])}</span><span>${esc(DR_KINDS[r.kind][0])}${r.selfServe?' · self-serve':''}</span><span class="cand-foot"><span>Received ${acDate(r.at)}${drOpen(r)?` · due ${acDate(drDueAt(r))}`:''}</span>${drDueBadge(r)}</span></button></li>`;
function drDetail(r){
 const kv=[['Reference',esc(r.ref)],['Request',esc(DR_TYPES[r.type][0])],['From',`${esc(DR_KINDS[r.kind][0])}${r.forName?`, for ${esc(r.forName)}`:''}`],['Requester',esc([r.name,r.email].filter(Boolean).join(' · '))],['Received',acDate(r.at)],['Due',drOpen(r)?`${acDate(drDueAt(r))} (${drDaysLeft(r)<0?`${plural(-drDaysLeft(r),'day')} late`:`${plural(drDaysLeft(r),'day')} left`})`:'Closed'],['Extension',r.extended?`Extended 45 days: ${esc(r.extendReason)}`:'None'],['Assignee',esc(r.assignee||'Unassigned')],['Identity check',r.kind==='agent'?`Email confirmed · signed permission ${r.permission?'given':'missing'}; confirm with the person directly`:'Email confirmed']];
 const head_=`<header class="profile-head"><div><h2>${esc(DR_TYPES[r.type][0])} request</h2><p class="fine">${esc(r.ref)} · ${esc(DR_KINDS[r.kind][0])}</p></div><div class="row">${drDueBadge(r)}${badge(...DR_STATUS[r.status])}</div></header>`;
 if(r.linked)return `<article class="profile">${head_}<p class="callout">${icon('link')}<span>Sent by the candidate from Settings → Your data. Handled under Requests.</span></p><p>${esc(r.detail)}</p><div class="row">${btn('Open in Requests','nav',{id:r.linked,class:'secondary'})}</div></article>`;
 const next=DR_NEXT[r.status];
 const actions=drOpen(r)&&!r.selfServe?`<section class="rq-sec"><h3>Next step</h3><div class="row ac-inline"><label class="field"><span>Assignee</span><select id="dr-assignee"><option value="">Unassigned</option>${DR_TEAM.map(n=>`<option ${n===r.assignee?'selected':''}>${esc(n)}</option>`).join('')}</select></label>${btn('Assign','dr-assign',{id:r.ref,class:'secondary'})}</div><label class="field"><span>Note</span><textarea class="input" id="dr-note" rows="2" maxlength="600" placeholder="Required to refuse or extend. The requester is told the reason."></textarea></label><div id="dr-error" class="error" role="alert"></div><div class="actionbar">${next?btn(next[1],'dr-step',{id:`${r.ref}|${next[0]}`,class:'primary'}):''}${r.extended?'':btn('Extend 45 days','dr-extend',{id:r.ref})}${btn('Refuse','dr-step',{id:`${r.ref}|refused`,class:'ghost'})}</div></section>`:'';
 return `<article class="profile">${head_}${r.status==='refused'?`<p class="callout warn">${icon('info')}<span>Refused: ${esc(r.reason)}</span></p>`:''}<dl class="report-kv">${kv.map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl><p>${esc(r.detail)}</p>${actions}<section class="rq-sec"><h3>History</h3>${r.history.length?`<div class="timeline">${r.history.map(h=>`<article class="tl"><div><h3>${esc(h.text)}</h3><p>${esc(h.by||'')}</p></div><time datetime="${h.at}">${prettyTime(h.at)}</time></article>`).join('')}</div>`:'<p class="fine">No steps yet.</p>'}</section></article>`;
}
function dataRequestsPage(){
 const all=drSorted(drAll()),open=all.filter(drOpen),soon=open.filter(r=>drDue(r)).length,f=S.drFilter==='all'?'all':'open',items=f==='all'?all:open;
 if(!items.some(r=>r.ref===S.drSel))S.drSel=innerWidth>720?items[0]?.ref||null:null;
 const r=items.find(x=>x.ref===S.drSel);
 const tabs=`<div class="tabs rq-tabs" role="group" aria-label="Request status">${[['open','Open',open.length],['all','All',all.length]].map(([id,l,n])=>`<button class="${f===id?'active':''}" data-act="dr-filter" data-id="${id}" aria-pressed="${f===id}">${l}<i>${n}</i></button>`).join('')}</div>`;
 const list=items.length?`<ul class="cand-list">${items.map(x=>drRow(x,S.drSel)).join('')}</ul>`:empty(f==='open'?'Nothing open.':'No requests yet.','Requests from the privacy request form appear here.');
 const detail=r?`<button class="link back" data-act="dr-back">${icon('back')}Data requests</button>${drDetail(r)}`:empty('Pick a request.','Open one to verify, assign and answer it.');
 return `${head('Data requests',`${open.length} open, ${soon} due within ${DR_SOON_DAYS} days. Answer within ${DR_DUE_DAYS} days.`)}<div class="review rq-split ${r?'has-sel':''}"><section class="cands" aria-label="Data requests">${tabs}${list}</section><section class="detail" id="review-detail" aria-label="Selected request">${detail}</section></div>`;
}
TB.opPages['data-requests']={id:'odata',label:'Data requests',title:'Operator · Data requests',page:dataRequestsPage,fixed:true};
TB.actions['dr-open']=(b,ref)=>{S.drSel=ref;render();showDetail();};
TB.actions['dr-back']=()=>{S.drSel=null;render();};
TB.actions['dr-filter']=(b,id)=>{S.drFilter=id;S.drSel=null;render();};
const drErr=err=>{const e=$('#dr-error');if(e)e.textContent=err;else toast(err);};
TB.actions['dr-step']=(b,id)=>{const [ref,to]=String(id).split('|'),err=drStep(ref,to,$('#dr-note')?.value);if(err)return drErr(err);acDone('',to==='refused'?'Refused. The reason is in the audit log.':`Moved to ${DR_STATUS[to][0]}. It’s in the audit log.`);};
TB.actions['dr-assign']=(b,ref)=>{const err=drAssign(ref,$('#dr-assignee')?.value);if(err)return drErr(err);acDone('','Assignee saved.');};
TB.actions['dr-extend']=(b,ref)=>{const err=drExtend(ref,$('#dr-note')?.value);if(err)return drErr(err);acDone('','Extended by 45 days. Tell the requester why.');};
// The candidate's own export counts as a completed access request.
const acExportRaw=TB.actions.export;
if(acExportRaw)TB.actions.export=(...args)=>{acExportRaw(...args);noteSelfServe('access','Downloaded their data export');persist();};

// Public request form: details, then a simulated email check, then a reference.
function privacyRequestPage(){
 const p=S.drPending,done=S.drDone;
 let body;
 if(done)body=`<div class="sheet legal-form"><p class="callout ok">${icon('check')}<span>Request received. Your reference is ${esc(done.ref)}.</span></p><p>We confirm within 10 business days and answer by ${acDate(done.due)}. If we need longer, we’ll tell you why before then.</p><div class="row">${btn('Make another request','drf-again',{class:'secondary'})}</div></div>`;
 else if(p)body=`<form id="drf-verify-form" class="sheet legal-form"><h2>Confirm your email</h2><p>We sent a 6-digit code to <strong>${esc(p.email)}</strong>. Enter it to confirm the request is yours.</p><label class="field"><span>Code</span><input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label><div id="drf-verify-error" class="error" role="alert"></div><div class="row end">${btn('Change details','drf-back',{class:'ghost'})}<button class="btn primary" type="submit">Confirm and send</button></div><p class="fine">Prototype only: no email is sent. Your demo code is ${drCode(p.email)}.</p></form>`;
 else body=`<form id="drf-form" class="sheet legal-form"><fieldset class="field"><legend>What are you asking for?</legend><div class="choices">${Object.entries(DR_TYPES).map(([v,[t,s]],i)=>`<label class="choice"><input type="radio" name="type" value="${v}" ${i===0?'checked':''}><span><strong>${t}</strong><small>${s}</small></span></label>`).join('')}</div></fieldset><fieldset class="field"><legend>Who’s asking?</legend><div class="choices">${Object.entries(DR_KINDS).map(([v,[t,s]],i)=>`<label class="choice"><input type="radio" name="kind" value="${v}" ${i===0?'checked':''}><span><strong>${t}</strong><small>${s}</small></span></label>`).join('')}</div></fieldset><label class="field"><span>Your name</span><input class="input" name="name" required maxlength="120" autocomplete="name"></label><label class="field"><span>Email</span><input class="input" name="email" type="email" required autocomplete="email"><small>We send a code here to confirm it’s you.</small></label><fieldset class="field"><legend>Authorized agents only</legend><label class="field"><span>Name of the person you’re acting for</span><input class="input" name="forName" maxlength="120"></label><label class="check-option"><input type="checkbox" name="permission"> I have their signed permission and can send it if asked.</label></fieldset><label class="field"><span>What’s it about?</span><textarea class="input" name="detail" rows="4" required maxlength="3000"></textarea><small>Say where your information appears, for example a candidate number. Don’t paste private information.</small></label><div id="drf-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Continue</button></div><p class="fine">Signed-in candidates can also use Settings → Your data.</p></form>`;
 return legalPage('privacy','Make a privacy request',`Ask to see, delete or correct what ${ph_('Operator name')} holds about you.`,body);
}
legalRoute('privacy/request','Privacy request',privacyRequestPage);
TB.forms['drf-form']=(f,fd)=>{const g=k=>String(fd.get(k)||'').trim(),x={type:g('type'),kind:g('kind'),name:g('name'),email:g('email'),forName:g('forName'),permission:fd.has('permission'),detail:g('detail')},err=drValidate(x);if(err){$('#drf-error').textContent=err;return;}S.drPending=x;S.drDone=null;render();};
TB.forms['drf-verify-form']=(f,fd)=>{const p=S.drPending;if(!p)return;if(String(fd.get('code')||'').trim()!==drCode(p.email)){$('#drf-verify-error').textContent='That code doesn’t match. Check the email we sent.';return;}const res=createDataRequest(p);if(res.error){$('#drf-verify-error').textContent=res.error;return;}S.drPending=null;S.drDone=res;render();toast(`Request received. Reference ${res.ref}.`);};
TB.actions['drf-back']=()=>{S.drPending=null;render();};
TB.actions['drf-again']=()=>{S.drDone=null;render();};

/* ---------- 4. company data export (Settings → Data, Admin only) ---------- */
const CX_AUDIT=['settings','reveal-ok','team','company','job','requisition'];
const CX_EXCLUDED=[
 ['Identity of candidates you haven’t revealed','Identity stays hidden until a reveal, and a reveal belongs to one job. A candidate revealed for one job stays masked for every other job.'],
 ['Candidates’ work samples and excerpts','They belong to the candidates, who shared them to be read in Truthboard for one job.'],
 ['AI ratings per candidate','They’re hiring records [Operator name] keeps for 4 years. Results are included as totals.'],
 ['Self-identification answers','They’re never shown to employers, only counted in audit totals.']];
// The revealed name, as the recruiter sees it on the profile after a reveal.
const cxRevealedName=cid=>{const c=candidateById(cid);if(!c)return null;return String(profileHeader(c,false)).match(/<strong>([^<]*)<\/strong>/)?.[1]||null;};
function companyExport(){
 const c=S.company,settings=ensureSettings();
 return {exportedAt:new Date().toISOString(),simulated:true,
  company:{name:c.name,domain:c.domain,website:c.website,industry:c.industry,size:c.size,city:c.city,state:c.state,status:c.status,verifiedAt:c.verifiedAt||null},
  jobs:allJobs().map(j=>({id:j.id,title:j.jobTitle,status:jobStatus(j),location:locationLabel(j.loc,j.city),employmentType:j.employmentType,workMode:j.workMode,pay:j.payMin&&j.payMax?`${j.payMin}–${j.payMax} per ${j.payPeriod}`:null,openings:j.openings,description:j.desc,updated:j.updated||null,closedAt:j.closedAt||null,
   requirements:reqsOf(j).map((r,i)=>({name:r.n,description:r.desc,core:isCore(r),emphasis:weightsOf(j)[i]??null})),
   revealedCandidates:Object.entries(j.revealed||{}).map(([cid,rv])=>({candidate:`#${cid}`,name:cxRevealedName(cid),linkedin:cid==='4821'&&S.li?S.li:null,revealedAt:rv.at||null,decision:j.decisions?.[cid]?.choice||null}))})),
  team:(S.team||[]).map(m=>({name:m.name,email:m.email,role:m.role,jobAccess:(m.jobIds||['all']).includes('all')?'All jobs':(m.jobIds||[]).map(id=>allJobs().find(j=>j.id===id)?.jobTitle||id),status:m.pending?'Invited':'Active'})),
  auditLog:S.activity.filter(a=>CX_AUDIT.includes(a.type)).map(a=>({at:a.at,type:a.type,text:a.text,by:a.by||null})),
  results:typeof companyResults==='function'?companyResults():null,
  settings:{approvals:{...settings.approvals},defaults:{...settings.defaults},templates:{...settings.templates},securityPolicy:{...secPolicy()}},
  excluded:CX_EXCLUDED.map(([what,why])=>({what,why}))};
}
function exportCompany(){const g=settingsGuard();if(g)return {error:g};const data=companyExport();S.coExport={at:data.exportedAt,by:acctMe()?.name||'Sam Rivera'};audit('Exported company data',{note:`${plural(data.jobs.length,'job')}, ${plural(data.team.length,'teammate')}, ${data.auditLog.length} audit ${data.auditLog.length===1?'entry':'entries'}`});return {data};}
TB.modals['cx-preview']=()=>{const data=companyExport(),json=JSON.stringify(data,null,2);return dialog('Company data export',`<p class="fine">Prototype only: a preview of the file. Nothing is downloaded.</p><ul class="ticks plain"><li>${plural(data.jobs.length,'job')} with requirements</li><li>${plural(data.team.length,'teammate')}</li><li>${data.auditLog.length} audit log ${data.auditLog.length===1?'entry':'entries'}</li><li>Results totals and settings</li><li>${plural(data.jobs.reduce((n,j)=>n+j.revealedCandidates.length,0),'revealed candidate')}, each only for the job they were revealed for</li></ul><pre class="cx-pre" tabindex="0">${esc(json)}</pre><div class="dialog-foot">${cancelBtn}</div>`);};
TB.actions['cx-export']=()=>{const res=exportCompany();if(res.error){toast(res.error);return;}render();openModal('cx-preview');};

/* ---------- 5. self-serve company closure ---------- */
const CLOSE_GRACE_DAYS=14;
const coClose=()=>S.coClose||{status:'open'};
function scheduleClosure(typed){
 const g=settingsGuard();if(g)return g;const st=coClose().status;
 if(st==='scheduled')return 'Closure is already scheduled.';if(st==='closed')return 'This company is already closed.';
 if(!S.coExport)return 'Export your company data first.';
 if(acNorm(typed)!==acNorm(S.company.name))return `Type ${S.company.name} to confirm.`;
 const at=new Date().toISOString();S.coClose={status:'scheduled',requestedAt:at,effectiveAt:acIso(CLOSE_GRACE_DAYS),by:acctMe()?.name||'Sam Rivera'};
 audit(`Scheduled the company closure for ${acDate(S.coClose.effectiveAt)}`,{note:`${CLOSE_GRACE_DAYS}-day grace period`});return '';
}
function cancelClosure(){const g=settingsGuard();if(g)return g;if(coClose().status!=='scheduled')return 'No closure is scheduled.';S.coClose.status='cancelled';S.coClose.cancelledAt=new Date().toISOString();audit('Cancelled the company closure');return '';}
// Runs when the grace period ends (or from the demo button). Uses the normal close-job path, so every candidate
// listed for a published job gets the existing "This role was closed" notice and every reveal ends.
function finishClosure(now=Date.now()){
 const c=coClose();if(c.status!=='scheduled')return 'No closure is scheduled.';
 if(now<new Date(c.effectiveAt).getTime())return `Closure takes effect on ${acDate(c.effectiveAt)}.`;
 const back=S.jobId,live=allJobs().filter(j=>j.pub&&!j.closed).map(j=>j.id);let ended=0;
 for(const id of live){if(id!==S.jobId)switchJob(id);ended+=closeCurrentJob('other');}
 if(S.jobId!==back&&S.jobs[back])switchJob(back);
 const at=new Date(now).toISOString(),kept=typeof RECORDS!=='undefined'?RECORDS.filter(r=>/4 years/.test(r[2])).map(r=>r[0]):[];
 S.coClose={...c,status:'closed',closedAt:at,jobsClosed:live.length,revealsEnded:ended,archive:{at,purgeAfter:'4 years from the later of creation or the hiring decision',records:kept,decisions:allJobs().reduce((n,j)=>n+Object.keys(j.decisions||{}).length,0),auditEntries:S.activity.filter(a=>CX_AUDIT.includes(a.type)).length}};
 audit(`Closed the company: ${plural(live.length,'job')} closed with the candidate notice, ${plural(ended,'reveal')} ended, records moved to the restricted archive`);
 return '';
}
function coDataTab(){
 const ex=S.coExport,c=coClose(),name=S.company.name||'your company';
 const exportSheet=`<div class="sheet"><div class="row between"><div><h2>Export company data</h2><p class="fine">Jobs, requirements, team, audit log, results totals and settings.</p></div>${btn('Prepare export','cx-export',{class:'secondary',icon:'file'})}</div>${ex?`<p class="fine">Last exported ${prettyTime(ex.at)} by ${esc(ex.by)}.</p>`:''}<h3 class="sec">Left out, and why</h3><ul class="ac-excl">${CX_EXCLUDED.map(([w,y])=>`<li><strong>${esc(w)}</strong><span>${esc(y)}</span></li>`).join('')}</ul></div>`;
 const what=`<ul class="ticks plain"><li>Every published job closes. Everyone listed for it gets the usual “This role was closed” notice.</li><li>Every reveal ends, and revealed candidates are told your access ended.</li><li>Hiring records move to the restricted archive and are kept 4 years, as the <a class="link" href="#/retention">retention policy</a> says. No one at your company can open them.</li>${typeof instSingle==='function'&&instSingle()?`<li>This Truthboard is run for ${esc(name)} only, so hiring on it stops until the team that runs it sets it up again.</li>`:''}</ul>`;
 let close;
 if(c.status==='closed')close=`<div class="sheet danger"><div class="row between"><h2>Company closed</h2>${badge('Closed')}</div><p class="fine">Closed ${prettyTime(c.closedAt)}. ${plural(c.jobsClosed,'job')} closed, ${plural(c.revealsEnded,'reveal')} ended. Records are in the restricted archive.</p></div>`;
 else if(c.status==='scheduled')close=`<div class="sheet danger"><div class="row between"><h2>Closing on ${acDate(c.effectiveAt)}</h2>${badge('Scheduled','warn','clock')}</div><p class="fine">Asked by ${esc(c.by)} ${prettyTime(c.requestedAt)}. Cancel any time before then.</p>${what}<div class="row end">${btn('Close now (demo)','co-close-now',{class:'ghost'})}${btn('Cancel closure','co-close-cancel',{class:'primary'})}</div></div>`;
 else close=`<form id="co-close-form" class="sheet danger"><h2>Close your company account</h2><p class="fine">It takes effect ${CLOSE_GRACE_DAYS} days after you confirm. You can cancel until then.</p>${what}${ex?'':`<p class="callout warn">${icon('info')}<span>Export your company data first.</span></p>`}<label class="field"><span>Type <b>${esc(name)}</b> to confirm</span><input class="input" name="confirm" autocomplete="off" ${ex?'':'disabled'}></label><div id="co-close-error" class="error" role="alert"></div><div class="row end"><button class="btn bad" type="submit" ${ex?'':'disabled'}>Schedule closure</button></div></form>`;
 return exportSheet+close;
}
TB.forms['co-close-form']=(f,fd)=>{const err=scheduleClosure(fd.get('confirm'));if(err){const e=$('#co-close-error');if(e)e.textContent=err;return;}acDone('',`Closure scheduled for ${acDate(S.coClose.effectiveAt)}.`);};
TB.actions['co-close-cancel']=()=>acDone(cancelClosure(),'Closure cancelled. Nothing changed.');
TB.actions['co-close-now']=()=>{if(!settingsAllowed())return toast(settingsGuard());const err=finishClosure(new Date(S.coClose?.effectiveAt||Date.now()).getTime());acDone(err,'Company closed. Jobs closed and records archived.');};

/* ---------- company settings tabs ---------- */
RSET_TABS.splice(RSET_TABS.findIndex(t=>t[0]==='approvals')+1,0,['security','Security']);
RSET_TABS.splice(RSET_TABS.findIndex(t=>t[0]==='records')+1,0,['data','Data']);
TB.rsetTabs.security=securityTab;TB.rsetTabs.data=coDataTab;
