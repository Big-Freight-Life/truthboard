// Job templates and duplicate job (idea borrowed from Frappe HR's Job Opening Template; concepts only, no code).
// Duplicate: a new, unpublished draft with the title (plus " (copy)"), description, location, pay, employment type,
// work arrangement, openings, requirements with emphasis, and the interview kit's rounds and focus requirements.
// Interviewers are not copied. Nothing about candidates is: no reveals, decisions, saved profiles, invites, sources,
// results, shares, comments or feedback. Those all hang off the new job id, which starts with none of them.
// Templates: a company's saved starting point for a job. A template holds a name, the job title and description,
// requirements with emphasis, interview rounds (name, type, focus) and default location, pay, type, arrangement,
// openings and samples for enough evidence. Never a candidate, a reveal or an interviewer.
// Own-requirement review: a copied own requirement keeps its review only when its wording is exactly the wording an
// operator approved (rv.key matches reqKey). Anything else starts as Not reviewed yet; library wording still arrives
// approved (ownStatus in ownreview.js). In review, Needs changes and Not approved never carry over.
// Wording: a job made from a template or a duplicate goes through the same checks as any job, so wording that
// describes the person still blocks publishing. Template names get the same check.
// Scope: templates belong to one company (keyed by its domain, like sources.js), so a new company sees none.
// Creating from a template, duplicating, and saving, renaming or deleting a template are employer activity ('job').
// Nothing here reaches candidates.
globalThis.TB??={modals:{},actions:{},forms:{}};
const JT_NAME_MAX=80;
const JT_FIELDS=['loc','city','employmentType','workMode','payMin','payMax','payPeriod','openings','min'];
const jtId=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,6);

/* ---------- copying ---------- */
// Wording and order only, with an operator's approval kept for exactly the approved wording.
function copyJobReqs(reqs){
 return cloneJson(Array.isArray(reqs)?reqs:[]).map(r=>{
  const out={id:r.id,n:r.n,desc:r.desc};
  if(!isCore(r)&&r.rv?.s==='approved'&&r.rv.key===reqKey(r))out.rv={s:'approved',key:r.rv.key,at:r.rv.at||'',by:r.rv.by||OWN_REVIEWER,...(r.rv.checks?{checks:r.rv.checks.slice()}:{})};
  return out;
 });
}
const jtWeights=(w,reqs)=>Array.isArray(w)&&w.length===reqs.length?w.map(Number):balancedWeights(reqs);
// Rounds without interviewers; focus kept only for requirements the new job has.
const copyJobKit=(kit,reqs)=>{const keys=reqs.map(reqKey);return (kit||[]).map(rd=>({id:jtId('rd'),name:rd.name,type:rd.type,by:[],focus:(rd.focus||[]).filter(k=>keys.includes(k))}));};
// Stores a new unpublished draft next to the current job and returns its id. Every candidate-side field starts empty.
function addDraftJob(f){
 const id=jtId('j'),d={...JOB_DEFAULTS,...f};
 S.jobs[id]={jobTitle:d.jobTitle,desc:d.desc||'',reqs:d.reqs,w:jtWeights(d.w,d.reqs),min:d.min??defaultMin(),loc:d.loc,city:d.city??LOCS[d.loc]?.city??'',employmentType:d.employmentType,workMode:d.workMode,payMin:String(d.payMin??''),payMax:String(d.payMax??''),payPeriod:d.payPeriod,openings:Number(d.openings)||1,pub:false,dirty:false,closed:false,closedAt:null,publishedSnapshot:null,revealed:{},decisions:{},saved:[],updated:todayStr(),invite:null,handoff:null,report:null};
 kitFor(id);S.kits[id]=f.kit||[];
 return id;
}

/* ---------- duplicate ---------- */
// Copies the job's current draft wording. Returns the new job id, or null.
function duplicateJob(id=S.jobId){
 const src=jobOf(id);if(!src)return null;
 const reqs=copyJobReqs(reqsOf(src));
 const nid=addDraftJob({jobTitle:`${src.jobTitle} (copy)`.slice(0,120),desc:src.desc,reqs,w:src.w,min:src.min,...Object.fromEntries(JT_FIELDS.filter(k=>k!=='min').map(k=>[k,src[k]])),kit:copyJobKit(kitFor(id),reqs)});
 activity('job',`Duplicated “${src.jobTitle}” as a draft`,{jobId:nid});
 return nid;
}

