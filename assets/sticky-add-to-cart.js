import { Component } from '@theme/component';
import { ThemeEvents, QuantitySelectorUpdateEvent } from '@theme/events';
import { morph } from '@theme/morph';
import { onAnimationEnd } from '@theme/utilities';

/**
 * @typedef {Object} ProductVariant
 * @property {string|number} [id] - Variant ID
 * @property {string} [title] - Variant title
 * @property {string} [name] - Variant name
 * @property {boolean} [available] - Whether variant is available
 * @property {Object} [featured_media] - Featured media object
 * @property {Object} [featured_media.preview_image] - Preview image data
 * @property {string} [featured_media.preview_image.src] - Image source URL
 * @property {string} [featured_media.alt] - Alt text for the image
 */

/**
 * @typedef {HTMLElement & {
 *   source: Element,
 *   destination: Element,
 *   useSourceSize: string | boolean
 * }} FlyToCart
 */

/**
 * @typedef {Object} StickyAddToCartRefs
 * @property {HTMLElement} stickyBar - The floating bar container
 * @property {HTMLButtonElement} addToCartButton - Sticky bar's button
 * @property {HTMLElement} quantityDisplay - Quantity display container
 * @property {HTMLElement} quantityNumber - Quantity number element
 * @property {HTMLImageElement} productImage - Product image element
 * @property {HTMLButtonElement} [musterButton] - Muster-Knopf der Leiste (nur mit Muster-Knopf auf der Seite)
 */

/**
 * A custom element that manages a sticky add-to-cart bar.
 * Shows when the main buy buttons scroll out of view.
 *
 * @extends {Component<StickyAddToCartRefs>}
 */
class StickyAddToCartComponent extends Component {
  requiredRefs = ['stickyBar', 'addToCartButton', 'quantityDisplay', 'quantityNumber'];

  /** @type {IntersectionObserver | null} */
  #buyButtonsIntersectionObserver = null;

  /** @type {IntersectionObserver | null} */
  #mainBottomObserver = null;

  /** @type {number | undefined} */
  #resetTimeout;

  /** @type {boolean} */
  #isStuck = false;

  /** @type {number | null} */
  #animationTimeout = null;

  /** @type {AbortController} */
  #abortController = new AbortController();

  /** @type {HTMLButtonElement | null} */
  #targetAddToCartButton = null;

  /** @type {number} */
  #currentQuantity = 1;

  /** @type {boolean} */
  #hiddenByBottom = false;

  /** Platz in px, den die Leiste am Handy unter dem Seitenfuss freihaelt */
  #platzUnten = 0;

  /** @type {MutationObserver | null} */
  #targetStateObserver = null;

  /** @type {MutationObserver | null} */
  #musterObserver = null;

  /**
   * Der Kaufweg-Anker (Kaufblock, Paket-Rechner oder .tp-kaufweg), an dem sich
   * das Ein- und Ausblenden orientiert.
   * @type {Element | null}
   */
  #anchorElement = null;

  /**
   * false, solange der Rechner seinen Kaufbutton verbirgt (keine gueltige
   * Laenge bzw. keine gueltigen Masse). Dann bleibt auch die Leiste aus.
   * @type {boolean}
   */
  #targetUsable = true;

  /** Einfass-Konfigurator, an dessen Massfeldern die Leiste schon lauscht. */
  #ekKaufweg = null;

  /**
   * Beschriftung des Leistenknopfs, bevor sie fuer Paketware umgeschrieben wurde
   * ("Fläche eintragen" bzw. "In den Warenkorb", Issue 3118). null: nichts umgeschrieben.
   * @type {string | null}
   */
  #paketKnopfText = null;

  /** @type {{ target: HTMLButtonElement, sourceIds: string[], productForm: HTMLElement | null, productId: string | null, packageVariantId: string | null } | null} */
  #pendingCartAdd = null;

  /** @type {number | undefined} */
  #pendingCartAddTimeout;

