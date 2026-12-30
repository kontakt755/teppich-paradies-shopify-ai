/**
 * Ansicht "Ladenpost" (#/post): Laden-Postfach im Vollbild. Vier Spalten: Arbeit und Ordner, Mails, Mail, Kunde.
 * Liste, Mail und Kunde tragen je eine feste Kopfzeile auf gleicher Hoehe (spaltenKopf), nur der Inhalt darunter rollt.
 * Das Schreibfenster steht in ansichten/post-schreiben.mjs. Gesendet wird nur mit dem Knopf "Senden".
 * Mails erscheinen ausschliesslich als Text (kein fremdes HTML, nichts wird von aussen nachgeladen). Links und Nummern
 * macht lib/ladenpost.mjs anklickbar; Bilder sind Anhaenge aus dem Postfach und kommen erst auf Klick.
 */
import { state } from '../kern/zustand.mjs';
import { esc, fmtDate, fmtDateTime, stehendeHinweise, toast } from '../kern/helfer.mjs';
import { fetchEinkauf, orgSchreiben } from '../kern/api.mjs';
import { render } from '../kern/render.mjs';
import { kundenLinkWert } from '../lib/kunden-linkwert.mjs';
import { AELTER_TAGE, GRUPPEN, SCHLIESST, STAENDE, bereichVon, gruppeVon, initialen, kurzZeit, tagGruppe, sortiereVorgaenge, startAbschnitte, statusTeile, tagPlus, tagVon, teileZitat, ungeoeffneteMails, verlaufMit, verlinkt } from '../lib/ladenpost.mjs';
import { rueckfrage } from '../bausteine/rueckfrage.mjs';
import { andereReiter, beiBriefWeg, briefBeginnen, briefEingabe, briefFuer, briefHinweis, briefKlick, briefMaske, briefOhneMail, letzteNeue, mailsGesehen, netzText, offeneBriefe } from './post-schreiben.mjs';

/** Strichsymbole wie im Menue (index.html). Immer neben oder mit einem Text (aria-label), nie allein als Bedeutung. */
const SYMBOLE = {
  start: '<path d="M4.500 11 12 4.500l7.500 6.500v8.500h-15z"/><path d="M10 19.500v-5h4v5"/>',
  neu: '<rect x="3.500" y="5.500" width="17" height="13" rx="1.500"/><path d="m4 7 8 6 8-6"/>',
  wir: '<circle cx="12" cy="8" r="3.500"/><path d="M5 19.500c.6-3.800 3.300-5.500 7-5.500s6.400 1.700 7 5.500"/>',
  faellig: '<path d="M6.500 16.500v-5.500a5.500 5.500 0 0 1 11 0v5.500l1.500 1.500H5z"/><path d="M10.500 20.500h3"/>',
  kunde: '<circle cx="12" cy="12" r="8"/><path d="M12 7.500V12l3 2"/>',
  lieferant: '<path d="M3.500 7h10v9.500h-10zM13.500 10.500h4l3 3v3h-7z"/><circle cx="7.500" cy="17.500" r="1.700"/><circle cx="16.500" cy="17.500" r="1.700"/>',
  spaeter: '<rect x="4" y="5.500" width="16" height="14" rx="1.500"/><path d="M4 10h16M8.500 3.500v4M15.500 3.500v4"/>',
  erledigt: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  eingang: '<path d="M4 13.500 6.500 5.500h11l2.500 8v5H4z"/><path d="M4 13.500h4.500l1.200 2.500h4.600l1.200-2.500H20"/>',
  gesendet: '<path d="M20 4.500 3.500 11l6.500 3 3 6.500z"/><path d="m10 14 4-4"/>',
  entwurf: '<path d="m5 19 1-4L16 5l3 3L9 18z"/>',
  papierkorb: '<path d="M5 7h14M9.500 7V4.500h5V7M6.500 7l1 12.500h9l1-12.500M10.500 10.500v5.500M13.500 10.500v5.500"/>',
  spam: '<circle cx="12" cy="12" r="8"/><path d="M12 7.500v5.500M12 16v.200"/>',
  ordner: '<path d="M3.500 6.500h6l2 2.500h9v9.500h-17z"/>',
  antwort: '<path d="M9.500 6 4 11.500 9.500 17"/><path d="M4 11.500h9c4 0 6.500 2 7 6.500"/>',
  weiter: '<path d="M14.500 6 20 11.500 14.500 17"/><path d="M20 11.500h-9c-4 0-6.500 2-7 6.500"/>',
};
const symbol = name => `<svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true">${SYMBOLE[name] || SYMBOLE.ordner}</svg>`;
/** Kreis mit Anfangsbuchstaben: beim Ueberfliegen findet das Auge den Kunden schneller. Der Name steht immer daneben. */
const kreis = name => `<span class="post-kreis" aria-hidden="true">${esc(initialen(name))}</span>`;
/** Feste Kopfzeile einer Spalte: bleibt beim Rollen stehen und trennt die Bereiche auf einer gemeinsamen Linie. */
const spaltenKopf = (inhalt, art = '') => `<div class="post-spaltenkopf${art ? ` ${art}` : ''}">${inhalt}</div>`;

const NEU_LADEN_MS = 60 * 1000;
const WER_KEY = 'tp-post-wer';
/**
 * Platz-Kennung: ein Zufallswert je Browser, einmal erzeugt und hier gespeichert, ohne Personenbezug. Jede Schreibaktion
 * schickt sie mit: am Laden-PC und an weiteren Plaetzen arbeiten alle mit demselben Notzugang (Inhaber 23.12.), und
 * derselbe Name an zwei Plaetzen soll wie ein Kollege gefragt werden (Gegenpruefung P2-2). Abmelden loescht sie nicht:
 * sie gehoert zum Platz, nicht zur Person. Ist der Speicher gesperrt, gilt eine Kennung je geoeffneter Seite.
 */
const PLATZ_KEY = 'tp-post-platz';
let platzNotfall = '';
const zufallsKennung = () => { const c = globalThis.crypto; return c?.getRandomValues ? Array.from(c.getRandomValues(new Uint8Array(12)), x => x.toString(16).padStart(2, '0')).join('') : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`; };
export function platzKennung() {
  try {
    const da = localStorage.getItem(PLATZ_KEY);
    if (/^[A-Za-z0-9_-]{8,64}$/.test(da || '')) return da;
    const neu = zufallsKennung();
    localStorage.setItem(PLATZ_KEY, neu);
    if (localStorage.getItem(PLATZ_KEY) === neu) return neu;
  } catch { /* Speicher gesperrt */ }
  platzNotfall ||= zufallsKennung();
  return platzNotfall;
}
/** Bin ich das (Name und Platz)? Ohne Kennung am Eintrag (aelterer Stand) zaehlt nur der Name. */
const binIch = (name, platz, ich = werBinIch()) => Boolean(name) && name === ich && (!platz || platz === platzKennung());
const nameAnderswo = (name, platz, ich = werBinIch()) => (name === ich && platz && platz !== platzKennung() ? `${name} an einem anderen Platz` : name);
const TIPPPAUSE_MS = 30_000;
let getippt = 0;
// Beim Oeffnen steht "Was ist zu tun" (Uebersicht), nicht der Posteingang: der ist links einen Klick entfernt.
const leer = () => ({ listeY: null, rueck: null, uebergabe: null, abwesendOffen: false, ordnerAuf: false, rueckruf: null, rueckrufTag: null, arbeit: null, bereich: 'start', gruppe: 'aktuell', neu: letzteNeue(),  datum: null, ordner: null, liste: null, wahl: null, mail: null, kunde: null, bilder: null, schluessel: '', ungelesen: false, q: '', laedtListe: false, laedtMehr: false, timer: null, anfrage: 0 });
let post = leer();
/**
 * Die Arbeitsliste, wie sie zuletzt auf dem Bildschirm stand. Im Hintergrund und beim Tippen holt die Ansicht still
 * neu, ohne zu zeichnen: Klicks in der Liste gelten trotzdem nur fuer das, was zu sehen war.
 */
let gezeigt = null;
/**
 * Getippte Notizen je Kunde: sie bleiben beim Umschalten, Verschieben und Verlassen der Ansicht stehen und liegen bis
 * zum Speichern auch in diesem Browser (Neuladen, Absturz, Wegklicken). Abmelden loescht sie (notizenVerwerfen).
 */
const NOTIZ_PRAEFIX = 'tp-post-notiz:';
const NOTIZ_AUFHEBEN_MS = 14 * 86_400_000;
const notizen = new Map();
try {
  for (const name of Object.keys(localStorage)) {
    if (!name.startsWith(NOTIZ_PRAEFIX)) continue;
    let d = null; try { d = JSON.parse(localStorage.getItem(name)); } catch { /* unlesbar */ }
    if (typeof d?.text === 'string' && d.text.trim() && Date.now() - d.am < NOTIZ_AUFHEBEN_MS) notizen.set(name.slice(NOTIZ_PRAEFIX.length), d.text);
    else localStorage.removeItem(name);
  }
} catch { /* Speicher gesperrt: dann nur im Arbeitsspeicher */ }
const notizKey = () => post.kunde?.adresse || post.wahl;
function notizWeg(key) {
  notizen.delete(key);
  try { localStorage.removeItem(NOTIZ_PRAEFIX + key); } catch { /* Speicher gesperrt */ }
}
function notizMerken(key, text) {
  if (!key) return;
  if (!String(text || '').trim()) { notizWeg(key); return; }
  notizen.set(key, text);
  try { localStorage.setItem(NOTIZ_PRAEFIX + key, JSON.stringify({ text, am: Date.now() })); } catch { /* Speicher voll oder gesperrt */ }
}
/**
 * Beim Abmelden: angefangene Notizen und "Ich bin" auf diesem Rechner loeschen. Sonst handelte, wer sich danach am
 * gemeinsamen Rechner anmeldet, unter dem Namen des Vorgaengers (Ladentag-Simulation 23.12.).
 */
/**
 * Vor dem Abmelden: liegen getippte, ungespeicherte Notizen da, erst fragen (sie gehen sonst verloren, Gesamtpruefung P3-2).
 * true = abmelden.
 */
export function abmeldenErlaubt() {
  const n = [...notizen.values()].filter(x => String(x || '').trim()).length;
  if (!n) return true;
  return window.confirm(`${n === 1 ? 'Eine ungespeicherte Notiz geht' : `${n} ungespeicherte Notizen gehen`} beim Abmelden verloren. Trotzdem abmelden?`);
}
export function notizenVerwerfen() {
  try { localStorage.removeItem(WER_KEY); } catch { /* Speicher gesperrt */ }
  for (const key of [...notizen.keys()]) notizWeg(key);
  try { for (const name of Object.keys(localStorage)) if (name.startsWith(NOTIZ_PRAEFIX)) localStorage.removeItem(name); } catch { /* Speicher gesperrt */ }
}
const hol = pfad => fetchEinkauf(pfad, { servertext: true });

const hier = () => state.route.view === 'post';
/** Neu zeichnen, ohne dass der Tastaturfokus auf dem Knopf verloren geht. */
function zeichne() {
  if (!hier()) return;
  const el = document.activeElement?.closest?.('#main button, #main select');
  const merkmal = el && [...el.attributes].find(a => /^data-(post|brief)-/.test(a.name));
  const spalte = el?.closest('[data-post-rolle]')?.dataset.postRolle;
  // Fokus auf der Mailueberschrift (nach dem Sprung am Handy) ueberlebt das Neuzeichnen, etwa wenn der Kunde nachlaedt.
  const aufTitel = Boolean(document.activeElement?.matches?.('#main .post-lesen .post-titel[tabindex="-1"]'));
  render();
  titelSetzen();
  if (aufTitel) { document.querySelector('#main .post-lesen .post-titel[tabindex="-1"]')?.focus?.({ preventScroll: true }); return; }
  if (!merkmal || document.activeElement !== document.body) return;
  // Der Klappknopf ist breit unsichtbar und nimmt dort keinen Fokus an: nie als Rueckfall.
  const neu = document.querySelector(`#main [${merkmal.name}="${CSS.escape(merkmal.value)}"]`) || (spalte && document.querySelector(`#main [data-post-rolle="${spalte}"] button:not(.post-klappknopf)`));
  // Am Handy klappt die Ordnerliste nach der Auswahl zu: dann steht der Fokus auf ihrem Knopf.
  (neu?.closest?.('.post-ordner-inhalt.post-zu') && schmal() ? document.querySelector('#main [data-post-klappe]') : neu)?.focus({ preventScroll: true });
}
/** Zahl im Reitertitel: neue Arbeit faellt auch auf, wenn gerade eine andere Seite offen ist. */
function titelSetzen() {
  if (!hier() || !post.arbeit) return;
  const n = ['neu', 'wir', 'faellig'].reduce((s, a) => s + zuTun(a).length, 0);
  document.title = `${n ? `(${n}) ` : ''}Ladenpost · Teppich Dashboard`;
}
andereReiter(() => zeichne());

