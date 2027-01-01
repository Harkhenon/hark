// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Connexion à OBS par obs-websocket (intégré à OBS depuis la version 28, protocole v5).
// Par défaut, Hark! ne fait que LIRE l'état d'OBS (live, enregistrement, débit, images perdues, performances, scène).
// Pilotage facultatif (« allowControl », désactivé par défaut, case à cocher sur l'accueil) : les plugins qui ont
// la permission « obs » peuvent alors changer de scène, afficher / cacher une source ou couper un son, et rien
// d'autre (liste fermée de requêtes, voir control()). La connexion reste dans le cœur : les plugins ne joignent
// jamais OBS eux-mêmes (sous Deno, ils ne peuvent même pas joindre son port) et le mot de passe n'est jamais
// envoyé au navigateur.

const { readJson, writeJson } = require("./files");
const { createStreamHealth } = require("./stream-health");
const { createLiveClock } = require("./live-clock");
const crypto = require("crypto");

const POLL_EVERY = 2000; // relevé de l'état d'OBS
const HISTORY = 150; // 5 minutes de débit
const DEFAULT_PORT = 4455;
// Abonnements aux événements d'OBS : scènes (4), transitions (16) et sorties (64), c'est-à-dire live et enregistrement.
const EVENTS = 4 | 16 | 64;
// Début de transition : OBS ne dit pas vers quelle scène, on la lui demande aussitôt (toutes les 15 ms, 300 ms au plus).
const TRANSITION_ASK_EVERY = 15;
const TRANSITION_ASK_MAX = 300;
// Codes de fermeture d'obs-websocket utiles ici.
const CLOSE_AUTH_FAILED = 4009;
const CLOSE_UNSUPPORTED_RPC = 4010;

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("base64");

