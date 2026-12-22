/**
 * API der Ladenpost (#/post, #3427): verbindet das Laden-Postfach (operations/lib/ladenpost.mjs) mit der Kundenakte.
 * Nur lesend. Mailinhalte werden nirgends abgelegt; im Arbeitsspeicher stehen nur die Ordnerliste (1 Minute) und
 * je geoeffneter Mail die Gegenadresse, damit keine Kundenadresse in einer URL landet.
 */
import { ApiError } from './dashboard-api.mjs';
import * as post from '../operations/lib/ladenpost.mjs';
import { gesendetAn, leseLadenZugang, ladenPostfachPfad } from '../operations/lib/laden-mails.mjs';
import { lesePostfach, postfachPfad } from '../operations/lib/nachfass-versand.mjs';
import { leseStammdaten, stammdatenPfad, stammdatenFuer } from '../operations/lib/lieferanten.mjs';
import { domainVon, lieferantZurDomain } from '../docs/ai-dashboard/lib/lieferbelege.mjs';

const ORDNER_FRISCH_MS = 60_000;
const GEMERKT_MAX = 300;
const VERLAUF_TAGE = 365;

export function createLadenpost({ api, dir, now = () => new Date(), lib = post, hauptGesendet = gesendetAn }) {
  let ordnerCache = null;
  const gemerkt = new Map(); // Mail-ID -> { adresse, betreff }

  function zugang() {
    const z = leseLadenZugang(ladenPostfachPfad(dir()));
    if (z.zugang) return z.zugang;
    throw new ApiError(503, z.hinweis || 'Das Postfach für den Laden ist noch nicht eingerichtet.');
  }
  /** Nicht eingerichtet ist kein Serverfehler: Ordner und Liste melden es als Hinweis (200), die Ansicht zeigt ihn. */
  function ohneZugang() {
    try { zugang(); return null; } catch (e) { return { verfuegbar: false, fehler: true, hinweis: e.message }; }
  }
  const hauptZugang = () => { try { return lesePostfach(postfachPfad(dir())).zugang || null; } catch { return null; } };
  /** Unsere eigenen Adressen: alles unter den Domains der beiden Postfaecher. */
  function istEigen(z) {
    const domains = [z.benutzer, hauptZugang()?.benutzer].map(a => domainVon(a || '')).filter(Boolean);
    return adresse => domains.includes(domainVon(adresse));
  }
  async function hole(arbeit) {
    try { return await arbeit(); } catch (e) {
      if (e instanceof ApiError) throw e;
      const text = lib.ladenpostFehlerText(e);
      // Nie 502: die Oberflaeche haelt das fuer einen Neustart des Dienstes und fragt mehrfach nach.
      throw new ApiError(/^(Diese|Der Anhang)/.test(text) ? 404 : 503, text);
    }
  }
  function merke(id, wert) {
    gemerkt.delete(id);
    gemerkt.set(id, wert);
    if (gemerkt.size > GEMERKT_MAX) gemerkt.delete(gemerkt.keys().next().value);
  }

  async function mail(id) {
    const z = zugang();
    const m = await hole(() => lib.mailLesen(z, { id }, { istEigen: istEigen(z) }));
    merke(id, { gegenueber: m.gegenueber, betreff: m.betreff });
    return m;
  }

  function lieferantVon(adresse) {
    try {
      const stammdaten = leseStammdaten(stammdatenPfad(dir()));
      const id = lieferantZurDomain(domainVon(adresse), { stammdaten });
      return id ? stammdatenFuer(stammdaten, id).name || null : null;
    } catch { return null; }
  }

  /** Kundenakte ueber die Mailadresse, sonst ueber eine Bestellnummer im Betreff ("#1234", z. B. Shop-Mails). */
  function akte(adresse, betreff) {
    const perMail = adresse ? api.kundenDetail({ key: `email:${adresse}` }) : null;
    if (perMail?.verfuegbar) return { ...perMail, ueber: 'mail' };
    const nummer = /#\d{3,6}\b/.exec(betreff || '')?.[0];
    if (!nummer) return null;
    const t = (api.kundenSuche({ q: nummer }).treffer || []).filter(k => (k.bestellungen || []).some(b => b.name === nummer));
    const d = t.length === 1 ? api.kundenDetail({ key: t[0].key }) : null;
    return d?.verfuegbar ? { ...d, ueber: 'nummer', nummer } : null;
  }

  function bestellungAus(a) {
    return {
      name: a.name, datum: a.datum, art: a.auftragsart || null, storniert: Boolean(a.storniert),
      positionen: (a.positionen || []).filter(p => !p.eigenleistung).slice(0, 6).map(p => [p.kundenmenge || p.menge, p.titel, p.farbe && p.farbe !== '–' ? p.farbe : null].filter(Boolean).join(' · ')),
      naechster: a.zeitleisteAbgeschlossen ? null : a.naechsterSchritt?.text || null,
      schritte: (a.verlauf || []).filter(s => s.zustand === 'erledigt' && s.am).map(s => ({ label: s.label, am: s.am })),
    };
  }

  return {
    async ordner() {
      const fehlt = ohneZugang();
      if (fehlt) return fehlt;
      const z = zugang();
      if (!ordnerCache || now() - ordnerCache.am > ORDNER_FRISCH_MS) ordnerCache = { am: now(), liste: await hole(() => lib.ordnerListe(z)) };
      return { ordner: ordnerCache.liste, stand: ordnerCache.am.toISOString() };
    },
    async liste({ ordner = '', q = '', versatz = 0 } = {}) {
      const fehlt = ohneZugang();
      if (fehlt) return fehlt;
      const z = zugang();
      if (q && String(q).trim().length < 3) throw new ApiError(400, 'Bitte mindestens 3 Zeichen eingeben.');
      return { ...(await hole(() => lib.mailListe(z, { ordner, q, versatz }, { istEigen: istEigen(z) }))), stand: now().toISOString() };
    },
    mail: ({ id }) => mail(id),
    async anhang({ id, teil }) { const z = zugang(); return hole(() => lib.anhangLesen(z, { id, teil })); },

    /** Rechte Spalte: wer ist das, was ist offen, was ist schon passiert. Fehlt eine Quelle, sagt es `hinweise`. */
    async kunde({ id }) {
      const z = zugang();
      if (!gemerkt.has(id)) await mail(id);
      const { gegenueber, betreff } = gemerkt.get(id);
      const adresse = gegenueber?.adresse || null;
      const lieferant = adresse ? lieferantVon(adresse) : null;
      const a = lieferant ? null : akte(adresse, betreff);
      const bestellungen = (a?.kunde?.auftraege || []).filter(b => !b.testbestellung).slice(0, 12).map(bestellungAus);
      // Bei einer Shop-Mail ist das Gegenueber ein Automat: Mails und Antworten zaehlen dann fuer den Kunden der Bestellung.
      const kundenMail = a?.ueber === 'nummer' ? String(a.kunde.kunde?.email || '').toLowerCase() : adresse;
      const hinweise = [];
      const haupt = !lieferant && kundenMail && kundenMail.includes('@') ? hauptZugang() : null;
      const [mails, antworten] = await Promise.all([
        kundenMail && kundenMail.includes('@') ? lib.mailsMit(z, kundenMail, { tage: VERLAUF_TAGE, jetzt: now() }).catch(() => { hinweise.push('Frühere Mails konnten gerade nicht geladen werden.'); return []; }) : [],
        haupt ? hauptGesendet([kundenMail], { hauptZugang: haupt, tage: VERLAUF_TAGE }).catch(() => { hinweise.push('Ob schon aus dem Hauptpostfach geantwortet wurde, ist gerade nicht bekannt.'); return []; }) : [],
      ]);
      const k = a?.kunde?.kunde || {};
      const echt = v => (v && v !== '–' ? v : null);
      return {
        art: lieferant ? 'lieferant' : a ? 'kunde' : 'unbekannt',
        name: lieferant || echt(k.name) || gegenueber?.name || adresse || 'Unbekannt',
        adresse: kundenMail || null, telefon: echt(k.telefon) || echt(a?.kunde?.lieferadresse?.telefon) || null,
        key: a?.kunde?.key || null, ueberNummer: a?.ueber === 'nummer' ? a.nummer : null,
        bestellungen: bestellungen.map(({ schritte, ...b }) => b),
        verlauf: lib.kundenVerlauf({ mails, bestellungen, hauptAntworten: antworten.map(x => new Date(x.am).toISOString()) }),
        hinweise,
      };
    },
  };
}