/**
 * "schreibt gerade": fuer jede angefangene Mail meldet die Ansicht dem Server Kunde und Name, nie den Text. Jede Minute
 * mit dem Auffrischen und beim ersten Tippen; gesendet oder verworfen endet es sofort, sonst nach drei Minuten Stille.
 */
let gemeldet = 0;
function schreibtMelden() {
  const wer = werBinIch();
  if (!wer) return;
  gemeldet = Date.now();
  for (const b of offeneBriefe()) orgSchreiben('/api/laden/post-schreibt', { id: b.id, an: b.an, wer, platz: platzKennung() }).catch(() => {});
}
beiBriefWeg(b => { const wer = werBinIch(); if (wer && b.an?.trim()) orgSchreiben('/api/laden/post-schreibt', { id: b.id, an: b.an, wer, platz: platzKennung(), fertig: true }).catch(() => {}); });
const adr = (pfad, p) => `/api/laden/${pfad}?${new URLSearchParams(p)}`;

/** Gilt nur fuer heute: am gemeinsamen Rechner stuende sonst morgen noch der Name von gestern. */
export const werBinIch = () => { try { const [tag, w] = JSON.parse(localStorage.getItem(WER_KEY) || '[]'); return tag === tagVon(new Date()) && personen().includes(w) ? w : ''; } catch { return ''; } };
const personen = () => post.arbeit?.personen || post.ordner?.personen || post.kunde?.personen || [];
/** Wer heute laut Eintrag nicht da ist: an ihn wird nicht uebergeben. */
const heuteWeg = () => { const heute = tagVon(new Date()); return new Set((post.arbeit?.abwesend || []).filter(a => a.von <= heute && a.bis >= heute).map(a => a.wer)); };

/** Beim Betreten und Verlassen der Route (gleiche Stellen wie ladenRouteAbgleichen). */
export function postRouteAbgleichen() {
  // Ordner, Suche und offene Mail bleiben stehen: wer kurz in die Kundenakte wechselt, macht danach dort weiter.
  if (hier() && !post.timer) { post.timer = setInterval(auffrischen, NEU_LADEN_MS); if (post.ordner) queueMicrotask(() => { auffrischen(); if (post.wahl && post.kunde) holeKunde(post.wahl); }); }
  if (!hier() && post.timer) { clearInterval(post.timer); post.timer = null; }
}

async function holeOrdner() {
  const p = post;
  const d = await hol('/api/laden/post-ordner');
  if (p !== post) return;
  // Ein Aussetzer beim stillen Auffrischen nimmt die vorhandenen Ordner nicht weg.
  if (!d.fehler || !post.ordner) post.ordner = d;
  zeichne();
}

async function holeArbeit({ still = false } = {}) {
  const p = post;
  const d = await hol('/api/laden/post-vorgaenge');
  if (p !== post) return;
  if (!d.fehler || !post.arbeit) post.arbeit = d;
  if (still) { titelSetzen(); return; }
  zeichne();
  // Kam zum offenen Kunden etwas Neues, die rechte Spalte nachziehen: eine Mail (Stand) oder ein Eintrag von einem
  // anderen Platz (`zuletzt`, auch Notiz und Nachfassdatum, die den Stand nicht aendern).
  const k = post.kunde?.vorgang;
  const v = k?.adresse && post.arbeit.vorgaenge?.find(x => x.adresse === k.adresse);
  const merkmal = v && `${post.wahl}|${v.stand.am}|${v.zuletzt || ''}`;
  if (v && (v.stand.am > (k.stand?.am || '') || (v.zuletzt || null) !== (k.zuletzt || null)) && nachgezogen !== merkmal) { nachgezogen = merkmal; holeKunde(post.wahl); }
}
let nachgezogen = '';

/** Aktionen laufen nacheinander, keine geht verloren; nur derselbe Klick noch einmal wird uebergangen. */
let kette = Promise.resolve();
const offen = new Set();
/**
 * Worum es bei einem Fehlerhinweis geht: er steht noch da, wenn schon eine andere Mail offen ist. Der Betreff kommt aus dem
 * Laden-Postfach (aus kontakt@ kennt die Ansicht nur Zeitpunkte).
 */
const gemeint = () => {
  const betreff = String(post.mail?.betreff || '').trim();
  return betreff ? `Mail „${betreff.length > 40 ? `${betreff.slice(0, 39).trimEnd()}…` : betreff}“` : post.kunde?.name || '';
};
const mitBezug = (worum, text) => (worum ? `${worum}: ${text}` : text);
/**
 * `worum`: Mail, Kunde oder Person des Klicks, steht vor einem Fehlertext. `darfFragen`: lehnt der Server mit der Frage nach
 * dem Rueckruf eines Kollegen ab, kommt { frage, rueckruf } zurueck statt einer Fehlermeldung.
 */
function tu(pfad, rumpf, gut, worum = '', { darfFragen = false, nochmal = false } = {}) {
  const schluessel = JSON.stringify([pfad, rumpf]);
  if (offen.has(schluessel)) return Promise.resolve(null);
  offen.add(schluessel);
  const alteWeg = stehendeHinweise();
  const lauf = kette.then(async () => {
    try {
      const r = await orgSchreiben(`/api/laden/${pfad}`, { ...rumpf, platz: platzKennung() });
      alteWeg();
      toast(gut(r));
      return r;
    } catch (e) {
      if (darfFragen && e.status === 409 && e.daten?.rueckruf) return { frage: e.message, rueckruf: e.daten.rueckruf };
      toast(mitBezug(worum, netzText(e)), 'err');
      // Jemand war schneller: zeigen, was jetzt gilt, damit der naechste Klick auf dem neuen Stand beruht.
      if (e.status === 409) { holeArbeit(); if (post.wahl && post.kunde) holeKunde(post.wahl); }
      // Keine Antwort (Netz, 5xx) ist keine Ablehnung: derselbe Klick darf wiederholt werden.
      return nochmal && !(e.status < 500) ? { gestoert: true } : null;
    } finally { offen.delete(schluessel); }
  });
  kette = lauf;
  return lauf;
}

/**
 * Bis wann die Mails dieses Kunden auf dem Bildschirm stehen (Uhr des Servers). Steht ueber der Mail der Hinweis auf
 * eine neuere, gilt nur die offene Mail als gesehen: die neuere hat niemand gelesen.
 */
const gesehen = () => (post.mail && post.kunde && neuereMail(post.mail) ? post.mail.gesehen : post.kunde?.gesehen || post.mail?.gesehen) || null;

/** Mails, die an diesem Platz seit dem Laden der Seite geoeffnet wurden (nur Arbeitsspeicher). */
const geoeffnet = new Set();
/**
 * Vor einem Klick, der den Kunden aus "zu tun" nimmt, und vor dem Senden einer Antwort: Hat er seit unserem letzten Schritt
 * mehrere Mails geschickt und ist eine davon noch ungeoeffnet, fragt die Ansicht (Weg 16). "Abbrechen" ist die Vorgabe und
 * laesst alles, wie es ist; entschieden wird immer von Hand.
 */
async function alleGesehen(aktion) {
  if ((aktion !== 'senden' && !SCHLIESST.includes(aktion)) || !post.kunde) return true;
  const { neu, ungeoeffnet } = ungeoeffneteMails({ verlauf: post.kunde.verlauf || [], eintraege: post.kunde.vorgang?.eintraege || [], offen: post.mail?.id || null, geoeffnet });
  if (!ungeoeffnet) return true;
  const von = post.kunde.name ? `Von ${post.kunde.name}` : 'Von diesem Kunden';
  const da = neu === ungeoeffnet ? `${von} ${neu === 1 ? 'ist eine neue Mail da, die' : `sind ${neu} neue Mails da, die`} noch nicht geöffnet ${neu === 1 ? 'ist' : 'sind'}.`
    : `${von} sind ${neu} neue Mails da, ${ungeoeffnet === 1 ? 'eine davon ist' : `${ungeoeffnet} davon sind`} noch nicht geöffnet.`;
  return rueckfrage(`${da} Bitte erst alle ansehen.`, { ja: aktion === 'senden' ? 'Trotzdem senden' : 'Trotzdem eintragen' });
}

/**
 * Vor dem Senden einer Antwort auf die gezeigte Mail (Pruefung PR 3549, P2): dieselbe Frage wie vor "Erledigt". Nach dem
 * Senden wartet der Kunde auf uns nicht mehr, eine nie geoeffnete aeltere Mail verschwaende sonst aus "zu tun".
 */
async function vorDemSenden(b) {
  if (!(['antwort', 'allen'].includes(b.art) && b.id && post.wahl === b.id && post.kunde)) return true;
  const ja = await alleGesehen('senden');
  // Waehrend der Frage Ansicht oder Mail gewechselt (etwa "In Ordner legen" lief noch): im Zweifel nicht senden, aber nie
  // still - das Schreibfenster sagt es und behaelt den Entwurf (Pruefung PR 3553, zweite Runde).
  // Seite gewechselt: keine Meldung auf der fremden Seite (still), der Grund steht beim Entwurf. Andere Mail offen oder die Mail
  // verschoben: dann fuehrt der Weg ueber "Als neue Mail weiterschreiben" (Pruefung PR 3553, dritte Runde, P3).
  if (!hier()) return { nichtGesendet: 'Nicht gesendet: Du hattest die Seite gewechselt. Dein Entwurf ist gespeichert, bitte noch einmal auf „Senden“ klicken.', still: true };
  if (post.wahl !== b.id) return { nichtGesendet: 'Nicht gesendet: Die Mail ist nicht mehr offen. Dein Entwurf ist gespeichert. Öffne die Mail wieder und klicke noch einmal auf „Senden“; liegt sie nicht mehr hier, nimm „Als neue Mail weiterschreiben“.' };
  return Boolean(ja);
}

async function vorgang(aktion, { text = '', nachfassenAm = null, an = null } = {}) {
  const id = post.wahl; const key = notizKey();
  if (!werBinIch()) { toast('Bitte oben auswählen, wer du bist.', 'err'); document.querySelector('#postWer')?.focus(); return; }
  if (!(await alleGesehen(aktion)) || post.wahl !== id) return;
  const name = post.kunde?.name || '';
  const rumpf = { id, aktion, text, wer: werBinIch(), ...(an ? { an } : {}), nachfassenAm, gesehen: gesehen(), klick: post.kunde?.vorgang?.klick ?? null };
  const worum = gemeint();
  const gut = r => klickMeldung(aktion, { name, an, r });
  let v = await tu('post-vorgang', rumpf, gut, worum, { darfFragen: true });
  // "Ist angekommen" naehme den Rueckruf eines Kollegen weg: erst fragen, "Abbrechen" laesst alles, wie es ist.
  if (v?.frage) {
    const ja = post.wahl === id && await rueckfrage(v.frage, { ja: 'Trotzdem eintragen' });
    if (post.wahl !== id) return;
    if (!ja) { holeKunde(id); return; }
    v = await tu('post-vorgang', { ...rumpf, bestaetigt: v.rueckruf }, gut, worum);
  }
  if (!v) return;
  if (text && (notizen.get(key) || '').trim() === text) notizWeg(key);
  if (aktion === 'uebergeben') post.uebergabe = null;
  if (aktion === 'erledigt' && v.zuletzt && v.adresse) rueckgaengigAnbieten(`Erledigt${name ? `: ${name}` : ''}.`, [{ adresse: v.adresse, eintrag: v.zuletzt }]);
  if (aktion === 'rueckruf') Object.assign(post, { rueckruf: null, rueckrufTag: null });
  if (post.wahl === id && post.kunde) { post.kunde.vorgang = v; post.datum = null; }
  zeichne();
  holeArbeit();
}

