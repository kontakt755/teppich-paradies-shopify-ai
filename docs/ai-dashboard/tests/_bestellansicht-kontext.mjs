/**
 * Namen, die ansichten/kunden/bestellungen.mjs fuer die Bestell-Ampel importiert (04.12.2026) - fuer Tests,
 * die das Ansichtsmodul ohne Importe in einem vm-Kontext laden. Echte Regeln, nur Browserzugriffe sind Stubs.
 * Vor eigene Stubs spreizen (`...bestellAmpelKontext, einkauf: …`), damit ein Test sie ueberschreiben kann.
 */
import { bestellAmpel, handgriffText, hakenUeberfaellig } from '../lib/shop-bestellarbeit.mjs';
import { zusatzGrund, zusatzGruende } from '../lib/bestell-zusatzgruende.mjs';
import { veralteteQuellen } from '../lib/datenstand.mjs';
import { sortiereNachAmpel } from '../lib/kunden-bestellgruppen.mjs';
import { abAuskuenfte, abErwartetBis, KUNDE_INFORMIERT_VERMERK, terminSchonMitgeteilt, terminVorbei } from '../lib/ab-termin.mjs';
import { kettelmassBefund } from '../lib/kettel-masspruefung.mjs';
import { lieferzeitAbgleiche, gehtDirekt, terminNachricht } from '../lib/lieferzeit-abgleich.mjs';
import { woerterPassen } from '../lib/namenssuche.mjs';

export const bestellAmpelKontext = Object.freeze({
  bestellAmpel, handgriffText, hakenUeberfaellig, woerterPassen, zusatzGrund, zusatzGruende, veralteteQuellen, sortiereNachAmpel,
  belege: { daten: null }, ensureBelege: () => {}, stornoOhneBestellungHtml: () => '', darfAnsicht: () => true, laufStand: () => ({ text: '', ton: '' }),
  // Lieferzeit laut Auftragsbestaetigung (05.12.2026): echte Regeln; Dialog und Speichern sind Stubs.
  abAuskuenfte, abErwartetBis, kettelmassBefund, KUNDE_INFORMIERT_VERMERK, terminSchonMitgeteilt, terminVorbei, lieferzeitAbgleiche, gehtDirekt, terminNachricht, textDialog: () => {}, setzeSchritt: async () => true, orgSchreiben: async () => ({}), ladeNeu: async () => {},
});
