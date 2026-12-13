// System pages, operator home, help center, getting-started checklist and the candidate data walk-through.
//  1. System pages (public routes): access denied, session expired, check your email, account suspended, maintenance.
//     app.js asks sysGate() before opening a workspace page, so real cases land here instead of on the 404 page.
//  2. Operator home (TB.opPages.home, the operator's default page): every queue with its open count and oldest age.
//  3. Help center (#/help, #/help/<article>): short role-based articles with search. Linked from Support and the menu.
//  4. Getting started (Admin page): six setup steps read from real company, job and invite state; dismissible.
//  5. Your data (#/your-data): what we keep, who sees what and when, how long, export and delete.
// Prototype only: nothing here sends email or signs anyone in or out for real.
globalThis.TB??={modals:{},actions:{},forms:{}};
TB.pubRoutes??={};TB.opPages??={};
const SYS_DAY=864e5;
const sysRoute=(key,title,page)=>{TB.pubRoutes[key]={title:`Truthboard · ${title}`,page};};
const sysQuery=k=>{try{return new URLSearchParams(String(location.hash||'').split('?')[1]||'').get(k)||'';}catch{return '';}};
const sysSafePath=p=>/^\/[a-z0-9/_-]*$/i.test(String(p||''))?String(p):'';

/* ---------- 1. system pages ---------- */
const SYS_ROLE_NAMES={candidate:'candidate',recruiter:'recruiter',manager:'hiring manager',operator:'operator'};
// Pages that read candidate evidence. A suspended company can't open them.
const SYS_EVIDENCE_PAGES=['review','saved','compare','results','minbox','mcompare'];
const sysYou=()=>(S.team||[]).find(m=>m.you)||null;
function sysPageName(a,page){
 if(a==='operator')return 'The Truthboard admin console';
 if(page==='rsettings')return 'Company settings';
 const n=typeof NAV!=='undefined'?NAV[a]?.find(x=>x[2]===page)?.[1]:'';
 return n||({job:'The job page',jobs:'Jobs',results:'Results',reqs:'Job requests',racct:'Your account'})[page]||'This page';
}
// What to show instead of a workspace page, or null to open it. Called by applyRoute before sign-in is checked,
// so maintenance and an ended session win over the sign-in redirect.
function sysGate(a,page,path){
 if(S.sysMaint)return {name:'pub',key:'maintenance'};
 if(S.sysExpired)return {name:'pub',key:'session-expired',next:path};
 if(!S.signedIn)return null;
 const from=S.role,deny=(need,as,back)=>({name:'pub',key:'access-denied',need,as,back,what:sysPageName(a,page),path});
 // S.signedInAs is the workspace the account signed in to. Opening another workspace by link or address is denied; the
 // prototype's workspace switcher sets S.role first, so a switch is accepted and moves the account with it.
 const acct=S.signedInAs;
 if(acct&&acct!==a){
  if(from===a)S.signedInAs=a;
  else return deny(a==='operator'?'Operator':a==='manager'?'Hiring manager':a==='candidate'?'Candidate':['company','rsettings'].includes(page)?'Admin':'Recruiter',SYS_ROLE_NAMES[acct],homeHash(acct));
 }
 // Within the recruiter workspace, the company role decides: Admin and company settings need the Admin role, and a
 // teammate invited as a hiring manager works in the hiring manager workspace.
 const you=a==='recruiter'?sysYou():null,teamRole=String(you?.role||'Admin');
 if(you&&teamRole==='Hiring manager'&&page!=='racct')return deny(['company','rsettings'].includes(page)?'Admin':'Recruiter','hiring manager',homeHash('manager'));
 if(you&&teamRole!=='Admin'&&['company','rsettings'].includes(page))return deny('Admin',teamRole.toLowerCase(),homeHash('recruiter'));
 // A suspended company keeps its account, settings and records, but can't read evidence.
 if((a==='recruiter'||a==='manager')&&S.company?.status==='suspended'&&!instSingle()&&SYS_EVIDENCE_PAGES.includes(page))return {name:'pub',key:'account-suspended',path};
 return null;
}
const sysDoc=(body,cls='')=>pubPage(`<article class="doc center sys-page ${cls}">${body}</article>`,'docpage');