// liveStartedAt : heure de début du live d'après Twitch (ms, ou null), si Hark! arrive en cours de live.
function createObsClient({ file, log, onScene = () => {}, onConnected = () => {}, liveStartedAt }) {
  let settings = load();
  let ws = null;
  let state = "off"; // off | connecting | connected | unreachable | password | auth-failed | unsupported
  let detail = "";
  let since = Date.now(); // début de l'état actuel
  let version = null;
  let scene = null;
  let retryTimer = null, pollTimer = null, retryDelay = 5000;
  let nextId = 1;
  const pending = new Map();
  let stream = null, record = null, perf = null;
  let last = null; // { bytes, at } pour calculer le débit
  let history = [];
  const health = createStreamHealth({ log }); // alertes du live : débit, images perdues
  const clock = createLiveClock({ startedAt: liveStartedAt }); // durée du live
  let session = { max: 0, sum: 0, count: 0 }; // débit du live en cours

  function load() {
    const s = readJson(file, {});
    return {
      enabled: s.enabled !== false,
      port: Number.isInteger(s.port) && s.port > 0 && s.port < 65536 ? s.port : DEFAULT_PORT,
      password: typeof s.password === "string" ? s.password : "",
      allowControl: s.allowControl === true,
    };
  }

  function setState(next, why = "") {
    if (next === state && why === detail) return;
    const labels = { connected: "connecté à OBS", unreachable: "OBS injoignable", password: "OBS demande un mot de passe",
      "auth-failed": "mot de passe OBS refusé", unsupported: "version d'OBS trop ancienne", off: "connexion à OBS désactivée" };
    if (labels[next] && next !== state) log("OBS : " + labels[next] + (why ? " (" + why + ")" : "") + ".");
    state = next;
    detail = why;
    since = Date.now();
  }

  function request(requestType, requestData) {
    return new Promise((resolve, reject) => {
      if (!ws || ws.readyState !== 1) return reject(new Error("OBS non connecté"));
      const requestId = String(nextId++);
      const timer = setTimeout(() => { pending.delete(requestId); reject(new Error("OBS ne répond pas (" + requestType + ")")); }, 5000);
      pending.set(requestId, { resolve, reject, timer });
      ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
    });
  }

  function retry(ms) {
    clearTimeout(retryTimer);
    if (!settings.enabled) return;
    retryTimer = setTimeout(connect, ms);
    retryTimer.unref?.();
  }

  function resetLive() {
    stream = record = perf = null;
    last = null;
    scene = null;
    clock.lost();
    health.reset();
  }

  function connect() {
    clearTimeout(retryTimer);
    clearInterval(pollTimer);
    if (ws) { try { ws.onclose = null; ws.close(); } catch {} ws = null; }
    resetLive();
    if (!settings.enabled) return setState("off");
    if (state !== "connected") setState(state === "off" ? "connecting" : state, detail);

    let opened = false;
    let socket;
    try {
      socket = new WebSocket(`ws://127.0.0.1:${settings.port}`, "obswebsocket.json");
    } catch (err) {
      setState("unreachable", err.message);
      return retry(30000);
    }
    ws = socket;
    socket.onopen = () => { opened = true; };
    socket.onerror = () => {};
    socket.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      handle(socket, msg);
    };
    socket.onclose = (e) => {
      if (ws !== socket) return;
      ws = null;
      clearInterval(pollTimer);
      for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error("Connexion à OBS fermée")); }
      pending.clear();
      resetLive();
      if (state === "password") return retry(60000); // inutile d'insister sans mot de passe
      if (e.code === CLOSE_AUTH_FAILED) { setState("auth-failed"); return retry(60000); }
      if (e.code === CLOSE_UNSUPPORTED_RPC) { setState("unsupported"); return retry(120000); }
      if (!opened) {
        // OBS fermé, serveur WebSocket désactivé ou autre port : on réessaie de plus en plus calmement.
        setState("unreachable", "port " + settings.port);
        retryDelay = Math.min(30000, retryDelay * 2);
        return retry(retryDelay);
      }
      setState("unreachable", "connexion perdue");
      retryDelay = 5000;
      retry(retryDelay);
    };
  }

  // Nouvelle scène à l'antenne ; déjà connue (début de transition), rien ne repart. Annule la recherche en cours.
  let sceneAsk = 0;
  function sceneIs(name) {
    sceneAsk++;
    if (!name || name === scene) return;
    scene = name;
    onScene(scene);
  }
  // OBS n'annonce la nouvelle scène (CurrentProgramSceneChanged) qu'à la fin de la transition : trop tard pour la scène
  // automatique, qui montrerait l'ancienne mise en page pendant tout le fondu. Dès le début, OBS donne déjà la nouvelle.
  async function transitionStarted() {
    const my = ++sceneAsk;
    const end = Date.now() + TRANSITION_ASK_MAX;
    while (my === sceneAsk && Date.now() < end) {
      let r;
      try { r = await request("GetCurrentProgramScene"); } catch { return; }
      if (my !== sceneAsk) return;
      const now = r.currentProgramSceneName || r.sceneName;
      if (now && now !== scene) return sceneIs(now);
      await new Promise((ok) => setTimeout(ok, TRANSITION_ASK_EVERY));
    }
  }

  function handle(socket, { op, d }) {
    switch (op) {
      case 0: { // Hello : OBS se présente, avec un défi si le mot de passe est activé.
        const identify = { rpcVersion: 1, eventSubscriptions: EVENTS };
        if (d.authentication) {
          if (!settings.password) { setState("password"); socket.close(1000); return; }
          const secret = sha256(settings.password + d.authentication.salt);
          identify.authentication = sha256(secret + d.authentication.challenge);
        }
        version = { obs: d.obsStudioVersion || null, websocket: d.obsWebSocketVersion || null };
        socket.send(JSON.stringify({ op: 1, d: identify }));
        break;
      }
      case 2: // Identified : connexion acceptée.
        retryDelay = 5000;
        setState("connected", version && version.obs ? "OBS " + version.obs : "");
        history = [];
        session = { max: 0, sum: 0, count: 0 };
        request("GetCurrentProgramScene").then((r) => { scene = r.currentProgramSceneName || r.sceneName || null; onScene(scene); }).catch(() => {});
        Promise.resolve().then(onConnected).catch(() => {});
        poll();
        pollTimer = setInterval(poll, POLL_EVERY);
        pollTimer.unref?.();
        break;
      case 5: { // Événement
        const t = d.eventType, data = d.eventData || {};
        if (t === "CurrentProgramSceneChanged") sceneIs(data.sceneName); // fin de la transition : la scène qui fait foi
        if (t === "SceneTransitionStarted") transitionStarted();
        if (t === "StreamStateChanged") {
          if (data.outputState === "OBS_WEBSOCKET_OUTPUT_STARTED") { clock.started(); session = { max: 0, sum: 0, count: 0 }; log("OBS : live lancé."); }
          if (data.outputState === "OBS_WEBSOCKET_OUTPUT_STOPPED") { clock.stopped(); log("OBS : live arrêté."); }
          poll();
        }
        if (t === "RecordStateChanged") poll();
        if (t === "ExitStarted") setState("unreachable", "OBS se ferme");
        break;
      }
      case 7: { // Réponse à une requête
        const p = pending.get(d.requestId);
        if (!p) return;
        pending.delete(d.requestId);
        clearTimeout(p.timer);
        if (d.requestStatus && d.requestStatus.result) p.resolve(d.responseData || {});
        else p.reject(new Error((d.requestStatus && d.requestStatus.comment) || "Requête refusée par OBS"));
        break;
      }
    }
  }

  let polling = false;
  async function poll() {
    if (polling || state !== "connected") return;
    polling = true;
    const asked = Date.now();
    try {
      const [s, r, st] = await Promise.all([request("GetStreamStatus"), request("GetRecordStatus"), request("GetStats")]);
      const now = Date.now();
      let kbps = 0;
      if (s.outputActive && last && s.outputBytes >= last.bytes && now > last.at) kbps = ((s.outputBytes - last.bytes) * 8) / (now - last.at);
      last = s.outputActive ? { bytes: s.outputBytes, at: now } : null;
      if (s.outputActive && kbps > 0) {
        session.max = Math.max(session.max, kbps);
        session.sum += kbps;
        session.count++;
      }
      clock.update(!!s.outputActive, s.outputDuration || 0, asked);
      stream = {
        active: !!s.outputActive, reconnecting: !!s.outputReconnecting,
        congestion: Number(s.outputCongestion) || 0, bytes: s.outputBytes || 0,
        skipped: s.outputSkippedFrames || 0, total: s.outputTotalFrames || 0, kbps: Math.round(kbps),
      };
      record = { active: !!r.outputActive, paused: !!r.outputPaused, duration: r.outputDuration || 0 };
      perf = {
        cpu: Math.round((st.cpuUsage || 0) * 10) / 10, memory: Math.round(st.memoryUsage || 0), fps: Math.round((st.activeFps || 0) * 10) / 10,
        renderTime: Math.round((st.averageFrameRenderTime || 0) * 100) / 100,
        renderSkipped: st.renderSkippedFrames || 0, renderTotal: st.renderTotalFrames || 0,
        encoderSkipped: st.outputSkippedFrames || 0, encoderTotal: st.outputTotalFrames || 0,
      };
      // Durée inconnue : live pris en cours, il n'est donc plus au démarrage.
      health.add({ ...stream, ...perf, duration: clock.duration() ?? Infinity, at: now });
      history.push({ t: now, kbps: stream.kbps, live: stream.active });
      if (history.length > HISTORY) history.shift();
    } catch {} finally { polling = false; }
  }

  // État pour le tableau de bord et la section « Connexion OBS » (jamais le mot de passe).
  function snapshot() {
    return {
      enabled: settings.enabled, port: settings.port, hasPassword: !!settings.password, allowControl: settings.allowControl,
      state, detail, since, version, scene, record, perf,
      stream: stream && { ...stream, duration: stream.active ? clock.duration() : 0 }, // null : durée inconnue
      bitrate: { now: stream ? stream.kbps : 0, max: Math.round(session.max), avg: session.count ? Math.round(session.sum / session.count) : 0 },
      every: POLL_EVERY, history, alerts: health.alerts(),
    };
  }

  // Réglages modifiés depuis l'accueil : { enabled, port, password } (password absent = inchangé).
  function update(partial) {
    const next = { ...settings };
    if ("enabled" in partial) next.enabled = !!partial.enabled;
    if ("allowControl" in partial) next.allowControl = partial.allowControl === true;
    if ("port" in partial) {
      const port = Number(partial.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Port invalide (1 à 65535)");
      next.port = port;
    }
    if ("password" in partial) {
      if (typeof partial.password !== "string" || partial.password.length > 200) throw new Error("Mot de passe invalide");
      next.password = partial.password;
    }
    const reconnectNeeded = next.enabled !== settings.enabled || next.port !== settings.port || next.password !== settings.password;
    if (next.allowControl !== settings.allowControl) log("OBS : pilotage par les outils " + (next.allowControl ? "autorisé." : "désactivé."));
    settings = next;
    writeJson(file, settings);
    if (!reconnectNeeded) return snapshot();
    retryDelay = 5000;
    setState(settings.enabled ? "connecting" : "off");
    connect();
    return snapshot();
  }

  // Nouvel essai immédiat (bouton « Réessayer »).
  function reconnect() {
    retryDelay = 5000;
    if (settings.enabled && state !== "connected") setState("connecting");
    connect();
    return snapshot();
  }

  // --- Pilotage par les plugins (permission « obs » : "scene", "source", "audio") --------------

  const name = (v, what) => {
    const t = typeof v === "string" ? v.trim() : "";
    if (!t || t.length > 200) throw new Error(what + " manquant ou invalide");
    return t;
  };
  const currentScene = async () => (await request("GetCurrentProgramScene")).currentProgramSceneName;

  // État visible par tout plugin qui a une permission « obs ».
  function status() {
    return {
      connected: state === "connected",
      control: settings.allowControl,
      scene,
      streaming: !!(stream && stream.active),
      recording: !!(record && record.active),
    };
  }

  // kind = permission utilisée ("scene" | "source" | "audio"), op = "list" | "set".
  async function control(kind, op, args = {}) {
    if (state !== "connected") throw new Error("OBS n'est pas connecté");
    const write = op === "set";
    if (write && !settings.allowControl) {
      throw new Error("Le pilotage d'OBS n'est pas autorisé (accueil de Hark! → Connexion OBS → « Autoriser les outils à piloter OBS »)");
    }
    if (kind === "scene" && op === "list") {
      const r = await request("GetSceneList");
      return { current: r.currentProgramSceneName, scenes: (r.scenes || []).map((x) => x.sceneName).reverse() };
    }
    if (kind === "scene" && write) {
      const sceneName = name(args.scene, "Nom de scène");
      await request("SetCurrentProgramScene", { sceneName });
      sceneIs(sceneName);
      return { scene: sceneName };
    }
    if (kind === "source" && op === "list") {
      const sceneName = args.scene ? name(args.scene, "Nom de scène") : await currentScene();
      const r = await request("GetSceneItemList", { sceneName });
      return { scene: sceneName, sources: (r.sceneItems || []).map((i) => ({ name: i.sourceName, visible: !!i.sceneItemEnabled })).reverse() };
    }
    if (kind === "source" && write) {
      const sceneName = args.scene ? name(args.scene, "Nom de scène") : await currentScene();
      const sourceName = name(args.source, "Nom de source");
      const { sceneItemId } = await request("GetSceneItemId", { sceneName, sourceName });
      let visible = args.visible;
      if (visible === "toggle") visible = !(await request("GetSceneItemEnabled", { sceneName, sceneItemId })).sceneItemEnabled;
      await request("SetSceneItemEnabled", { sceneName, sceneItemId, sceneItemEnabled: visible === true });
      return { scene: sceneName, source: sourceName, visible: visible === true };
    }
    if (kind === "audio" && op === "list") {
      const r = await request("GetInputList");
      const inputs = await Promise.all((r.inputs || []).map(async (i) => {
        try { return { name: i.inputName, muted: !!(await request("GetInputMute", { inputName: i.inputName })).inputMuted }; } catch { return null; }
      }));
      return { inputs: inputs.filter(Boolean) };
    }
    if (kind === "audio" && write) {
      const inputName = name(args.input, "Nom de source audio");
      if (args.muted === "toggle") return { input: inputName, muted: !!(await request("ToggleInputMute", { inputName })).inputMuted };
      await request("SetInputMute", { inputName, inputMuted: args.muted === true });
      return { input: inputName, muted: args.muted === true };
    }
    throw new Error("Action OBS inconnue : " + kind + " " + op);
  }

  // --- Sources navigateur de Hark! (accueil et pages de réglages, à la demande de l'utilisateur) ------------
  // Pas soumis à « Autoriser les plugins à piloter OBS » : c'est l'utilisateur qui ajoute la source, depuis le cœur.

  // Scènes (dans l'ordre d'OBS) et sources navigateur avec leur adresse et les scènes où elles sont posées.
  async function browserSources() {
    if (state !== "connected") throw new Error("OBS n'est pas connecté");
    const list = await request("GetSceneList");
    const scenes = (list.scenes || []).map((x) => x.sceneName).reverse();
    const inputs = (await request("GetInputList", { inputKind: "browser_source" })).inputs || [];
    const sources = await Promise.all(inputs.map(async (i) => {
      try {
        const s = (await request("GetInputSettings", { inputName: i.inputName })).inputSettings || {};
        // OBS ne renvoie que ce qui diffère de ses valeurs d'origine : 800 × 600, rafraîchissement décoché.
        return { name: i.inputName, url: String(s.url || ""), local: !!s.is_local_file, width: Number(s.width) || 800, height: Number(s.height) || 600, refresh: s.restart_when_active === true, scenes: [] };
      } catch { return null; }
    }));
    const byName = new Map(sources.filter(Boolean).map((s) => [s.name, s]));
    // Scènes où chaque source est posée (directement, ou dans un groupe de la scène).
    await Promise.all(scenes.map(async (sceneName) => {
      try {
        const items = (await request("GetSceneItemList", { sceneName })).sceneItems || [];
        const names = items.map((i) => i.sourceName);
        for (const g of items.filter((i) => i.isGroup)) {
          try { names.push(...((await request("GetGroupSceneItemList", { sceneName: g.sourceName })).sceneItems || []).map((i) => i.sourceName)); } catch {}
        }
        for (const n of new Set(names)) byName.get(n)?.scenes.push(sceneName);
      } catch {}
    }));
    return { current: list.currentProgramSceneName || scene, scenes, sources: [...byName.values()] };
  }

  // Une source navigateur dont l'adresse passe le test est-elle à l'antenne ? null : OBS pas connecté, ou aucune source ainsi.
  async function pageOnAir(test) {
    if (state !== "connected") return null;
    const inputs = (await request("GetInputList", { inputKind: "browser_source" })).inputs || [];
    const found = await Promise.all(inputs.map(async ({ inputName }) => {
      try {
        const s = (await request("GetInputSettings", { inputName })).inputSettings || {};
        if (s.is_local_file || !test(String(s.url || ""))) return null;
        return (await request("GetSourceActive", { sourceName: inputName })).videoActive === true;
      } catch { return null; }
    }));
    return found.includes(true) ? true : found.includes(false) ? false : null;
  }

  // Pose une source navigateur dans une scène. Une source qui affiche déjà la même page est réutilisée (un seul
  // navigateur dans OBS, réglages partagés) ; sinon elle est créée avec la bonne taille et un nom libre.
  // sameAs(adresse) : reconnaît aussi les autres adresses de la même page (anciens liens courts…).
  async function addBrowserSource({ scene: sceneName, name: wanted, url, width, height, sameAs = null, refresh = true }) {
    const { scenes, sources } = await browserSources();
    sceneName = name(sceneName, "Nom de scène");
    if (!scenes.includes(sceneName)) throw new Error("Scène introuvable dans OBS : " + sceneName);
    const matches = sources.filter((s) => s.url === url || (sameAs && sameAs(s.url)));
    // De préférence une source déjà dans cette scène, sinon celle à l'adresse exacte, sinon la première.
    const same = matches.find((s) => s.scenes.includes(sceneName)) || matches.find((s) => s.url === url) || matches[0];
    if (same) {
      if (same.scenes.includes(sceneName)) return { scene: sceneName, source: same.name, created: false, already: true };
      await request("CreateSceneItem", { sceneName, sourceName: same.name, sceneItemEnabled: true });
      return { scene: sceneName, source: same.name, created: false };
    }
    const taken = new Set((((await request("GetInputList")).inputs) || []).map((i) => i.inputName).concat(scenes));
    const base = name(wanted, "Nom de source").slice(0, 150);
    let inputName = base;
    for (let n = 2; taken.has(inputName); n++) inputName = `${base} (${n})`;
    await request("CreateInput", {
      sceneName,
      inputName,
      inputKind: "browser_source",
      // « Rafraîchir le navigateur quand la scène devient active » : chaque passage à l'antenne recharge la page
      // (générique de fin qui repart du début, overlay remis d'aplomb). Pas pour la scène automatique de Hark!, qui
      // reste chargée d'une scène à l'autre et change elle-même de mise en page (routes/scenes.js).
      inputSettings: { url, width: Math.round(width) || 800, height: Math.round(height) || 600, restart_when_active: refresh },
      sceneItemEnabled: true,
    });
    return { scene: sceneName, source: inputName, created: true };
  }

  // --- Cadre vertical (plugin Aitum Vertical, ou un autre « canvas » d'OBS plus haut que large) ---------------
  // obs-websocket 5.7 et plus. Scènes et sources y sont désignées par leur uuid : par leur nom, OBS ne cherche une source que
  // parmi les scènes de ce cadre. null : pas de cadre vertical (ou OBS trop ancien pour le dire).
  async function verticalCanvas(url) {
    if (state !== "connected") throw new Error("OBS n'est pas connecté");
    let list;
    try { list = (await request("GetCanvasList")).canvases || []; } catch { return null; }
    const size = (c) => ({ width: Number(c.canvasVideoSettings?.baseWidth) || 0, height: Number(c.canvasVideoSettings?.baseHeight) || 0 });
    const tall = list.filter((c) => c.canvasUuid && !c.canvasFlags?.MAIN && size(c).height > size(c).width);
    const c = tall.find((x) => x.canvasName === "Aitum Vertical") || tall[0];
    if (!c) return null;
    const found = (await request("GetSceneList", { canvasUuid: c.canvasUuid })).scenes || [];
    const inputs = (await request("GetInputList", { inputKind: "browser_source" })).inputs || [];
    let source = null;
    for (const i of inputs) {
      try {
        const s = (await request("GetInputSettings", { inputName: i.inputName })).inputSettings || {};
        if (!s.is_local_file && s.url === url) { source = { name: i.inputName, uuid: i.inputUuid }; break; }
      } catch {}
    }
    const scenes = await Promise.all(found.map(async (x) => {
      let items = [];
      try { items = (await request("GetSceneItemList", { sceneUuid: x.sceneUuid })).sceneItems || []; } catch {}
      return { name: x.sceneName, uuid: x.sceneUuid, has: !!source && items.some((i) => i.sourceUuid === source.uuid) };
    }));
    return { name: c.canvasName, ...size(c), scenes, source };
  }

  // Pose la source dans ces scènes du cadre vertical, à sa taille : une seule source, partagée entre elles.
  async function addToVertical({ scenes: wanted, name: label, url }) {
    const canvas = await verticalCanvas(url);
    if (!canvas) throw new Error("Aucun cadre vertical trouvé dans OBS.");
    const targets = canvas.scenes.filter((s) => wanted.includes(s.name));
    if (!targets.length) throw new Error("Choisis au moins une scène de « " + canvas.name + " ».");
    let { source } = canvas;
    const added = [];
    for (const t of targets.filter((s) => !s.has)) {
      if (source) await request("CreateSceneItem", { sceneUuid: t.uuid, sourceUuid: source.uuid, sceneItemEnabled: true });
      else {
        const taken = new Set((((await request("GetInputList")).inputs) || []).map((i) => i.inputName));
        let inputName = label;
        for (let n = 2; taken.has(inputName); n++) inputName = `${label} (${n})`;
        const r = await request("CreateInput", { sceneUuid: t.uuid, inputName, inputKind: "browser_source",
          inputSettings: { url, width: canvas.width, height: canvas.height, restart_when_active: false }, sceneItemEnabled: true });
        source = { name: inputName, uuid: r.inputUuid };
      }
      added.push(t.name);
    }
    return { canvas: canvas.name, source: source.name, added };
  }

  // Coche « Rafraîchir le navigateur quand la scène devient active » ; ses autres réglages ne changent pas (overlay).
  const refreshOnShow = (inputName) => request("SetInputSettings", { inputName: name(inputName, "Nom de source"), inputSettings: { restart_when_active: true }, overlay: true });

  // Actualise (sans cache) les sources navigateur dont l'adresse passe le test : comme le bouton
  // « Actualiser le cache de la page actuelle » de leurs propriétés. Renvoie le nombre de sources actualisées.
  async function refreshBrowserSources(test) {
    if (state !== "connected") throw new Error("OBS n'est pas connecté");
    const inputs = (await request("GetInputList", { inputKind: "browser_source" })).inputs || [];
    let n = 0;
    for (const i of inputs) {
      try {
        const s = (await request("GetInputSettings", { inputName: i.inputName })).inputSettings || {};
        if (s.is_local_file || !test(String(s.url || ""))) continue;
        await request("PressInputPropertiesButton", { inputName: i.inputName, propertyName: "refreshnocache" });
        n++;
      } catch {}
    }
    return n;
  }

  function stop() {
    clearTimeout(retryTimer);
    clearInterval(pollTimer);
    if (ws) { try { ws.onclose = null; ws.close(); } catch {} ws = null; }
  }

  // Fond de l'aperçu de l'éditeur de la scène Hark! : image de toute la scène, ou d'une seule de ses sources (avec sa place
  // dans la scène : voir placeOf). Renvoie aussi les sources de la scène, la plus haute en premier.
  async function sceneImage(sceneName, sourceName = "") {
    sceneName = name(sceneName, "Nom de scène");
    const items = ((await request("GetSceneItemList", { sceneName })).sceneItems || []).reverse();
    // Les sources sans image (audio) ne sont pas proposées, sauf celle qui est demandée.
    const seen = items.filter((i) => !(i.sceneItemTransform && !(i.sceneItemTransform.sourceWidth > 0)) || i.sourceName === sourceName);
    const sources = [...new Map(seen.map((i) => [i.sourceName, { name: i.sourceName, visible: i.sceneItemEnabled !== false }])).values()];
    const item = sourceName && items.find((i) => i.sourceName === sourceName);
    const shot = async (req) => (await request("GetSourceScreenshot", req)).imageData;
    // Source retirée de la scène depuis : toute la scène (source vide dans la réponse).
    if (!item) return { image: await shot({ sourceName: sceneName, imageFormat: "jpg", imageWidth: 1920, imageCompressionQuality: 80 }), source: "", place: null, sources };
    const video = await request("GetVideoSettings");
    const place = placeOf(item.sceneItemTransform || {}, video.baseWidth || 1920, video.baseHeight || 1080);
    if (!place) return { image: null, source: item.sourceName, place: null, sources };
    // PNG : la transparence de la source est gardée.
    const image = await shot({ sourceName: item.sourceName, imageFormat: "png", imageWidth: Math.max(8, Math.min(1920, Math.round(item.sceneItemTransform.sourceWidth))) });
    return { image, source: item.sourceName, place, sources };
  }

  return { connect, snapshot, update, reconnect, stop, status, control, browserSources, pageOnAir, addBrowserSource, verticalCanvas, addToVertical, refreshOnShow, refreshBrowserSources, sceneImage };
}

