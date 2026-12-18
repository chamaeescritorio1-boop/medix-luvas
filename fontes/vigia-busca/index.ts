// Vigia de preços (17/12/2026): busca anúncios de um produto no Mercado Livre (API oficial, app "Chamae Sistema")
// e no Google Shopping (SerpApi: Amazon, Magalu, Shopee, sites próprios). Só leitura. Acesso só para eh_equipe().
// Segredos: ML_APP_ID, ML_SECRET (app do ML, token client_credentials) e SERPAPI_KEY (plano grátis 250 buscas/mês).
// acao 'ia' (17/12): IA da Groq (GROQ_API_KEY, a mesma dos agentes) diz se cada título é o mesmo item.
// acao 'site' (17/12): acha o produto no site do próprio cliente pelo sitemap (respeita o robots.txt).
// acao 'conferir' (17/12): abre o anúncio de novo e lê o preço atual (JSON-LD/meta; ML pela API), para saber se corrigiu.
const SB = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const cache = new Map<string, { t: number; v: unknown }>();
let mlTok = { v: '', ate: 0 };

async function ehEquipe(auth: string) {
  const r = await fetch(SB + '/rest/v1/rpc/eh_equipe', {
    method: 'POST', headers: { apikey: ANON, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}',
  });
  return r.ok && (await r.json()) === true;
}

