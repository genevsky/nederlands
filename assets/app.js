/* Nederlands A2 → B2 — learning app.
   Routes: #/ home · #/m/m01 module · #/review daily review · #/words word bank · #/progress · #/sync
   State (localStorage 'nl:state', synced by sync.js):
     mods[id]   {ts, step, done, ms, sc:{words:[ok,n],read,listen,dict,gram}}
     srs[nl]    {ts, nl, en, ex, cz, au, b(box), due(day), n, w, mod}
     errs[id]   {ts, it(item snapshot), sk(skill), mod, n(times wrong), ok(correct streak), due, res(resolved), cb(check-back stage 1–2, 3 = done)}
     gram[id]   {ts, b(box), due, n, w(times wrong), seen[item ids, latest last], miss{item id: times wrong}}  grammar topic of a finished session
     writing[id]{ts, task, text, words}
     days[day]  seconds practised */
(function(){
'use strict';
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const shuffle=a=>{a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
let AHEAD=false;const SEEN=new Set();/* review: practising ahead of schedule (see stillDue) */
const DAYMS=864e5,today=()=>Math.floor((Date.now()-new Date().getTimezoneOffset()*6e4)/DAYMS);
const dayDate=d=>new Date(d*DAYMS);/* midnight UTC: read it with getUTC… only */
const locDay=d=>{const t=dayDate(d);return new Date(t.getUTCFullYear(),t.getUTCMonth(),t.getUTCDate())};/* for fmt(): right in every time zone */
const VER=window.NL_VER||'1';
const view=$('#view');
const C=window.CURRICULUM,CO=window.COURSE;
const READY=new Set(window.NL_READY||[]);
const mid=n=>'m'+String(n).padStart(2,'0');
/* every session (module mNN or lesson lNN) gets an id and a slot = its position in the plan (dates follow the slot) */
C.forEach((c,i)=>{c.slot=i+1;c.id=c.id||mid(c.n)});
const lab=c=>c.les?'L'+c.les:String(c.n),nameOf=c=>c.les?'Les '+c.les:'Module '+c.n;
/* writing-feedback codes (feedback.text marks mistakes as [[fragment|CODE]]) */
const CODES={WO:'Word order: check where the verbs go',VERB:'Verb form: check the subject (ik/hij/we…) and the other verbs',TENSE:'Tense: present, past, perfect?',SP:'Spelling',ART:'Article: de, het, een, or none',ADJ:'Adjective: -e or no -e',PREP:'Preposition: use a different one (or none)',PRON:'Pronoun (hij/hem, je/jouw/uw, die/dat…)',WORD:"Word choice: this word doesn't fit here",MISS:'A word is missing here',PL:'Plural form of the noun',PUNCT:'Punctuation or capital letter','?':'Unclear: say it another way'};
/* a mark is [[fragment|CODE]] or [[fragment|CODE|fix|why]]; fix may be empty (delete the fragment) */
const MARK=/\[\[([^|\]]+)\|([^|\]]+)(?:\|([^|\]]*)\|([^\]]*))?\]\]/g;
const SKILL={words:'Vocabulary',read:'Reading',listen:'Listening',dict:'Dictation',gram:'Grammar',write:'Writing',speak:'Speaking'};

/* ---------- markdown-lite: **b** *i* ==highlight== {word|gloss} tables (| a | b |) ---------- */
function inline(s){return esc(s).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>').replace(/\*([^*]+?)\*/g,'<i>$1</i>').replace(/==(.+?)==/g,'<mark>$1</mark>')
  .replace(/\{([^{}|]+)\|([^{}]+)\}/g,(m,w,g)=>`<button class="gl" type="button" data-g="${g.replace(/"/g,'&quot;')}">${w}</button>`)}
function md(s){if(!s)return '';const out=[];String(s).split(/\n{2,}/).forEach(b=>{const L=b.split('\n');
  if(L.every(l=>/^\|/.test(l.trim()))){const rows=L.filter(l=>!/^\|\s*-/.test(l.trim())).map(l=>l.trim().replace(/^\||\|$/g,'').split('|').map(c=>c.trim()));
    out.push('<div class="tw"><table>'+rows.map((r,i)=>'<tr>'+r.map(c=>i?`<td>${inline(c)}</td>`:`<th>${inline(c)}</th>`).join('')+'</tr>').join('')+'</table></div>')}
  else if(L.every(l=>/^- /.test(l)))out.push('<ul>'+L.map(l=>'<li>'+inline(l.slice(2))+'</li>').join('')+'</ul>');
  else out.push('<p>'+L.map(inline).join('<br>')+'</p>')});return out.join('')}

/* ---------- state ---------- */
const KEY='nl:state';
/* a removed word card stays as a small {gone:1} marker in the saved state: the sync merge (newest wins) can't see a plain
   deletion and would bring the card back from the server (bug 2026-12-13: that loop restarted exercises mid-way) */
const load=()=>{let s;try{s=JSON.parse(localStorage.getItem(KEY))}catch(e){}s=Object.assign({v:1,mods:{},srs:{},errs:{},writing:{},days:{},gram:{},vb:{}},s||{});
  s.tomb={};Object.keys(s.srs).forEach(k=>{if(s.srs[k]&&s.srs[k].gone){s.tomb[k]=s.srs[k];delete s.srs[k]}});return s};
const dropCard=k=>{delete S.srs[k];S.tomb[k]={nl:k,gone:1,ts:Date.now()}};
let S=load();setTimeout(()=>{try{fixGloss()}catch(e){console.error(e)}},0);
/* cards from Les 1 had the plural in the prompt, which gives the answer away: move the forms to 'say' (shown after answering) */
Object.values(S.srs).forEach(w=>{const m=/^(.*?)\s*·\s*plural:\s*(.+)$/.exec(w.en||'');if(!m)return;const v=/past of (\S+)/.exec(m[1]);w.en=m[1];if(!w.say&&v)w.say=v[1]+', '+w.nl+', '+m[2]});
function save(){S.ts=Date.now();const o=Object.assign({},S,{srs:Object.assign({},S.tomb,S.srs)});delete o.tomb;try{localStorage.setItem(KEY,JSON.stringify(o))}catch(e){}if(window.NLSync)NLSync.changed()}
let reloadLater=false;
window.__nlReload=()=>{if(curMod||ticking||busyItem){reloadLater=true;return}S=load();try{fixGloss()}catch(e){}route()};
let busyItem=false;

/* practice timer: counts visible seconds on module/review screens */
let ticking=false;setInterval(()=>{if(ticking&&document.visibilityState==='visible'){const d=today();S.days[d]=(S.days[d]||0)+5;if(curMod){const m=S.mods[curMod];if(m)m.ms=(m.ms||0)+5000}if(Math.random()<.2)save()}},5000);

/* ---------- answer checking ---------- */
const nrm=s=>String(s||'').normalize('NFC').toLowerCase().replace(/[’‘ʼ`´]/g,"'").replace(/[.,!?;:"“”„()¿¡…]/g,' ').replace(/\s+/g,' ').trim();
const deacc=s=>s.normalize('NFD').replace(/[̀-ͯ]/g,'');
const lev=(a,b)=>{const m=a.length,n=b.length;let p=[...Array(n+1).keys()];for(let i=1;i<=m;i++){const c=[i];for(let j=1;j<=n;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));p=c}return p[n]};
const ART=/^(de|het|een) /;
/* stressed and unstressed subject pronouns are both right in a sentence (Alex, 2026-12-20): wij = we everywhere,
   zij = ze as the subject (first word, or right after a conjunction). Object ze (ik zie ze) stays strict. */
const SUBJ_AFTER=new Set(['maar','en','want','dus','omdat','dat','als','toen','of']);
const subjN=s=>{const w=s.split(' ');if(w.length<3)return s;return w.map((t,i)=>t==='wij'?'we':t==='zij'&&(i===0||SUBJ_AFTER.has(w[i-1]))?'ze':t).join(' ')};
/* returns {ok, note}: ok=true correct (note = small warning), ok=false wrong (note = why) */
function judge(input,answers,opts){opts=opts||{};const u=nrm(input);if(!u)return{ok:false,note:''};
  for(const a of answers){const A=nrm(a);if(u===A)return{ok:true}}
  for(const a of answers){const A=nrm(a);if(subjN(u)===subjN(A))return{ok:true}}
  for(const a of answers){const A=nrm(a);if(deacc(u)===deacc(A))return{ok:true,note:'Watch the accents: **'+a+'**'}}
  if(opts.article){for(const a of answers){const A=nrm(a);if(ART.test(A)){const bare=A.replace(ART,'');
    if(u===bare)return{ok:false,note:'Right word, but learn it with its article: **'+a+'**'};
    if(ART.test(u)&&u.replace(ART,'')===bare)return{ok:false,note:'Wrong article: it\'s **'+a+'**'}}}}
  for(const a of answers){const A=nrm(a);const tol=A.length>=12?2:A.length>=5?1:0;if(tol&&lev(u,A)<=tol&&!diffWords(u,A).bad&&!(opts.article&&ART.test(A)&&!ART.test(u)))/* a typo is a slip inside a word, never a different word (groot for grote) */return{ok:true,typo:true,note:'Small typo, spelled: **'+a+'**'}}
  return{ok:false,note:''}}

/* ---------- audio ---------- */
let AUD=null;
function stopAudio(){if(AUD){const a=AUD;AUD=null;try{a.pause()}catch(e){}if(a._end)a._end()}$$('.playing').forEach(e=>e.classList.remove('playing'))}
/* word by word (slow 3): a clip of several words plays its word-by-word version (lNN -> lwNN, read -> readw, x4 -> xw4: built slower, with a pause after every word) at normal speed; single words (wN, pwN) play at 0.6 */
const WW=src=>src.replace(/\/(l|x|px|s|f|read|disc)(\d*)\.m4a$/,'/$1w$2.m4a');
function play(src,rate,btn){return new Promise(res=>{stopAudio();if(!src){res();return}let orig=null;if(slow===3){const w=WW(src);if(w!==src){orig=src;src=w;rate=1}}const a=new Audio(src+(src.includes('?')?'&':'?')+'v='+VER);AUD=a;a.playbackRate=rate||1;if(btn)btn.classList.add('playing');
  let fin=false;const end=()=>{if(fin)return;fin=true;if(btn)btn.classList.remove('playing');if(AUD===a)AUD=null;res()};a._end=end;a.onended=end;
  /* no word-by-word clip (a one-word phrase): play the normal one at 0.6 */
  const err=()=>{if(fin)return;if(orig&&AUD===a){fin=true;const s0=slow;slow=0;play(orig,.6,btn).then(res);slow=s0}else end()};a.onerror=err;a.play().catch(e=>e&&e.name==='NotSupportedError'?err():end())})}
/* play a list of clips in order; tapping the button again stops */
let seqId=0;
/* pause (Alex, 2026-12-05): pauseSeq() holds the current clip and the sequence where they are; calling it again resumes */
let paused=false;const holdWhilePaused=async my=>{while(paused&&my===seqId)await new Promise(r=>setTimeout(r,150))};
function pauseSeq(){if(!paused){paused=true;if(AUD)AUD.pause()}else{paused=false;if(AUD)AUD.play().catch(()=>{})}return paused}
function stopSeq(){seqId++;paused=false;stopAudio()}
async function playSeq(list,btn,gap){if(btn&&btn.classList.contains('playing')){stopSeq();return}paused=false;const my=++seqId;
  for(const s of list||[]){await holdWhilePaused(my);if(my!==seqId)break;await play(s,rate(),btn);if(btn&&my===seqId)btn.classList.add('playing');if(gap)await new Promise(r=>setTimeout(r,gap));await holdWhilePaused(my)}
  if(my===seqId&&btn)btn.classList.remove('playing')}
/* a text's read-aloud button (Lezen, Ontdekken), like the listening one (Alex, 2026-12-19): Read along → ■ Stop,
   plus a Pause / Resume button that keeps the place in the recording */
function readCtl(ra,src){if(!ra)return;const lbl=ra.textContent.trim(),pb=document.createElement('button');pb.className='btn sm ghost';pb.type='button';pb.id='rpause';pb.hidden=true;pb.innerHTML=icoPause+' Pause';ra.after(pb);
  pb.onclick=()=>{pb.innerHTML=pauseSeq()?icoPlay+' Resume':icoPause+' Pause'};
  ra.onclick=async()=>{if(ra.classList.contains('playing')){stopSeq();return}ra.innerHTML='■ Stop';pb.hidden=false;pb.innerHTML=icoPause+' Pause';await playSeq([src],ra);
    if(!ra.classList.contains('playing')){ra.innerHTML=icoPlay+' '+lbl;pb.hidden=true}}}
/* listening speed: normal, slow (0.75), slower (0.6) or word by word (word-by-word clip; single words 0.6); the buttons toggle, one at a time; back to normal on every new question and every new page */
let slow=0;const SPEEDS=[[1,'🐢 Slow'],[2,'🐌 Slower'],[3,'🔤 Word by word']];
const speedBtn=()=>SPEEDS.map(([k,l])=>`<button class="chip speed${slow===k?' on':''}" type="button" data-speed="${k}">${l}</button>`).join(' ');
function bindSpeed(root){$$('[data-speed]',root).forEach(b=>b.onclick=()=>{const k=+b.dataset.speed;slow=slow===k?0:k;$$('[data-speed]').forEach(x=>x.classList.toggle('on',+x.dataset.speed===slow))})}
const rate=()=>slow>=2?.6:slow===1?.75:1;
const icoPlay='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',icoPause='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';

/* ---------- item runner ----------
   items: [{t:'mc'|'tf'|'type'|'order'|'dict'|'card', id, q, ...}]
   opts: {retry:true (wrong items come back once at the end), sk, mod, ctx, onDone(score)} */
/* audio questions can be skipped (Alex, 2026-12-21: in a public place without earbuds): dictation, "write the word you
   hear" cards and the listening questions. A skipped question isn't scored or logged, and a review card stays due.
   "Skip all audio today" skips them for the rest of the day (nl:noau = today's day number), on every page. */
const isAud=it=>!!it&&(it.t==='dict'||Array.isArray(it.l)||!!(it.au&&it.au.length&&/\bhear\b/i.test(it.q||'')));
const noAu=()=>{try{return localStorage.getItem('nl:noau')===String(today())}catch(e){return false}};
const setNoAu=on=>{try{on?localStorage.setItem('nl:noau',String(today())):localStorage.removeItem('nl:noau')}catch(e){}};
function runItems(root,items,opts){
  const queue=items.map(it=>({it,first:true}));let ok=0,n=0,i=0;const total=items.length;
  /* opts.count: "3 done · 7 left" (Alex, 2026-12-22); the open question counts as left until it is answered, skipped audio isn't counted.
     opts.once (extra batches): the only repeats are the misses, one time each, at the end; a star adds none */
  const cnt=open=>{const L=queue.filter(q=>!(isAud(q.it)&&noAu())),rep=L.filter(q=>!q.first).length+(open&&!open.first?1:0),left=L.filter(q=>q.first).length+(open&&open.first?1:0);
    return `${n} done · ${left} left${rep?` · ${rep} to try again`:''}`};
  const bar=q=>`${opts.count?`<p class="icnt">${cnt(q)}</p>`:''}<div class="ibar"><i style="width:${Math.round(100*Math.min(i,total)/total)}%"></i></div>`;
  function next(){busyItem=false;if(!queue.length){opts.onDone&&opts.onDone([ok,n]);return}
    const q=queue.shift();if(isAud(q.it)&&noAu()){skip(q);return}render(q)}
  function skip(q){busyItem=false;stopAudio();if(q.first)i++;next()}
  function finish(q,res){busyItem=false;
    const it=q.it;if(q.first){n++;if(res.ok&&!res.typo)ok++;else if(res.ok&&res.typo)ok+=.5;/* a slip (shown and corrected) only counts as a mistake on word cards, where the spelling is what is being learnt (Alex, 2026-12-11) */
      logResult(it,res.ok&&(!res.typo||!(it.word||it._word)),opts)}
    if(!res.ok&&opts.retry&&q.first)queue.push({it:altOf(it)||it,first:false});
    if(q.first)i++}
  /* every new question starts at normal speed (Alex, 2026-12-19) */
  function render(q){const it=q.it;busyItem=true;stopAudio();window.__curItem=it;slow=0;
    const ctx=it.ctx?`<blockquote class="ctx">${md(it.ctx)}</blockquote>`:'';
    const lines=(it.au&&it.au.length?`<div class="row"><button class="btn sm ghost" type="button" data-pl>${icoPlay} Listen</button>${speedBtn()}</div>`:'')+
      (isAud(it)?`<div class="row skipau"><button class="chip" type="button" data-skip>🔇 Skip: can't listen now</button><button class="chip" type="button" data-skipall>Skip all audio today</button></div>`:'');
    root.innerHTML=bar(q)+`<div class="item">${q.first?'':'<p class="again">Try this one again</p>'}${it.kind?`<p class="kind">${esc(it.kind)}</p>`:''}${ctx}${lines}<div class="q">${md(it.q||'')}</div><div class="ans"></div><div class="fb" aria-live="polite"></div></div>`;
    $$('[data-speed]').forEach(x=>x.classList.toggle('on',false));bindSpeed(root);const pl=$('[data-pl]',root);if(pl){pl.onclick=()=>playSeq(it.au,pl);if(it.t==='dict')setTimeout(()=>pl.click(),250)}
    const A=$('.ans',root),F=$('.fb',root);let answered=false;
    const sk1=$('[data-skip]',root),ska=$('[data-skipall]',root);if(sk1)sk1.onclick=()=>{if(!answered){answered=true;skip(q)}};if(ska)ska.onclick=()=>{if(!answered){answered=true;setNoAu(true);skip(q)}};
    const recount=()=>{const c=$('.icnt',root);if(c)c.textContent=cnt()};
    const done=(res,shown)=>{if(answered)return;answered=true;finish(q,res);recount();
      F.innerHTML=`<div class="fbx ${res.ok?(res.typo||res.note?'mid':'good'):'bad'}"><b>${res.ok?(res.typo?'Almost!':'Goed zo!'):'Niet helemaal.'}</b>${res.note?' '+md(res.note).replace(/^<p>|<\/p>$/g,''):''}${shown?'<div class="sol">'+shown+'</div>':''}${it.x?'<div class="x">'+md(it.x)+'</div>':''}</div>`;
      setAct('Continue',next,true);$$('input,textarea,button.opt,button.tok',A).forEach(e=>{e.disabled=true});
      if(opts.star||opts.less&&q.first){const fbx=$('.fbx',F),row=document.createElement('div');row.className='fbtns';const again={it,first:false};
        const mk=(cls,lab,on0,fn)=>{const b=document.createElement('button');b.type='button';b.className='chip '+cls+(on0?' on':'');b.setAttribute('aria-pressed',!!on0);b.textContent=lab(!!on0);
          b.onclick=()=>{const on=b.getAttribute('aria-pressed')!=='true';fn(on);paint(b,on,lab)};row.appendChild(b);return b};
        const paint=(b,on,lab)=>{b.setAttribute('aria-pressed',on);b.classList.toggle('on',on);b.textContent=lab(on)};
        const sLab=on=>on?(opts.once?'★ Starred: back tomorrow, and more often after that':'★ Starred: back in this batch, tomorrow, and more often after that'):'☆ Star this card to practise it more';
        const lLab=on=>on?'⤓ Less often: '+opts.less.what(it):'⤓ Show this less often';
        let sb=null,lb=null;
        const setStar=on=>{opts.star.set(it,on);if(opts.once)return;if(on)queue.splice(Math.min(3,queue.length),0,again);else{const j=queue.indexOf(again);if(j>=0)queue.splice(j,1)}recount()};
        if(opts.star&&opts.star.can(it))sb=mk('star',sLab,opts.star.is(it),on=>{if(on&&lb&&lb.getAttribute('aria-pressed')==='true'){opts.less.set(it,false);paint(lb,false,lLab)}setStar(on)});
        if(q.first&&opts.less&&opts.less.can(it))lb=mk('less',lLab,opts.less.is(it),on=>{if(on&&sb&&sb.getAttribute('aria-pressed')==='true'){setStar(false);paint(sb,false,sLab)}opts.less.set(it,on)});
        if(row.children.length)fbx.appendChild(row)}};
    if(it.t==='mc'||it.t==='tf'){const o=it.t==='tf'?['Waar (true)','Niet waar (false)']:it.o;const ord=it.t==='tf'?[0,1]:(it.keep?o.map((_,k)=>k):shuffle(o.map((_,k)=>k)));const correct=it.t==='tf'?(it.a?0:1):it.a;
      A.innerHTML='<div class="opts">'+ord.map(k=>`<button class="opt" type="button" data-k="${k}">${md(o[k]).replace(/^<p>|<\/p>$/g,'')}</button>`).join('')+'</div>';
      $$('.opt',A).forEach(b=>b.onclick=()=>{if(answered)return;const k=+b.dataset.k,good=k===correct;b.classList.add(good?'good':'bad');$$('.opt',A).find(x=>+x.dataset.k===correct).classList.add('good');done({ok:good})});setAct(null)}
    else if(it.t==='type'||it.t==='dict'){const big=it.t==='dict'||(it.a[0]||'').length>28;
      A.innerHTML=(big?`<textarea rows="2" class="inp" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="${it.t==='dict'?'Type what you hear…':'Type your answer…'}"></textarea>`:`<input class="inp" type="text" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="${esc(it.ph||'Type your answer…')}">`)+
        `<div class="acc">${['é','ë','è','ï','ö','ü'].map(c=>`<button type="button" class="chip" data-c="${c}">${c}</button>`).join('')}${it.hint?`<button type="button" class="chip" data-h>💡 Hint</button>`:''}</div>`;
      const inp=$('.inp',A);$$('[data-c]',A).forEach(b=>b.onclick=()=>{const p=inp.selectionStart||inp.value.length;inp.value=inp.value.slice(0,p)+b.dataset.c+inp.value.slice(inp.selectionEnd||p);inp.focus();inp.setSelectionRange(p+1,p+1)});
      const hb=$('[data-h]',A);if(hb)hb.onclick=()=>{hb.outerHTML=`<span class="hint">${esc(it.hint)}</span>`};
      const check=()=>{if(answered)return;if(!inp.value.trim()){inp.focus();return}
        if(it.t==='dict'){const r=diffWords(inp.value,it.a[0]);done({ok:r.ok,typo:r.ok&&r.minor,note:r.ok?(r.minor?'Tiny slips only.':''):''},r.html);return}
        /* a wrong or nearly-right typed answer shows the same word-by-word comparison as dictation (Alex, 2026-12-05),
           against the accepted answer closest to what you typed */
        const r=judge(inp.value,it.a,{article:!!it.art});if(r.ok&&!r.note){done(r,'');return}
        const best=it.a.map(a=>diffWords(inp.value,a)).sort((x,y)=>x.cost-y.cost)[0];done(r,best.html||'<b>'+esc(it.a[0])+'</b>')};
      inp.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();answered?next():check()}});
      setAct('Check',check);if(matchMedia('(pointer:fine)').matches)setTimeout(()=>inp.focus(),50)}
    else if(it.t==='order'){const target=it.a[0];const toks=target.replace(/[.?!]$/,'').split(' ');if(!it.keepCap)toks[0]=toks[0].toLowerCase();const end=(target.match(/[.?!]$/)||[''])[0];
      let pool=shuffle(toks.map((w,k)=>({w,k})));if(pool.map(p=>p.w).join(' ')===toks.join(' '))pool=pool.reverse();const built=[];
      const draw=()=>{A.innerHTML=`<div class="built">${built.length?built.map((p,j)=>`<button type="button" class="tok in" data-j="${j}">${esc(p.w)}</button>`).join(''):'<span class="mut small">Tap the words in the right order</span>'}<span class="end">${end}</span></div><div class="pool">${pool.map((p,j)=>`<button type="button" class="tok" data-p="${j}">${esc(p.w)}</button>`).join('')}</div>`;
        $$('[data-p]',A).forEach(b=>b.onclick=()=>{if(answered)return;built.push(pool.splice(+b.dataset.p,1)[0]);draw()});
        $$('[data-j]',A).forEach(b=>b.onclick=()=>{if(answered)return;pool.push(built.splice(+b.dataset.j,1)[0]);draw()})};draw();
      setAct('Check',()=>{if(answered)return;if(pool.length){return}const s=built.map(p=>p.w).join(' ');const good=it.a.some(a=>nrm(a)===nrm(s));done({ok:good},good?'':'<b>'+esc(target)+'</b>')})}
    else if(it.t==='card'){A.innerHTML='';setAct('Continue',()=>{answered=true;next()},true)}
  }
  next()}

