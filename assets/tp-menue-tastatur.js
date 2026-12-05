/*
  TP Hauptmenue per Tastatur (Designrichtung "Ruhiger Fachhandel nach Mass").

  Bisher oeffnete schon der blosse Fokus das Mega-Menue (on:focus="/activate" in
  blocks/_header-menu.liquid): Wer mit Tab durch den Kopf lief, bekam bei jedem
  Hauptpunkt ein grosses Fenster ueber die Seite. Jetzt laeuft Tab ruhig durch
  die Hauptpunkte; das Untermenue oeffnet mit Maus, mit Pfeil nach unten auf dem
  Hauptpunkt oder (beim "Mehr"-Knopf) mit Enter und Leertaste. Enter auf einem
  Hauptpunkt folgt weiter dem Link zur Kategorie. Danach fuehrt Tab in die
  Unterpunkte, Esc schliesst (assets/header-menu.js).

  Die Oeffnung selbst macht unveraendert die Methode activate() des Elements
  header-menu; hier wird sie nur von der Tastatur aus angestossen.
*/
document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const ziel = event.target;
  if (!(ziel instanceof Element)) return;

  const link = ziel.closest('.menu-list__link');
  if (!link) return;
  const punkt = link.closest('.menu-list__list-item');
  const menue = link.closest('header-menu');
  if (!punkt || !menue || typeof menue.activate !== 'function') return;

  const istMehr = punkt.matches('[slot="more"]');
  const hatUntermenue = istMehr || link.hasAttribute('aria-haspopup');
  if (!hatUntermenue) return;

  const oeffnet = event.key === 'ArrowDown' || (istMehr && (event.key === 'Enter' || event.key === ' '));
  if (!oeffnet) return;

  event.preventDefault();
  menue.activate({ type: 'keydown', target: punkt });
});