async function tokenML() {
  if (mlTok.v && Date.now() < mlTok.ate) return mlTok.v;
  const id = Deno.env.get('ML_APP_ID'), sec = Deno.env.get('ML_SECRET');
  if (!id || !sec) throw new Error('Faltam as chaves do Mercado Livre (ML_APP_ID e ML_SECRET) no Supabase.');
  const r = await fetch('https://api.mercadolibre.com/oauth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: sec }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('O Mercado Livre recusou o login do app (' + (j.message || j.error || r.status) + '). O app já foi aprovado?');
  mlTok = { v: j.access_token, ate: Date.now() + (Number(j.expires_in) || 21600) * 1000 - 120000 };
  return mlTok.v;
}

async function buscaML(q: string) {
  const tk = await tokenML();
  const r = await fetch('https://api.mercadolibre.com/sites/MLB/search?limit=40&q=' + encodeURIComponent(q), { headers: { Authorization: 'Bearer ' + tk } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('O Mercado Livre recusou a busca (' + r.status + (j.message ? ': ' + j.message : '') + ')');
  return (j.results || []).map((x: any) => ({
    url: x.permalink, site: 'Mercado Livre', titulo: x.title, preco: Number(x.price) || 0,
    frete_gratis: !!x.shipping?.free_shipping, full: x.shipping?.logistic_type === 'fulfillment',
    loja: x.seller?.nickname || x.official_store_name || '', ml_seller: x.seller?.id ?? null, img: x.thumbnail || '',
    vendidos: Number(x.sold_quantity) || null, tipo: x.listing_type_id === 'gold_pro' ? 'Premium' : x.listing_type_id === 'gold_special' ? 'Clássico' : '',
  }));
}

async function buscaGS(q: string) {
  const k = Deno.env.get('SERPAPI_KEY');
  if (!k) throw new Error('Falta a chave do SerpApi (SERPAPI_KEY) no Supabase.');
  const u = 'https://serpapi.com/search.json?' + new URLSearchParams({ engine: 'google_shopping', q, gl: 'br', hl: 'pt-br', google_domain: 'google.com.br', api_key: k });
  const r = await fetch(u);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error('O Google Shopping não respondeu (' + (j.error || r.status) + ')');
  return (j.shopping_results || []).map((x: any) => ({
    url: x.product_link || x.link || '', site: x.source || 'Google Shopping', titulo: x.title, preco: Number(x.extracted_price) || 0,
    frete_gratis: /gr[aá]tis/i.test(String(x.delivery || '')), loja: x.source || '', img: x.thumbnail || '',
    vendidos: vendidosTxt(x), aval: Number(x.reviews) || null, nota: Number(x.rating) || null,
  }));
}

/* "+1 mil vendidos", "500+ vendidos" que o Google às vezes mostra no card */
function vendidosTxt(x: any) {
  const m = JSON.stringify([x.extensions, x.tag, x.snippet]).match(/(\d+(?:[.,]\d+)?)\s*(mil)?\s*\+?\s*vendid/i);
  if (!m) return null; const n = Number(m[1].replace(',', '.')) * (m[2] ? 1000 : 1); return n || null;
}


// ---------- IA: é o mesmo item? ----------
const PREF_GROQ = ['openai/gpt-oss-120b', 'moonshotai/kimi-k2-instruct-0905', 'llama-3.3-70b-versatile', 'qwen/qwen3-32b', 'openai/gpt-oss-20b'];
let modeloGroq: string | null = null;
async function modelo(key: string) {
  const fixo = Deno.env.get('GROQ_LLM_MODEL'); if (fixo) return fixo;
  if (modeloGroq) return modeloGroq;
  const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: 'Bearer ' + key } });
  const ids: string[] = r.ok ? ((await r.json()).data || []).map((m: any) => String(m.id)) : [];
  modeloGroq = PREF_GROQ.find((m) => ids.includes(m)) || ids.find((id) => /gpt-oss|kimi|llama|qwen/i.test(id)) || 'llama-3.3-70b-versatile';
  return modeloGroq;
}
const IA_SIS = `Você compara anúncios de lojas online com UM produto de catálogo (ferramentas, EPI, calçados). Para cada título diga se o anúncio vende EXATAMENTE o mesmo item (mesma marca, mesmo modelo/código, mesma capacidade/tamanho/voltagem, mesma quantidade por embalagem).
Se o título não traz o código mas traz a mesma marca, o mesmo tipo e as mesmas especificações principais da descrição (capacidade, versão como "desmontável", material) e nada contradiz, responda "sim".
Calçados, luvas e roupas vêm em grade: o número/tamanho escolhido no anúncio (ex.: Nº 40, tam. G) NÃO muda o item. Mesmo número de CA = mesmo item.
Responda "sim" se é o mesmo item; "nao" se é outro modelo, outra marca, outra capacidade, kit/combo com outros itens, peça de reposição ou acessório; "talvez" se faltam dados no título para ter certeza.
Responda SOMENTE com JSON: {"r":[{"i":0,"v":"sim|nao|talvez","m":"motivo curto (até 8 palavras)"}]} com todos os índices recebidos.`;
async function iaMesmo(prod: any, itens: any[]) {
  const key = Deno.env.get('GROQ_API_KEY'); if (!key) throw new Error('Falta a chave da IA (GROQ_API_KEY) no Supabase.');
  const user = 'PRODUTO: ' + JSON.stringify({ marca: prod.marca, codigo: prod.cod, referencia: prod.ref, descricao: prod.n, ca: prod.ca || undefined }) + '\nANÚNCIOS:\n' + itens.slice(0, 40).map((x, i) => `${i}. ${String(x.titulo || '').slice(0, 110)} | R$ ${x.preco}`).join('\n');
  // 18/12: se um modelo bater no limite por minuto da Groq, tenta os outros (cada modelo tem limite próprio)
  const prim = await modelo(key); const fila = [prim, ...PREF_GROQ.filter((m) => m !== prim)]; let j: any = {}, ok = false, ultimo = '';
  for (const md of fila) {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: md, temperature: 0, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: IA_SIS }, { role: 'user', content: user }] }),
    });
    j = await r.json().catch(() => ({}));
    if (r.ok) { ok = true; break; }
    ultimo = j.error?.message || String(r.status);
    if (!(r.status === 429 || r.status === 413 || r.status === 404 || r.status === 400 || r.status >= 500)) break;
  }
  if (!ok) throw new Error('A IA não respondeu (' + ultimo.slice(0, 120) + ')');
  const o = JSON.parse(j.choices?.[0]?.message?.content || '{}');
  return (o.r || []).map((x: any) => ({ i: Number(x.i), v: ['sim', 'nao', 'talvez'].includes(x.v) ? x.v : 'talvez', m: String(x.m || '').slice(0, 80) }));
}

