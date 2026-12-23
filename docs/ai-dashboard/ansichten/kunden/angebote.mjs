/**
 * Kunden, Reiter "Angebote" (Entwurfsbestellungen) und "Warenkoerbe" (liegengeblieben).
 * Beides ist Geld, das schon im Haus war - ein Mitarbeiter soll
 * sehen, wer wartet, worauf, und wie er denjenigen erreicht.
 */
import { state } from '../../kern/zustand.mjs';
import { esc, fmtDate, fmtDateTime, geldText, toast } from '../../kern/helfer.mjs';
import { fetchEinkauf } from '../../kern/api.mjs';
import { render } from '../../kern/render.mjs';
import { emptyState, stoerungState } from '../../bausteine/karten.mjs';
import { istNurLesend } from '../../kern/sitzung.mjs';
import { angebotAdminLink, angebotNachricht, angebotVollstaendig, whatsappLink } from '../../lib/angebot-nachricht.mjs';
import { kunden } from './gemeinsam.mjs';
import { lexwareKennzahlen, LEXWARE_SORTIERUNG } from '../../lib/lexware-kennzahlen.mjs';
import { NACHFASS_KNOEPFE, NACHFASS_LABEL, nachfassFaelligZahl, nachfassMailLink, telefonLink } from '../../lib/angebote-nachfassen.mjs';

export function ensureKundenAngebote() {
  if (kunden.angebote || kunden.loadingAngebote) return;
  kunden.loadingAngebote = true;
  fetchEinkauf('/api/angebote/liste').then(d => {
    kunden.angebote = d; kunden.loadingAngebote = false;
    if (['heute', 'kunden'].includes(state.route.view)) render();
  });
}

// "Angebote nachfassen": Inhaber und Mitarbeiter (Inhaber 23.12.2026, mit Betraegen); "lesen" bekommt vom Server 403.
function darfLexware() { const r = state.session?.benutzer?.rolle; return !r || r === 'inhaber' || r === 'mitarbeiter'; }

export function ensureLexwareAngebote() {
  if (!darfLexware() || kunden.lexware || kunden.loadingLexware) return;
  kunden.loadingLexware = true;
  fetchEinkauf('/api/angebote/lexware').then(d => {
    kunden.lexware = d; kunden.loadingLexware = false;
    if (['heute', 'kunden'].includes(state.route.view)) render();
  });
}

/**
 * Zahl am Reiter und auf "Heute": Kunden, bei denen heute Nachfassen dran ist (dieselbe Menge wie
 * "Heute anrufen" darunter). Aelter als 60 Tage zaehlt nicht mit - das ist eine eigene Entscheidung.
 */
export function lexwareFaelligAnzahl() {
  return nachfassFaelligZahl(kunden.lexware)?.faellig || 0;
}

const tageKurz = n => `${n} ${n === 1 ? 'Tag' : 'Tagen'}`;

function vermerkText(v) {
  if (v.status === 'offen') return '';
  const wer = v.vermerkVon ? ` von ${esc(v.vermerkVon)}` : '';
  const wann = v.vermerkAm ? `, ${esc(fmtDateTime(v.vermerkAm))}` : '';
  return `<div class="small muted">${esc(NACHFASS_LABEL[v.status] || v.status)}${wer}${wann}</div>`;
}

