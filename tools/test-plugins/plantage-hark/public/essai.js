document.getElementById("go").addEventListener("click", async () => {
  const s = document.getElementById("status");
  try { await Hark.api("planter", {}); s.textContent = "Plantage demandé : Hark! va s'arrêter puis redémarrer."; }
  catch (err) { s.textContent = String(err.message || err); }
});
