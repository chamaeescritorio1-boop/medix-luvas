-- Pós-venda (18/12/2026): avisos do pedido ao cliente + página pública de acompanhamento (/medix-luvas/pedido/?t=TOKEN)
create extension if not exists pgcrypto;
create table if not exists public.posvenda (
  id bigint generated always as identity primary key,
  token text not null unique default encode(extensions.gen_random_bytes(12),'hex'),
  orcamento_id text not null unique,
  cnpj text, cliente text, rep text, num text, comprador text,
  vendedor_id uuid, vendedor_nome text,
  avisos jsonb not null default '{}'::jsonb,   -- {transmitido:{em,por,canal}, faturado:{…}, entrega:{…}, nps:{…}}
  previsao date,
  criado_em timestamptz not null default now(),
  aberto_em timestamptz, aberturas int not null default 0,
  resposta text, detalhe jsonb, respondido_em timestamptz,
  nps int, nps_txt text, nps_em timestamptz,
  resolvido_em timestamptz, resolvido_por text
);
alter table public.posvenda enable row level security;
drop policy if exists p_pv_sel on public.posvenda;
drop policy if exists p_pv_ins on public.posvenda;
drop policy if exists p_pv_upd on public.posvenda;
create policy p_pv_sel on public.posvenda for select to authenticated using (eh_equipe());
create policy p_pv_ins on public.posvenda for insert to authenticated with check (eh_equipe());
create policy p_pv_upd on public.posvenda for update to authenticated using (eh_equipe()) with check (eh_equipe());
revoke all on public.posvenda from anon;
grant select, insert, update on public.posvenda to authenticated;

-- NF do pedido: fin_nfe ligada (pedido_id = 'sis-'||orçamento) ou XML ainda na fila do robô (mesmo cliente, emitido depois da transmissão)
create or replace function public.posvenda_nf(p_orc text, p_cnpj text, p_desde date) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare r record; x text;
begin
  select numero, emissao, xml, v_nf into r from public.fin_nfe
   where pedido_id = 'sis-'||p_orc and coalesce(cancelada,false)=false order by emissao limit 1;
  if found then
    x := r.xml;
    return jsonb_build_object('numero',r.numero,'emissao',r.emissao::date,'valor',r.v_nf,
      'transp',substring(coalesce(x,'') from '<transporta>.*?<xNome>([^<]+)</xNome>'));
  end if;
  if p_cnpj is null or length(p_cnpj)<11 then return null; end if;
  select xml into x from public.fin_xml_fila f
   where f.xml like '%<dest>%' and substring(f.xml from '<dest>.*?<CNPJ>([0-9]+)</CNPJ>') = p_cnpj
     and coalesce(substring(f.xml from '<dhEmi>([0-9-]{10})'),'')::text >= coalesce(p_desde,current_date-60)::text
     and f.chave not like '%-ev%'
     and not exists (select 1 from public.fin_nfe n where n.chave=f.chave and n.pedido_id is not null and n.pedido_id<>'sis-'||p_orc)
   order by substring(f.xml from '<dhEmi>([0-9-]{10})') limit 1;
  if x is null then return null; end if;
  return jsonb_build_object('numero',substring(x from '<nNF>([0-9]+)</nNF>'),
    'emissao',substring(x from '<dhEmi>([0-9-]{10})'),
    'transp',substring(x from '<transporta>.*?<xNome>([^<]+)</xNome>'),'fila',true);
exception when others then return null;
end $$;
revoke all on function public.posvenda_nf(text,text,date) from public, anon;

