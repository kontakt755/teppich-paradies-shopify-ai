import { Component } from '@theme/component';
import {
  fetchConfig,
  onAnimationEnd,
  prefersReducedMotion,
  resetShimmer,
  startViewTransition,
} from '@theme/utilities';
import { morphSection, normalizeSectionId, sectionRenderer } from '@theme/section-renderer';
import {
  ThemeEvents,
  CartUpdateEvent,
  QuantitySelectorUpdateEvent,
  CartAddEvent,
  DiscountUpdateEvent,
} from '@theme/events';
import { cartPerformance } from '@theme/performance';
import { DialogOpenEvent } from '@theme/dialog';

/** @typedef {import('./utilities').TextComponent} TextComponent */

/**
 * A custom element that displays a cart items component.
 *
 * @typedef {object} Refs
 * @property {HTMLElement[]} quantitySelectors - The quantity selector elements.
 * @property {HTMLTableRowElement[]} cartItemRows - The cart item rows.
 * @property {TextComponent} cartTotal - The cart total.
 *
 * @extends {Component<Refs>}
 */
class CartItemsComponent extends Component {
  // Je Zeile ein eigener Timer (Schluessel: Zeilen-Key). Ein gemeinsamer Timer
  // verlor die erste von zwei schnellen Aenderungen und lief nach "Entfernen"
  // weiter: die alte Menge traf dann die nachgerueckte Zeile (Pruefung 22.12.2026).
  /** @type {Map<string, {timer: ReturnType<typeof setTimeout>, quantity: number}>} */
  #mengenTimer = new Map();

  // Anfragen, deren Antwort noch aussteht. Erst bei 0 endet die Sperre.
  #laufend = 0;

  // "Zur Kasse" wurde getippt, waehrend eine Aenderung lief (siehe #kasseWirdGeoeffnet).
  #kasseWartet = false;

  // Die Seite kam aus dem Zurueck-Speicher, der frische Stand fehlt noch (siehe #ausDemSpeicher).
  #veraltet = false;
  /** @type {{neu: boolean, abbruch: AbortController} | null} Laufender Abruf in #standHolen */
  #abruf = null;

  // Anfragen nacheinander, damit keine Antwort eine neuere ueberholt.
  /** @type {Promise<unknown>} */
  #warteschlange = Promise.resolve();

  // TP Netzfehler: zaehlt jedes Zeichnen des Serverstands. Hat sich die Zahl seit einem
  // Tipp auf "Entfernen" geaendert, gehoeren die gemerkten Zeilen nicht mehr zum Bildschirm.
  #gezeichnet = 0;

  // TP Netzfehler: Meldungen je Zeile. Die Antwort auf eine andere, schon wartende
  // Aenderung zeichnet neu und naehme sie sonst sofort wieder weg.
  /** @type {Map<string, {text: string, menge?: number}>} */
  #meldungen = new Map();

  // TP Netzfehler: Ein Entfernen blieb ohne Antwort, die Zeile kann im Shop schon weg sein.
  #entfernenUngewiss = false;

  /**
   * Dasselbe fuer eine Menge: Im Shop kann schon die neue stehen, gezeigt wird die alte.
   * @type {Set<string>} Keys der betroffenen Zeilen
   */
  #mengeUngewiss = new Set();

