/**
 * Neuerungen und Hilfe im Telegram-Sekretaer (Inhaber 07.12.2026): Kann der Sekretaer etwas Neues, bekommt der
 * Inhaber es einmal kurz gemeldet; „Was kannst du?“ / „Hilfe“ zeigt alle Faehigkeiten mit Beispielsatz,
 * „Was ist neu?“ die letzten zehn Neuerungen.
 *
 * Pflege: Wer dem Sekretaer eine Faehigkeit gibt, die der Inhaber bemerken soll, haengt in NEUERUNGEN einen Eintrag
 * an (neue, nie wiederverwendete `id`, Datum, ein Satz mit Beispiel) und passt bei Bedarf HILFE an. Keine
 * Lieferanten- oder Kundennamen (oeffentliches Repository).
 *
 * Gemeldet wird hoechstens einmal je Eintrag, zwischen 8 und 20 Uhr, alle neuen in einer Nachricht. Was gemeldet ist,
 * merkt $TP_PRIVAT_DIR/sekretaer/neuerungen-gemeldet.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { sekretaerDir, telegramPfad } from './sekretaer.mjs';

export const NEUERUNGEN = Object.freeze([
  { id: 'posteingang-liste', datum: '2026-12-04', text: 'Posteingang: Ich räume kontakt@ auf und schicke dir zweimal am Tag eine nummerierte Liste. Antwort z. B. „1 ja, 2 nein, 3 später“.' },
  { id: 'sprachnachrichten', datum: '2026-12-04', text: 'Sprachnachrichten: Du kannst mir alles auch sagen statt tippen – ich schreibe es ab und zeige dir, was ich gehört habe.' },
  { id: 'ablegen-passt', datum: '2026-12-04', text: 'Liste in zwei Blöcken: erst „Zum Bearbeiten“, dann „Zum Ablegen“. „Ablegen passt, aber 14 behalten“ erledigt den ganzen Block.' },
  { id: 'regeln-in-zukunft', datum: '2026-12-04', text: 'Feste Regeln: Sag „… in Zukunft direkt wegsortieren“, dann mache ich das ab jetzt immer so.' },
  { id: 'notizbuch', datum: '2026-12-06', text: 'Notizbuch: „Notiz: …“, „Aufgabe: …“, „Erinnere mich morgen um 9: …“, „Notizen“ zeigt alles. „Laden: …“ geht an die Kollegen.' },
  { id: 'bestellen-versand', datum: '2026-12-06', text: 'Bestellen und Versand: Auf Vorschläge antwortest du mit „B3 ja“, „B3 mail“ (Mail vorher ansehen) oder „V3 GLS <Nummer>“.' },
  { id: 'freie-fragen', datum: '2026-12-07', text: 'Freie Fragen: z. B. „Was ist mit #1268?“ oder „Hat Kunde Müller schon bezahlt?“ – ich sehe nach und antworte kurz.' },
  { id: 'postfach-lernen', datum: '2026-12-07', text: 'Ich lerne aus deinem Postfach: Verschiebst du dreimal Gleiches, schlage ich einen Filter vor („F3 ja“). „Filter“ zeigt alle.' },
  { id: 'knoepfe', datum: '2026-12-07', text: 'Knöpfe unter der Posteingang-Liste: „✓ Ablegen passt“, „✓ Alle Vorschläge“, „Später“ – ein Tippen reicht.' },
  { id: 'fotos-pdfs', datum: '2026-12-07', text: 'Fotos und PDFs: Schick mir Rechnung, Lieferschein, Aufmaß-Zettel oder Visitenkarte – ich ordne sie der Bestellung zu und lege sie ab.' },
  { id: 'neuerungen-hilfe', datum: '2026-12-07', text: '„Was kannst du?“ zeigt alles, was ich kann, „Was ist neu?“ die letzten Neuerungen.' },
  { id: 'schnellbetrieb', datum: '2026-12-08', text: 'Schneller: Knöpfe und „B3 ja“ wirken jetzt in Sekunden statt nach bis zu 5 Minuten, das Bestell-Ergebnis kommt meist unter einer Minute.' },
  { id: 'sofort-auskunft', datum: '2026-12-08', text: 'Sofort-Auskunft: „#1268?“ oder „Kundennummer bei …?“ beantworte ich jetzt sofort, ohne nachzudenken. Alles andere sehe ich wie bisher nach.' },
  { id: 'kontingent-parken', datum: '2026-12-08', text: 'Ausfallsicher: Ist Claude am Limit, parke ich deine Fragen und sage dir das. Bestellungen, Knöpfe und Sofort-Auskünfte laufen weiter. Steht der Mac, warne ich nach 15 Minuten.' },
  { id: 'bestellung-raus', datum: '2026-12-08', text: 'Meldet ein Versand „nicht sicher bestätigt“: im Postfach unter Gesendet nachsehen, dann „B3 raus“ – ich vermerke ihn als bestellt, ohne neu zu senden.' },
  { id: 'abhaken', datum: '2026-12-08', text: 'Abhaken im Control Center: „#1285 bestellt“, „#1285 ist da“, „#1285 Kunde informiert“ oder „#1285 abhaken“ – auch frei („Ware von Müller ist da“). Ich melde, ob es geklappt hat.' },
  { id: 'mails-senden', datum: '2026-12-08', text: 'Mails: „Antworte Müller, dass die Ware Freitag kommt“ – ich zeige dir die Mail, „Senden“ oder „M3 ja“ schickt sie ab. Ohne dein Ja geht nichts raus.' },
  { id: 'privat-blumen', datum: '2026-12-08', text: 'Privat: „Merk dir privat: …“, „Hochzeitstag 12.06.“, „Florist: Name name@…“. Ich erinnere 5 Tage vorher, „Blumen Freitag 17 Uhr“ bereitet die Vorbestellung vor. Bleibt nur bei mir.' },
  { id: 'warten-auf', datum: '2026-12-08', text: 'Warten auf Antwort: Nach einer Mail „M3 warten“ – kommt in 3 Werktagen nichts, sage ich Bescheid. „Warten“ zeigt alles, „M3 angekommen“ beendet.' },
  { id: 'montage-check', datum: '2026-12-08', text: 'Montage-Check: Steht heute oder in den nächsten 2 Werktagen ein Kundentermin an und fehlt noch Ware, steht das oben im Bericht um 8 Uhr. Sonst kommt nichts.' },
  { id: 'wochenende', datum: '2026-12-08', text: 'Was Schönes planen: Donnerstags zwei Ideen fürs Wochenende passend zum Wetter, mit Text für deine Frau. „Wochenende“ jederzeit, „Diesmal Sofa“ setzt aus.' },
  { id: 'gedaechtnis-kurz-ja', datum: '2026-12-09', text: 'Ich merke mir jetzt das Gespräch: „prüf nochmal“, „und?“ oder „zeig mir das jetzt“ verstehe ich ohne Nummer. Auf eine Vorschau reicht „ja“, „sende du es“ oder „bestell“.' },
  { id: 'uebersichten-sofort', datum: '2026-12-09', text: 'Sofort ohne Warten: „Was ist offen?“, „Was haben wir noch bestellt bei …?“, „Neue Bestellungen“, „Bestellvorschläge“, „Termine“.' },
  { id: 'entwurf-zeigen', datum: '2026-12-09', text: '„Zeig den Entwurf für 1292“ oder „Zeig mir B9“ zeigt die Bestellmail sofort; danach reicht „ja“ oder „bestell“.' },
  { id: 'nachliefern', datum: '2026-12-09', text: 'Fehlt zu einer Bestellung noch der Bestellvorschlag, vertröste ich nicht mehr: Ich melde mich von selbst, sobald er da ist.' },
  { id: 'erinnerung-wiederkehrend', datum: '2026-12-10', text: 'Wiederkehrende Erinnerungen: „Erinnere mich jeden Montag um 9: Semi fragen“ (auch „täglich“, „werktags“, „alle 2 Wochen Freitag“, „jeden Monat am 1.“). Kommt immer wieder, bis „Notiz 3 erledigt“.' },
  { id: 'weiterleiten-laden', datum: '2026-12-10', text: 'Weiterleiten: „Leite die Anfrage von Müller an den Laden weiter“ – ich zeige Absender, Betreff und Anhänge; „M3 ja“ schickt sie den Kollegen. Nur dorthin, jede Mail nur einmal.' },
  { id: 'weniger-nachrichten', datum: '2026-12-16', text: 'Weniger Nachrichten: Bericht um 8 Uhr, um 14 Uhr nur bei Neuem. Vom Posteingang höchstens 5 wichtige Punkte, „Liste“ zeigt alles. Reine Infos kommen ohne Ton.' },
]);

export const HILFE = `Das kann ich (Beispiele zum Sagen oder Tippen):

Posteingang – „Liste“ zeigt alles; antworten: „1 ja, 2 nein, 3 später, 4 Spam“, „Ablegen passt, aber 14 behalten“, oder die Knöpfe.
Fotos und PDFs – Beleg schicken, ich ordne zu und lege ab.
Fragen – „#1268?“ und „Kundennummer bei Lieferant X?“ sofort; sonst frei, z. B. „Hat Kunde Müller bezahlt?“
Übersicht sofort – „Was ist offen?“, „Was haben wir noch bestellt bei …?“, „Neue Bestellungen“, „Bestellvorschläge“, „Termine“, „Offene Muster“
Kurz – auf eine Vorschau reicht „ja“, „sende du es“ oder „bestell“; „nein“ verwirft eine Mail
Notizen – „Notiz: …“, „Aufgabe: …“, „Erinnere mich morgen um 9: …“, „Notizen“, „Laden: …“
Wiederkehrend – „Erinnere mich jeden Montag um 9: …“, „täglich um 8“, „werktags“, „alle 2 Wochen Freitag“, „jeden Monat am 1.“; Ende mit „Notiz 3 erledigt“
Bestellen – „B3 ja“, „B3 mail“, „B3 selbst“, „B3 später“, nach unklarem Versand „B3 raus“
Versand – „V3 GLS 12345678901“, „V3 abgeholt“
Abhaken – „#1285 bestellt“, „#1285 ist da“, „#1285 Kunde informiert“, „#1285 abhaken“
Mails – „Antworte Müller, …“, „Schreib dem Kunden von #1285, …“; senden mit Knopf oder „M3 ja“, „M3 nein“
Weiterleiten – „Leite die Mail von Müller an den Laden weiter“; senden mit Knopf oder „M3 ja“ (nur an den Laden)
Warten – „M3 warten“ (ich melde mich, wenn keine Antwort kommt), „Warten“, „M3 angekommen“
Privat – „Merk dir privat: …“, „Privat“, „Ideen für …?“, „Hochzeitstag 12.06.“, „Florist: Name name@…“, „Blumenwunsch: …“, „Blumen Freitag 17 Uhr“
Wochenende – „Wochenende“, „Andere Idee“, „Diesmal Sofa“, „Ausflugsidee: … (drinnen)“, „Ausflugsideen“
Postfach – „Leg die AB von X ab“, „Posteingang aufräumen“, Filter: „F3 ja“, „Filter“
Kontoauszug – Commerzbank-CSV schicken.

„Was ist neu?“ zeigt die letzten Neuerungen.`;

export const gemeldetPfad = privat => path.join(sekretaerDir(privat), 'neuerungen-gemeldet.json');

/** Fester Befehl? @returns 'hilfe' | 'neu' | null */
export function erkenneBefehl(text) {
  const t = String(text ?? '').toLowerCase().replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(hilfe|help|\/help|\/start|was kannst du( alles)?|was kannst du so|wie geht das)$/.test(t)) return 'hilfe';
  if (/^(was ist neu|was gibt es neues|was gibts neues|neuerungen|\/neu)$/.test(t)) return 'neu';
  return null;
}