-- fila do Sistema: pedidos transmitidos nos últimos p_dias com o que se sabe de cada um
create or replace function public.posvenda_fila(p_dias int default 60) returns jsonb
language plpgsql stable security definer set search_path=public as $$
begin
  if not eh_equipe() then raise exception 'sem acesso'; end if;
  return coalesce((select jsonb_agg(row_to_json(t)::jsonb order by t.te desc) from (
    select o.id, o.cnpj, o.cliente, o.total, coalesce(o.dados->>'rep',o.app) rep, o.dados->>'num' num,
      o.dados->>'num_fabrica' num_fabrica, o.dados->>'oc' oc, o.dados->>'vend' vend,
      coalesce((o.dados->>'transmitido_em')::timestamptz, o.atualizado_em) te,
      o.dados->>'programado' programado,
      (select max(case when l->>'lt' ~ '^[0-9]+$' then (l->>'lt')::int end) from jsonb_array_elements(case when jsonb_typeof(o.dados->'linhas')='array' then o.dados->'linhas' else '[]'::jsonb end) l) lead,
      p.data_fat,
      public.posvenda_nf(o.id, o.cnpj, (coalesce((o.dados->>'transmitido_em')::timestamptz, o.atualizado_em))::date - 1) nf,
      (select jsonb_build_object('nome',cp.nome,'tel',coalesce(nullif(cp.whatsapp,''),cp.telefone),'email',cp.email)
         from public.cliente_pessoas cp where cp.cnpj=o.cnpj order by cp.principal desc nulls last, cp.no_pdf desc nulls last, cp.id limit 1) pessoa,
      (select jsonb_build_object('tel',c.telefone,'email',c.email,'fantasia',c.fantasia) from public.clientes c where c.cnpj=o.cnpj) cli,
      (select to_jsonb(v) from public.posvenda v where v.orcamento_id=o.id) pv
    from public.orcamentos o
    left join public.pedidos p on p.id='sis-'||o.id
    where o.status='transmitido'
      and coalesce((o.dados->>'transmitido_em')::timestamptz, o.atualizado_em) >= now() - make_interval(days => greatest(1,least(coalesce(p_dias,60),180)))
  ) t), '[]'::jsonb);
end $$;
revoke all on function public.posvenda_fila(int) from public, anon;
grant execute on function public.posvenda_fila(int) to authenticated;

-- cria (ou devolve) o link do pedido; vendedor = perfil cujo 1º nome = dados.vend, senão quem criou o orçamento
create or replace function public.posvenda_garantir(p_orc text, p_comprador text default null) returns jsonb
language plpgsql security definer set search_path=public as $$
declare o public.orcamentos; v public.posvenda; vid uuid; vn text;
begin
  if not eh_equipe() then raise exception 'sem acesso'; end if;
  select * into v from public.posvenda where orcamento_id=p_orc;
  if found then
    if p_comprador is not null and p_comprador<>'' and coalesce(v.comprador,'')<>p_comprador then update public.posvenda set comprador=p_comprador where id=v.id returning * into v; end if;
    return to_jsonb(v);
  end if;
  select * into o from public.orcamentos where id=p_orc;
  if not found then raise exception 'pedido não encontrado'; end if;
  select id, nome into vid, vn from public.perfis where upper(split_part(trim(nome),' ',1)) = upper(coalesce(o.dados->>'vend','#')) limit 1;
  if vid is null then vid := o.user_id; select nome into vn from public.perfis where id=vid; end if;
  insert into public.posvenda(orcamento_id,cnpj,cliente,rep,num,comprador,vendedor_id,vendedor_nome)
  values (o.id,o.cnpj,o.cliente,coalesce(o.dados->>'rep',o.app),o.dados->>'num',nullif(p_comprador,''),vid,coalesce(vn,o.dados->>'vend'))
  returning * into v;
  return to_jsonb(v);
end $$;
revoke all on function public.posvenda_garantir(text,text) from public, anon;
grant execute on function public.posvenda_garantir(text,text) to authenticated;

