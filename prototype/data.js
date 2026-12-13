// Sample fixtures retained from the original prototype. No live candidate data.

/* ---------- fake data ---------- */
const DIMS=[
  {i:0,k:'ai_tool_depth',n:'AI tool depth'},
  {i:1,k:'shipped_work',n:'Shipped work'},
  {i:2,k:'ai_judgment',n:'AI judgment'},
  {i:3,k:'recency',n:'Recency'},
  {i:4,k:'custom_support_ops',n:'Support-queue automation',custom:true}
];
DIMS.forEach(d=>Object.defineProperty(d,'w',{get(){return S.w[d.i]/100}}));
const DESC0="We are hiring a rockstar Support Automation Engineer to join our young and energetic team. You must have 10+ years of experience with generative AI and strong AI experience across tools. You will build automations that triage and answer customer tickets, and work with our support leads to decide what the AI should never answer. Remote-friendly, based in Austin.";
const US_STATES=[['AL','Alabama'],['AK','Alaska'],['AZ','Arizona'],['AR','Arkansas'],['CA','California'],['CO','Colorado'],['CT','Connecticut'],['DE','Delaware'],['FL','Florida'],['GA','Georgia'],['HI','Hawaii'],['ID','Idaho'],['IL','Illinois'],['IN','Indiana'],['IA','Iowa'],['KS','Kansas'],['KY','Kentucky'],['LA','Louisiana'],['ME','Maine'],['MD','Maryland'],['MA','Massachusetts'],['MI','Michigan'],['MN','Minnesota'],['MS','Mississippi'],['MO','Missouri'],['MT','Montana'],['NE','Nebraska'],['NV','Nevada'],['NH','New Hampshire'],['NJ','New Jersey'],['NM','New Mexico'],['NY','New York'],['NC','North Carolina'],['ND','North Dakota'],['OH','Ohio'],['OK','Oklahoma'],['OR','Oregon'],['PA','Pennsylvania'],['RI','Rhode Island'],['SC','South Carolina'],['SD','South Dakota'],['TN','Tennessee'],['TX','Texas'],['UT','Utah'],['VT','Vermont'],['VA','Virginia'],['WA','Washington'],['WV','West Virginia'],['WI','Wisconsin'],['WY','Wyoming'],['DC','District of Columbia'],['AS','American Samoa'],['GU','Guam'],['MP','Northern Mariana Islands'],['PR','Puerto Rico'],['VI','U.S. Virgin Islands']];
// Truthboard is open in every US state (owner decision 2026-12-13); only the AI ratings are switched on state by state.
// ratings: whether AI ratings are on for jobs in that location: the 0–4 per-requirement scores, their confidence, the
//   meters, the "Enough evidence / Not enough evidence yet" grouping and anything derived from them. Where it's false,
//   recruiters read the cited evidence organised by requirement, with no score or grouping. Everything else (posting,
//   invites, sources, sharing work, evidence, comments, compare, reveals, interviews, results) works in every state.
//   Texas is the seeded default. Operators turn a state on or off on Operator → AI ratings by state, with a note and a
//   current (unpaused) bias audit; counsel's written sign-off for that state is still expected first, referenced from
//   docs/compliance/ (the memo itself stays in the private legal folder).
// ownReqs is the jurisdiction setting for an employer's own requirements (spec 6a, 8.5 C1, 13a):
//  'off'    own requirements can be saved, but a job that has any can't be published here;
//  'review' each own requirement needs an operator's approval against counsel's checklist before the job publishes;
//  'open'   own requirements publish without review.
// Texas and Colorado are 'review'; everywhere else is 'off'. Colorado is 'review' so the second demo job, which has its
// own requirements, stays publishable; counsel must confirm the checklist covers Colorado before this ships. Changing a
// value is a code change that goes through the merge gate, with counsel's written memo for that jurisdiction referenced
// from docs/compliance/ (register.md, jurisdiction-activation.md).
const RATINGS_STATES=['TX'],OWN_REVIEW_STATES=['TX','CO'];
// The states with AI ratings on. RATINGS_STATES is the seeded default (Texas); operators change the list on
// Operator → AI ratings by state (S.ratingsStates, judgment.js), with a note and a current bias audit. Every
// LOCS[code].ratings reads this list, so the job editor, requisitions and notices all follow it.
const ratingStateList=()=>typeof S!=='undefined'&&S&&Array.isArray(S.ratingsStates)?S.ratingsStates:RATINGS_STATES;
// Setting LOCS[code].ratings writes the same list (used by fixtures and tests); operators use setStateRatings (logged).
const locEntry=(code,o)=>Object.defineProperty(o,'ratings',{get:()=>ratingStateList().includes(code),set:v=>{const l=ratingStateList().filter(x=>x!==code);if(v)l.push(code);S.ratingsStates=l;},enumerable:true});
const LOCS=Object.fromEntries(US_STATES.map(([code,name])=>[code,locEntry(code,{label:code==='TX'?'Austin, Texas':code==='CO'?'Denver, Colorado':name,state:name,city:code==='TX'?'Austin':code==='CO'?'Denver':'',ownReqs:OWN_REVIEW_STATES.includes(code)?'review':'off'})]));
LOCS.NYC=locEntry('NYC',{label:'New York City, New York',state:'New York',city:'New York City',ownReqs:'off'});
// Whether AI ratings are on for jobs in this location. Unknown codes are off. Other modules call this exact name.
// Pay-transparency states: a job here must show its pay range on the invite page before it publishes (the invite page
// is effectively a posting). Illustrative list; counsel to confirm which states and cities apply, and when.
const PAY_TRANSPARENCY=['CA','CO','NY','NYC','WA','IL','MD','MN','HI','VT','MA','NJ','DC'];
// AI ratings pause everywhere while a model or threshold change waits for a new bias audit (judgment.js).
const ratingsPaused=()=>typeof S!=='undefined'&&S?.judge?.reaudit===true;
const ratingsOn=locCode=>LOCS[locCode]?.ratings===true&&!ratingsPaused();
const locationLabel=(code,city='')=>city?.trim()?`${city.trim()}, ${LOCS[code]?.state||''}`.replace(/, $/,''):LOCS[code]?.label||'';
const locationOptionLabel=(code,loc)=>code==='NYC'?loc.label:loc.state||loc.label;
const CANDS=[
 {id:'1193',conf:'High',n:3,src:3,direct:2,scores:[4,4,4,1,3],
  sum:'Three receipts from three sources show tools chained together with retries and a fallback model, three shipped launches with usage numbers, and a review queue for low-confidence output. All of it is from early 2024, so the recency part is low.',
  sup:['Chains several tools with retries and a fallback model (repo).','Describes three launches with usage numbers (write-up).','Sends low-confidence output to a person before it goes out (video).'],
  gap:['The newest evidence is about 2 years 8 months old.','The usage numbers are self-reported, with no outside confirmation.'],
  trust:'High. 3 receipts, 3 sources, 2 of them direct (the repo and the video).',
  rcp:['Video · YouTube · Mar 2024 · “Internal tools demo”','Repo · GitHub · Jan 2024 · “Invoice-matching assistant”','Writeup · Blog · Feb 2024 · “What we shipped in 6 months”'],
  v:[['Chains tools with retries and a fallback model.','Repo: orchestrator/','“If the primary model times out or returns an invalid tool call, retry twice, then fall back to the smaller model and log the case.”','A receipt comparing several models or approaches.'],
     ['Describes three launches with usage numbers.','Writeup ¶ 3','“Three launches in six months: invoice matching, vendor chase emails and a close checklist. Invoice matching now handles about 4,000 documents a week.”','Someone else confirming the numbers.'],
     ['Shows a review queue for low-confidence output.','Video 11:20','“Anything under 0.7 confidence goes to [hidden] for a human check before it is sent.”','An example of the person overriding the model.'],
     ['Newest evidence is about 2 years 8 months old.','Writeup, Feb 2024','Write-up dated Feb 2024.','A receipt from the last 6 months. That would score 4.'],
     ['Queue automation for finance, close to support work.','Repo README','“The assistant works the invoice exceptions queue: it matches, drafts a reply, and hands anything unclear to a person.”','Work on a customer support queue.']]},
 {id:'4821',conf:'High',n:7,src:3,direct:5,scores:[4,3,3,4,3],
  sum:'Seven receipts from three sources show a two-stage ticket router tested against three models, a rollout with before and after numbers, and a rule that sends some cases to a person. The numbers are self-reported, and a later update shows escalations rising again after a product launch.',
  sup:['Builds a two-stage router and tests it on a held-out set (video, repo).','Reports escalations falling from 18.4% to 12.7% over six weeks (write-up).','Names two kinds of question the model must not answer (video).'],
  gap:['The rollout numbers are self-reported.','A later update shows escalations rising from 12.7% to 14.1% after a product launch.','No evidence of work beyond one team.'],
  trust:'High. 7 receipts from 3 sources. The four videos count as one source. 5 of the receipts are direct.',
  rcp:['Video · YouTube · Aug 2026 · “Ticket-triage agent walkthrough”','Repo · GitHub · Jun 2026 · “Evaluation harness for support bots”','Writeup · Blog · Mar 2026 · “Escalations down 31% after a routing change”'],
  v:[['Builds a two-stage router, compares three models on a held-out set, and tunes prompts from failure cases.','Video 02:10–04:40','“I send every ticket through a small classifier first, and only the hard 12% go to the larger model.”','A receipt showing the router running against a second queue.'],
     ['Reports a rollout with before and after numbers, then a later update where the numbers partly reverse. Self-reported.','Writeup ¶ 2, Week 9 update','“Escalations to tier 2 fell from 18.4% to 12.7% over six weeks.”','Someone else confirming the numbers.'],
     ['Names two cases the model must not answer and sends them to a person.','Video 06:05','“The model never answers refund or legal questions. Those go straight to a person.”','An example of the person overriding the model.'],
     ['Newest evidence is under 3 months old.','Video, Aug 2026','Video dated Aug 14, 2026.','Already at the top score.'],
     ['Direct work on support queues. No multi-team scale shown.','Repo README','“240 labelled tickets, three models compared, scoring script and a table of every failure we found.”','Work across more than one team or queue.']]},
 {id:'3307',conf:'Medium',n:2,src:2,direct:1,scores:[3,4,2,3,2],
  sum:'Two receipts show a working helpdesk macro generator and a live demo handling real tickets. There is no comparison of approaches and little on how the person checks the model’s output.',
  sup:['Uses function calling and retrieval in a working repo.','Shows the tool handling real tickets in a video.'],
  gap:['A review step is mentioned, but no example of overriding the model.','Macro generation only, not full queue automation.'],
  trust:'Medium. 2 receipts, 2 sources, 1 direct.',
  rcp:['Repo · GitHub · Sep 2026 · “Helpdesk macro generator”','Video · Vimeo · Jan 2026 · “Prompt library tour”'],
  v:[['Uses function calling and retrieval. Does not compare alternatives.','Repo: src/agent.ts','“The agent calls search_articles first, then draft_macro with the top three results.”','A receipt comparing approaches or models.'],
     ['Live deployment shown handling real tickets.','Video 03:20','“This is live in our helpdesk right now. Agents pick the macro and edit it before sending.”','Numbers showing the effect on handling time.'],
     ['Mentions a review step. No example of overriding the model.','Video 05:45','“Agents review every macro.”','A case where the output was wrong and what the person did.'],
     ['Newest evidence is about 2 months old.','Repo, Sep 2026','Repo last updated Sep 2026.','A receipt from the last 3 months would score 4.'],
     ['Macro generation only, not full queue automation.','Repo README','“Generates reply macros. It does not close or route tickets.”','Work that routes or resolves tickets.']]},
 {id:'5590',conf:'Low',n:2,src:1,direct:1,scores:[2,2,3,4,null],
  sum:'Two videos from one channel describe personal use of a chat assistant. They explain checking answers against a source, but show nothing built or shared with other people.',
  sup:['Explains checking answers against a source before using them (video).','The evidence is recent, from October 2026.'],
  gap:['No use of tools or automation shown.','Nothing shipped to other people.','Nothing about support-queue work.'],
  trust:'Low. 2 receipts, 1 source, 1 direct. Both come from one channel.',
  rcp:['Video · YouTube · Oct 2026 · “My AI workflow”','Video · YouTube · Oct 2026 · “Prompting tips”'],
  v:[['Uses a chat assistant for drafting. No tool use shown.','Video 01:30','“I paste the ticket in and ask for a first draft.”','A receipt showing the assistant connected to other tools.'],
     ['Describes personal use, nothing shipped to others.','Video 07:10','“This is just for me, I have not rolled it out.”','Something other people use.'],
     ['Explains checking answers against a source before use.','Video 04:15','“I always check the answer against the help article before I send it.”','An example where the check caught a mistake.'],
     ['Newest evidence is under 1 month old.','Video, Oct 2026','Videos dated Oct 2026.','Already at the top score.'],
     [null,'No receipt covers this.',null,'A receipt about automating a support queue.']]}
];
const FILTERED=[
 {id:'2048',conf:'Low',n:1,src:1,direct:1,scores:[3,null,null,null,null],why:'Only 1 usable receipt. This job asks for 2 or more before the evidence says much.',
  sum:'One video shows a bot connected to a spreadsheet. That is real work, but it is too little to score most parts.',
  sup:['A working bot is shown (video).'],gap:['Only one receipt.','Four of the five parts have no evidence.'],
  trust:'Low. 1 receipt, 1 source, 1 direct.',
  rcp:['Video · YouTube · Sep 2026 · “Built a bot in a weekend”'],
  v:[['Connects a model to a spreadsheet. Shallow, but real.','Video 02:00','“It reads a row, asks the model for a category, and writes it back.”','A receipt showing more than one task or tool.'],
     [null,'No receipt covers this.',null,'A receipt about something other people use.'],
     [null,'No receipt covers this.',null,'A receipt showing how the person checks output.'],
     [null,'No receipt covers this.',null,'A dated receipt.'],
     [null,'No receipt covers this.',null,'A receipt about automating a support queue.']]},
 {id:'7712',conf:'Low',n:0,src:0,direct:0,scores:[null,null,null,null,null],why:'No usable receipts yet. Both links were private or unavailable when checked, so there is nothing to read.',
  sum:'Both links were private or unavailable when checked, so there is nothing to summarize yet.',
  sup:[],gap:['The candidate can make the links public or add others, and this will update.'],
  trust:'No usable evidence.',
  rcp:['Video · YouTube · private video','Repo · GitHub · repository not found'],v:null}
];
const CAP=12;
const it=(t,d,dims,s,hl,q)=>({t,d,dims,s,hl,q});
const GROUPS={
'4821':[
 {name:'YouTube channel “Jordan builds”',kind:'Video',pattern:'4 videos over 6 months, all on support automation. The earliest is a simple single-model router. Later ones add a labelled test set and a rule for questions the model must not answer.',items:[
  it('Ticket-triage agent walkthrough','2026-08-14',[0,2],'Two-stage router: a small classifier first, a larger model for the hard 12%. Names two kinds of question that go to a person.','Newest, and set the AI tool depth and AI judgment scores','“I send every ticket through a small classifier first, and only the hard 12% go to the larger model.”'),
  it('Evaluating the router on 240 tickets','2026-06-20',[0],'Runs three models on a labelled set and shows where each one fails.'),
  it('My first router attempt','2026-04-11',[0],'A single-model router that misroutes billing tickets. Explains why and what changed next.'),
  it('Prompting for support replies','2026-02-03',[],'General tips for drafting replies. Does not add to any score.')]},
 {name:'GitHub repo support-agent-evals',kind:'Repo',pattern:'',items:[
  it('support-agent-evals','2026-06-02',[0,4],'Test set, scoring script and failure table for a support bot.','Set the support-queue automation score','“240 labelled tickets, three models compared, scoring script and a table of every failure we found.”')]},
 {name:'Blog',kind:'Writeup',pattern:'2 posts. The first reports a rollout with before and after numbers. A later update shows the numbers moving back after a product launch.',items:[
  it('Escalations down 31% after a routing change','2026-03-09',[1],'Reports escalations to tier 2 falling from 18.4% to 12.7% over six weeks.','Set the shipped work score','“Escalations to tier 2 fell from 18.4% to 12.7% over six weeks.”'),
  it('Week 9 update','2026-07-02',[1],'Escalations crept back to 14.1% after a product launch. Explains the cause.','Weakens the shipped work score','“After the launch, escalations rose to 14.1%. The new feature brings questions the router has not seen.”')]}],
'1193':[
 {name:'GitHub repo invoice-matching assistant',kind:'Repo',pattern:'',items:[it('Invoice-matching assistant','2024-01-18',[0,4],'Orchestrator with retries and a fallback model, working an invoice exceptions queue.','Set the AI tool depth score','“If the primary model times out or returns an invalid tool call, retry twice, then fall back to the smaller model and log the case.”')]},
 {name:'YouTube',kind:'Video',pattern:'',items:[it('Internal tools demo','2024-03-05',[2],'Shows a review queue for output the model is unsure about.','Newest, and set the AI judgment score','“Anything under 0.7 confidence goes to [hidden] for a human check before it is sent.”')]},
 {name:'Blog',kind:'Writeup',pattern:'',items:[it('What we shipped in 6 months','2024-02-12',[1,3],'Three launches with usage numbers. The evidence is from early 2024.','Set the shipped work score','“Three launches in six months: invoice matching, vendor chase emails and a close checklist.”')]}],
'3307':[
 {name:'GitHub repo helpdesk-macros',kind:'Repo',pattern:'',items:[it('Helpdesk macro generator','2026-09-10',[0,4],'Searches help articles, then drafts a reply macro from the top three. Generates macros only; it does not route or close tickets.','Newest, and set the AI tool depth score','“The agent calls search_articles first, then draft_macro with the top three results.”')]},
 {name:'Vimeo',kind:'Video',pattern:'',items:[it('Prompt library tour','2026-01-22',[1,2],'Shows the tool live in a helpdesk. Says agents review every macro, with no example of a correction.','Set the shipped work score','“This is live in our helpdesk right now. Agents pick the macro and edit it before sending.”')]}],
'5590':[
 {name:'YouTube channel “AI at my desk”',kind:'Video',pattern:'2 videos in October 2026, both about personal use of a chat assistant.',items:[
  it('Prompting tips','2026-10-19',[0],'Pasting tickets into a chat assistant for a first draft. No tools or automation.','Newest','“I paste the ticket in and ask for a first draft.”'),
  it('My AI workflow','2026-10-04',[0,1,2],'Describes checking answers against a help article. Says it is for personal use only.','Set the AI judgment score','“I always check the answer against the help article before I send it.”')]}],
'2048':[
 {name:'YouTube',kind:'Video',pattern:'',items:[it('Built a bot in a weekend','2026-09-27',[0],'Connects a model to a spreadsheet: reads a row, asks for a category, writes it back.','Set the AI tool depth score','“It reads a row, asks the model for a category, and writes it back.”')]}],
'7712':[
 {name:'YouTube',kind:'Video',pattern:'',items:[{t:'Video link',d:null,bad:'the video was private'}]},
 {name:'GitHub',kind:'Repo',pattern:'',items:[{t:'Repository link',d:null,bad:'the repository was not found'}]}]
};
[...CANDS,...FILTERED].forEach(c=>{c.groups=GROUPS[c.id]||[]});
const fmtD=d=>new Date(d+'T00:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const plural=(n,w)=>n+' '+w+(n===1?'':'s');
const hash32=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0};
const neutral=list=>[...list].sort((a,b)=>hash32(JSON.stringify([S.seed,a.id]))-hash32(JSON.stringify([S.seed,b.id]))||a.id.localeCompare(b.id));
const pct=x=>Math.round(x*100)+'%';

