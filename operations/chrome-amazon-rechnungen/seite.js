/*
 * Knopf auf der Bestellseite von amazon.de. Laeuft nur auf Klick des Menschen, nur fuer die
 * gerade angezeigten Bestellungen, eine Anfrage nach der anderen. Kein Login, keine Daten nach aussen.
 */
(function () {
  const R = globalThis.TpAmazonRechnungen;
  if (!R || document.getElementById('tp-amazon-rechnungen')) return;

  const kasten = document.createElement('div');
  kasten.id = 'tp-amazon-rechnungen';
  kasten.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99999;background:#fff;border:1px solid #888;border-radius:8px;padding:10px 12px;font:14px/1.4 sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.2);max-width:320px';
  const knopf = document.createElement('button');
  knopf.textContent = 'Rechnungen dieser Seite laden';
  knopf.style.cssText = 'padding:6px 10px;cursor:pointer';
  const info = document.createElement('div');
  info.style.cssText = 'margin-top:6px;white-space:pre-line';
  kasten.append(knopf, info);
  document.body.append(kasten);

  const pause = ms => new Promise(r => setTimeout(r, ms));

  knopf.addEventListener('click', async () => {
    knopf.disabled = true;
    const werte = [...document.querySelectorAll('[data-a-popover], a[href*="invoice"]')]
      .map(e => e.getAttribute('data-a-popover') || e.getAttribute('href'));
    const popover = R.popoverAdressen(werte);
    const nummern = R.bestellnummern(document.body.innerText);
    for (const nr of popover.keys()) if (!nummern.includes(nr)) nummern.push(nr);
    let geladen = 0;
    let schonDa = 0;
    const ohne = [];
    for (const [i, nr] of nummern.entries()) {
      info.textContent = `Bestellung ${i + 1} von ${nummern.length} …`;
      try {
        const adresse = R.absolut(popover.get(nr) || R.ersatzAdresse(nr));
        const antwort = await fetch(adresse, { credentials: 'include' });
        const links = antwort.ok ? R.pdfLinks(await antwort.text()).map(h => R.absolut(h)).filter(Boolean) : [];
        if (!links.length) { ohne.push(nr); continue; }
        for (const [n, url] of links.entries()) {
          const r = await chrome.runtime.sendMessage({ art: 'laden', url, datei: R.dateiname(nr, n) });
          if (r?.schonDa) schonDa += 1; else if (r?.ok) geladen += 1; else ohne.push(`${nr} (${r?.fehler || 'Fehler'})`);
        }
      } catch (e) {
        ohne.push(`${nr} (${e.message})`);
      }
      await pause(800);
    }
    info.textContent = `Fertig: ${geladen} geladen, ${schonDa} schon früher geladen.`
      + (ohne.length ? `\nOhne Rechnung (beim Verkäufer anfordern):\n${ohne.join('\n')}` : '')
      + '\nNächste Seite öffnen und erneut klicken.';
    knopf.disabled = false;
  });
})();
