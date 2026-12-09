/**
 * Einkauf, Reiter "Je Auftrag": jede offene Kundenbestellung als Schritt-Liste
 * (eingegangen -> Lieferantenbestellung vorbereiten -> bestellt -> Ware da -> erledigt).
 *
 * Nichts neu gebaut: die Bestellnachricht kommt aus dem vorhandenen Bestellmail-Dialog
 * (/api/einkauf/bestellmail, hier auf den einen Auftrag gefiltert), "abhaken" ist dessen
 * "Als bestellt markieren", "Ist eingetroffen" der bekannte Auftragsfluss-Knopf. Fuer alles
 * Weitere (An Kunden raus, Versand buchen) fuehrt ein Link in die Lieferanten-Ansicht dieses Auftrags.
 */
import { state } from '../../kern/zustand.mjs';
import { $, esc, fmtDate, plural, toast } from '../../kern/helfer.mjs';
import { istNurLesend } from '../../kern/sitzung.mjs';
import { orgSchreiben } from '../../kern/api.mjs';
import { render } from '../../kern/render.mjs';
import { emptyState, stoerungState } from '../../bausteine/karten.mjs';
import { auftragsAblauf, einordnung, jetztRang, kundenNachricht, nachfrageNachricht, auftragsAmpel, grundZahlen, GRUND_REIHENFOLGE, teilstandText } from '../../lib/auftrags-ablauf.mjs';
import { WARTESCHWELLEN, warteTitel } from '../../lib/ampel.mjs';
import { ampelPlakette, ampelRand } from '../../bausteine/ampel.mjs';
import { textDialog } from '../../bausteine/text-dialog.mjs';
import { preiswarnungHtml } from './belege.mjs';
import { referenzKnopf } from './referenz.mjs';
import { lieferantName as lieferantAnzeige } from '../../lib/einkauf-lieferanten.mjs';
import {
  einkauf, afEintragFuer, aktiveAuftraege, anzeigeWert, kundeUndOrt,
  ensureEinkaufBestellungen, ensureEinkaufAuftragsstatus, ensureEinkaufLieferanten, musterSchrittKnopf,
  selbstKnoepfe, herstellerDirekt,
} from './auftragsfluss.mjs';
import { lieferwegVon, selbstStandText } from '../../lib/lieferweg.mjs';
import { lieferwegPlakette, lieferwegeAuftrag } from '../../bausteine/lieferweg.mjs';
import { kunden } from '../kunden/gemeinsam.mjs';
import { ensureMusterPacken } from '../kunden/muster-packen.mjs';
import { suchwert } from '../../lib/suchverweis.mjs';
import { woerterPassen } from '../../lib/namenssuche.mjs';

function lieferantName(id) {
  return lieferantAnzeige(id, einkauf.lieferanten?.lieferanten || []);
}

const titelVon = p => [anzeigeWert(p.titel || ''), p.farbe].filter(Boolean).join(' · ');

function schrittLeiste(ab) {
  return `<ol class="ab-schritte">${ab.schritte.map((s, i) => `<li class="ab-schritt ab-${s.stand}"${s.stand === 'jetzt' ? ' aria-current="step"' : ''}><span class="ab-nr" aria-hidden="true">${s.stand === 'fertig' ? '✓' : i + 1}</span><span class="ab-text">${esc(s.label)}</span></li>`).join('')}</ol>`;
}

