// Promises with screens, part 2 (claims audit, 2026-12-13): the operator can do what the public pages say they do.
//  1. Support inbox (#/operator/support, menu and Operator Home): every support ticket, with reply (a simulated email,
//     logged), assign and resolve. Matches "they'll follow up by email" on #/support and the suspended-company page.
//  2. Reports: hide an excerpt and restore it, notify the candidate (a notice with a counter-notice form), suspend and
//     lift the candidate's account, and forward an accessibility report to the company as an accommodation request.
//     Every step is in the report's history and the audit log. A hidden excerpt leaves every employer view (claims.js)
//     and the candidate sees "Hidden while under review" on it.
//  3. Data-request fulfilment: access → prepare the export and mark it sent; delete → run the deletion, showing what's
//     removed and what's kept under the 4-year rule; correct → record the correction (field, old → new). "Mark done"
//     waits for that step. "Ask the company" puts a question in the company's Data requests list (Admin Settings), and
//     the company's answer comes back to the request.
//  4. Operator → Instance: post an incident (shown on #/status, which also shows maintenance), and see subprocessor
//     subscribers and announce a change (simulated, logged).
// Prototype only: nothing is sent and no file is made.
globalThis.TB??={modals:{},actions:{},forms:{}};
TB.pubRoutes??={};TB.opPages??={};TB.rsetTabs??={};
const fuNow=()=>new Date().toISOString();
const fuLog=(action,company,note)=>(S.opLog??=[]).unshift({at:fuNow(),action,company,note});
const fuErr=(sel,err)=>{const e=$(sel);if(e)e.textContent=err;else toast(err);};
const fuDone=(err,ok)=>{if(err)return toast(err);render();toast(ok);};

