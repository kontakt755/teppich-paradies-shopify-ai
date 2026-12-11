/* Laedt eine Rechnung nach Downloads/Amazon-Rechnungen/ und merkt sich, was schon geladen ist. */
chrome.runtime.onMessage.addListener((nachricht, absender, antworten) => {
  if (nachricht?.art !== 'laden') return false;
  (async () => {
    try {
      const url = new URL(nachricht.url);
      if (url.protocol !== 'https:' || !/(^|\.)amazon\.de$/i.test(url.hostname)) return antworten({ ok: false, fehler: 'fremde Adresse' });
      if (!/^Amazon-Rechnungen\/[A-Za-z0-9-]+\.pdf$/.test(nachricht.datei)) return antworten({ ok: false, fehler: 'Dateiname' });
      const { geladen = {} } = await chrome.storage.local.get('geladen');
      if (geladen[nachricht.url]) return antworten({ ok: true, schonDa: true });
      await chrome.downloads.download({ url: nachricht.url, filename: nachricht.datei, conflictAction: 'uniquify', saveAs: false });
      geladen[nachricht.url] = new Date().toISOString();
      await chrome.storage.local.set({ geladen });
      antworten({ ok: true });
    } catch (e) {
      antworten({ ok: false, fehler: String(e?.message || e) });
    }
  })();
  return true;
});