/** Schritt 2: je Lieferant ein Knopf, der die fertige Bestellnachricht fuer genau diesen Auftrag zeigt. */
function vorbereitenHtml(a, ab) {
  const lesend = istNurLesend();
  const knoepfe = ab.lieferanten.map(g => {
    const n = g.positionen.length;
    const wort = g.art === 'muster' ? 'Muster' : 'Artikel';
    return `<div class="ab-lief">
      <div class="ab-lief-text"><strong>${esc(lieferantName(g.lieferant))}</strong> <span class="small muted">· ${plural(n, wort, wort)}</span>
        <div class="small muted">${esc(g.positionen.map(x => titelVon(x.pos)).join(' · '))}</div></div>
      ${lesend ? '' : `<button type="button" class="btn btn-primary btn-sm" data-lf-mail="${esc(g.lieferant)}" data-lf-art="${g.art}" data-lf-auftrag="${esc(a.id)}">Bestellnachricht zeigen</button>`}
    </div>`;
  }).join('');
  // Rot wie "Zuerst klären" je Lieferant: ohne diese Angaben kann niemand bestellen.
  const offen = ab.ungeklaert.length ? `<div class="notice crit ab-ungeklaert"><strong>Ungeklärt – erst klären, nicht raten (${ab.ungeklaert.length}):</strong>
      <ul>${ab.ungeklaert.map(x => `<li>${esc(titelVon(x.pos))} – ${esc(x.fehlt.join(', '))}</li>`).join('')}</ul>
      <span class="small">Fehlende Angaben stehen unter <a href="#/einkauf?tab=produktdaten">Produktdaten</a>.</span></div>` : '';
  const leer = !knoepfe && !offen ? '<p class="small muted">Für diesen Auftrag ist nichts beim Lieferanten zu bestellen.</p>' : '';
  const hinweis = knoepfe ? '<p class="small muted ab-hinweis">Die Nachricht ist fertig ausgefüllt (Artikelnummer, Farbe, Menge, Lieferadresse). Öffnen oder kopieren, selbst abschicken, danach „Als bestellt markieren“ – so ist Schritt 3 abgehakt. Es wird nichts automatisch gesendet.</p>' : '';
  return `${knoepfe ? `<div class="ab-lieferanten">${knoepfe}</div>` : ''}${hinweis}${offen}${leer}`;
}

/**
 * Schritt 4: was unterwegs ist bzw. bei uns liegt. Muster bekommen den gemeinsamen Knopf der
 * Lieferanten-Ansicht ("Alle 3 angekommen" / "Verschicken…"), Ware je Artikel "Ist eingetroffen".
 */
function lieferungHtml(a, ab, e) {
  const lesend = istNurLesend();
  const muster = ab.positionen.filter(x => x.art === 'muster' && x.rang >= 1 && x.rang < 3).map(x => x.pos);
  const ware = ab.unterwegs.filter(x => x.art === 'ware');
  // Hersteller liefert direkt (Lieferweg): bei uns kommt nichts an - "Ist beim Kunden…" (Versand-Dialog, Schritt "raus").
  const zeile = x => {
    const direkt = herstellerDirekt(x.pos, x.eintrag);
    return `<li class="ab-pos"><span>${esc(titelVon(x.pos))} ${lieferwegPlakette(lieferwegVon(x.pos, x.eintrag))}</span>
    ${lesend ? '' : `<button type="button" class="btn btn-sm" data-af-set data-af-order="${esc(x.pos.orderId)}" data-af-item="${esc(x.pos.lineItemId)}" data-af-name="${esc(x.pos.orderName || '')}" data-af-titel="${esc(x.pos.titel || '')}" data-af-farbe="${esc(x.pos.farbe || '')}" data-af-status="${direkt ? 'raus' : 'geliefert'}"${direkt ? ' title="Der Hersteller liefert direkt – bei uns kommt nichts an"' : ''}>${direkt ? 'Ist beim Kunden…' : 'Ist eingetroffen'}</button>`}</li>`;
  };
  const musterHtml = muster.length ? `<div class="ab-pos"><span><span class="small muted">${plural(muster.length, 'Muster', 'Muster')}:</span> ${esc(muster.map(titelVon).join(' · '))}</span>${musterSchrittKnopf(muster)}</div>` : '';
  const wareHtml = ware.length ? `<p class="small muted" style="margin:6px 0 0">Ware unterwegs:</p><ul class="ab-liste">${ware.map(zeile).join('')}</ul>` : '';
  return `${verzugHtml(a, ab, e)}${musterHtml}${wareHtml}${selbstHtml(ab)}${informierenHtml(a, e)}${terminHtml(a)}<p class="small" style="margin:8px 0 0"><a href="#/einkauf?tab=lieferant&auftrag=${encodeURIComponent(a.id)}">Alle Artikel dieses Auftrags bearbeiten →</a></p>`;
}