/* ---------- 1. support inbox ---------- */
const SUP_TONE={Received:'live',Answered:'live',Resolved:'ok'};
const supFind=ref=>(S.tickets||[]).find(t=>t.ref===ref)||null;
const supLog=(t,text,by=DR_OPERATOR)=>{(t.history??=[]).unshift({at:fuNow(),text,by});fuLog(`Support ${t.ref}`,t.topic,`${text}${by?` · ${by}`:''}`);};
function supReply(ref,text){
 const t=supFind(ref);if(!t)return 'That ticket isn’t in the inbox.';if(t.status==='Resolved')return 'This ticket is resolved. Reopen it by replying from a new ticket.';
 text=String(text||'').trim();if(text.length<5)return 'Write a reply.';if(text.length>3000)return 'Keep the reply to 3,000 characters.';
 (t.replies??=[]).unshift({at:fuNow(),by:DR_OPERATOR,text});t.status='Answered';supLog(t,`Replied by email to ${t.email} (simulated)`);return '';
}
function supAssign(ref,name){
 const t=supFind(ref);if(!t)return 'That ticket isn’t in the inbox.';name=String(name||'');
 if(name&&!DR_TEAM.includes(name))return 'Choose someone on the team.';if((t.assignee||'')===name)return '';
 t.assignee=name;supLog(t,name?`Assigned to ${name}`:'Unassigned');return '';
}
function supResolve(ref){const t=supFind(ref);if(!t)return 'That ticket isn’t in the inbox.';if(t.status==='Resolved')return 'Already resolved.';t.status='Resolved';t.resolvedAt=fuNow();supLog(t,'Resolved');return '';}
function supportInboxPage(){
 const list=S.tickets||[],open=list.filter(t=>t.status!=='Resolved').length;
 if(!list.length)return `${head('Support','Messages from the support form, newest first.')}${empty('No support messages yet.','Messages sent from the support page appear here.')}`;
 const sel=supFind(S.supSel)||list[0];
 const replies=(sel.replies||[]).map(r=>`<article class="tl"><div><h3>Reply from ${esc(r.by)}</h3><p>${esc(r.text)}</p></div><time datetime="${r.at}">${prettyTime(r.at)}</time></article>`).join('');
 const acts=sel.status==='Resolved'?`<p class="fine">Resolved ${prettyTime(sel.resolvedAt)}.</p>`:`<section class="rq-sec"><h3>Reply</h3><label class="field"><span class="sr">Reply</span><textarea class="input" id="sup-reply" rows="3" maxlength="3000" placeholder="Sent to ${esc(sel.email)}. Prototype only: no email is sent."></textarea></label><div class="row ac-inline"><label class="field"><span>Assignee</span><select id="sup-assignee"><option value="">Unassigned</option>${DR_TEAM.map(n=>`<option ${n===sel.assignee?'selected':''}>${esc(n)}</option>`).join('')}</select></label>${btn('Assign','sup-assign',{id:sel.ref,class:'secondary'})}</div><div id="sup-error" class="error" role="alert"></div><div class="actionbar">${btn('Send reply','sup-reply',{id:sel.ref,class:'primary'})}${btn('Resolve','sup-resolve',{id:sel.ref})}</div></section>`;
 return `${head('Support',`${open} open of ${list.length}, newest first.`)}<div class="reports"><ul class="reports-list">${list.map(t=>`<li><button class="report-row ${t===sel?'active':''}" data-act="sup-open" data-id="${esc(t.ref)}" aria-pressed="${t===sel}"><strong>${esc(t.topic)}</strong><span>${esc(t.ref)} · ${esc(t.at)}</span>${badge(t.status,SUP_TONE[t.status]||'live')}</button></li>`).join('')}</ul>
 <article class="sheet report-detail"><div class="row between"><h2>${esc(sel.topic)}</h2>${badge(sel.status,SUP_TONE[sel.status]||'live')}</div><dl class="report-kv"><div><dt>Reference</dt><dd>${esc(sel.ref)}</dd></div><div><dt>Received</dt><dd>${esc(sel.at)}</dd></div><div><dt>From</dt><dd>${esc(sel.email)}</dd></div><div><dt>Assignee</dt><dd>${esc(sel.assignee||'Unassigned')}</dd></div></dl><p>${esc(sel.message)}</p>${replies?`<div class="timeline">${replies}</div>`:''}${acts}</article></div>`;
}
TB.opPages.support={id:'osupport',label:'Support',title:'Operator · Support',page:supportInboxPage};
TB.actions['sup-open']=(b,ref)=>{S.supSel=ref;render();};
TB.actions['sup-reply']=(b,ref)=>{const err=supReply(ref,$('#sup-reply')?.value);if(err)return fuErr('#sup-error',err);render();toast('Reply sent by email (simulated). It’s in the audit log.');};
TB.actions['sup-assign']=(b,ref)=>{const err=supAssign(ref,$('#sup-assignee')?.value);if(err)return fuErr('#sup-error',err);render();toast('Assignee saved.');};
TB.actions['sup-resolve']=(b,ref)=>fuDone(supResolve(ref),'Resolved. It’s in the audit log.');
if(typeof opQueues==='function'){const fuQueuesRaw=opQueues;opQueues=function(){const rows=fuQueuesRaw(),open=(S.tickets||[]).filter(t=>t.status!=='Resolved');rows.push({slug:'support',label:'Support',href:'#/operator/support',open:open.length,oldest:sysAgeDays(open.map(t=>t.at))});return rows;};}

