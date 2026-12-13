// Gap analysis build order 6 and 7, the last planned batch: email previews, guided demo, self-hosting guide, quick search,
// About and What's new. Truthboard is open-source software only (owner, 2026-12-13): no hosted service, no pricing, no sales.
//  1. Email previews (Admin → Settings → Email previews): every email Truthboard sends, with subject, sender, reply-to,
//     branding where allowed (notify.js BRAND_SURFACES) and locked lines. Always-sent and preference-based are marked.
//     Emails to the team about a candidate are masked: a candidate number only, never a name or contact detail.
//  2. Guided demo (#/demo): five steps on the real screens with demo state. The visitor's own workspace is set aside and
//     restored on exit. Back, Next, Exit and Escape.
//  3. Self-hosting guide (#/self-host): what running a copy involves. No prices and no sales copy.
//  4. Quick search (Cmd/Ctrl+K, and the search button in the top bar): pages, jobs, help and settings for the current role.
//     Recruiters find a candidate by masked number only; nothing matches a name, a score, a confidence or a source.
//  5. About (#/about) and 6. What's new (#/whats-new), with a per-viewer "New" dot in the account menu.
// Hooks in app.js: TB.overlay (after the page), TB.topExtras (top bar, before the bell), TB.aboutMenu (account menu).
// Prototype only: nothing here sends email or runs a real search index.
globalThis.TB??={modals:{},actions:{},forms:{}};
TB.pubRoutes??={};TB.rsetTabs??={};
const xRoute=(key,title,page)=>{TB.pubRoutes[key]={title:`Truthboard · ${title}`,page};};
const xFill=(s,ctx)=>String(s).replace(/\{(\w+)\}/g,(m,k)=>ctx[k]??m);

/* ---------- 1. email previews ---------- */
const EM_NOTIF_ADDRESS='notifications@[Operator sending domain]';
// Who an email is from. Company emails use the sender name and reply-to from Settings → Email (notify.js) and may be
// branded. Team notices come from Truthboard with the teammate behind them as reply-to. Operator emails come from whoever
// runs this Truthboard, so their details stay placeholders.
const emTeamReply=id=>(S.team||[]).find(m=>m.id===id)?.email||'';
const EM_FROM={
 company:()=>({name:senderName(),addr:SEND_ADDRESS,reply:replyTo()||'Not set',brand:true}),
 team:by=>({name:'Truthboard',addr:EM_NOTIF_ADDRESS,reply:emTeamReply(by)||'Not set',brand:false}),
 operator:()=>({name:'[Operator name] via Truthboard',addr:SEND_ADDRESS,reply:'[Operator privacy email]',brand:false})};
