// Nur das Raumbild der gewaehlten Farbe und Form laden.
if (!customElements.get('tp-formraum')) {
  customElements.define('tp-formraum', class extends HTMLElement {
    static get observedAttributes() { return ['data-auswahl']; }

    connectedCallback() {
      this.knopf = this.querySelector('button');
      this.knopf.onclick = () => this.groesse(this.knopf.getAttribute('aria-expanded') !== 'true');
      this.anzeigen();
    }

    groesse(gross) {
      this.knopf.setAttribute('aria-expanded', String(gross));
      this.knopf.setAttribute('aria-label', 'Formbeispiel ' + this.dataset.titel + ' – ' + this.dataset.auswahl +
        (gross ? ' verkleinern' : ' vergrößern'));
    }

    attributeChangedCallback() { if (this.knopf) this.anzeigen(); }

    anzeigen() {
      const form = this.dataset.auswahl;
      const quelle = ['organisch', 'rund', 'oval'].includes(form) && this.dataset[form];
      if (quelle && this.quelle === quelle) return;
      this.quelle = quelle;
      this.hidden = true;
      this.foto?.remove();
      this.foto = null;
      this.groesse(false);
      if (!quelle) return;

      const foto = new Image();
      this.foto = foto;
      foto.alt = this.dataset.titel + ' – ' + form;
      foto.onload = () => {
        if (this.foto !== foto) return;
        const root = this.closest('[data-tp-ek]');
        const anfrage = root?.querySelector('[data-anfrage]');
        const ziel = root?.querySelector(anfrage && !anfrage.hidden ? '[data-formraum-anfrage]' : '[data-formraum-kauf]');
        if (!ziel) return;
        this.knopf.prepend(foto);
        ziel.after(this);
        this.hidden = false;
      };
      foto.onerror = () => { if (this.foto === foto) this.foto = null; };
      foto.src = quelle;
    }
  });
}