/* word-level diff for dictation */
/* letter-level diff of one word: [['=',c]|['+',c missing from yours]|['-',c extra in yours]] */
function charOps(x,y){x=[...x];y=[...y];const m=x.length,n=y.length,L=[...Array(m+1)].map(()=>Array(n+1).fill(0));
  for(let i=m-1;i>=0;i--)for(let j=n-1;j>=0;j--)L[i][j]=x[i]===y[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
  const out=[];let i=0,j=0;while(i<m||j<n){if(i<m&&j<n&&x[i]===y[j]){out.push(['=',x[i]]);i++;j++}else if(j<n&&(i>=m||L[i][j+1]>=L[i+1][j])){out.push(['+',y[j]]);j++}else{out.push(['-',x[i]]);i++}}
  return out}
/* a one-letter difference at the end of a word that changes its grammar is a mistake, not a typo:
   an ending -e/-n/-t/-d/-s added or dropped (groen/groene, werk/werkt) or d↔t (gebeurd/gebeurt) */
function gramEnd(x,y){const[s,l]=x.length<y.length?[x,y]:[y,x];
  return l.length===s.length+1&&l.startsWith(s)&&/[entds]$/.test(l)||x.length===y.length&&x.slice(0,-1)===y.slice(0,-1)&&/[dt]/.test(x.slice(-1))&&/[dt]/.test(y.slice(-1))}
function diffWords(input,target){const a=nrm(input).split(' ').filter(Boolean),b=nrm(target).split(' ').filter(Boolean);
  const m=a.length,n=b.length,D=[...Array(m+1)].map(()=>Array(n+1).fill(0));for(let i=0;i<=m;i++)D[i][0]=i;for(let j=0;j<=n;j++)D[0][j]=j;
  const cost=(x,y)=>x===y?0:deacc(x)===deacc(y)||(y.length>4&&lev(x,y)===1&&!gramEnd(x,y))?.4:1.01;/* a different word costs a hair more than a missing/extra one, so matching words stay aligned */
  for(let i=1;i<=m;i++)for(let j=1;j<=n;j++)D[i][j]=Math.min(D[i-1][j]+1,D[i][j-1]+1,D[i-1][j-1]+cost(a[i-1],b[j-1]));
  let i=m,j=n;const ops=[];while(i||j){if(i&&j&&D[i][j]===D[i-1][j-1]+cost(a[i-1],b[j-1])){{const c=cost(a[i-1],b[j-1]);ops.unshift([c===0?'=':c<1?'~':'x',a[i-1],b[j-1]])};i--;j--}else if(j&&D[i][j]===D[i][j-1]+1){ops.unshift(['-',null,b[j-1]]);j--}else{ops.unshift(['+',a[i-1],null]);i--}}
  const bad=ops.filter(o=>o[0]==='-'||o[0]==='+'||o[0]==='x').length,minor=ops.filter(o=>o[0]==='~').length;
  /* every difference is spelled out (Alex, 2026-12-05: "make the error more explicit"): in the sentence, a slip shows
     your word with extra letters struck out and missing letters inserted; below, one line per difference. */
  const why=o=>{if(o[0]==='x')return`<li>${gramEnd(o[1],o[2])?'Wrong ending':'Wrong word'}: you wrote <s>${esc(o[1])}</s>, correct is <b>${esc(o[2])}</b></li>`;if(o[0]==='-')return`<li>Missing word: <b>${esc(o[2])}</b></li>`;if(o[0]==='+')return`<li>Extra word: <s>${esc(o[1])}</s> is not in the sentence</li>`;
    const c=charOps(o[1],o[2]),ins=c.filter(x=>x[0]==='+').map(x=>x[1]),del=c.filter(x=>x[0]==='-').map(x=>x[1]);
    const what=deacc(o[1])===deacc(o[2])?'accent':ins.length&&!del.length?`missing letter${ins.length>1?'s':''} <b>${esc(ins.join(', '))}</b>`:del.length&&!ins.length?`extra letter${del.length>1?'s':''} <b>${esc(del.join(', '))}</b>`:`<b>${esc(ins.join(''))}</b> instead of <b>${esc(del.join(''))}</b>`;
    return`<li>You wrote <s>${esc(o[1])}</s>, correct is <b>${esc(o[2])}</b>: ${what}</li>`};
  /* a word that is both "extra" and "missing" was only put in the wrong place: say so once, where it belongs (Alex, 2026-12-20) */
  const plus=ops.filter(o=>o[0]==='+').map(o=>o[1]),moved=new Set(ops.filter(o=>o[0]==='-'&&plus.includes(o[2])).map(o=>o[2]));
  const whyAll=ops.map((o,k)=>{if(o[0]==='+'&&moved.has(o[1]))return'';if(o[0]==='-'&&moved.has(o[2])){const prev=ops.slice(0,k).reverse().find(q=>q[2]&&q[0]!=='+');
      return`<li>Word order: <b>${esc(o[2])}</b> is in the wrong place. It goes ${prev?'after <b>'+esc(prev[2])+'</b>':'at the start'}.</li>`}
    return o[0]==='='?'':why(o)}).join('');
  const merged=(x,y)=>charOps(x,y).map(c=>c[0]==='='?esc(c[1]):c[0]==='+'?`<ins>${esc(c[1])}</ins>`:`<del>${esc(c[1])}</del>`).join('');
  const html='<div class="diff">'+ops.map(o=>o[0]==='='?`<span>${esc(o[1])}</span>`:o[0]==='~'?`<span class="dm">${merged(o[1],o[2])}</span>`:o[0]==='x'?`<s>${esc(o[1])}</s> <span class="dmiss">${esc(o[2])}</span>`:o[0]==='-'?`<span class="dmiss">${esc(o[2])}</span>`:`<s>${esc(o[1])}</s>`).join(' ')+'</div>'+
    `<ul class="dwhy">${whyAll}</ul><p class="small mut">Correct: <b>${esc(target)}</b></p>`;
  return{ok:bad===0&&minor<=1,minor:minor>0,bad,cost:D[m][n],html:bad||minor?html:''}}

/* ---------- logging: error bank + SRS ---------- */
/* reading and listening comprehension questions only check one sentence of one text: they don't go into the error bank */
const COMP=id=>/^[ml]\d+\.[rl]\.\d+$/.test(id||'');
function snapshot(it){const o={};['t','q','o','a','x','ctx','au','art','hint','kind','keep','keepCap'].forEach(k=>{if(it[k]!=null)o[k]=it[k]});if(it.lau&&it.lau.length)o.au=it.lau;return o}
function logResult(it,ok,opts){if(!it.id)return;const d=today();if(curMod)sessionDay(curMod);/* any answer inside a session, the warm-up too */
  if(opts.review){/* daily review handles its own bookkeeping */opts.review(it,ok);return}
  if(!ok&&!COMP(it.id)){const e=S.errs[it.id]||{n:0},k=Object.entries(S.errs).filter(([x,f])=>x!==it.id&&f.made===d&&!f.res).length;
    S.errs[it.id]={ts:Date.now(),it:snapshot(it),sk:opts.sk||it.sk,mod:opts.mod||it.mod,n:(e.n||0)+1,ok:0,due:d+1+Math.min(2,Math.floor(k/8)),made:d,res:false}}
  if(it.word){const w=S.srs[it.word.nl];if(w){w.ts=Date.now();if(!ok){w.w=(w.w||0)+1;w.b=1;w.due=d+1}}}
  save()}
const IV=[0,1,3,7,14,30,60,120];
/* intervals vary by about ±15%, so cards learned on the same day don't keep coming back together;
   cards and topics you got wrong 2+ times come back sooner (×0.7, from 3 times ×0.5) */
/* load levelling (Alex, 2026-12-21: 81 cards on one day): an interval of n days may land anywhere in n ±15% (at least
   ±1 day from 3 days up), and the least busy day in that window is picked (ties: closest to n). Before, the day in the
   window was random, so cards learned together came back together. base = the day the interval counts from. */
const jit=(n,base)=>{if(n<=1)return n;const b0=base??today(),lo=Math.max(1,Math.min(n-1,Math.round(n*.85))),hi=Math.max(n+1,Math.round(n*1.15));
  let best=n,bl=Infinity;for(let k=lo;k<=hi;k++){const l=loadOn(b0+k)+Math.abs(k-n)*.01;if(l<bl){bl=l;best=k}}return best};
/* known although overdue: you remembered it over a longer gap, so the next gap grows by half the delay (at most one interval) */
const lateBonus=(late,b)=>Math.min(Math.floor(late/2),IV[b]);
const nextIv=(b,w)=>jit(Math.max(1,Math.round(IV[b]*((w||0)>=3?.5:(w||0)>=2?.7:1))));
const dayOf=ts=>Math.floor((ts-new Date(ts).getTimezoneOffset()*6e4)/DAYMS);
const glo=w=>{const f=w.form||(window.NL_WF||{})[w.nl];return '*('+w.en+(f&&f!=='-'?', '+f:'')+')*'};
const pastForms=w=>{const F=(w.say||'').split(', ');return /^past of /.test(w.en||'')&&F.length===3?F:null};
function pastItem(w,pl,base){const F=pastForms(w),gl=w.en.replace(/^past of \S+\s*/,'');
  return Object.assign({t:'type',kind:'Past tense · '+(pl?'plural':'singular'),q:'Past of **'+F[0]+'**, '+(pl?'plural: **wij / jullie / zij** _____':'singular: **ik / jij / hij / zij** _____')+'\n\n*'+gl+'*',a:[pl?F[2]:F[1]],x:xOf(w)},base)}
const xOf=w=>(w.ex||'')+(w.say&&w.say!==w.nl?'\n\n**'+w.say.replace(/, /g,' – ')+'**':'');
/* a session's new cards are spread over the next 3 days (Alex, 2026-12-02: the review after a lesson day was too big) */
const loadOn=day=>Object.values(S.srs).filter(w=>w.due===day).length+Object.values(S.errs).filter(e=>(!e.res||isCheck(e))&&e.due===day).length+Object.entries(S.gram).filter(([k,g])=>k[0]!=='_'&&g.due===day).length;
/* a session day counts as a review day (Alex, 2026-12-04): when you finish a session, the review cards still due today
   are spread over the next 3 days (least-loaded day first; mistakes, then grammar, then words), instead of all landing
   on tomorrow on top of tomorrow's own cards. 'was' keeps the original due day, so being late still earns its bonus. */
/* a session day counts as that day's review (Alex, 2026-12-13: from the moment you START a session, not when you finish it):
   the first answer or step of an unfinished session spreads what is still due today over the next three days, once a day */
function sessionDay(id){const st=S.mods[id],d=today();if(!st||st.done||st.def===d)return;st.def=d;st.ts=Date.now();deferDue()}
function deferDue(){const d=today(),L=[1,2,3].map(k=>loadOn(d+k)),mv=x=>{const k=L.indexOf(Math.min(...L));L[k]++;if(x.was==null)x.was=x.due;x.due=d+1+k;/* mark as changed, or a sync with another device brings the old date back (bug found 2026-12-12) */x.ts=Date.now()};
  Object.values(S.errs).filter(e=>(!e.res||isCheck(e))&&e.due<=d).sort((a,b)=>a.due-b.due).forEach(mv);
  Object.entries(S.gram).filter(([k,g])=>k[0]!=='_'&&g.due<=d).map(([k,g])=>g).sort((a,b)=>a.due-b.due).forEach(mv);
  Object.values(S.srs).filter(w=>w.due<=d).sort((a,b)=>a.due-b.due).forEach(mv);save()}
/* one-time smoothing of the dates already planned (Alex, 2026-12-21), with the same windows as jit: every card that
   is not due tomorrow because of a miss moves to the least busy day in its window (never today). It runs once per
   device, after a sync has brought the latest state (or at once without sync), and never during a session or review. */
let syncFresh=!(window.NLSync&&NLSync.enabled&&NLSync.status().code);
if(window.NLSync)NLSync.onChange(st=>{if(st.last&&!st.busy&&!st.error){syncFresh=true;trySmooth()}});
function trySmooth(){if(!syncFresh||curMod||ticking||busyItem)return;let f;try{f=localStorage.getItem('nl:lvl1')}catch(e){}if(f)return;
  const d=today(),C=[],L={},add=(x,w)=>{if(x.due>d&&w>0)C.push([x,w])};
  Object.values(S.srs).forEach(w=>{if(w.due>d&&(w.b||1)>=2)add(w,Math.max(1,Math.round(IV[w.b]*.15)))});
  Object.entries(S.gram).forEach(([k,g])=>{if(k[0]!=='_'&&(g.b||1)>=2)add(g,Math.max(1,Math.round(IV[g.b]*.15)))});
  Object.values(S.errs).forEach(e=>{if(isCheck(e))add(e,e.cb===1?2:4);else if(!e.res&&(e.ok||0)>=1)add(e,1)});
  const ld=k=>L[k]??(L[k]=loadOn(k));let moved=0;
  C.sort((a,b)=>a[0].due-b[0].due).forEach(([x,w])=>{const o=x.due;L[o]=ld(o)-1;let best=o,bl=Infinity;
    for(let k=Math.max(d+1,o-w);k<=o+w;k++){const l=ld(k)+Math.abs(k-o)*.01;if(l<bl){bl=l;best=k}}
    L[best]=ld(best)+1;if(best!==o){x.due=best;x.ts=Date.now();moved++}});
  try{localStorage.setItem('nl:lvl1','1')}catch(e){}if(moved)save()}
/* star / less often in a session's word recall (Alex, 2026-12-13). The word's review card is created when the step is
   finished, so the choice is kept in PEND until then. Star: the card comes first in tomorrow's review and its next two
   gaps are halved. Less often: its gaps are doubled; a mistake from this recall leaves the mistakes pile (check-backs only). */
const PEND={};
const RSTAR={can:it=>!!it.word,is:it=>PEND[it.word.nl]==='star',set:(it,on)=>{const k=it.word.nl;if(on)PEND[k]='star';else if(PEND[k]==='star')delete PEND[k]}};
const RLESS={can:it=>!!it.word,is:it=>PEND[it.word.nl]==='less',what:()=>'this word will come back after twice the usual gaps',
  set:(it,on)=>{const k=it.word.nl;if(on)PEND[k]='less';else if(PEND[k]==='less')delete PEND[k];
    if(S.errs[it.id])LESS.set({_err:1,id:it.id},on)}};
function applyPend(){const d=today();Object.entries(PEND).forEach(([k,v])=>{const w=S.srs[k];if(!w)return;
  if(v==='star'&&!w.star){w.star=2;delete w.less;w.due=Math.min(w.due,d+1)}
  if(v==='less'&&!w.less){w.less=1;delete w.star;w.due=d+Math.max(1,2*(w.due-d))}
  w.ts=Date.now();delete PEND[k]});save()}
function addWords(modId,words){const d=today(),L=[1,2,3].map(k=>loadOn(d+k));words.forEach(w=>{if(S.srs[w.nl])return;const k=L.indexOf(Math.min(...L));L[k]++;S.srs[w.nl]={ts:Date.now(),nl:w.nl,en:w.en,ex:w.ex,cz:w.cz,au:w.au,kind:w.kind,say:w.say,form:w.form,b:1,due:d+1+k,n:0,w:0,mod:modId}});save();applyPend()}

/* review deck: open errors due + words due */
const isCheck=e=>e.res&&(e.cb===1||e.cb===2);
function dueErrs(){const d=today();return Object.entries(S.errs).filter(([k,e])=>!COMP(k)&&(!e.res||isCheck(e))&&(AHEAD?!SEEN.has(k):e.due<=d)).map(([k,e])=>varyDict(varyErr(Object.assign({},e.it,(window.NL_Q||{})[k]||{},{id:k,_err:1,_n:e.n||1,kind:(isCheck(e)?'Check-back: an old mistake · ':'From your mistakes · ')+(SKILL[e.sk]||'')}),e),e))}
/* a mistake with other versions (twins, or the word's other sentences) comes back as a different one each time */
function varyErr(it,e){if(it.t==='dict')return it;const V=versions(it);if(!V)return it;
  const k=pickIdx(V.length,e.vx);e.vx=k;const v=V[k];if(sig(v)===sig(it))return it;
  return keepIds(it,Object.assign({},v,{kind:it.kind+' · new sentence'}))}
/* most-missed first, then mixed up */
const pickErrs=(L,n)=>shuffle(shuffle(L).sort((a,b)=>b._n-a._n).slice(0,n));
(function(){let ch=0;Object.entries(S.errs).forEach(([k,e])=>{if(COMP(k)&&!(e.res&&e.cb===3)){e.res=true;e.cb=3;e.comp=1;e.ts=Date.now();ch=1}});if(ch)save()})();
(function(){const d=today();let ch=0;Object.values(S.errs).forEach(e=>{if(e.res&&e.cb==null){e.cb=1;e.due=Math.max(dayOf(e.ts||Date.now())+jit(14,dayOf(e.ts||Date.now())),d+1+Math.floor(Math.random()*7));ch=1}});if(ch)save()})();
/* grammar review deck: the grammar of every finished session comes back on the same spaced schedule as words,
   each time with a different question from that topic (preferring ones you got wrong before).
   A topic starts as 'hard' (shorter intervals) for each grammar mistake from it that is still open or was made 2+ times. */
function addGram(){const d=today(),P=window.NL_GP||{};
  const fresh=Object.keys(P).filter(id=>!S.gram[id]&&(S.mods[id]||{}).done).map(id=>({id,w:Object.values(S.errs).filter(e=>e.mod===id&&e.sk==='gram'&&(!e.res||e.n>=2)).length}));
  fresh.sort((a,b)=>b.w-a.w).forEach((t,k)=>{S.gram[t.id]={ts:Date.now(),b:1,due:d+1+k,n:0,w:Math.min(t.w,3),seen:[],miss:{}}});if(fresh.length)save()}
function gramItem(id){const g=S.gram[id],P=(window.NL_GP||{})[id],Q=window.NL_Q||{};if(!P)return null;
  const ids=P.ids.filter(x=>Q[x]);if(!ids.length)return null;
  const recent=new Set((g.seen||[]).slice(-Math.min(8,Math.floor(ids.length/2))));
  const lo=new Set(g.less||[]),ok2=ids.filter(x=>!lo.has(x)),c=ok2.filter(x=>!recent.has(x)),pool=c.length?c:ok2.length?ok2:ids;
  const wt=x=>1+2*((g.miss||{})[x]||0)+((S.errs[x]||{}).n||0);let r=Math.random()*pool.reduce((a,x)=>a+wt(x),0),pick=pool[0];
  for(const x of pool){r-=wt(x);if(r<=0){pick=x;break}}
  return Object.assign({},twin(Q[pick],g,pick),{id:'gr:'+pick,_gram:id,_gid:pick,kind:'Grammar review · '+P.t})}
/* an exercise or one of its twins, never the version asked last time */
function twin(q,g,pick){if(!q||!q.vars||!q.vars.length)return q;const V=[q].concat(q.vars);g.vv=g.vv||{};const k=pickIdx(V.length,g.vv[pick]);g.vv[pick]=k;return Object.assign({},V[k],{vars:undefined})}
function dueGram(){addGram();const d=today();return Object.entries(S.gram).filter(([k,g])=>k[0]!=='_'&&(AHEAD?!SEEN.has('g:'+k):g.due<=d)).sort((a,b)=>a[1].due-b[1].due||b[1].w-a[1].w).map(([k])=>gramItem(k)).filter(Boolean)}
/* strands (NL_ST): the perfectum and the past tense come back in EVERY daily review, one item each, from all finished
   sessions that teach them, preferring items you missed and never one you saw recently. Asked once a day per strand;
   their state lives in S.gram['_st:<name>'] (synced with the grammar deck). */
function strandItems(max,skip){if(AHEAD)return[];const d=today();if(movedOn(d))return[];/* not on a session or verb-drill day */const ST=window.NL_ST||{},Q=window.NL_Q||{},out=[];skip=new Set(skip||[]);
  const names=Object.keys(ST).filter(k=>((S.gram['_st:'+k]||{}).day||0)<d).sort((a,b)=>((S.gram['_st:'+a]||{}).day||0)-((S.gram['_st:'+b]||{}).day||0));
  for(const k of names){if(out.length>=max)break;const g=S.gram['_st:'+k]||{};
    const ids=ST[k].ids.filter(x=>Q[x]&&(S.mods[x.split('.')[0]]||{}).done&&!skip.has(x));if(!ids.length)continue;
    const recent=new Set((g.seen||[]).slice(-Math.min(20,Math.floor(ids.length/2)))),lo=new Set(g.less||[]),ok2=ids.filter(x=>!lo.has(x)),c=ok2.filter(x=>!recent.has(x)),pool=c.length?c:ok2.length?ok2:ids;
    const wt=x=>1+3*((g.miss||{})[x]||0)+((S.errs[x]||{}).n||0)+((g.fav||{})[x]?8:0);let r=Math.random()*pool.reduce((a,x)=>a+wt(x),0),pick=pool[0];
    for(const x of pool){r-=wt(x);if(r<=0){pick=x;break}}
    out.push(Object.assign({},twin(Q[pick],g,pick),{id:'gr:'+pick,_st:k,_gid:pick,kind:'Every day · '+ST[k].t}))}
  return out}
/* a dictation mistake comes back as a different sentence from the same module (preferring ones that share words with
   the original), so you practise the sounds and spellings, not one memorised sentence; it never repeats the last one served */
function varyDict(it,e){const P=(window.NL_POOL||{})[e.mod||it.id.split('.')[0]];if(it.t!=='dict'||!P||!P.length)return it;
  const orig=it.a[0],words=t=>t.toLowerCase().replace(/[^a-zà-ÿ' ]/g,' ').split(/\s+/).filter(w=>w.length>2),ow=new Set(words(orig));
  const c=shuffle(P.filter(([t])=>t!==orig&&t!==e.last)).map(([t,au])=>({t,au,sc:words(t).filter(w=>ow.has(w)).length})).sort((a,b)=>b.sc-a.sc).slice(0,4);
  if(e.last&&e.last!==orig)c.push({t:orig,au:(it.au||[])[0]});const pick=c[Math.floor(Math.random()*c.length)];
  if(!pick||!pick.au)return it;return Object.assign(it,{a:[pick.t],au:[pick.au],_var:pick.t,kind:it.kind+' · new sentence, same sounds'})}
/* a preposition card blanks the whole word only (not 'op' inside 'opgeven') */
const gapWord=(ex,cz)=>ex.replace(new RegExp('(^|[^A-Za-zÀ-ÿ])'+cz.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![A-Za-zÀ-ÿ])'),'$1_____');
/* variety (Alex, 2026-12-19: "the sentence changes, perhaps the conjugation as well"):
   - a word has its own example plus extra sentences (NL_WX: [sentence, gap, form]); its card rotates through them;
   - an exercise can have twins (NL_Q[id].vars): the same rule in a new sentence, asked in its place in the review;
   - a mistake comes back in another version each time, and the "try again" in the same batch uses another one too. */
const pickIdx=(n,last)=>{if(n<2)return 0;let k=Math.floor(Math.random()*(n-1));if(last!=null&&k>=last)k++;else if(last==null)k=Math.floor(Math.random()*n);return k};
const WX=w=>[[w.ex,w.cz,w.form||(window.NL_WF||{})[w.nl]||'']].concat((window.NL_WX||{})[w.nl]||[]).filter(e=>e[0]&&e[1]&&e[0].includes(e[1]));
function wGap(w,e,base){const[ex,cz,f]=e,prep=w.kind==='prep'||/\.pr\./.test((base||{}).id||''),pv=/^past of (\S+)/.exec(w.en||'');
  /* a past-tense card's sentence: the hint names the verb and the form, as everywhere else: (lopen, past) */
  const hint=pv?pv[1]+', past':w.en+(f&&f!=='-'?', '+f:'');
  return Object.assign({t:'type',kind:prep?'Preposition':'Word · in context',q:'**'+(prep?gapWord(ex,cz):ex.replace(cz,'_____'))+'**\n\n*('+hint+')*',a:[cz],x:ex+(w.say&&w.say!==w.nl?'\n\n**'+w.say.replace(/, /g,' – ')+'**':'')},base)}
const IDK=['id','_err','_n','_gram','_gid','_st','_word','word','sk','mod','_var'];
const keepIds=(from,to)=>{IDK.forEach(k=>{if(from[k]!=null)to[k]=from[k]});return to};
/* the versions of an exercise: its twins, or (a word exercise) the word's sentences */
function versions(it){const Q=window.NL_Q||{},q=Q[it._gid||it.id]||{};
  if(q.vars&&q.vars.length)return[Object.assign({},q,{vars:undefined})].concat(q.vars).map(v=>Object.assign({},v,{kind:it.kind}));
  const w=it.word||(it._word&&S.srs[it._word])||(q.wd&&(S.srs[q.wd]||null));if(!w)return null;
  const V=WX(w).map(e=>wGap(w,e,{id:it._gid||it.id||''}));
  if(pastForms(w))V.push(pastItem(w,false,{}),pastItem(w,true,{}));
  return V.length>1?V:null}
/* another version than the one just asked (null: there is none) */
const sig=v=>JSON.stringify([v.q,v.o,v.a]);
function altOf(it){const V=versions(it);if(!V)return null;const o=V.filter(v=>sig(v)!==sig(it));if(!o.length)return null;
  return keepIds(it,Object.assign({},o[Math.floor(Math.random()*o.length)],it.kind&&/mistake|review|Every day/i.test(it.kind)?{kind:it.kind}:{}))}
function wordItem(w){const b=w.b||1;const ex=w.ex||'';const cz=w.cz&&ex.includes(w.cz)?w.cz:null;
  /* past-tense cards (Les 1, 3…) always say singular or plural, and alternate between them from one review to the next */
  if(w.vf&&w.vf.length){const k=(w.n||0)%(w.vf.length+1);if(!k)return{t:'type',id:'w:'+w.nl,_word:w.nl,kind:'Verb · '+(b<=1?'new':'box '+b),q:'In Dutch (infinitive): **'+w.en+'**',a:[w.nl].concat(w.alt||[]),x:w.vf.map(v=>v[0]).join('\n\n')};
    const[vx,vc,vfm]=w.vf[k-1];return{t:'type',id:'w:'+w.nl,_word:w.nl,kind:'Verb · '+vfm,q:'**'+vx.replace(vc,'_____')+'**\n\n*('+w.en+', '+vfm+')*',a:[vc],x:vx}}
  const E=WX(w);
  if(pastForms(w)){const r=(w.n||0)%(2+E.length-1);if(r<2||E.length<2)return pastItem(w,r===1,{id:'w:'+w.nl,_word:w.nl});
    return wGap(w,E[r-1],{id:'w:'+w.nl,_word:w.nl,kind:'Past tense · in a sentence'})}
  if((w.kind==='prep'||b>=3)&&cz){const k=pickIdx(E.length,w.vx);w.vx=k;
    return wGap(w,E[k],{id:'w:'+w.nl,_word:w.nl,kind:w.kind==='prep'?'Preposition · '+(b<=1?'new':'box '+b):'Word · in context'})}
  if(b>=5&&w.au)return{t:'type',id:'w:'+w.nl,_word:w.nl,kind:'Word · listen and write',q:'Write the word you hear (with article if it has one).',au:[w.au],a:[w.nl],art:true};
  return{t:'type',id:'w:'+w.nl,_word:w.nl,kind:'Word · '+(b<=1?'new':'box '+b),q:'In Dutch: **'+w.en+'**',a:[w.nl].concat(w.alt||[]),art:true,x:xOf(w)}}
function dueWords(){const d=today();return Object.values(S.srs).filter(w=>AHEAD?!SEEN.has('w:'+w.nl):w.due<=d).sort((a,b)=>a.due-b.due||a.b-b.b).map(wordItem)}
/* starred cards (Alex, 2026-12-11): after a mistake you can star a card. It comes back later in the same batch, first in
   the next review, and for its next two right answers (on different days) the gap is halved. */
const cardOf=it=>it._word?S.srs[it._word]:it._gram?S.gram[it._gram]:it._err?S.errs[it.id]:null;
const STAR={can:it=>!!cardOf(it)||!!(it._st&&it._gid),
  is:it=>{const o=cardOf(it);if(o)return!!o.star;const g=it._st&&S.gram['_st:'+it._st];return!!(g&&(g.fav||{})[it._gid])},
  set:(it,on)=>{const d=today();
    if(!cardOf(it)&&it._st){const g=gramRec(it);g.fav=g.fav||{};if(on)g.fav[it._gid]=2;else delete g.fav[it._gid];if(on&&g.less)g.less=g.less.filter(x=>x!==it._gid);g.ts=Date.now();save();return}
    const o=cardOf(it);if(!o)return;
    if(on){if(o.star)return;o.star=2;if(it._gram&&o.less)o.less=o.less.filter(x=>x!==it._gid);else if(o.less)LESS.set(it,false);if(o.due>d+1){o.sprev=o.due;o.due=d+1}}
    else{delete o.star;delete o.sday;if(o.sprev!=null){o.due=o.sprev;delete o.sprev}}
    o.ts=Date.now();save()}};
/* "show this less often" (Alex, 2026-12-11), the opposite of the star:
   - a word card: its gaps are doubled from now on (a mistake still brings it back tomorrow);
   - a mistake: it leaves the mistakes pile now and only comes back for the two check-backs (~2 and ~6 weeks);
   - a grammar question: only that question is avoided; the topic picks it only when it has nothing else to ask. */
const gramRec=it=>it._st?S.gram['_st:'+it._st]||(S.gram['_st:'+it._st]={seen:[],miss:{}}):it._gram?S.gram[it._gram]:null;
const LESS={can:it=>!!(it._word&&S.srs[it._word]||it._err&&S.errs[it.id]||(it._gram||it._st)&&it._gid),
  is:it=>{if(it._word)return!!(S.srs[it._word]||{}).less;if(it._err)return!!(S.errs[it.id]||{}).less;const g=gramRec(it);return!!(g&&(g.less||[]).includes(it._gid))},
  what:it=>it._word?'it now comes back after twice the usual gap':it._err?'out of your mistakes; it only returns as a check after ~2 and ~6 weeks':'this question is asked only when the topic has no others left',
  set:(it,on)=>{const d=today();
    if(it._word){const w=S.srs[it._word];if(!w)return;if(on){if(w.less)return;w.less=1;delete w.star;w.due=d+Math.max(1,2*(w.due-d))}else{if(!w.less)return;delete w.less;w.due=d+Math.max(1,Math.ceil((w.due-d)/2))}w.ts=Date.now()}
    else if(it._err){const e=S.errs[it.id];if(!e)return;if(on){if(e.less)return;e.less={res:e.res,cb:e.cb,ok:e.ok,due:e.due};delete e.star;if(!(e.res&&e.cb===2)){e.res=true;e.cb=1;e.due=d+jit(14)}}
      else{if(!e.less)return;Object.assign(e,e.less);if(e.cb==null)delete e.cb;delete e.less}e.ts=Date.now()}
    else{const g=gramRec(it);if(!g)return;const L=new Set(g.less||[]);if(on)L.add(it._gid);else L.delete(it._gid);g.less=[...L];g.ts=Date.now()}
    save()}};
function reviewHook(it,ok){const d=today();
  const o0=cardOf(it);if(o0&&o0.sprev!=null&&!it._ahead)delete o0.sprev;
  if(it._ahead&&ok){const o=cardOf(it);if(o){o.ts=Date.now();if(!it._err)o.n=(o.n||0)+1}save();return}
  if(it._word){const w=S.srs[it._word];if(w){w.ts=Date.now();w.n=(w.n||0)+1;if(ok){const late=Math.max(0,d-(w.was??w.due));w.b=Math.min(7,(w.b||1)+1);w.due=d+nextIv(w.b,w.w)+lateBonus(late,w.b)}else{w.w=(w.w||0)+1;w.b=1;w.due=d+1}delete w.was}}
  if(it._err){const e=S.errs[it.id];if(e){e.ts=Date.now();if(it.t==='dict')e.last=it._var||it.a[0];
    if(isCheck(e)){if(ok){if(e.cb===1){e.cb=2;e.due=d+jit(28)}else e.cb=3}else{e.res=false;e.cb=0;e.ok=0;e.n=(e.n||0)+1;e.due=d+1}}
    else if(ok){e.ok=(e.ok||0)+1;if(e.ok>=2){e.res=true;e.cb=1;e.due=d+jit(14)}else e.due=d+jit(3)}else{e.ok=0;e.n=(e.n||0)+1;e.due=d+1}}}
  if(it._st){const k='_st:'+it._st,g=S.gram[k]||(S.gram[k]={seen:[],miss:{}});g.ts=Date.now();g.day=d;g.n=(g.n||0)+1;g.seen=(g.seen||[]).concat(it._gid).slice(-30);if(!ok){g.miss=g.miss||{};g.miss[it._gid]=(g.miss[it._gid]||0)+1}
    if(ok&&g.fav&&g.fav[it._gid]&&g.favday!==d){g.favday=d;if(--g.fav[it._gid]<=0)delete g.fav[it._gid]}}
  if(it._gram){const g=S.gram[it._gram];if(g){g.ts=Date.now();g.n=(g.n||0)+1;g.seen=(g.seen||[]).concat(it._gid).slice(-12);
    if(ok){const late=Math.max(0,d-(g.was??g.due));g.b=Math.min(7,(g.b||1)+1);g.due=d+nextIv(g.b,g.w)+lateBonus(late,g.b);delete g.was}else{g.w=(g.w||0)+1;g.b=1;g.due=d+1;delete g.was;g.miss=g.miss||{};g.miss[it._gid]=(g.miss[it._gid]||0)+1}}}
  if(it._word&&o0&&o0.less&&ok&&!it._ahead&&o0.due>d)o0.due=d+2*(o0.due-d);
  if(o0&&o0.star&&ok&&!it._ahead&&o0.sday!==d&&o0.due>d){o0.due=d+Math.max(1,Math.ceil((o0.due-d)/2));o0.sday=d;if(--o0.star<=0){delete o0.star;delete o0.sday}}
  save()}

/* ---------- action bar ---------- */
const act=$('#act');let actFn=null;
function setAct(label,fn,primary){if(!label){act.hidden=true;actFn=null;return}act.hidden=false;const b=$('button',act);b.textContent=label;b.className='btn wide'+(primary?' go':'');actFn=fn}
$('button',act).onclick=()=>actFn&&actFn();
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&!act.hidden&&actFn&&!(e.target.matches&&e.target.matches('input,textarea,button')))actFn()});

/* ---------- helpers ---------- */
const DAY=['zo','ma','di','wo','do','vr','za'],MND=['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec'];
/* dates: two a week from COURSE.start; from COURSE.every.from on, one session every COURSE.every.days days */
const ymd=t=>{const [y,m,d]=t.split('-').map(Number);return new Date(y,m-1,d)};
function planDate(n){const A=[].concat(CO.every||[]).map(e=>({e,f:C.find(c=>c.id===e.from)})).filter(x=>x.f&&n>=x.f.slot).sort((a,b)=>b.f.slot-a.f.slot)[0];
  if(A){const dt=ymd(A.e.date);dt.setDate(dt.getDate()+(n-A.f.slot)*A.e.days);return dt}
  const [y,m,d]=CO.start.split('-').map(Number);const s=new Date(y,m-1,d);const wk=Math.floor((n-1)/2),slot=(n-1)%2;const dt=new Date(s);dt.setDate(s.getDate()+wk*7+(CO.days[slot]-CO.days[0]));return dt}
const fmt=dt=>DAY[dt.getDay()]+' '+dt.getDate()+' '+MND[dt.getMonth()];
const pct=s=>s&&s[1]?Math.round(100*s[0]/s[1]):null;
function modScore(m){if(!m||!m.sc)return null;const v=Object.values(m.sc).filter(s=>s&&s[1]);if(!v.length)return null;return Math.round(100*v.reduce((a,s)=>a+s[0],0)/v.reduce((a,s)=>a+s[1],0))}
function streak(){let d=today(),n=0;if(!S.days[d])d--;while((S.days[d]||0)>=60){n++;d--}return n}
const mins=s=>Math.round((s||0)/60);
function weekMins(){const d=today(),dow=(new Date().getDay()+6)%7;let t=0;for(let k=0;k<=dow;k++)t+=S.days[d-k]||0;return mins(t)}
function nextModule(){return C.find(c=>READY.has(c.id)&&!(S.mods[c.id]||{}).done)}
function setNav(r){$$('nav.tabs a').forEach(a=>a.setAttribute('aria-current',a.dataset.r===r?'page':'false'))}
function loadModule(id){return new Promise((res,rej)=>{if(window.NL_MOD&&NL_MOD[id])return res(NL_MOD[id]);const s=document.createElement('script');s.src='modules/'+id+'.js?v='+VER;s.onload=()=>NL_MOD&&NL_MOD[id]?res(NL_MOD[id]):rej();s.onerror=rej;document.head.appendChild(s)})}

/* ---------- views ---------- */
let curMod=null;
function route(){stopSeq();slow=0;if(reloadLater){reloadLater=false;S=load();try{fixGloss()}catch(e){}}AHEAD=false;ticking=false;curMod=null;setAct(null);busyItem=false;try{trySmooth()}catch(e){}
  const h=location.hash.replace(/^#\/?/,'').split('/');
  if(h[0]==='m'&&h[1])return viewModule(h[1],h[2]==='end'?-1:h[2]!=null&&h[2]!==''?+h[2]:null);
  if(h[0]==='grammar')return viewGrammar();
  if(h[0]==='review')return viewReview();
  if(h[0]==='words')return viewWords();
  if(h[0]==='progress')return viewProgress();
  if(h[0]==='activity')return viewActivity();
  if(h[0]==='verbs')return viewVerbs();
  return viewHome()}
window.addEventListener('hashchange',route);
/* a tab or home-screen app left open keeps running old code: look for a newer version when the app comes back into view or changes page.
   Between exercises it updates straight away; in the middle of a step it shows a bar instead. */
let newV=null;
const goNew=()=>{location.href=location.pathname+'?u='+newV+location.hash};
function offerNew(){const h=location.hash.replace(/^#\/?/,'').split('/');
  if(!(h[0]==='m'&&h[2]!==undefined)&&h[0]!=='review')return goNew();
  if($('#upd'))return;const b=document.createElement('button');b.id='upd';b.textContent='A newer version of the course is ready · tap to update';b.onclick=goNew;document.body.appendChild(b)}
async function checkVer(){if(!newV){try{const t=await (await fetch('index.html?_='+Date.now(),{cache:'no-store'})).text();const m=/NL_VER='([^']+)'/.exec(t);if(m&&m[1]!==VER)newV=m[1]}catch(e){}}if(newV)offerNew()}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkVer()});
window.addEventListener('hashchange',checkVer);
setTimeout(checkVer,3000);

function viewHome(){setNav('home');const nm=nextModule(),due=askable([...dueErrs(),...dueWords()]).length,held=heldAu();const wk=weekMins(),st=streak();
  const d0=today(),dow=(new Date().getDay()+6)%7;const strip=[0,1,2,3,4,5,6].map(k=>{const d=d0-dow+k,s=S.days[d]||0;return`<div class="dd${s>=60?' on':''}${d===d0?' now':''}"><span>${['M','T','W','T','F','S','S'][k]}</span><i></i></div>`}).join('');
  const doneN=Object.values(S.mods).filter(m=>m.done).length;
  let h=`<section class="hero"><p class="eyebrow">Nederlands · A2 → B2</p><h1>${greet()}</h1>
   <div class="stats"><div><b>${doneN}</b><span>of ${C.length} sessions</span></div><div><b>${Object.values(S.srs).filter(w=>w.b>=2).length}</b><span>words learning</span></div><div><b>${wk}</b><span>min this week</span></div><div><b>${st}</b><span>day streak</span></div><a class="stat-link" href="#/activity" aria-label="Open your practice calendar"><b>📅 ${activeDays().length}</b><span>days practised</span></a></div>
   <div class="week">${strip}</div></section>`;
  if(nm){const id=nm.id,m=S.mods[id];const dt=planDate(nm.slot);
    h+=`<a class="card next" href="#/m/${id}"><p class="eyebrow">${m&&m.step?'Continue':nm.les?'Next: grammar lesson':'Next module'} · ${fmt(dt)}</p><h2><span class="num">${lab(nm)}</span> ${esc(nm.title)}</h2><p class="mut">${esc(nm.en)} · ${esc(nm.gram)}</p><span class="btn go">${m&&m.step?'Resume':'Start'} · ~${nm.les?15:20} min</span></a>`}
  else h+=`<div class="card"><h2>All built modules done 🎉</h2><p class="mut">The next module appears on its planned day. Keep your words fresh with the daily review.</p></div>`;
  h+=`<a class="card rev" href="#/review"><div><h3>Daily review</h3><p class="mut small">${due?due+' cards due: words + your past mistakes':held?'🔇 '+heldTxt(held)+'.':'Nothing due today. Tap to practise ahead of schedule.'}</p></div><span class="badge${due?'':' zero'}">${due}</span></a>`;
  {const V=Object.entries(S.vb||{}).filter(([k])=>k[0]!=='_').map(([k,r])=>r),sol=V.filter(r=>r.lv>=3&&!r.mr&&r.st>=2).length;
   h+=`<a class="card rev" href="#/verbs"><div><h3>Werkwoorden: verb drill</h3><p class="mut small">Any time: every verb so far, in the imperfectum and the perfectum${V.length?` · ${V.length} practised, ${sol} solid`:''}.</p></div><span class="badge zero">🔁</span></a>`}
  CO.phases.forEach(p=>{const mods=C.filter(c=>c.ph===p.id);const dn=mods.filter(c=>(S.mods[c.id]||{}).done).length;
    h+=`<details class="phase"${mods.some(c=>c===nm)||(!nm&&p.id===1)?' open':''}><summary><div><h2>${esc(p.name)}</h2><p class="small mut">${esc(p.goal)}</p></div><span class="pp">${dn}/${mods.length}</span></summary><ol class="mods">`+
     mods.map(c=>{const id=c.id,m=S.mods[id]||{},ready=READY.has(id),sc=modScore(m);
      return `<li class="${m.done?'done':ready?'ready':'later'}${c.les?' les':''}">${ready?`<a href="#/m/${id}">`:'<div>'}<span class="num">${lab(c)}</span><span class="t"><b>${esc(c.title)}</b><small>${esc(c.gram)}</small></span><span class="r">${m.done?'✓ '+(sc!=null?sc+'%':''):ready?(m.step?'in progress':fmt(planDate(c.slot))):fmt(planDate(c.slot))}</span>${ready?'</a>':'</div>'}</li>`}).join('')+'</ol></details>'});
  view.innerHTML=h;window.scrollTo(0,0)}
/* ----- practice calendar (Alex, 2026-12-11): every day with activity, month by month ----- */
const MONTHS=['januari','februari','maart','april','mei','juni','juli','augustus','september','oktober','november','december'];
const activeDays=()=>Object.keys(S.days).map(Number).filter(d=>(S.days[d]||0)>=60).sort((a,b)=>a-b);
const hm=s=>{const m=mins(s);return m>=60?Math.floor(m/60)+' h '+(m%60)+' min':m+' min'};
function viewActivity(){setNav('');const A=activeDays(),d0=today(),fin={};
  C.forEach(c=>{const m=S.mods[c.id];if(m&&m.done){const d=dayOf(m.done);(fin[d]=fin[d]||[]).push(nameOf(c))}});
  const lvl=d=>{const v=S.days[d]||0,m=mins(v);return v<60?0:m<15?1:m<45?2:3};
  const ymOf=d=>{const t=dayDate(d);return[t.getUTCFullYear(),t.getUTCMonth()]};
  const first=ymOf(A.length?A[0]:d0),months=[];let[y,m]=ymOf(d0);
  while(y>first[0]||(y===first[0]&&m>=first[1])){months.push([y,m]);m--;if(m<0){m=11;y--}}
  const tot=A.reduce((a,d)=>a+(S.days[d]||0),0);
  const block=([y,m])=>{const start=Math.round(Date.UTC(y,m,1)/DAYMS),n=new Date(Date.UTC(y,m+1,0)).getUTCDate(),lead=(new Date(Date.UTC(y,m,1)).getUTCDay()+6)%7;
    const days=[...Array(n).keys()].map(k=>start+k),act=days.filter(d=>lvl(d)),sec=act.reduce((a,d)=>a+(S.days[d]||0),0);
    const cells=Array(lead).fill('<span class="cd pad"></span>').concat(days.map(d=>{const f=fin[d];
      const lb=fmt(locDay(d))+(lvl(d)?' · '+mins(S.days[d])+' min':' · no practice')+(f?' · finished '+f.join(', '):'');
      return `<button type="button" class="cd l${lvl(d)}${d===d0?' now':''}${f?' fin':''}${d>d0?' fut':''}" data-lab="${esc(lb)}" aria-label="${esc(lb)}">${dayDate(d).getUTCDate()}</button>`})).join('');
    return `<section class="cal"><h2>${MONTHS[m]} ${y}</h2><p class="small mut">${act.length} day${act.length===1?'':'s'} · ${hm(sec)}</p>
      <div class="cgrid">${['ma','di','wo','do','vr','za','zo'].map(w=>`<span class="cw">${w}</span>`).join('')}${cells}</div><p class="cday small" aria-live="polite">Tap a day for details.</p></section>`};
  view.innerHTML=`<div class="card"><p class="eyebrow">Your practice</p><h1>Calendar</h1>
    <p>${A.length?`<b>${A.length} day${A.length===1?'':'s'} practised</b> since ${fmt(locDay(A[0]))} · ${hm(tot)} in total.`:'No practice yet: finish a session or a review and it shows up here.'}</p>
    <p class="small mut">A day counts from one minute of practice in a session or the review.</p>
    <div class="clegend small"><span><i class="cd l1"></i>under 15 min</span><span><i class="cd l2"></i>15–44 min</span><span><i class="cd l3"></i>45 min or more</span><span><i class="cd fin"></i>finished a session</span></div>
    ${months.map(block).join('')}<a class="btn" href="#/">Back</a></div>`;
  $$('.cal').forEach(sec=>$$('.cd[data-lab]',sec).forEach(b=>b.onclick=()=>{$$('.cd.sel',view).forEach(x=>x.classList.remove('sel'));b.classList.add('sel');$('.cday',sec).textContent=b.dataset.lab}));
  window.scrollTo(0,0)}
function greet(){const h=new Date().getHours();return h<12?'Goedemorgen!':h<18?'Goedemiddag!':'Goedenavond!'}

/* ----- module player ----- */
/* flow 1 (modules 1–5): grammar after the texts. flow 2 (from module 6): the new grammar is explained first ('intro', with a few easy
   checks), so nothing is tested before it is taught; the 'gram' step is then practice. Lessons (kind 'les') have their own steps. */
const ST1=[['warm','Opwarmen'],['words','Woorden'],['read','Lezen'],['listen','Luisteren'],['gram','Grammatica'],['write','Schrijven'],['speak','Spreken'],['end','Klaar']];
const ST2=[['warm','Opwarmen'],['intro','Uitleg'],['words','Woorden'],['read','Lezen'],['listen','Luisteren'],['gram','Oefenen'],['write','Schrijven'],['speak','Spreken'],['end','Klaar']];
const STL=[['disc','Ontdekken'],['learn','Uitleg'],['prac','Oefenen'],['words','Vormen'],['write','Gebruiken'],['end','Klaar']];
async function viewModule(id,stepArg){setNav('home');view.innerHTML='<p class="mut" style="padding:40px 0">Loading…</p>';let M;
  try{M=await loadModule(id)}catch(e){view.innerHTML='<div class="card"><h2>Module not available yet</h2><p><a href="#/">Back</a></p></div>';return}
  curMod=id;ticking=true;const st=S.mods[id]||(S.mods[id]={ts:Date.now(),step:0,sc:{},ms:0});
  const STEPS=M.kind==='les'?STL:M.flow===2?ST2:ST1;const CM=C.find(c=>c.id===id)||{n:M.n,les:M.les};
  let step=stepArg!=null?(stepArg<0?STEPS.length-1:Math.min(stepArg,STEPS.length-1)):(st.done?0:Math.min(st.step||0,STEPS.length-1));
  const nxt=()=>go(step+1),nxl='Next: '+(STEPS[step+1]||['',''])[1];
  const go=k=>{step=k;st.step=Math.max(st.step||0,k);sessionDay(id);if(k>=STEPS.length-1&&!st.done)st.done=Date.now();st.ts=Date.now();save();location.hash='#/m/'+id+'/'+k};
  const head=()=>`<div class="mhead"><a href="#/" class="back" aria-label="Back to overview">←</a><div><p class="eyebrow">${nameOf(CM)} · ${esc(M.lvl)}</p><h1>${esc(M.title)}</h1></div></div>
    <ol class="steps">${STEPS.map((s,k)=>`<li class="${k<step?'ok':k===step?'cur':''}${k<=(st.step||0)||st.done?' reach':''}"><a href="#/m/${id}/${k}" ${k<=(st.step||0)||st.done?'':'tabindex="-1" aria-disabled="true"'}><i></i><span>${s[1]}</span></a></li>`).join('')}</ol>`;
  view.innerHTML=head()+'<section id="stage"></section>';const stage=$('#stage');window.scrollTo(0,0);
  const sc=(k,v)=>{if(!v||!v[1])return;st.sc[k]=v;st.ts=Date.now();save()};
  const kind=STEPS[step][0];
  if(kind==='warm'){
    const fb=M.feedback;const goals=M.goals||[];
    let h=`<div class="card"><h2>In this module</h2><ul class="goals">${goals.map(g=>'<li>'+esc(g)+'</li>').join('')}</ul><p class="small mut">${M.flow===2?'New grammar explained first · words · reading · listening + dictation · grammar practice · writing · speaking':'Words · reading · listening + dictation · grammar · writing · speaking'}. About 20 minutes; your place is saved at every step.</p></div>`;
    const corr=fb&&fb.items?fb.items.map(f=>`<div class="corr"><p class="you"><s>${esc(f.you)}</s></p><p class="better">${esc(f.better)}</p><p class="small mut">${md(f.why).replace(/^<p>|<\/p>$/g,'')}</p></div>`).join(''):'';
    let mk=[];
    if(fb&&fb.text){mk=[...fb.text.matchAll(MARK)].map(m=>({t:m[1],c:m[2],fix:m[3],why:m[4]}));
      const plain=fb.text.replace(MARK,'$1'),used=[...new Set(mk.map(m=>m.c))],full=mk.length&&mk.every(m=>m.fix!==undefined);
      let k=0;const marked=esc(fb.text).replace(MARK,(m,t,c)=>`<span class="ec" role="button" tabindex="0" data-k="${k++}">${t}<sup>${esc(c)}</sup></span>`).replace(/\n/g,'<br>');
      /* corrected version: built from the marks, so every change is visible and explained */
      const fixed=full?esc(fb.text.replace(MARK,(m,t,c,f)=>f?'\u0001'+f+'\u0002':'')).replace(/ +([.,!?])/g,'$1').replace(/\u0001/g,'<ins>').replace(/\u0002/g,'</ins>'):fb.better?esc(fb.better):'';
      const prevW=(fb.for||[])[0],rev=prevW&&S.writing[prevW]&&S.writing[prevW].rev;
      h+=`<div class="card fbcard"><h2>Your writing, marked</h2>${fb.note?md(fb.note):''}<p class="small mut">Each code marks a mistake. Try to fix them yourself first: that's how you remember the rule. Stuck? Tap a marked part to see what's wrong and the fix. Then compare with the corrected version.</p>
        <dl class="codes">${used.map(c=>`<div><dt>${esc(c)}</dt><dd>${esc(CODES[c]||'')}</dd></div>`).join('')}</dl><p class="mtext">${marked}</p><div class="ecx" id="ecx" hidden></div>
        <textarea id="fbt" rows="6" lang="nl" spellcheck="false">${esc(rev||plain)}</textarea><div class="row"><button class="btn sm ghost" type="button" id="fbs">Show the corrections</button></div><div id="fbc" hidden>${fixed?`<h3>Your text, corrected</h3><p class="wtext fixed">${fixed}</p>${full?'<p class="small mut">Green = changed.</p>':''}`:''}${corr?'<h3>The main points</h3>'+corr:''}</div></div>`}
    else if(fb&&fb.items&&fb.items.length)h+=`<div class="card fbcard"><h2>Feedback on your writing</h2>${fb.note?md(fb.note):''}${corr}</div>`;
    const wg=dueGram().slice(0,2),warm=pickErrs(dueErrs(),5).concat(wg,strandItems(1,wg.map(g=>g._gid)),shuffle(dueWords()).slice(0,5)).concat((M.personal||[]).map((p,k)=>Object.assign({id:id+'.p.'+k,kind:'Made for you'},p)));
    const bindFb=()=>{const x=$('#ecx');$$('.mtext .ec').forEach(e=>{const show=()=>{const m=mk[+e.dataset.k],on=!e.classList.contains('on');$$('.mtext .ec.on').forEach(o=>o.classList.remove('on'));x.hidden=!on;if(!on)return;e.classList.add('on');
        x.innerHTML=`<p><b class="code">${esc(m.c)}</b> <span class="mut">${esc(CODES[m.c]||'')}</span></p>${m.fix!==undefined?`<p class="fx"><s>${esc(m.t)}</s> → ${m.fix?`<b>${esc(m.fix)}</b>`:'<i>(leave it out)</i>'}</p>`:''}${m.why?`<div class="small">${md(m.why)}</div>`:''}`};
      e.onclick=show;e.onkeydown=ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();show()}}});
      const b=$('#fbs');if(!b)return;b.onclick=()=>{const prevW=(fb.for||[])[0];if(prevW&&S.writing[prevW]){S.writing[prevW].rev=$('#fbt').value;S.writing[prevW].revts=Date.now();save()}$('#fbc').hidden=false;b.hidden=true;$('#fbc').scrollIntoView({behavior:'smooth'})}};
    if(warm.length){h+=`<div class="card"><h2>Warm-up</h2><p class="small mut">${warm.length} quick questions: your recent mistakes and words that are due. Retrieval first, new material after.</p><div id="run"></div></div>`;stage.innerHTML=h;bindFb();
      runItems($('#run'),warm,{retry:true,review:reviewHook,onDone:()=>{$('#run').innerHTML='<p class="good-t">✓ Warm-up done</p>';setAct(nxl,nxt,true)}})}
    else{stage.innerHTML=h;bindFb();setAct('Start: '+STEPS[1][1],nxt,true)}}
  else if(kind==='words'){const W=M.words,P=(M.preps||[]).map(x=>Object.assign({kind:'prep'},x));
    stage.innerHTML=`<div class="card"><h2>${M.kind==='les'?'The forms to remember':'New words'}</h2><p class="small mut">${M.kind==='les'?'Listen, say each form out loud with its example. Then recall them from memory: they also go into your daily review, so they come back until you know them.':'Listen, say each word out loud, and read the example. Then you\'ll recall them from memory.'}</p>${speedBtn()}<div class="wl">${W.map((w,k)=>`<div class="w"><button class="pbtn" type="button" data-a="${k}" aria-label="Listen">${icoPlay}</button><div><p><b>${esc(w.nl)}</b> <span class="mut">· ${esc(w.en)}</span></p>${w.say&&w.say!==w.nl?`<p class="small"><b>${esc(w.say.replace(/, /g,' – '))}</b></p>`:''}<p class="ex">${esc(w.ex)}</p></div></div>`).join('')}</div>${P.length?`<h3 class="vc">Vaste combinaties</h3><p class="small mut">Verbs and adjectives that always take the same preposition. Learn them as one block: you'll be asked for the preposition.</p><div class="wl">${P.map((w,k)=>`<div class="w"><button class="pbtn" type="button" data-q="${k}" aria-label="Listen">${icoPlay}</button><div><p><b>${esc(w.nl)}</b> <span class="mut">· ${esc(w.en)}</span></p>${w.say&&w.say!==w.nl?`<p class="small"><b>${esc(w.say.replace(/, /g,' – '))}</b></p>`:''}<p class="ex">${esc(w.ex)}</p></div></div>`).join('')}</div>`:''}</div><div class="card" id="runc" hidden><h2>Recall</h2><div id="run"></div></div>`;
    bindSpeed(stage);$$('[data-a]',stage).forEach(b=>b.onclick=async()=>{const w=W[+b.dataset.a];await play(w.au,rate(),b);if(w.aux)await play(w.aux,rate(),b)});
    $$('[data-q]',stage).forEach(b=>b.onclick=async()=>{const w=P[+b.dataset.q];await play(w.au,rate(),b);if(w.aux)await play(w.aux,rate(),b)});
    setAct('I\'ve studied these → recall',()=>{$('#runc').hidden=false;$('.wl',stage).closest('.card').classList.add('fold');$('#runc').scrollIntoView({behavior:'smooth'});
      const items=shuffle(W.map((w,k)=>{const cz=w.cz&&w.ex.includes(w.cz)?w.cz:null;
        return k%2&&cz?{t:'type',id:id+'.w.'+k,word:w,q:'**'+w.ex.replace(cz,'_____')+'**\n\n'+glo(w),a:[cz],x:xOf(w),kind:'Fill the gap'}
                     :{t:'type',id:id+'.w.'+k,word:w,q:'In Dutch: **'+w.en+'**',a:[w.nl],art:true,x:xOf(w),kind:'Recall'}}).map(it=>pastForms(it.word)&&it.kind==='Recall'?pastItem(it.word,false,{id:it.id,word:it.word}):it).concat(
        P.map((w,k)=>({t:'type',id:id+'.pr.'+k,word:w,q:'**'+gapWord(w.ex,w.cz)+'**\n\n*('+w.en+')*',a:[w.cz],x:w.ex,kind:'Preposition'}))));
      runItems($('#run'),items,{retry:true,sk:'words',mod:id,star:RSTAR,less:RLESS,onDone:s=>{sc('words',s);addWords(id,W.concat(P));$('#run').innerHTML=`<p class="good-t">✓ ${Math.round(s[0])}/${s[1]} right first time. These words are now in your daily review.</p>`;setAct(nxl,nxt,true)}})})}
  else if(kind==='read'){const R=M.read;
    stage.innerHTML=`<div class="card read"><p class="eyebrow">${esc(R.type||'Text')}</p><h2>${esc(R.title)}</h2>${R.intro?`<p class="small mut">${esc(R.intro)}</p>`:''}<div class="row">${R.au?`<button class="btn sm ghost" type="button" id="rau">${icoPlay} Read along</button>${speedBtn()}`:''}<span class="small mut">Tap underlined words for a translation.</span></div><article class="txt">${md(R.text)}</article></div><div class="card"><h2>Questions</h2><p class="small mut">Answer from the text. You can scroll back up.</p><div id="run"></div></div>`;
    bindGloss(stage);bindSpeed(stage);readCtl($('#rau'),R.au);
    runItems($('#run'),R.qs.map((q,k)=>Object.assign({id:id+'.r.'+k},q)),{sk:'read',mod:id,onDone:s=>{sc('read',s);$('#run').innerHTML=`<p class="good-t">✓ ${s[0]}/${s[1]} correct.</p>`+(R.after?md(R.after):'');setAct(nxl,nxt,true)}})}
  else if(kind==='listen'){const L=M.listen;
    stage.innerHTML=`<div class="card"><p class="eyebrow">${esc(L.type||'Listening')}</p><h2>${esc(L.title)}</h2>${L.intro?`<p class="small">${esc(L.intro)}</p>`:''}<p class="small mut">Listen once without reading, then a second time if you need it. The transcript appears after the questions.</p><div class="row"><button class="btn ghost" type="button" id="lall">${icoPlay} Play</button><button class="btn ghost" type="button" id="lpause" hidden>${icoPause} Pause</button>${speedBtn()}<span class="small mut" id="lcount"></span></div><div id="tr" hidden></div></div><div class="card"><h2>Questions</h2><div id="run"></div></div>`;
    bindSpeed(stage);let plays=0;const lb=$('#lall');
    const pb=$('#lpause');pb.onclick=()=>{pb.innerHTML=pauseSeq()?icoPlay+' Resume':icoPause+' Pause'};
    lb.onclick=async()=>{if(lb.classList.contains('playing')){stopSeq();return}plays++;$('#lcount').textContent='played '+plays+'×';
      lb.innerHTML='■ Stop';pb.hidden=false;pb.innerHTML=icoPause+' Pause';await playSeq(L.lines.map(l=>l.au),lb,250);
      if(!lb.classList.contains('playing')){lb.innerHTML=icoPlay+' Play again';pb.hidden=true}};
    const showTr=()=>{const t=$('#tr');t.hidden=false;t.innerHTML='<h3>Transcript</h3>'+L.lines.map((l,k)=>`<p class="tl"><button class="pbtn sm" type="button" data-l="${k}" aria-label="Replay">${icoPlay}</button>${l.who?`<b>${esc(l.who)}:</b> `:''}${inline(l.t)}</p>`).join('');bindGloss(t);$$('[data-l]',t).forEach(b=>b.onclick=()=>play(L.lines[+b.dataset.l].au,rate(),b))};
    /* in the module the whole recording is above; lau (the relevant lines) is kept so the error bank can replay just that part later */
    const qs=L.qs.map((q,k)=>Object.assign({id:id+'.l.'+k},q,{lau:(q.l||[]).map(n=>L.lines[n].au)}));
    runItems($('#run'),qs,{sk:'listen',mod:id,onDone:s=>{sc('listen',s);showTr();
      const D=(L.dict||[]).map((n,k)=>({t:'dict',id:id+'.d.'+k,au:[L.lines[n].au],a:[L.lines[n].t.replace(/\{([^{}|]+)\|[^{}]+\}/g,'$1')],kind:'Dictation · sentence '+(k+1)+' of '+L.dict.length,q:'Listen and write the sentence exactly. Replay as often as you need.'}));
      if(!D.length){setAct(nxl,nxt,true);return}
      $('#run').innerHTML=`<p class="good-t">✓ ${s[0]}/${s[1]} correct. Now a short dictation (dictee): it trains your ear and your spelling at the same time.</p><div id="run2"></div>`;
      runItems($('#run2'),D,{sk:'dict',mod:id,onDone:s2=>{sc('dict',s2);$('#run2').innerHTML=`<p class="good-t">✓ Dictation: ${Math.round(s2[0])}/${s2[1]}. Read the transcript above and replay any line you missed.</p>`;setAct(nxl,nxt,true)}})}})}
  else if(kind==='intro'){const G=M.gram;
    stage.innerHTML=`<div class="card gram"><p class="eyebrow">New grammar · read this first</p><h2>${esc(G.title)}</h2>${md(G.explain)}</div>${G.check&&G.check.length?`<div class="card"><h2>Quick check</h2><p class="small mut">Just to see if the rule landed. More practice follows after the texts.</p><div id="run"></div></div>`:''}`;
    if(G.check&&G.check.length)runItems($('#run'),G.check.map((q,k)=>Object.assign({id:id+'.c.'+k},q)),{retry:true,sk:'gram',mod:id,onDone:()=>{$('#run').innerHTML='<p class="good-t">✓ Got it. You\'ll meet this grammar in the texts now.</p>';setAct(nxl,nxt,true)}});else setAct(nxl,nxt,true)}
  else if(kind==='gram'||kind==='prac'){const G=kind==='prac'?{title:M.title,items:M.practice}:M.gram;const again=M.flow===2||kind==='prac';
    const rule=kind==='prac'?(M.chunks||[]).map(c=>`<h3>${esc(c.title)}</h3>${md(c.explain)}`).join(''):md(G.explain);
    stage.innerHTML=again?`<div class="card"><p class="eyebrow">Grammar practice</p><h2>${esc(G.title)}</h2><details class="useful"><summary>The rule again</summary><div class="gram">${rule}</div></details><p class="small mut">From easy to harder. Wrong answers come back at the end of the round.</p><div id="run"></div></div>`
      :`<div class="card gram"><p class="eyebrow">Grammar</p><h2>${esc(G.title)}</h2>${md(G.explain)}</div><div class="card"><h2>Practice</h2><p class="small mut">Wrong answers come back at the end of the round.</p><div id="run"></div></div>`;
    runItems($('#run'),G.items.map((q,k)=>Object.assign({id:id+'.g.'+k},q)),{retry:true,sk:'gram',mod:id,onDone:s=>{sc('gram',s);$('#run').innerHTML=`<p class="good-t">✓ ${Math.round(s[0])}/${s[1]} right first time.</p>`;setAct(nxl,nxt,true)}})}
  else if(kind==='disc'){const D=M.discover;
    stage.innerHTML=`<div class="card"><h2>In this lesson</h2><ul class="goals">${(M.goals||[]).map(g=>'<li>'+esc(g)+'</li>').join('')}</ul><p class="small mut">A focused grammar lesson: discover → explanation in small steps → practice → learn the forms → use them. About 15 minutes.</p></div>
      <div class="card read"><p class="eyebrow">Discover</p><h2>${esc(D.title)}</h2>${D.intro?`<p class="small mut">${esc(D.intro)}</p>`:''}<div class="row">${D.au?`<button class="btn sm ghost" type="button" id="rau">${icoPlay} Listen</button>${speedBtn()}`:''}</div><article class="txt">${md(D.text)}</article></div><div class="card"><h2>What do you notice?</h2><div id="run"></div></div>`;
    bindGloss(stage);bindSpeed(stage);readCtl($('#rau'),D.au);
    runItems($('#run'),D.qs.map(q=>Object.assign({},q)),{onDone:()=>{$('#run').innerHTML='<p class="good-t">✓ Now the rule, step by step.</p>';setAct(nxl,nxt,true)}})}
  else if(kind==='learn'){const CH=M.chunks;
    stage.innerHTML=CH.map((c,k)=>`<div class="card gram" id="ch${k}" ${k?'hidden':''}><p class="eyebrow">Step ${k+1} of ${CH.length}</p><h2>${esc(c.title)}</h2>${md(c.explain)}<div class="chk" id="cr${k}"></div></div>`).join('');bindGloss(stage);
    const runC=k=>{const box=$('#ch'+k);box.hidden=false;if(k)box.scrollIntoView({behavior:'smooth'});
      runItems($('#cr'+k),CH[k].items.map((q,j)=>Object.assign({id:id+'.c'+k+'.'+j},q)),{retry:true,sk:'gram',mod:id,onDone:()=>{$('#cr'+k).innerHTML='<p class="good-t">✓ Step '+(k+1)+' done</p>';
        if(k+1<CH.length)setAct('Next step',()=>{setAct(null);runC(k+1)},true);else setAct(nxl,nxt,true)}})};runC(0)}
  else if(kind==='write'){const Wr=M.write,prev=S.writing[id];
    stage.innerHTML=`<div class="card"><p class="eyebrow">Writing · ${esc(Wr.type||'')}</p><h2>${esc(Wr.title||'Schrijfopdracht')}</h2><div class="task">${md(Wr.task)}</div>${Wr.en?`<p class="small mut">${esc(Wr.en)}</p>`:''}
      ${Wr.useful?`<details class="useful"><summary>Useful phrases</summary><ul>${Wr.useful.map(u=>'<li>'+esc(u)+'</li>').join('')}</ul></details>`:''}
      <div id="chk" class="chkbox"><h3>Check your own text</h3><p class="small mut">Your text should do all of this. Keep the list in mind while you write, then tick each point.</p><ul class="checks">${Wr.check.map((c,k)=>`<li><label><input type="checkbox" data-k="${k}"> ${md(c).replace(/^<p>|<\/p>$/g,'')}</label></li>`).join('')}</ul><p class="small mut" id="chkn" hidden>Something missing? Fix it now, then compare with a model answer.</p></div>
      <textarea id="wt" rows="9" lang="nl" spellcheck="false" placeholder="Schrijf hier…">${esc(prev?prev.text:'')}</textarea><p class="small mut"><span id="wc">0</span> words · aim for ${Wr.min}–${Wr.max}. Write first, look things up after.</p>
      <div id="mdl" hidden><h3>Model answer</h3><div class="model">${md(Wr.model)}</div><p class="small">Your text is saved and synced. When Claude builds a new module from your synced progress, that module opens with personal feedback on it. Want feedback right now? <button class="linkbtn" type="button" id="cp">Copy a feedback request</button> and paste it into Claude.</p></div></div>`;
    const ta=$('#wt'),wc=()=>{const n=(ta.value.match(/\S+/g)||[]).length;const el=$('#wc');if(el)el.textContent=n;return n};wc();
    const store=()=>{S.writing[id]={ts:Date.now(),task:Wr.task,text:ta.value,words:wc()};save()};
    let t;ta.addEventListener('input',()=>{wc();clearTimeout(t);t=setTimeout(store,800)});
    let phase=prev&&prev.text?1:0;const adv=()=>{if(phase===0){if(wc()<Math.min(10,Wr.min)){ta.focus();return}store();$('#chkn').hidden=false;phase=1;setAct('Compare with a model',adv,true);$('#chk').scrollIntoView({behavior:'smooth'})}
      else if(phase===1){store();$('#mdl').hidden=false;phase=2;setAct(nxl,nxt,true);$('#mdl').scrollIntoView({behavior:'smooth'})}};
    if(phase===1){$('#chkn').hidden=false;setAct('Compare with a model',adv,true)}else setAct('I\'m done writing',adv);
    stage.addEventListener('click',e=>{if(e.target.id!=='cp')return;const p=`Ik leer Nederlands (A2 → B1). Wil je mijn tekst corrigeren? Geef per fout: wat ik schreef, de verbeterde versie, en een korte uitleg in het Engels. Geef daarna een verbeterde versie van de hele tekst en een schatting van het niveau (A2/B1/B2).\n\nOpdracht: ${Wr.task}\n\nMijn tekst:\n${ta.value}`;
      (navigator.clipboard?navigator.clipboard.writeText(p):Promise.reject()).then(()=>{e.target.textContent='Copied ✓'}).catch(()=>{ta.select()})})}
  else if(kind==='speak'){const Sp=M.speak;const lines=Sp.lines;
    stage.innerHTML=`<div class="card"><p class="eyebrow">Speaking · shadowing</p><h2>Say it like a Dutch speaker</h2>${md(Sp.tip||'')}<p class="small mut">For each sentence: listen → record yourself → compare. Copy the melody and rhythm, not just the words. Then do the speaking task out loud.</p>${speedBtn()}<div class="sh">${lines.map((l,k)=>`<div class="shl"><p>${inline(l.t)}</p><div class="row"><button class="btn sm ghost" type="button" data-p="${k}">${icoPlay} Listen</button><button class="btn sm ghost rec" type="button" data-r="${k}">● Record</button><button class="btn sm ghost" type="button" data-m="${k}" hidden>▶ Me</button></div></div>`).join('')}</div>
      ${Sp.func?`<div class="task func"><p class="eyebrow">Useful in real life</p><h3>${esc(Sp.func.title)}</h3>${Sp.func.tip?md(Sp.func.tip):''}<div class="wl">${Sp.func.phrases.map((f,k)=>`<div class="w"><button class="pbtn" type="button" data-f="${k}" aria-label="Listen">${icoPlay}</button><div><p><b>${esc(f.nl)}</b></p><p class="ex">${esc(f.en)}</p></div></div>`).join('')}</div></div>`:''}
      ${Sp.task?`<div class="task"><h3>Speaking task</h3>${md(Sp.task)}<div class="row"><button class="btn sm ghost rec" type="button" data-r="task">● Record (max 90 s)</button><button class="btn sm ghost" type="button" data-m="task" hidden>▶ Me</button></div></div>`:''}
      <div class="task"><h3>Practise the conversation with Claude</h3><p class="small mut">Copies a role-play prompt. Paste it into the Claude app and answer in Dutch (typing or by voice). Claude plays the other person and gives a short correction after each turn.</p><div class="row"><button class="btn sm ghost" type="button" id="rp">Copy role-play prompt</button></div></div></div>`;
    bindSpeed(stage);bindGloss(stage);const recs={};let mr=null,cur=null;
    if(Sp.func)$$('[data-f]',stage).forEach(b=>b.onclick=()=>play(Sp.func.phrases[+b.dataset.f].au,rate(),b));
    $('#rp').onclick=e=>{const role=Sp.role||('Een gesprek over dit onderwerp: '+String(Sp.task||M.title).replace(/[*=]/g,''));
      const ph=Sp.func?Sp.func.phrases.map(f=>'- '+f.nl).join('\n'):'';
      const p=`Ik leer Nederlands (niveau ${M.lvl}, doel B1). Doe een rollenspel met mij, in het Nederlands.\n\nSituatie: ${role}\n\nRegels:\n- Jij speelt de andere persoon. Begin jij het gesprek.\n- Spreek eenvoudig Nederlands op mijn niveau, 1 tot 3 zinnen per beurt, en wacht dan op mijn antwoord.\n- Als ik fouten maak: zet na je antwoord één korte regel in het Engels met de belangrijkste correctie.\n- Na ongeveer 8 beurten: stop en geef me 3 tips in het Engels.${ph?'\n\nLaat me deze zinnen gebruiken:\n'+ph:''}`;
      (navigator.clipboard?navigator.clipboard.writeText(p):Promise.reject()).then(()=>{e.target.textContent='Copied ✓'}).catch(()=>{e.target.textContent='Copy failed: allow clipboard access'})};
    $$('[data-p]',stage).forEach(b=>b.onclick=()=>play(lines[+b.dataset.p].au,rate(),b));
    $$('[data-m]',stage).forEach(b=>b.onclick=()=>recs[b.dataset.m]&&play(recs[b.dataset.m],1,b));
    $$('[data-r]',stage).forEach(b=>b.onclick=async()=>{const k=b.dataset.r;
      if(mr&&cur===k){mr.stop();return}if(mr)mr.stop();
      if(!navigator.mediaDevices||!window.MediaRecorder){b.textContent='Recording not supported here: say it aloud 3×';return}
      try{stopAudio();const s=await navigator.mediaDevices.getUserMedia({audio:true});const ch=[];mr=new MediaRecorder(s);cur=k;mr.ondataavailable=e=>ch.push(e.data);
        mr.onstop=()=>{s.getTracks().forEach(t=>t.stop());recs[k]=URL.createObjectURL(new Blob(ch,{type:mr.mimeType||'audio/mp4'}));mr=null;cur=null;b.classList.remove('on');b.textContent='● Again';$(`[data-m="${k}"]`,stage).hidden=false;play(recs[k],1,$(`[data-m="${k}"]`,stage))};
        mr.start();b.classList.add('on');b.textContent='■ Stop';setTimeout(()=>{if(mr&&cur===k)mr.stop()},k==='task'?90000:12000)}catch(e){b.textContent='Microphone blocked: say it aloud 3×'}});
    setAct('Finish module',()=>{st.sc.speak=[1,1];go(STEPS.length-1)},true)}
  else{ticking=false;const sc2=st.sc||{};const rows=Object.entries(sc2).filter(([k,v])=>k!=='speak'&&v&&v[1]).map(([k,v])=>`<tr><td>${SKILL[k]}</td><td><div class="meter"><i style="width:${pct(v)}%"></i></div></td><td>${pct(v)}%</td></tr>`).join('');
    const open=Object.values(S.errs).filter(e=>e.mod===id&&!e.res).length;const nx=C[C.findIndex(c=>c.id===id)+1];
    stage.innerHTML=`<div class="card"><h2>Klaar! ${nameOf(CM)} done 🎉</h2><p class="mut">${mins((st.ms||0)/1000)} minutes · score ${modScore(st)??'–'}%</p><table class="scores">${rows}</table>
      <p>${open?`<b>${open} mistakes</b> from this module went into your error bank. They come back in the daily review and the next warm-up until you get them right twice.`:'No mistakes to bank. Sterk!'}</p>
      ${M.extra?`<h3>Extra input (optional)</h3>${md(M.extra)}`:''}
      ${nx?`<p class="small mut">Next: ${nameOf(nx).toLowerCase()} · ${esc(nx.title)} (${fmt(planDate(nx.slot))}). In between: 5–10 min daily review.</p>`:''}</div>`;
    setAct('Back to overview',()=>{location.hash='#/'},true)}
}
/* tap an underlined word: its translation, plus "+ Add to my review" (Alex, 2026-12-13). The card asks the translation;
   the sentence it came from is kept as its example, so from box 3 it's asked as a gap in that sentence. */
/* a review card for an underlined word, in its dictionary form: nouns with de/het (the text's form, e.g. a plural, is
   asked as a gap in the text sentence), verbs with gaps in several tenses (vf), other words in their base form */
function glossCard(src,en0,ex,base){const L=(window.NL_GL||{})[src]||{},ok=ex&&ex.length<=160&&ex.includes(src);
  const c=Object.assign({},base,{nl:L.nl||src,en:L.en||en0,ex:ok?ex:'',cz:ok?src:'',mine:1,src});
  if(L.form)c.form=L.form;else if(ok&&L.nl&&src!==L.nl&&src!==L.nl.replace(ART,''))c.form='-';
  if(L.vf)c.vf=L.vf;if(L.alt)c.alt=L.alt;return c}
/* cards added before the dictionary existed (as the word appeared in the text): move them to the dictionary form, keep their schedule */
function fixGloss(){const G=window.NL_GL||{};let ch=0;
  Object.values(S.srs).filter(w=>w.mine&&!w.src&&G[w.nl]).forEach(w=>{const c=glossCard(w.nl,w.en,w.ex,{ts:Date.now(),b:w.b,due:w.due,n:w.n,w:w.w,mod:w.mod,star:w.star,less:w.less});
    dropCard(w.nl);if(!S.srs[c.nl])S.srs[c.nl]=c;ch=1});if(ch)save()}
function bindGloss(root){$$('.gl',root).forEach(b=>b.onclick=e=>{e.stopPropagation();$$('.gtip').forEach(t=>t.remove());
  const src=b.textContent.trim(),L=(window.NL_GL||{})[src]||{},nl=L.nl||src,en=L.en||b.dataset.g,par=(b.closest('p,li,blockquote,td')||b.parentNode).textContent.replace(/\s+/g,' ');
  const ex=(par.match(/[^.!?]*[.!?]?/g)||[]).map(x=>x.trim()).find(x=>x.includes(src))||'';
  const t=document.createElement('span');t.className='gtip';t.textContent=en+' ';
  const add=document.createElement('button');add.type='button';add.className='gadd';
  const paint=()=>{const w=S.srs[nl];add.textContent=w?(w.mine?'✓ In your review · undo':'✓ Already in your review'):'+ Add to my review';add.disabled=!!(w&&!w.mine)};paint();
  add.onclick=ev=>{ev.stopPropagation();const w=S.srs[nl];
    if(w&&w.mine&&!w.n){dropCard(nl);save()}
    else if(!w){S.srs[nl]=glossCard(src,en,ex,{ts:Date.now(),b:1,due:today()+1,n:0,w:0,mod:curMod||''});save()}
    paint()};
  t.appendChild(add);t.onclick=ev=>ev.stopPropagation();b.after(t);
  setTimeout(()=>document.addEventListener('click',()=>t.remove(),{once:true}),0)})}

/* ----- daily review ----- */
/* the daily review comes in batches (Alex, 2026-12-02; 40 since 2026-12-04): 40 cards, then "Do 10 more" for as long as cards are due.
   Each batch: oldest mistakes ~40%, grammar ~25% (+ the daily perfectum/imperfectum), most overdue words for the rest;
   if one kind runs out, the others fill the batch. Unanswered cards stay due and come first next time. */
/* extra practice (Alex, 2026-12-11: "no review today but I'd like to do some"): when nothing is due, the review offers
   cards ahead of schedule, soonest-due first, each at most once per visit. A right answer leaves its schedule alone;
   a wrong one sends it back to tomorrow, like any mistake. */
const keyOf=it=>it._err?it.id:it._gram?'g:'+it._gram:it._word?'w:'+it._word:null;
/* with "Skip all audio today" on, audio cards stay due but can't be asked: never count them as cards you can do now
   (Alex, 2026-12-25: "3 still due", but the batch was empty). stillDue = can be asked now; heldAu = due, waiting for audio */
const askable=L=>noAu()?L.filter(it=>!isAud(it)):L;
const dueAll=()=>{const a=AHEAD;AHEAD=false;const L=[...dueErrs(),...dueGram(),...dueWords(),...strandItems(9)];AHEAD=a;return L};
const stillDue=()=>askable(dueAll()).length;
const heldAu=()=>noAu()?dueAll().filter(isAud).length:0;
const heldTxt=n=>`${n} audio question${n===1?' is':'s are'} skipped today and stay${n===1?'s':''} due`;
function reviewBatch(n){const eDue=x=>(S.errs[x.id]||{}).due||0,sf=x=>(cardOf(x)||{}).star?0:1,sfirst=L=>L.sort((a,b)=>sf(a)-sf(b));
  const E=askable(dueErrs()).sort((a,b)=>sf(a)-sf(b)||eDue(a)-eDue(b)||b._n-a._n),G=sfirst(askable(dueGram())),W=sfirst(askable(dueWords()));
  const st=strandItems(2,G.map(g=>g._gid)),ne=Math.min(E.length,Math.round(n*.4)),ng=Math.min(G.length,Math.max(0,Math.round(n*.25)-st.length));
  const errs=E.splice(0,ne),gram=G.splice(0,ng).concat(st);let words=W.splice(0,Math.max(0,n-errs.length-gram.length));
  let room=n-errs.length-gram.length-words.length;
  if(room>0)errs.push(...E.splice(0,room));room=n-errs.length-gram.length-words.length;
  if(room>0)gram.push(...G.splice(0,room));
  shuffle(errs);shuffle(gram);const items=[];
  while(errs.length||words.length||gram.length){if(words.length)items.push(words.shift());if(errs.length)items.push(errs.shift());if(gram.length)items.push(gram.shift());if(words.length)items.push(words.shift())}
  items.forEach(it=>{const o=cardOf(it);if(o&&o.star)it.kind='★ Starred · '+(it.kind||'');else if(LESS.can(it)&&LESS.is(it))it.kind='⤓ Less often · '+(it.kind||'')});
  return noAu()?items.filter(it=>!isAud(it)):items}
function viewReview(){setNav('review');ticking=true;AHEAD=false;SEEN.clear();
  try{const r=JSON.parse(localStorage.getItem('nl:seen')||'{}');if(r.d===today())(r.k||[]).forEach(k=>SEEN.add(k))}catch(e){}
  const keepSeen=()=>{try{localStorage.setItem('nl:seen',JSON.stringify({d:today(),k:[...SEEN]}))}catch(e){}};
  const items=reviewBatch(40),left=stillDue()-items.length;
  const nx=Object.values(S.srs).map(w=>w.due).concat(Object.values(S.errs).filter(e=>!e.res||isCheck(e)).map(e=>e.due),Object.entries(S.gram).filter(([k])=>k[0]!=='_').map(([k,g])=>g.due)).filter(x=>x>today()).sort((a,b)=>a-b)[0];
  const intro=items.length?`${items.length} card${items.length===1?'':'s'}${left>0?` · ${left} more due after these (you can do them in batches of 10, or leave them for next time)`:''}.`:`Nothing due right now${nx?' (next cards: '+fmt(locDay(nx))+')':''}.${movedOn(today())?' You started a session or the verb drill today, so today\'s cards moved to the next three days.':''}`;
  view.innerHTML=`<div class="card"><p class="eyebrow">Spaced repetition</p><h1>Daily review</h1><p class="small mut" id="rvn">${intro}</p><p class="small stk" id="stk"></p>${noAu()?'<p class="small mut" id="noau">🔇 '+(heldAu()?heldTxt(heldAu()):'Audio questions are skipped today; they stay due')+'. <button class="chip" type="button" id="auon">Turn audio back on</button></p>':''}<div id="run"></div><p class="small mut rvhelp">Words and grammar topics return after about 1, 3, 7, 14, 30… days when you know them (sooner if they gave you trouble; a bit later if you still knew them after a delay); a mistake sends them back to tomorrow. Mistakes leave the deck after two correct answers on different days, then come back twice more as a check (after about 2 and 6 weeks). Every day there is also one perfectum and one past-tense question, from everything you've done so far. A new session's words are spread over the next three days.</p></div>`;
  const auOn=()=>{setNoAu(false);viewReview()};
  let tot=[0,0],batch=0;{const ao=$("#auon");if(ao)ao.onclick=auOn}
  const aheadLeft=()=>{const a=AHEAD;AHEAD=true;const n=dueErrs().length+dueGram().length+dueWords().length;AHEAD=a;return n};
  const deckN=()=>{const k=[...SEEN];SEEN.clear();const n=aheadLeft();k.forEach(x=>SEEN.add(x));return n};
  const stack=()=>{const n=deckN(),l=aheadLeft(),a0=AHEAD;AHEAD=false;/* the two daily tense questions aren't stack cards */const dd=stillDue()-strandItems(9).length;AHEAD=a0;const ha=heldAu();return `Due today: ${dd}${ha?` (+ ${ha} audio, skipped)`:''} · Whole stack: ${n} card${n===1?'':'s'}, ${l} not practised yet today.`};
  const offerAhead=n=>{const a=AHEAD;AHEAD=true;const k=askable([...dueErrs(),...dueGram(),...dueWords()]).length;AHEAD=a;if(!k)return false;
    setAct(`Practise ${Math.min(n,k)}${batch?' more':' cards'} ahead of schedule`,()=>{AHEAD=true;const its=reviewBatch(n).map(it=>Object.assign(it,{_ahead:1}));if(!its.length){location.hash='#/';return}
      run(its,`Extra practice · ${its.length} cards that aren't due yet. A right answer doesn't change when a card comes back; a wrong one brings it back tomorrow.`)},true);return true};
  const run=(its,label)=>{batch++;ticking=true;setAct(null);its.forEach(it=>{const k=keyOf(it);if(k)SEEN.add(k)});keepSeen();$('#rvn').textContent=label;$('#stk').textContent=stack();go(its,true);$('#run').scrollIntoView({behavior:'smooth',block:'start'})};
  const go=(its,once)=>runItems($('#run'),its,{retry:true,once,count:true,review:reviewHook,star:STAR,less:LESS,onDone:s=>{tot[0]+=s[0];tot[1]+=s[1];const k=AHEAD?0:stillDue();ticking=false;
    $('#run').innerHTML=`<p class="good-t">✓ ${AHEAD?'Extra practice done':batch>1?'Batch '+batch+' done':'Review done'}: ${Math.round(s[0])}/${s[1]} right first time${batch>1?` (today: ${Math.round(tot[0])}/${tot[1]})`:''}.</p>`+
      (k?`<p class="small mut">${k} card${k>1?'s':''} still due. Do ${k>10?'10 more':k>1?'them':'it'} now, or leave ${k>1?'them: they come':'it: it comes'} first next time.</p>`:`<p class="small mut">${heldAu()?'Nothing else is due today.':'Nothing due left for today.'} You can keep practising cards ahead of schedule.</p>`)+(heldAu()?`<p class="small mut" id="held">🔇 ${heldTxt(heldAu())}. <button class="chip" type="button" id="auon2">Turn audio on and do ${heldAu()===1?'it':'them'} now</button></p>`:'')+`<p><a href="#/">Back to overview</a></p>`;
    $('#stk').textContent=stack();{const b=$('#auon2');if(b)b.onclick=auOn}
    if(k)setAct(`Do ${Math.min(10,k)} more (${k} still due)`,()=>{const nx=reviewBatch(10);if(!nx.length){location.hash='#/';return}run(nx,`Batch ${batch+1} · ${nx.length} card${nx.length===1?'':'s'}. Misses come back one time at the end.`)},true);
    else if(!offerAhead(10))setAct('Back to overview',()=>{location.hash='#/'},true)}});
  $('#stk').textContent=stack();
  if(items.length){batch=1;items.forEach(it=>{const k=keyOf(it);if(k)SEEN.add(k)});keepSeen();go(items);return}
  ticking=false;
  $('#run').innerHTML=nx||aheadLeft()?`<p>${heldAu()?'Nothing else is due today':'Nothing is due today'}, but you can still practise: the button below gives you the cards that are due soonest. <a href="#/">Back</a></p>`:`<p>Finish a module to fill your review deck. <a href="#/">Back</a></p>`;
  offerAhead(10)}

/* ----- word bank ----- */
function viewWords(){setNav('words');const W=Object.values(S.srs).sort((a,b)=>a.nl.replace(ART,'').localeCompare(b.nl.replace(ART,'')));
  const lbl=b=>b>=6?'known':b>=4?'strong':b>=2?'learning':'new';
  view.innerHTML=`<div class="card"><h1>Word bank</h1><p class="small mut">${W.length} words · ${W.filter(w=>w.b>=4).length} strong. Box = how many times in a row you recalled it.</p><input type="search" id="q" placeholder="Search Dutch or English…"><ul class="bank">${W.map((w,k)=>`<li data-s="${esc((w.nl+' '+w.en).toLowerCase())}"><button class="pbtn sm" type="button" data-a="${k}" aria-label="Listen">${icoPlay}</button><span><b>${esc(w.nl)}</b> <span class="mut">${esc(w.en)}${w.say&&w.say!==w.nl?' · '+esc(w.say):''}</span></span><span class="lv l${Math.min(6,w.b)}">${lbl(w.b)}</span></li>`).join('')||'<li class="mut">Your words appear here after your first module.</li>'}</ul></div>`;
  $('#q').oninput=e=>{const v=e.target.value.toLowerCase();$$('.bank li[data-s]').forEach(li=>li.hidden=!li.dataset.s.includes(v))};
  $$('[data-a]').forEach(b=>b.onclick=()=>play(W[+b.dataset.a].au,1,b))}

/* ----- grammar reference: every explanation from the sessions you have started ----- */
async function viewGrammar(){setNav('grammar');const L=C.filter(c=>READY.has(c.id)&&S.mods[c.id]);
  view.innerHTML='<p class="mut" style="padding:40px 0">Loading…</p>';const Ms=await Promise.all(L.map(c=>loadModule(c.id).catch(()=>null)));
  const title=M=>M.kind==='les'?M.title:M.gram.title,body=M=>M.kind==='les'?M.chunks.map(x=>`<h3>${esc(x.title)}</h3>${md(x.explain)}`).join(''):md(M.gram.explain);
  const txt=M=>M.kind==='les'?M.chunks.map(x=>x.title+' '+x.explain).join(' '):M.gram.title+' '+M.gram.explain;
  view.innerHTML=`<div class="card"><h1>Grammar</h1><p class="small mut">Every rule you have had so far, newest first. Tap a topic to open it.</p><input type="search" id="q" placeholder="Search (e.g. omdat, was, de/het)…">${L.length?'':'<p class="mut">Start a module and its grammar appears here.</p>'}</div>`+
    L.map((c,k)=>Ms[k]?`<details class="card gref" data-s="${esc((c.title+' '+c.gram+' '+txt(Ms[k])).toLowerCase())}"><summary><span class="num">${lab(c)}</span> <b>${esc(title(Ms[k]))}</b><br><span class="small mut">${esc(nameOf(c))} · ${esc(c.title)}</span></summary><div class="gram">${body(Ms[k])}</div></details>`:'').reverse().join('');
  bindGloss(view);$('#q').oninput=e=>{const v=e.target.value.toLowerCase();$$('.gref').forEach(d=>{d.hidden=!d.dataset.s.includes(v);if(v&&!d.hidden)d.open=true})}}

/* ----- progress ----- */
function viewProgress(){setNav('progress');const done=C.filter(c=>(S.mods[c.id]||{}).done);const W=Object.values(S.srs),E=Object.values(S.errs);
  const tot=mins(Object.values(S.days).reduce((a,b)=>a+b,0));
  const sk={};done.forEach(c=>{const m=S.mods[c.id];Object.entries(m.sc||{}).forEach(([k,v])=>{if(k==='speak'||!v||!v[1])return;(sk[k]=sk[k]||[]).push(v[0]/v[1])})});
  const avg=a=>Math.round(100*a.reduce((x,y)=>x+y,0)/a.length);
  const ph=CO.phases.map(p=>{const ms=C.filter(c=>c.ph===p.id);return{p,dn:ms.filter(c=>(S.mods[c.id]||{}).done).length,n:ms.length}});
  const weeks=[];const d0=today(),dow=(new Date().getDay()+6)%7;for(let w=7;w>=0;w--){let s=0;for(let k=0;k<7;k++)s+=S.days[d0-dow-w*7+k]||0;weeks.push(mins(s))}const wmax=Math.max(40,...weeks);
  view.innerHTML=`<div class="card"><h1>Progress</h1>
   <div class="path">${ph.map(x=>`<div><p class="small"><b>${esc(x.p.name)}</b> → ${esc(x.p.to)}</p><div class="meter"><i style="width:${Math.round(100*x.dn/x.n)}%"></i></div><p class="small mut">${x.dn}/${x.n} sessions</p></div>`).join('')}</div>
   <div class="stats"><div><b>${done.length}</b><span>sessions done</span></div><div><b>${tot}</b><span>minutes total</span></div><div><b>${W.filter(w=>w.b>=4).length}</b><span>strong words</span></div><div><b>${E.filter(e=>e.res).length}/${E.length}</b><span>mistakes fixed</span></div></div></div>
   <div class="card"><h2>Minutes per week</h2><div class="bars">${weeks.map((m,k)=>`<div title="${m} min"><i style="height:${Math.round(100*m/wmax)}%"></i><span>${k===7?'now':'-'+(7-k)}</span></div>`).join('')}</div><p class="small mut">Aim: 2 modules (40 min) + 5 days of review (35 min) ≈ 75 min a week.</p></div>
   <div class="card"><h2>Skills</h2>${Object.keys(sk).length?`<table class="scores">${Object.entries(SKILL).filter(([k])=>sk[k]).map(([k,l])=>`<tr><td>${l}</td><td><div class="meter"><i style="width:${avg(sk[k])}%"></i></div></td><td>${avg(sk[k])}%</td></tr>`).join('')}</table><p class="small mut">Average first-try score across finished modules.</p>`:'<p class="mut">Finish a module to see your skill profile.</p>'}</div>
   <div class="card"><h2>Open mistakes</h2>${E.filter(e=>!e.res).length?`<ul class="errs">${E.filter(e=>!e.res).sort((a,b)=>b.n-a.n).slice(0,15).map(e=>`<li><span class="small mut">${SKILL[e.sk]||''} · ${esc(e.mod)}${e.n>1?' · ×'+e.n:''}</span><br>${inline(String(e.it.q||'').replace(/\n+/g,' ').slice(0,120))} → <b>${esc((e.it.a&&(Array.isArray(e.it.a)?e.it.a[0]:typeof e.it.a==='number'&&e.it.o?e.it.o[e.it.a]:e.it.a===true?'waar':e.it.a===false?'niet waar':''))||'')}</b></li>`).join('')}</ul>`:'<p class="mut">None open. 👏</p>'}</div>
   <div class="card"><h2>Modules</h2><table class="mt"><tr><th>#</th><th>Module</th><th>Min</th><th>Score</th></tr>${done.map(c=>{const m=S.mods[c.id];return`<tr><td>${lab(c)}</td><td><a href="#/m/${c.id}/end">${esc(c.title)}</a></td><td>${mins((m.ms||0)/1000)}</td><td>${modScore(m)??'–'}%</td></tr>`}).join('')||'<tr><td colspan="4" class="mut">None yet</td></tr>'}</table></div>
   <div class="card"><h2>My writing</h2>${Object.entries(S.writing).sort().map(([k,w])=>`<details><summary>${esc(k)} · ${w.words} words</summary><p class="small mut">${esc(w.task)}</p><p class="wtext">${esc(w.text)}</p></details>`).join('')||'<p class="mut">Nothing yet.</p>'}</div>
   <section class="card" id="sync"></section>
   <div class="card"><h2>Backup</h2><p class="small mut">Sync already keeps a copy online. This is an extra file backup.</p><div class="row"><button class="btn sm ghost" id="exp" type="button">Download backup</button><label class="btn sm ghost">Restore<input type="file" id="imp" accept=".json" hidden></label></div></div>`;
  drawSync();
  $('#exp').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(S)],{type:'application/json'}));a.download='nederlands-backup-'+new Date().toISOString().slice(0,10)+'.json';a.click()};
  $('#imp').onchange=e=>{const f=e.target.files[0];if(!f)return;f.text().then(t=>{const x=JSON.parse(t);S=window.NLSync?NLSync._merge(S,x):x;save();viewProgress()}).catch(()=>alert('Not a valid backup file'))}}

