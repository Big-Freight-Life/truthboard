// Help and support.
globalThis.TB??={modals:{},actions:{},forms:{}};
const SUPPORT_TOPICS=['Account or sign-in','My evidence or an assessment','Privacy, export or deletion','Report evidence that exposes someone else’s private information','A company or recruiter','Something else'];
const FAQ=[
 ['Who can see my evidence?','Recruiters at approved companies can see only the excerpts you approve for sharing. Your identity stays hidden until a recruiter reveals you for a specific job.'],
 ['What happens when a recruiter reveals me?','The recruiter sees your name and profile link for that job. We record who revealed you and when, and send you a notice. You can block a company from Settings → Companies.'],
 ['How is my work assessed?','Each requirement of a job gets its own 0 to 4 rating with a confidence level and the quote behind it. There is no overall score and nobody is ranked. In states where AI ratings aren’t on yet, recruiters read your evidence by requirement with no rating. <a href="#/how-it-works">Read how assessment works</a>.'],
 ['I think an assessment is wrong.','Open Preview → My scores and request a review on the requirement. You can also request a correction or accommodation from Settings → Your data.'],
 ['How do I delete my account?','Go to Settings → Your data → Delete account. Deleting your account ends recruiter access to your evidence and revokes active reveals.'],
 ['I’m a recruiter and can’t see candidates.','Candidate evidence is available after your company is approved and the job is published and open. Check Admin for your company status and job settings.'],
 ['Someone’s private information is in a work sample.','Use the <a href="#/takedown">report form</a>, or contact support and choose “Report evidence that exposes someone else’s private information.” The team that runs this Truthboard will assess the report and take appropriate action.']];

function supportPage(){
 const mine=S.tickets.map(t=>`<div class="co-row"><div><strong>${esc(t.topic)}</strong><span>${esc(t.ref)} · ${esc(t.at)}</span>${t.replies?.length?`<span>Reply: ${esc(t.replies[0].text)}</span>`:''}</div>${badge(t.status,t.status==='Resolved'?'ok':'live')}</div>`).join('');
 return pubPage(`<article class="doc support"><h1>Help and support</h1><p class="lead">Find answers below or contact the team that runs this Truthboard. They’ll follow up by email. This prototype saves a local demo request; it doesn’t contact support or send email.</p>
 <p class="help-more"><a class="link" href="#/help">Browse the help center</a> for short guides for candidates and employers.</p>
 <div class="faq">${FAQ.map(([q,a])=>`<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
 <h2 id="contact">Contact us</h2>
 <form id="support-form" class="sheet"><label class="field"><span>What’s it about?</span><select name="topic">${SUPPORT_TOPICS.map(t=>`<option>${t}</option>`).join('')}</select></label><label class="field"><span>Contact email</span><input class="input" name="email" type="email" required autocomplete="email" placeholder="you@company.com"></label><label class="field"><span>What happened?</span><textarea class="input" name="message" rows="5" required maxlength="3000" placeholder="Include the page you were on and what you expected."></textarea><small>Please don’t include passwords. For a privacy report, say where the information appears.</small></label><div id="support-error" class="error" role="alert"></div><div class="row end"><button class="btn primary" type="submit">Save demo request</button></div></form>
 ${mine?`<h2>Your messages</h2><div class="sheet"><div class="co-list">${mine}</div></div>`:''}
 </article>`,'docpage');
}
TB.forms['support-form']=(f,fd)=>{
 const message=String(fd.get('message')).trim(),email=String(fd.get('email')).trim();
 if(message.length<10){$('#support-error').textContent='Add a little more detail so we can help.';return;}
 const ref='TB-'+String(Math.floor(10000+Math.random()*89999));
 S.tickets.unshift({ref,topic:String(fd.get('topic')),email,message,at:todayStr(),status:'Received'});
 render();toast(`Message received. Reference ${ref}.`);
 document.getElementById('contact')?.scrollIntoView({block:'start',behavior:'instant'});
};
// Terms of service moved to legal.js with the other legal pages.
