// Legal and trust pages (gap analysis Must/Should; spec 8.0-8.5). Every page is a draft for counsel: either about the
// open-source project or a template for operators.
// Plain language. No invented facts: names, addresses, agents, contracts, periods the owner hasn't set are
// [bracketed placeholders] for counsel or the owner to fill. Product analysis, not legal advice.
//  - One shared layout: a left sub-navigation of every legal and trust page, a one-line note (operator template or
//    about the project), then the page.
//  - Public routes are registered in TB.pubRoutes (app.js reads them before its own public list).
//  - Reports: the takedown form, the accessibility feedback form and the support "private information" topic create
//    an operator Reports item (TB.opPages → Operator · Reports), with list, detail and mark resolved; fulfil.js adds
//    hide, restore, notify, suspend and forward.
globalThis.TB??={modals:{},actions:{},forms:{}};
TB.pubRoutes??={};TB.opPages??={};
// Truthboard is open-source software only (owner, 2026-12-13): the project runs no hosted service and stores no data.
// Pages about the project itself, versus templates that whoever runs Truthboard fills in and has their own counsel review.
const PROJECT_PAGES=['license','responsibility','security','conduct'];
const DRAFT_LINE='Template for operators: whoever runs Truthboard fills in the bracketed details and has their own lawyer review it. The Truthboard project itself collects no data.';
const PROJECT_LINE='About the Truthboard open-source project.';
// A placeholder for counsel or the owner. Always bracketed so it can't pass for a fact.
const ph_=t=>`<span class="ph">[${t}]</span>`;
const LEGAL_NAV=[
 ['This project',[['license','License and trademark'],['responsibility','Responsibility and disclaimer'],['security','Security and vulnerabilities'],['conduct','Code of conduct']]],
 ['Templates for operators',[['privacy','Privacy notice'],['notice-at-collection','Notice at collection'],['terms','Candidate terms'],['terms/employers','Employer terms'],['dpa','Data Processing Addendum'],['subprocessors','Subprocessors'],['cookies','Cookies and tracking'],['acceptable-use','Acceptable use'],['takedown','Copyright and takedown'],['retention','Data retention']]],
 ['Operator pages',[['accessibility','Accessibility'],['status','System status'],['fairness','Bias audit'],['how-it-works','EEO statement']]]];
