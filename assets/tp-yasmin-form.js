// Geometrie und Ausschnitt gelten nur fuer das freigegebene Yasmin-Musterfoto.
if (!customElements.get("tp-yasmin-form")) {
  customElements.define(
    "tp-yasmin-form",
    class extends HTMLElement {
      connectedCallback() {
        this.group = this.closest('[data-schritt="form"]').querySelector(
          "[data-formen]",
        );
        this.photo = new Image();
        this.photo.onload = this.update;
        this.group.addEventListener("change", this.update);
        window.addEventListener("pageshow", this.update);
        this.photo.src = this.dataset.src;
      }
      disconnectedCallback() {
        this.photo.onload = null;
        this.group.removeEventListener("change", this.update);
        window.removeEventListener("pageshow", this.update);
      }
      update = () => {
        const i = ["rechteck", "oval", "organisch"].indexOf(
          this.group.querySelector("input:checked")?.value,
        );
        this.hidden = true;
        if (i < 0 || !this.photo.naturalWidth) return;
        const c = this.querySelector("canvas").getContext("2d");
        if (!c) return;
        draw(c, this.photo, i);
        this.querySelector("span").textContent =
          "Formbeispiel · " + ["Rechteck", "Oval", "Organische Form"][i];
        this.hidden = false;
      };
    },
  );
  function draw(c, im, i) {
    const paths = [
      "M5 4H35V24H5Z",
      "M34 14A14 10 0 1 1 6 14A14 10 0 1 1 34 14Z",
      "M8 16 C5 8 14 3 20 7 C26 10 35 5 34 13 C33 21 27 25 20 22 C14 20 10 23 8 16 Z",
    ];
    // Der Flor bleibt ein einziger zusammenhaengender Fotoausschnitt.
    const g = c.createLinearGradient(0, 0, 1100, 1120);
    g.addColorStop(0, "#f8f6f1");
    g.addColorStop(1, "#e1ddd6");
    c.fillStyle = g;
    c.fillRect(0, 0, 1500, 1120);
    let p = new Path2D();
    p.addPath(
      new Path2D(paths[i]),
      new DOMMatrix([
        i === 2 ? 45 : 39,
        0,
        0,
        i === 2 ? 41 : 35,
        i === 2 ? -167 : -30,
        i === 2 ? -26 : 70,
      ]),
    );
    const contour = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "path",
    );
    contour.setAttribute("d", paths[i]);
    const length = contour.getTotalLength(),
      pos = (d) => {
        const q = contour.getPointAtLength((d + length) % length);
        return [
          q.x * (i === 2 ? 45 : 39) + (i === 2 ? -167 : -30),
          q.y * (i === 2 ? 41 : 35) + (i === 2 ? -26 : 70),
        ];
      };
    let seed = 217;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    c.save();
    c.lineJoin = "round";
    c.lineCap = "round";
    for (const [blur, x, y, color] of [
      [48, 12, 28, "#39271852"],
      [15, 4, 19, "#21191483"],
      [5, 1, 16, "#160f0990"],
    ]) {
      c.save();
      c.shadowColor = color;
      c.shadowBlur = blur;
      c.shadowOffsetX = x;
      c.shadowOffsetY = y;
      c.fillStyle = "#252224";
      c.fill(p);
      c.lineWidth = 19;
      c.strokeStyle = "#282628";
      c.stroke(p);
      c.restore();
    }
    for (let y = 13; y >= 0; y--) {
      c.save();
      c.translate(0, y);
      c.lineWidth = 21;
      c.strokeStyle = y > 9 ? "#262429" : "#47434a";
      c.stroke(p);
      c.restore();
    }
    const pile = new Path2D(p);
    for (let d = 0; d < length;) {
      const [x, y] = pos(d),
        [u, v] = pos(d + 0.04);
      const speed = Math.hypot(u - x, v - y) / 0.04;
      if (speed < 1) {
        d += 0.01;
        continue;
      }
      const angle = Math.atan2(v - y, u - x);
      const front = Math.max(0, -Math.cos(angle));
      const depth = 10 + 12 * front + rnd();
      c.save();
      c.translate(x, y);
      c.rotate(angle);
      for (const [off, w, col] of [
        [0, 4, "#29262b"],
        [0.25, 3, "#5c565d"],
        [0.9, 1.15, "rgba(189,180,185," + (0.24 + rnd() * 0.4) + ")"],
      ]) {
        c.beginPath();
        c.moveTo(off - 1, 2);
        c.quadraticCurveTo(off + 2, -depth * 0.55, off, -depth + 1);
        c.strokeStyle = col;
        c.lineWidth = w;
        c.stroke();
      }
      c.restore();
      const r = 1 + rnd() * 3;
      pile.moveTo(x + r, y);
      pile.arc(x, y, r, 0, Math.PI * 2);
      d += (3.6 + rnd() * 0.8) / speed;
    }
    c.clip(pile);
    c.imageSmoothingQuality = "high";
    c.drawImage(im, 390, 490, 1260, 941, 0, 0, 1500, 1120);
    for (const [w, alpha] of [
      [24, 0.08],
      [12, 0.15],
      [5, 0.18],
    ]) {
      c.strokeStyle = "rgba(20,15,20," + alpha + ")";
      c.lineWidth = w;
      c.stroke(p);
    }
    c.restore();
  }
}
