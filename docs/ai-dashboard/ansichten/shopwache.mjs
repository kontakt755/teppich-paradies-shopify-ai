/**
 * Ansicht "Shop-Wache" (#/shopwache, nur Inhaber). Prueft den oeffentlichen Shop von aussen -
 * laeuft die Seite, sind Impressum/AGB/Widerruf erreichbar, stimmen die Preise. Das
 * sieht man den Admin-Daten nicht an.
 */
import { state } from '../kern/zustand.mjs';
import { esc, fmtDateTime, NICHT_HINTERLEGT, fmtPreis } from '../kern/helfer.mjs';
import { fetchEinkauf } from '../kern/api.mjs';
import { render } from '../kern/render.mjs';
import { emptyState } from '../bausteine/karten.mjs';
import { tailscaleHinweis, speicherHinweis, gestoerteRoutinen, sicherungsLage } from '../lib/todos.mjs';

export const shopwache = { daten: null, laedt: false };

/** Laedt den Stand der Shop-Wache - auch fuer die To-dos auf "Heute" (nur Inhaber). */
export function ensureShopwache() {
  if (shopwache.daten || shopwache.laedt) return;
  shopwache.laedt = true;
  fetchEinkauf('/api/shopwache/status').then(d => {
    shopwache.daten = d; shopwache.laedt = false;
    if (['heute', 'shopwache', 'insights'].includes(state.route.view)) render();
  });
}

