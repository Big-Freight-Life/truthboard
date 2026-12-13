// Jobs list, new job, close and reopen.
// The current job's fields live directly on S (desc, w, min, loc, pub...). Every other job is stored whole in S.jobs and swapped in when opened.
// Reveals, decisions and saved profiles belong to a job, because a reveal is scoped to one recruiter, one company and one job.
globalThis.TB??={modals:{},actions:{},forms:{}};
// closesOn: a YYYY-MM-DD date or ''. showPay: show the pay range on the invite page (null = the location's default, enhance.js).
const JOB_DEFAULTS={city:'',employmentType:'Full-time',workMode:'Hybrid',payMin:'',payMax:'',payPeriod:'year',openings:1,closesOn:'',showPay:null};
const JOB_FIELDS=['jobTitle','desc','w','min','loc',...Object.keys(JOB_DEFAULTS),'pub','dirty','closed','closedAt','publishedSnapshot','revealed','decisions','saved','updated'];
const cloneJson=o=>JSON.parse(JSON.stringify(o));
const jobSnapshot=()=>Object.fromEntries(JOB_FIELDS.map(k=>[k,cloneJson(S[k]??null)]));
const allJobs=()=>[{id:S.jobId,...jobSnapshot(),current:true},...Object.entries(S.jobs).map(([id,j])=>({id,...j}))];
const jobStatus=j=>j.closed?'Closed':j.pub?'Published':'Draft';
const publishedConfig=()=>({jobTitle:S.jobTitle,desc:S.desc,reqs:cloneJson(reqsOf(S)),w:cloneJson(S.w),min:S.min,loc:S.loc,city:S.city});
const reviewConfig=()=>S.pub&&S.dirty&&S.publishedSnapshot?S.publishedSnapshot:S;
function switchJob(id){
 if(id===S.jobId||!S.jobs[id])return false;
 const next=S.jobs[id];S.jobs[S.jobId]=jobSnapshot();delete S.jobs[id];
 Object.assign(S,JOB_DEFAULTS,cloneJson(next));if(next.city==null)S.city=LOCS[S.loc]?.city||'';S.invite=next.invite??null;S.handoff=next.handoff??null;S.report=next.report??null;S.jobId=id;S.sel=null;S.detailTab='overview';syncLive();return true;
}
const jobPicker=()=>allJobs().length>1?`<select id="job-select" class="job-select" aria-label="Job">${allJobs().map(j=>`<option value="${j.id}" ${j.id===S.jobId?'selected':''}>${esc(j.id===S.jobId?reviewConfig().jobTitle:j.jobTitle)}${j.closed?' (closed)':''}</option>`).join('')}</select>`:`<strong>${esc(S.jobTitle)}</strong>`;
// Closing ends every reveal made for the job: identity stops being served, and each person is told. The decisions you recorded stay in the audit log.
// Closing always tells everyone whose work was listed for the job, whether or not anyone revealed them.
// reason: 'filled' (the role was filled) or 'other' (closed for another reason).
const CLOSE_REASONS={filled:'The role was filled',other:'Closing for another reason'};
function closeCurrentJob(reason='filled'){
 if(!CLOSE_REASONS[reason])reason='filled';
 const ended=Object.keys(S.revealed),listed=S.pub?allCandidates().map(c=>c.id):[];
 if(ended.includes('4821'))activity('access-ended',`${S.company.name} no longer has access to your profile`,{cid:'4821',co:S.company.name,job:S.jobTitle,note:`The job “${S.jobTitle}” was closed.`});
 const code=reason==='filled'?'filled':'closed',alreadyTold=S.activity.some(a=>a.type==='status-update'&&a.cid==='4821'&&a.jobId===S.jobId&&a.code===code);
 if((listed.includes('4821')||ended.includes('4821'))&&!alreadyTold){const u=roleNotice(code);activity('status-update',`${S.company.name}: “${u[0]}”`,{cid:'4821',co:S.company.name,job:S.jobTitle,jobId:S.jobId,code,auto:true,note:`${S.jobTitle} · ${u[1]}`});}
 S.lastClose={reason,told:new Set([...listed,...ended]).size};
 S.revealed={};S.pub=false;S.dirty=false;S.closed=true;S.closedAt=todayStr();S.updated=todayStr();
 activity('job',`Closed “${S.jobTitle}”`);
 return ended.length;
}
function reopenCurrentJob(){S.closed=false;S.closedAt=null;S.pub=false;S.dirty=false;S.revealed={};S.updated=todayStr();activity('job',`Reopened “${S.jobTitle}” as a draft`);}

