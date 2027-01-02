// Entwurf zu Issue #357: Die Kasse lehnt Teppich nach Mass ab, dem die Massangabe fehlt.
// Fail open: nur eine Zeile mit Tag teppich-nach-mass, ohne "Maße"/"_Maße" und ohne
// Dienstzeile ("Zu Teppich") wird gemeldet; alles Unklare bleibt bestellbar.
// Nicht geprueft wird die Menge gegen das Mass (Rechenkern liegt im Theme-JS).
export const MELDUNG = 'Dieser Teppich nach Maß hat keine Maßangabe. Bitte auf der Produktseite Breite und Länge eingeben und erneut in den Warenkorb legen.';

const hatWert = (a) => Boolean(a && String(a.value || '').trim());

export function pruefen(input) {
  const errors = [];
  for (const z of input?.cart?.lines || []) {
    if (z.merchandise?.__typename !== 'ProductVariant' || !z.merchandise.product?.istMass) continue;
    if (hatWert(z.masse) || hatWert(z.masseFest) || hatWert(z.zuTeppich) || hatWert(z.gruppe)) continue;
    errors.push({ message: MELDUNG, target: '$.cart' });
  }
  return { operations: errors.length ? [{ validationAdd: { errors: errors.slice(0, 1) } }] : [] };
}