const EM_UNSUB='Don’t want invites like this? Unsubscribe: [Unsubscribe link]. Your application continues either way.';
const emPrefLine=pref=>`You get this because “${pref}” is on in your notification settings. Turn it off there.`;
const emCtx=()=>{const due=new Date(Date.now()+DR_DUE_DAYS*864e5).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});return {job:S.jobTitle||'Your job',company:S.company?.name||'Your company',cid:'4821',recruiter:(S.team||[]).find(m=>m.you)?.name||'Sam Rivera',manager:(S.team||[]).find(m=>typeof isHM==='function'&&isHM(m))?.name||'Morgan Hale',date:todayStr(),due,ref:'DR-1042',request:(typeof rqList==='function'&&rqList()[0]?.title)||'Support Automation Engineer II',link:'[Link to Truthboard]'};};
// aud: candidate | team. always: sent whatever the preferences say (transactional). masked: about a candidate, to the team.
const EMAILS=[
 // Applicants who get an invite usually have no account, so it's always sent, with an unsubscribe line.
 {id:'invite',aud:'candidate',name:'Invite',when:'An employer invites an applicant to show their work.',from:'company',always:true,unsub:true,tpl:'invite'},
 {id:'viewed',aud:'candidate',name:'Viewed',when:'Someone at a company reads the candidate’s approved work for a job.',from:'company',pref:'Updates about your work',
  subject:'{company} viewed your work for {job}',body:['Someone at {company} read your approved work for {job}. Your name and profile are still hidden.'],locked:['You stay anonymous until someone at {company} chooses Interested.']},
 {id:'revealed',aud:'candidate',name:'Revealed',when:'A recruiter chooses Interested and the candidate’s identity is revealed.',from:'company',always:true,
  subject:'{company} revealed your profile for {job}',body:['{recruiter} at {company} chose Interested for {job} on {date}. They can now see your name and LinkedIn profile for this job.'],locked:['A reveal can’t be undone. You can block {company} in Settings → Companies, which ends its access.','See exactly what they saw in Activity: {link}']},
 {id:'update',aud:'candidate',name:'Update from the employer',when:'A recruiter sends one of the fixed updates.',from:'company',pref:'Updates about your work',tpl:'update'},
 {id:'closed',aud:'candidate',name:'Role filled or closed',when:'A job the candidate shared work for is filled or closed.',from:'company',pref:'Updates about your work',
  subject:'{job} at {company} has closed',body:['This role has been filled or closed. Thanks for sharing your work. Your evidence and profile are unchanged.'],locked:['{company}’s access to your profile for this job has ended.']},
 {id:'reply',aud:'candidate',name:'Reply to a request',when:'A person replies to a review, correction or accommodation request.',from:'operator',pref:'Replies to your requests',
  subject:'Your request has a reply',body:['A person has replied to your request for a human review of a rating.'],locked:['Read the reply in Truthboard: {link}']},
 {id:'datareq',aud:'candidate',name:'Privacy request received',when:'Someone makes a privacy request to see, correct or delete their information.',from:'operator',always:true,
  subject:'We received your privacy request {ref}',body:['We received your request to see the information held about you on {date}.'],locked:['We’ll reply by {due}. If we need longer, we’ll tell you why before then.','If you didn’t make this request, reply to this email.']},
 {id:'second-ok',aud:'team',name:'Reveal waiting for your OK',when:'A teammate asks for a second OK before a reveal.',from:'team',by:'t1',pref:'Jobs and reveals',masked:true,
  subject:'{recruiter} asked for your OK to reveal Candidate #{cid}',body:['For {job}. The candidate’s identity stays hidden until a teammate approves.'],locked:['Approve or decline in Truthboard: {link}','Candidate details are never included in email.']},
 {id:'feedback',aud:'team',name:'Feedback due',when:'Interview feedback someone owes is due.',from:'team',by:'t1',pref:'Feedback due',masked:true,
  subject:'Your interview feedback for Candidate #{cid} is due',body:['Your feedback on the interview for {job} is due today. Rate each requirement on its own, with a note on what you heard.'],locked:['Add your feedback in Truthboard: {link}','Candidate details are never included in email.']},
 {id:'decided',aud:'team',name:'Job request decided',when:'An Admin approves, declines or asks for changes to a job request.',from:'team',by:'t1',pref:'Job requests',
  subject:'Your request “{request}” was approved',body:['{recruiter} approved your request. A recruiter can now draft the job.'],locked:['See the request in Truthboard: {link}']},
 {id:'reminder',aud:'team',name:'Reminder',when:'A follow-up or reminder someone set comes due.',from:'team',by:'t1',pref:'Reminders',masked:true,
  subject:'Reminder: follow up with Candidate #{cid}',body:['You set a follow-up for Candidate #{cid} on {job}. It’s due today.'],locked:['Open the follow-up in Truthboard: {link}','Candidate details are never included in email.']}];
