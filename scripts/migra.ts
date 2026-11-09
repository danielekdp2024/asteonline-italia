/**
 * npm run db:migra → applica al database (DATABASE_URL) i file di supabase/migrations
 * non ancora applicati, in ordine. Ognuno in una transazione: o tutto o niente.
 */
import "dotenv/config";
import { readdirSync, readFileSync } from "node:fs";
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false, onnotice: () => {} });
await sql.unsafe(
  "create table if not exists schema_migrazioni (nome text primary key, applicata_il timestamptz not null default now())",
);
await sql.unsafe("alter table schema_migrazioni enable row level security");
const fatte = new Set((await sql`select nome from schema_migrazioni`).map((r) => r.nome as string));
const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();

for (const f of files) {
  if (fatte.has(f)) {
    console.log(`= ${f} già applicata`);
    continue;
  }
  await sql.begin(async (tx) => {
    await tx.unsafe(readFileSync(`supabase/migrations/${f}`, "utf8"));
    await tx.unsafe("insert into schema_migrazioni (nome) values ($1)", [f]);
  });
  console.log(`✅ ${f} applicata`);
}
const t = await sql`select table_name from information_schema.tables where table_schema='public' order by 1`;
console.log(`Tabelle: ${t.map((r) => r.table_name).join(", ")}`);
await sql.end();
