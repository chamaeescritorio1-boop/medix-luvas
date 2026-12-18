-- Pós-venda parte 2 (18/12/2026): recompra prevista + CAs dos itens que cada cliente compra (alerta de CA vencendo)
create table if not exists public.recompra_avisos (
  cnpj text not null, rep text not null, previsto date not null,
  em timestamptz not null default now(), por text, canal text,
  primary key (cnpj, rep, previsto)
);
alter table public.recompra_avisos enable row level security;
drop policy if exists p_rca_all on public.recompra_avisos;
create policy p_rca_all on public.recompra_avisos for all to authenticated using (eh_equipe()) with check (eh_equipe());
revoke all on public.recompra_avisos from anon;
grant select, insert, update, delete on public.recompra_avisos to authenticated;

-- clientes cuja próxima compra (pelo ritmo dos últimos 24 meses, mínimo 3 compras) cai entre 15 dias atrás e 7 dias à frente
create or replace function public.posvenda_recompra() returns jsonb
language plpgsql stable security definer set search_path=public as $$
begin
  if not eh_equipe() then raise exception 'sem acesso'; end if;
  return coalesce((select jsonb_agg(row_to_json(z)::jsonb order by z.previsto) from (
    with v as (
      select p.id, p.cnpj, p.cliente, p.representada rep, p.data, p.valor, p.vendedor, p.itens
      from public.pedidos p
      where p.data > current_date - 730 and (p.status='finalizado' or p.status ilike 'aprovado%') and p.cnpj is not null
        and not exists (select 1 from public.pedidos_excluidos e where e.id=p.id)
    ), d as (
      select cnpj, rep, data, lag(data) over (partition by cnpj, rep order by data) ant from (select distinct cnpj, rep, data from v) s
    ), c as (
      select cnpj, rep, count(*)+1 compras, percentile_cont(0.5) within group (order by (data-ant)) ciclo, max(data) ultima
      from d where ant is not null and data-ant >= 7 group by cnpj, rep having count(*) >= 2
    )
    select c.cnpj, c.rep, c.compras, round(c.ciclo)::int ciclo, c.ultima, (c.ultima + round(c.ciclo)::int) previsto,
      u.id ult_id, u.valor ult_valor, u.itens ult_itens, u.vendedor vend, u.cliente,
      (select jsonb_build_object('nome',cp.nome,'tel',coalesce(nullif(cp.whatsapp,''),cp.telefone),'email',cp.email)
         from public.cliente_pessoas cp where cp.cnpj=c.cnpj order by cp.principal desc nulls last, cp.no_pdf desc nulls last, cp.id limit 1) pessoa,
      (select jsonb_build_object('tel',k.telefone,'email',k.email,'fantasia',k.fantasia) from public.clientes k where k.cnpj=c.cnpj) cli,
      (select to_jsonb(a) from public.recompra_avisos a where a.cnpj=c.cnpj and a.rep=c.rep and a.previsto=(c.ultima + round(c.ciclo)::int)) aviso
    from c
    join lateral (select * from v where v.cnpj=c.cnpj and v.rep=c.rep order by v.data desc, v.valor desc nulls last limit 1) u on true
    where c.ciclo between 7 and 240
      and (c.ultima + round(c.ciclo)::int) between current_date - 15 and current_date + 7
  ) z), '[]'::jsonb);
end $$;
revoke all on function public.posvenda_recompra() from public, anon;
grant execute on function public.posvenda_recompra() to authenticated;

-- CAs dos itens comprados nos últimos p_meses (Marluvas, Medix, Ultra Safe… — produtos com CA cadastrado), com os clientes de cada CA
create or replace function public.posvenda_cas(p_meses int default 24) returns jsonb
language plpgsql stable security definer set search_path=public as $$
begin
  if not eh_equipe() then raise exception 'sem acesso'; end if;
  return coalesce((select jsonb_agg(row_to_json(y)::jsonb) from (
    select x.ca, x.rep, min(x.cod) cod, min(x.descricao) descricao, max(x.ultima) ultima,
      jsonb_agg(jsonb_build_object('cnpj',x.cnpj,'cliente',x.cliente,'vend',x.vend,'ultima',x.ultima,'qtd',x.qtd) order by x.ultima desc) clientes
    from (
      select regexp_replace(pr.ca,'\D','','g') ca, pr.rep, min(pr.cod) cod, min(coalesce(pr.descricao,pr.ref)) descricao,
        p.cnpj, max(p.cliente) cliente, max(p.vendedor) vend, max(p.data) ultima, sum(i.qtd) qtd
      from public.pedidos p
      join public.pedido_itens i on i.pedido_id=p.id
      join public.produtos pr on pr.rep=lower(replace(p.representada,' ','')) and (pr.cod=i.cod or pr.cod=split_part(i.cod,'-',1)) and coalesce(pr.ca,'')<>''
      where p.data > current_date - (greatest(1,least(coalesce(p_meses,24),36))*30) and (p.status='finalizado' or p.status ilike 'aprovado%') and p.cnpj is not null
        and not exists (select 1 from public.pedidos_excluidos e where e.id=p.id)
      group by 1, 2, p.cnpj
    ) x group by x.ca, x.rep
  ) y), '[]'::jsonb);
end $$;
revoke all on function public.posvenda_cas(int) from public, anon;
grant execute on function public.posvenda_cas(int) to authenticated;
