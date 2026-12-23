import assert from 'node:assert/strict';
import test from 'node:test';
import { anonymisiereAbsender } from '../lib/loeschfrist.mjs';
import { testDb } from './_hilfe.mjs';

test('Absendername wird nach 90 Tagen ersetzt, offene Beitraege und eigene Quellen bleiben', (t) => {
  const db = testDb(t, () => new Date('2026-06-01T08:00:00Z'));
  const a = db.inhaltAnlegen({ quelle: 'baustelle', titel: 'WhatsApp · Max Muster · 01.06.', eingereicht_von: 'Max Muster' });
  db.ereignis('whatsapp', 'baustelle-eingang', `inhalt:${a.id}`, { absender: 'Max Muster', dateien: 2 });
  const b = db.inhaltAnlegen({ quelle: 'baustelle', titel: 'Offen', eingereicht_von: 'Erika Beispiel' });
  db.beitragAnlegen({ inhalt_id: b.id, format: 'feed', plattformen: ['instagram'], text: 'x', medien: [] });
  const c = db.inhaltAnlegen({ quelle: 'shopify', titel: 'Scout', eingereicht_von: 'Shop-Scout' });
  const d = db.inhaltAnlegen({ quelle: 'baustelle', titel: 'Jung', eingereicht_von: 'Neu Name' });
  // 89 Tage spaeter: nichts
  assert.deepEqual(anonymisiereAbsender(db, { jetzt: new Date('2026-08-29T00:00:00Z') }), []);
  const ids = anonymisiereAbsender(db, { jetzt: new Date('2026-09-02T00:00:00Z') });
  assert.deepEqual(ids.sort(), [a.id, d.id].sort());
  assert.equal(db.inhalt(a.id).eingereicht_von, 'Bodenleger');
  assert.equal(db.inhalt(a.id).titel, 'WhatsApp · Bodenleger · 01.06.');
  assert.equal(db.inhalt(b.id).eingereicht_von, 'Erika Beispiel');
  assert.equal(db.inhalt(c.id).eingereicht_von, 'Shop-Scout');
  const e = db.ereignisse().find(x => x.aktion === 'baustelle-eingang');
  assert.equal(e.details.absender, 'Bodenleger');
  assert.deepEqual(anonymisiereAbsender(db, { jetzt: new Date('2026-09-03T00:00:00Z') }), []);
});
