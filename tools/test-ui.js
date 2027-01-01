// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Test de l'interface dans un vrai navigateur (Chrome ou Edge sans fenêtre, piloté par le protocole DevTools, sans
// dépendance) : l'accueil et chacun de ses onglets, le panel, les pages des outils, l'éditeur de la scène Hark! et la
// page de la scène. Échoue sur toute erreur JavaScript, et vérifie quelques gestes (cartes qui se replient, ajout d'un
// overlay, alignement, annuler).
//   node tools/test-ui.js http://localhost:3198
// L'adresse est obligatoire : sans elle, le test écrirait dans le Hark! de tous les jours (port 3000).
// Hark! doit déjà tourner à cette adresse (données de test : la mise en page créée est supprimée à la fin).
// Une seule partie, pour les lancer en même temps : node tools/test-ui.js http://localhost:3198 accueil|assistant|couleurs|pages|reprise|scene
// CHROME=<chemin> pour choisir le navigateur.

const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { check, finish, wait, interrupted } = require("./test-lib");

if (!/^https?:\/\/./.test(process.argv[2] || "")) { console.error("Adresse du Hark! de test à donner : node tools/test-ui.js http://localhost:3198"); process.exit(2); }
const BASE = process.argv[2].replace(/\/$/, "");
const PORT = new URL(BASE).port || "80";
const PART = process.argv[3] || "";
if (PART && !["accueil", "assistant", "couleurs", "pages", "reprise", "scene"].includes(PART)) { console.error("Partie inconnue : " + PART); process.exit(2); }
const want = (part) => !PART || PART === part;

function findBrowser() {
  const list = [
    process.env.CHROME,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  ].filter(Boolean);
  return list.find((p) => fs.existsSync(p));
}

// --- Client DevTools minimal ---------------------------------------------------------------------
class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.handlers = [];
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      } else if (msg.method) for (const h of this.handlers) h(msg);
    };
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => { if (this.pending.delete(id)) reject(new Error("DevTools ne répond pas : " + method)); }, 20000);
    });
  }
}

