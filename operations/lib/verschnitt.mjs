/**
 * Verschnitt je Bestellposition: welche Flaeche der Lieferant geschnitten (und berechnet) hat, gegen die Flaeche, die der
 * Kunde bezahlt. Reine Bibliothek, nur Auswertung: bestellt nichts, aendert keinen Bestellweg, empfiehlt kein Drehen.
 *
 * Woher die bestellte Flaeche kommt, in dieser Reihenfolge (`quelle`):
 *   beleg        Rechnung oder AB aus der Belegsammlung der Rentabilitaetsrechnung (qm_berechnet, Klasse R/AB)
 *   ab           gelesene Auftragsbestaetigung (`pdf.ab`, ab-abgleich.mjs)
 *   vermerk      gespeichertes Bestellmass beim Haken "bestellt" (Weg ueber den Kettler)
 *   abgeleitet   Belegsammlung ohne eigenen Beleg (Klasse A, G)
 *   gerechnet    wie die Bestellmail es bestellt (volle Rollenbreite bzw. Raummass) - kein Beleg
 *
 * Regeln des Inhabers: Raummass schneidet weiter der Lieferant (21.12.2026) - dort ist die bestellte Flaeche das Stueck.
 * Velours und Hochflor werden nicht gedreht (15.12.2026): lag ein solches Stueck quer, steht `florGedreht` an der Zeile.
 * Das ist nur ein Befund; ob ein EINZELNER Teppich quer liegen darf, ist nicht entschieden.
 */
import { bestellmassFuerAuswahl } from './lieferanten.mjs';
import { kettelZuschnitt, wirdGekettelt, KETTEL_PUFFER_CM } from './kettelpuffer.mjs';

const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const zahl = x => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const summe = l => l.reduce((a, b) => a + b, 0);
const BELEGT = new Set(['R', 'AB']);
/** Ab hier zaehlt eine Differenz: darunter sind es Rundungen (0,01-m2-Preise, halbe Zentimeter). */
const AB_M2 = 0.05;

/** Verkaufte Flaeche in m2; null bei Ware, die nicht nach Flaeche verkauft wird. */
function verkauft(p) {
  const n = zahl(Number(p.mengeBestellt));
  const e = p.masspruefung?.einheit;
  return n === null ? null : e === '× 0,01 m²' ? n / 100 : e === 'm²' ? n : null;
}

function fertigmass(p) {
  const z = kettelZuschnitt(p.ausfuehrung ?? []);
  return z ? { b: z.breiteCm - KETTEL_PUFFER_CM, l: z.laengeCm - KETTEL_PUFFER_CM } : null;
}

/** Laufmeter mal Rollenbreite aus der Bestellmenge ("4,35 lfm × 4,00 m"). */
function ausLaufmetern(p) {
  const m = p.bestellSoll?.einheit === 'lfm' ? p.bestellSoll : p.bestellmenge?.einheit === 'lfm' ? p.bestellmenge : null;
  const breite = m && /lfm × (\d+(?:,\d+)?) m\b/.exec(m.text ?? '');
  return breite && zahl(m.menge) ? { m2: r2(m.menge * Number(breite[1].replace(',', '.'))), rolleCm: Number(breite[1].replace(',', '.')) * 100 } : null;
}

/** Anteil einer Position an einer Flaeche, die nur fuer die ganze Bestellung bekannt ist. */
const anteilig = (gesamt, teil, alle) => (alle > 0 ? r2(gesamt * teil / alle) : null);

/**
 * Reststueck in cm, wenn genau ein Teppich aus einem Stueck in voller Rollenbreite kommt. Welche Seite quer lag, sagt die
 * geschnittene Laenge: laengs liegt die laengste Seite, die hineinpasst (283 cm geschnitten: 280 laengs, nicht 200).
 */
