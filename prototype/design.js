// Living design system page (#/design): every token and core component, rendered with the real styles.
// Tokens live in tokens.css and follow Fluent 2's structure; the written spec is docs/design-system.md.
globalThis.TB??={modals:{},actions:{},forms:{}};
const DS_ACTION=[['colorActionBackground','#0071E3','Primary button'],['colorActionBackgroundHover','#0077ED','Primary hover'],['colorActionBackgroundPressed','#006EDB','Primary pressed'],['colorToggleOn','#248A3D','Toggle on'],['colorBrandBackground','#0F3B31','Brand: logo, selection']];
const DS_SPACING=[20,40,60,80,100,120,160,200,240,280,320,360,400,480,520,560];
const DS_RADIUS=[['small','2px','Small badges'],['medium','4px','Buttons, inputs, menus items, callouts'],['large','8px','Cards, panels, toasts'],['xlarge','12px','Dialogs, popovers'],['circular','9999px','Avatars, pills']];
const DS_SHADOW=[['shadow2','Subtle lift'],['shadow4','Cards without a border'],['shadow8','Raised controls'],['shadow16','Popovers, menus, toasts'],['shadow28','Side panels, sheets'],['shadow64','Dialogs']];
const DS_TYPE=[['Caption 1','200','200','regular'],['Caption 1 Strong','200','200','semibold'],['Body 1','300','300','regular'],['Body 1 Strong','300','300','semibold'],['Subtitle 2','400','400','semibold'],['Subtitle 1','500','500','semibold'],['Title 3','600','600','semibold'],['Title 2','700','700','semibold'],['Title 1','800','800','semibold'],['Large Title','900','900','semibold']];
const DS_ALIAS=[
 ['Neutral foreground',['colorNeutralForeground1','colorNeutralForeground2','colorNeutralForeground3','colorNeutralForegroundDisabled']],
 ['Neutral background',['colorNeutralBackground1','colorNeutralBackground2','colorNeutralBackground3','colorNeutralBackground4']],
 ['Neutral stroke',['colorNeutralStroke1','colorNeutralStroke2','colorNeutralStrokeAccessible']],
 ['Brand',['colorBrandBackground','colorBrandBackgroundHover','colorBrandBackgroundPressed','colorBrandBackground2','colorBrandStroke2']],
 ['Status',['colorStatusSuccessBackground1','colorStatusSuccessForeground1','colorStatusWarningBackground1','colorStatusWarningForeground1','colorStatusDangerBackground1','colorStatusDangerForeground1','colorStatusInfoBackground1','colorStatusInfoForeground1']]
];
const dsSection=(id,title,body,note='')=>`<section class="ds-sec" id="ds-${id}"><div class="ds-sec-head"><h2>${title}</h2>${note?`<p>${note}</p>`:''}</div>${body}</section>`;
const swatch=(token,label=token)=>`<div class="ds-sw"><span class="ds-chip" style="background:var(--${token})"></span><code>${esc(label)}</code></div>`;
function designPage(){
 const brand=Array.from({length:16},(_,i)=>(i+1)*10);
 const nav=[['principles','Principles'],['color','Color'],['type','Type'],['spacing','Spacing'],['shape','Shape'],['elevation','Elevation'],['components','Components']];
 return pubPage(`<div class="ds">
 <header class="ds-hero"><p class="eyebrow">DESIGN SYSTEM</p><h1>Truthboard design system</h1><p class="lead">Fluent 2’s structure with Truthboard’s look: a 4px spacing ramp, a type ramp, named color tokens, four radii and six shadows. Components use alias tokens, never raw values. Tokens are in <code>prototype/tokens.css</code>; the written spec is <code>docs/design-system.md</code>.</p><nav class="ds-nav" aria-label="Sections">${nav.map(([id,l])=>`<a href="#/design" data-act="ds-jump" data-id="${id}">${l}</a>`).join('')}</nav></header>
 ${dsSection('principles','Principles',`<ul class="ds-principles"><li><strong>Evidence first.</strong> The candidate’s work is the loudest thing on the page. Serif (Newsreader) is used only for their actual words.</li><li><strong>Calm, not loud.</strong> Brand green is for primary actions and selection, not large surfaces. Status colors always come with words or an icon.</li><li><strong>Space groups things.</strong> Use the spacing ramp to separate sections before reaching for lines or boxes.</li><li><strong>No score theatre.</strong> No combined numbers, rankings, gauges or winner styling. Gaps look like gaps, never like low scores.</li><li><strong>One way to do a thing.</strong> One button style per role, one card radius, one dialog shape.</li></ul>`)}
 ${dsSection('color','Color',`<h3 class="ds-h3">Action colors <span>buttons and toggles</span></h3><div class="ds-sws">${DS_ACTION.map(([t,hex,use])=>`<div class="ds-sw"><span class="ds-chip" style="background:var(--${t})"></span><code>${hex}</code><span class="fine">${use}</span></div>`).join('')}</div><h3 class="ds-h3">Brand ramp <span>from Truthboard green, 80 is the brand</span></h3><div class="ds-ramp">${brand.map(n=>`<div class="ds-step" style="background:var(--brand-${n});color:${n<=90?'#fff':'var(--ink)'}"><b>${n}</b></div>`).join('')}</div>${DS_ALIAS.map(([g,ts])=>`<h3 class="ds-h3">${g}</h3><div class="ds-sws">${ts.map(t=>swatch(t)).join('')}</div>`).join('')}`,'Global tokens hold raw values. Alias tokens say what a value is for; components only use aliases.')}
 ${dsSection('type','Type',`<div class="ds-type">${DS_TYPE.map(([n,s,l,w])=>`<div class="ds-type-row"><span class="ds-type-meta"><strong>${n}</strong><code>${getSize(s)}/${getLine(l)} · ${w}</code></span><span style="font-size:var(--font-size-${s});line-height:var(--line-height-${l});font-weight:var(--font-weight-${w})">Read the work first</span></div>`).join('')}<div class="ds-type-row"><span class="ds-type-meta"><strong>Candidate’s work</strong><code>Newsreader · 17/28</code></span><span style="font-family:var(--font-family-work);font-size:17px;line-height:28px">I send every ticket through a small classifier first.</span></div></div>`,'Hanken Grotesk for everything the product says. Sentence case. Page titles use Title 2; section titles Subtitle 1 or 2; body text Body 1.')}
 ${dsSection('spacing','Spacing',`<div class="ds-space">${DS_SPACING.map(n=>`<div class="ds-space-row"><code>size-${n}</code><span class="ds-bar" style="width:var(--size-${n})"></span><span class="fine">${n/10}px</span></div>`).join('')}</div>`,'Base unit 4px; 2, 6 and 10 exist for aligning icons. Card padding is size-240, the gap below page content is size-240, gaps between cards size-160.')}
 ${dsSection('shape','Shape',`<div class="ds-shapes">${DS_RADIUS.map(([k,v,use])=>`<div class="ds-shape"><span class="ds-box" style="border-radius:var(--radius-${k})"></span><strong>${k}</strong><code>${v}</code><span class="fine">${use}</span></div>`).join('')}</div><p class="fine">Stroke: thin 1px (borders), thick 2px (focus, input underline on focus), thicker 3px (selected tab and nav indicators).</p>`,'Controls are 4px, surfaces 8px, floating layers 12px.')}
 ${dsSection('elevation','Elevation',`<div class="ds-shadows">${DS_SHADOW.map(([k,use])=>`<div class="ds-shadow" style="box-shadow:var(--${k})"><strong>${k}</strong><span class="fine">${use}</span></div>`).join('')}</div>`,'Cards sit flat with a 1px border. Shadows are for things that float above the page.')}
 ${dsSection('components','Components',`
  <h3 class="ds-h3">Buttons <span>small 24 · medium 32 · large 40</span></h3>
  <div class="ds-demo row">${btn('Primary','ds-noop',{class:'primary'})}${btn('Secondary','ds-noop')}${btn('Subtle','ds-noop',{class:'ghost'})}${btn('With icon','ds-noop',{icon:'plus'})}${btn('Disabled','ds-noop',{disabled:true})}</div>
  <div class="ds-demo row">${btn('Small','ds-noop',{class:'small'})}${btn('Small primary','ds-noop',{class:'small primary'})}${btn('Large primary','ds-noop',{class:'lg primary'})}${btn('Large','ds-noop',{class:'lg'})}</div>
  <h3 class="ds-h3">Inputs <span>32 high, accessible bottom stroke, brand underline on focus</span></h3>
  <div class="ds-demo ds-inputs"><label class="field"><span>Job title</span><input class="input" placeholder="e.g. Support Automation Engineer"></label><label class="field"><span>Location</span><select><option>Texas</option><option>California</option></select></label><label class="search">${icon('search')}<input placeholder="Find an ID" aria-label="Find an ID"></label></div>
  <h3 class="ds-h3">Badges and status</h3>
  <div class="ds-demo row">${badge('Published','ok')}${badge('Needs your review','warn')}${badge('Being re-evaluated','live')}${badge('Draft')}${badge('Core','ok','lock')}</div>
  <h3 class="ds-h3">Callouts</h3>
  <div class="ds-demo"><p class="callout">${icon('info')}<span>Neutral information, one line where it can be.</span></p><p class="callout ok">${icon('check')}<span>Success: the job is published.</span></p><p class="callout warn">${icon('info')}<span>Warning: compare is full. Remove one to add another.</span></p></div>
  <h3 class="ds-h3">Tabs</h3>
  <div class="ds-demo"><div class="tabs line" role="group" aria-label="Example tabs"><button class="active" aria-pressed="true">Overview</button><button aria-pressed="false">Requirements</button><button aria-pressed="false">Evidence <i>3</i></button></div><div class="tabs" role="group" aria-label="Example filters"><button class="active" aria-pressed="true">All <i>4</i></button><button aria-pressed="false">Needs review <i>1</i></button><button aria-pressed="false">Shared <i>2</i></button></div></div>
  <h3 class="ds-h3">Card</h3>
  <div class="ds-demo"><div class="sheet"><h2>Section title</h2><p class="fine">Cards are white, 1px border, radius 8, padding 24. No shadow.</p></div></div>
 `,'Use these as they are. If a screen needs something new, add it here first.')}
 </div>`,'ds-page');
}
const getSize=s=>({100:10,200:12,300:14,400:16,500:20,600:24,700:28,800:32,900:40,1000:68})[s];
const getLine=s=>({100:14,200:16,300:20,400:22,500:26,600:32,700:36,800:40,900:52,1000:92})[s];
TB.actions['ds-noop']=()=>{};
TB.actions['ds-jump']=(b,id)=>{document.getElementById('ds-'+id)?.scrollIntoView({behavior:'smooth',block:'start'});};