const legalNav=cur=>`<nav class="legal-nav" aria-label="Legal and trust pages">${LEGAL_NAV.map(([g,items])=>`<h2>${g}</h2><ul>${items.map(([k,l])=>`<li><a href="#/${k}"${k===cur?' aria-current="page" class="active"':''}>${l}</a></li>`).join('')}</ul>`).join('')}</nav>`;
function legalPage(key,title,lead,body){
 return `${pubHeader()}<main class="pub legalpage" id="main" tabindex="-1"><div class="legal">${legalNav(key)}<div class="legal-scroll"><article class="doc legal-doc"><p class="legal-draft">${PROJECT_PAGES.includes(key)?PROJECT_LINE:DRAFT_LINE}</p><h1>${title}</h1><p class="lead">${lead}</p>${body}<p class="fine legal-updated">${PROJECT_PAGES.includes(key)?`Questions about the project: <a href="mailto:hello@bfl.design">hello@bfl.design</a>`:`Effective date: ${ph_('Effective date')} · Questions: ${ph_('Operator privacy email')}`}</p></article>${pubFooter()}</div></div></main>`;
}
// Footer groups, read by pubFooter (public.js).
const legalFootGroups=()=>LEGAL_NAV.map(([g,items])=>`<nav class="foot-group" aria-label="${g}"><h2>${g}</h2>${items.map(([k,l])=>`<a href="#/${k}">${l}</a>`).join('')}</nav>`).join('');
const lsec=(id,h,body)=>`<h2 id="${id}">${h}</h2>${body}`;
const lul=items=>`<ul class="legal-list">${items.map(i=>`<li>${i}</li>`).join('')}</ul>`;
const legalTable=(cap,cols,rows)=>`<div class="legal-table-wrap"><table class="legal-table"><caption class="sr">${cap}</caption><thead><tr>${cols.map(c=>`<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map((c,i)=>i?`<td>${c}</td>`:`<th scope="row">${c}</th>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const legalRoute=(key,title,page)=>{TB.pubRoutes[key]={title:`Truthboard · ${title}`,page};};
const gpcOn=()=>{try{return !!globalThis.navigator?.globalPrivacyControl;}catch{return false;}};

/* ---------- 1. privacy notice ---------- */
const CAND_DATA=[
 ['Identifiers','Name, email, LinkedIn profile link, account ID.','You; LinkedIn when you sign in with it.','Run your account; share who you are only after a reveal you allowed.','Until you delete your account.'],
 ['Professional information','Links to your work, the excerpts you approve, your bio and explanations.','You, and the public pages you link to.','Show your approved evidence to employers you share with.','Until you delete it or your account.'],
 ['Inferences','AI ratings per requirement and their reasons, where AI ratings are on.','We create them from your approved excerpts.','Help a person at the employer read your evidence. Never an overall score or a decision.','4 years from the hiring decision.'],
 ['Sensitive personal information','Voluntary self-identification (sex, race or ethnicity).','You, only if you choose to answer.','Fairness audits only.','4 years, stored apart from your profile.'],
 ['Activity records','Who viewed or revealed you, notices you saw, requests you made.','Our systems.','Show you who looked; keep records the law requires.','4 years from the hiring decision.'],
 ['Internet activity','Sign-in sessions, device and browser details, security logs.','Your browser.','Keep your account secure and the service working.',ph_('Log retention period')]];
const EMP_DATA=[
 ['Identifiers','Name, work email, role, company.','You or your company admin.','Run your account and control access.',`While the account is open, then ${ph_('period')}.`],
 ['Product activity','Reviews, reveals, decisions, notes and settings changes.','You.','Run the service; the audit log; hiring records the law requires.','4 years for hiring records; others while the account is open.'],
 ['Internet activity','Sign-in sessions, device and browser details, security logs.','Your browser.','Security and running the service.',ph_('Log retention period')]];
const DATA_COLS=['Category','What','Source','Why','How long'];
function privacyNoticePage(){
 return legalPage('privacy','Privacy notice','What we collect, why, how long we keep it, and your rights.',
 lsec('who','Who we are',`<p>This Truthboard service is run by ${ph_('Operator legal name')}, ${ph_('Address')}. It’s offered in the United States only, to people 18 or older.</p><p>This notice covers candidates, employer users (recruiters, hiring managers and admins) and visitors. When an employer reviews your evidence for a job, ${ph_('Operator name')} acts as that employer’s service provider for that review; see the <a href="#/dpa">Data Processing Addendum</a>.</p>`)
 +lsec('categories','Categories we collect, and the sources',`<h3>Candidates</h3>${legalTable('Candidate data',DATA_COLS,CAND_DATA)}<h3>Employer users</h3>${legalTable('Employer user data',DATA_COLS,EMP_DATA)}<p>We don’t read your LinkedIn content, host your videos, or share raw documents without your approval of that exact version.</p>`)
 +lsec('purposes','Purposes',lul(['Run accounts and sign-in.','Show a candidate’s approved evidence to the employers they share with, with identity hidden until a reveal.','Rate approved evidence against a job’s requirements, in states where AI ratings are on.','Fairness audits, from voluntary self-identification only.','Security, fraud prevention and fixing problems.','Keep records the law requires, and respond to legal requests.']))
 +lsec('retention','Retention',`<p>Hiring records are kept 4 years from the later of their creation or the hiring decision. If you delete your account, they leave every product view at once and move to a restricted archive no employer can read. Everything else is deleted. See the <a href="#/retention">data retention policy</a>.</p>`)
 +lsec('selling','Selling and sharing',`<p>${ph_('Counsel to confirm')} We don’t sell your personal information, and we don’t share it for cross-context behavioural advertising. We haven’t in the past 12 months.</p><p>We disclose it only to employers you share with, to our <a href="#/subprocessors">subprocessors</a> under contract, and where the law requires.</p>`)
 +lsec('sensitive','Sensitive personal information',`<p>The only sensitive personal information we ask for is voluntary self-identification. It’s used only for fairness audits, kept apart from your profile, never shown to employers, and counted only in totals with small groups hidden. Declining has no effect.</p><p>${ph_('Counsel to confirm')} Because we use it only for purposes the law allows without a right to limit, we don’t offer a “Limit the use of my sensitive personal information” link.</p>`)
 +lsec('rights','Your rights and how to use them',`${lul(['<strong>Know and access</strong> what we hold about you, and get a copy.','<strong>Delete</strong> your information, except records the law requires us to keep.','<strong>Correct</strong> information that’s wrong.','<strong>Opt out of automated decision-making:</strong> ask to be considered without AI ratings, for any job.','<strong>Appeal to a human:</strong> ask a person to review any rating.','<strong>No discrimination</strong> for using any of these rights.'])}<p>To make a request: candidates use Settings → Your data; anyone can use the <a href="#/privacy/request">privacy request form</a>, email ${ph_('Privacy email')} or call ${ph_('Toll-free number')}. We confirm within 10 business days and respond within 45 days ${ph_('Counsel to confirm timelines')}. We verify you through your signed-in account or by matching your email.</p><p>Employer users: some requests about a hiring decision are for the employer to answer. We help them do it.</p>`)
 +lsec('agents','Authorized agents',`<p>Someone you authorize can make a request for you. We ask for your signed permission, and may ask you to confirm your identity with us directly. ${ph_('Counsel to confirm agent verification steps')}</p>`)
 +lsec('gpc','Global Privacy Control',`<p>We honour the Global Privacy Control signal as an opt-out of selling and sharing for that browser and, when you’re signed in, for your account. See <a href="#/cookies">cookies and tracking</a>.</p>`)
 +lsec('controls','Your controls',`<p>Withdraw any approval, edit an excerpt (it needs approval again), block a company, export your data, or delete your account. A reveal that already happened can’t be taken back.</p>`)
 +lsec('changes','Changes',`<p>We’ll post changes here with a new effective date, and tell you before a material change applies to you.</p>`));
}
legalRoute('privacy','Privacy notice',privacyNoticePage);

/* ---------- 2. notice at collection, short form ---------- */
function noticeAtCollectionPage(){
 return legalPage('notice-at-collection','Notice at collection','The short version, shown when you sign up or open an invite.',
 lsec('candidates','For candidates',lul(['<strong>What:</strong> your name, email and LinkedIn link; the work you link and the excerpts you approve; ratings of approved excerpts where AI ratings are on; optional self-identification; activity and security logs.','<strong>Why:</strong> to show your approved evidence to employers you choose, with your identity hidden until a reveal; fairness audits; security.','<strong>How long:</strong> until you delete your account; hiring records 4 years from the hiring decision.',`<strong>Selling or sharing:</strong> ${ph_('Counsel to confirm')} none.`,'<strong>Sensitive information:</strong> self-identification is optional and used only for fairness audits.']))
 +lsec('employers','For employer users',lul(['<strong>What:</strong> your name, work email, role and company; what you do in the product.','<strong>Why:</strong> run your account, control access, keep the audit log and hiring records.',`<strong>How long:</strong> while the account is open; hiring records 4 years; then ${ph_('period')}.`,`<strong>Selling or sharing:</strong> ${ph_('Counsel to confirm')} none.`]))
 +`<p>Read the full <a href="#/privacy">privacy notice</a> for your rights and how to use them.</p>`);
}
legalRoute('notice-at-collection','Notice at collection',noticeAtCollectionPage);
// The one link line at signup and on the invite page.
const noticeLine=(who='candidate')=>`<p class="fine notice-line">${who==='candidate'?'We collect your profile, the work you approve and how you use Truthboard, to show your evidence to employers you choose.':'We collect your work details and what you do in Truthboard, to run your company’s account.'} <a href="#/notice-at-collection">Notice at collection</a> · <a href="#/privacy">Privacy notice</a></p>`;

/* ---------- 3. candidate terms and employer terms (MSA outline) ---------- */
function termsPage(){
 const s=[
  ['Who we are',`These terms are between you and ${ph_('Operator legal name')}, ${ph_('Address')}.`],
  ['Who can use Truthboard','Truthboard is offered in the United States only. You must be 18 or older. Jobs must have a U.S. location.'],
  ['Your work and your rights','You keep ownership of your work. Share only work you have the right to share: no employer secrets, client data, or other people’s personal information. You let us store and process what you add, and show the excerpts you approve to employers you share with, only to run the service.'],
  ['How assessments are used','Assessments describe evidence against a job’s requirements. They don’t judge you or make a hiring decision. A person at the employer makes every decision, and you can ask a person to review any rating.'],
  ['Using the service',`Follow the <a href="#/acceptable-use">acceptable use policy</a>. Report content that infringes copyright or exposes private information through <a href="#/takedown">copyright and takedown</a>.`],
  ['Consent is separate','How your work is used, who can see it and when you’re revealed are explained and asked for separately, and aren’t part of these terms.'],
  ['Ending your account','Go to Settings → Your data to export your information or delete your account. Deletion ends employer access and any active reveals. Some records are kept where the law requires; see the <a href="#/retention">data retention policy</a>.'],
  ['Disclaimers and liability',`${ph_('Counsel: disclaimers')} ${ph_('Counsel: limitation of liability')}`],
  ['Disputes',`${ph_('Counsel: governing law and venue, State')}`],
  ['Changes','We’ll tell you before a material change applies to you.']];
 return legalPage('terms','Terms of service','For candidates. Employers have their own terms.',s.map(([h,p])=>`<h2>${h}</h2><p>${p}</p>`).join('')+`<p class="fine">Employers: see the <a href="#/terms/employers">employer terms</a>.</p>`);
}
legalRoute('terms','Terms of service',termsPage);
function employerTermsPage(){
 return legalPage('terms/employers','Employer terms','An outline of the master services agreement between the operator running Truthboard and your company.',
 lsec('scope','The service, not the code',`<p>These terms cover the Truthboard service that ${ph_('Operator legal name')} runs for you. The Truthboard source code is separately available to anyone under the <a href="#/license">Apache License 2.0</a>; running your own copy isn’t covered by these terms, and you’d be responsible for operating it lawfully.</p>`)
 +lsec('parties','Parties and order form',`<p>Between ${ph_('Operator legal name')} and ${ph_('Customer legal name')}. The order form sets the term and named users. If the order form and these terms conflict, ${ph_('Counsel: order of precedence')}.</p>`)
 +lsec('fees','Fees',lul([`${ph_('Operator: fees, if any')}`,'Reveals are included. A daily safety limit protects candidates.']))
 +lsec('your-duties','Your compliance duties',`<p>Hiring laws put these duties on you as the employer. Truthboard’s tools support each one, on by default.</p>${lul(['<strong>Posting notices:</strong> post the AI ratings notice in the job posting and invite email, at least 10 business days before use where NYC rules apply (verify).','<strong>Alternative process:</strong> handle requests to be considered without AI ratings, and accommodation requests, to completion.','<strong>Records:</strong> keep hiring records for the required period. We keep them 4 years for you.','<strong>Bias audit:</strong> publish or link the audit summary where required.','<strong>People decide:</strong> don’t use ratings as an automatic rejection or a combined score, and don’t switch the defaults off.'])}`)
 +lsec('confidential','Confidentiality of evidence',`<p>Candidate evidence is confidential. Use it only to evaluate the person for the job they shared it with. Don’t copy it out of Truthboard except a revealed candidate’s contact details for that job.</p>`)
 +lsec('reidentify','No re-identification',`<p>Don’t try to find out who a masked candidate is: no searching for excerpts, no contacting people through details in a sample, no combining evidence with other data. Use a reveal.</p>`)
 +lsec('ours',`${ph_('Operator name')}’s commitments`,lul(['Run the bias audit calculation and supply its data.','Keep records for the retention schedule.','Give notice of material changes to how the AI works.',`Uptime and support: ${ph_('Service levels')}.`]))
 +lsec('indemnity','Indemnity and liability',lul([`${ph_('Operator name')} indemnifies you for: ${ph_('Counsel: operator indemnity')}.`,`You indemnify ${ph_('Operator name')} for: ${ph_('Counsel: customer indemnity')}.`,`Liability cap: ${ph_('Counsel: cap')}.`]))
 +lsec('data','Data protection',`<p>The <a href="#/dpa">Data Processing Addendum</a> is part of these terms. Also see the <a href="#/acceptable-use">acceptable use policy</a> and <a href="#/subprocessors">subprocessors</a>.</p>`)
 +lsec('term','Term and ending',`<p>${ph_('Counsel: term, renewal and termination')} When the agreement ends, we delete or return your data as the DPA says, except records the law requires.</p>`)
 +lsec('law','Governing law',`<p>${ph_('Counsel: governing law and venue, State')}</p>`));
}
legalRoute('terms/employers','Employer terms',employerTermsPage);

/* ---------- 4. data processing addendum ---------- */
function dpaPage(){
 return legalPage('dpa','Data Processing Addendum',`How ${ph_('Operator name')} handles personal information for employers, as their service provider. An outline.`,
 lsec('roles','Roles',`<p>The employer (${ph_('Customer legal name')}) is the business. ${ph_('Operator legal name')} is its service provider under the California Consumer Privacy Act, and processes personal information only for the employer.</p>`)
 +lsec('purpose','Purpose limits',lul(['Process personal information only to provide the service in the agreement: reviewing candidates’ shared evidence for the employer’s jobs.','Don’t keep, use or disclose it for any other purpose, or outside the direct business relationship.','Don’t combine it with data from other customers or sources, except as the law allows.','Comply with the CCPA and give the same level of privacy protection it requires. Tell the employer if we can’t.','The employer may take reasonable steps to stop and fix unauthorised use.']))
 +lsec('no-selling','No selling or sharing',`<p>${ph_('Operator name')} doesn’t sell the employer’s personal information or share it for cross-context behavioural advertising.</p>`)
 +lsec('subprocessors','Sub-processors',lul([`${ph_('Operator name')} uses the <a href="#/subprocessors">listed subprocessors</a>, each under a written contract with the same obligations.`,`We give ${ph_('Notice period')} days’ notice of a new subprocessor. The employer can object: ${ph_('Counsel: objection process')}.`,'We stay responsible for our subprocessors.']))
 +lsec('requests','Help with requests',`<p>We help the employer answer candidates’ requests to know, delete or correct, to opt out of automated decision-making and to appeal to a human, within ${ph_('Assistance period')} days of the employer asking.</p>`)
 +lsec('security','Security and incidents',`<p>We keep the safeguards on the <a href="#/security">security page</a>, and tell the employer of a breach affecting its data within ${ph_('Breach notice period')}.</p>`)
 +lsec('deletion','Deletion and return',`<p>When the agreement ends, we return or delete the employer’s personal information within ${ph_('Deletion period')} days, at its choice, except hiring records the law requires us to keep. Those stay in the restricted archive and are purged when the period ends.</p>`)
 +lsec('audits','Audits',`<p>We share the information needed to show we meet this addendum, ${ph_('Audit frequency and method')}.</p>`)
 +lsec('annex','Annexes',lul([`Details of processing (people, data categories, duration): ${ph_('Annex 1')}.`,`Security measures: ${ph_('Annex 2')}.`])));
}
legalRoute('dpa','Data Processing Addendum',dpaPage);

/* ---------- 5. subprocessors ---------- */
// Placeholder rows: each operator lists the providers their copy uses (Truthboard is built on Convex, Clerk and Jev).
const SUBPROCESSORS=[
 ['Hosting',ph_('Hosting provider'),'Serves the web app.','Request data, security logs.',ph_('Location')],
 ['Backend and database',ph_('Backend provider, for example Convex'),'Stores and processes application data.','All application data.',ph_('Location')],
 ['Sign-in and accounts',ph_('Sign-in provider, for example Clerk'),'Accounts, sign-in and sessions.','Name, email, sign-in identifiers, session data.',ph_('Location')],
 ['AI model provider',ph_('AI provider, for example TypeSafe (Jev)'),'Rates approved excerpts against job requirements.','Approved excerpts and job requirements only. Never names or contact details.',ph_('Location')],
 ['Email',ph_('Email provider'),'Sends notices and updates.','Email address, notice content.',ph_('Location')],
 ['Analytics',ph_('Analytics provider, or none'),'–','–','–']];
function subprocessorsPage(){
 const subs=S.subprocSubs||[];
 return legalPage('subprocessors','Subprocessors',`Companies that process personal information for ${ph_('Operator name')}, and why.`,
 `${legalTable('Subprocessors',['Purpose','Company','What it does','Data','Location','Status'],SUBPROCESSORS.map(r=>[...r,ph_('Status')]))}
 <p class="fine">${ph_('Operator to list each provider, and counsel to confirm each contract, location and no-training terms')}</p>${typeof subprocNotices==='function'&&subprocNotices().length?lsec('changes','Recent changes',lul(subprocNotices().map(n=>`${esc(n.summary)} <span class="fine">${prettyTime(n.at)}</span>`))):''}
 ${lsec('subscribe','Get notice of changes',`<p>We post a new subprocessor here ${ph_('Notice period')} days before it starts.</p><form id="subproc-form" class="sheet legal-form"><label class="field"><span>Email</span><input class="input" name="email" type="email" required autocomplete="email" placeholder="you@company.com"></label><div id="subproc-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Subscribe</button></div><p class="fine">Prototype only: this saves a local demo entry and sends no email.${subs.length?` ${plural(subs.length,'subscription')} saved.`:''}</p></form>`)}`);
}
legalRoute('subprocessors','Subprocessors',subprocessorsPage);
TB.forms['subproc-form']=(f,fd)=>{const email=String(fd.get('email')||'').trim();if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){$('#subproc-error').textContent='Enter an email address.';return;}(S.subprocSubs??=[]).push({email,at:dateForHistory()});render();toast('Subscribed. Prototype only: no email is sent.');};

/* ---------- 6. cookies and tracking ---------- */
function cookiesPage(){
 return legalPage('cookies','Cookies and tracking','What Truthboard stores in your browser, and why.',
 lsec('stored','What we store',legalTable('Browser storage',['What','Why','How long'],[
  ['Sign-in session','Keeps you signed in. Set by our sign-in provider.',ph_('Session length')],
  ['Preferences','Remembers choices like your last tab or filter.','Until you clear it'],
  ['Prototype demo state','This prototype keeps its demo data in your browser’s local storage.','Until you clear it']]))
 +lsec('none','What we don’t use',`<p>${ph_('Counsel to confirm')} No advertising cookies, no cross-site tracking and no third-party analytics.</p>`)
 +lsec('gpc','Global Privacy Control',`<p>If your browser sends the Global Privacy Control signal, we treat it as an opt-out of selling and sharing for that browser and, when you’re signed in, for your account. You don’t need to do anything else.</p><p class="fine">This browser: ${gpcOn()?'signal detected':'no signal detected'}.${S.gpc?` Recorded on your account ${prettyTime(S.gpc.at)}; it’s in your Activity and data export.`:''}</p>`));
}
legalRoute('cookies','Cookies and tracking',cookiesPage);

/* ---------- 7. copyright and takedown → operator Reports ---------- */
const REPORT_KINDS=['Copyright','Private information','Employer confidential information','Accessibility','Other'];
const reports=()=>S.reports??=[];
function addReport({kind,where='',detail,name='',email='',source}){
 const at=dateForHistory(),ref='RPT-'+String(10000+hash32(detail+at+reports().length)%89999);
 reports().unshift({ref,kind,where,detail,name,email,source,at,status:'Open'});
 return ref;
}
function takedownPage(){
 return legalPage('takedown','Copyright and takedown','How to report a work sample that infringes copyright or exposes private information.',
 lsec('report','Report content',`<p>Use the form below. Tell us the candidate number or link, and what’s wrong. We hide the excerpt from employers while we look ${ph_('Counsel to confirm')}, tell the candidate, and decide. You can also <a href="#/support">contact support</a>.</p>`)
 +lsec('dmca','Copyright notices (DMCA)',`<p>A copyright notice must include:</p>${lul(['Your physical or electronic signature.','The copyrighted work you say is infringed.','The material you say infringes, and where it is (candidate number or link).','Your name, address, phone and email.','A statement that you believe in good faith the use isn’t authorised by the owner, its agent or the law.','A statement that the notice is accurate and, under penalty of perjury, that you’re the owner or authorised to act for them.'])}<p>Send it to our designated agent: ${ph_('DMCA agent')}, ${ph_('Address')}, ${ph_('DMCA email')}. Registered with the U.S. Copyright Office: ${ph_('Registration number')}.</p>`)
 +lsec('counter','Counter-notice',`<p>If your sample was removed and you think that’s a mistake, send a counter-notice with:</p>${lul(['Your physical or electronic signature.','The material removed and where it was.','A statement under penalty of perjury that you believe in good faith it was removed by mistake or misidentification.','Your name, address and phone, consent to the jurisdiction of the federal district court for your address, and that you’ll accept service from the person who reported it.'])}<p>We send it to the reporter, and may restore the material in 10 to 14 business days unless they tell us they’ve filed a court action. ${ph_('Counsel to confirm')}</p>`)
 +lsec('repeat','Repeat infringers',`<p>${ph_('Counsel: repeat infringer policy')}</p>`)
 +lsec('form','Report form',`<form id="takedown-form" class="sheet legal-form"><label class="field"><span>What’s the problem?</span><select class="input" name="kind">${REPORT_KINDS.filter(k=>k!=='Accessibility').map(k=>`<option>${k}</option>`).join('')}</select></label><label class="field"><span>Where is it?</span><input class="input" name="where" required maxlength="300" placeholder="Candidate number or link"></label><label class="field"><span>What’s wrong?</span><textarea class="input" name="detail" rows="4" required maxlength="3000"></textarea><small>Don’t paste the private information itself. Say where it appears.</small></label><label class="field"><span>Your name</span><input class="input" name="name" required autocomplete="name"></label><label class="field"><span>Email</span><input class="input" name="email" type="email" required autocomplete="email"></label><label class="check"><input type="checkbox" name="goodfaith"><span>I believe in good faith this report is accurate. For copyright, I’m the owner or authorised to act for them.</span></label><div id="takedown-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Send report</button></div><p class="fine">Prototype only: this saves a local demo report and sends nothing.</p></form>`));
}
legalRoute('takedown','Copyright and takedown',takedownPage);
TB.forms['takedown-form']=(f,fd)=>{
 const g=k=>String(fd.get(k)||'').trim(),err=m=>{$('#takedown-error').textContent=m;};
 const kind=REPORT_KINDS.includes(g('kind'))?g('kind'):'Other';
 if(!g('where'))return err('Say where the content is.');if(g('detail').length<10)return err('Add a little more detail.');if(!g('name')||!g('email'))return err('Add your name and email.');if(!fd.has('goodfaith'))return err('Confirm the good-faith statement.');
 const ref=addReport({kind,where:g('where'),detail:g('detail'),name:g('name'),email:g('email'),source:'Takedown form'});
 render();toast(`Report received. Reference ${ref}.`);
};
// The support topic for private information lands in the same Reports list.
const PRIVATE_TOPIC=typeof SUPPORT_TOPICS!=='undefined'?SUPPORT_TOPICS.find(t=>/private information/.test(t)):null;
const supportFormRaw=TB.forms['support-form'];
if(supportFormRaw)TB.forms['support-form']=(f,fd)=>{const n=S.tickets.length;supportFormRaw(f,fd);if(S.tickets.length>n&&S.tickets[0].topic===PRIVATE_TOPIC){const t=S.tickets[0];addReport({kind:'Private information',detail:t.message,email:t.email,source:`Support ${t.ref}`});}};

