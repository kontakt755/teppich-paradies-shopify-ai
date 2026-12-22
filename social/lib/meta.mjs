/**
 * Publisher: Instagram und Facebook ueber die Meta Graph API.
 *
 * Direkt gegen die API, ohne Zwischendienst. Noetig sind ein Seiten-Token,
 * die Seiten-ID und die ID des verknuepften Instagram-Kontos (Einrichtung:
 * social/META-EINRICHTUNG.md). Ohne Zugang arbeitet das Modul im
 * Trockenlauf: es zeigt, was es taete, und veroeffentlicht nichts.
 *
 * Instagram nimmt Bilder nur von einer oeffentlichen Adresse entgegen. Statt
 * dafuer einen eigenen Server ins Netz zu stellen, laedt der Publisher jedes
 * Bild zuerst als unveroeffentlichtes Foto auf die Facebook-Seite und reicht
 * Instagram dessen CDN-Adresse. Videos (Reels) gehen per "resumable upload"
 * direkt an Instagram - auch dafuer braucht es keine oeffentliche Adresse.
 */

import fs from 'node:fs';
import path from 'node:path';

export class MetaFehler extends Error {
  constructor(meldung, { code = null, status = null, voruebergehend = false, zugang = false, unklar = false } = {}) {
    super(meldung);
    this.code = code; this.status = status; this.voruebergehend = voruebergehend; this.zugang = zugang;
    // unklar: der Aufruf kann angekommen sein, ohne dass wir die Antwort sahen.
    // So etwas darf nie automatisch wiederholt werden - sonst steht der Beitrag doppelt da.
    this.unklar = unklar;
  }
}

// Meta-Fehlercodes, bei denen ein spaeterer Versuch sinnvoll ist (Last, Ratenlimit, interner Fehler).
const VORUEBERGEHEND = new Set([1, 2, 4, 17, 32, 341, 613, 80001, 80002]);
const ZUGANG = new Set([102, 190]);

export function ordneFehler(status, body) {
  const e = body?.error ?? {};
  const code = e.code ?? null;
  return new MetaFehler(`Meta API: ${e.message ?? `HTTP ${status}`}${code ? ` (Code ${code})` : ''}`, {
    code, status,
    voruebergehend: Boolean(e.is_transient) || VORUEBERGEHEND.has(code) || status >= 500,
    zugang: ZUGANG.has(code),
  });
}

const warte = ms => new Promise(r => setTimeout(r, ms));

