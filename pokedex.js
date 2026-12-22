// ============================================================
// FORGE QUEST — POKÉDEX COMPLET 151 (GÉNÉRATION I)
// Niveaux d'évolution authentiques Pokémon + Routes de Kanto par Badge
// ============================================================
(function (global) {
  'use strict';

  const TYPE_META = {
    Plante:   { color: '#22c55e', muscle: 'Jambes',            icon: '🌿' },
    Poison:   { color: '#a855f7', muscle: 'Abdos & Lombaires', icon: '☠️' },
    Feu:      { color: '#f97316', muscle: 'Pectoraux',         icon: '🔥' },
    Vol:      { color: '#38bdf8', muscle: 'Épaules',           icon: '🦅' },
    Eau:      { color: '#0ea5e9', muscle: 'Jambes',            icon: '🌊' },
    Insecte:  { color: '#84cc16', muscle: 'Abdos & Lombaires', icon: '🪲' },
    Normal:   { color: '#94a3b8', muscle: 'Cardio',            icon: '⭐' },
    Électrik: { color: '#eab308', muscle: 'Cardio',            icon: '⚡' },
    Sol:      { color: '#d97706', muscle: 'Dos',               icon: '⛰️' },
    Fée:      { color: '#f472b6', muscle: 'Biceps',            icon: '✨' },
    Combat:   { color: '#dc2626', muscle: 'Pectoraux',         icon: '🥊' },
    Psy:      { color: '#c084fc', muscle: 'Abdos & Lombaires', icon: '🔮' },
    Roche:    { color: '#a16207', muscle: 'Dos',               icon: '🪨' },
    Acier:    { color: '#64748b', muscle: 'Dos',               icon: '⚙️' },
    Glace:    { color: '#06b6d4', muscle: 'Jambes',            icon: '❄️' },
    Spectre:  { color: '#6366f1', muscle: 'Dos',               icon: '👻' },
    Dragon:   { color: '#7c3aed', muscle: 'Pectoraux',         icon: '🐉' }
  };

  const TYPE_STRONG = {
    Feu:      ['Plante', 'Glace', 'Insecte', 'Acier'],
    Eau:      ['Feu', 'Sol', 'Roche'],
    Plante:   ['Eau', 'Sol', 'Roche'],
    Électrik: ['Eau', 'Vol'],
    Glace:    ['Plante', 'Sol', 'Vol', 'Dragon'],
    Combat:   ['Normal', 'Glace', 'Roche', 'Acier'],
    Poison:   ['Plante', 'Fée'],
    Sol:      ['Feu', 'Électrik', 'Poison', 'Roche', 'Acier'],
    Vol:      ['Plante', 'Combat', 'Insecte'],
    Psy:      ['Combat', 'Poison'],
    Insecte:  ['Plante', 'Psy'],
    Roche:    ['Feu', 'Glace', 'Vol', 'Insecte'],
    Spectre:  ['Psy', 'Spectre'],
    Dragon:   ['Dragon'],
    Acier:    ['Glace', 'Roche', 'Fée'],
    Fée:      ['Combat', 'Dragon'],
    Normal:   []
  };

  const TYPE_WEAK = {
    Feu:      ['Eau', 'Roche', 'Feu', 'Dragon'],
    Eau:      ['Eau', 'Plante', 'Dragon'],
    Plante:   ['Feu', 'Plante', 'Poison', 'Vol', 'Insecte', 'Dragon', 'Acier'],
    Électrik: ['Plante', 'Électrik', 'Sol', 'Dragon'],
    Glace:    ['Feu', 'Eau', 'Glace', 'Acier'],
    Combat:   ['Poison', 'Vol', 'Psy', 'Insecte', 'Spectre', 'Fée'],
    Poison:   ['Poison', 'Sol', 'Roche', 'Spectre', 'Acier'],
    Sol:      ['Plante', 'Insecte', 'Vol'],
    Vol:      ['Électrik', 'Roche', 'Acier'],
    Psy:      ['Psy', 'Acier'],
    Insecte:  ['Feu', 'Combat', 'Poison', 'Vol', 'Spectre', 'Acier', 'Fée'],
    Roche:    ['Combat', 'Sol', 'Acier'],
    Spectre:  ['Normal'],
    Dragon:   ['Acier', 'Fée'],
    Acier:    ['Feu', 'Eau', 'Électrik', 'Acier'],
    Fée:      ['Feu', 'Poison', 'Acier'],
    Normal:   ['Roche', 'Acier', 'Spectre']
  };

  // [id, nom, types, evoTo, evoLvl (AUTHENTIQUE POKÉMON GEN 1!), rarity]
  const RAW = [
    [1,'Bulbizarre',['Plante','Poison'],2,16,'starter'],
    [2,'Herbizarre',['Plante','Poison'],3,32,'rare'],
    [3,'Florizarre',['Plante','Poison'],null,null,'epique'],
    [4,'Salamèche',['Feu'],5,16,'starter'],
    [5,'Reptincel',['Feu'],6,36,'rare'],
    [6,'Dracaufeu',['Feu','Vol'],null,null,'epique'],
    [7,'Carapuce',['Eau'],8,16,'starter'],
    [8,'Carabaffe',['Eau'],9,36,'rare'],
    [9,'Tortank',['Eau'],null,null,'epique'],
    [10,'Chenipan',['Insecte'],11,7,'commun'],
    [11,'Chrysacier',['Insecte'],12,10,'commun'],
    [12,'Papilusion',['Insecte','Vol'],null,null,'rare'],
    [13,'Aspicot',['Insecte','Poison'],14,7,'commun'],
    [14,'Coconfort',['Insecte','Poison'],15,10,'commun'],
    [15,'Dardargnan',['Insecte','Poison'],null,null,'rare'],
    [16,'Roucool',['Normal','Vol'],17,18,'commun'],
    [17,'Roucoups',['Normal','Vol'],18,36,'rare'],
    [18,'Roucarnage',['Normal','Vol'],null,null,'epique'],
    [19,'Rattata',['Normal'],20,20,'commun'],
    [20,'Rattatac',['Normal'],null,null,'rare'],
    [21,'Piafabec',['Normal','Vol'],22,20,'commun'],
    [22,'Rapasdepic',['Normal','Vol'],null,null,'rare'],
    [23,'Abo',['Poison'],24,22,'commun'],
    [24,'Arbok',['Poison'],null,null,'rare'],
    [25,'Pikachu',['Électrik'],26,26,'rare'],
    [26,'Raichu',['Électrik'],null,null,'epique'],
    [27,'Sabelette',['Sol'],28,22,'commun'],
    [28,'Sablaireau',['Sol'],null,null,'rare'],
    [29,'Nidoran♀',['Poison'],30,16,'commun'],
    [30,'Nidorina',['Poison'],31,32,'rare'],
    [31,'Nidoqueen',['Poison','Sol'],null,null,'epique'],
    [32,'Nidoran♂',['Poison'],33,16,'commun'],
    [33,'Nidorino',['Poison'],34,32,'rare'],
    [34,'Nidoking',['Poison','Sol'],null,null,'epique'],
    [35,'Mélofée',['Fée'],36,26,'rare'],
    [36,'Mélodelfe',['Fée'],null,null,'epique'],
    [37,'Goupix',['Feu'],38,28,'rare'],
    [38,'Feunard',['Feu'],null,null,'epique'],
    [39,'Rondoudou',['Normal','Fée'],40,25,'commun'],
    [40,'Grodoudou',['Normal','Fée'],null,null,'rare'],
    [41,'Nosferapti',['Poison','Vol'],42,22,'commun'],
    [42,'Nosferalto',['Poison','Vol'],null,null,'rare'],
    [43,'Mystherbe',['Plante','Poison'],44,21,'commun'],
    [44,'Ortide',['Plante','Poison'],45,32,'rare'],
    [45,'Rafflesia',['Plante','Poison'],null,null,'epique'],
    [46,'Paras',['Insecte','Plante'],47,24,'commun'],
    [47,'Parasect',['Insecte','Plante'],null,null,'rare'],
    [48,'Mimitoss',['Insecte','Poison'],49,31,'commun'],
    [49,'Aéromite',['Insecte','Poison'],null,null,'rare'],
    [50,'Taupiqueur',['Sol'],51,26,'commun'],
    [51,'Triopikeur',['Sol'],null,null,'rare'],
    [52,'Miaouss',['Normal'],53,28,'commun'],
    [53,'Persian',['Normal'],null,null,'rare'],
    [54,'Psykokwak',['Eau'],55,33,'commun'],
    [55,'Akwakwak',['Eau'],null,null,'rare'],
    [56,'Férosinge',['Combat'],57,28,'commun'],
    [57,'Colossinge',['Combat'],null,null,'epique'],
    [58,'Caninos',['Feu'],59,30,'rare'],
    [59,'Arcanin',['Feu'],null,null,'epique'],
    [60,'Ptitard',['Eau'],61,25,'commun'],
    [61,'Têtarte',['Eau'],62,36,'rare'],
    [62,'Tartard',['Eau','Combat'],null,null,'epique'],
    [63,'Abra',['Psy'],64,16,'rare'],
    [64,'Kadabra',['Psy'],65,36,'rare'],
    [65,'Alakazam',['Psy'],null,null,'epique'],
    [66,'Machoc',['Combat'],67,28,'commun'],
    [67,'Machopeur',['Combat'],68,40,'rare'],
    [68,'Mackogneur',['Combat'],null,null,'epique'],
    [69,'Chétiflor',['Plante','Poison'],70,21,'commun'],
    [70,'Boustiflor',['Plante','Poison'],71,32,'rare'],
    [71,'Empiflor',['Plante','Poison'],null,null,'epique'],
    [72,'Tentacool',['Eau','Poison'],73,30,'commun'],
    [73,'Tentacruel',['Eau','Poison'],null,null,'rare'],
    [74,'Racaillou',['Roche','Sol'],75,25,'commun'],
    [75,'Gravalanch',['Roche','Sol'],76,38,'rare'],
    [76,'Grolem',['Roche','Sol'],null,null,'epique'],
    [77,'Ponyta',['Feu'],78,40,'rare'],
    [78,'Galopa',['Feu'],null,null,'epique'],
    [79,'Ramoloss',['Eau','Psy'],80,37,'commun'],
    [80,'Flagadoss',['Eau','Psy'],null,null,'epique'],
    [81,'Magnéti',['Électrik','Acier'],82,30,'commun'],
    [82,'Magnéton',['Électrik','Acier'],null,null,'rare'],
    [83,'Canarticho',['Normal','Vol'],null,null,'rare'],
    [84,'Doduo',['Normal','Vol'],85,31,'commun'],
    [85,'Dodrio',['Normal','Vol'],null,null,'rare'],
    [86,'Otaria',['Eau'],87,34,'commun'],
    [87,'Lamantine',['Eau','Glace'],null,null,'rare'],
    [88,'Tadmorv',['Poison'],89,38,'commun'],
    [89,'Grotadmorv',['Poison'],null,null,'rare'],
    [90,'Kokiyas',['Eau'],91,30,'commun'],
    [91,'Crustabri',['Eau','Glace'],null,null,'epique'],
    [92,'Fantominus',['Spectre','Poison'],93,25,'rare'],
    [93,'Spectrum',['Spectre','Poison'],94,38,'rare'],
    [94,'Ectoplasma',['Spectre','Poison'],null,null,'epique'],
    [95,'Onix',['Roche','Sol'],null,null,'rare'],
    [96,'Soporifik',['Psy'],97,26,'commun'],
    [97,'Hypnomade',['Psy'],null,null,'rare'],
    [98,'Krabby',['Eau'],99,28,'commun'],
    [99,'Krabboss',['Eau'],null,null,'rare'],
    [100,'Voltorbe',['Électrik'],101,30,'commun'],
    [101,'Électrode',['Électrik'],null,null,'rare'],
    [102,'Noeunoeuf',['Plante','Psy'],103,30,'commun'],
    [103,'Noadkoko',['Plante','Psy'],null,null,'epique'],
    [104,'Osselait',['Sol'],105,28,'rare'],
    [105,'Ossatueur',['Sol'],null,null,'epique'],
    [106,'Kicklee',['Combat'],null,null,'epique'],
    [107,'Tygnon',['Combat'],null,null,'epique'],
    [108,'Excelangue',['Normal'],null,null,'rare'],
    [109,'Smogo',['Poison'],110,35,'commun'],
    [110,'Smogogo',['Poison'],null,null,'rare'],
    [111,'Rhinocorne',['Sol','Roche'],112,42,'rare'],
    [112,'Rhinoféros',['Sol','Roche'],null,null,'epique'],
    [113,'Leveinard',['Normal'],null,null,'epique'],
    [114,'Saquedeneu',['Plante'],null,null,'rare'],
    [115,'Kangourex',['Normal'],null,null,'epique'],
    [116,'Hypotrempe',['Eau'],117,32,'commun'],
    [117,'Hypocéan',['Eau'],null,null,'rare'],
    [118,'Poissirène',['Eau'],119,33,'commun'],
    [119,'Poissoroy',['Eau'],null,null,'rare'],
    [120,'Stari',['Eau'],121,30,'commun'],
    [121,'Staross',['Eau','Psy'],null,null,'epique'],
    [122,'M. Mime',['Psy','Fée'],null,null,'rare'],
    [123,'Insécateur',['Insecte','Vol'],null,null,'epique'],
    [124,'Lippoutou',['Glace','Psy'],null,null,'rare'],
    [125,'Élektek',['Électrik'],null,null,'epique'],
    [126,'Magmar',['Feu'],null,null,'epique'],
    [127,'Scarabrute',['Insecte'],null,null,'epique'],
    [128,'Tauros',['Normal'],null,null,'epique'],
    [129,'Magicarpe',['Eau'],130,20,'commun'],
    [130,'Léviator',['Eau','Vol'],null,null,'epique'],
    [131,'Lokhlass',['Eau','Glace'],null,null,'epique'],
    [132,'Métamorph',['Normal'],null,null,'rare'],
    [133,'Évoli',['Normal'],135,25,'rare'],
    [134,'Aquali',['Eau'],null,null,'epique'],
    [135,'Voltali',['Électrik'],null,null,'epique'],
    [136,'Pyroli',['Feu'],null,null,'epique'],
    [137,'Porygon',['Normal'],null,null,'rare'],
    [138,'Amonita',['Roche','Eau'],139,40,'rare'],
    [139,'Amonistar',['Roche','Eau'],null,null,'epique'],
    [140,'Kabuto',['Roche','Eau'],141,40,'rare'],
    [141,'Kabutops',['Roche','Eau'],null,null,'epique'],
    [142,'Ptéra',['Roche','Vol'],null,null,'epique'],
    [143,'Ronflex',['Normal'],null,null,'epique'],
    [144,'Artikodin',['Glace','Vol'],null,null,'legendaire'],
    [145,'Électhor',['Électrik','Vol'],null,null,'legendaire'],
    [146,'Sulfura',['Feu','Vol'],null,null,'legendaire'],
    [147,'Minidraco',['Dragon'],148,30,'rare'],
    [148,'Draco',['Dragon'],149,55,'epique'],
    [149,'Dracolosse',['Dragon','Vol'],null,null,'epique'],
    [150,'Mewtwo',['Psy'],null,null,'legendaire'],
    [151,'Mew',['Psy'],null,null,'legendaire']
  ];

  // Progression authentique des Routes de Kanto (débloquées au fil de tes Badges !)
  const KANTO_ROUTES = [
    {
      id: 'route_1', minBadges: 0, name: 'Route 1 & Forêt de Jade',
      levelRange: 'Niv. 3–8', icon: '🌲', muscle: 'Cardio',
      desc: 'Début du voyage : Roucool, Rattata, Chenipan, Aspicot, Piafabec, Nidoran, Pikachu (rare).',
      ids: [10, 13, 16, 19, 21, 25, 29, 32, 46, 56]
    },
    {
      id: 'route_2', minBadges: 1, name: 'Mont Sélénite & Azuria',
      levelRange: 'Niv. 10–16', icon: '🪨', muscle: 'Dos',
      desc: 'Badge #1 requis : Racaillou, Nosferapti, Mélofée, Sabelette, Abo, Mystherbe, Chétiflor, Abra, Magicarpe.',
      ids: [23, 27, 35, 39, 41, 43, 60, 63, 69, 74, 129, 1, 4, 7]
    },
    {
      id: 'route_3', minBadges: 2, name: 'Carmin-sur-Mer & Cave Taupiqueur',
      levelRange: 'Niv. 18–24', icon: '⚡', muscle: 'Pectoraux',
      desc: 'Badge #2 requis : Voltorbe, Magnéti, Taupiqueur, Miaouss, Caninos, Machoc, Onix, Soporifik, Canarticho.',
      ids: [50, 52, 54, 58, 66, 81, 83, 95, 96, 100]
    },
    {
      id: 'route_4', minBadges: 3, name: 'Lavanville & Céladopole',
      levelRange: 'Niv. 25–32', icon: '👻', muscle: 'Abdos & Lombaires',
      desc: 'Badge #3 requis : Fantominus, Osselait, Goupix, Ponyta, Évoli, Smogo, Tadmorv, Mimitoss, Métamorph.',
      ids: [37, 48, 77, 88, 92, 104, 109, 114, 132, 133, 137]
    },
    {
      id: 'route_5', minBadges: 4, name: 'Parmanie & Parc Safari',
      levelRange: 'Niv. 32–38', icon: '🌿', muscle: 'Jambes',
      desc: 'Badge #4 requis : Insécateur, Scarabrute, Tauros, Kangourex, Rhinocorne, Leveinard, Doduo, Noeunoeuf, Minidraco.',
      ids: [84, 102, 108, 111, 113, 115, 123, 127, 128, 147]
    },
    {
      id: 'route_6', minBadges: 5, name: 'Safrania & Dojo des Maîtres',
      levelRange: 'Niv. 38–44', icon: '🥊', muscle: 'Pectoraux',
      desc: 'Badge #5 requis : Kicklee, Tygnon, M. Mime, Lippoutou, Élektek, Magmar, Lokhlass, Ramoloss.',
      ids: [79, 106, 107, 122, 124, 125, 126, 131, 134, 135, 136]
    },
    {
      id: 'route_7', minBadges: 6, name: 'Cramois’Île & Îles Écume',
      levelRange: 'Niv. 44–52', icon: '🌊', muscle: 'Jambes',
      desc: 'Badge #6 requis : Otaria, Kokiyas, Stari, Krabby, Hypotrempe, Poissirène, Tentacool, Fossiles & Ronflex.',
      ids: [72, 86, 90, 98, 116, 118, 120, 138, 140, 142, 143]
    },
    {
      id: 'route_8', minBadges: 7, name: 'Route Victoire & Caverne Azurée',
      levelRange: 'Niv. 55–70', icon: '👑', muscle: 'Pectoraux',
      desc: 'Badge #7 requis : Oiseaux Légendaires (Artikodin, Électhor, Sulfura), Dracolosse, Léviator & Mew (#151) !',
      ids: [130, 144, 145, 146, 149, 151]
    }
  ];

  const RARITY_META = {
    starter:    { label: 'Starter',    catchRate: 0.55, cls: 'rarity-starter' },
    commun:     { label: 'Commun',     catchRate: 0.65, cls: 'rarity-rare' },
    rare:       { label: 'Rare',       catchRate: 0.42, cls: 'rarity-epic' },
    epique:     { label: 'Épique',     catchRate: 0.28, cls: 'rarity-mythic' },
    legendaire: { label: 'Légendaire', catchRate: 0.16, cls: 'rarity-legendary' }
  };

  const POKEDEX = RAW.map(([id, name, types, evoTo, evoLvl, rarity]) => {
    const t0 = TYPE_META[types[0]] || TYPE_META.Normal;
    const t1 = types[1] ? TYPE_META[types[1]] : null;
    const rMeta = RARITY_META[rarity] || RARITY_META.commun;
    const passiveBonus = rarity === 'legendaire' ? 0.15 : rarity === 'epique' ? 0.10 : rarity === 'rare' ? 0.07 : 0.05;
    return {
      id,
      numStr: String(id).padStart(4, '0'),
      name,
      types,
      color: t0.color,
      accent: t1 ? t1.color : '#facc15',
      icon: t0.icon,
      muscle: t0.muscle,
      evoTo,
      evoLvl,
      rarity,
      rarityLabel: rMeta.label,
      rarityCls: rMeta.cls,
      catchRate: rMeta.catchRate,
      passiveBonus,
      passiveText: rarity === 'legendaire'
        ? '+15 % Dégâts Boss & +15 % XP'
        : `+${Math.round(passiveBonus * 100)} % dégâts ${t0.muscle}`,
      artUrl: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`,
      shinyArtUrl: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/${id}.png`
    };
  });

  const POKEDEX_MAP = Object.fromEntries(POKEDEX.map(p => [p.id, p]));

  function getTypeEffectiveness(attackerTypes, defenderTypes) {
    let best = 1.0;
    for (const atk of attackerTypes || []) {
      let mult = 1.0;
      for (const def of defenderTypes || []) {
        if ((TYPE_STRONG[atk] || []).includes(def)) mult *= 1.45;
        else if ((TYPE_WEAK[atk] || []).includes(def)) mult *= 0.78;
      }
      if (mult > best) best = mult;
    }
    return Math.round(best * 100) / 100;
  }

  global.FORGE_POKEDEX = {
    POKEDEX,
    POKEDEX_MAP,
    KANTO_ROUTES,
    TYPE_META,
    TYPE_STRONG,
    TYPE_WEAK,
    getTypeEffectiveness
  };
})(window);
