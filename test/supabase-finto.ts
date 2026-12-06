/**
 * Quello che Supabase mette nel database e PGlite non ha: i ruoli `anon`, `authenticated`,
 * `service_role`, lo schema `auth` con gli utenti e le funzioni auth.uid() / auth.role(),
 * che leggono chi sta facendo la richiesta da `request.jwt.claims` (come su Supabase).
 * Da eseguire PRIMA delle migrazioni. Usato dai test e dal server di prova della gestione.
 */
export const SUPABASE_FINTO = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
  $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select nullif(auth.jwt() ->> 'role', '') $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on all functions in schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
`;

/** Le impostazioni di una richiesta fatta dal sito: ruolo del database e utente collegato. */
export function comeUtente(ruolo: "anon" | "authenticated", utente?: string): string {
  const claims = JSON.stringify(utente ? { role: ruolo, sub: utente } : { role: ruolo });
  return `set local role ${ruolo}; select set_config('request.jwt.claims', '${claims}', true);`;
}