/* ----- verb drill (Alex, 2026-12-16): every verb met so far; infinitive → imperfectum → perfectum of a sentence,
   or quick forms. Kept apart from the daily review; starting it counts as the day's review (not two days running). ----- */
const VBR=k=>S.vb[k]||(S.vb[k]={n:0,ok:0,miss:0,mr:0,lv:0,st:0});
const movedOn=d=>Object.values(S.mods).some(m=>m.def===d)||((S.vb||{})._def||{}).d===d;
function drillDay(){const d=today();if(movedOn(d)||movedOn(d-1))return;S.vb._def={ts:Date.now(),d};deferDue()}
const drillNote=()=>{const d=today();return movedOn(d)?'Today\'s review has already moved to the next days.':movedOn(d-1)?'Your review was moved yesterday, so it stays due today: the drill doesn\'t move it two days running.':'Starting the drill counts as today\'s review: the cards due today move to the next three days.'};
function loadVerbs(){return new Promise((res,rej)=>{if(window.NL_VB)return res(NL_VB);const s=document.createElement('script');s.src='modules/verbs.js?v='+VER;s.onload=()=>window.NL_VB?res(NL_VB):rej();s.onerror=rej;document.head.appendChild(s)})}
const vbOpen=e=>(S.mods[e.src]||{}).done;
const vbStatus=e=>{const r=S.vb[e.v];return !r||!r.n?'new':r.lv>=3&&!r.mr&&r.st>=2?'solid':'learning'};
/* verbs from your own mistakes come first: writing feedback (fb), open or repeated mistakes, weak review cards */
function vbPrio(L){const P=new Set(L.filter(e=>e.fb).map(e=>e.v)),tok=s=>nrm(s).split(' ');
  const errA=Object.values(S.errs).filter(x=>!x.res||x.n>=2).map(x=>[].concat((x.it||{}).a||[]).join(' ')).join(' ');const ET=new Set(tok(errA));
  const W=new Set(Object.values(S.srs).filter(w=>(w.w||0)>0).map(w=>nrm(w.nl)));
  L.forEach(e=>{const F=[e.ps[0],e.ps[1],e.pp].map(nrm);if(F.some(f=>ET.has(f))||W.has(nrm(e.v))||F.some(f=>W.has(f)))P.add(e.v)});return P}
