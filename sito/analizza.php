<?php
/**
 * AsteOnline Italia: richiesta di analisi dal link di un annuncio (portali letti: PORTALI_LETTI).
 *
 *   POST  asta (numero PVP) al posto di link: richiesta della Scheda Analisi dalla pagina di un'asta (21/12/2026,
 *         funzione richiesta_crea_asta, migrazione 0029). Stessi consensi, stesse risposte; se le schede sono finite
 *         la risposta porta serve_pagamento.
 *         Dal link di un annuncio, finite le gratuite e senza crediti, NON si chiede il pagamento: la richiesta parte come
 *         «solo rintraccio» (22/12/2026, migrazione 0031) e la risposta porta rintraccio: true. Si cerca l'asta e si
 *         scrive al cliente: niente Scheda Analisi, niente credito.
 *   POST  link, email, consenso_scheda=1 (obbligatorio), contatto (facoltativo: 1 = vuole la consulenza, e allora servono
 *         consenso_email=1 e consenso_telefono=1), sito_web (trappola), secondi → crea la richiesta in coda, risponde {ok, codice, posizione}
 *
 * Consensi (parere del legale, 7/12/2026): caselle non preselezionate. Data e ora restano nel database:
 * consenso_il (= invio della scheda per email, senza il quale la richiesta non si crea) e contatto_consenso_il
 * (= consulenza per email e per telefono, solo se spuntati entrambi).
 *   GET   ?codice=…                                           → stato della richiesta {ok, stato, posizione, asta_trovata, email (mascherata), email_inviata, servizio_attivo}
 *
 * Aste a cui non si può più partecipare (termine delle offerte passato; Daniele, 26/12/2026, migrazione 0034): con il
 * numero dell'asta la richiesta non parte (409, asta_chiusa); da un annuncio lo scopre il servizio, e lo stato porta
 * asta_chiusa (il solo numero PVP). La pagina mostra «Asta non più disponibile» con le aste simili.
 *
 * Consegna SOLO via mail (decisione di Daniele, 6/12/2026): il codice che torna al browser serve solo a seguire lo stato.
 * La scheda si apre con un altro codice (codice_scheda, migration 0015), che sta solo nella mail.
 *
 * La coda sta nel database (funzioni richiesta_crea e richiesta_stato, migration 0013): questo file le chiama
 * con la chiave anon di Supabase, che può eseguire SOLO quelle due funzioni. La chiave sta in
 * `impostazioni-coda.php`, caricato una volta a mano su Aruba (vedi `impostazioni-coda.esempio.php`), mai nel repo.
 * Dove lo cerca, in ordine: variabile d'ambiente ANALISI_IMPOSTAZIONI; la cartella sopra questa; questa cartella.
 *
 * Protezione dallo spam: campo nascosto, invio troppo rapido (< 3 s), massimo 5 richieste all'ora dallo stesso IP
 * (anche nel database), controlli sui campi qui e nel database.
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('X-Robots-Tag: noindex');
header('Cache-Control: no-store');

date_default_timezone_set('Europe/Rome');
const MAX_ORA = 5;
const NON_RICONOSCIUTO = 'Asta non disponibile o annuncio non riconosciuto.';
const ERRORI = [
  // Un solo messaggio (Daniele, 21/12/2026) per link scritto male e sito che non leggiamo, lo stesso che la pagina mostra
  // quando l'asta non si trova: non si dice quale dei casi è. Il dominio rifiutato resta nel registro interno (registra_dominio).
  'link_non_valido' => [400, NON_RICONOSCIUTO],
  'portale_non_supportato' => [400, NON_RICONOSCIUTO],
  'email_non_valida' => [400, 'Scrivi un indirizzo email valido.'],
  // stesso messaggio unico di «Ho visto un annuncio» (Daniele, 21/12/2026): non si dice quale dei casi è
  'asta_non_valida' => [400, 'Asta non disponibile o annuncio non riconosciuto.'],
  'asta_non_disponibile' => [409, 'Asta non disponibile o annuncio non riconosciuto.'],
  'consenso_scheda_mancante' => [400, 'Per ricevere il {{PRODOTTO}} devi accettare l\'invio per email del {{PRODOTTO}} e delle comunicazioni sulla richiesta.'],
  'consensi_consulenza_mancanti' => [400, 'Per la consulenza servono entrambi i consensi: contatto per email e per telefono.'],
  'troppe_richieste' => [429, 'Hai già inviato diverse richieste: riprova tra un\'ora.'],
  'limite_giornaliero' => [503, 'In questo momento riceviamo troppe richieste. Riprova tra qualche ora.'],
  'non_autorizzato' => [503, 'Il servizio non è disponibile in questo momento. Riprova più tardi.'],
  'ambiente_sbagliato' => [503, 'Il sito e il database sono di ambienti diversi (prova e produzione): nessun dato è stato salvato.'],
  'richiesta_non_valida' => [400, 'Richiesta non valida.'],
  'coda_piena' => [503, 'In questo momento abbiamo molte richieste: riprova tra qualche ora.'],
  'non_trovata' => [404, 'Richiesta non trovata.'],
  // interruttore soloResidenziale (funzioni-scheda.js): stesso controllo della pagina dell'asta e del servizio
  'solo_residenziale' => [409, 'Il {{PRODOTTO}} si prepara solo per gli immobili residenziali. Per questa asta puoi richiedere una consulenza gratuita.'],
];

function rispondi(int $codice, array $dati): void {
  http_response_code($codice);
  echo json_encode($dati, JSON_UNESCAPED_UNICODE);
  exit;
}
function errore(int $codice, string $testo): void { rispondi($codice, ['ok' => false, 'errore' => $testo]); }
/** L'interruttore «soloResidenziale» è acceso? Si legge dallo stesso file che lo accende nelle pagine: un solo punto. */
function solo_residenziale(string $cartella): bool {
  $js = @file_get_contents($cartella . '/funzioni-scheda.js');
  return is_string($js) && preg_match('/\bsoloResidenziale\s*:\s*true\b/', $js) === 1;
}
/** La categoria dell'asta dalla sua scheda pubblica (dati/aste/<numero>.json); null se non si legge. */
function categoria_asta(string $cartella, string $asta): ?string {
  if (!preg_match('/^[1-9][0-9]{0,8}$/', $asta)) return null;
  $j = @file_get_contents($cartella . '/dati/aste/' . $asta . '.json');
  $d = is_string($j) ? json_decode($j, true) : null;
  return is_array($d) && isset($d['cat']) && is_string($d['cat']) ? $d['cat'] : null;
}
/** Una riga «AAAA-MM-GG HH:MM | dominio» nel registro, accanto a impostazioni-coda.php. Il file comincia con un blocco
 *  PHP che termina subito: aperto dal browser non mostra nulla. Un errore di scrittura non blocca la risposta. */