// Operator · Reports. List and detail; mark resolved.
function reportsPage(){
 const list=reports(),sel=list.find(r=>r.ref===S.reportSel)||list[0];
 if(!list.length)return `${head('Reports','Takedown, privacy and accessibility reports, newest first.')}${empty('No reports yet.','Reports from the takedown and accessibility forms appear here.')}`;
 const open=list.filter(r=>r.status!=='Resolved').length;
 return `${head('Reports',`${open} open of ${list.length}, newest first.`)}<div class="reports"><ul class="reports-list">${list.map(r=>`<li><button class="report-row ${r===sel?'active':''}" data-act="report-open" data-id="${esc(r.ref)}" aria-pressed="${r===sel}"><strong>${esc(r.kind)}</strong><span>${esc(r.ref)} · ${prettyTime(r.at)}</span>${badge(r.status,r.status==='Resolved'?'ok':'live')}</button></li>`).join('')}</ul>
 <article class="sheet report-detail"><div class="row between"><h2>${esc(sel.kind)}</h2>${badge(sel.status,sel.status==='Resolved'?'ok':'live')}</div><dl class="report-kv"><div><dt>Reference</dt><dd>${esc(sel.ref)}</dd></div><div><dt>Received</dt><dd>${prettyTime(sel.at)}</dd></div><div><dt>From</dt><dd>${esc(sel.source)}</dd></div>${sel.where?`<div><dt>Where</dt><dd>${esc(sel.where)}</dd></div>`:''}<div><dt>Reporter</dt><dd>${esc([sel.name,sel.email].filter(Boolean).join(' · ')||'Not given')}</dd></div></dl><p>${esc(sel.detail)}</p>${sel.status==='Resolved'?`<p class="fine">Resolved ${prettyTime(sel.resolvedAt)}.</p>`:`<div class="row end">${btn('Mark resolved','report-resolve',{id:sel.ref,class:'primary'})}</div>`}</article></div>`;
}
function resolveReport(ref){const r=reports().find(x=>x.ref===ref);if(!r||r.status==='Resolved')return false;r.status='Resolved';r.resolvedAt=dateForHistory();S.opLog.unshift({at:r.resolvedAt,action:'Resolved a report',company:'Truthboard',note:`${r.ref} · ${r.kind}`});return true;}
TB.actions['report-open']=(b,ref)=>{S.reportSel=ref;render();};
TB.actions['report-resolve']=(b,ref)=>{if(resolveReport(ref)){render();toast('Marked resolved. It’s in the audit log.');}};
TB.opPages.reports={id:'oreports',label:'Reports',title:'Operator · Reports',page:reportsPage};

