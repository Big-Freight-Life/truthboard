// Instance settings (operator, #/operator/instance): who hires on this copy of Truthboard.
// Truthboard is open-source software only (owner, 2026-12-13). Whoever runs a copy is the operator.
//  - Single company (the product default for a new instance): one organization hires here. The first company set up
//    is approved automatically once its domain is verified. There's no approval queue, no "Set up your company" for a
//    second company and no suspension by approval rules.
//  - Multiple companies (a parent with subsidiaries, a staffing agency, a career center, an association): each
//    organization is approved by the operator before it can publish. This is the company review queue in company.js.
// The seeded demo is a multiple-company instance, so the existing queue demo keeps working. newInstanceSettings() is
// the product default; demoInstance() is the seeded demo. Every change goes to the operator audit log (S.opLog).
globalThis.TB??={modals:{},actions:{},forms:{}};
TB.opPages??={};
const INSTANCE_MODES={single:['Single company','One organization hires here.'],multiple:['Multiple companies','Several organizations, each approved by the operator before it can publish.']};
const INSTANCE_DEFAULT_MODE='single';
const newInstanceSettings=()=>({mode:INSTANCE_DEFAULT_MODE,parked:[]});
const demoInstance=()=>({mode:'multiple',parked:[]});
// A saved workspace from before this setting is the seeded demo.
function ensureInstance(){if(!S.instance||!INSTANCE_MODES[S.instance.mode])S.instance=demoInstance();S.instance.parked??=[];}
const instMode=()=>INSTANCE_MODES[S.instance?.mode]?S.instance.mode:INSTANCE_DEFAULT_MODE;
const instSingle=()=>instMode()==='single';
// Every company on this instance: the signed-in company once it's created, plus every other organization.
// A closed company no longer counts, so closing the only company reopens setup on a single-company instance.
const instCompanies=()=>[...(S.company&&S.company.status!=='none'&&S.coClose?.status!=='closed'?[S.company]:[]),...(S.others||[])];
const instCompany=()=>instCompanies()[0]||null;
const instCanBeSingle=()=>instCompanies().length<=1;
// On a single-company instance, a second company can't be set up.
const instSetupClosed=()=>instSingle()&&!!instCompany();
const instLog=(action,company,note)=>{(S.opLog??=[]).unshift({at:new Date().toISOString(),action,company,note});};

// Single mode: a set-up, verified company is approved without an operator review.
function instAutoApprove(){
 const c=S.company;if(!instSingle()||!c||c.status==='none'||!c.verified||c.status==='approved')return false;
 c.status='approved';c.reviewedAt=todayStr();c.note='';
 (c.reviewHistory??=[]).push(historyEvent('Company approved automatically (single-company instance)','Automatic'));
 activity('company','Company approved automatically: this Truthboard is run for one company');
 instLog('Approved automatically',c.name,'Single-company instance: approved once setup and domain verification were complete.');
 return true;
}
// Returns an error message, or '' when the setting is saved (or unchanged).
function setInstanceMode(mode){
 if(!INSTANCE_MODES[mode])return 'Choose single company or multiple companies.';
 const from=instMode();if(mode===from)return '';
 if(mode==='single'&&!instCanBeSingle())return `Single company needs one company or none on this instance. There are ${instCompanies().length} now.`;
 // Switching to single approves the remaining company, so a suspended or rejected one blocks the switch instead.
 const only=instCompany();if(mode==='single'&&only&&['suspended','rejected'].includes(only.status))return `${only.name||'The company'} is ${only.status}. Resolve that in company review before switching to single company.`;
 S.instance={...(S.instance||{}),mode};S.instance.parked??=[];
 instLog('Changed an instance setting','Companies on this instance',`${INSTANCE_MODES[from][0]} → ${INSTANCE_MODES[mode][0]}`);
 if(mode==='single')instAutoApprove();
 return '';
}
// A new instance, as the setup path makes it: the product default (single company) and no company yet.
function freshInstance(){const s=defaultState();blankCompany(s);s.others=[];s.opLog=[];s.instance=newInstanceSettings();return s;}

