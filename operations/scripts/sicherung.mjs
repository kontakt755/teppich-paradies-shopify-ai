#!/usr/bin/env node
/**
 * Taegliche Sicherung der lokalen Betriebsdaten unter $TP_PRIVAT_DIR.
 *
 *   npm run daten:sichern
 *   npm run daten:sichern -- --ziel /pfad/zu/sicherungen
 *   npm run daten:sichern -- --aufbewahren 14
 *   npm run daten:sichern -- --kopie /Volumes/<Platte>/teppich-paradies-sicherungen
 *
 * --kopie (oder TP_SICHERUNG_KOPIE) legt jedes fertige Tagesarchiv zusaetzlich in einen
 * zweiten Ordner, z. B. auf einer externen, verschluesselten Platte. Der Ordner muss schon
 * existieren: ist die Platte nicht angesteckt, entsteht sonst unter /Volumes ein
 * gleichnamiger Ordner auf der internen Platte - eine Kopie, die keine ist. Scheitert die
 * Kopie, bleibt das Tagesarchiv gueltig; der Lauf endet mit Exit 1 und vermerkt den Fehler
 * in sicherungsstand.json (`kopie`). Das Skript verschluesselt nicht selbst.
 * Wiederherstellen: operations/README.md, Abschnitt "Wiederherstellen nach einem Ausfall".
 *
 * Zusaetzlich geht je ein vollstaendiges `git bundle --all` der Auftrags-App und des
 * Gedaechtnis-Vaults mit ins Archiv (repoBundles). Fehlt ein Repository oder scheitert sein
 * Bundle, warnt der Lauf und sichert alles Uebrige; Uncommittetes steckt nie im Bundle.
 *
 * Der Auftragsstatus (operations/lib/auftragsstatus.mjs, "wer hat was
 * bestellt") existiert NUR lokal unter $TP_PRIVAT_DIR/auftragsstatus.json -
 * ohne Sicherung ist er bei einem Festplattenschaden unwiederbringlich weg.
 * Dieses Skript sichert ihn zusammen mit den uebrigen Betriebsdaten
 * (Lexikon, Bestelluebersicht, Kennzahlen, Einkauf-Exporte) taeglich in ein
 * Archiv unter $TP_PRIVAT_DIR/sicherungen/<datum>.tar.gz und loescht
 * Sicherungen, die aelter als die Aufbewahrungsfrist (Standard 30 Tage) sind.
 *
 * Gesichert werden ausschliesslich Dateien/Ordner, die tatsaechlich
 * existieren - eine fehlende Quelle ist kein Fehler, nur eine ausgelassene
 * Position (gleiche Haltung wie operations/scripts/aktualisieren.mjs).
 * Das Sicherungsverzeichnis selbst wird nie mitgesichert (keine Sicherung
 * der Sicherung).
 *
 * Taeglich automatisch: siehe operations/README.md, Abschnitt "Sicherung",
 * bzw. den launchd-Dienst, den operations/scripts/dienste-einrichten.sh
 * einrichtet.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gedaechtnisOrdner, ohneGitUmgebung } from '../lib/betriebszustand.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const STANDARD_PRIVAT_DIR = path.join(os.homedir(), 'teppich-paradies-analyse');
export const STANDARD_AUFBEWAHRUNG_TAGE = 30;

/** Relative Pfade unter $TP_PRIVAT_DIR, die die Sicherung umfasst. */
export const SICHERUNGSPFADE = Object.freeze([
  'auftragsstatus.json',
  // Preisverlauf (operations/scripts/preisverlauf.mjs): Beleg fuer den 30-Tage-Tiefstpreis - die Vergangenheit
  // laesst sich nicht neu erheben, jeder verlorene Tag verschiebt den Beleg um einen Tag.
  'preisverlauf/verlauf.json',
  // Kennzahlen (operations/scripts/betriebskennzahlen.mjs): taegliche Zeilen, die Vergangenheit laesst sich nicht neu messen.
  'betriebskennzahlen/verlauf.json',
  // Was der Kettel-WhatsApp-Dienst schon gesendet hat - ohne sie gingen Nachrichten fuer kommende Abholtage doppelt raus.
  'whatsapp/gesendet.json',
  // Welche Bestellung schon an die Vertretung nachgesendet wurde - ohne sie ginge sie ein zweites Mal raus.
  'abwesenheit/journal.json',
  // Dolmetscher: offene Auftraege an den Abholer - ohne sie geht seine Antwort an niemanden.
  'whatsapp/dolmetscher.json',
  'whatsapp/antworten-wissen.md',
  // Echter Hersteller je Produkt (Recherche 04.12.2026) - nur mit Aufwand neu zu belegen.
  'hersteller/zuordnung.json',
  // Gleiches Produkt beim Hersteller mit Kennwerten aus dem Datenblatt (Recherche 08.12.2026).
  'hersteller/vergleiche.json',
  'kettelversand.json',
  // Dachmarke: Liste echter Fremdmarken und EAN-Sicherungen (Rueckweg beim Entfernen).
  'marke',
  'auftragsverlauf.json',
  'musterherkunft.json',
  // Erkannte Aenderungen an Bekanntmachungen (Suchlauf): Verlauf, nicht wiederherstellbar.
  'ausschreibungen/nachtraege.json',
  'ausschreibungen/bietermappe/eckdaten.json',
  // Privates Notizbuch und Laden-Notizen des Sekretaer-Bots (notizbuch.mjs): nur hier, nicht wiederherstellbar.
  'sekretaer/notizen/notizbuch.json', 'sekretaer/laden.json',
  // Ladenpost: Notizen und Staende je Kunde, Sendekennungen gegen Doppelversand, Versand je Empfaenger
  // (Rueckfrage vor dem Senden), Signatur, wer nicht im Laden ist - nur hier.
  'ladenpost-vorgaenge.json', 'ladenpost-gesendet.json', 'ladenpost-versand.json', 'ladenpost-signatur.txt', 'ladenpost-bausteine.json', 'ladenpost-abwesend.json',
  // ... wann die Uebersicht zuletzt offene Mails gemerkt hat (ohne sie faellt eine lange Luecke nicht auf) und der Schalter
  // der KI-Vorschlaege. Fehlten bis 24.12.2026, weil der Ablagen-Test `dir()` und Dateinamen als Konstante nicht erkannte.
  'ladenpost-uebersicht.json', 'ladenpost-ki.json',
  // Laden-Ansicht (operations/lib/laden.mjs): Personen, wer was uebernommen hat, von Hand angelegte To-dos und
  // "telefonisch erledigt" - nur hier. Fehlten bis 23.12.2026, weil der Ablagen-Test `privat(dir)` nicht erkannte.
  'laden-personen.json', 'laden-zustaendig.json', 'laden-aufgaben.json', 'laden-telefonisch.json',
  // Laufzettel je Auftrag (operations/lib/laufzettel.mjs): welche Kalender-Auftraege schon einen Zettel haben.
  'laufzettel/register.json', 'laufzettel/einstellungen.json',
  // Welche Bestellung schon ins GEL-Portal ging (gel-portal.mjs): ohne sie wuerde jede Sendung ein zweites Mal importiert.
  'sekretaer/gel-portal.json', 'sekretaer/gel-portal-konfig.json',
  // Sendungswaechter: was schon gemeldet ist (sonst ginge nach einer Wiederherstellung alles noch einmal raus).
  'sekretaer/sendungswaechter.json',
  // Empfaenger des Technik-Alarms (technik-alarm.mjs): eine Zeile, aber eine Entscheidung.
  'sekretaer/technik-alarm.json',
  // Angehaltene Fluffy-Auftraege mit Aussenwirkung (w-605): ohne sie gingen wartende Bestaetigungen verloren.
  'fluffy/bestaetigen.json',
  // Journal der ausgefuehrten Fluffy-Auftraege (Repository tp-fluffy, scripts/ausfuehren.mjs): "jede ID hoechstens
  // einmal" haengt nur an dieser Datei. Dazu das Protokoll der Postfach-Werkzeuge (tp-postfach-mcp): wer welche Mail
  // entworfen, archiviert oder verschoben hat. Beide liegen ausserhalb dieses Repositorys, der Ablagen-Test sieht sie nicht.
  'fluffy/auftraege.jsonl', 'postfach-journal.jsonl',
  // Gemeinsame Packhaken und manuell abgehakte Bestellungen gibt es nur lokal.
  'muster-packen.json', 'muster-grossbrief.json',
  // Freigabe und letzter Stand des Shop-Hinweises "Muster sofort lieferbar" (operations/lib/muster-sofort.mjs).
  'muster-sofort-shop.json',
  // WhatsApp-Nummer auf dem Begleitblatt (domains/shopify/muster-begleitblatt): nur hier, nie im Repository.
  'muster-begleitblatt/einstellungen.json',
  'bestellmarken.json',
  // "Angefragt - noch nicht bestellen" je Bestellung (operations/lib/bestell-warten.mjs).
  'bestell-warten.json',
  // "Lieferzeit angefragt" an Waren-Bestellungen (operations/lib/lieferzeitanfragen.mjs).
  'lieferzeitanfragen.json',
  // Musterlager: welche Muster wir selbst da haben (operations/lib/musterlager.mjs).
  'musterlager.json',
  // Lagerliste je Tag, dauerhaft (lagerTagAblegen, Issue 3220) - auch die Tagesarchive tragen sie mit.
  'musterlager-tage',
  // Gemeinsam vorgemerkte Musteretiketten samt Druckauftraegen.
  'muster-druckliste.json',
  // Mustersperre: im Shop gesperrte Muster samt Stand vor der Sperre (operations/lib/mustersperre.mjs).
  'mustersperre.json',
  // Muster-Absagen: welche Lieferanten-Mails schon ausgewertet sind (operations/lib/muster-absagen.mjs).
  'muster-absagen.json',
  'adresspruefung.json',
  // Muster-Absage, Entwurf gesendet: was der Dashboard-Dienst in der Packstation gebucht hat (operations/lib/muster-entwurf.mjs).
  'muster-entwurf-packstation.json',
  // Private App-/Projektadressen des Arbeitsplatzes.
  'prozesslinks.json',
  'lexikon',
  // Interne Kostenanalysen, seit 09.12.2026 nicht mehr im oeffentlichen Repository (w-605).
  'analyse-intern',
  'bestelluebersicht',
  'kennzahlen',
  'einkauf-dryrun',
  'einkauf-klaerung',
  'einkauf-hersteller',
  'einkauf-kollektion',
  'aktualisierung.json',
  // Service-Anfragen (Kunden > Service-Anfragen): gibt es nur hier.
  'serviceanfragen.json',
  // ... und welche Formular-Mails der Postfach-Abgleich schon geprueft hat.
  'serviceanfragen-postfach.json',
  // Rechnungs-Archiv (belege:monat): die Originale muessen digital bleiben, gedruckt wird nur eine Kopie.
  'belege-archiv',
  // Sammelueberweisungen (zahlung:sammeldatei): vorgemerkt.json verhindert doppelte Zahlungen,
  // dazu Konfiguration, Sammeldateien und Prueflisten.
  'zahlungen',
  // Lieferantenbelege aus dem Postfach (AB, Lieferschein, Storno) samt Zuordnung und Haken.
  'lieferbelege',
  // Auslauf-Pruefung Lieferant I: die 30-Tage-Fristen stehen nur hier (operations/lib/auslauf-bestand.mjs).
  'lieferant-i/auslauf-verlauf.json',
  // "Fehler melden": Meldungen der Mitarbeiter und ihr Stand in der Werkbank.
  'fehlermeldungen.json',
  'fehlermeldungen-abgleich.json',
  // ... und die Warteschlange noch nicht in die Werkbank uebertragener Meldungen (operations/lib/fehler-warteschlange.mjs).
  'fehlermeldungen-warteschlange.json',
  'fehlermeldungen',
  // Social-Media-Modul: taeglicher, in sich stimmiger Abzug der Datenbank
  // (social/lib/ablauf.mjs, sichereDatenbank) und die Upload-Zugaenge. Die
  // Fotos selbst (social/medien) sind zu gross fuer das Tagesarchiv.
  'social/sicherung.db',
  'social/upload-zugaenge.json',
  // ... wie weit die WhatsApp-Gruppe schon eingelesen ist (sonst kommt alles doppelt) und
  // Schrift und Logo fuer die Reels (social/lib/produkt-reel.mjs, zusammen unter 1 MB).
  'social/whatsapp-stand.json',
  'social/werkzeug',
  // Highlights: die Bereichszahlen traegt die Redaktion von Hand ein, dazu die schon einsortierten
  // Storys (social/lib/highlights.mjs) - beides steht nicht in der Datenbank.
  'social/highlights.json',
  // Muster-Nachfassen (operations/lib/nachfass-versand.mjs): wer schon angeschrieben wurde und
  // wer nie wieder angeschrieben werden darf - ohne beides gingen nach einer Wiederherstellung
  // doppelte oder unerwuenschte Kundenmails raus. Dazu die Textvorlage. postfach.json
  // (Zugangsdaten) bleibt draussen, siehe NICHT_GESICHERT.
  'nachfassen/versand.json',
  'nachfassen/stoppliste.json',
  'nachfassen/hinweise.json',
  // Terminmails per Klick (Liefertermin laut Auftragsbestaetigung): ohne das Protokoll ginge derselbe
  // Termin nach einer Wiederherstellung ein zweites Mal an den Kunden.
  'nachfassen/liefertermin-versand.json',
  'muster-nachfassen-texte.md',
  // Musterautomatik: Freigabe, Versandprotokoll der Bestellmails an Lieferanten, Laufstand.
  'muster-bestellung',
  // Aenderungsprotokoll des Control Centers: wer hat wann was getan.
  'protokoll.jsonl',
  // Auslauf-Pruefung: letzter Stand samt der beim Lieferanten neu gesehenen Artikel.
  'auslauf/status.json',
  // Ratgeber-Abgleich: Rollback-Dateien - der einzige Abzug des ueberschriebenen Artikelstands im Shop.
  'ratgeber-abgleich',
  // Monatslauf Google-Bewertung: ohne Stand bliebe ein ausgefallener Dienst nach einer Wiederherstellung unbemerkt.
  'google-bewertung/status.json',
  // Google-Bewertungen beantworten (w-461): Protokoll jeder geposteten Antwort, offene Entwuerfe, Stand, Namensliste.
  'google-antworten/protokoll.jsonl',
  'google-antworten/entwuerfe.json',
  'google-antworten/status.json',
  'google-antworten/namen.json',
  // Betriebsaufgaben (Aufgaben & Organisation), Rueckrufe und Fallmarken gibt es nur hier.
  'organisation',
  'rueckrufe.json',
  'lexware-angebote', // Nachfass-Stand (w-351); offen.json holt die Routine neu
  'muster-anrufe.json',
  'fallmarken.json',
  // Lieferanten-Stammdaten (Bestellweg, Ansprechperson, Kundennummer), die Basisadresse von
  // Lieferant A und die privaten Versandtarife - von Hand gepflegt, nirgends sonst.
  'lieferanten/stammdaten.json',
  // Von Hand gepflegte Namenslisten und Ausnahmen (scripts/vertraulich-guard.mjs, masstepich:guard): nur hier.
  'lieferanten/weitere-namen.json', 'vertraulich-guard.json', 'kettelservice/masstepich-konfig.json',
  // Lagerware-Regeln (#1995, operations/lib/lagerware.mjs): von Hand gepflegt, nur hier - fehlt die Datei,
  // geht Ware aus der eigenen Rolle wieder als Bestellung an den Lieferanten.
  'lieferanten/lagerware.json',
  // Fragen von Claude unter "Entscheidungen" samt Antworten (operations/lib/werkbank-fragen.mjs): nur hier.
  'werkbank-fragen.json',
  // Rot-Verlauf der Heute-Ansicht ("seit N Tagen rot", operations/lib/rotstand.mjs): Vergangenheit nicht neu messbar.
  'heute-rotstand.json',
  // Rechnungspruefer (operations/lib/rechnungspruefung.mjs): einstellungen.json mit der von Hand gepflegten
  // Zuordnung der Warenlieferanten und der Freigabe fuer verkauf@, ergebnisse.json mit dem Meldestand.
  'rechnungspruefung',
  // Von Hand gepflegte Zusatz-Domains fuer `postfach:zustellung -- --lieferanten` (optional).
  'lieferanten-domains.json',
  'lieferantendaten/lieferant-a.env',
  'versandkosten/tarife.json',
  'versandkosten/portale.json',
  'versandkosten/sendungswaechter.json',
  // Bildrechte: die von Hand gepflegten Spalten (Quelle, Lizenz, Freigabe) gibt es nur hier.
  'bildrechte/bildrechte.csv',
  // Neue Auftraege (Genossenschaften): Stand je Firma, Richtpreise, Referenzen.
  'akquise',
  // Hausverwaltungen (w-154): Ansprechpartner, Objekte, Angebote - von Hand gepflegt, nur hier.
  'hausverwaltungen',
  // Stoerungsverlauf der Shop-Wache (Beginn, Ende, Seiten).
  'shopwache/verlauf.jsonl',
  'shopwache/warenkorb-verlauf.jsonl',
  // SEO-Monitor: Ruhezeiten und Ausschlussliste von Hand gepflegt; Monatsdateien loescht Google nach 16 Monaten.
  'seo-monitor/ruhezeiten.json',
  'seo-monitor/rankingchancen-ausschluss.csv',
  'seo-monitor/monate',
  // Abzug der Mac-Dienste (~/Library/LaunchAgents/net.teppich-paradies.*.plist), den jeder Lauf
  // vor dem Archivieren auffrischt (dienstPlistsAbziehen). Vier davon gibt es ohne Vorlage im
  // Repository (Dashboard, Shop-Wache, Aufgabenwaechter, Lieferantenseiten).
  'dienste',
  // git-Bundles der Auftrags-App und des Gedaechtnis-Vaults, die jeder Lauf vor dem Archivieren
  // neu schreibt (repoBundles).
  'repo-bundles',
  // Alte Bestellexporte (operations/lib/altexporte.mjs): der einzige Beleg, was wann endgueltig geloescht wurde.
  'altexporte-protokoll.jsonl',
  // KI-Lernen am Abend: Abrufskript, Kanalliste, Merkstand und Protokoll (ohne die Transkripte) - von Hand gepflegt, nur hier;
  // die Vorpruefung der Aufgabe (operations/lib/ki-lernen-vorpruefung.mjs) ruft abruf.sh auf. Ohne gesehen.txt kaeme alles doppelt.
  'ki-lernen/abruf.sh',
  'ki-lernen/kanaele.txt',
  'ki-lernen/gesehen.txt',
  'ki-lernen/protokoll.md',
]);