/* ---------- 8. accessibility ---------- */
function accessibilityPage(){
 return legalPage('accessibility','Accessibility','Our target, what we know isn’t right yet, and how to tell us.',
 lsec('target','Our target',`<p>We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.1 at level AA across Truthboard, for candidates and employers. We design for keyboard use, visible focus, screen readers and readable contrast, and test as we build.</p>`)
 +lsec('gaps','Known gaps',`<p>${ph_('Known gaps, from the accessibility audit')} Last reviewed: ${ph_('Audit date and reviewer')}.</p>`)
 +lsec('another-way','Another way to show your skills',`<p>If sharing work samples doesn’t work for you, for any reason, you can ask for another way to be considered. Reply to the employer’s email, or ask here and we’ll pass it on to the employer, who arranges it. Asking never counts against you.</p>${typeof a11yAskForm==='function'?a11yAskForm():''}`)
 +lsec('feedback','Tell us about a barrier',`<form id="a11y-form" class="sheet legal-form"><label class="field"><span>Which page?</span><input class="input" name="where" maxlength="300" placeholder="For example, My evidence"></label><label class="field"><span>What happened?</span><textarea class="input" name="detail" rows="4" required maxlength="3000"></textarea></label><label class="field"><span>Email <em>(optional)</em></span><input class="input" name="email" type="email" autocomplete="email"></label><div id="a11y-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Send feedback</button></div><p class="fine">Prototype only: this saves a local demo report. We aim to reply within ${ph_('Response time')}. Or email ${ph_('Accessibility email')}.</p></form>`));
}
legalRoute('accessibility','Accessibility',accessibilityPage);
TB.forms['a11y-form']=(f,fd)=>{const detail=String(fd.get('detail')||'').trim();if(detail.length<10){$('#a11y-error').textContent='Add a little more detail.';return;}const ref=addReport({kind:'Accessibility',where:String(fd.get('where')||'').trim(),detail,email:String(fd.get('email')||'').trim(),source:'Accessibility form'});render();toast(`Thanks. Reference ${ref}.`);};

