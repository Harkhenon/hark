// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tableau de bord : consommation (cœur et plugins) et activité, relevées toutes les 5 s.
// Rien n'est enregistré sur le disque : les compteurs repartent de zéro à chaque démarrage.

const os = require("os");

const EVERY = 5000;
const HISTORY = 60; // 5 minutes de relevés
const LATEST = 12; // derniers événements gardés pour l'accueil (hors chat)
const CHAT = "channel.chat.message";
const CPU_COUNT = Math.max(1, os.cpus().length);
const round1 = (n) => Math.round(n * 10) / 10;

const cpuTotals = () => os.cpus().reduce((a, c) => {
  const t = c.times;
  a.idle += t.idle;
  a.all += t.user + t.nice + t.sys + t.idle + t.irq;
  return a;
}, { idle: 0, all: 0 });

// pluginStats() : consommation de chaque plugin ({ cpu, memory… }).
function createStats({ pluginStats }) {
  const eventStats = { total: 0, byType: {}, recent: [], chat: [], latest: [] }; // recent, chat : horodatages de la dernière minute

  function countEvent(type, e) {
    eventStats.total++;
    eventStats.byType[type] = (eventStats.byType[type] || 0) + 1;
    for (const list of type === CHAT ? [eventStats.recent, eventStats.chat] : [eventStats.recent]) {
      list.push(Date.now());
      if (list.length > 5000) list.shift();
    }
    remember(type, e);
  }

  // « Derniers événements » de l'accueil : le plus récent d'abord, réduit à ce qui s'affiche. Les tests y sont marqués.
  // Pas les raids lancés par la chaîne elle-même.
  function remember(type, e) {
    if (type === CHAT || type === "channel.raid.out" || !e) return;
    eventStats.latest.unshift({
      type, at: Date.now(), test: !!e._test,
      name: e.is_anonymous ? "Anonyme" : e.user_name || e.from_broadcaster_user_name || "",
      amount: e.bits || e.viewers || e.total || e.cumulative_months || 0,
      gift: !!e.is_gift,
      reward: (e.reward && e.reward.title) || "",
    });
    eventStats.latest.length = Math.min(LATEST, eventStats.latest.length);
  }
  const lastMinute = (list) => { while (list.length && Date.now() - list[0] > 60000) list.shift(); return list.length; };

  const sampler = { at: Date.now(), cpus: cpuTotals(), core: process.cpuUsage(), last: null, history: [] };

  function takeSample() {
    const now = Date.now();
    const cpus = cpuTotals();
    const core = process.cpuUsage();
    const all = cpus.all - sampler.cpus.all;
    const system = all > 0 ? Math.max(0, Math.min(100, 100 * (1 - (cpus.idle - sampler.cpus.idle) / all))) : 0;
    const coreCpu = Math.min(100, ((core.user - sampler.core.user) + (core.system - sampler.core.system)) / ((now - sampler.at) * 10) / CPU_COUNT);
    Object.assign(sampler, { at: now, cpus, core });
    const plugins = pluginStats();
    const pluginsCpu = plugins.reduce((n, p) => n + p.cpu, 0);
    const pluginsMem = plugins.reduce((n, p) => n + p.memory, 0);
    lastMinute(eventStats.recent);
    sampler.last = {
      time: now,
      uptime: Math.round(process.uptime()),
      cpu: { system: round1(system), hark: round1(Math.min(system || 100, coreCpu + pluginsCpu)), core: round1(coreCpu), cores: CPU_COUNT, model: String((os.cpus()[0] || {}).model || "").replace(/\0/g, "").trim() },
      memory: { total: os.totalmem(), free: os.freemem(), core: process.memoryUsage().rss, plugins: pluginsMem },
      plugins: plugins.map((p) => ({ ...p, cpu: round1(p.cpu) })),
      events: { total: eventStats.total, perMinute: eventStats.recent.length, byType: { ...eventStats.byType } },
    };
    sampler.history.push({ t: now, cpu: sampler.last.cpu.system, hark: sampler.last.cpu.hark, mem: sampler.last.memory.core + pluginsMem, events: eventStats.recent.length });
    if (sampler.history.length > HISTORY) sampler.history.shift();
  }
  setTimeout(takeSample, 1000).unref();
  setInterval(takeSample, EVERY).unref();

  function state() {
    if (!sampler.last) takeSample();
    return { ...sampler.last, every: EVERY, history: sampler.history };
  }

  // Avec des pseudos : pour l'accueil seulement (/api/channel), pas pour les pages des plugins.
  const live = () => ({ chatPerMinute: lastMinute(eventStats.chat), latest: eventStats.latest });

  return { countEvent, remember, state, live };
}

module.exports = { createStats };