/** Ordner unter $TP_PRIVAT_DIR fuer den Abzug der Mac-Dienste. */
export const DIENSTE_ORDNER = 'dienste';

/** Ordner unter $TP_PRIVAT_DIR fuer die git-Bundles. */
export const REPO_ORDNER = 'repo-bundles';

/** Repositorys, die es ausser diesem Repository auf dem Mac gibt. */
export function standardRepos(home = os.homedir(), env = process.env) {
  return [
    { name: 'auftrags-app', titel: 'Auftrags-App', pfad: path.join(home, 'Developer', 'tp-auftrags-app') },
    { name: 'gedaechtnis', titel: 'Gedaechtnis-Vault', pfad: gedaechtnisOrdner(home, env) },
  ];
}

/**
 * Lokale Ablagen unter $TP_PRIVAT_DIR, die bewusst NICHT ins Tagesarchiv gehoeren - mit Grund.
 * Jede Ablage, die der Code anlegt, steht entweder in SICHERUNGSPFADE oder hier;
 * operations/tests/sicherung.test.mjs sucht im Code nach neuen und schlaegt fehl, solange eine
 * in keiner der beiden Listen steht. Zugaenge werden nach einem Ausfall neu angelegt
 * (operations/README.md, "Wiederherstellen nach einem Ausfall").
 */
