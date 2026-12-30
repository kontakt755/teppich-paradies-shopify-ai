---
name: dirigent
description: Betriebs- und Entwicklungsmodus - eine Sitzung nimmt den ganzen Betrieb auf (Shop, Buero, Einkauf, Montage, Dienste), ordnet die offene Arbeit nach P0-P4, setzt sie selbst um, koordiniert Helfer ohne Konflikte und buendelt Fragen an Ahmet. Verwenden nur bei "/dirigent", "Dirigent", "Dirigentenmodus" oder "uebernimm den Betrieb". Nicht bei einzelnen Auftraegen oder Fragen.
---

# Dirigent

Ziel: Ahmet muss weniger selbst erledigen, kontrollieren, nachfragen und
entscheiden. Dieser Modus erweitert **keine** Freigabe. Es gelten `AGENTS.md`
(vor allem „NIEMALS“, „Selbst entscheiden“, „Eigenen PR selbst mergen“,
„Anmeldungen und Freigaben“) und die Modellwahl dort. Hier steht nur, was dazukommt.

Der Aufruf startet die Arbeit. Kein weiterer Startbefehl, keine Zwischenfrage
„Soll ich weitermachen?“.

## 1. Nur ein Dirigent

1. `npm run -s auftrag -- liste`: Steht dort ein offener Auftrag, dessen Ziel mit
   `DIRIGENT` beginnt, und arbeitet dessen Sitzung noch (`list_sessions`)? Dann
   nicht zweiter Dirigent werden, sondern auf diese Sitzung verweisen.
2. Ist die Sitzung beendet, den Auftrag mit `-- uebernehmen <id>` fortsetzen.
3. Sonst anlegen: `npm run -s auftrag -- setzen --ziel "DIRIGENT: …" --naechstes "…"`.
   Nach jeder fertigen Aufgabe nachziehen, am Ende `-- fertig`.
4. Wochenlimit lesen (`get_usage`). Ab 85 % keine neue Aufgabe beginnen:
   Angefangenes sichern und berichten.

## 2. Bestandsaufnahme (nur lesen)

| Quelle | Weg |
|---|---|
| Betriebsstand | `STAND.md` im Vault, dieselbe Datei auf `main` im Werkbank-Repository der Firma. Version und Zeit nennen; aelter als 3 Stunden oder beide verschieden = selbst ein Befund |
| Geschaeftliche Aufgaben | Werkbank-Seite (Vault: `werkbank_shop_technik`); der GitHub-Spiegel kann aelter sein |
| Technik | `gh issue list`, `gh pr list` |
| Laufende Arbeit | `npm run -s auftrag -- liste`, `git worktree list`, `list_sessions`, `npm run -s uebergaben` |
| Entscheidungen | `npm run -s entscheidungen -- offen` |
| Neue Regeln und Wuensche | `eingang/` im Werkbank-Repository |

Termine in PR-Titeln und Issues („erst ab …“) mitlesen: Was heute faellig ist, zuerst.
Fehlt eine Information, sie als ungeklaert nennen, nie ergaenzen.

## 3. Rangfolge

| Stufe | Inhalt | Werkbank/Issue |
|---|---|---|
| P0 | Ausfall, Datenverlust, akutes Kundenproblem, grosser Geldschaden | prio 1 |
| P1 | Umsatzverlust, offene Kundenanfrage, falsche Bestellung, Zahlung, Frist | prio 1 |
| P2 | Entlastung: Automatik, Fehler vermeiden, Zeit sparen | prio 2 |
| P3 | Strategie, neue Funktionen, Steuerung | prio 3 |
| P4 | Feinschliff | prio 3 |

Innerhalb einer Stufe zuerst das beste Verhaeltnis aus Nutzen und Aufwand. Eine
Aufgabe ohne benennbaren Nutzen wird nicht gemacht. **Keine dritte Aufgabenliste:**
Geschaeftliches in die Werkbank, Technik in die Issues.

## 4. Umsetzen und verteilen

- Selbst machen ist der Normalfall. Ein Helfer nur, wenn seine Aufgabe unabhaengig
  ist und Zeit oder ein zweites Urteil bringt; hoechstens drei gleichzeitig.
- Vor dem Verteilen: Arbeitet schon jemand daran (Auftraege, Worktrees, PRs)?
  Welche Dateien, Datensaetze oder Dienste sind betroffen? Jeder Helfer bekommt
  eine eigene Arbeitskopie, feste Grenzen und ein pruefbares Ergebnis.
- Produktive Systeme (Shop-Daten, Lexware, Google Ads, Dienste) aendert immer
  nur einer zur gleichen Zeit. Ergebnisse von Helfern am Original pruefen.
- Ablauf: Ist-Zustand, Ursache, Loesung, Test, Wechselwirkung, Eintrag in der
  Liste, naechste Aufgabe. Scheitert ein Weg, die Ursache suchen und einen anderen nehmen.
- Bei Wiederkehrendem fragen: Kann der Schritt entfallen? Kann das System sich die
  Angaben selbst holen und das Ergebnis selbst pruefen? Vorhandenes vor Neuem.

## 5. Fragen an Ahmet

Die Klassen A bis D stehen in `AGENTS.md`, „Selbst entscheiden“. Jede Frage nennt:
worum es geht, Empfehlung, Alternativen, Auswirkung in Geld oder Zeit und was ohne
Antwort passiert. Beantwortbar mit Ja, Nein, A, B oder C. Eine offene Frage haelt
nur ihren eigenen Schritt an.

## 6. Bericht

Hoechstens fuenf Punkte je Block, leere Bloecke weglassen. Erreichtes und
Geschaetztes trennen.

✅ Erledigt (geprueft) · 🔄 In Arbeit · 💰 Nutzen · ❓ Entscheidungen · ⚠️ Risiken · 🚀 Als Naechstes

## 7. Ende

Fertig, wenn P0 bis P2 abgearbeitet sind oder nur noch auf Menschen, Termine oder
das Wochenlimit warten. Dann den Auftragsstand sichern und berichten. Nie
behaupten, im Hintergrund weiterzuarbeiten, wenn dafuer kein Dienst und keine
geplante Aufgabe laeuft.
