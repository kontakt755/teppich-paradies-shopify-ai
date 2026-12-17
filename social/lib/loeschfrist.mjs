// Loeschfrist fuer Absendernamen (Entscheidung Benutzer 17.12.2026, Befund 5 aus #773):
// 90 Tage nach dem letzten Beitrag eines Inhalts wird der Name des Einreichers durch
// "Bodenleger" ersetzt. Beitraege, Fotos und Kennzahlen bleiben unveraendert.
// Inhalte mit offenem Beitrag (Freigabe, geplant, in Arbeit, Fehler) werden nie angefasst.

export const FRIST_TAGE = 90;
export const ERSATZNAME = 'Bodenleger';
const EIGENE = new Set(['Shop-Scout', 'Referenzgalerie', 'redaktion', 'Büro', ERSATZNAME]);
const OFFEN = ['FREIGABE', 'GEPLANT', 'IN_ARBEIT', 'FEHLER'];

function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

export function anonymisiereAbsender(db, { jetzt = new Date(), tage = FRIST_TAGE } = {}) {
  const grenze = new Date(jetzt.getTime() - tage * 86400000).toISOString();
  const zeilen = db.sql.prepare(`
    SELECT i.id, i.titel, i.eingereicht_von AS name FROM inhalt i
    WHERE i.eingereicht_von IS NOT NULL AND i.aktualisiert < ?
      AND NOT EXISTS (SELECT 1 FROM beitrag b WHERE b.inhalt_id = i.id
        AND (b.status IN (${OFFEN.map(() => '?').join(',')}) OR b.aktualisiert >= ?))`)
    .all(grenze, ...OFFEN, grenze).filter(z => !EIGENE.has(z.name));
  const ids = [];
  for (const z of zeilen) {
    const titel = z.titel.replace(new RegExp(escapeRegExp(z.name), 'g'), ERSATZNAME);
    db.sql.prepare('UPDATE inhalt SET eingereicht_von = ?, titel = ? WHERE id = ?').run(ERSATZNAME, titel, z.id);
    db.sql.prepare('UPDATE ereignis SET akteur = ? WHERE objekt = ? AND akteur = ?').run(ERSATZNAME, `inhalt:${z.id}`, z.name);
    for (const e of db.sql.prepare('SELECT id, details FROM ereignis WHERE objekt = ? AND details LIKE ?').all(`inhalt:${z.id}`, '%absender%')) {
      const d = JSON.parse(e.details);
      if (d.absender) { d.absender = ERSATZNAME; db.sql.prepare('UPDATE ereignis SET details = ? WHERE id = ?').run(JSON.stringify(d), e.id); }
    }
    ids.push(z.id);
  }
  if (ids.length) db.ereignis('system', 'absender-anonymisiert', null, { inhalte: ids.length, fristTage: tage });
  return ids;
}
