drop function if exists public.posvenda_responder(text,text,jsonb);
drop function if exists public.posvenda_ver(text);
drop function if exists public.posvenda_garantir(text,text);
drop function if exists public.posvenda_fila(int);
drop function if exists public.posvenda_nf(text,text,date);
drop table if exists public.posvenda;
drop function if exists public.posvenda_cas(int);
drop function if exists public.posvenda_recompra();
drop table if exists public.recompra_avisos;
-- orçamento por link
drop policy if exists p_ret_upd on public.retornos;
drop function if exists public.orcamento_vivo_ver(text);
alter table public.retornos drop column if exists aberturas, drop column if exists ultimo_acesso, drop column if exists extra;
