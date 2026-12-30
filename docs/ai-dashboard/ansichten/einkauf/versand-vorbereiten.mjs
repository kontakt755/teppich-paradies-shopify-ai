/**
 * Einkauf, Reiter "Versand" (#/einkauf?tab=versand): Versand vorbereiten (Inhaber 06.12.2026).
 *
 * Je Bestellung, deren Ware bei uns liegt und die wir selbst verschicken: Kurznummer (V3), Wegvorschlag mit
 * Begruendung (GLS / DHL / GEL / Spedition), Packstuecke ("bitte messen", wo nichts belegt ist) und die fertigen
 * Unterlagen - GLS/DHL als Kopierblock in der Reihenfolge des Portals, GEL/Spedition als Auftragstext mit Entwurf
 * im Gmail-Postfach. Der Mensch macht nur den letzten Klick im Portal und traegt die Sendungsnummer ein; die bucht
 * den Versand ueber denselben Weg wie "An Kunden raus" (Shopify schickt die Kundenmail). Alternativ meldet er sie
 * per Telegram ("V3 GLS 12345678901"). Der Dialog "An Kunden raus" bleibt unveraendert.
 *
 * GLS ueber easyConnect (`k.easyConnect`, nur mit Schalter): kein Kopierblock und kein Abtippen - das Label entsteht in
 * easyConnect, die Paketnummer liest der Dienst aus Shopify. "Label erstellt" ist nicht "verschickt": eingetragen wird
 * erst bei der Uebergabe, und in Shopify bucht dann nur easyConnect (unser Schritt findet dort nichts Offenes mehr).
 *
 * Regeln und Daten: operations/lib/versand-vorbereitung.mjs, GET /api/einkauf/versand-vorbereitung. Hier nur Anzeige.
 */
import { esc, plural, toast } from '../../kern/helfer.mjs';
import { state } from '../../kern/zustand.mjs';
import { fetchEinkauf, orgSchreiben } from '../../kern/api.mjs';
import { render } from '../../kern/render.mjs';
import { istNurLesend } from '../../kern/sitzung.mjs';
import { emptyState } from '../../bausteine/karten.mjs';
import { VERSANDDIENSTE, versandRueckmeldung } from '../../lib/versand.mjs';
import { ladeStandNeu } from './auftragsfluss.mjs';

export const versandVorbereiten = { daten: null, laedt: false, fehler: null };
// Jede Invalidierung zaehlt hoch: eine Antwort, die vor dem Verwerfen losgeschickt wurde, darf den Speicher nicht fuellen.
let generation = 0;

export function ensureVersandVorbereiten() {
  if (versandVorbereiten.daten || versandVorbereiten.laedt) return;
  versandVorbereiten.laedt = true;
  const token = generation;
  fetchEinkauf('/api/einkauf/versand-vorbereitung').then((d) => {
    if (token !== generation) return;
    versandVorbereiten.daten = d;
    versandVorbereiten.laedt = false;
    if (state.route.view === 'einkauf') render();
  });
}

async function neuLaden() {
  verwerfeVersandVorbereiten();
  await ladeStandNeu();
  ensureVersandVorbereiten();
}

const WEG_WORT = { GLS: 'GLS-Paket', DHL: 'DHL (Packstation)', GEL: 'GEL', Spedition: 'Spedition' };

function feldZeile(f) {
  const fehlt = !f.wert;
  return `<tr><th scope="row">${esc(f.label)}</th><td class="${fehlt ? 'vv-fehlt' : ''}">${fehlt ? 'fehlt' : esc(f.wert)}</td>`
    + `<td><button type="button" class="btn btn-sm" data-vv-feld="${esc(f.wert || '')}"${fehlt ? ' disabled' : ''} aria-label="${esc(`${f.label} kopieren`)}">Kopieren</button></td></tr>`;
}

function packText(p) {
  const mass = [p.laengeCm, p.breiteCm, p.hoeheCm].map(v => (v ? String(v).replace('.', ',') : '?')).join(' × ');
  return `${p.art}: ${mass} cm · ${p.gewichtKg ? `${String(p.gewichtKg).replace('.', ',')} kg` : 'Gewicht fehlt'}${p.fehlt.length ? ` – bitte messen: ${p.fehlt.join(', ')}` : ''}`;
}