/** Eine Zeile je Kunde: wer, wie alt, wie gross, anrufen oder Mail vorbereiten, Vermerk setzen. */
function nachfassZeile(v) {
  const tel = telefonLink(v.telefon);
  const mail = nachfassMailLink(v);
  const weitere = v.weitere.length ? ` <span class="small muted">+${v.weitere.length} weitere (${esc(v.weitere.join(', '))})</span>` : '';
  const kontakt = [
    tel ? `<a class="btn btn-sm" href="${esc(tel)}">Anrufen ${esc(v.telefon)}</a>` : '',
    mail ? `<a class="btn btn-sm" href="${esc(mail)}" title="Öffnet Ihr Mailprogramm mit fertigem Text. Abschicken tun Sie selbst.">E-Mail vorbereiten</a>` : '',
    v.url ? `<a class="btn btn-sm btn-ghost" href="${esc(v.url)}" target="_blank" rel="noopener">In Lexware öffnen ↗</a>` : '',
  ].filter(Boolean).join('');
  const ohneKontakt = !tel && !mail ? '<div class="small muted">Telefon und E-Mail stehen im Angebot in Lexware.</div>' : '';
  const knoepfe = istNurLesend() ? '' : NACHFASS_KNOEPFE.map(s => `<button type="button" class="btn btn-sm${v.status === s ? ' btn-primary' : ' btn-ghost'}" data-lexware-nachfass="${esc(v.id)}" data-status="${s}" aria-pressed="${v.status === s}">${esc(NACHFASS_LABEL[s])}</button>`).join('');
  return `<div class="row nachfass-zeile">
    <div>
      <div class="t">${esc(v.kunde || 'ohne Kundennamen')} · ${esc(v.nummer)}${weitere}</div>
      <div class="m">seit ${esc(tageKurz(v.alterTage))} offen · Angebot vom ${esc(fmtDate(v.datum))} · ${esc(geldText(v))} brutto</div>
      ${vermerkText(v)}${ohneKontakt}
    </div>
    <div class="r nachfass-kontakt">${kontakt}</div>
    ${knoepfe ? `<div class="r nachfass-knoepfe">${knoepfe}</div>` : ''}
  </div>`;
}

const sortiereVorgaenge = (liste, nach) => [...liste].sort(nach === 'betrag'
  ? (a, b) => b.betrag - a.betrag || b.alterTage - a.alterTage
  : (a, b) => b.alterTage - a.alterTage || b.betrag - a.betrag);

function gruppe(titel, liste, { offen = false, leer = '' } = {}) {
  if (!liste.length) return leer ? `<h3 class="nachfass-titel">${esc(titel)}</h3>${emptyState(leer, '')}` : '';
  const zeilen = `<div class="rows">${liste.map(nachfassZeile).join('')}</div>`;
  if (offen) return `<h3 class="nachfass-titel">${esc(titel)} <span class="badge gap">${liste.length}</span></h3>${zeilen}`;
  return `<details class="nachfass-gruppe"><summary>${esc(titel)} (${liste.length})</summary>${zeilen}</details>`;
}

/**
 * Offene Lexware-Angebote nachfassen (w-351, Paket Nachfassen 23.12.2026): je Kunde das hoechste
 * offene Angebot, ab Tag 7 anrufen, ab Tag 14 noch einmal, aelter als 60 Tage gesammelt zum
 * Entscheiden. Vermerke bleiben im Control Center; in Lexware wird nichts geaendert.
 */
function lexwareBlock() {
  if (!darfLexware()) return '';
  ensureLexwareAngebote();
  const d = kunden.lexware;
  if (!d && kunden.loadingLexware) return `<div class="empty">Lade Lexware-Angebote …</div>`;
  if (d?.fehler) return stoerungState(d, 'Die Lexware-Angebote');
  if (!d || !d.verfuegbar) return emptyState('Noch keine Lexware-Angebote abgerufen.', d?.hinweis || '');
  const sortierung = state.route.params.get('las') === 'betrag' ? 'betrag' : 'alter';
  const vorgaenge = sortiereVorgaenge(d.vorgaenge || [], sortierung);
  const je = stufe => vorgaenge.filter(v => v.stufe === stufe);
  const faellig = je('faellig');
  return `
    <h2 style="margin:0 0 6px">Angebote nachfassen</h2>
    <p class="small muted" style="margin:0 0 10px">Hier stehen die offenen Angebote aus Lexware, je Kunde das höchste (Stand ${esc(fmtDateTime(d.stand))}). Ab 7 Tagen ohne Rückmeldung anrufen, ab 14 Tagen noch einmal. Was Sie hier vermerken, ändert in Lexware nichts.</p>
    ${lexwareKennzahlZeile(d, sortierung)}
    ${gruppe('Heute anrufen', faellig, { offen: true, leer: 'Heute ist bei keinem Kunden Nachfassen dran.' })}
    ${gruppe('Älter als 60 Tage – entscheiden: anrufen oder abschreiben', je('entscheiden'))}
    ${gruppe('Wartet oder noch nicht dran', [...je('wartet'), ...je('spaeter')])}
    ${gruppe('Abgeschlossen (kein Interesse)', je('abgeschlossen'))}`;
}