function vbPick(L,n,prio){const d=today(),out=[];
  /* verbs you asked to bring back (r.tm, a day) come first on or after that day */
  const tmd=e=>{const r=S.vb[e.v];return r&&r.tm&&r.tm<=d};L.filter(tmd).sort((a,b)=>S.vb[a.v].tm-S.vb[b.v].tm).slice(0,n).forEach(e=>out.push(e));const pool=L.filter(e=>!out.includes(e));
  const wt=e=>{const r=S.vb[e.v];let w=1+(r&&r.n?0:2)+3*((r&&r.mr)||0)+(prio.has(e.v)?3:0)+(3-((r&&r.lv)||0));if(r&&r.d===d)w*=.15;return w};
  while(out.length<n&&pool.length){let x=Math.random()*pool.reduce((a,e)=>a+wt(e),0),k=0;for(;k<pool.length-1;k++){x-=wt(pool[k]);if(x<=0)break}out.push(pool.splice(k,1)[0])}return out}
const VPP=[['ik','heb','ben','me'],['jij','hebt','bent','je'],['u','hebt','bent','u'],['hij','heeft','is','zich'],['zij (she)','heeft','is','zich'],['we','hebben','zijn','ons'],['jullie','hebben','zijn','je'],['zij (they)','hebben','zijn','zich']];
const AUXW={heb:'h',hebt:'h',heeft:'h',hebben:'h',ben:'z',bent:'z',is:'z',zijn:'z'};
const GRPT={ie:'ie-group (Les 3): the vowel becomes **ie**',a:'a-group (Les 3): the vowel becomes **a**',o:'o-group (Les 3): the vowel becomes **o**',cht:'-cht group (Les 3): the past ends in **-cht**',ee:'ee-group: the vowel becomes **ee**',x:'learn this one by heart (Les 1)',pp:'regular past, but an irregular participle'};
function vbHints(e,input,best,step){const H=[],w=nrm(input).split(' ');
  /* the perfectum step explains the participle, not the past-tense group (Alex, 2026-12-19) */
  if(step==='p'){const pp=e.pp||'';if(e.irr||e.grp==='pp')H.push('**'+e.v+'**: irregular participle **'+pp+'** (*'+e.forms+'*).');else H.push(`Regular: stem **${e.ps[0].split(" ")[0].replace(/(te|de)$/,"")}** → participle ${/te$/.test(e.ps[0].split(" ")[0])?"ends in **-t** ('t kofschip)":'ends in **-d**'}: **${pp}**.`)}
  else if(e.irr&&e.grp&&GRPT[e.grp]){const sib=(window.NL_VB||[]).filter(x=>x.grp===e.grp&&x.v!==e.v&&!x.sep&&x.irr).slice(0,4).map(x=>x.ps[0]);H.push('**'+e.v+'**: '+GRPT[e.grp]+(sib.length&&e.grp!=='x'&&e.grp!=='pp'?', like *'+sib.join(', ')+'*':'')+'.')}
  if(!e.irr&&step!=='p'){const st=e.ps[0].slice(0,-2),te=/te$/.test(e.ps[0]);H.push(`Regular: stem **${st}**${te?' ends in a letter from \'t kofschip → **-te(n)**, participle **-t**':' → **-de(n)**, participle **-d**'}.`)}
  if(step==='p'){const want=nrm(best).split(' ').map(t=>AUXW[t]).find(Boolean),got=w.map(t=>AUXW[t]).find(Boolean);
    if(want&&got&&want!==got)H.push(want==='z'?'This one takes **zijn** here: movement to a place or a change of state (*ik ben vertrokken, gegaan, gevallen, opgestaan*).':'This one takes **hebben**, like most verbs. *zijn* is only for movement to a place or a change of state.')}
  if(e.refl&&!w.some(t=>['me','je','zich','ons'].includes(t)))H.push('Reflexive: keep the pronoun (*me, je, zich, ons*) right after the verb.');
  return H}