/**
 * Rueckmeldung nach einem Klick rechts: sagt, was jetzt gilt (Fuenf-Minuten-Test 23.12.: "Eingetragen bei …" nach
 * „Ich übernehme“, „Angerufen“ und „Datum speichern“ liess offen, was eingetragen war).
 */
function klickMeldung(aktion, { name = '', an = null, r = null } = {}) {
  const bei = name ? ` bei ${name}` : '';
  const tag = r?.stand?.nachfassenAm ? tagText(r.stand.nachfassenAm) : '';
  const texte = {
    uebergeben: `Übergeben an ${an}`,
    uebernehmen: `Du kümmerst dich${name ? ` um ${name}` : ''}`,
    abloesen: `Du kümmerst dich jetzt${name ? ` um ${name}` : ''}`,
    zurueckgeben: `Zurückgegeben${name ? `: ${name}` : ''}. Jetzt kümmert sich niemand.`,
    angerufen: `Anruf eingetragen${bei}`,
    'nicht-erreicht': `„Nicht erreicht“ eingetragen${bei}`,
    rueckruf: `Rückruf${tag ? ` am ${tag}` : ''} eingetragen${bei}`,
    nachfassen: tag ? `Am ${tag} steht ${name || 'der Kunde'} unter „Heute fällig“.` : 'Datum gespeichert',
    notiz: `Notiz gespeichert${bei}`,
    erledigt: `Erledigt${name ? `: ${name}` : ''}`,
    oeffnen: `Wieder offen${name ? `: ${name}` : ''}`,
    'versand-angekommen': `Eingetragen: Die Mail ist angekommen${bei}.`,
    'versand-nicht-angekommen': `Eingetragen: Die Mail ist nicht angekommen${bei}. Jetzt neu schreiben.`,
  };
  return texte[aktion] || `Eingetragen${bei}`;
}

async function verschiebe(ziel) {
  const id = post.wahl;
  const name = post.kunde?.name || '';
  const betreff = gemeint();
  const v = await tu('post-verschieben', { id, ziel, wer: werBinIch() || null, klick: post.kunde?.vorgang?.klick ?? null }, r => `Verschoben nach ${r.nach}${r.offen ? '. Der Kunde steht jetzt unter „Wir sind dran“.' : r.erledigt ? `. ${name || 'Der Kunde'} steht jetzt unter „Erledigt“.` : ''}`, betreff);
  if (!v) return;
  if (post.liste?.mails) post.liste = { ...post.liste, mails: post.liste.mails.filter(m => m.id !== id) };
  if (post.wahl === id) Object.assign(post, { wahl: null, mail: null, kunde: null });
  if (v.rueck) rueckgaengigAnbieten(`In den Papierkorb gelegt: ${betreff || 'die Mail'}.`, [], { korb: v.rueck });
  else zeichne();
  holeOrdner(); holeListe({ still: true }); holeArbeit();
}

async function abwesendSetzen() {
  if (!werBinIch()) { toast('Bitte oben auswählen, wer du bist.', 'err'); document.querySelector('#postWer')?.focus(); return; }
  const wert = s => document.querySelector(s)?.value || '';
  const person = wert('#postAbwesendWer'); const von = wert('#postAbwesendVon'); const bis = wert('#postAbwesendBis');
  const r = await tu('post-abwesend', { aktion: 'setzen', person, von, bis, wer: werBinIch() }, () => `Eingetragen: ${person} ist ${von === bis ? `am ${tagText(von)}` : `vom ${tagText(von)} bis ${tagText(bis)}`} nicht da.`, `Abwesenheit ${person}`.trim());
  if (!r) return;
  post.abwesendOffen = false;
  if (post.arbeit) post.arbeit.abwesend = r.abwesend;
  zeichne();
  holeArbeit();
}
async function abwesendWeg(id) {
  if (!werBinIch()) { toast('Bitte oben auswählen, wer du bist.', 'err'); document.querySelector('#postWer')?.focus(); return; }
  const weg = (post.arbeit?.abwesend || []).find(a => a.id === id);
  const r = await tu('post-abwesend', { aktion: 'entfernen', id, wer: werBinIch() }, () => 'Eintrag entfernt', weg ? `Abwesenheit ${weg.wer}` : '');
  if (!r) return;
  if (post.arbeit) post.arbeit.abwesend = r.abwesend;
  // Ein offenes "Rückgängig" nach "Erledigt" wiegt schwerer und bleibt stehen (Pruefung PR 3561); entfernt ist trotzdem.
  if (weg && !(post.rueck && !post.rueck.abwesend)) rueckgaengigAnbieten(`Entfernt: ${weg.wer}, ${weg.von === weg.bis ? tagText(weg.von) : `${tagText(weg.von)} bis ${tagText(weg.bis)}`}`, [], { abwesend: { person: weg.wer, von: weg.von, bis: weg.bis } });
  else zeichne();
  holeArbeit();
}

async function markiere(id, gelesen) {
  const worum = gemeint();
  const alteWeg = stehendeHinweise();
  try { await orgSchreiben('/api/laden/post-gelesen', { id, gelesen }); } catch (e) { if (!gelesen) toast(mitBezug(worum, netzText(e)), 'err'); return; }
  for (const m of [post.mail, ...(post.liste?.mails || [])]) if (m?.id === id) m.gelesen = gelesen;
  if (!gelesen) { alteWeg(); toast('Als ungelesen markiert'); }
  zeichne();
  holeOrdner();
}

/**
 * Rueckfrage beim Senden (ein Kollege hat inzwischen geschrieben): die rechte Spalte holt den neuen Stand gleich, sonst
 * lehnte der naechste Klick (etwa "Erledigt") mit dem alten Stand noch einmal ab (Vorfuehrung, Uebung 6).
 */
export function nachDerRueckfrage() {
  if (!hier()) return;
  if (post.wahl) holeKunde(post.wahl);
  holeArbeit({ still: true });
}

/** Nach dem Senden: Mail gilt als beantwortet, Verlauf und Listen neu holen. */
export function nachDemSenden(brief) {
  if (!hier()) return;
  if (post.mail && post.wahl === brief.id && brief.art !== 'weiter') post.mail.beantwortet = true;
  if (post.wahl) holeKunde(post.wahl);
  holeOrdner(); holeListe({ still: true }); holeArbeit();
}

async function holeListe({ mehr = false, still = false } = {}) {
  const p = post;
  const nr = ++post.anfrage;
  if (mehr) post.laedtMehr = true; else if (!still) { post.liste = null; post.laedtListe = true; }
  if (!still) zeichne();
  const d = await hol(adr('post-liste', { ordner: post.q ? '' : post.schluessel, q: post.q, nach: mehr ? post.liste.weiter : '', ungelesen: post.ungelesen && !post.q ? '1' : '' }));
  // Eine spaetere Auswahl hat Vorrang vor einer langsamen frueheren Antwort.
  if (p !== post || nr !== post.anfrage) return;
  Object.assign(post, { laedtListe: false, laedtMehr: false });
  if (still && d.fehler) return;
  if (mehr && !d.fehler) post.liste = { ...d, mails: [...post.liste.mails, ...d.mails] };
  else if (!mehr) {
    // Stilles Auffrischen holt nur die erste Seite; schon geladene aeltere Mails bleiben darunter stehen.
    const grenze = still && d.weiter && post.liste?.mails?.length > d.mails.length ? d.mails.at(-1)?.am : null;
    const aelter = grenze ? post.liste.mails.filter(m => m.am < grenze && !d.mails.some(x => x.id === m.id)) : [];
    post.liste = aelter.length ? { ...d, weiter: post.liste.weiter, mails: [...d.mails, ...aelter] } : d;
  }
  zeichne();
}

/**
 * Bis 860 px stehen Liste und Mail untereinander und die Seite rollt (stile/post.css). Nach dem Klick auf eine Mail
 * an den Anfang der Mail springen, bei "Zurück zur Liste" an die alte Stelle der Liste (CC-RUNDGANG A1).
 */
const schmal = () => Boolean(globalThis.matchMedia?.('(max-width: 860px)').matches);
const feldAktiv = () => Boolean(document.activeElement?.matches?.('input, textarea, select, [contenteditable="true"]'));
/** `fokus`: Tastatur und Bildschirmleser landen auf der Mailueberschrift statt auf der Seite (Pruefung PR 3561). */
function zurMail({ fokus = false } = {}) {
  if (!schmal()) return;
  document.querySelector('#main [data-post-rolle="lesen"]')?.scrollIntoView?.({ block: 'start' });
  if (fokus) document.querySelector('#main .post-lesen .post-titel[tabindex="-1"]')?.focus?.({ preventScroll: true });
}
/** Die gemerkte Stelle gilt nur fuer dieselbe Liste: nach Suche oder Ordnerwechsel bleibt die Seite, wo sie ist. */
const listeKennung = () => `${post.bereich}|${post.schluessel}|${post.q}`;
function zurListe() {
  const l = post.listeY; post.listeY = null;
  if (schmal() && l && l.liste === listeKennung() && Number.isFinite(l.y)) globalThis.scrollTo?.(0, l.y);
}

/** `springen`: Klick in der Liste oder im Verlauf - am Handy an den Anfang der Mail, noch einmal, sobald sie geladen ist. */
async function oeffne(id, neu = null, { springen = false } = {}) {
  const p = post;
  bilderWeg();
  Object.assign(post, { wahl: id, mail: null, kunde: null, datum: null, neu });
  zeichne();
  if (id === null) return;
  if (springen) zurMail();
  const y0 = globalThis.scrollY ?? 0;
  const mail = await hol(adr('post-mail', { id }));
  if (p !== post || post.wahl !== id) return;
  // Wer beim Laden schon rollt oder in ein Feld tippt, wird nicht zurueckgeholt (Pruefung PR 3561).
  const ruhig = Math.abs((globalThis.scrollY ?? 0) - y0) < 2 && !feldAktiv();
  post.mail = mail;
  zeichne();
  if (springen && ruhig) zurMail({ fokus: !mail.fehler });
  if (mail.fehler) return;
  geoeffnet.add(id);
  if (!mail.gelesen) markiere(id, true);
  holeKunde(id);
}

async function holeKunde(id) {
  const p = post;
  const kunde = await hol(adr('post-kunde', { id }));
  if (p !== post || post.wahl !== id) return;
  post.kunde = kunde;
  // Getippt, bevor der Kunde bekannt war: die Notiz zieht von der Mail zur Adresse mit.
  if (kunde.adresse && notizen.has(id) && !notizen.has(kunde.adresse)) { notizMerken(kunde.adresse, notizen.get(id)); notizWeg(id); }
  if (kunde.adresse && kunde.gesehen && post.mail && !neuereMail(post.mail)) mailsGesehen(kunde.adresse, kunde.gesehen);
  zeichne();
}

/** Bilder der Mail einmal holen und im Reiter behalten: jedes Neuzeichnen lud sie sonst erneut aus dem Postfach. */
function bilderWeg() { for (const b of post.bilder || []) if (b.url) URL.revokeObjectURL(b.url); post.bilder = null; }
async function holeBilder() {
  const { wahl, mail } = post;
  const meine = mail.dateien.filter(zeigbar).map(d => ({ ...d, url: '', fehler: false }));
  post.bilder = meine;
  zeichne();
  for (const b of meine) {
    try {
      const r = await fetch(adr('post-anhang', { id: wahl, teil: b.teil }));
      if (!r.ok) throw new Error(String(r.status));
      const url = URL.createObjectURL(await r.blob());
      if (post.bilder !== meine) { URL.revokeObjectURL(url); return; }
      b.url = url;
    } catch { b.fehler = true; }
    if (post.bilder !== meine) return;
    zeichne();
  }
}
const zeigbar = d => !d.klein && /^image\/(jpeg|png|gif|webp)$/.test(d.typ);

