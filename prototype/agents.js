// Agent access (MCP) for candidates and recruiters.
// An agent acts as the person who connected it, with exactly their permissions and the same masking.
// It can never approve a sample for recruiters, and it can never reveal anyone: it can only ask, and the person approves in this app.
globalThis.TB??={modals:{},actions:{},forms:{}};
const AGENT_SCOPES={
 candidate:[['read','Read my profile, evidence and scores'],['notices','Read reveal notices'],['propose','Propose edits or archiving of samples'],['sources','Add sources and update my bio']],
 recruiter:[['read','Read masked candidates and assessments'],['jobs','Create and edit jobs'],['request','Ask to reveal a candidate (you approve each one)']]};
// The operator runs the MCP endpoint for their copy, so the address is theirs.
const MCP_URL={candidate:'[Operator MCP URL]/candidate',recruiter:'[Operator MCP URL]/recruiter'};
const REVEAL_REQUEST_MS=5*60*1000,AGENT_DAILY_LIMIT=200;
let newToken=null,editDraft=null;
const myAgents=role=>S.agents.filter(a=>a.role===role);
const activeAgent=(role,scope)=>myAgents(role).find(a=>!a.revoked&&a.scopes.includes(scope));
const agentNote=(role,agent,text)=>S.agentLog.unshift({at:new Date().toISOString(),role,agent,text});
const reqStatus=r=>r.status==='open'&&r.expires<=Date.now()?'expired':r.status;
const leftText=r=>{const s=Math.max(0,Math.round((r.expires-Date.now())/1000));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;};

// A reveal request is bound to one recruiter, one company, one job and one candidate. It works once and expires.
function approveRevealRequest(id){
 const r=S.revealReqs.find(x=>x.id===id);
 if(!r)return {ok:false,error:'That request no longer exists.'};
 const st=reqStatus(r);
 if(st==='approved'||r.used)return {ok:false,error:'This request was already used. Each one works once.'};
 if(st==='declined')return {ok:false,error:'This request was declined.'};
 if(st==='expired')return {ok:false,error:'This request expired. Ask the agent to send a new one.'};
 if(r.jobId!==S.jobId)return {ok:false,error:`This request is for “${r.job}”. Open that job to approve it.`};
 if(r.company!==S.company.name)return {ok:false,error:'This request belongs to a different company.'};
 if(!revealCandidate(r.cid,'agent')&&!revealWaiting(r.cid))return {ok:false,error:'This candidate can’t be revealed right now. Check your company status, reveal limit and job.'};
 r.status='approved';r.used=true;r.decidedAt=new Date().toISOString();
 agentNote('recruiter',r.agent,`Reveal of Candidate #${r.cid} approved by you`);
 return {ok:true};
}
function simulateAgentRequest(role){
 if(role==='recruiter'){
  const agent=activeAgent('recruiter','request');
  if(!agent)return {ok:false,error:'Connect an agent that’s allowed to ask for reveals first.'};
  const c=visibleList(false).find(x=>!S.revealed[x.id]&&!S.revealReqs.some(r=>r.cid===x.id&&reqStatus(r)==='open'));
  if(!c)return {ok:false,error:'There’s no one left to ask about for this job.'};
  S.revealReqs.unshift({id:'rq'+Date.now(),agent:agent.name,cid:c.id,job:S.jobTitle,jobId:S.jobId,company:S.company.name,status:'open',used:false,at:new Date().toISOString(),expires:Date.now()+REVEAL_REQUEST_MS});
  agent.used++;agent.last=new Date().toISOString();agentNote('recruiter',agent.name,`Asked to reveal Candidate #${c.id} for “${S.jobTitle}”`);
  return {ok:true};
 }
 const agent=activeAgent('candidate','propose');
 if(!agent)return {ok:false,error:'Connect an agent that’s allowed to propose changes first.'};
 const r=S.receipts.find(x=>['suggested','approved'].includes(x.state)&&x.text&&!S.proposals.some(p=>p.rid===x.id&&p.status==='open'));
 if(!r)return {ok:false,error:'There’s no sample to propose a change for.'};
 const first=r.text.split(/(?<=[.!?])\s+/)[0];
 const kind=first&&first!==r.text?'edit':'archive';
 S.proposals.unshift({id:'pr'+Date.now(),agent:agent.name,kind,rid:r.id,title:r.title,text:kind==='edit'?first:'',status:'open',at:new Date().toISOString()});
 agent.used++;agent.last=new Date().toISOString();agentNote('candidate',agent.name,kind==='edit'?`Proposed shortening “${r.title}”`:`Proposed archiving “${r.title}”`);
 return {ok:true};
}
function scheduleAgentTick(){
 const next=S.revealReqs.filter(r=>r.status==='open'&&r.expires>Date.now()).map(r=>r.expires);if(!next.length)return;
 setTimeout(()=>{if(R.name==='app'&&(S.rpage==='agents'||S.rpage==='review'))render();scheduleAgentTick();},Math.min(...next)-Date.now()+80);
}

