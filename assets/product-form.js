import { Component } from '@theme/component';
import { fetchConfig, preloadImage, onAnimationEnd, yieldToMainThread } from '@theme/utilities';
import { ThemeEvents, CartAddEvent, CartErrorEvent, CartUpdateEvent, VariantUpdateEvent } from '@theme/events';
import { cartPerformance } from '@theme/performance';
import { morph } from '@theme/morph';

// Error message display duration - gives users time to read the message
const ERROR_MESSAGE_DISPLAY_DURATION = 10000;

// Button re-enable delay after error - prevents rapid repeat attempts
const ERROR_BUTTON_REENABLE_DELAY = 1000;

// Success message display duration for screen readers
const SUCCESS_MESSAGE_DISPLAY_DURATION = 5000;

// TP: so lange wartet ein Kaufwunsch auf die neue Variante, dann kommt die Fehlermeldung
const KAUFWUNSCH_WARTEZEIT = 20000;

/**
 * @typedef {HTMLElement & {
 *   source: Element,
 *   destination: Element,
 *   useSourceSize: string | boolean
 * }} FlyToCart
 */

/**
 * A custom element that manages an add to cart button.
 *
 * @typedef {object} AddToCartRefs
 * @property {HTMLButtonElement} addToCartButton - The add to cart button.
 * @extends Component<AddToCartRefs>
 */
export class AddToCartComponent extends Component {
  requiredRefs = ['addToCartButton'];

  /** @type {number[] | undefined} */
  #resetTimeouts = /** @type {number[]} */ ([]);

  connectedCallback() {
    super.connectedCallback();

    this.addEventListener('pointerenter', this.#preloadImage);
  }

  disconnectedCallback() {
    super.disconnectedCallback();

    if (this.#resetTimeouts) {
      this.#resetTimeouts.forEach(/** @param {number} timeoutId */ (timeoutId) => clearTimeout(timeoutId));
    }
    this.removeEventListener('pointerenter', this.#preloadImage);
  }

  /**
   * Disables the add to cart button.
   */
  disable() {
    this.refs.addToCartButton.disabled = true;
  }

  /**
   * Enables the add to cart button.
   */
  enable() {
    this.refs.addToCartButton.disabled = false;
  }

  /**
   * Handles the click event for the add to cart button.
   * @param {MouseEvent & {target: HTMLElement}} event - The click event.
   */
  handleClick(event) {
    const form = this.closest('form');
    if (!form?.checkValidity()) return;

    // Check if adding would exceed max before animating
    const productForm = /** @type {ProductFormComponent | null} */ (this.closest('product-form-component'));
    // TP: Der Klick muss noch warten - "hinzugefuegt" erst zeigen, wenn wirklich eingelegt wird.
    if (productForm?.wartetAufVariante || productForm?.wartetAufVorigen) return;
    const quantitySelector = productForm?.refs.quantitySelector;
    if (quantitySelector?.canAddToCart) {
      const validation = quantitySelector.canAddToCart();
      // Don't animate if it would exceed max
      if (!validation.canAdd) {
        return;
      }
    }
    if (this.refs.addToCartButton.dataset.puppet !== 'true') {
      const animationEnabled = this.dataset.addToCartAnimation === 'true';
      if (animationEnabled && !event.target.closest('.quick-add-modal')) {
        this.#animateFlyToCart();
      }
      this.animateAddToCart();
    }
  }

  #preloadImage = () => {
    const image = this.dataset.productVariantMedia;

    if (!image) return;

    preloadImage(image);
  };

  /**
   * Animates the fly to cart animation.
   */
  #animateFlyToCart() {
    const { addToCartButton } = this.refs;
    const cartIcon = document.querySelector('.header-actions__cart-icon');

    const image = this.dataset.productVariantMedia;

    if (!cartIcon || !addToCartButton || !image) return;

    const flyToCartElement = /** @type {FlyToCart} */ (document.createElement('fly-to-cart'));

    let flyToCartClass = addToCartButton.classList.contains('quick-add__button')
      ? 'fly-to-cart--quick'
      : 'fly-to-cart--main';

    flyToCartElement.classList.add(flyToCartClass);
    flyToCartElement.style.setProperty('background-image', `url(${image})`);
    flyToCartElement.style.setProperty('--start-opacity', '0');
    flyToCartElement.source = addToCartButton;
    flyToCartElement.destination = cartIcon;

    document.body.appendChild(flyToCartElement);
  }

  /**
   * Animates the add to cart button.
   */
  animateAddToCart = async function () {
    const { addToCartButton } = this.refs;

    // Initialize the array if it doesn't exist
    if (!this.#resetTimeouts) {
      this.#resetTimeouts = [];
    }

    // Clear all existing timeouts
    this.#resetTimeouts.forEach(/** @param {number} timeoutId */ (timeoutId) => clearTimeout(timeoutId));
    this.#resetTimeouts = [];

    if (addToCartButton.dataset.added !== 'true') {
      addToCartButton.dataset.added = 'true';
    }

    // The onAnimationEnd can trigger a style recalculation so we yield to the main thread first.
    await yieldToMainThread();
    await onAnimationEnd(addToCartButton);

    // Create new timeout and store it in the array
    const timeoutId = setTimeout(() => {
      addToCartButton.removeAttribute('data-added');

      // Remove this timeout from the array
      const index = this.#resetTimeouts.indexOf(timeoutId);
      if (index > -1) {
        this.#resetTimeouts.splice(index, 1); 
      }
    }, 800);

    this.#resetTimeouts.push(timeoutId);
  };
}

