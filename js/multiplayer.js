'use strict';

/* ============================================================
   polyGONE — Customizable Character (Articulated 3P Rig),
   Multiplayer Sessions & Proximity 3D Voice Chat (45m Range)
   ============================================================ */
(function () {
  const KC = (window.KC = window.KC || {});

  /* ---------------- Character Customization Options ---------------- */
  KC.CHAR_OPTIONS = {
    skins: [
      { name: 'WARM TAN', hex: 0xd6a17a, css: '#d6a17a' },
      { name: 'BRONZE', hex: 0x9a6644, css: '#9a6644' },
      { name: 'DEEP ESPRESSO', hex: 0x5c3a28, css: '#5c3a28' },
      { name: 'LIGHT IVORY', hex: 0xe8c39e, css: '#e8c39e' },
      { name: 'GOLDEN UMBER', hex: 0x8d5a3b, css: '#8d5a3b' },
      { name: 'PEACH SAND', hex: 0xc98d6b, css: '#c98d6b' }
    ],
    hairStyles: [
      { id: 'fade', label: 'LOW FADE' },
      { id: 'cap', label: 'SNAPBACK' },
      { id: 'beanie', label: 'STREET BEANIE' },
      { id: 'hood', label: 'HOOD UP' },
      { id: 'cowboy', label: 'MIDWEST HAT' },
      { id: 'afro', label: 'CROWN CURLS' },
      { id: 'visor', label: 'NEON VISOR' },
      { id: 'mohawk', label: 'MOHAWK' },
      { id: 'long', label: 'LONG HAIR' },
      { id: 'none', label: 'SHAVED / BALD' }
    ],
    hairColors: [
      { name: 'JET BLACK', hex: 0x161312, css: '#161312' },
      { name: 'DARK BROWN', hex: 0x3b261a, css: '#3b261a' },
      { name: 'CHESTNUT', hex: 0x6b442a, css: '#6b442a' },
      { name: 'BLONDE GOLD', hex: 0xd4a953, css: '#d4a953' },
      { name: 'RED', hex: 0xc8232c, css: '#c8232c' },
      { name: 'TEAL DYE', hex: 0x2fb899, css: '#2fb899' },
      { name: 'SILVER ASH', hex: 0xaab2bd, css: '#aab2bd' }
    ],
    outfits: [
      { id: 'jacket', label: 'BOMBER JACKET' },
      { id: 'hoodie', label: 'STREET HOODIE' },
      { id: 'kc_jersey', label: '#15 JERSEY' },
      { id: 'tactical', label: 'TACTICAL VEST' },
      { id: 'suit', label: 'EXEC SUIT' },
      { id: 'field_jacket', label: 'FIELD JACKET' },
      { id: 'utility_vest', label: 'UTILITY VEST' },
      { id: 'street_tee', label: 'BLOCKY TEE' }
    ],
    shirtColors: [
      { name: 'CRIMSON', hex: 0xb82028, css: '#b82028' },
      { name: 'MIDNIGHT NAVY', hex: 0x243b5a, css: '#243b5a' },
      { name: 'POLYGONE GOLD', hex: 0xd99126, css: '#d99126' },
      { name: 'EMERALD TURF', hex: 0x275946, css: '#275946' },
      { name: 'CARBON BLACK', hex: 0x1f2128, css: '#1f2128' },
      { name: 'ROYAL PURPLE', hex: 0x4e3269, css: '#4e3269' },
      { name: 'CREAM WHITE', hex: 0xdcd3c2, css: '#dcd3c2' },
      { name: 'NEON PINK', hex: 0xd13b6f, css: '#d13b6f' }
    ],
    accentColors: [
      { name: 'AMBER GOLD', hex: 0xffb13b, css: '#ffb13b' },
      { name: 'ELECTRIC TEAL', hex: 0x57e6c2, css: '#57e6c2' },
      { name: 'PURE WHITE', hex: 0xf2e8d5, css: '#f2e8d5' },
      { name: 'CRIMSON RED', hex: 0xff3b3b, css: '#ff3b3b' },
      { name: 'ROYAL BLUE', hex: 0x65b8ff, css: '#65b8ff' },
      { name: 'STEALTH GRAY', hex: 0x444854, css: '#444854' }
    ],
    pantsColors: [
      { name: 'DARK DENIM', hex: 0x212938, css: '#212938' },
      { name: 'CARGO BLACK', hex: 0x18191f, css: '#18191f' },
      { name: 'KHAKI TAN', hex: 0x736049, css: '#736049' },
      { name: 'SLATE GRAY', hex: 0x383b44, css: '#383b44' },
      { name: 'OLIVE DRAB', hex: 0x333d2e, css: '#333d2e' },
      { name: 'TRACK WHITE', hex: 0xc8c3ba, css: '#c8c3ba' }
    ],
    militaryPatterns: [
      { id: 'woodland', label: 'WOODLAND', colors: ['#3c4d34', '#273421', '#545d3c', '#1e241b'], armor: 0x2c3627 },
      { id: 'desert', label: 'DESERT', colors: ['#a28b64', '#77684c', '#c4ae80', '#655a47'], armor: 0x75684f },
      { id: 'urban', label: 'URBAN', colors: ['#606a70', '#394148', '#858e8e', '#252e35'], armor: 0x3e484d }
    ],
    accessories: [
      { id: 'shades', label: 'DARK SHADES' },
      { id: 'chain', label: 'GOLD CHAIN' },
      { id: 'backpack', label: 'LOOT PACK' },
      { id: 'bandana', label: 'FACE BANDANA' },
      { id: 'nvg_goggles', label: 'QUAD NVG MOUNT' },
      { id: 'tac_headset', label: 'COMMS HEADSET' },
      { id: 'gas_mask', label: 'CBRN GAS MASK' },
      { id: 'ammo_rig', label: 'CHEST MAG RIG' },
      { id: 'ghillie_hood', label: 'RECON HOOD' },
      { id: 'none', label: 'NONE' }
    ]
  };

  const DEFAULT_CHAR = {
    callsign: 'Rookie',
    skinIdx: 0,
    hairStyle: 'cap',
    hairColorIdx: 4,
    outfit: 'jacket',
    shirtColorIdx: 0,
    accentColorIdx: 0,
    pantsColorIdx: 0,
    accessory: 'shades',
    militaryPattern: 'woodland',
    weaponLoadouts: {}
  };

  KC.WEAPON_FINISHES = [
    { id: 'default', label: 'FACTORY', color: null },
    { id: 'black', label: 'CARBON', color: 0x252b2b },
    { id: 'tan', label: 'DESERT TAN', color: 0xa38b64 },
    { id: 'olive', label: 'FIELD OLIVE', color: 0x566348 },
    { id: 'steel', label: 'STEEL', color: 0x929da2 },
    { id: 'multicam', label: 'MULTICAM FDE', color: 0x8c7f5a },
    { id: 'arctic', label: 'ARCTIC WHITE', color: 0xd6dce2 },
    { id: 'crimson', label: 'CRIMSON OPS', color: 0x8e242a },
    { id: 'gold', label: 'GOLD PLATED', color: 0xd4a63a }
  ];
  KC.WEAPON_OPTICS = [
    { id: 'default', label: 'DEFAULT OPTIC' },
    { id: 'iron', label: 'REFLEX OPEN (1.0x)' },
    { id: 'holo', label: 'EOTECH HOLO (1.1x)' },
    { id: 'reddot', label: 'AIMPOINT RED DOT (1.45x)' },
    { id: 'acog', label: 'ACOG 2.5x PRISM' },
    { id: 'thermal_scope', label: 'FLIR THERMAL (3.0x)' },
    { id: 'mag', label: 'MARKSMAN 4-8x LENS' }
  ];
  KC.WEAPON_ATTACHMENTS = ['scope', 'grip', 'silencer', 'extmag', 'heavy_barrel', 'muzzle_brake', 'laser', 'angled_grip', 'fmj'];
  KC.getWeaponCustomization = function (cfg, mode, index) {
    const validSlot = (mode === 'gtb' && Number.isInteger(index) && index >= 0 && index < 5)
      || (mode === 'bf' && Number.isInteger(index) && index >= 0 && index < 9);
    const raw = validSlot && cfg && cfg.weaponLoadouts && cfg.weaponLoadouts[mode] && cfg.weaponLoadouts[mode][index];
    const finish = raw && KC.WEAPON_FINISHES.some(item => item.id === raw.finish) ? raw.finish : 'default';
    const optic = (mode === 'bf' && index === 4)
      ? 'default'
      : (raw && KC.WEAPON_OPTICS.some(item => item.id === raw.optic) ? raw.optic : 'default');
    const attachments = raw && Array.isArray(raw.attachments)
      ? KC.WEAPON_ATTACHMENTS.filter(item => raw.attachments.includes(item))
      : null;
    return { finish, optic, attachments: mode === 'bf' && index === 4 ? [] : attachments };
  };

  KC.loadCharConfig = function () {
    try {
      /* multiplayer.js parses before game.js runs the save migration, so fall
         back to the pre-rebrand key or the first boot of the rebrand would
         overwrite the saved character with defaults. */
      const raw = localStorage.getItem('polygone_char') || localStorage.getItem('heartland26_char');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const weaponLoadouts = parsed.weaponLoadouts;
          return {
            ...DEFAULT_CHAR, ...parsed,
            weaponLoadouts: weaponLoadouts && typeof weaponLoadouts === 'object' && !Array.isArray(weaponLoadouts) ? weaponLoadouts : {}
          };
        }
        console.warn('Invalid saved character configuration; using defaults.');
      }
    } catch (e) { console.warn('Unable to load character configuration:', e); }
    return { ...DEFAULT_CHAR, weaponLoadouts: {} };
  };

  KC.saveCharConfig = function (cfg) {
    try {
      localStorage.setItem('polygone_char', JSON.stringify(cfg));
    } catch (e) { console.warn('Unable to save character configuration:', e); }
  };

  KC.charConfig = KC.loadCharConfig();

  /* Build an articulated R15-style low-poly Roblox x GTA 3D character rig
     with upper/lower limbs (elbows & knees), spine twist, pelvis motion,
     distinct Pistol/Rifle 3P models and 3P muzzle flash. */
  KC.buildCustomPersonMesh = function (cfg = KC.charConfig, opts = {}) {
    const O = KC.CHAR_OPTIONS;
    const skinHex = (O.skins[cfg.skinIdx] || O.skins[0]).hex;
    const hairHex = (O.hairColors[cfg.hairColorIdx] || O.hairColors[0]).hex;
    const shirtHex = (O.shirtColors[cfg.shirtColorIdx] || O.shirtColors[0]).hex;
    const accentHex = (O.accentColors[cfg.accentColorIdx] || O.accentColors[0]).hex;
    const pantsHex = (O.pantsColors[cfg.pantsColorIdx] || O.pantsColors[0]).hex;

    const group = new THREE.Group();

    /* Lower body / pelvis root so legs can steer into strafe direction independently */
    const lowerBody = new THREE.Group();
    lowerBody.position.y = 0.75;
    group.add(lowerBody);

    /* Upper body / spine root attached above pelvis */
    const upperBody = new THREE.Group();
    upperBody.position.y = 0.78;
    group.add(upperBody);

    /* Chest group inside upperBody for breathing, counter-twist, and recoil */
    const chestGroup = new THREE.Group();
    upperBody.add(chestGroup);

    const isMilitary = !!opts.military;
    const pattern = O.militaryPatterns.find(item => item.id === cfg.militaryPattern) || O.militaryPatterns[0];
    if (!KC._playerCamoTextures) KC._playerCamoTextures = {};
    const camoTex = (isMilitary && KC.makeCamoTexture)
      ? (KC._playerCamoTextures[pattern.id] || (KC._playerCamoTextures[pattern.id] = KC.makeCamoTexture(pattern.colors)))
      : null;

    const skinMat = new THREE.MeshStandardMaterial({ color: skinHex, roughness: 0.85, flatShading: true });
    const shirtMat = new THREE.MeshStandardMaterial({ color: isMilitary ? 0xffffff : shirtHex, map: camoTex, roughness: 0.86, flatShading: true });
    const accentMat = new THREE.MeshStandardMaterial({ color: isMilitary ? pattern.armor : accentHex, roughness: 0.62, metalness: 0.22, flatShading: true });
    const pantsMat = new THREE.MeshStandardMaterial({ color: isMilitary ? 0xd8d8d8 : pantsHex, map: camoTex, roughness: 0.9, flatShading: true });
    const hairMat = new THREE.MeshStandardMaterial({ color: hairHex, roughness: 0.85, flatShading: true });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x16181f, roughness: 0.65, metalness: 0.28, flatShading: true });
    const armorMat = new THREE.MeshStandardMaterial({ color: isMilitary ? pattern.armor : 0x1d2028, roughness: 0.78, metalness: 0.18, flatShading: true });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x5c6470, roughness: 0.38, metalness: 0.62, flatShading: true });
    const goldChainMat = new THREE.MeshStandardMaterial({ color: 0xffc44d, roughness: 0.28, metalness: 0.85 });

    /* Anatomical PS1 Tapered Torso (broad chest tapering to waist) */
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.23, 0.56, 6), shirtMat);
    torso.scale.set(1.08, 1.0, 0.66);
    torso.position.y = 0.42;
    torso.castShadow = true;
    chestGroup.add(torso);
    const abdomen = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.21, 0.20, 6), shirtMat);
    abdomen.scale.set(1.06, 1.0, 0.68);
    abdomen.position.y = 0.08;
    chestGroup.add(abdomen);
    /* Collar / Neck (tactical balaclava gaiter in military mode!) */
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.10, 0.13, 6), isMilitary ? darkMat : skinMat);
    neck.position.y = 0.72;
    chestGroup.add(neck);
    /* Belt & tactical battle-belt pouches */
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.232, 0.232, 0.07, 6), darkMat);
    belt.scale.set(1.09, 1.0, 0.72);
    belt.position.y = 0.02;
    chestGroup.add(belt);

    /* Outfit / Ballistic Armor details */
    if (isMilitary || cfg.outfit === 'tactical') {
      /* Modular Ballistic Plate Carrier (Front/Back SAPI Plates + Collar + Mag Pouches + Radio Pack) */
      const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.325, 0.265, 0.48, 6), armorMat);
      vest.scale.set(1.08, 1, 0.78);
      vest.position.set(0, 0.40, 0);
      vest.castShadow = true;
      chestGroup.add(vest);
      const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.06), armorMat);
      frontPlate.position.set(0, 0.43, -0.195);
      const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.36, 0.07), armorMat);
      backPlate.position.set(0, 0.43, 0.195);
      const gorget = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.23, 0.10, 6), armorMat);
      gorget.scale.set(1.08, 1, 0.78);
      gorget.position.set(0, 0.66, 0);
      chestGroup.add(frontPlate, backPlate, gorget);
      for (const px of [-0.115, 0, 0.115]) {
        const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.145, 0.068), darkMat);
        pouch.position.set(px, 0.26, -0.228);
        chestGroup.add(pouch);
      }
      /* Tactical Assault Pack + Comms Radio Whip Antenna */
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.36, 0.14), armorMat);
      pack.position.set(0, 0.42, 0.26);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.013, 0.56, 4), darkMat);
      ant.position.set(0.11, 0.80, 0.25);
      chestGroup.add(pack, ant);
      /* Hip holster & dump pouch */
      const holster = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, 0.11), darkMat);
      holster.position.set(0.24, 0.02, -0.02);
      chestGroup.add(holster);
    } else if (cfg.outfit === 'jacket') {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 0.14, 6), accentMat);
      collar.scale.set(1.1, 1, 0.72);
      collar.position.set(0, 0.65, 0.01);
      chestGroup.add(collar);
      const zip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.64, 0.04), accentMat);
      zip.position.set(0, 0.36, -0.185);
      chestGroup.add(zip);
    } else if (cfg.outfit === 'hoodie') {
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.20, 0.04), accentMat);
      pocket.position.set(0, 0.2, -0.175);
      chestGroup.add(pocket);
      const hoodBack = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.16, 6), accentMat);
      hoodBack.position.set(0, 0.69, 0.12);
      chestGroup.add(hoodBack);
    } else if (cfg.outfit === 'kc_jersey') {
      const stripe1 = new THREE.Mesh(new THREE.CylinderGeometry(0.295, 0.275, 0.10, 6), accentMat);
      stripe1.scale.set(1.1, 1, 0.68);
      stripe1.position.set(0, 0.52, 0);
      const numBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.04), accentMat);
      numBox.position.set(0, 0.38, -0.185);
      chestGroup.add(stripe1, numBox);
    } else if (cfg.outfit === 'suit') {
      const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.52, 0.04), new THREE.MeshStandardMaterial({ color: 0xf0eadc, roughness: 0.75, flatShading: true }));
      lapel.position.set(0, 0.42, -0.18);
      const tie = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.42, 0.045), accentMat);
      tie.position.set(0, 0.40, -0.19);
      chestGroup.add(lapel, tie);
    } else if (cfg.outfit === 'field_jacket' || cfg.outfit === 'utility_vest') {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.46, 0.07), cfg.outfit === 'field_jacket' ? shirtMat : armorMat);
      panel.position.set(0, 0.39, -0.17);
      chestGroup.add(panel);
      for (const x of [-0.12, 0.12]) {
        const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.045), accentMat);
        pocket.position.set(x, 0.28, -0.22);
        chestGroup.add(pocket);
      }
    }

    /* Sculpted Hips (relative to lowerBody at y=0.75) */
    const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.20, 6), pantsMat);
    hips.scale.set(1.08, 1, 0.72);
    hips.position.y = 0;
    hips.castShadow = true;
    lowerBody.add(hips);

    /* Head pivot (relative to chestGroup) — Chiseled PS1 Low-Poly Head */
    const headPivot = new THREE.Group();
    headPivot.position.y = 0.76;
    chestGroup.add(headPivot);

    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.162, 0.142, 0.21, 7), skinMat);
    head.scale.set(0.96, 1, 1.06);
    head.position.y = 0.20;
    head.castShadow = true;
    headPivot.add(head);
    const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.10, 0.115, 7), isMilitary ? darkMat : skinMat);
    jaw.scale.set(0.96, 1, 1.05);
    jaw.position.set(0, 0.065, -0.01);
    headPivot.add(jaw);
    if (!isMilitary) {
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.068, 4), skinMat);
      nose.rotation.x = -Math.PI * 0.42;
      nose.position.set(0, 0.165, -0.175);
      headPivot.add(nose);
    }

    /* Recessed Eyes & Brow (ballistic visor covers eyes in military mode!) */
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111115 });
    for (const ox of [-0.058, 0.058]) {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.030, 0.02), eyeMat);
      eye.position.set(ox, 0.205, -0.155);
      headPivot.add(eye);
    }

    /* Hair / Hat / Ballistic FAST Helmet */
    if (isMilitary) {
      const helmMat = new THREE.MeshStandardMaterial({ color: pattern.armor, roughness: 0.72, metalness: 0.18, flatShading: true });
      const visorMat = new THREE.MeshStandardMaterial({ color: 0x101820, roughness: 0.18, metalness: 0.85, flatShading: true });
      /* Sculpted Rounded FAST/MICH Ballistic Helmet Dome */
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.195, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.60), helmMat);
      dome.scale.set(1.0, 0.96, 1.12);
      dome.position.set(0, 0.23, 0.01);
      dome.castShadow = true;
      headPivot.add(dome);
      /* Side ARC Rails + Tactical Headset Earcups */
      for (const sx of [-0.18, 0.18]) {
        const ear = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.095), darkMat);
        ear.position.set(sx, 0.18, 0.01);
        headPivot.add(ear);
      }
      /* Front NVG Shroud + Dual-Tube Night Vision Goggles (flipped up on brow) */
      const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.045), darkMat);
      shroud.position.set(0, 0.30, -0.195);
      headPivot.add(shroud);
      for (const nx of [-0.048, 0.048]) {
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.095, 6), darkMat);
        tube.rotation.x = Math.PI / 2 - 0.35;
        tube.position.set(nx, 0.33, -0.23);
        headPivot.add(tube);
      }
      /* Wrap-Around Dark Ballistic Goggles */
      const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.075, 0.055), visorMat);
      goggles.position.set(0, 0.205, -0.162);
      headPivot.add(goggles);
    } else if (cfg.hairStyle === 'fade') {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.175, 0.11, 7), hairMat);
      top.scale.set(0.98, 1, 1.08);
      top.position.set(0, 0.34, 0.01);
      headPivot.add(top);
    } else if (cfg.hairStyle === 'cap') {
      const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.178, 0.12, 7), hairMat);
      dome.scale.set(0.98, 1, 1.08);
      dome.position.set(0, 0.33, 0.01);
      const brim = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.028, 0.17), accentMat);
      brim.position.set(0, 0.28, -0.21);
      headPivot.add(dome, brim);
    } else if (cfg.hairStyle === 'beanie') {
      const beanie = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.185, 0.18, 7), hairMat);
      beanie.scale.set(0.98, 1, 1.08);
      beanie.position.set(0, 0.35, 0.01);
      const fold = new THREE.Mesh(new THREE.CylinderGeometry(0.188, 0.188, 0.06, 7), accentMat);
      fold.scale.set(0.98, 1, 1.08);
      fold.position.set(0, 0.28, 0.01);
      headPivot.add(beanie, fold);
    } else if (cfg.hairStyle === 'hood') {
      const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.22, 0.38, 7), hairMat);
      hood.position.set(0, 0.21, 0.03);
      headPivot.add(hood);
    } else if (cfg.hairStyle === 'cowboy') {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.03, 8), hairMat);
      brim.position.set(0, 0.30, 0);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 0.16, 7), hairMat);
      crown.position.set(0, 0.39, 0);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.182, 0.182, 0.04, 7), accentMat);
      band.position.set(0, 0.33, 0);
      headPivot.add(brim, crown, band);
    } else if (cfg.hairStyle === 'afro') {
      const fro = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), hairMat);
      fro.position.set(0, 0.35, 0.02);
      headPivot.add(fro);
    } else if (cfg.hairStyle === 'visor') {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.07, 7), darkMat);
      band.position.set(0, 0.29, 0);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.04, 0.16), accentMat);
      visor.position.set(0, 0.28, -0.20);
      headPivot.add(band, visor);
    } else if (cfg.hairStyle === 'mohawk') {
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.18, 0.29), hairMat);
      crest.position.set(0, 0.40, 0.01);
      headPivot.add(crest);
    } else if (cfg.hairStyle === 'long') {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.12, 7), hairMat);
      top.position.set(0, 0.34, 0);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.10), hairMat);
      back.position.set(0, 0.16, 0.13);
      headPivot.add(top, back);
    }

    /* Accessories */
    if (cfg.accessory === 'shades') {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.075, 0.05), darkMat);
      frame.position.set(0, 0.205, -0.155);
      headPivot.add(frame);
    } else if (cfg.accessory === 'chain') {
      const chain = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.018, 4, 8), goldChainMat);
      chain.rotation.x = Math.PI * 0.45;
      chain.position.set(0, 0.62, -0.05);
      chestGroup.add(chain);
    } else if (cfg.accessory === 'backpack') {
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.46, 0.20), darkMat);
      pack.position.set(0, 0.38, 0.23);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.22), accentMat);
      trim.position.set(0, 0.45, 0.23);
      chestGroup.add(pack, trim);
    } else if (cfg.accessory === 'bandana') {
      const mask = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.135, 0.13, 7), accentMat);
      mask.position.set(0, 0.10, -0.01);
      headPivot.add(mask);
    } else if (cfg.accessory === 'nvg_goggles') {
      const mount = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.06), darkMat);
      mount.position.set(0, 0.28, -0.19);
      const nvgLensMat = new THREE.MeshBasicMaterial({ color: 0x38ff8c, toneMapped: false });
      headPivot.add(mount);
      for (const nx of [-0.082, -0.032, 0.032, 0.082]) {
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.022, 0.095, 6), darkMat);
        tube.rotation.x = Math.PI / 2 - 0.12;
        tube.position.set(nx, 0.235, -0.225);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.016, 6), nvgLensMat);
        lens.rotation.y = Math.PI;
        lens.position.set(nx, 0.230, -0.274);
        headPivot.add(tube, lens);
      }
    } else if (cfg.accessory === 'tac_headset') {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.014, 4, 10, Math.PI), darkMat);
      band.position.set(0, 0.22, 0.0);
      headPivot.add(band);
      for (const sx of [-0.185, 0.185]) {
        const cup = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.11, 0.09), darkMat);
        cup.position.set(sx, 0.185, 0.01);
        headPivot.add(cup);
      }
      const boom = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.015, 0.15), steelMat);
      boom.position.set(-0.15, 0.11, -0.09);
      boom.rotation.y = -0.35;
      headPivot.add(boom);
    } else if (cfg.accessory === 'gas_mask') {
      const maskVisorMat = new THREE.MeshStandardMaterial({ color: 0x101820, roughness: 0.18, metalness: 0.85, flatShading: true });
      const snout = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.13, 0.11), darkMat);
      snout.position.set(0, 0.11, -0.155);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.085, 0.06), maskVisorMat);
      visor.position.set(0, 0.205, -0.16);
      headPivot.add(snout, visor);
      for (const cx of [-0.09, 0.09]) {
        const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.06, 6), armorMat);
        canister.rotation.x = Math.PI / 2;
        canister.position.set(cx, 0.095, -0.20);
        headPivot.add(canister);
      }
    } else if (cfg.accessory === 'ammo_rig') {
      const placard = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.34), armorMat);
      placard.position.set(0, 0.34, -0.02);
      chestGroup.add(placard);
      for (const px of [-0.12, 0, 0.12]) {
        const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.15, 0.06), darkMat);
        pouch.position.set(px, 0.31, -0.19);
        chestGroup.add(pouch);
      }
      const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.34, 4), darkMat);
      whip.position.set(-0.20, 0.64, 0.14);
      chestGroup.add(whip);
    } else if (cfg.accessory === 'ghillie_hood') {
      const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.23, 0.34, 7), armorMat);
      hood.position.set(0, 0.23, 0.03);
      const mantle = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.38), armorMat);
      mantle.position.set(0, 0.61, 0.03);
      headPivot.add(hood);
      chestGroup.add(mantle);
    }

    /* Two-Segment Tapered PS1 Articulated Arms */
    function makeArticulatedArm(x, y) {
      const shoulder = new THREE.Group();
      shoulder.position.set(x, y, 0);
      const deltoid = new THREE.Mesh(new THREE.DodecahedronGeometry(0.095, 0), shirtMat);
      shoulder.add(deltoid);
      const upperLen = 0.32;
      const lowerLen = 0.31;
      const upperMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.068, upperLen, 6), shirtMat);
      upperMesh.position.y = -upperLen / 2;
      upperMesh.castShadow = true;
      shoulder.add(upperMesh);
      if (isMilitary) {
        const pauldron = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.17), armorMat);
        pauldron.position.set(x > 0 ? 0.03 : -0.03, -0.05, 0);
        shoulder.add(pauldron);
      }

      const elbow = new THREE.Group();
      elbow.position.set(0, -upperLen + 0.02, 0);
      const lowerMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.054, lowerLen, 6), shirtMat);
      lowerMesh.position.y = -lowerLen / 2;
      lowerMesh.castShadow = true;
      elbow.add(lowerMesh);

      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.058, 0.05, 6), accentMat);
      cuff.position.y = -lowerLen + 0.09;
      elbow.add(cuff);

      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.11, 0.085), isMilitary ? darkMat : skinMat);
      hand.position.y = -lowerLen + 0.01;
      hand.castShadow = true;
      elbow.add(hand);

      shoulder.add(elbow);
      chestGroup.add(shoulder);
      return { shoulder, elbow, hand };
    }

    /* Two-Segment Tapered PS1 Articulated Legs + Combat Boots */
    function makeArticulatedLeg(x, y) {
      const hip = new THREE.Group();
      hip.position.set(x, y, 0);
      const thighLen = 0.36;
      const shinLen = 0.35;
      const thighMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.088, thighLen, 6), pantsMat);
      thighMesh.position.y = -thighLen / 2;
      thighMesh.castShadow = true;
      hip.add(thighMesh);

      const knee = new THREE.Group();
      knee.position.set(0, -thighLen + 0.02, 0);
      const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.06), darkMat);
      kneePad.position.set(0, -0.02, -0.075);
      knee.add(kneePad);
      const shinMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.068, shinLen, 6), pantsMat);
      shinMesh.position.y = -shinLen / 2;
      shinMesh.castShadow = true;
      knee.add(shinMesh);

      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.11, 0.26), accentMat);
      shoe.position.set(0, -shinLen + 0.04, -0.04);
      shoe.castShadow = true;
      knee.add(shoe);

      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.158, 0.035, 0.275), darkMat);
      sole.position.set(0, -shinLen - 0.01, -0.04);
      knee.add(sole);

      hip.add(knee);
      lowerBody.add(hip);
      return { hip, knee, shoe };
    }

    const leftArmObj = makeArticulatedArm(-0.38, 0.65);
    const rightArmObj = makeArticulatedArm(0.38, 0.65);
    const leftLegObj = makeArticulatedLeg(-0.15, -0.02);
    const rightLegObj = makeArticulatedLeg(0.15, -0.02);

    /* 3rd-person Shoulder/Chest-Anchored Weapon System (ALL 4 Weapons: Pistol, Carbine/M4, Shotgun, Sniper!)
       Mounted to chestGroup (NOT a swinging forearm) so weapons sit naturally in Low-Ready, Tactical Sprint,
       and Shouldered Combat Aim without pointing awkwardly skyward! */
    const weaponAnchor = new THREE.Group();
    weaponAnchor.position.set(0.10, 0.36, -0.28);
    weaponAnchor.scale.setScalar(1.25);
    chestGroup.add(weaponAnchor);
    const gunGroup = weaponAnchor;

    /* 1. 9mm Tactical Pistol (horizontal along -Z) */
    const pistolMesh = new THREE.Group();
    const pSlide = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.065, 0.25), steelMat);
    pSlide.position.set(0, 0.03, -0.11);
    const pGrip = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.125, 0.07), darkMat);
    pGrip.position.set(0, -0.04, -0.02);
    pGrip.rotation.x = 0.22;
    pistolMesh.add(pSlide, pGrip);
    weaponAnchor.add(pistolMesh);

    /* 2. M4A1 / Carbine Assault Rifle (horizontal along -Z, stock to +Z) */
    const rifleMesh = new THREE.Group();
    const rBody = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.095, 0.38), darkMat);
    rBody.position.set(0, 0.01, -0.12);
    const rRail = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.068, 0.28), darkMat);
    rRail.position.set(0, 0.015, -0.40);
    const rBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.24, 6), steelMat);
    rBarrel.rotation.x = Math.PI / 2;
    rBarrel.position.set(0, 0.02, -0.62);
    const rOptic = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.048, 0.11), darkMat);
    rOptic.position.set(0, 0.08, -0.10);
    const rMag = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.16, 0.065), steelMat);
    rMag.position.set(0, -0.095, -0.18);
    rMag.rotation.x = 0.2;
    const rGrip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 0.055), darkMat);
    rGrip.position.set(0, -0.075, 0.0);
    rGrip.rotation.x = 0.24;
    const rStock = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.10, 0.24), darkMat);
    rStock.position.set(0, -0.005, 0.18);
    rifleMesh.add(rBody, rRail, rBarrel, rOptic, rMag, rGrip, rStock);
    rifleMesh.visible = false;
    weaponAnchor.add(rifleMesh);

    /* 3. M870 Tactical Pump Shotgun */
    const shotgunMesh = new THREE.Group();
    const sRec = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.088, 0.34), darkMat);
    sRec.position.set(0, 0.01, -0.10);
    const sBar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.56, 6), steelMat);
    sBar.rotation.x = Math.PI / 2;
    sBar.position.set(0, 0.032, -0.50);
    const sTube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.44, 6), darkMat);
    sTube.rotation.x = Math.PI / 2;
    sTube.position.set(0, -0.004, -0.44);
    const sPump = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.068, 0.20), armorMat);
    sPump.position.set(0, -0.008, -0.42);
    const sStock = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.105, 0.28), darkMat);
    sStock.position.set(0, -0.02, 0.18);
    sStock.rotation.x = -0.08;
    shotgunMesh.add(sRec, sBar, sTube, sPump, sStock);
    shotgunMesh.visible = false;
    weaponAnchor.add(shotgunMesh);

    /* 4. M24 Tactical Sniper Rifle */
    const sniperMesh = new THREE.Group();
    const snRec = new THREE.Mesh(new THREE.BoxGeometry(0.060, 0.085, 0.44), armorMat);
    snRec.position.set(0, 0.005, -0.14);
    const snBar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.62, 6), steelMat);
    snBar.rotation.x = Math.PI / 2;
    snBar.position.set(0, 0.025, -0.62);
    const snScope = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.024, 0.28, 7), darkMat);
    snScope.rotation.x = Math.PI / 2;
    snScope.position.set(0, 0.088, -0.14);
    const snStock = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.115, 0.28), armorMat);
    snStock.position.set(0, -0.015, 0.19);
    sniperMesh.add(snRec, snBar, snScope, snStock);
    sniperMesh.visible = false;
    weaponAnchor.add(sniperMesh);

    const akMesh = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x68462e, roughness: 0.88, flatShading: true });
    const addWeaponBox = (parent, size, material, position) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
      mesh.position.set(...position);
      parent.add(mesh);
      return mesh;
    };
    addWeaponBox(pistolMesh, [0.018, 0.025, 0.025], darkMat, [0, 0.075, -0.21]);
    addWeaponBox(pistolMesh, [0.025, 0.02, 0.025], darkMat, [0, 0.075, -0.02]);
    addWeaponBox(pistolMesh, [0.04, 0.02, 0.075], darkMat, [0, -0.045, -0.10]);
    const pistolMagazine = addWeaponBox(pistolMesh, [0.038, 0.025, 0.055], steelMat, [0, -0.11, -0.01]);
    for (let i = 0; i < 3; i++) {
      addWeaponBox(pistolMesh, [0.004, 0.04, 0.008], darkMat, [0.026, 0.03, -0.025 - i * 0.018]);
    }
    addWeaponBox(rifleMesh, [0.03, 0.045, 0.03], steelMat, [0, 0.075, -0.48]);
    addWeaponBox(rifleMesh, [0.066, 0.025, 0.035], armorMat, [0, -0.01, 0.30]);
    for (let i = 0; i < 4; i++) {
      addWeaponBox(rifleMesh, [0.07, 0.012, 0.018], steelMat, [0, 0.055, -0.30 - i * 0.045]);
    }
    const sniperMagazine = addWeaponBox(sniperMesh, [0.045, 0.10, 0.075], darkMat, [0, -0.075, -0.18]);
    addWeaponBox(sniperMesh, [0.04, 0.11, 0.055], darkMat, [0, -0.075, 0.02]).rotation.x = 0.2;
    addWeaponBox(sniperMesh, [0.07, 0.018, 0.025], steelMat, [0.05, 0.035, -0.06]);
    addWeaponBox(akMesh, [0.064, 0.09, 0.32], darkMat, [0, 0.01, -0.10]);
    addWeaponBox(akMesh, [0.065, 0.075, 0.25], woodMat, [0, 0.01, -0.37]);
    addWeaponBox(akMesh, [0.052, 0.10, 0.25], woodMat, [0, -0.01, 0.18]);
    addWeaponBox(akMesh, [0.04, 0.10, 0.06], woodMat, [0, -0.08, 0.01]).rotation.x = 0.2;
    const akMag = addWeaponBox(akMesh, [0.045, 0.16, 0.10], steelMat, [0, -0.10, -0.17]);
    akMag.rotation.x = -0.25;
    addWeaponBox(akMag, [0.043, 0.08, 0.095], steelMat, [0, -0.09, 0.035]).rotation.x = -0.25;
    const akBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.32, 6), darkMat);
    akBarrel.rotation.x = Math.PI / 2;
    akBarrel.position.set(0, 0.025, -0.65);
    akMesh.add(akBarrel);
    addWeaponBox(akMesh, [0.025, 0.06, 0.025], darkMat, [0, 0.06, -0.70]);
    akMesh.visible = false;
    weaponAnchor.add(akMesh);

    const rpgMesh = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.67, 7), armorMat);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.035, -0.24);
    const rocket = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 7), armorMat);
    rocket.rotation.x = -Math.PI / 2;
    rocket.position.set(0, 0.035, -0.66);
    rpgMesh.add(tube, rocket);
    addWeaponBox(rpgMesh, [0.042, 0.11, 0.06], woodMat, [0, -0.055, 0.04]).rotation.x = 0.2;
    addWeaponBox(rpgMesh, [0.05, 0.07, 0.20], woodMat, [0, -0.01, -0.29]);
    addWeaponBox(rpgMesh, [0.025, 0.065, 0.035], darkMat, [0, 0.09, -0.40]);
    rpgMesh.visible = false;
    weaponAnchor.add(rpgMesh);

    /* 5. MP7A1 PDW / Micro-Uzi SMG */
    const smgMesh = new THREE.Group();
    addWeaponBox(smgMesh, [0.056, 0.082, 0.30], darkMat, [0, 0.015, -0.10]);
    const smgBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.013, 0.22, 6), steelMat);
    smgBarrel.rotation.x = Math.PI / 2;
    smgBarrel.position.set(0, 0.025, -0.34);
    smgMesh.add(smgBarrel);
    const smgMagazine = addWeaponBox(smgMesh, [0.036, 0.16, 0.048], steelMat, [0, -0.09, -0.04]);
    addWeaponBox(smgMesh, [0.046, 0.085, 0.16], armorMat, [0, 0.01, 0.10]);
    smgMesh.visible = false;
    weaponAnchor.add(smgMesh);

    /* 6. M249 SAW LMG */
    const lmgMesh = new THREE.Group();
    addWeaponBox(lmgMesh, [0.082, 0.105, 0.42], darkMat, [0, 0.01, -0.14]);
    addWeaponBox(lmgMesh, [0.072, 0.085, 0.28], armorMat, [0, 0.015, -0.44]);
    const lmgBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.36, 6), steelMat);
    lmgBarrel.rotation.x = Math.PI / 2;
    lmgBarrel.position.set(0, 0.028, -0.72);
    lmgMesh.add(lmgBarrel);
    const lmgBoxMat = new THREE.MeshStandardMaterial({ color: 0x3b4a32, roughness: 0.85, flatShading: true });
    const lmgMagazine = addWeaponBox(lmgMesh, [0.11, 0.135, 0.14], lmgBoxMat, [0, -0.09, -0.18]);
    addWeaponBox(lmgMesh, [0.064, 0.10, 0.24], darkMat, [0, -0.01, 0.18]);
    addWeaponBox(lmgMesh, [0.025, 0.025, 0.18], darkMat, [-0.045, -0.045, -0.48]);
    addWeaponBox(lmgMesh, [0.025, 0.025, 0.18], darkMat, [0.045, -0.045, -0.48]);
    lmgMesh.visible = false;
    weaponAnchor.add(lmgMesh);

    /* 7. MK14 EBR Marksman Rifle */
    const dmrMesh = new THREE.Group();
    addWeaponBox(dmrMesh, [0.062, 0.088, 0.44], armorMat, [0, 0.008, -0.14]);
    const dmrBar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.017, 0.48, 6), steelMat);
    dmrBar.rotation.x = Math.PI / 2;
    dmrBar.position.set(0, 0.026, -0.58);
    const dmrScope = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.022, 0.24, 7), darkMat);
    dmrScope.rotation.x = Math.PI / 2;
    dmrScope.position.set(0, 0.085, -0.14);
    dmrMesh.add(dmrBar, dmrScope);
    const dmrMagazine = addWeaponBox(dmrMesh, [0.044, 0.125, 0.075], darkMat, [0, -0.085, -0.17]);
    addWeaponBox(dmrMesh, [0.054, 0.10, 0.24], armorMat, [0, -0.01, 0.18]);
    dmrMesh.visible = false;
    weaponAnchor.add(dmrMesh);

    const weaponMeshes = isMilitary
      ? [pistolMesh, rifleMesh, akMesh, sniperMesh, rpgMesh, smgMesh, shotgunMesh, lmgMesh, dmrMesh]
      : [pistolMesh, rifleMesh, shotgunMesh, sniperMesh, smgMesh];
    const muzzlePositions = isMilitary
      ? [-0.25, -0.75, -0.81, -0.93, -0.76, -0.49, -0.78, -0.90, -0.86]
      : [-0.25, -0.75, -0.78, -0.93, -0.49];
    weaponMeshes.forEach((weapon, index) => {
      const customization = KC.getWeaponCustomization(cfg, isMilitary ? 'bf' : 'gtb', index);
      const finish = KC.WEAPON_FINISHES.find(item => item.id === customization.finish);
      if (finish && finish.color !== null) {
        weapon.traverse(object => {
          if (!object.isMesh || !object.material || !object.material.color) return;
          object.material = object.material.clone();
          object.material.color.setHex(finish.color);
        });
      }
      const attachments = customization.attachments === null ? (opts.defaultAttachments || []) : customization.attachments;
      const isRpgSlot = isMilitary && index === 4;
      if (isRpgSlot) return;
      if (attachments.includes('silencer')) {
        const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.19, 6), darkMat);
        suppressor.rotation.x = Math.PI / 2;
        suppressor.position.set(0, 0.025, muzzlePositions[index] - 0.08);
        weapon.add(suppressor);
      } else if (attachments.includes('muzzle_brake')) {
        const brake = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.044, 0.08), steelMat);
        brake.position.set(0, 0.025, muzzlePositions[index] - 0.03);
        weapon.add(brake);
      }
      if (attachments.includes('heavy_barrel')) {
        const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.22, 6), steelMat);
        sleeve.rotation.x = Math.PI / 2;
        sleeve.position.set(0, 0.025, muzzlePositions[index] + 0.09);
        weapon.add(sleeve);
      }
      if (attachments.includes('scope') && index !== 3 && !(isMilitary && index === 8)) {
        const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.15, 6), darkMat);
        scope.rotation.x = Math.PI / 2;
        scope.position.set(0, 0.12, -0.12);
        weapon.add(scope);
      }
      if (attachments.includes('grip')) {
        const foregrip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.05), darkMat);
        foregrip.position.set(0, -0.08, -0.39);
        weapon.add(foregrip);
      } else if (attachments.includes('angled_grip')) {
        const angled = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.05, 0.11), darkMat);
        angled.rotation.x = 0.45;
        angled.position.set(0, -0.055, -0.38);
        weapon.add(angled);
      }
      if (attachments.includes('laser')) {
        const laserBox = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.032, 0.08), darkMat);
        laserBox.position.set(0.045, 0.025, -0.34);
        weapon.add(laserBox);
      }
      if (attachments.includes('extmag')) {
        const extended = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.1, 0.06), darkMat);
        extended.position.set(0, -0.18, index === 0 ? -0.02 : -0.18);
        weapon.add(extended);
      }
    });

    /* 3rd-Person Muzzle Flash Sprite right at barrel tip */
    const flashTex = KC.makeGlowTexture ? KC.makeGlowTexture(0.35) : null;
    const muzzleFlash3P = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flashTex, color: 0xffc96e, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
    }));
    muzzleFlash3P.position.set(0, 0.02, -0.78);
    muzzleFlash3P.scale.set(0.55, 0.55, 1);
    muzzleFlash3P.visible = false;
    weaponAnchor.add(muzzleFlash3P);

    /* Weapon-mounted light: the beam is emitted from the barrel by the world spotlight
       (see updateFlashlight in game.js). No torch prop and no cone mesh on the rig. */

    /* Ground contact shadow */
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.48, 10),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    group.add(shadow);

    /* Optional nametag + voice indicator for multiplayer peers */
    let tagSprite = null;
    let tagCanvas = null;
    if (opts.showNametag) {
      tagCanvas = document.createElement('canvas');
      tagCanvas.width = 256;
      tagCanvas.height = 64;
      const tex = KC.makeCanvasTexture(tagCanvas, true);
      tagSprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex, transparent: true, depthWrite: false, depthTest: false, toneMapped: false
      }));
      tagSprite.position.set(0, 2.28, 0);
      tagSprite.scale.set(2.1, 0.52, 1);
      group.add(tagSprite);
    }

    const rig = {
      group,
      lowerBody,
      upperBody,
      chestGroup,
      headPivot,
      torso,
      hips,
      leftArm: leftArmObj.shoulder,
      leftForearm: leftArmObj.elbow,
      rightArm: rightArmObj.shoulder,
      rightForearm: rightArmObj.elbow,
      leftLeg: leftLegObj.hip,
      leftKnee: leftLegObj.knee,
      rightLeg: rightLegObj.hip,
      rightKnee: rightLegObj.knee,
      gunGroup,
      weaponAnchor,
      pistolMesh,
      rifleMesh,
      shotgunMesh,
      sniperMesh,
      akMesh,
      rpgMesh,
      smgMesh,
      lmgMesh,
      dmrMesh,
      military: isMilitary,
      rifleMagazine: rMag,
      akMagazine: akMag,
      pistolMagazine,
      pistolSlide: pSlide,
      sniperMagazine,
      smgMagazine,
      lmgMagazine,
      dmrMagazine,
      muzzleFlash3P,
      shadow,
      tagSprite,
      tagCanvas,
      idleTime: Math.random() * 10,
      landingBounce: 0,
      updateNametag(name, speaking = false, dist = 0, iffMode = 'default') {
        if (!tagCanvas || !tagSprite) return;
        const ctx = tagCanvas.getContext('2d');
        ctx.clearRect(0, 0, 256, 64);
        const friendly = iffMode === 'friendly';
        ctx.fillStyle = speaking ? 'rgba(15, 38, 32, 0.88)' : friendly ? 'rgba(10, 24, 38, 0.84)' : 'rgba(11, 10, 14, 0.78)';
        ctx.fillRect(18, 10, 220, 42);
        ctx.strokeStyle = speaking ? '#57e6c2' : friendly ? '#5bc4ff' : '#ffb13b';
        ctx.lineWidth = 3;
        ctx.strokeRect(18, 10, 220, 42);
        ctx.font = '700 22px Rajdhani, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = speaking ? '#57e6c2' : friendly ? '#8cd8ff' : '#f2e8d5';
        const prefix = speaking ? '🔊 ' : friendly ? '◆ ' : '';
        const label = prefix + String(name || 'RUNNER').slice(0, 13) + (dist > 0 ? ' · ' + Math.round(dist) + 'm' : '');
        ctx.fillText(label, 128, 31, 205);
        tagSprite.material.map.needsUpdate = true;
      }
    };

    if (opts.showNametag) rig.updateNametag(cfg.callsign || 'Rookie', false, 0);
    if (!opts.preview && window.POLYGONE && window.POLYGONE.registerVisionCharacter) {
      window.POLYGONE.registerVisionCharacter(group);
    }
    return rig;
  };

  KC.disposeCharacterRig = function (rig) {
    if (!rig || !rig.group) return;
    if (window.POLYGONE && window.POLYGONE.disposeVisionCharacter) window.POLYGONE.disposeVisionCharacter(rig.group);
    const disposed = new Set();
    rig.group.traverse(object => {
      if (object.geometry && !disposed.has(object.geometry)) {
        disposed.add(object.geometry);
        object.geometry.dispose();
      }
      const materials = object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : [];
      for (const material of materials) {
        if (!material || disposed.has(material)) continue;
        disposed.add(material);
        material.dispose();
      }
    });
    if (rig.tagSprite && rig.tagSprite.material.map) rig.tagSprite.material.map.dispose();
    if (rig.muzzleFlash3P && rig.muzzleFlash3P.material.map) rig.muzzleFlash3P.material.map.dispose();
  };

  /* Procedural 3rd-Person Animation Engine for Player & Multiplayer Peers */
  KC.applyCharacterPose = function (rig, stateOpts) {
    if (!rig) return;
    const {
      dt = 0.016,
      walkPhase = 0,
      speedRatio = 0,
      strafeAngle = 0,
      turnRate = 0,
      crouching = false,
      inCover = false,
      prone = false,
      sliding = false,
      vaulting = false,
      onGround = true,
      vy = 0,
      landingImpact = 0,
      lean = 0,
      aiming = false,
      firing = false,
      recoilKick = 0,
      reloading = false,
      reloadProgress = 0,
      weaponIndex = 0,
      pitch = 0,
      flashlightOn = false,
      hasWeapon = true,
      weaponLowered = false,
      meleeSwing = 0,
      climbing = false
    } = stateOpts;

    rig.idleTime = (rig.idleTime || 0) + dt;
    const t = rig.idleTime;
    const moveAmt = KC.clamp(speedRatio, 0, 1.45);
    const isSprinting = moveAmt > 1.05 && !crouching && !prone && !aiming;
    const crouchAmt = crouching ? 1 : 0;
    const proneAmt = prone ? 1 : 0;
    const tuckedInCover = inCover && crouching && !prone && !aiming && !firing && !climbing && onGround;
    /* Smoothed 0..1 blend into the belly-down pose so transitions animate instead of snapping.
       While vaulting, decay the blend ~3x faster: stale prone residue (backward pelvis pitch,
       crawl pelvis drop, prone weapon arms) would otherwise bleed into the first half-second of the knee tuck. */
    rig.proneBlend = KC.lerp(rig.proneBlend || 0, (prone && onGround && !sliding && !climbing) ? 1 : 0, vaulting ? 0.45 : 0.16);
    const pB = rig.proneBlend;
    const shouldered = !prone && hasWeapon && !weaponLowered && !reloading && !climbing && onGround && !sliding && (aiming || firing || recoilKick > 0.04);
    /* Bladed firing stance: right-handed shooter turns the body ~35 deg right of the aim line, stock in the right shoulder */
    const bladeTarget = shouldered ? (weaponIndex >= 1 ? 0.62 : 0.16) : 0;
    rig.bladeYaw = KC.lerp(rig.bladeYaw || 0, bladeTarget, 0.2);
    const blade = rig.bladeYaw;

    /* Battlefield and roleplay use different weapons per slot. */
    const isLongGun = weaponIndex >= 1;
    if (rig.pistolMesh) rig.pistolMesh.visible = hasWeapon && weaponIndex === 0;
    if (rig.rifleMesh) rig.rifleMesh.visible = hasWeapon && (weaponIndex === 1 || (!rig.military && weaponIndex >= 5));
    if (rig.shotgunMesh) rig.shotgunMesh.visible = hasWeapon && (rig.military ? weaponIndex === 6 : weaponIndex === 2);
    if (rig.sniperMesh) rig.sniperMesh.visible = hasWeapon && weaponIndex === 3;
    if (rig.akMesh) rig.akMesh.visible = hasWeapon && rig.military && weaponIndex === 2;
    if (rig.rpgMesh) rig.rpgMesh.visible = hasWeapon && rig.military && weaponIndex === 4;
    if (rig.smgMesh) rig.smgMesh.visible = hasWeapon && (rig.military ? weaponIndex === 5 : weaponIndex === 4);
    if (rig.lmgMesh) rig.lmgMesh.visible = hasWeapon && rig.military && weaponIndex === 7;
    if (rig.dmrMesh) rig.dmrMesh.visible = hasWeapon && rig.military && weaponIndex === 8;
    const reloadWave = reloading ? Math.sin(KC.clamp(reloadProgress, 0, 1) * Math.PI) : 0;
    if (rig.rifleMagazine) rig.rifleMagazine.position.y = -0.095 - (weaponIndex === 1 ? reloadWave * 0.09 : 0);
    if (rig.akMagazine) rig.akMagazine.position.y = -0.10 - (weaponIndex === 2 ? reloadWave * 0.09 : 0);
    if (rig.pistolMagazine) rig.pistolMagazine.position.y = -0.11 - (weaponIndex === 0 ? reloadWave * 0.09 : 0);
    if (rig.sniperMagazine) rig.sniperMagazine.position.y = -0.075 - (weaponIndex === 3 ? reloadWave * 0.09 : 0);
    if (rig.smgMagazine) rig.smgMagazine.position.y = -0.09 - ((rig.military ? weaponIndex === 5 : weaponIndex === 4) ? reloadWave * 0.09 : 0);
    if (rig.lmgMagazine) rig.lmgMagazine.position.y = -0.09 - (rig.military && weaponIndex === 7 ? reloadWave * 0.09 : 0);
    if (rig.dmrMagazine) rig.dmrMagazine.position.y = -0.085 - (rig.military && weaponIndex === 8 ? reloadWave * 0.09 : 0);
    if (rig.pistolSlide) rig.pistolSlide.position.z = -0.11 + (weaponIndex === 0 ? recoilKick * 0.025 : 0);
    if (rig.muzzleFlash3P) {
      rig.muzzleFlash3P.visible = !!firing;
      rig.muzzleFlash3P.position.z = weaponIndex === 0 ? -0.25
        : weaponIndex === 3 ? -0.93
        : (rig.military && weaponIndex === 4) ? -0.76
        : (rig.military ? weaponIndex === 5 : weaponIndex === 4) ? -0.49
        : (rig.military && weaponIndex === 7) ? -0.90
        : (rig.military && weaponIndex === 8) ? -0.86
        : -0.81;
      if (firing) {
        const s = 0.42 + Math.random() * 0.25;
        rig.muzzleFlash3P.scale.set(s, s, 1);
      }
    }

    /* 1. Pelvis / Lower Body Vertical Bounce, Crouch Drop & Strafe Steering */
    const strideBounce = onGround && !sliding
      ? Math.abs(Math.sin(walkPhase)) * 0.048 * Math.min(1.25, moveAmt)
      : 0;
    const breathe = Math.sin(t * 2.3) * 0.008 * (1 - Math.min(1, moveAmt));
    const crouchDrop = (crouching && !prone ? 0.29 : 0) + (tuckedInCover ? 0.34 : 0) + proneAmt * (sliding ? 0.1 : 0.52) + (sliding ? 0.34 : 0) + landingImpact * 0.14;

    const proneCrawl = Math.abs(Math.sin(walkPhase)) * 0.02 * Math.min(1, moveAmt);
    const targetHipY = KC.lerp(0.75 - crouchDrop + strideBounce + (tuckedInCover ? 0.09 : 0), 0.2 + proneCrawl, pB);
    const targetSpineY = KC.lerp(0.78 - crouchDrop + strideBounce + breathe, 0.22 + proneCrawl + breathe, pB);
    rig.lowerBody.position.y = KC.lerp(rig.lowerBody.position.y, targetHipY, 0.28);
    rig.upperBody.position.y = KC.lerp(rig.upperBody.position.y, targetSpineY, 0.28);

    /* Steer lower body into diagonal/sideways strafe direction */
    const targetLowerYaw = (onGround && moveAmt > 0.1 ? KC.clamp(strafeAngle * 0.65 * (1 - proneAmt), -0.78, 0.78) : 0) - blade * 0.55;
    rig.lowerBody.rotation.y = KC.lerp(rig.lowerBody.rotation.y, targetLowerYaw, 0.22);
    rig.lowerBody.rotation.z = KC.lerp(rig.lowerBody.rotation.z, Math.cos(walkPhase) * 0.045 * Math.min(1, moveAmt), 0.25);

    /* 2. Spine Forward Pitch, Lean Roll & Counter-Rotation Twist */
    const forwardRunLean = sliding ? -0.46 : (isSprinting ? 0.22 : moveAmt * 0.09) + (crouching ? 0.24 : 0) + (tuckedInCover ? 0.84 : 0);
    const targetSpineX = KC.lerp(-forwardRunLean + recoilKick * 0.14, -1.42 + recoilKick * 0.05, pB);
    /* Lying flat: pelvis and legs pitch back to horizontal around the hip pivot */
    rig.lowerBody.rotation.x = KC.lerp(rig.lowerBody.rotation.x, -1.5 * pB, 0.3);
    const targetSpineZ = -lean * 0.32 - KC.clamp(turnRate * 0.08, -0.14, 0.14);
    const counterTwistY = onGround && !sliding
      ? -Math.sin(walkPhase) * (isSprinting ? 0.18 : 0.1) * Math.min(1.2, moveAmt)
      : 0;

    rig.upperBody.rotation.x = KC.lerp(rig.upperBody.rotation.x, targetSpineX, 0.25);
    rig.upperBody.rotation.z = KC.lerp(rig.upperBody.rotation.z, targetSpineZ, 0.25);
    if (rig.chestGroup) {
      const aimTorsoYaw = -blade;
      rig.chestGroup.rotation.y = KC.lerp(rig.chestGroup.rotation.y, counterTwistY + aimTorsoYaw - (targetLowerYaw + blade * 0.55) * 0.35, 0.25);
      /* Subtle breathing chest scale */
      const bScale = 1 + Math.sin(t * 2.3) * 0.012;
      rig.chestGroup.scale.set(bScale, 1, bScale);
    }

    /* 3. Head Look Pitch & Subtle Turn/Aim Compensation */
    const reloadHeadPitch = reloading ? -0.35 * Math.sin(reloadProgress * Math.PI) : 0;
    rig.headPivot.rotation.x = KC.lerp(
      rig.headPivot.rotation.x,
      pB > 0.02
        ? KC.clamp(1.05 * pB + KC.clamp(pitch, -0.6, 0.6) * 0.6, -0.4, 1.45)
        : KC.clamp(pitch * 0.72 - targetSpineX * 0.45 + reloadHeadPitch, -0.75, 0.75),
      0.3
    );
    rig.headPivot.rotation.y = KC.lerp(
      rig.headPivot.rotation.y,
      aiming ? -0.1 + blade * 0.95 : Math.sin(t * 0.8) * 0.04 * (1 - Math.min(1, moveAmt)),
      0.22
    );
    rig.headPivot.rotation.z = KC.lerp(rig.headPivot.rotation.z, aiming ? -0.06 : 0, 0.22);

    /* 4. Articulated Legs (Hip Thigh + Knee Flexion for Walk, Run, Crouch, Slide, Jump) */
    let lHipX = 0, rHipX = 0, lKneeX = 0, rKneeX = 0, lHipZ = 0, rHipZ = 0;

    if (climbing) {
      lHipX = 0.45 + Math.sin(walkPhase) * 0.35;
      rHipX = 0.45 - Math.sin(walkPhase) * 0.35;
      lKneeX = -0.75;
      rKneeX = -0.75;
    } else if (vaulting) {
      /* Vault: compact two-leg tuck with knees driven up while hopping the low obstacle */
      lHipX = 1.02;
      lKneeX = -1.55;
      rHipX = 0.78;
      rKneeX = -1.32;
      lHipZ = -0.09;
      rHipZ = 0.09;
    } else if (!onGround) {
      /* Dynamic mid-air jump / fall pose */
      const airLift = KC.clamp(vy * 0.08, -0.3, 0.35);
      lHipX = 0.55 + airLift;
      lKneeX = -0.95;
      rHipX = -0.25 + airLift * 0.5;
      rKneeX = -0.65;
      lHipZ = -0.06;
      rHipZ = 0.06;
    } else if (sliding) {
      /* Tactical slide: lead leg extended forward, trail leg tucked under */
      lHipX = 1.15;
      lKneeX = -0.22;
      rHipX = 0.42;
      rKneeX = -1.35;
      lHipZ = -0.08;
      rHipZ = 0.12;
    } else if (prone) {
      /* Prone: legs trail straight behind, splayed; crawling drags alternating knees up */
      const crawl = Math.sin(walkPhase) * Math.min(1, moveAmt);
      lHipX = 0.06 + Math.max(0, crawl) * 0.35;
      rHipX = 0.06 + Math.max(0, -crawl) * 0.35;
      lKneeX = -0.08 - Math.max(0, crawl) * 0.85;
      rKneeX = -0.08 - Math.max(0, -crawl) * 0.85;
      lHipZ = -0.13;
      rHipZ = 0.13;
    } else if (crouching && moveAmt < 0.08) {
      /* Stationary tactical crouch: thighs pitched forward, knees bent back */
      lHipX = tuckedInCover ? 1.43 : 0.78;
      lKneeX = tuckedInCover ? -2.75 : -1.32;
      rHipX = tuckedInCover ? 1.40 : 0.52;
      rKneeX = tuckedInCover ? -2.72 : -1.18;
      lHipZ = -0.05;
      rHipZ = 0.05;
    } else {
      /* Biomechanical walking / running / crouch-walking gait cycle */
      const amp = isSprinting ? 0.82 : (crouching ? 0.52 : 0.62) * Math.min(1.15, moveAmt);
      const lSin = Math.sin(walkPhase);
      const rSin = Math.sin(walkPhase + Math.PI);
      const crouchThighBias = crouchAmt * 0.65;
      const crouchKneeBias = -crouchAmt * 0.95;

      lHipX = lSin * amp + crouchThighBias;
      rHipX = rSin * amp + crouchThighBias;

      /* Knee bends during back-to-front recovery phase (cos(phase - 0.4) > 0) */
      const kneeAmp = (isSprinting ? 1.25 : 0.88) * Math.min(1.15, moveAmt);
      const lBend = Math.max(0, Math.cos(walkPhase - 0.38)) * kneeAmp;
      const rBend = Math.max(0, Math.cos(walkPhase + Math.PI - 0.38)) * kneeAmp;
      lKneeX = -lBend + crouchKneeBias - landingImpact * 0.45;
      rKneeX = -rBend + crouchKneeBias - landingImpact * 0.45;

      lHipZ = -0.03 * Math.min(1, moveAmt);
      rHipZ = 0.03 * Math.min(1, moveAmt);
    }

    rig.leftLeg.rotation.x = KC.lerp(rig.leftLeg.rotation.x, lHipX, 0.32);
    rig.rightLeg.rotation.x = KC.lerp(rig.rightLeg.rotation.x, rHipX, 0.32);
    rig.leftLeg.rotation.z = KC.lerp(rig.leftLeg.rotation.z, lHipZ, 0.25);
    rig.rightLeg.rotation.z = KC.lerp(rig.rightLeg.rotation.z, rHipZ, 0.25);
    if (rig.leftKnee && rig.rightKnee) {
      rig.leftKnee.rotation.x = KC.lerp(rig.leftKnee.rotation.x, lKneeX, 0.35);
      rig.rightKnee.rotation.x = KC.lerp(rig.rightKnee.rotation.x, rKneeX, 0.35);
    }

    /* 5. Soldier Articulated Arms + Chest/Shoulder-Anchored Tactical Weapon Stances */
    const armSwing = Math.sin(walkPhase) * (isSprinting ? 0.65 : 0.35) * Math.min(1.2, moveAmt);
    const gaitBob = Math.cos(walkPhase * 2) * 0.015 * Math.min(1, moveAmt);
    let rShoulderX = 0, rShoulderY = 0, rShoulderZ = 0, rElbowX = 0.3;
    let lShoulderX = 0, lShoulderY = 0, lShoulderZ = 0, lElbowX = 0.3;

    /* Weapon anchor target position & orientation (relative to chestGroup: +Y up, -Z forward, +X right) */
    let wx = 0.11, wy = 0.35, wz = -0.27;
    let wrx = -0.26, wry = 0.50, wrz = -0.14;

    if (pB > 0.5 && hasWeapon) {
      /* Prone firing position: chest is horizontal, so chest +Y is world-forward. Rifle points along it, resting just ahead of the head */
      const lift = KC.clamp(pitch, -0.5, 0.6);
      wx = isLongGun ? 0.08 : 0.04; wy = isLongGun ? 0.88 : 0.9; wz = -0.2 + recoilKick * 0.03;
      wrx = Math.PI / 2 + lift * 0.6 + recoilKick * 0.08; wry = 0; wrz = 0;
      rShoulderX = 2.6; rShoulderY = 0.1; rElbowX = 0.5;
      lShoulderX = 2.6; lShoulderY = -0.1; lElbowX = 0.5;
      if (reloading) {
        wz += reloadWave * 0.08; wrz = reloadWave * 0.4;
      }
    } else if (reloading && hasWeapon) {
      /* Tactical Reload: rifle tilted cleanly inward while support hand pulls mag from chest pouch */
      wx = 0.08; wy = 0.38; wz = -0.29;
      wrx = 0.24; wry = 0.58; wrz = 0.36;
      rShoulderX = 0.65; rShoulderY = -0.22; rElbowX = 0.85;
      lShoulderX = 0.32 + reloadWave * 0.65; lShoulderY = 0.38 + reloadWave * 0.22; lElbowX = 0.72 + reloadWave * 0.45;
    } else if (hasWeapon && !weaponLowered && (aiming || firing || recoilKick > 0.04)) {
      /* Shouldered Combat Aim / Firing Stance: stock tucked in right shoulder pocket, barrel DEAD LEVEL at target! */
      const kickPitch = recoilKick * 0.14;
      const kickBack = recoilKick * 0.055;
      if (isLongGun) {
        wx = 0.10; wy = 0.57; wz = -0.30 + kickBack;
        if (rig.military && weaponIndex === 4) { wx = 0.15; wy = 0.62; wz = -0.12 + kickBack; }
        wrx = pitch * 0.85 + kickPitch; wry = blade - 0.04; wrz = 0;
        rShoulderX = 0.94 + pitch * 0.68 + kickPitch * 0.8;
        rShoulderY = -0.14; rShoulderZ = -0.06; rElbowX = 0.72;
        lShoulderX = 1.02 + pitch * 0.68 + kickPitch * 0.5;
        lShoulderY = 0.38; lShoulderZ = 0.08; lElbowX = 0.58;
      } else {
        /* 9mm Pistol Isosceles Two-Handed Combat Stance */
        wx = 0.08; wy = 0.50; wz = -0.44 + kickBack;
        wrx = pitch * 0.85 + kickPitch * 1.25; wry = blade - 0.06; wrz = 0;
        rShoulderX = 1.28 + pitch * 0.75 + kickPitch;
        rShoulderY = -0.12; rShoulderZ = -0.04; rElbowX = 0.24;
        lShoulderX = 1.26 + pitch * 0.75 + kickPitch * 0.7;
        lShoulderY = 0.20; lShoulderZ = 0.04; lElbowX = 0.26;
      }
    } else if (hasWeapon) {
      if (isSprinting) {
        /* Tactical High-Chest Sprint Carry: weapon held across plate carrier, elbows tucked tight! */
        wx = 0.03; wy = 0.36 + gaitBob; wz = -0.26;
        wrx = -0.14 + Math.sin(walkPhase) * 0.05;
        wry = isLongGun ? (0.76 + Math.sin(walkPhase) * 0.09) : (0.45 + Math.sin(walkPhase) * 0.12);
        wrz = -0.22;
        rShoulderX = 0.52 + armSwing * 0.22; rShoulderY = -0.18; rShoulderZ = -0.06; rElbowX = 1.02;
        lShoulderX = 0.58 - armSwing * 0.22; lShoulderY = 0.42; lShoulderZ = 0.08; lElbowX = 0.96;
      } else if (isLongGun) {
        /* Authentic Military Low-Ready Patrol Carry: tucked across chest, elbows tight to ribs */
        wx = 0.09; wy = 0.34 + gaitBob; wz = -0.28;
        wrx = -0.32 + pitch * 0.22;
        wry = 0.52 + Math.sin(walkPhase) * 0.04 * Math.min(1, moveAmt);
        wrz = -0.14;
        rShoulderX = 0.48 + pitch * 0.18 - armSwing * 0.12;
        rShoulderY = -0.14; rShoulderZ = -0.05; rElbowX = 0.90;
        lShoulderX = 0.54 + pitch * 0.18 + armSwing * 0.10;
        lShoulderY = 0.38; lShoulderZ = 0.08; lElbowX = 0.86;
      } else {
        /* Relaxed Tactical Pistol Low-Ready */
        wx = 0.16; wy = 0.32 + gaitBob; wz = -0.30;
        wrx = -0.42 + pitch * 0.2; wry = 0.18; wrz = -0.08;
        rShoulderX = 0.54 - armSwing * 0.18; rShoulderY = -0.14; rElbowX = 0.68;
        lShoulderX = -armSwing * 0.65; lShoulderY = 0.12; lElbowX = 0.35 + Math.max(0, -armSwing) * 0.4;
      }
    } else {
      /* Unarmed natural arm swing */
      rShoulderX = climbing ? 2.45 + Math.sin(walkPhase) * 0.3 : (pB > 0.5 ? 2.5 : armSwing);
      rElbowX = climbing ? 0.5 : 0.22 + Math.max(0, armSwing) * 0.55;
      lShoulderX = climbing ? 2.45 - Math.sin(walkPhase) * 0.3 : (pB > 0.5 ? 2.5 : -armSwing);
      lElbowX = climbing ? 0.5 : 0.22 + Math.max(0, -armSwing) * 0.55;
    }

    if (hasWeapon && weaponLowered && !reloading && pB <= 0.5) {
      wx = 0.14; wy = 0.22; wz = -0.25;
      wrx = -0.65; wry = isLongGun ? 0.35 : 0.12; wrz = -0.08;
    }
    if (hasWeapon && meleeSwing > 0) {
      wx += meleeSwing * 0.10;
      wz -= meleeSwing * 0.20;
      wrx += meleeSwing * 0.35;
      wry -= meleeSwing * 0.75;
      wrz -= meleeSwing * 0.35;
    }
    if (rig.weaponAnchor) {
      rig.weaponAnchor.position.x = KC.lerp(rig.weaponAnchor.position.x, wx, 0.34);
      rig.weaponAnchor.position.y = KC.lerp(rig.weaponAnchor.position.y, wy, 0.34);
      rig.weaponAnchor.position.z = KC.lerp(rig.weaponAnchor.position.z, wz, 0.34);
      rig.weaponAnchor.rotation.order = 'YXZ';
      rig.weaponAnchor.rotation.x = KC.lerp(rig.weaponAnchor.rotation.x, wrx, 0.34);
      rig.weaponAnchor.rotation.y = KC.lerp(rig.weaponAnchor.rotation.y, wry, 0.34);
      rig.weaponAnchor.rotation.z = KC.lerp(rig.weaponAnchor.rotation.z, wrz, 0.34);
    }

    if (!onGround && !climbing) {
      /* Mid-air balance arms */
      lShoulderZ = -0.28;
      rShoulderZ = 0.22;
    }

    rig.rightArm.rotation.x = KC.lerp(rig.rightArm.rotation.x, rShoulderX, 0.32);
    rig.rightArm.rotation.y = KC.lerp(rig.rightArm.rotation.y, rShoulderY, 0.28);
    rig.rightArm.rotation.z = KC.lerp(rig.rightArm.rotation.z, rShoulderZ, 0.25);
    if (rig.rightForearm) {
      rig.rightForearm.rotation.x = KC.lerp(rig.rightForearm.rotation.x, rElbowX, 0.35);
      rig.rightForearm.rotation.y = rig.rightForearm.rotation.z = 0;
    }

    rig.leftArm.rotation.x = KC.lerp(rig.leftArm.rotation.x, lShoulderX, 0.32);
    rig.leftArm.rotation.y = KC.lerp(rig.leftArm.rotation.y, lShoulderY, 0.28);
    rig.leftArm.rotation.z = KC.lerp(rig.leftArm.rotation.z, lShoulderZ, 0.25);
    if (rig.leftForearm) {
      rig.leftForearm.rotation.x = KC.lerp(rig.leftForearm.rotation.x, lElbowX, 0.35);
      rig.leftForearm.rotation.y = rig.leftForearm.rotation.z = 0;
    }

    if (hasWeapon && rig.weaponAnchor && rig.chestGroup) {
      const supportGrip = new THREE.Vector3(0, -0.04, isLongGun ? -0.3 : -0.06);
      if (reloading) supportGrip.lerp(new THREE.Vector3(0, -0.12 - reloadWave * 0.09, isLongGun ? -0.18 : -0.02), reloadWave);
      const grips = [
        { shoulder: rig.rightArm, point: new THREE.Vector3(0, -0.05, -0.02) },
        { shoulder: rig.leftArm, point: supportGrip }
      ];
      for (let i = 0; i < 10; i++) {
        let adjusted = false;
        for (const grip of grips) {
          rig.group.updateMatrixWorld(true);
          const target = rig.chestGroup.worldToLocal(rig.weaponAnchor.localToWorld(grip.point.clone()));
          const offset = target.sub(grip.shoulder.position);
          const distance = offset.length();
          if (distance > 0.5901) {
            rig.weaponAnchor.position.addScaledVector(offset, -(distance - 0.59) / distance);
            adjusted = true;
          }
        }
        if (!adjusted) break;
      }
      rig.group.updateMatrixWorld(true);
      const gripArm = (shoulder, elbow, grip, side) => {
        const target = rig.chestGroup.worldToLocal(rig.weaponAnchor.localToWorld(grip.clone()));
        const delta = target.sub(shoulder.position);
        const distance = Math.min(delta.length(), 0.599);
        if (distance < 0.001) return;
        const direction = delta.normalize();
        const bend = new THREE.Vector3(side, -0.65, 0.2);
        bend.addScaledVector(direction, -bend.dot(direction)).normalize();
        const along = distance / 2;
        const elbowOffset = direction.clone().multiplyScalar(along)
          .addScaledVector(bend, Math.sqrt(Math.max(0, 0.3 * 0.3 - along * along)));
        shoulder.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), elbowOffset.normalize());
        const forearmDirection = direction.multiplyScalar(distance).sub(elbowOffset.multiplyScalar(0.3));
        forearmDirection.applyQuaternion(shoulder.quaternion.clone().invert()).normalize();
        elbow.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), forearmDirection);
      };
      gripArm(rig.rightArm, rig.rightForearm, new THREE.Vector3(0, -0.05, -0.02), 1);
      gripArm(rig.leftArm, rig.leftForearm, supportGrip, -1);
    }

    if (rig.gunGroup) rig.gunGroup.visible = !!hasWeapon;
  };

  /* ============================================================
     Casual city NPCs — the same articulated rig the player and
     Battlefield actors use, dressed for the street instead of
     the field. Returns the interface makePerson() used to, so the
     existing pedestrian / crowd / cop / thug animation code drives
     it unchanged (head, torso, arms, forearms, legs, knees).
     ============================================================ */
  const CIVILIAN_OUTFITS = ['hoodie', 'jacket', 'street_tee', 'suit', 'kc_jersey', 'field_jacket'];
  const CIVILIAN_HEADWEAR = ['fade', 'cap', 'beanie', 'hood', 'afro', 'long', 'mohawk', 'none'];
  const CIVILIAN_SHIRTS = [0xb82028, 0x243b5a, 0xd99126, 0x275946, 0x1f2128, 0x4e3269, 0xdcd3c2, 0xd13b6f];

  function nearestColorIndex(list, hex) {
    if (hex == null) return -1;
    const target = new THREE.Color(hex);
    const targetL = target.getHSL({ h: 0, s: 0, l: 0 }).l;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < list.length; i++) {
      const c = new THREE.Color(list[i].hex);
      const dr = c.r - target.r;
      const dg = c.g - target.g;
      const db = c.b - target.b;
      const dl = c.getHSL({ h: 0, s: 0, l: 0 }).l - targetL;
      const dist = dr * dr + dg * dg + db * db + dl * dl;
      if (dist < bestD) { bestD = dist; best = i; }
    }
    return best;
  }

  /* One shared material per unique finish across every city NPC: a crowd of 90
     otherwise allocates thousands of identical MeshStandardMaterials. */
  const civilianMaterialCache = new Map();
  function shareCivilianMaterial(material) {
    if (!material || !material.isMeshStandardMaterial) return material;
    const key = [
      material.color ? material.color.getHex() : 0,
      material.emissive ? material.emissive.getHex() : 0,
      (material.emissiveIntensity || 0).toFixed(2),
      (material.roughness || 0).toFixed(2),
      (material.metalness || 0).toFixed(2),
      material.flatShading ? 1 : 0,
      material.map ? material.map.uuid : '-',
      material.bumpMap ? material.bumpMap.uuid : '-'
    ].join('|');
    const cached = civilianMaterialCache.get(key);
    if (cached) {
      material.dispose();
      return cached;
    }
    civilianMaterialCache.set(key, material);
    return material;
  }

  /* World teardown disposes every NPC material, so drop the shared cache too */
  KC.clearCivilianMaterialCache = function () {
    civilianMaterialCache.clear();
  };

  KC.buildCivilianMesh = function (opts = {}) {
    const O = KC.CHAR_OPTIONS;
    const type = opts.type || 'ped';
    const role = opts.role || 'citizen';
    /* Militia / armed civilians use this exact skeleton and carry pose; only the
       wardrobe and headgear differ from the military variant. */
    const militarized = opts.military === true;
    const isLaw = type === 'cop';
    const isThug = type === 'thug';

    /* Outfit + palette: cops in a field jacket, thugs in a dark hoodie,
       everyone else mixing hoodies, bombers, suits, tees and jerseys. */
    let outfit = opts.outfit;
    if (!outfit) {
      if (isLaw) outfit = 'field_jacket';
      else if (isThug) outfit = 'hoodie';
      else if (militarized) outfit = KC.pick(['field_jacket', 'utility_vest', 'hoodie', 'jacket']);
      else if (role === 'office') outfit = KC.rand() < 0.6 ? 'suit' : 'jacket';
      else if (role === 'fan') outfit = 'kc_jersey';
      else if (role === 'worker') outfit = 'field_jacket';
      else if (role === 'hipster') outfit = KC.pick(['hoodie', 'jacket', 'street_tee']);
      else outfit = KC.pick(CIVILIAN_OUTFITS);
    }

    let shirtHex = opts.shirt;
    if (shirtHex == null) {
      if (isLaw) shirtHex = 0x243b5a;
      else if (isThug) shirtHex = 0x1f2128;
      else if (militarized) shirtHex = KC.pick([0x4a5240, 0x3f4636, 0x5a5344, 0x37402f]);
      else if (role === 'fan') shirtHex = KC.rand() < 0.6 ? 0xb82028 : 0x243b5a;
      else if (role === 'office') shirtHex = KC.pick([0x243b5a, 0x1f2128, 0xdcd3c2, 0x275946]);
      else if (role === 'worker') shirtHex = KC.pick([0xd99126, 0x275946]);
      else shirtHex = KC.pick(CIVILIAN_SHIRTS);
    }

    const cfg = {
      callsign: '',
      skinIdx: opts.skinIdx != null ? opts.skinIdx
        : (opts.skin != null ? Math.max(0, nearestColorIndex(O.skins, opts.skin)) : KC.randInt(0, O.skins.length - 1)),
      hairStyle: opts.hairStyle || (isLaw ? 'cap' : KC.pick(CIVILIAN_HEADWEAR)),
      hairColorIdx: opts.hairColorIdx != null ? opts.hairColorIdx
        : (opts.hair != null ? Math.max(0, nearestColorIndex(O.hairColors, opts.hair)) : KC.randInt(0, O.hairColors.length - 1)),
      outfit,
      shirtColorIdx: Math.max(0, nearestColorIndex(O.shirtColors, shirtHex)),
      accentColorIdx: KC.randInt(0, O.accentColors.length - 1),
      pantsColorIdx: Math.max(0, nearestColorIndex(O.pantsColors, opts.pants != null ? opts.pants : KC.pick([0x212938, 0x18191f, 0x3b3226, 0x2f4257]))),
      accessory: opts.accessory || (KC.rand() < 0.16 ? KC.pick(['shades', 'chain']) : 'none'),
      militaryPattern: 'woodland',
      weaponLoadouts: {}
    };

    const rig = KC.buildCustomPersonMesh(cfg, { military: false, showNametag: false });

    /* Keep only the weapon the NPC actually carries; drop the rest of the rack
       so a street NPC costs about what the old proxy did. */
    const carried = isLaw || isThug || militarized;
    const rifleCarrier = militarized && !(isLaw || isThug);
    for (const weapon of [rig.shotgunMesh, rig.sniperMesh, rig.akMesh, rig.rpgMesh, rig.smgMesh, rig.lmgMesh, rig.dmrMesh, rig.muzzleFlash3P]) {
      if (weapon) rig.weaponAnchor.remove(weapon);
    }
    if (rifleCarrier) {
      /* Armed militia carry a rifle exactly like a soldier does. */
      if (rig.pistolMesh) rig.pistolMesh.visible = false;
      if (rig.rifleMesh) rig.rifleMesh.visible = true;
      rig.gunGroup.visible = true;
    } else {
      if (rig.rifleMesh) rig.weaponAnchor.remove(rig.rifleMesh);
      if (rig.pistolMesh) rig.pistolMesh.visible = carried;
      rig.gunGroup.visible = carried;
    }

    /* Street props on the off hand: coffee, phone or a bag */
    let heldProp = rifleCarrier ? 'rifle' : (carried ? 'gun' : null);
    if (!carried) {
      const roll = opts.prop || (Math.random() < 0.55 ? KC.pick(['phone', 'coffee', 'bag', 'none']) : 'none');
      if (roll === 'phone') {
        heldProp = 'phone';
        const phone = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.014, 0.10), new THREE.MeshBasicMaterial({ color: 0x70e8ff, toneMapped: false }));
        phone.position.set(0.02, -0.36, -0.03);
        phone.rotation.x = -0.5;
        rig.rightForearm.add(phone);
      } else if (roll === 'coffee') {
        heldProp = 'coffee';
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.034, 0.11, 7), new THREE.MeshStandardMaterial({ color: 0xf0ece1, roughness: 0.9, flatShading: true }));
        cup.position.set(0, -0.37, -0.04);
        cup.rotation.x = -Math.PI / 2;
        rig.rightForearm.add(cup);
      } else if (roll === 'bag') {
        heldProp = 'bag';
        const bag = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.30, 0.24), new THREE.MeshStandardMaterial({ color: 0xd98a2b, roughness: 0.8, flatShading: true }));
        bag.position.set(0.05, -0.46, 0.02);
        rig.rightForearm.add(bag);
      }
    }

    /* Hit volumes + material list, matching the old proxy interface */
    const proxyMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
    const bodyProxy = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6), proxyMat);
    bodyProxy.position.y = 1.05;
    bodyProxy.userData.part = 'torso';
    rig.group.add(bodyProxy);
    const headProxy = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), proxyMat);
    headProxy.position.y = 1.72;
    headProxy.userData.part = 'head';
    rig.group.add(headProxy);
    const limbProxies = [];
    for (const [lx, ly, lz] of [[-0.32, 1.05, 0], [0.32, 1.05, 0], [-0.14, 0.45, 0], [0.14, 0.45, 0]]) {
      const lp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 4), proxyMat);
      lp.position.set(lx, ly, lz);
      lp.userData.part = 'limb';
      rig.group.add(lp);
      limbProxies.push(lp);
    }

    /* Share finishes across the crowd before collecting the material list */
    rig.group.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      if (o === bodyProxy || o === headProxy || limbProxies.includes(o)) return;
      o.material = shareCivilianMaterial(o.material);
    });

    const mats = [];
    rig.group.traverse((o) => {
      if (!o.isMesh || !o.material || o === bodyProxy || o === headProxy || limbProxies.includes(o)) return;
      if (o.material.isMeshStandardMaterial && mats.indexOf(o.material) < 0) mats.push(o.material);
    });

    /* Collapse the static detail inside each animated joint into one mesh per
       shared material. Limbs still pivot as groups, so the walk/aim animation
       is untouched while a street NPC drops from ~50 draw calls to a handful. */
    if (KC.mergeModelByMaterial) {
      for (const joint of [rig.chestGroup, rig.headPivot, rig.hips]) {
        if (joint) KC.mergeModelByMaterial(joint);
      }
    }

    /* Adapter aliases: pedestrian code animates head/torso/limb groups directly */
    rig.head = rig.headPivot;
    rig.torso = rig.chestGroup;
    rig.role = role;
    rig.heldProp = heldProp;
    rig.hitMeshes = [bodyProxy, headProxy].concat(limbProxies);
    rig.mats = mats;
    rig.civilian = true;
    if (KC.registerVisionCharacter) KC.registerVisionCharacter(rig.group);
    return rig;
  };

  /* Soldiers (allies, hostile infiltrators, cops) built on the same articulated
     rig the player and multiplayer peers use, so campaign NPCs are no longer the
     legacy proxy. Mirrors buildCivilianMesh's adapter contract. */
  KC.buildMilitaryMesh = function (opts = {}) {
    /* Civilian militia share the exact skeleton, carry pose and rig adapters as
       soldiers, but with street clothing instead of military kit. */
    if (opts.militia === true) {
      return KC.buildCivilianMesh({ ...opts, military: true });
    }
    const O = KC.CHAR_OPTIONS;
    const type = opts.type || 'ally';
    const isHostile = opts.team && opts.team !== PLAYER_TEAM && opts.team !== 'player';
    const pattern = opts.militaryPattern || (isHostile
      ? KC.pick(['desert', 'urban'])
      : 'woodland');

    const cfg = {
      callsign: '',
      skinIdx: opts.skinIdx != null ? opts.skinIdx : KC.randInt(0, O.skins.length - 1),
      hairStyle: 'cap',
      hairColorIdx: opts.hairColorIdx != null ? opts.hairColorIdx : KC.randInt(0, O.hairColors.length - 1),
      outfit: opts.outfit || 'tactical',
      shirtColorIdx: opts.shirtColorIdx != null ? opts.shirtColorIdx : KC.randInt(0, O.shirtColors.length - 1),
      accentColorIdx: opts.accentColorIdx != null ? opts.accentColorIdx : KC.randInt(0, O.accentColors.length - 1),
      pantsColorIdx: opts.pantsColorIdx != null ? opts.pantsColorIdx : KC.randInt(0, O.pantsColors.length - 1),
      accessory: 'none',
      militaryPattern: pattern,
      weaponLoadouts: opts.weaponLoadouts || {}
    };

    const rig = KC.buildCustomPersonMesh(cfg, { military: true, showNametag: false });

    /* Soldiers carry one long gun and a sidearm. Cop/thug actors keep the pistol
       so the street crime sim reads the same as before. */
    const sidearmOnly = type === 'cop' || type === 'thug';
    for (const weapon of [rig.shotgunMesh, rig.sniperMesh, rig.akMesh, rig.rpgMesh, rig.smgMesh, rig.lmgMesh, rig.dmrMesh, rig.muzzleFlash3P]) {
      if (weapon) rig.weaponAnchor.remove(weapon);
    }
    if (sidearmOnly) {
      if (rig.rifleMesh) rig.weaponAnchor.remove(rig.rifleMesh);
      if (rig.pistolMesh) rig.pistolMesh.visible = true;
      rig.gunGroup.visible = true;
    } else {
      if (rig.pistolMesh) rig.pistolMesh.visible = false;
      if (rig.rifleMesh) rig.rifleMesh.visible = true;
      rig.gunGroup.visible = true;
    }
    const heldProp = 'rifle';

    /* Hit volumes matching the old proxy interface (torso / head / limbs). */
    const proxyMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
    const bodyProxy = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6), proxyMat);
    bodyProxy.position.y = 1.05;
    bodyProxy.userData.part = 'torso';
    rig.group.add(bodyProxy);
    const headProxy = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), proxyMat);
    headProxy.position.y = 1.72;
    headProxy.userData.part = 'head';
    rig.group.add(headProxy);
    const limbProxies = [];
    for (const [lx, ly, lz] of [[-0.32, 1.05, 0], [0.32, 1.05, 0], [-0.14, 0.45, 0], [0.14, 0.45, 0]]) {
      const lp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 4), proxyMat);
      lp.position.set(lx, ly, lz);
      lp.userData.part = 'limb';
      rig.group.add(lp);
      limbProxies.push(lp);
    }

    /* Share materials across the squad, then collapse static joint detail. */
    rig.group.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      if (o === bodyProxy || o === headProxy || limbProxies.includes(o)) return;
      o.material = shareCivilianMaterial(o.material);
    });

    const mats = [];
    rig.group.traverse((o) => {
      if (!o.isMesh || !o.material || o === bodyProxy || o === headProxy || limbProxies.includes(o)) return;
      if (o.material.isMeshStandardMaterial && mats.indexOf(o.material) < 0) mats.push(o.material);
    });

    if (KC.mergeModelByMaterial) {
      for (const joint of [rig.chestGroup, rig.headPivot, rig.hips]) {
        if (joint) KC.mergeModelByMaterial(joint);
      }
    }

    /* Adapter aliases: NPC animation drives head/torso/limb groups directly. */
    rig.head = rig.headPivot;
    rig.torso = rig.chestGroup;
    rig.role = opts.role || type;
    rig.heldProp = heldProp;
    rig.hitMeshes = [bodyProxy, headProxy].concat(limbProxies);
    rig.mats = mats;
    rig.civilian = false;
    rig.military = true;
    if (KC.registerVisionCharacter) KC.registerVisionCharacter(rig.group);
    return rig;
  };

  /* Render a 2D low-poly preview card of the customized character */
  KC.drawCharPreviewCanvas = function (canvas, cfg = KC.charConfig) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const O = KC.CHAR_OPTIONS;
    const skin = (O.skins[cfg.skinIdx] || O.skins[0]).css;
    const hair = (O.hairColors[cfg.hairColorIdx] || O.hairColors[0]).css;
    const shirt = (O.shirtColors[cfg.shirtColorIdx] || O.shirtColors[0]).css;
    const accent = (O.accentColors[cfg.accentColorIdx] || O.accentColors[0]).css;
    const pants = (O.pantsColors[cfg.pantsColorIdx] || O.pantsColors[0]).css;

    ctx.clearRect(0, 0, W, H);
    const bg = ctx.createRadialGradient(W / 2, H * 0.42, 10, W / 2, H * 0.5, W * 0.65);
    bg.addColorStop(0, '#1d2230');
    bg.addColorStop(1, '#09090d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    /* Grid floor lines */
    ctx.strokeStyle = 'rgba(255,177,59,0.16)';
    ctx.lineWidth = 1;
    for (let x = 20; x < W; x += 28) {
      ctx.beginPath(); ctx.moveTo(x, H - 46); ctx.lineTo(x, H); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, H - 46); ctx.lineTo(W, H - 46); ctx.stroke();

    const cx = W / 2;
    /* Shadow */
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(cx, H - 28, 44, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    /* Legs & Shoes */
    ctx.fillStyle = pants;
    ctx.fillRect(cx - 26, H - 102, 22, 62);
    ctx.fillRect(cx + 4, H - 102, 22, 62);
    ctx.fillStyle = accent;
    ctx.fillRect(cx - 28, H - 42, 25, 13);
    ctx.fillRect(cx + 4, H - 42, 25, 13);

    /* Backpack (behind torso) */
    if (cfg.accessory === 'backpack') {
      ctx.fillStyle = '#181a22';
      ctx.fillRect(cx - 38, H - 176, 76, 58);
    }

    /* Arms */
    ctx.fillStyle = shirt;
    ctx.fillRect(cx - 48, H - 178, 17, 64);
    ctx.fillRect(cx + 31, H - 178, 17, 64);
    ctx.fillStyle = skin;
    ctx.fillRect(cx - 48, H - 118, 17, 14);
    ctx.fillRect(cx + 31, H - 118, 17, 14);

    /* Torso */
    ctx.fillStyle = shirt;
    ctx.fillRect(cx - 30, H - 182, 60, 82);

    /* Outfit overlays */
    if (cfg.outfit === 'jacket') {
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 4, H - 182, 8, 82);
      ctx.fillRect(cx - 30, H - 184, 60, 10);
    } else if (cfg.outfit === 'kc_jersey') {
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 30, H - 168, 60, 8);
      ctx.font = '700 28px Anton, Impact, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('15', cx, H - 130);
    } else if (cfg.outfit === 'tactical') {
      ctx.fillStyle = '#161820';
      ctx.fillRect(cx - 28, H - 174, 56, 62);
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 20, H - 142, 40, 16);
    } else if (cfg.outfit === 'suit') {
      ctx.fillStyle = '#f2e8d5';
      ctx.fillRect(cx - 10, H - 182, 20, 56);
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 3, H - 180, 6, 52);
    } else if (cfg.outfit === 'hoodie') {
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 20, H - 130, 40, 22);
    }

    if (cfg.accessory === 'chain') {
      ctx.strokeStyle = '#ffd15c';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, H - 176, 15, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }

    /* Head */
    ctx.fillStyle = skin;
    ctx.fillRect(cx - 22, H - 234, 44, 46);

    /* Eyes */
    ctx.fillStyle = '#111217';
    ctx.fillRect(cx - 13, H - 216, 7, 8);
    ctx.fillRect(cx + 6, H - 216, 7, 8);

    /* Shades / Bandana */
    if (cfg.accessory === 'shades') {
      ctx.fillStyle = '#0e1015';
      ctx.fillRect(cx - 23, H - 219, 46, 13);
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 23, H - 219, 46, 2);
    } else if (cfg.accessory === 'bandana') {
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 23, H - 204, 46, 18);
    }

    /* Hair / Headgear */
    if (cfg.hairStyle === 'fade') {
      ctx.fillStyle = hair;
      ctx.fillRect(cx - 23, H - 244, 46, 14);
    } else if (cfg.hairStyle === 'cap') {
      ctx.fillStyle = hair;
      ctx.fillRect(cx - 24, H - 247, 48, 16);
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 24, H - 234, 56, 5);
    } else if (cfg.hairStyle === 'beanie') {
      ctx.fillStyle = hair;
      ctx.fillRect(cx - 25, H - 252, 50, 20);
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 26, H - 236, 52, 6);
    } else if (cfg.hairStyle === 'cowboy') {
      ctx.fillStyle = hair;
      ctx.fillRect(cx - 38, H - 236, 76, 6);
      ctx.fillRect(cx - 22, H - 254, 44, 18);
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 22, H - 240, 44, 4);
    } else if (cfg.hairStyle === 'afro') {
      ctx.fillStyle = hair;
      ctx.fillRect(cx - 32, H - 258, 64, 30);
    } else if (cfg.hairStyle === 'visor') {
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 25, H - 236, 54, 7);
    } else if (cfg.hairStyle === 'hood') {
      ctx.strokeStyle = hair;
      ctx.lineWidth = 7;
      ctx.strokeRect(cx - 25, H - 238, 50, 52);
    }

    /* Callsign badge */
    ctx.fillStyle = 'rgba(11,10,14,0.82)';
    ctx.fillRect(12, 12, W - 24, 26);
    ctx.strokeStyle = 'rgba(255,177,59,0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(12, 12, W - 24, 26);
    ctx.fillStyle = '#ffb13b';
    ctx.font = '700 13px Rajdhani, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText((cfg.callsign || 'Rookie').toUpperCase(), cx, 29);
  };

  /* ============================================================
     Multiplayer Session & Proximity Voice Chat Engine (45m Range)
     ============================================================ */
  const VOICE_MAX_RANGE = 45;
  const VOICE_REF_RANGE = 5;
  const PUBLIC_LOBBY_PEER_ID = 'polygone-kc-lobby-v1';

  class MultiplayerManager {
    constructor() {
      this.clientId = 'p_' + Math.random().toString(36).slice(2, 9);
      this.roomCode = this._readUrlRoom() || 'POLYGONE-26';
      this.connected = false;
      this.transportName = 'LOCAL MESH';
      this.ws = null;
      this.bc = null;
      /* Serverless Global WebRTC P2P Room Mesh (PeerJS + Google STUN) */
      this.rtcPeer = null;
      this.rtcIsHost = false;
      this.rtcConnections = new Map();
      this.rtcReady = false;
      this.lanUrls = [];
      this.peers = new Map();
      this.session = null;
      this.sessionHost = false;
      this.sessionTeam = 'blue';
      this.sessionHeartbeat = 0;
      this.peerSessions = new Map();
      this.serverSessions = new Map();
      this.onSessionsUpdated = null;
      this.lobbyPeer = null;
      this.lobbyConn = null;
      this.lobbyConnections = new Set();
      this.lobbyIsHost = false;
      this.lobbyConnecting = false;
      this.lobbyRetryTimer = null;
      this.syncTimer = 0;

      /* Voice Chat state */
      this.voiceMode = 'ptt';
      this.pttActive = false;
      this.micStream = null;
      this.micProcessor = null;
      this.micLevel = 0;
      this.synthVoiceTimer = 0;
      this.nearbySpeakers = [];

      window.addEventListener('pagehide', () => this._sendLeaveNotice());
    }

    _readUrlRoom() {
      try {
        const params = new URLSearchParams(window.location.search);
        const r = params.get('room');
        if (r && r.trim()) return r.trim().toUpperCase().slice(0, 12);
      } catch (e) {}
      return null;
    }

    _syncUrlRoom() {
      try {
        if (window.history && window.history.replaceState && location.protocol !== 'file:') {
          const u = new URL(window.location.href);
          u.searchParams.set('room', this.roomCode);
          if (this.session && this.session.mode === 'bf' && this.session.map) u.searchParams.set('map', this.session.map);
          else u.searchParams.delete('map');
          window.history.replaceState({}, '', u.toString());
        }
      } catch (e) {}
    }

    getInviteUrl() {
      try {
        const u = new URL(window.location.href);
        u.searchParams.set('room', this.roomCode);
        if (this.session && this.session.mode === 'bf' && this.session.map) u.searchParams.set('map', this.session.map);
        else u.searchParams.delete('map');
        return u.toString();
      } catch (e) {
        return location.origin + '/?room=' + encodeURIComponent(this.roomCode);
      }
    }

    async copyInviteLink() {
      const url = this.getInviteUrl();
      this._syncUrlRoom();
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(url);
          return { ok: true, url };
        }
      } catch (e) {}
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        return { ok: true, url };
      } catch (e) {
        return { ok: false, url };
      }
    }

    init(scene, soundEngine) {
      this.scene = scene;
      this.sound = soundEngine;
      this._syncUrlRoom();

      if (typeof BroadcastChannel !== 'undefined') {
        try {
          this.bc = new BroadcastChannel('polygone_mp_session');
          this.bc.onmessage = (ev) => this._onMessage(ev.data);
          this.connected = true;
        } catch (e) {}
      }

      this._connectWebSocket();
      this._fetchHostInfo();
      this._connectWebRTCRoom();
      this._connectSessionLobby();
      this.updateSessionUI();
    }

    _isStaticHost() {
      const h = (location.hostname || '').toLowerCase();
      return (
        h.endsWith('.github.io') ||
        h.endsWith('.pages.dev') ||
        h.endsWith('.netlify.app') ||
        h.endsWith('.vercel.app') ||
        h.endsWith('.itch.zone')
      );
    }

    _fetchHostInfo() {
      if (typeof fetch === 'undefined' || location.protocol === 'file:' || this._isStaticHost()) return;
      fetch('/api/host-info')
        .then((r) => (r.ok ? r.json() : null))
        .then((info) => {
          if (info && Array.isArray(info.lanIps) && info.lanIps.length) {
            this.lanUrls = info.lanIps.map((ip) => 'http://' + ip + ':' + (info.port || 8080) + '/?room=' + encodeURIComponent(this.roomCode));
            this.updateSessionUI();
          }
        })
        .catch(() => {});
    }

    _sessionApiUrl() {
      if (location.protocol === 'file:') return null;
      const customWs = new URLSearchParams(window.location.search).get('ws');
      if (customWs) {
        try {
          const api = new URL(customWs);
          api.protocol = api.protocol === 'wss:' ? 'https:' : 'http:';
          api.pathname = '/api/sessions';
          api.search = '';
          api.hash = '';
          return api.toString();
        } catch (e) {
          return null;
        }
      }
      return this._isStaticHost() ? null : '/api/sessions';
    }

    listSessions(mode) {
      const sessions = new Map([...this.peerSessions, ...this.serverSessions]);
      return Array.from(sessions.values())
        .filter((session) => session && (!mode || session.mode === mode))
        .sort((a, b) => b.players - a.players || a.name.localeCompare(b.name));
    }

    async refreshSessions(mode) {
      const apiUrl = this._sessionApiUrl();
      if (!apiUrl || typeof fetch === 'undefined') {
        this._notifySessionsUpdated(mode);
        return this.listSessions(mode);
      }
      const url = new URL(apiUrl, location.href);
      if (mode) url.searchParams.set('mode', mode);
      try {
        const response = await fetch(url.toString(), { cache: 'no-store' });
        if (!response.ok) throw new Error('Session directory returned HTTP ' + response.status);
        const result = await response.json();
        this.serverSessions.clear();
        for (const session of Array.isArray(result.sessions) ? result.sessions : []) {
          if (session && session.room && session.name && (session.mode === 'bf' || session.mode === 'gtb')) {
            this.serverSessions.set(session.room, session);
          }
        }
        this.discoveryError = '';
      } catch (error) {
        this.discoveryError = error.message || 'Session directory unavailable';
      }
      this._notifySessionsUpdated(mode);
      return this.listSessions(mode);
    }

    _notifySessionsUpdated(mode) {
      if (typeof this.onSessionsUpdated === 'function') {
        this.onSessionsUpdated(this.listSessions(mode), this.discoveryError || '');
      }
    }

    async _connectSessionLobby() {
      if (this.lobbyConnecting || (this.lobbyPeer && !this.lobbyPeer.destroyed)) return;
      this.lobbyConnecting = true;
      const loaded = await this._ensurePeerJSLoaded();
      if (!loaded || typeof window.Peer !== 'function') {
        this.lobbyConnecting = false;
        return;
      }
      const peerConfig = {
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' }
          ]
        }
      };
      let candidate;
      try {
        candidate = new window.Peer(PUBLIC_LOBBY_PEER_ID, peerConfig);
      } catch (error) {
        this.lobbyConnecting = false;
        this._scheduleLobbyReconnect();
        return;
      }
      this.lobbyPeer = candidate;
      let opened = false;
      candidate.on('open', () => {
        opened = true;
        this.lobbyIsHost = true;
        this.lobbyConnecting = false;
        this._prunePeerSessions();
        this._announceSessionToLobby();
        this._notifySessionsUpdated();
      });
      candidate.on('connection', (conn) => this._wireLobbyConnection(conn, true));
      candidate.on('error', (error) => {
        if (!opened && error && error.type === 'unavailable-id') {
          try { candidate.destroy(); } catch (e) {}
          if (this.lobbyPeer === candidate) this.lobbyPeer = null;
          this._connectToSessionLobby(peerConfig);
        } else {
          this.lobbyConnecting = false;
          this._scheduleLobbyReconnect();
        }
      });
      candidate.on('close', () => {
        if (this.lobbyPeer !== candidate) return;
        this.lobbyPeer = null;
        this.lobbyIsHost = false;
        this.lobbyConnecting = false;
        this._scheduleLobbyReconnect();
      });
    }

    _connectToSessionLobby(peerConfig) {
      let peer;
      try {
        peer = new window.Peer(undefined, peerConfig);
      } catch (error) {
        this.lobbyConnecting = false;
        this._scheduleLobbyReconnect();
        return;
      }
      this.lobbyPeer = peer;
      this.lobbyIsHost = false;
      peer.on('open', () => {
        this.lobbyConnecting = false;
        const conn = peer.connect(PUBLIC_LOBBY_PEER_ID, { reliable: true });
        this.lobbyConn = conn;
        this._wireLobbyConnection(conn, false);
      });
      peer.on('error', () => {
        this.lobbyConnecting = false;
        this._scheduleLobbyReconnect();
      });
      peer.on('close', () => {
        if (this.lobbyPeer !== peer) return;
        this.lobbyPeer = null;
        this.lobbyConn = null;
        this.lobbyConnecting = false;
        this._scheduleLobbyReconnect();
      });
    }

    _wireLobbyConnection(conn, hosted) {
      if (!conn) return;
      if (hosted) this.lobbyConnections.add(conn);
      conn.on('open', () => {
        if (!hosted) {
          this.lobbyConn = conn;
          try { conn.send({ type: 'lobby_list_request' }); } catch (e) {}
          this._announceSessionToLobby();
        }
      });
      conn.on('data', (data) => {
        let message = data;
        if (typeof data === 'string') {
          try { message = JSON.parse(data); } catch (e) { return; }
        }
        if (hosted) this._handleHostedLobbyMessage(message, conn);
        else this._handleLobbySnapshot(message);
      });
      conn.on('close', () => {
        if (hosted) this.lobbyConnections.delete(conn);
        else if (this.lobbyConn === conn) {
          this.lobbyConn = null;
          const peer = this.lobbyPeer;
          this.lobbyPeer = null;
          this.lobbyIsHost = false;
          if (peer) { try { peer.destroy(); } catch (e) {} }
          this._scheduleLobbyReconnect();
        }
      });
      conn.on('error', () => {
        if (hosted) this.lobbyConnections.delete(conn);
        else this._scheduleLobbyReconnect();
      });
    }

    _handleHostedLobbyMessage(message, conn) {
      if (!message || typeof message !== 'object') return;
      if (message.type === 'lobby_list_request') {
        this._prunePeerSessions();
        try { conn.send({ type: 'lobby_sessions', sessions: Array.from(this.peerSessions.values()) }); } catch (e) {}
      } else if (message.type === 'lobby_session_announce') {
        this._acceptPeerSession(message.session);
        this._broadcastLobbySessions();
      } else if (message.type === 'lobby_session_remove') {
        const session = this.peerSessions.get(message.room);
        if (session && session.ownerId === message.ownerId) {
          this.peerSessions.delete(message.room);
          this._broadcastLobbySessions();
        }
      }
    }

    _handleLobbySnapshot(message) {
      if (!message || message.type !== 'lobby_sessions' || !Array.isArray(message.sessions)) return;
      this.peerSessions.clear();
      for (const session of message.sessions) this._acceptPeerSession(session);
      this._notifySessionsUpdated();
    }

    _acceptPeerSession(session) {
      if (!session || typeof session !== 'object') return;
      const room = String(session.room || '').toUpperCase().slice(0, 12);
      const name = String(session.name || '').trim().slice(0, 32);
      if (!room || !name || (session.mode !== 'bf' && session.mode !== 'gtb')) return;
      const teams = session.teams || {};
      const validMpModes = ['tdm', 'ctf', 'conquest', 'base_defense'];
      const mpMode = validMpModes.includes(session.mpMode) ? session.mpMode : 'conquest';
      this.peerSessions.set(room, {
        room,
        name,
        mode: session.mode,
        mpMode,
        map: session.map || null,
        host: String(session.host || 'PLAYER').slice(0, 14),
        ownerId: String(session.ownerId || ''),
        teams: {
          blue: Math.max(0, Number(teams.blue) || 0),
          red: Math.max(0, Number(teams.red) || 0)
        },
        players: Math.max(1, Number(session.players) || 1),
        updatedAt: Number(session.updatedAt) || Date.now()
      });
    }

    _prunePeerSessions() {
      const cutoff = Date.now() - 25000;
      for (const [room, session] of this.peerSessions.entries()) {
        if (session.updatedAt < cutoff) this.peerSessions.delete(room);
      }
    }

    _broadcastLobbySessions() {
      this._prunePeerSessions();
      const payload = { type: 'lobby_sessions', sessions: Array.from(this.peerSessions.values()) };
      for (const conn of this.lobbyConnections) {
        if (conn.open) {
          try { conn.send(payload); } catch (e) {}
        }
      }
      this._notifySessionsUpdated();
    }

    _scheduleLobbyReconnect() {
      if (this.lobbyRetryTimer) return;
      this.lobbyRetryTimer = setTimeout(() => {
        this.lobbyRetryTimer = null;
        if (this.lobbyPeer && !this.lobbyPeer.destroyed) {
          try { this.lobbyPeer.destroy(); } catch (e) {}
        }
        this.lobbyPeer = null;
        this.lobbyConn = null;
        this.lobbyIsHost = false;
        this.lobbyConnecting = false;
        this._connectSessionLobby();
      }, 5000);
    }

    _sessionTeamCounts() {
      const teams = { blue: 0, red: 0 };
      if (this.sessionTeam === 'red') teams.red++;
      else teams.blue++;
      for (const peer of this.peers.values()) {
        if (peer.team === 'red') teams.red++;
        else teams.blue++;
      }
      return teams;
    }

    _announceSessionToLobby() {
      if (!this.session || !this.sessionHost) return;
      const announcement = {
        ...this.session,
        host: KC.charConfig.callsign || 'PLAYER',
        teams: this._sessionTeamCounts(),
        players: this.peers.size + 1,
        updatedAt: Date.now()
      };
      if (this.lobbyIsHost) {
        this._acceptPeerSession(announcement);
        this._broadcastLobbySessions();
      } else if (this.lobbyConn && this.lobbyConn.open) {
        try { this.lobbyConn.send({ type: 'lobby_session_announce', session: announcement }); } catch (e) {}
      }
    }

    _publishSession() {
      if (!this.session || !this.sessionHost) return;
      const session = {
        ...this.session,
        host: KC.charConfig.callsign || 'PLAYER',
        teams: this._sessionTeamCounts(),
        players: this.peers.size + 1,
        updatedAt: Date.now()
      };
      this._send({
        type: this.sessionAnnounced ? 'session_heartbeat' : 'session_create',
        session
      });
      this.sessionAnnounced = true;
      this.session = { ...this.session, teams: session.teams, players: session.players, updatedAt: session.updatedAt };
      this._announceSessionToLobby();
      this.sessionHeartbeat = 0;
    }

    _sendLeaveNotice() {
      if (!this.roomCode) return;
      this._send({ type: 'leave', char: KC.charConfig });
      if (this.sessionHost && this.session) {
        this._send({ type: 'session_end', session: this.session });
        if (this.lobbyConn && this.lobbyConn.open) {
          try {
            this.lobbyConn.send({
              type: 'lobby_session_remove',
              room: this.session.room,
              ownerId: this.clientId
            });
          } catch (e) {}
        } else if (this.lobbyIsHost) {
          this.peerSessions.delete(this.session.room);
          this._broadcastLobbySessions();
        }
      }
    }

    _refreshTransportBadge() {
      const hasWs = !!(this.ws && this.ws.readyState === 1);
      const hasRtc = this.rtcReady;
      const isGhPages = (location.hostname || '').toLowerCase().endsWith('.github.io');
      if (hasWs && hasRtc) {
        this.transportName = 'LIVE SERVER + GLOBAL P2P';
      } else if (hasWs) {
        this.transportName = 'LIVE SERVER';
      } else if (hasRtc) {
        this.transportName = isGhPages ? 'GITHUB PAGES P2P MESH' : (this.rtcIsHost ? 'GLOBAL P2P HOST' : 'GLOBAL P2P MESH');
      } else {
        this.transportName = 'LOCAL MESH';
      }
    }

    _connectWebSocket() {
      if (typeof WebSocket === 'undefined' || location.protocol === 'file:') return;
      try {
        const params = new URLSearchParams(window.location.search);
        const customWs = params.get('ws');
        if (!customWs && this._isStaticHost()) return;
        const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = customWs
          ? (customWs + (customWs.includes('?') ? '&' : '?') + 'room=' + encodeURIComponent(this.roomCode))
          : (proto + '//' + location.host + '/ws?room=' + encodeURIComponent(this.roomCode));
        const ws = new WebSocket(url);
        ws.onopen = () => {
          this.ws = ws;
          this.connected = true;
          this._refreshTransportBadge();
          this._send({
            type: 'join',
            id: this.clientId,
            room: this.roomCode,
            char: KC.charConfig,
            team: this.sessionTeam,
            gameMode: this.session && this.session.mode,
            map: this.session && this.session.map,
            sessionName: this.session && this.session.name
          });
          if (this.sessionHost) this._publishSession();
          this.updateSessionUI();
        };
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            this._onMessage(msg);
          } catch (e) {}
        };
        ws.onclose = () => {
          if (this.ws === ws) {
            this.ws = null;
            this._refreshTransportBadge();
            this.updateSessionUI();
          }
        };
        ws.onerror = () => {};
      } catch (e) {}
    }

    /* Serverless Global WebRTC P2P Room Mesh (Works on GitHub Pages, Netlify, Cloudflare Pages & anywhere!) */
    _ensurePeerJSLoaded() {
      if (typeof window.Peer === 'function') return Promise.resolve(true);
      if (this._peerJsPromise) return this._peerJsPromise;
      this._peerJsPromise = new Promise((resolve) => {
        try {
          const s = document.createElement('script');
          s.src = 'vendor/peerjs.min.js';
          s.async = true;
          const timer = setTimeout(() => resolve(false), 4500);
          s.onload = () => { clearTimeout(timer); resolve(typeof window.Peer === 'function'); };
          s.onerror = () => { clearTimeout(timer); resolve(false); };
          document.head.appendChild(s);
        } catch (e) {
          resolve(false);
        }
      });
      return this._peerJsPromise;
    }

    _roomSlotPeerId(slot = 0) {
      const safe = this.roomCode.replace(/[^A-Z0-9_-]/gi, '').toUpperCase() || 'KC2026';
      return 'polygone-kc-' + safe + '-s' + slot;
    }

    _closeWebRTC() {
      if (this._rtcMeshInterval) {
        clearInterval(this._rtcMeshInterval);
        this._rtcMeshInterval = null;
      }
      for (const conn of this.rtcConnections.values()) {
        try { conn.close(); } catch (e) {}
      }
      this.rtcConnections.clear();
      if (this.rtcPeer) {
        try { this.rtcPeer.destroy(); } catch (e) {}
        this.rtcPeer = null;
      }
      this.rtcReady = false;
      this.rtcIsHost = false;
      this.rtcSlot = -1;
    }

    async _connectWebRTCRoom() {
      this._closeWebRTC();
      const loaded = await this._ensurePeerJSLoaded();
      if (!loaded || typeof window.Peer !== 'function') return;

      const MAX_SLOTS = 6;
      const targetRoom = this.roomCode;
      const peerConfig = {
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun2.l.google.com:19302' }
          ]
        }
      };

      const wireConn = (conn) => {
        if (!conn) return;
        conn.on('open', () => {
          this.rtcConnections.set(conn.peer, conn);
          this.rtcReady = true;
          this.connected = true;
          this._refreshTransportBadge();
          this.updateSessionUI();
          try {
            conn.send({
              type: 'join',
              id: this.clientId,
              room: this.roomCode,
              char: KC.charConfig,
              team: this.sessionTeam,
              gameMode: this.session && this.session.mode,
              sessionName: this.session && this.session.name
            });
            if (this.sessionHost) this._publishSession();
          } catch (e) {}
        });
        conn.on('data', (data) => {
          try {
            const msg = typeof data === 'string' ? JSON.parse(data) : data;
            if (this.rtcIsHost && msg && msg.id !== this.clientId && !msg._relayed) {
              const relayMsg = { ...msg, _relayed: true };
              for (const [pid, otherConn] of this.rtcConnections.entries()) {
                if (pid !== conn.peer && otherConn.open) {
                  try { otherConn.send(relayMsg); } catch (e) {}
                }
              }
            }
            this._onMessage(msg);
          } catch (e) {}
        });
        conn.on('close', () => {
          this.rtcConnections.delete(conn.peer);
          this.updateSessionUI();
        });
        conn.on('error', () => {
          this.rtcConnections.delete(conn.peer);
        });
      };

      const connectToOtherSlots = (myPeer, mySlot) => {
        if (!myPeer || myPeer.destroyed || this.roomCode !== targetRoom) return;
        for (let s = 0; s < MAX_SLOTS; s++) {
          if (s === mySlot) continue;
          const targetId = this._roomSlotPeerId(s);
          if (this.rtcConnections.has(targetId)) continue;
          try {
            const conn = myPeer.connect(targetId, { reliable: false });
            wireConn(conn);
          } catch (e) {}
        }
      };

      const tryClaimSlot = (slotIdx) => {
        if (this.roomCode !== targetRoom) return;
        if (slotIdx >= MAX_SLOTS) {
          /* All 6 primary slots occupied -> join as overflow client connected to slot 0 & 1 */
          const overflowPeer = new window.Peer(undefined, peerConfig);
          this.rtcPeer = overflowPeer;
          this.rtcIsHost = false;
          this.rtcSlot = slotIdx;
          overflowPeer.on('open', () => {
            this.rtcReady = true;
            this.connected = true;
            this._refreshTransportBadge();
            this.updateSessionUI();
            connectToOtherSlots(overflowPeer, -1);
          });
          overflowPeer.on('connection', (conn) => wireConn(conn));
          overflowPeer.on('error', () => {});
          return;
        }

        const slotPeerId = this._roomSlotPeerId(slotIdx);
        const candidate = new window.Peer(slotPeerId, peerConfig);
        let opened = false;

        candidate.on('open', () => {
          opened = true;
          this.rtcPeer = candidate;
          this.rtcSlot = slotIdx;
          this.rtcIsHost = slotIdx === 0;
          this.rtcReady = true;
          this.connected = true;
          this._refreshTransportBadge();
          this.updateSessionUI();
          /* Connect to all prior slots (0 .. slotIdx - 1) immediately */
          for (let prev = 0; prev < slotIdx; prev++) {
            try {
              const conn = candidate.connect(this._roomSlotPeerId(prev), { reliable: false });
              wireConn(conn);
            } catch (e) {}
          }
        });
        candidate.on('connection', (conn) => wireConn(conn));
        candidate.on('error', (err) => {
          if (!opened && err && err.type === 'unavailable-id') {
            try { candidate.destroy(); } catch (e) {}
            tryClaimSlot(slotIdx + 1);
          }
        });
      };

      try {
        tryClaimSlot(0);
      } catch (e) {}
    }

    _clearRemotePeers() {
      for (const peer of this.peers.values()) {
        if (peer.rig && peer.rig.group) {
          this.scene.remove(peer.rig.group);
          KC.disposeCharacterRig(peer.rig);
        }
      }
      this.peers.clear();
    }

    _endSessionListing() {
      if (this.sessionHost && this.session) {
        this._send({ type: 'session_end', session: this.session });
        const remove = {
          type: 'lobby_session_remove',
          room: this.session.room,
          ownerId: this.clientId
        };
        if (this.lobbyIsHost) {
          this.peerSessions.delete(this.session.room);
          this._broadcastLobbySessions();
        } else if (this.lobbyConn && this.lobbyConn.open) {
          try { this.lobbyConn.send(remove); } catch (e) {}
        }
      }
      this.session = null;
      this.sessionHost = false;
      this.sessionAnnounced = false;
      this.sessionHeartbeat = 0;
    }

    leaveSession() {
      this._send({ type: 'leave', char: KC.charConfig });
      this._endSessionListing();
      if (this.ws) {
        try { this.ws.close(); } catch (e) {}
        this.ws = null;
      }
      this._closeWebRTC();
      this._clearRemotePeers();
      this.roomCode = 'POLYGONE-26';
      this.sessionTeam = 'blue';
      this._syncUrlRoom();
      this.connected = !!this.bc;
      this._refreshTransportBadge();
      this.updateSessionUI();
    }

    _makeRoomCode(name) {
      const prefix = name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'KC';
      return (prefix + '-' + Math.random().toString(36).slice(2, 6).toUpperCase()).slice(0, 12);
    }

    hostSession(name, mode, team = 'blue', mapId = null, mpMode = 'conquest') {
      this.leaveSession();
      const sessionName = String(name || '').trim().slice(0, 32);
      if (!sessionName) throw new Error('Enter a session name before starting.');
      if (mode !== 'bf' && mode !== 'gtb') throw new Error('Select a valid game mode.');
      const room = this._makeRoomCode(sessionName);
      this.sessionTeam = team === 'red' ? 'red' : 'blue';
      this.session = {
        name: sessionName,
        mode,
        mpMode: mpMode || 'conquest',
        map: mapId || (mode === 'bf' ? ((window.KC && KC.DEFAULT_BF_MAP) || 'heartland') : 'gtb'),
        room,
        ownerId: this.clientId,
        host: KC.charConfig.callsign || 'PLAYER',
        teams: { blue: this.sessionTeam === 'blue' ? 1 : 0, red: this.sessionTeam === 'red' ? 1 : 0 },
        players: 1,
        updatedAt: Date.now()
      };
      this.sessionHost = true;
      this.joinRoom(room, { preserveSession: true });
      this._publishSession();
      return this.session;
    }

    joinSession(session, team = 'blue') {
      if (!session || !session.room || !session.name || (session.mode !== 'bf' && session.mode !== 'gtb')) {
        throw new Error('That session is no longer available.');
      }
      this.leaveSession();
      this.sessionTeam = team === 'red' ? 'red' : 'blue';
      this.session = { ...session };
      this.sessionHost = false;
      /* Match the host's map & multiplayer game mode before the match starts */
      const targetMap = session.map || (session.mode === 'gtb' ? 'gtb' : 'heartland');
      if (window.POLYGONE && window.POLYGONE.selectMultiplayerMap) {
        window.POLYGONE.selectMultiplayerMap(targetMap);
      } else if (session.mode === 'bf' && session.map && window.POLYGONE && window.POLYGONE.applyBfMap) {
        window.POLYGONE.applyBfMap(session.map);
      }
      if (session.mpMode && window.POLYGONE && window.POLYGONE.setMpMode) {
        window.POLYGONE.setMpMode(session.mpMode);
      }
      this.joinRoom(session.room, { preserveSession: true });
      this._send({
        type: 'join',
        char: KC.charConfig,
        team: this.sessionTeam,
        gameMode: session.mode,
        mpMode: session.mpMode || 'conquest',
        map: session.map || null,
        sessionName: session.name
      });
      return session;
    }

    joinRoom(code, options = {}) {
      const cleaned = (code || 'POLYGONE-26').trim().toUpperCase().slice(0, 12) || 'POLYGONE-26';
      if (!options.preserveSession && (cleaned !== this.roomCode || this.session)) {
        this._send({ type: 'leave', char: KC.charConfig });
        this._endSessionListing();
      }
      this.roomCode = cleaned;
      this._syncUrlRoom();
      this._clearRemotePeers();
      this._closeWebRTC();
      if (this.ws) {
        try { this.ws.close(); } catch (e) {}
        this.ws = null;
      }
      this._connectWebSocket();
      this._fetchHostInfo();
      this._connectWebRTCRoom();
      this._send({
        type: 'join',
        char: KC.charConfig,
        team: this.sessionTeam,
        gameMode: this.session && this.session.mode,
        map: this.session && this.session.map,
        sessionName: this.session && this.session.name
      });
      this.updateSessionUI();
    }

    _send(payload) {
      payload.room = this.roomCode;
      payload.id = this.clientId;
      if (this.bc) {
        try { this.bc.postMessage(payload); } catch (e) {}
      }
      if (this.ws && this.ws.readyState === 1) {
        try { this.ws.send(JSON.stringify(payload)); } catch (e) {}
      }
      for (const conn of this.rtcConnections.values()) {
        if (conn && conn.open) {
          try { conn.send(payload); } catch (e) {}
        }
      }
    }

    broadcastShot(from, to, color = 0xffd08a) {
      this._send({
        type: 'shot',
        from: [from.x, from.y, from.z],
        to: [to.x, to.y, to.z],
        color
      });
    }

    broadcastWeaponFire() {
      this._send({ type: 'weapon_fire' });
    }

    broadcastPlayerHit(targetId, damage, zone, weaponName, distance, penetrated = false) {
      if (!targetId) return;
      this._send({
        type: 'player_hit',
        targetId,
        damage,
        zone,
        weaponName,
        distance,
        penetrated: !!penetrated
      });
    }

    broadcastWorldSettings(settings) {
      this._send({
        type: 'world_settings',
        settings
      });
    }

    /* Host's theatre choice: late joiners and reconnecting peers rebuild to match */
    broadcastMap(mapId) {
      if (!mapId) return;
      this._send({
        type: 'map_apply',
        map: mapId
      });
    }

    _onMessage(msg) {
      if (!msg || msg.id === this.clientId || msg.room !== this.roomCode) return;

      if (msg.type === 'leave') {
        this._removePeer(msg.id);
        return;
      }

      if (msg.type === 'session_end') {
        if (this.session && msg.id === this.session.ownerId && !this.sessionHost) {
          const endedName = this.session.name;
          this.session = null;
          this._notify('SESSION', endedName + ' HAS ENDED');
        }
        return;
      }

      if (msg.type === 'map_apply' && msg.map && window.POLYGONE && window.POLYGONE.applyBfMap) {
        if (this.session) this.session.map = msg.map;
        window.POLYGONE.applyBfMap(msg.map);
        return;
      }

      if (msg.type === 'world_settings' && msg.settings && window.POLYGONE && window.POLYGONE.applyWorldSettings) {
        window.POLYGONE.applyWorldSettings(msg.settings, false);
        return;
      }

      if (msg.type === 'state' || msg.type === 'join') {
        let peer = this.peers.get(msg.id);
        if (this.sessionHost && (msg.type === 'join' || !peer) && window.POLYGONE && window.POLYGONE.worldSettings) {
          this.broadcastWorldSettings(window.POLYGONE.worldSettings);
          if (this.session && this.session.mode === 'bf') this.broadcastMap(this.session.map);
        }
        if (!peer) {
          const cfg = msg.char || DEFAULT_CHAR;
          const military = msg.gameMode === 'bf' || (!msg.gameMode && this.session && this.session.mode === 'bf');
          const defaultAttachments = Array.isArray(msg.defaultAttachments)
            ? KC.WEAPON_ATTACHMENTS.filter(item => msg.defaultAttachments.includes(item)) : [];
          const rig = KC.buildCustomPersonMesh(cfg, { showNametag: true, military, defaultAttachments });
          rig.group.position.set(msg.x || 0, msg.y || 0.14, msg.z || 0);
          this.scene.add(rig.group);
          peer = {
            id: msg.id,
            room: msg.room,
            char: cfg,
            rig,
            x: msg.x || 0,
            y: msg.y || 0.14,
            z: msg.z || 0,
            targetX: msg.x || 0,
            targetY: msg.y || 0.14,
            targetZ: msg.z || 0,
            yaw: msg.yaw || 0,
            pitch: msg.pitch || 0,
            crouching: !!msg.crouching,
            inCover: !!msg.inCover,
            prone: !!msg.prone,
            sliding: !!msg.sliding,
            vaulting: !!msg.vaulting,
            onGround: msg.onGround !== false,
            lean: msg.lean || 0,
            aiming: !!msg.aiming,
            reloading: !!msg.reloading,
            climbing: !!msg.climbing,
            reloadProgress: KC.clamp(Number(msg.reloadProgress) || 0, 0, 1),
            fireTimer: 0,
            military: !!military,
            defaultAttachments,
            weaponLowered: !!msg.weaponLowered,
            meleeSwing: KC.clamp(Number(msg.meleeSwing) || 0, 0, 1),
            weaponIndex: msg.weaponIndex || 0,
            flashlightOn: !!msg.flashlightOn,
            inCar: !!msg.inCar,
            team: msg.team === 'red' ? 'red' : 'blue',
            vehId: msg.vehId || null,
            seat: msg.seat || null,
            speaking: !!msg.speaking,
            walkPhase: 0,
            lastSeen: performance.now()
          };
          this.peers.set(msg.id, peer);
          if (peer.rig && Array.isArray(peer.rig.hitMeshes)) {
            for (const hm of peer.rig.hitMeshes) hm.userData.peer = peer;
          }
          this._notify('SESSION', (cfg.callsign || 'PLAYER') + ' JOINED // ' + peer.team.toUpperCase());
          if (this.sessionHost) this._publishSession();
          this.updateSessionUI();
        } else {
          peer.lastSeen = performance.now();
          if (msg.x !== undefined) {
            peer.targetX = msg.x;
            peer.targetY = msg.y || 0.14;
            peer.targetZ = msg.z;
            peer.yaw = msg.yaw || 0;
            peer.pitch = msg.pitch || 0;
            peer.crouching = !!msg.crouching;
            peer.inCover = !!msg.inCover;
            peer.prone = !!msg.prone;
            peer.sliding = !!msg.sliding;
            peer.vaulting = !!msg.vaulting;
            peer.onGround = msg.onGround !== false;
            peer.lean = msg.lean || 0;
            peer.aiming = !!msg.aiming;
            peer.reloading = !!msg.reloading;
            peer.climbing = !!msg.climbing;
            peer.reloadProgress = KC.clamp(Number(msg.reloadProgress) || 0, 0, 1);
            peer.weaponLowered = !!msg.weaponLowered;
            peer.meleeSwing = KC.clamp(Number(msg.meleeSwing) || 0, 0, 1);
            peer.weaponIndex = msg.weaponIndex || 0;
            peer.flashlightOn = !!msg.flashlightOn;
            peer.inCar = !!msg.inCar;
            peer.team = msg.team === 'red' ? 'red' : (msg.team === 'blue' ? 'blue' : peer.team || 'blue');
            peer.vehId = msg.vehId || null;
            peer.seat = msg.seat || null;
            peer.speaking = !!msg.speaking;
          }
          const military = msg.gameMode ? msg.gameMode === 'bf' : peer.military;
          const defaultAttachments = Array.isArray(msg.defaultAttachments)
            ? KC.WEAPON_ATTACHMENTS.filter(item => msg.defaultAttachments.includes(item)) : peer.defaultAttachments;
          if ((msg.char && JSON.stringify(msg.char) !== JSON.stringify(peer.char)) || military !== peer.military
              || JSON.stringify(defaultAttachments) !== JSON.stringify(peer.defaultAttachments)) {
            if (msg.char) peer.char = msg.char;
            peer.military = military;
            peer.defaultAttachments = defaultAttachments;
            this.scene.remove(peer.rig.group);
            KC.disposeCharacterRig(peer.rig);
            peer.rig = KC.buildCustomPersonMesh(peer.char, { showNametag: true, military, defaultAttachments });
            this.scene.add(peer.rig.group);
            if (peer.rig && Array.isArray(peer.rig.hitMeshes)) {
              for (const hm of peer.rig.hitMeshes) hm.userData.peer = peer;
            }
          }
        }
      } else if (msg.type === 'player_hit') {
        if (msg.targetId === this.clientId && window.POLYGONE && typeof window.POLYGONE.applyRemoteHit === 'function') {
          window.POLYGONE.applyRemoteHit(msg);
        }
      } else if (msg.type === 'weapon_fire') {
        const peer = this.peers.get(msg.id);
        if (peer) peer.fireTimer = 0.14;
      } else if (msg.type === 'shot' && window.POLYGONE && window.POLYGONE.addTracer) {
        const f = new THREE.Vector3(msg.from[0], msg.from[1], msg.from[2]);
        const t = new THREE.Vector3(msg.to[0], msg.to[1], msg.to[2]);
        window.POLYGONE.addTracer(f, t, msg.color || 0xffd08a, 0.8);
      } else if (msg.type === 'voice') {
        const peer = this.peers.get(msg.id);
        if (!peer) return;
        peer.speaking = true;
        peer.lastVoiceTime = performance.now();
        this._handleIncomingVoice(peer, msg.samples);
      }
    }

    _notify(tag, message) {
      if (window.POLYGONE && typeof window.POLYGONE.notify === 'function') {
        window.POLYGONE.notify(tag, message);
      }
    }

    _removePeer(id) {
      const peer = this.peers.get(id);
      if (!peer) return;
      if (peer.rig && peer.rig.group) {
        this.scene.remove(peer.rig.group);
        KC.disposeCharacterRig(peer.rig);
      }
      this.peers.delete(id);
      this._notify('SESSION', (peer.char.callsign || 'PLAYER') + ' LEFT THE SESSION');
      if (this.sessionHost) this._publishSession();
      this.updateSessionUI();
    }

    /* ---------------- Proximity Voice Chat (45m spatial range) ---------------- */
    async enableMicrophone() {
      if (this.micStream) return true;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        });
        if (this.sound) this.sound.init();
        const ctx = this.sound && this.sound.ctx;
        if (ctx) {
          const source = ctx.createMediaStreamSource(this.micStream);
          const proc = ctx.createScriptProcessor(1024, 1, 1);
          proc.onaudioprocess = (e) => {
            const input = e.inputBuffer.getChannelData(0);
            let sum = 0;
            for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
            const rms = Math.sqrt(sum / input.length);
            this.micLevel = rms;
            const active = this.voiceMode === 'open' ? (rms > 0.015) : this.pttActive;
            if (!active) return;
            const step = Math.max(1, Math.round(ctx.sampleRate / 16000));
            const out = [];
            for (let i = 0; i < input.length; i += step) {
              out.push(Math.round(KC.clamp(input[i], -1, 1) * 100) / 100);
            }
            this._send({ type: 'voice', samples: out });
          };
          const zeroGain = ctx.createGain();
          zeroGain.gain.value = 0;
          source.connect(proc);
          proc.connect(zeroGain);
          zeroGain.connect(ctx.destination);
          this.micProcessor = proc;
        }
        return true;
      } catch (e) {
        return false;
      }
    }

    setPushToTalk(active) {
      const changed = this.pttActive !== active;
      this.pttActive = active;
      if (active && !this.micStream) {
        this.enableMicrophone();
      }
      if (changed) this.updateVoiceHUD();
    }

    toggleVoiceMode() {
      this.voiceMode = this.voiceMode === 'ptt' ? 'open' : 'ptt';
      if (this.voiceMode === 'open') this.enableMicrophone();
      this.updateVoiceHUD();
      return this.voiceMode;
    }

    _computeSpatialVoice(peerX, peerZ, listenerPos, listenerYaw) {
      const dx = peerX - listenerPos.x;
      const dz = peerZ - listenerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > VOICE_MAX_RANGE) return { inRange: false, dist, gain: 0, pan: 0 };
      const norm = KC.clamp(1 - Math.max(0, dist - VOICE_REF_RANGE) / (VOICE_MAX_RANGE - VOICE_REF_RANGE), 0, 1);
      const gain = Math.pow(norm, 1.35);
      const rightX = Math.cos(listenerYaw), rightZ = -Math.sin(listenerYaw);
      const len = Math.max(0.001, dist);
      const pan = KC.clamp((dx / len) * rightX + (dz / len) * rightZ, -1, 1);
      return { inRange: true, dist, gain, pan };
    }

    _handleIncomingVoice(peer, samples) {
      if (!window.POLYGONE || !this.sound) return;
      const player = window.POLYGONE.player;
      const sp = this._computeSpatialVoice(peer.x, peer.z, player.pos, player.yaw);
      if (!sp.inRange) return;
      this.sound.playProximityVoiceFrame(samples, sp.pan, sp.gain);
    }

    update(dt, localState) {
      const now = performance.now();
      const isTransmitting = this.voiceMode === 'open' ? (this.micLevel > 0.015) : this.pttActive;
      if (this.sessionHost && this.session) {
        this.sessionHeartbeat += dt;
        if (this.sessionHeartbeat >= 4) this._publishSession();
      }

      if (this.pttActive && !this.micStream) {
        this.micLevel = 0.25 + Math.sin(now * 0.02) * 0.12;
        this.synthVoiceTimer -= dt;
        if (this.synthVoiceTimer <= 0) {
          this.synthVoiceTimer = 0.14;
          const synth = new Array(240);
          for (let i = 0; i < 240; i++) {
            synth[i] = Math.sin(i * 0.18) * 0.18 + (Math.random() - 0.5) * 0.05;
          }
          this._send({ type: 'voice', samples: synth });
        }
      }

      /* Broadcast local player state at 15 Hz */
      this.syncTimer += dt;
      if (this.syncTimer >= 0.066 && localState) {
        this.syncTimer = 0;
        this._send({
          type: 'state',
          x: Math.round(localState.x * 100) / 100,
          y: Math.round(localState.y * 100) / 100,
          z: Math.round(localState.z * 100) / 100,
          yaw: Math.round(localState.yaw * 100) / 100,
          pitch: Math.round(localState.pitch * 100) / 100,
          crouching: !!localState.crouching,
          inCover: !!localState.inCover,
          prone: !!localState.prone,
          sliding: !!localState.sliding,
          vaulting: !!localState.vaulting,
          onGround: localState.onGround !== false,
          lean: Math.round((localState.lean || 0) * 100) / 100,
          aiming: !!localState.aiming,
          reloading: !!localState.reloading,
          climbing: !!localState.climbing,
          reloadProgress: localState.reloadProgress || 0,
          gameMode: localState.gameMode,
          weaponLowered: !!localState.weaponLowered,
          meleeSwing: localState.meleeSwing || 0,
          weaponIndex: localState.weaponIndex || 0,
          defaultAttachments: localState.defaultAttachments || [],
          flashlightOn: !!localState.flashlightOn,
          inCar: !!localState.inCar,
          team: localState.team || 'blue',
          vehId: localState.vehId || null,
          seat: localState.seat || null,
          speaking: isTransmitting,
          char: KC.charConfig
        });
      }

      this.nearbySpeakers.length = 0;

      for (const [id, peer] of this.peers.entries()) {
        if (now - peer.lastSeen > 12000) {
          this._removePeer(id);
          continue;
        }

        const prevX = peer.x, prevY = peer.y, prevZ = peer.z;
        peer.x = KC.lerp(peer.x, peer.targetX, Math.min(1, dt * 12));
        peer.y = KC.lerp(peer.y, peer.targetY, Math.min(1, dt * 12));
        peer.z = KC.lerp(peer.z, peer.targetZ, Math.min(1, dt * 12));
        const moved = Math.hypot(peer.x - prevX, peer.z - prevZ) / Math.max(0.001, dt);
        const verticalSpeed = Math.abs(peer.y - prevY) / Math.max(0.001, dt);
        peer.walkPhase += dt * (peer.climbing ? verticalSpeed * 2 : moved * 1.15);
        peer.rig.group.position.set(peer.x, peer.y, peer.z);
        peer.rig.group.rotation.y = peer.yaw;
        peer.rig.group.visible = !peer.inCar;
        peer.fireTimer = Math.max(0, (peer.fireTimer || 0) - dt);
        if (peer.lastVoiceTime && now - peer.lastVoiceTime > 350) peer.speaking = false;
        KC.applyCharacterPose(peer.rig, {
          dt,
          walkPhase: peer.walkPhase,
          speedRatio: moved / 4.5,
          crouching: peer.crouching || peer.prone,
          inCover: !!peer.inCover,
          prone: !!peer.prone,
          sliding: peer.sliding,
          vaulting: peer.vaulting,
          onGround: peer.onGround,
          lean: peer.lean,
          aiming: peer.aiming,
          reloading: peer.reloading,
          climbing: peer.climbing,
          hasWeapon: !peer.climbing,
          reloadProgress: peer.reloadProgress,
          firing: peer.fireTimer > 0.07,
          recoilKick: peer.fireTimer / 0.14,
          weaponLowered: peer.weaponLowered,
          meleeSwing: peer.meleeSwing,
          weaponIndex: peer.weaponIndex || 0,
          pitch: peer.pitch,
          flashlightOn: peer.flashlightOn
        });

        if (localState) {
          const sp = this._computeSpatialVoice(peer.x, peer.z, localState, localState.yaw);
          if (!peer.inCar) peer.rig.group.visible = sp.dist < 160;
          const ewJammed = !!(localState.gameMode === 'bf' && window.POLYGONE && window.POLYGONE.mpMatch && window.POLYGONE.mpMatch.ew && window.POLYGONE.mpMatch.ew.active);
          const isFriendly = localState.gameMode !== 'bf' || peer.team === (localState.team || 'blue');
          if (peer.rig.tagSprite) {
            peer.rig.tagSprite.visible = !ewJammed && (localState.gameMode !== 'bf' || isFriendly) && sp.dist < 140;
          }
          peer.rig.updateNametag(peer.char.callsign, peer.speaking && sp.inRange, sp.dist, localState.gameMode === 'bf' && isFriendly ? 'friendly' : 'default');
          if (sp.inRange && peer.speaking) {
            this.nearbySpeakers.push({
              name: peer.char.callsign,
              dist: Math.round(sp.dist),
              gain: sp.gain
            });
          }
        }
      }

      this.updateVoiceHUD();
    }

    updateSessionUI() {
      const count = 1 + this.peers.size;
      const roomEl = document.getElementById('hud-session-code');
      const countEl = document.getElementById('hud-session-count');
      const menuCountEl = document.getElementById('menu-session-status');
      const badgeEl = document.getElementById('session-transport-badge');
      const inviteEl = document.getElementById('session-invite-url');
      const lanEl = document.getElementById('session-lan-url');
      if (roomEl) roomEl.textContent = this.roomCode;
      if (countEl) countEl.textContent = count + ' ONLINE';
      if (menuCountEl) {
        const name = this.session ? this.session.name + ' // ' : '';
        menuCountEl.textContent = name + this.roomCode + ' // ' + count + ' PLAYERS (' + this.transportName + ')';
      }
      if (badgeEl) badgeEl.textContent = this.transportName + ' (' + count + ' ONLINE)';
      if (inviteEl) inviteEl.textContent = this.getInviteUrl();
      if (lanEl) {
        if (this.lanUrls && this.lanUrls.length) {
          lanEl.textContent = 'WIFI / LAN JOIN: ' + this.lanUrls[0];
        } else {
          lanEl.textContent = 'FREE HOSTING: WEBRTC P2P ACTIVE · SEE HOSTING.MD';
        }
      }
    }

    updateVoiceHUD() {
      const badge = document.getElementById('hud-voice-status');
      const list = document.getElementById('hud-voice-peers');
      if (!badge) return;
      const transmitting = this.voiceMode === 'open' ? (this.micLevel > 0.015) : this.pttActive;
      badge.classList.toggle('transmitting', transmitting);
      if (transmitting) {
        badge.textContent = '🔊 VOICE TX (45m RANGE)';
      } else {
        badge.textContent = this.voiceMode === 'open' ? '🎙 OPEN MIC (45m)' : '🎙 PTT [T] · 45m RANGE';
      }
      if (list) {
        if (this.nearbySpeakers.length === 0) {
          list.innerHTML = '';
        } else {
          list.innerHTML = this.nearbySpeakers
            .map((s) => '<div class="voice-peer">🔊 ' + s.name + ' <span>' + s.dist + 'm</span></div>')
            .join('');
        }
      }
    }
  }

  KC.multiplayer = new MultiplayerManager();
})();
