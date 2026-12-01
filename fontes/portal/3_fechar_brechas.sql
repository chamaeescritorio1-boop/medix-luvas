-- Portal do cliente · fechar as 3 brechas (rodar JUNTO com a subida do portal novo para o oficial — o portal antigo /b2b/ para de funcionar)
-- 1) cliente não lê mais orçamentos/pedidos direto (só pelas funções portal_*, sem campos internos)
-- 2) conta criada sem liberação não lê catálogo, tabelas nem preços
-- 3) cliente não grava orçamento direto (só por portal_enviar, que recalcula o preço)
-- Desfazer: 4_desfazer_brechas.sql
drop policy if exists p_orc_cli_ins on public.orcamentos;
drop policy if exists p_orc_cli_ler on public.orcamentos;
drop policy if exists p_ct_cli on public.cliente_tabela;
alter policy p_ped_ler on public.pedidos using (eh_equipe());
alter policy p_pit_ler on public.pedido_itens using (eh_equipe());
alter policy p_tab_ler on public.tabelas using (eh_equipe());
alter policy p_pre_ler on public.precos using (eh_equipe());
alter policy p_prod_ler on public.produtos using (eh_equipe() or exists(select 1 from meus_cnpjs()));
alter policy p_rep_ler on public.representadas using (eh_equipe() or exists(select 1 from meus_cnpjs()));