/* ---------- state ---------- */
const initialReceipts=()=>[
 {id:'r1',kind:'Video',host:'YouTube',title:'Building a ticket-triage agent',date:'Aug 14, 2026',channel:'Your channel “Jordan builds” (linked)',
  text:'I send every ticket through a small classifier first, and only the hard 12% go to the larger model. [hidden] from the support team reviewed the failures with me each Friday.',at:'02:10–04:40',state:'suggested',ver:1,
  notes:{text:'I wrote the classifier and chose the 12% cut-off after reading a month of misrouted tickets. [hidden] ran the Friday failure reviews with me; I made the routing changes.',signal:null,state:'approved',at:'2026-08-15T15:00:00Z'}},
 {id:'r2',kind:'Repo',host:'GitHub',title:'support-agent-evals',date:'Jun 2, 2026',channel:'Owner matches github.com/jordan-example (linked)',
  text:'README: 240 labelled tickets, three models compared, scoring script and a table of every failure we found. Contributors: [hidden].',at:'README',state:'suggested',ver:1},
 {id:'r3',kind:'Writeup',host:'Blog',title:'Escalations down 31% after a routing change',date:'Mar 9, 2026',channel:'Domain matches the site you linked',
  text:'After the change, escalations to tier 2 fell from 18.4% to 12.7% over six weeks. [hidden], our support lead, signed off on the weekly numbers.',at:'Paragraph 2',state:'suggested',ver:1},
 {id:'r4',kind:'Video',host:'YouTube',title:'Prompt tricks that actually work',date:'Jan 20, 2026',channel:'Channel “AI Daily”, which you have not linked',
  text:'',at:'',state:'blocked',ver:1}
];