/* ---------- 2. report actions ---------- */
const rpFind=ref=>reports().find(r=>r.ref===ref)||null;
const rpLog=(r,text)=>{(r.history??=[]).unshift({at:fuNow(),text,by:DR_OPERATOR});fuLog(`Report ${r.ref}`,r.kind,text);};
const rpReceipt=r=>S.receipts.find(x=>x.id===r.hiddenRid)||null;
function hideExcerpt(ref,rid){
 const r=rpFind(ref);if(!r)return 'That report wasn’t found.';if(r.hiddenRid)return 'An excerpt is already hidden for this report.';
 const x=S.receipts.find(y=>y.id===rid&&y.state==='approved');if(!x)return 'Choose an approved excerpt.';
 x.hiddenBy=r.ref;r.hiddenRid=x.id;r.hiddenAt=fuNow();rpLog(r,`Hid “${x.title}” from employers while the report is reviewed`);return '';
}
function restoreExcerpt(ref){
 const r=rpFind(ref);if(!r||!r.hiddenRid)return 'Nothing is hidden for this report.';
 const x=rpReceipt(r);if(x)delete x.hiddenBy;rpLog(r,`Restored “${x?.title||'the excerpt'}”`);
 if(r.notifiedAt)activity('takedown-notice',`Your excerpt “${x?.title||''}” is visible to employers again`,{cid:'4821'});
 delete r.hiddenRid;delete r.hiddenAt;return '';
}
function notifyCandidate(ref){
 const r=rpFind(ref);if(!r)return 'That report wasn’t found.';if(!r.hiddenRid&&!r.suspended)return 'Hide the excerpt or suspend the account first, so there’s something to tell them.';
 const x=rpReceipt(r);r.notifiedAt=fuNow();
 activity('takedown-notice',x?`Your excerpt “${x.title}” is hidden while a report is reviewed. You can send a counter-notice.`:'Your account is suspended while a report is reviewed.',{cid:'4821',ref:r.ref});
 rpLog(r,'Notified the candidate, with the counter-notice form');return '';
}
function suspendCandidate(ref,on){
 const r=rpFind(ref);if(!r)return 'That report wasn’t found.';
 if(on){if(S.candSusp)return 'The account is already suspended.';S.candSusp={ref:r.ref,at:fuNow()};r.suspended=true;rpLog(r,'Suspended Candidate #4821’s account');activity('takedown-notice','Your account is suspended while a report is reviewed. Employers can’t see your work for now.',{cid:'4821',ref:r.ref});return '';}
 if(!S.candSusp)return 'The account isn’t suspended.';S.candSusp=null;r.suspended=false;rpLog(r,'Lifted the suspension of Candidate #4821’s account');activity('takedown-notice','Your account suspension was lifted. Employers can see your shared work again.',{cid:'4821',ref:r.ref});return '';
}
function forwardReport(ref,jobId){
 const r=rpFind(ref);if(!r)return 'That report wasn’t found.';if(r.forwarded)return 'Already forwarded.';
 const res=sendEmpRequest({kind:'accommodation',cid:'',jobId,detail:r.detail,source:`Forwarded from ${r.ref}`});if(res.error)return res.error;
 r.forwarded={jobId,job:res.item.job,co:res.item.co,at:fuNow()};rpLog(r,`Forwarded to ${res.item.co} for “${res.item.job}” as an accommodation request`);return '';
}
function submitCounter(ref,{name,statement,consent}){
 const r=rpFind(ref);if(!r||!r.hiddenRid)return 'There’s no hidden excerpt for this report.';if(r.counter)return 'You already sent a counter-notice.';
 name=String(name||'').trim();statement=String(statement||'').trim();
 if(!name)return 'Enter your full name as a signature.';if(statement.length<20)return 'Say why you believe it was hidden by mistake.';if(!consent)return 'Confirm the statements, as the law requires.';
 r.counter={at:fuNow(),name,statement};rpLog(r,'Counter-notice received from the candidate');
 activity('takedown-notice','You sent a counter-notice. The reporter is told, and the excerpt may be restored in 10 to 14 business days.',{cid:'4821',ref:r.ref});return '';
}
function reportActions(r){
 const x=rpReceipt(r),ex=S.receipts.filter(y=>y.state==='approved'&&!y.hiddenBy);
 const hide=x?`<div class="co-row"><div><strong>Hidden: “${esc(x.title)}”</strong><span>Candidate #4821 · since ${prettyTime(r.hiddenAt)}</span></div>${btn('Restore','rp-restore',{id:r.ref,class:'small'})}</div>`
  :`<div class="row ac-inline"><label class="field"><span>Excerpt</span><select id="rp-excerpt">${ex.map(y=>`<option value="${esc(y.id)}">Candidate #4821 · ${esc(y.title)}</option>`).join('')}</select></label>${btn('Hide excerpt','rp-hide',{id:r.ref,class:'secondary',disabled:!ex.length})}</div>`;
 const notify=`<div class="co-row"><div><strong>Tell the candidate</strong><span>${r.notifiedAt?`Notified ${prettyTime(r.notifiedAt)}`:'A notice in their Activity, with a counter-notice form.'}${r.counter?` · Counter-notice from ${esc(r.counter.name)} ${prettyTime(r.counter.at)}: “${esc(r.counter.statement)}”`:''}</span></div>${btn('Notify candidate','rp-notify',{id:r.ref,class:'small',disabled:!!r.notifiedAt||(!r.hiddenRid&&!r.suspended)})}</div>`;
 const susp=`<div class="co-row"><div><strong>Candidate #4821’s account</strong><span>${S.candSusp?`Suspended ${prettyTime(S.candSusp.at)}. Employers can’t see their work.`:'Active.'}</span></div>${S.candSusp?btn('Lift suspension','rp-suspend',{id:`${r.ref}|off`,class:'small'}):btn('Suspend account','rp-suspend',{id:`${r.ref}|on`,class:'small bad'})}</div>`;
 const jobs=allJobs().filter(j=>j.pub&&!j.closed);
 const fwd=r.kind==='Accessibility'?(r.forwarded?`<div class="co-row"><div><strong>Forwarded to ${esc(r.forwarded.co)}</strong><span>${esc(r.forwarded.job)} · ${prettyTime(r.forwarded.at)}</span></div>${badge('Forwarded','ok')}</div>`:`<div class="row ac-inline"><label class="field"><span>Forward to the company, for</span><select id="rp-job">${jobs.map(j=>`<option value="${esc(j.id)}">${esc(j.jobTitle)}</option>`).join('')}</select></label>${btn('Forward to company','rp-forward',{id:r.ref,class:'secondary',disabled:!jobs.length})}</div>`):'';
 const hist=(r.history||[]).length?`<h3 class="sec">History</h3><div class="timeline">${r.history.map(h=>`<article class="tl"><div><h3>${esc(h.text)}</h3><p>${esc(h.by||'')}</p></div><time datetime="${h.at}">${prettyTime(h.at)}</time></article>`).join('')}</div>`:'';
 return `<section class="rq-sec fu-rp-acts"><h3>Actions</h3>${fwd}${r.kind==='Accessibility'?'':`${hide}<div class="co-list">${notify}${susp}</div>`}<div id="rp-error" class="error" role="alert"></div></section>${hist}`;
}
if(TB.opPages.reports){const fuRpRaw=TB.opPages.reports.page;TB.opPages.reports.page=()=>{
 const html=fuRpRaw(),list=reports();if(!list.length)return html;
 const sel=list.find(r=>r.ref===S.reportSel)||list[0],at=html.lastIndexOf('</article>');
 return at<0?html:html.slice(0,at)+reportActions(sel)+html.slice(at);
};}
const rpDo=(err,ok)=>{if(err)return fuErr('#rp-error',err);render();toast(ok);};
TB.actions['rp-hide']=(b,ref)=>rpDo(hideExcerpt(ref,$('#rp-excerpt')?.value),'Hidden from employers. It’s in the audit log.');
TB.actions['rp-restore']=(b,ref)=>rpDo(restoreExcerpt(ref),'Restored. Employers can see it again.');
TB.actions['rp-notify']=(b,ref)=>rpDo(notifyCandidate(ref),'The candidate was notified.');
TB.actions['rp-suspend']=(b,id)=>{const [ref,on]=String(id).split('|');rpDo(suspendCandidate(ref,on==='on'),on==='on'?'Account suspended. It’s in the audit log.':'Suspension lifted.');};
TB.actions['rp-forward']=(b,ref)=>rpDo(forwardReport(ref,$('#rp-job')?.value),'Forwarded to the company as an accommodation request.');
// The candidate's side: the hidden label and the counter-notice form, on the excerpt in My evidence.
if(typeof notesLine==='function'){const fuNotesRaw=notesLine;notesLine=function(r){
 const base=fuNotesRaw(r);if(!r?.hiddenBy)return base;const rp=rpFind(r.hiddenBy);
 return `<p class="callout warn fu-hidden">${icon('lock')}<span><strong>Hidden while under review.</strong> Employers can’t see this excerpt while a report is looked at.</span>${rp?.counter?badge('Counter-notice sent'):btn('Send a counter-notice','counter-notice',{id:r.hiddenBy,class:'small'})}</p>${base}`;
};}
TB.modals['counter-notice']=m=>dialog('Send a counter-notice',`<form id="counter-form"><input type="hidden" name="ref" value="${esc(m.id)}"><p class="fine">If you think your excerpt was hidden by mistake, tell us why. We send this to the person who reported it. <a class="link" href="#/takedown">What a counter-notice needs</a></p><label class="field"><span>Why it was hidden by mistake</span><textarea class="input" name="statement" rows="4" required maxlength="3000"></textarea></label><label class="field"><span>Full name, as your signature</span><input class="input" name="name" required autocomplete="name"></label><label class="check"><input type="checkbox" name="consent"><span>Under penalty of perjury, I believe in good faith it was removed by mistake. I consent to the court for my address and will accept service from the reporter.</span></label><div id="counter-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Send counter-notice</button></div></form>`);
TB.forms['counter-form']=(f,fd)=>{const err=submitCounter(String(fd.get('ref')),{name:fd.get('name'),statement:fd.get('statement'),consent:fd.has('consent')});if(err)return fuErr('#counter-error',err);closeModal();render();toast('Counter-notice sent.');};

