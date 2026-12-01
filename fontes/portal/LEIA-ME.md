# Portal do cliente (Fase 1 — 01/12/2026)

- Portal novo de TESTE: `/medix-luvas/b2b-teste/` (index.html, portal.css, portal.js). O portal antigo `/b2b/` não foi mexido.
- `1_portal_fase1.sql` — funções `portal_*` (o portal novo só usa estas). Só acrescenta; testado com transação desfeita em 01/12. Desfazer: `2_desfazer_fase1.sql`.
- `3_fechar_brechas.sql` — fecha a leitura direta das tabelas para clientes. Rodar só quando o portal novo for para o oficial (o antigo para de funcionar). Desfazer: `4_desfazer_brechas.sql`.
- Esqueci minha senha: no Supabase › Authentication › URL Configuration, incluir `https://chamaeescritorio1-boop.github.io/medix-luvas/b2b-teste/` (e depois `/b2b/`) em Redirect URLs.
- Equipe vê "como o cliente": abrir `/b2b-teste/?cnpj=NUMEROS` logado com a conta da equipe (envio desligado).