// One composed email: subject, paragraphs and locked lines, all plain text.
function emCompose(e){
 const ctx=emCtx();
 if(e.tpl){const m=composeEmail(e.tpl,previewCtx(e.tpl));return {subject:m.subject,body:[m.intro],locked:[...m.locked,...(e.unsub?[EM_UNSUB]:[]),...(e.always?[]:[emPrefLine(e.pref)])]};}
 return {subject:xFill(e.subject,ctx),body:e.body.map(p=>xFill(p,ctx)),locked:[...e.locked.map(p=>xFill(p,ctx)),...(e.always?[]:[emPrefLine(e.pref)])]};
}
const emFrom=e=>EM_FROM[e.from](e.by);
// The whole email as text, for checks: headers, subject, body and locked lines.
function emText(e){const f=emFrom(e),m=emCompose(e);return [`From: ${f.name} <${f.addr}>`,`Reply-to: ${f.reply}`,`Subject: ${m.subject}`,...m.body,...m.locked].join('\n');}
function emPreview(e){
 const f=emFrom(e),m=emCompose(e);
 const inner=`<p class="set-pv-subject"><span>Subject</span>${esc(m.subject)}</p><div class="set-pv-body">${m.body.map(p=>paras(p)).join('')}${m.locked.map(p=>`<div class="set-pv-locked">${icon('lock')}<div>${paras(p)}</div></div>`).join('')}</div>`;
 // Company emails go through notify.js, which adds the sender, reply-to and any branding. Others are never branded.
 if(f.brand&&TB.emailFrame)return TB.emailFrame(inner);
 return `<div class="em-frame"><dl class="em-head"><div><dt>From</dt><dd>${esc(f.name)} &lt;${esc(f.addr)}&gt;</dd></div><div><dt>Reply-to</dt><dd>${esc(f.reply)}</dd></div></dl>${inner}</div>`;
}
const emCard=e=>`<article class="sheet em-card" id="em-${e.id}" data-email="${e.id}"><div class="em-card-head"><div><h3>${esc(e.name)}</h3><p class="fine">${esc(e.when)}</p></div><div class="row em-badges">${e.always?badge('Always sent','','lock'):badge(`Preference: ${e.pref}`)}${e.masked?badge('Masked','ok','shield'):''}</div></div><div class="set-pv">${emPreview(e)}</div></article>`;
function emailsTab(){
 const group=(aud,title,sub)=>`<section class="em-group" aria-label="${esc(title)}"><h2>${title}</h2><p class="fine">${sub}</p>${EMAILS.filter(e=>e.aud===aud).map(emCard).join('')}</section>`;
 return `<div class="sheet"><h2>Every email Truthboard sends</h2><p class="fine">Always sent emails ignore preferences. The rest follow each person’s notification settings.</p></div>${group('candidate','To candidates','Your sender name, reply-to and branding apply to emails from your company.')}${group('team','To your team','Masked: a candidate number only, never a name or contact detail.')}`;
}
if(typeof RSET_TABS!=='undefined'&&!RSET_TABS.some(t=>t[0]==='emails')){const at=RSET_TABS.findIndex(t=>t[0]==='branding')+1||RSET_TABS.length;RSET_TABS.splice(at,0,['emails','Email previews']);}
TB.rsetTabs.emails=emailsTab;

/* ---------- 2. guided demo ---------- */
// Each step's demo state is built from a fresh demo workspace plus every earlier step, so Back restores it exactly.
const TOUR=[
 {title:'A candidate adds evidence',text:'Jordan links work they’ve done. Truthboard suggests an excerpt, and nothing is shared until Jordan approves it.',path:'/candidate/evidence',set(){S.role='candidate';S.filter='all';S.query='';}},
 {title:'A recruiter reads the evidence by requirement',text:'Sam reads Jordan’s approved excerpts against each requirement. The name stays hidden, and there’s no overall score.',path:'/recruiter/review',set(){S.role='recruiter';S.view='list';S.sel='4821';S.detailTab='criteria';}},
 {title:'Interested reveals the person',text:'Sam chooses Interested. Jordan’s name appears for this job only, and Jordan gets a notice saying who and when.',path:'/recruiter/review',set(){S.role='recruiter';revealCandidate('4821','recruiter');S.sel='4821';S.detailTab='overview';}},
 {title:'A hiring manager comments',text:'Sam shares the profile with Morgan, the hiring manager, who comments on the work. Comments stay with the team.',path:'/manager/inbox',set(){
  S.role='recruiter';shareCandidate('4821','t3');const sh=(S.shares||[]).find(s=>s.cid==='4821'&&s.to==='t3');
  const by=(S.team||[]).find(m=>m.id==='t3');if(sh&&by)pushComment({cid:'4821',jobId:sh.jobId,about:'',text:'The evaluation set is the strongest evidence here. I’d ask how the failure table changed the routing rules.',by});
  S.role='manager';S.mSel=sh?.id||null;S.mTab='comments';}},
 {title:'A person makes the decision',text:'Sam records the decision under their own name. Truthboard never decides, and internal notes never reach Jordan.',path:'/recruiter/review',set(){
  S.role='recruiter';S.decisions['4821']={choice:'contact',note:'Talk through the evaluation set and the failure table.',at:new Date().toISOString(),dueAt:'',followUpDone:false};
  activity('decision','Recorded a decision for Candidate #4821',{cid:'4821',choice:'contact',jobId:S.jobId,jobTitle:S.jobTitle});S.sel='4821';S.detailTab='overview';}}];
