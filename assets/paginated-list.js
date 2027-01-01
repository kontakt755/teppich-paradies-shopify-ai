import { Component } from '@theme/component';
import { sectionRenderer } from '@theme/section-renderer';
import { requestIdleCallback, viewTransition } from '@theme/utilities';
import { ThemeEvents } from '@theme/events';
import { PaginatedListAspectRatioHelper } from '@theme/paginated-list-aspect-ratio';

/**
 * A custom element that renders a paginated list of items.
 *
 * @typedef {object} Refs
 * @property {HTMLUListElement} [grid] - The grid element.
 * @property {HTMLSpanElement} [viewMorePrevious] - The view more previous button.
 * @property {HTMLSpanElement} [viewMoreNext] - The view more next button.
 * @property {HTMLElement[]} [cards] - The cards elements.
 * @property {HTMLAnchorElement} [tpBlaetterlink] - TP: Link auf die naechste Seite in der Marke unter dem Raster.
 *
 * @extends Component<Refs>
 */
export default class PaginatedList extends Component {
  /**
   * @type {Map<number, string>}
   */
  pages = new Map();

  /** @type {IntersectionObserver | undefined} */
  infinityScrollObserver;

  /** @type {((value: void) => void) | null} */
  #resolveNextPagePromise = null;

  /** @type {((value: void) => void) | null} */
  #resolvePreviousPagePromise = null;

  /**
   * TP (Aufgabe 3024): Die Vorseite wird erst eingesetzt, wenn der Kunde wirklich
   * nach oben blaettert. Beim Einstieg auf ?page=2 liegt die Marke ueber dem
   * Raster schon im Bild - ohne diese Sperre stand sofort Ware von Seite 1 oben
   * und die Adresse sprang auf Seite 1.
   */
  #previousSentinelLeft = false;

  /** @type {PaginatedListAspectRatioHelper} */
  #aspectRatioHelper;

  #activePageRequest = 0;