if (!customElements.get('add-to-cart-component')) {
  customElements.define('add-to-cart-component', AddToCartComponent);
}

/**
 * A custom element that manages a product form.
 *
 * @typedef {{items: Array<{quantity: number, variant_id: number}>}} Cart
 *
 * @typedef {object} ProductFormRefs
 * @property {HTMLInputElement} variantId - The form input for submitting the variant ID.
 * @property {AddToCartComponent | undefined} addToCartButtonContainer - The add to cart button container element.
 * @property {HTMLElement | undefined} addToCartTextError - The add to cart text error.
 * @property {HTMLElement | undefined} acceleratedCheckoutButtonContainer - The accelerated checkout button container element.
 * @property {HTMLElement} liveRegion - The live region.
 * @property {HTMLElement | undefined} quantityLabelCartCount - The quantity label cart count element.
 * @property {HTMLElement | undefined} quantityRules - The quantity rules element.
 * @property {HTMLElement | undefined} productFormButtons - The product form buttons container.
 * @property {HTMLElement | undefined} volumePricing - The volume pricing component.
 * @property {any | undefined} quantitySelector - The quantity selector component.
 * @property {HTMLElement | undefined} quantitySelectorWrapper - The quantity selector wrapper element.
 * @property {HTMLElement | undefined} quantityLabel - The quantity label element.
 * @property {HTMLElement | undefined} pricePerItem - The price per item component.
 *
 * @extends Component<ProductFormRefs>
 */
class ProductFormComponent extends Component {
  requiredRefs = ['variantId', 'liveRegion'];
  #abortController = new AbortController();

  /** @type {number | undefined} */
  #timeout;

  /** Laeuft gerade ein Einlegen? */
  #legtEin = false;

  /** @type {FormData | undefined} TP: Angaben des zuletzt gesendeten Einlegens */
  #gesendet;

  /** @type {string | undefined} TP: Angaben, die der Kunde mit dem wartenden Klick bestaetigt hat */
  #bestaetigt;

  /** @type {boolean} */
  #variantChangeInProgress = false;

  /** @type {number | undefined} TP: gemerkter Kaufklick, zugleich der Timer seiner Wartezeit */
  #kaufwunsch;

  /** TP: Ende der Wartezeit als Uhrzeit - Timer stehen, solange das Handy schlaeft */
  #kaufwunschBis = 0;

  /** @type {Map<Element, {schrift: Element, vorher: string | null}>} TP: wartende Knoepfe und ihr Text davor */
  #knopftexte = new Map();

  /** @type {number | undefined} TP */
  #wechselTimer;

  /** @type {(() => void) | undefined} TP: holt die Variante nach Ladefehler oder haengendem Abruf noch einmal */
  #neuLaden;