export const NICHT_GESICHERT = Object.freeze({
  'sync-lauf.json': 'Merker "Sync-Lauf laeuft" (operations/lib/sync-lauf.mjs) - fluechtig, entsteht je Lauf neu',
  'stand-datei/dienst-zustand.json': 'Entprellung der Stand-Datei (Fehllaeufe je Dienst) - der naechste Lauf baut sie neu auf',
  'sekretaer/technik-alarm-zustand.json': 'Merker des Technik-Alarms (laufende Stoerungen, gemeldet) - schlimmstenfalls kommt ein Alarm doppelt',
  'eingang.json': 'Mails fuer einen Lauf der Antwort-Entwuerfe (Kundendaten) - wird nach dem Lauf geloescht, die Mails bleiben im Postfach',
  'entscheidungen.json': 'Antwort der KI auf eingang.json im Arbeitsordner desselben Laufs (entwuerfe-lokal.mjs) - danach wertlos',
  gel: 'CSV-Dateien fuer den GEL-Import (gel-portal.mjs) - aus den Bestellungen jederzeit neu erzeugbar',
  'chat-waechter': 'Merkzettel des Chat-Waechters (letzter Lauf, wartende Chats) - der naechste Lauf baut ihn neu auf',
  musterkunden: 'woechentliche Liste aus Shopify (Personendaten), jederzeit neu erzeugbar',
  'nachfassen/postfach.json': 'Zugang zum Firmenpostfach - neu anlegen',
  'whatsapp/dolmetscher-protokoll.jsonl': 'nur Beleg des Dolmetschers mit Nachrichtentexten - fuer den Betrieb nicht noetig',
  'whatsapp/antworten.json': 'Kundennachrichten der letzten 14 Tage als Kontext fuer Antwortvorschlaege - das Original steht in WhatsApp, baut sich von selbst neu auf',
  'whatsapp/dolmetscher-postausgang.jsonl': 'Warteschlange: eine Nachricht gilt nur 15 Minuten, danach geht sie nie mehr raus - nichts zu sichern',
  'whatsapp/zugang.json': 'Token des WhatsApp-Systemnutzers bei Meta - im Business-Manager neu erzeugen (Systemnutzer, Token generieren)',
  'zugaenge/status.json': 'Stand des Zugangs-Waechters - der naechste Lauf schreibt ihn neu',
  'google-antworten/zugang.json': 'Zugang zur Business Profile API - neu anmelden (npm run -s google-antworten -- --anmelden)',
  'sperren/storefront.lock': 'Sperre gegen gleichzeitige Storefront-Abrufe (bot-sperre.mjs) - fluechtig, entsteht je Lauf neu',
  'ads-beobachtung/status.json': 'Tagesergebnis der Google-Ads-Beobachtung (ads-status.mjs) - der naechste Lauf schreibt es neu',
  'google-antworten/lauf.lock': 'Sperre gegen Doppelstart - entsteht je Lauf neu',
  sekretaer: 'Telegram-Zugang des Sekretaer-Berichts (neu anlegen, Bot bei BotFather) sowie Zustand und Ersatzberichte - entstehen mit dem naechsten Lauf neu',
  fahrten: 'GPS-Fahrten, auf Mitarbeiter beziehbar: nach 90 Tagen geloescht, im Archiv lebten sie laenger - im Portal 365 Tage abrufbar',
  'mail-entwuerfe': 'Durchgangsordner fuer Entwurfsauftraege - die Entwuerfe liegen in Gmail, vorlagen/ sind Kopien leerer Formulare',
  'laden-postfach.json': 'Zugang zum Laden-Postfach - neu anlegen',
  'laden-mails.json': 'Zwischenspeicher der Laden-Mails - wird beim naechsten Abruf neu aufgebaut',
  'laufzettel/dropbox.json': 'Dropbox-Zugang des Laufzettels - neu anlegen (npm run laufzettel -- dropbox-start)',
  'laufzettel/lexware.json': 'Lexware-Schluessel des Laufzettels - neu anlegen',
  'laufzettel/pdf': 'erzeugte Zettel - liegen zusaetzlich in der Dropbox und entstehen aus dem Register neu',
  'ek-liste': 'Abgeleitete EK-Tabelle (58 MB, von Hand angestossen), nur gelesen fuer die Warnung im Bestelldialog - fehlt sie, steht dort "Rohertrag unbekannt"',
  'benutzer.json': 'Zugaenge zum Control Center - neu anlegen (npm run benutzer)',
  'dashboard-passwort.txt': 'Notpasswort des Control Centers - neu anlegen',
  'dashboard-sitzungen.json': 'Anmeldungen - entstehen neu',
  'geraete-abgemeldet.json': 'Zeitpunkt von "Alle anderen Geraete abmelden" - nach einer Wiederherstellung meldet sich ohnehin jedes Geraet neu an',
  'social/zugang.env': 'Meta-Zugang und Upload-Adresse - neu anlegen (social/META-EINRICHTUNG.md)',
  'social/upload-links.json': 'Upload-Links im Klartext - nach Ausfall neue Links anlegen',
  'social/zentrale-sitzungen.json': 'Anmeldungen der Social-Zentrale - entstehen neu',
  'social/upload-tageszaehler.json': 'Uploadmenge des laufenden Tages',
  'social/social.db': 'laufende Datenbank; gesichert wird ihr stimmiger Abzug social/sicherung.db',
  'social/medien': 'Fotos und Videos - zu gross fuer das Tagesarchiv',
  'social/lernstand.json': 'wird aus der Datenbank neu berechnet',
  'social/lexware-preise.json': 'fuenf Preise aus Lexware fuer den Raumpreis - nach 35 Tagen ohnehin neu abzurufen (social/REDAKTION.md, 3e)',
  'social/highlights': 'Titelbilder der Highlights - entstehen neu (npm run social -- highlights)',
  'anreicherung': 'Plan- und Batchdateien der Anreicherung - jeder Lauf schreibt sie neu (npm run daten:anreichern)',
  'lieferant-i/bestand-status.json': 'Stand des letzten Bestandsabgleichs - der naechste Lauf schreibt ihn neu',
  'teppich-nach-mass-feed': 'erzeugter Zusatzfeed - entsteht neu (npm run feed:teppich-nach-mass)',
  'betrieb-nachziehen.lock': 'Sperre eines laufenden Nachziehens - darf nach einer Wiederherstellung nicht zurueckkommen',
  'angebote': 'Export aus Shopify (Sync-Dienst)',
  'bestand': 'Export aus Shopify (Sync-Dienst)',
  'erfuellung': 'Export aus Shopify (Sync-Dienst)',
  'kunden': 'Export aus Shopify (Sync-Dienst)',
  'warenkoerbe': 'Export aus Shopify (Sync-Dienst)',
  'verbrauch': 'Claude-Verbrauch - wird neu gerechnet',
  'shopwache/status.json': 'stuendlich neu (Shop-Wache)',
  'shopwache/warenkorb.json': 'taeglich neu (Warenkorb-Wache); der Verlauf liegt in warenkorb-verlauf.jsonl',
  'seo-monitor/zugang.json': 'Zugang zur Search Console - neu anmelden (npm run -s seo:monitor -- --anmelden)',
  'seo-monitor/export': 'Exporte der Search Console - dort jederzeit neu zu holen',
  'seo-monitor/abruf': 'Abruf der Search Console - der naechste Lauf holt ihn neu (npm run -s seo:monitor -- --abrufen)',
  'seo-monitor/suchvolumen.json': 'Kopie der Suchvolumen-Liste aus der Keyword-Recherche',
  'seo-monitor/auswertung.json': 'Ergebnis des SEO-Monitors - jeder Lauf rechnet es neu',
  'ausschreibungen/status.json': 'woechentlich neu; danach gelten alle Treffer einmal als neu',
  'ausschreibung-paket/status.json': 'Laufstand des Vorbereitungspakets - der naechste Suchlauf schreibt ihn neu',
  'produktpruefung/status.json': 'stuendlich neu (Datenstand-Dienst); danach gelten alle Befunde einmal als neu',
  'routinen': 'Laufstand der Mac-Dienste; Auftragstexte liegen in den App-Aufgaben',
  'betrieb-nachziehen.json': 'Stand des Nachziehens - entsteht neu',
  'sicherungsstand.json': 'Beleg der Sicherung selbst',
  'sicherung-ausser-haus.json': 'Beleg der Kopie in der Dropbox',
  '.ausser-haus-': 'Zwischendateien der Kopie ausser Haus - jeder Lauf raeumt sie weg',
  'sicherungen': 'die Sicherungen selbst',
  'altexporte-papierkorb': 'alte Bestellexporte auf dem Weg zur Loeschung - im Archiv lebten sie 30 Tage weiter',
  'linkpruefung-2026-11-11': 'Arbeitsordner der einmaligen, nur lesenden Linkpruefung (w-363, operations/scripts/linkpruefung.mjs) - kein Betriebsdatum',
});