const endeNr = n => (n && n.length > 4 ? `…${n.slice(-4)}` : n || '');
const EC_STAND = {
  offen: ['Label noch nicht erstellt', 'Die Bestellung steht schon in easyConnect. Dort Gewicht und Maße eintragen und das Label erstellen – die Paketnummer kommt von selbst hierher.'],
  label: ['Label erstellt – noch nicht verschickt', 'Die Paketnummer steht schon in Shopify. Erst eintragen, wenn das Paket an GLS übergeben ist.'],
  unterwegs: ['GLS hat das Paket', 'GLS meldet das Paket als unterwegs. Jetzt als verschickt eintragen.'],
  zugestellt: ['Laut GLS zugestellt', 'Jetzt als verschickt eintragen.'],
};

/** GLS ueber easyConnect: Stand aus Shopify, Knopf erst mit Paketnummer; die Handeingabe bleibt als Ausweg eingeklappt. */
function easyConnectHtml(k, { lesend, portal, handForm }) {
  const ec = k.easyConnect;
  const [titel, text] = EC_STAND[ec.stand] || EC_STAND.offen;
  const nummern = ec.nummern || [];
  const zeile = nummern.length ? `<p class="small">GLS-Paketnummer ${esc(nummern.map(endeNr).join(', '))} (aus Shopify gelesen).</p>` : '';
  const eintragen = lesend || !nummern.length ? '' : `<form class="vv-buchen" data-vv-buchen="${esc(k.orderId)}" data-vv-ids="${esc(JSON.stringify(k.lineItemIds || []))}">`
    + `<input type="hidden" name="nummer" value="${esc(nummern[0])}"><input type="hidden" name="dienst" value="GLS">`
    + `<p class="small muted">Trägt nur hier „verschickt“ ein. In Shopify hat easyConnect die Sendung schon gebucht – es wird nichts doppelt gebucht.</p>`
    + `<p><button type="submit" class="btn${ec.stand === 'label' ? '' : ' btn-primary'}">${ec.stand === 'label' ? 'Paket ist übergeben – als verschickt eintragen' : 'Als verschickt eintragen'}</button></p></form>`;
  const hand = lesend || !handForm ? '' : `<details class="vv-block"><summary>Nummer kommt nicht an? Von Hand eintragen</summary>${handForm}</details>`;
  return `<div class="vv-block"><p class="vv-weg"><strong>Kommt über easyConnect: ${esc(titel)}</strong></p><p class="small">${esc(text)}</p>${zeile}`
    + `${portal ? `<p>${portal}</p>` : ''}${eintragen}</div>${nummern.length ? '' : hand}`;
}