const tageText = n => `${n} ${n === 1 ? 'Tag' : 'Tagen'}`;

/**
 * Eine ruhige Zeile ueber der Liste (w-486): wie viel liegt offen, wie alt, wie oft wird
 * aus einem Angebot ein Auftrag. Die Zahl "heute dran" steht schon im Satz darueber.
 */
function lexwareKennzahlZeile(d, sortierung) {
  const k = lexwareKennzahlen(d);
  if (!k || !k.offen) return '';
  const teile = [
    `${k.offen} offen${d.vorgaenge?.length ? ` bei ${d.vorgaenge.length} ${d.vorgaenge.length === 1 ? 'Kunde' : 'Kunden'}` : ''}, zusammen ${geldText({ betrag: k.summe })}`,
    k.mittelTage !== null ? `im Schnitt seit ${tageText(k.mittelTage)}` : null,
    k.aeltesteTage !== null ? `ältestes seit ${tageText(k.aeltesteTage)}` : null,
    k.quote !== null ? `Abschlussquote ${k.quote} % (12 Monate: ${k.angenommen} angenommen, ${k.abgelehnt} abgelehnt)` : null,
  ].filter(Boolean);
  const knoepfe = Object.entries(LEXWARE_SORTIERUNG).map(([wert, text]) =>
    `<button type="button" class="btn btn-sm${sortierung === wert ? ' btn-primary' : ' btn-ghost'}" data-param="las" data-value="${wert === 'alter' ? '' : wert}" aria-pressed="${sortierung === wert}">${esc(text)}</button>`).join('');
  return `<div class="small" style="display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;margin:0 0 10px">
    <span>${esc(teile.join(' · '))}</span><span style="display:flex;gap:6px">${knoepfe}</span></div>`;
}

async function lexwareNachfassSetzen(id, status) {
  try {
    const r = await fetch('/api/angebote/lexware', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, status }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(`Fehler: ${j.error || r.status}`, 'crit'); return; }
    // Faelligkeit rechnet der Server; neu laden statt im Browser nachrechnen.
    kunden.lexware = null;
    ensureLexwareAngebote();
    toast(`Vermerkt: ${NACHFASS_LABEL[status]}`);
  } catch (e) { toast(`Fehler: ${e.message}`, 'crit'); }
}

export function lexwareKlick(e) {
  const b = e.target.closest('[data-lexware-nachfass]');
  if (!b) return false;
  e.preventDefault();
  lexwareNachfassSetzen(b.dataset.lexwareNachfass, b.dataset.status);
  return true;
}

export function ensureKundenWarenkoerbe() {
  if (kunden.warenkoerbe || kunden.loadingWarenkoerbe) return;
  kunden.loadingWarenkoerbe = true;
  fetchEinkauf('/api/warenkoerbe/liste').then(d => {
    kunden.warenkoerbe = d; kunden.loadingWarenkoerbe = false;
    if (['heute', 'kunden'].includes(state.route.view)) render();
  });
}

/** Wie lange liegt das schon? Alter in Tagen, ab 14 Tagen hervorgehoben. */
function liegtSeit(iso) {
  if (!iso) return '';
  const tage = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (!Number.isFinite(tage)) return '';
  const text = tage === 0 ? 'heute' : tage === 1 ? 'seit gestern' : `seit ${tage} Tagen`;
  return tage >= 14 ? `<span class="badge gap">${esc(text)}</span>` : `<span class="small muted">${esc(text)}</span>`;
}