/* a sentence answer: the verb parts must be exactly right; a small slip elsewhere is shown and corrected but doesn't count */
function vbJudge(input,answers,prompt){const best=answers.map(a=>[a,diffWords(input,a)]).sort((x,y)=>x[1].cost-y[1].cost)[0];
  if(answers.some(a=>nrm(a)===nrm(input)))return{ok:true,best:best[0],html:''};
  const P=new Set(nrm(prompt).split(' ')),I=nrm(input).split(' '),V=nrm(best[0]).split(' ').filter(t=>!P.has(t));
  const vOk=V.every(t=>I.includes(t)),r=best[1];
  return{ok:vOk&&r.bad===0,slip:vOk&&r.bad===0,best:best[0],html:r.html||'<b>'+esc(best[0])+'</b>',verbs:!vOk}}
const studyCard=e=>`<details class="vstudy"><summary class="kind">New irregular verb: see its forms</summary><p class="vforms">${esc(e.forms)}</p><p class="small mut">${esc(e.en)}${e.grp&&GRPT[e.grp]?' · '+md(GRPT[e.grp]).replace(/^<p>|<\/p>$/g,''):''}</p></details>`;
const vbFirst=e=>{const r=VBR(e.v);if(!e.irr||r.study)return false;r.study=1;r.ts=Date.now();save();return true};
function vbInput(ph){return`<input class="inp" type="text" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="${esc(ph)}"><div class="acc">${['é','ë','ï','ö','ü'].map(c=>`<button type="button" class="chip" data-c="${c}">${c}</button>`).join('')}</div>`}
function bindAcc(box){$$('[data-c]',box).forEach(b=>b.onclick=()=>{const inp=$('.inp',b.closest('.vstep')||box);const p=inp.selectionStart||inp.value.length;inp.value=inp.value.slice(0,p)+b.dataset.c+inp.value.slice(inp.selectionEnd||p);inp.focus()})}
const fbBox=(cls,head,body)=>`<div class="fbx ${cls}"><b>${head}</b> ${body||''}</div>`;