function jobsPage(){
 const jobs=typeof jobsFiltered==='function'?jobsFiltered(allJobs()):allJobs();
 const row=j=>{
  const reveals=Object.keys(j.revealed).length,decisions=Object.keys(j.decisions).length;
  const actions=j.closed?btn('View','open-job',{id:j.id,class:'small'})+resultsButton(j.id)+btn('Reopen','reopen-job',{id:j.id,class:'small'})
   :j.pub?btn('Review candidates','review-job',{id:j.id,class:'primary small'})+resultsButton(j.id)+btn('Edit','open-job',{id:j.id,class:'small'})+btn('Close','close-job',{id:j.id,class:'ghost small'})
   :btn('Edit','open-job',{id:j.id,class:'primary small'});
  return `<article class="job-row ${j.closed?'is-closed':''}"><div class="job-main"><h3>${esc(j.jobTitle)}</h3><p class="job-meta">${esc(locationLabel(j.loc,j.city))} · ${j.closed?`Closed ${esc(j.closedAt)}`:`Updated ${esc(j.updated)}`}${typeof closesLine==='function'?closesLine(j):''}</p>${typeof jobOwnerLine==='function'?jobOwnerLine(j):''}</div><div class="job-stats"><span><b>${reveals}</b> revealed</span><span><b>${decisions}</b> ${decisions===1?'decision':'decisions'}</span><span><b>${invitedCount(j)}</b> via invite</span></div>${badge(jobStatus(j),j.pub?'ok':j.closed?'':'warn')}<div class="row">${actions}${typeof dupButton==='function'?dupButton(j.id,j.jobTitle):''}</div></article>`;
 };
 return `${head('Jobs','Each job has its own candidates, reveals and decisions.',rqNavButton()+btn('New job','new-job',{class:'primary',icon:'plus'}))}${typeof jobsToolbar==='function'?jobsToolbar():''}<div class="job-list">${jobs.map(row).join('')||empty('No jobs match.','Try another status, location or title.')}</div>${typeof templatesSection==='function'?templatesSection():''}<p class="fine">Closing a job hides its candidates and ends every reveal made for it. Decisions you recorded stay in your audit log.</p>`;
}
TB.actions['open-job']=(b,id)=>{switchJob(id);go('/recruiter/job');};
TB.actions['review-job']=(b,id)=>{switchJob(id);go('/recruiter/review');};
TB.actions['close-job']=(b,id)=>{switchJob(id);render();openModal('close-job-confirm',id);};
TB.actions['reopen-job']=(b,id)=>{switchJob(id);reopenCurrentJob();render();toast(`Reopened as a draft. Earlier reveals don’t carry over.`,{label:'Edit job',act:'nav',id:'job'});};
TB.actions['confirm-close-job']=()=>{const pick=document.querySelector('input[name="close-reason"]:checked')?.value;if(!pick){const e=$('#close-reason-error');if(e)e.textContent='Choose why you’re closing the job.';return;}const n=closeCurrentJob(pick),told=S.lastClose?.told||0;closeModal();render();toast(`Job closed.${n?` ${plural(n,'reveal')} ended.`:''}${told?` ${plural(told,'person')} told.`:''}`);};
TB.modals['close-job-confirm']=()=>{const n=Object.keys(S.revealed).length;return dialog(`Close “${esc(S.jobTitle)}”?`,`<p>Closing is how you finish hiring for a role.</p><ul class="ticks plain"><li>Candidates are no longer shown for this job.</li><li>${n?`${plural(n,'reveal')} end, and ${n===1?'that person is':'those people are'} told your access ended.`:'No one has been revealed, so there is nothing to end.'}</li><li>Decisions you recorded stay in your audit log.</li><li>You can reopen it as a draft, but earlier reveals don’t come back.</li></ul><fieldset class="close-reason"><legend>Why are you closing it?</legend>${Object.entries(CLOSE_REASONS).map(([v,l])=>`<label class="choice"><input type="radio" name="close-reason" value="${v}"><span><strong>${l}</strong><small>${v==='filled'?'Everyone who shared work for this job is told the role was filled, whether or not you revealed them.':'Everyone who shared work for this job is told the role was closed.'}</small></span></label>`).join('')}</fieldset><div id="close-reason-error" class="error" role="alert"></div>`,btn('Keep open','close-modal',{class:'ghost'})+btn('Close job','confirm-close-job',{class:'primary'}));};
// m.id names a job template (templates.js) to fill the form from; without one the form is blank.
TB.modals['new-job']=m=>{const {t,d}=typeof jtPrefill==='function'?jtPrefill(m):{t:null,d:null},loc0=d?.loc||S.loc,pick=(x,k)=>x===(d?.[k]||JOB_DEFAULTS[k])?'selected':'';return dialog('New job',`<p class="fine">Add the role details and a brief. Next you choose the job’s requirements: we suggest some from the description, and you accept or edit each one.</p><form id="new-job-form">
 ${typeof jtPicker==='function'?jtPicker(t):''}
 <label class="field"><span>Job title</span><input class="input" name="title" required maxlength="120" autofocus placeholder="e.g. Customer Support Engineer" value="${esc(t?.title||'')}"></label>
 <label class="field"><span>Job description <em>(optional for a draft)</em></span><textarea class="input" name="description" rows="5" maxlength="5000" placeholder="Describe the role, responsibilities, and what successful work looks like.">${esc(t?.desc||'')}</textarea></label>
 <div class="job-details-grid">
  <label class="field"><span>State or territory</span><select name="loc">${Object.entries(LOCS).sort((a,b)=>locationOptionLabel(a[0],a[1]).localeCompare(locationOptionLabel(b[0],b[1]))).map(([k,l])=>`<option value="${k}" ${loc0===k?'selected':''}>${locationOptionLabel(k,l)}${l.ratings?' · AI ratings on':''}</option>`).join('')}</select></label>
  <label class="field"><span>City <em>(optional)</em></span><input class="input" name="city" maxlength="80" value="${esc(d?d.city||'':S.city||LOCS[S.loc]?.city||'')}" placeholder="e.g. Austin"></label>
  <label class="field"><span>Employment type</span><select name="employmentType">${['Full-time','Part-time','Contract','Temporary','Internship','Other'].map(x=>`<option ${pick(x,'employmentType')}>${x}</option>`).join('')}</select></label>
  <label class="field"><span>Work arrangement</span><select name="workMode">${['On-site','Hybrid','Remote'].map(x=>`<option ${pick(x,'workMode')}>${x}</option>`).join('')}</select></label>
  <div class="field"><span>Pay range <em>(optional)</em></span><div class="pay-range"><label><span class="sr">Minimum pay in dollars</span><input class="input" name="payMin" type="number" min="0" step="1" placeholder="Minimum" value="${esc(d?.payMin||'')}"></label><span>to</span><label><span class="sr">Maximum pay in dollars</span><input class="input" name="payMax" type="number" min="0" step="1" placeholder="Maximum" value="${esc(d?.payMax||'')}"></label></div></div>
  <label class="field"><span>Pay period</span><select name="payPeriod">${[['year','Per year'],['hour','Per hour']].map(([v,l])=>`<option value="${v}" ${pick(v,'payPeriod')}>${l}</option>`).join('')}</select></label>
  <label class="field"><span>Number of openings</span><input class="input" name="openings" type="number" min="1" step="1" value="${esc(d?.openings||1)}" required></label>
 </div>
 <div id="new-job-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Create draft</button></div></form>`);};