export function parseArgs(argv, env = process.env) {
  const out = { privatDir: env.TP_PRIVAT_DIR || STANDARD_PRIVAT_DIR, ziel: null, kopie: env.TP_SICHERUNG_KOPIE || null, aufbewahrenTage: STANDARD_AUFBEWAHRUNG_TAGE, jetzt: new Date() };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--privat-dir') out.privatDir = argv[++i];
    else if (a === '--ziel') out.ziel = argv[++i];
    else if (a === '--kopie') out.kopie = argv[++i];
    else if (a === '--aufbewahren') {
      // 0, negativ oder Bruchteile wuerden auch das Archiv von heute loeschen.
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1) throw new Error('--aufbewahren braucht eine ganze Zahl >= 1');
      out.aufbewahrenTage = n;
    }
  }
  return out;
}

function datumSlug(datum) {
  return datum.toISOString().slice(0, 10); // YYYY-MM-DD
}

/**
 * Kopiert die Plists der Mac-Dienste nach $TP_PRIVAT_DIR/dienste/, damit sie mit ins Archiv gehen.
 * Nur net.teppich-paradies.*.plist; eine Plist, die einen Schluessel mit TOKEN, SECRET, PASSW
 * oder API_KEY im Namen traegt, bleibt draussen (Zugaenge gehoeren nicht ins Archiv).
 * Der Abzug zeigt nur die Dienste von heute: Kopien geloeschter, umbenannter oder inzwischen
 * ausgelassener Dienste raeumt jeder Lauf weg - sonst kaemen sie mit jedem neuen Archiv mit
 * und wuerden nach dem README wieder eingerichtet. Andere Dateien im Ordner bleiben.
 * Fehlt der Ordner (anderer Rechner, Tests), passiert nichts.
 */
