// Authorship proof and interview questions.
// Why: a buyer's first question is "how do I know the candidate did this work?" Channel linking alone can't answer it.
// Candidate side: an optional short explanation per sample (what they did, what they decided) and, for repositories, a
// simulated GitHub commit-authorship signal. Both are shared only after the candidate approves them, and only alongside
// an approved sample. They are context for the reader, not evidence that is scored, and the signal is never called proof.
// Recruiter side: the signal and explanation next to each excerpt, plus "Questions to ask" generated from each excerpt.
// Privacy rule: nothing here carries the account name, the repository link or any other identity before Interested.
globalThis.TB??={modals:{},actions:{},forms:{}};
const EXPLAIN_MAX=600;
const SHAREABLE_SIGNALS=['most','some'];
const SIGNAL_TEXT={
 most:{you:'Most commits in this repo come from your connected account.',them:'Most commits in this repo come from the candidate’s connected GitHub account.'},
 some:{you:'Some commits in this repo come from your connected account. Others came from collaborators.',them:'Some commits in this repo come from the candidate’s connected GitHub account. Others came from collaborators.'},
 none:{you:'None of the commits we read come from your connected account. You can describe your part in the explanation instead.',them:''}};
const SIGNAL_CAVEAT='A signal, not proof. Commits can be shared, squashed or rewritten.';
let explainDraft=null;