TB.forms['new-job-form']=(f,fd)=>{
 const title=String(fd.get('title')).trim();if(!title){$('#new-job-error').textContent='Enter a job title.';return;}
 const openings=Number(fd.get('openings')),payMin=String(fd.get('payMin')||''),payMax=String(fd.get('payMax')||'');
 if(!Number.isInteger(openings)||openings<1){$('#new-job-error').textContent='Enter a whole number of one or more openings.';return;}
 if((payMin!==''||payMax!=='')&&(payMin===''||payMax===''||Number(payMin)<=0||Number(payMax)<Number(payMin))){$('#new-job-error').textContent='Enter both pay amounts and make sure the maximum is at least the minimum.';return;}
 const id='j'+Date.now();S.jobs[S.jobId]=jobSnapshot();
 const loc=String(fd.get('loc'));
 Object.assign(S,JOB_DEFAULTS,{jobId:id,jobTitle:title,desc:String(fd.get('description')||'').trim(),reqs:coreReqs(),w:balancedWeights(coreReqs()),min:defaultMin(),loc,city:String(fd.get('city')||'').trim()||LOCS[loc]?.city||'',employmentType:String(fd.get('employmentType')),workMode:String(fd.get('workMode')),payMin,payMax,payPeriod:String(fd.get('payPeriod')),openings,pub:false,dirty:false,publishedSnapshot:null,closed:false,closedAt:null,revealed:{},decisions:{},saved:[],invite:null,handoff:null,report:null,updated:todayStr(),sel:null});
 const tpl=typeof jtById==='function'?jtById(String(fd.get('template')||'')):null;if(tpl)applyJobTemplate(tpl);
 activity('job',tpl?`Created “${title}” from the template “${tpl.name}”`:`Created “${title}”`,tpl?{jobId:id,template:tpl.id}:{});closeModal();go('/recruiter/job');toast('Draft created. Write the brief next.');
};