function reststueck(f, rolleCm, laengeCm) {
  if (!f || !(rolleCm > 0) || !(laengeCm > 0)) return null;
  const lagen = [{ quer: f.b, laengs: f.l, gedreht: false }, { quer: f.l, laengs: f.b, gedreht: true }]
    .filter(x => x.quer <= rolleCm && x.laengs <= laengeCm + 0.5).sort((x, y) => y.laengs - x.laengs);
  if (!lagen.length) return null;
  const { quer, gedreht } = lagen[0];
  const breite = rolleCm - quer - KETTEL_PUFFER_CM;
  return { gedreht: gedreht && f.b !== f.l, rest: breite > 0 ? { breiteCm: r2(breite), laengeCm: Math.round(laengeCm) } : null };
}

/**
 * @param {object[]} auftraege  aufbereitete Bestellungen (operations/lib/bestelluebersicht.mjs)
 * @param {object} o
 * @param {object} [o.statusAlle]  Auftragsfluss (`orderId::lineItemId`)
 * @param {object} [o.kaeufe]      Belegsammlung je Bestellnummer: { klasse, qm_verkauft, qm_berechnet }
 * @param {Map<string, number>} [o.abM2]  lineItemId -> bestaetigte Flaeche (abFlaechen)
 * @param {(id:string)=>object|null} [o.stammdatenVon]  Stammdaten des Lieferanten
 * @returns {object[]}  je Flaechenposition: { orderName, datum, lineItemId, lieferant, titel, farbe, verkauftM2, bestelltM2, mehrM2,
 *   quelle, anteilig, rest:{breiteCm,laengeCm}|null, florGedreht:boolean, grund:string|null }
 */
export function verschnittJePosition(auftraege = [], { statusAlle = {}, kaeufe = {}, abM2 = new Map(), stammdatenVon = () => null } = {}) {
  const zeilen = [];
  for (const a of auftraege ?? []) {
    if (a?.storniert || a?.testbestellung) continue;
    const flaechen = (a.positionen ?? []).filter(p => !p.istMuster && !p.eigenleistung && verkauft(p) > 0);
    if (!flaechen.length) continue;
    const eintragVon = p => statusAlle?.[`${a.id}::${p.lineItemId}`] ?? null;
    const beleg = kaeufe?.[a.name] ?? null;
    const alleVerkauft = summe(flaechen.map(verkauft));
    // Der Beleg gilt je Bestellung. Er zaehlt nur, wenn er dieselbe verkaufte Flaeche nennt - sonst fehlt eine Position.
    const belegPasst = zahl(beleg?.qm_berechnet) > 0 && Math.abs((zahl(beleg.qm_verkauft) ?? alleVerkauft) - alleVerkauft) <= 0.5;
    const gekettelt = flaechen.filter(p => wirdGekettelt(p.ausfuehrung));
    for (const p of flaechen) {
      const vk = verkauft(p);
      const f = fertigmass(p);
      const zeile = { orderName: a.name, datum: a.datum, lineItemId: p.lineItemId, lieferant: p.lieferant ?? null, titel: p.titel ?? null, farbe: p.farbe ?? null,
        verkauftM2: r2(vk), bestelltM2: null, mehrM2: null, quelle: null, anteilig: false, rest: null, florGedreht: false, grund: null };
      zeilen.push(zeile);
      if (f && vk > 3 * Math.max(1, f.b * f.l / 1e4)) { zeile.grund = 'verkaufte Menge passt nicht zum Fertigmaß'; continue; }
      const eintrag = eintragVon(p);
      const bm = eintrag?.bestellmass?.bestellt ? eintrag.bestellmass : null;
      const lfm = ausLaufmetern(p);
      const setze = (m2, quelle, teil = false) => { if (zeile.bestelltM2 === null && m2 > 0) Object.assign(zeile, { bestelltM2: r2(m2), quelle, anteilig: teil }); };
      // Ein gemeinsames Stueck teilen sich die Mitglieder nach verkaufter Flaeche.
      const ausMass = (x) => {
        const m2 = x.bestellt.b * x.bestellt.l / 1e4 * (x.gemeinsam ? 1 : x.stueck ?? 1);
        if (!x.gemeinsam) return [m2, false];
        const mitglieder = flaechen.filter(q => (x.gruppeIds ?? []).includes(String(q.lineItemId)));
        return [anteilig(m2, vk, summe(mitglieder.map(verkauft))), true];
      };
      const mehrere = flaechen.length > 1;
      const ausBeleg = mehrere ? anteilig(zahl(beleg?.qm_berechnet) ?? 0, vk, alleVerkauft) : zahl(beleg?.qm_berechnet);
      if (belegPasst && BELEGT.has(beleg.klasse)) setze(ausBeleg, 'beleg', mehrere);
      if (abM2.has(p.lineItemId)) setze(abM2.get(p.lineItemId), 'ab');
      if (bm) setze(ausMass(bm)[0], 'vermerk', ausMass(bm)[1]);
      if (belegPasst && beleg.klasse !== 'U') setze(ausBeleg, 'abgeleitet', mehrere);
      // Ohne Beleg: so, wie die Bestellmail bestellt. Kettelt der Lieferant oder geht es direkt zum Kunden, zaehlt das Stueck.
      let gerechnet = null;
      if (zeile.bestelltM2 === null) {
        const direkt = eintrag?.ueber === 'kunde' || !gekettelt.includes(p);
        gerechnet = direkt ? null : bestellmassFuerAuswahl(p, stammdatenVon(p.lieferant), flaechen, { statusAlle, nur: new Set(gekettelt.map(q => q.lineItemId)) });
        if (gerechnet) setze(ausMass(gerechnet)[0], 'gerechnet', ausMass(gerechnet)[1]);
        else if (f) setze(f.b * f.l / 1e4, 'gerechnet');
        else if (lfm) setze(lfm.m2, 'gerechnet');
      }
      if (zeile.bestelltM2 === null) { zeile.grund = 'bestellte Fläche nicht belegt und nicht berechenbar'; continue; }
      zeile.mehrM2 = r2(zeile.bestelltM2 - zeile.verkauftM2);
      const rolle = Number(p.ausRolleCm) || null;
      // Ein Reststueck laesst sich nur nennen, wenn das Stueck diesem einen Teppich gehoert und in voller Breite kam.
      if (!zeile.anteilig && f && rolle && zeile.mehrM2 > AB_M2) {
        const r = reststueck(f, rolle, zeile.bestelltM2 * 1e4 / rolle);
        zeile.rest = r?.rest ?? null;
        zeile.florGedreht = p.florVerlauf === true && r?.gedreht === true;
      }
    }
  }
  return zeilen;
}