(async () => {
  const exe = findBrowser();
  if (!exe) { console.log("Navigateur introuvable (Chrome ou Edge) : indique-le avec CHROME=<chemin>."); process.exit(1); }
  try { await fetch(BASE + "/api/status"); } catch { console.log(`Hark! ne répond pas sur ${BASE}.`); process.exit(1); }

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hark-ui-"));
  const debugPort = 9300 + Math.floor(Math.random() * 500);
  const browser = spawn(exe, ["--headless=new", `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, "--no-first-run",
    "--no-default-browser-check", "--disable-gpu", "--no-sandbox", "--window-size=1400,1000", "--autoplay-policy=no-user-gesture-required", "about:blank"],
  { stdio: ["ignore", "ignore", "pipe"] });
  let browserLog = ""; // affiché seulement si le navigateur ne démarre pas
  let browserEnd = null;
  browser.stderr.on("data", (d) => { browserLog = (browserLog + d).slice(-3000); });
  browser.on("error", (err) => { browserEnd = err.message; });
  const quit = () => { try { browser.kill(); } catch {} };
  process.on("exit", () => { quit(); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} });

  // Jusqu'à 60 s : Chrome démarre parfois lentement sur les machines de la CI.
  let info = null;
  const started = Date.now();
  while (!info && !browserEnd && Date.now() - started < 60000) {
    try { info = await (await fetch(`http://127.0.0.1:${debugPort}/json/version`, { signal: AbortSignal.timeout(5000) })).json(); } catch { await wait(250); }
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (!info) {
    console.log(`Le navigateur n'a pas démarré (${seconds} s)${browserEnd ? " : " + browserEnd : ""}.\n${browserLog}`);
    process.exit(1);
  }
  console.log(`Navigateur prêt en ${seconds} s.`);
  const ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const cdp = new Cdp(ws);
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const S = (m, p) => cdp.send(m, p, sessionId);

  // Erreurs de la page : exceptions non rattrapées et console.error (hors ressources réseau absentes).
  let errors = [];
  let loaded = null;
  cdp.handlers.push((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params.exceptionDetails;
      errors.push((d.exception && d.exception.description || d.text || "").split("\n")[0] + (d.url ? ` (${d.url}:${d.lineNumber + 1})` : ""));
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      errors.push("console.error : " + msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200));
    }
    if (msg.method === "Page.loadEventFired" && loaded) loaded();
  });
  await S("Page.enable");
  await S("Runtime.enable");

  const evaluate = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  async function open(url, settle = 1500) {
    errors = [];
    const done = new Promise((r) => { loaded = r; });
    await S("Page.navigate", { url });
    await Promise.race([done, wait(15000)]);
    loaded = null;
    await wait(settle);
  }
  const noErrors = (name) => check(name + " : aucune erreur JavaScript", errors.length === 0, errors.slice(0, 3).join(" | "));
  const coreFetch = (p, body) => fetch(BASE + p, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE }, body: JSON.stringify(body),
  });

  if (want("assistant")) {
  // --- Assistant de démarrage : faux Hark! tout neuf, aucune demande n'atteint le vrai -------------------
  const fake = await S("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.pathname === "/") {
    const real = window.fetch.bind(window), json = (d) => new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });
    const w = window.__w = { twitch: false, obs: "password", used: [], posts: [] };
    const tool = (id, name, extra) => ({ id, name, icon: "🔔", description: "Essai", version: "1", status: "active", enabled: true, permissions: [], dependencies: [], dependents: [], panel: [], home: [], sources: [], ...extra });
    w.tools = [tool("compteurs", "Compteurs"), tool("alertes", "Alertes"), tool("autre", "Autre", { status: "pending", enabled: false })];
    window.fetch = async (u, o = {}) => {
      const url = String(u?.url || u).replace(location.origin, "");
      if ((o.method || "GET") !== "GET") {
        w.posts.push([url, o.body]);
        if (url === "/api/obs/settings") w.obs = "connected";
        if (url === "/api/plugins/disable") Object.assign(w.tools.find((t) => t.id === JSON.parse(o.body).id), { status: "disabled", enabled: false });
        return json({});
      }
      if (url === "/api/status") return json({ connected: w.twitch, login: w.twitch ? "essai" : null, eventSub: "connecté", missingScopes: [], refused: w.refused || [], bot: {}, crash: null });
      if (url === "/api/obs") return json({ state: w.obs, enabled: true, port: 4455, history: [], alerts: [], bitrate: {} });
      if (url === "/api/plugins") return json(w.tools);
      if (url === "/api/sources") return json({ obs: { connected: w.obs === "connected", scenes: ["Jeu"], current: "Jeu" }, others: 0, plugins: [
        { id: "compteurs", name: "Compteurs", icon: "🔢", sources: [{ page: "c.html", label: "C", icon: "", url: "http://x/", width: 1, height: 1 }], versions: [], used: [] },
        { id: "alertes", name: "Alertes", icon: "🔔", sources: [{ page: "a.html", label: "A", icon: "", url: "http://x/", width: 1, height: 1 }], versions: [], used: w.used }] });
      return real(u, o);
    };
  }` });
  await open(BASE + "/", 1500);
  const fresh = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), d = () => document.querySelector("dialog.assistant"), t = (s) => d().querySelector(s)?.textContent.trim();
    const done = () => [...d().querySelectorAll(".assistant-steps li")].map((x) => +x.classList.contains("done")).join(""), next = () => d().querySelector(":scope > .row .btn:last-child");
    const out = { auto: !!d()?.open, first: t("h3"), link: d()?.querySelector('a[href="/auth"]')?.textContent, skip: next()?.textContent };
    __w.twitch = true; __w.refused = [{ type: "x", label: "raids", reason: "refusé" }]; await w(3400); out.refused = t(".obs-state.tone-warn p"); __w.refused = []; await w(3400); out.twitch = done(); out.cont = next().textContent; next().click(); await w(400);
    out.obsStep = t("h3"); const pw = d().querySelector("input[type=password]"); pw.value = "x-essai"; await w(3400); out.kept = d().querySelector("input[type=password]").value;
    d().querySelector("form button").click(); await w(1700); out.obs = done(); out.formGone = d().querySelector("form").hidden; next().click(); await w(400);
    out.tools = [...d().querySelectorAll(".assistant-list li")].slice(0, 3).map((x) => x.querySelector("b").textContent + ":" + (x.querySelector("input") ? x.querySelector("input").checked : x.querySelector("button")?.textContent));
    d().querySelector(".assistant-list input").click(); await w(600); out.off = d().querySelector(".assistant-list input").checked; next().click(); await w(400);
    out.overlays = [...d().querySelectorAll(".assistant-list b")].map((x) => x.textContent); out.after3 = done();
    __w.used.push({ page: "a.html", version: null, source: "A", scenes: ["Jeu"] }); await w(3400); out.placed = t(".assistant-list p.ok"); next().click(); await w(400);
    out.last = next().textContent; [...d().querySelectorAll("button")].find((b) => b.textContent.includes("fausse alerte")).click(); await w(300);
    out.posts = __w.posts.filter((p) => /obs.settings|plugins|test/.test(p[0])); out.step = sessionStorage.getItem("hark-assistant-etape"); return out;`);
  check("assistant : s'ouvre tout seul sur un Hark! neuf, à la connexion Twitch", fresh.auto && fresh.first.includes("Twitch") && fresh.link === "Connecter Twitch" && fresh.skip === "Passer cette étape", JSON.stringify(fresh));
  check("assistant : événements refusés par Twitch signalés", String(fresh.refused).includes("raids"), JSON.stringify(fresh.refused));
  check("assistant : suit Twitch et OBS en direct, sans effacer le mot de passe en cours de saisie", fresh.twitch === "10000" && fresh.cont === "Continuer" && fresh.kept === "x-essai" && fresh.obs.startsWith("11") && fresh.formGone, JSON.stringify(fresh));
  check("assistant : outils mis en pause sur place, un outil qui attend un accord n'est jamais activé d'ici", fresh.tools.join() === "Compteurs:true,Alertes:true,Autre:Voir" && fresh.off === false, JSON.stringify(fresh));
  check("assistant : alertes proposées d'abord, overlay reconnu une fois posé", fresh.overlays.join() === "Alertes,Compteurs" && fresh.after3.startsWith("111") && fresh.placed === "✓ Dans OBS : Jeu", JSON.stringify(fresh));
  check("assistant : fausse alerte pour l'outil Alertes seulement", fresh.last === "Terminer" && fresh.posts.at(-1)[1] === '{"type":"channel.follow","plugin":"alertes"}', JSON.stringify(fresh.posts));
  noErrors("assistant");
  await open(BASE + "/", 1500);
  const again = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), d = () => document.querySelector("dialog.assistant");
    const out = { reopened: !!d()?.open, at: d()?.querySelector("[aria-current]")?.textContent, step: sessionStorage.getItem("hark-assistant-etape") };
    d()?.querySelector(".assistant-head button").click(); await w(900); out.closed = !d().open; out.forgotten = sessionStorage.getItem("hark-assistant-etape") === null;
    out.banner = document.getElementById("setup").innerText; document.querySelector("#setup .btn.primary").click(); await w(900); out.next = d().querySelector("h3").textContent; return out;`);
  check("assistant : rouvert à la même étape après un rechargement (retour de Twitch)", again.reopened && again.at === "Essai", JSON.stringify(again));
  check("assistant : « Plus tard » le ferme, le bandeau de l'accueil le reprend où il manque quelque chose", again.closed && again.forgotten && again.banner.includes("Encore 3 étapes") && again.next.includes("Twitch"), JSON.stringify(again));
  await evaluate(`document.querySelector(".assistant-head button").click();`); await open(BASE + "/", 1500);
  check("assistant : ne s'impose pas une deuxième fois", await evaluate(`return !document.querySelector("dialog.assistant[open]");`));
  await S("Page.removeScriptToEvaluateOnNewDocument", { identifier: fake.identifier });
  }

  if (want("couleurs")) {
  // --- Sélecteur de couleur, sur la page de réglages du Chat : aucun réglage n'est enregistré ----------------
  const block = await S("Page.addScriptToEvaluateOnNewDocument", { source: `{ const real = window.fetch.bind(window); window.__posts = 0;
    window.fetch = async (u, o = {}) => { if ((o.method || "GET") === "GET") return real(u, o); window.__posts++; return new Response("{}", { headers: { "Content-Type": "application/json" } }); }; }` });
  const key = async (k, code, modifiers = 0, text) => {
    await S("Input.dispatchKeyEvent", { type: "keyDown", key: k, windowsVirtualKeyCode: code, modifiers, ...(text ? { text } : {}) });
    await S("Input.dispatchKeyEvent", { type: "keyUp", key: k, windowsVirtualKeyCode: code, modifiers });
    await wait(60);
  };
  const state = () => evaluate(`const p = document.querySelector(".hark-color"), a = document.activeElement, r = p?.getBoundingClientRect();
    return { open: !!p, value: __c.value, code: p?.querySelector(".hc-hex").value, rgb: p && [...p.querySelectorAll("input[type=number]")].map((n) => n.value).join(), error: p?.querySelector(".hc-error").textContent,
      focus: a === __c ? "champ" : p?.contains(a) ? "sélecteur" : a.id || a.tagName, pop: !document.querySelector(".grad-pop:not([hidden])") ? "fermée" : "ouverte", inside: !!r && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, box: r && [r.left, r.top, r.right, r.bottom, innerWidth, innerHeight].map(Math.round).join() };`);
  const type = (sel, value) => evaluate(`const n = document.querySelectorAll(".hark-color " + ${JSON.stringify(sel)})[0]; n.focus(); n.value = ${JSON.stringify(value)}; n.dispatchEvent(new Event("input", { bubbles: true }));`);
  await open(`http://chat.localhost:${PORT}/plugins/chat/panel.html`);
  await evaluate(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Texte des messages").click(); await new Promise((r) => setTimeout(r, 200));
    const s = [...document.querySelectorAll(".grad-swatch")].find((b) => b.checkVisibility()); s.click(); window.__c = s.parentElement.querySelector("input[type=color]"); __c.focus();`);
  await key("Enter", 13);
  let st = await state();
  const first = st.value;
  check("couleurs : s'ouvre au clavier, dans la page, avec la couleur du réglage", st.open && st.inside && st.focus === "sélecteur" && st.code === first, JSON.stringify(st));
  await type(".hc-hex", "#0f8"); st = await state();
  check("couleurs : code court accepté, RVB et réglage suivent", st.value === "#00ff88" && st.rgb === "0,255,136", JSON.stringify(st));
  const bad = [];
  for (const v of ["", "#12", "#GG0000", "#1234567"]) { await type(".hc-hex", v); const x = await state(); bad.push(x.value === "#00ff88" && !!x.error); }
  check("couleurs : code faux expliqué, dernière bonne couleur gardée", bad.every(Boolean), bad.join());
  await type("input[type=number]", "300"); st = await state();
  check("couleurs : valeur RVB hors limites refusée", st.value === "#00ff88" && /0 à 255/.test(st.error), JSON.stringify(st));
  await type("input[type=number]", "255"); st = await state();
  check("couleurs : RVB vers hexa", st.value === "#ffff88" && st.code === "#ffff88" && !st.error, JSON.stringify(st));
  await evaluate(`document.querySelector(".hc-area").focus();`);
  await key("ArrowRight", 39, 8);
  const moved = await state();
  await key("Escape", 27); st = await state();
  check("couleurs : flèches, puis Échap ferme le sélecteur seul et rend le focus", moved.value !== "#ffff88" && !st.open && st.focus === "champ" && st.pop === "ouverte" && st.value === moved.value, JSON.stringify([moved, st]));
  await key(" ", 32, 0, " ");
  const at = await evaluate(`const r = document.querySelector(".hc-area").getBoundingClientRect(); return { x: r.right - 5, y: r.top + 5 };`);
  for (const t of ["mousePressed", "mouseReleased"]) await S("Input.dispatchMouseEvent", { type: t, ...at, button: "left", clickCount: 1 });
  await wait(60);
  const vivid = await state();
  await evaluate(`[...document.querySelectorAll(".hark-color button")].find((b) => b.textContent === "Annuler").click();`); st = await state();
  check("couleurs : à la souris, puis « Annuler » revient en arrière", vivid.pop === "ouverte" && vivid.value !== moved.value && st.value === moved.value && !st.open, JSON.stringify([vivid, st]));
  await S("Emulation.setDeviceMetricsOverride", { width: 320, height: 480, deviceScaleFactor: 1, mobile: false });
  await evaluate(`__c.scrollIntoView({ block: "end" }); __c.click(); await new Promise((r) => setTimeout(r, 150));`); st = await state();
  check("couleurs : entier dans une fenêtre de 320 px", st.open && st.inside, JSON.stringify(st));
  const extra = await evaluate(`const C = window.HarkColor, sw = [...document.querySelectorAll(".hc-swatches button")].map((b) => b.getBoundingClientRect());
    return { names: [C.normal("red"), C.normal("rgb(0, 128, 255)"), C.normal("#0f8"), C.normal("rougeatre"), C.normal("rgba(0,0,0,.5)")], small: sw.filter((r) => r.width < 24 || r.height < 24).length, n: sw.length };`);
  const radios = await evaluate(`const vis = (n) => n.checkVisibility(), seg = [...document.querySelectorAll(".grad-seg")].find(vis), on = () => [...seg.children].find((b) => b.getAttribute("aria-checked") === "true"), a = on();
    a.focus(); const press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    press("ArrowRight"); const b = document.activeElement, moved = b !== a && b === on() && b.tabIndex === 0 && a.tabIndex === -1; press("ArrowLeft"); return moved && on() === a && document.activeElement === a;`);
  check("couleurs : Uni / Dégradé aux flèches, un seul arrêt de Tab", radios === true, String(radios));
  check("couleurs : noms CSS convertis en hexa, pastilles d'au moins 24 px", JSON.stringify(extra.names) === '["#ff0000","#0080ff","#00ff88",null,null]' && extra.n >= 12 && extra.small === 0, JSON.stringify(extra));
  await S("Emulation.clearDeviceMetricsOverride");
  await evaluate(`if (!document.querySelector(".hark-color")) __c.click(); [...document.querySelectorAll(".hark-color button")].at(-1).focus();`);
  await key("Tab", 9); st = await state();
  check("couleurs : Tab au bout ferme le sélecteur et revient au champ", !st.open && st.focus === "champ", JSON.stringify(st));
  noErrors("couleurs");
  await S("Page.removeScriptToEvaluateOnNewDocument", { identifier: block.identifier });
  }

  if (want("accueil")) {
  // --- Accueil et ses onglets ------------------------------------------------------------------
  await open(BASE + "/");
  // Alerte « Jeu détecté » : elle attend le retour sur la page, puis s'en va.
  if (want("accueil")) {
    await open(BASE + "/", 1000);
    const t = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), real = document.hasFocus; document.hasFocus = () => false;
      const n = HarkShell.toast("gamepad-2", "Jeu détecté", "essai.exe", { untilSeen: true }); await w(4200); const stays = n.isConnected && getComputedStyle(n).opacity === "1";
      window.dispatchEvent(new Event("focus")); await w(3900); document.hasFocus = real; return { stays, gone: !n.isConnected };`);
    check("alerte de jeu : attend le retour sur la page, puis disparaît", t.stays && t.gone, t);
  }
  noErrors("accueil");
  const tabs = await evaluate(`return [...document.querySelectorAll(".home-pane[data-pane]")].map((p) => p.dataset.pane);`);
  check("accueil : onglets trouvés", tabs.length >= 6, JSON.stringify(tabs));
  for (const t of tabs) {
    errors = [];
    const shown = await evaluate(`location.hash = "#${t}"; await new Promise((r) => setTimeout(r, 500));
      const p = document.querySelector('.home-pane[data-pane="${t}"]'); return !!p && !p.hidden && p.getBoundingClientRect().height > 0;`);
    check(`accueil, onglet « ${t} » : affiché sans erreur`, shown && errors.length === 0, shown ? errors.slice(0, 2).join(" | ") : "onglet caché");
  }

  // Menu : Paramètres et À propos en bas ; Paramètres garde sa surbrillance et ses quatre onglets.
  const menu = await evaluate(`location.hash = "#bot"; await new Promise((r) => setTimeout(r, 400));
    const foot = document.querySelector(".side-foot"), b = foot.getBoundingClientRect();
    return { links: [...foot.querySelectorAll(".nav-text")].map((x) => x.textContent), place: document.documentElement.dataset.menu === "side" ? innerHeight - b.bottom < 30 : innerWidth - b.right < 180 && b.bottom < 130, active: foot.querySelector(".active .nav-text")?.textContent,
      tabs: [...document.querySelectorAll("#param-tabs .param-tab")].map((x) => x.textContent.trim()), tab: document.querySelector(".param-tab.active")?.textContent.trim(), version: document.getElementById("hero-version").getBoundingClientRect().width > 0 };`);
  check("menu : Paramètres et À propos au bout du menu, quatre onglets, version en haut", menu.links.join() === "Paramètres,À propos" && menu.place && menu.active === "Paramètres" && menu.tabs.length === 4 && menu.tab === "Connexions" && menu.version, JSON.stringify(menu));

  // Bouton « Raccourcis » (montré par certains thèmes) : s'ouvre, se ferme avec Échap et au clic ailleurs.
  const more = await evaluate(`const b = document.querySelector(".side-more"), s = () => b.getAttribute("aria-expanded"); const out = [s()];
    b.click(); out.push(s()); document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); out.push(s());
    b.click(); out.push(s()); document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); out.push(s()); return out.join();`);
  check("menu : la liste « Raccourcis » s'ouvre et se referme", more === "false,true,false,true,false", more);

  // Rendu refait : le clavier reste sur le même bouton (deux « Réglages »), ou passe au voisin si le sien devient inactif.
  const kept = await evaluate(`const box = document.createElement("div"); document.body.append(box); const out = [];
    const draw = (html) => () => { box.innerHTML = html; };
    const go = (html, i, next) => { draw(html)(); box.querySelectorAll("button")[i].focus(); HarkDom.keepFocus(box, draw(next)); out.push(document.activeElement.id); };
    go("<button>Réglages</button><button>Réglages</button>", 1, "<button id=a>Réglages</button><button id=b>Réglages</button>");
    go("<button>Monter</button><button>Descendre</button><button>Dupliquer</button>", 1, "<button id=m>Monter</button><button disabled>Descendre</button><button id=d>Dupliquer</button>");
    go("<button data-id=x aria-label='X (1, 1)'></button><button data-id=y></button>", 0, "<button data-id=y></button><button data-id=x id=x aria-label='X (2, 1)'></button>");
    box.remove(); return out.join();`);
  check("focus gardé : même bouton parmi deux du même nom, voisin si inactif, même cadre déplacé", kept === "b,m,x", kept);

  // Disposer l'accueil au clavier : le focus ne se perd jamais, chaque commande dit son conteneur. Rien n'est enregistré.
  const keys = await evaluate(`const real = window.fetch, w = (ms) => new Promise((r) => setTimeout(r, ms)), a = () => document.activeElement, press = (key) => a().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    window.fetch = async (u, o = {}) => ((o.method || "GET") === "GET" ? real(u, o) : new Response("null", { headers: { "Content-Type": "application/json" } }));
    const old = await (await real("/api/home-layout")).json(); location.hash = "#dashboard"; await w(400);
    const bar = document.querySelector(".home-layout-bar"), out = {}, radio = bar.querySelector('[data-moment][aria-checked="true"]');
    if (radio) { radio.focus(); press("ArrowRight"); out.radio = a().dataset.moment !== radio.dataset.moment && a().getAttribute("aria-checked") === "true"; press("ArrowLeft"); } else out.radio = true;
    bar.querySelector(":scope > button").click(); await w(300); out.enter = a().textContent;
    const box = document.querySelector("#home-grid > details"), grip = box.querySelector(".slot-resize"), names = [...document.querySelectorAll("#home-grid :is(.slot-remove, .slot-when, .slot-grip, .slot-resize)")].map((n) => n.getAttribute("aria-label"));
    out.unique = new Set(names).size === names.length;
    grip.focus(); press("ArrowDown"); const tall = box.classList.contains("sized"); press("Home"); out.auto = tall && !box.classList.contains("sized");
    box.querySelector(".slot-remove").focus(); a().click(); await w(300); out.removed = a().className;
    [...bar.querySelectorAll("button")].at(-1).click(); await w(300); out.leave = a().textContent;
    await w(400); window.fetch = real; window.dispatchEvent(new Event("focus")); await w(400);
    out.same = JSON.stringify(old) === JSON.stringify(await (await real("/api/home-layout")).json()); return out;`);
  check("accueil : disposer au clavier sans perdre le focus, hauteur automatique, commandes nommées", keys.radio && keys.enter === "Terminé" && keys.unique && keys.auto && keys.removed === "slot-remove" && keys.leave === "Disposer l'accueil" && keys.same, JSON.stringify(keys));

  // Déplacer à la souris : la place d'un outil en pause (absent de la grille) ne bouge pas. Rien n'est enregistré.
  const drag = await evaluate(`const real = window.fetch, w = (ms) => new Promise((r) => setTimeout(r, ms)), old = await (await real("/api/home-layout")).json(); let sent = null;
    const ids = [...document.querySelectorAll("#home-grid > details")].map((x) => x.dataset.box), slot = (id) => ({ id, w: 4, h: 0 });
    const fake = { slots: [slot(ids[0]), slot("plugin-absent"), ...ids.slice(1).map(slot)], known: [...ids, "plugin-absent", ...(old?.known || [])] };
    const json = (x) => new Response(JSON.stringify(x), { headers: { "Content-Type": "application/json" } });
    window.fetch = async (u, o = {}) => { const mine = String(u).includes("home-layout"); if ((o.method || "GET") !== "GET") { if (mine) sent = JSON.parse(o.body); return json(mine ? sent : null); } return mine ? json(sent || fake) : real(u, o); };
    window.dispatchEvent(new Event("focus")); await w(500);
    const bar = document.querySelector(".home-layout-bar"); bar.querySelector(":scope > button").click(); await w(400); sent = null;
    const [a, b] = document.querySelectorAll("#home-grid > details"), s = a.querySelector(".slot-grip").getBoundingClientRect(), t = b.getBoundingClientRect();
    const fire = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true }));
    fire(a.querySelector(".slot-grip"), "pointerdown", s.left + 4, s.top + 4); fire(window, "pointermove", s.left + 30, s.top + 10); await w(250);
    fire(window, "pointermove", t.right - 10, t.top + 30); await w(100); fire(window, "pointerup", t.right - 10, t.top + 30); await w(900);
    const order = (sent?.slots || sent?.layout?.slots || []).map((x) => x.id);
    [...bar.querySelectorAll("button")].at(-1).click(); await w(900); window.fetch = real; window.dispatchEvent(new Event("focus")); await w(500);
    return { order, first: [b.dataset.box, "plugin-absent", a.dataset.box], same: JSON.stringify(old) === JSON.stringify(await (await real("/api/home-layout")).json()) };`);
  check("accueil : déplacer à la souris laisse sa place à un outil en pause", drag.same && drag.order.slice(0, 3).join() === drag.first.join(), JSON.stringify(drag));

  // Liste redessinée toutes les 10 s : « Régler » garde le clavier.
  const link = await evaluate(`location.hash = "#plugins"; await new Promise((r) => setTimeout(r, 500)); const a = document.querySelector('.tool a[data-act="open"]'), id = a.closest(".tool").dataset.id; a.focus();
    window.dispatchEvent(new Event("hark-pins")); const n = document.activeElement; return n !== a && n.dataset.act === "open" && n.closest(".tool").dataset.id === id;`);
  check("Mes outils : « Régler » garde le clavier quand la liste se met à jour", link === true, String(link));

  // Overlays : une entrée de menu, deux onglets.
  const overlays = await evaluate(`const out = []; for (const t of ["sources", "scene"]) { location.hash = "#" + t; await new Promise((r) => setTimeout(r, 400));
      const bar = document.getElementById("overlay-tabs"); out.push([bar.hidden, bar.querySelector(".active")?.textContent.trim(), document.querySelector(".side .active .nav-text, .nav-item.active .nav-text")?.textContent, document.getElementById("param-tabs").hidden].join("|")); }
    return { out, over: document.documentElement.scrollHeight - innerHeight };`);
  check("menu : « Overlays » réunit Dans OBS et Scène Hark!", overlays.out.join() === "false|Dans OBS|Overlays|true,false|Scène Hark!|Overlays|true", JSON.stringify(overlays));

  // Mes outils : rangés par besoin ; « … » ouvre la fenêtre de l'outil, sans rien changer.
  const tools = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)); location.hash = "#plugins"; await w(500);
    const n = (await (await fetch("/api/plugins")).json()).length, d = document.getElementById("tool-dialog"), dots = document.querySelector('.tool[data-id="chat"] [data-act="more"]');
    const needs = [...document.querySelectorAll(".tools-need")].map((x) => x.textContent), most = Math.max(...[...document.querySelectorAll("#plugin-list .tool")].map((t) => t.querySelectorAll("button, a").length));
    dots.focus(); dots.click(); await w(200);
    const acts = [...d.querySelectorAll("[data-act]")].map((b) => b.dataset.act), open = d.open, perms = d.querySelectorAll(".perms li").length;
    d.querySelector('[data-act="close"]').click(); await w(200);
    const back = document.activeElement?.dataset.act, search = document.getElementById("tools-search");
    search.value = "chillhop"; /* livré d'office : présent même sur une installation neuve */ search.dispatchEvent(new Event("input")); const found = document.querySelectorAll("#plugin-list .tool").length, titles = document.querySelectorAll(".tools-need").length;
    search.value = ""; search.dispatchEvent(new Event("input"));
    return { n, cards: document.querySelectorAll("#plugin-list .tool").length, needs, most, acts, open, perms, closed: !d.open, back, found, titles };`);
  check("Mes outils : tous là, rangés par besoin, trois commandes au plus par carte", tools.cards === tools.n && tools.needs.includes("Afficher à l'écran") && tools.most <= 3, JSON.stringify(tools));
  check("Mes outils : « … » ouvre épingler, autorisations et désinstaller, puis rend le focus", tools.open && tools.closed && tools.acts.includes("pin") && tools.acts.includes("uninstall") && tools.perms > 0 && tools.back === "more", JSON.stringify(tools));
  check("Mes outils : la recherche donne une seule liste", tools.found >= 1 && tools.found < tools.n && tools.titles === 0, JSON.stringify(tools));

  // Cartes qui se replient : la hauteur passe par une valeur intermédiaire (animation), puis l'état est gardé.
  const fold = await evaluate(`location.hash = "#dashboard"; await new Promise((r) => setTimeout(r, 400));
    const d = [...document.querySelectorAll("details.home-box")].find((x) => x.open && x.offsetParent);
    if (!d) return null;
    const s = d.querySelector(":scope > summary"), h0 = d.getBoundingClientRect().height;
    s.click(); await new Promise((r) => setTimeout(r, 90)); const mid = d.getBoundingClientRect().height;
    await new Promise((r) => setTimeout(r, 400)); const end = d.getBoundingClientRect().height, closed = !d.open;
    s.click(); await new Promise((r) => setTimeout(r, 400));
    return { h0, mid, end, closed, back: d.open };`);
  check("accueil : une carte se replie en douceur puis se rouvre", fold && fold.closed && fold.back && fold.mid < fold.h0 && fold.mid > fold.end, JSON.stringify(fold));

  // Avant le live : la carte se remplit, problèmes d'abord. (Rien n'est cliqué : « Cocher pour moi » règle le vrai OBS.)
  const bilan = await evaluate(`const li = [...document.querySelectorAll("#bilan-list > li")];
    return { n: li.length, sum: document.getElementById("bilan-sum").textContent, order: li.map((x) => ({ "lvl-ko": 0, "lvl-warn": 1, "lvl-ok": 2 })[x.className]), todo: li.filter((x) => x.className !== "lvl-ok").length };`);
  check("accueil : carte « Avant le live » remplie, points à voir d'abord", bilan.n >= 1 && bilan.order.every((v, i, a) => !i || a[i - 1] <= v) && (bilan.todo ? bilan.sum.startsWith(bilan.todo + " point") : bilan.sum === "Tout est prêt"), JSON.stringify(bilan));

  // Répétition générale : carte prête ; jamais lancée ici, elle ferait réagir les vrais overlays.
  const rehearsal = await evaluate(`const run = (await (await fetch("/api/repetition", { cache: "no-store" })).json()).run, go = document.getElementById("rehearsal-go");
    return { run: !!run, running: !!run?.running, text: go.textContent, rows: document.querySelectorAll("#rehearsal-list li").length, help: !document.getElementById("rehearsal-help").hidden };`);
  check("accueil : carte « Répétition générale » conforme au serveur", rehearsal.run ? rehearsal.rows === 11 && !rehearsal.help : rehearsal.text === "Lancer la répétition" && rehearsal.help, JSON.stringify(rehearsal));

  // Tes lives : la carte correspond à ce que dit le serveur.
  const lives = await evaluate(`const d = await (await fetch("/api/lives", { cache: "no-store" })).json(), box = document.getElementById("lives-box");
    return { count: d.count, rows: box.querySelectorAll("#lives-list li:not(.none)").length, none: !!box.querySelector("#lives-list .none"), figures: getComputedStyle(document.getElementById("lives-figures")).display !== "none", title: box.querySelector("select.slot-pick, h2") !== null };`);
  check("accueil : carte « Tes lives » conforme à l'historique", lives.title && (lives.count ? lives.rows > 0 && lives.figures && !lives.none : lives.none && !lives.figures), JSON.stringify(lives));

  // Résumé du live : faux historique, remis comme avant ensuite.
  const recap = await evaluate(`const real = window.fetch, w = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (id) => document.getElementById(id), day = 86400000;
    const old = localStorage.getItem("hark-resume-vu"); localStorage.removeItem("hark-resume-vu");
    const live = (ago, more = {}) => { const end = Date.now() - ago; return { startedAt: new Date(end - 7500000).toISOString(), endedAt: new Date(end).toISOString(), lastSeen: new Date(end).toISOString(), open: false, stale: false, endSeen: true,
      title: "Titre", category: "Jeu", seconds: 7500, missed: 0, peak: 30, average: 20, followers: 4, chatPartial: false, counts: { subs: 0, resubs: 0, gifts: 0, bits: 0, raids: 0, messages: 100, chatters: 10 }, ...more }; };
    const none = { subs: null, resubs: null, gifts: null, bits: null, raids: null, messages: null, chatters: null };
    let lives = [live(60000, { counts: { subs: 2, resubs: 1, gifts: 0, bits: 150, raids: 1, messages: 1234, chatters: 25 } }), live(2 * day, { average: 10 }), live(3 * day, { average: 14, counts: none })];
    window.fetch = async (u, ...o) => (String(u).endsWith("/api/lives") ? new Response(JSON.stringify({ notice: "", count: lives.length, lives, totals: { week: { lives: 3, days: 3, seconds: 9, peak: 30 }, month: { lives: 3, days: 3, seconds: 9, peak: 30 }, all: { lives: 3, days: 3, seconds: 9, peak: 30 } } }), { headers: { "Content-Type": "application/json" } }) : real(u, ...o));
    const again = async () => { window.dispatchEvent(new Event("hark-tab")); await w(300); };
    const box = $("recap"), figs = () => [...box.querySelectorAll(".figure")].map((f) => f.innerText.replace(/\\s+/g, " ").trim());
    await again();
    const shown = !box.hidden, first = figs(), title = $("recap-title").textContent;
    $("recap-close").click(); const closed = box.hidden; await again(); const stays = box.hidden;
    localStorage.removeItem("hark-resume-vu"); await again(); document.querySelectorAll("#lives-list button")[2].click(); $("recap-close").click(); const all = box.hidden;
    const btn = document.querySelectorAll("#lives-list button")[2]; btn.click(); const third = figs(), note = $("recap-note").textContent, reopened = !box.hidden;
    $("recap-close").click();
    localStorage.removeItem("hark-resume-vu"); lives = [{ ...lives[0], open: true, endedAt: null }, ...lives.slice(1)]; await again(); const during = box.hidden;
    window.fetch = real; if (old === null) localStorage.removeItem("hark-resume-vu"); else localStorage.setItem("hark-resume-vu", old);
    await again();
    return { shown, title, first, all, closed, stays, reopened, third, note, during };`);
  check("résumé du live : affiché après la fin, chiffres et habitude, zéros rares masqués", recap.shown && recap.title === "Ton live est terminé" && recap.first.some((x) => x.startsWith("20 spectateurs en moyenne d'habitude 12")) && recap.first.includes("150 bits") && recap.first.includes("2 nouveaux abonnés") && !recap.first.some((x) => x.includes("offert")), JSON.stringify(recap));
  check("résumé du live : « Fermer » retenu, rouvert depuis la liste, caché pendant un live", recap.closed && recap.all && recap.stays && recap.reopened && recap.during, JSON.stringify(recap));
  check("résumé du live : chat inconnu, dit et pas inventé", recap.note.includes("Chat non compté") && !recap.third.some((x) => x.includes("message")), JSON.stringify(recap));

  // Accueil : grille de conteneurs, chacun avec la liste de ses visuels. Disposition d'origine : les trois cartes du haut
  // ont la même taille, les détails techniques dans Paramètres › Serveur.
  const top = await evaluate(`const layout = await (await fetch("/api/home-layout", { cache: "no-store" })).json();
    const all = [...document.querySelectorAll("#home-grid > details")], show = (id) => { document.querySelector('[data-moment="' + id + '"]')?.click(); };
    show("before"); await new Promise((r) => setTimeout(r, 400));
    const names = () => all.filter((x) => x.checkVisibility()).map((x) => x.dataset.box), before = names();
    const d = all.filter((x) => x.dataset.box !== "tech" && x.checkVisibility()).slice(0, 3).map((x) => x.getBoundingClientRect());
    const tech = document.querySelector('details[data-box="tech"]');
    show("live"); await new Promise((r) => setTimeout(r, 400)); const live = names();
    return { before, live, titles: all.every((x) => x.querySelector("summary > select.slot-pick").checkVisibility() === false), custom: !!layout, n: all.length, picks: all.every((x) => x.querySelector(":scope > summary > select.slot-pick")?.value === x.dataset.box),
      sizes: [...new Set(d.map((r) => Math.round(r.width) + "x" + Math.round(r.height)))],
      tech: tech?.closest("#home-tech") ? "serveur" : "accueil",
      bar: !!document.querySelector(".home-layout-bar button"), quick: !!document.getElementById("quick") };`);
  check("accueil : conteneurs avec liste des visuels" + (top.custom ? " (disposition personnalisée)" : ", cartes du haut de même taille, détails techniques dans Paramètres"),
    top.n >= 3 && top.picks && top.bar && !top.quick && (top.custom || (top.sizes.length === 1 && top.tech === "serveur")), JSON.stringify(top));

  check("accueil : « Avant le live » en préparation, « Ta chaîne » en direct, titres simples", top.titles && !top.live.includes("bilan") && !top.live.includes("rehearsal") && top.live.includes("live") && (top.custom || (top.before.includes("bilan") && !top.before.includes("live"))), JSON.stringify(top));

  // File des alertes : sa carte, avec un état dit en clair ; plus de ligne Alertes dans « Infos des outils ». Boutons sans effet ici.
  const row = await evaluate(`return [...document.querySelectorAll("#home-cards .info-label")].some((x) => x.textContent === "Alertes") || !(await (await fetch("/api/plugins")).json()).some((p) => p.id === "alertes" && p.status === "active" && p.homePanel?.title === "File des alertes");`);
  check("accueil : la file des alertes a sa carte, hors d'« Infos des outils »", row === false);
  await open(`http://alertes.localhost:${PORT}/plugins/alertes/accueil.html`, 800);
  const queue = await evaluate(`const vis = () => ["pause", "resume", "skip", "clear"].filter((x) => !document.getElementById(x).hidden).join(), st = () => document.getElementById("state").textContent, out = [];
    const base = { paused: false, waiting: 0, playing: false, alert: null, last: null }, go = (more) => { show({ ...base, ...more }); out.push(st() + "|" + vis()); };
    asked = 1e9; go({}); go({ playing: true, waiting: 2, alert: { type: "raid", name: "Zoé" } }); document.getElementById("pause").focus(); go({ paused: true }); out.push(document.activeElement.id); return out;`);
  check("File des alertes : états clairs, boutons utiles seulement, clavier gardé", queue.join(" ; ") === "Aucune alerte en cours|pause ; À l'écran : Raid de Zoé|pause,skip,clear ; Alertes en pause|resume ; resume", queue.join(" ; "));
  // Un bouton refusé le dit ; la hauteur demandée à l'accueil suit le contenu (page seule : parent = elle-même).
  const refused = await evaluate(`const real = Hark.api, sent = [], w = (ms) => new Promise((r) => setTimeout(r, ms)), post = window.postMessage;
    window.postMessage = (m) => sent.push(m.height); const main = document.querySelector("main");
    main.style.width = "150px"; show({ paused: false, waiting: 12, playing: true, alert: { type: "gift", name: "UnPseudoVraimentTresLong" }, last: null }); await w(200);
    const fits = sent.length > 0 && sent.at(-1) >= main.scrollHeight && sent.at(-1) > 150; main.style.width = ""; window.postMessage = post;
    return { fits, height: sent.at(-1) };`);
  check("File des alertes : la carte s'agrandit avec son contenu", refused.fits, JSON.stringify(refused));
  const failed = await evaluate(`const f = window.fetch; window.fetch = async (u, o = {}) => (o.method === "POST" ? new Response('{"error":"Essai refusé"}', { status: 500, headers: { "Content-Type": "application/json" } }) : f(u, o));
    document.getElementById("pause").hidden = false; document.getElementById("pause").click(); await new Promise((r) => setTimeout(r, 300)); window.fetch = f; return document.getElementById("note").textContent;`);
  check("File des alertes : une action refusée est dite", /^Pas fait : .*Essai refusé/.test(failed), failed);
  errors.length = 0; // le refus simulé
  noErrors("carte File des alertes");
  await open(BASE + "/", 1500);

  // Cartes étroites (demi-écran, trois par ligne) : ni texte qui déborde, ni textes l'un sur l'autre.
  const narrow = await evaluate(`const grid = document.getElementById("home-grid"), bad = [];
    const cards = document.getElementById("home-cards"), { el } = HarkDom, before = [...cards.children];
    // Lignes d'essai, quels que soient les outils utilisés sur ce Hark!.
    const line = (label, value, names) => el("div", { class: "info with-buttons" }, [el("span", { class: "info-icon", text: "🎲" }), el("a", { class: "info-label", text: label }), el("b", { class: "info-value", text: value }),
      el("span", { class: "info-buttons" }, names.map((n) => el("button", { type: "button", class: "btn small", text: n }))), el("span", { class: "info-sub", text: "prochain : Quelqu'un" })]);
    cards.replaceChildren(line("Alertes", "En marche", ["Pause"]), line("File d'attente (fermée)", "12 en attente", ["Suivant", "Ouvrir"]), line("Jeux des viewers", "Fermés", ["Roue", "Course", "Roulette", "Ouvrir"]));
    const boxes = ["live", "plugins-info"].map((id) => grid.querySelector('[data-box="' + id + '"]')).filter(Boolean);
    for (const w of [230, 320, 440]) for (const b of boxes) {
      b.style.width = w + "px";
      for (const row of b.querySelectorAll(".figures, .info")) {
        if (row.scrollWidth > row.clientWidth + 1) bad.push(w + " déborde : " + row.textContent.slice(0, 40));
        // Place réelle des textes, pas celle de leur case.
        const r = [...row.children].map((c) => { const g = document.createRange(); g.selectNodeContents(c); return g.getBoundingClientRect(); });
        r.forEach((x, i) => r.slice(i + 1).forEach((y) => { if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 3) bad.push(w + " se touchent : " + row.textContent.slice(0, 40)); }));
      }
      for (const v of b.querySelectorAll(".info-value")) if (v.getBoundingClientRect().height > 50) bad.push(w + " écrasé : " + v.textContent);
      b.style.width = "";
    }
    cards.replaceChildren(...before);
    return { n: boxes.length, bad };`);
  check("accueil : cartes étroites lisibles", !narrow.bad.length, JSON.stringify(narrow));

  // --- Panel -----------------------------------------------------------------------------------
  await open(BASE + "/panel", 2500);
  noErrors("panel");
  const frame = await evaluate(`return document.querySelector("main iframe")?.src || "";`);
  check("panel : page d'un outil affichée", /\.localhost:\d+\/plugins\//.test(frame), frame);

  }

  if (want("pages")) {
  // --- Pages des outils (onglets du panel et sources OBS), chacune dans sa propre origine -----------
  const plugins = await (await coreFetch("/api/plugins")).json();
  const pages = [];
  for (const p of plugins.filter((x) => x.status === "active" && x.id !== "malveillant")) {
    for (const t of p.panel) pages.push([`${p.name} · ${t.label}`, t.url]);
    for (const s of p.sources) pages.push([`${p.name} · ${s.label} (OBS)`, s.url]);
  }
  check("pages des outils trouvées", pages.length >= 5, String(pages.length));
  for (const [name, url] of pages) {
    await open(url, 1200);
    noErrors(name);
  }
  }

  if (want("reprise")) {
  // --- Overlay rechargé en plein milieu (changement de scène dans OBS) : il reprend où il en était ----------------
  // Tout est simulé dans la page : faux chat Twitch, fausses réponses de /en-cours. Rien ne passe par le serveur.
  const plug = (id, page) => BASE.replace(/\/\/[^/:]+/, `//${id}.localhost`) + `/plugins/${id}/${page}`;
  const mock = await S("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const real = window.fetch.bind(window), json = (d) => new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });
    window.fetch = async (u, ...a) => {
      const url = String(u?.url || u);
      if (/7tv\\.io|betterttv/.test(url)) return json([]);
      if (url.includes("/en-cours") && location.hostname.startsWith("alertes")) {
        const s = (await (await real(url.replace(/api\\/en-cours.*/, "settings"))).json()).settings;
        const type = ["follow", "sub", "raid", "resub", "gift"].find((t) => s[t + "Enabled"]);
        window.__left = 2500;
        return json(type ? { id: "x1", alert: { type, name: "ReprisePseudo", amount: 3 }, elapsed: Math.max(1, Number(s.duration) || 6) * 1000 - 2500, left: 3750 } : { alert: null });
      }
      if (url.includes("/en-cours")) return json({ plays: [], cards: [{ user: "ReprisePseudo", reward: "Essai", text: "ReprisePseudo a utilisé Essai", cost: 5, showId: "c1", from: 1 }] });
      if (url.includes("/api/card")) return json({ card: { raider: "ReprisePseudo", viewers: 5, at: 1, text: "Bonjour" }, from: 1000 });
      return real(u, ...a);
    };
    if (!location.hostname.startsWith("chat")) return;
    window.WebSocket = class { constructor() { window.__irc = this; setTimeout(() => { this.onopen?.(); this.say("@room-id=1 :tmi.twitch.tv ROOMSTATE #essai"); }, 20); } send() {} close() {} say(l) { this.onmessage?.({ data: l + "\\r\\n" }); } };
  })();` });
  const line = (id, user, text) => `@id=${id};display-name=${user};color=#1E90FF :${user}!${user}@x PRIVMSG #essai :${text}`;
  const say = (...lines) => evaluate(`for (const l of ${JSON.stringify(lines)}) __irc.say(l); return 1;`);
  const chatIds = () => evaluate(`return [...document.querySelectorAll("#chat .msg")].map((e) => e.dataset.id).join();`);
  const chatUrl = plug("chat", "chat.html?channel=essai&max=10");
  await open(chatUrl, 600);
  await say(line("m1", "ana", "un"), line("m2", "bob", "deux"), line("m3", "ana", "trois"), line("m4", "eve", "quatre"));
  await say("@target-msg-id=m1 :tmi.twitch.tv CLEARMSG #essai :un", ":tmi.twitch.tv CLEARCHAT #essai :eve");
  check("chat : messages reçus, ceux effacés par la modération partis", await chatIds() === "m2,m3", await chatIds());
  await open(chatUrl, 100);
  await say(line("m5", "bob", "cinq")); // arrive pendant la reprise
  await wait(1800);
  const again = await evaluate(`const e = [...document.querySelectorAll("#chat .msg")]; return { ids: e.map((x) => x.dataset.id).join(), quiet: e.slice(0, 2).every((x) => getComputedStyle(x).animationName === "none") };`);
  check("chat rechargé : messages repris sans animation, dans l'ordre, sans ceux effacés", again.ids === "m2,m3,m5" && again.quiet, JSON.stringify(again));
  noErrors("chat rechargé");
  await evaluate(`addEventListener("pagehide", () => { const k = JSON.parse(localStorage.getItem("hark-chat")); k.at -= 60000; localStorage.setItem("hark-chat", JSON.stringify(k)); }); return 1;`);
  await open(chatUrl, 1800);
  check("chat fermé depuis une minute : on repart de zéro", await chatIds() === "", await chatIds());

  await open(plug("alertes", "alerts.html"), 700);
  const alertOf = () => evaluate(`const a = document.getElementById("alert"); return { on: !a.hidden, name: a.textContent.includes("ReprisePseudo"), still: getComputedStyle(a).animationName === "none" };`);
  const a1 = await alertOf();
  await wait(3300);
  const a2 = await alertOf();
  check("alerte en cours : reprise, sans rejouer son entrée, puis partie à l'heure", a1.on && a1.name && a1.still && !a2.on, JSON.stringify([a1, a2]));
  noErrors("alerte reprise");
  // L'archive de base n'installe pas tous les outils : seuls ceux qui tournent sont essayés.
  const active = (await (await coreFetch("/api/plugins")).json()).filter((p) => p.status === "active").map((p) => p.id);
  if (active.includes("points-de-chaine")) {
  await open(plug("points-de-chaine", "overlay.html"), 700);
  check("points de chaîne : carte reprise", await evaluate(`const c = document.getElementById("card"); return !c.hidden && c.textContent.includes("ReprisePseudo");`));
  noErrors("carte des points de chaîne reprise");
  }
  if (active.includes("raids")) {
  await open(plug("raids", "card.html"), 700);
  check("raids : carte reprise", await evaluate(`return document.getElementById("card").classList.contains("on") && document.getElementById("name").textContent === "ReprisePseudo";`));
  noErrors("carte de raid reprise");
  }
  await S("Page.removeScriptToEvaluateOnNewDocument", { identifier: mock.identifier });
  }

  if (want("scene")) {
  // --- Scène Hark! : éditeur et page de la scène ------------------------------------------------
  await open(BASE + "/#scene", 2000);
  noErrors("éditeur de la scène Hark!");
  const before = (await (await coreFetch("/api/hark-scenes")).json()).layouts.map((l) => l.id);
  const edit = await evaluate(`const $ = (id) => document.getElementById(id), w = (ms) => new Promise((r) => setTimeout(r, ms));
    $("hs-new").click(); await w(800);
    window.__named = document.activeElement === $("hs-name");
    if ($("hs-add").disabled) return { skipped: true };
    $("hs-add").click(); await w(500);
    const sel = () => document.querySelector("#hs-items li.on") && $("hs-sel");
    const x = () => +[...sel().querySelectorAll(".hs-num input")].find((n) => n.getAttribute("aria-label") === "X").value;
    const x0 = x();
    sel().querySelector('[title="Aligner à gauche"]').click(); await w(300);
    const x1 = x();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })); await w(300);
    const x2 = x();
    const box = (s) => document.querySelector(s).getBoundingClientRect();
    const [a, b, c] = [box(".hs-edit"), box(".hs-plan"), box(".hs-overlays")];
    const columns = !document.documentElement.classList.contains("half-screen") ? a.right <= b.left + 1 && b.right <= c.left + 1 : b.bottom <= a.top + 1 && b.bottom <= c.top + 1 && a.right <= c.left + 1;
    await w(800);
    const frame = $("hs-preview").contentDocument, frames = frame.querySelectorAll("#stage iframe").length, boxes = document.querySelectorAll(".hs-box").length;
    // Clavier : Échap, Suppr puis Ctrl+Z ne laissent jamais la page sans élément choisi.
    const a11y = [], at = () => { const n = document.activeElement; a11y.push(n.classList.contains("hs-box") ? "cadre" : n.id || n.className); }, press = (key, more = {}) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));
    sel().querySelector('[title="Aligner à gauche"]').focus(); press("Escape"); at();
    document.querySelector(".hs-box").focus(); press("Delete"); at();
    document.body.focus(); $("hs-add").focus(); press("z", { ctrlKey: true }); at();
    document.querySelector(".hs-item-name").focus(); document.querySelector(".hs-item-name").click(); await w(100); document.querySelector(".hs-item-name").focus(); press("Delete"); at();
    press("z", { ctrlKey: true }); $("hs-add").focus(); press("z", { ctrlKey: true, shiftKey: false }); await w(100);
    while (!document.querySelector(".hs-box")) { $("hs-add").click(); await w(200); }
    await w(700);
    return { named: window.__named, a11y, x0, x1, x2, columns, boxes, frames, url: $("hs-url").value };`);
  if (edit && edit.skipped) check("éditeur : aucun outil à placer (rien à vérifier)", true);
  else {
    check("éditeur : nouvelle mise en page, overlay ajouté et affiché dans l'aperçu", edit.boxes === 1 && edit.frames === 1, JSON.stringify(edit));
    check("éditeur : une nouvelle mise en page demande son nom", edit.named === true);
    check("éditeur : aligner à gauche puis Ctrl+Z", edit.x1 === 0 && edit.x2 === edit.x0 && edit.x0 !== 0, JSON.stringify(edit));
    check("éditeur : panneaux de part et d'autre de l'aperçu (ou dessous), sans chevauchement", edit.columns === true);
    check("éditeur : le clavier garde la main après Échap, Suppr et Ctrl+Z", edit.a11y.join() === "hs-item-name,hs-add-src,hs-add,hs-add-src", edit.a11y.join());
    // Vraie souris : poignées, mesures et repères, puis un nouveau clic pour l'overlay du dessous.
    const ready = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (id) => document.getElementById(id);
      const set = async (label, v) => { const n = [...document.querySelectorAll("#hs-sel .hs-num input")].find((x) => x.getAttribute("aria-label") === label); n.value = v; n.dispatchEvent(new Event("change")); await w(60); };
      const put = async (x, y, wide, high) => { await set("Largeur", wide); await set("Hauteur", high); await set("X", x); await set("Y", y); };
      document.querySelector(".hs-item-name").click(); await w(100); await put(600, 300, 600, 400);
      $("hs-add").click(); await w(200); await put(600, 300, 600, 400);
      window.__g = (dir) => { const r = document.querySelector(".hs-grip." + dir).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
      window.__on = () => document.querySelector(".hs-box.on").getAttribute("aria-label").replace(/^.*\\(/, "(") + document.querySelector(".hs-box.on").dataset.id;
      $("hs-stage").scrollIntoView({ block: "center" }); await w(100);
      return { all: [...document.querySelectorAll(".hs-box")].map((b) => b.getAttribute("aria-label").replace(/^.*\\(/, "(") + b.dataset.id), k: $("hs-boxes").clientWidth / 1920, nw: __g("nw"), se: __g("se"), on: __on() };`);
    const mouse = (type, x, y) => S("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    const drag = async (from, dx, dy, look) => {
      await mouse("mousePressed", from.x, from.y); await mouse("mouseMoved", from.x + dx / 2, from.y + dy / 2); await mouse("mouseMoved", from.x + dx, from.y + dy);
      const seen = look ? await evaluate(look) : null;
      await mouse("mouseReleased", from.x + dx, from.y + dy); await wait(150);
      return seen;
    };
    const seen = await drag(ready.nw, -100 * ready.k, -60 * ready.k, `return { text: document.getElementById("hs-measure").textContent, shown: !document.getElementById("hs-measure").hidden };`);
    const sized = (await evaluate("return __on();")).match(/-?\d+/g).slice(0, 4).map(Number);
    check("éditeur : poignée en haut à gauche, le coin d'en face ne bouge pas", Math.abs(sized[0] - 500) <= 3 && Math.abs(sized[1] - 240) <= 3 && sized[0] + sized[2] === 1200 && sized[1] + sized[3] === 700, sized.join());
    check("éditeur : position et taille affichées pendant le geste", seen.shown && seen.text.includes(`${sized[2]} × ${sized[3]}`), JSON.stringify(seen));
    const mid = { x: (ready.nw.x + ready.se.x) / 2, y: (ready.nw.y + ready.se.y) / 2 };
    const lines = await drag(mid, 0, 0, "return document.querySelectorAll('#hs-guides i').length;");
    const under = await evaluate("return { on: __on(), hidden: document.getElementById('hs-measure').hidden };");
    check("éditeur : cliquer de nouveau choisit l'overlay du dessous, sans rien déplacer", under.on.startsWith("(600, 300, 600×400)") && under.on !== ready.on && under.hidden && lines === 0, JSON.stringify({ under, ready }));
    const guides = await drag(mid, -100 * ready.k, 0, "return document.querySelectorAll('#hs-guides i.v').length;");
    check("éditeur : repère montré quand deux bords s'alignent", guides >= 1 && (await evaluate("return document.querySelectorAll('#hs-guides i').length;")) === 0, String(guides));
    const edge = await evaluate(`const n = [...document.querySelectorAll("#hs-sel .hs-num input")][0]; n.value = -300; n.dispatchEvent(new Event("change")); await new Promise((r) => setTimeout(r, 100));
      const g = __g("w"), hit = document.elementFromPoint(g.x - 6, g.y); return hit?.className;`);
    check("éditeur : poignée entière au bord de la scène", edge === "hs-grip w", String(edge));
    const copy = await evaluate(`const on = () => document.querySelector(".hs-box.on").dataset.id, a = on(); document.querySelector(".hs-box.on").focus();
      document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "d", ctrlKey: true, bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 100));
      const r = { a, b: on(), focus: document.activeElement.dataset.id }; document.querySelector('#hs-sel [title="Retirer de la scène"]').click(); return r;`);
    check("éditeur : Ctrl+D choisit la copie", copy.b !== copy.a && copy.focus === copy.b, JSON.stringify(copy));
    // Perspective : un coin tiré à la souris puis au clavier, même déformation dans la page de la scène, puis remise à plat.
    const tilt = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms));
      const n = [...document.querySelectorAll("#hs-sel .hs-num input")][0]; n.value = 600; n.dispatchEvent(new Event("change")); await w(100);
      window.__persp = () => [...document.querySelectorAll("#hs-sel .hs-switch")].find((x) => /perspective/.test(x.textContent)).querySelector("input");
      __persp().click(); await w(100); return { se: __g("se"), n: [...document.querySelectorAll(".hs-grip")].filter((g) => !g.hidden).length };`);
    await drag(tilt.se, 80 * ready.k, -100 * ready.k);
    const warped = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), id = document.querySelector(".hs-box.on").dataset.id, k = ${ready.k};
      const press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey: true, bubbles: true, cancelable: true }));
      const label = document.activeElement.getAttribute("aria-label"); press("ArrowRight"); await w(900);
      const mine = document.querySelector(".hs-box.on").getBoundingClientRect(), saved = (await (await fetch("/api/hark-scenes")).json()).layouts.flatMap((l) => l.items).find((i) => i.id === id);
      const page = [...document.getElementById("hs-preview").contentDocument.querySelectorAll("#stage iframe")].map((f) => f.getBoundingClientRect()).some((r) => Math.abs(r.width * k - mine.width) < 1.5 && Math.abs(r.height * k - mine.height) < 1.5);
      const persp = saved.persp; __persp().click(); await w(50);
      const flat = !document.getElementById("hs-flat").hidden, eight = [...document.querySelectorAll(".hs-grip")].filter((g) => !g.hidden).length;
      [...document.querySelectorAll("#hs-sel button")].find((b) => b.textContent === "Remettre à plat").click(); await w(100);
      return { label, persp, page, flat, eight, end: document.querySelector(".hs-box.on").style.transform };`);
    check("perspective : quatre coins à tirer, un seul bouge", tilt.n === 4 && warped.persp && Math.abs(warped.persp[4] - 90 / 700) < 0.01 && Math.abs(warped.persp[5] + 100 / 460) < 0.01 && warped.persp.filter(Boolean).length === 2, JSON.stringify(warped));
    check("perspective : même déformation dans la page de la scène", warped.page === true);
    check("perspective : coins nommés et déplacés au clavier", /bas à droite/.test(warped.label || ""), warped.label);
    check("perspective : réglage de la taille gardé, puis remise à plat", warped.flat && warped.eight > 4 && warped.end === "", JSON.stringify(warped));
    // Cadenas : ni la souris, ni les flèches, ni Suppr n'y touchent, et le clic passe à travers. Exemples : dans l'éditeur seulement.
    const lock = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), btn = () => document.querySelector('#hs-sel [title="Verrouiller la place"]');
      const box = () => document.querySelector(".hs-box.on"), id = box().dataset.id, n = document.querySelectorAll(".hs-box").length;
      btn().focus(); btn().click(); await w(100);
      const kept = document.activeElement === btn(), pressed = btn().getAttribute("aria-pressed"), before = box().getAttribute("aria-label");
      box().focus();
      for (const key of ["ArrowRight", "Delete"]) document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      await w(900);
      const r = box().getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const saved = (await (await fetch("/api/hark-scenes")).json()).layouts.flatMap((l) => l.items).find((i) => i.id === id);
      const out = { kept, pressed, same: box().getAttribute("aria-label") === before && document.querySelectorAll(".hs-box").length === n, through: !!hit && !!hit.closest("#hs-boxes") && hit.closest(".hs-box")?.dataset.id !== id,
        grips: document.getElementById("hs-grips").hidden, fields: document.querySelector("#hs-sel .hs-num input").matches(":disabled"), saved: saved.locked };
      btn().click(); await w(100);
      return { ...out, open: !document.getElementById("hs-grips").hidden && !document.querySelector("#hs-sel .hs-num input").matches(":disabled") };`);
    check("cadenas : rien ne bouge, le clic passe à travers, retenu, puis rouvert", Object.entries(lock).every(([k, v]) => (k === "pressed" ? v === "true" : v === true)), JSON.stringify(lock));
    const examples = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), lever = document.getElementById("hs-examples"), was = lever.checked;
      const srcs = async (on) => { if (lever.checked !== on) { lever.click(); await w(1500); } return [...document.getElementById("hs-preview").contentDocument.querySelectorAll("#stage iframe")].map((f) => f.src.includes("exemple=1")); };
      const on = await srcs(true), off = await srcs(false); await srcs(was); return { on, off };`);
    check("exemples : demandés aux overlays, ou pas, selon l'interrupteur", examples.on.length > 0 && examples.on.every(Boolean) && examples.off.length === examples.on.length && !examples.off.some(Boolean), JSON.stringify(examples));
    // Plusieurs overlays : Maj + clic, déplacer ensemble, aligner, Ctrl+Z, copier la sélection, tracer un cadre.
    const pair = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (id) => document.getElementById(id);
      const names = () => [...document.querySelectorAll(".hs-item-name")];
      const set = async (label, v) => { const n = [...document.querySelectorAll("#hs-sel .hs-num input")].find((x) => x.getAttribute("aria-label") === label); n.value = v; n.dispatchEvent(new Event("change")); await w(60); };
      for (const [i, x] of [[0, 300], [1, 1000]]) { names()[i].click(); await w(60); await set("Largeur", 400); await set("Hauteur", 200); await set("X", x); await set("Y", 300 + i * 100); }
      $("hs-stage").scrollIntoView({ block: "center" });
      window.__boxes = () => [...document.querySelectorAll(".hs-box")].map((b) => b.getAttribute("aria-label").match(/\\((-?\\d+), (-?\\d+)/).slice(1).map(Number));
      window.__mid = () => [...document.querySelectorAll(".hs-box")].map((b) => { const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      const s = $("hs-boxes").getBoundingClientRect();
      return { n: names().length, at: __boxes(), mid: __mid(), stage: { x: s.x, y: s.y } };`);
    const shiftClick = async (p) => { for (const type of ["mousePressed", "mouseReleased"]) await S("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1, modifiers: 8 }); await wait(100); };
    const ons = `return document.querySelectorAll(".hs-box.on").length;`;
    await shiftClick(pair.mid[1]);
    const two = await evaluate(ons);
    await shiftClick(pair.mid[1]);
    const one = await evaluate(ons);
    await shiftClick(pair.mid[1]);
    await drag(pair.mid[0], 100 * ready.k, 60 * ready.k);
    const together = await evaluate(`return { at: __boxes(), mid: __mid(), on: document.querySelectorAll(".hs-box.on").length, grips: $h("hs-grips").hidden, title: document.querySelector("#hs-sel h2").textContent };`.replace("$h", "document.getElementById"));
    const gap = together.at.map((p, i) => p.map((v, j) => v - pair.at[i][j]));
    const alone = await evaluate(`document.querySelectorAll(".hs-item-name")[1].click(); await new Promise((r) => setTimeout(r, 100)); return document.querySelectorAll(".hs-box.on").length;`);
    await shiftClick(together.mid[0]);
    const freed = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), key = (k, more = {}) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...more }));
      const on = document.querySelectorAll(".hs-box.on").length, names = () => [...document.querySelectorAll(".hs-item-name")], before = JSON.stringify(__boxes()), at = document.activeElement.className;
      names()[0].click(); await w(80); key("Escape"); await w(50); const escape = document.activeElement.className; key("ArrowRight"); await w(50); const still = JSON.stringify(__boxes()) === before;
      names()[0].click(); await w(80); const lock = () => document.querySelector('#hs-sel [title="Verrouiller la place"]').click(); lock(); await w(80); document.querySelector(".hs-box.on").focus();
      key("a", { ctrlKey: true }); await w(50); const follows = document.activeElement === document.querySelector(".hs-box.on") && !document.activeElement.classList.contains("locked");
      names()[0].click(); await w(80); lock(); await w(80); key("a", { ctrlKey: true }); await w(50);
      return { on, at, escape, still, follows };`);
    check("clavier : l'overlay libéré (Maj + clic, Échap) ne bouge plus aux flèches, Ctrl+A quitte l'overlay verrouillé", alone === 1 && freed.on === 0 && freed.escape === "hs-item-name" && freed.still && freed.follows, JSON.stringify({ alone, freed }));
    check("plusieurs : Maj + clic ajoute puis enlève", pair.n === 2 && two === 2 && one === 1, JSON.stringify({ pair, two, one }));
    check("plusieurs : déplacés ensemble, du même écart", gap[0].join() === gap[1].join() && Math.abs(gap[0][0] - 100) <= 3 && Math.abs(gap[0][1] - 60) <= 3 && together.on === 2 && together.grips && /^2 overlays/.test(together.title), JSON.stringify({ gap, together }));
    const group = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), key = (k, more = {}) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...more }));
      const top = document.querySelector('#hs-sel [title="Aligner en haut, entre eux"]'); top.focus(); top.click(); await w(100);
      const aligned = __boxes().map((p) => p[1]), focus = document.activeElement.title, kept = document.querySelectorAll(".hs-box.on").length;
      key("z", { ctrlKey: true }); await w(100); const back = __boxes().map((p) => p[1]);
      key("d", { ctrlKey: true }); await w(100); const copies = document.querySelectorAll(".hs-box").length, onCopies = document.querySelectorAll(".hs-box.on").length;
      key("Delete"); await w(100); const left = document.querySelectorAll(".hs-box").length;
      key("a", { ctrlKey: true }); await w(50); const all = document.querySelectorAll(".hs-box.on").length;
      key("Escape"); await w(50);
      return { aligned, focus, kept, back, copies, onCopies, left, all, none: document.querySelectorAll(".hs-box.on").length, mid: __mid() };`);
    check("plusieurs : aligner entre eux garde le choix et le clavier, Ctrl+Z annule", group.aligned[0] === group.aligned[1] && group.kept === 2 && group.focus === "Aligner en haut, entre eux" && group.back.join() === together.at.map((p) => p[1]).join(), JSON.stringify(group));
    check("plusieurs : Ctrl+D copie l'ensemble, Suppr le retire, Ctrl+A choisit tout", group.copies === 4 && group.onCopies === 2 && group.left === 2 && group.all === 2 && group.none === 0, JSON.stringify(group));
    const from = { x: pair.stage.x + 5, y: pair.stage.y + 5 };
    await drag(from, 1700 * ready.k, 900 * ready.k);
    const banded = await evaluate(ons);
    await drag(from, 0, 0);
    check("plusieurs : un cadre tracé dans le vide choisit, un clic dans le vide libère", banded === 2 && (await evaluate(ons)) === 0, String(banded));
    // Copier vers une autre mise en page (d'essai) : nouvelle place, puis proposée à la même place au lieu d'un double.
    const cp = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (id) => document.getElementById(id), read = async (id) => (await (await fetch("/api/hark-scenes")).json()).layouts.find((l) => l.id === id);
      const here = $("hs-layouts").value; $("hs-new").click(); await w(900); const there = $("hs-layouts").value;
      $("hs-layouts").value = here; $("hs-layouts").dispatchEvent(new Event("change")); await w(900);
      document.querySelectorAll(".hs-item-name")[0].click(); await w(100);
      const [x, y] = document.querySelector(".hs-box.on").getAttribute("aria-label").match(/\\((-?\\d+), (-?\\d+)/).slice(1).map(Number);
      const copy = async () => { const s = document.querySelector('[aria-label="Mise en page où copier"]'); s.value = there; s.dispatchEvent(new Event("change")); s.nextElementSibling.click(); await w(900); return (await read(there)).items; };
      const first = await copy(), asked = [], real = window.confirm;
      const n = [...document.querySelectorAll("#hs-sel .hs-num input")][0]; n.value = 77; n.dispatchEvent(new Event("change")); await w(100);
      window.confirm = (t) => { asked.push(t); return false; }; const no = await copy();
      window.confirm = (t) => { asked.push(t); return true; }; const yes = await copy();
      window.confirm = (t) => { asked.push(t); return true; };
      // L'autre mise en page change pendant la question : rien n'est écrasé.
      const fetched = window.fetch, mine = (await read(there)); let n2 = 0;
      window.fetch = async (u, o) => { const r = await fetched(u, o); if (String(u).endsWith("/api/hark-scenes") && !o?.body && ++n2 === 2) { const d = await r.json(); d.layouts.find((l) => l.id === there).items[0].y += 5; return new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } }); } return r; };
      const n3 = [...document.querySelectorAll("#hs-sel .hs-num input")][0]; n3.value = 99; n3.dispatchEvent(new Event("change")); await w(500);
      const s = document.querySelector('[aria-label="Mise en page où copier"]'); s.nextElementSibling.click(); await w(900); window.fetch = fetched;
      const kept = (await read(there)).items[0].x === mine.items[0].x && n2 >= 2;
      window.confirm = real;
      await fetch("/api/hark-scenes/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: there }) });
      const same = await read(here); return { x, y, first, no, yes, kept, asked, here: same.items.length };`);
    check("copier : même place et même taille dans l'autre mise en page", cp.first.length === 1 && cp.first[0].x === cp.x && cp.first[0].y === cp.y && cp.first[0].w === 400 && cp.here === 2, JSON.stringify(cp));
    check("copier : déjà là, il y est replacé après accord, jamais en double", cp.asked.length === 3 && cp.no.length === 1 && cp.no[0].x === cp.x && cp.yes.length === 1 && cp.yes[0].x === 77, JSON.stringify(cp));
    // Perspective : Ctrl+D depuis un coin passe le clavier à la copie ; le réglage des coins ne se rallume pas après Suppr puis Ctrl+Z.
    const bend = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), grips = () => document.getElementById("hs-grips"), n = document.querySelectorAll(".hs-box").length;
      const key = (k, more = {}) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...more })), at = () => document.activeElement.className;
      document.querySelector(".hs-item-name").click(); await w(80); __persp().click(); await w(50);
      document.querySelector(".hs-grip.ne").focus(); key("d", { ctrlKey: true }); await w(100);
      const copy = document.activeElement === document.querySelector(".hs-box.on"), before = document.querySelector(".hs-box.on").getAttribute("aria-label"); key("ArrowLeft"); await w(50);
      const moves = document.querySelector(".hs-box.on").getAttribute("aria-label") !== before;
      __persp().click(); await w(50); document.querySelector(".hs-grip.ne").focus(); key("Escape"); await w(50); const escape = at();
      document.querySelector(".hs-item-name").click(); await w(80); __persp().click(); await w(50); const on = grips().classList.contains("warp");
      document.querySelector('#hs-sel [title="Retirer de la scène"]').click(); await w(80); key("z", { ctrlKey: true }); await w(80);
      document.querySelector(".hs-item-name").click(); await w(80); const again = grips().classList.contains("warp") || __persp().checked;
      document.querySelector('#hs-sel [title="Retirer de la scène"]').click(); await w(500);
      return { copy, moves, escape, on, again, same: document.querySelectorAll(".hs-box").length === n };`);
    check("perspective : Ctrl+D et Échap depuis un coin, le clavier suit", bend.copy && bend.moves && bend.escape === "hs-item-name", JSON.stringify(bend));
    check("perspective : le réglage des coins ne se rallume pas tout seul", bend.on && !bend.again && bend.same, JSON.stringify(bend));
    const race = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), count = () => document.querySelectorAll(".hs-box").length, n = count();
      window.dispatchEvent(new Event("hark-tab")); document.getElementById("hs-add").click(); await w(1200);
      const kept = count(); document.querySelector(".hs-item-name").click(); document.querySelector('#hs-sel [title="Retirer de la scène"]').click(); await w(500); return { n, kept, end: count() };`);
    check("éditeur : un changement fait pendant une relecture n'est pas perdu", race.kept === race.n + 1 && race.end === race.n, JSON.stringify(race));
    check("copier : l'autre mise en page a changé pendant la question, elle n'est pas écrasée", cp.kept === true, JSON.stringify(cp));
    // L'ajout de trop s'en va : la suite n'attend qu'un overlay.
    await evaluate(`document.querySelector(".hs-item-name").click(); document.querySelector('#hs-sel [title="Retirer de la scène"]').click(); await new Promise((r) => setTimeout(r, 900));`);
    noErrors("éditeur, gestes");
    await open(edit.url.replace(/^https?:\/\/[^/]+/, BASE), 1500);
    noErrors("page de la scène");
    const stage = await evaluate(`const f = [...document.querySelectorAll("#stage iframe")]; return { n: f.length, example: f.some((x) => /exemple|muet/.test(x.src)) };`);
    check("page de la scène : l'overlay est là, sans exemple", stage.n === 1 && !stage.example, JSON.stringify(stage));
  }
  // Plusieurs onglets de Hark! : le navigateur n'accepte que 6 connexions vers une même adresse. Les pages en partagent une
  // seule, sinon plus rien ne s'enregistre (lecture seule ici).
  await open(BASE + "/#scene", 1500);
  const tabs = [];
  for (let i = 0; i < 6; i++) tabs.push((await cdp.send("Target.createTarget", { url: BASE + (i % 2 ? "/panel" : "/#scene"), background: true })).targetId);
  await wait(3000);
  const answered = await evaluate(`return fetch("/api/hark-scenes", { cache: "no-store", signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);`);
  for (const targetId of tabs) await cdp.send("Target.closeTarget", { targetId });
  const back = await evaluate(`let opens = -1; const sent = []; HarkLive.on("open", () => opens++); if (opens < 0) opens = 0;
    const real = MessagePort.prototype.postMessage; MessagePort.prototype.postMessage = function (m) { sent.push(m.event || m.type); return real.apply(this, arguments); };
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })); dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    MessagePort.prototype.postMessage = real; return { opens, sent };`);
  check("page reprise par « Précédent » : réinscrite et relue une seule fois", back.opens === 1 && back.sent[0] === "bye" && back.sent.includes("appearance") && !back.sent.includes("open"), JSON.stringify(back));
  check("sept onglets ouverts : Hark! répond toujours", answered === true, "aucune réponse en 5 s");

  // Disposition « avec un jeu » : réglée dans l'éditeur sur une mise en page d'essai, sans toucher à celle d'origine.
  await open(BASE + "/#scene", 1500);
  const when = await evaluate(`const $ = (id) => document.getElementById(id), w = (ms) => new Promise((r) => setTimeout(r, ms));
    $("hs-new").click(); await w(800);
    if ($("hs-add").disabled) return { skipped: true };
    const id = $("hs-layouts").value, saved = async () => { await w(700); return (await (await fetch("/api/hark-scenes")).json()).layouts.find((l) => l.id === id).items; };
    const field = (name) => [...$("hs-sel").querySelectorAll(".hs-num input")].find((n) => n.getAttribute("aria-label") === name);
    const set = (name, v) => { field(name).value = v; field(name).dispatchEvent(new Event("change")); };
    const again = () => [...$("hs-sel").querySelectorAll("button")].find((b) => b.textContent === "Remettre comme sans jeu");
    const frame = () => $("hs-preview").contentDocument.querySelector("#stage iframe");
    const undo = () => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
    const out = {};
    $("hs-add").click(); await w(300); set("X", 100); const first = await saved();
    out.start = [first[0].x, first[0].game];
    $("hs-when-on").click(); await w(200); out.none = !again() && !$("hs-when-help").hidden;
    set("X", 300); let its = await saved(); out.moved = [its[0].x, its[0].game?.x, !!again(), frame().style.left];
    $("hs-when-off").click(); await w(300); out.off = [+field("X").value, frame().style.left];
    set("Y", 50); its = await saved(); out.kept = [its[0].y, its[0].game?.x];
    undo(); undo(); await w(300); out.undo = [$("hs-when-on").classList.contains("active"), +field("X").value]; its = await saved(); out.undone = its[0].game;
    set("X", 400); await w(200); again().click(); its = await saved(); out.reset = its[0].game;
    $("hs-add").click(); its = await saved(); out.only = [its[1].hidden, its[1].game?.hidden];
    $("hs-sel").querySelector('[title="Retirer de la scène"]').click(); its = await saved(); out.gone = its.length;
    document.querySelector(".hs-item-name").click(); $("hs-sel").querySelector('[title="Masquer avec un jeu"]').click(); its = await saved(); out.masked = [its.length, its[0].hidden, its[0].game?.hidden];
    window.dispatchEvent(new Event("hark-tab")); await w(700); out.reload = $("hs-when-on").classList.contains("active");
    $("hs-dup").click(); await w(900); out.copy = (await (await fetch("/api/hark-scenes")).json()).layouts.find((l) => l.id === $("hs-layouts").value).items[0]?.game?.hidden;
    return out;`);
  if (!when.skipped) check("scène Hark! : « Avec un jeu » a sa propre disposition, et « Sans jeu » ne bouge pas", JSON.stringify(when) === JSON.stringify({ start: [100, null], none: true, moved: [100, 300, true, "300px"], off: [100, "100px"], kept: [50, 300], undo: [true, 100], undone: null, reset: null, only: [true, false], gone: 1, masked: [1, false, true], reload: true, copy: true }), JSON.stringify(when));
  noErrors("disposition avec un jeu");

  // Sources qui comptent comme un jeu : liste, état, choix enregistré tout de suite (réponses simulées).
  await open(BASE + "/#scene", 1500);
  const src = await evaluate(`const $ = (id) => document.getElementById(id), w = (ms) => new Promise((r) => setTimeout(r, ms));
    if (!$("hs-layouts").value) return { skipped: true };
    const real = window.fetch, sent = [], counts = { Jeu: true };
    let captures = null, status = 200;
    const state = () => ({ available: true, game: null, captures: captures && captures.map((c) => ({ ...c, counts: !!counts[c.name] })) });
    window.fetch = async (u, o) => { if (!String(u).startsWith("/api/game")) return real(u, o);
      if (o?.body) { const s = JSON.parse(o.body).sources; sent.push(s); if (status === 200) Object.assign(counts, s); }
      return new Response(status === 200 || !o?.body ? JSON.stringify(state()) : "panne", { status: o?.body ? status : 200 }); };
    const boxes = () => [...$("game-list").querySelectorAll("input")];
    $("hs-when-on").click(); $("hs-when-sources").click(); await w(300);
    const out = { open: $("game-dialog").open, old: /Redémarre OBS/.test($("game-now").textContent) };
    captures = [{ name: "Jeu", kind: "game", known: true, shown: true, on: true, title: "Mon jeu" }, { name: "<b>Écran", kind: "screen", known: false, shown: true, on: true }];
    await w(1300); out.rows = boxes().map((b) => b.checked); out.text = $("game-list").textContent.includes("montre Mon jeu") && $("game-list").textContent.includes("<b>Écran");
    boxes()[1].focus(); boxes()[1].click(); await w(300); out.sent = sent[0]; out.focus = document.activeElement === boxes()[1]; out.after = boxes().map((b) => b.checked);
    status = 400; boxes()[0].click(); await w(300); out.failed = boxes()[0].checked && /Pas enregistré/.test($("game-now").textContent);
    $("game-close").click(); out.closed = !$("game-dialog").open; window.fetch = real; $("hs-when-off").click();
    return out;`);
  if (!src.skipped) check("scène Hark! : choix des sources qui comptent comme un jeu", JSON.stringify(src) === JSON.stringify({ open: true, old: true, rows: [true, false], text: true, sent: { "<b>Écran": true }, focus: true, after: [true, true], failed: true, closed: true }), JSON.stringify(src));
  noErrors("sources du jeu");

  // Scène automatique : fausses mises en page et faux événements (rien n'est enregistré, OBS n'est pas touché).
  const fake = await S("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.pathname.startsWith("/scene/")) {
    const it = (id, n, x) => ({ id, url: "/assets/scene/scene.css?" + n, label: n, x, y: 0, w: 100, h: 100 });
    window.__a = { width: 1920, height: 1080, items: [it("a1", "chat", 0), it("a2", "alertes", 200)] };
    window.__b = { width: 1920, height: 1080, items: [it("a2", "generique", 0), it("b9", "chat", 500)] };
    window.__scene = window.__a;
    window.fetch = async () => new Response(JSON.stringify(window.__scene), { headers: { "Content-Type": "application/json" } });
    delete window.SharedWorker; // connexion directe, remplacée ici
    window.EventSource = class { constructor() { window.__es = this; this.on = {}; } addEventListener(n, f) { this.on[n] = f; } };
  }` });
  await open(BASE + "/scene/%40auto", 800);
  const auto = await evaluate(`const w = (ms) => new Promise((r) => setTimeout(r, ms)), all = () => [...document.querySelectorAll("#stage iframe")];
    const find = (n) => all().find((f) => f.title === n || f.dataset.src.endsWith(n));
    const go = async (s) => { window.__scene = s; window.__es.on["hark-scene"]({ data: '{"id":"@auto"}' }); await w(400); };
    const chat = find("chat"); let loads = 0; chat.addEventListener("load", () => loads++);
    const start = all().length;
    await go(window.__b);
    const moved = { same: find("chat") === chat, loads, left: chat.style.left, list: all().map((f) => f.dataset.src.split("?")[1]).sort().join() };
    await go({ items: [], hold: true });
    const held = all().length;
    await go(window.__a);
    const back = { same: find("chat") === chat, loads, n: all().length };
    // Jeu détecté : l'overlay prend l'autre disposition sans être rechargé, puis revient.
    const withGame = { ...window.__a, items: [{ ...window.__a.items[0], game: { ...window.__a.items[0], x: 700, hidden: false } }, { ...window.__a.items[1], game: { ...window.__a.items[1], hidden: true } }] };
    const seen = () => [find("chat").style.left, find("chat") === chat, loads, find("alertes").hidden].join();
    await go({ ...withGame, playing: true }); const game = [seen()];
    await go({ ...withGame, playing: false }); game.push(seen());
    // Transition douce : en chemin, puis à sa place ; demi-tour sans saut ; un autre événement ne la coupe pas.
    const at = (n) => { const r = find(n).getBoundingClientRect(); return Math.round(r.left * 1920 / (Math.min(innerWidth / 1920, innerHeight / 1080) * 1920)); };
    const swift = async (s, ms) => { window.__scene = { ...withGame, glide: true, id: "j", ...s }; window.__es.on["hark-scene"]({ data: '{"id":null}' }); await w(ms); };
    await swift({ playing: false }, 100);
    await swift({ playing: true }, 250); const mid = at("chat"), fade = Number(getComputedStyle(find("alertes")).opacity), still = !find("alertes").hidden;
    await swift({ playing: true }, 30); const on = at("chat");
    await swift({ playing: false }, 30); const turn = at("chat");
    await w(900); const home = [at("chat"), find("alertes").hidden, find("alertes").getAnimations().length].join();
    await swift({ playing: true }, 900); const there = [at("chat"), find("alertes").hidden, find("chat") === chat, loads].join();
    await swift({ playing: false, id: "autre" }, 60); const cut = at("chat"); // autre mise en page : d'un coup
    await swift({ playing: true, id: "autre", glide: false }, 60); const off = at("chat");
    const glide = { mid, fade, still, on, turn, home, there, cut, off };
    glide.ok = mid > 20 && mid < 690 && fade > 0 && fade < 1 && still && on >= mid && on < 700 && turn > 100 && turn <= 700 && home === "0,false,0" && there === "700,true,true,0" && cut === 0 && off === 700;
    await go({ items: [] });
    return { start, moved, held, back, game, glide, empty: all().length };`);
  check("scène Hark! : jeu détecté, disposition changée sans recharger l'overlay, puis remise", auto.game.join("|") === "700px,true,0,true|0px,true,0,false", JSON.stringify(auto.game));
  check("scène Hark! : transition douce, demi-tour compris, et d'un coup si elle est coupée ou si la scène change", auto.glide.ok, JSON.stringify(auto.glide));
  check("scène automatique : l'overlay commun est déplacé sans être rechargé, les autres changent", auto.start === 2 && auto.moved.same && auto.moved.loads === 0 && auto.moved.left === "500px" && auto.moved.list === "chat,generique" && auto.back.same && auto.back.loads === 0 && auto.back.n === 2, JSON.stringify(auto));
  check("scène automatique : scène d'OBS inconnue, rien ne bouge ; aucune mise en page, rien ne s'affiche", auto.held === 2 && auto.empty === 0, JSON.stringify(auto));
  await S("Page.removeScriptToEvaluateOnNewDocument", { identifier: fake.identifier });
  // Version verticale : créée depuis l'horizontale, places à elle, overlay manquant proposé, supprimée seule.
  await open(BASE + "/#scene", 1500);
  const pair = await evaluate(`const $ = (id) => document.getElementById(id), w = (ms) => new Promise((r) => setTimeout(r, ms)), seen = (id) => $(id).checkVisibility();
    const all = async () => (await (await fetch("/api/hark-scenes")).json()).layouts, out = {};
    window.confirm = () => true;
    $("hs-new").click(); await w(700); $("hs-add").click(); await w(700);
    const id = $("hs-layouts").value, main = async () => (await all()).find((l) => l.id === id), vert = async () => (await all()).find((l) => l.of === id);
    const before = JSON.stringify((await main()).items);
    out.ask = $("hs-side-v").textContent;
    // Faux cadre vertical : rien n'est lu ni posé dans OBS.
    const real = window.fetch, asked = []; let canvas = { name: "Aitum Vertical", scenes: [{ name: "Haut", has: false }, { name: "Pause V", has: true }] };
    window.fetch = (u, o) => {
      const json = (d) => Promise.resolve(new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } }));
      if (String(u).endsWith("/hark-scenes/vertical")) return json({ connected: true, canvas });
      if (String(u).endsWith("/hark-scenes/vertical-add")) { asked.push(...JSON.parse(o.body).scenes); canvas = { ...canvas, scenes: canvas.scenes.map((s) => ({ ...s, has: true })) }; return json({ canvas: canvas.name, source: "S", added: ["Haut"] }); }
      return real(u, o);
    };
    $("hs-side-v").click(); await w(1200);
    const v = await vert();
    out.made = [v.width, v.height, v.items.length, v.items[0].id === JSON.parse(before)[0].id, $("hs-side-v").getAttribute("aria-pressed"), $("hs-layouts").value === id, $("hs-layouts").options.length === (await all()).filter((l) => !l.of).length].join();
    out.panel = [seen("hs-vert"), seen("hs-auto"), seen("hs-only"), $("hs-vert-url").value.endsWith("/scene/%40auto-vertical")].join();
    const ticks = () => [...document.querySelectorAll("#hs-canvas-scenes input")].map((i) => (i.checked ? "x" : "-") + (i.disabled ? "!" : "")).join(), add = $("hs-canvas-add");
    out.canvas = [ticks(), add.disabled];
    document.querySelector("#hs-canvas-scenes input").click(); out.canvas.push(ticks(), add.disabled);
    add.click(); await w(300); out.canvas.push(asked.join(), ticks(), seen("hs-canvas-row"), seen("hs-canvas-help"));
    canvas = null; window.dispatchEvent(new Event("focus")); await w(300); out.canvas.push(seen("hs-canvas"), seen("hs-canvas-help"), seen("hs-vert-url"));
    const safe = () => $("hs-safe").checkVisibility(), on = $("hs-safe-on").checked;
    if (!on) $("hs-safe-on").click();
    const zones = [...document.querySelectorAll("#hs-safe i")].map((n) => n.getBoundingClientRect()), b = document.querySelector(".hs-box").getBoundingClientRect();
    out.safe = [safe(), zones.every((z) => z.width > 5 && z.height > 5 && (b.right <= z.left + 2 || b.left >= z.right - 2 || b.bottom <= z.top + 2 || b.top >= z.bottom - 2)), (v.items[0].url || "").includes("muet=1")].join();
    $("hs-safe-on").click(); out.safeOff = safe(); if (on) $("hs-safe-on").click();
    const first = v.items[0].x;
    document.querySelector(".hs-item-name").click(); await w(100);
    const x = document.querySelector("#hs-sel .hs-num input"); x.value = 33; x.dispatchEvent(new Event("change")); await w(700);
    out.apart = [(await vert()).items[0].x, JSON.stringify((await main()).items) === before].join();
    $("hs-model").click(); await w(700);
    out.model = (await vert()).items[0].x === first && first !== 33;
    document.querySelector('#hs-sel [title="Retirer de la scène"]').click(); await w(700);
    out.lack = [(await vert()).items.length, $("hs-add-src").querySelectorAll("optgroup").length, $("hs-add-src").value.startsWith("@")].join();
    $("hs-add").click(); await w(700);
    out.again = [(await vert()).items.length, $("hs-add-src").querySelectorAll("optgroup").length].join();
    $("hs-del").click(); await w(800);
    out.gone = [!!(await vert()), !!(await main()), $("hs-side-h").getAttribute("aria-pressed"), $("hs-side-v").textContent].join();
    return out;`);
  check("version verticale : créée avec les mêmes overlays, une seule entrée dans la liste", pair.ask === "+ Verticale" && pair.made === "1080,1920,1,true,true,true,true", JSON.stringify(pair));
  check("version verticale : adresse de la source verticale à la place des liens avec OBS", pair.panel === "true,false,false,true", pair.panel);
  check("version verticale : scènes d'Aitum Vertical à cocher, celles déjà servies bloquées, puis posée", pair.canvas.slice(0, 8).join("|") === "-,x!|true|x,x!|false|Haut|x!,x!|false|false", pair.canvas.join("|"));
  check("version verticale : sans cadre vertical, l'adresse à copier s'ouvre", pair.canvas.slice(8).join() === "false,true,true", pair.canvas.join("|"));
  check("version verticale : ses places ne changent pas l'horizontale", pair.apart === "33,true", pair.apart);
  check("version verticale : l'overlay qui manque est proposé en premier, puis ajouté", pair.lack === "0,2,true" && pair.again === "1,0", pair.lack + " | " + pair.again);
  check("version verticale : zones du téléphone montrées ou coupées, l'overlay rangé en dehors", pair.safe === "true,true,true" && pair.safeOff === false, JSON.stringify(pair));
  check("version verticale : « Replacer les overlays » remet la place de départ", pair.model === true);
  check("version verticale : supprimée seule", pair.gone === "false,true,true,+ Verticale", pair.gone);
  noErrors("version verticale");
  // Ménage : la mise en page d'essai.
  const after = (await (await coreFetch("/api/hark-scenes")).json()).layouts.map((l) => l.id);
  for (const id of after.filter((x) => !before.includes(x))) await coreFetch("/api/hark-scenes/delete", { id });
  }

  ws.close();
  quit();
  finish();
})().catch(interrupted);
