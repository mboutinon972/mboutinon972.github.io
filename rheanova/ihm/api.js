/**
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║  RHÉANOVA — Couche API                                          ║
 * ║                                                                  ║
 * ║  Toutes les données transitent par data.json (même dossier).    ║
 * ║  ESP32 écrit : status, energy, modules, journal                 ║
 * ║  IHM  écrit : commands, automations, tasks                      ║
 * ║  ESP32 lit  : commands, automations, tasks                      ║
 * ╚══════════════════════════════════════════════════════════════════╝
 */

const DATA_FILE     = 'data.json';
const POLL_INTERVAL = 5000;  // ms entre chaque relecture du fichier

// ── STATUT DE CONNEXION ───────────────────────────────────────────────
let _fileReachable = null;

function _setConnected(ok) {
  if (_fileReachable === ok) return;
  _fileReachable = ok;
  const dot = document.getElementById('esp32-status');
  if (!dot) return;
  dot.style.background = ok ? 'var(--green)' : 'var(--red)';
  dot.title = ok ? 'data.json lu avec succès' : 'data.json inaccessible';
}

function injectStatusDot() {
  const topbarRight = document.querySelector('.topbar-right');
  if (!topbarRight || document.getElementById('esp32-status')) return;
  const dot = document.createElement('div');
  dot.id    = 'esp32-status';
  dot.title = 'En attente…';
  dot.style.cssText = 'width:8px;height:8px;border-radius:50%;flex-shrink:0;background:var(--border-mid);transition:background .3s;';
  topbarRight.prepend(dot);
}

// ── CACHE MÉMOIRE ────────────────────────────────────────────────────
let _cache   = null;
let _cacheTs = 0;
const CACHE_TTL = 1000; // relit le fichier max 1x par seconde

// ── LECTURE ──────────────────────────────────────────────────────────
async function _readFile() {
  const now = Date.now();
  if (_cache && (now - _cacheTs) < CACHE_TTL) return _cache;

  const res = await fetch(DATA_FILE + '?t=' + now); // cache-bust
  if (!res.ok) throw new Error('HTTP ' + res.status);
  _cache   = await res.json();
  _cacheTs = now;
  _setConnected(true);
  return _cache;
}

