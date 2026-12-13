// Promised by the product, built from the audit (owner approved 2026-12-13). Nothing is uploaded, fetched or sent.
//  1. Document upload (candidate evidence): "Upload a document" next to adding a link. Files are simulated (name, type,
//     size; PDF, DOCX, slides, images), up to the Agent page's Max file size. Each document goes through the link flow:
//     the evidence agent suggests excerpts and the candidate approves each one. The masking check runs on document text
//     and holds an excerpt that still names the candidate or carries a link or email ("Held by the masking check") until
//     the candidate edits it. Removing a document removes its excerpts from the library, the preview and every employer
//     view. Hidden when "Uploaded documents" is off on the Agent page.
//  2. GitLab, alongside GitHub: a simulated authorization screen, choose repos, the same authorship signal, disconnect.
//     Hidden (both providers) when "GitHub and GitLab repositories" is off on the Agent page.
//  3. Apply link per job (job editor, optional, https only). The candidate's Revealed notice, in-app and by email,
//     says "Apply for this role" when it's set and "The company will contact you about next steps" when it isn't.
//  4. Mute a company (candidate): from a Viewed or Revealed notice or the company's row in Your applications. Its later
//     notices stop in-app and by email, except reveal notices and replies to data requests, which are always sent.
//     Muting never hides evidence from the company; sharing controls (Settings > Companies) do that.
//  5. Notices of material AI changes: a model version, provider, threshold or question-set change on the Judgment
//     model page notifies every company's Admins and the candidates whose evidence is shared where AI ratings are on,
//     and the change history says how many were told. Turning AI ratings on in a state (AI ratings by state) sends the
//     same notices, to the candidates shared with an open job in that state; turning one off sends none.
// Hooks: app.js (add dialog, library rail, receipt card, review dialog, job editor, Activity), handoff.js (Your
// applications), authorship.js (explain dialog, signal text), judgment.js (after each material change). Wrapped here:
// signalFor (authorship.js), candItems and teamItems (notify.js), TB.candNotif (notify.js), and the EMAILS list (extras.js).
globalThis.TB??={modals:{},actions:{},forms:{}};

/* ---------- shared ---------- */
// Agent page source switches (judgment.js). Older saves without them count as on.
const s2Source=k=>typeof agentCfg!=='function'||agentCfg().sources?.[k]!==false;
const docsSourceOn=()=>s2Source('docs');
const repoSourceOn=()=>s2Source('repos');
const s2MaxMb=()=>typeof agentCfg==='function'?Number(agentCfg().limits?.fileMb)||10:10;
const s2Id=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const s2Err=(id,msg)=>{const e=$('#'+id);if(e)e.textContent=msg;};

/* ---------- 1. document upload ---------- */
// [type, label, extensions]
const DOC_TYPES=[['pdf','PDF',['pdf']],['docx','Word document (DOCX)',['docx','doc']],['slides','Slides',['pptx','ppt','key','odp']],['image','Image',['png','jpg','jpeg','gif','webp']]];
const DOC_SHORT={pdf:'PDF',docx:'DOCX',slides:'Slides',image:'Image'};
// A simulated file picker: the browser never reads a real file.
const DOC_SAMPLES=[['Routing review.pdf','pdf',1.2],['Evaluation notes.docx','docx',0.4],['Support automation talk.pptx','slides',6.8],['Queue dashboard.png','image',2.1],['Full screen recording export.pdf','pdf',24]];
const DOC_TEXT=[
 'The routing review found that refund questions sent to the model were wrong one time in nine, so we moved them to a person and added a weekly check of the remaining cases.',
 'We compared three models on 240 labelled tickets. The smaller model handled routine questions, and anything it was unsure about went to the larger model or a person.',
 'Slide 6: after the rollout, the share of tickets reopened within a week fell for routine questions, while billing questions stayed with people on purpose.',
 'The dashboard flags any ticket the assistant answered with low confidence, and the shift lead reviews that list each morning before replies go out.'];
