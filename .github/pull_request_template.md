## Cosa cambia e perché



## Controlli prima dell'unione
- [ ] `npx tsc --noEmit` pulito
- [ ] `npx vitest run` tutte superate
- [ ] Se tocca `src/perizie/estrazione.ts` (SchedaPerizia, SchedaPeriziaEstesa) o l'SDK Anthropic: `npm run prova:schema-estesa` → entrambi gli schemi «accettato». Lo lancia anche il controllo automatico «Schema perizie»; senza questo, un campo in più può far fallire **tutte** le schede dei clienti (9/12/2026, #59 → #64).
- [ ] File da caricare su Aruba (se tocca `sito/`): elenco con percorsi
- [ ] Unione solo con l'ok di Daniele
