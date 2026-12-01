/* Chamae · Pedidos online — portal do cliente (TESTE, Fase 1 aprovada pelo Victor em 01/12/2026: visual B "Comprar de novo").
   Tudo que o cliente vê vem das funções portal_* do banco (fontes/portal/1_portal_fase1.sql): só campos do cliente,
   preço pela tabela/prazo dele e envio com o preço recalculado no banco. */
(function(){'use strict';
const SB='https://jmpvmyyokikpwphwylob.supabase.co', KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImptcHZteXlva2lrcHdwaHd5bG9iIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIyMTc1MzEsImV4cCI6MjEwNzc5MzUzMX0.e5XT2R7eOj3x-ZYcRFkY4OFg0QEr3_guxT6-W0xpnfY';
const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brl=v=>(+v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const norm=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().trim();
const dbr=d=>d?String(d).slice(0,10).split('-').reverse().join('/'):'';
const dias=d=>Math.floor((Date.now()-new Date(String(d).slice(0,10)+'T12:00:00').getTime())/864e5);
const r2=v=>Math.round((+v||0)*100)/100;
const G=k=>{try{return JSON.parse(localStorage.getItem('b2bt_'+k))}catch(e){return null}}, S=(k,v)=>{try{localStorage.setItem('b2bt_'+k,JSON.stringify(v))}catch(e){}};
function toast(t,ms){const d=document.createElement('div');d.className='toast';d.textContent=t;document.body.appendChild(d);setTimeout(()=>d.remove(),ms||3200)}

/* ---------- login ---------- */
/* 01/12 (Victor): link fixo de teste para a equipe ver "como o cliente" — quem já está logado no Sistema (chamae_sess, mesma origem) entra direto */
const RAWG=k=>{try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}}, RAWS=(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
let TEAM=false, sess=G('sess'); if(!sess){const t=RAWG('chamae_sess'); if(t&&t.rt){sess=t; TEAM=true}}
(function(){const t=RAWG('chs_tema')||'auto'; const dark=t==='dark'||(t==='auto'&&matchMedia('(prefers-color-scheme: dark)').matches); document.documentElement.dataset.theme=dark?'dark':'light'; const mt=document.querySelector('meta[name=theme-color]'); if(mt) mt.content=dark?'#0f1322':'#ffffff'})();
async function auth(path,body,method,tok){const r=await fetch(SB+'/auth/v1/'+path,{method:method||'POST',headers:{apikey:KEY,'Content-Type':'application/json',...(tok?{Authorization:'Bearer '+tok}:{})},body:JSON.stringify(body)}); const j=await r.json().catch(()=>({})); if(!r.ok) throw new Error(j.error_description||j.msg||j.message||j.error||('HTTP '+r.status)); return j}
const setSess=j=>{sess={at:j.access_token,rt:j.refresh_token,exp:Date.now()+((j.expires_in||3600)-60)*1000,uid:(j.user&&j.user.id)||(sess&&sess.uid),email:(j.user&&j.user.email)||(sess&&sess.email)}; if(TEAM) RAWS('chamae_sess',sess); else S('sess',sess)};
async function token(){if(!sess) return null; if(TEAM){const st=RAWG('chamae_sess'); if(st&&st.rt!==sess.rt&&(st.exp||0)>=(sess.exp||0)) sess=st} if(Date.now()<sess.exp) return sess.at; try{setSess(await auth('token?grant_type=refresh_token',{refresh_token:sess.rt})); return sess.at}catch(e){if(TEAM){const st=RAWG('chamae_sess'); if(st&&Date.now()<st.exp){sess=st; return sess.at}} sess=null; if(!TEAM) S('sess',null); TEAM=false; return null}}
async function api(path){const t=await token(); if(!t) throw new Error('Entre novamente'); const r=await fetch(SB+'/rest/v1/'+path,{headers:{apikey:KEY,Authorization:'Bearer '+t}}); if(!r.ok) throw new Error('HTTP '+r.status); return r.json()}
async function rpc(fn,args){const t=await token(); if(!t){lock(); throw new Error('Entre novamente')} const r=await fetch(SB+'/rest/v1/rpc/'+fn,{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+t,'Content-Type':'application/json'},body:JSON.stringify(args||{})}); const tx=await r.text();
  if(!r.ok){let m=tx; try{m=JSON.parse(tx).message||tx}catch(e){} if(/sem_acesso/.test(m)) throw new Error('Seu acesso não está liberado para esta empresa.'); if(/Could not find the function|PGRST202/.test(m)) throw new Error('O portal novo ainda está sendo ativado. Tente de novo mais tarde.'); throw new Error(m.slice(0,200)||('HTTP '+r.status))}
  return tx?JSON.parse(tx):null}
const senhaOk=p=>p.length>=8&&/[a-z]/i.test(p)&&/\d/.test(p);
const ERRS=m=>/invalid login|invalid_grant|invalid/i.test(m)?'E-mail ou senha incorretos.':/registered|already/i.test(m)?'Este e-mail já tem senha. Use "Entrar" ou "Esqueci minha senha".':/rate|security purposes/i.test(m)?'Muitas tentativas. Espere um minuto e tente de novo.':m;
function lock(msg,modo){$('#lock').hidden=false; $('#hd').hidden=true; $('#bnav').hidden=true; $('#prev').hidden=true; formLogin(modo||'entrar',msg)}
function formLogin(modo,msg){const f=$('#lform'); const em=G('email')||'';
  const T={entrar:['Entre com o e-mail que seu vendedor liberou','Entrar'],novo:['Primeiro acesso: use o e-mail que seu vendedor liberou e crie uma senha com pelo menos 8 caracteres, letras e números','Criar senha e entrar'],esqueci:['Informe seu e-mail. Mandamos um link para você criar uma senha nova.','Enviar link'],nova:['Crie sua senha nova (pelo menos 8 caracteres, com letras e números)','Salvar senha nova']}[modo];
  f.innerHTML=`<p>${T[0]}</p><form id="lf">${modo==='nova'?'':`<input id="le" type="email" autocomplete="username" placeholder="E-mail" required value="${esc(em)}">`}${modo==='esqueci'?'':`<input id="ls" type="password" autocomplete="${modo==='entrar'?'current-password':'new-password'}" placeholder="${modo==='entrar'?'Senha':'Senha nova'}" required>`}${modo==='novo'||modo==='nova'?'<input id="ls2" type="password" autocomplete="new-password" placeholder="Repita a senha" required>':''}
   <button class="btn g big" type="submit">${T[1]}</button></form><div class="msg" id="lmsg">${esc(msg||'')}</div>
   <div class="row" style="justify-content:center;gap:14px">${modo!=='entrar'?'<button class="lk" data-lm="entrar">Já tenho senha</button>':''}${modo!=='novo'&&modo!=='nova'?'<button class="lk" data-lm="novo">Primeiro acesso</button>':''}${modo!=='esqueci'&&modo!=='nova'?'<button class="lk" data-lm="esqueci">Esqueci minha senha</button>':''}</div>`;
  f.onclick=e=>{const b=e.target.closest('[data-lm]'); if(b) formLogin(b.dataset.lm)};
  $('#lf').onsubmit=async e=>{e.preventDefault(); const m=$('#lmsg'); const E=$('#le'), P=$('#ls'), P2=$('#ls2'); const em2=E?E.value.trim().toLowerCase():''; if(E) S('email',em2);
    if(P2&&P.value!==P2.value) return m.textContent='As duas senhas não são iguais.'; if((modo==='novo'||modo==='nova')&&!senhaOk(P.value)) return m.textContent='A senha precisa ter pelo menos 8 caracteres, com letras e números.';
    m.textContent='Aguarde…'; try{
      if(modo==='entrar'){TEAM=false; setSess(await auth('token?grant_type=password',{email:em2,password:P.value})); return inicio()}
      if(modo==='novo'){const j=await auth('signup',{email:em2,password:P.value}); if(j.access_token){setSess(j); return inicio()} return formLogin('entrar','Conta criada. Se chegar um e-mail de confirmação, abra o link e depois entre aqui.')}
      if(modo==='esqueci'){await auth('recover',{email:em2,redirect_to:location.origin+location.pathname}); return formLogin('entrar','Se este e-mail estiver liberado, você vai receber o link em alguns minutos (olhe também o spam).')}
      if(modo==='nova'){const j=await auth('user',{password:P.value},'PUT',sess&&sess.at); if(j&&j.email) sess.email=j.email; S('sess',sess); toast('Senha nova salva.'); return inicio()}
    }catch(err){m.textContent=ERRS(err.message)}}}
/* link do e-mail "esqueci minha senha" volta com #access_token=…&type=recovery */
(function(){const h=new URLSearchParams(location.hash.slice(1)); if(h.get('access_token')){TEAM=false; setSess({access_token:h.get('access_token'),refresh_token:h.get('refresh_token'),expires_in:+h.get('expires_in')||3600,user:{}}); history.replaceState(null,'',location.pathname+location.search); if(h.get('type')==='recovery') sess.recovery=true}})();

/* ---------- dados ---------- */
let ME=null, EQ=false, REPS=[], CAT={}, ULT=null, ITS=null, ROUTE='novo', CTX={};
const repOf=id=>REPS.find(r=>r.id===id)||{id,nome:id,prazos:[]};
const cartK=()=>'cart_'+(ME&&ME.cnpj), cart=()=>G(cartK())||{}, setCart=c=>{S(cartK(),c); badges()};
const pzSel=rep=>{const r=repOf(rep); const s=(G('pz_'+ME.cnpj)||{})[rep]; const L=r.prazos||[]; return L.find(p=>p.n===s)||L.find(p=>r.prazo_hab&&norm(p.n)===norm(r.prazo_hab))||L[0]||null};
const setPz=(rep,n)=>{const m=G('pz_'+ME.cnpj)||{}; m[rep]=n; S('pz_'+ME.cnpj,m)};
const unitEnc=(rep,pz)=>(rep==='marluvas'||rep==='medix')&&pz&&pz.enc>0;
const puDe=(rep,p,pz)=>p.preco==null?null:r2(p.preco*(unitEnc(rep,pz)?1+pz.enc/100:1));
async function catalogo(rep){if(CAT[rep]) return CAT[rep]; const L=await rpc('portal_catalogo',{p_cnpj:ME.cnpj,p_rep:rep}); L.forEach(p=>{p.rep=rep; p.preco=p.preco==null?null:+p.preco}); return CAT[rep]=L}
let EST=null; async function estoqueMedix(){if(EST) return EST; try{EST=(await (await fetch('/medix-luvas/estoque.json',{cache:'no-store'})).json()).d||{}}catch(e){EST={}} return EST}
function disp(p){if(p.rep==='medix'&&EST){const s=EST[p.cod]; if(s) return s[0]==='S'?['ok','Em estoque']:['wa',s[1]?'Previsão '+s[1]:'Sob consulta']}
  if(p.rep==='marluvas'&&p.est) return p.est==='MTS'?['ok','Pronta entrega']:['wa','Sob encomenda']; if(p.prazo_ent) return ['wa','Entrega em '+p.prazo_ent+' dias']; return null}
/* histórico → produto do catálogo (Marluvas vem com a numeração: 700258-40 → 700258) */
function achar(C,cod){const k=norm(cod); return C.find(p=>norm(p.cod)===k)||C.find(p=>p.ref&&norm(p.ref)===k)||(/-\d{2}$/.test(k)?C.find(p=>norm(p.cod)===k.replace(/-\d{2}$/,'')):null)}

async function inicio(){$('#lock').hidden=false; $('#lform').innerHTML='<p>Carregando…</p>';
  if(sess&&sess.recovery){delete sess.recovery; return formLogin('nova')}
  let eu; try{eu=await rpc('portal_eu')}catch(e){return lock(e.message)}
  EQ=!!eu.equipe; const qs=new URLSearchParams(location.search);
  if(EQ){const cn=(qs.get('cnpj')||G('prevcnpj')||'').replace(/\D/g,''); if(!cn) return formPrev(); try{ME=await rpc('portal_cliente',{p_cnpj:cn})}catch(e){return formPrev(e.message)} if(!ME) return formPrev('CNPJ não encontrado nos clientes.'); S('prevcnpj',cn)}
  else{const A=eu.acessos||[]; if(!A.length) return lock('Seu acesso ainda não foi liberado. Fale com seu vendedor Chamae.'); const pref=G('cnpj'); ME=A.find(a=>a.cnpj===pref)||A[0]; ME.todos=A}
  try{REPS=await rpc('portal_reps',{p_cnpj:ME.cnpj})}catch(e){return lock(e.message)}
  REPS=REPS.filter(r=>r.comprou||r.tem_tabela);
  $('#lock').hidden=true; $('#hd').hidden=false; $('#bnav').hidden=false;
  $('#who').textContent=(ME.fantasia||ME.razao||'')+(ME.vendedor?' · vendedor '+ME.vendedor:'');
  const pv=$('#prev'); pv.hidden=!EQ; if(EQ) pv.innerHTML=`👀 Você está vendo o portal <b>como o cliente ${esc(ME.fantasia||ME.razao)}</b>. O envio de pedido fica desligado. <a href="#" id="trocaPrev">Trocar cliente</a>`;
  if(EQ) $('#trocaPrev').onclick=e=>{e.preventDefault(); sair()}; $('#hsair').textContent=EQ?'Trocar cliente':'Sair';
  if(!EQ&&ME.todos.length>1){const w=$('#who'); w.innerHTML=`<select id="trocaCli" style="padding:2px 6px;font-size:13px;width:auto">${ME.todos.map(a=>`<option value="${a.cnpj}"${a.cnpj===ME.cnpj?' selected':''}>${esc(a.fantasia||a.razao||a.cnpj)}</option>`).join('')}</select>`; $('#trocaCli').onchange=e=>{S('cnpj',e.target.value); CAT={}; ULT=ITS=null; inicio()}}
  badges(); go(qs.get('t')||'novo')}
function formPrev(msg){$('#lock').hidden=false; $('#hd').hidden=true; $('#bnav').hidden=true; $('#prev').hidden=true; const f=$('#lform');
  f.innerHTML=`<p><b>Modo de teste da equipe</b><br>Escolha um cliente para ver o portal exatamente como ele vê. O envio de pedido fica desligado.</p>
   <input id="pc" type="search" placeholder="Buscar cliente por nome, fantasia ou CNPJ" autocomplete="off"><div class="msg">${esc(msg||'')}</div><div id="plst" class="plst"><p>Carregando…</p></div><button class="lk" id="psair">Sair</button>`;
  $('#psair').onclick=sair; const L=$('#plst');
  const lista=(T,R)=>{L.innerHTML=(T?`<small>${esc(T)}</small>`:'')+(R.map(c=>`<button class="pcli" data-cn="${esc(c.cnpj)}"><b>${esc(c.fantasia||c.razao||c.cnpj)}</b><span>${esc(c.razao||'')}${c.cidade?' · '+esc(c.cidade)+(c.uf?'/'+esc(c.uf):''):''}${c.x?' · '+esc(c.x):''}</span></button>`).join('')||'<p>Nenhum cliente encontrado.</p>')};
  L.onclick=e=>{const b=e.target.closest('[data-cn]'); if(b){S('prevcnpj',b.dataset.cn); CAT={}; ULT=ITS=null; inicio()}};
  (async()=>{try{const [A,P]=await Promise.all([api('b2b_acessos?select=cnpj,ultimo_acesso&ativo=eq.true').catch(()=>[]),api('pedidos?select=cnpj,data&order=data.desc.nullslast&limit=400').catch(()=>[])]);
    const ord=[...new Set([...A.map(a=>a.cnpj),...P.map(p=>p.cnpj)])].filter(Boolean).slice(0,15); if(!ord.length) return lista('',[]);
    const C=await api(`clientes?select=cnpj,razao,fantasia,cidade,uf&cnpj=in.(${ord.join(',')})`); const lib=new Set(A.map(a=>a.cnpj));
    lista('Com acesso liberado e quem comprou por último',ord.map(cn=>{const c=C.find(x=>x.cnpj===cn)||{cnpj:cn}; return {...c,x:lib.has(cn)?'acesso liberado':''}}))}catch(e){lista('',[])}})();
  let tm; $('#pc').oninput=e=>{clearTimeout(tm); const q=e.target.value.trim(); tm=setTimeout(async()=>{if(q.length<2) return; const d=q.replace(/\D/g,''); const w=q.replace(/[*,()]/g,' ').trim();
    try{const R=await api(`clientes?select=cnpj,razao,fantasia,cidade,uf&or=(${d.length>=4?'cnpj.like.*'+d+'*,':''}razao.ilike.*${encodeURIComponent(w)}*,fantasia.ilike.*${encodeURIComponent(w)}*)&limit=20`); lista(R.length+' encontrados',R)}catch(err){lista('',[])}},250)}}
function sair(){if(TEAM&&EQ){S('prevcnpj',null); ME=null; CAT={}; ULT=ITS=null; history.replaceState(null,'',location.pathname); return formPrev()} sess=null; S('sess',null); TEAM=false; ME=null; CAT={}; ULT=ITS=null; lock()}
$('#hsair').onclick=()=>{if(EQ) return sair(); if(confirm('Sair do portal?')) sair()};

/* ---------- navegação ---------- */
function go(r,c){ROUTE=r; CTX=c||{}; document.querySelectorAll('[data-go]').forEach(b=>b.classList.toggle('on',b.dataset.go===r)); scrollTo(0,0); const m=$('#main'); m.onclick=m.onchange=m.oninput=null; ({novo,cat:catV,cart:cartV,peds:pedsV}[r]||novo)().catch(e=>{m.innerHTML=`<div class="card bad">Não consegui carregar: ${esc(e.message)}</div>`})}
document.addEventListener('click',e=>{const b=e.target.closest('[data-go]'); if(b&&!b.closest('#main')) go(b.dataset.go)});
$('#hcart').onclick=()=>go('cart');
$('#hbusca').onsubmit=e=>{e.preventDefault(); go('cat',{q:$('#hq').value.trim()})};
function badges(){const c=cart(); let n=0, tot=0; Object.entries(c).forEach(([rep,o])=>{const C=CAT[rep]; const pz=REPS.length?pzSel(rep):null; Object.entries(o).forEach(([pid,q])=>{n++; const p=C&&C.find(x=>x.id==pid); if(p&&p.preco!=null) tot+=puDe(rep,p,pz)*q*(1+(+p.ipi||0)/100)})});
  $('#hcn').textContent=n?`${n} ${n>1?'itens':'item'}${tot?' · '+brl(tot):''}`:'Carrinho'; ['#tcn','#bcn'].forEach(s=>{const el=$(s); el.hidden=!n; el.textContent=n})}
function addCart(rep,pid,q,set){const c=cart(); c[rep]=c[rep]||{}; const p=(CAT[rep]||[]).find(x=>x.id==pid); const mu=(p&&p.mult)||1; let v=set?q:(c[rep][pid]||0)+q; v=Math.max(0,Math.ceil((+v||0)/mu)*mu); if(v) c[rep][pid]=v; else delete c[rep][pid]; if(!Object.keys(c[rep]).length) delete c[rep]; setCart(c); return v}

/* ---------- logo da representada (igual ao repIcon do Sistema) ---------- */
function ricon(r,sz){sz=sz||28; r=typeof r==='string'?repOf(r):r; const ini=String(r.nome||r.id).split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase();
  return r.logo?`<span class="ricon" style="width:${sz}px;height:${sz}px"><img src="${esc(r.logo)}" alt=""></span>`:`<span class="ricon" style="width:${sz}px;height:${sz}px;background:${esc(r.cor||'#2a3157')};font-size:${Math.round(sz*.4)}px">${esc(ini)}</span>`}
/* ---------- cartão de produto ---------- */
const ICO={marluvas:'🥾',medix:'🧤',sigma:'🔧',marcon:'🔩',camper:'🧥',zm:'💧'};
const imgH=(p,cls)=>p.img?`<img src="${esc(p.img)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ph',textContent:'${ICO[p.rep]||'📦'}'}))">`:`<span class="ph">${ICO[p.rep]||'📦'}</span>`;
function pcard(p,h){const d=disp(p), pz=pzSel(p.rep), pu=puDe(p.rep,p,pz), q=(cart()[p.rep]||{})[p.id]||'';
  const ult=h?(()=>{const dif=p.preco!=null&&h.ult_preco?p.preco-h.ult_preco:0; /* compara sem o encargo do prazo (o histórico do Reprio grava o preço sem encargo) */ return `<div class="ult">Última compra ${dbr(h.ult)} · ${h.ult_qtd} ${esc(p.un||'un')}${h.ult_preco?' · '+brl(h.ult_preco)+(Math.abs(dif)>=.01?` <span class="${dif>0?'up':'dn'}">${dif>0?'▲':'▼'}</span>`:''):''}</div>`})():'';
  return `<div class="pc" data-pid="${p.id}" data-rep="${p.rep}"><div class="pimg">${imgH(p)}</div><div class="fb">${ricon(p.rep,18)} ${esc(repOf(p.rep).nome)} · ${esc(p.cod)}${p.ref&&p.ref!==p.cod?' · '+esc(p.ref):''}</div><div class="nm">${esc(String(p.descricao||'').slice(0,90))}</div>
   <div>${p.ca?`<span class="tag">CA ${esc(p.ca)}</span>`:''}${d?`<span class="tag ${d[0]}">${esc(d[1])}</span>`:''}${p.emb?`<span class="tag">${esc(p.emb)}</span>`:''}${(p.mult||1)>1?`<span class="tag">múltiplo ${p.mult}</span>`:''}</div>
   <div class="pr">${pu!=null?brl(pu)+` <small>s/ IPI${+p.ipi?' · IPI '+String(+p.ipi).replace('.',',')+'%':''}</small>`:'<small>Preço sob consulta</small>'}</div>${ult}
   <div class="qty"><button data-m aria-label="Menos">−</button><input data-q type="number" inputmode="numeric" min="0" value="${q}" placeholder="${h&&h.ult_qtd?h.ult_qtd:0}" aria-label="Quantidade"><button data-p aria-label="Mais">+</button><button class="btn g" data-add>${q?'✓ No carrinho':'Adicionar'}</button></div></div>`}
function ligaCards(root){root.addEventListener('click',e=>{const c=e.target.closest('.pc'); if(!c) return; const rep=c.dataset.rep, pid=+c.dataset.pid, p=(CAT[rep]||[]).find(x=>x.id===pid); const mu=(p&&p.mult)||1, inp=c.querySelector('[data-q]');
    if(e.target.closest('[data-m]')){inp.value=Math.max(0,(+inp.value||0)-mu)||''; return} if(e.target.closest('[data-p]')){inp.value=(+inp.value||0)+mu; return}
    if(e.target.closest('[data-add]')){let v=+inp.value||+inp.placeholder||mu; v=addCart(rep,pid,v,true); inp.value=v||''; const b=c.querySelector('[data-add]'); b.textContent=v?'✓ No carrinho':'Adicionar'; toast(v?`${p.cod}: ${v} no carrinho`:'Removido do carrinho',1800)}})}

/* ---------- 🔁 Comprar de novo ---------- */
async function novo(){const m=$('#main'); m.innerHTML='<div class="h2">Comprar de novo</div><p class="hint">Carregando suas compras…</p>';
  if(!ULT) [ULT,ITS]=await Promise.all([rpc('portal_ultimos',{p_cnpj:ME.cnpj}),rpc('portal_itens',{p_cnpj:ME.cnpj})]);
  const reps=[...new Set([...ULT.map(u=>u.rep),...ITS.map(i=>i.rep)])].filter(r=>REPS.some(x=>x.id===r));
  await Promise.all(reps.map(catalogo)); if(reps.includes('medix')) await estoqueMedix(); if(!m.isConnected||ROUTE!=='novo') return;
  /* itens de sempre: junta as numerações da Marluvas no mesmo produto */
  const H=new Map(); ITS.forEach(i=>{if(!CAT[i.rep]) return; const p=achar(CAT[i.rep],i.cod); if(!p) return; const k=p.rep+'|'+p.id, h=H.get(k);
    if(!h) H.set(k,{p,n:i.n,ult:i.ult,ult_qtd:+i.ult_qtd||0,ult_preco:i.ult_preco?+i.ult_preco:null,ciclo:i.ciclo});
    else{if(i.ult>h.ult){h.ult=i.ult; h.ult_qtd=+i.ult_qtd||0; h.ult_preco=i.ult_preco?+i.ult_preco:h.ult_preco} else if(i.ult===h.ult) h.ult_qtd+=(+i.ult_qtd||0); h.n=Math.max(h.n,i.n); h.ciclo=h.ciclo||i.ciclo}});
  const HL=[...H.values()].sort((a,b)=>b.n-a.n||String(b.ult).localeCompare(String(a.ult)));
  const repor=HL.filter(h=>h.ciclo&&h.ciclo>=7&&dias(h.ult)>=h.ciclo&&dias(h.ult)<=h.ciclo*3&&h.p.preco!=null).slice(0,5);
  const UL=ULT.filter(u=>REPS.some(x=>x.id===u.rep)).slice(0,6); let fr=CTX.fr||'';
  if(!UL.length&&!HL.length){m.innerHTML=`<div class="h2">Comprar de novo</div><div class="card vazio"><p>Ainda não encontramos compras anteriores da sua empresa por aqui.</p><button class="btn g" data-go="cat">Ver o catálogo</button></div>`; m.onclick=e=>{const b=e.target.closest('[data-go]'); if(b) go(b.dataset.go)}; return}
  const fabs=[...new Set(HL.map(h=>h.p.rep))];
  const grid=()=>{const L=HL.filter(h=>!fr||h.p.rep===fr); const n=CTX.n||24; return `${L.slice(0,n).map(h=>pcard(h.p,h)).join('')}`+(L.length>n?`</div><div class="mais"><button class="btn l" data-mais>Mostrar mais (${L.length-n})</button>`:'')};
  m.innerHTML=`<div class="novo"><section><div class="h2">Seus últimos pedidos</div>
    ${UL.map(u=>{const r=repOf(u.rep); return `<div class="fab" style="--c:${esc(r.cor||'#2a3157')}"><div class="r1"><b>${ricon(r,30)} ${esc(r.nome)}</b><span class="v">${brl(u.valor)}</span></div><div class="hint">${dbr(u.data)}${u.num?' · Nº '+esc(u.num):''} · ${u.itens.length} ${u.itens.length>1?'itens':'item'}${u.oc?' · OC '+esc(u.oc):''}</div>
      <div class="acts"><button class="btn g" data-rep1="${esc(u.id)}">🔁 Repetir este pedido</button><button class="btn l" data-ver="${esc(u.id)}">Ver itens</button></div><ul data-lst="${esc(u.id)}" hidden>${u.itens.map(i=>`<li><span>${esc(i.cod)} · ${esc(String(i.desc||'').slice(0,46))}</span><b>${+i.qtd}</b></li>`).join('')}</ul></div>`}).join('')||'<p class="hint">Nenhum pedido anterior encontrado.</p>'}
    ${repor.length?`<div class="repor"><b>⏰ Está na hora de repor</b><div class="hint" style="margin-bottom:4px">Itens que você costuma comprar e que já passaram do tempo de sempre.</div>${repor.map(h=>`<div class="it"><span><b>${esc(h.p.cod)}</b> ${esc(String(h.p.descricao||'').slice(0,40))}<br><span class="hint">a cada ~${h.ciclo} dias · última ${dbr(h.ult)}</span></span><button class="btn g" data-rp="${h.p.rep}|${h.p.id}|${h.ult_qtd}">+ ${h.ult_qtd}</button></div>`).join('')}</div>`:''}
   </section><section><div class="h2">Meus itens de sempre</div>${fabs.length>1?`<div class="chips">${['',...fabs].map(f=>`<button class="chip${f===fr?' on':''}" data-fr="${f}">${f?ricon(f,20)+' '+esc(repOf(f).nome):'Todas'}</button>`).join('')}</div>`:''}<div class="pl" id="pl">${grid()}</div></section></div>`;
  ligaCards(m);
  m.onclick=async e=>{const t=e.target;
    const v=t.closest('[data-ver]'); if(v){const l=m.querySelector(`[data-lst="${CSS.escape(v.dataset.ver)}"]`); l.hidden=!l.hidden; v.textContent=l.hidden?'Ver itens':'Esconder itens'; return}
    const rp=t.closest('[data-rep1]'); if(rp){const u=ULT.find(x=>x.id===rp.dataset.rep1); const C=CAT[u.rep]||[]; const soma={}; const falta=[]; u.itens.forEach(i=>{const p=achar(C,i.cod); if(!p){falta.push(i.cod); return} soma[p.id]=(soma[p.id]||0)+(+i.qtd||0)});
      Object.entries(soma).forEach(([pid,q])=>addCart(u.rep,+pid,q,true)); const n=Object.keys(soma).length;
      toast(n?`${n} ${n>1?'itens':'item'} de ${repOf(u.rep).nome} no carrinho, com o preço de hoje.${falta.length?' '+falta.length+' saíram de linha: fale com seu vendedor.':''}`:'Os itens deste pedido não estão mais no catálogo. Fale com seu vendedor.',4200); if(n) go('cart',{rep:u.rep}); return}
    const ad=t.closest('[data-rp]'); if(ad){const [rep,pid,q]=ad.dataset.rp.split('|'); const v2=addCart(rep,+pid,+q||1,true); ad.textContent='✓ '+v2; toast('Adicionado ao carrinho',1600); return}
    const f=t.closest('[data-fr]'); if(f){fr=f.dataset.fr; CTX.fr=fr; CTX.n=24; m.querySelectorAll('[data-fr]').forEach(x=>x.classList.toggle('on',x===f)); $('#pl').innerHTML=grid(); return}
    if(t.closest('[data-mais]')){CTX.n=(CTX.n||24)+24; return novo()}}}

/* ---------- 📦 Catálogo ---------- */
async function catV(){const m=$('#main'); if(!REPS.length){m.innerHTML='<div class="card vazio">Nenhuma fábrica liberada ainda. Fale com seu vendedor.</div>'; return}
  let rep=CTX.rep||G('catrep')||REPS[0].id; if(!REPS.some(r=>r.id===rep)) rep=REPS[0].id; let q=CTX.q||'', g='', n=48;
  m.innerHTML=`<div class="h2">Catálogo</div><div class="chips">${REPS.map(r=>`<button class="chip${r.id===rep?' on':''}" data-cr="${r.id}">${ricon(r,20)} ${esc(r.nome)}</button>`).join('')}</div><p class="hint">Carregando ${esc(repOf(rep).nome)}…</p>`;
  const C=await catalogo(rep); if(rep==='medix') await estoqueMedix(); if(!m.isConnected||ROUTE!=='cat') return; S('catrep',rep);
  const grupos=[...new Set(C.map(p=>p.grupo).filter(Boolean))].sort(); const r=repOf(rep);
  m.innerHTML=`<div class="h2">Catálogo</div><div class="chips">${REPS.map(x=>`<button class="chip${x.id===rep?' on':''}" data-cr="${x.id}">${ricon(x,20)} ${esc(x.nome)}</button>`).join('')}</div>
   ${r.tem_tabela?'':'<p class="card warn">A tabela de preços desta fábrica ainda não foi definida para você. Pode montar o pedido: o vendedor confirma os preços.</p>'}
   <input id="q" type="search" placeholder="Buscar em ${esc(r.nome)} por código, nome ou CA" value="${esc(q)}" style="margin-bottom:10px">
   ${grupos.length>1&&grupos.length<40?`<div class="chips">${['',...grupos].map(x=>`<button class="chip${x===g?' on':''}" data-g="${esc(x)}">${x?esc(x):'Todos'}</button>`).join('')}</div>`:''}
   <p class="hint" id="cnt"></p><div class="pl" id="pl"></div><div class="mais" id="mais"></div>`;
  const draw=()=>{const w=norm(q).split(/\s+/).filter(Boolean); const L=C.filter(p=>(!g||p.grupo===g)&&(!w.length||w.every(x=>norm([p.cod,p.ref,p.descricao,p.ca,p.grupo].join(' ')).includes(x))));
    $('#cnt').textContent=L.length+' produtos'; $('#pl').innerHTML=L.slice(0,n).map(p=>pcard(p)).join('')||'<p class="hint">Nada encontrado. Tente outra palavra.</p>'; $('#mais').innerHTML=L.length>n?`<button class="btn l" data-mais>Mostrar mais (${L.length-n})</button>`:''};
  draw(); ligaCards(m); let tm; $('#q').oninput=e=>{clearTimeout(tm); tm=setTimeout(()=>{q=e.target.value; n=48; draw()},200)};
  m.onclick=e=>{const c=e.target.closest('[data-cr]'); if(c) return go('cat',{rep:c.dataset.cr}); const x=e.target.closest('[data-g]'); if(x){g=x.dataset.g; n=48; m.querySelectorAll('[data-g]').forEach(y=>y.classList.toggle('on',y===x)); return draw()} if(e.target.closest('[data-mais]')){n+=48; draw()}}}

/* ---------- 🛒 Carrinho ---------- */
function contas(rep){const c=cart()[rep]||{}, C=CAT[rep]||[], pz=pzSel(rep); const L=Object.entries(c).map(([pid,q])=>{const p=C.find(x=>x.id==pid); if(!p) return null; const pu=puDe(rep,p,pz); return {p,q,pu,tot:pu==null?0:r2(pu*q),ipi:pu==null?0:pu*q*(+p.ipi||0)/100}}).filter(Boolean);
  const sub=L.reduce((s,x)=>s+x.tot,0), ipi=r2(L.reduce((s,x)=>s+x.ipi,0)); const aj=pz&&pz.enc&&!unitEnc(rep,pz)?Math.round((sub+ipi)*pz.enc)/100:0; const r=repOf(rep); const min=(pz&&+pz.min)||+r.pedido_min||0;
  return {L,sub,ipi,aj,total:r2(sub+ipi+aj),pz,min,falta:min&&sub<min?min-sub:0,semPreco:L.some(x=>x.pu==null)}}
async function cartV(){const m=$('#main'); const c=cart(); const reps=Object.keys(c).filter(r=>REPS.some(x=>x.id===r));
  if(!reps.length){m.innerHTML=`<div class="h2">Carrinho</div><div class="card vazio"><p>Seu carrinho está vazio.</p><div class="row" style="justify-content:center"><button class="btn g" data-go="novo">🔁 Comprar de novo</button><button class="btn l" data-go="cat">📦 Ver catálogo</button></div></div>`; m.onclick=e=>{const b=e.target.closest('[data-go]'); if(b) go(b.dataset.go)}; return}
  m.innerHTML='<div class="h2">Carrinho</div><p class="hint">Calculando…</p>'; await Promise.all(reps.map(catalogo)); if(!m.isConnected||ROUTE!=='cart') return; badges();
  const K=reps.map(rep=>({rep,r:repOf(rep),...contas(rep)})); const tot=K.reduce((s,k)=>s+k.total,0);
  m.innerHTML=`<div class="h2">Carrinho</div><div class="cart"><section>${K.map(k=>`<div class="cbl" style="--c:${esc(k.r.cor||'#2a3157')}" data-blk="${k.rep}"><h3>${ricon(k.r,32)} ${esc(k.r.nome)}</h3>
     ${k.L.map(x=>`<div class="cl" data-pid="${x.p.id}"><div class="mi">${imgH(x.p)}</div><div style="min-width:0"><b style="font-size:14px">${esc(x.p.cod)}</b> <span class="hint">${esc(String(x.p.descricao||'').slice(0,60))}</span>
       <div class="row" style="margin-top:4px"><div class="qty"><button data-cm aria-label="Menos">−</button><input data-cq type="number" inputmode="numeric" value="${x.q}" aria-label="Quantidade"><button data-cp aria-label="Mais">+</button></div><span class="hint">× ${x.pu!=null?brl(x.pu):'sob consulta'}</span><button class="x" data-cx>Remover</button></div></div><div class="tt">${x.pu!=null?brl(x.tot):'—'}</div></div>`).join('')}
     <label class="f" style="margin-top:10px">Prazo de pagamento<select data-pz="${k.rep}">${(k.r.prazos||[]).map(p=>`<option value="${esc(p.n)}"${k.pz&&k.pz.n===p.n?' selected':''}>${esc(p.n)}${p.enc?` · ${p.enc>0?'encargo':'desconto'} ${String(Math.abs(p.enc)).replace('.',',')}%`:''}</option>`).join('')||'<option value="">Combinar com o vendedor</option>'}</select></label>
     ${k.pz&&k.pz.enc&&unitEnc(k.rep,k.pz)?`<div class="hint" style="margin-top:4px">Encargo de ${String(k.pz.enc).replace('.',',')}% deste prazo já está nos preços.</div>`:''}
     <div style="margin-top:8px"><div class="tl"><span>Produtos (sem IPI)</span><b>${brl(k.sub)}</b></div><div class="tl"><span>IPI</span><b>${brl(k.ipi)}</b></div>${k.aj?`<div class="tl"><span>${k.aj<0?'Desconto':'Encargo'} do prazo</span><b>${brl(k.aj)}</b></div>`:''}<div class="tl t"><span>Total ${esc(k.r.nome)}</span><span>${brl(k.total)}</span></div></div>
     ${k.falta?`<div class="minw">Pedido mínimo ${esc(k.r.nome)}${k.pz&&k.pz.min?' neste prazo':''}: ${brl(k.min)} · <b>faltam ${brl(k.falta)}</b></div>`:''}${k.semPreco?'<div class="minw">Tem item sem preço na sua tabela: o vendedor confirma o valor.</div>':''}
     ${k.rep==='marluvas'?'<div class="hint" style="margin-top:6px">Marluvas: escreva a numeração (ex.: 38=4, 40=6) na observação ou combine com o vendedor.</div>':''}
     ${k.r.frete?`<div class="hint" style="margin-top:4px">${esc(k.r.frete)}</div>`:''}</div>`).join('')}</section>
   <aside class="side"><div class="card" style="display:grid;gap:10px"><b style="font-family:var(--display);font-size:20px;text-transform:uppercase">Finalizar</b>
     ${K.map(k=>`<div class="tl"><span>${ricon(k.r,20)} ${esc(k.r.nome)}</span><b>${brl(k.total)}</b></div>`).join('')}<div class="tl t"><span>Total</span><span>${brl(tot)}</span></div>
     <label class="f">Sua ordem de compra (opcional)<input id="oc" maxlength="60" value="${esc(G('oc_'+ME.cnpj)||'')}"></label>
     <label class="f">Observação (opcional)<textarea id="obs" rows="3" maxlength="1000">${esc(G('obs_'+ME.cnpj)||'')}</textarea></label>
     <button class="btn g big" id="env"${EQ?' disabled title="Visualização da equipe"':''}>Enviar pedido${K.length>1?'s ('+K.length+' fábricas)':''}</button>
     <p class="hint" style="margin:0">Seu vendedor${ME.vendedor?' '+esc(ME.vendedor):''} recebe na hora, confere e confirma com você. ${K.length>1?'Cada fábrica vira um pedido separado.':''}</p>
     <button class="btn l" data-go="cat">Continuar comprando</button></div></aside></div>`;
  const setQ=(blk,pid,v)=>{addCart(blk,pid,v,true); cartV()};
  m.onclick=async e=>{const t=e.target; const b=t.closest('[data-go]'); if(b) return go(b.dataset.go); const cl=t.closest('.cl'), blk=t.closest('[data-blk]');
    if(cl&&blk){const pid=+cl.dataset.pid, rep=blk.dataset.blk, p=CAT[rep].find(x=>x.id===pid), mu=p.mult||1, cur=(cart()[rep]||{})[pid]||0;
      if(t.closest('[data-cm]')) return setQ(rep,pid,cur-mu); if(t.closest('[data-cp]')) return setQ(rep,pid,cur+mu); if(t.closest('[data-cx]')) return setQ(rep,pid,0)}
    if(t.id==='env') return enviar(K)};
  m.onchange=e=>{const t=e.target; if(t.matches('[data-cq]')){const cl=t.closest('.cl'), blk=t.closest('[data-blk]'); return setQ(blk.dataset.blk,+cl.dataset.pid,+t.value||0)} if(t.matches('[data-pz]')){setPz(t.dataset.pz,t.value); cartV()}};
  m.oninput=e=>{if(e.target.id==='oc') S('oc_'+ME.cnpj,e.target.value); if(e.target.id==='obs') S('obs_'+ME.cnpj,e.target.value)}}
async function enviar(K){if(EQ) return toast('Visualização da equipe: o envio fica desligado.');
  const abaixo=K.filter(k=>k.falta); if(abaixo.length&&!confirm(`${abaixo.map(k=>k.r.nome).join(', ')} está abaixo do pedido mínimo. Enviar mesmo assim para o vendedor avaliar?`)) return;
  const b=$('#env'); b.disabled=true; b.textContent='Enviando…'; const oc=$('#oc').value.trim(), obs=$('#obs').value.trim(); const ok=[], erro=[];
  for(const k of K){try{const r=await rpc('portal_enviar',{p_cnpj:ME.cnpj,p_rep:k.rep,p_itens:k.L.map(x=>({pid:x.p.id,qt:x.q})),p_prazo:k.pz?k.pz.n:'',p_oc:oc,p_obs:obs}); ok.push({k,r}); const c=cart(); delete c[k.rep]; setCart(c)}catch(err){erro.push({k,m:err.message})}}
  if(ok.length){S('oc_'+ME.cnpj,''); S('obs_'+ME.cnpj,'')} ULT=null;
  const m=$('#main'); m.innerHTML=`<div class="card vazio" style="max-width:560px;margin:20px auto;display:grid;gap:10px"><div style="font-size:52px">${ok.length?'✅':'⚠️'}</div><div class="h2" style="margin:0">${ok.length?'Pedido enviado!':'Não consegui enviar'}</div>
    ${ok.map(({k,r})=>`<div class="tl"><span>${esc(k.r.nome)} · ${r.itens} ${r.itens>1?'itens':'item'}</span><b>${brl(r.total)}</b></div>`).join('')}
    ${ok.length?`<p>Seu vendedor${ME.vendedor?' '+esc(ME.vendedor):''} já recebeu, confere e confirma com você. Acompanhe em <b>Meus pedidos</b>.</p>`:''}
    ${erro.map(x=>`<p class="bad">${esc(x.k.r.nome)}: ${esc(x.m)} (continua no carrinho)</p>`).join('')}
    <div class="row" style="justify-content:center"><button class="btn g" data-go="peds">Ver meus pedidos</button><button class="btn l" data-go="novo">Voltar</button></div></div>`;
  m.onclick=e=>{const x=e.target.closest('[data-go]'); if(x) go(x.dataset.go)}}

/* ---------- 📄 Meus pedidos ---------- */
const STP={aguardando_aprovacao:['Recebido · em conferência','s1'],orcamento:['Em conferência','s1'],aprovado_transmissao:['Confirmado','s2'],aguardando_atg:['Confirmado · aguardando liberação','s2'],transmitido:['Enviado à fábrica','s3'],cancelado:['Cancelado','s4']};
async function pedsV(){const m=$('#main'); m.innerHTML='<div class="h2">Meus pedidos</div><p class="hint">Carregando…</p>'; const P=await rpc('portal_pedidos',{p_cnpj:ME.cnpj}); if(!m.isConnected||ROUTE!=='peds') return;
  m.innerHTML=`<div class="h2">Meus pedidos</div><div class="cart"><section><div class="card" style="display:grid;gap:2px"><b style="margin-bottom:6px">Enviados pelo portal</b>
    ${P.portal.map(o=>{const s=STP[o.status]||[o.status||'—','']; return `<div style="border-top:1px solid var(--surface2);padding:9px 0"><div class="row" style="justify-content:space-between"><b>${ricon(o.rep,22)} ${esc(repOf(o.rep).nome)} · ${dbr(o.criado_em)}</b><span class="st ${s[1]}">${esc(s[0])}</span></div><div class="row" style="justify-content:space-between"><span class="hint">${o.itens} ${o.itens>1?'itens':'item'}${o.prazo?' · '+esc(o.prazo):''}${o.oc?' · OC '+esc(o.oc):''}</span><b>${brl(o.total)}</b></div>
      <details><summary class="hint" style="cursor:pointer">Ver itens</summary>${(o.linhas||[]).map(l=>`<div class="tl"><span>${esc(l.cod)} · ${esc(String(l.desc||'').slice(0,50))} × ${+l.qt}</span><span>${brl((+l.qt||0)*(+l.pu||0))}</span></div>`).join('')}</details></div>`}).join('')||'<p class="hint">Nenhum pedido enviado pelo portal ainda.</p>'}</div></section>
   <aside><div class="card" style="display:grid;gap:2px"><b style="margin-bottom:6px">Histórico de compras</b>${P.historico.map(p=>`<div class="tl" style="border-top:1px solid var(--surface2);padding:7px 0"><span>${dbr(p.data)} · ${esc(p.representada)}${p.num?' · Nº '+esc(p.num):''}${p.oc?'<br><span class="hint">OC '+esc(p.oc)+'</span>':''}</span><b>${brl(p.valor)}</b></div>`).join('')||'<p class="hint">Nenhum.</p>'}</div></aside></div>`}

if(sess) inicio().catch(e=>lock(e.message)); else lock();
})();
