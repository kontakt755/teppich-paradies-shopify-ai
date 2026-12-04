/*
  Farbwechsel auf der Meterware-Seite: Der Kasten "Auch als Teppich nach Mass"
  (blocks/tp-nachmass-hinweis) zeigt Bild und Link der gewaehlten Farbe. Beides
  kommt immer aus der Serverausgabe, hier wird nichts gerechnet.
  - variant:update (Horizons Variantenwaehler) bringt das HTML schon mit.
  - tp:farbe-wechsel (blocks/color-swatch-picker) bringt nur die Variante: dann
    die Section fuer diese Farbe laden. Die Adresse bleibt erhalten, sonst kaeme
    die Section in einer Theme-Vorschau aus dem Live-Theme. Eine veraltete
    Antwort wird verworfen.
*/
if (!window.__tpNachmassHinweis) {
  window.__tpNachmassHinweis = true;

  const uebernehmen = (html) => {
    const alt = document.querySelector('[data-tp-nachmass-hinweis]');
    if (!alt) return;
    // Nur der Kasten desselben Produkts: Schnellkauf-Fenster melden fremde Seiten.
    const neu = html.querySelector(`[data-tp-nachmass-hinweis="${alt.dataset.tpNachmassHinweis}"]`);
    if (neu) alt.replaceWith(neu);
  };

  document.addEventListener('variant:update', (e) => {
    const html = e.detail?.data?.html;
    if (html) uebernehmen(html);
  });

  let zuletzt = '';
  document.addEventListener('tp:farbe-wechsel', async (e) => {
    const variante = String(e.detail?.variantId || '');
    const section = document.querySelector('[data-tp-nachmass-hinweis]')?.closest('.shopify-section');
    if (!variante || !section?.id.startsWith('shopify-section-')) return;
    zuletzt = variante;
    const url = new URL(window.location.href);
    url.searchParams.set('variant', variante);
    url.searchParams.set('section_id', section.id.slice('shopify-section-'.length));
    try {
      const antwort = await fetch(url);
      if (!antwort.ok || zuletzt !== variante) return;
      const text = await antwort.text();
      if (zuletzt !== variante) return;
      uebernehmen(new DOMParser().parseFromString(text, 'text/html'));
    } catch (fehler) {
      console.warn('[tp-nachmass-hinweis] Kasten nicht aktualisiert', fehler);
    }
  });
}