export function erstelleClient({ token, pageId, igUserId = null, version = 'v24.0', holen = globalThis.fetch, trocken = false, protokoll = () => {}, pause = warte } = {}) {
  const basis = `https://graph.facebook.com/${version}`;
  let zaehler = 0;
  let shoppingStand = null;

  /** `heikel` kennzeichnet die Aufrufe, die etwas sichtbar veroeffentlichen. */
  async function graph(methode, pfad, params = {}, { datei = null, heikel = false } = {}) {
    if (trocken) {
      zaehler += 1;
      protokoll(`[trocken] ${methode} ${pfad} ${JSON.stringify({ ...params, ...(datei ? { datei: path.basename(datei) } : {}) }).slice(0, 300)}`);
      return { id: `trocken-${zaehler}`, post_id: `trocken-${zaehler}`, status_code: 'FINISHED', permalink: null, images: [{ source: `https://example.invalid/${zaehler}.jpg`, width: 1080 }], data: [] };
    }
    if (!token) throw new MetaFehler('Kein Meta-Zugang eingerichtet (META_PAGE_TOKEN fehlt)', { zugang: true });
    let url = `${basis}${pfad}`; let init;
    if (methode === 'GET') {
      url += `?${new URLSearchParams({ ...params, access_token: token })}`;
      init = { method: 'GET' };
    } else if (datei) {
      const form = new FormData();
      for (const [k, v] of Object.entries(params)) form.append(k, String(v));
      form.append('access_token', token);
      form.append('source', new Blob([fs.readFileSync(datei)]), path.basename(datei));
      init = { method: 'POST', body: form };
    } else {
      init = { method: 'POST', body: new URLSearchParams({ ...params, access_token: token }) };
    }
    let antwort;
    try { antwort = await holen(url, init); } catch (e) {
      throw new MetaFehler(`Meta nicht erreichbar: ${e.message}`, heikel ? { unklar: true } : { voruebergehend: true });
    }
    const body = await antwort.json().catch(() => ({}));
    if (!antwort.ok || body.error) {
      const fehler = ordneFehler(antwort.status, body);
      // Ein Serverfehler beim Veroeffentlichen sagt nicht, ob der Beitrag draussen ist.
      if (heikel && antwort.status >= 500) { fehler.unklar = true; fehler.voruebergehend = false; }
      throw fehler;
    }
    return body;
  }

  /** Wartet, bis Instagram einen Container verarbeitet hat. Bilder sind sofort fertig, Videos brauchen Minuten. */
  async function igWarte(containerId, { versuche = 40, abstandMs = 5000 } = {}) {
    for (let i = 0; i < versuche; i += 1) {
      const s = await graph('GET', `/${containerId}`, { fields: 'status_code' });
      if (s.status_code === 'FINISHED') return;
      if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new MetaFehler(`Instagram konnte das Medium nicht verarbeiten (${s.status_code})`);
      await pause(abstandMs);
    }
    throw new MetaFehler('Instagram verarbeitet das Medium noch – späterer Versuch', { voruebergehend: true });
  }

  /** Laedt eine Videodatei in einen Instagram-Container (resumable upload, in einem Stueck). */
  async function igVideoHochladen(container, datei) {
    const groesse = fs.statSync(datei).size;
    const ziel = container.uri || `https://rupload.facebook.com/ig-api-upload/${version}/${container.id}`;
    if (trocken) { protokoll(`[trocken] POST ${ziel} ${path.basename(datei)} (${groesse} Bytes)`); return; }
    let antwort;
    try {
      antwort = await holen(ziel, { method: 'POST', headers: { Authorization: `OAuth ${token}`, offset: '0', file_size: String(groesse) }, body: fs.readFileSync(datei) });
    } catch (e) {
      throw new MetaFehler(`Instagram-Upload nicht erreichbar: ${e.message}`, { voruebergehend: true });
    }
    const body = await antwort.json().catch(() => ({}));
    if (!antwort.ok || body.error || body.success === false) throw ordneFehler(antwort.status, body.error ? body : { error: { message: body.debug_info?.message ?? body.message } });
  }

  const client = {
    trocken,
    graph,

    /** Prueft den Zugang und liefert, was verbunden ist. */
    async pruefe() {
      const seite = await graph('GET', `/${pageId}`, { fields: 'id,name,link,fan_count,instagram_business_account{id,username,followers_count,media_count}' });
      return { seite: { id: seite.id, name: seite.name, link: seite.link, follower: seite.fan_count }, instagram: seite.instagram_business_account ?? null };
    },

    /** Foto auf die Seite laden, ohne es zu zeigen. Liefert ID und oeffentliche CDN-Adresse. */
    async fotoAblegen(datei) {
      const foto = await graph('POST', `/${pageId}/photos`, { published: 'false' }, { datei });
      const info = await graph('GET', `/${foto.id}`, { fields: 'images' });
      const groesstes = [...(info.images ?? [])].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
      if (!groesstes?.source) throw new MetaFehler('Facebook hat für das Foto keine Adresse geliefert', { voruebergehend: true });
      return { id: foto.id, url: groesstes.source };
    },

    async facebook({ format, text, fotos, videoDatei = null }) {
      if (format === 'story') {
        const r = await graph('POST', `/${pageId}/photo_stories`, { photo_id: fotos[0].id }, { heikel: true });
        return { id: r.post_id ?? r.id, permalink: null };
      }
      if (format === 'reel') {
        if (!videoDatei) throw new MetaFehler('Reel ohne Videodatei');
        const r = await graph('POST', `/${pageId}/videos`, { description: text }, { datei: videoDatei, heikel: true });
        return { id: r.id, permalink: null };
      }
      const params = { message: text };
      fotos.forEach((f, i) => { params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: f.id }); });
      const r = await graph('POST', `/${pageId}/feed`, params, { heikel: true });
      const info = await graph('GET', `/${r.id}`, { fields: 'permalink_url' }).catch(() => ({}));
      return { id: r.id, permalink: info.permalink_url ?? null };
    },

    /**
     * Instagram Shopping: ist das Konto fuer Produkt-Tags freigeschaltet und hat es
     * einen Katalog? Einmal je Client gefragt; ohne Freischaltung kein Fehler, nur "nicht bereit".
     */
    async igShopping() {
      if (shoppingStand) return shoppingStand;
      if (!igUserId) return (shoppingStand = { bereit: false, grund: 'Instagram-Konto nicht verknüpft' });
      const konto = await graph('GET', `/${igUserId}`, { fields: 'shopping_product_tag_eligibility' });
      if (konto.shopping_product_tag_eligibility !== true) {
        return (shoppingStand = { bereit: false, grund: 'Instagram Shopping ist für das Konto noch nicht freigeschaltet (Commerce Manager, social/META-EINRICHTUNG.md)' });
      }
      const kataloge = await graph('GET', `/${igUserId}/available_catalogs`, { fields: 'catalog_id,catalog_name' });
      const katalog = (kataloge.data ?? [])[0];
      if (!katalog?.catalog_id) return (shoppingStand = { bereit: false, grund: 'Instagram Shopping freigeschaltet, aber kein Katalog verbunden' });
      return (shoppingStand = { bereit: true, katalogId: katalog.catalog_id, katalogName: katalog.catalog_name ?? null });
    },

    /** Produkte im Instagram-Katalog nach Name oder Katalog-ID suchen. */
    async igProduktSuchen(katalogId, suche) {
      const r = await graph('GET', `/${igUserId}/catalog_product_search`, { catalog_id: katalogId, q: String(suche ?? '').slice(0, 100) });
      return r.data ?? [];
    },

    /**
     * produktTags: Meta-Produkt-IDs (igProduktSuchen). Reels tragen sie ohne Position,
     * Bilder und das erste Karussellbild mit Position am unteren Rand. Lehnt Meta die
     * Tags ab, geht der Beitrag ohne sie raus - der Container ist noch nicht veroeffentlicht,
     * der zweite Versuch kann also nichts doppelt zeigen.
     */
    async instagram({ format, text, fotos, videoDatei = null, titelbildMs = null, produktTags = [] }) {
      if (!igUserId) throw new MetaFehler('Instagram-Konto nicht verknüpft (META_IG_USER_ID fehlt)', { zugang: true });
      const tags = format === 'story' ? [] : [...new Set(produktTags.map(String))].slice(0, 5);
      let getaggt = 0; let tagFehler = null; let titelbildFehler = null;
      const mitPosition = () => JSON.stringify(tags.map((product_id, i) => ({ product_id, x: Number(((i + 1) / (tags.length + 1)).toFixed(2)), y: 0.85 })));
      async function anlegen(params, tagWert) {
        if (!tags.length) return graph('POST', `/${igUserId}/media`, params);
        try {
          const c = await graph('POST', `/${igUserId}/media`, { ...params, product_tags: tagWert });
          getaggt = tags.length;
          return c;
        } catch (e) {
          if (e.zugang || e.voruebergehend) throw e;
          tagFehler = e.message;
          return graph('POST', `/${igUserId}/media`, params);
        }
      }
      let container;
      if (format === 'reel') {
        if (!videoDatei) throw new MetaFehler('Reel ohne Videodatei');
        const titelbild = Number.isInteger(titelbildMs) && titelbildMs > 0 ? { thumb_offset: String(titelbildMs) } : {};
        const reel = { media_type: 'REELS', upload_type: 'resumable', caption: text };
        const reelTags = JSON.stringify(tags.map(product_id => ({ product_id })));
        try { container = await anlegen({ ...reel, ...titelbild }, reelTags); } catch (e) {
          // Lehnt Meta nur den Titelbild-Zeitpunkt ab, geht das Reel trotzdem raus (Container ist noch nicht oeffentlich).
          if (e.zugang || e.voruebergehend || !titelbild.thumb_offset) throw e;
          titelbildFehler = e.message;
          container = await anlegen(reel, reelTags);
        }
        await igVideoHochladen(container, videoDatei);
        // Videos brauchen bei Instagram Minuten; bis zu zehn Minuten warten, dann spaeterer Versuch.
        await igWarte(container.id, { versuche: 120 });
      } else if (format === 'story') {
        container = await graph('POST', `/${igUserId}/media`, { media_type: 'STORIES', image_url: fotos[0].url });
        await igWarte(container.id, { versuche: 12 });
      } else if (fotos.length > 1) {
        const kinder = [];
        for (const [i, f] of fotos.slice(0, 10).entries()) {
          const params = { image_url: f.url, is_carousel_item: 'true' };
          const k = i === 0 ? await anlegen(params, mitPosition()) : await graph('POST', `/${igUserId}/media`, params);
          kinder.push(k.id);
        }
        container = await graph('POST', `/${igUserId}/media`, { media_type: 'CAROUSEL', children: kinder.join(','), caption: text });
        await igWarte(container.id, { versuche: 12 });
      } else {
        container = await anlegen({ image_url: fotos[0].url, caption: text }, mitPosition());
        await igWarte(container.id, { versuche: 12 });
      }
      const r = await graph('POST', `/${igUserId}/media_publish`, { creation_id: container.id }, { heikel: true });
      const info = await graph('GET', `/${r.id}`, { fields: 'permalink' }).catch(() => ({}));
      return { id: r.id, permalink: info.permalink ?? null, ...(tags.length ? { produktTags: getaggt, ...(tagFehler ? { tagFehler } : {}) } : {}), ...(titelbildFehler ? { titelbildFehler } : {}) };
    },

    // --- Kennzahlen ------------------------------------------------------
    /** Instagram-Messwerte eines Beitrags. Meta aendert die Metriknamen regelmaessig - unbekannte werden einzeln uebersprungen. */
    async igKennzahlen(mediaId, format) {
      const wunsch = format === 'story' ? ['reach', 'views', 'replies', 'profile_visits', 'shares']
        : ['reach', 'views', 'likes', 'comments', 'shares', 'saved', 'profile_visits', 'total_interactions'];
      const werte = {};
      try {
        const r = await graph('GET', `/${mediaId}/insights`, { metric: wunsch.join(',') });
        for (const m of r.data ?? []) werte[m.name] = m.values?.[0]?.value ?? m.total_value?.value ?? null;
      } catch (e) {
        if (e.zugang || e.voruebergehend) throw e;
        for (const metrik of wunsch) {
          try {
            const r = await graph('GET', `/${mediaId}/insights`, { metric: metrik });
            const m = r.data?.[0];
            if (m) werte[m.name] = m.values?.[0]?.value ?? m.total_value?.value ?? null;
          } catch (einzel) { if (einzel.zugang) throw einzel; }
        }
      }
      return werte;
    },

    async fbKennzahlen(postId) {
      const werte = {};
      const p = await graph('GET', `/${postId}`, { fields: 'shares,likes.summary(true).limit(0),comments.summary(true).limit(0)' }).catch((e) => { if (e.zugang) throw e; return {}; });
      werte.likes = p.likes?.summary?.total_count ?? null;
      werte.comments = p.comments?.summary?.total_count ?? null;
      werte.shares = p.shares?.count ?? 0;
      for (const metrik of ['post_impressions_unique', 'post_clicks_by_type']) {
        try {
          const r = await graph('GET', `/${postId}/insights`, { metric: metrik });
          const v = r.data?.[0]?.values?.[0]?.value;
          if (metrik === 'post_impressions_unique') werte.reach = v ?? null;
          else werte.link_clicks = v?.['link clicks'] ?? null;
        } catch (e) { if (e.zugang) throw e; }
      }
      return werte;
    },

  };
  return client;
}