/** Die Karte einer Bestellung. Reine Funktion (testbar ohne DOM). */
export function versandKarteHtml(k, { lesend = false, entwuerfeLink = '' } = {}) {
  const wegName = k.weg?.weg || null;
  const u = k.unterlagen;
  const kopf = `<div class="vv-kopf"><h3><span class="vv-nr">${esc(k.nr)}</span> ${esc(k.bestellung)}</h3>`
    + `<p class="small">${esc(k.kurz || '')}${k.seit ? ` · liegt seit ${esc(String(k.seit).slice(8, 10))}.${esc(String(k.seit).slice(5, 7))}.` : ''}</p></div>`;
  if (!k.bereit) {
    return `<article class="card vv-karte" data-vv-karte="${esc(k.orderId)}">${kopf}<p class="small muted">Noch nicht fertig: ${esc((k.wartetAufWare || []).join(', ') || 'Zuschnitt')}.</p></article>`;
  }
  const weg = wegName
    ? `<p class="vv-weg"><strong>Vorschlag: ${esc(WEG_WORT[wegName] || wegName)}</strong>${k.weg.geschaetzt ? ' <span class="vv-geschaetzt">aus abgeleiteten Maßen – vor dem Buchen messen</span>' : ''}</p><p class="small">${esc(k.weg.grund)}</p>`
    : `<p class="vv-weg"><strong>Noch kein Vorschlag</strong></p><p class="small">${esc(k.weg?.grund || 'Maße fehlen.')}</p>`;
  // Je Sendung ein Auftragsweg: laeuft sie ueber das GEL-Portal, steht das hier statt Auftragstext und Entwurf.
  const gel = k.gel?.text ? `<p class="notice warn small">${esc(k.gel.text)}${k.gel.entwurf && entwuerfeLink ? ` <a href="${esc(entwuerfeLink)}" target="_blank" rel="noopener noreferrer">Entwürfe öffnen</a>` : ''}</p>`
    + `${k.gel.mail && !lesend ? `<p class="vv-aktionen"><button type="button" class="btn btn-sm" data-vv-mail-aufheben="${esc(k.orderId)}" data-vv-am="${esc(k.gel.mail.am || '')}" data-vv-art="${esc(k.gel.mail.art)}">Nicht per Mail beauftragt – im GEL-Portal anlegen</button></p>` : ''}`
    + `${k.gel.vermerk ? `<p class="small muted">${esc(k.gel.vermerk)}</p>` : ''}` : '';
  const teil = k.vollstaendig ? '' : `<p class="notice warn small">Nur ein Teil ist da – gebucht wird nur dieser Teil${k.wartetAufWare?.length ? ` (es fehlt: ${esc(k.wartetAufWare.join(', '))})` : ''}.</p>`;
  const packs = `<ul class="vv-packs small">${(k.packstuecke || []).map(p => `<li>${esc(packText(p))}</li>`).join('')}</ul>`;
  const kopier = u?.kopierBlock
    ? `<details class="vv-block"${['GLS', 'DHL', null].includes(wegName) ? ' open' : ''}><summary>Felder für das ${esc(wegName === 'DHL' ? 'DHL' : 'GLS')}-Portal</summary>`
      + `<div class="table-scroll"><table class="vv-felder"><tbody>${u.kopierBlock.felder.map(feldZeile).join('')}</tbody></table></div>`
      + `${u.kopierBlock.hinweise.map(h => `<p class="notice warn small">${esc(h)}</p>`).join('')}`
      + `<textarea class="vv-text" readonly rows="${u.kopierBlock.felder.length + 1}" aria-label="Alle Felder als Text">${esc(u.kopierBlock.text)}</textarea>`
      + `${lesend ? '' : `<p><button type="button" class="btn btn-sm" data-vv-kopieren="${esc(k.orderId)}" data-vv-weg="${esc(wegName || 'GLS')}" data-vv-art="felder">Alles kopieren</button></p>`}</details>`
    : '';
  const sped = u?.spedition
    ? `<details class="vv-block"${['GEL', 'Spedition'].includes(wegName) ? ' open' : ''}><summary>Auftragstext für ${esc(wegName === 'GEL' ? 'GEL' : 'die Spedition')}</summary>`
      + `${u.spedition.fehlt.length ? `<p class="notice warn small">Noch ergänzen: ${esc(u.spedition.fehlt.join(', '))}.</p>` : ''}`
      + `<textarea class="vv-text" readonly rows="14" aria-label="Auftragstext">${esc(u.spedition.text)}</textarea>`
      + `${lesend ? '' : `<p class="vv-aktionen"><button type="button" class="btn btn-sm" data-vv-kopieren="${esc(k.orderId)}" data-vv-weg="${esc(wegName)}">Text kopieren</button> `
        + `${k.entwurf ? `<a class="btn btn-sm" href="${esc(entwuerfeLink)}" target="_blank" rel="noopener noreferrer" data-vv-entwurf-offen="${esc(k.orderId)}">Entwurf öffnen</a>`
          : u.auftragsmailDa ? `<button type="button" class="btn btn-sm" data-vv-entwurf="${esc(k.orderId)}">${k.aelterEntwurf ? 'Neuen Entwurf anlegen' : 'Entwurf anlegen'}</button>${k.aelterEntwurf ? ' <span class="small muted">Der ältere Entwurf im Postfach passt nicht mehr (Ware oder Abholtag geändert) – bitte löschen.</span>' : ''}` : '<span class="small muted">Adresse der Spedition noch nicht hinterlegt – Text kopieren.</span>'}</p>`}</details>`
    : '';
  const portal = k.portal ? `<a class="btn btn-sm" href="${esc(k.portal)}" target="_blank" rel="noopener noreferrer">${k.easyConnect ? 'easyConnect öffnen' : `${esc(wegName)}-Portal öffnen`}</a>` : '';
  const dienste = VERSANDDIENSTE.map(d => `<option${d === wegName ? ' selected' : ''}>${esc(d)}</option>`).join('');
  const buchen = lesend ? '' : `<form class="vv-buchen" data-vv-buchen="${esc(k.orderId)}" data-vv-ids="${esc(JSON.stringify(k.lineItemIds || []))}">`
    + `<div class="vs-sendung"><div class="field"><label for="vvN-${esc(k.nr)}">Sendungsnummer</label><input id="vvN-${esc(k.nr)}" name="nummer" autocomplete="off" maxlength="60" required placeholder="aus dem Portal"></div>`
    + `<div class="field"><label for="vvD-${esc(k.nr)}">Versanddienst</label><select id="vvD-${esc(k.nr)}" name="dienst">${dienste}</select></div></div>`
    + `<p class="small muted">Bucht in Shopify als versendet – der Kunde bekommt die Versandmail von Shopify. Per Telegram: „${esc(k.nr)} ${esc(wegName === 'Spedition' ? 'Spedition' : wegName || 'GLS')} Nummer“.</p>`
    + `<p><button type="submit" class="btn btn-primary">Als versendet buchen</button> ${k.easyConnect ? '' : portal}</p></form>`;
  if (k.easyConnect) return `<article class="card vv-karte" data-vv-karte="${esc(k.orderId)}">${kopf}${weg}${gel}${teil}${packs}${easyConnectHtml(k, { lesend, portal, handForm: buchen })}</article>`;
  return `<article class="card vv-karte" data-vv-karte="${esc(k.orderId)}">${kopf}${weg}${gel}${teil}${packs}${kopier}${sped}${buchen}</article>`;
}