  connectedCallback() {
    super.connectedCallback();

    this.#setupIntersectionObserver();

    const { signal } = this.#abortController;
    const target = this.closest('.shopify-section');
    target?.addEventListener(ThemeEvents.variantUpdate, this.#handleVariantUpdate, { signal });
    target?.addEventListener(ThemeEvents.variantSelected, this.#handleVariantSelected, { signal });
    // Rechner-Seiten haben keinen variant-picker: der Farbwaehler meldet den
    // Wechsel ueber tp:farbe-wechsel (blocks/color-swatch-picker.liquid).
    document.addEventListener('tp:farbe-wechsel', () => this.#syncTargetState(), { signal });
    document.addEventListener('tp:galerie-aktualisiert', (event) => {
      if (String(event.detail?.productId) !== this.dataset.productId) return;
      this.#syncGalleryImage();
      this.dataset.currentVariantId = event.detail.variantId;
      this.dataset.variantAvailable = String(event.detail.available);
      if (!this.closest('.shopify-section')?.querySelector('.tp-kaufweg')) {
        const label = this.querySelector('.sticky-add-to-cart__variant');
        if (label) label.textContent = event.detail.color;
      }
    }, { signal });

    document.addEventListener(ThemeEvents.cartUpdate, this.#handleCartAddComplete, { signal });
    document.addEventListener(ThemeEvents.cartError, this.#handleCartAddComplete, { signal });
    document.addEventListener(ThemeEvents.quantitySelectorUpdate, this.#handleQuantityUpdate, { signal });

    window.addEventListener('scroll', this.#handleScroll, { signal, passive: true });
    window.addEventListener('resize', this.#handleScroll, { signal, passive: true });

    this.#getInitialQuantity();
    this.#setupMusterObserver();
  }

  /** @type {number} */
  #scrollRaf = 0;

  /** Scroll und Groessenaenderung: Leiste einmal je Frame nachfuehren */
  #handleScroll = () => {
    if (this.#scrollRaf) return;
    this.#scrollRaf = requestAnimationFrame(() => {
      this.#scrollRaf = 0;
      this.#leisteNachfuehren();
    });
  };

  /** Zeigt oder verbirgt die Leiste nach der einen Regel aus #leisteZeigen. */
  #leisteNachfuehren() {
    if (!this.#anchorElement || !this.refs.stickyBar) return;
    const soll = this.#leisteZeigen(this.#anchorElement.getBoundingClientRect());
    if (this.#hiddenByBottom && this.#amHandy()) this.#hiddenByBottom = false;
    this.#platzAmSeitenende();
    if (soll && !this.#isStuck && !this.#hiddenByBottom) {
      this.#showStickyBar();
    } else if (!soll && this.#isStuck) {
      this.#hiddenByBottom = false;
      this.#hideStickyBar();
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#buyButtonsIntersectionObserver?.disconnect();
    this.#mainBottomObserver?.disconnect();
    this.#targetStateObserver?.disconnect();
    this.#musterObserver?.disconnect();
    this.#abortController.abort();
    this.#clearPendingCartAdd();
    if (this.#animationTimeout) {
      clearTimeout(this.#animationTimeout);
    }
  }

  /**
   * Sets up the IntersectionObserver to watch the buy buttons visibility
   */
  #setupIntersectionObserver() {
    // Paketprodukte rendern keinen Standard-Kaufblock mehr, weil dort der
    // Paket-Rechner der einzige Kaufweg ist (siehe blocks/buy-buttons.liquid).
    // Er uebernimmt deshalb beide Rollen des Kaufblocks: Scroll-Anker fuer das
    // Ein- und Ausblenden der Leiste und Ziel des Sticky-Buttons. Ohne diesen
    // Rueckfall bliebe die Sticky-Leiste auf genau den Produkten aus, auf
    // denen sie mobil am meisten traegt.
    // Dritter Fall (Rollenware-Rechner, Einfass-Konfigurator): Root .tp-kaufweg
    // mit Button [data-add-to-cart]. Dort ist der Kaufblock im Template
    // deaktiviert, der Rechner ist der einzige Kaufweg.
    const productForm = this.#getProductForm();
    const buyButtonsBlock =
      productForm?.closest('.buy-buttons-block') ?? this.#getPackageSelector() ?? this.#getKaufweg();
    if (!buyButtonsBlock) return;
    this.#anchorElement = buyButtonsBlock;

    // In themes migrated from 2.0, the footer element doesn't exist
    const footer = document.querySelector('footer') ?? document.querySelector('[class*="footer-group"]');
    if (!footer) return;

    // Observer for buy buttons visibility
    // Eine Regel (Shop Next Level, Runde 2): Leiste zeigen, sobald der
    // Hauptkaufknopf nicht im Bild ist - oberhalb wie unterhalb -, verbergen,
    // solange er sichtbar ist. Die Entscheidung trifft #leisteNachfuehren;
    // der Observer und der Scroll-Handler stossen sie nur an.
    this.#buyButtonsIntersectionObserver = new IntersectionObserver((entries) => {
      if (!entries[0]) return;
      this.#leisteNachfuehren();
    });

    // Observer for footer visibility - hides sticky bar at page bottom
    this.#mainBottomObserver = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (!entry) return;

        // Am Handy bleibt die Leiste bis zum Seitenende stehen (Issue 3016,
        // Inhaber 2026-12-14); den Platz dafuer haelt #platzAmSeitenende frei.
        if (this.#amHandy()) {
          if (this.#hiddenByBottom) {
            this.#hiddenByBottom = false;
            this.#leisteNachfuehren();
          }
          return;
        }

        if (entry.isIntersecting && this.#isStuck) {
          this.#hiddenByBottom = true;
          this.#hideStickyBar();
        } else if (!entry.isIntersecting && this.#hiddenByBottom) {
          // Footer out of view - check if we should show sticky bar again
          const rect = buyButtonsBlock.getBoundingClientRect();
          // Only show if buy buttons are above the viewport (scrolled past)
          if (this.#leisteZeigen(rect)) {
            this.#hiddenByBottom = false;
            this.#showStickyBar();
          }
        }
      },
      {
        rootMargin: '200px 0px 0px 0px',
      }
    );

    this.#buyButtonsIntersectionObserver.observe(buyButtonsBlock);
    this.#mainBottomObserver.observe(footer);
    this.#setTargetAddToCartButton(this.#getTargetAddToCartButton());
  }

  /**
   * Der Rechner-Kaufweg (Rollenware-Rechner, Einfass-Konfigurator), sofern die
   * Seite einen hat.
   * @returns {HTMLElement | null}
   */
  #getKaufweg() {
    const sectionElement = this.closest('.shopify-section');
    return sectionElement?.querySelector('.tp-kaufweg') ?? null;
  }

  /**
   * Merkt sich den Zielbutton und spiegelt bei Rechner-Buttons dessen
   * hidden/disabled-Zustand auf die Leiste. Der Rechner verbirgt seinen Button,
   * solange keine gueltige Laenge eingegeben ist, und sperrt ihn waehrend des
   * Warenkorb-Aufrufs (inFlight). Ohne Spiegelung wuerde die Leiste einen
   * Klick anbieten, den der Rechner stillschweigend verwirft.
   * @param {HTMLButtonElement | null} button
   */
  #setTargetAddToCartButton(button) {
    if (button === this.#targetAddToCartButton && this.#targetStateObserver) return;
    this.#targetAddToCartButton = button;
    this.#targetStateObserver?.disconnect();
    this.#targetStateObserver = null;
    this.#targetUsable = true;

    if (!button || !button.closest('.tp-kaufweg')) {
      // Paketware (Issue 3031): Paketzahl und Gesamtpreis des Paket-Rechners
      // beobachten, damit die Leiste beiden folgt. Knopfzustand und
      // Beschriftung bleiben wie bisher beim Sticky-Button selbst.
      const paket = button?.closest('.tp-paket-auswahl');
      const felder = paket
        ? ['[data-total-display]', '[data-package-display]', '[data-package-word]', '[data-need-display]']
            .map((selector) => paket.querySelector(selector))
            .filter(Boolean)
        : [];
      if (felder.length) {
        this.#targetStateObserver = new MutationObserver(() => this.#syncGesamtpreis());
        for (const feld of felder) {
          this.#targetStateObserver.observe(feld, { childList: true, characterData: true, subtree: true });
        }
      }
      this.#syncTargetState();
      return;
    }

    this.#targetStateObserver = new MutationObserver(() => this.#syncTargetState());
    this.#targetStateObserver.observe(button, {
      attributes: true,
      attributeFilter: ['hidden', 'disabled', 'aria-disabled'],
      childList: true,
      characterData: true,
      subtree: true,
    });
    // Breite und Laenge aendern das Stueck, nicht zwingend den Button. Der
    // Rollenware-Rechner meldet es als data-tp-breite/-laenge am Kaufweg.
    const kaufweg = button.closest('.tp-kaufweg');
    if (kaufweg) {
      this.#targetStateObserver.observe(kaufweg, {
        attributes: true,
        attributeFilter: ['data-tp-breite', 'data-tp-laenge', 'data-tp-ek-vorbelegt'],
      });
      // Der Einfass-Konfigurator meldet seine Masse nicht am Kaufweg: Eingaben
      // direkt hoeren, damit "Masse eingeben" zum Feldzustand passt.
      if ((kaufweg.hasAttribute('data-tp-ek') || kaufweg.hasAttribute('data-tp-lz')) && this.#ekKaufweg !== kaufweg) {
        this.#ekKaufweg = kaufweg;
        kaufweg.addEventListener('input', () => this.#syncTargetState(), { signal: this.#abortController.signal });
      }
      // Der Preis selbst: Konfigurator ([data-rechnung]) bzw. Rollenware ([data-total]).
      const preisfeld = kaufweg.querySelector('[data-rechnung]') ?? kaufweg.querySelector('[data-total]');
      if (preisfeld) {
        this.#targetStateObserver.observe(preisfeld, {
          attributes: true,
          attributeFilter: ['hidden'],
          childList: true,
          characterData: true,
          subtree: true,
        });
      }
      // Wechsel zu einer Anfrage-Form verbirgt nur den Konfigurator, nicht den Knopf.
      const konfig = kaufweg.querySelector('[data-konfig]');
      if (konfig) this.#targetStateObserver.observe(konfig, { attributes: true, attributeFilter: ['hidden'] });
    }
    this.#syncTargetState();
  }

  /**
   * Uebertraegt hidden/disabled und die Beschriftung des Rechner-Buttons auf
   * den Sticky-Button. Ist der Rechner-Button verborgen, verschwindet die
   * Leiste; sie kommt wieder, sobald eine gueltige Eingabe vorliegt und der
   * Kaufweg oberhalb des Viewports liegt.
   */
  #syncTargetState() {
    const target = this.#targetAddToCartButton;
    const { addToCartButton } = this.refs;
    if (!addToCartButton) return;

    this.#syncGesamtpreis();

    if (!target || !target.closest('.tp-kaufweg')) {
      this.#targetUsable = true;
      return;
    }

    const unvollstaendig = this.#targetIncomplete(target);
    // Fehlt dem Konfigurator ein Mass, ist sein Knopf verborgen; die Leiste
    // bleibt trotzdem und fuehrt zum Feld (w-376).
    const usable = !target.hidden || unvollstaendig;
    addToCartButton.disabled = !unvollstaendig && this.#targetBlocked(target);
    // Seiten mit Aufklappzeilen: der Schritt zum Massfeld ist dunkel, Rot bleibt dem Kauf
    // (snippets/tp-klappzeile-kopf) - wie der Knopf im Kaufbereich.
    if (unvollstaendig && target.closest('[data-tp-klappweg]')) addToCartButton.setAttribute('data-tp-schritt', '');
    else addToCartButton.removeAttribute('data-tp-schritt');

    const label = addToCartButton.querySelector('.add-to-cart-text__content > span');
    if (label) {
      const text = (target.textContent || '').trim();
      let soll = target.closest('[data-tp-ek]') ? 'Maße eingeben' : 'Länge eingeben';
      if (unvollstaendig) {
        // Meterware: die Rollenbreite ist immer gewaehlt (data-tp-breite am
        // Kaufweg gesetzt), es fehlt nur die Laenge. Raummass ohne Breite und
        // der Konfigurator brauchen beide Masse.
        const nurLaenge = !target.closest('[data-tp-ek]') && Boolean(target.closest('.tp-kaufweg')?.getAttribute('data-tp-breite'));
        // Nur vorbelegtes Einstiegsmass (Felder sind gefuellt, der Konfigurator
        // zeigt schon "In den Warenkorb"): "Maße prüfen" statt "Maße eingeben",
        // damit Leiste und Knopf im Text sich nicht widersprechen.
        const vorbelegt = Boolean(target.closest('[data-tp-ek]')?.hasAttribute('data-tp-ek-vorbelegt'));
        soll = target.closest('[data-tp-lz]') ? 'Länge eingeben' : nurLaenge ? 'Länge eingeben' : vorbelegt ? 'Maße prüfen' : 'Maße eingeben';
      } else if (usable && text) {
        soll = text;
      }
      // Gleiche Schrift nicht neu schreiben: Beim Tipp direkt aus dem Massfeld meldet
      // Safari sonst keinen Klick.
      if (label.textContent !== soll) label.textContent = soll;
    }

    // Der Variantenpreis passt auf Rechner-Seiten nicht zur Bestellung: im
    // Raummass gilt die Wunschmass-Variante (89 €/m²), die Leiste nennt aber
    // die Rollenvariante (65,90 €/m²); der Einfass-Konfigurator fuehrt den
    // Preis je 0,01 m² (0,89 €), den snippets/price.liquid ausserhalb der
    // Produktkarte nicht umrechnet. Deshalb steht hier der Gesamtpreis des
    // Rechners ([data-total]); beim Konfigurator bleibt dieses Feld aus, sein
    // Gesamtpreis kommt am Handy ueber #syncGesamtpreis.
    const priceElement = this.querySelector('.sticky-add-to-cart__price');
    if (priceElement) {
      const kaufweg = target.closest('.tp-kaufweg');
      const total = kaufweg?.querySelector('[data-total]');
      const totalText = (total?.textContent || '').trim();
      if (target.closest('[data-tp-ek], [data-tp-lz]') || !usable || !totalText || totalText === '–') {
        priceElement.style.display = 'none';
      } else {
        priceElement.textContent = totalText;
        priceElement.style.display = '';
      }
    }

    this.#syncRechnerVariantLine(target);
    this.#syncGalleryImage();

    this.#targetUsable = usable;
    if (!usable) {
      if (this.#isStuck) this.#hideStickyBar();
    } else if (!this.#isStuck && !this.#hiddenByBottom && this.#anchorElement) {
      const rect = this.#anchorElement.getBoundingClientRect();
      if (this.#leisteZeigen(rect)) this.#showStickyBar();
    }

    this.#updateButtonText();
  }

  /**
   * Gesamtpreis in der Leiste am Handy (sections/product-information.liquid
   * zeigt ihn nur dort und blendet dafuer den Preis der Leiste aus). Es ist
   * genau der Text, den der Rechner anzeigt - hier wird nichts gerechnet.
   * Ohne gueltige Eingabe bleibt die Leiste wie ohne diesen Zusatz. Paketware
   * blieb bis 12/2026 beim m²-Preis (Entscheidung 26.11.2026); seit Issue
   * 3031 zeigt sie nach einer Eingabe im Paket-Rechner dessen Gesamtpreis und
   * darunter dessen Paketzahl, im Ruhezustand (1 Paket, keine Flaeche)
   * weiter den m²-Preis.
   */
  #syncGesamtpreis() {
    const feld = this.querySelector('.sticky-add-to-cart__gesamt');
    const wert = this.querySelector('.sticky-add-to-cart__gesamt-wert');
    if (!feld || !wert) return;
    const paket = this.#paketGesamtpreis(this.#targetAddToCartButton);
    const text = paket ? paket.preis : this.#rechnerGesamtpreis(this.#targetAddToCartButton);
    if (wert.textContent !== text) wert.textContent = text;
    const zusatz = this.querySelector('.sticky-add-to-cart__gesamt-zusatz');
    const zusatzText = paket ? paket.pakete : '';
    if (zusatz && zusatz.textContent !== zusatzText) zusatz.textContent = zusatzText;
    // Nur fuer Paketware: das Handy-Layout der Leiste (Knopf zweizeilig)
    // haengt an diesem Merkmal, Rollenware und Konfigurator bleiben unberuehrt.
    if (paket) feld.setAttribute('data-paket', '');
    else feld.removeAttribute('data-paket');
    feld.hidden = !text;
    this.#syncPaketKnopfText();
  }

  /**
   * Paketware im Ruhezustand (keine Flaeche genannt, 1 Paket): das Feld des
   * Paket-Rechners, sonst null. Dort bietet die Leiste keinen Kauf an: ein Klick
   * legte sonst still 1 Paket ab, obwohl der Kunde seine Flaeche nie genannt hat
   * (Issue 3118, Durchlauf 3002).
   * @param {HTMLButtonElement | null} target - Kaufbutton des Paket-Rechners
   * @returns {HTMLInputElement | null}
   */
  #paketFlaechenFeld(target) {
    const paket = target?.closest('.tp-paket-auswahl');
    if (!paket || this.#paketGesamtpreis(target)) return null;
    return /** @type {HTMLInputElement | null} */ (paket.querySelector('input[id^="tp-sqm-input"]'));
  }

  /**
   * Knopftext der Leiste bei Paketware: im Ruhezustand des Rechners "Fläche eintragen"
   * (Issue 3118), sonst das kuerzere "In den Warenkorb", das auch bei 360 px neben
   * Gesamtpreis und "Muster" einzeilig bleibt. Andere Texte (z. B. nicht lieferbar)
   * und alle anderen Produktarten behalten die Beschriftung des Themes.
   */
  #syncPaketKnopfText() {
    const label = this.refs?.addToCartButton?.querySelector('.add-to-cart-text__content > span');
    if (!label) return;
    const ziel = this.#targetAddToCartButton;
    const original = this.#paketKnopfText ?? label.textContent;
    /** @type {string | null} */
    let soll = null;
    if (ziel?.closest('.tp-paket-auswahl')) {
      if (this.#paketFlaechenFeld(ziel)) soll = 'Fläche eintragen';
      else if (original === 'In den Warenkorb legen') soll = 'In den Warenkorb';
    }
    if (soll !== null) {
      if (this.#paketKnopfText === null) this.#paketKnopfText = original;
      if (label.textContent !== soll) label.textContent = soll;
    } else if (this.#paketKnopfText !== null) {
      label.textContent = this.#paketKnopfText;
      this.#paketKnopfText = null;
    }
  }

  /**
   * Paketware: angezeigter Gesamtpreis und Paketzahl des Paket-Rechners
   * (blocks/paket-auswahl.liquid), woertlich uebernommen - hier wird nichts
   * gerechnet. Im Ruhezustand des Rechners (keine Flaeche genannt, 1 Paket)
   * null: dann bleibt die Leiste beim m²-Preis.
   * @param {HTMLButtonElement | null} target - Kaufbutton des Paket-Rechners
   * @returns {{ preis: string, pakete: string } | null}
   */
  #paketGesamtpreis(target) {
    const paket = target?.closest('.tp-paket-auswahl');
    if (!paket) return null;
    const lesen = (/** @type {string} */ selector) => (paket.querySelector(selector)?.textContent || '').trim();
    const preis = lesen('[data-total-display]');
    const anzahl = lesen('[data-package-display]');
    const bedarf = lesen('[data-need-display]');
    if (!preis || preis === '–' || !anzahl || anzahl === '–') return null;
    if (anzahl === '1' && (!bedarf || bedarf === '–')) return null;
    // "Originalpakete" des Rechners passt nicht in die schmale Infospalte
    // (390 px: "12 Originalpak..."); die Leiste nennt dasselbe kurz "Pakete".
    const wort = lesen('[data-package-word]').replace(/^Originalp/, 'P');
    return { preis, pakete: `${anzahl} ${wort}`.trim() };
  }

  /**
   * @param {HTMLButtonElement | null} target - Kaufbutton des Rechners
   * @returns {string} angezeigter Gesamtpreis des Rechners oder ''
   */
  #rechnerGesamtpreis(target) {
    const kaufweg = target?.closest('.tp-kaufweg');
    if (!kaufweg) return '';
    let feld;
    if (kaufweg.hasAttribute('data-tp-lz')) {
      // Laeufer-Zuschnitt: Preisblock steht nur bei gueltiger Eingabe (nicht verborgen).
      const rechnung = kaufweg.querySelector('[data-rechnung]');
      if (target.disabled || !rechnung || rechnung.closest('[hidden]')) return '';
      feld = rechnung.querySelector('[data-summe]');
    } else if (kaufweg.hasAttribute('data-tp-ek')) {
      // Einfass-Konfigurator: Preisblock und Knopf sind nur bei gueltigem Mass da.
      const rechnung = kaufweg.querySelector('[data-rechnung]');
      if (target.hidden || !rechnung || rechnung.closest('[hidden]')) return '';
      feld = rechnung.querySelector('[data-summe]');
    } else {
      // Farbe ohne Zuschnitt: der Rechner blendet seinen Preis per Klasse aus.
      if (kaufweg.classList.contains('tp-rwc-no-service')) return '';
      feld = kaufweg.querySelector('[data-total]');
    }
    const text = (feld?.textContent || '').trim();
    return text === '–' ? '' : text;
  }

  /**
   * Variantenzeile auf Seiten mit dem Rollenware-Rechner. Dort gibt es keinen
   * variant-picker und damit kein variant:update - die Zeile blieb auf der
   * Startvariante stehen. Farbe kommt aus dem Farbwaehler, das Mass aus
   * data-tp-breite/-laenge am Kaufweg (calculate() in
   * blocks/tp-rollware-rechner.liquid); gerechnet wird hier nichts.
   * @param {HTMLElement} target - Kaufbutton des Rechners
   */
  #syncRechnerVariantLine(target) {
    const kaufweg = target.closest('.tp-kaufweg');
    if (!(kaufweg instanceof HTMLElement)) return;
    const variantElement = this.querySelector('.sticky-add-to-cart__variant');
    if (!(variantElement instanceof HTMLElement)) return;

    const section = this.closest('.shopify-section');
    const farbe = section?.querySelector('[data-farb-item] input:checked');
    // Der Einfass-Konfigurator meldet kein Stueck - dort nur die Farbe.
    const meldetStueck = kaufweg.hasAttribute('data-tp-breite');
    const breite = Number(kaufweg.dataset.tpBreite) || 0;
    const laenge = Number(kaufweg.dataset.tpLaenge) || 0;
    const cm = (/** @type {number} */ zahl) => zahl.toLocaleString('de-DE');
    // Die Infospalte der Leiste ist schmal: "400 × 205 cm", ausgeschrieben im
    // title. Ohne gueltige Laenge nur die gewaehlte Breite - nie die
    // Startvariante, die mit dem Stueck nichts zu tun hat.
    let massText = '';
    let voll = '';
    if (breite && laenge) {
      massText = `${cm(breite)} × ${cm(laenge)} cm`;
      voll = `Breite ${cm(breite)} cm · Länge ${cm(laenge)} cm`;
    } else if (breite) {
      massText = voll = `Breite ${cm(breite)} cm`;
    }
    const farbName = farbe instanceof HTMLInputElement ? farbe.value : '';
    // Nur vorbelegtes Einstiegsmass im Konfigurator: die Leiste nennt es als
    // Beispiel, sonst liest sich der Gesamtpreis wie der fuer das eigene Mass.
    // Geschuetzte Leerzeichen: schmal bricht nur hinter "Beispiel" um.
    let beispiel = false;
    if (kaufweg.hasAttribute('data-tp-ek-vorbelegt')) {
      const wert = (/** @type {string} */ selector) =>
        Number(/** @type {HTMLInputElement | null} */ (kaufweg.querySelector(selector))?.value) || 0;
      const b = wert('[data-breite]');
      const l = wert('[data-laenge]');
      if (b && l) {
        beispiel = true;
        massText = `Beispiel ${cm(b)} × ${cm(l)} cm`;
        voll = `Beispielmaß ${cm(b)} × ${cm(l)} cm, bitte prüfen`;
      }
    }
    // Mass zuerst: bei langen Farbnamen kuerzt die Ellipse nur das Namensende.
    const teile = [massText, farbName].filter(Boolean);
    // Ein Beispielmass darf nach der eigenen Eingabe nicht stehen bleiben.
    const warBeispiel = variantElement.dataset.tpBeispiel !== undefined;
    if (!teile.length && !meldetStueck && !warBeispiel) return;
    if (beispiel) variantElement.dataset.tpBeispiel = '';
    else delete variantElement.dataset.tpBeispiel;
    variantElement.textContent = teile.join(' · ');
    variantElement.title = [farbName, voll].filter(Boolean).join(' · ');
    // Zwei Zeilen statt einer: in der schmalen Infospalte stand sonst nur
    // "Breite 400 cm · Terr..."; die Knoepfe daneben sind 46 px hoch, zwei
    // Zeilen kosten keine Leistenhoehe. Erst danach kuerzt die Ellipse.
    variantElement.style.whiteSpace = 'normal';
    variantElement.style.overflow = 'hidden';
    variantElement.style.display = '-webkit-box';
    variantElement.style.webkitLineClamp = '2';
    variantElement.style.webkitBoxOrient = 'vertical';
    variantElement.style.overflowWrap = 'anywhere';
  }

  #syncGalleryImage() {
    const section = this.closest('.shopify-section');
    const galleryImage = section?.querySelector('media-gallery slideshow-slide img');
    const stickyImage = this.querySelector('.sticky-add-to-cart__image img');
    if (!galleryImage || !stickyImage) return;
    // Das Vorschaubild ist 52 px gross. Nach einem Farbwechsel ist currentSrc
    // des frisch eingesetzten Galeriebilds noch leer, src traegt bei Horizon
    // width=3840 - die Leiste lud dann das Original (bis 2,8 MB, Rundgang
    // 2026-10-26, #46). Deshalb immer die Bild-URL mit width=160 (3x Pixeldichte).
    const quelle = galleryImage.currentSrc || galleryImage.src;
    if (!quelle) return;
    try {
      const url = new URL(quelle, window.location.href);
      url.searchParams.set('width', '160');
      stickyImage.src = url.href;
    } catch {
      stickyImage.src = quelle;
    }
    stickyImage.alt = galleryImage.alt;
    stickyImage.removeAttribute('srcset');
  }

  /**
   * Der Paket-Rechner der Paketprodukte, sofern die Seite einen hat.
   * @returns {HTMLElement | null}
   */
  #getPackageSelector() {
    const sectionElement = this.closest('.shopify-section');
    return sectionElement?.querySelector('.tp-paket-auswahl') ?? null;
  }

  /**
   * Der echte Kaufbutton, den der Sticky-Button stellvertretend klickt:
   * normalerweise der des Standard-Kaufblocks, bei Paketware der des
   * Paket-Rechners.
   * @returns {HTMLButtonElement | null}
   */
  #getTargetAddToCartButton() {
    const productForm = this.#getProductForm();
    const button = productForm
      ? productForm.querySelector('[ref="addToCartButton"]')
      : (this.#getPackageSelector() ?? this.#getKaufweg())?.querySelector('[data-add-to-cart]');

    if (!button) {
      // Laeufer-Zuschnitt (blocks/tp-laengen-zuschnitt.liquid): eigener Knopf [data-cta]
      const lz = this.#getKaufweg();
      if (lz?.hasAttribute('data-tp-lz')) return /** @type {HTMLButtonElement | null} */ (lz.querySelector('[data-cta]'));
    }
    return /** @type {HTMLButtonElement | null} */ (button ?? null);
  }

  // Public action handlers
  /**
   * Handles the add to cart button click in the sticky bar
   */
  handleAddToCartClick = () => {
    const target = this.#targetAddToCartButton;
    // Konfigurator: sein verborgener Knopf darf keinen Klick bekommen
    // (hinzufuegen() setzt gueltige Masse voraus) - selbst zum Feld springen.
    // Nur vorbelegtes Einstiegsmass ("Maße prüfen"): der Hauptknopf steht schon
    // da. Die Seite rueckt ihn gut sichtbar unter den klebenden Kopf, gekauft
    // wird nichts. Ohne sichtbaren Knopf gilt der Weg zum Massfeld unten.
    const ekKnopf = this.#ekVorbelegtKnopf(target);
    if (ekKnopf) {
      this.#zumKnopfFuehren(ekKnopf);
      return;
    }
    const ekFeld = this.#ekMassFeld(target);
    if (ekFeld) {
      ekFeld.scrollIntoView({ block: 'center', behavior: 'smooth' });
      ekFeld.focus({ preventScroll: true });
      return;
    }
    const lzFeld = this.#lzLaengenFeld(target);
    if (lzFeld) {
      lzFeld.scrollIntoView({ block: 'center', behavior: 'smooth' });
      lzFeld.focus({ preventScroll: true });
      return;
    }
    // Paketware ohne Flaecheneingabe: zum Feld fuehren, nichts in den Warenkorb legen.
    const paketFeld = this.#paketFlaechenFeld(target);
    if (paketFeld) {
      paketFeld.scrollIntoView({ block: 'center', behavior: 'smooth' });
      paketFeld.focus({ preventScroll: true });
      return;
    }
    // Der Rechner markiert das fehlende Feld, nennt es und scrollt dorthin;
    // sobald er wieder im Bild ist, blendet sich die Leiste selbst aus.
    if (this.#targetIncomplete(target)) {
      target?.click();
      return;
    }
    if (!target || this.#targetBlocked(target)) return;

    this.#clearPendingCartAdd();
    const productForm = target.closest('product-form-component');
    const form = target.closest('form');
    const kaufweg = target.closest('.tp-kaufweg, .tp-paket-auswahl');
    const variantId = form?.querySelector('[name="id"]')?.value;
    this.#pendingCartAdd = {
      target,
      sourceIds: [kaufweg?.id, kaufweg?.classList.contains('tp-paket-auswahl') ? 'paket-auswahl' : null,
        productForm?.id, form?.id, variantId].filter(Boolean).map(String),
      productForm,
      productId: productForm ? this.dataset.productId || null : null,
      packageVariantId: kaufweg?.classList.contains('tp-paket-auswahl') ? kaufweg.dataset.variantId || null : null,
    };
    // Ein abgewiesener oder abgebrochener Klick kann ohne Cart-Event enden.
    // Dann bleibt kein alter Ausloeser fuer spaetere fremde Aktualisierungen.
    this.#pendingCartAddTimeout = setTimeout(() => this.#clearPendingCartAdd(), 30000);
    target.dataset.puppet = 'true';
    target.click();
  };

  /** @param {HTMLButtonElement} target */
  #targetBlocked(target) {
    return target.hidden || target.disabled || target.getAttribute('aria-disabled') === 'true';
  }

  /**
   * Rollenware-Rechner, dem ein Mass fehlt: sein Knopf traegt .is-incomplete
   * und aria-disabled, bleibt aber anklickbar und meldet beim Klick, welches
   * Feld fehlt, und springt dorthin (blocks/tp-rollware-rechner.liquid, #301).
   * Die Leiste zeigte dort bis 10/2026 einen gesperrten Warenkorb-Knopf ohne
   * Wirkung; jetzt heisst sie "Masse eingeben" und reicht den Klick weiter.
   *
   * Nur wenn wirklich ein Mass fehlt: .is-incomplete steht auch bei nicht
   * lieferbarer Breite oder fehlender Fussleiste - dort setzt der Klick nur
   * einen Hinweis, ohne Sprung. Ob ein Mass fehlt, sagt das Stueck am Kaufweg:
   * data-tp-laenge bleibt leer, solange Breite oder Laenge ungueltig ist.
   * Waehrend des Warenkorb-Aufrufs (.is-busy) bleibt die Leiste gesperrt.
   * @param {HTMLButtonElement | null} target
   */
  #targetIncomplete(target) {
    if (this.#ekMassFeld(target) || this.#lzLaengenFeld(target)) return true;
    const kaufweg = target?.closest('.tp-kaufweg');
    return Boolean(
      target &&
        kaufweg &&
        !target.hidden &&
        target.classList.contains('is-incomplete') &&
        !target.classList.contains('is-busy') &&
        kaufweg.hasAttribute('data-tp-laenge') &&
        kaufweg.getAttribute('data-tp-laenge') === ''
    );
  }

  /**
   * Laeufer-Zuschnitt, dem die Laenge fehlt: sein Knopf ist gesperrt und
   * nennt "Bitte Laenge eingeben/pruefen". Liefert dann das Laengenfeld, sonst
   * null (auch waehrend des Warenkorb-Aufrufs und bei anderen Sperrgruenden
   * wie fehlender Einfassung - dort zeigt die Leiste nur den Knopftext).
   * @param {HTMLButtonElement | null} target
   * @returns {HTMLInputElement | null}
   */
  #lzLaengenFeld(target) {
    const lz = target?.closest('[data-tp-lz]');
    if (!lz || !target.disabled || !/^Bitte Länge/.test((target.textContent || '').trim())) return null;
    return /** @type {HTMLInputElement | null} */ (lz.querySelector('[data-laenge]'));
  }

  /**
   * Einfass-Konfigurator (Teppich nach Mass), dem ein Mass fehlt: Er verbirgt
   * seinen Knopf, bis Breite und Laenge gueltig sind (assets/tp-einfass-konfigurator.js).
   * Liefert das erste leere oder als ungueltig markierte sichtbare Massfeld,
   * sonst null - auch bei Anfrage-Formen (Konfigurator verborgen) und wenn der
   * Knopf aus anderem Grund fehlt (nicht lieferbar), damit die Leiste dort
   * nicht "Masse eingeben" verspricht.
   * @param {HTMLButtonElement | null} target
   * @returns {HTMLInputElement | null}
   */
  #ekMassFeld(target) {
    const ek = target?.closest('[data-tp-ek]');
    if (!ek || ek.querySelector('[data-konfig]')?.hidden) return null;
    const felder = /** @type {HTMLInputElement[]} */ ([...ek.querySelectorAll('[data-breite], [data-laenge]')]);
    // Vorbelegtes Einstiegsmass (Kaufweg 2026-12-04): Der Knopf des Konfigurators
    // ist dann sichtbar, das Mass hat der Kunde aber noch nicht selbst gesetzt.
    // Die Leiste fuehrt deshalb weiter zum Massfeld statt zu kaufen.
    if (ek.hasAttribute('data-tp-ek-vorbelegt')) return felder.find((f) => !f.closest('[hidden]')) ?? null;
    if (!target.hidden) return null;
    return (
      felder.find((f) => !f.closest('[hidden]') && (f.value === '' || f.getAttribute('aria-invalid') === 'true')) ??
      null
    );
  }

  /**
   * Einfass-Konfigurator mit nur vorbelegtem Einstiegsmass und sichtbarem
   * Hauptknopf: liefert diesen Knopf, sonst null (dann fuehrt die Leiste wie
   * bisher zum Massfeld).
   * @param {HTMLButtonElement | null} target
   * @returns {HTMLButtonElement | null}
   */
  #ekVorbelegtKnopf(target) {
    const ek = target?.closest('[data-tp-ek]');
    if (!target || !ek || !ek.hasAttribute('data-tp-ek-vorbelegt')) return null;
    // Nur am Handy: am Desktop bleibt der Weg ins Massfeld wie bisher.
    if (globalThis.matchMedia?.('(max-width: 749px)').matches !== true) return null;
    if (ek.querySelector('[data-konfig]')?.hidden || target.hidden) return null;
    const rect = target.getBoundingClientRect();
    return rect.height > 0 ? target : null;
  }

  /**
   * Scrollt den Knopf in die Mitte des freien Bildbereichs unter dem klebenden
   * Kopf (nicht an den Rand). Der Fokus geht auf den Umschlag des Knopfes, nie
   * auf den Knopf selbst: sonst loest gehaltenes Enter (Tastenwiederholung)
   * sofort "In den Warenkorb" aus. Bei prefers-reduced-motion ohne weiches Scrollen.
   * @param {HTMLButtonElement} knopf
   */
  #zumKnopfFuehren(knopf) {
    let kopfUnten = 0;
    for (const kopf of document.querySelectorAll('header, header-component, #header-group')) {
      const stil = getComputedStyle(kopf);
      if (stil.position !== 'sticky' && stil.position !== 'fixed') continue;
      kopfUnten = Math.max(kopfUnten, kopf.getBoundingClientRect().bottom);
    }
    const rect = knopf.getBoundingClientRect();
    const delta = rect.top + rect.height / 2 - (kopfUnten + window.innerHeight) / 2;
    if (Math.abs(delta) > 2) {
      const ruhig = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
      window.scrollBy({ top: delta, behavior: ruhig ? 'auto' : 'smooth' });
    }
    const umschlag = knopf.parentElement;
    if (umschlag) {
      if (!umschlag.hasAttribute('tabindex')) umschlag.setAttribute('tabindex', '-1');
      umschlag.focus({ preventScroll: true });
    }
  }

  /**
   * Soll die Leiste jetzt stehen? Eine Regel auf allen Breiten (Shop Next
   * Level, Runde 2): sobald der Hauptkaufknopf nicht im Bild ist - oberhalb
   * wie unterhalb -, nie solange er sichtbar ist. Liegt er unterhalb, erst
   * nach dem ersten Scrollen: bei Position 0 (auch mit vorbelegtem Mass)
   * decke die Leiste sonst "1. Farbe" ab. Die Leiste bietet bei fehlendem
   * Mass "Muster" und "Masse eingeben" (springt zum Feld, siehe
   * handleAddToCartClick); kaufbereit legt sie nichts ungesehen in den
   * Warenkorb.
   * "Im Bild" endet an der unteren Kante des freien Bildes (#bildUnten): ein
   * Knopf unter dem Cookie-Hinweis ist nicht zu sehen.
   * @param {DOMRect} rect Kante des Kaufweg-Ankers (Rueckfall ohne Knopf)
   */
  #leisteZeigen(rect) {
    const unten = this.#bildUnten();
    // Messpunkt ist der Hauptkaufknopf; ist er nicht messbar (verborgen,
    // Paketprodukt ohne Knopf), gilt die Kante des Kaufweg-Ankers.
    // Vorlage einfassung: solange der Kaufknopf verborgen ist, steht an seiner Stelle
    // der Hinweisknopf zum Massfeld.
    const ziel = this.#targetAddToCartButton;
    const hinweis = ziel?.hidden ? ziel.closest('[data-tp-ek][data-tp-klappweg]')?.querySelector('[data-cta-hinweis]') : null;
    const knopf = (hinweis ?? ziel)?.getBoundingClientRect();
    const ref = knopf && knopf.height > 0 ? knopf : rect;
    if (ref.bottom < 0) return true;
    // Knopf im Bild: Leiste weg
    if (ref.top < unten) return false;
    // Knopf unterhalb: erst nach dem ersten Scrollen
    return window.scrollY > 120;
  }

  /**
   * Untere Kante des freien Bildes: die Fensterhoehe - oder die Oberkante des
   * Cookie-Hinweises von Shopify, solange er unten fest im Bild steht (am
   * Handy, bis der Kunde entschieden hat: snippets/tp-mobil.liquid). Ist die
   * Leiste eingeblendet, steht der Hinweis 74 px hoeher; die Leiste geht also
   * erst weg, wenn der Knopf darueber frei ist, und flackert nicht. Am Desktop
   * steht der Hinweis oben und zaehlt hier nicht.
   * @returns {number}
   */
  #bildUnten() {
    const vh = window.innerHeight;
    const hinweis = document.getElementById('shopify-pc__banner')?.getBoundingClientRect();
    if (!hinweis || hinweis.height <= 0 || hinweis.top < vh / 2 || hinweis.top >= vh) return vh;
    return hinweis.top;
  }

  #clearPendingCartAdd() {
    if (this.#pendingCartAdd) this.#pendingCartAdd.target.dataset.puppet = 'false';
    this.#pendingCartAdd = null;
    if (this.#pendingCartAddTimeout) clearTimeout(this.#pendingCartAddTimeout);
    this.#pendingCartAddTimeout = undefined;
  }

  async #animateCartAdd() {
    const cartIcon = document.querySelector('.header-actions__cart-icon');

    if (this.refs.addToCartButton.dataset.added !== 'true') {
      this.refs.addToCartButton.dataset.added = 'true';
    }

    if (this.#resetTimeout) clearTimeout(this.#resetTimeout);

    // Ohne Produktbild (z. B. Wunschmass-Varianten ohne Bild) gibt es nichts,
    // das zum Warenkorb fliegen koennte - dann nur die Button-Animation.
    if (!cartIcon || !this.refs.productImage) {
      await onAnimationEnd([this.refs.addToCartButton]);
      this.#resetTimeout = setTimeout(() => {
        this.refs.addToCartButton.removeAttribute('data-added');
      }, 800);
      return;
    }

    const flyToCartElement = /** @type {FlyToCart} */ (document.createElement('fly-to-cart'));
    flyToCartElement.classList.add('fly-to-cart--sticky');
    flyToCartElement.style.setProperty('background-image', `url(${this.refs.productImage.src})`);
    flyToCartElement.useSourceSize = 'true';
    flyToCartElement.source = this.refs.productImage;
    flyToCartElement.destination = cartIcon;

    document.body.appendChild(flyToCartElement);

    await onAnimationEnd([this.refs.addToCartButton, flyToCartElement]);
    this.#resetTimeout = setTimeout(() => {
      this.refs.addToCartButton.removeAttribute('data-added');
    }, 800);
  }

  /**
   * Handles variant update events
   * @param {CustomEvent} event - The variant update event
   */
  #handleVariantUpdate = (event) => {
    if (event.detail.data.productId !== this.dataset.productId) return;

    const variant = event.detail.resource;

    // Get the new sticky add to cart HTML from the server response
    const newStickyAddToCart = event.detail.data.html.querySelector('sticky-add-to-cart');
    if (!newStickyAddToCart) return;

    const newStickyBar = newStickyAddToCart.querySelector('[ref="stickyBar"]');
    if (!newStickyBar) return;

    // Store current visibility state before morphing
    const currentStuck = this.refs.stickyBar.getAttribute('data-stuck') || 'false';
    const variantAvailable = newStickyAddToCart.dataset.variantAvailable;

    // Morph the entire sticky bar content
    morph(this.refs.stickyBar, newStickyBar, { childrenOnly: true });

    // Restore visibility state after morphing
    this.refs.stickyBar.setAttribute('data-stuck', currentStuck);
    // Der Morph setzt den Muster-Knopf auf den Serverstand (hidden) zurueck.
    this.#syncMusterButton();
    this.dataset.variantAvailable = variantAvailable;

    // Update the dataset attributes with new variant info
    if (variant && variant.id) {
      this.dataset.currentVariantId = variant.id;
      // Klick wartet noch (aria-busy, tp-kauf-warten.js): der Paketrechner kauft gleich diese
      // Variante. Ist der Kauf schon unterwegs, bleibt es bei der gesendeten.
      const wartend = this.#pendingCartAdd;
      if (wartend?.packageVariantId && wartend.target.hasAttribute('aria-busy')) wartend.packageVariantId = String(variant.id);
    }

    // Re-cache the target add to cart button after morphing
    const nextTarget = this.#getTargetAddToCartButton();
    if (nextTarget) {
      this.#setTargetAddToCartButton(nextTarget);
    }
    // Der Morph hat die Beschriftung des Sticky-Buttons auf den Serverstand
    // gesetzt - bei Rechner-Buttons den Rechnerstand erneut uebertragen.
    this.#syncTargetState();

    if (variant == null) {
      this.#handleVariantUnavailable();
    }
    // Restore the current quantity display if needed
    this.#updateButtonText();
  };

  /**
   * Handles variant selected events
   * @param {CustomEvent} event - The variant selected event
   */
  #handleVariantSelected = (event) => {
    // The variant update event will follow and handle all updates via morph
    // We just update the dataset here for tracking
    const variantId = event.detail.resource?.id;
    if (!variantId) return;
    this.dataset.currentVariantId = variantId;
  };

  /**
   * Updates the variant title based on selected options when the variant is unavailable
   */
  #handleVariantUnavailable = () => {
    this.dataset.currentVariantId = '';
    const variantTitleElement = this.querySelector('.sticky-add-to-cart__variant');
    const productId = this.dataset.productId;
    const variantPicker = document.querySelector(`variant-picker[data-product-id="${productId}"]`);
    if (!variantTitleElement || !variantPicker) return;

    const selectedOptions = Array.from(variantPicker.querySelectorAll('input:checked'))
      .map((option) => /** @type {HTMLInputElement} */ (option).value)
      .filter((value) => value !== '')
      .join(' / ');
    if (!selectedOptions) return;
    variantTitleElement.textContent = selectedOptions;
  };

  /**
   * Bestaetigt nur die Antwort auf den eigenen delegierten Kaufklick.
   * @param {CustomEvent} event
   */
  #handleCartAddComplete = (event) => {
    const pending = this.#pendingCartAdd;
    if (!pending) return;
    if (pending.productForm && event.target !== pending.productForm) return;
    const detail = event.detail;
    if (event.type === ThemeEvents.cartUpdate && detail?.data?.source !== 'product-form-component') return;
    const matchesSource = pending.sourceIds.includes(String(detail?.sourceId));
    const matchesProduct = pending.productId && detail?.data?.source === 'product-form-component'
      && String(detail.data.productId) === pending.productId;
    if (!matchesSource && !matchesProduct) return;

    const success = event.type === ThemeEvents.cartUpdate && !detail?.data?.didError
      && detail?.data?.source === 'product-form-component';
    if (success && pending.packageVariantId) {
      const items = detail?.resource?.items ?? [detail?.resource];
      if (!items.some((item) => String(item?.variant_id ?? item?.id) === pending.packageVariantId)) return;
    }
    this.#clearPendingCartAdd();
    if (!success) return;
    this.#animateCartAdd();
  };

  /**
   * Handles quantity selector update events
   * @param {QuantitySelectorUpdateEvent} event - The quantity update event
   */
  #handleQuantityUpdate = (event) => {
    // Only respond to product page quantity selector updates, not cart drawer
    if (event.detail.cartLine) return;

    this.#currentQuantity = event.detail.quantity;
    this.#updateButtonText();
  };

  /**
   * Der sichtbare Muster-Knopf der Seite: im Rollenware-Rechner
   * ([data-muster-link], traegt die gewaehlte Farbe) oder als eigener Block
   * (blocks/tp-muster-cta.liquid). Bei Vinyl blendet assets/tp-muster-grenze.js
   * ihn aus, sobald 2 Muster im Warenkorb liegen; dann gibt es auch in der
   * Leiste keinen.
   * @returns {HTMLElement | null}
   */
  #getMusterCta() {
    // Nur in der eigenen Produkt-Section, nicht in Empfehlungen darunter
    const bereich = this.closest('.shopify-section') ?? document;
    const kandidaten = /** @type {HTMLElement[]} */ ([
      ...bereich.querySelectorAll('a[data-muster-link], a[class*="tp-muster-cta__link-"]'),
    ]);
    return kandidaten.find((el) => !el.hidden && el.getClientRects().length > 0) ?? null;
  }

  /**
   * Muster in der Leiste (Fehlersuche 28.10., Idee 3): nur, wenn die Seite
   * selbst einen Muster-Knopf zeigt.
   */
  #syncMusterButton() {
    const { musterButton } = this.refs;
    if (!musterButton) return;
    const verbergen = !this.#getMusterCta();
    // Nur bei Wechsel schreiben: hidden=true erneut setzen meldet der
    // Beobachter unten wieder als Aenderung.
    if (musterButton.hidden !== verbergen) musterButton.hidden = verbergen;
  }

  /**
   * Haelt den Muster-Knopf bei offener Leiste aktuell: assets/tp-muster-grenze.js
   * schaltet den Muster-Knopf der Seite nach jeder Warenkorbaenderung per
   * hidden um (2 Vinyl-Muster voll bzw. wieder frei).
   */
  #setupMusterObserver() {
    const bereich = this.closest('.shopify-section');
    if (!bereich) return;
    this.#musterObserver = new MutationObserver((records) => {
      // Aenderungen in der Leiste selbst (auch am Muster-Knopf) ignorieren
      if (records.every((record) => this.contains(record.target))) return;
      this.#syncMusterButton();
    });
    this.#musterObserver.observe(bereich, { attributes: true, attributeFilter: ['hidden'], subtree: true });
  }

  /**
   * Loest den Muster-Knopf der Seite aus - derselbe Weg wie ein Tipp darauf
   * (Link, Farbauswahl im Einfass-Konfigurator, Musterzaehlung).
   */
  handleMusterClick = () => {
    const cta = this.#getMusterCta();
    // Inzwischen voll (2 Vinyl-Muster): Knopf weg statt Tipp ohne Wirkung
    if (!cta) {
      this.#syncMusterButton();
      return;
    }
    // Klickmessung: tp_muster_cta_klick mit ort "leiste" (snippets/tp-funnel-events.liquid
    // liest das Attribut im selben, synchronen Klick)
    cta.setAttribute('data-tp-klick-ort', 'leiste');
    try {
      cta.click();
    } finally {
      cta.removeAttribute('data-tp-klick-ort');
    }
  };

  /**
   * Shows the sticky bar with animation
   */
  #showStickyBar() {
    const { stickyBar } = this.refs;
    if (!this.#targetUsable) return;
    this.#syncMusterButton();
    this.#isStuck = true;
    stickyBar.dataset.stuck = 'true';
    this.#platzAmSeitenende();
  }

  /** Handy-Breite wie im Stylesheet der Leiste (sections/product-information.liquid). */
  #amHandy() {
    return globalThis.matchMedia?.('(max-width: 749px)').matches === true;
  }

  /**
   * Am Handy steht die Leiste auch ueber dem Seitenfuss. Damit sie dessen
   * letzte Zeilen nicht verdeckt, bekommt die Seite unten so viel Platz, wie
   * die Leiste hoch ist - nur solange sie steht.
   */
  #platzAmSeitenende() {
    const { stickyBar } = this.refs;
    const platz = this.#isStuck && stickyBar && this.#amHandy() ? stickyBar.offsetHeight : 0;
    if (platz === this.#platzUnten) return;
    this.#platzUnten = platz;
    document.body.style.paddingBottom = platz > 0 ? `${platz}px` : '';
  }

  /**
   * Hides the sticky bar with animation
   */
  #hideStickyBar() {
    const { stickyBar } = this.refs;
    this.#isStuck = false;
    stickyBar.dataset.stuck = 'false';
    this.#platzAmSeitenende();
  }

  // Helper methods
  /**
   * Gets the product form element
   * @returns {HTMLElement | null}
   */
  #getProductForm() {
    const productId = this.dataset.productId;
    if (!productId) return null;

    const sectionElement = this.closest('.shopify-section');
    if (!sectionElement) return null;

    const sectionId = sectionElement.id.replace('shopify-section-', '');
    return document.querySelector(
      `#shopify-section-${sectionId} product-form-component[data-product-id="${productId}"]`
    );
  }

  /**
   * Gets the initial quantity from the data attribute
   */
  #getInitialQuantity() {
    this.#currentQuantity = parseInt(this.dataset.initialQuantity || '1') || 1;
    this.#updateButtonText();
  }

  /**
   * Updates the button text to include quantity
   */
  #updateButtonText() {
    const { addToCartButton, quantityDisplay, quantityNumber } = this.refs;

    const available = !addToCartButton.disabled;

    // Update the quantity number
    quantityNumber.textContent = this.#currentQuantity.toString();

    // Show/hide the quantity display based on availability and quantity
    if (available && this.#currentQuantity > 1) {
      quantityDisplay.style.display = 'inline';
    } else {
      quantityDisplay.style.display = 'none';
    }
  }
}

if (!customElements.get('sticky-add-to-cart')) {
  customElements.define('sticky-add-to-cart', StickyAddToCartComponent);
}
