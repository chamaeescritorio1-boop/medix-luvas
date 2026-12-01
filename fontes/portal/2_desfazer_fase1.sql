-- Desfaz 1_portal_fase1.sql (o portal antigo /b2b/ não usa nada disto)
drop function if exists public.portal_enviar(text,text,jsonb,text,text,text);
drop function if exists public.portal_pedidos(text);
drop function if exists public.portal_itens(text);
drop function if exists public.portal_ultimos(text);
drop function if exists public.portal_catalogo(text,text);
drop function if exists public.portal_reps(text);
drop function if exists public.portal_cliente(text);
drop function if exists public.portal_eu();
drop function if exists public.portal_tabela(text,text);
drop function if exists public.portal_rep_id(text);
drop function if exists public.portal_ok(text);
drop function if exists public.portal_norm(text);
-- tarefa do pedido do portal volta a ir para "Equipe"
create or replace function public.b2b_novo_pedido() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if coalesce(new.dados->>'origem','') = 'b2b' then
    insert into tarefas (titulo, tipo, cnpj, cliente, rep, orcamento_id, vence, responsavel, responsavel_nome)
    values ('Pedido do portal B2B: ' || coalesce(new.cliente,'cliente') || ' – conferir e transmitir', 'followup', new.cnpj, new.cliente, new.app, new.id, current_date, null, 'Equipe');
  end if; return new;
end $$;
