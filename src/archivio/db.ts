/**
 * ARCHIVIO INTERNO DEI PORTALI (Daniele, 19/12/2026) — database locale.
 *
 * Foto e planimetrie prese da astalegale.net, Aste Giudiziarie e Fallco: SOLO uso interno, in attesa delle
 * autorizzazioni chieste ai portali. Mai sul sito, nei PDF, nelle mail o su Aruba; mai in Supabase.
 * Questo database (SQLite, sul Mac mini) e la cartella Drive «ARCHIVIO INTERNO PORTALI – NON PUBBLICARE» sono gli unici
 * posti dove stanno. L'esportazione del sito legge solo Supabase, quindi non può vederli.
 *
 * Tabelle:
 * - portali:        interruttore, fascia senza richieste, tetto del giorno, contatore, pausa (Aste Giudiziarie e Fallco;
 *                   astalegale usa il turno comune in Supabase, condiviso con il servizio clienti);
 * - autorizzazioni: storia dello stato per portale (in_attesa / concessa / negata), con data della richiesta e nota;
 * - file:           ogni foto o planimetria salvata (Drive o disco), con misure, «piccola» e sha256;
 * - visite:         esito dell'ultima visita per asta (si ricontrolla dopo 14 giorni se non c'era galleria);
 * - registro:       fermi, cancellazioni e cambi di stato (senza contenuti).
 */
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const PORTALI = ["astalegale.net", "astegiudiziarie.it", "fallcoaste.it"] as const;
export type Portale = (typeof PORTALI)[number];
export const ePortale = (x: string): x is Portale => (PORTALI as readonly string[]).includes(x);

export type StatoAutorizzazione = "in_attesa" | "concessa" | "negata";

export const DB_PREDEFINITO = process.env.ARCHIVIO_DB ?? join(homedir(), "Library", "Application Support", "AsteArchivioPortali", "archivio.db");

/** Regole approvate da Daniele il 19/12: 8 s di pausa, 1.500 richieste al giorno, niente fra 01:00 e 06:30. */
export const REGOLE_PREDEFINITE: Record<Portale, { pausa_s: number; tetto: number | null; fermo_da: string | null; fermo_a: string | null }> = {
  // astalegale: tetto 8.000 e precedenza ai clienti nel database Supabase (turno comune, migrazione 0027)
  "astalegale.net": { pausa_s: 6, tetto: null, fermo_da: null, fermo_a: null },
  "astegiudiziarie.it": { pausa_s: 8, tetto: 1500, fermo_da: "01:00", fermo_a: "06:30" },
  "fallcoaste.it": { pausa_s: 8, tetto: 1500, fermo_da: "01:00", fermo_a: "06:30" },
};

const SCHEMA = `
create table if not exists portali (
  portale text primary key,
  acceso integer not null default 0,
  motivo text,
  aggiornato_il text not null default (datetime('now')),
  pausa_s real not null,
  tetto_giorno integer,
  fermo_da text,
  fermo_a text,
  giorno text,
  richieste_giorno integer not null default 0,
  ultima_richiesta_ms integer
);
create table if not exists autorizzazioni (
  id integer primary key,
  portale text not null,
  stato text not null check (stato in ('in_attesa', 'concessa', 'negata')),
  data_richiesta text,
  nota text,
  registrato_il text not null default (datetime('now'))
);
create table if not exists file (
  id integer primary key,
  portale text not null,
  id_annuncio integer not null,
  url text not null,
  tipo text not null check (tipo in ('foto', 'planimetria', 'perizia')),
  formato text not null,
  ordine integer not null,
  piccola integer not null default 0,
  larghezza integer,
  altezza integer,
  byte integer not null,
  sha256 text not null,
  drive_id text not null,
  drive_link text,
  origine text not null default 'archivio',
  salvato_il text not null default (datetime('now')),
  unique (portale, id_annuncio, url)
);
create index if not exists file_asta on file (id_annuncio);
create table if not exists visite (
  portale text not null,
  id_annuncio integer not null,
  url text not null,
  esito text not null,
  foto integer not null default 0,
  piccole integer not null default 0,
  planimetrie integer not null default 0,
  controllato_il text not null default (datetime('now')),
  primary key (portale, id_annuncio)
);
create table if not exists registro (
  id integer primary key,
  quando text not null default (datetime('now')),
  portale text,
  evento text not null,
  dettaglio text
);
`;

