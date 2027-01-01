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

  const PHOTO_FALLBACK_KEY = 'forge_quest_photo_thumbs_v1';

  function readPhotoFallbackMap() {
    try {
      const raw = localStorage.getItem(PHOTO_FALLBACK_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
  }

  function writePhotoFallbackMap(map) {
    try { localStorage.setItem(PHOTO_FALLBACK_KEY, JSON.stringify(map)); } catch {}
  }

  if (navigator.storage && typeof navigator.storage.persist === 'function') {
    navigator.storage.persist().catch(() => {});
  }

  async function savePhotoBlob(id, dataUrl, thumbUrl = null) {
    photoCache.set(id, dataUrl);
    // 1. Always save a lightweight fallback copy in localStorage (survives iOS IndexedDB eviction!)
    const fb = readPhotoFallbackMap();
    fb[id] = thumbUrl || dataUrl;
    writePhotoFallbackMap(fb);

    // 2. Also save full-res copy in IndexedDB
    const db = await openPhotoDB();
    if (!db) return true;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(PHOTO_STORE, 'readwrite');
        tx.objectStore(PHOTO_STORE).put({ id, dataUrl });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(true);
      } catch (e) { resolve(true); }
    });
  }

  async function deletePhotoBlob(id) {
    photoCache.delete(id);
    const fb = readPhotoFallbackMap();
    if (fb[id]) { delete fb[id]; writePhotoFallbackMap(fb); }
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
    // 1. Load localStorage fallback thumbnails immediately (instant & iOS-safe)
    const fb = readPhotoFallbackMap();
    Object.entries(fb).forEach(([id, url]) => { if (id && url) photoCache.set(id, url); });

    // 2. Overlay full-res copies from IndexedDB when available
    const db = await openPhotoDB();
    if (!db) return true;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(PHOTO_STORE, 'readonly');
        const req = tx.objectStore(PHOTO_STORE).getAll();
        req.onsuccess = () => {
          (req.result || []).forEach(row => { if (row?.id && row.dataUrl) photoCache.set(row.id, row.dataUrl); });
          resolve(true);
        };
        req.onerror = () => resolve(true);
      } catch (e) { resolve(true); }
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
  // EPIC 8-ACT SAGA: LES CENDRES DE LA FORGE (GOD OF WAR × RDR2)
  // ============================================================
  const SAGA_PROLOGUE = '« Les dieux ne donnent rien aux hommes qui supplient. Et le vent d’hiver n’a aucune pitié pour ceux qui restent au coin du feu. » — Dans cette vallée de fer et de cendres, huit Colosses verrouillent les huit Sceaux de la Forge. Avec Stanley ton malinois sur tes talons et Loup ton étalon noir sous la selle, chevauche dans la tempête, forge ton corps sur une année entière, et grave ton nom dans l’acier.';

  const STORY_CHAPTERS = [
    {
      id: 'act_1', num: 1, actLabel: 'ACTE I', title: 'La Poussière et le Fer',
      bossName: 'KRAAG, Le Golem de Carrière', bossTitle: 'Sentinelle de Roche · Sceau #1', bossIcon: '🪨',
      badge: { id: 'badge_1', name: 'Sceau de la Carrière', color: '#a16207', glow: '#f59e0b', icon: '🪨' },
      hp: 12000, rewardXP: 250,
      relic: { id: 'rel_1', icon: '⚙️', name: 'Sceau de Fonte', bonus: '+5% dégâts globaux', type: 'all', mult: 0.05 },
      journal: 'Carnet de Fer, Jour 1 — Le givre mord les jointures avant même la première barre. Loup souffle deux panaches de vapeur blanche dans l’aube grise ; Stanley a déjà les oreilles dressées face au canyon. « On ne fuit pas la tempête, mon vieux. On serre les sangles, et on rentre dedans. »',
      lore: 'À l’entrée du canyon se dresse KRAAG, un géant taillé dans le granit et la rouille. Stanley gronde à tes côtés : seule la surcharge progressive et un volume Pecs/Dos implacable fendront sa carapace.',
      tauntP1: '« Encore un errant aux mains tendres… La poussière de cette vallée a déjà enterré plus fort que toi. Pose ta barre et remonte sur ton cheval. »',
      tauntEnraged: '« MA ROCHE SE FISSURE ?! TON CHIEN MORD COMME UN DÉMON ET TU FRAPPES COMME UN DIEU EN COLÈRE ! »',
      victoryText: 'KRAAG s’effondre dans un nuage de granit. Stanley pose sa patte sur la roche brisée pendant que tu attaches le Sceau de la Carrière à la selle de Loup. Le premier serment est tenu, partenaire.'
    },
    {
      id: 'act_2', num: 2, actLabel: 'ACTE II', title: 'Les Eaux Noires de l’Enclume',
      bossName: 'VEXAR, La Chimère des Abysses', bossTitle: 'Terreur des Profondeurs · Sceau #2', bossIcon: '🌊',
      badge: { id: 'badge_2', name: 'Sceau du Maelström', color: '#0ea5e9', glow: '#38bdf8', icon: '🌊' },
      hp: 28000, rewardXP: 400,
      relic: { id: 'rel_2', icon: '🛡️', name: 'Plastron Brisé', bonus: '+10% dégâts Pectoraux', type: 'Pectoraux', mult: 0.10 },
      journal: 'Carnet de Fer — La pluie tombe à l’horizontale sur le quai noir. La robe noire de Loup luit comme de l’obsidienne sous l’averse. Mes épaules brûlent, mais la fatigue est juste une vieille dette qu’on paie comptant. Ne prie pas pour des mers calmes : deviens la tempête.',
      lore: 'Sous les chutes gelées attend VEXAR. Son écume glace le sang des faibles. Écrase sa garde sous ton développé incliné et ta régularité de fer.',
      tauntP1: '« L’eau froide avale les orgueilleux. Tes pectoraux vont céder avant même que tu n’atteignes la moitié de ta séance. »',
      tauntEnraged: '« IMPOSSIBLE ! La mer bouillonne sous tes coups… JE VAIS T’ENGLOUTIR DANS L’ABÎME ! »',
      victoryText: 'Les vagues s’ouvrent dans un fracas de tonnerre. VEXAR sombre dans l’abîme et te cède le Sceau du Maelström. Tes coups pèsent désormais le poids de l’océan.'
    },
    {
      id: 'act_3', num: 3, actLabel: 'ACTE III', title: 'La Crête des Tonnerres',
      bossName: 'MALTHOR, Le Colosse d’Orage', bossTitle: 'Seigneur de la Foudre · Sceau #3', bossIcon: '⚡',
      badge: { id: 'badge_3', name: 'Sceau de l’Orage', color: '#eab308', glow: '#fde047', icon: '⚡' },
      hp: 50000, rewardXP: 550,
      relic: { id: 'rel_3', icon: '🦅', name: 'Ailes d’Acier', bonus: '+10% dégâts Dos', type: 'Dos', mult: 0.10 },
      journal: 'Carnet de Fer — On a campé sous les pins brûlés par la foudre. Stanley dort roulé en boule contre mon genou, et Loup veille dans l’ombre sans jamais ciller. On a fait trop de chemin pour reculer devant un géant de métal. Demain, on tire jusqu’à arracher le ciel.',
      lore: 'Au sommet des câbles tendus trône MALTHOR, cuirassé d’acier et crépitant d’éclairs. Tes tirages lourds et tes tractions percent son armure et achèvent le travail.',
      tauntP1: '« Tu sais pousser le fer, étranger… Mais as-tu le dos assez large pour encaisser la foudre des cimes ? »',
      tauntEnraged: '« TU ARRACHES MES CÂBLES À MAINS NUES ?! QUEL MONSTRE AS-TU RÉVEILLÉ EN TOI ?! »',
      victoryText: 'MALTHOR s’agenouille dans une gerbe d’étincelles. Le Sceau de l’Orage brille sur ta veste : ton dos porte la marque des vrais colosses.'
    },
    {
      id: 'act_4', num: 4, actLabel: 'ACTE IV', title: 'Les Ronces de Cendre',
      bossName: 'SYLVANA, La Veuve des Cendres', bossTitle: 'Reine des Ronces · Sceau #4', bossIcon: '🌿',
      badge: { id: 'badge_4', name: 'Sceau des Ronces', color: '#22c55e', glow: '#4ade80', icon: '🌿' },
      hp: 80000, rewardXP: 700,
      relic: { id: 'rel_4', icon: '🔥', name: 'Cœur de Magma', bonus: '+10% dégâts Abdos & Jambes', type: 'core_legs', mult: 0.10 },
      journal: 'Carnet de Fer — Le marais sent la résine et le sang séché. Stanley trace la piste à travers la brume épaisse ; les sabots de Loup écrasent les épines sans ralentir. Le doute s’infiltre toujours quand on est seul face au miroir. Alors on respire, on gaine le ventre, et on avance.',
      lore: 'Dans la forêt morte règne SYLVANA. Ses lianes étouffent ceux dont le gainage et les jambes flanchent. Tiens tes séries d’abdos et de jambes pour réduire son domaine en braises.',
      tauntP1: '« Un torse massif sur des jambes fragiles n’est qu’un arbre creux. Mes épines vont te briser la taille. »',
      tauntEnraged: '« LE FEU NE TE FAIT PAS RECULER… TES ABDOS SONT TAILLÉS DANS LE FER PUR ! »',
      victoryText: 'Les ronces se consument au lever du soleil. Tu attaches le Sceau des Ronces : ni la douleur ni la fatigue n’ont prise sur ton tronc.'
    },
    {
      id: 'act_5', num: 5, actLabel: 'ACTE V', title: 'Le Cimetière des Serments',
      bossName: 'MORVATH, Le Spectre d’Obsidienne', bossTitle: 'Faucheur de Volonté · Sceau #5', bossIcon: '👻',
      badge: { id: 'badge_5', name: 'Sceau du Linceul', color: '#6366f1', glow: '#a855f7', icon: '👻' },
      hp: 115000, rewardXP: 900,
      relic: { id: 'rel_5', icon: '👑', name: 'Couronne de Surcharge', bonus: '+15% dégâts Coups Critiques PR', type: 'crit', mult: 0.15 },
      journal: 'Carnet de Fer — Les fantômes du passé nous rattrapent toujours à la tombée de la nuit. Toutes les fois où on a douté, où on a voulu lâcher. Mais un guerrier ne tue pas ses démons en pleurant : il les écrase sous un nouveau PR pendant que Stanley monte la garde.',
      lore: 'MORVATH hante l’arène brumeuse. Il murmure l’abandon à chaque dernière répétition. Seule ta rage sur les records personnels peut le trancher.',
      tauntP1: '« Rentre dormir, cow-boy… Tu as déjà fait assez cette semaine. Personne ne verra si tu sautes cette série. »',
      tauntEnraged: '« MES MURMURES NE T’ATTEIGNENT PLUS ?! TA DISCIPLINE ME DÉCHIRE L’ÂME ! »',
      victoryText: 'Le spectre se dissout dans la lumière blanche. Le Sceau du Linceul scelle ton pacte : plus aucune excuse ne survivra dans ta tête.'
    },
    {
      id: 'act_6', num: 6, actLabel: 'ACTE VI', title: 'La Caldeira du Sang',
      bossName: 'PYROTH, Le Seigneur du Magma', bossTitle: 'Forgeron des Volcans · Sceau #6', bossIcon: '🔥',
      badge: { id: 'badge_6', name: 'Sceau du Brasier', color: '#ef4444', glow: '#f97316', icon: '🔥' },
      hp: 160000, rewardXP: 1100,
      relic: { id: 'rel_6', icon: '⛓️', name: 'Chaînes Brisées', bonus: '+8% dégâts Musculation', type: 'all', mult: 0.08 },
      journal: 'Carnet de Fer — La chaleur ici fait fondre les faux durs. Mais le fer ne devient une lame qu’en passant par la fournaise. On reste debout, partenaire. Loup ne bronche pas devant la lave, et moi non plus.',
      lore: 'Au cœur du cratère attend PYROTH, une montagne de lave vivante. Brise son record de tonnage et refroidis sa fureur sous tes charges lourdes.',
      tauntP1: '« Le feu ne ment jamais. S’il reste une once de faiblesse dans tes muscles, ma fournaise va la révéler ! »',
      tauntEnraged: '« TU MARCHES DANS LA LAVE SANS PLIER LE GENOU ?! QUELLE VOLONTÉ DE FER ! »',
      victoryText: 'Le volcan s’apaise sous ton dernier soupir. Le Sceau du Brasier brûle d’une lueur éternelle : tu es officiellement forgé au feu.'
    },
    {
      id: 'act_7', num: 7, actLabel: 'ACTE VII', title: 'Le Pic des Dragons',
      bossName: 'VYRAX, L’Empereur Draconique', bossTitle: 'Souffle des Cimes · Sceau #7', bossIcon: '🐉',
      badge: { id: 'badge_7', name: 'Sceau du Wyrm', color: '#7c3aed', glow: '#c084fc', icon: '🐉' },
      hp: 215000, rewardXP: 1300,
      relic: { id: 'rel_7', icon: '🕯️', name: 'Flamme Éternelle', bonus: '+10% XP sur toutes tes séances', type: 'xp', mult: 0.10 },
      journal: 'Carnet de Fer — Là-haut, l’air est rare et le silence est immense. Loup grimpe la crête enneigée d’un pas sûr, Stanley court dans son sillage. Pas de peur. Juste cette paix froide qu’on ressent quand on sait qu’on a tout donné sans jamais tricher.',
      lore: 'VYRAX règne sur les cimes enneigées. Chaque séance lourde et chaque PR naturel rapproche le dragon du sol.',
      tauntP1: '« Des milliers ont gravi cette montagne. Aucun mortel naturel n’a jamais tenu mon regard sous cette gravité. »',
      tauntEnraged: '« UN HUMAIN QUI FAIT TREMBLER UN DRAGON ?! MONTRE-MOI TA PLEINE PUISSANCE ! »',
      victoryText: 'VYRAX incline sa tête immense et te remet le Sceau du Wyrm. Il ne reste plus qu’une porte : le Trône du Panthéon.'
    },
    {
      id: 'act_8', num: 8, actLabel: 'ACTE VIII · FINAL', title: 'Le Panthéon de Cendre',
      bossName: 'KRONOS-FER, Le Titan Primordial', bossTitle: 'Reflet de ton Potentiel · Sceau #8', bossIcon: '👑',
      badge: { id: 'badge_8', name: 'Sceau du Panthéon', color: '#facc15', glow: '#fef08a', icon: '👑' },
      hp: 300000, rewardXP: 2000,
      relic: { id: 'rel_8', icon: '⚡', name: 'Sceptre du Titan', bonus: '+15% dégâts globaux · Rang Légende', type: 'all', mult: 0.15 },
      journal: 'Carnet de Fer, Dernière Page — On y est, mon vieux. Le soleil se lève rouge sang sur la crête. Je caresse l’encolure noire de Loup, je pose une main sur la tête de Stanley. Si c’est ici qu’on doit tout laisser sur le sol, alors on le fera debout, la barre haute, avec nos cicatrices et nos 8 sceaux. Pour la rédemption. Pour la gloire.',
      lore: 'Au sommet du Panthéon t’attend KRONOS-FER. Il porte tes cicatrices et ta propre détermination. Affronte-le de toute ta force naturelle pour devenir Dieu de la Fonte.',
      tauntP1: '« Te voilà enfin, guerrier. Je suis le mur ultime entre l’homme que tu étais et la légende que tu veux devenir. Frappe-moi de toute ton âme ! »',
      tauntEnraged: '« OUI !! BRISE MES CHAÎNES !! PROUVE AUX DIEUX QUE LA DISCIPLINE SURPASSE TOUT ! »',
      victoryText: 'LÉGENDE IMMORTELLE. KRONOS-FER pose le genou à terre et te remet le 8e Sceau : le Sceau du Panthéon. La poussière retombe. Stanley hurle vers le ciel, Loup se cabre dans les braises. Tu es devenu le Dieu de la Fonte.'
    }
  ];

  function renderBadgeSVG(badge, unlocked = false, sizePx = 42) {
    const c = unlocked ? badge.color : '#334155';
    const g = unlocked ? badge.glow : '#475569';
    return `
      <svg viewBox="0 0 64 64" width="${sizePx}" height="${sizePx}" class="shrink-0" role="img" aria-label="${esc(badge.name)}">
        <defs>
          <linearGradient id="bdg_${badge.id}_${unlocked ? '1' : '0'}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="${g}"/>
            <stop offset="55%" stop-color="${c}"/>
            <stop offset="100%" stop-color="#0f172a"/>
          </linearGradient>
        </defs>
        <polygon points="32,4 56,16 56,42 32,60 8,42 8,16" fill="url(#bdg_${badge.id}_${unlocked ? '1' : '0'})" stroke="${unlocked ? '#f8fafc' : '#475569'}" stroke-width="2" opacity="${unlocked ? '1' : '0.42'}"/>
        <polygon points="32,10 50,19 50,39 32,53 14,39 14,19" fill="#0b0e13" opacity="0.52"/>
        <text x="32" y="39" text-anchor="middle" font-size="22" opacity="${unlocked ? '1' : '0.35'}">${badge.icon}</text>
      </svg>
    `;
  }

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

  // ============================================================
  // INSPIRE FTX — TABLE EXACTE PLAQUES (0–15) ↔ KG / LBS (Ratio 2:1)
  // ============================================================
  const INSPIRE_FTX_PLATES = [
    { plate: 0,  label: '0 (chariot)', pileLbs: 15,  pileKg: 6.8,  p1Lbs: 7.5,  p1Kg: 3.4,  p2Lbs: 15.0,  p2Kg: 6.8  },
    { plate: 1,  label: 'Plaque 1',    pileLbs: 25,  pileKg: 11.3, p1Lbs: 12.5, p1Kg: 5.7,  p2Lbs: 25.0,  p2Kg: 11.3 },
    { plate: 2,  label: 'Plaque 2',    pileLbs: 35,  pileKg: 15.9, p1Lbs: 17.5, p1Kg: 7.9,  p2Lbs: 35.0,  p2Kg: 15.9 },
    { plate: 3,  label: 'Plaque 3',    pileLbs: 45,  pileKg: 20.4, p1Lbs: 22.5, p1Kg: 10.2, p2Lbs: 45.0,  p2Kg: 20.4 },
    { plate: 4,  label: 'Plaque 4',    pileLbs: 55,  pileKg: 24.9, p1Lbs: 27.5, p1Kg: 12.5, p2Lbs: 55.0,  p2Kg: 24.9 },
    { plate: 5,  label: 'Plaque 5',    pileLbs: 65,  pileKg: 29.5, p1Lbs: 32.5, p1Kg: 14.7, p2Lbs: 65.0,  p2Kg: 29.5 },
    { plate: 6,  label: 'Plaque 6',    pileLbs: 75,  pileKg: 34.0, p1Lbs: 37.5, p1Kg: 17.0, p2Lbs: 75.0,  p2Kg: 34.0 },
    { plate: 7,  label: 'Plaque 7',    pileLbs: 85,  pileKg: 38.6, p1Lbs: 42.5, p1Kg: 19.3, p2Lbs: 85.0,  p2Kg: 38.6 },
    { plate: 8,  label: 'Plaque 8',    pileLbs: 95,  pileKg: 43.1, p1Lbs: 47.5, p1Kg: 21.5, p2Lbs: 95.0,  p2Kg: 43.1 },
    { plate: 9,  label: 'Plaque 9',    pileLbs: 105, pileKg: 47.6, p1Lbs: 52.5, p1Kg: 23.8, p2Lbs: 105.0, p2Kg: 47.6 },
    { plate: 10, label: 'Plaque 10',   pileLbs: 115, pileKg: 52.2, p1Lbs: 57.5, p1Kg: 26.1, p2Lbs: 115.0, p2Kg: 52.2 },
    { plate: 11, label: 'Plaque 11',   pileLbs: 125, pileKg: 56.7, p1Lbs: 62.5, p1Kg: 28.3, p2Lbs: 125.0, p2Kg: 56.7 },
    { plate: 12, label: 'Plaque 12',   pileLbs: 135, pileKg: 61.2, p1Lbs: 67.5, p1Kg: 30.6, p2Lbs: 135.0, p2Kg: 61.2 },
    { plate: 13, label: 'Plaque 13',   pileLbs: 145, pileKg: 65.8, p1Lbs: 72.5, p1Kg: 32.9, p2Lbs: 145.0, p2Kg: 65.8 },
    { plate: 14, label: 'Plaque 14',   pileLbs: 155, pileKg: 70.3, p1Lbs: 77.5, p1Kg: 35.2, p2Lbs: 155.0, p2Kg: 70.3 },
    { plate: 15, label: '15 (max)',    pileLbs: 165, pileKg: 74.8, p1Lbs: 82.5, p1Kg: 37.4, p2Lbs: 165.0, p2Kg: 74.8 }
  ];

  function ftxPlateToKg(plateIdx, mode = '1p') {
    const idx = Math.max(0, Math.min(15, Math.round(Number(plateIdx) || 0)));
    const row = INSPIRE_FTX_PLATES[idx] || INSPIRE_FTX_PLATES[0];
    return mode === '2p' ? row.p2Kg : row.p1Kg;
  }

  function ftxPlateToLbs(plateIdx, mode = '1p') {
    const idx = Math.max(0, Math.min(15, Math.round(Number(plateIdx) || 0)));
    const row = INSPIRE_FTX_PLATES[idx] || INSPIRE_FTX_PLATES[0];
    return mode === '2p' ? row.p2Lbs : row.p1Lbs;
  }

  function kgToNearestFtxPlate(kg, mode = '1p') {
    const val = Number(kg) || 0;
    let best = INSPIRE_FTX_PLATES[0];
    let minDiff = Infinity;
    for (const row of INSPIRE_FTX_PLATES) {
      const target = mode === '2p' ? row.p2Kg : row.p1Kg;
      const d = Math.abs(val - target);
      if (d < minDiff) { minDiff = d; best = row; }
    }
    return best;
  }

  function isCableOrPlateExercise(ex) {
    if (!ex) return false;
    const eq = getEquipmentById(ex.equipmentId);
    if (eq && (eq.loadType === 'cable' || eq.category === 'Poulies & Câbles')) return true;
    const n = (ex.name || '').toLowerCase();
    return n.includes('poulie') || n.includes('câble') || n.includes('cable') || n.includes('tirage') || n.includes('écarté');
  }

  // ============================================================
  // RÉPLIQUES ÉPIQUES (KRATOS × ARTHUR MORGAN)
  // ============================================================
  const WARRIOR_QUOTES = [
    { speaker: 'KRATOS', text: '« Ne sois pas désolé. Sois meilleur. »' },
    { speaker: 'ARTHUR', text: '« On ne peut pas effacer le passé, partenaire. Mais on peut forger ce qui reste. »' },
    { speaker: 'KRATOS', text: '« La douleur est un outil. Sers-t’en, ou laisse-la te briser. »' },
    { speaker: 'ARTHUR', text: '« Un malinois fidèle, un cheval noir sous la selle, et une barre chargée. Le reste n’est que du bruit. »' },
    { speaker: 'KRATOS', text: '« Le fer ne ment jamais. Il ne connaît ni tes excuses, ni ta fatigue. »' },
    { speaker: 'ARTHUR', text: '« La rédemption se paie comptant, mon vieux. Une répétition lourde à la fois. »' },
    { speaker: 'KRATOS', text: '« Maîtrise ta colère. Fais-en une arme, pas une faiblesse. »' },
    { speaker: 'ARTHUR', text: '« Quand la tempête frappe, tu ne descends pas de Loup. Tu serres les rênes et tu fonces dedans. »' },
    { speaker: 'KRATOS', text: '« Les dieux méprisent ceux qui prient pour des fardeaux légers. Demande des épaules plus larges. »' },
    { speaker: 'ARTHUR', text: '« Stanley ne recule jamais devant un colosse. Alors ne recule pas devant ta dernière série. »' },
    { speaker: 'KRATOS', text: '« Discipline. Répétition. Silence. C’est ainsi qu’on tue les monstres. »' },
    { speaker: 'ARTHUR', text: '« On est tous un peu abîmés, partenaire. Mais tant qu’on se lève pour soulever le fer, on est encore debout. »' },
    { speaker: 'KRATOS', text: '« Chaque cicatrice sur tes mains est une promesse que tu as tenue. »' },
    { speaker: 'ARTHUR', text: '« Le monde appartient à ceux qui restent au bivouac quand les autres rentrent au chaud. »' },
    { speaker: 'KRATOS', text: '« Ta seule vraie bataille est contre l’homme que tu étais hier. Écrase-le. »' },
    { speaker: 'ARTHUR', text: '« Respire l’air froid, serre les dents, et montre-leur de quel bois on est taillé. »' }
  ];

  function getActiveQuote() {
    const idx = typeof ui.quoteIdx === 'number'
      ? (ui.quoteIdx % WARRIOR_QUOTES.length)
      : (new Date().getDate() + (state.workouts?.length || 0)) % WARRIOR_QUOTES.length;
    return WARRIOR_QUOTES[idx];
  }

  function getRandomQuote() {
    return WARRIOR_QUOTES[Math.floor(Math.random() * WARRIOR_QUOTES.length)];
  }

  // ============================================================
  // MEUTE DE LA FORGE : STANLEY (MALINOIS) & LOUP (ÉTALON FULL BLACK)
  // ============================================================
  const STANLEY_RANKS = [
    { minLvl: 1,  title: 'Chiot de Bivouac',   bossDmgPct: 5,  ragePct: 15, lore: 'Stanley veille déjà près des braises. Ses yeux ambre ne quittent jamais ta barre.' },
    { minLvl: 8,  title: 'Pisteur des Cendres', bossDmgPct: 9,  ragePct: 20, lore: 'Il court devant toi dans la neige et flaire les Colosses avant même qu’ils ne rugissent.' },
    { minLvl: 18, title: 'Crocs d’Acier',      bossDmgPct: 14, ragePct: 25, lore: 'Ses mâchoires se referment sur le doute. Quand tu faiblis, son grondement te remet droit.' },
    { minLvl: 30, title: 'Loup de Sparte',     bossDmgPct: 18, ragePct: 30, lore: 'Collier runique au cou, il charge au coude-à-coude avec toi dans la fournaise.' },
    { minLvl: 42, title: 'Cerbère de la Forge', bossDmgPct: 22, ragePct: 35, lore: 'Légende vivante. Même les dieux de fer reculent quand Stanley montre les crocs.' }
  ];

  const LOUP_RANKS = [
    { minLvl: 1,  title: 'Poulain d’Ombre',    xpPct: 6,  honorBonus: 6,  lore: 'Noir comme une nuit sans lune, Loup attend patiemment que tu montes en selle.' },
    { minLvl: 8,  title: 'Cavalier Noir',      xpPct: 11, honorBonus: 10, lore: 'Ses sabots martèlent la boue gelée : tant que tu avances, la tempête ne t’aura pas.' },
    { minLvl: 18, title: 'Étalon de Tempête',  xpPct: 16, honorBonus: 14, lore: 'Loup fend l’orage sans broncher. Sa régularité forge ta discipline jour après jour.' },
    { minLvl: 30, title: 'Destrier de l’Ouest', xpPct: 20, honorBonus: 18, lore: 'Harnais de cuir et d’acier : Arthur lui-même aurait salué un compagnon pareil.' },
    { minLvl: 42, title: 'Ombre Immortelle',   xpPct: 25, honorBonus: 22, lore: 'Crinière de braise et sabots de tonnerre. Ensemble, vous chevauchez vers le Panthéon.' }
  ];

  function getPackCompanionsInfo() {
    let hardSets = 0, totalPRs = 0, legCardioSets = 0;
    for (const wk of state.workouts || []) {
      for (const e of wk.exercises || []) {
        const ex = getExerciseById(e.exerciseId);
        const done = (e.sets || []).filter(s => s.done !== false);
        totalPRs += done.filter(s => s.isPR).length;
        if (!ex) continue;
        if (['Pectoraux', 'Dos', 'Abdos & Lombaires'].includes(ex.muscle)) hardSets += done.length;
        if (['Jambes', 'Cardio'].includes(ex.muscle)) legCardioSets += done.length;
      }
    }
    const wkCount = (state.workouts || []).length;
    // 1-year realistic progression curve (Lv 1 -> 50 over ~1 year of real training)
    const stanleyXp = Math.round(hardSets * 4 + totalPRs * 24);
    const stanleyLvl = Math.min(50, Math.floor(Math.sqrt(stanleyXp / 18)) + 1);
    const sCurF = Math.pow(stanleyLvl - 1, 2) * 18, sNextF = Math.pow(stanleyLvl, 2) * 18;
    const stanleyPct = stanleyLvl >= 50 ? 100 : Math.min(100, Math.round(((stanleyXp - sCurF) / Math.max(1, sNextF - sCurF)) * 100));
    let stanleyRank = STANLEY_RANKS[0];
    for (const r of STANLEY_RANKS) if (stanleyLvl >= r.minLvl) stanleyRank = r;

    const loupXp = Math.round(wkCount * 22 + legCardioSets * 5);
    const loupLvl = Math.min(50, Math.floor(Math.sqrt(loupXp / 18)) + 1);
    const lCurF = Math.pow(loupLvl - 1, 2) * 18, lNextF = Math.pow(loupLvl, 2) * 18;
    const loupPct = loupLvl >= 50 ? 100 : Math.min(100, Math.round(((loupXp - lCurF) / Math.max(1, lNextF - lCurF)) * 100));
    let loupRank = LOUP_RANKS[0];
    for (const r of LOUP_RANKS) if (loupLvl >= r.minLvl) loupRank = r;

    return {
      stanley: { name: 'Stanley', species: 'Malinois de Guerre', level: stanleyLvl, xp: stanleyXp, pct: stanleyPct, rank: stanleyRank },
      loup: { name: 'Loup', species: 'Étalon Full Black', level: loupLvl, xp: loupXp, pct: loupPct, rank: loupRank }
    };
  }

  function renderStanleySVG(level = 1, sizePx = 68) {
    const elite = level >= 18;
    const legend = level >= 35;
    const border = legend ? '#dc2626' : (elite ? '#f97316' : 'rgba(249,115,22,0.55)');
    return `
      <div class="shrink-0" style="width:${sizePx}px;height:${sizePx}px;border-radius:12px;overflow:hidden;border:2px solid ${border};box-shadow:0 4px 14px rgba(0,0,0,0.55);background:#09090b;">
        <img src="./assets/stanley.jpg?v=13" alt="Stanley le Malinois" style="width:100%;height:100%;object-fit:cover;display:block;" loading="lazy" />
      </div>
    `;
  }

  function renderLoupSVG(level = 1, sizePx = 68) {
    const elite = level >= 18;
    const legend = level >= 35;
    const border = legend ? '#f59e0b' : (elite ? '#cbd5e1' : 'rgba(148,163,184,0.45)');
    return `
      <div class="shrink-0" style="width:${sizePx}px;height:${sizePx}px;border-radius:12px;overflow:hidden;border:2px solid ${border};box-shadow:0 4px 14px rgba(0,0,0,0.55);background:#09090b;">
        <img src="./assets/loup.jpg?v=13" alt="Loup l’étalon noir" style="width:100%;height:100%;object-fit:cover;display:block;" loading="lazy" />
      </div>
    `;
  }

  // ============================================================
  // GUERRIER MANGA-SEINEN (BERSERK × KRATOS × ARTHUR MORGAN) — 5 PALIERS HD
  // ============================================================
  const WARRIOR_TIERS = [
    { stage: 1, minLvl: 1,  minScore: 0,  img: './assets/warrior-1.jpg?v=19', title: 'Débutant (Bronze)',     quote: '« Tout commence par la première barre. Le chemin est long, mais tu avances. »', color: '#94a3b8' },
    { stage: 2, minLvl: 15, minScore: 28, img: './assets/warrior-2.jpg?v=19', title: 'Athlète (Argent)',      quote: '« Les premières formes apparaissent : la régularité paie toujours. »', color: '#cbd5e1' },
    { stage: 3, minLvl: 35, minScore: 46, img: './assets/warrior-3.jpg?v=19', title: 'Solide (Or)',           quote: '« Épaules plus larges, charges plus lourdes : le physique naturel prend forme. »', color: '#f59e0b' },
    { stage: 4, minLvl: 60, minScore: 64, img: './assets/warrior-4.jpg?v=19', title: 'Vétéran (Plat/Dia)',    quote: '« Des mois de surcharge progressive gravés dans la densité musculaire. »', color: '#f97316' },
    { stage: 5, minLvl: 85, minScore: 80, img: './assets/warrior-5.jpg?v=19', title: 'Légende (Maître+)',     quote: '« Un physique naturel forgé sur la durée. Rien ne t’a été donné. »', color: '#fbbf24' }
  ];

  function getWarriorTier(level) {
    let cur = WARRIOR_TIERS[0];
    for (const t of WARRIOR_TIERS) if (level >= t.minLvl) cur = t;
    return cur;
  }

  function getWarriorTierByScore(physiqueScore) {
    let cur = WARRIOR_TIERS[0];
    for (const t of WARRIOR_TIERS) if (physiqueScore >= t.minScore) cur = t;
    return cur;
  }

  function renderWarriorSVG(stats, level = 1, sizePx = 148, tierOverride = null) {
    const tier = tierOverride || getWarriorTier(level);
    const h = Math.round(sizePx * 1.32);
    return `
      <div class="shrink-0" style="width:${sizePx}px;height:${h}px;border-radius:14px;overflow:hidden;border:2px solid ${tier.color};box-shadow:0 8px 24px rgba(0,0,0,0.65), 0 0 18px ${tier.color}33;background:#09090b;position:relative;">
        <img src="${tier.img}" alt="Guerrier ${esc(tier.title)}" style="width:100%;height:100%;object-fit:cover;object-position:top center;display:block;" />
        <span style="position:absolute;bottom:6px;left:6px;background:rgba(9,9,11,0.86);color:${tier.color};font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;border:1px solid ${tier.color}66;">STADE ${tier.stage}/5</span>
      </div>
    `;
  }

  function openRenameWarriorModal() {
    const cur = (state.rpg?.companionNickname || '').trim();
    openModal('✏️ Nommer ton Guerrier', `
      <form id="rename-warrior-form" class="stack-3">
        <div class="text-xs muted">Donne un nom de légende à ton Guerrier (il apparaîtra sur ton QG, tes victoires et ton Carnet de Fer).</div>
        <input name="warriorName" type="text" maxlength="24" required value="${esc(cur)}" placeholder="Ex : Ben, Kratos, Arthur, Ragnar..." class="input-field" />
        <div class="flex justify-end gap-2">
          <button type="button" data-action="close-modal" class="btn-secondary px-3 py-2 text-xs">Annuler</button>
          <button type="submit" class="btn-primary px-4 py-2 text-xs">Graver le nom ⚔️</button>
        </div>
      </form>
    `);
  }

  const STANLEY_LORE_CHAPTERS = [
    { minLvl: 1, title: 'Chap. I — Le Chiot de la Carrière', text: 'Trouvé près d’un tas de ferraille par une nuit de gel. Quand tu as levé ta première barre, il n’a pas bougé d’un centimètre : il a juste posé son menton sur tes chaussures.' },
    { minLvl: 5, title: 'Chap. II — Les Crocs dans la Brume', text: 'Il sent les coups de mou avant toi. Dès que tu veux sauter la dernière répétition, Stanley fixe la barre et gronde bas — comme pour dire : « Finis ce que t’as commencé. »' },
    { minLvl: 10, title: 'Chap. III — Gardien des Cendres', text: 'Ses épaules sont devenues aussi dures que le granit. Face aux colosses, il charge le premier sans jamais jeter un regard en arrière.' },
    { minLvl: 20, title: 'Chap. IV — Le Loup de Sparte', text: 'Plus un simple chien de garde : une légende vivante des montagnes. Partout où vous passez, son aboiement annonce que la barre va plier.' }
  ];

  const LOUP_LORE_CHAPTERS = [
    { minLvl: 1, title: 'Chap. I — L’Étalon d’Obsidienne', text: 'Personne n’osait monter ce cheval noir comme la nuit. Le jour où tu as posé ta main sur son encolure, il a soufflé une fois et accepté le mors.' },
    { minLvl: 5, title: 'Chap. II — Sabots dans l’Orage', text: 'Sous la pluie glaciale des Quais Noirs, Loup n’a jamais ralenti. Il porte tes cicatrices, tes sangles et tes serments sans plier les jarrets.' },
    { minLvl: 10, title: 'Chap. III — Fendeur de Cimes', text: 'Dans la neige jusqu’au poitrail, il ouvre la piste vers les sommets. Les autres chevaux reculent devant la foudre ; Loup galope droit dedans.' },
    { minLvl: 20, title: 'Chap. IV — Monture du Dieu de Fer', text: 'Noir comme le basalte, calme comme la mort. Tant que tu es en selle sur Loup, aucune route n’est trop longue et aucun colosse n’est hors de portée.' }
  ];

  function openPackModal() {
    const pack = getPackCompanionsInfo();
    const st = pack.stanley, lp = pack.loup;
    openModal('🐺🐎 LA MEUTE DE LA FORGE — STANLEY & LOUP', `
      <div class="stack-3">
        <div class="journal-box text-xs">
          « Un guerrier peut tomber seul dans le froid. Mais avec un malinois qui garde ses arrières et un étalon noir qui fend l’orage, aucun colosse ne tient debout. »
        </div>

        <!-- STANLEY -->
        <div class="surface-subtle p-3 stack-2" style="border-color:rgba(249,115,22,0.5);">
          <div class="flex items-center gap-3">
            ${renderStanleySVG(st.level, 82)}
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <strong class="text-sm">🐺 STANLEY</strong>
                <span class="badge badge-primary">Niv. ${st.level}/50</span>
              </div>
              <div class="text-xs font-semibold text-primary mt-0-5">${esc(st.rank.title)} · Malinois de Guerre</div>
              <div class="text-xs muted mt-1">${esc(st.rank.lore)}</div>
            </div>
          </div>
          <div class="bar-track bar-track-sm"><div class="bar-fill" style="width:${st.pct}%;background:#f97316;"></div></div>
          <div class="flex flex-wrap gap-1-5 text-xs">
            <span class="badge badge-success">⚔️ +${st.rank.bossDmgPct}% Dégâts Colosses</span>
            <span class="badge badge-primary">🔥 +${st.rank.ragePct}% Charge Fureur de Sparte</span>
          </div>
          <div class="text-xs muted">Progresse avec tes séries <strong>HARD (Pecs, Dos, Abdos)</strong> et tes <strong>PR Critiques</strong>.</div>
          <div class="divider-t pt-2 stack-1-5">
            <div class="text-xs font-bold text-primary">📖 Chroniques de Stanley</div>
            ${STANLEY_LORE_CHAPTERS.map(c => {
              const unlocked = st.level >= c.minLvl;
              return `<div class="text-xs" style="opacity:${unlocked ? '1' : '0.45'};"><strong>${unlocked ? '🔓' : '🔒'} ${esc(c.title)}</strong> ${unlocked ? `<div class="muted mt-0-5">${esc(c.text)}</div>` : `<span class="muted">(Niv. ${c.minLvl})</span>`}</div>`;
            }).join('')}
          </div>
        </div>

        <!-- LOUP -->
        <div class="surface-subtle p-3 stack-2" style="border-color:rgba(148,163,184,0.45);">
          <div class="flex items-center gap-3">
            ${renderLoupSVG(lp.level, 82)}
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <strong class="text-sm">🐎 LOUP</strong>
                <span class="badge" style="background:#334155;color:#f8fafc;">Niv. ${lp.level}/50</span>
              </div>
              <div class="text-xs font-semibold mt-0-5" style="color:#cbd5e1;">${esc(lp.rank.title)} · Étalon Full Black</div>
              <div class="text-xs muted mt-1">${esc(lp.rank.lore)}</div>
            </div>
          </div>
          <div class="bar-track bar-track-sm"><div class="bar-fill" style="width:${lp.pct}%;background:#94a3b8;"></div></div>
          <div class="flex flex-wrap gap-1-5 text-xs">
            <span class="badge badge-success">✨ +${lp.rank.xpPct}% XP de Guerre</span>
            <span class="badge">🤠 +${lp.rank.honorBonus} Honneur RDR2</span>
          </div>
          <div class="text-xs muted">Progresse avec ta <strong>régularité (séances terminées)</strong> et tes séances <strong>Jambes / Cardio</strong>.</div>
          <div class="divider-t pt-2 stack-1-5">
            <div class="text-xs font-bold" style="color:#cbd5e1;">📖 Chroniques de Loup</div>
            ${LOUP_LORE_CHAPTERS.map(c => {
              const unlocked = lp.level >= c.minLvl;
              return `<div class="text-xs" style="opacity:${unlocked ? '1' : '0.45'};"><strong>${unlocked ? '🔓' : '🔒'} ${esc(c.title)}</strong> ${unlocked ? `<div class="muted mt-0-5">${esc(c.text)}</div>` : `<span class="muted">(Niv. ${c.minLvl})</span>`}</div>`;
            }).join('')}
          </div>
        </div>

        <button data-action="close-modal" class="btn-secondary w-full py-2 text-xs">Retour au QG</button>
      </div>
    `);
  }

  function openFtxTableModal() {
    openModal('📐 Table Inspire FTX — Plaques 0–15 (Ratio 2:1)', `
      <div class="stack-3">
        <div class="text-xs muted">
          Correspondance exacte de ton <strong>Inspire FTX</strong> (chariot 15 lbs + plaques de 10 lbs). En séance, choisis directement le <strong>N° de plaque (1P ou 2P)</strong> : l’appli convertit automatiquement en <strong>kg réels</strong> pour ton 1RM et ton Ranked Natty !
        </div>
        <div style="overflow-x:auto;">
          <table style="width:100%;border-collapse:collapse;font-size:11.5px;" class="tabular-nums">
            <thead>
              <tr style="border-bottom:1px solid var(--border);text-align:left;">
                <th style="padding:6px 4px;">Plaque</th>
                <th style="padding:6px 4px;">Pile (kg)</th>
                <th style="padding:6px 4px;color:var(--primary);">1 Poulie (kg)</th>
                <th style="padding:6px 4px;color:var(--success);">2 Poulies (kg)</th>
              </tr>
            </thead>
            <tbody>
              ${INSPIRE_FTX_PLATES.map(r => `
                <tr style="border-bottom:1px solid var(--border);">
                  <td style="padding:5px 4px;font-weight:700;">#${r.plate}${r.plate === 0 ? ' (chariot)' : r.plate === 15 ? ' (max)' : ''}</td>
                  <td style="padding:5px 4px;" class="muted">${r.pileKg} kg (${r.pileLbs} lbs)</td>
                  <td style="padding:5px 4px;font-weight:700;color:var(--primary);">${r.p1Kg} kg (${r.p1Lbs} lbs)</td>
                  <td style="padding:5px 4px;font-weight:700;color:var(--success);">${r.p2Kg} kg (${r.p2Lbs} lbs)</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <button data-action="close-modal" class="btn-secondary w-full py-2 text-xs">Fermer</button>
      </div>
    `);
  }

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

  const DEX = window.FORGE_POKEDEX || { POKEDEX: [], POKEDEX_MAP: {}, TYPE_META: {}, getTypeEffectiveness: () => 1 };
  const getPoke = (id) => DEX.POKEDEX_MAP[Number(id)] || DEX.POKEDEX_MAP[4] || { id: 4, numStr: '0004', name: 'Salamèche', types: ['Feu'], color: '#f97316', accent: '#facc15', icon: '🔥', muscle: 'Pectoraux', evoTo: 5, evoLvl: 6, rarity: 'starter', rarityLabel: 'Starter', rarityCls: 'rarity-starter', catchRate: 0.55, passiveBonus: 0.08, passiveText: '+8 % dégâts Pectoraux', artUrl: '' };

  function renderPokemonArt(pokeId, sizePx = 104, extraClass = '', forceShiny = null) {
    const p = getPoke(pokeId);
    const isShiny = forceShiny !== null ? !!forceShiny : !!(state?.rpg?.roster?.[Number(pokeId)]?.shiny);
    const srcUrl = (isShiny && p.shinyArtUrl) ? p.shinyArtUrl : p.artUrl;
    const shinyCls = isShiny ? 'shiny-aura' : '';
    if (Number(pokeId) === 150) {
      return `
        <div class="poke-art-wrap ${shinyCls} ${extraClass} shrink-0" style="width:${sizePx}px;height:${sizePx}px;--poke-glow:${p.color};">
          <img src="${srcUrl}" alt="${esc(p.name)}" width="${sizePx}" height="${sizePx}" loading="lazy" class="poke-art-img creature-float"
            onerror="this.style.display='none';this.nextElementSibling.style.display='block';" />
          <div style="display:none;">${renderCompanionSVG('mewtwo', 3, sizePx)}</div>
        </div>
      `;
    }
    return `
      <div class="poke-art-wrap ${shinyCls} ${extraClass} shrink-0" style="width:${sizePx}px;height:${sizePx}px;--poke-glow:${p.color};">
        <img src="${srcUrl}" alt="${esc(p.name)}" width="${sizePx}" height="${sizePx}" loading="lazy" class="poke-art-img creature-float"
          onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" />
        <div class="poke-art-fallback" style="display:none;width:${sizePx}px;height:${sizePx}px;border-color:${p.color};">
          <span style="font-size:${Math.round(sizePx * 0.36)}px;">${p.icon}</span>
          <span style="font-size:11px;font-weight:700;">#${p.numStr}</span>
        </div>
      </div>
    `;
  }

  function calcPokeLevelFromXP(xp) {
    const lvl = Math.min(100, Math.max(1, Math.floor(Math.sqrt((Number(xp) || 0) / 18)) + 1));
    const currFloor = Math.pow(lvl - 1, 2) * 18;
    const nextFloor = Math.pow(lvl, 2) * 18;
    const pct = lvl >= 100 ? 100 : Math.min(100, Math.round((((Number(xp) || 0) - currFloor) / Math.max(1, nextFloor - currFloor)) * 100));
    return { level: lvl, pct, toNext: lvl >= 100 ? 0 : Math.max(0, nextFloor - (Number(xp) || 0)) };
  }

  function xpForPokeLevel(lvl) {
    return Math.pow(Math.max(1, Number(lvl) || 1) - 1, 2) * 18;
  }

  function createDefaultRpg(starterId = null) {
    if (starterId && DEX.POKEDEX_MAP[Number(starterId)]) {
      const sid = Number(starterId);
      return {
        species: 'pyrox',
        companionNickname: '',
        activeId: sid,
        team: [sid],
        roster: {
          [sid]: { id: sid, xp: xpForPokeLevel(5), caughtAt: new Date().toISOString(), nickname: '', shiny: false }
        },
        starterChosen: sid,
        pokedollars: 600,
        balls: { forge: 5, super: 0, hyper: 0, master: 0 },
        raidCharges: 0,
        claimedBounties: {},
        seasonBest: {},
        leagueCleared: [],
        reminderTime: '18:00',
        reminderDays: 'daily',
        mewtwo: { hp: 50000, maxHp: 50000, defeatedCount: 0, captured: false, attempts: 0 }
      };
    }
    return {
      species: 'pyrox',
      companionNickname: '',
      activeId: 4,
      team: [4, 7, 1],
      roster: {
        4: { id: 4, xp: xpForPokeLevel(9), caughtAt: isoDaysAgo(14), nickname: '', shiny: false },
        7: { id: 7, xp: xpForPokeLevel(7), caughtAt: isoDaysAgo(14), nickname: '', shiny: false },
        1: { id: 1, xp: xpForPokeLevel(7), caughtAt: isoDaysAgo(14), nickname: '', shiny: false }
      },
      pokedollars: 1200,
      balls: { forge: 5, super: 1, hyper: 0, master: 0 },
      raidCharges: 1,
      claimedBounties: {},
      seasonBest: {},
      leagueCleared: [],
      reminderTime: '18:00',
      reminderDays: 'daily',
      mewtwo: { hp: 50000, maxHp: 50000, defeatedCount: 0, captured: false, attempts: 0 }
    };
  }

  function ensureRpgDefaults(st) {
    if (!st.rpg || typeof st.rpg !== 'object') st.rpg = createDefaultRpg();
    if (typeof st.rpg.companionNickname !== 'string') st.rpg.companionNickname = '';
    if (typeof st.rpg.bonusXp !== 'number' || Number.isNaN(st.rpg.bonusXp)) st.rpg.bonusXp = 0;
    if (!st.rpg.claimedBounties || typeof st.rpg.claimedBounties !== 'object') st.rpg.claimedBounties = {};
    if (!st.rpg.claimedMyths || typeof st.rpg.claimedMyths !== 'object') st.rpg.claimedMyths = {};
    if (!st.rpg.storyChoices || typeof st.rpg.storyChoices !== 'object') st.rpg.storyChoices = {};
    if (!st.rpg.seasonBest || typeof st.rpg.seasonBest !== 'object') st.rpg.seasonBest = {};
    if (!Array.isArray(st.rpg.leagueCleared)) st.rpg.leagueCleared = [];
    if (!st.rpg.reminderTime) st.rpg.reminderTime = '18:00';
    if (!st.rpg.reminderDays) st.rpg.reminderDays = 'daily';
  }

  // ============================================================
  // v6 ENGINE: DISCIPLINE STREAK, HONOR (RDR2), SPARTAN RAGE (GoW),
  // WEEKLY WANTED BOUNTIES, SHINY RATE, LEAGUE & .ICS REMINDERS
  // ============================================================
  function getCurrentWeekKey() {
    const d = new Date();
    const first = new Date(d.getFullYear(), 0, 1);
    const wk = Math.ceil((((d - first) / 86400000) + first.getDay() + 1) / 7);
    return `${d.getFullYear()}-W${String(wk).padStart(2, '0')}`;
  }

  function getCurrentMonthKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function computeDisciplineInfo() {
    const wks = [...(state.workouts || [])].sort((a, b) => new Date(b.date) - new Date(a.date));
    const lastWk = wks[0] || null;
    const hoursSinceLast = lastWk ? (Date.now() - new Date(lastWk.date).getTime()) / 3600000 : 999;

    // Count active streak days with 1 rest-day grace shield
    const daySet = new Set(wks.map(w => dateKey(w.date)));
    let streak = 0;
    let graceUsed = false;
    const today = new Date();
    for (let i = 0; i < 90; i++) {
      const d = new Date(today.getTime() - i * 86400000);
      const k = dateKey(d.toISOString());
      if (daySet.has(k)) {
        streak++;
      } else if (i === 0) {
        continue; // Today not yet trained, don't break streak yet
      } else if (!graceUsed) {
        graceUsed = true; // 1 Bouclier de Repos actif !
      } else {
        break;
      }
    }

    const wks14d = wks.filter(w => (Date.now() - new Date(w.date).getTime()) <= 14 * 86400000);
    let prs14d = 0;
    for (const w of wks14d) for (const e of w.exercises || []) for (const s of e.sets || []) if (s.isPR) prs14d++;
    const bountiesClaimed = Object.keys(state.rpg?.claimedBounties || {}).length;
    const choiceHonor = Object.values(state.rpg?.storyChoices || {}).reduce((acc, c) => acc + (Number(c.honorDelta) || 0), 0);
    const honor = Math.min(100, Math.max(5, 25 + wks14d.length * 7 + prs14d * 4 + bountiesClaimed * 5 + Math.min(20, streak * 2) + choiceHonor));
    const honorTitle = honor >= 90 ? 'Légende de la Forge' : honor >= 70 ? 'Justicier du Fer' : honor >= 45 ? 'Hors-la-Loi Discipliné' : 'Errant des Cendres';

    const shinyRate = Math.min(0.18, 0.05 + (streak >= 14 ? 0.06 : streak >= 7 ? 0.04 : streak >= 3 ? 0.02 : 0) + (honor >= 80 ? 0.03 : 0));
    const xpStreakBonus = streak >= 30 ? 0.20 : streak >= 14 ? 0.15 : streak >= 7 ? 0.10 : streak >= 3 ? 0.05 : 0;
    const streakInDanger = wks.length > 0 && hoursSinceLast >= 28 && hoursSinceLast < 72;

    return { streak, graceShieldReady: !graceUsed, hoursSinceLast, streakInDanger, honor, honorTitle, shinyRate, xpStreakBonus };
  }

  function getWeeklyBounties() {
    const wkKey = getCurrentWeekKey();
    const since = getWeekStart(new Date()).getTime();
    const recent = (state.workouts || []).filter(w => new Date(w.date).getTime() >= since);
    const mSets = getMuscleSetsLast7Days();
    const pecsDosSets = (mSets['Pectoraux'] || 0) + (mSets['Dos'] || 0);
    let prs = 0;
    for (const w of recent) for (const e of w.exercises || []) for (const s of e.sets || []) if (s.isPR) prs++;

    const list = [
      {
        id: `${wkKey}_b1`, title: 'WANTED : Le Forgeron du Torse',
        desc: 'Valider 15 séries Pecs ou Dos (Lun–Dim)',
        current: pecsDosSets, target: 15, unit: 'séries',
        rewardText: '+400 XP de Guerre',
        reward: { xp: 400 }
      },
      {
        id: `${wkKey}_b2`, title: 'WANTED : Chasseur de Records',
        desc: 'Décrocher 2 PR Critiques cette semaine (Lun–Dim)',
        current: prs, target: 2, unit: 'PR',
        rewardText: '+500 XP de Guerre',
        reward: { xp: 500 }
      },
      {
        id: `${wkKey}_b3`, title: 'WANTED : Sans Excuse',
        desc: 'Terminer 4 séances cette semaine (Lun–Dim)',
        current: recent.length, target: 4, unit: 'séances',
        rewardText: '+600 XP de Guerre',
        reward: { xp: 600 }
      }
    ];
    return list.map(b => ({
      ...b,
      pct: Math.min(100, Math.round((b.current / b.target) * 100)),
      done: b.current >= b.target,
      claimed: !!(state.rpg?.claimedBounties?.[b.id])
    }));
  }

  function claimWeeklyBounty(bountyId) {
    const b = getWeeklyBounties().find(x => x.id === bountyId);
    if (!b || !b.done || b.claimed) return;
    state.rpg.claimedBounties[b.id] = new Date().toISOString();
    state.rpg.bonusXp = (state.rpg.bonusXp || 0) + (b.reward.xp || 400);
    persist();
    playSound('crit');
    showToast(`🤠 Prime WANTED encaissée ! ${b.rewardText}`, 'success');
    render();
  }

  // 4 LEGENDARY MYTH HUNTS (God of War Valkyries × RDR2 Legendary Beasts)
  function getMythHunts() {
    const wks = state.workouts || [];
    const sinceWeek = getWeekStart(new Date()).getTime();
    const recent7 = wks.filter(w => new Date(w.date).getTime() >= sinceWeek);
    const vol7 = Math.round(recent7.reduce((a, w) => a + getWorkoutVolume(w), 0));
    const totalVol = Math.round(wks.reduce((a, w) => a + getWorkoutVolume(w), 0));
    let prs7 = 0;
    for (const w of recent7) for (const e of w.exercises || []) for (const s of e.sets || []) if (s.isPR) prs7++;
    const disc = computeDisciplineInfo();

    const hunts = [
      {
        id: 'myth_grizzly', icon: '🐻', title: 'Le Grizzly d’Acier', subtitle: 'Bête Légendaire · Vallée Nord',
        lore: 'Une montagne de fourrure grise et de cicatrices qui rôde près des sapins gelés. Stanley a flairé sa piste. Seul un tonnage massif sur la semaine peut le faire tomber.',
        reqLabel: 'Soulever 15 000 kg cette semaine (Lun–Dim)',
        current: vol7, target: 15000, unit: 'kg', xpReward: 800, trophy: 'Griffe d’Acier'
      },
      {
        id: 'myth_valkyrie', icon: '🪽', title: 'Sigrún, Valkyrie des Cendres', subtitle: 'Épreuve de Sparte · Cimes Rouges',
        lore: 'Ses ailes de métal tranchent la brume. Elle ne s’incline que devant ceux qui brisent leurs propres limites semaine après semaine.',
        reqLabel: 'Décrocher 3 PR Critiques cette semaine (Lun–Dim)',
        current: prs7, target: 3, unit: 'PR', xpReward: 950, trophy: 'Plume de Valkyrie'
      },
      {
        id: 'myth_rider', icon: '🐎', title: 'Le Cavalier Sans Nom', subtitle: 'Fantôme de la Piste · Minuit',
        lore: 'Il galope sans jamais dormir dans la tempête. Seule une discipline implacable jour après jour force Loup à le dépasser.',
        reqLabel: 'Atteindre une flamme de 7 jours d’affilée',
        current: disc.streak, target: 7, unit: 'j', xpReward: 1100, trophy: 'Éperons d’Obsidienne'
      },
      {
        id: 'myth_titan', icon: '🗿', title: 'L’Ombre du Titan', subtitle: 'Colosse Secret · Abîmes de Fonte',
        lore: 'Un vestige des premiers dieux du fer. Il ne s’éveille qu’une fois cent tonnes déplacées à la seule force de tes bras.',
        reqLabel: 'Cumuler 100 000 kg (100 tonnes) à vie',
        current: totalVol, target: 100000, unit: 'kg', xpReward: 1600, trophy: 'Sceau du Titan'
      }
    ];
    return hunts.map(h => ({
      ...h,
      pct: Math.min(100, Math.round((h.current / h.target) * 100)),
      done: h.current >= h.target,
      claimed: !!(state.rpg?.claimedMyths?.[h.id])
    }));
  }

  function claimMythHunt(mythId) {
    const m = getMythHunts().find(x => x.id === mythId);
    if (!m || !m.done || m.claimed) return;
    if (!state.rpg.claimedMyths) state.rpg.claimedMyths = {};
    state.rpg.claimedMyths[m.id] = new Date().toISOString();
    state.rpg.bonusXp = (state.rpg.bonusXp || 0) + m.xpReward;
    persist();
    playSound('crit');
    showToast(`🏆 Chasse Légendaire validée : ${m.trophy} ! +${m.xpReward} XP`, 'success');
    render();
  }

  // 16 WARRIOR ACHIEVEMENTS (HAUTS FAITS DE FER)
  function getWarriorAchievements() {
    const wks = state.workouts || [];
    const totalVol = Math.round(wks.reduce((a, w) => a + getWorkoutVolume(w), 0));
    let pecsSets = 0, dosSets = 0, coreLegsSets = 0, totalPRs = 0;
    for (const w of wks) {
      for (const e of w.exercises || []) {
        const ex = getExerciseById(e.exerciseId);
        const done = (e.sets || []).filter(s => s.done !== false);
        totalPRs += done.filter(s => s.isPR).length;
        if (!ex) continue;
        if (ex.muscle === 'Pectoraux') pecsSets += done.length;
        else if (ex.muscle === 'Dos') dosSets += done.length;
        else if (ex.muscle === 'Abdos & Lombaires' || ex.muscle === 'Jambes') coreLegsSets += done.length;
      }
    }
    const camp = getCampaignProgress();
    const pack = getPackCompanionsInfo();
    const disc = computeDisciplineInfo();
    const choicesCount = Object.keys(state.rpg?.storyChoices || {}).length;
    const photosCount = (state.progressPhotos || []).length;

    const list = [
      { id: 'ach_1', icon: '🩸', title: 'Premier Sang', desc: 'Terminer 1 séance complète', done: wks.length >= 1 },
      { id: 'ach_2', icon: '🔥', title: 'Forge Allumée', desc: 'Terminer 10 séances', done: wks.length >= 10 },
      { id: 'ach_3', icon: '⚒️', title: 'Vétéran du Fer', desc: 'Terminer 50 séances', done: wks.length >= 50 },
      { id: 'ach_4', icon: '👑', title: 'Centurion Natty', desc: 'Terminer 100 séances', done: wks.length >= 100 },
      { id: 'ach_5', icon: '🛡️', title: 'Torse d’Acier', desc: 'Valider 60 séries Pectoraux', done: pecsSets >= 60 },
      { id: 'ach_6', icon: '🦅', title: 'Ailes de Titan', desc: 'Valider 60 séries Dos', done: dosSets >= 60 },
      { id: 'ach_7', icon: '🧱', title: 'Tronc de Granit', desc: 'Valider 60 séries Abdos & Jambes', done: coreLegsSets >= 60 },
      { id: 'ach_8', icon: '⚡', title: 'Briseur de Limites', desc: 'Décrocher 10 PR Critiques', done: totalPRs >= 10 },
      { id: 'ach_9', icon: '🏋️', title: 'Dix Tonnes', desc: 'Soulever 10 000 kg cumulés', done: totalVol >= 10000 },
      { id: 'ach_10', icon: '🌋', title: 'Cent Tonnes', desc: 'Soulever 100 000 kg cumulés', done: totalVol >= 100000 },
      { id: 'ach_11', icon: '🐺', title: 'Meute Soudée', desc: 'Stanley & Loup Niv. 5+', done: pack.stanley.level >= 5 && pack.loup.level >= 5 },
      { id: 'ach_12', icon: '🤠', title: 'Parole d’Honneur', desc: 'Atteindre 80+ d’Honneur RDR2', done: disc.honor >= 80 },
      { id: 'ach_13', icon: '📖', title: 'Écrivain de Sang', desc: 'Faire 1 choix moral au campement', done: choicesCount >= 1 },
      { id: 'ach_14', icon: '📸', title: 'Miroir de Vérité', desc: 'Ajouter 3 photos d’évolution', done: photosCount >= 3 },
      { id: 'ach_15', icon: '🪨', title: 'Tueur de Colosse', desc: 'Abattre le 1er Colosse (KRAAG)', done: camp.defeatedCount >= 1 },
      { id: 'ach_16', icon: '⚡', title: 'Dieu de la Fonte', desc: 'Réunir les 8 Sceaux', done: camp.defeatedCount >= 8 }
    ];
    return list;
  }

  function getSpartanRageInfo() {
    const aw = state.activeWorkout;
    if (!aw) return { pct: 0, ready: false, active: false, secsLeft: 0, megaForge: false };
    let setsDone = 0, prs = 0;
    for (const e of aw.exercises || []) for (const s of e.sets || []) if (s.done) { setsDone++; if (s.isPR) prs++; }
    const pack = getPackCompanionsInfo();
    const stanleyRageMult = 1 + (pack.stanley.rank.ragePct || 0) / 100;
    const rawRage = aw.rageUsedCount ? Math.max(0, (setsDone - aw.rageUsedAtSets) * 18 + prs * 25) : (setsDone * 16 + prs * 30);
    const ragePct = Math.min(100, Math.round(rawRage * stanleyRageMult));
    const secsLeft = aw.spartanRageUntil ? Math.max(0, Math.ceil((aw.spartanRageUntil - Date.now()) / 1000)) : 0;
    const active = secsLeft > 0;
    const megaForge = prs >= 1 || (aw.durationPreset || '').includes('90');
    return { pct: ragePct, ready: ragePct >= 100 && !active, active, secsLeft, megaForge };
  }

  function activateSpartanRage() {
    const aw = state.activeWorkout;
    if (!aw) return;
    let setsDone = 0;
    for (const e of aw.exercises || []) for (const s of e.sets || []) if (s.done) setsDone++;
    aw.spartanRageUntil = Date.now() + 180000; // 3 minutes
    aw.rageUsedCount = (aw.rageUsedCount || 0) + 1;
    aw.rageUsedAtSets = setsDone;
    persist();
    playSound('crit');
    spawnDamagePop('🔥 FUREUR DE SPARTE ×2 !', true);
    showToast('🔥 FUREUR DE SPARTE ACTIVÉE ! Dégâts ×2 pendant 3 min !', 'success');
    render();
  }

  const LEAGUE_MASTERS = [
    { id: 'lg_1', name: 'KAELEN, Lame du Givre', title: 'Conseil des 4 · #1', types: ['Glace', 'Eau'], icon: '❄️', hp: 18000, quote: '« Le froid tue ceux qui hésitent. Montre-moi la chaleur de tes barres. »' },
    { id: 'lg_2', name: 'BRAKUS, Marteau d’Orage', title: 'Conseil des 4 · #2', types: ['Électrik', 'Combat'], icon: '⚡', hp: 22000, quote: '« Tes 8 Badges ne m’impressionnent pas. Encaisse la foudre ! »' },
    { id: 'lg_3', name: 'NYX, Faucheuse d’Ombres', title: 'Conseil des 4 · #3', types: ['Spectre', 'Psy'], icon: '💀', hp: 26000, quote: '« Tout athlète finit par douter. Pas ce soir ? Prouve-le. »' },
    { id: 'lg_4', name: 'DRACONIS, L’Ancien', title: 'Conseil des 4 · #4', types: ['Dragon', 'Feu'], icon: '🐉', hp: 32000, quote: '« Seuls les dragons naturels survivent au sommet. »' },
    { id: 'lg_5', name: 'TON OMBRE NATTY', title: 'MAÎTRE DE LA LIGUE', types: ['Acier', 'Psy'], icon: '👑', hp: 40000, quote: '« Je suis chaque séance que tu as faite… et chaque record que tu dois encore briser. »' }
  ];

  function downloadCalendarICS(timeStr = '18:00', freq = 'daily') {
    const [hh, mm] = (timeStr || '18:00').split(':').map(n => String(Number(n) || 0).padStart(2, '0'));
    const now = new Date();
    const y = now.getFullYear(), m = String(now.getMonth() + 1).padStart(2, '0'), d = String(now.getDate()).padStart(2, '0');
    const rrule = freq === 'weekdays' ? 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' : freq === '6days' ? 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA' : 'RRULE:FREQ=DAILY';
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//FORGE QUEST//Rappel Entrainement//FR',
      'BEGIN:VEVENT',
      `UID:forge-quest-reminder-${Date.now()}@forgequest`,
      `DTSTAMP:${y}${m}${d}T${hh}${mm}00Z`,
      `DTSTART:${y}${m}${d}T${hh}${mm}00`,
      `DTEND:${y}${m}${d}T${String((Number(hh) + 1) % 24).padStart(2, '0')}${mm}00`,
      rrule,
      'SUMMARY:⚔️ FORGE QUEST — Lève-toi et charge la barre !',
      'DESCRIPTION:« Les dieux ne donnent rien à ceux qui supplient. » Ton Pokémon et le Colosse t’attendent sur https://b3nmaz.github.io/forge-quest/',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:⚔️ FORGE QUEST — C’est l’heure de frapper le Boss !',
      'TRIGGER:-PT0M',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'forge-quest-rappel.ics';
    a.click();
    URL.revokeObjectURL(url);
    showToast('📅 Fichier rappel .ics téléchargé ! Ouvre-le pour l’ajouter à ton calendrier.', 'success');
  }

  async function requestLocalNotifPermission() {
    if (typeof Notification === 'undefined') {
      showToast('Utilise le rappel Calendrier .ics juste au-dessus pour iOS/Android !', 'info');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        new Notification('⚔️ FORGE QUEST — Serment activé !', {
          body: '« Ne prie pas pour que la barre soit plus légère. Deviens plus fort. »',
          icon: './icon-192.png'
        });
        showToast('🔔 Notifications activées !', 'success');
      } else {
        showToast('Notifications refusées — utilise le rappel Calendrier .ics !', 'warning');
      }
    } catch {
      showToast('Utilise le rappel Calendrier .ics pour des alertes 100 % fiables !', 'info');
    }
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
    dexSearch: '',
    dexFilter: 'all', // 'all' | 'owned' | 'missing' | type
    huntBiome: 'Pectoraux',
    restTimer: { running: false, remaining: 0, total: 90, intervalId: null },
    elapsedIntervalId: null
  };

  function persist() { saveState(state); }

  // ============================================================
  // RPG ENGINE: 151 POKÉMON, TYPE ADVANTAGES, BIOME CAPTURE & MEWTWO RAID
  // ============================================================
  function getEquipmentById(id) { return state.equipment.find(e => e.id === id); }
  function getExerciseById(id) { return state.exercises.find(e => e.id === id); }
  function getDurationMode(id) { return DURATION_MODES.find(d => d.id === id) || DURATION_MODES[1]; }
  function isExerciseAvailable(ex) { const eq = getEquipmentById(ex.equipmentId); return eq ? !!eq.available : true; }

  function getUnlockedKantoRoutes() {
    const camp = getCampaignProgress();
    const badges = camp.defeatedCount || 0;
    const routes = DEX.KANTO_ROUTES || [];
    return routes.map(r => ({ ...r, unlocked: badges >= r.minBadges }));
  }

  function getRouteStartLevel(routeId) {
    const map = { route_1: 5, route_2: 12, route_3: 20, route_4: 26, route_5: 33, route_6: 40, route_7: 46, route_8: 55 };
    return map[routeId] || 5;
  }

  function pickWildEncounter(preferredPokeId = null, routeId = null) {
    if (preferredPokeId && DEX.POKEDEX_MAP[Number(preferredPokeId)]) return Number(preferredPokeId);
    const owned = state.rpg.roster || {};
    const routes = getUnlockedKantoRoutes();
    const unlockedRoutes = routes.filter(r => r.unlocked);
    const chosen = routes.find(r => r.id === routeId && r.unlocked)
      || unlockedRoutes[unlockedRoutes.length - 1]
      || routes[0];
    if (!chosen) return 16;

    const pool = chosen.ids.map(id => DEX.POKEDEX_MAP[id]).filter(Boolean);
    const uncaptured = pool.filter(p => !owned[p.id]);
    const finalPool = uncaptured.length ? uncaptured : pool;
    if (!finalPool.length) return 16;
    return finalPool[Math.floor(Math.random() * finalPool.length)].id;
  }

  function startNewGameWithStarter(starterId) {
    const sid = Number(starterId) || 4;
    state.workouts = [];
    state.bodyLogs = [];
    state.activeWorkout = null;
    state.settings.isDemoData = false;
    state.rpg = createDefaultRpg(sid);
    stopRestTimer();
    if (ui.elapsedIntervalId) clearInterval(ui.elapsedIntervalId);
    persist();
    closeModal();
    ui.tab = 'adventure';
    render();
    playSound('crit');
    showToast(`⚔️ Nouvelle Partie lancée avec ${getPoke(sid).name} (Niv. 5) — Route 1 !`, 'success');
  }

  function getSportSynergyBonus(pokeId) {
    const p = getPoke(pokeId);
    const sets7d = getMuscleSetsLast7Days();
    const mSets = sets7d[p.muscle] || 0;
    return mSets >= 4 ? 0.05 : 0;
  }

  function getPokedexPassiveBonuses() {
    const roster = state.rpg?.roster || {};
    const ownedIds = Object.keys(roster).map(Number).filter(id => DEX.POKEDEX_MAP[id]);
    let powerPct = 0;
    let shinyCount = 0;
    const rarityPower = { commun: 1, starter: 2, rare: 2, epique: 3, legendaire: 5 };
    for (const id of ownedIds) {
      const p = DEX.POKEDEX_MAP[id];
      const entry = roster[id];
      powerPct += rarityPower[p.rarity] || 1;
      if (entry?.shiny) { powerPct += 2; shinyCount++; }
    }
    const catchBonusPct = Math.min(12, Math.floor(ownedIds.length / 5) * 0.5);
    return { caughtCount: ownedIds.length, powerPct, catchBonusPct, shinyCount };
  }

  function getTrainerCombatProfile() {
    const comp = getCompanionInfo();
    const dex = getPokedexPassiveBonuses();
    const lead = comp.poke;
    const leadIsFinal = !lead.evoTo;
    const leadPowerPct = lead.rarity === 'legendaire' ? 25 : (leadIsFinal ? 20 : 15);
    const leadCatchBonusPct = lead.rarity === 'legendaire' ? 4 : 2;
    const rawStatSum = comp.stats.ATK + comp.stats.DEF + comp.stats.CORE + comp.stats.VIT + comp.stats.TEC;
    const totalPowerMult = 1 + (dex.powerPct + leadPowerPct) / 100;
    const trainerPower = Math.round((40 + comp.level * 12 + rawStatSum * 3.2) * totalPowerMult);
    const trainerMaxHp = Math.round(120 + comp.level * 14 + comp.stats.DEF * 4 + comp.stats.CORE * 3);
    return {
      level: comp.level,
      stats: comp.stats,
      rawStatSum,
      dex,
      lead,
      leadLevel: comp.pokeLevel,
      leadPowerPct,
      leadCatchBonusPct,
      totalPowerMult,
      trainerPower,
      trainerMaxHp
    };
  }

  function getWildPokemonStats(pokeId, isMewtwo = false) {
    const p = getPoke(pokeId);
    const lvl = isMewtwo ? 70 : getRouteStartLevel(ui.huntBiome);
    const rarityMult = { commun: 0.85, starter: 1.05, rare: 1.15, epique: 1.4, legendaire: 1.85 }[p.rarity] || 1.0;
    const wildPower = Math.round((35 + lvl * 11) * rarityMult);
    const wildMaxHp = isMewtwo ? 900 : Math.round((75 + lvl * 14) * rarityMult);
    return { level: lvl, wildPower, wildMaxHp };
  }

  function calcCatchChance(pokeId, ballType, isMewtwoWeakened = false, hpRatio = 1.0) {
    const p = getPoke(pokeId);
    const ball = BALL_TYPES[ballType] || BALL_TYPES.forge;
    if (ballType === 'master') return 1.0;
    const rarityBase = {
      commun: 0.32,
      starter: 0.13,
      rare: 0.14,
      epique: 0.065,
      legendaire: 0.025
    };
    let base = rarityBase[p.rarity] ?? 0.18;
    if (Number(pokeId) === 150) {
      base = state.rpg.mewtwo.hp <= 0 ? 0.05 : (isMewtwoWeakened ? 0.035 : 0.015);
    }
    // Authentic Pokémon weakening multiplier based on remaining HP%
    const hpMult = hpRatio <= 0.20 ? 2.15 : (hpRatio <= 0.50 ? 1.4 : 0.65);
    const trainer = getTrainerCombatProfile();
    const dexCatchBonus = (trainer.dex.catchBonusPct + trainer.leadCatchBonusPct) / 100;
    const synergy = Number(pokeId) === 150 ? 0 : getSportSynergyBonus(pokeId);
    const raw = (base * hpMult + synergy + dexCatchBonus * 0.5) * ball.mult;
    const maxCap = p.rarity === 'legendaire' ? 0.18 : (p.rarity === 'epique' ? 0.38 : (p.rarity === 'rare' || p.rarity === 'starter' ? 0.58 : 0.85));
    return Math.min(maxCap, Math.max(0.02, raw));
  }

  function getBossTypeEffectiveness(pokeId, bossTypes) {
    const p = getPoke(pokeId);
    return DEX.getTypeEffectiveness(p.types, bossTypes || []);
  }

  function calcMewtwoRaidStrike() {
    const trainer = getTrainerCombatProfile();
    const comp = getCompanionInfo();
    const eff = getBossTypeEffectiveness(comp.pokeId, ['Psy']);
    const isCrit = Math.random() < 0.18;
    const baseDmg = (700 + trainer.trainerPower * 2.2) * eff;
    const finalDmg = Math.round(baseDmg * (isCrit ? 1.5 : 1.0));
    const mewtwoHeal = (comp.pokeLevel < 45 || eff < 1) ? 900 : 0;
    const skillName = `Assaut du Dresseur + ${comp.poke.types[0]}`;
    return { dmg: finalDmg, isCrit, eff, mewtwoHeal, skillName, attackerName: `Dresseur & ${comp.displayName}` };
  }

  function awardTeamPokemonXP(baseXP) {
    const team = state.rpg.team || [state.rpg.activeId];
    const readyToEvolve = [];
    team.forEach((pid, idx) => {
      const entry = state.rpg.roster[pid];
      if (!entry) return;
      const gain = idx === 0 ? baseXP : Math.round(baseXP * 0.55);
      entry.xp = (Number(entry.xp) || 0) + gain;
      const p = getPoke(pid);
      const lvlInfo = calcPokeLevelFromXP(entry.xp);
      if (p.evoTo && lvlInfo.level >= p.evoLvl) {
        readyToEvolve.push({ fromId: pid, toId: p.evoTo, name: p.name, nextName: getPoke(p.evoTo).name });
      }
    });
    return readyToEvolve;
  }

  function evolvePokemon(pokeId) {
    const pid = Number(pokeId);
    const entry = state.rpg.roster[pid];
    const p = getPoke(pid);
    if (!entry || !p.evoTo) return false;
    const lvl = calcPokeLevelFromXP(entry.xp).level;
    if (lvl < p.evoLvl) return false;
    const nextId = p.evoTo;
    const nextPoke = getPoke(nextId);
    // Keep entry in roster under new evolved ID (keep old ID registered as seen/owned or evolve cleanly)
    const evolvedEntry = { id: nextId, xp: entry.xp, caughtAt: entry.caughtAt, nickname: entry.nickname };
    state.rpg.roster[nextId] = evolvedEntry;
    if (state.rpg.activeId === pid) state.rpg.activeId = nextId;
    state.rpg.team = (state.rpg.team || []).map(id => (id === pid ? nextId : id));
    persist();
    playSound('crit');
    showToast(`✨ ÉVOLUTION ! ${p.name} devient ${nextPoke.name} !`, 'success');
    return true;
  }

  function calcSetBossDamage(exerciseId, setObj, unlockedRelics = [], bossTypes = null) {
    if (!setObj || setObj.done === false) return 0;
    const ex = getExerciseById(exerciseId);
    const w = Number(setObj.weight) || 0, r = Number(setObj.reps) || 0;
    if (r <= 0) return 0;
    let dmg = ex && ex.type === 'cardio' ? Math.round(r * 160) : ex && ex.type === 'bodyweight' ? Math.round(230 + r * 15 + w * r) : Math.round(w * r);

    let mult = 1.0;
    for (const rel of unlockedRelics) {
      if (rel.type === 'all') mult += rel.mult;
      else if (ex && rel.type === ex.muscle) mult += rel.mult;
      else if (ex && rel.type === 'core_legs' && (ex.muscle === 'Abdos & Lombaires' || ex.muscle === 'Jambes')) mult += rel.mult;
    }
    // Stanley (Malinois de Guerre) Boss Damage bonus + Spartan Rage & Mega-Forge
    const pack = getPackCompanionsInfo();
    mult += (pack.stanley.rank.bossDmgPct || 0) / 100;
    const rage = getSpartanRageInfo();
    if (rage.active) mult *= 2.0;
    if (rage.megaForge) mult += 0.15;
    dmg = Math.round(dmg * mult);

    if (setObj.isPR) {
      let critMult = 1.5;
      if (unlockedRelics.some(rel => rel.type === 'crit')) critMult += 0.15;
      dmg = Math.round(dmg * critMult + 550);
    }
    return Math.max(60, dmg);
  }

  function calcWorkoutBossDamage(wk, unlockedRelics = [], bossTypes = null) {
    let total = 0;
    for (const e of wk.exercises || []) for (const s of e.sets || []) total += calcSetBossDamage(e.exerciseId, s, unlockedRelics, bossTypes);
    return total;
  }

  const INTERMEDIATE_ENEMIES = [
    ['Éclaireur de Carrière', 'Briseur d’Enclume', 'Garde de Granit'],
    ['Corsaire des Eaux Noires', 'Harponneur du Givre', 'Garde du Maelström'],
    ['Guetteur d’Orage', 'Porteur de Foudre', 'Sentinelle d’Acier'],
    ['Traqueur des Ronces', 'Faucheur de Cendre', 'Champion de la Forêt'],
    ['Ombre du Cimetière', 'Rôdeur d’Obsidienne', 'Exécuteur du Linceul'],
    ['Forgeron de Lave', 'Brute de la Caldeira', 'Garde du Brasier'],
    ['Chasseur des Cimes', 'Chevalier Draconique', 'Héraut du Wyrm'],
    ['Vétéran du Panthéon', 'Seigneur de Cendre', 'Garde Prétorien de Fer']
  ];

  function getActStages(ch, actIdx) {
    const bossHp = Math.round(ch.hp * 4.2);
    const names = INTERMEDIATE_ENEMIES[actIdx] || ['Avant-poste', 'Lieutenant', 'Garde d’Élite'];
    return [
      { stageNum: 1, name: names[0], role: 'Avant-poste · Combat 1/4', icon: '🗡️', hp: Math.round(bossHp * 0.28), isBoss: false, rewardXP: 80 },
      { stageNum: 2, name: names[1], role: 'Lieutenant · Combat 2/4',  icon: '🪓', hp: Math.round(bossHp * 0.40), isBoss: false, rewardXP: 110 },
      { stageNum: 3, name: names[2], role: 'Garde d’Élite · Combat 3/4', icon: '🛡️', hp: Math.round(bossHp * 0.55), isBoss: false, rewardXP: 150 },
      { stageNum: 4, name: ch.bossName, role: `COLOSSE FINAL · ${ch.actLabel}`, icon: ch.bossIcon, hp: bossHp, isBoss: true, rewardXP: ch.rewardXP }
    ];
  }

  function getCampaignProgress() {
    let totalDmg = 0;
    let defeatedCount = 0;      // Full Acts (Bosses) defeated
    let stageIdxInAct = 0;      // 0..2 = intermediate fights, 3 = Act Boss
    let bossBonusXP = 0;
    let remaining = 0;
    const unlockedRelics = [];
    const unlockedBadges = [];

    const allSessions = [...state.workouts].sort((a, b) => new Date(a.date) - new Date(b.date));
    if (state.activeWorkout) allSessions.push(state.activeWorkout);

    for (const wk of allSessions) {
      const wkDmg = calcWorkoutBossDamage(wk, unlockedRelics, null);
      totalDmg += wkDmg;
      remaining += wkDmg;
      while (defeatedCount < STORY_CHAPTERS.length) {
        const ch = STORY_CHAPTERS[defeatedCount];
        const stages = getActStages(ch, defeatedCount);
        const curStage = stages[stageIdxInAct];
        if (remaining >= curStage.hp) {
          remaining -= curStage.hp;
          bossBonusXP += curStage.rewardXP;
          if (curStage.isBoss) {
            unlockedRelics.push(ch.relic);
            unlockedBadges.push(ch.badge);
            defeatedCount++;
            stageIdxInAct = 0;
          } else {
            stageIdxInAct++;
          }
        } else {
          break;
        }
      }
    }

    const allCleared = defeatedCount >= STORY_CHAPTERS.length;
    const currentIdx = Math.min(STORY_CHAPTERS.length - 1, defeatedCount);
    const chapter = STORY_CHAPTERS[currentIdx];
    const stages = getActStages(chapter, currentIdx);
    const currentEnemy = allCleared ? stages[3] : stages[stageIdxInAct];
    const bossHpLeft = allCleared ? 0 : Math.max(0, currentEnemy.hp - remaining);
    const bossHpPct = allCleared ? 0 : Math.round((bossHpLeft / Math.max(1, currentEnemy.hp)) * 100);
    const isEnraged = !allCleared && bossHpPct <= 35;
    const isBossStage = allCleared || currentEnemy.isBoss;
    const activeTaunt = allCleared
      ? chapter.victoryText
      : !isBossStage
      ? `« Tu n’atteindras jamais ${chapter.bossName.split(',')[0]} ! Passe-moi sur le corps d’abord ! »`
      : (isEnraged ? chapter.tauntEnraged : chapter.tauntP1);

    const actStages = stages.map((st, i) => ({
      ...st,
      status: allCleared || i < stageIdxInAct ? 'done' : (i === stageIdxInAct ? 'active' : 'locked')
    }));

    return {
      totalDmg, chapter, currentIdx, defeatedCount,
      stageIdxInAct, currentEnemy, isBossStage, actStages,
      bossHpLeft, bossHpPct, isEnraged, activeTaunt,
      allCleared, bossBonusXP, unlockedRelics, unlockedBadges
    };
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
    let xpMult = camp.unlockedRelics.some(r => r.type === 'xp') ? 1.10 : 1.0;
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
    const pack = getPackCompanionsInfo();
    const loupXpMult = 1 + (pack.loup.rank.xpPct || 0) / 100;
    let total = Math.round(sessionXP * xpMult * loupXpMult) + camp.bossBonusXP + (state.rpg?.bonusXp || 0);
    for (const g of state.goals || []) if (getGoalCurrentValue(g) >= g.targetValue) total += (Number(g.xpReward) || 200);
    total += (state.progressPhotos || []).length * 30;
    return total;
  }

  function mmrToStat99(mmr) {
    if (!mmr || mmr <= 0) return 10;
    const norm = Math.max(0, Math.min(1, (mmr - 550) / (2850 - 550)));
    return Math.round(12 + norm * 87);
  }

  function getCompanionInfo() {
    const xp = computeTotalXP();
    // 1-year realistic long-term level curve (Lv 1 -> 100)
    const level = Math.min(100, Math.floor(Math.sqrt(xp / 260)) + 1);
    const currFloor = Math.pow(level - 1, 2) * 260;
    const nextFloor = Math.pow(level, 2) * 260;
    const pct = level >= 100 ? 100 : Math.min(100, Math.round(((xp - currFloor) / Math.max(1, nextFloor - currFloor)) * 100));

    // Real performance metrics: volume, cardio minutes, sets per muscle, PRs
    const volSets = { ATK: 0, DEF: 0, CORE: 0, VIT: 0, TEC: 0 };
    let cardioMins = 0, totalPRs = 0, totalTonnes = 0;
    for (const wk of state.workouts) {
      totalTonnes += getWorkoutVolume(wk) / 1000;
      for (const e of wk.exercises || []) {
        const ex = getExerciseById(e.exerciseId);
        if (!ex) continue;
        const done = (e.sets || []).filter(s => s.done !== false);
        totalPRs += done.filter(s => s.isPR).length;
        if (ex.type === 'cardio') {
          cardioMins += done.reduce((a, s) => a + (Number(s.reps) || 0), 0);
        }
        const statKey = (MUSCLE_TIERS[ex.muscle] && MUSCLE_TIERS[ex.muscle].stat) || 'TEC';
        volSets[statKey] += done.length;
      }
    }

    // Prorate RPG stats directly from SMITE 100% Natty Ranked (1RM / reps / BW ratio) + Endurance
    const ranked = getGlobalRankedSummary();
    const pr = ranked.pillarResults;
    const disc = computeDisciplineInfo();

    const blendPillar = (pillarObj, setsCount) => {
      const volScore = Math.min(99, 10 + setsCount * 0.45);
      if (pillarObj && pillarObj.ranked) {
        return Math.min(99, Math.max(10, Math.round(mmrToStat99(pillarObj.mmr) * 0.80 + volScore * 0.20)));
      }
      return Math.min(55, Math.round(volScore));
    };

    const atkVal = blendPillar(pr.Pecs, volSets.ATK);
    const defVal = blendPillar(pr.Dos, volSets.DEF);
    const vitVal = blendPillar(pr.Jambes, volSets.VIT);

    // Endurance & Core: Abdos Ranked + Cardio mins + Avg session tonnage + Streak
    const abScore = pr.Abdos?.ranked ? mmrToStat99(pr.Abdos.mmr) : Math.min(50, 10 + volSets.CORE * 0.5);
    const avgVolKg = state.workouts.length ? (totalTonnes * 1000) / state.workouts.length : 0;
    const enduScore = Math.min(99, 10 + Math.min(45, cardioMins * 0.22) + Math.min(30, avgVolKg / 260) + Math.min(18, disc.streak * 1.8));
    const coreVal = Math.min(99, Math.max(10, Math.round(abScore * 0.45 + enduScore * 0.55)));

    // Maîtrise & Ranked Global: Global MMR + Bras pillar + PR count
    const globalScore = ranked.isRanked ? mmrToStat99(ranked.globalMmr) : 12;
    const brasScore = pr.Bras?.ranked ? mmrToStat99(pr.Bras.mmr) : Math.min(50, 10 + volSets.TEC * 0.5);
    const prScore = Math.min(99, 12 + totalPRs * 2.2);
    const tecVal = Math.min(99, Math.max(10, Math.round(globalScore * 0.55 + brasScore * 0.30 + prScore * 0.15)));

    const stats = { ATK: atkVal, DEF: defVal, CORE: coreVal, VIT: vitVal, TEC: tecVal };
    const fmtBest = (p) => {
      if (!p || !p.ranked) return 'Non classé';
      const val = p.bestEx ? ` · ${p.bestEx.currentVal} ${p.bestEx.unit === 'reps' ? 'reps' : 'kg'}` : '';
      return `${p.rank.fullLabel}${val}`;
    };
    const statMeta = {
      ATK: fmtBest(pr.Pecs),
      DEF: fmtBest(pr.Dos),
      VIT: fmtBest(pr.Jambes),
      CORE: `${Math.round(cardioMins)}m cardio · ${Math.round(avgVolKg / 100) / 10}t/séance`,
      TEC: ranked.isRanked ? `${ranked.globalRank.fullLabel} (${ranked.globalMmr} MMR)` : `${totalPRs} PR`
    };

    const powerScore = Math.round(level * 22 + (stats.ATK + stats.DEF + stats.CORE + stats.VIT + stats.TEC) * 5.0);
    // Visual stage tied to real weight-calibrated Ranked Natty perfs (weighted by pillar coverage) + real stats + consistency
    const avgRealStat = (stats.ATK + stats.DEF + stats.CORE + stats.VIT) / 4;
    const coverage = Math.min(1, (ranked.rankedPillars || 0) / 3);
    const rankedPart = ranked.isRanked ? Math.round(10 + (mmrToStat99(ranked.globalMmr) - 10) * coverage) : 10;
    const physiqueScore = Math.min(100, Math.max(0, Math.round(rankedPart * 0.50 + avgRealStat * 0.35 + level * 0.15)));
    const tier = getWarriorTierByScore(physiqueScore);
    const nextTier = WARRIOR_TIERS.find(t => t.minScore > physiqueScore) || null;
    const displayName = (state.rpg?.companionNickname || '').trim() || 'L’Étranger';

    return {
      displayName,
      tier,
      nextTier,
      physiqueScore,
      powerScore,
      level,
      xp,
      pct,
      toNext: Math.max(0, nextFloor - xp),
      stats,
      statMeta
    };
  }

  function getWarriorStatsHistory() {
    const sorted = [...(state.workouts || [])].sort((a, b) => new Date(a.date) - new Date(b.date));
    const raw = { ATK: 10, DEF: 10, CORE: 10, VIT: 10, TEC: 10 };
    let cumXP = 0;
    const points = [{ label: 'Départ', power: 272, ATK: 10, DEF: 10, CORE: 10, VIT: 10, TEC: 10, level: 1 }];
    for (const wk of sorted) {
      let sets = 0, prs = 0;
      for (const e of wk.exercises || []) {
        const ex = getExerciseById(e.exerciseId);
        if (!ex) continue;
        const statKey = (MUSCLE_TIERS[ex.muscle] && MUSCLE_TIERS[ex.muscle].stat) || 'TEC';
        const done = (e.sets || []).filter(s => s.done !== false);
        sets += done.length;
        prs += done.filter(s => s.isPR).length;
        raw[statKey] += done.length * 0.13 + done.filter(s => s.isPR).length * 0.50;
      }
      cumXP += 60 + sets * 12 + prs * 35;
      const lvl = Math.min(100, Math.floor(Math.sqrt(cumXP / 260)) + 1);
      const s = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Math.min(99, Math.round(v))]));
      const power = Math.round(lvl * 22 + (s.ATK + s.DEF + s.CORE + s.VIT + s.TEC) * 5.0);
      points.push({ label: fmtDateShort(wk.date), power, ...s, level: lvl });
    }
    return points;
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

  // HYPERTROPHY OPTIMIZATION COACH PER EXERCISE (Load Zone, Reps, RIR, Tempo)
  const HEAVY_COMPOUND_IDS = new Set([
    'ex_smith_incline', 'ex_smith_bench', 'ex_smith_squat', 'ex_smith_rdl',
    'ex_smith_row', 'ex_smith_ohp', 'ex_bh_dips', 'ex_bh_pullups', 'ex_bh_chinups'
  ]);
  const MODERATE_COMPOUND_IDS = new Set([
    'ex_multi_press', 'ex_multi_latpull', 'ex_multi_lowrow', 'ex_inspire_row',
    'ex_inspire_lat', 'ex_inspire_1arm_row', 'ex_smith_lunge', 'ex_smith_hipthrust', 'ex_inspire_chestpress'
  ]);

  function getHypertrophyPrescription(ex, entry) {
    if (!ex) return null;
    if (ex.type === 'cardio') {
      return {
        zone: 'CARDIO · ENDURANCE',
        color: '#38bdf8',
        repsText: `${entry.repMin || 15}–${entry.repMax || 25} min`,
        rir: 'Zone 2–3',
        tempo: 'Rythme constant, souffle contrôlé',
        strategy: 'Optimise ta récup active et ta stat END sans griller tes muscles.'
      };
    }
    const rMin = entry.repMin || 8;
    const rMax = entry.repMax || 12;

    if (HEAVY_COMPOUND_IDS.has(ex.id) || rMax <= 10) {
      return {
        zone: '🔴 LOURD / ULTRA-LOURD',
        color: '#ef4444',
        repsText: `${rMin}–${rMax} reps`,
        rir: 'RIR 1–2 (80–85% 1RM)',
        tempo: 'Descente 2–3s · Poussée explosive',
        strategy: 'Tension mécanique maximale : charge lourd, garde 1–2 reps propres en réserve et monte dès que tu valides le haut de fourchette.'
      };
    }
    if (MODERATE_COMPOUND_IDS.has(ex.id)) {
      return {
        zone: '🟠 MODÉRÉ-LOURD · HYPERTROPHIE',
        color: '#f97316',
        repsText: `${rMin}–${rMax} reps`,
        rir: 'RIR 1–2 (72–78% 1RM)',
        tempo: 'Étirement complet · Contraction 1s',
        strategy: 'Zone reine prise de muscle : privilégie l’amplitude complète et la surcharge progressive régulière.'
      };
    }
    if (ex.muscle === 'Abdos & Lombaires' || ex.id === 'ex_smith_calves') {
      return {
        zone: '🟢 CONTRÔLÉ · GAINAGE',
        color: '#22c55e',
        repsText: `${rMin}–${rMax} reps`,
        rir: 'RIR 0–1 (Brûlure)',
        tempo: 'Zéro élan · Pic 1–2s',
        strategy: 'Contraction volontaire stricte : inutile de charger trop lourd si tu triches avec l’élan.'
      };
    }
    return {
      zone: '🟡 MODÉRÉ · TENSION CONTINUE',
      color: '#eab308',
      repsText: `${rMin}–${rMax} reps`,
      rir: 'RIR 0–1 (65–72% 1RM)',
      tempo: 'Descente 3s · Pause étirement',
      strategy: 'Isolation hypertrophie : charge modérée, zéro triche, cherche la brûlure locale jusqu’à 0–1 rep de l’échec.'
    };
  }

  // ============================================================
  // SCIENCE-BASED HYPERTROPHY AUTOREGULATION ENGINE (v17)
  // Recovery/Detraining + MEV/MAV/MRV Volume + Live Set-to-Set Adaptation
  // ============================================================
  const VOLUME_LANDMARKS = {
    'Pectoraux':         { mev: 10, mav: 16, mrv: 22 },
    'Dos':               { mev: 10, mav: 16, mrv: 22 },
    'Abdos & Lombaires': { mev: 8,  mav: 14, mrv: 18 },
    'Jambes':            { mev: 8,  mav: 12, mrv: 16 },
    'Épaules':           { mev: 6,  mav: 12, mrv: 16 },
    'Biceps':            { mev: 6,  mav: 10, mrv: 14 },
    'Triceps':           { mev: 6,  mav: 10, mrv: 14 }
  };

  function roundToEquipmentStep(kg, ex, loadMode = 'kg') {
    const val = Math.max(0, Number(kg) || 0);
    if (loadMode === '1p' || loadMode === '2p') {
      const p = kgToNearestFtxPlate(val, loadMode);
      return loadMode === '2p' ? p.p2Kg : p.p1Kg;
    }
    const eq = ex ? getEquipmentById(ex.equipmentId) : null;
    const step = (eq && eq.stepKg) ? eq.stepKg : 2.5;
    return Math.max(0, Math.round(val / step) * step);
  }

  function stepEquipmentLoad(kg, deltaSteps, ex, loadMode = 'kg') {
    if (loadMode === '1p' || loadMode === '2p') {
      const cur = kgToNearestFtxPlate(kg, loadMode).plate;
      const next = Math.max(0, Math.min(15, cur + deltaSteps));
      return ftxPlateToKg(next, loadMode);
    }
    const eq = ex ? getEquipmentById(ex.equipmentId) : null;
    const step = (eq && eq.stepKg) ? eq.stepKg : 2.5;
    return Math.max(0, Math.round(((Number(kg) || 0) + deltaSteps * step) * 10) / 10);
  }

  function getReadinessAndDecayFactor(exerciseId) {
    const ex = getExerciseById(exerciseId);
    if (!ex) return { status: 'Prêt', color: '#22c55e', loadMult: 1.0, setAdj: 0, reason: 'Prêt pour la surcharge.', daysSinceEx: null, hoursSinceMuscle: null };

    const hist = getExerciseHistory(exerciseId);
    const lastExDate = hist.length ? new Date(hist[hist.length - 1].date).getTime() : null;
    const daysSinceEx = lastExDate ? Math.max(0, Math.round((Date.now() - lastExDate) / 86400000)) : null;

    const allSorted = [...(state.workouts || [])].sort((a, b) => new Date(b.date) - new Date(a.date));
    const daysSinceAny = allSorted.length ? Math.max(0, Math.round((Date.now() - new Date(allSorted[0].date).getTime()) / 86400000)) : null;

    const hoursSinceMuscle = getHoursSinceMuscle(ex.muscle);
    const mSets7 = getMuscleSetsLast7Days()[ex.muscle] || 0;
    const lm = VOLUME_LANDMARKS[ex.muscle] || { mev: 8, mav: 14, mrv: 20 };

    // 1. Long detraining (2+ months or > 45 days)
    if ((daysSinceEx !== null && daysSinceEx > 45) || (daysSinceAny !== null && daysSinceAny > 45)) {
      const d = Math.max(daysSinceEx || 0, daysSinceAny || 0);
      return {
        status: `🔄 Reprise longue (${d}j · -20%)`, color: '#38bdf8', loadMult: 0.80, setAdj: -1,
        reason: `Pause de ${d}j : charge recalibrée à -20% et -1 série pour réactiver la mémoire musculaire sans courbatures bloquantes.`,
        daysSinceEx, hoursSinceMuscle
      };
    }
    // 2. Moderate detraining (3 to 6 weeks)
    if ((daysSinceEx !== null && daysSinceEx > 21) || (daysSinceAny !== null && daysSinceAny > 21)) {
      const d = Math.max(daysSinceEx || 0, daysSinceAny || 0);
      return {
        status: `🔄 Reprise (${d}j · -12%)`, color: '#38bdf8', loadMult: 0.88, setAdj: -1,
        reason: `Pause de ${d}j : reprise à -12% et -1 série pour relancer la force proprement.`,
        daysSinceEx, hoursSinceMuscle
      };
    }
    // 3. Short layoff (12 to 21 days)
    if (daysSinceEx !== null && daysSinceEx > 11) {
      return {
        status: `⚡ Recalibrage (${daysSinceEx}j · -6%)`, color: '#eab308', loadMult: 0.94, setAdj: 0,
        reason: `Exo non fait depuis ${daysSinceEx}j : -6% de sécurité sur S1, auto-ajusté si tu es facile.`,
        daysSinceEx, hoursSinceMuscle
      };
    }
    // 4. Incomplete local muscle recovery (< 36h)
    if (hoursSinceMuscle !== null && hoursSinceMuscle < 36) {
      return {
        status: `⚠️ Récup courte (${hoursSinceMuscle}h · -6%)`, color: '#f59e0b', loadMult: 0.94, setAdj: -1,
        reason: `${ex.muscle} travaillé il y a ${hoursSinceMuscle}h (<36h) : charge -6% et -1 série pour éviter le junk volume.`,
        daysSinceEx, hoursSinceMuscle
      };
    }
    // 5. Weekly MRV ceiling reached
    if (mSets7 >= lm.mrv) {
      return {
        status: `🛑 Plafond volume (${mSets7} sér./7j)`, color: '#ef4444', loadMult: 0.96, setAdj: -1,
        reason: `Volume hebdo déjà élevé (${mSets7}/${lm.mrv} sér.) : -1 série pour préserver la récupération et la croissance.`,
        daysSinceEx, hoursSinceMuscle
      };
    }
    // 6. Supercompensation sweet spot (48h–10j)
    if (hoursSinceMuscle !== null && hoursSinceMuscle >= 48 && (daysSinceEx === null || daysSinceEx <= 10)) {
      const daysRec = Math.round((hoursSinceMuscle / 24) * 10) / 10;
      return {
        status: `🔥 Pic de Force (${daysRec}j récup)`, color: '#22c55e', loadMult: 1.00, setAdj: 0,
        reason: `Surcompensation optimale (${daysRec}j de récup, ${mSets7}/${lm.mav} sér./7j) : pleine force, feu vert surcharge !`,
        daysSinceEx, hoursSinceMuscle
      };
    }
    return {
      status: `✅ Frais (${mSets7}/${lm.mav} sér./7j)`, color: '#22c55e', loadMult: 1.00, setAdj: 0,
      reason: `Muscle frais et prêt pour la surcharge progressive hypertrophie.`,
      daysSinceEx, hoursSinceMuscle
    };
  }

  function computeSmartHypertrophyPlan(exerciseId, repMin = 8, repMax = 12, baseSets = 3, durDelta = 0, loadMode = 'kg') {
    const ex = getExerciseById(exerciseId);
    const readiness = getReadinessAndDecayFactor(exerciseId);
    const hist = getExerciseHistory(exerciseId);
    const isBW = ex && ex.type === 'bodyweight';
    const isC = ex && ex.type === 'cardio';

    if (isC) {
      const sug = getOverloadSuggestion(exerciseId, repMin, repMax);
      return {
        readiness, optimalSets: Math.max(1, baseSets || 1),
        plannedSets: [{ weight: sug.suggestedWeight, reps: sug.suggestedReps, rpe: 8 }],
        summaryLabel: sug.label, topWeight: sug.suggestedWeight, topReps: sug.suggestedReps
      };
    }

    // Optimal set count based on duration + recovery/MRV readiness
    const optimalSets = Math.max(2, Math.min(5, (baseSets || 3) + (durDelta || 0) + readiness.setAdj));

    if (!hist.length) {
      const startW = isBW ? 0 : (loadMode === '1p' ? ftxPlateToKg(3, '1p') : loadMode === '2p' ? ftxPlateToKg(3, '2p') : 35);
      const plannedSets = Array.from({ length: optimalSets }, (_, i) => ({
        weight: startW, reps: Math.max(repMin, repMax - 2 - (i >= 2 ? 1 : 0)), rpe: 8
      }));
      return {
        readiness, optimalSets, plannedSets,
        summaryLabel: `1re référence : ${optimalSets} séries calibrées (RIR 2) · auto-ajustées dès S1.`,
        topWeight: startW, topReps: plannedSets[0].reps
      };
    }

    const lastSets = hist[hist.length - 1].sets;
    // Use the BEST WORKING SET (highest e1RM / weight), NOT Set 1 (which may be a warm-up!)
    const bestSet = lastSets.reduce((best, s) => {
      const w = Number(s.weight) || 0, r = Number(s.reps) || 0;
      const bw = Number(best.weight) || 0, br = Number(best.reps) || 0;
      if (isBW) return r > br ? s : best;
      return calcE1RM(w, r) > calcE1RM(bw, br) ? s : best;
    }, lastSets[0]);
    const lastTopW = Number(bestSet?.weight) || 0;
    const lastTopR = Number(bestSet?.reps) || repMin;
    const workingSets = lastSets.filter(s => isBW ? true : (Number(s.weight) || 0) >= lastTopW * 0.85);
    const lastMinR = Math.min(...(workingSets.length ? workingSets : lastSets).map(s => Number(s.reps) || 0));
    const lastAvgRpe = (workingSets.length ? workingSets : lastSets).reduce((a, s) => a + (Number(s.rpe) || 8), 0) / Math.max(1, (workingSets.length ? workingSets : lastSets).length);
    const isHeavy = HEAVY_COMPOUND_IDS.has(exerciseId);

    let topW = lastTopW;
    let topR = lastTopR;
    let actionMsg = '';

    if (isBW) {
      if (readiness.loadMult < 0.90) {
        topR = Math.max(repMin, Math.round(lastTopR * readiness.loadMult));
        actionMsg = `Reprise contrôlée : vise ${topR} reps propres sur S1.`;
      } else {
        topR = lastTopR + 1;
        actionMsg = `Progression : vise +1 rep (${topR} reps) sur S1, puis gestion de fatigue auto.`;
      }
    } else if (readiness.loadMult < 0.99) {
      // Recovery / Detraining adjustment
      topW = roundToEquipmentStep(lastTopW * readiness.loadMult, ex, loadMode);
      topR = Math.min(repMax, Math.max(repMin, lastTopR));
      actionMsg = `Ajusté à ${topW} kg × ${topR} (${readiness.status}) → auto-ajusté dès S1.`;
    } else if (lastMinR >= repMax || (lastTopR >= repMax && lastAvgRpe <= 8.5)) {
      // Dynamic Double Progression: level up weight & reset to repMin!
      topW = stepEquipmentLoad(lastTopW, 1, ex, loadMode);
      topR = repMin;
      actionMsg = `Palier validé (${lastTopW} kg × ${lastTopR}) → Monte à ${topW} kg × ${topR} reps !`;
    } else {
      // Push +1 rep (or +2 if last session felt easy RIR 3+)
      const repGain = lastAvgRpe <= 7.2 ? 2 : 1;
      topW = roundToEquipmentStep(lastTopW, ex, loadMode);
      topR = Math.min(repMax, lastTopR + repGain);
      actionMsg = `Garde ${topW} kg → Vise ${topR} reps (+${repGain}) sur S1, puis drop-off optimisé.`;
    }

    // Build realistic set-by-set fatigue curve (Top Set + Back-off/Drop-off)
    const plannedSets = Array.from({ length: optimalSets }, (_, i) => {
      if (i === 0) return { weight: topW, reps: topR, rpe: 8 };
      if (isBW) {
        return { weight: topW, reps: Math.max(Math.max(4, repMin - 2), topR - i), rpe: i === optimalSets - 1 ? 9 : 8 };
      }
      // On heavy compounds when Set 1 is at the very bottom of rep range (e.g. 6-7 reps), apply smart -5% back-off on later sets so we stay in hypertrophy zone
      if (isHeavy && topR <= repMin + 1 && i >= 2 && topW > 0) {
        const backOffW = roundToEquipmentStep(topW * 0.93, ex, loadMode);
        return { weight: backOffW, reps: Math.min(repMax, topR + 1), rpe: i === optimalSets - 1 ? 9 : 8 };
      }
      // Standard intra-session fatigue drop-off (~1 rep drop after set 2)
      const drop = i >= 2 ? 1 : 0;
      return { weight: topW, reps: Math.max(repMin, topR - drop), rpe: i === optimalSets - 1 ? 9 : 8 };
    });

    return {
      readiness, optimalSets, plannedSets,
      summaryLabel: actionMsg,
      topWeight: topW, topReps: topR
    };
  }

  function adaptRemainingSetsLive(entry, completedSetIdx) {
    if (!entry || !entry.sets || completedSetIdx >= entry.sets.length - 1) return null;
    const ex = getExerciseById(entry.exerciseId);
    if (!ex || ex.type === 'cardio') return null;

    const s = entry.sets[completedSetIdx];
    const w = Number(s.weight) || 0;
    const r = Number(s.reps) || 0;
    const rpe = Number(s.rpe) || 8;
    const rir = Math.max(0, 10 - rpe);
    const repMin = entry.repMin || 8;
    const repMax = entry.repMax || 12;
    const isBW = ex.type === 'bodyweight';
    const isCable = isCableOrPlateExercise(ex);
    const loadMode = entry.loadMode || (isCable ? '1p' : 'kg');
    if (r <= 0) return null;

    // Warm-up guard: if this set is clearly lighter (< 72% of planned working weight on next sets), don't overwrite working sets!
    const nextPlannedMaxW = Math.max(...entry.sets.slice(completedSetIdx + 1).map(ns => Number(ns.weight) || 0));
    if (!isBW && nextPlannedMaxW > 0 && w > 0 && w < nextPlannedMaxW * 0.72) {
      entry.liveCoachNote = `🔥 Échauffement validé (${w} kg × ${r}) → Séries de travail conservées à ${nextPlannedMaxW} kg.`;
      return { adapted: false, note: entry.liveCoachNote };
    }

    let nextW = w;
    let baseNextR = r;
    let note = '';

    if (isBW) {
      if (rir >= 3) {
        baseNextR = r + 1;
        note = `💪 Trop facile (RIR ${rir}) → Vise ${baseNextR} reps sur la suivante !`;
      } else if (rir === 0) {
        baseNextR = Math.max(Math.max(4, repMin - 2), r - 2);
        note = `🧠 Échec atteint → Fatigue estimée : vise ${baseNextR} reps propres sur la suivante.`;
      } else {
        baseNextR = Math.max(Math.max(4, repMin - 1), r - 1);
        note = `🎯 Bon rythme (RIR ${rir}) → Vise ${baseNextR} reps sur la suivante.`;
      }
    } else {
      if (r > repMax || rir >= 3) {
        // Too light! Bump weight automatically for remaining sets
        nextW = stepEquipmentLoad(w, 1, ex, loadMode);
        baseNextR = Math.min(repMax, Math.max(repMin, r - 2));
        note = `💪 Trop facile (${r} reps · RIR ${rir}) → Charge montée auto à ${nextW} kg × ${baseNextR} !`;
      } else if (r < repMin) {
        // Too heavy / fatigued! Smart -10% back-off into hypertrophy zone
        nextW = roundToEquipmentStep(w * 0.90, ex, loadMode);
        if (nextW === w && w > 0) nextW = stepEquipmentLoad(w, -1, ex, loadMode);
        baseNextR = Math.min(repMax, repMin + 1);
        note = `⚠️ Sous la zone (${r} < ${repMin} reps) → Allègement auto à ${nextW} kg × ${baseNextR} pour l’hypertrophie !`;
      } else if (rir === 0) {
        // Muscular failure reached: smart -6% back-off to prevent junk volume on next set
        nextW = roundToEquipmentStep(w * 0.94, ex, loadMode);
        if (nextW === w && w > 0 && r <= repMin + 1) nextW = stepEquipmentLoad(w, -1, ex, loadMode);
        baseNextR = Math.max(repMin, nextW < w ? r : r - 1);
        note = `🧠 Échec (RIR 0) → Back-off auto à ${nextW} kg × ${baseNextR} pour garder la tension max !`;
      } else {
        // Optimal hypertrophy zone (RIR 1–2): keep weight & model natural 1-rep fatigue drop-off
        nextW = w;
        baseNextR = Math.max(repMin, r - (rir === 1 ? 1 : 0));
        note = `🎯 Zone hypertrophie optimale (RIR ${rir}) → Garde ${nextW} kg, vise ${baseNextR} reps propres.`;
      }
    }

    let updatedCount = 0;
    for (let j = completedSetIdx + 1; j < entry.sets.length; j++) {
      const target = entry.sets[j];
      if (target.done) continue;
      const stepOffset = j - (completedSetIdx + 1);
      target.weight = nextW;
      target.reps = Math.max(isBW ? 4 : repMin, baseNextR - (stepOffset > 0 ? 1 : 0));
      updatedCount++;
    }
    if (updatedCount > 0) {
      entry.liveCoachNote = note;
      return { adapted: true, note };
    }
    return null;
  }

  // ============================================================
  // ALGORITHMIC AI HYPERTROPHY COACH (v21)
  // Plateau Detection + Deload Check + Balance + Ranked Promo + Readiness
  // ============================================================
  function computeAICoachBrief() {
    const wks = state.workouts || [];
    const since7 = getWeekStart(new Date()).getTime();
    const recent7 = wks.filter(w => new Date(w.date).getTime() >= since7);
    const mSets7 = getMuscleSetsLast7Days();
    const ranked = getGlobalRankedSummary();
    const morpho = ranked.morpho;
    const todayRec = getSuggestedTodayTemplate();

    // 1. Detect plateaus (same/lower maxE1RM across last 3 sessions of any exercise)
    const plateaus = [];
    let decliningCount = 0;
    for (const ex of state.exercises) {
      if (ex.type === 'cardio') continue;
      const h = getExerciseHistory(ex.id);
      if (h.length >= 3) {
        const last3 = h.slice(-3);
        const v0 = ex.type === 'bodyweight' ? last3[0].maxReps : last3[0].maxE1RM;
        const v2 = ex.type === 'bodyweight' ? last3[2].maxReps : last3[2].maxE1RM;
        if (v2 < v0 - 1) decliningCount++;
        if (v2 <= v0 + 0.5 && v0 > 0) {
          plateaus.push({
            exName: ex.name,
            muscle: ex.muscle,
            val: v2,
            unit: ex.type === 'bodyweight' ? 'reps' : 'kg e1RM',
            fix: HEAVY_COMPOUND_IDS.has(ex.id)
              ? 'Baisse 10% sur 1 séance ou passe en 6–8 reps lourd avec +30s repos pour relancer la force.'
              : 'Ralentis la descente (3s), monte d’1 cran de charge sur S1 ou change d’angle pendant 2 semaines.'
          });
        }
      }
    }

    // 2. Compute average RIR in last 7 days & Deload detection
    let rpeSum = 0, rpeCnt = 0;
    for (const w of recent7) {
      for (const e of w.exercises || []) {
        for (const s of e.sets || []) {
          if (s.done !== false) { rpeSum += Number(s.rpe) || 8; rpeCnt++; }
        }
      }
    }
    const avgRpe7 = rpeCnt ? rpeSum / rpeCnt : 8;
    const avgRir7 = Math.max(0, Math.round((10 - avgRpe7) * 10) / 10);
    const deloadNeeded = (recent7.length >= 6 && (avgRir7 <= 0.8 || decliningCount >= 2)) || (mSets7['Pectoraux'] >= 22 && mSets7['Dos'] >= 22);

    // 3. Readiness Score (0-100)
    const pecsH = getHoursSinceMuscle('Pectoraux');
    const dosH = getHoursSinceMuscle('Dos');
    const legsH = getHoursSinceMuscle('Jambes');
    let readinessScore = 88;
    if (deloadNeeded) readinessScore -= 32;
    else if (recent7.length >= 6) readinessScore -= 14;
    if (pecsH !== null && pecsH < 24 && dosH !== null && dosH < 24) readinessScore -= 18;
    if (avgRir7 < 1.0 && recent7.length >= 4) readinessScore -= 10;
    if (wks.length === 0) readinessScore = 95;
    readinessScore = Math.max(35, Math.min(98, Math.round(readinessScore)));

    // 4. Muscle Balance & Weekly Priority Diagnostics
    const pecs7 = mSets7['Pectoraux'] || 0, dos7 = mSets7['Dos'] || 0, legs7 = mSets7['Jambes'] || 0, abs7 = mSets7['Abdos & Lombaires'] || 0;
    const balanceAlerts = [];
    if (pecs7 >= dos7 + 6) balanceAlerts.push(`Déséquilibre Pecs/Dos (${pecs7} vs ${dos7} sér./7j) → Priorise le Dos sur ta prochaine séance pour la posture et le V-taper.`);
    else if (dos7 >= pecs7 + 6) balanceAlerts.push(`Déséquilibre Dos/Pecs (${dos7} vs ${pecs7} sér./7j) → Priorise les Pecs pour équilibrer le volume.`);
    if (legs7 < 6 && recent7.length >= 3) balanceAlerts.push(`Jambes sous-dosées cette semaine (${legs7}/10 sér.) → Place 1 séance Jambes Intense (boost hormonal & force globale).`);
    if (abs7 < 8 && recent7.length >= 3) balanceAlerts.push(`Core/Abdos léger (${abs7}/10 sér.) → Ajoute 3 séries d’AbCoaster ou Relevés BH en fin de séance.`);

    // 5. Closest Ranked Natty SMITE promotion
    let closestPromo = null;
    for (const r of ranked.exerciseRanks || []) {
      if (!r.ranked || r.rank.tier.id === 'grandmaster') continue;
      const gap = Math.max(0.5, Math.round((r.nextTargetVal - r.currentVal) * 2) / 2);
      const relGap = gap / Math.max(1, r.currentVal);
      if (!closestPromo || relGap < closestPromo.relGap) {
        const exObj = getExerciseById(r.exerciseId);
        closestPromo = {
          exName: exObj ? exObj.name.replace(/\s*\(.*?\)/g, '') : r.exerciseId,
          gap, unit: r.unit === 'reps' ? 'reps' : 'kg e1RM',
          nextRank: r.rank.nextRankLabel,
          currentVal: r.currentVal,
          relGap
        };
      }
    }

    // 6. Top Headline Directive for QG
    let headline = '';
    if (wks.length === 0) {
      headline = `Lance ta 1re séance (${todayRec.tpl?.name || 'Pecs + Abdos'}) : j’enregistre ton niveau réel et je calibre tes charges automatiquement.`;
    } else if (deloadNeeded) {
      headline = `⚠️ Fatigue nerveuse détectée (${recent7.length} séances / RIR moy. ${avgRir7}) → Fais une séance Deload (-15 % charges, RIR 3) pour déclencher la surcompensation !`;
    } else if (plateaus.length > 0) {
      headline = `🔍 Plateau détecté sur ${plateaus[0].exName} (${plateaus[0].val} ${plateaus[0].unit}) → ${plateaus[0].fix}`;
    } else if (balanceAlerts.length > 0) {
      headline = balanceAlerts[0];
    } else if (closestPromo) {
      headline = `🏆 Promo proche : +${closestPromo.gap} ${closestPromo.unit} sur ${closestPromo.exName} pour passer ${closestPromo.nextRank} !`;
    } else {
      headline = `🔥 Forme optimale (${readinessScore}/100) : feu vert pour chasser +1 rep ou +2,5 kg sur ${todayRec.tpl?.name || 'ta séance du jour'} !`;
    }

    // 7. Personalized Nutrition & Recovery benchmarks for morpho.weightKg
    const protMin = Math.round(morpho.weightKg * 1.8);
    const protMax = Math.round(morpho.weightKg * 2.2);
    const waterL = Math.round((morpho.weightKg * 0.038) * 10) / 10;

    return {
      readinessScore, deloadNeeded, avgRir7, recent7Count: recent7.length,
      plateaus, balanceAlerts, closestPromo, headline,
      nutrition: { protMin, protMax, waterL, weightKg: morpho.weightKg }
    };
  }

  function openAICoachModal() {
    const ai = computeAICoachBrief();
    const scoreColor = ai.readinessScore >= 80 ? 'var(--success)' : ai.readinessScore >= 60 ? '#f59e0b' : 'var(--error)';
    openModal('🧠 Coach IA Hypertrophie — Bilan Optimal', `
      <div class="stack-3">
        <!-- Readiness & Deload -->
        <div class="surface-subtle p-3 stack-2" style="border-left:3px solid ${scoreColor};">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-bold">⚡ SCORE DE FORME &amp; RÉCUPÉRATION</span>
            <strong class="text-base tabular-nums" style="color:${scoreColor};">${ai.readinessScore}/100</strong>
          </div>
          <div class="bar-track bar-track-sm"><div class="bar-fill" style="width:${ai.readinessScore}%;background:${scoreColor};"></div></div>
          <div class="text-xs" style="line-height:1.45;">${esc(ai.headline)}</div>
          <div class="text-xs muted">Cette semaine (Lun–Dim) : <strong>${ai.recent7Count}</strong> séance(s) · RIR moyen : <strong>${ai.avgRir7}</strong> · Statut : <strong>${ai.deloadNeeded ? 'Deload recommandé ⚠️' : 'Surcharge autorisée ✅'}</strong></div>
        </div>

        <!-- Closest Ranked Promotion -->
        ${ai.closestPromo ? `
          <div class="surface-subtle p-3 stack-1">
            <div class="text-xs font-bold text-primary">🏆 PROCHAINE PROMOTION RANKED NATTY</div>
            <div class="text-xs"><strong>${esc(ai.closestPromo.exName)}</strong> (actuel : ${ai.closestPromo.currentVal}) → Il te manque seulement <strong class="text-success">+${ai.closestPromo.gap} ${esc(ai.closestPromo.unit)}</strong> pour passer <strong>${esc(ai.closestPromo.nextRank)}</strong> !</div>
          </div>
        ` : ''}

        <!-- Plateau Detection -->
        <div class="surface-subtle p-3 stack-2">
          <div class="text-xs font-bold">🔍 DÉTECTION DE PLATEAUX (${ai.plateaus.length})</div>
          ${!ai.plateaus.length
            ? `<div class="text-xs text-success">✅ Aucun plateau détecté : ta surcharge progressive tourne proprement !</div>`
            : ai.plateaus.slice(0, 3).map(p => `
                <div class="text-xs" style="padding:6px 8px;border-radius:8px;background:rgba(245,158,11,0.10);border:1px solid rgba(245,158,11,0.35);">
                  <strong>${esc(p.exName)}</strong> (${p.val} ${esc(p.unit)})<br/>
                  <span class="muted">${esc(p.fix)}</span>
                </div>`).join('')}
        </div>

        <!-- Muscle Balance -->
        <div class="surface-subtle p-3 stack-1-5">
          <div class="text-xs font-bold">⚖️ ÉQUILIBRE MUSCULAIRE (SEMAINE LUN–DIM)</div>
          ${!ai.balanceAlerts.length
            ? `<div class="text-xs text-success">✅ Bon équilibre Pecs / Dos / Jambes / Core cette semaine.</div>`
            : ai.balanceAlerts.map(a => `<div class="text-xs muted">• ${esc(a)}</div>`).join('')}
        </div>

        <!-- Nutrition & Recovery targets -->
        <div class="surface-subtle p-3 stack-1">
          <div class="text-xs font-bold">🥩 REPÈRES PRISE DE MUSCLE (${ai.nutrition.weightKg} kg)</div>
          <div class="text-xs muted" style="line-height:1.5;">
            • Protéines optimales : <strong style="color:var(--foreground);">${ai.nutrition.protMin}–${ai.nutrition.protMax} g/jour</strong> (1,8–2,2 g/kg)<br/>
            • Hydratation : <strong style="color:var(--foreground);">${ai.nutrition.waterL} L/jour</strong> (+0,5 L pendant la séance)<br/>
            • Sommeil : <strong style="color:var(--foreground);">7h30–8h30</strong> (c’est là que ton muscle se construit)
          </div>
        </div>

        <button data-action="close-modal" class="btn-primary w-full py-2 text-xs">Compris, à l’entraînement ⚔️</button>
      </div>
    `);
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
    // Counts sets from Monday 00:00 of the current week (Lun -> Dim)
    const cutoff = getWeekStart(new Date()).getTime(), map = {};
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
    const m7 = getMuscleSetsLast7Days(), cutoff = getWeekStart(new Date()).getTime();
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
  // LIVE WORKOUT & TIMERS (TIMESTAMP-BASED — RUNS IN BACKGROUND!)
  // ============================================================
  function notifyRestDone() {
    playSound('beep');
    try { if (navigator.vibrate) navigator.vibrate([220, 100, 220]); } catch (e) {}
    showToast('⏱ Repos terminé ! Charge la barre et frappe la série suivante ⚔️', 'success');
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification('⏱ Repos terminé — FORGE QUEST', { body: 'Charge la barre et frappe la série suivante ⚔️', icon: './icon-192.png' });
      }
    } catch (e) {}
  }

  function syncTimersFromClock() {
    if (ui.restTimer.running && ui.restTimer.endAt) {
      const rem = Math.max(0, Math.ceil((ui.restTimer.endAt - Date.now()) / 1000));
      ui.restTimer.remaining = rem;
      if (rem <= 0) {
        stopRestTimer();
        notifyRestDone();
      } else {
        updateTimerDOM();
      }
    }
    const el = document.getElementById('live-elapsed');
    if (el && state.activeWorkout) {
      el.textContent = fmtDuration(Math.floor((Date.now() - state.activeWorkout.startedAt) / 1000));
    }
  }

  function startRestTimer(seconds, customEndAt = null) {
    stopRestTimer(false);
    const sec = Number(seconds) || state.settings.defaultRestSec || 90;
    const endAt = customEndAt || (Date.now() + sec * 1000);
    const rem = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
    if (rem <= 0) return;

    ui.restTimer.total = Math.max(sec, rem);
    ui.restTimer.endAt = endAt;
    ui.restTimer.remaining = rem;
    ui.restTimer.running = true;
    if (state.activeWorkout) {
      state.activeWorkout.restEndAt = endAt;
      state.activeWorkout.restTotal = ui.restTimer.total;
      persist();
    }
    ui.restTimer.intervalId = setInterval(syncTimersFromClock, 500);
    updateTimerDOM();
  }

  function stopRestTimer(clearSaved = true) {
    if (ui.restTimer.intervalId) clearInterval(ui.restTimer.intervalId);
    ui.restTimer.intervalId = null;
    ui.restTimer.running = false;
    ui.restTimer.remaining = 0;
    ui.restTimer.endAt = 0;
    if (clearSaved && state.activeWorkout && state.activeWorkout.restEndAt) {
      delete state.activeWorkout.restEndAt;
      delete state.activeWorkout.restTotal;
      persist();
    }
    updateTimerDOM();
  }

  function adjustRestTimer(delta) {
    if (!ui.restTimer.running || !ui.restTimer.endAt) {
      startRestTimer(Math.max(15, (state.settings.defaultRestSec || 90) + delta));
      return;
    }
    const nextEndAt = Math.max(Date.now() + 5000, ui.restTimer.endAt + delta * 1000);
    const rem = Math.max(5, Math.ceil((nextEndAt - Date.now()) / 1000));
    ui.restTimer.endAt = nextEndAt;
    ui.restTimer.remaining = rem;
    ui.restTimer.total = Math.max(ui.restTimer.total, rem);
    if (state.activeWorkout) {
      state.activeWorkout.restEndAt = nextEndAt;
      state.activeWorkout.restTotal = ui.restTimer.total;
      persist();
    }
    updateTimerDOM();
  }

  function ensureElapsedTicker() {
    if (ui.elapsedIntervalId) clearInterval(ui.elapsedIntervalId);
    if (!state.activeWorkout) return;
    if (!ui.restTimer.running && state.activeWorkout.restEndAt && state.activeWorkout.restEndAt > Date.now()) {
      startRestTimer(state.activeWorkout.restTotal || 90, state.activeWorkout.restEndAt);
    }
    ui.elapsedIntervalId = setInterval(syncTimersFromClock, 1000);
    syncTimersFromClock();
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

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncTimersFromClock();
  });
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('focus', syncTimersFromClock);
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
      const isCable = isCableOrPlateExercise(chosen);
      const defaultMode = chosen.type === 'cardio' ? 'kg' : (isCable ? '1p' : 'kg');
      const plan = computeSmartHypertrophyPlan(chosen.id, item.repMin || 8, item.repMax || 12, item.targetSets || 3, durMode.setDelta, defaultMode);
      const restSec = Math.max(45, Math.round(((item.restSec || chosen.defaultRestSec || 90) * durMode.restScale) / 15) * 15);
      const sets = plan.plannedSets.map(ps => ({
        weight: ps.weight,
        reps: ps.reps,
        rpe: ps.rpe || 8,
        done: false,
        isPR: false
      }));
      exercises.push({ exerciseId: chosen.id, loadMode: defaultMode, repMin: item.repMin || 8, repMax: item.repMax || 12, restSec, sets, liveCoachNote: '' });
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
    let cleaned = aw.exercises.map(e => ({
      exerciseId: e.exerciseId,
      loadMode: e.loadMode || 'kg',
      sets: e.sets.filter(s => s.done && (Number(s.reps) || 0) > 0)
    })).filter(e => e.sets.length > 0);

    // Safety net: if user filled weights/reps but forgot to tap ⚔️ on sets, save filled sets instead of refusing/losing them!
    if (!cleaned.length) {
      cleaned = aw.exercises.map(e => {
        const ex = getExerciseById(e.exerciseId);
        const allowZeroW = ex && (ex.type === 'bodyweight' || ex.type === 'cardio');
        const filled = e.sets
          .filter(s => (Number(s.reps) || 0) > 0 && (allowZeroW || (Number(s.weight) || 0) > 0))
          .map(s => ({ ...s, done: true, isPR: checkSetIsPR(e.exerciseId, s.weight, s.reps) }));
        return { exerciseId: e.exerciseId, loadMode: e.loadMode || 'kg', sets: filled };
      }).filter(e => e.sets.length > 0);
    }
    if (!cleaned.length) { showToast('Entre au moins une série (poids/reps) ou valide ✓ avant de terminer !', 'warning'); return; }

    const prevComp = getCompanionInfo();
    const prevRanked = getGlobalRankedSummary();
    const prevCamp = (() => { const t = state.activeWorkout; state.activeWorkout = null; const c = getCampaignProgress(); state.activeWorkout = t; return c; })();

    const durationSec = Math.max(60, Math.floor((Date.now() - aw.startedAt) / 1000));
    const durationMin = Math.max(1, Math.round(durationSec / 60));
    let setCount = 0, prCount = 0;
    cleaned.forEach(e => e.sets.forEach(s => { setCount++; if (s.isPR) prCount++; }));
    const xpEarned = 60 + setCount * 12 + prCount * 35;

    const completed = { id: aw.id, date: new Date().toISOString(), name: aw.name || 'Séance', durationSec, durationMin, notes: aw.notes || '', exercises: cleaned, xpEarned };
    const dmgDealt = calcWorkoutBossDamage(completed, prevCamp.unlockedRelics, null);

    state.workouts.push(completed);
    state.activeWorkout = null;
    stopRestTimer();
    if (ui.elapsedIntervalId) clearInterval(ui.elapsedIntervalId);

    const newComp = getCompanionInfo();
    const newCamp = getCampaignProgress();
    const bossDefeated = newCamp.defeatedCount > prevCamp.defeatedCount ? STORY_CHAPTERS[prevCamp.currentIdx] : null;
    persist();

    const newRanked = getGlobalRankedSummary();
    const mmrDelta = newRanked.isRanked ? (newRanked.globalMmr - (prevRanked.isRanked ? prevRanked.globalMmr : newRanked.globalMmr)) : 0;
    const promoted = newRanked.isRanked && (!prevRanked.isRanked || newRanked.globalRank.rankScore > prevRanked.globalRank.rankScore);
    const leveledUp = newComp.level > prevComp.level;
    const tierUp = newComp.tier.title !== prevComp.tier.title;
    if (leveledUp || bossDefeated || promoted || tierUp) playSound('crit');

    ui.tab = 'adventure';
    render();
    openVictoryModal({ completed, dmgDealt, xpEarned, prCount, prevComp, newComp, leveledUp, tierUp, bossDefeated, prevRanked, newRanked, mmrDelta, promoted });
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
    const disc = computeDisciplineInfo();
    const { thisWeekCount, goal } = getWeeklyStreakAndCount();
    const mKey = getCurrentMonthKey();
    if (ranked.globalRank) {
      const prev = state.rpg.seasonBest[mKey];
      if (!prev || ranked.globalRank.rankScore > prev.rankScore) {
        state.rpg.seasonBest[mKey] = { label: ranked.globalRank.fullLabel, color: ranked.globalRank.tier.color, rankScore: ranked.globalRank.rankScore };
      }
    }
    const seasonBorder = state.rpg.seasonBest[mKey]?.color || 'var(--border)';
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
            <img src="./icon-192.png?v=12" alt="FORGE QUEST" class="app-logo season-frame" style="--season-color:${seasonBorder};" />
            <div class="min-w-0">
              <div class="flex items-center gap-1-5 flex-wrap">
                <h1 class="text-lg font-bold" style="margin:0;letter-spacing:-0.01em;">FORGE QUEST</h1>
                <span class="badge badge-primary">Niv. ${comp.level}</span>
                <button data-action="open-ranked-modal" class="rank-pill" title="Voir ton Classement Natty SMITE (${ranked.morpho.heightCm}cm · ${ranked.morpho.weightKg}kg)">
                  ${renderRankCrestSVG(ranked.globalRank, 18)}
                  <span style="color:${ranked.globalRank ? ranked.globalRank.tier.color : 'var(--muted-foreground)'};">${ranked.globalRank ? esc(ranked.globalRank.fullLabel) : 'Non classé'}</span>
                </button>
              </div>
              <div class="text-xs muted">Natty ${ranked.morpho.heightCm} cm · ${ranked.morpho.weightKg} kg · Split ${mKey}</div>
            </div>
          </div>

          <div class="flex items-center gap-1-5 flex-wrap">
            <div class="surface-subtle px-2-5 py-1 text-xs tabular-nums flex items-center gap-1-5" title="Flamme de discipline (avec 1 Bouclier de Repos/sem)">
              <span>🔥 <strong>${disc.streak}j</strong></span>
              <span class="muted">|</span>
              <span>🎯 <strong>${thisWeekCount}/${goal}</strong></span>
            </div>
            <button data-action="open-reminders" class="btn-secondary px-2 py-1 text-xs" title="Rappels & Notifications">🔔</button>
            <button data-action="toggle-theme" class="btn-secondary px-2 py-1 text-xs" title="Changer thème">${state.settings.theme === 'light' ? '🌙' : '☀️'}</button>
            <button data-action="open-settings" class="btn-secondary px-2 py-1 text-xs" title="Options">⚙️</button>
          </div>
        </div>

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

    const sm = comp.statMeta || {};
    const statDefs = [
      { label: 'FOR · Pecs', sub: sm.ATK || 'Poussée 1RM', val: comp.stats.ATK, color: 'var(--chart-1)' },
      { label: 'DOS · Tirage', sub: sm.DEF || 'Tirage 1RM', val: comp.stats.DEF, color: 'var(--chart-2)' },
      { label: 'END · Core/Cardio', sub: sm.CORE || 'Endurance', val: comp.stats.CORE, color: 'var(--warning)' },
      { label: 'JAM · Jambes', sub: sm.VIT || 'Squat/RDL 1RM', val: comp.stats.VIT, color: 'var(--success)' },
      { label: 'RNK · Ranked Natty', sub: sm.TEC || 'MMR Global', val: comp.stats.TEC, color: 'var(--chart-4)' }
    ];

    const disc = computeDisciplineInfo();
    const bounties = getWeeklyBounties();
    const pendingBounties = bounties.filter(b => b.done && !b.claimed).length;
    const pack = getPackCompanionsInfo();
    const quote = getActiveQuote();

    const HYPERTROPHY_TARGETS = [
      { key: 'Pectoraux', label: 'Pecs (HARD)', min: 12, max: 20, color: 'var(--chart-1)' },
      { key: 'Dos', label: 'Dos (HARD)', min: 12, max: 20, color: 'var(--chart-2)' },
      { key: 'Abdos & Lombaires', label: 'Abdos & Core', min: 10, max: 16, color: 'var(--warning)' },
      { key: 'Jambes', label: 'Jambes (INTENSE)', min: 10, max: 14, color: 'var(--success)' },
      { key: 'BrasEp', label: 'Bras & Épaules', min: 8, max: 14, color: 'var(--chart-4)' }
    ];
    const armsShoulders7 = (muscleSets['Épaules'] || 0) + (muscleSets['Biceps'] || 0) + (muscleSets['Triceps'] || 0);
    const curDil = CAMP_DILEMMAS.find(d => d.actIdx === camp.currentIdx);
    const hasPendingDil = curDil && !state.rpg?.storyChoices?.[curDil.id];
    const ai = computeAICoachBrief();
    const aiColor = ai.readinessScore >= 80 ? 'var(--success)' : ai.readinessScore >= 60 ? '#f59e0b' : 'var(--error)';

    return `
      <div class="stack-3-5">
        ${disc.streakInDanger ? `
          <div class="streak-danger-banner flex flex-wrap items-center justify-between gap-2">
            <div class="text-xs">
              <strong class="text-error">🔥 Flamme en danger (${Math.round(disc.hoursSinceLast)}h) :</strong>
              30 min suffisent pour garder ta série active !
            </div>
            <button data-action="start-template-dur" data-id="${todayRec.tpl?.id || 'tpl_pecs_abdos_a'}" data-dur="short" class="btn-primary px-3 py-1-5 text-xs shrink-0">⚡ Express 30m</button>
          </div>
        ` : ''}

        <!-- 1. PRIORITÉ ABSOLUE : LANCER TA SÉANCE EN 1 CLIC -->
        <section class="surface-card p-4 stack-3" style="border-color:rgba(249,115,22,0.4);">
          <div class="flex flex-col sm-row justify-between gap-3">
            <div class="min-w-0">
              <div class="flex items-center gap-1-5 flex-wrap">
                <span class="badge badge-primary">⚔️ SÉANCE DU JOUR</span>
                <span class="text-xs muted">🔥 ${disc.streak}j · ${pendingBounties > 0 ? `<strong class="text-primary">${pendingBounties} prime(s)</strong>` : `${esc(disc.honorTitle)}`}</span>
              </div>
              <h2 class="text-base font-bold mt-1-5" style="margin-bottom:3px;">${state.activeWorkout ? `En cours : ${esc(state.activeWorkout.name)}` : esc(todayRec.tpl?.name || '')}</h2>
              <div class="text-xs muted">${state.activeWorkout ? 'Continue tes séries pour écraser ta cible.' : esc(todayRec.reason)}</div>
            </div>
            <div class="flex flex-wrap gap-2 shrink-0 items-center">
              ${state.activeWorkout
                ? `<button data-action="switch-tab" data-tab="workout" class="btn-primary px-4 py-2-5 text-sm">Reprendre →</button>`
                : `<button data-action="start-template" data-id="${todayRec.tpl?.id || 'tpl_pecs_abdos_a'}" class="btn-primary px-4 py-2-5 text-sm">Lancer (~${estMins}m) ⚔️</button>
                   <button data-action="open-generator" class="btn-secondary px-3 py-2-5 text-sm">⚡ Sur-mesure</button>`}
            </div>
          </div>

          <div class="divider-t pt-2-5 flex flex-col sm-row justify-between gap-2">
            ${renderDurationSelector()}
            <div class="flex flex-wrap gap-1-5 text-xs">
              <span class="surface-subtle px-2 py-1">Pecs : <strong>${pecsH === null ? 'Prêt' : `${pecsH}h`}</strong></span>
              <span class="surface-subtle px-2 py-1">Dos : <strong>${dosH === null ? 'Prêt' : `${dosH}h`}</strong></span>
              <span class="surface-subtle px-2 py-1">Abdos : <strong>${absH === null ? 'Prêt' : `${absH}h`}</strong></span>
            </div>
          </div>

          <!-- 🧠 COACH IA HYPERTROPHIE COMPACT -->
          <button data-action="open-ai-coach" class="surface-subtle px-3 py-2 w-full text-left flex items-center justify-between gap-2 text-xs" style="cursor:pointer;border-left:3px solid ${aiColor};">
            <div class="min-w-0">
              <div class="flex items-center gap-1-5 flex-wrap">
                <span class="font-bold" style="color:${aiColor};">🧠 Coach IA · Forme ${ai.readinessScore}/100</span>
                ${ai.plateaus.length ? `<span class="badge" style="background:rgba(245,158,11,0.18);color:#f59e0b;font-size:10px;">${ai.plateaus.length} plateau(x)</span>` : ''}
                ${ai.deloadNeeded ? `<span class="badge badge-error" style="font-size:10px;">Deload conseillé</span>` : ''}
              </div>
              <div class="muted mt-0-5" style="font-size:11px;line-height:1.35;">${esc(ai.headline)}</div>
            </div>
            <span class="text-primary font-bold shrink-0">Bilan →</span>
          </button>
        </section>

        <!-- 2. PERSONNAGE ÉVOLUTIF + RANKED NATTY & CAMPAGNE COMPACTE -->
        <section class="grid grid-hero gap-3-5">
          <!-- TON PERSONNAGE + 5 STATS LIÉES AUX PERFS + STANLEY & LOUP -->
          <div class="surface-card p-3-5 flex flex-col justify-between gap-3">
            <div class="flex flex-col sm-row-start gap-3 items-center">
              <div class="companion-pedestal shrink-0" style="padding:6px;">
                ${renderWarriorSVG(comp.stats, comp.level, 134, comp.tier)}
                <span class="badge mt-1" style="background:${comp.tier.color};color:#0b0e13;font-weight:700;">${esc(comp.tier.title)}</span>
              </div>

              <div class="flex-1 min-w-0 w-full stack-2">
                <div class="flex items-center gap-1-5 flex-wrap">
                  <h2 class="text-base font-bold" style="margin:0;">${esc(comp.displayName)}</h2>
                  <button data-action="open-rename-warrior" class="text-link text-xs" title="Renommer">✏️</button>
                  <span class="badge badge-primary">Niv. ${comp.level}</span>
                  <span class="badge badge-success tabular-nums">💪 Indice ${comp.physiqueScore}/100</span>
                </div>

                <div>
                  <div class="flex justify-between text-xs mb-1 tabular-nums">
                    <span class="font-semibold">EXP : ${fmtNum(comp.xp)}</span>
                    <span class="muted">${comp.nextTier ? `Stade ${comp.nextTier.stage} à Indice ${comp.nextTier.minScore}` : 'Physique Légende 👑'}</span>
                  </div>
                  <div class="bar-track bar-track-bg"><div class="bar-fill" style="width:${comp.pct}%;background:${comp.tier.color};"></div></div>
                </div>

                <div class="grid grid-2 gap-1-5">
                  ${statDefs.map(sb => {
                    const pct = Math.min(100, Math.round((sb.val / 99) * 100));
                    return `
                      <div class="surface-subtle px-2 py-1-5">
                        <div class="flex justify-between text-xs tabular-nums">
                          <span class="font-semibold" style="font-size:10.5px;">${sb.label}</span>
                          <strong>${sb.val}<span class="muted" style="font-weight:400;">/99</span></strong>
                        </div>
                        <div class="bar-track mt-1" style="height:5px;"><div class="bar-fill" style="width:${pct}%;background:${sb.color};"></div></div>
                        <div class="muted truncate mt-0-5" style="font-size:9.5px;">${esc(sb.sub)}</div>
                      </div>`;
                  }).join('')}
                </div>
              </div>
            </div>

            <!-- MEUTE COMPACTE (STANLEY & LOUP) -->
            <button data-action="open-pack" class="surface-subtle p-2 w-full text-left flex flex-wrap items-center justify-between gap-2" style="cursor:pointer;border-color:rgba(249,115,22,0.32);">
              <div class="flex items-center gap-2 min-w-0">
                ${renderStanleySVG(pack.stanley.level, 40)}
                <div class="min-w-0">
                  <div class="text-xs font-bold">🐺 Stanley <span class="muted font-normal">N.${pack.stanley.level}</span></div>
                  <div class="text-xs text-primary" style="font-size:10px;">+${pack.stanley.rank.bossDmgPct}% Dég. · +${pack.stanley.rank.ragePct}% Rage</div>
                </div>
              </div>
              <div class="flex items-center gap-2 min-w-0">
                ${renderLoupSVG(pack.loup.level, 40)}
                <div class="min-w-0">
                  <div class="text-xs font-bold">🐎 Loup <span class="muted font-normal">N.${pack.loup.level}</span></div>
                  <div class="text-xs text-success" style="font-size:10px;">+${pack.loup.rank.xpPct}% XP · +${pack.loup.rank.honorBonus} Hon.</div>
                </div>
              </div>
            </button>
          </div>

          <!-- PROGRESSION RANKED NATTY + CAMPAGNE COMPACTE -->
          <div class="surface-card p-3-5 flex flex-col justify-between gap-3 ${camp.isEnraged ? 'boss-enraged-box' : ''}">
            <div class="stack-2-5">
              <!-- RANKED NATTY HEADER -->
              <button data-action="open-ranked-modal" class="surface-subtle p-2-5 w-full text-left flex items-center justify-between gap-2" style="cursor:pointer;">
                <div class="min-w-0">
                  <div class="text-xs muted">🏆 RANKED 100 % NATTY (${ranked.morpho.heightCm}cm · ${ranked.morpho.weightKg}kg)</div>
                  <div class="text-sm font-bold mt-0-5" style="color:${ranked.globalRank ? ranked.globalRank.tier.color : 'var(--foreground)'};">
                    ${ranked.globalRank ? `${esc(ranked.globalRank.fullLabel)} · ${fmtNum(ranked.globalMmr)} MMR` : 'En placement (5 piliers)'}
                  </div>
                  <div class="text-xs muted" style="font-size:10.5px;">${ranked.globalRank ? `Top ${fmtNum(ranked.globalRank.topPct, 1)}% naturel · Prochain : ${esc(ranked.globalRank.nextRankLabel)}` : 'Valide tes 1ers exos pour te classer'}</div>
                </div>
                ${renderRankCrestSVG(ranked.globalRank, 44)}
              </button>

              <!-- CIBLE ACTUELLE DE CAMPAGNE (4 ÉTAPES) -->
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1-5 flex-wrap">
                  <span class="badge badge-primary">${esc(camp.chapter.actLabel)}</span>
                  <span class="badge" style="background:${camp.isBossStage ? 'rgba(239,68,68,0.16)' : 'rgba(245,158,11,0.16)'};color:${camp.isBossStage ? '#ef4444' : '#f59e0b'};">
                    ${camp.allCleared ? '👑 VAINCU' : camp.isBossStage ? '👑 COLOSSE FINAL' : `⚔️ COMBAT ${camp.stageIdxInAct + 1}/3`}
                  </span>
                </div>
                <div class="flex items-center gap-2">
                  <button data-action="open-journal" class="text-link text-xs">📖 Carnet (${getUnlockedJournalCount()}/${IRON_JOURNAL_PAGES.length})</button>
                  <button data-action="open-chapter-lore" data-idx="${camp.currentIdx}" class="text-link text-xs">📜 Acte</button>
                </div>
              </div>

              <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;">
                ${camp.actStages.map((st, idx) => {
                  const isDone = st.status === 'done', isAct = st.status === 'active';
                  const borderCol = isDone ? 'rgba(34,197,94,0.45)' : isAct ? (st.isBoss ? '#ef4444' : '#f59e0b') : 'rgba(255,255,255,0.08)';
                  const bgCol = isDone ? 'rgba(34,197,94,0.10)' : isAct ? (st.isBoss ? 'rgba(239,68,68,0.14)' : 'rgba(245,158,11,0.14)') : 'rgba(255,255,255,0.02)';
                  return `
                    <div style="border:1px solid ${borderCol};background:${bgCol};border-radius:8px;padding:4px 3px;text-align:center;">
                      <div style="font-size:12px;line-height:1.1;">${isDone ? '✅' : st.icon}</div>
                      <div style="font-size:9px;font-weight:700;color:${isAct ? 'var(--foreground)' : 'var(--muted)'};margin-top:2px;">${st.isBoss ? 'BOSS' : `Ét. ${idx + 1}`}</div>
                    </div>`;
                }).join('')}
              </div>

              <div class="surface-subtle p-2-5 stack-1-5">
                <div class="flex items-center justify-between gap-2 text-xs">
                  <strong class="truncate">${camp.currentEnemy.icon} ${esc(camp.currentEnemy.name)}</strong>
                  <span class="tabular-nums font-bold shrink-0">${camp.allCleared ? '0 PV' : `${fmtNum(camp.bossHpLeft)} PV`}</span>
                </div>
                <div class="bar-track bar-track-bg"><div class="bar-fill" style="width:${camp.bossHpPct}%;background:${camp.isEnraged ? 'var(--warning)' : camp.isBossStage ? 'var(--error)' : '#f59e0b'};"></div></div>
              </div>

              ${hasPendingDil && (camp.stageIdxInAct >= 2 || camp.allCleared) ? `
                <button data-action="open-chapter-lore" data-idx="${camp.currentIdx}" class="w-full text-left p-2 text-xs" style="border-radius:9px;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.42);cursor:pointer;color:var(--foreground);">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-bold" style="color:#f59e0b;">${curDil.icon} Dilemme débloqué : ${esc(curDil.title)}</span>
                    <span class="font-bold shrink-0" style="color:#f59e0b;">Choisir →</span>
                  </div>
                </button>
              ` : ''}
            </div>

            <div class="divider-t pt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <button data-action="open-ftx-table" class="text-link text-xs">📐 Table FTX</button>
              <button data-action="switch-tab" data-tab="quests" class="text-link text-xs">Quêtes &amp; Chroniques (${camp.unlockedBadges.length}/8) →</button>
            </div>
          </div>
        </section>

        <!-- 3. OBJECTIF HYPERTROPHIE DE LA SEMAINE (LUN–DIM) -->
        <section class="surface-card p-3-5 stack-2-5">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-bold" style="margin:0;">🎯 Volume Hypertrophie — Semaine (Lun–Dim)</h3>
              <div class="text-xs muted">Remise à zéro chaque lundi 00h00 · Cible optimale par muscle</div>
            </div>
            <button data-action="switch-tab" data-tab="progress" class="text-link text-xs shrink-0">Courbes 1RM →</button>
          </div>
          <div class="grid grid-auto-2 gap-2">
            ${HYPERTROPHY_TARGETS.map(ht => {
              const sets = ht.key === 'BrasEp' ? armsShoulders7 : (muscleSets[ht.key] || 0);
              const pct = Math.min(100, Math.round((sets / ht.max) * 100));
              const inZone = sets >= ht.min;
              const statusTxt = sets === 0 ? 'À lancer' : sets < ht.min ? `Encore ${ht.min - sets} sér.` : sets <= ht.max ? 'Zone Optimale ✅' : 'Volume Max 🔥';
              return `
                <div class="surface-subtle p-2-5 stack-1">
                  <div class="flex justify-between text-xs tabular-nums">
                    <span class="font-semibold">${ht.label}</span>
                    <span><strong>${sets}</strong><span class="muted">/${ht.min}–${ht.max} sér.</span></span>
                  </div>
                  <div class="bar-track bar-track-sm"><div class="bar-fill" style="width:${pct}%;background:${inZone ? 'var(--success)' : ht.color};"></div></div>
                  <div class="text-xs ${inZone ? 'text-success font-semibold' : 'muted'}" style="font-size:10px;">${statusTxt}</div>
                </div>`;
            }).join('')}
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
    const liveDmg = calcWorkoutBossDamage(aw, camp.unlockedRelics, camp.chapter?.bossTypes || null);
    const rage = getSpartanRageInfo();

    return `
      <div class="stack-4">
        <!-- Sticky Combat HUD -->
        <div class="surface-card p-3 sticky-live stack-2 ${rage.active ? 'spartan-rage-active' : ''}">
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
                ${rage.megaForge ? `<span class="badge badge-primary">⚡ MÉGA-FORGE +15%</span>` : ''}
              </div>
            </div>
            <div class="flex gap-1-5 shrink-0">
              <button data-action="cancel-workout" class="btn-secondary px-2-5 py-2 text-xs">Fuir</button>
              <button data-action="finish-workout" class="btn-primary px-3-5 py-2 text-xs">Terminer ✓</button>
            </div>
          </div>

          <!-- COMPACT 2-COL HUD : FUREUR + CIBLE -->
          <div class="grid grid-2 gap-2">
            <div class="surface-subtle px-2-5 py-1-5 stack-1">
              <div class="flex items-center justify-between gap-1 text-xs">
                <span class="font-bold truncate" style="color:${rage.active ? '#facc15' : '#ef4444'};font-size:11px;">
                  ${rage.active ? `🔥 RAGE ×2 (${fmtDuration(rage.secsLeft)})` : `🔥 Rage ${rage.pct}%`}
                </span>
                ${rage.ready ? `<button data-action="activate-spartan-rage" class="btn-primary px-2 py-0-5 text-xs" style="background:#dc2626;font-size:10px;">×2 !</button>` : ''}
              </div>
              <div class="bar-track bar-track-sm"><div class="bar-fill" style="width:${rage.active ? 100 : rage.pct}%;background:linear-gradient(90deg,#dc2626,#f97316,#facc15);"></div></div>
            </div>

            <div class="surface-subtle px-2-5 py-1-5 stack-1 ${ui.bossShake ? 'boss-shake' : ''} ${camp.isEnraged ? 'boss-enraged-box' : ''}">
              <div class="flex justify-between text-xs tabular-nums" style="font-size:11px;">
                <span class="font-bold truncate">${camp.currentEnemy.icon} ${esc(camp.currentEnemy.name)}</span>
                <span class="shrink-0">${camp.allCleared ? '0' : fmtNum(camp.bossHpLeft)}</span>
              </div>
              <div class="bar-track bar-track-sm bar-track-bg"><div class="bar-fill" style="width:${camp.bossHpPct}%;background:${camp.isEnraged ? 'var(--warning)' : camp.isBossStage ? 'var(--error)' : '#f59e0b'};"></div></div>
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
            <div class="text-sm muted">Ajoute ton premier exercice pour démarrer la séance.</div>
            <button data-action="open-add-exercise-live" class="btn-primary px-4 py-2-5 text-sm">+ Ajouter un exercice</button>
          </div>
        ` : aw.exercises.map((entry, exIdx) => {
          const ex = getExerciseById(entry.exerciseId);
          if (!ex) return '';
          const eq = getEquipmentById(ex.equipmentId);
          const stepVal = (eq && eq.stepKg) ? eq.stepKg : 2.5;
          const sug = getOverloadSuggestion(ex.id, entry.repMin || 8, entry.repMax || 12);
          const hyp = getHypertrophyPrescription(ex, entry);
          const isBW = ex.type === 'bodyweight', isC = ex.type === 'cardio';
          const isCable = isCableOrPlateExercise(ex);
          const loadMode = isC ? 'kg' : (entry.loadMode || (isCable ? '1p' : 'kg'));
          const smartPlan = computeSmartHypertrophyPlan(ex.id, entry.repMin || 8, entry.repMax || 12, entry.sets.length || 3, 0, loadMode);
          const rdy = smartPlan.readiness;
          const c1 = isC ? (ex.metricLabel || 'Niv/Vit') : (loadMode === '1p' ? 'Plaque FTX (1P)' : loadMode === '2p' ? 'Plaque FTX (2P)' : (isBW ? 'Lest (kg)' : 'Charge (kg)'));
          const c2 = isC ? 'Durée (min)' : 'Reps';

          // Live e1RM delta vs historical best
          const hist = getExerciseHistory(ex.id);
          const bestHist1RM = hist.length ? Math.max(...hist.map(h => h.maxE1RM || 0)) : 0;
          const doneSetsToday = entry.sets.filter(s => s.done && !isC && !isBW && Number(s.weight) > 0 && Number(s.reps) > 0);
          const todayBest1RM = doneSetsToday.length ? Math.max(...doneSetsToday.map(s => calcE1RM(Number(s.weight), Number(s.reps)))) : 0;
          const delta1RM = (todayBest1RM > 0 && bestHist1RM > 0) ? Math.round((todayBest1RM - bestHist1RM) * 10) / 10 : 0;

          return `
            <div class="surface-card p-3-5 p-3 stack-2-5">
              <div class="flex flex-wrap justify-between items-start gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-1-5 flex-wrap">
                    <h3 class="text-sm font-bold" style="margin:0;">${esc(ex.name)}</h3>
                    <span class="badge">${esc(ex.muscle)}</span>
                    ${!isC && !isBW && todayBest1RM > 0
                      ? `<span class="badge ${delta1RM > 0 ? 'badge-success' : ''}" style="font-size:10px;">e1RM ${todayBest1RM} kg${delta1RM > 0 ? ` (+${delta1RM} 🔥)` : ''}</span>`
                      : (!isC && !isBW && bestHist1RM > 0 ? `<span class="text-xs muted tabular-nums" style="font-size:10.5px;">Rec. ${bestHist1RM} kg</span>` : '')}
                  </div>
                  <div class="text-xs muted mt-0-5">${eq ? esc(eq.name) : ''} ${ex.cue ? `· <em>${esc(ex.cue)}</em>` : ''}</div>
                </div>
                <div class="flex gap-1 shrink-0">
                  <button data-action="start-rest" data-sec="${entry.restSec || 90}" class="btn-secondary px-2 py-1 text-xs">⏱ ${entry.restSec || 90}s</button>
                  <button data-action="open-swap-exercise" data-ex-idx="${exIdx}" class="btn-secondary px-2 py-1 text-xs" title="Remplacer">⇄</button>
                  <button data-action="remove-live-exercise" data-ex-idx="${exIdx}" class="btn-secondary px-2 py-1 text-xs text-error" title="Retirer">✕</button>
                </div>
              </div>

              ${hyp ? `
                <div class="surface-subtle px-3 py-2 stack-1-5" style="border-left:3px solid ${hyp.color};">
                  <div class="flex flex-wrap items-center justify-between gap-1-5 text-xs">
                    <span class="font-bold" style="color:${hyp.color};">${esc(hyp.zone)}</span>
                    <span class="badge" style="background:rgba(255,255,255,0.06);color:var(--foreground);font-weight:700;">🎯 ${esc(hyp.repsText)} · ${esc(hyp.rir)}</span>
                  </div>
                  ${!isC ? `
                    <div class="flex flex-wrap items-center justify-between gap-1 text-xs" style="font-size:11px;">
                      <span class="font-semibold" style="color:${rdy.color};">${esc(rdy.status)}</span>
                      <span class="muted">${entry.sets.length} séries optimisées · Auto-ajustement actif 🧠</span>
                    </div>
                  ` : ''}
                  <div class="flex items-center justify-between gap-2 text-xs" style="font-size:11px;">
                    <span class="min-w-0">📈 <strong style="color:var(--primary);">Plan :</strong> ${esc(smartPlan.summaryLabel)}</span>
                    ${!isC ? `<button type="button" data-action="apply-overload" data-ex-idx="${exIdx}" class="btn-secondary px-2 py-0-5 text-xs shrink-0" style="font-size:10.5px;border-color:var(--primary);color:var(--primary);">⚡ Recalculer</button>` : ''}
                  </div>
                  ${entry.liveCoachNote ? `
                    <div class="text-xs font-semibold" style="font-size:11px;color:#38bdf8;background:rgba(56,189,248,0.10);padding:4px 8px;border-radius:6px;">
                      ${esc(entry.liveCoachNote)}
                    </div>
                  ` : `
                    <div class="text-xs muted" style="font-size:10.5px;line-height:1.35;">${esc(rdy.reason)} · <strong>Tempo :</strong> ${esc(hyp.tempo)}</div>
                  `}
                </div>
              ` : ''}

              ${hist.length ? (() => {
                const lastH = hist[hist.length - 1];
                const lastSummary = lastH.sets.map(ps => isC ? `${ps.reps}m@${ps.weight}` : isBW ? `${ps.reps}r` : `${ps.weight}×${ps.reps}`).join(' · ');
                return `
                  <div class="surface-subtle px-2-5 py-1-5 text-xs flex flex-wrap items-center justify-between gap-1-5" style="background:rgba(255,255,255,0.03);border:1px solid var(--border);">
                    <span class="min-w-0">🕒 <strong>Dernière fois (${fmtDateShort(lastH.date)}) :</strong> <span class="tabular-nums">${esc(lastSummary)}</span></span>
                    ${!isC && !isBW && bestHist1RM > 0 ? `<span class="text-primary font-semibold tabular-nums shrink-0">Rec. ${bestHist1RM} kg</span>` : ''}
                  </div>`;
              })() : ''}

              ${isCable && !isC ? `
                <div class="flex flex-wrap items-center justify-between gap-1-5">
                  <div class="flex items-center gap-1 flex-wrap">
                    <span class="text-xs muted">Inspire FTX :</span>
                    <button type="button" data-action="set-load-mode" data-ex-idx="${exIdx}" data-mode="1p" class="btn-pill ${loadMode === '1p' ? 'btn-primary' : 'btn-secondary'}" style="padding:3px 9px;font-size:11px;">1 Poulie (Pl. 0–15)</button>
                    <button type="button" data-action="set-load-mode" data-ex-idx="${exIdx}" data-mode="2p" class="btn-pill ${loadMode === '2p' ? 'btn-primary' : 'btn-secondary'}" style="padding:3px 9px;font-size:11px;">2 Poulies</button>
                    <button type="button" data-action="set-load-mode" data-ex-idx="${exIdx}" data-mode="kg" class="btn-pill ${loadMode === 'kg' ? 'btn-primary' : 'btn-secondary'}" style="padding:3px 9px;font-size:11px;">kg</button>
                  </div>
                  <button type="button" data-action="open-ftx-table" class="text-link text-xs">📐 Table FTX</button>
                </div>
              ` : ''}

              <!-- Ergonomic Card Rows per Set -->
              <div class="stack-2">
                ${entry.sets.map((s, sIdx) => {
                  const prev = sug.prevSets[sIdx] || (sug.prevSets.length ? sug.prevSets[sug.prevSets.length - 1] : null);
                  const pTxt = prev ? (isC ? `${prev.reps}m @ ${prev.weight}` : isBW ? `${prev.reps} reps` : `${prev.weight} kg × ${prev.reps}`) : '1re fois';
                  const plateObj = (loadMode === '1p' || loadMode === '2p') ? kgToNearestFtxPlate(s.weight, loadMode) : null;
                  const plateIdx = plateObj ? plateObj.plate : 0;
                  const convKg = plateObj ? (loadMode === '2p' ? plateObj.p2Kg : plateObj.p1Kg) : Number(s.weight || 0);
                  const convLbs = plateObj ? (loadMode === '2p' ? plateObj.p2Lbs : plateObj.p1Lbs) : 0;
                  const nearP1 = isCable && loadMode === 'kg' ? kgToNearestFtxPlate(s.weight, '1p') : null;
                  const rirVal = Math.max(0, 10 - (Number(s.rpe) || 8));
                  const rirLabel = rirVal === 0 ? 'Échec' : `RIR ${rirVal}`;
                  return `
                    <div class="set-row-card ${s.done ? 'done' : ''}">
                      <div class="flex justify-between items-center text-xs">
                        <span class="font-bold">Série ${sIdx + 1} ${s.isPR ? '<span class="badge badge-primary">💥 PR !</span>' : ''}</span>
                        <div class="flex items-center gap-2">
                          <span class="muted tabular-nums">Préc. : ${esc(pTxt)}</span>
                          <button data-action="cycle-rpe" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="badge" style="cursor:pointer;border:none;" title="Reps en réserve (cliquer pour changer)">${rirLabel}</button>
                          <button data-action="remove-set" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="text-link muted text-xs" title="Supprimer">✕</button>
                        </div>
                      </div>

                      <div class="flex flex-wrap items-end justify-between gap-2">
                        <!-- Weight OR Inspire FTX Plate Selector -->
                        <div>
                          <div class="text-xs muted mb-1">${esc(c1)}</div>
                          ${(loadMode === '1p' || loadMode === '2p') ? `
                            <div class="stepper">
                              <button type="button" data-action="step-plate" data-delta="-1" data-mode="${loadMode}" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="step-btn">−</button>
                              <select data-live-plate="${loadMode}" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="step-input tabular-nums" style="width:74px;font-size:12px;">
                                ${INSPIRE_FTX_PLATES.map(r => `<option value="${r.plate}" ${r.plate === plateIdx ? 'selected' : ''}>Pl. #${r.plate}</option>`).join('')}
                              </select>
                              <button type="button" data-action="step-plate" data-delta="1" data-mode="${loadMode}" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="step-btn">+</button>
                            </div>
                            <div class="text-xs font-semibold text-primary tabular-nums mt-1">= ${convKg} kg (${convLbs} lbs)</div>
                          ` : `
                            <div class="stepper">
                              <button type="button" data-action="step-val" data-field="weight" data-delta="${-stepVal}" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="step-btn">−</button>
                              <input type="number" inputmode="decimal" step="${isC ? '0.1' : '0.5'}" min="0" value="${s.weight}" data-live-input="weight" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="step-input tabular-nums" />
                              <button type="button" data-action="step-val" data-field="weight" data-delta="${stepVal}" data-ex-idx="${exIdx}" data-set-idx="${sIdx}" class="step-btn">+</button>
                            </div>
                            ${nearP1 ? `<div class="text-xs muted tabular-nums mt-1" style="font-size:10.5px;">≈ Pl. #${nearP1.plate} (1P)</div>` : ''}
                          `}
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
    const disc = computeDisciplineInfo();
    const bounties = getWeeklyBounties();

    return `
      <div class="stack-4">
        <!-- SCEAUX DES 8 COLOSSES & LIGUE DES CENDRES -->
        <section class="surface-card p-4 stack-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="text-sm font-bold">🏅 Sceaux des 8 Colosses (${camp.unlockedBadges.length}/8)</div>
            <button data-action="open-league" class="btn-secondary px-2-5 py-1 text-xs">⚔️ Ligue des Cendres (Conseil des 4)</button>
          </div>
          <div class="badge-case">
            ${STORY_CHAPTERS.map((ch, idx) => {
              const earned = idx < camp.defeatedCount;
              return `
                <button data-action="open-chapter-lore" data-idx="${idx}" class="badge-slot ${earned ? 'badge-slot-earned' : ''}" style="cursor:pointer;" title="${esc(ch.badge.name)} — ${esc(ch.bossName)}">
                  ${renderBadgeSVG(ch.badge, earned, 38)}
                  <span class="text-xs truncate w-full ${earned ? 'font-bold' : 'muted'}" style="font-size:10.5px;">${esc(ch.badge.name.replace('Badge ', ''))}</span>
                </button>
              `;
            }).join('')}
          </div>
        </section>

        <!-- HONNEUR RDR2, DISCIPLINE & CONTRATS WANTED -->
        <section class="grid grid-auto-2 gap-4">
          <div class="surface-card p-4 stack-3">
            <div class="flex items-center justify-between gap-2">
              <div class="text-xs font-bold">🤠 HONNEUR &amp; DISCIPLINE</div>
              <button data-action="open-reminders" class="btn-secondary px-2-5 py-1 text-xs">🔔 Rappels</button>
            </div>
            <div class="grid grid-3 gap-2 text-center">
              <div class="surface-subtle p-2">
                <div class="text-xs muted">Flamme</div>
                <div class="text-base font-bold text-primary tabular-nums">🔥 ${disc.streak}j</div>
              </div>
              <div class="surface-subtle p-2">
                <div class="text-xs muted">Bouclier</div>
                <div class="text-sm font-bold ${disc.graceShieldReady ? 'text-success' : 'muted'}">${disc.graceShieldReady ? '🛡️ Actif' : 'Utilisé'}</div>
              </div>
              <div class="surface-subtle p-2">
                <div class="text-xs muted">Bonus XP</div>
                <div class="text-base font-bold text-success tabular-nums">+${Math.round(disc.xpStreakBonus * 100)}%</div>
              </div>
            </div>
            <div class="stack-1">
              <div class="flex justify-between text-xs mb-1">
                <span class="font-semibold">Honneur : ${esc(disc.honorTitle)}</span>
                <span class="tabular-nums font-bold">${disc.honor}/100</span>
              </div>
              <div class="honor-track"><div class="honor-marker" style="left:${disc.honor}%;"></div></div>
              <div class="text-xs muted mt-2">Ta régularité, tes PR et tes Contrats <strong>WANTED</strong> font grimper ton Honneur et ton <strong>Bonus XP (+${Math.round(disc.xpStreakBonus * 100)} %)</strong>.</div>
            </div>
          </div>

          <div class="surface-card p-4 stack-2">
            <div class="flex items-center justify-between gap-2">
              <div class="text-xs font-bold">📜 CONTRATS DE PRIME (WANTED · HEBDO)</div>
              <span class="text-xs muted">Sem. ${getCurrentWeekKey().split('-')[1]}</span>
            </div>
            <div class="stack-2">
              ${bounties.map(b => `
                <div class="wanted-card ${b.done ? 'wanted-card-done' : ''}">
                  <div class="flex items-center justify-between gap-2">
                    <div class="min-w-0">
                      <div class="text-xs font-bold">${esc(b.title)}</div>
                      <div class="text-xs muted">${esc(b.desc)} (${b.current}/${b.target})</div>
                    </div>
                    ${b.claimed
                      ? `<span class="badge badge-success shrink-0">✓ Encaissé</span>`
                      : b.done
                      ? `<button data-action="claim-bounty" data-id="${b.id}" class="btn-primary px-2-5 py-1 text-xs shrink-0">🎁 Encaisser</button>`
                      : `<span class="text-xs font-semibold text-warning shrink-0">${esc(b.rewardText)}</span>`}
                  </div>
                  <div class="bar-track bar-track-sm mt-1"><div class="bar-fill" style="width:${b.pct}%;background:${b.done ? 'var(--success)' : '#f59e0b'};"></div></div>
                </div>
              `).join('')}
            </div>
          </div>
        </section>

        <!-- Epic Story Grimoire (God of War × RDR2) -->
        <section class="surface-card p-4 stack-3">
          <div>
            <h2 class="text-base font-bold" style="margin:0;">📖 Les Cendres de la Forge — Le Carnet de Fer</h2>
            <div class="journal-box text-xs mt-2">${esc(SAGA_PROLOGUE)}</div>
          </div>

          <div class="stack-2">
            ${STORY_CHAPTERS.map((ch, idx) => {
              const defeated = idx < camp.defeatedCount;
              const active = idx === camp.currentIdx && !camp.allCleared;
              const locked = idx > camp.currentIdx;
              const stages = getActStages(ch, idx);
              const actHp = stages.reduce((a, s) => a + s.hp, 0);
              const dil = CAMP_DILEMMAS.find(d => d.actIdx === idx);
              const savedChoice = dil ? state.rpg?.storyChoices?.[dil.id] : null;
              return `
                <div class="surface-subtle p-3 ${active && camp.isEnraged ? 'boss-enraged-box' : ''}" style="${active && !camp.isEnraged ? 'border-color:var(--primary);' : ''}${locked ? 'opacity:0.55;' : ''}">
                  <div class="flex flex-wrap justify-between items-center gap-2 mb-1">
                    <div class="flex items-center gap-2-5">
                      ${renderBadgeSVG(ch.badge, defeated, 38)}
                      <div>
                        <div class="text-xs font-bold text-primary">${esc(ch.actLabel)} — ${esc(ch.title)}</div>
                        <div class="text-sm font-bold">${esc(ch.bossName)} <span class="text-xs muted font-medium">(4 combats · ${fmtNum(actHp)} PV)</span></div>
                      </div>
                    </div>
                    <div class="flex items-center gap-1-5 flex-wrap">
                      ${!locked && dil ? (savedChoice
                        ? `<span class="badge badge-success">${savedChoice.key === 'A' ? '🤠 Honneur' : '🪓 Fureur'}</span>`
                        : `<span class="badge" style="background:rgba(245,158,11,0.16);color:#f59e0b;border:1px solid rgba(245,158,11,0.35);">🔥 Choix dispo</span>`) : ''}
                      <span class="badge ${defeated ? 'badge-success' : active ? (camp.isEnraged ? 'badge-error' : 'badge-primary') : ''}">
                        ${defeated ? 'Terrassé ✓' : active ? `${camp.isBossStage ? '👑 Boss ' : `⚔️ ${camp.stageIdxInAct + 1}/3 · `}${camp.bossHpPct}% PV` : 'Verrouillé'}
                      </span>
                      ${!locked ? `<button data-action="open-chapter-lore" data-idx="${idx}" class="btn-primary px-2-5 py-1 text-xs">📖 Lire &amp; Choisir</button>` : ''}
                    </div>
                  </div>
                  <div class="text-xs muted">${defeated ? esc(ch.victoryText) : locked ? `Terrasse ${esc(STORY_CHAPTERS[idx - 1].bossName)} pour débloquer cet Acte.` : esc(ch.journal)}</div>
                  <div class="text-xs mt-1">Butin : <strong>${ch.badge.icon} ${esc(ch.badge.name)}</strong> + ${ch.relic.icon} ${esc(ch.relic.name)} (${esc(ch.relic.bonus)}) · +${ch.rewardXP} XP</div>
                </div>
              `;
            }).join('')}
          </div>
        </section>

        <!-- CHASSES AUX MYTHES (VALKYRIES × ANIMAUX LÉGENDAIRES RDR2) -->
        ${(() => {
          const myths = getMythHunts();
          const claimedCnt = myths.filter(m => m.claimed).length;
          return `
            <section class="surface-card p-4 stack-3">
              <div class="flex flex-wrap justify-between items-center gap-2">
                <div>
                  <h2 class="text-base font-bold" style="margin:0;">🗺️ Chasses aux Mythes (${claimedCnt}/${myths.length})</h2>
                  <div class="text-xs muted">Épreuves secrètes inspirées des Valkyries et Bêtes Légendaires</div>
                </div>
              </div>
              <div class="grid grid-auto-2 gap-3">
                ${myths.map(m => `
                  <div class="surface-subtle p-3 stack-2" style="${m.claimed ? 'border-color:var(--success);' : m.done ? 'border-color:#f59e0b;' : ''}">
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <div class="text-sm font-bold">${m.icon} ${esc(m.title)}</div>
                        <div class="text-xs text-primary font-semibold">${esc(m.subtitle)}</div>
                      </div>
                      ${m.claimed
                        ? `<span class="badge badge-success shrink-0">🏆 ${esc(m.trophy)}</span>`
                        : m.done
                        ? `<button data-action="claim-myth" data-id="${m.id}" class="btn-primary px-2-5 py-1 text-xs shrink-0">🎁 +${m.xpReward} XP</button>`
                        : `<span class="badge shrink-0">+${m.xpReward} XP</span>`}
                    </div>
                    <div class="text-xs muted" style="line-height:1.5;">${esc(m.lore)}</div>
                    <div class="flex justify-between text-xs tabular-nums">
                      <span>${esc(m.reqLabel)}</span>
                      <strong>${fmtNum(m.current)} / ${fmtNum(m.target)} ${m.unit}</strong>
                    </div>
                    <div class="bar-track bar-track-sm"><div class="bar-fill" style="width:${m.pct}%;background:${m.done ? 'var(--success)' : '#f59e0b'};"></div></div>
                  </div>
                `).join('')}
              </div>
            </section>
          `;
        })()}

        <!-- 16 HAUTS FAITS DE FER (SUCCÈS & TITRES) -->
        ${(() => {
          const achs = getWarriorAchievements();
          const doneCnt = achs.filter(a => a.done).length;
          return `
            <section class="surface-card p-4 stack-3">
              <div class="flex flex-wrap justify-between items-center gap-2">
                <div>
                  <h2 class="text-base font-bold" style="margin:0;">🏛️ Hauts Faits de Fer (${doneCnt}/${achs.length})</h2>
                  <div class="text-xs muted">Trophées gravés à vie dans ton Carnet de Guerrier</div>
                </div>
              </div>
              <div class="grid grid-auto-2 gap-2">
                ${achs.map(a => `
                  <div class="surface-subtle p-2-5 flex items-center gap-2-5" style="${a.done ? 'border-color:rgba(34,197,94,0.45);background:rgba(34,197,94,0.06);' : 'opacity:0.58;'}">
                    <span style="font-size:20px;line-height:1;">${a.done ? a.icon : '🔒'}</span>
                    <div class="min-w-0">
                      <div class="text-xs font-bold">${esc(a.title)} ${a.done ? '✓' : ''}</div>
                      <div class="text-xs muted" style="font-size:10.5px;">${esc(a.desc)}</div>
                    </div>
                  </div>
                `).join('')}
              </div>
            </section>
          `;
        })()}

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
    const muscleSets = getMuscleSetsLast7Days();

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

        <!-- GROSSE COURBE DE PROGRESSION DU GUERRIER (PUISSANCE PC & 5 STATS MUSCU) -->
        ${(() => {
          const wHist = getWarriorStatsHistory();
          const wComp = getCompanionInfo();
          const curCurve = ui.warriorCurve || 'power';
          const curveTabs = [
            { id: 'power', label: '⚡ Puissance (PC)', unit: 'PC' },
            { id: 'ATK',   label: '🔥 Pecs (ATK)',     unit: 'pts' },
            { id: 'DEF',   label: '🛡️ Dos (DEF)',      unit: 'pts' },
            { id: 'CORE',  label: '⚡ Abdos (CORE)',   unit: 'pts' },
            { id: 'VIT',   label: '🦵 Jambes (VIT)',   unit: 'pts' },
            { id: 'TEC',   label: '💪 Bras (TEC)',     unit: 'pts' }
          ];
          const activeTab = curveTabs.find(t => t.id === curCurve) || curveTabs[0];
          const wPoints = wHist.map(pt => ({ label: pt.label, value: pt[activeTab.id] }));
          const wStart = wPoints.length ? wPoints[0].value : 0;
          const wEnd = wPoints.length ? wPoints[wPoints.length - 1].value : 0;
          const wDelta = wEnd - wStart;
          return `
            <section class="surface-card p-4 stack-3">
              <div class="flex flex-wrap justify-between items-center gap-2">
                <div>
                  <h2 class="text-base font-bold" style="margin:0;">📈 Courbe de Progression du Guerrier</h2>
                  <div class="text-xs muted">Niv. ${wComp.level} · ${esc(wComp.tier.title)} · Évolution séance après séance</div>
                </div>
                <span class="badge badge-success tabular-nums">${wDelta >= 0 ? '+' : ''}${fmtNum(wDelta, 0)} ${activeTab.unit}</span>
              </div>
              <div class="flex gap-1-5 no-scrollbar" style="overflow-x:auto;">
                ${curveTabs.map(ct => `<button data-action="select-warrior-curve" data-curve="${ct.id}" class="btn-pill ${curCurve === ct.id ? 'btn-primary' : 'btn-secondary'}">${esc(ct.label)}</button>`).join('')}
              </div>
              ${renderLineChartSVG(wPoints, activeTab.unit)}
            </section>
          `;
        })()}

        <!-- VOLUME 7J (HARD · INTENSE · MIDDLE) -->
        <section class="surface-card p-4 stack-3">
          <div class="flex justify-between items-center">
            <h3 class="text-sm font-bold" style="margin:0;">📊 Volume 7 jours (HARD · INTENSE · MIDDLE)</h3>
            <span class="text-xs muted">Séries / cible</span>
          </div>
          <div class="grid grid-auto-2 gap-3">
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
          <h3 class="text-sm font-bold" style="margin:0;">Historique des séances (${state.workouts.length})</h3>
          ${!recent.length ? `<div class="text-xs muted text-center p-4">Aucune séance enregistrée.</div>` : `
            <div class="divide-y">
              ${recent.map(wk => `
                <div class="py-2 flex flex-wrap justify-between items-center gap-2 text-xs">
                  <button data-action="view-workout-detail" data-id="${wk.id}" class="min-w-0 text-left flex-1" style="background:none;border:none;color:inherit;cursor:pointer;padding:0;">
                    <div class="text-sm font-medium">${esc(wk.name)} <span class="text-xs muted">· ${fmtDateShort(wk.date)}</span></div>
                    <div class="muted">${getWorkoutSetCount(wk)} sér. · ${fmtNum(Math.round(getWorkoutVolume(wk)))} kg · ${wk.durationMin || 45} min${wk.notes ? ` · ${esc(wk.notes)}` : ''}</div>
                  </button>
                  <div class="flex items-center gap-2 tabular-nums shrink-0">
                    <button data-action="view-workout-detail" data-id="${wk.id}" class="btn-secondary px-2 py-1 text-xs">👁️ Détails</button>
                    <button data-action="delete-workout" data-id="${wk.id}" class="text-link text-error" title="Supprimer cette séance">✕</button>
                  </div>
                </div>
              `).join('')}
            </div>
          `}
        </section>
      </div>
    `;
  }

  function openWorkoutDetailModal(wkId) {
    const wk = (state.workouts || []).find(w => w.id === wkId);
    if (!wk) return;
    const totalVol = Math.round(getWorkoutVolume(wk));
    const totalSets = getWorkoutSetCount(wk);
    openModal(`📋 ${wk.name} — ${fmtDateShort(wk.date)}`, `
      <div class="stack-3">
        <div class="grid grid-3 gap-2 text-center">
          <div class="surface-subtle p-2"><div class="text-xs muted">Volume</div><div class="font-bold tabular-nums">${fmtNum(totalVol)} kg</div></div>
          <div class="surface-subtle p-2"><div class="text-xs muted">Séries</div><div class="font-bold tabular-nums">${totalSets}</div></div>
          <div class="surface-subtle p-2"><div class="text-xs muted">Durée</div><div class="font-bold tabular-nums">${wk.durationMin || 45} min</div></div>
        </div>
        ${wk.notes ? `<div class="surface-subtle p-2-5 text-xs"><strong>Note :</strong> ${esc(wk.notes)}</div>` : ''}
        <div class="stack-2">
          ${(wk.exercises || []).map(e => {
            const ex = getExerciseById(e.exerciseId);
            const exName = ex ? ex.name : e.exerciseId;
            const isC = ex && ex.type === 'cardio', isBW = ex && ex.type === 'bodyweight';
            const sets = e.sets || [];
            const best1RM = (!isC && !isBW && sets.length) ? Math.max(...sets.map(s => calcE1RM(Number(s.weight) || 0, Number(s.reps) || 0))) : 0;
            return `
              <div class="surface-subtle p-2-5 stack-1">
                <div class="flex items-center justify-between gap-2 text-xs">
                  <strong class="truncate">${esc(exName)}</strong>
                  ${best1RM > 0 ? `<span class="badge">e1RM ${best1RM} kg</span>` : ''}
                </div>
                <div class="flex flex-wrap gap-1-5 text-xs tabular-nums">
                  ${sets.map((s, i) => {
                    const rir = Math.max(0, 10 - (Number(s.rpe) || 8));
                    const txt = isC ? `${s.reps}m @ ${s.weight}` : isBW ? `${s.reps}r${Number(s.weight) > 0 ? ` (+${s.weight}kg)` : ''}` : `${s.weight} kg × ${s.reps}`;
                    return `<span class="badge ${s.isPR ? 'badge-primary' : ''}">S${i + 1}: ${esc(txt)} · ${rir === 0 ? 'Échec' : `RIR ${rir}`}${s.isPR ? ' 💥' : ''}</span>`;
                  }).join('')}
                </div>
              </div>`;
          }).join('')}
        </div>
        <button data-action="close-modal" class="btn-primary w-full py-2 text-xs">Fermer</button>
      </div>
    `);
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

  const STORY_CHAPTER_SCENES = [
    {
      location: 'Canyon de Basalte · Aube grise, vent sec',
      scene1: 'La piste s’arrête là où la terre rouge cède la place au basalte noir. Il fait encore nuit quand {WARRIOR} descend de la selle de Loup. L’étalon noir souffle deux panaches de vapeur blanche dans le froid ; ses sabots frappent la roche comme des enclumes. Derrière vous, la vieille version de toi-même — celle qui remettait à demain — s’efface dans le brouillard. On ne rachète pas ses dettes avec de belles paroles, partenaire. On les paie comptant, en fonte et en sueur.',
      scene2: 'Autour d’un maigre feu de brindilles, Stanley pose son museau sur ton genou avant de fixer la faille du canyon, les crocs à peine découverts. Tu serres tes sangles autour des poignets. « Trois gardes barrent la gorge avant KRAAG, murmures-tu en caressant l’encolure de Loup. Aucun dieu ne viendra pousser la barre à notre place. Alors on se lève, et on casse la pierre. »',
      clash: 'Au fond de la carrière, la montagne elle-même se met à marcher. KRAAG arrache un pilier de granit d’une main. Stanley bondit sur son flanc pour attirer sa garde pendant que {WARRIOR} avance droit sous l’ombre du géant, la cage thoracique haute et les yeux froids.',
      epilogue: 'Quand le granit s’effondre enfin, un silence immense retombe sur la vallée. Tu essuies la craie et la poussière de ton front. Stanley pose une patte fière sur les décombres pendant que tu attaches le Sceau de la Carrière à la selle de Loup. Le premier serment est gravé dans le fer.'
    },
    {
      location: 'Quais Noirs de l’Enclume · Pluie glaciale',
      scene1: 'La pluie tombe à l’horizontale sur les pontons pourris, cinglant les joues comme du gravier. La robe noire de Loup luit comme de l’obsidienne sous l’averse, imperturbable. Tes épaules portent encore la brûlure de la veille. Un homme faible cherche un toit quand l’orage éclate. {WARRIOR} marche droit dans la tempête jusqu’à ce que ses mains ne tremblent plus.',
      scene2: 'Sous l’auvent d’une vieille fonderie côtière, tu frottes le pelage trempé de Stanley avec un chiffon sec. L’eau noire monte déjà le long des piliers. « Les faibles prient pour des mers calmes, grondes-tu en chargeant les disques. Nous, on devient l’orage. »',
      clash: 'Une vague glaciale brise la jetée : VEXAR émerge des abysses, cuirassé d’écume et d’acier marin. Loup hennit dans le tonnerre pour briser la peur. Chaque développé incliné, chaque série poussée jusqu’à la brûlure fend la carapace de la chimère.',
      epilogue: 'Les nuages noirs se déchirent sur l’horizon d’acier. La mer se tait enfin. Tu glisses le Sceau du Maelström sous ton manteau : la tempête n’est plus dehors, elle bat dans ta poitrine.'
    },
    {
      location: 'Crête des Tonnerres · Pins calcinés, altitude 2 100 m',
      scene1: 'Le vent des cimes arrache la neige aux rochers et siffle entre les pins foudroyés. Loup grimpe le sentier glacé d’un pas sûr, muscles bandés sous sa robe d’encre. Les anciens du col racontent que personne ne survit à la Crête sans un dos taillé dans le granit. Là-haut, les éclairs dessinent déjà la silhouette titanesque de MALTHOR.',
      scene2: 'Au bivouac, Stanley dort en rond contre ta botte, une oreille toujours tendue vers la nuit. Tu regardes tes paumes calleuses à la lueur des braises. « On a fait trop de chemin pour plier devant un géant de ferraille, souffles-tu. Demain, on tire jusqu’à décrocher le ciel. »',
      clash: 'MALTHOR abat ses chaînes électrifiées sur la crête. La roche éclate en gerbes d’étincelles. Stanley déchire la brume en aboyant ; {WARRIOR} verrouille sa prise sur la barre de traction. La gravité n’est qu’un dieu jaloux — et ce soir, tu le mets à genoux.',
      epilogue: 'Le tonnerre meurt au loin. Tes omoplates brûlent d’une fatigue propre, honnête, celle des hommes qui ne trichent jamais. MALTHOR n’est plus qu’une carcasse fumante dans la neige.'
    },
    {
      location: 'Marais des Ronces · Brume toxique et cendres tièdes',
      scene1: 'Ici, l’air est épais et colle aux poumons. C’est le tombeau des résolutions faciles : l’endroit où la majorité des hommes abandonnent, non par manque de talent, mais parce que la discipline quotidienne use ceux qui n’ont pas de cœur. Les sabots de Loup broient les épines sans ralentir.',
      scene2: 'Stanley renifle la piste à travers la brume grisâtre et revient se coller contre ta jambe. Tu vérifies les sangles de la selle. « Un torse large sur un tronc faible, c’est un chêne creux qui tombe au premier vent, notes-tu dans ton carnet. On forge le ventre et les jambes, ou on reste dans la boue. »',
      clash: 'SYLVANA se déploie entre les arbres morts, ses lianes de cendre fouettant le sol. {WARRIOR} plante ses talons dans la terre noire, gaine son tronc comme un mur de pierre et réduit son domaine en braises série après série.',
      epilogue: 'L’aube perce enfin la canopée calcinée. Le parfum de résine remplace le poison. Tu attaches le Sceau des Ronces : ni la lassitude ni la douleur n’ont prise sur toi.'
    },
    {
      location: 'Cimetière des Serments · Nuit sans lune',
      scene1: 'Il y a des soirs où la barre semble peser le double avant même d’y toucher. C’est dans ces nuits-là que rôde MORVATH. Il n’a pas besoin de lame : il parle avec la voix de toutes tes vieilles excuses, celle qui murmure que tu en as déjà assez fait cette semaine.',
      scene2: 'Le feu de camp éclaire à peine les stèles brisées. Loup baisse la tête contre ton épaule, silencieux, tandis que Stanley fixe l’obscurité sans ciller. « Personne ne regarde si tu lâches, chuchote le vent. — Si, réponds-tu en serrant les poings. Moi, je regarde. »',
      clash: 'MORVATH surgit du brouillard comme une lame d’obsidienne. Seuls les records personnels arrachés au mental percent son voile. {WARRIOR} frappe avec la froideur d’un vieux flingueur et la rage d’un Spartiate.',
      epilogue: 'Le brouillard s’évapore d’un coup sec. Pour la première fois, le silence dans ta tête est total — juste le cliquetis franc des disques qu’on repose après un nouveau PR.'
    },
    {
      location: 'Caldeira du Sang · Fournaise volcanique',
      scene1: 'La chaleur ici fait fondre les faux durs dès le premier kilomètre. Les pierres rouges fument sous les sabots ferrés de Loup, mais l’étalon noir ne recule pas d’un pouce. C’est dans cette fournaise que des mois de volume naturel se transforment en densité brute — sans chimie, sans raccourci, rien que du sang et du temps.',
      scene2: 'Tu partages ta gourde avec Stanley à l’ombre d’un bloc de lave refroidie. La sueur perle sur tes cicatrices. « Le feu ne détruit pas le vrai acier, grondes-tu en regardant le cratère. Il brûle juste tout ce qui n’a rien à faire là. »',
      clash: 'PYROTH frappe son enclume de magma et fait trembler la montagne entière. {WARRIOR} avance dans la braise sans détourner le regard, chaque tonne soulevée refroidissant la fureur du seigneur volcanique.',
      epilogue: 'La lave se fige en verre noir sous tes bottes. Le Sceau du Brasier pulse d’une lueur sombre : tu es officiellement trempé au feu.'
    },
    {
      location: 'Pic des Dragons · Neige rouge au crépuscule',
      scene1: 'À cette altitude, il n’y a plus ni foule, ni applaudissements, ni regards. Seulement le vent qui tranche la peau, la neige rougie par le couchant, et la vérité nue de ce que tu vaux à 1m77 pour 80 kg, 100 % naturel. Loup fend les congères ; Stanley court dans son sillage comme une ombre fauve.',
      scene2: 'Assis sur un éperon glacé, tu ouvres ton Carnet de Fer. Les pages sont presque pleines. Tu poses une main sur le crâne de Stanley. « On n’a jamais eu besoin de devenir quelqu’un d’autre, mon vieux. On avait juste besoin de ne jamais s’arrêter. »',
      clash: 'VYRAX déploie ses ailes titanesques devant le soleil mourant. Son souffle fait plier la roche, mais {WARRIOR} reste debout, inébranlable, et arrache au dragon l’aveu de sa puissance.',
      epilogue: 'L’Empereur Draconique incline sa tête immense avant de disparaître dans les nuages. Il ne reste plus qu’une seule porte devant vous : le Trône du Panthéon.'
    },
    {
      location: 'Le Panthéon de Cendre · Lever de soleil sanglant',
      scene1: 'On y est, partenaire. Une année entière de poussière, de fonte, de séances faites à la sueur du front les soirs de fatigue comme les matins de rage. En regardant tes mains, tu reconnais chaque cicatrice, chaque disque ajouté, chaque promesse tenue quand personne ne regardait.',
      scene2: 'Le soleil se lève rouge sang derrière les colonnes brisées. Tu caresses l’encolure noire de Loup, tu poses une main sur l’épaule de Stanley. « Si c’est ici qu’on doit tout laisser sur la pierre, murmures-tu, alors on le fera debout, la barre haute, avec nos huit sceaux et notre honneur intact. »',
      clash: 'Sur le trône se lève KRONOS-FER — non pas un monstre étranger, mais le reflet titanesque de ton potentiel absolu. Stanley hurle vers les cieux, Loup se cabre dans les braises, et {WARRIOR} livre le combat de sa vie.',
      epilogue: 'Les portes du Panthéon s’ouvrent sur une vallée dorée et silencieuse. Tu ranges le 8e Sceau et refermes le Carnet de Fer. L’errant du Jour 1 n’est plus : tu es devenu une légende naturelle — le Dieu de la Fonte.'
    }
  ];

  // 8 INTERACTIVE CAMPFIRE DILEMMAS (Arthur Morgan Honor vs Kratos Fury)
  const CAMP_DILEMMAS = [
    {
      id: 'dil_act1', actIdx: 0, title: 'Le Pilleur gelé sur la piste',
      icon: '🔥',
      setup: 'En revenant de la carrière, Stanley s’arrête net devant un ancien mercenaire effondré dans la neige, une jambe cassée. Il porte une sacoche de vivres et une hache d’acier trempé. Loup piaffe nerveusement dans la brume.',
      choiceA: {
        label: '🤠 Voie de l’Honneur — Le hisser sur Loup jusqu’au relais',
        honorDelta: 8, xpBonus: 250,
        outcome: 'Tu partages ton feu et le déposes vivant au relais avant l’aube. « Je croyais que les hommes comme toi n’existaient plus… » souffle-t-il. L’honneur pèse lourd, mais il te garde droit.'
      },
      choiceB: {
        label: '🪓 Voie de la Fureur — Prendre son acier et poursuivre seul',
        honorDelta: -4, xpBonus: 420,
        outcome: 'La montagne ne fait pas de charité. Tu prends sa hache et sa ration pour Stanley, et tu reprends la route dans le vent glacé. « La pitié est un luxe pour ceux qui ne combattent pas les dieux. »'
      }
    },
    {
      id: 'dil_act2', actIdx: 1, title: 'La Cloche des Quais Noirs',
      icon: '🌊',
      setup: 'Pendant l’averse, une barque de pêcheurs dérive vers les récifs de VEXAR. Si tu descends retenir l’amarre à mains nues, tu vas t’arracher les paumes avant ton prochain combat.',
      choiceA: {
        label: '🤠 Voie de l’Honneur — Saisir l’amarre et tirer le bateau au sec',
        honorDelta: 10, xpBonus: 300,
        outcome: 'Tes avant-bras brûlent, la corde te mord la peau, mais la barque touche le quai. Stanley aboie dans l’écume. Les marins te saluent en silence : la vraie force sert à protéger.'
      },
      choiceB: {
        label: '🪓 Voie de la Fureur — Garder tes mains intactes pour VEXAR',
        honorDelta: -5, xpBonus: 480,
        outcome: 'Tu détournes le regard et serres tes bandages. Si tu tombes demain, la côte entière disparaîtra sous les flots. Un guerrier choisit ses batailles sans trembler.'
      }
    },
    {
      id: 'dil_act3', actIdx: 2, title: 'La Meute Blanche de la Crête',
      icon: '⚡',
      setup: 'En pleine nuit, trois loups des neiges encerclent le campement. Stanley se place devant toi, poil hérissé, prêt à bondir. Leur chef boite d’une vieille blessure de piège.',
      choiceA: {
        label: '🤠 Voie de l’Honneur — Jeter un morceau de viande et tenir son regard',
        honorDelta: 8, xpBonus: 350,
        outcome: 'Tu lances une ration dans la neige sans reculer d’un pas. Le mâle alpha incline la tête et disparaît avec sa meute. Loup souffle calmement : même les bêtes respectent un roi tranquille.'
      },
      choiceB: {
        label: '🪓 Voie de la Fureur — Charger avec Stanley pour briser la meute',
        honorDelta: -4, xpBonus: 550,
        outcome: 'Un rugissement déchire la nuit. Stanley et toi foncez dans la neige rouge. En dix secondes, la crête comprend qui règne sur ces montagnes.'
      }
    },
    {
      id: 'dil_act4', actIdx: 3, title: 'L’Autel des Faibles',
      icon: '🌿',
      setup: 'Au cœur du marais, un vieux forgeron te propose une fiole d’élixir sombre : « Une goutte, et ta fatigue disparaît ce soir. Personne n’en saura rien. »',
      choiceA: {
        label: '🤠 Voie de l’Honneur — Briser la fiole sous ta botte (100 % Natty)',
        honorDelta: 12, xpBonus: 450,
        outcome: 'Le verre éclate dans la boue. « Tout ce que je construis, je le dois à mes mains et à ma sueur. » Le forgeron sourit à travers ses dents noircies : « Alors tu passeras les ronces. »'
      },
      choiceB: {
        label: '🪓 Voie de la Fureur — Brûler son campement de charlatan',
        honorDelta: -3, xpBonus: 600,
        outcome: 'Tu renverses son brasero dans ses fioles truquées. Aucun poison ne souillera cette vallée tant que tu marches dedans.'
      }
    },
    {
      id: 'dil_act5', actIdx: 4, title: 'La Tombe sans Nom',
      icon: '👻',
      setup: 'Dans le Cimetière des Serments, tu découvres une plaque gravée à ton propre nom : un piège mental de MORVATH qui te montre la vie facile que tu aurais eue si tu avais abandonné.',
      choiceA: {
        label: '🤠 Voie de l’Honneur — Poser ta main sur la pierre et accepter ton passé',
        honorDelta: 10, xpBonus: 500,
        outcome: '« J’ai fait des erreurs, partenaire. Mais je ne suis plus cet homme-là. » La stèle se fend d’elle-même dans une lumière douce.'
      },
      choiceB: {
        label: '🪓 Voie de la Fureur — Pulvériser la stèle d’un coup de masse',
        honorDelta: -4, xpBonus: 700,
        outcome: 'La pierre vole en éclats sous ton coup. Tu ne fais pas la paix avec tes faiblesses : tu les réduis en poussière.'
      }
    },
    {
      id: 'dil_act6', actIdx: 5, title: 'Le Marteau du Volcan',
      icon: '🔥',
      setup: 'Dans la Caldeira, une enclume ancienne brûle au milieu d’un pont de lave. Un jeune apprenti n’arrive pas à soulever le marteau de son père tombé au combat.',
      choiceA: {
        label: '🤠 Voie de l’Honneur — Lui montrer la prise et soulever avec lui',
        honorDelta: 10, xpBonus: 550,
        outcome: 'Tu places ses mains sur le manche brûlant. Ensemble, le marteau se lève. « Ne cherche pas à être fort pour écraser les autres, gamin. Sois fort pour être utile. »'
      },
      choiceB: {
        label: '🪓 Voie de la Fureur — Forger ta propre lame en solitaire',
        honorDelta: -4, xpBonus: 750,
        outcome: 'Tu lui laisses la leçon la plus dure qui soit : personne ne soulèvera son fardeau à sa place. Le métal chante sous tes coups solitaires.'
      }
    },
    {
      id: 'dil_act7', actIdx: 6, title: 'Le Serment des Cimes',
      icon: '🐉',
      setup: 'La tempête bloque le col du Pic des Dragons. Loup est couvert de givre et Stanley claque des dents. Tu peux camper une nuit de plus ou forcer le passage de nuit.',
      choiceA: {
        label: '🤠 Voie de l’Honneur — Monter un abri et protéger la Meute cette nuit',
        honorDelta: 10, xpBonus: 650,
        outcome: 'Tu dresses une bâche contre le rocher et partages ta chaleur avec Stanley et Loup. À l’aube, la tempête est tombée et la Meute est invaincue.'
      },
      choiceB: {
        label: '🪓 Voie de la Fureur — Fendre le blizzard en pleine nuit',
        honorDelta: -3, xpBonus: 850,
        outcome: 'Vous avancez contre un mur de glace, mâchoires serrées. Quand le soleil se lève, vous dominez déjà les nuages : même l’hiver a reculé.'
      }
    },
    {
      id: 'dil_act8', actIdx: 7, title: 'Le Dernier Feu avant le Trône',
      icon: '👑',
      setup: 'Devant les portes du Panthéon, tu poses ton Carnet de Fer près des braises. Demain, KRONOS-FER t’attend. Quelle vérité graves-tu sur la dernière page ?',
      choiceA: {
        label: '🤠 Voie de l’Honneur — « Je me suis battu pour devenir un homme meilleur. »',
        honorDelta: 15, xpBonus: 900,
        outcome: 'Arthur Morgan aurait hoché la tête en silence. Loup et Stanley se tiennent droits à tes côtés. La rédemption est complète.'
      },
      choiceB: {
        label: '🪓 Voie de la Fureur — « Les dieux m’ont mis à l’épreuve. J’ai survécu. »',
        honorDelta: -2, xpBonus: 1100,
        outcome: 'Kratos lui-même aurait respecté cette rage froide. Tes chaînes sont brisées pour toujours.'
      }
    }
  ];

  function makeCampChoice(dilemmaId, choiceKey) {
    const dil = CAMP_DILEMMAS.find(d => d.id === dilemmaId);
    if (!dil) return;
    if (!state.rpg.storyChoices) state.rpg.storyChoices = {};
    if (state.rpg.storyChoices[dilemmaId]) return;
    const ch = choiceKey === 'B' ? dil.choiceB : dil.choiceA;
    state.rpg.storyChoices[dilemmaId] = { key: choiceKey, date: new Date().toISOString(), honorDelta: ch.honorDelta, xpBonus: ch.xpBonus };
    state.rpg.bonusXp = (state.rpg.bonusXp || 0) + (ch.xpBonus || 0);
    persist();
    playSound('crit');
    showToast(`${choiceKey === 'A' ? '🤠' : '🪓'} Choix gravé dans le Carnet ! +${ch.xpBonus} XP`, 'success');
    openChapterLoreModal(dil.actIdx);
    render();
  }

  // ============================================================
  // LE FEUILLETON DU CARNET DE FER — 24 ÉPISODES (1 PAGE / SÉANCE TERMINÉE)
  // Strictement verrouillé : impossible de lire sans terminer ses séances !
  // ============================================================
  const IRON_JOURNAL_PAGES = [
    {
      num: 1, title: 'La Lettre dans la Cendre',
      text: 'Cinq ans que la Forge Noire a brûlé. Ce matin, devant ta porte, il y avait une enveloppe froissée au sceau de Vance — ton vieux mentor disparu dans l’incendie. Une seule ligne écrite au charbon : « Ils ont rallumé les fourneaux. Si tu as encore du sang dans les veines, selle Loup et prends le chien. » Stanley fixe déjà la route du nord, le poil hérissé.'
    },
    {
      num: 2, title: 'Les Sabots sur le Givre',
      text: 'L’aube coupe les joues. Les sabots de Loup claquent sur le chemin gelé du canyon. Tu n’as pas oublié le visage de Vance le dernier soir : ses mains noires de fonte, sa voix rauque : « Ne fais jamais confiance à un homme qui n’a pas payé sa force avec sa sueur. » Au loin, une colonne de fumée noire monte derrière la carrière. Quelqu’un t’attend.'
    },
    {
      num: 3, title: 'L’Éclaireur Mort',
      text: 'Au détour du ravin, Stanley s’arrête net et gronde bas. Sous un pin brisé gît un éclaireur en manteau gris, une marque de fer rouge brûlée sur l’avant-bras — le symbole des Huit Sceaux. Il respire encore. En te voyant, il murmure dans un souffle glacé : « Tu arrives trop tard… KRAAG garde le passage… et celui qui nous commande porte le marteau de Vance. »'
    },
    {
      num: 4, title: 'Le Poids du Fer',
      text: 'La nuit tombe sur le premier bivouac. Tes épaules brûlent encore de l’effort, mais le froid ne te fait plus trembler. Tu tournes la marque de l’éclaireur dans ta tête. Vance était mort dans l’incendie… tout le monde l’avait juré. Alors qui brandit son marteau ? Stanley vient poser son menton sur ton genou. Demain, on force l’avant-poste.'
    },
    {
      num: 5, title: 'La Cicatrice de Stanley',
      text: 'Pendant que le café bout sur les braises, tu passes tes doigts sur la vieille cicatrice au-dessus de l’œil droit de Stanley. Tu te rappelles la nuit du feu : ce n’était qu’un chiot maigre qui avait refusé de quitter le corps d’un homme dans les décombres. Un détail te revient soudain comme un coup de poing : le corps retrouvé cette nuit-là n’avait pas la bague en fer de Vance.'
    },
    {
      num: 6, title: 'Ce que Cachent les Sceaux',
      text: 'Dans la sacoche d’un garde abattu, tu trouves une carte gravée sur du cuir. Les huit cols de la vallée forment un cercle parfait autour du Panthéon de Cendre. Sur la marge, une note : « Chaque Sceau pèse le poids d’un homme qui refuse de plier. Celui qui brise les huit ouvre la Chambre du Titan. » Loup souffle violemment dans la brume : il sent déjà la poussière de KRAAG.'
    },
    {
      num: 7, title: 'Le Bruit sous la Roche',
      text: 'La terre tremble à intervalles réguliers, comme un battement de cœur géant. Ce ne sont pas des pierres qui roulent — c’est une masse qui frappe une enclume gigantesque au fond de la carrière. Tu resserres tes bandes de poignets. « On recule pas, partenaire », souffles-tu à Loup. Tes bras sont lourds, mais ta tête n’a jamais été aussi claire.'
    },
    {
      num: 8, title: 'Le Nom sur la Lame',
      text: 'En fouillant un chariot renversé près des Quais Noirs, tu découvres un vieux registre de la Forge. La page de l’incendie a été arrachée, mais l’encre a traversé sur la feuille suivante. On y distingue trois mots gravés par la pression de la plume : « SÉVÉRIN A TRAHI. » Le frère d’armes de Vance. L’homme qui t’avait dit de tout abandonner il y a cinq ans.'
    },
    {
      num: 9, title: 'Pluie sur l’Obsidienne',
      text: 'L’orage s’abat sur les quais. La robe noire de Loup ruisselle, musculeuse et immobile comme une statue de guerre. Tu sens ton propre corps changer séance après séance : les gestes qui t’écrasaient hier deviennent plus propres, plus durs. La fatigue n’est plus une ennemie — c’est la monnaie avec laquelle tu rachètes cinq années perdues.'
    },
    {
      num: 10, title: 'L’Homme au Manteau Mouillé',
      text: 'Au bout du ponton, une silhouette t’observe sous la pluie. Pas un garde — un vieux messager boiteux qui tend un cylindre de laiton avant de disparaître dans le brouillard. Dedans, un morceau de métal fondu et un mot de Vance : « Si tu lis ceci, c’est que tu n’as pas lâché. Méfie-toi de la Crête. Sévérin y a forgé un monstre de foudre. »'
    },
    {
      num: 11, title: 'Le Serment du Froid',
      text: 'Deux mille mètres d’altitude. Le vent arrache les mots de la bouche. Stanley marche collé à ta jambe, sa truffe couverte de givre. Tu te souviens d’une phrase d’Arthur devant un dernier feu : « On ne choisit pas la tempête qui nous tombe dessus. On choisit juste qui on est quand elle passe. » Tu inspires l’air glacé et tu attaques la montée.'
    },
    {
      num: 12, title: 'La Voix dans les Éclairs',
      text: 'Sur la Crête des Tonnerres, un éclaireur prisonnier crache du sang dans la neige et rit en te regardant : « Sévérin savait que tu viendrais, {WARRIOR}. Il a parié que tu tiendrais pas deux semaines. Il a dit que les hommes d’aujourd’hui veulent des résultats sans payer le prix. » Tu ne réponds rien. Tu poses ta main sur la barre froide. Les actes parlent plus fort.'
    },
    {
      num: 13, title: 'L’Épreuve de Loup',
      text: 'Un pont de bois pourri barre la gorge. En dessous : cent mètres de vide et des rochers noirs. Loup recule d’un pas, les oreilles couchées. Tu descends de selle, tu poses ton front contre le sien et tu lui parles bas, sans cris, sans cravache. Il souffle une fois, redresse l’encolure, et traverse avec toi dans un silence total. La vraie force ne brise pas — elle rassure.'
    },
    {
      num: 14, title: 'Les Marais de la Honte',
      text: 'Ici, l’air sent la cendre humide et les promesses non tenues. Les anciens appellent cet endroit le cimetière des volontés molles : des centaines de guerriers ont posé leurs sangles ici en se disant « je reprendrai lundi ». Stanley ramasse un vieux bandage abandonné dans la boue et le lâche à tes pieds. Tu souris froidement : pas toi. Pas cette fois.'
    },
    {
      num: 15, title: 'Le Visage du Traître',
      text: 'À la lisière du Marais, à travers la brume rouge, tu le vois enfin. Sévérin se tient sur une crête de basalte, le marteau de Vance posé sur l’épaule, flanqué de deux colosses enchaînés. Il te regarde longtemps sans descendre, lève son marteau en guise de défi silencieux, puis disparaît dans la fumée. La chasse n’est plus un mystère : elle est personnelle.'
    },
    {
      num: 16, title: 'Ce que Vance a Caché',
      text: 'Dans une chapelle en ruine du Cimetière des Serments, Stanley gratte les dalles jusqu’à dévoiler un coffre en fonte. Pas d’or dedans — seulement le vrai Carnet de Vance. Sur la dernière page : « Sévérin a voulu prendre le raccourci des élixirs maudits. La Forge l’a rendu fou. Seul un homme bâti 100 % au fer et à la sueur peut briser son trône. »'
    },
    {
      num: 17, title: 'Les Nuits où Tout Pèse Double',
      text: 'Il y a des soirs où même lacer ses bottes demande de la volonté. Tes muscles sont pleins de courbatures, la nuit est noire, et personne ne saurait si tu restais assis près du feu. C’est exactement cette nuit-là qui sépare les touristes des légendes. Tu te lèves, Stanley bondit déjà vers la porte, et tu fais le travail.'
    },
    {
      num: 18, title: 'La Chaleur de la Caldeira',
      text: 'La neige fond d’un coup en approchant du volcan. La roche sous les fers de Loup devient tiède, puis brûlante. Tu remarques ton reflet dans un bouclier d’acier abandonné : les épaules, le port de tête, le regard… l’homme du Jour 1 a disparu. À sa place se tient quelqu’un que même les dieux doivent regarder dans les yeux.'
    },
    {
      num: 19, title: 'Le Retour du Mentor',
      text: 'Au bord du cratère, un vieil homme aux bras couverts de cicatrices de feu affûte une hache sur une pierre noire. Stanley gémit de joie et fonce lui lécher les mains. Vance est vivant. Il lève les yeux vers toi, mesure la largeur de ton dos, et esquisse un rare sourire : « T’as mis le temps, gamin. Mais t’as rien triché. On va finir ce qu’il a commencé. »'
    },
    {
      num: 20, title: 'La Vérité sur la Forge',
      text: 'Autour du feu avec Vance, tu apprends tout : les Huit Colosses ne sont pas des monstres venus de nulle part — ce sont les huit gardiens que Vance avait forgés pour tester ceux qui voulaient entrer au Panthéon. Sévérin les a retournés contre la vallée. « Chaque barre que tu as poussée cette année t’a préparé pour le sommet », dit Vance.'
    },
    {
      num: 21, title: 'Sous les Ailes du Dragon',
      text: 'Sur le Pic des Dragons, l’oxygène manque et chaque inspiration brûle les poumons. Loup avance dans la neige jusqu’au poitrail sans jamais fléchir. Au-dessus des nuages, l’ombre de VYRAX coupe le soleil couchant. Vance reste en bas du col : « Le sommet ne se gravit qu’avec ta meute, {WARRIOR}. Va leur montrer ce qu’un mortel peut faire. »'
    },
    {
      num: 22, title: 'Les Portes de Cendre',
      text: 'Devant le Panthéon, Sévérin t’attend enfin — seul, sans garde, appuyé sur son marteau fendu. Il a l’air épuisé, consumé par ses propres raccourcis. « Tu n’as jamais cédé… » souffle-t-il avant de lâcher son arme dans la neige. Il s’écarte des portes immenses : « Derrière ce seuil, il n’y a plus de traître. Il n’y a que KRONOS-FER — et toi. »'
    },
    {
      num: 23, title: 'La Veille du Dernier Combat',
      text: 'Dernier bivouac avant le trône. Le ciel est d’un bleu glacial percé d’étoiles. Tu passes une main sur le pelage épais de Stanley, puis sur l’encolure noire de Loup. Tu penses à toutes les séances faites dans le silence, au doute, aux charges qui ne bougeaient pas puis qui ont fini par céder. Quoi qu’il arrive demain, tu es déjà devenu libre.'
    },
    {
      num: 24, title: 'Épilogue — Le Dieu de la Fonte',
      text: 'Le soleil rouge se lève sur la vallée pacifiée. Les fourneaux de la Forge Noire brûlent d’une flamme claire, propre. Vance referme le vieux registre, Stanley hurle face au canyon et Loup frappe la pierre de son sabot. Ton nom est gravé sur la dernière page du Carnet de Fer. L’histoire de la vallée s’achève — mais ta légende, elle, continue à chaque nouvelle barre.'
    }
  ];

  function getUnlockedJournalCount() {
    return Math.min(IRON_JOURNAL_PAGES.length, (state.workouts || []).length);
  }

  function openJournalModal(focusPageNum = null) {
    const unlockedCount = getUnlockedJournalCount();
    const total = IRON_JOURNAL_PAGES.length;
    const comp = getCompanionInfo();
    const warriorName = comp.displayName || 'L’Étranger';
    const fmtStory = (txt) => esc((txt || '').replace(/\{WARRIOR\}/g, warriorName));

    // Default to latest unlocked page (or 0 if none yet)
    const activeNum = focusPageNum ? Math.min(unlockedCount, Math.max(1, focusPageNum)) : unlockedCount;
    const activePage = activeNum >= 1 ? IRON_JOURNAL_PAGES[activeNum - 1] : null;
    const nextLocked = unlockedCount < total ? IRON_JOURNAL_PAGES[unlockedCount] : null;

    openModal(`📖 Le Carnet de Fer (${unlockedCount}/${total} pages)`, `
      <div class="stack-3">
        <div class="surface-subtle p-2-5 flex items-center justify-between gap-2 text-xs">
          <span><strong>1 séance terminée = 1 nouvelle page débloquée</strong></span>
          <span class="badge badge-primary tabular-nums">${unlockedCount} / ${total}</span>
        </div>

        ${!activePage ? `
          <div class="surface-subtle p-4 text-center stack-2" style="border-color:rgba(245,158,11,0.4);">
            <div style="font-size:28px;">🔒</div>
            <div class="text-sm font-bold">Le Carnet est encore scellé</div>
            <div class="text-xs muted" style="line-height:1.5;">
              Termine ta <strong>1re séance complète</strong> pour briser le sceau et découvrir <em>« La Lettre dans la Cendre »</em> (Page 1/24).
            </div>
          </div>
        ` : `
          <div class="journal-box stack-2" style="padding:14px;line-height:1.65;">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold" style="color:#f59e0b;font-style:normal;">PAGE ${activePage.num} / ${total}</span>
              <span class="badge badge-success" style="font-style:normal;">Débloquée ✓</span>
            </div>
            <div class="text-sm font-bold" style="font-style:normal;color:var(--foreground);">${esc(activePage.title)}</div>
            <p class="text-xs" style="margin:0;font-style:normal;color:var(--foreground);line-height:1.7;">${fmtStory(activePage.text)}</p>
          </div>

          <div class="flex items-center justify-between gap-2">
            <button data-action="open-journal" data-page="${activePage.num - 1}" class="btn-secondary px-3 py-1-5 text-xs" ${activePage.num <= 1 ? 'disabled' : ''}>← Page ${Math.max(1, activePage.num - 1)}</button>
            <span class="text-xs muted tabular-nums">Page ${activePage.num} / ${unlockedCount}</span>
            <button data-action="open-journal" data-page="${activePage.num + 1}" class="btn-secondary px-3 py-1-5 text-xs" ${activePage.num >= unlockedCount ? 'disabled' : ''}>Page ${Math.min(total, activePage.num + 1)} →</button>
          </div>
        `}

        ${nextLocked ? `
          <div class="surface-subtle p-3 stack-1" style="border:1px dashed rgba(245,158,11,0.45);opacity:0.88;">
            <div class="flex items-center justify-between gap-2 text-xs">
              <span class="font-bold" style="color:#f59e0b;">🔒 PAGE ${nextLocked.num} — VERROUILLÉE</span>
              <span class="badge">Séance #${nextLocked.num}</span>
            </div>
            <div class="text-xs muted">Termine ta prochaine séance pour révéler la suite de l’histoire (aucun spoiler possible avant !).</div>
          </div>
        ` : `
          <div class="surface-subtle p-2-5 text-xs text-success font-bold text-center">👑 Toutes les 24 pages du Carnet de Fer sont débloquées !</div>
        `}

        <!-- Index des pages -->
        <div class="surface-subtle p-2-5 stack-1-5">
          <div class="text-xs font-bold muted">INDEX DES ÉPISODES</div>
          <div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:5px;">
            ${IRON_JOURNAL_PAGES.map(p => {
              const isOpen = p.num <= unlockedCount;
              const isCur = activePage && p.num === activePage.num;
              return isOpen
                ? `<button data-action="open-journal" data-page="${p.num}" class="btn-secondary text-xs tabular-nums" style="padding:5px 0;${isCur ? 'border-color:var(--primary);color:var(--primary);font-weight:800;' : ''}">${p.num}</button>`
                : `<div class="text-xs muted tabular-nums" style="padding:5px 0;text-align:center;border:1px solid var(--border);border-radius:8px;opacity:0.4;">🔒</div>`;
            }).join('')}
          </div>
        </div>

        <button data-action="close-modal" class="btn-primary w-full py-2 text-xs">Fermer</button>
      </div>
    `);
  }

  function openChapterLoreModal(idx) {
    const ch = STORY_CHAPTERS[idx];
    if (!ch) return;
    const camp = getCampaignProgress();
    // STRICT SPOILER LOCK: refuse opening any future locked Act!
    if (idx > camp.currentIdx) {
      const prevBoss = STORY_CHAPTERS[idx - 1]?.bossName || 'le Colosse précédent';
      showToast(`🔒 ${ch.actLabel} verrouillé ! Terrasse d’abord ${prevBoss}.`, 'warning');
      return;
    }
    const sc = STORY_CHAPTER_SCENES[idx] || {};
    const comp = getCompanionInfo();
    const stages = getActStages(ch, idx);
    const defeated = idx < camp.defeatedCount;
    const isCurrentAct = idx === camp.currentIdx && !camp.allCleared;
    const isCurrentEnraged = isCurrentAct && camp.isEnraged;
    const warriorName = comp.displayName || 'L’Étranger';
    const fmtStory = (txt) => esc((txt || '').replace(/\{WARRIOR\}/g, warriorName));
    const dil = CAMP_DILEMMAS.find(d => d.actIdx === idx);
    const savedChoice = dil ? state.rpg?.storyChoices?.[dil.id] : null;
    const totalActHp = stages.reduce((a, s) => a + s.hp, 0);

    // STRICT PROGRESSIVE UNLOCK GATES INSIDE THE ACT:
    const hasStarted = defeated || (state.workouts || []).length >= 1;
    const unlockedScene2 = defeated || (isCurrentAct && camp.stageIdxInAct >= 1);
    const unlockedDilemma = defeated || (isCurrentAct && camp.stageIdxInAct >= 2);
    const unlockedClash = defeated || (isCurrentAct && camp.stageIdxInAct >= 3);
    const unlockedCount = [hasStarted, unlockedScene2, unlockedDilemma, unlockedClash, defeated].filter(Boolean).length;

    const lockedBox = (label, req) => `
      <div class="surface-subtle p-3 stack-1" style="border:1px dashed var(--border);opacity:0.72;">
        <div class="text-xs font-bold muted">🔒 ${esc(label)} — VERROUILLÉ</div>
        <div class="text-xs muted">${esc(req)}</div>
      </div>`;

    openModal(`${ch.actLabel} — ${ch.title} (${unlockedCount}/5)`, `
      <div class="stack-3">
        <div class="flex items-center gap-3">
          ${renderBadgeSVG(ch.badge, defeated, 58)}
          <div class="min-w-0">
            <div class="text-xs font-semibold text-primary">${esc(sc.location || ch.title)}</div>
            <div class="text-base font-bold">${unlockedClash ? esc(ch.bossName) : '??? (Colosse caché derrière 3 gardes)'}</div>
            <div class="text-xs muted">${esc(ch.badge.name)} · ${fmtNum(totalActHp)} PV cumulés</div>
          </div>
        </div>

        <!-- 4 ÉTAPES DE L'ACTE -->
        <div class="surface-subtle p-3 stack-2">
          <div class="text-xs font-bold text-primary">⚔️ PROGRESSION DE L’ACTE (DÉBLOQUE L’HISTOIRE)</div>
          <div class="stack-1-5">
            ${stages.map((st, sIdx) => {
              const stDone = defeated || (isCurrentAct && sIdx < camp.stageIdxInAct);
              const stAct = isCurrentAct && sIdx === camp.stageIdxInAct;
              const stVisible = stDone || stAct;
              return `
                <div class="flex items-center justify-between gap-2 text-xs" style="padding:5px 8px;border-radius:8px;background:${stAct ? 'rgba(245,158,11,0.14)' : stDone ? 'rgba(34,197,94,0.09)' : 'rgba(255,255,255,0.02)'};border:1px solid ${stAct ? 'rgba(245,158,11,0.4)' : stDone ? 'rgba(34,197,94,0.35)' : 'var(--border)'};">
                  <div class="min-w-0">
                    <span class="font-bold">${stDone ? '✅' : stAct ? '⚔️' : '🔒'} ${stVisible ? `${st.icon} ${esc(st.name)}` : 'Ennemi inconnu'}</span>
                    <span class="muted"> · ${esc(st.role)}</span>
                  </div>
                  <span class="tabular-nums font-semibold shrink-0">${stVisible ? `${fmtNum(st.hp)} PV` : '???'}</span>
                </div>`;
            }).join('')}
          </div>
        </div>

        <!-- SCÈNE I (Débloquée après la 1re séance terminée) -->
        ${hasStarted ? `
          <div class="surface-subtle p-3 stack-2">
            <div class="text-xs font-bold text-primary">I. SUR LA PISTE</div>
            <p class="text-xs" style="margin:0;line-height:1.65;">${fmtStory(sc.scene1 || ch.lore)}</p>
          </div>
        ` : lockedBox('I. SUR LA PISTE', 'Termine ta 1re séance complète pour débloquer l’ouverture de cet Acte.')}

        <!-- SCÈNE II + CARNET (Débloqués après Étape 1 vaincue) -->
        ${unlockedScene2 ? `
          <div class="journal-box text-xs" style="line-height:1.65;">
            <div class="font-bold mb-1" style="font-style:normal;color:#f59e0b;">📜 NOTE DU CARNET</div>
            ${esc(ch.journal || '')}
          </div>
          <div class="surface-subtle p-3 stack-2">
            <div class="text-xs font-bold text-primary">II. LE FEU DE CAMP — ${esc(warriorName.toUpperCase())}, STANLEY &amp; LOUP</div>
            <p class="text-xs" style="margin:0;line-height:1.65;">${fmtStory(sc.scene2 || ch.lore)}</p>
          </div>
        ` : lockedBox('II. LE FEU DE CAMP (STANLEY & LOUP)', `Abats l’Étape 1 (${stages[0].name}) en terminant tes séances pour débloquer cette scène.`)}

        <!-- DILEMME AU CAMPEMENT (Débloqué après Étape 2 vaincue) -->
        ${dil ? (unlockedDilemma ? `
          <div class="surface-subtle p-3 stack-2" style="border-color:${savedChoice ? 'var(--success)' : '#f59e0b'};">
            <div class="flex items-center justify-between gap-2">
              <div class="text-xs font-bold" style="color:${savedChoice ? 'var(--success)' : '#f59e0b'};">${dil.icon} DILEMME AU CAMPEMENT — ${esc(dil.title.toUpperCase())}</div>
              ${savedChoice ? `<span class="badge badge-success">Gravé ✓</span>` : `<span class="badge badge-primary">Choix actif</span>`}
            </div>
            <p class="text-xs" style="margin:0;line-height:1.6;">${esc(dil.setup)}</p>
            ${savedChoice ? `
              <div class="journal-box text-xs" style="line-height:1.6;">
                <div class="font-bold mb-1" style="font-style:normal;">${savedChoice.key === 'A' ? '🤠 Voie de l’Honneur choisie' : '🪓 Voie de la Fureur choisie'} (${savedChoice.honorDelta >= 0 ? '+' : ''}${savedChoice.honorDelta} Honneur · +${savedChoice.xpBonus} XP)</div>
                ${esc(savedChoice.key === 'A' ? dil.choiceA.outcome : dil.choiceB.outcome)}
              </div>
            ` : `
              <div class="stack-1-5 mt-1">
                <button data-action="make-camp-choice" data-dilemma="${dil.id}" data-choice="A" class="btn-secondary w-full text-left p-2-5 text-xs">
                  <div class="font-bold">${esc(dil.choiceA.label)}</div>
                  <div class="muted mt-0-5">+${dil.choiceA.honorDelta} Honneur RDR2 · +${dil.choiceA.xpBonus} XP</div>
                </button>
                <button data-action="make-camp-choice" data-dilemma="${dil.id}" data-choice="B" class="btn-secondary w-full text-left p-2-5 text-xs" style="border-color:rgba(239,68,68,0.4);">
                  <div class="font-bold">${esc(dil.choiceB.label)}</div>
                  <div class="muted mt-0-5">${dil.choiceB.honorDelta} Honneur · +${dil.choiceB.xpBonus} XP de Fureur</div>
                </button>
              </div>
            `}
          </div>
        ` : lockedBox('🔥 DILEMME MORAL AU CAMPEMENT', `Abats l’Étape 2 (${stages[1].name}) pour débloquer ce choix décisif.`)) : ''}

        <!-- SCÈNE III : AFFRONTEMENT DU COLOSSE (Débloquée après Étape 3 vaincue) -->
        ${unlockedClash ? `
          ${sc.clash ? `
            <div class="surface-subtle p-3 stack-2">
              <div class="text-xs font-bold text-error">III. L’AFFRONTEMENT DU COLOSSE</div>
              <p class="text-xs" style="margin:0;line-height:1.65;">${fmtStory(sc.clash)}</p>
            </div>
          ` : ''}
          <div class="quote-box text-xs italic">
            <div class="font-bold mb-1" style="font-style:normal;">${esc(ch.bossName)} :</div>
            ${esc(ch.tauntP1)}
          </div>
          ${(defeated || isCurrentEnraged) ? `
            <div class="quote-box quote-box-enraged text-xs italic">
              <div class="font-bold mb-1 text-error" style="font-style:normal;">🔴 FUREUR DU COLOSSE :</div>
              ${esc(ch.tauntEnraged)}
            </div>
          ` : ''}
        ` : lockedBox('III. FACE AU COLOSSE FINAL', `Abats l’Étape 3 (${stages[2].name}) pour atteindre le Colosse et lire son affrontement.`)}

        <!-- ÉPILOGUE (Débloqué après victoire sur le Colosse) -->
        ${defeated ? `
          <div class="surface-subtle p-3 stack-2" style="border-color:var(--success);">
            <div class="text-xs font-bold text-success">🏅 ÉPILOGUE — ${esc(ch.badge.name.toUpperCase())} FORGÉ</div>
            <p class="text-xs" style="margin:0;line-height:1.65;">${fmtStory(sc.epilogue || ch.victoryText)}</p>
          </div>
        ` : lockedBox('🏅 ÉPILOGUE & RELIQUE', `Terrasse le Colosse final de l’Acte pour débloquer l’épilogue et la relique ${ch.relic.icon} ${ch.relic.name}.`)}

        <div class="flex items-center justify-between gap-2">
          <button data-action="open-chapter-lore" data-idx="${idx - 1}" class="btn-secondary px-3 py-2 text-xs" ${idx <= 0 ? 'disabled' : ''}>← Acte préc.</button>
          <button data-action="close-modal" class="btn-primary px-4 py-2 text-xs">Fermer</button>
          <button data-action="open-chapter-lore" data-idx="${idx + 1}" class="btn-secondary px-3 py-2 text-xs" ${idx >= STORY_CHAPTERS.length - 1 || idx + 1 > camp.currentIdx ? 'disabled' : ''}>Acte suiv. →</button>
        </div>
      </div>
    `);
  }

  function openVictoryModal({ completed, dmgDealt, xpEarned, prCount, prevComp, newComp, leveledUp, tierUp, bossDefeated, prevRanked, newRanked, mmrDelta, promoted }) {
    const powerDelta = (newComp.powerScore || 0) - (prevComp.powerScore || 0);
    openModal(promoted ? '🏆 PROMOTION RANKED NATTY !' : tierUp ? '🔥 NOUVEAU PALIER DE GUERRIER !' : bossDefeated ? '⚔️ COLOSSE TERRASSÉ !' : '⚔️ Combat terminé — Victoire !', `
      <div class="stack-3">
        <div class="flex flex-col items-center text-center gap-1">
          ${renderWarriorSVG(newComp.stats, newComp.level, 118, newComp.tier)}
          <div class="text-base font-bold">${esc(newComp.displayName)} — Niv. ${newComp.level}</div>
          <div class="text-xs muted">⚡ ${fmtNum(newComp.powerScore)} PC ${powerDelta > 0 ? `<strong class="text-success">(+${powerDelta} PC)</strong>` : ''} · +${xpEarned} XP</div>
          ${leveledUp ? `<div class="text-sm font-semibold text-success">⬆️ LEVEL UP ! Niv. ${prevComp.level} → Niv. ${newComp.level}</div>` : ''}
          ${tierUp ? `<div class="text-sm font-bold text-primary">🔥 PALIER DÉBLOQUÉ : ${esc(newComp.tier.title.toUpperCase())} !</div>` : ''}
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
          <div class="surface-subtle p-2"><div class="text-xs muted">Dégâts Colosse</div><div class="font-bold tabular-nums text-error">-${fmtNum(dmgDealt)}</div></div>
          <div class="surface-subtle p-2"><div class="text-xs muted">XP Guerre</div><div class="font-bold tabular-nums text-primary">+${xpEarned}</div></div>
          <div class="surface-subtle p-2"><div class="text-xs muted">PR Critiques</div><div class="font-bold tabular-nums">${prCount}</div></div>
        </div>

        ${(() => {
          const wkNum = (state.workouts || []).length;
          const unlockedPage = wkNum >= 1 && wkNum <= IRON_JOURNAL_PAGES.length ? IRON_JOURNAL_PAGES[wkNum - 1] : null;
          if (!unlockedPage) return '';
          return `
            <div class="surface-subtle p-3 stack-2" style="border-color:#f59e0b;background:rgba(245,158,11,0.08);">
              <div class="flex items-center justify-between gap-2 text-xs">
                <strong style="color:#f59e0b;">📖 NOUVELLE PAGE DU CARNET DÉBLOQUÉE !</strong>
                <span class="badge">Page ${unlockedPage.num}/${IRON_JOURNAL_PAGES.length}</span>
              </div>
              <div class="text-sm font-bold">${esc(unlockedPage.title)}</div>
              <button data-action="open-journal" data-page="${unlockedPage.num}" class="btn-primary w-full py-2 text-xs">📖 Lire la suite de l’histoire →</button>
            </div>`;
        })()}

        ${bossDefeated ? `
          <div class="surface-subtle p-3 stack-2" style="border-color:var(--success);">
            <div class="flex items-center gap-2">
              ${renderBadgeSVG(bossDefeated.badge, true, 42)}
              <div>
                <div class="text-sm font-bold text-success">⚔️ ${esc(bossDefeated.bossName)} TERRASSÉ !</div>
                <div class="text-xs muted">Relique : ${bossDefeated.relic.icon} ${esc(bossDefeated.relic.name)} (+${bossDefeated.rewardXP} XP)</div>
              </div>
            </div>
            <div class="text-xs">${esc(bossDefeated.victoryText)}</div>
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

  function openChooseStarterModal() {
    const starters = [
      { id: 1, tag: '🌿 Avantage vs KRAAG (Badge #1)', desc: 'Plante / Poison · Affinité Jambes. Évolue en Herbizarre (Niv. 16) puis Florizarre (Niv. 32).' },
      { id: 4, tag: '🔥 Affinité Pectoraux HARD', desc: 'Feu · Poussée brute. Évolue en Reptincel (Niv. 16) puis Dracaufeu (Niv. 36).' },
      { id: 7, tag: '🌊 Avantage vs KRAAG (Badge #1)', desc: 'Eau · Force d’ancrage. Évolue en Carabaffe (Niv. 16) puis Tortank (Niv. 36).' }
    ];
    openModal('⚔️ NOUVELLE PARTIE — CHOISIS TON STARTER (NIV. 5)', `
      <div class="stack-3">
        <div class="journal-box text-xs">
          « La route de Kanto commence ici, partenaire. Choisis le compagnon qui marchera à tes côtés dans la poussière et le fer. Tu débuteras à zéro, Route 1, Niveau 5. »
        </div>
        <div class="stack-2">
          ${starters.map(s => {
            const p = getPoke(s.id);
            return `
              <button data-action="choose-starter" data-id="${s.id}" class="surface-subtle p-3 w-full text-left flex items-center gap-3" style="cursor:pointer;border-color:${p.color};">
                ${renderPokemonArt(s.id, 68, '', false)}
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="text-sm font-bold">#${p.numStr} ${esc(p.name)}</span>
                    <span class="badge" style="background:${p.color};color:#fff;">Niv. 5</span>
                  </div>
                  <div class="text-xs font-semibold text-primary mt-1">${esc(s.tag)}</div>
                  <div class="text-xs muted mt-1">${esc(s.desc)}</div>
                </div>
              </button>
            `;
          }).join('')}
        </div>
        <button data-action="close-modal" class="btn-secondary w-full py-2 text-xs">Annuler</button>
      </div>
    `);
  }

  function openWildHuntModal() {
    const sets7d = getMuscleSetsLast7Days();
    const routes = getUnlockedKantoRoutes();
    const camp = getCampaignProgress();
    const ownedCount = Object.keys(state.rpg.roster || {}).length;
    openModal('🌲 Routes de Kanto — Chasse Progressive', `
      <div class="stack-3">
        <div class="surface-subtle p-2-5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="flex items-center gap-3 tabular-nums">
            <span class="flex items-center gap-1">${renderBallSVG('forge', 20)} <strong>${state.rpg.balls.forge}</strong></span>
            <span class="flex items-center gap-1">${renderBallSVG('hyper', 20)} <strong>${state.rpg.balls.hyper}</strong></span>
            <span class="flex items-center gap-1">${renderBallSVG('master', 20)} <strong>${state.rpg.balls.master}</strong></span>
          </div>
          <span class="muted">Badges : <strong>${camp.defeatedCount}/8</strong> · Pokédex : <strong>${ownedCount}/151</strong></span>
        </div>

        <div class="text-xs muted">
          Les routes se débloquent au fil de tes <strong>Badges</strong>, dans l’ordre de Pokémon Kanto. Plus tu avances, plus les Pokémon sauvages sont rares et haut niveau !
        </div>

        <div class="stack-2">
          ${routes.map(r => {
            const hasBonus = (sets7d[r.muscle] || 0) >= 4;
            const isEndgame = r.minBadges >= 7;
            return `
              <button ${r.unlocked ? `data-action="hunt-route" data-route="${esc(r.id)}"` : 'disabled'} class="surface-subtle p-3 w-full text-left flex items-center justify-between gap-2 ${isEndgame && r.unlocked ? 'mewtwo-card' : ''}" style="cursor:${r.unlocked ? 'pointer' : 'not-allowed'};${r.unlocked ? '' : 'opacity:0.5;'}">
                <div class="min-w-0">
                  <div class="text-sm font-bold">
                    ${r.unlocked ? r.icon : '🔒'} ${esc(r.name)}
                    <span class="badge" style="font-size:10px;">${esc(r.levelRange)}</span>
                    ${r.unlocked && hasBonus ? `<span class="badge badge-success" style="font-size:10px;">+12 % Synergie</span>` : ''}
                  </div>
                  <div class="text-xs muted mt-1">${r.unlocked ? esc(r.desc) : `Débloqué à ${r.minBadges} Badge${r.minBadges > 1 ? 's' : ''} (${camp.defeatedCount}/${r.minBadges})`}</div>
                </div>
                <span class="${r.unlocked ? (isEndgame ? 'btn-psychic' : 'btn-primary') : 'btn-secondary'} px-2-5 py-1-5 text-xs shrink-0">${r.unlocked ? 'Explorer →' : 'Verrouillé'}</span>
              </button>
            `;
          }).join('')}
        </div>

        <div class="flex justify-between gap-2">
          <button data-action="open-companion-modal" class="btn-secondary px-3 py-2 text-xs">📖 Pokédex 151</button>
          <button data-action="open-mewtwo-raid" class="btn-psychic px-3 py-2 text-xs">🟣 Raid Mewtwo (#150)</button>
        </div>
      </div>
    `);
  }

  function openCompanionModal() {
    const roster = state.rpg.roster || {};
    const activeId = Number(state.rpg.activeId) || 4;
    const camp = getCampaignProgress();
    const tr = getTrainerCombatProfile();
    const bossTypes = camp.chapter?.bossTypes || [];
    const caughtCount = Object.keys(roster).length;
    const q = (ui.dexSearch || '').trim().toLowerCase();
    const rarityPower = { commun: 1, starter: 2, rare: 2, epique: 3, legendaire: 5 };

    const filtered = DEX.POKEDEX.filter(p => {
      if (q && !p.name.toLowerCase().includes(q) && !p.numStr.includes(q) && !p.types.some(t => t.toLowerCase().includes(q))) return false;
      if (ui.dexFilter === 'owned') return !!roster[p.id];
      if (ui.dexFilter === 'missing') return !roster[p.id];
      if (ui.dexFilter === 'legendary') return p.rarity === 'legendaire';
      if (ui.dexFilter === 'boss') return getBossTypeEffectiveness(p.id, bossTypes) >= 1.35;
      return true;
    });

    const filters = [
      { id: 'all', label: `Tous (151)` },
      { id: 'owned', label: `Capturés (${caughtCount})` },
      { id: 'boss', label: `🔥 Efficaces vs Boss` },
      { id: 'missing', label: `Manquants` },
      { id: 'legendary', label: `👑 Légendaires` }
    ];

    openModal(`📖 Pokédex Kanto 151 (${caughtCount}/151)`, `
      <div class="stack-3">
        <div class="surface-subtle p-2-5 flex flex-wrap items-center justify-between gap-2">
          <div class="text-xs">
            <div>★ <strong>Compagnon Principal :</strong> ${esc(tr.lead.name)} (<span class="text-success font-bold">+${tr.leadPowerPct}% PC</span>)</div>
            <div class="muted mt-0-5">📖 <strong>Petits Bonus Pokédex (${caughtCount}) :</strong> <strong class="text-primary">+${tr.dex.powerPct}% PC · +${fmtNum(tr.dex.catchBonusPct, 1)}% Capture</strong></div>
          </div>
          <div class="flex gap-1-5">
            <button data-action="open-shop" class="btn-secondary px-2-5 py-1-5 text-xs">🛒 ${fmtNum(state.rpg.pokedollars || 0)} ₽</button>
            <button data-action="open-wild-hunt" class="btn-primary px-2-5 py-1-5 text-xs">⚔️ Chasser</button>
          </div>
        </div>

        <input id="dex-search-input" type="search" value="${esc(ui.dexSearch || '')}" placeholder="Chercher parmi les 151 (ex : Dracaufeu, 0150, Feu, Dragon)..." class="input-field" />

        <div class="flex flex-wrap gap-1-5">
          ${filters.map(f => `
            <button data-action="set-dex-filter" data-filter="${f.id}" class="${ui.dexFilter === f.id ? 'btn-primary' : 'btn-secondary'} btn-pill">${esc(f.label)}</button>
          `).join('')}
        </div>

        <div class="text-xs muted">
          Chaque Pokémon capturé t’apporte un <strong>petit bonus permanent</strong> (+1% à +5% PC). Choisis <strong>1 Compagnon Principal</strong> pour son <strong>Gros Bonus (+15% à +25% PC)</strong> !
        </div>

        <div class="dex-grid">
          ${filtered.map(p => {
            const entry = roster[p.id];
            const owned = !!entry;
            const isLead = activeId === p.id;
            const lvl = owned ? calcPokeLevelFromXP(entry.xp).level : 0;
            const canEvo = owned && p.evoTo && lvl >= p.evoLvl;
            const eff = getBossTypeEffectiveness(p.id, bossTypes);
            const passivePct = (rarityPower[p.rarity] || 1) + (entry?.shiny ? 2 : 0);
            return `
              <div class="dex-card ${isLead ? 'dex-card-active' : ''} ${p.rarity === 'legendaire' ? 'dex-card-legendary' : ''} ${!owned ? 'dex-locked' : ''}">
                <div class="flex items-center justify-between w-full text-xs">
                  <span class="muted tabular-nums" style="font-size:10.5px;">#${p.numStr}</span>
                  <span class="rarity-pill ${p.rarityCls}" style="font-size:10px;">${eff >= 1.35 ? '🔥×1.45' : esc(p.rarityLabel)}</span>
                </div>
                ${renderPokemonArt(p.id, 68)}
                <div class="text-xs font-bold truncate w-full">${entry?.shiny ? '✨ ' : ''}${esc(p.name)}</div>
                <div class="flex gap-1 flex-wrap justify-center">
                  ${p.types.map(t => `<span class="type-chip" style="background:${(DEX.TYPE_META[t] || {}).color || '#64748b'};font-size:10px;padding:1px 6px;">${esc(t)}</span>`).join('')}
                </div>
                ${owned
                  ? `<div class="text-xs muted tabular-nums" style="font-size:10.5px;">Niv. ${lvl} · <strong class="text-success">+${passivePct}% PC</strong></div>`
                  : `<div class="text-xs muted" style="font-size:10.5px;">Passif : +${rarityPower[p.rarity] || 1}% PC</div>`}
                ${owned ? `
                  <div class="flex flex-col gap-1 w-full mt-1">
                    ${canEvo ? `<button data-action="evolve-pokemon" data-id="${p.id}" class="btn-primary w-full py-1 text-xs">✨ Évoluer</button>` : ''}
                    ${isLead
                      ? `<span class="badge badge-primary justify-center" style="font-size:11px;">★ Compagnon Actif</span>`
                      : `<button data-action="set-lead-pokemon" data-id="${p.id}" class="btn-secondary w-full py-1 text-xs">★ Choisir Compagnon</button>`}
                  </div>
                ` : (p.id === 150
                  ? `<button data-action="open-mewtwo-raid" class="btn-psychic w-full py-1 text-xs mt-1">🟣 Raid Bonus</button>`
                  : `<button data-action="open-wild-hunt" class="btn-secondary w-full py-1 text-xs mt-1">⚔️ Chasser</button>`)}
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `);
  }

  function openCaptureModal(pokeId, isMewtwo = false, presetShiny = null) {
    const pid = isMewtwo ? 150 : (Number(pokeId) || 16);
    ui.captureBusy = false;
    const mw = state.rpg.mewtwo;
    const disc = computeDisciplineInfo();
    const isShiny = presetShiny !== null ? !!presetShiny : (Math.random() < disc.shinyRate);
    const isWeakened = isMewtwo ? (mw.hp <= mw.maxHp * 0.15) : false;
    const tr = getTrainerCombatProfile();
    const wild = getWildPokemonStats(pid, isMewtwo);
    const startWildHp = isMewtwo && isWeakened ? Math.max(1, Math.round(wild.wildMaxHp * 0.15)) : wild.wildMaxHp;

    ui.captureState = {
      pokeId: pid,
      isMewtwo,
      isWeakened,
      isShiny,
      wildLvl: wild.level,
      wildPower: wild.wildPower,
      wildHp: startWildHp,
      wildMaxHp: wild.wildMaxHp,
      trainerPower: tr.trainerPower,
      trainerHp: tr.trainerMaxHp,
      trainerMaxHp: tr.trainerMaxHp,
      stunned: false,
      over: false,
      outcome: null,
      log: isMewtwo
        ? 'Mewtwo vacille dans la Caverne Azurée ! Affaiblis-le encore ou lance ta Ball !'
        : `Un ${getPoke(pid).name} sauvage (Niv. ${wild.level} · ${wild.wildPower} PC) te défie ! Affaiblis-le avec ta force avant de lancer une Ball !`
    };
    renderCaptureArenaModal();
  }

  function renderCaptureArenaModal() {
    const cs = ui.captureState;
    if (!cs) return;
    const { pokeId: pid, isMewtwo, isWeakened, isShiny, wildLvl, wildPower, wildHp, wildMaxHp, trainerPower, trainerHp, trainerMaxHp, over, outcome, log } = cs;
    const p = getPoke(pid);
    const tr = getTrainerCombatProfile();
    const alreadyOwned = !!(state.rpg.roster && state.rpg.roster[pid]);
    const hpRatio = wildHp / Math.max(1, wildMaxHp);
    const wildHpPct = Math.max(0, Math.min(100, Math.round(hpRatio * 100)));
    const trainerHpPct = Math.max(0, Math.min(100, Math.round((trainerHp / Math.max(1, trainerMaxHp)) * 100)));
    const wildBarColor = wildHpPct <= 20 ? '#ef4444' : (wildHpPct <= 50 ? '#eab308' : '#22c55e');
    const zoneBadge = wildHpPct <= 0
      ? '<span class="badge badge-error">💀 K.O.</span>'
      : wildHpPct <= 20
      ? '<span class="badge badge-success">🎯 ZONE CAPTURE ×2.15 !</span>'
      : wildHpPct <= 50
      ? '<span class="badge" style="background:#eab308;color:#0b0e13;">⚡ AFFAIBLI ×1.4</span>'
      : '<span class="badge">🛡️ PLEINE FORME (×0.65)</span>';

    const ratioPC = trainerPower / Math.max(1, wildPower);
    const powerVerdict = ratioPC >= 1.25
      ? `<span class="text-success font-bold">💪 Avantage (${fmtNum(trainerPower)} vs ${fmtNum(wildPower)} PC)</span>`
      : ratioPC >= 0.85
      ? `<span class="text-primary font-bold">⚖️ Duel serré (${fmtNum(trainerPower)} vs ${fmtNum(wildPower)} PC)</span>`
      : `<span class="text-error font-bold">☠️ Plus fort que toi (${fmtNum(trainerPower)} vs ${fmtNum(wildPower)} PC)</span>`;

    const pForge = Math.round(calcCatchChance(pid, 'forge', isWeakened, hpRatio) * 100);
    const pSuper = Math.round(calcCatchChance(pid, 'super', isWeakened, hpRatio) * 100);
    const pHyper = Math.round(calcCatchChance(pid, 'hyper', isWeakened, hpRatio) * 100);
    const pMaster = 100;

    openModal(isShiny ? `✨ SHINY ! #${p.numStr} ${p.name}` : isMewtwo ? '🟣 COMBAT LÉGENDAIRE : #0150 MEWTWO' : `⚔️ CHASSE : #${p.numStr} ${p.name} (Niv. ${wildLvl})`, `
      <div class="stack-3">
        <div id="capture-stage-box" class="capture-stage ${isMewtwo || p.rarity === 'legendaire' ? 'capture-stage-psychic' : ''}" style="padding-top:34px;">
          <span class="rarity-pill ${p.rarityCls}" style="position:absolute;top:10px;left:12px;">#${p.numStr} · ${esc(p.rarityLabel)}</span>
          ${isShiny ? `<span class="shiny-tag" style="position:absolute;top:10px;right:12px;">✨ SHINY</span>` : (alreadyOwned ? `<span class="badge badge-success" style="position:absolute;top:10px;right:12px;">✓ Au Pokédex</span>` : `<span class="badge" style="position:absolute;top:10px;right:12px;">Niv. ${wildLvl}</span>`)}
          <div id="capture-actor">${renderPokemonArt(pid, 118, '', isShiny)}</div>
          <div class="w-full stack-1 mt-2" style="max-width:300px;">
            <div class="flex items-center justify-between text-xs tabular-nums">
              <strong>${esc(p.name)}</strong>
              <span>${fmtNum(wildHp)} / ${fmtNum(wildMaxHp)} PV</span>
            </div>
            <div class="bar-track bar-track-bg" style="height:8px;"><div class="bar-fill" style="width:${wildHpPct}%;background:${wildBarColor};"></div></div>
            <div class="flex items-center justify-between text-xs mt-1">
              ${zoneBadge}
              <span style="font-size:11px;">${powerVerdict}</span>
            </div>
          </div>
          <div id="capture-status-text" class="text-xs font-semibold text-center mt-2">${log}</div>
        </div>

        <!-- Barre de PV du Dresseur -->
        <div class="surface-subtle px-3 py-2">
          <div class="flex justify-between text-xs tabular-nums mb-1">
            <span>⚔️ <strong>TOI (Dresseur Niv. ${tr.level})</strong> · +${tr.lead.name}</span>
            <strong>${fmtNum(trainerHp)} / ${fmtNum(trainerMaxHp)} PV</strong>
          </div>
          <div class="bar-track bar-track-bg" style="height:6px;"><div class="bar-fill" style="width:${trainerHpPct}%;background:${trainerHpPct <= 25 ? '#ef4444' : 'var(--primary)'};"></div></div>
        </div>

        ${!over ? `
          <!-- Attaques physiques du Dresseur basées sur tes vraies stats muscu -->
          <div class="stack-1">
            <div class="text-xs muted">1. Affaiblis le Pokémon avec ta force (attention à ne pas le mettre K.O. !) :</div>
            <div class="grid grid-2 gap-1-5">
              <button data-action="trainer-strike" data-move="pecs" class="btn-secondary py-2 px-2 text-xs text-left">
                <strong>🔥 Frappe Pecs</strong><div class="muted" style="font-size:10px;">ATK ${tr.stats.ATK} · Gros dégâts</div>
              </button>
              <button data-action="trainer-strike" data-move="dos" class="btn-secondary py-2 px-2 text-xs text-left">
                <strong>🛡️ Brise-Dos</strong><div class="muted" style="font-size:10px;">DEF ${tr.stats.DEF} · Garde -45%</div>
              </button>
              <button data-action="trainer-strike" data-move="abdos" class="btn-secondary py-2 px-2 text-xs text-left">
                <strong>⚡ Impact Abdos</strong><div class="muted" style="font-size:10px;">CORE ${tr.stats.CORE} · 30% Étourdi</div>
              </button>
              <button data-action="trainer-strike" data-move="jambes" class="btn-secondary py-2 px-2 text-xs text-left">
                <strong>🦵 Rush Jambes</strong><div class="muted" style="font-size:10px;">VIT ${tr.stats.VIT} · 30% Esquive</div>
              </button>
            </div>
          </div>

          <!-- 4 Balls avec taux de capture dynamique -->
          <div class="stack-1">
            <div class="flex items-center justify-between text-xs muted">
              <span>2. Lance une Ball (taux boosté en zone rouge ≤ 20% PV) :</span>
              <strong class="text-primary tabular-nums">${fmtNum(state.rpg.pokedollars || 0)} ₽</strong>
            </div>
            <div id="capture-balls-grid" class="grid grid-2 gap-1-5">
              <button data-action="throw-ball" data-ball="forge" class="ball-btn" ${(state.rpg.balls.forge || 0) <= 0 ? 'disabled' : ''}>
                ${renderBallSVG('forge', 30)}
                <span class="text-xs font-bold">Poké Ball</span>
                <span class="text-xs muted tabular-nums">×${state.rpg.balls.forge || 0} · ${pForge}%</span>
              </button>
              <button data-action="throw-ball" data-ball="super" class="ball-btn" ${(state.rpg.balls.super || 0) <= 0 ? 'disabled' : ''}>
                ${renderBallSVG('super', 30)}
                <span class="text-xs font-bold" style="color:#60a5fa;">Super Ball</span>
                <span class="text-xs muted tabular-nums">×${state.rpg.balls.super || 0} · ${pSuper}%</span>
              </button>
              <button data-action="throw-ball" data-ball="hyper" class="ball-btn" ${(state.rpg.balls.hyper || 0) <= 0 ? 'disabled' : ''}>
                ${renderBallSVG('hyper', 30)}
                <span class="text-xs font-bold" style="color:#facc15;">Hyper Ball</span>
                <span class="text-xs muted tabular-nums">×${state.rpg.balls.hyper || 0} · ${pHyper}%</span>
              </button>
              <button data-action="throw-ball" data-ball="master" class="ball-btn" ${(state.rpg.balls.master || 0) <= 0 ? 'disabled' : ''}>
                ${renderBallSVG('master', 30)}
                <span class="text-xs font-bold" style="color:#d8b4fe;">Master Ball</span>
                <span class="text-xs muted tabular-nums">×${state.rpg.balls.master || 0} · ${pMaster}%</span>
              </button>
            </div>
          </div>
        ` : ''}

        <div id="capture-footer-actions" class="flex justify-between gap-2">
          ${outcome === 'caught' ? `
            <button data-action="set-lead-pokemon" data-id="${pid}" class="btn-primary flex-1 py-2 text-xs">★ Mettre Compagnon Principal</button>
            <button data-action="open-companion-modal" class="btn-secondary px-3 py-2 text-xs">📖 Pokédex</button>
          ` : `
            <button data-action="open-shop" class="btn-secondary px-3 py-2 text-xs">🛒 Poké Mart</button>
            <button data-action="${isMewtwo ? 'open-mewtwo-raid' : 'open-wild-hunt'}" class="btn-secondary px-3 py-2 text-xs">${isMewtwo ? '🟣 Raid Mewtwo' : '🗺️ Autre Route'}</button>
            <button data-action="close-modal" class="btn-secondary px-3 py-2 text-xs">${over ? 'Fermer' : 'Fuir'}</button>
          `}
        </div>
      </div>
    `);
  }

  function executeTrainerStrike(moveKey) {
    const cs = ui.captureState;
    if (!cs || cs.over || ui.captureBusy) return;
    const p = getPoke(cs.pokeId);
    const tr = getTrainerCombatProfile();

    const moves = {
      pecs: { label: 'Frappe Pecs', stat: tr.stats.ATK, mult: 1.25, guard: 1.0, stun: 0, dodge: 0 },
      dos: { label: 'Brise-Dos', stat: tr.stats.DEF, mult: 0.95, guard: 0.55, stun: 0, dodge: 0 },
      abdos: { label: 'Impact Abdos', stat: tr.stats.CORE, mult: 0.90, guard: 0.85, stun: 0.30, dodge: 0 },
      jambes: { label: 'Rush Jambes', stat: tr.stats.VIT, mult: 1.0, guard: 0.90, stun: 0, dodge: 0.30 }
    };
    const mv = moves[moveKey] || moves.pecs;
    const powerRatio = Math.max(0.35, Math.min(2.2, cs.trainerPower / Math.max(1, cs.wildPower)));
    const isCrit = Math.random() < 0.14;
    const rand = 0.88 + Math.random() * 0.24;
    const dmg = Math.max(6, Math.round((18 + mv.stat * 1.45) * mv.mult * powerRatio * rand * (isCrit ? 1.45 : 1.0)));

    cs.wildHp = Math.max(0, cs.wildHp - dmg);
    playSound(isCrit ? 'crit' : 'hit');

    if (cs.wildHp <= 0) {
      // Wild Pokémon knocked out! Cannot capture, earn ₽ & companion XP
      const rewardDollars = Math.round(45 + cs.wildLvl * 5);
      state.rpg.pokedollars = (state.rpg.pokedollars || 0) + rewardDollars;
      if (state.rpg.roster[state.rpg.activeId]) {
        state.rpg.roster[state.rpg.activeId].xp += Math.round(25 + cs.wildLvl * 3);
      }
      persist();
      render();
      cs.over = true;
      cs.outcome = 'ko';
      cs.log = `<span class="text-warning font-bold">💥 ${mv.label} (${dmg} dégâts) ! ${esc(p.name)} est K.O. (trop fort pour le capturer !). Tu gagnes +${rewardDollars} ₽ !</span>`;
      renderCaptureArenaModal();
      return;
    }

    // Check stun or wild counterattack
    const didStun = mv.stun > 0 && Math.random() < mv.stun;
    let counterMsg = '';
    if (didStun) {
      counterMsg = ` ⚡ ${esc(p.name)} est étourdi et ne riposte pas !`;
    } else if (mv.dodge > 0 && Math.random() < mv.dodge) {
      counterMsg = ` 💨 Tu esquives la riposte de ${esc(p.name)} !`;
    } else {
      const wildRatio = Math.max(0.45, Math.min(2.4, cs.wildPower / Math.max(1, cs.trainerPower)));
      const wildDmg = Math.max(5, Math.round((14 + cs.wildLvl * 1.1) * wildRatio * mv.guard * (0.85 + Math.random() * 0.3)));
      cs.trainerHp = Math.max(0, cs.trainerHp - wildDmg);
      counterMsg = ` ${esc(p.name)} riposte : -${wildDmg} PV !`;
    }

    if (cs.trainerHp <= 0) {
      cs.over = true;
      cs.outcome = 'defeated';
      cs.log = `<span class="text-error font-bold">☠️ ${esc(p.name)} était trop puissant pour toi ! Retourne pousser en salle pour monter tes stats !</span>`;
      renderCaptureArenaModal();
      return;
    }

    cs.log = `${isCrit ? '💥 CRIT ! ' : '⚔️ '}${mv.label} : <strong>-${dmg} PV</strong> sur ${esc(p.name)} !${counterMsg}`;
    renderCaptureArenaModal();
  }

  function executeBallThrow(ballType) {
    if (ui.captureBusy || !ui.captureState || ui.captureState.over) return;
    if ((state.rpg.balls[ballType] || 0) <= 0) {
      showToast('Plus de Balls de ce type ! Achète-en au Poké Mart avec tes ₽.', 'warning');
      return;
    }
    const cs = ui.captureState;
    const { pokeId, isMewtwo, isWeakened, isShiny } = cs;
    const p = getPoke(pokeId);
    const hpRatio = cs.wildHp / Math.max(1, cs.wildMaxHp);

    ui.captureBusy = true;
    state.rpg.balls[ballType] -= 1;
    if (isMewtwo) state.rpg.mewtwo.attempts = (state.rpg.mewtwo.attempts || 0) + 1;
    persist();

    const chance = calcCatchChance(pokeId, ballType, isWeakened, hpRatio);
    const success = Math.random() <= chance;

    const actor = document.getElementById('capture-actor');
    const status = document.getElementById('capture-status-text');
    const stageBox = document.getElementById('capture-stage-box');
    const ballsGrid = document.getElementById('capture-balls-grid');
    if (ballsGrid) ballsGrid.querySelectorAll('button').forEach(b => { b.disabled = true; });

    playSound('hit');
    if (actor) actor.innerHTML = renderBallSVG(ballType, 74, 'ball-throw-anim');
    if (status) status.textContent = `Lancer de ${BALL_TYPES[ballType].name}...`;

    setTimeout(() => {
      if (actor) actor.innerHTML = renderBallSVG(ballType, 74, 'ball-wobble-anim');
      if (status) status.textContent = '1... 2... 3... ⚡';
      playSound('hit');
    }, 620);

    setTimeout(() => {
      ui.captureBusy = false;
      if (success) {
        playSound('crit');
        const isNew = !state.rpg.roster[pokeId];
        const startLvl = cs.wildLvl || (isMewtwo ? 70 : getRouteStartLevel(ui.huntBiome));
        if (isNew) {
          state.rpg.roster[pokeId] = { id: pokeId, xp: xpForPokeLevel(startLvl), caughtAt: new Date().toISOString(), nickname: '', shiny: !!isShiny };
        } else {
          state.rpg.roster[pokeId].xp += 180;
          if (isShiny) state.rpg.roster[pokeId].shiny = true;
        }
        if (isMewtwo) {
          state.rpg.mewtwo.captured = true;
          state.rpg.mewtwo.defeatedCount = (state.rpg.mewtwo.defeatedCount || 0) + 1;
        }
        persist();
        render();

        cs.over = true;
        cs.outcome = 'caught';
        cs.log = `<span class="text-success font-bold">✨ #${p.numStr} ${esc(p.name.toUpperCase())}${isShiny ? ' SHINY' : ''} CAPTURÉ (Niv. ${startLvl}) ! ${isNew ? 'Ajouté au Pokédex (+bonus passif permanent !)' : '+180 XP bonus !'}</span>`;
        if (stageBox) {
          const ring = document.createElement('div');
          ring.className = 'capture-burst-ring';
          stageBox.appendChild(ring);
          setTimeout(() => ring.remove(), 750);
        }
        renderCaptureArenaModal();
        showToast(`🎉 ${p.name}${isShiny ? ' ✨ SHINY' : ''} (Niv. ${startLvl}) capturé !`, 'success');
      } else {
        const fleeChance = isMewtwo ? 0.35 : (p.rarity === 'legendaire' || p.rarity === 'epique' ? 0.40 : 0.25);
        const fled = Math.random() < fleeChance;
        if (fled) {
          if (isMewtwo) {
            state.rpg.mewtwo.hp = Math.min(state.rpg.mewtwo.maxHp, state.rpg.mewtwo.hp + 4000);
            persist();
          }
          cs.over = true;
          cs.outcome = 'fled';
          cs.log = `<span class="text-error font-semibold">💨 ${esc(p.name)} a brisé la Ball et s’est enfui !${isMewtwo ? ' (Mewtwo régénère +4 000 PV !)' : ''}</span>`;
          render();
          renderCaptureArenaModal();
        } else {
          cs.log = `<span class="text-error font-semibold">💥 ${esc(p.name)} a brisé la Ball ! Affaiblis-le encore ou retente !</span>`;
          render();
          renderCaptureArenaModal();
        }
      }
    }, 2450);
  }

  function openRemindersModal() {
    const rTime = state.rpg.reminderTime || '18:00';
    const rDays = state.rpg.reminderDays || 'daily';
    openModal('🔔 Rappels & Coups de Pied au Cul', `
      <div class="stack-3">
        <div class="journal-box text-xs">
          « Ne laisse jamais la flemme décider de ta journée, partenaire. Programme ton alarme une fois, et tiens ton serment quand elle sonne. »
        </div>

        <form id="reminder-form" class="stack-3">
          <div class="grid grid-2 gap-2">
            <div>
              <label class="text-xs muted">Heure d’entraînement</label>
              <input name="reminderTime" type="time" value="${esc(rTime)}" class="input-field mt-1 tabular-nums" />
            </div>
            <div>
              <label class="text-xs muted">Fréquence</label>
              <select name="reminderDays" class="input-field mt-1">
                <option value="daily" ${rDays === 'daily' ? 'selected' : ''}>7j / 7 (Tous les jours)</option>
                <option value="6days" ${rDays === '6days' ? 'selected' : ''}>6j / 7 (Lun → Sam)</option>
                <option value="weekdays" ${rDays === 'weekdays' ? 'selected' : ''}>5j / 7 (Lun → Ven)</option>
              </select>
            </div>
          </div>

          <button type="submit" class="btn-primary w-full py-2-5 text-xs">
            📅 Télécharger l’Alarme Calendrier (.ics) — iPhone &amp; Android
          </button>
          <div class="text-xs muted">
            Astuce : Ouvre le fichier <strong>.ics</strong> téléchargé → clique sur « Ajouter tout » : ton téléphone sonnera à l’heure choisie <strong>même verrouillé et app fermée</strong> !
          </div>
        </form>

        <div class="divider-t pt-3 stack-2">
          <div class="text-xs font-semibold">Notifications directes du navigateur / PWA</div>
          <button data-action="enable-notifs" class="btn-secondary w-full py-2 text-xs">🔔 Activer &amp; Tester une notification locale</button>
        </div>
      </div>
    `);
  }

  function openLeagueModal() {
    const camp = getCampaignProgress();
    const unlocked = camp.defeatedCount >= 8;
    const comp = getCompanionInfo();
    const ranked = getGlobalRankedSummary();
    const shadowHp = Math.round(40000 + (ranked.globalMmr || 1200) * 10);

    openModal('⚔️ LIGUE DES CENDRES — CONSEIL DES 4 & OMBRE NATTY', `
      <div class="stack-3">
        <div class="journal-box text-xs">
          « Huit Badges forgent un guerrier. La Ligue des Cendres décide s’il mérite de devenir une légende. »
        </div>

        <div class="surface-subtle p-2-5 flex items-center justify-between text-xs">
          <span>Badges requis : <strong>${camp.defeatedCount} / 8</strong></span>
          <span class="badge ${unlocked ? 'badge-success' : 'badge-primary'}">${unlocked ? '✓ LIGUE OUVERTE' : '🔒 Forge les 8 Badges'}</span>
        </div>

        <div class="stack-2">
          ${LEAGUE_MASTERS.map((m, i) => {
            const eff = getBossTypeEffectiveness(comp.pokeId, m.types);
            const hp = i === 4 ? shadowHp : m.hp;
            return `
              <div class="surface-subtle p-3 ${i === 4 ? 'mewtwo-card' : ''}">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="text-xl shrink-0">${m.icon}</span>
                    <div class="min-w-0">
                      <div class="text-xs font-bold">${esc(m.name)}</div>
                      <div class="text-xs muted">${esc(m.title)} · ${fmtNum(hp)} PV</div>
                    </div>
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    ${m.types.map(t => `<span class="type-chip" style="background:${(DEX.TYPE_META[t] || {}).color || '#64748b'};font-size:10px;">${esc(t)}</span>`).join('')}
                  </div>
                </div>
                <div class="text-xs italic muted mt-1">${esc(m.quote)}</div>
                <div class="text-xs mt-1">
                  Ton Chef (${esc(comp.displayName)}) :
                  <strong style="color:${eff >= 1.35 ? 'var(--success)' : eff <= 0.85 ? 'var(--error)' : 'var(--foreground)'};">
                    ${eff >= 1.35 ? `🔥 Super Efficace ×${eff}` : eff <= 0.85 ? `⚠️ Peu Efficace ×${eff}` : '⚔️ Neutre ×1.0'}
                  </strong>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <button data-action="close-modal" class="btn-primary w-full py-2 text-xs">Fermer la Ligue</button>
      </div>
    `);
  }

  function openShopModal() {
    const money = state.rpg.pokedollars || 0;
    const b = state.rpg.balls || { forge: 0, super: 0, hyper: 0, master: 0 };
    const comp = getCompanionInfo();
    openModal('🛒 BOUTIQUE POKÉ MART', `
      <div class="stack-3">
        <div class="surface-subtle p-3 flex items-center justify-between gap-2" style="border-color:rgba(249,115,22,0.45);">
          <div>
            <div class="text-xs muted">Ton portefeuille</div>
            <div class="text-xl font-bold text-primary tabular-nums">${fmtNum(money)} ₽</div>
          </div>
          <div class="text-right text-xs muted tabular-nums">
            <div>🔴 ×${b.forge || 0} · 🔵 ×${b.super || 0}</div>
            <div>🟡 ×${b.hyper || 0} · 🟣 ×${b.master || 0}</div>
          </div>
        </div>

        <div class="text-xs muted">
          Gagne des <strong>₽ PokéDollars</strong> en validant tes séances (+150 ₽ + 15 ₽/série + 60 ₽/PR), en battant les Boss d’Arène (+1 200 ₽) et en encaissant les Primes WANTED (+800 ₽).
        </div>

        <div class="stack-2">
          ${SHOP_ITEMS.map(item => {
            const canBuy = money >= item.price && (item.type !== 'candy' || comp.pokeLevel < 100);
            return `
              <div class="surface-subtle p-3 flex items-center justify-between gap-2">
                <div class="flex items-center gap-2-5 min-w-0">
                  <span class="text-xl shrink-0">${item.icon}</span>
                  <div class="min-w-0">
                    <div class="text-xs font-bold">${esc(item.name)}</div>
                    <div class="text-xs muted" style="font-size:11px;">${esc(item.desc)}</div>
                  </div>
                </div>
                <button data-action="buy-shop-item" data-id="${item.id}" class="${canBuy ? 'btn-primary' : 'btn-secondary'} px-3 py-1-5 text-xs shrink-0 tabular-nums" ${canBuy ? '' : 'disabled'}>
                  ${fmtNum(item.price)} ₽
                </button>
              </div>
            `;
          }).join('')}
        </div>

        <div class="flex justify-between gap-2">
          <button data-action="open-wild-hunt" class="btn-secondary px-3 py-2 text-xs">🗺️ Routes Kanto</button>
          <button data-action="close-modal" class="btn-secondary px-3 py-2 text-xs">Fermer</button>
        </div>
      </div>
    `);
  }

  function buyShopItem(itemId) {
    const item = SHOP_ITEMS.find(x => x.id === itemId);
    if (!item) return;
    const money = state.rpg.pokedollars || 0;
    if (money < item.price) {
      showToast(`Pas assez de PokéDollars ! Il te faut ${fmtNum(item.price)} ₽.`, 'warning');
      return;
    }
    if (item.type === 'candy') {
      const pid = state.rpg.activeId;
      const entry = state.rpg.roster[pid];
      if (!entry) return;
      const curLvl = calcPokeLevelFromXP(entry.xp);
      if (curLvl >= 100) {
        showToast(`${getPoke(pid).name} est déjà au niveau 100 !`, 'info');
        return;
      }
      state.rpg.pokedollars -= item.price;
      entry.xp = Math.max(entry.xp + 1, xpForPokeLevel(curLvl + 1));
      persist(); playSound('crit'); render();
      showToast(`🍬 Super Bonbon ! ${getPoke(pid).name} passe Niv. ${curLvl + 1} !`, 'success');
      openShopModal();
      return;
    }
    state.rpg.pokedollars -= item.price;
    state.rpg.balls[item.ball] = (state.rpg.balls[item.ball] || 0) + item.qty;
    persist(); playSound('hit'); render();
    showToast(`🛒 Acheté : ${item.name} (-${fmtNum(item.price)} ₽)`, 'success');
    openShopModal();
  }

  function openMewtwoRaidModal() {
    const mw = state.rpg.mewtwo;
    const comp = getCompanionInfo();
    const camp = getCampaignProgress();
    const badgesCount = camp.unlockedBadges.length;
    const isUnlocked = badgesCount >= 8;
    const mwPct = Math.max(0, Math.min(100, Math.round((mw.hp / mw.maxHp) * 100)));
    const canCatch = isUnlocked && mwPct <= 15;
    const effVsMewtwo = getBossTypeEffectiveness(comp.pokeId, ['Psy']);
    const quote = !isUnlocked
      ? `« La Caverne Azurée est scellée. Reviens quand tu auras vaincu les 8 Gardiens de Kanto (${badgesCount}/8 Badges). »`
      : mw.hp <= 0
      ? '« Ta discipline naturelle a fendu mes 50 000 PV... Lance ta Ball si tu crois pouvoir me contenir. »'
      : canCatch
      ? '« Impossible... Ma barrière psychique cède devant un mortel ! »'
      : '« Les faibles prient. Toi, tu soulèves le fer. Brise mes 50 000 PV avec un Pokémon Niv. 45+ si tu l’oses. »';

    openModal('🟣 CAVERNE AZURÉE : RAID MEWTWO (#0150)', `
      <div class="stack-3">
        <div id="raid-arena-box" class="capture-stage capture-stage-psychic" style="min-height:205px;">
          <span class="badge mewtwo-badge" style="position:absolute;top:10px;left:12px;">BOSS LÉGENDAIRE · NIV. 70 · PSY</span>
          <span class="badge" style="position:absolute;top:10px;right:12px;">${isUnlocked ? `⚡ ${state.rpg.raidCharges} charges` : `🔒 ${badgesCount}/8 Badges`}</span>
          <div class="flex items-center justify-around w-full gap-2 mt-3">
            <div class="flex flex-col items-center">
              ${renderPokemonArt(comp.pokeId, 88)}
              <span class="text-xs font-bold mt-1">${esc(comp.displayName)}</span>
              <span class="text-xs muted">Niv. ${comp.pokeLevel} ${effVsMewtwo >= 1.35 ? '🔥×1.45' : (effVsMewtwo < 1 ? '⚠️×0.65' : '')}</span>
            </div>
            <div class="text-xl font-bold text-primary">VS</div>
            <div id="raid-mewtwo-sprite" class="flex flex-col items-center">
              ${renderPokemonArt(150, 114)}
              <span class="text-xs font-bold" style="color:#e9d5ff;">MEWTWO #150</span>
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
          ${!isUnlocked ? `
            <button data-action="open-league" class="btn-secondary w-full py-2-5 text-xs">
              🔒 Verrouillé — Obtiens les 8 Badges de Kanto (${badgesCount}/8)
            </button>
          ` : `
            ${canCatch ? `
              <button data-action="start-capture-mewtwo" class="btn-psychic w-full py-2-5 text-sm">
                🟣 TENTER DE CAPTURER MEWTWO (#0150) !
              </button>
            ` : ''}
            ${mw.hp > 0 ? `
              <button data-action="raid-attack-mewtwo" class="btn-primary w-full py-2-5 text-xs" ${state.rpg.raidCharges <= 0 ? 'disabled' : ''}>
                ⚔️ Attaquer avec ${esc(comp.displayName)} (1⚡ · reste ${state.rpg.raidCharges})
              </button>
            ` : `
              <button data-action="raid-reset-mewtwo" class="btn-secondary w-full py-2 text-xs">
                🔄 Relancer un Raid Revanche (50 000 PV)
              </button>
            `}
          `}
        </div>

        <div class="text-xs muted text-center">
          Règles Hardcore : débloqué à <strong>8 Badges</strong> (Caverne Azurée) · Capturable sous <strong>15 % PV</strong> · Si ton Pokémon Principal est sous le Niv. 45 ou peu efficace contre Psy, Mewtwo régénère <strong>+900 PV</strong> par riposte !
        </div>
      </div>
    `);
  }

  function executeMewtwoRaidAttack() {
    const camp = getCampaignProgress();
    if (camp.unlockedBadges.length < 8) {
      showToast(`🔒 Caverne Azurée scellée ! Obtiens les 8 Badges (${camp.unlockedBadges.length}/8).`, 'warning');
      return;
    }
    if ((state.rpg.raidCharges || 0) <= 0) {
      showToast('Plus de charges ⚡ ! Termine une séance pour recharger ton énergie de Raid.', 'warning');
      return;
    }
    const mw = state.rpg.mewtwo;
    if (mw.hp <= 0) return;

    state.rpg.raidCharges -= 1;
    const hit = calcMewtwoRaidStrike();
    mw.hp = Math.max(0, mw.hp - hit.dmg);
    let healMsg = '';
    if (mw.hp > 0 && hit.mewtwoHeal > 0) {
      mw.hp = Math.min(mw.maxHp, mw.hp + hit.mewtwoHeal);
      healMsg = ` · Mewtwo riposte Soin Psychique (+${fmtNum(hit.mewtwoHeal)} PV) !`;
    }
    let bonusMsg = '';
    if (mw.hp === 0) {
      state.rpg.pokedollars = (state.rpg.pokedollars || 0) + 2500;
      bonusMsg = ' · Barrière BRISÉE ! (+2 500 ₽ bonus !)';
    }
    ui.raidLog = `${hit.isCrit ? '💥 CRITIQUE ! ' : '⚔️ '}${hit.attackerName} lance ${hit.skillName} : -${fmtNum(hit.dmg)} PV !${healMsg}${bonusMsg}`;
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
            <button data-action="reset-real" class="btn-primary px-3 py-1-5 text-xs">⚔️ Nouvelle Partie à zéro (Niv. 1)</button>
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
    else if (a === 'open-rename-warrior') openRenameWarriorModal();
    else if (a === 'open-pack') openPackModal();
    else if (a === 'next-quote') { ui.quoteIdx = ((typeof ui.quoteIdx === 'number' ? ui.quoteIdx : 0) + 1) % WARRIOR_QUOTES.length; render(); }
    else if (a === 'open-ftx-table') openFtxTableModal();
    else if (a === 'set-load-mode') {
      const entry = state.activeWorkout?.exercises[Number(t.dataset.exIdx)];
      const mode = t.dataset.mode || 'kg';
      if (entry) {
        entry.loadMode = mode;
        if (mode === '1p' || mode === '2p') {
          entry.sets.forEach(s => {
            const nearest = kgToNearestFtxPlate(s.weight, mode);
            s.weight = mode === '2p' ? nearest.p2Kg : nearest.p1Kg;
          });
        }
        persist(); render();
        showToast(mode === 'kg' ? 'Saisie en kg' : mode === '1p' ? 'Mode Inspire FTX : 1 Poulie (Pl. 0–15)' : 'Mode Inspire FTX : 2 Poulies (Pl. 0–15)', 'info');
      }
    }
    else if (a === 'step-plate') {
      const entry = state.activeWorkout?.exercises[Number(t.dataset.exIdx)];
      const mode = t.dataset.mode || '1p';
      const delta = Number(t.dataset.delta) || 0;
      if (entry?.sets[Number(t.dataset.setIdx)]) {
        const s = entry.sets[Number(t.dataset.setIdx)];
        const curPlate = kgToNearestFtxPlate(s.weight, mode).plate;
        const nextPlate = Math.max(0, Math.min(15, curPlate + delta));
        s.weight = ftxPlateToKg(nextPlate, mode);
        persist(); render();
      }
    }
    else if (a === 'apply-overload') {
      const entry = state.activeWorkout?.exercises[Number(t.dataset.exIdx)];
      if (entry) {
        const ex = getExerciseById(entry.exerciseId);
        const mode = entry.loadMode || (isCableOrPlateExercise(ex) ? '1p' : 'kg');
        const plan = computeSmartHypertrophyPlan(entry.exerciseId, entry.repMin || 8, entry.repMax || 12, entry.sets.length || 3, 0, mode);
        entry.sets.forEach((s, i) => {
          if (!s.done) {
            const ps = plan.plannedSets[Math.min(i, plan.plannedSets.length - 1)];
            s.weight = ps.weight;
            s.reps = ps.reps;
            s.rpe = ps.rpe || 8;
          }
        });
        entry.liveCoachNote = `🧠 Plan recalculé : ${plan.summaryLabel}`;
        persist(); render();
        showToast(`🧠 Plan hypertrophie recalculé (${plan.topWeight} kg × ${plan.topReps})`, 'success');
      }
    }
    else if (a === 'select-warrior-curve') { ui.warriorCurve = t.dataset.curve || 'power'; render(); }
    else if (a === 'open-journal') openJournalModal(t.dataset.page ? Number(t.dataset.page) : null);
    else if (a === 'open-chapter-lore') openChapterLoreModal(Number(t.dataset.idx));
    else if (a === 'make-camp-choice') makeCampChoice(t.dataset.dilemma, t.dataset.choice);
    else if (a === 'open-ranked-modal') openRankedLadderModal();
    else if (a === 'open-reminders') openRemindersModal();
    else if (a === 'enable-notifs') requestLocalNotifPermission();
    else if (a === 'open-league') openLeagueModal();
    else if (a === 'claim-bounty') claimWeeklyBounty(t.dataset.id);
    else if (a === 'claim-myth') claimMythHunt(t.dataset.id);
    else if (a === 'activate-spartan-rage') activateSpartanRage();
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
        const sIdx = Number(t.dataset.setIdx);
        const s = entry.sets[sIdx];
        const levels = [7, 8, 9, 10]; // RIR 3 (Facile), RIR 2 (Opti), RIR 1 (Dur), Échec
        const cur = Math.round(Number(s.rpe) || 8);
        const i = levels.indexOf(cur);
        s.rpe = levels[(i + 1) % levels.length];
        if (s.done) adaptRemainingSetsLive(entry, sIdx);
        persist(); render();
      }
    }
    else if (a === 'toggle-set-done') {
      const entry = state.activeWorkout?.exercises[Number(t.dataset.exIdx)];
      if (entry) {
        const sIdx = Number(t.dataset.setIdx);
        const s = entry.sets[sIdx];
        s.done = !s.done;
        if (s.done) {
          const camp = getCampaignProgress();
          s.isPR = checkSetIsPR(entry.exerciseId, s.weight, s.reps);
          const dmg = calcSetBossDamage(entry.exerciseId, s, camp.unlockedRelics);
          ui.bossShake = true; setTimeout(() => { ui.bossShake = false; }, 320);
          const adapt = adaptRemainingSetsLive(entry, sIdx);
          if (s.isPR) { playSound('crit'); spawnDamagePop(`💥 CRIT -${fmtNum(dmg)} PV !`, true); showToast(`💥 PR ! -${fmtNum(dmg)} PV (+35 XP)`, 'success'); }
          else {
            playSound('hit'); spawnDamagePop(`⚔️ -${fmtNum(dmg)} PV`, false);
            if (adapt && adapt.adapted) showToast(adapt.note, 'info');
          }
          startRestTimer(entry.restSec || state.settings.defaultRestSec || 90);
        } else s.isPR = false;
        persist(); render();
      }
    }
    else if (a === 'start-rest') startRestTimer(Number(t.dataset.sec) || 90);
    else if (a === 'rest-adjust') adjustRestTimer(Number(t.dataset.delta) || 0);
    else if (a === 'rest-stop') stopRestTimer();
    else if (a === 'finish-workout') finishActiveWorkout();
    else if (a === 'cancel-workout') {
      if (typeof confirm !== 'function' || confirm('Annuler la séance en cours sans l’enregistrer ?')) {
        state.activeWorkout = null; stopRestTimer(); if (ui.elapsedIntervalId) clearInterval(ui.elapsedIntervalId); persist(); render();
      }
    }
    else if (a === 'view-workout-detail') openWorkoutDetailModal(t.dataset.id);
    else if (a === 'delete-workout') {
      if (typeof confirm !== 'function' || confirm('Supprimer définitivement cette séance de ton historique ?')) {
        state.workouts = state.workouts.filter(w => w.id !== t.dataset.id); persist(); render();
        showToast('Séance supprimée de l’historique', 'info');
      }
    }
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
    else if (a === 'open-ai-coach') openAICoachModal();
    else if (a === 'reset-real') {
      if (typeof confirm === 'function' && !confirm('Réinitialiser toutes tes séances et repartir à zéro (Niveau 1) ? Pense à exporter ton JSON avant si besoin.')) return;
      state.workouts = [];
      state.bodyLogs = [];
      state.activeWorkout = null;
      state.settings.isDemoData = false;
      state.rpg.bonusXp = 0;
      state.rpg.claimedBounties = {};
      state.rpg.claimedMyths = {};
      state.rpg.storyChoices = {};
      state.rpg.seasonBest = {};
      state.rpg.leagueCleared = [];
      persist(); closeModal(); ui.tab = 'adventure'; render(); playSound('crit');
      showToast('⚔️ Nouvelle Partie lancée au Niveau 1 !', 'success');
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
    if (t.dataset?.livePlate && state.activeWorkout) {
      const entry = state.activeWorkout.exercises[Number(t.dataset.exIdx)];
      if (entry?.sets[Number(t.dataset.setIdx)]) {
        entry.sets[Number(t.dataset.setIdx)].weight = ftxPlateToKg(Number(t.value), t.dataset.livePlate);
        persist(); render();
      }
    }
    else if (t.id === 'prog-ex-select') { ui.progExerciseId = t.value; render(); }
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
      const dataUrl = await resizeImageFile(fileInput.files[0], 760, 0.78);
      const thumbUrl = await resizeImageFile(fileInput.files[0], 420, 0.68);
      if (!dataUrl) { showToast('Impossible de traiter cette image.', 'error'); return; }
      const id = uid('photo'), comp = getCompanionInfo();
      await savePhotoBlob(id, dataUrl, thumbUrl || dataUrl);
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
    } else if (form.id === 'reminder-form') {
      state.rpg.reminderTime = String(fd.get('reminderTime') || '18:00');
      state.rpg.reminderDays = String(fd.get('reminderDays') || 'daily');
      persist();
      downloadCalendarICS(state.rpg.reminderTime, state.rpg.reminderDays);
    } else if (form.id === 'rename-warrior-form') {
      const nm = String(fd.get('warriorName') || '').trim().slice(0, 24);
      if (nm) {
        state.rpg.companionNickname = nm;
        persist(); closeModal(); render(); playSound('crit');
        showToast(`⚔️ Ton Guerrier s’appelle désormais ${nm} !`, 'success');
      }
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