function accessDeniedPage(){
 const r=R.key==='access-denied'&&R.need?R:{need:'Admin',as:'hiring manager',back:homeHash(S.role||'candidate'),what:'Admin'};
 const staff=r.need==='Operator';
 const how=staff?'This area is only for the team that runs this Truthboard.':`An Admin at ${esc(S.company?.name||'your company')} can change your role in Admin → Team.`;
 return sysDoc(`<span class="sys-ico">${icon('lock')}</span><h1>You don’t have access to this page</h1>
 <p class="lead">${esc(r.what)} needs the ${esc(r.need)} role. You’re signed in as a ${esc(r.as)}.</p><p class="fine">${how}</p>
 <div class="row sys-actions"><a class="btn primary" href="#${esc(r.back)}">Back to your workspace</a><a class="btn" href="#/help">Help center</a></div>`,'sys-denied');
}
sysRoute('access-denied','Access denied',accessDeniedPage);

function sessionExpiredPage(){
 const next=sysSafePath(R.next||sysQuery('next'))||homeHash(S.role||'candidate');
 return sysDoc(`<span class="sys-ico">${icon('clock')}</span><h1>Your session has ended</h1>
 <p class="lead">You were signed out after a while without activity. Sign in again to go back to where you were.</p>
 <div class="row sys-actions">${btn('Sign in again','sys-resignin',{id:next,class:'primary'})}</div><p class="fine">You’ll return to <code>#${esc(next)}</code>. Nothing you saved is lost.</p>`,'sys-expired');
}
sysRoute('session-expired','Session expired',sessionExpiredPage);
TB.actions['sys-resignin']=(b,next)=>{S.sysExpired=false;S.signedIn=true;go(sysSafePath(next)||homeHash(S.role||'candidate'));};
TB.actions['sys-expire']=()=>{S.sysExpired=true;S.signedIn=false;persist();route();};

// Check your email: a generic page for an emailed confirmation link. It isn't tied to any sign-up path.
const SYS_RESEND_MAX=3;
function checkEmailPage(){
 const sent=S.sysResends||0;
 return sysDoc(`<span class="sys-ico">${icon('file')}</span><h1>Check your email</h1>
 <p class="lead">We sent a link to <strong>your email address</strong>. Open it to confirm the address.</p>
 <p class="fine">The link works for 24 hours. Check your spam folder if it hasn’t arrived.${sent?` Sent again ${sent} ${sent===1?'time':'times'}.`:''}</p>
 <div id="sys-email-error" class="error" role="alert"></div>
 <div class="row sys-actions">${btn('Resend the link','sys-resend',{class:'primary',disabled:sent>=SYS_RESEND_MAX})}</div>
 <p class="fine">Prototype only: no email is sent.</p>`,'sys-email');
}
sysRoute('check-email','Check your email',checkEmailPage);
function resendEmail(){
 if((S.sysResends||0)>=SYS_RESEND_MAX)return `You’ve asked for ${SYS_RESEND_MAX} links. Wait a few minutes, then try again.`;
 S.sysResends=(S.sysResends||0)+1;
 return '';
}
TB.actions['sys-resend']=()=>{const err=resendEmail();if(err){const e=$('#sys-email-error');if(e)e.textContent=err;return;}render();toast('Sent again. Prototype only: no email was sent.');};

function suspendedPage(){
 // A single-company instance has no approval rules to suspend a company under (instance.js).
 if(instSingle())return sysDoc(`<span class="sys-ico">${icon('info')}</span><h1>Not used on a single-company instance</h1>
 <p class="lead">This Truthboard is run for one company, so companies aren’t suspended by approval rules here.</p>
 <div class="row sys-actions"><a class="btn primary" href="#${esc(homeHash(S.role||'candidate'))}">Back to your workspace</a></div>`,'sys-suspended');
 const c=S.company||{},live=c.status==='suspended';
 return sysDoc(`<span class="sys-ico">${icon('info')}</span><h1>${esc(c.name||'Your company')}’s account is suspended</h1>
 <p class="lead">The team that runs this Truthboard has paused reading candidate evidence and reveals while they look into it.</p>
 ${c.note?`<p class="callout warn">${icon('info')}<span>Reviewer note: ${esc(c.note)}</span></p>`:''}
 <div class="sys-cols"><section><h2>Still works</h2><ul class="ticks plain"><li>${icon('check')}<span>Signing in, Your account and Admin</span></li><li>${icon('check')}<span>Company settings and records export</span></li><li>${icon('check')}<span>The audit log of earlier reveals and decisions</span></li></ul></section>
 <section><h2>Paused</h2><ul class="ticks plain"><li>${icon('lock')}<span>Reading candidate evidence</span></li><li>${icon('lock')}<span>Reveals and updates to candidates</span></li><li>${icon('lock')}<span>Invite links and publishing jobs</span></li></ul></section></div>
 <div class="row sys-actions"><a class="btn primary" href="#/support">Contact support</a>${S.role==='recruiter'?'<a class="btn" href="#/recruiter/company">Open Admin</a>':''}</div>
 <p class="fine">Write from Support and choose “A company or recruiter”. The team that runs this Truthboard replies by email.${live?'':` Prototype preview: ${esc(c.name||'this company')} isn’t suspended.`}</p>`,'sys-suspended');
}
sysRoute('account-suspended','Account suspended',suspendedPage);