// ---------- conferir: preço atual do anúncio ----------
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const num = (v: unknown) => { const s = String(v ?? '').trim(); if (!s) return 0; const n = /,\d{1,2}$/.test(s) ? Number(s.replace(/\./g, '').replace(',', '.')) : Number(s.replace(/,/g, '')); return n > 0 ? n : 0; };
function precoDoHtml(h: string) {
  const vals: number[] = [];
  for (const m of h.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const walk = (o: any): void => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) return o.forEach(walk); for (const k of ['price', 'lowPrice']) if (o[k] != null && num(o[k])) vals.push(num(o[k])); if (o.offers) walk(o.offers); if (o['@graph']) walk(o['@graph']); }; walk(JSON.parse(m[1].trim())); } catch { /* json quebrado */ }
    if (vals.length) break;
  }
  if (!vals.length) for (const re of [/property=["'](?:product|og):price:amount["'][^>]*content=["']([^"']+)/i, /content=["']([^"']+)["'][^>]*property=["'](?:product|og):price:amount/i, /itemprop=["']price["'][^>]*content=["']([^"']+)/i, /content=["']([^"']+)["'][^>]*itemprop=["']price["']/i]) { const m = h.match(re); if (m && num(m[1])) { vals.push(num(m[1])); break; } }
  return vals.length ? Math.min(...vals) : 0;
}
async function conferir(a: any) {
  const u = String(a.url || '');
  const mid = (u.match(/MLB-?(\d{6,})/i) || [])[1];
  if (mid) { try { const tk = await tokenML(); const r = await fetch('https://api.mercadolibre.com/items/MLB' + mid, { headers: { Authorization: 'Bearer ' + tk } }); if (r.ok) { const x = await r.json(); return { url: u, preco: Number(x.price) || 0, ativo: x.status === 'active' }; } } catch { /* cai na página */ } }
  if (!/^https?:\/\//.test(u) || /google\.[a-z.]+\/(shopping|search)/.test(u)) return { url: u, erro: 'link do Google: não dá para abrir direto' };
  const host = (() => { try { return new URL(u).hostname; } catch { return ''; } })();
  if (!host || /^(localhost|\d+\.\d+\.\d+\.\d+|\[.*\])$/.test(host) || !host.includes('.')) return { url: u, erro: 'link inválido' };
  const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9', Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(12000) });
  if (r.status === 404 || r.status === 410) return { url: u, preco: 0, ativo: false };
  if (!r.ok) return { url: u, erro: 'a loja recusou (' + r.status + ')' };
  const h = (await r.text()).slice(0, 1_500_000);
  const p = precoPagina(h).preco;
  return p ? { url: u, preco: p, ativo: true } : { url: u, erro: 'não achei o preço na página' };
}


// ---------- site do próprio cliente (17/12): acha o produto pelo mapa do site (sitemap), sem usar a busca do site (robots.txt costuma bloquear ?q=) ----------
const smCache = new Map<string, { t: number; v: [string, string][]; dis: string[] }>();
const compact = (s: string) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
function codRe(k: string) { const ch = compact(k).split(''); if (ch.length < 3) return null; return new RegExp('(^|[^a-z0-9])' + ch.join('[\\s\\-./_]?') + '(?![a-z0-9])', 'i'); }
const semAcento = (s: string) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
async function txt(u: string, max = 15_000_000) { const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xml,text/xml,*/*' }, redirect: 'follow', signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('o site respondeu ' + r.status);
  if (/\.gz(\?|$)/i.test(u) && r.body) { const t = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text(); return t.slice(0, max); }
  return (await r.text()).slice(0, max); }
const dec = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const permitido = (path: string, dis: string[]) => !dis.some((d) => { if (!d) return false; if (d.includes('*') || d.endsWith('$')) { const re = new RegExp('^' + d.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')); return re.test(path); } return path.startsWith(d); });
async function mapaDoSite(host: string) {
  const c = smCache.get(host); if (c && Date.now() - c.t < 12 * 3600e3) return c;
  let base = 'https://' + host;
  let rob = await txt(base + '/robots.txt', 200_000).catch(() => null);
  if (rob === null) { const w = await txt('https://www.' + host + '/robots.txt', 200_000).catch(() => null); if (w !== null) { base = 'https://www.' + host; rob = w; } }
  rob = rob || '';
  const dis: string[] = []; let todos = false;
  for (const l of rob.split(/\r?\n/)) { const m = l.match(/^\s*([a-z-]+)\s*:\s*(.*)$/i); if (!m) continue; const k = m[1].toLowerCase(), v = m[2].trim(); if (k === 'user-agent') todos = v === '*'; else if (k === 'disallow' && todos && v) dis.push(v); }
  let maps = [...rob.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]);
  maps = [...new Set([...maps, base + '/sitemap.xml', base + '/sitemap_index.xml', base + '/wp-sitemap.xml', base + '/product-sitemap.xml'])];
  const prod = (u: string) => (/produ|product|catalog|item|sku/i.test(u) ? 0 : /categ|blog|post|page|pagina|marca|brand|tag|autor|author|cms/i.test(u) ? 2 : 1);
  const urls: [string, string][] = []; const fila = maps.slice(0, 6); let n = 0; const vistos = new Set<string>();
  while (fila.length && n < 16) { fila.sort((a, b) => prod(a) - prod(b)); const u = fila.shift()!; if (vistos.has(u)) continue; vistos.add(u); n++; let x = ''; try { x = await txt(u); } catch { continue; }
    if (/<sitemapindex/i.test(x)) { for (const m of x.matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<\s\]]+)/gi)) if (fila.length < 60) fila.push(m[1].replace(/&amp;/g, '&')); continue; }
    for (const b of x.matchAll(/<url>([\s\S]*?)<\/url>/gi)) { const loc = (b[1].match(/<loc>\s*(?:<!\[CDATA\[)?([^<\s\]]+)/i) || [])[1]; if (!loc) continue; const tt = (b[1].match(/<image:title>\s*(?:<!\[CDATA\[)?([^<\]]+)/i) || [])[1] || ''; urls.push([loc.replace(/&amp;/g, '&'), tt.trim()]); } }
  const v = { t: Date.now(), v: [...new Map(urls.map((x) => [x[0], x])).values()], dis }; smCache.set(host, v); if (smCache.size > 10) smCache.delete(smCache.keys().next().value!); return v;
}
/* 18/12: preço à vista/Pix/boleto mostrado na página (o JSON-LD costuma trazer o preço do cartão/parcelado) */
function precoAVista(h: string, base: number) {
  const t = h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ').slice(0, 400_000);
  const vals: number[] = [];
  for (const m of t.matchAll(/(?:pix|[àa] vista|boleto)[^R$]{0,40}R\$\s*([\d.]+,\d{2})|R\$\s*([\d.]+,\d{2})[^R$\d]{0,40}(?:no pix|via pix|[àa] vista|no boleto|pagando (?:no|via) pix)/gi)) { const v = num(m[1] || m[2]); if (v) vals.push(v); }
  const ok = vals.filter((v) => !base || (v <= base * 1.001 && v >= base * 0.6));
  return ok.length ? Math.min(...ok) : 0;
}
function precoPagina(h: string) { const p0 = precoPagina0(h); const av = precoAVista(h, p0); return { preco: av || p0, cheio: av && av < p0 ? p0 : 0 }; }
function precoPagina0(h: string) { const p = precoDoHtml(h); if (p) return p; const v = [...h.matchAll(/data-price-amount=["']([\d.]+)["']/gi)].map((m) => Number(m[1])).filter((x) => x > 0); return v.length ? Math.min(...v) : 0; }
async function noSite(b: any) {
  const host = String(b.site || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) || /^(localhost|\d+\.\d+\.\d+\.\d+)$/.test(host)) throw new Error('site inválido');
  const M = await mapaDoSite(host);
  const res = [b.ref, b.cod].map((k: string) => codRe(k)).filter(Boolean) as RegExp[];
  if (!res.length) return { itens: [], urls: M.v.length };
  const achou = M.v.filter(([u, t]) => { const s = semAcento(dec(u.replace(/\/+$/, '').split('/').pop() || '') + ' ' + t); return res.some((r) => r.test(s)); }).slice(0, 5);
  const itens = await Promise.all(achou.map(async ([u, t]) => { const path = (() => { try { return new URL(u).pathname; } catch { return '/'; } })(); if (!permitido(path, M.dis)) return null;
    try { const h = await txt(u, 2_000_000); const og = (h.match(/property=["']og:title["'][^>]*content=["']([^"']+)/i) || [])[1]; const img = (h.match(/property=["']og:image["'][^>]*content=["']([^"']+)/i) || [])[1] || '';
      const pp = precoPagina(h); return { url: u, site: host, loja: b.loja || host, titulo: t || og || '', preco: pp.preco, preco_cheio: pp.cheio || null, avista: !!pp.cheio, img }; } catch (e) { return { url: u, site: host, loja: b.loja || host, titulo: t, preco: 0, erro: String((e as Error).message || e) }; } }));
  return { itens: itens.filter(Boolean), urls: M.v.length };
}

Deno.serve(async (rq) => {
  if (rq.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const resp = (o: unknown, s = 200) => Response.json(o, { status: s, headers: CORS });
  try {
    if (!(await ehEquipe(rq.headers.get('Authorization') ?? ''))) return resp({ erro: 'Sem acesso.' }, 403);
    const b = await rq.json().catch(() => ({}));
    if (b.acao === 'ia') { try { return resp({ ok: true, r: await iaMesmo(b.produto || {}, Array.isArray(b.itens) ? b.itens : []) }); } catch (e) { return resp({ ok: false, erro: String((e as Error).message || e) }); } }
    if (b.acao === 'site') { try { return resp({ ok: true, ...(await noSite(b)) }); } catch (e) { return resp({ ok: false, erro: String((e as Error).message || e) }); } }
    if (b.acao === 'conferir') { const A = (Array.isArray(b.anuncios) ? b.anuncios : []).slice(0, 25); const out = await Promise.all(A.map((a: any) => conferir(a).catch((e) => ({ url: a.url, erro: String((e as Error).message || e) })))); return resp({ ok: true, r: out }); }
    const q = String(b.q ?? '').trim().slice(0, 120);
    if (q.length < 3) return resp({ erro: 'Digite o que buscar.' }, 400);
    const fontes = (Array.isArray(b.fontes) ? b.fontes : ['ml', 'gs']).filter((f: string) => f === 'ml' || f === 'gs');
    const out: Record<string, unknown> = { q, ts: new Date().toISOString() };
    await Promise.all(fontes.map(async (f: string) => {
      const ck = f + '|' + q.toLowerCase();
      const c = cache.get(ck);
      if (c && Date.now() - c.t < 6 * 3600e3) { out[f] = c.v; return; }
      try { const itens = await (f === 'ml' ? buscaML(q) : buscaGS(q)); const v = { ok: true, itens }; cache.set(ck, { t: Date.now(), v }); out[f] = v; }
      catch (e) { out[f] = { ok: false, erro: String((e as Error).message || e) }; }
    }));
    if (cache.size > 300) cache.delete(cache.keys().next().value!);
    return resp(out);
  } catch (e) {
    return resp({ erro: String((e as Error).message || e) }, 500);
  }
});
