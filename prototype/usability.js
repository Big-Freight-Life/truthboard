// Private usability review of the candidate's portfolio site, against Nielsen Norman Group's 10 usability heuristics.
// Why: a reason for people who design or build interfaces to join. It is a coaching tool, not evidence.
// Input: only the portfolio link on the candidate's profile (Settings > Profile). The candidate supplies nothing else:
// Truthboard visits the site, finds its pages, captures each one and reviews them.
// Rules: the review results are seen only by the candidate. They are never shared, never logged for employers and never
// part of any assessment. One status per heuristic, no overall score, grade or count. "Couldn't tell from these pages" is
// a gap, never a problem, and carries no severity, page or human-review button. Every other finding cites a captured page.
// Reviews are kept per portfolio URL, so a changed link leaves earlier reviews listed under their old URL.
// Prototype: the crawl is simulated. Pages are chosen from the URL by fixed rules and shown as labelled placeholders,
// and the findings come from fixed rules, not from reading the pages.
globalThis.TB??={modals:{},actions:{},forms:{}};

const UX_DEMO_URL='https://jordanexample.design';
const UX_MIN_PAGES=3,UX_MAX_PAGES=8;
const UX_STATUS={good:'Works well',look:'Worth a look',problem:'Problem',gap:'Couldn’t tell from these pages'};
// Nielsen's severity scale.
const UX_SEVERITY=['Not a usability problem','Cosmetic','Minor','Major','Catastrophe'];
const UX_SIM_NOTE='Simulated review. In the real app Truthboard visits your portfolio in a sandboxed browser, captures each page, and Jev reads every page, checked by a second pass.';
const UX_PRIVATE='This review is only visible to you';
// An https link to a site, such as https://name.design or https://example.com/portfolio.
const UX_URL_RE=/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{2,5})?(?:[/?#][^\s<>"']*)?$/i;
const uxValidUrl=u=>typeof u==='string'&&u.length<=200&&UX_URL_RE.test(u.trim());
// One key per site: host in lower case, no www, no trailing slash, no query.
const uxSiteKey=u=>String(u||'').trim().replace(/^https:\/\//i,'').replace(/[?#].*$/,'').replace(/\/+$/,'').replace(/^www\./i,'').replace(/^[^/]+/,h=>h.toLowerCase());
const uxHost=u=>uxSiteKey(u).split('/')[0];

/* ---------- simulated crawl ---------- */
// Page kinds decide which heuristics the pages can show: list (Work, Writing), case (a case study), about,
// form (a contact form), email (contact by email link only) and interactive (a playground or demo).
const UX_CASES=['Clinic booking','Support console','Checkout redesign','Onboarding flow','Design system','Travel planner','Banking app','Recipe finder'];
const UX_EXTRA=[{name:'About',path:'/about',kind:'about'},{name:'Contact',path:'/contact',kind:'contact'},{name:'Resume',path:'/resume',kind:'about'},{name:'Writing',path:'/writing',kind:'list'},{name:'Playground',path:'/playground',kind:'interactive'}];
const UX_NAV_ORDER=['Home','Work','case','Writing','Playground','About','Resume','Contact'];
const uxSlug=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
// Deterministic per site: the same URL always finds the same 3 to 8 pages.
function uxCrawl(url){
 const key=uxSiteKey(url),h=hash32('crawl:'+key);
 const total=UX_MIN_PAGES+h%(UX_MAX_PAGES-UX_MIN_PAGES+1);
 const pages=[{name:'Home',path:'/',kind:'home'}];
 const cases=Math.min(1+(h>>>3)%3,total-2);
 pages.push({name:'Work',path:'/work',kind:'list'});
 const pool=[...UX_CASES].sort((a,b)=>hash32(key+a)-hash32(key+b));
 for(const c of pool.slice(0,cases))pages.push({name:`Case study: ${c}`,path:`/work/${uxSlug(c)}`,kind:'case'});
 const extra=[...UX_EXTRA].sort((a,b)=>hash32(key+a.name)-hash32(key+b.name)).slice(0,total-pages.length);
 for(const p of extra)pages.push(p.kind==='contact'?{...p,kind:(h>>>7)%2?'form':'email'}:{...p});
 const rank=p=>UX_NAV_ORDER.indexOf(p.kind==='case'?'case':p.name);
 return pages.sort((a,b)=>rank(a)-rank(b)).map((p,i)=>({n:i+1,...p}));
}
const uxHas=(pages,...kinds)=>pages.some(p=>kinds.includes(p.kind));

// Per heuristic: which page kinds it prefers to cite, what it needs to be judged at all, and fixed text per status:
// [what was seen, one suggestion]. A gap's second line says what the site doesn't show.
const UX_HEURISTICS=[
 {name:'Visibility of system status',prefer:['form','interactive','list'],needs:p=>uxHas(p,'form','interactive'),text:{
  good:['The page shows where things stand: the current section is marked in the menu and sending the form shows a clear result.','Keep the same status pattern on every page that loads, filters or sends.'],
  look:['Nothing on the page changes while the form sends or the demo loads.','Add a short sending or loading state where a result takes more than a second.'],
  problem:['After the form is sent there is no confirmation, so it is unclear whether the message went through.','Show a clear confirmation after sending, and keep it on the page long enough to read.'],
  gap:['No page sends, saves or loads anything that would show a status.','The site has no contact form, demo or filter on any page, so there was no status to check.']}},
 {name:'Match between the system and the real world',prefer:['home','list','case'],text:{
  good:['Menu labels and headings use everyday words, such as Work, About and Contact.','Keep checking new labels against the words visitors use.'],
  look:['A few headings use internal or project jargon instead of plain words.','Swap the jargon for everyday words, and explain a project term the first time it appears.'],
  problem:['The case study is ordered by the project’s internal phases, not by the story a visitor follows.','Reorder the page as problem, approach, result, and move internal phase names into the text.']}},
 {name:'User control and freedom',prefer:['case','list'],needs:p=>uxHas(p,'list')&&uxHas(p,'case'),text:{
  good:['Each case study has a clear way back to Work and on to the next project.','Keep a Back to work link at the top and bottom of every case study.'],
  look:['The only way back from a case study is the browser’s Back button.','Add a visible Back to work link, and a link to the next case study.'],
  problem:['A case study opens in a layer with no close button, so the only way out is reloading the site.','Give the layer a visible close button and let Escape close it, or make the case study a normal page.'],
  gap:['No page leads deeper into the site and back again.','The site has no Work page with case studies below it, so there was no route back to check.']}},
 {name:'Consistency and standards',prefer:['case','list','about'],text:{
  good:['Menu, headings and spacing follow the same pattern on every page.','Write the patterns down so new pages keep them.'],
  look:['The menu moves or changes style between pages.','Keep the menu in the same place and style on every page.'],
  problem:['The same section has two different names in the menu and on the page.','Pick one name for each section and use it everywhere.']}},
 {name:'Error prevention',prefer:['form'],needs:p=>uxHas(p,'form'),text:{
  good:['The contact form marks required fields up front and checks the email address before sending.','Keep each rule next to the field it applies to.'],
  look:['Required fields in the contact form are flagged only after sending.','Mark required fields up front and check each field as it is filled in.'],
  problem:['The contact form’s Clear button sits next to Send, with the same styling.','Remove Clear, or move it apart and style it differently from Send.'],
  gap:['No page has a form or an action that could go wrong.','The site has no contact form or other input on any page, so there was nothing to check.']}},
 {name:'Recognition rather than recall',prefer:['home','list','case'],text:{
  good:['The menu stays visible and marks the current page, so nothing has to be remembered.','Keep the current page marked as the site grows.'],
  look:['Project cards show only images, so finding a project again means remembering its picture.','Add a short title and one line under each project card.'],
  problem:['The main menu is hidden behind an icon with no label on every page.','Show the main menu items on wide windows, or label the menu icon.']}},
 {name:'Flexibility and efficiency of use',prefer:['case','list'],needs:p=>p.filter(x=>x.kind==='case').length>=2||p.some(x=>x.name==='Writing'),text:{
  good:['Case studies link straight to the next one, so moving through the work takes one step each.','Keep the next-project link, and add a short summary at the top for quick reading.'],
  look:['Moving between case studies always goes back through the Work page.','Add a next and previous link at the end of each case study.'],
  problem:['Long case studies have no summary or section links, so skimming means scrolling the whole page.','Add a short summary at the top and links to each section.'],
  gap:['Too few pages of the same kind to follow a repeated task, such as reading one case study after another.','The site has only one case study and no list of articles, so moving between similar pages couldn’t be checked.']}},
 {name:'Aesthetic and minimalist design',prefer:['home','case'],text:{
  good:['The home page leads with the work and keeps secondary details out of the way.','Keep new content below the work, or on its own page.'],
  look:['Several elements compete for attention at the top of the home page.','Remove or tone down one or two elements above the first project.'],
  problem:['Dense text and many images of equal weight hide the main point of the case study.','Cut the copy to what the story needs and give the result clear emphasis.']}},
 {name:'Help users recognize, diagnose and recover from errors',prefer:['form'],needs:p=>uxHas(p,'form'),text:{
  good:['Sending the form with a missing email shows a plain message next to the field.','Keep each message next to the field it applies to.'],
  look:['The form’s error message names the problem but not how to fix it.','Add one line on what to do next, next to the field in question.'],
  problem:['A failed send shows only a code, with no plain explanation.','Replace the code with a plain sentence about the problem and the fix.'],
  gap:['No page shows an error message, and no form could produce one.','The site has no contact form or other input, so there were no errors to check.']}},
 {name:'Help and documentation',prefer:['form','email','about'],needs:p=>uxHas(p,'form','email','about'),text:{
  good:['The About and Contact pages say plainly how to get in touch and what to expect.','Keep the contact route one click from every page.'],
  look:['The way to get in touch is only in the footer of the About page.','Add Contact to the main menu, or a contact line at the end of each case study.'],
  problem:['The contact page lists an address but no hint of what to include or when to expect a reply.','Add one line on what to include and when a reply usually comes.'],
  gap:['No page explains how to get in touch or what the site covers.','The site has no About or Contact page, so this couldn’t be checked.']}}
];

/* ---------- rules ---------- */
// Fixed rules stand in for the real read: each heuristic's status comes from a stable hash of the site, its pages and
// the round, unless the pages can't show it at all, which is a gap.
function uxFindings(rv){
 const pages=rv.pages,base=JSON.stringify([rv.site,pages.map(p=>p.path),rv.round||0]);
 return UX_HEURISTICS.map((h,i)=>{
  if(h.needs&&!h.needs(pages))return {h:i,status:'gap',sev:null,page:null,seen:h.text.gap[0],tip:h.text.gap[1]};
  const x=hash32(base+':'+i),roll=x%10,status=roll<5?'good':roll<8?'look':'problem';
  const preferred=pages.filter(p=>h.prefer.includes(p.kind)),pick=preferred.length?preferred[(x>>>4)%preferred.length]:pages[(x>>>4)%pages.length];
  const sev=status==='look'?1:status==='problem'?((x>>>8)%9===0?4:2+((x>>>12)%2)):null;
  return {h:i,status,sev,page:pick.n,seen:h.text[status][0],tip:h.text[status][1]};
 });
}
// Builds a review of a portfolio URL. Pure on the given list of earlier reviews, so the demo seed can use it before S exists.
function uxBuild(url,prior,at=new Date().toISOString()){
 if(!uxValidUrl(url))return null;
 const clean=String(url).trim(),site=uxSiteKey(clean),round=prior.filter(r=>r.site===site).length;
 const review={id:'ux'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),at,url:clean,site,pages:uxCrawl(clean),round};
 review.findings=uxFindings(review);
 return review;
}
// Runs a review of the portfolio link on the profile. Nothing else is asked of the candidate.
function uxRun(at){const rv=uxBuild(S.portfolio,S.ux.reviews,at);if(!rv)return null;S.ux.reviews.unshift(rv);return rv;}
const uxReview=id=>S.ux.reviews.find(r=>r.id===id);
// The latest earlier review of the same site, for a before-and-after view.
const uxEarlier=rv=>S.ux.reviews.filter(r=>r.site===rv.site&&r.id!==rv.id&&r.at<rv.at).sort((a,b)=>a.at<b.at?1:-1)[0]||null;

/* ---------- state ---------- */
// Demo: two rounds on the demo portfolio, so the past-reviews list and the before-and-after view have something to show.
function uxSeed(){
 const first=uxBuild(UX_DEMO_URL,[],'2026-10-21T16:00:00Z'),second=uxBuild(UX_DEMO_URL,[first],'2026-11-18T16:00:00Z');
 first.id='ux-demo-1';second.id='ux-demo-2';
 return {reviews:[second,first],open:null,cmp:false,running:false};
}
// Saved state from before the portfolio review (screenshot reviews, no portfolio field) is brought up to date.
function ensureUx(){
 if(!S.ux||!Array.isArray(S.ux.reviews)||S.ux.reviews.some(r=>!Array.isArray(r.pages)))S.ux=uxSeed();
 S.ux.running=false;
 if(typeof S.portfolio!=='string')S.portfolio=S.profile?.name==='Jordan Example'?UX_DEMO_URL:'';
}

/* ---------- check page section ---------- */
const uxDate=at=>new Date(at).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
const uxPage=(rv,n)=>rv.pages.find(p=>p.n===n)||null;
const uxPageName=(rv,n)=>{const p=uxPage(rv,n);return p?`Page ${p.n} · ${p.name}`:'';};
const uxShot=()=>`<span class="ux-shot" aria-hidden="true"><i></i><i></i><i></i></span>`;
function uxThumbs(pages){
 return `<ol class="ux-thumbs" aria-label="Pages captured">${pages.map(p=>`<li class="ux-thumb">${uxShot()}<span class="ux-num">${p.n}</span><small><strong>${esc(p.name)}</strong>${esc(p.path)}</small></li>`).join('')}</ol>`;
}
function uxStatus(f){
 if(f.status==='gap')return `<span class="gap">${UX_STATUS.gap}</span>`;
 const tone=f.status==='good'?'ok':f.status==='look'?'warn':'ux-problem';
 return `${badge(UX_STATUS[f.status],tone)}${f.sev!=null?`<small class="ux-sev">Severity ${f.sev} · ${UX_SEVERITY[f.sev].toLowerCase()}</small>`:''}`;
}
function uxFindingRow(rv,f){
 const h=UX_HEURISTICS[f.h],gap=f.status==='gap',p=!gap&&uxPage(rv,f.page);
 const where=gap?`<p class="ux-where">Not shown on any page of the site</p>`:`<p class="ux-where"><span class="ux-mini" aria-hidden="true"><i></i><i></i></span>${esc(uxPageName(rv,f.page))}<span class="ux-path">${esc(p.path)}</span></p>`;
 return `<li class="ux-row ${gap?'is-gap':''}" data-status="${f.status}"><div class="ux-row-top"><h4>${f.h+1}. ${esc(h.name)}</h4><div class="ux-st">${uxStatus(f)}</div></div>${where}<p>${esc(f.seen)}</p><p class="ux-tip">${icon(gap?'info':'plus')}<span>${gap?esc(f.tip):`<strong>Try:</strong> ${esc(f.tip)}`}</span></p>${['look','problem'].includes(f.status)?`<div class="row">${btn('Ask for a human review','ux-ask',{id:`${rv.id}~${f.h}`,class:'small'})}</div>`:''}</li>`;
}
function uxCompare(rv,before){
 const cell=(r,f)=>`<td><div class="ux-st">${uxStatus(f)}</div>${f.page?`<small class="ux-where">${esc(uxPageName(r,f.page))}</small>`:''}</td>`;
 return `<div class="ux-cmp-wrap"><table class="ux-cmp"><caption class="sr">Each heuristic before and after</caption><thead><tr><th scope="col">Heuristic</th><th scope="col">${esc(uxDate(before.at))}</th><th scope="col">${esc(uxDate(rv.at))}</th></tr></thead><tbody>${rv.findings.map(f=>{const b=before.findings[f.h];return `<tr><th scope="row">${f.h+1}. ${esc(UX_HEURISTICS[f.h].name)}${b.status!==f.status?'<small class="ux-changed">Changed</small>':''}</th>${cell(before,b)}${cell(rv,f)}</tr>`;}).join('')}</tbody></table></div>`;
}
function uxDetail(rv){
 const before=uxEarlier(rv),cmp=!!(S.ux.cmp&&before);
 const acts=(before?btn(cmp?'Show this review':'Compare with earlier','ux-cmp',{id:rv.id,class:'small'}):'')+btn('Delete review','ux-delete',{id:rv.id,class:'ghost small'})+btn('Hide review','ux-close',{class:'ghost small'});
 return `<article class="ux-review" aria-label="Usability review from ${esc(uxDate(rv.at))}"><div class="ux-review-head"><div><h3>${esc(uxHost(rv.url))}</h3><p class="fine">${esc(uxDate(rv.at))} · ${plural(rv.pages.length,'page')} captured</p></div><div class="row">${acts}</div></div>
 <p class="fine ux-sim">${icon('info')}<span>${UX_SIM_NOTE}</span></p>
 ${cmp?uxCompare(rv,before):`${uxThumbs(rv.pages)}<ol class="ux-rows">${rv.findings.map(f=>uxFindingRow(rv,f)).join('')}</ol>`}
 <p class="fine">There’s no overall result. “Couldn’t tell” means the site doesn’t show it, not that something is wrong.</p></article>`;
}
// The portfolio link on the profile, or a way to add one.
function uxSite(){
 if(!uxValidUrl(S.portfolio))return `<div class="ux-site is-empty"><p class="fine">Add your portfolio link to your profile and Truthboard reviews the site for you.</p>${btn('Add portfolio link','ux-add-link',{class:'small',icon:'plus'})}</div>`;
 if(S.ux.running)return `<div class="ux-site" aria-live="polite"><p class="ux-url">${icon('link')}<span>${esc(S.portfolio)}</span></p><p class="fine">Visiting the site and capturing each page…</p></div>`;
 const again=S.ux.reviews.some(r=>r.site===uxSiteKey(S.portfolio));
 return `<div class="ux-site"><p class="ux-url">${icon('link')}<span>${esc(S.portfolio)}</span></p>${btn(again?'Review again':'Run review','ux-run',{class:'primary small'})}</div>`;
}
// Past reviews, grouped by the URL they reviewed. A changed portfolio link leaves earlier reviews under their old URL.
function uxPast(list,open){
 if(!list.length)return '';
 const groups=[];for(const rv of list){let g=groups.find(x=>x.site===rv.site);if(!g)groups.push(g={site:rv.site,url:rv.url,items:[]});g.items.push(rv);}
 const cur=uxValidUrl(S.portfolio)?uxSiteKey(S.portfolio):'';
 return `<h3 class="ux-sub">Past reviews</h3>${groups.map(g=>`<div class="ux-group"><p class="ux-group-url">${esc(g.url)}${g.site===cur?'':' <small>Earlier portfolio link</small>'}</p><ul class="ux-past">${g.items.map(rv=>`<li class="${open&&open.id===rv.id?'is-open':''}"><div><strong>${esc(uxDate(rv.at))}</strong><small>${plural(rv.pages.length,'page')} captured</small></div><div class="row">${btn('Open','ux-open',{id:rv.id,class:'small',disabled:open&&open.id===rv.id})}${btn('Delete','ux-delete',{id:rv.id,class:'ghost small'})}</div></li>`).join('')}</ul></div>`).join('')}`;
}
function uxSection(){
 const list=[...S.ux.reviews].sort((a,b)=>a.at<b.at?1:-1),open=S.ux.open&&uxReview(S.ux.open);
 return `<section class="ux" id="usability" aria-labelledby="ux-title"><div class="ux-head"><div><h2 id="ux-title">Usability review</h2><p class="ux-private">${icon('lock')}<span>${UX_PRIVATE}. It isn’t shared and isn’t part of any assessment.</span></p></div></div>
 <p class="ux-lede">Truthboard reviews the portfolio on your profile against Nielsen Norman Group’s 10 usability heuristics.</p>
 ${uxSite()}${open?uxDetail(open):''}${uxPast(list,open)}</section>`;
}

/* ---------- run, open, compare, delete, ask ---------- */
TB.actions['ux-add-link']=()=>{if(modalState)closeModal();go('/candidate/settings/profile');};
// Simulates the visit: a short wait, then the review appears.
const UX_VISIT_MS=900;
TB.actions['ux-run']=()=>{
 if(!uxValidUrl(S.portfolio)||S.ux.running)return;
 S.ux.running=true;render();
 setTimeout(()=>{S.ux.running=false;const rv=uxRun();if(!rv){render();return;}S.ux.open=rv.id;S.ux.cmp=false;render();toast(`Review ready. ${UX_PRIVATE}.`);},UX_VISIT_MS);
};
TB.actions['ux-open']=(b,id)=>{if(!uxReview(id))return;S.ux.open=id;S.ux.cmp=false;render();};
TB.actions['ux-close']=()=>{S.ux.open=null;S.ux.cmp=false;render();};
TB.actions['ux-cmp']=(b,id)=>{const rv=uxReview(id);if(!rv||!uxEarlier(rv))return;S.ux.open=id;S.ux.cmp=!S.ux.cmp;render();};
function uxDelete(id){
 const i=S.ux.reviews.findIndex(r=>r.id===id);if(i<0)return false;
 const [gone]=S.ux.reviews.splice(i,1),wasOpen=S.ux.open===id;
 if(wasOpen){S.ux.open=null;S.ux.cmp=false;}
 undoFn=()=>{if(!uxReview(gone.id))S.ux.reviews.splice(Math.min(i,S.ux.reviews.length),0,gone);if(wasOpen)S.ux.open=gone.id;render();toast('Review restored.');};
 return true;
}
TB.actions['ux-delete']=(b,id)=>{if(!uxDelete(id))return;render();toast('Review deleted.',{label:'Undo',act:'undo'});};
// Reuses the review-request flow. The request names the heuristic and the page; it doesn't copy the finding text.
TB.actions['ux-ask']=(b,id)=>{const [rid,h]=String(id||'').split('~'),rv=uxReview(rid),f=rv?.findings[Number(h)];if(!f||!['look','problem'].includes(f.status))return;if(modalState)closeModal();openModal('ux-ask',id);};
TB.modals['ux-ask']=m=>{
 const [rid,h]=String(m.id||'').split('~'),rv=uxReview(rid),f=rv?.findings[Number(h)];if(!f||!['look','problem'].includes(f.status))return '';
 const name=UX_HEURISTICS[f.h].name,about=`Usability review · ${name}`,page=uxPage(rv,f.page);
 return dialog('Ask for a human review',`<p class="fine">A person on our review team looks at this finding and the page it cites, and follows up with you. It stays private.</p><form id="request-form"><input type="hidden" name="type" value="review"><input type="hidden" name="about" value="${esc(about)}"><div class="rv-meta"><div><strong>${esc(name)}</strong><small>${esc(uxPageName(rv,f.page))} · ${esc(UX_STATUS[f.status])}</small></div></div><label class="field"><span>Details</span><textarea name="detail" rows="4" maxlength="2000" required>${esc(`Please have a person check the “${name}” finding on the ${page.name} page (${page.path}) of my usability review from ${uxDate(rv.at)}.`)}</textarea></label><div id="request-error" class="error" role="alert"></div><div class="dialog-foot">${cancelBtn}<button class="btn primary" type="submit">Send request</button></div></form>`);
};
