'use strict';
// Interactive, browser-local demonstration. No ingestion, scoring, or authentication requests.
// Design rule: serif type is reserved for someone's actual work (excerpts). Everything else is UI.
// Load order (index.html): data.js, public.js, account.js, company.js, jobs.js, agents.js, help.js, invite.js, handoff.js, employers.js, authorship.js, starter.js, report.js, requirements.js, manager.js, requisitions.js, sources.js, settings.js, interviews.js, usability.js, design.js, ownreview.js, compliance.js, humanratings.js, templates.js, legal.js, accounts.js, enhance.js, notify.js, system.js, instance.js, judgment.js, extras.js, enhance2.js, sources2.js, claims.js, fulfil.js, app.js. Each file before app.js registers its actions, modals, forms and routes on TB; app.js loads last.
globalThis.TB??={modals:{},actions:{},forms:{}};
const ICONS={check:'m5 12 4 4L19 6',chevron:'m6 9 6 6 6-6',arrow:'M5 12h14m-5-5 5 5-5 5',back:'M19 12H5m5-5-5 5 5 5',plus:'M12 5v14M5 12h14',eye:'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',shield:'m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z M8 12l3 3 5-6',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',lock:'M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0v3',search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6',filter:'M4 5h16l-6.5 7.5V19l-3 1v-7.5z',list:'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01',grid:'M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z',video:'M4 5h16v14H4zM10 9l5 3-5 3z',code:'m8 7-5 5 5 5m8-10 5 5-5 5m-3-14-2 18',file:'M14 3H6v18h12V7zM14 3v4h4M9 12h6M9 16h4',link:'m10 13 4-4M8 15l-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m4 4 1-1a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0',briefcase:'M3 7h18v13H3zM8 7V4h8v3M3 12c6 4 12 4 18 0',user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-3a8 8 0 0 1 16 0v3',info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 11v6M12 7h.01',close:'m6 6 12 12M6 18 18 6',minus:'M5 12h14',edit:'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',bookmark:'M6 3h12v18l-6-4-6 4z',bell:'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0'};
const icon=(name,cls='')=>`<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name]||ICONS.file}"/></svg>`;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// A hidden identity is shown the way a redacted document shows it: a solid bar.
const bar=(cls='')=>`<span class="redact ${cls}"><span class="sr">identity hidden</span></span>`;
const masked=t=>esc(t).replace(/\[hidden\]/g,bar());
const $=s=>document.querySelector(s);
const KEY='truthboard-design-v2';
const SAMPLE_TEXT={
 Repo:'We route each support ticket through a lightweight classifier. Low-confidence cases go to a larger model, while refund and legal questions go directly to a person.',
 Video:'In this walkthrough, I show how the support queue routes routine requests and escalates uncertain cases for human review.',
 Writeup:'After six weeks, escalations fell from 18.4% to 12.7%. We reviewed the failures weekly and updated the routing rules when the system sent a case to the wrong place.'};
const VERIFIED_TEXT='The change that mattered most was putting the three cases the assistant must never answer at the top of the prompt, before any examples. [hidden] tested that ordering on 50 saved tickets.';
const defaultCompany=()=>({name:'Northfield Freight',domain:'northfieldfreight.example',website:'https://northfieldfreight.example',industry:'Transportation and logistics',size:'201–500',city:'Austin',state:'TX',status:'approved',verified:true,verifiedAt:'Oct 28, 2026',verifiedMethod:'DNS TXT',token:'truthboard-verify=nf7c41e9',submittedAt:'Oct 30, 2026',reviewedAt:'Nov 2, 2026',note:'',reviewHistory:[{at:'Oct 30, 2026',action:'Company submitted for review',actor:'Sam Rivera'},{at:'Nov 2, 2026',action:'Company approved',actor:'Operator'}]});
const defaultTeam=()=>[{id:'t1',name:'Sam Rivera',email:'sam@northfieldfreight.example',role:'Admin',you:true,status:'active',jobIds:['all']},{id:'t2',name:'Priya Shah',email:'priya@northfieldfreight.example',role:'Recruiter',status:'active',jobIds:['all']},demoManager()];
const sessionSeed=()=>{try{let seed=sessionStorage.getItem('truthboard-session-seed');if(!seed){seed=Math.random().toString(36).slice(2);sessionStorage.setItem('truthboard-session-seed',seed);}return seed;}catch{return Math.random().toString(36).slice(2);}};
const defaultState=()=>({version:2,ux:uxSeed(),signedIn:false,onboarded:true,role:'candidate',page:'library',rpage:'review',opage:'ocompanies',filter:'all',query:'',candidateQuery:'',reviewFilter:'all',detailTab:'overview',sel:'4821',seed:sessionSeed(),reqs:demoReqs('j1'),w:[30,25,15,10,20],min:2,loc:'TX',city:'Austin',employmentType:'Full-time',workMode:'Hybrid',payMin:'110000',payMax:'145000',payPeriod:'year',openings:1,desc:'We are hiring a Support Automation Engineer to build and maintain AI workflows for customer support. You will design ticket-routing systems, evaluate model output, and work with support leads to decide which questions need a person. Show us a video, repo or write-up of AI used in real support work.\n\nAustin, Texas · Remote-friendly\nPay range: $110,000 to $145,000 a year.',pub:true,dirty:false,li:'https://www.linkedin.com/in/jordan-example',portfolio:UX_DEMO_URL,profile:{name:'Jordan Example',bio:'I build support automation and the evaluation harnesses around it.'},consent:{age:true,score:true,reveal:true,human:true},receipts:initialReceipts().map((r,i)=>({...r,state:i<2?'approved':r.state,scoreReady:i<3})),revealed:{},saved:[],decisions:{},activity:[],used:0,usedDate:new Date().toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}),seen:0,previewed:false,blocked:[],notif:'instant',requests:[],setTab:'profile',onb:{step:0,rights:false},company:defaultCompany(),team:defaultTeam(),others:OPS_SEED(),opLog:OP_LOG_SEED(),opFilter:'queue',opSel:null,view:'list',prevTab:'overview',reevalUntil:0,jobId:'j1',jobTitle:'Support Automation Engineer',closed:false,closedAt:null,updated:'Nov 6, 2026',jobs:OTHER_JOBS(),agents:[],agentLog:[],proposals:[],revealReqs:[],tickets:[],shares:demoShares(),comments:demoComments(),cmp:{},mpage:'minbox',instance:typeof demoInstance==='function'?demoInstance():{mode:'multiple',parked:[]}});
// A new candidate starts empty and must consent before anything is visible. A new recruiter has no company yet.
const blankCandidate=s=>Object.assign(s,{ux:{reviews:[],open:null,cmp:false},share:null,quick:null,onboarded:false,receipts:[],consent:{age:false,score:false,reveal:false,human:false},li:'',portfolio:'',profile:{name:'',bio:''},activity:[],revealed:{},decisions:{},saved:[],used:0,seen:0,previewed:false,onb:{step:0,rights:false}});
const blankCompany=s=>Object.assign(s,{company:{name:'',domain:'',website:'',industry:'',size:'',city:'',state:'',status:'none',verified:false,token:'',note:'',reviewHistory:[],correspondence:[],verificationHistory:[]},team:[{id:'t1',name:'Sam Rivera',email:'',role:'Admin',you:true,status:'active',jobIds:['all']}],pub:false,jobs:{},revealed:{},saved:[],decisions:{},used:0,activity:[],agents:[],agentLog:[],proposals:[],revealReqs:[],tickets:[],shares:[],comments:[],cmp:{},requisitions:[]});
let S=defaultState();
let reviewControlsOpen=false;
try{const saved=JSON.parse(localStorage.getItem(KEY));if(saved?.version===2&&Array.isArray(saved.receipts)&&saved.consent){const receipts=saved.receipts.filter(r=>!(/\bdemo excerpt\b|\bstand-in text for what would be read from your repository\b/i.test(r.text||'')));S={...S,...saved,receipts,seed:sessionSeed()};if(saved.city===undefined)S.city=LOCS[S.loc]?.city||'';}}catch{}
// Fill in fields added to the prototype schema without overwriting saved recruiter data.
if(S.company){const c=S.company;if(!c.website&&c.domain)c.website=`https://${c.domain}`;c.industry||='Other';c.size||='11–50';c.city||=S.city||LOCS[S.loc]?.city||'';c.state||=S.loc||'TX';c.reviewHistory??=[];c.correspondence??=[];c.verificationHistory??=[];c.verifiedMethod??=c.verified?'DNS TXT':'';if(!c.reviewHistory.length&&c.status==='approved'){c.reviewHistory=[{at:c.submittedAt||'Oct 30, 2026',action:'Company submitted for review',actor:'Sam Rivera'},{at:c.reviewedAt||'Nov 2, 2026',action:'Company approved',actor:'Operator'}];}}
if(Array.isArray(S.team))S.team.forEach(m=>{m.status??=m.pending?'invited':'active';m.jobIds??=['all'];});
ensureJobReqs();ensureManagerDemo();ensureRqDemo();ensureUx();if(typeof ensureEnh==='function')ensureEnh();if(typeof ensureInstance==='function')ensureInstance();
let modalState=null,returnFocus=null,toastTimer=null,undoFn=null,returnTo=null,menuOpen=false,anchor=null,R={name:'landing'};
const persist=()=>{try{const saved={...S};delete saved.seed;localStorage.setItem(KEY,JSON.stringify(saved));}catch{toast('Browser storage is unavailable. Changes last for this visit only.');}};
const approved=()=>S.receipts.filter(r=>r.state==='approved');
const reviewable=r=>!!r&&!!r.text.trim()&&(r.id==='r4'?!!r.verified:r.id.startsWith('local-')?!!r.processed:true);
const LI_RE=/^https:\/\/(?:www\.)?linkedin\.com\/in\/[^\s/?#]+\/?$/;
const prefsReady=()=>Object.values(S.consent).every(Boolean)&&LI_RE.test(S.li);
const sourceIcon=r=>icon(r.kind==='Video'?'video':r.kind==='Repo'?'code':'file');
const sourceClass=r=>r.kind.toLowerCase();
const sourceTags=r=>r.id==='r1'?['AI workflows','Model routing']:r.id==='r2'?['Evaluation','Support automation']:r.id==='r3'?['Shipped work','Outcomes']:[];
const statusNames={approved:'Shared',suggested:'Needs your review',blocked:'Needs channel link',withdrawn:'Withdrawn',rejected:'Archived',pending:'Reading link'};
const statusTone={approved:'ok',suggested:'warn',blocked:'warn',pending:'live'};
const badge=(text,tone='',symbol='')=>`<span class="badge ${tone}">${symbol?icon(symbol):''}${esc(text)}</span>`;
const btn=(label,act,o={})=>{const verb=label.match(/^(Edit|Close|View|Reopen|Withdraw)\b/)?.[1];const job=o.id===S.jobId?S.jobTitle:o.id?S.jobs?.[o.id]?.jobTitle||'': '';const item=o.id?(S.receipts.find(r=>r.id===o.id)?.title||job||candidateById?.(o.id)?.id||''):'';const accessible=verb?`aria-label="${esc(verb)} ${esc(item||'item')}"`:'';return `<button class="btn ${o.class||''}" data-act="${act}" ${o.id?`data-id="${esc(o.id)}"`:''} ${accessible} ${o.disabled?'disabled':''}>${o.icon?icon(o.icon):''}${label}</button>`;};
const head=(title,sub,actions='')=>`<div class="page-head"><div><h1>${title}</h1>${sub?`<p>${sub}</p>`:''}</div>${actions?`<div class="row">${actions}</div>`:''}</div>`;
const empty=(title,desc,action='')=>`<div class="empty">${icon('file')}<h3>${title}</h3><p>${desc}</p>${action}</div>`;
function clearToast(){const t=$('#toast');if(!t)return;clearTimeout(toastTimer);t.classList.remove('visible');t.hidden=true;t.inert=true;t.replaceChildren();undoFn=null;}
function toast(message,action){const t=$('#toast');t.hidden=false;t.inert=false;t.innerHTML=`<span>${esc(message)}</span>${action?`<button data-act="${action.act}" ${action.id?`data-id="${esc(action.id)}"`:''}>${action.label}</button>`:''}`;t.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(clearToast,action?7000:4000);}
function activity(type,text,extra={}){S.activity.unshift({type,text,at:new Date().toISOString(),...extra});}
const prettyTime=d=>new Date(d).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:companyTz()});
// A candidate sees their own evidence activity and reveals of them. Employer workflow entries, including internal screening decisions, stay recruiter-side.
const EMPLOYER_ONLY=['company','team','job','decision','ats','follow-up','share','comment','requisition','settings','reveal-ok','kit','feedback','ai-alt-emp','human-rating','reminder','job-change'];
const candLogs=()=>S.activity.filter(a=>!EMPLOYER_ONLY.includes(a.type)&&(a.cid==='4821'||!a.cid));
// Reveals and employer updates both raise the Activity alert.
const candAlerts=()=>candLogs().filter(a=>a.type==='reveal'||a.type==='status-update');
const unseen=()=>Math.max(0,candAlerts().length-S.seen);
const candName=()=>S.profile.name||'Candidate';