/* ---------- 3. data-request fulfilment ---------- */
const DR_REMOVED=['Profile, name and LinkedIn link','Work samples and approved excerpts','Sharing choices and blocked companies','Notification settings and agent connections'];
const drKept=()=>typeof RECORDS!=='undefined'?RECORDS.filter(r=>/4 years/.test(r[2])).map(r=>r[0]):['Hiring records'];
const DR_FULFIL={access:'Prepare export',delete:'Run deletion',correct:'Record correction'};
function drFulfilled(r){const f=r.fulfil;return r.type==='access'?!!f?.sentAt:r.type==='delete'?!!f?.at:!!f?.corrections?.length;}
const drFulGuard=(r,type)=>!r?'That request isn’t in the queue.':!drOpen(r)?'This request is closed.':r.type!==type?'That step is for another request type.':r.status!=='progress'?'Confirm the requester’s identity first.':'';
function drPrepareExport(ref){const r=drFind(ref),g=drFulGuard(r,'access');if(g)return g;if(r.fulfil?.file)return 'The export is already prepared.';r.fulfil={file:`${r.ref}-export.json`,at:fuNow()};drLog(r,`Prepared the export: ${r.fulfil.file} (simulated)`);return '';}
function drSendExport(ref){const r=drFind(ref),g=drFulGuard(r,'access');if(g)return g;if(!r.fulfil?.file)return 'Prepare the export first.';if(r.fulfil.sentAt)return 'Already sent.';r.fulfil.sentAt=fuNow();drLog(r,`Sent the export to ${r.email||'the requester'} (simulated)`);return '';}
function drRunDeletion(ref){const r=drFind(ref),g=drFulGuard(r,'delete');if(g)return g;if(r.fulfil?.at)return 'The deletion already ran.';r.fulfil={at:fuNow(),removed:[...DR_REMOVED],kept:drKept()};drLog(r,`Ran the deletion: removed ${DR_REMOVED.length} kinds of information; hiring records kept 4 years in the restricted archive (simulated)`);return '';}
function drRecordCorrection(ref,{field,from,to}={}){
 const r=drFind(ref),g=drFulGuard(r,'correct');if(g)return g;
 field=String(field||'').trim();from=String(from||'').trim();to=String(to||'').trim();
 if(!field)return 'Say which field you corrected.';if(!to)return 'Enter the corrected value.';if(from===to)return 'The new value is the same as the old one.';
 r.fulfil??={corrections:[]};r.fulfil.corrections??=[];r.fulfil.corrections.push({field,from,to,at:fuNow()});drLog(r,`Corrected ${field}: ${from||'(empty)'} → ${to}`);return '';
}
// Employer side: the operator asks the company; the company answers in its Data requests list.
const coDataReqs=()=>S.coDataReqs??=[];
function drAskCompany(ref,company,question){
 const r=drFind(ref);if(!r||!drOpen(r))return 'This request is closed.';
 const names=typeof instCompanies==='function'?instCompanies().map(c=>c.name):[S.company.name];
 if(!names.includes(company))return 'Choose a company on this instance.';question=String(question||'').trim();if(question.length<10)return 'Say what you need the company to do or answer.';
 const q={id:'cq'+Date.now().toString(36)+coDataReqs().length,ref:r.ref,company,type:r.type,question,at:fuNow(),status:'open'};coDataReqs().unshift(q);
 (r.asked??=[]).push(q.id);drLog(r,`Asked ${company}: ${question}`);return '';
}
function answerCoDataReq(id,answer){
 const g=settingsGuard();if(g)return g;const q=coDataReqs().find(x=>x.id===id);if(!q||q.company!==S.company.name)return 'That request wasn’t found.';if(q.status!=='open')return 'Already answered.';
 answer=String(answer||'').trim();if(answer.length<5)return 'Write your answer.';
 q.status='answered';q.answer=answer;q.answeredAt=fuNow();q.by=viewerMember()?.name||'Sam Rivera';
 const r=drFind(q.ref);if(r)drLog(r,`${q.company} answered: ${answer}`,q.by);audit(`Answered data request ${q.ref}`,{note:answer});return '';
}
function drFulfilSection(r){
 if(r.linked||r.selfServe)return '';
 const f=r.fulfil||{},ready=r.status==='progress',open=drOpen(r);let body='';
 if(r.type==='access')body=`${f.file?`<div class="co-row"><div><strong>${esc(f.file)}</strong><span>Prepared ${prettyTime(f.at)}${f.sentAt?` · sent ${prettyTime(f.sentAt)}`:''} · simulated file</span></div>${f.sentAt?badge('Sent','ok'):btn('Mark sent','dr-ful-send',{id:r.ref,class:'small primary',disabled:!open})}</div>`:''}${!f.file&&open?btn('Prepare export','dr-ful-export',{id:r.ref,class:'secondary',disabled:!ready}):''}`;
 else if(r.type==='delete')body=f.at?`<div class="fu-del"><div><h4>Removed</h4><ul class="ticks plain">${f.removed.map(x=>`<li>${icon('check')}<span>${esc(x)}</span></li>`).join('')}</ul></div><div><h4>Kept 4 years, restricted archive</h4><ul class="ticks plain">${f.kept.map(x=>`<li>${icon('lock')}<span>${esc(x)}</span></li>`).join('')}</ul></div></div><p class="fine">Ran ${prettyTime(f.at)}. Simulated: nothing was deleted.</p>`:open?btn('Run deletion','dr-ful-delete',{id:r.ref,class:'secondary',disabled:!ready}):'';
 else body=`${(f.corrections||[]).map(c=>`<div class="co-row"><div><strong>${esc(c.field)}</strong><span>${esc(c.from||'(empty)')} → ${esc(c.to)} · ${prettyTime(c.at)}</span></div></div>`).join('')}${open?`<div class="form-grid"><label class="field"><span>Field</span><input class="input" id="dr-cor-field" maxlength="80"></label><label class="field"><span>Old value</span><input class="input" id="dr-cor-from" maxlength="300"></label><label class="field"><span>New value</span><input class="input" id="dr-cor-to" maxlength="300"></label></div>${btn('Record correction','dr-ful-correct',{id:r.ref,class:'secondary',disabled:!ready})}`:''}`;
 const asked=coDataReqs().filter(q=>q.ref===r.ref).map(q=>`<div class="co-row"><div><strong>Asked ${esc(q.company)}</strong><span>${esc(q.question)}</span>${q.answer?`<span>Answer: ${esc(q.answer)}</span>`:''}</div>${badge(q.status==='open'?'Waiting':'Answered',q.status==='open'?'live':'ok')}</div>`).join('');
 const cos=typeof instCompanies==='function'?instCompanies():[S.company];
 const ask=open?`<div class="form-grid"><label class="field"><span>Company</span><select id="dr-ask-co">${cos.map(c=>`<option>${esc(c.name)}</option>`).join('')}</select></label><label class="field"><span>Question</span><input class="input" id="dr-ask-q" maxlength="400" placeholder="What the company needs to find, send or delete"></label></div>${btn('Ask the company','dr-ask',{id:r.ref,class:'secondary'})}`:'';
 return `<section class="rq-sec fu-fulfil"><h3>Fulfil</h3>${ready||!open?'':'<p class="fine">Confirm the requester’s identity first.</p>'}${body}<div id="dr-ful-error" class="error" role="alert"></div><h4 class="sec">Information a company holds</h4>${asked?`<div class="co-list">${asked}</div>`:''}${ask}</section>`;
}
if(typeof drDetail==='function'){const fuDrRaw=drDetail;drDetail=function(r){const html=fuDrRaw(r),at=html.indexOf('<section class="rq-sec"><h3>History</h3>');const sec=drFulfilSection(r);return at<0?html.replace(/<\/article>$/,sec+'</article>'):html.slice(0,at)+sec+html.slice(at);};}
// "Mark done" waits for the fulfilment step.
if(typeof drStep==='function'){const fuStepRaw=drStep;drStep=function(ref,to,note){const r=drFind(ref);if(to==='done'&&r&&!r.selfServe&&!r.linked&&drOpen(r)&&!drFulfilled(r))return `${DR_FULFIL[r.type]} first, then mark it done.`;return fuStepRaw(ref,to,note);};}
const drDo=(err,ok)=>{if(err)return fuErr('#dr-ful-error',err);render();toast(ok);};
TB.actions['dr-ful-export']=(b,ref)=>drDo(drPrepareExport(ref),'Export prepared. Simulated: no file was made.');
TB.actions['dr-ful-send']=(b,ref)=>drDo(drSendExport(ref),'Marked sent. Simulated: no email was sent.');
TB.actions['dr-ful-delete']=(b,ref)=>drDo(drRunDeletion(ref),'Deletion recorded. Simulated: nothing was deleted.');
TB.actions['dr-ful-correct']=(b,ref)=>drDo(drRecordCorrection(ref,{field:$('#dr-cor-field')?.value,from:$('#dr-cor-from')?.value,to:$('#dr-cor-to')?.value}),'Correction recorded.');
TB.actions['dr-ask']=(b,ref)=>drDo(drAskCompany(ref,$('#dr-ask-co')?.value,$('#dr-ask-q')?.value),'Sent to the company’s Data requests list.');
function coDataReqsTab(){
 const mine=coDataReqs().filter(q=>q.company===S.company.name);
 return `<div class="sheet"><h2>Data requests</h2><p class="fine">Questions from the team that runs this Truthboard about information your company holds. Answer within 10 days.</p>${mine.length?`<div class="stack">${mine.map(q=>`<div class="sheet fu-cdr"><div class="row between"><div><strong>${esc(DR_TYPES[q.type]?.[0]||'Data')} request ${esc(q.ref)}</strong><p class="fine">Asked ${prettyTime(q.at)}</p></div>${badge(q.status==='open'?'Waiting for you':'Answered',q.status==='open'?'live':'ok')}</div><p>${esc(q.question)}</p>${q.answer?`<p class="fine">Answered by ${esc(q.by)} ${prettyTime(q.answeredAt)}: ${esc(q.answer)}</p>`:`<form id="cdr-form-${esc(q.id)}" class="fu-cdr-form" data-cdr="${esc(q.id)}"><label class="field"><span>Your answer</span><textarea class="input" name="answer" rows="2" maxlength="2000" required></textarea></label><div class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Send answer</button></div></form>`}</div>`).join('')}</div>`:'<p class="fine">No data requests.</p>'}</div>`;
}
if(typeof RSET_TABS!=='undefined'&&!RSET_TABS.some(t=>t[0]==='datareqs')){const at=RSET_TABS.findIndex(t=>t[0]==='data')+1||RSET_TABS.length;RSET_TABS.splice(at,0,['datareqs','Data requests']);}
TB.rsetTabs.datareqs=coDataReqsTab;
document.addEventListener?.('submit',e=>{const f=e.target;if(!f?.matches?.('.fu-cdr-form'))return;e.preventDefault();const err=answerCoDataReq(f.dataset.cdr,new FormData(f).get('answer'));if(err){const el=f.querySelector('.error');if(el)el.textContent=err;return;}render();toast('Answer sent to the team that runs this Truthboard.');});