function registra_dominio(string $cartella, string $dominio): void {
  $dominio = preg_replace('/[^a-z0-9.\-]/', '', mb_substr($dominio, 0, 100)) ?: 'link-senza-dominio';
  $file = rtrim($cartella, '/') . '/' . REGISTRO_DOMINI;
  $riga = date('Y-m-d H:i') . ' | ' . $dominio . "\n";
  if (!@is_file($file)) $riga = "<?php http_response_code(404); exit; ?>\n" . $riga;
  @file_put_contents($file, $riga, FILE_APPEND | LOCK_EX);
}
function campo(string $nome, int $max): string {
  $v = isset($_POST[$nome]) && is_string($_POST[$nome]) ? trim($_POST[$nome]) : '';
  $v = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $v) ?? '';
  return mb_substr($v, 0, $max);
}

// ── impostazioni ──
$percorsi = array_filter([getenv('ANALISI_IMPOSTAZIONI') ?: null, dirname(__DIR__) . '/impostazioni-coda.php', __DIR__ . '/impostazioni-coda.php']);
$imp = null;
$cartella_imp = null;
foreach ($percorsi as $p) { if (@is_readable($p)) { $imp = require $p; $cartella_imp = dirname($p); break; } }
if (!is_array($imp) || empty($imp['supabase_url']) || empty($imp['anon_key']))
  errore(500, 'Il servizio non è ancora configurato. Riprova più tardi.');
// ── ambiente (17/12/2026) ── Sul sito di prova il workflow «Sito di prova» carica ambiente-sito.php, che vale 'prova'.
// Le impostazioni devono dichiarare lo stesso ambiente ('ambiente' => 'prova'): un file copiato dalla produzione non
// viene usato, e viceversa. Il database ricontrolla con l'intestazione x-aoi-ambiente (migrazione 0026).
$ambiente = @is_readable(__DIR__ . '/ambiente-sito.php') ? (string) (require __DIR__ . '/ambiente-sito.php') : 'produzione';
if (!in_array($ambiente, ['produzione', 'prova'], true) || ($imp['ambiente'] ?? 'produzione') !== $ambiente
    || ($ambiente === 'prova' && empty($imp['sale_ip'])))
  errore(500, 'Sito «' . $ambiente . '»: le impostazioni sono di un altro ambiente o incomplete. Nessun dato è stato inviato.');