/* ---------- 9. data retention ---------- */
function retentionPage(){
 const rows=typeof RECORDS!=='undefined'?RECORDS.map(([t,d,k])=>[esc(t),esc(d),esc(k)]):[];
 return legalPage('retention','Data retention','What we keep, for how long, and what happens when you delete your account.',
 lsec('records','Assessment and hiring records',`<p>Hiring records are kept 4 years from the later of their creation or the hiring decision, in every state, so one period applies everywhere (California’s rules on automated-decision systems set this minimum).</p>${legalTable('Retention schedule',['Record','What','How long'],rows)}`)
 +lsec('archive','The restricted archive',`<p>${typeof ARCHIVE_LINE!=='undefined'?esc(ARCHIVE_LINE):''}</p>`)
 +lsec('deletion','When a candidate deletes their account',lul(['Employers, agents and product features lose access at once, and active reveals end.','Profile, evidence and sharing choices are deleted. Hiring records move to the restricted archive.',`Backups age out within ${ph_('Backup period')}.`,`${ph_('Counsel to confirm')} how deletion requests and the 4-year rule fit together.`]))
 +lsec('logs','Audit and access logs',lul(['Every read, reveal and operator decision is logged.','Logs about a deleted candidate keep only a pseudonymous ID, not content.',`Security logs: ${ph_('Log retention period')}.`,'Company audit log: while the account is open, then 4 years.']))
 +lsec('holds','Legal holds',`<p>If the law requires us to keep something longer, for example during a legal claim, we keep only that, only as long as required. ${ph_('Counsel: legal hold process')}</p>`));
}
legalRoute('retention','Data retention',retentionPage);