  connectedCallback() {
    super.connectedCallback();

    const { signal } = this.#abortController;
    const target = this.closest('.shopify-section, dialog, product-card');
    target?.addEventListener(ThemeEvents.variantUpdate, this.#onVariantUpdate, { signal });
    target?.addEventListener(ThemeEvents.variantSelected, this.#onVariantSelected, { signal });
    target?.addEventListener('tp:variante-ladefehler', this.#onVarianteLadefehler, { signal }); // TP: variant-picker.js
    // TP: Der Kunde aendert nach dem Klick noch Menge oder Flaeche (variant-picker.js):
    // nichts kaufen, was er gerade erst tippt. Eingaben in Produktkarten zaehlen nicht.
    target?.addEventListener('tp:kauf-eingabe', (event) => {
      if (/** @type {Element} */ (event.target).closest('.shopify-section, dialog, product-card') === target) this.#kaufwunschVerwerfen();
    }, { signal });
    // TP: Seite verlassen. Aus dem Zurueck-Speicher heraus darf kein alter Klick mehr kaufen.
    window.addEventListener('pagehide', () => this.#kaufwunschVerwerfen(), { signal });

    // Listen for cart updates to sync data-cart-quantity
    document.addEventListener(ThemeEvents.cartUpdate, this.#onCartUpdate, { signal });
  }

  disconnectedCallback() {
    super.disconnectedCallback();

    this.#abortController.abort();
    clearTimeout(this.#wechselTimer);
    this.#kaufwunschVerwerfen();
  }

  /**
   * Updates quantity selector with cart data for current variant
   * @param {Cart} cart - The cart object with items array
   * @returns {number} The cart quantity for the current variant
   */
  #updateCartQuantityFromData(cart) {
    const variantIdInput = /** @type {HTMLInputElement | null} */ (this.querySelector('input[name="id"]'));
    if (!variantIdInput?.value || !cart?.items) return 0;

    const cartItem = cart.items.find((item) => item.variant_id.toString() === variantIdInput.value.toString());
    const cartQty = cartItem ? cartItem.quantity : 0;

    // Use public API to update quantity selector
    const quantitySelector = /** @type {any | undefined} */ (this.querySelector('quantity-selector-component'));
    if (quantitySelector?.setCartQuantity) {
      quantitySelector.setCartQuantity(cartQty);
    }

    // Update quantity label if it exists
    this.#updateQuantityLabel(cartQty);

    return cartQty;
  }

  /**
   * Fetches the current cart and updates the quantity display.
   * @returns {Promise<Cart | null>} The cart object, or null if fetch fails.
   */
  async #fetchAndUpdateCartQuantity() {
    const variantIdInput = /** @type {HTMLInputElement | null} */ (this.querySelector('input[name="id"]'));
    if (!variantIdInput?.value) return null;

    try {
      const response = await fetch('/cart.js');
      const cart = await response.json();

      this.#updateCartQuantityFromData(cart);
      return cart;
    } catch (error) {
      console.error('Failed to fetch cart quantity:', error);
      return null;
    }
  }

  /**
   * Updates data-cart-quantity when cart is updated from elsewhere
   * @param {CartUpdateEvent|CartAddEvent} event
   */
  #onCartUpdate = async (event) => {
    // Skip if this event came from this component
    if (event.detail?.sourceId === this.id || event.detail?.data?.source === 'product-form-component') return;

    const cart = /** @type {Cart} */ (event.detail?.resource);
    if (cart?.items) {
      this.#updateCartQuantityFromData(cart);
    } else {
      await this.#fetchAndUpdateCartQuantity();
    }
  };

  /** @param {Event} event */
  handleSubmit(event) {
    event.preventDefault();

    // TP: Variante, Menge und Zeilenangaben gehoeren erst nach dem Laden zusammen.
    if (this.#variantChangeInProgress) {
      this.#kaufMerken();
      return;
    }

    // TP: Der Klick auf die naechste Auswahl ging sonst an der Sperre gegen Doppelklicks verloren.
    if (this.wartetAufVorigen) {
      if (this.#kaufwunsch) return;
      this.#kaufMerken();
      this.#wechselFertig(); // wartet, bis der vorige Artikel durch ist
      return;
    }

    this.#processAddToCart(undefined, undefined, event);
  }

  /** TP: Laedt gerade eine andere Variante? */
  get wartetAufVariante() {
    return this.#variantChangeInProgress;
  }

  /**
   * TP: Ist ein Artikel noch unterwegs und im Formular steht schon etwas anderes? Gleiche Angaben sind ein Doppelklick.
   * Ein gemerkter Klick zaehlt weiter, bis #wechselFertig ihn sendet: Der vorige Artikel ist dann oft schon durch.
   */
  get wartetAufVorigen() {
    if (this.#kaufwunsch) return true;
    return this.#legtEin && !!this.#gesendet && JSON.stringify([...this.#gesendet]) !== this.#angaben();
  }

  /** TP: Variante, Menge und Zeilenangaben, wie sie gerade im Formular stehen */
  #angaben() {
    return JSON.stringify([...new FormData(this.querySelector('form') ?? undefined)]);
  }

  /**
   * TP: Merkt den Kaufklick, statt mit altem Stand zu senden. Mehrere Klicks
   * bleiben ein Kauf. Ist das Laden gescheitert oder haengt es, wird es neu versucht.
   */
  #kaufMerken() {
    if (this.#kaufwunsch) return;
    this.#kaufwunsch = setTimeout(() => this.#kaufGescheitert(), KAUFWUNSCH_WARTEZEIT);
    this.#kaufwunschBis = Date.now() + KAUFWUNSCH_WARTEZEIT;
    if (this.#timeout) clearTimeout(this.#timeout);
    this.refs.addToCartTextError?.classList.add('hidden');
    this.#warteAnzeigen();

    const neuLaden = this.#neuLaden;
    this.#neuLaden = undefined;
    neuLaden?.();
  }

  #kaufwunschVerwerfen() {
    if (!this.#kaufwunsch) return;
    clearTimeout(this.#kaufwunsch);
    this.#kaufwunsch = undefined;
    this.#bestaetigt = undefined;

    for (const [knopf, { schrift, vorher }] of this.#knopftexte) {
      knopf.removeAttribute('aria-busy');
      // Hat der Variantenwechsel den Knopf schon neu beschriftet, gilt das.
      if (schrift.textContent === Theme.translations.adding_to_cart) schrift.textContent = vorher;
    }
    this.#knopftexte.clear();
    this.#clearLiveRegionText();
  }

  /** TP: "Wird hinzugefügt..." am Knopf, an der klebenden Leiste und fuer Screenreader. */
  #warteAnzeigen() {
    const text = Theme.translations.adding_to_cart ?? '';
    const leiste = this.closest('.shopify-section')?.querySelector(
      `sticky-add-to-cart[data-product-id="${this.dataset.productId}"] [ref="addToCartButton"]`
    );
    for (const knopf of [this.refs.addToCartButtonContainer?.refs.addToCartButton, leiste]) {
      const feld = knopf?.querySelector('.add-to-cart-text__content > span:first-child');
      const schrift = feld?.firstElementChild ?? feld; // Leiste: Text direkt, Knopf: noch ein span
      if (!knopf || !schrift) continue;
      knopf.setAttribute('aria-busy', 'true');
      if (schrift.textContent === text) continue;
      this.#knopftexte.set(knopf, { schrift, vorher: schrift.textContent });
      schrift.textContent = text;
    }
    // Nur einmal ansagen: beim Warten auf den vorigen Artikel laeuft das hier wiederholt.
    if (this.refs.liveRegion.textContent !== text) this.#setLiveRegionText(text);
  }

  /**
   * TP: Die Seite zeigt die neue Variante vollstaendig. Ein gemerkter Klick geht
   * jetzt den normalen Weg durch den Knopf - gesendet wird, was dort steht. Ist
   * die Variante ausverkauft, ist der Knopf gesperrt und sagt das selbst.
   */
  #wechselFertig() {
    this.#neuLaden = undefined;
    // Nur eine Warteschleife: Eine aeltere hoebe spaeter die Sperre fuer eine ladende Variante auf.
    clearTimeout(this.#wechselTimer);

    // Ab hier steht die Auswahl fest. Aendert sie sich beim Warten auf den vorigen Artikel, auch
    // still durch ein Skript, hat der Kunde sie nicht bestaetigt: Der Klick verfaellt.
    if (this.#kaufwunsch && (this.#bestaetigt ??= this.#angaben()) !== this.#angaben()) this.#kaufwunschVerwerfen();

    // Voriger Artikel noch unterwegs: kurz warten, sonst ginge der Klick verloren.
    if (this.#kaufwunsch && this.#legtEin) {
      this.#warteAnzeigen(); // der Wechsel hat den Knopf neu beschriftet
      this.#wechselTimer = setTimeout(() => this.#wechselFertig(), 100);
      return;
    }

    this.#variantChangeInProgress = false;
    if (!this.#kaufwunsch) return;
    if (Date.now() > this.#kaufwunschBis) return this.#kaufGescheitert();
    this.#kaufwunschVerwerfen();
    this.refs.addToCartButtonContainer?.refs.addToCartButton.click();
  }

  /** TP: Die neue Variante kam nicht. Nichts senden und das auch sagen. */
  #kaufGescheitert() {
    this.#kaufwunschVerwerfen();

    const meldung = Theme.translations.add_to_cart_error;
    const { addToCartTextError } = this.refs;
    if (addToCartTextError) {
      addToCartTextError.classList.remove('hidden');
      const textNode = addToCartTextError.childNodes[2];
      if (textNode) {
        textNode.textContent = meldung;
      } else {
        addToCartTextError.appendChild(document.createTextNode(meldung));
      }

      // Klick kam aus der klebenden Leiste: Meldung ins Bild holen.
      const { top, bottom } = addToCartTextError.getBoundingClientRect();
      if (top < 0 || bottom > window.innerHeight) addToCartTextError.scrollIntoView({ block: 'center' });
    }
    this.#setLiveRegionText(meldung);

    if (this.#timeout) clearTimeout(this.#timeout);
    this.#timeout = setTimeout(() => {
      addToCartTextError?.classList.add('hidden');
      this.#clearLiveRegionText();
    }, ERROR_MESSAGE_DISPLAY_DURATION);

    this.dispatchEvent(new CartErrorEvent(this.querySelector('form')?.getAttribute('id') || '', meldung));
  }

  /**
   * @param {string} [overrideVariantId]
   * @param {number} [overrideQuantity]
   * @param {Event} [event]
   */
  #processAddToCart(overrideVariantId, overrideQuantity, event) {
    if (this.#legtEin) return;

    const { addToCartTextError } = this.refs;

    if (this.#timeout) clearTimeout(this.#timeout);

    const allAddToCartContainers = /** @type {NodeListOf<AddToCartComponent>} */ (
      this.querySelectorAll('add-to-cart-component')
    );

    if (!overrideVariantId) {
      const anyButtonDisabled = Array.from(allAddToCartContainers).some(
        (container) => container.refs.addToCartButton?.disabled
      );
      if (anyButtonDisabled) return;
    }

    const form = this.querySelector('form');
    if (!form) throw new Error('Product form element missing');

    if (!overrideVariantId && this.refs.quantitySelector?.canAddToCart) {
      const validation = this.refs.quantitySelector.canAddToCart();

      if (!validation.canAdd) {
        for (const container of allAddToCartContainers) {
          container.disable();
        }

        const errorTemplate = this.dataset.quantityErrorMax || '';
        const errorMessage = errorTemplate.replace('{{ maximum }}', validation.maxQuantity?.toString() || '');
        if (addToCartTextError) {
          addToCartTextError.classList.remove('hidden');

          const textNode = addToCartTextError.childNodes[2];
          if (textNode) {
            textNode.textContent = errorMessage;
          } else {
            const newTextNode = document.createTextNode(errorMessage);
            addToCartTextError.appendChild(newTextNode);
          }

          this.#setLiveRegionText(errorMessage);

          if (this.#timeout) clearTimeout(this.#timeout);
          this.#timeout = setTimeout(() => {
            if (!addToCartTextError) return;
            addToCartTextError.classList.add('hidden');
            this.#clearLiveRegionText();
          }, ERROR_MESSAGE_DISPLAY_DURATION);
        }

        setTimeout(() => {
          for (const container of allAddToCartContainers) {
            container.enable();
          }
        }, ERROR_BUTTON_REENABLE_DELAY);

        return;
      }
    }

    const formData = new FormData(form);

    if (overrideVariantId) {
      formData.set('id', overrideVariantId);
    }
    if (overrideQuantity !== undefined) {
      formData.set('quantity', overrideQuantity.toString());
    }

    const cartItemsComponents = document.querySelectorAll('cart-items-component');
    let cartItemComponentsSectionIds = [];
    cartItemsComponents.forEach((item) => {
      if (item instanceof HTMLElement && item.dataset.sectionId) {
        cartItemComponentsSectionIds.push(item.dataset.sectionId);
      }
      formData.append('sections', cartItemComponentsSectionIds.join(','));
    });

    const fetchCfg = fetchConfig('javascript', { body: formData });

    // Doppelklick legte zwei Stueck ein: bis zur Antwort kein zweites Einlegen.
    this.#legtEin = true;
    this.#gesendet = new FormData(form);
    const offline = navigator.onLine === false; // TP: vor dem Senden, danach waere der Ausgang offen

    fetch(Theme.routes.cart_add_url, {
      ...fetchCfg,
      signal: AbortSignal.timeout?.(20000), // sonst bliebe die Sperre bei haengender Anfrage
      headers: {
        ...fetchCfg.headers,
        Accept: 'text/html',
      },
    })
      .then((response) => response.json())
      .then(async (response) => {
        if (response.status) {
          this.#kaufwunschVerwerfen(); // TP: sonst raeumte der naechste Kauf den Grund gleich wieder weg
          this.dispatchEvent(
            new CartErrorEvent(form.getAttribute('id') || '', response.message, response.description, response.errors)
          );

          if (!addToCartTextError) return;
          addToCartTextError.classList.remove('hidden');

          // Reuse the text node if the user is spam-clicking
          const textNode = addToCartTextError.childNodes[2];
          if (textNode) {
            textNode.textContent = response.message;
          } else {
            const newTextNode = document.createTextNode(response.message);
            addToCartTextError.appendChild(newTextNode);
          }

          // Create or get existing error live region for screen readers
          this.#setLiveRegionText(response.message);

          this.#timeout = setTimeout(() => {
            if (!addToCartTextError) return;
            addToCartTextError.classList.add('hidden');

            // Clear the announcement
            this.#clearLiveRegionText();
          }, ERROR_MESSAGE_DISPLAY_DURATION);

          // When we add more than the maximum amount of items to the cart, we need to dispatch a cart update event
          // because our back-end still adds the max allowed amount to the cart.
          this.dispatchEvent(
            new CartAddEvent({}, this.id, {
              didError: true,
              source: 'product-form-component',
              itemCount: Number(formData.get('quantity')) || Number(this.dataset.quantityDefault),
              productId: this.dataset.productId,
            })
          );

          return;
        } else {
          const id = formData.get('id');

          if (addToCartTextError) {
            addToCartTextError.classList.add('hidden');
            addToCartTextError.removeAttribute('aria-live');
          }

          if (!id) throw new Error('Form ID is required');

          // Add aria-live region to inform screen readers that the item was added
          // Get the added text from any add-to-cart button
          const anyAddToCartButton = allAddToCartContainers[0]?.refs.addToCartButton;
          if (anyAddToCartButton) {
            const addedTextElement = anyAddToCartButton.querySelector('.add-to-cart-text--added');
            const addedText = addedTextElement?.textContent?.trim() || Theme.translations.added;

            this.#setLiveRegionText(addedText);

            setTimeout(() => {
              this.#clearLiveRegionText();
            }, SUCCESS_MESSAGE_DISPLAY_DURATION);
          }

          // Fetch the updated cart to get the actual total quantity for this variant
          const cart = await this.#fetchAndUpdateCartQuantity();

          this.dispatchEvent(
            new CartAddEvent(cart ?? undefined, id.toString(), {
              source: 'product-form-component',
              itemCount: Number(formData.get('quantity')) || Number(this.dataset.quantityDefault),
              productId: this.dataset.productId,
              sections: response.sections,
            })
          );
        }
      })
      .catch(async (error) => {
        // Custom-pricing apps can successfully add the item and consume the
        // response body before Horizon reads it. Recover only this narrow case
        // and only when the requested variant is verifiably present in cart.
        const responseBodyWasConsumed = /body.*(?:already read|used|unusable|disturbed|locked)|stream.*already read/i.test(
          error?.message || ''
        );
        if (responseBodyWasConsumed) {
          const id = formData.get('id');
          const cart = await this.#fetchAndUpdateCartQuantity();
          const addedItem = cart?.items?.find((item) => item.variant_id.toString() === id?.toString());

          if (id && addedItem) {
            this.dispatchEvent(
              new CartAddEvent(cart, id.toString(), {
                source: 'product-form-component',
                itemCount: Number(formData.get('quantity')) || Number(this.dataset.quantityDefault),
                productId: this.dataset.productId,
              })
            );
            return;
          }
        }

        console.error(error);
        this.#netzfehlerMelden(error, form.getAttribute('id') || '', offline); // TP
      })
      .finally(() => {
        this.#legtEin = false;
        if (event) {
          cartPerformance.measureFromEvent('add:user-action', event);
        }
      });
  }

  /**
   * TP: wird nicht mehr aufgerufen (kannte nur Variante und Menge, keine
   * Zeilenangaben). Unveraendert gelassen, damit der Abgleich mit Horizon klein bleibt.
   * @param {Array<{variantId: string, quantity: number}>} items
   */
  #processBatchAddToCart(items) {
    if (items.length === 0) return;

    const { addToCartTextError } = this.refs;

    if (this.#timeout) clearTimeout(this.#timeout);

    const cartItemsComponents = document.querySelectorAll('cart-items-component');
    const cartItemComponentsSectionIds = [];
    for (const item of cartItemsComponents) {
      if (item instanceof HTMLElement && item.dataset.sectionId) {
        cartItemComponentsSectionIds.push(item.dataset.sectionId);
      }
    }

    const payload = {
      items: items.map((item) => ({
        id: Number(item.variantId),
        quantity: item.quantity,
      })),
      sections: cartItemComponentsSectionIds.join(','),
    };

    const offline = navigator.onLine === false; // TP

    fetch(Theme.routes.cart_add_url, {
      method: 'POST',
      signal: AbortSignal.timeout?.(20000), // TP: wie der Hauptweg, sonst haengt der Knopf ohne Meldung
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    })
      .then((response) => response.json())
      .then(async (response) => {
        if (response.status) {
          this.dispatchEvent(
            new CartErrorEvent(this.id, response.message, response.description, response.errors)
          );

          if (addToCartTextError) {
            addToCartTextError.classList.remove('hidden');
            const textNode = addToCartTextError.childNodes[2];
            if (textNode) {
              textNode.textContent = response.message;
            } else {
              addToCartTextError.appendChild(document.createTextNode(response.message));
            }
            this.#setLiveRegionText(response.message);

            this.#timeout = setTimeout(() => {
              addToCartTextError.classList.add('hidden');
              this.#clearLiveRegionText();
            }, ERROR_MESSAGE_DISPLAY_DURATION);
          }

          this.dispatchEvent(
            new CartAddEvent({}, this.id, {
              didError: true,
              source: 'product-form-component',
              itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
              productId: this.dataset.productId,
            })
          );
          return;
        }

        if (addToCartTextError) {
          addToCartTextError.classList.add('hidden');
          addToCartTextError.removeAttribute('aria-live');
        }

        const allAddToCartContainers = /** @type {NodeListOf<AddToCartComponent>} */ (
          this.querySelectorAll('add-to-cart-component')
        );
        const anyAddToCartButton = allAddToCartContainers[0]?.refs.addToCartButton;
        if (anyAddToCartButton) {
          const addedTextElement = anyAddToCartButton.querySelector('.add-to-cart-text--added');
          const addedText = addedTextElement?.textContent?.trim() || Theme.translations.added;
          this.#setLiveRegionText(addedText);
          setTimeout(() => this.#clearLiveRegionText(), SUCCESS_MESSAGE_DISPLAY_DURATION);
        }

        const cart = await this.#fetchAndUpdateCartQuantity();

        const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
        this.dispatchEvent(
          new CartAddEvent(cart ?? undefined, this.id, {
            source: 'product-form-component',
            itemCount: totalQuantity,
            productId: this.dataset.productId,
            sections: response.sections,
          })
        );
      })
      .catch((error) => {
        console.error(error);
        this.#netzfehlerMelden(error, this.id, offline); // TP
      });
  }

  /**
   * TP (Pruefung 23.12.2026): Einlegen gescheitert, ohne dass der Shop einen
   * Grund nennt (Netzausfall, 5xx/HTML-Antwort, Zeitueberschreitung). Der Knopf
   * verliert "hinzugefuegt", die vorhandene Fehlerzeile zeigt die Meldung, und
   * die Leiste unten (sticky-add-to-cart.js) bekommt CartErrorEvent statt
   * Erfolg. Es wird nie erneut gesendet. Ging die Anfrage hinaus, kann der Artikel
   * trotz Fehler im Warenkorb liegen: erst dort nachsehen lassen, sonst kauft der
   * Kunde doppelt. "Noch einmal versuchen" nur, wenn das Geraet schon offline war
   * und die Anfrage am Netz scheiterte (TypeError): kam eine Antwort oder lief die
   * Zeit ab, war sie trotz Offline-Anzeige wohl draussen.
   * @param {unknown} error
   * @param {string} sourceId
   * @param {boolean} offline
   */
  #netzfehlerMelden(error, sourceId, offline) {
    this.#kaufwunschVerwerfen(); // ein wartender Klick raeumte die Meldung gleich wieder weg
    const t = /** @type {Record<string, string | undefined>} */ (Theme.translations ?? {});
    const meldung =
      (offline && error instanceof TypeError
        ? t.tp_warenkorb_netzfehler_hinzufuegen
        : t.tp_warenkorb_zeitueberschreitung_hinzufuegen) ||
      'Der Shop antwortet gerade nicht. Bitte sehen Sie im Warenkorb nach, ob der Artikel dort liegt, bevor Sie noch einmal klicken.';

    for (const container of /** @type {NodeListOf<AddToCartComponent>} */ (
      this.querySelectorAll('add-to-cart-component')
    )) {
      container.refs?.addToCartButton?.removeAttribute('data-added');
    }

    const { addToCartTextError } = this.refs;
    if (addToCartTextError) {
      addToCartTextError.classList.remove('hidden');
      const textNode = addToCartTextError.childNodes[2];
      if (textNode) {
        textNode.textContent = meldung;
      } else {
        addToCartTextError.appendChild(document.createTextNode(meldung));
      }
      // Tipp kam aus der Leiste unten: Meldung ins Bild holen.
      const { top, bottom } = addToCartTextError.getBoundingClientRect();
      if (top < 0 || bottom > window.innerHeight) addToCartTextError.scrollIntoView({ block: 'center' });
      if (this.#timeout) clearTimeout(this.#timeout);
      this.#timeout = setTimeout(() => {
        addToCartTextError.classList.add('hidden');
        this.#clearLiveRegionText();
      }, ERROR_MESSAGE_DISPLAY_DURATION);
    }
    this.#setLiveRegionText(meldung);
    this.dispatchEvent(new CartErrorEvent(sourceId, meldung, undefined, undefined));
  }

  /**
   * Updates the quantity label with the current cart quantity
   * @param {number} cartQty - The quantity in cart
   */
  #updateQuantityLabel(cartQty) {
    const quantityLabel = this.refs.quantityLabelCartCount;
    if (quantityLabel) {
      const inCartText = quantityLabel.textContent?.match(/\((\d+)\s+(.+)\)/);
      if (inCartText && inCartText[2]) {
        quantityLabel.textContent = `(${cartQty} ${inCartText[2]})`;
      }

      // Show/hide based on quantity
      quantityLabel.classList.toggle('hidden', cartQty === 0);
    }
  }