const s2Docs=()=>S.docs??=[];
const docOf=r=>r?.doc?s2Docs().find(d=>d.id===r.doc)||null:null;
const docSize=mb=>mb<1?`${Math.round(mb*1000)} KB`:`${(Math.round(mb*10)/10).toLocaleString('en-US')} MB`;
// What must stay out of shared text: the candidate's name and its parts, their LinkedIn handle, and any link or email.
function candTerms(){
 const name=String(S.profile?.name||'').trim(),li=String(S.li||'').match(/\/in\/([^/?#]+)/)?.[1]||'';
 return [name,...name.split(/\s+/),li].filter(t=>t.length>=3);
}
// The masking check (judgment.js maskReason, the same rule the Agent page shows), run on document text.
const docMaskReason=text=>typeof maskReason==='function'?maskReason(text,candTerms()):'';
// '' when the excerpt may be approved, otherwise why the masking check holds it. Only document excerpts are checked here.
const maskHold=r=>r?.doc&&r.text?docMaskReason(r.text):'';
function docError(name,type,mb){
 if(!name)return 'Choose a file.';
 const t=DOC_TYPES.find(x=>x[0]===type);if(!t)return 'Upload a PDF, a Word document, slides or an image.';
 const ext=String(name).toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
 if(!ext||!t[2].includes(ext))return `The file name should end in .${t[2][0]} for this type.`;
 if(!Number.isFinite(mb)||mb<=0)return 'This file is empty.';
 if(mb>s2MaxMb())return `This file is ${docSize(mb)}. The limit is ${s2MaxMb()} MB.`;
 return '';
}
// Returns an error, or '' once the document is added. Its excerpts arrive for review; nothing is shared.
function uploadDocument({name,type,sizeMb}={}){
 if(S.role!=='candidate')return 'Only the candidate can upload documents.';
 if(!docsSourceOn())return 'Uploading documents is turned off on this Truthboard.';
 name=String(name||'').trim().replace(/[\\/]/g,'-');const mb=Number(sizeMb);
 const err=docError(name,type,mb);if(err)return err;
 const id=s2Id('doc-'),now=Date.now(),date=todayStr(),base=name.replace(/\.[^.]+$/,'');
 const who=String(S.profile?.name||'').trim();
 // The second excerpt still names the candidate (or carries an email), so the masking check holds it until it's edited.
 const texts=[DOC_TEXT[hash32(name)%DOC_TEXT.length],who?`${who} ran the evaluation: 240 labelled tickets, three models and a failure table reviewed every Friday.`:'Questions about the evaluation went to the author at author@mail.test, and the failure table was reviewed every Friday.'];
 s2Docs().unshift({id,name,type,sizeMb:Math.round(mb*100)/100,at:new Date(now).toISOString(),excerpts:texts.length});
 texts.forEach((text,i)=>S.receipts.unshift({id:`local-${id}-${i+1}`,doc:id,kind:'Document',host:'Uploaded document',title:`${base} · Excerpt ${i+1}`,date,channel:'Uploaded',url:'',text:'',at:'Not extracted',state:'pending',ver:1,scoreReady:false,readyAt:now+1800+i*400,demoText:text}));
 activity('added',`Uploaded “${name}” for processing`);
 return '';
}
// Removing a document removes every excerpt from it: the library, the preview, the recruiter and hiring-manager views
// and compare all read S.receipts. Earlier reveal snapshots in the log stay as they were (records are kept).
function removeDocument(id){
 const d=s2Docs().find(x=>x.id===id);if(!d)return 'That document is no longer here.';
 const gone=S.receipts.filter(r=>r.doc===id),wasShared=gone.some(r=>r.state==='approved');
 S.receipts=S.receipts.filter(r=>r.doc!==id);S.docs=s2Docs().filter(x=>x.id!==id);
 if(S.proposals)S.proposals=S.proposals.filter(p=>!gone.some(r=>r.id===p.rid));
 if(S.e2?.ver)for(const r of gone)delete S.e2.ver[r.id];
 activity('removed',`Removed “${d.name}” and its ${plural(gone.length,'excerpt')}`);
 if(wasShared&&typeof markReeval==='function')markReeval();
 return '';
}
// Hooks (app.js).
const docAddOption=()=>docsSourceOn()?`<div class="s2-or"><span>Have a document?</span>${btn('Upload a document','doc-upload',{class:'small',icon:'file'})}<small>PDF, Word, slides or an image, up to ${s2MaxMb()} MB.</small></div>`:'';
function docLine(r){
 const d=docOf(r);if(!d)return '';
 const hold=maskHold(r);
 return `<p class="fine s2-doc-line">${icon('file')}<span>From ${esc(d.name)} · ${esc(DOC_SHORT[d.type]||d.type)} · ${esc(docSize(d.sizeMb))}</span></p>${hold&&r.state!=='approved'?maskHoldNote(r):''}`;
}
const maskHoldNote=r=>{const h=maskHold(r);return h?`<p class="callout warn s2-held" role="status">${icon('lock')}<span><strong>Held by the masking check.</strong> ${esc(h)} is still in this excerpt. Edit it out, then approve. ${btn('Edit excerpt','edit',{id:r.id,class:'small'})}</span></p>`:'';};
function docsRail(){
 const docs=s2Docs();if(!docs.length)return '';
 return `<div class="rail-block s2-docs"><h3>Your documents</h3><ul class="s2-list">${docs.map(d=>{const n=S.receipts.filter(r=>r.doc===d.id).length;return `<li><span><strong>${esc(d.name)}</strong><small>${esc(DOC_SHORT[d.type]||d.type)} · ${esc(docSize(d.sizeMb))} · ${plural(n,'excerpt')}</small></span>${btn('Remove','doc-remove',{id:d.id,class:'ghost small'})}</li>`;}).join('')}</ul></div>`;
}
TB.actions['doc-upload']=()=>{if(modalState)closeModal();openModal('doc-upload');};
TB.modals['doc-upload']=()=>dialog('Upload a document',`<p class="fine">The evidence agent suggests excerpts from it. Nothing is shared until you approve each one.</p><form id="doc-upload-form"><fieldset class="field"><legend>Choose a file <em>(simulated)</em></legend><div class="choices">${DOC_SAMPLES.map(([n,t,mb],i)=>`<label class="choice"><input type="radio" name="file" value="${i}" ${i===0?'checked':''}><span><strong>${esc(n)}</strong><small>${esc(DOC_SHORT[t])} · ${esc(docSize(mb))}${mb>s2MaxMb()?` · over the ${s2MaxMb()} MB limit`:''}</small></span></label>`).join('')}</div></fieldset><p class="fine">Prototype: no file is read or uploaded. Up to ${s2MaxMb()} MB.</p><div id="doc-upload-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Upload</button></div></form>`);
TB.forms['doc-upload-form']=(f,fd)=>{
 const s=DOC_SAMPLES[Number(fd.get('file'))];if(!s)return s2Err('doc-upload-error','Choose a file.');
 const err=uploadDocument({name:s[0],type:s[1],sizeMb:s[2]});if(err)return s2Err('doc-upload-error',err);
 closeModal();S.filter='all';S.query='';S.page='library';
 if(location.hash!=='#/candidate/evidence')go('/candidate/evidence');else render();
 scheduleSettle();toast('Uploaded. The evidence agent is reading it.');
};
TB.actions['doc-remove']=(b,id)=>{if(modalState)closeModal();openModal('doc-remove',id);};
TB.modals['doc-remove']=m=>{
 const d=s2Docs().find(x=>x.id===m.id);if(!d)return '';
 const rows=S.receipts.filter(r=>r.doc===d.id),shared=rows.filter(r=>r.state==='approved').length;
 return dialog(`Remove ${esc(d.name)}?`,`<p>This removes the document and its ${plural(rows.length,'excerpt')} from your evidence${shared?`, including ${plural(shared,'shared excerpt')} recruiters can read now`:''}. Recruiters and hiring managers stop seeing them straight away.</p><p class="fine">The record of an earlier reveal keeps what was shown then.</p>`,cancelBtn+btn('Remove document','doc-remove-confirm',{id:d.id,class:'primary'}));
};
TB.actions['doc-remove-confirm']=(b,id)=>{const err=removeDocument(id);closeModal();render();toast(err||'Document removed, with its excerpts.');};

/* ---------- 2. GitLab, alongside GitHub ---------- */
const isGitlab=r=>/(^|\.)gitlab\.com$/i.test(String(r?.host||''))||/^https:\/\/(www\.)?gitlab\.com\//i.test(String(r?.url||''));
const repoName=r=>{try{const p=new URL(r.url).pathname.split('/').filter(Boolean);return p[1]||p[0]||r.title;}catch{return r?.title||'';}};
const GITLAB_DEMO_REPOS=['support-router','ticket-eval-harness','queue-dashboards'];
// The projects the simulated account has: the candidate's GitLab links plus a few stand-ins.
const gitlabRepos=()=>[...new Set([...S.receipts.filter(r=>r.kind==='Repo'&&isGitlab(r)).map(repoName),...GITLAB_DEMO_REPOS])].filter(Boolean);
const gitlabOn=()=>!!S.gitlab?.connected&&repoSourceOn();
const gitlabPicked=r=>gitlabOn()&&(S.gitlab.repos||[]).includes(repoName(r));
// Same signal as GitHub (authorship.js), from the GitLab connection, and only for repos the candidate chose.
if(typeof signalFor==='function'){
 const s2SignalRaw=signalFor;
 signalFor=function(r){
  if(!repoSourceOn())return null;
  if(r?.kind==='Repo'&&isGitlab(r))return gitlabPicked(r)?['most','some','none'][hash32(String(r.url||r.id))%3]:null;
  return s2SignalRaw(r);
 };
}
function stripSignals(test){S.receipts.forEach(r=>{if(r.notes?.signal&&test(r)){r.notes.signal=null;delete r.notes.provider;if(!r.notes.text)r.notes=null;}});}
function connectGitlab(){if(S.role!=='candidate')return 'Only the candidate can connect GitLab.';if(!repoSourceOn())return 'Code accounts are turned off on this Truthboard.';S.gitlab={connected:true,at:new Date().toISOString(),repos:[]};activity('gitlab','Connected GitLab to check commit authorship');return '';}
function setGitlabRepos(list){
 if(!gitlabOn())return 'Connect GitLab first.';
 const all=gitlabRepos(),picked=[...new Set((list||[]).map(String))].filter(x=>all.includes(x));
 S.gitlab.repos=picked;stripSignals(r=>isGitlab(r)&&!picked.includes(repoName(r)));
 activity('gitlab',`Chose ${plural(picked.length,'GitLab repo')} for the authorship signal`);return '';
}
function disconnectGitlab(){if(!S.gitlab)return '';S.gitlab=null;stripSignals(isGitlab);activity('gitlab','Disconnected GitLab. Authorship signals removed');return '';}
// The explain dialog's authorship block for a GitLab repo (authorship.js hook).
function gitlabAuthBlock(r,draft,sig){
 const head='<legend>Authorship signal <em>(optional)</em></legend>';
 if(!gitlabOn())return `<fieldset class="field wn-auth">${head}<p class="fine">Connect GitLab to show how many commits in this repo come from your account. Recruiters see only the signal, never your account name or the repo link.</p>${btn('Connect GitLab','gitlab-connect',{id:r.id,class:'small',icon:'code'})}</fieldset>`;
 if(!gitlabPicked(r))return `<fieldset class="field wn-auth">${head}<p class="fine">This repo isn’t one you chose for the signal.</p>${btn('Choose repos','gitlab-repos',{id:r.id,class:'small'})}</fieldset>`;
 return `<fieldset class="field wn-auth">${head}<p class="wn-signal">${icon('code')}<span>${esc(SIGNAL_TEXT[sig].you)}</span></p>${SHAREABLE_SIGNALS.includes(sig)?`<label class="check-option"><input type="checkbox" id="explain-signal" ${draft.share?'checked':''}> Share this signal with recruiters</label>`:''}<p class="fine">${SIGNAL_CAVEAT} <button type="button" class="link" data-act="gitlab-disconnect" data-id="${esc(r.id)}">Disconnect GitLab</button></p></fieldset>`;
}
const s2Explain=id=>{if(typeof readExplain==='function'&&modalState?.type==='explain')explainDraft={rid:id,...readExplain(),share:false};};
TB.actions['gitlab-connect']=(b,id)=>{s2Explain(id);if(modalState)closeModal();openModal('gitlab-connect',id);};
// A simulated authorization screen. Nothing is sent and no account is checked.
TB.modals['gitlab-connect']=m=>dialog('Authorize Truthboard on GitLab',`<div class="s2-oauth"><p class="s2-oauth-app">${icon('code')}<span><strong>Truthboard</strong> wants to use your GitLab account</span></p><ul class="ticks plain"><li>Read your username, kept private. Recruiters never see it.</li><li>Read the commit history of the repos you choose (read only).</li></ul><p class="fine">It can’t push code, change settings or see repos you don’t choose. Simulated screen: nothing is sent and no account is checked.</p></div>`,btn('Cancel','gitlab-cancel',{id:m.id||'',class:'ghost'})+btn('Authorize','gitlab-authorize',{id:m.id||'',class:'primary'}));
TB.actions['gitlab-cancel']=(b,id)=>{closeModal();if(id&&S.receipts.some(r=>r.id===id))openModal('explain',id);};
TB.actions['gitlab-authorize']=(b,id)=>{const err=connectGitlab();closeModal();if(err){render();toast(err);return;}render();openModal('gitlab-repos',id);toast('GitLab connected. Prototype only: the signal is simulated.');};
TB.actions['gitlab-repos']=(b,id)=>{s2Explain(id);if(modalState)closeModal();openModal('gitlab-repos',id);};
TB.modals['gitlab-repos']=m=>{
 const picked=S.gitlab?.repos||[],from=S.receipts.find(r=>r.id===m.id);
 return dialog('Choose GitLab repos',`<form id="gitlab-repos-form"><input type="hidden" name="rid" value="${esc(m.id||'')}"><p class="fine">The authorship signal is checked only for the repos you choose.</p><fieldset class="field"><legend class="sr">Repos</legend>${gitlabRepos().map(n=>`<label class="check-option"><input type="checkbox" name="repo" value="${esc(n)}" ${picked.includes(n)||(!picked.length&&from&&repoName(from)===n)?'checked':''}> ${esc(n)}</label>`).join('')}</fieldset><div id="gitlab-repos-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Save</button></div></form>`);
};
TB.forms['gitlab-repos-form']=(f,fd)=>{const err=setGitlabRepos(fd.getAll('repo'));if(err)return s2Err('gitlab-repos-error',err);const rid=String(fd.get('rid')||'');closeModal();render();if(rid&&S.receipts.some(r=>r.id===rid))openModal('explain',rid);toast('Saved.');};
TB.actions['gitlab-disconnect']=(b,id)=>{s2Explain(id);disconnectGitlab();if(modalState)paintModal();else render();toast('GitLab disconnected. Authorship signals were removed.');};
// The candidate's code accounts, in the evidence rail. Hidden when the source is off.
function codeAccountsRail(){
 if(!repoSourceOn())return '';
 const gh=!!S.github?.connected,gl=gitlabOn(),n=(S.gitlab?.repos||[]).length;
 const row=(name,on,sub,act)=>`<li><span><strong>${name}</strong><small>${sub}</small></span>${act}</li>`;
 return `<div class="rail-block s2-accounts"><h3>Code accounts</h3><p class="fine">For the authorship signal on repos. Recruiters never see your account name.</p><ul class="s2-list">${row('GitHub',gh,gh?'Connected':'Not connected',gh?btn('Disconnect','disconnect-github',{class:'ghost small'}):btn('Connect','connect-github',{class:'small'}))}${row('GitLab',gl,gl?`Connected · ${plural(n,'repo')} chosen`:'Not connected',gl?btn('Choose repos','gitlab-repos',{class:'ghost small'})+btn('Disconnect','gitlab-disconnect',{class:'ghost small'}):btn('Connect','gitlab-connect',{class:'small'}))}</ul></div>`;
}
const sourcesRail=()=>docsRail()+codeAccountsRail();

/* ---------- 3. apply link per job ---------- */
if(typeof JOB_DEFAULTS!=='undefined'&&!('applyUrl' in JOB_DEFAULTS))JOB_DEFAULTS.applyUrl='';
if(typeof JOB_FIELDS!=='undefined'&&!JOB_FIELDS.includes('applyUrl'))JOB_FIELDS.push('applyUrl');
function applyUrlError(v){
 let u;try{u=new URL(v);}catch{return 'Enter a full link that starts with https://.';}
 if(u.protocol!=='https:')return 'Use a secure link that starts with https://.';
 if(u.username||u.password||/\s/.test(v)||!/\.[a-z]{2,}$/i.test(u.hostname))return 'Enter a full link that starts with https://.';
 return '';
}
// Returns an error, or '' once saved (or unchanged). Applies straight away, like Closes on, and is in the job history.
function setApplyUrl(value,jobId=S.jobId){
 const j=typeof jobRef==='function'?jobRef(jobId):(jobId===S.jobId?S:S.jobs?.[jobId]);if(!j)return 'Job not found.';
 const v=String(value??'').trim();if(v){const err=applyUrlError(v);if(err)return err;}
 const was=j.applyUrl||'';if(was===v)return '';
 j.applyUrl=v;if(typeof jobLog==='function')jobLog(jobId,!v?'Removed the apply link':!was?'Added an apply link':'Changed the apply link',was||'None',v||'None');
 return '';
}
const applyUrlOf=jobId=>(typeof jobRef==='function'?jobRef(jobId):null)?.applyUrl||'';
const APPLY_FALLBACK='The company will contact you about next steps.';
function applyLinkField(ro){
 return `<label class="field s2-apply"><span>Apply link <em>(optional)</em></span><input class="input" id="job-apply" type="url" inputmode="url" value="${esc(S.applyUrl||'')}" placeholder="https://careers.yourcompany.com/jobs/123" ${ro}><small>When you reveal someone, their notice says Apply for this role and links here. Without it, it says the company will contact them.</small><span id="job-apply-error" class="error" role="alert"></span></label>`;
}
document.addEventListener?.('change',e=>{
 const t=e.target;if(t?.id!=='job-apply')return;
 const err=setApplyUrl(t.value);t.setAttribute?.('aria-invalid',err?'true':'false');s2Err('job-apply-error',err);
 if(!err){persist();toast(t.value.trim()?'Apply link saved.':'Apply link removed.');}
});
// What the Revealed notice says about next steps, in-app.
function applyNotice(jobId){
 const url=applyUrlOf(jobId);
 return url?`<p class="s2-apply-line"><a class="btn primary small" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Apply for this role</a></p>`:`<p class="fine s2-apply-line">${APPLY_FALLBACK}</p>`;
}

/* ---------- 4. mute a company ---------- */
const s2Muted=()=>S.muted??=[];
const s2Key=co=>String(co||'').trim().toLowerCase();
const mutedAt=co=>s2Muted().find(m=>s2Key(m.co)===s2Key(co))?.at||null;
const isMuted=co=>!!mutedAt(co);
// Always sent, muted or not: reveal notices and replies to data requests.
const MUTE_ALWAYS=['revealed','reply','datareq'];
function muteCompany(co){
 if(S.role!=='candidate')return 'Only the candidate can mute a company.';
 co=String(co||'').trim();if(!co)return 'Choose a company.';if(isMuted(co))return '';
 s2Muted().push({co,at:new Date().toISOString()});activity('mute',`Muted ${co}`,{note:'Reveal notices and replies to data requests still arrive.'});return '';
}
function unmuteCompany(co){
 if(!isMuted(co))return '';const m=s2Muted().find(x=>s2Key(x.co)===s2Key(co));S.muted=s2Muted().filter(x=>x!==m);activity('mute',`Unmuted ${m.co}`);return '';
}
// Would an email about this go out? kind: viewed, revealed, update, closed, invite, reply, datareq. Prototype: nothing is sent.
function candEmailSends(kind,co){
 if(MUTE_ALWAYS.includes(kind))return true;
 if(co&&isMuted(co))return false;
 const pref={viewed:'updates',update:'updates',closed:'updates',access:'updates',invite:'invites'}[kind];
 return pref&&typeof candNotif==='function'?candNotif()[pref]?.email!==false:true;
}
const muteBtn=co=>!co?'':isMuted(co)?`<span class="s2-muted">${badge('Muted','','bell')} ${btn('Unmute','unmute-co',{id:co,class:'ghost small'})}</span>`:btn(`Mute ${esc(co)}`,'mute-co',{id:co,class:'ghost small'});
// Activity hook (app.js): the next step on a Revealed notice, and Mute on Viewed and Revealed notices.
function candNoticeExtra(a){
 if(!a||a.cid!=='4821'||!['reveal','view'].includes(a.type))return '';
 return `${a.type==='reveal'?applyNotice(a.jobId):''}<div class="row s2-notice-actions">${muteBtn(a.co)}</div>`;
}
TB.actions['mute-co']=(b,id)=>{if(modalState)closeModal();openModal('mute-co',id);};
TB.modals['mute-co']=m=>{
 const co=m.id;
 return dialog(`Mute ${esc(co)}?`,`<p>You won’t get notices or emails from ${esc(co)} about viewing your work, updates, invites or the role closing.</p><p>Reveal notices and replies to your data requests still arrive. Those are always sent.</p><p class="fine">Muting doesn’t hide your evidence from ${esc(co)}. To stop sharing with them, use your <a class="link" href="#/candidate/settings/companies" data-act="s2-sharing">sharing controls</a>.</p>`,cancelBtn+btn('Mute','mute-confirm',{id:co,class:'primary'}));
};
TB.actions['s2-sharing']=()=>{closeModal();go('/candidate/settings/companies');};
TB.actions['mute-confirm']=(b,id)=>{const err=muteCompany(id);closeModal();render();toast(err||`Muted ${id}. Unmute it in Settings → Notifications.`);};
TB.actions['unmute-co']=(b,id)=>{const err=unmuteCompany(id);render();toast(err||`Unmuted ${id}.`);};
function mutedSection(){
 const list=s2Muted();
 return `<section class="sheet s2-muted-list" id="muted-companies"><h2>Muted companies</h2><p class="fine">Their notices and emails stop, except reveal notices and replies to data requests. They can still read your shared evidence: <a class="link" href="#/candidate/settings/companies">sharing controls</a> change that.</p>${list.length?`<div class="co-list">${list.map(m=>`<div class="co-row"><div><strong>${esc(m.co)}</strong><span>Muted ${prettyTime(m.at)}</span></div>${btn('Unmute','unmute-co',{id:m.co,class:'small'})}</div>`).join('')}</div>`:'<p class="fine">No muted companies. Mute one from its notice in Activity.</p>'}</section>`;
}
if(typeof TB.candNotif==='function'){const s2CandNotifRaw=TB.candNotif;TB.candNotif=()=>s2CandNotifRaw()+mutedSection();}

/* ---------- 5. notices of material AI changes ---------- */
const s2Notices=()=>S.aiNotices??=[];
const AI_CHANGE_TITLE='How AI ratings work is changing';
const AI_PAUSED_LINE='AI ratings are paused until a new bias audit is recorded. Evidence and human ratings work as usual.';
// Plain language for each change the Judgment model page can make.
function aiChangePlain(kind,d={}){
 if(kind==='version')return `The AI model that rates evidence is moving to a new version (${d.from} to ${d.to}).`;
 if(kind==='provider')return `The AI model that rates evidence is moving to a different provider (${d.from} to ${d.to}).`;
 if(kind==='thresholds')return 'How sure the AI must be before it counts an excerpt as evidence has changed.';
 if(kind==='questions')return `The questions the AI answers about each excerpt were updated (question set v${d.v}).`;
 if(kind==='state')return `AI ratings are being turned on for jobs in ${d.state}.`;
 return 'How AI ratings work has changed.';
}
const companyPl=n=>`${n} ${n===1?'company':'companies'}`;
// Companies where AI ratings are on: a published, open job in a state whose rule allows them. The state rule only,
// because the change itself pauses ratings until the new audit.
// With a state code: an open job in that state (AI ratings turned on there).
const s2RatingsJob=code=>typeof allJobs==='function'&&allJobs().some(j=>j.pub&&!j.closed&&(code?j.loc===code:LOCS[j.loc]?.ratings===true));
// Called by judgment.js after a material change is logged. Returns {companies, candidates}.
function aiChangeNotify(kind,d={}){
 const at=new Date().toISOString(),plain=aiChangePlain(kind,d);
 const companies=(typeof instCompanies==='function'?instCompanies():[S.company]).filter(c=>c&&c.name&&c.status==='approved').map(c=>c.name);
 const ratingsHere=companies.includes(S.company?.name)&&s2RatingsJob(kind==='state'?d.code:'');
 const cands=ratingsHere?allCandidates().map(c=>c.id):[];
 s2Notices().unshift({id:s2Id('ai-'),at,kind,plain,when:todayStr(),companies,cands});
 const line=`Notices sent to ${companyPl(companies.length)} and ${plural(cands.length,'candidate')}.`;
 // Add the count to the change just logged (change history and the operator audit log).
 for(const log of [S.aiLog?.[0],S.opLog?.[0]])if(log)log.note=`${log.note?log.note+' ':''}${line}`;
 return {companies:companies.length,candidates:cands.length};
}
// A state turned on needs a current audit, so nothing is paused by it.
const aiNoticeItem=n=>({id:ntfId('ai',n.id),kind:'aichange',pref:'required',text:AI_CHANGE_TITLE,sub:n.kind==='state'?n.plain:`${n.plain} AI ratings are paused until a new bias audit.`,at:n.at,href:'/fairness'});
if(typeof NTF_ICON!=='undefined')NTF_ICON.aichange='info';

/* ---------- notification wrappers (notify.js) ---------- */
if(typeof candItems==='function'){
 const s2CandRaw=candItems;
 candItems=function(){
  const logs=new Map(candLogs().map(a=>[ntfId(a.type,a.at,a.text),a]));
  const out=s2CandRaw().map(i=>{
   const a=logs.get(i.id),co=a?.co||(i.kind==='invite'?S.cInvite?.co:'');
   const sub=i.kind==='revealed'&&a?[a.job,applyUrlOf(a.jobId)?'Apply for this role':APPLY_FALLBACK].filter(Boolean).join(' · '):i.sub;
   return {...i,sub,co:co||''};
  }).filter(i=>{
   if(MUTE_ALWAYS.includes(i.kind)||!i.co)return true;
   const m=mutedAt(i.co);return !m||new Date(i.at)<new Date(m);
  });
  for(const n of s2Notices())if(n.cands.includes('4821'))out.push(aiNoticeItem(n));
  return out;
 };
}
if(typeof teamItems==='function'){
 const s2TeamRaw=teamItems;
 teamItems=function(m){
  const out=s2TeamRaw(m);
  if(m&&m.role==='Admin'&&!(typeof isHM==='function'&&isHM(m)))for(const n of s2Notices())if(n.companies.includes(S.company?.name))out.push(aiNoticeItem(n));
  return out;
 };
}

/* ---------- email previews (extras.js) ---------- */
if(typeof EMAILS!=='undefined'){
 // The Revealed email says what to do next: the job's apply link, or that the company will be in touch.
 const rev=EMAILS.find(e=>e.id==='revealed');
 if(rev&&Array.isArray(rev.body)){const base=rev.body;Object.defineProperty(rev,'body',{configurable:true,enumerable:true,get:()=>[...base,S.applyUrl?`Apply for this role: ${S.applyUrl}`:APPLY_FALLBACK]});}
 const latest=()=>s2Notices()[0];
 const aiLocked=extra=>[...(latest()?.kind==='state'?[]:[AI_PAUSED_LINE]),'Read the bias audit summary: {link}',...extra];
 const aiBody=()=>{const n=latest();return [n?n.plain:aiChangePlain('version',{from:'jev-1.14.0',to:'jev-1.15.0'}),`This applies from ${n?n.when:todayStr()}.`];};
 if(!EMAILS.some(e=>e.id==='ai-change-team'))EMAILS.push(
  {id:'ai-change-team',aud:'team',name:AI_CHANGE_TITLE,when:'The operator changes the AI model version or provider, its thresholds or its questions, or turns AI ratings on in a state. Sent to each company’s Admins.',from:'operator',always:true,
   subject:AI_CHANGE_TITLE,get body(){return aiBody();},get locked(){return aiLocked([]);}},
  {id:'ai-change-cand',aud:'candidate',name:AI_CHANGE_TITLE,when:'The AI that rates evidence changes. Sent to candidates whose work is shared where AI ratings are on.',from:'operator',always:true,
   subject:AI_CHANGE_TITLE,get body(){return aiBody();},get locked(){return aiLocked(['You can ask to be considered without AI ratings for any job.']);}});
}