/* ---------- operator-console fixtures (sample companies, not real) ---------- */
const OPS_SEED=()=>[
 {id:'c1',name:'Harbor Logistics Co.',domain:'harborlogistics.example',status:'unreviewed',submittedAt:'Nov 6, 2026',verifiedAt:'Nov 5, 2026',age:'9 years',emailMatch:true,flags:[],note:'',jobs:[{title:'Dispatch Operations Lead',loc:'Houston, Texas',text:'Coordinate carriers and customer escalations across our Gulf Coast lanes. You will own the daily dispatch board and decide which exceptions need a person.'}]},
 {id:'c2',name:'Quickline Staffing',domain:'quicklinestaffing.example',status:'needs-info',submittedAt:'Nov 3, 2026',verifiedAt:'Nov 3, 2026',age:'3 months',emailMatch:false,flags:['Recruiter email domain differs from the company domain'],note:'Please confirm the recruiter works for the company and share your business registration.',jobs:[{title:'Staffing Coordinator',loc:'Dallas, Texas',text:'Match warehouse candidates to open shifts and keep client accounts informed.'}]},
 {id:'c3',name:'Redwood Freight Brokers',domain:'redwoodfb.example',status:'approved',submittedAt:'Oct 20, 2026',verifiedAt:'Oct 19, 2026',age:'14 years',emailMatch:true,flags:[],note:'',jobs:[{title:'Carrier Success Analyst',loc:'Austin, Texas',text:'Help carriers get set up, paid and unblocked. You will build small automations for the repeat questions.'}]}
];
const OP_LOG_SEED=()=>[
 {at:'2026-12-10T17:00:00Z',action:'Requirement needs changes',company:'Northfield Freight',note:'Warehouse Operations Analyst · “Exception flagging”: Say what work would show this, for example the rules that decide what gets flagged and how they were checked.'},
 {at:'2026-11-04T15:20:00Z',action:'Approved',company:'Redwood Freight Brokers',note:'Checks passed.'},
 {at:'2026-11-03T18:05:00Z',action:'Needs info',company:'Quickline Staffing',note:'Please confirm the recruiter works for the company and share your business registration.'}
];

