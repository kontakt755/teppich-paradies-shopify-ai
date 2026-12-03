## 2026-12-03 · Google-Bewertungen werden automatisch beantwortet (w-461)

- **Geaendert:** Neuer Mac-Dienst `net.teppich-paradies.google-antworten` (Mo–Sa 9:10 und 15:10): liest die Google-Bewertungen über die Business Profile API, prüft ohne KI auf neue unbeantwortete und lässt Claude nur die Antwort formulieren. Feste Regeln prüfen jeden Text (Anrede, Länge, Ladennummer bei 4 Sternen oder weniger, keine Namen, Rabatte, Versprechen). 3–5 Sterne werden gepostet (3–4 vorläufig), 1–2 Sterne und Vorwürfe erscheinen als rotes To-do „Antwort prüfen“ auf „Heute“. Fehlt der API-Zugang, steht dort der Handgriff des Inhabers.
- **Getestet:** `operations/tests/google-antworten.test.mjs`, To-do- und API-Tests im Dashboard; Probelauf mit echtem Claude auf sechs ausgedachten Bewertungen (alle Texte regelkonform, Mitarbeitername weggelassen); echter Dienstlauf ohne Zugang meldet „wartet-zugang“.
- **Risiken/Annahmen:** Posten über die API ist erst nach Freischaltung durch Google und OAuth-Anmeldung geprüft. Bewertungen vor dem 04.08.2025 bleiben außen vor.
- **Naechste Stufe:** Wochenbericht Bewertungen (SEO-Strategie) aus `protokoll.jsonl`.
