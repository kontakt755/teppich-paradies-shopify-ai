/**
 * Google-Herkunft eines Besuchs (Werkbank w-502) - reine Funktion.
 * Regel und Beleg: docs/google/utm-regeln.md.
 *
 * Bezahlt entscheidet `gad_campaignid` in der Einstiegs-Adresse, nicht
 * `utm_campaign`: Der Feedlink der Google-App traegt auch bei Anzeigenklicks
 * `sag_organic`.
 */

/** Parameter einer vollstaendigen Adresse; leer, wenn keine oder unlesbar. */
function parameter(adresse) {
  try {
    return new URL(adresse).searchParams;
  } catch {
    return new URLSearchParams();
  }
}

/**
 * @param {{adresse?: string, utmCampaign?: string}} besuch  Einstiegs-Adresse
 *   (ShopifyQL `landing_page_url`) und, falls vorhanden, die UTM-Kampagne.
 * @param {string[]} eigeneKampagnen  alle Kampagnen-IDs des eigenen Ads-Kontos
 * @returns {'anzeige'|'anzeige-fremdes-konto'|'gratis-eintrag'|'unklar'|'sonstige'}
 */
export function googleHerkunft({ adresse, utmCampaign } = {}, eigeneKampagnen = []) {
  const eigene = new Set(eigeneKampagnen.map(String));
  if (!eigene.size) throw new Error('Liste der eigenen Kampagnen-IDs fehlt');
  const p = parameter(adresse);

  const klick = p.get('gad_campaignid');
  if (klick) return eigene.has(klick) ? 'anzeige' : 'anzeige-fremdes-konto';

  // Bei doppelten Werten gilt wie in Shopify der letzte.
  const inAdresse = p.getAll('utm_campaign').at(-1);
  const kampagne = inAdresse ?? utmCampaign;
  if (eigene.has(kampagne)) return 'anzeige';
  if (kampagne !== 'sag_organic') return 'sonstige';
  // Ohne die volle Adresse (Admin-API) ist nicht zu sehen, ob ein Anzeigenklick dahintersteht.
  return inAdresse ? 'gratis-eintrag' : 'unklar';
}
