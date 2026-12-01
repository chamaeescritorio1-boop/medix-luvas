-- Portal do cliente · Fase 1 (01/12/2026, aprovado pelo Victor no cartão "B + Fase 1 no teste")
-- Só ACRESCENTA funções: o portal de hoje (/b2b/) continua funcionando igual.
-- O portal novo (/b2b-teste/) lê tudo por estas funções, que só devolvem o que o cliente pode ver
-- e calculam o preço no banco (não confia no valor que vem do aparelho).
-- Desfazer: 2_desfazer_fase1.sql

-- acento fora + maiúsculas (para comparar nome de tabela)
create or replace function public.portal_norm(s text) returns text language sql immutable set search_path=public as $$
  select upper(trim(regexp_replace(translate(coalesce(s,''),'ÁÀÃÂÄÉÈÊËÍÌÎÏÓÒÕÔÖÚÙÛÜÇáàãâäéèêëíìîïóòõôöúùûüç','AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc'),'^\s*TABELA\s+','','i')))
$$;

-- o CNPJ pedido é deste login? (cliente liberado ou alguém da equipe vendo "como o cliente")
create or replace function public.portal_ok(p_cnpj text) returns text language plpgsql stable security definer set search_path=public as $$
begin
  if p_cnpj is null or p_cnpj='' then raise exception 'sem_acesso'; end if;
  if eh_equipe() then return p_cnpj; end if;
  if exists(select 1 from meus_cnpjs() c where c=p_cnpj) then return p_cnpj; end if;
  raise exception 'sem_acesso';
end $$;

-- nome da representada no histórico (pedidos.representada) → id
create or replace function public.portal_rep_id(p_nome text) returns text language sql stable set search_path=public as $$
  select coalesce((select id from representadas where portal_norm(nome)=portal_norm(p_nome) limit 1),
    case portal_norm(p_nome) when 'SIGMA TOOLS' then 'sigma' when 'ZM BOMBAS' then 'zm' when 'CHEMICALS 4U' then 'chemicals' when 'W. BERTOLO' then 'wbertolo' else lower(p_nome) end)
$$;

-- tabela de preço do cliente: ficha (cliente_tabela) → tabela do último pedido → padrão Marluvas REV60-518 → padrão do portal
create or replace function public.portal_tabela(p_cnpj text, p_rep text) returns bigint language plpgsql stable security definer set search_path=public as $$
declare t bigint; tn text; rn text;
begin
  select ct.tabela_id into t from cliente_tabela ct join tabelas tb on tb.id=ct.tabela_id and tb.rep=p_rep
   where ct.cnpj=p_cnpj and ct.rep=p_rep and ct.tabela_id is not null limit 1;
  if t is not null then return t; end if;
  select nome into rn from representadas where id=p_rep;
  select portal_norm(p.tabela) into tn from pedidos p where p.cnpj=p_cnpj and portal_rep_id(p.representada)=p_rep and coalesce(p.tabela,'')<>''
   order by p.data desc nulls last limit 1;
  if tn is not null then
    select id into t from tabelas where rep=p_rep and portal_norm(nome)=tn order by ativa desc limit 1;
    if t is null then select id into t from tabelas where rep=p_rep and portal_norm(nome) like tn||' %' order by ativa desc limit 1; end if;
    if t is not null then return t; end if;
  end if;
  if p_rep='marluvas' then select id into t from tabelas where rep='marluvas' and portal_norm(nome)='REV60-518' limit 1; if t is not null then return t; end if; end if;
  select id into t from tabelas where rep=p_rep and b2b_padrao and ativa limit 1;
  return t;
end $$;

-- quem sou eu: CNPJs liberados (e grava o último acesso: o agente "entrou no portal" do Início passa a funcionar)
create or replace function public.portal_eu() returns jsonb language plpgsql security definer set search_path=public as $$
declare eq boolean := eh_equipe(); r jsonb;
begin
  if not eq then update b2b_acessos set ultimo_acesso=now() where email=meu_email() and ativo; end if;
  select coalesce(jsonb_agg(jsonb_build_object('cnpj',b.cnpj,'nome',b.nome,'razao',c.razao,'fantasia',c.fantasia,'cidade',c.cidade,'uf',c.uf,
           'vendedor',initcap(split_part(coalesce(c.vendedor,''),' ',1)))),'[]'::jsonb)
    into r from b2b_acessos b left join clientes c on c.cnpj=b.cnpj where b.email=meu_email() and b.ativo and not eq;
  return jsonb_build_object('equipe',eq,'acessos',r);
end $$;