/**
 * Bestaetigte Flaeche je Bestellposition aus gelesenen AB. Grundlage sind die Befunde des AB-Abgleichs: nur Zeilen, die
 * genau einer Position gehoeren und in m2 bestaetigt sind; nennen mehrere AB dieselbe Position, gilt die neueste.
 */
export const abFlaechen = (befunde = []) => new Map([...befunde].sort((a, b) => String(a.datum).localeCompare(String(b.datum))).flatMap(f => (f.flaechen ?? []).map(x => [x.lineItemId, x.m2])));

const istRest = (r, minB, minL) => r && Math.min(r.breiteCm, r.laengeCm) >= minB && Math.max(r.breiteCm, r.laengeCm) >= minL;

/** Summen: Mehrflaeche und Minderflaeche getrennt, damit das Aufrunden auf ganze m2 keinen Verschnitt verdeckt. */
export function verschnittSummen(zeilen = []) {
  const gerechnet = zeilen.filter(z => z.bestelltM2 !== null);
  const je = (liste, schluessel) => {
    const m = new Map();
    for (const z of liste) { const k = schluessel(z); m.set(k, [...(m.get(k) ?? []), z]); }
    return [...m.entries()].map(([k, l]) => ({ schluessel: k, ...zahlen(l) })).sort((a, b) => String(a.schluessel).localeCompare(String(b.schluessel)));
  };
  const zahlen = (l) => {
    const verkauftM2 = r2(summe(l.map(z => z.verkauftM2)));
    const mehr = l.filter(z => z.mehrM2 > AB_M2);
    const mehrM2 = r2(summe(mehr.map(z => z.mehrM2)));
    return { positionen: l.length, verkauftM2, bestelltM2: r2(summe(l.map(z => z.bestelltM2))), mitMehr: mehr.length, mehrM2,
      wenigerM2: r2(-summe(l.filter(z => z.mehrM2 < -AB_M2).map(z => z.mehrM2))), anteil: verkauftM2 > 0 ? mehrM2 / verkauftM2 : null };
  };
  const reste = gerechnet.map(z => z.rest).filter(Boolean);
  const flaeche = l => r2(summe(l.map(r => r.breiteCm * r.laengeCm / 1e4)));
  const gross = reste.filter(r => istRest(r, 50, 50) && r.breiteCm * r.laengeCm >= 1e4);
  return {
    gesamt: zahlen(gerechnet), ohneAngabe: zeilen.length - gerechnet.length, belegt: gerechnet.filter(z => ['beleg', 'ab'].includes(z.quelle)).length,
    jeMonat: je(gerechnet, z => String(z.datum ?? '').slice(0, 7)), jeLieferant: je(gerechnet, z => z.lieferant ?? '?'),
    reste: { stuecke: reste.length, ab1m2: gross.length, ab1m2Flaeche: flaeche(gross), ab100cm: gross.filter(r => istRest(r, 100, 100)).length }, florGedreht: gerechnet.filter(z => z.florGedreht).length,
  };
}

