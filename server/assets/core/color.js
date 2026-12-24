// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Sélecteur de couleur de Hark!, le même dans tous les navigateurs. Chargé par /core/forms.js : il s'ouvre à la place de
// celui du navigateur sur chaque <input type="color"> de la page, sans rien changer dans les outils. Le champ reçoit la
// couleur (#rrggbb) avec les événements « input » et « change » habituels. Sans ce fichier, celui du navigateur sert.
(() => {
  if (window.HarkColor) return;
  const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
  const BASE = ["#ffffff", "#c9ccd6", "#6b7080", "#16171d", "#ff4d5e", "#ff9f43", "#ffd93d", "#3ddc84", "#22d3ee", "#4d7cff", "#9147ff", "#ff5fc4"];
  const RECENT = "hark-couleurs";
  const clamp = (n, max) => Math.min(max, Math.max(0, n));

  // « #abc », « abc » ou « #aabbcc » → « #aabbcc », sinon null.
  function parse(text) {
    const m = HEX.exec(String(text).trim());
    return m ? "#" + (m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1]).toLowerCase() : null;
  }
  const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const toHex = (rgb) => "#" + rgb.map((n) => clamp(Math.round(n), 255).toString(16).padStart(2, "0")).join("");
  // Teinte 0-360, saturation et luminosité 0-1.
  function toHsv([r, g, b]) {
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, max ? d / max : 0, max / 255];
  }
  function fromHsv([h, s, v]) {
    const f = (n) => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); };
    return [f(5), f(3), f(1)];
  }
  // Toute couleur CSS opaque (« red », « rgb(…) ») → « #rrggbb » ; null si elle est fausse ou en partie transparente.
  const pen = document.createElement("canvas").getContext("2d");
  function normal(text) {
    const v = String(text).trim();
    if (parse(v)) return parse(v);
    if (!pen || !v || !CSS.supports("color", v)) return null;
    pen.fillStyle = "#000000";
    pen.fillStyle = v;
    return parse(pen.fillStyle);
  }
  window.HarkColor = { parse, normal, toRgb, toHex, toHsv, fromHsv };

  const make = (tag, props = {}, kids = []) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) if (k === "text") n.textContent = v; else n.setAttribute(k, v);
    n.append(...kids);
    return n;
  };
  const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT) || "[]").map(parse).filter(Boolean); } catch { return []; } };
  const remember = (hex) => { try { localStorage.setItem(RECENT, JSON.stringify([hex, ...recent().filter((c) => c !== hex)].slice(0, 12))); } catch {} };

  let current = null; // { input, close }

  function open(input) {
    current?.close();
    const start = parse(input.value) || "#000000";
    let hex = start, hsv = toHsv(toRgb(start));

    const dot = make("i"), area = make("div", { class: "hc-area", tabindex: "0", role: "slider", "aria-label": "Saturation et luminosité (flèches)", "aria-valuemin": "0", "aria-valuemax": "100" }, [dot]);
    const hue = make("input", { type: "range", class: "hc-hue", min: "0", max: "360", step: "1", "aria-label": "Teinte" });
    const code = make("input", { type: "text", class: "hc-hex", maxlength: "9", spellcheck: "false", autocomplete: "off", "aria-label": "Code hexadécimal", "aria-describedby": "hc-error" });
    const rgb = ["Rouge", "Vert", "Bleu"].map((name) => make("input", { type: "number", min: "0", max: "255", step: "1", "aria-label": name + " (0 à 255)" }));
    const error = make("p", { class: "hc-error", id: "hc-error", role: "status" });
    const field = (name, node) => make("label", {}, [make("span", { text: name }), node]);
    const swatches = (list, label) => make("div", { class: "hc-swatches", role: "group", "aria-label": label }, list.map((c) => {
      const b = make("button", { type: "button", title: c, "aria-label": "Couleur " + c, "data-color": c });
      b.style.background = c;
      b.addEventListener("click", () => pick(c));
      return b;
    }));
    // Couleurs déjà utilisées : celles des autres réglages de l'outil, puis les dernières choisies.
    const used = [...new Set([...[...document.querySelectorAll('input[type="color"]')].filter((x) => x !== input && !x.disabled).map((x) => parse(x.value)), ...recent()])]
      .filter((c) => c && !BASE.includes(c)).slice(0, 12);
    const undo = make("button", { type: "button", class: "btn", text: "Annuler", title: "Revenir à la couleur d'avant" });
    const ok = make("button", { type: "button", class: "btn primary", text: "OK" });
    const buttons = [undo, ok];
    if (window.EyeDropper) {
      const drop = make("button", { type: "button", class: "btn hc-drop", text: "Pipette", title: "Prendre une couleur à l'écran" });
      drop.addEventListener("click", async () => { try { pick(parse((await new EyeDropper().open()).sRGBHex)); } catch {} });
      buttons.unshift(drop);
    }
    const name = input.getAttribute("aria-label") || input.closest("label")?.textContent.trim() || "Couleur";
    const box = make("div", { class: "hark-color", role: "dialog", "aria-modal": "true", "aria-label": name + " : choisir une couleur" }, [
      area, hue,
      make("div", { class: "hc-fields" }, [field("Hexa", code), field("R", rgb[0]), field("V", rgb[1]), field("B", rgb[2])]),
      error, swatches(BASE, "Palette"),
      ...(used.length ? [make("span", { class: "hc-title", text: "Déjà utilisées" }), swatches(used, "Couleurs déjà utilisées")] : []),
      make("div", { class: "hc-buttons" }, buttons),
    ]);

    // skip : le champ en cours de saisie n'est pas réécrit.
    function paint(skip) {
      const [h, s, v] = hsv, values = toRgb(hex);
      area.style.setProperty("--hue", Math.round(h));
      dot.style.left = s * 100 + "%";
      dot.style.top = (1 - v) * 100 + "%";
      dot.style.background = hex;
      area.setAttribute("aria-valuenow", Math.round(s * 100));
      area.setAttribute("aria-valuetext", `Saturation ${Math.round(s * 100)} %, luminosité ${Math.round(v * 100)} %, ${hex}`);
      hue.value = Math.round(h);
      if (skip !== code) code.value = hex;
      rgb.forEach((n, i) => { if (skip !== n) n.value = values[i]; });
      box.querySelectorAll("[data-color]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.color === hex)));
    }
    function fail(node, message) {
      node.setAttribute("aria-invalid", "true");
      error.textContent = message;
    }
    function clean() {
      for (const n of [code, ...rgb]) n.removeAttribute("aria-invalid");
      error.textContent = "";
    }
    function apply(next, skip) {
      clean();
      const changed = next !== hex;
      hex = next;
      paint(skip);
      if (!changed) return;
      input.value = hex;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    function pick(next, skip) {
      const to = toHsv(toRgb(next));
      if (!to[1]) to[0] = hsv[0]; // un gris garde la teinte choisie
      hsv = to;
      apply(next, skip);
    }
    const slide = (h, s, v) => { hsv = [h, clamp(s, 1), clamp(v, 1)]; apply(toHex(fromHsv(hsv))); };

    area.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      e.preventDefault();
      area.focus();
      area.setPointerCapture(e.pointerId);
      const at = (ev) => { const r = area.getBoundingClientRect(); slide(hsv[0], (ev.clientX - r.left) / r.width, 1 - (ev.clientY - r.top) / r.height); };
      at(e);
      area.onpointermove = at;
      area.onpointerup = area.onpointercancel = () => { area.onpointermove = null; };
    });
    area.addEventListener("keydown", (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!d) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.1 : 0.01;
      slide(hsv[0], hsv[1] + d[0] * step, hsv[2] + d[1] * step);
    });
    hue.addEventListener("input", () => slide(Number(hue.value), hsv[1], hsv[2]));
    code.addEventListener("input", () => {
      const c = parse(code.value);
      if (c) pick(c, code); else fail(code, "Écris 6 chiffres ou lettres de A à F, comme #9147ff.");
    });
    for (const n of rgb) n.addEventListener("input", () => {
      const values = rgb.map((x) => (x.value === "" ? NaN : Number(x.value)));
      if (values.every((x) => Number.isInteger(x) && x >= 0 && x <= 255)) pick(toHex(values), n);
      else fail(n, "Chaque valeur va de 0 à 255.");
    });
    // Saisie abandonnée : le champ reprend la vraie couleur.
    for (const n of [code, ...rgb]) n.addEventListener("change", () => { clean(); paint(); });

    function place() {
      if (!input.isConnected) return close(false);
      const r = input.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, m = 8;
      const below = r.bottom + 6 + h <= innerHeight - m, above = r.top - 6 - h >= m;
      box.style.left = Math.max(m, Math.min(r.left, innerWidth - w - m)) + "px";
      box.style.top = Math.max(m, Math.min(below || !above ? r.bottom + 6 : r.top - 6 - h, innerHeight - h - m)) + "px";
    }
    function close(focus = true) {
      if (current?.input !== input) return;
      current = null;
      removeEventListener("pointerdown", outside, true);
      removeEventListener("keydown", keys, true);
      removeEventListener("scroll", onScroll, true);
      removeEventListener("resize", place);
      box.remove();
      if (hex !== start) { remember(hex); input.dispatchEvent(new Event("change", { bubbles: true })); }
      if (focus && input.isConnected) input.focus();
    }
    const outside = (e) => { if (!box.contains(e.target) && e.target !== input) close(false); };
    const onScroll = (e) => { if (!box.contains(e.target)) place(); };
    // Avant les fenêtres qui l'entourent : Échap ne ferme que le sélecteur, Tab reste dedans.
    const keys = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); return close(); }
      if (e.key === "Enter" && e.target.matches?.(".hark-color input")) { e.preventDefault(); e.stopImmediatePropagation(); return close(); }
      if (e.key !== "Tab") return;
      const all = [...box.querySelectorAll("[tabindex],input,button")], first = all[0], last = all.at(-1);
      if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    undo.addEventListener("click", () => { pick(start); close(); });
    ok.addEventListener("click", () => close());

    // Dans la fenêtre qui contient le champ, s'il y en a une : elle reste ouverte.
    (input.closest(".grad-pop, dialog") || document.body).append(box);
    if (box.showPopover) { box.popover = "manual"; box.showPopover(); } // au-dessus de tout, jamais coupé
    current = { input, close };
    paint();
    place();
    addEventListener("pointerdown", outside, true);
    addEventListener("keydown", keys, true);
    addEventListener("scroll", onScroll, true);
    addEventListener("resize", place);
    area.focus({ preventScroll: true });
  }

  const target = (e) => (e.target instanceof HTMLInputElement && e.target.type === "color" && !e.target.disabled ? e.target : null);
  addEventListener("click", (e) => {
    const input = target(e);
    if (!input) return;
    e.preventDefault(); // pas la fenêtre du navigateur
    if (current?.input === input) current.close(); else open(input);
  }, true);
  addEventListener("keydown", (e) => {
    const input = target(e);
    if (!input || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    open(input);
  }, true);
  addEventListener("keyup", (e) => { if (target(e) && e.key === " ") e.preventDefault(); }, true);
})();