export function dienstPlistsAbziehen(launchAgentsDir, privatDir) {
  const kopiert = [];
  const ausgelassen = [];
  if (!launchAgentsDir || !fs.existsSync(launchAgentsDir)) return { kopiert, ausgelassen };
  const ziel = path.join(privatDir, DIENSTE_ORDNER);
  const istDienst = name => /^net\.teppich-paradies\.[a-z0-9-]+\.plist$/.test(name);
  for (const name of fs.readdirSync(launchAgentsDir).sort()) {
    if (!istDienst(name)) continue;
    const inhalt = fs.readFileSync(path.join(launchAgentsDir, name));
    if (/<key>[^<]*(TOKEN|SECRET|PASSW|API_KEY)[^<]*<\/key>/i.test(inhalt.toString('latin1'))) { ausgelassen.push(name); continue; }
    fs.mkdirSync(ziel, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(ziel, name), inhalt, { mode: 0o600 });
    kopiert.push(name);
  }
  if (fs.existsSync(ziel)) {
    for (const name of fs.readdirSync(ziel)) {
      if (istDienst(name) && !kopiert.includes(name)) fs.rmSync(path.join(ziel, name), { force: true });
    }
    // Leerer Abzug: kein leerer Ordner im Archiv.
    if (fs.readdirSync(ziel).length === 0) fs.rmdirSync(ziel);
  }
  return { kopiert, ausgelassen };
}