let tour=null;
function tourBuild(n){
 S=defaultState();S.signedIn=true;S.onboarded=true;delete S.signedInAs;
 for(let i=0;i<=n;i++)TOUR[i].set();
}
function tourGo(n){
 if(!tour)return;tour.step=Math.max(0,Math.min(TOUR.length-1,n));tourBuild(tour.step);
 if(typeof closeModal==='function'&&modalState)closeModal();menuOpen=false;
 go(TOUR[tour.step].path);
 setTimeout(()=>document.querySelector?.('.tour-card [data-act="tour-next"]')?.focus?.({preventScroll:true}),30);
}
function tourStart(){
 if(tour)return tourGo(tour.step);
 tour={step:0,saved:JSON.stringify(S),hash:location.hash||'#/'};
 tourGo(0);
}
// Exit puts the visitor's own workspace back exactly as it was, and returns them where they started.
function tourExit(){
 if(!tour)return;const t=tour;tour=null;
 try{S={...JSON.parse(t.saved),seed:S.seed};}catch{}
 if(typeof closeModal==='function'&&modalState)closeModal();menuOpen=false;
 const back=t.hash&&t.hash!=='#/demo'?t.hash.slice(1):S.signedIn?homeHash(S.role):'/';
 go(back);persist();toast('Tour ended. Your workspace is back as you left it.');
}
function tourCard(){
 const n=tour.step,s=TOUR[n],last=n===TOUR.length-1;
 return `<aside class="tour-card" role="region" aria-label="Guided tour" aria-live="polite"><p class="tour-n">Step ${n+1} of ${TOUR.length}</p><h2>${esc(s.title)}</h2><p>${esc(s.text)}</p><div class="tour-foot"><button class="btn ghost" data-act="tour-exit">Exit tour</button><span class="grow"></span><button class="btn" data-act="tour-back" ${n===0?'disabled':''}>Back</button><button class="btn primary" data-act="tour-next">${last?'Finish':'Next'}</button></div></aside>`;
}
TB.overlay=()=>tour?tourCard():'';
TB.actions['tour-start']=()=>tourStart();
TB.actions['tour-next']=()=>{if(!tour)return;if(tour.step>=TOUR.length-1)return tourExit();tourGo(tour.step+1);};
TB.actions['tour-back']=()=>{if(tour)tourGo(tour.step-1);};
TB.actions['tour-exit']=()=>tourExit();
// Escape ends the tour, unless a dialog or menu is open: then Escape closes that first.
function tourKey(e){
 if(!tour||e.key!=='Escape'||modalState||menuOpen||(typeof ntfOpen!=='undefined'&&ntfOpen)||document.querySelector?.('details.nav-more[open]')?.open)return false;
 e.preventDefault?.();tourExit();return true;
}
function demoPage(){
 return pubPage(`<article class="doc tour-intro"><h1>Take the tour</h1><p class="lead">Five steps through the main story, on the real screens with demo data.</p>
 <ol class="flow">${TOUR.map((s,i)=>`<li><span class="n">${i+1}</span><div><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></div></li>`).join('')}</ol>
 <div class="row">${btn(tour?'Continue the tour':'Start the tour','tour-start',{class:'primary lg'})}</div>
 <p class="fine">Your own workspace is set aside during the tour and comes back when you exit. Press Escape to exit at any time.</p></article>`,'docpage');
}
xRoute('demo','Take the tour',demoPage);

/* ---------- 3. self-hosting guide ---------- */
const SH_STEPS=[
 ['Get the code','Copy the Truthboard repository from https://github.com/Big-Freight-Life/truthboard. It’s yours to run and change under the Apache License 2.0.'],
 ['Create a Convex project','Convex holds your data and runs the backend. Everything candidates and employers add lives in your project.'],
 ['Create a Clerk application','Clerk handles sign-in for candidates, employers and operators. Choose the sign-in methods you want to offer.'],
 ['Connect your keys','Add your Convex and Clerk keys to your own hosting environment. They never go in the code or to the project.'],
 ['Set up an email sender','Verify your domain with an email sender so notices, invites and receipts come from your domain.'],
 ['Put the app on your domain','Deploy the web app with a host you choose, at your own domain, over HTTPS.'],
 ['Choose single or multiple companies','Single company is the default. Change it in Operator → Instance if several organizations will hire here.'],
 ['Publish your legal pages','Fill in the operator templates, have your own lawyer review them, and publish them.'],
 ['Check the hiring rules where you hire','See where AI ratings are on, and arrange a bias audit where the law requires one.'],
 ['Set up the first company','Set up the first company from “I’m hiring”, verify its domain, then approve it in Operator → Companies. In single-company mode it’s approved automatically once the domain is verified.']];
