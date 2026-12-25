<?php
/**
 * Iscrizione alle liste del sito (Daniele, 11/12/2026):
 *   - libro.html                    → lista «Avvisami quando esce» (origine lista_libro)
 *   - il-prezzo-basso-non-basta.html → ebook gratuito, che arriva SOLO per email (origine ebook_prezzo_basso)
 *
 * Salva il contatto nel database dei clienti (Supabase, funzione contatto_iscrivi della migration 0019) con nome, email,
 * telefono (facoltativo),
 * data e ora dei consensi (casella obbligatoria e casella facoltativa «consulenza», se spuntata) e parametri della
 * campagna (utm_*). Una seconda iscrizione con la stessa email aggiorna il contatto.
 * La mail di conferma (per l'ebook: la mail con il PDF) la spedisce il servizio sul Mac mini.
 *
 * Impostazioni: le stesse di analizza.php (`impostazioni-coda.php`, chiave anon di Supabase), mai nel repo.
 * Anti-spam: campo nascosto, invio troppo rapido (< 3 s), massimo 5 iscrizioni all'ora dallo stesso IP (qui e nel database).
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('X-Robots-Tag: noindex');
header('Cache-Control: no-store');

date_default_timezone_set('Europe/Rome');
const MAX_ORA = 5;
const LISTE = ['libro' => 'lista_libro', 'ebook' => 'ebook_prezzo_basso'];
const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
const ERRORI = [
  'nome_non_valido' => [400, 'Scrivi il tuo nome.'],
  'email_non_valida' => [400, 'Scrivi un indirizzo email valido.'],
  'telefono_non_valido' => [400, 'Scrivi un numero di telefono italiano, per esempio 333 123 4567, oppure lascia vuoto il campo.'],
  'consenso_mancante' => [400, 'Per continuare spunta la casella del consenso: è obbligatoria.'],
  'origine_non_valida' => [400, 'Richiesta non valida.'],
  'troppe_richieste' => [429, 'Hai già inviato diverse richieste: riprova tra un\'ora.'],
  'limite_giornaliero' => [503, 'In questo momento riceviamo troppe richieste. Riprova tra qualche ora.'],
  'non_autorizzato' => [503, 'Il servizio non è disponibile in questo momento. Riprova più tardi.'],
  'ambiente_sbagliato' => [503, 'Il sito e il database sono di ambienti diversi (prova e produzione): nessun dato è stato salvato.'],
  'richiesta_non_valida' => [400, 'Richiesta non valida.'],
];

function rispondi(int $codice, array $dati): void {
  http_response_code($codice);
  echo json_encode($dati, JSON_UNESCAPED_UNICODE);
  exit;
}
function errore(int $codice, string $testo): void { rispondi($codice, ['ok' => false, 'errore' => $testo]); }
function campo(string $nome, int $max): string {
  $v = isset($_POST[$nome]) && is_string($_POST[$nome]) ? trim($_POST[$nome]) : '';
  $v = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $v) ?? '';
  return mb_substr($v, 0, $max);
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') errore(405, 'Metodo non consentito.');

// ── controlli prima del database ──
$lista = LISTE[campo('lista', 10)] ?? null;
if ($lista === null) errore(400, ERRORI['origine_non_valida'][1]);
if (campo('sito_web', 200) !== '') rispondi(200, ['ok' => true]);            // finto successo ai programmi automatici
if ((int) campo('secondi', 10) < 3) errore(400, 'Invio troppo rapido: attendi qualche secondo e riprova.');
$nome = campo('nome', 80);
$email = campo('email', 200);
if ($nome === '') errore(400, ERRORI['nome_non_valido'][1]);
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) errore(400, ERRORI['email_non_valida'][1]);
$telefono = preg_replace('~[\s.()/-]~', '', campo('telefono', 30)) ?? '';            // facoltativo, formato italiano
if ($telefono !== '' && !preg_match('/^(\+39|0039)?(3\d{8,9}|0\d{5,10})$/', $telefono)) errore(400, ERRORI['telefono_non_valido'][1]);
if (campo('consenso', 5) !== '1') errore(400, ERRORI['consenso_mancante'][1]);
$utm = [];
foreach (UTM as $k) { $v = campo($k, 150); if ($v !== '') $utm[$k] = $v; }
$pagina = preg_replace('~[^a-z0-9/._-]~i', '', campo('pagina', 200)) ?? '';

// ── impostazioni ──
$percorsi = array_filter([getenv('ANALISI_IMPOSTAZIONI') ?: null, dirname(__DIR__) . '/impostazioni-coda.php', __DIR__ . '/impostazioni-coda.php']);
$imp = null;
foreach ($percorsi as $p) { if (@is_readable($p)) { $imp = require $p; break; } }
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

// ── limite per IP (file) ──
$ip = $_SERVER['REMOTE_ADDR'] ?? '';
$cartella = $imp['cartella_limiti'] ?? sys_get_temp_dir();
$fileLimite = rtrim((string) $cartella, '/') . '/aoi-liste-' . hash('sha256', $ip . '|aoi') . '.json';
$adesso = time();
$invii = [];
if (@is_readable($fileLimite)) $invii = json_decode((string) @file_get_contents($fileLimite), true) ?: [];
$invii = array_values(array_filter($invii, fn($t) => is_int($t) && $t > $adesso - 3600));
if (count($invii) >= MAX_ORA) errore(429, ERRORI['troppe_richieste'][1]);

// ── database ──
$url = rtrim((string) $imp['supabase_url'], '/') . '/rest/v1/rpc/contatto_iscrivi';
$ch = curl_init($url);
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_POSTFIELDS => json_encode([
    'p_nome' => $nome, 'p_email' => $email, 'p_origine' => $lista, 'p_consenso' => true,
    'p_utm' => (object) $utm, 'p_consulenza' => campo('consulenza', 5) === '1', 'p_telefono' => $telefono !== '' ? $telefono : null, 'p_pagina' => $pagina !== '' ? $pagina : null,
    'p_ip_hash' => hash('sha256', $ip . '|' . ($imp['sale_ip'] ?? 'aoi')),
  ], JSON_UNESCAPED_UNICODE),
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
$r = ($corpo !== false && $http >= 200 && $http < 300) ? json_decode((string) $corpo, true) : null;
if (!is_array($r)) errore(502, 'Il servizio non risponde in questo momento. Riprova tra qualche minuto.');
if (empty($r['ok'])) {
  [$codice, $testo] = ERRORI[$r['errore'] ?? ''] ?? [400, 'Richiesta non valida.'];
  errore($codice, $testo);
}
$invii[] = $adesso;
@file_put_contents($fileLimite, json_encode($invii), LOCK_EX);
rispondi(200, ['ok' => true]);                                                // mai altri dati al browser