$imp['ambiente'] = $ambiente;

/** Chiama una funzione del database con la chiave anon; ritorna il JSON della risposta o null se il servizio non risponde. */
function rpc(array $imp, string $funzione, array $argomenti): ?array {
  $url = rtrim((string) $imp['supabase_url'], '/') . '/rest/v1/rpc/' . $funzione;
  $ch = curl_init($url);
  curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => json_encode($argomenti, JSON_UNESCAPED_UNICODE),
    CURLOPT_HTTPHEADER => array_merge(['Content-Type: application/json', 'apikey: ' . $imp['anon_key'], 'Authorization: Bearer ' . $imp['anon_key'],
        'x-aoi-ambiente: ' . $imp['ambiente']],   // il database rifiuta le chiamate di un altro ambiente (migrazione 0026)
      // firma del sito (migrazione 0022): il database, quando è attivata, rifiuta le chiamate che non la portano
      !empty($imp['firma_db']) ? ['x-aoi-firma: ' . $imp['firma_db']] : []),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 10,
  ]);
  $corpo = curl_exec($ch);
  $http = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
  $GLOBALS['aoi_causa'] = $corpo === false ? 'curl ' . curl_errno($ch) : 'http ' . $http;
  if ($corpo === false || $http < 200 || $http >= 300) return null;
  $j = json_decode((string) $corpo, true);
  return is_array($j) ? $j : null;
}
/** Solo sul sito di prova: il TIPO di errore dell'ultima chiamata al database («http 401», «curl 6»), mai indirizzi né
 *  chiavi. Serve a capire dalla pagina se indirizzo o chiave scritti a mano in impostazioni-coda.php sono sbagliati. */
function causa_prova(array $imp): array {
  return ($imp['ambiente'] ?? '') === 'prova' && isset($GLOBALS['aoi_causa']) ? ['causa' => $GLOBALS['aoi_causa']] : [];
}
function risposta_funzione(?array $r): void {
  global $imp;
  if ($r === null) rispondi(502, ['ok' => false, 'errore' => 'Il servizio non risponde in questo momento. Riprova tra qualche minuto.'] + causa_prova($imp));
  if (!empty($r['ok'])) rispondi(200, $r);
  [$http, $testo] = ERRORI[$r['errore'] ?? ''] ?? [400, 'Richiesta non valida.'];
  errore($http, $testo);
}

$metodo = $_SERVER['REQUEST_METHOD'] ?? '';

// ── stato di una richiesta ──
if ($metodo === 'GET') {
  $codice = isset($_GET['codice']) && is_string($_GET['codice']) ? $_GET['codice'] : '';
  if (!preg_match('/^[a-f0-9]{32}$/', $codice)) errore(400, 'Codice non valido.');
  $r = rpc($imp, 'richiesta_stato', ['p_codice' => $codice]);
  // Consegna solo via mail: allo schermo arrivano solo stato, posizione, asta trovata sì/no ed email mascherata.
  // Mai l'esito, la scheda o il suo link, anche se il database ne restituisse di più (migration 0015 non ancora applicata).
  if (is_array($r) && !empty($r['ok'])) {
    $r = array_intersect_key($r, array_flip(['ok', 'stato', 'posizione', 'asta_trovata', 'email', 'email_inviata', 'servizio_attivo',
      'attesa_tecnica', 'minuti', 'schede_gratuite', 'schede_pagate', 'rintraccio', 'senza_scheda']));
    if (isset($r['email']) && !preg_match('/^[^@\s]{1,2}\*\*\*@[^@\s]+$/', (string) $r['email'])) unset($r['email']);
    // Asta riconosciuta ma non più partecipabile: alla pagina va il solo numero dell'asta. Funzione a parte: se manca o
    // non risponde resta il messaggio unico di «asta non disponibile».
    if (($r['stato'] ?? '') === 'non_trovata') {
      $c = rpc($imp, 'richiesta_asta_chiusa', ['p_codice' => $codice]);
      if (is_array($c) && isset($c['asta']) && is_int($c['asta']) && $c['asta'] > 0) $r['asta_chiusa'] = $c['asta'];
    }
  }
  risposta_funzione($r);
}
if ($metodo !== 'POST') errore(405, 'Metodo non consentito.');