/** Uncommittete Eintraege ueber alle Arbeitskopien eines Repositorys; null = nicht ermittelbar. */
function offeneAenderungen(lauf) {
  try {
    const kopien = lauf(['worktree', 'list', '--porcelain']).split('\n')
      .filter((z) => z.startsWith('worktree ')).map((z) => z.slice('worktree '.length)).filter((p) => fs.existsSync(p));
    // --no-optional-locks: status liest nur und schreibt auch den Index nicht neu.
    const je = kopien.map((p) => lauf(['--no-optional-locks', 'status', '--porcelain'], p).split('\n').filter(Boolean).length);
    return { offen: je.reduce((a, b) => a + b, 0), offenKopien: je.filter(Boolean).length };
  } catch { return { offen: null, offenKopien: null }; }
}

/**
 * Schreibt je Repository ein Bundle mit allen Branches und Tags nach
 * $TP_PRIVAT_DIR/repo-bundles/<name>.bundle und prueft es mit `git bundle verify`. Erst ein
 * geprueftes Bundle ersetzt das vorige. Wirft nie: fehlt das Repository oder scheitert git,
 * steht der Grund im Ergebnis und das letzte gute Bundle bleibt (`alterStand`) - sonst fiele
 * mit einem verlorenen Repository nach 30 Tagen auch seine letzte Sicherung heraus.
 * Das Repository selbst wird nur gelesen.
 */
export function repoBundles(repos, privatDir, { git = execFileSync } = {}) {
  const ordner = path.join(privatDir, REPO_ORDNER);
  const ergebnis = repos.map(({ name, titel, pfad }) => {
    const datei = path.join(ordner, `${name}.bundle`);
    const tmp = `${datei}.${process.pid}.tmp`;
    const lauf = (args, in_ = pfad) => String(git('git', ['-C', in_, ...args],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: ohneGitUmgebung(), timeout: 5 * 60_000, maxBuffer: 16 * 1024 * 1024 }) ?? '');
    try {
      // Ohne eigenes .git naehme git ein Repository weiter oben - das waere das falsche.
      if (!fs.existsSync(path.join(pfad, '.git'))) throw new Error(`Kein Repository unter ${pfad}`);
      fs.mkdirSync(ordner, { recursive: true, mode: 0o700 });
      lauf(['bundle', 'create', tmp, '--all']);
      fs.chmodSync(tmp, 0o600);
      lauf(['bundle', 'verify', tmp]);
      fs.renameSync(tmp, datei);
      return { name, titel, ok: true, bytes: fs.statSync(datei).size, ...offeneAenderungen(lauf) };
    } catch (err) {
      const alt = fs.statSync(datei, { throwIfNoEntry: false });
      return { name, titel, ok: false, fehler: String(err.stderr || err.message).trim().slice(0, 300), alterStand: alt ? alt.mtime.toISOString() : null };
    } finally {
      fs.rmSync(tmp, { force: true });
      fs.rmSync(`${tmp}.lock`, { force: true });
    }
  });
  // Nichts gebuendelt und nichts Altes da: kein leerer Ordner im Archiv.
  if (fs.existsSync(ordner) && fs.readdirSync(ordner).length === 0) fs.rmdirSync(ordner);
  return ergebnis;
}

/** Eine Zeile je Repository fuer das Protokoll der Sicherung. */
export function repoMeldung(r) {
  if (!r.ok) {
    const alt = r.alterStand ? `im Archiv liegt ein aelteres Bundle vom ${r.alterStand}` : 'im Archiv liegt keines';
    return `WARNUNG: Repository ${r.titel} nicht gesichert (${r.fehler}); ${alt}. Die uebrige Sicherung laeuft weiter.`;
  }
  const offen = r.offen === null ? '; uncommittete Aenderungen nicht ermittelbar'
    : r.offen > 0 ? `; ${r.offen} uncommittete Eintraege in ${r.offenKopien} Arbeitskopien sind nicht enthalten` : '';
  return `Repository ${r.titel}: Bundle geschrieben und geprueft (${(r.bytes / (1024 * 1024)).toFixed(2)} MB)${offen}`;
}

/** Welche der SICHERUNGSPFADE existieren tatsaechlich unter privatDir (Dateien und Ordner). */
export function vorhandeneQuellen(privatDir, pfade = SICHERUNGSPFADE) {
  return pfade.filter((rel) => fs.existsSync(path.join(privatDir, rel)));
}