// Simulated: the demo repo is mostly the candidate's; other repos get a stable stand-in result.
function signalFor(r){
 if(!r||r.kind!=='Repo'||!S.github?.connected)return null;
 if(r.id==='r2')return 'most';
 return ['most','some','none'][hash32(String(r.url||r.id))%3];
}
// Explanations are read by recruiters before Interested, so they must not carry identity.
function identityIssue(text){
 const t=String(text||'');
 if(/https?:\/\/|www\.|\b[\w-]+\.(?:com|io|dev|org|net|app|co|me)\b/i.test(t))return 'Leave out links. Recruiters see source links only after they choose Interested.';
 if(/[^\s@]+@[^\s@]+\.[^\s@]+/.test(t))return 'Leave out email addresses.';
 if(/(^|[\s(])@[A-Za-z0-9_-]{2,}/.test(t))return 'Leave out usernames and handles.';
 const name=String(S.profile?.name||'').trim(),own=[name,name.split(/\s+/)[0],String(S.li||'').match(/\/in\/([^/?#]+)/)?.[1]||''].filter(w=>w.length>=3);
 if(own.some(w=>new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\b`,'i').test(t)))return 'Use [hidden] instead of your name.';
 return '';
}
function saveExplain(id,{text='',share=false,approve=false}={}){
 const r=S.receipts.find(x=>x.id===id);if(!r)return 'This sample is no longer available.';
 const clean=String(text).trim().slice(0,EXPLAIN_MAX);
 const issue=identityIssue(clean);if(issue)return issue;
 const sig=signalFor(r),signal=share&&SHAREABLE_SIGNALS.includes(sig)?sig:null;
 if(!clean&&!signal){
  if(approve)return 'Write a short explanation or share the authorship signal first.';
  if(r.notes){r.notes=null;activity('explain',`Removed your explanation for “${r.title}”`);}
  return '';
 }
 r.notes={text:clean,signal,state:approve?'approved':'draft',at:new Date().toISOString(),...(signal&&typeof isGitlab==='function'&&isGitlab(r)?{provider:'gitlab'}:{})};
 activity('explain',approve?`Approved your explanation for “${r.title}”`:`Saved a draft explanation for “${r.title}”`);
 return '';
}
// What a recruiter sees. Pure on the notes object, so reveal snapshots keep what was shown at the time.
function notesMarkup(n){
 if(!n||n.state!=='approved')return '';
 const sig=SHAREABLE_SIGNALS.includes(n.signal)?`<p class="wn-signal">${icon('code')}<span><strong>Authorship signal</strong> ${esc(SIGNAL_TEXT[n.signal].them.replace('GitHub',n.provider==='gitlab'?'GitLab':'GitHub'))} <small>${SIGNAL_CAVEAT}</small></span></p>`:'';
 const ex=n.text?`<div class="wn-explain"><p class="wn-label">In the candidate’s words <span>· not assessed</span></p><p>${masked(n.text)}</p></div>`:'';
 return sig||ex?`<div class="work-notes">${sig}${ex}</div>`:'';
}
const workNotes=r=>r?.state==='approved'?notesMarkup(r.notes):'';
// Fixture candidates: illustrative notes on a few items, keyed by item title.
const FIXTURE_NOTES={
 '3307':{'Helpdesk macro generator':{signal:'most',text:'I wrote the retrieval step and the macro prompt. I stopped at drafting macros because agents wanted to edit before sending. [hidden] built the helpdesk connection.'}},
 '1193':{'Invoice-matching assistant':{signal:'some',text:''}},
 '5590':{'My AI workflow':{signal:null,text:'This is my own process. I started checking every answer against the help article after the assistant quoted a refund policy we had retired.'}}};
const fixtureNotes=(cid,x)=>{const n=FIXTURE_NOTES[cid]?.[x.t];return n?notesMarkup({...n,state:'approved'}):'';};

/* ---------- candidate ---------- */
function notesLine(r){
 const n=r.notes;if(!n)return '';
 const shared=n.state==='approved',sig=n.signal?' Includes the authorship signal.':'';
 const text=!shared?'Explanation saved as a draft. Not shared.':r.state==='approved'?`Your explanation is shared with this sample.${sig}`:`Your explanation is approved. It’s shared when you approve this sample.${sig}`;
 return `<p class="notes-line ${shared?'ok':''}">${icon(shared?'check':'edit')}<span>${text}</span></p>`;
}
const notesBtn=r=>!r.text||['pending','blocked'].includes(r.state)?'':btn(r.notes?'Update explanation':'Explain this work','explain',{id:r.id,class:'ghost small'});
const reviewNotesNote=r=>r?.notes?.state==='approved'?`<p class="fine">Your approved explanation${r.notes.signal?' and authorship signal':''} will be shared with it.</p>`:'';
TB.actions.explain=(b,id)=>{explainDraft=null;if(modalState)closeModal();openModal('explain',id);};
TB.modals.explain=(m,r)=>{
 if(!r)return '';
 const n=r.notes||{},draft=explainDraft?.rid===r.id?explainDraft:{text:n.text||'',share:!!n.signal},sig=signalFor(r);
 const auth=r.kind!=='Repo'||(typeof repoSourceOn==='function'&&!repoSourceOn())?'':typeof isGitlab==='function'&&isGitlab(r)?gitlabAuthBlock(r,draft,sig):`<fieldset class="field wn-auth"><legend>Authorship signal <em>(optional)</em></legend>${!S.github?.connected
  ?`<p class="fine">Connect GitHub to show how many commits in this repo come from your account. Recruiters see only the signal, never your account name or the repo link.</p>${btn('Connect GitHub','connect-github',{id:r.id,class:'small',icon:'code'})}`
  :`<p class="wn-signal">${icon('code')}<span>${esc(SIGNAL_TEXT[sig].you)}</span></p>${SHAREABLE_SIGNALS.includes(sig)?`<label class="check-option"><input type="checkbox" id="explain-signal" ${draft.share?'checked':''}> Share this signal with recruiters</label>`:''}<p class="fine">${SIGNAL_CAVEAT} <button type="button" class="link" data-act="disconnect-github" data-id="${esc(r.id)}">Disconnect GitHub</button></p>`}</fieldset>`;
 return dialog('Explain this work',`<div class="rv-meta"><span class="src ${sourceClass(r)}">${sourceIcon(r)}</span><div><strong>${esc(r.title)}</strong><small>${esc(r.host)} · ${esc(r.date)}</small></div></div>${r.text?`<blockquote class="excerpt">${masked(r.text)}</blockquote>`:''}
 <form id="explain-form"><label class="field"><span>What did you do, and what did you decide? <em>(optional)</em></span><textarea id="explain-text" name="explain" rows="4" maxlength="${EXPLAIN_MAX}" placeholder="For example: I wrote the routing rules and chose to send refund questions to a person.">${esc(draft.text)}</textarea><small>Recruiters read this next to the excerpt, only after you approve it. It isn’t scored. Use [hidden] for names, and leave out links, emails and handles.</small></label>${auth}<div id="explain-error" class="error" role="alert"></div></form>`,
 (r.notes?btn('Remove','explain-remove',{id:r.id,class:'ghost'}):cancelBtn)+btn('Save draft','explain-save',{id:r.id})+btn(r.state==='approved'?'Approve and share':'Approve for sharing','explain-share',{id:r.id,class:'primary'}));
};
const readExplain=()=>({text:String($('#explain-text')?.value??''),share:!!$('#explain-signal')?.checked});
function commitExplain(id,o){
 const err=saveExplain(id,o);if(err){const e=$('#explain-error');if(e)e.textContent=err;return;}
 const r=S.receipts.find(x=>x.id===id);explainDraft=null;closeModal();render();
 toast(!r?.notes?'Explanation removed.':!o.approve?'Draft saved. Not shared.':r.state==='approved'?'Shared. Recruiters see it next to the excerpt.':'Approved. It’s shared when you approve this sample.');
}
TB.actions['explain-save']=(b,id)=>commitExplain(id,{...readExplain(),approve:false});
TB.actions['explain-share']=(b,id)=>commitExplain(id,{...readExplain(),approve:true});
TB.actions['explain-remove']=(b,id)=>commitExplain(id,{text:'',share:false,approve:false});
TB.actions['connect-github']=(b,id)=>{
 explainDraft={rid:id,...readExplain(),share:false};
 S.github={connected:true,at:new Date().toISOString()};activity('github','Connected GitHub to check commit authorship');
 if(modalState)paintModal();else render();toast('GitHub connected. Prototype only: the signal is simulated.');
};
TB.actions['disconnect-github']=(b,id)=>{
 explainDraft=modalState?{rid:id,...readExplain(),share:false}:null;S.github=null;
 S.receipts.forEach(r=>{if(r.notes?.signal){r.notes.signal=null;if(!r.notes.text)r.notes=null;}});
 activity('github','Disconnected GitHub. Authorship signals removed');
 if(modalState)paintModal();else render();toast('GitHub disconnected. Authorship signals were removed.');
};

/* ---------- recruiter: questions to ask ---------- */
// Rules stand in for generated questions. They read the excerpt only, quote nothing but figures, and ask about the work.
const QUESTION_RULES=[
 [/classifier|larger model|smaller model|fall ?back|rout(e|ing)/i,'How did you decide which cases go to which model, and what happens when that call is wrong?'],
 [/labell?ed|test set|evaluat|compared|failure/i,'How did you build the test set, and which failure changed your approach the most?'],
 [/\bcompared\b|three models/i,'Why those models, and what made you choose the one you kept?'],
 [/search_|retriev|articles|tool call/i,'What happens when the search step returns the wrong results, and how would you notice?'],
 [/retr(y|ies)|time(s|d)? out/i,'Why that retry and fallback order? What did the logs show when it kicked in?'],
 [/\bperson\b|human|review|signed off|escalat|check/i,'Walk me through one case the review step caught. What did you change afterwards?'],
 [/prompt/i,'How did you test that the prompt change made the difference, and not something else?'],
 [/\blive\b|production|roll(ed)? out|shipped|launch/i,'What broke after it went live, and how did you find out?']];
const QUESTION_FALLBACK=['What was the hardest trade-off in this work, and what did you choose?','What would you do differently if you built this again?'];
function questionsFor(text){
 const t=String(text||'').replace(/\[hidden\]/g,''),pcts=t.match(/\d+(?:\.\d+)?%/g)||[];
 const picks=[];
 if(pcts.length>1)picks.push(`The excerpt reports ${pcts[0]} and ${pcts[1]}. How did you measure that, and what else changed over the same period?`);
 else if(pcts.length)picks.push(`How did you arrive at ${pcts[0]}, and what was it measured against?`);
 for(const [re,q] of QUESTION_RULES)if(re.test(t)&&!picks.includes(q))picks.push(q);
 for(const q of QUESTION_FALLBACK)if(picks.length<2)picks.push(q);
 return ['Which parts of this did you build or decide yourself, and which came from others?',...picks.slice(0,2)];
}
function questionItems(c){
 if(c.id==='4821')return c.rows.filter(r=>r.text).map(r=>({title:r.title,kind:r.kind,qs:questionsFor(r.text)}));
 return (c.groups||[]).flatMap(g=>g.items.filter(x=>!x.bad&&(x.q||x.s)).map(x=>({title:x.t,kind:g.kind,qs:questionsFor(x.q||x.s)})));
}
const questionsText=c=>`Questions to ask · Candidate #${c.id}\n\n`+questionItems(c).map(it=>`${it.title} (${it.kind})\n${it.qs.map((q,i)=>`${i+1}. ${q}`).join('\n')}`).join('\n\n');
function questionsTab(c){
 const items=questionItems(c);
 if(!items.length)return empty('No questions yet.','Questions appear once there’s approved evidence to ask about.');
 return `<div class="q-head"><p class="fine">Suggested from each excerpt. They ask about the work, never the person.</p>${btn('Copy all','copy-questions',{id:c.id,class:'small'})}</div>${items.map(it=>`<section class="q-card"><div class="row between"><h4>${esc(it.title)}</h4>${badge(it.kind)}</div><ol class="q-list">${it.qs.map(q=>`<li>${esc(q)}</li>`).join('')}</ol></section>`).join('')}<p class="fine">Prototype: fixed rules stand in for generated questions.</p>`;
}
TB.actions['copy-questions']=(b,id)=>{const c=candidateById(id);if(c)copyText(questionsText(c),'Questions copied.');};