/* ---------- 10. security and responsible disclosure ---------- */
function securityPage(){
 return legalPage('security','Security','How we protect data, and how to report a vulnerability.',
 lsec('practices','How we protect data',lul([`<strong>Encryption</strong> in transit and at rest. ${ph_('Owner to confirm provider details')}`,'<strong>Identity masking on the server.</strong> A candidate’s name and links are never sent to an employer’s browser before a reveal.','<strong>Access logging.</strong> Every read and reveal is recorded, and candidates see who looked.','<strong>Least privilege.</strong> People see only what their role and job need. Staff access is limited and logged.',`<strong>AI provider</strong> receives approved excerpts only, never identity. ${ph_('Counsel to confirm no-training and retention terms')}`]))
 +lsec('report','Report a vulnerability',`<p>Email <a href="mailto:hello@bfl.design">hello@bfl.design</a> (for the Truthboard code; for a running copy, contact its operator) with what you found, how to reproduce it, and its impact. We acknowledge within ${ph_('Acknowledgement time')} and keep you updated. Our <a href="./.well-known/security.txt">security.txt</a> has the same contact.</p>`)
 +lsec('safe-harbour','Safe harbour',`<p>If you act in good faith under this policy, we won’t pursue legal action against you for your research. ${ph_('Counsel to confirm')}</p>${lul(['Only access what you need to show the problem. Don’t view, change or keep other people’s data.','Don’t disrupt the service: no denial of service, spam or social engineering.','Give us reasonable time to fix it before you tell anyone else.'])}<p>${ph_('Owner to confirm: bug bounty or none')}</p>`));
}
legalRoute('security','Security',securityPage);

