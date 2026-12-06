# 001 — Hover-Bewegung im Mega-Menü an Maus koppeln, kürzen und vereinheitlichen

- **Status**: DONE
- **Commit**: b860f364
- **Severity**: HIGH
- **Category**: Easing & duration / Accessibility / Cohesion & tokens
- **Estimated scope**: 1 Datei (`assets/tp-mega-menu.css`), ca. 25 Zeilen

## Problem

Das Mega-Menü wird bei fast jedem Besuch mehrfach geöffnet. Seine Bildkarten im
oberen Teil der Datei machen es schon richtig: Bewegung nur bei echter Maus, nur
ohne Bewegungsreduzierung, mit den Theme-Tokens `--tp-dauer-3` / `--tp-kurve`
(`assets/tp-mega-menu.css:238-247`). Zwei später angehängte Karten weichen davon ab:

```css
/* assets/tp-mega-menu.css:455-473 — aktuell ("Alle Bodenleisten"-Karte) */
.tp-lnav__all--media {
  ...
  transition: box-shadow 220ms ease, border-color 220ms ease, transform 220ms ease;
}
.tp-lnav__all--media:hover,
.tp-lnav__all--media:focus-visible {
  ...
  transform: translateY(-2px);
}

/* assets/tp-mega-menu.css:480-491 — aktuell */
.tp-lnav__all-media > .tp-lnav__all-image {
  ...
  transition: transform 380ms ease;
}
.tp-lnav__all--media:hover .tp-lnav__all-image,
.tp-lnav__all--media:focus-visible .tp-lnav__all-image {
  transform: scale(1.045);
}

/* assets/tp-mega-menu.css:642-652 — aktuell (WhatsApp-Karte) */
.mega-menu__grid .mega-menu__list .tp-mm-card__icon svg {
  ...
  transition: transform 380ms ease;
}
.mega-menu__grid .mega-menu__list .tp-mm-card--media:hover .tp-mm-card__icon svg {
  transform: scale(1.06);
}
```

Folgen:

1. **Nicht an die Maus gekoppelt**: Auf dem Handy löst ein Tipp ein „falsches Hover“ aus.
   Karte und Bild springen kurz an, während die Seite schon wechselt.
2. **Zu lang und zu weich**: 380 ms mit bloßem `ease` liegt über dem Budget für UI
   (unter 300 ms). Das Menü wirkt träger als die übrigen Karten (320 ms mit Theme-Kurve).
3. **Bewegungsreduzierung lückenhaft**: Der Block `assets/tp-mega-menu.css:520-533`
   setzt `transform: none` nur für `:hover`. Bei Tastaturfokus (`:focus-visible`)
   springt die Karte weiterhin um 2 px und das Bild wächst, und zwar ohne Übergang.
   Das WhatsApp-Icon (`:642-652`) fehlt in dem Block ganz.
4. **Eigene Werte statt Tokens**: 220 ms, 380 ms, `scale(1.045)` und `scale(1.06)`
   sind von Hand gesetzt. Der Rest des Menüs nutzt `scale(1.03)` und `--tp-dauer-*`.

## Target

```css
/* .tp-lnav__all--media: nur Farbe/Schatten immer, Bewegung nur mit Maus */
.tp-lnav__all--media {
  /* übrige Eigenschaften unverändert */
  transition:
    box-shadow var(--tp-dauer-2, 200ms) var(--tp-kurve, ease),
    border-color var(--tp-dauer-2, 200ms) var(--tp-kurve, ease);
}

.tp-lnav__all--media:hover,
.tp-lnav__all--media:focus-visible {
  background: rgb(var(--color-background-rgb));
  border-color: rgb(var(--color-foreground-rgb) / 0.22);
  box-shadow: 0 10px 28px rgb(var(--color-foreground-rgb) / 0.1);
  /* kein transform mehr hier */
}

.tp-lnav__all-media > .tp-lnav__all-image {
  /* übrige Eigenschaften unverändert, transition entfällt hier */
}

.mega-menu__grid .mega-menu__list .tp-mm-card__icon svg {
  /* übrige Eigenschaften unverändert, transition entfällt hier */
}

/* Bewegung nur mit Maus und nur, wenn der Besucher sie nicht abgewaehlt hat */
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .tp-lnav__all--media {
    transition:
      box-shadow var(--tp-dauer-2, 200ms) var(--tp-kurve, ease),
      border-color var(--tp-dauer-2, 200ms) var(--tp-kurve, ease),
      transform var(--tp-dauer-2, 200ms) var(--tp-kurve, ease);
  }

  .tp-lnav__all--media:hover {
    transform: translateY(-2px);
  }

  .tp-lnav__all-media > .tp-lnav__all-image,
  .mega-menu__grid .mega-menu__list .tp-mm-card__icon svg {
    transition: transform var(--tp-dauer-3, 320ms) var(--tp-kurve, ease);
  }

  .tp-lnav__all--media:hover .tp-lnav__all-image,
  .mega-menu__grid .mega-menu__list .tp-mm-card--media:hover .tp-mm-card__icon svg {
    transform: scale(1.03);
  }
}
```

