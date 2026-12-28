/**
 * Einkauf, Reiter "Bestellungen": eine Karte je Lieferant (ansichten/einkauf/lieferanten.mjs),
 * darin aufklappbar die Tabellen je Lieferweg und Kunde; dazu Auftragszeilen, Filter nach
 * Stand im Auftragsfluss, abgeschlossene Auftraege.
 */
import { gruppierePositionenNachKunde } from '../../lib/einkauf-kundengruppen.mjs';
import { afNorm } from '../../lib/einkauf-lieferanten.mjs';
import { state } from '../../kern/zustand.mjs';
import { warteAmpel, warteWort, warteTitel } from '../../lib/ampel.mjs';
import { ampelPlakette, lagerPlakette } from '../../bausteine/ampel.mjs';
import { imLagerVon } from '../../lib/musterlager-bestand.mjs';
import { esc, fmtDate, fmtDateTime, plural, geldText } from '../../kern/helfer.mjs';
import { emptyState, stoerungState, bandItem } from '../../bausteine/karten.mjs';
import {
  einkaufPositionenMitStand, auftragOffenePositionen, aktiveAuftraege, einkauf,
  afNaechsterStatus, LIEFERWEG_LABEL, afWarteText,
  ensureEinkaufBestellungen, ensureEinkaufAuftragsstatus, alleAuftraege, erledigtePositionen,
  sammelGruppen, anzeigeWert, afEintragFuer, hatLieferantLink, positionUnvollstaendig,
  positionsGruppe, musterEigen, MUSTER_HERKUNFT_KURZ, zurueckGruppen, musterSchrittKnopf,
  afStatusText, istUeberKettler, istDirektZumKunden, selbstKnoepfe, herstellerDirekt,
} from './auftragsfluss.mjs';
import { lieferwegVon, selbstStand, selbstStandText, istLagerware, kettlerAbholort } from '../../lib/lieferweg.mjs';
import { lieferwegPlakette, musterwegPlakette, GLS_PAKET_HINWEIS } from '../../bausteine/lieferweg.mjs';
import { musterwegVon } from '../../lib/musterweg.mjs';
import { istNurLesend } from '../../kern/sitzung.mjs';
import { filtereAuftrag } from '../../lib/vorgangslink.mjs';
import { beschaffungText } from '../../lib/beschaffung.mjs';
import { uebernahmeTeile } from './beschaffung.mjs';
import { lieferantenstandTeile, lieferantenstandZahlen } from './lieferantenstand.mjs';
import { lieferantenKartenHtml, nachfassenSumme, bestellartDaten } from './lieferanten.mjs';
import { ohneGesperrteKlaerung } from '../../lib/einkauf-uebersicht.mjs';

/** Gesperrte Muster (Lieferant kann nicht liefern) - dieselbe Liste wie die Ampel "Gesperrt" der Karten. */
const sperrListe = () => new Set(einkauf.bestellungen?.gesperrteMuster || []);
/** Noch nicht bestellt und gesperrt: kommt nie, also weder bestellen noch die Artikelnummer klaeren. */
const gesperrtOffen = (p, sperre = sperrListe()) => Boolean(p?.istMuster && sperre.has(p.lineItemId) && !afEintragFuer(p)?.status);

function kopierbutton(id, label = 'Liste kopieren') {
  return `<button type="button" class="btn btn-sm" data-kopieren="${esc(id)}">${esc(label)}</button>`;
}

const EINKAUF_AMPEL_LABEL = { gruen: 'Bereit', gelb: 'Prüfen', rot: 'Blockiert', grau: 'Geschlossen', test: 'Testbestellung' };

/** Lieferanten-Link oder kurzer Hinweis, warum keiner hinterlegt ist. */
function lieferantLinkZelle(p) {
  // Zwei Wege zum Originalartikel: direkt zum Lieferanten, wenn eine
  // Produktseite hinterlegt ist - und immer ins Lexikon, wo Originalname,
  // Artikelnummer, Farbnummer und Bestellweg beieinanderstehen. Ohne den
  // Lexikon-Weg bliebe die Zelle bei fehlender URL eine Sackgasse.
  // Textlinks statt Knoepfe: je Zeile soll nur ein Knopf ins Auge fallen.
  const lex = p.handle
    ? `<div style="margin-top:4px"><a class="small" href="#" data-lex-open="${esc(p.handle)}" title="Originalname, Artikelnummer und Bestellweg im Lexikon">Im Lexikon ansehen</a></div>`
    : '';
  if (hatLieferantLink(p)) {
    return `<a class="small" href="${esc(p.lieferantUrl)}" target="_blank" rel="noopener" title="Produktseite beim Lieferanten in neuem Tab">Beim Lieferanten öffnen ↗</a>${lex}`;
  }
  return `<span class="small muted" title="Metafeld einkauf.lieferant_url fehlt">kein Link</span>${lex}`;
}

/** Ein Hauptknopf je Zeile, alles Weitere hinter "Mehr" (Inhaber 26.11.2026). */
function zeilenKnoepfe(haupt, weitere) {
  const rest = weitere.filter(Boolean);
  if (!haupt && !rest.length) return '';
  return `<div class="af-knoepfe">${haupt || ''}${rest.length ? `<details class="af-mehr"><summary class="btn btn-sm btn-ghost">Mehr</summary><div class="af-mehr-inhalt">${rest.join('')}</div></details>` : ''}</div>`;
}

/** Status-Zelle: aktueller Stand + Knopf fuer den naechsten Schritt. */
// Knopftext ist eine Handlung ("Als X markieren"), nicht eine Wiederholung des
// danebenstehenden Standtexts - sonst lesen sich "Stand: Noch nicht bestellt"
// und "→ Bestellt" wie zwei widersprüchliche Zustände (Inhaber-Feedback).
const AF_AKTIONS_LABEL = { bestellt: 'Als bestellt markieren', geliefert: 'Als geliefert markieren', raus: 'Als raus zum Kunden markieren…', erledigt: 'Als erledigt markieren' };