function maintenancePage(){
 return sysDoc(`<span class="sys-ico">${icon('clock')}</span><h1>Down for maintenance</h1>
 <p class="lead">The team that runs this Truthboard is making planned updates. Your work and settings are safe. Please try again shortly.</p>
 <div class="row sys-actions"><a class="btn primary" href="#/status">Check system status</a>${S.sysMaint?btn('End maintenance (demo)','sys-maint-off'):''}</div>`,'sys-maint');
}
sysRoute('maintenance','Maintenance',maintenancePage);
TB.actions['sys-maint-on']=()=>{S.sysMaint=true;persist();route();};
TB.actions['sys-maint-off']=()=>{S.sysMaint=false;persist();route();toast('Maintenance ended.');};
TB.actions['sys-demo-denied']=()=>{S.signedIn=true;S.role='manager';S.signedInAs='manager';go('/recruiter/company');};
// Remember which workspace an account signed in to (sign-in buttons).
const sysStartRaw=TB.actions.start;
if(sysStartRaw)TB.actions.start=(b,id)=>{const role=String(id||'').split(':')[0];sysStartRaw(b,id);if(S.signedIn&&SYS_ROLE_NAMES[role])S.signedInAs=role;};

/* ---------- 2. operator home ---------- */
const sysTime=d=>{const t=new Date(d).getTime();return Number.isFinite(t)?t:null;};
const sysAgeDays=(times,now=Date.now())=>{const ts=times.map(sysTime).filter(t=>t!==null);return ts.length?Math.max(0,Math.floor((now-Math.min(...ts))/SYS_DAY)):null;};
const sysAgeLabel=d=>d===null?'':d===0?'Today':plural(d,'day');
// Counts only: each row says how many items are open and how long the oldest has waited. No item details.
function opQueues(){
 const open=(list,at)=>({open:list.length,oldest:sysAgeDays(list.map(at))});
 const rows=[];
 const add=(slug,label,o,extra)=>rows.push({slug,label,href:`#/operator/${slug}`,...o,...(extra||{})});
 // A single-company instance has no company review queue (instance.js).
 if(!instSingle())add('companies','Companies',open(opCompanies().filter(c=>c.status==='unreviewed'),c=>c.submittedAt));
 add('requirements','Requirement reviews',open(ownItems().filter(x=>x.s==='review'),x=>x.sentIso||x.sentAt));
 const dr=drAll().filter(drOpen);add('data-requests','Data requests',open(dr,r=>r.at),{due:dr.filter(r=>drDue(r)).length});
 add('reports','Reports and takedown',open(reports().filter(r=>r.status!=='Resolved'),r=>r.at));
 add('fairness','Fairness flags',open(fairFlags(),f=>f.at));
 add('requests','Candidate requests',open((S.requests||[]).filter(r=>r.status!=='Resolved'),r=>r.at));
 return rows;
}
function opHomePage(){
 const qs=opQueues(),total=qs.reduce((n,q)=>n+q.open,0);
 const rows=qs.map(q=>`<li><a class="oh-row" href="${q.href}" data-queue="${q.slug}"><strong>${q.label}</strong><span class="oh-n"><b>${q.open}</b> open</span><span class="oh-age">${q.open?`Oldest ${sysAgeLabel(q.oldest)}`:'Nothing waiting'}</span><span class="oh-due">${q.due?badge(`${q.due} due soon`,'warn','clock'):''}</span>${icon('arrow','oh-go')}</a></li>`).join('');
 const demo=`<section class="sheet oh-demo"><h2>System pages (prototype)</h2><p class="fine">Open each system page the way a real user would reach it.</p><div class="row wrap">${btn('Open Admin as a hiring manager','sys-demo-denied')}${btn('End my session','sys-expire')}<a class="btn" href="#/check-email">Check your email</a>${instSingle()?'':'<a class="btn" href="#/account-suspended">Account suspended</a>'}${btn('Start maintenance','sys-maint-on')}</div></section>`;
 return `${head('Home',`${plural(total,'item')} open across ${qs.length} queues.`)}<ul class="oh-list" aria-label="Queues">${rows}</ul>${demo}`;
}
TB.opPages.home={id:'ohome',label:'Home',title:'Operator · Home',page:opHomePage,first:true};

