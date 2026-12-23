/*
 * Reine Logik der Erweiterung (ohne Browser-APIs), damit sie in Node getestet werden kann.
 * Wird im Browser als klassisches Skript geladen und haengt sich an globalThis.TpAmazonRechnungen.
 */
(function (wurzel) {
  // Bestellnummern: 302-1234567-1234567 (Ware), D01-1234567-1234567 (digital).
  const BESTELLNUMMER = /\b(?:\d{3}|D\d{2})-\d{7}-\d{7}\b/g;

  function bestellnummern(text) {
    return [...new Set(String(text || '').match(BESTELLNUMMER) || [])];
  }

  /** Popover-Adressen der Knoepfe „Rechnung“ aus data-a-popover oder href, je Bestellnummer. */
  function popoverAdressen(attributwerte) {
    const je = new Map();
    for (const wert of attributwerte) {
      const roh = String(wert || '');
      let url = null;
      try { url = JSON.parse(roh).url || null; } catch { url = roh; }
      if (!url || !/invoice/i.test(url)) continue;
      const nr = (url.match(/orderI[dD]=((?:\d{3}|D\d{2})-\d{7}-\d{7})/) || [])[1];
      if (nr && !je.has(nr)) je.set(nr, url.replace(/&amp;/g, '&'));
    }
    return je;
  }

  /** Ersatzadresse, wenn die Seite keine Popover-Adresse nennt. */
  function ersatzAdresse(nr) {
    return `/your-orders/invoice/popover?orderId=${encodeURIComponent(nr)}`;
  }

  /** PDF-Links im Popover-HTML: Rechnungen und Gutschriften, nicht die Bestelluebersicht. */
  function pdfLinks(html) {
    const links = [];
    const re = /href\s*=\s*["']([^"']+)["']/gi;
    let m;
    while ((m = re.exec(String(html || '')))) {
      const href = m[1].replace(/&amp;/g, '&');
      if (/\/documents\/download\/|invoice\.pdf|\.pdf(?:$|[?#])/i.test(href) && !/print\.html|summary/i.test(href)) links.push(href);
    }
    return [...new Set(links)];
  }

  /** Dateiname unter Downloads/: Amazon-Rechnungen/<Bestellnummer>-<n>.pdf */
  function dateiname(nr, index) {
    return `Amazon-Rechnungen/${nr.replace(/[^A-Za-z0-9-]/g, '')}-${index + 1}.pdf`;
  }

  /** Absolute Adresse auf amazon.de; fremde Hosts werden verworfen. */
  function absolut(href, basis = 'https://www.amazon.de/') {
    try {
      const u = new URL(href, basis);
      return /(^|\.)amazon\.de$/i.test(u.hostname) && u.protocol === 'https:' ? u.href : null;
    } catch { return null; }
  }

  const api = { bestellnummern, popoverAdressen, ersatzAdresse, pdfLinks, dateiname, absolut };
  if (typeof module === 'object' && module.exports) module.exports = api;
  wurzel.TpAmazonRechnungen = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
