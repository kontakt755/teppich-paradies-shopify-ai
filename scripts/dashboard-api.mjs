/**
 * Lokale Aktions-API des Control Centers (nur npm run dashboard, nur 127.0.0.1).
 *
 * Jede Schreibaktion laeuft ueber die gh CLI unter dem Konto des angemeldeten
 * Menschen und landet damit auditierbar im GitHub-Issue (Label, Assignee,
 * Kommentar). Uebergaenge werden HIER serverseitig geprueft - mit denselben
 * Regeln wie im Browser (docs/ai-dashboard/lib/model.mjs). Ein Client, der
 * die Oberflaeche umgeht, bekommt dieselbe Ablehnung.
 *
 * Es gibt keinen zweiten Aufgabenspeicher: nach jedem Schreibvorgang wird
 * issues.json neu erzeugt, damit Oberflaeche und GitHub identisch sind.
 *
 * `gh` ist injizierbar (Tests). Alle Funktionen sind frei von HTTP-Details.
 */

import { leseKettelversand, aendereKettelversand, beimKettler, kettelAuftragSichtbar, packVergleich } from '../operations/lib/kettelversand.mjs';
import { artikelIndex, bestelltexte, fuerAnsicht } from '../operations/lib/bestelltext-angebot.mjs';
import { bestelltextAktiv, leseAngenommene } from '../operations/lib/angenommene-angebote.mjs';
import { leseVersandtarife as kettelTarife } from '../operations/lib/versandtarife.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { musterAutomatikLauf, musterAutomatikAnzeige } from '../operations/lib/muster-bestellautomatik.mjs';
import { zuschnittBittenLauf } from '../operations/lib/zuschnitt-bitte.mjs';
import { kundenFragenLauf } from '../operations/lib/kunden-fragen-mail.mjs';
import { vorbereitungStand } from '../operations/lib/bestellvorbereitung.mjs';
import { arbeitsstand } from '../operations/lib/arbeitsstand.mjs';
import { routinenStand } from '../operations/lib/routinen.mjs';
import { parseLaunchctl } from '../operations/lib/automationen-uebersicht.mjs';
import { leseZugang as leseWhatsappZugang, vorlagenStatus as whatsappVorlagenStatus } from '../operations/lib/whatsapp-api.mjs';
import { VORLAGE_AUFTRAG, VORLAGE_ANTWORT } from '../operations/lib/whatsapp-dolmetscher.mjs';
import { vorgaengeAus, vorlageKlartext, dienstZustand, verlaufAus, VERLAUF_ANZAHL } from '../docs/ai-dashboard/lib/dolmetscher.mjs';
import { leseAusgang, haengeAn, pruefeEingabe, leseAbsender, postausgangPfad, PostausgangFehler, MAX_ZEICHEN as DOLMETSCHER_MAX_ZEICHEN, MAX_WARTEND as DOLMETSCHER_MAX_WARTEND } from '../operations/lib/dolmetscher-postausgang.mjs';
import { personId as bestellPersonId } from '../docs/ai-dashboard/lib/beschaffung.mjs';
import { istKundenLinkWert, kundenSchluesselZu } from '../docs/ai-dashboard/lib/kunden-linkwert.mjs';
import { kalendertag } from '../docs/ai-dashboard/lib/kalendertage.mjs';
import { herstellerVergleich } from '../docs/ai-dashboard/lib/herstellervergleich.mjs';
import { auchBei } from '../docs/ai-dashboard/lib/auch-bei.mjs';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { normalizeTask, requirementsFor, labelChangesFor, mitBlockerAbschnitt, STATUS_BY_KEY, STATUS_LABELS } from '../docs/ai-dashboard/lib/model.mjs';
import { texteAusMarkdown, musterKurz, musterNachfassen, nachfragenBuendeln, adresseGesperrt, mitMusterListe, fuelleText, platzhalterFrei, vorlageFuer, STUFE_LABEL, NICHT_VERFUEGBAR_VORLAGE } from '../docs/ai-dashboard/lib/muster-nachfassen.mjs';
import { kundeInformiertAus } from '../docs/ai-dashboard/lib/auftrags-ablauf.mjs';
import { grenzeFuer } from '../docs/ai-dashboard/lib/datenstand.mjs';
import { postfachPfad, stopplistePfad, versandPfad, lieferterminVersandPfad, avisVersandPfad, lesePostfach, leseStoppliste, abgemeldeteAdressen, trageAbmeldungEin, leseVersand, schreibeVersand, schonVerschickt, kopieNoetig, versandStand as nachfassVersandStand, hinweisePfad, leseHinweise, merkeAbgleich, aktuelleHinweise, AUTOMATISCH, UNTERSCHRIFT_STANDARD, NachfassFehler } from '../operations/lib/nachfass-versand.mjs';
import { postfachAbgleich, kundenpostSeit } from '../operations/lib/nachfass-antworten.mjs';
import { LADEN_ZU, feiertageBrandenburg } from '../operations/lib/ladentage.mjs';
import { unklareAbgleichen } from '../operations/lib/nachfass-unklar.mjs';
import { sendeMail as smtpSenden, adresse } from '../operations/lib/smtp.mjs';
import { toIssueRecord } from './build-dashboard-data.mjs';
import { aufbereiten } from '../operations/lib/bestelluebersicht.mjs';
import { ladeExport } from '../operations/scripts/bestelluebersicht.mjs';
const BEWERTUNGSKARTEN = [
  { schluessel: 'bewertungskarte-a6', titel: 'Bewertungskarte A6', datei: 'bewertungskarte-a6.pdf' },
  { schluessel: 'bewertungskarte-4-auf-a4', titel: 'Bewertungskarte 4× auf A4', datei: 'bewertungskarte-4-auf-a4.pdf' },
];
import { ratgeberFuerBestellung, ratgeberHtml, kurzTitel as ratgeberKurzTitel, RATGEBER, ORDNER as RATGEBER_ORDNER } from '../domains/shopify/ratgeber-pdf/vorlage.mjs';
import { BlattFehler, anzeigename as blattName, bewertungText, blaetterHtml, istNah, musterZiel, whatsappNummer } from '../domains/shopify/muster-begleitblatt/vorlage.mjs';
import { BELEG_ACTOR, auftragsstatusPfad, leseAlle as leseAuftragsstatus, schreibeAlle as schreibeAuftragsstatus, setzeStatus, setzeStatusPositionen, bereiteStatusPositionenVor, oeffneWieder, setzeZurueckAufOffen, vermerkeShopifyVersand, vermerkeDirektversand, setzeHerstellerVersand, setzeSelbstversand, entscheideVersandvorschlag, nimmBelegvermerkZurueck, STATUS_ORDER, UEBER_WERTE, SELBST_SCHRITTE, AuftragsstatusFehler, positionKey } from '../operations/lib/auftragsstatus.mjs';
import { lagerwarePfad, leseLagerware, markiereLagerware, LagerwareFehler } from '../operations/lib/lagerware.mjs';
import { lieferwegVon, istLagerware } from '../docs/ai-dashboard/lib/lieferweg.mjs';
import { erledigtMitMailMoeglich } from '../docs/ai-dashboard/lib/versand.mjs';
import { ohneGesperrteKlaerung } from '../docs/ai-dashboard/lib/einkauf-uebersicht.mjs';
import { bucheVersand, trageSendungNach, versandNachzuholen, andereBestellungenMitSendung, VersandFehler, VERSANDDIENSTE } from '../operations/lib/versand.mjs';
import { uebernimmAusShopify, abweichungen as shopifyAbweichungen, entfernteBestellt, ABGLEICH_VON } from '../operations/lib/shopify-abgleich.mjs';
import { abgleichen as musterSofortAbgleichen, leseStand as musterSofortStand, standPfad as musterSofortPfad } from '../operations/lib/muster-sofort.mjs';
import { musterherkunftPfad, leseEreignisse as leseMusterherkunft, haengeWahlAn, wendeAufModellAn, markiereRestpostenMuster, HERKUNFT_WERTE, HERKUNFT_LABEL, MusterherkunftFehler } from '../operations/lib/musterherkunft.mjs';
import { musterSchluessel, lagerGedeckt, musterlagerPfad, leseLager, einlagern as lagerEinlagern, aendern as lagerAendern, entfernen as lagerEntfernen, wendeLagerAn, festzuschreiben as lagerFestzuschreiben, farbenFuer as lagerFarbenFuer, vorschlaege as lagerVorschlaege, kurzTitel as lagerKurzTitel, LAGER_ARTEN, ZAEHLBAR as LAGER_ZAEHLBAR, MUSTER_GROESSE, KNAPP_AB as LAGER_KNAPP_AB, PROBESTUECK_PREIS, wartetAufLieferant as lagerWartetAufLieferant, sofortLieferbar as lagerSofortLieferbar, freiJeSchluessel as lagerFreiJeSchluessel, ersatzAusLager as lagerErsatzAusLager, lieferantJeSchluessel as lagerLieferantJeSchluessel, lieferantVonEintrag as lagerLieferantVon, MusterlagerFehler } from '../operations/lib/musterlager.mjs';
import { abgleichIndex as resteIndex, sucheBeiAC as resteSucheBeiAC, acTrefferFuer as resteAcTreffer, RESTE_GRUPPEN, RESTE_LIEFERANTEN } from '../operations/lib/reste.mjs';
import { leseDirektmusterSchalter } from '../operations/lib/direktmuster-schalter.mjs';
import { auftragsverlaufPfad, leseVerlauf, bereiteEreignisVor, schreibeVerlauf, zeitleistenFuerModell, dringendsterSchritt, setzbareSchritte, kettelwegText, SCHRITT_WERTE, SCHRITT_LABEL, ERGEBNIS_SCHRITTE, AuftragsverlaufFehler } from '../operations/lib/auftragsverlauf.mjs';
import { absagenPfad as musterAbsagenPfad, leseAbsagen as leseMusterAbsagen } from '../operations/lib/muster-absagen.mjs';
import { packstationNachziehen as musterEntwurfPackstation } from '../operations/lib/muster-entwurf.mjs';
import { norm as sperrSku, mustersperrePfad, leseSperren, haengeAn as sperreAnhaengen, ereignis as sperrEreignis, stand as sperrStand, schonErledigt as sperreSchonErledigt, adminLink as sperrAdminLink, pruefeRechte as pruefeSperrRechte, rechtFehltText as sperrRechtFehlt, sperreImShop, freigebenImShop, GRUND as SPERR_GRUND, MustersperreFehler } from '../operations/lib/mustersperre.mjs';
import { sucheKunden, kontaktPasst, kundenListenEintrag, findeKunde, alleKunden, kundenIndex, offeneBestellungenJeProdukt, kundenSchluessel } from '../operations/lib/kundensuche.mjs';
import { faelle as kundenFaelle, istTestkontakt } from '../operations/lib/kundenfaelle.mjs';
import { bestellmarkenPfad, leseAlle as leseBestellmarken, setzeHaken as setzeBestellhaken } from '../operations/lib/bestellmarken.mjs';
import { lieferzeitanfragenPfad, leseAlle as leseLieferzeitanfragen, setzeAnfrage as setzeLieferzeitanfrage } from '../operations/lib/lieferzeitanfragen.mjs';
import { fallmarkenPfad, leseAlle as leseFallmarken, setzeMarke as setzeFallmarke, teileAuf as teileFaelleAuf, juengsterPunkt, FALL_GRUND } from '../operations/lib/fallmarken.mjs';
import {
  sortiere as orgSortiere, passtZuAnsicht, darfSehen, darfAendern, findeDoppelgaenger,
  istUeberfaellig, tageBis, istPerson, istTechnisch, istTeamarbeit, gruppeVon, ARBEITSGRUPPEN,
  dringlichkeitsGruppe,
} from '../operations/lib/organisation.mjs';
import { analysiere as orgAnalysiere, ausListe as orgAusListe } from '../operations/lib/organisation-analyse.mjs';
import {
  lies as orgLies, schreib as orgSchreib, dateiPfad as orgDatei, baueEintrag, nimmAuf,
  findeEintrag, aendere as orgAendere, kommentiere as orgKommentiere,
  speichereAnhang, anhangPfad, ANHANG_TYPEN, OrganisationFehler,
} from '../operations/lib/organisation-speicher.mjs';
import {
  leseBenutzer as orgLeseBenutzer, schreibeBenutzer, benutzerAnlegen, passwortSetzen,
  benutzerDeaktivieren, validiereRolle, BenutzerFehler, ROLLEN, pruefePasswort,
} from '../operations/lib/benutzer.mjs';
import { bestellliste } from '../operations/lib/bestellliste.mjs';
import { warnungenAnhaengen, bestellWarnung, leseEkListe, leseLieferkosten } from '../operations/lib/bestellwarnung.mjs';
import { pruefeMessung } from '../operations/lib/web-messabgleich.mjs';
import { ampelFuer, ekAusBelegen, ekErgaenzen, kostenfeldZeile } from '../operations/lib/bestell-ampel.mjs';
import { rechnungsIndex, ekAusRechnungen, rechnungsZeilen } from '../operations/lib/ek-rechnungen.mjs';
import { belegpreisePfad } from '../operations/lib/rechnungspruefung.mjs';
import { kostenblatt } from '../operations/lib/kostenblatt.mjs';
import { kaufArt, gewinnJeKauf, monatsKopf, monatsVorschlaege, musterJeMonat, berlinTag, preisIndex, preisKontrolleKaeufe, preisKontrolleSortiment, KANTE_REFERENZ, fuerRolle as onlineshopFuerRolle, darfOnlineshop, ZIEL_ROHERTRAG } from '../operations/lib/onlineshop-gewinn.mjs';
import { leseWartende, setzeWartend, hebeWartendAuf, markiereWartende, BestellWartenFehler, bestellWartenPfad } from '../operations/lib/bestell-warten.mjs';
import { leseStammdaten, stammdatenPfad, stammdatenFuer, zuschnittFuer, kettlerBestellmass, bestellmassFuerAuswahl, zuschnittAusGruppenmass, markiereWegVorschlag, lieferantenUebersicht, lieferantDetail, bestellmail, LieferantenFehler, lexikonProduktMitSchnellzugriff, kennungAusLexikon, KETTLER_NAH_PLZ } from '../operations/lib/lieferanten.mjs';
import { markiereGlsPaket } from '../operations/lib/gls-paket.mjs';
import {
  FOTO_ART, FotoFehler, passendeProdukte, produktHinweis, pruefeEingang, titelFuer,
} from '../operations/lib/baustellenfotos.mjs';
import { protokollPfad, protokolliere } from '../operations/lib/protokoll.mjs';
import { ablaufVon, findeZugang, liesZugaenge, zugangAnlegen, zugangGueltig, zugangSperren } from '../social/lib/eingang.mjs';
import { ladeUmgebung } from '../social/lib/zugang.mjs';
import { rueckrufliste, rueckrufZeile } from '../operations/lib/rueckrufliste.mjs';
import { setzeKundentermin, KundenterminFehler } from '../operations/lib/kundentermine.mjs';
import { absprachestand, ampelGrundTermin } from '../docs/ai-dashboard/lib/liefertermin-absprache.mjs';
import { musterAnrufliste, anrufErgebnis, anrufErgebnisText } from '../docs/ai-dashboard/lib/muster-anrufe.mjs';
import { musterKennzahlen } from '../docs/ai-dashboard/lib/muster-ideen.mjs';
import { musterAnrufePfad, leseMusterAnrufe, trageAnrufEin, MusterAnrufFehler } from '../operations/lib/muster-anrufe.mjs';
import { rotstandPfad, merkeRot, RotstandFehler } from '../operations/lib/rotstand.mjs';
import { lieferbelegePfad, leseBelege, entscheide as belegEntscheiden, LieferbelegFehler } from '../operations/lib/lieferbelege.mjs';
import { abVorschlaege, offenePositionenAus } from '../operations/lib/ab-zuordnung.mjs';
import { abAbgleich, abAbgleichText, befundZeilen, ungeklaerteAeltere } from '../operations/lib/ab-abgleich.mjs';
import { lieferterminAusText } from '../docs/ai-dashboard/lib/belegvermerke.mjs';
import { vermerkeLauf, messung as belegMessung, leseBelegEinstellungen, einstellungenPfad as belegEinstellungenPfad, merkeStillLauf, abBestelltLauf } from '../operations/lib/belegvermerke.mjs';
import { planeStillBuchungen, planeVermerke, planeDirektBuchungen, nachLieferort, stillUebersicht, versandVorschlag, UNSERE_PLZ } from '../docs/ai-dashboard/lib/belegvermerke.mjs';
import { ergaenzeUmGls, planeGlsBuchungen } from '../docs/ai-dashboard/lib/gls-meldung.mjs';
import { planeAvisMails } from '../docs/ai-dashboard/lib/avis-termin.mjs';
import { archivBezuege, mitArchiv } from '../operations/lib/lieferbeleg-archiv.mjs';
import { kandidatenAus, domainVon, lieferantZurDomain, lieferantZumBeleg, ordneAlleZu, neuBewertet, abgleich as belegAbgleich, offenFuer as belegOffenFuer } from '../docs/ai-dashboard/lib/lieferbelege.mjs';
import { einkaufUeberVerkauf, ohneBetraege, vertreterNachricht } from '../docs/ai-dashboard/lib/einkauf-ueber-verkauf.mjs';
import { serviceanfragenPfad, leseAlle as leseServiceanfragen, anlegen as serviceanfrageAnlegen, aendern as serviceanfrageAendern, ServiceanfrageFehler, ServiceanfragenGesperrt } from '../operations/lib/serviceanfragen.mjs';
import { createServiceLadenAbgleich, serviceMitLaden } from './service-laden-abgleich.mjs';
import { ladenPersonenPfad, ladenZustaendigPfad, ladenAufgabenPfad, lesePersonen as leseLadenPersonen, leseZustaendig as leseLadenZustaendig, setzeZustaendig as setzeLadenZustaendig, leseAufgaben as leseLadenAufgaben, ladenTelefonischPfad, leseTelefonisch as leseLadenTelefonisch, setzeTelefonisch as setzeLadenTelefonisch, legeAufgabeAn as legeLadenAufgabeAn, erledigeAufgabe as erledigeLadenAufgabe, uebergebe as ladenUebergebe, uebergaben as ladenUebergaben, kundeWartet, ladenMails, LadenFehler } from '../operations/lib/laden.mjs';
import { seitWann, seitGestern, uebergabeStand } from '../docs/ai-dashboard/lib/uebergabe.mjs';
import { alsTag } from '../docs/ai-dashboard/lib/todos.mjs';
import { ladenTodos, ladenMailZeilen, gruppiereMails, wareUnterwegs, wareAngekommen, zuschnitte } from '../docs/ai-dashboard/lib/laden.mjs';
import { leseErgebnisse as leseRechnungspruefung, ergebnissePfad as rechnungspruefungPfad } from '../operations/lib/rechnungspruefung.mjs';
import { rechnungsStand, rechnungLadenZeilen } from '../docs/ai-dashboard/lib/rechnungspruefung.mjs';
import { rueckrufePfad, leseAlle as leseRueckrufe, setzeStatus as setzeRueckrufStatus, RUECKRUF_STATUS, RueckrufFehler, RueckrufeGesperrt } from '../operations/lib/rueckrufe.mjs';
import { lexwareAngebotePfad, lexwareNachfassPfad, lexwareKontaktePfad, leseKontakte, leseNachfass, setzeNachfassVermerk, schreibeAngebote as schreibeLexwareDatei, NachfassFehler as NachfassVermerkFehler, alterTage, dienstAbgleichAn, nichtPruefbar, mailstandGrund } from '../operations/lib/lexware-angebote.mjs';
import { NACHFASS_STATUS, NACHFASS_LABEL, ABSAGE_GRUENDE, KONTAKT_STATUS, agSchluessel, nachfassVorgaenge, erledigtGrund, vorgangSchluessel } from '../docs/ai-dashboard/lib/angebote-nachfassen.mjs';
import { angeboteAbgleichPfad, angeboteAbgleichen, lieferantenAdressen, leseAbgleich as leseAngeboteAbgleich } from '../operations/lib/lexware-angebote-abgleich.mjs';
import { agNummern, einstellungenPfad as laufzettelEinstellungenPfad } from '../operations/lib/laufzettel.mjs';
// Namensraum statt benanntem Import: ladenSchriebAn() kommt mit der Ladenpost-Ueberarbeitung; bis dahin fehlt sie.
import * as ladenpostBeleg from '../operations/lib/ladenpost-vorgaenge.mjs';
import { serviceLexwareAbgleichen, lexwarePruefenJeAnfrage, serviceAbgleichPfad } from '../operations/lib/service-lexware.mjs';
import { serviceKontaktiertAbgleichen } from '../operations/lib/service-kontaktiert.mjs';
import { rollenware, paketware, stueck as stueckware, formatDe, UNGEKLAERT as MENGE_UNGEKLAERT } from '../operations/lib/umrechnung.mjs';
import { ausVariantentitel } from '../operations/lib/resolve.mjs';
import { ladeEnvLocal, erzeugeProxy, KEIN_ZUGANG, mitHinweis } from '../operations/sync/zugang.mjs';
import { leseAkquiseCsv, vorlageAusMarkdown, wendeAenderungAn, akquiseId, pruefeReferenz } from '../docs/ai-dashboard/lib/akquise.mjs';
import { wendeHvAenderungAn, leererBestand as leererHvBestand } from '../docs/ai-dashboard/lib/hausverwaltungen.mjs';
import { fuehreZusammen as fuehreAusschreibungenZusammen } from '../docs/ai-dashboard/lib/ausschreibungen.mjs';
import { leseListe as leseSonderposten, verkaufeImLaden, verkaufeVonRolle, korrigiereRollenbestand, SonderpostenFehler, ladenStandAusProtokoll } from '../operations/lib/sonderposten.mjs';
import { ohneUeberholtenFehler } from '../operations/scripts/aktualisieren.mjs';
import { datenalter, ruhezeitenAktiv } from '../operations/lib/seo-monitor.mjs';
import { fragenPfad, leseFragen, frageBeantworten, fragenUebersicht, WerkbankFrageFehler } from '../operations/lib/werkbank-fragen.mjs';
import { nachlaufEintraege, schreibeNachlauf } from '../operations/lib/bestell-nachlauf.mjs';
import { pruefeEbayVerkaeufe } from '../operations/lib/ebay-verkauf.mjs';
import { pruefeOhneMail, ohneMailJeBestellung, gesendetAusKontakt } from '../operations/lib/bestellt-ohne-mail.mjs';
import { leseTreffer as lesePostfachTreffer } from '../operations/lib/bestell-postfachabgleich.mjs';
import { gesendetAusLaden } from '../operations/lib/freigabe-abgleich-laden.mjs';
import { leseLadenZugang, ladenPostfachPfad } from '../operations/lib/laden-mails.mjs';
import { vorschlaege as bestellVorschlaege, leseVorschlagsDatei, bestellLauf as bestellAssistentSenden, postfachAbgleich as bestellPostfachAbgleich, leseJournal as leseBestellJournal } from '../operations/lib/bestell-assistent.mjs';
import { baueAuskunft, schreibeAuskunft } from '../operations/lib/sekretaer-auskunft.mjs';
import { verarbeiteAbhaken, abhakenRueckmeldung, offeneRueckmeldungen, markiereGemeldet } from '../operations/lib/abhaken-befehle.mjs';
import { verarbeiteMailEntscheidungen, offeneMailRueckmeldungen, markiereMailGemeldet, mailRueckmeldung } from '../operations/lib/sekretaer-mail.mjs';
import { rohPerImap } from '../operations/lib/sekretaer-weiterleiten.mjs';
import { versandTextFehler } from '../operations/lib/routine-wache.mjs';
import { offeneFreigaben, hakeAb as hakeFreigabeAb, uebernimm as uebernimmFreigabe, quellenFuerBenutzer, quellenFuerAnsicht, FreigabeFehler, FreigabeVerboten } from '../operations/lib/freigabe-liste.mjs';
import { wartendeFuerAnzeige, warteschlangePfad } from '../operations/lib/fehler-warteschlange.mjs';
import { meldungenPfad, abgleichPfad, meldungAnlegen, alleMeldungen, sichtbareMeldungen, darfMeldungSehen, bildAusUpload, bildDatei, BILDER_MAX, FehlermeldungFehler } from '../operations/lib/fehlermeldungen.mjs';
import { dashboardLinks } from './weitere-dashboards.mjs';
import { logFehler } from './dashboard-log.mjs';
import { leseTailscaleStatus } from '../operations/lib/tailscale.mjs';
import { bestaetigeBeschaffung, arbeitsuebernahme, setzeLieferantenstand, BeschaffungFehler } from '../operations/lib/beschaffung.mjs';
import { darfWeiter, beschaffungsStand } from '../docs/ai-dashboard/lib/beschaffung.mjs';
import { filtereAuftrag } from '../docs/ai-dashboard/lib/vorgangslink.mjs';
import { musterKaufLinks } from '../docs/ai-dashboard/lib/muster-kauf-links.mjs';
import { kontodatenPruefen } from '../docs/ai-dashboard/lib/angebot-nachricht.mjs';
import { aufraeumFall } from '../docs/ai-dashboard/lib/aufraeumen.mjs';
import { betriebszustand, sicherungsstand, ausserHausStand } from '../operations/lib/betriebszustand.mjs';
import { prueflisten as bildrechtePrueflisten } from '../operations/lib/bildrechte.mjs';
import { zaehleAmpeln } from '../docs/ai-dashboard/lib/ampel.mjs';
import { prozesslinksPfad, leseProzesslinks, schreibeProzesslinks, ProzesslinksFehler, ProzesslinksSpeicherFehler } from '../operations/lib/prozesslinks.mjs';
import { leseMusterDruckliste, aendereMusterDruckliste, gleicheBestellungsVormerkung, MusterDrucklisteFehler } from '../operations/lib/muster-druckliste.mjs';
import { etikettenAusLexikon } from '../docs/ai-dashboard/lib/lexikon-etiketten.mjs';
import { shopLieferzeitJePosition, lieferzeitBericht, terminNachricht, gehtDirekt } from '../docs/ai-dashboard/lib/lieferzeit-abgleich.mjs';
import { KUNDE_INFORMIERT_VERMERK, terminSchonMitgeteilt, terminVorbei, abAuskunft } from '../docs/ai-dashboard/lib/ab-termin.mjs';
import { bestellmassAusMail, bestellmassPasstZurRechnung } from '../docs/ai-dashboard/lib/kettel-masspruefung.mjs';
import { abholerNachricht, kettlerNachricht, abholerVorlage, kettlerVorlage, waLink, abholerStueck } from '../operations/lib/kettel-nachrichten.mjs';
import { mitEntfallenen } from '../operations/lib/lexikon-verlauf.mjs';
import { suchbegriffe, lexikonTreffer, positionSuchtext } from '../docs/ai-dashboard/lib/lexikon-suche.mjs';
import { musteretikettenFuerAuftrag } from '../docs/ai-dashboard/lib/bestellungs-musteretiketten.mjs';
import { musterEtikettenStatus } from '../docs/ai-dashboard/lib/muster-etiketten-status.mjs';
import { grossbriefPfad, leseGrossbriefe, grossbriefStand, speichereGrossbrief, GrossbriefSpeicherFehler } from '../operations/lib/muster-grossbrief.mjs';
import { musterwirkung } from '../operations/lib/musterwirkung.mjs';
import { packhilfeDaten } from '../operations/lib/packhilfe-daten.mjs';
import { gelKandidat, gelLauf, gelAuftragsweg, gelMeldungenQuittieren, gelMeldungenPortion } from '../operations/lib/gel-portal.mjs';
import { gelAbholungLauf } from '../operations/lib/gel-abholung.mjs';
import { berechnePackhilfe } from '../docs/ai-dashboard/lib/packhilfe.mjs';
import { verpackungKg as rollenVerpackungKg } from '../operations/lib/gel-sendung.mjs';
import { EASYCONNECT_LINK, versandKandidaten, kopierBlock, speditionsText, lesePortale as leseVersandPortale, bereiteVor as versandBereiteVor, verarbeiteBefehle as versandBefehleAbarbeiten, legeSpeditionsEntwurfAn, VORBEREITET_ARTEN, istTextKopie, hebeMailauftragAuf, markiereVorbereitet as versandMarkiereVorbereitet, befehlRueckmeldung, ENTWUERFE_LINK, LADEN as VERSAND_LADEN } from '../operations/lib/versand-vorbereitung.mjs';
import { leseTelegram, sendeTelegram, teile as telegramTeile } from '../operations/lib/sekretaer.mjs';
import { leseJournal as leseSendungsJournal, zugestelltJeBestellung } from '../operations/lib/sendungswaechter.mjs';
import { musterPackliste, musterZuordnen, ohneMusterMoeglich, umschlagStand } from '../docs/ai-dashboard/lib/muster-packen.mjs';
import { musterPackenPfad, setzeGefragt, setzeGedruckt, setzeGepackt, verwerfeMarken, setzeHaken, setzeKlaeren, vermerkeVersandProblem, entferneVersandProbleme, leseStand as leseMusterPackStand } from '../operations/lib/muster-packen.mjs';
import { ablagePfad as adresspruefungPfad, leseAblage as leseAdresspruefung, gesperrteBestellungen as adresspruefungGesperrt, offeneFaelle as adresspruefungOffen, ARTEN as ADRESS_ARTEN } from '../operations/lib/adresspruefung.mjs';
import { privatDir, readJsonIfExists, leseFehler, readJsonGecacht } from './dashboard-api/json-lesen.mjs';
import { auslaufOffen, leseBildrechte, lexikonAmpeln, ampelKurz, linksAusLexikon, rollenbreiteInMetern, lexikonSuchHinweis, lexikonListenEintrag } from './dashboard-api/lexikon-hilfen.mjs';
import { passtZuKundenFilter, stammOhneBestellung, musterSkusDerFarbe, exportOrders, stammKontakte } from './dashboard-api/daten-hilfen.mjs';
import { produktSucheTreffer, produktstatusAusLexikon, produktstatusAufbauen } from './dashboard-api/einkauf-produktstatus.mjs';

const execFileP = promisify(execFile);

export const DEFAULT_REPO = process.env.DASHBOARD_REPO || 'kontakt755/teppich-paradies-shopify-ai';

export class ApiError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

/** Standard-gh-Aufruf: Rueckgabe stdout als String. */
export async function defaultGh(args, { timeout = 30_000 } = {}) {
  const { stdout } = await execFileP('gh', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout });
  return stdout;
}

const DECISION_LABEL = {
  approve: 'Freigabe erteilt',
  reject: 'Freigabe abgelehnt',
  question: 'Rückfrage',
  delegate: 'Delegiert',
  later: 'Entscheidung vertagt',
};

function clip(text, max = 4_000) {
  const s = String(text ?? '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/** Kommentar-Format des Control Centers: maschinen- und menschenlesbar. */
export function buildComment({ actor, heading, lines = [], text = null }) {
  const out = [`## Control Center: ${heading}`, '', `- Von: @${actor}`, ...lines.map(l => `- ${l}`)];
  if (text) out.push('', clip(text));
  out.push('', '<!-- tp-control-center -->');
  return out.join('\n');
}

/**
 * Eingabefehler aus dem Aufgabenspeicher (fehlender Titel, leerer Kommentar,
 * unbekannter Status) sind 400 - bisher kamen sie als 500 "Das hat nicht
 * geklappt" an, und niemand erfuhr, was an der Eingabe fehlte.
 */
function mitEingabepruefung(fn) {
  try { return fn(); } catch (e) {
    if (e instanceof OrganisationFehler) throw new ApiError(e.status || 400, e.message);
    throw e;
  }
}

/** Filterknoepfe der Kundenliste ('' = alle) - Zahlen dazu liefert kundenSuche() mit. */
const KUNDEN_FILTER = Object.freeze(['', 'in_arbeit', 'fertig', 'rueckruf_offen', 'muster', 'test']);

/** Laedt und bereitet orders.json auf (dieselbe Logik wie einkaufBestellungen()); null wenn nicht vorhanden/kaputt. */
function ladeBestellModell(dir) {
  return bestellModellGeteilt(dir, new Date()).modell;
}

/**
 * Bestellmodell je Privatordner, solange sich seine Eingaben nicht aendern.
 *
 * Bis 22.12.2026 baute JEDER Aufruf das Modell neu: orders.json (rund 7 MB) lesen, zerlegen, noch einmal als Text
 * schreiben und zerlegen, kopieren und zweimal aufbereiten - rund 0,35 s Rechenzeit, synchron auf dem Hauptthread.
 * Die Minutentakte des Dienstes und jede Bestellansicht riefen das mehrfach hintereinander auf; war der Rechner
 * ausgelastet, kam der Dienst aus dem Rechnen nicht mehr heraus und beantwortete minutenlang keine Anfrage.
 *
 * Der Schluessel ist der INHALT der Eingabedateien (nicht Groesse und Zeit: zwei Schreibvorgaenge im selben
 * Zeittakt des Dateisystems saehen sonst gleich aus) plus die Minute von `jetzt` (Alter und Fristen im Modell).
 * Wer eine weitere Datei in bereiteBestellModell liest, traegt sie in modellEingaben ein - sonst zeigt das Modell
 * deren Aenderung bis zu eine Minute zu spaet.
 *
 * Das Modell wird zwischen Aufrufen geteilt und ist deshalb eingefroren: wer es aendern will, baut eine Kopie
 * der Stelle (`{ ...auftrag }`), sonst wirft die Zuweisung - in den Tests, nicht erst still im Betrieb.
 */
const modellSpeicher = new Map();
const MODELL_SPEICHER_MAX = 2;
const modellEingaben = dir => [
  path.join(dir, 'bestelluebersicht', 'orders.json'),
  musterherkunftPfad(dir), musterlagerPfad(dir), auftragsstatusPfad(dir), lagerwarePfad(dir), stammdatenPfad(dir), bestellWartenPfad(dir),
];

const nurLesbar = () => { throw new TypeError('Das geteilte Bestellmodell ist nur lesbar.'); };
function tiefEinfrieren(wert) {
  if (wert === null || typeof wert !== 'object' || Object.isFrozen(wert)) return wert;
  // Object.freeze haelt eine Map oder ein Set nicht an (musterlagerStand ist eine Map): Eintraege einfrieren, Aendern sperren.
  if (wert instanceof Map || wert instanceof Set) {
    for (const eintrag of wert.entries()) { tiefEinfrieren(eintrag[0]); tiefEinfrieren(eintrag[1]); }
    for (const m of ['set', 'add', 'delete', 'clear']) if (typeof wert[m] === 'function') Object.defineProperty(wert, m, { value: nurLesbar });
  }
  Object.freeze(wert);
  for (const k of Reflect.ownKeys(wert)) tiefEinfrieren(wert[k]);
  return wert;
}

/** @returns {{daten: object|null, modell: object|null, fehler: Error|null}} wirft nie */
function bestellModellGeteilt(dir, jetzt) {
  const ordersDatei = path.join(dir, 'bestelluebersicht', 'orders.json');
  const hash = createHash('sha1');
  for (const f of modellEingaben(dir)) {
    try { hash.update(fs.readFileSync(f)); } catch (e) { hash.update(`[${e?.code || 'fehler'}]`); }
    hash.update('\0');
  }
  // Lexikon (rund 27 MB): readJsonGecacht haelt es schon vor; ein neuer Export ist ein neues Objekt.
  let lexikon = null;
  try { lexikon = readJsonGecacht(path.join(dir, 'lexikon', 'produkte.json')); } catch { /* wie in bereiteBestellModell: ohne Lexikon kein GLS-Vorschlag */ }
  const marke = hash.digest('hex');
  const platz = `${dir}|${Math.floor(jetzt.getTime() / 60_000)}`;
  const treffer = modellSpeicher.get(platz);
  if (treffer && treffer.marke === marke && treffer.lexikon === lexikon) return { daten: treffer.daten, modell: treffer.modell, fehler: null };
  const daten = readJsonIfExists(ordersDatei);
  if (!daten) return { daten: null, modell: null, fehler: null };
  let modell;
  try { modell = bereiteBestellModell(daten, dir, jetzt); } catch (fehler) { return { daten, modell: null, fehler }; }
  tiefEinfrieren(modell);
  modellSpeicher.delete(platz);
  modellSpeicher.set(platz, { marke, lexikon, daten, modell });
  while (modellSpeicher.size > MODELL_SPEICHER_MAX) modellSpeicher.delete(modellSpeicher.keys().next().value);
  return { daten, modell, fehler: null };
}

/**
 * Offene Bestellpositionen je Produkt-Handle fuers Lexikon; null, wenn keine Bestelldaten da
 * sind (dann zeigt das Lexikon einfach nichts dazu - die Suche selbst haengt nicht daran).
 */
function offeneBestellungenMap(dir) {
  const modell = ladeBestellModell(dir);
  if (!modell) return null;
  return offeneBestellungenJeProdukt(modell, { statusAlle: leseAktuellenStatus(auftragsstatusPfad(dir), modell) });
}

/** Offene Positionen eines Lexikon-Produkts - das Original und sein eigenes Musterprodukt. */
function offeneZuProdukt(map, produkt) {
  if (!map) return [];
  const handles = [produkt.handle, produkt.muster?.handle].filter(Boolean);
  return [...new Set(handles)].flatMap(h => map.get(h) ?? []);
}

// Beschaedigte Lagerware-Regeln einmal je Meldung ins Dienstprotokoll, nicht bei jedem Laden des Modells.
let lagerwareGemeldet = null;

/**
 * Lagerware (operations/lib/lagerware.mjs) an die Warenpositionen. Eine beschaedigte Regeldatei
 * haelt die Bestellansichten nicht auf, bleibt aber nie still: `lagerwareFehler` steht am Modell
 * (und in /api/einkauf/bestellungen), und Warenbestellungen werden solange abgelehnt
 * (einkaufBestellmail, Status "bestellt") - sonst ginge Lagerware wieder an den Lieferanten.
 */
function mitLagerware(modell, dir) {
  try {
    const liste = leseLagerware(lagerwarePfad(dir));
    markiereLagerware(modell, liste.regeln, liste.ohneRolle);
    lagerwareGemeldet = null;
  } catch (e) {
    if (!(e instanceof LagerwareFehler)) throw e;
    modell.lagerwareFehler = e.message;
    if (lagerwareGemeldet !== e.message) { lagerwareGemeldet = e.message; console.error(`[lagerware] ${e.message}`); }
  }
  return modell;
}

/** Warenbestellung trotz unlesbarer Lagerware-Regeln? Dann 409 - nichts geht an den Lieferanten. */
function pruefeLagerwareLesbar(modell) {
  if (modell?.lagerwareFehler) throw new ApiError(409, `${modell.lagerwareFehler} Solange wird keine Ware als bestellt eingetragen oder zur Bestellung vorbereitet.`);
}

/** Woher ein Vermerk "ueber" stammt (eintrag.ueberQuelle), soweit der Browser es meldet. */
const UEBER_QUELLEN = ['bestellnachricht', 'dialog', 'sammelaktion'];

/**
 * Abholort fuer den Kettler-Weg aus den Stammdaten des Lieferanten der Position (ware.kettlerAbholort) oder null.
 * Steht er dort, bittet die Bestellmail um Bereitstellung zur Abholung - der Vermerk an der Position sagt dann dasselbe.
 * Der Browser liefert ihn nie mit. Sind die Stammdaten nicht lesbar, gilt "kein Abholort": der Schritt scheitert daran nicht.
 */
function kettlerAbholortFuer(dir, p) {
  if (!p?.lieferant) return null;
  try { return stammdatenFuer(leseStammdaten(stammdatenPfad(dir)), p.lieferant).ware?.kettlerAbholort || null; } catch { return null; }
}

/** Auswahl der Sammelaktion "Alle als bestellt markieren": lineItemIds, die der Browser zusammen bestellt; sonst null (einzeln). */
function sammelAuswahl(payload) {
  if (payload?.ueberQuelle !== 'sammelaktion' || !Array.isArray(payload.auswahl)) return null;
  return new Set(payload.auswahl.slice(0, 200).map(x => String(x)));
}

/**
 * Bestellmass einer Kettler-Position fuer den Vermerk "bestellt" (Issue #2927) - wie in der Bestellmail.
 * `geschwister`: Positionen derselben Bestellung (fuer "einzige Kettel-Position beim Lieferanten").
 */
function kettlerBestellmassFuer(dir, p, geschwister = [], { statusAlle = {}, nur = null } = {}) {
  if (!p?.lieferant) return null;
  try {
    const st = stammdatenFuer(leseStammdaten(stammdatenPfad(dir)), p.lieferant);
    return bestellmassFuerAuswahl(p, st, geschwister, { statusAlle, nur });
  } catch { return null; }
}

const DIREKT_NICHT_PACKEN = 'Nicht gepackt, nichts verschickt: Diese Muster schickt der Hersteller direkt an den Kunden. Stimmt das nicht, am Muster „Kommt zu uns…“ wählen.';
const RESTPOSTEN_NICHT_BESTELLEN = 'Restposten liegen bei uns im Laden – das Muster wird selbst zugeschnitten und von uns verschickt, nicht beim Hersteller bestellt.';
const nichtBestellenText = grund => `Noch nicht bestellen – wir warten auf Antwort: ${grund}`;
const LAGERWARE_NICHT_BESTELLEN = 'Aus eigenem Lager – nicht bestellen, als zugeschnitten markieren';
const LAGERWARE_KOMMT_NICHT_AN = 'Diese Ware kommt nicht vom Lieferanten zu uns: Lagerware als zugeschnitten markieren, Direktware des Herstellers über „Ist beim Kunden…“ abschließen.';

function bereiteBestellModell(daten, dir, jetzt) {
  const exportDaten = ladeExport(JSON.stringify(daten));
  // Nach der Lagerware: die bekommt keinen Vorschlag.
  const modell = markiereWartende(markiereWegVorschlag(mitLagerware(mitMusterherkunft(aufbereiten(exportDaten, { jetzt }), dir), dir), leseStammdaten(stammdatenPfad(dir))), leseWartende(dir));
  // Kleine, guenstige Ware von Lieferant A als GLS-Paket vorschlagen; ohne Lexikon (Gewicht) kein Vorschlag.
  let glsProdukte = [];
  try { glsProdukte = readJsonGecacht(path.join(dir, 'lexikon', 'produkte.json'))?.produkte || []; } catch { /* kein Vorschlag */ }
  markiereGlsPaket(modell, leseStammdaten(stammdatenPfad(dir)), glsProdukte);
  // Kurz-Ratgeber zum Beilegen (domains/shopify/ratgeber-pdf): dieselbe Zuordnung wie in der
  // Bestellbestaetigung, Muster zaehlen nicht. Leer = kein Knopf "Ratgeber drucken".
  const roh = new Map(exportDaten.orders.map(o => [o?.id, o]));
  for (const a of [...(modell.auftraege || []), ...(modell.testauftraege || [])]) {
    const o = roh.get(a.id);
    a.ratgeber = o ? ratgeberFuerBestellung(o).map(({ r }) => ratgeberKurzTitel(r)) : [];
  }
  // Dieselbe Umrechnung, aber aktuelle Gesamtmenge: nach Versand ist die offene Menge 0,
  // die bestaetigte Lieferung bleibt trotzdem 10 von 10. Der Export selbst wird nicht veraendert.
  const sollExport = structuredClone(exportDaten);
  for (const a of sollExport.orders) {
    const zeilen = Array.isArray(a.lineItems) ? a.lineItems : a.lineItems?.nodes || a.lineItems?.edges?.map(e => e.node) || [];
    for (const p of zeilen) p.unfulfilledQuantity = p.currentQuantity ?? p.quantity;
  }
  const sollModell = aufbereiten(sollExport, { jetzt });
  const mengen = new Map([...(sollModell.auftraege || []), ...(sollModell.testauftraege || [])].flatMap(a => a.positionen || []).map(p => [positionKey(p.orderId, p.lineItemId), p.bestellmenge]));
  for (const a of [...(modell.auftraege || []), ...(modell.testauftraege || [])]) for (const p of a.positionen || []) p.bestellSoll = mengen.get(positionKey(p.orderId, p.lineItemId)) || null;
  return modell;
}

/** Nur abgeleitete Anzeige: neue Sollmenge macht alte Vollstaendigkeit sofort wieder offen. */
function leseAktuellenStatus(file, modell = ladeBestellModell(path.dirname(file))) {
  const alle = leseAuftragsstatus(file);
  const positionen = [...(modell?.auftraege || []), ...(modell?.testauftraege || [])].flatMap(a => a.positionen || []);
  const mengen = new Map(positionen.map(p => [positionKey(p.orderId, p.lineItemId), p.bestellSoll || p.bestellmenge]));
  return Object.fromEntries(Object.entries(alle).map(([key, e]) => [key, beschaffungsStand(e, mengen.get(key))]));
}

/**
 * Traegt die lokale Wahl "Muster haben wir da" (musterherkunft.json) an die Muster-Positionen -
 * und danach das Musterlager (musterlager.json): offene Muster, die wir da haben, kommen von dort.
 */
function mitMusterherkunft(modell, dir) {
  markiereRestpostenMuster(modell);
  wendeAufModellAn(modell, leseMusterherkunft(musterherkunftPfad(dir)));
  mitMusterlager(modell, dir);
  return modell;
}

/**
 * Musterlager an das Modell. Ein beschaedigtes Lager haelt keine Bestellansicht auf - die
 * Muster stehen dann wie ohne Lager auf "beim Lieferanten bestellen", die Ansicht
 * "Musterlager" meldet den Fehler. Der Stand je Eintrag (verbraucht, reserviert, Rest) haengt
 * nicht aufzaehlbar am Modell, damit er in keiner Antwort mitwandert.
 */
function mitMusterlager(modell, dir) {
  if (!modell) return modell;
  let lager;
  try { lager = leseLager(musterlagerPfad(dir)); } catch (e) { console.error(`[musterlager] ${e.message}`); return modell; }
  if (!lager.eintraege.length && !lager.entfernt.length) return modell;
  let statusAlle = {};
  try { statusAlle = leseAuftragsstatus(auftragsstatusPfad(dir)); } catch { /* ohne Stand: nur Anzeige, geschrieben wird hier nichts */ }
  const stand = wendeLagerAn(modell, lager, { statusAlle });
  Object.defineProperty(modell, 'musterlagerStand', { value: stand, enumerable: false });
  return modell;
}

/** Unter diesem Namen stehen per Telegram gemeldete Sendungen im Verlauf (operations/lib/versand-vorbereitung.mjs). */
const VERSAND_BEFEHL_ACTOR = 'Versandbefehl (Telegram)';
const GEL_ABHOLUNG_ACTOR = 'GEL-Abholung (automatisch)';
const ABHAKEN_ACTOR = 'Abhaken (Telegram)';

const DOLMETSCHER_LABEL = 'net.teppich-paradies.whatsapp-dolmetscher';

export function createApi({ gh = defaultGh, repo = DEFAULT_REPO, root = process.cwd(), rebuild = null, stateDir = null, ledgerPath = null, privatDirPath = null, now = () => new Date(), nachfassPostfachLesen = null, sitzungenVerwerfen = null, env = process.env, shopifyZugang = null, tailscale = leseTailscaleStatus, verbrauchSammeln = null, dolmetscherDienst = null, vorlagenStatusLesen = null, launchAgentsDir = null, gedaechtnisDir = null, ratgeberPdf = null, begleitblattPdf = null, begleitblattQr = undefined, papierDruck = null, entwurfAblegen = undefined } = {}) {
  const serviceLaden = createServiceLadenAbgleich({ root, env, jetzt: () => now().getTime() });
  let userCache = null;
  let angebotIndex = { lexikon: null, index: [] };
  let labelCache = { at: 0, names: [] };
  // Prozesszustand des Knopfs "Jetzt aktualisieren" - genau ein Lauf gleichzeitig,
  // pro Serverprozess (nicht persistent; ein Neustart des Servers vergisst einen
  // noch laufenden Kindprozess, der aber unabhaengig weiterlaeuft und sein Ergebnis
  // ohnehin nur in aktualisierung.json schreibt).
  let aktualisierungLauf = null; // { seit, fehler, fertig } waehrend ein Lauf aktiv ist, sonst null
  // Ergebnis des letzten Knopf-Laufs. Bisher wurde ein Fehler gesetzt und im selben
  // Moment mit dem Lauf verworfen - die Oberflaeche meldete "abgeschlossen", auch
  // wenn der Lauf abgebrochen war.
  let letzterKnopfLauf = null;  // { seit, bis, fehler }

  // Claude-Verbrauch (#671): veraltet die Datei, rechnet sie ein Kindprozess im
  // Hintergrund neu (rund 10 s fuer eine Woche). Die Anfrage wartet nicht darauf,
  // und es laeuft hoechstens ein Lauf gleichzeitig.
  let verbrauchLauf = null;
  let vorlagenZwischen = null;
  function verbrauchErneuern(dir) {
    if (verbrauchLauf) return true;
    const sammeln = verbrauchSammeln || (process.env.TP_VERBRAUCH_AUTO === '0' ? null
      : () => execFileP(process.execPath, [path.join(root, 'operations', 'scripts', 'claude-verbrauch.mjs')], {
        cwd: root, timeout: 3 * 60_000, maxBuffer: 1024 * 1024, env: { ...process.env, TP_PRIVAT_DIR: dir },
      }));
    if (!sammeln) return false;
    let lauf;
    try { lauf = Promise.resolve(sammeln(dir)); } catch (e) { lauf = Promise.reject(e); }
    verbrauchLauf = lauf
      .catch(e => logFehler('verbrauch', `Sammeln abgebrochen: ${String(e?.stderr || e?.message || e).split('\n')[0].slice(0, 300)}`))
      .finally(() => { verbrauchLauf = null; });
    return true;
  }

  // Tailscale: hoechstens einmal je Minute fragen, gleichzeitige Anfragen teilen sich die Antwort.
  let tailscaleStand = null;    // { at, wert }
  let tailscaleAbfrage = null;
  async function tailscaleZustand() {
    if (tailscaleStand && Date.now() - tailscaleStand.at < 60_000) return tailscaleStand.wert;
    if (!tailscaleAbfrage) {
      tailscaleAbfrage = Promise.resolve()
        // Bewusst process.env statt `env`: es geht um diesen Rechner, nicht um den Shop-Zugang.
        .then(() => tailscale())
        .catch(e => ({ status: 'unbekannt', zustand: null, meldung: String(e?.message || e).slice(0, 200) }))
        .then(wert => { tailscaleStand = { at: Date.now(), wert }; tailscaleAbfrage = null; return wert; });
    }
    return tailscaleAbfrage;
  }

  function manuellerZugangVorhanden() {
    const zugang = { ...ladeEnvLocal(path.join(root, '.env.local')), ...env };
    return Boolean(zugang.SHOPIFY_ADMIN_TOKEN || (zugang.SHOPIFY_CLIENT_ID && zugang.SHOPIFY_CLIENT_SECRET));
  }

  /**
   * Live-Zugang zur Shopify Admin API (nur Sonderposten). Einmal je Prozess
   * aufgebaut: der Client-Credentials-Tausch kostet eine Anfrage, und
   * erzeugeProxy erneuert den Token bei Ablauf selbst. Tests reichen eine
   * Attrappe als `shopifyZugang` hinein - kein Test spricht echtes Shopify.
   */
  let shopifyZugangCache = null;
  async function shopify() {
    if (shopifyZugang) { const ersatz = await shopifyZugang(); if (ersatz) return ersatz; }
    if (!shopifyZugangCache) {
      shopifyZugangCache = erzeugeProxy({ env: { ...ladeEnvLocal(process.env.TP_ENV_LOCAL || path.join(root, '.env.local')), ...env } })
        .catch((e) => { shopifyZugangCache = null; throw e; });
    }
    return shopifyZugangCache;
  }

  // Stand des laufenden Dienstes (Commit) - eine Fehlermeldung ist nur
  // nachstellbar, wenn klar ist, welcher Code lief. Einmal je Prozess.
  let versionCache;
  function dienstVersion() {
    if (versionCache === undefined) {
      try { versionCache = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null; }
      catch { versionCache = null; }
    }
    return versionCache;
  }

  // TP_AUDIT_PATH setzt der Teststarter (scripts/test-temp.mjs): Testlaeufe schrieben
  // sonst Testfiguren ins echte Betriebsprotokoll des Checkouts.
  const auditPath = env.TP_AUDIT_PATH || path.join(root, '.router', 'control-center-audit.jsonl');
  function audit(entry) {
    try {
      fs.mkdirSync(path.dirname(auditPath), { recursive: true });
      fs.appendFileSync(auditPath, `${JSON.stringify({ at: now().toISOString(), ...entry })}\n`);
    } catch { /* Audit darf die Aktion nicht verhindern; der GitHub-Kommentar ist die fuehrende Spur. */ }
  }

  /**
   * Heutige Zeilen des Betriebsprotokolls fuer die Feierabend-Uebergabe ("heute erledigt"). Nur das Ende der Datei
   * (sie waechst ueber Monate); unlesbar oder fehlend heisst: keine Zeilen, die Uebergabe geht trotzdem.
   */
  function protokollHeute() {
    try {
      const groesse = fs.statSync(auditPath).size;
      const laenge = Math.min(groesse, 512 * 1024);
      const fd = fs.openSync(auditPath, 'r');
      const puffer = Buffer.alloc(laenge);
      try { fs.readSync(fd, puffer, 0, laenge, groesse - laenge); } finally { fs.closeSync(fd); }
      const heute = alsTag(now());
      return puffer.toString('utf8').split('\n').map((z) => { try { return JSON.parse(z); } catch { return null; } })
        .filter(e => e?.at && alsTag(new Date(e.at)) === heute);
    } catch { return []; }
  }

  /** Handelnde Person fuer Anzeige/Protokoll: der angemeldete Dashboard-Benutzer, sonst der gh-Login (Notzugang). */
  function anzeigename(benutzer, actor) {
    return benutzer?.name || actor || 'unbekannt';
  }

  function merke(benutzer, actor, aktion, objekt) {
    protokolliere(protokollPfad(), { benutzer: anzeigename(benutzer, actor), aktion, objekt, jetzt: now() });
  }

  // Versandbuchungen derselben Bestellung laufen nacheinander: zwei schnelle Klicks lesen
  // sonst beide "offen" und buchten doppelt. Es gibt genau einen Dienst - die Kette im
  // Prozess reicht.
  const versandKetten = new Map();
  function nacheinander(schluessel, fn) {
    const lauf = (versandKetten.get(schluessel) || Promise.resolve()).catch(() => {}).then(fn);
    versandKetten.set(schluessel, lauf);
    lauf.finally(() => { if (versandKetten.get(schluessel) === lauf) versandKetten.delete(schluessel); }).catch(() => {});
    return lauf;
  }

  /**
   * Sonderposten ohne Shopify-Zugang: die Oberflaeche bekommt den Satz fuer den Laden, die
   * Einrichtungsanleitung (.env.local, Befehl) nur das Dienstprotokoll - einmal je Prozess.
   * Rundgang 26.10.: Mitarbeiter sahen Dateinamen und einen Terminalbefehl.
   */
  /**
   * Restrollen im Laden (Inhaber 2026-11-06): Ladenbuchungen und Nachmessungen aus dem
   * Protokoll, fuer die Zeile auf "Heute". Ein unlesbares Protokoll liefert null - dann
   * fehlt die Zeile, statt "nie gebucht" zu behaupten.
   */
  function sonderpostenLadenStand() {
    let roh;
    try { roh = fs.readFileSync(protokollPfad(), 'utf8'); } catch (e) {
      if (e?.code !== 'ENOENT') return null;
      roh = '';
    }
    const eintraege = [];
    for (const z of roh.split('\n')) {
      if (!z.includes('sonderposten-rolle') && !z.includes('sonderposten-rollenbestand')) continue;
      try { eintraege.push(JSON.parse(z)); } catch { /* kaputte Zeile ueberspringen */ }
    }
    return ladenStandAusProtokoll(eintraege, { jetzt: now() });
  }

  /**
   * Adresse des Dashboards fuer QR-Etiketten an den Rollen: der erste Name aus
   * TP_DASHBOARD_EXTRA_HOSTS (MagicDNS-Name hinter `tailscale serve`, https). Ohne
   * Eintrag null - dann nimmt der Browser seine eigene Adresse.
   */
  function sonderpostenNetzAdresse() {
    const host = String(env.TP_DASHBOARD_EXTRA_HOSTS || '').split(',').map(t => t.trim().toLowerCase()).find(Boolean);
    if (!host || !/^[a-z0-9.-]+(:\d+)?$/.test(host)) return null;
    return `https://${host}`;
  }

  let sonderpostenOhneZugangGemeldet = false;
  function sonderpostenOhneZugang() {
    if (!sonderpostenOhneZugangGemeldet) { sonderpostenOhneZugangGemeldet = true; logFehler('sonderposten', KEIN_ZUGANG); }
    return { verfuegbar: false, keinZugang: true, hinweis: 'Geht an diesem Rechner nicht – der Shopify-Zugang fehlt. Bitte dem Inhaber Bescheid geben.' };
  }

  /** Angaben aus dem Versand-Dialog, begrenzt und ohne fremde Felder. */
  function versandAngaben(v) {
    const roh = v && typeof v === 'object' ? v : {};
    const nummer = String(roh.sendungsnummer ?? '').replace(/\s+/g, '').slice(0, 60) || null;
    return {
      sendungsnummer: nummer,
      versanddienst: nummer && VERSANDDIENSTE.includes(roh.versanddienst) ? roh.versanddienst : null,
      benachrichtigen: typeof roh.benachrichtigen === 'boolean' ? roh.benachrichtigen : null,
    };
  }

  /**
   * Haengt die Sendungsnummer schon an einer anderen Bestellung? Dann wird nichts geschrieben:
   * 409 mit den Bestellnummern, gebucht wird erst, wenn im Dialog ausdruecklich bestaetigt ist
   * (versand.trotzDoppelt). Ein Tippfehler oder der Einlieferungsbeleg statt der Paketnummer
   * schickte sonst zwei Kunden denselben Verfolgungslink (15.10.). Aufrufen, bevor etwas
   * geschrieben wird.
   */
  function pruefeSendungFrei({ dir, orderId, angaben, roh, modell, benutzer, actor }) {
    if (!angaben.sendungsnummer) return;
    const andere = andereBestellungenMitSendung(leseAuftragsstatus(auftragsstatusPfad(dir)), { orderId, sendungsnummer: angaben.sendungsnummer });
    if (!andere.length) return;
    const alle = modell ? [...modell.auftraege, ...modell.testauftraege] : [];
    const namen = andere.map(id => alle.find(a => a.id === id)?.name || 'eine andere Bestellung');
    if (roh?.trotzDoppelt === true) {
      merke(benutzer, actor, 'Sendungsnummer trotz Doppelung eingetragen', `${orderId}: ${angaben.sendungsnummer} steht auch an ${namen.join(', ')}`);
      return;
    }
    throw new ApiError(409, `Die Sendungsnummer ${angaben.sendungsnummer} steht schon an ${namen.join(', ')}. Jedes Paket hat seine eigene Nummer – bitte mit dem Paketaufkleber vergleichen.`,
      { doppelteSendung: { nummer: angaben.sendungsnummer, bestellungen: namen } });
  }

  /** Auftrag aus dem Bestellmodell; fehlt er (Export aelter als die Bestellung), reicht die ID fuer Shopify. */
  function auftragFuerVersand(dir, orderId) {
    const modell = ladeBestellModell(dir);
    const a = modell ? [...modell.auftraege, ...modell.testauftraege].find(x => x.id === orderId) : null;
    return a || { id: String(orderId), name: String(orderId), testbestellung: false, positionen: [] };
  }

  /**
   * Bekommt der Kunde die Versandmail? Was im Dialog angekreuzt war, sonst: ja - ausser alle
   * Positionen sind Muster, die jemand persoenlich vorbeibringt. Die Wahl steht danach an der
   * Position (versandMail) und gilt auch beim Nachholen.
   */
  function versandMailFuer(angaben, positionen) {
    if (typeof angaben.benachrichtigen === 'boolean') return angaben.benachrichtigen;
    return !(positionen.length && positionen.every(p => p?.musterHerkunft === 'eigen_vorbei'));
  }

  // Gruende, bei denen Nachholen nie hilft: kein roter Hinweis, kein Knopf - nur der Vermerk.
  const VERSAND_ENDGUELTIG = new Set(['storniert', 'nicht-gefunden', 'eingabe', 'testbestellung', 'unbekannt']);
  const vermerkStatus = grund => (grund === 'unklar' ? 'unklar' : VERSAND_ENDGUELTIG.has(grund) ? 'uebersprungen' : 'fehler');
  // Gruende je Position aus versand.mjs (ordneZu) in die Schreibweise der Gesamtgruende.
  const positionsGrund = g => (g === 'gehalten' ? 'zurueckgehalten' : g === 'nicht_buchbar' ? 'nicht-buchbar' : g);

  /**
   * "An Kunden raus" -> Versand in Shopify buchen (operations/lib/versand.mjs; Inhaber
   * 2026-10-13, Werkbank w-079). Laeuft NACH dem lokalen Schritt: der Schritt gilt immer,
   * die Ware ist ja raus. Scheitert die Buchung, steht das als Vermerk an der Position, im
   * Protokoll, im Dienstprotokoll und in der Antwort - nie still. Positionen mit Vermerk
   * "gebucht"/"bereits" werden nicht noch einmal versucht (doppelter Klick bucht nie doppelt).
   * Sendungsnummer und Mail-Wahl kommen aus dem Dialog, sonst von der Position (Nachholen).
   * Gibt die Kurzfassung fuer die Oberflaeche zurueck.
   */
  async function versandBuchen({ dir, auftrag, lineItemIds, angaben = {}, benutzer, actor, trotzVermerk = false }) {
    const file = auftragsstatusPfad(dir);
    return nacheinander(auftrag.id, async () => {
      const alle = leseAuftragsstatus(file);
      const eintrag = id => alle[positionKey(auftrag.id, id)];
      // trotzVermerk: "In Shopify nachbuchen" aus der Abweichungsliste - dort steht fest, dass
      // Shopify die Position offen fuehrt, auch wenn der Vermerk anderes sagt (Sendung in Shopify
      // storniert). bucheVersand liest frisch; doppelt gebucht wird auch dann nie.
      const ids = [...new Set(lineItemIds)].filter(id => trotzVermerk || !['gebucht', 'bereits'].includes(eintrag(id)?.shopifyVersand?.status));
      if (!ids.length) return { status: 'bereits', meldung: 'In Shopify war das schon als versendet gebucht.', gebucht: 0, bereits: lineItemIds.length, nichtGebucht: 0 };
      const am = now().toISOString();
      const nummer = angaben.sendungsnummer || ids.map(id => eintrag(id)?.sendungsnummer).find(Boolean) || null;
      const dienst = angaben.sendungsnummer ? angaben.versanddienst : (ids.map(id => eintrag(id)?.versanddienst).find(Boolean) || null);
      const gespeichert = ids.map(id => eintrag(id)?.versandMail).find(v => typeof v === 'boolean');
      const benachrichtigen = typeof angaben.benachrichtigen === 'boolean' ? angaben.benachrichtigen
        : gespeichert ?? versandMailFuer({}, (auftrag.positionen || []).filter(p => ids.includes(p.lineItemId)));
      const vermerk = (id, v) => {
        try { vermerkeShopifyVersand(file, { orderId: auftrag.id, lineItemId: id, vermerk: { am, ...v } }); } catch (e) { logFehler('versand', `${auftrag.name}: Vermerk nicht gespeichert (${String(e?.message || e).split('\n')[0]})`); }
      };
      const protokolliereFehlschlag = (status, grund, meldung, anzahl) => {
        if (status === 'uebersprungen') return; // endgueltig, kein Handlungsbedarf
        merke(benutzer, actor, status === 'unklar' ? 'Versand in Shopify unklar' : 'Versand in Shopify nicht gebucht', `${auftrag.name}: ${anzahl} Artikel · ${meldung}`);
        logFehler('versand', `${auftrag.name}: ${status} (${grund}) - ${meldung}`);
      };
      const fehlschlag = (grund, meldung) => {
        const status = vermerkStatus(grund);
        for (const id of ids) vermerk(id, { status, grund, meldung });
        protokolliereFehlschlag(status, grund, meldung, ids.length);
        audit({ actor, action: 'versand-shopify', orderId: auftrag.id, status, grund, anzahl: ids.length });
        return { status, grund, meldung, gebucht: 0, bereits: 0, nichtGebucht: ids.length };
      };
      // Testbestellungen zaehlen nirgends - und eine Versandmail an eine Testadresse hilft niemandem.
      if (auftrag.testbestellung) return fehlschlag('testbestellung', 'Testbestellung – in Shopify nicht gebucht.');
      let zugang;
      try { zugang = await shopify(); } catch (e) {
        return fehlschlag('nicht-erreichbar', `Versand nicht in Shopify gebucht: ${mitHinweis(String(e?.message || e).split('\n')[0])}`.slice(0, 400));
      }
      if (zugang?.art === 'sammeln') return fehlschlag('kein-zugang', 'Versand nicht in Shopify gebucht: kein Zugang zu Shopify eingerichtet. Bitte in Shopify „Artikel versenden“ wählen.');
      let r;
      try {
        r = await bucheVersand(zugang.proxy, { orderId: auftrag.id, lineItemIds: ids, benachrichtigen, sendungsnummer: nummer, versanddienst: dienst });
      } catch (e) {
        if (!(e instanceof VersandFehler)) {
          // Unerwarteter Fehler: ob Shopify schon gebucht hat, ist offen - also "unklar", nie "nicht gebucht".
          return fehlschlag('unklar', `Ob der Versand in Shopify gebucht wurde, ist unklar (${String(e?.message || e).split('\n')[0].slice(0, 160)}). Bitte in Shopify nachsehen.`);
        }
        const bereits = e.extra?.bereits ?? [];
        for (const id of bereits) vermerk(id, { status: 'bereits' });
        const rest = ids.filter(id => !bereits.includes(id));
        // Je Position der eigene Grund (zurueckgehalten, unbekannt ...), sonst der der Buchung.
        const einzeln = new Map((e.extra?.nichtGebucht ?? []).map(n => [n.lineItemId, n]));
        for (const id of rest) {
          const n = einzeln.get(id);
          const grund = n ? positionsGrund(n.grund) : e.grund;
          vermerk(id, { status: vermerkStatus(grund), grund, meldung: n ? `Versand nicht in Shopify gebucht: ${n.meldung}.` : e.message });
        }
        const status = vermerkStatus(e.grund);
        protokolliereFehlschlag(status, e.grund, e.message, rest.length);
        audit({ actor, action: 'versand-shopify', orderId: auftrag.id, status, grund: e.grund, anzahl: rest.length });
        return { status, grund: e.grund, meldung: e.message, gebucht: 0, bereits: ids.length - rest.length, nichtGebucht: rest.length };
      }
      for (const id of r.gebucht) vermerk(id, { status: 'gebucht', fulfillmentId: r.fulfillmentIds[0] || null, kundeBenachrichtigt: r.kundeBenachrichtigt });
      for (const id of r.bereits) vermerk(id, { status: 'bereits' });
      for (const n of r.nichtGebucht) {
        const grund = positionsGrund(n.grund);
        vermerk(n.lineItemId, { status: vermerkStatus(grund), grund, meldung: `Versand nicht in Shopify gebucht: ${n.meldung}.` });
      }
      const sendung = r.sendungsnummer ? ` · Sendung ${r.versanddienst ? `${r.versanddienst} ` : ''}${r.sendungsnummer}` : '';
      const mail = r.kundeBenachrichtigt ? ' – der Kunde bekommt die Versandmail' : ' (ohne Mail an den Kunden)';
      const pruef = r.gegenprobe === 'ok' ? '' : r.gegenprobe === 'abweichung' ? ' · Gegenprobe weicht ab, bitte in Shopify ansehen' : ' · Gegenprobe nicht lesbar';
      let meldung;
      if (r.status === 'bereits') meldung = 'In Shopify war das schon als versendet gebucht.';
      else if (r.status === 'teilweise') meldung = `${r.gebucht.length} von ${ids.length} Artikeln in Shopify als versendet gebucht${mail}. Nicht gebucht: ${r.nichtGebucht[0].meldung}.`;
      else meldung = `In Shopify als versendet gebucht${mail}.`;
      if (r.gebucht.length) {
        merke(benutzer, actor, 'Versand in Shopify gebucht', `${auftrag.name}: ${r.gebucht.length} Artikel${r.kundeBenachrichtigt ? ' · Versandmail an Kunden' : ' · ohne Mail'}${sendung}${r.aufgehoben ? ' · Zurückhaltung „Bestand fehlt“ aufgehoben' : ''}${r.antwortVerloren ? ' · Antwort verloren, per Lesen bestätigt' : ''}${pruef}`);
      }
      // Je Grund eine Zeile: "unklar" darf nie als "nicht gebucht" im Protokoll stehen.
      const jeGrund = new Map();
      for (const n of r.nichtGebucht) { const g = positionsGrund(n.grund); if (!jeGrund.has(g)) jeGrund.set(g, { meldung: n.meldung, anzahl: 0 }); jeGrund.get(g).anzahl += 1; }
      for (const [g, { meldung: m, anzahl }] of jeGrund) protokolliereFehlschlag(vermerkStatus(g), g, m, anzahl);
      audit({ actor, action: 'versand-shopify', orderId: auftrag.id, status: r.status, gebucht: r.gebucht.length, bereits: r.bereits.length, nichtGebucht: r.nichtGebucht.length, gegenprobe: r.gegenprobe });
      return {
        status: r.status, meldung, gebucht: r.gebucht.length, bereits: r.bereits.length + (lineItemIds.length - ids.length), nichtGebucht: r.nichtGebucht.length,
        kundeBenachrichtigt: r.kundeBenachrichtigt && r.gebucht.length > 0, sendungsnummer: r.sendungsnummer, gegenprobe: r.gegenprobe,
      };
    });
  }

  /**
   * Nachholen: Positionen dieses Auftrags, deren Buchung scheiterte oder unklar blieb, erneut
   * buchen. Je Sendung (Nummer, Dienst, Mail-Wahl) eine eigene Buchung - zwei Pakete mit
   * verschiedenen Nummern duerfen nicht unter einer Nummer landen.
   */
  async function versandNachholen(payload, benutzer, actor) {
    const { orderId } = payload || {};
    if (!orderId) throw new ApiError(400, 'orderId ist Pflicht', { missing: ['orderId'] });
    const dir = privatDirPath || privatDir();
    const auftrag = auftragFuerVersand(dir, String(orderId));
    const statusAlle = leseAuftragsstatus(auftragsstatusPfad(dir));
    // Ohne Positionen im Modell (Export aelter): die Vermerke in der Ablage selbst durchsuchen.
    const quelle = auftrag.positionen?.length ? auftrag
      : { ...auftrag, positionen: Object.values(statusAlle).filter(e => e?.orderId === String(orderId)).map(e => ({ lineItemId: e.lineItemId })) };
    const offen = versandNachzuholen(quelle, statusAlle);
    if (!offen) throw new ApiError(409, 'Hier ist nichts nachzubuchen – der Versand ist in Shopify gebucht oder wurde nie versucht.');
    const sendungen = new Map();
    for (const id of offen.lineItemIds) {
      const e = statusAlle[positionKey(auftrag.id, id)] || {};
      const schluessel = JSON.stringify([e.sendungsnummer || null, e.versanddienst || null, typeof e.versandMail === 'boolean' ? e.versandMail : null]);
      if (!sendungen.has(schluessel)) sendungen.set(schluessel, { angaben: { sendungsnummer: e.sendungsnummer || null, versanddienst: e.versanddienst || null, benachrichtigen: typeof e.versandMail === 'boolean' ? e.versandMail : null }, ids: [] });
      sendungen.get(schluessel).ids.push(id);
    }
    const teile = [];
    for (const { angaben, ids } of sendungen.values()) {
      // eslint-disable-next-line no-await-in-loop -- je Sendung nacheinander, dieselbe Bestellung.
      teile.push(await versandBuchen({ dir, auftrag, lineItemIds: ids, angaben, benutzer, actor }));
    }
    const shopifyErgebnis = buchungenZusammen(teile);
    return { ok: true, orderId: auftrag.id, shopify: shopifyErgebnis, ...versandFelder(quelle, leseAuftragsstatus(auftragsstatusPfad(dir))) };
  }

  /** Additives Feld je Auftrag: misslungene Versandbuchung, die sich nachholen laesst. */
  function versandFelder(auftrag, statusAlle) {
    const n = versandNachzuholen(auftrag, statusAlle);
    return { versandNachholen: n ? { anzahl: n.anzahl, unklar: n.unklar, ausstehend: n.ausstehend, meldung: n.meldung } : null };
  }

  /**
   * "Erledigt" -> Versand in Shopify buchen (Inhaber 2026-10-19, operations/lib/shopify-abgleich.mjs):
   * Positionen, die gerade auf "Erledigt" gegangen sind und in Shopify noch nicht als versendet
   * gelten, bucht derselbe Weg wie "raus" - mit Gegenprobe und Vermerk, aber ohne Mail an den
   * Kunden (bereiteStatusVor merkt sich das als versandMail: false, auch fuers Nachholen). Ausnahme
   * (w-276): Ware vor "raus", bei der die Rueckfrage die Kundenmail angehakt liess (versandMail: true).
   * Gilt fuer Ware und Muster. Testbestellungen und stornierte Bestellungen bucht versandBuchen
   * ohnehin nicht. Ist danach keine Ware mehr offen, gehen Eigenleistungen (Kettelservice) mit -
   * sonst bliebe die Bestellung in Shopify "teilweise versendet". null = nichts zu buchen.
   */
  /**
   * Packstation -> Wareneingang (#1706): wer ein Muster als eingelegt abhakt oder den Umschlag packt,
   * hat es in der Hand. Positionen, die noch auf "bestellt" stehen, gehen deshalb auf "geliefert" -
   * bis dahin meldeten Zeitleiste und To-dos weiter "beim Lieferanten nachhaken" und nach 14 Tagen
   * "bestellt und nicht da", obwohl der Umschlag laengst gepackt war. Nur vorwaerts, nie bei
   * Direktversand (ueber: 'kunde'), nicht gegen eine laufende Musterautomatik oder eine offene
   * Fehlmenge. Wirft nie: scheitert der Eintrag, bleibt der Haken trotzdem gesetzt.
   */
  function wareneingangAusPackstation({ positionen, actor, notiz }) {
    const dir = privatDirPath || privatDir();
    const file = auftragsstatusPfad(dir);
    try {
      const alle = leseAuftragsstatus(file);
      const modell = ladeBestellModell(dir);
      const auftraege = new Map([...(modell?.auftraege || []), ...(modell?.testauftraege || [])].map(a => [a.id, a]));
      const angaben = [];
      for (const { orderId, lineItemId } of positionen || []) {
        const e = alle[positionKey(orderId, lineItemId)];
        if (e?.status !== 'bestellt' || e.ueber === 'kunde' || e.uebernahme?.id === 'musterautomatik') continue;
        const p = (auftraege.get(orderId)?.positionen || []).find(x => x.lineItemId === lineItemId);
        // Von Hand aus dem Musterlager genommen: das Lieferantenmuster ist nicht angekommen (Review #2052).
        if (p?.musterLagerId) continue;
        const bestellmenge = p?.bestellSoll || p?.bestellmenge || null;
        if (!darfWeiter(beschaffungsStand(e, bestellmenge), 'geliefert')) continue;
        angaben.push({ orderId, lineItemId, status: 'geliefert', actor, bestellmenge, notiz, jetzt: now() });
      }
      if (angaben.length) setzeStatusPositionen(file, angaben);
      return { anzahl: angaben.length };
    } catch (e) {
      return { anzahl: 0, fehler: e.message };
    }
  }

  /**
   * Kann der Umschlag auf "raus"? Wirft mit Grund, schreibt nichts. Liefert je Bestellung, was gebucht wird.
   * `vorsatz` beginnt die Meldung: beim Packen ist dann auch nichts gepackt.
   */
  function rausPlan(kunde, modell, statusDatei, actor, { vorsatz = 'Nicht verschickt, keine Mail' } = {}) {
    const alle = leseAktuellenStatus(statusDatei, modell);
    // Nur, was noch nicht raus ist: der Schritt "raus" auf schon Erledigtes waere eine Korrektur zurueck.
    // Testbestellungen stehen in testauftraege, nicht in auftraege.
    const plan = kunde.bestellungen.map(b => ({ b, auftrag: [...(modell?.auftraege || []), ...(modell?.testauftraege || [])].find(a => a.id === b.orderId) || null,
      ids: kunde.muster.filter(m => m.orderId === b.orderId && STATUS_ORDER.indexOf(alle[positionKey(b.orderId, m.lineItemId)]?.status) < STATUS_ORDER.indexOf('raus')).map(m => m.lineItemId) }));
    for (const { b, auftrag, ids } of plan) {
      const blockiert = ids.map(id => alle[positionKey(b.orderId, id)]).find(e => !darfWeiter(e, 'raus'));
      try {
        if (blockiert) throw new ApiError(409, blockiert.beschaffung?.klaerung || 'Die bestätigte Fehlmenge ist noch offen. Zuerst den Wareneingang vervollständigen.');
        bereiteStatusPositionenVor(statusDatei, ids.map(id => {
          const p = auftrag?.positionen?.find(x => x.lineItemId === id);
          return { orderId: b.orderId, lineItemId: id, status: 'raus', actor, bestellmenge: p?.bestellSoll || p?.bestellmenge || null, jetzt: now() };
        }));
      } catch (e) {
        throw new ApiError(e.status || 409, `${vorsatz} – ${b.orderName}: ${String(e?.message || e).split('\n')[0]}`);
      }
    }
    return plan;
  }

  /**
   * Darf dieser Umschlag als gepackt gelten? Wirft mit Grund, schreibt nichts. Gepackt wird nur, was
   * nachweislich im Umschlag liegt: jedes Muster abgehakt (oder mit "Alle eingelegt" genau die gezeigten
   * offenen), keine offenen Angaben, keine Klaerung, kein Direktversand.
   */
  function gepacktPruefen(kunde, payload) {
    const restumfangBestaetigt = kunde.restumfangPruefen === true && kunde.hinweise?.length === 1 && kunde.hinweise[0] === 'Teilweise erstattet – offene Muster und Versandumfang prüfen.' && payload.restumfangGeprueft === true;
    // Die bewusste Restumfangpruefung gilt nur fuer Teilrueckerstattung, nie fuer Direktversand.
    const hinweisBlockiert = (kunde.hinweise?.length || 0) > 0 && !restumfangBestaetigt;
    const offeneMuster = kunde.muster.filter(m => !m.abgehakt).map(m => m.lineItemId);
    // "Alle eingelegt": die Person bestaetigt jedes gezeigte offene Muster; kam inzwischen eins dazu
    // oder hat jemand anders abgehakt, stimmt ihre Seite nicht mehr.
    const alleEingelegt = payload.alleEingelegt === true;
    if (alleEingelegt) {
      const gezeigt = Array.isArray(payload.lineItemIds) ? [...new Set(payload.lineItemIds.filter(id => typeof id === 'string'))].sort() : [];
      if (!offeneMuster.length || JSON.stringify(gezeigt) !== JSON.stringify([...offeneMuster].sort())) {
        throw new ApiError(409, 'Die Muster dieses Umschlags haben sich geändert. Bitte neu laden und erneut prüfen.');
      }
    }
    if (kunde.fehlt.length || kunde.direktversand || hinweisBlockiert || kunde.klaeren || (!alleEingelegt && offeneMuster.length)) {
      throw new ApiError(409, 'Nicht gepackt, nichts verschickt – bitte zuerst alle Muster tatsächlich einlegen und abhaken sowie offene Angaben und Klärungen prüfen.');
    }
    return { offeneMuster, alleEingelegt, restumfangBestaetigt };
  }

  /**
   * Was beim Verschicken nicht sauber eingetragen wurde, bleibt als roter Hinweis in der Packstation, bis
   * jemand "Verstanden" drueckt - fuer alle Geraete, auch wenn der Packende die Seite schon verlassen hat.
   * Ging alles durch, faellt ein alter Hinweis zu diesem Umschlag weg. Wirft nie: der Schritt steht schon.
   */
  function versandProblemMerken(packSchluessel, versand, von) {
    const offen = versand.filter(v => !['gebucht', 'bereits'].includes(v.status));
    const datei = musterPackenPfad(privatDirPath || privatDir());
    try {
      if (!offen.length) { entferneVersandProbleme(datei, [packSchluessel]); return; }
      // Die Ansicht nennt die Bestellungen selbst; nur bei mehreren muss die Meldung sagen, welche es traf.
      vermerkeVersandProblem(datei, packSchluessel, { orderIds: offen.map(v => v.orderId), bestellungen: offen.map(v => v.orderName), von, jetzt: now(),
        meldung: offen.map(v => `${versand.length > 1 ? `${v.orderName}: ` : ''}${v.meldung || 'Ergebnis unbekannt'}`).join(' · ') });
    } catch (e) { logFehler('versand', `Packstation: Versandhinweis nicht gespeichert (${String(e?.message || e).split('\n')[0]})`); }
  }

  const packSchluesselListe = wert => [...new Set((Array.isArray(wert) ? wert : [wert]).filter(v => typeof v === 'string').map(v => v.trim()).filter(Boolean))].slice(0, 100);

  async function erledigtBuchen({ dir, auftrag, lineItemIds, benutzer, actor }) {
    if (!auftrag || !lineItemIds?.length) return null;
    const alle = leseAuftragsstatus(auftragsstatusPfad(dir));
    const eintrag = id => alle[positionKey(auftrag.id, id)];
    const fertig = id => ['gebucht', 'bereits', 'uebersprungen'].includes(eintrag(id)?.shopifyVersand?.status);
    const ids = new Set(lineItemIds.filter(id => !fertig(id)));
    const stufe = id => STATUS_ORDER.indexOf(eintrag(id)?.status);
    const positionen = (auftrag.positionen || []).filter(p => p.lineItemId);
    const wareOffen = positionen.some(p => !p.eigenleistung && (p.menge ?? 1) > 0 && stufe(p.lineItemId) < STATUS_ORDER.indexOf('raus'));
    if (ids.size && !wareOffen) {
      for (const p of positionen) if (p.eigenleistung && stufe(p.lineItemId) < STATUS_ORDER.indexOf('raus') && !fertig(p.lineItemId)) ids.add(p.lineItemId);
    }
    if (!ids.size) return null;
    // Je Mail-Wahl eine Buchung (w-276): Ware, bei der die Rueckfrage "Kunde per Mail informieren"
    // angehakt liess, traegt versandMail: true - Muster und alles andere bleiben ohne Mail.
    // Eigenleistungen gehen mit der Ware, die die Mail bekommt (ein Paket in Shopify).
    const mitMail = [...ids].filter(id => eintrag(id)?.versandMail === true);
    const eigen = id => positionen.find(p => p.lineItemId === id)?.eigenleistung;
    const mail = mitMail.length ? new Set([...mitMail, ...[...ids].filter(eigen)]) : new Set();
    const ohne = [...ids].filter(id => !mail.has(id));
    const teile = [];
    if (mail.size) teile.push(await versandBuchen({ dir, auftrag, lineItemIds: [...mail], angaben: { benachrichtigen: true }, benutzer, actor }));
    if (ohne.length) teile.push(await versandBuchen({ dir, auftrag, lineItemIds: ohne, angaben: { benachrichtigen: false }, benutzer, actor }));
    return buchungenZusammen(teile);
  }

  /** Mehrere Buchungen derselben Bestellung als eine Rueckmeldung (Nachholen je Sendung, Erledigt je Mail-Wahl). */
  function buchungenZusammen(teile) {
    if (teile.length === 1) return teile[0];
    const schlecht = teile.find(t => !['gebucht', 'bereits'].includes(t.status));
    const summe = feld => teile.reduce((n, t) => n + (t[feld] || 0), 0);
    return {
      status: schlecht ? (teile.some(t => t.gebucht) ? 'teilweise' : schlecht.status) : teile.some(t => t.gebucht) ? 'gebucht' : 'bereits',
      meldung: schlecht ? schlecht.meldung : (teile.find(t => t.kundeBenachrichtigt) || teile.find(t => t.meldung))?.meldung,
      gebucht: summe('gebucht'), bereits: summe('bereits'), nichtGebucht: summe('nichtGebucht'),
      kundeBenachrichtigt: teile.some(t => t.kundeBenachrichtigt),
    };
  }

  /**
   * Mail-Wahl einer Position beim Schritt "Erledigt" (w-276): nur `kundeInformieren: true` aus der
   * Rueckfrage, und nur fuer Ware, die "raus" uebersprungen hat (lib/versand.mjs). Sonst ohne Mail.
   */
  const erledigtMail = (kundeInformieren, p, eintragVorher) => kundeInformieren === true && erledigtMitMailMoeglich(p, eintragVorher);

  /**
   * Shopify -> Control Center: einmal je neuem Bestellexport (Groesse und Aenderungszeit von
   * orders.json). Der Dienst ist der einzige Schreiber von auftragsstatus.json - deshalb laeuft
   * der Abgleich hier und nicht im Sync-Dienst. Zwischen Lesen und Schreiben steht kein await,
   * ein Klick im selben Prozess kann sich nicht dazwischenschieben. Eine unlesbare Ablage wird
   * nie ueberschrieben (leseAlle wirft); der Fehler steht im Dienstprotokoll.
   */
  let abgleichKennung = null;
  let letzterAbgleich = null;
  function shopifyAbgleichen(dir = privatDirPath || privatDir()) {
    const ordersDatei = path.join(dir, 'bestelluebersicht', 'orders.json');
    let st;
    try { st = fs.statSync(ordersDatei); } catch { return letzterAbgleich; }
    const kennung = `${dir}:${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`;
    if (kennung === abgleichKennung) return letzterAbgleich;
    abgleichKennung = kennung;
    const orders = exportOrders(readJsonIfExists(ordersDatei));
    if (!orders) return letzterAbgleich;
    const statusDatei = auftragsstatusPfad(dir);
    const am = now().toISOString();
    let r;
    try {
      r = uebernimmAusShopify(leseAuftragsstatus(statusDatei), orders, { jetzt: now() });
      if (r.gehoben.length || r.storniert.length || r.vermerkt.length) schreibeAuftragsstatus(statusDatei, r.positionen);
    } catch (e) {
      logFehler('abgleich', `Shopify-Abgleich nicht geschrieben: ${String(e?.message || e).split('\n')[0]}`);
      letzterAbgleich = { am, fehler: String(e?.message || e).split('\n')[0], gehoben: 0, storniert: 0, vermerkt: 0 };
      return letzterAbgleich;
    }
    // Protokoll je Bestellung - wer im Dashboard nachsieht, warum etwas "raus" steht, findet es dort.
    const jeAuftrag = (liste) => {
      const m = new Map();
      for (const x of liste) m.set(x.orderName || x.orderId, (m.get(x.orderName || x.orderId) || 0) + 1);
      return m;
    };
    for (const [name, n] of jeAuftrag(r.gehoben)) merke(null, ABGLEICH_VON, 'Aus Shopify übernommen', `${name}: ${n} Artikel → An Kunden raus (in Shopify versendet)`);
    for (const [name, n] of jeAuftrag(r.storniert)) merke(null, ABGLEICH_VON, 'Aus Shopify übernommen', `${name}: ${n} Artikel → Erledigt (in Shopify storniert)`);
    if (r.gehoben.length || r.storniert.length || r.vermerkt.length) {
      audit({ actor: ABGLEICH_VON, action: 'shopify-abgleich', gehoben: r.gehoben.length, storniert: r.storniert.length, vermerkt: r.vermerkt.length });
    }
    letzterAbgleich = { am, fehler: null, gehoben: r.gehoben.length, storniert: r.storniert.length, vermerkt: r.vermerkt.length };
    return letzterAbgleich;
  }

  /** Abweichungsliste "im Dashboard abgehakt, in Shopify offen" (je Bestellung), mit Artikeltexten aus dem Modell. */
  function abweichungsListe(dir) {
    return abgleichListe(dir, shopifyAbweichungen);
  }

  /**
   * Gemeinsamer Weg der Abgleichslisten: Export und Auftragsstatus lesen, die Liste bilden und je
   * Position Titel, Farbe und Lieferant aus dem Bestellmodell dazulegen. null ohne Export.
   */
  function abgleichListe(dir, bilde) {
    const daten = readJsonIfExists(path.join(dir, 'bestelluebersicht', 'orders.json'));
    const orders = exportOrders(daten);
    if (!orders) return null;
    const modell = ladeBestellModell(dir);
    const auftraege = new Map([...(modell?.auftraege || []), ...(modell?.testauftraege || [])].map(a => [a.id, a]));
    return bilde(leseAuftragsstatus(auftragsstatusPfad(dir)), orders, { exportiertAm: daten.exportiertAm || null }).map(z => {
      const a = auftraege.get(z.orderId);
      const artikel = z.positionen.map(p => {
        const m = (a?.positionen || []).find(x => x.lineItemId === p.lineItemId);
        return { ...p, titel: m?.titel || null, farbe: m?.farbe && m.farbe !== '–' ? m.farbe : null, lieferant: m?.lieferant || null };
      });
      return { ...z, positionen: artikel, exportiertAm: daten.exportiertAm || null };
    });
  }

  /**
   * "In Shopify nachbuchen" aus der Abweichungsliste: genau die Positionen dieser Bestellung,
   * die im Dashboard raus/erledigt sind und in Shopify offen - ohne Mail an den Kunden.
   */
  async function shopifyNachbuchen(payload, benutzer, actor) {
    const { orderId } = payload || {};
    if (!orderId) throw new ApiError(400, 'orderId ist Pflicht', { missing: ['orderId'] });
    const dir = privatDirPath || privatDir();
    const zeile = (abweichungsListe(dir) || []).find(z => z.orderId === String(orderId));
    if (!zeile) throw new ApiError(409, 'Diese Bestellung weicht nicht mehr ab – im Dashboard und in Shopify steht dasselbe.');
    const auftrag = auftragFuerVersand(dir, String(orderId));
    const shopifyErgebnis = await versandBuchen({ dir, auftrag, lineItemIds: zeile.lineItemIds, angaben: { benachrichtigen: false }, benutzer, actor, trotzVermerk: true });
    const offen = (abweichungsListe(dir) || []).length;
    return { ok: true, orderId: String(orderId), shopify: shopifyErgebnis, abweichungen: offen };
  }

  /** Zeitleisten aller Auftraege (orderId -> { auftragsart, verlauf, naechsterSchritt, ... }). */
  function zeitleisten(dir, modell, statusAlle) {
    // Gepackte Umschlaege aendern nur den Text des naechsten Schritts (#1709). Eine beschaedigte
    // Packablage meldet die Packstation selbst; die Zeitleisten laufen dann ohne diese Angabe.
    let gepackt = {};
    try { gepackt = leseMusterPackStand(musterPackenPfad(dir)).gepackt; } catch { /* siehe oben */ }
    // Gesperrte Muster (#1996): dieselbe Liste wie `gesperrteMuster` der Bestellungen und das To-do "Muster
    // nicht lieferbar" - sonst schlug "Kunden › Zu tun" vor, ein gesperrtes Muster zu bestellen oder beim
    // Lieferanten nachzufragen. Ist die Ablage kaputt, meldet das das Musterlager; dann ohne Sperre.
    let sperren = new Map();
    try { sperren = sperrStand(leseSperren(mustersperrePfad(dir))); } catch { /* siehe Musterlager */ }
    const gesperrtFuer = a => (sperren.size ? (a.positionen || []).filter(p => p.istMuster && p.sku && p.lineItemId && sperren.has(sperrSku(p.sku))).map(p => p.lineItemId) : null);
    // Zustellung laut Sendungswaechter (GEL meldet sie Shopify nicht). Kaputtes Journal: der Dienst meldet es selbst.
    let zugestelltLaut = {};
    try { zugestelltLaut = zugestelltJeBestellung(leseSendungsJournal(dir)); } catch { /* siehe oben */ }
    // Uebliche Lieferzeit je Lieferant (Stammdaten): der naechste Schritt rechnet damit wie die Listen (#3650).
    // Kaputte oder fehlende Stammdaten meldet der Einkauf selbst; dann gelten 7/14 Tage.
    // stammdatenFuer(): dieselbe Schreibweise der Kennung wie ueberall im Server. Gelesen erst beim ersten Bedarf.
    let stamm = null;
    const lieferzeitFuer = (id) => {
      try { return stammdatenFuer(stamm ??= leseStammdaten(stammdatenPfad(dir)), id).lieferzeitWerktage ?? null; } catch { return null; }
    };
    return zeitleistenFuerModell(modell, { statusAlle, verlaufAlle: leseVerlauf(auftragsverlaufPfad(dir)), gepackt, gesperrtFuer, zugestelltLaut, lieferzeitFuer,
      // Rueckruf "Muster vermisst" macht den Auftrag rot; kaputte Ablage: die Rueckrufliste meldet es selbst.
      rueckrufe: (() => { try { return leseRueckrufe(rueckrufePfad(dir)); } catch { return {}; } })(),
      // Nachfrage-Mail fuer Direktmuster nur mit Schalter (Standard aus).
      direktNachfassenSeit: leseDirektmusterSchalter(dir, { jetzt: now() }).eingeschaltetAm, jetzt: now() });
  }

  /**
   * Gesperrte Muster je Bestellzeile (Mustersperre) und der Auftrag ohne den Grund "ohne Großhändler-ID" fuer
   * sie - dieselbe Regel wie im Einkauf (ohneGesperrteKlaerung, #1996). Ein Ort fuer Heute, Kunden › Zu tun und
   * Kunden › Bestellungen: sonst lasen sie weiter die rote Ampel eines Musters, das nie bestellt wird.
   * Ist die Ablage kaputt, meldet das das Musterlager; dann ohne Sperre.
   */
  function sperrBereinigung(dir, statusAlle) {
    let sperren = new Map();
    try { sperren = sperrStand(leseSperren(mustersperrePfad(dir))); } catch { /* siehe Musterlager */ }
    const ids = a => (sperren.size ? (a?.positionen || []).filter(p => p.istMuster && p.sku && p.lineItemId && sperren.has(sperrSku(p.sku))).map(p => p.lineItemId) : []);
    const statusVon = ({ orderId, lineItemId }) => statusAlle[positionKey(orderId, lineItemId)] || null;
    return { ids, zeile: z => (z.auftrag ? { ...z, auftrag: ohneGesperrteKlaerung(z.auftrag, new Set(ids(z.auftrag)), statusVon) } : z) };
  }

  /**
   * Bestellzeilen samt naechstem Schritt aus der Zeitleiste (Auftragsfluss + Verlauf), nicht aus dem
   * Shopify-Versandstatus: Muster, die laengst beim Kunden sind, standen sonst als "Versenden".
   * Rot nur aus der bereinigten Ampel (sperrBereinigung). Fuer Kunden > Zu tun und die Ansicht Laden.
   */
  function bestellzeilenMitSchritt(dir, modell) {
    const statusAlle = leseAktuellenStatus(auftragsstatusPfad(dir), modell);
    const rueckrufeAlle = leseRueckrufe(rueckrufePfad(dir));
    const zl = zeitleisten(dir, modell, statusAlle);
    return bestellliste(modell, { statusAlle, rueckrufeAlle }).map(sperrBereinigung(dir, statusAlle).zeile)
      // auftragsart kommt aus der Zeitleiste, nicht aus der Bestellliste - die Ansicht Laden filtert damit Muster heraus.
      .map(z => ({ ...z, auftragsart: zl.get(z.orderId)?.auftragsart ?? null, zeitleisteSchritt: zl.get(z.orderId)?.naechsterSchritt ?? null }));
  }

  /** Wer kettelt und ob der Kettler-Dialog gilt: fuer die Zeitleiste in Kundenakte und Bestellungen. */
  function kettelFelder(a, statusAlle) {
    const eintrag = p => statusAlle[positionKey(a.id, p.lineItemId)];
    return { positionen: (a.positionen ?? []).map(p => ({ ...p, kettelweg: kettelwegText(p, eintrag(p)) })), kettelAuftrag: kettelAuftragSichtbar(a.positionen, eintrag) };
  }

  /** Die additiven Zeitleisten-Felder eines Auftrags fuer die Antwort. */
  function zeitleistenFelder(z) {
    if (!z) return { auftragsart: null, verlauf: [], verlaufNotizen: [], naechsterSchritt: null, zeitleisteAbgeschlossen: false };
    return { auftragsart: z.auftragsart, verlauf: z.verlauf, verlaufNotizen: z.verlaufNotizen, naechsterSchritt: z.naechsterSchritt, zeitleisteAbgeschlossen: z.abgeschlossen,
      ...(z.direktmuster ? { direktmuster: z.direktmuster } : {}), ...(z.musterVermisst ? { musterVermisst: true } : {}),
      ...(z.nachfassHalten ? { nachfassHalten: z.nachfassHalten } : {}), ...(z.nachfassAb ? { nachfassAb: z.nachfassAb } : {}) };
  }

  /** Dringendster naechster Schritt ueber die echten Bestellungen eines Kunden, mit Bezug zur Bestellung. */
  function kundenSchritt(auftraege, zl) {
    const kandidaten = (auftraege || []).filter(a => !a.testbestellung)
      .map(a => { const n = zl.get(a.id)?.naechsterSchritt; return n ? { ...n, orderId: a.id, orderName: a.name } : null; });
    return dringendsterSchritt(kandidaten);
  }

  /**
   * Setzt einen Schritt der Zeitleiste fuer einen ganzen Auftrag.
   * - bestellt/geliefert/raus/erledigt: wie bisher je Position (auftragsstatus.json), fuer alle Positionen,
   *   die den Schritt noch nicht erreicht haben.
   * - kunde_hat_muster/nachgefasst/kunde_hat_bestellt/kein_interesse/notiz/zurueck: Ereignis je Auftrag
   *   (auftragsverlauf.json, nur anhaengen). Ein Ergebnis schliesst zusaetzlich die Positionen ab.
   */
  // `vermutlich` kommt nur vom Mailversand hier im Server, nie aus dem Koerper einer Anfrage.
  async function auftragsSchrittSetzen(payload, benutzer, actor, { vermutlich = false, mailAm = null } = {}) {
    const { orderId, schritt, notiz, bezug, lieferantBestellnummer, lineItemIds, kettelwege } = payload || {};
    if (!orderId || !schritt) throw new ApiError(400, 'orderId und schritt sind Pflicht', { missing: ['orderId', 'schritt'] });
    if (!SCHRITT_WERTE.includes(schritt)) throw new ApiError(400, `Unbekannter Schritt „${schritt}"`);
    const dir = privatDirPath || privatDir();
    const modell = ladeBestellModell(dir);
    const auftrag = modell ? [...modell.auftraege, ...modell.testauftraege].find(a => a.id === orderId) : null;
    if (!auftrag) throw new ApiError(404, 'Bestellung nicht gefunden – Bestelldaten evtl. inzwischen aktualisiert.');
    const statusDatei = auftragsstatusPfad(dir);
    const vorher = zeitleisten(dir, modell, leseAktuellenStatus(statusDatei, modell)).get(orderId);
    const art = vorher.auftragsart;
    if (!['notiz', 'zurueck'].includes(schritt) && !setzbareSchritte(art).includes(schritt)) {
      throw new ApiError(400, `Der Schritt „${schritt}" gehört nicht zu ${art === 'muster' ? 'einer Musterbestellung' : 'einer Warenbestellung'}`);
    }
    const allePositionen = auftrag.positionen.filter(p => p.lineItemId);
    // Teillieferung (Versand-Dialog): nur die angekreuzten Positionen. Ohne Angabe wie bisher alle.
    const auswahl = Array.isArray(lineItemIds) ? new Set(lineItemIds.map(String)) : null;
    if (auswahl && schritt !== 'raus') throw new ApiError(400, 'Eine Auswahl einzelner Artikel gibt es nur beim Schritt „raus“');
    const positionen = auswahl ? allePositionen.filter(p => auswahl.has(p.lineItemId)) : allePositionen;
    if (auswahl && !positionen.length) throw new ApiError(400, 'Bitte mindestens einen Artikel dieser Bestellung auswählen');
    const angaben = versandAngaben(payload?.versand);
    if (schritt === 'raus') pruefeSendungFrei({ dir, orderId, angaben, roh: payload?.versand, modell, benutzer, actor });
    // "Muster nicht verfuegbar": die angekreuzten Muster werden im Shop gesperrt; die Notiz nennt
    // ihre Farben (Pflicht - aus den Kaestchen, dazu der Freitext).
    let notizText = notiz;
    let sperrPositionen = [];
    if (schritt === 'muster_nicht_verfuegbar') {
      const gewaehlt = new Set((Array.isArray(payload?.muster) ? payload.muster : []).map(String));
      sperrPositionen = allePositionen.filter(p => p.istMuster && gewaehlt.has(p.lineItemId));
      if (sperrPositionen.length !== gewaehlt.size) throw new ApiError(400, 'Bitte nur Muster dieser Bestellung ankreuzen');
      const frei = String(notiz ?? '').trim();
      const farben = musterKurz(sperrPositionen).join('; ');
      notizText = [farben ? `Nicht verfügbar: ${farben}` : null, frei || null].filter(Boolean).join(' – ') || null;
      if (!notizText) throw new ApiError(400, 'Bitte die betroffenen Farben ankreuzen oder in der Notiz nennen');
      // Ablage vorher lesen: ist sie beschaedigt, wird gar nichts geschrieben - auch kein Schritt.
      if (sperrPositionen.length) {
        try { leseSperren(mustersperrePfad(dir)); } catch (e) { throw new ApiError(e.status || 500, e.message); }
      }
    }
    const setzePositionen = (status, text, versandMail = null) => {
      if (!positionen.length) throw new ApiError(400, 'Diese Bestellung hat keine nachverfolgbaren Positionen');
      const alle = leseAktuellenStatus(statusDatei, modell);
      const ziel = STATUS_ORDER.indexOf(status);
      const stufe = p => STATUS_ORDER.indexOf(alle[positionKey(orderId, p.lineItemId)]?.status);
      // Nur Positionen, die noch nicht so weit sind. Sind alle schon weiter, ist der Klick eine
      // bewusste Korrektur zurueck - dann gilt er fuer alle.
      // Lagerware ("aus eigenem Lager") ueberspringt "Ware ist bestellt" wie gedeckte Lagermuster.
      const lagerware = p => istLagerware(p, alle[positionKey(orderId, p.lineItemId)]);
      // "Ware ist angekommen" gilt nur fuer Ware, die der Lieferant zu uns bringt (#1995): Lagerware geht
      // ueber "Zugeschnitten" (aktion selbstversand) auf "bei uns", Direktware des Herstellers kommt nie an.
      // Bis zur Pruefung 06.11. setzte der Klick in gemischten Auftraegen beides mit auf "geliefert".
      // Schon zugeschnittene Lagerware darf als Korrektur zurueck auf "bei uns" (z. B. von "raus").
      const kommtNichtAn = p => {
        if (status !== 'geliefert') return false;
        const weg = lieferwegVon(p, alle[positionKey(orderId, p.lineItemId)], { vorschlag: false })?.weg;
        return weg === 'hersteller' || weg === 'baustelle' || (weg === 'lager' && stufe(p) < ziel);
      };
      const restposten = p => status === 'bestellt' && p.istMuster && p.restposten === true;
      const auslassen = p => (status === 'bestellt' && (lagerGedeckt(p) || lagerware(p))) || restposten(p) || kommtNichtAn(p);
      const wartend = status === 'bestellt' && positionen.find(p => p.wartetAufAntwort);
      if (wartend) throw new ApiError(409, nichtBestellenText(wartend.wartetAufAntwort));
      if (status === 'bestellt' && positionen.some(p => !p.istMuster)) pruefeLagerwareLesbar(modell);
      const dahinter = positionen.filter(p => stufe(p) < ziel && !auslassen(p));
      if (status === 'bestellt' && !dahinter.length && positionen.some(lagerGedeckt)) throw new ApiError(409, LAGER_NICHT_BESTELLEN);
      if (!dahinter.length && positionen.some(p => restposten(p) && stufe(p) < ziel)) throw new ApiError(409, RESTPOSTEN_NICHT_BESTELLEN);
      if (status === 'bestellt' && !dahinter.length && positionen.some(p => lagerware(p) && stufe(p) < ziel)) throw new ApiError(409, LAGERWARE_NICHT_BESTELLEN);
      // Bewusste Korrektur zurueck auf "bestellt" bzw. "geliefert": nie fuer Lager- oder Direktware.
      const betroffen = dahinter.length ? dahinter : positionen.filter(p => stufe(p) !== ziel && !auslassen(p));
      // Bliebe nur Lager- oder Direktware uebrig, wuerde der Klick still nichts tun - lieber sagen, welcher Weg gilt.
      if (status === 'geliefert' && !betroffen.length && positionen.some(p => kommtNichtAn(p) && stufe(p) < ziel)) throw new ApiError(409, LAGERWARE_KOMMT_NICHT_AN);
      const blockiert = positionen.map(p => alle[positionKey(orderId, p.lineItemId)]).find(e => !darfWeiter(e, status));
      if (blockiert) throw new ApiError(409, blockiert.beschaffung?.klaerung || 'Die bestätigte Fehlmenge ist noch offen. Zuerst den Wareneingang vervollständigen.');
      setzeStatusPositionen(statusDatei, betroffen.map(p => ({ orderId, lineItemId: p.lineItemId, status, actor, bestellmenge: p.bestellSoll || p.bestellmenge || null, lieferantBestellnummer, notiz: text, jetzt: now(),
        ...(status === 'bestellt' && ['kunde', 'kettler'].includes(kettelwege?.[p.lineItemId]) ? { ueber: kettelwege[p.lineItemId], abholort: kettelwege[p.lineItemId] === 'kettler' ? kettlerAbholortFuer(dir, p) : null,
          bestellmass: kettelwege[p.lineItemId] === 'kettler' ? kettlerBestellmassFuer(dir, p, positionen, { statusAlle: alle, nur: new Set(betroffen.filter(x => kettelwege[x.lineItemId] === 'kettler').map(x => x.lineItemId)) }) : null } : {}),
        ...(status === 'raus' ? { sendungsnummer: angaben.sendungsnummer, versanddienst: angaben.versanddienst, versandMail } : {}),
        // Nur der ausdrueckliche Schritt "Erledigt" kennt die Rueckfrage mit Kundenmail - Ergebnisse von Musterauftraegen nicht.
        ...(status === 'erledigt' && schritt === 'erledigt' ? { versandMail: erledigtMail(payload?.kundeInformieren, p, alle[positionKey(orderId, p.lineItemId)]) } : {}) })));
      return betroffen.map(p => p.lineItemId);
    };
    // Nur eine neue Sendung wird gebucht: Positionen, die vor dem Klick noch nicht "raus" waren.
    // Die Korrektur von "erledigt" zurueck auf "raus" bucht nichts nachtraeglich.
    const vorRaus = () => {
      const alle = leseAktuellenStatus(statusDatei, modell);
      return new Set(positionen.filter(p => STATUS_ORDER.indexOf(alle[positionKey(orderId, p.lineItemId)]?.status) < STATUS_ORDER.indexOf('raus')).map(p => p.lineItemId));
    };
    let anzahl = 0;
    // Positionen, die in diesem Schritt raus gehen - die bucht Shopify danach als versendet.
    let rausIds = [];
    // Positionen, die in diesem Schritt erledigt werden - die bucht Shopify ohne Kundenmail, wenn
    // dort noch offen (erledigtBuchen). Ein zweiter Klick auf "Erledigt" bucht nichts erneut.
    let erledigtIds = [];
    const vorErledigt = () => {
      const alle = leseAktuellenStatus(statusDatei, modell);
      return new Set(positionen.filter(p => alle[positionKey(orderId, p.lineItemId)]?.status !== 'erledigt').map(p => p.lineItemId));
    };
    try {
      if (STATUS_ORDER.includes(schritt)) {
        const neu = schritt === 'raus' ? vorRaus() : null;
        const offenVorher = schritt === 'erledigt' ? vorErledigt() : null;
        const ids = setzePositionen(schritt, notiz, schritt === 'raus' ? versandMailFuer(angaben, positionen) : null);
        anzahl = ids.length;
        if (neu) rausIds = ids.filter(id => neu.has(id));
        if (offenVorher) erledigtIds = ids.filter(id => offenVorher.has(id));
      } else {
        // Verlauf und alle Positionsregeln pruefen, bevor irgendeine der beiden Dateien geschrieben wird.
        const ereignis = bereiteEreignisVor(auftragsverlaufPfad(dir), { orderId, schritt, actor, notiz: notizText, bezug, vermutlich, jetzt: mailAm ?? now() });
        // Muster aus eigenem Bestand: "Erledigt – Kunde hat Muster" ist zugleich die Uebergabe
        // (vorbeigebracht bzw. verschickt) - sonst bliebe "raus" als Luecke im Verlauf stehen.
        if (schritt === 'kunde_hat_muster' && vorher.eigenerBestand && positionen.length) {
          const alle = leseAktuellenStatus(statusDatei, modell);
          if (positionen.some(p => STATUS_ORDER.indexOf(alle[positionKey(orderId, p.lineItemId)]?.status) < STATUS_ORDER.indexOf('raus'))) {
            const neu = vorRaus();
            // "Kunde hat Muster": der Kunde hat sie schon - eine Mail "ist unterwegs" verwirrt nur.
            // Shopify bucht trotzdem, damit die Bestellung dort nicht ewig offen steht.
            const ids = setzePositionen('raus', vorher.eigenerBestand === 'vorbei' ? 'Persönlich übergeben' : 'Aus eigenem Bestand verschickt', false);
            anzahl = ids.length;
            rausIds = ids.filter(id => neu.has(id));
          }
        }
        if (ERGEBNIS_SCHRITTE.includes(schritt) && positionen.length) {
          const offenVorher = vorErledigt();
          const ids = setzePositionen('erledigt', `Ergebnis: ${SCHRITT_LABEL.muster[schritt]}${notizText ? ` – ${notizText}` : ''}`);
          anzahl = ids.length;
          erledigtIds = ids.filter(id => offenVorher.has(id));
        }
        schreibeVerlauf(auftragsverlaufPfad(dir), ereignis.auftraege);
      }
    } catch (e) {
      if (e instanceof AuftragsverlaufFehler || e instanceof AuftragsstatusFehler) throw new ApiError(e.status || 400, e.message);
      throw e;
    }
    // Muster aus dem Lager verschickt bzw. uebergeben: abzaehlen.
    if (['raus', 'kunde_hat_muster'].includes(schritt)) lagerAbgangFestschreiben(dir, auftrag, auswahl ? [...auswahl] : null, actor);
    audit({ actor, action: 'auftragsschritt', orderId, schritt, positionen: anzahl });
    merke(benutzer, actor, 'Auftragsschritt', `${auftrag.name}: ${schritt}`);
    // Erst jetzt nach Shopify: der lokale Schritt steht, egal wie die Buchung ausgeht.
    const shopifyErgebnis = rausIds.length ? await versandBuchen({ dir, auftrag, lineItemIds: rausIds, angaben, benutzer, actor })
      : await erledigtBuchen({ dir, auftrag, lineItemIds: erledigtIds, benutzer, actor });
    // Muster nicht verfuegbar: die Farben im Shop sperren - nach dem lokalen Schritt, der gilt immer.
    const sperre = sperrPositionen.length ? await musterSperren({ dir, auftrag, positionen: sperrPositionen, benutzer, actor }) : null;
    const statusNachher = leseAktuellenStatus(statusDatei, modell);
    const nachher = zeitleisten(dir, modell, statusNachher).get(orderId);
    return { ok: true, orderId, schritt, positionen: anzahl, ...(shopifyErgebnis ? { shopify: shopifyErgebnis } : {}), ...(sperre ? { mustersperre: sperre } : {}), ...zeitleistenFelder(nachher), ...versandFelder(auftrag, statusNachher) };
  }

  /**
   * "Zugeschnitten" / "Gepackt" je Position (operations/lib/auftragsstatus.mjs setzeSelbstversand):
   * nur Ware, die wir selbst verschicken - Lieferweg "aus Lager" bzw. "über uns" (lib/lieferweg.mjs).
   * Muster laufen ueber die Packstation, Direktversand des Lieferanten (Vermerk "kunde") hat bei uns
   * nichts zu packen: beides 409. Zugeschnitten wird nur Ware aus eigenem Lager.
   */
  function selbstversandSetzen(payload, benutzer, actor) {
    const { orderId, lineItemId, schritt, an } = payload || {};
    if (!orderId || !lineItemId) throw new ApiError(400, 'orderId und lineItemId sind Pflicht', { missing: ['orderId', 'lineItemId'] });
    if (!SELBST_SCHRITTE.includes(schritt)) throw new ApiError(400, `Unbekannter Schritt „${schritt}“`);
    if (typeof an !== 'boolean') throw new ApiError(400, 'Angabe „an“ (ja/nein) fehlt');
    const dir = privatDirPath || privatDir();
    const modell = ladeBestellModell(dir);
    if (!modell) throw new ApiError(409, 'Die Bestelldaten sind nicht lesbar. Es wurde nichts verändert.');
    // Auch Testbestellungen: sie stehen in testauftraege, nicht in auftraege.
    const p = [...(modell.auftraege || []), ...(modell.testauftraege || [])].flatMap(a => a.positionen || [])
      .find(x => String(x.orderId) === String(orderId) && String(x.lineItemId) === String(lineItemId));
    if (!p) throw new ApiError(404, 'Position nicht gefunden – Bestelldaten evtl. inzwischen aktualisiert.');
    if (p.istMuster) throw new ApiError(409, 'Muster werden in der Packstation gepackt, nicht hier.');
    const file = auftragsstatusPfad(dir);
    const vorher = leseAktuellenStatus(file, modell)[positionKey(orderId, lineItemId)] || null;
    // Derselbe Weg wie ueberall (lib/lieferweg.mjs): ein Vermerk zaehlt nur mit Schritt.
    const weg = lieferwegVon(p, vorher, { vorschlag: false })?.weg;
    if (['hersteller', 'baustelle'].includes(weg)) throw new ApiError(409, 'Der Lieferant schickt diese Ware direkt an den Kunden – bei uns wird nichts zugeschnitten oder gepackt.');
    if (schritt === 'zugeschnitten' && weg !== 'lager') throw new ApiError(409, 'Zugeschnitten wird nur Ware aus eigenem Lager.');
    if (schritt === 'gepackt' && !['lager', 'uns'].includes(weg)) throw new ApiError(409, 'Gepackt wird nur Ware, die wir selbst verschicken.');
    let eintrag;
    try {
      eintrag = setzeSelbstversand(file, { orderId, lineItemId, schritt, an, actor, bestellmenge: p.bestellSoll || p.bestellmenge || null, jetzt: now() });
    } catch (e) {
      if (e instanceof AuftragsstatusFehler) throw new ApiError(e.status || 400, e.message);
      throw e;
    }
    audit({ actor, action: 'selbstversand', orderId, lineItemId, schritt, an });
    merke(benutzer, actor, an ? (schritt === 'zugeschnitten' ? 'Zugeschnitten' : 'Gepackt') : `${schritt === 'zugeschnitten' ? 'Zugeschnitten' : 'Gepackt'} zurückgenommen`, `${p.orderName} · ${p.titel}`);
    return { ok: true, eintrag };
  }

  // Rechte fuer die Mustersperre: einmal je Prozess bestaetigt (der Dienst haelt seinen Token im
  // Speicher - nach einer Freischaltung startet er ohnehin neu). Fehlende Rechte werden jedes Mal neu gefragt.
  let sperrRechteOk = false;

  /** Zugang fuer die Mustersperre: { proxy } oder { hindernis: { grund, fehler } } - nie eine Ausnahme. */
  async function sperrZugang() {
    let zugang;
    try { zugang = await shopify(); } catch (e) {
      return { hindernis: { grund: 'nicht-erreichbar', fehler: `Im Shop nicht gesperrt: ${mitHinweis(String(e?.message || e).split('\n')[0])}`.slice(0, 400) } };
    }
    if (zugang?.art === 'sammeln') return { hindernis: { grund: 'kein-zugang', fehler: 'Im Shop nicht gesperrt: kein Zugang zu Shopify eingerichtet. Bitte die Variante über den Link in Shopify sperren.' } };
    if (!sperrRechteOk) {
      try {
        const { fehlend } = await pruefeSperrRechte(zugang.proxy);
        if (fehlend.length) return { hindernis: { grund: 'recht-fehlt', fehler: sperrRechtFehlt(fehlend), fehlend } };
        sperrRechteOk = true;
      } catch (e) {
        return { hindernis: { grund: 'nicht-erreichbar', fehler: `Im Shop nicht gesperrt: Rechte nicht lesbar (${String(e?.message || e).split('\n')[0].slice(0, 160)})` } };
      }
    }
    return { proxy: zugang.proxy };
  }

  /**
   * Eine SKU sperren (oder es versuchen) und das Ereignis anhaengen. Laeuft je SKU nacheinander,
   * damit zwei Klicks nie gleichzeitig denselben Bestand setzen. Gibt das Ereignis zurueck,
   * oder null, wenn genau diese Sperre schon steht (zweiter Klick: nichts zu tun).
   */
  function sperreEine({ dir, sku, info, orderId, orderName, zugang, actor }) {
    const file = mustersperrePfad(dir);
    return nacheinander(`mustersperre:${sku}`, async () => {
      const aktiv = sperrStand(leseSperren(file));
      if (sperreSchonErledigt(aktiv, sku, orderId)) return null;
      let sh;
      if (zugang.hindernis) sh = { geschrieben: false, aenderungMoeglich: false, fehler: zugang.hindernis.fehler, fehlerGrund: zugang.hindernis.grund, variantId: aktiv.get(sku)?.variantId, productId: aktiv.get(sku)?.productId };
      else {
        try {
          const r = await sperreImShop(zugang.proxy, { sku, referenz: orderId || null });
          sh = { geschrieben: true, bereits: r.status === 'bereits', variantId: r.variantId, productId: r.productId, vorher: r.vorher, nachher: r.nachher, verfuegbar: r.verfuegbar, varianten: r.varianten };
        } catch (e) {
          const bekannt = e instanceof MustersperreFehler;
          sh = { geschrieben: false, aenderungMoeglich: e?.extra?.aenderungMoeglich !== false, fehler: bekannt ? e.message : `Ob das Muster im Shop gesperrt ist, ist unklar (${String(e?.message || e).split('\n')[0].slice(0, 160)}). Bitte in Shopify nachsehen.`,
            fehlerGrund: bekannt ? e.grund : 'unklar', variantId: e?.extra?.variantId, productId: e?.extra?.productId, vorher: e?.extra?.vorher, nachher: e?.extra?.nachher, varianten: e?.extra?.varianten };
          logFehler('mustersperre', `${sku}: ${sh.fehlerGrund} - ${sh.fehler}`);
        }
      }
      const [ev] = sperreAnhaengen(file, [sperrEreignis({ sku, ...info, orderId, orderName, von: actor, grund: SPERR_GRUND.GESPERRT, shopify: sh, jetzt: now() })]);
      audit({ actor, action: 'mustersperre', sku, orderId, geschrieben: sh.geschrieben, bereits: Boolean(sh.bereits), grund: sh.fehlerGrund || null });
      return ev;
    });
  }

  /** Kurztext fuer die Rueckmeldung: "2 Farben im Shop gesperrt · 1 Farbe im Shop noch zu sperren: …" */
  function sperrMeldung({ gesperrt, bereits, offen, ohneSku, fehler }) {
    const farben = n => (n === 1 ? '1 Farbe' : `${n} Farben`);
    const teile = [];
    if (gesperrt) teile.push(`${farben(gesperrt)} im Shop gesperrt`);
    if (bereits) teile.push(`${farben(bereits)} ${bereits === 1 ? 'war' : 'waren'} schon gesperrt`);
    if (offen) teile.push(`${farben(offen)} im Shop noch zu sperren${fehler ? ` – ${fehler}` : ''}`);
    if (ohneSku) teile.push(`${farben(ohneSku)} ohne Artikelnummer – im Shop von Hand sperren`);
    return teile.join(' · ');
  }

  /**
   * "Muster nicht verfuegbar": die angekreuzten Muster je SKU im Shop sperren (operations/lib/mustersperre.mjs).
   * Ohne Recht oder Zugang wird nichts geschrieben; die Sperre steht dann als "im Shop noch zu sperren"
   * in Einkauf > Musterlager. Testbestellungen sperren nie echte Varianten.
   */
  async function musterSperren({ dir, auftrag, positionen, benutzer, actor }) {
    if (auftrag.testbestellung) return { status: 'uebersprungen', meldung: 'Testbestellung – im Shop nichts gesperrt.', gesperrt: 0, bereits: 0, offen: 0, ohneSku: 0 };
    const jeSku = new Map();
    let ohneSku = 0;
    for (const p of positionen) {
      const k = musterSchluessel(p);
      if (!k) { ohneSku += 1; continue; }
      const sku = `M-${k}`;
      if (!jeSku.has(sku)) jeSku.set(sku, { farbe: p.farbe && p.farbe !== '–' ? p.farbe : null, produkt: String(p.titel || '').replace(/^\s*Muster\s*:?\s*/i, '') || null, handle: p.handle || null });
    }
    const zugang = jeSku.size ? await sperrZugang() : {};
    const z = { gesperrt: 0, bereits: 0, offen: 0, ohneSku, fehler: null };
    const gesperrtText = [];
    for (const [sku, info] of jeSku) {
      // eslint-disable-next-line no-await-in-loop -- je SKU nacheinander, wenige Muster je Auftrag.
      const ev = await sperreEine({ dir, sku, info, orderId: auftrag.id, orderName: auftrag.name, zugang, actor });
      if (!ev) { z.bereits += 1; continue; }
      if (ev.shopify.geschrieben && ev.shopify.bereits) z.bereits += 1;
      else if (ev.shopify.geschrieben) { z.gesperrt += 1; gesperrtText.push([info.produkt, info.farbe].filter(Boolean).join(' ')); }
      else { z.offen += 1; z.fehler ||= ev.shopify.fehler; }
    }
    if (gesperrtText.length) merke(benutzer, actor, 'Muster im Shop gesperrt', `${auftrag.name}: ${gesperrtText.join(', ')}`);
    if (z.offen) merke(benutzer, actor, 'Muster im Shop nicht gesperrt', `${auftrag.name}: ${z.offen} Farbe(n) · ${z.fehler}`);
    const status = z.offen || ohneSku ? (z.gesperrt || z.bereits ? 'teilweise' : 'offen') : 'gesperrt';
    return { status, meldung: sperrMeldung(z), gesperrt: z.gesperrt, bereits: z.bereits, offen: z.offen, ohneSku, ...(zugang.hindernis?.fehlend ? { fehlendeRechte: zugang.hindernis.fehlend } : {}) };
  }

  /** Aktive Sperren fuer Einkauf > Musterlager: im Shop gesperrt bzw. noch zu sperren. */
  function sperrenListe(dir) {
    let aktiv;
    try { aktiv = sperrStand(leseSperren(mustersperrePfad(dir))); } catch (e) { return { fehler: e.message, gesperrt: [], offen: [] }; }
    const zeilen = [...aktiv.values()].sort((a, b) => String(b.seit).localeCompare(String(a.seit))).map(s => ({
      sku: s.sku, farbe: s.farbe, produkt: s.produkt, seit: s.seit, von: s.von, auftraege: s.auftraege,
      imShop: s.imShop, shopPruefen: s.shopPruefen, fehler: s.fehler, fehlerGrund: s.fehlerGrund, freigabeFehler: s.freigabeFehler,
      varianten: s.varianten.length,
      // Mehrere Mustervarianten (Teppichboden- und Nach-Mass-Muster): die Produktsuche zeigt alle.
      adminLink: s.varianten.length > 1 ? sperrAdminLink({ sku: s.sku }) : sperrAdminLink({ sku: s.sku, variantId: s.variantId, productId: s.productId }),
    }));
    return { fehler: null, gesperrt: zeilen.filter(x => x.imShop), offen: zeilen.filter(x => !x.imShop) };
  }

  /**
   * "Zurück auf offen": eine oder mehrere Positionen von jedem Schritt zurueck auf "noch zu
   * bestellen". Angabe als `positionen: [{orderId, lineItemId}]` (Sammelaktion, auch ueber
   * mehrere Bestellungen) oder `orderId` mit `lineItemId`/`lineItemIds` - nur `orderId` heisst:
   * alle Positionen dieser Bestellung. Bereits offene Positionen werden uebersprungen.
   */
  function zurueckAufOffen(payload, benutzer, actor) {
    const { orderId, lineItemId, lineItemIds, positionen, notiz } = payload || {};
    const dir = privatDirPath || privatDir();
    const file = auftragsstatusPfad(dir);
    let ziele;
    if (Array.isArray(positionen) && positionen.length) ziele = positionen.map(p => ({ orderId: p?.orderId, lineItemId: p?.lineItemId }));
    else if (orderId && (lineItemId || (Array.isArray(lineItemIds) && lineItemIds.length))) ziele = (lineItemId ? [lineItemId] : lineItemIds).map(l => ({ orderId, lineItemId: l }));
    else if (orderId) {
      const alle = leseAuftragsstatus(file);
      ziele = Object.values(alle).filter(e => e?.orderId === String(orderId) && e.status).map(e => ({ orderId: e.orderId, lineItemId: e.lineItemId }));
    } else throw new ApiError(400, 'orderId oder positionen sind Pflicht', { missing: ['orderId'] });
    if (ziele.length > 500) throw new ApiError(400, 'Zu viele Positionen auf einmal');
    const eintraege = {};
    let anzahl = 0;
    try {
      for (const z of ziele) {
        const e = setzeZurueckAufOffen(file, { ...z, actor, notiz, jetzt: now() });
        if (e) { eintraege[positionKey(z.orderId, z.lineItemId)] = e; anzahl += 1; }
      }
    } catch (e) {
      if (e instanceof AuftragsstatusFehler) throw new ApiError(400, e.message);
      throw e;
    }
    audit({ actor, action: 'auftragsstatus-zurueck-auf-offen', anzahl, orderIds: [...new Set(ziele.map(z => z.orderId))].slice(0, 20) });
    merke(benutzer, actor, 'Zurück auf offen', `${anzahl} Artikel${notiz ? ` · ${notiz}` : ''}`);
    return { ok: true, anzahl, eintraege };
  }

  /**
   * Muster aus dem Musterlager ist raus: die Zuordnung festschreiben (musterherkunft-Ereignis mit
   * lagerId). Ohne das stuende die Position nach "An Kunden raus" nicht mehr als Lagerware da,
   * und Einzelmuster wuerden nie abgezaehlt. `auftrag` ist der Stand VOR dem Schritt.
   */
  function lagerAbgangFestschreiben(dir, auftrag, lineItemIds, actor) {
    const offen = lagerFestzuschreiben(auftrag, lineItemIds);
    for (const p of offen) {
      haengeWahlAn(musterherkunftPfad(dir), {
        orderId: auftrag.id, lineItemId: p.lineItemId, herkunft: p.musterHerkunft || 'eigen_versand', actor,
        notiz: `Aus dem Musterlager${p.musterLager.ort ? ` (${p.musterLager.ort})` : ''}`, lagerId: p.musterLager.id, jetzt: now(),
      });
    }
    if (offen.length) audit({ actor, action: 'musterlager-abgang', orderId: auftrag.id, anzahl: offen.length });
    return offen.length;
  }

  /** Auftrag vor einem Statuswechsel - nur geladen, wenn das Musterlager ueberhaupt etwas enthaelt. */
  function auftragFuerLager(dir, orderId) {
    try { if (!leseLager(musterlagerPfad(dir)).eintraege.length) return null; } catch { return null; }
    const modell = ladeBestellModell(dir);
    return modell ? [...modell.auftraege, ...modell.testauftraege].find(a => a.id === orderId) || null : null;
  }

  let musterSofortLauf = null;
  const stillBlockiert = new Set(); // Positionen, deren stille Buchung in diesem Prozess scheiterte (bis zum Neustart)
  const STILL_MAIL_TAGE = 10; // stilles Abhaken: Versandmail nur, wenn der Beleg hoechstens so alt ist
  const STILL_MAX = 5; // stilles Abhaken: hoechstens so viele Buchungen je Lauf (der naechste Lauf macht weiter)
  let belegvermerkeMarke = null; // Belegvermerke: Stand der Eingangsdateien beim letzten Lauf (nur bei Aenderung neu rechnen)
  let abVorschlagStand = { marke: null, wert: {} }; // AB-Vorschlaege je Bestellung: nur bei geaenderten Eingangsdateien neu rechnen
  let zuschnittBitteLauf = null; // Zuschnitt-Bitte an verkauf@: nie zwei Laeufe gleichzeitig
  let kundenFragenLaeuft = null; // Tagesmail "Kunden nach Produkt fragen": nie zwei Laeufe gleichzeitig
  let musterEntwurfLauf = null; // Muster-Absage: Buchung gesendeter Entwuerfe, nie zwei Laeufe gleichzeitig
  let ampelStand = null; // Bestell-Ampel auf "Heute": letzte Antwort, hoechstens fuenf Minuten alt
  let versandVorbereitungLauf = null; // Versand vorbereiten: ein Lauf zur Zeit (Befehle, Schnappschuss, Entwuerfe)
  let abhakenLauf = null; // Abhaken per Telegram: ein Lauf zur Zeit
  let mailLauf = null; // Mails des Sekretaers: ein Sender zur Zeit
  /** Nach einer Lageraenderung: Shop-Hinweis nachziehen, ohne die Antwort aufzuhalten. */
  const musterSofortNachziehen = api => { api.musterSofortAbgleich().catch(e => console.error(`[muster-sofort] ${String(e?.message || e).split('\n')[0]}`)); };

  const AUS_LAGER_HINWEIS = 'Das beim Lieferanten bestellte Muster kommt trotzdem – bei Ankunft ins Musterlager einlagern.';

  const LAGER_NICHT_BESTELLEN = 'Dieses Muster liegt noch im Musterlager und wird nicht nachbestellt. Ist es beschädigt oder weg: erst im Musterlager auf „Ist leer“ klicken.';

  /** "Muster haben wir da": Wahl je Musterbestellung (ohne lineItemId) oder Musterposition, nur anhaengen. */
  function musterHerkunftSetzen(payload, benutzer, actor) {
    const { orderId, lineItemId, herkunft, notiz } = payload || {};
    if (!orderId || !herkunft) throw new ApiError(400, 'orderId und herkunft sind Pflicht', { missing: ['orderId', 'herkunft'] });
    if (!HERKUNFT_WERTE.includes(herkunft)) throw new ApiError(400, `Unbekannte Herkunft „${herkunft}"`);
    const dir = privatDirPath || privatDir();
    const modell = ladeBestellModell(dir);
    const auftrag = modell ? [...modell.auftraege, ...modell.testauftraege].find(a => a.id === orderId) : null;
    if (!auftrag) throw new ApiError(404, 'Bestellung nicht gefunden – Bestelldaten evtl. inzwischen aktualisiert.');
    const muster = auftrag.positionen.filter(p => p.istMuster && (!lineItemId || p.lineItemId === lineItemId));
    if (!muster.length) throw new ApiError(400, lineItemId ? 'Diese Position ist kein Muster' : 'Diese Bestellung enthält keine Muster');
    if (herkunft === 'lieferant' && muster.some(lagerGedeckt)) throw new ApiError(409, LAGER_NICHT_BESTELLEN);
    if (herkunft === 'lieferant' && muster.some(p => p.restposten === true)) throw new ApiError(409, RESTPOSTEN_NICHT_BESTELLEN);
    let ereignis;
    try {
      ereignis = haengeWahlAn(musterherkunftPfad(dir), { orderId, lineItemId: lineItemId || null, herkunft, actor, notiz, jetzt: now() });
    } catch (e) {
      if (e instanceof MusterherkunftFehler) throw new ApiError(400, e.message);
      throw e;
    }
    audit({ actor, action: 'musterherkunft', orderId, lineItemId: lineItemId || null, herkunft });
    merke(benutzer, actor, 'Muster-Herkunft', `${auftrag.name}${lineItemId ? ' (eine Position)' : ''}: ${HERKUNFT_LABEL[herkunft]}`);
    return { ok: true, ereignis };
  }

  async function currentUser() {
    if (userCache) return userCache;
    try { userCache = (await gh(['api', 'user', '--jq', '.login'])).trim() || null; } catch { userCache = null; }
    return userCache;
  }

  async function repoLabels() {
    if (Date.now() - labelCache.at < 5 * 60_000 && labelCache.names.length) return labelCache.names;
    const raw = await gh(['api', '--paginate', `repos/${repo}/labels?per_page=100`]);
    const names = raw.trim().replace(/\]\s*\[/g, ',').replace(/^\[?/, '[').replace(/\]?$/, ']');
    let parsed;
    try { parsed = JSON.parse(names); } catch { parsed = JSON.parse(raw); }
    labelCache = { at: Date.now(), names: parsed.map(l => l.name) };
    return labelCache.names;
  }

  async function fetchIssue(number) {
    const n = Number(number);
    if (!Number.isInteger(n) || n < 1) throw new ApiError(400, 'Ungültige Aufgabennummer');
    let raw;
    try { raw = JSON.parse(await gh(['api', `repos/${repo}/issues/${n}`])); }
    catch (e) { throw new ApiError(404, `Aufgabe #${n} nicht gefunden (${e.message.split('\n')[0]})`); }
    if (raw.pull_request) throw new ApiError(400, `#${n} ist ein Pull Request, keine Aufgabe`);
    const record = toIssueRecord(raw);
    return { raw, record, task: normalizeTask({ ...record, body: raw.body }, { now: now() }) };
  }

  async function afterWrite() {
    if (typeof rebuild === 'function') {
      try { await rebuild(); } catch (e) { return `issues.json konnte nicht neu erzeugt werden: ${e.message}`; }
    }
    return null;
  }

  return {
    /** Private Navigation fuer alle Rollen; das gemeinsame Passwort bleibt Inhaberzugang. */
    prozessLinks({ benutzer = null } = {}) {
      try {
        return { ...leseProzesslinks(prozesslinksPfad(privatDirPath || privatDir())), bearbeitbar: !benutzer || benutzer.rolle === 'inhaber' };
      } catch (e) {
        if (e instanceof ProzesslinksSpeicherFehler) throw new ApiError(500, e.message);
        throw e;
      }
    },

    prozessLinksSetzen(payload, { benutzer = null } = {}) {
      if (benutzer && benutzer.rolle !== 'inhaber') throw new ApiError(403, 'Prozessverknüpfungen kann nur der Inhaber ändern.');
      try {
        return { ...schreibeProzesslinks(prozesslinksPfad(privatDirPath || privatDir()), payload), bearbeitbar: true };
      } catch (e) {
        if (e instanceof ProzesslinksFehler) throw new ApiError(400, e.message);
        if (e instanceof ProzesslinksSpeicherFehler) throw new ApiError(500, e.message);
        throw e;
      }
    },

    async capabilities() {
      const user = await currentUser();
      let labelsAvailable = [];
      try { labelsAvailable = (await repoLabels()).filter(l => /^(status|type|priority|area|reviewer):/.test(l)); } catch { /* bleibt leer */ }
      return {
        mode: 'local', user, actions: Boolean(user), sync: true, agentRuns: true, activity: true,
        repo, labelsAvailable,
        // Links "Weitere Dashboards" (Werkbank, Laden, Montage) aus .env.local - nie im Repository.
        dashboards: dashboardLinks({ root, env }),
        note: user ? null : 'gh ist nicht angemeldet – Aktionen sind gesperrt (gh auth login).',
      };
    },

    async sync() {
      const warn = await afterWrite();
      if (warn) throw new ApiError(502, warn);
      const file = path.join(root, 'docs/ai-dashboard/issues.json');
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      return { ok: true, count: data.count, generated_at: data.generated_at };
    },

    async activityForTask(number) {
      const n = Number(number);
      if (!Number.isInteger(n) || n < 1) throw new ApiError(400, 'Ungültige Aufgabennummer');
      const [events, comments] = await Promise.all([
        gh(['api', `repos/${repo}/issues/${n}/events?per_page=100`]).then(JSON.parse),
        gh(['api', `repos/${repo}/issues/${n}/comments?per_page=100`]).then(JSON.parse),
      ]);
      const mapped = [];
      for (const e of events) {
        const actor = e.actor?.login || 'system';
        const map = {
          labeled: `Label „${e.label?.name}" gesetzt`, unlabeled: `Label „${e.label?.name}" entfernt`,
          assigned: `zugewiesen an @${e.assignee?.login}`, unassigned: `Zuweisung @${e.assignee?.login} entfernt`,
          closed: 'geschlossen', reopened: 'wieder geöffnet', renamed: `umbenannt: „${e.rename?.to}"`,
          milestoned: `Meilenstein „${e.milestone?.title}"`, referenced: 'in Commit referenziert', mentioned: 'erwähnt',
          cross_referenced: 'querverwiesen',
        };
        if (['subscribed', 'unsubscribed', 'mentioned'].includes(e.event)) continue;
        mapped.push({ at: e.created_at, actor, type: e.event, text: map[e.event] || e.event });
      }
      for (const c of comments) {
        const cc = /tp-control-center/.test(c.body || '') ? 'Control Center' : /AI-Steuerzentrale/.test(c.body || '') ? 'KI-Steuerzentrale' : 'Kommentar';
        mapped.push({ at: c.created_at, actor: c.user?.login || '?', type: cc, text: clip(c.body, 1_500) });
      }
      mapped.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
      return { number: n, events: mapped };
    },

    async activity() {
      const events = JSON.parse(await gh(['api', `repos/${repo}/issues/events?per_page=100`]));
      const out = [];
      for (const e of events) {
        if (!e.issue || e.issue.pull_request) continue;
        if (['subscribed', 'unsubscribed', 'mentioned'].includes(e.event)) continue;
        const text = e.event === 'labeled' ? `Label „${e.label?.name}"` : e.event === 'unlabeled' ? `Label „${e.label?.name}" entfernt`
          : e.event === 'assigned' ? `zugewiesen an @${e.assignee?.login}` : e.event === 'closed' ? 'geschlossen' : e.event === 'reopened' ? 'wieder geöffnet' : e.event;
        out.push({ at: e.created_at, actor: e.actor?.login || 'system', type: e.event, text: `${e.issue.title} · ${text}`, number: e.issue.number, title: e.issue.title });
      }
      return { events: out };
    },

    /** Statuswechsel mit Pflichtangaben. payload: {target, owner, comment, reason, confirmAcceptance, decision} */
    async transition(number, payload = {}, benutzer = null) {
      const actor = await currentUser();
      if (!actor) throw new ApiError(403, 'gh ist nicht angemeldet – keine Schreibaktion möglich');
      const target = String(payload.target || '');
      if (!STATUS_BY_KEY[target]) throw new ApiError(400, `Unbekannter Zielstatus „${target}"`, { missing: [`Unbekannter Zielstatus „${target}"`] });
      const { task, raw } = await fetchIssue(number);
      const missing = requirementsFor(task, target, payload);
      if (missing.length) throw new ApiError(400, 'Pflichtangaben fehlen', { missing });
      const labels = await repoLabels();
      const change = labelChangesFor(task, target, { hasLabel: l => labels.includes(l) });
      const n = task.number;

      const editArgs = ['issue', 'edit', String(n), '--repo', repo];
      for (const l of change.remove) editArgs.push('--remove-label', l);
      for (const l of change.add) editArgs.push('--add-label', l);
      const newOwner = payload.owner && payload.owner !== task.owner ? String(payload.owner).replace(/^@/, '') : null;
      if (newOwner) editArgs.push('--add-assignee', newOwner);
      // Der Grund stand bisher nur im Kommentar. Die Oberflaeche liest ihn aber aus
      // dem Abschnitt "## Blocker" im Issue - "Blocker-Grund fehlt" stand dann
      // neben einer Aufgabe, deren Grund gerade erst eingegeben worden war.
      let neuerBody = null;
      if (target === 'blockiert' && String(payload.reason || '').trim()) {
        neuerBody = mitBlockerAbschnitt(raw?.body || '', payload.reason);
        if (neuerBody !== (raw?.body || '')) editArgs.push('--body', neuerBody);
        else neuerBody = null;
      }
      if (change.remove.length || change.add.length || newOwner || neuerBody !== null) await gh(editArgs);

      const text = payload.comment || payload.reason || null;
      const heading = payload.decision && DECISION_LABEL[payload.decision] ? DECISION_LABEL[payload.decision] : `Status ${task.statusLabel} → ${STATUS_BY_KEY[target].label}`;
      const lines = [`Status: ${task.statusLabel} → ${STATUS_BY_KEY[target].label}`];
      if (newOwner) lines.push(`Owner: @${newOwner}`);
      if (payload.confirmAcceptance) lines.push('Akzeptanzkriterien: ausdrücklich bestätigt');
      if (change.note) lines.push(`Hinweis: ${change.note}`);
      if (benutzer?.name) lines.push(`Mitarbeiter (Control Center): ${benutzer.name}`);
      await gh(['issue', 'comment', String(n), '--repo', repo, '--body', buildComment({ actor, heading, lines, text })]);
      if (change.close) await gh(['issue', 'close', String(n), '--repo', repo]);
      if (change.reopen) await gh(['issue', 'reopen', String(n), '--repo', repo]);

      audit({ actor, benutzer: benutzer?.name || null, action: 'transition', issue: n, from: task.status, to: target, owner: newOwner, decision: payload.decision || null, labels: change });
      merke(benutzer, actor, 'Statuswechsel', `Issue #${n}: ${task.statusLabel} → ${STATUS_BY_KEY[target].label}`);
      const warn = await afterWrite();
      return { ok: true, issue: n, from: task.status, to: target, labels: change, note: [change.note, warn].filter(Boolean).join(' · ') || null };
    },

    async assign(number, payload = {}, benutzer = null) {
      const actor = await currentUser();
      if (!actor) throw new ApiError(403, 'gh ist nicht angemeldet – keine Schreibaktion möglich');
      const owner = String(payload.owner || '').replace(/^@/, '').trim();
      if (!/^[A-Za-z0-9-]{1,39}$/.test(owner)) throw new ApiError(400, 'Owner muss ein GitHub-Login sein', { missing: ['Owner (GitHub-Login) angeben'] });
      const { task, record } = await fetchIssue(number);
      const n = task.number;
      const args = ['issue', 'edit', String(n), '--repo', repo, '--add-assignee', owner];
      for (const a of record.assignees.filter(a => a !== owner)) args.push('--remove-assignee', a);
      await gh(args);
      const heading = payload.decision === 'delegate' ? DECISION_LABEL.delegate : 'Owner zugeordnet';
      const lines = [`Owner: ${task.owner ? `@${task.owner} → ` : ''}@${owner}`];
      if (benutzer?.name) lines.push(`Mitarbeiter (Control Center): ${benutzer.name}`);
      await gh(['issue', 'comment', String(n), '--repo', repo, '--body', buildComment({ actor, heading, lines, text: payload.comment || null })]);
      audit({ actor, benutzer: benutzer?.name || null, action: 'assign', issue: n, owner, decision: payload.decision || null });
      merke(benutzer, actor, 'Owner zugeordnet', `Issue #${n}: @${owner}`);
      const warn = await afterWrite();
      return { ok: true, issue: n, owner, note: warn };
    },

    async comment(number, payload = {}, benutzer = null) {
      const actor = await currentUser();
      if (!actor) throw new ApiError(403, 'gh ist nicht angemeldet – keine Schreibaktion möglich');
      const body = clip(payload.body, 6_000);
      if (!body) throw new ApiError(400, 'Kommentar ist leer', { missing: ['Kommentartext angeben'] });
      const { task } = await fetchIssue(number);
      const heading = payload.decision && DECISION_LABEL[payload.decision] ? DECISION_LABEL[payload.decision] : 'Kommentar';
      const lines = benutzer?.name ? [`Mitarbeiter (Control Center): ${benutzer.name}`] : [];
      await gh(['issue', 'comment', String(task.number), '--repo', repo, '--body', buildComment({ actor, heading, lines, text: body })]);
      audit({ actor, benutzer: benutzer?.name || null, action: 'comment', issue: task.number, decision: payload.decision || null });
      merke(benutzer, actor, 'Kommentar', `Issue #${task.number}`);
      const warn = await afterWrite();
      return { ok: true, issue: task.number, note: warn };
    },

    /** KI-Laeufe der Steuerzentrale + Provider-Ledger, read-only. */
    agentRuns() {
      const dir = stateDir || process.env.DASHBOARD_STATE_DIR || path.join(os.homedir(), 'Library/Application Support/TP AI Dashboard');
      const file = path.join(dir, 'dashboard-state.json');
      const runs = [];
      let source = null;
      try {
        const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
        source = file;
        for (const r of [saved.current, ...(saved.history || [])].filter(Boolean)) {
          runs.push({
            id: r.id, state: r.state, task: clip(r.task, 300), issue: r.issue ? { number: r.issue.number, title: r.issue.title } : null,
            startedAt: r.startedAt, finishedAt: r.finishedAt, message: clip(r.message, 300),
            progress: r.progress || null, risk: r.risk || r.result?.risk || null, taskType: r.taskType || r.result?.taskType || null,
            provider: r.result?.provider || null, costUsd: Number.isFinite(r.result?.costUsd) ? r.result.costUsd : null,
            summary: clip(r.result?.summary, 1_200), findings: Array.isArray(r.result?.findings) ? r.result.findings.length : 0,
            guard: r.result?.guard?.status || null, resultStatus: r.result?.status || null,
          });
        }
      } catch { /* keine Steuerzentrale-Daten */ }
      const ledger = ledgerPath || process.env.AI_ROUTER_USAGE_LEDGER || path.join(root, '.router/ai-usage.jsonl');
      let usage = null;
      try {
        const lines = fs.readFileSync(ledger, 'utf8').split('\n').filter(Boolean);
        usage = { requests: 0, costUsd: 0, byProvider: {}, last: null };
        for (const line of lines) {
          let e; try { e = JSON.parse(line); } catch { continue; }
          usage.requests += 1; usage.costUsd += Number(e.usage?.costUsd) || 0;
          const key = e.provider || 'unbekannt';
          usage.byProvider[key] = (usage.byProvider[key] || 0) + 1;
          if (!usage.last || (e.timestamp || '') > usage.last.at) usage.last = { at: e.timestamp, model: e.model, provider: e.provider };
        }
      } catch { /* kein Ledger */ }
      return { runs, source, usage, ledger: usage ? ledger : null };
    },

    /** Bestelluebersicht: offene Kundenbestellungen, gruppiert je Lieferant, plus Muster. */
    einkaufBestellungen() {
      const dir = privatDirPath || privatDir();
      shopifyAbgleichen(dir);
      const file = path.join(dir, 'bestelluebersicht', 'orders.json');
      // Der Export der Admin API liegt als {data:{orders:{nodes}}} vor;
      // ladeExport bringt beide Formen auf {orders, quellvarianten}. Geteiltes Modell: nur lesen.
      const { daten, modell, fehler } = bestellModellGeteilt(dir, now());
      if (!daten) return { verfuegbar: false, quelle: file, hinweis: 'orders.json fehlt - siehe operations/lib/bestelluebersicht.mjs bzw. den Export-Lauf dafuer.' };
      if (fehler) return { verfuegbar: false, quelle: file, hinweis: `orders.json konnte nicht ausgewertet werden: ${fehler.message}` };
      // "Kunde informiert" je Auftrag (Einkauf "Je Auftrag") - aus dem Auftragsverlauf, nur lesend.
      const verlauf = leseVerlauf(auftragsverlaufPfad(dir));
      const kundeInformiert = {};
      for (const [id, v] of Object.entries(verlauf)) { const k = kundeInformiertAus(v.ereignisse); if (k) kundeInformiert[id] = k; }
      const kundentermine = readJsonIfExists(path.join(dir, 'bestelluebersicht', 'kundentermine.json')) || {};
      // Gesperrte Muster (Lieferant kann nicht liefern) fuer die Ampel im Einkauf - dieselbe Regel wie
      // kundenBestellungen(). Ist die Ablage kaputt, meldet das das Musterlager; hier bleibt die Liste leer.
      let sperren = new Map();
      try { sperren = sperrStand(leseSperren(mustersperrePfad(dir))); } catch { /* siehe Musterlager */ }
      const gesperrteMuster = (modell.musterGruppen || []).flatMap(g => g.positionen || [])
        .filter(p => p.istMuster && p.sku && p.lineItemId && sperren.has(sperrSku(p.sku))).map(p => p.lineItemId);
      return { verfuegbar: true, quelle: file, exportiertAm: daten.exportiertAm || null, ...modell, kundeInformiert, kundentermine, gesperrteMuster };
    },

    /** Kundensuche: Name, E-Mail, Telefon, Bestellnummer, Strasse/Ort/PLZ - waehrend des Tippens. */
    kundenSuche({ q = '', filter = '' } = {}) {
      const dir = privatDirPath || privatDir();
      const modell = ladeBestellModell(dir);
      if (!modell) return { verfuegbar: false, quelle: path.join(dir, 'bestelluebersicht', 'orders.json'), hinweis: 'orders.json fehlt - siehe operations/lib/bestelluebersicht.mjs bzw. den Export-Lauf dafuer.' };
      const statusAlle = leseAktuellenStatus(auftragsstatusPfad(dir), modell);
      // Unter zwei Zeichen ist die Suche kein Tor mehr, sondern die volle
      // Kundenliste (Inhabervorgabe) - gefiltert/sortiert wie alleKunden().
      // Ab zwei Zeichen bleibt es Freitextsuche, mit demselben Filter drauf.
      const q2 = String(q ?? '').trim();
      // Ungefiltert: Grundlage fuer die Liste (Suche) und fuer die Zahlen auf den Filterknoepfen.
      const ungefiltert = q2.length >= 2
        ? sucheKunden(modell, q2, { statusAlle, einkaufText: this._positionSuchtext() }).map(k => kundenListenEintrag(k, { statusAlle }))
        : kundenIndex(modell, { statusAlle }).map(k => kundenListenEintrag(k, { statusAlle }));
      const roh = q2.length >= 2 ? ungefiltert.filter(passtZuKundenFilter(filter)) : alleKunden(modell, { statusAlle, filter });
      const stamm = stammKontakte(dir);
      // Additiv: der dringendste naechste Schritt je Kunde (Zeitleiste) - fuer Listen und die Heute-Seite.
      const zl = zeitleisten(dir, modell, statusAlle);
      const auftraegeJeKunde = new Map(kundenIndex(modell, { statusAlle }).map(k => [k.key, k.auftraege]));
      const ausBestellungen = roh.map(t => ({ ...t, naechsterSchritt: kundenSchritt(auftraegeJeKunde.get(t.key), zl) })).map((t) => {
        if (t.telefon && t.telefon !== '–') return t;
        const k = stamm.get(`mail:${String(t.email || '').toLowerCase()}`) || stamm.get(`name:${String(t.name || '').toLowerCase()}`);
        if (!k?.telefon) return t;
        return { ...t, telefon: k.telefon, telefonQuelle: k.telefonQuelle || 'kundenstamm' };
      });
      // Kunden aus Shopify, zu denen es hier keine Bestellung gibt, gehoeren
      // trotzdem in die Liste - sonst fehlen sie am Telefon.
      const alleKeys = new Set(ausBestellungen.map(t => t.key));
      const nurStamm = stammOhneBestellung(dir, alleKeys)
        .filter(passtZuKundenFilter(filter))
        .filter(t => q2.length < 2 || kontaktPasst([t.name, t.email, t.telefon, t.ort], q2));
      const treffer = [...ausBestellungen, ...nurStamm];
      // Zahlen je Filterknopf (Inhaber 07.12.2026) - dieselbe Filterlogik wie die Liste, zur aktuellen Suche.
      const stammAlle = stammOhneBestellung(dir, new Set(kundenIndex(modell, { statusAlle }).map(k => k.key)))
        .filter(t => q2.length < 2 || kontaktPasst([t.name, t.email, t.telefon, t.ort], q2));
      const zahlen = Object.fromEntries(KUNDEN_FILTER.map(f => [f || 'alle',
        ungefiltert.filter(passtZuKundenFilter(f)).length + stammAlle.filter(passtZuKundenFilter(f)).length]));
      // `ohneBestellungen`: gueltiger, aber leerer Export. Die Ladenpost haelt Bestellmails dann an wie bei fehlender Datei.
      return { verfuegbar: true, treffer, gesamt: treffer.length, zahlen, ...(modell.auftraege?.length || modell.testauftraege?.length ? {} : { ohneBestellungen: true }) };
    },

    /** Kunden-Detailansicht: Kontakt, Anschriften, alle Bestellungen mit Positionen. */
    kundenDetail({ key: linkWert = '' } = {}) {
      const dir = privatDirPath || privatDir();
      shopifyAbgleichen(dir);
      const modell = ladeBestellModell(dir);
      if (!modell) return { verfuegbar: false, quelle: path.join(dir, 'bestelluebersicht', 'orders.json'), hinweis: 'orders.json fehlt.' };
      const statusAlle = leseAktuellenStatus(auftragsstatusPfad(dir), modell);
      // Links tragen nur den Kurzwert (lib/kunden-linkwert.mjs), alte Links noch den Klartext.
      const key = istKundenLinkWert(linkWert)
        ? kundenSchluesselZu(linkWert, [...kundenIndex(modell, { statusAlle }).map(k => k.key), ...stammOhneBestellung(dir, new Set()).map(k => k.key)])
        : linkWert;
      if (key === null) return { verfuegbar: false, hinweis: 'Kunde nicht gefunden - Bestelldaten evtl. inzwischen aktualisiert.' };
      const gefunden = findeKunde(modell, key, { statusAlle });
      if (gefunden) {
        // Additiv je Bestellung: auftragsart, verlauf, verlaufNotizen, naechsterSchritt (operations/lib/auftragsverlauf.mjs).
        const zl = zeitleisten(dir, modell, statusAlle);
        const kunde = { ...gefunden, auftraege: gefunden.auftraege.map(a => ({ ...a, ...kettelFelder(a, statusAlle), ...zeitleistenFelder(zl.get(a.id)), ...versandFelder(a, statusAlle) })), naechsterSchritt: kundenSchritt(gefunden.auftraege, zl) };
        return { verfuegbar: true, kunde };
      }
      // Kunde aus dem Shopify-Stamm ohne Bestellung in dieser Datei: die
      // Akte zeigt dann Kontakt und Anschrift statt einer Fehlermeldung.
      const ausStamm = stammOhneBestellung(dir, new Set()).find(k => k.key === key);
      if (!ausStamm) return { verfuegbar: false, hinweis: 'Kunde nicht gefunden - Bestelldaten evtl. inzwischen aktualisiert.' };
      const roh = (readJsonIfExists(path.join(dir, 'kunden', 'kunden.json'))?.kunden ?? [])
        .find(k => (k.email && `email:${String(k.email).toLowerCase()}` === key) || (k.name && `name:${String(k.name).toLowerCase()}` === key));
      return {
        verfuegbar: true,
        nurStammdaten: true,
        kunde: {
          key,
          kunde: { name: ausStamm.name, email: ausStamm.email || '–', telefon: ausStamm.telefon || '–' },
          lieferadresse: roh?.anschrift || null,
          rechnungsadresse: null,
          auftraege: [],
          anzahlBestellungen: ausStamm.anzahlBestellungen,
          gesamtumsatz: ausStamm.gesamtumsatz,
          waehrung: ausStamm.waehrung,
          nurTestbestellungen: false,
          fortschritt: ausStamm.fortschritt,
          hinweis: ausStamm.anzahlBestellungen > 0
            ? `Shopify fuehrt ${ausStamm.anzahlBestellungen} Bestellung(en) - sie liegen ausserhalb der hier exportierten Daten.`
            : 'Noch keine Bestellung.',
        },
      };
    },

    /** Vollstaendige Bestelluebersicht (eine Zeile je Bestellung) fuer die Tabellenansicht - Sortierung/Filter/Suche laufen im Browser, das lokale Datenvolumen ist klein. */
    kundenBestellungen() {
      const dir = privatDirPath || privatDir();
      shopifyAbgleichen(dir);
      const modell = ladeBestellModell(dir);
      if (!modell) return { verfuegbar: false, quelle: path.join(dir, 'bestelluebersicht', 'orders.json'), hinweis: 'orders.json fehlt.' };
      const statusAlle = leseAktuellenStatus(auftragsstatusPfad(dir), modell);
      const rueckrufeAlle = leseRueckrufe(rueckrufePfad(dir));
      const zl = zeitleisten(dir, modell, statusAlle);
      let katalog = [];
      try { katalog = this._lexikonProdukte(); } catch { /* Optionale Kaufquelle unlesbar: keine Links, Bestellliste bleibt nutzbar. */ }
      const haken = leseBestellmarken(bestellmarkenPfad(dir));
      const lieferzeitAnfragen = leseLieferzeitanfragen(lieferzeitanfragenPfad(dir));
      const musterAutomatik = musterAutomatikAnzeige(dir, { modell, statusAlle, stammdaten: leseStammdaten(stammdatenPfad(dir)) }, katalog, now());
      // Packstation als Beleg fuers Aufraeumen (#1698); ist ihre Ablage kaputt, fehlt nur dieser Beleg.
      let packen = null;
      try { packen = leseMusterPackStand(musterPackenPfad(dir)); } catch { /* Fehler meldet die Packstation selbst. */ }
      const jetzt = now().getTime();
      // Gesperrte Muster je Bestellung fuers To-do "Kunde informieren"; ist die Ablage kaputt, meldet das das Musterlager.
      const sperre = sperrBereinigung(dir, statusAlle);
      const gesperrteMuster = z => sperre.ids(z.auftrag);
      const ohneMail = ohneMailJeBestellung(dir, now());
      const zeilen = bestellliste(modell, { statusAlle, rueckrufeAlle }).map(sperre.zeile).map(z => ({ ...z, auftrag: z.auftrag ? { ...z.auftrag, ...kettelFelder(z.auftrag, statusAlle) } : z.auftrag, gesperrteMuster: gesperrteMuster(z), ohneBestellmail: ohneMail.get(z.orderId) || null, musterAutomatik: musterAutomatik.auftraege[z.orderId] || null, abgehakt: haken[z.orderId] || null, lieferzeitAnfrage: lieferzeitAnfragen[z.orderId] || null, musterKaufLinks: musterKaufLinks(z.auftrag?.positionen, katalog), ...zeitleistenFelder(zl.get(z.orderId)), ...versandFelder(z.auftrag, statusAlle) }));
      // Liefertermin mit dem Kunden (Speditionsware): Stand fuer die Ampel der Zeile (termin_offen).
      // Lieferzeit laut Produktseite je Warenposition (Lexikon): die Bestellliste gleicht sie mit dem Termin der
      // Auftragsbestaetigung ab (lib/lieferzeit-abgleich.mjs). Fehlt das Lexikon, fehlt nur dieser Abgleich.
      const shopLieferzeit = new Map(katalog.filter(p => typeof p?.lieferzeit === 'string' && p.handle).map(p => [p.handle, p.lieferzeit]));
      for (const z of zeilen) { const je = shopLieferzeitJePosition(z.auftrag?.positionen, h => shopLieferzeit.get(h)); if (Object.keys(je).length) z.shopLieferzeit = je; }
      const terminStaende = this._terminStaende(dir, modell);
      for (const z of zeilen) { const t = terminStaende.get(String(z.orderId)); const g = ampelGrundTermin(t?.stand); if (g) z.terminOffen = { stufe: g.stufe, wort: g.stufe === 'rot' ? 'Termin überfällig' : 'Termin offen', handgriff: g.text, tage: t.stand.alterTage, titel: 'Speditionsware direkt zum Kunden' }; }
      // AB ohne unsere Nummer, deren Inhalt zu dieser Bestellung passt (w-505): nur ein Hinweis mit Knopf an der Zeile
      // (lib/bestell-zusatzgruende.mjs, ab_passt). Zusatz: sind die Belege nicht lesbar, fehlt nur dieser Hinweis.
      try { const v = this._abVorschlaege(); for (const z of zeilen) if (v[z.orderId] && !z.storniert && !z.testbestellung) z.abVorschlag = v[z.orderId]; } catch { /* Fehler der Belegablage meldet der Belegdienst */ }
      // lagerwareFehler: beschaedigte Regeldatei (operations/lib/lagerware.mjs) - Heute sagt es laut.
      return { verfuegbar: true, lagerwareFehler: modell.lagerwareFehler || null, ratgeberVorlagen: [...RATGEBER.map(r => ({ schluessel: r.schluessel, titel: ratgeberKurzTitel(r) })), ...BEWERTUNGSKARTEN.map(k => ({ schluessel: k.schluessel, titel: k.titel }))], musterAutomatik: { aktiv: musterAutomatik.aktiv, hinweis: musterAutomatik.hinweis }, zeilen: zeilen.map(z => ({ ...z, aufraeumen: aufraeumFall(z, { jetzt, packen }) })) };
    },

    /**
     * Lieferzeit im Shop gegen die Termine der Auftragsbestaetigungen, je Produkt (`npm run -s belege -- lieferzeiten`).
     * Rein lesend, nur Produkte und Bestellnummern.
     */
    lieferzeitBericht() {
      const b = this.kundenBestellungen();
      if (!b.verfuegbar) return { verfuegbar: false, positionen: 0, produkte: [], text: b.hinweis || 'Bestelldaten fehlen.' };
      return { verfuegbar: true, ...lieferzeitBericht(b.zeilen) };
    },

    /** Rein lesende Aggregate, ohne Kundennamen oder zweite Bestellablage. */
    kundenMusterwirkung(benutzer = null) {
      const dir = privatDirPath || privatDir();
      const datei = path.join(dir, 'bestelluebersicht', 'orders.json');
      const daten = readJsonGecacht(datei);
      if (!daten) {
        if (leseFehler(datei)) throw new ApiError(500, 'Die Bestelldaten für die Musteranalyse sind nicht lesbar. Bitte die Datenquelle prüfen.');
        return { verfuegbar: false, hinweis: 'Die Bestelldaten für die Musteranalyse fehlen. Bitte die Bestelldaten aktualisieren.' };
      }
      let wirtschaft = null;
      if (benutzer?.rolle === 'inhaber' && darfOnlineshop(benutzer)) {
        try {
          wirtschaft = this.onlineshopGewinn(benutzer, daten)?.musterBasis ?? null;
        } catch { /* Die Quoten bleiben auch ohne Kostenquellen lesbar. */ }
      }
      return musterwirkung(daten, { jetzt: now(), wirtschaft });
    },

    /** Bestellung abhaken bzw. Haken zuruecknehmen - gemeinsam fuer alle, ohne Shopify-Buchung. */
    bestellungAbhaken({ orderId, erledigt } = {}, { benutzer = null } = {}) {
      const dir = privatDirPath || privatDir();
      if (typeof orderId !== 'string' || !orderId.trim() || orderId.length > 200) throw new ApiError(400, 'Bestellkennung fehlt.');
      const ergebnis = setzeBestellhaken(bestellmarkenPfad(dir), orderId, { erledigt: Boolean(erledigt), von: benutzer?.name || benutzer?.kuerzel || 'Inhaber' });
      merke(benutzer, null, 'Bestellung abgehakt', `${orderId}: ${erledigt ? 'erledigt' : 'zurückgenommen'}`);
      return { ok: true, ...ergebnis };
    },

    /** "Lieferzeit angefragt" setzen, ergaenzen oder zuruecknehmen - rein lokal, ohne Shopify (Inhaber 08.12.2026). */
    bestellungLieferzeitAnfrage({ orderId, angefragt, weg = 'beide', antwort = '' } = {}, { benutzer = null } = {}) {
      const dir = privatDirPath || privatDir();
      if (typeof orderId !== 'string' || !orderId.trim() || orderId.length > 200) throw new ApiError(400, 'Bestellkennung fehlt.');
      if (typeof weg !== 'string' || (antwort !== null && typeof antwort !== 'string')) throw new ApiError(400, 'Weg oder Antwort ungültig.');
      let ergebnis;
      try {
        ergebnis = setzeLieferzeitanfrage(lieferzeitanfragenPfad(dir), orderId, { angefragt: Boolean(angefragt), weg, antwort: antwort || '', von: benutzer?.name || benutzer?.kuerzel || 'Inhaber' });
      } catch (e) {
        // Eingabefehler sind 400; eine beschaedigte Ablage bleibt ein Serverfehler mit Hinweis auf die Sicherung.
        if (/Unbekannter Weg|zu lang|Keine Bestellung/.test(e.message)) throw new ApiError(400, e.message);
        throw e;
      }
      merke(benutzer, null, 'Lieferzeit angefragt', `${orderId}: ${angefragt ? weg : 'zurückgenommen'}`);
      return { ok: true, ...ergebnis };
    },

    /**
     * Kurz-Ratgeber zur Bestellung als PDF zum Ausdrucken und Beilegen, Bestellnummer, Produkt,
     * Mass und Datum schon eingetragen. Rein lesend; Chromium startet erst beim Klick.
     */
    async kundenRatgeberDruck({ orderId = '' } = {}) {
      if (typeof orderId !== 'string' || !orderId.trim() || orderId.length > 200) throw new ApiError(400, 'Bestellkennung fehlt.');
      const dir = privatDirPath || privatDir();
      const liste = exportOrders(readJsonGecacht(path.join(dir, 'bestelluebersicht', 'orders.json')));
      if (!liste) throw new ApiError(503, 'Die Bestelldaten fehlen oder sind nicht lesbar. Bitte die Daten aktualisieren.');
      const bestellung = liste.find(o => o?.id === orderId);
      if (!bestellung) throw new ApiError(404, 'Bestellung nicht in den aktuellen Bestelldaten gefunden.');
      const teile = ratgeberFuerBestellung(bestellung);
      if (!teile.length) throw new ApiError(404, 'Zu dieser Bestellung gibt es keinen Ratgeber – sie enthält nur Muster oder Zubehör.');
      const html = ratgeberHtml(teile, { titel: `Ratgeber zu Bestellung ${bestellung.name} – Teppich Paradies` });
      const drucken = ratgeberPdf || (async h => {
        const { mitBrowser, seitenAlsPdf } = await import('../domains/shopify/ratgeber-pdf/pdf.mjs');
        return (await mitBrowser(page => seitenAlsPdf(page, h))).pdf;
      });
      return { inhalt: await drucken(html), typ: 'application/pdf', name: `Ratgeber ${String(bestellung.name || '').replace(/^#/, '')}.pdf` };
    },

    /** Leere Druckvorlage eines Ratgebers (dieselbe Datei wie in Shopify), ohne Bestellbezug. */
    kundenRatgeberVorlage({ schluessel = '' } = {}) {
      // Bewertungskarte fuers Warenpaket (scripts/bewertungskarte-pdf.mjs), liegt bei den Druckvorlagen.
      const karte = BEWERTUNGSKARTEN.find(k => k.schluessel === schluessel);
      if (karte) return { inhalt: fs.readFileSync(path.join(RATGEBER_ORDNER, 'pdf', karte.datei)), typ: 'application/pdf', name: `${karte.titel}.pdf` };
      const r = RATGEBER.find(x => x.schluessel === schluessel);
      if (!r) throw new ApiError(404, 'Diesen Ratgeber gibt es nicht.');
      return { inhalt: fs.readFileSync(path.join(RATGEBER_ORDNER, 'pdf', r.datei)), typ: 'application/pdf', name: `Ratgeber ${ratgeberKurzTitel(r)}.pdf` };
    },

    /**
     * Begleitblatt direkt am Mac drucken (04.12.2026): dasselbe PDF wie kundenMusterBegleitblatt, per `lp` an den
     * Standarddrucker (oder TP_BEGLEITBLATT_DRUCKER). Kein Tab, kein Druckdialog - auch vom Handy aus kommt das
     * Blatt am Mac heraus. Bucht nichts.
     */
    async kundenMusterBegleitblattDrucken({ nummern = '' } = {}, benutzer = null) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Dieser Zugang darf nicht drucken.');
      const { ausgelassen, inhalt } = await this.kundenMusterBegleitblatt({ nummern });
      if (!inhalt) return { ok: true, gedruckt: 0, ausgelassen };
      const drucker = typeof env.TP_BEGLEITBLATT_DRUCKER === 'string' && env.TP_BEGLEITBLATT_DRUCKER.trim() ? env.TP_BEGLEITBLATT_DRUCKER.trim() : null;
      const drucken = papierDruck || (async (pdf, ziel) => {
        const datei = path.join(os.tmpdir(), `tp-begleitblatt-${process.pid}-${Date.now()}.pdf`);
        fs.writeFileSync(datei, pdf);
        try { await execFileP('lp', [...(ziel ? ['-d', ziel] : []), '-o', 'media=A4', datei], { timeout: 30_000 }); }
        finally { fs.rmSync(datei, { force: true }); }
      });
      try { await drucken(inhalt, drucker); }
      catch (e) { throw new ApiError(502, `Drucker nicht erreichbar: ${e.stderr || e.message}`.trim()); }
      merke(benutzer, null, 'Begleitblatt gedruckt', nummern.split(',').map(n => `#${n}`).join(', '));
      return { ok: true, gedruckt: nummern.split(',').length - ausgelassen.length, ausgelassen };
    },

    /**
     * A4-Begleitblaetter fuer die genannten Umschlaege als ein PDF. `nummern` sind Bestellnummern ohne "#",
     * damit kein Kundenbezug in der Adresse steht. Rein lesend; Chromium startet erst beim Klick.
     * Ein Umschlag ohne sichere Kaufseite wird ausgelassen und gemeldet, die uebrigen kommen trotzdem.
     */
    async kundenMusterBegleitblatt({ nummern = '' } = {}) {
      if (typeof nummern !== 'string' || !/^\d{1,10}(,\d{1,10}){0,99}$/.test(nummern)) throw new ApiError(400, 'Bestellnummer fehlt oder es sind zu viele auf einmal.');
      const gewuenscht = new Set(nummern.split(','));
      let liste = this.kundenMusterPacken();
      if (!liste.verfuegbar) throw new ApiError(503, liste.hinweis);
      // Schon gepackt und aus der Packliste raus: das Blatt laesst sich trotzdem nachdrucken.
      const offen = new Set(liste.kunden.flatMap(k => k.bestellungen.map(b => String(b.orderName).replace(/^#/, ''))));
      const fehlen = [...gewuenscht].filter(n => !offen.has(n));
      if (fehlen.length) liste = { ...liste, kunden: [...liste.kunden, ...this.kundenMusterPacken({ nachdruck: new Set(fehlen) }).kunden] };
      const dir = privatDirPath || privatDir();
      const positionen = new Map((exportOrders(readJsonGecacht(path.join(dir, 'bestelluebersicht', 'orders.json'))) || [])
        .flatMap(o => (Array.isArray(o.lineItems) ? o.lineItems : o.lineItems?.nodes || o.lineItems?.edges?.map(e => e.node) || []))
        .map(p => [p.id, p]));
      // Lexikon statt Shop-Abfragen: Der Shop weist schnelle Serien ab, gerade beim Sammeldruck.
      const katalog = this._lexikonProdukte();
      if (!katalog.length) throw new ApiError(503, 'Die Produktdaten fehlen. Bitte „Jetzt aktualisieren“ und danach erneut drucken.');
      const produkte = new Map(katalog.map(p => [p.handle, p]));
      const umschlaege = [];
      const ausgelassen = [];
      // Packreihenfolge der Liste, nicht die der Anfrage: so liegen Blaetter und Umschlaege gleich.
      for (const k of liste.kunden) {
        const nr = k.bestellungen.map(b => b.orderName);
        if (!nr.some(n => gewuenscht.has(String(n).replace(/^#/, '')))) continue;
        try {
          if (k.direktversand) {
            // Gemischte Bestellung: das Blatt gehoert zu unserem Umschlag, der Direktteil braucht keins.
            if (liste.kunden.some(o => !o.direktversand && o.bestellungen.some(b => nr.includes(b.orderName)))) continue;
            throw new BlattFehler('Die Muster gehen direkt vom Hersteller an den Kunden.');
          }
          // Gesperrte Muster kommen nicht in den Umschlag, also auch nicht aufs Blatt.
          const muster = k.muster.filter(x => x.anzahl !== 0 && !x.gesperrt).map(m => musterZiel(m, positionen.get(m.lineItemId), produkte));
          if (!muster.length) throw new BlattFehler('In diesem Umschlag liegt kein Muster mehr.');
          umschlaege.push({ nummern: nr, name: blattName(k.name), nah: istNah(k.adresse?.plz), muster,
            tag: new Date(k.bestellungen[0].datum).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }) });
        } catch (e) {
          if (!(e instanceof BlattFehler)) throw e;
          ausgelassen.push({ nummer: nr.join(' / '), grund: e.message });
        }
      }
      if (!umschlaege.length && !ausgelassen.length) throw new ApiError(404, 'Dieser Umschlag steht nicht mehr in der Packliste. Bitte neu laden.');
      let pdf = null;
      if (umschlaege.length) {
        let whatsapp;
        try { whatsapp = whatsappNummer(readJsonIfExists(path.join(dir, 'muster-begleitblatt', 'einstellungen.json'))?.whatsapp); }
        catch (e) { throw new ApiError(500, e.message); }
        // Stand des Monatslaufs: dieselben Zahlen wie im Shop. Der Pflichtsatz steht in der Vorlage direkt darunter.
        const bewertung = bewertungText(readJsonIfExists(path.join(dir, 'google-bewertung', 'status.json'))?.meldung);
        const html = blaetterHtml(umschlaege, { whatsapp, bewertung, ...(begleitblattQr ? { qr: begleitblattQr } : {}) });
        const drucken = begleitblattPdf || (async h => (await import('../domains/shopify/muster-begleitblatt/pdf.mjs')).blaetterAlsPdf(h));
        const ergebnis = await drucken(html);
        pdf = ergebnis.pdf;
        for (const nummer of ergebnis.zuVoll) {
          const u = umschlaege.find(x => x.nummern[0] === nummer);
          ausgelassen.push({ nummer: u.nummern.join(' / '), grund: 'Der Text passt nicht auf das Blatt.' });
        }
      }
      if (!pdf) throw new ApiError(422, ausgelassen.map(a => `${a.nummer}: ${a.grund}`).join(' '));
      const name = gewuenscht.size === 1 ? `Begleitblatt ${[...gewuenscht][0]}.pdf` : 'Begleitblaetter.pdf';
      return { inhalt: pdf, typ: 'application/pdf', name, ausgelassen };
    },

    /** Rein intern und lesend: weder Shopify-Abgleich noch Kundendaten im Etikett. */
    kundenMusteretiketten(orderId) {
      if (typeof orderId !== 'string' || !orderId.trim() || orderId.length > 200) throw new ApiError(400, 'Bestellkennung fehlt.');
      const dir = privatDirPath || privatDir();
      const modell = ladeBestellModell(dir);
      if (!modell) throw new ApiError(503, 'Die Bestelldaten fehlen oder sind nicht lesbar. Bitte die Daten aktualisieren.');
      const auftrag = [...(modell.auftraege || []), ...(modell.testauftraege || [])].find(a => a.id === orderId);
      if (!auftrag) throw new ApiError(404, 'Bestellung nicht in den aktuellen Bestelldaten gefunden.');
      const status = leseAktuellenStatus(auftragsstatusPfad(dir), modell);
      const orderName = String(auftrag.name || orderId);
      let druckliste;
      try { druckliste = leseMusterDruckliste({ privatDir: dir }); }
      catch (e) { if (e instanceof MusterDrucklisteFehler) throw new ApiError(e.status, e.message); throw e; }
      const produkte = new Map(this._lexikonProdukte().map(p => [p.handle, p]));
      const zeilen = musteretikettenFuerAuftrag(auftrag, produkte).map(z => {
        const quelle = { art: 'musterbestellung', orderId, orderName, lineItemId: z.lineItemId, bestellmenge: z.bestellmenge };
        const alt = druckliste.eintraege.find(e => e.quelle?.orderId === orderId && e.quelle.lineItemId === z.lineItemId);
        const schonRaus = ['raus', 'erledigt'].includes(status[positionKey(orderId, z.lineItemId)]?.status);
        const vormerkstatus = !alt ? 'nicht_vorgemerkt' : gleicheBestellungsVormerkung(alt, { quelle, etikett: z.etikett }) ? alt.status : 'geaendert';
        return { ...z, anzahl: schonRaus ? 0 : z.anzahl, vormerkstatus,
          ...(vormerkstatus === 'geaendert' ? { hinweis: 'Bestellung oder Produktdaten wurden seit dem Vormerken geändert. Bitte die Druckliste prüfen.' }
            : schonRaus ? { hinweis: 'Dieses Muster ist bereits an den Kunden raus.' } : {}) };
      });
      const gesperrt = auftrag.storniert ? 'Diese Bestellung ist storniert. Keine neuen Aufkleber vormerken.'
        : String(auftrag.erfuellt).toUpperCase() === 'FULFILLED' || !zeilen.some(z => z.anzahl !== 0)
          ? 'Für diese Bestellung sind keine offenen Muster mehr vorzubereiten.' : null;
      return { verfuegbar: true, intern: true, orderId, orderName, gesperrt, zeilen };
    },

    /**
     * Kunden → Muster packen (#1572): offene, bezahlte Musterbestellungen je Kunde, rein lesend.
     * Anschriften kommen nur aus dem privaten Bestellexport; Shopify wird nicht gefragt.
     */
    /**
     * `nachdruck` (Bestellnummern ohne "#"): baut nur die Umschlaege dieser Bestellungen neu, als waeren sie offen -
     * fuer das Begleitblatt, wenn es beim Packen vergessen wurde. Bestellungen mit gemeinsamer Packmarke kommen mit.
     */
    kundenMusterPacken({ nachdruck = null } = {}) {
      const dir = privatDirPath || privatDir();
      let modell = ladeBestellModell(dir);
      if (!modell) return { verfuegbar: false, hinweis: 'Die Bestelldaten fehlen. Bitte „Jetzt aktualisieren“ und danach erneut öffnen.' };
      const status = leseAktuellenStatus(auftragsstatusPfad(dir), modell);
      let stand;
      try { stand = leseMusterPackStand(musterPackenPfad(dir)); } catch (e) { throw new ApiError(500, e.message); }
      // Der Lagerstand haengt nicht aufzaehlbar am Modell und ginge beim Umbauen fuer den Nachdruck verloren.
      const lagerStand = modell.musterlagerStand;
      if (nachdruck) {
        const ids = new Set((modell.auftraege || []).filter(a => nachdruck.has(String(a.name || '').replace(/^#/, ''))).map(a => String(a.id)));
        // Gemeinsam gepackte Bestellungen (Packmarke "id1,id2") gehoeren auf dasselbe Blatt.
        for (const k of [...Object.keys(stand.gepackt || {}), ...Object.keys(stand.gedruckt || {})]) {
          const teil = k.split(',');
          if (teil.some(id => ids.has(id))) teil.forEach(id => ids.add(id));
        }
        modell = { ...modell, auftraege: (modell.auftraege || []).filter(a => ids.has(String(a.id))).map(a => ({ ...a, offen: true, erfuellt: null,
          // Nach dem Versand ist die offene Menge 0; fuers Blatt zaehlt, was bestellt wurde.
          positionen: (a.positionen || []).map(p => ({ ...p, menge: p.mengeBestellt ?? p.menge })) })) };
      }
      // Lieferantennamen nur aus den privaten Stammdaten; ohne Eintrag bleibt das Kuerzel.
      const stammdaten = leseStammdaten(stammdatenPfad(dir));
      const katalog = this._lexikonProdukte();
      // Warum die Automatik ein Muster zurueckhaelt - stand bis 03.11. nur unter den Bestellungen.
      const automatik = musterAutomatikAnzeige(dir, { modell, statusAlle: status, stammdaten }, katalog, now());
      // Gesperrte Muster kommen nicht (w-210). Eine kaputte Ablage legt die Packstation nicht lahm, die Seite sagt es aber.
      let sperren = new Map(), sperrenFehler = null;
      try { sperren = sperrStand(leseSperren(mustersperrePfad(dir))); } catch (e) { sperrenFehler = e.message; logFehler('mustersperre', `Packstation: ${sperrenFehler}`); }
      // Ersatz fuer gesperrte Muster (09.11.): Farben desselben Produkts, die im Musterlager frei liegen. Das Lager
      // wird nur gelesen, wenn ein gesperrtes Muster danach fragt; ein beschaedigtes Lager heisst "kein Ersatz".
      let lagerFrei = null;
      const ersatzVon = (handle, p) => {
        const ziel = this._musterlagerProdukt(handle);
        if (!ziel || !lagerStand) return [];
        try { lagerFrei ??= lagerFreiJeSchluessel(leseLager(musterlagerPfad(dir)), lagerStand); } catch { return []; }
        const kurz = lagerKurzTitel(ziel.produkt.titel);
        return lagerErsatzAusLager(ziel.farben, lagerFrei, musterSchluessel(p)).map(e => ({ ...e, produkt: kurz }));
      };
      const liste = musterPackliste({
        auftraege: modell.auftraege || [],
        // Mit Ausgelaufenem: die Zeile eines Musters, dessen Produkt inzwischen archiviert ist, sagt dann "ausgelaufen".
        produkte: new Map(this._lexikonMitArchiv().map(p => [p.handle, p])),
        ersatzVon,
        // Grund samt Beginn: haengt ein Muster laenger, ist es in der Packstation rot wie das To-do auf Heute.
        automatikFallVon: (orderId, lineItemId) => automatik.auftraege[orderId]?.klaeren.find(e => e.lineItemIds?.includes(lineItemId)) || null,
        sperreVon: p => { const k = musterSchluessel(p); return k ? sperren.get(`M-${k}`) || null : null; },
        // Ganzer Eintrag: Bestelldatum und "Musterautomatik" fuer die Anmerkung beim Warten.
        // Beim Nachdruck zaehlt kein Versandstand: sonst gilt das Muster als fertig und faellt heraus.
        eintragVon: (orderId, lineItemId) => { const e = status[positionKey(orderId, lineItemId)] || null; return nachdruck && e ? { ...e, status: null } : e; },
        schluesselVon: kundenSchluessel,
        gepackt: stand.gepackt, haken: stand.haken, klaeren: stand.klaeren, gedruckt: stand.gedruckt, gefragt: stand.gefragt,
        // Ein Umschlag mit rotem Versandhinweis ist selbst rot (Ampel).
        versandProbleme: stand.versandProbleme,
        lieferantVon: id => stammdatenFuer(stammdaten, id).name,
        lieferzielVon: id => stammdaten.lieferanten?.[id]?.muster?.lieferung || null,
        jetzt: now(),
      });
      try {
        const gespeicherte = leseGrossbriefe(grossbriefPfad(dir));
        // Musterkontakt je Lieferant der offenen Umschlaege, fuer den Entwurf "nachhaken" (nur private Stammdaten).
        const lieferantenKontakte = Object.fromEntries([...new Set(liste.kunden.flatMap(k => k.muster.map(m => m.lieferantId)).filter(Boolean))].map(id => {
          const s = stammdatenFuer(stammdaten, id);
          return [id, { name: s.name || s.anzeigename || `Lieferant ${id}`, mail: s.muster?.mail || null, telefon: s.muster?.telefon || null, kundennummer: s.kundennummer && s.kundennummer !== 'UNGEKLAERT' ? s.kundennummer : null }];
        }));
        return { verfuegbar: true, ...liste, lieferantenKontakte, ...(sperrenFehler ? { sperrenFehler } : {}),
          kunden: liste.kunden.map(k => ({ ...k, grossbrief: grossbriefStand(k, gespeicherte) })),
          versandProbleme: Object.entries(stand.versandProbleme || {}).map(([packSchluessel, e]) => ({ packSchluessel, orderIds: e.orderIds || [], bestellungen: e.bestellungen || [], meldung: e.problem || 'Ergebnis unbekannt', am: e.problemAm || null })) };
      } catch (e) { throw new ApiError(500, e.message); }
    },

    /**
     * Muster packen schreiben - nur lokal, ohne Versandbuchung. Ueber HTTP kommt "gepackt: true" nie hier
     * an, sondern geht durch kundenMusterGepacktVerschicken (Gepackt = verschickt, 06.11.2026). `aktion`:
     *   gepackt  { gepackt: bool }                 Umschlag gepackt / zuruecknehmen (Standard);
     *            mit { alleEingelegt: true, lineItemIds } zugleich alle noch offenen Muster abhaken -
     *            nur, wenn die Seite genau diese offenen Muster gezeigt hat
     *   haken    { lineItemIds: [...], an: bool }  Muster ueberklebt und eingelegt
     *   klaeren  { klaeren: bool, notiz? }         unvollstaendig -> zu klaeren (fehlend = alle
     *            nicht abgehakten Muster, vom Server bestimmt) bzw. "Fehlendes ist da"
     *   gedruckt { gedruckt: bool, seit? }         Aufkleber und Adresse gedruckt: Umschlag vorbereitet,
     *            wartet auf Muster (fuer alle Geraete). `seit` (ISO, hoechstens 30 Tage alt) uebernimmt
     *            einen frueheren Druckzeitpunkt; nicht fuer gepackte Umschlaege
     *   gefragt  { gefragt: bool }                 Kunde gefragt, ob er die Muster noch moechte (15.12.2026): wer und
     *            wann; nicht fuer gepackte Umschlaege
     */
    kundenMusterPackenSetzen(payload = {}, benutzer = null) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Dieser Zugang darf Muster packen nur ansehen.');
      const pk = typeof payload?.packSchluessel === 'string' ? payload.packSchluessel.trim() : '';
      if (!pk) throw new ApiError(400, 'Kein Kunde angegeben.');
      const aktion = payload.aktion ?? 'gepackt';
      if (aktion === 'grossbrief') {
        const kunde = (this.kundenMusterPacken().kunden || []).find(k => k.packSchluessel === pk);
        if (!kunde || kunde.grossbrief.kontext !== payload.kontext) throw new ApiError(409, 'Bestellungen, Muster oder Adresse haben sich geändert. Bitte neu öffnen.');
        try {
          return { ok: true, grossbrief: speichereGrossbrief(grossbriefPfad(privatDirPath || privatDir()), kunde.grossbrief.kontext, payload.version, payload.messung, { von: benutzer?.name || benutzer?.kuerzel || 'Inhaber', jetzt: now() }) };
        } catch (e) { throw new ApiError(e instanceof GrossbriefSpeicherFehler ? e.status : 500, e.message); }
      }
      if (!['gepackt', 'haken', 'klaeren', 'gedruckt', 'gefragt'].includes(aktion)) throw new ApiError(400, 'Unbekannte Aktion.');
      const wert = aktion === 'gepackt' ? payload.gepackt : aktion === 'haken' ? payload.an : aktion === 'gedruckt' ? payload.gedruckt : aktion === 'gefragt' ? payload.gefragt : payload.klaeren;
      if (typeof wert !== 'boolean') throw new ApiError(400, `Angabe „${aktion === 'haken' ? 'an' : aktion}“ fehlt.`);
      const liste = this.kundenMusterPacken();
      const kunde = (liste.kunden || []).find(k => k.packSchluessel === pk);
      // Nur, was gerade in der Liste steht: eine veraltete Seite darf keinen fremden Stand schreiben.
      if (!kunde) throw new ApiError(409, 'Diese Bestellungen stehen nicht mehr so in der Liste. Bitte neu laden.');
      // Direktversand: bei uns liegt nichts - keine Haken, kein "gepackt", kein Druckvermerk, keine Klaerung.
      if (kunde.direktversand) throw new ApiError(409, DIREKT_NICHT_PACKEN);
      const datei = musterPackenPfad(privatDirPath || privatDir());
      const von = benutzer?.name || benutzer?.kuerzel || 'Inhaber';
      const nummern = kunde.bestellungen.map(b => b.orderName).join(', ');
      let ergebnis;
      let eingang = null;
      try {
        if (aktion === 'gepackt') {
          const { offeneMuster, alleEingelegt, restumfangBestaetigt } = wert ? gepacktPruefen(kunde, payload) : {};
          if (alleEingelegt) setzeHaken(datei, offeneMuster, { an: true, von, jetzt: now() });
          ergebnis = setzeGepackt(datei, pk, { gepackt: wert, von, jetzt: now(), restumfangGeprueft: restumfangBestaetigt });
          if (wert) eingang = wareneingangAusPackstation({ positionen: kunde.muster, actor: von, notiz: 'Umschlag gepackt (Packstation)' });
          // Gepackt erledigt auch ein "zu klaeren".
          if (wert && kunde.klaeren) setzeKlaeren(datei, kunde.schluessel, { klaeren: false });
          merke(benutzer, null, wert ? 'Muster gepackt' : 'Gepackt zurückgenommen', nummern);
        } else if (aktion === 'haken') {
          // Ein gepackter Umschlag ist zu: "Verschickt" bucht seine Muster. Erst "Gepackt" zuruecknehmen.
          if (kunde.gepackt) throw new ApiError(409, 'Dieser Umschlag ist schon gepackt. Zum Ändern zuerst „Gepackt“ zurücknehmen.');
          const eigene = new Set(kunde.muster.map(m => m.lineItemId));
          const ids = Array.isArray(payload.lineItemIds) ? payload.lineItemIds.filter(id => typeof id === 'string') : [];
          if (!ids.length || ids.some(id => !eigene.has(id))) throw new ApiError(400, 'Dieses Muster gehört nicht zu diesem Kunden.');
          ergebnis = setzeHaken(datei, ids, { an: wert, von, jetzt: now() });
          if (wert) eingang = wareneingangAusPackstation({ positionen: kunde.muster.filter(m => ids.includes(m.lineItemId)), actor: von, notiz: 'Eingelegt in der Packstation' });
        } else if (aktion === 'gefragt') {
          if (wert && kunde.gepackt) throw new ApiError(409, 'Dieser Umschlag ist schon gepackt.');
          ergebnis = setzeGefragt(datei, pk, { gefragt: wert, von, jetzt: now() });
          merke(benutzer, null, wert ? 'Kunde gefragt, ob er die Muster noch möchte' : 'Vermerk „Kunde gefragt“ zurückgenommen', nummern);
        } else if (aktion === 'gedruckt') {
          if (wert && kunde.gepackt) throw new ApiError(409, 'Dieser Umschlag ist schon gepackt.');
          // Nur ein belegbarer frueherer Zeitpunkt; alles andere zaehlt ab jetzt.
          const seit = typeof payload.seit === 'string' ? new Date(payload.seit) : null;
          const zeit = seit && !Number.isNaN(seit.getTime()) && seit <= now() && now() - seit <= 30 * 24 * 60 * 60 * 1000 ? seit : null;
          ergebnis = setzeGedruckt(datei, pk, { gedruckt: wert, von, zeit, jetzt: now() });
          merke(benutzer, null, wert ? 'Umschlag vorbereitet (Aufkleber gedruckt)' : 'Druckvermerk zurückgenommen', nummern);
        } else {
          const fehlt = kunde.muster.filter(m => !m.abgehakt).map(m => m.lineItemId);
          if (wert && !fehlt.length) throw new ApiError(400, 'Alle Muster sind abgehakt – der Umschlag ist vollständig.');
          const notiz = typeof payload.notiz === 'string' ? payload.notiz : '';
          ergebnis = setzeKlaeren(datei, kunde.schluessel, { klaeren: wert, fehlt, notiz, von, jetzt: now() });
          merke(benutzer, null, wert ? 'Muster zu klären' : 'Fehlende Muster sind da', nummern);
        }
      } catch (e) { throw e instanceof ApiError ? e : new ApiError(500, e.message); }
      if (eingang?.anzahl) merke(benutzer, null, 'Wareneingang aus der Packstation', `${nummern}: ${eingang.anzahl} Muster angekommen`);
      return { ok: true, ...ergebnis, ...(eingang ? { wareneingang: eingang } : {}) };
    },

    /**
     * Schreibweg der Packstation (POST kunden/muster-packen). Alle Aktionen wie kundenMusterPackenSetzen,
     * dazu:
     *   gepackt: true  Gepackt = verschickt (Benutzer 06.11.2026): siehe kundenMusterGepacktVerschicken.
     *   verschickt     ein schon gepackter Umschlag, der nie eingetragen wurde (Altfall oder gescheiterter
     *                  Eintrag), Knopf "Verschickt – Kunde informieren…": kundenMusterVerschicken.
     *   ohne-muster    { lineItemId } (w-210): ein gesperrtes Muster kommt nicht, die uebrigen sollen raus.
     *                  Nur diese Position wird "erledigt" und in Shopify ohne Kundenmail gebucht - sonst bliebe
     *                  die Bestellung dort offen und nach dem Verschicken ein leerer Umschlag stehen. Der Schritt
     *                  "Muster nicht verfuegbar" taugt dafuer nicht: er schliesst die ganze Bestellung ab, auch
     *                  die Muster, die noch raus sollen. Eine Bestellung mit Ware kennt den Schritt gar nicht:
     *                  dort geht das Muster immer so weg, auch als letztes im Umschlag; die Ware bleibt unberuehrt.
     *   versand-verstanden  { packSchluessel: [...] } nimmt die roten Versandhinweise weg.
     */
    /**
     * Mehrere Muster auf einmal (Packstation, 04.12.2026): { text } wie diktiert ("Princessa 3S57, 3S58, Astro 764").
     * Eindeutige Treffer werden abgehakt (wie "haken"), Mehrdeutiges nur gemeldet. Gepackt/verschickt wird nichts -
     * das bleibt der Klick des Menschen. Antwort: Posten mit Status und Stand je beruehrtem Umschlag.
     */
    kundenMusterZuordnen(payload = {}, benutzer = null) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Dieser Zugang darf Muster packen nur ansehen.');
      const eingabe = typeof payload.text === 'string' ? payload.text.trim().slice(0, 2000) : '';
      if (!eingabe) throw new ApiError(400, 'Bitte eintippen oder diktieren, welche Muster angekommen sind.');
      const liste = this.kundenMusterPacken();
      if (!liste.verfuegbar) throw new ApiError(409, liste.hinweis || 'Die Packliste ist gerade nicht lesbar.');
      const { posten, haken } = musterZuordnen(liste.kunden || [], eingabe);
      for (const [packSchluessel, lineItemIds] of haken) this.kundenMusterPackenSetzen({ packSchluessel, aktion: 'haken', lineItemIds, an: true }, benutzer);
      const beruehrt = new Set(posten.map(p => p.packSchluessel).filter(Boolean));
      const danach = haken.size ? this.kundenMusterPacken().kunden || [] : liste.kunden || [];
      const umschlaege = danach.filter(k => beruehrt.has(k.packSchluessel)).map(umschlagStand);
      if (haken.size) merke(benutzer, null, 'Muster zugeordnet (Packstation)', `${[...haken.values()].flat().length} Muster in ${haken.size} Umschlag/Umschlägen`);
      return { ok: true, posten, umschlaege };
    },

    async kundenMusterPackenSchreiben(payload = {}, benutzer = null) {
      // "Eingeworfen" (#1937) gibt es seit 06.11.2026 nicht mehr: eine noch offene alte Seite sagt das ehrlich.
      if (['eingeworfen', 'eingeworfen-zurueck'].includes(payload?.aktion)) throw new ApiError(409, 'Diese Seite ist veraltet: „Gepackt“ verschickt jetzt sofort. Bitte neu laden.');
      if (payload?.aktion === 'versand-verstanden') return this.kundenMusterVersandVerstanden(payload, benutzer);
      if (payload?.aktion === 'zuordnen') return this.kundenMusterZuordnen(payload, benutzer);
      if ((payload?.aktion ?? 'gepackt') === 'gepackt' && payload?.gepackt === true) return this.kundenMusterGepacktVerschicken(payload, benutzer);
      if (payload?.aktion === 'ohne-muster') {
        if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Dieser Zugang darf Muster packen nur ansehen.');
        const lineItemId = typeof payload.lineItemId === 'string' ? payload.lineItemId.trim() : '';
        if (!lineItemId) throw new ApiError(400, 'Kein Muster angegeben.');
        const kunde = (this.kundenMusterPacken().kunden || []).find(k => k.packSchluessel === payload.packSchluessel);
        const m = kunde?.muster.find(x => x.lineItemId === lineItemId);
        if (!m) throw new ApiError(409, 'Dieses Muster steht nicht mehr so in der Liste. Bitte neu laden.');
        if (!m.gesperrt) throw new ApiError(409, 'Dieses Muster ist nicht gesperrt. Bitte neu laden.');
        if (!ohneMusterMoeglich(kunde, m)) throw new ApiError(409, 'Sonst liegt kein Muster in diesem Umschlag – bitte „Kunde informieren…“ und die Bestellung dort abschließen.');
        const dir = privatDirPath || privatDir();
        const actor = benutzer?.name || benutzer?.kuerzel || 'Inhaber';
        const modell = ladeBestellModell(dir);
        const auftrag = modell?.auftraege?.find(a => a.id === m.orderId) || null;
        if (!auftrag) throw new ApiError(404, 'Bestellung nicht gefunden – Bestelldaten evtl. inzwischen aktualisiert.');
        const statusDatei = auftragsstatusPfad(dir);
        const eintrag = leseAktuellenStatus(statusDatei, modell)[positionKey(m.orderId, lineItemId)];
        if (!darfWeiter(eintrag, 'erledigt')) throw new ApiError(409, eintrag.beschaffung?.klaerung || 'Die bestätigte Fehlmenge ist noch offen. Zuerst den Wareneingang vervollständigen.');
        const p = auftrag.positionen?.find(x => x.lineItemId === lineItemId);
        try {
          setzeStatusPositionen(statusDatei, [{ orderId: m.orderId, lineItemId, status: 'erledigt', actor, bestellmenge: p?.bestellSoll || p?.bestellmenge || null, notiz: 'Muster nicht lieferbar – ohne dieses Muster weiter gepackt', jetzt: now() }]);
        } catch (e) {
          if (e instanceof AuftragsstatusFehler) throw new ApiError(e.status || 400, e.message);
          throw e;
        }
        audit({ actor, action: 'muster-ohne', orderId: m.orderId, lineItemId });
        merke(benutzer, actor, 'Ohne gesperrtes Muster weiter gepackt', `${m.orderName}: ${m.bestellt.titel}${m.bestellt.farbe ? ` – ${m.bestellt.farbe}` : ''}`);
        // Der lokale Schritt steht; was Shopify antwortet, zeigt die Rueckmeldung.
        const shopify = await erledigtBuchen({ dir, auftrag, lineItemIds: [lineItemId], benutzer, actor });
        return { ok: true, packSchluessel: kunde.packSchluessel, lineItemId, shopify };
      }
      if (payload?.aktion === 'aus-lager') {
        // Beim Lieferanten bestellt, der Packer nimmt aber ein Lagermuster (09.11.): sofort abzaehlen.
        if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Dieser Zugang darf Muster packen nur ansehen.');
        const lineItemId = typeof payload.lineItemId === 'string' ? payload.lineItemId.trim() : '';
        const kunde = (this.kundenMusterPacken().kunden || []).find(k => k.packSchluessel === payload.packSchluessel);
        const m = kunde?.muster.find(x => x.lineItemId === lineItemId);
        if (!m?.lagerMoeglich) throw new ApiError(409, 'Dieses Muster liegt nicht (mehr) im Musterlager oder kommt schon von dort. Bitte neu laden.');
        // Wie die anderen Schreibwege: ohne erkennbare Person kein Abgang (Review #2052).
        const actor = benutzer?.name || await currentUser();
        if (!actor) throw new ApiError(403, 'gh ist nicht angemeldet – keine Schreibaktion möglich');
        const dir = privatDirPath || privatDir();
        const ort = m.lagerMoeglich.ort;
        haengeWahlAn(musterherkunftPfad(dir), { orderId: m.orderId, lineItemId, herkunft: 'eigen_versand', actor,
          notiz: `Aus dem Musterlager genommen (Packstation)${ort ? ` – ${ort}` : ''}`, lagerId: m.lagerMoeglich.id, jetzt: now() });
        audit({ actor, action: 'musterlager-abgang', orderId: m.orderId, anzahl: 1, hand: true });
        merke(benutzer, actor, 'Aus dem Musterlager genommen', `${m.orderName}: ${m.bestellt.titel}${m.bestellt.farbe ? ` – ${m.bestellt.farbe}` : ''}`);
        musterSofortNachziehen(this);
        // Die Lieferantenbestellung laeuft weiter: das Muster kommt trotzdem und gehoert dann ins Lager.
        return { ok: true, packSchluessel: kunde.packSchluessel, lineItemId, hinweis: AUS_LAGER_HINWEIS };
      }
      if (payload?.aktion === 'ins-lager') {
        // Ein Muster ist uebrig (zu viel geliefert, oder der Kunde bekam schon das Lagermuster): ins Musterlager
        // aufnehmen, ohne die Farbe dort erst zu suchen. Die Artikelnummer kommt von der Bestellposition.
        if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Dieser Zugang darf Muster packen nur ansehen.');
        const lineItemId = typeof payload.lineItemId === 'string' ? payload.lineItemId.trim() : '';
        const kunde = (this.kundenMusterPacken().kunden || []).find(k => k.packSchluessel === payload.packSchluessel);
        const m = kunde?.muster.find(x => x.lineItemId === lineItemId);
        if (!m) throw new ApiError(409, 'Dieses Muster steht nicht mehr so in der Liste. Bitte neu laden.');
        const anzahl = Number(payload.anzahl ?? 1);
        if (!Number.isInteger(anzahl) || anzahl < 1 || anzahl > 99) throw new ApiError(400, 'Stückzahl muss eine ganze Zahl von 1 bis 99 sein.');
        const dir = privatDirPath || privatDir();
        const p = ladeBestellModell(dir)?.auftraege?.find(a => a.id === m.orderId)?.positionen?.find(x => x.lineItemId === lineItemId);
        const key = p ? musterSchluessel(p) : null;
        if (!key) throw new ApiError(409, 'Dieses Muster hat keine eindeutige Artikelnummer – bitte unter Bestellen › Musterlager einlagern.');
        // Wie beim Einlagern aus der Produktsuche: alle Breiten der Farbe, damit jede Bestellung dieser Farbe das Stueck findet.
        let ziel = null, farbe = null;
        // Erst das Produkt vom Aufkleber, sonst das Produkt der Produktsuche, das diese Artikelnummer fuehrt.
        const perSku = () => this._lexikonMitArchiv().find(x => !String(x.handle).startsWith('muster-') && (x.varianten || []).some(v => musterSchluessel({ sku: v.sku }) === key))?.handle;
        for (const h of [m.produktHandle, perSku()]) {
          ziel = this._musterlagerProdukt(h, { mitArchiv: true });
          farbe = ziel?.farben.find(f => f.schluessel.includes(key)) || null;
          if (farbe) break;
        }
        const r = await this.einkaufMusterlagerSetzen({ aktion: 'einlagern', art: 'einzel', anzahl,
          schluessel: farbe ? farbe.schluessel : [key], handle: farbe ? ziel.produkt.handle : null,
          titel: farbe ? lagerKurzTitel(ziel.produkt.titel) : m.bestellt.titel,
          farbe: farbe ? (farbe.ganzerArtikel ? null : farbe.farbe) : m.bestellt.farbe || null,
          notiz: `Aus der Packstation (${m.orderName})` }, benutzer);
        return { ok: true, packSchluessel: kunde.packSchluessel, lineItemId, anzahl, gesamt: r.eintraege[0]?.anzahl ?? null };
      }
      if (payload?.aktion !== 'verschickt') return this.kundenMusterPackenSetzen(payload, benutzer);
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Dieser Zugang darf Muster packen nur ansehen.');
      const pk = typeof payload.packSchluessel === 'string' ? payload.packSchluessel.trim() : '';
      if (!pk) throw new ApiError(400, 'Kein Kunde angegeben.');
      return this.kundenMusterVerschicken(pk, benutzer);
    },

    /**
     * "Umschlag gepackt" = verschickt (Benutzer, Muster-Verantwortlicher, 06.11.2026: "wenn muster alle da
     * sind und markiert wurden immer als verschickt markieren und kunden bescheid geben", sofort beim
     * Packen). Bis dahin buchte erst "Eingeworfen" nach 5 Minuten Frist (#1937); den Knopf hat im Alltag
     * niemand gedrueckt, 18 Bestellungen lagen gepackt und nie gebucht, kein Kunde hatte eine Versandmail.
     *
     * Ganz oder gar nicht: Erst wird geprueft, ob der Umschlag gepackt werden darf (gepacktPruefen: jedes
     * Muster abgehakt) und ob JEDE seiner Bestellungen auf "raus" kann (rausPlan: Musterautomatik,
     * Fehlmenge). Geht eins nicht, kommt 409 und nichts ist geschrieben - auch kein "gepackt". Ein Umschlag
     * "gepackt, aber nicht gebucht" entsteht so nur noch, wenn der lokale Schritt trotz Vorpruefung scheitert;
     * dann steht er unter "Gepackt" mit rotem Hinweis. Danach derselbe Weg wie "verschickt": Schritt "raus",
     * Lagerabgang, Shopify mit Versandmail (persoenlich vorbeigebrachte Muster ohne Mail, Ware einer
     * Mischbestellung bleibt unberuehrt). Alles bis zur ersten Shopify-Antwort laeuft ohne await, also ohne
     * dass ein anderer Klick dazwischenkommt.
     *
     * `verschicken: true` muss die Seite mitschicken: eine alte, noch offene Seite sagt dem Packenden
     * "Gepackt ist noch nicht versandt" und darf deshalb keine Versandmail ausloesen.
     */
    async kundenMusterGepacktVerschicken(payload = {}, benutzer = null) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Dieser Zugang darf Muster packen nur ansehen.');
      if (payload.verschicken !== true) throw new ApiError(409, 'Diese Seite ist veraltet: „Gepackt“ verschickt jetzt sofort, der Kunde bekommt die Versandmail. Bitte neu laden.');
      const pk = typeof payload.packSchluessel === 'string' ? payload.packSchluessel.trim() : '';
      if (!pk) throw new ApiError(400, 'Kein Kunde angegeben.');
      const kunde = (this.kundenMusterPacken().kunden || []).find(k => k.packSchluessel === pk);
      if (!kunde) throw new ApiError(409, 'Diese Bestellungen stehen nicht mehr so in der Liste. Bitte neu laden.');
      if (kunde.gepackt) throw new ApiError(409, 'Dieser Umschlag ist schon gepackt. Unter „Gepackt“ steht „Verschickt – Kunde informieren…“.');
      gepacktPruefen(kunde, payload);
      const dir = privatDirPath || privatDir();
      const actor = benutzer?.name || benutzer?.kuerzel || 'Inhaber';
      rausPlan(kunde, ladeBestellModell(dir), auftragsstatusPfad(dir), actor, { vorsatz: 'Nicht gepackt, nichts verschickt, keine Mail' });
      const gepackt = this.kundenMusterPackenSetzen({ ...payload, aktion: 'gepackt', gepackt: true }, benutzer);
      try {
        const r = await this.kundenMusterVerschicken(pk, benutzer);
        return { ...gepackt, versand: r.versand };
      } catch (e) {
        // Gepackt steht schon (der Umschlag ist ja zu): er bleibt unter "Gepackt", der Hinweis sagt warum.
        const meldung = `Gepackt, aber nicht verschickt: ${String(e?.message || e).split('\n')[0]}`;
        const versand = kunde.bestellungen.map(b => ({ orderId: b.orderId, orderName: b.orderName, status: 'nicht-eingetragen', meldung }));
        versandProblemMerken(pk, versand, actor);
        logFehler('versand', `Packstation: ${kunde.bestellungen.map(b => b.orderName).join(', ')} - ${meldung}`);
        return { ...gepackt, versand };
      }
    },

    /**
     * Ein gepackter Umschlag wird verschickt (#1810/#1811): je Bestellung des Umschlags der Schritt "raus"
     * fuer deren Muster - lokal, Lagerabgang und in Shopify als versendet mit Versandbestaetigung (Ausnahme
     * wie beim Schritt "raus": persoenlich vorbeigebrachte Muster ohne Mail).
     *
     * Auf dem Server statt je Bestellung aus dem Browser (Pruefung 29.10.): der Packschluessel ergibt sich
     * aus den noch offenen Bestellungen. Bei zwei Bestellungen zerfiel der Umschlag, sobald die erste
     * "raus" war; scheiterte die zweite, stand ihr Rest wieder als "packbereit" da - ohne Gepackt-Vermerk.
     * Deshalb: erst fuer ALLE Bestellungen pruefen, ob "raus" geht (sonst 409, nichts geschrieben), dann
     * alle lokalen Schritte schreiben, bevor die erste Shopify-Buchung abgewartet wird. `versand` sagt je
     * Bestellung, was in Shopify passiert ist; was nicht sauber ging, merkt versandProblemMerken.
     */
    async kundenMusterVerschicken(pk, benutzer = null) {
      const kunde = (this.kundenMusterPacken().kunden || []).find(k => k.packSchluessel === pk);
      if (!kunde) throw new ApiError(409, 'Dieser Umschlag steht nicht mehr so in der Liste – vielleicht schon verschickt. Bitte neu laden.');
      if (!kunde.gepackt) throw new ApiError(409, 'Dieser Umschlag ist noch nicht gepackt.');
      // Gebucht und in der Mail genannt wird nur, was nachweislich im Umschlag liegt (Pruefung 29.10.):
      // ein spaeter weggenommener Haken oder ein nachtraeglich bestelltes Muster sperrt.
      if (kunde.muster.some(m => !m.abgehakt)) throw new ApiError(409, 'Nicht verschickt, keine Mail – im Umschlag ist nicht jedes Muster abgehakt. Bitte „Gepackt“ zurücknehmen und neu packen.');
      const dir = privatDirPath || privatDir();
      const actor = benutzer?.name || benutzer?.kuerzel || 'Inhaber';
      const modell = ladeBestellModell(dir);
      const statusDatei = auftragsstatusPfad(dir);
      const plan = rausPlan(kunde, modell, statusDatei, actor);
      // Ohne await gestartet: jeder Aufruf schreibt seinen lokalen Schritt synchron, bevor irgendeine
      // Shopify-Buchung abgewartet wird.
      const laeufe = plan.map(({ b, ids }) => (ids.length
        ? auftragsSchrittSetzen({ orderId: b.orderId, schritt: 'raus', lineItemIds: ids, notiz: 'Verschickt aus der Packstation' }, benutzer, actor)
        : Promise.resolve({ shopify: { status: 'bereits', meldung: 'Schon als versendet vermerkt – nichts erneut gebucht.' } })));
      const ausgang = await Promise.allSettled(laeufe);
      const versand = ausgang.map((x, i) => {
        const { b } = plan[i];
        if (x.status === 'fulfilled') return { orderId: b.orderId, orderName: b.orderName, status: x.value?.shopify?.status || null, meldung: x.value?.shopify?.meldung || null, kundeBenachrichtigt: x.value?.shopify?.kundeBenachrichtigt === true };
        const meldung = `Nicht als verschickt eingetragen: ${String(x.reason?.message || x.reason).split('\n')[0]}`;
        merke(benutzer, actor, 'Verschicken aus der Packstation gescheitert', `${b.orderName}: ${meldung}`);
        logFehler('versand', `${b.orderName}: Packstation - ${meldung}`);
        // Eigener Status: lokal steht nichts, in Shopify nichts - die Bestellung bleibt unter "Gepackt".
        return { orderId: b.orderId, orderName: b.orderName, status: 'nicht-eingetragen', meldung };
      });
      if (versand.every(v => v.status === 'nicht-eingetragen')) {
        throw new ApiError(500, `Nicht verschickt, keine Mail – ${versand.map(v => `${v.orderName}: ${v.meldung}`).join(' · ')}`);
      }
      // Blieb eine Bestellung stehen, bildet sie jetzt einen eigenen Umschlag: der ist gepackt und gehoert
      // unter "Gepackt", nie zurueck ins Packen. Nur ein Umschlag aus genau diesen Bestellungen - kam
      // waehrend der Buchung eine neue Bestellung dazu, ist deren Muster nicht eingelegt.
      const stehen = new Set(ausgang.map((x, i) => (x.status === 'rejected' ? plan[i].b.orderId : null)).filter(Boolean));
      if (stehen.size) {
        try {
          const datei = musterPackenPfad(dir);
          for (const rest of (this.kundenMusterPacken().kunden || []).filter(k => !k.gepackt && !k.direktversand && k.bestellungen.length && k.bestellungen.every(b => stehen.has(b.orderId)))) {
            setzeGepackt(datei, rest.packSchluessel, { gepackt: true, von: actor, jetzt: now() });
          }
        } catch (e) { logFehler('versand', `Packstation: Gepackt-Vermerk fuer den Rest nicht gesetzt (${String(e?.message || e).split('\n')[0]})`); }
      }
      versandProblemMerken(pk, versand, actor);
      return { ok: true, packSchluessel: pk, versand };
    },

    /** "Verstanden" am roten Versandhinweis: nimmt nur den Hinweis weg, am Versand aendert sich nichts. */
    kundenMusterVersandVerstanden(payload = {}, benutzer = null) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Dieser Zugang darf Muster packen nur ansehen.');
      const schluessel = packSchluesselListe(payload.packSchluessel);
      if (!schluessel.length) throw new ApiError(400, 'Kein Umschlag angegeben.');
      const actor = benutzer?.name || benutzer?.kuerzel || 'Inhaber';
      let weg;
      try { weg = entferneVersandProbleme(musterPackenPfad(privatDirPath || privatDir()), schluessel); } catch (e) { throw new ApiError(500, e.message); }
      if (weg.length) audit({ actor, action: 'muster-versandhinweis-verstanden', umschlaege: weg.length });
      return { ok: true, weg };
    },

    /**
     * Einmal nachholen (#1706): Haken und gepackte Umschlaege aus der Zeit vor dieser Regel in den
     * Wareneingang uebernehmen - dieselbe Regel wie beim Klick. Kein HTTP-Weg; nur bei angehaltenem
     * Dienst aufrufen, damit auftragsstatus.json einen Schreiber behaelt.
     */
    packstationWareneingangNachholen({ actor = 'Packstation (nachgeholt)' } = {}) {
      const dir = privatDirPath || privatDir();
      const stand = leseMusterPackStand(musterPackenPfad(dir));
      const modell = ladeBestellModell(dir);
      const alle = [...(modell?.auftraege || []), ...(modell?.testauftraege || [])];
      const muster = a => (a.positionen || []).filter(p => p.lineItemId && p.istMuster).map(p => ({ orderId: a.id, lineItemId: p.lineItemId }));
      const jePosition = new Map(alle.flatMap(muster).map(p => [p.lineItemId, p]));
      const tag = iso => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.` : 'unbekanntem Tag'; };
      const ergebnisse = [
        ...Object.entries(stand.haken).filter(([id]) => jePosition.has(id))
          .map(([id, h]) => wareneingangAusPackstation({ positionen: [jePosition.get(id)], actor, notiz: `Aus der Packstation übernommen: eingelegt am ${tag(h?.zeit)}` })),
        ...Object.entries(stand.gepackt).map(([key, g]) => {
          const ids = new Set(key.split(','));
          return wareneingangAusPackstation({ positionen: alle.filter(a => ids.has(a.id)).flatMap(muster), actor, notiz: `Aus der Packstation übernommen: Umschlag gepackt am ${tag(g?.zeit)}` });
        }),
      ];
      return { anzahl: ergebnisse.reduce((s, r) => s + r.anzahl, 0), fehler: ergebnisse.map(r => r.fehler).filter(Boolean) };
    },

    async kundenMusteretikettenVormerken(payload = {}, benutzer = null) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Dieser Zugang darf Musteraufkleber nur ansehen.');
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)
        || typeof payload.vorgangId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.vorgangId)) throw new ApiError(400, 'Gültige Vorgangskennung fehlt.');
      const actor = benutzer?.name || await currentUser();
      if (!actor) throw new ApiError(403, 'Bitte anmelden – wer vormerkt, wird festgehalten.');
      const plan = this.kundenMusteretiketten(payload.orderId);
      if (plan.gesperrt) throw new ApiError(409, plan.gesperrt);
      const aktiv = plan.zeilen.filter(z => z.anzahl !== 0);
      if (aktiv.some(z => z.fehlt.length || z.vormerkstatus === 'geaendert')) throw new ApiError(409, 'Musterzuordnung oder Drucklistenstand muss zuerst geprüft werden. Es wurde nichts vorgemerkt.');
      const eintraege = aktiv.map(z => {
        // Stabile ID pro Quellposition; gleiche SKU in einer zweiten Position bleibt getrennt.
        const h = createHash('sha256').update(JSON.stringify(['musteretikett-v1', plan.orderId, z.lineItemId])).digest('hex');
        const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
        return { id, produktHandle: z.produktHandle, produktTitel: z.produktTitel, bezeichnung: z.bezeichnung, etikett: z.etikett, anzahl: z.anzahl,
          quelle: { art: 'musterbestellung', orderId: plan.orderId, orderName: plan.orderName, lineItemId: z.lineItemId, bestellmenge: z.bestellmenge } };
      });
      let ergebnis;
      try { ergebnis = aendereMusterDruckliste({ privatDir: privatDirPath || privatDir(), aktion: 'bestellung_hinzufuegen', vorgangId: payload.vorgangId, eintraege, actor, now: now() }); }
      catch (e) { if (e instanceof MusterDrucklisteFehler) throw new ApiError(e.status, e.message); throw e; }
      return { ...this.kundenMusteretiketten(plan.orderId), vormerkung: { neu: ergebnis.neu, bereits: ergebnis.bereits } };
    },

    /**
     * Textvorlage "Muster nachfassen" (Konzept des Inhabers, liegt nur im Privatordner):
     * Betreff und Text der ersten Nachfrage und der Erinnerung. Die Liste selbst rechnet der
     * Browser aus /api/kunden/bestellungen (docs/ai-dashboard/lib/muster-nachfassen.mjs).
     */
    kundenMusterTexte() {
      const dir = privatDirPath || privatDir();
      const file = path.join(dir, 'muster-nachfassen-texte.md');
      // Seit w-119 (automatischer Versand) haengen zwei Dinge mit dran, die die Karte ebenfalls
      // zeigt: der Stand des Versands (eingerichtet? letzter Lauf?) und die Stoppliste.
      const zusatz = () => {
        let abgemeldet = [];
        let stopplisteFehler = null;
        try { abgemeldet = Object.entries(leseStoppliste(stopplistePfad(dir))).map(([email, e]) => ({ email, am: e.am || null, von: e.von || null, grund: e.grund || null })); }
        catch (e) { stopplisteFehler = e.message; }
        const versand = nachfassVersandStand(dir, { jetzt: now() });
        // Postfach-Abgleich: Antworten mit mehr als "Abmelden" und eine gescheiterte Suche. Liest nur;
        // eine kaputte Datei stoppt den Lauf (dort wirft sie), die Karte zeigt sie als Abgleich-Fehler.
        let postfach = { antwortHinweise: [], abgleichFehler: null };
        try {
          const h = leseHinweise(hinweisePfad(dir));
          postfach = { antwortHinweise: aktuelleHinweise(h.hinweise, { jetzt: now() }), abgleichFehler: h.abgleich?.fehler || null };
        } catch (e) { postfach.abgleichFehler = e.message; }
        return { versand: stopplisteFehler ? { ...versand, hinweis: versand.hinweis || stopplisteFehler } : versand, abgemeldet, ...postfach };
      };
      // "Muster nicht verfuegbar" gibt es immer: aus der Vorlage, wenn sie den Abschnitt hat, sonst der eingebaute Vorschlag.
      let md;
      try { md = fs.readFileSync(file, 'utf8'); }
      catch (e) {
        if (e?.code === 'ENOENT') return { verfuegbar: false, hinweis: 'Die Textvorlage fehlt: muster-nachfassen-texte.md im Privatordner ablegen.', nichtVerfuegbar: NICHT_VERFUEGBAR_VORLAGE, ...zusatz() };
        console.error(`[daten] ${file}: ${e?.message || e}`);
        return { verfuegbar: false, hinweis: 'Die Textvorlage ist nicht lesbar.', nichtVerfuegbar: NICHT_VERFUEGBAR_VORLAGE, ...zusatz() };
      }
      const texte = texteAusMarkdown(md);
      const nichtVerfuegbar = texte.nichtVerfuegbar || NICHT_VERFUEGBAR_VORLAGE;
      if (!texte.erste && !texte.erinnerung) {
        return { verfuegbar: false, hinweis: 'In der Textvorlage fehlen die Abschnitte „Text 1“ und „Erinnerung“ mit einer Zeile „**Betreff:**“.', nichtVerfuegbar, ...zusatz() };
      }
      return { verfuegbar: true, texte, nichtVerfuegbar, ...zusatz() };
    },

    /**
     * Stoppliste "Muster nachfassen": der Kunde hat mit "Abmelden" geantwortet (Knopf
     * "Abgemeldet" in der Karte). Ab jetzt schreibt ihn weder der Lauf noch jemand per Klick
     * an; die Karte zeigt ihn unter "abgemeldet". Antwort traegt den frischen Stand der Karte.
     */
    kundenNachfassenAbmelden(payload = {}, benutzer = null) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Rolle „lesen“ darf keine Änderungen vornehmen.');
      const actor = benutzer?.name || null;
      if (!actor) throw new ApiError(403, 'Bitte anmelden – wer die Abmeldung einträgt, wird festgehalten.');
      const dir = privatDirPath || privatDir();
      let r;
      try {
        r = trageAbmeldungEin(stopplistePfad(dir), { email: payload?.email, von: actor, grund: payload?.grund || undefined, orderId: payload?.orderId || null, jetzt: now() });
      } catch (e) {
        if (e instanceof NachfassFehler) throw new ApiError(e.status, e.message);
        throw e;
      }
      audit({ actor, action: 'nachfassen-abgemeldet', orderId: payload?.orderId || null, neu: r.neu });
      merke(benutzer, actor, 'Nachfassen abgemeldet', payload?.orderId ? String(payload.orderName || payload.orderId) : 'Kunde');
      return { ok: true, neu: r.neu, eintrag: r.eintrag, stand: this.kundenMusterTexte() };
    },

    /**
     * Der Versandlauf (taeglich, scripts/muster-nachfassen-senden.mjs; Inhaber w-119, Option A):
     * faellige Nachfragen aus musterNachfassen() (Kaufpruefung steckt in der Zeitleiste), Text 1
     * bzw. Erinnerung aus der Vorlage, Versand ueber das Firmenpostfach, danach der
     * Zeitleisten-Schritt "nachgefasst" mit von = "automatisch".
     *
     * Vor dem Versand sucht der Lauf lesend im Postfach nach Antworten "Abmelden" und
     * Unzustellbar-Meldungen und traegt die Adressen in die Stoppliste ein (nachfass-antworten.mjs).
     * Geht die Suche nicht, geht nichts raus. Je Empfaengeradresse hoechstens eine Mail je Lauf,
     * auch bei mehreren Bestellungen (nachfragenBuendeln); Protokoll und Zeitleiste bleiben je
     * Bestellung, der Doppelschutz (schonVerschickt) gilt also fuer jede einzeln.
     *
     * Reihenfolge je Mail: erst der Vermerk "sendet" im Versandprotokoll, dann die Mail, dann
     * "gesendet", dann die Zeitleiste, dann "vermerkt". Bricht der Lauf dazwischen ab, schickt
     * der naechste keine zweite Mail, sondern holt nur den Zeitleisten-Schritt nach.
     *
     * Nichts geht raus, wenn: die Vorlage fehlt, das Postfach nicht eingerichtet ist, die
     * Stoppliste nicht lesbar ist, die Postfach-Suche scheitert, ein Platzhalter stehen bliebe.
     * --probe listet nur: sie sucht auch im Postfach, schreibt das Ergebnis aber nirgends hin.
     *
     * @param {object} [p]
     * @param {boolean} [p.probe]   nur auflisten, nichts senden, nichts schreiben (Postfach wird gelesen)
     * @param {Function} [p.senden] Versandfunktion (Tests: Fake-Server oder Attrappe)
     */
    async kundenNachfassenSenden({ probe = false, senden = smtpSenden } = {}) {
      const dir = privatDirPath || privatDir();
      const jetzt = now();
      const ergebnis = { status: 'ok', probe, hinweis: null, kopie: null, geplant: [], verschickt: [], nachgetragen: [], uebersprungen: [], fehler: [], unklar: [] };
      const abbruch = (status, hinweis) => ({ ...ergebnis, status, hinweis });

      const vorlage = this.kundenMusterTexte();
      if (!vorlage.verfuegbar) return abbruch('keine-vorlage', vorlage.hinweis);
      const pf = lesePostfach(postfachPfad(dir));
      // Ohne Postfach wird nichts verschickt - die Probe zeigt trotzdem, was anstuende.
      if (!pf.zugang && !probe) return abbruch('kein-zugang', pf.hinweis);
      let stoppliste;
      let versand;
      try {
        stoppliste = abgemeldeteAdressen(leseStoppliste(stopplistePfad(dir)));
        versand = leseVersand(versandPfad(dir));
      } catch (e) {
        // Stoppliste oder Protokoll unlesbar: lieber niemanden anschreiben als einen Abgemeldeten.
        return abbruch('stoerung', e.message);
      }

      // Zeitlimit oder Verbindungsabbruch: genau ein unmittelbarer zweiter Versuch (AGENTS.md); alles andere bricht sofort ab.
      const mitZweitversuch = async (suchen) => {
        try { return await suchen(); } catch (e) {
          if (!/Zeitlimit|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|EPIPE|timed? ?out|Verbindung (?:getrennt|abgebrochen)/i.test(String(e?.message || e))) throw e;
          return suchen();
        }
      };
      // Postfach-Abgleich VOR dem Versand. Ohne Postfach (nur in der Probe moeglich) gibt es nichts zu suchen.
      if (pf.zugang) {
        let abgleich;
        // Das Suchfenster reicht bis zur aeltesten Sendung im Protokoll, auch nach einer langen Pause des Laufs.
        const suchen = () => postfachAbgleich({ zugang: pf.zugang, sendungen: versand.sendungen, jetzt, ...(nachfassPostfachLesen ? { lesen: nachfassPostfachLesen } : {}) });
        try {
          abgleich = await mitZweitversuch(suchen);
        } catch (e) {
          const grund = String(e?.message || e).slice(0, 160);
          if (!probe) { try { merkeAbgleich(hinweisePfad(dir), { fehler: grund, jetzt }); } catch { /* der Abbruch unten zaehlt */ } }
          return abbruch('stoerung', `Postfach-Suche fehlgeschlagen – nichts verschickt: ${grund}`);
        }
        // Die Suche dauert. Was der Knopf "Abgemeldet" oder "Jetzt senden" inzwischen geschrieben hat, darf nicht verloren gehen.
        try {
          stoppliste = abgemeldeteAdressen(leseStoppliste(stopplistePfad(dir)));
          versand = leseVersand(versandPfad(dir));
        } catch (e) {
          return abbruch('stoerung', e.message);
        }
        const eintraege = [
          ...abgleich.abmeldungen.map(a => ({ ...a, grund: 'Antwort „Abmelden“' })),
          ...abgleich.unzustellbar.map(u => ({ ...u, grund: `Unzustellbar${u.status ? ` (${u.status})` : ''}` })),
        ];
        const neue = [];
        try {
          for (const a of eintraege) {
            // Eine unbrauchbare Absenderadresse darf den Lauf nicht jeden Tag abbrechen: Dorthin geht ohnehin nichts.
            if (!adresse(a.email)) continue;
            if (stoppliste.has(a.email) || neue.some(n => n.email === a.email)) continue;
            neue.push(a);
            if (!probe) trageAbmeldungEin(stopplistePfad(dir), { email: a.email, von: AUTOMATISCH, grund: a.grund, orderId: a.orderId, jetzt });
          }
          if (!probe) merkeAbgleich(hinweisePfad(dir), { neu: abgleich.hinweise, jetzt });
        } catch (e) {
          const grund = `Stoppliste nicht geschrieben – nichts verschickt: ${String(e?.message || e).slice(0, 160)}`;
          if (!probe) { try { merkeAbgleich(hinweisePfad(dir), { fehler: grund, jetzt }); } catch { /* der Abbruch unten zaehlt */ } }
          return abbruch('stoerung', grund);
        }
        // Die Probe schreibt nichts, rechnet aber so, als waere eingetragen.
        for (const a of neue) stoppliste.set(a.email, { am: jetzt.toISOString(), von: AUTOMATISCH });
        ergebnis.abgleich = { geprueft: true, gelesen: abgleich.gelesen, ohneOrdner: abgleich.ohneOrdner, neu: neue.map(a => ({ email: a.email, orderName: a.orderName, grund: a.grund })), hinweise: abgleich.hinweise.length };
      } else ergebnis.abgleich = { geprueft: false };

      // Unklare Zustellungen aus frueheren Laeufen: nur lesend gegen "Gesendet" abgleichen, nie erneut senden.
      // Gefunden -> als gesendet eintragen (die Zeitleiste holt der Lauf unten nach); nicht gefunden -> bleibt
      // unklar und wird genau einmal gemeldet, ohne jeden Lauf rot zu faerben.
      if (!probe && pf.zugang) {
        try {
          const ab = await unklareAbgleichen({ zugang: pf.zugang, sendungen: versand.sendungen, ...(nachfassPostfachLesen ? { lesen: nachfassPostfachLesen } : {}) });
          const neuGemeldet = [];
          if (ab.gefunden.length || ab.offen.length) {
            const frischV = leseVersand(versandPfad(dir));
            for (const s of frischV.sendungen) {
              if (!s?.id || s.status !== 'sendet' || s.unklar !== true) continue;
              if (ab.gefunden.includes(s.id)) { s.status = 'gesendet'; delete s.unklar; s.fehler = null; s.abgeglichenAm = jetzt.toISOString(); }
              else if (ab.offen.includes(s.id) && !s.unklarGemeldet) { s.unklarGemeldet = true; neuGemeldet.push({ orderName: s.orderName, stufe: s.stufe, an: s.an }); }
            }
            schreibeVersand(versandPfad(dir), frischV);
            versand = frischV;
          }
          ergebnis.unklar = neuGemeldet;
          if (ab.fehler) ergebnis.hinweis = `Gesendet-Abgleich nicht möglich (${ab.fehler})`;
        } catch (e) {
          ergebnis.hinweis = `Gesendet-Abgleich nicht möglich (${String(e?.message || e).slice(0, 160)})`;
        }
      }

      const bestellungen = this.kundenBestellungen();
      if (!bestellungen.verfuegbar) return abbruch('keine-daten', bestellungen.hinweis || 'Bestelldaten fehlen.');

      const { offen, pruefen, abgemeldet } = musterNachfassen(bestellungen.zeilen, { jetzt, abgemeldet: stoppliste });
      // Im Zweifel keine Mail (#3694): Grund steht im Bericht, im letzten Lauf und in der Karte unter "Bitte prüfen".
      const gehalten = [];
      const halten = (e, grund) => ergebnis.uebersprungen.push({ orderId: e.orderId, orderName: e.orderName, stufe: e.stufe, kundenname: e.kundenname, grund });
      for (const e of pruefen) halten(e, e.grund);
      for (const e of abgemeldet) ergebnis.uebersprungen.push({ orderId: e.orderId, orderName: e.orderName, stufe: e.stufe, grund: 'abgemeldet' });
      const kopieAn = pf.zugang && kopieNoetig({ ersterVersandAm: versand.ersterVersandAm, jetzt, immer: pf.zugang.kopieImmer }) ? pf.zugang.kopie : null;
      ergebnis.kopie = kopieAn;
      // Probe ohne Postfach: dieselbe Unterschrift wie der echte Lauf ohne eigene Angabe.
      const unterschrift = pf.zugang?.unterschrift || UNTERSCHRIFT_STANDARD;
      const schrittSetzen = (e, betreff, zusatz = '', vermutlich = e.vermutlich === true, mailAm = null) => auftragsSchrittSetzen(
        { orderId: e.orderId, schritt: 'nachgefasst', notiz: `${STUFE_LABEL[e.stufe]} automatisch per E-Mail: „${betreff}“${zusatz}` },
        { name: AUTOMATISCH, rolle: 'system' }, AUTOMATISCH, { vermutlich, mailAm },
      );
      // Jedes Schreiben liest das Protokoll frisch und setzt nur die eigenen Eintraege (id, alte ohne id ueber
      // Bestellung+Stufe+Zeit): "Jetzt senden" im Dienst schreibt waehrend des Laufs in dieselbe Datei - dessen
      // Eintraege (auch "sendet" mit unklarem Ausgang) sind die Sperre gegen eine zweite Mail und duerfen nicht verschwinden.
      const eigene = [];
      // Nachgetragene fremde Eintraege (z. B. von "Jetzt senden"): Status, den der Lauf zuletzt in der Datei sah.
      // Hat ihn inzwischen jemand anders geaendert ("fehler", "gesendet"), schreibt der Lauf ihn nicht mehr ueber.
      const fremdGesehen = new Map();
      let ersterVersand = null;
      const sichern = ({ lauf = null } = {}) => {
        if (probe) return;
        const frisch = leseVersand(versandPfad(dir));
        for (const eintrag of [...eigene]) {
          const i = frisch.sendungen.findIndex(s => s && (eintrag.id
            ? s.id === eintrag.id
            : !s.id && String(s.orderId) === String(eintrag.orderId) && s.stufe === eintrag.stufe && s.am === eintrag.am));
          if (fremdGesehen.has(eintrag) && i >= 0 && frisch.sendungen[i].status !== fremdGesehen.get(eintrag)) {
            eigene.splice(eigene.indexOf(eintrag), 1);
            fremdGesehen.delete(eintrag);
            continue;
          }
          if (i >= 0) frisch.sendungen[i] = eintrag; else frisch.sendungen.push(eintrag);
          if (fremdGesehen.has(eintrag)) fremdGesehen.set(eintrag, eintrag.status);
        }
        if (ersterVersand && !frisch.ersterVersandAm) frisch.ersterVersandAm = ersterVersand;
        if (lauf) {
          frisch.letzterLauf = lauf;
          // Protokoll schlank halten: die letzten 500 Sendungen reichen fuer Doppelschutz und Rueckblick.
          if (frisch.sendungen.length > 500) frisch.sendungen = frisch.sendungen.slice(-500);
        }
        schreibeVersand(versandPfad(dir), frisch);
        versand = frisch;
      };

      // Erst je Bestellung aussortieren und nachtragen, dann je Adresse senden (hoechstens eine Mail je Lauf).
      const zuSenden = [];
      for (const e of offen) {
        const kurz = { orderId: e.orderId, orderName: e.orderName, stufe: e.stufe, kundenname: e.kundenname };
        if (e.kontakt.weg !== 'email') {
          ergebnis.uebersprungen.push({ ...kurz, grund: e.kontakt.weg === 'rueckruf' ? 'Rückruf gewünscht – anrufen' : 'keine E-Mail-Adresse' });
          continue;
        }
        const vorher = schonVerschickt(versand, e.orderId, e.stufe);
        if (vorher) {
          // Eine spaetere manuelle Ruecknahme nicht bei jedem Lauf erneut protokollieren.
          if (vorher.status === 'vermerkt') {
            ergebnis.uebersprungen.push({ ...kurz, grund: 'Versand bereits vermerkt' });
            continue;
          }
          // Mail ging schon raus, nur der Zeitleisten-Schritt fehlt (Abbruch im letzten Lauf): nachtragen, nicht neu senden.
          // Ein frischer "sendet"-Eintrag ohne unklaren Ausgang ist ein Versand, der gerade laeuft ("Jetzt senden" im
          // Dienst wartet noch auf den Mailserver): liegen lassen, sonst stuende eine Nachfrage zweimal in der Zeitleiste.
          if (!eigene.includes(vorher) && vorher.status === 'sendet' && !vorher.unklar && jetzt.getTime() - Date.parse(vorher.am) < 15 * 60_000) {
            ergebnis.uebersprungen.push({ ...kurz, grund: 'Versand läuft gerade' });
            continue;
          }
          if (probe) { ergebnis.nachgetragen.push({ ...kurz, am: vorher.am }); continue; }
          try {
            // Blieb beim Versand die Antwort des Mailservers aus, steht das auch in der Zeitleiste (#2651).
            await schrittSetzen(e, vorher.betreff || STUFE_LABEL[e.stufe], vorher.unklar ? ' – Zustellung unklar, bitte im Postfach nachsehen' : '', vorher.vermutlich === true, new Date(vorher.am));
            if (eigene.includes(vorher)) vorher.status = 'vermerkt';
            else {
              // Fremder Eintrag: nur eine Kopie uebernehmen und den gelesenen Status merken (sichern()).
              const kopie = { ...vorher, status: 'vermerkt' };
              fremdGesehen.set(kopie, vorher.status);
              eigene.push(kopie);
            }
            ergebnis.nachgetragen.push({ ...kurz, am: vorher.am });
          } catch (err) {
            ergebnis.fehler.push({ ...kurz, fehler: `Zeitleiste nicht nachgetragen: ${err?.message || err}` });
          }
          sichern();
          continue;
        }
        // Hoechstens eine Mail je Adresse in 10 Tagen (w-377): bleibt faellig, geht spaeter raus.
        if (adresseGesperrt(versand.sendungen, e.kontakt.email, jetzt)) {
          ergebnis.uebersprungen.push({ ...kurz, grund: 'an diese Adresse ging vor weniger als 10 Tagen eine Nachfrage' });
          continue;
        }
        zuSenden.push(e);
      }

      // Feiertag oder Schliesstag: die Mail bietet Telefon und Beratung an, und der Brief war nicht unterwegs. Alles bleibt faellig.
      const heute = kalendertag(jetzt);
      if (LADEN_ZU.has(heute) || feiertageBrandenburg(Number(heute.slice(0, 4))).has(heute)) {
        for (const e of zuSenden.splice(0)) halten(e, 'Laden geschlossen');
        gehalten.push(...(versand.letzterLauf?.gehalten || []));
      }
      if (zuSenden.length && pf.zugang) {
        try {
          const post = await mitZweitversuch(() => kundenpostSeit({ zugang: pf.zugang, eintraege: zuSenden, sendungen: versand.sendungen, jetzt, ...(nachfassPostfachLesen ? { lesen: nachfassPostfachLesen } : {}) }));
          const neu = [];
          for (const e of zuSenden.splice(0)) {
            const p = post.get(e.orderId);
            if (!p) { zuSenden.push(e); continue; }
            halten(e, p.grund);
            gehalten.push({ orderId: e.orderId, grund: p.grund });
            if (p.mailId) neu.push({ art: 'antwort', mailId: p.mailId, email: e.kontakt.email, orderId: e.orderId, orderName: e.orderName, auszug: p.auszug });
          }
          if (!probe && neu.length) merkeAbgleich(hinweisePfad(dir), { neu, jetzt });
        } catch (e) {
          const grund = String(e?.message || e).slice(0, 160);
          if (!probe) { try { merkeAbgleich(hinweisePfad(dir), { fehler: grund, jetzt }); } catch { /* der Abbruch unten zaehlt */ } }
          return abbruch('stoerung', `Postfach-Suche fehlgeschlagen – nichts verschickt: ${grund}`);
        }
      }

      for (const b of nachfragenBuendeln(zuSenden)) {
        const kurzVon = e => ({ orderId: e.orderId, orderName: e.orderName, stufe: e.stufe, kundenname: e.kundenname });
        const mail = mitMusterListe(fuelleText(vorlageFuer(vorlage.texte, b), { kundenname: b.kundenname, absender: unterschrift, produkte: b.produkte, nachfass: b.stufe, versandBezahlt: b.versandBezahlt }), b);
        if (!platzhalterFrei(mail)) {
          for (const e of b.eintraege) ergebnis.fehler.push({ ...kurzVon(e), fehler: mail ? 'In der Vorlage bliebe ein Platzhalter stehen – nicht verschickt.' : `Die Vorlage für „${STUFE_LABEL[b.stufe]}“ fehlt.` });
          continue;
        }
        const an = b.an;
        // Eine Zeile je Mail; bei einer Sammelmail nennt sie alle Bestellungen.
        const kurz = { ...kurzVon(b.eintraege[0]), orderName: b.eintraege.map(e => e.orderName).join(', '), stufe: b.stufe, bestellungen: b.eintraege.length };
        if (probe) { ergebnis.geplant.push({ ...kurz, an, betreff: mail.betreff, text: mail.text }); continue; }

        // Die Mails davor haben gedauert: was "Jetzt senden" oder "Abgemeldet" inzwischen geschrieben hat, zaehlt.
        // Zwischen diesem Lesen und dem sichern() unten steht kein await.
        let frisch;
        let stopp;
        try {
          frisch = leseVersand(versandPfad(dir));
          stopp = abgemeldeteAdressen(leseStoppliste(stopplistePfad(dir)));
        } catch (err) {
          for (const e of b.eintraege) ergebnis.fehler.push({ ...kurzVon(e), fehler: `Nicht verschickt: ${err?.message || err}` });
          continue;
        }
        if (stopp.has(String(an).trim().toLowerCase())) {
          for (const e of b.eintraege) ergebnis.uebersprungen.push({ ...kurzVon(e), grund: 'abgemeldet' });
          continue;
        }
        // Ganzes Buendel ueberspringen, nicht einzelne herausnehmen: die Sammelmail nennt alle Bestellungen.
        // Die uebrigen bleiben faellig und gehen beim naechsten Lauf neu gebuendelt raus.
        if (b.eintraege.some(e => schonVerschickt(frisch, e.orderId, e.stufe)) || adresseGesperrt(frisch.sendungen, an, jetzt)) {
          for (const e of b.eintraege) ergebnis.uebersprungen.push({ ...kurzVon(e), grund: 'inzwischen anderweitig verschickt' });
          continue;
        }

        // Je Bestellung ein Eintrag VOR dem Senden: bricht der Lauf danach ab, geht fuer keine eine zweite Mail raus.
        const posten = b.eintraege.map((e) => {
          const eintrag = { id: randomBytes(6).toString('hex'), am: jetzt.toISOString(), orderId: e.orderId, orderName: e.orderName, stufe: e.stufe, an, betreff: mail.betreff, kopie: kopieAn, status: 'sendet', messageId: null, fehler: null, ...(e.vermutlich ? { vermutlich: true } : {}) };
          eigene.push(eintrag);
          return { e, eintrag };
        });
        sichern();
        try {
          const r = await senden(pf.zugang, { von: { name: pf.zugang.absenderName, adresse: pf.zugang.absender }, an: [an], bcc: kopieAn ? [kopieAn] : [], betreff: mail.betreff, text: mail.text, datum: jetzt });
          for (const { eintrag } of posten) { eintrag.status = 'gesendet'; eintrag.messageId = r?.messageId || null; }
          if (!ersterVersand) ersterVersand = jetzt.toISOString();
        } catch (err) {
          // Nachricht schon uebergeben, Antwort blieb aus (err.unklar): sie kann angekommen sein. Die Eintraege bleiben
          // "sendet" - der naechste Lauf sendet nicht noch einmal, er traegt nur die Zeitleiste nach (#2651).
          const unklar = err?.unklar === true;
          const grund = String(err?.message || err).slice(0, 300);
          const fehler = unklar ? `Unklar, ob die E-Mail rausging (${grund}) – wird nicht noch einmal gesendet, bitte im Postfach nachsehen.` : grund;
          for (const { e, eintrag } of posten) {
            // Diese Meldung ist die eine Meldung: der Abgleich im naechsten Lauf meldet sie nicht noch einmal.
            if (unklar) { eintrag.unklar = true; eintrag.unklarGemeldet = true; }
            else eintrag.status = 'fehler';
            eintrag.fehler = grund;
            ergebnis.fehler.push({ ...kurzVon(e), fehler });
          }
          sichern();
          continue;
        }
        sichern();
        for (const { e, eintrag } of posten) {
          try {
            await schrittSetzen(e, mail.betreff);
            eintrag.status = 'vermerkt';
          } catch (err) {
            // Die Mail ist raus - das bleibt im Protokoll stehen, der naechste Lauf traegt die Zeitleiste nach.
            ergebnis.fehler.push({ ...kurzVon(e), fehler: `E-Mail verschickt, Zeitleiste nicht geschrieben: ${err?.message || err}` });
          }
        }
        sichern();
        ergebnis.verschickt.push({ ...kurz, an, betreff: mail.betreff, kopie: kopieAn });
      }
      if (!probe) {
        const lauf = { am: jetzt.toISOString(), verschickt: ergebnis.verschickt.length, nachgetragen: ergebnis.nachgetragen.length, uebersprungen: ergebnis.uebersprungen.length, fehler: ergebnis.fehler.length, kopie: kopieAn, ...(gehalten.length ? { gehalten } : {}) };
        sichern({ lauf });
        audit({ actor: AUTOMATISCH, action: 'nachfassen-lauf', ...lauf });
      }
      return ergebnis;
    },

    /**
     * Knopf "Jetzt senden" in der Karte: EINE Nachfrage sofort vom Firmenpostfach, mit dem Text,
     * den der Mitarbeiter im Feld sieht (und ggf. angepasst hat). Dieselben Schutzregeln wie der
     * Lauf: Empfaenger kommt nur aus den Bestelldaten (nie aus dem Browser), Stoppliste und
     * Versandprotokoll werden frisch gelesen, kein Platzhalter erreicht den Kunden, dieselbe
     * Stufe geht nie zweimal raus. Danach Zeitleiste "nachgefasst" mit dem Namen des Absenders.
     *
     * @param {{orderId: string, stufe?: string, betreff?: string, text?: string}} payload
     * @param {object} [o]
     * @param {Function} [o.senden] Versandfunktion (Tests: SMTP-Attrappe)
     */
    async kundenNachfassenEinzeln(payload = {}, benutzer = null, { senden = smtpSenden } = {}) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Rolle „lesen“ darf keine E-Mails verschicken.');
      const actor = benutzer?.name || null;
      if (!actor) throw new ApiError(403, 'Bitte anmelden – wer die E-Mail verschickt, wird festgehalten.');
      const orderId = String(payload?.orderId || '');
      if (!orderId) throw new ApiError(400, 'orderId ist Pflicht', { missing: ['orderId'] });
      const dir = privatDirPath || privatDir();
      const jetzt = now();

      const pf = lesePostfach(postfachPfad(dir));
      if (!pf.zugang) throw new ApiError(409, pf.hinweis || 'Das Firmenpostfach ist nicht eingerichtet.');
      let stoppliste;
      let versand;
      try {
        stoppliste = abgemeldeteAdressen(leseStoppliste(stopplistePfad(dir)));
        versand = leseVersand(versandPfad(dir));
      } catch (e) {
        throw new ApiError(409, `Nicht verschickt: ${e.message}`);
      }
      const bestellungen = this.kundenBestellungen();
      if (!bestellungen.verfuegbar) throw new ApiError(409, bestellungen.hinweis || 'Bestelldaten fehlen.');
      const { offen, pruefen, abgemeldet } = musterNachfassen(bestellungen.zeilen, { jetzt, abgemeldet: stoppliste });
      if (abgemeldet.some(a => a.orderId === orderId)) throw new ApiError(409, 'Der Kunde hat sich abgemeldet – keine Nachfragen mehr.');
      // Auch zurueckgehaltene (#3694): hier hat ein Mensch nachgesehen und den Text vor sich.
      const e = [...offen, ...pruefen].find(o => o.orderId === orderId);
      if (!e) throw new ApiError(409, 'Für diese Bestellung steht keine Nachfrage mehr an – schon nachgefasst? Seite neu laden.');
      if (payload?.stufe && payload.stufe !== e.stufe) throw new ApiError(409, 'Der Stand hat sich inzwischen geändert – Seite neu laden.');
      if (e.kontakt.weg !== 'email') throw new ApiError(409, 'Für diesen Kunden ist keine E-Mail-Adresse hinterlegt.');
      const vorher = schonVerschickt(versand, orderId, e.stufe);
      if (vorher) {
        const am = new Date(vorher.am).toLocaleDateString('de-DE');
        throw new ApiError(409, vorher.unklar
          ? `Am ${am} blieb unklar, ob diese E-Mail rausging – nichts doppelt verschickt. Bitte im Postfach (Gesendet) nachsehen.`
          : `Diese E-Mail ist schon am ${am} rausgegangen – nichts doppelt verschickt.`);
      }

      // Text aus dem Feld der Karte; ohne Angabe die Vorlage, unterschrieben vom Absender.
      let mail;
      if (payload?.text != null) {
        mail = { betreff: String(payload.betreff ?? '').trim(), text: String(payload.text).replace(/\r\n/g, '\n').trim() };
      } else {
        const vorlage = this.kundenMusterTexte();
        mail = vorlage.verfuegbar ? fuelleText(vorlageFuer(vorlage.texte, e), { kundenname: e.kundenname, absender: actor, produkte: e.produkte, nachfass: e.stufe, versandBezahlt: e.versandBezahlt }) : null;
        if (!mail) throw new ApiError(409, vorlage.hinweis || `Die Vorlage für „${STUFE_LABEL[e.stufe]}“ fehlt.`);
      }
      if (!mail.betreff || /[\r\n]/.test(mail.betreff) || mail.betreff.length > 200) throw new ApiError(400, 'Bitte einen Betreff in einer Zeile angeben (höchstens 200 Zeichen).');
      if (!mail.text || mail.text.length > 20000) throw new ApiError(400, 'Der Text der E-Mail fehlt oder ist zu lang.');
      if (!platzhalterFrei(mail)) throw new ApiError(400, 'Im Text steht noch ein Platzhalter in {geschweiften Klammern} – bitte ersetzen.');

      const an = e.kontakt.email;
      const kopieAn = kopieNoetig({ ersterVersandAm: versand.ersterVersandAm, jetzt, immer: pf.zugang.kopieImmer }) ? pf.zugang.kopie : null;
      // Reihenfolge wie im Lauf: erst "sendet" vermerken, dann senden - ein Abbruch fuehrt nie zu einer zweiten Mail.
      const eintrag = { id: randomBytes(6).toString('hex'), am: jetzt.toISOString(), orderId, orderName: e.orderName, stufe: e.stufe, an, betreff: mail.betreff, kopie: kopieAn, von: actor, status: 'sendet', messageId: null, fehler: null, ...(e.vermutlich ? { vermutlich: true } : {}) };
      // Jedes Schreiben liest das Protokoll frisch und setzt nur den eigenen Eintrag: waehrend des Sendens koennen
      // der Lauf oder ein zweiter Klick ihre Eintraege gespeichert haben - die sperren gegen eine zweite Mail.
      const sichern = () => {
        const frisch = leseVersand(versandPfad(dir));
        const i = frisch.sendungen.findIndex(s => s?.id === eintrag.id);
        if (i >= 0) frisch.sendungen[i] = eintrag; else frisch.sendungen.push(eintrag);
        if (['gesendet', 'vermerkt'].includes(eintrag.status) && !frisch.ersterVersandAm) frisch.ersterVersandAm = eintrag.am;
        schreibeVersand(versandPfad(dir), frisch);
      };
      sichern();
      try {
        const r = await senden(pf.zugang, { von: { name: pf.zugang.absenderName, adresse: pf.zugang.absender }, an: [an], bcc: kopieAn ? [kopieAn] : [], betreff: mail.betreff, text: mail.text, datum: jetzt });
        eintrag.status = 'gesendet';
        eintrag.messageId = r?.messageId || null;
      } catch (err) {
        eintrag.fehler = String(err?.message || err).slice(0, 300);
        // Wie bei der Terminmail: Nachricht schon uebergeben, Antwort blieb aus - sie kann angekommen sein. Der Eintrag
        // bleibt "sendet" und sperrt diese Stufe; nur eine eindeutige Ablehnung gibt sie fuer den naechsten Klick frei (#2651).
        const unklar = err?.unklar === true;
        if (unklar) eintrag.unklar = true;
        else eintrag.status = 'fehler';
        sichern();
        audit({ actor, action: 'nachfassen-einzeln', orderId, stufe: e.stufe, status: unklar ? 'unklar' : 'fehler' });
        throw new ApiError(502, unklar
          ? `Unklar, ob die E-Mail rausging: ${eintrag.fehler}. Per Klick geht diese Nachfrage nicht noch einmal raus – bitte im Postfach (Gesendet) nachsehen.`
          : `E-Mail nicht verschickt: ${eintrag.fehler}`);
      }
      sichern();
      let zeitleisteFehler = null;
      try {
        await auftragsSchrittSetzen({ orderId, schritt: 'nachgefasst', notiz: `${STUFE_LABEL[e.stufe]} per E-Mail aus dem Control Center: „${mail.betreff}“` }, benutzer, actor, { vermutlich: e.vermutlich === true });
        eintrag.status = 'vermerkt';
      } catch (err) {
        // Die Mail ist raus; der naechste Lauf traegt die Zeitleiste nach (schonVerschickt), statt neu zu senden.
        zeitleisteFehler = String(err?.message || err);
      }
      sichern();
      audit({ actor, action: 'nachfassen-einzeln', orderId, stufe: e.stufe, status: eintrag.status, kopie: kopieAn });
      merke(benutzer, actor, 'Muster nachgefasst per E-Mail', String(e.orderName || orderId));
      return { ok: true, an, kopie: kopieAn, stufe: e.stufe, zeitleisteFehler, stand: this.kundenMusterTexte() };
    },

    /**
     * Knopf "Jetzt per E-Mail senden" im Dialog "Liefertermin an den Kunden" (Inhaber 05.12.2026): EINE Mail vom
     * Firmenpostfach mit dem Text, den der Mitarbeiter im Dialog sieht (und ggf. angepasst hat). Von selbst geht
     * nie etwas raus. Schutzregeln wie bei "Muster nachfassen":
     *   - Empfaenger nur aus den Bestelldaten, nie aus dem Browser
     *   - nur wenn eine Auftragsbestaetigung (oder ein bestaetigter Termin) einen Termin nennt; hat er sich seit
     *     dem Oeffnen des Dialogs geaendert, wird abgelehnt (payload.vermerk)
     *   - was der Kunde zuletzt bekommen hat, geht nicht noch einmal raus: Protokoll
     *     nachfassen/liefertermin-versand.json ("sendet" vor dem Senden) und der Vermerk im Verlauf der Bestellung;
     *     verglichen wird je Termin (terminSchonMitgeteilt), damit eine Teillieferung keine zweite Mail ausloest
     *   - ein abgelaufener Termin geht nicht raus (terminVorbei)
     *   - bleibt die Antwort des Mailservers nach der Uebergabe aus (err.unklar), bleibt der Termin gesperrt
     *   - kein Platzhalter und kein leerer Text erreichen den Kunden
     * Danach steht der Vermerk (KUNDE_INFORMIERT_VERMERK) als Notiz im Verlauf - mit dem Namen des Absenders.
     *
     * @param {{orderId: string, vermerk?: string, betreff?: string, text?: string}} payload
     * @param {object} [o]
     * @param {Function} [o.senden] Versandfunktion (Tests: SMTP-Attrappe)
     */
    async kundenLieferterminSenden(payload = {}, benutzer = null, { senden = smtpSenden } = {}) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Rolle „lesen“ darf keine E-Mails verschicken.');
      const actor = benutzer?.name || null;
      if (!actor) throw new ApiError(403, 'Bitte anmelden – wer die E-Mail verschickt, wird festgehalten.');
      const orderId = String(payload?.orderId || '');
      if (!orderId) throw new ApiError(400, 'orderId ist Pflicht', { missing: ['orderId'] });
      const dir = privatDirPath || privatDir();
      const jetzt = now();

      const pf = lesePostfach(postfachPfad(dir));
      if (!pf.zugang) throw new ApiError(409, pf.hinweis || 'Das Firmenpostfach ist nicht eingerichtet.');
      const protokoll = lieferterminVersandPfad(dir);
      let versand;
      try { versand = leseVersand(protokoll); } catch (e) { throw new ApiError(409, `Nicht verschickt: ${e.message}`); }
      const bestellungen = this.kundenBestellungen();
      if (!bestellungen.verfuegbar) throw new ApiError(409, bestellungen.hinweis || 'Bestelldaten fehlen.');
      const z = bestellungen.zeilen.find(x => x.orderId === orderId);
      if (!z) throw new ApiError(404, 'Bestellung nicht gefunden – Bestelldaten evtl. inzwischen aktualisiert.');
      if (z.storniert) throw new ApiError(409, 'Die Bestellung ist storniert – keine Terminnachricht.');
      const n = terminNachricht(z);
      if (!n) throw new ApiError(409, 'Zu dieser Bestellung nennt keine Auftragsbestätigung einen Termin (mehr) – Seite neu laden.');
      if (payload?.vermerk != null && String(payload.vermerk) !== n.vermerk) throw new ApiError(409, 'Der Termin hat sich inzwischen geändert – Seite neu laden.');
      const an = adresse(z.email);
      if (!an) throw new ApiError(409, 'Für diesen Kunden ist keine E-Mail-Adresse hinterlegt.');
      const tagDe = t => new Date(t).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' });
      // Ein abgelaufener Termin geht nicht mehr als "voraussichtlich am ..." raus - erst beim Lieferanten nachfragen.
      const vorbei = terminVorbei(n, kalendertag(jetzt));
      if (vorbei) throw new ApiError(409, `Der Termin der Auftragsbestätigung (${tagDe(vorbei)}) ist schon vorbei – bitte erst beim Lieferanten nachfragen. Nichts verschickt.`);
      // Gesperrt ist, was der Kunde ZULETZT bekommen hat: die juengere Spur aus Protokoll (auch "sendet" = Ausgang
      // unklar) und Vermerk im Verlauf (auch von Hand gesetzt). Nennt sie schon jeden Termin von heute, geht nichts
      // raus - auch nicht nach einer Teillieferung, die nur den Vermerk kuerzt. Ein Termin, der zurueckkehrt
      // (A, dann B, dann wieder A), darf dagegen raus: der Kunde kennt zuletzt B.
      const zeit = t => { const ms = new Date(t).getTime(); return Number.isFinite(ms) ? ms : 0; };
      const sendung = versand.sendungen.filter(s => s && String(s.orderId) === orderId && ['sendet', 'gesendet', 'vermerkt'].includes(s.status)).at(-1) || null;
      const notiz = (z.verlaufNotizen || []).filter(x => String(x?.text || '').startsWith(KUNDE_INFORMIERT_VERMERK)).at(-1) || null;
      const zuletzt = [sendung && { am: sendung.am, vermerk: sendung.stufe, sendung }, notiz && { am: notiz.am, vermerk: notiz.text }]
        .filter(Boolean).sort((a, b) => zeit(a.am) - zeit(b.am)).at(-1) || null;
      if (zuletzt && terminSchonMitgeteilt(zuletzt.vermerk, n.vermerk)) {
        if (zuletzt.sendung?.status === 'sendet') throw new ApiError(409, `Bei der E-Mail vom ${tagDe(zuletzt.am)} ist offen, ob sie rausging (keine Antwort vom Mailserver) – per Klick geht dieser Termin deshalb nicht noch einmal raus. Bitte im Postfach nachsehen und bei Bedarf über „Im Mailprogramm öffnen“ schreiben.`);
        throw new ApiError(409, zuletzt.sendung
          ? `Dieser Termin ist schon am ${tagDe(zuletzt.am)} per E-Mail an den Kunden gegangen – nichts doppelt verschickt.`
          : `Dieser Termin wurde dem Kunden schon am ${tagDe(zuletzt.am)} mitgeteilt (Vermerk im Verlauf) – nichts doppelt verschickt.`);
      }

      // Text aus dem Feld des Dialogs; ohne Angabe der Vorschlag aus der Auftragsbestaetigung.
      const mail = payload?.text != null
        ? { betreff: String(payload.betreff ?? n.betreff).trim(), text: String(payload.text).replace(/\r\n/g, '\n').trim() }
        : { betreff: n.betreff, text: n.text };
      if (!mail.betreff || /[\r\n]/.test(mail.betreff) || mail.betreff.length > 200) throw new ApiError(400, 'Bitte einen Betreff in einer Zeile angeben (höchstens 200 Zeichen).');
      if (!mail.text || mail.text.length > 20000) throw new ApiError(400, 'Der Text der E-Mail fehlt oder ist zu lang.');
      if (!platzhalterFrei(mail)) throw new ApiError(400, 'Im Text steht noch ein Platzhalter in {geschweiften Klammern} – bitte ersetzen.');

      // Blindkopie ans Buero wie beim Nachfassen: in der ersten Woche nach dem ersten Versand, danach nur mit "kopieImmer".
      const kopieAn = kopieNoetig({ ersterVersandAm: versand.ersterVersandAm, jetzt, immer: pf.zugang.kopieImmer }) ? pf.zugang.kopie : null;
      // Erst "sendet" vermerken, dann senden - ein Abbruch fuehrt nie zu einer zweiten Mail.
      const eintrag = { id: randomBytes(6).toString('hex'), am: jetzt.toISOString(), orderId, orderName: z.orderName, stufe: n.vermerk, an, betreff: mail.betreff, kopie: kopieAn, von: actor, status: 'sendet', messageId: null, fehler: null };
      // Jedes Schreiben liest das Protokoll frisch und setzt nur den eigenen Eintrag: waehrend des Sendens kann eine
      // zweite Terminmail (andere Bestellung) ihren Eintrag gespeichert haben - der darf nicht ueberschrieben werden.
      const sichern = () => {
        const frisch = leseVersand(protokoll);
        const i = frisch.sendungen.findIndex(s => s?.id === eintrag.id);
        if (i >= 0) frisch.sendungen[i] = eintrag; else frisch.sendungen.push(eintrag);
        if (frisch.sendungen.length > 500) frisch.sendungen = frisch.sendungen.slice(-500);
        if (['gesendet', 'vermerkt'].includes(eintrag.status) && !frisch.ersterVersandAm) frisch.ersterVersandAm = eintrag.am;
        schreibeVersand(protokoll, frisch);
      };
      sichern();
      try {
        const r = await senden(pf.zugang, { von: { name: pf.zugang.absenderName, adresse: pf.zugang.absender }, an: [an], bcc: kopieAn ? [kopieAn] : [], betreff: mail.betreff, text: mail.text, datum: jetzt });
        eintrag.status = 'gesendet';
        eintrag.messageId = r?.messageId || null;
      } catch (err) {
        eintrag.fehler = String(err?.message || err).slice(0, 300);
        // Nachricht schon uebergeben, Antwort blieb aus: sie kann angekommen sein. Der Eintrag bleibt "sendet" und
        // sperrt den Termin - nur eine eindeutige Ablehnung gibt ihn fuer den naechsten Klick wieder frei.
        const unklar = err?.unklar === true;
        if (!unklar) eintrag.status = 'fehler';
        sichern();
        audit({ actor, action: 'liefertermin-mail', orderId, status: unklar ? 'unklar' : 'fehler' });
        throw new ApiError(502, unklar
          ? `Unklar, ob die E-Mail rausging: ${eintrag.fehler}. Per Klick geht dieser Termin nicht noch einmal raus – bitte im Postfach nachsehen.`
          : `E-Mail nicht verschickt: ${eintrag.fehler}`);
      }
      sichern();
      let verlaufFehler = null;
      try {
        await auftragsSchrittSetzen({ orderId, schritt: 'notiz', notiz: n.vermerk }, benutzer, actor);
        eintrag.status = 'vermerkt';
      } catch (err) {
        // Die Mail ist raus; das Protokoll verhindert die zweite, auch wenn der Vermerk im Verlauf fehlt.
        verlaufFehler = String(err?.message || err);
      }
      sichern();
      audit({ actor, action: 'liefertermin-mail', orderId, status: eintrag.status, kopie: kopieAn });
      merke(benutzer, actor, 'Liefertermin per E-Mail mitgeteilt', String(z.orderName || orderId));
      return { ok: true, an, kopie: kopieAn, vermerk: n.vermerk, verlaufFehler };
    },

    /**
     * "Kunde fertig": setzt ALLE offenen Positionen einer Bestellung auf
     * Erledigt - bewusster Sammelschritt mit Rueckfrage im Browser und
     * Protokolleintrag (wer/wann je Position ueber merke()), nie ein
     * stiller Massenwechsel.
     */
    async kundenBestellungFertig(payload = {}, benutzer = null) {
      const actor = benutzer?.name || await currentUser();
      if (!actor) throw new ApiError(403, 'gh ist nicht angemeldet – keine Schreibaktion möglich');
      const { orderId, lineItemIds, notiz } = payload || {};
      if (!orderId || !Array.isArray(lineItemIds) || !lineItemIds.length) {
        throw new ApiError(400, 'orderId und lineItemIds sind Pflicht', { missing: ['orderId', 'lineItemIds'] });
      }
      const dir = privatDirPath || privatDir();
      const file = auftragsstatusPfad(dir);
      const modell = ladeBestellModell(dir);
      const auftrag = [...(modell?.auftraege || []), ...(modell?.testauftraege || [])].find(a => a.id === orderId) || null;
      const positionen = auftrag?.positionen || [];
      const ids = [...new Set(lineItemIds.map(String))];
      // Was vorher noch nicht erledigt war, wird gleich in Shopify gebucht - ohne Kundenmail, ausser die
      // Rueckfrage liess "Kunde per Mail informieren" angehakt (kundeInformieren, nur Ware vor "raus", w-276).
      const vorher = leseAuftragsstatus(file);
      const neuErledigt = ids.filter(id => vorher[positionKey(orderId, id)]?.status !== 'erledigt');
      let eintraege;
      try {
        eintraege = setzeStatusPositionen(file, ids.map(lineItemId => { const p = positionen.find(p => p.lineItemId === lineItemId); return { orderId, lineItemId, status: 'erledigt', actor, bestellmenge: p?.bestellSoll || p?.bestellmenge || null, notiz: notiz || 'Kunde fertig (Sammelschritt)', jetzt: now(),
          versandMail: erledigtMail(payload.kundeInformieren, p, vorher[positionKey(orderId, lineItemId)]) }; }));
      } catch (e) {
        if (e instanceof AuftragsstatusFehler) throw new ApiError(e.status, e.message);
        throw e;
      }
      if (auftrag) lagerAbgangFestschreiben(dir, auftrag, neuErledigt, actor);
      audit({ actor, action: 'auftragsstatus-kunde-fertig', orderId, anzahl: eintraege.length });
      merke(benutzer, actor, 'Kunde fertig', `${auftrag?.name || orderId}: ${eintraege.length} Artikel`);
      const shopifyErgebnis = await erledigtBuchen({ dir, auftrag: auftrag || auftragFuerVersand(dir, String(orderId)), lineItemIds: neuErledigt, benutzer, actor });
      const stand = leseAuftragsstatus(file);
      // Eintraege nach der Buchung (mit Versandvermerk), in derselben Reihenfolge wie bisher.
      return { ok: true, anzahl: eintraege.length, eintraege: eintraege.map(e => stand[positionKey(e.orderId, e.lineItemId)] || e), ...(shopifyErgebnis ? { shopify: shopifyErgebnis } : {}) };
    },

    /** Rueckruf-/Beratungs-Arbeitsliste, aelteste zuerst, mit lokalem Bearbeitungsstatus. */
    kundenRueckrufe() {
      const dir = privatDirPath || privatDir();
      const modell = ladeBestellModell(dir);
      if (!modell) return { verfuegbar: false, quelle: path.join(dir, 'bestelluebersicht', 'orders.json'), hinweis: 'orders.json fehlt.' };
      const statusAlle = leseRueckrufe(rueckrufePfad(dir));
      // Mit statusAlle: auch Rueckrufwuensche aus der Musterberatung im Warenkorb (ohne Bestellung).
      const zeilen = [...rueckrufliste(modell, statusAlle), ...this._terminKarten(dir, modell)].map(z => {
        const s = statusAlle[z.orderId];
        return {
          ...z, status: s?.status || 'offen', notiz: s?.notiz || null,
          aktualisiertAm: s?.aktualisiertAm || null, aktualisiertVon: s?.aktualisiertVon || null,
          wiedervorlage: s?.wiedervorlage || null,
        };
      });
      return { verfuegbar: true, zeilen };
    },

    /** Absprache-Stand je Bestellung (Speditionsware direkt zum Kunden), nur offene/relevante. */
    _terminStaende(dir, modell) {
      let statusAlle = {}, termine = {};
      try { statusAlle = leseAuftragsstatus(auftragsstatusPfad(dir)); } catch { /* ohne Stand keine Karten */ }
      try { termine = this._privatJson(path.join(dir, 'bestelluebersicht', 'kundentermine.json'), {}); } catch { /* ebenso */ }
      const heute = kalendertag(now());
      const m = new Map();
      for (const a of modell?.auftraege || []) {
        const st = absprachestand(a, statusAlle, termine[a.id] || null, heute);
        if (st) m.set(String(a.id), { auftrag: a, stand: st });
      }
      return m;
    },

    /**
     * Genau eine Karte "Liefertermin ausmachen" je Bestellung in der Rueckrufliste, solange Tag oder
     * Meldung fehlen. Schluessel "termin-<id>": eigener Status neben einem Beratungsrueckruf derselben
     * Bestellung. Wiedervorlage taeglich (immer heute faellig), nach 3 Tagen rot.
     */
    _terminKarten(dir, modell) {
      const heute = kalendertag(now());
      return [...this._terminStaende(dir, modell).values()].filter(x => !x.stand.fertig).map(({ auftrag, stand }) => {
        const basis = rueckrufZeile(auftrag);
        return { ...basis, orderId: `termin-${auftrag.id}`, bestellId: String(auftrag.id), quelle: 'liefertermin',
          thema: `Liefertermin ausmachen ${auftrag.name || ''}`.trim(), datum: stand.seit || basis.datum, faelligAb: heute, absprache: stand };
      });
    },

    /**
     * Setzt den Bearbeitungsstatus eines Rueckrufs (offen/angerufen/erledigt).
     *
     * Rein lokal - es wird eine JSON-Datei geschrieben, nichts auf GitHub.
     * Frueher verlangte diese Funktion trotzdem ein angemeldetes gh und brach
     * sonst mit 403 ab; ausserdem stand am Eintrag der GitHub-Login statt der
     * Person, die wirklich angerufen hat.
     */
    async kundenRueckrufSetzen(payload = {}, benutzer = null) {
      const actor = benutzer?.name || benutzer?.kuerzel || await currentUser() || 'Unbekannt';
      const { orderId, status, notiz, wiedervorlage, thema } = payload || {};
      if (!orderId) throw new ApiError(400, 'orderId ist Pflicht');
      if (!RUECKRUF_STATUS.includes(status)) throw new ApiError(400, `Unbekannter Status „${status}"`, { missing: [`Status muss einer von ${RUECKRUF_STATUS.join(', ')} sein`] });
      const dir = privatDirPath || privatDir();
      const file = rueckrufePfad(dir);
      let eintrag;
      try {
        eintrag = setzeRueckrufStatus(file, { orderId, status, actor, notiz, wiedervorlage, thema, jetzt: now() });
      } catch (e) {
        if (e instanceof RueckrufFehler) throw new ApiError(400, e.message);
        if (e instanceof RueckrufeGesperrt) throw new ApiError(409, e.message);
        throw e;
      }
      audit({ actor, action: 'rueckruf', orderId, status });
      merke(benutzer, actor, 'Rückruf', `${orderId}: ${status}`);
      return { ok: true, eintrag };
    },

    /**
     * "Muster anrufen": wer seit 5 Tagen Muster hat, samt Ergebnis, Notizen und Zaehlung der Gruende.
     * Abgemeldete (Stoppliste der Nachfrage-Mails) stehen nicht drin.
     */
    kundenMusterAnrufe() {
      const dir = privatDirPath || privatDir();
      const bestellungen = this.kundenBestellungen();
      if (!bestellungen.verfuegbar) return { verfuegbar: false, hinweis: bestellungen.hinweis || 'Bestelldaten fehlen.' };
      const abgemeldet = [...abgemeldeteAdressen(leseStoppliste(stopplistePfad(dir))).keys()];
      // Die Beobachtung ist Beiwerk: kann sie nicht gelesen werden, bleibt die Liste benutzbar.
      let wirkung = null;
      try { wirkung = this.kundenMusterwirkung()?.zahlen || null; } catch { /* meldet der Reiter Musterwirkung selbst */ }
      return {
        verfuegbar: true,
        ...musterAnrufliste(bestellungen.zeilen, leseMusterAnrufe(musterAnrufePfad(dir)), { jetzt: now(), abgemeldet }),
        kennzahlen: musterKennzahlen(bestellungen.zeilen, wirkung, { jetzt: now() }),
      };
    },

    /**
     * "Heute": die jetzt roten To-do-IDs fuer den Tag merken und zurueckgeben, welche davon seit dem
     * Vortag neu rot sind (#2241, operations/lib/rotstand.mjs). Eine kaputte Ablage ist ein 500, nie leer.
     */
    heuteRotstandMerken(payload = {}, benutzer = null) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Rolle „lesen“ darf keine Änderungen vornehmen.');
      try {
        return merkeRot(rotstandPfad(privatDirPath || privatDir()), payload?.ids, { jetzt: now() });
      } catch (e) {
        if (e instanceof RotstandFehler) throw new ApiError(400, e.message);
        throw e;
      }
    },

    /**
     * Ergebnis und/oder Notiz eintragen, fuer alle Bestellungen des Kunden. Erst die eigene Ablage
     * (die Aussage des Kunden geht nie verloren), dann die Zeitleiste: "kein Interesse" und
     * "bestellt" beenden auch die Nachfrage-Mails, ein Gespraech zaehlt als "nachgefasst".
     */
    async kundenMusterAnrufSetzen(payload = {}, benutzer = null) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Rolle „lesen“ darf keine Änderungen vornehmen.');
      const actor = benutzer?.name || benutzer?.kuerzel || await currentUser() || 'Unbekannt';
      const dir = privatDirPath || privatDir();
      const orderIds = Array.isArray(payload?.orderIds) ? payload.orderIds.map(String) : [];
      if (!orderIds.length || orderIds.length > 50) throw new ApiError(400, 'Bestellung fehlt');
      const muster = new Set((this.kundenBestellungen().zeilen || []).filter(z => z.auftragsart === 'muster').map(z => z.orderId));
      if (!orderIds.every(id => muster.has(id))) throw new ApiError(404, 'Musterbestellung nicht gefunden – Bestelldaten evtl. inzwischen aktualisiert.');
      const ergebnis = payload?.ergebnis || null;
      let neu;
      try {
        neu = trageAnrufEin(musterAnrufePfad(dir), { orderIds, ergebnis, notiz: payload?.notiz, wiedervorlage: payload?.wiedervorlage || null, actor, jetzt: now() });
      } catch (e) {
        if (e instanceof MusterAnrufFehler) throw new ApiError(400, e.message);
        throw e;
      }
      const art = anrufErgebnis(ergebnis);
      const notiz = String(payload?.notiz ?? '').trim();
      const text = [`Muster anrufen: ${art ? anrufErgebnisText(ergebnis) : 'Notiz'}`, notiz || null].filter(Boolean).join(' – ');
      const zeitleisteFehler = [];
      for (const orderId of orderIds) {
        const vorherSchritt = anrufErgebnis(neu[orderId].vorher?.ergebnis)?.schritt || null;
        const schritte = [];
        // Korrektur: "kein Interesse" zuruecknehmen, wenn es doch etwas anderes war.
        if (art && vorherSchritt && vorherSchritt !== art.schritt) schritte.push({ schritt: 'zurueck', bezug: vorherSchritt });
        if (art?.schritt && art.schritt !== vorherSchritt) schritte.push({ schritt: art.schritt, notiz: text });
        else if (art?.erreicht && !neu[orderId].vorher?.nachgefasst) schritte.push({ schritt: 'nachgefasst', notiz: text });
        else schritte.push({ schritt: 'notiz', notiz: text });
        try {
          for (const s of schritte) await auftragsSchrittSetzen({ orderId, ...s }, benutzer, actor);
        } catch (e) { zeitleisteFehler.push(e.message); }
      }
      audit({ actor, action: 'muster-anruf', orderIds, ergebnis });
      merke(benutzer, actor, 'Muster anrufen', `${orderIds.length} Bestellung(en): ${art ? anrufErgebnisText(ergebnis) : 'Notiz'}`);
      return { ok: true, zeitleisteFehler: zeitleisteFehler[0] || null, stand: this.kundenMusterAnrufe() };
    },

    /** Service-Anfragen (Verlegeservice, Treppe, Aufmass): alle, neueste zuerst. */
    async kundenServiceanfragen() {
      const dir = privatDirPath || privatDir();
      // "Bitte pruefen" aus dem Lexware-Abgleich: nur der Grund, keine Angebotsnummer (Lexware ist Inhabersache).
      const pruefen = lexwarePruefenJeAnfrage(dir);
      const eintraege = leseServiceanfragen(serviceanfragenPfad(dir))
        .slice().sort((a, b) => (b.datum || '').localeCompare(a.datum || '') || (b.id || '').localeCompare(a.id || ''))
        .map(e => (pruefen[e.id] ? { ...e, lexwarePruefen: pruefen[e.id].grund } : e));
      const abgleich = await serviceLaden.abrufen(eintraege);
      if (!abgleich.verfuegbar) return { verfuegbar: true, eintraege };
      return { verfuegbar: true, eintraege: serviceMitLaden(eintraege, abgleich, abgleich.basis),
        ladenAbgleich: { verfuegbar: abgleich.verfuegbar, grund: abgleich.grund || null } };
    },

    /**
     * Anfrage anlegen (ohne `id`) oder aendern (mit `id`). Rein lokal - die
     * Datei enthaelt Namen und Telefonnummern und gehoert nicht ins Repository.
     */
    kundenServiceanfrageSetzen(payload = {}, benutzer = null) {
      const actor = benutzer?.name || benutzer?.kuerzel || 'Inhaber';
      const { id = null, ...felder } = payload || {};
      const file = serviceanfragenPfad(privatDirPath || privatDir());
      try {
        if (id) {
          const eintrag = serviceanfrageAendern(file, String(id), felder, { actor, jetzt: now() });
          merke(benutzer, actor, 'Service-Anfrage', `${eintrag.id}: ${eintrag.status}`);
          return { ok: true, eintrag };
        }
        const { eintrag, doppelt } = serviceanfrageAnlegen(file, felder, { actor, jetzt: now() });
        if (!doppelt) merke(benutzer, actor, 'Service-Anfrage', `${eintrag.id}: angelegt`);
        return { ok: true, eintrag, doppelt };
      } catch (e) {
        if (e instanceof ServiceanfrageFehler) throw new ApiError(400, e.message);
        if (e instanceof ServiceanfragenGesperrt) throw new ApiError(409, e.message);
        throw e;
      }
    },

    /**
     * Lieferantenbelege aus dem Postfach (AB, Lieferschein, Avis, Storno): je Beleg Art,
     * Zuordnung zur Bestellung (sicher / Vorschlag / keine) und der Abgleich je Auftrag gegen
     * Auftragsfluss und Shopify. Gelesen wird nur die private Ablage - das Postfach liest der
     * geplante Claude-Lauf (operations/scripts/lieferbelege.mjs). Siehe ARCHITEKTUR §25.
     * Einkauf ueber Verkauf steht rot bei den Abweichungen; Betraege und den Text an den Vertreter
     * bekommt nur der Inhaber (auch der Notzugang: benutzer === null), wie bei der Rohertrag-Warnung.
     */
    einkaufBelege(benutzer = null) {
      const dir = privatDirPath || privatDir();
      // Rechnungspruefung (w-414): steht in jeder Antwort, auch wenn Belege oder Bestellungen fehlen.
      const mitPreisen = !benutzer || benutzer.rolle === 'inhaber';
      const rechnungen = this._rechnungspruefung();
      const kontext = this._belegKontext();
      if (!kontext.verfuegbar) return { verfuegbar: false, fehler: true, hinweis: kontext.hinweis, rechnungen };
      const { ablage, k, kandidaten, belege } = kontext;
      const { zeilen: abgleichZeilen, abweichungen } = belegAbgleich({ belege, kandidaten, jetzt: now() });
      const absenderZeilen = [k.stammdaten.absender?.kontaktName, k.stammdaten.absender?.firma];
      abweichungen.unshift(...einkaufUeberVerkauf({ belege, kandidaten }).map(w => (mitPreisen
        ? { ...w, entwurf: vertreterNachricht(w, { vertreter: k.stammdaten.lieferanten?.[w.lieferant]?.vertreter, absender: absenderZeilen }) }
        : ohneBetraege(w))));
      // AB-Abgleich neben "AB pruefen" - nur mit Schalter (`npm run -s belege -- schalter ab-abgleich`), Standard aus.
      if (leseBelegEinstellungen(dir).abAbgleich) {
        const { befunde } = this._abAbgleich(kontext);
        const beleg = new Map(belege.map(b => [b.id, b]));
        // Sammel-AB: der Befund gilt der ganzen AB - `auch` nennt die anderen Bestellungen, damit niemand einen Punkt der falschen zuschreibt.
        const fuerAnzeige = (f, a) => {
          const auch = f.orderNames.filter(n => n !== a.orderName);
          return { stand: f.stand, zeilen: befundZeilen(f), verglichen: f.verglichen, nichtVerglichen: f.nichtVerglichen, ...(auch.length ? { auch } : {}) };
        };
        for (const a of abweichungen.filter(x => x.art === 'ab_pruefen')) {
          const f = befunde.find(x => x.belegId === a.belegId);
          if (f) a.befund = fuerAnzeige(f, a);
          // Neueste AB ungelesen, nicht pruefbar oder zu einer anderen Position: eine aeltere, noch offene Abweichung darf nicht verschwinden.
          const aeltere = ungeklaerteAeltere(befunde, a).filter(x => belegOffenFuer(beleg.get(x.belegId), a.orderId));
          if (aeltere.length) a.aeltere = aeltere.map(x => ({ ...fuerAnzeige(x, a), belegId: x.belegId, datum: x.datum, ...(x.neuereFassung ? { neuereFassung: x.neuereFassung } : {}) }));
        }
      }
      // Name und Nummer nur der Bestellungen, die eine Zeile, ein Beleg oder ein Vorschlag nennt.
      const genannt = new Set([...abgleichZeilen.map(z => z.orderId), ...abweichungen.map(a => a.orderId), ...belege.flatMap(b => b.zuordnung.orderIds)]);
      const auftraege = Object.fromEntries(kandidaten.filter(c => genannt.has(c.orderId)).map(c => [c.orderId, { orderName: c.orderName, kundenname: c.kundenname, datum: c.datum }]));
      // Fuer "Zu Bestellung zuordnen": Shop-Bestellungen der letzten 120 Tage mit Lieferanten-Positionen.
      const grenze = now().getTime() - 120 * 86400000;
      const auswahl = kandidaten.filter(c => c.lieferanten.length && Date.parse(c.datum) >= grenze)
        .sort((a, b) => String(b.datum).localeCompare(String(a.datum)))
        .map(c => ({ orderId: c.orderId, orderName: c.orderName, kundenname: c.kundenname, lieferanten: c.lieferanten }));
      const lieferanten = Object.fromEntries(Object.entries(k.stammdaten.lieferanten || {}).map(([id, l]) => [id, l.name || id]));
      return {
        verfuegbar: true, hinweis: k.hinweis,
        letzterLauf: ablage.laeufe.at(-1) || null,
        // Die gelesenen Einkaufspreise bleiben im Server - die Belegliste geht an jede Rolle.
        // Auch die gelesenen AB-Positionen (pdf.ab) braucht nur der Server (_abVorschlaege).
        belege: belege.map(({ preise, ...b }) => (b.pdf?.ab === undefined ? b : { ...b, pdf: (({ ab, ...pdf }) => pdf)(b.pdf) })), zeilen: abgleichZeilen, abweichungen, auftraege, auswahl, lieferanten,
        absender: ablage.absender, rechnungen,
      };
    },

    /**
     * AB-Vorschlaege je Bestellung (operations/lib/ab-zuordnung.mjs, abVorschlaege): Auftragsbestaetigungen ohne unsere
     * Nummer, deren gelesener Inhalt (pdf.ab) zu einer bestellten, noch nicht gelieferten Position passt. Liest nur und
     * ordnet nichts zu - zugeordnet wird erst mit dem Klick in der Bestellliste (belegEntscheiden, Aktion zuordnen).
     * Gerechnet wird nur, wenn sich Belege, Auftragsfluss, Bestellungen oder Stammdaten geaendert haben.
     */
    _abVorschlaege() {
      const dir = privatDirPath || privatDir();
      const marke = [lieferbelegePfad(dir), auftragsstatusPfad(dir), path.join(dir, 'bestelluebersicht', 'orders.json'), stammdatenPfad(dir)]
        .map((f) => { try { const st = fs.statSync(f); return `${st.size}:${st.mtimeMs}`; } catch { return '-'; } }).join('|') + `|${now().toISOString().slice(0, 10)}`;
      if (abVorschlagStand.marke === marke) return abVorschlagStand.wert;
      const kontext = this._belegKontext();
      const wert = kontext.verfuegbar
        ? abVorschlaege(kontext.belege, offenePositionenAus(kontext.k.modell.auftraege, kontext.k.statusAlle), { jetzt: now(),
          offen: (orderId, lineItemId) => !['geliefert', 'raus', 'erledigt'].includes(kontext.k.statusAlle?.[`${orderId}::${lineItemId}`]?.status) })
        : {};
      abVorschlagStand = { marke, wert };
      return wert;
    },

    /**
     * AB-Abgleich (operations/lib/ab-abgleich.mjs): gelesene Auftragsbestaetigungen (pdf.ab), die schon fest einer Bestellung
     * zugeordnet sind, gegen Menge, Mass, Farbe und Liefertermin. Liest nur, bucht nichts, setzt keinen Haken "AB geprueft".
     */
    _abAbgleich(kontext = this._belegKontext(), { tage = 45 } = {}) {
      const { k, belege } = kontext;
      const plzJe = new Map(kontext.kandidaten.map(c => [c.orderId, c.plz]));
      const roh = new Map(k.modell.auftraege.flatMap(a => (a.positionen ?? []).map(p => [p.lineItemId, p])));
      let lieferzeit = new Map();
      try { lieferzeit = new Map(this._lexikonProdukte().map(p => [p?.handle, p?.lieferzeit])); } catch { /* ohne Lexikon fehlt nur der Terminvergleich mit dem Shop */ }
      const positionen = offenePositionenAus(k.modell.auftraege, k.statusAlle).map((p) => {
        const e = k.statusAlle?.[`${p.orderId}::${p.lineItemId}`] ?? null;
        // Ohne Vermerk ist jeder Weg, der nicht direkt zum Kunden geht, nur Vorgabe oder Vorschlag: nicht bekannt (null).
        const direkt = gehtDirekt(roh.get(p.lineItemId), e) || (lieferwegVon(roh.get(p.lineItemId), e)?.belegt ? false : null);
        return { ...p, termin: e?.beschaffung?.liefertermin ?? null, shopLieferzeit: lieferzeit.get(roh.get(p.lineItemId)?.handle) ?? null, direkt, lieferPlz: plzJe.get(p.orderId) ?? null,
          unterwegs: ['raus', 'geliefert', 'erledigt'].includes(e?.status) || versandVorschlag(roh.get(p.lineItemId) ?? {}, e) !== null };
      });
      const a = k.stammdaten?.absender;
      return abAbgleich(belege, positionen, { jetzt: now(), tage, eigenePlz: [UNSERE_PLZ, a?.kettelservice?.plz].filter(Boolean) });
    },

    /** Text des AB-Abgleichs fuer `npm run -s belege -- ab-abgleich` (Bestellnummern und Artikel, keine Kundennamen). */
    abAbgleichBericht({ alle = false, tage = 45 } = {}) {
      const kontext = this._belegKontext();
      if (!kontext.verfuegbar) return { verfuegbar: false, text: kontext.hinweis || 'Bestelldaten fehlen.' };
      const ergebnis = this._abAbgleich(kontext, { tage });
      return { verfuegbar: true, ...ergebnis, text: abAbgleichText(ergebnis, { alle }) };
    },

    /**
     * Belege mit Zuordnung und Lieferant plus die Bestellungen, gegen die zugeordnet wird - eine Ermittlung fuer
     * den Reiter "Belege", die Belegvermerke (belegvermerkeNachziehen) und die Messung. Liest nur.
     */
    _belegKontext() {
      const dir = privatDirPath || privatDir();
      let ablage;
      try { ablage = leseBelege(lieferbelegePfad(dir)); }
      catch (e) { if (e instanceof LieferbelegFehler) return { verfuegbar: false, hinweis: e.message }; throw e; }
      const k = this._lieferantenKontext();
      // Ohne Bestellungen ist weder "kein Shop-Auftrag" noch "nichts zu pruefen" belegt.
      if (!k.modell || !k.exportGueltig) return { verfuegbar: false, hinweis: k.hinweis || 'orders.json hat kein gültiges Bestellformat – bitte die Daten aktualisieren.' };
      const zeilen = k.modell ? bestellliste(k.modell, { statusAlle: k.statusAlle }) : [];
      const kandidaten = kandidatenAus(zeilen, k.statusAlle);
      // Lieferant: aus der Absenderdomain; ohne Treffer der, den ein Mensch beim Zuordnen gewaehlt hat.
      // Alte Eintraege nach den heutigen Regeln lesen (Faktura = Rechnung, Nummer im Anhangsnamen, Bezug aus der
      // Archiv-XML): nur im Speicher, gespeichert wird nichts (das macht operations/scripts/lieferbelege-neu-bewerten.mjs).
      const archiv = archivBezuege(dir);
      const mitLieferant = Object.values(ablage.belege).map(b0 => {
        const b = mitArchiv(neuBewertet(b0).beleg, archiv);
        const domain = domainVon(b.von);
        // Aeltere ABs (vor dem 04.12.2026 uebernommen) tragen keinen Termin: aus dem gespeicherten Auszug nachlesen, nur im Speicher.
        const liefertermin = b.art === 'ab' && !b.liefertermin ? lieferterminAusText(b.auszug, b.datum) : null;
        return { ...b, ...(liefertermin ? { liefertermin } : {}), domain, lieferant: lieferantZumBeleg({ ...b, domain }, { stammdaten: k.stammdaten, absender: ablage.absender }) || b.entscheidung?.lieferant || null };
      });
      const belege = ordneAlleZu(mitLieferant, kandidaten, { absender: ablage.absender })
        .sort((a, b) => String(b.datum).localeCompare(String(a.datum)));
      return { verfuegbar: true, dir, ablage, k, kandidaten, belege, stammdaten: k.stammdaten };
    },

    /**
     * Stufe 1 des Beleg-gestuetzten Abhakens: Belegvermerke an sicher zugeordneten Positionen setzen
     * (operations/lib/belegvermerke.mjs). Laeuft hier im Dienst - derselbe Prozess wie alle Knoepfe, kein zweiter
     * Schreiber auf auftragsstatus.json. Minuetlich aus scripts/serve-dashboard.mjs angestossen; gerechnet wird nur,
     * wenn sich Belege, Bestellungen, Auftragsfluss, Stammdaten oder der Schalter geaendert haben.
     * `modus` nur fuer den Probelauf von Hand ('trocken'): sonst gilt lieferbelege/einstellungen.json.
     * Rueckgabe: nur Zahlen. Bucht nie in Shopify, schickt nie eine Mail, setzt nie einen Schritt (das tut nur
     * belegStillBuchen, Stufe 3).
     */
    belegvermerkeNachziehen({ modus = null, immer = false } = {}) {
      const dir = privatDirPath || privatDir();
      const m = modus || leseBelegEinstellungen(dir).vermerke;
      if (m === 'aus') return { modus: 'aus', uebersprungen: true };
      const marke = () => [lieferbelegePfad(dir), auftragsstatusPfad(dir), path.join(dir, 'bestelluebersicht', 'orders.json'), stammdatenPfad(dir), belegEinstellungenPfad(dir)]
        .map((f) => { try { const st = fs.statSync(f); return `${st.size}:${st.mtimeMs}`; } catch { return '-'; } }).join('|');
      if (!immer && !modus && belegvermerkeMarke === marke()) return { modus: m, uebersprungen: true };
      let kontext = this._belegKontext();
      if (!kontext.verfuegbar) return { modus: m, uebersprungen: true, hinweis: kontext.hinweis };
      // Zuerst "Bestellt laut AB" (eigener Schalter `abBestellt`): eine eindeutig zugeordnete AB bucht die offene
      // Position als bestellt; danach traegt der Vermerklauf unten "AB da" an derselben Position ein.
      // Der Probelauf von Hand (`modus`) bleibt auch hier trocken und schreibt keinen Stand.
      const ab = abBestelltLauf({ privatDir: dir, kontext, modus: modus ? 'trocken' : null, jetzt: now(), merken: !modus });
      if (ab.gebucht) {
        audit({ actor: 'Belegdienst', action: 'bestellt-laut-ab', gebucht: ab.gebucht });
        kontext = this._belegKontext();
        if (!kontext.verfuegbar) return { modus: m, uebersprungen: true, hinweis: kontext.hinweis, abBestellt: ab };
      }
      const r = { ...vermerkeLauf({ privatDir: dir, kontext, modus: m, jetzt: now() }), abBestellt: ab };
      // Erst nach dem Schreiben merken: der eigene Schreibvorgang soll keinen zweiten Lauf ausloesen.
      if (!modus) belegvermerkeMarke = marke();
      if (r.gesetzt && m === 'scharf') audit({ actor: 'Belegdienst', action: 'belegvermerke', gesetzt: r.gesetzt, arten: r.arten });
      return r;
    },

    /**
     * Was das stille Abhaken jetzt buchen wuerde - gemeinsam fuer den Dienstlauf und den Trockenlauf im Einzelnen. Liest nur.
     * `mail`: Versandmail an den Kunden nur, solange der Beleg frisch ist (drei Wochen spaeter verwirrt sie nur) und die Ware
     * noch nicht beim Kunden ist (Benutzer 22.12.2026) - und nie, wenn Shopify die Ware der Buchung schon ganz versendet fuehrt.
     */
    _stillPlan(kontext, einst) {
      // Blockierte Positionen dieses Prozesses ueberspringen, damit sie die naechsten nicht aufhalten.
      const vermerkPlan = planeVermerke(kontext);
      // Zwei Wege: ueber den Belegvermerk (Lieferziel beim Bestellen vermerkt) und direkt ueber die Hersteller-Rechnung,
      // deren PDF den Kunden als Lieferziel nennt (planeDirektBuchungen) - jede Position hoechstens einmal.
      const ueberVermerk = planeStillBuchungen({ plan: vermerkPlan, kandidaten: kontext.kandidaten, streng: einst.stillStreng, sammelBuchen: einst.sammelBuchen });
      const schon = new Set(ueberVermerk.map(b => `${b.orderId}::${b.lineItemId}`));
      const direkt = planeDirektBuchungen({ belege: kontext.belege, kandidaten: kontext.kandidaten, stammdaten: kontext.stammdaten, plan: vermerkPlan, streng: einst.stillStreng })
        .filter(b => !schon.has(`${b.orderId}::${b.lineItemId}`));
      // Dritter Weg: GLS meldet das Paket des Herstellers an den Kunden (lib/gls-meldung.mjs). Ist die Position schon ueber
      // einen Beleg geplant, liefert GLS Sendungsnummer und "zugestellt" dazu (dann keine Versandmail mehr).
      const glsPlan = planeGlsBuchungen({ meldungen: kontext.ablage.gls, kandidaten: kontext.kandidaten, stammdaten: kontext.stammdaten, plan: vermerkPlan, glsVersender: einst.glsVersender, mehrere: einst.glsMehrere });
      const ueberBeleg = ergaenzeUmGls([...ueberVermerk, ...direkt], glsPlan.info);
      const direktIds = new Set(direkt.map(b => `${b.orderId}::${b.lineItemId}`));
      const vergeben = new Set(ueberBeleg.map(b => `${b.orderId}::${b.lineItemId}`));
      // Der Lieferort laut Lieferschein gilt fuer alle drei Wege gleich (w-568).
      const buchungen = nachLieferort([...ueberBeleg, ...glsPlan.liste.filter(b => !vergeben.has(`${b.orderId}::${b.lineItemId}`))],
        { belege: kontext.belege, kandidaten: kontext.kandidaten })
        .filter(b => !stillBlockiert.has(`${b.orderId}::${b.lineItemId}`));
      const versendet = new Set(kontext.kandidaten.flatMap(k => k.positionen.filter(p => p.shopifyOffen === false).map(p => `${k.orderId}::${p.lineItemId}`)));
      const nochOffen = new Set(buchungen.filter(b => !versendet.has(`${b.orderId}::${b.lineItemId}`)).map(b => `${b.orderId}|${b.belegId}`));
      const mail = b => !b.zugestellt && nochOffen.has(`${b.orderId}|${b.belegId}`) && now().getTime() - Date.parse(b.datum) <= STILL_MAIL_TAGE * 86400000;
      return { vermerkPlan, glsPlan, direktIds, plan: buchungen.map(b => ({ ...b, mail: mail(b) })) };
    },

    /**
     * Trockenlauf im Einzelnen (`npm run -s belege -- still --einzeln`, w-568): je Bestellung, was gebucht wuerde und ob der
     * Kunde eine Mail bekaeme; je Versandbeleg, warum nicht. Bucht nie, schreibt nie.
     */
    belegStillUebersicht() {
      const kontext = this._belegKontext();
      if (!kontext.verfuegbar) return { verfuegbar: false, hinweis: kontext.hinweis };
      const { vermerkPlan, glsPlan, plan } = this._stillPlan(kontext, leseBelegEinstellungen(kontext.dir));
      const name = new Map(kontext.kandidaten.map(k => [k.orderId, k.orderName]));
      const jeBuchung = new Map();
      for (const b of plan) {
        const key = `${b.orderId}|${b.belegId}`;
        if (!jeBuchung.has(key)) jeBuchung.set(key, { orderName: name.get(b.orderId), positionen: 0, mail: b.mail, sendungsnummer: Boolean(b.sendung?.nummer), notiz: b.notiz });
        jeBuchung.get(key).positionen += 1;
      }
      return { verfuegbar: true, buchungen: [...jeBuchung.values()], glsOffen: glsPlan.offen.map(o => o.grund), ...stillUebersicht({ ...kontext, plan: vermerkPlan, buchungen: plan }) };
    },

    /**
     * Stufe 3, stilles Abhaken (Benutzer 04.12.2026): Positionen, die laut sicher zugeordneter Versandmeldung oder
     * Rechnung am Versandtag beim Lieferanten raus sind UND deren Lieferziel Kunde vermerkt ist, als "raus" buchen -
     * ueber denselben Weg wie der Versand-Dialog (auftragsSchrittSetzen: lokaler Schritt, dann Shopify-Versand mit
     * Kundenmail). Regel: stillBuchung in docs/ai-dashboard/lib/belegvermerke.mjs. Schalter `still` in
     * lieferbelege/einstellungen.json (fehlt er: trocken). Hoechstens STILL_MAX je Lauf; was scheitert, bleibt
     * bestellt und steht im Protokoll. Rueckgabe: nur Zahlen.
     */
    async belegStillBuchen({ modus = null } = {}) {
      const dir = privatDirPath || privatDir();
      const m = modus || leseBelegEinstellungen(dir).still;
      if (m === 'aus') return { modus: 'aus', uebersprungen: true };
      const kontext = this._belegKontext();
      if (!kontext.verfuegbar) return { modus: m, uebersprungen: true, hinweis: kontext.hinweis };
      const einst = leseBelegEinstellungen(dir);
      const { glsPlan, direktIds, plan } = this._stillPlan(kontext, einst);
      const arten = plan.reduce((z, b) => { z[b.art] = (z[b.art] || 0) + 1; return z; }, {});
      const ergebnis = { modus: m, geplant: plan.length, direkt: plan.filter(b => direktIds.has(`${b.orderId}::${b.lineItemId}`)).length, ...(glsPlan.offen.length ? { glsOffen: glsPlan.offen.length } : {}), gebucht: 0, shopifyOffen: 0, fehler: 0, rest: 0, arten };
      if (m === 'scharf') {
        // Je Bestellung und Beleg EINE Buchung (eine Versandmail), nicht eine je Position.
        const gruppen = new Map();
        for (const b of plan) {
          const key = `${b.orderId}|${b.belegId}`;
          if (!gruppen.has(key)) gruppen.set(key, { ...b, lineItemIds: [] });
          gruppen.get(key).lineItemIds.push(b.lineItemId);
        }
        const alle = [...gruppen.values()];
        for (const b of alle.slice(0, STILL_MAX)) {
          try {
            const dienst = b.sendung?.dienst ? VERSANDDIENSTE.find(d => d.toLowerCase().startsWith(String(b.sendung.dienst).toLowerCase())) || null : null;
            const r = await auftragsSchrittSetzen({ orderId: b.orderId, schritt: 'raus', lineItemIds: b.lineItemIds, notiz: b.notiz,
              versand: { benachrichtigen: b.mail, ...(b.sendung?.nummer && dienst ? { sendungsnummer: b.sendung.nummer, versanddienst: dienst } : {}) } }, null, BELEG_ACTOR);
            ergebnis.gebucht += b.lineItemIds.length;
            if (!b.mail) ergebnis.ohneMail = (ergebnis.ohneMail || 0) + 1;
            // Je Buchung eine Protokollzeile mit Beleg: warum, wann und mit welchem Ergebnis der Dienst gebucht hat.
            audit({ actor: BELEG_ACTOR, action: 'still-gebucht', orderId: b.orderId, positionen: b.lineItemIds.length, belegId: b.belegId, art: b.art, belegDatum: b.datum, mail: b.mail, shopify: r?.shopify?.status || null });
            // Der lokale Schritt steht; hat Shopify nicht gebucht, bleibt das wie beim Klick als Nachholen an der Position.
            if (!['gebucht', 'bereits'].includes(r?.shopify?.status)) ergebnis.shopifyOffen += 1;
          } catch (e) {
            ergebnis.fehler += 1;
            for (const id of b.lineItemIds) stillBlockiert.add(`${b.orderId}::${id}`);
            logFehler('belege-still', String(e?.message || e).split('\n')[0]);
          }
        }
        ergebnis.rest = Math.max(0, alle.length - STILL_MAX);
        if (ergebnis.gebucht) audit({ actor: BELEG_ACTOR, action: 'still-abgehakt', gebucht: ergebnis.gebucht, shopifyOffen: ergebnis.shopifyOffen, arten });
      }
      // Nur der Dienstlauf (ohne `modus`) schreibt den Stand - ein Probelauf von Hand ueberschreibt ihn nicht.
      if (!modus) merkeStillLauf(dir, ergebnis, now());
      return ergebnis;
    },

    /**
     * Liefertermin laut Avisierung von selbst an den Kunden (Benutzer 16.12.2026): Tag und Zeitfenster per E-Mail vom
     * Firmenpostfach. Regeln: planeAvisMails in docs/ai-dashboard/lib/avis-termin.mjs. Schalter `avisMail` in
     * lieferbelege/einstellungen.json (fehlt er: trocken). Empfaenger nur aus den Bestelldaten; Protokoll
     * nachfassen/avis-versand.json ("sendet" vor dem Senden) - ein unklarer Ausgang sperrt, nur eine eindeutige
     * Ablehnung wird wiederholt. Danach Notiz im Verlauf. Rueckgabe: nur Zahlen.
     */
    async avisMailsSenden({ modus = null, senden = smtpSenden } = {}) {
      const dir = privatDirPath || privatDir();
      const m = modus || leseBelegEinstellungen(dir).avisMail;
      if (m === 'aus') return { modus: 'aus', uebersprungen: true };
      const kontext = this._belegKontext();
      if (!kontext.verfuegbar) return { modus: m, uebersprungen: true, hinweis: kontext.hinweis };
      const jetzt = now();
      const protokoll = avisVersandPfad(dir);
      const plan = planeAvisMails({ ...kontext, sendungen: leseVersand(protokoll).sendungen, jetzt });
      const ergebnis = { modus: m, geplant: plan.length, gesendet: 0, ohneAdresse: 0, unklar: 0, fehler: 0 };
      if (!plan.length || m !== 'scharf') return ergebnis;
      const pf = lesePostfach(postfachPfad(dir));
      if (!pf.zugang) throw new Error(pf.hinweis || 'Das Firmenpostfach ist nicht eingerichtet.');
      const zeilen = new Map((this.kundenBestellungen().zeilen || []).map(z => [z.orderId, z]));
      for (const n of plan) {
        const an = adresse(zeilen.get(n.orderId)?.email);
        if (!an) { ergebnis.ohneAdresse += 1; continue; }
        const versand = leseVersand(protokoll);
        const kopieAn = kopieNoetig({ ersterVersandAm: versand.ersterVersandAm, jetzt, immer: pf.zugang.kopieImmer }) ? pf.zugang.kopie : null;
        const eintrag = { id: randomBytes(6).toString('hex'), am: jetzt.toISOString(), orderId: n.orderId, orderName: n.orderName, vorgang: n.vorgang, belegId: n.belegId, stufe: n.stufe, an, betreff: n.betreff, kopie: kopieAn, von: BELEG_ACTOR, status: 'sendet', messageId: null, fehler: null };
        versand.sendungen.push(eintrag);
        const sichern = () => schreibeVersand(protokoll, versand);
        sichern();
        try {
          const r = await senden(pf.zugang, { von: { name: pf.zugang.absenderName, adresse: pf.zugang.absender }, an: [an], bcc: kopieAn ? [kopieAn] : [], betreff: n.betreff, text: n.text, datum: jetzt });
          eintrag.status = 'gesendet';
          eintrag.messageId = r?.messageId || null;
          if (!versand.ersterVersandAm) versand.ersterVersandAm = eintrag.am;
          ergebnis.gesendet += 1;
        } catch (err) {
          eintrag.fehler = String(err?.message || err).slice(0, 300);
          if (err?.unklar === true) ergebnis.unklar += 1; else { eintrag.status = 'fehler'; ergebnis.fehler += 1; }
          logFehler('avis-mail', eintrag.fehler.split('\n')[0]);
        }
        sichern();
        audit({ actor: BELEG_ACTOR, action: 'avis-mail', orderId: n.orderId, status: eintrag.status });
        if (eintrag.status !== 'gesendet') continue;
        try {
          await auftragsSchrittSetzen({ orderId: n.orderId, schritt: 'notiz', notiz: n.vermerk }, null, BELEG_ACTOR);
          eintrag.status = 'vermerkt';
          sichern();
        } catch (err) { logFehler('avis-mail', `Vermerk fehlt: ${String(err?.message || err).split('\n')[0]}`); }
      }
      return ergebnis;
    },

    /** Kurzbericht fuer `npm run -s belege -- messung` (Trefferquote je Lieferant, nur Kennungen und Zahlen). */
    belegMessung() {
      const kontext = this._belegKontext();
      if (!kontext.verfuegbar) return { text: `Messung nicht möglich: ${kontext.hinweis}`, jeLieferant: {} };
      return belegMessung({ kontext });
    },

    /**
     * Ergebnisse des Rechnungspruefers (operations/scripts/rechnungen-pruefen.mjs) fuer Heute und Laden.
     * "Erledigt"/"Gesehen" im Laden blendet eine Rechnung aus (Ablage laden-telefonisch, Schluessel "rechnung:").
     * Mit Einkaufspreisen und Entwurf an den Lieferanten fuer alle (Benutzer 24.11.: Mitarbeiter duerfen EK sehen).
     * Kaputte Datei = null.
     */
    _rechnungspruefung() {
      const dir = privatDirPath || privatDir();
      try {
        return rechnungsStand(leseRechnungspruefung(rechnungspruefungPfad(dir)), { jetzt: now(), gesehen: leseLadenTelefonisch(ladenTelefonischPfad(dir)), mitBetraegen: true });
      } catch { return null; }
    },

    /** Entscheidung zu einem Beleg oder Absender. Person aus der Sitzung; Bestellungen gegen das Modell geprueft. */
    einkaufBelegSetzen(payload = {}, benutzer = null) {
      const actor = benutzer?.name || benutzer?.kuerzel || 'Inhaber';
      const dir = privatDirPath || privatDir();
      const p = payload && typeof payload === 'object' ? payload : {};
      let pruefung = {};
      if (p.aktion === 'zuordnen') {
        const k = this._lieferantenKontext();
        const zeilen = k.modell ? bestellliste(k.modell, { statusAlle: k.statusAlle }) : [];
        const jeAuftrag = new Map(kandidatenAus(zeilen, k.statusAlle).map(c => [c.orderId, c.lieferanten]));
        let absender = {};
        try { absender = leseBelege(lieferbelegePfad(dir)).absender; } catch { /* entscheide() meldet die kaputte Ablage */ }
        pruefung = {
          gueltigeOrderIds: new Set(zeilen.map(z => z.orderId)),
          gueltigeLieferanten: new Set([...Object.keys(k.stammdaten.lieferanten || {}), ...[...jeAuftrag.values()].flat()]),
          lieferantenJeAuftrag: jeAuftrag,
          absenderLieferant: b => lieferantZumBeleg(b, { stammdaten: k.stammdaten, absender }),
        };
      }
      try {
        const e = belegEntscheiden(lieferbelegePfad(dir), p, { person: actor, jetzt: now(), ...pruefung });
        merke(benutzer, actor, 'Lieferbeleg', `${p.aktion}${e.domain ? ` ${e.domain}` : ''}`);
        // Fuer "heute erledigt" in der Feierabend-Uebergabe (lib/uebergabe.mjs) - nur Kennungen, kein Betreff.
        if (p.aktion === 'erledigt' && e.beleg?.art === 'storno') audit({ actor, action: 'storno-erledigt', belegId: e.beleg.id, ...(p.orderId ? { orderId: String(p.orderId).slice(0, 100) } : {}) });
      } catch (e) {
        if (e instanceof LieferbelegFehler) throw new ApiError(400, e.message);
        throw e;
      }
      return { ok: true, ...this.einkaufBelege(benutzer) };
    },

    /**
     * Produktdaten-Status: eine Zeile je PRODUKT (nicht je Variante/Feld -
     * das waeren bei 3.300 Varianten und ~10 Feldern mehrere zehntausend
     * Einzelpunkte und keine brauchbare Arbeitsliste). Dimension (Titel,
     * Gruppe, Varianten) kommt aus dem Einkauf-Dry-Run (plan.json), die
     * tatsaechlich noch offenen Felder aus dem frischeren Klaerungslauf
     * (einkauf-klaerung/offen.json) - plan.json selbst kann ein aelterer
     * Zwischenstand sein. Filter: 'blockierend' (nur was eine Bestellung
     * verhindert), 'handarbeit' (nur was eine Person klaeren muss),
     * '' = alle offenen Produkte.
     */
    einkaufProduktstatus({ page = 1, pageSize = 50, q = '', gruppe = '', filter = '' } = {}) {
      const dir = privatDirPath || privatDir();
      const lexikonFile = path.join(dir, 'lexikon', 'produkte.json');
      const planFile = path.join(dir, 'einkauf-dryrun', 'plan.json');
      const offenFile = path.join(dir, 'einkauf-klaerung', 'offen.json');
      // Vorrang hat das Lexikon (laufend erneuert); die Septemberdateien nur, wenn es keins gibt.
      const lexikon = readJsonGecacht(lexikonFile);
      let planRows;
      let offenRows;
      let quelle;
      let stand = null;
      if (Array.isArray(lexikon?.produkte)) {
        ({ planRows, offenRows } = produktstatusAusLexikon(lexikon.produkte));
        quelle = lexikonFile;
        stand = lexikon.erstellt || null;
      } else {
        planRows = readJsonIfExists(planFile);
        if (!Array.isArray(planRows)) return { verfuegbar: false, quelle: lexikonFile, hinweis: 'Noch keine Lexikon-Daten exportiert.', befehl: 'npm run daten:aktualisieren -- --nur lexikon' };
        offenRows = readJsonIfExists(offenFile);
        if (!Array.isArray(offenRows)) return { verfuegbar: false, quelle: offenFile, hinweis: 'offen.json fehlt (einkauf-klaerung) - Klaerungslauf vorher lokal ausfuehren.' };
        quelle = `${planFile} + ${offenFile}`;
      }

      const eintraege = produktstatusAufbauen(planRows, offenRows);
      const gruppen = {};
      for (const e of eintraege) {
        const g = gruppen[e.gruppe] || (gruppen[e.gruppe] = { gruppe: e.gruppe, vollstaendig: 0, handarbeit: 0, automatisch: 0 });
        g[e.status] += 1;
      }
      const gesamt = {
        anzahl: eintraege.length,
        vollstaendig: eintraege.filter(e => e.status === 'vollstaendig').length,
        handarbeit: eintraege.filter(e => e.status === 'handarbeit').length,
        automatisch: eintraege.filter(e => e.status === 'automatisch').length,
        // Rueckwaertskompatibel: "offen" = nicht vollstaendig.
        offen: eintraege.filter(e => e.status !== 'vollstaendig').length,
      };

      let offene = eintraege.filter(e => e.status !== 'vollstaendig');
      if (gruppe) offene = offene.filter(e => e.gruppe === gruppe);
      if (filter === 'blockierend') offene = offene.filter(e => e.blockiertBestellung);
      else if (filter === 'handarbeit') offene = offene.filter(e => e.status === 'handarbeit');
      if (q) offene = offene.filter(e => produktSucheTreffer(e, q));
      offene.sort((a, b) => b.dringlichkeit - a.dringlichkeit || a.titel.localeCompare(b.titel, 'de'));

      const size = Math.min(Math.max(Number(pageSize) || 50, 1), 200);
      const p = Math.max(Number(page) || 1, 1);
      const start = (p - 1) * size;
      const seite = offene.slice(start, start + size);

      return {
        verfuegbar: true, quelle, stand,
        gesamt, gruppen: Object.values(gruppen).sort((a, b) => (b.handarbeit + b.automatisch) - (a.handarbeit + a.automatisch)),
        offen: { count: offene.length, page: p, pageSize: size, pages: Math.max(Math.ceil(offene.length / size), 1), items: seite },
      };
    },

    /**
     * Gemeinsame Grundlage der drei Lieferanten-Endpunkte: Bestellmodell,
     * Auftragsfluss-Status und die privaten Stammdaten. Fehlende Dateien sind
     * kein Fehler - `modell` ist dann null, die Stammdaten "nicht hinterlegt".
     */
    _lieferantenKontext(musterDaten = null) {
      const dir = privatDirPath || privatDir();
      const stammdaten = leseStammdaten(stammdatenPfad(dir));
      const ordersDatei = path.join(dir, 'bestelluebersicht', 'orders.json');
      // Ohne mitgegebene Daten das geteilte Modell (bestellModellGeteilt): es wird nur neu gebaut, wenn sich eine Eingabe aendert.
      let daten = musterDaten;
      let modell = null;
      let fehler = null;
      if (musterDaten) { try { modell = bereiteBestellModell(musterDaten, dir, now()); } catch (e) { fehler = e; } }
      else ({ daten, modell, fehler } = bestellModellGeteilt(dir, now()));
      let hinweis = null;
      if (!daten) hinweis = leseFehler(ordersDatei) || 'orders.json fehlt - Bestelldaten noch nicht exportiert (npm run daten:aktualisieren).';
      else if (fehler) hinweis = `orders.json konnte nicht ausgewertet werden: ${fehler.message}`;
      return {
        modell, hinweis, stammdaten,
        // Der bisherige Loader normalisiert fehlende GraphQL-nodes zu []. Fuer Belege
        // darf eine beschaedigte Exportstruktur keine leere Arbeitsliste bestaetigen.
        exportGueltig: exportOrders(daten) !== null && !(daten?.data?.orders && !Array.isArray(daten.data.orders.nodes)),
        statusAlle: leseAktuellenStatus(auftragsstatusPfad(dir), modell),
        stammdatenDatei: {
          vorhanden: stammdaten.vorhanden,
          quelle: stammdaten.quelle,
          fehler: stammdaten.fehler,
          hinweis: stammdaten.vorhanden ? null : 'Lieferanten-Stammdaten nicht hinterlegt - Vorlage: operations/lib/lieferanten.beispiel.json.',
          absenderHinterlegt: !!(stammdaten.absender.firma || stammdaten.absender.kontaktName || stammdaten.absender.lieferanschrift),
        },
      };
    },

    /**
     * Muster-Absage, Entwurf an den Kunden gesendet (operations/lib/muster-entwurf.mjs): der Postfach-Takt vermerkt
     * nur "gesendet"; gebucht wird hier im Dienst - derselbe Prozess wie die Knoepfe der Packstation, kein zweiter
     * Schreiber auf auftragsstatus.json/auftragsverlauf.json. Minuetlich aus scripts/serve-dashboard.mjs.
     */
    musterEntwurfNachziehen() {
      // Ein Lauf zur Zeit (wie musterSofortAbgleich): laeuft noch einer, wird dieser uebersprungen (Codex #2601 Runde 2).
      if (musterEntwurfLauf) return Promise.resolve({ neu: 0, uebersprungen: true });
      const dir = privatDirPath || privatDir();
      musterEntwurfLauf = musterEntwurfPackstation(this, { privatDir: dir, jetzt: now(), env, leseAblage: d => leseMusterAbsagen(musterAbsagenPfad(d)) })
        .finally(() => { musterEntwurfLauf = null; });
      return musterEntwurfLauf;
    },

    /**
     * Zuschnitt-Bitte (operations/lib/zuschnitt-bitte.mjs): je bezahlter Bestellung mit Restposten/Lagerrolle EINE interne
     * Mail an verkauf@ und die Laden-Aufgabe "Rolle schneiden". Schreibt nur seine Dateien unter sekretaer/ und die
     * Aufgabenliste - nie auftragsstatus.json. Ohne Schalter (sekretaer/zuschnitt-bitte.json) wird nur vorbereitet.
     */
    zuschnittBitten({ senden = smtpSenden } = {}) {
      if (zuschnittBitteLauf) return Promise.resolve({ status: 'laeuft' });
      const dir = privatDirPath || privatDir();
      zuschnittBitteLauf = zuschnittBittenLauf({
        dir, jetzt: now(), senden,
        holeDaten: () => {
          const daten = this.kundenBestellungen();
          return { daten, statusAlle: daten.verfuegbar ? { positionen: leseAktuellenStatus(auftragsstatusPfad(dir)) } : null };
        },
      }).finally(() => { zuschnittBitteLauf = null; });
      return zuschnittBitteLauf;
    },

    /**
     * Kunden nach Produkt fragen (operations/lib/kunden-fragen-mail.mjs): werktags einmal die Tagesliste (2 bis 5 Kunden)
     * als interne Mail an das Laden-Postfach. Ohne Schalter (sekretaer/kunden-fragen.json) nur vorbereitet.
     */
    kundenFragenMail({ senden = smtpSenden } = {}) {
      if (kundenFragenLaeuft) return Promise.resolve({ status: 'laeuft' });
      kundenFragenLaeuft = kundenFragenLauf({ dir: privatDirPath || privatDir(), jetzt: now(), senden, holeListe: () => this.kundenMusterAnrufe() })
        .finally(() => { kundenFragenLaeuft = null; });
      return kundenFragenLaeuft;
    },

    async musterBestellungenAutomatisch({ probe = false, senden = smtpSenden } = {}) {
      const dir = privatDirPath || privatDir();
      return musterAutomatikLauf({ dir, kontext: () => this._lieferantenKontext(), katalog: () => this._lexikonProdukte(), jetzt: now(), probe, senden });
    },

    /**
     * Bestell-Assistent (operations/lib/bestell-assistent.mjs): Vorschlaege fuer bezahlte, noch nicht bestellte Ware
     * neu berechnen und ablegen (Dienst, alle 5 Minuten). Nur lesen und die eigene Vorschlagsdatei schreiben.
     */
    bestellAssistentAktualisieren() {
      const dir = privatDirPath || privatDir();
      const k = this._lieferantenKontext();
      if (!k.modell || !k.exportGueltig) return { anzahl: 0, hinweis: k.hinweis || 'Bestelldaten nicht auswertbar' };
      return { anzahl: bestellVorschlaege({ privat: dir, jetzt: now(), kontext: k }).length };
    },

    /**
     * Abhaken per Telegram (operations/lib/abhaken-befehle.mjs): „#1285 bestellt / ist da / abhaken“ ueber dieselben Wege
     * wie die Knoepfe (auftragsSchrittSetzen, bestellungAbhaken), danach Ergebnis per Telegram. Ein Lauf zur Zeit.
     */
    abhakenNachziehen({ senden = sendeTelegram } = {}) {
      if (abhakenLauf) return Promise.resolve({ uebersprungen: true });
      const dir = privatDirPath || privatDir();
      abhakenLauf = (async () => {
        const k = this._lieferantenKontext();
        if (!k.modell) return { uebersprungen: true };
        const { ergebnisse } = await verarbeiteAbhaken({
          privat: dir, jetzt: now(), auftraege: [...(k.modell.auftraege || []), ...(k.modell.testauftraege || [])],
          setzeSchritt: ({ orderId, schritt, notiz }) => auftragsSchrittSetzen({ orderId, schritt, notiz }, null, ABHAKEN_ACTOR),
          setzeHaken: ({ orderId, erledigt }) => this.bestellungAbhaken({ orderId, erledigt }, { benutzer: { name: ABHAKEN_ACTOR } }),
        });
        if (ergebnisse.length) audit({ actor: ABHAKEN_ACTOR, action: 'abhaken-befehle', anzahl: ergebnisse.length, ok: ergebnisse.filter(e => e.ok).length });
        // Rueckmeldung getrennt von der Buchung: was Telegram nicht annimmt, bleibt offen und geht im naechsten Lauf raus
        // (Codex-Review #2830). Eingetragen ist es schon - wiederholt wird nur die Nachricht, nie der Schritt.
        const offen = offeneRueckmeldungen(dir);
        let gemeldet = 0;
        if (offen.length) {
          const tg = leseTelegram(dir);
          if (tg.ok) {
            try {
              for (const text of telegramTeile(abhakenRueckmeldung(offen))) await senden({ token: tg.token, chatId: tg.chatId, text });
              gemeldet = markiereGemeldet(dir, offen.map(e => e.id), now());
            } catch { /* bleibt offen, naechster Lauf */ }
          }
        }
        return { befehle: ergebnisse.length, gemeldet, offen: offen.length - gemeldet };
      })().finally(() => { abhakenLauf = null; });
      return abhakenLauf;
    },

    /**
     * Mails des Sekretaers (operations/lib/sekretaer-mail.mjs): sendet einen Vorschlag erst nach „M3 ja“ des Inhabers, per
     * SMTP aus dem Firmenpostfach. Einziger Sender; Journal vor SMTP, nie doppelt. Die Rueckmeldung per Telegram bleibt
     * offen, bis Telegram sie angenommen hat.
     */
    mailsNachziehen({ senden = sendeTelegram, mailSenden = smtpSenden, rohLesen = rohPerImap } = {}) {
      if (mailLauf) return Promise.resolve({ uebersprungen: true });
      const dir = privatDirPath || privatDir();
      mailLauf = (async () => {
        const { ergebnisse } = await verarbeiteMailEntscheidungen({
          // rohLesen: Originalmail einer Weiterleitung an den Laden (w-661), nur lesend per IMAP.
          privat: dir, jetzt: now(), zugangLesen: () => lesePostfach(postfachPfad(dir)), mailSenden, rohLesen,
          textFehler: v => versandTextFehler({ betreff: v.betreff, text: v.text }),
        });
        if (ergebnisse.length) audit({ actor: 'Sekretär (Mail)', action: 'mail-entscheidungen', anzahl: ergebnisse.length, ok: ergebnisse.filter(e => e.ok).length });
        const offen = offeneMailRueckmeldungen(dir);
        let gemeldet = 0;
        if (offen.length) {
          const tg = leseTelegram(dir);
          if (tg.ok) {
            try {
              for (const text of telegramTeile(mailRueckmeldung(offen))) await senden({ token: tg.token, chatId: tg.chatId, text });
              gemeldet = markiereMailGemeldet(dir, offen.map(e => e.id), now());
            } catch { /* bleibt offen, naechster Lauf */ }
          }
        }
        return { entscheidungen: ergebnisse.length, gemeldet, offen: offen.length - gemeldet };
      })().finally(() => { mailLauf = null; });
      return mailLauf;
    },

    /**
     * Sofort-Auskunft des Telegram-Sekretaers (operations/lib/sekretaer-auskunft.mjs): kompakter Bestellstand und
     * Lieferanten-Kundennummern fuer Antworten ohne KI. Nur lesen und die eigene Datei schreiben (Dienst, alle 2 Minuten).
     */
    auskunftSchreiben() {
      const dir = privatDirPath || privatDir();
      const k = this._lieferantenKontext();
      if (!k.modell || !k.exportGueltig) return { geschrieben: false, hinweis: k.hinweis || 'Bestelldaten nicht auswertbar' };
      // Stand der Shopify-Daten, nicht der Auskunft: ein haengender Abgleich darf nicht als frisch erscheinen.
      let datenStand = null;
      try { datenStand = fs.statSync(path.join(dir, 'bestelluebersicht', 'orders.json')).mtime; } catch { datenStand = null; }
      let kundentermine = {};
      try { kundentermine = this._privatJson(path.join(dir, 'bestelluebersicht', 'kundentermine.json'), {}); } catch { /* ohne Termine kein Montage-Check */ }
      // Fertige Bestellvorschlaege (B<n>) mitgeben: die KI nennt sie, statt Zuschnitt und Menge selbst zu rechnen.
      let vorschlaege = [];
      try { vorschlaege = leseVorschlagsDatei(dir)?.vorschlaege || []; } catch { vorschlaege = []; }
      const daten = baueAuskunft({ modell: k.modell, statusAlle: k.statusAlle, stammdaten: k.stammdaten, jetzt: now(), datenStand, kundentermine, vorschlaege });
      schreibeAuskunft(dir, daten);
      return { geschrieben: true, auftraege: Object.keys(daten.auftraege).length };
    },

    /**
     * Bestell-Assistent: Postfach-Abgleich (nur lesend) fuer alle gerade vorschlagbaren Bestellungen, danach die
     * Vorschlaege neu berechnen. Takt im Dienst, alle 10 Minuten; ohne frisches Ergebnis ist nichts bestellbar.
     */
    async bestellPostfachPruefen() {
      const dir = privatDirPath || privatDir();
      // eBay-Verkaeufe zuerst: haengt nicht am Bestell-Export. Ein Fehler hier haelt den Abgleich nicht auf.
      const ebayZugang = lesePostfach(postfachPfad(dir)).zugang;
      if (ebayZugang) {
        try { await pruefeEbayVerkaeufe({ zugang: ebayZugang, datei: this._orgDatei(), jetzt: now() }); }
        catch (e) { console.error(`ebay-verkauf: ${String(e?.message || e).split('\n')[0]}`); }
      }
      const k = this._lieferantenKontext();
      if (!k.modell || !k.exportGueltig) return { geprueft: 0, hinweis: k.hinweis || 'Bestelldaten nicht auswertbar' };
      const r = await bestellPostfachAbgleich({ privat: dir, kontext: k, jetzt: now() });
      this.bestellAssistentAktualisieren();
      // Danach: was ist als bestellt vermerkt, ohne dass eine Bestellmail existiert? Frisch lesen, der Abgleich hakt selbst ab.
      const f = this._lieferantenKontext();
      const l = leseLadenZugang(ladenPostfachPfad(dir));
      const g = lesePostfach(postfachPfad(dir));
      const ohneMail = await pruefeOhneMail({ privat: dir, jetzt: now(), modell: f.modell, statusAlle: f.statusAlle, stammdaten: f.stammdaten,
        postfach: lesePostfachTreffer(dir), sendungen: leseBestellJournal(dir).sendungen,
        laden: l.zugang ? seit => gesendetAusLaden(l.zugang, seit) : null,
        kontakt: g.zugang ? (seit, lieferanten) => gesendetAusKontakt(g.zugang, seit, { stammdaten: f.stammdaten, lieferanten }) : null });
      return { ...r, ohneMail };
    },

    /**
     * Bestell-Assistent: sendet nur, was der Inhaber per Telegram mit "ja" bestaetigt hat, und nur mit
     * sekretaer/bestell-assistent.json aktiv:true. Im Dienst, damit es keinen zweiten Schreiber auf auftragsstatus.json gibt.
     */
    async bestellAssistentLauf({ senden = smtpSenden } = {}) {
      const dir = privatDirPath || privatDir();
      return bestellAssistentSenden({ privat: dir, kontext: () => this._lieferantenKontext(), jetzt: now(), senden });
    },

    /** Alle Lieferanten mit Stammdaten, offenen Positionen je Stufe und ueberfaelligen Bestellungen. */
    einkaufLieferanten() {
      const k = this._lieferantenKontext();
      return {
        verfuegbar: !!k.modell,
        hinweis: k.hinweis,
        stammdatenDatei: k.stammdatenDatei,
        ...lieferantenUebersicht(k.modell, { statusAlle: k.statusAlle, stammdaten: k.stammdaten, jetzt: now() }),
      };
    },

    /** Ein Lieferant mit allen offenen Positionen. */
    einkaufLieferant({ id = '' } = {}) {
      if (!String(id).trim()) throw new ApiError(400, 'id ist Pflicht', { missing: ['id'] });
      const k = this._lieferantenKontext();
      const lieferant = lieferantDetail(k.modell, id, { statusAlle: k.statusAlle, stammdaten: k.stammdaten, jetzt: now() });
      if (!lieferant) throw new ApiError(404, 'Lieferant nicht gefunden');
      return { verfuegbar: !!k.modell, hinweis: k.hinweis, stammdatenDatei: k.stammdatenDatei, lieferant };
    },

    /** Fertige Bestellung (Ware je Gruppe bzw. offene Muster) als Mailtext + mailto:-Link. Sendet nichts. */
    /** "Angefragt - noch nicht bestellen": die offenen Faelle fuer den grossen Hinweis auf jeder Seite. */
    einkaufBestellWarten() {
      const dir = privatDirPath || privatDir();
      let alle;
      try { alle = leseWartende(dir); } catch (e) { return { verfuegbar: false, hinweis: e.message, faelle: [] }; }
      if (!Object.keys(alle).length) return { verfuegbar: true, faelle: [] };
      const modell = ladeBestellModell(dir);
      const statusAlle = leseAuftragsstatus(auftragsstatusPfad(dir));
      const auftraege = new Map([...(modell?.auftraege || []), ...(modell?.testauftraege || [])].map(a => [a.id, a]));
      // Erledigt von selbst: Bestellung storniert/abgeschlossen oder jede Warenposition hat schon einen Schritt.
      const faelle = Object.values(alle).filter(e => {
        const a = auftraege.get(e.orderId);
        if (!a) return true;
        if (a.storniert || a.offen === false) return false;
        return (a.positionen || []).some(p => p.wartetAufAntwort && !statusAlle[positionKey(e.orderId, p.lineItemId)]?.status);
      }).sort((a, b) => String(a.seit).localeCompare(String(b.seit)));
      return { verfuegbar: true, faelle };
    },

    async einkaufBestellWartenSetzen(payload = {}, benutzer = null) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Rolle „lesen“ darf keine Änderungen vornehmen.');
      const actor = benutzer?.name || await currentUser();
      if (!actor) throw new ApiError(403, 'gh ist nicht angemeldet – keine Schreibaktion möglich');
      const dir = privatDirPath || privatDir();
      const { aktion, orderId, text } = payload || {};
      try {
        if (aktion === 'aufheben') {
          if (!hebeWartendAuf(dir, orderId)) throw new ApiError(404, 'Für diese Bestellung ist nichts vermerkt.');
        } else if (aktion === 'setzen') {
          const modell = ladeBestellModell(dir);
          const a = [...(modell?.auftraege || []), ...(modell?.testauftraege || [])].find(x => x.id === orderId);
          if (!a) throw new ApiError(404, 'Bestellung nicht gefunden – Bestelldaten evtl. inzwischen aktualisiert.');
          setzeWartend(dir, { orderId, orderName: a.name, text, actor, jetzt: now() });
        } else throw new ApiError(400, 'aktion muss „setzen“ oder „aufheben“ sein');
      } catch (e) {
        if (e instanceof BestellWartenFehler) throw new ApiError(e.status, e.message);
        throw e;
      }
      audit({ actor, action: 'bestell-warten', schritt: aktion, orderId });
      return { ok: true };
    },

    einkaufBestellmail({ lieferant = '', art = 'ware', gruppe = '', ziel = '', auftrag = '', kettelwege = '' } = {}) {
      const k = this._lieferantenKontext();
      if (!k.modell) return { verfuegbar: false, hinweis: k.hinweis, stammdatenDatei: k.stammdatenDatei, mails: [] };
      if (art !== 'muster') pruefeLagerwareLesbar(k.modell);
      let modellBestellbar = k.modell;
      if (art !== 'muster') {
        const wartet = auftrag && [...(k.modell.auftraege || []), ...(k.modell.testauftraege || [])].find(a => a.id === auftrag)?.wartetAufAntwort;
        if (wartet) throw new ApiError(409, nichtBestellenText(wartet));
        // Sammelbestellung: wartende Positionen fehlen in der Nachricht.
        modellBestellbar = { ...k.modell, gruppen: (k.modell.gruppen || []).map(g => ({ ...g, positionen: (g.positionen || []).filter(p => !p.wartetAufAntwort) })).filter(g => g.positionen.length || gruppe === g.schluessel) };
      }
      try {
        return {
          verfuegbar: true,
          stammdatenDatei: k.stammdatenDatei,
          ...bestellmail({ modell: filtereAuftrag(modellBestellbar, auftrag), lieferant, art, gruppe: gruppe || null, ziel: ziel || null, kettelwege, statusAlle: k.statusAlle, stammdaten: k.stammdaten, jetzt: now() }),
        };
      } catch (e) {
        if (e instanceof LieferantenFehler) throw new ApiError(400, e.message);
        throw e;
      }
    },

    /**
     * Bestelltexte aus angenommenen Lexware-Angeboten - nur Text zum Kopieren, rein lesend. Ohne den privaten Schalter
     * ("bestelltexte" in lexware-angebote/einstellungen.json) kommt nur { aktiv: false } zurueck, kein Kundenname und kein Text.
     */
    einkaufAngebotBestelltexte() {
      const dir = privatDirPath || privatDir();
      if (!bestelltextAktiv(dir)) return { aktiv: false, angebote: [] };
      const lexikon = readJsonGecacht(path.join(dir, 'lexikon', 'produkte.json'));
      if (!lexikon) return { aktiv: true, stand: null, angebote: [], hinweis: 'Das Lexikon ist noch nicht exportiert – ohne Artikelliste gibt es keinen Bestelltext.' };
      const ablage = leseAngenommene(dir);
      // Rund 28.000 Varianten: der Index gilt, bis ein neuer Export ein neues Objekt liefert.
      if (angebotIndex.lexikon !== lexikon) angebotIndex = { lexikon, index: artikelIndex(lexikon) };
      let belege = [];
      let hinweis = ablage.angebote.length ? null : 'Es sind noch keine angenommenen Angebote abgeholt.';
      try { belege = Object.values(leseBelege(lieferbelegePfad(dir)).belege); } catch { hinweis = 'Die Lieferantenbelege sind nicht lesbar: Es wird nicht geprüft, ob schon Post zu einem Angebot vorliegt.'; }
      const stammdaten = leseStammdaten(stammdatenPfad(dir));
      const auchBei = readJsonGecacht(path.join(dir, 'lexikon', 'auch-bei.json'))?.produkte || {};
      const ergebnisse = ablage.angebote.map(angebot => bestelltexte({ angebot, index: angebotIndex.index, stammdaten, belege, auchBei, jetzt: now() }));
      return { aktiv: true, stand: ablage.stand, ...fuerAnsicht(ergebnisse), hinweis };
    },

    /**
     * Rohertrag-Warnung im Bestelldialog: nur bei der Vorbereitung (Rolle "lesen" kommt hier nicht
     * hin), nicht im GET und nicht im Fingerabdruck der Vorlage. Sie darf das Bestellen nie stoeren:
     * Scheitert die Schaetzung, geht der Dialog ohne sie auf und sagt das. Einkauf und Marge bekommt nur
     * der Inhaber (auch der Notzugang: benutzer === null), jede andere Rolle die Fassung ohne Betraege.
     */
    _mitKostenwarnung(antwort, aktion, benutzer = null) {
      if (aktion !== 'bestellVorbereitung') return antwort;
      try {
        const dir = privatDirPath || privatDir();
        const k = this._lieferantenKontext();
        return warnungenAnhaengen(antwort, {
          modell: k.modell, privatDir: dir, stammdaten: k.stammdaten, stammdatenDatei: stammdatenPfad(dir), statusAlle: k.statusAlle,
          tarif: kettelTarife(path.join(dir, 'versandkosten', 'tarife.json')).tarif ?? null, nahPlz: KETTLER_NAH_PLZ, jetzt: now(), mitPreisen: !benutzer || benutzer.rolle === 'inhaber',
        });
      } catch {
        return { ...antwort, kostenWarnungFehlt: true };
      }
    },

    einkaufKettelversand({orderId} = {}) {
      const dir=privatDirPath || privatDir(); const k=this._lieferantenKontext();
      const auftrag=k.modell?.auftraege.find(a=>a.id===orderId);
      if(!auftrag) throw new ApiError(404, 'Bestellung nicht gefunden.');
      const stand=leseKettelversand(dir).auftraege[orderId] || {revision:0,positionen:{},pakete:[]};
      const abholPlz=VERSAND_LADEN.plz;
      const tarif=kettelTarife(path.join(dir,'versandkosten','tarife.json')).tarif;
      const rohAuftrag = exportOrders(readJsonGecacht(path.join(dir, 'bestelluebersicht', 'orders.json')))?.find(a => a.id === orderId);
      const rohPositionen = Array.isArray(rohAuftrag?.lineItems) ? rohAuftrag.lineItems
        : Array.isArray(rohAuftrag?.lineItems?.nodes) ? rohAuftrag.lineItems.nodes
          : Array.isArray(rohAuftrag?.lineItems?.edges) ? rohAuftrag.lineItems.edges.map(e => e.node).filter(Boolean) : [];
      let katalog = [];
      try { katalog = this._lexikonProdukte(); } catch { /* Optionale Materialhilfe bleibt unbekannt. */ }
      let portale={};
      try { const p=readJsonIfExists(path.join(dir,'versandkosten','portale.json')); for(const name of ['GLS','GEL']) if(typeof p?.[name]==='string' && /^https:\/\//.test(p[name])) portale[name]=p[name]; } catch { /* Optionaler Portalzugang */ }
      return {verfuegbar:true,orderId,name:auftrag.name,revision:stand.revision,
        positionen:auftrag.positionen.filter(p=>beimKettler(p,k.statusAlle[positionKey(auftrag.id,p.lineItemId)])).map(p=>{
          const produkte = p.handle ? katalog.filter(x => x?.handle === p.handle) : [];
          const roh = rohPositionen.filter(x => x?.id === p.lineItemId);
          return {id:p.lineItemId,titel:p.titel,farbe:p.farbe,ausfuehrung:p.ausfuehrung,stand:stand.positionen[p.lineItemId] || {},
            packhilfe:packhilfeDaten({position:p,rohPosition:roh.length === 1 ? roh[0] : null,produkt:produkte.length === 1 ? produkte[0] : null})};
        }),
        pakete:stand.pakete.map(p=>({...p,vergleich:packVergleich(p,tarif,{zielPlz:auftrag.details?.lieferadresse?.plz,abholPlz})})),portale,
        nachrichten:this._kettelNachrichten(auftrag,k)};
    },

    /**
     * WhatsApp-Texte fuer Abholer und Kettler (Benutzer 08.12.2026, operations/lib/kettel-nachrichten.mjs). Namen, Nummern und
     * Abholort nur aus den privaten Stammdaten (absender.kettelservice.ansprechpartner/whatsapp, absender.abholer).
     * Abholer nur, wenn der Lieferant fuer den Kettler zur Abholung bereitlegt und die AB einen Tag nennt.
     */
    _kettelNachrichten(auftrag,k,{mitVorlagen=false}={}) {
      const abs=k.stammdaten.absender||{}; const kettler=abs.kettelservice||{}; const abholer=abs.abholer||{};
      const kettlerName=kettler.ansprechpartner||null; const abholerName=abholer.name||null;
      const pos=auftrag.positionen.filter(p=>beimKettler(p,k.statusAlle[positionKey(auftrag.id,p.lineItemId)]));
      if(!pos.length) return null;
      const st=stammdatenFuer(k.stammdaten,pos[0].lieferant);
      const lieferant=st.anzeigename||st.name||null;
      const abholort=st.ware?.kettlerAbholort||null;
      const tage=pos.map(p=>abAuskunft(k.statusAlle[positionKey(auftrag.id,p.lineItemId)])?.tag).filter(Boolean).sort();
      const abholTag=abholort?(tage.at(-1)||null):null;
      const kommission=auftrag.name;
      const liste=pos.map(p=>{
          const wert=v=>/^(UNGEKLAERT|–)?$/.test(String(v??'').trim())?null:v;
          // Gleiche Form wie in der Bestellmail (lieferanten.mjs), damit "ohne Raummass" und die Rollenbreite greifen.
          const bp={ausfuehrung:p.ausfuehrung||[],grosshandelsname:wert(p.einkauf?.lieferant_produktname),kollektion:wert(p.einkauf?.lieferant_kollektion),ausRolleCm:p.ausRolleCm??null};
          const z0=zuschnittFuer(bp,stammdatenFuer(k.stammdaten,p.lieferant));
          // Gemeinsamer Zuschnitt (14.12.2026): massgebend ist das beim Vermerk "bestellt" gespeicherte Bestellmass, nie eine Neuberechnung.
          const bm=k.statusAlle[positionKey(auftrag.id,p.lineItemId)]?.bestellmass;
          // Hat die Position ein gespeichertes gemeinsames Bestellmass (Status gesetzt), gilt immer dessen Gruppenmass; fehlen Mitglieder, warnt der Text.
          const eintragP=k.statusAlle[positionKey(auftrag.id,p.lineItemId)];
          const zuschnitt=eintragP?.status&&bm?zuschnittAusGruppenmass(z0,bm,id=>pos.some(x=>String(x.lineItemId)===String(id))&&Boolean(k.statusAlle[positionKey(auftrag.id,id)]?.status)):z0;
          // Etikett-Nummer wie in der Bestellmail ("#1292-1", Benutzer 09.12.2026); ohne Positionsnummer keine.
          const etikett=Number.isInteger(p.positionNr)&&p.positionNr>0?`${kommission}-${p.positionNr}`:null;
          // Ein Rollenstueck fuer mehrere Teppiche (AB ohne Einzelmengen): ein gerechnetes Liefermass je Teppich waere falsch.
          const sammel=eintragP?.belegvermerke?.ab?.sammel===true&&!bm;
          return {titel:p.titel,farbe:p.farbe,grosshandelsname:bp.grosshandelsname,ausfuehrung:bp.ausfuehrung,zuschnitt,etikett,sammel};
        });
      const ke=kettlerNachricht({kommission,lieferant,abholTag,kettlerName,abholerName:abholort?abholerName:null,positionen:liste});
      // Fuer den Abholer der Name, der auf der Ware steht, dazu Rollenmass und Kettelmass (Benutzer 09.12.2026: so kann er
      // vor Ort Bescheid geben, wenn etwas nicht passt).
      // Gemeinsames Stueck: nur EIN Abholstueck, Etiketten aller Teile zusammen.
      const abholListe=liste.filter((x,i)=>!x.zuschnitt?.gruppe||liste.findIndex(y=>y.zuschnitt?.gruppe===x.zuschnitt.gruppe)===i)
        .map(x=>x.zuschnitt?.gruppe?{...x,etikett:liste.filter(y=>y.zuschnitt?.gruppe===x.zuschnitt.gruppe).map(y=>y.etikett).filter(Boolean).join(', ')}:x);
      const artikel=abholListe.map(x=>abholerStueck({name:x.grosshandelsname,zuschnitt:x.zuschnitt,etikett:x.etikett,sammel:x.sammel}));
      const ab=abholort?abholerNachricht({kommission,artikel,anzahl:abholListe.length,abholTag,lieferant,abholort,kettlerName,abholerName}):null;
      if(mitVorlagen) return {abholTag,
        // Automatischer Versand (operations/scripts/kettel-whatsapp.mjs) nur, wenn der Abholer die Ware holt: sonst kennt niemand den Tag.
        abholer:abholort?{nummer:abholer.whatsapp||null,vorlage:abholerVorlage({kommission,artikel,anzahl:abholListe.length,abholTag,lieferant,abholort,kettlerName,abholerName})}:null,
        kettler:abholort?{nummer:kettler.whatsapp||null,vorlage:kettlerVorlage({kommission,lieferant,abholTag,kettlerName,abholerName,positionen:liste}),fehlt:ke.fehlt}:null};
      return {
        kettler:{name:kettlerName||'Kettler',text:ke.text,link:waLink(kettler.whatsapp,ke.text),fehlt:ke.fehlt,nummer:Boolean(kettler.whatsapp)},
        abholer:abholort?{name:abholerName||'Abholer',text:ab,link:ab?waLink(abholer.whatsapp,ab):null,nummer:Boolean(abholer.whatsapp),
          hinweis:ab?null:'Abholtag aus der Auftragsbestätigung fehlt noch.'}:null,
      };
    },

    /**
     * Alle Auftraege mit Ware beim Kettler und Abholtag aus der AB - fuer den automatischen WhatsApp-Versand.
     * Nur lesend; Namen und Nummern kommen aus den privaten Stammdaten, gesendet wird im Skript.
     */
    kettelWhatsappKandidaten() {
      const k=this._lieferantenKontext();
      if(!k.modell) return {kandidaten:[],hinweis:k.hinweis||'Bestelldaten fehlen.'};
      const kandidaten=[];
      for(const auftrag of k.modell.auftraege){
        const d=this._kettelNachrichten(auftrag,k,{mitVorlagen:true});
        if(d?.abholTag && (d.abholer || d.kettler)) kandidaten.push({orderId:auftrag.id,name:auftrag.name,...d});
      }
      return {kandidaten};
    },

    /** Packwerte aus Artikeldaten (Lexikon) und der Bestellposition - fuer "Versand vorbereiten". */
    _versandPackFuer(dir) {
      let katalog = [];
      try { katalog = this._lexikonProdukte(); } catch { /* ohne Artikeldaten bleibt "bitte messen" */ }
      let rohAuftraege = [];
      try { rohAuftraege = exportOrders(readJsonGecacht(path.join(dir, 'bestelluebersicht', 'orders.json'))) || []; } catch { /* dito */ }
      const positionenVon = (a) => (Array.isArray(a?.lineItems) ? a.lineItems : Array.isArray(a?.lineItems?.nodes) ? a.lineItems.nodes
        : Array.isArray(a?.lineItems?.edges) ? a.lineItems.edges.map(e => e.node).filter(Boolean) : []);
      return (p, auftrag) => {
        const roh = positionenVon(rohAuftraege.find(a => a?.id === auftrag.id)).filter(x => x?.id === p.lineItemId);
        const produkte = p.handle ? katalog.filter(x => x?.handle === p.handle) : [];
        const daten = packhilfeDaten({ position: p, rohPosition: roh.length === 1 ? roh[0] : null, produkt: produkte.length === 1 ? produkte[0] : null });
        // Ohne Rollenkern, 2 cm Zugabe: derselbe Mass-Vorschlag wie im Kettler-Dialog. Rollen werden nie gewogen
        // (Benutzer 09.12.2026): Gewicht = Herstellerwert + geschaetzter Pappkern + Folie wie bei GEL, die Spedition wiegt nach.
        // Je Stueck ein Packstueck (packstuecke): dann auch je Stueck rechnen, sonst traegt jedes Paket Gewicht und
        // Durchmesser der ganzen Position. Eine unklare Menge (null) bleibt ein Fehlstand.
        const jeStueck = ['stueck', 'paket'].includes(p.bestellmenge?.einheit) && Number.isInteger(daten.menge) && daten.menge > 1;
        const r = berechnePackhilfe([{ id: p.lineItemId, ...daten, menge: jeStueck ? 1 : daten.menge }], { kernCm: 0, zugabeCm: 2, verpackungKg: null });
        const vKg = rollenVerpackungKg(r.rollenachseCm) ?? 0;
        const kg = Number.isFinite(r.produktgewichtKg) ? Math.round((r.produktgewichtKg + vKg) * 10) / 10 : null;
        return { laengeCm: r.laengeCm, breiteCm: r.breiteCm, hoeheCm: r.hoeheCm, gewichtKg: kg, quelle: 'Artikeldaten (Gewicht geschätzt: Hersteller + Pappkern + Folie)' };
      };
    },

    /** GEL-Kandidaten aus allen frischen Auftraegen: Rohwerte je Position (Lexikon + Bestellposition), Rohbestellung fuer Anschrift und Telefon. */
    _gelKandidaten(dir, k = this._lieferantenKontext(), unberechnet = new Set()) {
      if (!k.modell) return [];
      let katalog = [];
      try { katalog = this._lexikonProdukte(); } catch { /* ohne Artikeldaten fehlen Gewicht/Dicke */ }
      const rohAuftraege = exportOrders(readJsonGecacht(path.join(dir, 'bestelluebersicht', 'orders.json'))) || [];
      const positionenVon = a => (Array.isArray(a?.lineItems) ? a.lineItems : Array.isArray(a?.lineItems?.nodes) ? a.lineItems.nodes : []);
      const tarif = kettelTarife(path.join(dir, 'versandkosten', 'tarife.json')).tarif ?? null;
      const jetzt = now();
      let glsMax; try { glsMax = leseVersandPortale(dir).glsMax; } catch { glsMax = undefined; }
      return k.modell.auftraege.map((auftrag) => {
        const roh = rohAuftraege.find(a => a?.id === auftrag.id) || null;
        const datenFuer = (p) => {
          const r = positionenVon(roh).filter(x => x?.id === p.lineItemId);
          const produkte = p.handle ? katalog.filter(x => x?.handle === p.handle) : [];
          return packhilfeDaten({ position: p, rohPosition: r.length === 1 ? r[0] : null, produkt: produkte.length === 1 ? produkte[0] : null });
        };
        try { return gelKandidat({ auftrag, roh, datenFuer, statusAlle: k.statusAlle, tarif, jetzt, glsMax }); } catch (e) { logFehler('versand-vorbereitung', `GEL ${auftrag?.name || ''}: ${String(e?.message || e).split('\n')[0]}`); unberechnet.add(auftrag?.id); return null; }
      }).filter(Boolean);
    },

    _versandVorbereitungKandidaten(dir, k = this._lieferantenKontext()) {
      if (!k.modell) return { modell: null, kandidaten: [], hinweis: k.hinweis || 'Bestelldaten fehlen.' };
      const tarif = kettelTarife(path.join(dir, 'versandkosten', 'tarife.json')).tarif ?? null;
      // Adresspruefung: nur die Bestellungen mit offenem Befund ruhen, alle anderen laufen weiter.
      let ruhen = new Set();
      try { ruhen = adresspruefungGesperrt(leseAdresspruefung(adresspruefungPfad(dir))); } catch { /* ohne Ablage keine Sperre */ }
      const kandidaten = versandKandidaten({ privat: dir, jetzt: now(), auftraege: k.modell.auftraege.filter(a => !ruhen.has(a.id)), statusAlle: k.statusAlle, packFuer: this._versandPackFuer(dir), tarif, abholPlz: VERSAND_LADEN.plz });
      // Je Sendung ein Auftragsweg: `gel` sagt Karte, Knopf, Entwurf und Bericht, ob das GEL-Portal schon dran ist.
      const bereit = kandidaten.filter(c => c.bereit);
      const unberechnet = new Set(); let dienst = []; let alleUnberechnet = false;
      if (bereit.some(c => ['GEL', 'Spedition'].includes(c.weg?.weg))) {
        try { dienst = this._gelKandidaten(dir, k, unberechnet); } catch { alleUnberechnet = true; }
      }
      for (const c of bereit) c.gel = gelAuftragsweg({ privat: dir, kandidat: c, dienst: dienst.find(x => x.orderId === c.orderId) || null, unberechnet: alleUnberechnet || unberechnet.has(c.orderId) });
      return { modell: k.modell, kandidaten, tarif: Boolean(tarif) };
    },

    /**
     * "Versand vorbereiten" (Inhaber 06.12.2026): Bestellungen, deren Ware wir selbst verschicken, mit Wegvorschlag,
     * Kopierblock (GLS/DHL) bzw. Speditionstext (GEL/Spedition) und Portal-Link. Gebucht wird ueber den
     * vorhandenen Schritt "raus" (POST aktion "schritt", mit Sendungsnummer) - nichts Neues im Schreibpfad.
     * Betraege der Kostenvergleiche sehen nur Inhaber und der Notzugang.
     */
    einkaufVersandVorbereitung(benutzer = null) {
      const dir = privatDirPath || privatDir();
      const mitKosten = !benutzer || benutzer.rolle === 'inhaber';
      const stand = this._versandVorbereitungKandidaten(dir);
      if (!stand.modell) return { verfuegbar: false, hinweis: stand.hinweis, kandidaten: [] };
      const konfig = leseVersandPortale(dir);
      const kandidaten = stand.kandidaten.map((c) => {
        const auftrag = stand.modell.auftraege.find(a => a.id === c.orderId);
        const wegName = c.weg?.weg || null;
        const weg = mitKosten ? c.weg : { ...c.weg, grund: c.weg.grundOhneKosten ?? c.weg.grund, kosten: null };
        const sped = ['GEL', 'Spedition'].includes(wegName) && !c.gel?.sperre ? speditionsText({ auftrag, kandidat: c, jetzt: now(), ladenTelefon: konfig.ladenTelefon }) : null;
        return {
          ...c, weg, portal: c.easyConnect ? EASYCONNECT_LINK : wegName ? konfig.portale[wegName] || null : null,
          unterlagen: c.bereit ? {
            // easyConnect hat Anschrift und Kontakt schon aus Shopify: kein Abtippen, kein Kopierblock.
            kopierBlock: c.easyConnect ? null : kopierBlock({ auftrag, kandidat: c }),
            spedition: sped ? { betreff: sped.betreff, text: sped.text, fehlt: sped.fehlt } : null,
            auftragsmailDa: Boolean(konfig.auftragsmail[wegName] || konfig.auftragsmail.Spedition),
          } : null,
        };
      });
      return { verfuegbar: true, stand: now().toISOString(), mitKosten, tarifVorhanden: stand.tarif, entwuerfeLink: ENTWUERFE_LINK, kandidaten };
    },

    /**
     * Minutentakt (scripts/serve-dashboard.mjs): Telegram-Befehle abarbeiten ("V3 GLS 123", "V3 abgeholt") ueber
     * auftragsSchrittSetzen (lokaler Schritt "raus", dann Shopify-Versand mit Sendungsnummer und Kundenmail), danach
     * Schnappschuss fuer den Sekretaer-Bericht und - nur bei GEL/Spedition mit hinterlegter Auftragsmail - Gmail-Entwuerfe.
     * Ein Lauf zur Zeit. Schreiber auf auftragsstatus.json bleibt dieser Dienst; gesendet wird nie, nur Entwurf.
     * Rueckmeldung an Telegram nur zu Befehlen, ohne Namen und Adressen. Rueckgabe: nur Zahlen.
     */
    versandVorbereitungNachziehen({ senden = sendeTelegram, ablegen = entwurfAblegen } = {}) {
      if (versandVorbereitungLauf) return Promise.resolve({ uebersprungen: true });
      const dir = privatDirPath || privatDir();
      versandVorbereitungLauf = (async () => {
        const ergebnis = { befehle: 0, kandidaten: 0, entwuerfe: 0, fehler: [] };
        let k = this._lieferantenKontext();
        if (!k.modell) return { ...ergebnis, uebersprungen: true };
        const { ergebnisse } = await versandBefehleAbarbeiten({
          privat: dir, jetzt: now(), auftraege: k.modell.auftraege, statusAlle: k.statusAlle,
          buche: ({ orderId, lineItemIds, dienst, nummer, abgeholt, notiz }) => auftragsSchrittSetzen(
            { orderId, schritt: 'raus', lineItemIds, notiz, versand: abgeholt ? { benachrichtigen: false } : { sendungsnummer: nummer, versanddienst: dienst, benachrichtigen: true } },
            null, VERSAND_BEFEHL_ACTOR),
        });
        ergebnis.befehle = ergebnisse.length;
        if (ergebnisse.length) {
          audit({ actor: VERSAND_BEFEHL_ACTOR, action: 'versand-befehle', anzahl: ergebnisse.length, status: ergebnisse.map(e => e.status) });
          const tg = leseTelegram(dir);
          if (tg.ok) { try { await senden({ token: tg.token, chatId: tg.chatId, text: befehlRueckmeldung(ergebnisse) }); } catch (e) { ergebnis.fehler.push(String(e?.message || e).split('\n')[0]); } }
        }
        // Nach den Buchungen neu lesen: was gerade raus ging, ist kein Kandidat mehr.
        k = this._lieferantenKontext();
        const stand = this._versandVorbereitungKandidaten(dir, k);
        ergebnis.kandidaten = stand.kandidaten.length;
        const vorb = await versandBereiteVor({
          privat: dir, ablegen, kandidaten: stand.kandidaten, auftraege: stand.modell?.auftraege || [], jetzt: now(),
          zugangLesen: () => { const pf = lesePostfach(postfachPfad(dir)); if (!pf.zugang) throw new Error(pf.hinweis || 'kein Postfach-Zugang'); return pf.zugang; },
        });
        ergebnis.entwuerfe = vorb.entwuerfe;
        ergebnis.fehler.push(...vorb.fehler);
        // GEL sofort bei Bestelleingang im Portal vorbereiten (operations/lib/gel-portal.mjs): nur Import, nie freigeben.
        try {
          const gelUnberechnet = new Set();
          const gelKandidaten = this._gelKandidaten(dir, k, gelUnberechnet);
          const gel = await gelLauf({
            privat: dir, ablegen, jetzt: now(), kandidaten: gelKandidaten,
            auftraege: k.modell?.auftraege || [], statusAlle: k.statusAlle || {}, unberechnet: gelUnberechnet,
            zugangLesen: () => { const pf = lesePostfach(postfachPfad(dir)); if (!pf.zugang) throw new Error(pf.hinweis || 'kein Postfach-Zugang'); return pf.zugang; },
          });
          ergebnis.gel = { neu: gel.neu, hochgeladen: gel.hochgeladen, entwuerfe: gel.entwuerfe };
          ergebnis.fehler.push(...gel.fehler.map(f => `GEL: ${f}`));
          // Angelegt, Daten fehlen, geaendert: je Stand genau einmal per Telegram - sonst sieht es niemand (10.12.2026).
          if (gel.meldungen?.length) {
            const tg = leseTelegram(dir);
            // Je Takt eine Nachricht, die sicher unter der Telegram-Grenze bleibt; der Rest kommt im naechsten Takt.
            const teil = gelMeldungenPortion(gel.meldungen);
            if (tg.ok) { try { await senden({ token: tg.token, chatId: tg.chatId, text: ['GEL-Vorbereitung:', ...teil].join('\n'), leise: true }); gelMeldungenQuittieren(dir, teil); } catch (e) { ergebnis.fehler.push(String(e?.message || e).split('\n')[0]); } }
          }
        } catch (e) { ergebnis.fehler.push(`GEL: ${String(e?.message || e).split('\n')[0]}`); }
        // Im Portal auf Abholauftrag gesetzt = verschickt (Benutzer 10.12.2026, operations/lib/gel-abholung.mjs):
        // "raus" mit GEL-Nummer, Shopify bucht mit Verfolgungslink und Versandmail; ohne Nummer nur nachtragen.
        try {
          k = this._lieferantenKontext();
          const ab = await gelAbholungLauf({
            privat: dir, jetzt: now(), auftraege: k.modell?.auftraege || [], statusAlle: k.statusAlle || {},
            buchen: async ({ orderId, lineItemIds, snr }) => {
              const r = await auftragsSchrittSetzen({ orderId, schritt: 'raus', lineItemIds, notiz: `GEL-Abholauftrag im Portal (${snr})`,
                versand: { sendungsnummer: snr, versanddienst: 'GEL', benachrichtigen: true } }, null, GEL_ABHOLUNG_ACTOR);
              const s = r?.shopify?.status || 'unklar';
              return { status: s, text: `GEL ${snr} als verschickt eingetragen · ${r?.shopify?.meldung || s}` };
            },
            nachtragen: async ({ orderId, lineItemIds, snr }) => {
              await auftragsSchrittSetzen({ orderId, schritt: 'raus', lineItemIds, notiz: `GEL-Nummer nachgetragen (${snr})`,
                versand: { sendungsnummer: snr, versanddienst: 'GEL', benachrichtigen: false } }, null, GEL_ABHOLUNG_ACTOR);
              const zugang = await shopify();
              if (zugang?.art === 'sammeln') return { status: 'fehler', text: `GEL ${snr} lokal eingetragen, Shopify ohne Zugang` };
              const t = await trageSendungNach(zugang.proxy, { orderId, sendungsnummer: snr, versanddienst: 'GEL' });
              const text = { nachgetragen: 'Nummer und Link in Shopify nachgetragen', 'schon-da': 'stand in Shopify schon',
                mehrdeutig: 'mehrere Sendungen ohne Nummer in Shopify - bitte von Hand', 'keine-sendung': 'in Shopify keine Sendung ohne Nummer' }[t.status] || t.meldung || t.status;
              if (t.status === 'nachgetragen' || t.status === 'schon-da') audit({ actor: GEL_ABHOLUNG_ACTOR, action: 'gel-nummer-nachgetragen', orderId, status: t.status });
              return { status: t.status === 'schon-da' ? 'nachgetragen' : t.status, text: `GEL ${snr}: ${text}` };
            },
          });
          ergebnis.gelAbholung = { abgerufen: ab.abgerufen, gebucht: ab.gebucht, nachgetragen: ab.nachgetragen };
          ergebnis.fehler.push(...ab.fehler.map(f => `GEL-Abholung: ${f}`));
          if (ab.zeilen.length) {
            const tg = leseTelegram(dir);
            if (tg.ok) { try { await senden({ token: tg.token, chatId: tg.chatId, text: ['GEL-Abholauftrag erkannt:', ...ab.zeilen].join('\n'), leise: true }); } catch (e) { ergebnis.fehler.push(String(e?.message || e).split('\n')[0]); } }
          }
        } catch (e) { ergebnis.fehler.push(`GEL-Abholung: ${String(e?.message || e).split('\n')[0]}`); }
        for (const f of ergebnis.fehler) logFehler('versand-vorbereitung', f);
        return ergebnis;
      })().catch((e) => { logFehler('versand-vorbereitung', String(e?.message || e).split('\n')[0]); return { uebersprungen: true, fehler: [String(e?.message || e).split('\n')[0]] }; })
        .finally(() => { versandVorbereitungLauf = null; });
      return versandVorbereitungLauf;
    },

    /** Auftragsfluss-Status je Position, rein lokal (nie im Repository). */
    einkaufAuftragsstatus() {
      const dir = privatDirPath || privatDir();
      shopifyAbgleichen(dir);
      const file = auftragsstatusPfad(dir);
      const positionen = leseAktuellenStatus(file);
      return { verfuegbar: true, quelle: file, positionen };
    },

    /**
     * Abgleich mit Shopify (operations/lib/shopify-abgleich.mjs): Bestellungen, die im Dashboard
     * abgehakt sind (raus/erledigt), in Shopify aber offen - je Bestellung eine Zeile, dazu der
     * letzte Lauf Shopify -> Dashboard. Lesend fuer alle Rollen; nachgebucht wird ueber
     * POST /api/einkauf/auftragsstatus (aktion "shopifyNachbuchen", Schreibpfad).
     */
    einkaufShopifyAbgleich() {
      const dir = privatDirPath || privatDir();
      const quelle = path.join(dir, 'bestelluebersicht', 'orders.json');
      const lauf = shopifyAbgleichen(dir);
      let liste;
      let entfernt;
      try {
        liste = abweichungsListe(dir);
        // Aus der Kundenbestellung entfernt, beim Lieferanten bestellt: stornieren (#1056).
        entfernt = liste ? abgleichListe(dir, entfernteBestellt) : null;
      } catch (e) {
        // Beschaedigte Ablage: sichtbar als Stoerung, nie als "alles gleich".
        return { verfuegbar: true, fehler: String(e?.message || e).split('\n')[0], abweichungen: [], entfernt: [], letzterAbgleich: lauf || null };
      }
      if (!liste) return { verfuegbar: false, quelle, hinweis: leseFehler(quelle) || 'orders.json fehlt.' };
      return { verfuegbar: true, fehler: null, abweichungen: liste, entfernt: entfernt || [], letzterAbgleich: lauf || null };
    },

    /** Fuer den Zeitgeber im Dienst: Shopify -> Dashboard nach jedem neuen Export, auch ohne offene Seite. */
    shopifyAbgleich() {
      return shopifyAbgleichen();
    },

    /** Setzt den Status einer Bestellposition (Bestellt/Geliefert/Raus/Erledigt). */
    async einkaufAuftragsstatusSetzen(payload = {}, benutzer = null) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Rolle „lesen“ darf keine Änderungen vornehmen.');
      // Im Mehrbenutzerbetrieb ist der angemeldete Dashboard-Benutzer die handelnde Person -
      // gh-Anmeldung ist fuer diese rein lokale Aktion dann nicht mehr Voraussetzung. Ohne
      // Anmeldung (Notzugang) bleibt der bisherige gh-Login die handelnde Person.
      const actor = benutzer?.name || await currentUser();
      if (!actor) throw new ApiError(403, 'gh ist nicht angemeldet – keine Schreibaktion möglich');
      if (['bestellVorbereitung', 'bestellPruefen'].includes(payload?.aktion)) {
        // Kein Shopify-Abgleich: diese Aktionen bereiten nur vor bzw. lesen frisch gegen.
        const scope = Object.fromEntries(['lieferant', 'art', 'gruppe', 'ziel', 'auftrag', 'kettelwege'].map(k => [k, payload[k] ?? (k === 'art' ? 'ware' : '')]));
        if (Object.values(scope).some(v => typeof v !== 'string')) throw new ApiError(400, 'Bestellparameter müssen Text sein.');
        const vorlage = this.einkaufBestellmail(scope);
        if (!vorlage.verfuegbar) throw new ApiError(409, vorlage.hinweis || 'Bestelldaten fehlen.');
        const stand = vorbereitungStand(vorlage, scope);
        const mails = (vorlage.mails || []).map(m => ({ ...m, vorbereitungStand: vorbereitungStand({ mails: [m] }, scope) }));
        const mailAuswahl = payload.aktion === 'bestellPruefen' && payload.mailStand !== undefined
          ? mails.filter(m => typeof payload.mailStand === 'string' && m.vorbereitungStand === payload.mailStand) : mails;
        if (payload.aktion === 'bestellPruefen' && payload.mailStand !== undefined && mailAuswahl.length !== 1) throw new ApiError(409, 'Dieser Teil der Bestellvorlage hat sich geändert. Bitte neu vorbereiten und prüfen.');
        const positionen = [...new Map(mailAuswahl.flatMap(m => m.positionen || []).map(p => [positionKey(p.orderId, p.lineItemId), { orderId: p.orderId, lineItemId: p.lineItemId }])).values()];
        const file = auftragsstatusPfad(privatDirPath || privatDir());
        try {
          if (payload.aktion === 'bestellPruefen') {
            if (payload.mailStand === undefined && (typeof payload.vorbereitungStand !== 'string' || payload.vorbereitungStand !== stand)) throw new ApiError(409, 'Die Bestellvorlage hat sich geändert. Bitte neu vorbereiten und prüfen.');
            const status = leseAuftragsstatus(file);
            const id = bestellPersonId(benutzer, actor);
            if (positionen.some(p => !id || status[positionKey(p.orderId, p.lineItemId)]?.uebernahme?.id !== id)) throw new ApiError(409, 'Die Bestellarbeit ist nicht mehr von dir übernommen. Bitte neu vorbereiten.');
          } else if (positionen.length) {
            arbeitsuebernahme(file, { positionen, aktion: 'nehmen', person: benutzer, actor, jetzt: now() });
            audit({ actor, action: 'bestell-vorbereitung', anzahl: positionen.length });
          }
        } catch (e) {
          if (e instanceof BeschaffungFehler) throw new ApiError(e.status, e.message);
          throw e;
        }
        return this._mitKostenwarnung({ ...vorlage, mails, vorbereitungStand: stand }, payload.aktion, benutzer);
      }
      // Erst den neuesten Shopify-Stand uebernehmen, dann die Aenderung darauf anwenden.
      shopifyAbgleichen();
      // Bis zu den lokalen Writes kein await: Vorpruefung und Uebernahmesperre werden
      // im selben JS-Schritt frisch gelesen; asynchron bleibt nur die bestehende Versandbuchung.
      const { orderId, lineItemId, status, lieferantBestellnummer, notiz, aktion } = payload || {};
      // Versand vorbereiten: "Unterlagen geholt" (Kopieren) und "Entwurf anlegen" - buchen nie, senden nie.
      if (aktion === 'versandVorbereitet') {
        if (!VORBEREITET_ARTEN.includes(payload.art) || !orderId) throw new ApiError(400, 'orderId und art (kopiert, felder oder entwurf) sind Pflicht');
        const dirV = privatDirPath || privatDir();
        const karteV = (s = this._versandVorbereitungKandidaten(dirV)) => s.kandidaten.find(x => x.orderId === String(orderId)) || null;
        const standV = this._versandVorbereitungKandidaten(dirV);
        const kV = karteV(standV);
        const wegV = typeof payload.weg === 'string' ? payload.weg.slice(0, 20) : kV?.weg?.weg || null;
        const merkeV = () => versandMarkiereVorbereitet(dirV, String(orderId), payload.art, wegV, { jetzt: now(), kandidat: kV });
        if (!istTextKopie({ art: payload.art, weg: wegV })) { merkeV(); return { ok: true }; }
        // Auftragstext von einer veralteten Seite: Die Karte zeigt ihn bei einer Sperre nicht mehr. Ohne Karte (schon
        // gebucht) sagt das Journal, ob die Sendung im Portal liegt.
        const gelV = k => k?.gel ?? gelAuftragsweg({ privat: dirV, kandidat: { orderId: String(orderId), weg: { weg: wegV } } });
        const vorher = gelV(kV);
        // Schon im Portal: das Journal sperrt, eine Mail-Spur waere nur irrefuehrend. Sonst zaehlt die Kopie wie immer.
        if (!vorher?.imPortal) merkeV();
        const jetztV = vorher?.sperre ? (vorher.imPortal ? vorher : gelV(karteV())) : null;
        // Ohne Portal verschickt (schon gebucht) oder sonst nicht mehr versandbereit: auch dann zeigt keine aktuelle Seite den Text.
        const grundV = jetztV?.text || (standV.modell && !kV?.bereit ? 'Diese Bestellung ist nicht mehr versandbereit. Bitte in der Bestellung nachsehen, warum (z. B. schon verschickt, storniert oder Angaben fehlen).' : null);
        return { ok: true, ...(grundV ? { warnung: `Bitte nicht verschicken: Die Seite war nicht mehr aktuell. ${grundV}` } : {}) };
      }
      // "Nicht per Mail beauftragt": hebt nur die Mail-Sperre auf; unklarer Stand, laufende oder angelegte Sendung bleiben gesperrt.
      if (aktion === 'versandMailAufheben') {
        const dir = privatDirPath || privatDir();
        const c = this._versandVorbereitungKandidaten(dir).kandidaten.find(x => x.orderId === orderId);
        if (!c?.bereit) throw new ApiError(404, 'Diese Bestellung ist nicht versandbereit.');
        if (!c.gel?.mail) throw new ApiError(409, c.gel?.text || 'Hier ist keine Mail-Sperre aufzuheben. Bitte neu laden.');
        if (!hebeMailauftragAuf(dir, orderId, { wer: actor, am: payload.am, jetzt: now() })) throw new ApiError(409, 'Der Stand hat sich geändert. Bitte neu laden und noch einmal prüfen.');
        audit({ actor, action: 'versand-mail-aufgehoben', orderId, art: c.gel.mail.art });
        return { ok: true };
      }
      if (aktion === 'versandEntwurf') {
        const dir = privatDirPath || privatDir();
        const stand = this._versandVorbereitungKandidaten(dir);
        const c = stand.kandidaten.find(x => x.orderId === orderId);
        if (!c?.bereit) throw new ApiError(404, 'Diese Bestellung ist nicht versandbereit.');
        if (!['GEL', 'Spedition'].includes(c.weg?.weg)) throw new ApiError(409, 'Einen Speditionsentwurf gibt es nur bei GEL oder Spedition.');
        if (c.gel?.sperre) throw new ApiError(409, c.gel.text);
        const pf = lesePostfach(postfachPfad(dir));
        if (!pf.zugang) throw new ApiError(409, 'Kein Postfach-Zugang eingerichtet – der Entwurf kann nicht angelegt werden. Den Text kannst du kopieren.');
        let r;
        try { r = await legeSpeditionsEntwurfAn({ privat: dir, kandidat: c, auftrag: stand.modell.auftraege.find(a => a.id === orderId), zugang: pf.zugang, ablegen: entwurfAblegen, jetzt: now() }); } catch (e) { throw new ApiError(502, `Entwurf nicht angelegt: ${String(e?.message || e).split('\n')[0].slice(0, 160)}`); }
        if (!r.ok) throw new ApiError(409, r.grund === 'keine-adresse' ? 'Die Adresse der Spedition ist noch nicht hinterlegt (versandkosten/portale.json, Feld auftragsmail). Den Text kannst du kopieren.' : 'Entwurf nicht möglich.');
        audit({ actor, action: 'versand-entwurf', orderId, weg: c.weg.weg });
        return { ok: true, schon: Boolean(r.schon), entwuerfeLink: ENTWUERFE_LINK };
      }
      if (aktion === 'kettelversand') {
        const dir=privatDirPath || privatDir(), k=this._lieferantenKontext();
        try {
          aendereKettelversand(dir,{...payload,aktion:payload.kettelAktion},{auftrag:k.modell?.auftraege.find(a=>a.id===orderId),statusAlle:k.statusAlle,actor,tarif:kettelTarife(path.join(dir,'versandkosten','tarife.json')).tarif,abholPlz:VERSAND_LADEN.plz,jetzt:now()});
          merke(benutzer,actor,'Kettler / Packstück',payload.kettelAktion);
          return {ok:true,...this.einkaufKettelversand({orderId})};
        } catch(e) {throw new ApiError(409,e.message);}
      }
      // Ware ueber unseren Kettelservice bzw. Muster direkt vom Lieferanten zum Kunden: nur diese
      // Werte, alles andere nimmt den Vermerk zurueck.
      const ueber = payload?.ueber === undefined ? undefined : UEBER_WERTE.includes(payload.ueber) ? payload.ueber : null;
      // Lieferantenstand (Anfrage, Bestelldaten, geprüfte AB) im vorhandenen Positionsspeicher; der
      // Schritt im Auftragsfluss bleibt, kein Shopify-Aufruf. Nur Warenpositionen beim Lieferanten:
      // Eigenleistung (Kettelservice) und Muster werden hier nie beim Lieferanten geführt.
      // Belegvermerke (Stufe 1/2): "stimmt nicht" am Hinweis "vermutlich versendet", wieder oeffnen, oder einen
      // Vermerk zuruecknehmen (art ab|rechnung). Aendert nie den Schritt und bucht nichts.
      if (aktion === 'belegvermerk') {
        const dir = privatDirPath || privatDir();
        const schritt = String(payload.schritt || '');
        try {
          let eintrag;
          if (schritt === 'verwerfen' || schritt === 'oeffnen') eintrag = entscheideVersandvorschlag(auftragsstatusPfad(dir), { orderId, lineItemId, entscheidung: schritt === 'verwerfen' ? 'verworfen' : 'offen', actor, jetzt: now() });
          else if (schritt === 'zurueck') eintrag = nimmBelegvermerkZurueck(auftragsstatusPfad(dir), { orderId, lineItemId, art: payload.art, actor, notiz, jetzt: now() });
          else throw new ApiError(400, 'Unbekannter Schritt zum Belegvermerk.');
          audit({ actor, action: 'belegvermerk', schritt, orderId, lineItemId });
          merke(benutzer, actor, schritt === 'verwerfen' ? 'Vermutlich versendet: stimmt nicht' : schritt === 'oeffnen' ? 'Vermutlich versendet: wieder offen' : 'Belegvermerk zurückgenommen', `${orderId}/${lineItemId}`);
          return { ok: true, eintrag };
        } catch (e) {
          if (e instanceof AuftragsstatusFehler) throw new ApiError(e.status || 400, e.message);
          throw e;
        }
      }
      if (aktion === 'lieferantenstand') {
        const dir = privatDirPath || privatDir();
        const modell = ladeBestellModell(dir);
        if (!modell) throw new ApiError(409, 'Die Bestelldaten sind nicht lesbar. Es wurde nichts verändert.');
        const p = [...(modell.auftraege || []), ...(modell.testauftraege || [])].flatMap(a => a.positionen || [])
          .find(z => String(z.orderId) === String(orderId) && String(z.lineItemId) === String(lineItemId));
        if (!p) throw new ApiError(400, 'Die ausgewählte Position gehört nicht zu den vorliegenden Bestellungen.');
        if (p.eigenleistung) throw new ApiError(409, 'Eigenleistung (z. B. Kettelservice) – hier wird nichts beim Lieferanten angefragt oder bestellt.');
        if (p.istMuster) throw new ApiError(409, 'Muster laufen über die Musterbestellung, nicht über Anfrage und AB.');
        try {
          const eintrag = setzeLieferantenstand(auftragsstatusPfad(dir), { orderId, lineItemId, schritt: payload.schritt, felder: payload.felder || {}, actor, jetzt: now() });
          audit({ actor, action: 'lieferantenstand', schritt: payload.schritt, orderId, lineItemId });
          const wort = { anfrage: 'Lieferant angefragt', anfrageZurueck: 'Anfrage zurückgenommen', bestelldaten: 'Bestelldaten ergänzt', ab: 'AB geprüft', abZurueck: 'AB zurückgenommen' }[payload.schritt];
          merke(benutzer, actor, wort, `${p.orderName} · ${p.titel}`);
          return { ok: true, eintrag };
        } catch (e) {
          if (e instanceof BeschaffungFehler) throw new ApiError(e.status, e.message);
          throw e;
        }
      }
      if (aktion === 'beschaffung' || aktion === 'uebernahme') {
        const dir = privatDirPath || privatDir();
        const modell = ladeBestellModell(dir);
        if (!modell) throw new ApiError(409, 'Die Bestelldaten sind nicht lesbar. Es wurde nichts verändert.');
        const allePositionen = [...(modell.auftraege || []), ...(modell.testauftraege || [])].flatMap(a => a.positionen || []);
        const ziele = aktion === 'beschaffung' ? [{ orderId, lineItemId }] : payload.positionen;
        if (!Array.isArray(ziele) || !ziele.length || ziele.length > 200 || ziele.some(p => !p || typeof p !== 'object' || !p.orderId || !p.lineItemId || !allePositionen.some(z => String(z.orderId) === String(p.orderId) && String(z.lineItemId) === String(p.lineItemId)))) throw new ApiError(400, 'Die ausgewählte Position gehört nicht zu den vorliegenden Bestellungen.');
        try {
          const file = auftragsstatusPfad(dir);
          if (aktion === 'uebernahme') {
            const eintraege = arbeitsuebernahme(file, { positionen: ziele, aktion: payload.uebernahmeAktion, person: benutzer, actor, jetzt: now() });
            audit({ actor, action: 'einkauf-uebernahme', aktion: payload.uebernahmeAktion, anzahl: Object.keys(eintraege).length });
            merke(benutzer, actor, payload.uebernahmeAktion === 'freigeben' ? 'Einkaufsarbeit freigegeben' : 'Einkaufsarbeit übernommen', `${Object.keys(eintraege).length} Positionen`);
            return { ok: true, eintraege };
          }
          const p = allePositionen.find(z => String(z.orderId) === String(orderId) && String(z.lineItemId) === String(lineItemId));
          const menge = p.bestellSoll || p.bestellmenge;
          const eintrag = bestaetigeBeschaffung(file, { orderId, lineItemId, felder: payload.felder, soll: menge?.menge, einheit: menge?.einheit, actor, jetzt: now() });
          audit({ actor, action: 'beschaffung-bestaetigt', orderId, lineItemId });
          merke(benutzer, actor, 'Liefertermin / Wareneingang bestätigt', `${p.orderName} · ${p.titel}`);
          return { ok: true, eintrag };
        } catch (e) {
          if (e instanceof BeschaffungFehler) throw new ApiError(e.status, e.message);
          throw e;
        }
      }
      // Zeitleiste: ein Schritt fuer den ganzen Auftrag (alle Positionen bzw. ein Ereignis je Auftrag).
      // Additiv - ohne `aktion` verhaelt sich der Endpunkt exakt wie bisher.
      if (aktion === 'schritt') return auftragsSchrittSetzen(payload, benutzer, actor);
      if (aktion === 'selbstversand') return selbstversandSetzen(payload, benutzer, actor);
      if (aktion === 'versandNachholen') return versandNachholen(payload, benutzer, actor);
      if (aktion === 'shopifyNachbuchen') return shopifyNachbuchen(payload, benutzer, actor);
      if (aktion === 'zurueckAufOffen') return zurueckAufOffen(payload, benutzer, actor);
      if (aktion === 'musterHerkunft') return musterHerkunftSetzen(payload, benutzer, actor);
      if (!orderId || !lineItemId) throw new ApiError(400, 'orderId und lineItemId sind Pflicht', { missing: ['orderId', 'lineItemId'] });
      // "Wieder öffnen" macht einen Abschluss rueckgaengig (z. B. versehentlich "Ohne Einkauf
      // abschliessen"). Eigener Weg statt eines Pseudo-Status, damit der Abschluss im Verlauf
      // der Position erhalten bleibt statt ueberschrieben zu werden.
      // Nachtraeglich: Muster kommt direkt vom Lieferanten zum Kunden (Packstation, #1049).
      if (aktion === 'direktversand') {
        const dir = privatDirPath || privatDir();
        const modell = ladeBestellModell(dir);
        const p = [...(modell?.auftraege || []), ...(modell?.testauftraege || [])].flatMap(a => a.positionen || []).find(z => z.orderId === orderId && z.lineItemId === lineItemId);
        // Seit 13.11.2026 auch Unterlagen aus der Liste (Bereich "Noch zu schneiden"): der Laden vermerkt,
        // dass der Hersteller direkt schickt oder die bestellte Ware zu uns kommt. Sonst blieb nur "Zugeschnitten".
        const unterlage = Boolean(p && !p.istMuster && (p.lagerware || p.ohneRolle));
        if (!p?.istMuster && !unterlage) throw new ApiError(400, 'Nur Muster und Unterlagen aus der Rolle können hier vermerkt werden.');
        const ueber = payload.ueber === 'laden' && (unterlage || p.istMuster) ? 'laden' : 'kunde';
        if (unterlage && p.wartetAufAntwort) throw new ApiError(409, nichtBestellenText(p.wartetAufAntwort));
        if (p.istMuster && p.restposten === true) throw new ApiError(409, RESTPOSTEN_NICHT_BESTELLEN);
        if (ueber === 'laden' && p.lagerware) throw new ApiError(409, 'Von dieser Unterlage liegt eine Rolle im Laden – sie wird geschnitten, nicht zu uns bestellt.');
        let eintrag;
        try {
          const vorherUeber = leseAuftragsstatus(auftragsstatusPfad(dir))[positionKey(orderId, lineItemId)]?.ueber;
          // Muster kommt doch zu uns: der Packumschlag bekommt ein Muster dazu, alte Marken gelten nicht mehr.
          // Vor dem Vermerk, damit ein Schreibfehler nie eine gueltige Marke fuer den neuen Umfang hinterlaesst.
          if (p.istMuster && ueber === 'laden' && vorherUeber === 'kunde') verwerfeMarken(musterPackenPfad(dir), orderId);
          eintrag = vermerkeDirektversand(auftragsstatusPfad(dir), { orderId, lineItemId, actor, ueber, auchOffen: unterlage, quelle: 'korrektur', jetzt: now() });
        } catch (e) {
          if (e instanceof AuftragsstatusFehler) throw new ApiError(e.status || 400, e.message);
          throw e;
        }
        audit({ actor, action: 'auftragsstatus-direktversand', orderId, lineItemId });
        merke(benutzer, actor, p.istMuster ? (ueber === 'laden' ? 'Muster kommt zu uns (Versandweg korrigiert)' : 'Muster direkt vom Lieferanten') : ueber === 'laden' ? 'Unterlage bestellt, kommt zu uns' : 'Unterlage direkt vom Hersteller', `${orderId}/${lineItemId}`);
        return { ok: true, eintrag };
      }
      // Bestaetigung "der Hersteller hat das Muster verschickt" (an: true) bzw. Ruecknahme (an: false). Getrennt von
      // "bestellt": nur der Vermerk an der Position, kein Schritt "raus", keine Shopify-Buchung, keine Kundenmail.
      if (aktion === 'herstellerVersand') {
        const dir = privatDirPath || privatDir();
        const modell = ladeBestellModell(dir);
        const p = [...(modell?.auftraege || []), ...(modell?.testauftraege || [])].flatMap(a => a.positionen || []).find(z => z.orderId === orderId && z.lineItemId === lineItemId);
        if (!p?.istMuster) throw new ApiError(400, 'Nur bei Mustern gibt es einen Hersteller-Versand.');
        if (typeof payload.an !== 'boolean') throw new ApiError(400, 'Angabe „an“ (ja/nein) fehlt');
        let eintrag;
        try {
          eintrag = setzeHerstellerVersand(auftragsstatusPfad(dir), { orderId, lineItemId, actor, an: payload.an, datum: typeof payload.datum === 'string' ? payload.datum : null, notiz, jetzt: now() });
        } catch (e) {
          if (e instanceof AuftragsstatusFehler) throw new ApiError(e.status || 400, e.message);
          throw e;
        }
        audit({ actor, action: 'auftragsstatus-hersteller-versand', orderId, lineItemId, an: payload.an });
        merke(benutzer, actor, payload.an ? 'Muster: vom Hersteller verschickt bestätigt' : 'Muster: Versandbestätigung zurückgenommen', `${orderId}/${lineItemId}`);
        return { ok: true, eintrag };
      }
      if (aktion === 'wiederOeffnen') {
        const file = auftragsstatusPfad(privatDirPath || privatDir());
        let eintrag;
        try {
          eintrag = oeffneWieder(file, { orderId, lineItemId, actor, notiz, jetzt: now() });
        } catch (e) {
          if (e instanceof AuftragsstatusFehler) throw new ApiError(400, e.message);
          throw e;
        }
        audit({ actor, action: 'auftragsstatus-wieder-geoeffnet', orderId, lineItemId, status: eintrag.status });
        merke(benutzer, actor, 'Auftragsstatus wieder geöffnet', `${orderId}/${lineItemId}: ${eintrag.status || 'noch nicht bestellt'}`);
        return { ok: true, eintrag };
      }
      if (aktion) throw new ApiError(400, `Unbekannte Aktion „${aktion}"`);
      if (!STATUS_ORDER.includes(status)) throw new ApiError(400, `Unbekannter Status „${status}"`, { missing: [`Status muss einer von ${STATUS_ORDER.join(', ')} sein`] });
      const dir = privatDirPath || privatDir();
      const file = auftragsstatusPfad(dir);
      // Stand vor dem Wechsel: danach hat die Position einen Status und gilt nicht mehr als offen.
      const vorLager = ['raus', 'erledigt'].includes(status) ? auftragFuerLager(dir, orderId) : null;
      const angaben = versandAngaben(payload?.versand);
      const modell = ladeBestellModell(dir);
      if (status === 'raus') pruefeSendungFrei({ dir, orderId, angaben, roh: payload?.versand, modell, benutzer, actor });
      const p = [...(modell?.auftraege || []), ...(modell?.testauftraege || [])].flatMap(a => a.positionen || []).find(p => p.orderId === orderId && p.lineItemId === lineItemId);
      const vorher = leseAktuellenStatus(file, modell)[positionKey(orderId, lineItemId)];
      if (status === 'bestellt' && p?.wartetAufAntwort) throw new ApiError(409, nichtBestellenText(p.wartetAufAntwort));
      if (status === 'bestellt' && lagerGedeckt(p)) throw new ApiError(409, LAGER_NICHT_BESTELLEN);
      if (status === 'bestellt' && p?.istMuster && p.restposten === true) throw new ApiError(409, RESTPOSTEN_NICHT_BESTELLEN);
      if (status === 'bestellt' && (istLagerware(p, vorher) || ueber === 'lager')) throw new ApiError(409, LAGERWARE_NICHT_BESTELLEN);
      // Nie bestellte Lagerware kann nicht "eingetroffen" sein - sie wird zugeschnitten (aktion selbstversand).
      if (status === 'geliefert' && !vorher?.status && lieferwegVon(p, vorher)?.weg === 'lager') throw new ApiError(409, LAGERWARE_KOMMT_NICHT_AN);
      if (status === 'bestellt' && p && !p.istMuster) pruefeLagerwareLesbar(modell);
      // Bestellmass fuer den Vermerk "bestellt ueber Kettler": Was die Bestellmail dem Dialog mitgegeben hat, gilt nur, wenn die
      // Server-Rechnung dasselbe ergibt (Issue #3050 Punkt 3); gespeichert wird in jedem Fall die Rechnung des Servers, nie ein Feld aus dem Browser.
      const bestellmassFuerVermerk = () => {
        const geschwister = [...(modell?.auftraege || []), ...(modell?.testauftraege || [])].find(a => a.id === orderId)?.positionen || [];
        const rechne = nur => kettlerBestellmassFuer(dir, p, geschwister, { statusAlle: leseAktuellenStatus(file, modell), nur });
        const ausMail = bestellmassAusMail(payload, payload?.ueberQuelle);
        if (ausMail) {
          const nur = ausMail.gemeinsam ? new Set([...(ausMail.gruppeIds ?? []), String(lineItemId)]) : null;
          // Gespeichert wird immer die Server-Rechnung: Referenz, Lage, "einzige" und Mitglieder aus dem Browser sind ungeprueft.
          const vomServer = rechne(nur);
          if (bestellmassPasstZurRechnung(ausMail, vomServer)) return vomServer;
          audit({ actor, action: 'auftragsstatus-bestellmass-verworfen', orderId, lineItemId });
        }
        return rechne(sammelAuswahl(payload));
      };
      let eintrag;
      try {
        eintrag = setzeStatus(file, { orderId, lineItemId, status, actor, bestellmenge: p?.bestellSoll || p?.bestellmenge || null, lieferantBestellnummer, notiz, ueber, ueberQuelle: UEBER_QUELLEN.includes(payload?.ueberQuelle) ? payload.ueberQuelle : undefined,
          abholort: status === 'bestellt' && ueber === 'kettler' ? kettlerAbholortFuer(dir, p) : null,
          bestellmass: status === 'bestellt' && ueber === 'kettler' ? bestellmassFuerVermerk() : null, jetzt: now(),
          ...(status === 'raus' ? { sendungsnummer: angaben.sendungsnummer, versanddienst: angaben.versanddienst, versandMail: angaben.benachrichtigen } : {}),
          ...(status === 'erledigt' ? { versandMail: erledigtMail(payload?.kundeInformieren, p, vorher) } : {}) });
      } catch (e) {
        if (e instanceof AuftragsstatusFehler) throw new ApiError(e.status, e.message);
        throw e;
      }
      if (vorLager) lagerAbgangFestschreiben(dir, vorLager, [lineItemId], actor);
      audit({ actor, action: 'auftragsstatus', orderId, lineItemId, status });
      merke(benutzer, actor, 'Auftragsstatus', `${orderId}/${lineItemId}: ${status}`);
      // "raus" ueber diesen Einzelweg bucht NICHT sofort: wer Positionen einzeln in einer Schleife
      // setzt, erzeugte sonst je Artikel eine Buchung und eine Versandmail. Die Oberflaeche nimmt den
      // Versand-Dialog (aktion "schritt"); hier steht nur der Vermerk "ausstehend", und
      // "In Shopify buchen" bucht alle wartenden Artikel der Bestellung als ein Paket.
      if (status === 'raus' && STATUS_ORDER.indexOf(vorher?.status) < STATUS_ORDER.indexOf('raus')) {
        eintrag = vermerkeShopifyVersand(file, { orderId, lineItemId, vermerk: { status: 'ausstehend', grund: 'ohne-dialog', am: now().toISOString(),
          meldung: 'Noch nicht in Shopify gebucht – „In Shopify buchen“ bucht alle wartenden Artikel dieser Bestellung als ein Paket.' } }) || eintrag;
        return { ok: true, eintrag, shopify: { status: 'ausstehend', meldung: eintrag.shopifyVersand?.meldung || null, gebucht: 0, bereits: 0, nichtGebucht: 1 } };
      }
      // "Erledigt" bucht in Shopify, wenn dort noch offen - ohne Mail, ausser die Rueckfrage liess sie angehakt (w-276).
      if (status === 'erledigt' && vorher?.status !== 'erledigt') {
        const shopifyErgebnis = await erledigtBuchen({ dir, auftrag: auftragFuerVersand(dir, String(orderId)), lineItemIds: [lineItemId], benutzer, actor });
        if (shopifyErgebnis) return { ok: true, eintrag: leseAuftragsstatus(file)[positionKey(orderId, lineItemId)] || eintrag, shopify: shopifyErgebnis };
      }
      return { ok: true, eintrag };
    },

    /**
     * Musterlager: was wir an Mustern selbst da haben, wo es liegt, welche offenen
     * Musterbestellungen daraus bedient werden - und Vorschlaege, was einzulagern lohnt
     * (eingetroffene Probestuecke, mehrfach gefragte Farben). Kundennamen nur zur Anzeige.
     */
    einkaufMusterlager() {
      const dir = privatDirPath || privatDir();
      let lager;
      try { lager = leseLager(musterlagerPfad(dir)); } catch (e) {
        return { verfuegbar: false, fehler: true, hinweis: e.message };
      }
      const modell = ladeBestellModell(dir);
      const stand = modell?.musterlagerStand || new Map();
      let statusAlle = {};
      try { statusAlle = leseAuftragsstatus(auftragsstatusPfad(dir)); } catch { /* Vorschlaege dann ohne "eingetroffen" */ }
      const kunde = a => (a.details?.kunde?.name && a.details.kunde.name !== '–' ? a.details.kunde.name : null);
      const offen = new Map();
      for (const a of modell?.auftraege ?? []) {
        for (const p of a.positionen ?? []) {
          if (p.musterHerkunftQuelle !== 'lager' || !p.musterLager?.id) continue;
          if (!offen.has(p.musterLager.id)) offen.set(p.musterLager.id, []);
          // Gemischte Bestellung: das Lagermuster wartet, bis die Lieferanten-Muster da sind.
          offen.get(p.musterLager.id).push({ orderId: a.id, orderName: a.name, kunde: kunde(a), wartetAufLieferant: lagerWartetAufLieferant(a, statusAlle) });
        }
      }
      const gruppen = new Map(this._lexikonMitArchiv().map(x => [x.handle, x.produktgruppe || null]));
      const { index: acIndex, jeSku } = this._resteIndex();
      // Lieferant je Eintrag ueber die Artikelnummern, der Name kommt aus den privaten Stammdaten.
      const lieferantJe = lagerLieferantJeSchluessel(this._lexikonMitArchiv(), kennungAusLexikon);
      const stammdaten = leseStammdaten(stammdatenPfad(dir));
      const lieferantVon = e => { const id = lagerLieferantVon(e, lieferantJe); return id ? { id, name: stammdatenFuer(stammdaten, id).name || `Lieferant ${id}` } : null; };
      return {
        verfuegbar: true,
        arten: LAGER_ARTEN,
        zaehlbar: LAGER_ZAEHLBAR,
        musterGroesse: MUSTER_GROESSE,
        knappAb: LAGER_KNAPP_AB,
        probestueckPreis: PROBESTUECK_PREIS,
        bestellungenStand: modell?.erstellt || null,
        eintraege: lager.eintraege.map(e => ({
          id: e.id, titel: e.titel, farbe: e.farbe, handle: e.handle, schluessel: e.schluessel, lieferant: lieferantVon(e), art: e.art, artLabel: LAGER_ARTEN[e.art], anzahl: e.anzahl ?? null,
          ort: e.ort, notiz: e.notiz, leer: !!e.leer, angelegtAm: e.angelegtAm, angelegtVon: e.angelegtVon, geaendertAm: e.geaendertAm, geaendertVon: e.geaendertVon,
          stand: stand.get(e.id) || { verbraucht: 0, reserviert: 0, rest: null, reichtNoch: null, jeStueck: null },
          offeneBestellungen: offen.get(e.id) || [],
          verlauf: (e.verlauf || []).slice(-5),
        })),
        vorschlaege: modell ? lagerVorschlaege(modell, {
          lager, statusAlle, produktgruppe: h => gruppen.get(h) ?? null, jetzt: now(),
          acTreffer: p => { const v = jeSku.get(String(p.sku ?? '').trim().toUpperCase()); return v ? resteAcTreffer(acIndex, v) : []; },
        }) : [],
        reste: { gruppen: RESTE_GRUPPEN, lieferanten: RESTE_LIEFERANTEN },
        // Im Shop gesperrte Muster ("Muster nicht verfuegbar") - eine beschaedigte Ablage meldet nur diesen Block.
        sperren: sperrenListe(dir),
      };
    },

    /** Sperren allein (GET /api/einkauf/mustersperre). */
    einkaufMustersperre() {
      return { verfuegbar: true, ...sperrenListe(privatDirPath || privatDir()) };
    },

    /**
     * Mustersperre schreiben: "sperren" (genau ein Muster, ohne die Bestellung anzufassen), "freigeben"
     * (Wieder verfuegbar - Stand vor der Sperre im Shop zurueck) oder "nachholen" (eine noch nicht im
     * Shop stehende Sperre erneut versuchen). Alles nur anhaengen, protokolliert.
     */
    async einkaufMustersperreSetzen(payload = {}, benutzer = null) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Dieser Zugang darf Mustersperren nicht ändern.');
      const actor = benutzer?.name || await currentUser();
      if (!actor) throw new ApiError(403, 'gh ist nicht angemeldet – keine Schreibaktion möglich');
      const dir = privatDirPath || privatDir();
      const file = mustersperrePfad(dir);
      const { aktion } = payload || {};
      if (aktion === 'sperren') return this._musterEinzelnSperren(payload, { dir, benutzer, actor });
      const sku = String(payload?.sku ?? '').trim().toUpperCase();
      if (!sku) throw new ApiError(400, 'sku ist Pflicht', { missing: ['sku'] });
      if (!['freigeben', 'nachholen'].includes(aktion)) throw new ApiError(400, `Unbekannte Aktion „${aktion}"`);
      let aktiv;
      try { aktiv = sperrStand(leseSperren(file)); } catch (e) { throw new ApiError(e.status || 500, e.message); }
      const s = aktiv.get(sku);
      if (!s) throw new ApiError(409, 'Dieses Muster ist nicht (mehr) gesperrt – bitte neu laden.');
      const info = { farbe: s.farbe, produkt: s.produkt, handle: s.handle };
      const name = [s.produkt, s.farbe].filter(Boolean).join(' · ') || sku;
      if (aktion === 'nachholen') {
        if (s.imShop) throw new ApiError(409, 'Dieses Muster ist im Shop schon gesperrt.');
        const zugang = await sperrZugang();
        const letzter = s.auftraege.at(-1) || {};
        const ev = await sperreEine({ dir, sku, info, orderId: letzter.orderId || null, orderName: letzter.orderName || null, zugang, actor });
        // null: eine gleichzeitige Anfrage (zweites Fenster) hat die Sperre schon gesetzt und protokolliert - No-op.
        if (ev === null) return { ok: true, meldung: `${name}: war im Shop schon gesperrt` };
        if (!ev?.shopify?.geschrieben) throw new ApiError(502, ev?.shopify?.fehler || 'Im Shop nicht gesperrt.');
        merke(benutzer, actor, 'Muster im Shop gesperrt', `${name} (nachgeholt)`);
        return { ok: true, meldung: ev.shopify.bereits ? `${name}: war im Shop schon gesperrt` : `${name}: im Shop gesperrt` };
      }
      // freigeben
      return nacheinander(`mustersperre:${sku}`, async () => {
        // Ein vorher wartender Sperr-/Freigabeversuch kann den persistierten Stand geaendert haben.
        const s = sperrStand(leseSperren(file)).get(sku);
        if (!s) throw new ApiError(409, 'Dieses Muster ist nicht (mehr) gesperrt – bitte neu laden.');
        const info = { farbe: s.farbe, produkt: s.produkt, handle: s.handle };
        const name = [s.produkt, s.farbe].filter(Boolean).join(' · ') || sku;
        let sh = { geschrieben: false };
        if (s.shopPruefen) {
          const zugang = await sperrZugang();
          if (zugang.hindernis) throw new ApiError(503, zugang.hindernis.fehler.replace('Im Shop nicht gesperrt', 'Im Shop nicht freigegeben').replace('die Variante über den Link in Shopify sperren', 'die Variante über den Link in Shopify freigeben'));
          try {
            // Jede gesperrte Mustervariante bekommt ihren eigenen Vorstand zurueck (Teppichboden- und Nach-Mass-Muster).
            const r = await freigebenImShop(zugang.proxy, { sku, vorher: s.vorher, varianten: s.varianten, vorherUnklar: s.vorherUnklar });
            sh = { geschrieben: true, bereits: r.status === 'bereits', variantId: r.variantId, productId: r.productId, nachher: r.nachher, verfuegbar: r.verfuegbar, varianten: r.varianten };
          } catch (e) {
            const meldung = e instanceof MustersperreFehler ? e.message : `Ob das Muster wieder freigegeben ist, ist unklar (${String(e?.message || e).split('\n')[0].slice(0, 160)}).`;
            sperreAnhaengen(file, [sperrEreignis({ sku, ...info, von: actor, grund: SPERR_GRUND.FREI, shopify: { geschrieben: false, fehler: meldung, fehlerGrund: e?.grund || 'unklar' }, jetzt: now() })]);
            audit({ actor, action: 'mustersperre-frei', sku, geschrieben: false });
            logFehler('mustersperre', `${sku} freigeben: ${meldung}`);
            throw new ApiError(502, meldung);
          }
        }
        sperreAnhaengen(file, [sperrEreignis({ sku, ...info, von: actor, grund: SPERR_GRUND.FREI, shopify: sh, jetzt: now() })]);
        audit({ actor, action: 'mustersperre-frei', sku, geschrieben: sh.geschrieben });
        merke(benutzer, actor, 'Muster wieder verfügbar', `${name}${s.shopPruefen ? ' · im Shop freigegeben' : ' · war im Shop nicht gesperrt'}`);
        return { ok: true, meldung: s.shopPruefen ? `${name}: im Shop wieder bestellbar` : `${name}: aus der Liste genommen` };
      });
    },


    /**
     * Ein einzelnes Muster sperren, ohne Bestellung abzuschliessen oder Versand zu buchen (Vorfall 05.11.:
     * der Schritt "Muster nicht verfuegbar" gilt fuer die ganze Bestellung und buchte die uebrigen Muster
     * mit). Am Muster einer Bestellung: { orderId, lineItemId } (Packstation). Ohne Bestellung:
     * { handle, farbe } (Einkauf > Musterlager). Die SKU kommt immer vom Server, nie aus dem Browser -
     * sonst koennte ein selbstgebauter Aufruf eine Warenvariante sperren.
     * Klappt es im Shop nicht, steht die Sperre wie beim Schritt unter "Im Shop sperren" (ok, status "offen").
     */
    async _musterEinzelnSperren(payload, { dir, benutzer, actor }) {
      try { leseSperren(mustersperrePfad(dir)); } catch (e) { throw new ApiError(e.status || 500, e.message); }
      const orderId = typeof payload?.orderId === 'string' ? payload.orderId.trim() : '';
      if (orderId) {
        const lineItemId = typeof payload?.lineItemId === 'string' ? payload.lineItemId.trim() : '';
        if (!lineItemId) throw new ApiError(400, 'Welches Muster? Die Position fehlt.', { missing: ['lineItemId'] });
        const modell = ladeBestellModell(dir);
        const auftrag = modell ? [...modell.auftraege, ...modell.testauftraege].find(a => a.id === orderId) : null;
        if (!auftrag) throw new ApiError(409, 'Diese Bestellung steht nicht mehr so in der Liste. Bitte neu laden.');
        const position = (auftrag.positionen || []).find(p => p.lineItemId === lineItemId && p.istMuster);
        if (!position) throw new ApiError(400, 'Das ist kein Muster dieser Bestellung.');
        if (!musterSchluessel(position)) throw new ApiError(409, 'Dieses Muster hat keine Artikelnummer – bitte in Shopify von Hand sperren.');
        const sperre = await musterSperren({ dir, auftrag, positionen: [position], benutzer, actor });
        return { ok: true, status: sperre.status, meldung: sperre.meldung, mustersperre: sperre };
      }
      const farbe = typeof payload?.farbe === 'string' ? payload.farbe.trim() : '';
      if (!farbe) throw new ApiError(400, 'Bitte eine Farbe wählen.', { missing: ['farbe'] });
      const ziel = this._musterlagerProdukt(payload?.handle);
      if (!ziel) throw new ApiError(409, 'Produkt nicht im Lexikon gefunden – bitte neu suchen.');
      const skus = musterSkusDerFarbe(ziel.muster, farbe);
      if (skus.length !== 1) {
        throw new ApiError(409, skus.length ? `Zu „${farbe}“ gibt es mehrere Musterartikel – bitte in Shopify von Hand sperren.` : `Zu „${farbe}“ gibt es keinen eigenen Musterartikel – diese Farbe lässt sich nicht einzeln sperren.`);
      }
      const [sku] = skus;
      const info = { farbe, produkt: lagerKurzTitel(ziel.produkt.titel), handle: ziel.muster.handle };
      const name = [info.produkt, farbe].filter(Boolean).join(' · ');
      const ev = await sperreEine({ dir, sku, info, orderId: null, orderName: null, zugang: await sperrZugang(), actor });
      const bereits = !ev || Boolean(ev.shopify.geschrieben && ev.shopify.bereits);
      const gesperrt = !bereits && Boolean(ev.shopify.geschrieben);
      const offen = !bereits && !gesperrt;
      if (gesperrt) merke(benutzer, actor, 'Muster im Shop gesperrt', name);
      if (offen) merke(benutzer, actor, 'Muster im Shop nicht gesperrt', `${name} · ${ev.shopify.fehler}`);
      const meldung = sperrMeldung({ gesperrt: Number(gesperrt), bereits: Number(bereits), offen: Number(offen), ohneSku: 0, fehler: ev?.shopify?.fehler });
      return { ok: true, status: offen ? 'offen' : 'gesperrt', meldung: `${name}: ${meldung}` };
    },

    /**
     * Verlegereste (Regel 2026-10-21): fuehrt Lieferant A oder C diese Ware? Fuer Bestellungen
     * direkt beim Hersteller oder anderswo, die nicht ueber den Shop laufen. Nur lesend.
     */
    einkaufResteAbgleich({ hersteller = '', qualitaet = '', farbnummer = '' } = {}) {
      const kurz = v => String(v ?? '').trim().slice(0, 120);
      const q = { hersteller: kurz(hersteller), qualitaet: kurz(qualitaet), farbnummer: kurz(farbnummer) };
      if (!q.hersteller && !q.qualitaet) throw new ApiError(400, 'Hersteller oder Qualität angeben', { missing: ['hersteller', 'qualitaet'] });
      const { index } = this._resteIndex();
      if (!index.length) return { verfuegbar: false, hinweis: 'Lexikon nicht geladen – „Aktualisieren“ ausführen.' };
      let imLager = new Set();
      try { imLager = new Set(leseLager(musterlagerPfad(privatDirPath || privatDir())).eintraege.filter(e => !e.leer).flatMap(e => e.schluessel)); } catch { /* ohne Kennzeichen */ }
      const treffer = resteSucheBeiAC(index, q).map(t => ({
        ...t, titel: lagerKurzTitel(t.titel),
        farben: t.farben.map(f => ({ ...f, imLager: imLager.has(f.sku) })),
      }));
      return { verfuegbar: true, frage: q, treffer };
    },

    /** Suchindex fuer den Reste-Abgleich, neu nur wenn sich der Lexikon-Export aendert. */
    _resteIndex() {
      const produkte = this._lexikonProdukte();
      if (this._resteCache?.produkte !== produkte) {
        const jeSku = new Map();
        for (const p of produkte) for (const v of p.varianten || []) if (v?.sku) jeSku.set(String(v.sku).trim().toUpperCase(), v);
        this._resteCache = { produkte, index: resteIndex(produkte), jeSku };
      }
      return this._resteCache;
    },

    /** Farben eines Lexikon-Produkts zum Einlagern, mit Kennzeichen "schon im Lager". */
    einkaufMusterlagerFarben({ handle = '' } = {}) {
      const dir = privatDirPath || privatDir();
      const ziel = this._musterlagerProdukt(handle, { mitArchiv: true });
      if (!ziel) return { verfuegbar: false, hinweis: 'Produkt nicht im Lexikon gefunden – Lexikon aktualisieren oder anders suchen.' };
      // Ausgelaufen: einlagern geht (das Muster liegt ja hier), im Shop sperren nicht - dort gibt es nichts mehr.
      const ausgelaufen = ziel.produkt.status === 'ARCHIVED';
      let imLager = new Set();
      try { imLager = new Set(leseLager(musterlagerPfad(dir)).eintraege.filter(e => !e.leer).flatMap(e => e.schluessel)); } catch { /* Lager kaputt: nur ohne Kennzeichen */ }
      // Fuer "Muster sperren…": welche Farbe einen eigenen Musterartikel hat und welche schon gesperrt ist.
      let sperren = new Map();
      try { sperren = sperrStand(leseSperren(mustersperrePfad(dir))); } catch { /* Ablage kaputt: der Musterlager-Reiter meldet es, Sperren lehnt der Server ab */ }
      return {
        verfuegbar: true, handle: ziel.produkt.handle, titel: lagerKurzTitel(ziel.produkt.titel), produktgruppe: ziel.produkt.produktgruppe || null,
        bild: ziel.produkt.bild || null, ...(ausgelaufen ? { ausgelaufen: true } : {}),
        farben: ziel.farben.map(f => {
          const skus = musterSkusDerFarbe(ziel.muster, f.farbe);
          return { ...f, imLager: f.schluessel.some(k => imLager.has(k)), sperrbar: skus.length === 1 && !ausgelaufen, gesperrt: skus.some(sku => sperren.has(sku)) };
        }),
      };
    },

    /** Lexikon-Produkt samt Musterprodukt und Farben; auch wenn das Musterprodukt selbst gewaehlt wurde. */
    _musterlagerProdukt(handle, { mitArchiv = false } = {}) {
      const h = String(handle || '').trim();
      if (!h) return null;
      const produkte = mitArchiv ? this._lexikonMitArchiv() : this._lexikonProdukte();
      const je = new Map(produkte.map(x => [x.handle, x]));
      const gewaehlt = je.get(h);
      if (!gewaehlt) return null;
      // Gewaehlt werden kann das Produkt oder sein Musterprodukt (muster-<handle>) - beide zaehlen.
      const istMuster = h.startsWith('muster-');
      const original = istMuster ? je.get(h.slice(7)) || null : gewaehlt;
      const muster = istMuster ? gewaehlt : (gewaehlt.muster?.handle ? je.get(gewaehlt.muster.handle) || null : null);
      return { produkt: original || gewaehlt, muster, farben: lagerFarbenFuer(original, muster) };
    },

    /**
     * Musterlager schreiben: einlagern (aus dem Lexikon: handle + farben, oder aus einem
     * Vorschlag: schluessel + titel + farbe), aendern (Platz, Anzahl, Art, Notiz, leer),
     * entfernen. Nur lokal, Shopify wird nie geschrieben.
     */
    /**
     * Musterlager -> Shop-Metafeld custom.muster_sofort (Hinweis "Muster sofort lieferbar" im
     * Konfigurator). Laeuft jede Minute (serve-dashboard) und nach jeder Lageraenderung; schreibt nur
     * bei Freigabe (muster-sofort-shop.json aktiv) und geaendertem Stand. Nie zwei Laeufe gleichzeitig.
     */
    musterSofortAbgleich() {
      if (musterSofortLauf) return musterSofortLauf;
      musterSofortLauf = (async () => {
        const dir = privatDirPath || privatDir();
        // Erst die Freigabe: ohne sie wird Shopify nicht einmal angesprochen (auch nicht in Tests).
        if (!musterSofortStand(musterSofortPfad(dir)).aktiv) return { status: 'aus' };
        // Eine Datenkopie (dashboard:pruefen) traegt die Freigabe mit, darf aber nie den echten Shop schreiben.
        if (env.TP_DASHBOARD_DATENKOPIE) return { status: 'datenkopie' };
        const modell = ladeBestellModell(dir);
        // Ohne Bestellmodell fehlen die Reservierungen: lieber nichts schreiben als zu viel versprechen.
        if (!modell) return { status: 'ohne-modell' };
        const skus = lagerSofortLieferbar(leseLager(musterlagerPfad(dir)), modell.musterlagerStand || new Map());
        let proxy = null;
        const zugang = await shopify().catch(() => null);
        if (zugang?.proxy && zugang.art !== 'sammeln') proxy = zugang.proxy;
        if (!proxy) return { status: 'ohne-zugang', skus };
        return musterSofortAbgleichen({ dir, skus, proxy, jetzt: now() });
      })().finally(() => { musterSofortLauf = null; });
      return musterSofortLauf;
    },

    async einkaufMusterlagerSetzen(payload = {}, benutzer = null) {
      const actor = benutzer?.name || await currentUser();
      if (!actor) throw new ApiError(403, 'gh ist nicht angemeldet – keine Schreibaktion möglich');
      const dir = privatDirPath || privatDir();
      const file = musterlagerPfad(dir);
      const { aktion } = payload || {};
      try {
        if (aktion === 'einlagern') {
          const { handle, farben, schluessel, titel, farbe, art, anzahl, ort, notiz } = payload;
          let ziele;
          if (handle && Array.isArray(farben) && farben.length) {
            const z = this._musterlagerProdukt(handle, { mitArchiv: true });
            if (!z) throw new ApiError(404, 'Produkt nicht im Lexikon gefunden – Lexikon aktualisieren oder anders suchen.');
            const gesucht = new Set(farben.map(f => String(f)));
            ziele = z.farben.filter(f => gesucht.has(f.farbe)).map(f => ({ titel: lagerKurzTitel(z.produkt.titel), farbe: f.ganzerArtikel ? null : f.farbe, handle: z.produkt.handle, schluessel: f.schluessel }));
            const fehlen = [...gesucht].filter(f => !z.farben.some(x => x.farbe === f));
            if (fehlen.length) throw new ApiError(400, `Für ${fehlen.join(', ')} fehlt die Artikelnummer – im Lexikon prüfen.`);
          } else if (Array.isArray(schluessel) && schluessel.length) {
            ziele = [{ titel, farbe, handle: handle || null, schluessel }];
          } else throw new ApiError(400, 'Produkt und Farbe wählen', { missing: ['handle', 'farben'] });
          if (ziele.length > 60) throw new ApiError(400, 'Höchstens 60 Farben auf einmal');
          // Nur wenn ein leeres Einzelmuster aufgefuellt wird, wird das schon Verschickte gebraucht.
          const verbrauchtVon = id => ladeBestellModell(dir)?.musterlagerStand?.get(id)?.verbraucht ?? 0;
          const ergebnisse = ziele.map(z => lagerEinlagern(file, { ...z, art, anzahl, ort, notiz, actor, jetzt: now(), verbrauchtVon }));
          audit({ actor, action: 'musterlager-einlagern', anzahl: ergebnisse.length });
          merke(benutzer, actor, 'Musterlager', `eingelagert: ${ziele.map(z => [z.titel, z.farbe].filter(Boolean).join(' ')).slice(0, 5).join(', ')}${ziele.length > 5 ? ' …' : ''}`);
          musterSofortNachziehen(this);
          return { ok: true, anzahl: ergebnisse.length, neu: ergebnisse.filter(r => r.neu).length, eintraege: ergebnisse.map(r => r.eintrag) };
        }
        if (aktion === 'aendern') {
          const { id } = payload;
          const felder = {};
          for (const k of ['art', 'anzahl', 'ort', 'notiz', 'leer']) if (k in payload) felder[k] = payload[k];
          const e = lagerAendern(file, String(id || ''), felder, { actor, jetzt: now() });
          audit({ actor, action: 'musterlager-aendern', id: e.id, felder: Object.keys(felder) });
          merke(benutzer, actor, 'Musterlager', `${[e.titel, e.farbe].filter(Boolean).join(' ')}: ${e.verlauf?.at(-1)?.was || 'geändert'}`);
          musterSofortNachziehen(this);
          return { ok: true, eintrag: e };
        }
        if (aktion === 'entfernen') {
          const e = lagerEntfernen(file, String(payload.id || ''), { actor, jetzt: now() });
          audit({ actor, action: 'musterlager-entfernen', id: e.id });
          merke(benutzer, actor, 'Musterlager', `entfernt: ${[e.titel, e.farbe].filter(Boolean).join(' ')}`);
          musterSofortNachziehen(this);
          return { ok: true, id: e.id };
        }
        throw new ApiError(400, `Unbekannte Aktion „${aktion}"`);
      } catch (e) {
        if (e instanceof MusterlagerFehler) throw new ApiError(400, e.message);
        throw e;
      }
    },

    /** Offene Klaerungsfaelle des Einkaufs, falls das Team sie bereits exportiert hat. */
    einkaufKlaerung() {
      const dir = privatDirPath || privatDir();
      const basis = path.join(dir, 'einkauf-klaerung');
      const klaerung = readJsonIfExists(path.join(basis, 'klaerung.json'));
      const offen = readJsonIfExists(path.join(basis, 'offen.json'));
      if (!klaerung && !offen) return { verfuegbar: false, quelle: basis, hinweis: 'Noch keine Klaerungsdaten exportiert (klaerung.json/offen.json fehlen).' };
      return { verfuegbar: true, quelle: basis, klaerung: klaerung || null, offen: offen || null };
    },

    /**
     * Shop-Kennzahlen der letzten 7/30 Tage fuer die Startseite "Heute".
     *
     * Erwartetes Format (noch kein Export vorhanden - siehe
     * docs/control-center/ARCHITEKTUR.md, Abschnitt 9):
     *   { erstellt, zeitraeume: { "7": {bestellungen, umsatz, waehrung, durchschnitt}, "30": {...} }, topProdukte: [...] }
     * Fehlt die Datei, liefert diese Funktion nur den Hinweis samt Befehl,
     * der den Export erzeugen wuerde - keine erfundenen Zahlen.
     */
    /**
     * Ansicht "Onlineshop" (#/onlineshop): Gewinn je Kauf und Preiskontrolle. Nur lesen, aendert keinen
     * Preis. Wer es sehen darf, entscheidet allein darfOnlineshop() (Server-Pfad und Antwort fragen beide dort).
     * Quellen im Privatordner: Bestellungen, EK-Liste, Lieferkosten, Versandtarife, Lexikon (heutige
     * Preise) und die Belegsammlung der neuesten Rentabilitaetsrechnung (rentabilitaet-*): Kosten je Kauf
     * aus Rechnung/AB und belegte Zahlungsgebuehren. Rechenregeln: operations/lib/onlineshop-gewinn.mjs.
     */
    onlineshopGewinn(benutzer = null, musterDaten = null) {
      if (!darfOnlineshop(benutzer)) return onlineshopFuerRolle(null, benutzer);
      const g = this._gewinnGrundlage(musterDaten);
      if (!g.k.modell) return { verfuegbar: false, hinweis: g.k.hinweis };
      const { k, roh, kosten, ek, ekAufschlag, belege, belegStand, werbung, gemeinkosten, hinweise, tarife: t, gebuehrTarif, jetzt } = g;
      const { zeilen, ausgeschlossen } = g.rechne();
      if (musterDaten) {
        const a = gemeinkosten?.annahmen ?? {};
        const kosten = stueck => {
          if (![t?.stundensatz, a.minuten_muster, a.muster_porto, a.muster_umschlag,
            a.muster_anteil_lieferant_a, a.muster_material_je_stueck].every(v => Number.isFinite(v) && v >= 0)
            || a.muster_anteil_lieferant_a > 1) return null;
          return a.minuten_muster / 60 * t.stundensatz + a.muster_porto + a.muster_umschlag
            + stueck * a.muster_anteil_lieferant_a * a.muster_material_je_stueck;
        };
        const kaeufe = new Map();
        for (const z of zeilen) kaeufe.set(z.orderId, kaeufe.has(z.orderId) ? null : z);
        return { musterBasis: { kosten, kaeufe } };
      }
      zeilen.sort((a, b) => String(b.datum).localeCompare(String(a.datum)));
      const produkte = this._lexikonProdukte();
      const preise = preisIndex(produkte);
      const sortiment = preisKontrolleSortiment({
        produkte, ekZeilen: ek.handles ? [...ek.handles.values()].flat() : [], ekAufschlag, kettler: kosten.kettler,
        // Kettelservice des Shops: je 0,01 laufenden Meter verkauft, Preis je Meter = x 100.
        kettelVkJeLfmBrutto: (() => { const v = produkte.find(p => p.handle === 'kettelservice')?.varianten?.[0]; return Number(v?.preis) > 0 ? v.preis * 100 : null; })(),
        verkaufteHandles: new Set(zeilen.flatMap(z => z.positionen.map(p => p.handle)).filter(Boolean)),
      });
      // Vorschlaege fuer die Monatsrechnung (Modell, editierbar in der Ansicht); "heute" in Berlin.
      const monateKopf = monatsKopf(zeilen);
      const vorschlaege = monatsVorschlaege({ monate: monateKopf, zeilen, belege, werbung, gemeinkosten, musterMonate: musterJeMonat(k.modell.auftraege, roh), heute: berlinTag(jetzt) });
      const monateMitVorschlag = monateKopf.map(m => ({ ...m, vorschlag: vorschlaege[m.monat] ?? null }));
      if (!ek.verfuegbar) hinweise.push('EK-Liste fehlt: ohne sie gibt es weder Schätzung noch Sortimentsprüfung.');
      if (!produkte.length) hinweise.push('Lexikon-Export fehlt: heutige Preise unbekannt.');
      return onlineshopFuerRolle({
        verfuegbar: true, ziel: ZIEL_ROHERTRAG, stand: { bestellungen: k.modell.erstellt ?? null, ekListe: ek.stand ?? null, belege: belegStand },
        hinweise, ausgeschlossen,
        messung: benutzer?.rolle === 'inhaber'
          ? pruefeMessung(readJsonIfExists(path.join(privatDirPath || privatDir(), 'kennzahlen', 'web-messabgleich.json')), jetzt) : null,
        monate: monateMitVorschlag, kanteReferenz: KANTE_REFERENZ,
        kaeufe: zeilen.map(({ positionen, orderId, ...z }) => ({ ...z, titel: [...new Set(positionen.map(p => p.titel))].join(', ') })),
        kaeufeKontrolle: preisKontrolleKaeufe(zeilen, { preise, ekAufschlag, gebuehrTarif }),
        sortiment,
      }, benutzer);
    },

    /**
     * Bestell-Ampel auf "Heute" (operations/lib/bestell-ampel.mjs): geschaetzter Deckungsbeitrag je Warenbestellung der
     * letzten `tage` Tage und jeder noch offenen. Dieselbe Rechnung und dieselbe Rollenregel wie die Ansicht "Onlineshop". Nur lesen.
     * probe: jede Bestellung wie am Tag ihres Eingangs - ohne eigenen Beleg, ohne Auftragsstand, Belegpreise nur aus
     * frueheren Bestellungen (npm run -s bestell-ampel -- --probe). probe 'heute': mit dem Wissen von heute, aber ohne
     * den eigenen Beleg und ohne Rechnungen der 45 Tage nach dem Kauf - so gut ist die Ampel fuer die naechste Bestellung.
     * kosten: dazu das Kostenblatt je Bestellung (kostenblatt.mjs), nur fuer Skript und Probe.
     */
    bestellAmpel(benutzer = null, { tage = 45, probe = false, kosten = Boolean(probe) } = {}) {
      if (!darfOnlineshop(benutzer)) return onlineshopFuerRolle(null, benutzer);
      // "Heute" fragt alle 30 Sekunden, gerechnet wird hoechstens alle fuenf Minuten.
      const schluessel = `${tage}|${probe}|${kosten}`;
      if (ampelStand?.schluessel === schluessel && now().getTime() - ampelStand.am < 5 * 60000) return ampelStand.antwort;
      const g = this._gewinnGrundlage();
      if (!g.k.modell) return { verfuegbar: false, hinweis: g.k.hinweis };
      const ab = g.jetzt.getTime() - tage * 86400000;
      // Offene Bestellungen immer, auch aeltere: sie stehen weiter auf "Heute".
      const offen = a => { const o = g.roh.get(a.id); return Boolean(o) && !o.cancelledAt && o.displayFulfillmentStatus !== 'FULFILLED'; };
      const { zeilen } = g.rechne({ nur: a => Date.parse(a.datum) >= ab || offen(a), probe });
      const antwort = { verfuegbar: true, bestellungen: zeilen.map(z => (kosten ? { ...ampelFuer(z), kosten: kostenblatt(z, { annahmen: g.gemeinkosten?.annahmen }), gruende: z.gruende, hinweise: z.hinweise } : ampelFuer(z))) };
      ampelStand = { schluessel, am: now().getTime(), antwort };
      return antwort;
    },

    /** Gemeinsame Grundlage fuer Gewinnansicht und Bestell-Ampel: Quellen lesen, `rechne()` liefert die Zeilen je Kauf. */
    _gewinnGrundlage(musterDaten = null) {
      const dir = privatDirPath || privatDir();
      const k = this._lieferantenKontext(musterDaten);
      if (!k.modell) return { k };
      const roh = new Map((exportOrders(musterDaten ?? readJsonIfExists(path.join(dir, 'bestelluebersicht', 'orders.json'))) || []).map(o => [o?.id, o]));
      const kosten = leseLieferkosten(stammdatenPfad(dir));
      const tarif = kettelTarife(path.join(dir, 'versandkosten', 'tarife.json')).tarif ?? null;
      const absender = k.stammdaten?.absender ?? null;
      const lieferantName = id => k.stammdaten?.lieferanten?.[id]?.name ?? `Lieferant ${id}`;
      // Belegsammlung: der neueste Ordner rentabilitaet-JJJJ-MM-TT mit belege-daten.json.
      let belege = null;
      let gebuehren = {};
      let belegStand = null;
      let werbung = null;
      let gemeinkosten = null;
      const hinweise = [];
      try {
        const ordner = fs.readdirSync(dir).filter(n => /^rentabilitaet-\d{4}-\d{2}-\d{2}$/.test(n) && fs.existsSync(path.join(dir, n, 'belege-daten.json'))).sort().at(-1);
        if (ordner) {
          belegStand = ordner.replace('rentabilitaet-', '');
          belege = JSON.parse(fs.readFileSync(path.join(dir, ordner, 'belege-daten.json'), 'utf8'));
          // Nur Lesen derselben Belegsammlung; fehlt oder klemmt eine Datei, bleibt der Vorschlag dafuer leer.
          werbung = readJsonIfExists(path.join(dir, ordner, 'werbung.json'));
          gemeinkosten = readJsonIfExists(path.join(dir, ordner, 'gemeinkosten.json'));
          try { gebuehren = JSON.parse(fs.readFileSync(path.join(dir, ordner, 'zahlungen.json'), 'utf8')).gebuehr ?? {}; }
          catch (e) { if (e.code !== 'ENOENT') hinweise.push('Zahlungsgebühren der Belegsammlung nicht lesbar, sie werden geschätzt.'); }
        } else hinweise.push('Keine Belegsammlung gefunden: alle Kosten sind geschätzt.');
      } catch (e) {
        if (e.code !== 'ENOENT') hinweise.push('Belegsammlung nicht lesbar: alle Kosten sind geschätzt.');
        belege = null;
      }
      const t = belege?.tarife ?? null;
      const gebuehrTarif = t && Number.isFinite(t.zahlung_prozent_brutto) ? { prozentBrutto: t.zahlung_prozent_brutto, fix: t.zahlung_fix ?? 0 } : null;
      // Kettler: der Satz der Belegsammlung gilt fuer jede Gewinnrechnung (Inhaber 14.12.2026), nicht der aeltere
      // Rechnungssatz aus den Stammdaten.
      if (Number.isFinite(t?.kettler_bis6qm)) kosten.kettler = { bis6qmJeLfm: t.kettler_bis6qm, ab6qmJeLfm: t.kettler_ab6qm ?? t.kettler_bis6qm };
      // Fehlt ein Einkaufspreis in der EK-Liste, hilft der Beleg einer frueheren Bestellung desselben Artikels.
      const ekListe = leseEkListe(dir);
      const ekAufschlag = Object.fromEntries(Object.entries(kosten.lieferanten).map(([id, x]) => [id, x.ekAufschlag ?? 0]));
      // Dazu Rechnungen und AB mit Artikelnummer (ek-rechnungen.mjs) und zuletzt das Kostenfeld der Variante in Shopify.
      const lesen = p => { try { return readJsonGecacht(p); } catch { return null; } };
      const rechnungen = rechnungsZeilen({ belegpreise: lesen(belegpreisePfad(dir)), lieferbelege: lesen(lieferbelegePfad(dir)) });
      let index = new Map();
      try { index = rechnungsIndex(this._lexikonProdukte()); } catch { /* ohne Lexikon keine Zuordnung ueber die Artikelnummer */ }
      const kostenfeld = lesen(path.join(dir, 'lexikon', 'einkaufskosten.json'))?.kosten ?? {};
      const jePosition = new Map();
      for (const o of roh.values()) for (const li of Array.isArray(o?.lineItems) ? o.lineItems : o?.lineItems?.nodes ?? []) {
        const zeile = kostenfeldZeile(kostenfeld[li?.variant?.id]);
        if (zeile) jePosition.set(li.id, zeile);
      }
      const ohneRaummass = Object.fromEntries(Object.entries(kosten.lieferanten).map(([id, x]) => [id, x.ohneRaummass ?? []]));
      const ekMitBelegen = (auftraege, zaehlt = () => true) => ({ ...ekErgaenzen(ekListe, [...ekAusBelegen({ auftraege, kaeufe: belege?.kauefe, ekAufschlag, ohneRaummass, ek: ekListe }), ...ekAusRechnungen({ zeilen: rechnungen.filter(zaehlt), index, ekAufschlag, ohneRaummass })]), jePosition });
      const ek = ekMitBelegen(k.modell.auftraege);
      const jetzt = now();
      // Standardweg: der Vermerk "bearbeitet" ohne Weg zaehlt dann nicht - die Zeile nennt die Annahme.
      const ohneStatus = auftrag => {
        const kopie = { ...k.statusAlle };
        for (const p of auftrag.positionen ?? []) {
          const key = positionKey(auftrag.id, p.lineItemId);
          if (kopie[key] && !UEBER_WERTE.includes(kopie[key].ueber)) kopie[key] = { ...kopie[key], status: null };
        }
        return kopie;
      };
      const rechne = ({ nur = () => true, probe = false } = {}) => {
        const ausgeschlossen = {};
        const zeilen = [];
        for (const auftrag of k.modell.auftraege) {
          if (!nur(auftrag)) continue;
          const o = roh.get(auftrag.id);
          const art = kaufArt(auftrag, o);
          if (art !== 'ware') { ausgeschlossen[art] = (ausgeschlossen[art] || 0) + 1; continue; }
          const tag = Date.parse(auftrag.datum);
          const ekJetzt = !probe ? ek
            : probe === 'heute' ? ekMitBelegen(k.modell.auftraege.filter(a => a.id !== auftrag.id), z => Date.parse(z.datum) < tag || Date.parse(z.datum) > tag + 45 * 86400000)
              : ekMitBelegen(k.modell.auftraege.filter(a => a.datum < auftrag.datum), z => Date.parse(z.datum) < tag);
          const warnungFuer = (a, { standardweg }) => {
            try {
              return bestellWarnung({ auftrag: a, kosten, ek: ekJetzt, tarif, statusAlle: probe ? {} : standardweg ? ohneStatus(a) : k.statusAlle, absender, nahPlz: KETTLER_NAH_PLZ, ladenPlz: absender?.lieferanschrift?.plz || null, jetzt, lieferantName, immer: true });
            } catch { return null; }
          };
          zeilen.push(gewinnJeKauf({ auftrag, roh: o, warnungFuer, beleg: probe ? null : belege?.kauefe?.[auftrag.name] ?? null, belegTarife: t ?? {}, gebuehr: probe ? null : gebuehren[auftrag.name] ?? null, gebuehrTarif }));
        }
        return { zeilen, ausgeschlossen };
      };
      return { k, roh, kosten, ek, ekAufschlag, belege, belegStand, werbung, gemeinkosten, hinweise, tarife: t, gebuehrTarif, jetzt, rechne };
    },

    einkaufKennzahlen() {
      const dir = privatDirPath || privatDir();
      const file = path.join(dir, 'kennzahlen', 'shop-snapshot.json');
      const daten = readJsonIfExists(file);
      if (!daten || !daten.zeitraeume) {
        return {
          verfuegbar: false,
          quelle: file,
          hinweis: 'Noch kein Export der Shop-Kennzahlen vorhanden.',
          befehl: 'npm run kennzahlen:export -- --ziel ' + file,
        };
      }
      return { verfuegbar: true, quelle: file, erstellt: daten.erstellt || null, zeitraeume: daten.zeitraeume, vorwoche: daten.vorwoche || null, topProdukte: daten.topProdukte || [] };
    },

    /**
     * Lexikon: "Kunde nennt den Produktnamen, wir finden das Original beim
     * Lieferanten" - Nachschlagewerk fuer den Kundenkontakt. Liest
     * ausschliesslich die lokale Exportdatei ($TP_PRIVAT_DIR/lexikon/produkte.json,
     * siehe domains/lexikon/ fuer das Format), nie im Repository. Suche und
     * Paginierung laufen serverseitig, damit die potenziell grosse Datei nie
     * komplett an den Browser geht.
     */
    lexikonDruckliste() {
      try { return leseMusterDruckliste({ privatDir: privatDirPath || privatDir() }); }
      catch (e) {
        if (e instanceof MusterDrucklisteFehler) throw new ApiError(e.status, e.message);
        throw e;
      }
    },

    /** Gemeinsame Vormerkung: Etikettdaten kommen immer aus dem privaten Lexikon. */
    async lexikonDrucklisteSetzen(payload = {}, benutzer = null) {
      if (benutzer?.rolle === 'lesen') throw new ApiError(403, 'Rolle „lesen“ darf die Druckliste nicht ändern.');
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new ApiError(400, 'Drucklisten-Aktion fehlt.');
      const actor = benutzer?.name || await currentUser();
      if (!actor) throw new ApiError(403, 'Bitte anmelden – wer die Druckliste ändert, wird festgehalten.');
      const { aktion, vorgangId, eintraege, druckauftragId, entfernenIds } = payload;
      let eintrag;
      if (aktion === 'vormerken') {
        const produkte = this._lexikonMitArchiv();
        const je = new Map(produkte.map(p => [p.handle, p]));
        const produkt = je.get(payload.handle);
        if (!produkt) throw new ApiError(404, 'Produkt nicht im Lexikon gefunden. Bitte neu suchen.');
        const auswahl = etikettenAusLexikon(produkt, je).find(e => e.key === payload.key);
        if (!auswahl) throw new ApiError(409, 'Die Ausführung hat sich geändert. Produkt bitte neu öffnen.');
        if (auswahl.etikett.fehlt.length) throw new ApiError(400, `Etikett unvollständig: ${auswahl.etikett.fehlt.join(', ')}. Bitte Produktdaten prüfen.`);
        eintrag = { id: vorgangId, produktHandle: produkt.handle, produktTitel: produkt.titel, bezeichnung: auswahl.bezeichnung, etikett: auswahl.etikett, anzahl: payload.anzahl };
      } else if (!['reservieren', 'freigeben', 'erledigen', 'entfernen', 'auftrag_entfernen'].includes(aktion)) {
        throw new ApiError(400, 'Unbekannte Drucklisten-Aktion.');
      }
      if (aktion === 'reservieren' && Array.isArray(eintraege)) {
        // Dieselbe UUID-Normalisierung wie die Ablage, damit kein gueltiger Verweis die Quellenpruefung umgeht.
        const gewaehlt = new Set(eintraege.map(e => typeof e?.id === 'string' ? e.id.toLowerCase() : null));
        const plaene = new Map();
        for (const e of this.lexikonDruckliste().eintraege.filter(e => gewaehlt.has(e.id) && e.quelle)) {
          const id = e.quelle.orderId;
          if (!plaene.has(id)) plaene.set(id, this.kundenMusteretiketten(id));
          const plan = plaene.get(id), zeile = plan.zeilen.find(z => z.lineItemId === e.quelle.lineItemId);
          if (plan.gesperrt || !zeile || zeile.anzahl === 0 || zeile.fehlt.length || zeile.vormerkstatus === 'geaendert') {
            throw new ApiError(409, 'Eine zugehörige Musterbestellung ist geändert, versendet oder storniert. Bitte die Bestellung und Druckliste vor dem Druck prüfen.');
          }
        }
      }
      try {
        return aendereMusterDruckliste({ privatDir: privatDirPath || privatDir(), aktion: aktion === 'vormerken' ? 'hinzufuegen' : aktion, vorgangId, eintraege, druckauftragId, entfernenIds, eintrag, actor, now: now() });
      } catch (e) {
        if (e instanceof MusterDrucklisteFehler) throw new ApiError(e.status, e.message);
        throw e;
      }
    },

    /** Aktueller Katalogcheck, ohne Ablage, Druckliste oder Shopify zu veraendern. */
    lexikonEtikettenStatus({ q = '', status = 'pruefen', page = 1 } = {}) {
      const file = path.join(privatDirPath || privatDir(), 'lexikon', 'produkte.json');
      const daten = readJsonGecacht(file);
      if (!daten || !Array.isArray(daten.produkte)) return { verfuegbar: false, fehler: true,
        hinweis: leseFehler(file) || 'Der Lexikonbestand fehlt. Bitte die Produktdaten aktualisieren.' };
      const stand = musterEtikettenStatus(daten);
      const suchtext = String(q || '').trim().toLocaleLowerCase('de');
      const filter = ['alle', 'bereit', 'pruefen', 'datenstand'].includes(status) ? status : 'pruefen';
      const zeilen = stand.zeilen.filter(z => (filter === 'alle' || z.status === filter || (filter === 'pruefen' && z.status === 'datenstand'))
        && (!suchtext || [z.titel, z.handle, ...z.etiketten.map(e => e.bezeichnung)].join(' ').toLocaleLowerCase('de').includes(suchtext)));
      const pageSize = 20, pages = Math.max(1, Math.ceil(zeilen.length / pageSize));
      const seite = Math.min(pages, Math.max(1, Math.floor(Number(page) || 1)));
      return { verfuegbar: true, intern: true, erstellt: stand.erstellt, zaehler: stand.zaehler,
        vollstaendig: stand.vollstaendig, treffer: { count: zeilen.length, page: seite, pages,
          items: zeilen.slice((seite - 1) * pageSize, seite * pageSize) } };
    },

    lexikonListe({ q = '', page = 1, pageSize = 20, ampel = '', ausgelaufen = '' } = {}) {
      const dir = privatDirPath || privatDir();
      const file = path.join(dir, 'lexikon', 'produkte.json');
      const daten = readJsonGecacht(file);
      if (!daten || !Array.isArray(daten.produkte)) {
        const kaputt = leseFehler(file);
        return {
          verfuegbar: false, quelle: file, fehler: Boolean(kaputt),
          hinweis: kaputt || 'Noch keine Lexikon-Daten exportiert.',
          befehl: 'npm run lexikon:export',
        };
      }
      const begriffe = suchbegriffe(q);
      const passendJe = new Map();
      // Ausgelaufenes bei einer Suche hinter den lieferbaren Treffern und gesammelt unter "Ausgelaufen";
      // beim Durchblaettern bleibt die Liste, wie sie war.
      const alle = this._lexikonMitArchiv();
      const altes = alle.filter(p => p.status === 'ARCHIVED' || p.ehemalige?.length);
      const nurAltes = ausgelaufen === '1';
      const treffer = begriffe.length
        ? (nurAltes ? altes : alle).filter(p => {
          const t = lexikonTreffer(p, begriffe);
          if (t.passt) passendJe.set(p, t.varianten);
          return t.passt;
        })
        : nurAltes ? altes : daten.produkte;
      // Bestellampel: Kopfzahlen ueber alle Treffer der Suche, der Filter "Nur rot/gelb" danach -
      // so passen die Zahl am Knopf und die Liste darunter zusammen.
      const ampeln = lexikonAmpeln(daten, dir);
      const zahlen = zaehleAmpeln(treffer.map(prod => ampeln.get(prod)));
      const filter = ['rot', 'gelb'].includes(ampel) ? ampel : '';
      const gezeigt = filter ? treffer.filter(prod => ampeln.get(prod)?.stufe === filter) : treffer;
      const size = Math.min(Math.max(Number(pageSize) || 20, 1), 100);
      const p = Math.max(Number(page) || 1, 1);
      const start = (p - 1) * size;
      // Je Treffer: in wie vielen offenen Bestellungen steckt das Produkt? (Ware und Muster getrennt)
      const offenMap = offeneBestellungenMap(dir);
      const seite = gezeigt.slice(start, start + size).map(prod => {
        const offen = offeneZuProdukt(offenMap, prod);
        const anzahl = liste => new Set(liste.map(o => o.orderId)).size;
        return {
          ...lexikonListenEintrag(prod), ...lexikonSuchHinweis(prod, passendJe.get(prod) || [], begriffe),
          offeneBestellungen: anzahl(offen.filter(o => !o.istMuster)), offeneMuster: anzahl(offen.filter(o => o.istMuster)),
          ampel: ampelKurz(ampeln.get(prod)),
        };
      });
      return {
        verfuegbar: true, quelle: file, erstellt: daten.erstellt || null, anzahl: daten.anzahl ?? daten.produkte.length,
        ampel: { ...zahlen, filter }, ausgelaufen: { anzahl: altes.length, filter: nurAltes },
        treffer: { count: gezeigt.length, page: p, pageSize: size, pages: Math.max(Math.ceil(gezeigt.length / size), 1), items: seite },
      };
    },

    /**
     * Mengenhilfe fuer den Bestellblock: Kundenmenge -> Bestellmenge beim
     * Lieferanten. Nutzt ausschliesslich operations/lib/umrechnung.mjs (keine
     * neuen Rechenregeln) - laesst sich die Bestelleinheit einer Variante
     * nicht sicher zuordnen oder fehlt eine noetige Produktangabe
     * (Rollenbreite, m² pro Paket), kommt ein ehrlicher UNGEKLAERT-Hinweis
     * statt einer geschaetzten Zahl.
     */
    lexikonMengenhilfe({ handle, variantenId, kundenmengeM2, kundenlaengeCm } = {}) {
      const dir = privatDirPath || privatDir();
      const file = path.join(dir, 'lexikon', 'produkte.json');
      const daten = readJsonGecacht(file);
      if (!daten || !Array.isArray(daten.produkte)) {
        const kaputt = leseFehler(file);
        return {
          verfuegbar: false, quelle: file, fehler: Boolean(kaputt),
          hinweis: kaputt || 'Noch keine Lexikon-Daten exportiert.',
          befehl: 'npm run lexikon:export',
        };
      }
      const produkt = daten.produkte.find(p => p.handle === handle);
      if (!produkt) return { verfuegbar: false, hinweis: `Kein Produkt mit Handle "${handle}" im Lexikon.` };
      const variante = (produkt.varianten || []).find(v => v.id === variantenId) || (produkt.varianten || [])[0];
      if (!variante) return { verfuegbar: false, hinweis: 'Keine Variante gefunden.' };
      const einheit = variante.einkauf?.bestelleinheit;
      const flaeche = Number(String(kundenmengeM2 ?? '').replace(',', '.'));
      const laenge = Number(String(kundenlaengeCm ?? '').replace(',', '.'));

      // m²-Ware ohne Paket (Teppich nach Mass direkt vom Hersteller): bestellt
      // wird die Flaeche selbst, auf 0,01 m² aufgerundet.
      if (einheit === 'm2' && !produkt.eigenschaften?.qmProPaket) {
        if (!(flaeche > 0)) return { verfuegbar: true, ergebnis: null, grund: 'Kundenmenge (m²) eingeben' };
        const m2 = Math.ceil(flaeche * 100 - 1e-9) / 100;
        return { verfuegbar: true, ergebnis: { text: `${m2.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²`, m2 } };
      }
      if (einheit === 'paket' || einheit === 'm2') {
        const qm = produkt.eigenschaften?.qmProPaket;
        if (!qm) return { verfuegbar: true, ergebnis: null, grund: 'Bestellmenge ungeklaert - m² pro Paket ist am Produkt nicht hinterlegt' };
        if (!(flaeche > 0)) return { verfuegbar: true, ergebnis: null, grund: 'Kundenmenge (m²) eingeben' };
        try {
          const r = paketware({ bedarfM2: flaeche, qmProPaket: qm });
          return { verfuegbar: true, ergebnis: { text: `${r.pakete} Paket${r.pakete === 1 ? '' : 'e'} (${formatDe(r.qmGesamt)} m² gesamt)`, ...r } };
        } catch (e) { return { verfuegbar: true, ergebnis: null, grund: String(e.message) }; }
      }
      if (einheit === 'rolle' || einheit === 'lfm') {
        // Letzter Weg wie im Einkauf (resolve.mjs): "80 cm breit (je lfm)" im Variantentitel.
        const breiteM = rollenbreiteInMetern(variante.rollenbreiteM ?? produkt.eigenschaften?.rollenbreite ?? ausVariantentitel(variante.titel).variantBreiteCm);
        if (!breiteM && produkt.produktgruppe === 'Teppich nach Maß') {
          return { verfuegbar: true, ergebnis: null, grund: 'Teppich nach Maß: die Rolle ergibt sich aus den Maßen der Bestellung – die Bestellmenge rechnet der Einkauf dort aus.' };
        }
        if (!breiteM) return { verfuegbar: true, ergebnis: null, grund: 'Bestellmenge ungeklaert - Rollenbreite ist am Produkt nicht hinterlegt' };
        if (!(flaeche > 0) && !(laenge > 0)) return { verfuegbar: true, ergebnis: null, grund: 'Kundenmenge (m² oder Länge in cm) eingeben' };
        try {
          const r = rollenware({ flaecheM2: flaeche > 0 ? flaeche : undefined, laengeCm: laenge > 0 ? laenge : undefined, breiteM });
          const rasterHinweis = r.raster === MENGE_UNGEKLAERT ? ' (Lieferantenraster ungeklärt, auf 1 cm genau)' : '';
          return { verfuegbar: true, ergebnis: { text: `${r.text}${rasterHinweis}`, ...r } };
        } catch (e) { return { verfuegbar: true, ergebnis: null, grund: String(e.message) }; }
      }
      if (einheit === 'stueck') {
        if (!(flaeche > 0)) return { verfuegbar: true, ergebnis: null, grund: 'Kundenmenge (Stück) eingeben' };
        try {
          const r = stueckware({ menge: flaeche });
          return { verfuegbar: true, ergebnis: { text: `${r.stueck} Stück`, ...r } };
        } catch (e) { return { verfuegbar: true, ergebnis: null, grund: String(e.message) }; }
      }
      return { verfuegbar: true, ergebnis: null, grund: einheit ? `Bestellmenge ungeklaert - Umrechnung fuer "${einheit}" ist noch nicht hinterlegt` : 'Bestellmenge ungeklaert - Bestelleinheit ist am Produkt nicht hinterlegt' };
    },

    /** Ein einzelnes Lexikon-Produkt fuer die Detailansicht (per Handle). */
    lexikonProdukt(handle) {
      const dir = privatDirPath || privatDir();
      const file = path.join(dir, 'lexikon', 'produkte.json');
      const daten = readJsonGecacht(file);
      if (!daten || !Array.isArray(daten.produkte)) {
        const kaputt = leseFehler(file);
        return {
          verfuegbar: false, quelle: file, fehler: Boolean(kaputt),
          hinweis: kaputt || 'Noch keine Lexikon-Daten exportiert.',
          befehl: 'npm run lexikon:export',
        };
      }
      const produkt = this._lexikonMitArchiv().find(p => p.handle === handle);
      if (!produkt) return { verfuegbar: false, quelle: file, hinweis: `Kein Produkt mit Handle "${handle}" im Lexikon.` };
      // Rueckweg zum Kunden: wer wartet gerade auf genau dieses Produkt? Wer im
      // Kundengespraech nachschlaegt, sieht so sofort, dass da noch etwas offen
      // ist - ohne in die Kundenliste zu wechseln.
      const wartende = this.kundenFaelle?.() ?? { verfuegbar: false };
      const offen = wartende.verfuegbar
        ? (wartende.faelle ?? []).flatMap(k => (k.punkte ?? [])
          .filter(pt => (pt.produkte ?? []).some(pr => pr.handle === handle))
          .map(pt => ({ kunde: k.name, schluessel: k.schluessel, bezug: pt.bezug, schritt: pt.schritt.text, tage: pt.tage })))
        : [];
      // Schnellzugriff zum Lieferanten auch ohne Link: der Bestellweg aus den Stammdaten
      // (Mail, Portal, Telefon) an jeder Variante, die weder Direkt- noch Suchlink hat.
      const stammdaten = leseStammdaten(stammdatenPfad(dir));
      const offeneBestellungen = offeneZuProdukt(offeneBestellungenMap(dir), produkt);
      // Gleiches Produkt beim Hersteller (Inhaber 08.12.2026): nur eindeutige Zuordnungen, bei denen
      // jeder Kennwert zum Hersteller-Datenblatt passt (lib/herstellervergleich.mjs). Quelle ist die
      // Recherche je Produkt in hersteller/vergleiche.json; die alte, grobe Linienzuordnung
      // (zuordnung.json, "gemischt: …") wird nicht mehr gezeigt. Sonst bleibt das Feld null.
      const vergleiche = readJsonGecacht(path.join(dir, 'hersteller', 'vergleiche.json'));
      const hersteller = herstellerVergleich(produkt, vergleiche?.produkte?.[handle]);
      // "Auch bei" (Inhaber 15.12.2026): dieselbe Ware bei einem weiteren Haendler, nur belegte Eintraege.
      const auchBeiDatei = readJsonGecacht(path.join(dir, 'lexikon', 'auch-bei.json'));
      const auchBeiListe = auchBei(auchBeiDatei?.produkte?.[handle]);
      return { verfuegbar: true, quelle: file, produkt: lexikonProduktMitSchnellzugriff(produkt, stammdaten), wartendeKunden: offen, offeneBestellungen, hersteller, auchBei: auchBeiListe, ampel: ampelKurz(lexikonAmpeln(daten, dir).get(produkt)) };
    },

    /**
     * Kunden als eigene Datenart (nicht aus Bestellungen abgeleitet) - liest
     * die von operations/scripts/aktualisieren.mjs (Teil "kunden") bereits
     * aufbereitete Datei. Lesend, nur mit optionaler Textsuche ueber Name/
     * E-Mail/Telefon, damit die potenziell grosse Datei nicht komplett an
     * den Browser geht.
     */
    kundenListe({ q = '' } = {}) {
      const dir = privatDirPath || privatDir();
      const file = path.join(dir, 'kunden', 'kunden.json');
      const daten = readJsonIfExists(file);
      if (!daten || !Array.isArray(daten.kunden)) {
        return { verfuegbar: false, quelle: file, hinweis: 'Noch keine Kundendaten exportiert.', befehl: 'npm run daten:aktualisieren -- --nur kunden' };
      }
      const suchtext = String(q || '').trim().toLowerCase();
      const kunden = suchtext
        ? daten.kunden.filter(k => [k.name, k.email, k.telefon].filter(Boolean).some(f => String(f).toLowerCase().includes(suchtext)))
        : daten.kunden;
      return { verfuegbar: true, quelle: file, erstellt: daten.erstellt || null, anzahl: daten.anzahl ?? daten.kunden.length, kunden };
    },

    // -- Aufgaben & Organisation ------------------------------------------
    // Jede Leseabfrage filtert serverseitig nach Sichtbarkeit: persoenliche
    // Notizen duerfen das Geraet eines anderen Benutzers nie erreichen. Ein
    // Ausblenden allein in der Oberflaeche waere kein Schutz.

    _orgDatei() { return orgDatei(privatDirPath || privatDir()); },

    _orgSichtbar(daten, benutzer) { return daten.eintraege.filter(e => darfSehen(e, benutzer)); },

    /** Team aus dem vorhandenen Benutzersystem - keine fest verdrahtete Namensliste. */
    orgTeam() {
      try {
        return orgLeseBenutzer().filter(b => b.aktiv !== false)
          .map(b => ({ name: b.name, kuerzel: b.kuerzel || b.name, rolle: b.rolle }));
      } catch { return []; }
    },

    /** bereich: meine-aufgaben | meine-notizen | team-aufgaben | team-notizen | archiv */
    orgListe({ bereich = 'meine-aufgaben', ansicht = 'fokus', person = '', gruppe = '', prioritaet = '', q = '', benutzer = null } = {}) {
      let gruppenZaehlung = {};
      const datei = this._orgDatei();
      const daten = orgLies(datei);
      const jetzt = new Date();
      const ich = benutzer?.kuerzel || benutzer?.name || 'inhaber';
      const suchtext = String(q || '').trim().toLowerCase();
      let liste = this._orgSichtbar(daten, benutzer);

      if (bereich === 'meine-aufgaben') {
        // Zugewiesenes plus herrenlose Technik: fuer Website und Shop bin ich
        // zustaendig, auch ohne Namen. Unzugewiesenes Geschaeftliches dagegen
        // steht im Team - sonst sammelt sich bei dem, der es aufgeschrieben
        // hat, Arbeit an, die er gar nicht macht.
        liste = liste.filter(e => e.typ === 'TASK'
          && (istPerson(e.verantwortlich, ich) || (!e.verantwortlich && istTechnisch(e.bereich))));
        if (ansicht && ansicht !== 'alle') liste = liste.filter(e => passtZuAnsicht(e, ansicht, jetzt));
      } else if (bereich === 'meine-notizen') {
        liste = liste.filter(e => e.typ === 'NOTE' && istPerson(e.besitzer, ich) && e.sichtbarkeit === 'PRIVAT');
      } else if (bereich === 'team-aufgaben') {
        // Das Team hat mit Shop und Website nichts zu tun - was dort auftaucht,
        // sucht dort niemand. Standardmaessig zeigt die Liste das, wofuer das
        // Team ueberhaupt hereinschaut: Kunden, Bestellungen, kleine Auftraege.
        liste = liste.filter(e => e.typ === 'TASK' && e.sichtbarkeit !== 'PRIVAT' && !istTechnisch(e.bereich));
        // Ohne Bereich bleibt ein Eintrag sichtbar - sonst verschwindet er
        // genau dort, wo ihn jemand einsortieren muesste.
        if (person === 'unzugewiesen') liste = liste.filter(e => !e.verantwortlich);
        else if (person) liste = liste.filter(e => istPerson(e.verantwortlich, person));
        if (ansicht && ansicht !== 'alle') liste = liste.filter(e => passtZuAnsicht(e, ansicht, jetzt));
      } else if (bereich === 'team-notizen') {
        liste = liste.filter(e => e.typ === 'NOTE' && e.sichtbarkeit !== 'PRIVAT');
      } else if (bereich === 'archiv') {
        liste = liste.filter(e => e.status === 'DONE');
      } else if (bereich === 'alle-aufgaben') {
        // Startseite "Heute": alle sichtbaren Aufgaben, Team wie Technik - die To-do-Ableitung
        // (docs/ai-dashboard/lib/todos.mjs) teilt sie nach `technisch` und Zustaendigkeit auf.
        liste = liste.filter(e => e.typ === 'TASK' && (!ansicht || ansicht === 'alle' || passtZuAnsicht(e, ansicht, jetzt)));
      }

      if (suchtext) {
        liste = liste.filter(e => [e.titel, e.beschreibung, e.bereich, e.verantwortlich,
          ...(e.kommentare ?? []).map(k => k.text)].filter(Boolean)
          .some(f => String(f).toLowerCase().includes(suchtext)));
      }

      if (['meine-aufgaben', 'team-aufgaben'].includes(bereich)) {
        if (prioritaet === 'REST') liste = liste.filter(e => ['NORMAL', 'LOW'].includes(e.prioritaet));
        else if (['URGENT', 'HIGH'].includes(prioritaet)) liste = liste.filter(e => e.prioritaet === prioritaet);
      }

      // Gruppen nach Art der Arbeit (ARBEITSGRUPPEN) - fuer jeden Bereich,
      // nicht nur fuer die Teamliste. Die Zahl an jeder Gruppe zaehlt den Stand
      // NACH allen anderen Filtern, aber VOR der Gruppenwahl: sonst zeigte die
      // gewaehlte Gruppe ihre eigene Zahl und alle anderen eine Null.
      for (const e of liste) gruppenZaehlung[gruppeVon(e)] = (gruppenZaehlung[gruppeVon(e)] || 0) + 1;
      if (gruppe && gruppe !== 'alles') liste = liste.filter(e => gruppeVon(e) === gruppe);

      return {
        verfuegbar: true, quelle: datei, bereiche: daten.bereiche, team: this.orgTeam(), ich,
        anzahl: liste.length,
        gruppen: ARBEITSGRUPPEN.map(([key, label]) => ({ key, label, anzahl: gruppenZaehlung[key] || 0 })),
        eintraege: orgSortiere(liste, jetzt).slice(0, 200)
          .map(e => ({ ...e, dringlichkeit: e.typ === 'TASK' ? dringlichkeitsGruppe(e, jetzt) : null,
            darfAendern: darfAendern(e, benutzer), technisch: istTechnisch(e.bereich) })),
      };
    },

    /**
     * Der Stand als Text fuer ChatGPT. Ohne ihn liefert ChatGPT jedes Mal
     * dieselben Punkte neu - es kann ja nicht wissen, was schon dasteht.
     */
    orgExportText({ benutzer = null } = {}) {
      const daten = orgLies(this._orgDatei());
      const ich = benutzer?.kuerzel || benutzer?.name || 'inhaber';
      const offen = this._orgSichtbar(daten, benutzer)
        .filter(e => e.typ === 'TASK' && e.status !== 'DONE');
      const zeile = (e) => {
        const wer = istPerson(e.verantwortlich, ich) ? 'ich'
          : e.verantwortlich ? e.verantwortlich
          : istTechnisch(e.bereich) ? 'ich' : 'Team';
        const was = String(e.beschreibung || '').replace(/\s+/g, ' ').trim().slice(0, 200);
        return `- [${e.bereich || 'Sonstiges'}] ${e.titel} (${wer}${e.faellig ? `, bis ${e.faellig}` : ''})${was ? ` :: ${was}` : ''}`;
      };
      const meine = offen.filter(e => istPerson(e.verantwortlich, ich) || (!e.verantwortlich && istTechnisch(e.bereich)));
      const rest = offen.filter(e => !meine.includes(e));
      const text = [
        `Stand vom ${new Date().toLocaleDateString('de-DE')} - das steht bereits im Dashboard.`,
        'Leg nichts davon noch einmal an; ergaenze nur, was fehlt, oder sag mir, was sich geaendert hat.',
        '',
        `Meine Aufgaben (${meine.length}):`,
        ...(meine.length ? meine.map(zeile) : ['- (nichts offen)']),
        '',
        `Team (${rest.length}):`,
        ...(rest.length ? rest.map(zeile) : ['- (nichts offen)']),
      ].join('\n');
      return { verfuegbar: true, anzahl: offen.length, text };
    },

    /**
     * Fotos vom fertigen Raum. Sie landen als Eintrag im Aufgabensystem -
     * damit haengen Anhaenge, Verlauf und Freigabe schon dran, statt dass
     * daneben ein zweiter Speicher entsteht, in den keiner schaut.
     */
    fotosNeu({ auftrag = '', boden = '', notiz = '', einwilligung = false, fotos = [] } = {}, { benutzer = null } = {}) {
      let eingang;
      try { eingang = pruefeEingang({ auftrag, boden, einwilligung, fotos }); }
      catch (e) { throw new ApiError(400, e instanceof FotoFehler ? e.message : 'Eingabe unvollständig'); }

      const treffer = eingang.boden ? passendeProdukte(eingang.boden, this._lexikonProdukte()) : [];
      const hinweis = produktHinweis(treffer);
      const text = [
        eingang.boden ? `Verlegter Boden laut Auftragszettel: ${eingang.boden}.` : '',
        hinweis.text,
        String(notiz || '').trim(),
        'Der Kunde hat der Verwendung der Fotos zugestimmt.',
      ].filter(Boolean).map(t => (/[.!?]$/.test(t) ? t : `${t}.`)).join(' ');

      const datei = this._orgDatei();
      const daten = orgLies(datei);
      const eintrag = baueEintrag({
        typ: 'TASK',
        titel: titelFuer(eingang),
        beschreibung: text,
        // "Baustelle" statt "Marketing": Marketing gehoert weder zur Technik
        // noch zur Teamarbeit - solche Eintraege standen in keiner der
        // Standardlisten und waren nur ueber die Fotoseite auffindbar.
        bereich: 'Baustelle',
        status: 'INBOX',
        erfolgskriterium: 'Beitrag ist veröffentlicht oder bewusst verworfen.',
        verknuepft: {
          art: FOTO_ART,
          auftrag: eingang.auftrag || null,
          boden: eingang.boden || null,
          produkt: hinweis.handle,
          produktTitel: hinweis.titel,
          farbe: hinweis.farbe ?? null,
          sicher: hinweis.sicher,
          einwilligung: true,
        },
      }, { benutzer });

      const abgelegt = [];
      try {
        for (const f of fotos) {
          abgelegt.push(speichereAnhang(eintrag, f, { dir: privatDirPath || privatDir(), benutzer }));
        }
      } catch (e) { throw new ApiError(400, e.message); }

      daten.eintraege.push(eintrag);
      orgSchreib(daten, datei);
      return { ok: true, id: eintrag.id, anzahl: abgelegt.length, produkt: hinweis, eintrag };
    },

    /** Was bisher hereingekommen ist - neueste zuerst. */
    fotosListe({ offen = false, benutzer = null } = {}) {
      const daten = orgLies(this._orgDatei());
      let liste = this._orgSichtbar(daten, benutzer).filter(e => e.verknuepft?.art === FOTO_ART);
      if (offen) liste = liste.filter(e => e.status !== 'DONE');
      liste.sort((a, b) => String(b.erstelltAm).localeCompare(String(a.erstelltAm)));
      return {
        verfuegbar: true,
        anzahl: liste.length,
        eintraege: liste.slice(0, 100).map(e => ({
          id: e.id, titel: e.titel, status: e.status, beschreibung: e.beschreibung,
          erstelltAm: e.erstelltAm, wer: e.besitzer, ...e.verknuepft,
          fotos: (e.anhaenge ?? []).map(a => ({ datei: a.datei, name: a.name, typ: a.typ })),
        })),
      };
    },

    /** Produktvorschlaege zu einem Bodennamen - fuer die Eingabe unterwegs. */
    fotosProdukt({ boden = '' } = {}) {
      const treffer = passendeProdukte(boden, this._lexikonProdukte());
      return {
        verfuegbar: true,
        hinweis: produktHinweis(treffer),
        vorschlaege: treffer.map(t => ({ handle: t.produkt.handle, titel: t.produkt.titel })),
      };
    },

    _lexikonProdukte() {
      const file = path.join(privatDirPath || privatDir(), 'lexikon', 'produkte.json');
      const daten = readJsonGecacht(file);
      return Array.isArray(daten?.produkte) ? daten.produkte : [];
    },

    /**
     * Produkte samt Ausgelaufenem (`archiviert` im Export, Status ARCHIVED). Nur fuer Suchen und Zuordnungen:
     * im Laden liegen dazu weiter Muster und alte Bestellungen (Benutzer 2026-11-24). Alles, was "gibt es im
     * Shop" bedeutet (Musterautomatik, Bestellampel, Kauflinks, Vorschlaege), bleibt bei _lexikonProdukte().
     */
    _lexikonMitArchiv() {
      const daten = readJsonGecacht(path.join(privatDirPath || privatDir(), 'lexikon', 'produkte.json'));
      const produkte = Array.isArray(daten?.produkte) ? daten.produkte : [];
      if (!daten?.archiviert?.length && !daten?.entfallen?.length) return produkte;
      if (this._archivCache?.daten !== daten) this._archivCache = { daten, alle: mitEntfallenen([...produkte, ...(daten.archiviert || [])], daten.entfallen || []) };
      return this._archivCache.alle;
    },

    /** Lieferantenangaben je Bestellposition; ein kaputtes Lexikon darf die Kundensuche am Telefon nicht stoppen. */
    _positionSuchtext() {
      try { return positionSuchtext(this._lexikonMitArchiv()); } catch { return null; }
    },

    /**
     * Team verwalten - bisher ging das nur im Terminal, deshalb gab es bis
     * heute keinen einzigen Mitarbeiterzugang. Ohne Zugaenge bleibt jede
     * Rechteregelung wirkungslos: alles laeuft als "Inhaber".
     */
    _benutzerDatei() { return path.join(privatDirPath || privatDir(), 'benutzer.json'); },

    /**
     * Upload-Links der Monteure fuer Baustellenfotos (Ansicht "Social Media").
     *
     * Der Link IST der Zugang. Das Social-Modul speichert davon nur den Hash
     * (upload-zugaenge.json); damit Inhaber und Mitarbeiter ihn spaeter noch
     * kopieren koennen, legt das Control Center den Klartext beim Anlegen in
     * upload-links.json daneben ab - beides nur im Privatordner, Rechte 600.
     * Angezeigt wird ein gemerkter Link nur, solange sein Zugang aktiv ist:
     * wer per `npm run social -- zugang sperren` sperrt, sperrt auch hier.
     */
    _socialDir() { return path.join(privatDirPath || privatDir(), 'social'); },
    _uploadBasis() {
      const dir = this._socialDir();
      const basis = ladeUmgebung(env, { dir, repo: root }).SOCIAL_UPLOAD_BASIS_URL || '';
      return /^https?:\/\/[^\s<>]+$/.test(basis) ? basis.replace(/\/+$/, '') : '';
    },
    _uploadLinksDatei() { return path.join(this._socialDir(), 'upload-links.json'); },
    // Nur eine FEHLENDE Datei ist leer: kaputtes JSON als [] liess den naechsten neuen Link
    // die Datei mit genau einem Eintrag ueberschreiben - alle gemerkten Links waren weg.
    _uploadLinks() {
      const d = this._privatJson(this._uploadLinksDatei(), { links: [] });
      return Array.isArray(d?.links) ? d.links : [];
    },

    socialZugaenge() {
      const dir = this._socialDir();
      const liste = liesZugaenge(path.join(dir, 'upload-zugaenge.json'));
      const basis = this._uploadBasis();
      // Ist die Ablage beschaedigt, bleiben die Zugaenge sichtbar, nur ohne Link zum Kopieren
      // (Schreiben bricht dann ab, siehe _uploadLinks).
      let gemerkt = [];
      try { gemerkt = this._uploadLinks(); } catch { /* nur Anzeige */ }
      // Gueltig = aktiv und nicht abgelaufen (Links gelten 180 Tage, social/lib/eingang.mjs).
      const jetzt = now();
      const gueltig = liste.filter(z => zugangGueltig(z, jetzt));
      const namen = [...new Set(gueltig.map(z => z.name))];
      const zugaenge = namen.map(name => {
        const aktive = gueltig.filter(z => z.name === name);
        // Juengster noch gueltiger gemerkter Link dieses Namens.
        const treffer = gemerkt.filter(l => l.name === name && findeZugang(l.token, aktive, { jetzt }))
          .sort((a, b) => String(b.angelegt).localeCompare(String(a.angelegt)))[0];
        return {
          name,
          seit: aktive.map(z => z.angelegt).sort()[0] || null,
          // Bis wann der laengste noch gueltige Link dieses Namens gilt - danach ist ein neuer faellig.
          bis: aktive.map(ablaufVon).filter(Boolean).sort().at(-1) || null,
          link: treffer && basis ? `${basis}/u/${treffer.token}` : null,
        };
      });
      return { basisVorhanden: Boolean(basis), zugaenge };
    },

    socialLinkNeu({ name = '' } = {}, { benutzer = null } = {}) {
      const sauber = String(name || '').trim().slice(0, 40);
      if (!sauber) throw new ApiError(400, 'Bitte einen Namen eintragen, z. B. „Team“.');
      const basis = this._uploadBasis();
      if (!basis) throw new ApiError(409, 'Die öffentliche Upload-Adresse ist am Mac noch nicht eingetragen.');
      const dir = this._socialDir();
      // Ein weiterer Link fuer denselben Namen sperrt den alten nicht: die
      // Monteure benutzen ihn vielleicht gerade auf der Baustelle.
      const z = zugangAnlegen(sauber, { datei: path.join(dir, 'upload-zugaenge.json'), jetzt: now() });
      const links = this._uploadLinks();
      links.push({ name: z.name, token: z.token, angelegt: now().toISOString() });
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this._uploadLinksDatei(), JSON.stringify({ links }, null, 2), { mode: 0o600 });
      fs.chmodSync(this._uploadLinksDatei(), 0o600);
      merke(benutzer, null, 'Upload-Link angelegt', z.name);
      return { ok: true, ...this.socialZugaenge() };
    },

    /** Dieselbe Sperre wie `npm run social -- zugang sperren "Name"`: alle Links dieses Namens. */
    socialSperren({ name = '' } = {}, { benutzer = null } = {}) {
      const sauber = String(name || '').trim();
      if (!sauber) throw new ApiError(400, 'Welcher Zugang? Der Name fehlt.');
      const dir = this._socialDir();
      // Vor dem Sperren lesen: ist die Ablage beschaedigt, aendert sich gar nichts.
      const links = this._uploadLinks();
      const n = zugangSperren(sauber, { datei: path.join(dir, 'upload-zugaenge.json') });
      if (!n) throw new ApiError(404, `Kein aktiver Zugang „${sauber}“.`);
      // Den gemerkten Klartext gleich mit entfernen - ein gesperrter Link soll nirgends mehr liegen.
      const rest = links.filter(l => l.name.toLowerCase() !== sauber.toLowerCase());
      if (rest.length !== links.length) {
        fs.writeFileSync(this._uploadLinksDatei(), JSON.stringify({ links: rest }, null, 2), { mode: 0o600 });
      }
      merke(benutzer, null, 'Upload-Link gesperrt', sauber);
      return { ok: true, gesperrt: n, ...this.socialZugaenge() };
    },

    teamListe() {
      const liste = orgLeseBenutzer(this._benutzerDatei());
      return {
        verfuegbar: true,
        rollen: ROLLEN,
        eingerichtet: liste.length > 0,
        benutzer: liste.map(b => ({
          name: b.name, kuerzel: b.kuerzel, rolle: b.rolle, aktiv: b.aktiv !== false,
        })),
      };
    },

    /**
     * Anlegen, Rolle aendern, Passwort neu setzen, sperren. Passwoerter werden
     * nur als Hash gespeichert (operations/lib/benutzer.mjs) und nie
     * zurueckgegeben - auch nicht an den Inhaber.
     */
    teamAendern({ was = '', name = '', kuerzel = '', passwort = '', rolle = '' } = {}, { benutzer = null } = {}) {
      // Serverseitig pruefen, nicht nur im Frontend: wer kein Inhaber ist,
      // darf hier nichts - auch nicht ueber einen selbstgebauten Aufruf.
      if (benutzer && benutzer.rolle !== 'inhaber') throw new ApiError(403, 'Nur der Inhaber darf das Team verwalten');
      const datei = this._benutzerDatei();
      const liste = orgLeseBenutzer(datei);
      try {
        let neu;
        if (was === 'anlegen') {
          // Der erste Zugang MUSS der Inhaber sein. Sobald benutzer.json
          // existiert, verlangt jede Seite eine Anmeldung - wer als erstes
          // einen Mitarbeiter anlegt, sperrt sich selbst aus.
          const ersterZugang = liste.length === 0;
          const gewuenscht = ersterZugang ? 'inhaber' : (rolle || 'mitarbeiter');
          if (ersterZugang && rolle && rolle !== 'inhaber') {
            throw new BenutzerFehler('Der erste Zugang muss dein eigener sein (Rolle „Inhaber") – sonst kommst du selbst nicht mehr herein');
          }
          neu = benutzerAnlegen(liste, { name, kuerzel, passwort, rolle: gewuenscht });
        } else if (was === 'passwort') {
          neu = passwortSetzen(liste, kuerzel, passwort);
        } else if (was === 'rolle') {
          validiereRolle(rolle);
          const idx = liste.findIndex(b => String(b.kuerzel).toLowerCase() === String(kuerzel).toLowerCase());
          if (idx < 0) throw new BenutzerFehler(`Benutzer „${kuerzel}" nicht gefunden`);
          // Der letzte aktive Inhaber darf sich nicht selbst entmachten -
          // sonst kann niemand mehr Zugaenge verwalten.
          if (liste[idx].rolle === 'inhaber' && rolle !== 'inhaber'
            && liste.filter(b => b.rolle === 'inhaber' && b.aktiv !== false).length <= 1) {
            throw new BenutzerFehler('Das ist der einzige Inhaber - sonst kann niemand mehr Zugänge verwalten');
          }
          neu = liste.slice();
          neu[idx] = { ...neu[idx], rolle };
        } else if (was === 'sperren' || was === 'entsperren') {
          const ziel = liste.find(b => String(b.kuerzel).toLowerCase() === String(kuerzel).toLowerCase());
          if (ziel?.rolle === 'inhaber' && was === 'sperren'
            && liste.filter(b => b.rolle === 'inhaber' && b.aktiv !== false).length <= 1) {
            throw new BenutzerFehler('Das ist der einzige Inhaber - er lässt sich nicht sperren');
          }
          neu = benutzerDeaktivieren(liste, kuerzel, was === 'entsperren');
        } else {
          throw new BenutzerFehler('Unbekannte Aktion');
        }
        schreibeBenutzer(neu, datei);
        merke(benutzer, benutzer?.kuerzel || 'inhaber', 'Team', `${was}: ${kuerzel || name}`);
        // Sperre, Rollenwechsel und neues Passwort gelten sofort - die
        // laufenden Sitzungen dieses Zugangs verlieren damit ihre Wirkung.
        if (['sperren', 'rolle', 'passwort'].includes(was) && typeof sitzungenVerwerfen === 'function') {
          try { sitzungenVerwerfen(kuerzel); } catch { /* Abmelden darf die Aenderung nicht verhindern */ }
        }
        return { ok: true, ersterZugang: liste.length === 0, ...this.teamListe() };
      } catch (e) {
        if (e instanceof BenutzerFehler) throw new ApiError(400, e.message);
        throw e;
      }
    },

    /**
     * Eigenes Passwort aendern. Bisher konnte das nur der Inhaber - fuer
     * andere. Wer sein Passwort fuer sich behalten will (oder es jemandem
     * genannt hat), musste darum bitten.
     * `sitzung`: die Sitzung, aus der geaendert wird - sie bleibt angemeldet,
     * alle anderen Geraete dieses Zugangs werden abgemeldet.
     */
    eigenesPasswort({ alt = '', neu = '' } = {}, { benutzer = null, sitzung = null } = {}) {
      if (!benutzer?.kuerzel) throw new ApiError(400, 'Dafür musst du angemeldet sein');
      const datei = this._benutzerDatei();
      const liste = orgLeseBenutzer(datei);
      const ich = liste.find(b => String(b.kuerzel).toLowerCase() === String(benutzer.kuerzel).toLowerCase());
      if (!ich) throw new ApiError(404, 'Zugang nicht gefunden');
      // Das alte Passwort wird verlangt, damit ein offener Rechner nicht
      // reicht, um jemanden auszusperren.
      if (!pruefePasswort(alt, ich.passwortHash)) throw new ApiError(403, 'Das bisherige Passwort stimmt nicht');
      try {
        schreibeBenutzer(passwortSetzen(liste, ich.kuerzel, neu), datei);
      } catch (e) {
        if (e instanceof BenutzerFehler) throw new ApiError(400, e.message);
        throw e;
      }
      // Wer sein Passwort aendert, weil es ein anderer kennt, will auch dessen Sitzung beenden -
      // die Sitzung loest den Benutzer nur ueber das Kuerzel auf, nicht ueber das Passwort.
      if (typeof sitzungenVerwerfen === 'function') {
        try { sitzungenVerwerfen(ich.kuerzel, { ausser: sitzung }); } catch { /* Abmelden darf die Aenderung nicht verhindern */ }
      }
      merke(benutzer, benutzer.kuerzel, 'Team', 'eigenes Passwort geändert');
      return { ok: true };
    },

    orgKennzahlen({ benutzer = null } = {}) {
      const daten = orgLies(this._orgDatei());
      const jetzt = new Date();
      const ich = benutzer?.kuerzel || benutzer?.name || 'inhaber';
      const sichtbar = this._orgSichtbar(daten, benutzer).filter(e => e.typ === 'TASK');
      const meine = sichtbar.filter(e => istPerson(e.verantwortlich, ich)
        || (!e.verantwortlich && istTechnisch(e.bereich)));
      // Die Team-Kennzahl zaehlt alles, was im Team-Reiter steht - nur
      // Technisches nicht, dafuer ist das Team nicht zustaendig.
      const teamArbeit = sichtbar.filter(e => !istTechnisch(e.bereich) && e.sichtbarkeit !== 'PRIVAT');
      const zaehl = (l) => ({
        offen: l.filter(e => e.status !== 'DONE').length,
        heute: l.filter(e => e.status !== 'DONE' && tageBis(e.faellig, jetzt) === 0).length,
        dringend: l.filter(e => e.status !== 'DONE' && e.prioritaet === 'URGENT').length,
        warten: l.filter(e => e.status === 'WAITING').length,
        pruefung: l.filter(e => e.status === 'REVIEW').length,
        ueberfaellig: l.filter(e => istUeberfaellig(e, jetzt)).length,
      });
      return {
        verfuegbar: true, meine: zaehl(meine),
        team: zaehl(teamArbeit),
        naechste: orgSortiere(meine.filter(e => passtZuAnsicht(e, 'fokus', jetzt)), jetzt).slice(0, 5),
      };
    },

    /**
     * Was zu diesem Kunden notiert wurde. Die Verknuepfung entsteht beim
     * Anlegen aus der Kundenakte heraus - ohne diese Liste sieht man in der
     * Akte nicht, was beim letzten Anruf besprochen wurde.
     */
    orgZuKunde({ key = '', benutzer = null } = {}) {
      const gesucht = String(key || '').trim();
      if (!gesucht) return { verfuegbar: true, anzahl: 0, eintraege: [] };
      const daten = orgLies(this._orgDatei());
      // Bei gleichem Zeitstempel (zwei Notizen in derselben Sekunde) entscheidet
      // die Reihenfolge in der Datei - sonst steht die aeltere oben.
      const liste = this._orgSichtbar(daten, benutzer)
        .map((e, i) => ({ e, i }))
        .filter(({ e }) => e.verknuepft?.art === 'kunde' && String(e.verknuepft.id || '') === gesucht)
        .sort((a, b) => String(b.e.erstelltAm).localeCompare(String(a.e.erstelltAm)) || (b.i - a.i))
        .map(({ e }) => e);
      return {
        verfuegbar: true,
        anzahl: liste.length,
        eintraege: liste.slice(0, 50).map(e => ({
          id: e.id, typ: e.typ, titel: e.titel, beschreibung: e.beschreibung, status: e.status,
          verantwortlich: e.verantwortlich, faellig: e.faellig, erstelltAm: e.erstelltAm,
          kommentare: (e.kommentare ?? []).length,
        })),
      };
    },

    /** Vorschlag zu einer Eingabe - ohne zu speichern, samt moeglicher Doppelgaenger. */
    orgAnalyse({ text = '', benutzer = null } = {}) {
      const daten = orgLies(this._orgDatei());
      const vorschlag = orgAnalysiere(text, { mitarbeiter: this.orgTeam(), bereiche: daten.bereiche, benutzer });
      const doppelt = findeDoppelgaenger(text, this._orgSichtbar(daten, benutzer))
        .map(d => ({ id: d.eintrag.id, titel: d.eintrag.titel, status: d.eintrag.status, wert: Math.round(d.wert * 100) }));
      return { verfuegbar: true, vorschlag, doppelgaenger: doppelt };
    },

    /**
     * Liste einfuegen: eine Zeile je Aufgabe. So kommen Sammlungen aus
     * ChatGPT, aus einer Mail oder vom Zettel herein. Erst Vorschau
     * (`speichern: false`), dann Anlegen - jede Zeile mit Duplikatpruefung.
     */
    orgListeEinfuegen({ text = '', speichern = false, zeilen = null } = {}, { benutzer = null } = {}) {
      const datei = this._orgDatei();
      const daten = orgLies(datei);
      const sichtbar = this._orgSichtbar(daten, benutzer);

      if (!speichern) {
        const vorschlaege = orgAusListe(text, { mitarbeiter: this.orgTeam(), bereiche: daten.bereiche, benutzer });
        return {
          verfuegbar: true,
          anzahl: vorschlaege.length,
          vorschlaege: vorschlaege.map(v => ({
            ...v,
            doppelgaenger: findeDoppelgaenger(v.titel, sichtbar)
              .map(d => ({ id: d.eintrag.id, titel: d.eintrag.titel, status: d.eintrag.status, wert: Math.round(d.wert * 100) })),
          })),
        };
      }

      const anzulegen = Array.isArray(zeilen) ? zeilen : [];
      const ergebnisse = anzulegen.map(roh => mitEingabepruefung(() => nimmAuf(daten, roh, { benutzer })));
      const angelegt = ergebnisse.filter(r => !r.wiederholt).length;
      if (angelegt) orgSchreib(daten, datei);
      return { ok: true, angelegt, bereits: ergebnisse.length - angelegt, eintraege: ergebnisse.map(r => r.eintrag) };
    },

    orgNeu(roh = {}, { benutzer = null } = {}) {
      const datei = this._orgDatei();
      const daten = orgLies(datei);
      const { eintrag, wiederholt } = mitEingabepruefung(() => nimmAuf(daten, roh, { benutzer }));
      if (wiederholt) return { ok: true, eintrag, wiederholt: true };
      orgSchreib(daten, datei);
      return { ok: true, eintrag };
    },

    orgAendern({ id, felder = {} } = {}, { benutzer = null } = {}) {
      const datei = this._orgDatei();
      const daten = orgLies(datei);
      const eintrag = findeEintrag(daten, id);
      if (!eintrag) throw new ApiError(404, 'Eintrag nicht gefunden');
      if (!darfSehen(eintrag, benutzer) || !darfAendern(eintrag, benutzer)) throw new ApiError(403, 'Keine Berechtigung für diesen Eintrag');
      // Sichtbarkeit ist die einzige Angabe, die darueber entscheidet, WER den
      // Eintrag noch sehen darf. Ein Mitarbeiter darf jede unzugewiesene
      // Team-Aufgabe aendern - stellte er sie auf PRIVAT, verschwand sie damit
      // auch fuer den Inhaber, denn darfSehen kennt fuer PRIVAT keine Ausnahme.
      // Wer die Sichtbarkeit aendern will, muss Inhaber sein.
      if ('sichtbarkeit' in felder && felder.sichtbarkeit !== eintrag.sichtbarkeit
        && benutzer && benutzer.rolle !== 'inhaber') {
        throw new ApiError(403, 'Nur der Inhaber darf die Sichtbarkeit ändern');
      }
      // Wiederholung wird als eigenes Objekt gefuehrt, deshalb hier gesetzt.
      if ('wiederholungRegel' in felder) {
        const regel = felder.wiederholungRegel || null;
        eintrag.wiederholung = regel ? { regel, naechsteFaelligkeit: null, zuletztErzeugt: null } : null;
        eintrag.verlauf.push({ zeit: new Date().toISOString(), wer: benutzer?.kuerzel || benutzer?.name || 'inhaber', was: regel ? `Wiederholung auf ${regel} gesetzt` : 'Wiederholung entfernt' });
        delete felder.wiederholungRegel;
      }
      mitEingabepruefung(() => orgAendere(eintrag, felder, { benutzer }));
      orgSchreib(daten, datei);
      return { ok: true, eintrag };
    },

    orgKommentar({ id, text = '' } = {}, { benutzer = null } = {}) {
      const datei = this._orgDatei();
      const daten = orgLies(datei);
      const eintrag = findeEintrag(daten, id);
      if (!eintrag) throw new ApiError(404, 'Eintrag nicht gefunden');
      if (!darfSehen(eintrag, benutzer)) throw new ApiError(403, 'Keine Berechtigung für diesen Eintrag');
      mitEingabepruefung(() => orgKommentiere(eintrag, text, { benutzer }));
      orgSchreib(daten, datei);
      return { ok: true, eintrag };
    },

    /**
     * Prüflauf anstoßen (Knopf im Dashboard; der tägliche Dienst ist seit
     * 25.12.2026 abgeschaltet). Erledigt wird nur, was gemessen wurde.
     */
    /**
     * Der Aufgabenwaechter laeuft ueber alle Eintraege - auch ueber private des
     * Inhabers -, gibt deren Titel zurueck und setzt ihren Status. Das ist
     * Inhabersache. Die Sperre steht zusaetzlich zu NUR_INHABER im Server,
     * damit sie auch gilt, wenn diese API einmal von anderswoher benutzt wird.
     */
    async orgPruefen({ id = null } = {}, { benutzer = null } = {}) {
      if (benutzer && benutzer.rolle !== 'inhaber') throw new ApiError(403, 'Nur der Inhaber darf die Aufgabenprüfung starten');
      const { laufe } = await import('../operations/scripts/aufgaben-pruefen.mjs');
      const ergebnis = await laufe({ datei: this._orgDatei(), id });
      return { ok: true, ...ergebnis };
    },

    /** Anhang hochladen (Base64 im Rumpf - kein Multipart noetig). */
    orgAnhang({ id, name, typ, daten } = {}, { benutzer = null } = {}) {
      const datei = this._orgDatei();
      const gespeichert = orgLies(datei);
      const eintrag = findeEintrag(gespeichert, id);
      if (!eintrag) throw new ApiError(404, 'Eintrag nicht gefunden');
      if (!darfSehen(eintrag, benutzer) || !darfAendern(eintrag, benutzer)) throw new ApiError(403, 'Keine Berechtigung für diesen Eintrag');
      let anhang;
      try {
        anhang = speichereAnhang(eintrag, { name, typ, daten }, { dir: privatDirPath || privatDir(), benutzer });
      } catch (e) { throw new ApiError(400, e.message); }
      orgSchreib(gespeichert, datei);
      return { ok: true, anhang, eintrag };
    },

    /** Anhang ausliefern - nur wer den Eintrag sehen darf. */
    orgAnhangLesen({ id = '', datei = '', benutzer = null } = {}) {
      const daten = orgLies(this._orgDatei());
      const eintrag = findeEintrag(daten, id);
      if (!eintrag || !darfSehen(eintrag, benutzer)) throw new ApiError(404, 'Nicht gefunden');
      const anhang = (eintrag.anhaenge ?? []).find(a => a.datei === datei);
      if (!anhang) throw new ApiError(404, 'Anhang nicht gefunden');
      const pfad = mitEingabepruefung(() => anhangPfad(id, datei, privatDirPath || privatDir()));
      return { pfad, typ: anhang.typ, name: anhang.name };
    },

    orgEintrag({ id = '', benutzer = null } = {}) {
      const daten = orgLies(this._orgDatei());
      const eintrag = findeEintrag(daten, id);
      if (!eintrag || !darfSehen(eintrag, benutzer)) return { verfuegbar: false, hinweis: 'Eintrag nicht gefunden oder nicht freigegeben.' };
      return { verfuegbar: true, eintrag, darfAendern: darfAendern(eintrag, benutzer) };
    },

    /**
     * Claude-Verbrauch der letzten 7 Tage (operations/scripts/claude-verbrauch.mjs,
     * #671): Sitzungen, Langsitzungen, Tokens je Modell, Klasse und Aufgabe - nur
     * Zahlen und Titel aus den lokalen Sitzungsprotokollen. Ist die Datei aelter
     * als 30 Minuten, wird sie im Hintergrund neu gerechnet; die Antwort kommt
     * sofort mit dem vorhandenen Stand und `wirdErneuert`.
     */
    verbrauchClaude() {
      const dir = privatDirPath || privatDir();
      const file = path.join(dir, 'verbrauch', 'claude.json');
      const daten = readJsonIfExists(file);
      const stand = daten?.erzeugtAm ? Date.parse(daten.erzeugtAm) : NaN;
      const veraltet = !Number.isFinite(stand) || now().getTime() - stand > 30 * 60_000;
      const wirdErneuert = veraltet ? verbrauchErneuern(dir) : false;
      if (!daten || daten.schema !== 1 || !daten.erzeugtAm) {
        return { verfuegbar: false, wirdErneuert, befehl: 'npm run verbrauch:sammeln', fehler: leseFehler(file) };
      }
      return { verfuegbar: true, wirdErneuert, ...daten };
    },

    /**
     * Karte "WhatsApp-Dolmetscher" (Insights, nur Inhaber, nur lesend): laeuft der Dienst, die letzten Vorgaenge
     * aus dem Protokoll und der Stand der beiden Meta-Vorlagen. Das Protokoll liest nur das Dateiende; der
     * Vorlagenstatus wird 10 Minuten zwischengespeichert und fehlt bei Fehlern einfach (das Token bleibt im Server).
     */
    async dolmetscherStand() {
      const dir = privatDirPath || privatDir();
      const datei = path.join(dir, 'whatsapp', 'dolmetscher-protokoll.jsonl');
      let dienst;
      try {
        const lesen = dolmetscherDienst || (() => parseLaunchctl(execFileSync('launchctl', ['list'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 })).get(DOLMETSCHER_LABEL) || null);
        dienst = dienstZustand(lesen(), true);
      } catch { dienst = dienstZustand(null, false); }
      let protokoll = { vorgaenge: [], unlesbar: 0, gesamt: 0 };
      let vorhanden = false;
      let fehler = null;
      try {
        const st = fs.statSync(datei);
        vorhanden = true;
        const ENDE = 256 * 1024;
        const fd = fs.openSync(datei, 'r');
        try {
          const laenge = Math.min(st.size, ENDE);
          const puffer = Buffer.alloc(laenge);
          fs.readSync(fd, puffer, 0, laenge, st.size - laenge);
          let text = puffer.toString('utf8');
          if (st.size > ENDE) text = text.slice(text.indexOf('\n') + 1); // angeschnittene erste Zeile weg
          protokoll = vorgaengeAus(text);
        } finally { fs.closeSync(fd); }
      } catch (e) {
        if (e?.code !== 'ENOENT') { fehler = 'Das Protokoll ist nicht lesbar.'; logFehler('dolmetscher', `${datei}: ${String(e?.message || e).slice(0, 200)}`); }
      }
      let vorlagen = null;
      try {
        const jetzt = now().getTime();
        if (!vorlagenZwischen || jetzt - vorlagenZwischen.zeit > vorlagenZwischen.dauer) {
          let roh = null;
          try {
            if (vorlagenStatusLesen) roh = await vorlagenStatusLesen();
            else { const zugang = leseWhatsappZugang(dir); if (zugang) roh = await whatsappVorlagenStatus({ zugang }); }
          } catch (e) { logFehler('dolmetscher', `Vorlagenstatus: ${String(e?.message || e).slice(0, 200)}`); }
          // Gelungene Abfragen 10 Minuten, Fehlschlaege 1 Minute merken - Meta nicht bei jedem Seitenaufruf fragen.
          vorlagenZwischen = { zeit: jetzt, dauer: roh ? 10 * 60_000 : 60_000, roh };
        }
        const roh = vorlagenZwischen.roh;
        if (roh) {
          vorlagen = [[VORLAGE_AUFTRAG, 'Auftrag an den Abholer'], [VORLAGE_ANTWORT, 'Antwort an den Verkäufer']]
            .map(([name, titel]) => ({ name, titel, ...vorlageKlartext(roh[name]) }));
        }
      } catch { vorlagen = null; }
      return { verfuegbar: vorhanden && !fehler, dienst, ...protokoll, vorlagen, fehler };
    },

    /**
     * Dolmetscher-Verlauf und Absenderliste fuer die Kollegen (Mitarbeiter und Inhaber; "lesen" darf ansehen).
     * Der Inhaber sieht zusaetzlich die Fehlertexte im Klartext. Quelle: Postausgang (nur Dashboard schreibt) und Protokoll
     * des Dienstes (nur der Dienst schreibt), verbunden ueber die ID.
     */
    dolmetscherVerlauf({ benutzer = null } = {}) {
      return this._dolmetscherLage(benutzer);
    },

    /** Gemeinsame Sicht fuer Verlauf und Senden: Absender, Dienstzustand, Postausgang und Protokoll. */
    _dolmetscherLage(benutzer, { jetzt = now().getTime() } = {}) {
      const dir = privatDirPath || privatDir();
      const inhaber = !benutzer || benutzer.rolle === 'inhaber';
      let absender = null; let absenderFehler = null;
      try { absender = leseAbsender(path.join(dir, 'lieferanten', 'stammdaten.json')); } catch (e) {
        if (!(e instanceof PostausgangFehler)) throw e;
        absenderFehler = e.message;
      }
      let dienst;
      try {
        const lesen = dolmetscherDienst || (() => parseLaunchctl(execFileSync('launchctl', ['list'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 })).get(DOLMETSCHER_LABEL) || null);
        dienst = dienstZustand(lesen(), true);
      } catch { dienst = dienstZustand(null, false); }
      let ausgang;
      try { ausgang = leseAusgang(postausgangPfad(dir)); } catch (e) {
        if (e instanceof PostausgangFehler) { logFehler('dolmetscher', 'Postausgang nicht lesbar'); throw new ApiError(e.status, e.message); }
        throw e;
      }
      let protokollText = '';
      const datei = path.join(dir, 'whatsapp', 'dolmetscher-protokoll.jsonl');
      try {
        const st = fs.statSync(datei);
        const ENDE = 256 * 1024;
        const fd = fs.openSync(datei, 'r');
        try {
          const laenge = Math.min(st.size, ENDE);
          const puffer = Buffer.alloc(laenge);
          fs.readSync(fd, puffer, 0, laenge, st.size - laenge);
          protokollText = puffer.toString('utf8');
          if (st.size > ENDE) protokollText = protokollText.slice(protokollText.indexOf('\n') + 1);
        } finally { fs.closeSync(fd); }
      } catch (e) {
        if (e?.code !== 'ENOENT') { logFehler('dolmetscher', `${datei}: ${String(e?.message || e).slice(0, 200)}`); throw new ApiError(500, 'Das Protokoll des Dolmetschers ist nicht lesbar. Der Inhaber muss das ansehen.'); }
      }
      const verlauf = verlaufAus(ausgang.eintraege, protokollText, { jetzt, inhaber, rufname: absender?.rufname || 'den Abholer', anzahl: VERLAUF_ANZAHL });
      return {
        verfuegbar: Boolean(absender),
        hinweis: absenderFehler,
        rufname: absender?.rufname || null,
        absender: absender?.namen || [],
        test: Boolean(absender?.test),
        maxZeichen: DOLMETSCHER_MAX_ZEICHEN,
        // Laeuft der Dienst nicht, kommen Nachrichten nicht an: das sehen alle (ohne Fehlercodes). "unbekannt" ist kein Alarm.
        dienst: { zustand: dienst.zustand, text: inhaber ? dienst.text : null },
        eintraege: verlauf.eintraege,
        wartend: verlauf.wartend,
        unlesbar: inhaber ? ausgang.unlesbar : 0,
      };
    },

    /**
     * Nachricht eines Kollegen an den Abholer: pruefen und in den Postausgang legen. Verschickt wird sie vom
     * Dolmetscher-Dienst (nie von hier). Dieselbe ID zweimal (Doppelklick, Wiederholung) legt nichts doppelt an.
     * Lehnt ab, wenn der Dienst nicht laeuft oder schon mehrere Nachrichten unabgeholt warten - sonst ginge sie
     * erst spaeter oder gar nicht raus, und das merkt der Absender nicht.
     */
    dolmetscherSenden(payload = {}, { benutzer = null } = {}) {
      const lage = this._dolmetscherLage(benutzer);
      if (!lage.verfuegbar) throw new ApiError(503, lage.hinweis || 'Der Dolmetscher ist nicht eingerichtet.');
      let eingabe;
      try { eingabe = pruefeEingabe(payload, lage.absender); } catch (e) {
        if (e instanceof PostausgangFehler) throw new ApiError(e.status, e.message);
        throw e;
      }
      const dir = privatDirPath || privatDir();
      const datei = postausgangPfad(dir);
      let schon;
      try { schon = leseAusgang(datei).eintraege.find(p => p.id === eingabe.id); } catch (e) {
        if (e instanceof PostausgangFehler) throw new ApiError(e.status, e.message);
        throw e;
      }
      if (schon) return { ok: true, doppelt: true, id: schon.id };
      if (['nicht-geladen', 'gestoppt'].includes(lage.dienst.zustand)) {
        throw new ApiError(503, `Der Dolmetscher läuft gerade nicht – die Nachricht wurde NICHT gesendet. Bitte ${lage.rufname} direkt anrufen und dem Inhaber Bescheid sagen.`);
      }
      if (lage.wartend >= DOLMETSCHER_MAX_WARTEND) {
        throw new ApiError(429, 'Die letzten Nachrichten sind noch nicht beim Dolmetscher angekommen. Bitte kurz warten – oder den Abholer direkt anrufen.');
      }
      const jetzt = now();
      haengeAn(datei, { id: eingabe.id, zeit: jetzt.toISOString(), von: eingabe.von, text: eingabe.text, benutzer: anzeigename(benutzer, null) }, jetzt.getTime());
      merke(benutzer, null, 'Dolmetscher', `Nachricht von ${eingabe.von} an den Abholer`);
      return { ok: true, id: eingabe.id };
    },

    /**
     * Ansicht "Google-Suche" (#/seo): Ergebnis von npm run seo:monitor aus dem Privatordner, dazu das Alter
     * der Daten und die laufenden Ruhezeiten von heute. Nur lesen, kein Abruf, keine KI. Die Zahlen gibt es
     * nur hier im lokalen Dienst, nie in docs/ (GitHub Pages).
     */
    seoMonitor() {
      const privat = privatDirPath || privatDir();
      const heute = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
      const datei = path.join(privat, 'seo-monitor', 'auswertung.json');
      const d = readJsonGecacht(datei);
      if (!d && leseFehler(datei)) throw new ApiError(500, `Auswertung der Google-Suche: ${leseFehler(datei)}`);
      const ruheDatei = path.join(privat, 'seo-monitor', 'ruhezeiten.json');
      const ruhe = readJsonIfExists(ruheDatei);
      return {
        ...(d ?? {}), verfuegbar: Boolean(d), alter: datenalter(d?.stand?.bis, heute),
        ruhezeiten: { ...ruhezeitenAktiv(ruhe, heute), fehler: leseFehler(ruheDatei) },
        abrufBereit: fs.existsSync(path.join(privat, 'seo-monitor', 'zugang.json')),
      };
    },

    /**
     * Ergebnis der Shop-Wache (operations/scripts/shopwache.mjs). Zeigt, ob
     * der oeffentliche Shop laeuft - das sieht man den Admin-Daten nicht an.
     */
    async shopwacheStatus() {
      const dir = privatDirPath || privatDir();
      const file = path.join(dir, 'shopwache', 'status.json');
      const daten = readJsonIfExists(file);
      // Tailscale gehoert nicht zum Shop, aber zur selben Frage "laeuft von aussen
      // alles?" - und der Inhaber sieht diese Antwort als To-do auf "Heute".
      const ts = await tailscaleZustand();
      // Produktdaten-Pruefung (stuendlich im Datenstand-Dienst), dieselbe To-do-Quelle.
      const pp = readJsonIfExists(path.join(dir, 'produktpruefung', 'status.json'));
      const produktpruefung = pp?.geprueftAm ? { geprueftAm: pp.geprueftAm, befunde: pp.befunde || [] } : null;
      // Adresspruefung beim Bestelleingang (operations/lib/adresspruefung.mjs): offene Faelle als rote To-dos.
      let adresspruefung = { faelle: [] };
      try { adresspruefung = { faelle: adresspruefungOffen(leseAdresspruefung(adresspruefungPfad(dir))).map(f => ({ ...f, befunde: (f.befunde || []).map(b => ({ ...b, titel: ADRESS_ARTEN[b.art] || b.art })) })) }; } catch { /* beschaedigte Ablage: der Takt meldet sie */ }
      // Woechentliche Auslauf-Pruefung (operations/scripts/auslauf-pruefen.mjs) faehrt mit:
      // dieselbe Frage "stimmt, was der Shop zeigt?", dieselbe To-do-Quelle auf "Heute".
      const aus = readJsonIfExists(path.join(dir, 'auslauf', 'status.json'));
      const offen = aus?.geprueftAm ? auslaufOffen(aus.befunde || [], readJsonGecacht(path.join(dir, 'lexikon', 'produkte.json'))) : null;
      const auslauf = aus?.geprueftAm
        ? {
          geprueftAm: aus.geprueftAm, befunde: offen.befunde, archiviert: offen.archiviert, ausfaelle: aus.ausfaelle || [],
          // Ampel wie operations/lib/auslauf.mjs, aber nur aus den noch offenen Befunden.
          ampel: !offen.archiviert ? aus.ampel
            : offen.befunde.some(b => b.ergebnis === 'fehlt') ? 'rot' : offen.befunde.length || aus.ausfaelle?.length ? 'gelb' : 'gruen',
          neuheiten: aus.neuheiten ? { neu: aus.neuheiten.neu || [], ausfall: aus.neuheiten.ausfall || null } : null,
        }
        : null;
      // Monatslauf Google-Bewertung (scripts/google-bewertung.mjs), dieselbe To-do-Quelle.
      const gb = readJsonIfExists(path.join(dir, 'google-bewertung', 'status.json'));
      const googleBewertung = gb?.geprueftAm
        ? { geprueftAm: gb.geprueftAm, ampel: gb.ampel, meldung: gb.meldung || '', letzterErfolg: gb.letzterErfolg || null }
        : null;
      // Google-Bewertungen beantworten (operations/scripts/google-antworten.mjs): Entwuerfe, fehlender Zugang, Fehler.
      const ga = readJsonIfExists(path.join(dir, 'google-antworten', 'status.json'));
      const googleAntworten = ga?.geprueftAm
        ? {
          geprueftAm: ga.geprueftAm, zustand: ga.zustand, meldung: ga.meldung || '', letzterErfolg: ga.letzterErfolg || null,
          entwuerfe: (ga.entwuerfe || []).map(e => ({ id: e.id, sterne: e.sterne, auszug: e.auszug, entwurf: e.entwurf, grund: e.grund })),
        }
        : null;
      // Taegliche Google-Ads-Beobachtung (npm run ads:status, w-515): Messung gestoert, Kampagnen ohne Kauf.
      const ads = readJsonIfExists(path.join(dir, 'ads-beobachtung', 'status.json'));
      const werbung = ads?.geprueftAm
        ? { geprueftAm: ads.geprueftAm, datenBis: ads.datenBis || null, messung: ads.messung || null, ohneKauf: ads.ohneKauf || [] }
        : null;
      // Routinen als Mac-Dienst (operations/lib/routinen.mjs): Stand je Routine, gestoerte werden ein rotes To-do.
      // Eingerichtet = Plist unter ~/Library/LaunchAgents; Tests geben einen eigenen Ordner mit.
      const routinen = routinenStand(dir, { jetzt: now(), ...(launchAgentsDir ? { agentsDir: launchAgentsDir } : {}) });
      // Betriebsdaten-Sicherung (operations/scripts/sicherung.mjs): verpasst oder gescheitert wird ein To-do.
      const sicherung = sicherungsstand(path.join(dir, 'sicherungsstand.json'), now());
      const sicherungAusserHaus = ausserHausStand(path.join(dir, 'sicherung-ausser-haus.json'), now());
      // Warenkorb-Test am Handy (operations/scripts/warenkorbwache.mjs, taeglich): dieselbe To-do-Quelle.
      const wk = readJsonIfExists(path.join(dir, 'shopwache', 'warenkorb.json'));
      const warenkorb = wk?.geprueftAm
        ? { geprueftAm: wk.geprueftAm, ergebnis: wk.ergebnis, alarm: Boolean(wk.alarm), hinweis: Boolean(wk.hinweis), versuche: wk.versuche || 1, letzterOk: wk.letzterOk || null,
          wege: (wk.wege || []).map(w => ({ id: w.id, name: w.name, ergebnis: w.ergebnis, produkt: w.produkt || null, befunde: w.befunde || [], hinweise: w.hinweise || [], grund: w.grund || null, unbestaetigt: Boolean(w.unbestaetigt), nichtPruefbarTage: w.nichtPruefbarTage || 0, kaputtSeit: w.kaputtSeit || null })) }
        : null;
      if (!daten || !daten.geprueftAm) {
        return { verfuegbar: false, quelle: file, hinweis: 'Shop-Wache noch nie gelaufen.', befehl: 'npm run shop:wache', warenkorb, tailscale: ts, auslauf, produktpruefung, adresspruefung, googleBewertung, googleAntworten, werbung, routinen, sicherung, sicherungAusserHaus };
      }
      return { verfuegbar: true, quelle: file, ...daten, warenkorb, tailscale: ts, auslauf, produktpruefung, adresspruefung, googleBewertung, googleAntworten, werbung, routinen, sicherung, sicherungAusserHaus };
    },

    /**
     * Ansicht Laden (#/laden): Mails links, Zu tun rechts, je mit Zustaendigkeit. Rein lesend; alles aus
     * vorhandenen Quellen (Rueckrufe, Zeitleiste) und den Laden-Ablagen im Privatordner.
     */
    ladenUebersicht() {
      const dir = privatDirPath || privatDir();
      const jetzt = now();
      const personen = leseLadenPersonen(ladenPersonenPfad(dir));
      const zustaendig = leseLadenZustaendig(ladenZustaendigPfad(dir));
      const modell = ladeBestellModell(dir);
      const rueckrufe = modell ? this.kundenRueckrufe().zeilen || [] : [];
      const wartet = modell ? kundeWartet(bestellzeilenMitSchritt(dir, modell), { jetzt }) : [];
      // Zuschneiden: derselbe Auftragsfluss-Stand wie unter Bestellen; "Zugeschnitten" dort oder hier nimmt die Zeile weg.
      const flussStand = modell ? leseAktuellenStatus(auftragsstatusPfad(dir), modell) : {};
      const schnitte = modell ? zuschnitte(modell.auftraege, (o, l) => flussStand[positionKey(o, l)] || null) : [];
      const mails = ladenMails(dir, { jetzt });
      const mit = e => ({ ...e, zustaendig: zustaendig[e.schluessel] || null });
      const telefonisch = leseLadenTelefonisch(ladenTelefonischPfad(dir));
      const rechnungen = this._rechnungspruefung();
      // "Ware unterwegs": Rechnungen aus der Lieferbeleg-Ablage, nur von Lieferanten der privaten Stammdaten.
      // Ohne Stammdaten gibt es keine Zuordnung - dann ein Hinweis statt Zeilen.
      const stammdaten = leseStammdaten(stammdatenPfad(dir));
      let belegAbsender = {};
      const ware = { eingerichtet: stammdaten.vorhanden && Object.keys(stammdaten.lieferanten || {}).length > 0, stand: null, fehler: null, eintraege: [] };
      if (ware.eingerichtet) {
        try {
          const ablage = leseBelege(lieferbelegePfad(dir));
          belegAbsender = ablage.absender || {};
          const belege = Object.values(ablage.belege).map(b => ({ ...b, lieferant: lieferantZumBeleg(b, { stammdaten, absender: ablage.absender }) }));
          ware.stand = ablage.laeufe.filter(l => l.vollstaendig).at(-1)?.am || null;
          const o = { jetzt, nameVon: id => stammdatenFuer(stammdaten, id).name };
          // Angekommenes (Lieferscheine) vor Vermutetem (Rechnungen).
          ware.eintraege = [...wareAngekommen(belege, o), ...wareUnterwegs(belege, o)].filter(e => !telefonisch[e.schluessel]);
        } catch { ware.fehler = 'Die Liste der Lieferantenbelege ist nicht lesbar. „Ware unterwegs“ fehlt, bis sie wieder da ist.'; }
      }
      const mailEintraege = gruppiereMails(ladenMailZeilen(mails.eintraege.map(m => ({ ...m, lieferantenpost: ware.eingerichtet && Boolean(lieferantZurDomain(domainVon(m.adresse || ''), { stammdaten, absender: belegAbsender })) })), { jetzt }).filter(e => !telefonisch[e.schluessel]).map(mit));
      const aufgaben = leseLadenAufgaben(ladenAufgabenPfad(dir));
      const todos = [...ladenTodos({ rueckrufe, kundeWartet: wartet, aufgaben, zuschnitte: schnitte }, { jetzt }), ...rechnungLadenZeilen(rechnungen, { jetzt })].map(mit);
      // "Seit gestern" und Feierabend-Uebergabe (23.12.2026): dieselben Zeilen, kein eigener Abruf.
      const ueb = ladenUebergaben(aufgaben);
      const offeneMails = mailEintraege.filter(e => !e.nurInfo);
      const { seit, durchUebergabe } = seitWann(ueb.letzte, jetzt);
      let anfragen = [];
      try { anfragen = leseServiceanfragen(serviceanfragenPfad(dir)); } catch { /* beschaedigt: nur die Zeilen "Neue Anfrage" fehlen */ }
      return {
        ware,
        verfuegbar: true, personen, jetzt: jetzt.toISOString(),
        mails: { eingerichtet: mails.eingerichtet, stand: mails.stand ?? null, fehler: mails.fehler ?? null, laeuft: Boolean(mails.laeuft), eintraege: mailEintraege },
        todos,
        uebergaben: ueb.offen,
        seitGestern: { seit: seit.toISOString(), durchUebergabe, ...seitGestern({ uebergaben: ueb.offen, seit, zeilen: [...todos, ...offeneMails], auftraege: modell?.auftraege || [], rueckrufe, anfragen }, { jetzt }) },
        uebergabeStand: uebergabeStand({ protokoll: protokollHeute(), zeilen: [...todos, ...offeneMails] }, { jetzt }),
        // Wochenzeile und "nicht pruefbar" der Rechnungspruefung, ohne Einkaufspreise (die Ansicht hat keine Rolle).
        rechnungen: rechnungen && { letzterLauf: rechnungen.letzterLauf, woche: rechnungen.woche, nichtPruefbar: rechnungen.nichtPruefbar, ...(rechnungen.hinweis ? { hinweis: rechnungen.hinweis } : {}) },
        // Ohne Bestelldaten fehlen nur die Rueckrufe und wartenden Kunden - von Hand angelegte Aufgaben gibt es trotzdem.
        bestelldatenFehlen: !modell,
      };
    },

    /** Uebernehmen (wer = Name aus laden-personen.json) oder Zurueckgeben (wer = null). */
    ladenZustaendigSetzen({ schluessel, wer = null } = {}, benutzer = null) {
      const dir = privatDirPath || privatDir();
      const personen = leseLadenPersonen(ladenPersonenPfad(dir));
      if (!personen) throw new ApiError(400, 'Die Namensliste für den Laden fehlt noch.');
      try { setzeLadenZustaendig(ladenZustaendigPfad(dir), { schluessel, wer: wer ?? null, personen, jetzt: now() }); }
      catch (e) { if (e instanceof LadenFehler) throw new ApiError(400, e.message); throw e; }
      audit({ actor: anzeigename(benutzer, null), action: 'laden-zustaendig', schluessel, wer: wer ?? null });
      return { ok: true };
    },

    /** "Telefonisch erledigt": die Mail verschwindet aus der Liste (nur eine eigene Ablage, das Postfach bleibt unberuehrt). */
    ladenTelefonischSetzen({ schluessel, wer = null } = {}, benutzer = null) {
      const dir = privatDirPath || privatDir();
      try { setzeLadenTelefonisch(ladenTelefonischPfad(dir), { schluessel, wer, jetzt: now() }); }
      catch (e) { if (e instanceof LadenFehler) throw new ApiError(400, e.message); throw e; }
      setzeLadenZustaendig(ladenZustaendigPfad(dir), { schluessel, wer: null, jetzt: now() });
      audit({ actor: anzeigename(benutzer, null), action: 'laden-telefonisch', schluessel });
      return { ok: true };
    },

    ladenAufgabeAnlegen({ art, text } = {}, benutzer = null) {
      const dir = privatDirPath || privatDir();
      try {
        const a = legeLadenAufgabeAn(ladenAufgabenPfad(dir), { art, text, jetzt: now() });
        audit({ actor: anzeigename(benutzer, null), action: 'laden-aufgabe', id: a.id, art });
        return { ok: true, id: a.id };
      } catch (e) { if (e instanceof LadenFehler) throw new ApiError(400, e.message); throw e; }
    },

    ladenAufgabeErledigen({ id } = {}, benutzer = null) {
      const dir = privatDirPath || privatDir();
      try {
        const a = erledigeLadenAufgabe(ladenAufgabenPfad(dir), { id, jetzt: now() });
        // Die Zustaendigkeit ist mit der Aufgabe erledigt - sonst bliebe sie als Rest in der Datei.
        setzeLadenZustaendig(ladenZustaendigPfad(dir), { schluessel: `aufgabe:${id}`, wer: null, jetzt: now() });
        // Uebergabe gelesen ist keine erledigte Arbeit - eigener Name, damit "heute erledigt" sie nicht zaehlt.
        audit({ actor: anzeigename(benutzer, null), action: a?.art === 'Übergabe' ? 'laden-uebergabe-gelesen' : 'laden-aufgabe-erledigt', id });
        return { ok: true };
      } catch (e) { if (e instanceof LadenFehler) throw new ApiError(400, e.message); throw e; }
    },

    /** Offene Uebergaben allein - billig genug fuer den Abruf jede Minute (zweiter Platz sieht sie nach hoechstens 60 s). */
    ladenUebergabeLesen() {
      const dir = privatDirPath || privatDir();
      return { verfuegbar: true, jetzt: now().toISOString(), personen: leseLadenPersonen(ladenPersonenPfad(dir)), uebergaben: ladenUebergaben(leseLadenAufgaben(ladenAufgabenPfad(dir))).offen };
    },

    /**
     * Feierabend-Uebergabe speichern: ein Eintrag je Tag in laden-aufgaben.json (operations/lib/laden.mjs uebergebe).
     * Die Momentaufnahme (erledigt / offen bei wem / rot) rechnet der Server jetzt - nie vom Browser uebernommen.
     * wer: ein Name aus laden-personen.json oder der angemeldete Benutzer selbst.
     */
    ladenUebergeben({ wer, text = '', basis = null } = {}, benutzer = null) {
      const dir = privatDirPath || privatDir();
      const personen = leseLadenPersonen(ladenPersonenPfad(dir)) || [];
      const ich = benutzer?.name ? String(benutzer.name).trim() : null;
      const erlaubt = [...personen, ...(ich ? [ich] : [])];
      const stand = this.ladenUebersicht().uebergabeStand;
      try {
        const e = ladenUebergebe(ladenAufgabenPfad(dir), { wer, text, stand, basis: basis || null, personen: erlaubt.length ? erlaubt : null, jetzt: now() });
        audit({ actor: anzeigename(benutzer, null), action: 'laden-uebergabe', id: e.id, wer: String(wer ?? '').slice(0, 40) });
        return { ok: true, uebergabe: e };
      } catch (e) { if (e instanceof LadenFehler) throw new ApiError(400, e.message); throw e; }
    },

    /**
     * Alles offene je Kunde in einem Eintrag - Bestellungen, Angebote und
     * liegengebliebene Warenkoerbe zusammengefuehrt. Beantwortet die Frage,
     * in der im Laden gedacht wird: wer wartet auf was.
     */
    kundenFaelle() {
      const dir = privatDirPath || privatDir();
      const modell = ladeBestellModell(dir);
      if (!modell) {
        return { verfuegbar: false, quelle: path.join(dir, 'bestelluebersicht', 'orders.json'), hinweis: 'orders.json fehlt.' };
      }
      const bestellzeilen = bestellzeilenMitSchritt(dir, modell);
      const angebote = readJsonIfExists(path.join(dir, 'angebote', 'angebote.json'))?.angebote ?? [];
      const warenkoerbe = readJsonIfExists(path.join(dir, 'warenkoerbe', 'warenkoerbe.json'))?.warenkoerbe ?? [];
      const roh = kundenFaelle({ bestellzeilen, angebote, warenkoerbe });
      // Von Hand gesetzte Marken und erkannte Testadressen fuehren zum selben
      // Ergebnis: der Fall verschwindet aus der Arbeitsliste, bleibt aber
      // einsehbar. Nichts wird geloescht, in Shopify aendert sich nichts.
      const marken = leseFallmarken(fallmarkenPfad(dir));
      const mitAuto = (roh.faelle ?? []).map(f => (
        f.testkontakt && !marken[f.schluessel]
          ? { ...f, marke: { grund: 'test', automatisch: true, zeit: null, von: null, bisPunkt: null } }
          : f
      ));
      const autoAus = mitAuto.filter(f => f.marke?.automatisch);
      const rest = mitAuto.filter(f => !f.marke?.automatisch);
      const { sichtbar, ausgeblendet } = teileFaelleAuf(rest, marken);
      // Wartende Kunden, die jemand als erledigt oder "kein echter Kunde" markiert hat, zaehlen nicht mit.
      const { wartendeSchluessel = [], ...ohneSchluessel } = roh;
      return {
        verfuegbar: true,
        ...ohneSchluessel,
        wartend: wartendeSchluessel.filter(k => !marken[k]).length,
        faelle: sichtbar,
        anzahl: sichtbar.length,
        sofort: sichtbar.filter(k => k.dringend === 0).length,
        ausgeblendet: [...autoAus, ...ausgeblendet],
      };
    },

    /**
     * Fall abhaken oder als "kein echter Kunde" markieren - und beides wieder
     * zuruecknehmen (grund: null). Der Stand des juengsten Punktes wird
     * mitgeschrieben: bestellt derselbe Kunde spaeter erneut, kommt der Fall
     * von selbst zurueck.
     */
    fallMarkieren({ schluessel, grund = null } = {}, { benutzer = null } = {}) {
      const dir = privatDirPath || privatDir();
      if (!schluessel) throw new ApiError(400, 'Kein Fall angegeben');
      if (grund !== null && !FALL_GRUND.includes(grund)) throw new ApiError(400, `Unbekannter Grund: ${grund}`);
      let bisPunkt = null;
      if (grund) {
        const aktuell = this.kundenFaelle?.();
        const alle = [...(aktuell?.faelle ?? []), ...(aktuell?.ausgeblendet ?? [])];
        bisPunkt = juengsterPunkt(alle.find(f => f.schluessel === schluessel));
      }
      const ergebnis = setzeFallmarke(fallmarkenPfad(dir), schluessel, {
        grund, bisPunkt, von: benutzer?.name || benutzer?.kuerzel || 'Inhaber',
      });
      merke(benutzer, null, 'Fall markiert', `${schluessel}: ${grund || 'zurückgenommen'}`);
      return { ok: true, ...ergebnis };
    },

    /**
     * "Fehler melden": jeder Angemeldete darf melden, auch die Rolle "lesen" -
     * eine Meldung aendert keine Betriebsdaten. Weiter in die Werkbank traegt
     * sie der geplante Abgleich (operations/scripts/fehlermeldungen.mjs).
     */
    fehlerMelden(payload = {}, { benutzer = null } = {}) {
      const dir = privatDirPath || privatDir();
      try {
        const roh = Array.isArray(payload?.bilder) ? payload.bilder : [];
        if (roh.length > BILDER_MAX) throw new FehlermeldungFehler(`Höchstens ${BILDER_MAX} Bilder je Meldung.`);
        const bilder = roh.map(bildAusUpload);
        const { meldung, doppelt } = meldungAnlegen(meldungenPfad(dir), payload || {}, { von: benutzer, jetzt: now(), bilder, version: dienstVersion() });
        if (!doppelt) merke(benutzer, null, 'Fehler gemeldet', meldung.id);
        return { ok: true, id: meldung.id, doppelt };
      } catch (e) {
        if (e instanceof FehlermeldungFehler) throw new ApiError(400, e.message);
        throw e;
      }
    },

    /**
     * Bestell-Nachlauf fuer die Freigabe-Liste ablegen (operations/lib/bestell-nachlauf.mjs): dieselben To-dos wie
     * auf "Heute" (AB fehlt, AB weicht ab, Liefertermin ueberschritten, Lieferung ueberfaellig), je Bestellung nur
     * die Vorgangsnummer. Laeuft im Dashboard-Dienst alle 15 Minuten; schreibt nur die eigene kleine Datei.
     * Ohne Bestelldaten wird NICHT geschrieben - der alte Stand veraltet dann sichtbar, statt leer zu wirken.
     */
    nachlaufSchreiben() {
      const dir = privatDirPath || privatDir();
      const bestellungen = this.kundenBestellungen();
      if (!bestellungen.verfuegbar) return { ok: false, hinweis: bestellungen.hinweis || 'Bestelldaten fehlen' };
      let belegZeilen = null;
      try { const b = this.einkaufBelege({ rolle: 'mitarbeiter' }); if (b.verfuegbar) belegZeilen = b.zeilen; } catch { /* ohne Belege: Datei sagt belege=false */ }
      const statusAlle = leseAktuellenStatus(auftragsstatusPfad(dir));
      let kettelversand = null;
      try { kettelversand = leseKettelversand(dir); } catch { /* ohne Ablage: Kettler-Eingang zaehlt als nicht bestaetigt */ }
      const eintraege = nachlaufEintraege({ bestellzeilen: bestellungen.zeilen, statusAlle, belegZeilen, kettelversand, jetzt: now() });
      schreibeNachlauf(dir, eintraege, { jetzt: now(), belege: belegZeilen !== null });
      return { ok: true, eintraege: eintraege.length, belege: belegZeilen !== null };
    },

    /**
     * Freigabe-Liste: was der Sekretaer vorbereitet hat und nur noch abgehakt werden muss. Inhaber sehen alle Arten,
     * Mitarbeiter nur "Einkauf klaeren" und "Antwort-Entwurf pruefen" (Inhaber 2026-12-03) - gefiltert HIER, nicht in der
     * Oberflaeche. Rolle "lesen" sperrt serverseitig schon serve-dashboard.mjs; ohne Quellen lieferte diese Funktion
     * ohnehin eine leere Liste.
     */
    freigabenListe({ benutzer = null, fuer = null } = {}) {
      try {
        // fuer=laden: nur die Arten des Ladens, auch am Notzugang (quellenFuerAnsicht) - engt nur ein.
        return offeneFreigaben(privatDirPath || privatDir(), now(), { quellen: quellenFuerAnsicht(benutzer, fuer), ich: anzeigename(benutzer, 'Inhaber') });
      } catch (e) {
        if (e instanceof FreigabeFehler) throw new ApiError(500, e.message);
        throw e;
      }
    },

    /** Haken setzen ("erledigt" / "nicht-noetig" mit festem Grund); der Name kommt aus der Sitzung, nie aus dem Koerper. Sendet und loest nichts aus. Mitarbeiter: nur ihre Arten. */
    freigabenAbhaken({ nummer, status, grund } = {}, { benutzer = null } = {}) {
      try {
        const r = hakeFreigabeAb(privatDirPath || privatDir(), { nummer, status, grund: grund ?? null, von: anzeigename(benutzer, 'Inhaber'), jetzt: now(), quellen: quellenFuerBenutzer(benutzer) });
        merke(benutzer, 'Inhaber', 'Freigabe abgehakt', `${r.nummer}: ${r.status}`);
        return r;
      } catch (e) {
        if (e instanceof FreigabeFehler) throw new ApiError(/beschädigt|nicht lesbar/.test(e.message) ? 500 : 400, e.message);
        throw e;
      }
    },

    /** Karte uebernehmen ("nehmen") oder abgeben ("abgeben"); der Name kommt aus der Sitzung, nie aus dem Koerper. Schreibt nur die Zustaendigkeit, keinen Haken. */
    freigabenUebernehmen({ nummer, aktion } = {}, { benutzer = null } = {}) {
      try {
        const r = uebernimmFreigabe(privatDirPath || privatDir(), {
          nummer, aktion, von: anzeigename(benutzer, 'Inhaber'), jetzt: now(),
          quellen: quellenFuerBenutzer(benutzer), istInhaber: !benutzer || benutzer.rolle === 'inhaber',
        });
        merke(benutzer, 'Inhaber', aktion === 'nehmen' ? 'Freigabe übernommen' : 'Freigabe abgegeben', r.nummer);
        return r;
      } catch (e) {
        if (e instanceof FreigabeVerboten) throw new ApiError(403, e.message);
        if (e instanceof FreigabeFehler) throw new ApiError(/beschädigt|nicht lesbar/.test(e.message) ? 500 : 400, e.message);
        throw e;
      }
    },

    /**
     * Fragen von Claude zu Werkbank-Aufgaben: alle offenen und die zuletzt beantworteten. Dazu
     * (nur Inhaber) die Fehlermeldungen, die noch auf die Uebernahme in die Werkbank warten
     * (operations/lib/fehler-warteschlange.mjs, Issue #2950): der Dienst darf dort nicht schreiben.
     */
    werkbankFragen({ benutzer = null } = {}) {
      const dir = privatDirPath || privatDir();
      try {
        const inhaber = !benutzer || benutzer.rolle === 'inhaber';
        // Fragen und Entscheidungen aus Chats (Preise, Budget, Personal ...) sieht nur der Inhaber.
        const fragen = leseFragen(fragenPfad(dir)).filter(f => inhaber || f.werkbankId);
        const antwort = { verfuegbar: true, ...fragenUebersicht(fragen), fehlerWartend: [] };
        if (inhaber) {
          antwort.fehlerWartend = wartendeFuerAnzeige(meldungenPfad(dir), abgleichPfad(dir), warteschlangePfad(dir));
        }
        return antwort;
      } catch (e) {
        if (e instanceof WerkbankFrageFehler || e instanceof FehlermeldungFehler) throw new ApiError(500, e.message);
        throw e;
      }
    },

    /** Antwort auf eine Frage; Claude holt sie beim naechsten Lauf ab (npm run werkbank:frage -- beantwortet). */
    werkbankFrageAntworten(payload = {}, { benutzer = null } = {}) {
      if (benutzer && benutzer.rolle !== 'inhaber' && !String(payload?.id || '').startsWith('q-w-')) throw new ApiError(403, 'Diese Frage beantwortet nur der Inhaber.');
      try {
        const f = frageBeantworten(fragenPfad(privatDirPath || privatDir()), payload || {}, { von: benutzer?.name || benutzer?.kuerzel || 'Inhaber', jetzt: now() });
        merke(benutzer, null, 'Frage beantwortet', `${f.id}: ${f.antwort.label || 'Freitext'}`);
        return { ok: true, id: f.id };
      } catch (e) {
        if (e instanceof WerkbankFrageFehler) throw new ApiError(400, e.message);
        throw e;
      }
    },

    /** Bildschirmfoto einer Meldung - nur fuer den Melder selbst und den Inhaber. */
    fehlerBild({ id = '', nr = '', benutzer = null } = {}) {
      const dir = privatDirPath || privatDir();
      const md = meldungenPfad(dir);
      const m = alleMeldungen(md, abgleichPfad(dir)).find(x => x.id === id);
      // Fremde Meldung und unbekannte gleich beantworten: sonst verraet die
      // Antwort, welche Nummern es gibt.
      if (!m || !darfMeldungSehen(m, benutzer)) throw new ApiError(404, 'Bild nicht gefunden');
      const name = m.bilder[Number(nr) - 1];
      if (!name) throw new ApiError(404, 'Bild nicht gefunden');
      const { pfad, typ } = bildDatei(md, name);
      if (!fs.existsSync(pfad)) throw new ApiError(404, 'Bild nicht gefunden');
      return { pfad, typ, name };
    },

    /** Eigene Meldungen samt Stand; der Inhaber sieht alle. */
    fehlerListe({ benutzer = null } = {}) {
      const dir = privatDirPath || privatDir();
      let liste;
      try { liste = alleMeldungen(meldungenPfad(dir), abgleichPfad(dir)); } catch (e) {
        if (e instanceof FehlermeldungFehler) throw new ApiError(500, e.message);
        throw e;
      }
      const sichtbar = sichtbareMeldungen(liste, benutzer);
      return { verfuegbar: true, alle: !benutzer || benutzer.rolle === 'inhaber', anzahl: sichtbar.length, meldungen: sichtbar.slice(0, 30) };
    },

    /** Angebote/Entwuerfe (DraftOrder) - Mass-/Verlegeangebote, die noch keine Bestellung sind. */
    angeboteListe() {
      const dir = privatDirPath || privatDir();
      const file = path.join(dir, 'angebote', 'angebote.json');
      const daten = readJsonIfExists(file);
      if (!daten || !Array.isArray(daten.angebote)) {
        return { verfuegbar: false, quelle: file, hinweis: 'Noch keine Angebotsdaten exportiert.', befehl: 'npm run daten:aktualisieren -- --nur angebote' };
      }
      // Kontodaten fuer den WhatsApp-Text: nur privat und nur mit gueltiger IBAN, sonst kein Text.
      const kontodaten = kontodatenPruefen(readJsonIfExists(path.join(dir, 'angebote', 'kontodaten.json')));
      return { verfuegbar: true, quelle: file, ...daten, kontodaten };
    },

    /**
     * Offene Lexware-Angebote mit Nachfass-Stand (w-351, Ausbau ANGEBOTE-BAU 23.12.2026). `zeilen` je Angebot
     * (Kennzahlen; erledigte mit `ausgeblendet` und Grund), `vorgaenge` je Kunde mit Stufe, Chance und Nutzen
     * (docs/ai-dashboard/lib/angebote-nachfassen.mjs). Telefon und E-Mail kommen aus kontakte.json (Lexware-Routine),
     * Mail- und Kalenderstand aus abgleich.json (api.angeboteAbgleich, nur Zeitpunkte).
     * Mitarbeiter sehen die Liste mit Betrag (Inhaber 23.12.2026); die Abschlussquote (`abschluss`) bleibt Inhabersache.
     * kontakt@ ist vertraulich: Mitarbeiter erfahren nur, dass und wann der Kunde schrieb, nicht wo.
     */
    lexwareAngebote(benutzer = null, { abgleich: vorgabe = null } = {}) {
      const dir = privatDirPath || privatDir();
      const file = lexwareAngebotePfad(dir);
      const daten = readJsonIfExists(file);
      if (!daten || !Array.isArray(daten.angebote)) {
        return { verfuegbar: false, quelle: file, hinweis: 'Die Lexware-Angebote wurden noch nicht abgerufen. Das macht die Claude-Routine „Lexware-Angebote“ werktags früh.' };
      }
      // Abschlussquote nur fuer den Inhaber mit eigenem Konto; der Notzugang am Laden-PC zaehlt wie ein Mitarbeiter
      // (Pruefung PR 3509, P2-5).
      const inhaber = benutzer?.rolle === 'inhaber';
      // Voller Postfachstand (auch eingehende kontakt@-Mails) nur fuer den Inhaber mit eigenem Konto. Mitarbeiter und
      // Notzugang (Laden-PC) bekommen die Sicht des Ladens: Kundenmails nur aus verkauf@, aus kontakt@ nur unsere
      // Antworten an Adressen mit Ladenpost-Beleg (lexware-angebote-abgleich.mjs, ladenSicht). Dadurch gibt es in
      // Quelle, Reihenfolge, Zaehler und Fehlertext nichts, woraus sich kontakt@ ablesen liesse.
      const vollerStand = benutzer?.rolle === 'inhaber';
      const status = leseNachfass(lexwareNachfassPfad(dir));
      let kontakte = {};
      try { kontakte = leseKontakte(lexwareKontaktePfad(dir)); } catch { kontakte = {}; }
      const abgleich = vorgabe || leseAngeboteAbgleich(angeboteAbgleichPfad(dir));
      const jetzt = now();
      const mailAm = vollerStand ? abgleich.mailAm : abgleich.ladenAm;
      const standGrund = mailstandGrund(abgleich.stand, mailAm, jetzt);
      const zeilen = daten.angebote.map(a => {
        const s = status[a.id] || {};
        const k = (a.kontaktId && kontakte[a.kontaktId]) || {};
        const { verlauf, ...vermerkOhneVerlauf } = s;
        const vermerk = s.status || s.notiz || s.wiedervorlage || s.zustaendig ? vermerkOhneVerlauf : null;
        const m = (vollerStand ? abgleich.mail : abgleich.laden)[a.id] || {};
        return { ...a, alterTage: alterTage(a.datum, jetzt), status: s.status || 'offen', notiz: s.notiz || null, aktualisiertAm: s.aktualisiertAm || null, aktualisiertVon: s.aktualisiertVon || null,
          vermerk, telefon: k.telefone?.[0] || null, email: k.emails?.[0] || null,
          // Im Zweifel "nicht pruefbar", nie "keine Rueckmeldung" (Pruefung PR 3528).
          nichtPruefbar: nichtPruefbar(a.kontaktId, kontakte, mailAm) || standGrund || ((Date.parse(m.fremdAm || '') || 0) > (Date.parse(m.kundeAm || '') || 0) ? 'andere_adresse' : null),
          termin: abgleich.kalender[a.id] || null,
          kundeAm: m.kundeAm || null, wirAm: m.wirAm || null,
          // Woher die Kundenmail kam, sieht nur der Inhaber; fuer Mitarbeiter nur verkauf@ (ihr eigenes Postfach).
          kundeQuelle: m.kundeAm ? (m.kundePostfach || null) : null };
      });
      // Letzter Kontakt-Vermerk je Kunde ("Gesprochen" ...): danach ist eine fruehere Kundenmail beantwortet.
      const kontaktJe = new Map();
      for (const z of zeilen) {
        const t = Math.max(0, ...KONTAKT_STATUS.map(s => Date.parse(z.vermerk?.[`${s}Am`] || '') || 0));
        const k = vorgangSchluessel(z);
        if (t > (kontaktJe.get(k) || 0)) kontaktJe.set(k, t);
      }
      for (const z of zeilen) {
        const g = erledigtGrund(z, { angenommen: daten.angenommen || [], zeilen });
        if (!g) continue;
        // Schrieb der Kunde nach unserer letzten Mail und nach dem Angebot, bleibt es sichtbar - mit dem Grund als
        // Hinweis (Pruefung 23.12., P2-2: "Kunde hat geschrieben" schlaegt das Ausblenden).
        const kundeMs = Date.parse(z.kundeAm || '') || 0;
        const wirMs = Math.max(Date.parse(z.wirAm || '') || 0, Date.parse(`${z.datum}T00:00:00`) || 0, kontaktJe.get(vorgangSchluessel(z)) || 0);
        if (kundeMs > wirMs) z.erledigtHinweis = g.text; else z.ausgeblendet = g;
      }
      const vorgaenge = nachfassVorgaenge(zeilen, jetzt);
      // "faellig" je Angebot = sein Kunde ist heute dran (Kennzahlen und Sortierung zaehlen so wie die Liste).
      const dran = new Set(vorgaenge.filter(v => v.stufe === 'faellig' || v.stufe === 'wartet_auf_uns').map(v => v.id));
      for (const z of zeilen) z.faellig = dran.has(z.id);
      zeilen.sort((x, y) => (y.faellig - x.faellig) || (y.alterTage - x.alterTage));
      // Ausgeblendet: je Angebot mit Grund - automatisch erkannt oder als Ergebnis vermerkt ("in Lexware schliessen").
      const abgeschlossen = new Map(vorgaenge.filter(v => v.stufe === 'abgeschlossen').map(v => [v.schluessel, v]));
      for (const z of zeilen) if (!z.ausgeblendet && abgeschlossen.has(vorgangSchluessel(z))) z.abgeschlossen = true;
      const ausgeblendet = [
        ...zeilen.filter(z => z.ausgeblendet).map(z => ({ id: z.id, nummer: z.nummer, kunde: z.kunde, datum: z.datum, betrag: Number(z.betrag) || 0, waehrung: z.waehrung || 'EUR', url: z.url || null, art: z.ausgeblendet.art, grund: z.ausgeblendet.text })),
        ...[...abgeschlossen.values()].map(v => ({ id: v.id, nummer: [v.nummer, ...v.weitere].join(', '), kunde: v.kunde, datum: v.datum, betrag: v.betrag, waehrung: v.waehrung, url: v.url, art: 'vermerk',
          grund: `${NACHFASS_LABEL[v.status] || v.status}${v.absagegrund ? `: ${ABSAGE_GRUENDE[v.absagegrund] || v.absagegrund}` : ''}${v.vermerkVon ? ` (${v.vermerkVon})` : ''}`, vorgang: true })),
      ];
      const sichtbar = vorgaenge.filter(v => v.stufe !== 'abgeschlossen');
      return { verfuegbar: true, stand: daten.stand || null, zeilen, vorgaenge: sichtbar, ausgeblendet,
        // Zaehlt nur, was Lexware kennt - nie die aus Mails gelernten Adressen (das liesse auf kontakt@ schliessen).
        abgleich: { ohneAdresse: sichtbar.filter(v => ['nicht_geholt', 'abruf_fehler', 'keine_adresse'].includes(v.nichtPruefbar)).length,
          // Nur fuer den Inhaber: wurde kontakt@ mitgelesen? Danach richtet sich, wie sicher die Saetze klingen duerfen.
          ...(vollerStand ? { kontakt: Boolean(abgleich.quellen.kontakt) } : {}), stand: abgleich.stand, mailAm, kalenderAm: abgleich.kalenderAm,
          // Fuer den Laden nur ein allgemeiner Satz und nur bei Stoerungen, die seine Sicht betreffen (verkauf@, Kalender).
          fehler: vollerStand ? abgleich.fehler : (abgleich.fehler.some(f => !/^kontakt@/.test(f)) ? ['Der Abgleich mit Postfach und Kalender hatte zuletzt eine Störung.'] : []) },
        abschluss: inhaber ? (daten.abschluss || null) : null };
    },

    async lexwareAngebotSetzen(payload = {}, benutzer = null) {
      const actor = benutzer?.name || benutzer?.kuerzel || await currentUser() || 'Unbekannt';
      const { id, status, notiz, wiedervorlage, zustaendig, absagegrund } = payload || {};
      if (!id) throw new ApiError(400, 'id ist Pflicht');
      if (status !== undefined && status !== null && !NACHFASS_STATUS.includes(status)) throw new ApiError(400, `Unbekannter Status „${status}"`);
      const dir = privatDirPath || privatDir();
      const daten = readJsonIfExists(lexwareAngebotePfad(dir));
      if (!daten?.angebote?.some(a => a.id === id)) throw new ApiError(404, 'Angebot nicht in der Liste');
      let eintrag;
      try {
        // Nur der Vermerk hier im Control Center; in Lexware wird nichts geaendert (auch nicht bei "Beauftragt"/"Abgesagt").
        eintrag = setzeNachfassVermerk(lexwareNachfassPfad(dir), { id, status: status || undefined, actor, notiz, wiedervorlage, zustaendig, absagegrund, jetzt: now() }, NACHFASS_STATUS, Object.keys(ABSAGE_GRUENDE));
      } catch (e) {
        if (e instanceof NachfassVermerkFehler) throw new ApiError(400, e.message);
        throw e;
      }
      audit({ actor, action: 'lexware-nachfassen', id, status: status || null, felder: ['notiz', 'wiedervorlage', 'zustaendig'].filter(k => payload[k] !== undefined) });
      const nummer = daten.angebote.find(a => a.id === id).nummer;
      merke(benutzer, actor, 'Angebot nachgefasst', status ? `${nummer}: ${NACHFASS_LABEL[status]}${status === 'abgesagt' ? ` (${ABSAGE_GRUENDE[absagegrund]})` : ''}` : `${nummer}: Notiz/Wiedervorlage`);
      return { ok: true, eintrag };
    },

    /**
     * Angebote mit Postfaechern und Kalender abgleichen (ANGEBOTE-BAU): "Kunde wartet auf uns" und "Termin im
     * Kalender". Nur lesend an verkauf@, kontakt@ und den iCal-Adressen des Laufzettels; geschrieben wird nur
     * lexware-angebote/abgleich.json (Zeitpunkte je Angebot, kein Betreff, keine Adresse).
     */
    async lexwareAngeboteAbgleich({ deps = {}, trocken = false } = {}) {
      const dir = privatDirPath || privatDir();
      const daten = readJsonIfExists(lexwareAngebotePfad(dir));
      if (!daten?.angebote?.length) return { angebote: 0, fehler: [] };
      let kontakte = {};
      try { kontakte = leseKontakte(lexwareKontaktePfad(dir)); } catch { kontakte = {}; }
      // kontakt@ nur mit eigenem Schalter (Standard aus): ob der Abgleich dort lesen darf, entscheidet der Inhaber.
      const g = dienstAbgleichAn(dir, 'angeboteKontaktPostfach') ? lesePostfach(postfachPfad(dir)) : {};
      const l = leseLadenZugang(ladenPostfachPfad(dir));
      const einst = readJsonIfExists(laufzettelEinstellungenPfad(dir)) || {};
      // Lieferantendomains aus den Stammdaten: deren Mails mit einer AG-Nummer sind keine Kundenmails (Pruefung P2-4).
      let lieferantenDomains = [];
      try { lieferantenDomains = (await import('../operations/scripts/lieferbelege.mjs')).lieferantenDomains(dir); } catch { lieferantenDomains = []; }
      // Dazu einzelne Adressen (Vertreter mit Privatadresse) - deren Domain allein sagt nichts.
      try { lieferantenDomains = [...lieferantenDomains, ...lieferantenAdressen(leseStammdaten(stammdatenPfad(dir)))]; } catch { /* nur Domains */ }
      return angeboteAbgleichen(angeboteAbgleichPfad(dir), { daten, kontakte, jetzt: now(), trocken, deps: {
        lieferantenDomains,
        hauptZugang: g.zugang || null, ladenZugang: l.zugang || null,
        // Beleg der Ladenpost (gleiche Schranke wie dort); fehlt die Funktion noch, zaehlt aus kontakt@ fuer den Laden nichts.
        belegt: typeof ladenpostBeleg.ladenSchriebAn === 'function' ? ladenpostBeleg.ladenSchriebAn(dir) : new Set(),
        kalenderIcs: Array.isArray(einst.kalenderIcs) ? einst.kalenderIcs : [],
        holeIcs: async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); },
        ...deps,
      } });
    },

    /**
     * Trockenlauf (operations/scripts/lexware-angebote-trockenlauf.mjs): derselbe Abgleich, schreibt nichts und liefert nur
     * Zahlen je Angebot in der Sicht des Inhabers. `nur`: Text mit Angebotsnummern fuer eine Stichprobe. null = keine Angebote.
     */
    async lexwareAngeboteTrockenlauf({ nur = null, deps = {} } = {}) {
      const { stand } = await this.lexwareAngeboteAbgleich({ deps, trocken: true });
      if (!stand) return null;
      const d = this.lexwareAngebote({ rolle: 'inhaber' }, { abgleich: stand });
      const wahl = nur === null ? null : new Set(agNummern(nur));
      const dabei = nummer => !wahl || wahl.has(agSchluessel(nummer));
      const zeilen = d.zeilen.filter(z => dabei(z.nummer));
      const offen = zeilen.filter(z => !z.kundeAm);
      const gruende = {};
      for (const z of offen) if (z.nichtPruefbar) gruende[z.nichtPruefbar] = (gruende[z.nichtPruefbar] || 0) + 1;
      const nichtPruefbarZahl = offen.filter(z => z.nichtPruefbar).length;
      return { angebote: zeilen.length, beantwortet: zeilen.length - offen.length, nichtPruefbar: nichtPruefbarZahl, keineAntwort: offen.length - nichtPruefbarZahl, gruende,
        wartetAufUns: d.vorgaenge.filter(v => v.stufe === 'wartet_auf_uns' && [v.nummer, ...v.weitere].some(dabei)).length,
        ausgeblendet: zeilen.filter(z => z.ausgeblendet).length,
        nichtGefunden: wahl ? [...wahl].filter(n => !zeilen.some(z => agSchluessel(z.nummer) === n)).length : 0,
        // Nur die Quelle: der Fehlertext eines Mailservers kann eine Adresse nennen.
        gestoert: [...new Set([...(stand.quellen.verkauf ? [] : ['verkauf@']), ...stand.fehler.map(f => f.split(':')[0])])],
        kontakt: stand.quellen.kontakt };
    },

    /**
     * Die beiden Abgleiche, wie der Dienst sie im Takt startet: nur mit eingeschaltetem Schalter
     * (lexware-angebote/einstellungen.json, Standard aus). Von Hand bzw. im Test laufen die Methoden direkt.
     */
    async lexwareAngeboteAbgleichImDienst() {
      if (!dienstAbgleichAn(privatDirPath || privatDir(), 'angeboteAbgleich')) return { aus: true };
      return this.lexwareAngeboteAbgleich();
    },
    async serviceStatusAbgleichImDienst() {
      if (!dienstAbgleichAn(privatDirPath || privatDir(), 'serviceAbgleich')) return { aus: true };
      return this.serviceStatusAbgleich();
    },

    /**
     * Service-Anfragen: Stand aus Lexware (Angebot/Gewonnen) und "Kontaktiert" aus beiden Postfaechern
     * (kontakt@, verkauf@) - im Takt des Dienstes, unabhaengig davon, ob jemand die Laden-Ansicht offen hat.
     * Nur lesend an Lexware-Ablage und Postfaechern; geschrieben wird serviceanfragen.json (aendern) und
     * lexware-angebote/service-abgleich.json (Stand, "bitte pruefen").
     */
    async serviceStatusAbgleich({ kontaktiert = serviceKontaktiertAbgleichen } = {}) {
      const dir = privatDirPath || privatDir();
      const jetzt = now();
      const lexware = serviceLexwareAbgleichen(dir, { jetzt });
      const fehler = [];
      const g = lesePostfach(postfachPfad(dir));
      const l = leseLadenZugang(ladenPostfachPfad(dir));
      const gesetzt = await kontaktiert(serviceanfragenPfad(dir), { hauptZugang: g.zugang || null, ladenZugang: l.zugang || null, jetzt,
        melde: (postfach, e) => fehler.push(`${postfach}: ${String(e?.message || e).split('\n')[0].slice(0, 80)}`) });
      if (lexware.verfuegbar || gesetzt.length || fehler.length) {
        const datei = serviceAbgleichPfad(dir);
        const alt = readJsonIfExists(datei) || {};
        schreibeLexwareDatei(datei, { ...alt, version: 1, postfachAm: jetzt.toISOString(), postfachFehler: fehler, kontaktiert: gesetzt.length ? gesetzt : (alt.kontaktiert || []) });
      }
      return { lexware: { gesetzt: lexware.gesetzt.length, pruefen: lexware.pruefen.length }, kontaktiert: gesetzt.length, fehler };
    },

    /** Abgebrochene Warenkoerbe der letzten 30 Tage - verlorener Umsatz. */
    warenkoerbeListe() {
      const dir = privatDirPath || privatDir();
      const file = path.join(dir, 'warenkoerbe', 'warenkoerbe.json');
      const daten = readJsonIfExists(file);
      if (!daten || !Array.isArray(daten.warenkoerbe)) {
        return { verfuegbar: false, quelle: file, hinweis: 'Noch keine Warenkorb-Daten exportiert.', befehl: 'npm run daten:aktualisieren -- --nur warenkoerbe' };
      }
      // Auch aeltere Exporte ohne Testfilter: Testadressen nie als verlorenen Umsatz zeigen.
      const echte = daten.warenkoerbe.filter(w => !istTestkontakt(w));
      const ausgeblendet = daten.warenkoerbe.length - echte.length;
      return { verfuegbar: true, quelle: file, ...daten, warenkoerbe: echte, testAusgeblendet: (daten.testAusgeblendet || 0) + ausgeblendet };
    },

    /**
     * Bildrechte (nur lesend): drei Prueflisten aus dem lokalen Verzeichnis -
     * ungeklaert, schmaler als 1200 px, ohne ALT-Text. Quellen und Lizenzen
     * bleiben auf dem Server; ausgeliefert wird nur, was die Liste braucht.
     * Links kommen aus dem Lexikon (Produkt-ID fuers Admin, Shopadresse nur bei
     * veroeffentlichten Produkten); fehlt das Produkt dort, sucht das Admin nach dem Handle.
     */
    bildrechteListe({ liste = '', gruppe = '', page = 1 } = {}) {
      const dir = privatDirPath || privatDir();
      const daten = leseBildrechte(path.join(dir, 'bildrechte', 'bildrechte.csv'));
      if (!daten) {
        return { verfuegbar: false, hinweis: 'Das Bildrechte-Verzeichnis ist auf diesem Mac noch nicht angelegt.', befehl: 'npm run bildrechte:inventur' };
      }
      const ergebnis = bildrechtePrueflisten(daten.zeilen, { liste, gruppe, page, pageSize: 25 });
      const links = linksAusLexikon(readJsonGecacht(path.join(dir, 'lexikon', 'produkte.json')));
      const items = ergebnis.items.map(e => {
        const l = links.get(e.handle);
        const adminUrl = l?.adminUrl || (e.handle ? `https://admin.shopify.com/store/sjjyq1-6w/products?query=${encodeURIComponent(e.handle)}` : null);
        return { ...e, adminUrl, shopUrl: l?.shopUrl || null };
      });
      return { verfuegbar: true, stand: daten.stand, ...ergebnis, items };
    },

    /** Lagerbestand je Standort/Variante - oder der Hinweis, dass der Shop keinen fuehrt. */
    bestandListe() {
      const dir = privatDirPath || privatDir();
      const file = path.join(dir, 'bestand', 'bestand.json');
      const daten = readJsonIfExists(file);
      if (!daten) {
        return { verfuegbar: false, quelle: file, hinweis: 'Noch keine Bestandsdaten exportiert.', befehl: 'npm run daten:aktualisieren -- --nur bestand' };
      }
      return { verfuegbar: true, quelle: file, ...daten };
    },

    /**
     * Akquise Verlegeauftraege (#1447). Firmenliste (CSV) und Anschreiben liegen privat im
     * Gedaechtnis-Ordner (TP_AKQUISE_DIR), der Bearbeitungsstand unter
     * $TP_PRIVAT_DIR/akquise/status.json. Nichts davon gehoert ins Repository.
     */
    _akquiseQuelle() {
      const dir = env.TP_AKQUISE_DIR || path.join(os.homedir(), '.claude', 'projects', '-Users-tristan-teppich-paradies-shopify-ai', 'memory', 'Akquise');
      const csv = env.TP_AKQUISE_CSV || path.join(dir, 'wohnungsgenossenschaften_umkreis_2026_10_19.csv');
      const vorlage = env.TP_AKQUISE_VORLAGE || path.join(dir, 'anschreiben_wohnungsunternehmen_2026_10_20.md');
      return { csv, vorlage, status: path.join(privatDirPath || privatDir(), 'akquise', 'status.json') };
    },
    /** Stand lesen: fehlt die Datei, ist er leer; kaputt ist ein Fehler (sonst ueberschreibt der naechste Klick alles). */
    _akquiseStand(file) {
      let roh;
      try { roh = fs.readFileSync(file, 'utf8'); } catch (e) {
        if (e?.code === 'ENOENT') return {};
        throw new ApiError(500, `Akquise-Stand nicht lesbar: ${e?.code || e?.message}`);
      }
      try { return JSON.parse(roh).firmen || {}; } catch { throw new ApiError(500, 'Akquise-Stand ist beschädigt (kein gültiges JSON) – bitte prüfen, nichts überschrieben.'); }
    },
    async akquiseListe() {
      const q = this._akquiseQuelle();
      let csv;
      try { csv = fs.readFileSync(q.csv, 'utf8'); } catch (e) {
        if (e?.code === 'ENOENT') return { verfuegbar: false, hinweis: 'Die Firmenliste fehlt auf diesem Rechner.', befehl: 'Pfad per TP_AKQUISE_CSV setzen' };
        throw e;
      }
      const stand = this._akquiseStand(q.status);
      let vorlage = '';
      try { vorlage = vorlageAusMarkdown(fs.readFileSync(q.vorlage, 'utf8')); } catch (e) { if (e?.code !== 'ENOENT') throw e; }
      const firmen = leseAkquiseCsv(csv).map(f => ({
        id: f.id, name: f.name, ort: f.ort, typ: f.typ, wohnungen: f.wohnungen, website: f.website, kontakt: f.kontakt || '',
        status: 'neu', letzteAktion: '', wiedervorlage: '', notiz: '', ...stand[f.id],
      }));
      const aus = readJsonIfExists(path.join(privatDirPath || privatDir(), 'ausschreibungen', 'status.json'));
      const akqDir = path.dirname(q.status);
      return {
        verfuegbar: true, firmen, vorlage,
        // Richtpreise und Referenzen liegen privat neben dem Stand; fehlen sie, bleibt die Zeile weg.
        richtpreise: this._privatJson(path.join(akqDir, 'richtpreise.json'), null),
        referenzen: this._privatJson(path.join(akqDir, 'referenzen.json'), { referenzen: [] }).referenzen || [],
        ausschreibungen: aus?.geprueftAm ? { geprueftAm: aus.geprueftAm, treffer: aus.treffer || [], neu: aus.neu || [] } : null,
      };
    },
    /** Private JSON-Ablage lesen: nur eine FEHLENDE Datei gilt als leer, kaputtes JSON ist ein Fehler. */
    _privatJson(file, leer) {
      let roh;
      try { roh = fs.readFileSync(file, 'utf8'); } catch (e) {
        if (e?.code === 'ENOENT') return leer;
        throw new ApiError(500, `${path.basename(file)} nicht lesbar: ${e?.code || e?.message}`);
      }
      try { return JSON.parse(roh); } catch { throw new ApiError(500, `${path.basename(file)} ist beschädigt (kein gültiges JSON) – bitte prüfen, nichts überschrieben.`); }
    },
    _privatSchreiben(file, daten) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(daten, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, file);
    },
    /** Einkauf "Erledigt" -> "Als Referenz merken": Notiz je Auftrag, privat unter akquise/referenzen.json. */
    async akquiseReferenz(payload = {}, benutzer = null) {
      let r;
      try { r = pruefeReferenz(payload); } catch (e) { throw new ApiError(400, e.message); }
      const file = path.join(path.dirname(this._akquiseQuelle().status), 'referenzen.json');
      const d = this._privatJson(file, { referenzen: [] });
      const liste = (d.referenzen || []).filter(x => x.orderId !== r.orderId);
      const eintrag = { ...r, am: kalendertag(now()), von: benutzer?.name || benutzer?.kuerzel || '' };
      liste.unshift(eintrag);
      this._privatSchreiben(file, { referenzen: liste });
      return { ok: true, referenz: eintrag };
    },
    /** Termin beim Kunden (Lieferung/Verlegung) je Auftrag - leer loescht ihn. */
    async einkaufKundentermin(payload = {}, benutzer = null) {
      const orderId = String(payload.orderId || '').trim();
      const termin = String(payload.termin || '').trim();
      if (!orderId || orderId.length > 100) throw new ApiError(400, 'Auftrag fehlt.');
      if (termin && (!/^\d{4}-\d{2}-\d{2}$/.test(termin) || !Number.isFinite(Date.parse(termin)))) throw new ApiError(400, 'Termin bitte als Datum.');
      const file = path.join(privatDirPath || privatDir(), 'bestelluebersicht', 'kundentermine.json');
      const d = this._privatJson(file, {});
      // Ueber die Absprache-Funktion, damit Zeitfenster, "frühestens" und "gemeldet" erhalten bleiben.
      setzeKundentermin(d, { orderId, felder: { termin: termin || null } }, { actor: benutzer?.name || benutzer?.kuerzel || 'Unbekannt', jetzt: now() });
      this._privatSchreiben(file, d);
      return { ok: true, orderId, termin: termin || null };
    },
    /**
     * Liefertermin mit dem Kunden ausmachen (Speditionsware): frühestens lieferbar ab, Tag beim Kunden,
     * Zeitfenster, "dem Lieferanten gemeldet", Haekchen "Liefertermin abstimmen" - oder `zurueck`.
     * Nur lokal; nichts wird an Kunde oder Lieferant geschickt.
     */
    async einkaufLieferterminAbsprache(payload = {}, benutzer = null) {
      const actor = benutzer?.name || benutzer?.kuerzel || await currentUser() || 'Unbekannt';
      const file = path.join(privatDirPath || privatDir(), 'bestelluebersicht', 'kundentermine.json');
      const d = this._privatJson(file, {});
      let eintrag;
      try { eintrag = setzeKundentermin(d, { orderId: payload.orderId, felder: payload.felder, zurueck: payload.zurueck === true }, { actor, jetzt: now() }); }
      catch (e) { if (e instanceof KundenterminFehler) throw new ApiError(400, e.message); throw e; }
      this._privatSchreiben(file, d);
      audit({ actor, action: 'liefertermin-absprache', orderId: String(payload.orderId), zurueck: payload.zurueck === true });
      merke(benutzer, actor, 'Liefertermin', `${payload.orderId}: ${payload.zurueck ? 'zurückgenommen' : Object.keys(payload.felder || {}).join(', ')}`);
      return { ok: true, eintrag };
    },
    async akquiseAendern(payload = {}, benutzer = null) {
      const q = this._akquiseQuelle();
      const id = akquiseId(payload.id);
      if (!id || id !== payload.id) throw new ApiError(400, 'Unbekannte Firma.');
      let csv;
      try { csv = fs.readFileSync(q.csv, 'utf8'); } catch { throw new ApiError(409, 'Die Firmenliste fehlt auf diesem Rechner.'); }
      if (!leseAkquiseCsv(csv).some(f => f.id === id)) throw new ApiError(400, 'Unbekannte Firma.');
      const stand = this._akquiseStand(q.status);
      const heute = kalendertag(now());
      let neu;
      try { neu = wendeAenderungAn(stand[id] || { status: 'neu' }, payload, heute); } catch (e) { throw new ApiError(400, e.message); }
      neu.von = benutzer?.kuerzel || benutzer?.name || neu.von || '';
      // Wer angeschrieben hat, bleibt stehen - die Fortschrittszeile nennt die Namen.
      if (neu.status === 'angeschrieben' && (stand[id]?.status || 'neu') === 'neu') neu.angeschriebenVon = benutzer?.name || benutzer?.kuerzel || '';
      stand[id] = neu;
      fs.mkdirSync(path.dirname(q.status), { recursive: true });
      const tmp = `${q.status}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ firmen: stand }, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, q.status);
      return { ok: true, firma: { id, ...neu } };
    },

    /**
     * Ausschreibungen-Uebersicht: liest bei JEDEM Abruf frisch, ohne KI. status.json (Suchlauf) plus
     * je Ordner den Kopfblock der CHECKLISTE.md ($TP_PRIVAT_DIR/ausschreibungen/). Nur lesend;
     * Zusammenfuehren und Regeln: docs/ai-dashboard/lib/ausschreibungen.mjs.
     */
    async ausschreibungenListe() {
      const dir = path.join(privatDirPath || privatDir(), 'ausschreibungen');
      let eintraege;
      try { eintraege = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) {
        if (e?.code === 'ENOENT') return { verfuegbar: false, hinweis: 'Auf diesem Rechner gibt es noch keine Ausschreibungen (Ordner fehlt).' };
        throw new ApiError(500, `Ordner ausschreibungen nicht lesbar: ${e?.code || e?.message}`);
      }
      const ordner = [];
      for (const e of eintraege.filter(x => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
        let roh;
        try { roh = fs.readFileSync(path.join(dir, e.name, 'CHECKLISTE.md'), 'utf8'); } catch (err) {
          if (err?.code === 'ENOENT') continue; // Ordner ohne Checkliste (z. B. die Bietermappe) ist kein Verfahren
          throw new ApiError(500, `CHECKLISTE.md in ${e.name} nicht lesbar: ${err?.code || err?.message}`);
        }
        ordner.push({ name: e.name, text: roh.slice(0, 6000) }); // der Kopfblock steht ganz oben
      }
      // Kaputtes status.json blockiert die Ordner nicht - die Ansicht sagt dann, dass der Suchlauf fehlt.
      let status = null, statusHinweis = '';
      try { status = this._privatJson(path.join(privatDirPath || privatDir(), 'ausschreibungen', 'status.json'), null); } catch (e) { statusHinweis = e.message; }
      if (!status && !statusHinweis) statusHinweis = 'Der Suchlauf hat noch nie ein Ergebnis geschrieben.';
      const heute = kalendertag(now());
      return { verfuegbar: true, heute, statusHinweis, ...fuehreAusschreibungenZusammen({ ordner, status, heute }) };
    },

    /**
     * Hausverwaltungen (w-154, #1768): Verwaltungen, Objekte, Angebote - von Hand gepflegt,
     * nur hier gespeichert ($TP_PRIVAT_DIR/hausverwaltungen/verwaltungen.json, nächtlich gesichert).
     */
    _hvDatei() {
      return path.join(privatDirPath || privatDir(), 'hausverwaltungen', 'verwaltungen.json');
    },
    async hausverwaltungenListe() {
      const d = this._privatJson(this._hvDatei(), leererHvBestand());
      return { verfuegbar: true, verwaltungen: Array.isArray(d.verwaltungen) ? d.verwaltungen : [] };
    },
    async hausverwaltungenSpeichern(payload = {}, benutzer = null) {
      const file = this._hvDatei();
      // Kaputtes JSON bricht hier ab (_privatJson) - sonst schriebe der Klick eine Datei mit einem Eintrag.
      const bestand = this._privatJson(file, leererHvBestand());
      let r;
      try {
        r = wendeHvAenderungAn(bestand, payload, {
          heute: kalendertag(now()),
          neueId: () => `hv-${randomBytes(5).toString('hex')}`,
          von: benutzer?.name || benutzer?.kuerzel || '',
        });
      } catch (e) { throw new ApiError(400, e.message); }
      this._privatSchreiben(file, r.bestand);
      const wem = r.ergebnis.verwaltung?.name || '';
      const was = { verwaltung: 'Hausverwaltung', objekt: 'Objekt', angebot: 'Angebot' }[r.ergebnis.ebene];
      merke(benutzer, 'Inhaber', `${was} ${r.ergebnis.entfernt ? 'entfernt' : payload.id ? 'geändert' : 'angelegt'}`, wem || null);
      return { ok: true, ...r.ergebnis };
    },

    /**
     * Sonderposten live aus Shopify (operations/lib/sonderposten.mjs). Ohne
     * Zugang derselbe Hinweis wie bei den anderen Quellen; ein Lesefehler wird
     * als Stoerung mit Handlungshinweis gemeldet, nie als leere Liste.
     */
    async sonderpostenListe() {
      let zugang;
      try { zugang = await shopify(); } catch (e) {
        return { verfuegbar: false, fehler: true, hinweis: mitHinweis(String(e?.message || e).split('\n')[0]) };
      }
      if (zugang?.art === 'sammeln') return sonderpostenOhneZugang();
      try {
        const daten = await leseSonderposten(zugang.proxy, { jetzt: now() });
        if (!daten) return sonderpostenOhneZugang();
        return { verfuegbar: true, ...daten, ladenStand: sonderpostenLadenStand(), netzAdresse: sonderpostenNetzAdresse() };
      } catch (e) {
        const msg = String(e?.message || e).split('\n')[0].slice(0, 300);
        console.error(`[sonderposten] ${msg}`);
        return { verfuegbar: false, fehler: true, hinweis: `Shopify war nicht lesbar: ${mitHinweis(msg)}` };
      }
    },

    /**
     * "Im Laden verkauft": Einzelstueck Bestand 1 -> 0 mit Verkaufsangaben,
     * Restrolle (mit laengeM) Bestand minus Laenge x Rollenbreite; jeweils
     * Protokoll und Gegenprobe. `benutzer` kommt aus der Sitzung, nie aus der Anfrage;
     * nur im gemeinsamen Zugang (ohne persoenliches Konto) gilt `verkauftVon` aus dem
     * Dialog. Produkt-ID und inventoryItemId werden gegen den frisch gelesenen Stand
     * geprueft.
     */
    async sonderpostenBestand(payload = {}, benutzer = null) {
      if (benutzer && benutzer.rolle !== 'inhaber') throw new ApiError(403, 'Bestandskorrekturen macht der Inhaber.');
      const persoenlich = Boolean(benutzer?.kuerzel && benutzer?.name);
      const angegeben = String(payload.verkauftVon ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!persoenlich && !angegeben) throw new ApiError(400, 'Bitte angeben, wer den Bestand geprüft hat.', { grund: 'name-fehlt' });
      const wer = persoenlich ? benutzer.name : angegeben;
      const zugang = await shopify();
      if (zugang?.art === 'sammeln') throw new ApiError(503, 'Kein Zugang zu Shopify eingerichtet – nichts geändert.', { grund: 'kein-zugang' });
      let r;
      const { produktId, inventoryItemId, laengeM, erwarteterBestand, operationId } = payload;
      try { r = await korrigiereRollenbestand(zugang.proxy, { produktId, inventoryItemId, laengeM, erwarteterBestand, operationId }); }
      catch (e) {
        if (!(e instanceof SonderpostenFehler)) throw e;
        if (e.extra?.grund === 'unklar') merke(persoenlich ? benutzer : null, wer, 'sonderposten-rollenbestand-unklar', `${payload.produktId} · Vorgang ${payload.operationId} · Ergebnis unklar, Bestand pruefen`);
        throw new ApiError(e.status, e.message, e.extra);
      }
      merke(persoenlich ? benutzer : null, wer, 'sonderposten-rollenbestand', `${r.titel} · gemessen ${r.laengeM} m bei ${r.breiteM} m Breite · physisch ${r.bestandVorher} → ${r.bestandErwartet} m² · ${payload.produktId} · Vorgang ${r.operationId}${r.ok ? '' : ' · Gegenprobe pruefen'}${persoenlich ? '' : ' · Name im gemeinsamen Zugang angegeben'}`);
      return r;
    },

    async sonderpostenVerkauft(payload, benutzer) {
      const { produktId, inventoryItemId, laengeM } = payload || {};
      if (!produktId) throw new ApiError(400, 'produktId ist Pflicht', { missing: ['produktId'] });
      const zugang = await shopify();
      if (zugang?.art === 'sammeln') throw new ApiError(503, 'Kein Zugang zu Shopify eingerichtet – hier kann nichts gebucht werden.', { grund: 'kein-zugang' });
      // Mit persoenlichem Konto zaehlt der Name aus der Sitzung, nie die Anfrage.
      // Im gemeinsamen Zugang (Einzelpasswort, benutzer null) sagt der Dialog,
      // wer verkauft hat - Inhaber 2026-10-10: im Laden bucht die verkaufende
      // Person, und das Protokoll soll sie nennen, nicht "Inhaber".
      // Persoenliches Konto = mit Kuerzel; der Notzugang meldet {name: 'Inhaber', kuerzel: null}.
      const persoenlich = Boolean(benutzer?.kuerzel && benutzer?.name);
      const angegeben = String(payload?.verkauftVon ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!persoenlich && !angegeben) throw new ApiError(400, 'Bitte angeben, wer verkauft hat.', { grund: 'name-fehlt' });
      const wer = persoenlich ? benutzer.name : angegeben;
      const zugangVermerk = persoenlich ? '' : ' · Name im gemeinsamen Zugang angegeben';
      // Im Protokoll steht die verkaufende Person, nicht der Platzhalter "Inhaber" des Notzugangs.
      const protokollBenutzer = persoenlich ? benutzer : null;
      // Restrolle: mit Laenge. Ob das Produkt wirklich eine Rolle ist, prueft
      // verkaufeVonRolle am frisch gelesenen Stand - nicht der Browser.
      if (laengeM !== undefined && laengeM !== null && laengeM !== '') {
        let r;
        try {
          r = await verkaufeVonRolle(zugang.proxy, { produktId: String(produktId), inventoryItemId: inventoryItemId ? String(inventoryItemId) : null, laengeM: Number(laengeM), jetzt: now() });
        } catch (e) {
          if (e instanceof SonderpostenFehler) {
            if (e.extra?.grund === 'unklar') merke(protokollBenutzer, wer, 'sonderposten-rolle-im-laden-verkauft-unklar', `${String(produktId)} · ${laengeM} m · Ergebnis unklar, Bestand pruefen`);
            throw new ApiError(e.status, e.message, e.extra);
          }
          throw e;
        }
        const pruef = r.gegenprobe === 'fehlgeschlagen' ? ' · Gegenprobe nicht lesbar' : (r.ok ? '' : ` · Gegenprobe: Bestand ${r.bestandNachher} statt ${r.bestandErwartet}`);
        merke(protokollBenutzer, wer, 'sonderposten-rolle-im-laden-verkauft', `${r.titel} · ${String(r.laengeM).replace('.', ',')} m = ${r.qm} m² · Bestand ${r.bestandVorher} → ${r.bestandErwartet} m² · ${String(produktId)}${pruef}${r.antwortVerloren ? ' · Antwort verloren, per Lesen bestaetigt' : ''}${zugangVermerk}`);
        return r;
      }
      let ergebnis;
      try {
        ergebnis = await verkaufeImLaden(zugang.proxy, { produktId: String(produktId), inventoryItemId: inventoryItemId ? String(inventoryItemId) : null, verkauftVon: wer, jetzt: now() });
      } catch (e) {
        if (e instanceof SonderpostenFehler) {
          // Ausgang offen: die Bestandsmutation kann angekommen sein. Wer wann
          // gebucht hat, gehoert dann trotzdem ins Protokoll.
          if (e.extra?.grund === 'unklar') merke(protokollBenutzer, wer, 'sonderposten-im-laden-verkauft-unklar', `${String(produktId)} · Ergebnis unklar, Bestand pruefen`);
          throw new ApiError(e.status, e.message, e.extra);
        }
        throw e;
      }
      const gegenprobe = ergebnis.gegenprobe === 'fehlgeschlagen'
        ? ' · Gegenprobe nicht lesbar'
        : (ergebnis.ok ? '' : ` · Gegenprobe: Bestand ${ergebnis.bestandNachher}${ergebnis.onlineGesperrt === false ? ', online nicht gesperrt' : ''}`);
      merke(protokollBenutzer, wer, 'sonderposten-im-laden-verkauft', `${ergebnis.sku || '–'} · ${String(produktId)}${gegenprobe}${ergebnis.antwortVerloren ? ' · Antwort verloren, per Lesen bestaetigt' : ''}${zugangVermerk}`);
      return ergebnis;
    },

    /** Erfuellungen (Sendungen) und Rueckerstattungen je Bestellung. */
    erfuellungListe() {
      const dir = privatDirPath || privatDir();
      const file = path.join(dir, 'erfuellung', 'erfuellung.json');
      const daten = readJsonIfExists(file);
      if (!daten || !Array.isArray(daten.eintraege)) {
        return { verfuegbar: false, quelle: file, hinweis: 'Noch keine Erfuellungsdaten exportiert.', befehl: 'npm run daten:aktualisieren -- --nur bestellungen' };
      }
      return { verfuegbar: true, quelle: file, ...daten };
    },

    /**
     * Stand je lokaler Datenquelle (Lexikon, Bestelluebersicht, Kennzahlen),
     * geschrieben von operations/scripts/aktualisieren.mjs
     * ($TP_PRIVAT_DIR/aktualisierung.json). Liefert rohe Zeitstempel plus
     * eine je Teil vorgerechnete Alters-Einschaetzung - die Oberflaeche
     * (docs/ai-dashboard/app.js, systemHealth()) zeigt daraus "Stand: …" und
     * warnt nach der Grenze je Quelle (lib/datenstand.mjs). Fehlt die Datei (noch nie gelaufen), ist das kein
     * Fehler, nur ein leerer Zustand mit dem Befehl, der sie anlegen wuerde.
     */
    aktualisierung() {
      return { ...leseAktualisierungsstand(), letzterKnopfLauf, arbeitsstand: arbeitsstand(privatDirPath || privatDir()), betrieb: betriebszustand(privatDirPath || privatDir(), { jetzt: now(), gedaechtnisDir }) };
    },

    /**
     * Startet `operations/scripts/aktualisieren.mjs` (npm run daten:aktualisieren)
     * als eigenen Kindprozess - fuer den Knopf "Jetzt aktualisieren" in Heute/
     * Einkauf, damit ein Mitarbeiter nach einem Kundenanruf sofort den
     * aktuellen Stand holen kann, statt auf den naechsten geplanten Lauf zu
     * warten (siehe docs/control-center/ARCHITEKTUR.md Abschnitt 10).
     *
     * Feste Argumentliste (node + Skriptpfad, keine Nutzereingabe) - kein
     * Shell-Einschleusen moeglich. Nur ein Lauf gleichzeitig: ein zweiter
     * Aufruf waehrend eines laufenden Prozesses startet nichts neu und meldet
     * `laeuft: true`. Schlaegt ein Teil fehl (z. B. kein Zugang), bleiben seine
     * Ausgabedatei und sein letzter erfolgreicher Stand erhalten; aktualisieren.mjs
     * vermerkt den Fehlschlag daneben als `letzterFehler` (standNachLauf), kein
     * stiller Fehlschlag.
     */
    aktualisierungStarten() {
      if (aktualisierungLauf) {
        return { gestartet: false, laeuft: true, seit: aktualisierungLauf.seit, hinweis: 'Aktualisierung läuft bereits.' };
      }
      if (!manuellerZugangVorhanden()) {
        throw new ApiError(503, 'Manueller Abruf nicht eingerichtet: Shopify-Zugang fehlt. Bitte den geplanten Export prüfen.');
      }
      const seit = now().toISOString();
      const skript = path.join(root, 'operations', 'scripts', 'aktualisieren.mjs');
      const lauf = { seit, fehler: null, fertig: false };
      aktualisierungLauf = lauf;
      audit({ action: 'aktualisierung-start' });
      // shortcut: Lexikon/Bestand nur ueber den Dienst (stuendlich), bei Bedarf npm run daten:aktualisieren -- --nur lexikon
      // Liste bleibt gleich wie SCHNELLE_TEILE in operations/scripts/sync-dienst.mjs.
      const schnelleTeile = ['bestellungen', 'kennzahlen', 'kunden', 'angebote', 'warenkoerbe'];
      execFileP(process.execPath, [skript, '--nur', schnelleTeile.join(',')], { cwd: root, timeout: 10 * 60_000, maxBuffer: 8 * 1024 * 1024 })
        .then(() => { lauf.fertig = true; })
        .catch(err => {
          lauf.fertig = true;
          // Exit 1 nach vollstaendigem Bericht heisst: einzelne Quellen scheiterten. Das steht
          // je Quelle in aktualisierung.json und im Systemzustand - kein Abbruch des Laufs.
          const ausgabe = String(err?.stdout || '');
          if (!err?.killed && !err?.signal && /^Aktualisierung: /m.test(ausgabe)) {
            const fehlgeschlagen = (ausgabe.match(/: FEHLER · /g) || []).length;
            logFehler('aktualisierung', `Knopf-Lauf seit ${seit}: ${fehlgeschlagen} Quelle(n) fehlgeschlagen (Einzelheiten im Systemzustand)`);
            return;
          }
          // Aus der Fehlerausgabe die Zeile mit der eigentlichen Meldung, nicht die Dateiposition davor.
          const zeilen = String(err?.stderr || '').split('\n').map(z => z.trim()).filter(Boolean);
          const meldung = zeilen.find(z => /^Fehler: |^[A-Za-z]*Error\b/.test(z)) || zeilen[0] || String(err?.message || err).split('\n')[0];
          lauf.fehler = err?.killed || err?.signal
            ? `nach ${Math.round((now() - new Date(seit)) / 1000)} s abgebrochen (${err.signal || 'Zeitlimit'})`
            : meldung.slice(0, 500);
          logFehler('aktualisierung', `Knopf-Lauf seit ${seit} abgebrochen: ${lauf.fehler}`);
        })
        .finally(() => {
          letzterKnopfLauf = { seit, bis: now().toISOString(), fehler: lauf.fehler };
          if (aktualisierungLauf === lauf) aktualisierungLauf = null;
        });
      return { gestartet: true, laeuft: true, seit };
    },

    /**
     * Status fuer den Knopf: laeuft gerade ein Prozess (seit wann), plus der
     * zuletzt geschriebene Stand je Datenquelle (dieselbe Form wie
     * `aktualisierung()`). Wird per Abfrage gepollt (kein Warten im Request).
     */
    aktualisierungStatus() {
      const stand = { ...leseAktualisierungsstand(), letzterKnopfLauf, arbeitsstand: arbeitsstand(privatDirPath || privatDir()), betrieb: betriebszustand(privatDirPath || privatDir(), { jetzt: now(), gedaechtnisDir }) };
      if (aktualisierungLauf) return { ...stand, laeuft: true, seit: aktualisierungLauf.seit };
      return { ...stand, laeuft: false, seit: null };
    },
  };

  function leseAktualisierungsstand() {
    const dir = privatDirPath || privatDir();
    const file = path.join(dir, 'aktualisierung.json');
    const daten = readJsonIfExists(file);
    const manuellVerfuegbar = manuellerZugangVorhanden();
    if (!daten || !daten.teile) {
      return { verfuegbar: false, quelle: file, hinweis: 'Noch kein Lauf von daten:aktualisieren vorhanden.', befehl: 'npm run daten:aktualisieren', manuellVerfuegbar };
    }
    const jetzt = now().getTime();
    const teile = {};
    for (const [teil, roh] of Object.entries(daten.teile)) {
      // Ein Fehlversuch, der AELTER ist als der letzte erfolgreiche Stand derselben Quelle,
      // ist ueberholt: die Daten wurden danach erneuert. Die Datei wird erst beim naechsten
      // Lauf aufgeraeumt - bis dahin warnte die Startseite vor einem behobenen Fehler.
      const stand = ohneUeberholtenFehler(roh);
      const alterMs = stand?.zeitpunkt ? jetzt - new Date(stand.zeitpunkt).getTime() : null;
      // Grenze je Quelle (lib/datenstand.mjs): Bestellungen nach 30 Minuten, Lexikon nach einem Tag.
      teile[teil] = { ...stand, alterMs, grenzeMs: grenzeFuer(teil), veraltet: alterMs === null ? null : alterMs > grenzeFuer(teil) };
    }
    return { verfuegbar: true, quelle: file, aktualisiertAm: daten.aktualisiertAm || null, teile, manuellVerfuegbar };
  }
}

export { STATUS_LABELS };

// Seit Audit Nr. 22 (Tranche 1) in scripts/dashboard-api/ ausgelagert; hier weiter exportiert, damit alle Aufrufer unveraendert bleiben.
export { privatDir, leseFehler, readJsonGecacht, auslaufOffen, produktstatusAusLexikon, rollenbreiteInMetern };