  connectedCallback() {
    super.connectedCallback();
    this.#activePageRequest++;

    /** @type {HTMLElement | null} */
    const templateCard = this.querySelector('[ref="cardGallery"]');
    if (templateCard) {
      this.#aspectRatioHelper = new PaginatedListAspectRatioHelper({
        templateCard,
      });
    }

    this.#springeZurKarte();
    this.#fetchPage('next');
    this.#fetchPage('previous');
    this.#observeViewMore();

    // Listen for filter updates to clear cached pages
    document.addEventListener(ThemeEvents.FilterUpdate, this.#handleFilterUpdate);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#activePageRequest++;
    if (this.infinityScrollObserver) {
      this.infinityScrollObserver.disconnect();
    }
    // Remove the filter update listener
    document.removeEventListener(ThemeEvents.FilterUpdate, this.#handleFilterUpdate);
  }

  /**
   * TP: Rueckkehr vom Produkt. product-card.js hat Seite und Karten-ID in den
   * Verlaufseintrag geschrieben; hier kommt die Karte wieder in die Bildmitte.
   * Bis die Seite fertig geladen ist, wird nachgezogen, danach und bei jeder
   * eigenen Bewegung des Kunden nicht mehr.
   */
  #springeZurKarte() {
    if (!history.state?.tpRuecksprung || !window.location.hash) return;
    const karte = document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.closest('[data-page]');
    if (!karte || !this.contains(karte)) return;

    const ereignisse = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
    const springe = () => karte.scrollIntoView({ block: 'center', behavior: 'instant' });
    let kundeBewegt = false;
    const bewegt = () => {
      kundeBewegt = true;
    };
    const fertig = () => {
      if (!kundeBewegt) springe();
      for (const name of ereignisse) window.removeEventListener(name, bewegt);
      // Erst nach dem Laden zurueck auf "auto": vorher setzt der Browser sonst
      // doch noch die alte Scrollhoehe (Browsertest 2026-12-22).
      setTimeout(() => {
        history.scrollRestoration = 'auto';
      }, 1000);
    };

    history.scrollRestoration = 'manual';
    springe();
    for (const name of ereignisse) window.addEventListener(name, bewegt, { passive: true });
    if (document.readyState === 'complete') fertig();
    else window.addEventListener('load', fertig, { once: true });
  }

  #observeViewMore() {
    const { viewMorePrevious, viewMoreNext } = this.refs;

    // Return if neither element exists
    if (!viewMorePrevious && !viewMoreNext) return;

    // Create observer if it doesn't exist
    if (!this.infinityScrollObserver) {
      this.infinityScrollObserver = new IntersectionObserver(
        async (entries) => {
          // Wait for any in-progress view transitions to finish
          if (viewTransition.current) await viewTransition.current;

          for (const entry of entries) {
            if (!entry.isIntersecting && entry.target === this.refs.viewMorePrevious) {
              this.#previousSentinelLeft = true;
            }
            if (entry.isIntersecting) {
              // Use current refs to check which element triggered
              const { viewMorePrevious, viewMoreNext } = this.refs;

              if (entry.target === viewMorePrevious) {
                if (this.#previousSentinelLeft) this.#renderPreviousPage();
              } else if (entry.target === viewMoreNext) {
                this.#renderNextPage();
              }
            }
          }
        },
        {
          rootMargin: '100px',
        }
      );
    }

    // Observe the view more elements
    if (viewMorePrevious) {
      this.infinityScrollObserver.observe(viewMorePrevious);
    }

    if (viewMoreNext) {
      this.infinityScrollObserver.observe(viewMoreNext);
    }
  }

  /**
   * @param {{ page: number, url?: URL } | undefined} pageInfo - The page info
   * @returns {boolean} Whether to use the page
   */
  #shouldUsePage(pageInfo) {
    if (!pageInfo) return false;

    const { grid } = this.refs;
    const lastPage = grid?.dataset.lastPage;

    if (!lastPage || pageInfo.page < 1 || pageInfo.page > Number(lastPage)) return false;

    return true;
  }

  /**
   * @param {"previous" | "next"} type
   */
  async #fetchPage(type) {
    const page = this.#getPage(type);
    const requestId = this.#activePageRequest;
    const pendingRender = type === 'next' ? this.#resolveNextPagePromise : this.#resolvePreviousPagePromise;

    // Always resolve the promise, even if we can't fetch the page
    const resolvePromise = () => {
      pendingRender?.();
      if (type === 'next' && this.#resolveNextPagePromise === pendingRender) {
        this.#resolveNextPagePromise = null;
      } else if (type === 'previous' && this.#resolvePreviousPagePromise === pendingRender) {
        this.#resolvePreviousPagePromise = null;
      }
    };

    if (!page || !this.#shouldUsePage(page)) {
      // Resolve the promise even if we can't fetch
      resolvePromise();
      return;
    }

    try {
      await this.#fetchSpecificPage(page.page, page.url);
    } catch (error) {
      if (error?.name === 'AbortError' && requestId === this.#activePageRequest) this.#activePageRequest++;
      // Prefetch darf nicht navigieren. Der aktive Abruf behandelt einen fehlenden Inhalt.
    } finally {
      resolvePromise();
    }
  }

  /**
   * @param {number} pageNumber - The page number to fetch
   * @param {URL} [url] - Optional URL, will be constructed if not provided
   */
  async #fetchSpecificPage(pageNumber, url = undefined) {
    const pageInfo = { page: pageNumber, url };

    if (!url) {
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.set('page', pageNumber.toString());
      newUrl.hash = '';
      pageInfo.url = newUrl;
    }

    if (!this.#shouldUsePage(pageInfo)) return;
    const requestId = this.#activePageRequest;
    const sourceUrl = window.location.href;
    const pageContent = await sectionRenderer.getSectionHTML(this.sectionId, true, pageInfo.url);
    if (this.#isCurrentPageRequest(requestId, sourceUrl)) this.pages.set(pageNumber, pageContent);
  }

  async #renderNextPage() {
    const { grid } = this.refs;

    if (!grid) return;

    const nextPage = this.#getPage('next');

    if (!nextPage || !this.#shouldUsePage(nextPage)) return;
    const requestId = ++this.#activePageRequest;
    const sourceUrl = window.location.href;
    let nextPageItemElements = this.#getGridForPage(nextPage.page);

    if (!nextPageItemElements) {
      const promise = new Promise((res) => {
        this.#resolveNextPagePromise = res;
      });

      // Trigger the fetch for this page
      this.#fetchPage('next');

      await promise;
      nextPageItemElements = this.#getGridForPage(nextPage.page);
    }

    if (!this.#isCurrentPageRequest(requestId, sourceUrl)) return;
    if (!nextPageItemElements) return this.#openPage(nextPage.url, sourceUrl);

    grid.append(...nextPageItemElements);

    this.#aspectRatioHelper.processNewElements();

    // TP: ersetzen statt anhaengen - sonst braucht "Zurueck" je nachgeladener Seite einen Druck.
    history.replaceState(history.state, '', nextPage.url.toString());
    this.#setzeBlaetterlink(nextPage);

    requestIdleCallback(() => {
      this.#fetchPage('next');
    });
  }

  /**
   * TP (Aufgabe 3531): Unter dem Raster steht ein echter Link auf die naechste Seite
   * (snippets/product-grid). Nach dem Nachladen zeigt er auf die naechste noch nicht
   * geladene Seite; ist die letzte geladen, entfaellt er. Steht der Fokus gerade
   * darauf, bleibt er stehen - sonst fiele der Fokus an den Seitenanfang.
   *
   * @param {{ page: number, url: URL }} geladen - Die eben eingesetzte Seite
   */
  #setzeBlaetterlink(geladen) {
    const link = this.refs.tpBlaetterlink;
    if (!link) return;

    const folge = new URL(geladen.url);
    folge.searchParams.set('page', (geladen.page + 1).toString());

    if (this.#shouldUsePage({ page: geladen.page + 1 })) {
      link.setAttribute('href', folge.pathname + folge.search);
    } else if (document.activeElement !== link) {
      link.remove();
    }
  }

  async #renderPreviousPage() {
    const { grid } = this.refs;

    if (!grid) return;

    const previousPage = this.#getPage('previous');
    if (!previousPage || !this.#shouldUsePage(previousPage)) return;
    const requestId = ++this.#activePageRequest;
    const sourceUrl = window.location.href;

    let previousPageItemElements = this.#getGridForPage(previousPage.page);
    if (!previousPageItemElements) {
      const promise = new Promise((res) => {
        this.#resolvePreviousPagePromise = res;
      });

      // Trigger the fetch for this page
      this.#fetchPage('previous');

      await promise;
      previousPageItemElements = this.#getGridForPage(previousPage.page);
    }

    if (!this.#isCurrentPageRequest(requestId, sourceUrl)) return;
    if (!previousPageItemElements) return this.#openPage(previousPage.url, sourceUrl);

    // Store the current scroll position and height of the first element
    const scrollTop = window.scrollY;
    // TP: erste Karte statt erstes Kind - das erste Kind ist ein <script> ohne
    // Flaeche, damit blieb der Ausgleich der Scrollposition wirkungslos.
    const firstElement = grid.querySelector(':scope > [data-page]') ?? grid.firstElementChild;
    const oldHeight = firstElement ? firstElement.getBoundingClientRect().top + window.scrollY : 0;

    // Prepend the new elements
    grid.prepend(...previousPageItemElements);

    this.#aspectRatioHelper.processNewElements();

    history.replaceState(history.state, '', previousPage.url.toString());

    // Calculate and adjust scroll position to maintain the same view
    if (firstElement) {
      const newHeight = firstElement.getBoundingClientRect().top + window.scrollY;
      const heightDiff = newHeight - oldHeight;
      window.scrollTo({
        top: scrollTop + heightDiff,
        behavior: 'instant',
      });
    }

    requestIdleCallback(() => {
      this.#fetchPage('previous');
    });
  }

  /**
   * @param {"previous" | "next"} type
   * @returns {{ page: number, url: URL } | undefined}
   */
  #getPage(type) {
    const { cards } = this.refs;
    const isPrevious = type === 'previous';

    if (!Array.isArray(cards)) return;

    const targetCard = cards[isPrevious ? 0 : cards.length - 1];

    if (!targetCard) return;

    const currentCardPage = Number(targetCard.dataset.page);
    const page = isPrevious ? currentCardPage - 1 : currentCardPage + 1;

    const url = new URL(window.location.href);
    url.searchParams.set('page', page.toString());
    url.hash = '';

    return {
      page,
      url,
    };
  }

  /**
   * @param {number} page
   * @returns {NodeListOf<Element> | undefined}
   */
  #getGridForPage(page) {
    const pageHTML = this.pages.get(page);

    if (!pageHTML) return;

    const parsedPage = new DOMParser().parseFromString(pageHTML, 'text/html');
    const gridElement = parsedPage.querySelector('[ref="grid"]');
    if (!gridElement) return;
    return gridElement.querySelectorAll(':scope > [ref="cards[]"]');
  }

  get sectionId() {
    const id = this.getAttribute('section-id');

    if (!id) throw new Error('The section-id attribute is required');

    return id;
  }

  #isCurrentPageRequest(requestId, sourceUrl) {
    return this.isConnected && requestId === this.#activePageRequest && window.location.href === sourceUrl;
  }

  #openPage(url, sourceUrl) {
    const target = new URL(url);
    target.searchParams.delete('section_id');
    target.hash = new URL(sourceUrl).hash;
    window.location.assign(target.toString());
  }

  /**
   * Handle filter updates by clearing cached pages
   */
  #handleFilterUpdate = () => {
    this.#activePageRequest++;
    this.pages.clear();

    // Resolve any pending promises to unblock waiting renders
    this.#resolveNextPagePromise?.();
    this.#resolvePreviousPagePromise?.();

    this.#resolveNextPagePromise = null;
    this.#resolvePreviousPagePromise = null;

    // Store the current lastPage value to detect when it changes
    const currentLastPage = this.refs.grid?.dataset.lastPage;

    // We need to wait for the DOM to be updated with the new filtered content
    // Using mutation observer to detect when the grid actually updates
    const observer = new MutationObserver(() => {
      // Check if data-last-page changed
      const newLastPage = this.refs.grid?.dataset.lastPage;

      if (newLastPage !== currentLastPage) {
        observer.disconnect();

        // Check if component is still connected
        if (!this.isConnected) {
          return;
        }

        // Now the DOM has been updated with the new filtered content
        this.#observeViewMore();

        // Fetch the next page
        this.#fetchPage('next');
      }
    });

    // Observe the grid for changes
    const { grid } = this.refs;
    if (grid) {
      observer.observe(grid, {
        attributes: true,
        attributeFilter: ['data-last-page'],
        childList: true, // Also watch for child changes in case the whole grid is replaced
      });

      // Set a timeout as a fallback in case the mutation never fires
      setTimeout(() => {
        if (observer) {
          observer.disconnect();
        }
      }, 3000);
    }
  };
}