function kontaktZeile(k) {
  const teile = [];
  if (k.email) teile.push(`<a href="mailto:${esc(k.email)}">${esc(k.email)}</a>`);
  if (k.telefon) teile.push(`<a href="tel:${esc(String(k.telefon).replace(/\s/g, ''))}">${esc(k.telefon)}</a>`);
  return teile.length ? teile.join(' · ') : '<span class="muted">keine Kontaktdaten hinterlegt</span>';
}

function positionenKurz(positionen) {
  const liste = (positionen || []).map(p => `${p.menge}× ${p.titel}${p.variante ? ` (${p.variante})` : ''}`);
  if (!liste.length) return '<span class="muted">keine Positionen</span>';
  return esc(liste.slice(0, 3).join(' · ')) + (liste.length > 3 ? ` <span class="muted">+${liste.length - 3} weitere</span>` : '');
}

function betragText(betrag, waehrung) {
  return geldText({ betrag, waehrung });
}

/** Antwort per WhatsApp: Text und Link kommen fertig, abschicken tut immer der Mitarbeiter. */
function whatsappKnoepfe(a, konto) {
  if (!ANGEBOT_OFFEN.has(a.status) || istNurLesend() || !angebotVollstaendig(a)) return '';
  const admin = angebotAdminLink(a.id);
  const adminKnopf = admin ? `<a class="btn btn-sm" href="${esc(admin)}" target="_blank" rel="noopener" title="Nach dem Geldeingang dort als bezahlt markieren">In Shopify öffnen ↗</a>` : '';
  const text = angebotNachricht(a, konto);
  // Eigene Zeile ueber die volle Breite: rechts neben dem Text quetschten vier Knoepfe die Kundenangaben.
  const zeile = inhalt => `<div class="r" style="grid-column:1 / -1">${inhalt}</div>`;
  if (!text) return adminKnopf && zeile(adminKnopf);
  const link = whatsappLink(a.telefon, text);
  return zeile(`${a.versandEingetragen ? '' : '<span class="small muted">Kein Versand im Angebot eingetragen. Betrag vor dem Senden prüfen.</span>'}
      ${link ? `<a class="btn btn-sm" href="${esc(link)}" target="_blank" rel="noopener">In WhatsApp öffnen ↗</a>` : ''}
      <button type="button" class="btn btn-sm" data-kopiertext="${esc(text)}">Text kopieren</button>
      ${adminKnopf}`);
}

function angebotZeile(a, konto) {
  return `<div class="row">
    <div>
      <div class="t">${esc(a.nummer)} · ${esc(a.kunde || 'ohne Kundennamen')} ${liegtSeit(a.erstelltAm)}</div>
      <div class="m">${positionenKurz(a.positionen)}</div>
      <div class="small">${kontaktZeile(a)}</div>
    </div>
    <div class="r">
      <div class="t">${betragText(a.betrag, a.waehrung)}</div>
      <div class="m">${esc(ANGEBOT_STATUS_TEXT[a.status] || a.status || 'Status unbekannt')}</div>
      ${a.rechnungUrl ? `<a class="btn btn-sm" href="${esc(a.rechnungUrl)}" target="_blank" rel="noopener">Angebot öffnen ↗</a>` : ''}
    </div>
    ${whatsappKnoepfe(a, konto)}
  </div>`;
}

// Offen heisst: der Kunde wartet. Ein verschicktes Angebot (INVOICE_SENT) ist
// genauso offen wie ein angelegtes - es lag sonst im zugeklappten Block
// "erledigte Angebote" (operations/lib/angebote.mjs zaehlt beide als offen).
const ANGEBOT_OFFEN = new Set(['OPEN', 'INVOICE_SENT']);
const ANGEBOT_STATUS_TEXT = {
  OPEN: 'offen – Kunde wartet',
  INVOICE_SENT: 'Angebot verschickt – Kunde hat noch nicht bezahlt',
  COMPLETED: 'in Bestellung umgewandelt',
};