/* ---------- the instance settings page ---------- */
function instancePage(){
 const mode=instMode(),list=instCompanies(),co=instCompany(),canSingle=instCanBeSingle();
 const choice=m=>{const [t,d]=INSTANCE_MODES[m],off=m==='single'&&!canSingle&&mode!=='single';return `<label class="choice${off?' is-disabled':''}"><input type="radio" name="mode" value="${m}" ${m===mode?'checked':''} ${off?'disabled aria-describedby="inst-single-why"':''}><span><strong>${t}${m===INSTANCE_DEFAULT_MODE?' (default)':''}</strong><small>${d}</small></span></label>`;};
 const who=mode==='single'?(co?`<p class="fine inst-who">This Truthboard is run for <strong>${esc(co.name)}</strong>${co.domain?` (${esc(co.domain)})`:''}.</p>`:'<p class="fine inst-who">No company yet. The first company set up here is approved once its domain is verified.</p>')
  :`<p class="fine inst-who">${list.length} ${list.length===1?'company':'companies'} on this instance. ${btn('Open company review','nav',{id:'ocompanies',class:'ghost small'})}</p>`;
 const why=mode==='multiple'&&!canSingle?`<p class="fine" id="inst-single-why">Single company needs one company or none. There are ${list.length} companies here now, and switching never removes one.</p>`:'';
 const demo=`<section class="sheet inst-demo"><h2>Demo (prototype)</h2><p class="fine">The seeded demo is a multiple-company instance. A new instance starts as single company.</p><div class="row wrap">${mode==='multiple'?btn('Show as single company','inst-demo',{id:'single'}):btn('Show as multiple companies','inst-demo',{id:'multiple'})}${btn('Start a new instance','inst-demo',{id:'fresh'})}</div></section>`;
 return `${head('Instance','How this copy of Truthboard is set up.')}<form id="inst-form" class="sheet"><h2>Companies on this instance</h2><div class="choices" role="radiogroup" aria-label="Companies on this instance">${choice('single')}${choice('multiple')}</div>${who}${why}<div id="inst-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Save</button></div></form>${demo}`;
}
TB.forms['inst-form']=(f,fd)=>{const err=setInstanceMode(String(fd.get('mode')||''));if(err){const e=$('#inst-error');if(e)e.textContent=err;return;}render();toast(`Saved: ${INSTANCE_MODES[instMode()][0].toLowerCase()}.`);};
// Demo only: park the other organizations so the instance can be shown as single company, and bring them back.
TB.actions['inst-demo']=(b,id)=>{
 if(id==='fresh'){S=freshInstance();S.signedIn=true;S.role='recruiter';S.signedInAs='recruiter';go('/recruiter/company');toast('New instance: single company. Set up the company.');return;}
 if(id==='single'){
  // Park the others, and put them back if the switch is refused (a suspended or rejected company).
  const was={others:S.others||[],parked:S.instance.parked||[]};S.instance.parked=[...was.parked,...was.others];S.others=[];
  const err=setInstanceMode('single');if(err){S.others=was.others;S.instance.parked=was.parked;render();return toast(err);}
 }
 else{setInstanceMode('multiple');S.others=[...(S.others||[]),...(S.instance.parked||[])];S.instance.parked=[];}
 render();toast(`Showing a ${instSingle()?'single':'multiple'}-company instance.`);
};
// Single mode: the company review queue isn't used. A short page says so, rather than Access denied: the operator has
// the role; the page is off by an instance setting.
function instNotUsedPage(){
 const co=instCompany();
 return `${head('Company review','Not used on a single-company instance.')}<div class="sheet"><p>${co?`This Truthboard is run for <strong>${esc(co.name)}</strong>. It was approved automatically once its domain was verified.`:'The first company set up here is approved automatically once its domain is verified.'}</p><div class="row">${btn('Open instance settings','nav',{id:'oinstance'})}</div></div>`;
}
TB.opPages.companies={id:'ocompanies',label:'Companies',title:'Operator · Companies',page:()=>instSingle()?instNotUsedPage():opPage()};
TB.opPages.instance={id:'oinstance',label:'Instance',title:'Operator · Instance',page:instancePage};
// The main menu, read by shell() in app.js: single mode hides the company review queue.
TB.navFor=(role,menu)=>role==='operator'&&instSingle()?menu.filter(m=>m[2]!=='ocompanies'):menu;

/* ---------- hooks on company setup and sign-in ---------- */
const instVerifyRaw=TB.actions['verify-domain'];
TB.actions['verify-domain']=(...a)=>{instVerifyRaw(...a);if(instAutoApprove()){render();toast('Domain verified. Your company can read evidence now.');}};
const instSubmitRaw=TB.actions['submit-review'];
TB.actions['submit-review']=(...a)=>{if(instSingle())return;instSubmitRaw(...a);};
const instOpFormRaw=TB.forms['op-form'];
TB.forms['op-form']=(...a)=>{if(instSingle())return;instOpFormRaw(...a);};
// The instance setting belongs to the instance, not the account, so it survives signing in to a workspace.
const instStartRaw=TB.actions.start;
TB.actions.start=(b,id)=>{
 const [role,kind]=String(id||'').split(':');
 if(role==='recruiter'&&kind==='new'&&instSetupClosed()){toast(`This Truthboard is run for ${instCompany().name}. Sign in instead.`);go('/signin/recruiter');return;}
 const keep=S.instance,single=instSingle();
 instStartRaw(b,id);
 if(keep){S.instance=keep;if(single){S.instance.parked=[...(keep.parked||[])];S.others=[];}persist();}
};