/* ---------- 4. status, incidents and subprocessor notices ---------- */
const INC_STATES=['Investigating','Identified','Resolved'];
const incidents=()=>S.incidents??=[];
function postIncident({title,part,state,detail}={}){
 title=String(title||'').trim();detail=String(detail||'').trim();
 if(!title)return 'Give the incident a title.';if(!STATUS_PARTS.includes(part))return 'Choose what’s affected.';if(!INC_STATES.includes(state))return 'Choose a status.';
 const at=fuNow();incidents().unshift({id:'inc'+Date.now().toString(36),title,part,state,detail,at,updates:[{at,state,detail}]});fuLog('Posted an incident',part,`${state}: ${title}`);return '';
}
function resolveIncident(id){const i=incidents().find(x=>x.id===id);if(!i)return 'That incident wasn’t found.';if(i.state==='Resolved')return 'Already resolved.';i.state='Resolved';i.updates.unshift({at:fuNow(),state:'Resolved',detail:''});fuLog('Resolved an incident',i.part,i.title);return '';}
function statusPage2(){
 const open=incidents().filter(i=>i.state!=='Resolved'),hit=p=>open.find(i=>i.part===p);
 const top=S.sysMaint?`<p class="callout warn">${icon('clock')}<span><strong>Down for planned maintenance.</strong> The team that runs this Truthboard is making updates. Your work and settings are safe.</span></p>`:open.length?`<p class="callout warn">${icon('info')}<span><strong>${esc(open[0].title)}</strong> ${esc(open[0].state)}.</span></p>`:`<p class="callout ok">${icon('check')}<span><strong>All systems operational.</strong> Simulated: this prototype doesn’t check real systems.</span></p>`;
 const parts=`<div class="sheet"><div class="co-list">${STATUS_PARTS.map(p=>`<div class="co-row"><div><strong>${p}</strong></div>${S.sysMaint?badge('Maintenance','warn','clock'):hit(p)?badge(hit(p).state,'warn'):badge('Operational','ok')}</div>`).join('')}</div></div>`;
 const hist=incidents().length?`<div class="timeline">${incidents().map(i=>`<article class="tl"><div><h3>${esc(i.title)} · ${esc(i.part)}</h3><p>${esc(i.state)}${i.detail?`: ${esc(i.detail)}`:''}</p></div><time datetime="${i.at}">${prettyTime(i.at)}</time></article>`).join('')}</div>`:`<p>${ph_('Incident history')} No incidents recorded.</p>`;
 return legalPage('status','System status','Whether this Truthboard is working right now.',top+parts+lsec('history','Incident history',hist));
}
if(TB.pubRoutes.status)TB.pubRoutes.status.page=statusPage2;
const subprocNotices=()=>S.subprocNotices??=[];
function announceSubproc(summary){
 summary=String(summary||'').trim();if(summary.length<10)return 'Say what’s changing: who, what for, and when.';
 const n=(S.subprocSubs||[]).length;subprocNotices().unshift({at:fuNow(),summary,sentTo:n});fuLog('Announced a subprocessor change','Subprocessors',`Emailed ${plural(n,'subscriber')} (simulated): ${summary}`);return '';
}
function opsSections(){
 const inc=incidents(),subs=(S.subprocSubs||[]).length,notes=subprocNotices();
 const incForm=`<form id="inc-form" class="sheet fu-inc"><div class="row between"><div><h2>Status and incidents</h2><p class="fine">Posted to the public <a class="link" href="#/status">status page</a>.${S.sysMaint?' Maintenance is on.':''}</p></div></div>${inc.length?`<div class="co-list">${inc.slice(0,5).map(i=>`<div class="co-row"><div><strong>${esc(i.title)}</strong><span>${esc(i.part)} · ${prettyTime(i.at)}</span></div>${badge(i.state,i.state==='Resolved'?'ok':'warn')}${i.state==='Resolved'?'':btn('Resolve','inc-resolve',{id:i.id,class:'small'})}</div>`).join('')}</div>`:''}<div class="form-grid"><label class="field"><span>Title</span><input class="input" name="title" maxlength="120" required></label><label class="field"><span>Affected</span><select name="part">${STATUS_PARTS.map(p=>`<option>${p}</option>`).join('')}</select></label><label class="field"><span>Status</span><select name="state">${INC_STATES.slice(0,2).map(s=>`<option>${s}</option>`).join('')}</select></label></div><label class="field"><span>Details <em>(optional)</em></span><textarea class="input" name="detail" rows="2" maxlength="600"></textarea></label><div id="inc-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Post incident</button></div></form>`;
 const sub=`<form id="subproc-announce-form" class="sheet fu-subproc"><h2>Subprocessor notices</h2><p class="fine">${plural(subs,'subscriber')} to <a class="link" href="#/subprocessors">subprocessor changes</a>.</p>${notes.length?`<div class="co-list">${notes.slice(0,3).map(n=>`<div class="co-row"><div><strong>${esc(n.summary)}</strong><span>${prettyTime(n.at)} · sent to ${plural(n.sentTo,'subscriber')}</span></div></div>`).join('')}</div>`:''}<label class="field"><span>Announce a change</span><textarea class="input" name="summary" rows="2" maxlength="600" required placeholder="Who, what for, and when it starts"></textarea></label><div id="subproc-announce-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Announce change</button></div></form>`;
 return incForm+sub;
}
if(TB.opPages.instance){const fuInstRaw=TB.opPages.instance.page;TB.opPages.instance.page=()=>fuInstRaw()+opsSections();}
TB.forms['inc-form']=(f,fd)=>{const err=postIncident({title:fd.get('title'),part:fd.get('part'),state:fd.get('state'),detail:fd.get('detail')});if(err)return fuErr('#inc-error',err);render();toast('Posted to the status page.');};
TB.actions['inc-resolve']=(b,id)=>fuDone(resolveIncident(id),'Resolved on the status page.');
TB.forms['subproc-announce-form']=(f,fd)=>{const err=announceSubproc(fd.get('summary'));if(err)return fuErr('#subproc-announce-error',err);render();toast('Announced. Simulated: no email was sent.');};
