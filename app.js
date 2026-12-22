(() => {
  'use strict';

  // ============================================================
  // SERVICE WORKER REGISTRATION (Auto-update Offline PWA)
  // ============================================================
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        reg.update().catch(() => {});
      }).catch(() => {});
    });
  }

  // ============================================================
  // SAFE STORAGE + INDEXEDDB PHOTO VAULT
  // ============================================================
  const STORAGE_KEY = 'forge_quest_pwa_v1';
  const PHOTO_DB_NAME = 'forge_quest_photos_db';
  const PHOTO_STORE = 'photos';
  let memoryFallback = null;
  const photoCache = new Map();

  function saveState(s) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); }
    catch (e) { memoryFallback = JSON.stringify(s); }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || memoryFallback;
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return memoryFallback ? JSON.parse(memoryFallback) : null;
    }
  }

  function openPhotoDB() {
    return new Promise((resolve) => {
      if (!('indexedDB' in window)) { resolve(null); return; }
      try {
        const req = indexedDB.open(PHOTO_DB_NAME, 1);
        req.onupgradeneeded = (ev) => {
          const db = ev.target.result;
          if (!db.objectStoreNames.contains(PHOTO_STORE)) db.createObjectStore(PHOTO_STORE, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }

  async function savePhotoBlob(id, dataUrl) {
    photoCache.set(id, dataUrl);
    const db = await openPhotoDB();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(PHOTO_STORE, 'readwrite');
        tx.objectStore(PHOTO_STORE).put({ id, dataUrl });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

  async function deletePhotoBlob(id) {
    photoCache.delete(id);
    const db = await openPhotoDB();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(PHOTO_STORE, 'readwrite');
        tx.objectStore(PHOTO_STORE).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

  async function loadAllPhotosToCache() {
    const db = await openPhotoDB();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(PHOTO_STORE, 'readonly');
        const req = tx.objectStore(PHOTO_STORE).getAll();
        req.onsuccess = () => {
          (req.result || []).forEach(row => { if (row?.id && row.dataUrl) photoCache.set(row.id, row.dataUrl); });
          resolve(true);
        };
        req.onerror = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

  // ============================================================
  // UTILITIES & FX
  // ============================================================
  function uid(prefix = 'id') {
    return prefix + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function isoDaysAgo(daysAgo, hour = 18) {
    const d = new Date(); d.setHours(hour, 0, 0, 0); d.setDate(d.getDate() - daysAgo);
    return d.toISOString();
  }

  function dateKey(iso) {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function fmtDateShort(iso) { return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }); }
  function fmtDateFull(iso) { return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }); }

  function fmtDuration(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function fmtNum(n, decimals = 0) {
    return (Number(n) || 0).toLocaleString('fr-FR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }

  function calcE1RM(weight, reps) {
    const w = Number(weight) || 0, r = Number(reps) || 0;
    if (w <= 0 || r <= 0) return 0;
    return r === 1 ? w : Math.round(w * (1 + r / 30) * 10) / 10;
  }

  function applyTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'light' ? '#f3f5f8' : '#0b0e13');
  }

  function spawnDamagePop(text, isCrit = false) {
    const el = document.createElement('div');
    el.className = 'dmg-pop';
    el.style.color = isCrit ? 'var(--warning)' : 'var(--primary)';
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }

  function playSound(kind = 'beep') {
    if (!state.settings.soundEnabled) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const now = ctx.currentTime;
      if (kind === 'crit') {
        [523, 659, 784, 1046].forEach((freq, i) => {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.type = 'triangle';
          o.frequency.setValueAtTime(freq, now + i * 0.055);
          g.gain.setValueAtTime(0.08, now + i * 0.055);
          g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.18);
          o.connect(g); g.connect(ctx.destination);
          o.start(now + i * 0.055); o.stop(now + i * 0.055 + 0.2);
        });
      } else {
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(kind === 'hit' ? 580 : 880, now);
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(now); osc.stop(now + 0.24);
      }
    } catch (e) {}
  }

  function showToast(message, tone = 'info') {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const el = document.createElement('div');
    const accent = tone === 'success' ? 'var(--success)' : tone === 'warning' ? 'var(--warning)' : tone === 'error' ? 'var(--error)' : 'var(--primary)';
    el.className = 'surface-card px-3 py-2-5 animate-pop flex items-center gap-2 text-sm';
    el.style.pointerEvents = 'auto';
    el.innerHTML = `<span style="width:8px;height:8px;border-radius:999px;background:${accent};flex-shrink:0;"></span><span>${esc(message)}</span>`;
    root.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 0.25s ease'; setTimeout(() => el.remove(), 260); }, 3000);
  }

  function resizeImageFile(file, maxDim = 960, quality = 0.82) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          let w = img.width, h = img.height;
          if (w > h && w > maxDim) { h = Math.round(h * maxDim / w); w = maxDim; }
          else if (h >= w && h > maxDim) { w = Math.round(w * maxDim / h); h = maxDim; }
          const c = document.createElement('canvas'); c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL('image/jpeg', quality));
        };
        img.onerror = () => resolve(null);
        img.src = reader.result;
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  }

  // ============================================================
  // EPIC 8-ACT SAGA: LES CHRONIQUES DE LA FORGE D'ACIER
  // ============================================================
  const SAGA_PROLOGUE = 'La Brume de l’Inertie a englouti le monde. Seuls ceux qui descendent dans la Forge d’Acier pour soulever le fer brut réveillent leur Titan intérieur. Huit Gardiens colossaux verrouillent les portes de ta métamorphose : chaque série validée les frappe, chaque record PR les brise.';

  const STORY_CHAPTERS = [
    {
      id: 'act_1', num: 1, actLabel: 'ACTE I', title: 'L’Éveil dans les Cendres',
      bossName: 'KRAAG, Le Golem de Rouille', bossTitle: 'Sentinelle des Débutants', bossIcon: '🪨',
      hp: 12000, rewardXP: 250,
      relic: { id: 'rel_1', icon: '⚙️', name: 'Sceau de Fonte', bonus: '+5% dégâts globaux', type: 'all', mult: 0.05 },
      lore: 'Les portes de ta salle grondent. KRAAG, un colosse d’acier oxydé, garde le premier seuil. Il se nourrit des séances annulées et des excuses de dernière minute.',
      tauntP1: '« Encore un touriste qui croit que trois séances suffisent… tes bras vont trembler avant la fin de l’échauffement. »',
      tauntEnraged: '« QUOI ?! Ma carapace se fissure… ARRÊTE DE CHARGER CETTE BARRE ! »',
      victoryText: 'Dans un fracas métallique, KRAAG s’écroule en poussière de fonte. La rouille tombe de tes mains : la Forge vient de reconnaître un vrai combattant.'
    },
    {
      id: 'act_2', num: 2, actLabel: 'ACTE II', title: 'Les Portes de l’Enclume',
      bossName: 'VEXAR, Le Bastion d’Obsidienne', bossTitle: 'Mur de Fer Indestructible', bossIcon: '🛡️',
      hp: 28000, rewardXP: 400,
      relic: { id: 'rel_2', icon: '🛡️', name: 'Plastron Brisé', bonus: '+10% dégâts Pectoraux', type: 'Pectoraux', mult: 0.10 },
      lore: 'Derrière le premier seuil se dresse VEXAR, un titan blindé dont le torse n’a jamais plié. Seule la surcharge progressive sur l’incliné Smith, les Dips et les poulies INSPIRE peut fendre son armure.',
      tauntP1: '« Mon plastron a brisé mille épaules. Montre-moi si ton développé incliné est capable ne serait-ce que de me rayer. »',
      tauntEnraged: '« Impossible ! Tes pecs encaissent la charge sans broncher… JE VAIS T’ÉCRASER SOUS L’ACIER ! »',
      victoryText: 'D’une dernière répétition arrachée au mental, tu fais exploser le torse d’obsidienne de VEXAR. Son énergie fusionne avec ton partenaire.'
    },
    {
      id: 'act_3', num: 3, actLabel: 'ACTE III', title: 'La Faille des Titans',
      bossName: 'DRAVOK, Le Léviathan de Fer', bossTitle: 'Seigneur des Hauteurs', bossIcon: '🐉',
      hp: 50000, rewardXP: 550,
      relic: { id: 'rel_3', icon: '🦅', name: 'Ailes d’Acier', bonus: '+10% dégâts Dos', type: 'Dos', mult: 0.10 },
      lore: 'Au-dessus de la Faille plane DRAVOK, une bête ailée forgée de câbles et de chaînes. Les faibles ne savent que pousser : pour le terrasser, il va falloir tirer lourd et forger un dos en V impitoyable.',
      tauntP1: '« Tu sais pousser, mortel… mais as-tu la poigne et le dos pour me faire tomber du ciel ? »',
      tauntEnraged: '« Tu me ramènes au sol à mains nues ?! Lâche ces tractions, espèce de monstre ! »',
      victoryText: 'Traction après traction, rowing après rowing, tu cloues DRAVOK au plancher. Des ailes de granit se dessinent dans ton dos.'
    },
    {
      id: 'act_4', num: 4, actLabel: 'ACTE IV', title: 'Le Fourneau du Noyau',
      bossName: 'MALAKOR, L’Hydre Incandescente', bossTitle: 'Dévoreuse d’Endurance', bossIcon: '🔥',
      hp: 80000, rewardXP: 700,
      relic: { id: 'rel_4', icon: '🔥', name: 'Cœur de Magma', bonus: '+10% dégâts Abdos & Jambes', type: 'core_legs', mult: 0.10 },
      lore: 'Au cœur du volcan de la Forge brûle MALAKOR. Ici, seuls des abdos d’acier sur l’AbCoaster, des squats profonds à la Smith et un souffle inépuisable sur le Tapis 15% permettent de survivre.',
      tauntP1: '« Un haut du corps massif sans noyau solide n’est qu’une statue d’argile. Mes flammes vont plier ta taille et tes genoux ! »',
      tauntEnraged: '« Tes abdos ne brûlent donc jamais ?! Et tes jambes tiennent encore debout dans le brasier ?! »',
      victoryText: 'Tu traverses le Fourneau sans un pas en arrière. Les trois têtes de MALAKOR s’éteignent dans un grondement sourd.'
    },
    {
      id: 'act_5', num: 5, actLabel: 'ACTE V', title: 'L’Arène Sans Pitié',
      bossName: 'VALKHOR, Le Champion Sans Repos', bossTitle: 'Invaincu des 7 Jours', bossIcon: '⚔️',
      hp: 115000, rewardXP: 900,
      relic: { id: 'rel_5', icon: '👑', name: 'Couronne de Surcharge', bonus: '+15% dégâts Coups Critiques PR', type: 'crit', mult: 0.15 },
      lore: 'L’Arène s’illumine. VALKHOR ne connaît ni fatigue ni relâche : il détruit tous ceux qui s’arrêtent au premier coup de mou. Même tes séances express de 35 minutes deviennent des armes mortelles.',
      tauntP1: '« Tu t’entraînes seulement quand t’es motivé ? Moi je ne dors jamais. Tiens la cadence, ou fuis mon arène ! »',
      tauntEnraged: '« Même quand tu n’as que 35 minutes tu frappes aussi fort… QUELLE RAGE ! »',
      victoryText: 'Le colisée tremble sous les acclamations. VALKHOR pose un genou à terre et te remet la Couronne de Surcharge.'
    },
    {
      id: 'act_6', num: 6, actLabel: 'ACTE VI', title: 'L’Abîme de la Gravité',
      bossName: 'GRAVION, Le Seigneur du Tonnage', bossTitle: 'Maître des Charges Lourdes', bossIcon: '⛓️',
      hp: 160000, rewardXP: 1100,
      relic: { id: 'rel_6', icon: '⛓️', name: 'Chaînes Brisées', bonus: '+8% dégâts Musculation', type: 'all', mult: 0.08 },
      lore: 'Dans l’Abîme, chaque disque semble peser le double. GRAVION écrase les corps et les egos. Seule ta progression factuelle — kilo après kilo, semaine après semaine — peut briser ses chaînes.',
      tauntP1: '« Personne n’a jamais accumulé assez de tonnage pour sortir de mon puits gravitationnel. »',
      tauntEnraged: '« La gravité se plie sous ton volume… tu es en train de briser les lois de l’Abîme ! »',
      victoryText: 'Les chaînes de GRAVION volent en éclats. Ta force brute et ta densité musculaire entrent dans une autre ligue.'
    },
    {
      id: 'act_7', num: 7, actLabel: 'ACTE VII', title: 'La Citadelle des Ombres',
      bossName: 'NYXARIS, Le Spectre de l’Abandon', bossTitle: 'Murmure de la Fatigue', bossIcon: '🌑',
      hp: 215000, rewardXP: 1300,
      relic: { id: 'rel_7', icon: '🕯️', name: 'Flamme Éternelle', bonus: '+10% XP sur toutes tes séances', type: 'xp', mult: 0.10 },
      lore: 'Avant le trône final rôde l’ennemi le plus vicieux : NYXARIS. Il ne frappe pas tes muscles, il attaque ton mental avec le doute et la flemme.',
      tauntP1: '« Tu as déjà bien progressé… reste au chaud aujourd’hui, saute la séance. Personne ne le verra. »',
      tauntEnraged: '« Mes murmures n’ont aucun effet sur toi ?! Ta discipline me réduit en cendres ! »',
      victoryText: 'Tu dissipes le Spectre d’un seul regard. Plus aucune excuse ne peut t’arrêter : les grandes portes du Trône de Titane s’ouvrent.'
    },
    {
      id: 'act_8', num: 8, actLabel: 'ACTE VIII · FINAL', title: 'Le Trône de Titane',
      bossName: 'KRONOS-X, L’Empereur de la Forge', bossTitle: 'Ton Potentiel Absolu', bossIcon: '👑',
      hp: 300000, rewardXP: 2000,
      relic: { id: 'rel_8', icon: '⚡', name: 'Sceptre du Titan', bonus: '+15% dégâts globaux · Rang Légende', type: 'all', mult: 0.15 },
      lore: 'Au sommet de la Forge t’attend KRONOS-X. Il porte tes propres cicatrices de combat : il est le reflet de ce que tu peux devenir si tu ne lâches jamais rien.',
      tauntP1: '« Bienvenue au sommet, guerrier. Je suis l’incarnation de ta limite ultime. Prouve-moi que tu mérites le Trône ! »',
      tauntEnraged: '« OUI !! C’EST ÇA QUE J’ATTENDAIS ! DÉCHAÎNE TOUT CE QUE TU AS FORGÉ DEPUIS LE JOUR 1 ! »',
      victoryText: 'LÉGENDE ABSOLUE. KRONOS-X s’incline et te cède le Trône de Titane. Tu es devenu le Maître de la Forge — ton compagnon et ton physique entrent dans l’histoire !'
    }
  ];

  const PHOTO_POSES = ['Face / Pecs', 'Dos', 'Profil', 'Congestion'];

  const COMPANION_SPECIES = {
    pyrox: {
      id: 'pyrox', rarity: 'starter', rarityLabel: 'Starter', catchRate: 1.0,
      element: 'Feu · Poussée', color: '#f97316', accent: '#facc15', glow: 'rgba(249,115,22,0.45)',
      passiveText: '+8 % dégâts Pectoraux', passive: { type: 'muscleDmg', muscle: 'Pectoraux', bonus: 0.08 },
      desc: 'Colosse draconique de magma forgé par le développé incliné et les poussées explosives.',
      stages: [
        { minLvl: 1, name: 'Pyrokin', title: 'Étincelle de Forge', skill: 'Poussée Inclinée' },
        { minLvl: 5, name: 'Pyroclaw', title: 'Guerrier du Torse', skill: 'Brise-Garde Smith' },
        { minLvl: 10, name: 'Ignititan', title: 'Colosse Incandescent', skill: 'Nova Pectorale' },
        { minLvl: 16, name: 'Solarius Rex', title: 'Empereur Solaire', skill: 'Supernova 1RM' }
      ]
    },
    ferrox: {
      id: 'ferrox', rarity: 'starter', rarityLabel: 'Starter', catchRate: 1.0,
      element: 'Acier · Titan', color: '#38bdf8', accent: '#e2e8f0', glow: 'rgba(56,189,248,0.42)',
      passiveText: '+8 % dégâts Dos', passive: { type: 'muscleDmg', muscle: 'Dos', bonus: 0.08 },
      desc: 'Forteresse cuirassée vivante sculptée par les tractions et le rowing lourd.',
      stages: [
        { minLvl: 1, name: 'Ferrokit', title: 'Noyau d’Acier', skill: 'Tirage Vertical' },
        { minLvl: 5, name: 'Ferrogard', title: 'Armure Dorsale', skill: 'Ailes de Fer' },
        { minLvl: 10, name: 'Titanfer', title: 'Seigneur du V-Taper', skill: 'Choc Tectonique' },
        { minLvl: 16, name: 'Aegis Prime', title: 'Colosse Ultime', skill: 'Indestructible' }
      ]
    },
    voltax: {
      id: 'voltax', rarity: 'starter', rarityLabel: 'Starter', catchRate: 1.0,
      element: 'Foudre · Hybride', color: '#22c55e', accent: '#a3e635', glow: 'rgba(34,197,94,0.42)',
      passiveText: '+10 % XP Abdos & Cardio', passive: { type: 'xpBonus', bonus: 0.08 },
      desc: 'Prédateur cinétique survolté : densité musculaire, abdos d’acier et cardio infernal.',
      stages: [
        { minLvl: 1, name: 'Voltpup', title: 'Éclair Nerveux', skill: 'Ab-Surge' },
        { minLvl: 5, name: 'Voltstrike', title: 'Sprinteur d’Élite', skill: 'Coup de Foudre' },
        { minLvl: 10, name: 'Thunderguard', title: 'Tempête Cinétique', skill: 'Surcharge 15%' },
        { minLvl: 16, name: 'Raijin Apex', title: 'Maître de l’Orage', skill: 'Vitesse Lumière' }
      ]
    },
    drakonyx: {
      id: 'drakonyx', rarity: 'rare', rarityLabel: 'Rare', catchRate: 0.52,
      element: 'Dragon · Obsidienne', color: '#ef4444', accent: '#fca5a5', glow: 'rgba(239,68,68,0.45)',
      passiveText: '+10 % dégâts PR Critiques', passive: { type: 'prDmg', bonus: 0.10 },
      desc: 'Dragon d’obsidienne aux ailes tranchantes qui se nourrit de chaque record personnel.',
      stages: [
        { minLvl: 1, name: 'Drakonyx', title: 'Wyrm d’Obsidienne', skill: 'Crocs de Fer' },
        { minLvl: 5, name: 'Drakonyx Prime', title: 'Dragon Écarlate', skill: 'Souffle Critique' },
        { minLvl: 10, name: 'Obsidrakon', title: 'Seigneur des Cendres', skill: 'Cataclysme PR' },
        { minLvl: 16, name: 'Drakonyx Omega', title: 'Dragon Mythique', skill: 'Apocalypse 1RM' }
      ]
    },
    umbrak: {
      id: 'umbrak', rarity: 'rare', rarityLabel: 'Rare', catchRate: 0.50,
      element: 'Ombre · Acier', color: '#6366f1', accent: '#38bdf8', glow: 'rgba(99,102,241,0.45)',
      passiveText: '+8 % dégâts Dos & Bras', passive: { type: 'muscleDmg', muscle: 'Dos', bonus: 0.08 },
      desc: 'Loup spectral en armure sombre. Silencieux, sec et impitoyable sur les tirages.',
      stages: [
        { minLvl: 1, name: 'Umbrak', title: 'Loup des Ombres', skill: 'Griffe Spectrale' },
        { minLvl: 5, name: 'Umbrak Fang', title: 'Traqueur Nocturne', skill: 'Lame d’Éclipse' },
        { minLvl: 10, name: 'Fenrir Noir', title: 'Alpha d’Acier', skill: 'Hurlement d’Ombre' },
        { minLvl: 16, name: 'Fenrir Apex', title: 'Spectre Souverain', skill: 'Néant Total' }
      ]
    },
    cryorex: {
      id: 'cryorex', rarity: 'epic', rarityLabel: 'Épique', catchRate: 0.36,
      element: 'Glace · Titane', color: '#06b6d4', accent: '#cffafe', glow: 'rgba(6,182,212,0.45)',
      passiveText: '+12 % dégâts Jambes', passive: { type: 'muscleDmg', muscle: 'Jambes', bonus: 0.12 },
      desc: 'Béhémoth glaciaire à l’ossature de titane, inébranlable sous les squats lourds.',
      stages: [
        { minLvl: 1, name: 'Cryorex', title: 'Sentinelle de Givre', skill: 'Impact Polaire' },
        { minLvl: 5, name: 'Cryotitan', title: 'Glacier Vivant', skill: 'Avalanche Squat' },
        { minLvl: 10, name: 'Glacius Rex', title: 'Roi du Zéro Absolu', skill: 'Zéro Absolu' },
        { minLvl: 16, name: 'Cryorex Prime', title: 'Colosse Arctique', skill: 'Ère Glaciaire' }
      ]
    },
    goliathor: {
      id: 'goliathor', rarity: 'epic', rarityLabel: 'Épique', catchRate: 0.34,
      element: 'Magma · Roche', color: '#ea580c', accent: '#fde047', glow: 'rgba(234,88,12,0.48)',
      passiveText: '+10 % dégâts Pecs & Dos', passive: { type: 'allDmg', bonus: 0.08 },
      desc: 'Titan volcanique fissuré de lave pure. Une masse brute taillée pour la surcharge.',
      stages: [
        { minLvl: 1, name: 'Goliathor', title: 'Golem de Basalte', skill: 'Poing Sismique' },
        { minLvl: 5, name: 'Magmalith', title: 'Écraseur de Fonte', skill: 'Éruption Lourde' },
        { minLvl: 10, name: 'Vulcanox', title: 'Titan du Cratère', skill: 'Météore Pecs' },
        { minLvl: 16, name: 'Goliathor Rex', title: 'Dieu de la Fonte', skill: 'Séisme Ultime' }
      ]
    },
    valkyrion: {
      id: 'valkyrion', rarity: 'mythic', rarityLabel: 'Mythique', catchRate: 0.24,
      element: 'Lumière · Plasma', color: '#f59e0b', accent: '#fef08a', glow: 'rgba(245,158,11,0.5)',
      passiveText: '+12 % XP Global', passive: { type: 'xpBonus', bonus: 0.12 },
      desc: 'Séraphin cyber-blindé aux ailes de plasma doré. Accélère chaque montée de niveau.',
      stages: [
        { minLvl: 1, name: 'Valkyrion', title: 'Lame Céleste', skill: 'Lance Solaire' },
        { minLvl: 5, name: 'Valkyrion V', title: 'Archange d’Acier', skill: 'Jugement Doré' },
        { minLvl: 10, name: 'Seraphix', title: 'Gardien Astral', skill: 'Ailes de Lumière' },
        { minLvl: 16, name: 'Valkyrion Prime', title: 'Séraphin Divin', skill: 'Ascension Natty' }
      ]
    },
    kaiserox: {
      id: 'kaiserox', rarity: 'mythic', rarityLabel: 'Mythique', catchRate: 0.22,
      element: 'Foudre Noire · Dragon', color: '#8b5cf6', accent: '#facc15', glow: 'rgba(139,92,246,0.5)',
      passiveText: '+12 % dégâts sur tous les Boss', passive: { type: 'allDmg', bonus: 0.12 },
      desc: 'Empereur draconique entouré d’éclairs noirs et dorés. Terreur des Gardiens.',
      stages: [
        { minLvl: 1, name: 'Kaiserox', title: 'Prince d’Orage', skill: 'Éclair Sombre' },
        { minLvl: 5, name: 'Kaiserox Lord', title: 'Souverain Électrique', skill: 'Foudre Impériale' },
        { minLvl: 10, name: 'Tempest Rex', title: 'Empereur du Tonnerre', skill: 'Jugement Noir' },
        { minLvl: 16, name: 'Kaiserox Omega', title: 'Apex Foudre-Noire', skill: 'Orage Divin' }
      ]
    },
    mewtwo: {
      id: 'mewtwo', rarity: 'legendary', rarityLabel: 'Légendaire', catchRate: 0.18, isBonusBoss: true,
      element: 'Psy Pur · Légendaire', color: '#c084fc', accent: '#f0abfc', glow: 'rgba(192,132,252,0.6)',
      passiveText: '+15 % Dégâts Boss & +15 % XP', passive: { type: 'legendary', dmgBonus: 0.15, xpBonus: 0.15 },
      desc: 'L’arme psychique ultime issue du Niveau Bonus. Sa seule présence fait plier le fer.',
      stages: [
        { minLvl: 1, name: 'Mewtwo', title: 'Génome Psychique', skill: 'Frappe Psy' },
        { minLvl: 5, name: 'Mewtwo Éveillé', title: 'Souverain Mental', skill: 'Sphère Aurasphère' },
        { minLvl: 10, name: 'Mewtwo Forge-X', title: 'Titan Psychique', skill: 'Choc Télékinésique' },
        { minLvl: 16, name: 'Méga-Mewtwo Apex', title: 'Divinité Psychique', skill: 'Supernova Psy' }
      ]
    }
  };

  const BALL_TYPES = {
    forge: { id: 'forge', name: 'ForgeBall', mult: 1.0, color: '#f97316', accent: '#f8fafc', desc: 'Taux standard (×1)' },
    hyper: { id: 'hyper', name: 'HyperBall', mult: 1.85, color: '#eab308', accent: '#1e293b', desc: 'Haute puissance (×1.85)' },
    master: { id: 'master', name: 'MasterBall', mult: 99, color: '#a855f7', accent: '#f0abfc', desc: 'Capture 100 % garantie !' }
  };

  const MUSCLES = ['Pectoraux', 'Dos', 'Abdos & Lombaires', 'Jambes', 'Épaules', 'Biceps', 'Triceps', 'Cardio'];
  const MUSCLE_TIERS = {
    Pectoraux: { tier: 'HARD', target: 18, color: 'var(--primary)', stat: 'ATK' },
    Dos: { tier: 'HARD', target: 20, color: 'var(--primary)', stat: 'DEF' },
    'Abdos & Lombaires': { tier: 'HARD', target: 14, color: 'var(--primary)', stat: 'CORE' },
    Jambes: { tier: 'INTENSE', target: 12, color: 'var(--chart-2)', stat: 'VIT' },
    Épaules: { tier: 'MIDDLE', target: 8, color: 'var(--chart-3)', stat: 'TEC' },
    Biceps: { tier: 'MIDDLE', target: 6, color: 'var(--chart-3)', stat: 'TEC' },
    Triceps: { tier: 'MIDDLE', target: 6, color: 'var(--chart-3)', stat: 'TEC' },
    Cardio: { tier: 'MIDDLE', target: 2, color: 'var(--chart-4)', stat: 'VIT' }
  };

  const DURATION_MODES = [
    { id: 'short', label: '30–40 min', exLimit: 4, setDelta: -1, restScale: 0.78, desc: 'Express haute densité (3–4 exos clés)' },
    { id: 'medium', label: '60 min', exLimit: 6, setDelta: 0, restScale: 1.0, desc: 'Équilibre optimal surcharge + volume' },
    { id: 'long', label: '90–120 min', exLimit: 8, setDelta: 1, restScale: 1.15, desc: 'Grosse séance complète (+1 série & finitions)' }
  ];

  const EQUIP_CATEGORIES = ['Machines guidées & Smith', 'Poulies & Câbles', 'Poids du corps & Core', 'Cardio', 'Récup & Mobilité'];
  const LOAD_TYPE_LABELS = {
    guided: 'Charge guidée (plaques / disques)',
    cable: 'Poulie / Câble',
    bodyweight: 'Poids du corps',
    cardio: 'Cardio (minutes / intensité)',
    recovery: 'Récupération / Gainage'
  };

  function renderBallSVG(ballType = 'forge', sizePx = 38, extraClass = '') {
    const b = BALL_TYPES[ballType] || BALL_TYPES.forge;
    const isMaster = ballType === 'master';
    const isHyper = ballType === 'hyper';
    return `
      <svg viewBox="0 0 64 64" width="${sizePx}" height="${sizePx}" class="${extraClass} shrink-0" role="img" aria-label="${esc(b.name)}">
        <defs>
          <radialGradient id="bg_${ballType}_${sizePx}" cx="35%" cy="28%" r="70%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.45"/>
            <stop offset="55%" stop-color="${b.color}" stop-opacity="1"/>
            <stop offset="100%" stop-color="#0b0e13" stop-opacity="0.65"/>
          </radialGradient>
        </defs>
        <circle cx="32" cy="32" r="28" fill="#e2e8f0" stroke="#0f172a" stroke-width="3"/>
        <path d="M 4 32 A 28 28 0 0 1 60 32 Z" fill="url(#bg_${ballType}_${sizePx})" stroke="#0f172a" stroke-width="2.5"/>
        ${isMaster ? `<circle cx="17" cy="18" r="5" fill="#ec4899" opacity="0.9"/><circle cx="47" cy="18" r="5" fill="#ec4899" opacity="0.9"/><path d="M 24 21 L 27 12 L 32 19 L 37 12 L 40 21" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
        ${isHyper ? `<path d="M 16 10 L 22 24 M 48 10 L 42 24" stroke="#1e293b" stroke-width="4.5" stroke-linecap="round"/>` : ''}
        <rect x="4" y="29" width="56" height="6" fill="#0f172a"/>
        <circle cx="32" cy="32" r="9" fill="#0f172a"/>
        <circle cx="32" cy="32" r="5.5" fill="${isMaster ? '#f0abfc' : '#ffffff'}"/>
        <circle cx="22" cy="15" r="3" fill="#ffffff" opacity="0.4"/>
      </svg>
    `;
  }

  function renderCompanionSVG(speciesId, stageIndex, sizePx = 112) {
    const sp = COMPANION_SPECIES[speciesId] || COMPANION_SPECIES.pyrox;
    const c1 = sp.color, c2 = sp.accent, s = Math.max(0, Math.min(3, stageIndex));
    const gid = `cg_${speciesId}_${s}_${sizePx}`;

    // SPECIAL ICONIC ULTRA-BADASS MEWTWO SVG
    if (speciesId === 'mewtwo') {
      return `
        <svg viewBox="0 0 140 140" width="${sizePx}" height="${sizePx}" class="creature-float shrink-0" role="img" aria-label="Mewtwo Légendaire">
          <defs>
            <radialGradient id="${gid}_aura" cx="50%" cy="48%" r="50%">
              <stop offset="0%" stop-color="#c084fc" stop-opacity="0.58"/>
              <stop offset="55%" stop-color="#9333ea" stop-opacity="0.22"/>
              <stop offset="100%" stop-color="#9333ea" stop-opacity="0"/>
            </radialGradient>
            <linearGradient id="${gid}_body" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#f3e8ff"/>
              <stop offset="55%" stop-color="#d8b4fe"/>
              <stop offset="100%" stop-color="#a855f7"/>
            </linearGradient>
            <linearGradient id="${gid}_tail" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#a855f7"/>
              <stop offset="100%" stop-color="#6b21a8"/>
            </linearGradient>
          </defs>
          <!-- Deep Psychic Aura & Orbiting Rings -->
          <circle cx="70" cy="70" r="62" fill="url(#${gid}_aura)" class="svg-aura"/>
          <g class="svg-orbit">
            <ellipse cx="70" cy="70" rx="54" ry="18" fill="none" stroke="#e879f9" stroke-width="1.6" stroke-dasharray="10 6" opacity="0.7" transform="rotate(-24 70 70)"/>
            <circle cx="118" cy="52" r="4.5" fill="#f0abfc"/>
            <circle cx="22" cy="88" r="3.8" fill="#c084fc"/>
          </g>
          <g class="svg-orbit-rev">
            <ellipse cx="70" cy="70" rx="48" ry="14" fill="none" stroke="#a855f7" stroke-width="1.2" stroke-dasharray="6 8" opacity="0.6" transform="rotate(28 70 70)"/>
          </g>
          <!-- Iconic Long Sweeping Psychic Tail -->
          <path d="M 74 96 C 102 108, 126 88, 120 56 C 117 42, 106 34, 102 42 C 110 52, 110 78, 92 88 C 84 92, 78 90, 74 88 Z" fill="url(#${gid}_tail)" stroke="#3b0764" stroke-width="1.4"/>
          <!-- Levitating Shadow -->
          <ellipse cx="70" cy="128" rx="22" ry="4.5" fill="#a855f7" opacity="0.35"/>
          <!-- Sleek Muscular Legs -->
          <path d="M 56 88 Q 48 102 54 117 L 62 117 Q 60 102 65 92 Z" fill="url(#${gid}_body)" stroke="#4c1d95" stroke-width="1.2"/>
          <path d="M 84 88 Q 92 102 86 117 L 78 117 Q 80 102 75 92 Z" fill="url(#${gid}_body)" stroke="#4c1d95" stroke-width="1.2"/>
          <!-- Lower Purple Pelvis / Abdomen -->
          <path d="M 55 76 Q 70 84 85 76 L 83 93 Q 70 99 57 93 Z" fill="url(#${gid}_tail)"/>
          <!-- Sculpted Upper Torso & Chest Plate -->
          <path d="M 54 53 Q 70 48 86 53 L 82 78 Q 70 83 58 78 Z" fill="url(#${gid}_body)" stroke="#4c1d95" stroke-width="1.2"/>
          <path d="M 58 57 Q 70 64 82 57 L 79 70 Q 70 74 61 70 Z" fill="#f5f3ff" opacity="0.85"/>
          <!-- Iconic Neck Psychic Tube -->
          <path d="M 70 42 C 82 40, 88 48, 84 55" fill="none" stroke="#e9d5ff" stroke-width="4" stroke-linecap="round"/>
          <!-- Arms & Glowing Psychic Energy Sphere in Hand -->
          <path d="M 54 55 L 36 68 L 42 74 L 57 64 Z" fill="url(#${gid}_body)" stroke="#4c1d95" stroke-width="1.1"/>
          <path d="M 86 55 L 104 64 L 98 71 L 83 63 Z" fill="url(#${gid}_body)" stroke="#4c1d95" stroke-width="1.1"/>
          <circle cx="34" cy="70" r="8.5" fill="#e879f9" opacity="0.85" class="svg-aura"/>
          <circle cx="34" cy="70" r="4.5" fill="#ffffff"/>
          <!-- Sleek Head & Sharp Cat-like Psychic Horns/Ears -->
          <path d="M 57 30 L 50 14 L 64 25 Z M 83 30 L 90 14 L 76 25 Z" fill="url(#${gid}_body)" stroke="#4c1d95" stroke-width="1.2"/>
          <path d="M 55 34 Q 70 22 85 34 Q 86 48 70 50 Q 54 48 55 34 Z" fill="url(#${gid}_body)" stroke="#4c1d95" stroke-width="1.2"/>
          ${s >= 2 ? `<path d="M 70 23 Q 84 10 96 18" fill="none" stroke="#f0abfc" stroke-width="3.2" stroke-linecap="round"/>` : ''}
          <!-- Fierce Piercing Glowing Eyes -->
          <polygon points="58,36 67,39 60,41" fill="#c026d3"/>
          <polygon points="82,36 73,39 80,41" fill="#c026d3"/>
          <circle cx="62.5" cy="38.5" r="1.4" fill="#ffffff"/>
          <circle cx="77.5" cy="38.5" r="1.4" fill="#ffffff"/>
        </svg>
      `;
    }

    // ULTRA-BADASS LAYERED ARTWORK FOR ALL OTHER 9 COLLECTIBLE CREATURES
    const isWinged = s >= 2 || ['drakonyx', 'valkyrion', 'kaiserox'].includes(speciesId);
    const isCrowned = s >= 3 || ['valkyrion', 'kaiserox'].includes(speciesId);
    const isBeast = ['umbrak', 'voltax'].includes(speciesId);
    const isTitan = ['ferrox', 'goliathor', 'cryorex'].includes(speciesId);
    const bodyScale = 0.86 + s * 0.055;

    const wingPath = speciesId === 'valkyrion'
      ? `M 42 64 L 6 32 L 16 58 L 8 72 L 42 78 Z M 98 64 L 134 32 L 124 58 L 132 72 L 98 78 Z`
      : speciesId === 'drakonyx' || speciesId === 'kaiserox'
      ? `M 44 68 L 6 36 L 14 68 L 28 76 L 44 82 Z M 96 68 L 134 36 L 126 68 L 112 76 L 96 82 Z`
      : `M 40 68 L 10 42 L 22 66 L 38 76 Z M 100 68 L 130 42 L 118 66 L 102 76 Z`;

    const tailPath = speciesId === 'pyrox' || speciesId === 'goliathor'
      ? `<path d="M 92 94 Q 120 84 116 56 Q 106 68 100 62 Q 108 78 90 88 Z" fill="${c2}" stroke="#0b0e13" stroke-width="1.2"/>`
      : speciesId === 'voltax' || speciesId === 'kaiserox'
      ? `<path d="M 92 92 L 116 76 L 106 76 L 126 54 L 100 72 L 109 72 Z" fill="${c2}" stroke="#0b0e13" stroke-width="1.2"/>`
      : `<path d="M 90 92 Q 118 96 122 72 L 108 78 Q 106 88 88 86 Z" fill="${c2}" stroke="#0b0e13" stroke-width="1.2"/>`;

    const hornsPath = isBeast
      ? `<path d="M 52 38 L 38 14 L 61 31 Z M 88 38 L 102 14 L 79 31 Z" fill="${c2}" stroke="#0b0e13" stroke-width="1.3"/>`
      : isTitan
      ? `<path d="M 50 40 L 36 22 L 56 32 Z M 90 40 L 104 22 L 84 32 Z" fill="${c2}" stroke="#0b0e13" stroke-width="1.3"/>`
      : `<path d="M 52 37 L 40 16 L 62 32 Z M 88 37 L 100 16 L 78 32 Z" fill="${c2}" stroke="#0b0e13" stroke-width="1.3"/>`;

    return `
      <svg viewBox="0 0 140 140" width="${sizePx}" height="${sizePx}" class="creature-float shrink-0" role="img" aria-label="${esc(sp.stages[s]?.name || sp.id)}">
        <defs>
          <radialGradient id="${gid}_a" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="${c1}" stop-opacity="0.46"/>
            <stop offset="65%" stop-color="${c2}" stop-opacity="0.12"/>
            <stop offset="100%" stop-color="${c1}" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="${gid}_b" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="${c2}"/>
            <stop offset="38%" stop-color="${c1}"/>
            <stop offset="100%" stop-color="#0f172a"/>
          </linearGradient>
        </defs>
        <!-- Pulsing Elemental Aura -->
        <circle cx="70" cy="72" r="${52 + s * 4}" fill="url(#${gid}_a)" class="svg-aura"/>
        ${s >= 2 || sp.rarity === 'mythic' ? `
          <g class="svg-orbit">
            <circle cx="70" cy="70" r="56" fill="none" stroke="${c2}" stroke-width="1.3" stroke-dasharray="9 9" opacity="0.48"/>
            <circle cx="126" cy="70" r="3.5" fill="${c2}"/>
          </g>
        ` : ''}
        <!-- Badass Wings -->
        ${isWinged ? `<path d="${wingPath}" fill="${c2}" stroke="#0b0e13" stroke-width="1.5" opacity="0.92"/>` : ''}
        <!-- Crown / Halo at Apex -->
        ${isCrowned ? `<path d="M 52 22 L 58 8 L 70 19 L 82 8 L 88 22 L 83 28 L 57 28 Z" fill="${c2}" stroke="#0b0e13" stroke-width="1.2"/>` : ''}

        <g transform="translate(70,76) scale(${bodyScale}) translate(-70,-76)">
          <ellipse cx="70" cy="119" rx="30" ry="6" fill="#000000" opacity="0.32"/>
          ${tailPath}
          <!-- Armored Legs -->
          <path d="M 50 94 L 64 94 L 62 115 L 48 115 Z" fill="url(#${gid}_b)" stroke="#0b0e13" stroke-width="1.4"/>
          <path d="M 76 94 L 90 94 L 92 115 L 78 115 Z" fill="url(#${gid}_b)" stroke="#0b0e13" stroke-width="1.4"/>
          <!-- Muscular V-Taper Torso -->
          <path d="M ${38 - s * 2} 58 L 70 ${48 - s} L ${102 + s * 2} 58 L ${90 + s} 100 L 70 106 L ${50 - s} 100 Z" fill="url(#${gid}_b)" stroke="#0b0e13" stroke-width="1.6"/>
          <!-- Chest Armor & Glowing Core -->
          <path d="M 52 64 L 70 59 L 88 64 L 82 91 L 70 96 L 58 91 Z" fill="#0f172a" opacity="0.88"/>
          <polygon points="70,66 78,75 70,86 62,75" fill="${c2}"/>
          <polygon points="70,70 74,75 70,81 66,75" fill="#ffffff" opacity="0.85"/>
          <!-- Spiked Pauldrons -->
          ${s >= 1 || isTitan ? `
            <polygon points="${38 - s * 2},56 ${24 - s * 2},64 ${36 - s},76 ${48},68" fill="${c2}" stroke="#0b0e13" stroke-width="1.3"/>
            <polygon points="${102 + s * 2},56 ${116 + s * 2},64 ${104 + s},76 ${92},68" fill="${c2}" stroke="#0b0e13" stroke-width="1.3"/>
          ` : ''}
          <!-- Gauntlet Arms -->
          <path d="M ${30 - s * 2} 68 L ${42 - s} 68 L ${40 - s} 95 L ${26 - s * 2} 92 Z" fill="url(#${gid}_b)" stroke="#0b0e13" stroke-width="1.4"/>
          <path d="M ${98 + s} 68 L ${110 + s * 2} 68 L ${114 + s * 2} 92 L ${100 + s} 95 Z" fill="url(#${gid}_b)" stroke="#0b0e13" stroke-width="1.4"/>
          <!-- Fierce Armored Head & Horns -->
          ${s >= 1 || sp.rarity !== 'starter' ? hornsPath : `<polygon points="65,33 70,19 75,33" fill="${c2}" stroke="#0b0e13" stroke-width="1.2"/>`}
          <path d="M 48 36 L 70 28 L 92 36 L 88 60 L 70 66 L 52 60 Z" fill="url(#${gid}_b)" stroke="#0b0e13" stroke-width="1.5"/>
          <!-- Glowing Visor / Eyes -->
          <polygon points="54,44 67,48 56,51" fill="#ffffff"/>
          <polygon points="86,44 73,48 84,51" fill="#ffffff"/>
          <circle cx="60" cy="47.5" r="1.8" fill="${c2}"/>
          <circle cx="80" cy="47.5" r="1.8" fill="${c2}"/>
          <!-- Jaw / Visor Plate -->
          <path d="M 60 57 L 70 61 L 80 57" fill="none" stroke="${c2}" stroke-width="2" stroke-linecap="round"/>
        </g>
      </svg>
    `;
  }

  // ============================================================
  // DEFAULT CATALOG (USER'S 13 REAL MACHINES + 48 EXERCISES)
  // ============================================================
  function createDefaultEquipment() {
    return [
      { id: 'eq_smith', name: 'Smith Machine (Barre guidée) + Banc inclinable', category: 'Machines guidées & Smith', loadType: 'guided', stepKg: 2.5, available: true, seatNote: 'Incliné 30° haut de pecs, plat couché, squat & rowing lourd.', photo: null },
      { id: 'eq_inspire', name: 'Double Poulie Vis-à-Vis INSPIRE', category: 'Poulies & Câbles', loadType: 'cable', stepKg: 2.5, available: true, seatNote: 'Écartés 3 angles, pullover dos, tirages, bras & woodchopper.', photo: null },
      { id: 'eq_multigym', name: 'Station Multifonction (Pec-Deck / Tirage / Leg Ext)', category: 'Machines guidées & Smith', loadType: 'guided', stepKg: 5, available: true, seatNote: 'Presse pecs, Pec-Deck, poulie haute/basse et Leg Extension.', photo: null },
      { id: 'eq_bh_tower', name: 'Chaise Romaine BH (Tractions / Dips / Abdos)', category: 'Poids du corps & Core', loadType: 'bodyweight', stepKg: 2.5, available: true, seatNote: 'Tractions V-taper, Dips pecs penchés, relevés de jambes.', photo: null },
      { id: 'eq_abcoaster', name: 'AbCoaster (Abdos sur rail courbé)', category: 'Poids du corps & Core', loadType: 'bodyweight', stepKg: 2.5, available: true, seatNote: 'Siège face (droit) ou pivoté (obliques). Disques possibles sur les côtés.', photo: null },
      { id: 'eq_hyperext', name: 'Banc à Lombaires 45° (Hyperextension)', category: 'Poids du corps & Core', loadType: 'bodyweight', stepKg: 2.5, available: true, seatNote: 'Coussins sous les hanches pour renforcer lombaires & fessiers.', photo: null },
      { id: 'eq_swissball', name: 'Poids du corps / Tapis / Swiss Ball', category: 'Poids du corps & Core', loadType: 'bodyweight', stepKg: 2.5, available: true, seatNote: 'Gainage, pompes et leg curl ischios au ballon.', photo: null },
      { id: 'eq_treadmill', name: 'Tapis de course LAROQ (GTS9-LED)', category: 'Cardio', loadType: 'cardio', stepKg: 0.5, available: true, seatNote: 'Inclinaison jusqu’à 15% (ex : 6,0 km/h @ 15%).', photo: null },
      { id: 'eq_stair', name: 'Escalier / Stair Climber', category: 'Cardio', loadType: 'cardio', stepKg: 1, available: true, seatNote: 'Cardio + fessiers/cuisses sans tenir les barres.', photo: null },
      { id: 'eq_concept2', name: 'Rameur Concept2', category: 'Cardio', loadType: 'cardio', stepKg: 1, available: true, seatNote: 'Damper 4–6, renforce endurance du dos et souffle.', photo: null },
      { id: 'eq_elliptical', name: 'Vélo Elliptique LAROQ', category: 'Cardio', loadType: 'cardio', stepKg: 1, available: true, seatNote: 'Récupération active sans impact.', photo: null },
      { id: 'eq_bike', name: 'Vélo de Biking CARE (Spinning)', category: 'Cardio', loadType: 'cardio', stepKg: 1, available: true, seatNote: 'Endurance ou fractionné.', photo: null },
      { id: 'eq_vibplate', name: 'Plateforme Vibrante (KineSlim)', category: 'Récup & Mobilité', loadType: 'recovery', stepKg: 1, available: true, seatNote: 'Échauffement, gainage vibrant ou récup.', photo: null }
    ];
  }

  function createDefaultExercises() {
    return [
      { id: 'ex_smith_incline', name: 'Développé incliné 30° (Smith Machine)', muscle: 'Pectoraux', subzone: 'Haut de pecs', equipmentId: 'eq_smith', type: 'weighted', defaultRestSec: 120, cue: 'Banc 30°, descente 2–3s jusqu’en haut des pecs, omoplates serrées' },
      { id: 'ex_smith_bench', name: 'Développé couché (Smith Machine)', muscle: 'Pectoraux', subzone: 'Masse globale', equipmentId: 'eq_smith', type: 'weighted', defaultRestSec: 120, cue: 'Banc plat centré, cage thoracique haute' },
      { id: 'ex_multi_press', name: 'Presse pectoraux assise (Station)', muscle: 'Pectoraux', subzone: 'Épaisseur', equipmentId: 'eq_multigym', type: 'weighted', defaultRestSec: 90, cue: 'Épaules basses, contraction volontaire des pecs' },
      { id: 'ex_bh_dips', name: 'Dips buste penché (Chaise BH)', muscle: 'Pectoraux', subzone: 'Bas & volume', equipmentId: 'eq_bh_tower', type: 'bodyweight', defaultRestSec: 105, cue: 'Buste incliné ~30° vers l’avant pour cibler pecs massifs' },
      { id: 'ex_pec_deck', name: 'Pec Deck / Butterfly (Station)', muscle: 'Pectoraux', subzone: 'Milieu & congestion', equipmentId: 'eq_multigym', type: 'weighted', defaultRestSec: 75, cue: 'Pause 1s en contraction maximale devant le sternum' },
      { id: 'ex_inspire_fly_low', name: 'Écartés poulies basses vers haut (INSPIRE)', muscle: 'Pectoraux', subzone: 'Haut de pecs', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Ramène vers les clavicules, tension constante' },
      { id: 'ex_inspire_fly', name: 'Écartés poulies vis-à-vis milieu (INSPIRE)', muscle: 'Pectoraux', subzone: 'Milieu pecs', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Étirement maîtrisé et convergence complète' },
      { id: 'ex_inspire_fly_high', name: 'Écartés poulies hautes vers bas (INSPIRE)', muscle: 'Pectoraux', subzone: 'Bas de pecs', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Croise légèrement devant le bas du nombril' },
      { id: 'ex_inspire_press', name: 'Développé convergent debout poulies (INSPIRE)', muscle: 'Pectoraux', subzone: 'Convergence', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 75, cue: 'Rapproche les poignées en fin de poussée' },
      { id: 'ex_pushups', name: 'Pompes amplitude complète (Poignées BH)', muscle: 'Pectoraux', subzone: 'Finisher', equipmentId: 'eq_swissball', type: 'bodyweight', defaultRestSec: 60, cue: 'Finition jusqu’à l’échec technique' },

      { id: 'ex_bh_pullups', name: 'Tractions pronation large (Chaise BH)', muscle: 'Dos', subzone: 'Largeur V-taper', equipmentId: 'eq_bh_tower', type: 'bodyweight', defaultRestSec: 120, cue: 'Abaisse les épaules puis tire les coudes vers les hanches' },
      { id: 'ex_bh_chinups', name: 'Tractions supination (Chaise BH)', muscle: 'Dos', subzone: 'Dorsal & Biceps', equipmentId: 'eq_bh_tower', type: 'bodyweight', defaultRestSec: 120, cue: 'Amplitude complète, poitrine vers la barre' },
      { id: 'ex_multi_latpull', name: 'Tirage vertical poitrine (Station)', muscle: 'Dos', subzone: 'Largeur', equipmentId: 'eq_multigym', type: 'weighted', defaultRestSec: 90, cue: 'Barre aux clavicules, contrôle 2s en remontant' },
      { id: 'ex_inspire_lat', name: 'Tirage vertical unilatéral à genoux (INSPIRE)', muscle: 'Dos', subzone: 'Grand dorsal', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 75, cue: 'Un bras à la fois, coude collé à la hanche' },
      { id: 'ex_inspire_pullover', name: 'Pullover bras tendus poulie haute (INSPIRE)', muscle: 'Dos', subzone: 'Isolation dorsal', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Tire vers les cuisses bras quasi tendus — isolation pure !' },
      { id: 'ex_smith_row', name: 'Rowing buste penché lourd (Smith Machine)', muscle: 'Dos', subzone: 'Épaisseur totale', equipmentId: 'eq_smith', type: 'weighted', defaultRestSec: 105, cue: 'Dos plat à 45°, tire vers le bas du ventre' },
      { id: 'ex_inspire_row', name: 'Tirage horizontal bilatéral poulies (INSPIRE)', muscle: 'Dos', subzone: 'Épaisseur milieu', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 90, cue: 'Étire les omoplates devant, serre fort 1s derrière' },
      { id: 'ex_inspire_1arm_row', name: 'Rowing unilatéral poulie (INSPIRE)', muscle: 'Dos', subzone: 'Épaisseur & symétrie', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Tire le coude vers la hanche, contrôle l’étirement' },
      { id: 'ex_multi_lowrow', name: 'Rowing assis poulie basse (Station)', muscle: 'Dos', subzone: 'Épaisseur', equipmentId: 'eq_multigym', type: 'weighted', defaultRestSec: 90, cue: 'Poitrine sortie, coudes serrés au corps' },
      { id: 'ex_smith_shrugs', name: 'Shrugs trapèzes (Smith Machine)', muscle: 'Dos', subzone: 'Trapèzes sup.', equipmentId: 'eq_smith', type: 'weighted', defaultRestSec: 60, cue: 'Monte verticalement, bloque 1s en haut' },

      { id: 'ex_abcoaster_front', name: 'AbCoaster — Crunch glissé droit', muscle: 'Abdos & Lombaires', subzone: 'Grand droit', equipmentId: 'eq_abcoaster', type: 'bodyweight', defaultRestSec: 60, cue: 'Enroule le bassin vers les côtes sans tirer avec les bras' },
      { id: 'ex_abcoaster_oblique', name: 'AbCoaster — Obliques (siège pivoté)', muscle: 'Abdos & Lombaires', subzone: 'Obliques', equipmentId: 'eq_abcoaster', type: 'bodyweight', defaultRestSec: 60, cue: 'Contrôle total sur le rail, alterne gauche et droite' },
      { id: 'ex_bh_legraise', name: 'Relevés de jambes / genoux (Chaise BH)', muscle: 'Abdos & Lombaires', subzone: 'Bas des abdos', equipmentId: 'eq_bh_tower', type: 'bodyweight', defaultRestSec: 60, cue: 'Enroule le bas du dos en haut, zéro balancier' },
      { id: 'ex_inspire_woodchop', name: 'Woodchopper / Rotation poulie (INSPIRE)', muscle: 'Abdos & Lombaires', subzone: 'Obliques & gainage', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Rotation puissante et contrôlée du tronc' },
      { id: 'ex_inspire_crunch', name: 'Crunch poulie haute à genoux (INSPIRE)', muscle: 'Abdos & Lombaires', subzone: 'Abdos chargés', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Hanches fixes, enroule la colonne en expirant fort' },
      { id: 'ex_hyperext_back', name: 'Extensions lombaires 45° (Banc lombaire)', muscle: 'Abdos & Lombaires', subzone: 'Lombaires & posture', equipmentId: 'eq_hyperext', type: 'bodyweight', defaultRestSec: 60, cue: 'Monte jusqu’à l’alignement, contracte dos & fessiers' },
      { id: 'ex_vib_plank', name: 'Gainage planche (Sol / Plateforme vibrante)', muscle: 'Abdos & Lombaires', subzone: 'Transverse', equipmentId: 'eq_vibplate', type: 'cardio', defaultRestSec: 45, cue: 'Durée en min — corps ultra gainé', metricLabel: 'Intensité', durationLabel: 'Durée (min)' },

      { id: 'ex_smith_squat', name: 'Squat guidé (Smith Machine)', muscle: 'Jambes', subzone: 'Quadriceps & Fessiers', equipmentId: 'eq_smith', type: 'weighted', defaultRestSec: 120, cue: 'Pieds légèrement avancés, amplitude complète' },
      { id: 'ex_smith_rdl', name: 'Soulevé de terre jambes tendues (Smith)', muscle: 'Jambes', subzone: 'Ischios & Fessiers', equipmentId: 'eq_smith', type: 'weighted', defaultRestSec: 105, cue: 'Hanches vers l’arrière, fort étirement ischios' },
      { id: 'ex_multi_legext', name: 'Leg Extension (Station)', muscle: 'Jambes', subzone: 'Quadriceps', equipmentId: 'eq_multigym', type: 'weighted', defaultRestSec: 75, cue: 'Pause 1s jambe tendue, descente 2s' },
      { id: 'ex_smith_lunge', name: 'Fentes bulgares / statiques (Smith)', muscle: 'Jambes', subzone: 'Unilatéral', equipmentId: 'eq_smith', type: 'weighted', defaultRestSec: 90, cue: 'Pied arrière sur le banc, buste droit' },
      { id: 'ex_smith_hipthrust', name: 'Hip Thrust sur banc (Smith Machine)', muscle: 'Jambes', subzone: 'Fessiers', equipmentId: 'eq_smith', type: 'weighted', defaultRestSec: 90, cue: 'Manchon mousse sur la barre, pause 1s en haut' },
      { id: 'ex_smith_calves', name: 'Mollets debout (Smith Machine)', muscle: 'Jambes', subzone: 'Mollets', equipmentId: 'eq_smith', type: 'weighted', defaultRestSec: 60, cue: 'Pause 1s en bas et en pointe' },
      { id: 'ex_swiss_legcurl', name: 'Leg Curl ischios (Swiss Ball)', muscle: 'Jambes', subzone: 'Ischios', equipmentId: 'eq_swissball', type: 'bodyweight', defaultRestSec: 60, cue: 'Hanches levées, ramène le ballon avec les talons' },

      { id: 'ex_inspire_latraise', name: 'Élévations latérales poulie basse (INSPIRE)', muscle: 'Épaules', subzone: 'Largeur', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Tension constante pour élargir la silhouette' },
      { id: 'ex_inspire_facepull', name: 'Face Pull poulie haute (INSPIRE)', muscle: 'Épaules', subzone: 'Santé & arrière', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Rotation externe vers le front' },
      { id: 'ex_smith_ohp', name: 'Développé militaire assis (Smith Machine)', muscle: 'Épaules', subzone: 'Global', equipmentId: 'eq_smith', type: 'weighted', defaultRestSec: 90, cue: 'Banc 75–80°, abdos gainés' },
      { id: 'ex_inspire_reardelt', name: 'Oiseau croisé poulies hautes (INSPIRE)', muscle: 'Épaules', subzone: 'Deltoïde post.', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Ouvre en croix sans hausser les épaules' },

      { id: 'ex_inspire_curl', name: 'Curl biceps poulie basse (INSPIRE)', muscle: 'Biceps', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Coudes fixes, tension continue' },
      { id: 'ex_inspire_bayesian', name: 'Curl Bayesian dos à la poulie (INSPIRE)', muscle: 'Biceps', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Fort étirement en bas, montée contrôlée' },
      { id: 'ex_inspire_pushdown', name: 'Extension triceps poulie haute (INSPIRE)', muscle: 'Triceps', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Coudes collés au buste' },
      { id: 'ex_inspire_overhead', name: 'Extension triceps au-dessus tête (INSPIRE)', muscle: 'Triceps', equipmentId: 'eq_inspire', type: 'weighted', defaultRestSec: 60, cue: 'Étire la longue portion du triceps' },
      { id: 'ex_multi_triceps', name: 'Pushdown triceps barre haute (Station)', muscle: 'Triceps', equipmentId: 'eq_multigym', type: 'weighted', defaultRestSec: 60, cue: 'Avant-bras seuls en mouvement' },

      { id: 'ex_tread_incline', name: 'Marche inclinée (Tapis LAROQ 15%)', muscle: 'Cardio', equipmentId: 'eq_treadmill', type: 'cardio', defaultRestSec: 60, cue: 'Inclinaison 15% à 6,0 km/h sans tenir les poignées', metricLabel: 'Vitesse (km/h)', durationLabel: 'Durée (min)' },
      { id: 'ex_stair_climb', name: 'Montée d’escaliers (Stair Climber)', muscle: 'Cardio', equipmentId: 'eq_stair', type: 'cardio', defaultRestSec: 60, cue: 'Posture droite, augmente niveau ou durée', metricLabel: 'Niveau', durationLabel: 'Durée (min)' },
      { id: 'ex_concept2_row', name: 'Rameur Endurance / 2000m (Concept2)', muscle: 'Cardio', equipmentId: 'eq_concept2', type: 'cardio', defaultRestSec: 90, cue: 'Cardio + endurance dos', metricLabel: 'Watts / Niv', durationLabel: 'Durée (min)' },
      { id: 'ex_elliptical_z2', name: 'Elliptique Zone 2 (LAROQ)', muscle: 'Cardio', equipmentId: 'eq_elliptical', type: 'cardio', defaultRestSec: 60, cue: 'Récup active sans impact', metricLabel: 'Niveau', durationLabel: 'Durée (min)' },
      { id: 'ex_bike_care', name: 'Vélo Biking / Spinning (CARE)', muscle: 'Cardio', equipmentId: 'eq_bike', type: 'cardio', defaultRestSec: 60, cue: 'Endurance ou fractionné', metricLabel: 'Résistance', durationLabel: 'Durée (min)' }
    ];
  }

  function createDefaultTemplates() {
    return [
      {
        id: 'tpl_pecs_abdos_a', daySlot: 1, tag: '🔥 HARD Pecs + Abdos', name: 'Pecs Massifs A + Abdos Acier (Triceps léger)', focus: 'Haut de pecs Smith, Dips BH, AbCoaster & finition triceps',
        exercises: [
          { exerciseId: 'ex_smith_incline', targetSets: 4, repMin: 6, repMax: 10, restSec: 120 },
          { exerciseId: 'ex_smith_bench', targetSets: 4, repMin: 8, repMax: 12, restSec: 120 },
          { exerciseId: 'ex_bh_dips', targetSets: 3, repMin: 8, repMax: 12, restSec: 105 },
          { exerciseId: 'ex_inspire_fly_low', targetSets: 3, repMin: 12, repMax: 15, restSec: 60 },
          { exerciseId: 'ex_abcoaster_front', targetSets: 4, repMin: 15, repMax: 20, restSec: 60 },
          { exerciseId: 'ex_inspire_pushdown', targetSets: 2, repMin: 10, repMax: 14, restSec: 60 },
          { exerciseId: 'ex_inspire_crunch', targetSets: 3, repMin: 12, repMax: 16, restSec: 60 }
        ]
      },
      {
        id: 'tpl_dos_abdos_a', daySlot: 2, tag: '🔥 HARD Dos + Abdos', name: 'Dos Largeur V-Taper A + Core (Biceps léger)', focus: 'Tractions BH, Tirage vertical, Pullover INSPIRE & Relevés jambes',
        exercises: [
          { exerciseId: 'ex_bh_pullups', targetSets: 4, repMin: 6, repMax: 10, restSec: 120 },
          { exerciseId: 'ex_multi_latpull', targetSets: 4, repMin: 8, repMax: 12, restSec: 90 },
          { exerciseId: 'ex_inspire_row', targetSets: 3, repMin: 10, repMax: 12, restSec: 90 },
          { exerciseId: 'ex_inspire_pullover', targetSets: 3, repMin: 12, repMax: 16, restSec: 60 },
          { exerciseId: 'ex_bh_legraise', targetSets: 4, repMin: 12, repMax: 16, restSec: 60 },
          { exerciseId: 'ex_inspire_bayesian', targetSets: 2, repMin: 10, repMax: 14, restSec: 60 },
          { exerciseId: 'ex_inspire_facepull', targetSets: 3, repMin: 15, repMax: 20, restSec: 60 }
        ]
      },
      {
        id: 'tpl_jambes_intense', daySlot: 3, tag: '⚡ INTENSE Jambes + Core', name: 'Jambes Intenses + Obliques & Lombaires', focus: 'Squat & RDL Smith, Leg Ext Station, AbCoaster obliques & 45°',
        exercises: [
          { exerciseId: 'ex_smith_squat', targetSets: 4, repMin: 8, repMax: 12, restSec: 120 },
          { exerciseId: 'ex_smith_rdl', targetSets: 4, repMin: 8, repMax: 12, restSec: 105 },
          { exerciseId: 'ex_multi_legext', targetSets: 3, repMin: 12, repMax: 15, restSec: 75 },
          { exerciseId: 'ex_abcoaster_oblique', targetSets: 3, repMin: 15, repMax: 20, restSec: 60 },
          { exerciseId: 'ex_smith_lunge', targetSets: 3, repMin: 10, repMax: 12, restSec: 90 },
          { exerciseId: 'ex_hyperext_back', targetSets: 3, repMin: 12, repMax: 15, restSec: 60 },
          { exerciseId: 'ex_smith_calves', targetSets: 3, repMin: 12, repMax: 16, restSec: 60 }
        ]
      },
      {
        id: 'tpl_pecs_b', daySlot: 4, tag: '🔥 HARD Pecs B + Épaules', name: 'Pecs Congestion B + Épaules Middle & Abdos', focus: 'Presse Station, Incliné Smith, Pec-Deck, INSPIRE & Épaules',
        exercises: [
          { exerciseId: 'ex_multi_press', targetSets: 4, repMin: 10, repMax: 14, restSec: 90 },
          { exerciseId: 'ex_smith_incline', targetSets: 3, repMin: 10, repMax: 12, restSec: 90 },
          { exerciseId: 'ex_pec_deck', targetSets: 3, repMin: 12, repMax: 16, restSec: 75 },
          { exerciseId: 'ex_inspire_fly_high', targetSets: 3, repMin: 12, repMax: 16, restSec: 60 },
          { exerciseId: 'ex_inspire_latraise', targetSets: 3, repMin: 14, repMax: 18, restSec: 60 },
          { exerciseId: 'ex_inspire_woodchop', targetSets: 3, repMin: 12, repMax: 16, restSec: 60 },
          { exerciseId: 'ex_multi_triceps', targetSets: 2, repMin: 12, repMax: 15, restSec: 60 }
        ]
      },
      {
        id: 'tpl_dos_b', daySlot: 5, tag: '🔥 HARD Dos B + Bras', name: 'Dos Épaisseur B + Bras Middle & Lombaires', focus: 'Rowing lourd Smith, Tirage bas, Unilatéral INSPIRE & Bras',
        exercises: [
          { exerciseId: 'ex_smith_row', targetSets: 4, repMin: 8, repMax: 12, restSec: 105 },
          { exerciseId: 'ex_multi_lowrow', targetSets: 3, repMin: 10, repMax: 12, restSec: 90 },
          { exerciseId: 'ex_inspire_lat', targetSets: 3, repMin: 10, repMax: 14, restSec: 75 },
          { exerciseId: 'ex_inspire_1arm_row', targetSets: 3, repMin: 10, repMax: 14, restSec: 60 },
          { exerciseId: 'ex_inspire_curl', targetSets: 3, repMin: 10, repMax: 14, restSec: 60 },
          { exerciseId: 'ex_inspire_overhead', targetSets: 2, repMin: 10, repMax: 14, restSec: 60 },
          { exerciseId: 'ex_hyperext_back', targetSets: 3, repMin: 12, repMax: 15, restSec: 60 }
        ]
      },
      {
        id: 'tpl_rappel_hard', daySlot: 6, tag: '🔥 Rappel Pecs/Dos/Abdos', name: 'Rappel Pump Pecs / Dos / Abdos + Bras léger', focus: 'Tension continue zéro fatigue nerveuse — idéal 35–60 min',
        exercises: [
          { exerciseId: 'ex_inspire_fly', targetSets: 3, repMin: 12, repMax: 16, restSec: 60 },
          { exerciseId: 'ex_inspire_pullover', targetSets: 3, repMin: 12, repMax: 16, restSec: 60 },
          { exerciseId: 'ex_abcoaster_front', targetSets: 4, repMin: 16, repMax: 22, restSec: 60 },
          { exerciseId: 'ex_inspire_reardelt', targetSets: 3, repMin: 14, repMax: 18, restSec: 60 },
          { exerciseId: 'ex_inspire_curl', targetSets: 2, repMin: 12, repMax: 15, restSec: 60 },
          { exerciseId: 'ex_inspire_pushdown', targetSets: 2, repMin: 12, repMax: 15, restSec: 60 }
        ]
      },
      {
        id: 'tpl_cardio_core', daySlot: 7, tag: '❤️ Cardio & Abdos (J7)', name: 'Cardio Métabolique & Core (Récup Active)', focus: 'Tapis LAROQ 15%, Stair Climber, Concept2 & Abdos',
        exercises: [
          { exerciseId: 'ex_tread_incline', targetSets: 1, repMin: 20, repMax: 30, restSec: 60 },
          { exerciseId: 'ex_abcoaster_oblique', targetSets: 3, repMin: 15, repMax: 20, restSec: 60 },
          { exerciseId: 'ex_stair_climb', targetSets: 1, repMin: 10, repMax: 15, restSec: 60 },
          { exerciseId: 'ex_vib_plank', targetSets: 2, repMin: 1.5, repMax: 2, restSec: 45 },
          { exerciseId: 'ex_concept2_row', targetSets: 1, repMin: 10, repMax: 15, restSec: 60 }
        ]
      }
    ];
  }

  function createDefaultGoals() {
    return [
      { id: 'goal_incline', title: 'Développé incliné Smith → 70 kg (1RM est.)', exerciseId: 'ex_smith_incline', metric: 'e1rm', targetValue: 70, unit: 'kg', xpReward: 250 },
      { id: 'goal_pullups', title: 'Tractions pronation BH → 12 reps strictes', exerciseId: 'ex_bh_pullups', metric: 'maxReps', targetValue: 12, unit: 'reps', xpReward: 250 },
      { id: 'goal_row', title: 'Rowing buste penché Smith → 75 kg (1RM est.)', exerciseId: 'ex_smith_row', metric: 'e1rm', targetValue: 75, unit: 'kg', xpReward: 220 },
      { id: 'goal_abcoaster', title: 'AbCoaster droit → 25 reps propres', exerciseId: 'ex_abcoaster_front', metric: 'maxReps', targetValue: 25, unit: 'reps', xpReward: 180 },
      { id: 'goal_squat', title: 'Squat Smith Machine → 85 kg (1RM est.)', exerciseId: 'ex_smith_squat', metric: 'e1rm', targetValue: 85, unit: 'kg', xpReward: 220 },
      { id: 'goal_tread', title: 'Tapis LAROQ 15% → 30 min en continu', exerciseId: 'ex_tread_incline', metric: 'maxReps', targetValue: 30, unit: 'min', xpReward: 180 }
    ];
  }

  function createDemoWorkouts() {
    return [
      {
        id: 'wk_demo_1', date: isoDaysAgo(8), name: 'Pecs Massifs A + Abdos Acier (Triceps léger)', durationSec: 3300, notes: 'Première offensive contre KRAAG !', xpEarned: 260,
        exercises: [
          { exerciseId: 'ex_smith_incline', sets: [{ weight: 45, reps: 10, rpe: 8, done: true }, { weight: 45, reps: 9, rpe: 8.5, done: true }, { weight: 45, reps: 9, rpe: 9, done: true }, { weight: 45, reps: 8, rpe: 9, done: true }] },
          { exerciseId: 'ex_smith_bench', sets: [{ weight: 55, reps: 10, rpe: 8, done: true }, { weight: 55, reps: 9, rpe: 8.5, done: true }, { weight: 55, reps: 8, rpe: 9, done: true }] },
          { exerciseId: 'ex_abcoaster_front', sets: [{ weight: 0, reps: 16, rpe: 8, done: true }, { weight: 0, reps: 16, rpe: 8.5, done: true }, { weight: 0, reps: 15, rpe: 9, done: true }, { weight: 0, reps: 15, rpe: 9, done: true }] },
          { exerciseId: 'ex_inspire_pushdown', sets: [{ weight: 17.5, reps: 12, rpe: 8, done: true }, { weight: 17.5, reps: 12, rpe: 8.5, done: true }] }
        ]
      },
      {
        id: 'wk_demo_2', date: isoDaysAgo(6), name: 'Dos Largeur V-Taper A + Core (Biceps léger)', durationSec: 3180, notes: 'Tractions propres + Pullover INSPIRE.', xpEarned: 255,
        exercises: [
          { exerciseId: 'ex_bh_pullups', sets: [{ weight: 0, reps: 7, rpe: 8, done: true }, { weight: 0, reps: 7, rpe: 8.5, done: true }, { weight: 0, reps: 6, rpe: 9, done: true }] },
          { exerciseId: 'ex_multi_latpull', sets: [{ weight: 45, reps: 10, rpe: 8, done: true }, { weight: 45, reps: 10, rpe: 8.5, done: true }, { weight: 45, reps: 9, rpe: 9, done: true }] },
          { exerciseId: 'ex_inspire_pullover', sets: [{ weight: 17.5, reps: 14, rpe: 8, done: true }, { weight: 17.5, reps: 14, rpe: 8.5, done: true }, { weight: 17.5, reps: 13, rpe: 9, done: true }] },
          { exerciseId: 'ex_bh_legraise', sets: [{ weight: 0, reps: 14, rpe: 8, done: true }, { weight: 0, reps: 13, rpe: 8.5, done: true }, { weight: 0, reps: 12, rpe: 9, done: true }] },
          { exerciseId: 'ex_inspire_bayesian', sets: [{ weight: 12.5, reps: 12, rpe: 8, done: true }, { weight: 12.5, reps: 11, rpe: 8.5, done: true }] }
        ]
      },
      {
        id: 'wk_demo_3', date: isoDaysAgo(4), name: 'Jambes Intenses + Obliques & Lombaires', durationSec: 2940, notes: 'Bon Squat Smith + obliques AbCoaster.', xpEarned: 245,
        exercises: [
          { exerciseId: 'ex_smith_squat', sets: [{ weight: 55, reps: 10, rpe: 8, done: true }, { weight: 55, reps: 10, rpe: 8, done: true }, { weight: 55, reps: 9, rpe: 8.5, done: true }, { weight: 55, reps: 9, rpe: 9, done: true }] },
          { exerciseId: 'ex_smith_rdl', sets: [{ weight: 50, reps: 10, rpe: 8, done: true }, { weight: 50, reps: 10, rpe: 8.5, done: true }, { weight: 50, reps: 10, rpe: 8.5, done: true }] },
          { exerciseId: 'ex_multi_legext', sets: [{ weight: 40, reps: 12, rpe: 8, done: true }, { weight: 40, reps: 12, rpe: 8.5, done: true }, { weight: 40, reps: 11, rpe: 9, done: true }] },
          { exerciseId: 'ex_abcoaster_oblique', sets: [{ weight: 0, reps: 16, rpe: 8, done: true }, { weight: 0, reps: 16, rpe: 8.5, done: true }, { weight: 0, reps: 15, rpe: 9, done: true }] }
        ]
      },
      {
        id: 'wk_demo_4', date: isoDaysAgo(2), name: 'Pecs Massifs A + Abdos Acier (Triceps léger)', durationSec: 3420, notes: 'VEXAR passe en phase enragée !', xpEarned: 315,
        exercises: [
          { exerciseId: 'ex_smith_incline', sets: [{ weight: 50, reps: 10, rpe: 8, done: true, isPR: true }, { weight: 50, reps: 9, rpe: 8.5, done: true }, { weight: 50, reps: 9, rpe: 9, done: true }, { weight: 50, reps: 8, rpe: 9, done: true }] },
          { exerciseId: 'ex_smith_bench', sets: [{ weight: 57.5, reps: 10, rpe: 8, done: true, isPR: true }, { weight: 57.5, reps: 9, rpe: 8.5, done: true }, { weight: 57.5, reps: 9, rpe: 9, done: true }] },
          { exerciseId: 'ex_abcoaster_front', sets: [{ weight: 0, reps: 19, rpe: 8, done: true, isPR: true }, { weight: 0, reps: 18, rpe: 8.5, done: true }, { weight: 0, reps: 18, rpe: 9, done: true }, { weight: 0, reps: 16, rpe: 9, done: true }] },
          { exerciseId: 'ex_tread_incline', sets: [{ weight: 6.0, reps: 20, rpe: 7.5, done: true }] }
        ]
      }
    ];
  }

  function createDemoBodyLogs() {
    return [
      { id: 'bl_1', date: isoDaysAgo(14), weightKg: 79.6, energy: 4, note: 'Début des Chroniques (1m77)' },
      { id: 'bl_2', date: isoDaysAgo(7), weightKg: 79.9, energy: 4, note: 'Bonne congestion' },
      { id: 'bl_3', date: isoDaysAgo(1), weightKg: 80.1, energy: 5, note: 'Prêt à faire tomber VEXAR !' }
    ];
  }

  function createDefaultRpg() {
    return {
      species: 'pyrox',
      companionNickname: '',
      captured: ['pyrox', 'ferrox', 'voltax'],
      balls: { forge: 5, hyper: 2, master: 0 },
      raidCharges: 3,
      mewtwo: { hp: 10000, maxHp: 10000, defeatedCount: 0, captured: false, attempts: 0 }
    };
  }

  function ensureRpgDefaults(st) {
    if (!st.rpg) st.rpg = createDefaultRpg();
    if (!Array.isArray(st.rpg.captured)) st.rpg.captured = ['pyrox', 'ferrox', 'voltax'];
    for (const sid of ['pyrox', 'ferrox', 'voltax']) {
      if (!st.rpg.captured.includes(sid)) st.rpg.captured.push(sid);
    }
    if (!st.rpg.balls) st.rpg.balls = { forge: 5, hyper: 2, master: 0 };
    if (typeof st.rpg.balls.forge !== 'number') st.rpg.balls.forge = 5;
    if (typeof st.rpg.balls.hyper !== 'number') st.rpg.balls.hyper = 2;
    if (typeof st.rpg.balls.master !== 'number') st.rpg.balls.master = 0;
    if (typeof st.rpg.raidCharges !== 'number') st.rpg.raidCharges = 3;
    if (!st.rpg.mewtwo) st.rpg.mewtwo = { hp: 10000, maxHp: 10000, defeatedCount: 0, captured: false, attempts: 0 };
    if (st.rpg.captured.includes('mewtwo')) st.rpg.mewtwo.captured = true;
  }

  function createInitialState(withDemo = true) {
    return {
      equipment: createDefaultEquipment(),
      exercises: createDefaultExercises(),
      templates: createDefaultTemplates(),
      goals: createDefaultGoals(),
      workouts: withDemo ? createDemoWorkouts() : [],
      bodyLogs: withDemo ? createDemoBodyLogs() : [],
      progressPhotos: [],
      activeWorkout: null,
      rpg: createDefaultRpg(),
      settings: { weeklyGoal: 6, defaultRestSec: 90, preferredDuration: 'medium', soundEnabled: true, theme: 'dark', heightCm: 177, baseWeightKg: 80, isDemoData: withDemo }
    };
  }

  // ============================================================
  // STATE & UI STATE
  // ============================================================
  let state = loadState() || createInitialState(true);
  ensureRpgDefaults(state);
  if (!state.goals) state.goals = createDefaultGoals();
  if (!state.progressPhotos) state.progressPhotos = [];
  if (!state.settings.preferredDuration) state.settings.preferredDuration = 'medium';
  if (!state.settings.theme) state.settings.theme = 'dark';
  if (!state.settings.heightCm) state.settings.heightCm = 177;
  if (!state.settings.baseWeightKg) state.settings.baseWeightKg = 80;
  applyTheme(state.settings.theme);

  const ui = {
    tab: state.activeWorkout ? 'workout' : 'adventure',
    exMuscleFilter: 'Tous',
    exOnlyAvailable: true,
    exSearch: '',
    progExerciseId: state.exercises[0]?.id || '',
    progMetric: 'e1rm',
    photoPoseFilter: 'Toutes',
    compareBeforeId: '',
    compareAfterId: '',
    compareSplit: 50,
    bossShake: false,
    captureBusy: false,
    captureState: null,
    raidLog: '',
    restTimer: { running: false, remaining: 0, total: 90, intervalId: null },
    elapsedIntervalId: null
  };

  function persist() { saveState(state); }

  // ============================================================
  // RPG ENGINE: RELIC BONUSES, BOSS PHASES, STATS, XP, CAPTURE & MEWTWO RAID
  // ============================================================
  function getEquipmentById(id) { return state.equipment.find(e => e.id === id); }
  function getExerciseById(id) { return state.exercises.find(e => e.id === id); }
  function getDurationMode(id) { return DURATION_MODES.find(d => d.id === id) || DURATION_MODES[1]; }
  function isExerciseAvailable(ex) { const eq = getEquipmentById(ex.equipmentId); return eq ? !!eq.available : true; }

  function pickWildEncounter(preferredSpeciesId = null) {
    if (preferredSpeciesId && COMPANION_SPECIES[preferredSpeciesId]) return preferredSpeciesId;
    const wildIds = Object.values(COMPANION_SPECIES)
      .filter(s => s.rarity !== 'starter' && !s.isBonusBoss)
      .map(s => s.id);
    const uncaptured = wildIds.filter(id => !state.rpg.captured.includes(id));
    const pool = uncaptured.length ? uncaptured : wildIds;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function calcCatchChance(speciesId, ballType, isMewtwoWeakened = false) {
    const sp = COMPANION_SPECIES[speciesId];
    const ball = BALL_TYPES[ballType] || BALL_TYPES.forge;
    if (!sp) return 0;
    if (ballType === 'master') return 1.0;
    let base = sp.catchRate || 0.4;
    if (speciesId === 'mewtwo') {
      base = isMewtwoWeakened ? 0.24 : 0.10;
      if (state.rpg.mewtwo.hp <= 0) base = 0.30;
    }
    return Math.min(0.95, Math.max(0.08, base * ball.mult));
  }

  function calcMewtwoRaidStrike() {
    const comp = getCompanionInfo();
    const statSum = comp.stats.ATK + comp.stats.DEF + comp.stats.CORE + comp.stats.VIT + comp.stats.TEC;
    const isCrit = Math.random() < 0.28;
    const baseDmg = 1350 + comp.level * 140 + statSum * 12;
    const finalDmg = Math.round(baseDmg * (isCrit ? 1.55 : 1.0));
    const skillName = comp.learnedSkills[comp.learnedSkills.length - 1] || comp.stage.skill;
    return { dmg: finalDmg, isCrit, skillName, attackerName: comp.displayName };
  }

  function calcSetBossDamage(exerciseId, setObj, unlockedRelics = []) {
    if (!setObj || setObj.done === false) return 0;
    const ex = getExerciseById(exerciseId);
    const w = Number(setObj.weight) || 0, r = Number(setObj.reps) || 0;
    if (r <= 0) return 0;
    let dmg = ex && ex.type === 'cardio' ? Math.round(r * 160) : ex && ex.type === 'bodyweight' ? Math.round(230 + r * 15 + w * r) : Math.round(w * r);

    // Apply earned Relic passive multipliers
    let mult = 1.0;
    for (const rel of unlockedRelics) {
      if (rel.type === 'all') mult += rel.mult;
      else if (ex && rel.type === ex.muscle) mult += rel.mult;
      else if (ex && rel.type === 'core_legs' && (ex.muscle === 'Abdos & Lombaires' || ex.muscle === 'Jambes')) mult += rel.mult;
    }
    // Apply Active Companion passive bonus
    const activeSp = COMPANION_SPECIES[state.rpg?.species];
    if (activeSp?.passive) {
      const p = activeSp.passive;
      if (p.type === 'allDmg') mult += p.bonus;
      else if (p.type === 'legendary') mult += p.dmgBonus;
      else if (p.type === 'prDmg' && setObj.isPR) mult += p.bonus;
      else if (p.type === 'muscleDmg' && ex && ex.muscle === p.muscle) mult += p.bonus;
    }
    dmg = Math.round(dmg * mult);

    if (setObj.isPR) {
      let critMult = 1.5;
      if (unlockedRelics.some(rel => rel.type === 'crit')) critMult += 0.15;
      dmg = Math.round(dmg * critMult + 550);
    }
    return Math.max(60, dmg);
  }

  function calcWorkoutBossDamage(wk, unlockedRelics = []) {
    let total = 0;
    for (const e of wk.exercises || []) for (const s of e.sets || []) total += calcSetBossDamage(e.exerciseId, s, unlockedRelics);
    return total;
  }

  function getCampaignProgress() {
    // Progressive simulation across workouts so unlocked relics empower subsequent battles
    let totalDmg = 0;
    let defeatedCount = 0;
    let bossBonusXP = 0;
    let remaining = 0;
    const unlockedRelics = [];

    const allSessions = [...state.workouts].sort((a, b) => new Date(a.date) - new Date(b.date));
    if (state.activeWorkout) allSessions.push(state.activeWorkout);

    for (const wk of allSessions) {
      const wkDmg = calcWorkoutBossDamage(wk, unlockedRelics);
      totalDmg += wkDmg;
      remaining += wkDmg;
      while (defeatedCount < STORY_CHAPTERS.length && remaining >= STORY_CHAPTERS[defeatedCount].hp) {
        const ch = STORY_CHAPTERS[defeatedCount];
        remaining -= ch.hp;
        bossBonusXP += ch.rewardXP;
        unlockedRelics.push(ch.relic);
        defeatedCount++;
      }
    }

    const allCleared = defeatedCount >= STORY_CHAPTERS.length;
    const currentIdx = Math.min(STORY_CHAPTERS.length - 1, defeatedCount);
    const chapter = STORY_CHAPTERS[currentIdx];
    const bossHpLeft = allCleared ? 0 : Math.max(0, chapter.hp - remaining);
    const bossHpPct = allCleared ? 0 : Math.round((bossHpLeft / chapter.hp) * 100);
    const isEnraged = !allCleared && bossHpPct <= 40;
    const activeTaunt = allCleared ? chapter.victoryText : (isEnraged ? chapter.tauntEnraged : chapter.tauntP1);

    return { totalDmg, chapter, currentIdx, defeatedCount, bossHpLeft, bossHpPct, isEnraged, activeTaunt, allCleared, bossBonusXP, unlockedRelics };
  }

  function getGoalCurrentValue(goal) {
    const hist = getExerciseHistory(goal.exerciseId);
    if (!hist.length) return 0;
    if (goal.metric === 'e1rm') return Math.max(...hist.map(h => h.maxE1RM));
    if (goal.metric === 'maxWeight') return Math.max(...hist.map(h => h.maxWeight));
    if (goal.metric === 'maxReps') return Math.max(...hist.map(h => h.maxReps));
    return Math.max(...hist.map(h => h.volume));
  }

  function computeTotalXP() {
    const camp = getCampaignProgress();
    const xpMult = camp.unlockedRelics.some(r => r.type === 'xp') ? 1.10 : 1.0;
    let sessionXP = 0;
    for (const wk of state.workouts) {
      if (typeof wk.xpEarned === 'number') sessionXP += wk.xpEarned;
      else {
        const sets = getWorkoutSetCount(wk);
        let prs = 0;
        for (const e of wk.exercises || []) for (const s of e.sets || []) if (s.isPR) prs++;
        sessionXP += 60 + sets * 12 + prs * 35;
      }
    }
    let total = Math.round(sessionXP * xpMult) + camp.bossBonusXP;
    for (const g of state.goals || []) if (getGoalCurrentValue(g) >= g.targetValue) total += (Number(g.xpReward) || 200);
    total += (state.progressPhotos || []).length * 30;
    return total;
  }

  function getCompanionInfo() {
    const xp = computeTotalXP();
    const level = Math.floor(Math.sqrt(xp / 140)) + 1;
    const currFloor = Math.pow(level - 1, 2) * 140;
    const nextFloor = Math.pow(level, 2) * 140;
    const pct = Math.min(100, Math.round(((xp - currFloor) / (nextFloor - currFloor)) * 100));
    const sp = COMPANION_SPECIES[state.rpg.species] || COMPANION_SPECIES.pyrox;
    let stageIdx = 0;
    for (let i = 0; i < sp.stages.length; i++) if (level >= sp.stages[i].minLvl) stageIdx = i;
    const stage = sp.stages[stageIdx];
    const nextStage = sp.stages[stageIdx + 1] || null;
    const displayName = (state.rpg.companionNickname || '').trim() || stage.name;

    const raw = { ATK: 12, DEF: 12, CORE: 12, VIT: 12, TEC: 10 };
    for (const wk of state.workouts) {
      for (const e of wk.exercises || []) {
        const ex = getExerciseById(e.exerciseId);
        if (!ex) continue;
        const statKey = (MUSCLE_TIERS[ex.muscle] && MUSCLE_TIERS[ex.muscle].stat) || 'TEC';
        const done = (e.sets || []).filter(s => s.done !== false);
        raw[statKey] += done.length * 1.4 + done.filter(s => s.isPR).length * 4;
      }
    }
    const stats = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Math.min(99, Math.round(v))]));
    return { species: sp, speciesId: sp.id, displayName, stageIdx, stage, nextStage, level, xp, pct, toNext: Math.max(0, nextFloor - xp), stats, learnedSkills: sp.stages.slice(0, stageIdx + 1).map(st => st.skill) };
  }

  // ============================================================
  // SMITE-STYLE 100% NATTY RANKED ENGINE (Calibré 1m77 · 80 kg)
  // ============================================================
  const SMITE_TIERS = [
    { id: 'bronze', name: 'Bronze', short: 'BRZ', minMmr: 600, maxMmr: 1150, hasDivs: true, color: '#cd7f32', glow: '#9a5b20', nattyLabel: 'Natty Débutant', pctTop: 88 },
    { id: 'silver', name: 'Argent', short: 'ARG', minMmr: 1150, maxMmr: 1550, hasDivs: true, color: '#cbd5e1', glow: '#64748b', nattyLabel: 'Natty Régulier', pctTop: 65 },
    { id: 'gold', name: 'Or', short: 'OR', minMmr: 1550, maxMmr: 1950, hasDivs: true, color: '#facc15', glow: '#b45309', nattyLabel: 'Natty Intermédiaire Solide', pctTop: 40 },
    { id: 'platinum', name: 'Platine', short: 'PLT', minMmr: 1950, maxMmr: 2300, hasDivs: true, color: '#2dd4bf', glow: '#0f766e', nattyLabel: 'Natty Avancé', pctTop: 20 },
    { id: 'diamond', name: 'Diamant', short: 'DIA', minMmr: 2300, maxMmr: 2650, hasDivs: true, color: '#38bdf8', glow: '#0369a1', nattyLabel: 'Natty Très Avancé', pctTop: 7 },
    { id: 'master', name: 'Maître', short: 'MTR', minMmr: 2650, maxMmr: 2850, hasDivs: false, color: '#fbbf24', glow: '#d97706', nattyLabel: 'Natty Élite de Salle', pctTop: 2.5 },
    { id: 'grandmaster', name: 'Grand Maître', short: 'GM', minMmr: 2850, maxMmr: 3100, hasDivs: false, color: '#f97316', glow: '#dc2626', nattyLabel: 'Plafond Natty · Top 1%', pctTop: 0.8 }
  ];

  // 100% Natural (drug-free) strength curves: [BronzeV, ArgentV, OrV, PlatineV, DiamantV, Maître, GrandMaître]
  // mode 'bw' = e1RM / Bodyweight (scaled to height leverage), 'bw_or_reps' = strict reps or weighted total ratio, 'reps' = strict reps
  const NATTY_BENCHMARKS = {
    // PECTORAUX (30% poids)
    ex_smith_bench:     { pillar: 'Pecs',   mode: 'bw',         unit: 'kg',   curve: [0.50, 0.72, 0.95, 1.18, 1.40, 1.58, 1.72] },
    ex_smith_incline:   { pillar: 'Pecs',   mode: 'bw',         unit: 'kg',   curve: [0.42, 0.60, 0.78, 0.96, 1.15, 1.32, 1.46] },
    ex_multi_press:     { pillar: 'Pecs',   mode: 'bw',         unit: 'kg',   curve: [0.50, 0.72, 0.95, 1.18, 1.40, 1.58, 1.75] },
    ex_bh_dips:         { pillar: 'Pecs',   mode: 'bw_or_reps', unit: 'reps', repsCurve: [2, 7, 12, 17, 23, 29, 36], ratioCurve: [1.05, 1.22, 1.40, 1.60, 1.82, 2.02, 2.22] },
    // DOS (30% poids)
    ex_bh_pullups:      { pillar: 'Dos',    mode: 'bw_or_reps', unit: 'reps', repsCurve: [1, 5, 9, 13, 18, 23, 28], ratioCurve: [1.03, 1.16, 1.30, 1.46, 1.64, 1.80, 1.96] },
    ex_smith_row:       { pillar: 'Dos',    mode: 'bw',         unit: 'kg',   curve: [0.45, 0.65, 0.85, 1.05, 1.25, 1.42, 1.58] },
    ex_multi_latpull:   { pillar: 'Dos',    mode: 'bw',         unit: 'kg',   curve: [0.42, 0.60, 0.78, 0.96, 1.15, 1.32, 1.46] },
    ex_multi_lowrow:    { pillar: 'Dos',    mode: 'bw',         unit: 'kg',   curve: [0.45, 0.64, 0.84, 1.04, 1.24, 1.40, 1.55] },
    // ABDOS & CORE (15% poids)
    ex_abcoaster_front: { pillar: 'Abdos',  mode: 'reps',       unit: 'reps', curve: [6, 12, 18, 24, 31, 39, 47] },
    ex_bh_legraise:     { pillar: 'Abdos',  mode: 'reps',       unit: 'reps', curve: [4, 9, 14, 19, 25, 31, 38] },
    // JAMBES (15% poids)
    ex_smith_squat:     { pillar: 'Jambes', mode: 'bw',         unit: 'kg',   curve: [0.60, 0.90, 1.20, 1.50, 1.80, 2.08, 2.32] },
    ex_smith_rdl:       { pillar: 'Jambes', mode: 'bw',         unit: 'kg',   curve: [0.60, 0.88, 1.16, 1.44, 1.72, 1.98, 2.20] },
    ex_multi_legext:    { pillar: 'Jambes', mode: 'bw',         unit: 'kg',   curve: [0.40, 0.58, 0.76, 0.95, 1.15, 1.32, 1.48] },
    // BRAS & ÉPAULES (10% poids)
    ex_smith_ohp:       { pillar: 'Bras',   mode: 'bw',         unit: 'kg',   curve: [0.30, 0.45, 0.60, 0.75, 0.90, 1.05, 1.18] },
    ex_inspire_curl:    { pillar: 'Bras',   mode: 'bw',         unit: 'kg',   curve: [0.20, 0.30, 0.42, 0.54, 0.66, 0.78, 0.90] },
    ex_inspire_pushdown:{ pillar: 'Bras',   mode: 'bw',         unit: 'kg',   curve: [0.22, 0.34, 0.48, 0.62, 0.76, 0.90, 1.05] }
  };

  const PILLAR_WEIGHTS = { Pecs: 0.30, Dos: 0.30, Abdos: 0.15, Jambes: 0.15, Bras: 0.10 };
  const MMR_ANCHORS = [600, 1150, 1550, 1950, 2300, 2650, 2850];
  const ROMANS = ['V', 'IV', 'III', 'II', 'I'];

  function getCurrentMorpho() {
    const heightCm = Number(state.settings.heightCm) || 177;
    const latestBody = state.bodyLogs.length ? [...state.bodyLogs].sort((a, b) => new Date(b.date) - new Date(a.date))[0] : null;
    const weightKg = (latestBody && !state.settings.isDemoData && Number(latestBody.weightKg) > 30)
      ? Number(latestBody.weightKg)
      : (Number(state.settings.baseWeightKg) || 80);
    const heightM = heightCm / 100;
    const bmi = Math.round((weightKg / (heightM * heightM)) * 10) / 10;
    // Slight leverage adjustment around 177 cm reference (~0.25% per cm)
    const heightFactor = Math.max(0.92, Math.min(1.08, 1 - (heightCm - 177) * 0.0025));
    return { heightCm, weightKg, bmi, heightFactor };
  }

  function mmrToSmiteRank(mmrVal) {
    const mmr = Math.max(500, Math.min(3150, Math.round(mmrVal)));
    let tierIdx = 0;
    for (let i = 0; i < SMITE_TIERS.length; i++) {
      if (mmr >= SMITE_TIERS[i].minMmr) tierIdx = i;
    }
    const tier = SMITE_TIERS[tierIdx];
    let division = '';
    let divIndex = 0; // 0=V .. 4=I
    let tp = 0;
    let nextRankLabel = 'Sommet Natty atteint !';

    if (tier.hasDivs) {
      const span = tier.maxMmr - tier.minMmr;
      const divSize = span / 5;
      const offset = Math.max(0, mmr - tier.minMmr);
      divIndex = Math.min(4, Math.floor(offset / divSize));
      division = ROMANS[divIndex];
      tp = Math.min(99, Math.max(0, Math.round(((offset - divIndex * divSize) / divSize) * 100)));
      if (divIndex < 4) nextRankLabel = `${tier.name} ${ROMANS[divIndex + 1]}`;
      else nextRankLabel = SMITE_TIERS[tierIdx + 1] ? (SMITE_TIERS[tierIdx + 1].hasDivs ? `${SMITE_TIERS[tierIdx + 1].name} V` : SMITE_TIERS[tierIdx + 1].name) : 'Grand Maître';
    } else if (tier.id === 'master') {
      tp = Math.min(99, Math.max(0, Math.round(((mmr - tier.minMmr) / (tier.maxMmr - tier.minMmr)) * 100)));
      nextRankLabel = 'Grand Maître';
    } else {
      tp = 100;
      nextRankLabel = 'Top 1% Natty (GM)';
    }

    // Smooth Natty percentile estimate (higher MMR = lower top-%)
    const prevPct = tierIdx === 0 ? 96 : SMITE_TIERS[tierIdx - 1].pctTop;
    const currPct = tier.pctTop;
    const fracInTier = Math.max(0, Math.min(1, (mmr - tier.minMmr) / Math.max(1, tier.maxMmr - tier.minMmr)));
    const topPct = Math.max(0.5, Math.round((prevPct - (prevPct - currPct) * fracInTier) * 10) / 10);

    const fullLabel = division ? `${tier.name} ${division}` : tier.name;
    const rankScore = tierIdx * 5 + (tier.hasDivs ? divIndex : 0);
    return { tier, tierIdx, division, divIndex, fullLabel, mmr, tp, nextRankLabel, topPct, rankScore, isPromoClose: tp >= 82 && tier.id !== 'grandmaster' };
  }

  function interpolateCurveToMmr(val, thresholds) {
    if (val <= 0) return 0;
    if (val <= thresholds[0]) {
      return Math.max(600, Math.round(600 + (val / Math.max(0.01, thresholds[0])) * 80));
    }
    for (let i = 0; i < thresholds.length - 1; i++) {
      if (val <= thresholds[i + 1]) {
        const frac = (val - thresholds[i]) / Math.max(0.001, thresholds[i + 1] - thresholds[i]);
        return Math.round(MMR_ANCHORS[i] + frac * (MMR_ANCHORS[i + 1] - MMR_ANCHORS[i]));
      }
    }
    const extra = (val - thresholds[thresholds.length - 1]) / Math.max(0.01, thresholds[thresholds.length - 1] * 0.25);
    return Math.min(3100, Math.round(2850 + extra * 200));
  }

  function mmrToThresholdValue(targetMmr, thresholds) {
    if (targetMmr <= MMR_ANCHORS[0]) return thresholds[0];
    for (let i = 0; i < MMR_ANCHORS.length - 1; i++) {
      if (targetMmr <= MMR_ANCHORS[i + 1]) {
        const frac = (targetMmr - MMR_ANCHORS[i]) / (MMR_ANCHORS[i + 1] - MMR_ANCHORS[i]);
        return thresholds[i] + frac * (thresholds[i + 1] - thresholds[i]);
      }
    }
    return thresholds[thresholds.length - 1];
  }

  function getExerciseThresholds(exerciseId, morpho = getCurrentMorpho()) {
    const b = NATTY_BENCHMARKS[exerciseId];
    if (!b) return null;
    if (b.mode === 'bw') {
      return b.curve.map(r => Math.round(r * morpho.weightKg * morpho.heightFactor * 2) / 2);
    }
    if (b.mode === 'bw_or_reps') {
      return b.repsCurve.slice();
    }
    return b.curve.slice();
  }

  function evaluateExerciseRank(exerciseId, morpho = getCurrentMorpho()) {
    const b = NATTY_BENCHMARKS[exerciseId];
    if (!b) return null;
    const hist = getExerciseHistory(exerciseId);
    if (!hist.length) return { exerciseId, pillar: b.pillar, unit: b.unit, ranked: false, currentVal: 0, thresholds: getExerciseThresholds(exerciseId, morpho) };

    let mmr = 0;
    let currentVal = 0;
    let displayUnit = b.unit;
    let activeThresholds = getExerciseThresholds(exerciseId, morpho);

    if (b.mode === 'bw') {
      currentVal = Math.max(...hist.map(h => h.maxE1RM));
      mmr = interpolateCurveToMmr(currentVal, activeThresholds);
    } else if (b.mode === 'bw_or_reps') {
      // Support both strict bodyweight reps AND weighted dips/pullups (take the best!)
      let bestWeightedRatio = 0, bestReps = 0, bestWeightedTotal = 0;
      for (const h of hist) {
        for (const s of h.sets) {
          const w = Number(s.weight) || 0, r = Number(s.reps) || 0;
          if (r > bestReps && w === 0) bestReps = r;
          if (w > 0 && r > 0) {
            const tot1rm = calcE1RM(morpho.weightKg + w, r);
            const ratio = tot1rm / morpho.weightKg;
            if (ratio > bestWeightedRatio) { bestWeightedRatio = ratio; bestWeightedTotal = tot1rm; }
          }
        }
      }
      const mmrReps = bestReps > 0 ? interpolateCurveToMmr(bestReps, b.repsCurve) : 0;
      const ratioThresholds = b.ratioCurve.map(r => r * morpho.heightFactor);
      const mmrWeighted = bestWeightedRatio > 0 ? interpolateCurveToMmr(bestWeightedRatio, ratioThresholds) : 0;
      if (mmrWeighted > mmrReps) {
        mmr = mmrWeighted;
        currentVal = Math.round((bestWeightedTotal - morpho.weightKg) * 10) / 10;
        displayUnit = 'kg lest e1RM';
        activeThresholds = ratioThresholds.map(r => Math.max(0, Math.round((r * morpho.weightKg - morpho.weightKg) * 2) / 2));
      } else {
        mmr = mmrReps;
        currentVal = bestReps;
        displayUnit = 'reps';
        activeThresholds = b.repsCurve;
      }
    } else {
      currentVal = Math.max(...hist.map(h => h.maxReps));
      mmr = interpolateCurveToMmr(currentVal, activeThresholds);
    }

    const rank = mmrToSmiteRank(mmr);
    // Compute exact value needed for next division
    let nextMmr = rank.tier.maxMmr;
    if (rank.tier.hasDivs) {
      const divSize = (rank.tier.maxMmr - rank.tier.minMmr) / 5;
      nextMmr = rank.tier.minMmr + (rank.divIndex + 1) * divSize;
    }
    const nextTargetVal = rank.tier.id === 'grandmaster'
      ? activeThresholds[activeThresholds.length - 1]
      : (displayUnit === 'reps' ? Math.ceil(mmrToThresholdValue(nextMmr, activeThresholds)) : Math.round(mmrToThresholdValue(nextMmr, activeThresholds) * 2) / 2);

    return { exerciseId, pillar: b.pillar, unit: displayUnit, ranked: true, currentVal, nextTargetVal, rank, thresholds: activeThresholds };
  }

  function getGlobalRankedSummary() {
    const morpho = getCurrentMorpho();
    const exerciseRanks = Object.keys(NATTY_BENCHMARKS).map(id => evaluateExerciseRank(id, morpho)).filter(Boolean);
    const pillars = ['Pecs', 'Dos', 'Abdos', 'Jambes', 'Bras'];
    const pillarResults = {};
    let weightedSum = 0, weightTotal = 0, rankedPillars = 0;

    for (const p of pillars) {
      const items = exerciseRanks.filter(r => r.pillar === p && r.ranked);
      if (items.length) {
        // Take the best + average blend (70% best lift in pillar, 30% pillar average) so logging an isolation lift doesn't punish your main compound!
        const mmrs = items.map(x => x.rank.mmr).sort((a, b) => b - a);
        const avg = mmrs.reduce((a, b) => a + b, 0) / mmrs.length;
        const pillarMmr = Math.round(mmrs[0] * 0.7 + avg * 0.3);
        pillarResults[p] = { ranked: true, mmr: pillarMmr, rank: mmrToSmiteRank(pillarMmr), bestEx: items.find(x => x.rank.mmr === mmrs[0]) };
        weightedSum += pillarMmr * PILLAR_WEIGHTS[p];
        weightTotal += PILLAR_WEIGHTS[p];
        rankedPillars++;
      } else {
        pillarResults[p] = { ranked: false, mmr: 0, rank: null, bestEx: null };
      }
    }

    const isRanked = rankedPillars > 0;
    const globalMmr = isRanked ? Math.round(weightedSum / weightTotal) : 0;
    const globalRank = isRanked ? mmrToSmiteRank(globalMmr) : null;

    return { morpho, isRanked, rankedPillars, globalMmr, globalRank, pillarResults, exerciseRanks };
  }

  function renderRankCrestSVG(rankObj, sizePx = 64) {
    if (!rankObj) {
      return `
        <svg viewBox="0 0 80 84" width="${sizePx}" height="${sizePx}" role="img" aria-label="Non classé">
          <path d="M40 6 L68 18 L62 56 L40 76 L18 56 L12 18 Z" fill="var(--content)" stroke="var(--border)" stroke-width="3" />
          <text x="40" y="48" text-anchor="middle" font-size="22" font-weight="800" fill="var(--muted-foreground)">?</text>
        </svg>
      `;
    }
    const { tier, tierIdx, division } = rankObj;
    const c = tier.color, g = tier.glow;
    const badgeText = division || (tier.id === 'grandmaster' ? 'GM' : 'M');
    const uidS = `${tier.id}_${sizePx}_${Math.random().toString(36).slice(2, 6)}`;
    return `
      <svg viewBox="0 0 88 92" width="${sizePx}" height="${sizePx}" class="shrink-0" role="img" aria-label="${esc(rankObj.fullLabel)}">
        <defs>
          <linearGradient id="rk_${uidS}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${c}" />
            <stop offset="100%" stop-color="${g}" />
          </linearGradient>
        </defs>
        ${tierIdx >= 2 ? `<path d="M14 30 L2 20 L10 44 L18 46 Z M74 30 L86 20 L78 44 L70 46 Z" fill="url(#rk_${uidS})" opacity="0.9"/>` : ''}
        ${tierIdx >= 4 ? `<path d="M18 18 L6 8 L16 28 Z M70 18 L82 8 L72 28 Z" fill="${c}" opacity="0.9"/>` : ''}
        ${tierIdx >= 5 ? `<path d="M30 12 L36 2 L44 10 L52 2 L58 12 L54 18 L34 18 Z" fill="${c}"/>` : ''}
        <path d="M44 10 L72 22 L66 60 L44 82 L22 60 L16 22 Z" fill="url(#rk_${uidS})" stroke="#0b0e13" stroke-width="2.5" />
        <path d="M44 17 L65 26 L60 56 L44 74 L28 56 L23 26 Z" fill="#121720" opacity="0.92" />
        <path d="M44 17 L65 26 L44 45 L23 26 Z" fill="${c}" opacity="0.18" />
        ${tierIdx >= 3 ? `<polygon points="44,21 48,27 44,33 40,27" fill="${c}" />` : ''}
        <text x="44" y="56" text-anchor="middle" font-size="${badgeText.length > 2 ? 18 : 22}" font-weight="900" fill="${c}" letter-spacing="-0.5">${esc(badgeText)}</text>
      </svg>
    `;
  }

  // ============================================================
  // FACTUAL ANALYTICS
  // ============================================================
  function getWorkoutVolume(wk) {
    let total = 0;
    for (const e of wk.exercises || []) {
      const ex = getExerciseById(e.exerciseId);
      if (ex && ex.type === 'cardio') continue;
      for (const s of e.sets || []) if (s.done !== false) total += (Number(s.weight) || 0) * (Number(s.reps) || 0);
    }
    return Math.round(total);
  }

  function getWorkoutSetCount(wk) {
    let c = 0;
    for (const e of wk.exercises || []) for (const s of e.sets || []) if (s.done !== false) c++;
    return c;
  }

  function getHoursSinceMuscle(muscleName) {
    const sorted = [...state.workouts].sort((a, b) => new Date(b.date) - new Date(a.date));
    for (const wk of sorted) {
      const hit = (wk.exercises || []).some(e => {
        const ex = getExerciseById(e.exerciseId);
        return ex && ex.muscle === muscleName && (e.sets || []).some(s => s.done !== false);
      });
      if (hit) return Math.max(0, Math.round((Date.now() - new Date(wk.date).getTime()) / 3600000));
    }
    return null;
  }

  function getSuggestedTodayTemplate() {
    const pecsH = getHoursSinceMuscle('Pectoraux'), dosH = getHoursSinceMuscle('Dos'), legsH = getHoursSinceMuscle('Jambes');
    const pecsReady = pecsH === null || pecsH >= 42, dosReady = dosH === null || dosH >= 42;
    const sorted = [...state.workouts].sort((a, b) => new Date(b.date) - new Date(a.date));
    const lastPecs = sorted.find(w => (w.name || '').includes('Pecs'));
    const lastDos = sorted.find(w => (w.name || '').includes('Dos'));
    const nextPecsId = lastPecs && lastPecs.name.includes(' A ') ? 'tpl_pecs_b' : 'tpl_pecs_abdos_a';
    const nextDosId = lastDos && lastDos.name.includes(' A ') ? 'tpl_dos_b' : 'tpl_dos_abdos_a';

    if (dosReady && (!pecsReady || (dosH !== null && pecsH !== null && dosH > pecsH))) {
      return { tpl: state.templates.find(t => t.id === nextDosId) || state.templates[1], reason: `Dos récupéré (${dosH}h) — feu vert pour largeur/épaisseur + Abdos !` };
    }
    if (pecsReady) {
      return { tpl: state.templates.find(t => t.id === nextPecsId) || state.templates[0], reason: pecsH === null ? 'Quête prioritaire HARD : Pecs massifs & Abdos !' : `Pecs récupérés (${pecsH}h) — prêt pour une grosse surcharge !` };
    }
    if (legsH === null || legsH >= 72) {
      return { tpl: state.templates.find(t => t.id === 'tpl_jambes_intense') || state.templates[2], reason: `Pecs (${pecsH}h) & Dos (${dosH}h) en surcompensation → idéal pour Jambes Intenses + Obliques !` };
    }
    return { tpl: state.templates.find(t => t.id === 'tpl_cardio_core') || state.templates[state.templates.length - 1], reason: 'Récup active Cardio & Abdos pour maximiser ta croissance.' };
  }

  function estimateTemplateMinutes(tpl, durationId) {
    const mode = getDurationMode(durationId);
    let mins = 6;
    for (const it of tpl.exercises.slice(0, mode.exLimit)) {
      const ex = getExerciseById(it.exerciseId);
      if (ex && ex.type === 'cardio') mins += Math.round((it.repMin + it.repMax) / 2);
      else mins += Math.max(2, (it.targetSets || 3) + mode.setDelta) * (0.75 + Math.round((it.restSec || 90) * mode.restScale) / 60);
    }
    return Math.round(mins / 5) * 5;
  }

  function getExerciseHistory(exerciseId) {
    const ex = getExerciseById(exerciseId);
    const rows = [];
    for (const wk of [...state.workouts].sort((a, b) => new Date(a.date) - new Date(b.date))) {
      const found = (wk.exercises || []).find(e => e.exerciseId === exerciseId);
      if (!found) continue;
      const doneSets = (found.sets || []).filter(s => s.done !== false && (Number(s.reps) || 0) > 0);
      if (!doneSets.length) continue;
      let maxWeight = 0, maxE1RM = 0, maxReps = 0, volume = 0;
      for (const s of doneSets) {
        const w = Number(s.weight) || 0, r = Number(s.reps) || 0;
        maxWeight = Math.max(maxWeight, w); maxReps = Math.max(maxReps, r);
        if (ex && ex.type === 'cardio') { volume += Math.round(w * r); maxE1RM = Math.max(maxE1RM, r); }
        else { maxE1RM = Math.max(maxE1RM, calcE1RM(w, r)); volume += w * r; }
      }
      rows.push({ workoutId: wk.id, date: wk.date, sets: doneSets, maxWeight, maxE1RM, maxReps, volume: Math.round(volume) });
    }
    return rows;
  }

  function getExerciseBestRecord(exerciseId) {
    const ex = getExerciseById(exerciseId);
    const hist = getExerciseHistory(exerciseId);
    if (!hist.length) return null;
    let bestE1RM = 0, bestWeight = 0, bestReps = 0;
    for (const h of hist) {
      if (ex && (ex.type === 'cardio' || ex.type === 'bodyweight')) {
        if (h.maxReps > bestReps) bestReps = h.maxReps;
        if (h.maxWeight > bestWeight) bestWeight = h.maxWeight;
      } else {
        if (h.maxE1RM > bestE1RM) bestE1RM = h.maxE1RM;
        if (h.maxWeight > bestWeight) bestWeight = h.maxWeight;
      }
    }
    return { bestE1RM, bestWeight, bestReps };
  }

  function getOverloadSuggestion(exerciseId, repMin = 8, repMax = 12) {
    const ex = getExerciseById(exerciseId);
    const eq = ex ? getEquipmentById(ex.equipmentId) : null;
    const step = (eq && eq.stepKg) ? eq.stepKg : 2.5;
    const hist = getExerciseHistory(exerciseId);

    if (ex && ex.type === 'cardio') {
      if (!hist.length) return { hasPrev: false, label: 'Fixe ta première référence cardio.', suggestedWeight: ex.id === 'ex_tread_incline' ? 6.0 : 5, suggestedReps: repMin || 15, prevSets: [] };
      const last = hist[hist.length - 1];
      const prevW = last.sets[0].weight || 5, prevMin = last.sets[0].reps || 15;
      return { hasPrev: true, label: `Précédent : ${prevMin}m @ ${prevW} → Vise ${prevMin + 2} min ou ${Math.round((prevW + step) * 10) / 10}.`, suggestedWeight: prevW, suggestedReps: prevMin + 2, prevSets: last.sets };
    }
    if (!hist.length) return { hasPrev: false, label: 'Première mesure : charge modérée (RPE 7–8).', suggestedWeight: ex && ex.type === 'bodyweight' ? 0 : 35, suggestedReps: repMin, prevSets: [] };
    const sets = hist[hist.length - 1].sets;
    const avgW = sets[0].weight || 0, minR = Math.min(...sets.map(s => Number(s.reps) || 0)), maxR = Math.max(...sets.map(s => Number(s.reps) || 0));
    const avgRpe = sets.reduce((a, s) => a + (Number(s.rpe) || 8), 0) / sets.length;

    if (ex && ex.type === 'bodyweight') return { hasPrev: true, label: `Précédent : max ${maxR} reps → Vise ${maxR + 1} reps (+1 rep) !`, suggestedWeight: avgW, suggestedReps: maxR + 1, prevSets: sets };
    if (minR >= repMax || (maxR >= repMax && avgRpe <= 8.2)) {
      const nextW = Math.round((avgW + step) * 10) / 10;
      return { hasPrev: true, label: `Palier validé (${avgW} kg × ${maxR}) → Passe à ${nextW} kg (+${step} kg) !`, suggestedWeight: nextW, suggestedReps: repMin, prevSets: sets };
    }
    return { hasPrev: true, label: `Précédent : ${sets.length}×${sets.map(s => s.reps).join('/')} @ ${avgW} kg → Vise +1 rep (${Math.min(repMax, maxR + 1)}).`, suggestedWeight: avgW, suggestedReps: Math.max(repMin, sets[0].reps), prevSets: sets };
  }

  function getWeekStart(d0) {
    const d = new Date(d0); d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + (d.getDay() === 0 ? -6 : 1 - d.getDay()));
    return d;
  }

  function getWeeklyStreakAndCount() {
    const tw = getWeekStart(new Date()), wc = {};
    for (const wk of state.workouts) { const k = dateKey(getWeekStart(new Date(wk.date)).toISOString()); wc[k] = (wc[k] || 0) + 1; }
    const thisWeekCount = wc[dateKey(tw.toISOString())] || 0;
    let streak = 0;
    const goal = state.settings.weeklyGoal || 6, cur = new Date(tw);
    if (thisWeekCount >= Math.min(goal, 3)) { streak = 1; cur.setDate(cur.getDate() - 7); } else cur.setDate(cur.getDate() - 7);
    while ((wc[dateKey(cur.toISOString())] || 0) >= Math.max(2, goal - 3)) { streak++; cur.setDate(cur.getDate() - 7); }
    return { thisWeekCount, streak, goal };
  }

  function getMuscleSetsLast7Days() {
    const cutoff = Date.now() - 7 * 86400000, map = {};
    MUSCLES.forEach(m => map[m] = 0);
    for (const wk of state.workouts) {
      if (new Date(wk.date).getTime() < cutoff) continue;
      for (const e of wk.exercises || []) {
        const ex = getExerciseById(e.exerciseId);
        if (ex) map[ex.muscle] = (map[ex.muscle] || 0) + (e.sets || []).filter(s => s.done !== false).length;
      }
    }
    return map;
  }

  function getWeeklyQuests() {
    const m7 = getMuscleSetsLast7Days(), cutoff = Date.now() - 7 * 86400000;
    let prs7 = 0;
    for (const wk of state.workouts) {
      if (new Date(wk.date).getTime() < cutoff) continue;
      for (const e of wk.exercises || []) for (const s of e.sets || []) if (s.isPR) prs7++;
    }
    const photos7 = (state.progressPhotos || []).filter(p => new Date(p.date).getTime() >= cutoff).length;
    return [
      { title: 'Forge des Pecs (18 sér.)', tier: 'HARD', current: m7['Pectoraux'] || 0, target: 18, xp: 150, icon: '🛡️' },
      { title: 'Ailes du Dos (20 sér.)', tier: 'HARD', current: m7['Dos'] || 0, target: 20, xp: 150, icon: '🦅' },
      { title: 'Noyau Abdos (14 sér.)', tier: 'HARD', current: m7['Abdos & Lombaires'] || 0, target: 14, xp: 120, icon: '🔥' },
      { title: 'Piliers Jambes (12 sér.)', tier: 'INTENSE', current: m7['Jambes'] || 0, target: 12, xp: 110, icon: '⚡' },
      { title: 'Bras & Épaules (14 sér.)', tier: 'MIDDLE', current: (m7['Biceps'] || 0) + (m7['Triceps'] || 0) + (m7['Épaules'] || 0), target: 14, xp: 90, icon: '💪' },
      { title: 'Photo Évolution (1/sem)', tier: 'BONUS', current: photos7, target: 1, xp: 60, icon: '📸' },
      { title: 'Coups Critiques (2 PR/sem)', tier: 'CRIT', current: prs7, target: 2, xp: 130, icon: '🏆' }
    ];
  }

  // ============================================================
  // LIVE WORKOUT & TIMERS
  // ============================================================
  function startRestTimer(seconds) {
    stopRestTimer();
    const sec = Number(seconds) || state.settings.defaultRestSec || 90;
    ui.restTimer.total = sec; ui.restTimer.remaining = sec; ui.restTimer.running = true;
    ui.restTimer.intervalId = setInterval(() => {
      ui.restTimer.remaining -= 1;
      if (ui.restTimer.remaining <= 0) { stopRestTimer(); playSound('beep'); showToast('Repos terminé ! Frappe la série suivante ⚔️', 'success'); }
      updateTimerDOM();
    }, 1000);
    updateTimerDOM();
  }

  function stopRestTimer() {
    if (ui.restTimer.intervalId) clearInterval(ui.restTimer.intervalId);
    ui.restTimer.intervalId = null; ui.restTimer.running = false; ui.restTimer.remaining = 0;
    updateTimerDOM();
  }

  function adjustRestTimer(delta) {
    if (!ui.restTimer.running) { startRestTimer(Math.max(15, (state.settings.defaultRestSec || 90) + delta)); return; }
    ui.restTimer.remaining = Math.max(5, ui.restTimer.remaining + delta);
    ui.restTimer.total = Math.max(ui.restTimer.total, ui.restTimer.remaining);
    updateTimerDOM();
  }

  function ensureElapsedTicker() {
    if (ui.elapsedIntervalId) clearInterval(ui.elapsedIntervalId);
    if (!state.activeWorkout) return;
    ui.elapsedIntervalId = setInterval(() => {
      const el = document.getElementById('live-elapsed');
      if (el && state.activeWorkout) el.textContent = fmtDuration(Math.floor((Date.now() - state.activeWorkout.startedAt) / 1000));
    }, 1000);
  }

  function updateTimerDOM() {
    const bar = document.getElementById('rest-timer-bar');
    if (!bar) return;
    if (!ui.restTimer.running) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    const txt = document.getElementById('rest-timer-text');
    const fill = document.getElementById('rest-timer-fill');
    if (txt) txt.textContent = fmtDuration(ui.restTimer.remaining);
    if (fill) fill.style.width = Math.max(0, Math.min(100, Math.round((ui.restTimer.remaining / Math.max(1, ui.restTimer.total)) * 100))) + '%';
  }

  function startWorkoutFromTemplate(templateId, durationId = null) {
    const tpl = state.templates.find(t => t.id === templateId);
    if (!tpl) return;
    const durMode = getDurationMode(durationId || state.settings.preferredDuration || 'medium');
    const exercises = [];
    for (const item of tpl.exercises.slice(0, durMode.exLimit)) {
      const ex = getExerciseById(item.exerciseId);
      if (!ex) continue;
      let chosen = ex;
      if (!isExerciseAvailable(ex)) {
        const alt = state.exercises.find(c => c.muscle === ex.muscle && isExerciseAvailable(c) && !exercises.some(e => e.exerciseId === c.id));
        if (alt) chosen = alt; else continue;
      }
      const sug = getOverloadSuggestion(chosen.id, item.repMin, item.repMax);
      const count = chosen.type === 'cardio' ? (item.targetSets || 1) : Math.max(2, Math.min(6, (item.targetSets || 3) + durMode.setDelta));
      const restSec = Math.max(45, Math.round(((item.restSec || chosen.defaultRestSec || 90) * durMode.restScale) / 15) * 15);
      const sets = Array.from({ length: count }, (_, i) => ({
        weight: sug.suggestedWeight,
        reps: chosen.type === 'cardio' ? sug.suggestedReps : (sug.prevSets[i]?.reps || item.repMin || 10),
        rpe: 8, done: false, isPR: false
      }));
      exercises.push({ exerciseId: chosen.id, repMin: item.repMin || 8, repMax: item.repMax || 12, restSec, sets });
    }
    state.activeWorkout = { id: uid('wk'), name: tpl.name, durationPreset: durMode.label, startedAt: Date.now(), notes: '', exercises };
    persist(); ui.tab = 'workout'; ensureElapsedTicker(); render();
    showToast(`⚔️ Combat lancé : ${tpl.name} (${durMode.label})`, 'success');
  }

  function startFreeWorkout(name = 'Séance Libre', preset = []) {
    state.activeWorkout = { id: uid('wk'), name, startedAt: Date.now(), notes: '', exercises: preset };
    persist(); ui.tab = 'workout'; ensureElapsedTicker(); render();
  }

  function checkSetIsPR(exerciseId, weight, reps) {
    const ex = getExerciseById(exerciseId);
    const rec = getExerciseBestRecord(exerciseId);
    const w = Number(weight) || 0, r = Number(reps) || 0;
    if (r <= 0 || !rec) return false;
    if (ex && ex.type === 'cardio') return r > rec.bestReps || (r >= rec.bestReps && w > rec.bestWeight);
    if (ex && ex.type === 'bodyweight') return r > rec.bestReps;
    return calcE1RM(w, r) > rec.bestE1RM && w > 0;
  }

  function finishActiveWorkout() {
    const aw = state.activeWorkout;
    if (!aw) return;
    const cleaned = aw.exercises.map(e => ({ exerciseId: e.exerciseId, sets: e.sets.filter(s => s.done && (Number(s.reps) || 0) > 0) })).filter(e => e.sets.length > 0);
    if (!cleaned.length) { showToast('Valide au moins une série (✓) avant de terminer !', 'warning'); return; }

    const prevComp = getCompanionInfo();
    const prevRanked = getGlobalRankedSummary();
    const prevCamp = (() => { const t = state.activeWorkout; state.activeWorkout = null; const c = getCampaignProgress(); state.activeWorkout = t; return c; })();

    const durationSec = Math.max(60, Math.floor((Date.now() - aw.startedAt) / 1000));
    let setCount = 0, prCount = 0;
    cleaned.forEach(e => e.sets.forEach(s => { setCount++; if (s.isPR) prCount++; }));
    const xpEarned = 60 + setCount * 12 + prCount * 35;

    const completed = { id: aw.id, date: new Date().toISOString(), name: aw.name || 'Séance', durationSec, notes: aw.notes || '', exercises: cleaned, xpEarned };
    const dmgDealt = calcWorkoutBossDamage(completed, prevCamp.unlockedRelics);

    state.workouts.push(completed);
    state.activeWorkout = null;
    stopRestTimer();
    if (ui.elapsedIntervalId) clearInterval(ui.elapsedIntervalId);

    // v4 Loot: ForgeBalls, Raid Charges & Psychic Barrier damage on Mewtwo
    const lootBalls = { forge: 2, hyper: (setCount >= 10 || prCount >= 1) ? 1 : 0, master: 0, raid: 1 };
    state.rpg.balls.forge += lootBalls.forge;
    state.rpg.balls.hyper += lootBalls.hyper;
    state.rpg.raidCharges = Math.min(9, (state.rpg.raidCharges || 0) + lootBalls.raid);
    const mewtwoChip = Math.round(dmgDealt * 0.35);
    if (state.rpg.mewtwo && state.rpg.mewtwo.hp > 0) {
      state.rpg.mewtwo.hp = Math.max(0, state.rpg.mewtwo.hp - mewtwoChip);
    }

    const newComp = getCompanionInfo();
    const newCamp = getCampaignProgress();
    if ((newComp.level >= 10 || newCamp.defeatedCount >= 3) && !state.rpg.mewtwo.captured && state.rpg.balls.master === 0 && !state.rpg.masterAwarded) {
      state.rpg.balls.master += 1;
      state.rpg.masterAwarded = true;
      lootBalls.master = 1;
    }
    const bossDefeated = newCamp.defeatedCount > prevCamp.defeatedCount ? STORY_CHAPTERS[prevCamp.currentIdx] : null;
    if (bossDefeated) {
      state.rpg.balls.hyper += 1;
      state.rpg.raidCharges = Math.min(9, state.rpg.raidCharges + 1);
      lootBalls.hyper += 1;
      lootBalls.raid += 1;
    }
    persist();

    const newRanked = getGlobalRankedSummary();
    const mmrDelta = newRanked.isRanked ? (newRanked.globalMmr - (prevRanked.isRanked ? prevRanked.globalMmr : newRanked.globalMmr)) : 0;
    const promoted = newRanked.isRanked && (!prevRanked.isRanked || newRanked.globalRank.rankScore > prevRanked.globalRank.rankScore);
    const leveledUp = newComp.level > prevComp.level;
    const evolved = newComp.stageIdx > prevComp.stageIdx;
    if (leveledUp || bossDefeated || promoted) playSound('crit');

    const wildSpotId = pickWildEncounter();
    ui.tab = 'adventure';
    render();
    openVictoryModal({ completed, dmgDealt, xpEarned, prCount, prevComp, newComp, leveledUp, evolved, bossDefeated, prevRanked, newRanked, mmrDelta, promoted, lootBalls, wildSpotId });
  }

  // ============================================================
  // SVG CHARTS
  // ============================================================
  function renderLineChartSVG(points, unit = 'kg') {
    if (!points || !points.length) return `<div class="text-sm muted text-center p-4">Pas encore assez de données pour tracer la courbe.</div>`;
    const W = 580, H = 200, padL = 46, padR = 16, padT = 18, padB = 32;
    const vals = points.map(p => p.value);
    let minV = Math.min(...vals), maxV = Math.max(...vals);
    if (minV === maxV) { minV = Math.max(0, minV - 5); maxV += 5; }
    else { const m = (maxV - minV) * 0.14; minV = Math.max(0, minV - m); maxV += m; }
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const coords = points.map((p, i) => ({
      x: points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW,
      y: padT + plotH - ((p.value - minV) / (maxV - minV)) * plotH,
      ...p
    }));
    const poly = coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const area = `M ${coords[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} ` + coords.map(c => `L ${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ') + ` L ${coords[coords.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`;
    let grid = '';
    for (let i = 0; i <= 4; i++) {
      const f = i / 4, y = padT + plotH - f * plotH, val = minV + f * (maxV - minV);
      grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3" /><text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="12" fill="var(--muted-foreground)">${fmtNum(val, val < 20 ? 1 : 0)}</text>`;
    }
    const step = Math.max(1, Math.ceil(coords.length / 6));
    const xLbl = coords.map((c, i) => (i % step === 0 || i === coords.length - 1) ? `<text x="${c.x.toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--muted-foreground)">${esc(c.label)}</text>` : '').join('');
    const dots = coords.map(c => `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.5" fill="var(--card)" stroke="var(--chart-1)" stroke-width="2.5"><title>${esc(c.label)} : ${fmtNum(c.value, 1)} ${esc(unit)}</title></circle>`).join('');
    return `<div style="overflow-x:auto;"><svg viewBox="0 0 ${W} ${H}" style="width:100%;min-width:300px;height:auto;"><defs><linearGradient id="lcg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--chart-1)" stop-opacity="0.24"/><stop offset="100%" stop-color="var(--chart-1)" stop-opacity="0.01"/></linearGradient></defs>${grid}<path d="${area}" fill="url(#lcg)"/><polyline fill="none" stroke="var(--chart-1)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${poly}"/>${dots}${xLbl}</svg></div>`;
  }

  function renderWeeklyVolumeBarsSVG() {
    const weeks = [], nowStart = getWeekStart(new Date());
    for (let i = 7; i >= 0; i--) {
      const ws = new Date(nowStart); ws.setDate(ws.getDate() - i * 7);
      const we = new Date(ws); we.setDate(we.getDate() + 7);
      let vol = 0;
      for (const wk of state.workouts) { const t = new Date(wk.date).getTime(); if (t >= ws.getTime() && t < we.getTime()) vol += getWorkoutVolume(wk); }
      weeks.push({ label: ws.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }), vol });
    }
    const maxVol = Math.max(1000, ...weeks.map(w => w.vol));
    const W = 560, H = 170, padL = 46, padR = 14, padT = 18, padB = 30, plotW = W - padL - padR, plotH = H - padT - padB, barW = Math.min(38, (plotW / weeks.length) * 0.56);
    const bars = weeks.map((w, i) => {
      const cx = padL + (i + 0.5) * (plotW / weeks.length), bh = (w.vol / maxVol) * plotH, y = padT + plotH - bh;
      return `<rect x="${(cx - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, bh).toFixed(1)}" rx="5" fill="${i === 7 ? 'var(--primary)' : 'var(--chart-2)'}" opacity="${w.vol > 0 ? '0.9' : '0.25'}"/>${w.vol > 0 ? `<text x="${cx.toFixed(1)}" y="${Math.max(13, y - 5).toFixed(1)}" text-anchor="middle" font-size="12" fill="var(--muted-foreground)">${(w.vol / 1000).toFixed(1)}t</text>` : ''}<text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--muted-foreground)">${esc(w.label.split(' ')[0])}</text>`;
    }).join('');
    return `<div style="overflow-x:auto;"><svg viewBox="0 0 ${W} ${H}" style="width:100%;min-width:300px;height:auto;"><line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="var(--border)"/><text x="${padL - 8}" y="${padT + 4}" text-anchor="end" font-size="12" fill="var(--muted-foreground)">${(maxVol / 1000).toFixed(1)}t</text><text x="${padL - 8}" y="${padT + plotH}" text-anchor="end" font-size="12" fill="var(--muted-foreground)">0</text>${bars}</svg></div>`;
  }

  function renderDurationSelector() {
    const curr = state.settings.preferredDuration || 'medium';
    return `<div class="flex items-center gap-1-5 flex-wrap"><span class="text-xs muted">Temps dispo :</span>${DURATION_MODES.map(d => `<button data-action="set-duration-mode" data-dur="${d.id}" class="${curr === d.id ? 'btn-primary' : 'btn-secondary'} px-2-5 py-1 text-xs">⏱ ${esc(d.label)}</button>`).join('')}</div>`;
  }

  // ============================================================
  // HEADER (WITH REAL BRAND LOGO!) & MOBILE BOTTOM NAV
  // ============================================================
  function renderHeader() {
    const comp = getCompanionInfo();
    const ranked = getGlobalRankedSummary();
    const { thisWeekCount, streak, goal } = getWeeklyStreakAndCount();
    const tabs = [
      { id: 'adventure', label: 'Aventure & QG', mob: 'QG', ico: '🛡️' },
      { id: 'workout', label: state.activeWorkout ? 'Combat ●' : 'Séance', mob: state.activeWorkout ? 'Combat' : 'Séance', ico: '⚔️' },
      { id: 'quests', label: 'Histoire & Quêtes', mob: 'Histoire', ico: '📖' },
      { id: 'photos', label: `Photos (${state.progressPhotos.length})`, mob: 'Photos', ico: '📸' },
      { id: 'library', label: 'Salle & Exos', mob: 'Salle', ico: '🏋️' },
      { id: 'progress', label: 'Ranked & Courbes', mob: 'Ranked', ico: '🏆' }
    ];

    return `
      <header class="mb-4">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div class="flex items-center gap-2-5 min-w-0">
            <img src="./icon-192.png" alt="FORGE QUEST" class="app-logo" />
            <div class="min-w-0">
              <div class="flex items-center gap-1-5 flex-wrap">
                <h1 class="text-lg font-bold" style="margin:0;letter-spacing:-0.01em;">FORGE QUEST</h1>
                <span class="badge badge-primary">Niv. ${comp.level}</span>
                <button data-action="open-ranked-modal" class="rank-pill" title="Voir ton Classement Natty SMITE (${ranked.morpho.heightCm}cm · ${ranked.morpho.weightKg}kg)">
                  ${renderRankCrestSVG(ranked.globalRank, 18)}
                  <span style="color:${ranked.globalRank ? ranked.globalRank.tier.color : 'var(--muted-foreground)'};">${ranked.globalRank ? esc(ranked.globalRank.fullLabel) : 'Non classé'}</span>
                </button>
              </div>
              <div class="text-xs muted">Natty ${ranked.morpho.heightCm} cm · ${ranked.morpho.weightKg} kg</div>
            </div>
          </div>

          <div class="flex items-center gap-1-5 flex-wrap">
            <div class="surface-subtle px-2-5 py-1 text-xs tabular-nums flex items-center gap-1-5">
              <span>🔥 <strong>${streak}</strong></span>
              <span class="muted">|</span>
              <span>🎯 <strong>${thisWeekCount}/${goal}</strong></span>
            </div>
            <button data-action="toggle-theme" class="btn-secondary px-2 py-1 text-xs" title="Changer thème">${state.settings.theme === 'light' ? '🌙' : '☀️'}</button>
            <button data-action="open-settings" class="btn-secondary px-2 py-1 text-xs" title="Options">⚙️</button>
          </div>
        </div>

        ${state.settings.isDemoData ? `
          <div class="surface-subtle px-3 py-2 mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="muted"><strong style="color:var(--foreground);">Mode Aperçu :</strong> 4 séances exemples chargées pour explorer le jeu.</span>
            <button data-action="reset-real" class="btn-primary px-2-5 py-1 text-xs">Commencer ma vraie partie (Niv. 1)</button>
          </div>
        ` : ''}

        <nav class="desktop-nav no-scrollbar">
          ${tabs.map(t => `<button data-action="switch-tab" data-tab="${t.id}" class="tab-btn ${ui.tab === t.id ? 'active' : ''}">${esc(t.label)}</button>`).join('')}
        </nav>

        <nav class="mobile-bottom-nav" aria-label="Navigation principale">
          ${tabs.map(t => `<button data-action="switch-tab" data-tab="${t.id}" class="mob-tab ${ui.tab === t.id ? 'active' : ''}"><span class="mob-ico">${t.ico}</span><span>${esc(t.mob)}</span></button>`).join('')}
        </nav>
      </header>
    `;
  }

  // ============================================================
  // TAB 1: AVENTURE & QG (EPIC BOSS PHASES + RELICS + COMPANION)
  // ============================================================
  function renderAdventureTab() {
    const comp = getCompanionInfo();
    const camp = getCampaignProgress();
    const ranked = getGlobalRankedSummary();
    const muscleSets = getMuscleSetsLast7Days();
    const todayRec = getSuggestedTodayTemplate();
    const currDur = state.settings.preferredDuration || 'medium';
    const estMins = todayRec.tpl ? estimateTemplateMinutes(todayRec.tpl, currDur) : 60;
    const pecsH = getHoursSinceMuscle('Pectoraux'), dosH = getHoursSinceMuscle('Dos'), absH = getHoursSinceMuscle('Abdos & Lombaires');

    const statDefs = [
      { label: 'ATK · Pecs', val: comp.stats.ATK, color: 'var(--chart-1)' },
      { label: 'DEF · Dos', val: comp.stats.DEF, color: 'var(--chart-2)' },
      { label: 'CORE · Abdos', val: comp.stats.CORE, color: 'var(--warning)' },
      { label: 'VIT · Jambes/Cardio', val: comp.stats.VIT, color: 'var(--success)' },
      { label: 'TEC · Bras/Épaules', val: comp.stats.TEC, color: 'var(--chart-4)' }
    ];

    const mw = state.rpg.mewtwo || { hp: 10000, maxHp: 10000, defeatedCount: 0, captured: false };
    const mwPct = Math.max(0, Math.min(100, Math.round((mw.hp / mw.maxHp) * 100)));
    const mwWeakened = mwPct <= 25;
    const caughtCount = (state.rpg.captured || []).length;
    const totalDex = Object.keys(COMPANION_SPECIES).length;

    return `
      <div class="stack-4">
        <section class="grid grid-hero gap-4">
          <!-- Companion Collector Card -->
          <div class="surface-card p-4 flex flex-col justify-between gap-3 ${comp.speciesId === 'mewtwo' ? 'mewtwo-card shine-card' : ''}">
            <div class="flex flex-col sm-row-start gap-3 items-center">
              <div class="companion-pedestal shrink-0">
                ${renderCompanionSVG(comp.speciesId, comp.stageIdx, 122)}
                <div class="flex items-center gap-1 mt-1">
                  <span class="rarity-pill rarity-${comp.species.rarity}">${esc(comp.species.rarityLabel)}</span>
                  <span class="badge">Stade ${comp.stageIdx + 1}/4</span>
                </div>
              </div>

              <div class="flex-1 min-w-0 w-full stack-2">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <div class="flex items-center gap-2 flex-wrap">
                      <h2 class="text-base font-bold" style="margin:0;">${esc(comp.displayName)}</h2>
                      <span class="badge" style="background:var(--primary);color:var(--primary-foreground);">Niv. ${comp.level}</span>
                    </div>
                    <div class="text-xs muted mt-1">${esc(comp.stage.title)} · <span style="color:${comp.species.color};font-weight:600;">${esc(comp.species.element)}</span></div>
                    <div class="text-xs text-success font-semibold mt-1">⚡ Passif : ${esc(comp.species.passiveText || '')}</div>
                  </div>
                </div>

                <div>
                  <div class="flex justify-between text-xs mb-1 tabular-nums">
                    <span class="font-semibold">EXP : ${fmtNum(comp.xp)}</span>
                    <span class="muted">${comp.nextStage ? `Évolue en ${esc(comp.nextStage.name)} (Niv. ${comp.nextStage.minLvl})` : 'Forme Ultime !'}</span>
                  </div>
                  <div class="bar-track"><div class="bar-fill" style="width:${comp.pct}%;background:${comp.species.color};"></div></div>
                  <div class="text-xs muted mt-1 tabular-nums">Encore ${fmtNum(comp.toNext)} XP → Niv. ${comp.level + 1}</div>
                </div>

                <div class="stack-2 pt-2">
                  ${statDefs.map(st => `
                    <div class="flex items-center gap-2 text-xs">
                      <span style="width:118px;" class="muted truncate">${esc(st.label)}</span>
                      <div class="bar-track bar-track-sm flex-1"><div class="bar-fill" style="width:${st.val}%;background:${st.color};"></div></div>
                      <span style="width:24px;" class="text-right font-semibold tabular-nums">${st.val}</span>
                    </div>
                  `).join('')}
                </div>
              </div>
            </div>

            <div class="divider-t pt-2 flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1-5">
                <span class="text-xs muted">Attaques :</span>
                ${comp.learnedSkills.map(sk => `<span class="badge">✦ ${esc(sk)}</span>`).join('')}
              </div>
              <div class="flex flex-wrap gap-1-5">
                <button data-action="open-wild-hunt" class="btn-primary px-2-5 py-1-5 text-xs">🎯 Chasser (${state.rpg.balls.forge + state.rpg.balls.hyper + state.rpg.balls.master} Balls)</button>
                <button data-action="open-companion-modal" class="btn-secondary px-2-5 py-1-5 text-xs">📖 ForgeDex (${caughtCount}/${totalDex})</button>
              </div>
            </div>
          </div>

          <!-- EPIC BOSS ENCOUNTER CARD -->
          <div class="surface-card p-4 flex flex-col justify-between gap-3 ${camp.isEnraged ? 'boss-enraged-box' : ''}">
            <div class="stack-2-5">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1-5 flex-wrap">
                  <span class="badge badge-primary">${esc(camp.chapter.actLabel)}</span>
                  ${camp.isEnraged ? `<span class="badge badge-error">🔴 PHASE ENRAGÉE</span>` : ''}
                </div>
                <button data-action="open-chapter-lore" data-idx="${camp.currentIdx}" class="text-link text-xs">📖 Lire l’Acte</button>
              </div>

              <div class="flex items-center gap-3 mt-2">
                <div class="surface-subtle flex items-center justify-center text-2xl shrink-0" style="width:52px;height:52px;">${camp.chapter.bossIcon}</div>
                <div class="min-w-0">
                  <h3 class="text-sm font-bold" style="margin:0;">${esc(camp.chapter.bossName)}</h3>
                  <div class="text-xs muted">${esc(camp.chapter.title)} · ${esc(camp.chapter.bossTitle)}</div>
                </div>
              </div>

              <div class="surface-subtle p-3 stack-2 mt-2">
                <div class="flex justify-between text-xs tabular-nums">
                  <span class="font-bold">PV DU GARDIEN</span>
                  <strong>${camp.allCleared ? 'VAINCU 👑' : `${fmtNum(camp.bossHpLeft)} / ${fmtNum(camp.chapter.hp)}`}</strong>
                </div>
                <div class="bar-track bar-track-lg bar-track-bg">
                  <div class="bar-fill" style="width:${camp.bossHpPct}%;background:${camp.isEnraged ? 'var(--warning)' : 'var(--error)'};"></div>
                </div>
                <div class="text-xs muted">Butin : <strong style="color:var(--foreground);">${camp.chapter.relic.icon} ${esc(camp.chapter.relic.name)}</strong> (${esc(camp.chapter.relic.bonus)}) + ${camp.chapter.rewardXP} XP</div>
              </div>

              <div class="quote-box ${camp.isEnraged ? 'quote-box-enraged' : ''} text-xs italic mt-2">
                ${esc(camp.activeTaunt)}
              </div>
            </div>

            <!-- Unlocked Relics Strip -->
            <div class="divider-t pt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div class="flex items-center gap-1 flex-wrap">
                <span class="muted">Reliques (${camp.unlockedRelics.length}/8) :</span>
                ${camp.unlockedRelics.length ? camp.unlockedRelics.map(r => `<span title="${esc(r.name)} : ${esc(r.bonus)}" class="badge badge-success">${r.icon}</span>`).join('') : '<span class="muted">Terrasse KRAAG !</span>'}
              </div>
              <button data-action="switch-tab" data-tab="quests" class="text-link text-xs">Grimoire →</button>
            </div>
          </div>
        </section>

        <!-- NIVEAU BONUS : SANCTUAIRE PSY — RAID MEWTWO -->
        <section class="surface-card mewtwo-card shine-card p-4">
          <div class="flex flex-col sm-row items-center justify-between gap-4">
            <div class="flex items-center gap-3 min-w-0 w-full">
              <div class="shrink-0">${renderCompanionSVG('mewtwo', mw.captured ? 3 : 1, 92)}</div>
              <div class="min-w-0 flex-1 stack-2">
                <div class="flex items-center gap-1-5 flex-wrap">
                  <span class="badge mewtwo-badge">🟣 NIVEAU BONUS · RAID LÉGENDAIRE</span>
                  ${mw.captured ? `<span class="badge badge-success">✓ MEWTWO CAPTURÉ</span>` : (mwWeakened ? `<span class="badge badge-primary">⚡ CAPTURE OUVERTE !</span>` : '')}
                </div>
                <h2 class="text-base font-bold" style="margin:0;color:#e9d5ff;">Sanctuaire Azuré : MEWTWO</h2>
                <div class="text-xs muted">
                  ${mw.captured
                    ? 'Tu as dompté Mewtwo ! Équipe-le dans ton ForgeDex (+15 % Dégâts Boss & +15 % XP) ou relance un Raid Revanche.'
                    : 'Brise sa Barrière Psychique en combat (ou via tes séances) jusqu’à ≤ 25 % pour tenter de capturer MEWTWO !'}
                </div>
                <div>
                  <div class="flex justify-between text-xs mb-1 tabular-nums">
                    <span class="font-semibold" style="color:#d8b4fe;">Barrière Psychique</span>
                    <strong>${fmtNum(mw.hp)} / ${fmtNum(mw.maxHp)} PV (${mwPct}%)</strong>
                  </div>
                  <div class="bar-track bar-track-lg bar-track-bg">
                    <div class="bar-fill" style="width:${mwPct}%;background:linear-gradient(90deg,#9333ea,#e879f9);"></div>
                  </div>
                </div>
              </div>
            </div>
            <div class="flex flex-col gap-2 shrink-0 w-full sm-w-72" style="max-width:210px;">
              <button data-action="open-mewtwo-raid" class="btn-psychic px-3 py-2-5 text-xs w-full">
                ${mw.captured ? '🟣 Raid Revanche Mewtwo' : (mwWeakened ? '🟣 Capturer MEWTWO !' : `⚡ Entrer dans le Raid (${state.rpg.raidCharges}⚡)`)}
              </button>
              <div class="text-xs muted text-center tabular-nums">
                ⚡ ${state.rpg.raidCharges} charges · 🔴 ${state.rpg.balls.forge} · 🟡 ${state.rpg.balls.hyper} · 🟣 ${state.rpg.balls.master}
              </div>
            </div>
          </div>
        </section>

        <!-- SMITE-STYLE 100% NATTY RANKED CARD -->
        <section class="surface-card p-4 stack-3">
          <div class="flex flex-col sm-row justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              ${renderRankCrestSVG(ranked.globalRank, 66)}
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="text-xs font-bold text-primary">🏆 RANKED 100% NATTY</span>
                  <span class="badge">${ranked.morpho.heightCm} cm · ${ranked.morpho.weightKg} kg</span>
                  ${ranked.globalRank?.isPromoClose ? `<span class="badge badge-primary">🔥 MATCH DE PROMO</span>` : ''}
                </div>
                <div class="flex items-baseline gap-2 flex-wrap mt-1">
                  <h2 class="text-lg font-bold" style="margin:0;color:${ranked.globalRank ? ranked.globalRank.tier.color : 'var(--foreground)'};">
                    ${ranked.globalRank ? esc(ranked.globalRank.fullLabel) : 'Matchs de Placement (0/5)'}
                  </h2>
                  ${ranked.globalRank ? `<span class="text-xs muted tabular-nums">${fmtNum(ranked.globalMmr)} MMR · ${ranked.globalRank.tp} TP</span>` : ''}
                </div>
                <div class="text-xs muted mt-1">
                  ${ranked.globalRank
                    ? `${esc(ranked.globalRank.tier.nattyLabel)} · Estimé <strong style="color:var(--foreground);">Top ${fmtNum(ranked.globalRank.topPct, 1)} %</strong> des pratiquants naturels (${ranked.rankedPillars}/5 zones classées)`
                    : 'Enregistre tes premières séries pour décrocher ton rang SMITE Natty (Bronze V → Grand Maître) !'}
                </div>
              </div>
            </div>

            <div class="flex flex-col justify-center gap-2 shrink-0">
              <button data-action="open-ranked-modal" class="btn-primary px-3 py-2 text-xs">🏆 Paliers Natty &amp; Classement</button>
              <button data-action="open-settings" class="btn-secondary px-3 py-1-5 text-xs">Gabarit (${ranked.morpho.heightCm}cm / ${ranked.morpho.weightKg}kg)</button>
            </div>
          </div>

          ${ranked.globalRank ? `
            <div>
              <div class="flex justify-between text-xs mb-1 tabular-nums">
                <span class="font-semibold">${ranked.globalRank.tp} / 100 TP</span>
                <span class="muted">Prochaine division : <strong style="color:var(--foreground);">${esc(ranked.globalRank.nextRankLabel)}</strong></span>
              </div>
              <div class="bar-track"><div class="bar-fill" style="width:${ranked.globalRank.tp}%;background:${ranked.globalRank.tier.color};"></div></div>
            </div>
          ` : ''}

          <!-- 5 Pillars Mini Ranks -->
          <div class="rank-pillars">
            ${['Pecs', 'Dos', 'Abdos', 'Jambes', 'Bras'].map(p => {
              const pr = ranked.pillarResults[p];
              return `
                <div class="rank-pillar-card" data-action="open-ranked-modal" style="cursor:pointer;">
                  <div class="text-xs font-bold">${esc(p)}</div>
                  ${renderRankCrestSVG(pr.rank, 36)}
                  <div class="text-xs font-bold" style="color:${pr.rank ? pr.rank.tier.color : 'var(--muted-foreground)'};">${pr.rank ? esc(pr.rank.fullLabel) : '—'}</div>
                  <div class="text-xs muted tabular-nums">${pr.rank ? `${pr.mmr} MMR` : 'À placer'}</div>
                </div>
              `;
            }).join('')}
          </div>
        </section>

        <!-- Action Launcher + Duration -->
        <section class="surface-card p-4 stack-3">
          <div class="flex flex-col sm-row justify-between gap-3">
            <div class="min-w-0">
              <div class="text-xs font-semibold text-primary">⚔️ Prochaine Offensive recommandée</div>
              <h2 class="text-base font-bold mt-1" style="margin-bottom:4px;">${state.activeWorkout ? `Combat en cours : ${esc(state.activeWorkout.name)}` : esc(todayRec.tpl?.name || '')}</h2>
              <div class="text-xs muted">${state.activeWorkout ? 'Frappe le Boss série après série !' : esc(todayRec.reason)}</div>
            </div>
            <div class="flex flex-wrap gap-2 shrink-0">
              ${state.activeWorkout
                ? `<button data-action="switch-tab" data-tab="workout" class="btn-primary px-4 py-2-5 text-sm">Reprendre le combat →</button>`
                : `<button data-action="start-template" data-id="${todayRec.tpl?.id || 'tpl_pecs_abdos_a'}" class="btn-primary px-4 py-2-5 text-sm">Lancer (~${estMins}m) ⚔️</button>
                   <button data-action="open-generator" class="btn-secondary px-3 py-2-5 text-sm">⚡ Sur-mesure</button>`}
            </div>
          </div>

          <div class="divider-t pt-3 flex flex-col sm-row justify-between gap-2">
            ${renderDurationSelector()}
            <div class="flex flex-wrap gap-1-5 text-xs">
              <span class="surface-subtle px-2 py-1">Pecs : <strong>${pecsH === null ? 'Prêt' : `${pecsH}h`}</strong></span>
              <span class="surface-subtle px-2 py-1">Dos : <strong>${dosH === null ? 'Prêt' : `${dosH}h`}</strong></span>
              <span class="surface-subtle px-2 py-1">Abdos : <strong>${absH === null ? 'Prêt' : `${absH}h`}</strong></span>
            </div>
          </div>
        </section>

        <!-- Weekly Volume + Photo Evolution -->
        <section class="grid grid-auto-2 gap-4">
          <div class="surface-card p-4 stack-3">
            <div class="flex justify-between items-center">
              <h3 class="text-sm font-bold" style="margin:0;">Volume 7j (HARD · INTENSE · MIDDLE)</h3>
              <span class="text-xs muted">Séries / cible</span>
            </div>
            <div class="stack-2">
              ${MUSCLES.map(m => {
                const info = MUSCLE_TIERS[m], done = muscleSets[m] || 0, pct = Math.min(100, Math.round((done / info.target) * 100));
                return `
                  <div>
                    <div class="flex justify-between items-center text-xs mb-1">
                      <span class="flex items-center gap-1-5">
                        <span class="badge ${info.tier === 'HARD' ? 'badge-primary' : ''}">${info.tier}</span>
                        <span class="${info.tier === 'HARD' ? 'font-semibold' : ''}">${esc(m)}</span>
                      </span>
                      <span class="tabular-nums muted"><strong style="color:var(--foreground);">${done}</strong> / ${info.target}</span>
                    </div>
                    <div class="bar-track bar-track-sm"><div class="bar-fill" style="width:${pct}%;background:${done >= info.target ? 'var(--success)' : info.color};"></div></div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <div class="surface-card p-4 flex flex-col justify-between gap-3">
            <div class="stack-3">
              <div class="flex justify-between items-center">
                <h3 class="text-sm font-bold" style="margin:0;">📸 Journal Photo Évolution</h3>
                <button data-action="switch-tab" data-tab="photos" class="text-link text-xs">Avant / Après →</button>
              </div>
              ${state.progressPhotos.length === 0 ? `
                <div class="surface-subtle p-4 text-center stack-2">
                  <div class="text-2xl">📸</div>
                  <div class="text-sm font-semibold">Prends ta photo repère Jour 1 !</div>
                  <div class="text-xs muted">En fin de séance (congestion) ou à froid : 100 % privé sur ton téléphone, comparateur Avant/Après interactif + 30 XP par photo.</div>
                </div>
              ` : `
                <div class="grid grid-2 gap-2">
                  ${state.progressPhotos.slice(-2).map(p => {
                    const src = photoCache.get(p.id);
                    return `
                      <div class="photo-card">
                        ${src ? `<img src="${src}" alt="${esc(p.pose)}" class="photo-thumb" data-action="view-photo" data-id="${p.id}" />` : `<div class="p-4 text-center text-xs muted">Chargement...</div>`}
                        <div class="p-2 text-xs">
                          <div class="font-semibold truncate">${esc(p.pose)}</div>
                          <div class="muted">${fmtDateShort(p.date)} · Niv.${p.level || '?'}</div>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              `}
            </div>
            <button data-action="open-add-photo" class="btn-primary w-full py-2-5 text-xs">📸 Ajouter une photo d’évolution (+30 XP)</button>
          </div>
        </section>
      </div>
    `;
  }

  // ============================================================
  // TAB 2: ERGONOMIC THUMB-FIRST LIVE WORKOUT / BOSS COMBAT
  // ============================================================
  function renderWorkoutTab() {
    const aw = state.activeWorkout;
    if (!aw) {
      const currDur = state.settings.preferredDuration || 'medium';
      const durObj = getDurationMode(currDur);
      return `
        <div class="stack-4">
          <div class="surface-card p-4 stack-3">
            <div class="flex flex-wrap justify-between items-center gap-2">
              <div>
                <h2 class="text-base font-bold" style="margin:0;">Choisis ta durée &amp; entre dans l’Arène</h2>
                <div class="text-xs muted mt-1">${esc(durObj.desc)}</div>
              </div>
              <div class="flex gap-2">
                <button data-action="start-free" class="btn-secondary px-3 py-2 text-xs">+ Séance libre</button>
                <button data-action="open-generator" class="btn-primary px-3 py-2 text-xs">⚡ Générateur</button>
              </div>
            </div>
            ${renderDurationSelector()}
          </div>

          <div class="grid grid-auto-3 gap-3">
            ${state.templates.map(tpl => {
              const exSlice = tpl.exercises.slice(0, durObj.exLimit);
              const estMin = estimateTemplateMinutes(tpl, currDur);
              return `
                <div class="surface-card p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div class="flex justify-between items-start gap-2">
                      <div>
                        ${tpl.tag ? `<div class="text-xs font-semibold" style="color:${tpl.tag.includes('HARD') ? 'var(--primary)' : 'var(--muted-foreground)'};">${tpl.daySlot ? `J${tpl.daySlot} · ` : ''}${esc(tpl.tag)}</div>` : ''}
                        <h3 class="text-sm font-bold mt-1" style="margin-bottom:2px;">${esc(tpl.name)}</h3>
                      </div>
                      <span class="badge tabular-nums">~${estMin}m</span>
                    </div>
                    <div class="text-xs muted">${esc(tpl.focus)}</div>
                    <div class="stack-2 mt-2 text-xs muted">
                      ${exSlice.map(it => {
                        const ex = getExerciseById(it.exerciseId);
                        const sets = ex && ex.type === 'cardio' ? it.targetSets : Math.max(2, Math.min(6, (it.targetSets || 3) + durObj.setDelta));
                        const suf = ex && ex.type === 'cardio' ? `(${it.repMin}-${it.repMax}m)` : `(${sets}×${it.repMin}-${it.repMax})`;
                        return `<div class="truncate">• ${ex ? esc(ex.name) : 'Exo'} ${suf}</div>`;
                      }).join('')}
                    </div>
                  </div>
                  <button data-action="start-template" data-id="${tpl.id}" class="btn-primary w-full py-2-5 text-sm">Attaquer (${esc(durObj.label)}) ⚔️</button>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }

    const elapsed = Math.floor((Date.now() - aw.startedAt) / 1000);
    const camp = getCampaignProgress();
    const liveVol = getWorkoutVolume(aw);
    const liveSets = getWorkoutSetCount(aw);
    const liveDmg = calcWorkoutBossDamage(aw, camp.unlockedRelics);

    return `
      <div class="stack-4">
        <!-- Sticky Combat HUD -->
        <div class="surface-card p-3 sticky-live stack-2">
          <div class="flex flex-wrap justify-between items-center gap-2">
            <div class="min-w-0 flex-1">
              <input id="live-workout-name" type="text" value="${esc(aw.name)}" style="background:transparent;border:none;color:var(--foreground);font-weight:700;font-size:15px;width:100%;outline:none;" />
              <div class="flex items-center gap-2 text-xs muted tabular-nums flex-wrap mt-1">
                <span>⏱ <strong id="live-elapsed" style="color:var(--foreground);">${fmtDuration(elapsed)}</strong></span>
                <span>•</span>
                <span><strong style="color:var(--foreground);">${liveSets}</strong> sér.</span>
                <span>•</span>
                <span>⚔️ <strong class="text-primary">${fmtNum(liveDmg)}</strong> dég.</span>
                ${liveVol > 0 ? `<span>(${fmtNum(liveVol)} kg)</span>` : ''}
              </div>
            </div>
            <div class="flex gap-1-5 shrink-0">
              <button data-action="cancel-workout" class="btn-secondary px-2-5 py-2 text-xs">Fuir</button>
              <button data-action="finish-workout" class="btn-primary px-3-5 py-2 text-xs">Terminer ✓</button>
            </div>
          </div>

          <div class="surface-subtle px-3 py-2 flex items-center gap-2-5 ${ui.bossShake ? 'boss-shake' : ''} ${camp.isEnraged ? 'boss-enraged-box' : ''}">
            <span class="text-lg shrink-0">${camp.chapter.bossIcon}</span>
            <div class="flex-1 min-w-0">
              <div class="flex justify-between text-xs mb-1 tabular-nums">
                <span class="font-bold truncate">${esc(camp.chapter.bossName)} ${camp.isEnraged ? '🔴' : ''}</span>
                <span>${camp.allCleared ? 'VAINCU !' : `${fmtNum(camp.bossHpLeft)} PV`}</span>
              </div>
              <div class="bar-track bar-track-sm bar-track-bg"><div class="bar-fill" style="width:${camp.bossHpPct}%;background:${camp.isEnraged ? 'var(--warning)' : 'var(--error)'};"></div></div>
            </div>
          </div>

          <div id="rest-timer-bar" class="${ui.restTimer.running ? '' : 'hidden'} divider-t pt-2">
            <div class="flex justify-between items-center text-xs mb-1">
              <span class="font-bold">⏱ Repos : <strong id="rest-timer-text" class="tabular-nums text-base text-primary">${fmtDuration(ui.restTimer.remaining)}</strong></span>
              <div class="flex gap-1">
                <button data-action="rest-adjust" data-delta="-15" class="btn-secondary px-2 py-1 text-xs">-15s</button>
                <button data-action="rest-adjust" data-delta="15" class="btn-secondary px-2 py-1 text-xs">+15s</button>
                <button data-action="rest-stop" class="btn-secondary px-2 py-1 text-xs">Passer</button>
              </div>
            </div>
            <div class="bar-track bar-track-sm"><div id="rest-timer-fill" class="bar-fill" style="width:${ui.restTimer.total ? Math.round((ui.restTimer.remaining / ui.restTimer.total) * 100) : 0}%;background:var(--primary);"></div></div>
          </div>
        </div>

        <!-- Exercise Cards with Ergonomic +/- Thumb Steppers -->
        ${aw.exercises.length === 0 ? `
          <div class="surface-card p-4 text-center stack-3">
            <div class="text-sm muted">Ajoute ton premier exercice pour démarrer le combat.</div>
            <button data-action="open-add-exercise-live" class="btn-primary px-4 py-2-5 text-sm">+ Ajouter un exercice</button>
          </div>
        ` : aw.exercises.map((entry, exIdx) => {
          const ex = getExerciseById(entry.exerciseId);
          if (!ex) return '';
          const eq = getEquipmentById(ex.equipmentId);
          const stepVal = (eq && eq.stepKg) ? eq.stepKg : 2.5;
          const sug = getOverloadSuggestion(ex.id, entry.repMin || 8, entry.repMax || 12);
          const isBW = ex.type === 'bodyweight', isC = ex.type === 'cardio';
          const c1 = isC ? (ex.metricLabel || 'Niv/Vit') : isBW ? 'Lest (kg)' : 'Charge (kg)';
          const c2 = isC ? 'Durée (min)' : 'Reps';

          return `
            <div class="surface-card p-3-5 p-3 stack-3">
              <div class="flex flex-wrap justify-between items-start gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-1-5 flex-wrap">
                    <h3 class="text-sm font-bold" style="margin:0;">${esc(ex.name)}</h3>
                    <span class="badge">${esc(ex.muscle)}</span>
                  </div>
                  <div class="text-xs muted mt-1">${eq ? esc(eq.name) : ''} ${ex.cue ? `· <em>${esc(ex.cue)}</em>` : ''}</div>
                </div>
                <div class="flex gap-1 shrink-0">
                  <button data-action="start-rest" data-sec="${entry.restSec || 90}" class="btn-secondary px-2 py-1 text-xs">⏱ ${entry.restSec || 90}s</button>
                  <button data-action="open-swap-exercise" data-ex-idx="${exIdx}" class="btn-secondary px-2 py-1 text-xs" title="Remplacer">⇄</button>
                  <button data-action="remove-live-exercise" data-ex-idx="${exIdx}" class="btn-secondary px-2 py-1 text-xs text-error" title="Retirer">✕</button>
                </div>
              </div>

              <div class="surface-subtle px-3 py-2 text-xs muted">🎯 <strong style="color:var(--foreground);">Surcharge :</strong> ${esc(sug.label)}</div>

              <!-- Ergonomic Card Rows per Set -->
              <div class="stack-2">
                ${entry.sets.map((s, sIdx) => {
                  const prev = sug.prevSets[sIdx];
                  const pTxt = prev ? (isC ? `${prev.reps}m @ ${prev.weight}` : isBW ? `${prev.reps} reps` : `${prev.weight} kg × ${prev.reps}`) : 'Première fois';
                  return `
                    <div class="set-row-card ${s.done ? 'done' : ''}">
                      <div class="flex justify-between items-center text-xs">
                        <span class="font-bold">Série ${sIdx + 1} ${s.isPR ? '<span class="badge badge-primary">💥 CRIT PR !</span>' : ''}</span>
                        <div class="flex items-center gap-2">
                          <span class="muted tabular-nums">Préc. : ${esc(pTxt)}</span>
                          <button data-action="cycle-rpe" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="badge" style="cursor:pointer;border:none;" title="Changer le RPE">RPE ${s.rpe}</button>
                          <button data-action="remove-set" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="text-link muted text-xs" title="Supprimer">✕</button>
                        </div>
                      </div>

                      <div class="flex flex-wrap items-end justify-between gap-2">
                        <!-- Weight / Intensity Stepper -->
                        <div>
                          <div class="text-xs muted mb-1">${esc(c1)}</div>
                          <div class="stepper">
                            <button type="button" data-action="step-val" data-field="weight" data-delta="${-stepVal}" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="step-btn">−</button>
                            <input type="number" inputmode="decimal" step="${isC ? '0.1' : '0.5'}" min="0" value="${s.weight}" data-live-input="weight" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="step-input tabular-nums" />
                            <button type="button" data-action="step-val" data-field="weight" data-delta="${stepVal}" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="step-btn">+</button>
                          </div>
                        </div>

                        <!-- Reps / Duration Stepper -->
                        <div>
                          <div class="text-xs muted mb-1">${esc(c2)}</div>
                          <div class="stepper">
                            <button type="button" data-action="step-val" data-field="reps" data-delta="${isC ? -1 : -1}" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="step-btn">−</button>
                            <input type="number" inputmode="decimal" step="${isC ? '0.5' : '1'}" min="0" value="${s.reps}" data-live-input="reps" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="step-input tabular-nums" />
                            <button type="button" data-action="step-val" data-field="reps" data-delta="${isC ? 1 : 1}" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="step-btn">+</button>
                          </div>
                        </div>

                        <!-- Big Tactile Attack Validate Button -->
                        <button type="button" data-action="toggle-set-done" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="check-set-btn ${s.done ? 'checked' : ''}" title="Valider et attaquer le Boss">
                          ${s.done ? '✓' : '⚔️'}
                        </button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>

              <button data-action="add-set" data-ex-idx="${exIdx}" class="btn-secondary w-full py-2 text-xs">+ Ajouter ${isC ? 'un bloc' : 'une série'}</button>
            </div>
          `;
        }).join('')}

        <div class="surface-card p-3 stack-2">
          <button data-action="open-add-exercise-live" class="btn-secondary w-full py-2-5 text-sm">+ Ajouter un exercice</button>
          <textarea id="live-workout-notes" rows="2" class="input-field" placeholder="Journal de combat (congestion, crans de banc, ressenti)...">${esc(aw.notes)}</textarea>
        </div>
      </div>
    `;
  }

  // ============================================================
  // TAB 3: HISTOIRE ÉPIQUE (8 ACTES + RELIQUES), QUÊTES & OBJECTIFS
  // ============================================================
  function renderQuestsTab() {
    const weeklyQuests = getWeeklyQuests();
    const camp = getCampaignProgress();

    return `
      <div class="stack-4">
        <!-- Epic Story Grimoire -->
        <section class="surface-card p-4 stack-3">
          <div class="flex flex-wrap justify-between items-center gap-2">
            <div>
              <h2 class="text-base font-bold" style="margin:0;">📖 Les Chroniques de la Forge d’Acier</h2>
              <div class="text-xs muted mt-1">${esc(SAGA_PROLOGUE)}</div>
            </div>
          </div>

          <!-- Relic Vault -->
          <div class="surface-subtle p-3 stack-2">
            <div class="text-xs font-bold">Coffre des Reliques (${camp.unlockedRelics.length} / 8 forgées)</div>
            <div class="flex flex-wrap gap-1-5">
              ${STORY_CHAPTERS.map((ch, idx) => {
                const owned = idx < camp.defeatedCount;
                return `<span class="badge ${owned ? 'badge-success' : ''}" style="${owned ? '' : 'opacity:0.45;'}" title="${esc(ch.relic.name)} : ${esc(ch.relic.bonus)}">${owned ? ch.relic.icon : '🔒'} ${esc(ch.relic.name)}</span>`;
              }).join('')}
            </div>
          </div>

          <!-- 8 Epic Acts -->
          <div class="stack-2">
            ${STORY_CHAPTERS.map((ch, idx) => {
              const defeated = idx < camp.defeatedCount;
              const active = idx === camp.currentIdx && !camp.allCleared;
              const locked = idx > camp.currentIdx;
              return `
                <div class="surface-subtle p-3 ${active && camp.isEnraged ? 'boss-enraged-box' : ''}" style="${active && !camp.isEnraged ? 'border-color:var(--primary);' : ''}${locked ? 'opacity:0.55;' : ''}">
                  <div class="flex flex-wrap justify-between items-center gap-2 mb-1">
                    <div class="flex items-center gap-2-5">
                      <span class="text-xl">${locked ? '🔒' : ch.bossIcon}</span>
                      <div>
                        <div class="text-xs font-bold text-primary">${esc(ch.actLabel)} — ${esc(ch.title)}</div>
                        <div class="text-sm font-bold">${esc(ch.bossName)} <span class="text-xs muted font-medium">(${fmtNum(ch.hp)} PV)</span></div>
                      </div>
                    </div>
                    <div class="flex items-center gap-2">
                      <span class="badge ${defeated ? 'badge-success' : active ? (camp.isEnraged ? 'badge-error' : 'badge-primary') : ''}">
                        ${defeated ? 'Terrassé ✓' : active ? `${camp.isEnraged ? '🔴 ENRAGÉ ' : ''}${camp.bossHpPct}% PV` : 'Verrouillé'}
                      </span>
                      ${!locked ? `<button data-action="open-chapter-lore" data-idx="${idx}" class="btn-secondary px-2 py-1 text-xs">Lire</button>` : ''}
                    </div>
                  </div>
                  <div class="text-xs muted">${defeated ? esc(ch.victoryText) : locked ? `Terrasse ${esc(STORY_CHAPTERS[idx - 1].bossName)} pour débloquer cet Acte.` : esc(ch.lore)}</div>
                  <div class="text-xs mt-1">Butin : <strong>${ch.relic.icon} ${esc(ch.relic.name)}</strong> (${esc(ch.relic.bonus)}) · +${ch.rewardXP} XP</div>
                </div>
              `;
            }).join('')}
          </div>
        </section>

        <!-- Personal Factual Goals -->
        <section class="surface-card p-4 stack-3">
          <div class="flex flex-wrap justify-between items-center gap-2">
            <div>
              <h2 class="text-base font-bold" style="margin:0;">🎯 Mes Objectifs Chiffrés</h2>
              <div class="text-xs muted">Calculés automatiquement sur tes vraies perfs — bonus XP à la clé</div>
            </div>
            <button data-action="open-add-goal" class="btn-primary px-3 py-1-5 text-xs">+ Nouvel objectif</button>
          </div>
          <div class="grid grid-auto-2 gap-3">
            ${state.goals.map(g => {
              const curr = getGoalCurrentValue(g), pct = Math.min(100, Math.round((curr / Math.max(1, g.targetValue)) * 100)), done = curr >= g.targetValue;
              return `
                <div class="surface-subtle p-3 stack-2">
                  <div class="flex justify-between items-start gap-2">
                    <div class="min-w-0">
                      <div class="text-sm font-semibold">${done ? '✅ ' : '🎯 '}${esc(g.title)}</div>
                      <div class="text-xs muted">Récompense : +${g.xpReward} XP</div>
                    </div>
                    <button data-action="delete-goal" data-id="${g.id}" class="text-link text-xs muted">✕</button>
                  </div>
                  <div class="flex justify-between text-xs tabular-nums">
                    <strong>${fmtNum(curr, curr % 1 ? 1 : 0)} ${esc(g.unit)}</strong>
                    <span class="muted">Cible : ${g.targetValue} ${esc(g.unit)} (${pct}%)</span>
                  </div>
                  <div class="bar-track bar-track-sm bar-track-bg"><div class="bar-fill" style="width:${pct}%;background:${done ? 'var(--success)' : 'var(--primary)'};"></div></div>
                </div>
              `;
            }).join('')}
          </div>
        </section>

        <!-- Weekly Quests -->
        <section class="surface-card p-4 stack-3">
          <div class="flex justify-between items-center">
            <h2 class="text-base font-bold" style="margin:0;">Quêtes de la Semaine (7j)</h2>
            <span class="text-xs font-semibold tabular-nums">${weeklyQuests.filter(q => q.current >= q.target).length}/${weeklyQuests.length}</span>
          </div>
          <div class="grid grid-auto-3 gap-2-5">
            ${weeklyQuests.map(q => {
              const done = q.current >= q.target, pct = Math.min(100, Math.round((q.current / q.target) * 100));
              return `
                <div class="surface-subtle p-3 stack-2">
                  <div class="flex justify-between items-start gap-2">
                    <div class="flex items-center gap-2 min-w-0">
                      <span class="text-lg">${q.icon}</span>
                      <div class="min-w-0">
                        <div class="text-xs font-semibold truncate">${esc(q.title)}</div>
                        <div class="text-xs muted">${q.tier} · +${q.xp} XP</div>
                      </div>
                    </div>
                    ${done ? '<span class="text-success font-bold">✓</span>' : ''}
                  </div>
                  <div class="flex justify-between text-xs muted tabular-nums"><span>${q.current} / ${q.target}</span><span>${pct}%</span></div>
                  <div class="bar-track bar-track-sm bar-track-bg"><div class="bar-fill" style="width:${pct}%;background:${done ? 'var(--success)' : 'var(--primary)'};"></div></div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      </div>
    `;
  }

  // ============================================================
  // TAB 4: PHOTOS ÉVOLUTION + AVANT / APRÈS
  // ============================================================
  function renderPhotosTab() {
    const poses = ['Toutes', ...PHOTO_POSES];
    const sorted = [...state.progressPhotos].sort((a, b) => new Date(a.date) - new Date(b.date));
    const filtered = sorted.filter(p => ui.photoPoseFilter === 'Toutes' || p.pose === ui.photoPoseFilter);

    let beforePhoto = null, afterPhoto = null;
    if (filtered.length >= 2) {
      beforePhoto = filtered.find(p => p.id === ui.compareBeforeId) || filtered[0];
      afterPhoto = filtered.find(p => p.id === ui.compareAfterId) || filtered[filtered.length - 1];
      if (beforePhoto.id === afterPhoto.id) afterPhoto = filtered[filtered.length - 1];
      ui.compareBeforeId = beforePhoto.id;
      ui.compareAfterId = afterPhoto.id;
    }

    const beforeSrc = beforePhoto ? photoCache.get(beforePhoto.id) : null;
    const afterSrc = afterPhoto ? photoCache.get(afterPhoto.id) : null;
    const daysDiff = (beforePhoto && afterPhoto) ? Math.max(0, Math.round((new Date(afterPhoto.date) - new Date(beforePhoto.date)) / 86400000)) : 0;

    return `
      <div class="stack-4">
        <section class="surface-card p-4 flex flex-col sm-row justify-between gap-3">
          <div>
            <h2 class="text-base font-bold" style="margin:0;">📸 Journal Photo Évolution</h2>
            <div class="text-xs muted mt-1">100 % privé sur ton téléphone (IndexedDB) · +30 XP par photo enregistrée !</div>
          </div>
          <button data-action="open-add-photo" class="btn-primary px-4 py-2-5 text-sm shrink-0">+ Prendre / Ajouter une photo</button>
        </section>

        <div class="flex gap-1-5 no-scrollbar" style="overflow-x:auto;">
          ${poses.map(p => `<button data-action="filter-photo-pose" data-pose="${esc(p)}" class="btn-pill ${ui.photoPoseFilter === p ? 'btn-primary' : 'btn-secondary'}">${esc(p)}</button>`).join('')}
        </div>

        ${filtered.length >= 2 && beforeSrc && afterSrc ? `
          <section class="surface-card p-4 stack-3">
            <div class="flex flex-wrap justify-between items-center gap-2">
              <div>
                <h3 class="text-sm font-bold" style="margin:0;">Comparateur Avant / Après</h3>
                <div class="text-xs muted">Glisse le curseur pour comparer ton physique (${daysDiff} jour(s) d’écart)</div>
              </div>
              <span class="badge badge-success">+${daysDiff} jours</span>
            </div>

            <div class="grid grid-2 gap-2">
              <div>
                <label class="text-xs muted">AVANT</label>
                <select id="compare-before-select" class="input-field mt-1">${filtered.map(p => `<option value="${p.id}" ${p.id === beforePhoto.id ? 'selected' : ''}>${fmtDateShort(p.date)} — ${esc(p.pose)}${p.weightKg ? ` (${p.weightKg} kg)` : ''}</option>`).join('')}</select>
              </div>
              <div>
                <label class="text-xs muted">APRÈS</label>
                <select id="compare-after-select" class="input-field mt-1">${filtered.map(p => `<option value="${p.id}" ${p.id === afterPhoto.id ? 'selected' : ''}>${fmtDateShort(p.date)} — ${esc(p.pose)}${p.weightKg ? ` (${p.weightKg} kg)` : ''}</option>`).join('')}</select>
              </div>
            </div>

            <div class="compare-box">
              <img src="${afterSrc}" alt="Après" />
              <div id="compare-after-wrap" class="compare-after-wrap" style="clip-path: inset(0 ${100 - ui.compareSplit}% 0 0);"><img src="${beforeSrc}" alt="Avant" /></div>
              <div id="compare-divider" class="compare-divider" style="left:${ui.compareSplit}%;"></div>
              <div id="compare-knob" class="compare-knob" style="left:${ui.compareSplit}%;">⇄</div>
              <span class="compare-tag" style="left:10px;">AVANT · ${fmtDateShort(beforePhoto.date)}</span>
              <span class="compare-tag" style="right:10px;">APRÈS · ${fmtDateShort(afterPhoto.date)}</span>
              <input id="compare-range-input" type="range" min="0" max="100" value="${ui.compareSplit}" class="compare-range" aria-label="Curseur Avant Après" />
            </div>

            <div class="grid grid-2 gap-2 text-xs text-center">
              <div class="surface-subtle p-2"><div class="font-semibold">Avant : ${fmtDateFull(beforePhoto.date)}</div><div class="muted">Niv. ${beforePhoto.level || '?'} ${beforePhoto.weightKg ? `· ${beforePhoto.weightKg} kg` : ''}</div></div>
              <div class="surface-subtle p-2"><div class="font-semibold">Après : ${fmtDateFull(afterPhoto.date)}</div><div class="muted">Niv. ${afterPhoto.level || '?'} ${afterPhoto.weightKg ? `· ${afterPhoto.weightKg} kg` : ''}</div></div>
            </div>
          </section>
        ` : filtered.length === 1 ? `
          <div class="surface-subtle p-3 text-xs muted text-center">Ajoute une 2e photo pour débloquer le <strong>Comparateur Avant / Après interactif</strong> !</div>
        ` : ''}

        <section class="surface-card p-4 stack-3">
          <h3 class="text-sm font-bold" style="margin:0;">Galerie chronologique (${filtered.length})</h3>
          ${filtered.length === 0 ? `
            <div class="text-center p-4 stack-2">
              <div class="text-2xl">💪📸</div>
              <div class="text-sm font-semibold">Aucune photo enregistrée</div>
              <div class="text-xs muted">Prends 1 photo <strong>Face / Pecs</strong> et 1 photo <strong>Dos</strong> à la fin de ta séance pour voir ton évolution mois après mois.</div>
            </div>
          ` : `
            <div class="photo-grid">
              ${[...filtered].reverse().map(p => {
                const src = photoCache.get(p.id);
                return `
                  <div class="photo-card">
                    ${src ? `<img src="${src}" alt="${esc(p.pose)}" class="photo-thumb" data-action="view-photo" data-id="${p.id}" />` : `<div class="p-4 text-center text-xs muted">Image...</div>`}
                    <div class="p-2 text-xs stack-2">
                      <div class="flex justify-between items-center gap-1">
                        <span class="font-semibold truncate">${esc(p.pose)}</span>
                        <button data-action="delete-photo" data-id="${p.id}" class="text-link muted">✕</button>
                      </div>
                      <div class="muted">${fmtDateShort(p.date)} ${p.weightKg ? `· ${p.weightKg} kg` : ''}</div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </section>
      </div>
    `;
  }

  // ============================================================
  // TAB 5: SALLE & EXOS, TAB 6: COURBES
  // ============================================================
  function renderLibraryTab() {
    const muscles = ['Tous', ...MUSCLES];
    const filteredEx = state.exercises.filter(ex => {
      if (ui.exOnlyAvailable && !isExerciseAvailable(ex)) return false;
      if (ui.exMuscleFilter !== 'Tous' && ex.muscle !== ui.exMuscleFilter) return false;
      if (ui.exSearch.trim()) {
        const q = ui.exSearch.trim().toLowerCase(), eq = getEquipmentById(ex.equipmentId);
        if (!`${ex.name} ${ex.muscle} ${ex.subzone || ''} ${eq ? eq.name : ''}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    return `
      <div class="stack-4">
        <section class="surface-card p-4 stack-3">
          <div class="flex flex-wrap justify-between items-center gap-2">
            <div>
              <h2 class="text-base font-bold" style="margin:0;">Ma Salle (${state.equipment.filter(e => e.available).length}/${state.equipment.length} machines)</h2>
              <div class="text-xs muted">Tes 13 machines des photos — active/désactive ou note tes réglages</div>
            </div>
            <button data-action="open-add-equipment" class="btn-primary px-3 py-1-5 text-xs">+ Ajouter un matos</button>
          </div>
          <div class="grid grid-auto-2 gap-2">
            ${state.equipment.map(eq => `
              <div class="surface-subtle p-2-5 flex items-center justify-between gap-2" style="${eq.available ? '' : 'opacity:0.55;'}">
                <div class="min-w-0">
                  <div class="text-xs font-semibold truncate">${esc(eq.name)}</div>
                  <div class="text-xs muted truncate">${esc(eq.seatNote || eq.category)}</div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <button data-action="open-edit-equipment" data-id="${eq.id}" class="text-link text-xs">Éditer</button>
                  <button data-action="toggle-equipment" data-id="${eq.id}" class="toggle-track ${eq.available ? 'on' : ''}"><span class="toggle-thumb"></span></button>
                </div>
              </div>
            `).join('')}
          </div>
        </section>

        <section class="surface-card p-4 stack-3">
          <div class="flex flex-wrap justify-between items-center gap-2">
            <h2 class="text-base font-bold" style="margin:0;">Rotation 7j/7 (35m / 60m / 90m+)</h2>
            <button data-action="open-create-template" class="btn-secondary px-3 py-1-5 text-xs">+ Nouveau programme</button>
          </div>
          <div class="grid grid-auto-3 gap-3">
            ${state.templates.map(tpl => `
              <div class="surface-subtle p-3 flex flex-col justify-between gap-2">
                <div>
                  <div class="flex justify-between items-start gap-2">
                    <div>
                      ${tpl.tag ? `<div class="text-xs font-semibold" style="color:${tpl.tag.includes('HARD') ? 'var(--primary)' : 'var(--muted-foreground)'};">${tpl.daySlot ? `J${tpl.daySlot} · ` : ''}${esc(tpl.tag)}</div>` : ''}
                      <div class="text-sm font-bold">${esc(tpl.name)}</div>
                    </div>
                    <button data-action="delete-template" data-id="${tpl.id}" class="text-link text-xs muted">✕</button>
                  </div>
                  <div class="text-xs muted mt-1">${tpl.exercises.length} exos · ${esc(tpl.focus)}</div>
                </div>
                <div class="grid grid-3 gap-1">
                  <button data-action="start-template-dur" data-id="${tpl.id}" data-dur="short" class="btn-secondary py-1-5 text-xs">35m</button>
                  <button data-action="start-template-dur" data-id="${tpl.id}" data-dur="medium" class="btn-primary py-1-5 text-xs">60m</button>
                  <button data-action="start-template-dur" data-id="${tpl.id}" data-dur="long" class="btn-secondary py-1-5 text-xs">90m+</button>
                </div>
              </div>
            `).join('')}
          </div>
        </section>

        <section class="surface-card p-4 stack-3">
          <div class="flex flex-wrap justify-between items-center gap-2">
            <h2 class="text-base font-bold" style="margin:0;">Catalogue d’exercices (${filteredEx.length})</h2>
            <button data-action="open-add-exercise-catalog" class="btn-primary px-3 py-1-5 text-xs">+ Créer un exo</button>
          </div>
          <input id="ex-search-input" type="search" value="${esc(ui.exSearch)}" placeholder="Rechercher : Smith, INSPIRE, AbCoaster..." class="input-field sm-w-72" />
          <div class="flex gap-1-5 no-scrollbar" style="overflow-x:auto;">
            ${muscles.map(m => `<button data-action="filter-ex-muscle" data-muscle="${esc(m)}" class="btn-pill ${ui.exMuscleFilter === m ? 'btn-primary' : 'btn-secondary'}">${esc(m)}</button>`).join('')}
          </div>
          <div class="divide-y">
            ${filteredEx.map(ex => {
              const rec = getExerciseBestRecord(ex.id);
              return `
                <div class="py-2 flex flex-wrap justify-between items-center gap-2">
                  <div class="min-w-0 flex-1">
                    <div class="text-sm font-semibold">${esc(ex.name)}</div>
                    <div class="text-xs muted">${esc(ex.muscle)}${ex.subzone ? ` · ${esc(ex.subzone)}` : ''} ${ex.cue ? `— ${esc(ex.cue)}` : ''}</div>
                  </div>
                  <div class="flex items-center gap-2 shrink-0 text-xs tabular-nums">
                    <span>${rec ? (ex.type === 'cardio' ? `${rec.bestReps}m` : ex.type === 'bodyweight' ? `${rec.bestReps}r` : `1RM ${fmtNum(rec.bestE1RM, 1)} kg`) : '—'}</span>
                    <button data-action="inspect-exercise-progress" data-id="${ex.id}" class="btn-secondary px-2 py-1 text-xs">Courbe</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      </div>
    `;
  }

  function renderProgressTab() {
    const withHist = state.exercises.filter(ex => getExerciseHistory(ex.id).length > 0);
    if (!state.exercises.some(e => e.id === ui.progExerciseId)) ui.progExerciseId = (withHist[0] || state.exercises[0])?.id || '';
    const ex = getExerciseById(ui.progExerciseId);
    const isC = ex && ex.type === 'cardio';
    const hist = ex ? getExerciseHistory(ex.id) : [];

    const metrics = isC
      ? [{ id: 'maxReps', label: 'Durée (min)' }, { id: 'maxWeight', label: ex.metricLabel || 'Vitesse / Niv' }]
      : [{ id: 'e1rm', label: '1RM estimé' }, { id: 'maxWeight', label: 'Charge max' }, { id: 'volume', label: 'Volume' }, { id: 'maxReps', label: 'Reps max' }];
    if (!metrics.some(m => m.id === ui.progMetric)) ui.progMetric = metrics[0].id;

    const points = hist.map(h => ({ label: fmtDateShort(h.date), value: ui.progMetric === 'maxWeight' ? h.maxWeight : ui.progMetric === 'volume' ? h.volume : ui.progMetric === 'maxReps' ? h.maxReps : h.maxE1RM }));
    const unit = isC ? (ui.progMetric === 'maxReps' ? 'min' : '') : (ui.progMetric === 'maxReps' ? 'reps' : 'kg');
    const fV = points.length ? points[0].value : null, lV = points.length ? points[points.length - 1].value : null;
    const dV = (fV !== null && lV !== null && points.length > 1) ? (lV - fV) : null;
    const bodyPoints = [...state.bodyLogs].sort((a, b) => new Date(a.date) - new Date(b.date)).map(b => ({ label: fmtDateShort(b.date), value: Number(b.weightKg) || 0 }));
    const recent = [...state.workouts].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 8);
    const camp = getCampaignProgress();
    const ranked = getGlobalRankedSummary();

    return `
      <div class="stack-4">
        <!-- FULL SMITE NATTY RANKED BREAKDOWN -->
        <section class="surface-card p-4 stack-3">
          <div class="flex flex-wrap justify-between items-center gap-2">
            <div class="flex items-center gap-3">
              ${renderRankCrestSVG(ranked.globalRank, 52)}
              <div>
                <h2 class="text-base font-bold" style="margin:0;">🏆 Classement Ranked 100 % Natty</h2>
                <div class="text-xs muted">
                  Gabarit <strong>${ranked.morpho.heightCm} cm · ${ranked.morpho.weightKg} kg</strong> (IMC ${ranked.morpho.bmi}) · Zéro standard dopé
                </div>
              </div>
            </div>
            <div class="flex gap-1-5">
              <button data-action="open-ranked-modal" class="btn-primary px-3 py-1-5 text-xs">Voir le Barème Natty complet</button>
              <button data-action="open-settings" class="btn-secondary px-2-5 py-1-5 text-xs">Modifier taille/poids</button>
            </div>
          </div>

          <div class="divide-y">
            ${ranked.exerciseRanks.map(r => {
              const exObj = getExerciseById(r.exerciseId);
              if (!exObj) return '';
              return `
                <div class="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div class="flex items-center gap-2-5 min-w-0 flex-1">
                    ${renderRankCrestSVG(r.rank, 32)}
                    <div class="min-w-0">
                      <div class="text-sm font-semibold truncate">${esc(exObj.name)}</div>
                      <div class="muted">${esc(r.pillar)} · ${r.ranked
                        ? `Actuel : <strong style="color:var(--foreground);">${fmtNum(r.currentVal, r.unit === 'reps' ? 0 : 1)} ${esc(r.unit)}</strong> → Prochain rang (${esc(r.rank.nextRankLabel)}) : <strong>${fmtNum(r.nextTargetVal, r.unit === 'reps' ? 0 : 1)} ${esc(r.unit)}</strong>`
                        : `Non classé · Or V Natty : ${r.thresholds[2]} ${esc(r.unit)}`}</div>
                    </div>
                  </div>
                  <div class="text-right shrink-0 tabular-nums">
                    <div class="font-bold" style="color:${r.rank ? r.rank.tier.color : 'var(--muted-foreground)'};">${r.rank ? esc(r.rank.fullLabel) : 'Placement'}</div>
                    <div class="muted">${r.rank ? `${r.rank.mmr} MMR · ${r.rank.tp} TP` : '—'}</div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>

        <section class="surface-card p-4 stack-3">
          <div class="flex flex-col sm-row justify-between gap-2">
            <h2 class="text-base font-bold" style="margin:0;">Progression par exercice</h2>
            <select id="prog-ex-select" class="input-field sm-w-72">
              ${state.exercises.map(e => `<option value="${e.id}" ${e.id === ui.progExerciseId ? 'selected' : ''}>${esc(e.name)} (${getExerciseHistory(e.id).length})</option>`).join('')}
            </select>
          </div>
          <div class="flex gap-1-5 no-scrollbar" style="overflow-x:auto;">
            ${metrics.map(m => `<button data-action="select-prog-metric" data-metric="${m.id}" class="btn-pill ${ui.progMetric === m.id ? 'btn-primary' : 'btn-secondary'}">${esc(m.label)}</button>`).join('')}
          </div>
          ${points.length ? `
            <div class="grid grid-3 gap-2 text-center">
              <div class="surface-subtle p-2"><div class="text-xs muted">Départ</div><div class="font-bold tabular-nums">${fmtNum(fV, 1)} ${unit}</div></div>
              <div class="surface-subtle p-2"><div class="text-xs muted">Actuel</div><div class="font-bold tabular-nums">${fmtNum(lV, 1)} ${unit}</div></div>
              <div class="surface-subtle p-2"><div class="text-xs muted">Évolution</div><div class="font-bold tabular-nums ${dV !== null && dV >= 0 ? 'text-success' : ''}">${dV === null ? '1 mes.' : `${dV >= 0 ? '+' : ''}${fmtNum(dV, 1)} ${unit}`}</div></div>
            </div>
          ` : ''}
          ${renderLineChartSVG(points, unit)}
        </section>

        <div class="grid grid-auto-2 gap-4">
          <section class="surface-card p-4 stack-2">
            <h3 class="text-sm font-bold" style="margin:0;">Tonnage hebdomadaire (8 sem.)</h3>
            ${renderWeeklyVolumeBarsSVG()}
          </section>
          <section class="surface-card p-4 stack-2">
            <div class="flex justify-between items-center">
              <h3 class="text-sm font-bold" style="margin:0;">Poids du corps</h3>
              <button data-action="open-add-bodylog" class="btn-secondary px-2 py-1 text-xs">+ Mesure</button>
            </div>
            ${renderLineChartSVG(bodyPoints, 'kg')}
          </section>
        </div>

        <section class="surface-card p-4 stack-2">
          <h3 class="text-sm font-bold" style="margin:0;">Historique des combats</h3>
          ${!recent.length ? `<div class="text-xs muted text-center p-4">Aucune séance enregistrée.</div>` : `
            <div class="divide-y">
              ${recent.map(wk => `
                <div class="py-2 flex flex-wrap justify-between items-center gap-2 text-xs">
                  <div class="min-w-0">
                    <div class="text-sm font-medium">${esc(wk.name)} <span class="text-xs muted">· ${fmtDateShort(wk.date)}</span></div>
                    ${wk.notes ? `<div class="muted truncate">${esc(wk.notes)}</div>` : ''}
                  </div>
                  <div class="flex items-center gap-2 tabular-nums muted">
                    <span>⚔️ <strong style="color:var(--foreground);">${fmtNum(calcWorkoutBossDamage(wk, camp.unlockedRelics))}</strong></span>
                    <span>${getWorkoutSetCount(wk)} sér.</span>
                    <button data-action="delete-workout" data-id="${wk.id}" class="text-link text-error">✕</button>
                  </div>
                </div>
              `).join('')}
            </div>
          `}
        </section>
      </div>
    `;
  }

  // ============================================================
  // MODALS (RANKED NATTY LADDER + LORE + VICTORY + PHOTO)
  // ============================================================
  function openModal(title, bodyHtml) {
    document.getElementById('modal-root').innerHTML = `
      <div id="modal-backdrop" class="modal-backdrop">
        <div class="surface-card modal-sheet animate-pop">
          <div class="px-4 py-3 divider-b flex justify-between items-center gap-2">
            <h3 class="text-sm font-bold" style="margin:0;">${esc(title)}</h3>
            <button data-action="close-modal" class="text-link muted px-2">✕</button>
          </div>
          <div class="modal-body stack-3">${bodyHtml}</div>
        </div>
      </div>
    `;
  }

  function closeModal() {
    const r = document.getElementById('modal-root');
    if (r) r.innerHTML = '';
  }

  function openRankedLadderModal() {
    const ranked = getGlobalRankedSummary();
    const { heightCm, weightKg, bmi } = ranked.morpho;
    const keyIds = ['ex_smith_bench', 'ex_smith_incline', 'ex_bh_dips', 'ex_bh_pullups', 'ex_smith_row', 'ex_multi_latpull', 'ex_abcoaster_front', 'ex_smith_squat', 'ex_smith_rdl', 'ex_smith_ohp'];

    openModal(`🏆 Ladder SMITE — 100% Natty (${heightCm} cm · ${weightKg} kg)`, `
      <div class="stack-3">
        <!-- Global Rank Banner -->
        <div class="surface-subtle p-3 flex items-center gap-3">
          ${renderRankCrestSVG(ranked.globalRank, 66)}
          <div class="min-w-0 flex-1">
            <div class="text-xs muted">Rang Global Natty · IMC ${bmi}</div>
            <div class="text-lg font-bold" style="color:${ranked.globalRank ? ranked.globalRank.tier.color : 'var(--foreground)'};">
              ${ranked.globalRank ? esc(ranked.globalRank.fullLabel) : 'En Placement'}
            </div>
            <div class="text-xs muted tabular-nums">
              ${ranked.globalRank
                ? `${fmtNum(ranked.globalMmr)} MMR · ${ranked.globalRank.tp} TP · Top ${fmtNum(ranked.globalRank.topPct, 1)}% naturel`
                : 'Logue tes premières séries pour obtenir ton rang.'}
            </div>
          </div>
        </div>

        <div class="text-xs muted" style="line-height:1.5;">
          <strong>Barème 100 % Naturel (sans dopage)</strong> calibré pour un homme de <strong>${heightCm} cm / ${weightKg} kg</strong> (données réelles de pratiquants naturels en force/hypertrophie, pas les chiffres dopés des réseaux). Les valeurs ci-dessous sont en <strong>1RM estimé (kg)</strong> ou <strong>reps strictes</strong>.
        </div>

        <!-- Tier Legend -->
        <div class="flex flex-wrap gap-1-5">
          ${SMITE_TIERS.map(t => `<span class="badge" style="color:${t.color};">${esc(t.name)}${t.hasDivs ? ' V→I' : ''} · Top ${t.pctTop}%</span>`).join('')}
        </div>

        <!-- Natty Benchmark Table -->
        <div style="overflow-x:auto;">
          <table class="rank-table tabular-nums">
            <thead>
              <tr>
                <th>Exercice</th>
                <th style="color:#cd7f32;">Brz</th>
                <th style="color:#cbd5e1;">Arg</th>
                <th style="color:#facc15;">Or</th>
                <th style="color:#2dd4bf;">Plt</th>
                <th style="color:#38bdf8;">Dia</th>
                <th style="color:#fbbf24;">Mtr</th>
                <th style="color:#f97316;">GM</th>
              </tr>
            </thead>
            <tbody>
              ${keyIds.map(id => {
                const exObj = getExerciseById(id);
                const th = getExerciseThresholds(id, ranked.morpho);
                const b = NATTY_BENCHMARKS[id];
                if (!exObj || !th) return '';
                const shortName = exObj.name.replace(/\s*\(.*?\)/g, '');
                const unitMark = b.unit === 'reps' ? 'r' : '';
                return `
                  <tr>
                    <td class="font-medium">${esc(shortName)}</td>
                    ${th.map(v => `<td>${fmtNum(v, 0)}${unitMark}</td>`).join('')}
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        <div class="flex justify-between gap-2 pt-1">
          <button data-action="open-settings" class="btn-secondary px-3 py-2 text-xs">Modifier mon gabarit</button>
          <button data-action="close-modal" class="btn-primary px-4 py-2 text-xs">Fermer</button>
        </div>
      </div>
    `);
  }

  function openChapterLoreModal(idx) {
    const ch = STORY_CHAPTERS[idx];
    if (!ch) return;
    const camp = getCampaignProgress();
    const defeated = idx < camp.defeatedCount;
    const isCurrentEnraged = idx === camp.currentIdx && camp.isEnraged;
    openModal(`${ch.actLabel} — ${ch.title}`, `
      <div class="stack-3">
        <div class="flex items-center gap-3">
          <div class="surface-subtle flex items-center justify-center text-2xl shrink-0" style="width:56px;height:56px;">${ch.bossIcon}</div>
          <div>
            <div class="text-base font-bold">${esc(ch.bossName)}</div>
            <div class="text-xs muted">${esc(ch.bossTitle)} · ${fmtNum(ch.hp)} PV</div>
          </div>
        </div>

        <p class="text-sm" style="margin:0;line-height:1.55;">${esc(ch.lore)}</p>

        <div class="quote-box text-xs italic">
          <div class="font-bold mb-1" style="font-style:normal;">${esc(ch.bossName)} (Phase 1) :</div>
          ${esc(ch.tauntP1)}
        </div>

        ${(defeated || isCurrentEnraged) ? `
          <div class="quote-box quote-box-enraged text-xs italic">
            <div class="font-bold mb-1 text-error" style="font-style:normal;">🔴 ${esc(ch.bossName)} (PHASE ENRAGÉE) :</div>
            ${esc(ch.tauntEnraged)}
          </div>
        ` : ''}

        ${defeated ? `
          <div class="surface-subtle p-3" style="border-color:var(--success);">
            <div class="text-xs font-bold text-success mb-1">🏆 RÉCIT DE VICTOIRE</div>
            <div class="text-xs">${esc(ch.victoryText)}</div>
          </div>
        ` : ''}

        <div class="surface-subtle p-3 text-xs">
          <strong>Relique de l’Acte :</strong> ${ch.relic.icon} ${esc(ch.relic.name)} — <span class="text-primary">${esc(ch.relic.bonus)}</span> (+${ch.rewardXP} XP)
        </div>

        <button data-action="close-modal" class="btn-primary w-full py-2-5 text-sm">Fermer le Grimoire</button>
      </div>
    `);
  }

  function openVictoryModal({ completed, dmgDealt, xpEarned, prCount, prevComp, newComp, leveledUp, evolved, bossDefeated, prevRanked, newRanked, mmrDelta, promoted, lootBalls, wildSpotId }) {
    const wildSp = wildSpotId ? COMPANION_SPECIES[wildSpotId] : null;
    openModal(promoted ? '🏆 PROMOTION RANKED !' : evolved ? '✨ ÉVOLUTION DÉCLENCHÉE !' : bossDefeated ? '👑 GARDIEN TERRASSÉ !' : '⚔️ Combat terminé — Victoire !', `
      <div class="stack-3">
        <div class="flex flex-col items-center text-center gap-1">
          ${renderCompanionSVG(newComp.speciesId, newComp.stageIdx, 108)}
          <div class="text-base font-bold">${esc(newComp.displayName)} — Niveau ${newComp.level}</div>
          ${evolved ? `<div class="text-sm font-semibold text-primary">Évolution en ${esc(newComp.stage.name)} !</div>` : ''}
          ${leveledUp && !evolved ? `<div class="text-sm font-semibold text-success">⬆️ LEVEL UP ! Niv. ${prevComp.level} → Niv. ${newComp.level}</div>` : ''}
        </div>

        ${promoted && newRanked?.globalRank ? `
          <div class="rank-promo-box stack-2">
            <div class="text-xs font-bold text-primary">🏆 PROMOTION DE DIVISION NATTY !</div>
            <div class="flex items-center justify-center gap-3">
              ${renderRankCrestSVG(newRanked.globalRank, 52)}
              <div class="text-left">
                <div class="text-base font-bold" style="color:${newRanked.globalRank.tier.color};">${esc(newRanked.globalRank.fullLabel)}</div>
                <div class="text-xs muted tabular-nums">${fmtNum(newRanked.globalMmr)} MMR ${mmrDelta > 0 ? `(+${mmrDelta} MMR)` : ''} · Top ${fmtNum(newRanked.globalRank.topPct, 1)}% Natty</div>
              </div>
            </div>
          </div>
        ` : (newRanked?.globalRank && mmrDelta > 0 ? `
          <div class="surface-subtle p-2-5 flex items-center justify-between text-xs">
            <span class="flex items-center gap-2">${renderRankCrestSVG(newRanked.globalRank, 24)} <strong>${esc(newRanked.globalRank.fullLabel)}</strong></span>
            <span class="font-bold text-success tabular-nums">+${mmrDelta} MMR (${newRanked.globalRank.tp} TP)</span>
          </div>
        ` : '')}

        <div class="grid grid-3 gap-2 text-center">
          <div class="surface-subtle p-2"><div class="text-xs muted">Dégâts</div><div class="font-bold tabular-nums text-error">-${fmtNum(dmgDealt)}</div></div>
          <div class="surface-subtle p-2"><div class="text-xs muted">XP</div><div class="font-bold tabular-nums text-primary">+${xpEarned}</div></div>
          <div class="surface-subtle p-2"><div class="text-xs muted">PR Crit.</div><div class="font-bold tabular-nums">${prCount}</div></div>
        </div>

        ${lootBalls ? `
          <div class="surface-subtle p-2-5 flex flex-wrap items-center justify-center gap-2 text-xs">
            <span class="font-bold text-primary">🎁 Butin :</span>
            <span class="badge">+${lootBalls.forge} ForgeBalls</span>
            ${lootBalls.hyper ? `<span class="badge badge-primary">+${lootBalls.hyper} HyperBall</span>` : ''}
            ${lootBalls.master ? `<span class="badge mewtwo-badge">+${lootBalls.master} MASTERBALL !</span>` : ''}
            <span class="badge mewtwo-badge">+${lootBalls.raid}⚡ Raid Mewtwo</span>
          </div>
        ` : ''}

        ${wildSp ? `
          <div class="surface-subtle p-3 flex items-center justify-between gap-2" style="border-color:${wildSp.color};">
            <div class="flex items-center gap-2 min-w-0">
              ${renderCompanionSVG(wildSp.id, 1, 52)}
              <div class="min-w-0">
                <div class="text-xs font-bold" style="color:${wildSp.color};">⚡ Un ${esc(wildSp.stages[0].name)} sauvage apparaît !</div>
                <div class="text-xs muted">${esc(wildSp.rarityLabel)} · ${esc(wildSp.passiveText)}</div>
              </div>
            </div>
            <button data-action="start-capture-species" data-id="${wildSp.id}" class="btn-primary px-3 py-2 text-xs shrink-0">🎯 Capturer</button>
          </div>
        ` : ''}

        ${bossDefeated ? `
          <div class="surface-subtle p-3 stack-2" style="border-color:var(--success);">
            <div class="text-sm font-bold text-success">🏆 ${esc(bossDefeated.bossName)} VAINCU ! (+${bossDefeated.rewardXP} XP)</div>
            <div class="text-xs">${esc(bossDefeated.victoryText)}</div>
            <div class="badge badge-primary">Relique obtenue : ${bossDefeated.relic.icon} ${esc(bossDefeated.relic.name)} (${esc(bossDefeated.relic.bonus)})</div>
          </div>
        ` : ''}

        <div class="surface-subtle p-3 stack-2" style="border-color:var(--primary);">
          <div class="text-sm font-semibold">📸 Immortaliser ta congestion fin de séance (+30 XP)</div>
          <div class="text-xs muted">Enregistre une photo maintenant pour alimenter ton comparateur Avant/Après !</div>
          <button data-action="open-add-photo-post" data-wk-id="${completed.id}" data-wk-name="${esc(completed.name)}" class="btn-primary w-full py-2-5 text-xs">
            📸 Prendre / Choisir ma photo fin de séance
          </button>
        </div>

        <button data-action="close-modal" class="btn-secondary w-full py-2 text-sm">Passer et retourner au QG</button>
      </div>
    `);
  }

  function openAddPhotoModal(workoutId = '', workoutName = '') {
    const lastWeight = state.bodyLogs.length ? state.bodyLogs[state.bodyLogs.length - 1].weightKg : '';
    openModal(workoutName ? '📸 Photo fin de séance (+30 XP)' : '📸 Photo d’évolution (+30 XP)', `
      <form id="photo-form" data-wk-id="${esc(workoutId)}" data-wk-name="${esc(workoutName)}" class="stack-3">
        <div>
          <label class="text-xs muted">Appareil photo ou Galerie *</label>
          <input id="progress-photo-file" type="file" accept="image/*" required class="input-field mt-1" />
          <div class="text-xs muted mt-1">100 % privé : stocké uniquement sur ton téléphone.</div>
        </div>
        <div id="photo-preview-wrap" class="hidden text-center">
          <img id="photo-preview-img" src="" alt="Aperçu" style="max-height:220px;border-radius:10px;border:1px solid var(--border);max-width:100%;" />
        </div>
        <div class="grid grid-2 gap-2">
          <div><label class="text-xs muted">Pose</label><select name="pose" class="input-field mt-1">${PHOTO_POSES.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select></div>
          <div><label class="text-xs muted">Poids (kg)</label><input name="weightKg" type="number" inputmode="decimal" step="0.1" value="${esc(lastWeight)}" placeholder="80.0" class="input-field mt-1 tabular-nums" /></div>
        </div>
        <div><label class="text-xs muted">Note (optionnel)</label><input name="note" class="input-field mt-1" placeholder="Congestion pecs post-séance..." /></div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" data-action="close-modal" class="btn-secondary px-3 py-2 text-xs">Annuler</button>
          <button type="submit" class="btn-primary px-4 py-2 text-xs">Enregistrer (+30 XP) 📸</button>
        </div>
      </form>
    `);
  }

  function openViewPhotoModal(photoId) {
    const p = state.progressPhotos.find(x => x.id === photoId), src = photoCache.get(photoId);
    if (!p || !src) return;
    openModal(`${p.pose} — ${fmtDateFull(p.date)}`, `
      <div class="stack-3">
        <img src="${src}" alt="${esc(p.pose)}" style="width:100%;border-radius:10px;max-height:60vh;object-fit:contain;background:var(--content);" />
        <div class="surface-subtle p-3 text-xs stack-2">
          <div class="flex justify-between"><span>Niveau : <strong>Niv. ${p.level || '?'}</strong></span><span>${p.weightKg ? `Poids : <strong>${p.weightKg} kg</strong>` : ''}</span></div>
          ${p.workoutName ? `<div class="muted">Séance : ${esc(p.workoutName)}</div>` : ''}
          ${p.note ? `<div>Note : ${esc(p.note)}</div>` : ''}
        </div>
        <div class="flex justify-between gap-2">
          <button data-action="delete-photo" data-id="${p.id}" class="btn-secondary px-3 py-2 text-xs text-error">Supprimer</button>
          <button data-action="close-modal" class="btn-primary px-4 py-2 text-xs">Fermer</button>
        </div>
      </div>
    `);
  }

  function openCompanionModal() {
    const curr = state.rpg.species || 'pyrox', comp = getCompanionInfo();
    const caught = state.rpg.captured || ['pyrox', 'ferrox', 'voltax'];
    const allList = Object.values(COMPANION_SPECIES);

    openModal(`📖 ForgeDex & Équipe (${caught.length}/${allList.length})`, `
      <div class="stack-3">
        <!-- Inventory Strip -->
        <div class="surface-subtle p-2-5 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-3 text-xs tabular-nums">
            <span class="flex items-center gap-1">${renderBallSVG('forge', 20)} <strong>${state.rpg.balls.forge}</strong></span>
            <span class="flex items-center gap-1">${renderBallSVG('hyper', 20)} <strong>${state.rpg.balls.hyper}</strong></span>
            <span class="flex items-center gap-1">${renderBallSVG('master', 20)} <strong>${state.rpg.balls.master}</strong></span>
          </div>
          <div class="flex gap-1-5">
            <button data-action="open-wild-hunt" class="btn-primary px-2-5 py-1-5 text-xs">🎯 Chasser</button>
            <button data-action="open-mewtwo-raid" class="btn-psychic px-2-5 py-1-5 text-xs">🟣 Raid Mewtwo</button>
          </div>
        </div>

        <form id="companion-form" class="flex gap-2 items-end">
          <div class="flex-1">
            <label class="text-xs muted">Surnom du compagnon actif</label>
            <input name="nickname" value="${esc(state.rpg.companionNickname || '')}" placeholder="Ex : Rex, Mewtwo Prime..." class="input-field mt-1" />
          </div>
          <input type="hidden" name="species" value="${esc(curr)}" />
          <button type="submit" class="btn-secondary px-3 py-2 text-xs">Renommer</button>
        </form>

        <div class="dex-grid">
          ${allList.map(sp => {
            const owned = caught.includes(sp.id);
            const active = curr === sp.id;
            const stage = sp.stages[Math.min(comp.stageIdx, sp.stages.length - 1)];
            return `
              <div class="dex-card ${active ? 'dex-card-active' : ''} ${sp.rarity === 'legendary' ? 'dex-card-legendary' : ''} ${!owned ? 'dex-locked' : ''}">
                <span class="rarity-pill rarity-${sp.rarity}">${esc(sp.rarityLabel)}</span>
                ${renderCompanionSVG(sp.id, owned ? comp.stageIdx : 1, 74)}
                <div class="text-xs font-bold">${owned ? esc(stage.name) : (sp.isBonusBoss ? 'MEWTWO (Boss)' : '???')}</div>
                <div class="text-xs muted" style="font-size:11px;">${owned ? esc(sp.passiveText) : esc(sp.element)}</div>
                ${owned
                  ? (active
                    ? `<span class="badge badge-primary" style="font-size:11px;">★ Équipé</span>`
                    : `<button data-action="equip-species" data-id="${sp.id}" class="btn-secondary w-full py-1 text-xs">Équiper</button>`)
                  : (sp.isBonusBoss
                    ? `<button data-action="open-mewtwo-raid" class="btn-psychic w-full py-1 text-xs">🟣 Raid Bonus</button>`
                    : `<button data-action="start-capture-species" data-id="${sp.id}" class="btn-primary w-full py-1 text-xs">🎯 Traquer</button>`)}
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `);
  }

  function openCaptureModal(speciesId, isMewtwo = false) {
    const sp = COMPANION_SPECIES[speciesId];
    if (!sp) return;
    ui.captureBusy = false;
    const comp = getCompanionInfo();
    const mw = state.rpg.mewtwo;
    const isWeakened = isMewtwo ? (mw.hp <= mw.maxHp * 0.25) : true;
    const alreadyOwned = (state.rpg.captured || []).includes(speciesId);
    const stageName = sp.stages[Math.min(isMewtwo ? 2 : 1, sp.stages.length - 1)].name;
    const pForge = Math.round(calcCatchChance(speciesId, 'forge', isWeakened) * 100);
    const pHyper = Math.round(calcCatchChance(speciesId, 'hyper', isWeakened) * 100);
    const pMaster = 100;

    ui.captureState = { speciesId, isMewtwo, isWeakened };

    openModal(isMewtwo ? '🟣 CAPTURE LÉGENDAIRE : MEWTWO' : `🎯 Rencontre Sauvage : ${stageName}`, `
      <div class="stack-3">
        <div id="capture-stage-box" class="capture-stage ${isMewtwo ? 'capture-stage-psychic' : ''}">
          <span class="rarity-pill rarity-${sp.rarity}" style="position:absolute;top:10px;left:12px;">${esc(sp.rarityLabel)} · ${esc(sp.element)}</span>
          ${alreadyOwned ? `<span class="badge badge-success" style="position:absolute;top:10px;right:12px;">✓ Déjà capturé</span>` : ''}
          <div id="capture-actor">${renderCompanionSVG(speciesId, isMewtwo ? 2 : Math.min(comp.stageIdx, 2), 132)}</div>
          <div id="capture-status-text" class="text-xs font-semibold text-center mt-2">
            ${isMewtwo
              ? 'Mewtwo est affaibli ! Lance une capsule pour tenter de le capturer !'
              : `${esc(stageName)} sauvage t’observe ! Passif : ${esc(sp.passiveText)}`}
          </div>
        </div>

        <div class="text-xs muted text-center">Choisis ta Capsule (tu en gagnes à chaque séance terminée) :</div>

        <div id="capture-balls-grid" class="grid grid-3 gap-2">
          <button data-action="throw-ball" data-ball="forge" class="ball-btn" ${state.rpg.balls.forge <= 0 ? 'disabled' : ''}>
            ${renderBallSVG('forge', 36)}
            <span class="text-xs font-bold">ForgeBall</span>
            <span class="text-xs muted tabular-nums">×${state.rpg.balls.forge} · ${pForge}%</span>
          </button>
          <button data-action="throw-ball" data-ball="hyper" class="ball-btn" ${state.rpg.balls.hyper <= 0 ? 'disabled' : ''}>
            ${renderBallSVG('hyper', 36)}
            <span class="text-xs font-bold">HyperBall</span>
            <span class="text-xs muted tabular-nums">×${state.rpg.balls.hyper} · ${pHyper}%</span>
          </button>
          <button data-action="throw-ball" data-ball="master" class="ball-btn" ${state.rpg.balls.master <= 0 ? 'disabled' : ''}>
            ${renderBallSVG('master', 36)}
            <span class="text-xs font-bold" style="color:#d8b4fe;">MasterBall</span>
            <span class="text-xs muted tabular-nums">×${state.rpg.balls.master} · ${pMaster}%</span>
          </button>
        </div>

        <div id="capture-footer-actions" class="flex justify-between gap-2">
          <button data-action="open-companion-modal" class="btn-secondary px-3 py-2 text-xs">📖 ForgeDex</button>
          <button data-action="close-modal" class="btn-secondary px-3 py-2 text-xs">Fuir</button>
        </div>
      </div>
    `);
  }

  function executeBallThrow(ballType) {
    if (ui.captureBusy || !ui.captureState) return;
    if ((state.rpg.balls[ballType] || 0) <= 0) {
      showToast('Plus de capsules de ce type ! Termine une séance pour en gagner.', 'warning');
      return;
    }
    const { speciesId, isMewtwo, isWeakened } = ui.captureState;
    const sp = COMPANION_SPECIES[speciesId];
    if (!sp) return;

    ui.captureBusy = true;
    state.rpg.balls[ballType] -= 1;
    if (isMewtwo) state.rpg.mewtwo.attempts = (state.rpg.mewtwo.attempts || 0) + 1;
    persist();

    const chance = calcCatchChance(speciesId, ballType, isWeakened);
    const success = Math.random() <= chance;

    const actor = document.getElementById('capture-actor');
    const status = document.getElementById('capture-status-text');
    const stageBox = document.getElementById('capture-stage-box');
    const ballsGrid = document.getElementById('capture-balls-grid');
    if (ballsGrid) ballsGrid.querySelectorAll('button').forEach(b => { b.disabled = true; });

    // Phase 1: Throw ball
    playSound('hit');
    if (actor) actor.innerHTML = renderBallSVG(ballType, 74, 'ball-throw-anim');
    if (status) status.textContent = `Lancer de ${BALL_TYPES[ballType].name}...`;

    // Phase 2: 3 dramatic wobbles
    setTimeout(() => {
      if (actor) actor.innerHTML = renderBallSVG(ballType, 74, 'ball-wobble-anim');
      if (status) status.textContent = '1... 2... 3... ⚡';
      playSound('hit');
    }, 620);

    // Phase 3: Resolution
    setTimeout(() => {
      ui.captureBusy = false;
      if (success) {
        playSound('crit');
        const isNew = !state.rpg.captured.includes(speciesId);
        if (isNew) state.rpg.captured.push(speciesId);
        if (isMewtwo) {
          state.rpg.mewtwo.captured = true;
          state.rpg.mewtwo.defeatedCount = (state.rpg.mewtwo.defeatedCount || 0) + 1;
        }
        persist();
        render();

        if (stageBox) {
          const ring = document.createElement('div');
          ring.className = 'capture-burst-ring';
          stageBox.appendChild(ring);
          setTimeout(() => ring.remove(), 750);
        }
        if (actor) actor.innerHTML = renderCompanionSVG(speciesId, isMewtwo ? 3 : 2, 132);
        if (status) {
          status.innerHTML = `<span class="text-success font-bold">✨ ${esc(sp.stages[0].name.toUpperCase())} CAPTURÉ ! ${isNew ? (isMewtwo ? '(+500 XP !)' : '(+100 XP !)') : ''}</span>`;
        }
        const footer = document.getElementById('capture-footer-actions');
        if (footer) {
          footer.innerHTML = `
            <button data-action="equip-species" data-id="${speciesId}" class="btn-primary flex-1 py-2 text-xs">★ Équiper comme Compagnon Actif</button>
            <button data-action="open-companion-modal" class="btn-secondary px-3 py-2 text-xs">📖 ForgeDex</button>
          `;
        }
        showToast(`🎉 ${sp.stages[0].name} rejoint ton équipe !`, 'success');
      } else {
        if (actor) actor.innerHTML = renderCompanionSVG(speciesId, isMewtwo ? 2 : 1, 132);
        if (status) status.innerHTML = `<span class="text-error font-semibold">💥 Il s’est échappé de la ${esc(BALL_TYPES[ballType].name)} ! Retente ta chance !</span>`;
        render();
        // Refresh ball counts & re-enable
        setTimeout(() => openCaptureModal(speciesId, isMewtwo), 900);
      }
    }, 2450);
  }

  function openMewtwoRaidModal() {
    const mw = state.rpg.mewtwo;
    const comp = getCompanionInfo();
    const mwPct = Math.max(0, Math.min(100, Math.round((mw.hp / mw.maxHp) * 100)));
    const canCatch = mwPct <= 25;
    const quote = mw.hp <= 0
      ? '« Ta volonté naturelle a brisé mon bouclier... Prouve que tu peux me maîtriser. »'
      : canCatch
      ? '« Impossible... Ma barrière vacille sous ta puissance brute ! »'
      : '« Seuls les athlètes naturels capables de briser mes 10 000 PV méritent de m’affronter. »';

    openModal('🟣 NIVEAU BONUS : SANCTUAIRE DE MEWTWO', `
      <div class="stack-3">
        <div id="raid-arena-box" class="capture-stage capture-stage-psychic" style="min-height:205px;">
          <span class="badge mewtwo-badge" style="position:absolute;top:10px;left:12px;">BOSS LÉGENDAIRE · NIVEAU BONUS</span>
          <span class="badge" style="position:absolute;top:10px;right:12px;">⚡ ${state.rpg.raidCharges} charges</span>
          <div class="flex items-center justify-around w-full gap-2 mt-3">
            <div class="flex flex-col items-center">
              ${renderCompanionSVG(comp.speciesId, comp.stageIdx, 88)}
              <span class="text-xs font-bold mt-1">${esc(comp.displayName)}</span>
              <span class="text-xs muted">Niv. ${comp.level}</span>
            </div>
            <div class="text-xl font-bold text-primary">VS</div>
            <div id="raid-mewtwo-sprite" class="flex flex-col items-center">
              ${renderCompanionSVG('mewtwo', mw.captured ? 3 : 2, 114)}
              <span class="text-xs font-bold" style="color:#e9d5ff;">MEWTWO</span>
            </div>
          </div>
        </div>

        <div class="surface-subtle p-3 stack-2" style="border-color:rgba(192,132,252,0.45);">
          <div class="flex justify-between text-xs tabular-nums">
            <span class="font-bold" style="color:#d8b4fe;">BARRIÈRE PSYCHIQUE DE MEWTWO</span>
            <strong>${fmtNum(mw.hp)} / ${fmtNum(mw.maxHp)} PV (${mwPct}%)</strong>
          </div>
          <div class="bar-track bar-track-lg bar-track-bg">
            <div class="bar-fill" style="width:${mwPct}%;background:linear-gradient(90deg,#9333ea,#e879f9);"></div>
          </div>
          <div class="text-xs italic muted">${esc(quote)}</div>
          ${ui.raidLog ? `<div class="text-xs font-semibold text-primary">${esc(ui.raidLog)}</div>` : ''}
        </div>

        <div class="stack-2">
          ${canCatch ? `
            <button data-action="start-capture-mewtwo" class="btn-psychic w-full py-2-5 text-sm">
              🟣 TENTER DE CAPTURER MEWTWO !
            </button>
          ` : ''}
          ${mw.hp > 0 ? `
            <button data-action="raid-attack-mewtwo" class="btn-primary w-full py-2-5 text-xs" ${state.rpg.raidCharges <= 0 ? 'disabled' : ''}>
              ⚔️ Lancer « ${esc(comp.learnedSkills[comp.learnedSkills.length - 1] || comp.stage.skill)} » (1⚡ · reste ${state.rpg.raidCharges})
            </button>
          ` : `
            <button data-action="raid-reset-mewtwo" class="btn-secondary w-full py-2 text-xs">
              🔄 Relancer un Raid Revanche (+1 HyperBall en récompense)
            </button>
          `}
        </div>

        <div class="text-xs muted text-center">
          Astuce : Chaque séance terminée inflige automatiquement 35 % de ses dégâts à Mewtwo et recharge +1⚡ (et débloque une <strong>MasterBall</strong> au Niv. 10 ou après 3 Boss !).
        </div>
      </div>
    `);
  }

  function executeMewtwoRaidAttack() {
    if ((state.rpg.raidCharges || 0) <= 0) {
      showToast('Plus de charges ⚡ ! Termine une séance pour recharger ton énergie de Raid.', 'warning');
      return;
    }
    const mw = state.rpg.mewtwo;
    if (mw.hp <= 0) return;

    state.rpg.raidCharges -= 1;
    const hit = calcMewtwoRaidStrike();
    mw.hp = Math.max(0, mw.hp - hit.dmg);
    let bonusMsg = '';
    if (mw.hp === 0) {
      state.rpg.balls.hyper += 1;
      bonusMsg = ' · Barrière BRISÉE ! (+1 HyperBall bonus !)';
    }
    ui.raidLog = `${hit.isCrit ? '💥 CRITIQUE ! ' : '⚔️ '}${hit.attackerName} lance ${hit.skillName} : -${fmtNum(hit.dmg)} PV !${bonusMsg}`;
    persist();
    playSound(hit.isCrit || mw.hp === 0 ? 'crit' : 'hit');
    spawnDamagePop(`${hit.isCrit ? '💥 CRIT ' : '⚡ '}-${fmtNum(hit.dmg)} PV`, hit.isCrit);

    const sprite = document.getElementById('raid-mewtwo-sprite');
    const arena = document.getElementById('raid-arena-box');
    if (sprite) sprite.classList.add('boss-shake');
    if (arena) {
      const fx = document.createElement('div');
      fx.className = 'raid-slash-fx';
      fx.textContent = hit.isCrit ? '💥' : '⚡';
      arena.appendChild(fx);
      setTimeout(() => fx.remove(), 500);
    }
    render();
    setTimeout(() => openMewtwoRaidModal(), 340);
  }

  function openAddGoalModal() {
    openModal('Nouvel objectif chiffré', `
      <form id="goal-form" class="stack-3">
        <div><label class="text-xs muted">Titre *</label><input name="title" required class="input-field mt-1" placeholder="Ex : Développé couché Smith → 80 kg" /></div>
        <div><label class="text-xs muted">Exercice</label><select name="exerciseId" class="input-field mt-1">${state.exercises.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></div>
        <div class="grid grid-2 gap-2">
          <div><label class="text-xs muted">Métrique</label><select name="metric" class="input-field mt-1"><option value="e1rm">1RM estimé</option><option value="maxWeight">Charge max</option><option value="maxReps">Reps / Min</option></select></div>
          <div><label class="text-xs muted">Cible *</label><input name="targetValue" type="number" step="0.5" required value="70" class="input-field mt-1 tabular-nums" /></div>
        </div>
        <div class="grid grid-2 gap-2">
          <div><label class="text-xs muted">Unité</label><input name="unit" value="kg" class="input-field mt-1" /></div>
          <div><label class="text-xs muted">XP</label><input name="xpReward" type="number" step="50" value="250" class="input-field mt-1 tabular-nums" /></div>
        </div>
        <div class="flex justify-end gap-2"><button type="button" data-action="close-modal" class="btn-secondary px-3 py-2 text-xs">Annuler</button><button type="submit" class="btn-primary px-4 py-2 text-xs">Créer 🎯</button></div>
      </form>
    `);
  }

  function openEquipmentModal(editId = null) {
    const eq = editId ? getEquipmentById(editId) : null;
    openModal(eq ? `Modifier : ${eq.name}` : 'Ajouter un matériel', `
      <form id="equipment-form" data-edit-id="${eq ? eq.id : ''}" class="stack-3">
        <div><label class="text-xs muted">Nom *</label><input name="name" required value="${eq ? esc(eq.name) : ''}" class="input-field mt-1" /></div>
        <div class="grid grid-2 gap-2">
          <div><label class="text-xs muted">Catégorie</label><select name="category" class="input-field mt-1">${EQUIP_CATEGORIES.map(c => `<option value="${esc(c)}" ${eq && eq.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
          <div><label class="text-xs muted">Type</label><select name="loadType" class="input-field mt-1">${Object.entries(LOAD_TYPE_LABELS).map(([k, v]) => `<option value="${k}" ${eq && eq.loadType === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
        </div>
        <div class="grid grid-2 gap-2">
          <div><label class="text-xs muted">Palier</label><input name="stepKg" type="number" step="0.5" value="${eq ? eq.stepKg : 2.5}" class="input-field mt-1 tabular-nums" /></div>
          <div><label class="text-xs muted">Réglage / Mémo</label><input name="seatNote" value="${eq ? esc(eq.seatNote || '') : ''}" class="input-field mt-1" /></div>
        </div>
        <div class="flex justify-between pt-2">
          ${eq ? `<button type="button" data-action="delete-equipment" data-id="${eq.id}" class="btn-secondary px-3 py-2 text-xs text-error">Supprimer</button>` : '<span></span>'}
          <div class="flex gap-2"><button type="button" data-action="close-modal" class="btn-secondary px-3 py-2 text-xs">Annuler</button><button type="submit" class="btn-primary px-4 py-2 text-xs">Enregistrer</button></div>
        </div>
      </form>
    `);
  }

  function openAddExerciseCatalogModal() {
    openModal('Créer un exercice', `
      <form id="exercise-form" class="stack-3">
        <div><label class="text-xs muted">Nom *</label><input name="name" required class="input-field mt-1" /></div>
        <div class="grid grid-2 gap-2">
          <div><label class="text-xs muted">Zone</label><select name="muscle" class="input-field mt-1">${MUSCLES.map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join('')}</select></div>
          <div><label class="text-xs muted">Machine</label><select name="equipmentId" class="input-field mt-1">${state.equipment.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></div>
        </div>
        <div class="grid grid-2 gap-2">
          <div><label class="text-xs muted">Type</label><select name="type" class="input-field mt-1"><option value="weighted">Charge × Reps</option><option value="bodyweight">Poids du corps</option><option value="cardio">Cardio (min)</option></select></div>
          <div><label class="text-xs muted">Repos (sec)</label><input name="defaultRestSec" type="number" step="15" value="90" class="input-field mt-1 tabular-nums" /></div>
        </div>
        <div><label class="text-xs muted">Consigne</label><input name="cue" class="input-field mt-1" /></div>
        <div class="flex justify-end gap-2"><button type="button" data-action="close-modal" class="btn-secondary px-3 py-2 text-xs">Annuler</button><button type="submit" class="btn-primary px-4 py-2 text-xs">Ajouter</button></div>
      </form>
    `);
  }

  function openPickExerciseModal(mode = 'add', swapIdx = null) {
    let cands = state.exercises.filter(isExerciseAvailable), title = 'Ajouter un exercice';
    if (mode === 'swap' && state.activeWorkout?.exercises[swapIdx]) {
      const cur = getExerciseById(state.activeWorkout.exercises[swapIdx].exerciseId);
      if (cur) { title = `Remplacer « ${cur.name} »`; const same = cands.filter(c => c.muscle === cur.muscle && c.id !== cur.id); if (same.length) cands = same; }
    }
    openModal(title, `<div class="stack-2">${cands.map(ex => `
      <button data-action="${mode === 'swap' ? 'confirm-swap-exercise' : 'confirm-add-exercise-live'}" data-id="${ex.id}" data-ex-idx="${swapIdx !== null ? swapIdx : ''}" class="surface-subtle w-full text-left px-3 py-2 flex justify-between items-center gap-2" style="cursor:pointer;">
        <div class="min-w-0"><div class="text-sm font-medium truncate">${esc(ex.name)}</div><div class="text-xs muted">${esc(ex.muscle)}</div></div>
        <span class="text-xs text-primary font-semibold">${mode === 'swap' ? 'Choisir' : '+'}</span>
      </button>`).join('')}</div>`);
  }

  function openGeneratorModal() {
    const cur = state.settings.preferredDuration || 'medium';
    openModal('Générateur de Quête (30 min à 2h)', `
      <form id="generator-form" class="stack-3">
        <div><label class="text-xs muted">Focus</label><select name="preset" class="input-field mt-1">
          <option value="pecs_abs">🔥 HARD Pecs + Abdos (+ Triceps léger)</option>
          <option value="dos_abs">🔥 HARD Dos + Abdos (+ Biceps léger)</option>
          <option value="pecsdos_abs">🔥 Superset Pecs / Dos / Abdos</option>
          <option value="legs">⚡ INTENSE Jambes + Core</option>
          <option value="arms_cardio">💪 MIDDLE Bras / Épaules + Cardio</option>
        </select></div>
        <div><label class="text-xs muted">Temps disponible</label><select name="duration" class="input-field mt-1">${DURATION_MODES.map(d => `<option value="${d.id}" ${d.id === cur ? 'selected' : ''}>${esc(d.label)}</option>`).join('')}</select></div>
        <label class="flex items-center gap-2 text-xs"><input name="addCardioFinish" type="checkbox" /><span>Finisher Tapis LAROQ 15%</span></label>
        <div class="flex justify-end gap-2"><button type="button" data-action="close-modal" class="btn-secondary px-3 py-2 text-xs">Annuler</button><button type="submit" class="btn-primary px-4 py-2 text-xs">Générer ⚔️</button></div>
      </form>
    `);
  }

  function openCreateTemplateModal() {
    openModal('Créer un programme', `
      <form id="template-form" class="stack-3">
        <div><label class="text-xs muted">Nom *</label><input name="name" required class="input-field mt-1" /></div>
        <div><label class="text-xs muted">Focus</label><input name="focus" class="input-field mt-1" /></div>
        <div style="max-height:220px;overflow-y:auto;" class="stack-2">
          ${state.exercises.filter(isExerciseAvailable).map(ex => `<label class="surface-subtle px-2 py-1-5 flex items-center gap-2 text-xs"><input type="checkbox" name="exIds" value="${ex.id}" /><span class="font-medium">${esc(ex.name)}</span><span class="muted" style="margin-left:auto;">${esc(ex.muscle)}</span></label>`).join('')}
        </div>
        <div class="flex justify-end gap-2"><button type="button" data-action="close-modal" class="btn-secondary px-3 py-2 text-xs">Annuler</button><button type="submit" class="btn-primary px-4 py-2 text-xs">Créer</button></div>
      </form>
    `);
  }

  function openAddBodyLogModal() {
    const last = state.bodyLogs[state.bodyLogs.length - 1];
    openModal('Mesure corporelle', `
      <form id="bodylog-form" class="stack-3">
        <div class="grid grid-2 gap-2">
          <div><label class="text-xs muted">Poids (kg) *</label><input name="weightKg" type="number" inputmode="decimal" step="0.1" required value="${last ? last.weightKg : (state.settings.baseWeightKg || 80)}" class="input-field mt-1 tabular-nums" /></div>
          <div><label class="text-xs muted">Énergie (1–5)</label><input name="energy" type="number" min="1" max="5" value="4" class="input-field mt-1 tabular-nums" /></div>
        </div>
        <div><label class="text-xs muted">Note</label><input name="note" class="input-field mt-1" /></div>
        <div class="flex justify-end gap-2"><button type="button" data-action="close-modal" class="btn-secondary px-3 py-2 text-xs">Annuler</button><button type="submit" class="btn-primary px-4 py-2 text-xs">Enregistrer</button></div>
      </form>
    `);
  }

  function openSettingsModal() {
    openModal('Options, Gabarit Natty & Sauvegarde', `
      <div class="stack-4">
        <form id="settings-form" class="stack-3">
          <div class="surface-subtle p-3 stack-2">
            <div class="text-xs font-semibold">🏆 Gabarit Ranked 100 % Natty</div>
            <div class="grid grid-2 gap-2">
              <div><label class="text-xs muted">Taille (cm)</label><input name="heightCm" type="number" min="130" max="230" step="1" value="${state.settings.heightCm || 177}" class="input-field mt-1 tabular-nums" /></div>
              <div><label class="text-xs muted">Poids moyen / réf. (kg)</label><input name="baseWeightKg" type="number" inputmode="decimal" min="40" max="180" step="0.5" value="${state.settings.baseWeightKg || 80}" class="input-field mt-1 tabular-nums" /></div>
            </div>
            <div class="text-xs muted">Recalibre automatiquement tes paliers SMITE Bronze → Grand Maître (100 % naturel). Dès que tu ajoutes une pesée réelle, ton dernier poids est utilisé.</div>
          </div>
          <div class="grid grid-2 gap-2">
            <div><label class="text-xs muted">Séances / sem (1–7)</label><input name="weeklyGoal" type="number" min="1" max="7" value="${state.settings.weeklyGoal}" class="input-field mt-1 tabular-nums" /></div>
            <div><label class="text-xs muted">Repos défaut (sec)</label><input name="defaultRestSec" type="number" step="15" value="${state.settings.defaultRestSec}" class="input-field mt-1 tabular-nums" /></div>
          </div>
          <label class="flex items-center gap-2 text-xs"><input name="soundEnabled" type="checkbox" ${state.settings.soundEnabled ? 'checked' : ''} /><span>Effets sonores (chrono &amp; PR)</span></label>
          <button type="submit" class="btn-primary px-4 py-2 text-xs">Sauvegarder</button>
        </form>
        <div class="divider-t pt-3 stack-2">
          <div class="text-xs font-semibold">Sauvegarde JSON</div>
          <div class="flex flex-wrap gap-2">
            <button data-action="export-json" class="btn-secondary px-3 py-1-5 text-xs">⬇ Exporter JSON</button>
            <label class="btn-secondary px-3 py-1-5 text-xs" style="display:inline-block;">⬆ Importer JSON<input id="import-json-input" type="file" accept="application/json" class="hidden" /></label>
          </div>
        </div>
        <div class="divider-t pt-3 stack-2">
          <div class="text-xs font-semibold">Partie</div>
          <div class="flex flex-wrap gap-2">
            <button data-action="reset-real" class="btn-secondary px-3 py-1-5 text-xs">Nouvelle Partie à zéro (Niv. 1)</button>
            <button data-action="reset-demo" class="btn-secondary px-3 py-1-5 text-xs">Recharger l’aperçu</button>
          </div>
        </div>
      </div>
    `);
  }

  // ============================================================
  // RENDER & EVENT DELEGATION
  // ============================================================
  function render() {
    const root = document.getElementById('app');
    if (!root) return;
    let body = '';
    if (ui.tab === 'adventure') body = renderAdventureTab();
    else if (ui.tab === 'workout') body = renderWorkoutTab();
    else if (ui.tab === 'quests') body = renderQuestsTab();
    else if (ui.tab === 'photos') body = renderPhotosTab();
    else if (ui.tab === 'library') body = renderLibraryTab();
    else if (ui.tab === 'progress') body = renderProgressTab();

    root.innerHTML = renderHeader() + `<main class="view-enter">${body}</main>`;
    if (state.activeWorkout && ui.tab === 'workout') ensureElapsedTicker();
  }

  document.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) { if (e.target?.id === 'modal-backdrop') closeModal(); return; }
    const a = t.dataset.action;

    if (a === 'switch-tab') { ui.tab = t.dataset.tab; render(); window.scrollTo({ top: 0, behavior: 'instant' }); }
    else if (a === 'toggle-theme') { state.settings.theme = state.settings.theme === 'light' ? 'dark' : 'light'; applyTheme(state.settings.theme); persist(); render(); }
    else if (a === 'set-duration-mode') { state.settings.preferredDuration = t.dataset.dur; persist(); render(); showToast(`Durée : ${getDurationMode(t.dataset.dur).label}`, 'info'); }
    else if (a === 'close-modal') closeModal();
    else if (a === 'open-settings') openSettingsModal();
    else if (a === 'open-companion-modal') openCompanionModal();
    else if (a === 'open-wild-hunt') openCaptureModal(pickWildEncounter(), false);
    else if (a === 'start-capture-species') openCaptureModal(t.dataset.id, false);
    else if (a === 'start-capture-mewtwo') openCaptureModal('mewtwo', true);
    else if (a === 'throw-ball') executeBallThrow(t.dataset.ball);
    else if (a === 'equip-species') {
      const sid = t.dataset.id;
      if (COMPANION_SPECIES[sid] && state.rpg.captured.includes(sid)) {
        state.rpg.species = sid;
        persist(); closeModal(); render(); playSound('crit');
        showToast(`★ ${COMPANION_SPECIES[sid].stages[0].name} équipé comme Compagnon Actif !`, 'success');
      }
    }
    else if (a === 'open-mewtwo-raid') { ui.raidLog = ''; openMewtwoRaidModal(); }
    else if (a === 'raid-attack-mewtwo') executeMewtwoRaidAttack();
    else if (a === 'raid-reset-mewtwo') {
      state.rpg.mewtwo.hp = state.rpg.mewtwo.maxHp;
      ui.raidLog = '🟣 Mewtwo a régénéré sa Barrière Psychique (10 000 PV) !';
      persist(); render(); openMewtwoRaidModal();
    }
    else if (a === 'open-chapter-lore') openChapterLoreModal(Number(t.dataset.idx));
    else if (a === 'open-ranked-modal') openRankedLadderModal();
    else if (a === 'open-add-goal') openAddGoalModal();
    else if (a === 'delete-goal') { state.goals = state.goals.filter(g => g.id !== t.dataset.id); persist(); render(); }
    else if (a === 'open-add-photo') openAddPhotoModal();
    else if (a === 'open-add-photo-post') openAddPhotoModal(t.dataset.wkId || '', t.dataset.wkName || '');
    else if (a === 'view-photo') openViewPhotoModal(t.dataset.id);
    else if (a === 'delete-photo') {
      const id = t.dataset.id; state.progressPhotos = state.progressPhotos.filter(p => p.id !== id);
      await deletePhotoBlob(id); persist(); closeModal(); render(); showToast('Photo supprimée', 'info');
    }
    else if (a === 'filter-photo-pose') { ui.photoPoseFilter = t.dataset.pose; ui.compareBeforeId = ''; ui.compareAfterId = ''; render(); }
    else if (a === 'start-template') startWorkoutFromTemplate(t.dataset.id);
    else if (a === 'start-template-dur') startWorkoutFromTemplate(t.dataset.id, t.dataset.dur);
    else if (a === 'start-free') startFreeWorkout('Séance Libre', []);
    else if (a === 'open-generator') openGeneratorModal();
    else if (a === 'open-add-exercise-live') openPickExerciseModal('add');
    else if (a === 'confirm-add-exercise-live') {
      const ex = getExerciseById(t.dataset.id);
      if (state.activeWorkout && ex) {
        const isC = ex.type === 'cardio', sug = getOverloadSuggestion(ex.id, isC ? 15 : 8, isC ? 25 : 12);
        state.activeWorkout.exercises.push({
          exerciseId: ex.id, repMin: isC ? 15 : 8, repMax: isC ? 25 : 12, restSec: ex.defaultRestSec || 90,
          sets: Array.from({ length: isC ? 1 : 3 }, (_, i) => ({ weight: sug.suggestedWeight, reps: isC ? sug.suggestedReps : (sug.prevSets[i]?.reps || 10), rpe: 8, done: false, isPR: false }))
        });
        persist(); closeModal(); render();
      }
    }
    else if (a === 'open-swap-exercise') openPickExerciseModal('swap', Number(t.dataset.exIdx));
    else if (a === 'confirm-swap-exercise') {
      const idx = Number(t.dataset.exIdx), newEx = getExerciseById(t.dataset.id);
      if (state.activeWorkout?.exercises[idx] && newEx) {
        const isC = newEx.type === 'cardio', sug = getOverloadSuggestion(newEx.id, isC ? 15 : 8, isC ? 25 : 12);
        state.activeWorkout.exercises[idx] = {
          exerciseId: newEx.id, repMin: isC ? 15 : 8, repMax: isC ? 25 : 12, restSec: newEx.defaultRestSec || 90,
          sets: Array.from({ length: isC ? 1 : state.activeWorkout.exercises[idx].sets.length }, (_, i) => ({ weight: sug.suggestedWeight, reps: isC ? sug.suggestedReps : (sug.prevSets[i]?.reps || 10), rpe: 8, done: false, isPR: false }))
        };
        persist(); closeModal(); render();
      }
    }
    else if (a === 'remove-live-exercise') { state.activeWorkout?.exercises.splice(Number(t.dataset.exIdx), 1); persist(); render(); }
    else if (a === 'add-set') {
      const e0 = state.activeWorkout?.exercises[Number(t.dataset.exIdx)];
      if (e0) { const p = e0.sets[e0.sets.length - 1] || { weight: 20, reps: 10, rpe: 8 }; e0.sets.push({ weight: p.weight, reps: p.reps, rpe: p.rpe, done: false, isPR: false }); persist(); render(); }
    }
    else if (a === 'remove-set') { state.activeWorkout?.exercises[Number(t.dataset.exIdx)]?.sets.splice(Number(t.dataset.setIdx), 1); persist(); render(); }
    else if (a === 'step-val') {
      const entry = state.activeWorkout?.exercises[Number(t.dataset.exIdx)];
      if (entry) {
        const s = entry.sets[Number(t.dataset.setIdx)];
        const field = t.dataset.field, delta = Number(t.dataset.delta) || 0;
        const next = Math.max(0, Math.round(((Number(s[field]) || 0) + delta) * 10) / 10);
        s[field] = next;
        persist(); render();
      }
    }
    else if (a === 'cycle-rpe') {
      const entry = state.activeWorkout?.exercises[Number(t.dataset.exIdx)];
      if (entry) {
        const s = entry.sets[Number(t.dataset.setIdx)];
        const levels = [6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];
        const i = levels.indexOf(Number(s.rpe));
        s.rpe = levels[(i + 1) % levels.length];
        persist(); render();
      }
    }
    else if (a === 'toggle-set-done') {
      const entry = state.activeWorkout?.exercises[Number(t.dataset.exIdx)];
      if (entry) {
        const s = entry.sets[Number(t.dataset.setIdx)];
        s.done = !s.done;
        if (s.done) {
          const camp = getCampaignProgress();
          s.isPR = checkSetIsPR(entry.exerciseId, s.weight, s.reps);
          const dmg = calcSetBossDamage(entry.exerciseId, s, camp.unlockedRelics);
          ui.bossShake = true; setTimeout(() => { ui.bossShake = false; }, 320);
          if (s.isPR) { playSound('crit'); spawnDamagePop(`💥 CRIT -${fmtNum(dmg)} PV !`, true); showToast(`💥 COUP CRITIQUE PR ! -${fmtNum(dmg)} PV (+35 XP)`, 'success'); }
          else { playSound('hit'); spawnDamagePop(`⚔️ -${fmtNum(dmg)} PV`, false); }
          startRestTimer(entry.restSec || state.settings.defaultRestSec || 90);
        } else s.isPR = false;
        persist(); render();
      }
    }
    else if (a === 'start-rest') startRestTimer(Number(t.dataset.sec) || 90);
    else if (a === 'rest-adjust') adjustRestTimer(Number(t.dataset.delta) || 0);
    else if (a === 'rest-stop') stopRestTimer();
    else if (a === 'finish-workout') finishActiveWorkout();
    else if (a === 'cancel-workout') { state.activeWorkout = null; stopRestTimer(); if (ui.elapsedIntervalId) clearInterval(ui.elapsedIntervalId); persist(); render(); }
    else if (a === 'delete-workout') { state.workouts = state.workouts.filter(w => w.id !== t.dataset.id); persist(); render(); }
    else if (a === 'toggle-equipment') { const eq = getEquipmentById(t.dataset.id); if (eq) { eq.available = !eq.available; persist(); render(); } }
    else if (a === 'open-add-equipment') openEquipmentModal(null);
    else if (a === 'open-edit-equipment') openEquipmentModal(t.dataset.id);
    else if (a === 'delete-equipment') { state.equipment = state.equipment.filter(x => x.id !== t.dataset.id); persist(); closeModal(); render(); }
    else if (a === 'filter-ex-muscle') { ui.exMuscleFilter = t.dataset.muscle; render(); }
    else if (a === 'open-add-exercise-catalog') openAddExerciseCatalogModal();
    else if (a === 'open-create-template') openCreateTemplateModal();
    else if (a === 'delete-template') { state.templates = state.templates.filter(x => x.id !== t.dataset.id); persist(); render(); }
    else if (a === 'inspect-exercise-progress') { ui.progExerciseId = t.dataset.id; ui.tab = 'progress'; render(); }
    else if (a === 'select-prog-metric') { ui.progMetric = t.dataset.metric; render(); }
    else if (a === 'open-add-bodylog') openAddBodyLogModal();
    else if (a === 'export-json') {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = url; link.download = `forge-quest-${dateKey(new Date().toISOString())}.json`; link.click(); URL.revokeObjectURL(url);
      showToast('Sauvegarde JSON exportée !', 'success');
    }
    else if (a === 'reset-real') {
      state.workouts = []; state.bodyLogs = []; state.activeWorkout = null; state.settings.isDemoData = false;
      persist(); closeModal(); render(); showToast('Nouvelle Partie lancée au Niveau 1 ⚔️', 'success');
    }
    else if (a === 'reset-demo') { state = createInitialState(true); applyTheme(state.settings.theme); persist(); closeModal(); render(); }
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'compare-range-input') {
      ui.compareSplit = Number(t.value);
      const w = document.getElementById('compare-after-wrap'), d = document.getElementById('compare-divider'), k = document.getElementById('compare-knob');
      if (w) w.style.clipPath = `inset(0 ${100 - ui.compareSplit}% 0 0)`;
      if (d) d.style.left = ui.compareSplit + '%';
      if (k) k.style.left = ui.compareSplit + '%';
    } else if (t.dataset?.liveInput && state.activeWorkout) {
      const entry = state.activeWorkout.exercises[Number(t.dataset.exIdx)];
      if (entry?.sets[Number(t.dataset.setIdx)]) { entry.sets[Number(t.dataset.setIdx)][t.dataset.liveInput] = Number(t.value) || 0; persist(); }
    } else if (t.id === 'live-workout-name' && state.activeWorkout) { state.activeWorkout.name = t.value; persist(); }
    else if (t.id === 'live-workout-notes' && state.activeWorkout) { state.activeWorkout.notes = t.value; persist(); }
    else if (t.id === 'ex-search-input') {
      ui.exSearch = t.value; const pos = t.selectionStart; render();
      const inp = document.getElementById('ex-search-input'); if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
    }
  });

  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.id === 'prog-ex-select') { ui.progExerciseId = t.value; render(); }
    else if (t.id === 'compare-before-select') { ui.compareBeforeId = t.value; render(); }
    else if (t.id === 'compare-after-select') { ui.compareAfterId = t.value; render(); }
    else if (t.id === 'progress-photo-file' && t.files?.[0]) {
      const previewData = await resizeImageFile(t.files[0], 600, 0.78);
      const wrap = document.getElementById('photo-preview-wrap'), img = document.getElementById('photo-preview-img');
      if (previewData && wrap && img) { img.src = previewData; wrap.classList.remove('hidden'); }
    }
    else if (t.id === 'import-json-input' && t.files?.[0]) {
      const r = new FileReader();
      r.onload = () => {
        try {
          const p = JSON.parse(r.result);
          if (p && Array.isArray(p.equipment) && Array.isArray(p.exercises)) {
            state = p;
            ensureRpgDefaults(state);
            if (!state.goals) state.goals = createDefaultGoals();
            if (!state.progressPhotos) state.progressPhotos = [];
            if (!state.settings) state.settings = {};
            if (!state.settings.heightCm) state.settings.heightCm = 177;
            if (!state.settings.baseWeightKg) state.settings.baseWeightKg = 80;
            applyTheme(state.settings.theme || 'dark');
            persist(); closeModal(); render(); showToast('Sauvegarde importée !', 'success');
          } else showToast('Fichier invalide', 'error');
        } catch { showToast('Erreur JSON', 'error'); }
      };
      r.readAsText(t.files[0]);
    }
  });

  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (!form?.id) return;
    e.preventDefault();
    const fd = new FormData(form);

    if (form.id === 'photo-form') {
      const fileInput = document.getElementById('progress-photo-file');
      if (!fileInput?.files?.[0]) { showToast('Choisis ou prends une photo d’abord !', 'warning'); return; }
      const dataUrl = await resizeImageFile(fileInput.files[0], 960, 0.82);
      if (!dataUrl) { showToast('Impossible de traiter cette image.', 'error'); return; }
      const id = uid('photo'), comp = getCompanionInfo();
      await savePhotoBlob(id, dataUrl);
      state.progressPhotos.push({
        id, date: new Date().toISOString(), pose: String(fd.get('pose') || 'Face / Pecs'),
        workoutId: form.dataset.wkId || '', workoutName: form.dataset.wkName || '',
        weightKg: fd.get('weightKg') ? Number(fd.get('weightKg')) : null, level: comp.level,
        note: String(fd.get('note') || '').trim()
      });
      persist(); closeModal(); ui.tab = 'photos'; render(); playSound('crit');
      showToast('📸 Photo ajoutée à ta galerie ! (+30 XP)', 'success');
    } else if (form.id === 'companion-form') {
      state.rpg.species = String(fd.get('species') || 'pyrox');
      state.rpg.companionNickname = String(fd.get('nickname') || '').trim();
      persist(); closeModal(); render();
    } else if (form.id === 'goal-form') {
      state.goals.unshift({
        id: uid('goal'), title: String(fd.get('title')).trim(), exerciseId: String(fd.get('exerciseId')),
        metric: String(fd.get('metric')), targetValue: Number(fd.get('targetValue')) || 50,
        unit: String(fd.get('unit') || 'kg').trim(), xpReward: Number(fd.get('xpReward')) || 200
      });
      persist(); closeModal(); render();
    } else if (form.id === 'equipment-form') {
      const editId = form.dataset.editId;
      if (editId) {
        const eq = getEquipmentById(editId);
        if (eq) { eq.name = String(fd.get('name')).trim(); eq.category = String(fd.get('category')); eq.loadType = String(fd.get('loadType')); eq.stepKg = Number(fd.get('stepKg')) || 2.5; eq.seatNote = String(fd.get('seatNote') || '').trim(); }
      } else {
        state.equipment.unshift({ id: uid('eq'), name: String(fd.get('name')).trim(), category: String(fd.get('category')), loadType: String(fd.get('loadType')), stepKg: Number(fd.get('stepKg')) || 2.5, available: true, seatNote: String(fd.get('seatNote') || '').trim(), photo: null });
      }
      persist(); closeModal(); render();
    } else if (form.id === 'exercise-form') {
      state.exercises.unshift({ id: uid('ex'), name: String(fd.get('name')).trim(), muscle: String(fd.get('muscle')), equipmentId: String(fd.get('equipmentId')), type: String(fd.get('type')), defaultRestSec: Number(fd.get('defaultRestSec')) || 90, cue: String(fd.get('cue') || '').trim() });
      persist(); closeModal(); render();
    } else if (form.id === 'generator-form') {
      const preset = String(fd.get('preset')), durId = String(fd.get('duration') || 'medium'), addC = fd.get('addCardioFinish') === 'on';
      const dm = getDurationMode(durId); state.settings.preferredDuration = durId;
      const count = durId === 'short' ? 4 : durId === 'medium' ? 6 : 8;
      const seqMap = {
        pecs_abs: ['Pectoraux', 'Pectoraux', 'Pectoraux', 'Abdos & Lombaires', 'Pectoraux', 'Triceps', 'Abdos & Lombaires', 'Épaules'],
        dos_abs: ['Dos', 'Dos', 'Dos', 'Abdos & Lombaires', 'Dos', 'Biceps', 'Abdos & Lombaires', 'Épaules'],
        pecsdos_abs: ['Pectoraux', 'Dos', 'Pectoraux', 'Dos', 'Abdos & Lombaires', 'Pectoraux', 'Dos', 'Abdos & Lombaires'],
        legs: ['Jambes', 'Jambes', 'Jambes', 'Abdos & Lombaires', 'Jambes', 'Abdos & Lombaires', 'Jambes'],
        arms_cardio: ['Épaules', 'Biceps', 'Triceps', 'Abdos & Lombaires', 'Cardio', 'Biceps', 'Triceps']
      };
      const seq = seqMap[preset] || seqMap.pecs_abs, avail = state.exercises.filter(isExerciseAvailable), picked = [];
      for (let i = 0; i < count; i++) {
        const pool = avail.filter(x => x.muscle === seq[i % seq.length] && !picked.some(p => p.id === x.id));
        if (pool.length) picked.push(pool[i < 2 ? 0 : Math.floor(Math.random() * pool.length)]);
      }
      if (addC) { const c = avail.find(x => x.id === 'ex_tread_incline') || avail.find(x => x.type === 'cardio'); if (c && !picked.some(p => p.id === c.id)) picked.push(c); }
      const liveExs = picked.map(ex => {
        const isC = ex.type === 'cardio', sug = getOverloadSuggestion(ex.id, isC ? 15 : 8, isC ? 25 : 12);
        return {
          exerciseId: ex.id, repMin: isC ? 15 : 8, repMax: isC ? 25 : 12, restSec: Math.max(45, Math.round(((ex.defaultRestSec || 90) * dm.restScale) / 15) * 15),
          sets: Array.from({ length: isC ? 1 : Math.max(2, Math.min(5, 3 + dm.setDelta)) }, (_, i) => ({ weight: sug.suggestedWeight, reps: isC ? sug.suggestedReps : (sug.prevSets[i]?.reps || 10), rpe: 8, done: false, isPR: false }))
        };
      });
      closeModal(); startFreeWorkout(`Quête Générée (${dm.label})`, liveExs);
    } else if (form.id === 'template-form') {
      const exIds = fd.getAll('exIds');
      if (!exIds.length) { showToast('Sélectionne au moins 1 exo', 'warning'); return; }
      state.templates.push({
        id: uid('tpl'), name: String(fd.get('name')).trim(), focus: String(fd.get('focus') || 'Perso').trim(),
        exercises: exIds.map(id => { const ex = getExerciseById(String(id)), isC = ex?.type === 'cardio'; return { exerciseId: String(id), targetSets: isC ? 1 : 3, repMin: isC ? 15 : 8, repMax: isC ? 25 : 12, restSec: ex?.defaultRestSec || 90 }; })
      });
      persist(); closeModal(); render();
    } else if (form.id === 'bodylog-form') {
      state.bodyLogs.push({ id: uid('bl'), date: new Date().toISOString(), weightKg: Number(fd.get('weightKg')), energy: Number(fd.get('energy')) || 4, note: String(fd.get('note') || '').trim() });
      persist(); closeModal(); render();
    } else if (form.id === 'settings-form') {
      state.settings.heightCm = Math.max(130, Math.min(230, Math.round(Number(fd.get('heightCm')) || 177)));
      state.settings.baseWeightKg = Math.max(40, Math.min(180, Math.round((Number(fd.get('baseWeightKg')) || 80) * 10) / 10));
      state.settings.weeklyGoal = Math.max(1, Math.min(7, Number(fd.get('weeklyGoal')) || 6));
      state.settings.defaultRestSec = Math.max(30, Math.min(300, Number(fd.get('defaultRestSec')) || 90));
      state.settings.soundEnabled = fd.get('soundEnabled') === 'on';
      persist(); closeModal(); render(); showToast(`Gabarit (${state.settings.heightCm} cm · ${state.settings.baseWeightKg} kg) & préférences enregistrés`, 'success');
    }
  });

  loadAllPhotosToCache().then(() => render());
})();