// Place d'une source dans une scène d'OBS de W×H, en fractions de la scène : { x, y, w, h, rotation, ox, oy (centre de la
// rotation, en fractions du cadre), flipX, flipY, crop: { left, top, w, h } (en fractions de l'image) }. null si elle n'a pas de taille.
function placeOf(t, W, H) {
  const n = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const sw = n(t.sourceWidth), sh = n(t.sourceHeight);
  const cw = sw - n(t.cropLeft) - n(t.cropRight), ch = sh - n(t.cropTop) - n(t.cropBottom);
  if (!(sw > 0 && sh > 0 && cw > 0 && ch > 0)) return null;
  // Alignement d'OBS : 1 gauche, 2 droite, 4 haut, 8 bas, sinon centré.
  const anchor = (a) => [a & 1 ? 0 : a & 2 ? 1 : 0.5, a & 4 ? 0 : a & 8 ? 1 : 0.5];
  const flipX = n(t.scaleX, 1) < 0, flipY = n(t.scaleY, 1) < 0;
  let [ax, ay] = anchor(n(t.alignment, 5));
  const px = n(t.positionX), py = n(t.positionY);
  let x, y, w, h;
  const type = String(t.boundsType || "OBS_BOUNDS_NONE").replace("OBS_BOUNDS_", "");
  if (type === "NONE") {
    w = cw * Math.abs(n(t.scaleX, 1)); h = ch * Math.abs(n(t.scaleY, 1));
    if (flipX) ax = 1 - ax;
    if (flipY) ay = 1 - ay;
    x = px - ax * w; y = py - ay * h;
  } else {
    const bw = n(t.boundsWidth), bh = n(t.boundsHeight);
    const kx = bw / cw, ky = bh / ch;
    const k = { SCALE_OUTER: Math.max(kx, ky), SCALE_TO_WIDTH: kx, SCALE_TO_HEIGHT: ky, MAX_ONLY: Math.min(1, kx, ky) }[type] ?? Math.min(kx, ky);
    w = type === "STRETCH" ? bw : cw * k; h = type === "STRETCH" ? bh : ch * k;
    const [bx, by] = anchor(n(t.boundsAlignment));
    x = px - ax * bw + bx * (bw - w); y = py - ay * bh + by * (bh - h);
  }
  if (!(w > 0 && h > 0)) return null;
  return { x: x / W, y: y / H, w: w / W, h: h / H, rotation: n(t.rotation), ox: (px - x) / w, oy: (py - y) / h, flipX, flipY,
    crop: { left: n(t.cropLeft) / sw, top: n(t.cropTop) / sh, w: cw / sw, h: ch / sh } };
}

module.exports = { createObsClient, placeOf };
