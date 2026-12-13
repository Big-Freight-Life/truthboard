// Employer invites its own applicants to show their work for one job.
// Why: it gives an employer and willing candidates on day one, instead of waiting for an open job board to fill.
// Privacy rule: the employer already knows who it invited, so it sees totals only. One link per job, no per-person
// tracking, and people who share join the normal review list in the neutral order with names hidden until Interested.
// Fairness rule: taking part is optional, the application continues either way, and there is another way to show skills.
globalThis.TB??={modals:{},actions:{},forms:{}};
JOB_FIELDS.push('invite');
// Demo numbers for the published Northfield job. ids are fixture candidates who came in through the link.
const INVITE_FIXTURE={j1:{opened:9,started:5,emailed:0,ids:['5590','3307']}};
const inviteCode=jobId=>`inv-${jobId}`;
const inviteUrl=jobId=>`${location.origin}${location.pathname}#/invite/${inviteCode(jobId)}`;
const blankInvite=jobId=>cloneJson(INVITE_FIXTURE[jobId]||{opened:0,started:0,emailed:0,ids:[]});
function inviteFor(jobId){
 if(jobId===S.jobId)return S.invite??=blankInvite(jobId);
 const j=S.jobs[jobId];if(!j)return null;return j.invite??=blankInvite(jobId);
}
const ownSharedWith=jobId=>!!(S.cInvite?.shared&&S.cInvite.jobId===jobId&&ownCandidate().n);
const invitedIds=()=>{const listed=new Set(allCandidates().map(c=>c.id));return [...inviteFor(S.jobId).ids,...(ownSharedWith(S.jobId)?['4821']:[])].filter(id=>listed.has(id));};
// The Invited tag on masked profiles appears only once at least INVITED_TAG_MIN people have shared through the invite,
// so a small invited pool can't be used to guess who responded. Totals in the invite dialog are unaffected.
const INVITED_TAG_MIN=5;
const invitedTagIds=()=>{const ids=invitedIds();return ids.length>=INVITED_TAG_MIN?ids:[];};
const invitedCount=j=>(j.invite?.ids||INVITE_FIXTURE[j.id]?.ids||[]).length+(ownSharedWith(j.id)?1:0);
const inviteOpen=j=>!!j&&j.pub&&!j.closed&&S.company.status==='approved';
// A tagged source or referral link (sources.js) opens the same job's invite; an unknown tag doesn't.
function jobForInvite(code){const id=typeof srcJobId==='function'?srcJobId(code):String(code||'').replace(/^inv-/,'');if(typeof srcKnown==='function'&&!srcKnown(code))return null;const j=allJobs().find(x=>x.id===id);return inviteOpen(j)?j:null;}
// The wording comes from the company's invite template (settings.js); its required paragraphs are always added.
const inviteMessage=jobId=>{const j=allJobs().find(x=>x.id===jobId)||S;return composeEmail('invite',{job:j.jobTitle,company:S.company.name,link:inviteUrl(jobId)}).body;};