function selfHostPage(){
 const modes=typeof INSTANCE_MODES!=='undefined'?INSTANCE_MODES:{single:['Single company','One organization hires here.'],multiple:['Multiple companies','Several organizations, each approved by the operator.']};
 return pubPage(`<article class="doc self-host"><h1>Run your own Truthboard</h1><p class="lead">Truthboard is free, open-source software. Here’s what running a copy involves.</p>
 <h2 id="need">What you need</h2><ul class="legal-list"><li><strong>A Convex account</strong> for the database and backend.</li><li><strong>A Clerk account</strong> for sign-in.</li><li><strong>A domain</strong> for the app and for email.</li><li><strong>An email sender</strong> that can send from your domain.</li><li>Someone comfortable deploying and looking after a web app.</li></ul>
 <h2 id="companies">Single or multiple companies</h2><dl class="faq">${Object.entries(modes).map(([k,[t,d]])=>`<dt>${esc(t)}${k==='single'?' (default)':''}</dt><dd>${esc(d)}${k==='multiple'?' Use it for a parent company with subsidiaries, a staffing agency, a career center or an association.':' The company set up first is approved once its domain is verified.'}</dd>`).join('')}</dl><p>You can switch later in Operator → Instance.</p>
 <h2 id="duties">Your duties as the operator</h2><p>Whoever runs a copy is the operator and is responsible for it: privacy notices, data security, retention, answering data requests, and hiring laws on automated decisions, notices, bias audits and records. Read <a href="#/responsibility">Responsibility and disclaimer</a>.</p><ul class="legal-list"><li>Start from the operator templates: the <a href="#/privacy">privacy notice</a>, <a href="#/notice-at-collection">notice at collection</a>, <a href="#/terms">candidate terms</a>, <a href="#/terms/employers">employer terms</a>, <a href="#/dpa">data processing addendum</a> and <a href="#/retention">data retention</a>.</li><li>They’re a starting point, not legal advice. Have your own lawyer review them.</li></ul>
 <h2 id="keys">Your keys stay with you</h2><ul class="legal-list"><li>Your Convex, Clerk and email keys live in your own accounts and hosting environment.</li><li>The Truthboard project never sees them, and never sees your data.</li><li>Keep keys out of the code and out of issues, and replace any key that leaks.</li></ul>
 <h2 id="steps">Steps</h2><ol class="sh-steps">${SH_STEPS.map(([t,d],i)=>`<li><span class="n">${i+1}</span><div><h3>${esc(t)}</h3><p>${esc(d)}</p></div></li>`).join('')}</ol>
 <h2 id="help">Getting help</h2><ul class="legal-list"><li>Ask questions and report bugs in GitHub issues: <a href="https://github.com/Big-Freight-Life/truthboard" target="_blank" rel="noopener noreferrer">github.com/Big-Freight-Life/truthboard</a>.</li><li>Report security problems privately, as the <a href="#/security">security page</a> explains. Never in a public issue.</li><li>The <a href="#/license">License and trademark</a> page covers what the license allows and how to name your copy.</li></ul></article>`,'docpage');
}
xRoute('self-host','Self-hosting guide',selfHostPage);

