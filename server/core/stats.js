// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tableau de bord : consommation (cœur et plugins) et activité, relevées toutes les 5 s.
// Rien n'est enregistré sur le disque : les compteurs repartent de zéro à chaque démarrage.

const os = require("os");

const EVERY = 5000;
const HISTORY = 60; // 5 minutes de relevés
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
  const eventStats = { total: 0, byType: {}, recent: [] }; // recent : horodatages de la dernière minute

  function countEvent(type) {
    eventStats.total++;
    eventStats.byType[type] = (eventStats.byType[type] || 0) + 1;
    eventStats.recent.push(Date.now());
    if (eventStats.recent.length > 5000) eventStats.recent.shift();
  }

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
    while (eventStats.recent.length && now - eventStats.recent[0] > 60000) eventStats.recent.shift();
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

  return { countEvent, state };
}

module.exports = { createStats };