// The candidate preview and recruiter view consume this same projection.
// Fixture annotations are available only while their exact, approved excerpt remains unchanged.
// Pass rows to project a chosen set instead (the private evidence check).
function ownCandidate(only){
 const rows=only||(prefsReady()?approved():[]),scored=rows.filter(r=>r.scoreReady);
 const r1=scored.some(r=>r.id==='r1'),r2=scored.some(r=>r.id==='r2'),r3=scored.some(r=>r.id==='r3');
 const scores=[r2?4:r1?3:null,r3?3:null,null,r1?4:r2?3:r3?2:null,r2?3:null];
 const sup=[];if(r1)sup.push('Describes a two-stage ticket router, with larger models reserved for harder cases.');if(r2)sup.push('Documents a 240-ticket evaluation set, three models, and a failure table.');if(r3)sup.push('Reports escalations falling from 18.4% to 12.7% over six weeks.');
 const gap=['No approved example shows how unsafe or incorrect model output is handled.'];if(r3)gap.push('The outcome numbers are self-reported, not independently confirmed.');else gap.push('No approved evidence of a measured rollout outcome yet.');
 if(rows.some(r=>!r.scoreReady))gap.push('Changed excerpts await a new assessment; previous scores have been removed.');
 const reasons=[r2?'A model comparison and labelled evaluation set are documented.':r1?'The excerpt describes routing tickets between two models.':'No approved excerpt supports this requirement.',r3?'Before-and-after results are reported for one support team.':'No approved excerpt documents an outcome.','No approved excerpt demonstrates a human review or safety process.',r1?'The newest approved work is dated August 14, 2026.':r2?'The newest approved work is dated June 2, 2026.':r3?'The newest approved work is dated March 9, 2026.':'No assessed work date.',r2?'The evaluation set directly concerns support-ticket automation.':'No assessed excerpt establishes this requirement.'];
 const refs=[r2?'r2':r1?'r1':null,r3?'r3':null,null,r1?'r1':r2?'r2':r3?'r3':null,r2?'r2':null];
 const srcN=new Set(rows.map(r=>r.host)).size;
 return {id:'4821',n:rows.length,src:srcN,conf:rows.length>1?'Medium':'Low',scores,rows,sup,gap,sum:rows.length?`${rows.length} approved work ${rows.length===1?'sample':'samples'} from ${srcN} ${srcN===1?'source':'sources'}. ${sup.join(' ')||'These excerpts are available for review; their assessment is pending.'}`:'No work samples are visible. Approve evidence and complete your privacy choices to make it available.',v:reasons.map((reason,i)=>{const r=rows.find(r=>r.id===refs[i]);return [reason,r?r.at:'No supporting excerpt',r?r.text:null,i===2?'Add an example of checking, correcting, or escalating model output.':'Add a work sample that directly addresses this requirement.'];})};
}
// A candidate who blocks the viewing company is not listed for it.
const allCandidates=()=>neutral([...CANDS.filter(c=>c.id!=='4821'),...FILTERED,...(ownCandidate().n&&!S.blocked.some(n=>String(n).trim().toLowerCase()===String(S.company.name).trim().toLowerCase())?[ownCandidate()]:[])]);
const candidateById=id=>id==='4821'?ownCandidate():[...CANDS,...FILTERED].find(c=>c.id===id);
const visibleList=(saved=S.rpage==='saved')=>{const cfg=reviewConfig();return allCandidates().filter(c=>(!saved||S.saved.includes(c.id))&&(S.reviewFilter==='all'||!cfgRatings(cfg)||(S.reviewFilter==='enough'?c.n>=cfg.min:c.n<cfg.min))&&c.id.includes(S.candidateQuery)&&(typeof workFilterOk!=='function'||workFilterOk(c)));};
// Reveals are free and included (owner decision, 2026-12-13). The only limit is a quiet safety limit per company per day
// (spec 6.5) against scraping and mass reveals. It is never sold, and nothing mentions it until it is reached.
const REVEAL_SAFETY_LIMIT=100;
const revealsIncludedLine=()=>`Reveals are included. A safety limit of ${REVEAL_SAFETY_LIMIT} a day protects candidates from mass reveals.`;
const revealLimitReached=()=>{syncDailyUsage();return S.used>=REVEAL_SAFETY_LIMIT;};
const revealLimitNotice=()=>S.company.status==='approved'&&!S.closed&&revealLimitReached()?`<p class="callout warn" role="status">${icon('info')}<span>You’ve reached today’s safety limit. It resets tomorrow.</span></p>`:'';
const syncDailyUsage=()=>{const today=new Date().toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});if(S.usedDate!==today){S.used=0;S.usedDate=today;}};
const canReveal=()=>{syncDailyUsage();return S.company.status==='approved'&&!S.closed&&!revealLimitReached()&&viewerMayReveal();};
// Confidence per requirement (spec 7.2): high = 3+ samples across 2+ sources, 2+ of them direct; medium = 2 samples or 1 direct; low otherwise.
// Illustrative: repos and videos count as direct evidence, write-ups as self-described.
const SUPPORT={0:['r1','r2'],1:['r3'],3:['r1','r2','r3'],4:['r2']};
function dimStats(c,i){
 if(c.scores[i]===null)return null;
 if(c.id==='4821'){const rows=c.rows.filter(r=>r.scoreReady&&(SUPPORT[i]||[]).includes(r.id));return {n:rows.length,src:new Set(rows.map(r=>r.host)).size,direct:rows.filter(r=>r.kind!=='Writeup').length};}
 const its=(c.groups||[]).flatMap(g=>g.items.filter(x=>i===3||x.dims?.includes(i)).map(()=>({kind:g.kind,src:g.name})));
 return {n:its.length,src:new Set(its.map(x=>x.src)).size,direct:its.filter(x=>x.kind!=='Writeup').length};
}
const confOf=s=>!s?null:(s.n>=3&&s.src>=2&&s.direct>=2)?'High':(s.n>=2||s.direct>=1)?'Medium':'Low';
const confidence=(c,i)=>confOf(dimStats(c,i));
// After evidence changes, recruiters see "being re-evaluated" for a moment, never a stale score.
const reeval=c=>c.id==='4821'&&S.reevalUntil>Date.now();
function scheduleReeval(){const ms=S.reevalUntil-Date.now();if(ms<=0)return;setTimeout(()=>{if(R.name==='app'&&((S.role==='recruiter'&&['review','saved'].includes(S.rpage))||(S.role==='candidate'&&S.page==='preview')))render();},ms+60);}
function markReeval(){S.reevalUntil=Date.now()+4000;scheduleReeval();}
const reevalNote='<div class="reeval-note"><span class="spin"></span><div><strong>Being re-evaluated</strong><p>The evidence changed. Scores return when the new assessment is ready. Earlier scores aren’t shown.</p></div></div>';

/* ---------- routing ---------- */
const SLUGS={candidate:{evidence:'library',preview:'preview',check:'check',activity:'activity',settings:'settings'},recruiter:{review:'review',saved:'saved',job:'job',jobs:'jobs',company:'company',activity:'ractivity',results:'results',compare:'compare',requests:'reqs',settings:'rsettings'},manager:{inbox:'minbox',compare:'mcompare',requests:'mreqs'},operator:{companies:'ocompanies',requests:'orequests',requirements:'oreqs',fairness:'ofair',log:'olog'}};
const slugFor=(role,id)=>Object.entries(SLUGS[role]).find(([,v])=>v===id)?.[0];
const homeHash=role=>`/${role}/${role==='candidate'?'evidence':role==='recruiter'?'review':role==='manager'?'inbox':'home'}`;
function go(path,replace){const h='#'+path;if(location.hash===h){route();return;}if(replace){history.replaceState(history.state,"",h);route();}else location.hash=h;}
function applyRoute(){
 const seg=(location.hash||'#/').slice(1).split('?')[0].split('/').filter(Boolean).map(s=>{try{return decodeURIComponent(s);}catch{return s;}});
 const [a,b,c]=seg;menuOpen=false;
 const redirect=p=>{history.replaceState(history.state,'','#'+p);return applyRoute();};
 if(!a){R={name:'landing'};return;}
 if(a==='signin'&&seg.length<=2&&(!b||SLUGS[b])){R={name:'signin',role:b||'candidate'};return;}
 if(a==='onboarding'&&seg.length===1){if(!S.signedIn)return redirect('/signin/candidate');if(S.onboarded)return redirect(homeHash('candidate'));R={name:'onboarding'};return;}
 // Legal and trust pages registered by legal.js (TB.pubRoutes), including two-segment keys such as terms/employers.
 if(TB.pubRoutes?.[seg.join('/')]){R={name:'pub',key:seg.join('/')};return;}
 if(['how-it-works','privacy','goodbye','terms','support','employers','fairness'].includes(a)&&seg.length===1){R={name:a};return;}
 if(a==='invite'&&seg.length===2){R={name:'invite',code:b};if(typeof noteInviteOpen==='function')noteInviteOpen(b);return;}
 if(a==='design'&&seg.length===1){R={name:'design'};return;}
 if(a==='proof'&&seg.length===2){R={name:'proof',code:b};proofOpened(b);return;}
 if(SLUGS[a]){
  if(!b)return redirect(homeHash(a));
  const page=SLUGS[a][b];
  if(!page||seg.length>(b==='settings'&&(a==='candidate'||a==='recruiter')?3:2)||(c&&!(a==='recruiter'?RSET_TABS:SETTABS).some(t=>t[0]===c))){R={name:'404'};return;}
  // System pages (system.js): maintenance, an ended session, access denied and a suspended company.
 if(typeof sysGate==='function'){const g=sysGate(a,page,'/'+seg.join('/'));if(g){R=g;return;}}
 if(!S.signedIn)return redirect('/signin/'+a);
  if(a==='candidate'&&!S.onboarded)return redirect('/onboarding');
  S.role=a;
  if(a==='candidate'){S.page=page;if(page==='settings')S.setTab=c||'profile';if(page==='preview')S.previewed=true;if(page==='activity')S.seen=candAlerts().length;}
  else if(a==='recruiter'){S.rpage=page;if(page==='rsettings')S.rsetTab=c||'roles';}else if(a==='manager')S.mpage=page;else S.opage=page;
  R={name:'app'};return;
 }
 R={name:'404'};
}
function route(){clearToast();applyRoute();if(typeof enhTick==='function')enhTick();render();paintJob();window.scrollTo({top:0,behavior:'instant'});if(!modalState)($('#main')||document.body).focus({preventScroll:true});}
function navigate(id){if(id==='privacy')return go('/candidate/settings/sharing');go(`/${S.role}/${slugFor(S.role,id)||id}`);}
function switchRole(id){
 S.role=id;closeModal();go(homeHash(id));
 if(id==='candidate'&&unseen()){const last=candAlerts()[0];toast(`${last?.co||'A recruiter'} ${last?.type==='status-update'?'sent you an update':'revealed your profile'}.`,{label:'See activity',act:'nav',id:'activity'});}
}

