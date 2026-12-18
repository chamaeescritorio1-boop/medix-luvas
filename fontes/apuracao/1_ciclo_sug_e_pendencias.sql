-- 18/12/2026 (apuração geral). Desfazer: 1_desfazer.sql
-- 1) "virou pedido": grava SÓ o campo dados.ciclo_sug (antes o Início regravava o orçamento inteiro e podia apagar uma edição feita no mesmo minuto).
create or replace function public.orc_ciclo_sug(p_id text, p_sug jsonb)
returns void language sql security invoker set search_path=public as $$
  update orcamentos set dados = jsonb_set(coalesce(dados,'{}'::jsonb), '{ciclo_sug}', p_sug, true)
   where id = p_id and not coalesce((dados->>'ciclo_ign')::boolean,false)
     and coalesce(dados->'ciclo_sug'->>'id','') is distinct from coalesce(p_sug->>'id','');
$$;
revoke execute on function public.orc_ciclo_sug(text,jsonb) from public, anon;
grant execute on function public.orc_ciclo_sug(text,jsonb) to authenticated;
-- 2) Pendências do catálogo: produtos ativos sem foto ou sem preço em nenhuma tabela.
create or replace function public.pendencias_catalogo()
returns table(id bigint, rep text, cod text, descricao text, sem_foto boolean, sem_preco boolean)
language sql stable security invoker set search_path=public as $$
  select p.id, p.rep, p.cod, p.descricao, coalesce(p.img,'')='' , not exists(select 1 from precos x where x.produto_id=p.id)
    from produtos p
   where p.ativo and (select eh_equipe())
     and (coalesce(p.img,'')='' or not exists(select 1 from precos x where x.produto_id=p.id))
   order by p.rep, p.cod;
$$;
revoke execute on function public.pendencias_catalogo() from public, anon;
grant execute on function public.pendencias_catalogo() to authenticated;