function afStatusZelle(p) {
  const eintrag = afEintragFuer(p);
  const status = eintrag?.status || null;
  // Wartestand wie in den Karten (lib/ampel.mjs): rot/gelb mit Zeichen und Wort, sonst grau.
  const a = warteAmpel(eintrag, { position: p });
  const seitText = `${afStatusText(eintrag)} am ${fmtDate(eintrag?.[`${status}Am`])}`;
  const warte = a.tage === null ? '' : a.stufe
    ? `<div class="small">${ampelPlakette(a.stufe, warteWort(a), { titel: `${seitText} · ${warteTitel(a)}` })}</div>`
    : `<div class="small muted" title="${esc(seitText)}">${esc(afWarteText(a.tage))}</div>`;
  const grund = status === 'erledigt' && eintrag.erledigtNotiz ? `<div class="small muted">Grund: ${esc(eintrag.erledigtNotiz)}</div>` : '';
  const nr = eintrag?.lieferantBestellnummer ? `<div class="small muted">Bestellnr. ${esc(eintrag.lieferantBestellnummer)}</div>` : '';
  const lesend = istNurLesend();
  const daten = `data-af-item="${esc(p.lineItemId)}" data-af-name="${esc(p.orderName)}" data-af-titel="${esc(p.titel)}" data-af-farbe="${esc(p.farbe)}"`;
  // Muster, die wir selbst da haben: kein "Als bestellt markieren", sondern die Wahl, woher sie kommen.
  const eigen = !status && musterEigen(p);
  if (eigen) {
    // "Verschickt" direkt hier: bei gemischten Bestellungen (ein Muster aus dem Lager, eins vom
    // Lieferanten) gab es sonst keinen Weg, das Lagermuster allein als raus einzutragen.
    const wahl = lesend ? '' : zeilenKnoepfe(
      `<button type="button" class="btn btn-sm" data-af-set data-af-order="${esc(p.orderId)}" data-af-status="raus" ${daten}>${esc(p.musterHerkunft === 'eigen_vorbei' ? 'Als übergeben markieren…' : 'Als verschickt markieren…')}</button>`,
      [`<button type="button" class="btn btn-sm btn-ghost" data-muster-herkunft="${esc(p.orderId)}" ${daten}>Woher? ändern…</button>`]);
    const woher = p.musterLager && p.musterHerkunft !== 'eigen_vorbei'
      ? `aus dem Musterlager${p.musterLager.ort ? ` · ${p.musterLager.ort}` : ''}`
      : MUSTER_HERKUNFT_KURZ[p.musterHerkunft] || 'aus dem eigenen Musterlager';
    const lager = imLagerVon(p, status);
    return `${lager ? lagerPlakette(lager.ort) : ''}<div class="small muted">Stand: ${esc(woher)}</div><div class="small muted">Nicht beim Lieferanten bestellen</div>${wahl}`;
  }
  // Direkt vom Lieferanten zum Kunden (Vermerk oder Lieferweg "Hersteller → Kunde"): nach "bestellt"
  // kommt "raus" - bei uns kommt nichts an.
  const naechster = status === 'bestellt' && (istDirektZumKunden(eintrag) || herstellerDirekt(p, eintrag)) ? 'raus' : afNaechsterStatus(status);
  const aktion = naechster === 'raus' && status === 'bestellt' ? 'Ist beim Kunden…' : naechster === 'geliefert' && istUeberKettler(eintrag) ? 'Als beim Kettler abgeholt markieren' : AF_AKTIONS_LABEL[naechster];
  // Ware, die wir selbst verschicken (aus Lager bzw. bei uns eingetroffen): Zugeschnitten/Gepackt/Verschickt…
  // statt "Als bestellt markieren" - Lagerware wird nie beim Lieferanten bestellt.
  const lw = lieferwegVon(p, eintrag);
  const selbst = selbstKnoepfe(p, eintrag);
  const btn = (selbst || (lw?.weg === 'lager' && !status)) ? selbst : naechster ? `<button type="button" class="btn btn-sm" data-af-set data-af-order="${esc(p.orderId)}" data-af-item="${esc(p.lineItemId)}" data-af-status="${naechster}" data-af-name="${esc(p.orderName)}" data-af-titel="${esc(p.titel)}" data-af-farbe="${esc(p.farbe)}"${naechster === 'erledigt' ? ' title="Ist der Versand in Shopify noch nicht gebucht, wird er dort ohne Mail an den Kunden gebucht"' : ''}>${esc(aktion)}</button>`
    : status === 'erledigt' ? `<button type="button" class="btn btn-sm btn-ghost" data-af-reopen="${esc(p.orderId)}" data-af-item="${esc(p.lineItemId)}" title="Abschluss rückgängig machen">Wieder öffnen…</button>` : '';
  // Der Stand ist ein ruhiger Text, kein zweiter Knopf - deshalb kein "badge status" mehr.
  const zusatz = status ? ` · ${fmtDateTime(eintrag.aktualisiertAm)} · @${esc(eintrag.aktualisiertVon)}`
    : eintrag?.wiederGeoeffnetAm ? ` · wieder geöffnet ${fmtDateTime(eintrag.wiederGeoeffnetAm)} · @${esc(eintrag.wiederGeoeffnetVon)}` : '';
  const selbstText = selbstStandText(selbstStand(p, eintrag), lw?.weg, eintrag);
  // Laeuft ueber den Lieferanten, liegt aber frei im Musterlager: gross davor, damit niemand (nach)bestellt.
  const imLager = imLagerVon(p, status);
  const ls = lieferantenstandTeile(p, eintrag);
  const ue = uebernahmeTeile([p]);
  const stand = `${imLager ? lagerPlakette(imLager.ort, 'nicht beim Lieferanten bestellen') : ''}<div class="small muted">Stand: ${esc(selbstText || afStatusText(eintrag))}${zusatz}</div>${lw ? `<div class="small">${lieferwegPlakette(lw)}${p.lagerHinweis && lw.weg === 'lager' ? ` <span class="muted">${esc(p.lagerHinweis)}</span>` : ''}</div>` : p.istMuster ? (m => (m ? `<div class="small">${m}</div>` : ''))(musterwegPlakette(musterwegVon(p, eintrag), d => fmtDate(d).slice(0, 6))) : ''}${p.glsPaket && !['raus', 'erledigt'].includes(status) && lw?.weg !== 'lager' ? `<div class="small">${esc(GLS_PAKET_HINWEIS)}</div>` : ''}<div class="small">${esc(beschaffungText(eintrag))}</div>${ls.zeile}${ue.text ? `<div class="small" style="overflow-wrap:anywhere">${esc(ue.text)}</div>` : ''}`
    // Steht im Musterlager, ist aber leer bzw. aufgebraucht: deshalb wieder beim Lieferanten.
    + (!status && p.musterLagerLeer ? `<div class="small muted">Musterlager: ${esc(p.musterLagerLeer.artLabel)} leer${p.musterLagerLeer.ort ? ` (${esc(p.musterLagerLeer.ort)})` : ''}</div>` : '');
  // Zusatzknoepfe: "Zurueck auf offen" ab jedem Schritt (Versehen), "Haben wir da" bei offenen Mustern.
  const extra = lesend ? [] : [
    `<button type="button" class="btn btn-sm btn-ghost" data-beschaffung data-af-order="${esc(p.orderId)}" ${daten}>Liefertermin / Wareneingang…</button>`,
    status ? `<button type="button" class="btn btn-sm btn-ghost" data-af-zurueck="${esc(p.orderId)}" ${daten} title="Versehentlich gesetzt? Zurück auf „Noch zu bestellen"">Zurück auf offen…</button>` : '',
    !status && p.istMuster ? `<button type="button" class="btn btn-sm btn-ghost" data-muster-herkunft="${esc(p.orderId)}" ${daten} title="Muster selbst vorrätig? Dann nicht beim Lieferanten bestellen">Haben wir da…</button>` : '',
  ].filter(Boolean);
  const zurueck = !status && eintrag?.zurueckGesetztAm ? `<div class="small muted">zurück auf offen ${esc(fmtDateTime(eintrag.zurueckGesetztAm))} · @${esc(eintrag.zurueckGesetztVon)}</div>` : '';
  // Versand in Shopify gescheitert (seit 13.10. bucht "raus" dort): rot, mit Knopf zum Nachholen.
  const sv = eintrag?.shopifyVersand;
  const versandFehlt = sv && ['fehler', 'unklar', 'ausstehend'].includes(sv.status) && ['raus', 'erledigt'].includes(status);
  const versand = versandFehlt ? `<div class="small wait-crit" title="${esc(sv.meldung || '')}">${sv.status === 'unklar' ? 'Versand in Shopify unklar' : sv.status === 'ausstehend' ? 'Versand noch nicht in Shopify gebucht' : 'Versand nicht in Shopify gebucht'}</div>` : '';
  if (versandFehlt && !lesend) extra.unshift(`<button type="button" class="btn btn-sm" data-versand-nachholen="${esc(p.orderId)}">In Shopify buchen</button>`);
  // Hauptknopf: gescheiterter Versand geht vor, sonst der naechste Schritt (erster Knopf).
  // "Wieder öffnen" ist kein naechster Schritt und steht deshalb unter "Mehr".
  const schritte = btn ? btn.split(/(?<=<\/button>)/).filter(Boolean) : [];
  const dringend = versandFehlt && !lesend ? extra.shift() : '';
  const haupt = dringend || (status === 'erledigt' ? '' : schritte.shift());
  const weitere = [...schritte, ...extra, ...(lesend ? [] : [...ls.knoepfe, ue.knopf])];
  return `${stand}${zurueck}${warte}${grund}${nr}${versand}${zeilenKnoepfe(haupt, weitere)}`;
}

