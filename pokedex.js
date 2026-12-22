// ============================================================
// FORGE QUEST — POKÉDEX COMPLET 151 (GÉNÉRATION I)
// Format compact : [id, nomFR, [types], evoTo, evoLvl, rarity]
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

  // Efficacité des types (Attaquant -> Types vulnérables x1.45)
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

  // [id, nom, types, evoTo, evoLvl, rarity]
  // evoLvl est calibré sport-RPG (6 / 12 ou 9) pour des évolutions gratifiantes au fil des semaines
  const RAW = [
    [1,'Bulbizarre',['Plante','Poison'],2,6,'starter'],
    [2,'Herbizarre',['Plante','Poison'],3,12,'rare'],
    [3,'Florizarre',['Plante','Poison'],null,null,'epique'],
    [4,'Salamèche',['Feu'],5,6,'starter'],
    [5,'Reptincel',['Feu'],6,12,'rare'],
    [6,'Dracaufeu',['Feu','Vol'],null,null,'epique'],
    [7,'Carapuce',['Eau'],8,6,'starter'],
    [8,'Carabaffe',['Eau'],9,12,'rare'],
    [9,'Tortank',['Eau'],null,null,'epique'],
    [10,'Chenipan',['Insecte'],11,4,'commun'],
    [11,'Chrysacier',['Insecte'],12,7,'commun'],
    [12,'Papilusion',['Insecte','Vol'],null,null,'rare'],
    [13,'Aspicot',['Insecte','Poison'],14,4,'commun'],
    [14,'Coconfort',['Insecte','Poison'],15,7,'commun'],
    [15,'Dardargnan',['Insecte','Poison'],null,null,'rare'],
    [16,'Roucool',['Normal','Vol'],17,5,'commun'],
    [17,'Roucoups',['Normal','Vol'],18,11,'rare'],
    [18,'Roucarnage',['Normal','Vol'],null,null,'epique'],
    [19,'Rattata',['Normal'],20,6,'commun'],
    [20,'Rattatac',['Normal'],null,null,'rare'],
    [21,'Piafabec',['Normal','Vol'],22,7,'commun'],
    [22,'Rapasdepic',['Normal','Vol'],null,null,'rare'],
    [23,'Abo',['Poison'],24,7,'commun'],
    [24,'Arbok',['Poison'],null,null,'rare'],
    [25,'Pikachu',['Électrik'],26,9,'rare'],
    [26,'Raichu',['Électrik'],null,null,'epique'],
    [27,'Sabelette',['Sol'],28,8,'commun'],
    [28,'Sablaireau',['Sol'],null,null,'rare'],
    [29,'Nidoran♀',['Poison'],30,6,'commun'],
    [30,'Nidorina',['Poison'],31,12,'rare'],
    [31,'Nidoqueen',['Poison','Sol'],null,null,'epique'],
    [32,'Nidoran♂',['Poison'],33,6,'commun'],
    [33,'Nidorino',['Poison'],34,12,'rare'],
    [34,'Nidoking',['Poison','Sol'],null,null,'epique'],
    [35,'Mélofée',['Fée'],36,9,'rare'],
    [36,'Mélodelfe',['Fée'],null,null,'epique'],
    [37,'Goupix',['Feu'],38,9,'rare'],
    [38,'Feunard',['Feu'],null,null,'epique'],
    [39,'Rondoudou',['Normal','Fée'],40,8,'commun'],
    [40,'Grodoudou',['Normal','Fée'],null,null,'rare'],
    [41,'Nosferapti',['Poison','Vol'],42,7,'commun'],
    [42,'Nosferalto',['Poison','Vol'],null,null,'rare'],
    [43,'Mystherbe',['Plante','Poison'],44,6,'commun'],
    [44,'Ortide',['Plante','Poison'],45,11,'rare'],
    [45,'Rafflesia',['Plante','Poison'],null,null,'epique'],
    [46,'Paras',['Insecte','Plante'],47,8,'commun'],
    [47,'Parasect',['Insecte','Plante'],null,null,'rare'],
    [48,'Mimitoss',['Insecte','Poison'],49,8,'commun'],
    [49,'Aéromite',['Insecte','Poison'],null,null,'rare'],
    [50,'Taupiqueur',['Sol'],51,8,'commun'],
    [51,'Triopikeur',['Sol'],null,null,'rare'],
    [52,'Miaouss',['Normal'],53,8,'commun'],
    [53,'Persian',['Normal'],null,null,'rare'],
    [54,'Psykokwak',['Eau'],55,9,'commun'],
    [55,'Akwakwak',['Eau'],null,null,'rare'],
    [56,'Férosinge',['Combat'],57,8,'commun'],
    [57,'Colossinge',['Combat'],null,null,'epique'],
    [58,'Caninos',['Feu'],59,10,'rare'],
    [59,'Arcanin',['Feu'],null,null,'epique'],
    [60,'Ptitard',['Eau'],61,6,'commun'],
    [61,'Têtarte',['Eau'],62,12,'rare'],
    [62,'Tartard',['Eau','Combat'],null,null,'epique'],
    [63,'Abra',['Psy'],64,6,'rare'],
    [64,'Kadabra',['Psy'],65,12,'rare'],
    [65,'Alakazam',['Psy'],null,null,'epique'],
    [66,'Machoc',['Combat'],67,6,'commun'],
    [67,'Machopeur',['Combat'],68,12,'rare'],
    [68,'Mackogneur',['Combat'],null,null,'epique'],
    [69,'Chétiflor',['Plante','Poison'],70,6,'commun'],
    [70,'Boustiflor',['Plante','Poison'],71,11,'rare'],
    [71,'Empiflor',['Plante','Poison'],null,null,'epique'],
    [72,'Tentacool',['Eau','Poison'],73,8,'commun'],
    [73,'Tentacruel',['Eau','Poison'],null,null,'rare'],
    [74,'Racaillou',['Roche','Sol'],75,6,'commun'],
    [75,'Gravalanch',['Roche','Sol'],76,12,'rare'],
    [76,'Grolem',['Roche','Sol'],null,null,'epique'],
    [77,'Ponyta',['Feu'],78,10,'rare'],
    [78,'Galopa',['Feu'],null,null,'epique'],
    [79,'Ramoloss',['Eau','Psy'],80,10,'commun'],
    [80,'Flagadoss',['Eau','Psy'],null,null,'epique'],
    [81,'Magnéti',['Électrik','Acier'],82,9,'commun'],
    [82,'Magnéton',['Électrik','Acier'],null,null,'rare'],
    [83,'Canarticho',['Normal','Vol'],null,null,'rare'],
    [84,'Doduo',['Normal','Vol'],85,9,'commun'],
    [85,'Dodrio',['Normal','Vol'],null,null,'rare'],
    [86,'Otaria',['Eau'],87,9,'commun'],
    [87,'Lamantine',['Eau','Glace'],null,null,'rare'],
    [88,'Tadmorv',['Poison'],89,9,'commun'],
    [89,'Grotadmorv',['Poison'],null,null,'rare'],
    [90,'Kokiyas',['Eau'],91,9,'commun'],
    [91,'Crustabri',['Eau','Glace'],null,null,'epique'],
    [92,'Fantominus',['Spectre','Poison'],93,6,'rare'],
    [93,'Spectrum',['Spectre','Poison'],94,12,'rare'],
    [94,'Ectoplasma',['Spectre','Poison'],null,null,'epique'],
    [95,'Onix',['Roche','Sol'],null,null,'rare'],
    [96,'Soporifik',['Psy'],97,8,'commun'],
    [97,'Hypnomade',['Psy'],null,null,'rare'],
    [98,'Krabby',['Eau'],99,8,'commun'],
    [99,'Krabboss',['Eau'],null,null,'rare'],
    [100,'Voltorbe',['Électrik'],101,8,'commun'],
    [101,'Électrode',['Électrik'],null,null,'rare'],
    [102,'Noeunoeuf',['Plante','Psy'],103,9,'commun'],
    [103,'Noadkoko',['Plante','Psy'],null,null,'epique'],
    [104,'Osselait',['Sol'],105,9,'rare'],
    [105,'Ossatueur',['Sol'],null,null,'epique'],
    [106,'Kicklee',['Combat'],null,null,'epique'],
    [107,'Tygnon',['Combat'],null,null,'epique'],
    [108,'Excelangue',['Normal'],null,null,'rare'],
    [109,'Smogo',['Poison'],110,9,'commun'],
    [110,'Smogogo',['Poison'],null,null,'rare'],
    [111,'Rhinocorne',['Sol','Roche'],112,11,'rare'],
    [112,'Rhinoféros',['Sol','Roche'],null,null,'epique'],
    [113,'Leveinard',['Normal'],null,null,'epique'],
    [114,'Saquedeneu',['Plante'],null,null,'rare'],
    [115,'Kangourex',['Normal'],null,null,'epique'],
    [116,'Hypotrempe',['Eau'],117,9,'commun'],
    [117,'Hypocéan',['Eau'],null,null,'rare'],
    [118,'Poissirène',['Eau'],119,8,'commun'],
    [119,'Poissoroy',['Eau'],null,null,'rare'],
    [120,'Stari',['Eau'],121,9,'commun'],
    [121,'Staross',['Eau','Psy'],null,null,'epique'],
    [122,'M. Mime',['Psy','Fée'],null,null,'rare'],
    [123,'Insécateur',['Insecte','Vol'],null,null,'epique'],
    [124,'Lippoutou',['Glace','Psy'],null,null,'rare'],
    [125,'Élektek',['Électrik'],null,null,'epique'],
    [126,'Magmar',['Feu'],null,null,'epique'],
    [127,'Scarabrute',['Insecte'],null,null,'epique'],
    [128,'Tauros',['Normal'],null,null,'epique'],
    [129,'Magicarpe',['Eau'],130,8,'commun'],
    [130,'Léviator',['Eau','Vol'],null,null,'epique'],
    [131,'Lokhlass',['Eau','Glace'],null,null,'epique'],
    [132,'Métamorph',['Normal'],null,null,'rare'],
    [133,'Évoli',['Normal'],135,9,'rare'],
    [134,'Aquali',['Eau'],null,null,'epique'],
    [135,'Voltali',['Électrik'],null,null,'epique'],
    [136,'Pyroli',['Feu'],null,null,'epique'],
    [137,'Porygon',['Normal'],null,null,'rare'],
    [138,'Amonita',['Roche','Eau'],139,10,'rare'],
    [139,'Amonistar',['Roche','Eau'],null,null,'epique'],
    [140,'Kabuto',['Roche','Eau'],141,10,'rare'],
    [141,'Kabutops',['Roche','Eau'],null,null,'epique'],
    [142,'Ptéra',['Roche','Vol'],null,null,'epique'],
    [143,'Ronflex',['Normal'],null,null,'epique'],
    [144,'Artikodin',['Glace','Vol'],null,null,'legendaire'],
    [145,'Électhor',['Électrik','Vol'],null,null,'legendaire'],
    [146,'Sulfura',['Feu','Vol'],null,null,'legendaire'],
    [147,'Minidraco',['Dragon'],148,8,'rare'],
    [148,'Draco',['Dragon'],149,14,'epique'],
    [149,'Dracolosse',['Dragon','Vol'],null,null,'epique'],
    [150,'Mewtwo',['Psy'],null,null,'legendaire'],
    [151,'Mew',['Psy'],null,null,'legendaire']
  ];

  const RARITY_META = {
    starter:    { label: 'Starter',    catchRate: 0.55, cls: 'rarity-starter' },
    commun:     { label: 'Commun',     catchRate: 0.62, cls: 'rarity-rare' },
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
    TYPE_META,
    TYPE_STRONG,
    TYPE_WEAK,
    getTypeEffectiveness
  };
})(window);
