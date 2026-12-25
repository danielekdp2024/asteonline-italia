/**
 * Di quale ambiente è un database (migrazione 0026): «produzione» o «prova».
 *
 * Serve al workflow «Sito di prova»: prima di applicare le migrazioni o di esportare i dati controlla che il database
 * indicato da DATABASE_URL sia davvero quello di prova. Se è quello di produzione (per esempio perché nell'ambiente
 * «prova» di GitHub manca il segreto e GitHub ha passato quello del repository) il lavoro si ferma senza scrivere nulla.
 */
export type Ambiente = "produzione" | "prova";
export type StatoDatabase = Ambiente | "vuoto" | "senza-dichiarazione";

/** Esegue una query e restituisce le righe. */
export type Query = (sql: string) => Promise<Record<string, unknown>[]>;

/** La tabella della migrazione 0026: stessa definizione, così la migrazione la trova già fatta e non la tocca. */
export const CREA_AMBIENTE = `
create table if not exists ambiente (
  uno  boolean primary key default true check (uno),
  nome text not null check (nome in ('produzione', 'prova'))
);
alter table ambiente enable row level security;
revoke all on ambiente from anon, authenticated;`;

export class AmbienteSbagliato extends Error {}

/**
 * «vuoto»: nessuna tabella (progetto appena creato). «senza-dichiarazione»: ci sono tabelle ma non quella
 * dell'ambiente, o è senza riga: potrebbe essere la produzione di prima della migrazione 0026.
 */
export async function statoDatabase(q: Query): Promise<StatoDatabase> {
  const tabelle = (await q("select table_name from information_schema.tables where table_schema = 'public'")).map((r) => String(r.table_name));
  if (tabelle.length === 0) return "vuoto";
  if (!tabelle.includes("ambiente")) return "senza-dichiarazione";
  const [riga] = await q("select nome from ambiente");
  return riga?.nome === "prova" || riga?.nome === "produzione" ? riga.nome : "senza-dichiarazione";
}

/**
 * Controlla che il database sia dell'ambiente atteso; altrimenti lancia AmbienteSbagliato senza aver scritto nulla.
 * Con `prepara`, un database VUOTO atteso «prova» viene dichiarato «prova» (prima delle migrazioni). Un database di
 * produzione non si dichiara mai da qui: lo fa la migrazione 0026.
 */
export async function controllaDatabase(q: Query, atteso: Ambiente, prepara = false): Promise<string> {
  const stato = await statoDatabase(q);
  if (stato === atteso) return `✓ Il database dichiara «${atteso}».`;
  if (stato === "vuoto" && atteso === "prova" && prepara) {
    await q(CREA_AMBIENTE);
    await q("insert into ambiente (nome) values ('prova')");
    return "✓ Database vuoto: dichiarato «prova». Ora si possono applicare le migrazioni.";
  }
  const inizio = `⛔ Database dell'ambiente sbagliato: questo lavoro è dell'ambiente «${atteso}», `;
  if (stato === "vuoto")
    throw new AmbienteSbagliato(inizio + "ma il database è vuoto. " +
      (atteso === "prova" ? "Il workflow «Sito di prova» lo prepara da solo (opzione --prepara)." : "Il database di produzione non può essere vuoto: controlla DATABASE_URL."));
  if (stato === "senza-dichiarazione")
    throw new AmbienteSbagliato(inizio + "ma il database ha già delle tabelle e non dichiara il suo ambiente: potrebbe essere quello di produzione. " +
      "Non è stato toccato. Controlla il segreto DATABASE_URL dell'ambiente «" + atteso + "» su GitHub" +
      (atteso === "prova" ? "; se è davvero il progetto di prova, dichiaralo dal suo editor SQL (vedi supabase/migrations/0026_ambiente.sql)." : "."));
  throw new AmbienteSbagliato(inizio + `ma il database dichiara «${stato}». Non è stato toccato. ` +
    `Controlla il segreto DATABASE_URL dell'ambiente «${atteso}» su GitHub: se manca, GitHub passa quello del repository.` +
    (atteso === "prova" ? " Se invece è davvero il progetto di prova, dal SUO editor SQL: update ambiente set nome = 'prova';" : ""));
}
