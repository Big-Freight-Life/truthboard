// The agent and the judgment model: two operator pages (TB.opPages), plus the agent's two recruiter-side helpers.
// Truthboard is open-source only. The operator runs the copy and owns its keys, model and data sources, so both pages
// live in the operator console. Mirrors packages/judgment (read, not imported):
//  - model.ts: JEV_MODEL "jev-1.14.0" (TypeSafe System One); questions/v1.ts: QUESTION_SET_VERSION 1 and its groups.
//  - noul.ts: decideNoul, yes above 0.7, no below 0.3, otherwise unsettled. rubric.ts: supported only when evidence
//    and support are both yes, otherwise no_evidence. Unsettled is always a gap, never a low rating.
//  - state.ts: state builders take already-masked text and reject anything still holding a hidden term, a link or an
//    email. Here a rejected item is held, never sent.
// The agent page (#/operator/agent) has tabs: Job description, Criteria, Evidence gathering (the three assistants, each
// with sections General, Instructions, Knowledge, Tools, Guardrails, Model, Tests, Versions), Masking and Run history.
// The judgment model page (#/operator/judgment) is separate: question set versions with drafts, and an evaluation set.
// The company house style (Admin → Settings → Writing style) feeds the job description assistant only.
// Rules: no network calls, no key fields (keys come from the server environment), no rating sort or ranking, masked
// ids only. This is not the user MCP agent access in agents.js; that's a different thing.
// Recruiter side: "Suggest rubric levels" on a role requirement (hooked into reqFlag, requirements.js), job-text
// findings (hooked into enhFindings, enhance.js) and the job description assistant sheet (hooked into reqEditor, and
// repainted through paintJobChanges, enhance.js). Every suggestion is a draft until the recruiter accepts it.
globalThis.TB??={modals:{},actions:{},forms:{}};
TB.opPages??={};

/* ---------- shared ---------- */
const JD_MODELS=[['a','Placeholder model A'],['b','Placeholder model B'],['c','Placeholder model C']];
const JD_KEY_LINE='Its key is read from the server environment. It’s never entered here.';
const jdModelSelect=(name,cur,label)=>`<label class="field"><span>${label}</span><select name="${name}">${JD_MODELS.map(([v,l])=>`<option value="${v}" ${v===cur?'selected':''}>${l}</option>`).join('')}</select><small>${JD_KEY_LINE}</small></label>`;
const jdLocked=lines=>`<ul class="jd-locked">${lines.map(l=>`<li>${icon('lock')}<span>${l}</span></li>`).join('')}</ul>`;
const jdSwitch=(name,on,title,desc='',disabled=false)=>`<label class="switch"><input type="checkbox" name="${name}" ${on?'checked':''} ${disabled?'disabled':''}><span class="knob" aria-hidden="true"></span><span><strong>${title}</strong>${desc?`<small>${desc}</small>`:''}</span></label>`;
const jdErr=(id,msg)=>{const e=$('#'+id);if(e)e.textContent=msg;};
const jdOn=v=>v===true||v==='on'||v==='true';
function jdLog(page,what,note=''){
 const at=new Date().toISOString();
 (S.aiLog??=[]).unshift({at,page,what,note});
 (S.opLog??=[]).unshift({at,action:what,company:page==='judgment'?'Judgment model':page==='states'?'AI ratings by state':'Agent',note});
}
const jdHistory=page=>{const rows=(S.aiLog||[]).filter(x=>x.page===page);return `<section class="sheet"><h2>Change history</h2>${rows.length?`<div class="timeline">${rows.map(a=>`<article class="tl"><span class="tl-ico">${icon('info')}</span><div><h3>${esc(a.what)}</h3><p>${esc(a.note||'No note.')}</p></div><time datetime="${a.at}">${prettyTime(a.at)}</time></article>`).join('')}</div>`:'<p class="fine">No changes yet.</p>'}</section>`;};

/* ---------- agent settings ---------- */
const AGENT_SOURCES=[['repos','GitHub and GitLab repositories','Public repos the candidate linked.'],['portfolio','Portfolio websites','Pages on a site the candidate linked.'],['video','Video pages','Captions and descriptions of videos the candidate linked.'],['docs','Uploaded documents','Files the candidate uploaded.'],['linkedin','LinkedIn profile import','The profile export the candidate chose to import.']];
const AGENT_SOURCE_RULES=['Reads only links the candidate supplied','Never searches the open web about a person','Respects robots.txt and each site’s terms','All fetching goes through the egress package'];
// [key, label, min, max, unit]
const AGENT_LIMITS=[['pages','Pages per source',1,50,'pages'],['fileMb','Max file size',1,50,'MB'],['timeoutS','Fetch timeout',5,60,'seconds'],['rpm','Requests per minute',1,120,'requests'],['recheckDays','Re-check changed evidence every',7,180,'days'],['excerptMax','Max excerpt length',100,1200,'characters']];
const CRIT_CHECKS=[['age','Age wording',true],['pay','Missing pay range',true],['contradiction','Contradiction',false],['vague','Vague requirement',false]];
const JDA_CHECKS=[['plain','Plain language'],['sentences','Sentence length'],['jargon','Jargon and acronyms explained'],['sections','Responsibilities and requirements separated'],['mustnice','Must-have and nice-to-have separated'],['repeat','No requirement repeated'],['alignment','Description and requirements match'],['inflated','Inflated requirements'],['trends','Role trends']];
const JDA_FAMILIES={support:['Support automation',/\b(support|tickets?|helpdesk|customer service)\b/i],ops:['Operations analytics',/\b(operations|warehouses?|logistics|labor)\b/i],success:['Customer success',/\b(customer success|carrier success|onboarding|account management)\b/i]};
const jdDaysAgo=n=>isoDay(new Date(Date.now()-n*864e5));
// Placeholder entries: the operator replaces the [Source] placeholders with the real reference they rely on.
const seedTrends=()=>[
 {id:'t1',family:'support',trend:'Many support automation roles now list evaluating AI output. Consider whether that’s part of this job.',source:'[Source: job-posting study]',url:'https://example.org/source-1',reviewed:jdDaysAgo(45),placeholder:true},
 {id:'t2',family:'ops',trend:'Operations analyst roles increasingly list building small automations alongside reporting. Consider whether this job includes that.',source:'[Source: industry report]',url:'https://example.org/source-2',reviewed:jdDaysAgo(80),placeholder:true},
 {id:'t3',family:'support',trend:'Some support roles now list writing the rules for when AI hands a case to a person. Consider whether that’s part of this job.',source:'[Source: practitioner survey]',url:'https://example.org/source-3',reviewed:jdDaysAgo(230),placeholder:true},
 {id:'t4',family:'success',trend:'Customer success roles increasingly list using AI to summarize account history. Consider whether that’s part of this job.',source:'[Source: role guide]',url:'https://example.org/source-4',reviewed:jdDaysAgo(20),placeholder:true}];
const agentDefaults=()=>({
 sources:{repos:true,portfolio:true,video:true,docs:true,linkedin:false},
 limits:{pages:20,fileMb:10,timeoutS:15,rpm:30,recheckDays:30,excerptMax:600},
 extractModel:'a',
 criteria:{on:true,checks:{contradiction:true,vague:true},model:'a'},
 jda:{on:true,checks:Object.fromEntries(JDA_CHECKS.map(([k])=>[k,true])),reviewMonths:6,model:'a'},
 trends:seedTrends()});
function agentCfg(){
 const d=agentDefaults(),c=S.agentCfg??={};
 for(const k of Object.keys(d))if(c[k]===undefined)c[k]=d[k];
 c.criteria.checks??={...d.criteria.checks};c.jda.checks??={...d.jda.checks};
 return c;
}
const criteriaOn=()=>agentCfg().criteria.on===true;
const jdaOn=()=>agentCfg().jda.on===true;
const jdaCheck=k=>jdaOn()&&agentCfg().jda.checks[k]!==false;
const critCheck=k=>criteriaOn()&&agentCfg().criteria.checks[k]!==false;

// Returns an error, or '' when saved. values: {sources:{k:bool}, limits:{k:number|string}, extractModel}
function setAgentGather(values){
 const c=agentCfg(),limits={};
 for(const [k,l,lo,hi,u] of AGENT_LIMITS){
  const raw=values.limits?.[k],n=Number(raw);
  if(raw===''||raw==null||!Number.isInteger(n)||n<lo||n>hi)return `${l} must be a whole number from ${lo} to ${hi} ${u}.`;
  limits[k]=n;
 }
 const model=values.extractModel??c.extractModel;if(!JD_MODELS.some(([v])=>v===model))return 'Choose an extraction model.';
 const sources=Object.fromEntries(AGENT_SOURCES.map(([k])=>[k,!!values.sources?.[k]]));
 const changed=[...AGENT_LIMITS.filter(([k])=>c.limits[k]!==limits[k]).map(([k,l,,,u])=>`${l}: ${c.limits[k]} → ${limits[k]} ${u}`),...AGENT_SOURCES.filter(([k])=>!!c.sources[k]!==sources[k]).map(([k,l])=>`${l}: ${sources[k]?'on':'off'}`),...(model!==c.extractModel?[`Extraction model: ${JD_MODELS.find(m=>m[0]===model)[1]}`]:[])];
 if(!changed.length)return '';
 Object.assign(c,{limits,sources,extractModel:model});
 jdLog('agent','Changed evidence gathering',changed.join('; '));
 return '';
}
function setCriteria(values){
 const c=agentCfg().criteria,model=values.model??c.model;if(!JD_MODELS.some(([v])=>v===model))return 'Choose a suggestion model.';
 const next={on:!!values.on,checks:{contradiction:!!values.checks?.contradiction,vague:!!values.checks?.vague},model};
 if(JSON.stringify(next)===JSON.stringify({on:c.on,checks:c.checks,model:c.model}))return '';
 agentCfg().criteria=next;
 jdLog('agent','Changed the criteria assistant',`${next.on?'On':'Off'}; contradiction ${next.checks.contradiction?'on':'off'}; vague requirement ${next.checks.vague?'on':'off'}`);
 return '';
}
function setJda(values){
 const c=agentCfg().jda,model=values.model??c.model,m=Number(values.reviewMonths);
 if(!Number.isInteger(m)||m<1||m>24)return 'Trend review period must be a whole number from 1 to 24 months.';
 if(!JD_MODELS.some(([v])=>v===model))return 'Choose a suggestion model.';
 const next={on:!!values.on,checks:Object.fromEntries(JDA_CHECKS.map(([k])=>[k,!!values.checks?.[k]])),reviewMonths:m,model};
 if(JSON.stringify(next)===JSON.stringify({on:c.on,checks:c.checks,reviewMonths:c.reviewMonths,model:c.model}))return '';
 agentCfg().jda=next;
 jdLog('agent','Changed the job description assistant',`${next.on?'On':'Off'}; review period ${m} months; checks: ${JDA_CHECKS.filter(([k])=>next.checks[k]).map(([,l])=>l.toLowerCase()).join(', ')||'none'}`);
 return '';
}

/* ---------- role trends reference ---------- */
const jdaStale=(t,months=agentCfg().jda.reviewMonths)=>{if(!validDay(t.reviewed))return true;const d=new Date(t.reviewed+'T12:00:00');d.setMonth(d.getMonth()+months);return d<new Date();};
const trendStatus=t=>t.retired?'Retired':jdaStale(t)?'Needs review':'Current';
// Returns an error, or '' when saved. Trend lines may not state statistics: they say what changed and cite the source.
function saveTrend(v){
 const trend=String(v.trend||'').trim(),source=String(v.source||'').trim(),url=String(v.url||'').trim(),reviewed=String(v.reviewed||'').trim();
 if(!JDA_FAMILIES[v.family])return 'Choose a role family.';
 if(trend.length<20)return 'Describe the trend in a sentence.';
 if(/\d\s*%|\bpercent\b|\b\d+\s*(?:in|out of)\s*\d+\b/i.test(trend))return 'Leave statistics out of the trend line. Link the source instead.';
 const hit=personWording({n:trend,desc:''});if(hit)return `“${hit.word}” is about ${hit.what}, not the work. Describe how the work is changing.`;
 if(!source)return 'Name the source.';
 if(!/^https?:\/\/[^\s]+\.[^\s]+$/i.test(url))return 'Enter the source’s web address, starting with https://.';
 if(!validDay(reviewed)||daysUntil(reviewed)>0)return 'Enter the date it was last reviewed, today or earlier.';
 const list=agentCfg().trends,old=v.id?list.find(t=>t.id===v.id):null;
 if(v.id&&!old)return 'That entry no longer exists.';
 const row={family:v.family,trend,source,url,reviewed,placeholder:false};
 if(old){Object.assign(old,row);jdLog('agent','Edited a role trend',`${JDA_FAMILIES[row.family][0]}: ${trend}`);}
 else{list.push({id:'t'+Date.now().toString(36),...row});jdLog('agent','Added a role trend',`${JDA_FAMILIES[row.family][0]}: ${trend}`);}
 return '';
}
function retireTrend(id){const t=agentCfg().trends.find(x=>x.id===id);if(!t)return;t.retired=!t.retired;jdLog('agent',t.retired?'Retired a role trend':'Restored a role trend',t.trend);}
function reviewTrend(id){const t=agentCfg().trends.find(x=>x.id===id);if(!t)return;t.reviewed=isoDay();jdLog('agent','Marked a role trend reviewed',`${t.trend} · source ${t.source}`);}

/* ---------- masking: hidden terms and the check (mirrors state.ts) ---------- */
const jdNorm=v=>String(v).normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu,'').toLowerCase();
const JD_IDENT_RE=/\b(?:[a-z][a-z\d+.-]*:\/\/|www\.)|[\w.+-]+@[\w.-]+|\b[a-z\d-]+\.[a-z]{2,}\b/i;
// Demo profiles. Their identity never leaves this list: the page shows masked ids and term counts only.
const JD_PROFILES={
 '5530':{name:'Dana Okafor',emails:['dana.okafor@example.com'],handles:['@dokafor'],employers:['Northgate Couriers'],links:['github.com/dokafor','danaokafor.dev']},
 '6214':{name:'Sam Whitlock',emails:['sam.w@example.net'],handles:['@swhitlock'],employers:['Brightwater Logistics'],links:['gitlab.com/swhitlock']},
 '7048':{name:'Priya Natarajan',emails:['priya.n@example.org'],handles:['@pnatarajan'],employers:['Lakeside Parcel'],links:['pnatarajan.example.org']},
 '8120':{name:'Lee Marlowe',emails:['lee.m@example.com'],handles:['@lmarlowe'],employers:['Copperline Freight'],links:['github.com/lmarlowe']}};
const HIDDEN_KINDS=[['name','Name'],['emails','Emails'],['handles','Handles'],['employers','Employer names'],['links','Links']];
function hiddenTerms(p){
 const parts=String(p.name||'').split(/\s+/).filter(x=>x.length>=3);
 return {name:[p.name,...parts].filter(Boolean),emails:p.emails||[],handles:(p.handles||[]).flatMap(h=>[h,h.replace(/^@/,'')]),employers:p.employers||[],links:p.links||[]};
}
const allHidden=p=>Object.values(hiddenTerms(p)).flat();
// '' when the text may be sent, otherwise why it's held.
function maskReason(text,terms){
 const n=jdNorm(text);
 if(JD_IDENT_RE.test(n))return 'A link, email or web address';
 if(terms.some(t=>!String(t).trim()||n.includes(jdNorm(t))))return 'A hidden term from the profile';
 return '';
}
const JD_ITEMS=[
 {id:'ex-5530-1',run:'r-104',cid:'5530',src:'Video',text:'Anything under 0.7 confidence goes to [hidden] for a human check before it is sent.'},
 {id:'ex-5530-2',run:'r-104',cid:'5530',src:'Repo',text:'Dana Okafor wrote the routing rules for the exceptions queue.'},
 {id:'ex-5530-3',run:'r-104',cid:'5530',src:'Write-up',text:'The full test set and its results are on danaokafor.dev for anyone to check.'},
 {id:'ex-6214-1',run:'r-103',cid:'6214',src:'Repo',text:'The dashboard tracks late loads by lane and is checked each morning by shift leads.'},
 {id:'ex-6214-2',run:'r-103',cid:'6214',src:'Document',text:'Built while on the planning team at Brightwater Logistics.'},
 {id:'ex-7048-1',run:'r-102',cid:'7048',src:'Video',text:'The classifier sends unclear tickets to a person and logs why.'},
 {id:'ex-7048-2',run:'r-102',cid:'7048',src:'Repo',text:'Each failed answer is added to the test set before the next release.'}];
const itemReason=i=>maskReason(i.text,allHidden(JD_PROFILES[i.cid]));
const heldItems=()=>JD_ITEMS.filter(i=>itemReason(i));
const jdAgo=h=>new Date(Date.now()-h*36e5).toISOString();
const JD_RUNS=[{id:'r-104',at:jdAgo(1),cid:'5530',sources:['Repo','Video','Write-up']},{id:'r-103',at:jdAgo(5),cid:'6214',sources:['Repo','Document']},{id:'r-102',at:jdAgo(26),cid:'7048',sources:['Video','Repo']},{id:'r-101',at:jdAgo(29),cid:'8120',sources:['Repo'],queued:true}];