/* ---------- shell ---------- */
const NAV={candidate:[['evidence','My evidence','library'],['preview','Preview','preview'],['check','Evidence check','check'],['activity','Activity','activity']],recruiter:[['review','Review','review'],['saved','Saved','saved'],['compare','Compare','compare'],['activity','Activity','ractivity'],['company','Admin','company']],operator:[['companies','Companies','ocompanies'],['requests','Requests','orequests'],['requirements','Requirements','oreqs'],['fairness','Fairness','ofair'],['log','Audit log','olog']],manager:[['inbox','Shared with you','minbox'],['compare','Compare','mcompare'],['requests','Requests','mreqs']]};
// Extra operator pages registered by other files (legal.js: Reports): {slug:{id,label,title,page}}.
for(const [slug,o] of Object.entries(TB.opPages||{})){SLUGS.operator[slug]=o.id;if(!NAV.operator.some(n=>n[2]===o.id))NAV.operator[o.first?'unshift':'push']([slug,o.label,o.id]);}
// Extra pages for other workspaces, outside the main menu (accounts.js: Your account): {role:{slug:{id,title,page}}}.
for(const [r,pages] of Object.entries(TB.rolePages||{}))for(const [slug,o] of Object.entries(pages))if(SLUGS[r])SLUGS[r][slug]=o.id;
const opExtra=id=>[...Object.values(TB.opPages||{}),...Object.values(TB.rolePages||{}).flatMap(Object.values)].find(o=>o.id===id);
const ROLES=[['candidate','Candidate'],['recruiter','Recruiter'],['manager','Hiring manager'],['operator','Operator']];
// The top bar shows at most NAV_MAX links; the rest go under a More menu, so labels never wrap or crowd.
const NAV_MAX=6;
function navLinks(role,menu,navPage,dot){
 const link=([slug,l,id],cls='')=>`<a href="#/${role}/${slug}" class="${[cls,navPage===id?'active':''].filter(Boolean).join(' ')}" ${navPage===id?'aria-current="page"':''}>${l}${dot(id)}</a>`;
 if(menu.length<=NAV_MAX)return menu.map(m=>link(m)).join('');
 const shown=menu.slice(0,NAV_MAX-1),more=menu.slice(NAV_MAX-1),inMore=more.some(m=>m[2]===navPage);
 return shown.map(m=>link(m)).join('')+`<details class="nav-more"><summary class="${inMore?'active':''}" ${inMore?'aria-current="page"':''}>${inMore?more.find(m=>m[2]===navPage)[1]:'More'}${icon('chevron')}</summary><div class="menu" role="menu">${more.map(m=>link(m,'menu-link').replace('<a ','<a role="menuitem" ')).join('')}</div></details>`;
}
function shell(){
 const role=S.role,page=role==='candidate'?S.page:role==='recruiter'?S.rpage:role==='manager'?S.mpage:S.opage,menu=TB.navFor?TB.navFor(role,NAV[role]):NAV[role];
 const navPage=role==='recruiter'&&['job','jobs','results','reqs','rsettings'].includes(page)?'company':page,cur=menu.find(m=>m[2]===navPage)||menu[0];
 const settingsTitles={profile:'Settings · Profile',sharing:'Settings · Sharing',companies:'Settings · Companies',notifications:'Settings · Notifications',selfid:'Settings · Self-identification',agents:'Settings · Agent access',data:'Settings · Your data'};
 document.title=`Truthboard · ${(page==='settings'?settingsTitles[S.setTab]:page==='rsettings'?rsetTitle():null)||({activity:'Activity',ractivity:'Recruiter activity',company:'Admin',job:'Job',jobs:'Jobs',results:'Results',compare:'Compare',minbox:'Shared with you',mcompare:'Compare',mreqs:'Requests',reqs:'Requests',agents:'Agent access',ocompanies:'Operator · Companies',orequests:'Operator · Requests',oreqs:'Operator · Requirements',ofair:'Operator · Fairness',olog:'Operator · Audit log'})[page]||opExtra(page)?.title||cur[1]}`;
 const dot=id=>id==='activity'&&unseen()?`<span class="dot-alert" aria-label="${unseen()} new"></span>`:id==='saved'&&S.saved.length?`<span class="nav-n">${S.saved.length}</span>`:id==='company'&&S.company.status!=='approved'?`<span class="dot-alert warn" aria-label="needs attention"></span>`:'';
 const person=role==='candidate'?candName():role==='recruiter'?'Sam Rivera':role==='manager'?(managerMember()?.name||'Hiring manager'):'Taylor Brooks';
 const initials=person.split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase();
 const menuHtml=menuOpen?`<div class="menu" role="menu"><div class="menu-head"><strong>${esc(person)}</strong><span>${ROLES.find(r=>r[0]===role)[1]}${role==='recruiter'||role==='manager'?` · ${esc(S.company.name||'No company yet')}`:''}</span></div>${role==='candidate'?'<a role="menuitem" href="#/candidate/settings">Settings</a>':''}${TB.accountMenu?.(role)||''}<a role="menuitem" href="#/how-it-works">How assessment works</a><a role="menuitem" href="#/help">Help center</a><a role="menuitem" href="#/support">Help and support</a>${TB.aboutMenu?.()||'<button role="menuitem" data-act="help">About Truthboard</button>'}<hr><button role="menuitem" data-act="signout">Sign out</button></div>`:'';
 // Employer and operator workspaces are desktop only; a dedicated mobile app comes later. Candidates stay phone-friendly.
 const deskNote=role==='candidate'?'':`<section class="desk-only" role="note"><span class="mark">${icon('check')}</span><h1>Open Truthboard on a computer</h1><p>The ${ROLES.find(r=>r[0]===role)[1].toLowerCase()} workspace is made for a larger screen: side-by-side evidence, tables and settings. Use a laptop or desktop, or widen this window.</p><p class="fine">A mobile app is planned.</p><button class="btn" data-act="role" data-id="candidate">Switch to the candidate view (demo)</button></section>`;
 return deskNote+`<header class="top"><a class="brand" href="#/" aria-label="Truthboard home"><span class="mark">${icon('check')}</span>truthboard</a><nav class="nav" aria-label="Main">${navLinks(role,menu,navPage,dot)}</nav><div class="top-right"><div class="seg" role="group" aria-label="Switch workspace">${ROLES.map(([id,l])=>`<button data-act="role" data-id="${id}" class="${role===id?'active':''}" aria-pressed="${role===id}">${l}</button>`).join('')}</div><label class="role-select"><span class="sr">View as</span><select id="role-select">${ROLES.map(([id,l])=>`<option value="${id}" ${role===id?'selected':''}>${l}</option>`).join('')}</select></label>${TB.topExtras?.(role)||''}${TB.bell?.(role)||''}<div class="menu-wrap"><button class="avatar" data-act="menu" aria-haspopup="menu" aria-expanded="${menuOpen}" aria-label="Account menu">${esc(initials)}</button>${menuHtml}</div></div></header><main class="page pg-${page}${['minbox','mreqs','reqs','oreqs'].includes(page)||opExtra(page)?.fixed?' pg-review':''}" id="main" tabindex="-1">${opExtra(page)?opExtra(page).page():role==='candidate'?candidatePage():role==='recruiter'?recruiterPage():role==='manager'?managerPage():operatorPage()}</main>`;
}
function view(){
const titles={landing:'Truthboard · Read the work first',signin:'Truthboard · Sign in',onboarding:'Truthboard · Set up your profile','how-it-works':'Truthboard · How assessment works',terms:'Truthboard · Terms of service',support:'Truthboard · Help and support',privacy:'Truthboard · Privacy notice',goodbye:'Truthboard · Account deleted',invite:'Truthboard · Invitation',design:'Truthboard · Design system',employers:'Truthboard · For employers',fairness:'Truthboard · Bias audit',proof:'Truthboard · Work samples','404':'Truthboard · Page not found'};
 if(R.name==='pub')document.title=TB.pubRoutes[R.key].title;else if(R.name!=='app')document.title=titles[R.name]||'Truthboard';
 switch(R.name){
  case 'landing':return landingPage();
  case 'signin':return signinPage(R.role);
  case 'onboarding':return onboardingPage();
  case 'how-it-works':return howPage();
  case 'privacy':return privacyNoticePage();
  case 'terms':return termsPage();
  case 'support':return supportPage();
  case 'goodbye':return goodbyePage();
  case 'invite':return invitePage(R.code);
  case 'design':return designPage();
  case 'employers':return employersPage();
  case 'fairness':return fairnessPage();
  case 'proof':return proofPage(R.code);
  case 'pub':return TB.pubRoutes[R.key].page();
  case 'app':return shell();
  default:return notFoundPage();
 }
}
// Re-rendering replaces the DOM, so keep the clicked control where it was on screen and keep keyboard focus on it.
const anchorSel=el=>`[data-act="${el.dataset.act}"]${el.dataset.id?`[data-id="${el.dataset.id}"]`:''}`;
// Side panels pin to the viewport only when they fit in it; a taller pinned panel would have an unreachable bottom.
// The page title row stays in place under the top bar on wider screens. Side panels pin just below it and,
// when taller than the window, scroll on their own (see .rail.pin in styles.css).
function fitRails(){let top=84;try{const h=document.querySelector('#main>.page-head'),sticky=h&&innerWidth>720&&getComputedStyle(h).position==='sticky';top=60+(sticky?h.offsetHeight:0)+16;document.documentElement.style.setProperty('--stick-top',top+'px');}catch{}document.querySelectorAll('.rail').forEach(r=>r.classList.toggle('pin',innerWidth>1000));}
function render(){
 const focused=document.activeElement?.closest?.('#app [data-act]')===document.activeElement?anchorSel(document.activeElement):null;
 $('#app').innerHTML=view()+(TB.overlay?.()||'');persist();
 if(anchor){const el=document.querySelector(anchor.sel);if(el)window.scrollBy({top:el.getBoundingClientRect().top-anchor.top,behavior:'instant'});anchor=null;}
 if(focused)document.querySelector(focused)?.focus({preventScroll:true});
 fitRails();
}
// After choosing a profile, bring its detail into view if it scrolled away.
function showDetail(){const d=document.getElementById('review-detail')||document.querySelector('.detail');if(!d)return;const top=d.getBoundingClientRect().top;if(top<70||top>innerHeight*.6)window.scrollBy({top:top-76,behavior:'instant'});}
function focusApprovedReceipt(id){const updated=document.querySelector(`.ev[data-receipt="${id}"]`);(updated||document.querySelector('#evidence-list'))?.focus({preventScroll:true});}
const candidatePage=()=>S.page==='preview'?previewPage():S.page==='check'?checkPage():S.page==='activity'?activityPage():S.page==='settings'?settingsPage():libraryPage();
const recruiterPage=()=>S.rpage==='jobs'?jobsPage():S.rpage==='job'?jobPage():S.rpage==='results'?resultsPage():S.rpage==='compare'?comparePage():S.rpage==='reqs'?recruiterRqPage():S.rpage==='company'?companyPage():S.rpage==='rsettings'?companySettingsPage():S.rpage==='ractivity'?activityPage(true):reviewPage(S.rpage==='saved');
const operatorPage=()=>opExtra(S.opage)?opExtra(S.opage).page():S.opage==='olog'?opLogPage():S.opage==='oreqs'?ownQueuePage():S.opage==='ofair'&&typeof fairnessOpPage==='function'?fairnessOpPage():S.opage==='orequests'?requestQueuePage():opPage();

