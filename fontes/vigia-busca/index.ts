// Vigia de preços (17/12/2026): busca anúncios de um produto no Mercado Livre (API oficial, app "Chamae Sistema")
// e no Google Shopping (SerpApi: Amazon, Magalu, Shopee, sites próprios). Só leitura. Acesso só para eh_equipe().
// Segredos: ML_APP_ID, ML_SECRET (app do ML, token client_credentials) e SERPAPI_KEY (plano grátis 250 buscas/mês).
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
  }));
}

Deno.serve(async (rq) => {
  if (rq.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const resp = (o: unknown, s = 200) => Response.json(o, { status: s, headers: CORS });
  try {
    if (!(await ehEquipe(rq.headers.get('Authorization') ?? ''))) return resp({ erro: 'Sem acesso.' }, 403);
    const b = await rq.json().catch(() => ({}));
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