/**
 * Leitet aus dem Token des Systemnutzers alles ab, was der Publisher braucht:
 * Seiten-ID, den Seiten-Token (vom nie ablaufenden Systemnutzer-Token abgeleitet,
 * laeuft ebenfalls nicht ab) und das verknuepfte Instagram-Konto.
 * Tokens werden nur zurueckgegeben, nie in Fehlermeldungen genannt.
 *
 * @param seite  Name oder ID, falls dem Systemnutzer mehrere Seiten gehoeren
 */
export async function seitenZugang({ systemToken, seite = null, version = 'v24.0', holen = globalThis.fetch }) {
  if (!systemToken) throw new MetaFehler('META_SYSTEM_TOKEN fehlt in zugang.env (social/META-EINRICHTUNG.md)', { zugang: true });
  const url = `https://graph.facebook.com/${version}/me/accounts?${new URLSearchParams({ fields: 'id,name,access_token,instagram_business_account{id,username}', limit: '100', access_token: systemToken })}`;
  let antwort;
  try { antwort = await holen(url, { method: 'GET' }); } catch (e) { throw new MetaFehler(`Meta nicht erreichbar: ${e.message}`, { voruebergehend: true }); }
  const body = await antwort.json().catch(() => ({}));
  if (!antwort.ok || body.error) throw ordneFehler(antwort.status, body);
  let seiten = body.data ?? [];
  if (seite) seiten = seiten.filter(s => s.id === String(seite) || s.name === seite);
  if (!seiten.length) throw new MetaFehler(seite ? `Keine Seite „${seite}“ – dem Systemnutzer zugewiesen?` : 'Der Systemnutzer sieht keine Facebook-Seite – Seite in den Business-Einstellungen zuweisen (volle Kontrolle)', { zugang: true });
  if (seiten.length > 1) throw new MetaFehler(`Mehrere Seiten (${seiten.map(s => s.name).join(', ')}) – SOCIAL_META_SEITE in zugang.env auf eine davon setzen`);
  const [s] = seiten;
  if (!s.access_token) throw new MetaFehler('Meta liefert keinen Seiten-Token – fehlt pages_show_list oder die volle Kontrolle über die Seite?', { zugang: true });
  const ig = s.instagram_business_account ?? null;
  return { pageId: s.id, name: s.name, pageToken: s.access_token, igUserId: ig?.id ?? null, igName: ig?.username ?? null };
}