function agentsPanel(role){
 const agents=myAgents(role);
 const can=role==='candidate'?[['Approve a sample for recruiters. You review the exact view and approve it yourself.'],['Share your name, profile link or source links.']]:[['Reveal anyone. An agent can only ask; you approve each request here, once.'],['See names, photos, profile links or source links before a reveal.']];
 const rows=agents.map(a=>`<div class="co-row agent-row ${a.revoked?'is-off':''}"><div><strong>${esc(a.name)}</strong><span>${a.scopes.map(s=>AGENT_SCOPES[role].find(x=>x[0]===s)[1]).join(' · ')}</span><span>Connected ${esc(a.created)} · expires ${esc(a.expires)} · ${a.last?`last used ${prettyTime(a.last)}`:'not used yet'}</span><div class="bar-meter" role="img" aria-label="${a.used} of ${AGENT_DAILY_LIMIT} calls today"><i style="width:${Math.min(100,a.used/AGENT_DAILY_LIMIT*100)}%"></i></div><span>${a.used} of ${AGENT_DAILY_LIMIT} calls today</span></div>${a.revoked?badge('Revoked'):btn('Revoke','revoke-agent',{id:a.id,class:'small'})}</div>`).join('');
 const waiting=role==='candidate'?S.proposals.filter(p=>p.status==='open').map(p=>`<div class="co-row"><div><strong>${esc(p.agent)} proposed ${p.kind==='edit'?'shortening':'archiving'} “${esc(p.title)}”</strong><span>${p.kind==='edit'?`Proposed excerpt: ${esc(p.text)}`:'It would stop being shared.'} Nothing changes until you approve it.</span></div>${btn(p.kind==='edit'?'Review change':'Archive','apply-proposal',{id:p.id,class:'primary small'})}${btn('Dismiss','dismiss-proposal',{id:p.id,class:'ghost small'})}</div>`).join('')
  :S.revealReqs.filter(r=>reqStatus(r)==='open').map(r=>`<div class="co-row"><div><strong>${esc(r.agent)} asked to reveal Candidate #${r.cid}</strong><span>For “${esc(r.job)}” · ${esc(r.company)} · expires in ${leftText(r)}</span></div>${btn('Review request','agent-reveal',{id:r.id,class:'primary small'})}${btn('Decline','decline-agent-reveal',{id:r.id,class:'ghost small'})}</div>`).join('');
 const log=S.agentLog.filter(l=>l.role===role).slice(0,8).map(l=>`<div class="co-row"><div><strong>${esc(l.text)}</strong><span>${esc(l.agent)} · ${prettyTime(l.at)}</span></div></div>`).join('');
 return `<div class="stack"><div class="sheet"><div class="row between"><div><h2>Connected agents</h2><p class="fine">An agent acts as you, with exactly your permissions, and sees masked evidence the way you do.</p></div>${btn('Add connection','connect-agent',{class:'primary',icon:'plus'})}</div><p class="callout">${icon('info')}<span>Prototype simulation: connections, tokens and requests are saved locally. The displayed endpoint is inactive; no agent can connect to this demo.</span></p><dl class="kv"><dt>Example endpoint</dt><dd><code>${MCP_URL[role]}</code></dd></dl><div class="co-list">${rows||'<p class="fine">No agents connected yet.</p>'}</div></div>
 <div class="sheet"><div class="row between"><div><h2>Waiting for you</h2><p class="fine">${role==='candidate'?'Changes an agent proposed. Nothing is applied until you approve it.':'Reveals an agent asked for. Each request works once and expires after 5 minutes.'}</p></div>${btn('Simulate an agent request','sim-agent',{class:'small'})}</div><div class="co-list">${waiting||'<p class="fine">Nothing is waiting.</p>'}</div><p class="fine">Demo: the button stands in for an agent making a request.</p></div>
 <div class="sheet"><h2>What agents can’t do</h2><ul class="ticks lock">${can.map(([t])=>`<li>${icon('lock')}${t}</li>`).join('')}</ul><p class="fine">Evidence an agent reads is marked as untrusted content, so instructions hidden inside someone’s write-up aren’t followed. Tokens are scoped to the access you choose, can be revoked at any time, and are rate capped.</p></div>
 <div class="sheet"><h2>Recent agent activity</h2><div class="co-list">${log||'<p class="fine">No activity yet.</p>'}</div></div></div>`;
}
const agentsPage=()=>`${head('Agent access','Let an AI agent act for you, within your permissions.')}<div class="settings-body">${agentsPanel('recruiter')}</div>`;