/* ---------- other jobs for the demo company (sample, not real) ---------- */
const OTHER_JOBS=()=>({
 j2:withOwnReviewDemo({jobTitle:'Warehouse Operations Analyst',desc:'We are looking for an analyst to improve how our warehouses plan labor and track exceptions. You will build small dashboards and automations, work with shift leads to decide what the tools should flag, and show us a repo, demo or write-up of operations work you have shipped.\n\nDenver, Colorado · On site\nPay range: $85,000 to $110,000 a year.',reqs:demoReqs('j2'),w:J2_W.slice(),min:2,loc:'CO',pub:true,dirty:false,closed:false,closedAt:null,revealed:{},decisions:{},saved:[],updated:'Nov 4, 2026',city:'Denver',employmentType:'Full-time',workMode:'On-site',payMin:'85000',payMax:'110000',payPeriod:'year',openings:1}),
 j3:{jobTitle:'Carrier Success Analyst',desc:'Help carriers get set up, paid and unblocked. You will build small automations for the repeat questions, review what the AI should never answer with our support leads, and share a video, repo or write-up of AI used in real support work.\n\nAustin, Texas · Remote-friendly\nPay range: $78,000 to $98,000 a year.',reqs:demoReqs('j3'),w:[30,25,15,10,20],min:2,loc:'TX',pub:false,dirty:false,closed:true,closedAt:'Oct 22, 2026',revealed:{},decisions:{},saved:[],updated:'Oct 22, 2026',city:'Austin',employmentType:'Full-time',workMode:'Remote',payMin:'78000',payMax:'98000',payPeriod:'year',openings:1}
});