/** Der ganze Reiter. Reine Funktion; `daten` ist die Antwort von GET /api/einkauf/versand-vorbereitung (oder null). */
export function versandVorbereitenHtml(daten, { lesend = false } = {}) {
  if (!daten) return '<section class="card"><p role="status">Versand wird geladen …</p></section>';
  if (!daten.verfuegbar) return emptyState(daten.hinweis || 'Bestelldaten nicht verfügbar.', 'Ohne Bestelldaten gibt es nichts vorzubereiten. Der Hinweis oben sagt, was fehlt.');
  const bereit = daten.kandidaten.filter(k => k.bereit);
  const bald = daten.kandidaten.filter(k => !k.bereit);
  const kopf = bereit.length
    ? `<p class="sub">${esc(plural(bereit.length, 'Bestellung ist', 'Bestellungen sind'))} versandbereit. Wegvorschlag und Unterlagen stehen fertig; im Portal bleibt nur der letzte Klick.</p>`
    : '<p class="sub">Gerade ist nichts versandbereit. Sobald Ware bei uns angekommen oder zugeschnitten ist, steht sie hier.</p>';
  return `<section class="vv" aria-labelledby="vvTitel"><div class="heute-geschaeft-kopf"><h2 id="vvTitel">Versand vorbereiten</h2>${kopf}`
    + `${daten.tarifVorhanden ? '' : '<p class="notice warn small">Die privaten Versandtarife fehlen auf diesem Rechner – Vorschläge nur nach Länge und Gewicht, ohne Kosten.</p>'}</div>`
    + `${bereit.map(k => versandKarteHtml(k, { lesend, entwuerfeLink: daten.entwuerfeLink })).join('')}`
    + `${bald.length ? `<details class="vv-bald"><summary>${esc(plural(bald.length, 'Bestellung wird bald fertig', 'Bestellungen werden bald fertig'))}</summary>${bald.map(k => versandKarteHtml(k, { lesend })).join('')}</details>` : ''}`
    + '<p class="small muted">Gekauft oder gesendet wird hier nie etwas: Etikett im Portal und Mail an die Spedition löst ein Mensch aus.</p></section>';
}

export function viewVersandVorbereiten() {
  ensureVersandVorbereiten();
  return versandVorbereitenHtml(versandVorbereiten.daten, { lesend: istNurLesend() });
}

