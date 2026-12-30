// Muss als ERSTER Import in jedem Servertest stehen.
//
// Der Server liest den privaten Ordner ($TP_PRIVAT_DIR) beim Laden des Moduls -
// unter anderem, ob dort ein Dashboard-Passwort liegt. Eine Zuweisung im
// Testkoerper kaeme zu spaet, weil ESM alle Importe vorher ausfuehrt: der Test
// wuerde dann gegen ~/teppich-paradies-analyse des jeweiligen Rechners laufen
// und je nach Maschine anders ausfallen (mit Passwort verlangt jede Route eine
// Anmeldung und liefert die Anmeldeseite statt der erwarteten Antwort).
import '../../../scripts/test-kein-netz.mjs';
import path from 'node:path';
import { wegwerfOrdner } from '../../../scripts/test-temp.mjs';

export const PRIVAT_DIR = wegwerfOrdner('tp-dashboard-test-');
process.env.TP_PRIVAT_DIR = PRIVAT_DIR;
delete process.env.TP_DASHBOARD_PASSWORT;

// Kein Test spricht echtes Shopify: der Zugang aus .env.local und aus der
// Umgebung wird ausgeblendet (Sonderposten liest und schreibt live).
process.env.TP_ENV_LOCAL = path.join(PRIVAT_DIR, 'kein-zugang.env.local');
delete process.env.SHOPIFY_ADMIN_TOKEN;
delete process.env.SHOPIFY_CLIENT_ID;
delete process.env.SHOPIFY_CLIENT_SECRET;
// Adressen der Auftrags-App und der Werkbank (Weitere Dashboards, Kachel Laden/Montage)
// kommen in Tests nur aus dem Test selbst.
for (const k of ['LADEN_ZAHLEN_URL', 'LADEN_ZAHLEN_SCHLUESSEL', 'AUFTRAGS_APP_URL', 'WERKBANK_URL']) delete process.env[k];
// Tailscale-Zustand nicht vom Rechner abfragen, auf dem der Test laeuft (Shop-Wache).
process.env.TP_TAILSCALE_PRUEFEN = '0';
// Claude-Verbrauch nicht aus den echten Sitzungsprotokollen dieses Rechners nachrechnen.
process.env.TP_VERBRAUCH_AUTO = '0';
// Audit-Protokoll der Servertests in den Wegwerfordner: sonst landen Testzeilen
// (Mona Mitarbeiter, Order/1) in .router/control-center-audit.jsonl des Checkouts.
process.env.TP_AUDIT_PATH = path.join(PRIVAT_DIR, 'control-center-audit.jsonl');