export function viewKundenAngebote() {
  ensureKundenAngebote();
  const d = kunden.angebote;
  if (!d && kunden.loadingAngebote) return `<div class="empty">Lade Angebote …</div>`;
  if (d?.fehler) return stoerungState(d, 'Die Angebote');
  const lexware = lexwareBlock();
  if (!d || !d.verfuegbar) return lexware || emptyState('Noch keine Shop-Angebote abgerufen.', d?.hinweis || '');
  const offen = (d.angebote || []).filter(a => ANGEBOT_OFFEN.has(a.status));
  const rest = (d.angebote || []).filter(a => !ANGEBOT_OFFEN.has(a.status));
  return `${lexware}
    <h2 style="margin:${lexware ? 22 : 0}px 0 6px">Shop-Angebote</h2>
    <p class="small muted" style="margin:0 0 10px">Angebote sind Entwurfsbestellungen aus Shopify. „Offen" heißt: verschickt oder angelegt, aber noch nicht bezahlt – dort wartet jemand auf eine Antwort.</p>
    ${offen.length && !d.kontodaten && !istNurLesend() ? '<p class="notice warn">Für den WhatsApp-Text fehlen die Kontodaten oder die IBAN stimmt nicht. Bitte den Inhaber fragen.</p>' : ''}
    <div class="rows">${offen.length ? offen.map(a => angebotZeile(a, d.kontodaten)).join('') : emptyState('Kein offenes Angebot.', 'Nichts zu tun.')}</div>
    ${rest.length ? `<details style="margin-top:14px"><summary>${rest.length} erledigte Angebote</summary><div class="rows">${rest.map(a => angebotZeile(a, null)).join('')}</div></details>` : ''}`;
}

function warenkorbZeile(w) {
  return `<div class="row">
    <div>
      <div class="t">${esc(w.kunde || 'ohne Namen')} ${liegtSeit(w.zeitpunkt)}${w.nurMuster ? ' <span class="small muted">· nur Muster</span>' : ''}</div>
      <div class="m">${positionenKurz(w.positionen)}</div>
      <div class="small">${kontaktZeile(w)}</div>
    </div>
    <div class="r">
      <div class="t">${betragText(w.wert, w.waehrung)}</div>
      ${w.wiederhergestelltUrl ? `<a class="btn btn-sm" href="${esc(w.wiederhergestelltUrl)}" target="_blank" rel="noopener">Warenkorb öffnen ↗</a>` : '<div class="m">kein Wiederherstellungs-Link</div>'}
    </div>
  </div>`;
}

export function viewKundenWarenkoerbe() {
  ensureKundenWarenkoerbe();
  const d = kunden.warenkoerbe;
  if (!d && kunden.loadingWarenkoerbe) return `<div class="empty">Lade Warenkörbe …</div>`;
  if (d?.fehler) return stoerungState(d, 'Die Warenkörbe');
  if (!d || !d.verfuegbar) return emptyState('Keine Warenkörbe exportiert.', d?.hinweis || 'Daten aktualisieren (braucht den Shopify-Zugang).');
  const liste = [...(d.warenkoerbe || [])].sort((a, b) => (b.wert || 0) - (a.wert || 0));
  const summe = liste.filter(w => !w.nurMuster).reduce((s, w) => s + (w.wert || 0), 0);
  const musterAnzahl = liste.filter(w => w.nurMuster).length;
  return `
    <p class="small muted" style="margin:0 0 10px">Kunden, die den Kauf abgebrochen haben – nach Wert sortiert, zusammen ${geldText({ betrag: summe })}${musterAnzahl ? ` (ohne ${musterAnzahl} reine Musterkörbe)` : ''}. Anrufen oder anschreiben lohnt sich meist bei den obersten.${d.testAusgeblendet ? ` ${d.testAusgeblendet === 1 ? 'Ein Testkauf ist' : `${d.testAusgeblendet} Testkäufe sind`} ausgeblendet.` : ''}</p>
    <div class="rows">${liste.length ? liste.map(warenkorbZeile).join('') : emptyState('Kein liegengebliebener Warenkorb.', '')}</div>`;
}
