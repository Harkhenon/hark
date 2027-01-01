// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests des adresses du serveur : pages, fichiers, redirections des anciennes adresses, actions de l'accueil et
// refus (autre site, page d'un plugin, mauvaise méthode…). Le vrai serveur démarre avec un faux OBS, sans réseau,
// et des données dans un dossier temporaire.
//   node tools/test-routes.js
// HARK_TEST_DUMP=<fichier> : écrit aussi toutes les réponses, pour comparer deux versions du serveur.

const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");
const http = require("http");
const { readJson, check, finish, until, interrupted } = require("./test-lib");

// --- Ni Internet, ni le vrai OBS -------------------------------------------------------------------------------------
globalThis.fetch = async () => { throw new Error("réseau coupé (test)"); };
const obs = {
  scenes: ["Jeu", "Discussion"],
  current: "Jeu",                     // scène à l'antenne
  asked: 0,                           // nombre de fois où elle a été demandée
  inputs: {},                         // nom -> réglages de la source navigateur
  sets: [],                           // réglages de sources modifiés après coup
  items: { Jeu: [], Discussion: [] }, // scène -> noms des sources
  canvases: null,                     // cadres (null : OBS trop ancien) ; leurs scènes : tall, uuid -> { name, items }
  tall: {},
};
globalThis.WebSocket = class {
  constructor(url) {
    if (!String(url).startsWith("ws://127.0.0.1:")) throw new Error("réseau coupé (test)");
    this.readyState = 0;
    obs.socket = this;
    setTimeout(() => { this.readyState = 1; this.onopen?.(); this.emit({ op: 0, d: { obsStudioVersion: "31.0.0", obsWebSocketVersion: "5.5.0", rpcVersion: 1 } }); }, 5);
  }
  emit(msg) { setTimeout(() => this.onmessage?.({ data: JSON.stringify(msg) }), 1); }
  close() { this.readyState = 3; }
  send(raw) {
    const { op, d } = JSON.parse(raw);
    if (op === 1) return this.emit({ op: 2, d: {} });
    if (op !== 6) return;
    const q = d.requestData || {};
    const refuse = (comment) => this.emit({ op: 7, d: { requestId: d.requestId, requestStatus: { result: false, code: 600, comment } } });
    // Comme le vrai OBS : hors du cadre principal, une source ne se trouve que par son uuid.
    if (d.requestType === "GetCanvasList" && !obs.canvases) return refuse("Your request type is not valid.");
    if (q.sceneUuid && !obs.tall[q.sceneUuid] || (q.sceneUuid && d.requestType === "CreateSceneItem" && !obs.inputs[String(q.sourceUuid).slice(2)])) return refuse("No source was found by the UUID");
    const answers = {
      GetCanvasList: () => ({ canvases: obs.canvases }),
      GetCurrentProgramScene: () => { obs.asked++; return { currentProgramSceneName: obs.current }; },
      GetSceneList: () => (q.canvasUuid ? { scenes: Object.entries(obs.tall).map(([sceneUuid, s]) => ({ sceneUuid, sceneName: s.name })) } : { currentProgramSceneName: "Jeu", scenes: [...obs.scenes].reverse().map((sceneName) => ({ sceneName })) }),
      GetInputList: () => ({ inputs: Object.keys(obs.inputs).map((inputName) => ({ inputName, inputUuid: "i:" + inputName })) }),
      GetInputSettings: () => ({ inputSettings: obs.inputs[q.inputName] }),
      GetSceneItemList: () => (q.sceneUuid ? { sceneItems: obs.tall[q.sceneUuid].items.map((sourceUuid) => ({ sourceUuid })) } : { sceneItems: obs.items[q.sceneName].map((sourceName) => ({ sourceName })) }),
      CreateInput: () => { obs.inputs[q.inputName] = q.inputSettings; if (q.sceneUuid) { obs.tall[q.sceneUuid].items.push("i:" + q.inputName); return { inputUuid: "i:" + q.inputName }; } obs.items[q.sceneName].push(q.inputName); return {}; },
      SetInputSettings: () => { obs.sets.push(q); Object.assign(obs.inputs[q.inputName], q.inputSettings); return {}; },
      CreateSceneItem: () => { if (q.sceneUuid) { obs.tall[q.sceneUuid].items.push(q.sourceUuid); return {}; } obs.items[q.sceneName].push(q.sourceName); return {}; },
      GetSourceActive: () => ({ videoActive: obs.items[obs.current].includes(q.sourceName) }),
      GetSourceScreenshot: () => ({ imageData: "data:image/jpg;base64,AAAA" }),
    };
    const data = answers[d.requestType] ? answers[d.requestType]() : {};
    this.emit({ op: 7, d: { requestId: d.requestId, requestStatus: { result: true }, responseData: data } });
  }
};

