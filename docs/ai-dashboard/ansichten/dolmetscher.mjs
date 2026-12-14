/**
 * Ansicht "Dolmetscher" (#/dolmetscher, nur Inhaber): die Karte zum WhatsApp-Dolmetscher auf einer eigenen Seite.
 *
 * Die Karte lag bis 14.12.2026 nur auf Kennzahlen; die Seite steht nicht mehr im Menue, also fand sie niemand.
 * Karte und Daten bleiben in insights/dolmetscher.mjs - hier nur die Seite drumherum, nichts doppelt.
 */
import { state } from '../kern/zustand.mjs';
import { emptyState } from '../bausteine/karten.mjs';
import { dolmetscherKarte, ensureDolmetscher } from './insights/dolmetscher.mjs';

export function viewDolmetscher() {
  const lokal = state.capabilities.mode === 'local';
  if (lokal) ensureDolmetscher();
  return `
    <div class="page-head"><div><h1>Dolmetscher</h1><p class="sub">Hier siehst du, ob der WhatsApp-Dolmetscher läuft, was zuletzt zwischen Verkäufern und Abholer hin und her ging und ob die WhatsApp-Vorlagen freigegeben sind.</p></div></div>
    <div class="grid grid-2">
      ${lokal ? dolmetscherKarte() : `<section class="card span-2">${emptyState('Nur am Laden-Rechner verfügbar.', 'Die Angaben zum Dolmetscher gibt es nur in der lokalen Ansicht.')}</section>`}
    </div>`;
}
