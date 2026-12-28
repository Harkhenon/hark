// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Processus d'un plugin : lancement isolé (core/plugin-host.js), relance après un plantage, arrêt, et messages reçus.

const path = require("path");
const { fork, spawn } = require("child_process");
const { limiter } = require("./log");

const HOST_FILE = path.join(__dirname, "plugin-host.js");
// package.json de Hark! (« type: commonjs ») : Deno le lit pour charger les plugins en CommonJS.
const PACKAGE_FILE = path.join(__dirname, "..", "..", "package.json");
// Moteur des messages, chargé par plugin-host.js (hark.template).
const TEMPLATE_FILE = path.join(__dirname, "..", "assets", "core", "template.js");
const CPU_COUNT = Math.max(1, require("os").cpus().length);
// Le programme Deno n'est chargé qu'une fois en mémoire pour tous les plugins, mais le système le compte dans chacun :
// on le retire (il reste compté avec le cœur). Estimation, mesurée sous Windows avec un Deno vide : 48 Mo annoncés,
// dont 13 à lui seul.
const SHARED_MEMORY = 35 * 1048576;

// rpc(p, action, args) : demande d'un plugin ; pages : pages ouvertes des plugins ; getBroadcaster() : compte Twitch ;
// isWanted(p) : outil toujours installé et activé (relance après un plantage).
function createProcesses({ dataDirOf, log, rpc, pages, getBroadcaster, getExcluded = () => [], isWanted, onPluginsChanged, dependenciesOf }) {
  // Lance l'hôte d'un plugin dans un processus Deno séparé, avec le strict nécessaire :
  // lecture de son dossier et de son dossier de données, écriture dans ses données, rien d'autre.
  // Aucun réseau (sauf les hôtes déclarés en HTTPS), aucun programme, aucune variable d'environnement,
  // aucun module téléchargé (distant ou npm), et jamais de question posée (--no-prompt).
  // Deno est obligatoire : les permissions de Node ne savent pas couper le réseau (un plugin pourrait
  // joindre l'API de Hark! en imitant l'accueil, ou envoyer des données n'importe où). Seule exception :
  // les tests automatiques (HARK_TEST_NODE_PLUGINS=1, voir tools/test-lib.js), qui tournent sous Node.
  function launchHost(p, id) {
    const dataDir = dataDirOf(id);
    if (typeof Deno === "undefined") {
      if (process.env.HARK_TEST_NODE_PLUGINS !== "1") {
        throw new Error("les outils ont besoin de Deno (fourni dans le dossier runtime/ de Hark!) : lance Hark! avec start.bat ou start.sh.");
      }
      return fork(HOST_FILE, [], {
        cwd: dataDir,
        env: { SystemRoot: process.env.SystemRoot || "", HARK_PLUGIN: id },
        stdio: ["ignore", "pipe", "pipe", "ipc"],
        serialization: "json",
        execArgv: ["--permission", ...[HOST_FILE, TEMPLATE_FILE, p.dir, dataDir].map((f) => "--allow-fs-read=" + f), "--allow-fs-write=" + dataDir, "--max-old-space-size=256"],
      });
    }
    const env = { SystemRoot: process.env.SystemRoot || "", HARK_PLUGIN: id, NO_COLOR: "1", DENO_NO_UPDATE_CHECK: "1" };
    if (process.env.DENO_DIR) env.DENO_DIR = process.env.DENO_DIR;
    const options = { cwd: path.dirname(HOST_FILE), env, stdio: ["ignore", "pipe", "pipe", "ipc"], serialization: "json" };
    // Lancé depuis server/core, où le plugin ne peut rien écrire : il ne peut pas y glisser
    // de fichier de configuration Deno (deno.json) pour changer la façon dont il est chargé.
    return spawn(Deno.execPath(), [
      "run",
      "--no-prompt",
      "--no-remote",
      // Rien n'est téléchargé (paquets npm compris) : « --no-npm » désactiverait aussi le CommonJS.
      "--cached-only",
      "--allow-read=" + [HOST_FILE, PACKAGE_FILE, TEMPLATE_FILE, p.dir, dataDir].join(","),
      "--allow-write=" + dataDir,
      // Réseau : seulement les sites déclarés dans plugin.json, et seulement le port HTTPS. Même un
      // domaine qui pointerait vers cet ordinateur ne peut donc pas joindre le serveur de Hark!.
      ...(p.manifest.permissions.network ? ["--allow-net=" + p.manifest.permissions.network.map((h) => h + ":443").join(",")] : []),
      "--v8-flags=--max-old-space-size=256",
      HOST_FILE,
    ], options);
  }

  function start(p) {
    const { id } = p;
    if (p.child || p.status === "invalid") return;
    p.error = null;
    if (!p.manifest.main) { // plugin sans code : seulement des pages
      p.status = "active";
      return;
    }
    p.status = "starting";
    let child;
    try {
      child = launchHost(p, id);
    } catch (err) {
      // Deno absent ou erreur de lancement : le plugin échoue proprement sans faire planter le cœur.
      p.status = "error";
      p.error = err.message;
      log(`[${id}]`, "démarrage impossible :", err.message);
      onPluginsChanged();
      return;
    }
    p.child = child;
    p.stopping = false;
    const prefix = `[${id}]`;
    // Un plugin bavard ne remplit pas le journal : 120 lignes par minute au plus (console, erreurs et hark.log).
    p.logAllowed ??= limiter({ onDropped: (n) => log(prefix, `${n} ligne(s) de plus ignorée(s) en une minute (outil trop bavard).`) });
    p.log = (...a) => { if (p.logAllowed()) log(prefix, ...a); };
    const pipeLog = (stream) => stream.on("data", (d) => String(d).split(/\r?\n/).filter(Boolean).forEach((l) => p.log(l.slice(0, 2000))));
    pipeLog(child.stdout);
    pipeLog(child.stderr);

    // Le code d'un plugin peut envoyer n'importe quel message : une erreur ici ne doit jamais toucher le cœur.
    child.on("message", (msg) => onChildMessage(p, child, msg).catch((err) => log(prefix, "message refusé :", err.message)));
    // Sans écouteur, une erreur du processus d'un plugin arrête tout Hark!. Deno en émet une quand le plugin s'arrête
    // pendant que le canal de messages se ferme des deux côtés à la fois (ERR_IPC_DISCONNECTED) : sans gravité.
    child.on("error", (err) => {
      if (err?.code !== "ERR_IPC_DISCONNECTED") log(prefix, "erreur du processus :", err?.message || String(err));
    });
    child.on("exit", (code) => {
      if (p.child !== child) return;
      forget(p);
      if (p.stopping) return;
      // Plantage : relance, sauf s'il plante en boucle.
      const now = Date.now();
      p.crashes = p.crashes.filter((t) => now - t < 60000).concat(now);
      if (p.crashes.length >= 3) {
        p.status = "error";
        p.error = "L'outil a planté plusieurs fois : il est arrêté. Réactive-le après correction.";
        log(prefix, "arrêté après plusieurs plantages.");
        onPluginsChanged();
        return;
      }
      p.status = "starting";
      log(prefix, `s'est arrêté (code ${code}), relance dans 2 s.`);
      setTimeout(() => {
        if (!p.child && p.status === "starting" && isWanted(p)) start(p);
      }, 2000);
    });
    child.send({
      type: "init",
      ctx: { id, dir: p.dir, dataDir: dataDirOf(id), manifest: p.manifest, settings: p.settings, broadcaster: getBroadcaster(), excluded: getExcluded(), dependencies: dependenciesOf(p) },
    });
  }

  // Plus de processus : mesures et cartes effacées, pages qui attendaient une réponse prévenues.
  function forget(p) {
    p.child = null;
    p.memory = 0; p.cpu = 0; p.cpuAt = 0;
    p.home = [];
    p.chatCommands = [];
    pages.failPending(p, "L'outil s'est arrêté");
  }

  // Le processus a 3 s pour s'arrêter proprement ; ses pages sont fermées tout de suite.
  function stop(p) {
    if (p.child) {
      p.stopping = true;
      const child = p.child;
      try { child.send({ type: "stop" }); } catch {}
      setTimeout(() => { try { child.kill(); } catch {} }, 3000).unref();
    }
    forget(p);
    pages.close(p.id);
  }

  async function onChildMessage(p, child, msg) {
    if (!msg || typeof msg !== "object" || p.child !== child) return;
    switch (msg.type) {
      case "ready":
        p.status = "active"; // les plantages de la dernière minute restent comptés
        log(`Outil ${p.manifest.name} démarré.`);
        onPluginsChanged();
        break;
      case "log":
        p.log(String(msg.text).slice(0, 2000));
        break;
      case "stats": {
        // Part du processeur : temps de calcul depuis le dernier relevé, rapporté au temps écoulé et aux cœurs.
        const now = Date.now(), cpu = Number(msg.cpu) || 0;
        if (p.cpuAt && cpu >= p.cpuTime && now > p.cpuAt) {
          p.cpu = Math.min(100, (cpu - p.cpuTime) / ((now - p.cpuAt) * 10) / CPU_COUNT);
        }
        p.cpuTime = cpu;
        p.cpuAt = now;
        // Au moins la mémoire de son code : Windows peut retirer de la mémoire vive une partie du programme partagé.
        p.memory = Math.max((Number(msg.rss) || 0) - SHARED_MEMORY, Number(msg.heap) || 0);
        break;
      }
      case "home": {
        const t = (v, n) => (v == null ? "" : String(v).slice(0, n));
        p.home = (Array.isArray(msg.cards) ? msg.cards : []).slice(0, 4).map((c) => ({
          icon: t(c && c.icon, 8), label: t(c && c.label, 40), value: t(c && c.value, 60),
          sub: t(c && c.sub, 80), tag: t(c && c.tag, 20), highlight: !!(c && c.highlight),
          bars: (c && Array.isArray(c.bars) ? c.bars : []).slice(0, 6)
            .map((b) => ({ label: t(b && b.label, 40), value: Math.max(0, Math.min(100, Math.round(Number(b && b.value) || 0))) })),
          // Boutons (4 au plus) : un clic sur l'accueil prévient le plugin (hark.on("home:action", fn)).
          buttons: (c && Array.isArray(c.buttons) ? c.buttons : []).slice(0, 4)
            .map((b) => ({ label: t(b && b.label, 12), title: t(b && b.title, 80), action: t(b && b.action, 60) })).filter((b) => b.label && b.action),
        }));
        break;
      }
      case "commands": {
        // Commandes du chat publiées par le plugin (hark.chat.commands) : affichées par les autres, jamais exécutées.
        const t = (v, n) => (v == null ? "" : String(v).trim().slice(0, n));
        const seen = new Set();
        p.chatCommands = (Array.isArray(msg.list) ? msg.list : []).slice(0, 50).map((c) => {
          const name = t(c && c.name, 40).toLowerCase().split(/\s+/)[0];
          return { name: !name || name.startsWith("!") ? name : "!" + name, description: t(c && c.description, 120),
            permission: ["everyone", "subscriber", "vip", "moderator", "broadcaster"].includes(c && c.permission) ? c.permission : "everyone" };
        }).filter((c) => c.name.length > 1 && !seen.has(c.name) && seen.add(c.name));
        onPluginsChanged();
        break;
      }
      case "broadcast":
        pages.broadcast(p.id, String(msg.event).slice(0, 60), msg.data);
        break;
      case "http-res":
        pages.answer(p, msg);
        break;
      case "rpc": {
        let result, error, status;
        try {
          result = await rpc(p, msg.action, msg.args || {});
        } catch (err) {
          error = err.message;
          if (Number.isInteger(err.status)) status = err.status; // réponse de Twitch (403 : pas le droit, etc.)
        }
        if (p.child === child) child.send({ type: "rpc-res", id: msg.id, result, error, ...(status ? { status } : {}) });
        break;
      }
    }
  }

  return { start, stop };
}

module.exports = { createProcesses };