-- página pública: só o necessário (sem preço por item, sem dados internos)
create or replace function public.posvenda_ver(p_token text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v public.posvenda; o public.orcamentos; te timestamptz; nf jsonb; dfat date; lead int; itens jsonb;
begin
  if p_token is null or length(p_token)<20 then return null; end if;
  select * into v from public.posvenda where token=p_token;
  if not found then return null; end if;
  if v.criado_em < now()-interval '180 days' then return jsonb_build_object('expirado',true); end if;
  update public.posvenda set aberto_em=coalesce(aberto_em,now()), aberturas=aberturas+1 where id=v.id;
  select * into o from public.orcamentos where id=v.orcamento_id;
  te := coalesce((o.dados->>'transmitido_em')::timestamptz, o.atualizado_em);
  select data_fat into dfat from public.pedidos where id='sis-'||o.id;
  nf := public.posvenda_nf(o.id, o.cnpj, te::date - 1);
  if coalesce((nf->>'fila')::boolean,false) then nf := null; end if; -- para o cliente, só NF já ligada ao pedido
  select max(case when l->>'lt' ~ '^[0-9]+$' then (l->>'lt')::int end) into lead from jsonb_array_elements(case when jsonb_typeof(o.dados->'linhas')='array' then o.dados->'linhas' else '[]'::jsonb end) l;
  select coalesce(jsonb_agg(jsonb_build_object('cod',l->>'cod','desc',left(l->>'desc',140),'qt',l->'qt','gq',l->'gq')),'[]'::jsonb) into itens
    from (select l from jsonb_array_elements(case when jsonb_typeof(o.dados->'linhas')='array' then o.dados->'linhas' else '[]'::jsonb end) l limit 80) s;
  return jsonb_build_object('cliente',coalesce(v.cliente,o.cliente),'rep',v.rep,'num',v.num,'num_fabrica',o.dados->>'num_fabrica','oc',o.dados->>'oc',
    'comprador',v.comprador,'vendedor',v.vendedor_nome,'status',o.status,'transmitido_em',case when o.status='transmitido' then te end,
    'previsao',coalesce(v.previsao,(o.dados->>'programado')::date, case when lead is not null then (te + make_interval(days=>lead))::date end),
    'faturado',coalesce(nf->>'emissao',dfat::text),'nf',nf->>'numero','transp',nf->>'transp','itens',itens,
    'resposta',v.resposta,'detalhe',v.detalhe,'respondido_em',v.respondido_em,'nps',v.nps);
exception when invalid_text_representation then return null;
end $$;

-- o cliente responde "chegou tudo certo?" ou a nota 0–10; vira contato na ficha e tarefa para o vendedor quando há problema
create or replace function public.posvenda_responder(p_token text, p_resposta text, p_detalhe jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v public.posvenda; d jsonb := coalesce(p_detalhe,'{}'::jsonb); tit text; tx text; nota int;
begin
  if p_resposta not in ('ok','faltou','avaria','errado','outro','nps') then raise exception 'resposta inválida'; end if;
  if length(d::text)>2000 then raise exception 'texto muito grande'; end if;
  select * into v from public.posvenda where token=p_token for update;
  if not found then raise exception 'link inválido'; end if;
  if v.criado_em < now()-interval '180 days' then raise exception 'link expirado'; end if;
  if p_resposta='nps' then
    nota := nullif(d->>'nota','')::int;
    if nota is null or nota<0 or nota>10 then raise exception 'nota inválida'; end if;
    update public.posvenda set nps=nota, nps_txt=left(d->>'texto',600), nps_em=now() where id=v.id;
    tit := case when nota>=9 then '⭐ Nota '||nota||' para a Chamae' when nota>=7 then '🙂 Nota '||nota||' para a Chamae' else '⚠️ Nota '||nota||' para a Chamae' end;
  else
    update public.posvenda set resposta=p_resposta, detalhe=d, respondido_em=now(), resolvido_em=case when p_resposta='ok' then now() end where id=v.id;
    tit := case p_resposta when 'ok' then '✅ Pedido chegou tudo certo' when 'faltou' then '📦 Problema na entrega: faltou item'
      when 'avaria' then '📦 Problema na entrega: avaria' when 'errado' then '📦 Problema na entrega: item/tamanho errado' else '📦 Problema na entrega' end;
  end if;
  tx := tit||' — pedido '||coalesce(v.num,'')||' ('||coalesce(v.rep,'')||')'
    ||case when coalesce(d->>'texto','')<>'' then ': '||(d->>'texto') else '' end
    ||' [respondeu pela página do pedido'||case when coalesce(v.comprador,'')<>'' then ', '||v.comprador else '' end||']';
  if v.cnpj is not null then
    insert into public.contatos(user_id,cnpj,representada,tipo,texto,resultado,usuario_nome)
    values (v.vendedor_id,v.cnpj,v.rep,'anotacao',left(tx,1500),
      case when p_resposta='ok' or (p_resposta='nps' and nota>=7) then 'Cliente satisfeito' else 'Reclamação' end, v.vendedor_nome);
  end if;
  if (p_resposta not in ('ok','nps')) or (p_resposta='nps' and nota<=6) then
    insert into public.tarefas(titulo,tipo,cnpj,cliente,rep,orcamento_id,vence,responsavel,responsavel_nome,feita,obs,criado_por)
    values (left('🚨 '||tit||' – '||coalesce(v.cliente,''),200),'followup',v.cnpj,v.cliente,v.rep,v.orcamento_id,current_date,
      v.vendedor_id,v.vendedor_nome,false,left(tx,1500),v.vendedor_id);
  end if;
  return jsonb_build_object('ok',true,'vendedor',v.vendedor_nome);
end $$;

revoke all on function public.posvenda_ver(text) from public;
revoke all on function public.posvenda_responder(text,text,jsonb) from public;
grant execute on function public.posvenda_ver(text) to anon, authenticated;
grant execute on function public.posvenda_responder(text,text,jsonb) to anon, authenticated;