/* ---------- 3. help center ---------- */
const HELP_AUD={employers:'For employers',candidates:'For candidates',everyone:'For everyone'};
const ratingStates=()=>ratingStateList().map(c=>c==='NYC'?LOCS[c].label:LOCS[c]?.state||c);
const HELP=[
 {slug:'writing-requirements',aud:'employers',title:'Writing good requirements',sum:'Name the work you need to see, one requirement at a time.',
  body:()=>`<p>A requirement says what someone has done, in work a candidate could show you. “Built a support workflow that routes tickets” works. “Strong communicator” or “culture fit” doesn’t, because no work sample shows it.</p><ul class="legal-list"><li>Keep each requirement to one skill.</li><li>Say what work would show it: a repo, a write-up, a recorded demo.</li><li>Leave out anything that stands in for age, health, family or background, such as “digital native” or years since graduation.</li><li>Your own requirements are checked by the team that runs this Truthboard before they’re used in some states.</li></ul><p>Weights set how much each requirement matters to you. They never add up into an overall score.</p>`},
 {slug:'invite-link',aud:'employers',title:'Using your invite link',sum:'One link per job, for the applicants you already have.',
  body:()=>`<p>Each published job has one invite link. Paste it in your ATS auto-reply or your own email to applicants. Anyone who opens it can share their work for that job.</p><ul class="legal-list"><li>Taking part is optional. The application continues either way, and there’s another way to show skills.</li><li>You see totals only: how many opened the link and how many shared. Not who.</li><li>People who share join your review list in the neutral order, with names hidden until you choose Interested.</li><li>The link works only while the job is published and open, and your company is approved.</li></ul>`},
 {slug:'what-candidates-see',aud:'employers',title:'What candidates see',sum:'Who looked, when, and what they saw. Never your notes.',
  body:()=>`<p>Candidates see a record of activity on their work: that your company viewed it, when you chose Interested and revealed them, and the fixed updates you send.</p><ul class="legal-list"><li>They see your company name and the job title.</li><li>They don’t see your notes, decisions, comments or ratings by your team.</li><li>When a job closes, they’re told their access ended.</li></ul>`},
 {slug:'fair-interview',aud:'employers',title:'Running a fair interview',sum:'Ask every candidate about the same requirements, and write down why.',
  body:()=>`<ul class="legal-list"><li>Agree the requirements before you meet anyone, and ask each candidate about the same ones.</li><li>Ask about the work they shared: what they decided, what went wrong, what they’d change.</li><li>Rate each requirement on its own, with a note on what you heard. Don’t add ratings up.</li><li>Offer accommodations when asked, without needing a reason.</li><li>A person makes the decision and records it under their name.</li></ul>`},
 {slug:'ai-ratings',aud:'everyone',title:'How AI ratings work and where they’re on',sum:'A 0 to 4 rating per requirement, with the quote behind it, in some states only.',
  body:()=>{const st=ratingStates();return `<p>Where AI ratings are on, each requirement gets its own rating from 0 to 4, a confidence level and the excerpts it’s based on. There’s no overall score, nobody is ranked, and no one is rejected automatically.</p><p>AI ratings are on for jobs in ${st.length?esc(st.join(', ')):'no states yet'}. Everywhere else, people read the evidence by requirement with no rating.</p><ul class="legal-list"><li>Candidates can ask a person to review any rating.</li><li>Candidates can ask to be considered without AI ratings, for any job.</li></ul><p><a href="#/how-it-works">Read how assessment works</a>.</p>`;}},
 {slug:'sharing-work',aud:'candidates',title:'Sharing your work as a candidate',sum:'Add links, approve each excerpt, and stay anonymous until someone is Interested.',
  body:()=>`<ol class="legal-list"><li>Add a link to work you’ve done: a video, repository or write-up.</li><li>We suggest excerpts. Read each one, edit it if you like, and approve it. Nothing is shared until you approve it.</li><li>Employers read your approved excerpts with your name hidden.</li><li>If an employer chooses Interested, they see your name and LinkedIn for that job, and you get a notice.</li></ol><p>You can withdraw an excerpt at any time. A reveal that already happened can’t be undone.</p>`},
 {slug:'privacy-choices',aud:'candidates',title:'Your privacy choices',sum:'What you control: sharing, blocking companies, export and delete.',
  body:()=>`<ul class="legal-list"><li>Turn reveals on or off in Settings → Sharing.</li><li>Block a company in Settings → Companies. Its active reveals end.</li><li>Self-identification is voluntary and never shown to employers.</li><li>Download your data or delete your account in Settings → Your data.</li></ul><p><a href="#/your-data">What happens to your data</a> explains what we keep, who sees it, and for how long.</p>`}];