-- dados do cliente para a equipe ver "como o cliente"
create or replace function public.portal_cliente(p_cnpj text) returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('cnpj',c.cnpj,'razao',c.razao,'fantasia',c.fantasia,'cidade',c.cidade,'uf',c.uf,'vendedor',initcap(split_part(coalesce(c.vendedor,''),' ',1)))
  from clientes c where c.cnpj=portal_ok(p_cnpj)
$$;

-- fábricas que o cliente vê, com prazos (os da ficha ou os da fábrica), encargo/desconto, mínimo e se já comprou
create or replace function public.portal_reps(p_cnpj text) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare c text := portal_ok(p_cnpj); r jsonb;
begin
  select coalesce(jsonb_agg(x order by x->>'comprou' desc, (x->>'ordem')::int),'[]'::jsonb) into r from (
    select jsonb_build_object('id',rp.id,'nome',rp.nome,'cor',rp.cor,'logo',rp.regras->>'logo','ordem',coalesce(rp.ordem,99),
      'pedido_min',coalesce(rp.pedido_min,(rp.regras->>'pedido_min')::numeric),'frete',rp.regras->>'frete',
      'tem_tabela',portal_tabela(c,rp.id) is not null,
      'comprou',exists(select 1 from pedidos p where p.cnpj=c and portal_rep_id(p.representada)=rp.id and coalesce(p.status,'') not in ('rascunho','duplicado','cancelado','em_digitacao')),
      'prazos',coalesce((select jsonb_agg(jsonb_build_object('n',pz->>'n','enc',coalesce((pz->>'enc')::numeric,0),'min',(pz->>'min')::numeric)) from jsonb_array_elements(coalesce(rp.regras->'prazos','[]'::jsonb)) pz
          where not exists(select 1 from cliente_tabela ct where ct.cnpj=c and ct.rep=rp.id and coalesce(array_length(ct.prazos,1),0)>0)
             or exists(select 1 from cliente_tabela ct, unnest(ct.prazos) cp where ct.cnpj=c and ct.rep=rp.id and pz_chave(cp)=pz_chave(pz->>'n'))),'[]'::jsonb),
      'prazo_hab',(select ct.prazo from cliente_tabela ct where ct.cnpj=c and ct.rep=rp.id)) x
    from representadas rp where rp.ativa) s;
  return r;
end $$;

-- catálogo com o preço do cliente (sem IPI, sem encargo de prazo; o app aplica o encargo na tela e o banco recalcula no envio)
create or replace function public.portal_catalogo(p_cnpj text, p_rep text)
returns table(id bigint, cod text, ref text, descricao text, grupo text, un text, emb text, mult int, ipi numeric, ca text, img text, ficha text, est text, prazo_ent text, preco numeric)
language plpgsql stable security definer set search_path=public as $$
declare c text := portal_ok(p_cnpj); t bigint := portal_tabela(c, p_rep);
begin
  return query select p.id,p.cod,p.ref,p.descricao,p.grupo,p.un,p.emb,p.mult,p.ipi,p.ca,p.img,p.ficha,p.attrs->>'est',p.attrs->>'prazo',
    coalesce(nullif((p.attrs->>'pfixo')::numeric,0),(select pr.preco from precos pr where pr.tabela_id=t and pr.produto_id=p.id and pr.nivel='liq' limit 1))
  from produtos p where p.rep=p_rep and p.ativo order by p.cod;
end $$;

-- últimos pedidos (5 por fábrica) com os itens, para "Repetir este pedido"
create or replace function public.portal_ultimos(p_cnpj text) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare c text := portal_ok(p_cnpj); r jsonb;
begin
  select coalesce(jsonb_agg(x order by x->>'data' desc),'[]'::jsonb) into r from (
    select jsonb_build_object('id',p.id,'num',p.num,'rep',portal_rep_id(p.representada),'representada',p.representada,'data',p.data,'valor',p.valor,'oc',p.oc,'prazo',p.prazo,
      'itens',(select coalesce(jsonb_agg(jsonb_build_object('cod',i.cod,'desc',i.descricao,'qtd',i.qtd,'preco',i.preco)),'[]'::jsonb) from pedido_itens i where i.pedido_id=p.id)) x
    from (select p.*, row_number() over (partition by portal_rep_id(p.representada) order by p.data desc nulls last) rn from pedidos p
          where p.cnpj=c and coalesce(p.status,'') not in ('rascunho','duplicado','cancelado','em_digitacao') ) p
    where p.rn<=5) s;
  return r;
end $$;

