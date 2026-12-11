## 2026-12-11 · Belege-Eingang: Rechnungen aus einem Dropbox-Ordner ins Archiv

- **Geaendert:** Rechnungen ohne Mail (Amazon und andere Portal-Downloads) legt ein Mensch von
  irgendeinem Rechner in `Dropbox/Buchhaltung/Belege-Eingang`. Der neue Dienst
  `net.teppich-paradies.belege-eingang` (halbstuendlich, mit Erfolgsmeldung) legt sie wie `belege:hand`
  im Monat des Rechnungsdatums ab, verschiebt sie nach `abgelegt/JJJJ-MM/` und gleicht danach mit dem
  neuesten Bank-Export ab. Anbieter: Unterordner-Name oder erkannt (Amazon). Unbekanntes bleibt liegen.
  Von Hand: `npm run -s belege:eingang [-- --probe]`. Kein Zugriff auf Amazon, keine Mails.
- **Getestet:** `operations/tests/belege-eingang.test.mjs` (Ablage, Verschieben, Abgleich mit neuestem
  Export, Unterordner, liegenbleibende Dateien, Probe, Doppelte), `dienst-status.test.mjs` fuer die
  Vorlage, `npm run -s pruefen`.
- **Risiken:** Der Dropbox-Ordner muss „Offline verfuegbar“ sein, sonst kann launchd ihn nicht lesen.
  Wer die Amazon-Rechnungen monatlich herunterlaedt, ist noch offen.
- **Nächste Stufe:** Weitere Anbieter in `BEKANNTE_ANBIETER` aufnehmen, sobald sie regelmäßig über den Eingang kommen.