  /**
   * @param {*} text
   */
  #setLiveRegionText(text) {
    const liveRegion = this.refs.liveRegion;
    liveRegion.textContent = text;
  }

  #clearLiveRegionText() {
    const liveRegion = this.refs.liveRegion;
    liveRegion.textContent = '';
  }

  /**
   * Morphs or removes/adds an element based on current and new element states
   * @param {Element | null | undefined} currentElement - The current element in the DOM
   * @param {Element | null | undefined} newElement - The new element from the server response
   * @param {Element | null} [insertReferenceElement] - Element to insert before if adding new element
   */
  #morphOrUpdateElement(currentElement, newElement, insertReferenceElement = null) {
    if (currentElement && newElement) {
      morph(currentElement, newElement);
    } else if (currentElement && !newElement) {
      currentElement.remove();
    } else if (!currentElement && newElement && insertReferenceElement) {
      insertReferenceElement.insertAdjacentElement('beforebegin', /** @type {Element} */ (newElement.cloneNode(true)));
    }
  }

  /**
   * @param {VariantUpdateEvent} event
   */
  #onVariantUpdate = async (event) => {
    if (event.detail.data.newProduct) {
      this.dataset.productId = event.detail.data.newProduct.id;
    } else if (event.detail.data.productId !== this.dataset.productId) {
      return;
    }

    const { variantId } = this.refs;
    variantId.value = event.detail.resource?.id ?? '';

    // TP: Erst wenn alle Empfaenger dieses Ereignisses fertig sind, gilt der Wechsel
    // als abgeschlossen. Die Mengenhilfe (blocks/tp-zubehoer-menge.liquid) rechnet
    // per setTimeout(0) nach; der Timer aus dem Microtask kommt sicher danach.
    queueMicrotask(() => {
      clearTimeout(this.#wechselTimer);
      this.#wechselTimer = setTimeout(() => this.#wechselFertig());
    });

    const { addToCartButtonContainer: currentAddToCartButtonContainer, acceleratedCheckoutButtonContainer } = this.refs;
    const currentAddToCartButton = currentAddToCartButtonContainer?.refs.addToCartButton;

    // Update state and text for add-to-cart button
    if (!currentAddToCartButtonContainer || (!currentAddToCartButton && !acceleratedCheckoutButtonContainer)) return;

    // Update the button state
    if (event.detail.resource == null || event.detail.resource.available == false) {
      currentAddToCartButtonContainer.disable();
    } else {
      currentAddToCartButtonContainer.enable();
    }

    const newAddToCartButton = event.detail.data.html.querySelector('product-form-component [ref="addToCartButton"]');
    if (newAddToCartButton && currentAddToCartButton) {
      morph(currentAddToCartButton, newAddToCartButton);
    }

    if (acceleratedCheckoutButtonContainer) {
      if (event.detail.resource == null || event.detail.resource.available == false) {
        acceleratedCheckoutButtonContainer?.setAttribute('hidden', 'true');
      } else {
        acceleratedCheckoutButtonContainer?.removeAttribute('hidden');
      }
    }

    // Set the data attribute for the product variant media if it exists
    if (event.detail.resource) {
      const productVariantMedia = event.detail.resource.featured_media?.preview_image?.src;
      if (productVariantMedia) {
        this.refs.addToCartButtonContainer?.setAttribute(
          'data-product-variant-media',
          productVariantMedia + '&width=100'
        );
      }
    }

    // Check if quantity rules, price-per-item, or add-to-cart are appearing/disappearing (causes layout shift)
    const {
      quantityRules,
      pricePerItem,
      quantitySelector,
      productFormButtons,
      quantityLabel,
      quantitySelectorWrapper,
    } = this.refs;

    // Update quantity selector's min/max/step attributes and cart quantity for the new variant
    const newQuantityInput = /** @type {HTMLInputElement | null} */ (
      event.detail.data.html.querySelector('quantity-selector-component input[ref="quantityInput"]')
    );

    if (quantitySelector?.updateConstraints && newQuantityInput) {
      // TP: Bei ausverkaufter Startvariante ist das Feld gesperrt und fehlte sonst in
      // den Formulardaten (Shopify legt dann 1 ein). Die Warenkorbmenge zaehlt fuer das Maximum.
      const { quantityInput } = quantitySelector.refs;
      quantityInput.disabled = newQuantityInput.disabled;
      quantityInput.dataset.cartQuantity = newQuantityInput.dataset.cartQuantity ?? '0';
      quantitySelector.updateConstraints(newQuantityInput.min, newQuantityInput.max || null, newQuantityInput.step);
    }

    const newQuantityRules = event.detail.data.html.querySelector('.quantity-rules');
    const isQuantityRulesChanging = !!quantityRules !== !!newQuantityRules;

    const newPricePerItem = event.detail.data.html.querySelector('price-per-item');
    const isPricePerItemChanging = !!pricePerItem !== !!newPricePerItem;

    if ((isQuantityRulesChanging || isPricePerItemChanging) && quantitySelector) {
      // Store quantity value before morphing entire container
      const currentQuantityValue = quantitySelector.getValue?.();

      const newProductFormButtons = event.detail.data.html.querySelector('.product-form-buttons');

      if (productFormButtons && newProductFormButtons) {
        morph(productFormButtons, newProductFormButtons);

        // Get the NEW quantity selector after morphing and update its constraints
        const newQuantityInputElement = /** @type {HTMLInputElement | null} */ (
          event.detail.data.html.querySelector('quantity-selector-component input[ref="quantityInput"]')
        );

        if (this.refs.quantitySelector?.updateConstraints && newQuantityInputElement && currentQuantityValue) {
          // Temporarily set the old value so updateConstraints can snap it properly
          this.refs.quantitySelector.setValue(currentQuantityValue);
          // updateConstraints will snap to valid increment if needed
          this.refs.quantitySelector.updateConstraints(
            newQuantityInputElement.min,
            newQuantityInputElement.max || null,
            newQuantityInputElement.step
          );
        }
      }
    } else {
      // Update elements individually when layout isn't changing
      /** @type {Array<[string, HTMLElement | undefined, HTMLElement | undefined]>} */
      const morphTargets = [
        ['.quantity-label', quantityLabel, quantitySelector],
        ['.quantity-rules', quantityRules, this.refs.productFormButtons],
        ['price-per-item', pricePerItem, quantitySelectorWrapper],
      ];

      for (const [selector, currentElement, fallback] of morphTargets) {
        this.#morphOrUpdateElement(currentElement, event.detail.data.html.querySelector(selector), fallback);
      }
    }

    // Morph volume pricing if it exists
    const currentVolumePricing = this.refs.volumePricing;
    const newVolumePricing = event.detail.data.html.querySelector('volume-pricing');
    this.#morphOrUpdateElement(currentVolumePricing, newVolumePricing, this.refs.productFormButtons);

    const hasB2BFeatures =
      quantityRules || newQuantityRules || pricePerItem || newPricePerItem || currentVolumePricing || newVolumePricing;

    if (!hasB2BFeatures) return;

    // Fetch and update cart quantity for the new variant
    await this.#fetchAndUpdateCartQuantity();
  };

  /** @param {import('./events').VariantSelectedEvent} _event */
  #onVariantSelected = (_event) => {
    this.#variantChangeInProgress = true;
    // TP: Ein gemerkter Klick galt der vorigen Auswahl, nicht dieser.
    clearTimeout(this.#wechselTimer);
    this.#kaufwunschVerwerfen();
    this.#neuLaden = undefined;
  };

  /**
   * TP: Auswahl und Formular passen nicht zusammen, deshalb bleibt der Kauf
   * gesperrt; der naechste Klick laedt die Variante neu. Haengt der Abruf nur,
   * laeuft er weiter, und ein gemerkter Klick wartet seine Zeit ab.
   * @param {CustomEvent<{productId?: string, haengt: boolean, neuLaden: () => void}>} event
   */
  #onVarianteLadefehler = (event) => {
    if (!this.#variantChangeInProgress || event.detail.productId !== this.dataset.productId) return;
    this.#neuLaden = event.detail.neuLaden;
    if (this.#kaufwunsch && !event.detail.haengt) this.#kaufGescheitert();
  };
}

if (!customElements.get('product-form-component')) {
  customElements.define('product-form-component', ProductFormComponent);
}
