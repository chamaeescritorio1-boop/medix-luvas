-- 18/12/2026 — apuração geral: regras de segurança (RLS) perguntavam "é da equipe?" a cada LINHA lida.
-- Aqui cada chamada eh_equipe()/eh_gestor()/eh_solar()/eh_sol_fin()/tem_perm()/meu_email()/auth.uid()
-- vira (select ...) — o banco calcula uma vez por consulta. Mesma regra, mesmo resultado, muito mais rápido.
-- Antes de mudar, guarda as regras atuais em bkp_20261218_policies (para desfazer: rls_uma_vez_desfazer.sql).
begin;
create table if not exists public.bkp_20261218_policies as
  select tablename, policyname, qual, with_check from pg_policies where schemaname='public';
alter table public.bkp_20261218_policies enable row level security;
do $$
declare r record; q2 text; w2 text; n int:=0;
  function_re constant text := '(?<!SELECT )\m(eh_equipe|eh_gestor|eh_solar_admin|eh_solar|eh_sol_fin|meu_email)\(\)';
begin
  for r in select tablename t, policyname p, qual q, with_check w from pg_policies where schemaname='public' loop
    q2 := regexp_replace(regexp_replace(regexp_replace(r.q, function_re, '(select \1())','g'),
            '(?<!select |SELECT )\mtem_perm\(''(\w+)''::text\)','(select tem_perm(''\1''::text))','g'),
            '(?<!select |SELECT )\mauth\.uid\(\)','(select auth.uid())','g');
    w2 := regexp_replace(regexp_replace(regexp_replace(r.w, function_re, '(select \1())','g'),
            '(?<!select |SELECT )\mtem_perm\(''(\w+)''::text\)','(select tem_perm(''\1''::text))','g'),
            '(?<!select |SELECT )\mauth\.uid\(\)','(select auth.uid())','g');
    if coalesce(q2,'')<>coalesce(r.q,'') or coalesce(w2,'')<>coalesce(r.w,'') then
      execute format('alter policy %I on public.%I%s%s', r.p, r.t,
        case when r.q is not null then ' using ('||q2||')' else '' end,
        case when r.w is not null then ' with check ('||w2||')' else '' end);
      n:=n+1;
    end if;
  end loop;
  raise notice 'regras ajustadas: %', n;
end $$;
commit;
