/*
  Aufklappzeilen der Produktseite (snippets/tp-klappzeile-kopf.liquid): Nach dem
  Antippen einer Moeglichkeit klappt die Zeile zu, der Fokus geht auf ihren Kopf.
  Pfeiltasten waehlen nur aus und lassen die Zeile offen, Enter schliesst sie.
  Die Auswahl selbst (Radio-Feld, Preis, Warenkorb) kennt dieses Skript nicht.
*/
(() => {
  if (window.tpKlappzeile) return;
  window.tpKlappzeile = true;

  function schliessen(zeile) {
    const kopf = zeile.querySelector('summary');
    zeile.open = false;
    kopf?.focus({ preventScroll: true });
    // Lange Auswahl: der Kopf kann ueber dem Bildrand liegen.
    if (kopf && kopf.getBoundingClientRect().top < 0) kopf.scrollIntoView({ block: 'center' });
  }

  document.addEventListener('click', (e) => {
    const ziel = e.target;
    // Ein Tipp auf die Karte trifft das Label; das Radio-Feld selbst klickt nur die Tastatur
    // oder der Browser als Folge des Labels.
    if (!(ziel instanceof Element) || ziel.matches('input')) return;
    const zeile = ziel.closest('label')?.closest('[data-tp-klappzeile]');
    if (zeile) setTimeout(() => schliessen(zeile), 120);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement) || e.target.type !== 'radio') return;
    const zeile = e.target.closest('[data-tp-klappzeile]');
    if (!zeile) return;
    e.preventDefault();
    schliessen(zeile);
  });
})();