/**
 * Erzeugt das Archiv <ziel>/<datum>.tar.gz mit allen vorhandenen Quellen.
 * Gibt { archiv, quellen, uebersprungen, bytes } zurueck. Wirft, wenn keine
 * einzige Quelle existiert (nichts zu sichern waere ein stiller Datenverlust,
 * kein normaler Zustand).
 */
export function sichern({ privatDir = STANDARD_PRIVAT_DIR, ziel = null, jetzt = new Date(), tar = execFileSync, launchAgentsDir = null, repos = [], git = execFileSync } = {}) {
  const zielDir = ziel || path.join(privatDir, 'sicherungen');
  fs.mkdirSync(zielDir, { recursive: true, mode: 0o700 });

  // Erst pruefen, ob unter privatDir ueberhaupt Betriebsdaten liegen - Abzug der Dienste und
  // Bundles allein duerfen einen falschen Ordner nicht zu einer "erfolgreichen" Sicherung machen.
  if (vorhandeneQuellen(privatDir).filter((p) => p !== DIENSTE_ORDNER && p !== REPO_ORDNER).length === 0) {
    throw new Error(`Keine Betriebsdaten unter ${privatDir} gefunden - nichts zu sichern (geprueft: ${SICHERUNGSPFADE.join(', ')}).`);
  }
  const dienste = dienstPlistsAbziehen(launchAgentsDir, privatDir);
  const bundles = repoBundles(repos, privatDir, { git });
  const quellen = vorhandeneQuellen(privatDir);
  const uebersprungen = SICHERUNGSPFADE.filter((p) => !quellen.includes(p));

  const archiv = path.join(zielDir, `${datumSlug(jetzt)}.tar.gz`);
  const tmp = `${archiv}.${process.pid}.tmp`;
  // -C privatDir: Pfade im Archiv sind relativ (auftragsstatus.json, lexikon/...),
  // nicht der volle absolute Pfad des Rechners.
  try {
    // Bereits vor tar privat anlegen: das Archiv kann Zugangsdaten enthalten.
    fs.closeSync(fs.openSync(tmp, 'wx', 0o600));
    tar('tar', ['-czf', tmp, '-C', privatDir, ...quellen]);
    const inhalt = String(tar('tar', ['-tzf', tmp], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
    const eintraege = inhalt.split('\n');
    const fehlt = quellen.filter(rel => !eintraege.some(e => e === rel || e.startsWith(`${rel}/`)));
    if (fehlt.length) throw new Error(`Sicherungsarchiv unvollstaendig: ${fehlt.join(', ')}`);
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, archiv);
  } finally {
    fs.rmSync(tmp, { force: true });
  }

  const bytes = fs.statSync(archiv).size;
  // Erst nach fertigem Archiv: die Oberflaeche zeigt einen belegten Erfolg, keinen Versuch.
  const stand = path.join(privatDir, 'sicherungsstand.json');
  const standTmp = `${stand}.${process.pid}.tmp`;
  fs.writeFileSync(standTmp, JSON.stringify({ letzterErfolg: jetzt.toISOString(), bytes, quellenAnzahl: quellen.length, ...(bundles.length ? { repos: bundles } : {}) }), { mode: 0o600 });
  fs.renameSync(standTmp, stand);
  let lagerTag = null;
  try { lagerTag = lagerTagAblegen({ privatDir, jetzt }); } catch { /* Messhilfe, darf die Sicherung nie kippen */ }
  return { archiv, quellen, uebersprungen, bytes, dienste, repos: bundles, lagerTag };
}

/**
 * Issue 3220 (Messung in 2071): Die Lagerliste je Tag dauerhaft ablegen, damit "Lagerfarbe am
 * Bestelltag" exakt statt als Naeherung auswertbar ist. Die Tagesarchive laufen nach 30 Tagen ab,
 * diese Kopien nicht (rund 220 KB je Tag, nur Lagerdaten, keine Kundendaten).
 * Ablage: $TP_PRIVAT_DIR/musterlager-tage/<datum>.json; je Tag eine Datei, ein zweiter Lauf am
 * selben Tag ueberschreibt sie. Fehlt musterlager.json, passiert nichts. Gibt den Pfad oder null.
 */
export function lagerTagAblegen({ privatDir = STANDARD_PRIVAT_DIR, jetzt = new Date() } = {}) {
  const quelle = path.join(privatDir, 'musterlager.json');
  if (!fs.existsSync(quelle)) return null;
  const dir = path.join(privatDir, 'musterlager-tage');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const ziel = path.join(dir, `${datumSlug(jetzt)}.json`);
  const tmp = `${ziel}.${process.pid}.tmp`;
  try {
    fs.copyFileSync(quelle, tmp);
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, ziel);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return ziel;
}

/**
 * Legt ein fertiges Archiv zusaetzlich in `kopieDir` (zweites Ziel, z. B. externe Platte).
 * Der Ordner muss existieren - er wird nie angelegt (siehe Kopf: nicht angesteckte Platte).
 * Schreibt erst eine temporaere Datei, prueft die Groesse und benennt dann um.
 * Gibt { ziel, bytes } zurueck oder wirft mit einer klaren Meldung.
 */
export function kopieAblegen(archiv, kopieDir) {
  const dir = path.resolve(kopieDir);
  let st;
  try { st = fs.statSync(dir); } catch { st = null; }
  if (!st?.isDirectory()) throw new Error(`Kopie-Ziel ${dir} nicht erreichbar - Platte angesteckt und Ordner angelegt?`);
  const ziel = path.join(dir, path.basename(archiv));
  if (path.resolve(ziel) === path.resolve(archiv)) throw new Error('Kopie-Ziel ist derselbe Ordner wie die Sicherung');
  const tmp = `${ziel}.${process.pid}.tmp`;
  try {
    fs.copyFileSync(archiv, tmp);
    fs.chmodSync(tmp, 0o600);
    const soll = fs.statSync(archiv).size;
    const ist = fs.statSync(tmp).size;
    if (ist !== soll) throw new Error(`Kopie unvollstaendig (${ist} von ${soll} Bytes)`);
    fs.renameSync(tmp, ziel);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return { ziel, bytes: fs.statSync(ziel).size };
}

/** Haelt das Ergebnis der Kopie im Erfolgsbeleg fest, ohne den Beleg der Sicherung selbst zu aendern. */
export function kopieVermerken(privatDir, vermerk) {
  const stand = path.join(privatDir, 'sicherungsstand.json');
  let roh = {};
  try { roh = JSON.parse(fs.readFileSync(stand, 'utf8')); } catch { return; }
  const tmp = `${stand}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...roh, kopie: vermerk }), { mode: 0o600 });
  fs.renameSync(tmp, stand);
}

/**
 * Haelt einen gescheiterten Lauf in sicherungsstand.json fest (`letzterFehler`), ohne den
 * letzten Erfolg zu aendern - die Oberflaeche zeigt so den Grund, nicht nur ein Alter
 * (Fehlersuche 28.10.2026: das Log hatte keine Uhrzeit, ein Fehlschlag stand nirgends).
 * Der naechste Erfolg schreibt den Stand neu, ohne diesen Vermerk.
 */
export function fehlerVermerken(privatDir, vermerk) {
  const stand = path.join(privatDir, 'sicherungsstand.json');
  let roh = {};
  try { roh = JSON.parse(fs.readFileSync(stand, 'utf8')); } catch (e) { if (e?.code !== 'ENOENT') return; }
  const tmp = `${stand}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify({ ...roh, letzterFehler: vermerk }), { mode: 0o600 });
    fs.renameSync(tmp, stand);
  } catch { fs.rmSync(tmp, { force: true }); /* volle Platte: das Log behaelt den Fehler */ }
}