-- itens de sempre: o que já comprou, última compra (data, qtd, preço), quantas vezes e intervalo médio (para "hora de repor")
create or replace function public.portal_itens(p_cnpj text) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare c text := portal_ok(p_cnpj); r jsonb;
begin
  with l as (select portal_rep_id(p.representada) rep, upper(trim(i.cod)) cod, p.data, i.qtd, i.preco
             from pedidos p join pedido_itens i on i.pedido_id=p.id
             where p.cnpj=c and coalesce(p.status,'') not in ('rascunho','duplicado','cancelado','em_digitacao') and p.data is not null and coalesce(i.cod,'')<>''),
  d as (select rep, cod, data, sum(qtd) qtd, max(preco) preco from l group by rep, cod, data),
  a as (select rep, cod, count(*) n, max(data) ult, min(data) pri,
          (array_agg(qtd order by data desc))[1] ult_qtd, (array_agg(preco order by data desc))[1] ult_preco
        from d group by rep, cod)
  select coalesce(jsonb_agg(jsonb_build_object('rep',rep,'cod',cod,'n',n,'ult',ult,'ult_qtd',ult_qtd,'ult_preco',ult_preco,
           'ciclo',case when n>=3 then round((ult-pri)::numeric/(n-1)) end) order by n desc, ult desc),'[]'::jsonb)
    into r from a;
  return r;
end $$;

-- meus pedidos: os enviados pelo portal (só campos do cliente) + o histórico de compras
create or replace function public.portal_pedidos(p_cnpj text) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare c text := portal_ok(p_cnpj); a jsonb; b jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'rep',o.app,'total',o.total,'itens',o.itens,'status',o.status,'criado_em',o.criado_em,'atualizado_em',o.atualizado_em,
      'oc',o.dados->>'oc','prazo',o.dados->>'prazo',
      'linhas',(select coalesce(jsonb_agg(jsonb_build_object('cod',l->>'cod','desc',l->>'desc','qt',l->'qt','pu',l->'pu')),'[]'::jsonb) from jsonb_array_elements(coalesce(o.dados->'linhas','[]'::jsonb)) l))
      order by o.criado_em desc),'[]'::jsonb)
    into a from (select * from orcamentos where cnpj=c and dados->>'origem'='b2b' order by criado_em desc limit 50) o;
  select coalesce(jsonb_agg(jsonb_build_object('num',p.num,'rep',portal_rep_id(p.representada),'representada',p.representada,'data',p.data,'valor',p.valor,'oc',p.oc,'faturado',p.data_fat) order by p.data desc),'[]'::jsonb)
    into b from (select * from pedidos where cnpj=c and coalesce(status,'') not in ('rascunho','duplicado','cancelado','em_digitacao') order by data desc nulls last limit 60) p;
  return jsonb_build_object('portal',a,'historico',b);
end $$;