  connectedCallback() {
    super.connectedCallback();

    document.addEventListener(ThemeEvents.cartUpdate, this.#handleCartUpdate);
    document.addEventListener(ThemeEvents.discountUpdate, this.handleDiscountUpdate);
    document.addEventListener(ThemeEvents.quantitySelectorUpdate, this.#onQuantityChange);
    this.addEventListener('submit', this.#kasseWirdGeoeffnet);
    this.addEventListener('keydown', this.#gehaltenesEnter);
    window.addEventListener('pageshow', this.#kasseZuruecksetzen);
    window.addEventListener('pageshow', this.#ausDemSpeicher);
    window.addEventListener('pagehide', this.#seiteVerlassen);
    document.addEventListener(ThemeEvents.cartError, this.#einlegenUngewiss);
    document.addEventListener(DialogOpenEvent.eventName, this.#fensterGeoeffnet, true);
    document.addEventListener('visibilitychange', this.#wiederSichtbar);
    // Natives close statt dialog:close: kommt auch, wenn der Browser das Fenster selbst
    // schliesst (Esc, Zurueck-Geste). Es blubbert nicht, die Capture-Phase erreicht es.
    document.addEventListener('close', this.#fensterGeschlossen, true);
    document.addEventListener('click', this.#seiteWirdVerlassen, true);
    document.addEventListener('submit', this.#seiteWirdVerlassen, true);
    this.#checkoutSperreAnwenden();
  }

  disconnectedCallback() {
    super.disconnectedCallback();

    this.removeEventListener('submit', this.#kasseWirdGeoeffnet);
    this.removeEventListener('keydown', this.#gehaltenesEnter);
    window.removeEventListener('pageshow', this.#kasseZuruecksetzen);
    window.removeEventListener('pageshow', this.#ausDemSpeicher);
    window.removeEventListener('pagehide', this.#seiteVerlassen);
    document.removeEventListener(ThemeEvents.cartError, this.#einlegenUngewiss);
    document.removeEventListener(DialogOpenEvent.eventName, this.#fensterGeoeffnet, true);
    document.removeEventListener('visibilitychange', this.#wiederSichtbar);
    document.removeEventListener('close', this.#fensterGeschlossen, true);
    document.removeEventListener('click', this.#seiteWirdVerlassen, true);
    document.removeEventListener('submit', this.#seiteWirdVerlassen, true);
    clearTimeout(this.#kasseTimer);
    this.#kasseWartet = false;

    document.removeEventListener(ThemeEvents.cartUpdate, this.#handleCartUpdate);
    document.removeEventListener(ThemeEvents.discountUpdate, this.handleDiscountUpdate);
    document.removeEventListener(ThemeEvents.quantitySelectorUpdate, this.#onQuantityChange);
  }

  /**
   * Handles QuantitySelectorUpdateEvent change event.
   * @param {QuantitySelectorUpdateEvent} event - The event.
   */
  #onQuantityChange = (event) => {
    if (!(event.target instanceof Node) || !this.contains(event.target)) return;
    if (this.#veraltet) return; // gerechnet auf der alten Menge (Tastatur; Tippen ist gesperrt)

    const { quantity, cartLine } = event.detail;

    // Cart items require a line number
    if (!cartLine) return;

    // Die Zeile des Feldes selbst; die Nummer stammt vom Server und kann nach
    // einem Entfernen schon veraltet sein.
    const row = event.target instanceof Element ? event.target.closest('[data-key]') : null;
    const key =
      (row instanceof HTMLElement && row.dataset.key) || this.#zeilen[cartLine - 1]?.dataset.key;
    if (!key) return;

    clearTimeout(this.#mengenTimer.get(key)?.timer);
    const timer = setTimeout(() => {
      this.#mengenTimer.delete(key);
      this.#mengeAendern(key, quantity);
      this.#kasseFortsetzen();
    }, 300);
    this.#mengenTimer.set(key, { timer, quantity });
  };

  /** Wartende Mengen sofort abschicken, statt die 300 ms abzuwarten. */
  #mengenSofortSenden() {
    const wartend = [...this.#mengenTimer];
    this.#mengenTimer.clear();
    for (const [key, { timer, quantity }] of wartend) {
      clearTimeout(timer);
      this.#mengeAendern(key, quantity);
    }
  }

  /**
   * @param {string} key - Zeilen-Key; bleibt bei Mengenaenderungen gleich.
   * @param {number} quantity
   */
  #mengeAendern(key, quantity) {
    // Die Zeilennummer erst jetzt bestimmen: inzwischen kann eine Zeile weg sein.
    const zeilen = this.#zeilen;
    const line = zeilen.findIndex((row) => row.dataset.key === key) + 1;
    if (!line) return;

    if (quantity === 0) {
      return this.onLineItemRemove(line);
    }

    this.updateQuantity({
      line,
      key,
      quantity,
      action: 'change',
    });
    const lineItemRow = zeilen[line - 1];

    const textComponent = /** @type {TextComponent | undefined} */ (lineItemRow.querySelector('text-component'));
    textComponent?.shimmer();
  }

  /**
   * Handles the line item removal.
   * @param {number} line - The line item index.
   * @param {Event} [event]
   */
  onLineItemRemove(line, event) {
    // Die Zeile am Knopf selbst bestimmen: Die Nummer im Knopf kann nach einem Entfernen
    // veraltet sein und traefe den Artikel davor.
    const zeilen = this.#zeilen;
    const angetippt = event?.target instanceof Element ? event.target.closest('[data-key]') : null;
    const cartItemRowToRemove = angetippt instanceof HTMLElement ? angetippt : zeilen[line - 1];

    // Gruppen-Bindung: Zeilen mit derselben _Gruppe (Teppich + Kettelservice,
    // Teppichboden + Fussleiste/Haftunterlage) gehen gemeinsam - sonst bleibt
    // ein Service ohne Artikel oder ein "gekettelter" Teppich ohne Kettelzeile
    // bestellbar. Ein freiwilliger Zusatz (Fussleiste ...) geht allein. Logik in assets/tp-cart-gruppen.js, Marke aus
    // snippets/tp-cart-gruppe.liquid.
    const gruppenKeys = cartItemRowToRemove ? this.#gruppenKeys(cartItemRowToRemove) : [];
    const gruppenRows = gruppenKeys.length > 1
      ? zeilen.filter((row) => gruppenKeys.includes(row.dataset.key ?? ''))
      : [];

    const rowsToRemove = cartItemRowToRemove
      ? [
          cartItemRowToRemove,
          // Get all nested lines of the row to remove
          ...zeilen.filter((row) => row.dataset.parentKey === cartItemRowToRemove.dataset.key),
          ...gruppenRows.filter((row) => row !== cartItemRowToRemove),
        ]
      : [];
    // Noch wartende Mengenaenderungen der entfernten Zeilen verfallen.
    rowsToRemove.forEach((row) => {
      clearTimeout(this.#mengenTimer.get(row.dataset.key ?? '')?.timer);
      this.#mengenTimer.delete(row.dataset.key ?? '');
    });
    const isEmptyCart = rowsToRemove.length > 0 && rowsToRemove.length === zeilen.length;
    const focusEmptyCart = isEmptyCart && this.contains(document.activeElement);
    const rueckweg = cartItemRowToRemove ? this.#rueckwegMerken(rowsToRemove, isEmptyCart) : undefined;
    const fokus = isEmptyCart ? undefined : this.#fokusZiel(rowsToRemove);

    if (gruppenRows.length > 1) {
      this.updateQuantity({
        line,
        key: cartItemRowToRemove?.dataset.key,
        quantity: 0,
        action: 'clear',
        updates: Object.fromEntries(gruppenKeys.map((key) => [key, 0])),
        focusEmptyCart,
        fokus,
        rueckweg,
      });
    } else {
      this.updateQuantity({
        line,
        key: cartItemRowToRemove?.dataset.key,
        quantity: 0,
        action: 'clear',
        focusEmptyCart,
        fokus,
        rueckweg,
      });
    }

    if (!cartItemRowToRemove) return;

    const template = document.getElementById('empty-cart-template');
    if (isEmptyCart && template instanceof HTMLTemplateElement) {
      const clone = document.importNode(template.content, true);

      startViewTransition(() => {
        if (!rueckweg?.gilt()) return;
        this.replaceChildren(clone);
        if (focusEmptyCart) this.#focusEmptyCartLink();
      }, [this.isDrawer ? 'empty-cart-drawer' : 'empty-cart-page']);

      return;
    }

    // Add class to the row to trigger the animation
    rowsToRemove.forEach((row) => {
      // Nach einem Fehlschlag oder Neuzeichnen steht in diesem Element ein Artikel, der bleibt.
      const remove = () => {
        if (!rueckweg?.gilt()) return;
        row.remove();
        fokus?.();
      };

      if (prefersReducedMotion()) return remove();

      row.style.setProperty('--row-height', `${row.clientHeight}px`);
      row.classList.add('removing');

      // Remove the row after the animation ends
      onAnimationEnd(row, remove);
    });
  }

  /**
   * Updates the quantity.
   * @param {Object} config - The config.
   * @param {number} config.line - The line.
   * @param {string} [config.key] - Zeilen-Key; geht statt der Zeilennummer an Shopify.
   * @param {number} config.quantity - The quantity.
   * @param {string} config.action - The action.
   * @param {boolean} [config.focusEmptyCart] - Restore keyboard focus after the last line is removed.
   * @param {() => void} [config.fokus] - Setzt den Fokus nach dem Entfernen (#fokusZiel).
   * @param {Record<string, number>} [config.updates] - Mehrere Zeilen (Gruppe) auf einmal.
   * @param {Rueckweg} [config.rueckweg] - Holt schon ausgeblendete Zeilen zurueck.
   */
  updateQuantity(config) {
    const cartPerformaceUpdateMarker = cartPerformance.createStartingMarker(`${config.action}:user-action`);

    this.#laufend++;
    this.#disableCartItems();

    const { line, key, quantity, updates } = config;
    const { cartTotal } = this.refs;

    const cartItemsComponents = document.querySelectorAll('cart-items-component');
    const sectionsToUpdate = new Set([this.sectionId]);
    cartItemsComponents.forEach((item) => {
      if (item instanceof HTMLElement && item.dataset.sectionId) {
        sectionsToUpdate.add(item.dataset.sectionId);
      }
    });

    // Mehrere Zeilen auf einmal (Gruppe) gehen ueber /cart/update.js mit
    // updates {key: 0}; eine einzelne Zeile weiter ueber /cart/change.js.
    const body = JSON.stringify(
      updates
        ? { updates, sections: Array.from(sectionsToUpdate).join(','), sections_url: window.location.pathname }
        : { ...(key ? { id: key } : { line }), quantity: quantity, sections: Array.from(sectionsToUpdate).join(','), sections_url: window.location.pathname }
    );
    const url = updates ? Theme.routes.cart_update_url : Theme.routes.cart_change_url;

    cartTotal?.shimmer();
    let antwortGelesen = false;

    this.#warteschlange = this.#warteschlange
      .then(() => fetch(`${url}`, { ...fetchConfig('json', { body }), signal: AbortSignal.timeout?.(20000) }))
      .then((response) => {
        return response.text();
      })
      .then(async (responseText) => {
        const parsedResponseText = JSON.parse(responseText);
        antwortGelesen = true;

        resetShimmer(this);

        if (parsedResponseText.errors) {
          this.#kasseAbbrechen(); // der Kunde soll die Meldung an der Zeile sehen
          if (config.rueckweg) return this.#nachFehlschlag(config, String(parsedResponseText.errors));
          // Mehr als der Bestand: Shopify meldet einen Fehler (422) und uebernimmt trotzdem die
          // Hoechstmenge. Die alte Menge zurueckzuschreiben, schickte sie mit zur Kasse und
          // machte das rueckgaengig: Stand holen, danach den Grund an der Zeile zeigen.
          if (key) {
            this.#meldungen.set(key, { text: String(parsedResponseText.errors) });
            this.#veraltet = true;
            this.#standHolen();
            return;
          }
          this.#handleCartError(line, parsedResponseText);
          return;
        }

        // Veralteter Warenkorb (Zeile in einem anderen Tab entfernt, Shopify
        // antwortet 422 ohne sections): Seite neu laden statt Fehlerseite
        // (Issue 3249).
        if (!parsedResponseText.sections) {
          this.#kasseAbbrechen();
          window.location.reload();
          return;
        }

        const newSectionHTML = new DOMParser().parseFromString(
          parsedResponseText.sections[this.sectionId],
          'text/html'
        );

        // Grab the new cart item count from a hidden element
        const newCartHiddenItemCount = newSectionHTML.querySelector('[ref="cartItemCount"]')?.textContent;
        const newCartItemCount = newCartHiddenItemCount ? parseInt(newCartHiddenItemCount, 10) : 0;

        // Update data-cart-quantity for all matching variants
        this.#updateQuantitySelectors(parsedResponseText);

        this.dispatchEvent(
          new CartUpdateEvent(parsedResponseText, this.sectionId, {
            itemCount: newCartItemCount,
            source: 'cart-items-component',
            sections: parsedResponseText.sections,
          })
        );

        // Erst zaehlen, wenn wirklich gezeichnet ist: Fehlt der Abschnitt in der Antwort, muss die
        // Animation die entfernte Zeile loeschen, sonst ginge sie unsichtbar mit zur Kasse.
        await morphSection(this.sectionId, parsedResponseText.sections[this.sectionId], { mode: this.isDrawer ? 'hydration' : 'full' });
        this.#gezeichnet++;
        this.#entfernenUngewiss = false;
        this.#mengeUngewiss.clear();
        this.#meldungen.delete(key ?? '');
        this.#meldungenZeigen();

        // The server-rendered empty state can replace the optimistic link.
        // Keep keyboard focus on its visible next action after the morph.
        if (config.focusEmptyCart && newCartItemCount === 0) this.#focusEmptyCartLink();
        config.fokus?.();

        this.#updateCartQuantitySelectorButtonStates();
        this.#checkoutSperreAnwenden();
      })
      .catch((error) => {
        console.error(error);
        this.#kasseAbbrechen(); // Ausgang unbekannt: nie von selbst zur Kasse
        if (config.rueckweg) this.#entfernenUngewiss = true;
        else if (key) this.#mengeUngewiss.add(key);
        if (antwortGelesen) return;
        // Nach 20 s ohne Antwort (Chromium TimeoutError, Safari AbortError) kann die Aenderung
        // gespeichert sein: Stand zurueck, aber keine Meldung, die das Gegenteil behauptet.
        const zeitueberschreitung = error instanceof DOMException && ['TimeoutError', 'AbortError'].includes(error.name);
        const meldung =
          Theme.translations?.tp_warenkorb_netzfehler_aendern ||
          'Ihre Änderung wurde nicht gespeichert. Bitte versuchen Sie es noch einmal.';
        this.#nachFehlschlag(config, zeitueberschreitung ? '' : meldung);
      })
      .finally(() => {
        this.#laufend--;
        if (!this.#laufend) this.#meldungen.clear();
        // Das Neuzeichnen setzt class auf den Serverstand: bei offener Anfrage wieder sperren.
        if (this.#laufend) this.#disableCartItems();
        else this.#enableCartItems();
        this.#kasseFortsetzen();
        cartPerformance.measureFromMarker(cartPerformaceUpdateMarker);
      });
  }

  /**
   * Handles the discount update.
   * @param {DiscountUpdateEvent} event - The event.
   */
  handleDiscountUpdate = (event) => {
    this.#handleCartUpdate(event);
  };

  /**
   * Handles the cart error.
   * @param {number} line - The line.
   * @param {Object} parsedResponseText - The parsed response text.
   * @param {string} parsedResponseText.errors - The errors.
   */
  #handleCartError = (line, parsedResponseText) => {
    const quantitySelector = this.refs.quantitySelectors[line - 1];
    const quantityInput = quantitySelector?.querySelector('input');

    if (!quantityInput) throw new Error('Quantity input not found');

    quantityInput.value = quantityInput.defaultValue;

    const cartItemError = this.refs[`cartItemError-${line}`];
    const cartItemErrorContainer = this.refs[`cartItemErrorContainer-${line}`];

    if (!(cartItemError instanceof HTMLElement)) throw new Error('Cart item error not found');
    if (!(cartItemErrorContainer instanceof HTMLElement)) throw new Error('Cart item error container not found');

    cartItemError.textContent = parsedResponseText.errors;
    cartItemErrorContainer.classList.remove('hidden');
  };

  /**
   * Handles the cart update.
   *
   * @param {DiscountUpdateEvent | CartUpdateEvent | CartAddEvent} event
   */
  #handleCartUpdate = (event) => {
    if (event instanceof DiscountUpdateEvent) {
      sectionRenderer.renderSection(this.sectionId, { cache: false }).then(() => this.#fremderStand());
      return;
    }
    if (event.target === this) return;

    const cartItemsHtml = event.detail.data.sections?.[this.sectionId];
    if (cartItemsHtml) {
      morphSection(this.sectionId, cartItemsHtml);
      this.#fremderStand();

      // Update button states for all cart quantity selectors after morph
      this.#updateCartQuantitySelectorButtonStates();
      this.#checkoutSperreAnwenden();
    } else {
      sectionRenderer.renderSection(this.sectionId, { cache: false }).then(() => {
        this.#fremderStand();
        this.#checkoutSperreAnwenden();
      });
    }
  };

  /**
   * Browser-Zurueck kann die Seite aus dem Speicher holen: Sie zeigt dann den alten
   * Warenkorb, und "Zur Kasse" schickte dessen Mengen (Issue 3616: 2 statt 8). Bis der
   * frische Stand da ist, bleibt der Warenkorb gesperrt. Das Warenkorb-Fenster holt ihn
   * erst beim Oeffnen, sonst luede jedes Zurueck im Shop die Kopfzeile neu.
   * @param {PageTransitionEvent} event
   */
  #ausDemSpeicher = (event) => {
    if (event.persisted) this.#standVerwerfen();
  };

  /** Gezeigter Stand gilt nicht mehr: sperren und frisch holen, im Fenster erst beim Oeffnen. */
  #standVerwerfen() {
    this.#veraltet = true;
    this.#neuHolen(); // ein laufender Abruf kann noch den vorigen Stand bringen
    this.#disableCartItems();
    if (!this.isDrawer || this.closest('dialog')?.open) this.#standHolen();
  }

  /**
   * Einlegen ohne Antwort des Shops (product-form.js, #netzfehlerMelden): Der Artikel kann
   * trotzdem im Warenkorb liegen. Die Meldung schickt den Kunden zum Nachsehen hierher; mit
   * dem alten Stand saehe er ihn nicht und kaufte doppelt. Nennt der Shop einen Grund
   * (errors oder description), folgt cart:update und zeichnet ohnehin neu.
   * @param {CartErrorEvent} event
   */
  #einlegenUngewiss = (event) => {
    const { errors, description } = event.detail?.data ?? {};
    if (!errors && !description) this.#standVerwerfen();
  };

  /** @param {Event} event */
  #fensterGeoeffnet = (event) => {
    if (this.#veraltet && event.target instanceof Node && event.target.contains(this)) this.#standHolen();
  };

  /** War der Abruf gescheitert: noch ein stiller Versuch, sobald der Kunde wiederkommt. */
  #wiederSichtbar = () => {
    if (!this.#veraltet || document.visibilityState !== 'visible') return;
    if (!this.isDrawer || this.closest('dialog')?.open) this.#standHolen();
  };

  /** Eine noch wartende Menge (300 ms) ueberschriebe nach der Rueckkehr den neueren Stand. */
  #seiteVerlassen = () => {
    for (const { timer } of this.#mengenTimer.values()) clearTimeout(timer);
    this.#mengenTimer.clear();
    this.#kasseAbbrechen();
  };

  /**
   * Eigener Abruf statt sectionRenderer.renderSection: Der teilt sich eine schon laufende
   * Anfrage (Stand von vor dem Verlassen) und behaelt eine gescheiterte fuer immer.
   * Nur eine Antwort, nach deren Anfrage nichts mehr dazwischenkam, hebt die Sperre auf:
   * Neue Rueckkehr oder fremdes Zeichnen brechen ab (#neuHolen), dann wird neu geholt.
   * Scheitert der Abruf, bleibt gesperrt; "Zur Kasse" laedt dann den Warenkorb neu.
   */
  #standHolen() {
    if (this.#abruf) return; // laeuft schon; nach #neuHolen holt er selbst noch einmal
    const abruf = (this.#abruf = { neu: false, abbruch: new AbortController() });
    this.#laufend++;
    this.#disableCartItems();
    const mengen = () => [...this.querySelectorAll('input[name^="updates["]')].map((feld) => `${feld.name}=${feld.value}`).join();

    this.#warteschlange = this.#warteschlange
      .then(async () => {
        const uhr = setTimeout(() => abruf.abbruch.abort(), 20000);
        const url = new URL(window.location.href);
        url.searchParams.set('section_id', normalizeSectionId(this.sectionId));
        const response = await fetch(url, { cache: 'no-store', signal: abruf.abbruch.signal });
        if (!response.ok) throw new Error(`Warenkorb nicht lesbar: ${response.status}`);
        const html = await response.text();
        clearTimeout(uhr);
        if (abruf.neu) return;

        const vorher = mengen();
        // Ganz zeichnen: Am dialog selbst haengen Aussehen und Beschriftung fuer "leer".
        await morphSection(this.sectionId, html);
        this.#gezeichnet++;
        if (abruf.neu) return;
        this.#veraltet = false;
        this.#entfernenUngewiss = false;
        this.#mengeUngewiss.clear();
        this.#meldungenZeigen();
        // Getippt wurde auf den alten Inhalt: Der Kunde soll den neuen erst sehen.
        if (mengen() !== vorher) this.#kasseAbbrechen();
        this.#updateCartQuantitySelectorButtonStates();
        this.#checkoutSperreAnwenden();
      })
      .catch((error) => {
        if (abruf.neu) return;
        console.error(error);
        this.#kasseAbbrechen();
        this.#meldungenZeigen();
      })
      .finally(() => {
        this.#abruf = null;
        this.#laufend--;
        if (abruf.neu && (!this.isDrawer || this.closest('dialog')?.open)) this.#standHolen();
        if (!this.#laufend) this.#meldungen.clear();
        if (this.#laufend) this.#disableCartItems();
        else this.#enableCartItems();
        this.#kasseFortsetzen();
      });
  }

  #neuHolen() {
    if (!this.#abruf) return;
    this.#abruf.neu = true;
    this.#abruf.abbruch.abort();
  }

  /**
   * Ein anderer Teil der Seite hat den Warenkorb gezeichnet. Seine Antwort kann noch von vor
   * dem Verlassen stammen, deshalb hebt nur #standHolen die Sperre auf.
   */
  #fremderStand() {
    this.#gezeichnet++;
    // Das Zeichnen nimmt auch den Ladekreis weg. Ohne ihn zaehlte die Messung
    // (snippets/tp-funnel-events.liquid) den naechsten Tipp auf "Zur Kasse" noch einmal.
    if (this.#kasseWartet || this.#kasseTimer) this.querySelector('.cart__checkout-button')?.setAttribute('aria-busy', 'true');
    if (!this.#veraltet) return;
    this.#neuHolen(); // die Antwort eines laufenden Abrufs kann aelter sein
    this.#kasseAbbrechen(); // getippt wurde auf den Inhalt davor
    this.#disableCartItems(); // das Zeichnen nimmt die Klasse weg
  }

  /**
   * Keys aller Zeilen, die mit dieser Zeile eine _Gruppe bilden (inklusive
   * der Zeile selbst). Ohne Gruppe und bei freiwilligen Zusaetzen nur die Zeile selbst.
   * @param {HTMLElement} row
   * @returns {string[]}
   */
  #gruppenKeys(row) {
    const zeilen = this.#zeilen.map((r) => ({
      key: r.dataset.key ?? '',
      properties: { _Gruppe: r.querySelector('[data-tp-gruppe]')?.getAttribute('data-tp-gruppe') ?? '' },
      abwaehlbar: !!r.querySelector('[data-tp-abwaehlbar]:not([data-tp-abwaehlbar=""])'),
    }));
    const eigene = zeilen.find((z) => z.key === (row.dataset.key ?? ''));
    const G = /** @type {any} */ (window).TPCartGruppen;
    if (G && eigene) return G.zuEntfernen(eigene, zeilen);
    return eigene?.key ? [eigene.key] : [];
  }

  /**
   * TP Netzfehler: merkt, wo die gleich ausgeblendeten Zeilen stehen.
   * @typedef {{gilt: () => boolean, ausfuehren: () => void}} Rueckweg
   * @param {HTMLElement[]} rows
   * @param {boolean} leer - Der Leer-Zustand ersetzt den ganzen Inhalt.
   * @returns {Rueckweg}
   */
  #rueckwegMerken(rows, leer) {
    const stand = this.#gezeichnet;
    const kinder = leer ? [...this.childNodes] : [];
    const plaetze = rows.map((row) => ({ row, eltern: row.parentNode, danach: row.nextSibling }));
    // Von hinten einsetzen, damit jede Zeile ihren alten Nachbarn wieder vorfindet.
    plaetze.sort((a, b) => (a.row.compareDocumentPosition(b.row) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1));
    let erledigt = false;
    const gilt = () => !erledigt && stand === this.#gezeichnet;
    return {
      gilt,
      ausfuehren: () => {
        if (!gilt()) return; // inzwischen steht ein Serverstand da, der zaehlt
        erledigt = true;
        if (kinder.some((kind) => kind.parentNode !== this)) this.replaceChildren(...kinder);
        for (const { row, eltern, danach } of plaetze) {
          row.classList.remove('removing');
          row.style.removeProperty('--row-height');
          if (!row.isConnected) eltern?.insertBefore(row, danach?.parentNode === eltern ? danach : null);
        }
      },
    };
  }

  /**
   * TP Netzfehler (Pruefung 23.12.2026): Die Zeile verschwand, obwohl sie im Shop weiter
   * lag und mit zur Kasse ging; eine gescheiterte Menge stand neben der alten Summe.
   * Zurueck auf den letzten bestaetigten Stand und den Grund an der Zeile zeigen. Bewusst
   * weder erneut senden noch nachladen: Ein Nachladen kaeme anderen Aenderungen in die Quere.
   * @param {{key?: string, quantity?: number, rueckweg?: Rueckweg}} config
   * @param {string} [text]
   */
  #nachFehlschlag({ key = '', quantity, rueckweg }, text) {
    rueckweg?.ausfuehren(); // zuerst: Beim letzten Artikel haengt auch die Summe erst danach wieder
    resetShimmer(this);
    const row = this.#zeile(key);
    const input = row?.querySelector('[ref="quantitySelectors[]"] input');
    if (input instanceof HTMLInputElement && !this.#mengenTimer.has(key)) input.value = input.defaultValue;
    this.#updateCartQuantitySelectorButtonStates();
    this.#checkoutSperreAnwenden();
    // Nach "Zurueck" kommt gleich der frische Stand (#standHolen) und zeigt selbst, was gilt.
    if (text && !this.#veraltet) this.#meldungen.set(key, { text, menge: quantity });
    else row?.querySelector('.cart-items__error')?.classList.add('hidden'); // Meldung vom vorigen Versuch
    this.#meldungenZeigen();
  }

  #meldungenZeigen() {
    for (const [key, { text, menge }] of this.#meldungen) {
      const row = this.#zeile(key);
      // Der gezeichnete Stand hat die gewuenschte Menge: Nur die Antwort war verloren gegangen.
      if (row?.querySelector('[ref="quantitySelectors[]"] input')?.getAttribute('value') === String(menge)) continue;
      const textElement = row?.querySelector('.cart-item__error-text');
      if (textElement) textElement.textContent = text;
      row?.querySelector('.cart-items__error')?.classList.remove('hidden');
    }
  }

  /**
   * Alle Zeilen, wie sie gerade dastehen. Nicht refs.cartItemRows: component.js beobachtet
   * Aenderungen erst, wenn der Browser Leerlauf hatte. Davor fehlten gerade dazugekommene
   * Zeilen; ein Teppich nach Mass ging dann ohne seinen Kettelservice, und der sperrte die Kasse.
   * @returns {HTMLElement[]}
   */
  get #zeilen() {
    return [...this.querySelectorAll('[ref="cartItemRows[]"]')];
  }

  /** @param {string} key */
  #zeile(key) {
    return [...this.querySelectorAll('[data-key]')].find((row) => row.getAttribute('data-key') === key);
  }

  /**
   * Warenkorb-Fenster: Mit der entfernten Zeile verschwindet auch der Knopf, auf dem der
   * Fokus stand, und die Tastatur finge wieder oben auf der Seite an. Weiter geht es am
   * Entfernen-Knopf der naechsten Zeile, nach der letzten an der Ueberschrift.
   * Zweimal noetig: wenn die Zeile verschwindet und nach dem Neuzeichnen, das die Elemente
   * nach Position zuordnet. Wer inzwischen woanders ist, bleibt dort.
   * @param {HTMLElement[]} rows - Zeilen, die gleich verschwinden.
   * @returns {(() => void) | undefined}
   */
  #fokusZiel(rows) {
    let zuletzt = document.activeElement;
    let woanders = false;
    if (!this.isDrawer || !rows.some((row) => row.contains(zuletzt))) return;
    const alle = this.#zeilen;
    const danach = alle.slice(alle.indexOf(rows[0]) + 1).filter((row) => !rows.includes(row)).map((row) => row.dataset.key ?? '');

    return () => {
      const jetzt = document.activeElement;
      if (jetzt !== zuletzt && jetzt !== document.body && !(jetzt instanceof HTMLDialogElement)) woanders = true;
      if (woanders) return;
      const knopf = danach
        .map((key) => this.#zeile(key)?.querySelector('.cart-items__remove'))
        .find((element) => element?.getClientRects().length);
      const ziel = knopf ?? this.querySelector('.cart-drawer__heading');
      if (!(ziel instanceof HTMLElement)) return;
      ziel.focus();
      zuletzt = ziel;
    };
  }

  /**
   * Der Fokus steht nach dem Entfernen auf dem naechsten Entfernen-Knopf (#fokusZiel): Ein
   * gehaltenes Enter klickte dort weiter und leerte den Warenkorb. Die Leertaste loest erst
   * beim Loslassen aus.
   * @param {KeyboardEvent} event
   */
  #gehaltenesEnter = (event) => {
    if (!event.repeat || event.key !== 'Enter' || !(event.target instanceof Element)) return;
    if (event.target.closest('.cart-items__remove')) event.preventDefault();
  };

  #focusEmptyCartLink() {
    const section = document.getElementById(`shopify-section-${this.sectionId}`);
    const selector = this.isDrawer ? 'cart-items-component[data-drawer]' : 'cart-items-component:not([data-drawer])';
    section?.querySelector(selector)?.querySelector('.cart-items__empty-button')?.focus({ preventScroll: true });
  }

  /**
   * Checkout sperren, solange eine Waise im Warenkorb liegt (Marke
   * data-tp-cart-gesperrt aus snippets/tp-cart-gruppe.liquid). Fail safe:
   * die Marke kommt vom Server, JS setzt nur disabled nach.
   */
  #checkoutSperreAnwenden() {
    const gesperrt = document.querySelector('[data-tp-cart-gesperrt]') !== null;
    for (const button of document.querySelectorAll('.cart__checkout-button')) {
      if (!(button instanceof HTMLButtonElement)) continue;
      if (gesperrt) {
        button.disabled = true;
        button.dataset.tpGesperrt = '1';
      } else if (button.dataset.tpGesperrt) {
        delete button.dataset.tpGesperrt;
        button.disabled = false;
      }
    }
  }

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  #kasseTimer;

  /**
   * "Zur Kasse" getippt: Rueckmeldung am Knopf, bis die Kasse erscheint
   * (Issue 2996). Nur eine Marke fuer das CSS in snippets/cart-summary.liquid -
   * nie disabled, sonst fehlt name="checkout" im Formular und der Kunde landet
   * wieder im Warenkorb. Kommt keine neue Seite, ist der Knopf nach 8 s frei.
   *
   * Laeuft noch eine Mengenaenderung oder ein Entfernen, wartet der Tipp auf die
   * Antwort und geht dann von selbst weiter. Vorher war der Knopf so lange
   * stumm gesperrt und der Tipp verloren (gemessen 24.12.2026). Horizon loest
   * das ab 4.4.0 genauso (holdCheckoutForQuantitySave).
   * @param {SubmitEvent} event
   */
  #kasseWirdGeoeffnet = (event) => {
    const knopf = event.submitter;
    if (event.defaultPrevented || !(knopf instanceof HTMLButtonElement) || knopf.name !== 'checkout') return;
    // Am iPhone behaelt das Mengenfeld beim Tipp den Fokus. Ohne blur bliebe die
    // getippte Menge ungemeldet, und die Antwort auf eine andere Zeile ueberschriebe sie.
    const feld = document.activeElement;
    if (feld instanceof HTMLInputElement && this.contains(feld) && feld.closest('cart-quantity-selector-component')) feld.blur();
    this.#mengenSofortSenden();
    knopf.setAttribute('aria-busy', 'true');
    if (this.#laufend) {
      event.preventDefault();
      this.#kasseWartet = true;
      // Zurueck, Neuladen; das iPhone meldet es nicht verlaesslich, deshalb auch #seiteWirdVerlassen
      window.addEventListener('beforeunload', this.#kasseAbbrechen, { once: true });
      return;
    }
    clearTimeout(this.#kasseTimer);
    this.#kasseTimer = setTimeout(this.#kasseZuruecksetzen, 8000);
    if (this.#veraltet || this.#entfernenUngewiss) {
      // Frischer Stand nicht zu bekommen oder Entfernen ohne Antwort: nichts Altes schicken,
      // den Warenkorb normal laden.
      event.preventDefault();
      window.location.assign(Theme.routes.cart_url);
      return;
    }
    if (event.target instanceof HTMLFormElement) this.#ohneMengen(event.target);
  };

  /**
   * TP zwei Tabs (Issue 3566): Was so dasteht, wie der Shop es gezeichnet hat, ist gespeichert.
   * Mitgeschickt ueberschriebe es eine neuere Menge aus einem anderen Tab. Weicht ein Feld ab
   * (getippt, bevor der Mengenwaehler geladen war) oder ist die Menge ungewiss, geht es weiter mit.
   * @param {HTMLFormElement} form
   */
  #ohneMengen(form) {
    form.addEventListener(
      'formdata',
      ({ formData }) => {
        for (const feld of form.querySelectorAll('input[name^="updates["]')) {
          if (!(feld instanceof HTMLInputElement) || feld.value !== feld.defaultValue) continue;
          if (!this.#mengeUngewiss.has(feld.name.slice('updates['.length, -1))) formData.delete(feld.name);
        }
      },
      { once: true }
    );
  }

  /** Auch nach "Zurueck" aus der Kasse: Safari zeigt die Seite dann aus dem Speicher. */
  #kasseZuruecksetzen = () => {
    if (this.#kasseWartet) return;
    clearTimeout(this.#kasseTimer);
    this.#kasseTimer = undefined;
    for (const knopf of this.querySelectorAll('.cart__checkout-button[aria-busy]')) knopf.removeAttribute('aria-busy');
  };

  /** Vorgemerkten Tipp verwerfen: Fehler, unklarer Ausgang oder Seite verlassen. */
  #kasseAbbrechen = () => {
    if (!this.#kasseWartet) return;
    this.#kasseWartet = false;
    this.#kasseZuruecksetzen();
  };

  /** @param {Event} event */
  #fensterGeschlossen = (event) => {
    if (event.target instanceof Node && event.target.contains(this)) this.#kasseAbbrechen();
  };

  /**
   * Link oder fremdes Formular (Suche) nach dem Tipp: Der Kunde will woandershin.
   * pagehide kommt erst mit der neuen Seite; die Antwort auf die Menge kann
   * vorher da sein und wuerde ihn doch zur Kasse schicken.
   * @param {Event} event
   */
  #seiteWirdVerlassen = (event) => {
    if (!this.#kasseWartet || !(event.target instanceof Element)) return;
    const ziel = event.type === 'submit' ? event.target : event.target.closest('a[href]:not([href^="#"])');
    if (ziel && ziel.id !== 'cart-form') this.#kasseAbbrechen();
  };

  /** Vorgemerkten Tipp ausfuehren, sobald keine Aenderung mehr offen ist. */
  #kasseFortsetzen() {
    if (!this.#kasseWartet) return;
    // Nach dem Neuzeichnen neu suchen; die Antwort kennt den Ladekreis nicht.
    const knopf = this.querySelector('.cart__checkout-button');
    if (this.#laufend || this.#mengenTimer.size) {
      knopf?.setAttribute('aria-busy', 'true');
      return;
    }
    this.#kasseAbbrechen();
    // Gesperrt (fehlende Zuschnittangabe), Fenster zu oder gerade beim Schliessen: nicht weitergehen.
    if (!(knopf instanceof HTMLButtonElement) || knopf.disabled) return;
    if (!knopf.getClientRects().length || this.closest('.dialog-closing')) return;
    if (knopf.form?.requestSubmit) return knopf.form.requestSubmit(knopf);
    knopf.setAttribute('aria-busy', 'true'); // derselbe Tipp: zaehlt in tp-funnel-events nicht noch einmal
    knopf.click();
  }

  /**
   * Disables the cart items.
   */
  #disableCartItems() {
    this.classList.add('cart-items-disabled');
  }

  /**
   * Enables the cart items.
   */
  #enableCartItems() {
    this.classList.toggle('cart-items-disabled', this.#veraltet);
  }

  /**
   * Updates quantity selectors for all matching variants in the cart.
   * @param {Object} updatedCart - The updated cart object.
   * @param {Array<{variant_id: number, quantity: number}>} [updatedCart.items] - The cart items.
   */
  #updateQuantitySelectors(updatedCart) {
    if (!updatedCart.items) return;

    for (const item of updatedCart.items) {
      const variantId = item.variant_id.toString();
      const selectors = document.querySelectorAll(`quantity-selector-component[data-variant-id="${variantId}"]`);

      for (const selector of selectors) {
        const input = selector.querySelector('input[data-cart-quantity]');
        if (!input) continue;

        input.setAttribute('data-cart-quantity', item.quantity.toString());

        // Update the quantity selector's internal state
        if ('updateCartQuantity' in selector && typeof selector.updateCartQuantity === 'function') {
          selector.updateCartQuantity();
        }
      }
    }
  }

  /**
   * Updates button states for all cart quantity selector components.
   */
  #updateCartQuantitySelectorButtonStates() {
    for (const selector of document.querySelectorAll('cart-quantity-selector-component')) {
      /** @type {any} */ (selector).updateButtonStates?.();
    }
  }

  /**
   * Gets the section id.
   * @returns {string} The section id.
   */
  get sectionId() {
    const { sectionId } = this.dataset;

    if (!sectionId) throw new Error('Section id missing');

    return sectionId;
  }

  /**
   * @returns {boolean} Whether the component is a drawer.
   */
  get isDrawer() {
    return this.dataset.drawer !== undefined;
  }
}

if (!customElements.get('cart-items-component')) {
  customElements.define('cart-items-component', CartItemsComponent);
}
