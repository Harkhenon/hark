// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Migration des données d'avant les plugins : les réglages et données des modules devenus des
// plugins (settings.json, data.json, commands.json, media/) sont déplacés dans le dossier de
// données de chaque plugin (plugins/<id>/). Chaque étape ne tourne qu'une fois (liste dans
// migrations.json) et les fichiers d'origine sont d'abord sauvegardés dans « sauvegarde-avant-plugins ».

const fs = require("fs");
const path = require("path");

const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
};
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2));

// Chaque étape : l'id du plugin, les fichiers à sauvegarder, et ce qu'il faut déplacer.
const STEPS = [
  {
    id: "dernier-follow-sub",
    dir: "badges-twitch", // plugin renommé depuis
    backup: ["data.json", "settings.json"],
    run({ dataDir, pluginDir, settings }) {
      const moved = [];
      const oldData = path.join(dataDir, "data.json");
      if (fs.existsSync(oldData)) {
        if (!fs.existsSync(path.join(pluginDir, "data.json"))) fs.copyFileSync(oldData, path.join(pluginDir, "data.json"));
        fs.rmSync(oldData);
        moved.push("dernier follower / sub");
      }
      if (settings && settings.overlay) {
        const target = path.join(pluginDir, "settings.json");
        if (!fs.existsSync(target)) writeJson(target, settings.overlay);
        delete settings.overlay;
        moved.push("réglages de l'overlay");
      }
      return moved;
    },
  },
  {
    id: "chat",
    backup: ["settings.json"],
    run({ pluginDir, settings }) {
      if (!settings || !settings.chat) return [];
      const target = path.join(pluginDir, "settings.json");
      if (!fs.existsSync(target)) writeJson(target, settings.chat);
      delete settings.chat;
      return ["réglages du chat"];
    },
  },
  {
    id: "alertes",
    backup: ["settings.json"],
    run({ dataDir, pluginDir, settings }) {
      const moved = [];
      // Images et sons : déplacés (pas copiés) dans le dossier media/ du plugin.
      const oldMedia = path.join(dataDir, "media");
      if (fs.existsSync(oldMedia)) {
        const newMedia = path.join(pluginDir, "media");
        fs.mkdirSync(newMedia, { recursive: true });
        let n = 0;
        for (const name of fs.readdirSync(oldMedia)) {
          const src = path.join(oldMedia, name);
          const dst = path.join(newMedia, name);
          if (!fs.statSync(src).isFile()) continue;
          if (!fs.existsSync(dst)) {
            try { fs.renameSync(src, dst); } catch { fs.copyFileSync(src, dst); fs.rmSync(src); }
          } else fs.rmSync(src);
          n++;
        }
        if (!fs.readdirSync(oldMedia).length) fs.rmdirSync(oldMedia);
        if (n) moved.push(`${n} image(s) et son(s)`);
      }
      if (settings && settings.alerts) {
        // Adresses des fichiers : /media/x (ou http://localhost:port/media/x) -> /plugins/alertes/media/x
        const alerts = {};
        for (const [k, v] of Object.entries(settings.alerts)) {
          alerts[k] = typeof v === "string" ? v.replace(/^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?)?\/media\//, "/plugins/alertes/media/") : v;
        }
        const target = path.join(pluginDir, "settings.json");
        if (!fs.existsSync(target)) writeJson(target, alerts);
        delete settings.alerts;
        moved.push("réglages des alertes");
      }
      return moved;
    },
  },
  {
    id: "commandes",
    backup: ["commands.json"],
    run({ dataDir, pluginDir }) {
      const old = path.join(dataDir, "commands.json");
      if (!fs.existsSync(old)) return [];
      if (!fs.existsSync(path.join(pluginDir, "commands.json"))) fs.copyFileSync(old, path.join(pluginDir, "commands.json"));
      fs.rmSync(old);
      return ["commandes et messages auto"];
    },
  },
];

function migrate(dataDir, log) {
  const stateFile = path.join(dataDir, "migrations.json");
  const state = readJson(stateFile, { done: [] });
  const todo = STEPS.filter((s) => !state.done.includes(s.id));
  if (!todo.length) return;

  const settingsFile = path.join(dataDir, "settings.json");
  const settings = readJson(settingsFile, null);
  const backupDir = path.join(dataDir, "sauvegarde-avant-plugins");
  let settingsChanged = false;

  for (const step of todo) {
    try {
      // Sauvegarde (jamais écrasée : on garde toujours la version la plus ancienne).
      for (const name of step.backup) {
        const src = path.join(dataDir, name);
        const dst = path.join(backupDir, name);
        if (fs.existsSync(src) && !fs.existsSync(dst)) {
          fs.mkdirSync(backupDir, { recursive: true });
          fs.copyFileSync(src, dst);
        }
      }
      const pluginDir = path.join(dataDir, "plugins", step.dir || step.id);
      fs.mkdirSync(pluginDir, { recursive: true });
      const before = JSON.stringify(settings);
      const moved = step.run({ dataDir, pluginDir, settings });
      if (JSON.stringify(settings) !== before) settingsChanged = true;
      if (moved.length) log(`Migration vers le plugin ${step.id} : ${moved.join(", ")}.`);
      state.done.push(step.id);
    } catch (err) {
      log(`Migration vers le plugin ${step.id} en échec (réessai au prochain lancement) :`, err.message);
    }
  }
  // Tous les réglages sont partis dans les plugins : l'ancien settings.json n'a plus rien à garder
  // (sa copie d'origine reste dans « sauvegarde-avant-plugins »).
  if (settingsChanged && settings && !Object.keys(settings).length) fs.rmSync(settingsFile, { force: true });
  else if (settingsChanged) writeJson(settingsFile, settings);
  writeJson(stateFile, state);
}

module.exports = { migrate };