/* ---------- candidate ---------- */
function libraryPage(){
 const a=approved().length,todo=S.receipts.filter(r=>r.state==='suggested'),next=todo[0];
 if(!S.receipts.length)return `${head('Your evidence','Build a profile from work you’re proud to share.')}${inviteBanner()}${firstRunPanel()}`;
 const sub=!prefsReady()?'Not visible to recruiters yet. Confirm your sharing choices.':a?`${plural(a,'sample')} shared with recruiters${todo.length?`, ${todo.length} waiting for you`:''}.`:'Nothing is shared yet. Approve a sample to get started.';
 const list=S.receipts.filter(r=>(S.filter==='all'||r.state===S.filter)&&`${r.title} ${r.host} ${r.text}`.toLowerCase().includes(S.query.toLowerCase())).sort((x,y)=>new Date(y.date)-new Date(x.date));
 return `${head('Your evidence',sub,btn('Preview as recruiter','nav',{id:'preview',icon:'eye'})+btn('Add evidence','add',{class:'primary',icon:'plus'}))}
 <div class="split"><section aria-label="Evidence">
  ${inviteBanner()}${firstRunBanner()}${next?`<div class="next"><div><strong>${esc(next.title)}</strong><span>is ready for your review. Check the excerpt, then approve it for recruiters.</span></div>${btn('Review','review',{id:next.id,class:'primary'})}</div>`:''}
  <div class="filters"><div class="tabs" role="group" aria-label="Evidence status">${[['all','All',S.receipts.length],['suggested','Needs review',todo.length],['approved','Shared',a]].map(([id,l,n])=>`<button class="${S.filter===id?'active':''}" data-act="filter" data-id="${id}" aria-pressed="${S.filter===id}">${l}<i>${n}</i></button>`).join('')}</div>${S.receipts.length>5?`<label class="search">${icon('search')}<input id="evidence-search" aria-label="Search your evidence" placeholder="Search" value="${esc(S.query)}"></label>`:''}</div>
  <div id="evidence-list" class="evidence-list" tabindex="-1">${list.map(receiptCard).join('')||empty('Nothing here.','Try another tab, or add a sample of your work.',btn('Add evidence','add',{class:'primary',icon:'plus'}))}</div>
  <p class="fine center">Only evidence you approve is shared. Up to ${CAP} samples. Several samples from one channel count as one source.</p>
 </section><aside class="rail">${libraryRail()}</aside></div>`;
}
function libraryRail(){
 const steps=[['Confirm your sharing choices',prefsReady(),'privacy','Open'],['Approve a sample',approved().length>0,S.receipts.some(r=>r.state==='suggested')?'review-next':'add','Start'],['Preview what recruiters see',S.previewed,'preview','Preview']];
 const open=steps.findIndex(s=>!s[1]);
 const checklist=open>=0?`<div class="rail-block"><h3>Getting set up</h3><ol class="steps">${steps.map(([t,done,act,cta],i)=>`<li class="${done?'done':i===open?'now':''}"><span class="tick">${done?icon('check'):''}</span><span>${t}</span>${i===open?`<button class="link" data-act="${act==='privacy'||act==='preview'?'nav':act}" data-id="${act==='privacy'||act==='preview'?act:''}">${cta}</button>`:''}</li>`).join('')}</ol></div>`:'';
 return `${checklist}<div class="rail-block"><h3>${prefsReady()?'Anonymous until you’re revealed':'Not visible yet'}</h3><p>${prefsReady()?'Recruiters read your approved work first. Your name, profile and source links stay hidden until one of them reveals you, and you see exactly who and when.':'Confirm your sharing choices and recruiters can see the evidence you approve.'}</p><ul class="ticks"><li>${icon('check')}You approve every excerpt</li><li>${icon('check')}Withdraw a sample at any time</li><li>${icon('check')}Every reveal is logged for you</li></ul><a class="link" href="#/candidate/settings/sharing">Sharing choices</a></div>${typeof sourcesRail==='function'?sourcesRail():''}<button class="tipbtn" data-act="example">${icon('info')}<span>What makes strong evidence</span></button>`;
}
function receiptCard(r){
 const tone=statusTone[r.state]||'';
 let actions='';
 if(r.state==='approved')actions=btn('Edit','edit',{id:r.id,class:'ghost small'})+btn('Withdraw','withdraw',{id:r.id,class:'ghost small'});
 else if(r.state==='suggested')actions=btn('Review and approve','review',{id:r.id,class:'primary small'});
 else if(r.state==='blocked')actions=btn('Link channel','resolve',{id:r.id,class:'primary small'});
 else if(r.state==='pending')actions=btn('Cancel','archive',{id:r.id,class:'ghost small'});
 else if(['withdrawn','rejected'].includes(r.state))actions=reviewable(r)?btn('Review again','review',{id:r.id,class:'small'}):r.id==='r4'?btn('Link channel','resolve',{id:r.id,class:'small'}):'';
 const body=r.state==='blocked'?`<p class="callout">This sample is waiting for its channel to be linked to your account.</p>`:r.state==='pending'?`<p class="callout live"><span class="spin"></span>Reading your ${r.doc?'document':'link'}. This usually takes a moment.</p>`:!r.text?'':`<blockquote class="excerpt">${masked(r.text)}</blockquote>`;
 return `<article class="ev ${tone}" data-receipt="${esc(r.id)}" tabindex="-1"><div class="ev-head"><span class="src ${sourceClass(r)}">${sourceIcon(r)}</span><div class="ev-title"><h3>${esc(r.title)}</h3><p>${esc(r.host)} · ${esc(r.date)}${r.state==='approved'?` · v${r.ver}`:''}</p></div>${badge(statusNames[r.state],tone)}</div>${body}${typeof docLine==='function'?docLine(r):''}${notesLine(r)}<div class="ev-foot"><div class="tags">${sourceTags(r).map(t=>`<span>${t}</span>`).join('')}</div><div class="row">${notesBtn(r)}${typeof verButton==='function'?verButton(r):''}${actions}</div></div></article>`;
}
function excerptCard(r){return `<article class="ev public"><div class="ev-head"><span class="src ${sourceClass(r)}">${sourceIcon(r)}</span><div class="ev-title"><h3>${esc(r.title)}</h3><p>${esc(r.kind)} · ${esc(r.date)} · ${esc(r.at)}</p></div></div><blockquote class="excerpt">${masked(r.text)}</blockquote>${!r.scoreReady?'<p class="fine">Updated excerpt · assessment pending</p>':''}${workNotes(r)}</article>`;}
function previewPage(){
 const c=ownCandidate(),t=S.prevTab;
 const pc=previewConfig(),rated=cfgRatings(pc);
 const tabs=[['overview','Overview'],['scores',rated?'My scores':'By requirement'],['evidence','Evidence',c.n]];
 const body=t==='evidence'?c.rows.map(excerptCard).join(''):reeval(c)?reevalNote:t==='scores'?criteria(c,true):(rated?'':ratingsOffMine(pc))+summary(c,false,pc);
 return `${head('What recruiters see','Your approved work, exactly as recruiters see it.',btn('Back to evidence','nav',{id:'library',icon:'back'}))}<div class="split"><section class="profile">${profileHeader(c,true,previewConfig())}${c.n?`<div class="tabs line" role="group" aria-label="Preview">${tabs.map(([id,l,n])=>`<button class="${t===id?'active':''}" data-act="prev-tab" data-id="${id}" aria-pressed="${t===id}">${l}${n!==undefined?`<i>${n}</i>`:''}</button>`).join('')}</div>${body}`:empty('Nothing is shared yet.','Approve work and confirm your sharing choices to make it visible to recruiters.',btn('Review evidence','nav',{id:'library',class:'primary'}))}</section><aside class="rail"><div class="rail-block"><h3>Stays private</h3><ul class="ticks lock">${['Your name and photo','Your LinkedIn profile','Channel names and source links','Names removed from excerpts'].map(t=>`<li>${icon('lock')}${t}</li>`).join('')}</ul><p class="fine">Your identity stays hidden until a recruiter reveals it. The work itself may still be recognizable.</p></div><div class="rail-block"><h3>When a recruiter reveals you</h3><p>They see your name and profile link for that job. You receive a notice with who revealed you and when.</p><a class="link" href="#/candidate/activity">Open activity</a></div><div class="rail-block"><h3>Disagree with an assessment?</h3><p>${rated?'Request a human review or correction from any requirement under My scores.':'Request a human review or a correction.'}</p>${btn('Request a review','request',{class:'small'})}</div>${proofRail()}</aside></div>`;
}
function activityPage(recruiter=false){
 const allLogs=recruiter?S.activity.filter(a=>['reveal','decision','follow-up','status-update','ats','share','feedback','ai-alt-emp','human-rating','reminder'].includes(a.type)):candLogs(),logs=!recruiter&&typeof candActFilter==='function'?candActFilter(allLogs):allLogs;
 const followups=recruiter?allJobs().flatMap(j=>Object.entries(j.decisions||{}).filter(([,d])=>['contact','hold'].includes(d.choice)&&!d.followUpDone).map(([id,d])=>({jobId:j.id,jobTitle:j.jobTitle,id,dueAt:d.dueAt,choice:d.choice}))):[];
 const queue=recruiter&&typeof followQueue==='function'?followQueue(followups):recruiter?`<section class="sheet follow-up-queue"><h2>Follow-ups</h2>${followups.length?followups.map(x=>`<div class="co-row"><div><strong>Candidate #${esc(x.id)} · ${x.choice==='hold'?'Hold':'Contact'}</strong><span>${esc(x.jobTitle)} · ${x.dueAt?`Due ${new Date(x.dueAt+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}`:'No date set'}</span></div><button class="btn small" data-act="followup-complete" data-id="${esc(x.id)}" data-job="${esc(x.jobId)}">Complete</button></div>`).join(''):'<p class="fine">No follow-ups waiting.</p>'}</section>`:'';
 return `${head(recruiter?'Review activity':'Activity',recruiter?'Profile reveals and the decisions you recorded.':'Changes to your evidence and reveals of your profile.')}${queue}${recruiter&&typeof altQueue==='function'?altQueue():''}${recruiter&&typeof remindersQueue==='function'?remindersQueue():''}${recruiter?'':applicationStatusSection()}${!recruiter&&typeof candActTabs==='function'&&allLogs.length?candActTabs(allLogs):''}<div class="timeline">${logs.length?logs.map(a=>`<article class="tl ${a.type}"><span class="tl-ico">${icon(a.type==='reveal'?'eye':a.type==='decision'?'check':a.type==='access-ended'?'lock':a.type==='status-update'?'info':a.type==='view'?'search':a.type==='ats'?'arrow':'file')}</span><div><h3>${esc(a.text)}</h3><p>${a.type==='reveal'?`Sam Rivera · ${esc(a.co||S.company.name)} · ${esc(a.job||S.jobTitle)}`:a.note?esc(a.note):recruiter?'Recruiter workspace':'Your Truthboard profile'}</p>${!recruiter&&typeof candNoticeExtra==='function'?candNoticeExtra(a):''}${a.type==='reveal'&&a.cid==='4821'&&!recruiter?`<details><summary>Evidence they saw</summary><div class="stack">${(a.snapshot?.rows||[]).map(excerptCard).join('')||'<p class="fine">No approved work was shared at that time.</p>'}</div></details>`:''}</div><time datetime="${a.at}">${prettyTime(a.at)}</time></article>`).join(''):empty(recruiter?'No review activity yet.':'Nothing yet.',recruiter?'Reveal a profile or record a decision and it appears here.':'Changes to your evidence and profile reveals are recorded here.',btn(recruiter?'Start reviewing':'Go to evidence','nav',{id:recruiter?'review':'library',class:'primary'}))}</div>`;
}