/* ---------- templates ---------- */
const JT_DEMO=()=>[{id:'tp-support',name:'Support automation role',title:'Support Automation Engineer',
 desc:'We are hiring a Support Automation Engineer to build and maintain AI workflows for customer support. You will design ticket-routing systems, evaluate model output, and work with support leads to decide which questions need a person. Show us a video, repo or write-up of AI used in real support work.',
 reqs:[...coreReqs(),fromLib('custom_support_ops')],w:[25,25,20,10,20],
 kit:[{name:'Work walkthrough',type:'Work walkthrough',focus:['shipped_work','ai_tool_depth']},{name:'Technical deep dive',type:'Technical deep dive',focus:['ai_judgment','custom_support_ops']}],
 defaults:{loc:'TX',city:'Austin',employmentType:'Full-time',workMode:'Hybrid',payMin:'110000',payMax:'145000',payPeriod:'year',openings:1,min:2},updated:'Dec 1, 2026',by:'Sam Rivera'}];
// The current company's templates. The demo company starts with the demo set; any other company starts with none.
function jobTemplates(){
 const co=S.company?.domain||'';S.jobTpls??={};
 return S.jobTpls[co]??=co===defaultCompany().domain?JT_DEMO():[];
}
const jtById=id=>id?jobTemplates().find(t=>t.id===id)||null:null;
function jtNameError(name,except=''){
 const n=String(name||'').trim();
 if(!n)return 'Name the template.';
 if(n.length>JT_NAME_MAX)return `Keep the name to ${JT_NAME_MAX} characters.`;
 const hit=personWording({n,desc:''});if(hit)return `“${hit.word}” is about ${hit.what}, not the work. Name the template for the role.`;
 if(jobTemplates().some(t=>t.id!==except&&norm(t.name)===norm(n)))return 'You already have a template with that name.';
 return '';
}
const jtBy=()=>viewerMember()?.name||'Sam Rivera';
// Saves the current job as a template. Returns {id} or {error}.
function saveJobTemplate(name){
 const err=jtNameError(name);if(err)return {error:err};
 const reqs=copyJobReqs(reqsOf(S)),hit=reqs.map(personWording).find(Boolean);
 if(hit)return {error:`A requirement uses “${hit.word}”, which is about ${hit.what}, not the work. Fix it before saving a template.`};
 const t={id:jtId('tp'),name:String(name).trim(),title:S.jobTitle,desc:S.desc,reqs,w:jtWeights(S.w,reqs),kit:kitFor(S.jobId).map(rd=>({name:rd.name,type:rd.type,focus:rd.focus.slice()})),defaults:Object.fromEntries(JT_FIELDS.map(k=>[k,cloneJson(S[k]??JOB_DEFAULTS[k]??null)])),updated:todayStr(),by:jtBy()};
 jobTemplates().push(t);
 activity('job',`Saved “${S.jobTitle}” as the template “${t.name}”`);
 return {id:t.id};
}
function renameJobTemplate(id,name){
 const t=jtById(id);if(!t)return 'That template wasn’t found.';
 const err=jtNameError(name,id);if(err)return err;
 const was=t.name;t.name=String(name).trim();t.updated=todayStr();
 if(was!==t.name)activity('job',`Renamed the template “${was}” to “${t.name}”`);
 return '';
}
function deleteJobTemplate(id){
 const list=jobTemplates(),i=list.findIndex(t=>t.id===id);if(i<0)return null;
 const [t]=list.splice(i,1);activity('job',`Deleted the template “${t.name}”`);
 return {t,i};
}
// Called by the New job form once the blank draft is on S: the template's requirements, emphasis, samples for
// enough evidence and rounds. Location, pay and the rest come from the form, which the template prefilled.
function applyJobTemplate(t){
 S.reqs=copyJobReqs(t.reqs);S.w=jtWeights(t.w,S.reqs);if(t.defaults?.min)S.min=t.defaults.min;
 kitFor(S.jobId);S.kits[S.jobId]=copyJobKit(t.kit,S.reqs);
}
// New job dialog: the template the form is filled from (m.id), and the picker.
const jtPrefill=m=>{const t=jtById(m?.id);return t?{t,d:{...JOB_DEFAULTS,...t.defaults}}:{t:null,d:null};};
function jtPicker(t){
 const list=jobTemplates();if(!list.length)return '';
 return `<label class="field"><span>Start from</span><select name="template" data-jt-pick>${['<option value="">Blank job</option>',...list.map(x=>`<option value="${esc(x.id)}" ${t?.id===x.id?'selected':''}>${esc(x.name)}</option>`)].join('')}</select></label>`;
}
if(typeof document!=='undefined')document.addEventListener('change',e=>{const t=e.target;if(!t?.matches?.('[data-jt-pick]'))return;closeModal();openModal('new-job',t.value||undefined);});

