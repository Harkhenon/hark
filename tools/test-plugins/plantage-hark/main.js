// Plugin de test : fait planter le cœur de Hark! pour essayer la relance automatique (script OBS, Lancer Hark.bat,
// lancer-hark.sh). Le cœur refuse tant que le fichier « autoriser-test-plantage » n'existe pas dans le dossier de données.
module.exports = {
  start(hark) {
    hark.http.post("/planter", async () => {
      try { await hark._testCrashHark(); return { json: { ok: true } }; }
      catch (err) { return { status: 403, text: err.message }; }
    });
  },
};