/* ---------- recruiter ---------- */
function reviewGate(){
 const c=S.company,t={none:['Set up your company first','Candidate evidence is available to approved companies. Create your company and verify its domain to begin.'],unverified:['Verify your company next',typeof instSingle==='function'&&instSingle()?'Candidate evidence unlocks once your domain is verified.':'Candidate evidence unlocks after your domain is verified and an operator approves your company.'],unreviewed:['Your company is in review','An operator checks new companies before the first reveal. You can keep drafting your job in the meantime.'],'needs-info':['The reviewer needs more information','Reply on your company page to continue.'],rejected:['Your company wasn’t approved','See the reviewer’s note on your company page.'],suspended:['Your company is suspended','Candidate evidence and reveals are paused. See your company page.']}[c.status];
 if(t)return {title:t[0],desc:t[1],cta:btn('Open company','nav',{id:'company',class:'primary'})};
 if(S.closed)return {title:'This job is closed',desc:'Candidates aren’t shown for a closed job, and every reveal made for it has ended. Reopen it as a draft and publish to start again.',cta:btn('Open jobs','nav',{id:'jobs',class:'primary'})};
 if(!S.pub)return {title:'Publish your job to see evidence',desc:'Candidates are read against a published job. Drafts show no candidate data.',cta:btn('Open job','nav',{id:'job',class:'primary'})};
 return null;
}
function reviewPage(saved=false){
 const gate=reviewGate();
 if(gate)return `${head(saved?'Saved profiles':'Review the work','Read the evidence first. Reveal only when you’re ready.')}<div class="gate">${icon('lock')}<h2>${gate.title}</h2><p>${gate.desc}</p>${gate.cta}</div>`;
 const cfg=reviewConfig(),all=allCandidates(),enough=all.filter(c=>c.n>=cfg.min).length;
 const list=visibleList(saved),grid=S.view==='grid';
 if(!grid&&S.sel&&!list.some(c=>c.id===S.sel)&&window.innerWidth>720)S.sel=list[0]?.id||null;
 const rated=cfgRatings(cfg),activeFilterCount=(rated&&S.reviewFilter!=='all'?1:0)+(typeof workFilterActive==='function'&&workFilterActive()?1:0);
 const filters=`<div class="review-control-wrap"><button class="icon-btn review-filter-button ${reviewControlsOpen?'active':''}" data-act="review-controls" aria-label="Filters" aria-expanded="${reviewControlsOpen}">${icon('filter')}${activeFilterCount?`<i>${activeFilterCount}</i>`:''}</button>${reviewControlsOpen?`<div class="review-control-popover">${rated?`<strong>Evidence coverage</strong><div class="tabs" role="group" aria-label="Evidence coverage">${[['all','All',all.length],['enough','Enough evidence',enough],['thin','Not enough evidence yet',all.length-enough]].map(([id,l,n])=>`<button class="${S.reviewFilter===id?'active':''}" data-act="review-filter" data-id="${id}" aria-pressed="${S.reviewFilter===id}">${l}<i>${n}</i></button>`).join('')}</div>`:''}${typeof workFilterBlock==='function'?workFilterBlock():''}</div>`:''}</div>`;
 const controls=`${rated||typeof workFilterBlock==='function'?filters:''}<button class="icon-btn review-view-button" data-act="review-view-toggle" data-id="${S.view==='list'?'grid':'list'}" aria-label="Switch to ${S.view==='list'?'grid':'list'} view" aria-pressed="${S.view==='grid'}" title="Switch to ${S.view==='list'?'grid':'list'} view">${icon(S.view==='list'?'grid':'list')}</button>`;
 const candidateSearch=`<label class="search candidate-search" role="search">${icon('search')}<input id="candidate-search" aria-label="Search by candidate ID" placeholder="Find an ID" value="${esc(S.candidateQuery)}"></label>`;
 return `${head(saved?'Saved profiles':'Review the work',saved?'Profiles you set aside. Saving never reveals anyone.':'Read the evidence first. Reveal only when you’re ready.',candidateSearch+controls)}
 <div class="jobbar"><span class="src">${icon('briefcase')}</span><div><div class="job-title-line">${jobPicker()}<button class="icon-btn job-edit" data-act="nav" data-id="job" aria-label="Edit job" title="Edit job">${icon('edit')}</button></div><span>${esc(S.company.name)} · ${locationLabel(cfg.loc,cfg.city)}</span></div>${badge(S.pub?(S.dirty?'Published · unpublished edits':'Published'):'Draft',S.pub?'ok':'')}<span class="grow"></span>${S.pub&&!S.closed?btn('Invite applicants','invite-applicants',{class:'small ghost',icon:'plus'}):''}</div>
 ${revealLimitNotice()}${askBanner()}<div class="review-spacer" aria-hidden="true"></div>
 ${rated?'':ratingsOffNote(cfg)}
 ${grid?gridView(saved):`<div class="review ${S.sel?'has-sel':''}"><section id="candidate-list" class="cands" aria-label="Candidates">${candidateRows(saved)}</section><section class="detail" id="review-detail" aria-label="Selected candidate">${S.sel&&candidateById(S.sel)?candidateDetail(candidateById(S.sel)):empty('Pick a profile.','Open one to read its approved evidence and the reasoning behind each assessment.')}</section></div>`}`;
}
// Candidates down the side, the job's requirements across the top, each cell a rating with its confidence. No combined number, no sorting by score.
function gridCell(c,d){
 const a=assess(c,d),s=a.state==='scored'?a.score:null,conf=a.conf;
 if(a.state==='unassessed')return `<span class="gap unassessed">${NOT_ASSESSED}</span>`;
 if(s===null)return `<span class="gap">No evidence</span>`;
 return `<span class="pips" aria-hidden="true">${[1,2,3,4].map(n=>`<i class="${s>=n?'on':''}"></i>`).join('')}</span><b>${s}/4</b><span class="conf ${conf.toLowerCase()}">${conf} confidence</span>`;
}
function gridView(saved){
 const list=visibleList(saved);
 if(!list.length)return empty(saved?'No saved profiles.':'No matches.',saved?'Open a profile and choose Save.':'Try another ID or coverage tab.');
 const cfg=reviewConfig(),rated=cfgRatings(cfg);
 // Ratings off for the job: one ungrouped body in the neutral order, each cell the cited excerpt. A candidate who asked
 // to be considered without AI ratings keeps their place and gets the same excerpt cells (showRatings).
 const groups=rated?[['Enough evidence',list.filter(c=>c.n>=cfg.min),''],['Not enough evidence yet',list.filter(c=>c.n<cfg.min),`Fewer than ${cfg.min} approved samples. This describes how much evidence exists, not the person.`]].filter(g=>g[1].length):[[null,list,'']];
 const row=c=>{const p=reeval(c),on=showRatings(c,cfg);return `<tr><th scope="row"><button class="grid-open" data-act="grid-open" data-id="${c.id}"><strong>#${c.id}</strong><span>${plural(c.n,'sample')} · ${plural(c.src,'source')}</span></button>${S.revealed[c.id]?badge('Revealed','ok'):''}</th>${p?`<td class="reeval-cell" colspan="${reqsOf(cfg).length}"><span class="spin"></span>${on?'Being re-evaluated. Scores return shortly.':'Being updated after a change.'}</td>`:reqsOf(cfg).map(d=>`<td data-label="${esc(d.n)}">${on?gridCell(c,d):evidenceCell(c,d)}</td>`).join('')}</tr>`;};
 return `<div class="grid-wrap"><table class="grid-t ${rated?'':'ev-grid'}"><caption class="sr">Evidence by requirement. Candidates are in a neutral order, not ranked.</caption><thead><tr><th scope="col">Candidate</th>${reqsOf(cfg).map((d,i)=>`<th scope="col"><span>${esc(d.n)}</span>${rated?`<small>${weightsOf(cfg)[i]}% of this job</small>`:''}</th>`).join('')}</tr></thead>${groups.map(([t,rows,note])=>`<tbody>${t?`<tr class="grp"><th colspan="${reqsOf(cfg).length+1}" scope="colgroup"><span>${t}</span><i>${rows.length}</i>${note?`<small>${note}</small>`:''}</th></tr>`:''}${rows.map(row).join('')}</tbody>`).join('')}</table></div>`;
}
const meter=(scores,cls='')=>`<span class="cov ${cls}" aria-hidden="true">${scores.map(v=>`<i class="${v!==null?'on':''}"></i>`).join('')}</span>`;
function candidateRows(saved=false){
 const list=visibleList(saved);
 if(!list.length)return empty(saved?'No saved profiles.':'No matches.',saved?'Open a profile and choose Save.':'Try another tab or adjust your search.');
 const cfg=reviewConfig();
 // Ratings for a candidate show only where showRatings allows: the job's state has them on and the candidate didn't ask
 // to be considered without them. Otherwise the card points to the evidence by requirement.
 return `${typeof compareStrip==='function'?compareStrip():''}${typeof bulkBar==='function'?bulkBar(list):''}<ul class="cand-list">${list.map(c=>{const p=reeval(c),rated=showRatings(c,cfg);const cmp=typeof cmpCardToggle==='function'?cmpCardToggle(c.id):'';return `<li class="${cmp?'has-cmp':''}">${typeof bulkPick==='function'?bulkPick(c.id):''}<button class="cand ${c.id===S.sel?'active':''}" data-act="select" data-id="${c.id}" aria-pressed="${c.id===S.sel}"><span class="row between"><strong>#${c.id}</strong>${typeof evChangedTag==='function'?evChangedTag(c.id):''}<span class="row">${invitedTagIds().includes(c.id)?badge('Invited'):''}${S.revealed[c.id]?badge('Revealed','ok'):S.saved.includes(c.id)?icon('bookmark'):''}</span></span><span>${rated?(p?'Being re-evaluated after a change.':esc(c.sum)):p?'Being updated after a change.':cfgRatings(cfg)?esc(aiCardText(c)):typeof evCoverageLine==='function'?esc(evCoverageLine(c,cfg)):'Open to read the evidence by requirement.'}</span><span class="cand-foot">${rated?`${p?meter(reqsOf(cfg).map(()=>null)):meterFor(c,cfg)}<span>${p?'Re-evaluating':supportLine(c,cfg)} · ${plural(c.n,'sample')}</span>${c.n<cfg.min?badge('Not enough evidence yet','warn'):''}`:`<span>${evidenceCountLine(c)}</span>`}</span></button>${cmp}</li>`;}).join('')}</ul><p class="fine center keys">J and K move between profiles</p>`;
}
function profileHeader(c,concealed=true,cfg=reviewConfig()){
 const names={'4821':candName(),'3307':'Alex Morgan','5590':'Priya Desai','1193':'Taylor Reed','2048':'Devon Lee'};
 return `<header class="profile-head"><div><h2>Candidate #${c.id}</h2><p class="ident ${concealed?'':'open'}">${concealed?`${bar('wide')}<span class="fine">Identity hidden</span>`:`<strong>${esc(names[c.id]||'Avery Brooks')}</strong>`}</p></div><div class="ph-meta">${meterFor(c,cfg,'big')}<span>${plural(c.n,'approved sample')} · ${plural(c.src,'source')}</span></div></header>`;
}
function summary(c,recruiterDetail=false,cfg=reviewConfig()){
 // Ratings off for this candidate on this job (the state's, or the candidate's request): no written assessment and no
 // snapshot of ratings. The evidence itself, by requirement.
 if(!showRatings(c,cfg))return `${recruiterDetail?ratingsOffReason(cfg):''}<h3 class="sec">Evidence by requirement</h3>${evidenceByReq(c,cfg)}`;
 const requirementSnapshot=recruiterDetail?`<section class="req-snapshot" aria-label="Requirement snapshot"><div class="row between"><h3 class="sec">Requirement snapshot</h3>${btn('Review details','detail-tab',{id:'criteria',class:'small'})}</div><p class="fine">Each requirement is assessed separately. Open Requirements to inspect the cited excerpt and what could strengthen the evidence.</p>${jobRows(c,reviewConfig()).map(row=>{const {d,score,v,conf,na}=row;return `<div class="req-snapshot-row"><div><strong>${esc(d.n)}</strong><p>${esc(na?naNote:v?.[0]||'No approved evidence supports this requirement yet.')}</p></div><div class="req-snapshot-score ${na?'na':''}"><b>${scoreText(row,'/')}</b>${score!==null&&conf?`<span class="conf ${conf.toLowerCase()}">${conf} confidence</span>`:''}</div></div>`;}).join('')}</section>`:'';
 return `<h3 class="sec">What the work shows ${badge('Evidence assessment')}</h3><p class="lede">${esc(c.sum)}</p><div class="cols"><div><h4>Supported by the evidence</h4>${(c.sup.length?c.sup:['Nothing supported yet.']).map(t=>`<div class="pt">${icon('check')}<span>${esc(t)}</span></div>`).join('')}</div><div><h4>Keep in mind</h4>${c.gap.map(t=>`<div class="pt mute">${icon('minus')}<span>${esc(t)}</span></div>`).join('')}</div></div>${requirementSnapshot}`;
}
function candidateDetail(c){
 const revealed=S.revealed[c.id],list=visibleList(),rated=showRatings(c,reviewConfig());
 const tabs=[['overview','Overview'],['criteria','Requirements'],['sources','Evidence',c.n],['questions','Questions to ask'],['comments','Comments',commentCount(c)],...interviewTabs(c),...(typeof historyTabs==='function'?historyTabs(c):[])];
 return `<button class="link back" data-act="back-list">${icon('back')}All profiles</button><article class="profile ${revealed?'is-revealed':''}">${profileHeader(c,!revealed)}${typeof altCallout==='function'?altCallout(c):''}${typeof detailWatch==='function'?detailWatch(c):''}${revealed?`<p class="callout ok">${icon('eye')}<span>Revealed ${prettyTime(revealed.at)}. ${c.id==='4821'?`Profile: ${esc(S.li)}${uxValidUrl(S.portfolio)?`<br>Portfolio: <a class="link" href="${esc(S.portfolio)}" target="_blank" rel="noopener noreferrer">${esc(S.portfolio)}</a>`:''}${S.profile.bio?`<br>${esc(S.profile.bio)}`:''}`:'Identity revealed.'}</span></p>${nextStepPanel(c)}`:askCallout(c)+secondOkCallout(c)}${rated&&c.n<reviewConfig().min?`<p class="callout warn">${icon('info')}<span>Not enough evidence yet: fewer than ${reviewConfig().min} approved samples. This describes how much evidence exists, not the person’s qualifications.</span></p>`:''}<div class="tabs line" role="group" aria-label="Candidate detail">${tabs.map(([id,l,n])=>`<button class="${S.detailTab===id?'active':''}" data-act="detail-tab" data-id="${id}" aria-pressed="${S.detailTab===id}">${l}${n!==undefined?`<i>${n}</i>`:''}</button>`).join('')}</div>${S.detailTab==='sources'?sources(c):S.detailTab==='questions'?questionsTab(c):S.detailTab==='comments'?recruiterCommentsTab(c):S.detailTab==='interviews'?interviewsTab(c):S.detailTab==='history'&&typeof historyTab==='function'?historyTab(c):reeval(c)?reevalNote:S.detailTab==='criteria'?criteria(c):summary(c,true)}<p class="fine ruled">${rated?'Assessments describe the evidence, never the person. There is no overall score and no automatic decision.':'There is no automatic decision. People make every decision.'}</p><div class="actionbar">${revealed?'':btn('Interested','reveal',{id:c.id,class:'primary',icon:'eye',disabled:!canReveal()||!!revealWaiting(c.id)})}${btn(S.saved.includes(c.id)?'Saved':'Save','save',{id:c.id,icon:'bookmark'})}${shareButton(c)}${compareButton(c)}<span class="grow"></span><span class="fine hint">${revealed?'Reveal logged in activity':S.company.status!=='approved'?'Company review required':revealLimitReached()?'Today’s safety limit reached':'The candidate is notified'}</span>${list.length>1?btn('Next profile','next',{id:c.id,icon:'arrow',class:'ghost'}):''}</div></article>`;
}
function criteria(c,mine=false){
 const cfg=mine?previewConfig():reviewConfig();
 const ownNoteFor=d=>typeof isCore==='function'&&!isCore(d)?`<span class="req-own-note">${mine?'Added by the employer for this role':`Your company’s requirement · ${esc(ownLabel(d))}`}</span>`:'';
 // The candidate's own view follows the job's state only; a request changes what the employer sees, not this.
 // Team ratings (humanratings.js) are employer-only: never on the candidate's own view.
 const hr=d=>!mine&&typeof hrPanel==='function'?hrPanel(c,cfg,d,S.jobId):'';
 if(!(mine?cfgRatings(cfg):showRatings(c,cfg)))return `${mine?previewJobPicker()+ratingsOffMine(cfg):ratingsOffReason(cfg)}${evidenceByReq(c,cfg,d=>ownNoteFor(d)+hr(d))}`;
 return `${mine?previewJobPicker():''}<p class="fine">${mine?`These are the assessments recruiters see for ${esc(cfg.jobTitle||'this job')}. Each shows the evidence behind it and what would raise it.`:'Each rating includes its rationale, confidence level, and supporting excerpt.'}</p>${jobRows(c,cfg).map(row=>{const {d,score,v,conf,na,w}=row;if(!mine&&typeof hrAiHidden==='function'&&hrAiHidden(c,cfg,d,S.jobId))return hrGatedRow(c,cfg,d,S.jobId,ownNoteFor(d));return `<div class="req ${na?'is-na':''}"><div class="req-top"><div><h4>${esc(d.n)}</h4>${typeof isCore==='function'&&!isCore(d)?`<span class="req-own-note">${mine?'Added by the employer for this role':`Your company’s requirement · ${esc(ownLabel(d))}`}</span>`:''}${d.desc?`<p class="req-what">${esc(d.desc)}</p>`:''}<p>${esc(na?naNote:v?.[0]||'No approved evidence for this requirement.')}</p></div><div class="score"><b>${scoreText(row)}</b>${na?'':`<span class="pips" aria-label="${esc(d.n)}: ${score===null?'no evidence':score+' of 4'}">${[1,2,3,4].map(n=>`<i class="${score!==null&&score>=n?'on':''}"></i>`).join('')}</span>`}<small>${conf?`<span class="conf ${conf.toLowerCase()}">${conf} confidence</span> · `:''}${w}% emphasis</small></div></div>${na?'':`<details><summary>See the evidence</summary>${v?.[2]?`<blockquote class="excerpt">${masked(v[2])}</blockquote><p class="fine">${esc(v[1])}</p>`:'<p class="fine">No supporting excerpt is approved.</p>'}<p class="fine">To strengthen this: ${esc(v?.[3]||'Add a work sample that directly addresses this requirement.')}</p></details>`}${mine?`<div class="req-act">${btn('Ask for a review','request',{id:d.n,class:'ghost small'})}</div>`:hr(d)}</div>`;}).join('')}`;
}
function sources(c){
 if(c.id==='4821'&&S.revealed[c.id])return `<p class="fine">Source links are visible because this profile has been revealed.</p>${c.rows.map(r=>`<section class="group"><div class="row between"><h4>${esc(r.title)}</h4>${badge(r.kind)}</div><p>${esc(r.host)} · ${esc(r.date)}</p>${r.url?`<a class="link" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Open source ${icon('arrow')}</a>`:''}<blockquote class="excerpt">${masked(r.text)}</blockquote>${workNotes(r)}</section>`).join('')}`;
 if(c.id==='4821')return `<p class="fine">Exactly the versions approved in the candidate’s workspace. Source names and links stay hidden until reveal.</p>${c.rows.map(r=>excerptCard({...r,host:'Source hidden'})).join('')}`;
 return `<p class="fine">Several samples from one source show depth, not independent confirmation.</p>${(c.groups||[]).map((g,idx)=>`<section class="group"><div class="row between"><h4>${g.kind} source ${idx+1}</h4>${badge(plural(g.items.length,'sample'))}</div>${g.pattern?`<p>${esc(g.pattern)}</p>`:''}${g.items.map(x=>`<details><summary>${esc(x.t)}${x.d?` <small>${fmtD(x.d)}</small>`:''}</summary><blockquote class="excerpt">${x.bad?'Source unavailable: '+esc(x.bad):masked(x.q||x.s||'No readable excerpt.')}</blockquote>${fixtureNotes(c.id,x)}</details>`).join('')}</section>`).join('')}`;
}

