<?php
/**
 * Cancellazione dalle liste del sito (Daniele, 11/12/2026): link «Cancellati» in ogni mail della lista del libro e
 * dell'ebook, con il codice del contatto: disiscrizione.php?t=<codice>.
 *
 *   GET  → pagina con il pulsante di conferma. Non cancella da sola: i filtri antispam delle caselle aprono i link
 *          delle mail, e una semplice apertura non deve togliere nessuno dalla lista.
 *   POST → cancella (funzione contatto_disiscrivi della migration 0019): tutte le liste di quell'email e il consenso
 *          alla consulenza; nessuna mail parte più. Vale anche per la cancellazione «con un clic» dei programmi di
 *          posta (intestazione List-Unsubscribe-Post, RFC 8058), che arriva in POST con List-Unsubscribe=One-Click.
 *
 * Impostazioni: le stesse di iscrizione.php e analizza.php (`impostazioni-coda.php`), mai nel repo.
 */
declare(strict_types=1);
header('X-Robots-Tag: noindex');
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');          // il codice è nell'indirizzo: non deve finire ad altri siti

$t = $_POST['t'] ?? $_GET['t'] ?? '';
$t = is_string($t) ? strtolower(trim($t)) : '';
$valido = (bool) preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $t);
$post = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST';
$unClic = $post && (($_POST['List-Unsubscribe'] ?? '') === 'One-Click');

function disiscrivi(string $t): ?bool {
  $percorsi = array_filter([getenv('ANALISI_IMPOSTAZIONI') ?: null, dirname(__DIR__) . '/impostazioni-coda.php', __DIR__ . '/impostazioni-coda.php']);
  $imp = null;
  foreach ($percorsi as $p) { if (@is_readable($p)) { $imp = require $p; break; } }
  if (!is_array($imp) || empty($imp['supabase_url']) || empty($imp['anon_key'])) return null;
  // ── ambiente (17/12/2026) ── Sul sito di prova il workflow «Sito di prova» carica ambiente-sito.php, che vale 'prova'.
  // Le impostazioni devono dichiarare lo stesso ambiente ('ambiente' => 'prova'): un file copiato dalla produzione non
  // viene usato, e viceversa. Il database ricontrolla con l'intestazione x-aoi-ambiente (migrazione 0026).
  $ambiente = @is_readable(__DIR__ . '/ambiente-sito.php') ? (string) (require __DIR__ . '/ambiente-sito.php') : 'produzione';
  if (!in_array($ambiente, ['produzione', 'prova'], true) || ($imp['ambiente'] ?? 'produzione') !== $ambiente
      || ($ambiente === 'prova' && empty($imp['sale_ip'])))
    return null;
  $imp['ambiente'] = $ambiente;
  $ch = curl_init(rtrim((string) $imp['supabase_url'], '/') . '/rest/v1/rpc/contatto_disiscrivi');
  curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => json_encode(['p_token' => $t]),
    CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'apikey: ' . $imp['anon_key'], 'Authorization: Bearer ' . $imp['anon_key'],
      'x-aoi-ambiente: ' . $imp['ambiente']],
    CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 10,
  ]);
  $corpo = curl_exec($ch);
  $http = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
  $r = ($corpo !== false && $http >= 200 && $http < 300) ? json_decode((string) $corpo, true) : null;
  return is_array($r) ? !empty($r['ok']) : null;
}

$esito = null;                                  // null = solo conferma; 'fatto' | 'non_valido' | 'errore'
if ($post) {
  if (!$valido) $esito = 'non_valido';
  else { $r = disiscrivi($t); $esito = $r === null ? 'errore' : ($r ? 'fatto' : 'non_valido'); }
} elseif (!$valido) {
  $esito = 'non_valido';
}

if ($unClic) {                                  // programma di posta: basta il codice HTTP
  http_response_code($esito === 'fatto' ? 200 : ($esito === 'errore' ? 503 : 400));
  header('Content-Type: text/plain; charset=utf-8');
  echo $esito === 'fatto' ? 'ok' : 'no';
  exit;
}
if ($esito === 'errore') http_response_code(503);
elseif ($esito === 'non_valido') http_response_code(400);
header('Content-Type: text/html; charset=utf-8');
$h = fn(string $s): string => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
?><!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Cancellazione dalla lista | ASTEONLINE ITALIA</title>
<meta name="theme-color" content="#0C2A52">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500&family=Space+Grotesk:wght@400;500&display=swap">
<link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="liste.css">
</head><body class="pl">
<header class="pl-testa"><a href="index.html"><img src="assets/logo-asteonline.svg" alt="ASTEONLINE ITALIA" width="200" height="44"></a></header>
<main class="pl-main"><div class="pl-uscita">
<?php if ($esito === null): ?>
  <h1>Vuoi smettere di ricevere le nostre email?</h1>
  <p class="sotto">Ti togliamo dalla lista del libro «Comprare in asta con metodo» e da quella dell’ebook «Il prezzo basso non basta», e revochiamo l’eventuale consenso alle comunicazioni sulla consulenza.</p>
  <form method="post" action="disiscrizione.php">
    <input type="hidden" name="t" value="<?= $h($t) ?>">
    <button class="btn btn--primary" type="submit">Cancellami dalla lista</button>
  </form>
<?php elseif ($esito === 'fatto'): ?>
  <h1>Fatto: sei stato cancellato.</h1>
  <p class="sotto">Non riceverai più email dalle nostre liste. Se cambi idea, puoi iscriverti di nuovo dalle pagine del sito.</p>
<?php elseif ($esito === 'errore'): ?>
  <h1>Non siamo riusciti a completare la cancellazione.</h1>
  <p class="sotto">Riprova tra qualche minuto, oppure scrivi a <a href="mailto:clienti@asteonlineitalia.it">clienti@asteonlineitalia.it</a> e ti cancelliamo noi.</p>
<?php else: ?>
  <h1>Il link non è valido.</h1>
  <p class="sotto">Usa il link che trovi in fondo alle nostre email, oppure scrivi a <a href="mailto:clienti@asteonlineitalia.it">clienti@asteonlineitalia.it</a> e ti cancelliamo noi.</p>
<?php endif; ?>
</div></main>
<footer class="pl-piede"><div><span>AsteOnline Italia · Casa Enza S.r.l. · P.IVA 02436090563 · Via dei Pini 29, 01015 Sutri (VT)</span><a href="privacy.html">Informativa privacy</a><a href="index.html">Torna al sito</a></div></footer>
</body></html>
