import { QuantitySelectorComponent } from '@theme/component-quantity-selector';

/**
 * A custom element that allows the user to select a quantity in the cart.
 * Extends QuantitySelectorComponent but uses absolute max limits instead of effective max.
 * Semantics: "What should the total quantity BE in the cart" vs "How many to ADD to cart"
 *
 * @extends {QuantitySelectorComponent}
 */
class CartQuantitySelectorComponent extends QuantitySelectorComponent {
  /**
   * Was der Kunde ins Feld getippt hat und noch nicht gemeldet ist, sonst null.
   * feld ist der Name updates[<Zeilen-Key>]: Verschieben sich die Zeilen, gehoert
   * dieses Element nach dem Neuzeichnen zu einem anderen Artikel (morph.js ordnet
   * die Zeilen nach Position zu).
   * @type {{ feld: string, menge: string } | null}
   */
  #getippt = null;

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener('input', this.#merken);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener('input', this.#merken);
  }

  #merken = () => {
    const { name, value } = this.refs.quantityInput;
    this.#getippt = { feld: name, menge: value };
  };

  /**
   * Feld verlassen: nur melden, was der Kunde getippt hat. Ohne Eingabe keine
   * Anfrage, sie sperrte sonst den ganzen Warenkorb bis zur Antwort. Der Wert im
   * Feld allein taugt nicht als Massstab: Die Antwort auf eine andere Zeile setzt
   * ihn auf den alten Serverstand zurueck, waehrend die eigene Aenderung noch laeuft.
   * @param {Event} event
   */
  setQuantity(event) {
    const getippt = this.#getippt;
    this.#getippt = null;
    // Im Zweifel verwerfen: Die Menge darf nie beim Nachbarartikel landen.
    if (getippt?.feld !== this.refs.quantityInput.name) return;
    this.refs.quantityInput.value = getippt.menge;
    super.setQuantity(event);
  }

  onQuantityChange() {
    this.#getippt = null;
    super.onQuantityChange();
  }

  /**
   * Gets the effective maximum value for cart quantity selector
   * Cart page: uses absolute max (how much can be in cart total)
   * @returns {number | null} The effective max, or null if no max
   */
  getEffectiveMax() {
    const { max } = this.getCurrentValues();
    return max; // Cart uses absolute max, not max minus cart quantity
  }

  /**
   * Updates button states based on current value and limits
   * Cart buttons are always managed client-side, never server-disabled
   */
  updateButtonStates() {
    const { minusButton, plusButton } = this.refs;
    const { min, value } = this.getCurrentValues();
    const effectiveMax = this.getEffectiveMax();

    // Cart buttons are always dynamically managed
    minusButton.disabled = value <= min;
    plusButton.disabled = effectiveMax !== null && value >= effectiveMax;
  }
}

if (!customElements.get('cart-quantity-selector-component')) {
  customElements.define('cart-quantity-selector-component', CartQuantitySelectorComponent);
}