/* ---------- job ---------- */
function jobFindings(){const rows=[];const age=S.desc.match(/\b(young and energetic|digital native|young)\b/i);if(age)rows.push({id:'age',required:true,title:'Describe the work, not the person',text:'Replace age-related wording with the skills the role needs.',from:age[0],to:'collaborative'});const hype=S.desc.match(/\b(rockstar|ninja|guru)\b/i);if(hype)rows.push({id:'hype',title:'Make the role concrete',text:'A clear role description is more useful than a label.',from:hype[0],to:'skilled'});const hasPayRange=/\$[\d,]+\s*(?:to|–|- )\s*\$[\d,]+/.test(S.desc)||(Number(S.payMin)>0&&Number(S.payMax)>=Number(S.payMin));const partialPay=(String(S.payMin).trim()!==''||String(S.payMax).trim()!=='')&&!hasPayRange;if(partialPay)rows.push({id:'pay-range',required:true,title:'Check the pay range',text:'Enter both a minimum and maximum, with the maximum at least as high as the minimum.'});else if(!hasPayRange)rows.push({id:'pay',required:S.loc!=='TX',title:'Add a concrete pay range',text:'Give candidates a real compensation range. Placeholder amounts do not count.'});if(!Number.isInteger(Number(S.openings))||Number(S.openings)<1)rows.push({id:'openings',required:true,title:'Set the number of openings',text:'Enter a whole number of one or more openings.'});if(!/\b(video|repo|walkthrough|write-up|portfolio)\b/i.test(S.desc))rows.push({id:'proof',title:'Say what evidence helps',text:'Invite a sample of work that reflects the responsibilities.',to:'Show us a video, repo or write-up of AI used in real support work.'});if(S.desc.trim().split(/\s+/).length<40)rows.push({id:'length',required:true,title:'Describe the work in more detail',text:'Use at least 40 words so candidates understand the scope and expected outcomes.'});return [...rows,...reqFindings(),...ownFindings(),...(typeof enhFindings==='function'?enhFindings():[])];}
// Each requirement has its own emphasis bounds (reqBounds); the job's emphasis totals 100%.
const weightsValid=()=>reqWeightsValid(S);
// Any state can publish (owner decision 2026-12-13). Only the AI ratings depend on the location (ratingsOn in data.js).
const canPublish=()=>!S.closed&&S.company.verified&&weightsValid()&&!jobFindings().some(f=>f.required)&&ownReady();
const live=()=>S.pub&&!S.dirty;
function jobPage(){
 const ro=S.closed?'disabled':'';
 const locations=Object.entries(LOCS).sort((a,b)=>locationOptionLabel(a[0],a[1]).localeCompare(locationOptionLabel(b[0],b[1])));
 return `${head('Job',S.closed?'Closed. Candidates aren’t shown and reveal access ended.':live()?'Published. Changes go live when you update the posting.':S.pub?'You have edits that aren’t published yet.':'Write a clear brief. Checks update as you type.',(S.pub||S.closed?resultsButton(S.jobId,''):'')+(typeof jobCopyActions==='function'?jobCopyActions():''))}<div class="split job"><section class="stack">${typeof jobLinksStrip==='function'?jobLinksStrip(S.jobId):''}<div class="sheet"><label class="field"><span>Job title</span><input class="input" id="job-title" value="${esc(S.jobTitle)}" maxlength="120" ${ro}></label><label class="field"><span>Location</span><select id="job-location" ${ro}>${locations.map(([k,l])=>`<option value="${k}" ${S.loc===k?'selected':''}>${locationOptionLabel(k,l)}${LOCS[k].ratings?' · AI ratings on':''}</option>`).join('')}</select></label><label class="field"><span>City <em>(optional)</em></span><input class="input" id="job-city" value="${esc(S.city)}" maxlength="80" placeholder="e.g. Austin" ${ro}></label><p class="fine job-ratings">AI ratings: ${ratingsOn(S.loc)?'on':'off'}</p><div class="job-details-grid"><label class="field"><span>Employment type</span><select id="job-employment-type" ${ro}>${['Full-time','Part-time','Contract','Temporary','Internship','Other'].map(x=>`<option ${S.employmentType===x?'selected':''}>${x}</option>`).join('')}</select></label><label class="field"><span>Work arrangement</span><select id="job-work-mode" ${ro}>${['On-site','Hybrid','Remote'].map(x=>`<option ${S.workMode===x?'selected':''}>${x}</option>`).join('')}</select></label><div class="field"><span>Pay range <em>(optional)</em></span><div class="pay-range"><label><span class="sr">Minimum pay in dollars</span><input class="input" id="job-pay-min" type="number" min="0" step="1" placeholder="Minimum" value="${esc(S.payMin)}" ${ro}></label><span>to</span><label><span class="sr">Maximum pay in dollars</span><input class="input" id="job-pay-max" type="number" min="0" step="1" placeholder="Maximum" value="${esc(S.payMax)}" ${ro}></label></div></div><label class="field"><span>Pay period</span><select id="job-pay-period" ${ro}>${[['year','Per year'],['hour','Per hour']].map(([v,l])=>`<option value="${v}" ${S.payPeriod===v?'selected':''}>${l}</option>`).join('')}</select></label><label class="field"><span>Number of openings</span><input class="input" id="job-openings" type="number" min="1" step="1" value="${esc(S.openings)}" ${ro}></label>${typeof postingFields==='function'?postingFields(ro):''}${typeof applyLinkField==='function'?applyLinkField(ro):''}</div><label class="field"><span>Description</span><textarea id="job-description" rows="11" ${ro}>${esc(S.desc)}</textarea></label></div>${ratingsOn(S.loc)?`<div class="sheet"><label class="field"><span>Samples needed for “enough evidence”</span><select id="job-min" ${ro}>${[1,2,3,4].map(n=>`<option value="${n}" ${S.min===n?'selected':''}>${plural(n,'approved sample')}</option>`).join('')}</select><small>Only groups profiles. It never hides or rejects anyone.</small></label></div>`:''}${typeof jobChangesSheet==='function'?jobChangesSheet():''}${reqEditor(ro)}${typeof jobTeamSheet==='function'?jobTeamSheet(S.jobId):''}${kitEditor(ro)}${typeof postingNoticeSheet==='function'?postingNoticeSheet(S.jobId):''}${typeof jobHistorySheet==='function'?jobHistorySheet(S.jobId):''}</section><aside class="rail"><div class="rail-block"><h3>Clarity check</h3><div id="job-findings">${findingsMarkup()}</div><p class="fine">These checks help make the role clear and specific.</p></div><div class="rail-block">${S.closed?`<p class="callout">${icon('lock')}<span>Closed ${esc(S.closedAt)}. Reopen it as a draft to edit and publish again.</span></p>${btn('Reopen as draft','reopen-job',{id:S.jobId,class:'primary wide'})}`:live()?`<p class="callout ok">${icon('check')}<span>This job is published and visible to candidates.</span></p>${btn('Review candidates','nav',{id:'review',class:'primary wide',icon:'arrow'})}${btn('Close job','close-job',{id:S.jobId,class:'ghost wide'})}${inviteRail()}`:`<div id="publish-status" class="fine"></div>${publishButton()}${S.pub?btn('Review candidates','nav',{id:'review',class:'ghost wide'}):''}`}</div></aside></div>`;
}
function findingsMarkup(){
 const fs=jobFindings(),fixable=fs.filter(f=>f.to);
 return fs.length?fs.map(f=>`<div class="finding"><div class="row between"><strong>${f.title}</strong>${badge(f.required?'Required':'Suggestion',f.required?'warn':'')}</div><p>${f.text}</p>${f.from?`<p class="swap">“${esc(f.from)}” → “${esc(f.to)}”</p>`:''}${f.to?btn('Apply','fix',{id:f.id,class:'small'}):''}</div>`).join('')+(fixable.length>1?btn('Apply all suggestions','fix-all',{class:'small wide'}):''):`<p class="callout ok">${icon('check')}<span>No issues found.</span></p>`;
}
function paintJob(){
 if(!$('#job-findings'))return;
 syncLive();
 $('#job-findings').innerHTML=findingsMarkup();paintReqs();if(typeof paintJobChanges==='function')paintJobChanges();
 $('#weight-status').textContent=`Total ${S.w.reduce((a,b)=>a+b,0)}%${weightsValid()?'':' · must be 100% within each range'}`;
 $('#weight-status').className=weightsValid()?'fine':'error';
 const p=$('#publish-job');
 const actionRail=$('.job .rail .rail-block:last-child');
 if(actionRail)actionRail.innerHTML=S.closed?`<p class="callout">${icon('lock')}<span>Closed ${esc(S.closedAt)}. Reopen it as a draft to edit and publish again.</span></p>${btn('Reopen as draft','reopen-job',{id:S.jobId,class:'primary wide'})}`:live()?`<p class="callout ok">${icon('check')}<span>This job is published and visible to candidates.</span></p>${btn('Review candidates','nav',{id:'review',class:'primary wide',icon:'arrow'})}${btn('Close job','close-job',{id:S.jobId,class:'ghost wide'})}${inviteRail()}`:`<div id="publish-status" class="fine"></div>${publishButton()}${S.pub?btn('Review candidates','nav',{id:'review',class:'ghost wide'}):''}`;
 const next=$('#publish-job');if(next)next.disabled=!publishReady();
 const status=$('#publish-status');if(status)status.textContent=!S.company.verified?'Verify your company domain before publishing.':ownRailLine()||(!weightsValid()?'Adjust the requirement emphasis before publishing.':jobFindings().some(f=>f.required)?'Resolve the required items before publishing.':'Ready to publish.');
 fitRails();
}