function auffrischen() {
  schreibtMelden();
  // Im Hintergrund nur die Zahl im Reitertitel nachziehen.
  if (document.hidden) { holeArbeit({ still: true }); return; }
  // Wer gerade tippt oder ein Auswahlfeld offen hat, soll nicht unterbrochen werden; die Zahl im Reitertitel stimmt trotzdem.
  const aktiv = document.activeElement;
  if (aktiv?.matches?.('#main select, #main input[type=date]') || (aktiv?.matches?.('#main textarea, #main input') && Date.now() - getippt < TIPPPAUSE_MS)) { holeArbeit({ still: true }); return; }
  // Markierten Text nicht unter der Maus wegziehen.
  const auswahl = window.getSelection?.();
  if (auswahl && !auswahl.isCollapsed && document.querySelector('#main')?.contains(auswahl.anchorNode)) { holeArbeit({ still: true }); return; }
  holeArbeit();
  if (post.laedtListe || post.laedtMehr || post.q) return;
  holeOrdner();
  holeListe({ still: true });
}

const stoerung = d => `<div class="notice warn" role="status">${esc(d.hinweis || 'Das hat nicht geklappt.')} <button type="button" class="btn btn-sm" data-post-neu>Noch einmal versuchen</button></div>`;

function ordnerSpalte() {
  if (!post.ordner) return '<p class="post-hinweis">Lade …</p>';
  if (post.ordner.fehler) return stoerung(post.ordner);
  const knopf = o => `<li><button type="button" class="post-ordner" data-post-ordner="${esc(o.schluessel)}"${!post.q && !post.bereich && (post.schluessel === o.schluessel || (!post.schluessel && o.art === 'eingang')) ? ' aria-current="true"' : ''}>${symbol(o.art)}<span${o.name.includes('/') ? ' class="post-unter"' : ''}>${esc(o.name.split('/').at(-1))}</span><span class="post-zahl${o.ungelesen ? ' post-neu' : ''}">${o.ungelesen || o.mails || ''}</span></button></li>`;
  return `<h2 class="post-gruppe">Ordner</h2><ul class="post-liste">${post.ordner.ordner.map(knopf).join('')}</ul>`;
}

const BEREICHE = [['start', 'Übersicht'], ['neu', 'Neu'], ['wir', 'Wir sind dran'], ['faellig', 'Heute fällig'], ['kunde', 'Warten auf Kunde'], ['lieferant', 'Warten auf Lieferant'], ['spaeter', 'Wieder melden'], ['erledigt', 'Erledigt']];
/** Jeder Vorgang steht in genau einer Liste (bereichVon in lib/ladenpost.mjs). */
const imBereich = (art, arbeit = post.arbeit) => (arbeit?.vorgaenge || []).filter(v => bereichVon(v) === art);
const inGruppe = (g, arbeit = post.arbeit) => imBereich('wir', arbeit).filter(v => gruppeVon(v) === g);
/** Was die Zahl links zaehlt: dieselbe Menge, die nach dem Klick dasteht. */
const zuTun = art => (art === 'wir' ? inGruppe('aktuell') : imBereich(art));

function arbeitSpalte() {
  if (post.ordner?.fehler) return '';
  if (!post.arbeit) return '<h2 class="post-gruppe">Was ist zu tun</h2><p class="post-hinweis">Lade …</p>';
  if (post.arbeit.fehler) return `<h2 class="post-gruppe">Was ist zu tun</h2>${stoerung(post.arbeit)}`;
  return `<h2 class="post-gruppe">Was ist zu tun</h2><ul class="post-liste">${BEREICHE.map(([art, text]) => {
    // Die Uebersicht zeigt dieselben Vorgaenge wie die Listen darunter: keine eigene Zahl.
    const n = art === 'start' ? 0 : zuTun(art).length;
    return `<li><button type="button" class="post-ordner" data-post-bereich="${art}"${!post.q && post.bereich === art ? ' aria-current="true"' : ''}>${symbol(art)}<span>${text}</span><span class="post-zahl${n && ['neu', 'wir', 'faellig'].includes(art) ? ' post-neu' : ''}">${n || ''}</span></button></li>`;
  }).join('')}</ul>`;
}

const tagText = tag => `${tag.slice(8, 10)}.${tag.slice(5, 7)}.`;
/**
 * Wer nicht im Laden ist: eintragen, ansehen, entfernen. Seine offenen Vorgaenge stehen dann fuer alle oben unter
 * "Ohne Vertretung – bitte übernehmen". Nichts wird umgehaengt, keine Mail geht raus.
 */
function abwesendBlock() {
  if (!post.arbeit || post.arbeit.fehler || post.ordner?.fehler) return '';
  const liste = post.arbeit?.abwesend || [];
  const heute = tagVon(new Date());
  const zeile = a => `<li class="small"><span>${esc(a.wer)}: ${a.von === a.bis ? tagText(a.von) : `${tagText(a.von)} bis ${tagText(a.bis)}`}</span> <button type="button" class="btn btn-sm" data-post-abwesend-weg="${esc(a.id)}" aria-label="Eintrag für ${esc(a.wer)} entfernen">Entfernen</button></li>`;
  const form = post.abwesendOffen ? `<div class="post-klappe" role="group" aria-label="Abwesenheit eintragen">
      <label class="small">Wer? <select id="postAbwesendWer">${personen().map(n => `<option>${esc(n)}</option>`).join('')}</select></label>
      <label class="small">von <input type="date" id="postAbwesendVon" value="${heute}" min="${heute}" max="${tagPlus(new Date(), 180)}"></label>
      <label class="small">bis <input type="date" id="postAbwesendBis" value="${heute}" min="${heute}" max="${tagPlus(new Date(), 270)}"></label>
      <div class="post-knoepfe"><button type="button" class="btn btn-primary" data-post-abwesend-setzen>Eintragen</button><button type="button" class="btn" data-post-abwesend-auf>Abbrechen</button></div>
    </div>` : '';
  return `<h2 class="post-gruppe">Nicht im Laden</h2>${liste.length ? `<ul class="post-liste post-abwesend">${liste.map(zeile).join('')}</ul>` : '<p class="post-hinweis small">Alle sind da.</p>'}
    ${post.abwesendOffen ? form : '<button type="button" class="post-link post-abwesend-knopf" data-post-abwesend-auf>Abwesenheit eintragen</button>'}`;
}

/** "Neu" zeigt nur Kunden: sagen, was sonst noch ungelesen im Posteingang liegt. */
function restImPosteingang() {
  const n = post.bereich === 'neu' && !post.ordner?.fehler ? post.ordner?.ordner?.find(o => o.art === 'eingang')?.ungelesen || 0 : 0;
  return `${post.bereich === 'neu' ? '<p class="post-hinweis small">Hier stehen Kundenmails der letzten 30 Tage.</p>' : ''}${n ? `<p class="post-hinweis small">Im Posteingang ${n === 1 ? 'ist 1 Mail' : `sind ${n} Mails`} ungelesen, auch von Kollegen, Lieferanten und Automaten. <button type="button" class="btn btn-sm" data-post-ungelesene>Ungelesene zeigen</button></p>` : ''}`;
}
const LEER = { neu: 'Keine neue Kundenmail.', wir: 'Gerade wartet niemand auf uns.', faellig: 'Heute muss niemand erinnert werden.', kunde: 'Kein Kunde ist gerade dran.', lieferant: 'Kein Lieferant ist gerade dran.', spaeter: 'Für später ist nichts vorgemerkt.', erledigt: 'Noch nichts erledigt.' };
const GRUPPE_TEXT = { bestaetigung: 'Auftragsbestätigungen brauchen meist keine Antwort.', aelter: `Seit mehr als ${AELTER_TAGE} Tagen offen, niemand kümmert sich.` };
function gruppenKopf(n) {
  return `<div class="post-gruppen" role="group" aria-label="Liste filtern">${Object.entries(GRUPPEN).map(([g, text]) => `<button type="button" class="btn btn-sm" data-post-gruppe="${g}" aria-pressed="${post.gruppe === g}">${text} ${inGruppe(g).length}</button>`).join('')}</div>
    ${GRUPPE_TEXT[post.gruppe] ? `<p class="post-hinweis small">${GRUPPE_TEXT[post.gruppe]}${n > 1 ? ` <button type="button" class="btn btn-sm" data-post-alle="${post.gruppe}">Alle ${n} erledigt</button>` : ''}</p>` : ''}`;
}
/**
 * Aus der Liste abhaken, ohne die Mail zu oeffnen. Eine Mail, die danach kommt, oeffnet den Vorgang wieder.
 * `gezeigte`: nur bis zur gezeigten Mail (`gesehenBis`, Sammelzeile der Unzustellbar-Meldungen) wie nach dem Oeffnen;
 * "Alle erledigt" nimmt den ganzen Stand der Zeile.
 */
async function hakeAb(liste, { gezeigte = false } = {}) {
  if (!werBinIch()) { toast('Bitte oben auswählen, wer du bist.', 'err'); document.querySelector('#postWer')?.focus(); return; }
  const r = await tu('post-vorgang', { aktion: 'erledigt', wer: werBinIch(), liste: liste.map(v => ({ adresse: v.adresse, gesehen: (gezeigte && v.gesehenBis) || v.stand.am, klick: v.klick ?? null })) }, () => (liste.length === 1 ? `Erledigt: ${liste[0].name}` : `${liste.length} erledigt`), liste.length === 1 ? liste[0].name : `${liste.length} Einträge`);
  if (!r) return;
  if (r.eintraege?.length) rueckgaengigAnbieten(liste.length === 1 ? `Erledigt: ${liste[0].name}.` : `${liste.length} erledigt.`, r.eintraege);
  if (post.wahl && liste.some(v => v.adresse === post.kunde?.vorgang?.adresse)) holeKunde(post.wahl);
  holeArbeit();
}

/** Nach "Erledigt" zehn Sekunden lang ein grosser Knopf "Rückgängig": ein falscher Klick ist sofort wieder gut. */
const RUECK_MS = 10_000;
/**
 * `abwesend`: entfernte Abwesenheit {person, von, bis}; "Rückgängig" traegt sie wieder ein (CC-RUNDGANG A10).
 * `korb`: Kennung des Servers fuer genau diese eben weggeworfene Mail; "Rückgängig" legt sie zurueck (CC-RUNDGANG B7).
 */
