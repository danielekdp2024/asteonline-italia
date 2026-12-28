/**
 * Ritorno indietro dalle migrazioni 0031 (rintraccio gratuito) e 0032 (Scheda non scalata senza perizia).
 *
 * Il testo SQL si costruisce dalle migrazioni che avevano definito le tre funzioni: così non può divergere da ciò che il
 * database aveva prima. Il file supabase/ritorno/0031_0032_ritorno.sql è lo stesso testo, salvato per poterlo leggere e,
 * se serve, incollare nell'editor SQL: una prova fallisce se i due non coincidono.
 */
import { readFileSync } from "node:fs";

export const MIGRAZIONI = ["0031_rintraccio_gratuito.sql", "0032_senza_scheda_non_scalata.sql"] as const;
/** Le funzioni da rimettere e la migrazione che le aveva definite per ultima, prima della 0031. */
export const FUNZIONI = [
  ["richiesta_crea", "0022_limiti_nel_database.sql"],
  ["richiesta_crea_asta", "0029_richiesta_da_asta_pvp.sql"],
  ["richiesta_stato", "0017_stato_richiesta_percorso_cliente.sql"],
] as const;
/** Parole che solo le funzioni nuove contengono: dopo il ritorno non ci devono essere più. */
export const SOLO_NUOVE = ["solo_rintraccio", "senza_scheda"] as const;
export const FILE_RITORNO = "supabase/ritorno/0031_0032_ritorno.sql";

/** La definizione di una funzione dentro una migrazione: da «create or replace function nome(» alla chiusura del corpo. */
export function definizione(migrazione: string, nome: string, cartella = "supabase/migrations"): string {
  const testo = readFileSync(`${cartella}/${migrazione}`, "utf8");
  const inizio = testo.indexOf(`create or replace function ${nome}(`);
  if (inizio < 0) throw new Error(`${migrazione}: non definisce ${nome}`);
  const apre = testo.indexOf("$$", inizio);
  const chiude = testo.indexOf("$$", apre + 2);
  const fine = testo.indexOf(";", chiude);
  if (apre < 0 || chiude < 0 || fine < 0) throw new Error(`${migrazione}: corpo di ${nome} non riconosciuto`);
  return testo.slice(inizio, fine + 1);
}

const INTESTAZIONE = `-- RITORNO INDIETRO dalle migrazioni 0031 (rintraccio gratuito) e 0032 (Scheda non scalata senza perizia).
--
-- NON è una migrazione: sta fuori da supabase/migrations e \`npm run db:migra\` non la applica. Si lancia a mano, solo con
-- l'ok di Daniele, con \`npm run db:ritorno-0031-0032\` (scripts/ritorno-0031-0032.ts), che la esegue in una transazione:
-- o tutto o niente.
--
-- Che cosa fa:
--   1. rimette le tre funzioni com'erano prima, copiate parola per parola dalle migrazioni che le avevano definite:
--        richiesta_crea        da 0022_limiti_nel_database.sql   (finite le gratuite e senza crediti: attesa_pagamento)
--        richiesta_crea_asta   da 0029_richiesta_da_asta_pvp.sql
--        richiesta_stato       da 0017_stato_richiesta_percorso_cliente.sql (senza i campi «rintraccio» e «senza_scheda»)
--   2. toglie 0031 e 0032 dall'elenco delle migrazioni applicate, così \`npm run db:migra\` le può riapplicare.
--
-- Che cosa NON fa:
--   · non toglie la colonna richieste_annuncio.solo_rintraccio: resta, con il suo valore predefinito (false), e non dà
--     fastidio al sito di prima. Toglierla cancellerebbe un dato e romperebbe il servizio aggiornato, che la legge;
--   · non tocca le richieste già create: un rintraccio già in coda viene comunque lavorato dal servizio aggiornato.
--
-- Questo file si genera dalle migrazioni: la prova test/ritorno-0031-0032.test.ts fallisce se non coincide.

`;

/** Il testo SQL del ritorno indietro. */
export function sqlRitorno(cartella = "supabase/migrations"): string {
  let out = INTESTAZIONE;
  for (const [nome, migrazione] of FUNZIONI) out += `-- ${nome}: com'era in ${migrazione}\n${definizione(migrazione, nome, cartella)}\n\n`;
  return out + `delete from schema_migrazioni where nome in (${MIGRAZIONI.map((m) => `'${m}'`).join(", ")});\n`;
}

export type Esegui = (sql: string) => Promise<Record<string, unknown>[]>;

/** Che cosa c'è adesso nel database: migrazioni segnate e funzioni che contengono le parole delle versioni nuove. */
export async function stato(q: Esegui): Promise<{ segnate: string[]; nuove: string[] }> {
  const elenco = MIGRAZIONI.map((m) => `'${m}'`).join(", ");
  const segnate = (await q(`select nome from schema_migrazioni where nome in (${elenco}) order by nome`)).map((r) => String(r.nome));
  const nuove: string[] = [];
  for (const [nome] of FUNZIONI) {
    const [r] = await q(`select pg_get_functiondef(p.oid) as d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                          where n.nspname = 'public' and p.proname = '${nome}'`);
    if (r && SOLO_NUOVE.some((parola) => String(r.d).includes(parola))) nuove.push(nome);
  }
  return { segnate, nuove };
}

/**
 * Esegue il ritorno e controlla il risultato. Va chiamata DENTRO una transazione: chi la chiama decide se confermarla.
 * Lancia un errore, senza confermare nulla, se dopo il ritorno resta qualcosa delle versioni nuove.
 */
export async function ritorna(q: Esegui, cartella = "supabase/migrations"): Promise<{ prima: Awaited<ReturnType<typeof stato>>; dopo: Awaited<ReturnType<typeof stato>> }> {
  const prima = await stato(q);
  await q(sqlRitorno(cartella));
  const dopo = await stato(q);
  if (dopo.segnate.length || dopo.nuove.length)
    throw new Error(`Ritorno non riuscito: restano ${[...dopo.segnate, ...dopo.nuove].join(", ")}. Nulla è stato cambiato.`);
  return { prima, dopo };
}