/* ---------- modals ---------- */
function openModal(type,id){returnFocus=document.activeElement;modalState={type,id};paintModal();}
function closeModal(){modalState=null;editDraft=null;$('#modal-root').innerHTML='';document.body.classList.remove('modal-open');$('#app').inert=false;if(returnFocus?.isConnected)returnFocus.focus();}
function dialog(title,body,footer=''){return `<div class="backdrop"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" tabindex="-1"><div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button class="icon-btn" data-act="close-modal" aria-label="Close dialog">${icon('close')}</button></div>${body}${footer?`<div class="dialog-foot">${footer}</div>`:''}</section></div>`;}
const cancelBtn='<button type="button" class="btn ghost" data-act="close-modal">Cancel</button>';
function paintModal(){
 const m=modalState;if(!m)return;const r=S.receipts.find(r=>r.id===m.id);let html='';
 if(TB.modals[m.type])html=TB.modals[m.type](m,r);
 else if(m.type==='review'){
  const full=approved().length>=CAP&&r.state!=='approved';
  html=dialog('Review before sharing',`<div class="rv-meta"><span class="src ${sourceClass(r)}">${sourceIcon(r)}</span><div><strong>${esc(r.title)}</strong><small>${esc(r.host)} · ${esc(r.date)} · ${esc(r.at)}</small></div></div><blockquote class="excerpt">${masked(r.text)}</blockquote>${typeof maskHoldNote==='function'?maskHoldNote(r):''}${reviewNotesNote(r)}<p class="fine">Approving shares this exact version with recruiters. Source names and links stay hidden until a reveal. Check the title and excerpt for details that identify you.</p>${!prefsReady()?`<p class="callout warn">${icon('lock')}<span>Confirm your sharing choices first. It takes a moment, then you’ll come straight back here. ${btn('Sharing choices','prefs-first',{id:r.id,class:'small'})}</span></p>`:''}${full?`<p class="callout warn">You’ve reached ${CAP} shared samples. Withdraw one to share this.</p>`:''}`,btn('Archive','archive',{id:r.id,class:'ghost'})+btn('Edit first','edit',{id:r.id})+btn('Approve and share v'+r.ver,'approve',{id:r.id,class:'primary',disabled:!prefsReady()||full||(typeof maskHold==='function'&&!!maskHold(r))}));
 }else if(m.type==='edit')html=dialog(r.state==='approved'?'Edit your excerpt':'Edit before approving',`${editDraft?.rid===r.id?'<p class="callout">An agent proposed this wording. Nothing changes until you save.</p>':''}<p class="fine">Saving makes a new version. Its approval and assessment are cleared, and you’ll review it right after.</p><form id="edit-form"><label class="field"><span>Title</span><input class="input" name="title" value="${esc(r.title)}" required maxlength="160"></label><label class="field"><span>Excerpt</span><textarea name="excerpt" rows="6" required maxlength="2000">${esc(editDraft?.rid===r.id?editDraft.text:r.text)}</textarea><small>Use [hidden] for names that identify anyone. Leave out links and personal details.</small></label><div class="dialog-foot">${cancelBtn}<button type="submit" class="btn primary">Save and review</button></div></form>`);
 else if(m.type==='add')html=dialog('Add evidence',`<p class="fine">Add a repository, project walkthrough, or write-up that shows your work.</p>${typeof docAddOption==='function'?docAddOption():''}<form id="add-form"><label class="field"><span>Link</span><input class="input" name="url" type="url" aria-describedby="add-error" placeholder="https://github.com/you/your-project" required autofocus></label><label class="field"><span>Title <em>(optional)</em></span><input class="input" name="title" maxlength="160" placeholder="We’ll suggest one"></label><p class="fine">We’ll identify a relevant excerpt for you to review. Nothing is shared until you approve it.</p><div id="add-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Add</button></div></form>`);
 else if(m.type==='resolve'){const code='truthboard-4821-x7k2';html=dialog('Link this channel',`<p>${esc(r.title)} comes from a channel that isn’t linked to your account. Add this channel to your profile so recruiters see only that it is channel-linked before a reveal.</p><ol class="how"><li>Add this code to your channel description:<code>${code}</code></li><li>Come back and check.</li></ol><p class="fine">This links the publisher channel; it does not confirm ownership or authorship.</p>`,btn('Not now','close-modal',{class:'ghost'})+btn('Archive sample','archive',{id:r.id})+btn('Check link','verify',{id:r.id,class:'primary'}));}
 else if(m.type==='reveal')html=dialog('Interested in Candidate #'+m.id+'?',`<p>You’ll move from reading the work to seeing the person behind it.</p><ul class="ticks plain"><li>Their name and profile become visible to you.</li><li>The candidate will receive a notice with your name, company, and job.</li>${needsSecondOk()?'<li>A teammate must approve it before their identity shows.</li>':''}<li>It can’t be undone.</li></ul><p class="fine">This reveal is recorded for the job, and the candidate is notified.</p>`,btn('Keep reading','close-modal',{class:'ghost'})+btn('Interested','confirm-reveal',{id:m.id,class:'primary',icon:'eye'}));
 else if(m.type==='decision'){const d=S.decisions[m.id];html=dialog('Recruiter-only screening record',d?`<h3>${{contact:'Contact this person',hold:'Hold for now',pass:'Not moving forward'}[d.choice]}</h3><p>${esc(d.note||'No note.')}</p><p class="fine">Internal to your recruiting team. The candidate never sees it.</p><p class="fine">Sam Rivera · ${prettyTime(d.at)}</p>`:`<p class="fine">Internal to your recruiting team. The candidate never sees it. Use Contact or Hold to track follow-up; Not moving forward records your screening decision.</p><form id="decision-form"><div class="choices" role="radiogroup" aria-label="Decision">${[['contact','Contact','Track recruiter follow-up'],['hold','Hold','Revisit later'],['pass','Not moving forward','Internal record only; reason required']].map(([v,t,s],i)=>`<label class="choice"><input type="radio" name="choice" value="${v}" ${i===0?'checked':''}><span><strong>${t}</strong><small>${s}</small></span></label>`).join('')}</div><label class="field"><span>Reason or next step</span><textarea name="note" rows="3" maxlength="2000"></textarea></label><label class="field"><span>Follow-up date <em>(optional)</em></span><input class="input" type="date" name="followUpDate"></label><div id="decision-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Record decision</button></div></form>`);}

 else if(m.type==='help')html=dialog('About Truthboard',`<p>Truthboard helps candidates present approved work and helps recruiters understand the evidence behind each job requirement.</p><ul class="ticks plain"><li>Candidates control which excerpts they share.</li><li>Recruiters review evidence before identity is revealed.</li><li>Assessments describe the work; people make hiring decisions.</li><li>Reveals and recruiter decisions are recorded.</li></ul>`,btn('Done','close-modal',{class:'primary'}));
 else if(m.type==='example')html=dialog('What makes a strong sample',`<p>A strong sample connects a problem, your part in it, and something observable that changed.</p><blockquote class="excerpt">“I built a two-stage ticket router. On a labelled set of 240 tickets we compared three models and documented every failure. Here’s the evaluation code and what we changed afterward.”</blockquote><ul class="ticks plain"><li>The work is specific and inspectable.</li><li>Your contribution is clear.</li><li>Results come with a method and context.</li><li>Limits are part of the story.</li></ul>`,btn('Add evidence','add',{class:'primary',icon:'plus'}));
 $('#modal-root').innerHTML=html;document.body.classList.add('modal-open');$('#app').inert=true;requestAnimationFrame(()=>($('#modal-root [autofocus]')||$('#modal-root .dialog'))?.focus());
}

/* ---------- link processing (simulated) ---------- */
function titleFrom(u){const parts=u.pathname.split('/').filter(Boolean).slice(0,2).map(p=>decodeURIComponent(p).replace(/[-_]+/g,' '));return parts.length?parts.join(' / '):u.hostname.replace(/^www\./,'');}
function settle(){let changed=false;S.receipts.forEach(r=>{if(r.state==='pending'&&r.readyAt&&r.readyAt<=Date.now()){Object.assign(r,{state:'suggested',text:r.demoText||SAMPLE_TEXT[r.kind],at:todayStr(),processed:true,demo:true});activity('processed',`“${r.title}” is ready to review`);changed=true;}});return changed;}
function scheduleSettle(){const due=S.receipts.filter(r=>r.state==='pending'&&r.readyAt).map(r=>r.readyAt);if(!due.length)return;setTimeout(()=>{const was=S.receipts.filter(r=>r.state==='pending').length;if(settle()){render();paintJob();toast(was>1?'Your links are ready to review.':'Your link is ready to review.',{label:'Review',act:'review-next'});}scheduleSettle();},Math.max(0,Math.min(...due)-Date.now())+50);}