function fmtDatum(iso) { const [j, m, d] = iso.split('-'); return `${d}.${m}.`; }

export function letzteNeuerungen(anzahl = 10) {
  const n = NEUERUNGEN.slice(-anzahl).reverse();
  return `Neu beim Sekretär:\n\n${n.map(e => `${fmtDatum(e.datum)} ${e.text}`).join('\n\n')}`;
}

export function antwortAufBefehl(befehl) {
  return befehl === 'neu' ? letzteNeuerungen() : HILFE;
}

/**
 * Takt: noch nicht gemeldete Neuerungen in einer Nachricht melden (8-20 Uhr). Gemerkt wird erst nach dem Senden.
 * @returns {{ gemeldet: number }}
 */
export async function neuerungenTakt({ privat, jetzt = new Date(), senden }) {
  const h = jetzt.getHours();
  if (h < 8 || h >= 20) return { gemeldet: 0 };
  // Nur in der echten Einrichtung (Bot-Zugang liegt als Datei vor), nie in Proben mit untergeschobenem Zugang.
  if (!fs.existsSync(telegramPfad(privat))) return { gemeldet: 0 };
  let schon;
  try { schon = new Set(JSON.parse(fs.readFileSync(gemeldetPfad(privat), 'utf8')).ids || []); } catch { schon = new Set(); }
  const neu = NEUERUNGEN.filter(e => !schon.has(e.id));
  if (!neu.length) return { gemeldet: 0 };
  const text = neu.length === 1
    ? `Neu beim Sekretär: ${neu[0].text}`
    : `Neu beim Sekretär (${neu.length}):\n\n${neu.map(e => `• ${e.text}`).join('\n\n')}\n\n„Was kannst du?“ zeigt jederzeit alles.`;
  await senden(text);
  const datei = gemeldetPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const temp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify({ ids: [...schon, ...neu.map(e => e.id)], zeit: jetzt.toISOString() })}\n`, { mode: 0o600 });
  fs.renameSync(temp, datei);
  return { gemeldet: neu.length };
}