function rueckgaengigAnbieten(text, liste, { abwesend = null, korb = null, ms = RUECK_MS } = {}) {
  const r = { text, liste, abwesend, korb };
  post.rueck = r;
  zeichne();
  setTimeout(() => { if (post.rueck === r) { post.rueck = null; zeichne(); } }, ms);
}
async function rueckgaengig() {
  const r = post.rueck;
  // Wegwerfen geht auch ohne "Ich bin" (Werbung), dann auch das Zuruecknehmen.
  if (!r || (!werBinIch() && !r.korb)) return;
  post.rueck = null;
  zeichne();
  if (r.korb) {
    const x = await tu('post-verschieben', { aktion: 'rueckgaengig', korb: r.korb, wer: werBinIch() || null }, y => `${y.nach ? `Rückgängig gemacht: Die Mail liegt wieder in „${y.nach}“.` : 'Die Mail liegt nicht mehr im Papierkorb, vermutlich hat schon der erste Versuch geklappt. Bitte im alten Ordner nachsehen.'}${y.standBleibt ? ' Beim Kunden wurde inzwischen etwas eingetragen, darum wurde sein Stand nicht zurückgesetzt. Bitte ansehen.' : ''}`, 'Rückgängig', { nochmal: true });
    if (!x) return;
    // Der Server haelt die Kennung nach einer Stoerung noch eine Minute; ein neueres "Rückgängig" geht vor.
    if (x.gestoert) { if (!post.rueck) rueckgaengigAnbieten('Noch nicht rückgängig gemacht. Die Mail liegt vermutlich noch im Papierkorb.', [], { korb: r.korb, ms: 50_000 }); return; }
    if (post.wahl && post.kunde) holeKunde(post.wahl);
    holeOrdner(); holeListe({ still: true }); holeArbeit();
    return;
  }
  if (r.abwesend) {
    const x = await tu('post-abwesend', { aktion: 'setzen', ...r.abwesend, wer: werBinIch() }, () => `Wieder eingetragen: ${r.abwesend.person}.`, `Abwesenheit ${r.abwesend.person}`);
    if (!x) return;
    if (post.arbeit) post.arbeit.abwesend = x.abwesend;
    zeichne();
    holeArbeit();
    return;
  }
  if (!await tu('post-vorgang', { aktion: 'rueckgaengig', wer: werBinIch(), liste: r.liste }, () => 'Rückgängig gemacht', 'Rückgängig')) return;
  if (post.wahl && post.kunde) holeKunde(post.wahl);
  holeArbeit();
}
function vorgangListe() {
  if (!post.arbeit) return '<p class="post-hinweis">Lade …</p>';
  const wir = post.bereich === 'wir';
  const liste = sortiereVorgaenge(wir ? inGruppe(post.gruppe) : imBereich(post.bereich), post.bereich).slice(0, 200);
  const kopf = wir ? gruppenKopf(liste.length) : '';
  if (!liste.length) return `${kopf}<p class="post-hinweis">${wir && post.gruppe !== 'aktuell' ? 'Hier ist alles abgehakt.' : LEER[post.bereich]}</p>${restImPosteingang()}`;
  return `${kopf}<ul class="post-liste">${liste.map(vorgangZeile).join('')}</ul>${restImPosteingang()}`;
}

/** Eine Zeile der Arbeitsliste: Name, Betreff und die Statuszeile, die die sieben Fragen ohne Klick beantwortet. */
function vorgangZeile(v) {
  const ich = werBinIch();
  const notiz = v.uebergabe?.notiz && v.uebergabe.an === ich ? `<span class="post-status">„${esc(v.uebergabe.notiz)}“</span>` : '';
  // Was zu tun ist, steht als Marke fuer sich; der Rest (wer, zuletzt geantwortet) bleibt eine ruhige Zeile.
  const teile = statusTeile(v, { ich, platz: platzKennung() });
  const ruhig = teile.filter(t => !t.wichtig); const wichtig = teile.filter(t => t.wichtig);
  return `<li class="post-vorgang"><button type="button" class="post-zeile" ${v.id ? `data-post-mail="${esc(v.id)}"` : `data-post-adresse="${esc(v.adresse)}"`}${v.id && v.id === post.wahl ? ' aria-current="true"' : ''}>
      ${kreis(v.name)}<span class="post-kopf"><span class="post-name">${esc(v.name)}</span><time>${esc(kurzZeit(v.stand.am))}</time></span>
      <span class="post-betreff">${esc(v.betreff)}</span>
      ${ruhig.length ? `<span class="post-status">${ruhig.map(t => esc(t.text)).join(' · ')}</span>` : ''}${wichtig.length ? `<span class="post-markenzeile">${wichtig.map(t => `<span class="post-wichtig">${esc(t.text)}</span>`).join(' ')}</span>` : ''}${notiz}
    </button>${v.stand.art === 'erledigt' ? '' : v.id ? `<button type="button" class="post-haken" data-post-haken="${esc(v.adresse)}" aria-label="Erledigt: ${esc(v.name)}" title="Erledigt">${symbol('erledigt')}</button>` : `<button type="button" class="btn btn-sm post-ohne-mail" data-post-abschliessen="${esc(v.adresse)}">Mail nicht mehr da: Erledigt</button>`}</li>`;
}

const START_MAX = 25;
/** Ohne `bereich` (eigene Liste links) stehen alle da: sonst fiele ab dem 26. Eintrag einer aus jeder Liste. */
function abschnitt(titel, liste, { bereich = '', hinweis = '' } = {}) {
  if (!liste.length) return '';
  return `<section class="post-abschnitt" aria-label="${esc(titel)}"><h2 class="post-gruppe">${esc(titel)} <span class="post-zahl post-neu">${liste.length}</span></h2>${hinweis}
    <ul class="post-liste">${liste.slice(0, bereich ? START_MAX : 200).map(vorgangZeile).join('')}</ul>
    ${liste.length > START_MAX && bereich ? `<button type="button" class="btn post-mehr" data-post-bereich="${bereich}">Alle ${liste.length} zeigen</button>` : ''}</section>`;
}
/**
 * Startansicht "Was ist zu tun": zuerst, wer auf uns wartet (aelteste zuerst), dann was heute faellig ist, dann auf wen
 * wir warten, Erledigtes eingeklappt. Was ein Kollege an mich uebergeben hat, steht ganz oben.
 */
function startListe() {
  if (!post.arbeit) return '<p class="post-hinweis">Lade …</p>';
  if (post.arbeit.fehler) return stoerung(post.arbeit);
  const ab = startAbschnitte(post.arbeit.vorgaenge, { ich: werBinIch() });
  const nebenbei = Object.entries(ab.nebenbei).map(([g, l]) => [g, l.length]).filter(([, n]) => n);
  // Spam: "Was ist zu tun" sieht diese Ordner nie. Nur zaehlen und hinweisen, nichts verschieben (Monatslauf, Weg 3).
  const spam = post.ordner?.fehler ? [] : (post.ordner?.ordner || []).filter(o => o.art === 'spam' && o.ungelesen > 0);
  const spamHinweis = spam.map(o => `<p class="post-hinweis small post-spam">Im Ordner „${esc(o.name)}“ ${o.ungelesen === 1 ? 'liegt 1 ungelesene Mail' : `liegen ${esc(o.ungelesen)} ungelesene Mails`}. Bitte einmal am Tag nachsehen, ob eine Kundenmail dabei ist, und sie mit „Mehr“ → „In Ordner legen …“ in den Posteingang holen. <button type="button" class="post-link" data-post-ordner="${esc(o.schluessel)}">Ansehen</button></p>`).join('');
  const kopf = `<p class="post-hinweis small">Hier steht, wer auf uns wartet, was heute fällig ist und auf wen wir warten.</p>${spamHinweis}`;
  const rest = nebenbei.length ? `<p class="post-hinweis small">Dazu ${nebenbei.map(([g, n]) => `<button type="button" class="post-link" data-post-bereich="wir" data-post-gruppe-wahl="${g}">${n} ${g === 'bestaetigung' ? (n === 1 ? 'Auftragsbestätigung' : 'Auftragsbestätigungen') : n === 1 ? 'älterer Vorgang' : 'ältere Vorgänge'}</button>`).join(' und ')} ohne Zuständigen.</p>` : '';
  const html = [
    abschnitt('An dich übergeben', ab.fuerMich),
    abschnitt('Ohne Vertretung – bitte übernehmen', ab.ohneVertretung, { hinweis: '<p class="post-hinweis small">Wer sich darum kümmert, ist heute nicht da. Mail öffnen und beim Kunden „Von … übernehmen“ klicken.</p>' }),
    abschnitt('Kunde wartet auf uns', ab.wartet, { bereich: 'wir', hinweis: rest }) || (rest ? `<section class="post-abschnitt"><h2 class="post-gruppe">Kunde wartet auf uns</h2><p class="post-hinweis small">Gerade wartet niemand auf eine Antwort.</p>${rest}</section>` : ''),
    abschnitt('Heute fällig: nachfassen, wieder melden', ab.faellig, { bereich: 'faellig' }),
    abschnitt('Wir warten', ab.warten, { bereich: 'kunde' }),
  ].join('');
  const erledigt = ab.erledigt;
  const fertig = erledigt.length ? `<details class="post-alt post-abschnitt" data-post-klapp="erledigt"><summary>Erledigt (${erledigt.length})</summary><ul class="post-liste">${erledigt.slice(0, START_MAX).map(vorgangZeile).join('')}</ul>${erledigt.length > START_MAX ? `<button type="button" class="btn post-mehr" data-post-bereich="erledigt">Alle ${erledigt.length} zeigen</button>` : ''}</details>` : '';
  return `${kopf}${html || '<p class="post-hinweis">Gerade ist nichts zu tun. Neue Mails stehen im Posteingang.</p>'}${fertig}`;
}

/** Suche: Kunden aus der Kundenakte (Name, Bestellnummer) ueber den Mails, mit Sprung in die Akte oder zu seinen Mails. */
function akteBlock(kunden = []) {
  if (!kunden?.length) return '';
  return `<div class="post-akte"><h2 class="post-gruppe">In der Kundenakte</h2><ul class="post-liste">${kunden.map(k => `<li class="post-akte-zeile"><span><strong>${esc(k.name)}</strong>${k.nummer ? ` · Bestellung ${esc(k.nummer)}` : ''}${k.adresse ? `<br><span class="small muted">${esc(k.adresse)}</span>` : ''}</span>
    <span class="post-knoepfe"><a class="btn btn-sm" href="#/kunden?kunde=${encodeURIComponent(kundenLinkWert(k.key))}">Kundenakte öffnen</a>${k.adresse && k.adresse !== post.q.toLowerCase() ? `<button type="button" class="btn btn-sm" data-post-adresse="${esc(k.adresse)}">Mails dieses Kunden</button>` : ''}</span></li>`).join('')}</ul></div>`;
}

/**
 * Bis 860 px ist die linke Spalte zugeklappt, der Knopf nennt, was gerade offen ist (CC-RUNDGANG B6: vorher ein 220 px
 * hoher Kasten zum Rollen). Breiter ist der Knopf unsichtbar und alles steht da (stile/post.css).
 */
function linkeSpalte() {
  const o = post.ordner?.ordner?.find(x => (post.schluessel ? x.schluessel === post.schluessel : x.art === 'eingang'));
  const jetzt = post.q ? 'Suche' : post.bereich ? BEREICHE.find(([art]) => art === post.bereich)?.[1] : o?.name;
  // Eine Stoerung mit "Noch einmal versuchen" darf nie zugeklappt verschwinden.
  const auf = post.ordnerAuf || Boolean(post.ordner?.fehler || post.arbeit?.fehler);
  return `<button type="button" class="btn post-klappknopf" data-post-klappe aria-expanded="${auf}"><span><strong>${esc(jetzt || 'Ordner')}</strong> <span class="small muted">Aufgaben, Ordner, Nicht im Laden</span></span></button>
    <div class="post-ordner-inhalt${auf ? '' : ' post-zu'}">${arbeitSpalte()}${ordnerSpalte()}${abwesendBlock()}</div>`;
}
/** Warnungen ("ob sie rausging, ist unklar") stehen ueber allen Spalten: auch am Handy bei offener Mail zu sehen. */
const warnungen = () => (!post.ordner?.fehler && post.arbeit?.hinweise || []).map(h => `<p class="notice warn small post-warnung" role="status">${esc(h)}</p>`).join('');
/** Nach der Auswahl zuklappen und die Liste darunter zeigen: die Seite war in den Ordnern womoeglich weit gerollt. */
function ordnerZu() {
  if (!post.ordnerAuf) return;
  post.ordnerAuf = false;
  if (schmal()) queueMicrotask(() => document.querySelector('#main [data-post-rolle="ordner"]')?.scrollIntoView?.({ block: 'start' }));
}

/** Kopfzeile der Liste: wo bin ich. In der Uebersicht daneben der Weg zum Posteingang. */
function listenKopf() {
  const eingang = post.ordner?.fehler ? null : post.ordner?.ordner?.find(o => o.art === 'eingang');
  const o = post.schluessel ? post.ordner?.ordner?.find(x => x.schluessel === post.schluessel) : eingang;
  const start = post.bereich === 'start' && !post.q;
  const titel = post.q ? 'Suche' : post.bereich ? BEREICHE.find(([art]) => art === post.bereich)?.[1] : o?.name.split('/').at(-1) || 'Mails';
  const rechts = start && eingang ? `<button type="button" class="post-link small" data-post-ordner="${esc(eingang.schluessel)}">Zum Posteingang${eingang.ungelesen ? ` (${eingang.ungelesen} ungelesen)` : ''}</button>`
    : !post.q && !post.bereich ? `<label class="post-filter small"><input type="checkbox" data-post-nur-ungelesen${post.ungelesen ? ' checked' : ''}> Nur ungelesene</label>` : '';
  return spaltenKopf(`<h2>${esc(titel)}</h2>${rechts}`);
}

