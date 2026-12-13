// Value for candidates before any employer asks: an evidence check against sample roles, a proof-of-work link
// to paste into any application, and a one-link first run for a brand-new account.
// Rules: the check describes the evidence, never the person. One rating per requirement with its confidence, no
// combined number, and a requirement with no approved evidence is a gap, never a low score. Nothing in the check is
// shared. The link shows approved excerpts only and can be turned off at any time; with identity hidden it prints no
// name, profile link, source name or source URL. For a real job whose state has AI ratings off (ratingsOn in data.js),
// the check shows the cited evidence per requirement and no rating; the sample roles aren't jobs and keep their ratings.
globalThis.TB??={modals:{},actions:{},forms:{}};

/* ---------- evidence check ---------- */
// Sample roles reuse the job requirements in DIMS. Per requirement: [what to add when there is no evidence, what would raise it].
const SAMPLE_ROLES=[
 {id:'support',title:'Support Automation Engineer',blurb:'Builds AI workflows that route and answer customer tickets.',dims:[0,1,2,3,4],tips:{
  0:['Add a repo or video where a model is connected to other tools, such as a helpdesk API or a search step.','Add a sample that compares two models or approaches on the same set of tickets.'],
  1:['Add a write-up or video of something other people use, with a number from before and after.','Add a second outcome from a different source, so the result isn’t only self-reported.'],
  2:['Add an example of checking, correcting or escalating the model’s output.','Add a case where your check caught a wrong answer, and what you changed afterward.'],
  3:['Add a dated sample from the last 6 months.','Add a sample from the last 6 months.'],
  4:['Add work on a support queue: routing, triage or drafting replies.','Add work that covers more than one queue or team.']}},
 {id:'workflow',title:'AI Workflow Developer',blurb:'Builds internal tools and automations with AI models.',dims:[0,1,2,3],tips:{
  0:['Add a repo that chains a model with other tools or data sources.','Add a sample that shows retries, fallbacks or a comparison of approaches.'],
  1:['Add a demo or write-up of a tool your team actually uses.','Add usage or time-saved numbers for something you shipped.'],
  2:['Add an example of how you test the model’s output before people rely on it.','Add a failure you found and how the workflow handles it now.'],
  3:['Add a dated sample from the last 6 months.','Add a sample from the last 6 months.']}},
 {id:'ops',title:'Operations Analyst (AI-assisted)',blurb:'Uses AI to speed up reporting and repeat work in operations.',dims:[1,2,3],tips:{
  1:['Add a write-up of a report, dashboard or automation that others depend on.','Add the before-and-after effect on a process, such as hours saved each week.'],
  2:['Add how you check AI-drafted numbers or text against the source before sharing them.','Add an example where you overruled the AI, and why.'],
  3:['Add a dated sample from the last 6 months.','Add a sample from the last 6 months.']}}
];
const checkRoles=()=>[...jobCheckRoles(),...SAMPLE_ROLES];
const checkRole=()=>checkRoles().find(r=>r.id===S.checkRole)||SAMPLE_ROLES[0];
// Private to the candidate: reads approved evidence when assessment consent is on, whatever the recruiter-visibility choices.
const checkCandidate=()=>ownCandidate(S.consent.score?approved():[]);
function strengthenTip(role,i,score,conf){
 const [add,raise]=role.tips[i];
 if(score===null)return add;
 if(score<4)return raise;
 if(conf!=='High')return 'Add a sample from another source. A repo or video counts as direct evidence and raises confidence.';
 return i===3?'Keep adding new work. This rating drops as your newest sample gets older than 6 months.':'Keep it current: add new work here as you do it.';
}
function checkRow(role,c,i,pending){
 const d=DIMS[i],score=c.scores[i],conf=confidence(c,i);
 const shows=score===null?(pending?'No assessed evidence yet. Approved samples waiting for an assessment don’t count until it’s ready.':'No approved evidence covers this yet.'):c.v[i][0];
 const rating=score===null?'<span class="gap">No evidence</span>':`<b>${score} / 4</b><span class="pips" aria-label="${esc(d.n)}: ${score} of 4">${[1,2,3,4].map(n=>`<i class="${score>=n?'on':''}"></i>`).join('')}</span><small><span class="conf ${conf.toLowerCase()}">${conf} confidence</span></small>`;
 return `<div class="req check-req"><div class="req-top"><div><h4>${esc(d.n)}</h4><p>${esc(shows)}</p></div><div class="score">${rating}</div></div><p class="check-tip">${icon('plus')}<span><strong>What would strengthen this:</strong> ${esc(strengthenTip(role,i,score,conf))}</span></p></div>`;
}
function checkPage(){
 const role=checkRole(),c=checkCandidate(),pending=c.rows.filter(r=>!r.scoreReady).length;
 const picker=`<div class="tabs line check-roles" role="group" aria-label="Sample role">${checkRoles().map(r=>`<button class="${r.id===role.id?'active':''}" data-act="check-role" data-id="${r.id}" aria-pressed="${r.id===role.id}">${esc(r.title)}</button>`).join('')}</div>`;
 let body;
 if(!S.consent.score)body=`<p class="callout warn">${icon('lock')}<span>The check reads your approved evidence. Turn on “Assess my approved evidence” in your sharing choices to use it. <a class="link" href="#/candidate/settings/sharing">Sharing choices</a></span></p>`;
 else if(!c.n)body=empty('No approved evidence yet.','Approve a sample and the check shows how it holds up for each requirement.',btn('Go to evidence','nav',{id:'library',class:'primary'}));
 else if(reeval(c))body=reevalNote;
 else body=`${pending?`<p class="callout">${icon('clock')}<span>${plural(pending,'approved sample')} ${pending===1?'is':'are'} waiting for an assessment. In this prototype new links aren’t assessed, so they don’t change the check yet.</span></p>`:''}<p class="fine">Based on ${plural(c.n,'approved sample')} from ${plural(c.src,'source')}. Each requirement is read on its own.</p>${role.reqs&&!ratingsOn(role.loc)?ratingsOffMine(role)+role.reqs.map(r=>jobCheckEvidenceRow(c,r)).join(''):role.reqs?role.reqs.map(r=>jobCheckRow(c,r,pending)).join(''):role.dims.map(i=>checkRow(role,c,i,pending)).join('')}`;
 return `${head('Evidence check','Sample-role check. It describes the evidence, not you.',btn('Preview as recruiter','nav',{id:'preview',icon:'eye'}))}
 <div class="split"><section class="profile check-page" aria-label="Evidence check">${picker}<p class="check-blurb"><strong>${esc(role.title)}</strong> · ${esc(role.blurb)}</p>${body}<p class="fine ruled">There’s no overall result. A gap means no approved evidence yet, not a judgment about you. A real employer’s job may weigh these requirements differently.</p>${uxSection()}</section>
 <aside class="rail"><div class="rail-block"><h3>Only you see this</h3><p>Sample roles are examples, not real jobs. Running the check shares nothing and isn’t logged for employers.</p></div>${proofRail()}<div class="rail-block"><h3>Disagree with a rating?</h3><p>Ask for a human review of any requirement.</p>${btn('Request a review','request',{class:'small'})}</div></aside></div>`;
}
TB.actions['check-role']=(b,id)=>{if(checkRoles().some(r=>r.id===id)){S.checkRole=id;render();}};