/** Ware, die wir selbst zuschneiden bzw. packen und verschicken - dieselben Knoepfe wie auf Heute. */
function selbstHtml(ab) {
  const liste = ab.selbst || [];
  if (!liste.length) return '';
  const zeile = x => `<li class="ab-pos"><span>${esc(titelVon(x.pos))} ${lieferwegPlakette(lieferwegVon(x.pos, x.eintrag))} <span class="small muted">${esc(selbstStandText(x.selbst, x.weg, x.eintrag))}</span></span>
    <div class="ab-knoepfe" style="margin-top:0">${selbstKnoepfe(x.pos, x.eintrag)}</div></li>`;
  return `<p class="small muted" style="margin:6px 0 0">Von uns abschicken:</p><ul class="ab-liste">${liste.map(zeile).join('')}</ul>`;
}

/** Muster, die der Lieferant nicht liefern kann: wer, was - weiter geht es in der Packstation. */
function gesperrtHtml(ab) {
  const g = ab.positionen.filter(x => x.gesperrt);
  if (!g.length) return '';
  return `<div class="notice crit ab-aktion"><strong>Muster nicht lieferbar:</strong> ${esc(g.map(x => titelVon(x.pos)).join(' · '))} – Kunde informieren, weiter in der <a href="#/kunden?tab=muster">Packstation</a>.</div>`;
}

const AMPEL_TITEL = {
  blockiert: 'Bestellangaben fehlen – so kann nicht bestellt werden',
  gesperrt: 'Ein Muster kann der Lieferant nicht liefern – Kunde informieren (Packstation)',
  eintragen: 'Umschlag gepackt, aber nicht als verschickt eingetragen – der Kunde hat keine Versandmail',
};

/** Alles da, der Umschlag steht in der Packstation aber nicht unter "Packen": wohin damit. */
function packstationHtml(e) {
  if (e.gruende.includes('eintragen')) return '<div class="notice crit ab-aktion"><strong>Gepackt, nicht eingetragen:</strong> Umschlag zur Post bringen und als verschickt eintragen – in der <a href="#/kunden?tab=muster&amp;mpbereich=gepackt">Packstation</a>.</div>';
  if (e.gruende.includes('packstation')) return '<p class="small ab-aktion">Alle Muster sind da – der Umschlag steht in der <a href="#/kunden?tab=muster&amp;mpbereich=klaeren">Packstation unter „Zu klären“</a>.</p>';
  return '';
}

function auftragKarte({ a, ab, e }) {
  const amp = auftragsAmpel(ab, e);
  const k = kundeUndOrt(a.id);
  const wer = [k.name, k.ort].filter(Boolean).join(' · ');
  const inhalt = preiswarnungHtml(a.id) + gesperrtHtml(ab) + packstationHtml(e) + (ab.jetzt === 'vorbereiten' ? vorbereitenHtml(a, ab) + selbstHtml(ab)
    : ['bestellt', 'lieferung'].includes(ab.jetzt) ? lieferungHtml(a, ab, e)
    : `<p class="small"><a href="#/einkauf?tab=lieferant&auftrag=${encodeURIComponent(a.id)}">Artikel abschließen →</a>${ab.jetzt === 'erledigt' ? referenzKnopf(a) : ''}</p>`);
  const bestellt = ab.bestelltAm && ab.jetzt !== 'vorbereiten' ? `<span class="small muted">bestellt ${esc(fmtDate(ab.bestelltAm))}</span>` : '';
  return `<section class="card ab-karte${ampelRand(amp?.stufe, 'karte')}">
    <div class="ab-kopf"><h3><a href="${esc(a.adminUrl || '')}" target="_blank" rel="noopener" title="In Shopify öffnen">${esc(a.name)} ↗</a>${wer ? ` <span class="ab-kunde">${esc(wer)}</span>` : ''}</h3>
      ${amp ? ampelPlakette(amp.stufe, amp.wort, { titel: AMPEL_TITEL[amp.grund] || warteTitel(amp) }) : ''}
      <span class="small muted">eingegangen ${esc(fmtDate(a.datum))}</span>${bestellt}${lieferwegeAuftrag(a.positionen, afEintragFuer)}</div>
    ${schrittLeiste(ab)}
    <div class="ab-inhalt">${inhalt}</div>
  </section>`;
}

/**
 * Termin beim Kunden (Lieferung/Verlegung): ein Datumsfeld, sonst nichts. Am Vortag steht auf
 * "Heute" das To-do "Kunde an Termin morgen erinnern" mit fertigem Text (lib/todos.mjs).
 */