/** Mails eines Ordners, unterteilt nach Tag (Heute, Gestern, Letzte 7 Tage, Älter); die Reihenfolge kommt vom Server. */
function mailZeilen(mails) {
  let zuletzt = '';
  return mails.map(m => {
    const tag = tagGruppe(m.am); const neu = tag !== zuletzt; zuletzt = tag;
    return `${neu && tag ? `<li class="post-tag">${tag}</li>` : ''}<li><button type="button" class="post-zeile${m.gelesen ? '' : ' post-ungelesen'}" data-post-mail="${esc(m.id)}"${m.id === post.wahl ? ' aria-current="true"' : ''}>
      ${kreis(m.name)}<span class="post-kopf"><span class="post-name">${esc(m.name)}</span><time>${esc(kurzZeit(m.am))}</time></span>
      <span class="post-betreff">${esc(m.betreff)}</span>
      ${m.beantwortet || m.anhaenge || post.q ? `<span class="post-marken">${[m.beantwortet && 'Beantwortet', m.anhaenge && (m.anhaenge === 1 ? '1 Anhang' : `${m.anhaenge} Anhänge`), post.q && m.ordner].filter(Boolean).map(esc).join(' · ')}</span>` : ''}
    </button></li>`;
  }).join('');
}

function mailSpalte() {
  if (post.bereich === 'start' && !post.q) return startListe();
  if (post.bereich && !post.q) return vorgangListe();
  if (!post.liste) return `<p class="post-hinweis">Lade ${post.q ? 'Suche' : 'Mails'} …</p>`;
  if (post.liste.fehler) return stoerung(post.liste);
  const { mails, gesamt, weiter } = post.liste;
  const filter = post.q ? akteBlock(post.liste.kunden) : '';
  if (!mails.length) return `${filter}<p class="post-hinweis">${post.q ? 'Keine Mail gefunden. Gesucht wird nur im Laden-Postfach. Vielleicht wurde mit einer anderen Adresse geschrieben: einen Teil des Namens versuchen.' : post.ungelesen ? 'In diesem Ordner ist alles gelesen.' : 'In diesem Ordner liegt keine Mail.'}</p>`;
  return `${filter}${post.q ? `<p class="post-hinweis">${gesamt === 1 ? '1 Mail' : `${gesamt} Mails`} zu „${esc(post.q)}“</p>` : ''}
    <ul class="post-liste">${mailZeilen(mails)}</ul>
    ${weiter ? `<button type="button" class="btn post-mehr" data-post-mehr${post.laedtMehr ? ' disabled' : ''}>${post.laedtMehr ? 'Lade …' : 'Ältere Mails zeigen'}</button>` : ''}`;
}

function leiste(m) {
  const mehrere = `${m.an},${m.kopie}`.split('@').length > 2;
  const ordner = (post.ordner?.ordner || []).filter(o => !['gesendet', 'entwurf', 'papierkorb', 'spam'].includes(o.art));
  const korb = (post.ordner?.ordner || []).find(o => o.art === 'papierkorb');
  // Vier haeufige Knoepfe sichtbar, der Rest unter "Mehr": vorher sieben gleich laute Knoepfe in drei Reihen.
  return `<div class="post-leiste">
    <button type="button" class="btn btn-primary" data-post-schreib="antwort">${symbol('antwort')}Antworten</button>
    ${mehrere ? '<button type="button" class="btn" data-post-schreib="allen">Allen antworten</button>' : ''}
    <button type="button" class="btn" data-post-schreib="weiter">${symbol('weiter')}Weiterleiten</button>
    ${korb ? `<button type="button" class="btn" data-post-korb="${esc(korb.schluessel)}" title="In den Papierkorb">${symbol('papierkorb')}Papierkorb</button>` : ''}
    <details class="post-menue" data-post-klapp="menue"><summary class="btn">Mehr</summary><div class="post-menue-inhalt">
      ${ordner.length ? `<select id="postZiel" data-post-ziel aria-label="In einen Ordner legen"><option value="">In Ordner legen …</option>${ordner.map(o => `<option value="${esc(o.schluessel)}">${esc(o.name)}</option>`).join('')}</select>` : ''}
      <button type="button" class="btn btn-ghost" data-post-ungelesen>Als ungelesen markieren</button>
      <button type="button" class="btn btn-ghost" data-post-drucken>Drucken</button>
    </div></details>
  </div>`;
}
const menueZu = () => document.querySelector('#main .post-menue[open]')?.removeAttribute('open');

/** Eine neue Mail ist offen, solange niemand eine andere Mail oder die Liste waehlt. */
const neuOffen = () => (!post.wahl && briefFuer(post.neu)?.key) || null;

const maske = b => briefMaske(b, { vorschlaege: post.arbeit?.adressen || [], bausteine: post.ordner?.bausteine || [], signatur: post.ordner?.signatur || '', wer: werBinIch(), ki: post.ordner?.ki || null });

/** Schrieb der Kunde nach dieser Mail noch einmal, steht es ueber der Mail. */
function neuereMail(m) {
  const v = (post.kunde?.verlauf || []).find(x => x.art === 'ein' && x.id && x.id !== m.id && m.am && x.am > m.am);
  return v ? `<div class="notice post-neuere" role="status">Es gibt eine neuere Mail von ${esc(post.kunde.name)} vom ${esc(fmtDateTime(v.am))}. <button type="button" class="btn btn-sm" data-post-mail="${esc(v.id)}">Neuere Mail öffnen</button></div>` : '';
}

function anhangBlock(m) {
  const knopf = d => `<a class="btn btn-sm" href="${esc(adr('post-anhang', { id: m.id, teil: d.teil }))}" target="_blank" rel="noopener">${esc(d.name)} <span class="muted">${d.kb > 1024 ? `${(d.kb / 1024).toFixed(1).replace('.', ',')} MB` : `${d.kb} KB`}</span></a>`;
  const gross = m.dateien.filter(d => !d.klein); const klein = m.dateien.filter(d => d.klein);
  const n = gross.filter(zeigbar).length;
  return `${gross.length ? `<div class="post-dateien" aria-label="Anhänge">${gross.map(knopf).join('')}${n && !post.bilder ? `<button type="button" class="btn btn-sm" data-post-bilder>${n === 1 ? 'Bild ansehen' : `${n} Bilder ansehen`}</button>` : ''}</div>` : ''}
    ${post.bilder ? `<div class="post-bilder">${post.bilder.map(b => (b.url ? `<a href="${esc(b.url)}" target="_blank" rel="noopener"><img src="${esc(b.url)}" alt="${esc(b.name)}"></a>` : `<p class="small muted">${esc(b.name)}: ${b.fehler ? 'konnte nicht geladen werden' : 'lädt …'}</p>`)).join('')}</div>` : ''}
    ${gross.some(d => /^winmail\.dat$/i.test(d.name)) ? '<p class="notice small">Die Datei „winmail.dat“ lässt sich hier nicht öffnen. Bitte den Absender um ein PDF bitten.</p>' : ''}
    ${klein.length ? `<details class="post-alt post-klein" data-post-klapp="klein"><summary>${klein.length === 1 ? '1 kleines Bild' : `${klein.length} kleine Bilder`} aus der Mail, meist Logos</summary><div class="post-dateien">${klein.map(knopf).join('')}</div></details>` : ''}`;
}

function lesen() {
  const m = post.mail;
  if (neuOffen()) return maske(briefFuer(post.neu));
  if (!post.wahl) return `<div class="post-leer">${symbol('neu')}<p><strong>Links eine Mail auswählen</strong></p><p class="small">Hier steht dann die Mail, rechts daneben der Kunde. Danach geht es mit den Pfeiltasten ↑ ↓ zur nächsten Mail.</p></div>`;
  if (!m) return '<p class="post-hinweis">Lade Mail …</p>';
  if (m.fehler) { const b = briefFuer(post.wahl); return b ? `${m.status !== 404 ? stoerung(m) : b.mailWeg ? '' : briefOhneMail(b)}${maske(b)}` : stoerung(m); }
  const { neu: text, alt } = teileZitat(m.text);
  const brief = briefFuer(m.id);
  return `${brief ? '' : spaltenKopf(leiste(m), 'post-kopf-leiste')}${neuereMail(m)}${brief ? maske(brief) : ''}
    <article class="post-blatt"><h2 class="post-titel" tabindex="-1">${esc(m.betreff)}</h2>
    <p class="post-von">${kreis(m.von.name || m.von.adresse)}<span><strong>${esc(m.von.name || m.von.adresse || 'Unbekannt')}</strong>${m.von.name && m.von.adresse ? ` <span class="muted">${esc(m.von.adresse)}</span>` : ''}<br>
      <span class="small muted">${m.am ? esc(fmtDateTime(m.am)) : ''} · an ${esc(m.an || '–')}${m.kopie ? ` · Kopie ${esc(m.kopie)}` : ''}${m.beantwortet ? ' · Beantwortet' : ''}</span></span></p>
    ${m.termin ? `<p class="notice small"><strong>Termin: ${esc(m.termin.titel)}</strong><br>${esc(m.termin.beginn)}${m.termin.ende ? ` bis ${esc(m.termin.ende)}` : ''}${m.termin.ort ? ` · ${esc(m.termin.ort)}` : ''}</p>` : ''}
    ${anhangBlock(m)}
    <div class="post-text">${verlinkt(text, esc) || '<span class="muted">Diese Mail enthält keinen Text.</span>'}</div>
    ${alt ? `<details class="post-alt" data-post-klapp="alt"><summary>Früherer Verlauf in dieser Mail</summary><div class="post-text">${verlinkt(alt, esc)}</div></details>` : ''}
    ${m.gekuerzt ? '<p class="small muted">Diese Mail ist sehr lang und wird hier gekürzt gezeigt.</p>' : ''}</article>`;
}

/** "nachfassen am 29.12." beim Warten, "wieder melden am 29.12." wenn wir uns einen Tag gesetzt haben. */
const fristText = st => (!st?.nachfassenAm ? '' : `${st.wiedermelden ? 'wieder melden' : 'nachfassen'} ${st.faellig ? 'ist fällig' : `am ${fmtDate(st.nachfassenAm)}`}`);
const notizFeld = (titel, rows = 2) => `<label class="post-notiz"><span class="small muted">${titel}</span><textarea id="postNotiz" rows="${rows}" maxlength="500" data-focus-erhalten>\n${esc(notizen.get(notizKey()) || '')}</textarea></label>`;
/**
 * Wer ist dran, und was ist gerade passiert: ein Klick genuegt, die Notiz ist freiwillig. Grosse Knoepfe in drei
 * Gruppen (wer kuemmert sich, Telefonat, sonst), damit am Ladenrechner niemand suchen muss.
 */
