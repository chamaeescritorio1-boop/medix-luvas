// Vigia de preços (17/12/2026): busca anúncios de um produto no Mercado Livre (API oficial, app "Chamae Sistema")
// e no Google Shopping (SerpApi: Amazon, Magalu, Shopee, sites próprios). Só leitura. Acesso só para eh_equipe().
// Segredos: ML_APP_ID, ML_SECRET (app do ML, token client_credentials) e SERPAPI_KEY (plano grátis 250 buscas/mês).
// acao 'ia' (17/12): IA da Groq (GROQ_API_KEY, a mesma dos agentes) diz se cada título é o mesmo item.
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
Responda "sim" se é o mesmo item; "nao" se é outro modelo, outra marca, outra capacidade, kit/combo com outros itens, peça de reposição ou acessório; "talvez" se faltam dados no título para ter certeza.
Responda SOMENTE com JSON: {"r":[{"i":0,"v":"sim|nao|talvez","m":"motivo curto (até 8 palavras)"}]} com todos os índices recebidos.`;
async function iaMesmo(prod: any, itens: any[]) {
  const key = Deno.env.get('GROQ_API_KEY'); if (!key) throw new Error('Falta a chave da IA (GROQ_API_KEY) no Supabase.');
  const user = 'PRODUTO: ' + JSON.stringify({ marca: prod.marca, codigo: prod.cod, referencia: prod.ref, descricao: prod.n }) + '\nANÚNCIOS:\n' + itens.slice(0, 40).map((x, i) => `${i}. ${String(x.titulo || '').slice(0, 160)} | loja: ${String(x.loja || '').slice(0, 40)} | R$ ${x.preco}`).join('\n');
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: await modelo(key), temperature: 0, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: IA_SIS }, { role: 'user', content: user }] }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('A IA não respondeu (' + (j.error?.message || r.status) + ')');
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
  const p = precoDoHtml(h);
  return p ? { url: u, preco: p, ativo: true } : { url: u, erro: 'não achei o preço na página' };
}

Deno.serve(async (rq) => {
  if (rq.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const resp = (o: unknown, s = 200) => Response.json(o, { status: s, headers: CORS });
  try {
    if (!(await ehEquipe(rq.headers.get('Authorization') ?? ''))) return resp({ erro: 'Sem acesso.' }, 403);
    const b = await rq.json().catch(() => ({}));
    if (b.acao === 'ia') { try { return resp({ ok: true, r: await iaMesmo(b.produto || {}, Array.isArray(b.itens) ? b.itens : []) }); } catch (e) { return resp({ ok: false, erro: String((e as Error).message || e) }); } }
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