export class ArchivioDb {
  readonly db: DatabaseSync;
  constructor(readonly percorso = DB_PREDEFINITO) {
    if (percorso !== ":memory:") mkdirSync(dirname(percorso), { recursive: true });
    this.db = new DatabaseSync(percorso);
    this.db.exec("pragma journal_mode = wal; pragma busy_timeout = 10000;");
    this.db.exec(SCHEMA);
    // primo avvio: portali spenti, autorizzazioni «in attesa» senza data (Daniele: le date le dà lui)
    for (const p of PORTALI) {
      const r = REGOLE_PREDEFINITE[p];
      this.db.prepare(`insert or ignore into portali (portale, acceso, motivo, pausa_s, tetto_giorno, fermo_da, fermo_a)
                       values (?, 0, 'spento di default', ?, ?, ?, ?)`).run(p, r.pausa_s, r.tetto, r.fermo_da, r.fermo_a);
      const c = this.db.prepare("select count(*) n from autorizzazioni where portale = ?").get(p) as { n: number };
      if (!c.n) this.db.prepare("insert into autorizzazioni (portale, stato, nota) values (?, 'in_attesa', 'registro iniziale (19/12)')").run(p);
    }
  }
  chiudi() {
    this.db.close();
  }

  // ---- autorizzazioni ----
  autorizzazione(p: Portale): { stato: StatoAutorizzazione; data_richiesta: string | null; nota: string | null; registrato_il: string } {
    return this.db.prepare("select stato, data_richiesta, nota, registrato_il from autorizzazioni where portale = ? order by id desc limit 1").get(p) as any;
  }
  storiaAutorizzazioni(p: Portale) {
    return this.db.prepare("select stato, data_richiesta, nota, registrato_il from autorizzazioni where portale = ? order by id").all(p) as any[];
  }
  segnaAutorizzazione(p: Portale, stato: StatoAutorizzazione, dataRichiesta: string | null, nota: string | null) {
    if (dataRichiesta && !/^\d{4}-\d{2}-\d{2}$/.test(dataRichiesta)) throw new Error(`data «${dataRichiesta}»: usa AAAA-MM-GG`);
    const prima = this.autorizzazione(p);
    this.db.prepare("insert into autorizzazioni (portale, stato, data_richiesta, nota) values (?, ?, ?, ?)")
      .run(p, stato, dataRichiesta ?? prima?.data_richiesta ?? null, nota);
    this.evento(p, "autorizzazione", `${prima?.stato ?? "-"} → ${stato}${nota ? ` (${nota})` : ""}`);
    // negata: il portale si ferma subito
    if (stato === "negata") this.spegni(p, "autorizzazione negata");
  }

  // ---- interruttore ----
  portale(p: Portale) {
    return this.db.prepare("select * from portali where portale = ?").get(p) as {
      portale: string; acceso: number; motivo: string | null; aggiornato_il: string; pausa_s: number; tetto_giorno: number | null;
      fermo_da: string | null; fermo_a: string | null; giorno: string | null; richieste_giorno: number; ultima_richiesta_ms: number | null;
    };
  }
  accendi(p: Portale, motivo: string) {
    if (this.autorizzazione(p).stato === "negata") throw new Error(`${p}: autorizzazione negata, non si riaccende`);
    this.db.prepare("update portali set acceso = 1, motivo = ?, aggiornato_il = datetime('now') where portale = ?").run(motivo, p);
    this.evento(p, "acceso", motivo);
  }
  spegni(p: Portale, motivo: string) {
    this.db.prepare("update portali set acceso = 0, motivo = ?, aggiornato_il = datetime('now') where portale = ?").run(motivo, p);
    this.evento(p, "spento", motivo);
  }