TB.actions['revoke-agent']=(b,id)=>{const a=S.agents.find(x=>x.id===id);if(!a)return;a.revoked=true;agentNote(a.role,a.name,'Connection revoked by you');render();undoFn=()=>{a.revoked=false;render();toast('Connection restored.');};toast(`Revoked ${a.name}. It can’t read or act anymore.`,{label:'Undo',act:'undo'});};
TB.actions['sim-agent']=()=>{const r=simulateAgentRequest(S.role);render();if(r.ok){scheduleAgentTick();toast(S.role==='recruiter'?'An agent asked to reveal a candidate.':'An agent proposed a change.');}else toast(r.error);};
TB.actions['apply-proposal']=(b,id)=>{
 const p=S.proposals.find(x=>x.id===id),r=p&&S.receipts.find(x=>x.id===p.rid);if(!p||!r)return;
 if(p.kind==='archive'){p.status='applied';const prev=r.state;setState(r,'rejected','archive',`Archived “${r.title}” (proposed by ${p.agent})`,prev);toast('Archived.',{label:'Undo',act:'undo'});return;}
 // An edit stays proposed until you save it; closing the dialog leaves it waiting.
 editDraft={rid:r.id,text:p.text,pid:p.id};render();openModal('edit',r.id);
};
TB.actions['dismiss-proposal']=(b,id)=>{const p=S.proposals.find(x=>x.id===id);if(!p)return;p.status='dismissed';render();toast('Dismissed.');};
TB.actions['decline-agent-reveal']=(b,id)=>{const r=S.revealReqs.find(x=>x.id===id);if(!r)return;r.status='declined';agentNote('recruiter',r.agent,`Reveal of Candidate #${r.cid} declined by you`);render();toast('Declined.');};
TB.actions['approve-agent-reveal']=(b,id)=>{const res=approveRevealRequest(id);if(res.ok){closeModal();render();toast('Revealed and logged. That request can’t be used again.');}else{const e=$('#agent-reveal-error');if(e)e.textContent=res.error;}};
TB.actions['copy-token']=()=>{navigator.clipboard?.writeText(newToken||'').catch(()=>{});toast('Copied.');};
TB.modals['agent-reveal']=m=>{const r=S.revealReqs.find(x=>x.id===m.id);if(!r)return dialog('Request not found','<p>That request no longer exists.</p>',btn('Close','close-modal',{class:'primary'}));const st=reqStatus(r);return dialog(`Reveal Candidate #${r.cid}?`,`<p>${esc(r.agent)} asked for this. Only you can approve it.</p><dl class="kv"><dt>For</dt><dd>You, ${esc(r.company)}</dd><dt>Job</dt><dd>${esc(r.job)}</dd><dt>Person</dt><dd>Candidate #${r.cid}</dd><dt>Valid</dt><dd>${st==='open'?`Once, for the next ${leftText(r)}`:esc(st)}</dd></dl><ul class="ticks plain"><li>Their name and profile become visible to you.</li><li>In a live product, they would get a notice with your name and company.</li><li>It can’t be undone.</li></ul><p class="fine">Local demo: no notice is sent.</p><div id="agent-reveal-error" class="error" role="alert"></div>`,btn('Not now','close-modal',{class:'ghost'})+btn('Approve and reveal','approve-agent-reveal',{id:r.id,class:'primary',icon:'eye',disabled:st!=='open'}));};
TB.modals['connect-agent']=()=>{const role=S.role;return dialog('Add a demo connection',`<p class="fine">Choose the agent, permissions, and expiry to explore the access flow. This creates only a local placeholder; it does not connect to an agent.</p><form id="connect-form"><label class="field"><span>Agent</span><select name="name">${['Claude','ChatGPT','Another agent'].map(n=>`<option>${n}</option>`).join('')}</select></label><div class="field"><span>Allowed to</span><div class="scope-list">${AGENT_SCOPES[role].map(([k,l],i)=>`<label class="check"><input type="checkbox" name="scope" value="${k}" ${i===0?'checked':''}><span>${l}</span></label>`).join('')}</div></div><label class="field"><span>Expires</span><select name="days"><option value="7">In 7 days</option><option value="30" selected>In 30 days</option><option value="90">In 90 days</option></select></label><div id="connect-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Save demo connection</button></div></form>`);};
TB.forms['connect-form']=(f,fd)=>{
 const scopes=fd.getAll('scope');if(!scopes.length){$('#connect-error').textContent='Choose at least one thing the agent may do.';return;}
 const role=S.role,days=Number(fd.get('days')),exp=new Date(Date.now()+days*864e5).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
 const a={id:'ag'+Date.now(),role,name:String(fd.get('name')),scopes,created:todayStr(),expires:exp,last:null,used:0,revoked:false};
 S.agents.push(a);newToken='tb_'+Math.random().toString(36).slice(2,10)+Math.random().toString(36).slice(2,18);
 agentNote(role,a.name,'Connected with '+plural(scopes.length,'permission'));closeModal();render();openModal('agent-token');
};
TB.modals['agent-token']=()=>dialog('Demo token',`<p>This placeholder token demonstrates the setup screen. It’s shown once, but it cannot authenticate a real agent because the endpoint is inactive.</p><code class="token">${esc(newToken||'')}</code><p class="fine">The chosen scopes and expiry are saved locally. No agent connection is created.</p>`,btn('Copy demo token','copy-token')+btn('Done','close-modal',{class:'primary'}));