function standBlock(k) {
  if (!k.vorgang) return '';
  const { stand, wer, uebergabe, adresse } = k.vorgang;
  const art = stand?.art;
  const ich = werBinIch();
  // Derselbe Name an einem anderen Platz ist nicht "du" (Gegenpruefung P2-2).
  const meins = binIch(wer, k.vorgang.werPlatz, ich);
  const werName = wer ? nameAnderswo(wer, k.vorgang.werPlatz, ich) : '';
  const offen = Boolean(art) && art !== 'erledigt';
  const wartet = art === 'kunde' || art === 'lieferant';
  const zeile = art ? [STAENDE[art], fristText(stand)].filter(Boolean).join(' · ') : 'Kein offener Vorgang';
  const b = (aktion, text, haupt = false) => `<button type="button" class="btn${haupt ? ' btn-primary' : ''}" data-post-aktion="${aktion}">${text}</button>`;
  const weg = heuteWeg();
  const ziele = personen().filter(n => n !== ich && n !== wer && !weg.has(n));
  const lieferant = k.art === 'lieferant';
  const uebergabeOffen = offen && post.uebergabe === adresse;
  const rueckrufOffen = offen && post.rueckruf === adresse;
  return `<div class="post-stand"><section class="post-karte">
    ${(k.vorgang.schreibt || []).filter(w => !binIch(w.wer, w.platz, ich)).map(w => `<p class="notice warn small" role="status">${esc(nameAnderswo(w.wer, w.platz, ich))} schreibt gerade eine Mail an diesen Kunden (seit ${esc(new Date(w.seit).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }))} Uhr).</p>`).join('')}
    ${(k.vorgang.unklar || []).length ? `<div class="notice warn small post-unklar" role="status"><p>${k.vorgang.unklar.map(u => `${esc(u.wer)} hat am ${esc(fmtDateTime(u.am))} eine Mail an diesen Kunden begonnen. Ob sie rausging, ist unklar; unter „Gesendet“ steht sie in diesem Fall nicht.`).join(' ')} Bitte ${esc(k.vorgang.unklar[0].wer)} fragen oder den Kunden anrufen.</p><div class="post-knoepfe">${b('versand-angekommen', 'Ist angekommen')}${b('versand-nicht-angekommen', 'Nicht angekommen')}</div></div>` : ''}
    <p><span class="post-standzeile${stand?.faellig || art === 'neu' || (art === 'wir' && !stand.wiedermelden) ? ' post-offen' : ''}">${esc(zeile)}</span></p>
    ${uebergabe ? `<p class="notice small post-uebergabe" role="status">${uebergabe.an === ich ? 'An dich' : `An ${esc(uebergabe.an)}`} übergeben von ${esc(uebergabe.von)}, ${esc(fmtDateTime(uebergabe.am))}${uebergabe.notiz ? `: „${esc(uebergabe.notiz)}“` : ''}</p>` : ''}
    ${k.vorgang.ohneVertretung ? `<p class="notice warn small" role="status">${esc(wer)} ist ${k.vorgang.ohneVertretung.bis ? `bis ${esc(tagText(k.vorgang.ohneVertretung.bis))}` : 'heute'} nicht da. Bitte übernehmen.</p>` : `<p class="small">${wer ? `${esc(meins ? 'Du kümmerst dich' : `${werName} kümmert sich`)}` : offen ? 'Niemand kümmert sich' : ''}</p>`}
    <div class="post-knoepfe">${meins ? b('zurueckgeben', 'Zurückgeben') : !wer || art === 'erledigt' ? b('uebernehmen', 'Ich übernehme', !wer && offen) : b('abloesen', `Von ${esc(werName)} übernehmen`, Boolean(k.vorgang.ohneVertretung))}${offen && ziele.length ? `<button type="button" class="btn" data-post-uebergeben-auf aria-expanded="${uebergabeOffen}">Übergeben an …</button>` : ''}${art === 'erledigt' ? b('oeffnen', 'Wieder öffnen') : b('erledigt', 'Erledigt')}${lieferant ? b('warten-lieferant', 'Warten auf Lieferant') : ''}</div>
    ${uebergabeOffen ? `<div class="post-klappe" role="group" aria-label="Übergeben">
      <p><strong>An wen geht der Vorgang?</strong> ${wer ? `${esc(meins ? 'Du bist' : `${werName} ist`)} danach entlastet.` : ''}</p>
      ${notizFeld('Kurze Notiz für den Kollegen (freiwillig)', 3)}
      <div class="post-knoepfe">${ziele.map(n => `<button type="button" class="btn btn-primary" data-post-uebergeben="${esc(n)}">An ${esc(n)} übergeben</button>`).join('')}<button type="button" class="btn" data-post-uebergeben-zu>Abbrechen</button></div>
    </div>` : ''}
    </section><section class="post-karte"><h3 class="post-karte-titel">Anruf oder Besuch eintragen</h3>
    ${uebergabeOffen ? '' : notizFeld('Notiz (freiwillig, kommt zum nächsten Klick dazu)')}
    <h3>Telefonat</h3>
    <div class="post-knoepfe">${b('angerufen', lieferant ? 'Lieferant angerufen – erreicht' : 'Angerufen – erreicht')}${b('nicht-erreicht', 'Nicht erreicht')}${offen ? `<button type="button" class="btn" data-post-rueckruf-auf aria-expanded="${rueckrufOffen}">Rückruf vereinbart …</button>` : ''}</div>
    ${rueckrufOffen ? `<div class="post-klappe" role="group" aria-label="Rückruf vereinbart"><div class="post-knoepfe post-datum"><label>Rückruf am <input type="date" id="postRueckruf" value="${esc(post.rueckrufTag || tagPlus(new Date(), 1))}" min="${tagVon(new Date())}" max="${tagPlus(new Date(), 180)}" data-focus-erhalten></label>${b('rueckruf', 'Rückruf speichern', true)}<button type="button" class="btn" data-post-rueckruf-zu>Abbrechen</button></div></div>` : ''}
    ${lieferant ? '' : `<h3>Sonst passiert?</h3>
    <div class="post-knoepfe">${b('meldet-sich', 'Kunde meldet sich später')}${b('im-laden', 'Kunde war im Laden')}${b('warten-lieferant', 'Warten auf Lieferant')}</div>`}
    ${uebergabeOffen ? '' : `<div class="post-knoepfe post-nur-notiz">${b('notiz', 'Nur Notiz speichern')}</div>`}
    </section>${offen ? `<section class="post-karte"><div class="post-knoepfe post-datum"><label class="small">${wartet ? 'Nachfassen am' : 'Wieder melden am'} <input type="date" id="postNachfassen" value="${esc(post.datum ?? stand.nachfassenAm ?? '')}" min="${tagVon(new Date())}" max="${tagPlus(new Date(), 180)}" data-focus-erhalten></label>${b('nachfassen', 'Datum speichern')}</div></section>` : ''}
  </div>`;
}

const ART = { notiz: 'Notiz', ein: 'Mail erhalten', aus: 'Mail geschickt', haupt: '', schritt: '' };
function kundenSpalte() {
  if (!post.wahl || post.mail?.fehler) return '';
  const k = post.kunde;
  if (!k) return '<p class="post-hinweis">Lade Kunde …</p>';
  if (k.fehler) return `<div class="notice warn" role="status">${esc(k.hinweis)}</div>`;
  const verlauf = verlaufMit(k.verlauf, k.vorgang?.eintraege);
  // Dieselben Mails, nach denen "Bitte erst alle ansehen" fragt: im Verlauf sichtbar markiert (CC-RUNDGANG A7).
  const zu = new Set(ungeoeffneteMails({ verlauf: k.verlauf || [], eintraege: k.vorgang?.eintraege || [], offen: post.mail?.id || null, geoeffnet }).ids);
  const tel = k.telefon ? `<a href="tel:${esc(k.telefon.replace(/[^\d+]/g, ''))}">${esc(k.telefon)}</a>` : k.art === 'kunde' ? 'Keine Telefonnummer hinterlegt' : '';
  return `${spaltenKopf(`${kreis(k.name)}<h2 class="post-titel">${esc(k.name)}</h2>`)}
    <div class="post-karte"><p class="small muted">${[k.art === 'lieferant' ? 'Lieferant' : k.art === 'intern' ? 'Eigene Adresse' : k.art === 'unbekannt' ? 'Keine Bestellung zu dieser Adresse' : '', k.ueberNummer ? `gefunden über Bestellung ${esc(k.ueberNummer)}` : '', esc(k.adresse || '')].filter(Boolean).join(' · ')}</p>
    ${tel ? `<p class="post-tel">${tel}</p>` : ''}
    ${k.key ? `<p class="small"><a href="#/kunden?kunde=${encodeURIComponent(kundenLinkWert(k.key))}">Kundenakte öffnen</a></p>` : ''}
    ${k.hinweise.map(h => `<p class="notice warn small">${esc(h)}</p>`).join('')}</div>
    ${standBlock(k)}
    ${k.bestellungen.length ? `<section class="post-karte"><h3 class="post-karte-titel">Bestellungen</h3><ul class="post-liste">${k.bestellungen.map(b => `<li class="post-bestellung"><strong>${esc(b.name)}</strong> <span class="small muted">${esc(fmtDate(b.datum))}${b.art === 'muster' ? ' · Muster' : ''}${b.storniert ? ' · storniert' : ''}</span>
      ${b.positionen.map(p => `<span class="small">${esc(p)}</span>`).join('')}
      ${b.naechster && !b.storniert ? `<span class="small post-offen">${esc(b.naechster)}</span>` : ''}</li>`).join('')}</ul></section>` : ''}
    <section class="post-karte"><h3 class="post-karte-titel">Verlauf</h3>
    ${verlauf.length ? `<ol class="post-verlauf">${verlauf.map(v => {
    const text = v.id && v.id !== post.wahl ? `<button type="button" class="post-link" data-post-mail="${esc(v.id)}">${esc(v.text)}</button>` : esc(v.text);
    return `<li class="post-v-${esc(v.art)}"><span class="small muted">${esc(fmtDate(v.am))}${ART[v.art] ? ` · ${ART[v.art]}` : ''}${v.wer ? ` · ${esc(v.wer)}` : ''}</span><br>${text}${zu.has(v.id) ? ' <strong class="post-wichtig">· noch nicht geöffnet</strong>' : ''}</li>`;
  }).join('')}</ol>` : '<p class="small muted">Noch kein Verlauf in den letzten 12 Monaten.</p>'}</section>`;
}

/** render() ersetzt die ganze Seite: Rollstaende der Spalten und Getipptes vorher merken, danach zuruecksetzen. */
function merkeRollstand() {
  const alt = [...document.querySelectorAll('#main [data-post-rolle]')].map(s => [s.dataset.postRolle, s.scrollTop, s.dataset.postInhalt]);
  // Aufgeklapptes und der Rollstand der Textfelder gehoeren zur selben Mail; bei einer anderen beginnt alles von vorn.
  const mail = post.wahl || post.neu || '';
  const offen = document.querySelector('#main [data-post-rolle="lesen"]')?.dataset.postInhalt === mail ? [...document.querySelectorAll('#main details[data-post-klapp][open]')].map(d => d.dataset.postKlapp) : [];
  const felder = ['briefText', 'postNotiz'].map(id => [id, document.getElementById(id)?.scrollTop || 0]).filter(([, y]) => y);
  if (offen.length || felder.length) queueMicrotask(() => {
    for (const n of offen) { const d = document.querySelector(`#main details[data-post-klapp="${n}"]`); if (d) d.open = true; }
    for (const [id, y] of felder) { const f = document.getElementById(id); if (f) f.scrollTop = y; }
  });
  if (alt.length) queueMicrotask(() => { for (const [name, y, inhalt] of alt) { const s = document.querySelector(`#main [data-post-rolle="${name}"]`); if (s && s.dataset.postInhalt === inhalt) s.scrollTop = y; } });
}