  // ---- file e visite ----
  haFile(p: Portale, idAnnuncio: number, url: string): boolean {
    return !!this.db.prepare("select 1 from file where portale = ? and id_annuncio = ? and url = ?").get(p, idAnnuncio, url);
  }
  salvaFile(f: { portale: Portale; id_annuncio: number; url: string; tipo: "foto" | "planimetria" | "perizia"; formato: string; ordine: number; piccola: boolean;
    larghezza?: number | null; altezza?: number | null; byte: number; sha256: string; drive_id: string; drive_link?: string | null; origine?: string }) {
    this.db.prepare(`insert into file (portale, id_annuncio, url, tipo, formato, ordine, piccola, larghezza, altezza, byte, sha256, drive_id, drive_link, origine)
                     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                     on conflict (portale, id_annuncio, url) do update set drive_id = excluded.drive_id, drive_link = excluded.drive_link,
                       piccola = excluded.piccola, larghezza = excluded.larghezza, altezza = excluded.altezza, byte = excluded.byte, sha256 = excluded.sha256`)
      .run(f.portale, f.id_annuncio, f.url, f.tipo, f.formato, f.ordine, f.piccola ? 1 : 0, f.larghezza ?? null, f.altezza ?? null, f.byte, f.sha256,
        f.drive_id, f.drive_link ?? null, f.origine ?? "archivio");
  }
  segnaVisita(v: { portale: Portale; id_annuncio: number; url: string; esito: string; foto: number; piccole: number; planimetrie: number }) {
    this.db.prepare(`insert into visite (portale, id_annuncio, url, esito, foto, piccole, planimetrie) values (?, ?, ?, ?, ?, ?, ?)
                     on conflict (portale, id_annuncio) do update set url = excluded.url, esito = excluded.esito, foto = excluded.foto,
                       piccole = excluded.piccole, planimetrie = excluded.planimetrie, controllato_il = datetime('now')`)
      .run(v.portale, v.id_annuncio, v.url, v.esito, v.foto, v.piccole, v.planimetrie);
  }
  /**
   * Aste da NON rifare ora: già salvate con almeno una foto non piccola, oppure viste da meno di 14 giorni
   * (senza galleria, solo foto piccole, scheda non trovata); errori: si riprova il giorno dopo.
   */
  asteFatte(p: Portale): Set<number> {
    const r = this.db.prepare(`select id_annuncio from visite where portale = ? and (
        esito = 'con_foto'
        or (esito = 'errore' and controllato_il > datetime('now', '-1 day'))
        or (esito <> 'errore' and controllato_il > datetime('now', '-14 days')))`).all(p) as { id_annuncio: number }[];
    return new Set(r.map((x) => Number(x.id_annuncio)));
  }

  // ---- riepiloghi ----
  conteggi(p: Portale) {
    return this.db.prepare(`select count(distinct id_annuncio) aste, count(*) file, coalesce(sum(byte), 0) byte,
                              coalesce(sum(tipo = 'foto'), 0) foto, coalesce(sum(tipo = 'planimetria'), 0) planimetrie, coalesce(sum(tipo = 'perizia'), 0) perizie, coalesce(sum(piccola), 0) piccole
                            from file where portale = ?`).get(p) as { aste: number; file: number; byte: number; foto: number; planimetrie: number; perizie: number; piccole: number };
  }
  evento(p: Portale | null, evento: string, dettaglio?: string) {
    this.db.prepare("insert into registro (portale, evento, dettaglio) values (?, ?, ?)").run(p, evento, dettaglio ?? null);
  }
  /** Toglie dal database locale tutto ciò che viene da un portale (i file su Drive li toglie chi chiama). */
  cancellaPortale(p: Portale): { file: number; visite: number } {
    const f = this.db.prepare("delete from file where portale = ?").run(p);
    const v = this.db.prepare("delete from visite where portale = ?").run(p);
    return { file: Number(f.changes), visite: Number(v.changes) };
  }
}