/* ---------- recruiter ---------- */
function inviteRail(){
 const v=inviteFor(S.jobId),shared=invitedIds().length;
 return `<div class="invite-mini"><strong>Invite your applicants</strong><p class="fine">Send one link to everyone who applied. They choose what to share.</p><p class="invite-funnel"><span><b>${v.opened}</b> opened</span><span><b>${v.started}</b> started</span><span><b>${shared}</b> shared</span></p>${btn('Invite applicants','invite-applicants',{class:'wide',icon:'plus'})}</div>`;
}
TB.actions['invite-applicants']=()=>openModal('invite-applicants');
TB.modals['invite-applicants']=()=>{
 const v=inviteFor(S.jobId),shared=invitedIds().length;
 return dialog('Invite your applicants',`<div class="invite-dialog"><div class="invite-col">
 <p>Send one link to everyone who applied for <strong>${esc(S.jobTitle)}</strong>. They choose what work to share. You read it before you see who they are.</p>
 <div class="invite-stats"><div><b>${v.opened}</b><span>Opened the link</span></div><div><b>${v.started}</b><span>Started</span></div><div><b>${shared}</b><span>Shared work</span></div></div>
 <label class="field"><span>Invite link</span><span class="copy-row"><input class="input" id="invite-link" readonly value="${esc(inviteUrl(S.jobId))}">${btn('Copy link','copy-invite',{class:'small'})}</span></label>
 ${typeof srcLinksBlock==='function'?srcLinksBlock(S.jobId):''}
 <details class="invite-email"><summary>Or email applicants from Truthboard</summary><form id="invite-email-form"><label class="field"><span>Applicant emails</span><textarea class="input" name="emails" rows="3" placeholder="One per line, or paste a column from your ATS"></textarea><small>Truthboard sends the message and keeps a count only. It doesn’t store the list or tell you who responded. In this prototype nothing is sent.</small></label><div id="invite-email-error" class="error" role="alert"></div><button class="btn primary small" type="submit">Send invites</button></form></details>
 </div><div class="invite-col">
 <div class="field"><div class="row between"><label for="invite-msg">Message for your ATS auto-reply or applicant email</label>${btn('Copy message','copy-invite-msg',{class:'small'})}</div><textarea class="input invite-msg" id="invite-msg" rows="10" readonly>${esc(inviteMessage(S.jobId))}</textarea><small>The last paragraph is required: taking part is optional, and there’s another way to show skills.</small></div>
 ${typeof postingNoticeBlock==='function'?postingNoticeBlock(S.jobId):''}
 ${typeof refBlock==='function'?refBlock(S.jobId):''}
 </div></div>
 <p class="callout">${icon('shield')}<span>You’ll see totals, not who responded. People who share join your review list in the usual order, marked Invited, with names hidden until you choose Interested.</span></p>`,
 btn('Preview what applicants see','preview-invite',{class:'ghost'})+btn('Done','close-modal',{class:'primary'}));
};
function copyText(text,done){const fallback=()=>toast('Copy isn’t available here. Select the text and copy it.');try{navigator.clipboard.writeText(text).then(()=>toast(done),fallback);}catch{fallback();}}
TB.actions['copy-invite']=()=>{markInvited(S.jobId);copyText(inviteUrl(S.jobId),'Invite link copied.');};
TB.actions['copy-invite-msg']=()=>{markInvited(S.jobId);copyText(inviteMessage(S.jobId),'Message copied.');};
TB.actions['preview-invite']=()=>{closeModal();go('/invite/'+inviteCode(S.jobId));};
TB.forms['invite-email-form']=(f,fd)=>{
 const emails=[...new Set(String(fd.get('emails')||'').split(/[\s,;]+/).map(x=>x.trim().toLowerCase()).filter(Boolean))];
 const bad=emails.filter(e=>!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
 if(!emails.length)return void($('#invite-email-error').textContent='Paste at least one email address.');
 if(bad.length)return void($('#invite-email-error').textContent=`Check ${bad.length===1?'this address':'these addresses'}: ${bad.slice(0,3).join(', ')}${bad.length>3?'…':''}`);
 inviteFor(S.jobId).emailed+=emails.length;markInvited(S.jobId);
 activity('job',`Emailed the invite for “${S.jobTitle}” to ${plural(emails.length,'applicant')}`);
 closeModal();render();toast(`Invite sent to ${plural(emails.length,'applicant')}. Prototype only: nothing was sent.`);
};

/* ---------- applicant (public) ---------- */
function invitePage(code){
 const j=jobForInvite(code);
 if(!j)return pubPage(`<section class="doc"><p class="eyebrow">INVITATION</p><h1>This invite isn’t active</h1><p>The job may have closed or the link may be mistyped. Your application with the employer isn’t affected.</p><p><a class="btn" href="#/">About Truthboard</a></p></section>`,'docpage');
 const co=esc(S.company.name),job=esc(j.jobTitle);
 const reqs=reqsOf(liveOf(j)).map(d=>`<li>${icon('check')}<span><strong>${esc(d.n)}</strong>${d.desc?`<small>${esc(d.desc)}</small>`:''}</span></li>`).join('');
 return pubPage(`<section class="invite"${TB.brandAttr?.('invite')||''}>
 <div class="invite-hero">${TB.brandLogo?.('invite')||''}<p class="eyebrow">INVITATION FROM ${esc(S.company.name.toUpperCase())}</p><h1>Show the work behind your application</h1><p class="lead">${co} invited applicants for <strong>${job}</strong> (${esc(locationLabel(j.loc,j.city))}) to share work they’ve done. They read the work first and see who you are only if they choose to.</p>${typeof invitePayLine==='function'?invitePayLine(j):''}
 ${typeof refNotice==='function'?refNotice(code):''}
 <div class="row">${btn('Show my work','invite-start',{id:'new',class:'primary lg'})}${btn('I already have a profile','invite-start',{id:'demo',class:'lg'})}</div>
 <p class="fine">Taking part is optional. Your application with ${co} continues either way. <button class="link" data-act="invite-decline">No thanks</button></p>${typeof noticeLine==='function'?noticeLine('candidate'):''}</div>
 <div class="invite-grid">
  <div class="sheet"><h2>How it works</h2><ol class="how"><li>Add links to work you’ve done: a repository, a walkthrough video or a write-up.</li><li>Check the exact excerpts and approve the ones you want to share. Nothing is shared until you do.</li><li>${co} reads your work with your name, photo and links hidden. If they choose Interested, they see who you are, and you’re told.</li></ol></div>
  <div class="sheet"><h2>What they’re looking for</h2><ul class="ticks plain invite-reqs">${reqs}</ul>${typeof aiInviteLine==='function'?aiInviteLine(j):'<p class="fine">Your evidence is assessed against each of these. There’s no overall score, and no one is rejected automatically. A person makes every decision.</p>'}</div>
  <div class="sheet"><h2>You stay in control</h2><ul class="ticks plain"><li>Withdraw any sample at any time.</li><li>See who looked at your work and when.</li><li>Block a company from seeing you at all.</li><li><span>Need another way to show your skills? Reply to ${co}’s email or <a href="#/support">contact support</a>.</span></li></ul></div>
 </div>
 <p class="callout invite-prep">${icon('info')}<span><strong>If they’d like to talk.</strong> Expect questions about the work you shared: what you built yourself, what you decided and why, and what you’d change. There’s nothing to memorise. The questions come from your own work.</span></p></section>`,'landing');
}
TB.actions['invite-decline']=()=>toast(`No problem. Your application with ${S.company.name} continues as usual.`);
TB.actions['invite-start']=(b,kind)=>{
 const j=jobForInvite(R.code);if(!j)return;
 const v=inviteFor(j.id);v.started++;markInvited(j.id);
 // Keep the employer's jobs and company: in this one-browser demo both sides share state.
 if(kind==='new')blankCandidate(S);
 S.cInvite={code:R.code,jobId:j.id,job:j.jobTitle,co:S.company.name,shared:false,at:new Date().toISOString()};if(typeof srcNoteStart==='function')srcNoteStart(S.cInvite);
 S.signedIn=true;S.role='candidate';
 go(kind==='new'?'/onboarding':'/candidate/evidence');
 if(kind!=='new')toast(`${S.company.name} asked to see your work. Choose what to share.`);
};

/* ---------- candidate ---------- */
function inviteBanner(){
 const ci=S.cInvite;if(!ci)return '';
 const j=allJobs().find(x=>x.id===ci.jobId),co=esc(ci.co),job=esc(ci.job);
 if(!inviteOpen(j))return `<div class="invite-banner closed">${icon('lock')}<div><strong>${co}’s invite for ${job} has ended</strong><span>The job closed, so nothing more is shared with it.</span></div>${btn('Dismiss','invite-dismiss',{class:'ghost small'})}</div>`;
 const n=approved().length;
 if(ci.shared)return `<div class="invite-banner ok">${icon('check')}<div><strong>Shared with ${co} for ${job}</strong><span>${plural(n,'approved sample')}. They read your work first. Your name stays hidden unless they choose Interested.</span>${typeof altBannerLine==='function'?altBannerLine(ci):''}</div>${btn('Stop sharing','invite-unshare',{class:'ghost small'})}</div>`;
 const ready=n>0&&prefsReady();
 return `<div class="invite-banner">${icon('briefcase')}<div><strong>${co} asked to see your work for ${job}</strong><span>${ready?`Share your ${plural(n,'approved sample')} with this job when you’re ready.`:!prefsReady()?'Confirm your sharing choices and approve at least one sample first.':'Approve at least one sample first. Only approved samples are shared.'} Optional: your application continues either way.</span>${typeof altBannerLine==='function'?altBannerLine(ci):''}</div>${btn('Share with this job','invite-share',{class:'primary small',disabled:!ready})}</div>`;
}
TB.actions['invite-share']=()=>{const ci=S.cInvite;if(!ci||!approved().length||!prefsReady())return;ci.shared=true;ci.sharedAt=new Date().toISOString();if(typeof srcNoteShare==='function')srcNoteShare(ci,true);activity('invite-share',`Shared your work with ${ci.co} for “${ci.job}”`,{cid:'4821',co:ci.co,job:ci.job});render();toast(`Shared with ${ci.co}. You can stop sharing at any time.`);};
TB.actions['invite-unshare']=()=>{const ci=S.cInvite;if(!ci)return;ci.shared=false;if(typeof srcNoteShare==='function')srcNoteShare(ci,false);activity('invite-share',`Stopped sharing with ${ci.co} for “${ci.job}”`,{cid:'4821',co:ci.co,job:ci.job});render();toast('Stopped sharing with this job.');};
TB.actions['invite-dismiss']=()=>{S.cInvite=null;render();};

// "Opened" counts a visit to the invite page (once per link in this browser); "started" counts pressing start.
// The employer's own preview from the invite dialog doesn't count.
function noteInviteOpen(code){
 const j=jobForInvite(code);if(!j)return;
 if(S.signedIn&&S.role!=='candidate')return;
 S.inviteSeen??={};if(S.inviteSeen[code])return;S.inviteSeen[code]=true;
 inviteFor(j.id).opened++;if(typeof srcNoteOpen==='function')srcNoteOpen(code);
}