function terminHtml(a) {
  const t = einkauf.bestellungen?.kundentermine?.[a.id]?.termin || '';
  // Erst nach "Kunde informiert" - vorher gibt es keinen Termin, und Muster-Karten bleiben ruhig.
  if (!t && !informiertFuer(a.id)) return '';
  if (istNurLesend()) return t ? `<p class="small" style="margin:8px 0 0">Termin: ${esc(fmtDate(t))}</p>` : '';
  return `<p class="small ab-termin" style="margin:8px 0 0"><label>Termin <input type="date" value="${esc(t)}" data-ab-termin="${esc(a.id)}"></label></p>`;
}

const informiertFuer = id => einkauf.bestellungen?.kundeInformiert?.[id] || null;

/**
 * Schritt 4, Ware bei uns: Kunde informieren - fertiger Text, danach abhaken. Nur wenn ALLES da ist,
 * was zu uns kommt; bei einer Teillieferung steht stattdessen ruhig, was noch fehlt (kein Gelb:
 * zu tun ist nichts, ausser zu warten).
 */
function informierenHtml(a, e) {
  const teil = e.teillieferung ? `<p class="small ab-teilstand">${esc(teilstandText(null, e, { lieferantName }))}</p>` : '';
  const inf = informiertFuer(a.id);
  if (inf && e.wareDa.length) return `${teil}<p class="small ab-informiert" style="margin:8px 0 0">✓ Kunde informiert am ${esc(fmtDate(inf.am))}${inf.von ? ` (${esc(inf.von)})` : ''} – Termin für Lieferung, Verlegung oder Abholung abstimmen.${referenzKnopf(a)}</p>`;
  if (!e.gruende.includes('informieren')) return teil;
  const lesend = istNurLesend();
  return `<div class="notice warn ab-aktion ab-aktion-zeile"><strong>Ware ist da – Kunde noch nicht informiert.</strong>
    ${lesend ? '' : `<div class="ab-knoepfe"><button type="button" class="btn btn-primary btn-sm" data-ab-kunde="${esc(a.id)}">Nachricht an Kunde</button>
    <button type="button" class="btn btn-sm" data-ab-informiert="${esc(a.id)}">Kunde informiert</button></div>`}</div>`;
}

/**
 * Bestellt und noch nicht da (lib/ampel.mjs): gelb ab 7 Tagen nachhaken, rot ab 14 Tagen oder nach
 * dem bestaetigten Liefertermin. Die Farbe folgt der dringendsten Position.
 */
function verzugHtml(a, ab, e) {
  if (!e.verzug.length) return '';
  const rot = e.verzug.filter(x => x.ampel.stufe === 'rot');
  const termin = e.verzug.filter(x => x.ampel.grund === 'termin').map(x => x.ampel.termin).sort()[0];
  const ohneTermin = e.verzug.filter(x => x.ampel.grund !== 'termin');
  // Tage seit "bestellt" nur, wo kein Termin gilt - beim Termin zaehlen die Tage ab dem Termin.
  const max = ohneTermin.length ? Math.max(...ohneTermin.map(x => x.tage ?? 0)) : null;
  const was = [
    termin ? `bestätigter Liefertermin ${fmtDate(termin)} überschritten` : null,
    max !== null ? `seit ${plural(max, 'Tag', 'Tagen')} bestellt und noch nicht da` : null,
  ].filter(Boolean).join(', ');
  return `<div class="notice ${rot.length ? 'crit' : 'warn'} ab-aktion ab-aktion-zeile"><span><strong>${rot.length ? 'Überfällig – beim Lieferanten nachfragen:' : 'Beim Lieferanten nachhaken:'}</strong> ${plural(e.verzug.length, 'Artikel', 'Artikel')} ${esc(was)}.</span>
    ${istNurLesend() ? '' : `<div class="ab-knoepfe"><button type="button" class="btn btn-sm" data-ab-nachfrage="${esc(a.id)}">Nachfrage-Nachricht</button></div>`}</div>`;
}

const echt = v => (v && v !== '–' && v !== 'UNGEKLAERT' ? String(v).trim() : '');

function auftragUndAblauf(id) {
  const d = einkauf.bestellungen;
  const a = (d?.auftraege || []).find(x => String(x.id) === String(id));
  return a ? { a, ab: auftragsAblauf(a, d, afEintragFuer) } : null;
}