/**
 * Tabelle einer Gruppe (Lieferant + Lieferweg). `eingebettet`: steht in der Karte des
 * Lieferanten - dann nennt die Ueberschrift nur noch Ware/Muster und den Lieferweg.
 */
function einkaufGruppeKarte(g, i, praefix, { eingebettet = false } = {}) {
  const id = `ek-${praefix}-${i}`;
  const af = state.route.params.get('af') || '';
  // Ohne Filter zeigt die Liste alles, was noch Arbeit macht - "Erledigt" nur auf Wunsch.
  const positionen = g.positionen.filter(p => { const gr = positionsGruppe(p); return af ? gr === afNorm(af) : gr !== 'erledigt'; });
  if (!positionen.length) return '';
  const kundengruppen = gruppierePositionenNachKunde(positionen, einkauf.bestellungen?.auftraege || []);
  const sortiertePositionen = kundengruppen.flatMap(gruppe => gruppe.positionen);
  const unbekannt = g.lieferant === 'UNGEKLAERT';
  const sperre = sperrListe();
  const gesperrt = p => gesperrtOffen(p, sperre);
  const luecken = positionen.filter(p => !gesperrt(p) && positionUnvollstaendig(p)).length;
  const titel = eingebettet ? (praefix === 'muster' ? 'Muster' : 'Ware') : unbekannt ? 'Lieferant nicht zugeordnet' : `Lieferant ${esc(g.lieferant)}`;
  const route = g.route && g.route !== 'UNGEKLAERT' && g.route !== 'MUSTER'
    ? ` <span class="badge plain" title="${esc(g.route)}">${esc(LIEFERWEG_LABEL[g.route] || g.route)}</span>` : '';
  const unterzeile = luecken
    ? `<p class="small warnc" style="margin:-6px 0 10px">${plural(luecken, 'Artikel kann', 'Artikel können')} so nicht bestellt werden – Angaben fehlen (siehe markierte Felder).</p>`
    : unbekannt && positionen.some(p => !gesperrt(p)) ? '<p class="small muted" style="margin:-6px 0 10px">Großhändler-ID und Produktseite sind je Artikel hinterlegt – über „Öffnen" beim Lieferanten bestellen.</p>' : '';
  const ungeklaert = grund => `<span class="badge gap" title="${esc(grund || 'Nicht in Shopify hinterlegt')}">fehlt</span>`;
  const zuBestellen = positionen.filter(p => p.lineItemId && !afEintragFuer(p)?.status && !musterEigen(p) && !istLagerware(p, afEintragFuer(p)) && !gesperrt(p));
  // Ab zwei Artikeln lohnt die Sammelaktion; fuer einen reicht der Knopf in der Zeile.
  const sammel = zuBestellen.length >= 2 && !istNurLesend() ? `<button type="button" class="btn btn-sm" data-af-sammel="${esc(id)}">Alle als bestellt markieren…</button>` : '';
  if (sammel) sammelGruppen.set(id, { titel: unbekannt ? 'Lieferant nicht zugeordnet' : `Lieferant ${g.lieferant}`, positionen: zuBestellen });
  else sammelGruppen.delete(id);
  // Gegenstueck: alles, was in dieser Tabelle schon einen Schritt hat, zurueck auf offen.
  const gesetzt = positionen.filter(p => p.lineItemId && afEintragFuer(p)?.status);
  const zurueckBtn = gesetzt.length >= 2 && !istNurLesend() ? `<button type="button" class="btn btn-sm btn-ghost" data-af-zurueck data-af-zurueck-gruppe="${esc(id)}">Alle zurück auf offen…</button>` : '';
  if (zurueckBtn) zurueckGruppen.set(id, { titel: `${praefix === 'muster' ? 'Muster' : 'Ware'} · ${unbekannt ? 'Lieferant nicht zugeordnet' : `Lieferant ${g.lieferant}`}`, positionen: gesetzt });
  else zurueckGruppen.delete(id);
  // Kundenmenge nur zeigen, wenn sie vom Wortlaut der Bestellmenge abweicht -
  // sonst stehen zwei Zeilen da, die dasselbe sagen (Inhaber-Feedback).
  // Vergleich ueber die Zahl selbst, nicht ueber Teilstrings: "1 Stk." steckt
  // sonst in "10 lfm" und die abweichende Kundenmenge verschwindet.
  const zahlAus = t => { const m = String(t ?? '').match(/-?\d+(?:[.,]\d+)?/); return m ? m[0].replace(',', '.') : null; };
  const kundenmengeWeicht = p => {
    if (p.bestellmenge.menge === 'UNGEKLAERT') return true;
    const k = zahlAus(p.kundenmenge); const b = zahlAus(p.bestellmenge.text);
    return k === null || b === null || k !== b;
  };
  // data-l traegt die Spaltenueberschrift in die Zelle. Am Handy wird die
  // Tabelle damit zu Karten (app.css) - vorher musste man 390 px seitwaerts
  // schieben, um Artikelnummer und Stand zu sehen.
  // Gesperrt statt "fehlt": dieselbe Plakette wie in der Lieferantenkarte, ohne Bestellknopf.
  const sperrPlakette = ampelPlakette('rot', 'Gesperrt', { titel: 'Der Lieferant kann dieses Muster nicht liefern – nicht bestellen, Kunde informieren (Packstation)' });
  const sperrStand = '<div class="small muted">Stand: kommt nicht – Kunde informieren</div><div class="small"><a href="#/kunden?tab=muster&amp;mpbereich=klaeren">In der Packstation →</a></div>';
  const zeile = p => `<tr class="${!gesperrt(p) && positionUnvollstaendig(p) ? 'row-gap' : ''}">
      <td data-l="Artikel"><div class="cell-title">${esc(anzeigeWert(p.titel))}</div><div class="small muted">${esc(p.farbe)}${p.sku && p.sku !== 'UNGEKLAERT' ? ` · unsere SKU: <span class="mono">${esc(p.sku)}</span>` : ''}</div></td>
      <td data-l="Auftrag" class="nowrap"><a href="${esc(adminAuftragUrl(p.orderId))}" target="_blank" rel="noopener" title="Bestellung in Shopify öffnen">${esc(p.orderName)} ↗</a><div class="small muted">${fmtDate(p.orderDatum)}</div></td>
      <td data-l="Zu bestellen">${p.bestellmenge.menge === 'UNGEKLAERT' ? `${ungeklaert(p.bestellmenge.grund)}<div class="small muted">${esc(p.bestellmenge.grund || '')}</div>` : `<b>${esc(p.bestellmenge.text)}</b>`}${kundenmengeWeicht(p) ? `<div class="small muted">Kunde: ${esc(p.kundenmenge)}</div>` : ''}</td>
      <td data-l="Artikelnummer beim Lieferanten">${gesperrt(p) ? sperrPlakette : p.grosshaendlerId === 'UNGEKLAERT' ? `${ungeklaert(p.idGrund)}<div class="small muted">${esc(p.idGrund || '')}</div>` : `<code class="mono" data-kopiertext="${esc(p.grosshaendlerId)}" title="Klicken zum Kopieren">${esc(p.grosshaendlerId)}</code>`}</td>
      <td data-l="Lieferant">${lieferantLinkZelle(p)}</td>
      <td data-l="Stand">${gesperrt(p) ? sperrStand : afStatusZelle(p)}</td>
    </tr>`;
  // Muster je Kunde in einem Schritt: "Alle 3 angekommen" bzw. "Verschicken…" (Innendienst 15.10.).
  const kundenAktion = gruppe => {
    if (praefix !== 'muster') return '';
    const knopf = musterSchrittKnopf(gruppe.positionen);
    return knopf ? `<span class="einkauf-kundenaktion">${knopf}</span>` : '';
  };
  const zeilen = kundengruppen.map(gruppe => `<tbody class="einkauf-kundengruppe">
    <tr class="einkauf-kundenkopf"><th colspan="6" scope="rowgroup"><span class="einkauf-kundenname">${esc(gruppe.name)}${gruppe.ort ? ` <span class="muted small">· ${esc(gruppe.ort)}</span>` : ''}</span><span class="small muted">${plural(gruppe.auftragsAnzahl, 'Auftrag', 'Aufträge')} · ${plural(gruppe.positionen.length, praefix === 'muster' ? 'Muster' : 'Artikel', praefix === 'muster' ? 'Muster' : 'Artikel')}</span>${kundenAktion(gruppe)}</th></tr>
    ${gruppe.positionen.map(zeile).join('')}
  </tbody>`).join('');
  return `<section class="${eingebettet ? 'lf-gruppe' : 'card'} group-card${luecken ? ' has-gap' : ''}">
    <div class="card-head"><h3>${titel}${route} <span class="muted small">${plural(positionen.length, praefix === 'muster' ? 'Muster' : 'Artikel', praefix === 'muster' ? 'Muster' : 'Artikel')}</span></h3><div class="head-actions">${sammel}${zurueckBtn}${kopierbutton(id)}</div></div>
    <p class="small muted" style="margin:-6px 0 10px">Nach Kunden sortiert. Nach dem Bestellen auf „Als bestellt markieren" klicken.</p>
    ${unterzeile}
    <div class="table-scroll"><table class="tasks compact"><thead><tr><th>Artikel</th><th>Auftrag</th><th>Zu bestellen</th><th>Artikelnummer beim Lieferanten</th><th>Lieferant</th><th>Stand</th></tr></thead>
    ${zeilen}</table></div>
    <textarea id="${id}" class="visually-hidden" aria-hidden="true" tabindex="-1">${esc(kopierTextFuer(g, sortiertePositionen.filter(p => !gesperrt(p))))}</textarea>
  </section>`;
}
/** Shopify-Link eines Auftrags aus der Auftragsliste (Positionen tragen ihn nicht selbst). */
const adminAuftragUrl = id => (einkauf.bestellungen?.auftraege || []).find(a => a.id === id)?.adminUrl || '#';

