-- Hark! — Copyright (c) 2026 Harkhenon
-- Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

-- Script OBS Hark! : lance le serveur (server.js) à l'ouverture d'OBS, sans fenêtre,
-- et l'arrête à la fermeture d'OBS. Fonctionne sous Windows, macOS et Linux.
--
-- Installation : OBS > Outils > Scripts > "+" > choisir ce fichier.
-- Le fichier doit rester dans le même dossier que server.js.
--
-- Moteur JavaScript : le script utilise d'abord Deno fourni avec Hark! (dossier "runtime" à côté
-- du dossier de ce script), sinon un Node.js fourni ou installé sur l'ordinateur (ancien mode :
-- le cœur démarre, mais les plugins refusent de se lancer sans Deno).
-- Sous Deno, chaque plugin tourne sans réseau ni accès hors de ses dossiers.
-- Le serveur reçoit le numéro de processus d'OBS (HARK_PARENT_PID) et s'arrête tout seul
-- si OBS se ferme, même après un plantage.
--
-- Mise à jour en un clic : le serveur demande à être relancé (fichier "redemarrer") ; si la nouvelle version
-- s'arrête avant d'avoir été validée (fichier "maj-a-verifier"), le script remet l'ancienne version avec la copie
-- de rollback.js gardée dans ".version-precedente", puis relance le serveur.
-- Après une erreur fatale, le serveur pose le fichier "plantage" : le script le relance (voir core/crash.js).
-- Jeu capturé : le script demande aux sources de capture (jeu, fenêtre, écran) ce qu'elles montrent, et le note dans le
-- fichier "jeu-capture", lu par le serveur (voir core/game.js).

local obs = obslua
local ffi = require("ffi")
local bit = require("bit")

local IS_WINDOWS = ffi.os == "Windows"

-- ---------------------------------------------------------------------------
-- Outils communs
-- ---------------------------------------------------------------------------

-- Fichiers : sous Windows, io.open, os.remove et os.getenv ne comprennent pas les accents d'un chemin donné par OBS
-- (UTF-8). On passe alors par les fonctions « larges » (UTF-16) de Windows.
local file_exists, read_file, write_file, remove_file, get_env
local to_wide -- Windows seulement : texte UTF-8 (Lua, OBS) -> UTF-16