/**
 * Veroeffentlicht einen Beitrag auf allen gewaehlten Plattformen.
 *
 * Wichtig ist die Wiederholbarkeit: gelingt Facebook und scheitert Instagram,
 * darf der naechste Versuch Facebook nicht noch einmal posten. `bisher`
 * enthaelt, was schon draussen ist; `merke` wird nach jeder gelungenen
 * Plattform mit dem Stand aufgerufen. Zurueck kommt der ergaenzte Stand samt
 * Fehlern je Plattform.
 */
export async function veroeffentliche(client, { beitrag, dateien, texte, bisher = {}, merke = () => {}, produktTags = [] }) {
  const ergebnis = { ...bisher };
  const fehler = {};
  const offen = beitrag.plattformen.filter(p => !ergebnis[p]?.id);
  if (!offen.length) return { ergebnis, fehler, fertig: true };

  // Nur echte Beitragsbilder hochladen - die Einzelbilder eines Reels ('rahmen') bleiben lokal.
  const bilder = dateien.filter(d => d.art === 'bild');
  const video = dateien.find(d => d.art === 'video') ?? null;
  const fotos = [];
  try {
    for (const b of bilder) fotos.push(await client.fotoAblegen(b.datei));
  } catch (e) {
    for (const p of offen) fehler[p] = e;
    return { ergebnis, fehler, fertig: false };
  }

  for (const plattform of offen) {
    try {
      if (plattform === 'facebook') {
        ergebnis.facebook = await client.facebook({ format: beitrag.format, text: texte.facebook, fotos, videoDatei: video?.datei ?? null });
      } else if (plattform === 'instagram') {
        ergebnis.instagram = await client.instagram({ format: beitrag.format, text: texte.instagram, fotos, videoDatei: video?.datei ?? null, titelbildMs: video?.titelbildMs ?? null, produktTags });
      }
      // Sofort festhalten, nicht erst am Ende: stirbt der Lauf danach, weiss der naechste, was schon draussen ist.
      merke({ ...ergebnis });
    } catch (e) {
      fehler[plattform] = e;
    }
  }
  return { ergebnis, fehler, fertig: Object.keys(fehler).length === 0 };
}
