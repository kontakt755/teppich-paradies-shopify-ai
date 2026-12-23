/**
 * Zentrale Social-Media-Datenbank.
 *
 * Eine SQLite-Datei unter $TP_PRIVAT_DIR/social/social.db - ueber das in Node
 * eingebaute node:sqlite, also ohne zusaetzliche Abhaengigkeit und ohne
 * Dienst. Jeder Agent liest und schreibt hier; niemand fuehrt eine eigene
 * Liste. Die Datei enthaelt Baustellenangaben und gehoert nie ins Repository.
 *
 * Tabellen:
 *   inhalt        das Material (eine Baustelle, ein Produktanlass, eine Referenz)
 *   medium        Bilder und Videos dazu, mit Pruef- und Datenschutzurteil
 *   beitrag       was daraus veroeffentlicht wird (Feed, Karussell, Story, Reel)
 *   kennzahl      Messwerte je Beitrag und Plattform
 *   produkt_stand letzter bekannter Shop-Stand je Produkt (fuer "neu", "neue Farbe"); `farben` ist der
 *                 Ankuendigungsstand (eine neue Farbe ohne Anlass bleibt dort offen), `farben_im_shop`
 *                 der tatsaechliche Farbbestand des letzten Abgleichs (Farbzahl in Bild und Text)
 *   ereignis      wer hat wann was getan
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { anlassFamilien } from './doppelungen.mjs';
import { dbPfad, pruefePrivat } from './pfade.mjs';
import { BEITRAG_STATUS, INHALT_STATUS, pruefeBeitragWechsel, pruefeInhaltWechsel, TYPEN } from './status.mjs';

const SCHEMA = [
  `CREATE TABLE inhalt (
     id INTEGER PRIMARY KEY,
     erstellt TEXT NOT NULL,
     aktualisiert TEXT NOT NULL,
     quelle TEXT NOT NULL,
     typ TEXT,
     titel TEXT NOT NULL,
     schluessel TEXT UNIQUE,
     status TEXT NOT NULL DEFAULT 'NEU',
     ort TEXT, raum TEXT, bodenart TEXT, taetigkeit TEXT, besonderheit TEXT,
     produkt_handle TEXT, produkt_titel TEXT,
     einwilligung INTEGER NOT NULL DEFAULT 0,
     eingereicht_von TEXT,
     wiederverwendbar INTEGER NOT NULL DEFAULT 1,
     punkte REAL NOT NULL DEFAULT 0,
     notiz TEXT,
     daten TEXT
   )`,
  `CREATE TABLE medium (
     id INTEGER PRIMARY KEY,
     inhalt_id INTEGER NOT NULL REFERENCES inhalt(id) ON DELETE CASCADE,
     art TEXT NOT NULL,
     rolle TEXT,
     pfad TEXT,
     url TEXT,
     beschriftung TEXT,
     breite INTEGER, hoehe INTEGER, bytes INTEGER,
     dhash TEXT, schaerfe REAL, helligkeit REAL,
     pruefung TEXT NOT NULL DEFAULT 'offen',
     pruef_grund TEXT,
     datenschutz TEXT NOT NULL DEFAULT 'ungeprueft',
     datenschutz_notiz TEXT,
     reihenfolge INTEGER NOT NULL DEFAULT 0
   )`,
  `CREATE TABLE beitrag (
     id INTEGER PRIMARY KEY,
     inhalt_id INTEGER NOT NULL REFERENCES inhalt(id),
     erstellt TEXT NOT NULL,
     aktualisiert TEXT NOT NULL,
     format TEXT NOT NULL,
     plattformen TEXT NOT NULL,
     vorlage TEXT,
     text TEXT NOT NULL,
     text_facebook TEXT,
     hashtags TEXT,
     link TEXT,
     medien TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'FREIGABE',
     geplant_am TEXT,
     veroeffentlicht_am TEXT,
     freigabe_von TEXT,
     freigabe_am TEXT,
     auto_freigabe INTEGER NOT NULL DEFAULT 0,
     hinweise TEXT,
     ergebnis TEXT,
     versuche INTEGER NOT NULL DEFAULT 0,
     fehler TEXT
   )`,
  `CREATE TABLE kennzahl (
     id INTEGER PRIMARY KEY,
     beitrag_id INTEGER NOT NULL REFERENCES beitrag(id) ON DELETE CASCADE,
     plattform TEXT NOT NULL,
     geholt_am TEXT NOT NULL,
     reichweite INTEGER, aufrufe INTEGER, likes INTEGER, kommentare INTEGER,
     geteilt INTEGER, gespeichert INTEGER, profilbesuche INTEGER, link_klicks INTEGER,
     punkte REAL,
     roh TEXT
   )`,
  `CREATE TABLE produkt_stand (
     handle TEXT PRIMARY KEY,
     titel TEXT, familie TEXT, gruppe TEXT,
     erstgesehen TEXT, zuletzt_gesehen TEXT,
     farben TEXT, bilder INTEGER,
     preis_min REAL, vergleich_max REAL,
     zuletzt_beworben TEXT
   )`,
  `CREATE TABLE ereignis (
     id INTEGER PRIMARY KEY,
     zeit TEXT NOT NULL, akteur TEXT, aktion TEXT NOT NULL, objekt TEXT, details TEXT
   )`,
  'CREATE INDEX medium_inhalt ON medium(inhalt_id)',
  'CREATE INDEX beitrag_status ON beitrag(status, geplant_am)',
  'CREATE INDEX kennzahl_beitrag ON kennzahl(beitrag_id, plattform, geholt_am)',
];

const JSON_SPALTEN = {
  inhalt: ['daten'],
  medium: [],
  beitrag: ['plattformen', 'medien', 'hinweise', 'ergebnis'],
  kennzahl: ['roh'],
  produkt_stand: ['farben', 'farben_im_shop'],
  ereignis: ['details'],
};

function iso(jetzt = new Date()) { return jetzt.toISOString(); }

export function oeffne(datei = dbPfad(), { jetzt = () => new Date() } = {}) {
  if (datei !== ':memory:') {
    pruefePrivat(datei);
    fs.mkdirSync(path.dirname(datei), { recursive: true });
  }
  const sql = new DatabaseSync(datei);
  sql.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const version = sql.prepare('PRAGMA user_version').get().user_version;
  if (version < 1) {
    sql.exec('BEGIN');
    for (const anweisung of SCHEMA) sql.exec(anweisung);
    sql.exec('PRAGMA user_version = 1; COMMIT');
  }
  if (version < 2) {
    // Tatsaechlicher Farbbestand getrennt vom Ankuendigungsstand (Pruefung PR #1734).
    sql.exec('BEGIN');
    sql.exec('ALTER TABLE produkt_stand ADD COLUMN farben_im_shop TEXT');
    sql.exec('PRAGMA user_version = 2; COMMIT');
  }

  const spalten = {};
  for (const tabelle of Object.keys(JSON_SPALTEN)) {
    spalten[tabelle] = new Set(sql.prepare(`PRAGMA table_info(${tabelle})`).all().map(s => s.name));
  }

  function rein(tabelle, felder) {
    const aus = {};
    for (const [k, v] of Object.entries(felder)) {
      if (v === undefined) continue;
      if (!spalten[tabelle].has(k)) throw new Error(`Unbekannte Spalte ${tabelle}.${k}`);
      if (JSON_SPALTEN[tabelle].includes(k)) aus[k] = v === null ? null : JSON.stringify(v);
      else if (typeof v === 'boolean') aus[k] = v ? 1 : 0;
      else aus[k] = v;
    }
    return aus;
  }

  function raus(tabelle, zeile) {
    if (!zeile) return null;
    const aus = { ...zeile };
    for (const k of JSON_SPALTEN[tabelle]) {
      if (typeof aus[k] === 'string') { try { aus[k] = JSON.parse(aus[k]); } catch { /* bleibt Text */ } }
    }
    return aus;
  }

  function einfuegen(tabelle, felder) {
    const f = rein(tabelle, felder);
    const namen = Object.keys(f);
    const r = sql.prepare(`INSERT INTO ${tabelle} (${namen.join(', ')}) VALUES (${namen.map(() => '?').join(', ')})`).run(...namen.map(n => f[n]));
    return Number(r.lastInsertRowid);
  }

  function aendern(tabelle, id, felder, schluessel = 'id') {
    const f = rein(tabelle, felder);
    const namen = Object.keys(f);
    if (!namen.length) return;
    sql.prepare(`UPDATE ${tabelle} SET ${namen.map(n => `${n} = ?`).join(', ')} WHERE ${schluessel} = ?`).run(...namen.map(n => f[n]), id);
  }

  const lies = (tabelle, where = '', ...werte) => sql.prepare(`SELECT * FROM ${tabelle} ${where}`).all(...werte).map(z => raus(tabelle, z));
  const liesEins = (tabelle, where, ...werte) => raus(tabelle, sql.prepare(`SELECT * FROM ${tabelle} ${where}`).get(...werte));

  const db = {
    sql,
    schliessen: () => sql.close(),

    /** Mehrere Schreibvorgaenge, die andere Laeufe nur gemeinsam sehen duerfen (z. B. Status und Ereignis). */
    transaktion(fn) {
      sql.exec('BEGIN IMMEDIATE');
      try {
        const aus = fn();
        sql.exec('COMMIT');
        return aus;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },

    ereignis(akteur, aktion, objekt = null, details = null) {
      einfuegen('ereignis', { zeit: iso(jetzt()), akteur: akteur ?? 'system', aktion, objekt, details });
    },
    ereignisse: (grenze = 100) => lies('ereignis', 'ORDER BY id DESC LIMIT ?', grenze),

    // --- Inhalte -----------------------------------------------------------
    /** Legt einen Inhalt an. Gibt es den Schluessel schon, entsteht nichts Neues. */
    inhaltAnlegen(felder) {
      if (felder.schluessel) {
        const da = liesEins('inhalt', 'WHERE schluessel = ?', felder.schluessel);
        if (da) return { id: da.id, neu: false };
      }
      const zeit = iso(jetzt());
      const id = einfuegen('inhalt', { erstellt: zeit, aktualisiert: zeit, status: INHALT_STATUS.NEU, ...felder });
      return { id, neu: true };
    },
    inhalt: (id) => liesEins('inhalt', 'WHERE id = ?', id),
    inhalte({ status = null, quelle = null, grenze = 500 } = {}) {
      const teile = []; const werte = [];
      if (status) { const s = [].concat(status); teile.push(`status IN (${s.map(() => '?').join(',')})`); werte.push(...s); }
      if (quelle) { teile.push('quelle = ?'); werte.push(quelle); }
      return lies('inhalt', `${teile.length ? `WHERE ${teile.join(' AND ')}` : ''} ORDER BY punkte DESC, id DESC LIMIT ?`, ...werte, grenze);
    },
    inhaltAendern(id, felder) {
      const alt = db.inhalt(id);
      if (!alt) throw new Error(`Inhalt ${id} gibt es nicht`);
      if (felder.status) pruefeInhaltWechsel(alt.status, felder.status);
      aendern('inhalt', id, { ...felder, aktualisiert: iso(jetzt()) });
      return db.inhalt(id);
    },

    // --- Medien ------------------------------------------------------------
    mediumAnlegen: (inhaltId, felder) => einfuegen('medium', { inhalt_id: inhaltId, ...felder }),
    medium: (id) => liesEins('medium', 'WHERE id = ?', id),
    medien: (inhaltId) => lies('medium', 'WHERE inhalt_id = ? ORDER BY reihenfolge, id', inhaltId),
    mediumAendern(id, felder) { aendern('medium', id, felder); return db.medium(id); },
    /** Hashes aller bereits geprueften Bilder - Grundlage der Dublettensuche ueber Baustellen hinweg. */
    bekannteHashes: () => sql.prepare("SELECT id, inhalt_id, dhash FROM medium WHERE dhash IS NOT NULL AND pruefung IN ('ok','unsicher')").all(),

    // --- Beitraege ---------------------------------------------------------
    beitragAnlegen(felder) {
      const zeit = iso(jetzt());
      return einfuegen('beitrag', { erstellt: zeit, aktualisiert: zeit, status: BEITRAG_STATUS.FREIGABE, ...felder });
    },
    beitrag: (id) => liesEins('beitrag', 'WHERE id = ?', id),
    beitraege({ status = null, grenze = 500 } = {}) {
      if (!status) return lies('beitrag', 'ORDER BY COALESCE(geplant_am, erstellt) DESC LIMIT ?', grenze);
      const s = [].concat(status);
      return lies('beitrag', `WHERE status IN (${s.map(() => '?').join(',')}) ORDER BY COALESCE(geplant_am, erstellt) LIMIT ?`, ...s, grenze);
    },
    beitraegeZuInhalt: (inhaltId) => lies('beitrag', 'WHERE inhalt_id = ? ORDER BY id', inhaltId),
    beitragAendern(id, felder) {
      const alt = db.beitrag(id);
      if (!alt) throw new Error(`Beitrag ${id} gibt es nicht`);
      if (felder.status) pruefeBeitragWechsel(alt.status, felder.status);
      aendern('beitrag', id, { ...felder, aktualisiert: iso(jetzt()) });
      return db.beitrag(id);
    },
    /**
     * Nimmt einen geplanten Beitrag in Arbeit - in einer einzigen Anweisung, damit
     * von zwei gleichzeitigen Laeufen genau einer gewinnt. true = dieser Lauf hat ihn.
     */
    beanspruche(id, stand = null) {
      // Mit `stand` (gelesenes `aktualisiert`): nur, wenn seit dem Lesen niemand den Beitrag geaendert hat -
      // sonst ginge ein alter Text, alte Plattformen oder ein alter Termin hinaus.
      const r = stand == null
        ? sql.prepare('UPDATE beitrag SET status = ?, aktualisiert = ? WHERE id = ? AND status = ?').run(BEITRAG_STATUS.IN_ARBEIT, iso(jetzt()), id, BEITRAG_STATUS.GEPLANT)
        : sql.prepare('UPDATE beitrag SET status = ?, aktualisiert = ? WHERE id = ? AND status = ? AND aktualisiert = ?').run(BEITRAG_STATUS.IN_ARBEIT, iso(jetzt()), id, BEITRAG_STATUS.GEPLANT, stand);
      return Number(r.changes) === 1;
    },
    /** Wie beitragAendernWennUnveraendert, nur fuer GEPLANT. Fuer Ruecksetzungen des Publishers. */
    geplantAendernWennUnveraendert: (id, stand, felder) => db.beitragAendernWennUnveraendert(id, { status: BEITRAG_STATUS.GEPLANT, aktualisiert: stand }, felder),
    /**
     * Aendert einen Beitrag nur, wenn er seit dem Lesen (`alt`: status, aktualisiert) unveraendert ist -
     * in einer Anweisung, damit kein gleichzeitiger Lauf ueberschrieben wird. true = geaendert.
     */
    beitragAendernWennUnveraendert(id, alt, felder) {
      if (felder.status) pruefeBeitragWechsel(alt.status, felder.status);
      const f = rein('beitrag', { ...felder, aktualisiert: iso(jetzt()) });
      const namen = Object.keys(f);
      const r = sql.prepare(`UPDATE beitrag SET ${namen.map(n => `${n} = ?`).join(', ')} WHERE id = ? AND status = ? AND aktualisiert = ?`)
        .run(...namen.map(n => f[n]), id, alt.status, alt.aktualisiert);
      return Number(r.changes) === 1;
    },
    /** Beitraege, die seit `seit` in Arbeit haengen - ein abgebrochener Lauf. */
    haengende(seit) {
      return lies('beitrag', 'WHERE status = ? AND aktualisiert < ?', BEITRAG_STATUS.IN_ARBEIT, iso(seit));
    },
    letzteVeroeffentlichte(grenze = 30) {
      return lies('beitrag', 'WHERE status IN (?, ?) ORDER BY veroeffentlicht_am DESC LIMIT ?', BEITRAG_STATUS.VEROEFFENTLICHT, BEITRAG_STATUS.ARCHIV, grenze);
    },
    veroeffentlichtSeit(seit) {
      return lies('beitrag', 'WHERE veroeffentlicht_am IS NOT NULL AND veroeffentlicht_am >= ?', iso(seit));
    },
    /**
     * Shop-Anlaesse einer Familie und Art, die seit `seit` angelegt wurden (ausser wegen veralteter Bilder verworfene).
     * Farben zaehlen je Qualitaet: Teppichboden und Teppich nach Mass derselben Qualitaet sind eine Neuigkeit
     * (Zafira, Belcanto, Alvento kamen im Oktober je zweimal - doppelungen.mjs).
     */
    shopAnlassSeit(familie, typ, seit) {
      const familien = typ === 'produkt_farben' ? anlassFamilien(familie) : [familie];
      return sql.prepare(`SELECT COUNT(*) n FROM inhalt WHERE quelle = 'shopify' AND typ = ? AND json_extract(daten, '$.familie') IN (${familien.map(() => '?').join(',')}) AND erstellt >= ? AND (schluessel IS NULL OR schluessel NOT LIKE '%:veraltet:%')`).get(typ, ...familien, iso(seit)).n > 0;
    },
    /**
     * Neue Farben, die seit `seit` schon als Anlass "neue Farbe" angelegt wurden - je Qualitaet
     * (anlassFamilien). Was bei Teppich nach Mass angekuendigt ist, ist beim Teppichboden derselben
     * Qualitaet keine Neuigkeit mehr (und umgekehrt).
     * @returns Set der Farbnamen
     */
    angekuendigteFarben(familie, seit) {
      const familien = anlassFamilien(familie);
      const zeilen = sql.prepare(`SELECT json_extract(daten, '$.neueFarben') AS farben FROM inhalt WHERE quelle = 'shopify' AND typ = 'produkt_farben' AND json_extract(daten, '$.familie') IN (${familien.map(() => '?').join(',')}) AND erstellt >= ? AND (schluessel IS NULL OR schluessel NOT LIKE '%:veraltet:%')`).all(...familien, iso(seit));
      return new Set(zeilen.flatMap(z => {
        try { const f = JSON.parse(z.farben ?? '[]'); return Array.isArray(f) ? f : []; } catch { return []; }
      }));
    },
    /** Produkt-Reels, die noch nicht erschienen sind (Freigabe, geplant, in Arbeit): Map handle -> [{id, status, geplant_am}]. */
    reelsOffen() {
      const zeilen = sql.prepare(`SELECT i.produkt_handle AS handle, b.id, b.status, b.geplant_am FROM beitrag b JOIN inhalt i ON i.id = b.inhalt_id
        WHERE i.typ = 'produkt_reel' AND b.status IN (?, ?, ?) ORDER BY b.id`).all(BEITRAG_STATUS.FREIGABE, BEITRAG_STATUS.GEPLANT, BEITRAG_STATUS.IN_ARBEIT);
      const aus = new Map();
      for (const z of zeilen) {
        if (!z.handle) continue;
        if (!aus.has(z.handle)) aus.set(z.handle, []);
        aus.get(z.handle).push({ id: z.id, status: z.status, geplant_am: z.geplant_am });
      }
      return aus;
    },
    /**
     * Wurde der Beitrag zurueckgeholt oder vom Publisher gesperrt, ohne dass ihn danach ein Mensch
     * freigegeben hat? Dann gibt ihn die Automatik nicht wieder frei (26.10.: elf zurueckgeholte Beitraege
     * waren eine Minute spaeter wieder eingeplant). Automatische Freigaben zaehlen dabei nicht.
     * @returns {{aktion, akteur, grund, zeit}|null}
     */
    zurueckgehalten(id) {
      const zeilen = sql.prepare(`SELECT zeit, akteur, aktion, details FROM ereignis WHERE objekt = ?
        AND (aktion IN ('beitrag-zurueckgeholt', 'gesperrt') OR (aktion = 'beitrag-freigegeben' AND COALESCE(akteur, '') <> 'automatisch'))
        ORDER BY id DESC LIMIT 1`).all(`beitrag:${id}`);
      const z = raus('ereignis', zeilen[0]);
      if (!z || z.aktion === 'beitrag-freigegeben') return null;
      const grund = z.details?.grund ?? (Array.isArray(z.details?.sperren) ? z.details.sperren.join(' · ') : null);
      return { aktion: z.aktion, akteur: z.akteur, grund, zeit: z.zeit };
    },
    /** Faellige, freigegebene Beitraege - die Arbeitsliste des Publishers. */
    faellige(zeitpunkt = jetzt()) {
      return lies('beitrag', 'WHERE status = ? AND geplant_am IS NOT NULL AND geplant_am <= ? ORDER BY geplant_am', BEITRAG_STATUS.GEPLANT, iso(zeitpunkt));
    },

    // --- Kennzahlen --------------------------------------------------------
    kennzahlSpeichern: (felder) => einfuegen('kennzahl', { geholt_am: iso(jetzt()), ...felder }),
    /** Je Beitrag und Plattform der jeweils letzte Messwert. */
    letzteKennzahlen() {
      return sql.prepare(`SELECT k.* FROM kennzahl k JOIN (
          SELECT beitrag_id, plattform, MAX(id) AS id FROM kennzahl GROUP BY beitrag_id, plattform
        ) l ON l.id = k.id`).all().map(z => raus('kennzahl', z));
    },

    // --- Shop-Stand --------------------------------------------------------
    produktStand: () => new Map(lies('produkt_stand').map(p => [p.handle, p])),
    produktStandSetzen(handle, felder) {
      const da = sql.prepare('SELECT handle FROM produkt_stand WHERE handle = ?').get(handle);
      if (da) aendern('produkt_stand', handle, felder, 'handle');
      else einfuegen('produkt_stand', { handle, ...felder });
    },

    // --- Uebersicht fuer die Zentrale -------------------------------------
    uebersicht() {
      const zahl = (q, ...w) => sql.prepare(q).get(...w).n;
      const offen = "('NEU','IN_PRUEFUNG')";
      // Ohne LIMIT: eine abgeschnittene Liste sah aus wie ein leerer Kalender
      // (der Planer belegt hoechstens vier Wochen, das bleibt ueberschaubar).
      const geplant = lies('beitrag', 'WHERE status IN (?, ?) ORDER BY geplant_am', BEITRAG_STATUS.GEPLANT, BEITRAG_STATUS.IN_ARBEIT).map(b => {
        const i = db.inhalt(b.inhalt_id);
        return { id: b.id, geplantAm: b.geplant_am, format: b.format, typ: i?.typ ?? null, typLabel: TYPEN[i?.typ]?.label ?? i?.typ ?? 'Beitrag', titel: i?.titel ?? '' };
      });
      return {
        neu: {
          baustellenbilder: zahl(`SELECT COUNT(*) n FROM medium m JOIN inhalt i ON i.id = m.inhalt_id WHERE i.quelle = 'baustelle' AND i.status IN ${offen} AND m.art = 'bild' AND m.pruefung IN ('offen','ok','unsicher')`),
          videos: zahl(`SELECT COUNT(*) n FROM medium m JOIN inhalt i ON i.id = m.inhalt_id WHERE i.status IN ${offen} AND m.art = 'video'`),
          produkte: zahl(`SELECT COUNT(*) n FROM inhalt WHERE quelle = 'shopify' AND status IN ${offen}`),
          baustellen: zahl(`SELECT COUNT(*) n FROM inhalt WHERE quelle = 'baustelle' AND status IN ${offen}`),
        },
        vorbereitet: {
          posts: zahl("SELECT COUNT(*) n FROM beitrag WHERE status = 'FREIGABE' AND format IN ('feed','karussell')"),
          storys: zahl("SELECT COUNT(*) n FROM beitrag WHERE status = 'FREIGABE' AND format = 'story'"),
          reels: zahl("SELECT COUNT(*) n FROM beitrag WHERE status = 'FREIGABE' AND format = 'reel'"),
        },
        freigabe: zahl("SELECT COUNT(*) n FROM beitrag WHERE status = 'FREIGABE'"),
        fehler: zahl("SELECT COUNT(*) n FROM beitrag WHERE status = 'FEHLER'"),
        veroeffentlicht: zahl("SELECT COUNT(*) n FROM beitrag WHERE status IN ('VEROEFFENTLICHT','ARCHIV')"),
        geplant,
      };
    },
  };
  return db;
}