function adresseText(a) {
  if (!a) return '–';
  return `${esc(a.name)}<br>${esc(a.strasse)}<br>${esc(a.plz)} ${esc(a.ort)}, ${esc(a.land)}${a.telefon && a.telefon !== '–' ? `<br>Tel: ${esc(a.telefon)}` : ''}`;
}

/** Volle Detailansicht einer Bestellung: Kunde, Adressen, Summen, Beratung, Positionen. */
function einkaufAuftragDetails(a) {
  const d = a.details;
  if (!d) return '';
  const s = d.summen || {};
  const beratungZeilen = Object.entries(d.beratungsangaben || {}).map(([k, v]) => `<div><b>${esc(k)}:</b> ${esc(v || '–')}</div>`).join('') || '<div class="muted small">Keine Beratungsangaben.</div>';
  const posZeilen = (d.positionen || []).map(p => `<tr>
      <td data-l="Artikel">${esc(p.titel)}<div class="small muted">${esc(p.sku || '–')}</div></td>
      <td data-l="Farbe/Variante">${esc(p.farbe)}</td>
      <td data-l="Kundenmaße">${esc(p.kundenmasse)}</td>
      <td data-l="Preis">${geldText(p.preis)}</td>
      <td data-l="Lieferanten-Art.-Nr.">${esc(p.lieferantenArtikelnummer === 'UNGEKLAERT' ? '–' : p.lieferantenArtikelnummer)}${p.lieferantenLink && p.lieferantenLink !== 'UNGEKLAERT' ? `<div class="small"><a href="${esc(p.lieferantenLink)}" target="_blank" rel="noopener">Beim Lieferanten öffnen</a></div>` : ''}</td>
    </tr>`).join('');
  return `<div style="padding:10px 4px;display:grid;gap:10px;overflow-wrap:anywhere">
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:10px">
      <div><b>Kunde</b><br>${esc(d.kunde?.name)}<br>${esc(d.kunde?.email)}<br>${esc(d.kunde?.telefon)}</div>
      <div><b>Lieferadresse</b><br>${adresseText(d.lieferadresse)}</div>
      <div><b>Rechnungsadresse</b><br>${adresseText(d.rechnungsadresse)}</div>
      <div><b>Versand &amp; Zahlung</b><br>Versandart: ${esc(d.versandart)}<br>Zahlungsart: ${esc(d.zahlungsart)}</div>
      <div><b>Summen</b><br>Zwischensumme: ${geldText(s.zwischensumme)}<br>Versand: ${geldText(s.versand)}<br>Steuer: ${geldText(s.steuer)}<br><b>Gesamt: ${geldText(s.gesamt)}</b></div>
      <div><b>Beratung/Angaben</b>${beratungZeilen}</div>
    </div>
    ${d.tags?.length ? `<div><b>Tags:</b> ${d.tags.map(t => `<span class="badge plain">${esc(t)}</span>`).join(' ')}</div>` : ''}
    ${d.notiz ? `<div><b>Notiz des Kunden:</b> ${esc(d.notiz)}</div>` : ''}
    <div class="table-scroll"><table class="tasks compact"><thead><tr><th>Artikel</th><th>Farbe/Variante</th><th>Kundenmaße</th><th>Preis</th><th>Lieferanten-Art.-Nr.</th></tr></thead><tbody>${posZeilen}</tbody></table></div>
  </div>`;
}