export function viewShopwache() {
  ensureShopwache();
  const kopf = `<div class="page-head"><div><h1>Shop-Kontrolle</h1><p class="sub">Hier siehst du den Shop von außen – so wie ein Kunde ihn erlebt.</p></div></div>`;
  const d = shopwache.daten;
  if (!d && shopwache.laedt) return kopf + `<div class="empty">Lade Prüfergebnis …</div>`;
  // Nur wenn Tailscale nicht laeuft - im Normalfall steht hier nichts.
  const ts = tailscaleHinweis(d?.tailscale);
  const tailscale = ts ? `<p class="notice warn" role="status"><b>${esc(ts.titel)}.</b> ${esc(ts.handlung)}</p>` : '';
  // Freier Speicher am Mac mini - ebenfalls nur, wenn er knapp wird.
  const sp = speicherHinweis(d?.speicher);
  const speicher = sp ? `<p class="notice ${sp.ton === 'crit' ? 'crit' : 'warn'}" role="status" style="margin:0 0 12px"><b>${esc(sp.titel)}:</b> ${esc(sp.text)}. ${esc(sp.handlung)}</p>` : '';
  // Gestoerte Mac-Dienste (Ziel des roten To-dos "Mac-Dienst gestört") - nur bei Stoerung, je Routine eine Zeile.
  const rg = gestoerteRoutinen(d?.routinen);
  const routinen = rg.length ? `<div class="notice crit" role="status" style="margin:0 0 12px"><b>Mac-Dienst gestört:</b>
    <ul style="margin:4px 0 4px;padding-left:20px">${rg.map(r => `<li><b>${esc(r.titel)}</b> – ${esc(r.text)}</li>`).join('')}</ul>
    Eine automatische Aufgabe am Mac läuft nicht mehr. Der Inhaber sagt Claude im Chat Bescheid („Mac-Dienst gestört“), dann wird es repariert.</div>` : '';
  // Ziel des To-dos zur Tagessicherung - nur wenn etwas nicht stimmt.
  const sl = sicherungsLage(d?.sicherung);
  const sicherung = sl ? `<p class="notice ${sl.ton === 'crit' ? 'crit' : 'warn'}" role="status" style="margin:0 0 12px"><b>${esc(sl.titel)}:</b> ${esc(sl.kontext)}.</p>` : '';
  // Warenkorb-Test am Handy (taeglich): vier Kaufwege bis in den Warenkorb, nie zur Kasse.
  const wk = d?.warenkorb;
  const wkBadge = (w) => w.ergebnis === 'ok' ? '<span class="badge ok">in Ordnung</span>'
    : w.ergebnis === 'kaputt' ? `<span class="badge crit">kaputt${w.unbestaetigt ? ' · unbestätigt' : ''}</span>`
    : `<span class="badge gap">nicht prüfbar${w.nichtPruefbarTage > 1 ? ` · ${esc(w.nichtPruefbarTage)} Tage` : ''}</span>`;
  const warenkorb = wk ? `<section class="card" style="margin-bottom:14px"><div class="card-head"><h2>Warenkorb-Test am Handy</h2></div>
      <p class="small muted" style="margin:0 0 8px">Zuletzt: ${esc(fmtDateTime(wk.geprueftAm))} · jeder Weg legt ein Testprodukt in den Warenkorb (nie zur Kasse) und vergleicht Zeile, Maß und Preis. „Nicht prüfbar“ (Bot-Sperre, Netz) ist kein Alarm.</p>
      <div class="table-scroll"><table class="tasks"><thead><tr><th>Kaufweg</th><th>Ergebnis</th><th>Testprodukt</th><th>Befund</th></tr></thead>
      <tbody>${(wk.wege || []).map(w => `<tr><td>${esc(w.name)}</td><td>${wkBadge(w)}</td><td class="small muted mono">${esc(w.produkt || '–')}</td><td class="small">${esc((w.befunde || []).join('; ') || w.grund || '')}${(w.hinweise || []).length ? `<div class="muted">Hinweis: ${esc(w.hinweise.join('; '))}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>
    </section>` : '';
  if (!d || !d.verfuegbar) {
    return kopf + tailscale + routinen + sicherung + warenkorb + emptyState('Die Shop-Kontrolle ist noch nie gelaufen.', `Auf dem Mac starten: ${d?.befehl || 'npm run shop:wache'}`);
  }
  const zeile = (s) => {
    if (s.botSperre) return `<tr><td>${esc(s.name)}</td><td><span class="badge gap">Bot-Prüfung, später nochmal</span></td><td class="muted">–</td><td class="small muted mono">${esc(s.pfad)}</td></tr>`;
    const ok = !s.fehler && s.status >= 200 && s.status < 400;
    const langsam = ok && s.dauerMs > 3000;
    return `<tr>
      <td>${esc(s.name)}</td>
      <td><span class="badge ${ok ? 'ok' : 'crit'}">${ok ? 'erreichbar' : esc(s.fehler || `HTTP ${s.status}`)}</span></td>
      <td class="${langsam ? 'warnc' : ''}">${esc((s.dauerMs / 1000).toFixed(1))} s${langsam ? ' – langsam' : ''}</td>
      <td class="small muted mono">${esc(s.pfad)}</td>
    </tr>`;
  };
  const preisZeile = (p) => `<tr>
    <td class="mono small">${esc(p.handle)}</td>
    <td>${p.beiUns === null ? NICHT_HINTERLEGT : `${esc(fmtPreis(p.beiUns))} €`}</td>
    <td>${p.imShop === null ? NICHT_HINTERLEGT : `${esc(fmtPreis(p.imShop))} €`}</td>
    <td><span class="badge ${p.inOrdnung ? 'ok' : 'crit'}">${p.inOrdnung ? 'gleich' : 'weicht ab'}</span></td>
  </tr>`;
  return kopf + tailscale + routinen + sicherung + speicher + warenkorb + `
    <p class="small muted" style="margin:0 0 12px">Zuletzt geprüft: ${esc(fmtDateTime(d.geprueftAm))} · ${esc(d.basis)}</p>
    ${d.ampel === 'gruen'
      ? `<p class="notice ok">Alles in Ordnung: jede Pflichtseite antwortet, keine Preisabweichung.</p>`
      : `<section class="card ${d.ampel === 'rot' ? 'problem-card' : ''}" style="margin-bottom:14px"><div class="card-head"><h2>${d.befunde.length} ${d.befunde.length === 1 ? 'Befund' : 'Befunde'}</h2></div>
          <ul style="margin:0;padding-left:20px;line-height:1.9">${d.befunde.map(b => `<li><span class="badge ${b.art === 'kritisch' ? 'crit' : 'gap'}">${esc(b.art)}${b.unbestaetigt ? ' · unbestätigt' : ''}</span> <b>${esc(b.titel)}</b> – ${esc(b.text)}</li>`).join('')}</ul>
        </section>`}
    <section class="card" style="margin-bottom:14px"><div class="card-head"><h2>Seiten</h2></div>
      <div class="table-scroll"><table class="tasks"><thead><tr><th>Seite</th><th>Zustand</th><th>Ladezeit</th><th>Adresse</th></tr></thead>
      <tbody>${d.seiten.map(zeile).join('')}</tbody></table></div>
    </section>
    <section class="card"><div class="card-head"><h2>Preisstichprobe</h2></div>
      ${d.preise.length
        ? `<div class="table-scroll"><table class="tasks"><thead><tr><th>Produkt</th><th>Bei uns</th><th>Im Shop</th><th>Vergleich</th></tr></thead>
           <tbody>${d.preise.map(preisZeile).join('')}</tbody></table></div>`
        : `<p class="small muted">Keine Stichprobe – dafür wird der Produkt-Export gebraucht.</p>`}
      <p class="small muted" style="margin:10px 0 0">Verglichen wird der Shopify-Listenpreis der ersten Variante mit dem, was die Produktseite ausliefert.</p>
    </section>`;
}
