import { Component } from '@theme/component';
import {
  fetchConfig,
  onAnimationEnd,
  prefersReducedMotion,
  resetShimmer,
  startViewTransition,
} from '@theme/utilities';
import { morphSection, sectionRenderer } from '@theme/section-renderer';
import {
  ThemeEvents,
  CartUpdateEvent,
  QuantitySelectorUpdateEvent,
  CartAddEvent,
  DiscountUpdateEvent,
} from '@theme/events';
import { cartPerformance } from '@theme/performance';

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
  /** @type {Map<string, ReturnType<typeof setTimeout>>} */
  #mengenTimer = new Map();

  // Anfragen nacheinander, damit keine Antwort eine neuere ueberholt.
  /** @type {Promise<unknown>} */
  #warteschlange = Promise.resolve();

  // TP: zaehlt Aenderungen; ein Nachlade-GET nach einem Fehlschlag spielt nur
  // ein, solange keine neuere Aenderung losgeschickt wurde.
  #aenderungNr = 0;

  connectedCallback() {
    super.connectedCallback();

    document.addEventListener(ThemeEvents.cartUpdate, this.#handleCartUpdate);
    document.addEventListener(ThemeEvents.discountUpdate, this.handleDiscountUpdate);
    document.addEventListener(ThemeEvents.quantitySelectorUpdate, this.#onQuantityChange);
    this.#checkoutSperreAnwenden();
  }

  disconnectedCallback() {
    super.disconnectedCallback();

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

    const { quantity, cartLine } = event.detail;

    // Cart items require a line number
    if (!cartLine) return;

    // Die Zeile des Feldes selbst; die Nummer stammt vom Server und kann nach
    // einem Entfernen schon veraltet sein.
    const row = event.target instanceof Element ? event.target.closest('[data-key]') : null;
    const key =
      (row instanceof HTMLElement && row.dataset.key) || this.refs.cartItemRows?.[cartLine - 1]?.dataset.key;
    if (!key) return;

    clearTimeout(this.#mengenTimer.get(key));
    this.#mengenTimer.set(
      key,
      setTimeout(() => {
        this.#mengenTimer.delete(key);
        this.#mengeAendern(key, quantity);
      }, 300)
    );
  };

  /**
   * @param {string} key - Zeilen-Key; bleibt bei Mengenaenderungen gleich.
   * @param {number} quantity
   */
  #mengeAendern(key, quantity) {
    // Die Zeilennummer erst jetzt bestimmen: inzwischen kann eine Zeile weg sein.
    const line = (this.refs.cartItemRows ?? []).findIndex((row) => row.dataset.key === key) + 1;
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
    const lineItemRow = this.refs.cartItemRows[line - 1];

    if (!lineItemRow) return;

    const textComponent = /** @type {TextComponent | undefined} */ (lineItemRow.querySelector('text-component'));
    textComponent?.shimmer();
  }

  /**
   * Handles the line item removal.
   * @param {number} line - The line item index.
   */
  onLineItemRemove(line) {
    const cartItemRowToRemove = this.refs.cartItemRows[line - 1];

    // Gruppen-Bindung: Zeilen mit derselben _Gruppe (Teppich + Kettelservice,
    // Teppichboden + Fussleiste/Haftunterlage) gehen gemeinsam - sonst bleibt
    // ein Service ohne Artikel oder ein "gekettelter" Teppich ohne Kettelzeile
    // bestellbar. Logik in assets/tp-cart-gruppen.js, Marke aus
    // snippets/tp-cart-gruppe.liquid.
    const gruppenKeys = cartItemRowToRemove ? this.#gruppenKeys(cartItemRowToRemove) : [];
    const gruppenRows = gruppenKeys.length > 1
      ? this.refs.cartItemRows.filter((row) => gruppenKeys.includes(row.dataset.key ?? ''))
      : [];

    const rowsToRemove = cartItemRowToRemove
      ? [
          cartItemRowToRemove,
          // Get all nested lines of the row to remove
          ...this.refs.cartItemRows.filter((row) => row.dataset.parentKey === cartItemRowToRemove.dataset.key),
          ...gruppenRows.filter((row) => row !== cartItemRowToRemove),
        ]
      : [];
    // Noch wartende Mengenaenderungen der entfernten Zeilen verfallen.
    rowsToRemove.forEach((row) => {
      clearTimeout(this.#mengenTimer.get(row.dataset.key ?? ''));
      this.#mengenTimer.delete(row.dataset.key ?? '');
    });
    const isEmptyCart = rowsToRemove.length > 0 && rowsToRemove.length === this.refs.cartItemRows.length;
    const focusEmptyCart = isEmptyCart && this.contains(document.activeElement);
    // TP: Rueckweg, falls das Entfernen scheitert (siehe #nachFehlschlag).
    const rueckweg = cartItemRowToRemove ? this.#rueckwegMerken(rowsToRemove, isEmptyCart) : undefined;

    if (gruppenRows.length > 1) {
      this.updateQuantity({
        line,
        quantity: 0,
        action: 'clear',
        updates: Object.fromEntries(gruppenKeys.map((key) => [key, 0])),
        focusEmptyCart,
        rueckweg,
      });
    } else {
      this.updateQuantity({
        line,
        key: cartItemRowToRemove?.dataset.key,
        quantity: 0,
        action: 'clear',
        focusEmptyCart,
        rueckweg,
      });
    }

    if (!cartItemRowToRemove) return;

    const template = document.getElementById('empty-cart-template');
    if (isEmptyCart && template instanceof HTMLTemplateElement) {
      const clone = document.importNode(template.content, true);

      startViewTransition(() => {
        if (rueckweg?.erledigt) return; // TP: Anfrage schon gescheitert
        this.replaceChildren(clone);
        if (focusEmptyCart) this.#focusEmptyCartLink();
      }, [this.isDrawer ? 'empty-cart-drawer' : 'empty-cart-page']);

      return;
    }

    // Add class to the row to trigger the animation
    rowsToRemove.forEach((row) => {
      const remove = () => rueckweg?.erledigt || row.remove(); // TP: nach Fehlschlag bleibt die Zeile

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
   * @param {Record<string, number>} [config.updates] - Mehrere Zeilen (Gruppe) ueber /cart/update.js.
   * @param {{erledigt: boolean, zeile: HTMLElement, ausfuehren: () => void}} [config.rueckweg] - TP: holt optimistisch entfernte Zeilen zurueck.
   */
  updateQuantity(config) {
    const cartPerformaceUpdateMarker = cartPerformance.createStartingMarker(`${config.action}:user-action`);
    const aenderungNr = ++this.#aenderungNr; // TP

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
    let antwortGelesen = false; // TP: erst danach ist ein Fehler kein Netzfehler mehr

    this.#warteschlange = this.#warteschlange
      .then(() => fetch(`${url}`, { ...fetchConfig('json', { body }), signal: AbortSignal.timeout?.(20000) }))
      .then((response) => {
        return response.text();
      })
      .then((responseText) => {
        const parsedResponseText = JSON.parse(responseText);
        antwortGelesen = true;

        resetShimmer(this);

        if (parsedResponseText.errors) {
          // TP: abgelehntes Entfernen - Zeile zurueck, Grund an der Zeile
          if (config.rueckweg) return this.#nachFehlschlag(config, aenderungNr, String(parsedResponseText.errors));
          this.#handleCartError(line, parsedResponseText);
          return;
        }

        // Veralteter Warenkorb (Zeile in einem anderen Tab entfernt, Shopify
        // antwortet 422 ohne sections): Seite neu laden statt Fehlerseite
        // (Issue 3249).
        if (!parsedResponseText.sections) {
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

        morphSection(this.sectionId, parsedResponseText.sections[this.sectionId], { mode: this.isDrawer ? 'hydration' : 'full' });

        // The server-rendered empty state can replace the optimistic link.
        // Keep keyboard focus on its visible next action after the morph.
        if (config.focusEmptyCart && newCartItemCount === 0) this.#focusEmptyCartLink();

        this.#updateCartQuantitySelectorButtonStates();
        this.#checkoutSperreAnwenden();
      })
      .catch((error) => {
        console.error(error);
        if (!antwortGelesen) this.#nachFehlschlag(config, aenderungNr); // TP: Netz, 5xx/HTML, Zeitueberschreitung
      })
      .finally(() => {
        this.#enableCartItems();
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
    this.#aenderungNr++; // TP: auch fremde Warenkorb-/Rabattaenderungen machen einen Nachlade-GET veraltet
    if (event instanceof DiscountUpdateEvent) {
      sectionRenderer.renderSection(this.sectionId, { cache: false });
      return;
    }
    if (event.target === this) return;

    const cartItemsHtml = event.detail.data.sections?.[this.sectionId];
    if (cartItemsHtml) {
      morphSection(this.sectionId, cartItemsHtml);

      // Update button states for all cart quantity selectors after morph
      this.#updateCartQuantitySelectorButtonStates();
      this.#checkoutSperreAnwenden();
    } else {
      sectionRenderer.renderSection(this.sectionId, { cache: false }).then(() => this.#checkoutSperreAnwenden());
    }
  };

  /**
   * Keys aller Zeilen, die mit dieser Zeile eine _Gruppe bilden (inklusive
   * der Zeile selbst). Ohne Gruppe nur die Zeile selbst.
   * @param {HTMLElement} row
   * @returns {string[]}
   */
  #gruppenKeys(row) {
    const zeilen = this.refs.cartItemRows.map((r) => ({
      key: r.dataset.key ?? '',
      properties: { _Gruppe: r.querySelector('[data-tp-gruppe]')?.getAttribute('data-tp-gruppe') ?? '' },
    }));
    const eigene = zeilen.find((z) => z.key === (row.dataset.key ?? ''));
    const G = /** @type {any} */ (window).TPCartGruppen;
    if (G && eigene) return G.zuEntfernen(eigene, zeilen);
    return eigene?.key ? [eigene.key] : [];
  }

  /**
   * TP (Pruefung 23.12.2026): merkt, wo die optimistisch entfernten Zeilen
   * standen. ausfuehren() setzt sie unveraendert zurueck (auch nach dem
   * Leer-Zustand beim letzten Artikel); danach entfernt die Animation nichts mehr.
   * @param {HTMLElement[]} rows
   * @param {boolean} leer - Der Leer-Zustand ersetzt den ganzen Inhalt.
   */
  #rueckwegMerken(rows, leer) {
    const kinder = leer ? Array.from(this.childNodes) : [];
    const plaetze = [...rows]
      .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
      .map((row) => ({ row, eltern: row.parentNode, danach: row.nextSibling }));
    const rueckweg = {
      erledigt: false,
      zeile: rows[0],
      ausfuehren: () => {
        if (rueckweg.erledigt) return;
        rueckweg.erledigt = true;
        if (kinder.some((kind) => kind.parentNode !== this)) this.replaceChildren(...kinder);
        // Von hinten einsetzen, damit jede Zeile ihren alten Nachbarn wieder vorfindet.
        for (const { row, eltern, danach } of plaetze.reverse()) {
          row.classList.remove('removing');
          row.style.removeProperty('--row-height');
          if (!row.isConnected && eltern) eltern.insertBefore(row, danach?.parentNode === eltern ? danach : null);
        }
      },
    };
    return rueckweg;
  }

  /**
   * TP (Pruefung 23.12.2026): Aenderung gescheitert (Netzausfall, 5xx/HTML-Antwort,
   * Zeitueberschreitung, abgelehntes Entfernen). Zeilen zurueck, Ladeanzeige und
   * Menge zuruecksetzen, Meldung in der Fehlerzeile der Zeile zeigen. Danach den
   * Stand einmal vom Server lesen (GET, nie erneut senden): kam das Entfernen
   * doch an, verschwindet die Zeile dort richtig.
   * Eigener fetch statt sectionRenderer.renderSection: dessen gescheiterte
   * Anfrage bliebe dauerhaft in #pendingPromises haengen. Wurde inzwischen eine
   * neuere Aenderung losgeschickt, wird der gelesene Stand verworfen. Zeigt der
   * Server die angeforderte Menge (Zeitueberschreitung, aber gespeichert),
   * entfaellt die Meldung.
   * @param {{line: number, key?: string, quantity: number, rueckweg?: {erledigt: boolean, zeile: HTMLElement, ausfuehren: () => void}}} config
   * @param {number} aenderungNr - Nummer der gescheiterten Aenderung.
   * @param {string} [text] - Grund vom Server; sonst die Netzfehler-Meldung.
   */
  #nachFehlschlag(config, aenderungNr, text) {
    const meldung =
      text ||
      Theme.translations?.tp_warenkorb_netzfehler_aendern ||
      'Ihre Änderung wurde nicht gespeichert. Bitte versuchen Sie es noch einmal.';
    // Erst die abgetrennten Inhalte zurueck (letzter Artikel: auch die Summe), dann die Ladeanzeige weg.
    config.rueckweg?.ausfuehren();
    resetShimmer(this);
    const key = config.rueckweg?.zeile.dataset.key ?? config.key;
    const zeigen = () => {
      const row = Array.from(this.querySelectorAll('[data-key]')).find(
        (r) => r instanceof HTMLElement && r.dataset.key === key
      );
      if (!row) return;
      const input = row.querySelector('[ref="quantitySelectors[]"] input');
      if (input instanceof HTMLInputElement) input.value = input.defaultValue;
      const textElement = row.querySelector('.cart-item__error-text');
      if (textElement) textElement.textContent = meldung;
      row.querySelector('.cart-items__error')?.classList.remove('hidden');
    };
    zeigen();

    const veraltet = () => aenderungNr !== this.#aenderungNr;
    if (veraltet()) return;
    const url = new URL(window.location.href);
    url.searchParams.set('section_id', this.sectionId);
    fetch(url, { signal: AbortSignal.timeout?.(20000) })
      .then((response) => {
        if (!response.ok) throw new Error(`Warenkorb nicht lesbar: ${response.status}`);
        return response.text();
      })
      .then((html) => {
        if (veraltet()) throw new Error('Warenkorb inzwischen neuer');
        return Promise.resolve(morphSection(this.sectionId, html, { mode: this.isDrawer ? 'hydration' : 'full' })).then(
          () => html
        );
      })
      .then((html) => {
        // Serverstand auch an Zaehler und weitere Warenkorbansichten geben
        const anzahl = new DOMParser().parseFromString(html, 'text/html').querySelector('[ref="cartItemCount"]')?.textContent;
        this.dispatchEvent(
          new CartUpdateEvent({}, this.sectionId, {
            itemCount: anzahl ? parseInt(anzahl, 10) : 0,
            source: 'cart-items-component',
            sections: { [this.sectionId]: html },
          })
        );
        const row = Array.from(this.querySelectorAll('[data-key]')).find(
          (r) => r instanceof HTMLElement && r.dataset.key === key
        );
        const input = row?.querySelector('[ref="quantitySelectors[]"] input');
        const gespeichert =
          config.quantity > 0 && input instanceof HTMLInputElement && input.defaultValue === String(config.quantity);
        if (gespeichert) row?.querySelector('.cart-items__error')?.classList.add('hidden');
        else zeigen();
        this.#updateCartQuantitySelectorButtonStates();
        this.#checkoutSperreAnwenden();
      })
      .catch(() => {}); // offline: die zurueckgeholten Zeilen bleiben stehen
  }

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
    this.classList.remove('cart-items-disabled');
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