-- enviar pedido: o banco calcula preço, encargo do prazo e total; grava em Pedidos no nome do vendedor da carteira
create or replace function public.portal_enviar(p_cnpj text, p_rep text, p_itens jsonb, p_prazo text, p_oc text, p_obs text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare c text; cli clientes%rowtype; t bigint; tnome text; enc numeric := 0; unit boolean; f numeric := 1;
  it jsonb; pr produtos%rowtype; q numeric; pu numeric; base numeric; linhas jsonb := '[]'; itens jsonb := '[]'; sub numeric := 0; ipi numeric := 0; aj numeric := 0;
  vid uuid; vnome text; oid text; n int := 0;
begin
  if eh_equipe() then raise exception 'equipe_visualizacao'; end if;
  c := portal_ok(p_cnpj);
  if jsonb_typeof(p_itens)<>'array' or jsonb_array_length(p_itens)=0 or jsonb_array_length(p_itens)>300 then raise exception 'itens_invalidos'; end if;
  if (select count(*) from orcamentos where cnpj=c and dados->>'origem'='b2b' and criado_em>now()-interval '1 day')>=30 then raise exception 'limite_diario'; end if;
  if not exists(select 1 from representadas where id=p_rep and ativa) then raise exception 'fabrica_invalida'; end if;
  select * into cli from clientes where cnpj=c;
  t := portal_tabela(c,p_rep); select nome into tnome from tabelas where id=t;
  select coalesce((pz->>'enc')::numeric,0) into enc from representadas r, jsonb_array_elements(coalesce(r.regras->'prazos','[]'::jsonb)) pz
   where r.id=p_rep and pz_chave(pz->>'n')=pz_chave(p_prazo) limit 1;
  enc := coalesce(enc,0); unit := p_rep in ('marluvas','medix') and enc>0; if unit then f := 1+enc/100; end if;
  for it in select * from jsonb_array_elements(p_itens) loop
    select * into pr from produtos where id=(it->>'pid')::bigint and rep=p_rep and ativo;
    if not found then continue; end if;
    q := greatest(0,coalesce((it->>'qt')::numeric,0)); if q<=0 then continue; end if;
    if coalesce(pr.mult,1)>1 then q := ceil(q/pr.mult)*pr.mult; end if;
    base := coalesce(nullif((pr.attrs->>'pfixo')::numeric,0),(select preco from precos where tabela_id=t and produto_id=pr.id and nivel='liq' limit 1),0);
    pu := round(base*case when nullif((pr.attrs->>'pfixo')::numeric,0) is not null then 1 else f end, 2);
    sub := sub + pu*q; ipi := ipi + pu*q*coalesce(pr.ipi,0)/100; n := n+1;
    linhas := linhas || jsonb_build_object('cod',pr.cod,'desc',pr.descricao,'qt',q,'pu',pu,'ptab',base,'ipi',pr.ipi,'ean',pr.attrs->>'ean','ncm',pr.ncm);
    itens := itens || jsonb_build_object('pid',pr.id,'qt',q);
  end loop;
  if n=0 then raise exception 'itens_invalidos'; end if;
  if enc<>0 and not unit then aj := round((sub+ipi)*enc)/100; end if;
  select id, nome into vid, vnome from perfis where aprovado and papel in ('gestor','vendedor') and upper(nome)=upper(split_part(coalesce(cli.vendedor,''),' ',1)) limit 1;
  if vid is null then select id, nome into vid, vnome from perfis where aprovado and papel='gestor' and upper(nome)='VICTOR' limit 1; end if;
  oid := 'b2b-'||c||'-'||p_rep||'-'||(extract(epoch from clock_timestamp())*1000)::bigint;
  insert into orcamentos(id,user_id,app,cliente,cnpj,total,itens,situacao,status,atualizado_em,dados)
  values (oid, vid, p_rep, coalesce(cli.razao,cli.fantasia,c), c, round(sub+ipi+aj,2), n, 'enviado', 'aguardando_aprovacao', now(),
    jsonb_build_object('id',(extract(epoch from clock_timestamp())*1000)::bigint,'rep',p_rep,'origem','b2b','tabela',t,'tabela_nome',tnome,'itens',itens,'linhas',linhas,
      'cli',jsonb_build_object('cnpj',c,'n',coalesce(cli.razao,''),'fa',coalesce(cli.fantasia,''),'cid',coalesce(cli.cidade,'')||case when cli.uf is not null then '/'||cli.uf else '' end),
      'prazo',left(coalesce(p_prazo,''),80),'oc',left(coalesce(p_oc,''),60),'obs',left(coalesce(p_obs,''),1000),'status','aguardando_aprovacao',
      'enviado_por',meu_email(),'vend',vnome,'portal_total',jsonb_build_object('sub',round(sub,2),'ipi',round(ipi,2),'aj',aj,'enc',enc)));
  return jsonb_build_object('id',oid,'sub',round(sub,2),'ipi',round(ipi,2),'aj',aj,'total',round(sub+ipi+aj,2),'itens',n);
end $$;

-- tarefa do pedido do portal vai para o vendedor da carteira (antes ia para "Equipe" sem dono)
create or replace function public.b2b_novo_pedido() returns trigger language plpgsql security definer set search_path=public as $$
declare vn text; rn text;
begin
  if coalesce(new.dados->>'origem','') = 'b2b' then
    select nome into vn from perfis where id=new.user_id and aprovado and papel in ('gestor','vendedor');
    select nome into rn from representadas where id=new.app;
    insert into tarefas (titulo, tipo, cnpj, cliente, rep, orcamento_id, vence, responsavel, responsavel_nome)
    values ('🛒 Pedido do portal: ' || coalesce(new.cliente,'cliente') || coalesce(' · '||rn,'') || ' · R$ ' || translate(to_char(coalesce(new.total,0),'FM999,999,990.00'),',.','.,') || ' – conferir e aprovar',
            'followup', new.cnpj, new.cliente, new.app, new.id, (now() at time zone 'America/Sao_Paulo')::date,
            case when vn is not null then new.user_id end, coalesce(vn,'Equipe'));
  end if; return new;
end $$;

revoke all on function public.portal_ok(text), public.portal_tabela(text,text), public.portal_eu(), public.portal_cliente(text), public.portal_reps(text),
  public.portal_catalogo(text,text), public.portal_ultimos(text), public.portal_itens(text), public.portal_pedidos(text),
  public.portal_enviar(text,text,jsonb,text,text,text) from public, anon;
grant execute on function public.portal_eu(), public.portal_cliente(text), public.portal_reps(text), public.portal_catalogo(text,text),
  public.portal_ultimos(text), public.portal_itens(text), public.portal_pedidos(text), public.portal_enviar(text,text,jsonb,text,text,text) to authenticated;