// ── ÉCRITURE ─────────────────────────────────────────────────────────
// Fonctionne avec un serveur qui accepte PUT (ex: Flask sur Raspberry Pi).
// Si le serveur ne supporte pas l'écriture, les données sont conservées
// en cache mémoire (visibles dans l'IHM) jusqu'au prochain rechargement.
async function _writeSection(section, data) {
  _cache = null; // invalider le cache avant relecture

  let current;
  try { current = await _readFile(); } catch { current = {}; }

  current[section] = data;
  current.meta = current.meta || {};
  current.meta.lastUpdatedByIHM = new Date().toISOString();

  try {
    const res = await fetch(DATA_FILE, {
      method:  'PUT',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(current, null, 2),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
  } catch (err) {
    console.warn('[API] Écriture impossible :', err.message,
      '— modifications visibles localement uniquement jusqu\'au rechargement');
  }

  // Mettre à jour le cache dans tous les cas pour que l'IHM reste réactive
  _cache   = current;
  _cacheTs = Date.now();
}

// ── VALEURS PAR DÉFAUT (zéros) ────────────────────────────────────────
const DEFAULTS = {
  status: {
    temperature: 0, ph: 0, co2: 0, o2: 0, no2: 0,
    conductivity: 0, waterLevel: 0, light: 0, updatedAt: null,
  },
  energy: {
    consumptionToday: 0, batteryLevel: 0, batteryAutonomy: 0,
    batteryVoltage: 0, batteryModel: '—', instantPower: 0,
    peakPower: 0, monthlySaving: 0, mode: '—',
    sources: [
      { id:'secteur',  name:'Secteur 230V',     current:0, voltage:0, status:'unknown' },
      { id:'solaire',  name:'Panneaux solaires', current:0, voltage:0, status:'unknown' },
      { id:'batterie', name:'Batterie',          current:0, voltage:0, status:'unknown' },
    ],
    updatedAt: null,
  },
  modules: [
    { id:'filtration', name:'Filtration',    priority:1, on:false, icon:'filter', watt:0, consoMax:150, consoColor:'',     stats:[{label:'Débit',     val:'—',unit:'L/h'  },{label:'Conso',    val:'—',unit:'W' }], log:[] },
    { id:'chauffage',  name:'Chauffage',      priority:2, on:false, icon:'therm',  watt:0, consoMax:150, consoColor:'',     stats:[{label:'Cible',     val:'—',unit:'°C'   },{label:'Actuelle', val:'—',unit:'°C'}], log:[] },
    { id:'eclairage',  name:'Éclairage LED',  priority:3, on:false, icon:'light',  watt:0, consoMax:150, consoColor:'cyan', stats:[{label:'Puissance', val:'—',unit:'%'    },{label:'Conso',    val:'—',unit:'W' }], log:[] },
    { id:'co2',        name:'Diffuseur CO₂',  priority:4, on:false, icon:'co2',    watt:0, consoMax:150, consoColor:'',     stats:[{label:'CO₂ actuel',val:'—',unit:'mg/L' },{label:'Conso',    val:'—',unit:'W' }], log:[] },
    { id:'pompe_o2',   name:'Pompe O₂',       priority:5, on:false, icon:'pump',   watt:0, consoMax:150, consoColor:'',     stats:[{label:'O₂ actuel', val:'—',unit:'mg/L' },{label:'Conso',    val:'—',unit:'W' }], log:[] },
    { id:'nourriture', name:'Nourriture auto',priority:6, on:false, icon:'food',   watt:0, consoMax:150, consoColor:'',     stats:[{label:'Prochain',  val:'—',unit:''     },{label:'Conso',    val:'—',unit:'W' }], log:[] },
  ],
};

// Mappe le format ESP32 (modules{}) vers le format IHM (tableau)
function _mapModules(raw) {
  if (!raw) return DEFAULTS.modules;
  return DEFAULTS.modules.map(def => {
    const esp = raw[def.id];
    if (!esp) return def;
    const m = { ...def, on: esp.on ?? false, watt: esp.watt ?? 0 };
    if (def.id === 'filtration') m.stats = [{label:'Débit',     val: esp.debit       ?? '—', unit:'L/h'  },{label:'Conso', val: esp.watt ?? '—', unit:'W'}];
    if (def.id === 'chauffage')  m.stats = [{label:'Cible',     val: esp.tempCible   ?? '—', unit:'°C'   },{label:'Actuelle', val: esp.tempActuelle ?? '—', unit:'°C'}];
    if (def.id === 'eclairage')  m.stats = [{label:'Puissance', val: esp.puissance   ?? '—', unit:'%'    },{label:'Conso', val: esp.watt ?? '—', unit:'W'}];
    if (def.id === 'co2')        m.stats = [{label:'CO₂ actuel',val: esp.co2Actuel   ?? '—', unit:'mg/L' },{label:'Conso', val: esp.watt ?? '—', unit:'W'}];
    if (def.id === 'pompe_o2')   m.stats = [{label:'O₂ actuel', val: esp.o2Actuel    ?? '—', unit:'mg/L' },{label:'Conso', val: esp.watt ?? '—', unit:'W'}];
    if (def.id === 'nourriture') m.stats = [{label:'Prochain',  val: esp.prochain    ?? '—', unit:''     },{label:'Conso', val: esp.watt ?? '—', unit:'W'}];
    if (esp.updatedAt) m.log = [{ time: esp.updatedAt.slice(11,16), msg: esp.on ? 'Actif' : 'Inactif', cls: esp.on ? 'on' : 'off' }];
    return m;
  });
}

// ══════════════════════════════════════════════════════════════════════
// API PUBLIQUE
// ══════════════════════════════════════════════════════════════════════

const API = {

  // ── LECTURE ESP32 ─────────────────────────────────────────────────

  async getStatus() {
    try {
      const d = await _readFile();
      return { ...DEFAULTS.status, ...(d.status || {}) };
    } catch { return { ...DEFAULTS.status }; }
  },

  async getEnergy() {
    try {
      const d = await _readFile();
      return { ...DEFAULTS.energy, ...(d.energy || {}) };
    } catch { return { ...DEFAULTS.energy }; }
  },

  async getModules() {
    try {
      const d = await _readFile();
      return _mapModules(d.modules);
    } catch { return DEFAULTS.modules; }
  },

  async getJournal() {
    try {
      const d = await _readFile();
      return Array.isArray(d.journal) ? d.journal : [];
    } catch { return []; }
  },

  async getHistory(range = '24h') {
    try {
      const d = await _readFile();
      return (d.history || {})[range] || { labels:[], temperature:[], ph:[], co2:[] };
    } catch { return { labels:[], temperature:[], ph:[], co2:[] }; }
  },

  // ── ÉCRITURE IHM → commands ───────────────────────────────────────

  async setModule(id, on) {
    const d = await _readFile();
    d.commands = d.commands || {};
    d.commands[id] = { on, updatedAt: new Date().toISOString(), acquittedAt: null };
    await _writeSection('commands', d.commands);
    const mod = _mapModules(d.modules).find(m => m.id === id);
    return mod ? { ...mod, on } : { id, on };
  },

  async setEnergyMode(mode) {
    const d = await _readFile();
    d.commands = d.commands || {};
    d.commands.energyMode = { mode, updatedAt: new Date().toISOString(), acquittedAt: null };
    await _writeSection('commands', d.commands);
    return { mode };
  },

  // ── ÉCRITURE IHM → automations ────────────────────────────────────

  async getAutomations() {
    try {
      const d = await _readFile();
      return Array.isArray(d.automations) ? d.automations : [];
    } catch { return []; }
  },

  async addAutomation(rule) {
    const d = await _readFile();
    const list = Array.isArray(d.automations) ? d.automations : [];
    const newRule = { ...rule, id: Date.now(), active: true, createdAt: new Date().toISOString(), lastTriggeredAt: null };
    list.push(newRule);
    await _writeSection('automations', list);
    return newRule;
  },

  async toggleAutomation(id) {
    const d = await _readFile();
    const list = Array.isArray(d.automations) ? d.automations : [];
    const rule = list.find(r => r.id === id);
    if (!rule) throw new Error('Règle introuvable');
    rule.active = !rule.active;
    await _writeSection('automations', list);
    return rule;
  },

  async deleteAutomation(id) {
    const d = await _readFile();
    const list = (Array.isArray(d.automations) ? d.automations : []).filter(r => r.id !== id);
    await _writeSection('automations', list);
    return { ok: true };
  },

  // ── ÉCRITURE IHM → tasks ──────────────────────────────────────────

  async getTasks() {
    try {
      const d = await _readFile();
      return Array.isArray(d.tasks) ? d.tasks : [];
    } catch { return []; }
  },

  async addTask(task) {
    const d = await _readFile();
    const list = Array.isArray(d.tasks) ? d.tasks : [];
    const newTask = { ...task, id: Date.now(), done: false, createdAt: new Date().toISOString() };
    list.push(newTask);
    await _writeSection('tasks', list);
    return newTask;
  },

  async toggleTask(id) {
    const d = await _readFile();
    const list = Array.isArray(d.tasks) ? d.tasks : [];
    const task = list.find(t => t.id === id);
    if (!task) throw new Error('Tâche introuvable');
    task.done = !task.done;
    await _writeSection('tasks', list);
    return task;
  },

  async deleteTask(id) {
    const d = await _readFile();
    const list = (Array.isArray(d.tasks) ? d.tasks : []).filter(t => t.id !== id);
    await _writeSection('tasks', list);
    return { ok: true };
  },

  // ── POLLING ───────────────────────────────────────────────────────
  startPolling(onStatus, onEnergy) {
    let stopped = false;
    async function tick() {
      if (stopped) return;
      try {
        if (onStatus) onStatus(await API.getStatus());
        if (onEnergy) onEnergy(await API.getEnergy());
      } catch (e) { console.warn('[Polling]', e.message); }
      if (!stopped) setTimeout(tick, POLL_INTERVAL);
    }
    tick();
    return () => { stopped = true; };
  },
};

// ── EXPORT ────────────────────────────────────────────────────────────
window.RhéanovaAPI     = API;
window.injectStatusDot = injectStatusDot;