/* ---------- 11. acceptable use ---------- */
function acceptableUsePage(){
 return legalPage('acceptable-use','Acceptable use','What nobody may do with Truthboard.',
 lsec('employers','Employers must not',lul(['Use candidate evidence for anything other than the job it was shared for.','Try to find out who a masked candidate is, outside a reveal.','Scrape, bulk-download, copy out or resell evidence.','Use ratings as an automatic rejection or a combined score.','Share accounts, or give access to people outside the company.']))
 +lsec('candidates','Candidates must not',lul(['Upload confidential employer material, client data or trade secrets.','Upload other people’s personal information.','Share work they don’t have the right to share, or claim others’ work as their own.']))
 +lsec('everyone','Nobody may',lul(['Attack, probe or overload the service, except under the <a href="#/security">security policy</a>.','Get around limits, including the daily reveal safety limit.','Use automated access except through agent access with permission.']))
 +lsec('enforcement','What happens',`<p>We may remove content and suspend accounts that break this policy. Report a problem through <a href="#/takedown">copyright and takedown</a>.</p>`));
}
legalRoute('acceptable-use','Acceptable use',acceptableUsePage);

/* ---------- 14. license and trademark ---------- */
// Owner decision 2026-12-13: Apache License 2.0 for the code; the name and logo are unregistered (common-law) marks, shown with ™.
function licensePage(){
 return legalPage('license','License and trademark','The code is free and open source. The name and logo are ours.',
 lsec('code','The code: Apache License 2.0',`<p>Truthboard’s source code is open source under the <a href="https://www.apache.org/licenses/LICENSE-2.0" target="_blank" rel="noopener noreferrer">Apache License 2.0</a>. You may use, copy, change and distribute it, including commercially, as long as you keep the copyright and license notices and state significant changes. It includes a patent licence from contributors. It comes with no warranty.</p>`)
 +lsec('hosted','No hosted service',`<p>The Truthboard project publishes code only. It doesn’t run Truthboard for anyone, and it doesn’t collect or store anyone’s data. Organizations that run Truthboard publish their own terms and privacy notice; the <a href="#/privacy">templates</a> here are a starting point.</p>`)
 +lsec('run','Running your own copy',lul(['You can run your own copy for free under the Apache License.','You become the operator: hiring laws about automated decisions, notices, bias audits and records apply to you, not to us.','You’re responsible for your own privacy notice, security and data handling. Use the operator templates as a starting point.','The <a href="#/self-host">self-hosting guide</a> lists what you need and the steps.']))
 +lsec('trademark','The Truthboard™ name and logo',`<p>“Truthboard” and the Truthboard logo are trademarks of Big Freight Life LLC (unregistered, shown with ™). The Apache License doesn’t grant permission to use them.</p>`+lul(['You may say your software is “based on Truthboard” or “a fork of Truthboard”.','Please don’t name your product, service or domain “Truthboard” or something confusingly similar, or use the logo for your own version.','If you run a changed version for others, give it a different name and logo.']))
 +lsec('contribute','Contributing',`<p>Contributions are accepted under the same Apache License, with a sign-off on each commit (the Developer Certificate of Origin). See CONTRIBUTING.md in the repository.</p>`));
}
legalRoute('license','License and trademark',licensePage);