(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hark-routes-"));
  const port = await new Promise((r) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
  fs.writeFileSync(path.join(dataDir, "updates.json"), JSON.stringify({ enabled: false }));
  for (const k of ["HARK_LAUNCHER", "HARK_PARENT_PID", "HARK_CLIENT_ID"]) delete process.env[k];
  process.env.PORT = String(port);
  process.env.HARK_DATA = dataDir;
  const home = `http://localhost:${port}`;
  const JSON_TYPE = { "Content-Type": "application/json" };
  const dump = [];

  // Requête brute : fetch ne laisse pas choisir Host ni Origin.
  function ask(method, p, { host = `localhost:${port}`, origin, headers = {}, body, cut = 0 } = {}) {
    return new Promise((resolve, reject) => {
      const data = body === undefined ? null : Buffer.isBuffer(body) || typeof body === "string" ? body : JSON.stringify(body);
      const req = http.request({ host: "127.0.0.1", port, method, path: p, headers: { Host: host, ...(origin ? { Origin: origin } : {}), ...(data !== null ? { "Content-Length": Buffer.byteLength(data) } : {}), ...headers } }, (res) => {
        const chunks = [];
        const end = () => {
          const text = Buffer.concat(chunks).toString("utf8");
          const r = { status: res.statusCode, headers: res.headers, text, json: null };
          try { r.json = JSON.parse(text); } catch {}
          const { date, connection, "keep-alive": _, "transfer-encoding": __, ...h } = res.headers;
          dump.push({ ask: `${method} ${p}`, host, origin: origin || null, type: headers["Content-Type"] || null, body: data && String(data).slice(0, 200), status: r.status, headers: h, text });
          resolve(r);
        };
        res.on("data", (c) => { chunks.push(c); if (cut && Buffer.concat(chunks).length >= cut) { res.destroy(); end(); } });
        res.on("end", end);
        res.on("error", () => {});
      });
      req.on("error", reject);
      req.end(data ?? undefined);
    });
  }
  const get = (p, o) => ask("GET", p, o);
  const post = (p, body = {}, o = {}) => ask("POST", p, { origin: home, headers: JSON_TYPE, body, ...o });

  require("../server/server.js");
  await until(async () => (await get("/api/status")).status === 200);
  const plugins = async () => (await get("/api/plugins")).json;
  await until(async () => { const l = await plugins(); return l.some((p) => p.status === "active") && !l.some((p) => p.status === "starting"); }, 30000);
  await until(async () => (await get("/api/obs")).json.state === "connected" || (await get("/api/hark-scenes")).json.obs.connected);

  // --- Pages et fichiers
  for (const p of ["/", "/panel"]) {
    const r = await get(p);
    check(`page ${p} : servie avec sa politique de sécurité`, r.status === 200 && /nonce-/.test(r.headers["content-security-policy"]) && /object-src 'none'/.test(r.headers["content-security-policy"]) && !/\{\{[a-z]/.test(r.text));
  }
  const files = { "/core/client.js": "application/javascript", "/core/live.js": "application/javascript", "/core/forms.css": "text/css", "/assets/home/home.js": "application/javascript", "/assets/shell/shell.css": "text/css", "/assets/shell/tipeee.svg": "image/svg+xml", "/theme/@home.css": "text/css", "/theme/@appearance.json": "application/json", "/theme/@runtime.js": "application/javascript" };
  for (const [p, type] of Object.entries(files)) { const r = await get(p); check(`fichier ${p}`, r.status === 200 && r.headers["content-type"].startsWith(type) && r.headers["cache-control"] === "no-store", r.status + " " + r.headers["content-type"]); }
  for (const p of ["/core/server.js", "/core/constructor", "/assets/core/client.js", "/assets/home/home.html", "/assets/home/..%2f..%2fserver.js", "/assets/../server.js", "/theme/../../config.json", "/theme/@sandbox.html", "/scene/Invalide!", "/constructor", "/rien", "/plugins/", "/api/themes/preview?id=rien", "/api/themes/license?id=rien", "/api/hark-scenes/rien", "/api/hark-scenes/rien/fond"]) {
    const r = await get(p); check(`introuvable : ${p}`, r.status === 404, r.status);
  }
  check("scène : page servie", (await get("/scene/jeu")).text.includes('data-scene="jeu"'));
  for (const p of ["/api/status", "/api/server", "/api/stats", "/api/channel", "/api/lives", "/api/obs", "/api/game", "/api/bot", "/api/themes", "/api/update", "/api/test/types", "/api/test/types?plugin=alertes", "/api/auth/status", "/api/bot/auth-status", "/api/sources", "/api/hark-scenes", "/api/bilan", "/api/auto-backup"]) {
    const r = await get(p); check(`lecture ${p}`, r.status === 200 && r.json !== null, r.status);
  }
  const types = (await get("/api/test/types?plugin=alertes")).json;
  check("événements de test : seulement ceux que l'outil écoute", types["channel.follow"] && Object.keys(types).length < Object.keys((await get("/api/test/types")).json).length, JSON.stringify(types));
  check("événements en direct", (await get("/api/events", { cut: 10 })).text.startsWith("retry: 3000"));

  // --- Autres sites et pages des plugins
  const evil = "https://evil.example", plug = `http://alertes.localhost:${port}`;
  check("autre nom de domaine refusé", (await get("/api/status", { host: "evil.example" })).status === 403 && (await get("/", { host: `localhost:${port + 1}` })).status === 403);
  let r = await get("/api/status", { origin: evil });
  check("autre site : réponse illisible", !r.headers["access-control-allow-origin"]);
  check("accueil : lecture permise", (await get("/api/status", { origin: home })).status === 200);
  for (const p of ["/api/status", "/api/server", "/api/stats", "/api/update", "/api/obs", "/api/game", "/api/sources", "/api/hark-scenes", "/api/bilan", "/api/auto-backup", "/api/lives", "/api/repetition", "/api/channel", "/api/plugins", "/api/test/types", "/api/themes", "/api/auth/status", "/api/bot", "/api/bot/auth-status"]) {
    check(`${p} : fermé aux pages des plugins`, (await get(p, { origin: plug })).status === 403);
  }

  // Toutes les actions : accueil seulement, en POST, en JSON, et action inconnue refusée.
  const actions = {
    "/api/plugins/": "scan", "/api/themes/": "scan", "/api/obs/": "settings", "/api/bot/": "enabled", "/api/backup/": "save", "/api/sources/": "add", "/api/bilan/": "rafraichir", "/api/repetition/": "stop",
    "/api/update/": "dismiss", "/api/hark-scenes/": "save",
  };
  const single = ["/api/restart", "/api/stop", "/api/crash/dismiss", "/api/report", "/api/test/event"];
  for (const p of [...Object.entries(actions).map(([a, b]) => a + b), ...single]) {
    const st = [
      (await get(p)).status,
      (await post(p, {}, { origin: evil })).status,
      (await post(p, {}, { origin: plug })).status,
      (await post(p, {}, { origin: undefined })).status,
    ];
    check(`${p} : réservée à l'accueil, en POST`, (st[0] === 405 || (p.startsWith("/api/hark-scenes/") && st[0] === 404)) && st.slice(1).every((s) => s === 403), st.join());
  }
  for (const a of Object.keys(actions)) { const s = (await post(a + "inconnue")).status; check(`${a}inconnue : refusée`, s === 404, s); }
  for (const p of ["/api/plugins/scan", "/api/themes/scan", "/api/obs/settings", "/api/bot/enabled", "/api/bot/style", "/api/sources/add", "/api/hark-scenes/save", "/api/test/event", "/api/plugins/upload", "/api/themes/upload"]) {
    const s = (await post(p, "x", { headers: { "Content-Type": "text/plain" } })).status; check(`${p} : mauvais format refusé`, s === 415, s);
  }
  for (const p of ["/api/plugins/scan", "/api/themes/scan", "/api/obs/settings", "/api/bot/style", "/api/sources/add", "/api/hark-scenes/save", "/api/test/event", "/api/update/enabled", "/api/report"]) {
    const s = (await post(p, "{pas du json")).status; check(`${p} : JSON abîmé refusé`, s === 400, s);
  }

  // --- Anciennes adresses et origines des plugins
  const to = (x) => x.headers.location;
  check("ancienne adresse /chat", to(await get("/chat?v=jeu")) === `http://chat.localhost:${port}/plugins/chat/chat.html?v=jeu`);
  check("ancienne adresse /follower.txt", to(await get("/follower.txt")) === `http://badges-twitch.localhost:${port}/plugins/badges-twitch/api/follower.txt`);
  check("ancien dossier media/", to(await get("/media/son.mp3")) === `http://alertes.localhost:${port}/plugins/alertes/media/son.mp3`);
  check("page d'un plugin : renvoyée sur son origine", to(await get("/plugins/alertes/alerts.html?x=1")) === plug + "/plugins/alertes/alerts.html?x=1");
  check("origine d'un plugin : ne montre pas l'accueil", to(await get("/", { host: `alertes.localhost:${port}` })) === home + "/");
  check("origine d'un plugin : pas les pages d'un autre", to(await get("/plugins/chat/chat.html", { host: `alertes.localhost:${port}` })) === `http://chat.localhost:${port}/plugins/chat/chat.html`);
  check("origine d'un plugin : ses pages", (await get("/plugins/alertes/alerts.html", { host: `alertes.localhost:${port}` })).status === 200);
  check("origine d'un plugin : réglages fermés aux autres", (await post("/plugins/alertes/settings", {}, { host: `alertes.localhost:${port}`, origin: home })).status === 403);
  check("127.0.0.1 : accueil renvoyé sur localhost", to(await get("/", { host: `127.0.0.1:${port}` })) === home + "/");

  // --- Fichiers envoyés (images et sons des alertes)
  const send = (name, body, type = "application/octet-stream") => ask("POST", "/plugins/alertes/media", { host: `alertes.localhost:${port}`, origin: plug, headers: { "Content-Type": type, "X-Filename": encodeURIComponent(name) }, body });
  r = await send("../mon son é.mp3", "abc");
  check("fichier envoyé : nom nettoyé, dans le dossier du plugin", r.json?.name === "mon_son_é.mp3" && fs.readFileSync(path.join(dataDir, "plugins", "alertes", "media", "mon_son_é.mp3"), "utf8") === "abc", r.text);
  check("fichier envoyé : même nom numéroté", (await send("mon son é.mp3", "d")).json?.name === "mon_son_é-1.mp3");
  check("fichier envoyé : type refusé", (await send("virus.exe", "x")).status === 400 && (await send("a.mp3", "x", "text/plain")).status === 415);
  r = await ask("GET", "/plugins/alertes/media/..%2f", { host: `alertes.localhost:${port}` });
  check("média : un dossier n'est pas servi (et le serveur tient)", r.status === 404 && (await get("/api/status")).status === 200, r.status);
  r = await ask("GET", "/plugins/alertes/alerts.html", { host: `alertes.localhost:${port}` });
  check("page d'un plugin : CSP et nosniff", /script-src 'self'/.test(r.headers["content-security-policy"] || "") && r.headers["x-content-type-options"] === "nosniff");
  r = await ask("GET", "/plugins/alertes/events", { host: `alertes.localhost:${port}`, origin: evil, cut: 10 });
  check("flux d'un plugin : lisible par un fichier local", r.headers["access-control-allow-origin"] === "*");

  // --- Outils, thèmes, sauvegarde, rapport
  r = await post("/api/plugins/disable", { id: "alertes" });
  check("outil mis en pause puis relancé", r.json.find((p) => p.id === "alertes").status === "disabled" && (await post("/api/plugins/enable", { id: "alertes" })).json.find((p) => p.id === "alertes").status !== "disabled");
  await until(async () => (await plugins()).find((p) => p.id === "alertes").status === "active", 20000);
  for (const p of ["/api/plugins/upload", "/api/themes/upload"]) check(`${p} : fichier qui n'est pas un zip refusé`, (await post(p, "pas un zip", { headers: { "Content-Type": "application/octet-stream" } })).status === 400);
  check("apparence : mode changé", (await post("/api/themes/mode", { mode: "dark" })).status === 200 && (await get("/theme/@appearance.json")).json.mode === "dark");
  r = await post("/api/test/event", { type: "channel.follow", plugin: "alertes" });
  check("événement de test envoyé à l'outil choisi", r.json?.plugins?.join() === "Alertes", r.text);
  require("../server/routes/rehearsal").T.gap = 20;
  r = await post("/api/repetition/start", {});
  check("répétition générale : lancée", r.status === 200, r.text);
  await until(async () => !(await get("/api/repetition")).json.run?.running, 20000);
  r = (await get("/api/repetition")).json.run;
  check("répétition générale : jouée en entier par le vrai serveur", r.steps.length === 11 && r.steps.every((x) => !["wait", "run", "skip", "ko"].includes(x.state)) && r.steps.find((x) => x.id === "channel.follow").detail.includes("Alertes"), JSON.stringify(r));
  fs.writeFileSync(path.join(dataDir, "bot.json"), JSON.stringify({ secret: "jeton-de-test" }));
  r = await post("/api/backup/save");
  check("sauvegarde : téléchargée, sans les connexions, illisible ailleurs", r.status === 200 && r.json && !r.text.includes("bot.json") && !r.text.includes("tokens.json") && !r.headers["access-control-allow-origin"]);
  check("sauvegarde : mauvais fichier refusé", (await post("/api/backup/restore", "bla")).text === "Ce fichier n'est pas une sauvegarde de Hark!.");
  r = await post("/api/backup/auto", { enabled: true });
  check("sauvegarde automatique : faite et listée", r.json?.enabled && r.json.list.length === 1 && !r.json.error, r.text);
  check("sauvegarde automatique : fichier hors de la liste refusé", (await post("/api/backup/auto-restore", { name: "../../bot.json" })).status === 400);
  check("sauvegarde automatique : désactivée", (await post("/api/backup/auto", { enabled: false })).json?.enabled === false && (await get("/api/auto-backup")).json.list.length === 1);
  r = await post("/api/report", { problem: "essai" });
  check("rapport : préparé", r.json?.text.includes("essai"));
  check("avis de plantage fermé", (await post("/api/crash/dismiss")).json?.ok === true);
  check("mises à jour : réglage gardé", (await post("/api/update/enabled", { enabled: false })).status === 200 && (await post("/api/update/install")).status === 409);
  check("redémarrage : refusé sans lanceur", (await post("/api/restart")).status === 409);
  // Arrêt (bouton I/O) : process.exit est remplacé le temps de l'essai, le serveur de test continue.
  {
    const fs = require("fs"), path = require("path"), marks = ["redemarrer", "plantage"].map((f) => path.join(__dirname, "..", "server", f));
    const exit = process.exit;
    let code = null;
    process.exit = (c) => { code = c; };
    try {
      r = await post("/api/stop");
      await until(() => code !== null, 3000);
    } finally { process.exit = exit; }
    check("arrêt : accepté, sans relance par le lanceur", r.json?.ok === true && code === 0 && marks.every((m) => !fs.existsSync(m)), `${r.status} ${code}`);
  }

  // --- Sources et scène Hark! dans OBS
  const cat = (await get("/api/sources")).json;
  check("sources : OBS connecté, scènes dans l'ordre", cat.obs.connected && cat.obs.scenes.join() === "Jeu,Discussion", JSON.stringify(cat.obs));
  const src = cat.plugins.find((p) => p.id === "alertes").sources[0];
  r = await post("/api/sources/add", { plugin: "alertes", page: src.page, scene: "Jeu" });
  check("source ajoutée dans OBS, à la bonne taille", r.json?.created && Object.values(obs.inputs)[0].width === src.width && Object.values(obs.inputs)[0].url === src.url && Object.values(obs.inputs)[0].restart_when_active === true, r.text);
  check("source déjà là : pas de doublon", (await post("/api/sources/add", { plugin: "alertes", page: src.page, scene: "Jeu" })).json?.already === true);
  obs.inputs["Vieux chat"] = { url: `http://localhost:${port}/chat` };
  obs.inputs["Ailleurs"] = { url: "http://localhost:1/chat" };
  obs.inputs["Site"] = { url: "https://example.com/chat" };
  obs.items.Discussion.push("Vieux chat", "Ailleurs", "Site");
  const used = (await get("/api/sources")).json.plugins;
  const chatUsed = used.find((p) => p.id === "chat").used;
  check("sources : ancienne adresse reconnue, autres sites ignorés", chatUsed.length === 1 && chatUsed[0].source === "Vieux chat" && chatUsed[0].scenes.join() === "Discussion", JSON.stringify(chatUsed));
  check("source : outil ou scène inconnus refusés", (await post("/api/sources/add", { plugin: "rien", scene: "Jeu" })).status === 400 && (await post("/api/sources/add", { plugin: "alertes", page: src.page, scene: "Rien" })).status === 400);

  r = await post("/api/hark-scenes/save", { layout: { name: "Jeu", format: "vertical", items: [{ plugin: "alertes", page: src.page, x: 0, y: 0, w: 400, h: 300 }, { plugin: "absent", page: "a.html", x: 0, y: 0, w: 40, h: 40 }] } });
  const l = r.json?.layout;
  check("scène Hark! : enregistrée, adresses prêtes, outil absent signalé", l && l.id === "jeu" && l.width === 1080 && l.items[0].url.startsWith(src.url) && l.items[1].missing === true, r.text);
  check("scène Hark! : lue", (await get("/api/hark-scenes/jeu")).json?.name === "Jeu" && (await get("/api/hark-scenes")).json.layouts.length === 1);
  r = await post("/api/hark-scenes/obs", { id: "jeu", scene: "Jeu" });
  check("scène Hark! : ajoutée à OBS au bon format, rafraîchie au changement de scène", r.json?.created && obs.inputs[r.json.source].height === 1920 && obs.inputs[r.json.source].restart_when_active === true, r.text);

  // Scène automatique
  await post("/api/hark-scenes/save", { layout: { name: "Reste", items: [], fallback: true } });
  r = await get("/api/hark-scenes/@auto");
  const nowScene = (await get("/api/hark-scenes")).json.obs.current;
  check("scène automatique : mise en page de toutes les autres scènes", r.json?.id === "reste" && r.json.hold === false && !!nowScene, r.text);
  await post("/api/hark-scenes/save", { layout: { ...l, scenes: [nowScene] } });
  r = await get("/api/hark-scenes/%40auto");
  check("scène automatique : mise en page liée à la scène d'OBS en cours", r.json?.id === "jeu" && r.json.items.length === 2, r.text);
  // Version verticale : suit la même scène, muette
  await post("/api/hark-scenes/save", { layout: { id: "jeu", name: "Jeu", format: "1080p", items: l.items } });
  check("scène verticale automatique : vide et au bon format sans version verticale", ((v) => v.id === null && v.items.length === 0 && v.width === 1080 && v.height === 1920 && v.hold === false)((await get("/api/hark-scenes/@auto-vertical")).json));
  r = await post("/api/hark-scenes/save", { layout: { name: "Jeu", of: "jeu", items: l.items } });
  const up = (await get("/api/hark-scenes/%40auto-vertical")).json;
  check("scène verticale automatique : la version verticale de la scène en cours, muette", up.id === "jeu-vertical" && up.of === "jeu" && up.width === 1080 && /[?&]muet=1/.test(up.items[0].url) && !/muet/.test((await get("/api/hark-scenes/@auto")).json.items[0].url), r.text);
  check("scène verticale automatique : page servie, adresse donnée à l'éditeur", (await get("/scene/%40auto-vertical")).text.includes('data-scene="@auto-vertical"') && (await get("/api/hark-scenes")).json.autoVerticalUrl.endsWith("/scene/%40auto-vertical"));
  await post("/api/hark-scenes/delete", { id: "jeu-vertical" });
  // Pose dans le cadre vertical d'OBS (Aitum Vertical)
  const canvas = async () => (await post("/api/hark-scenes/vertical")).json;
  check("cadre vertical : OBS trop ancien, pas de cadre et pas d'erreur", ((c) => c.connected === true && c.canvas === null)(await canvas()));
  const video = (baseWidth, baseHeight) => ({ baseWidth, baseHeight });
  obs.canvases = [{ canvasName: "Main", canvasUuid: "m", canvasFlags: { MAIN: true }, canvasVideoSettings: video(1080, 1920) }, { canvasName: "Large", canvasUuid: "l", canvasFlags: {}, canvasVideoSettings: video(1920, 1080) }];
  check("cadre vertical : ni le cadre principal, ni un cadre large", (await canvas()).canvas === null && (await post("/api/hark-scenes/vertical-add", { scenes: ["Haut"] })).status === 400);
  obs.canvases.push({ canvasName: "Autre", canvasUuid: "a", canvasFlags: {}, canvasVideoSettings: video(1080, 1920) }, { canvasName: "Aitum Vertical", canvasUuid: "v", canvasFlags: {}, canvasVideoSettings: video(720, 1280) });
  obs.tall = { s1: { name: "Haut", items: [] }, s2: { name: "Pause V", items: [] }, s3: { name: "Fin V", items: [] } };
  obs.inputs["Hark! · Scène verticale"] = { url: "http://exemple.test/" }; // nom déjà pris par une autre source
  const mainItems = JSON.stringify(obs.items);
  check("cadre vertical : Aitum Vertical de préférence, avec ses scènes", ((c) => c.name === "Aitum Vertical" && c.scenes.map((s) => s.name + s.has).join() === "Hautfalse,Pause Vfalse,Fin Vfalse")((await canvas()).canvas));
  r = await post("/api/hark-scenes/vertical-add", { scenes: ["Haut", "Pause V", "Inconnue"] });
  const tallSrc = obs.inputs[r.json?.source];
  check("cadre vertical : une seule source pour les scènes choisies, à la taille du cadre, sans rafraîchissement", r.json?.added.join() === "Haut,Pause V" && r.json.source === "Hark! · Scène verticale (2)" && tallSrc.width === 720 && tallSrc.height === 1280 && tallSrc.restart_when_active === false && tallSrc.url.endsWith("/scene/%40auto-vertical")
    && obs.tall.s1.items.join() === obs.tall.s2.items.join() && obs.tall.s1.items.length === 1 && !obs.tall.s3.items.length, r.text);
  check("cadre vertical : les scènes horizontales ne bougent pas", JSON.stringify(obs.items) === mainItems);
  r = await post("/api/hark-scenes/vertical-add", { scenes: ["Haut", "Fin V"] });
  check("cadre vertical : pas de doublon, la même source reprise ailleurs", r.json?.added.join() === "Fin V" && obs.tall.s1.items.length === 1 && obs.tall.s3.items.join() === obs.tall.s1.items.join() && (await canvas()).canvas.scenes.every((s) => s.has), r.text);
  check("cadre vertical : aucune scène choisie, refusé ; réservé à l'accueil", (await post("/api/hark-scenes/vertical-add", {})).status === 400 && (await post("/api/hark-scenes/vertical-add", { scenes: ["Haut"] }, { origin: "http://ailleurs.test" })).status === 403);
  for (const k of Object.keys(obs.inputs)) if (k.startsWith("Hark! · Scène verticale")) delete obs.inputs[k];
  obs.canvases = null;
  check("scène automatique : page servie, autres noms douteux refusés", (await get("/scene/%40auto")).text.includes('data-scene="@auto"') && (await get("/scene/%40autre")).status === 404);
  r = await post("/api/hark-scenes/obs", { id: "@auto", scene: "Jeu" });
  check("scène automatique : posée sans rafraîchissement, doublon signalé", r.json?.created && obs.inputs[r.json.source].restart_when_active === false && obs.inputs[r.json.source].url.endsWith("/scene/%40auto") && r.json.fixed.length === 1, r.text);
  r = await post("/api/hark-scenes/obs", { id: "@auto", scene: "Discussion" });
  check("scène automatique : la même source dans une autre scène", r.json && !r.json.created && !r.json.already && r.json.fixed.length === 0, r.text);
  check("scène automatique : l'éditeur reçoit les liens et l'adresse", ((d) => d.autoUrl.endsWith("/scene/%40auto") && d.layouts.find((x) => x.id === "jeu").scenes.join() === nowScene && d.layouts.find((x) => x.id === "reste").fallback === true)((await get("/api/hark-scenes")).json));
  let heard = "";
  const events = http.get({ host: "127.0.0.1", port, path: "/api/events", headers: { Host: `localhost:${port}` } }, (res) => { res.on("data", (c) => { heard += c; }); res.on("error", () => {}); });
  events.on("error", () => {});
  await until(async () => heard.length > 0);
  const goScene = (sceneName) => obs.socket.emit({ op: 5, d: { eventType: "CurrentProgramSceneChanged", eventData: { sceneName } } });
  goScene("Discussion");
  const told = await until(async () => /event: hark-scene\ndata: .*@auto/.test(heard), 3000);
  check("scène automatique : OBS change de scène, la page est prévenue et la mise en page suit", told && (await get("/api/hark-scenes/@auto")).json.id === "reste", heard.slice(-300));
  goScene("Jeu");
  check("scène automatique : retour à la première scène", await until(async () => (await get("/api/hark-scenes/@auto")).json.id === "jeu", 3000));
  // Transition : OBS n'annonce la nouvelle scène qu'à la fin ; Hark! change dès le début, une seule fois.
  const pushes = () => (heard.match(/event: hark-scene\ndata: .*@auto/g) || []).length;
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const transition = () => obs.socket.emit({ op: 5, d: { eventType: "SceneTransitionStarted", eventData: { transitionName: "Fondu" } } });
  await wait(100);
  const before = pushes();
  transition();
  setTimeout(() => { obs.current = "Discussion"; }, 40); // connue d'OBS un peu après le début
  const early = await until(async () => (await get("/api/hark-scenes/@auto")).json.id === "reste", 3000); // la fin n'est annoncée qu'après
  goScene("Discussion"); // fin de la transition
  await wait(100);
  check("transition : la mise en page change dès le début, sans attendre la fin ni changer deux fois", early && pushes() === before + 1, `${early} ${pushes() - before}`);
  transition(); // vers la même scène, ou annulée
  await wait(450);
  const asked = obs.asked;
  await wait(100);
  check("transition sans changement de scène : rien ne bouge, Hark! cesse vite de demander", pushes() === before + 1 && obs.asked === asked, `${obs.asked - asked}`);
  obs.current = "Jeu"; goScene("Jeu");
  await until(async () => (await get("/api/hark-scenes/@auto")).json.id === "jeu", 3000);
  // Délai (point de transition d'un stinger).
  r = await post("/api/game/sources", { sources: { "Écran": true, x: 1 } });
  check("sources du jeu : choix enregistré", r.status === 200 && r.json.captures === null, JSON.stringify(r));
  check("sources du jeu : réservées à l'accueil", (await post("/api/game/sources", { sources: {} }, { origin: "http://chat.localhost:1" })).status === 403 && (await post("/api/game/autre", {})).status === 404);
  check("délai : réglé, borné, relu", (await post("/api/hark-scenes/delay", { delay: 600 })).json?.delay === 600 && (await get("/api/hark-scenes")).json.autoDelay === 600);
  check("délai : autre chose qu'un nombre refusé, trop grand ramené à 20 s", (await post("/api/hark-scenes/delay", { delay: "" })).status === 400 && (await post("/api/hark-scenes/delay", { delay: "abc" })).status === 400 && (await post("/api/hark-scenes/delay", { delay: 1e9 })).json?.delay === 20000 && (await post("/api/hark-scenes/delay", { delay: 600 })).json?.delay === 600);
  const glides = async () => [(await get("/api/hark-scenes")).json.glide, (await get("/api/hark-scenes/@auto")).json.glide].join();
  const gl = [await glides()];
  await post("/api/hark-scenes/glide", { glide: false }); gl.push(await glides());
  await post("/api/hark-scenes/delay", { delay: 300 }); gl.push(await glides());
  await post("/api/hark-scenes/glide", { glide: true }); gl.push(await glides(), (await get("/api/hark-scenes")).json.autoDelay);
  check("transition douce : active au départ, coupée, gardée avec le délai", gl.join("|") === "true,true|false,false|false,false|true,true|300", gl.join("|"));
  const shows = async () => (await get("/api/hark-scenes/@auto")).json.id;
  await post("/api/hark-scenes/delay", { delay: 2000 });
  const t0 = Date.now(), n0 = pushes();
  obs.current = "Discussion"; transition();
  await wait(300);
  const during = await shows();
  goScene("Discussion"); // la fin de la transition ne relance pas l'attente
  await until(async () => (await shows()) === "reste", 10000);
  const took = Date.now() - t0;
  check("délai : l'ancienne mise en page reste jusqu'au point de transition, puis un seul changement", during === "jeu" && took >= 1980 && pushes() === n0 + 1, `${during} ${took} ms ${pushes() - n0}`);
  obs.current = "Jeu"; goScene("Jeu"); await wait(150);
  obs.current = "Discussion"; goScene("Discussion"); await wait(2300);
  check("délai : retour à la première scène avant la fin, la mise en page ne change pas", (await shows()) === "reste");
  await post("/api/hark-scenes/delay", { delay: 0 });
  obs.current = "Jeu"; goScene("Jeu");
  check("délai à 0 : la mise en page suit", await until(async () => (await shows()) === "jeu", 10000));
  events.destroy();

  // --- Bilan avant le live
  const point = (b, id) => b.points.find((x) => x.id === id);
  r = await post("/api/home-layout", { slots: [{ id: "bilan", w: 4, when: "before" }, { id: "live", w: 4, when: "nuit" }, { id: "lives", w: 8 }] });
  check("accueil : moment d'un conteneur gardé, valeur inconnue ignorée", r.json?.slots.map((s) => String(s.when)).join() === "before,undefined,undefined", JSON.stringify(r.json));
  await post("/api/home-layout", { reset: true });
  let bilan = (await get("/api/bilan")).json;
  check("bilan : Twitch non connecté, OBS connecté, overlays trouvés", point(bilan, "twitch").level === "ko" && point(bilan, "obs").level === "ok" && point(bilan, "overlays").level === "ok", JSON.stringify(bilan));
  check("bilan : case manquante signalée, seulement pour les sources de ce Hark!", point(bilan, "rafraichir")?.sources.join() === "Vieux chat", JSON.stringify(point(bilan, "rafraichir")));
  check("bilan : la scène automatique n'a pas à être rafraîchie, et n'est pas vide", !point(bilan, "scene-auto") && !point(bilan, "rafraichir")?.sources.some((x) => x.includes("automatique")));
  check("bilan : cadre trop petit (taille d'origine d'OBS), dans une source et dans une scène Hark!", point(bilan, "taille:Vieux chat")?.help.startsWith("800 × 600") && !!point(bilan, `cadre:jeu:alertes:${src.page}`)?.ignore, JSON.stringify(bilan.points.map((x) => x.id)));
  r = await post("/api/bilan/rafraichir", { sources: ["Vieux chat", "Ailleurs", "Site", "Rien"] });
  check("bilan : case cochée dans OBS, rien d'autre n'est modifié", r.json?.done === 1 && obs.sets.length === 1 && JSON.stringify(obs.sets[0]) === '{"inputName":"Vieux chat","inputSettings":{"restart_when_active":true},"overlay":true}', JSON.stringify(obs.sets));
  bilan = (await get("/api/bilan")).json;
  check("bilan : point réglé", !point(bilan, "rafraichir") && (await post("/api/bilan/rafraichir", { sources: ["Vieux chat"] })).json?.done === 0 && obs.sets.length === 1);

  check("scène Hark! : image de la scène d'OBS", (await post("/api/hark-scenes/capture", { scene: "Jeu" })).json?.image === "data:image/jpg;base64,AAAA");
  r = await post("/api/hark-scenes/capture", { scene: "Jeu", source: "Partie" });
  check("scène Hark! : source absente, toute la scène et la liste des sources", r.json?.source === "" && r.json.place === null && Array.isArray(r.json.sources), r.text);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString("base64");
  check("scène Hark! : fond enregistré et relu", (await post("/api/hark-scenes/background", { id: "jeu", image: "data:image/jpeg;base64," + jpg })).json?.image === true && (await get("/api/hark-scenes/jeu/fond")).headers["content-type"] === "image/jpeg");
  check("scène Hark! : fond qui n'est pas une image refusé", (await post("/api/hark-scenes/background", { id: "jeu", image: "data:text/html;base64,AAAA" })).status === 400);
  // Jeu détecté : la page de la scène a les deux dispositions, avec l'adresse de chacune.
  const chatItem = { id: "jj", plugin: "chat", page: "chat.html", x: 0, y: 0, w: 400, h: 300, game: { x: 50, hidden: true } };
  await post("/api/hark-scenes/save", { layout: { ...(await get("/api/hark-scenes/jeu")).json, items: [chatItem] } });
  const both = (await get("/api/hark-scenes/jeu")).json;
  check("scène Hark! : disposition avec un jeu, sans jeu détecté", both.playing === false && both.items[0].x === 0 && both.items[0].game?.x === 50 && both.items[0].game.hidden === true && /chat\.html/.test(both.items[0].game.url), JSON.stringify(both));
  // Page d'un outil à l'antenne : seule, dans une Scène Hark!, masquée, ou dans aucune source.
  {
    const { createObsClient } = require("../server/core/obs");
    const inputs = obs.inputs, items = obs.items, current = obs.current, socket = obs.socket;
    const o = createObsClient({ file: path.join(dataDir, "obs-essai.json"), log: () => {} });
    check("à l'antenne : inconnu sans OBS", (await o.pageOnAir(() => true)) === null);
    o.connect();
    await until(async () => o.status().connected);
    obs.inputs = { A: { url: "http://localhost/a" }, B: { url: "http://localhost/b" } }; obs.items = { Jeu: ["A"], Discussion: ["B"] }; obs.current = "Jeu";
    const at = (end) => o.pageOnAir((u) => u.endsWith(end));
    check("à l'antenne : oui, non, dans aucune source", (await at("/a")) === true && (await at("/b")) === false && (await at("/c")) === null);
    o.stop();
    Object.assign(obs, { inputs, items, current, socket });
  }
  check("scène Hark! : supprimée", (await post("/api/hark-scenes/delete", { id: "jeu" })).json?.layouts.map((x) => x.id).join() === "reste");
  r = await post("/api/obs/settings", { password: "secret-obs", inconnu: 1 });
  check("OBS : mot de passe jamais renvoyé", r.json?.hasPassword === true && !r.text.includes("secret-obs"), r.text);
  check("OBS : nouvel essai", (await post("/api/obs/reconnect")).status === 200);

  r = await get("/api/excluded");
  check("pseudos exclus : bots courants au départ", r.json?.names.includes("Nightbot") && r.json.common.length > 0, r.text);
  check("pseudos exclus : enregistrés et relus", (await post("/api/excluded", { names: "@Mon_Bot, nightbot\nNightbot" })).json?.names.join() === "Mon_Bot,nightbot" && (await get("/api/excluded")).json.names.length === 2);
  check("pseudos exclus : demande invalide refusée, liste gardée", (await post("/api/excluded", { names: 3 })).status === 400 && (await get("/api/excluded")).json.names.length === 2);
  check("pseudos exclus : une page d'outil ne peut ni lire ni changer la liste", (await get("/api/excluded", { origin: `http://chat.localhost:${port}` })).status === 403 && (await post("/api/excluded", { names: "" }, { origin: `http://chat.localhost:${port}` })).status === 403);
  r = await get("/plugins/chat/api/excluded", { host: `chat.localhost:${port}` });
  check("pseudos exclus : l'outil Chat a la nouvelle liste sans redémarrer", r.json?.join() === "Mon_Bot,nightbot", r.text);

  // En dernier : une restauration arrête les outils.
  const autoFile = (await get("/api/auto-backup")).json.list[0].name;
  await post("/api/themes/mode", { mode: "light" });
  r = await post("/api/backup/auto-restore", { name: autoFile });
  check("sauvegarde automatique : restaurée, copie de l'état d'avant gardée", r.json?.restored > 0 && readJson(path.join(dataDir, "appearance.json")).mode === "dark" && fs.existsSync(path.join(dataDir, r.json.before)), r.text);

  if (process.env.HARK_TEST_DUMP) fs.writeFileSync(process.env.HARK_TEST_DUMP, JSON.stringify(dump, null, 1).split(String(port)).join("<port>"));
  process.on("exit", () => { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* journal encore ouvert */ } });
  finish();
})().catch(interrupted);
