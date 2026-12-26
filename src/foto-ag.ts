/**
 * DISMESSO il 19/12/2026 (decisione di Daniele): le foto di Aste Giudiziarie non vanno più in Supabase né sul sito.
 * Si salvano SOLO nell'archivio interno dei portali, con le regole di cortesia (8 s, 1.500 al giorno, niente
 * 01:00–06:30, stop al primo blocco):
 *
 *   npm run archivio -- salva astegiudiziarie.it --limite 5
 *
 * La versione precedente (Drive «AsteOnline Italia» + tabella immagini) è nella storia di git.
 */
console.error("⛔ foto:ag è dismesso (19/12): le foto di Aste Giudiziarie vanno solo nell'archivio interno → npm run archivio -- salva astegiudiziarie.it");
process.exit(1);