if IS_WINDOWS then
  ffi.cdef[[
  int MultiByteToWideChar(uint32_t cp, uint32_t flags, const char* s, int n, uint16_t* w, int wn);
  int WideCharToMultiByte(uint32_t cp, uint32_t flags, const uint16_t* w, int wn, char* s, int n, const char* def, int* used);
  uint32_t GetEnvironmentVariableW(const uint16_t* name, uint16_t* buf, uint32_t size);
  uint32_t GetFileAttributesW(const uint16_t* path);
  int DeleteFileW(const uint16_t* path);
  void* CreateFileW(const uint16_t* path, uint32_t access, uint32_t share, void* sec, uint32_t mode, uint32_t flags, void* tpl);
  int ReadFile(void* h, void* buf, uint32_t n, uint32_t* done, void* ov);
  int WriteFile(void* h, const void* buf, uint32_t n, uint32_t* done, void* ov);
  int CloseHandle(void* h);
  ]]
  local k32 = ffi.load("kernel32")
  local CP_UTF8 = 65001
  local NOT_FOUND, IS_DIRECTORY = 0xFFFFFFFF, 0x10
  local GENERIC_READ, GENERIC_WRITE, SHARE_ALL = 0x80000000, 0x40000000, 7
  local CREATE_ALWAYS, OPEN_EXISTING = 2, 3

  to_wide = function(s)
    local n = k32.MultiByteToWideChar(CP_UTF8, 0, s, -1, nil, 0)
    local buf = ffi.new("uint16_t[?]", n)
    k32.MultiByteToWideChar(CP_UTF8, 0, s, -1, buf, n)
    return buf
  end

  local function open_file(p, access, mode)
    local h = k32.CreateFileW(to_wide(p), access, SHARE_ALL, nil, mode, 0x80, nil)
    if ffi.cast("intptr_t", h) == -1 then return nil end
    return h
  end

  file_exists = function(p)
    local a = k32.GetFileAttributesW(to_wide(p))
    return a ~= NOT_FOUND and bit.band(a, IS_DIRECTORY) == 0
  end

  read_file = function(p)
    local h = open_file(p, GENERIC_READ, OPEN_EXISTING)
    if h == nil then return nil end
    local parts, buf, done = {}, ffi.new("char[4096]"), ffi.new("uint32_t[1]")
    while k32.ReadFile(h, buf, 4096, done, nil) ~= 0 and done[0] > 0 do parts[#parts + 1] = ffi.string(buf, done[0]) end
    k32.CloseHandle(h)
    return table.concat(parts)
  end

  write_file = function(p, text)
    local h = open_file(p, GENERIC_WRITE, CREATE_ALWAYS)
    if h == nil then return false end
    local done = ffi.new("uint32_t[1]")
    local ok = k32.WriteFile(h, text, #text, done, nil) ~= 0 and done[0] == #text
    k32.CloseHandle(h)
    return ok
  end

  remove_file = function(p) return k32.DeleteFileW(to_wide(p)) ~= 0 end

  get_env = function(name)
    local wide = to_wide(name)
    local size = k32.GetEnvironmentVariableW(wide, nil, 0)
    if size == 0 then return nil end
    local buf = ffi.new("uint16_t[?]", size)
    k32.GetEnvironmentVariableW(wide, buf, size)
    local n = k32.WideCharToMultiByte(CP_UTF8, 0, buf, -1, nil, 0, nil, nil)
    local out = ffi.new("char[?]", n)
    k32.WideCharToMultiByte(CP_UTF8, 0, buf, -1, out, n, nil, nil)
    return ffi.string(out)
  end
else
  file_exists = function(p)
    local f = io.open(p, "r")
    if f ~= nil then f:close() return true end
    return false
  end

  read_file = function(p)
    local f = io.open(p, "rb")
    if f == nil then return nil end
    local text = f:read("*a")
    f:close()
    return text
  end

  write_file = function(p, text)
    local f = io.open(p, "wb")
    if f == nil then return false end
    local ok = f:write(text)
    return (f:close() and ok) and true or false
  end

  remove_file = os.remove
  get_env = os.getenv
end

-- Dossier de ce script (sans séparateur final), au format du système.
local function script_dir()
  local dir = script_path():gsub("[/\\]$", "")
  if IS_WINDOWS then dir = dir:gsub("/", "\\") end
  return dir
end

local SEP = IS_WINDOWS and "\\" or "/"

-- Dossier parent (ex : ".../Hark/server" -> ".../Hark").
local function parent_dir(p)
  return p:match("^(.*)[/\\][^/\\]+$") or p
end

-- Port du serveur : config.json du dossier du script (installation à la main), puis celui
-- du dossier de données de Hark!, sinon 3000.
local function data_dir()
  if get_env("HARK_DATA") then return get_env("HARK_DATA") end
  if IS_WINDOWS then return (get_env("APPDATA") or "") .. "\\Hark" end
  local home = get_env("HOME") or ""
  if ffi.os == "OSX" then return home .. "/Library/Application Support/Hark" end
  return (get_env("XDG_CONFIG_HOME") or (home .. "/.config")) .. "/hark"
end

local function read_port(file)
  local content = read_file(file)
  if content == nil then return nil end
  return tonumber(content:match('"port"%s*:%s*(%d+)'))
end

local function server_port()
  return read_port(script_dir() .. SEP .. "config.json")
      or read_port(data_dir() .. SEP .. "config.json")
      or 3000
end

-- Moteur qui lance server.js : { exe, args, deno, system }. Deno fourni avec Hark! en priorité,
-- puis Node fourni, sinon « node » installé sur l'ordinateur.
local function runtime_dir()
  return parent_dir(script_dir()) .. SEP .. "runtime"
end

local function engine()
  local runtime = runtime_dir()
  local deno = runtime .. SEP .. (IS_WINDOWS and "deno.exe" or "deno")
  -- Le cœur a tous les droits (-A) ; les plugins, eux, sont lancés avec des droits restreints.
  if file_exists(deno) then return { exe = deno, args = "run --no-prompt --no-remote -A", deno = true } end
  local node = IS_WINDOWS and (runtime .. "\\node.exe") or (runtime .. "/bin/node")
  if file_exists(node) then return { exe = node, args = "" } end
  return { exe = "node", args = "", system = true }
end

-- Variables pour Deno : pas de recherche de mise à jour, cache rangé dans le dossier de Hark! (portable).
local function deno_env()
  return { DENO_NO_UPDATE_CHECK = "1", DENO_DIR = runtime_dir() .. SEP .. "deno-cache" }
end

-- ---------------------------------------------------------------------------
-- Windows : API Win32 (lancement sans fenêtre console, chemins avec accents)
-- ---------------------------------------------------------------------------

local start_server, stop_server, open_url, server_running, run_and_wait

if IS_WINDOWS then
  ffi.cdef[[
  typedef struct {
    uint32_t cb;
    void* lpReserved;
    void* lpDesktop;
    void* lpTitle;
    uint32_t dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
    uint16_t wShowWindow, cbReserved2;
    void* lpReserved2;
    void* hStdInput;
    void* hStdOutput;
    void* hStdError;
  } STARTUPINFOW;

  typedef struct {
    void* hProcess;
    void* hThread;
    uint32_t dwProcessId;
    uint32_t dwThreadId;
  } PROCESS_INFORMATION;

  int CreateProcessW(const uint16_t* app, uint16_t* cmd, void* pa, void* ta, int inherit,
                     uint32_t flags, void* env, const uint16_t* cwd,
                     STARTUPINFOW* si, PROCESS_INFORMATION* pi);
  int TerminateProcess(void* hProcess, uint32_t exitCode);
  uint32_t WaitForSingleObject(void* h, uint32_t ms);
  uint32_t GetLastError(void);
  uint32_t GetCurrentProcessId(void);
  int SetEnvironmentVariableW(const uint16_t* name, const uint16_t* value);
  void* ShellExecuteW(void* hwnd, const uint16_t* op, const uint16_t* file, const uint16_t* params,
                      const uint16_t* dir, int show);
  ]]

  local kernel32 = ffi.load("kernel32")
  local shell32 = ffi.load("shell32")
  local SW_SHOWNORMAL = 1
  local CREATE_NO_WINDOW = 0x08000000

  local process = nil -- PROCESS_INFORMATION du serveur lancé

  start_server = function()
    local dir = script_dir()
    local e = engine()
    local exe = e.system and e.exe or ('"' .. e.exe .. '"')
    local cmd = exe .. (e.args ~= "" and (" " .. e.args) or "") .. ' "' .. dir .. '\\server.js"'

    -- Le serveur hérite de ces variables : il surveille OBS et s'arrête avec lui ; il sait qu'on peut le relancer.
    kernel32.SetEnvironmentVariableW(to_wide("HARK_PARENT_PID"), to_wide(tostring(kernel32.GetCurrentProcessId())))
    kernel32.SetEnvironmentVariableW(to_wide("HARK_LAUNCHER"), to_wide("obs"))
    if e.deno then
      for k, v in pairs(deno_env()) do kernel32.SetEnvironmentVariableW(to_wide(k), to_wide(v)) end
    end

    local si = ffi.new("STARTUPINFOW")
    si.cb = ffi.sizeof(si)
    local pi = ffi.new("PROCESS_INFORMATION")

    local ok = kernel32.CreateProcessW(nil, to_wide(cmd), nil, nil, 0, CREATE_NO_WINDOW, nil, to_wide(dir), si, pi)
    if ok == 0 then
      obs.script_log(obs.LOG_WARNING, "Impossible de lancer " .. e.exe .. " (erreur " .. kernel32.GetLastError() .. "). Le dossier runtime de Hark! est-il complet ?")
      return
    end
    kernel32.CloseHandle(pi.hThread)
    process = pi
    obs.script_log(obs.LOG_INFO, "Serveur Hark! lancé (PID " .. pi.dwProcessId .. ").")
  end

  stop_server = function()
    if process ~= nil then
      kernel32.TerminateProcess(process.hProcess, 0)
      kernel32.CloseHandle(process.hProcess)
      process = nil
    end
  end

  local WAIT_TIMEOUT = 0x102
  server_running = function()
    if process == nil then return false end
    if kernel32.WaitForSingleObject(process.hProcess, 0) == WAIT_TIMEOUT then return true end
    kernel32.CloseHandle(process.hProcess)
    process = nil
    return false
  end

  -- Lance une commande sans fenêtre et attend sa fin (30 s au plus).
  run_and_wait = function(cmd, cwd)
    local si = ffi.new("STARTUPINFOW")
    si.cb = ffi.sizeof(si)
    local pi = ffi.new("PROCESS_INFORMATION")
    if kernel32.CreateProcessW(nil, to_wide(cmd), nil, nil, 0, CREATE_NO_WINDOW, nil, to_wide(cwd), si, pi) == 0 then return false end
    kernel32.CloseHandle(pi.hThread)
    kernel32.WaitForSingleObject(pi.hProcess, 30000)
    kernel32.CloseHandle(pi.hProcess)
    return true
  end

  open_url = function(url)
    shell32.ShellExecuteW(nil, to_wide("open"), to_wide(url), nil, nil, SW_SHOWNORMAL)
  end

-- ---------------------------------------------------------------------------
-- macOS / Linux : commandes du shell
-- ---------------------------------------------------------------------------

else
  ffi.cdef[[ int getpid(void); int kill(int pid, int sig); ]]

  local server_pid = nil

  -- Entoure un texte de guillemets simples pour le shell (gère les apostrophes du chemin).
  local function sh_quote(s)
    return "'" .. s:gsub("'", "'\\''") .. "'"
  end

  start_server = function()
    local dir = script_dir()
    local e = engine()
    local vars = "HARK_PARENT_PID=" .. ffi.C.getpid() .. " HARK_LAUNCHER=obs"
    if e.deno then
      for k, v in pairs(deno_env()) do vars = vars .. " " .. k .. "=" .. sh_quote(v) end
    end
    local exe = e.system and e.exe or sh_quote(e.exe)
    local cmd = "cd " .. sh_quote(dir) .. " && " .. vars ..
      " nohup " .. exe .. (e.args ~= "" and (" " .. e.args) or "") .. " server.js >/dev/null 2>&1 & echo $!"
    local p = io.popen(cmd)
    if p == nil then
      obs.script_log(obs.LOG_WARNING, "Impossible de lancer " .. e.exe .. ". Le dossier runtime de Hark! est-il complet ?")
      return
    end
    server_pid = tonumber((p:read("*l") or ""):match("%d+"))
    p:close()
    obs.script_log(obs.LOG_INFO, "Serveur Hark! lancé (PID " .. tostring(server_pid) .. ").")
  end

  stop_server = function()
    if server_pid ~= nil then
      os.execute("kill " .. server_pid .. " >/dev/null 2>&1")
      server_pid = nil
    end
  end

  server_running = function()
    if server_pid == nil then return false end
    if ffi.C.kill(server_pid, 0) == 0 then return true end
    server_pid = nil
    return false
  end

  run_and_wait = function(cmd, cwd)
    return os.execute("cd " .. sh_quote(cwd) .. " && " .. cmd .. " >/dev/null 2>&1")
  end

  open_url = function(url)
    local opener = ffi.os == "OSX" and "open" or "xdg-open"
    os.execute(opener .. " " .. sh_quote(url) .. " >/dev/null 2>&1 &")
  end
end

-- ---------------------------------------------------------------------------
-- Redémarrage après une mise à jour, retour arrière si la nouvelle version ne démarre pas
-- ---------------------------------------------------------------------------

local function marker(name)
  return script_dir() .. SEP .. name
end

local function quote_arg(s)
  if IS_WINDOWS then return '"' .. s .. '"' end
  return "'" .. s:gsub("'", "'\\''") .. "'"
end

local function rollback()
  local root = parent_dir(script_dir())
  local script = root .. SEP .. ".version-precedente" .. SEP .. "rollback.js"
  if not file_exists(script) then
    remove_file(marker("maj-a-verifier"))
    return
  end
  local e = engine()
  local exe = e.system and e.exe or quote_arg(e.exe)
  obs.script_log(obs.LOG_WARNING, "La nouvelle version de Hark! s'est arrêtée au démarrage : retour à la version précédente.")
  run_and_wait(exe .. (e.args ~= "" and (" " .. e.args) or "") .. " " .. quote_arg(script) .. " " .. quote_arg(root), script_dir())
  remove_file(marker("maj-a-verifier")) -- au cas où le retour arrière n'aurait pas pu le faire
end

local refresh_browser_sources

local function watch_server()
  if server_running() then return end
  if file_exists(marker("redemarrer")) then
    remove_file(marker("redemarrer"))
    obs.script_log(obs.LOG_INFO, "Redémarrage de Hark! après une mise à jour.")
  elseif file_exists(marker("maj-a-verifier")) then
    rollback()
  elseif file_exists(marker("plantage")) then
    -- Erreur fatale : le serveur a demandé à être relancé (3 fois en 5 minutes au plus, voir core/crash.js).
    remove_file(marker("plantage"))
    obs.script_log(obs.LOG_WARNING, "Hark! s'est arrêté après une erreur : redémarrage (détails dans plantages.log).")
  else
    return -- arrêt normal, ou plantages en boucle : rien à relancer
  end
  start_server()
  obs.timer_add(refresh_browser_sources, 3000)
end

-- ---------------------------------------------------------------------------
-- Jeu capturé par OBS (sources de capture : jeu, fenêtre, écran)
-- ---------------------------------------------------------------------------
-- Rien ici ne doit pouvoir gêner le lancement de Hark! ni OBS : minuterie à part, chaque relevé protégé, arrêt après
-- 3 erreurs. Si OBS lui-même a planté pendant le tout premier relevé (fichier "jeu-essai" resté là), la détection
-- se décoche toute seule au lancement suivant.

local GAME_FILE, GAME_TRIAL = "jeu-capture", "jeu-essai"
local GAME_EVERY, GAME_MAX_ERRORS = 500, 3 -- lecture seule : environ 0,06 ms avec 200 sources
local GAME_MAX_SOURCES = 60
local game = { loaded = false, on = false, tried = {}, errors = 0, written = nil, since = {} }

-- Sources d'OBS qui capturent quelque chose, sur Windows, Linux et macOS.
local CAPTURES = {
  ["game_capture"] = "game", ["vkcapture-source"] = "game", ["syphon-input"] = "game",
  ["window_capture"] = "window", ["xcomposite_input"] = "window", ["pipewire-window-capture-source"] = "window",
  ["monitor_capture"] = "screen", ["xshm_input"] = "screen", ["display_capture"] = "screen",
  ["pipewire-screen-capture-source"] = "screen", ["pipewire-desktop-capture-source"] = "screen",
  ["screen_capture"] = "screen", -- macOS : écran, fenêtre ou application, selon son réglage
}

-- Une ligne par information : pas de retour à la ligne ni de tabulation dans le texte, longueur limitée.
local function one_line(s)
  return (tostring(s or ""):gsub("%c", " "):sub(1, 300))
end

-- Programme accroché par cette source : { exe, title }, false si rien n'est accroché, nil si OBS ne le dit pas pour ce
-- type de capture (écrans, macOS, Wayland).
local function hooked_program(source)
  local ph = obs.obs_source_get_proc_handler(source)
  if ph == nil then return nil end
  local cd = obs.calldata_create()
  local ok, found = pcall(function()
    if not obs.proc_handler_call(ph, "get_hooked", cd) then return nil end
    if not obs.calldata_bool(cd, "hooked") then return false end
    local function text(name) return one_line(obs.calldata_string(cd, name)) end
    local exe, title = text("executable"), text("title")
    if exe == "" then exe = text("class") end -- Linux (X11) : pas de nom de programme
    if title == "" then title = text("name") end
    return { exe = exe, title = title }
  end)
  obs.calldata_destroy(cd)
  if not ok then error(found, 0) end
  return found
end

local function capture_kind(source, id)
  if id ~= "screen_capture" then return CAPTURES[id] end
  local settings = obs.obs_source_get_settings(source)
  if settings == nil then return "screen" end
  local kind = obs.obs_data_get_int(settings, "type")
  obs.obs_data_release(settings)
  return kind == 0 and "screen" or "window"
end

-- État d'une capture. « on » : son programme est accroché et son œil est ouvert ; quand OBS ne dit pas le programme,
-- elle est à l'antenne et montre une image.
local function read_capture(source, id)
  local program = hooked_program(source)
  local shown = obs.obs_source_showing(source)
  local on
  if program ~= nil then
    on = program and shown
  else
    on = obs.obs_source_active(source) and obs.obs_source_get_width(source) > 0
  end
  return {
    kind = capture_kind(source, id), known = program ~= nil, shown = shown, on = on and true or false,
    name = one_line(obs.obs_source_get_name(source)), exe = program and program.exe or "", title = program and program.title or "",
  }
end

local function read_captures()
  local list = {}
  local sources = obs.obs_enum_sources()
  if sources == nil then return list end
  local ok, err = pcall(function()
    for _, source in ipairs(sources) do
      local id = obs.obs_source_get_unversioned_id(source)
      if CAPTURES[id] and #list < GAME_MAX_SOURCES then
        local tried = game.tried[id]
        if not tried then write_file(marker(GAME_TRIAL), "") end
        list[#list + 1] = read_capture(source, id)
        if not tried then
          remove_file(marker(GAME_TRIAL))
          game.tried[id] = true
        end
      end
    end
  end)
  obs.source_list_release(sources)
  if not ok then error(err, 0) end
  return list
end

-- Texte du fichier, une ligne par capture : genre, programme connu, visible, compte, depuis quand, nom, programme, titre.
local function captures_text(list)
  local lines, since = { "hark-jeu 2" }, {}
  for _, c in ipairs(list) do
    if c.on then
      local before = game.since[c.name]
      since[c.name] = before and before.exe == c.exe and before or { exe = c.exe, at = os.time() }
    end
    lines[#lines + 1] = table.concat({ c.kind, c.known and 1 or 0, c.shown and 1 or 0, c.on and 1 or 0,
      c.on and since[c.name].at or 0, c.name, c.exe, c.title }, "\t")
  end
  game.since = since
  lines[#lines + 1] = "fin\n" -- le serveur ne lit jamais un fichier écrit à moitié
  return table.concat(lines, "\n")
end

local check_game

local function game_stop()
  if game.on then obs.timer_remove(check_game) end
  game.on = false
  game.written, game.since = nil, {}
  remove_file(marker(GAME_FILE))
end

local function game_start()
  if game.on then return end
  game.on, game.errors = true, 0
  obs.timer_add(check_game, GAME_EVERY)
end

check_game = function()
  local ok, found = pcall(function() return captures_text(read_captures()) end)
  if not ok then
    game.errors = game.errors + 1
    if game.errors >= GAME_MAX_ERRORS then
      game_stop()
      obs.script_log(obs.LOG_WARNING, "Détection du jeu arrêtée après plusieurs erreurs (le reste de Hark! continue) : " .. tostring(found))
    end
    return
  end
  game.errors = 0
  if found ~= game.written and write_file(marker(GAME_FILE), found) then game.written = found end
end

local function game_load(settings)
  if file_exists(marker(GAME_TRIAL)) then
    remove_file(marker(GAME_TRIAL))
    obs.obs_data_set_bool(settings, "detect_game", false)
    obs.script_log(obs.LOG_WARNING, "OBS s'est arrêté pendant la première détection du jeu : elle est décochée par prudence (Outils › Scripts › hark.lua).")
  end
  game.loaded = true
  if obs.obs_data_get_bool(settings, "detect_game") then game_start() end
end

-- ---------------------------------------------------------------------------
-- Sources navigateur et panel
-- ---------------------------------------------------------------------------

-- Les sources navigateur peuvent se charger avant que le serveur soit prêt :
-- on recharge celles qui pointent vers localhost une fois le serveur démarré.
refresh_browser_sources = function()
  obs.timer_remove(refresh_browser_sources)
  local sources = obs.obs_enum_sources()
  if sources ~= nil then
    for _, source in ipairs(sources) do
      if obs.obs_source_get_unversioned_id(source) == "browser_source" then
        local settings = obs.obs_source_get_settings(source)
        local url = obs.obs_data_get_string(settings, "url")
        local is_local = obs.obs_data_get_bool(settings, "is_local_file")
        obs.obs_data_release(settings)
        if not is_local and url:find("localhost:", 1, true) then
          local props = obs.obs_source_properties(source)
          local button = obs.obs_properties_get(props, "refreshnocache")
          if button ~= nil then obs.obs_property_button_clicked(button, source) end
          obs.obs_properties_destroy(props)
        end
      end
    end
  end
  obs.source_list_release(sources)
end

-- Ouvre l'accueil de Hark! dans le navigateur par défaut (le panel s'ouvre depuis l'accueil).
local function open_home()
  local url = "http://localhost:" .. server_port()
  open_url(url)
  obs.script_log(obs.LOG_INFO, "Accueil ouvert : " .. url)
end

-- Le serveur met un instant à démarrer : on attend avant d'ouvrir le navigateur.
local function open_home_delayed()
  obs.timer_remove(open_home_delayed)
  open_home()
end

function script_description()
  return "Hark! — lance automatiquement le serveur (chat, alertes, commandes, dernier follower / dernier sub) " ..
         "à l'ouverture d'OBS et l'arrête à la fermeture. Peut aussi ouvrir l'accueil de Hark!."
end

function script_defaults(settings)
  obs.obs_data_set_default_bool(settings, "open_panel", true)
  obs.obs_data_set_default_bool(settings, "detect_game", true)
end

function script_properties()
  local props = obs.obs_properties_create()
  obs.obs_properties_add_bool(props, "open_panel", "Ouvrir l'accueil de Hark! dans le navigateur au lancement d'OBS")
  obs.obs_properties_add_bool(props, "detect_game", "Détecter le jeu montré par tes sources de capture")
  obs.obs_properties_add_button(props, "open_panel_now", "Ouvrir l'accueil de Hark!", function()
    open_home()
    return false
  end)
  -- Après le bouton I/O de l'accueil, Hark! reste arrêté : ce bouton le relance sans redémarrer OBS.
  obs.obs_properties_add_button(props, "start_server_now", "Démarrer Hark! (s'il a été arrêté)", function()
    if server_running() then
      obs.script_log(obs.LOG_INFO, "Hark! tourne déjà.")
    else
      obs.script_log(obs.LOG_INFO, "Démarrage de Hark! demandé.")
      start_server()
      obs.timer_add(refresh_browser_sources, 3000)
    end
    return false
  end)
  return props
end

function script_update(settings)
  if not game.loaded then return end
  pcall(function()
    if obs.obs_data_get_bool(settings, "detect_game") then game_start() else game_stop() end
  end)
end

function script_load(settings)
  pcall(remove_file, marker(GAME_FILE)) -- jeu d'un lancement précédent
  start_server()
  obs.timer_add(watch_server, 2000)
  obs.timer_add(refresh_browser_sources, 2000)
  if obs.obs_data_get_bool(settings, "open_panel") then
    obs.timer_add(open_home_delayed, 3000)
  end
  pcall(game_load, settings) -- en dernier : une erreur ici n'empêche rien d'autre
end

function script_unload()
  obs.timer_remove(watch_server)
  stop_server()
  pcall(game_stop)
end