function kundeDialog(id) {
  const x = auftragUndAblauf(id); if (!x) return;
  const { a, ab } = x;
  // Nie mit halber Artikelliste: "Ihre Ware ist eingetroffen" nur, wenn wirklich alles da ist.
  if (!einordnung(ab, informiertFuer(a.id), new Date(), { umschlag: umschlagBereich(a.id) }).gruende.includes('informieren')) { toast('Noch nicht alles da – die Nachricht an den Kunden kommt, wenn alles eingetroffen ist.'); return; }
  const k = a.details?.kunde || {};
  const { betreff, text } = kundenNachricht({ auftragName: a.name, kundeName: kundeUndOrt(a.id).name, artikel: ab.beiUns.filter(y => y.art === 'ware').map(y => titelVon(y.pos)) });
  textDialog({ titel: `Nachricht an Kunde · ${a.name}`, an: echt(k.email), telefon: echt(k.telefon), betreff, text,
    nachher: `<p class="small">Nachricht verschickt oder angerufen? <button type="button" class="btn btn-sm" data-ab-informiert="${esc(a.id)}">Kunde informiert</button></p>` });
}

function nachfrageDialog(id) {
  const x = auftragUndAblauf(id); if (!x) return;
  const { a, ab } = x;
  const e = einordnung(ab, informiertFuer(a.id), new Date(), { umschlag: umschlagBereich(a.id) });
  // Je Lieferant eine Nachricht; meist ist es einer.
  const je = new Map();
  for (const v of e.verzug) { if (!je.has(v.lieferant)) je.set(v.lieferant, []); je.get(v.lieferant).push(v); }
  const [lief, positionen] = [...je.entries()][0] || [];
  if (!lief) return;
  const st = (einkauf.lieferanten?.lieferanten || []).find(l => l.id === lief)?.stammdaten || {};
  const { betreff, text } = nachfrageNachricht({ auftragName: a.name, positionen });
  textDialog({ titel: `Nachfrage bei ${lieferantName(lief)} · ${a.name}`, an: echt(st.ware?.mail), telefon: echt(st.ware?.telefon), betreff, text,
    nachher: je.size > 1 ? `<p class="small muted">Weitere Lieferanten im Verzug: ${esc([...je.keys()].slice(1).map(lieferantName).join(', '))} – über „Alle Artikel dieses Auftrags bearbeiten“.</p>` : '' });
}

async function markiereInformiert(id, knopf) {
  knopf.disabled = true;
  try {
    const r = await orgSchreiben('/api/einkauf/auftragsstatus', { aktion: 'schritt', orderId: id, schritt: 'kunde_informiert' });
    const am = new Date().toISOString();
    einkauf.bestellungen.kundeInformiert = { ...(einkauf.bestellungen.kundeInformiert || {}), [id]: { am, von: state.session?.benutzer?.name || null } };
    toast(r?.ok ? 'Kunde informiert – eingetragen' : 'Gespeichert');
    $('#dialogRoot').innerHTML = '';
    render();
  } catch (err) {
    toast(`Nicht gespeichert: ${err.message}`, 'crit');
    knopf.disabled = false;
  }
}

/** Datumsfeld "Termin" (change). true = Ereignis erledigt. */
export function einkaufAenderungAblauf(ev) {
  const f = ev.target.closest?.('[data-ab-termin]');
  if (!f) return false;
  const orderId = f.dataset.abTermin;
  const termin = f.value || '';
  f.disabled = true;
  orgSchreiben('/api/einkauf/kundentermin', { orderId, termin }).then(() => {
    const alle = { ...(einkauf.bestellungen.kundentermine || {}) };
    if (termin) alle[orderId] = { termin }; else delete alle[orderId];
    einkauf.bestellungen.kundentermine = alle;
    toast(termin ? `Termin ${fmtDate(termin)} gespeichert` : 'Termin entfernt');
  }, err => toast(`Nicht gespeichert: ${err.message}`, 'crit')).finally(() => { f.disabled = false; });
  return true;
}