// ── nuova richiesta ──
if (campo('sito_web', 200) !== '') rispondi(200, ['ok' => true, 'codice' => str_repeat('0', 32), 'posizione' => 1]); // finto successo ai programmi automatici
if ((int) campo('secondi', 10) < 3) errore(400, 'Invio troppo rapido: attendi qualche secondo e riprova.');
$link = campo('link', 500);
$email = campo('email', 200);
$contatto = campo('contatto', 5) === '1'; // consulenza FACOLTATIVA: la scheda si riceve anche senza
if (campo('consenso_scheda', 5) !== '1') errore(400, ERRORI['consenso_scheda_mancante'][1]);
if ($contatto && (campo('consenso_email', 5) !== '1' || campo('consenso_telefono', 5) !== '1'))
  errore(400, ERRORI['consensi_consulenza_mancanti'][1]);
// Portali che il servizio sa leggere. Per gli altri: messaggio neutro e una riga nel registro dei domini rifiutati
// (solo data e dominio, mai email, IP o link completo), per decidere quali portali aggiungere.
const PORTALI_LETTI = ['idealista.it', 'immobiliare.it'];
const REGISTRO_DOMINI = 'domini-rifiutati.php';
// Dalla pagina di un'asta arriva il numero PVP al posto del link: niente portale da controllare, e se l'asta è ancora
// in vendita lo dice il database (richiesta_crea_asta).
$asta = campo('asta', 12);
if ($asta !== '') {
  if (!preg_match('/^[1-9][0-9]{0,8}$/', $asta)) errore(400, ERRORI['asta_non_valida'][1]);
} else {
  if (!preg_match('~^https://[^\s/]+/?[^\s]*$~i', $link)) errore(400, ERRORI['link_non_valido'][1]);
  $dominio = strtolower((string) parse_url($link, PHP_URL_HOST));
  $dominio = preg_replace('/^(www|m)\./', '', $dominio) ?? $dominio;
  if (!in_array($dominio, PORTALI_LETTI, true) || !preg_match('~^https://(www\.)?(idealista\.it|immobiliare\.it)/[^\s]+$~i', $link)) {
    registra_dominio($cartella_imp ?? __DIR__, $dominio);
    errore(400, ERRORI['portale_non_supportato'][1]);
  }
}
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) errore(400, ERRORI['email_non_valida'][1]);

// ── limite per IP (file) ──
$ip = $_SERVER['REMOTE_ADDR'] ?? '';
$cartella = $imp['cartella_limiti'] ?? sys_get_temp_dir();
$fileLimite = rtrim((string) $cartella, '/') . '/aoi-analisi-' . hash('sha256', $ip . '|aoi') . '.json';
$adesso = time();
$invii = [];
if (@is_readable($fileLimite)) $invii = json_decode((string) @file_get_contents($fileLimite), true) ?: [];
$invii = array_values(array_filter($invii, fn($t) => is_int($t) && $t > $adesso - 3600));
if (count($invii) >= MAX_ORA) errore(429, ERRORI['troppe_richieste'][1]);

// Asta a cui non si può più partecipare: nessuna richiesta, nessuna Scheda Analisi prenotata. Se il controllo non
// risponde si va avanti: il servizio rifà lo stesso controllo prima di preparare la Scheda Analisi.
if ($asta !== '') {
  $s = rpc($imp, 'asta_scaduta', ['p_id_pvp' => (int) $asta]);
  if (is_array($s) && !empty($s['scaduta'])) rispondi(409, ['ok' => false, 'errore' => 'Asta non più disponibile.', 'asta_chiusa' => (int) $asta]);
  // Solo immobili residenziali, quando l'interruttore è acceso: nessuna richiesta e nessun credito prenotato per le altre
  // categorie. Se l'interruttore o la scheda pubblica non si leggono si va avanti: il servizio rifà lo stesso controllo.
  if (solo_residenziale(__DIR__)) {
    $cat = categoria_asta(__DIR__, $asta);
    if ($cat !== null && $cat !== 'residenziale') rispondi(409, ['ok' => false, 'errore' => ERRORI['solo_residenziale'][1], 'solo_residenziale' => true]);
  }
}
$impronta = hash('sha256', $ip . '|' . ($imp['sale_ip'] ?? 'aoi'));
$r = $asta !== ''
  ? rpc($imp, 'richiesta_crea_asta', ['p_id_pvp' => (int) $asta, 'p_email' => $email, 'p_consenso_contatto' => $contatto, 'p_ip_hash' => $impronta])
  : rpc($imp, 'richiesta_crea', ['p_link' => $link, 'p_email' => $email, 'p_consenso_contatto' => $contatto, 'p_ip_hash' => $impronta]);
if (!empty($r['ok'])) {
  $invii[] = $adesso;
  @file_put_contents($fileLimite, json_encode($invii), LOCK_EX);
}
risposta_funzione($r);