export function viewPost() {
  gezeigt = post.arbeit;
  if (!post.ordner && !post.laedtListe && !post.liste) { post.laedtListe = true; queueMicrotask(() => { holeOrdner(); holeListe(); holeArbeit(); }); }
  merkeRollstand();
  const getippt = document.querySelector('#main #postSuche')?.value ?? post.q;
  const spalte = (name, titel, inhalt, html) => `<section class="post-spalte post-${name}" data-post-rolle="${name}" data-post-inhalt="${esc(inhalt)}" aria-label="${titel}">${html}</section>`;
  return `<div class="page-head post-seitenkopf"><h1>Ladenpost</h1>
      <button type="button" class="btn btn-primary" data-post-schreib="neu">Neue Mail</button>
      <form class="post-suche" data-post-form role="search"><input type="search" id="postSuche" name="q" value="${esc(getippt)}" placeholder="In allen Ordnern suchen" aria-label="In allen Ordnern suchen" minlength="3" autocomplete="off" data-focus-erhalten><button type="submit" class="btn">Suchen</button>${post.q ? '<button type="button" class="btn" data-post-suche-weg>Suche beenden</button>' : ''}</form>
      ${personen().length ? `<label class="post-wer">Ich bin <select id="postWer" data-post-wer><option value="">bitte wählen</option>${personen().map(n => `<option${n === werBinIch() ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}
      <a class="btn" href="#/laden">Zu tun im Laden</a></div>
    ${warnungen()}${briefHinweis(post.wahl, neuOffen())}
    ${post.rueck ? `<div class="notice post-rueck" role="status">${esc(post.rueck.text)} <button type="button" class="btn" data-post-rueck>Rückgängig</button></div>` : ''}
    <div class="post-raster${post.wahl || neuOffen() ? ' post-offen-mail' : ''}${post.wahl && !post.mail?.fehler ? '' : ' post-ohne-kunde'}">
      ${spalte('ordner', 'Aufgaben und Ordner', 'o', linkeSpalte())}
      ${spalte('mails', 'Mails', `${post.bereich}|${post.schluessel}|${post.q}`, `${listenKopf()}${mailSpalte()}`)}
      ${spalte('lesen', 'Mail', post.wahl || post.neu || '', `${post.wahl || neuOffen() ? '<button type="button" class="btn post-zurueck" data-post-zurueck>Zurück zur Liste</button>' : ''}${lesen()}`)}
      ${spalte('kunde', 'Kunde', post.wahl || '', kundenSpalte())}
    </div>`;
}

export function postKlick(e) {
  if (!hier()) return false;
  const von = a => e.target.closest(`[${a}]`);
  let el;
  if (!von('data-post-ziel') && !e.target.closest('.post-menue')) menueZu();
  if (briefKlick(e, { wer: werBinIch(), platz: platzKennung(), zeichne, gesendet: nachDemSenden, rueckfrage: nachDerRueckfrage, vorDemSenden, oeffne, bausteine: post.ordner?.bausteine, neueBausteine: l => { if (post.ordner) post.ordner.bausteine = l; zeichne(); } })) return true;
  if ((el = von('data-post-schreib'))) { const art = el.dataset.postSchreib; const key = briefBeginnen(art, art === 'neu' ? null : post.mail, { gesehen: art === 'neu' ? null : gesehen(), klick: art === 'neu' ? null : post.kunde?.vorgang?.klick ?? null, seit: (art === 'neu' ? null : post.kunde?.stand) || gezeigt?.stand || null }); if (key) { if (art === 'neu') Object.assign(post, { neu: key, wahl: null, mail: null, kunde: null }); zeichne(); document.querySelector(art === 'antwort' || art === 'allen' ? '#briefText' : '#briefAn')?.focus(); } return true; }
  if ((el = von('data-post-aktion'))) {
    const aktion = el.dataset.postAktion;
    const feld = document.querySelector('#postNachfassen');
    const tag = aktion === 'rueckruf' ? document.querySelector('#postRueckruf') : feld;
    if (!['nachfassen', 'rueckruf'].includes(aktion)) vorgang(aktion, { text: (notizen.get(notizKey()) || '').trim() });
    else if (!tag?.value || !tag.checkValidity()) toast('Bitte einen Tag ab heute wählen, höchstens ein halbes Jahr voraus.', 'err');
    else vorgang(aktion, { nachfassenAm: tag.value, text: aktion === 'rueckruf' ? (notizen.get(notizKey()) || '').trim() : '' });
    return true;
  }
  if ((el = von('data-post-uebergeben'))) { vorgang('uebergeben', { an: el.dataset.postUebergeben, text: (notizen.get(notizKey()) || '').trim() }); return true; }
  if (von('data-post-uebergeben-auf')) { post.uebergabe = post.uebergabe === post.kunde?.vorgang?.adresse ? null : post.kunde?.vorgang?.adresse || null; zeichne(); return true; }
  if (von('data-post-uebergeben-zu')) { post.uebergabe = null; zeichne(); return true; }
  if (von('data-post-rueckruf-auf')) { post.rueckruf = post.rueckruf === post.kunde?.vorgang?.adresse ? null : post.kunde?.vorgang?.adresse || null; zeichne(); document.querySelector('#postRueckruf')?.focus(); return true; }
  if (von('data-post-rueckruf-zu')) { Object.assign(post, { rueckruf: null, rueckrufTag: null }); zeichne(); return true; }
  if (von('data-post-rueck')) { rueckgaengig(); return true; }
  if (von('data-post-klappe')) { post.ordnerAuf = !post.ordnerAuf; zeichne(); return true; }
  if (von('data-post-abwesend-auf')) { post.abwesendOffen = !post.abwesendOffen; zeichne(); return true; }
  if (von('data-post-abwesend-setzen')) { abwesendSetzen(); return true; }
  if ((el = von('data-post-abwesend-weg'))) { abwesendWeg(el.dataset.postAbwesendWeg); return true; }
  if (von('data-post-drucken')) { menueZu(); window.print(); return true; }
  if (von('data-post-bilder')) { holeBilder(); return true; }
  if (von('data-post-ungelesene')) { Object.assign(post, { bereich: null, schluessel: '', ungelesen: true, wahl: null, mail: null, kunde: null }); holeListe(); return true; }
  if (von('data-post-ungelesen')) { menueZu(); markiere(post.wahl, false); return true; }
  if ((el = von('data-post-korb'))) { verschiebe(el.dataset.postKorb); return true; }
  if ((el = von('data-post-bereich'))) { const s = document.querySelector('#postSuche'); if (s) s.value = ''; Object.assign(post, { neu: null, bereich: el.dataset.postBereich, gruppe: el.dataset.postGruppeWahl || 'aktuell', q: '', wahl: null, mail: null, kunde: null }); ordnerZu(); zeichne(); return true; }
  if ((el = von('data-post-gruppe'))) { Object.assign(post, { gruppe: el.dataset.postGruppe, wahl: null, mail: null, kunde: null }); zeichne(); return true; }
  if ((el = von('data-post-haken'))) { const v = (gezeigt || post.arbeit)?.vorgaenge?.find(x => x.adresse === el.dataset.postHaken); if (v) hakeAb([v], { gezeigte: true }); return true; }
  if ((el = von('data-post-alle'))) {
    const liste = inGruppe(el.dataset.postAlle, gezeigt || post.arbeit).slice(0, 200);
    if (liste.length && (!werBinIch() || window.confirm(`${liste.length} Einträge unter „${GRUPPEN[el.dataset.postAlle]}“ als erledigt abhaken? Sie stehen danach unter „Erledigt“.`))) hakeAb(liste);
    return true;
  }
  if ((el = von('data-post-abschliessen'))) {
    if (!werBinIch()) { toast('Bitte oben auswählen, wer du bist.', 'err'); document.querySelector('#postWer')?.focus(); return true; }
    const v = (gezeigt || post.arbeit)?.vorgaenge?.find(x => x.adresse === el.dataset.postAbschliessen);
    tu('post-vorgang', { adresse: el.dataset.postAbschliessen, aktion: 'erledigt', wer: werBinIch(), gesehen: v?.stand.am || null, klick: v?.klick ?? null }, () => 'Erledigt', v?.name || el.dataset.postAbschliessen).then(r => { if (!r) return; if (r.zuletzt) rueckgaengigAnbieten(`Erledigt: ${v?.name || r.adresse}.`, [{ adresse: r.adresse, eintrag: r.zuletzt }]); holeArbeit(); });
    return true;
  }
  if ((el = von('data-post-adresse'))) { document.querySelector('#postSuche').value = el.dataset.postAdresse; Object.assign(post, { q: el.dataset.postAdresse, wahl: null, mail: null, kunde: null }); holeListe(); return true; }
  if ((el = von('data-post-mail'))) { if (!post.wahl && !neuOffen()) post.listeY = { y: globalThis.scrollY ?? 0, liste: listeKennung() }; oeffne(el.dataset.postMail, null, { springen: true }); return true; }
  if ((el = von('data-post-ordner'))) { const s = document.querySelector('#postSuche'); if (s) s.value = ''; Object.assign(post, { neu: null, bereich: null, ungelesen: false, schluessel: el.dataset.postOrdner, q: '', wahl: null, mail: null, kunde: null }); ordnerZu(); holeListe(); return true; }
  if (von('data-post-mehr')) { if (!post.laedtMehr) holeListe({ mehr: true }); return true; }
  if (von('data-post-suche-weg')) { document.querySelector('#postSuche').value = ''; post.q = ''; if (post.bereich) zeichne(); holeListe(); return true; }
  if (von('data-post-zurueck')) { Object.assign(post, { neu: null, wahl: null, mail: null, kunde: null }); zeichne(); zurListe(); return true; }
  if (von('data-post-neu')) { if (post.ordner?.fehler) { post.ordner = null; holeOrdner(); } if (post.arbeit?.fehler) { post.arbeit = null; holeArbeit(); } if (post.liste?.fehler) holeListe(); if (post.mail?.fehler) oeffne(post.wahl); return true; }
  return false;
}

/**
 * Pfeiltasten in der Liste oeffnen die naechste oder vorige Mail, wie in Outlook. Nur wenn eine Zeile den Fokus hat:
 * sonst rollen die Tasten wie gewohnt. Gehaltene Taste zaehlt nicht, jede Mail wuerde sonst geladen und gelesen.
 */
export function postTaste(e) {
  if (!hier()) return false;
  if (e.key === 'Escape') { menueZu(); return false; }
  if (!['ArrowDown', 'ArrowUp'].includes(e.key) || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
  const zeile = document.activeElement?.closest?.('.post-mails [data-post-mail]');
  if (!zeile) return false;
  e.preventDefault();
  if (e.repeat) return true;
  const alle = [...document.querySelectorAll('#main .post-mails [data-post-mail]')].filter(z => z.offsetParent);
  const ziel = alle[alle.indexOf(zeile) + (e.key === 'ArrowDown' ? 1 : -1)];
  if (!ziel) return true;
  const id = ziel.dataset.postMail;
  ziel.focus();
  oeffne(id);
  return true;
}

/**
 * Von einer anderen Ansicht aus (Angebote nachfassen): Ladenpost oeffnen und nach dem Kunden suchen. Gesucht wird wie im
 * Suchfeld, nur im Laden-Postfach; der Begriff steht nicht in der Adresszeile.
 */
export function postSuchen(q) {
  Object.assign(post, { neu: null, q: String(q || '').trim(), liste: null, wahl: null, mail: null, kunde: null });
  // Noch nie offen: viewPost holt Ordner, Arbeit und Liste selbst.
  if (post.ordner || post.laedtListe) holeListe();
  location.hash = '#/post';
}

export function postAbsenden(e) {
  const form = e.target.closest?.('[data-post-form]');
  if (!form) return false;
  e.preventDefault();
  Object.assign(post, { neu: null, q: form.elements.q.value.trim(), wahl: null, mail: null, kunde: null });
  holeListe();
  return true;
}

/** input und change: Getipptes merken, Auswahlfelder ausfuehren. */
export function postEingabe(e) {
  if (!hier()) return false;
  const el = e.target;
  getippt = Date.now();
  if (el.id === 'postNotiz') { if (e.type === 'input') notizMerken(notizKey(), el.value); return true; }
  if (el.id === 'postNachfassen') { post.datum = el.value; return true; }
  if (el.id === 'postRueckruf') { post.rueckrufTag = el.value; return true; }
  if (briefEingabe(e, { zeichne, bausteine: post.ordner?.bausteine })) { if (e.type === 'input' && Date.now() - gemeldet > 20_000) schreibtMelden(); return true; }
  if (e.type !== 'change') return false;
  if (el.matches('[data-post-wer]')) { try { localStorage.setItem(WER_KEY, JSON.stringify([tagVon(new Date()), el.value])); } catch { /* dann eben jedes Mal neu */ } if (el.value) stehendeHinweise('Bitte oben auswählen, wer du bist.')(); el.blur(); zeichne(); return true; }
  if (el.matches('[data-post-nur-ungelesen]')) { post.ungelesen = el.checked; holeListe(); return true; }
  if (el.matches('[data-post-ziel]')) { const ziel = el.value; el.value = ''; if (ziel) verschiebe(ziel); return true; }
  return false;
}