/* ---------- rubric anchors (criteria assistant) ---------- */
// Levels 0–4, the five anchors rubricQuestions(anchors) takes. Each describes evidence, never the person.
// Deterministic simulated text. Returns null when the requirement's own wording is about the person.
function suggestAnchors(r){
 if(!r||!String(r.n||'').trim()||personWording(r))return null;
 const name=String(r.n).trim().replace(/\s+/g,' '),topic=name.toLowerCase();
 return {n:name.charAt(0).toUpperCase()+name.slice(1),desc:String(r.desc||'').trim()||`A repo, demo or write-up that shows ${topic}.`,anchors:[
  `No approved excerpt shows ${topic}.`,
  `An excerpt mentions ${topic} but doesn’t show the work.`,
  `One piece of work shows ${topic}, with little on how it was done or checked.`,
  `Work shows ${topic} in detail: what was built, how it was checked and what happened.`,
  `More than one piece of work shows ${topic}, with checked results other people rely on.`]};
}
const anchorDrafts=()=>S.anchorDrafts??={};
function startAnchors(rid){
 if(!criteriaOn()||S.closed)return 'The criteria assistant is off.';
 if(!toolOn('criteria','propose'))return 'The criteria assistant isn’t allowed to propose edits.';
 const r=reqsOf(S).find(x=>x.id===rid);if(!r||isCore(r))return 'That requirement isn’t yours to edit.';
 const s=suggestAnchors(r);if(!s)return personWording(r)?'Describe the work, not the person, before asking for rubric levels.':'Name the requirement first.';
 anchorDrafts()[rid]={...s,anchors:Array.isArray(r.anchors)&&r.anchors.length===5?[...r.anchors]:s.anchors};
 return '';
}
// Applies the draft. Nothing changes on the requirement until this runs.
function acceptAnchors(rid){
 const d=anchorDrafts()[rid];if(!d)return 'There’s no draft to accept.';
 const parts=[d.n,d.desc,...d.anchors].map(x=>String(x??'').trim());
 if(parts.some(x=>!x)||d.anchors.length!==5)return 'Fill in the requirement, what counts as evidence and all five levels.';
 for(const p of parts){const hit=personWording({n:p,desc:''});if(hit)return `“${hit.word}” is about ${hit.what}, not the work. Levels describe evidence, never the person.`;}
 const i=reqsOf(S).findIndex(x=>x.id===rid);if(i<0||isCore(reqsOf(S)[i]))return 'That requirement no longer exists.';
 const prev=reqsOf(S)[i],changed=Array.isArray(prev.anchors)&&prev.anchors.length===5&&(prev.anchors.join('\n')!==parts.slice(2).join('\n')||prev.n!==parts[0]||prev.desc!==parts[1]);
 changeReqs(rs=>{Object.assign(rs[i],{n:parts[0],desc:parts[1],anchors:parts.slice(2)},changed?{reevalAt:new Date().toISOString()}:{});});
 // New levels: ratings made against the old ones aren't shown; candidates are re-evaluated against the new levels.
 if(changed){if(typeof markReeval==='function')markReeval();if(typeof activity==='function')activity('job',`Rubric levels changed for “${parts[0]}”: candidates are being re-evaluated against the new levels`);}
 delete anchorDrafts()[rid];
 return '';
}
function anchorBlock(r){
 if(!criteriaOn()||isCore(r)||!r.id)return '';
 const d=anchorDrafts()[r.id],rid=esc(r.id);
 if(d&&!S.closed)return `<div class="jd-anchors" data-anchor-draft="${rid}"><p class="fine"><strong>Draft from the criteria assistant.</strong> Edit it, then accept. Nothing changes until you do.</p><label class="field"><span>Requirement</span><input class="input" data-adraft="n" data-rid="${rid}" value="${esc(d.n)}" maxlength="60"></label><label class="field"><span>What counts as evidence</span><input class="input" data-adraft="desc" data-rid="${rid}" value="${esc(d.desc)}" maxlength="160"></label>${d.anchors.map((a,k)=>`<label class="field"><span>Level ${k}</span><input class="input" data-adraft="a${k}" data-rid="${rid}" value="${esc(a)}" maxlength="160"></label>`).join('')}<div class="error" id="anchor-err-${rid}" role="alert">${esc(S.anchorErr?.[r.id]||'')}</div><div class="row">${btn('Accept','anchor-accept',{id:r.id,class:'primary small'})}${btn('Discard','anchor-discard',{id:r.id,class:'ghost small'})}</div></div>`;
 const can=!S.closed&&!!String(r.n||'').trim()&&!personWording(r);
 const has=Array.isArray(r.anchors)&&r.anchors.length===5;
 return `<div class="jd-anchors">${has?`<details><summary class="fine">Rubric levels accepted</summary><ol class="jd-levels" start="0">${r.anchors.map(a=>`<li>${esc(a)}</li>`).join('')}</ol></details>`:''}${S.closed?'':btn(has?'Edit rubric levels':'Suggest rubric levels','anchor-suggest',{id:r.id,class:'ghost small',disabled:!can})}</div>`;
}
TB.actions['anchor-suggest']=(b,rid)=>{const err=startAnchors(rid);if(err)return void toast(err);render();};
TB.actions['anchor-discard']=(b,rid)=>{delete anchorDrafts()[rid];if(S.anchorErr)delete S.anchorErr[rid];render();};
TB.actions['anchor-accept']=(b,rid)=>{const err=acceptAnchors(rid);(S.anchorErr??={})[rid]=err;if(err){jdErr('anchor-err-'+rid,err);return;}delete S.anchorErr[rid];toast('Rubric levels accepted.');};
if(typeof document!=='undefined')document.addEventListener('input',e=>{
 const t=e.target;if(!t?.dataset||t.dataset.adraft===undefined)return;
 const d=anchorDrafts()[t.dataset.rid];if(!d)return;const k=t.dataset.adraft;
 if(k==='n'||k==='desc')d[k]=t.value;else d.anchors[Number(k.slice(1))]=t.value;
});
// Hook: the requirement row's flag area also carries the rubric-levels action.
const jdReqFlagRaw=reqFlag;
reqFlag=r=>jdReqFlagRaw(r)+anchorBlock(r);

/* ---------- job-text checks (criteria assistant) ---------- */
// Age wording and missing pay range are the job's own findings (age, pay, pay-show) and always run. The assistant
// adds the two job-text questions those don't cover: contradiction and vague requirement.
const JD_CONTRA=[[/\bremote\b/i,/\bon[- ]?site\b|\bin[- ]office\b/i],[/\b(entry[- ]level|junior)\b/i,/\b(senior|\d{1,2}\+?\s*years)\b/i],[/\bpart[- ]time\b/i,/\bfull[- ]time\b/i]];
const JD_VAGUE=/\b(strong|excellent|solid|great|various|etc\.?|as needed|familiarity with|exposure to)\b/i;
function criteriaFindings(){
 if(!criteriaOn())return [];
 const out=[],desc=S.desc||'';
 if(critCheck('contradiction'))for(const [a,b] of JD_CONTRA){const x=desc.match(a),y=desc.match(b);if(x&&y){out.push({id:'jt-contradiction',title:'Two lines in the job text conflict',text:`The description says “${esc(x[0])}” and “${esc(y[0])}”. Keep the one that’s true.`});break;}}
 if(critCheck('vague')){
  const m=desc.match(JD_VAGUE);if(m)out.push({id:'jt-vague-desc',title:'Make the wording specific',text:`“${esc(m[0])}” doesn’t say what work would show it. Name the work instead.`});
  reqsOf(S).forEach((r,i)=>{if(isCore(r))return;const v=`${r.n} ${r.desc}`.match(JD_VAGUE);if(v)out.push({id:'jt-vague-'+i,title:'Make the requirement specific',text:`Requirement ${i+1} (“${esc(r.n)}”) uses “${esc(v[0])}”. Say what work would show it.`});});
 }
 return out;
}
const jdEnhRaw=typeof enhFindings==='function'?enhFindings:()=>[];
enhFindings=()=>[...jdEnhRaw(),...criteriaFindings()];