Werte: `--tp-dauer-2` = 200 ms, `--tp-dauer-3` = 320 ms, `--tp-kurve` =
`cubic-bezier(0.2, 0.7, 0.2, 1)` (alle aus `snippets/tp-gestaltung.liquid:65-68`, nicht neu anlegen).
Der Tastaturfokus (`:focus-visible`) behält Rahmen und Schatten, bekommt aber keine Bewegung mehr.

## Repo conventions to follow

- Tokens `--tp-dauer-1/2/3` und `--tp-kurve` stehen in `snippets/tp-gestaltung.liquid:65-68`; immer mit Fallback schreiben, wie im Bestand.
- Vorbild in derselben Datei: `assets/tp-mega-menu.css:238-247` (Kommentar, Media-Query, `scale(1.03)`).
- Zweites Vorbild: `snippets/tp-kartenraster.liquid:257-267`.
- CSS-Kommentare auf Deutsch, ohne Umlaute.

## Steps

1. `assets/tp-mega-menu.css:462`: `transition` von `.tp-lnav__all--media` durch die zweizeilige Fassung ohne `transform` aus „Target“ ersetzen.
2. `assets/tp-mega-menu.css:470`: Zeile `transform: translateY(-2px);` aus `.tp-lnav__all--media:hover, …:focus-visible` löschen.
3. `assets/tp-mega-menu.css:485`: `transition: transform 380ms ease;` bei `.tp-lnav__all-image` löschen.
4. `assets/tp-mega-menu.css:488-491`: die Hover-Regel mit `scale(1.045)` löschen.
5. `assets/tp-mega-menu.css:647`: `transition: transform 380ms ease;` beim Icon-SVG löschen.
6. `assets/tp-mega-menu.css:650-652`: die Hover-Regel mit `scale(1.06)` löschen.
7. Am Dateiende den kompletten `@media (hover: hover) and (prefers-reduced-motion: no-preference)`-Block aus „Target“ samt Kommentarzeile einfügen.
8. `assets/tp-mega-menu.css:520-533`: Im Reduced-Motion-Block die beiden Regeln mit `transform: none` (`:526-532`) löschen, denn Bewegung entsteht jetzt nur noch innerhalb von `no-preference`. Die Regel `transition: none` (`:521-524`) bleibt.

## Boundaries

- Nur `assets/tp-mega-menu.css`. Kein Markup, keine Liquid-Dateien, nicht `assets/base.css` (Horizon-Kern).
- Nicht die Hauptmenü-Struktur ändern (dafür gibt es `scripts/menue-umbau.mjs`; hier nicht nötig).
- Keine neuen Tokens anlegen.
- Weichen Zeilen oder Code vom Commit `b860f364` ab: STOPP und melden, nicht improvisieren.

## Verification

- **Mechanisch**: `npm run -s schrift:guard` grün; `shopify theme check --path . --fail-level error` ohne neue Fehler (das bekannte `AppBlockValidTags` ignorieren).
- **Gefühlsprobe** (Vorschau-Theme, Desktop):
  - Menü „Bodenleisten“ öffnen, über „Alle Bodenleisten“ fahren: Die Karte hebt sich um 2 px, das Bild wächst sichtbar ruhiger als vorher (1,03). Beides endet zusammen mit den übrigen Menükarten, nichts „schwimmt nach“.
  - Menü „Kontakt“ öffnen, über die WhatsApp-Karte fahren: Das Icon wächst gleich stark wie die Fotos der Nachbarkarten.
  - DevTools, Animations-Panel auf 10 %: Die Bewegung startet sofort schnell und läuft weich aus, ohne trägen Anlauf.
  - DevTools, Rendering, `prefers-reduced-motion: reduce`: Keine Bewegung, aber Rahmen und Schatten wechseln weiterhin.
  - Tab-Taste auf „Alle Bodenleisten“: Rahmen und Schatten erscheinen, die Karte bewegt sich nicht.
- **Gefühlsprobe** (Handy, echtes Gerät oder Mobil-Emulation mit Touch): Auf „Alle Bodenleisten“ tippen. Vor dem Seitenwechsel springt nichts an.
- **Fertig, wenn**: `grep -nE "380ms|scale\(1\.0(45|6)\)" assets/tp-mega-menu.css` keinen Treffer liefert, `translateY(-2px)` nur noch innerhalb des neuen Media-Blocks steht und alle Gefühlsproben passen.