/** Klicks im Reiter "Je Auftrag". true = Ereignis erledigt. */
export function einkaufKlickAblauf(ev) {
  const k = ev.target.closest('[data-ab-kunde]');
  if (k) { kundeDialog(k.dataset.abKunde); return true; }
  const n = ev.target.closest('[data-ab-nachfrage]');
  if (n) { nachfrageDialog(n.dataset.abNachfrage); return true; }
  const i = ev.target.closest('[data-ab-informiert]');
  if (i) { markiereInformiert(i.dataset.abInformiert, i); return true; }
  return false;
}

const GRUND_TEXT = { bestellen: 'bestellen', ungeklaert: 'klären', informieren: 'Kunde informieren', selbst: 'von uns abschicken', muster_da: 'Muster verschicken', gesperrt: 'Muster kommt nicht', verzug: 'nachfragen', eintragen: 'Versand eintragen', packstation: 'in der Packstation klären' };

/**
 * Bereich des Umschlags in der Packstation je Auftrag ('packen', 'warten', 'klaeren', 'gepackt') - aus
 * demselben Packstand wie die Kachel "Packbereit". Noch nicht geladen: null, dann gilt die Regel je Auftrag.
 */
function umschlagBereich(orderId) {
  const d = kunden.musterPacken;
  if (!d?.verfuegbar || d.fehler) return null;
  const eigene = (d.kunden || []).filter(x => (x.bestellungen || []).some(b => String(b.orderId) === String(orderId)));
  // Gemischte Bestellung: der Umschlag, den wir packen, geht vor dem Direktversand des Herstellers.
  return (eigene.find(x => !x.direktversand) || eigene[0])?.bereich || null;
}

// Art der Auftraege (Inhaber 22.10.: Ware und reine Muster getrennt). "Ware" = mindestens ein Warenartikel.
const ART_LABEL = { ware: 'Ware', muster: 'Muster', alle: 'Alle' };
const hatWare = x => x.ab.positionen.some(p => p.art === 'ware');
const passtArt = (x, art) => art === 'alle' || (art === 'ware' ? hatWare(x) : !hatWare(x));
// Filter aus den Zahlen auf "Heute" (?ab=…): genau diese Auftraege.
const FILTER = {
  bestellen: { label: 'Zu bestellen', passt: e => e.gruende.includes('bestellen') || e.gruende.includes('ungeklaert') },
  informieren: { label: 'Kunde informieren', passt: e => e.gruende.includes('informieren') },
  verzug: { label: 'Verzug beim Lieferanten', passt: e => e.gruende.includes('verzug') },
};

/** Eingeklappte Gruppe; offen per Parameter, damit ein Neuzeichnen nichts zuklappt. */
function gruppe(key, titel, unter, liste) {
  if (!liste.length) return '';
  const auf = state.route.params.get('abg') === key;
  return `<section class="ab-gruppe">
    <button type="button" class="ab-gruppe-kopf" data-param="abg" data-value="${auf ? '' : key}" aria-expanded="${auf}">
      <span class="ab-pfeil" aria-hidden="true">${auf ? '▾' : '▸'}</span> ${esc(titel)} (${liste.length}) <span class="small muted">${esc(unter)}</span></button>
    ${auf ? `<div class="ab-raster">${liste.map(auftragKarte).join('')}</div>` : ''}
  </section>`;
}

/** Erledigter Auftrag als Suchtreffer: Nummer, Kunde, Ort, Datum - Klick oeffnet die Kundenakte ueber die Bestellnummer. */
function erledigtZeile(a) {
  const k = kundeUndOrt(a.id);
  const stand = a.storniert ? 'storniert' : 'erledigt';
  return `<a class="row ab-erledigt-zeile" href="#/kunden?${new URLSearchParams({ kq: a.name })}"><div class="t">${esc(a.name)} · ${esc(k.name || 'ohne Namen')} <span class="small muted">(${stand})</span></div>
    <div class="small muted">${[k.ort, a.datum ? fmtDate(a.datum) : ''].filter(Boolean).map(esc).join(' · ')}</div></a>`;
}