/* ---------- actions ---------- */
// One path for every reveal, whoever asked: the recruiter directly, or an agent whose request the recruiter approved.
function revealCandidate(id,via,secondOk){
 if(S.revealed[id]||!canReveal()||!allCandidates().some(c=>c.id===id))return false;
 if(!secondOk&&needsSecondOk()){requestSecondOk(id,via);return false;}
 S.revealed[id]={at:new Date().toISOString(),via};S.used++;
 activity('reveal',id==='4821'?`${S.company.name} revealed your profile`:`Revealed Candidate #${id}`,{cid:id,co:S.company.name,job:S.jobTitle,jobId:S.jobId,snapshot:id==='4821'?JSON.parse(JSON.stringify(ownCandidate())):null});
 return true;
}
function step(id,dir){const list=visibleList();const i=list.findIndex(c=>c.id===id);const n=list[(i+dir+list.length)%list.length];if(n){noteView(n.id);S.sel=n.id;S.detailTab='overview';anchor=null;render();showDetail();}}
function setState(r,state,type,text,undoTo){const was=r.state;r.state=state;activity(type,text);if(was==='approved')markReeval();render();undoFn=()=>{r.state=undoTo||was;activity('restored',`Restored “${r.title}”`);if(r.state==='approved')markReeval();closeModal();render();toast('Restored.');};}
document.addEventListener('click',e=>{
 if(menuOpen&&!e.target.closest('.menu-wrap')){menuOpen=false;render();}
 document.querySelectorAll('details.nav-more[open]').forEach(d=>{if(!d.contains(e.target))d.open=false;});
 if(reviewControlsOpen&&!e.target.closest('.review-control-wrap')){reviewControlsOpen=false;render();}
 const b=e.target.closest('[data-act]');if(!b||b.disabled)return;e.preventDefault();
 const a=b.dataset.act,id=b.dataset.id,r=S.receipts.find(x=>x.id===id);
 if(menuOpen&&a!=='menu'){menuOpen=false;render();}
 anchor={sel:anchorSel(b),top:b.getBoundingClientRect().top};queueMicrotask(()=>{anchor=null;});
 if(a==='close-modal'){closeModal();return;}
 if(a==='review-controls'){reviewControlsOpen=!reviewControlsOpen;render();return;}
 if(a==='review-view-toggle'){S.view=id;render();return;}
 if(a==='menu'){menuOpen=!menuOpen;render();document.querySelector('.menu a,.menu button')?.focus?.();return;}
 if(TB.actions[a]){TB.actions[a](b,id);return;}
 if(['help','example','reset','add','review','edit','resolve','reveal','decision'].includes(a)||TB.modals[a]){if(modalState)closeModal();openModal(a,id);return;}
 if(a==='review-next'){const n=S.receipts.find(x=>x.state==='suggested');if(n){if(S.role!=='candidate'||S.page!=='library'){S.role='candidate';S.page='library';go('/candidate/evidence');}if(modalState)closeModal();openModal('review',n.id);}return;}
 if(a==='nav'){if(modalState)closeModal();navigate(id);return;}
 if(a==='signout'){S.signedIn=false;persist();go('/');return;}
 if(a==='role'){switchRole(id);return;}
 if(a==='apply'){return;}
 if(a==='filter'){S.filter=id;render();return;}
 if(a==='review-filter'){S.reviewFilter=id;S.sel=null;render();return;}
 if(a==='select'){noteView(id);S.sel=id;S.detailTab='overview';anchor=null;render();showDetail();return;}
 if(a==='back-list'){const was=S.sel;S.sel=null;anchor=null;render();document.querySelector(`.cand[data-id="${was}"]`)?.scrollIntoView({block:'center',behavior:'instant'});return;}
 if(a==='next'){step(id,1);return;}
 if(a==='detail-tab'){S.detailTab=id;render();return;}
 if(a==='review-view'){S.view=id;render();return;}
 if(a==='grid-open'){noteView(id);S.view='list';S.sel=id;S.detailTab='overview';anchor=null;render();window.scrollTo({top:0,behavior:'instant'});showDetail();return;}
 if(a==='prev-tab'){S.prevTab=id;render();return;}
 if(a==='undo'){const f=undoFn;undoFn=null;f?.();return;}
 if(a==='save'){S.saved=S.saved.includes(id)?S.saved.filter(x=>x!==id):[...S.saved,id];if(typeof enhEvent==='function')enhEvent(S.saved.includes(id)?'saved':'unsaved',id);if(S.rpage==='saved'&&!S.saved.includes(id))S.sel=null;render();toast(S.saved.includes(id)?'Saved. Identity stays protected.':'Removed from saved.');return;}
 if(a==='prefs-first'){returnTo=id;closeModal();go('/candidate/settings/sharing');return;}
 if(a==='approve'){
  if(!reviewable(r)||(typeof maskHold==='function'&&maskHold(r)))return;
  if(!prefsReady()||approved().length>=CAP)return;
  const receiptId=r.id;if(typeof sampleVerLog==='function')sampleVerLog(r,'approved');r.state='approved';activity('approval',`Approved “${r.title}” · version ${r.ver}`);markReeval();closeModal();render();focusApprovedReceipt(receiptId);
  toast('Shared. Recruiters now see this version.',{label:'Preview',act:'nav',id:'preview'});return;
 }
 if(a==='verify'){Object.assign(r,{verified:true,state:'suggested',text:VERIFIED_TEXT,at:todayStr(),demo:true,channel:'channel-linked'});activity('verified',`Linked the channel for “${r.title}”`);closeModal();render();toast('Channel linked. Your work is ready for review.',{label:'Review',act:'review-next'});return;}
 if(a==='archive'){const prev=r.state;closeModal();setState(r,'rejected','archive',`Archived “${r.title}”`,prev);toast('Archived.',{label:'Undo',act:'undo'});return;}
 if(a==='withdraw'){if(typeof sampleVerLog==='function')sampleVerLog(r,'withdrawn');setState(r,'withdrawn','withdrawal',`Withdrew “${r.title}”`);toast('Withdrawn. Recruiters no longer see it.',{label:'Undo',act:'undo'});return;}
 if(a==='confirm-reveal'){const done=revealCandidate(id,'recruiter');closeModal();render();toast(!done&&revealWaiting(id)?'Sent for a second OK. Identity stays hidden until a teammate approves.':'Revealed and logged.');return;}
 if(a==='followup-complete'){const jobId=b.dataset.job;if(jobId&&jobId!==S.jobId)switchJob(jobId);const d=S.decisions[id];if(!d)return;d.followUpDone=true;d.completedAt=new Date().toISOString();activity('follow-up',`Completed follow-up for Candidate #${id}`,{cid:id,jobId:S.jobId,jobTitle:S.jobTitle});render();toast('Follow-up marked complete.');return;}
 if(a==='confirm-reset'){const role=S.role;S=defaultState();S.signedIn=true;S.role=role;closeModal();go(homeHash(role));toast('Workspace restored.');return;}
 if(a==='fix'){const f=jobFindings().find(x=>x.id===id);if(f?.to)S.desc=f.from?S.desc.replace(f.from,f.to):S.desc+'\n\n'+f.to;S.dirty=true;render();paintJob();toast('Applied.');return;}
 if(a==='fix-all'){for(let i=0;i<6;i++){const f=jobFindings().find(x=>x.to);if(!f)break;S.desc=f.from?S.desc.replace(f.from,f.to):S.desc+'\n\n'+f.to;}S.dirty=true;render();paintJob();toast('Suggestions applied.');return;}
 if(a==='publish'&&canPublish()){const prevSnap=S.pub?S.publishedSnapshot:null;S.pub=true;S.dirty=false;S.publishedSnapshot=publishedConfig();activity('job','Published the job');if(typeof logPublishChanges==='function')logPublishChanges(prevSnap);markPublished();render();paintJob();toast('This job is published and visible to candidates.',{label:'Review candidates',act:'nav',id:'review'});}
});
document.addEventListener('input',e=>{
 const t=e.target;
 if(t.id==='evidence-search'){S.query=t.value;const rows=S.receipts.filter(r=>(S.filter==='all'||r.state===S.filter)&&`${r.title} ${r.host} ${r.text}`.toLowerCase().includes(S.query.toLowerCase()));$('#evidence-list').innerHTML=rows.map(receiptCard).join('')||empty('No matches.','Try a different search.');}
 else if(t.id==='cmp-search'){cmpQuery=t.value;const r=$('#cmp-results');if(r)r.innerHTML=cmpResults(cmpJobId());}
 else if(t.id==='candidate-search'){S.candidateQuery=t.value;const target=$('#candidate-list');if(target)target.innerHTML=candidateRows(S.rpage==='saved');else{const wrap=$('.grid-wrap');if(wrap)wrap.outerHTML=gridView(S.rpage==='saved');}}
 else if(t.id==='job-title'){S.jobTitle=t.value;S.dirty=true;paintJob();}
 else if(t.id==='job-description'){S.desc=t.value;S.dirty=true;paintJob();}
 else if(t.id==='job-pay-min'){S.payMin=t.value;S.dirty=true;paintJob();}
 else if(t.id==='job-pay-max'){S.payMax=t.value;S.dirty=true;paintJob();}
 else if(t.id==='job-openings'){S.openings=t.value;S.dirty=true;paintJob();}
 else if(t.id==='job-city'){S.city=t.value;S.dirty=true;paintJob();}
 else if(t.dataset.rq!==undefined)rqInput(t);
 else if(t.dataset.req!==undefined)reqInput(t);
 else if(t.dataset.weight!==undefined){S.w[Number(t.dataset.weight)]=t.value===''?0:Number(t.value);S.dirty=true;paintJob();}
 persist();
});
document.addEventListener('change',e=>{
 const t=e.target;
 if(t.id==='role-select'){switchRole(t.value);return;}
 if(t.dataset.rq!==undefined){rqInput(t);persist();return;}
 if(t.id==='job-select'){switchJob(t.value);render();return;}
 const jobMetaFields={'job-employment-type':'employmentType','job-work-mode':'workMode','job-pay-period':'payPeriod'};
 if(jobMetaFields[t.id]){S[jobMetaFields[t.id]]=t.value;S.dirty=true;render();paintJob();return;}
 if(t.name==='notif'){S.notif=t.value;persist();toast('Saved.');return;}
 if(t.name==='loc'){const city=$('#new-job-form [name=city]');if(city)city.value=LOCS[t.value]?.city||'';return;}
 if(t.id==='job-location'||t.id==='job-min'){if(t.id==='job-location'){S.loc=t.value;S.city=LOCS[t.value]?.city||'';S.sel=null;S.dirty=true;}else{S.min=Number(t.value);S.dirty=true;}render();paintJob();}
});
document.addEventListener('submit',e=>{
 const f=e.target,fid=f.getAttribute('id'),custom=TB.forms[fid];
 if(custom){e.preventDefault();custom(f,new FormData(f));return;}
 if(!['add-form','edit-form','privacy-form','decision-form'].includes(fid))return;e.preventDefault();const fd=new FormData(f);
 if(fid==='add-form'){
  let u;try{u=new URL(fd.get('url'));if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error();$('#add-form [name="url"]').setAttribute('aria-invalid','false');}catch{$('#add-form [name="url"]').setAttribute('aria-invalid','true');$('#add-error').textContent='Enter a public http or https link without embedded credentials.';return;}
  const kind=/github\.com|gitlab\.com/.test(u.hostname)?'Repo':/youtube\.com|youtu\.be|vimeo\.com/.test(u.hostname)?'Video':'Writeup';
  const title=String(fd.get('title')).trim()||titleFrom(u);
  S.receipts.unshift({id:'local-'+Date.now(),kind,host:u.hostname.replace(/^www\./,''),title,date:new Date().toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}),channel:'Not checked',url:u.href,text:'',at:'Not extracted',state:'pending',ver:1,scoreReady:false,readyAt:Date.now()+1800});
  activity('added',`Added “${title}” for processing`);closeModal();S.filter='all';S.query='';S.page='library';
  if(location.hash!=='#/candidate/evidence')go('/candidate/evidence');else render();
  scheduleSettle();return;
 }
 if(fid==='edit-form'){
  const r=S.receipts.find(r=>r.id===modalState.id),title=String(fd.get('title')).trim(),text=String(fd.get('excerpt')).trim();if(!title||!text)return;
  if(editDraft?.pid){const pr=S.proposals.find(x=>x.id===editDraft.pid);if(pr)pr.status='applied';}
  const changed=title!==r.title||text!==r.text;
  if(changed){if(typeof sampleVerSeed==='function')sampleVerSeed(r);r.title=title;r.text=text;r.ver++;r.scoreReady=false;r.demo=false;if(typeof sampleVerLog==='function')sampleVerLog(r,'edited');activity('edit',`Updated “${r.title}” · approval needed`);}
  r.state='suggested';closeModal();render();openModal('review',r.id);return;
 }
 if(fid==='privacy-form'){
  const li=String(fd.get('linkedin')).trim();if(!LI_RE.test(li)){$('#privacy-error').textContent='Use a LinkedIn profile URL such as https://www.linkedin.com/in/your-name.';return;}
  S.li=li;for(const k of Object.keys(S.consent))S.consent[k]=fd.has(k);activity('privacy','Updated sharing preferences');
  if(returnTo&&prefsReady()){const rid=returnTo;returnTo=null;go('/candidate/evidence');toast('Saved.');setTimeout(()=>openModal('review',rid),60);return;}
  render();toast(prefsReady()?'Saved.':'Saved. Your evidence is hidden from recruiters.');return;
 }
 if(fid==='decision-form'){
  const id=modalState.id,choice=fd.get('choice'),note=String(fd.get('note')).trim(),followUpDate=String(fd.get('followUpDate')||'');
  if(choice==='pass'&&!note){$('#decision-error').textContent='Add a reason before recording this decision.';return;}
  if(!S.revealed[id])return;S.decisions[id]={choice,note,at:new Date().toISOString(),dueAt:['contact','hold'].includes(choice)?followUpDate:'',followUpDone:false};activity('decision',`Recorded a decision for Candidate #${id}`,{cid:id,note,choice,jobId:S.jobId,jobTitle:S.jobTitle});closeModal();render();toast('Decision recorded.');
 }
});
document.addEventListener('keydown',e=>{
 if(!modalState){
  const more=document.querySelector('details.nav-more[open]');if(e.key==='Escape'&&more){more.open=false;more.querySelector('summary')?.focus();return;}
  if(e.key==='Escape'&&menuOpen){menuOpen=false;render();document.querySelector('[data-act="menu"]')?.focus();return;}
  if((e.key==='j'||e.key==='k')&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&R.name==='app'&&S.role==='recruiter'&&['review','saved'].includes(S.rpage)&&!reviewGate()&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'')){const list=visibleList();const i=list.findIndex(c=>c.id===S.sel);const n=list[Math.max(0,Math.min(list.length-1,i+(e.key==='j'?1:-1)))];if(n&&n.id!==S.sel){S.sel=n.id;S.detailTab='overview';render();document.querySelector('.cand.active')?.scrollIntoView({block:'nearest'});showDetail();}}
  return;
 }
 if(e.key==='Escape'){e.preventDefault();closeModal();return;}
 if(e.key==='Tab'){const items=[...document.querySelectorAll('.dialog button:not(:disabled),.dialog input:not(:disabled),.dialog select,.dialog textarea,.dialog a[href]')].filter(x=>x.offsetParent!==null);const first=items[0],last=items.at(-1);if(e.shiftKey&&(document.activeElement===first||document.activeElement.classList.contains('dialog'))){e.preventDefault();last?.focus();}else if(!e.shiftKey&&(document.activeElement===last||document.activeElement.classList.contains('dialog'))){e.preventDefault();first?.focus();}}
});
if(typeof window!=='undefined'){window.addEventListener('hashchange',route);window.addEventListener('resize',fitRails);}
if(typeof location!=='undefined')applyRoute();
settle();scheduleSettle();scheduleReeval();scheduleAgentTick();if(typeof enhTick==='function')enhTick();render();paintJob();