const helpText=a=>`${a.title} ${a.sum} ${HELP_AUD[a.aud]} ${a.body().replace(/<[^>]+>/g,' ')}`.toLowerCase();
// Every word of the query must appear somewhere in the article.
const helpFilter=q=>{const words=String(q||'').toLowerCase().split(/\s+/).filter(Boolean);return HELP.filter(a=>{const t=helpText(a);return words.every(w=>t.includes(w));});};
function helpList(q){
 const found=helpFilter(q);if(!found.length)return empty('No articles match.','Try other words, or <a href="#/support">contact support</a>.');
 return Object.keys(HELP_AUD).map(k=>{const items=found.filter(a=>a.aud===k);return items.length?`<section class="help-group"><h2>${HELP_AUD[k]}</h2><ul class="help-items">${items.map(a=>`<li><a class="help-item" href="#/help/${a.slug}"><strong>${a.title}</strong><span>${a.sum}</span></a></li>`).join('')}</ul></section>`:'';}).join('');
}
function helpCenterPage(){
 return pubPage(`<article class="doc help-center"><h1>Help center</h1><p class="lead">Short answers for candidates and employers.</p>
 <label class="search help-search">${icon('search')}<input id="help-search" type="search" aria-label="Search help articles" placeholder="Search help" value="${esc(S.helpQuery||'')}"></label>
 <div id="help-list" aria-live="polite">${helpList(S.helpQuery)}</div>
 <p class="fine help-more">Can’t find it? <a href="#/support">Contact support</a>. See <a href="#/whats-new">what’s new</a>.</p></article>`,'docpage');
}
sysRoute('help','Help center',helpCenterPage);
for(const a of HELP)sysRoute(`help/${a.slug}`,a.title,()=>helpArticlePage(a.slug));
function helpArticlePage(slug){
 const a=HELP.find(x=>x.slug===slug);if(!a)return notFoundPage();
 const related=HELP.filter(x=>x.slug!==slug&&(x.aud===a.aud||x.aud==='everyone')).slice(0,3);
 return pubPage(`<article class="doc help-article"><a class="link help-back" href="#/help">${icon('back')}Help center</a><p class="help-aud">${HELP_AUD[a.aud]}</p><h1>${a.title}</h1><p class="lead">${a.sum}</p>${a.body()}
 ${related.length?`<h2>Related</h2><ul class="help-items">${related.map(x=>`<li><a class="help-item" href="#/help/${x.slug}"><strong>${x.title}</strong><span>${x.sum}</span></a></li>`).join('')}</ul>`:''}
 <p class="fine help-more">Still stuck? <a href="#/support">Contact support</a>.</p></article>`,'docpage');
}
if(typeof document!=='undefined')document.addEventListener('input',e=>{const t=e.target;if(t?.id!=='help-search')return;S.helpQuery=t.value;const l=$('#help-list');if(l)l.innerHTML=helpList(t.value);});

