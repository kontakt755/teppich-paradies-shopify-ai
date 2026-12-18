// Historischer Dateiname. Nur fertige Raumfotos der passenden Variante laden.
if (!customElements.get('tp-formraum')) {
  customElements.define('tp-formraum', class extends HTMLElement {
    static get observedAttributes() { return ['data-auswahl']; }

    connectedCallback() { this.anzeigen(); }
    attributeChangedCallback() { this.anzeigen(); }

    anzeigen() {
      const link = this.querySelector('a');
      if (!link) return;
      if (!this.dataset.auswahl || this.dataset.auswahl !== this.dataset.formbeispiel) {
        this.hidden = true;
        link.replaceChildren();
        return;
      }
      if (link.firstElementChild) return;
      const foto = new Image();
      foto.alt = this.dataset.titel + ' – organische Form';
      foto.onload = () => {
        if (link.contains(foto)) this.hidden = false;
      };
      foto.onerror = () => foto.remove();
      link.appendChild(foto);
      foto.src = link.href;
    }
  });
}