/** Kopiertext fuer Mail/Bestellportal - nur die gerade sichtbaren Artikel, ohne interne Marker. */
function kopierTextFuer(g, positionen) {
  const kopf = `Bestellung ${g.lieferant === 'UNGEKLAERT' ? '(Lieferant nicht zugeordnet)' : `Lieferant ${g.lieferant}`}` + (g.route && g.route !== 'UNGEKLAERT' && g.route !== 'MUSTER' ? ` (${g.route})` : '');
  return [kopf, ...positionen.map((p, i) => `${i + 1}. ${anzeigeWert(p.grosshaendlerId)} | ${anzeigeWert(p.titel)} | ${p.farbe} | ${p.bestellmenge.menge === 'UNGEKLAERT' ? `ungeklärt (Kunde: ${p.kundenmenge})` : p.bestellmenge.text + (p.kettelZusatz || '')} | Kd.-Best. ${p.orderName}`)].join('\n');
}

const FINANZ_LABEL = { PAID: 'bezahlt', PENDING: 'Zahlung offen', AUTHORIZED: 'Zahlung autorisiert', PARTIALLY_PAID: 'teilweise bezahlt', REFUNDED: 'erstattet', PARTIALLY_REFUNDED: 'teilweise erstattet', VOIDED: 'Zahlung storniert', EXPIRED: 'Zahlung abgelaufen' };
const VERSAND_LABEL = { UNFULFILLED: 'nicht versendet', FULFILLED: 'versendet', PARTIALLY_FULFILLED: 'teilweise versendet', IN_PROGRESS: 'in Bearbeitung', ON_HOLD: 'angehalten', SCHEDULED: 'geplant', RESTOCKED: 'zurückgelegt', OPEN: 'offen' };
/** Hinweise aus der Aufbereitung in Alltagssprache (interne Marker nie roh zeigen). */
export const hinweisText = h => String(h).replace(/UNGEKLAERT/g, 'ungeklärt').replace(/Position\(en\)/g, 'Artikel').replace(/Einkaufsmenge\(n\)/g, 'Bestellmenge(n)').replace(/^Zahlung: (\w+)$/, (_, c) => FINANZ_LABEL[c] ? `Zahlung: ${FINANZ_LABEL[c]}` : `Zahlung: ${c}`);