export function viewEinkaufAblauf() {
  ensureEinkaufBestellungen();
  ensureEinkaufAuftragsstatus();
  ensureEinkaufLieferanten();
  ensureMusterPacken();
  const d = einkauf.bestellungen;
  if (!d && einkauf.loadingBestellungen) return '<div class="empty">Lade Bestellungen …</div>';
  if (d?.fehler) return stoerungState(d, 'Die Bestelldaten');
  if (!d || !d.verfuegbar) return emptyState('Keine Bestelldaten verfügbar.', d?.hinweis || 'Quelle fehlt oder ist leer.');
  // Warenauftraege, dann reine Musterauftraege mit eigenem Schritt, zuletzt Musterversand (jetztRang), darin
  // aeltestes zuerst: wer am laengsten wartet, ist am dringendsten.
  const liste = aktiveAuftraege(d)
    .map(a => { const ab = auftragsAblauf(a, d, afEintragFuer); return { a, ab, e: einordnung(ab, informiertFuer(a.id), new Date(), { umschlag: umschlagBereich(a.id) }) }; })
    .sort((x, y) => jetztRang(x.e, x.ab) - jetztRang(y.e, y.ab) || String(x.a.datum).localeCompare(String(y.a.datum)));
  if (!liste.length) return emptyState('Keine offenen Kundenbestellungen.', 'Neue Bestellungen aus dem Shop erscheinen hier von selbst.');
  // Suche nach Bestellnummer oder Kunde (Name, Ort): ueber alle offenen Auftraege, Art- und Gruppenfilter
  // zaehlen dann nicht. Der Begriff steht nur als Verweis in der Adresse (Kundennamen, w-266).
  const roh = suchwert(state.route.params, 'abq');
  const suche = `<div class="toolbar ab-suche"><input type="search" autocomplete="off" placeholder="#Nummer oder Kundenname" value="${esc(roh)}" data-param="abq" aria-label="Aufträge nach Nummer oder Kunde durchsuchen"></div>`;
  if (roh.trim()) {
    const passt = a => { const k = kundeUndOrt(a.id); return woerterPassen([a.name, k.name, k.ort], roh); };
    const treffer = liste.filter(x => passt(x.a));
    // Erledigte Auftraege gehoeren mit in die Suche (Inhaber 09.12.2026): sonst hiess es "nichts gefunden",
    // obwohl der Kunde da ist - er war nur schon abgehakt. Eine Zeile je Auftrag, Klick oeffnet die Kundenakte.
    const offenIds = new Set(liste.map(x => x.a.id));
    const erledigt = (d.auftraege || []).filter(a => !offenIds.has(a.id) && !a.testbestellung && passt(a))
      .sort((x, y) => String(y.datum).localeCompare(String(x.datum)));
    return `${suche}<p class="sub ab-einleitung"><strong>${plural(treffer.length, 'offener Auftrag', 'offene Aufträge')} gefunden</strong>${erledigt.length ? ` · ${plural(erledigt.length, 'erledigter', 'erledigte')} darunter` : ''} · <a href="#/einkauf">Suche aufheben</a></p>
      ${treffer.length ? `<div class="ab-raster">${treffer.map(auftragKarte).join('')}</div>` : erledigt.length ? '' : '<p class="small muted">Kein Auftrag passt – auch kein erledigter.</p>'}
      ${erledigt.length ? `<h3 class="ab-erledigt-titel">Erledigt</h3><div class="rows">${erledigt.map(erledigtZeile).join('')}</div>` : ''}`;
  }
  const f = FILTER[state.route.params.get('ab')];
  if (f) {
    const treffer = liste.filter(x => f.passt(x.e));
    return `<p class="sub ab-einleitung"><strong>${esc(f.label)}: ${treffer.length}</strong> · <a href="#/einkauf">Alle Aufträge zeigen</a></p>
      ${treffer.length ? `<div class="ab-raster">${treffer.map(auftragKarte).join('')}</div>` : '<p class="small muted">Gerade nichts – alles erledigt.</p>'}`;
  }
  const jetztAlle = liste.filter(x => x.e.gruppe === 'jetzt');
  // Vorgabe "Ware", solange ein Warenauftrag zu tun ist - sonst "Alle"; "art=alle" waehlt ausdruecklich alle.
  const gewaehlt = state.route.params.get('art');
  const art = ART_LABEL[gewaehlt] ? gewaehlt : jetztAlle.some(hatWare) ? 'ware' : 'alle';
  // Im Filter "Ware" stehen reine Musterauftraege, die nur noch verschickt werden, als eine Zeile: das
  // Packen laeuft in der Packstation, dort steht dieselbe Zahl (Packbereit).
  const nurVersand = x => !hatWare(x) && x.e.gruende.length === 1 && x.e.gruende[0] === 'muster_da';
  // Rote Musterauftraege (kommt nicht, klaeren, ueberfaellig, nicht eingetragen) verschwinden im Filter
  // "Ware" nicht still hinter dem Chip (Review 06.11.2026): eine rote Zeile mit Sprung zu "Muster".
  const rotMuster = x => !hatWare(x) && auftragsAmpel(x.ab, x.e)?.stufe === 'rot';
  const versandZeile = art === 'ware' ? musterProblemZeile(jetztAlle.filter(rotMuster).length) + packbereitZeile(jetztAlle.filter(nurVersand).length) : '';
  const jetzt = jetztAlle.filter(x => passtArt(x, art));
  const chips = `<div class="chips ab-art" role="group" aria-label="Aufträge nach Art">${Object.entries(ART_LABEL).map(([k, l]) => `<button type="button" class="chip" data-param="art" data-value="${k}" aria-pressed="${art === k}">${l}<span class="c">${jetztAlle.filter(x => passtArt(x, k)).length}</span></button>`).join('')}</div>`;
  // Jeder Auftrag zaehlt einmal, nach seinem dringendsten Grund: die Teilzahlen ergeben die Gesamtzahl.
  const z = grundZahlen(jetzt.map(x => x.e));
  const teile = GRUND_REIHENFOLGE.filter(g => z[g]).map(g => `${z[g]}× ${GRUND_TEXT[g]}`);
  const sicht = liste.filter(x => passtArt(x, art));
  // Eine Ueberschrift mit Zahl und Gruenden (13.11.2026): vorher stand derselbe Satz als Absatz und darunter
  // noch einmal "Jetzt zu tun" - am Handy fuellte der Kopf den ganzen ersten Bildschirm. Die Reihenfolge
  // erklaert der Tooltip; sie ist an den Karten ohnehin zu sehen.
  return `${suche}${chips}${versandZeile}
    ${jetzt.length ? `<h2 class="ab-titel" title="Warenaufträge zuerst, dann Muster bestellen und klären, zuletzt Muster verschicken; darin älteste zuerst.">${plural(jetzt.length, 'Auftrag', 'Aufträge')} jetzt zu tun <span class="small muted">· ${esc(teile.join(' · '))}</span></h2><div class="ab-raster">${jetzt.map(auftragKarte).join('')}</div>` : '<p class="sub ab-einleitung"><strong>Gerade nichts zu tun.</strong></p>'}
    ${gruppe('unterwegs', 'Unterwegs', `beim Lieferanten bestellt, kommt noch – nachhaken ab ${WARTESCHWELLEN.nachhakenTage} Tagen`, sicht.filter(x => x.e.gruppe === 'unterwegs'))}
    ${gruppe('kunde', 'Beim Kunden', 'Kunde informiert oder Ware raus – Termin bzw. Abschluss', sicht.filter(x => x.e.gruppe === 'beiKunde'))}`;
}

/**
 * Eine Zeile statt Musterkarten im Filter "Ware". Sie zaehlt die Auftraege wie der Chip "Muster" -
 * die Zahl "Packbereit" der Packstation zaehlt Umschlaege und kennt Auftraege ausserhalb der Packliste
 * (z. B. Zahlung offen) nicht; mit ihr stand "0 Umschläge packbereit" neben einem Musterauftrag (Review 06.11.).
 */
export function packbereitZeile(auftraege) {
  if (!auftraege) return '';
  return `<p class="small ab-packbereit"><a href="#/kunden?tab=muster&amp;mpbereich=packen">${esc(plural(auftraege, 'Musterauftrag', 'Musteraufträge'))} zum Verschicken → Packstation</a> <span class="muted">· die Karten stehen unter <a href="#/einkauf?art=muster">Muster</a></span></p>`;
}

/** Rote reine Musterauftraege im Filter "Ware": Zahl und Sprung, die Karten stehen unter "Muster". */
export function musterProblemZeile(auftraege) {
  if (!auftraege) return '';
  return `<p class="small warnc ab-packbereit"><a href="#/einkauf?art=muster">${esc(plural(auftraege, 'Musterauftrag', 'Musteraufträge'))} mit Problem → Muster</a></p>`;
}