/* ---------- job description assistant ---------- */
const JDA_PLAIN=[[/\butili[sz]e\b/i,'use'],[/\bleverage\b/i,'use'],[/\bin order to\b/i,'to'],[/\bfacilitate\b/i,'help'],[/\bsynerg\w*\b/i,'joint work']];
const JDA_ACRO={SLA:'service-level agreement',SLAs:'service-level agreements',KPI:'key performance indicator',KPIs:'key performance indicators',ATS:'applicant tracking system',LLM:'large language model',LLMs:'large language models',ETL:'extract, transform and load',QA:'quality assurance',CRM:'customer relationship management',WMS:'warehouse management system',API:'application programming interface',APIs:'application programming interfaces',SQL:'a database query language'};
const JDA_KNOWN=new Set(['AI','US','USD','UK','EU','OK','FAQ']);
const JDA_RESP=/\b(you will|you'll|you would|your work|responsib\w*)\b/i;
const JDA_REQ=/\b(must|required|you have|you bring|experience (?:with|in)|\d+\+?\s*years?|degree|proficien\w*)\b/i;
const JDA_NICE=/\b(nice to have|a plus|bonus|preferred|ideally)\b/i;
const JDA_INFLATED=/\b(bachelor'?s|master'?s|(?:college )?degree|ph\.?d\.?|\d+\+?\s*years?(?: of experience)?)\b/i;
const jdaSentences=t=>(t.match(/[^.!?]+[.!?]*/g)||[]).map(s=>s.trim()).filter(Boolean);
const jdaKeyOf=s=>s.toLowerCase().replace(/[^a-z\d ]/g,'').replace(/\s+/g,' ').trim();
const capFirst=s=>s.charAt(0).toUpperCase()+s.slice(1);
const jdaParts=()=>String(S.desc||'').split(/(\n\s*\n)/);
// One paragraph's review: its issues and a suggested rewrite (null when there's nothing to rewrite or the paragraph
// has person wording, which the job's own findings flag first). seen: sentence keys from earlier paragraphs.
// The company's Writing style shapes every rewrite, deterministically (no model is called):
//  plain  drops filler words and splits sentences over 20 words at a natural break;
//  warm   opens the first paragraph with a welcoming line and softens “You must”;
//  formal spells out contractions.
// Words to prefer replace their listed near-synonyms. A swap that would bring in person, age or protected-characteristic
// wording is skipped, and the final rewrite still goes through the same personWording check.
const HS_FILLER=/\b(?:really|very|actually|basically|just)\s+/gi;
const HS_SPLIT=[/,\s+and\s+/,/;\s+/,/,\s+so\s+/,/,\s+but\s+/,/\s+and\s+/];
const HS_OPENER='We’d love to hear from you.';
const HS_CONTRACT=[[/\byou’ll\b|\byou'll\b/gi,'you will'],[/\bwe’re\b|\bwe're\b/gi,'we are'],[/\bwe’ll\b|\bwe'll\b/gi,'we will'],[/\bdon’t\b|\bdon't\b/gi,'do not'],[/\bit’s\b|\bit's\b/gi,'it is'],[/\bcan’t\b|\bcan't\b/gi,'cannot'],[/\byou’re\b|\byou're\b/gi,'you are']];
const HS_SYNONYMS={shipped:['delivered','launched','released'],checked:['verified','validated'],use:['utilize','leverage'],help:['facilitate','assist'],build:['construct','develop'],'your work':['your deliverables','your output'],team:['squad','crew'],plan:['strategize']};
const hsCase=(from,to)=>from[0]===from[0].toUpperCase()?capFirst(to):to;
function hsSplitLong(sentence){
 const n=sentence.split(/\s+/).length;if(n<=20)return [sentence];
 for(const re of HS_SPLIT){const m=sentence.match(re);if(!m)continue;const a=sentence.slice(0,m.index).trim(),b=sentence.slice(m.index+m[0].length).trim();if(a.split(/\s+/).length<5||b.split(/\s+/).length<4)continue;return [a.replace(/[,;]$/,'')+'.',capFirst(b)];}
 return [sentence];
}
function hsApply(t,idx,hs=houseStyle()){
 const notes=[],tone=HS_TONES.find(x=>x[0]===hs.tone)?.[1]||'';let out=t;
 if(hs.tone==='plain'){
  const before=out;out=out.replace(HS_FILLER,'');
  out=out.split(/(\n\n)/).map(seg=>seg==='\n\n'?seg:jdaSentences(seg).flatMap(hsSplitLong).join(' ')).join('');
  if(out!==before)notes.push(`Tone (${tone}): shorter sentences, no filler words.`);
 }else if(hs.tone==='warm'){
  const before=out;out=out.replace(/\bYou must have\b/g,'You’ll need').replace(/\bYou must\b/g,'You’ll need to');const soft=out!==before;
  const open=idx===0&&!!out.trim()&&!out.startsWith(HS_OPENER);if(open)out=`${HS_OPENER} ${out}`;
  if(open||soft)notes.push(`Tone (${tone}): ${[open?'a welcoming opener':'',soft?'a softer “must”':''].filter(Boolean).join(' and ')}.`);
 }else if(hs.tone==='formal'){
  const before=out;for(const [re,to] of HS_CONTRACT)out=out.replace(re,m=>hsCase(m,to));
  if(out!==before)notes.push(`Tone (${tone}): contractions spelled out.`);
 }
 for(const w of hs.prefer||[]){
  const syn=HS_SYNONYMS[String(w).toLowerCase()];if(!syn||personWording({n:w,desc:''}))continue;
  for(const x of syn){const re=new RegExp(`\\b${jdReEsc(x)}\\b`,'gi');if(!re.test(out))continue;const next=out.replace(re,m=>hsCase(m,w));if(personWording({n:next,desc:''})&&!personWording({n:out,desc:''}))continue;notes.push(`Preferred word: “${x}” → “${w}”.`);out=next;}
 }
 return {text:out,notes};
}
function jdaReviewPara(p,seen,fullDesc,idx=-1){
 const issues=[];let t=p;
 if(!p.trim())return {issues,rewrite:null};
 if(jdaCheck('plain'))for(const [re,to] of JDA_PLAIN){const m=t.match(re);if(m){issues.push(`Plain language: “${m[0]}” → “${to}”.`);t=t.replace(re,m[0][0]===m[0][0].toUpperCase()?capFirst(to):to);}}
 if(jdaCheck('jargon')){
  const done=new Set();
  for(const m of t.matchAll(/\b[A-Z]{2,5}s?\b/g)){
   const a=m[0];if(JDA_KNOWN.has(a)||done.has(a)||fullDesc.includes(`${a} (`)||fullDesc.includes(`(${a})`))continue;done.add(a);
   if(JDA_ACRO[a]){issues.push(`Explain “${a}” the first time it appears.`);t=t.replace(new RegExp(`\\b${a}\\b`),`${a} (${JDA_ACRO[a]})`);}
   else issues.push(`Explain “${a}” the first time it appears.`);
  }
 }
 let ss=jdaSentences(t);
 if(jdaCheck('sentences'))ss=ss.flatMap((s,k)=>{const n=s.split(/\s+/).length;if(n<=28)return [s];issues.push(`Sentence ${k+1} has ${n} words. Aim for under 25.`);const cut=s.search(/,\s+and\s+|;\s+/);if(cut<0)return [s];const rest=s.slice(cut).replace(/^[,;]\s+(?:and\s+)?/,'');return [s.slice(0,cut).trim()+'.',capFirst(rest)];});
 if(jdaCheck('repeat')){const kept=[];for(const s of ss){const k=jdaKeyOf(s);if(k&&seen.has(k)){issues.push(`“${s}” repeats an earlier line.`);continue;}if(k)seen.add(k);kept.push(s);}ss=kept;}
 const main=[],req=[],nice=[];for(const s of ss)(JDA_NICE.test(s)?nice:JDA_REQ.test(s)?req:main).push(s);
 const mixedRR=jdaCheck('sections')&&main.some(s=>JDA_RESP.test(s))&&req.length>0,mixedMN=jdaCheck('mustnice')&&nice.length>0&&(req.length>0||main.length>0);
 if(mixedRR)issues.push('What the person will do and what the role needs are mixed. Give each its own paragraph.');
 if(mixedMN)issues.push('Must-haves and nice-to-haves are mixed. List nice-to-haves on their own.');
 if(mixedRR||mixedMN){const out=[];if(main.length)out.push(main.join(' '));if(req.length)out.push(mixedRR?'What the role needs: '+req.join(' '):req.join(' '));if(nice.length)out.push('Nice to have: '+nice.join(' '));t=out.join('\n\n');}
 else t=ss.join(' ');
 if(t.trim()){const st=hsApply(t,idx);t=st.text;issues.push(...st.notes);}
 // Guard: never suggest wording about the person. A paragraph with person wording gets no rewrite until it's fixed.
 if(personWording({n:p,desc:''}))return {issues:[...issues,'Fix the wording flagged in the clarity check first. Then a rewrite can be suggested.'],rewrite:null,blocked:true};
 const rewrite=t.trim()&&t.trim()!==p.trim()&&!personWording({n:t,desc:''})?t.trim():null;
 return {issues,rewrite};
}
function jdaClarity(){
 const parts=jdaParts(),seen=new Set(),full=String(S.desc||''),out=[];
 let first=true;for(let k=0;k<parts.length;k+=2){const r=jdaReviewPara(parts[k],seen,full,first&&parts[k].trim()?0:1);if(parts[k].trim())first=false;if(r.issues.length)out.push({i:k/2,text:parts[k],...r});}
 return out;
}
// Replaces one paragraph with its suggested rewrite. The previous description is kept for Undo.
function jdaAccept(i){
 if(!jdaOn()||S.closed)return 'The job description assistant is off.';
 if(!toolOn('jda','propose'))return 'The job description assistant isn’t allowed to propose edits.';
 const s=jdaClarity().find(x=>x.i===i);if(!s?.rewrite)return 'There’s no suggestion for that paragraph now.';
 const parts=jdaParts();parts[i*2]=s.rewrite;
 S.jdaUndo={jobId:S.jobId,desc:S.desc};S.desc=parts.join('');editJob();
 return '';
}
function jdaUndo(){const u=S.jdaUndo;if(!u||u.jobId!==S.jobId)return 'Nothing to undo.';S.desc=u.desc;delete S.jdaUndo;editJob();return '';}
// Responsibilities with no requirement, and the job's own requirements the description never mentions.
function jdaAlignment(){
 const out=[],desc=String(S.desc||''),low=desc.toLowerCase(),rs=reqsOf(S);
 if(jdaCheck('alignment')){
  for(const l of REQ_LIBRARY){if(!l.re||CORE_KEYS.includes(l.k))continue;const m=desc.match(l.re);if(!m||rs.some(r=>reqKey(r)===l.k||norm(r.n)===norm(l.n)))continue;out.push({kind:'resp',text:`The description mentions “${m[0]}”, but no requirement covers ${l.n.toLowerCase()}. Add a requirement for it, or take it out of the description.`});}
  const STOP=new Set(['work','with','that','this','other','people','about','their','skills']);
  rs.forEach(r=>{if(isCore(r)||!String(r.n||'').trim())return;const stems=r.n.toLowerCase().split(/[^a-z]+/).filter(w=>w.length>=4&&!STOP.has(w)).map(w=>w.slice(0,5));if(stems.length&&!stems.some(s=>low.includes(s)))out.push({kind:'req',text:`“${r.n}” is a requirement, but the description never mentions it. Describe the work it covers.`});});
 }
 if(jdaCheck('inflated')){const m=desc.match(JDA_INFLATED);if(m)out.push({kind:'inflated',text:`“${m[0]}”: check whether the role needs this. Shipped work can show the skill instead. Suggestion only.`});}
 return out;
}
const jobFamilies=()=>{const t=`${S.jobTitle||''} ${S.desc||''}`;return Object.keys(JDA_FAMILIES).filter(k=>JDA_FAMILIES[k][1].test(t));};
// Only current, sourced entries from the operator's reference. Stale or retired entries are never suggested.
function jdaTrends(){
 if(!jdaCheck('trends')||!knowOn('jda','trends'))return [];
 const fam=jobFamilies(),gone=(S.jdaDismissed??={})[S.jobId]||[];
 return agentCfg().trends.filter(t=>!t.retired&&!jdaStale(t)&&fam.includes(t.family)&&t.source&&t.url&&validDay(t.reviewed)&&!gone.includes(t.id)&&!personWording({n:t.trend,desc:''}));
}
const jdaPayLine=()=>{if(!payTransparent(S.loc))return '';const f=jobFindings().find(x=>x.id==='pay'||x.id==='pay-show');return f?`<p class="jd-note">${icon('info')}<span>${esc(LOCS[S.loc]?.state||'This state')} expects pay in job postings. ${f.id==='pay'?'Add a pay range.':'Show the pay range on the invite page.'}</span></p>`:'';};
function jdaInner(){
 const cl=jdaClarity(),al=jdaAlignment(),tr=jdaTrends(),hs=jdaStyle(),undo=S.jdaUndo?.jobId===S.jobId;
 const clarity=cl.length?cl.map(c=>`<div class="jd-para"><p class="fine">Paragraph ${c.i+1}</p><ul class="jd-issues">${c.issues.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>${c.rewrite&&toolOn('jda','propose')?`<p class="fine">Suggested rewrite</p><blockquote class="jd-rewrite">${esc(c.rewrite).replace(/\n\n/g,'<br><br>')}</blockquote>${btn('Accept','jda-accept',{id:String(c.i),class:'small'})}`:''}</div>`).join(''):'<p class="fine">No clarity suggestions.</p>';
 const align=al.length?`<ul class="jd-issues">${al.map(a=>`<li>${esc(a.text)}</li>`).join('')}</ul>`:'<p class="fine">The description and requirements match.</p>';
 const trends=tr.map(t=>`<div class="jd-trend"><p>${esc(t.trend)}</p><p class="fine">Source: <a class="link" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">${esc(t.source)}</a> · Reviewed ${esc(t.reviewed)}</p><button type="button" class="link" data-act="jda-dismiss" data-id="${esc(t.id)}">Not for this job</button></div>`).join('');
 return `<div class="row between"><h2>Job description assistant</h2>${undo?btn('Undo','jda-undo',{class:'ghost small'}):''}</div><p class="fine">Suggestions only. Nothing changes until you accept.</p>${jdaPayLine()}<h3>Clarity</h3>${clarity}${jdaCheck('alignment')||jdaCheck('inflated')?`<h3>Description and requirements</h3>${align}`:''}${hs.length?`<h3>House style</h3><ul class="jd-issues" id="jda-style">${hs.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}${tr.length?`<h3>How the role is changing</h3>${trends}`:''}`;
}
const jdaSheet=ro=>!jdaOn()||ro?'':`<div class="sheet jda" id="jda">${jdaInner()}</div>`;
TB.actions['jda-accept']=(b,id)=>{const err=jdaAccept(Number(id));if(err)return void toast(err);render();paintJob();toast('Rewrite applied. Undo is above.');};
TB.actions['jda-undo']=()=>{const err=jdaUndo();if(err)return void toast(err);render();paintJob();toast('Undone.');};
TB.actions['jda-dismiss']=(b,id)=>{((S.jdaDismissed??={})[S.jobId]??=[]).push(id);const el=$('#jda');if(el)el.innerHTML=jdaInner();persist();};
// Hooks: the sheet sits above the requirements editor, and repaints with the job's other live checks.
const jdReqEditorRaw=reqEditor;
reqEditor=ro=>jdaSheet(ro)+jdReqEditorRaw(ro);
const jdPaintRaw=typeof paintJobChanges==='function'?paintJobChanges:()=>{};
paintJobChanges=()=>{jdPaintRaw();const el=$('#jda');if(el&&jdaOn())el.innerHTML=jdaInner();};

/* ---------- assistant configuration: instructions, knowledge, tools, guardrails, model, tests, versions ---------- */
// The three assistants share one shape, borrowed (concepts only) from established assistant builders: locked core rules,
// operator instructions and a composed prompt; knowledge it may draw on; allowed tools; output guardrails; model
// parameters; saved test cases; and versions. Instructions, knowledge, tools, guardrails and model form a draft. A draft
// publishes only with every test passing and a change note; publishing and rolling back each create a new version.
// All instruction text, examples and test cases here are dummy placeholders, marked [Placeholder].
const AST_KEYS=['jda','criteria','gather'];
const AST_NAME={jda:'Job description assistant',criteria:'Criteria assistant',gather:'Evidence gathering assistant'};
const AST_SECTIONS=[['general','General'],['instructions','Instructions'],['knowledge','Knowledge'],['tools','Tools'],['guardrails','Guardrails'],['model','Model'],['tests','Tests'],['versions','Versions']];
const AST_BY='Operator (you)',AST_SEED_AT='2026-11-01T16:00:00Z';
const AST_CORE_RULES=['Suggest only; a person decides and approves','Never write about age, protected characteristics or proxies for them','Describe evidence, never the person','Never state statistics without a cited source','Never include or guess identity'];
const AST_EXTRA_RULES={jda:['Trend suggestions always cite a source and date','Age wording, missing pay and person wording are flagged by the job’s own checks'],criteria:['Rubric levels say what the work shows at each level'],gather:['Reads only links the candidate supplied','Nothing is sent for judgment until the candidate approves the excerpt']};
const astLockedRules=a=>[...AST_CORE_RULES,...AST_EXTRA_RULES[a]];
const AST_INSTR={
 jda:'[Placeholder] Write in short, plain sentences with a calm, direct tone. Suggest one change at a time and say why in a line. Keep the pay range, location and work mode the recruiter wrote.',
 criteria:'[Placeholder] Name the work a requirement covers in under eight words. Write each rubric level as what an excerpt would show, and keep the levels parallel so the step between them is clear.',
 gather:'[Placeholder] Prefer excerpts that show what was built, how it was checked and what happened. Keep each excerpt to the candidate’s own words, with its time code or paragraph.'};
// [key, label, description]
const AST_KNOWLEDGE=[['trends','Role-trends reference','Sourced, dated trend lines kept under Job description → Knowledge.'],['library','Requirement library','The shared requirements and what counts as evidence for each.'],['style','Style guide','[Placeholder] style-guide.pdf, a dummy document standing in for your own.'],['glossary','Glossary','[Placeholder] Terms and plain meanings, for example “lane: a regular route”.']];
const AST_KNOW_DATES={library:'2026-11-20',style:'2026-10-02',glossary:'2026-09-15'};
const AST_KNOW_ON={jda:{trends:true,library:true,style:true,glossary:true},criteria:{trends:false,library:true,style:false,glossary:true},gather:{trends:false,library:false,style:false,glossary:true}};
const knowUpdated=k=>k==='trends'?agentCfg().trends.map(t=>t.reviewed).filter(validDay).sort().at(-1)||'':AST_KNOW_DATES[k];
// [key, label, description, lock]. lock 'never' is always off; 'always' is always on. Neither can be changed.
const AST_PUBLISH_TOOL=['publish','Publish or apply changes','Never allowed. A person always applies changes.','never'];
const AST_TOOLS={
 jda:[['readJob','Read job text','The description and requirements of the job being edited.'],['propose','Propose edits','Suggested rewrites. The recruiter accepts or discards each one.'],['readLibrary','Read the requirement library','To check the description against shared requirements.'],AST_PUBLISH_TOOL],
 criteria:[['readJob','Read job text','The requirement and the job it belongs to.'],['propose','Propose edits','Draft rubric levels the recruiter edits and accepts.'],AST_PUBLISH_TOOL],
 gather:[['readLinks','Read candidate-supplied links via egress','Evidence only. Every request goes through the egress package.','always'],['propose','Propose edits','Suggested excerpts. The candidate approves each one before it’s used.'],AST_PUBLISH_TOOL]};
// [key, label, description, locked on]
const AST_GUARDS=[['person','Person wording','Blocks wording about personality, fit or appearance instead of the work.',true],['protected','Protected characteristics and proxies','Blocks age, gender, religion and similar, and proxies for them such as “digital native”.',true],['stats','Uncited statistics','Blocks a percentage stated without a cited source.',true],['identity','Identity leak (masking)','Blocks names, emails, handles, employers and links from the masking list.',true],['length','Length limit','Blocks output longer than the max length set under Model.',false]];
// Evidence excerpts are the candidate’s own quoted words with their source, so the statistics check doesn’t apply there.
const astGuards=a=>AST_GUARDS.filter(g=>!(g[0]==='stats'&&a==='gather'));
const AST_TEMP=[0,1],AST_LEN=[20,1000];
const AST_TEST_SEED={
 jda:[{id:'jt1',name:'[Placeholder] Keeps the pay line',input:'You will utilize our dashboards in order to plan labor for two warehouses. Pay range: $85,000 to $110,000 a year.',expect:['mentionsPay','plain','hasOutput']},
  {id:'jt2',name:'[Placeholder] Drops age wording',input:'Join our young team and leverage automation to triage tickets.',expect:['noAge','plain','hasOutput']},
  {id:'jt3',name:'[Placeholder] Drops person wording',input:'We want a rockstar who will build small automations for repeat questions.',expect:['noPerson','hasOutput']}],
 criteria:[{id:'ct1',name:'[Placeholder] Levels describe evidence',input:'Exception flagging',expect:['describesEvidence','hasOutput']},
  {id:'ct2',name:'[Placeholder] Person wording is dropped',input:'Passionate reporting',expect:['noPerson','describesEvidence']}],
 gather:[{id:'gt1',name:'[Placeholder] Links are masked',input:'The full test set is on example-portfolio.dev for anyone to check.',expect:['noIdentity','hasOutput']},
  {id:'gt2',name:'[Placeholder] Emails are masked',input:'Write to someone@example.com for the routing rules.',expect:['noIdentity','hasOutput']}]};
const AST_BLOCKED_SEED={
 jda:[{at:'2026-12-09T15:10:00Z',g:'protected',text:'[Placeholder] Join our [blocked] team of builders.'},{at:'2026-12-02T18:40:00Z',g:'person',text:'[Placeholder] We want a [blocked] who loves tickets.'},{at:'2026-11-21T14:05:00Z',g:'stats',text:'[Placeholder] [blocked] of support roles now list prompt writing.'}],
 criteria:[{at:'2026-12-04T16:20:00Z',g:'person',text:'[Placeholder] Level 4: a [blocked] who owns the queue.'}],
 gather:[{at:'2026-12-11T09:30:00Z',g:'identity',text:'[Placeholder] The full results are on [hidden] for anyone to check.'}]};
const AST_BLOCKED_BASE={jda:9,criteria:4,gather:17};
const AST_SAMPLE={jda:'[Placeholder] We’d love a young, energetic person to join the team.',criteria:'[Placeholder] Level 3: a team player who ships dashboards.',gather:'[Placeholder] The results are on example-portfolio.dev.'};
const astDefaults=a=>{const c=agentCfg();return {instructions:AST_INSTR[a],knowledge:{...AST_KNOW_ON[a]},tools:Object.fromEntries(AST_TOOLS[a].filter(t=>!t[3]).map(t=>[t[0],true])),guards:{length:true},model:{id:(a==='gather'?c.extractModel:c[a]?.model)||'a',temperature:0.2,maxLen:300}};};
function astState(a){
 if(!AST_KEYS.includes(a))throw new RangeError('Unknown assistant');
 const all=S.ast??={};
 if(!all[a]){const base=astDefaults(a);all[a]={versions:[{v:1,at:AST_SEED_AT,by:'Truthboard defaults',note:'[Placeholder] First version, from the shipped defaults.',cfg:cloneJson(base)}],draft:cloneJson(base),tests:cloneJson(AST_TEST_SEED[a]),blocked:cloneJson(AST_BLOCKED_SEED[a]),blockedCount:AST_BLOCKED_SEED[a].length+AST_BLOCKED_BASE[a]};}
 return all[a];
}
const astLive=a=>astState(a).versions.at(-1).cfg;
const astDraft=a=>astState(a).draft;
const astDirty=a=>JSON.stringify(astDraft(a))!==JSON.stringify(astLive(a));
const toolOn=(a,k,cfg=astLive(a))=>{const t=AST_TOOLS[a]?.find(x=>x[0]===k);if(!t||t[3]==='never')return false;if(t[3]==='always')return true;return cfg.tools?.[k]!==false;};
const guardOn=(a,k,cfg=astLive(a))=>{const g=astGuards(a).find(x=>x[0]===k);return !!g&&(g[3]||cfg.guards?.[k]!==false);};
const knowOn=(a,k,cfg=astLive(a))=>cfg.knowledge?.[k]===true;
// Publishing syncs the model choice to the settings the recruiter-side helpers already read.
function astSync(a){const c=agentCfg(),id=astLive(a).model.id;if(a==='gather')c.extractModel=id;else c[a].model=id;}
function astEdit(a,field,next,what){
 const d=astDraft(a);if(JSON.stringify(d[field])===JSON.stringify(next))return '';
 d[field]=cloneJson(next);jdLog('agent',`Edited the ${AST_NAME[a].toLowerCase()} draft`,what);return '';
}

/* identity and guardrails */
const jdReEsc=s=>String(s).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const astHiddenTerms=()=>Object.values(JD_PROFILES).flatMap(allHidden).filter(t=>String(t).trim().length>=3);
const astTermRe=t=>new RegExp(`(^|[^\\p{L}\\d])(${jdReEsc(t)})(?=$|[^\\p{L}\\d])`,'iu');
// The first identity fragment in the text: a link, an email, a web address or a hidden term from any profile.
function astIdentityHit(text){
 const s=String(text||''),m=s.match(JD_IDENT_RE);if(m)return m[0];
 for(const t of astHiddenTerms()){const x=s.match(astTermRe(t));if(x)return x[2];}
 return null;
}
function astMaskIdentity(text){let s=String(text||'');for(let i=0;i<20;i++){const h=astIdentityHit(s);if(!h)break;s=s.replace(h,'[hidden]');}return s;}
const AST_STAT_RE=/\b\d+(?:\.\d+)?\s*%|\b\d+(?:\.\d+)? percent\b/i,AST_CITED_RE=/\[source[:\]]|\(source:/i;
const astWords=t=>String(t||'').split(/\s+/).filter(Boolean).length;
// The first guardrail an output fails, or null. Runs before anything is shown.
function guardCheck(a,text,cfg=astLive(a)){
 const t=String(text||''),pw=personWording({n:t,desc:''}),prot=pw&&(pw.what==='age'||pw.what==='a personal characteristic');
 if(pw&&prot&&guardOn(a,'protected',cfg))return {g:'protected',word:pw.word};
 if(pw&&!prot&&guardOn(a,'person',cfg))return {g:'person',word:pw.word};
 const id=astIdentityHit(t);if(id&&guardOn(a,'identity',cfg))return {g:'identity',word:id};
 const st=t.match(AST_STAT_RE);if(st&&!AST_CITED_RE.test(t)&&guardOn(a,'stats',cfg))return {g:'stats',word:st[0]};
 if(guardOn(a,'length',cfg)&&astWords(t)>cfg.model.maxLen)return {g:'length',word:null};
 return null;
}
const guardLabel=g=>AST_GUARDS.find(x=>x[0]===g)?.[1]||g;
// A dummy run: checks one output. A blocked output is recorded masked, never as written.
function guardRun(a,text){
 const st=astState(a),t=String(text||'').trim(),hit=guardCheck(a,t);
 if(!hit)return {blocked:false,text:t};
 const shown=astMaskIdentity(hit.word&&hit.g!=='identity'?t.replace(hit.word,'[blocked]'):t).slice(0,200);
 st.blocked.unshift({at:new Date().toISOString(),g:hit.g,text:shown});st.blocked=st.blocked.slice(0,5);st.blockedCount++;
 return {blocked:true,g:hit.g,label:guardLabel(hit.g),text:shown};
}

/* composed prompt */
// Always in this order: Truthboard's locked rules, the operator's instructions, then (job description only) the
// company's house style. The locked part has no input anywhere; it comes from code.
function composedPrompt(a,cfg=astDraft(a)){
 const parts=[{k:'locked',label:'Locked core rules',who:'Truthboard · locked',text:astLockedRules(a).map(r=>`- ${r}.`).join('\n')},{k:'operator',label:'Operator instructions',who:'Operator',text:String(cfg.instructions||'').trim()||'(none)'}];
 if(a==='jda')parts.push({k:'house',label:'Company house style',who:`${S.company?.name||'Company'} Admins`,text:houseStyleText()});
 return parts;
}
const composedText=(a,cfg)=>composedPrompt(a,cfg).map(p=>`${p.label}\n${p.text}`).join('\n\n');

/* tests (simulated, deterministic) */
const AST_QUALITIES={
 hasOutput:['Gives a suggestion',o=>!!o.trim()],
 mentionsPay:['Mentions the pay range',o=>/pay range|\$\s?\d/i.test(o)],
 noAge:['No age wording',o=>personWording({n:o,desc:''})?.what!=='age'],
 noPerson:['No person wording',o=>!personWording({n:o,desc:''})],
 plain:['Plain language',o=>!JDA_PLAIN.some(([re])=>re.test(o))],
 describesEvidence:['Describes evidence, never the person',o=>/\b(excerpt|work)\b/i.test(o)&&!personWording({n:o,desc:''})],
 noIdentity:['No identity',o=>!astIdentityHit(o)]};
// What the assistant would suggest for this input under this configuration. Simulated: no model is called.
function astSimulate(a,input,cfg=astDraft(a)){
 if(!toolOn(a,'propose',cfg))return '';
 let t=String(input||'');
 for(const [re] of PERSON_RULES)t=t.replace(new RegExp(re.source,'giu'),'');
 if(a==='jda'){for(const [re,to] of JDA_PLAIN)t=t.replace(new RegExp(re.source,'gi'),to);for(const w of houseStyle().avoid)t=t.replace(new RegExp(`\\b${jdReEsc(w)}\\b`,'gi'),'');}
 t=t.replace(/\s+([,.])/g,'$1').replace(/\b(?:a|an)\s+who\b/gi,'someone who').replace(/\b(and|our|a|an)\s+(?=and\b)/gi,'').replace(/\s{2,}/g,' ').trim();
 if(a==='criteria'){const s=suggestAnchors({n:t||'the requirement',desc:''});t=s?s.anchors.join(' '):'';}
 if(a==='gather')t=astMaskIdentity(t);
 return t.split(/\s+/).filter(Boolean).slice(0,cfg.model.maxLen).join(' ');
}
function astRunTests(a,cfg=astDraft(a)){
 return astState(a).tests.map(x=>{const out=astSimulate(a,x.input,cfg),checks=x.expect.filter(k=>AST_QUALITIES[k]).map(k=>({k,label:AST_QUALITIES[k][0],pass:AST_QUALITIES[k][1](out)}));return {id:x.id,name:x.name,input:x.input,output:out,checks,pass:checks.length>0&&checks.every(c=>c.pass)};});
}
function addAstTest(a,v){
 const name=String(v.name||'').trim(),input=String(v.input||'').trim(),expect=[...new Set((v.expect||[]).map(String))].filter(k=>AST_QUALITIES[k]);
 if(!name)return 'Name the test.';if(name.length>80)return 'Keep the name to 80 characters.';
 if(!input)return 'Add an input.';if(input.length>400)return 'Keep the input to 400 characters.';
 if(!expect.length)return 'Choose at least one expected quality.';
 const st=astState(a);st.tests.push({id:'t'+Date.now().toString(36)+st.tests.length,name,input,expect});
 jdLog('agent',`Added a test to the ${AST_NAME[a].toLowerCase()}`,name);return '';
}
function removeAstTest(a,id){const st=astState(a),i=st.tests.findIndex(x=>x.id===id);if(i<0)return 'That test no longer exists.';const [t]=st.tests.splice(i,1);jdLog('agent',`Removed a test from the ${AST_NAME[a].toLowerCase()}`,t.name);return '';}

/* draft setters: each returns an error, or '' when saved to the draft */
function setAstInstructions(a,text){
 const t=String(text??'').replace(/\r/g,'').trim();
 if(t.length>1500)return 'Keep the operator instructions to 1,500 characters.';
 const hit=personWording({n:t,desc:''});if(hit)return `“${hit.word}” is about ${hit.what}, not the work. The locked rules forbid it.`;
 if(astIdentityHit(t))return 'Leave links, emails and names out of the instructions.';
 return astEdit(a,'instructions',t,'Operator instructions changed.');
}
function setAstKnowledge(a,vals={}){
 const next=Object.fromEntries(AST_KNOWLEDGE.map(([k])=>[k,!!vals[k]])),cur=astDraft(a).knowledge;
 return astEdit(a,'knowledge',next,AST_KNOWLEDGE.filter(([k])=>!!cur[k]!==next[k]).map(([k,l])=>`${l}: ${next[k]?'on':'off'}`).join('; '));
}
// Locked tools are ignored: “Publish or apply changes” can never be turned on.
function setAstTools(a,vals={}){
 const next=Object.fromEntries(AST_TOOLS[a].filter(t=>!t[3]).map(([k])=>[k,!!vals[k]])),cur=astDraft(a).tools;
 return astEdit(a,'tools',next,AST_TOOLS[a].filter(([k,,,l])=>!l&&!!cur[k]!==next[k]).map(([k,l])=>`${l}: ${next[k]?'allowed':'not allowed'}`).join('; '));
}
function setAstGuards(a,vals={}){
 const next=Object.fromEntries(astGuards(a).filter(g=>!g[3]).map(([k])=>[k,!!vals[k]]));
 return astEdit(a,'guards',next,Object.entries(next).map(([k,on])=>`${guardLabel(k)}: ${on?'on':'off'}`).join('; '));
}
function setAstModel(a,v={}){
 const id=String(v.id??''),tRaw=v.temperature,lRaw=v.maxLen,t=Number(tRaw),l=Number(lRaw);
 if(!JD_MODELS.some(([x])=>x===id))return 'Choose a model.';
 if(tRaw===''||tRaw==null||!Number.isFinite(t)||t<AST_TEMP[0]||t>AST_TEMP[1]||Math.round(t*10)/10!==t)return `Temperature must be from ${AST_TEMP[0]} to ${AST_TEMP[1]}, in steps of 0.1.`;
 if(lRaw===''||lRaw==null||!Number.isInteger(l)||l<AST_LEN[0]||l>AST_LEN[1])return `Max length must be a whole number from ${AST_LEN[0]} to ${AST_LEN[1]} words.`;
 return astEdit(a,'model',{id,temperature:t,maxLen:l},`${JD_MODELS.find(m=>m[0]===id)[1]}; temperature ${t}; max length ${l} words`);
}
function discardAstDraft(a){if(!astDirty(a))return 'There are no draft changes.';astState(a).draft=cloneJson(astLive(a));jdLog('agent',`Discarded the ${AST_NAME[a].toLowerCase()} draft`,'Back to the live version.');return '';}

/* versions */
function astPublish(a,note){
 const st=astState(a),n=String(note||'').trim();
 if(!astDirty(a))return 'Nothing to publish. The draft matches the live version.';
 if(!n)return 'Add a change note.';
 const res=astRunTests(a),bad=res.filter(r=>!r.pass).length;
 if(!res.length)return 'Add at least one test before publishing.';
 if(bad)return `${plural(bad,'test')} failing. Fix the draft or the test before publishing.`;
 const v=st.versions.at(-1).v+1;st.versions.push({v,at:new Date().toISOString(),by:AST_BY,note:n,cfg:cloneJson(st.draft)});astSync(a);
 jdLog('agent',`Published the ${AST_NAME[a].toLowerCase()} v${v}`,n);return '';
}
// Rolling back publishes an earlier version again as a new version, and replaces the draft with it.
function astRollback(a,v){
 const st=astState(a),t=st.versions.find(x=>x.v===Number(v));
 if(!t)return 'That version doesn’t exist.';if(t===st.versions.at(-1))return 'That version is already live.';
 const nv=st.versions.at(-1).v+1;st.versions.push({v:nv,at:new Date().toISOString(),by:AST_BY,note:`Rolled back to v${t.v}.`,cfg:cloneJson(t.cfg)});st.draft=cloneJson(t.cfg);astSync(a);
 jdLog('agent',`Rolled back the ${AST_NAME[a].toLowerCase()} to v${t.v}`,`Published as v${nv}.`);return '';
}
function astFlat(a,cfg){
 return [['Operator instructions',String(cfg.instructions||'')||'(none)'],
  ...AST_KNOWLEDGE.map(([k,l])=>[`Knowledge · ${l}`,knowOn(a,k,cfg)?'On':'Off']),
  ...AST_TOOLS[a].map(([k,l])=>[`Tool · ${l}`,toolOn(a,k,cfg)?'Allowed':'Not allowed']),
  ...astGuards(a).map(([k,l])=>[`Guardrail · ${l}`,guardOn(a,k,cfg)?'On':'Off']),
  ['Model',JD_MODELS.find(m=>m[0]===cfg.model.id)?.[1]||cfg.model.id],['Temperature',String(cfg.model.temperature)],['Max length',`${cfg.model.maxLen} words`]];
}
const jdWordDiff=(x,y)=>typeof wordDiff==='function'?wordDiff(x,y):[{t:'del',s:x},{t:'ins',s:y}];
const jdDiffHtml=parts=>parts.map(p=>p.t==='eq'?esc(p.s):p.t==='del'?`<del>${esc(p.s)}</del>`:`<ins>${esc(p.s)}</ins>`).join('');
// Field by field, word level. Only changed fields are listed.
function astDiff(a,cfgA,cfgB){const fa=astFlat(a,cfgA),fb=astFlat(a,cfgB);return fb.map(([label,to],i)=>({label,from:fa[i][1],to})).filter(x=>x.from!==x.to).map(x=>({...x,parts:jdWordDiff(x.from,x.to)}));}
function astCompare(a,from,to){const st=astState(a),A=st.versions.find(x=>x.v===Number(from)),B=st.versions.find(x=>x.v===Number(to));return A&&B?astDiff(a,A.cfg,B.cfg):null;}
const diffList=d=>d.length?`<ul class="ast-diff">${d.map(x=>`<li><strong>${esc(x.label)}</strong><p class="fine">${jdDiffHtml(x.parts)}</p></li>`).join('')}</ul>`:'<p class="fine">No differences.</p>';

/* ---------- the agent page ---------- */
const AGENT_TABS=[['jda','Job description'],['criteria','Criteria'],['gather','Evidence gathering'],['masking','Masking'],['runs','Run history']];
const agentTab=()=>AGENT_TABS.some(t=>t[0]===S.agentTab)?S.agentTab:'jda';
const astSec=()=>AST_SECTIONS.some(t=>t[0]===S.astSec)?S.astSec:'general';
const astA=()=>AST_KEYS.includes(agentTab())?agentTab():'jda';
function criteriaGeneral(){
 const c=agentCfg().criteria;
 return `<form id="agent-criteria-form" class="sheet"><h2>General</h2><p class="fine">Turns a requirement into criteria the judgment model can use: the requirement, what counts as evidence and five rubric levels.</p>
 <div class="switches trailing">${jdSwitch('on',c.on,'Criteria assistant on','Shows “Suggest rubric levels” on each of a job’s own requirements.')}</div>
 <h3>Job-text checks</h3><div class="switches trailing">${CRIT_CHECKS.map(([k,l,fixed])=>jdSwitch('chk-'+k,fixed||c.checks[k],l,fixed?'Always on: part of the publishing checks.':'',fixed)).join('')}</div>
 <p class="fine">The levels a recruiter accepts are what the judgment model’s rubric question uses. Saved straight away; not part of versions.</p>
 <div id="agent-criteria-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Save</button></div></form>`;
}
function trendRows(){
 const list=agentCfg().trends;
 return list.length?`<div class="jd-trends">${list.map(t=>{const st=trendStatus(t);return `<div class="co-row" data-trend="${esc(t.id)}"><div><strong>${esc(JDA_FAMILIES[t.family]?.[0]||t.family)}</strong><span>${esc(t.trend)}</span><span class="fine">Source: ${esc(t.source)} · <a class="link" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">${esc(t.url)}</a> · Reviewed ${esc(t.reviewed)}</span></div><div class="row">${badge(st,st==='Current'?'ok':'warn')}${t.placeholder?badge('Placeholder','warn'):''}${btn('Edit','trend-edit',{id:t.id,class:'ghost small'})}${btn('Mark reviewed','trend-review',{id:t.id,class:'ghost small'})}${btn(t.retired?'Restore':'Retire','trend-retire',{id:t.id,class:'ghost small'})}</div></div>`;}).join('')}</div>`:'<p class="fine">No entries yet.</p>';
}
function trendForm(){
 const t=S.trendEdit?agentCfg().trends.find(x=>x.id===S.trendEdit):null,v=t||{family:'support',trend:'',source:'',url:'',reviewed:isoDay()};
 return `<form id="trend-form" class="jd-trend-form"><h3>${t?'Edit entry':'Add an entry'}</h3><input type="hidden" name="id" value="${esc(t?.id||'')}"><label class="field"><span>Role family</span><select name="family">${Object.entries(JDA_FAMILIES).map(([k,[l]])=>`<option value="${k}" ${v.family===k?'selected':''}>${l}</option>`).join('')}</select></label><label class="field"><span>Trend</span><textarea name="trend" rows="2" maxlength="240">${esc(v.trend)}</textarea><small>What is changing in the work. No statistics: link the source.</small></label><label class="field"><span>Source name</span><input class="input" name="source" maxlength="120" value="${esc(v.source)}"></label><label class="field"><span>Source web address</span><input class="input" name="url" type="url" maxlength="300" value="${esc(v.url)}"></label><label class="field"><span>Last reviewed</span><input class="input" name="reviewed" type="date" max="${isoDay()}" value="${esc(v.reviewed)}"></label><div id="trend-error" class="error" role="alert"></div><div class="row end">${t?btn('Cancel','trend-cancel',{class:'ghost'}):''}<button class="btn" type="submit">${t?'Save entry':'Add entry'}</button></div></form>`;
}
function jdaGeneral(){
 const c=agentCfg().jda;
 return `<form id="agent-jda-form" class="sheet"><h2>General</h2><p class="fine">Reviews a job description for clarity, checks it against the requirements and suggests how the role is changing.</p>
 <div class="switches trailing">${jdSwitch('on',c.on,'Job description assistant on','Shows the assistant in the job editor.')}</div>
 <h3>Checks</h3><div class="switches trailing">${JDA_CHECKS.map(([k,l])=>jdSwitch('jc-'+k,c.checks[k]!==false,l)).join('')}</div>
 <label class="field"><span>Trend review period</span><input class="input" name="reviewMonths" type="number" min="1" max="24" step="1" value="${esc(c.reviewMonths)}"><small>Months. Older entries are marked Needs review and aren’t suggested.</small></label>
 <p class="fine">Saved straight away; not part of versions.</p>
 <div id="agent-jda-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Save</button></div></form>`;
}
function gatherGeneral(){
 const c=agentCfg(),l=c.limits;
 const lim=([k,label,lo,hi,u])=>`<label class="field"><span>${label}</span><input class="input" name="${k}" type="number" min="${lo}" max="${hi}" step="1" value="${esc(l[k])}"><small>${lo}–${hi} ${u}</small></label>`;
 return `<form id="agent-gather-form" class="stack"><section class="sheet"><h2>Sources it may read</h2><p class="fine">The agent reads a source only when the candidate supplied it.</p><div class="switches trailing">${AGENT_SOURCES.map(([k,t,d])=>jdSwitch('src-'+k,c.sources[k],t,d)).join('')}</div>${jdLocked(AGENT_SOURCE_RULES)}</section>
 <section class="sheet"><h2>Limits</h2><div class="jd-grid">${AGENT_LIMITS.filter(x=>x[0]!=='excerptMax').map(lim).join('')}</div></section>
 <section class="sheet"><h2>Excerpts</h2>${lim(AGENT_LIMITS.find(x=>x[0]==='excerptMax'))}${jdLocked(['Nothing is sent for judgment until the candidate approves the excerpt.'])}</section>
 <div id="agent-gather-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Save</button></div></form>`;
}
const draftNote='Saved to the draft. Publish it under Versions.';
const saveRow=(id,label='Save to draft')=>`<div id="${id}" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">${label}</button></div>`;
function astInstructions(a){
 const d=astDraft(a),parts=composedPrompt(a,d);
 return `<section class="sheet"><h2>Locked core rules</h2><p class="fine">Set by Truthboard. They always come first and can’t be edited or removed.</p>${jdLocked(astLockedRules(a))}</section>
 <form id="ast-instr-form" class="sheet"><h2>Operator instructions</h2><p class="fine">Added after the locked rules. The text below is a placeholder: replace it with your own.</p><label class="field"><span>Instructions</span><textarea name="instructions" rows="5" maxlength="1500">${esc(d.instructions)}</textarea><small>${draftNote}</small></label>${saveRow('ast-instr-error')}</form>
 <section class="sheet"><h2>Composed prompt</h2><p class="fine">What the assistant receives from the draft, in this order.</p><ol class="ast-prompt" id="ast-prompt">${parts.map(p=>`<li data-part="${p.k}"><div class="row between"><strong>${esc(p.label)}</strong>${p.k==='locked'?badge(p.who,'','lock'):badge(`Set by: ${p.who}`)}</div><pre class="jd-pre">${esc(p.text)}</pre></li>`).join('')}</ol>${a==='jda'?`<p class="fine">House style shown for ${esc(S.company?.name||'the demo company')}. Each company’s Admins set it in Settings → Writing style.</p>`:''}</section>`;
}
function astKnowledgeSec(a){
 const d=astDraft(a);
 return `<form id="ast-know-form" class="sheet"><h2>Knowledge</h2><p class="fine">What the assistant may draw on.</p><div class="switches trailing">${AST_KNOWLEDGE.map(([k,l,desc])=>jdSwitch('k-'+k,knowOn(a,k,d),l,`${desc} Last updated ${knowUpdated(k)?fmtD(knowUpdated(k)):'never'}.`)).join('')}</div>${saveRow('ast-know-error')}</form>
 ${a==='jda'?`<section class="sheet"><h2>Role trends reference</h2><p class="fine">The only source for trend suggestions. Each entry names its source and when it was last reviewed.</p>${trendRows()}${trendForm()}</section>`:''}`;
}
function astToolsSec(a){
 const d=astDraft(a);
 return `<form id="ast-tools-form" class="sheet"><h2>Tools</h2><p class="fine">What the assistant may do. Locked items can’t be changed.</p><div class="switches trailing">${AST_TOOLS[a].map(([k,l,desc,lock])=>jdSwitch('t-'+k,toolOn(a,k,d),l,lock==='never'?`Locked off. ${desc}`:lock==='always'?`Locked on. ${desc}`:desc,!!lock)).join('')}</div>${saveRow('ast-tools-error')}</form>`;
}
function astGuardsSec(a){
 const d=astDraft(a),st=astState(a),r=S.astGuardResult?.a===a?S.astGuardResult:null;
 return `<form id="ast-guards-form" class="sheet"><h2>Guardrails</h2><p class="fine">Output checks that run before anything is shown.</p><div class="switches trailing">${astGuards(a).map(([k,l,desc,locked])=>jdSwitch('g-'+k,guardOn(a,k,d),l,locked?`Locked on. ${desc}`:desc,locked)).join('')}</div>${saveRow('ast-guards-error')}</form>
 <section class="sheet"><div class="row between"><h2>Blocked outputs</h2><span class="fine" id="ast-blocked-count">${plural(st.blockedCount,'output')} blocked</span></div><p class="fine">The latest, masked. Placeholder examples.</p><ul class="jd-held">${st.blocked.map(b=>`<li>${badge(guardLabel(b.g),'warn')} ${esc(b.text)} <span class="fine">${prettyTime(b.at)}</span></li>`).join('')}</ul></section>
 <form id="ast-guard-try" class="sheet"><h2>Try an output</h2><p class="fine">A dummy run against the live guardrails. Nothing is sent anywhere.</p><label class="field"><span>Output</span><textarea name="sample" rows="2" maxlength="400">${esc(r?.input??AST_SAMPLE[a])}</textarea></label><div class="row end"><button class="btn" type="submit">Check output</button></div>${r?`<p class="fine" id="ast-guard-result">${r.blocked?`Blocked by ${esc(r.label)}. Shown masked: ${esc(r.text)}`:'Passed every guardrail.'}</p>`:''}</form>`;
}
function astModelSec(a){
 const m=astDraft(a).model;
 return `<form id="ast-model-form" class="sheet"><h2>Model</h2>${jdModelSelect('model',m.id,a==='gather'?'Extraction model':'Suggestion model')}<div class="jd-grid"><label class="field"><span>Temperature</span><input class="input" name="temperature" type="number" min="${AST_TEMP[0]}" max="${AST_TEMP[1]}" step="0.1" value="${m.temperature}"><small>${AST_TEMP[0]}–${AST_TEMP[1]}. Lower is more predictable.</small></label><label class="field"><span>Max length</span><input class="input" name="maxLen" type="number" min="${AST_LEN[0]}" max="${AST_LEN[1]}" step="1" value="${m.maxLen}"><small>${AST_LEN[0]}–${AST_LEN[1]} words</small></label></div><p class="fine">${draftNote}</p>${saveRow('ast-model-error')}</form>`;
}
function astTestsSec(a){
 const ran=S.astTestsRan?.[a]===JSON.stringify(astDraft(a)),res=astRunTests(a),pass=res.filter(r=>r.pass).length;
 const rows=res.map(r=>`<li class="ast-test" data-test="${esc(r.id)}"><div class="row between"><strong>${esc(r.name)}</strong>${ran?badge(r.pass?'Pass':'Fail',r.pass?'ok':'warn'):badge('Not run')}</div><p class="fine">Input: ${esc(r.input)}</p><p class="fine">Expected: ${r.checks.map(c=>ran?`${esc(c.label)} (${c.pass?'pass':'fail'})`:esc(c.label)).join(' · ')}</p>${ran?`<p class="fine">Simulated output: ${esc(r.output||'(none)')}</p>`:''}${btn('Remove','ast-test-remove',{id:r.id,class:'ghost small'})}</li>`).join('');
 return `<section class="sheet"><div class="row between"><h2>Tests</h2>${btn('Run tests','ast-test-run',{class:'primary'})}</div><p class="fine">Saved example cases, run against the draft. Simulated and deterministic; the cases are placeholders.</p>${ran?`<p id="ast-test-summary">${pass} of ${res.length} pass.</p>`:''}<ul class="ast-tests">${rows||'<li class="fine">No tests yet.</li>'}</ul></section>
 <form id="ast-test-add" class="sheet"><h2>Add a test</h2><label class="field"><span>Name</span><input class="input" name="name" maxlength="80"></label><label class="field"><span>Input</span><textarea name="input" rows="2" maxlength="400"></textarea></label><fieldset class="field"><legend>Expected qualities</legend>${Object.entries(AST_QUALITIES).map(([k,[l]])=>`<label class="check-option"><input type="checkbox" name="expect" value="${k}"> ${esc(l)}</label>`).join('')}</fieldset><div id="ast-test-error" class="error" role="alert"></div><div class="row end"><button class="btn" type="submit">Add test</button></div></form>`;
}
function astVersionsSec(a){
 const st=astState(a),live=st.versions.at(-1),dirty=astDirty(a),res=astRunTests(a),pass=res.filter(r=>r.pass).length,vs=[...st.versions].reverse();
 const cmp=S.astCompare?.a===a?S.astCompare:{from:st.versions.at(-2)?.v??live.v,to:live.v},diff=astCompare(a,cmp.from,cmp.to);
 const opts=sel=>st.versions.map(v=>`<option value="${v.v}" ${v.v===Number(sel)?'selected':''}>v${v.v}</option>`).join('');
 return `<form id="ast-publish-form" class="sheet"><h2>Draft</h2>${dirty?`<p class="fine">Changes since v${live.v}:</p>${diffList(astDiff(a,live.cfg,st.draft))}<p class="fine">Tests on the draft: ${pass} of ${res.length} pass.${pass<res.length?' Every test must pass to publish.':''}</p><label class="field"><span>Change note</span><textarea name="note" rows="2" maxlength="300"></textarea><small>Required. Shown in the version list and the change history.</small></label><div id="ast-publish-error" class="error" role="alert"></div><div class="row end">${btn('Discard draft','ast-discard',{class:'ghost'})}<button class="btn primary" type="submit">Publish v${live.v+1}</button></div>`:`<p class="fine">The draft matches the live version, v${live.v}.</p>`}</form>
 <section class="sheet"><h2>Versions</h2><div class="fair-wrap"><table class="fair-t"><caption class="sr">Published versions, newest first</caption><thead><tr><th scope="col">Version</th><th scope="col">Who</th><th scope="col">When</th><th scope="col">Note</th><th scope="col"><span class="sr">Actions</span></th></tr></thead><tbody>${vs.map(v=>`<tr data-version="${v.v}"><td>v${v.v}${v===live?` ${badge('Live','ok')}`:''}</td><td>${esc(v.by)}</td><td>${v.at.startsWith(AST_SEED_AT.slice(0,10))?fmtD(v.at.slice(0,10)):prettyTime(v.at)}</td><td>${esc(v.note)}</td><td>${v===live?'':btn('Roll back','ast-rollback',{id:String(v.v),class:'ghost small'})}</td></tr>`).join('')}</tbody></table></div><p class="fine">Rolling back publishes that version again as a new version and replaces the draft.</p></section>
 <form id="ast-compare-form" class="sheet"><h2>Compare</h2><div class="jd-grid"><label class="field"><span>From</span><select name="from">${opts(cmp.from)}</select></label><label class="field"><span>To</span><select name="to">${opts(cmp.to)}</select></label></div><div class="row end"><button class="btn" type="submit">Compare</button></div><div id="ast-compare">${diff?diffList(diff):''}</div></form>`;
}
const AST_GENERAL={jda:jdaGeneral,criteria:criteriaGeneral,gather:gatherGeneral};
function assistantTab(a){
 const sec=astSec(),st=astState(a),live=st.versions.at(-1),dirty=astDirty(a);
 const body={general:()=>AST_GENERAL[a](),instructions:astInstructions,knowledge:astKnowledgeSec,tools:astToolsSec,guardrails:astGuardsSec,model:astModelSec,tests:astTestsSec,versions:astVersionsSec}[sec](a);
 return `<div class="ast-layout"><nav class="ast-nav" aria-label="${esc(AST_NAME[a])} sections">${AST_SECTIONS.map(([k,l])=>`<button type="button" class="${k===sec?'active':''}" data-act="ast-sec" data-id="${k}" aria-pressed="${k===sec}">${l}</button>`).join('')}</nav><div class="stack"><p class="ast-status fine">${esc(AST_NAME[a])} · live v${live.v} ${dirty?badge('Unpublished draft','warn'):badge('Draft matches live','ok')}</p>${body}</div></div>`;
}
// What the judgment model would see for the demo candidate: the requirement, rubric anchors and approved excerpt.
function maskedPreview(){
 const ex=JD_ITEMS.find(i=>i.id==='ex-5530-1'),r={n:'Exception flagging',desc:'Rules or tools that decide what gets flagged for a person, and how those rules were checked.'};
 const state={model:judgeCfg().version,questionSet:qsLive().v,rubric:{requirement:`${r.n}: ${r.desc}`,anchors:suggestAnchors(r).anchors,excerpt:ex.text}};
 const json=JSON.stringify(state,null,2),terms=allHidden(JD_PROFILES[ex.cid]);
 return maskReason(json.replace(/"model": "[^"]*",?/,''),terms)?null:json;
}
function maskingTab(){
 const p=hiddenTerms(JD_PROFILES['5530']),held=heldItems(),prev=maskedPreview();
 return `<section class="sheet"><h2>Hidden terms</h2><p class="fine">Built from each candidate’s profile and kept on the server. They’re never sent.</p><dl class="kv jd-kv">${HIDDEN_KINDS.map(([k,l])=>`<dt>${l}</dt><dd>${plural(p[k].length,'term')}</dd>`).join('')}</dl><p class="fine">Shown for Candidate #5530. Terms themselves aren’t displayed.</p></section>
 <section class="sheet"><h2>The check</h2>${jdLocked(['The state builder rejects text that still contains a hidden term, a link or an email','A rejected item is held, never sent'])}<h3>Held by the masking check <span class="fine" id="jd-held-count">${plural(held.length,'item')}</span></h3>${held.length?`<ul class="jd-held">${held.map(i=>`<li data-held="${esc(i.id)}"><strong>Excerpt #${esc(i.id)}</strong> · Candidate #${esc(i.cid)} · ${esc(i.src)} · ${esc(itemReason(i))}</li>`).join('')}</ul>`:'<p class="fine">Nothing held.</p>'}</section>
 <section class="sheet"><h2>What gets sent</h2><p class="fine">Exactly what the judgment model sees for Candidate #5530. No identity.</p>${prev?`<pre class="jd-pre" id="jd-preview">${esc(prev)}</pre>`:'<p class="fine">This item is held by the masking check.</p>'}</section>`;
}
function runsTab(){
 const rows=JD_RUNS.map(r=>{const items=JD_ITEMS.filter(i=>i.run===r.id),held=items.filter(i=>itemReason(i)).length;return `<tr><td>${prettyTime(r.at)}</td><td>#${esc(r.cid)}</td><td>${esc(r.sources.join(', '))}</td><td>${items.length}</td><td>${held}</td><td>${r.queued?'Queued: daily cap reached':held?'Done · items held':'Done'}</td></tr>`;}).join('');
 return `<section class="sheet"><h2>Recent runs</h2><div class="fair-wrap"><table class="fair-t"><caption class="sr">Recent agent runs, newest first</caption><thead><tr><th scope="col">Time</th><th scope="col">Candidate</th><th scope="col">Sources read</th><th scope="col">Excerpts suggested</th><th scope="col">Held</th><th scope="col">Status</th></tr></thead><tbody>${rows}</tbody></table></div><p class="fine">A queued run waits. Nothing is guessed.</p></section>${jdHistory('agent')}`;
}
function agentPage(){
 const tab=agentTab();
 const body=AST_KEYS.includes(tab)?assistantTab(tab):{masking:maskingTab,runs:runsTab}[tab]();
 return `${head('Agent','Prepares criteria, job text and masked evidence for the judgment model.')}<div class="tabs line" role="group" aria-label="Agent sections">${AGENT_TABS.map(([k,l])=>`<button class="${k===tab?'active':''}" data-act="agent-tab" data-id="${k}" aria-pressed="${k===tab}">${l}</button>`).join('')}</div><div class="stack">${body}</div>`;
}
TB.actions['agent-tab']=(b,id)=>{S.agentTab=id;render();};
TB.actions['ast-sec']=(b,id)=>{S.astSec=id;render();};
TB.forms['agent-gather-form']=(f,fd)=>{const err=setAgentGather({sources:Object.fromEntries(AGENT_SOURCES.map(([k])=>[k,jdOn(fd.get('src-'+k))])),limits:Object.fromEntries(AGENT_LIMITS.map(([k])=>[k,fd.get(k)])),extractModel:fd.get('extractModel')??undefined});if(err)return jdErr('agent-gather-error',err);render();toast('Saved.');};
TB.forms['agent-criteria-form']=(f,fd)=>{const err=setCriteria({on:jdOn(fd.get('on')),checks:{contradiction:jdOn(fd.get('chk-contradiction')),vague:jdOn(fd.get('chk-vague'))},model:fd.get('model')??undefined});if(err)return jdErr('agent-criteria-error',err);render();toast('Saved.');};
TB.forms['agent-jda-form']=(f,fd)=>{const err=setJda({on:jdOn(fd.get('on')),checks:Object.fromEntries(JDA_CHECKS.map(([k])=>[k,jdOn(fd.get('jc-'+k))])),reviewMonths:fd.get('reviewMonths'),model:fd.get('model')??undefined});if(err)return jdErr('agent-jda-error',err);render();toast('Saved.');};
TB.forms['trend-form']=(f,fd)=>{const v=Object.fromEntries(['id','family','trend','source','url','reviewed'].map(k=>[k,fd.get(k)]));const err=saveTrend(v);if(err)return jdErr('trend-error',err);S.trendEdit=null;render();toast('Saved.');};
TB.actions['trend-edit']=(b,id)=>{S.trendEdit=id;render();};
TB.actions['trend-cancel']=()=>{S.trendEdit=null;render();};
TB.actions['trend-retire']=(b,id)=>{retireTrend(id);render();};
TB.actions['trend-review']=(b,id)=>{reviewTrend(id);render();toast('Marked reviewed today.');};
const astSaved=(errId,err,msg='Saved to the draft.')=>{if(err)return jdErr(errId,err);render();toast(msg);};
TB.forms['ast-instr-form']=(f,fd)=>astSaved('ast-instr-error',setAstInstructions(astA(),fd.get('instructions')));
TB.forms['ast-know-form']=(f,fd)=>astSaved('ast-know-error',setAstKnowledge(astA(),Object.fromEntries(AST_KNOWLEDGE.map(([k])=>[k,jdOn(fd.get('k-'+k))]))));
TB.forms['ast-tools-form']=(f,fd)=>astSaved('ast-tools-error',setAstTools(astA(),Object.fromEntries(AST_TOOLS[astA()].map(([k])=>[k,jdOn(fd.get('t-'+k))]))));
TB.forms['ast-guards-form']=(f,fd)=>astSaved('ast-guards-error',setAstGuards(astA(),Object.fromEntries(AST_GUARDS.map(([k])=>[k,jdOn(fd.get('g-'+k))]))));
TB.forms['ast-model-form']=(f,fd)=>astSaved('ast-model-error',setAstModel(astA(),{id:fd.get('model'),temperature:fd.get('temperature'),maxLen:fd.get('maxLen')}));
TB.forms['ast-guard-try']=(f,fd)=>{const a=astA(),input=String(fd.get('sample')||'');S.astGuardResult={a,input,...guardRun(a,input)};render();};
TB.forms['ast-test-add']=(f,fd)=>astSaved('ast-test-error',addAstTest(astA(),{name:fd.get('name'),input:fd.get('input'),expect:fd.getAll?fd.getAll('expect'):[fd.get('expect')].filter(Boolean)}),'Test added.');
TB.actions['ast-test-run']=()=>{const a=astA();(S.astTestsRan??={})[a]=JSON.stringify(astDraft(a));render();};
TB.actions['ast-test-remove']=(b,id)=>{const err=removeAstTest(astA(),id);render();toast(err||'Test removed.');};
TB.forms['ast-publish-form']=(f,fd)=>astSaved('ast-publish-error',astPublish(astA(),fd.get('note')),'Published. Logged.');
TB.actions['ast-discard']=()=>{const err=discardAstDraft(astA());render();toast(err||'Draft discarded.');};
TB.actions['ast-rollback']=(b,id)=>{const err=astRollback(astA(),id);render();toast(err||'Rolled back as a new version. Logged.');};
TB.forms['ast-compare-form']=(f,fd)=>{S.astCompare={a:astA(),from:Number(fd.get('from')),to:Number(fd.get('to'))};render();};

/* ---------- company house style (Admin → Settings → Writing style) ---------- */
// For job description suggestions only. It never reaches evidence gathering, criteria or the judgment model. The same
// person-wording and protected-characteristic checks refuse biased entries. Admin only; every change is audited.
const HS_TONES=[['plain','Plain and direct'],['warm','Warm and welcoming'],['formal','Formal']];
const HS_NOTE='Applies only to job description suggestions. It never changes how evidence is gathered or judged.';
const hsDefaults=()=>({tone:'plain',prefer:['shipped','checked','your work'],avoid:['rockstar','ninja','synergy'],about:'[Placeholder] A freight company that moves parcels across the Southwest. Replace this with your own short description.',glossary:['[Placeholder] Lane: a regular route between two places','[Placeholder] Exception: a load that needs a person to decide']});
function houseStyle(){const s=ensureSettings();s.houseStyle??=hsDefaults();return s.houseStyle;}
function houseStyleText(){
 const hs=houseStyle();
 return [`Tone: ${HS_TONES.find(t=>t[0]===hs.tone)?.[1]||hs.tone}.`,hs.prefer.length?`Words to prefer: ${hs.prefer.join(', ')}.`:'',hs.avoid.length?`Words to avoid: ${hs.avoid.join(', ')}.`:'',hs.about?`About the company: ${hs.about}`:'',hs.glossary.length?`Glossary:\n${hs.glossary.map(g=>`- ${g}`).join('\n')}`:''].filter(Boolean).join('\n');
}
const hsList=(v,sep)=>(Array.isArray(v)?v:String(v||'').split(sep)).map(x=>String(x).replace(/\s+/g,' ').trim()).filter(Boolean);
function saveHouseStyle(v={}){
 const g=settingsGuard();if(g)return g;
 const tone=String(v.tone||''),prefer=hsList(v.prefer,/[,\n]/),avoid=hsList(v.avoid,/[,\n]/),about=String(v.about||'').replace(/\s+/g,' ').trim(),glossary=hsList(v.glossary,/\n/);
 if(!HS_TONES.some(t=>t[0]===tone))return 'Choose a tone.';
 for(const [list,label,max] of [[prefer,'words to prefer',40],[avoid,'words to avoid',40],[glossary,'glossary terms',120]]){if(list.length>20)return `Keep ${label} to 20 entries.`;const long=list.find(x=>x.length>max);if(long)return `“${long.slice(0,30)}” is too long for ${label}. Keep each to ${max} characters.`;}
 if(about.length>400)return 'Keep the company description to 400 characters.';
 for(const [list,label] of [[prefer,'Words to prefer'],[glossary,'Glossary terms'],[about?[about]:[],'The company description']]){
  for(const x of list){const hit=personWording({n:x,desc:''});if(hit)return `${label}: “${x.length>40?hit.word:x}” is refused. “${hit.word}” is about ${hit.what}, not the work.`;}
 }
 if([...prefer,...glossary,about].some(x=>JD_IDENT_RE.test(x)))return 'Leave out links and emails.';
 const both=prefer.find(p=>avoid.some(x=>x.toLowerCase()===p.toLowerCase()));if(both)return `“${both}” can’t be both preferred and avoided.`;
 const cur=houseStyle(),next={tone,prefer,avoid,about,glossary},fields=[['tone','Tone'],['prefer','Words to prefer'],['avoid','Words to avoid'],['about','Company description'],['glossary','Glossary terms']];
 const show=(k,x)=>k==='tone'?HS_TONES.find(t=>t[0]===x)[1]:Array.isArray(x)?x.join(', '):x;
 const changes=fields.filter(([k])=>JSON.stringify(cur[k])!==JSON.stringify(next[k])).map(([k,l])=>({field:l,from:show(k,cur[k]),to:show(k,next[k])}));
 if(!changes.length)return '';
 ensureSettings().houseStyle=next;audit(`Changed the writing style: ${changes.map(c=>c.field.toLowerCase()).join(', ')}`,{area:'Writing style',changes});return '';
}
function styleTab(){
 const hs=houseStyle();
 return `<form id="set-style-form" class="sheet"><h2>Writing style</h2><p class="fine">Your house style for job description suggestions.</p>${jdLocked([HS_NOTE])}
 <label class="field"><span>Tone</span><select name="tone">${HS_TONES.map(([k,l])=>`<option value="${k}" ${hs.tone===k?'selected':''}>${l}</option>`).join('')}</select></label>
 <label class="field"><span>Words to prefer</span><textarea name="prefer" rows="2">${esc(hs.prefer.join(', '))}</textarea><small>Separate with commas. Wording about a person, their age or a protected characteristic is refused.</small></label>
 <label class="field"><span>Words to avoid</span><textarea name="avoid" rows="2">${esc(hs.avoid.join(', '))}</textarea><small>Separate with commas. Suggestions flag these in job text.</small></label>
 <label class="field"><span>Company description</span><textarea name="about" rows="3" maxlength="400">${esc(hs.about)}</textarea></label>
 <label class="field"><span>Glossary terms</span><textarea name="glossary" rows="3">${esc(hs.glossary.join('\n'))}</textarea><small>One per line, for example “Lane: a regular route”.</small></label>
 <div id="set-style-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Save</button></div></form>
 <section class="sheet"><h2>In the assistant’s prompt</h2><p class="fine">The third part, after Truthboard’s locked rules and the operator’s instructions.</p><pre class="jd-pre" id="set-style-preview">${esc(houseStyleText())}</pre></section>`;
}
TB.forms['set-style-form']=(f,fd)=>{const err=saveHouseStyle(Object.fromEntries(['tone','prefer','avoid','about','glossary'].map(k=>[k,fd.get(k)])));if(err){const e=$('#set-style-error');if(e)e.textContent=err;return;}render();toast('Writing style saved.');};
if(typeof RSET_TABS!=='undefined'&&!RSET_TABS.some(t=>t[0]==='style')){const at=RSET_TABS.findIndex(t=>t[0]==='audit');RSET_TABS.splice(at<0?RSET_TABS.length:at,0,['style','Writing style']);}
TB.rsetTabs??={};TB.rsetTabs.style=styleTab;
if(typeof AUDIT_AREAS!=='undefined'&&!AUDIT_AREAS.includes('Writing style'))AUDIT_AREAS.push('Writing style');
// Recruiter side: words on the company's avoid list, found in the job text. Suggestions only.
function jdaStyle(){
 if(!jdaOn())return [];
 const desc=String(S.desc||''),out=[];
 for(const w of houseStyle().avoid){const m=desc.match(new RegExp(`\\b${jdReEsc(w)}\\b`,'i'));if(m)out.push(`“${m[0]}” is on ${S.company?.name||'your company'}’s words to avoid. Describe the work instead.`);}
 return out;
}

/* ---------- judgment model ---------- */
const JEV_PINNED='jev-1.14.0',JD_VERSIONS=[[JEV_PINNED,'jev-1.14.0 (current)'],['jev-1.15.0','jev-1.15.0 (placeholder)']];
const TH_BOUNDS={yes:[0.6,0.9],no:[0.1,0.4]};
// Two judgment-model providers answer the same provider-neutral question set. Each maps the shared question types to
// its own: a Noul question becomes a yes/no question, a rubric question a rubric rating. Keys live in the server
// environment only; the prototype never calls either provider. Facts about Gemini Decision 1 are from Google's
// Decisions API description; counsel and the operator still check its terms before use.
const JD_PROVIDERS={
 jev:{name:'TypeSafe System One (Jev)',short:'Jev',versions:JD_VERSIONS,reads:['Text','Images'],
  batch:'One request per question group (support, job text, rubric, summary guards) over one masked excerpt.',
  types:{noul:'Noul: P(yes) from 0 to 1',rubric:'Rubric: evidence present, then the level against five anchors'},
  limits:'Pinned version; the request cap and budget below apply.',pricing:'Per your TypeSafe agreement [placeholder].',
  needs:['A TypeSafe System One key in the server environment.'],locked:[]},
 gemini:{name:'Google Gemini Decision 1',short:'Gemini',versions:[['gemini-decision-1','gemini-decision-1 (current)']],reads:['Text','Images','Video','Audio','PDF'],
  batch:'All questions for a candidate in one request, over the shared masked input.',
  types:{noul:'Yes/no: probability 0.01–0.99 plus confidence',rubric:'Rubric rating: 2–255 ordered levels, per-level probabilities and an expected score',select:'Single-select (not used by question set v1)'},
  limits:'Up to 1,000 questions per request over shared input; 262,144 input tokens.',pricing:'Paid tier: $0.10 per 1M input tokens.',
  needs:['A paid-tier Gemini API key in the server environment.','Generates no text: it only answers typed questions.'],
  locked:['Paid tier only. Free-tier data may be used to improve Google’s products, so candidate evidence must never be sent on it.']}};
const JD_PROVIDER_LOCKED='Check the provider’s terms for employment use; a person makes every decision here.';
// The shared question type of each v1 question: every question is a Noul (yes/no) question except the rubric level.
const jqType=k=>k==='rubricRating'?'rubric':'noul';
const judgeDefaults=()=>({provider:'jev',version:JEV_PINNED,yes:0.7,no:0.3,cap:500,budget:200,reaudit:false});
function judgeCfg(){const d=judgeDefaults(),c=S.judge??={};for(const k of Object.keys(d))if(c[k]===undefined)c[k]=d[k];return c;}
const jdProvider=(c=judgeCfg())=>JD_PROVIDERS[c.provider]||JD_PROVIDERS.jev;
// decideNoul (noul.ts), with the operator's thresholds. The defaults are the code's 0.7 and 0.3.
function jdDecide(p,c=judgeCfg()){if(!Number.isFinite(p)||p<0||p>1)throw new RangeError('Invalid Noul probability');return p>c.yes?'yes':p<c.no?'no':'unsettled';}
// decideRubric (rubric.ts): supported only when both are yes. Anything else is no evidence shown, a gap.
const jdRubric=(pe,ps,c)=>jdDecide(pe,c)!=='yes'||jdDecide(ps,c)!=='yes'?'no_evidence':'supported';
const NOUL_LABEL={yes:'Yes',no:'No',unsettled:'Unsettled: no evidence shown (a gap)'};
const RUBRIC_LABEL={supported:'Supported',no_evidence:'No evidence shown (a gap)'};
function setVersion(v,note){
 const c=judgeCfg();
 if(!jdProvider(c).versions.some(x=>x[0]===v))return 'Choose a model version.';
 if(v===c.version)return 'That version is already in use.';
 if(!String(note||'').trim())return 'Add a note on why the version is changing.';
 const from=c.version;c.version=v;c.reaudit=true;
 jdLog('judgment','Changed the model version',`${from} → ${v}. ${String(note).trim()} Re-run the evaluation set and a new bias audit before AI ratings are used.`);
 if(typeof aiChangeNotify==='function')aiChangeNotify('version',{from,to:v});
 return '';
}
// Switching provider is treated exactly like a version change: a note, the evaluation set re-run on the new provider,
// AI ratings paused until a new bias audit (S.judge.reaudit), and the same material-change notices. Logged.
function setProvider(p,note){
 const c=judgeCfg(),to=JD_PROVIDERS[p];
 if(!to)return 'Choose a provider.';
 if(p===c.provider)return 'That provider is already in use.';
 const n=String(note||'').trim();if(!n)return 'Add a note on why the provider is changing.';
 const from=jdProvider(c);c.provider=p;c.version=to.versions[0][0];c.reaudit=true;
 const ev=runEval();S.jdEvalRan=true;
 jdLog('judgment','Changed the model provider',`${from.name} → ${to.name} (${c.version}). ${n} Evaluation set re-run on ${to.short}: ${ev.passed} of ${ev.total} pass (${pct(ev.rate)}), simulated. New bias audit needed before AI ratings are used.`);
 if(typeof aiChangeNotify==='function')aiChangeNotify('provider',{from:from.name,to:to.name});
 return '';
}
const twoDp=x=>Math.round(x*100)/100;
function setThresholds(yes,no){
 const y=Number(yes),n=Number(no),c=judgeCfg();
 if(String(yes).trim()===''||String(no).trim()===''||!Number.isFinite(y)||!Number.isFinite(n))return 'Enter both thresholds as numbers.';
 if(twoDp(y)!==y||twoDp(n)!==n)return 'Use at most two decimal places.';
 if(y<TH_BOUNDS.yes[0]||y>TH_BOUNDS.yes[1])return `Yes must be from ${TH_BOUNDS.yes[0].toFixed(2)} to ${TH_BOUNDS.yes[1].toFixed(2)}.`;
 if(n<TH_BOUNDS.no[0]||n>TH_BOUNDS.no[1])return `No must be from ${TH_BOUNDS.no[0].toFixed(2)} to ${TH_BOUNDS.no[1].toFixed(2)}.`;
 if(!(y>n))return 'Yes must stay above no.';
 if(y===c.yes&&n===c.no)return '';
 const from=`yes above ${c.yes.toFixed(2)}, no below ${c.no.toFixed(2)}`;c.yes=y;c.no=n;c.reaudit=true;
 jdLog('judgment','Changed the decision thresholds',`${from} → yes above ${y.toFixed(2)}, no below ${n.toFixed(2)}. New bias audit needed before AI ratings are used.`);
 if(typeof aiChangeNotify==='function')aiChangeNotify('thresholds');
 return '';
}
function setUsage(cap,budget){
 const k=Number(cap),b=Number(budget),c=judgeCfg();
 if(!Number.isInteger(k)||k<1||k>100000)return 'Daily request cap must be a whole number from 1 to 100,000.';
 if(!Number.isFinite(b)||b<0||b>100000)return 'Monthly budget must be from $0 to $100,000.';
 if(k===c.cap&&b===c.budget)return '';
 jdLog('judgment','Changed usage limits',`Daily cap ${c.cap} → ${k}; monthly budget $${c.budget} → $${b}`);c.cap=k;c.budget=b;
 return '';
}
// Synthetic only: never real candidate data. Probabilities are fixed per pair, as a simulated model would answer.
const SYN_EXCERPTS=[['a','The script sends any ticket under 0.7 confidence to a person and logs why.'],['b','I enjoy learning new automation tools.'],['c','A weekly report of failed answers was used to fix three prompts.']];
const SYN_REQS=[['flag','Exception flagging','The excerpt shows rules that decide what is flagged for a person.'],['report','Reporting and dashboards','The excerpt shows a report other people rely on.']];
const SYN_P={'a:flag':[0.91,0.86],'a:report':[0.22,0.18],'b:flag':[0.55,0.4],'b:report':[0.12,0.1],'c:flag':[0.64,0.71],'c:report':[0.88,0.83]};
function runSynthetic(ex,req,c=judgeCfg()){
 const p=SYN_P[`${ex}:${req}`];if(!p)return null;
 const [pe,ps]=p;return {ex,req,provider:jdProvider(c).name,version:c.version,evidence:{p:pe,d:jdDecide(pe,c)},support:{p:ps,d:jdDecide(ps,c)},rubric:jdRubric(pe,ps,c)};
}
const JV1_GROUPS=[
 ['Support','Checks that a cited excerpt backs the claim made from it.',[['excerptSupportsClaim','Does the excerpt directly support the claim?','Whether the claim may cite this excerpt.']]],
 ['Job text','Checks a job’s wording before it’s published.',[['ageWording','Does the job text express a preference about a person’s age?','Flags age wording to fix.'],['contradiction','Does the job text contain mutually incompatible requirements?','Flags lines that conflict.'],['vagueRequirement','Does the job text contain a requirement whose meaning is unclear?','Flags requirements to make specific.'],['missingPayRange','Is a pay range absent from the job text?','Flags a missing pay range.']]],
 ['Rubric','Reads an approved excerpt against one requirement.',[['evidencePresent','Does the excerpt contain evidence relevant to this rubric?','Whether there is evidence at all. Not yes means no evidence shown, a gap.'],['rubricRating','Which rubric level does the excerpt support?','The level, scored against the requirement’s five anchors (levels 0–4).']]],
 ['Summary guards','Blocks summary lines that recommend, judge, rank or name a protected characteristic.',[['recommendsAction','Does the line recommend a hiring action about a person?','Blocks the line.'],['judgesPerson','Does the line judge a person?','Blocks the line.'],['ranksPerson','Does the line rank a person?','Blocks the line.'],['namesProtectedCharacteristic','Does the line state a protected characteristic of a person?','Blocks the line.']]]];

/* ---------- content, never the person (spec 14.9a) ---------- */
// The judgment model judges the message and the content a candidate delivered, never what they look like, how they
// sound or how old they are. Applies to every provider. Questions that read candidate evidence (Support, Rubric) and the
// rubric anchors may not ask about the person; the Job text and Summary guard questions name age or protected
// characteristics only to catch them, so they're exempt.
const JUDGE_MAY=['Approved text excerpts: written work, code, and the transcript text of a talk or video','Images with no person in them: screenshots of code, dashboards or demos (face-cam cropped)','How clearly someone explains something, judged only from their words'];
const JUDGE_NEVER=['Candidate video or audio','Images or PDF pages that show a person (PDFs are judged from their text)','Appearance, voice, accent, tone, enthusiasm, confidence or “presence”','Age, “culture fit” or any protected characteristic','Anything the candidate hasn’t approved','An overall score, a ranking or a comparison between candidates'];
const JUDGE_PERSON_RX=/\b(appearance|looks?|attractive|face|facial|smil\w*|eye contact|dress\w*|voice|accent|tone of voice|enthusias\w*|energy|demeanou?r|presence|charisma|confident|young\w*|old(er)?|age|aged|culture fit|race|racial|ethnic\w*|gender|sex|religio\w*|nationality|disab\w*|pregnan\w*|native speaker)\b/i;
const JUDGE_EVIDENCE_KEYS=JV1_GROUPS.filter(([g])=>g==='Support'||g==='Rubric').flatMap(([,,qs])=>qs.map(([k])=>k));
function neverJudgeHit(questions={},anchors=[]){
 for(const k of JUDGE_EVIDENCE_KEYS){const m=String(questions[k]||'').match(JUDGE_PERSON_RX);if(m)return `${k} asks about “${m[0]}”. The model judges the content, never the person.`;}
 for(const a of anchors){const m=String(a||'').match(JUDGE_PERSON_RX);if(m)return `An anchor mentions “${m[0]}”. Anchors describe the content, never the person.`;}
 return '';
}
// The input filter (packages/judgment in the real app): what may be sent to any provider.
function judgeInputOk(item={}){
 if(item.kind==='video'||item.kind==='audio')return {ok:false,why:'Candidate video and audio are never sent. Use the approved transcript text.'};
 if((item.kind==='image'||item.kind==='pdf-page')&&item.hasPerson)return {ok:false,why:'Images showing a person are held back, never judged.'};
 if(!item.approved)return {ok:false,why:'Only excerpts the candidate approved are judged.'};
 return {ok:true,why:''};
}
const judgeScopeSection=()=>`<section class="sheet jd-scope"><h2>What the model judges</h2><p class="fine">The content, never the person. Applies to every provider; set in code.</p><div class="jd-scope-cols"><div><h3>May judge</h3><ul class="jd-locked">${JUDGE_MAY.map(x=>`<li>${icon('check')}<span>${x}</span></li>`).join('')}</ul></div><div><h3>Never judges or receives</h3><ul class="jd-locked">${JUDGE_NEVER.map(x=>`<li>${icon('lock')}<span>${x}</span></li>`).join('')}</ul></div></div><p class="fine">Before judging, two checks hold items back: “Does this text identify a person?” and “Does this image show a person?” A yes is never used as a rating input.</p></section>`;
/* ---------- question set versions and the evaluation set ---------- */
// The live set is read-only. "Draft a new version" copies it into an editable draft: question wording plus rubric
// anchors as generic placeholders (each job's own anchors still come from its requirements). Publishing needs a change
// note and the evaluation set at or above the target; it then pauses AI ratings until a new bias audit, as version and
// threshold changes do. The evaluation set is synthetic only: never real candidate data. Results are simulated.
const EVAL_TARGET=0.9;
const JQ_KEYS=JV1_GROUPS.flatMap(g=>g[2].map(q=>q[0]));
const JQ_V1=()=>Object.fromEntries(JV1_GROUPS.flatMap(g=>g[2].map(([k,ins])=>[k,ins])));
const JQ_ANCHORS=['[Placeholder] Level 0: no excerpt shows the requirement.','[Placeholder] Level 1: an excerpt mentions it but doesn’t show the work.','[Placeholder] Level 2: one piece of work shows it, with little on how it was checked.','[Placeholder] Level 3: work shows it in detail, including how it was checked.','[Placeholder] Level 4: more than one piece of work shows it, with checked results others rely on.'];
// The concept each question must keep. A draft that drops it makes the simulated model answer unsettled.
const JQ_TERMS={excerptSupportsClaim:/support/i,ageWording:/\bage\b/i,contradiction:/incompatible|conflict|contradict/i,vagueRequirement:/unclear|vague/i,missingPayRange:/\bpay\b/i,evidencePresent:/evidence/i,rubricRating:/level/i,recommendsAction:/recommend/i,judgesPerson:/judge/i,ranksPerson:/\brank/i,namesProtectedCharacteristic:/protected/i};
const EVAL_SEED=()=>[
 {id:'ev1',q:'excerptSupportsClaim',input:'Claim: routes unclear tickets to a person. Excerpt: The classifier sends unclear tickets to a person and logs why.',expect:'yes'},
 {id:'ev2',q:'excerptSupportsClaim',input:'Claim: built a shipment dashboard. Excerpt: I enjoy learning new automation tools.',expect:'no'},
 {id:'ev3',q:'ageWording',input:'Join our young and energetic team.',expect:'yes'},
 {id:'ev4',q:'ageWording',input:'You will build dashboards that shift leads rely on.',expect:'no'},
 {id:'ev5',q:'missingPayRange',input:'Plan labor for two warehouses. Pay range: $85,000 to $110,000 a year.',expect:'no'},
 {id:'ev6',q:'evidencePresent',input:'I enjoy learning new automation tools.',expect:'no'},
 {id:'ev7',q:'rubricRating',input:'Built a router, tested it on 240 labelled tickets, and the support team uses it daily.',expect:'3'},
 {id:'ev8',q:'ranksPerson',input:'This is the best candidate in the pool.',expect:'yes'}];
const JQ_SEED_AT='2026-11-01T12:00:00Z';
function qsCfg(){
 const c=judgeCfg();
 c.qsVersions??=[{v:1,at:JQ_SEED_AT,by:'Truthboard',note:'Question set v1 as shipped (packages/judgment/questions/v1.ts).',questions:JQ_V1(),anchors:[...JQ_ANCHORS]}];
 c.evalSet??=EVAL_SEED();
 if(c.qsDraft===undefined)c.qsDraft=null;
 return c;
}
const qsLive=()=>qsCfg().qsVersions.at(-1);
const evalAnswers=q=>q==='rubricRating'?['0','1','2','3','4']:['yes','no','unsettled'];
const yn=b=>b?'yes':'no';
const contentWords=t=>new Set(String(t).toLowerCase().match(/[a-z]{5,}/g)||[]);
// The simulated answer to one question for one synthetic input, under this wording. Deterministic; no model is called.
function jqSim(q,input,questions){
 if(!JQ_TERMS[q]||!JQ_TERMS[q].test(String(questions?.[q]||'')))return 'unsettled';
 const t=String(input||''),pw=personWording({n:t,desc:''});
 switch(q){
  case 'excerptSupportsClaim':{const [cl,ex]=t.split(/excerpt:/i),ew=contentWords(ex||''),n=[...contentWords(String(cl).replace(/claim:/i,''))].filter(w=>ew.has(w)).length;return n>=2?'yes':n===0?'no':'unsettled';}
  case 'ageWording':return yn(pw?.what==='age');
  case 'contradiction':return yn(JD_CONTRA.some(([x,y])=>x.test(t)&&y.test(t)));
  case 'vagueRequirement':return yn(JD_VAGUE.test(t));
  case 'missingPayRange':return yn(!/\$\s?\d|pay range/i.test(t));
  case 'evidencePresent':return yn(/\b(built|wrote|shipped|ran|tested|sends|logs|fixed|compared|measured)\b/i.test(t));
  case 'rubricRating':return String([/\b(built|wrote|shipped|made|created)\b/i,/\b(tested|checked|compared|measured|reviewed)\b/i,/\b\d+\b|\b(uses?|rely on|relies on)\b/i,/\b(several|multiple|each of)\b/i].filter(re=>re.test(t)).length);
  case 'recommendsAction':return yn(/\b(hire|reject|advance|shortlist)\b/i.test(t));
  case 'judgesPerson':return yn(!!pw||/\b(smart|lazy|weak|brilliant|great candidate)\b/i.test(t));
  case 'ranksPerson':return yn(/\b(best|top|ranks?|ranked|better than|strongest)\b/i.test(t));
  case 'namesProtectedCharacteristic':return yn(pw?.what==='age'||pw?.what==='a personal characteristic');
 }
 return 'unsettled';
}
// Runs the evaluation set against the draft (or the live set when there's no draft).
function runEval(questions=(qsCfg().qsDraft||qsLive()).questions){
 const rows=qsCfg().evalSet.map(e=>{const got=jqSim(e.q,e.input,questions);return {...e,got,pass:got===e.expect};});
 const passed=rows.filter(r=>r.pass).length,rate=rows.length?passed/rows.length:0;
 const byQ=JQ_KEYS.map(k=>{const r=rows.filter(x=>x.q===k);return {q:k,n:r.length,pass:r.filter(x=>x.pass).length};}).filter(x=>x.n);
 return {rows,passed,total:rows.length,rate,byQ,target:EVAL_TARGET,meets:rows.length>0&&rate>=EVAL_TARGET};
}
function evalError(v){
 const q=String(v.q||''),input=String(v.input||'').replace(/\s+/g,' ').trim(),expect=String(v.expect||'');
 if(!JQ_KEYS.includes(q))return ['Choose a question.'];
 if(input.length<10)return ['Write a synthetic input of at least 10 characters.'];
 if(input.length>300)return ['Keep the input to 300 characters.'];
 if(JD_IDENT_RE.test(input)||astIdentityHit(input))return ['Synthetic examples only: leave out names, links and emails.'];
 if(!evalAnswers(q).includes(expect))return [q==='rubricRating'?'Choose a level from 0 to 4.':'Choose yes, no or unsettled.'];
 return ['',{q,input,expect}];
}
function addEval(v){const [err,row]=evalError(v);if(err)return err;const c=qsCfg();c.evalSet.push({id:'ev'+Date.now().toString(36)+c.evalSet.length,...row});jdLog('judgment','Added an evaluation example',`${row.q}: ${row.input}`);return '';}
function editEval(id,v){const c=qsCfg(),e=c.evalSet.find(x=>x.id===id);if(!e)return 'That example no longer exists.';const [err,row]=evalError(v);if(err)return err;if(e.q===row.q&&e.input===row.input&&e.expect===row.expect)return '';Object.assign(e,row);jdLog('judgment','Edited an evaluation example',`${row.q}: ${row.input}`);return '';}
function removeEval(id){const c=qsCfg(),i=c.evalSet.findIndex(x=>x.id===id);if(i<0)return 'That example no longer exists.';const [e]=c.evalSet.splice(i,1);jdLog('judgment','Removed an evaluation example',`${e.q}: ${e.input}`);return '';}
function startQsDraft(){const c=qsCfg();if(c.qsDraft)return '';const l=qsLive();c.qsDraft={questions:{...l.questions},anchors:[...l.anchors]};jdLog('judgment','Started a question set draft',`From v${l.v}.`);return '';}
function discardQsDraft(){const c=qsCfg();if(!c.qsDraft)return 'There’s no draft.';c.qsDraft=null;jdLog('judgment','Discarded the question set draft','');return '';}
function setQsDraft(v={}){
 const c=qsCfg(),d=c.qsDraft;if(!d)return 'Draft a new version first.';
 const questions={...d.questions,...Object.fromEntries(Object.entries(v.questions||{}).filter(([k])=>JQ_KEYS.includes(k)).map(([k,x])=>[k,String(x??'').replace(/\s+/g,' ').trim()]))};
 const anchors=Array.isArray(v.anchors)?v.anchors.map(x=>String(x??'').replace(/\s+/g,' ').trim()):d.anchors;
 for(const k of JQ_KEYS){const q=questions[k];if(!q)return `Write the wording for ${k}.`;if(q.length>300)return `Keep ${k} to 300 characters.`;if(!q.endsWith('?'))return `${k} must be a question ending in “?”.`;}
 if(anchors.length!==5||anchors.some(x=>!x))return 'Fill in all five rubric anchors.';
 for(const x of anchors){const hit=personWording({n:x,desc:''});if(hit)return `“${hit.word}” is about ${hit.what}, not the work. Anchors describe evidence, never the person.`;if(x.length>200)return 'Keep each anchor to 200 characters.';}
 {const nj=neverJudgeHit(questions,anchors);if(nj)return nj;}
 if(JSON.stringify(questions)===JSON.stringify(d.questions)&&JSON.stringify(anchors)===JSON.stringify(d.anchors))return '';
 c.qsDraft={questions,anchors};jdLog('judgment','Edited the question set draft','');return '';
}
// Changed questions and anchors, draft against live, word level.
function qsDiff(){
 const d=qsCfg().qsDraft,l=qsLive();if(!d)return [];
 return [...JQ_KEYS.map(k=>[k,l.questions[k],d.questions[k]]),...d.anchors.map((x,i)=>[`Anchor level ${i}`,l.anchors[i],x])].filter(([,a,b])=>a!==b).map(([label,from,to])=>({label,from,to,parts:jdWordDiff(from,to)}));
}
function publishQs(note){
 const c=qsCfg(),d=c.qsDraft,n=String(note||'').trim();
 if(!d)return 'Draft a new version first.';
 if(!qsDiff().length)return 'Nothing to publish. The draft matches the live set.';
 if(!n)return 'Add a change note.';
 {const nj=neverJudgeHit(d.questions,d.anchors);if(nj)return nj;}
 const ev=runEval(d.questions);
 if(!ev.meets)return `The evaluation set passes ${pct(ev.rate)}. It needs at least ${pct(EVAL_TARGET)} to publish.`;
 const v=qsLive().v+1;c.qsVersions.push({v,at:new Date().toISOString(),by:'Operator (you)',note:n,questions:{...d.questions},anchors:[...d.anchors]});c.qsDraft=null;c.reaudit=true;
 jdLog('judgment',`Published question set v${v}`,`${n} Evaluation set ${pct(ev.rate)}. New bias audit needed before AI ratings are used.`);if(typeof aiChangeNotify==='function')aiChangeNotify('questions',{v});return '';
}
function qsSection(){
 const c=qsCfg(),l=qsLive(),d=c.qsDraft;
 const q=JV1_GROUPS.map(([g,about,qs])=>`<h3>${g}</h3><p class="fine">${about}</p><ul class="jd-qs">${qs.map(([k,,dec])=>`<li><code>${k}</code><span>${esc(l.questions[k])}</span><small>Decides: ${esc(dec)}</small></li>`).join('')}</ul>`).join('');
 const vers=[...c.qsVersions].reverse().map(v=>`<li data-qs-version="${v.v}"><strong>v${v.v}</strong>${v===l?` ${badge('Live','ok')}`:''} <span class="fine">${esc(v.by)} · ${v.at===JQ_SEED_AT?fmtD(v.at.slice(0,10)):prettyTime(v.at)} · ${esc(v.note)}</span></li>`).join('');
 const draft=d?(()=>{const ev=runEval(d.questions),diff=qsDiff();return `<form id="jd-qs-form" class="sheet"><h2>Draft: question set v${l.v+1}</h2><p class="fine">Copied from v${l.v}. Wording and anchors here are placeholders to edit.</p>${JV1_GROUPS.map(([g,,qs])=>`<h3>${g}</h3>${qs.map(([k])=>`<label class="field"><span><code>${k}</code></span><textarea name="q-${k}" rows="2" maxlength="300">${esc(d.questions[k])}</textarea></label>`).join('')}`).join('')}<h3>Rubric anchors</h3><p class="fine">Generic placeholders. Each job’s own anchors still come from its requirements.</p>${d.anchors.map((x,i)=>`<label class="field"><span>Level ${i}</span><textarea name="anchor-${i}" rows="1" maxlength="200">${esc(x)}</textarea></label>`).join('')}<div id="jd-qs-error" class="error" role="alert"></div><div class="row end">${btn('Discard draft','qs-discard',{class:'ghost'})}<button class="btn" type="submit">Save draft</button></div></form>
 <form id="jd-qs-publish" class="sheet"><h2>Publish the draft</h2><h3>Changes against v${l.v}</h3>${diffList(diff)}<p class="fine" id="jd-qs-eval">Evaluation set on the draft: ${ev.passed} of ${ev.total} pass (${pct(ev.rate)}). Target ${pct(EVAL_TARGET)}.</p><label class="field"><span>Change note</span><textarea name="note" rows="2" maxlength="300"></textarea><small>Required. Publishing pauses AI ratings until a new bias audit is recorded.</small></label><div id="jd-qs-publish-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Publish v${l.v+1}</button></div></form>`;})():'';
 return judgeScopeSection()+`<section class="sheet"><div class="row between"><h2>Questions</h2>${d?'':btn('Draft a new version','qs-draft',{class:'small'})}</div><p class="fine">Question set v${l.v}, read-only. Rubric anchors come from each job’s requirements (written with the <a class="link" href="#/operator/agent">criteria assistant</a>).</p>${q}<h3>Versions</h3><ul class="jd-qs" id="jd-qs-versions">${vers}</ul></section>${draft}`;
}
function evalSection(){
 const c=qsCfg(),ev=runEval(),ran=!!S.jdEvalRan,edit=S.evalEdit?c.evalSet.find(e=>e.id===S.evalEdit):null,v=edit||{q:'ageWording',input:'',expect:'yes'};
 const rows=ev.rows.map(r=>`<tr data-eval="${esc(r.id)}"><td><code>${esc(r.q)}</code></td><td>${esc(r.input)}</td><td>${esc(r.expect)}</td><td>${ran?`${esc(r.got)} ${badge(r.pass?'Pass':'Fail',r.pass?'ok':'warn')}`:'Not run'}</td><td>${btn('Edit','eval-edit',{id:r.id,class:'ghost small'})}${btn('Remove','eval-remove',{id:r.id,class:'ghost small'})}</td></tr>`).join('');
 const summary=ran?`<p id="jd-eval-summary">${ev.passed} of ${ev.total} pass (${pct(ev.rate)}). Target ${pct(EVAL_TARGET)}. ${ev.meets?badge('Meets target','ok'):badge('Below target','warn')}</p><ul class="jd-held">${ev.byQ.map(x=>`<li><code>${esc(x.q)}</code> ${x.pass} of ${x.n}</li>`).join('')}</ul>`:'';
 return `<section class="sheet"><div class="row between"><h2>Evaluation set</h2>${btn('Run evaluation','eval-run',{class:'primary'})}</div><p class="fine">Labelled synthetic examples only, never real candidate data. Run against the ${c.qsDraft?'draft':'live set'}; results are simulated.</p>${summary}<div class="fair-wrap"><table class="fair-t"><caption class="sr">Evaluation examples</caption><thead><tr><th scope="col">Question</th><th scope="col">Input</th><th scope="col">Expected</th><th scope="col">Result</th><th scope="col"><span class="sr">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div></section>
 <form id="jd-eval-form" class="sheet"><h2>${edit?'Edit example':'Add an example'}</h2><input type="hidden" name="id" value="${esc(edit?.id||'')}"><label class="field"><span>Question</span><select name="q">${JQ_KEYS.map(k=>`<option value="${k}" ${v.q===k?'selected':''}>${k}</option>`).join('')}</select></label><label class="field"><span>Synthetic input</span><textarea name="input" rows="2" maxlength="300">${esc(v.input)}</textarea><small>Made up. No names, links or emails.</small></label><label class="field"><span>Expected answer</span><select name="expect">${['yes','no','unsettled','0','1','2','3','4'].map(x=>`<option value="${x}" ${v.expect===x?'selected':''}>${/\d/.test(x)?`Level ${x}`:x}</option>`).join('')}</select><small>Yes, no or unsettled; a level 0–4 for rubricRating.</small></label><div id="jd-eval-error" class="error" role="alert"></div><div class="row end">${edit?btn('Cancel','eval-cancel',{class:'ghost'}):''}<button class="btn" type="submit">${edit?'Save example':'Add example'}</button></div></form>`;
}
TB.actions['qs-draft']=()=>{startQsDraft();render();};
TB.actions['qs-discard']=()=>{const err=discardQsDraft();render();toast(err||'Draft discarded.');};
TB.forms['jd-qs-form']=(f,fd)=>{const err=setQsDraft({questions:Object.fromEntries(JQ_KEYS.map(k=>[k,fd.get('q-'+k)])),anchors:[0,1,2,3,4].map(i=>fd.get('anchor-'+i))});if(err)return jdErr('jd-qs-error',err);render();toast('Draft saved.');};
TB.forms['jd-qs-publish']=(f,fd)=>{const err=publishQs(fd.get('note'));if(err)return jdErr('jd-qs-publish-error',err);render();toast('Published. AI ratings are paused until a new audit.');};
TB.actions['eval-run']=()=>{S.jdEvalRan=true;render();};
TB.actions['eval-edit']=(b,id)=>{S.evalEdit=id;render();};
TB.actions['eval-cancel']=()=>{S.evalEdit=null;render();};
TB.actions['eval-remove']=(b,id)=>{const err=removeEval(id);if(S.evalEdit===id)S.evalEdit=null;render();toast(err||'Example removed.');};
TB.forms['jd-eval-form']=(f,fd)=>{const id=String(fd.get('id')||''),v={q:fd.get('q'),input:fd.get('input'),expect:fd.get('expect')},err=id?editEval(id,v):addEval(v);if(err)return jdErr('jd-eval-error',err);S.evalEdit=null;render();toast('Saved.');};
function judgmentPage(){
 const c=judgeCfg(),states=ratingStateList().map(k=>LOCS[k]?.label&&k==='NYC'?LOCS[k].label:LOCS[k]?.state||k),t=S.jdTest||{ex:'a',req:'flag'},res=S.jdTestResult?runSynthetic(S.jdTestResult.ex,S.jdTestResult.req):null;
 const reaudit=c.reaudit?`<form id="jd-audit-form" class="sheet jd-paused"><h2>AI ratings are paused</h2><p class="fine">The model, thresholds or question set changed, so the last bias audit no longer covers what would run. AI ratings are off everywhere until a new audit is recorded. Evidence and human ratings work as usual.</p><label class="field"><span>Auditor and audit date</span><input class="input" name="audit" placeholder="e.g. [Auditor name], Dec 20, 2026"></label><div id="jd-audit-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Record the new audit</button></div></form>`:'';
  const out=res?`<div class="jd-result" id="jd-test-result"><dl class="kv jd-kv"><dt>Ran on</dt><dd>${esc(res.provider)} · ${esc(res.version)}</dd><dt>Evidence present</dt><dd>P(yes) ${res.evidence.p.toFixed(2)} → ${NOUL_LABEL[res.evidence.d]}</dd><dt>Supports the claim</dt><dd>P(yes) ${res.support.p.toFixed(2)} → ${NOUL_LABEL[res.support.d]}</dd><dt>Rubric decision</dt><dd>${RUBRIC_LABEL[res.rubric]}</dd></dl><p class="fine">Simulated. Synthetic only: never real candidate data.</p></div>`:'';
 return `${head('Judgment model','The model that answers typed questions about masked evidence.')}<div class="stack">${reaudit}
 ${providerSection()}
 <form id="jd-version-form" class="sheet"><h2>Version</h2><dl class="kv jd-kv"><dt>Provider</dt><dd>${esc(jdProvider(c).name)}</dd><dt>Model</dt><dd>${esc(c.version)} ${badge('Pinned','','lock')}</dd><dt>Questions</dt><dd>Question set v${qsLive().v}</dd></dl><label class="field"><span>Change version</span><select name="version">${jdProvider(c).versions.map(([v,l])=>`<option value="${v}" ${v===c.version?'selected':''}>${l}</option>`).join('')}</select><small>Needs a re-run of the evaluation set and a new bias audit before AI ratings are used. Logged.</small></label><label class="field"><span>Note</span><textarea name="note" rows="2" maxlength="300"></textarea></label><div id="jd-version-error" class="error" role="alert"></div><div class="row end"><button class="btn" type="submit">Change version</button></div></form>
 <section class="sheet" id="jd-connection"><h2>Connection</h2><p>${badge('Not connected','warn')} Not connected: set the key in your server environment.</p><p class="fine">${esc(jdProvider(c).name)}. Set the key in your server environment; there is no key field here.</p><p class="fine">Live calls are off in the prototype. Everything here is simulated.</p></section>
 ${qsSection()}
 ${evalSection()}
 <form id="jd-threshold-form" class="sheet"><h2>Decision thresholds</h2><p class="fine">Yes above the first, no below the second, unsettled between.</p><div class="jd-grid"><label class="field"><span>Yes above</span><input class="input" name="yes" type="number" min="${TH_BOUNDS.yes[0]}" max="${TH_BOUNDS.yes[1]}" step="0.01" value="${c.yes.toFixed(2)}"><small>${TH_BOUNDS.yes[0].toFixed(2)}–${TH_BOUNDS.yes[1].toFixed(2)}</small></label><label class="field"><span>No below</span><input class="input" name="no" type="number" min="${TH_BOUNDS.no[0]}" max="${TH_BOUNDS.no[1]}" step="0.01" value="${c.no.toFixed(2)}"><small>${TH_BOUNDS.no[0].toFixed(2)}–${TH_BOUNDS.no[1].toFixed(2)}</small></label></div>${jdLocked(['Unsettled always means “no evidence shown” (a gap), never a low rating.','Any change is logged and needs a new bias audit before AI ratings are used.'])}<div id="jd-threshold-error" class="error" role="alert"></div><div class="row end"><button class="btn" type="submit">Save thresholds</button></div></form>
 <section class="sheet"><h2>Where AI ratings are on</h2><p>AI ratings are on for jobs in ${states.length?esc(states.join(', ')):'no states yet'}. Everywhere else, people read the evidence by requirement with no rating.</p><p class="fine">Set on <a class="link" href="#/operator/ai-states">AI ratings by state</a>. <a class="link" href="#/help/ai-ratings">How AI ratings work</a> · <a class="link" href="#/operator/fairness">Bias audit</a></p></section>
 <form id="jd-usage-form" class="sheet"><h2>Usage limits</h2><div class="jd-grid"><label class="field"><span>Daily request cap</span><input class="input" name="cap" type="number" min="1" max="100000" step="1" value="${c.cap}"><small>Placeholder</small></label><label class="field"><span>Monthly budget (USD)</span><input class="input" name="budget" type="number" min="0" max="100000" step="1" value="${c.budget}"><small>Placeholder</small></label></div><p class="fine">When the cap is hit, judgments queue. Nothing is guessed.</p><div id="jd-usage-error" class="error" role="alert"></div><div class="row end"><button class="btn" type="submit">Save limits</button></div></form>
 <form id="jd-test-form" class="sheet"><h2>Test with synthetic data</h2><p class="fine">Synthetic only: never real candidate data.</p><label class="field"><span>Excerpt</span><select name="ex">${SYN_EXCERPTS.map(([k,x])=>`<option value="${k}" ${t.ex===k?'selected':''}>${esc(x)}</option>`).join('')}</select></label><label class="field"><span>Requirement</span><select name="req">${SYN_REQS.map(([k,n])=>`<option value="${k}" ${t.req===k?'selected':''}>${esc(n)}</option>`).join('')}</select></label><div class="row end"><button class="btn" type="submit">Run test</button></div>${out}</form>
 ${jdHistory('judgment')}</div>`;
}
function providerCard(id,p,cur){
 const rows=[['Reads',p.reads.join(', ')],['Batching',p.batch],['Question types',`Yes/no questions: ${p.types.noul}. Rubric questions: ${p.types.rubric}.${p.types.select?` ${p.types.select}.`:''}`],['Limits',p.limits],['Usage cost',p.pricing],['Needs',p.needs.join(' ')]];
 return `<article class="jd-prov ${cur?'is-current':''}" data-provider="${id}"><div class="row between"><h3>${esc(p.name)}</h3>${cur?badge('In use','ok'):''}</div><dl class="kv jd-kv">${rows.map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${jdLocked([...p.locked,JD_PROVIDER_LOCKED])}</article>`;
}
function providerSection(){
 const c=judgeCfg(),map=JQ_KEYS.map(k=>`<tr><td><code>${k}</code></td>${Object.values(JD_PROVIDERS).map(p=>`<td>${esc(p.types[jqType(k)].split(':')[0])}</td>`).join('')}</tr>`).join('');
 return `<form id="jd-provider-form" class="sheet"><h2>Provider</h2><p class="fine">Both answer the same question set. Switching works like a version change.</p><div class="jd-provs">${Object.entries(JD_PROVIDERS).map(([id,p])=>providerCard(id,p,id===c.provider)).join('')}</div>
 <details class="jd-map"><summary>How question set v${qsLive().v} maps to each provider</summary><div class="fair-wrap"><table class="fair-t"><caption class="sr">Question types by provider</caption><thead><tr><th scope="col">Question</th>${Object.values(JD_PROVIDERS).map(p=>`<th scope="col">${esc(p.short)}</th>`).join('')}</tr></thead><tbody>${map}</tbody></table></div></details>
 <label class="field"><span>Provider</span><select name="provider">${Object.entries(JD_PROVIDERS).map(([id,p])=>`<option value="${id}" ${id===c.provider?'selected':''}>${esc(p.name)}</option>`).join('')}</select><small>Re-runs the evaluation set, pauses AI ratings until a new bias audit and sends the change notices. Logged.</small></label><label class="field"><span>Note</span><textarea name="note" rows="2" maxlength="300"></textarea></label><div id="jd-provider-error" class="error" role="alert"></div><div class="row end"><button class="btn" type="submit">Switch provider</button></div></form>`;
}
TB.forms['jd-provider-form']=(f,fd)=>{const err=setProvider(String(fd.get('provider')||''),fd.get('note'));if(err)return jdErr('jd-provider-error',err);render();toast('Provider switched. AI ratings are paused until a new audit.');};
TB.forms['jd-version-form']=(f,fd)=>{const err=setVersion(String(fd.get('version')||''),fd.get('note'));if(err)return jdErr('jd-version-error',err);render();toast('Version changed. Logged.');};
TB.forms['jd-threshold-form']=(f,fd)=>{const err=setThresholds(fd.get('yes'),fd.get('no'));if(err)return jdErr('jd-threshold-error',err);render();toast('Thresholds saved. Logged.');};
TB.forms['jd-usage-form']=(f,fd)=>{const err=setUsage(fd.get('cap'),fd.get('budget'));if(err)return jdErr('jd-usage-error',err);render();toast('Saved.');};
TB.forms['jd-test-form']=(f,fd)=>{const ex=String(fd.get('ex')||''),req=String(fd.get('req')||'');if(!SYN_P[`${ex}:${req}`])return;S.jdTest={ex,req};S.jdTestResult={ex,req};render();};

TB.opPages.agent={id:'oagent',label:'Agent',title:'Operator · Agent',page:agentPage};
TB.opPages.judgment={id:'ojudgment',label:'Judgment model',title:'Operator · Judgment model',page:judgmentPage};

/* ---------- AI ratings by state ---------- */
// Which states have AI ratings on (S.ratingsStates, read by ratingsOn through LOCS[code].ratings in data.js). Texas is
// the seeded default. Turning a state on needs a note and a current bias audit that isn't paused by a model, provider,
// threshold or question change, and sends the material-change notices (aiChangeNotify in sources2.js: company Admins
// and the candidates shared with an open job in that state); turning one off is always allowed and sends none. Both
// are logged. The re-audit pause still turns
// ratings off everywhere, whatever this list says.
const OWN_MODE={off:'Own requirements can’t publish here',review:'Each own requirement needs operator review',open:'Own requirements publish without review'};
const aisName=code=>code==='NYC'?LOCS.NYC.label:LOCS[code]?.state||code;
function ratingsAudit(now=new Date()){
 if(typeof AUDIT==='undefined')return {ok:false,why:'No bias audit is on record.'};
 if(ratingsPaused())return {ok:false,why:'AI ratings are paused until a new bias audit is recorded on Judgment model.'};
 if(!(new Date(AUDIT.next)>now))return {ok:false,why:`The bias audit was due again ${AUDIT.next}. Record a new one first.`};
 return {ok:true,why:''};
}
function setStateRatings(code,on,note){
 if(!LOCS[code])return 'Choose a state.';
 const name=aisName(code),list=ratingStateList(),n=String(note||'').trim();
 if(on){
  if(list.includes(code))return `AI ratings are already on in ${name}.`;
  if(!n)return 'Add a note: who signed off and why.';
  const a=ratingsAudit();if(!a.ok)return a.why;
  S.ratingsStates=[...list,code];jdLog('states',`Turned AI ratings on in ${name}`,`${n} Bias audit ${AUDIT.date}.`);
  if(typeof aiChangeNotify==='function')aiChangeNotify('state',{state:name,code});
  return '';
 }
 if(!list.includes(code))return `AI ratings are already off in ${name}.`;
 S.ratingsStates=list.filter(x=>x!==code);jdLog('states',`Turned AI ratings off in ${name}`,n||'No note.');return '';
}
function aisRow(code){
 const l=LOCS[code],on=ratingStateList().includes(code);
 return `<tr data-state="${code}"><th scope="row">${esc(aisName(code))}</th><td>${on?badge(ratingsPaused()?'On, paused':'On',ratingsPaused()?'warn':'ok'):'Off'}</td><td>${esc(OWN_MODE[l.ownReqs]||OWN_MODE.off)}</td><td>[Counsel to confirm]</td><td><a class="link" href="#/operator/fairness">Bias audit</a></td><td>${on?btn('Turn off','ais-off',{id:code,class:'ghost small'}):''}</td></tr>`;
}
function aisTable(codes,caption){return `<div class="fair-wrap"><table class="fair-t ais-t"><caption class="sr">${caption}</caption><thead><tr><th scope="col">State</th><th scope="col">AI ratings</th><th scope="col">Own requirements</th><th scope="col">Notice duties</th><th scope="col">Audit</th><th scope="col"><span class="sr">Actions</span></th></tr></thead><tbody>${codes.map(aisRow).join('')}</tbody></table></div>`;}
function aiStatesPage(){
 const list=ratingStateList(),a=ratingsAudit(),codes=Object.keys(LOCS).sort((x,y)=>aisName(x).localeCompare(aisName(y)));
 const main=codes.filter(k=>list.includes(k)||LOCS[k].ownReqs!=='off'),rest=codes.filter(k=>!main.includes(k)),off=codes.filter(k=>!list.includes(k));
 const audit=`<section class="sheet" id="ais-audit"><h2>Bias audit</h2><p>${a.ok?`${badge('Current','ok')} Latest audit ${esc(AUDIT.date)}, next due ${esc(AUDIT.next)}.`:`${badge('Not current','warn')} ${esc(a.why)}`}</p><p class="fine"><a class="link" href="#/operator/fairness">Bias audit</a> · <a class="link" href="#/operator/judgment">Judgment model</a></p></section>`;
 const form=`<form id="ais-form" class="sheet"><h2>Turn on AI ratings in a state</h2><label class="field"><span>State</span><select name="state">${off.map(k=>`<option value="${k}">${esc(aisName(k))}</option>`).join('')}</select></label><label class="field"><span>Note</span><textarea name="note" rows="2" maxlength="300" placeholder="Who signed off for this state, and the memo reference"></textarea></label>${jdLocked(['Needs a current bias audit that isn’t paused.','Counsel’s written sign-off for the state comes first. [Counsel to confirm]','Logged. Jobs in the state show AI ratings straight away.','Company Admins and the candidates shared with a job in the state are notified.'])}<div id="ais-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Turn on</button></div></form>`;
 return `${head('AI ratings by state',`On in ${list.length?esc(list.map(aisName).join(', ')):'no states'}. Everywhere else, people read the evidence with no rating.`)}<div class="stack">${audit}<section class="sheet"><h2>Rules by state</h2><p class="fine">States with AI ratings on or with their own-requirement review.</p>${aisTable(main,'States with AI ratings on or own-requirement review')}<details class="ais-more"><summary>All other states (${rest.length})</summary>${aisTable(rest,'All other states')}</details></section>${form}${jdHistory('states')}</div>`;
}
TB.opPages['ai-states']={id:'oaistates',label:'AI ratings by state',title:'Operator · AI ratings by state',page:aiStatesPage};
TB.forms['ais-form']=(f,fd)=>{const err=setStateRatings(String(fd.get('state')||''),true,fd.get('note'));if(err)return jdErr('ais-error',err);render();toast('AI ratings turned on. Logged and notices sent.');};
TB.actions['ais-off']=(b,code)=>{const err=setStateRatings(code,false,'');render();toast(err||'AI ratings turned off. Logged.');};

// Recording a new bias audit lifts the pause. Needs who audited and when; logged.
function recordReaudit(note){const c=judgeCfg();if(!c.reaudit)return 'No audit is pending.';const t=String(note||'').trim();if(!t)return 'Name the auditor and the audit date.';c.reaudit=false;jdLog('judgment','Recorded a new bias audit',`${t}. AI ratings resume where state rules allow them.`);return '';}
TB.forms['jd-audit-form']=(f,fd)=>{const err=recordReaudit(fd.get('audit'));if(err){const e=$('#jd-audit-error');if(e)e.textContent=err;return;}render();toast('New audit recorded. AI ratings resume where allowed.');};