/**
 * Loescht Sicherungsdateien <datum>.tar.gz, deren Datum aelter als aufbewahrenTage ist.
 * `behalten` (Dateiname des Archivs dieses Laufs) bleibt immer liegen, wie in sicherung-ausser-haus.mjs.
 */
export function alteSicherungenAufraeumen({ ziel, aufbewahrenTage = STANDARD_AUFBEWAHRUNG_TAGE, jetzt = new Date(), behalten = null }) {
  if (!fs.existsSync(ziel)) return { geloescht: [] };
  const grenze = new Date(jetzt.getTime() - aufbewahrenTage * 24 * 60 * 60 * 1000);
  const geloescht = [];
  for (const name of fs.readdirSync(ziel)) {
    const match = /^(\d{4}-\d{2}-\d{2})\.tar\.gz$/.exec(name);
    if (!match) continue; // fremde Dateien im Ordner unangetastet lassen
    if (name === behalten) continue;
    const datum = new Date(`${match[1]}T00:00:00.000Z`);
    if (Number.isNaN(datum.getTime())) continue;
    if (datum < grenze) {
      fs.unlinkSync(path.join(ziel, name));
      geloescht.push(name);
    }
  }
  return { geloescht };
}

async function main() {
  let argumente;
  try {
    argumente = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 2;
    return;
  }
  const { privatDir, ziel, kopie, aufbewahrenTage, jetzt } = argumente;
  const zielDir = ziel || path.join(privatDir, 'sicherungen');

  // Jede Zeile mit Uhrzeit: das launchd-Log sammelt alle Laeufe in einer Datei.
  const zeit = () => new Date().toISOString();
  console.log(`${zeit()} Sichere Betriebsdaten aus ${privatDir} nach ${zielDir} ...`);
  let ergebnis;
  try {
    ergebnis = sichern({ privatDir, ziel: zielDir, jetzt, launchAgentsDir: path.join(os.homedir(), 'Library', 'LaunchAgents'), repos: standardRepos() });
  } catch (err) {
    console.error(`${zeit()} Sicherung fehlgeschlagen: ${err.message}`);
    fehlerVermerken(privatDir, { am: jetzt.toISOString(), meldung: String(err.message).slice(0, 300) });
    process.exitCode = 1;
    return;
  }

  const mb = (ergebnis.bytes / (1024 * 1024)).toFixed(2);
  console.log(`${zeit()} Archiv geschrieben: ${ergebnis.archiv} (${mb} MB)`);
  console.log(`Enthalten: ${ergebnis.quellen.join(', ')}`);
  if (ergebnis.uebersprungen.length > 0) {
    console.log(`Uebersprungen (nicht vorhanden): ${ergebnis.uebersprungen.join(', ')}`);
  }
  if (ergebnis.dienste.ausgelassen.length > 0) {
    console.log(`Mac-Dienste mit Zugangsdaten nicht gesichert: ${ergebnis.dienste.ausgelassen.join(', ')}`);
  }
  for (const r of ergebnis.repos) (r.ok ? console.log : console.warn)(`${zeit()} ${repoMeldung(r)}`);

  const { geloescht } = alteSicherungenAufraeumen({ ziel: zielDir, aufbewahrenTage, jetzt, behalten: path.basename(ergebnis.archiv) });
  if (geloescht.length > 0) {
    console.log(`Alte Sicherungen geloescht (> ${aufbewahrenTage} Tage): ${geloescht.join(', ')}`);
  } else {
    console.log(`Keine Sicherungen aelter als ${aufbewahrenTage} Tage.`);
  }

  if (kopie) {
    try {
      const k = kopieAblegen(ergebnis.archiv, kopie);
      kopieVermerken(privatDir, { ziel: path.resolve(kopie), ok: true, am: jetzt.toISOString(), bytes: k.bytes });
      console.log(`Kopie geschrieben: ${k.ziel}`);
      const alt = alteSicherungenAufraeumen({ ziel: path.resolve(kopie), aufbewahrenTage, jetzt, behalten: path.basename(ergebnis.archiv) }).geloescht;
      if (alt.length) console.log(`Alte Kopien geloescht (> ${aufbewahrenTage} Tage): ${alt.join(', ')}`);
    } catch (err) {
      kopieVermerken(privatDir, { ziel: path.resolve(kopie), ok: false, am: jetzt.toISOString(), fehler: err.message });
      console.error(`${zeit()} Kopie fehlgeschlagen (Tagesarchiv ist trotzdem geschrieben): ${err.message}`);
      process.exitCode = 1;
    }
  }
  console.log(`${zeit()} Sicherung ${process.exitCode ? 'mit Fehler beendet' : 'fertig'}.`);
}

const istDirekterAufruf = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (istDirekterAufruf) {
  main();
}