/**
 * Ein Auftrag als Karte: Ampel, Nummer, Datum, was fehlt - in Klartext. Die frueheren
 * Chips (Bezahlt: PAID, Telefon: fehlt, …) standen bei jedem Auftrag, auch wenn sie
 * nichts bedeuteten; jetzt erscheint nur, was vom Normalfall abweicht.
 */
export function einkaufAuftragZeile(a) {
  const offen = auftragOffenePositionen(a);
  const artikel = offen.map(p => anzeigeWert(p.titel)).filter(Boolean);
  const abweichungen = [];
  if (a.erfuellt && a.erfuellt !== 'UNFULFILLED' && VERSAND_LABEL[a.erfuellt]) abweichungen.push(VERSAND_LABEL[a.erfuellt]);
  if (a.checks?.verlegung === 'Ja' && !a.hinweise?.some(h => /Verlegung/.test(h))) abweichungen.push('Verlegung gebucht');
  const ampelKlasse = a.ampel === 'rot' ? 'blockiert' : a.ampel === 'gelb' ? 'freigabe' : a.ampel === 'gruen' ? 'fertig' : 'plain';
  const detail = einkaufAuftragDetails(a);
  const kopf = `<div class="order-row ${esc(a.ampel)}">
    <div class="order-main">
      <div class="t"><span class="badge status ${ampelKlasse}">${esc(EINKAUF_AMPEL_LABEL[a.ampel] || a.ampel)}</span> <a href="${esc(a.adminUrl || '')}" target="_blank" rel="noopener" title="In Shopify öffnen">${esc(a.name)} ↗</a> <span class="muted small">${fmtDate(a.datum)}</span>${abweichungen.map(x => ` <span class="badge plain">${esc(x)}</span>`).join('')}</div>
      ${artikel.length ? `<div class="small muted">${esc(artikel.slice(0, 3).join(' · '))}${artikel.length > 3 ? ` · +${artikel.length - 3}` : ''}</div>` : ''}
      ${a.hinweise?.length ? `<ul class="order-issues">${a.hinweise.map(h => `<li>${esc(hinweisText(h))}</li>`).join('')}</ul>` : ''}
    </div>
    ${!istNurLesend() && !['muster', 'ware'].includes(state.route.params.get('art')) && offen.length && a.ampel !== 'gruen' ? `<button type="button" class="btn btn-sm btn-ghost" onclick="event.preventDefault()" data-auftrag-erledigt="${esc(a.id)}" title="Z. B. Testbestellung oder anders erledigt – setzt die Artikel im Auftragsfluss auf „Erledigt"">Ohne Einkauf abschließen…</button>` : ''}
  </div>`;
  // Ohne Detaildaten bleibt es bei der Zeile; sonst klappt die volle Bestellung darunter auf.
  if (!detail) return kopf;
  return `<details class="order-details"><summary>${kopf}</summary>${detail}</details>`;
}

// "Eingetroffen" = bei uns angekommen, noch nicht beim Kunden. Danach ist der Einkauf fertig.
const AF_FILTER_LABEL = { offen: 'Noch zu bestellen', bestellt: 'Bestellt', eingetroffen: 'Bei uns eingetroffen', erledigt: 'Erledigt' };

/**
 * "Zuerst klären" zugeklappt mit Zahlen; Auf/Zu merkt ereignisse.mjs (data-collapsible).
 * Bei einer ausgewaehlten Bestellung (auftrag=) steht es offen, ohne die gemerkte Wahl zu aendern.
 */
function zuerstKlaerenKarte(klaeren, rot, einzeln) {
  let offen = einzeln;
  try { if (!einzeln) offen = localStorage.getItem('tp-heute-einkauf-klaeren') === '1'; } catch { /* ohne Speicher: zu */ }
  const zahlen = [rot ? `<span class="wait-crit">${rot} blockiert</span>` : '', klaeren.length > rot ? `<span class="wait-warn">${klaeren.length - rot} prüfen</span>` : ''].filter(Boolean).join(' · ');
  return `<details class="card section plain-details problem-card"${einzeln ? '' : ' data-collapsible="einkauf-klaeren"'}${offen ? ' open' : ''}>
      <summary><h2>Zuerst klären</h2><span class="preview">${zahlen}</span></summary>
      <div><p class="small muted">Rot = blockiert, Gelb = vor dem Bestellen prüfen</p><div class="rows">${klaeren.map(einkaufAuftragZeile).join('')}</div></div>
    </details>`;
}

/** Filter nach Auftragsfluss-Schritt. Ohne Auswahl: alles ausser "Erledigt". */
function afFilterChips(allePositionen) {
  const zaehler = { offen: 0, bestellt: 0, eingetroffen: 0, erledigt: 0, eigen: 0, gesperrt: 0 };
  for (const p of allePositionen) zaehler[positionsGruppe(p)] += 1;
  const af = afNorm(state.route.params.get('af'));
  // Gesperrte Muster bleiben offene Arbeit (Kunde informieren), sind aber nicht "Noch zu bestellen".
  const offenGesamt = zaehler.offen + zaehler.bestellt + zaehler.eingetroffen + zaehler.eigen + zaehler.gesperrt;
  return `<div class="chips" role="group" aria-label="Nach Auftragsfluss filtern">
    <button type="button" class="chip" data-param="af" data-value="" aria-pressed="${!af}">Alle offenen<span class="c">· ${plural(offenGesamt, 'Position', 'Positionen')}</span></button>
    ${Object.keys(AF_FILTER_LABEL).map(k => `<button type="button" class="chip" data-param="af" data-value="${k}" aria-pressed="${af === k}">${esc(AF_FILTER_LABEL[k])}<span class="c">${zaehler[k]}</span></button>`).join('')}
  </div>`;
}

export function viewEinkaufBestellungen() {
  ensureEinkaufBestellungen();
  ensureEinkaufAuftragsstatus();
  const auftragId = state.route.params.get('auftrag');
  const art = state.route.params.get('art');
  const d = einkauf.bestellungen ? bestellartDaten(filtereAuftrag(einkauf.bestellungen, auftragId), art) : null;
  if (!d && einkauf.loadingBestellungen) return `<div class="empty">Lade Bestellübersicht …</div>`;
  if (d?.fehler) return stoerungState(d, 'Die Bestelldaten');
  if (!d || !d.verfuegbar) return emptyState('Keine Bestelldaten verfügbar.', d?.hinweis || 'Quelle fehlt oder ist leer.');
  const { ware, muster, gruppe } = einkaufPositionenMitStand(d);
  // Gesperrte Muster sind kein "ohne Großhändler-ID" (#1996): sie werden nie bestellt.
  const sperre = sperrListe();
  const aktiv = aktiveAuftraege(d).map(a => ohneGesperrteKlaerung(a, sperre, afEintragFuer));
  const klaeren = aktiv.filter(a => a.ampel === 'rot' || a.ampel === 'gelb').sort((a, b) => (a.ampel === 'rot' ? 0 : 1) - (b.ampel === 'rot' ? 0 : 1));
  const rot = klaeren.filter(a => a.ampel === 'rot').length;
  const af = afNorm(state.route.params.get('af'));
  // Reihenfolge wie in den Karten: Ware, Muster, Nachfassen (Inhaber 2026-10-14). Die Zahl
  // offener Kundenauftraege steht unten bei "Alle offenen Auftraege".
  const nachfassen = nachfassenSumme(d);
  // Bestellt und an unseren Kettler unterwegs: dort abholen (bzw. von dort verschicken lassen).
  // Mit Abholort bestellt (lib/lieferweg.mjs kettlerAbholort): nichts ist unterwegs - wir holen beim Lieferanten ab und bringen es hin.
  const ueberKettler = ware.filter(p => afEintragFuer(p)?.status === 'bestellt' && istUeberKettler(afEintragFuer(p)));
  const abzuholen = ueberKettler.filter(p => kettlerAbholort(afEintragFuer(p))).length;
  const zumKettler = ueberKettler.length - abzuholen;
  const abgeschlossen = af === 'erledigt' ? abgeschlosseneAuftraegeKarte(auftragId) : '';
  // Lieferantenstand (lib/beschaffung.mjs): offene Anfragen, fehlende AB, Abweichungen, Verspaetung - nur wenn > 0.
  const ls = lieferantenstandZahlen(ware);
  return `
    ${['muster', 'ware'].includes(art) ? `<p class="notice">Nur ${art === 'muster' ? 'Muster' : 'Ware'} · <a href="#/einkauf?tab=lieferant">Alle Bestellungen zeigen</a></p>` : ''}
    ${auftragId ? `<p class="no-print"><a href="#/heute">← Zurück zu Heute</a> · <a href="#/einkauf?tab=lieferant">Alle Aufträge</a></p><p class="notice">Nur die ausgewählte Bestellung${aktiv[0]?.name ? ` ${esc(aktiv[0].name)}` : ''}. ${!aktiv.length ? 'Sie ist nicht mehr offen oder nicht in den aktuellen Daten.' : ''}</p>` : ''}
    <div class="band">
      ${art === 'muster' ? '' : bandItem(ware.filter(p => gruppe(p) === 'offen').length, 'Ware zu bestellen', 'warn')}
      ${art === 'ware' ? '' : bandItem(muster.filter(p => gruppe(p) === 'offen').length, 'Muster zu bestellen', 'warn')}
      ${bandItem(nachfassen.auftraege, nachfassen.auftraege === 1 ? 'Auftrag nachfassen' : 'Aufträge nachfassen', nachfassen.stufe || 'warn')}
      ${ls.angefragt ? bandItem(ls.angefragt, ls.angefragt === 1 ? 'Lieferant angefragt' : 'Lieferanten angefragt', 'plain') : ''}
      ${ls.abFehlt ? bandItem(ls.abFehlt, ls.nachfassen ? `AB fehlt · ${ls.nachfassen} nachfassen` : 'AB fehlt', 'warn') : ''}
      ${ls.abweichung ? bandItem(ls.abweichung, 'AB weicht ab', 'warn') : ''}
      ${ls.verspaetet ? bandItem(ls.verspaetet, 'Liefertermin überschritten', 'crit') : ''}
      ${abzuholen ? bandItem(abzuholen, 'Ware beim Lieferanten abholen (für Kettler)', 'plain') : ''}
      ${zumKettler ? bandItem(zumKettler, 'Ware unterwegs zum Kettler', 'plain') : ''}
      ${muster.some(p => gruppe(p) === 'eigen') ? bandItem(muster.filter(p => gruppe(p) === 'eigen').length, 'Muster haben wir da', 'plain') : ''}
      ${bandItem(rot, rot === 1 ? 'Auftrag mit Problem' : 'Aufträge mit Problem', 'crit')}
    </div>
    ${klaeren.length ? zuerstKlaerenKarte(klaeren, rot, !!auftragId) : ''}
    <div class="section-bar"><h2 class="section-title" style="margin:0">${art === 'muster' ? 'Muster bestellen je Lieferant' : art === 'ware' ? 'Ware bestellen je Lieferant' : 'Bestellen je Lieferant'}</h2>${afFilterChips([...ware, ...muster])}</div>
    ${abgeschlossen}
    ${lieferantenKartenHtml({ gruppeKarte: einkaufGruppeKarte, daten: d })}
    <details class="card section plain-details"><summary><h2>Alle offenen Aufträge</h2><span class="preview">${aktiv.length}</span></summary>
      <div class="rows" style="margin-top:10px">${aktiv.map(einkaufAuftragZeile).join('') || emptyState('Keine offenen Aufträge.', '')}</div>
    </details>
    ${(d.testauftraege || []).length ? `<details style="margin-top:20px">
      <summary style="cursor:pointer;font-weight:600">Testbestellungen (${d.testauftraege.length}) – zählen in keiner Kennzahl</summary>
      <p class="small muted" style="margin:6px 0">Tag „TESTBESTELLUNG" oder Shopify-Feld test=true. Fließen nicht in Auftragsampel, Einkauf oder Shop-Zahlen ein.</p>
      <div class="rows">${d.testauftraege.map(einkaufAuftragZeile).join('')}</div>
    </details>` : ''}
    <p class="small muted" style="margin-top:12px">Stand der Bestellungen: ${esc(fmtDateTime(d.exportiertAm || d.erstellt))} · Wartezeit: gelb ab 7 Tagen (nachhaken), rot ab 14. Ware bestellst du selbst. Nur vollständige, kostenlose Muster kann das Dashboard selbst per Mail bestellen – die stehen dann schon als „bestellt“ da.</p>`;
}

/**
 * Im Filter "Erledigt": Auftraege mit abgeschlossenen Artikeln, je mit "Wieder öffnen…".
 * Auch Testbestellungen, deren Artikel in keiner Lieferanten-Gruppe stehen - sonst gaebe es
 * fuer sie keinen Weg zurueck.
 */
function abgeschlosseneAuftraegeKarte(auftragId) {
  const art = state.route.params.get('art');
  const alle = bestellartDaten({ auftraege: alleAuftraege() }, art).auftraege;
  const liste = alle.filter(a => !auftragId || String(a.id) === String(auftragId)).map(a => ({ a, erledigt: erledigtePositionen(a) })).filter(x => x.erledigt.length);
  if (!liste.length) return '';
  const zeile = ({ a, erledigt }) => {
    const e = afEintragFuer({ orderId: a.id, lineItemId: erledigt[0].lineItemId });
    const wer = e?.erledigtAm ? ` · abgeschlossen ${esc(fmtDateTime(e.erledigtAm))}${e.erledigtVon ? ` von @${esc(e.erledigtVon)}` : ''}` : '';
    return `<div class="order-row">
      <div class="order-main">
        <div class="t"><a href="${esc(a.adminUrl || '')}" target="_blank" rel="noopener" title="In Shopify öffnen">${esc(a.name)} ↗</a> <span class="muted small">${fmtDate(a.datum)}</span>${a.testbestellung ? ' <span class="badge plain">Testbestellung</span>' : ''}</div>
        <div class="small muted">${plural(erledigt.length, 'Artikel', 'Artikel')} erledigt${wer}${e?.erledigtNotiz ? ` · Grund: ${esc(e.erledigtNotiz)}` : ''}</div>
      </div>
      ${istNurLesend() ? '' : ['muster', 'ware'].includes(art) ? erledigt.map(p => `<button type="button" class="btn btn-sm btn-ghost" data-af-reopen="${esc(a.id)}" data-af-item="${esc(p.lineItemId)}">${esc(p.titel)} wieder öffnen…</button>`).join('') : `<button type="button" class="btn btn-sm btn-ghost" data-af-reopen="${esc(a.id)}" title="Artikel zurück in die Arbeitsliste holen">Wieder öffnen…</button>`}
    </div>`;
  };
  return `<section class="card section"><div class="card-head"><h3>Abgeschlossene Aufträge</h3><span class="more muted">Versehentlich abgeschlossen? „Wieder öffnen" holt die Artikel zurück.</span></div><div class="rows">${liste.map(zeile).join('')}</div></section>`;
}