/* ---------- proof-of-work link ---------- */
const PROOF_MODES={masked:'Identity hidden',named:'Shows your name'};
const proofUrl=code=>`${location.origin}${location.pathname}#/proof/${code}`;
const proofCode=()=>'p'+Math.random().toString(36).slice(2,10);
const proofActive=code=>!!(S.share?.on&&S.share.code===code);
let proofSelfView=false;
// Called once per navigation to the public page. The owner's own preview doesn't count as an open.
function proofOpened(code){if(proofSelfView){proofSelfView=false;return;}if(!proofActive(code))return;S.share.opens=(S.share.opens||0)+1;S.share.lastOpened=new Date().toISOString();}
function proofCard(r,named){
 const meta=[r.kind,named?r.host:'',r.date].filter(Boolean).map(esc).join(' · ');
 const link=named&&/^https?:\/\//.test(r.url||'')?`<a class="link" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Open source ${icon('arrow')}</a>`:'';
 return `<article class="ev public"><div class="ev-head"><span class="src ${sourceClass(r)}">${sourceIcon(r)}</span><div class="ev-title"><h3>${esc(r.title)}</h3><p>${meta}</p></div></div><blockquote class="excerpt">${masked(r.text)}</blockquote>${link}</article>`;
}
function proofPage(code){
 if(!proofActive(code))return pubPage(`<section class="doc"><p class="eyebrow">WORK SAMPLES</p><h1>This link isn’t active</h1><p>The person who shared it has turned it off, or the link is mistyped.</p><p><a class="btn" href="#/">About Truthboard</a></p></section>`,'docpage');
 const named=S.share.mode==='named',rows=approved();
 const who=named?`<h1>${esc(candName())}’s work</h1>${LI_RE.test(S.li)?`<p><a class="link" href="${esc(S.li)}" target="_blank" rel="noopener noreferrer">LinkedIn profile ${icon('arrow')}</a></p>`:''}`:`<h1>Work samples</h1><p class="ident">${bar('wide')}<span class="fine">Identity hidden by the person who shared this</span></p>`;
 return pubPage(`<section class="proof"><div class="proof-head"><p class="eyebrow">WORK SAMPLES SHARED THROUGH TRUTHBOARD</p>${who}<p class="lead">${rows.length?`${plural(rows.length,'excerpt')} of real work. The person who shared this approved each one, word for word.`:'Nothing is shared on this link right now.'}</p></div>
 <div class="stack">${rows.map(r=>proofCard(r,named)).join('')}</div>
 <p class="callout">${icon('shield')}<span>This page has no score and no ranking. It shows only approved excerpts, and it changes when they do: a withdrawn sample disappears. ${named?'':'Names in excerpts appear as solid bars. '}<a class="link" href="#/how-it-works">How Truthboard works</a></span></p></section>`,'docpage');
}
function proofStatus(){const sh=S.share;return sh.lastOpened?`Last opened ${prettyTime(sh.lastOpened)} · ${plural(sh.opens||0,'open')}`:'Not opened yet';}
function proofRail(){
 const sh=S.share,on=!!sh?.on;
 return `<div class="rail-block"><h3>Proof-of-work link</h3><p>${on?`<span class="proof-dot"></span>On · ${PROOF_MODES[sh.mode]}. ${esc(proofStatus())}.`:'Paste a link to your approved work into any application, with or without your name.'}</p>${btn(on?'Manage link':'Create a link','proof-open',{class:'small',icon:on?'':'link'})}</div>`;
}
TB.actions['proof-open']=()=>openModal('proof-link');
TB.modals['proof-link']=()=>{
 const sh=S.share,n=approved().length;
 if(!sh?.on){
  const modes=Object.entries(PROOF_MODES).map(([v,l])=>`<label class="choice"><input type="radio" name="mode" value="${v}" ${v==='masked'?'checked':''}><span><strong>${v==='masked'?'Hide my identity':'Show my name'}</strong><small>${v==='masked'?'No name, profile, source names or links. Names inside excerpts stay hidden.':'Adds your name, LinkedIn profile and links to each source.'}</small></span></label>`).join('');
  return dialog('Share a link to your work',`<p>Create a link to your approved excerpts to paste into any application. Anyone with the link can open it.</p>${sh?'<p class="callout">'+icon('lock')+'<span>Your previous link is off and stays off. A new link gets a new address.</span></p>':''}<form id="proof-form"><div class="choices" role="radiogroup" aria-label="What the link shows">${modes}</div><p class="fine">${n?`It will show your ${plural(n,'approved sample')}. Samples you withdraw or edit drop off right away.`:'Approve at least one sample first. Only approved samples appear.'} No scores are included.</p><div id="proof-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit" ${n?'':'disabled'}>Create link</button></div></form>`);
 }
 return dialog('Your proof-of-work link',`<label class="field"><span>Link</span><span class="copy-row"><input class="input" id="proof-link" readonly value="${esc(proofUrl(sh.code))}">${btn('Copy link','proof-copy',{class:'small'})}</span></label>
 <div class="field"><span>What it shows</span><div class="proof-modes" role="group" aria-label="What the link shows">${Object.entries(PROOF_MODES).map(([v,l])=>`<button data-act="proof-mode" data-id="${v}" class="${sh.mode===v?'active':''}" aria-pressed="${sh.mode===v}">${l}</button>`).join('')}</div><small>${sh.mode==='named'?'Your name, LinkedIn profile and source links are visible to anyone with the link.':'No name, profile, source names or links appear.'}</small></div>
 <p class="proof-opened">${icon('clock')}<span>${esc(proofStatus())}. <button class="link" data-act="proof-simulate">Simulate an employer opening it</button></span></p>
 <p class="fine">Shows ${plural(approved().length,'approved sample')}. Blocking a company in Settings doesn’t apply to this link, so turn it off if you need to.</p>`,
 btn('Turn off link','proof-off',{class:'ghost'})+btn('Preview page','proof-preview',{icon:'eye'})+btn('Done','close-modal',{class:'primary'}));
};
TB.forms['proof-form']=(f,fd)=>{
 if(!approved().length)return void($('#proof-error').textContent='Approve at least one sample first.');
 const mode=fd.get('mode')==='named'?'named':'masked';
 S.share={code:proofCode(),on:true,mode,createdAt:new Date().toISOString(),lastOpened:null,opens:0};
 activity('share-link',`Created a proof-of-work link · ${PROOF_MODES[mode].toLowerCase()}`);
 render();paintModal();toast('Link created. Copy it into any application.');
};
TB.actions['proof-mode']=(b,id)=>{const sh=S.share;if(!sh?.on||!PROOF_MODES[id]||sh.mode===id)return;sh.mode=id;activity('share-link',`Changed your proof-of-work link · ${PROOF_MODES[id].toLowerCase()}`);render();paintModal();toast(id==='named'?'Your name now shows on the link.':'Your identity is now hidden on the link.');};
TB.actions['proof-off']=()=>{const sh=S.share;if(!sh?.on)return;sh.on=false;sh.offAt=new Date().toISOString();activity('share-link','Turned off your proof-of-work link');closeModal();render();toast('Link turned off. Anyone who opens it sees that it isn’t active.');};
TB.actions['proof-copy']=()=>{if(S.share?.on)copyText(proofUrl(S.share.code),'Link copied.');};
TB.actions['proof-simulate']=()=>{const sh=S.share;if(!sh?.on)return;sh.opens=(sh.opens||0)+1;sh.lastOpened=new Date().toISOString();render();paintModal();toast('Prototype: an employer opened your link.');};
TB.actions['proof-preview']=()=>{if(!S.share?.on)return;proofSelfView=true;closeModal();go('/proof/'+S.share.code);};