/* ---------- markup ---------- */
const dupButton=(id,title)=>actBtn('Duplicate','dup-job',id,'ghost small',`Duplicate ${title}`);
const jobCopyActions=()=>dupButton(S.jobId,S.jobTitle)+btn('Save as template','jt-save',{class:'ghost'});
function templatesSection(){
 const list=jobTemplates();
 const row=t=>{const own=(t.reqs||[]).filter(r=>!isCore(r)).length,rounds=(t.kit||[]).length;
  return `<li class="jt-row"><div class="jt-main"><h3>${esc(t.name)}</h3><p>${esc(t.title)} · ${esc(locationLabel(t.defaults?.loc,t.defaults?.city))} · 4 core${own?` + ${own} of your own`:''} requirements · ${plural(rounds,'interview round')} · Updated ${esc(t.updated)}</p></div><div class="row">${actBtn('Use','jt-use',t.id,'small',`New job from ${t.name}`)}${actBtn('Rename','jt-rename',t.id,'small',`Rename ${t.name}`)}${actBtn('Delete','jt-delete',t.id,'ghost small',`Delete ${t.name}`)}</div></li>`;};
 return `<section class="jt-sec" aria-labelledby="jt-title"><h2 id="jt-title" class="sec">Templates</h2>${list.length?`<ul class="jt-list">${list.map(row).join('')}</ul>`:'<p class="fine">No templates yet. Open a job and choose Save as template.</p>'}</section>`;
}

/* ---------- actions ---------- */
TB.actions['dup-job']=(b,id)=>{const nid=duplicateJob(id);if(!nid)return;switchJob(nid);go('/recruiter/job');toast('Duplicated as a draft. Candidates and reveals stay with the original.');};
TB.actions['jt-use']=(b,id)=>{if(modalState)closeModal();openModal('new-job',id);};
TB.actions['jt-delete']=(b,id)=>{const gone=deleteJobTemplate(id);if(!gone)return;render();undoFn=()=>{jobTemplates().splice(gone.i,0,gone.t);activity('job',`Restored the template “${gone.t.name}”`);render();};toast(`Deleted “${gone.t.name}”.`,{label:'Undo',act:'undo'});};
TB.modals['jt-save']=()=>dialog('Save as template',`<form id="jt-save-form"><label class="field"><span>Template name</span><input class="input" name="name" value="${esc(S.jobTitle)}" maxlength="${JT_NAME_MAX}" required autofocus></label><p class="fine">Keeps the description, requirements and emphasis, interview rounds, location and pay. Never candidates or interviewers.</p><div id="jt-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Save template</button></div></form>`);
TB.forms['jt-save-form']=(f,fd)=>{const r=saveJobTemplate(fd.get('name'));if(r.error){const e=$('#jt-error');if(e)e.textContent=r.error;return;}closeModal();render();toast('Template saved.',{label:'Templates',act:'nav',id:'jobs'});};
TB.modals['jt-rename']=m=>{const t=jtById(m.id);if(!t)return '';return dialog('Rename template',`<form id="jt-rename-form"><input type="hidden" name="id" value="${esc(t.id)}"><label class="field"><span>Template name</span><input class="input" name="name" value="${esc(t.name)}" maxlength="${JT_NAME_MAX}" required autofocus></label><div id="jt-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Save</button></div></form>`);};
TB.forms['jt-rename-form']=(f,fd)=>{const err=renameJobTemplate(String(fd.get('id')||''),fd.get('name'));if(err){const e=$('#jt-error');if(e)e.textContent=err;return;}closeModal();render();toast('Template renamed.');};