async function viewVerbs(){setNav('');view.innerHTML='<p class="mut" style="padding:40px 0">Loading…</p>';let L;
  try{L=await loadVerbs()}catch(e){view.innerHTML='<div class="card"><p>Couldn\'t load the verbs. Check your connection. <a href="#/">Back</a></p></div>';return}
  if(!S.vb)S.vb={};const open=L.filter(vbOpen),prio=vbPrio(open);let filt='all',mapOpen=false;
  const cnt=k=>open.filter(e=>vbStatus(e)===k).length;
  const pool=()=>filt==='irr'?open.filter(e=>e.irr):filt==='miss'?open.filter(e=>(S.vb[e.v]||{}).miss):open;
  const draw=()=>{const P=pool();
    view.innerHTML=`<div class="card"><p class="eyebrow">Any time</p><h1>Werkwoorden</h1>
      <p>Every verb you've met so far: give the Dutch verb, then put a sentence in the <b>imperfectum</b> and the <b>perfectum</b>. Sentences get harder as a verb gets easier: inversion, questions, bijzinnen.</p>
      <p class="small mut">${open.length} verbs · <span class="vs new">${cnt('new')} new</span> · <span class="vs learning">${cnt('learning')} learning</span> · <span class="vs solid">${cnt('solid')} solid</span>${prio.size?` · ★ ${prio.size} from your mistakes come first`:''}${(n=>n?` · 📅 ${n} you asked to bring back today`:'')(open.filter(e=>{const r=S.vb[e.v];return r&&r.tm&&r.tm<=today()}).length)}</p>
      <div class="row vfilt">${[['all','All verbs'],['irr','Irregular only'],['miss','Ones I missed']].map(([k,l])=>`<button type="button" class="chip${filt===k?' on':''}" data-f="${k}">${l}</button>`).join('')}</div>
      <p class="small mut">${drillNote()}</p>
      <div class="btns"><button class="btn go" id="vgo" type="button"${P.length?'':' disabled'}>Sentences · ${Math.min(5,P.length)} verbs</button><button class="btn ghost" id="vq" type="button"${P.length?'':' disabled'}>Quick forms · ${Math.min(5,P.length)} verbs</button></div>
      ${P.length?'':'<p class="small">No verbs in this list yet.</p>'}
      <div id="vrun"></div></div>
      <details class="card vmapc"${mapOpen?' open':''}><summary><h2>Verb map</h2><span class="small mut">${cnt('solid')}/${open.length} solid</span></summary><p class="small mut">Tap a verb to see its forms. <span class="vs new">new</span> <span class="vs learning">learning</span> <span class="vs solid">solid</span> <span class="vs lock">after a later session</span> · <span class="vx">✗</span> got wrong before</p><p class="small mut">★ linked to a mistake elsewhere on the site (your writing feedback, the daily review or a weak word card), so it comes up first in the drill.</p>
      <div class="vmap">${L.map((e,k)=>`<button type="button" class="vchip vs ${vbOpen(e)?vbStatus(e):'lock'}" data-k="${k}">${esc(e.v.replace('zich ',''))}${prio.has(e.v)?' ★':''}${vbOpen(e)&&(S.vb[e.v]||{}).miss?`<span class="vx" title="Got wrong ${S.vb[e.v].miss}×" aria-label="got wrong ${S.vb[e.v].miss} times"> ✗</span>`:''}</button>`).join('')}</div><div id="vdet" aria-live="polite"></div></details>`;
    $('.vmapc').ontoggle=e=>{mapOpen=e.target.open};
    $$('[data-f]').forEach(b=>b.onclick=()=>{filt=b.dataset.f;draw()});
    $('#vgo').onclick=()=>start(false);$('#vq').onclick=()=>start(true);
    $$('.vchip').forEach(b=>b.onclick=()=>{const e=L[+b.dataset.k],r=S.vb[e.v],s=e.sh.find(x=>x.lv===0)||e.sh[0];
      $('#vdet').innerHTML=`<div class="vdet"><p class="vforms">${esc(e.forms)}</p><p class="small mut">${esc(e.en)}${e.grp&&GRPT[e.grp]?' · '+md(GRPT[e.grp]).replace(/^<p>|<\/p>$/g,''):''}</p><p class="small">${esc(s.q)}<br>→ ${esc(s.i[0])}<br>→ ${esc(s.p[0])}</p><p class="small mut">${vbOpen(e)?(r&&r.n?`Practised ${r.n}× · ${r.miss} missed · level ${r.lv}/3`:'Not practised yet'):'Unlocks after '+esc(nameOf(C.find(c=>c.id===e.src)||{n:'?'}))}</p></div>`});
    setAct(null);window.scrollTo(0,0);lbl();if(cur)cur.e?ask(cur.e):next()};
  const RD={},LBL={false:'Sentences',true:'Quick forms'};let cur=null;
  const ser=o=>o&&{list:o.list.map(e=>e.v),i:o.i,res:o.res.map(([e,ok,r])=>[e.v,ok,r?1:0]),e:o.e?o.e.v:null,card:o.card,rp:o.rp,qa:o.qa||null};
  const saveRD=()=>{S.vb._rd={d:today(),ts:Date.now(),s:ser(RD[false]),q:ser(RD[true])};save()};
  {const sv=S.vb._rd,BY=new Map(L.map(e=>[e.v,e]));if(sv&&sv.d===today())[[false,sv.s],[true,sv.q]].forEach(([q,x])=>{if(!x)return;let list=x.list.map(v=>BY.get(v)).filter(Boolean);if(!list.length)return;
    /* a round saved with an older, larger size is cut to the current one (5 / 10 + repeats), keeping what's already done */
    const N=5+Object.keys(x.rp||{}).length;if(list.length>N)list=list.slice(0,Math.max(N,Math.min(x.i,list.length)));
    RD[q]={quick:q,list,i:Math.min(x.i,list.length),res:x.res.filter(([v])=>BY.has(v)).map(([v,ok,r])=>[BY.get(v),ok,r]),e:(x.e&&BY.get(x.e))||null,card:!!x.card,rp:x.rp||{},qa:x.qa||null}})}
  const lbl=()=>{const P=pool();[[false,'#vgo'],[true,'#vq']].forEach(([q,id])=>{const b=$(id);if(!b)return;const o=RD[q];b.textContent=o?`${LBL[q]} · ${o.res.length}/${o.list.length} done`:`${LBL[q]} · ${Math.min(5,P.length)} verbs`;b.disabled=!o&&!P.length;const on=cur?cur.quick===q:!q;b.classList.toggle('go',on);b.classList.toggle('ghost',!on)})};
  const start=quick=>{if(!RD[quick]){const list=vbPick(pool(),5,prio);if(!list.length)return;RD[quick]={quick,list,i:0,res:[],e:null,card:false,rp:{}};saveRD()}
    cur=RD[quick];ticking=true;busyItem=true;lbl();$('#vrun').scrollIntoView({behavior:'smooth',block:'start'});cur.e?ask(cur.e):next()};
    const record=(e,allOk,quickMode)=>{const r=VBR(e.v),d=today();r.n++;r.d=d;r.ts=Date.now();if(r.tm&&r.tm<=d)delete r.tm;
      if(allOk){r.ok++;r.st++;r.mr=Math.max(0,r.mr-1);if(!quickMode)r.lv=Math.min(3,r.lv+1)}else{r.miss++;r.st=0;r.mr++;if(!quickMode)r.lv=Math.max(0,r.lv-1)}save()};
    const answered=()=>{drillDay()};
    const next=()=>{const o=cur;if(o.i>=o.list.length)return end(o);const e=o.list[o.i++];o.e=e;o.card=vbFirst(e);saveRD();ask(e)};
    const ask=e=>{const o=cur,head=`<div class="ibar"><i style="width:${Math.round(100*o.res.length/o.list.length)}%"></i></div><p class="kind">Verb ${o.i} of ${o.list.length}${o.rp[o.i-1]?' · ↻ Again':prio.has(e.v)?' · ★ From your mistakes':''}</p>`+(o.card?studyCard(e):'');o.quick?askQuick(e,head):askSent(e,head)};
    const askSent=(e,head)=>{const box=$('#vrun'),o=cur,r=VBR(e.v),lv=r.lv||0,c=e.sh.filter(s=>s.lv<=lv),top=Math.max(...c.map(s=>s.lv)),rep=o.rp[o.i-1],pick=(rep&&e.sh.find(s=>s.q===rep.q))||shuffle(c.filter(s=>s.lv===top).filter(s=>s.q!==r.lq)).concat(c)[0];if(!rep)r.lq=pick.q;o.cx={q:pick.q};
      let ok=true,miss=[];box.innerHTML=head+`<div class="item"><div class="vstep" data-s="1"><div class="q"><p>In Dutch: <b>${esc(e.en)}</b> <span class="mut small">(infinitive)</span></p></div>${vbInput('Type the verb…')}<div class="fb"></div></div></div>`;
      const steps=[{k:'inf',chk:v=>{const j=judge(v,e.inf);return{ok:j.ok&&!j.typo&&!j.note,html:j.ok&&!j.typo?'':'<b>'+esc(e.inf[0])+'</b>',note:j.typo?'Spelling counts here: **'+e.inf[0]+'**':j.note}}},
        {k:'i',q:`<p>Put this sentence in the <b>imperfectum</b>:</p><blockquote class="ctx">${esc(pick.q)}</blockquote>`,chk:v=>vbJudge(v,pick.i,pick.q)},
        {k:'p',q:`<p>Now the same sentence in the <b>perfectum</b>:</p><blockquote class="ctx">${esc(pick.q)}</blockquote>`,chk:v=>vbJudge(v,pick.p,pick.q)}];
      let s=0;const item=$('.item',box);
      const run=()=>{const st=$$('.vstep',item)[s],inp=$('.inp',st);bindAcc(st);if(matchMedia('(pointer:fine)').matches)setTimeout(()=>inp.focus(),50);
        const check=()=>{if(!inp.value.trim()){inp.focus();return}answered();const R=steps[s].chk(inp.value);inp.disabled=true;$$('[data-c]',st).forEach(b=>b.disabled=true);
          if(!R.ok){ok=false;miss.push(steps[s].k)}
          const H=R.ok?[]:vbHints(e,inp.value,R.best||e.inf[0],steps[s].k);
          $('.fb',st).innerHTML=fbBox(R.ok?(R.slip&&R.html?'mid':'good'):'bad',R.ok?(R.slip&&R.html?'Almost! A small slip outside the verb, so it isn\'t counted.':'Goed zo!'):R.verbs?'Check the verb.':'Niet helemaal.',(R.note?md(R.note).replace(/^<p>|<\/p>$/g,''):'')+(R.html?'<div class="sol">'+R.html+'</div>':'')+(H.length?'<div class="x">'+H.map(h=>md(h)).join('')+'</div>':''));
          s++;if(s<steps.length){setAct('Next',()=>{const d=document.createElement('div');d.className='vstep';d.innerHTML=`<div class="q">${steps[s].q}</div>${vbInput('Type the whole sentence…')}<div class="fb"></div>`;item.appendChild(d);d.scrollIntoView({behavior:'smooth',block:'nearest'});run()},true)}
          else{if(!rep)record(e,ok,false);o.res.push([e,ok,rep?1:0]);o.e=null;o.card=false;lbl();saveRD();const f=document.createElement('p');f.className='vforms';f.textContent=e.forms;item.appendChild(f);againBtn(o,e,item);setAct('Next verb',next,true)}};
        inp.addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();if(!inp.disabled)check();else if(actFn)actFn()}});setAct('Check',check)};
      run()};
    const askQuick=(e,head)=>{const box=$('#vrun'),o=cur,pre=e.sep?e.sep+' ':'',bare=x=>x.replace(/\s+/g,' ').trim();
      const rep=o.rp[o.i-1],qa=o.qa&&o.qa.v===e.v&&o.qa.i===o.i?o.qa:null,pi=qa?qa.pr:rep&&rep.pr!=null?rep.pr:Math.floor(Math.random()*VPP.length),pr=VPP[pi];o.cx={pr:pi};const sub=pr[0].replace(/ \(.*/,''),hb=pr[0]==='u'?['hebt','heeft']:[pr[1]];
      const auxs=e.aux==='z'?[pr[2]]:e.aux==='h'?hb:hb.concat(pr[2]),ref=e.refl?[pr[3]+' ',''].concat(pr[0]==='u'?['zich ']:[]):[''];
      const pf=[].concat(...auxs.map(a=>ref.map(z=>bare(a+' '+z+e.pp))));
      /* separable verbs need the particle in the past (maakte schoon); reflexives may leave out zich (meldde zich aan / meldde aan) */
      const imp=f=>e.sep?(e.refl?[f+' zich '+e.sep,f+' '+e.sep]:[f+' '+e.sep]):(e.refl?[f,f+' zich']:[f]);
      const F=[['Infinitive','',e.inf],['Imperfectum · ik / hij','',imp(e.ps[0])],['Imperfectum · wij','',imp(e.ps[1])],
        [`Perfectum · ${pr[0]} …`,'',pf.concat(pf.map(x=>sub+' '+x))]];
      box.innerHTML=head+`<div class="item"><div class="q"><p><b>${esc(e.en)}</b></p>${e.sep?'<p class="small mut">Separable: give the particle too in the past (<i>stond op</i>, <i>maakte schoon</i>).</p>':''}</div><div class="vq" aria-live="polite">${F.map((f,k)=>`<label class="vql"><span class="small mut">${f[0]}</span><input class="inp" data-k="${k}" type="text" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"></label>`).join('')}</div><div class="fb"></div></div>`;
      const ins=$$('.inp',box),G=[null,null,null,null];if(!qa)o.qa={v:e.v,i:o.i,pr:pi,val:{}};
      /* each field is checked as soon as it's finished (Alex, 2026-12-22): Enter, going to another field, or Check. The answer
         is then locked and kept in the round (o.qa), so leaving the page halfway doesn't undo a mistake. The explanations
         wait until all four are in, because they list the other forms. */
      const mark=k=>{const inp=ins[k],good=F[k][2].some(a=>nrm(a)===nrm(inp.value));G[k]=good;inp.disabled=true;inp.classList.add(good?'okf':'badf');
        inp.insertAdjacentHTML('afterend',good?'<span class="small vok">✓ Goed</span>':`<span class="small vfix">✗ → <b>${esc(F[k][2][0])}</b></span>`)};
      const grade=k=>{if(G[k]!=null||!ins[k].value.trim())return;answered();o.qa.val[k]=ins[k].value;mark(k);if(G.every(x=>x!=null))finish();else saveRD()};
      const go=()=>{const k=ins.findIndex((x,n)=>G[n]==null);if(k>=0)ins[k].focus()};
      const finish=()=>{const all=G.every(Boolean);if(document.activeElement)document.activeElement.blur();
        if(!rep)record(e,all,true);o.res.push([e,all,rep?1:0]);o.e=null;o.card=false;o.qa=null;lbl();saveRD();
        /* the past-tense note for a wrong past, the participle note for a wrong perfectum (zich may be left out here) */
        const H=[...new Set([].concat(G[1]&&G[2]?[]:vbHints(e,ins[G[1]?2:1].value+' zich',F[1][2][0],'i'),G[3]?[]:vbHints(e,ins[3].value+' zich',F[3][2][0],'p')))];
        $('.fb',box).innerHTML=fbBox(all?'good':'bad',all?'Goed zo!':'Not all four right.',`<p class="vforms">${esc(e.forms)}</p>`+(H.length?'<div class="x">'+H.map(h=>md(h)).join('')+'</div>':''));againBtn(o,e,$('.item',box));setAct('Next verb',next,true)};
      const check=()=>{ins.forEach((x,k)=>grade(k));go()};
      ins.forEach((inp,k)=>{inp.addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();if(!inp.value.trim()){const n=ins.findIndex((x,m)=>m>k&&G[m]==null);if(n>=0)ins[n].focus();return}grade(k);go()}});
        inp.addEventListener('focus',()=>ins.forEach((x,m)=>{if(m!==k)grade(m)}))});
      if(qa)Object.entries(qa.val).forEach(([k,v])=>{ins[k].value=v;mark(+k)});
      if(matchMedia('(pointer:fine)').matches)setTimeout(go,50);
      setAct('Check',check)};
    const againBtn=(o,e,el)=>{const cx=o.cx,b=document.createElement('button');b.type='button';b.className='chip vagain';let at=-1;
      const txt=()=>{b.textContent=at<0?'↻ Review again at the end of this round':'✓ Comes back at the end of this round · tap to undo';b.classList.toggle('on',at>=0);b.setAttribute('aria-pressed',at>=0)};txt();
      b.onclick=()=>{if(at<0){o.list.push(e);at=o.list.length-1;o.rp[at]=cx}else if(o.i<=at){o.list.splice(at,1);const N={};Object.entries(o.rp).forEach(([k,v])=>{k=+k;if(k!==at)N[k>at?k-1:k]=v});o.rp=N;at=-1}txt();lbl();saveRD()};
      const r=VBR(e.v),t=document.createElement('button');t.type='button';t.className='chip vagain vtm';
      const ttxt=()=>{const on=r.tm===today()+1;t.textContent=on?'✓ Comes back tomorrow · tap to undo':'📅 Bring back tomorrow';t.classList.toggle('on',on);t.setAttribute('aria-pressed',on)};ttxt();
      t.onclick=()=>{if(r.tm===today()+1)delete r.tm;else r.tm=today()+1;r.ts=Date.now();save();ttxt()};
      const row=document.createElement('div');row.className='vagr';row.append(b,t);el.appendChild(row)};
    const end=o=>{RD[o.quick]=null;cur=null;saveRD();const other=RD[!o.quick],res=o.res,box=$('#vrun');busyItem=ticking=!!other;const base=res.filter(x=>!x[2]),reps=res.length-base.length,good=base.filter(x=>x[1]).length,bad=base.filter(x=>!x[1]);
      box.innerHTML=`<p class="good-t">✓ Round done: ${good}/${base.length} verbs fully right.</p>${reps?`<p class="small mut">Reviewed again: ${reps}. Repeats don't change how often a verb comes back.</p>`:''}${bad.length?'<p class="small">To look at again:</p><ul class="small">'+bad.map(([e])=>`<li>${esc(e.forms)}</li>`).join('')+'</ul>':''}${other?`<p class="small mut">Your ${LBL[!o.quick]} round is paused at ${other.res.length}/${other.list.length}. Tap it above to carry on.</p>`:''}`;
      lbl();setAct('Another round',()=>{draw();start(o.quick)},true)};
  draw()}

