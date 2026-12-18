-- Desfaz rls_uma_vez.sql: volta cada regra para o texto guardado em bkp_20261218_policies.
do $$ declare r record; begin
  for r in select b.* from public.bkp_20261218_policies b join pg_policies p on p.schemaname='public' and p.tablename=b.tablename and p.policyname=b.policyname
           where coalesce(p.qual,'')<>coalesce(b.qual,'') or coalesce(p.with_check,'')<>coalesce(b.with_check,'') loop
    execute format('alter policy %I on public.%I%s%s', r.policyname, r.tablename,
      case when r.qual is not null then ' using ('||r.qual||')' else '' end,
      case when r.with_check is not null then ' with check ('||r.with_check||')' else '' end);
  end loop; end $$;