async function kopiere(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

async function markiere(orderId, art, weg) {
  let r = null;
  try {
    r = await orgSchreiben('/api/einkauf/auftragsstatus', { aktion: 'versandVorbereitet', orderId, art, weg });
  } catch (e) {
    // Kopierter Auftragstext sperrt den Upload ins GEL-Portal: ohne Vermerk droht ein zweiter Auftrag. Sonst nur Anzeige.
    if (art === 'kopiert') toast(`Kopiert, aber nicht vermerkt (${e.message}). Bitte noch einmal kopieren, bevor die Mail rausgeht.`, 'crit', { dauer: 9000 });
  }
  // Die Seite war veraltet: warnen und die aktuelle Karte zeigen.
  if (r?.warnung) { toast(r.warnung, 'warn', { dauer: 15000 }); await neuLaden(); }
}

async function buchen(form) {
  const orderId = form.dataset.vvBuchen;
  const daten = new FormData(form);
  const nummer = String(daten.get('nummer') || '').trim();
  if (!nummer) { toast('Bitte die Sendungsnummer eintragen.', 'warn'); return; }
  let ids = [];
  try { ids = JSON.parse(form.dataset.vvIds || '[]'); } catch { ids = []; }
  const rumpf = { aktion: 'schritt', orderId, schritt: 'raus', lineItemIds: ids, versand: { sendungsnummer: nummer, versanddienst: String(daten.get('dienst') || '') || null, benachrichtigen: true } };
  const knopf = form.querySelector('[type=submit]');
  knopf.disabled = true;
  try {
    let antwort;
    try {
      antwort = await orgSchreiben('/api/einkauf/auftragsstatus', rumpf);
    } catch (e) {
      const d = e.daten?.doppelteSendung;
      // Wie im Dialog "An Kunden raus": eine doppelte Nummer wird nur nach ausdruecklicher Bestaetigung gebucht.
      if (e.status === 409 && d && window.confirm(`Die Nummer ${d.nummer} steht schon an ${d.bestellungen.join(', ')}. Jedes Paket hat seine eigene Nummer. Trotzdem buchen?`)) {
        antwort = await orgSchreiben('/api/einkauf/auftragsstatus', { ...rumpf, versand: { ...rumpf.versand, trotzDoppelt: true } });
      } else throw e;
    }
    const r = versandRueckmeldung('Als verschickt eingetragen', antwort.shopify);
    toast(r.text, r.ton, { dauer: r.ton ? 9000 : 5000 });
    await neuLaden();
  } catch (e) {
    toast(`Nicht gebucht: ${e.message}`, 'crit');
    knopf.disabled = false;
  }
}

/** Klicks dieses Reiters. Gibt true zurueck, wenn der Klick damit erledigt ist. */
export function versandVorbereitenKlick(e) {
  const feld = e.target.closest?.('[data-vv-feld]');
  if (feld) { kopiere(feld.dataset.vvFeld).then(ok => toast(ok ? 'Kopiert' : 'Kopieren nicht möglich – bitte von Hand markieren', ok ? '' : 'warn')); return true; }
  const alles = e.target.closest?.('[data-vv-kopieren]');
  if (alles) {
    const text = alles.closest('details')?.querySelector('textarea')?.value || '';
    kopiere(text).then((ok) => { toast(ok ? 'Kopiert' : 'Kopieren nicht möglich – bitte von Hand markieren', ok ? '' : 'warn'); if (ok) markiere(alles.dataset.vvKopieren, alles.dataset.vvArt || 'kopiert', alles.dataset.vvWeg); });
    return true;
  }
  const auf = e.target.closest?.('[data-vv-mail-aufheben]');
  if (auf) {
    const entwurfDa = auf.dataset.vvArt === 'entwurf';
    if (!window.confirm(`Ist sicher keine Mail an die Spedition gegangen? Bitte vorher unter „Gesendet“ nachsehen.${entwurfDa ? ' Den Entwurf im Postfach bitte löschen.' : ''}\n\nDanach wird die Sendung von selbst im GEL-Portal angelegt. Ist doch schon eine Mail raus, kommt die Spedition zweimal.`)) return true;
    auf.disabled = true;
    orgSchreiben('/api/einkauf/auftragsstatus', { aktion: 'versandMailAufheben', orderId: auf.dataset.vvMailAufheben, am: auf.dataset.vvAm || null })
      .then(() => { toast('Vermerkt. Die Sendung wird jetzt im GEL-Portal angelegt, sobald alles da ist.'); return neuLaden(); })
      .catch((err) => { toast(err.message, 'crit'); auf.disabled = false; });
    return true;
  }
  const entwurf = e.target.closest?.('[data-vv-entwurf]');
  if (entwurf) {
    e.preventDefault();
    entwurf.disabled = true;
    orgSchreiben('/api/einkauf/auftragsstatus', { aktion: 'versandEntwurf', orderId: entwurf.dataset.vvEntwurf })
      .then(() => { toast('Entwurf liegt im Postfach – prüfen und selbst senden.'); return neuLaden(); })
      .catch((err) => { toast(err.message, 'crit'); entwurf.disabled = false; });
    return true;
  }
  if (e.target.closest?.('[data-vv-entwurf-offen]')) { markiere(e.target.closest('[data-vv-entwurf-offen]').dataset.vvEntwurfOffen, 'entwurf', 'GEL'); return false; }
  return false;
}

export function versandVorbereitenAbsenden(e) {
  const form = e.target.closest?.('[data-vv-buchen]');
  if (!form) return false;
  e.preventDefault();
  void buchen(form);
  return true;
}

export function verwerfeVersandVorbereiten() { generation += 1; versandVorbereiten.daten = null; versandVorbereiten.laedt = false; }
if (typeof window !== 'undefined') {
  window.addEventListener('tp-sitzung-beendet', verwerfeVersandVorbereiten);
  // Statuswechsel in anderen Reitern (ladeStandNeu): Ware angekommen oder verschickt - die Versandliste ist veraltet.
  window.addEventListener('tp-auftragsstand-geaendert', verwerfeVersandVorbereiten);
}