/* ---------- first run: one link to a first preview ---------- */
// Stand-ins for what reading the link would find. Two per link, so a new person has something to review straight away.
const QUICK_TEXT={
 Repo:[['README','README: A small service that tags incoming support tickets by topic and urgency, then drafts a first reply for a person to check. Includes a test set of 120 past tickets and the results for each version.'],
  ['Pull request','Pull request: Raised the auto-reply threshold after [hidden] found three wrong refund replies in the weekly review. Low-confidence tickets now go to a person instead of getting a drafted reply.']],
 Writeup:[['Case study','Case study: I rebuilt our order-status emails with a model that fills in carrier updates. Complaints about missing updates fell from 41 to 12 a month over the first quarter.'],
  ['Project notes','Project notes: Every draft is checked against the carrier’s tracking page before it sends. When the two disagree, the email waits for [hidden] on the support team to decide.']]
};
// Title from the repo or page name only: a username or personal domain would identify the person on a hidden-identity link.
function quickTitle(u,kind){const parts=u.pathname.split('/').filter(Boolean).map(p=>{try{return decodeURIComponent(p);}catch{return p;}});const name=(kind==='Repo'?parts[1]:parts.at(-1))||'';return name.replace(/\.[a-z0-9]+$/i,'').replace(/[-_]+/g,' ').trim()||(kind==='Repo'?'Repository':'Portfolio');}
function firstRunPanel(){
 return `<div class="first-run quick"><h2>Start with one link</h2><p>Paste a GitHub repository or a portfolio page. We’ll suggest two excerpts for you to check. Nothing is shared until you approve it.</p><form id="quick-form" class="quick-form"><label class="sr" for="quick-url">Link to your work</label><input class="input" id="quick-url" name="url" type="url" required autofocus placeholder="https://github.com/you/your-project" aria-describedby="quick-error"><button class="btn primary" type="submit">Find excerpts</button></form><div id="quick-error" class="error" role="alert"></div><p class="fine">Or <button class="link" data-act="add">add a video or write-up</button> · <button class="link" data-act="example">What makes strong evidence</button></p></div>`;
}
TB.forms['quick-form']=(f,fd)=>{
 let u;try{u=new URL(String(fd.get('url')||'').trim());if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error();}catch{$('#quick-error').textContent='Enter a public http or https link, such as https://github.com/you/your-project.';return;}
 const kind=/(^|\.)(github|gitlab)\.com$/.test(u.hostname)?'Repo':'Writeup',host=u.hostname.replace(/^www\./,''),base=quickTitle(u,kind),now=Date.now(),date=todayStr();
 const made=QUICK_TEXT[kind].map(([part,text],i)=>({id:`local-${now}-${i+1}`,kind,host,title:`${base} · ${part}`,date,channel:'Not checked',url:u.href,text:'',at:'Not extracted',state:'pending',ver:1,scoreReady:false,readyAt:now+1800+i*400,demoText:text,quick:true}));
 S.receipts.unshift(...made);S.quick={at:new Date().toISOString(),host};S.filter='all';S.query='';
 activity('added',`Added ${host} for processing`);
 render();scheduleSettle();toast('Reading your link. Two excerpts will be ready in a moment. Prototype: they’re stand-ins.');
};
function firstRunBanner(){
 if(!S.quick||S.previewed)return '';
 const mine=S.receipts.filter(r=>r.quick),waiting=mine.filter(r=>r.state==='pending').length,todo=mine.filter(r=>r.state==='suggested').length,ok=mine.filter(r=>r.state==='approved').length;
 const steps=[['Paste a link',true],['Approve the excerpts you want to share',ok>0&&!todo&&!waiting],['See what employers see',false]],now=steps.findIndex(s=>!s[1]);
 const cta=waiting?`<span class="fine"><span class="spin"></span> Reading your link</span>`:todo?btn(`Review ${todo===1?'excerpt':'excerpts'}`,'review-next',{class:'primary small'}):ok?btn('See the preview','nav',{id:'preview',class:'primary small',icon:'eye'}):btn('Add another link','add',{class:'small'});
 return `<div class="quick-banner"><ol class="quick-steps">${steps.map(([t,done],i)=>`<li class="${done?'done':i===now?'now':''}"><span class="tick">${done?icon('check'):i+1}</span><span>${t}</span></li>`).join('')}</ol>${cta}</div>`;
}