/* ----- sync box (same flow as the Studiehub) ----- */
function drawSync(){const box=$('#sync');if(!box)return;const SY=window.NLSync;if(!SY||!SY.enabled){box.hidden=true;return}const s=SY.status();
  const ago=t=>{if(!t)return 'not yet';const m=Math.round((Date.now()-t)/60000);return m<1?'just now':m<60?m+' min ago':Math.round(m/60)+' h ago'};
  if(!s.code){box.innerHTML=`<h2>🔄 Sync across devices</h2><p class="small mut">Same system as the Studiehub: one personal code, progress on phone and laptop. Dutch progress is stored separately, so you can safely use the same code as on the Studiehub.</p>
    ${s.hub?`<div class="btns"><button class="btn" id="sHub" type="button">Use my Studiehub code (${esc(s.hub)})</button></div>`:''}
    <p class="small"><b>Have a code?</b> Type it (your Studiehub code works too):</p><div class="btns"><input type="text" id="sIn" placeholder="your code" autocapitalize="off" autocomplete="off" spellcheck="false"><button class="btn ghost" id="sGo" type="button">Connect</button></div>
    <div class="btns"><button class="btn ghost" id="sNew" type="button">Make a new code for me</button></div><p class="small bad-t" id="sMsg"></p>`;
    const msg=e=>{$('#sMsg').textContent=e.message};const use=(v,m)=>{$('#sMsg').textContent='';SY.setCode(v,m).then(()=>{S=load();drawSync()}).catch(msg)};
    if(s.hub)$('#sHub').onclick=()=>use(s.hub,'any');$('#sGo').onclick=()=>use($('#sIn').value,'any');$('#sIn').addEventListener('keydown',e=>{if(e.key==='Enter')use(e.target.value,'any')});$('#sNew').onclick=()=>use(SY.newCode(),'new');return}
  const stt=s.busy?'Syncing…':s.error?'⚠️ Sync not working right now. Progress is safe in this browser and will upload when it works.':'✓ Synced '+ago(s.last);
  box.innerHTML=`<h2>🔄 Sync is on</h2><p class="small">Your code: <b class="code">${esc(s.code)}</b></p><p class="small"><b>${stt}</b></p><div class="btns"><button class="btn ghost sm" id="sNow" type="button">Sync now</button><button class="btn ghost sm" id="sOff" type="button">Disconnect this device</button></div>`;
  $('#sNow').onclick=()=>SY.syncNow().then(drawSync);$('#sOff').onclick=e=>{if(e.target.dataset.sure){SY.forget();drawSync()}else{e.target.dataset.sure=1;e.target.textContent='Sure? Tap again'}}}
if(window.NLSync)NLSync.onChange(()=>{if(location.hash.startsWith('#/progress'))drawSync()});

route();
})();
