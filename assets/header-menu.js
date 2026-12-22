import { Component } from '@theme/component';
import { debounce, setHeaderMenuStyle } from '@theme/utilities';
import { MegaMenuHoverEvent } from '@theme/events';

/**
 * A custom element that manages a header menu.
 *
 * @typedef {Object} State
 * @property {HTMLElement | null} activeItem - The currently active menu item.
 *
 * @typedef {object} Refs
 * @property {HTMLElement} overflowMenu - The overflow menu.
 * @property {HTMLElement[]} [submenu] - The submenu in each respective menu item.
 *
 * @extends {Component<Refs>}
 */
class HeaderMenu extends Component {
  requiredRefs = ['overflowMenu'];

  /**
   * @type {MutationObserver | null}
   */
  #submenuMutationObserver = null;

  connectedCallback() {
    super.connectedCallback();

    // TP: Megamenue-Bilder erst bei der ersten Absicht laden - Zeiger ueber dem
    // Menue oder Fokus darin. Vorher lud jede Seite rund 35 Menuebilder
    // (~700 KB), auch auf Touch-Geraeten, die nur den Drawer benutzen.
    // Capture-Phase, damit die Bilder sichtbar sind, bevor activate() die
    // Hoehe des Untermenues misst.
    // Bewusst ohne once: Die Header-Hydration kann data-images-revealed wieder
    // entfernen (nachgestellt: 6 von 36 Bildern blieben bis zum Neuladen
    // ausgeblendet). #revealImages prueft das Attribut selbst und kostet
    // danach nur einen hasAttribute-Aufruf.
    this.addEventListener('pointerover', this.#revealImages, { capture: true });
    this.addEventListener('focus', this.#revealImages, { capture: true });
    this.addEventListener('keydown', this.#onKeydown);
    this.addEventListener('focusout', this.#onFocusout);
    window.addEventListener('resize', this.#resizeListener);
    this.overflowMenu?.addEventListener('pointerleave', this.#overflowSubmenuListener);
    document.addEventListener('click', this.#onBannerKlick, { capture: true });
    document.addEventListener('pointermove', this.#bannerSperreLoesen, { capture: true });
  }

  /**
   * TP (Issue 3367): Der Cookie-Hinweis von Shopify steht am Computer oben
   * (snippets/tp-mobil.liquid). Bei mittlerer Fensterbreite ist er hoeher als
   * die erste Kopfzeile, seine Knoepfe liegen dann ueber der Menuezeile.
   * Nach dem Klick verschwindet er, der Zeiger steht auf einem Hauptpunkt,
   * der Browser meldet pointerenter und das grosse Menue klappte ueber die
   * Seite. Nach einem Klick auf einen Knopf im Hinweis (oder in seinem
   * Einstellungsdialog) oeffnet pointerenter deshalb nichts, bis der Hinweis
   * weg ist und der Zeiger sich danach einmal gemeldet hat.
   * Der Hinweis verschwindet erst nach der Antwort des Servers. Bewegt sich
   * die Maus in dieser Zeit (jede echte Hand tut das), darf die Sperre noch
   * nicht enden - sie endet erst mit dem ersten Zeigerereignis, bei dem der
   * Hinweis nicht mehr sichtbar ist (pointerenter kommt vor pointermove),
   * spaetestens nach BANNER_SPERRE_MS, falls der Hinweis stehen bleibt
   * (Dialog geoeffnet, Anfrage gescheitert). Danach oeffnet die Maus wie
   * immer. Tastatur und Fokus bleiben unberuehrt.
   * Wert: Zeitpunkt des Klicks in ms, 0 = keine Sperre.
   */
  #bannerSperre = 0;

  static #BANNER_SPERRE_MS = 5000;

  /** @param {Event} event */
  #onBannerKlick = (event) => {
    const ziel = event.target;
    const knopf = ziel instanceof Element ? ziel.closest('button') : null;
    if (knopf?.closest('#shopify-pc__banner, #shopify-pc__prefs__dialog')) {
      this.#bannerSperre = Date.now();
    }
  };

  #bannerSichtbar() {
    for (const el of document.querySelectorAll('#shopify-pc__banner, #shopify-pc__prefs__dialog')) {
      if (el.getClientRects().length > 0) return true;
    }
    return false;
  }

  #bannerSperreAktiv() {
    if (!this.#bannerSperre) return false;
    if (Date.now() - this.#bannerSperre > HeaderMenu.#BANNER_SPERRE_MS) {
      this.#bannerSperre = 0;
      return false;
    }
    return true;
  }

  #bannerSperreLoesen = () => {
    if (this.#bannerSperre && !this.#bannerSichtbar()) this.#bannerSperre = 0;
  };

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener('click', this.#onBannerKlick, { capture: true });
    document.removeEventListener('pointermove', this.#bannerSperreLoesen, { capture: true });
    this.removeEventListener('keydown', this.#onKeydown);
    this.removeEventListener('focusout', this.#onFocusout);
    window.removeEventListener('resize', this.#resizeListener);
    document.body.removeEventListener('pointermove', this.#onPointerMove);
    if (this.#state.activeItem) {
      this.#stopPointerTracking(this.#state.activeItem);
    }
    this.overflowMenu?.removeEventListener('pointerleave', this.#overflowSubmenuListener);
    this.#cleanupMutationObserver();
  }

  /**
   * Debounced resize event listener to recalculate menu style
   */
  #resizeListener = debounce(() => {
    setHeaderMenuStyle();
  }, 100);

  #overflowSubmenuListener = () => {
    this.#deactivate();
  };

  /**
   * TP (Rundgang R2 #77): Esc schliesst das offene Untermenue und setzt den
   * Fokus auf den Hauptpunkt. Horizon oeffnet das Untermenue beim Fokus
   * (on:focus="/activate"); ohne Sperre oeffnete der zurueckgesetzte Fokus
   * es sofort wieder. Die Sperre gilt nur fuer Fokus-Ereignisse dieses
   * Hauptpunkts und endet, sobald der Fokus ihn verlaesst - der naechste
   * Tab geht dann zum naechsten Hauptpunkt, weil das geschlossene
   * Untermenue unsichtbar und damit nicht fokussierbar ist. Maus und
   * Zeiger bleiben unberuehrt.
   * Im "Mehr"-Menue (Pruefung PR #1735) schliesst Esc auch, wenn der Zeiger
   * darueber steht, und der Fokus geht auf den sichtbaren "Mehr"-Knopf -
   * der Hauptpunkt dort ist nach dem Schliessen verborgen und nimmt keinen
   * Fokus an. Die Sperre haengt deshalb am Element, das den Fokus bekommt.
   * @type {HTMLElement | null}
   */
  #escFokus = null;

  /**
   * @param {KeyboardEvent} event
   */
  #onKeydown = (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const item = this.#state.activeItem;
    if (!item) return;
    event.preventDefault();
    const ziel = this.#escFokusZiel(item);
    this.#escFokus = ziel;
    this.#deactivate(item, { trotzHover: true });
    if (document.activeElement !== ziel) ziel.focus();
  };

  /**
   * Wohin der Fokus nach Esc geht: auf den Hauptpunkt, im "Mehr"-Menue
   * (slot="overflow") auf den "Mehr"-Knopf.
   * @param {HTMLElement} item
   * @returns {HTMLElement}
   */
  #escFokusZiel(item) {
    if (!item.parentElement?.matches('[slot="overflow"]')) return item;
    const mehr = this.querySelector('[slot="more"] button');
    return mehr instanceof HTMLElement ? mehr : item;
  }

  /**
   * @param {FocusEvent} event
   */
  #onFocusout = (event) => {
    if (this.#escFokus && event.target === this.#escFokus) this.#escFokus = null;
  };

  /**
   * @type {State}
   */
  #state = {
    activeItem: null,
  };

  /**
   * @type {ReturnType<typeof setTimeout> | undefined}
   */
  #pointerIdleTimer;

  /**
   * Last known pointer position for Safari hit-test reconciliation.
   * @type {{ x: number, y: number }}
   */
  #lastPointer = { x: 0, y: 0 };

  /**
   * Update the safety box idle state on the active menu item.
   * @param {PointerEvent} event
   */
  #onPointerMove = (event) => {
    const activeLink = this.#state.activeItem;
    if (!activeLink) return;

    this.#lastPointer.x = event.clientX;
    this.#lastPointer.y = event.clientY;

    const moving = Math.abs(event.movementX) >= 1 || event.movementY >= 1;
    activeLink.dataset.safetyBox = `${moving}`;

    clearTimeout(this.#pointerIdleTimer);
    if (moving) {
      this.#pointerIdleTimer = setTimeout(() => {
        if (this.#state.activeItem) {
          this.#state.activeItem.dataset.safetyBox = 'false';
          this.#reconcilePointerTarget();
        }
      }, 50);
    } else {
      this.#reconcilePointerTarget();
    }
  };

  /**
   * Check if the pointer is over a different menu item and trigger activation if so.
   * Works around Safari not re-evaluating hit targets after pseudo-element changes.
   */
  #reconcilePointerTarget() {
    const { x, y } = this.#lastPointer;
    requestAnimationFrame(() => {
      const target = document.elementFromPoint(x, y);
      if (!target) return;
      const listItem = target.closest('.menu-list__list-item');
      if (listItem && !listItem.contains(this.#state.activeItem)) {
        listItem.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
      }
    });
  }

  /**
   * Begin pointer tracking for the safety box on the newly active item.
   * @param {HTMLElement} item
   * @param {HTMLElement | null} previousItem
   */
  #startPointerTracking(item, previousItem) {
    if (previousItem) {
      this.#stopPointerTracking(previousItem);
    } else {
      document.body.addEventListener('pointermove', this.#onPointerMove);
    }

    const rect = item.getBoundingClientRect();
    const isOverlap = this.headerComponent?.hasAttribute('data-submenu-overlap-bottom-row');
    const boundary = isOverlap ? this.headerComponent?.querySelector('.header__row--top') : this.headerComponent;
    item.style.setProperty('--box-height', `${(boundary?.getBoundingClientRect().bottom ?? 0) - rect.top}px`);
  }

  /**
   * Stop pointer tracking and remove all safety box properties from an item.
   * @param {HTMLElement} item
   */
  #stopPointerTracking(item) {
    clearTimeout(this.#pointerIdleTimer);
    this.#pointerIdleTimer = undefined;
    item.style.removeProperty('--box-height');
    delete item.dataset.safetyBox;
  }

  /**
   * Get the overflow menu
   */
  get overflowMenu() {
    return /** @type {HTMLElement | null} */ (this.refs.overflowMenu?.shadowRoot?.querySelector('[part="overflow"]'));
  }

  /**
   * Whether the overflow list is hovered
   * @returns {boolean}
   */
  get overflowListHovered() {
    return this.refs.overflowMenu?.shadowRoot?.querySelector('[part="overflow-list"]')?.matches(':hover') ?? false;
  }

  get headerComponent() {
    return /** @type {HTMLElement | null} */ (this.closest('header-component'));
  }

  /**
   * Activate the selected menu item immediately
   * @param {PointerEvent | FocusEvent} event
   */
  activate = (event) => {
    // TP (Issue 3367): kein Aufklappen durch den Klick im Cookie-Hinweis.
    if (event.type === 'pointerenter' && this.#bannerSperreAktiv()) {
      this.#bannerSperreLoesen();
      return;
    }

    this.dispatchEvent(new MegaMenuHoverEvent());

    if (!(event.target instanceof Element) || !this.headerComponent) return;

    let item = findMenuItem(event.target);

    if (!item || item == this.#state.activeItem) return;

    // Nach Esc oeffnet der Fokus auf demselben Hauptpunkt (oder dem "Mehr"-Knopf) nicht erneut.
    if (event.type === 'focus' && this.#escFokus && event.target.contains(this.#escFokus)) return;

    const isDefaultSlot = event.target.slot === '';

    this.dataset.overflowExpanded = (!isDefaultSlot).toString();

    const previouslyActiveItem = this.#state.activeItem;

    if (previouslyActiveItem) {
      previouslyActiveItem.ariaExpanded = 'false';
    }

    this.#state.activeItem = item;
    this.ariaExpanded = 'true';
    item.ariaExpanded = 'true';

    let submenu = findSubmenu(item);
    const hasSubmenu = Boolean(submenu);

    if (!hasSubmenu && !isDefaultSlot) {
      submenu = this.overflowMenu;
    }

    if (submenu) {
      // Mark submenu as active for content-visibility optimization
      submenu.dataset.active = '';

      // Cleanup any existing mutation observer from previous menu activations
      this.#cleanupMutationObserver();

      // Monitor DOM mutations to catch deferred content injection (from section hydration)
      this.#submenuMutationObserver = new MutationObserver(() => {
        requestAnimationFrame(() => {
          // Double requestAnimationFrame to ensure the height is properly calculated and not defaulting to the contain-intrinsic-size
          requestAnimationFrame(() => {
            if (submenu.offsetHeight > 0) {
              this.headerComponent?.style.setProperty('--submenu-height', `${submenu.offsetHeight}px`);
              this.#cleanupMutationObserver();
            }
          });
        });
      });
      this.#submenuMutationObserver.observe(submenu, { childList: true, subtree: true });

      // Auto-disconnect after 500ms to prevent memory leaks
      setTimeout(() => {
        this.#cleanupMutationObserver();
      }, 500);
    }

    let finalHeight = submenu?.offsetHeight || 0;

    // For overflow menu, the height needs to be either content of the submenu or the total height of the menu list links
    if (!isDefaultSlot) {
      const overflowListHeight = this.#getOverflowListLinksHeight();
      if (hasSubmenu) {
        /* Note: When the submenu is inside the overflow menu, its offsetHeight is not valid due to the lack of padding
         * we could add the padding variables to the submenu.offsetHeight, but measuring the overflowMenu.offsetHeight is just easier */
        const overflowHeight = this.overflowMenu?.offsetHeight || 0;
        finalHeight = Math.max(overflowHeight, overflowListHeight);
      } else {
        finalHeight = overflowListHeight;
      }
    }

    if (!submenu) {
      // If there is no content to open, don't try to open it
      finalHeight = 0;
    }

    this.headerComponent.style.setProperty('--submenu-height', `${finalHeight}px`);
    this.#setFullOpenHeaderHeight(finalHeight);
    this.style.setProperty('--submenu-opacity', '1');
    this.#startPointerTracking(item, previouslyActiveItem);
  };

  /**
   * Deactivate the active item after a delay
   * @param {PointerEvent | FocusEvent} event
   */
  deactivate(event) {
    if (!(event.target instanceof Element)) return;

    const menu = findSubmenu(this.#state.activeItem);
    const isMovingWithinMenu = event.relatedTarget instanceof Node && menu?.contains(document.activeElement);
    const isMovingToSubmenu =
      event.relatedTarget instanceof Node && event.type === 'blur' && menu?.contains(event.relatedTarget);
    const isMovingToOverflowMenu =
      event.relatedTarget instanceof Node && event.relatedTarget.parentElement?.matches('[slot="overflow"]');

    if (isMovingWithinMenu || isMovingToOverflowMenu || isMovingToSubmenu) {
      if (this.#state.activeItem) {
        this.#stopPointerTracking(this.#state.activeItem);
      }
      return;
    }

    this.#deactivate();
  }

  /**
   * Deactivate the active item immediately
   * @param {HTMLElement | null} [item]
   * @param {{ trotzHover?: boolean }} [optionen] - TP: Esc schliesst auch unter dem Zeiger
   */
  #deactivate = (item = this.#state.activeItem, { trotzHover = false } = {}) => {
    if (!item || item != this.#state.activeItem) return;

    // Don't deactivate if the overflow menu or overflow list is still being hovered
    if (!trotzHover && (this.overflowListHovered || this.overflowMenu?.matches(':hover'))) return;

    this.headerComponent?.style.setProperty('--submenu-height', '0px');
    this.#setFullOpenHeaderHeight(0);
    this.style.setProperty('--submenu-opacity', '0');
    this.dataset.overflowExpanded = 'false';

    const submenu = findSubmenu(item);

    document.body.removeEventListener('pointermove', this.#onPointerMove);
    this.#stopPointerTracking(item);

    this.#state.activeItem = null;
    this.ariaExpanded = 'false';
    item.ariaExpanded = 'false';

    // Remove active state from submenu after animation completes
    if (submenu) {
      delete submenu.dataset.active;
    }
  };

  #getOverflowListLinksHeight() {
    const slottedMenuLinks = this.overflowMenu?.querySelector('slot')?.assignedElements();
    if (!slottedMenuLinks) return this.overflowMenu?.offsetHeight || 0;

    /**
     * @param {(submenu: HTMLElement) => void} cb
     */
    const mapSubmenus = (cb) => {
      slottedMenuLinks.forEach((link) => {
        const submenu = /** @type {HTMLElement | null} */ (link.querySelector('[ref="submenu[]"]'));
        if (submenu) {
          cb(submenu);
        }
      });
    };

    mapSubmenus((submenu) => {
      submenu.style.setProperty('display', 'none');
    });
    const height = this.overflowMenu?.offsetHeight || 0;
    mapSubmenus((submenu) => {
      submenu.style.removeProperty('display');
    });
    return height;
  }

  /**
   * Calculate and set the full open header height. If the submenu is not open, the full open header height is 0.
   * @param {number} submenuHeight
   */
  #setFullOpenHeaderHeight(submenuHeight) {
    if (!this.headerComponent) return;

    const isOverlapSituation = this.headerComponent.hasAttribute('data-submenu-overlap-bottom-row');

    const headerVisibleHeight =
      isOverlapSituation && this.headerComponent.offsetHeight > 0
        ? /** @type {HTMLElement | null} */ (this.headerComponent.querySelector('.header__row--top'))?.offsetHeight ?? 0
        : this.headerComponent.offsetHeight;

    const nothingToOpen = submenuHeight === 0;
    const fullOpenHeaderHeight = nothingToOpen ? 0 : submenuHeight + (headerVisibleHeight ?? 0);

    this.headerComponent?.style.setProperty('--full-open-header-height', `${fullOpenHeaderHeight}px`);
  }

  /**
   * Show and load the menu images on the first sign of intent.
   * Until then the CSS keeps them display:none, so the browser does not fetch
   * them although the closed submenus sit inside the viewport.
   */
  #revealImages = () => {
    if (this.hasAttribute('data-images-revealed')) return;
    this.setAttribute('data-images-revealed', '');
    const images = this.querySelectorAll('img[loading="lazy"]');
    images?.forEach((image) => image.removeAttribute('loading'));
  };

  #cleanupMutationObserver() {
    this.#submenuMutationObserver?.disconnect();
    this.#submenuMutationObserver = null;
  }
}

if (!customElements.get('header-menu')) {
  customElements.define('header-menu', HeaderMenu);
}

/**
 * Find the closest menu item.
 * @param {Element | null | undefined} element
 * @returns {HTMLElement | null}
 */
function findMenuItem(element) {
  if (!(element instanceof Element)) return null;

  if (element?.matches('[slot="more"')) {
    // Select the first overflowing menu item when hovering over the "More" item
    return findMenuItem(element.parentElement?.querySelector('[slot="overflow"]'));
  }

  return element?.querySelector('[ref="menuitem"]');
}

/**
 * Find the closest submenu.
 * @param {Element | null | undefined} element
 * @returns {HTMLElement | null}
 */
function findSubmenu(element) {
  const submenu = element?.parentElement?.querySelector('[ref="submenu[]"]');
  return submenu instanceof HTMLElement ? submenu : null;
}
