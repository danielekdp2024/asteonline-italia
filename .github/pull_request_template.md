## Cosa cambia e perché



## Controlli prima dell'unione
- [ ] `npx tsc --noEmit` pulito
- [ ] `npx vitest run` tutte superate
- [ ] Se tocca `src/perizie/estrazione.ts` (SchedaPerizia, SchedaPeriziaEstesa) o l'SDK Anthropic: `npm run prova:schema-estesa` → entrambi gli schemi «accettato». Lo lancia anche il controllo automatico «Schema perizie»; senza questo, un campo in più può far fallire **tutte** le schede dei clienti (9/12/2026, #59 → #64).
- [ ] Se cambia un css/js/svg/pdf/immagine di `sito/`: `npm run sito:versioni` (aggiorna i `?v=` nei link; la prova `test/versioni-sito.test.ts` fallisce se manca)
- [ ] File da caricare su Aruba (se tocca `sito/`): elenco con percorsi
- [ ] Unione solo con l'ok di Daniele