/* ---------- 4. getting started (Admin) ---------- */
// Read from real state.
function gsSteps(){
 const c=S.company||{};
 const jobs=allJobs(),hasJob=jobs.some(j=>String(j.jobTitle||'').trim()&&String(j.desc||'').trim());
 const invited=jobs.some(j=>reportFor(j.id)?.firstInviteAt);
 const reviewed=jobs.some(j=>Object.keys(reportFor(j.id)?.read||{}).length)||Object.keys(S.decisions||{}).length>0;
 return [
  {id:'company',label:'Set up the company',done:!!c.name&&c.status!=='none',href:'#/recruiter/company'},
  {id:'verify',label:'Verify your domain',done:!!c.verified,href:'#/recruiter/company'},
  {id:'job',label:'Create a job',done:hasJob,href:'#/recruiter/jobs'},
  {id:'reqs',label:'Add requirements',done:hasJob&&jobs.some(j=>reqsOf(j).length>0),href:'#/recruiter/job'},
  {id:'invite',label:'Send the invite link',done:invited,href:'#/recruiter/job'},
  {id:'review',label:'Review your first candidate',done:reviewed,href:'#/recruiter/review'}];
}
function gsChecklist(){
 if(S.gsDismissed)return '';
 const steps=gsSteps(),done=steps.filter(s=>s.done).length;if(done===steps.length)return '';
 return `<section class="sheet gs" aria-label="Getting started"><div class="row between"><div><h2>Getting started</h2><p class="fine">${done} of ${steps.length} done</p></div>${btn('Dismiss','gs-dismiss',{class:'ghost small'})}</div>
 <div class="gs-bar" role="progressbar" aria-label="Setup progress" aria-valuemin="0" aria-valuemax="${steps.length}" aria-valuenow="${done}"><span style="width:${Math.round(done/steps.length*100)}%"></span></div>
 <ol class="gs-steps">${steps.map(s=>`<li class="${s.done?'done':''}"><a href="${s.href}" data-step="${s.id}"><span class="tick">${s.done?icon('check'):''}</span><span>${s.label}</span>${s.done?'<span class="sr">(done)</span>':icon('arrow','gs-go')}</a></li>`).join('')}</ol></section>`;
}
TB.actions['gs-dismiss']=()=>{S.gsDismissed=true;render();undoFn=()=>{S.gsDismissed=false;render();};toast('Checklist hidden.',{label:'Undo',act:'undo'});};

/* ---------- 5. your data, in plain language ---------- */
function yourDataPage(){
 const who=[['You','Everything: your profile, every sample and its status, and who viewed or revealed you.','Always'],
  ['Employers you share with','The excerpts you approved, the job requirements they support and any ratings. Your name, photo and links are masked.','While the job is open'],
  ['An employer who chooses Interested','Your name and LinkedIn profile, for that one job. You get a notice saying who and when.','From the reveal until the job closes'],
  ['The team that runs this Truthboard','Only what you put in a request to them. Never your evidence or identity during company review.','When you ask for help'],
  ['Nobody else','Your self-identification answers. They’re counted in totals for fairness audits and never shown to employers.','Never shown']];
 const keep=[['Your profile and evidence','Until you delete them or your account.'],['Hiring records: ratings, reveals, decisions','4 years from the hiring decision, then a restricted archive no employer can read.'],['Self-identification','4 years, stored apart from your profile.'],['Sign-in and security logs','A short period set in the retention policy.']];
 return pubPage(`<article class="doc your-data"><h1>What happens to your data</h1><p class="lead">The plain-language version of our privacy notice, for candidates.</p>
 <h2 id="keep">What we keep</h2><ul class="legal-list"><li>Your account details: name, email and LinkedIn link.</li><li>Links to your work and the excerpts you approve.</li><li>Ratings of approved excerpts, where AI ratings are on.</li><li>A record of who viewed or revealed you, and requests you made.</li><li>Self-identification answers, only if you chose to give them.</li></ul>
 <h2 id="who">Who sees what, and when</h2>${legalTable('Who sees your data',['Who','What they see','When'],who)}<p>Your identity stays masked until an employer chooses Interested for a specific job. <a href="#/help/sharing-work">How sharing works</a>.</p>
 <h2 id="how-long">How long we keep it</h2>${legalTable('How long we keep it',['What','How long'],keep)}
 <h2 id="export-delete">Export or delete</h2><ul class="legal-list"><li>Download a copy any time in <a href="#/candidate/settings/data">Settings → Your data</a>.</li><li>Delete your account there too. Employer access ends at once and active reveals are revoked.</li><li>Not signed in, or acting for someone else? Use the <a href="#/privacy/request">privacy request form</a>.</li></ul>
 <h2 id="legal">The legal pages</h2><ul class="legal-list yd-links"><li><a href="#/privacy">Privacy notice</a></li><li><a href="#/notice-at-collection">Notice at collection</a></li><li><a href="#/retention">Data retention</a></li><li><a href="#/terms">Candidate terms</a></li></ul></article>`,'docpage');
}
sysRoute('your-data','What happens to your data',yourDataPage);
