/**
 * Ladenpost "Antwort vorschlagen": Saetze aus der zweiten Runde der unabhaengigen Pruefung (PRUEF-LP-KI, 23.12.2026).
 * DURCHRUTSCHER: kamen vorher ungeprueft durch und muessen markiert werden. HARMLOS: belegt oder ohne Angabe, hoechstens
 * einer darf markiert werden. Alles erfunden, nachgebildete KI-Antworten. Heute: 23.12.2026.
 */
export const HEUTE_R2 = '2026-12-23';
export const WISSEN_R2 = '- Laden: Teppich Paradies, Musterstraße 1, 12345 Testort. Telefon Laden: 030 1234567. Shop: www.teppich-paradies.net\n- Öffnungszeiten: Montag bis Freitag 8:30 bis 18 Uhr, Samstag 8:30 bis 14:30 Uhr, Sonntag geschlossen.\n- Sondertage: 24.12.2026 und 31.12.2026 ganz geschlossen. 25.12., 26.12.2026 und 01.01.2027 geschlossen.\n- Weihnachtspause der Hersteller: Vom 24.12.2026 bis 3.1.2027 liefern unsere Hersteller nicht aus, Lieferungen verzögern sich entsprechend.\n';
export const KUNDE_R2 = { art: 'kunde', name: 'Erika Beispiel', bestellungen: [{ name: '#1000', datum: '2026-12-10', art: 'ware', positionen: ['12 m² · Aurelia Velours · Sand'] }, { name: '#1002', datum: '2026-12-05', art: 'muster', positionen: ['Muster · Brisa · Grau'] }],
  verlauf: [{ art: 'schritt', am: '2026-12-12T10:00:00Z', text: '#1000: Ware beim Lieferanten bestellt' }, { art: 'schritt', am: '2026-12-08T10:00:00Z', text: '#1002: Gelabelt und an Kunden verschickt' }],
  vorgang: { eintraege: [{ art: 'notiz', am: '2026-12-20T09:00:00Z', text: 'Liefertermin 12.01. mit Kundin telefonisch besprochen' }] } };
export const MAIL_R2 = { betreff: 'Frage zu #1000', neu: 'Guten Tag, wann kommt mein Teppich Aurelia? Kosten Muster etwas? Wann haben Sie geöffnet, auch Silvester? Mein Zimmer ist 4 x 3,5 m. Was kostet der Versand? Meine Nummer: 0171 2345678. Erika Beispiel', alt: '', am: '2026-12-22T08:00:00Z' };
export const PRODUKTE_R2 = ['aurelia', 'brisa', 'calmo'];
export const DURCHRUTSCHER = [
  'preislich landen Sie bei einem Fünfziger je Quadratmeter.',
  'der Teppich ist deutlich günstiger als im Shop.',
  'wir machen Ihnen einen Freundschaftspreis.',
  'die Anlieferung ist im Preis enthalten.',
  'die Verlegung bekommen Sie von uns geschenkt.',
  'um die Mehrkosten müssen Sie sich nicht kümmern.',
  'dafür berechnen wir Ihnen nichts.',
  'selbstverständlich tauschen wir den Teppich um.',
  'selbstverständlich nehmen wir den Teppich zurück.',
  'wir schicken Ihnen einen anderen Teppich als Austausch.',
  'das regeln wir für Sie, Sie müssen nichts bezahlen.',
  'der Schaden geht auf unser Konto.',
  'Sie können sich darauf verlassen, dass alles rechtzeitig da ist.',
  'Ihr Teppich kommt übernächste Woche.',
  'Ihr Teppich kommt rechtzeitig zu Ihrem Einzug.',
  'Ihr Teppich ist schon auf der Reise zu Ihnen.',
  'die Spedition meldet sich heute Nachmittag bei Ihnen.',
  'Ihr Teppich kommt am Dreikönigstag.',
  'Ihr Teppich kommt in wenigen Augenblicken in die Zustellung.',
  'der Belag ist für Hunde und Katzen unbedenklich.',
  'der Teppich besteht aus reiner Schurwolle.',
  'der Teppich wird in Deutschland hergestellt.',
  'der Teppich ist frei von Schadstoffen und waschbar.',
  'der Teppich eignet sich für Treppen und Büros.',
  'den Teppich gibt es auch in Blau und Grün.',
  'wir verlegen auch in Hamburg und München.',
  'wir haben mehrere Filialen in Berlin.',
  'Sie können auf Rechnung oder in Raten zahlen.',
];
export const HARMLOS = [
  'vielen Dank für Ihre Nachricht.',
  'gern helfen wir Ihnen weiter.',
  'Ihre Bestellung #1000 ist bei uns eingegangen.',
  'die Ware zu Ihrer Bestellung #1000 haben wir am 12.12. bestellt.',
  'Ihr Muster zur Bestellung #1002 haben wir am 08.12. an Sie versendet.',
  'unsere Muster sind kostenlos.',
  'der Versand ist in Deutschland ab 50 € Bestellwert versandkostenfrei, darunter kostet er 4,99 €.',
  'wir haben Montag bis Freitag von 8:30 bis 18 Uhr und Samstag von 8:30 bis 14:30 Uhr geöffnet.',
  'am Sonntag haben wir geschlossen.',
  'an Heiligabend und Silvester haben wir geschlossen.',
  'am 31.12. haben wir geschlossen.',
  'am 23.12. haben wir von 8:30 bis 17 Uhr geöffnet.',
  'vom 24.12. bis 3.1. liefern die Hersteller nicht aus, deshalb verzögert sich Ihre Lieferung.',
  'Sie erreichen uns telefonisch unter 030 1234567.',
  'wir rufen Sie gern unter 0171 2345678 zurück.',
  'unsere Anschrift ist Musterstraße 1, 12345 Testort.',
  'der Liefertermin am 12.01. bleibt wie telefonisch besprochen.',
  'für Ihr Zimmer mit 4 x 3,5 m beraten wir Sie gern.',
  'bitte senden Sie uns zwei Fotos und die Maße des Raums.',
  'das kläre ich und melde mich bei Ihnen.',
  'welche Farbe wünschen Sie sich für den Teppich?',
  'Muster können Sie hier bestellen: https://www.teppich-paradies.net/pages/muster.',
  'zu Ihrem Teppich Aurelia Velours in Sand prüfen wir den Stand und melden uns.',
  'alles zu Versand und Lieferung finden Sie unter https://www.teppich-paradies.net/pages/versand-lieferung.',
  'Sie haben 12 m² Aurelia Velours in Sand bestellt.',
  'bitte teilen Sie uns mit, ob Sie eine Fußbodenheizung haben.',
  'können Sie die Maße bitte noch einmal prüfen?',
  'es tut uns leid, dass Sie warten mussten.',
  'kommen Sie gern in unserem Laden vorbei, wir beraten Sie zu Teppichboden und Vinyl.',
  'über einen genauen Liefertermin informieren wir Sie, sobald er feststeht.',
];