/* ---------- 4. quick search ---------- */
let qsQuery='',qsActive=0;
const qsWords=q=>String(q||'').toLowerCase().replace(/[#]/g,' ').split(/\s+/).filter(Boolean);
const qsHit=(q,text)=>{const w=qsWords(q),t=String(text).toLowerCase();return w.length>0&&w.every(x=>t.includes(x));};
const QS_PUBLIC=[['How assessment works','/how-it-works','ratings scale'],['Help center','/help','support articles'],['What’s new','/whats-new','changelog updates'],['About Truthboard','/about','principles license version'],['Self-hosting guide','/self-host','run your own operator install'],['Take the tour','/demo','guided demo walkthrough'],['License and trademark','/license','apache open source'],['Privacy notice','/privacy','data']];
function qsPages(role){
 const menu=TB.navFor?TB.navFor(role,NAV[role]):NAV[role];
 const out=menu.map(([slug,l])=>({kind:'page',label:l,sub:'Page',href:`/${role}/${slug}`}));
 const extra={candidate:[['settings','Settings']],recruiter:[['jobs','Jobs'],['job','Job'],['results','Results'],['requests','Job requests'],['account','Your account']],manager:[['account','Your account']],operator:[]}[role]||[];
 for(const [slug,l] of extra)if(SLUGS[role]?.[slug]&&!out.some(p=>p.href===`/${role}/${slug}`))out.push({kind:'page',label:l,sub:'Page',href:`/${role}/${slug}`});
 for(const [l,href,k] of QS_PUBLIC)out.push({kind:'page',label:l,sub:'Page',href,keys:k});
 return out;
}
function qsSettings(role){
 if(role==='candidate')return SETTABS.map(([id,l])=>({kind:'setting',label:l,sub:'Settings',href:`/candidate/settings/${id}`,keys:'settings'}));
 if(role==='recruiter'&&settingsAllowed())return RSET_TABS.map(([id,l])=>({kind:'setting',label:l,sub:'Company settings',href:`/recruiter/settings/${id}`,keys:'settings'+(id==='emails'?' email templates':'')}));
 if(role==='recruiter'||role==='manager')return [{kind:'setting',label:'Notification preferences',sub:'Your account',href:`/${role}/account`,keys:'settings notifications email'}];
 if(role==='operator')return [{kind:'setting',label:'Instance',sub:'Operator settings',href:'/operator/instance',keys:'settings single multiple companies'}];
 return [];
}
function qsJobs(role){
 if(role==='recruiter')return allJobs().map(j=>({kind:'job',label:j.jobTitle||'Untitled job',sub:j.closed?'Closed job':j.pub?'Published job':'Draft job',href:'/recruiter/job',jobId:j.id}));
 if(role==='manager'){const m=managerMember();return allJobs().filter(j=>onJob(m,j.id)).map(j=>({kind:'job',label:j.jobTitle||'Untitled job',sub:'Your job',href:'/manager/inbox',jobId:j.id}));}
 return [];
}
// Candidates by masked number only. A query must be a number (with or without #): names, scores, confidence and
// sources never match, because nothing but the masked number is ever compared.
function qsCandidates(role,q){
 const m=String(q||'').trim().match(/^#?\s*(\d{1,6})$/);if(!m)return [];
 if(role==='recruiter'){if(reviewGate())return [];return allCandidates().filter(c=>c.id.includes(m[1])).map(c=>({kind:'candidate',label:`Candidate #${c.id}`,sub:`Masked profile · ${reviewConfig().jobTitle||S.jobTitle}`,href:'/recruiter/review',cid:c.id}));}
 if(role==='manager'){const me=managerMember();return (S.shares||[]).filter(s=>s.to===me?.id&&s.cid.includes(m[1])).map(s=>({kind:'candidate',label:`Candidate #${s.cid}`,sub:`Shared with you · ${s.jobTitle}`,href:'/manager/inbox',shareId:s.id}));}
 return [];
}
function qsHelp(role){
 const auds=role==='candidate'?['candidates','everyone']:role==='operator'?Object.keys(HELP_AUD):['employers','everyone'];
 return HELP.filter(a=>auds.includes(a.aud)).map(a=>({kind:'help',label:a.title,sub:'Help',href:`/help/${a.slug}`,text:helpText(a)}));
}
const QS_GROUPS=[['candidate','Candidates'],['evidence','Your evidence'],['page','Pages'],['job','Jobs'],['setting','Settings'],['help','Help']];
// Plain results for the current role. Each has kind, label, sub and href; some carry the id to open.
function qsResults(q,role=S.role){
 q=String(q||'').trim();
 if(!q)return qsPages(role).slice(0,8);
 const out=[...qsCandidates(role,q)];
 if(role==='candidate')out.push(...S.receipts.filter(r=>qsHit(q,`${r.title} ${r.host} ${r.text}`)).map(r=>({kind:'evidence',label:r.title,sub:statusNames[r.state]||'Evidence',href:'/candidate/evidence',rid:r.id})));
 out.push(...qsPages(role).filter(p=>qsHit(q,`${p.label} ${p.keys||''}`)));
 out.push(...qsJobs(role).filter(j=>qsHit(q,`${j.label} job`)));
 out.push(...qsSettings(role).filter(s=>qsHit(q,`${s.label} ${s.sub} ${s.keys||''}`)));
 out.push(...qsHelp(role).filter(h=>qsHit(q,h.text)));
 return QS_GROUPS.flatMap(([k])=>out.filter(r=>r.kind===k).slice(0,6));
}
function qsOpen(it){
 if(!it)return;closeModal();
 if(it.cid&&S.role==='recruiter'){S.view='list';S.sel=it.cid;S.detailTab='overview';}
 if(it.shareId){S.mSel=it.shareId;S.mTab='overview';}
 if(it.jobId&&S.role==='recruiter'&&it.jobId!==S.jobId)switchJob(it.jobId);
 if(it.rid){S.filter='all';S.query=it.label;}
 go(it.href);
}
function qsList(){
 const rs=qsResults(qsQuery);if(qsActive>=rs.length)qsActive=0;
 if(!rs.length)return `<p class="qs-empty" role="status">${S.role==='recruiter'&&/[a-z]/i.test(qsQuery)?'No matches. Find candidates by number, such as #1193.':'No matches.'}</p>`;
 let last='';
 return rs.map((r,i)=>{const g=QS_GROUPS.find(x=>x[0]===r.kind)[1],h=g!==last?`<li class="qs-group" role="presentation">${g}</li>`:'';last=g;return `${h}<li id="qs-opt-${i}" class="qs-opt ${i===qsActive?'active':''}" role="option" aria-selected="${i===qsActive}" data-act="qs-go" data-id="${i}"><span class="qs-ico">${icon(r.kind==='candidate'?'user':r.kind==='job'?'briefcase':r.kind==='help'?'info':r.kind==='setting'?'edit':r.kind==='evidence'?'file':'arrow')}</span><span class="qs-txt"><strong>${esc(r.label)}</strong><small>${esc(r.sub)}</small></span></li>`;}).join('');
}
TB.modals.qsearch=()=>{qsActive=0;return dialog('Search',`<div class="qs"><label class="search qs-field">${icon('search')}<input id="qs-input" type="search" role="combobox" aria-expanded="true" aria-controls="qs-list" aria-autocomplete="list" aria-activedescendant="qs-opt-0" aria-label="Search pages, jobs, help and settings" placeholder="${S.role==='recruiter'?'Search pages, jobs, help or #number':S.role==='candidate'?'Search your evidence, pages and help':'Search pages, jobs, help and settings'}" value="${esc(qsQuery)}" autocomplete="off" autofocus></label><ul id="qs-list" class="qs-list" role="listbox" aria-label="Results">${qsList()}</ul><p class="fine qs-keys">↑ ↓ to move · Enter to open · Esc to close</p></div>`);};
TB.actions['qs-go']=(b,id)=>qsOpen(qsResults(qsQuery)[Number(id)]);
function qsPaint(){
 const l=$('#qs-list');if(l)l.innerHTML=qsList();
 const i=document.querySelector?.('#qs-input');if(i?.setAttribute)i.setAttribute('aria-activedescendant',`qs-opt-${qsActive}`);
 document.querySelector?.(`#qs-opt-${qsActive}`)?.scrollIntoView?.({block:'nearest'});
}
// Cmd/Ctrl+K opens or closes search in any signed-in workspace. Inside it, arrows move and Enter opens.
function qsKey(e){
 if((e.metaKey||e.ctrlKey)&&!e.altKey&&String(e.key).toLowerCase()==='k'){
  if(R.name!=='app'||!S.signedIn)return false;
  e.preventDefault?.();
  if(modalState?.type==='qsearch'){closeModal();return true;}
  if(modalState)return false;
  menuOpen=false;openModal('qsearch');return true;
 }
 if(modalState?.type!=='qsearch')return false;
 const n=qsResults(qsQuery).length;
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault?.();if(n)qsActive=(qsActive+(e.key==='ArrowDown'?1:-1)+n)%n;qsPaint();return true;}
 if(e.key==='Enter'){e.preventDefault?.();qsOpen(qsResults(qsQuery)[qsActive]);return true;}
 return false;
}
TB.topExtras=()=>`<button class="qs-btn" data-act="qsearch" aria-label="Search" aria-keyshortcuts="Meta+K Control+K" title="Search (⌘K or Ctrl+K)">${icon('search')}</button>`;

/* ---------- 5. about ---------- */
const TB_VERSION='Prototype 0.9';
function aboutPage(){
 const p=[['Evidence first','Candidates show work they’ve done, and employers read it before anything else.'],['No ranking','Each requirement is assessed on its own. There’s no overall score, and lists are in a neutral order.'],['A person decides','Truthboard never accepts or rejects anyone. Decisions are made and recorded by people.'],['Masked until Interested','Names and contact details stay hidden until someone chooses Interested, for one job, and the candidate is told.']];
 return pubPage(`<article class="doc about"><h1>About Truthboard</h1><p class="lead">Truthboard helps candidates show their work and helps employers read it against a job before they see who did it.</p>
 <h2>Principles</h2><div class="about-grid">${p.map(([t,d])=>`<div><h3>${t}</h3><p>${d}</p></div>`).join('')}</div>
 <h2>Open source</h2><p>Truthboard is free, open-source software under the <a href="#/license">Apache License 2.0</a>. There’s no hosted service: whoever runs a copy is its operator. <a href="#/self-host">Run your own</a>.</p>
 <h2>Trademark</h2><p>“Truthboard” and the Truthboard logo are trademarks of Big Freight Life LLC (unregistered, shown with ™). The license doesn’t grant use of them. See <a href="#/license">License and trademark</a>.</p>
 <p class="fine about-version">${TB_VERSION} · <span class="ph">[Version]</span> · <a href="#/whats-new">What’s new</a> · <a href="#/design">Design system</a></p></article>`,'docpage');
}
xRoute('about','About',aboutPage);

/* ---------- 6. what's new ---------- */
// From the user's point of view, newest first. Each entry names features that exist in this prototype.
const WHATS_NEW=[
 {id:'2026-12-13',date:'Dec 13, 2026',items:[['Truthboard is open source','The code is free under the Apache License 2.0. Whoever runs a copy is its operator.'],['Single or multiple companies','Operators choose whether one organization or several hire on their copy.'],['Reveals are included','There’s no reveal allowance to buy. A quiet daily safety limit stops mass reveals.'],['Search, tour and self-hosting guide','Press Ctrl+K or ⌘K to jump anywhere, take the guided tour, or read how to run your own copy.'],['Email previews','Admins can see every email Truthboard sends, with its sender and the lines that can’t be changed.']]},
 {id:'2026-12-10',date:'Dec 10, 2026',items:[['Notification center','A bell in the top bar lists what needs you, with each item following your preferences.'],['Help center','Short articles for candidates and employers, with search.'],['Your sender name and branding','Emails to candidates show your company name and reply-to. Your logo and colour appear on invites and emails only.']]},
 {id:'2026-12-06',date:'Dec 6, 2026',items:[['Ratings by your team','Interviewers rate each requirement on its own, beside the evidence. Nothing is added up.'],['Job templates','Start a new job from a saved template with its requirements filled in.']]},
 {id:'2026-11-30',date:'Nov 30, 2026',items:[['Hiring managers','Share a masked profile with a hiring manager, who can read it and comment on the work.'],['A second OK before a reveal','Admins can require a teammate’s OK before anyone’s identity is revealed.']]},
 {id:'2026-11-20',date:'Nov 20, 2026',items:[['Invite your applicants','Each job has one invite link to paste into your ATS auto-reply. Taking part is optional.'],['Updates to candidates','Send a fixed, plain update after a reveal, and candidates see where things stand.']]}];
const WN_KEY='truthboard-whats-new-seen';let wnMemory='';
const wnSeenId=()=>{try{return localStorage.getItem(WN_KEY)||wnMemory;}catch{return wnMemory;}};
const wnUnseen=()=>wnSeenId()!==WHATS_NEW[0].id;
function wnMarkSeen(){wnMemory=WHATS_NEW[0].id;try{localStorage.setItem(WN_KEY,wnMemory);}catch{}}
function whatsNewPage(){
 wnMarkSeen();
 return pubPage(`<article class="doc whats-new"><h1>What’s new</h1><p class="lead">Changes to Truthboard, newest first.</p>${WHATS_NEW.map(e=>`<section class="wn-entry" aria-labelledby="wn-${e.id}"><h2 id="wn-${e.id}"><time datetime="${e.id}">${e.date}</time></h2><ul class="wn-items">${e.items.map(([t,d])=>`<li><strong>${esc(t)}</strong><span>${esc(d)}</span></li>`).join('')}</ul></section>`).join('')}<p class="fine">${TB_VERSION} · <a href="#/about">About Truthboard</a></p></article>`,'docpage');
}
xRoute('whats-new','What’s new',whatsNewPage);
// The account menu: tour, What's new (with a dot until opened) and About, which opens its page.
TB.aboutMenu=()=>`<a role="menuitem" href="#/demo">Take the tour</a><a role="menuitem" href="#/whats-new" class="wn-link">What’s new${wnUnseen()?'<span class="dot-alert" aria-label="New"></span>':''}</a><a role="menuitem" href="#/about">About Truthboard</a>`;

/* ---------- keyboard ---------- */
if(typeof document!=='undefined'){
 document.addEventListener?.('keydown',e=>{if(qsKey(e)||tourKey(e))e.stopImmediatePropagation?.();});
 document.addEventListener?.('input',e=>{if(e.target?.id!=='qs-input')return;qsQuery=e.target.value;qsActive=0;qsPaint();});
}
