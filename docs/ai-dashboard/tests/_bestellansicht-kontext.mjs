/**
 * Namen, die ansichten/kunden/bestellungen.mjs fuer die Bestell-Ampel importiert (04.12.2026) - fuer Tests,
 * die das Ansichtsmodul ohne Importe in einem vm-Kontext laden. Echte Regeln, nur Browserzugriffe sind Stubs.
 * Vor eigene Stubs spreizen (`...bestellAmpelKontext, einkauf: …`), damit ein Test sie ueberschreiben kann.
 */
import { bestellAmpel, handgriffText, hakenUeberfaellig } from '../lib/shop-bestellarbeit.mjs';
import { zusatzGrund, zusatzGruende } from '../lib/bestell-zusatzgruende.mjs';
import { veralteteQuellen } from '../lib/datenstand.mjs';
import { sortiereNachAmpel } from '../lib/kunden-bestellgruppen.mjs';

export const bestellAmpelKontext = Object.freeze({
  bestellAmpel, handgriffText, hakenUeberfaellig, zusatzGrund, zusatzGruende, veralteteQuellen, sortiereNachAmpel,
  belege: { daten: null }, ensureBelege: () => {}, darfAnsicht: () => true, laufStand: () => ({ text: '', ton: '' }),
});
