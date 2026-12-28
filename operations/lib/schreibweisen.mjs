/**
 * Schreibweisen einer Suchanfrage auf einen gemeinsamen Schluessel bringen ("teppiche nach mass" und
 * "teppich nach maß" sind ein Thema). Regeln 1:1 aus der Auswertung zum SEO-Masterplan 12/2026
 * (schreibweisen.py); sie laufen der Reihe nach, jede sieht das Ergebnis der vorigen.
 */
const ERSATZ = [
  [/[-–\/,.!?]/, ' '], [/\bmass\b/, 'maß'], [/massanfertigung/, 'maßanfertigung'], [/\bauslegewaren?\b|\bauslegwaren\b/, 'auslegware'],
  [/teppichböden|teppischboden/, 'teppichboden'], [/vinylböden|vinylbode\b/, 'vinylboden'], [/\bböden\b/, 'boden'],
  [/\bsisal teppich\b/, 'sisalteppich'], [/\bteppich läufer\b/, 'teppichläufer'], [/\btreppenteppich\b/, 'teppich treppe'],
  [/teppichl[aä]den\b/, 'teppichladen'], [/teppichgeschäfte?(?= berlin)/, 'teppichladen'],
  [/ketteln von teppichen|teppich kettelung/, 'teppich ketteln'], [/linolium/, 'linoleum'], [/\blinoleumb[oö]den\b/, 'linoleum boden'],
  [/\bgroße[rnsm]?\b/, 'groß'], [/\borganische[rnsm]?( form)?\b/, 'organisch'], [/\bteppich ?reste?\b/, 'teppichrest'],
  [/teppichgeschäfte\b/, 'teppichgeschäft'], [/\bteppichläufer\b/, 'läufer'], [/fu(ß|ss)leisten?\b/, 'fußleiste'],
  [/\bteppichleisten\b/, 'teppichleiste'], [/treppe renovieren|treppenrenovierung/, 'treppenrenovierung'], [/\bp v c\b/, 'pvc'],
  [/\bteppich aus sisal\b/, 'sisalteppich'], [/bodenbeläge\b/, 'bodenbelag'], [/\bschlingen(teppich|boden)/, 'schlinge$1'], [/matten\b/, 'matte'],
  [/\bteppiche\b|\bteppichen\b/, 'teppich'], [/maßteppiche\b/, 'maßteppich'], [/sisalteppiche\b/, 'sisalteppich'], [/kokosteppiche\b/, 'kokosteppich'],
  [/wollteppiche\b/, 'wollteppich'], [/\bclick\b/, 'klick'], [/\bklickvinyl\b/, 'klick vinyl'], [/klickvinylboden/, 'klick vinylboden'],
  [/\bvelour\b/, 'velours'], [/velourteppich/, 'veloursteppich'], [/\bnadelvliess?\b/, 'nadelvlies'], [/nadelflies/, 'nadelvlies'],
  [/\bfischgräte?n?\b/, 'fischgrät'], [/\bwaschbare[rn]?\b/, 'waschbar'], [/\brunde[rn]?\b/, 'rund'], [/\bgünstige[rn]?\b/, 'günstig'],
  [/\bgraue[rsn]?\b/, 'grau'], [/\bgrüne[rsn]?\b/, 'grün'], [/\bblaue[rsn]?\b/, 'blau'], [/\bbeige[rsn]\b/, 'beige'], [/\bbraune[rsn]?\b/, 'braun'],
  [/\bselbstklebende[rsn]?\b|\bselbstklebe\b/, 'selbstklebend'], [/\bhochwertige[rsn]?\b/, 'hochwertig'],
  [/\bstrapazierfähige[rsn]?\b/, 'strapazierfähig'], [/\bteppich fliesen\b/, 'teppichfliesen'], [/teppichfliese\b/, 'teppichfliesen'],
  [/sauberlauffliese\b/, 'sauberlauffliesen'], [/\bteppich boden\b/, 'teppichboden'], [/\bvinyl boden\b/, 'vinylboden'],
  [/\bbodenbeläge\b/, 'bodenbelag'], [/büroteppiche?\b/, 'büro teppich'], [/(\d) ?m\b/, '$1m'], [/\b500 ?cm\b/, '5m'], [/\b400 ?cm\b/, '4m'],
  [/\b300 ?cm\b/, '3m'], [/\b200 ?cm\b/, '2m'], [/(\d{2,3}) ?x ?(\d{2,3})/, '$1x$2'], [/gekettelter teppich/, 'teppich gekettelt'],
  [/\bmeiner nähe\b/, 'der nähe'], [/\bkettel teppich\b/, 'kettelteppich'], [/\bmaßgefertigte[rn]?\b/, 'maßgefertigt'],
  [/schlingen teppichboden/, 'schlinge teppichboden'], [/\bkautschuk boden\b/, 'kautschukboden'], [/\btreppen\b/, 'treppe'], [/\bbüros\b/, 'büro'],
  [/rollenware|auf rolle|von rolle|von der rolle|auf der rolle/, 'rolle'],
].map(([muster, durch]) => [mitWortgrenze(muster), durch]);

const STOPP = new Set(['für', 'fürs', 'von', 'der', 'die', 'das', 'den', 'dem', 'in', 'im', 'aus', 'ein', 'eine', 'einen', 'zum', 'und', 'breit', 'breite']);

/** \b kennt in JavaScript nur a bis z: "4 mä…" haette sonst hinter dem m eine Wortgrenze. */
function mitWortgrenze(muster) {
  const w = '[\\p{L}\\p{N}_]';
  return new RegExp(muster.source.replaceAll('\\b', `(?:(?<=${w})(?!${w})|(?<!${w})(?=${w}))`), 'gu');
}

export function schluessel(suchanfrage) {
  const text = ERSATZ.reduce((t, [muster, durch]) => t.replace(muster, durch), String(suchanfrage).toLowerCase().trim());
  return text.split(/\s+/).filter(w => w && !STOPP.has(w)).sort().join(' ');
}
