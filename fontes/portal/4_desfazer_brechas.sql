-- Volta as regras de leitura como estavam em 01/12/2026 (antes de 3_fechar_brechas.sql)
create policy p_orc_cli_ins on public.orcamentos for insert with check ((cnpj in (select meus_cnpjs())) and (status = 'aguardando_aprovacao'));
create policy p_orc_cli_ler on public.orcamentos for select using (cnpj in (select meus_cnpjs()));
create policy p_ct_cli on public.cliente_tabela for select using (cnpj in (select meus_cnpjs()));
alter policy p_ped_ler on public.pedidos using (eh_equipe() or (cnpj in (select meus_cnpjs())));
alter policy p_pit_ler on public.pedido_itens using (eh_equipe() or (pedido_id in (select pedidos.id from pedidos where pedidos.cnpj in (select meus_cnpjs()))));
alter policy p_tab_ler on public.tabelas using (eh_equipe() or b2b_padrao or (id in (select ct.tabela_id from cliente_tabela ct where ct.cnpj in (select meus_cnpjs()))));
alter policy p_pre_ler on public.precos using (eh_equipe() or (tabela_id in (select t.id from tabelas t where t.b2b_padrao or (t.id in (select ct.tabela_id from cliente_tabela ct where ct.cnpj in (select meus_cnpjs()))))));
alter policy p_prod_ler on public.produtos using (auth.role() = 'authenticated');
alter policy p_rep_ler on public.representadas using (auth.role() = 'authenticated');