const de = (x, n = 2) => (x === null || x === undefined ? '–' : x.toLocaleString('de-DE', { minimumFractionDigits: n, maximumFractionDigits: n }));
const QUELLE = { beleg: 'Rechnung/AB', ab: 'AB gelesen', vermerk: 'Bestellmaß', abgeleitet: 'abgeleitet', gerechnet: 'gerechnet' };

/** Ausgabe fuer `npm run -s verschnitt`: Bestellnummern, Artikel und Flaechen, keine Kundennamen und keine Preise. */
export function verschnittText(zeilen, { alle = false } = {}) {
  const s = verschnittSummen(zeilen);
  const g = s.gesamt;
  const kurz = z => `${de(z.mehrM2)} m² mehr bei ${z.mitMehr} von ${z.positionen} Positionen (${z.anteil === null ? '–' : `${de(z.anteil * 100, 0)} %`} der verkauften ${de(z.verkauftM2)} m²)`;
  const liste = zeilen.filter(z => z.bestelltM2 !== null && (alle || z.mehrM2 > AB_M2)).sort((a, b) => b.mehrM2 - a.mehrM2);
  return [
    `Verschnitt: ${kurz(g)}. Belegt durch Rechnung oder AB: ${s.belegt} von ${g.positionen}; ohne Angabe: ${s.ohneAngabe}.`,
    `Umgekehrt ${de(g.wenigerM2)} m² weniger bestellt als verkauft (der Shop rundet Meterware auf ganze m² auf).`,
    `Reststücke, rechnerisch und nicht bestätigt: ${s.reste.stuecke}, davon ${s.reste.ab1m2} ab 1 m² und 50 cm Breite (${de(s.reste.ab1m2Flaeche)} m²), ${s.reste.ab100cm} davon ab 100 cm Breite.`,
    ...(s.florGedreht ? [`Velours/Hochflor quer zur Rolle gelegt: ${s.florGedreht} (Regel „nicht drehen“ prüfen).`] : []),
    '', 'Je Monat:', ...s.jeMonat.map(z => `  ${z.schluessel}  ${kurz(z)}`),
    'Je Lieferant:', ...s.jeLieferant.map(z => `  ${z.schluessel}  ${kurz(z)}`),
    '', 'Je Bestellposition:',
    ...liste.map(z => `  ${z.orderName}  ${z.titel ?? ''}: verkauft ${de(z.verkauftM2)}, bestellt ${de(z.bestelltM2)}, mehr ${de(z.mehrM2)} m² · ${QUELLE[z.quelle]}${z.anteilig ? ', anteilig' : ''}${z.rest ? ` · Rest ${de(z.rest.breiteCm, 0)} × ${de(z.rest.laengeCm, 0)} cm` : ''}${z.florGedreht ? ' · Flor quer' : ''}`),
    ...zeilen.filter(z => z.bestelltM2 === null).map(z => `  ${z.orderName}  ${z.titel ?? ''}: ${z.grund}`),
  ].join('\n');
}