/* ---------- 15. responsibility and disclaimer (project) ---------- */
function responsibilityPage(){
 return legalPage('responsibility','Responsibility and disclaimer','Truthboard is software you run yourself.',
 lsec('nodata','The project stores nothing',`<p>The Truthboard project publishes source code. It doesn’t operate a service, host anyone’s data, or receive information about candidates, employers or anyone else. There are no project accounts, analytics or tracking.</p>`)
 +lsec('operator','Whoever runs it is responsible',lul(['The organization that runs a copy of Truthboard (the operator) decides how it’s used and is responsible for it.','That includes privacy notices, data security, retention, responding to data requests, and hiring laws on automated decisions, notices, bias audits and records.','The pages under “Templates for operators” are a starting point for those duties. They’re not legal advice; have your own lawyer review them.']))
 +lsec('warranty','No warranty',`<p>Truthboard is provided “as is”, without warranties or conditions of any kind, as stated in the <a href="#/license">Apache License 2.0</a>. Contributors aren’t liable for how a copy is used.</p>`)
 +lsec('design','What the design does and doesn’t do',`<p>Truthboard is designed so that no one is ranked or rejected automatically and a person makes every decision. Design choices aren’t a guarantee of legal compliance anywhere; operators must check the rules that apply to them.</p>`));
}
legalRoute('responsibility','Responsibility and disclaimer',responsibilityPage);

/* ---------- 16. code of conduct (project) ---------- */
function conductPage(){
 return legalPage('conduct','Code of conduct','How we work together on the project.',
 lsec('standard','Our standard',`<p>The project follows the <a href="https://www.contributor-covenant.org/version/2/1/code_of_conduct/" target="_blank" rel="noopener noreferrer">Contributor Covenant 2.1</a>. Be respectful and constructive; harassment, discrimination and personal attacks aren’t accepted.</p>`)
 +lsec('scope','Where it applies',`<p>In the repository, issues, pull requests, discussions and any project space, and when representing the project.</p>`)
 +lsec('report','Reporting',`<p>Report problems to <a href="mailto:hello@bfl.design">hello@bfl.design</a>. Reports are handled confidentially, and maintainers may remove content or block participants who break the code.</p>`));
}
legalRoute('conduct','Code of conduct',conductPage);

/* ---------- 12. EEO statement (on #/how-it-works) ---------- */
const EEOC_POSTER='https://www.eeoc.gov/poster';
const eeoSection=()=>`<section class="eeo" id="eeo"><h2>Equal employment opportunity</h2><p class="legal-draft">${DRAFT_LINE}</p><p>${ph_('Operator name')} supports equal employment opportunity. Assessment never uses race, colour, religion, sex, national origin, age, disability, genetic information or any other protected characteristic. Voluntary self-identification is used only for fairness audits and is never shown to employers. Employers using Truthboard remain responsible for their own hiring decisions and equal opportunity duties.</p><p><a class="link" href="${EEOC_POSTER}" target="_blank" rel="noopener">EEOC “Know Your Rights” poster</a></p></section>`;

/* ---------- 13. status ---------- */
const STATUS_PARTS=['Web app','Sign-in','Evidence processing','AI ratings','Email'];
function statusPage(){
 return legalPage('status','System status','Whether Truthboard is working right now.',
 `<p class="callout ok">${icon('check')}<span><strong>All systems operational.</strong> Simulated: this prototype doesn’t check real systems.</span></p><div class="sheet"><div class="co-list">${STATUS_PARTS.map(p=>`<div class="co-row"><div><strong>${p}</strong></div>${badge('Operational','ok')}</div>`).join('')}</div></div>`
 +lsec('history','Incident history',`<p>${ph_('Incident history')} No incidents recorded.</p>`));
}
legalRoute('status','System status',statusPage);
