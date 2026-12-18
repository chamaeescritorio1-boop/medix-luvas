-- 18/12/2026 — apuração geral: 10 tabelas estavam abertas para quem não tem login (sem RLS).
-- 7 cópias de segurança (bkp_) e 3 tabelas de trabalho das fichas (fic_*), nenhuma usada pelo app.
-- Liga RLS sem regra (só o servidor/service role enxerga). Desfazer: fechar_tabelas_2026-12-18_desfazer.sql
alter table public.bkp_20261211_ultrasafe_mult enable row level security;
alter table public.bkp_20261211_ultrasafe_grupo enable row level security;
alter table public.bkp_20261211_ultrasafe_img enable row level security;
alter table public.bkp_20261211_marcon_grupo enable row level security;
alter table public.bkp_20261217_camper_ficha enable row level security;
alter table public.bkp_20261218_so_carteira_marluvas enable row level security;
alter table public.bkp_20261208_sol_fin_kit_sergio enable row level security;
alter table public.fic_mcat enable row level security;
alter table public.fic_mprod enable row level security;
alter table public.fic_mfinal_grav enable row level security;
