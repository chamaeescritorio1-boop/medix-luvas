-- Orçamento por link (18/12/2026): o cliente abre o orçamento no celular, vê itens com foto/CA/ficha,
-- o vídeo do vendedor (opcional) e aprova/pede ajuste. Reaproveita a tabela retornos (tipo 'vivo')
-- e a função retorno_responder do cartão placar. O vendedor é avisado quando o cliente abre.
alter table public.retornos add column if not exists aberturas int not null default 0;
alter table public.retornos add column if not exists ultimo_acesso timestamptz;
alter table public.retornos add column if not exists extra jsonb not null default '{}'::jsonb;  -- {video, fone, validade, recado}
drop policy if exists p_ret_upd on public.retornos;
create policy p_ret_upd on public.retornos for update to authenticated using (eh_equipe()) with check (eh_equipe());
grant update (extra, comprador) on public.retornos to authenticated;
create index if not exists retornos_vend on public.retornos(vendedor_id, ultimo_acesso desc);

-- retorno_ver também passa a contar as aberturas (cartão placar)
create or replace function public.retorno_ver(p_token text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare r public.retornos;
begin
  if p_token is null or length(p_token)<20 then return null; end if;
  select * into r from public.retornos where token=p_token;
  if not found then return null; end if;
  update public.retornos set aberto_em=coalesce(aberto_em,now()), aberturas=aberturas+1, ultimo_acesso=now() where id=r.id;
  return jsonb_build_object('tipo',r.tipo,'num',r.num,'rep',r.rep,'cliente',r.cliente,'comprador',r.comprador,
    'total',r.total,'itens',r.itens,'vendedor',r.vendedor_nome,'resposta',r.resposta,'detalhe',r.detalhe,
    'criado_em',r.criado_em,'respondido_em',r.respondido_em);
end $$;

-- o cliente (sem login) vê o orçamento daquele link: itens, preço, foto, CA e ficha
create or replace function public.orcamento_vivo_ver(p_token text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare r public.retornos; o public.orcamentos; itens jsonb; ln jsonb; it jsonb; lead int;
begin
  if p_token is null or length(p_token)<20 then return null; end if;
  select * into r from public.retornos where token=p_token;
  if not found then return null; end if;
  if r.criado_em < now()-interval '60 days' then return jsonb_build_object('expirado',true,'vendedor',r.vendedor_nome); end if;
  update public.retornos set aberto_em=coalesce(aberto_em,now()), aberturas=aberturas+1, ultimo_acesso=now() where id=r.id;
  select * into o from public.orcamentos where id=r.orcamento_id;
  ln := case when jsonb_typeof(o.dados->'linhas')='array' then o.dados->'linhas' else '[]'::jsonb end;
  it := case when jsonb_typeof(o.dados->'itens')='array' then o.dados->'itens' else '[]'::jsonb end;
  select max(case when l->>'lt' ~ '^[0-9]+$' then (l->>'lt')::int end) into lead from jsonb_array_elements(ln) l;
  select coalesce(jsonb_agg(jsonb_build_object(
      'cod',l->>'cod','desc',left(l->>'desc',160),'qt',l->'qt','gq',l->'gq','un',coalesce(p.un,''),
      'pu',l->'pu','ipi',l->'ipi','lt',l->'lt','ca',coalesce(p.ca,''),'img',coalesce(p.img,''),'ficha',coalesce(p.ficha,''))
      order by n),'[]'::jsonb) into itens
  from jsonb_array_elements(ln) with ordinality as x(l,n)
  left join lateral (
    select pr.un, pr.ca, pr.img, pr.ficha from public.produtos pr
    where pr.id = case when (it->((n-1)::int)->>'pid') ~ '^[0-9]+$' then (it->((n-1)::int)->>'pid')::bigint end
       or (pr.rep = lower(replace(coalesce(o.app, r.rep,''),' ','')) and pr.cod = l->>'cod')
    order by (pr.id::text = it->((n-1)::int)->>'pid') desc limit 1) p on true
  where n <= 120;
  return jsonb_build_object('tipo',r.tipo,'num',r.num,'rep',r.rep,'cliente',coalesce(r.cliente,o.cliente),'comprador',r.comprador,
    'vendedor',r.vendedor_nome,'total',coalesce(o.total,r.total),'prazo',o.dados->>'prazo','obs',left(coalesce(o.dados->>'obs',''),600),
    'lead',lead,'status',o.status,'criado_em',r.criado_em,'orc_em',o.criado_em,'extra',r.extra,'itens',itens,
    'resposta',r.resposta,'detalhe',r.detalhe,'respondido_em',r.respondido_em);
end $$;

-- resposta: textos próprios quando vem do orçamento por link
create or replace function public.retorno_responder(p_token text, p_resposta text, p_detalhe jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare r public.retornos; tx text; tit text; volta date; d jsonb := coalesce(p_detalhe,'{}'::jsonb);
begin
  if p_resposta not in ('fechar','ajustar','nao') then raise exception 'resposta inválida'; end if;
  if length(d::text)>2000 then raise exception 'texto muito grande'; end if;
  select * into r from public.retornos where token=p_token for update;
  if not found then raise exception 'link inválido'; end if;
  if r.criado_em < now()-interval '60 days' then raise exception 'link expirado'; end if;
  update public.retornos set resposta=p_resposta, detalhe=d, respondido_em=now(), aberto_em=coalesce(aberto_em,now()) where id=r.id;
  if r.tipo='vivo' then
    tit := case p_resposta when 'fechar' then '✅ Cliente APROVOU o orçamento' when 'ajustar' then '✏️ Cliente pediu ajuste no orçamento' else '🤝 Cliente: dessa vez não' end;
  else
    tit := case p_resposta when 'fechar' then '⚽ GOL! Cliente quer fechar' when 'ajustar' then '🔄 Cliente pediu ajuste' else '🤝 Cliente: fica pro próximo jogo' end;
  end if;
  tx := tit||' — orçamento '||coalesce(r.num,'')||' ('||coalesce(r.rep,'')||')'
    ||case when coalesce(d->>'texto','')<>'' then ': '||(d->>'texto') else '' end
    ||case when coalesce(d->>'motivo','')<>'' then ' · motivo: '||(d->>'motivo') else '' end
    ||' [respondeu pelo '||case when r.tipo='vivo' then 'orçamento por link' else 'cartão placar' end||case when coalesce(r.comprador,'')<>'' then ', '||r.comprador else '' end||']';
  volta := case p_resposta when 'nao' then current_date + coalesce(nullif(d->>'dias','')::int,30) else null end;
  if r.cnpj is not null then
    insert into public.contatos(user_id,cnpj,representada,tipo,texto,retorno,resultado,usuario_nome)
    values (r.vendedor_id,r.cnpj,r.rep,'whatsapp',left(tx,1500),volta,
      case p_resposta when 'fechar' then 'Vai comprar' when 'ajustar' then 'Vai pensar' else 'Retornar depois' end,
      r.vendedor_nome);
  end if;
  if p_resposta <> 'nao' then
    insert into public.tarefas(titulo,tipo,cnpj,cliente,rep,orcamento_id,vence,responsavel,responsavel_nome,feita,obs,criado_por)
    values (left(tit||' – '||coalesce(r.cliente,''),200),'followup',r.cnpj,r.cliente,r.rep,r.orcamento_id,current_date,
      r.vendedor_id,r.vendedor_nome,false,left(tx,1500),r.vendedor_id);
  end if;
  return jsonb_build_object('ok',true,'vendedor',r.vendedor_nome);
end $$;

revoke all on function public.orcamento_vivo_ver(text) from public;
grant execute on function public.orcamento_vivo_ver(text) to anon, authenticated;
grant execute on function public.retorno_ver(text) to anon, authenticated;
