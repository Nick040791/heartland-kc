'use strict';

/* ============================================================
   Campaign — Act I: HEARTLAND
   Scripted single-player missions set in Downtown Kansas City.
   Each act is a list of scenes; a scene owns its spawns, objectives
   and the story beat that advances it. The campaign only builds the
   part of downtown it needs, using city.setAreaFocus().
   ============================================================ */
(function () {
  const KC = (window.KC = window.KC || {});

  /* Real downtown anchors the act is staged around (world coordinates come
     from js/kc-downtown-data.js, this is just the reference geography). */
  const ACT1 = {
    id: 'act1',
    label: 'ACT I — HEARTLAND',
    city: 'Kansas City, Missouri',
    /* Beans' neighbourhood: south of downtown, near Union Station. */
    home: { lat: 39.0880, lon: -94.5850 },
    /* The intersection the militia holds. */
    intersection: { lat: 39.0915, lon: -94.5835 }
  };

  /* ---------------- campaign state ---------------- */
  const campaign = {
    active: false,
    act: null,
    sceneIndex: 0,
    scene: null,
    objective: '',
    subtitles: [],
    subtitleIndex: 0,
    subtitleTimer: 0,
    sceneTimer: 0,
    sceneData: {},
    complete: false
  };
  KC.campaign = campaign;

  /* ---------------- subtitle / objective UI ---------------- */
  let subtitleEl = null;
  function ensureSubtitleEl() {
    if (subtitleEl && subtitleEl.isConnected) return subtitleEl;
    subtitleEl = document.createElement('div');
    subtitleEl.id = 'campaign-subtitle';
    subtitleEl.className = 'campaign-subtitle hidden';
    const hud = document.getElementById('hud');
    (hud || document.body).appendChild(subtitleEl);
    return subtitleEl;
  }

  function say(speaker, line, seconds = 4.5) {
    const el = ensureSubtitleEl();
    el.innerHTML = '';
    if (speaker) {
      const who = document.createElement('span');
      who.className = 'campaign-subtitle-speaker';
      who.textContent = speaker;
      el.appendChild(who);
    }
    const text = document.createElement('span');
    text.className = 'campaign-subtitle-line';
    text.textContent = line;
    el.appendChild(text);
    el.classList.remove('hidden');
    campaign.subtitleTimer = seconds;
  }

  function clearSubtitle() {
    if (subtitleEl) subtitleEl.classList.add('hidden');
    campaign.subtitleTimer = 0;
  }

  function setObjective(text) {
    campaign.objective = text;
    if (window.POLYGONE && window.POLYGONE.notify) {
      window.POLYGONE.notify('OBJECTIVE', text, 'money');
    }
    /* Drive the real HUD objective card so the mission objective replaces the
       free-roam contract readout while an act is running. */
    const sub = document.getElementById('objective-sub');
    if (sub) sub.textContent = text;
    const title = document.getElementById('objective-title');
    if (title) title.textContent = (campaign.scene && campaign.scene.title) || 'OBJECTIVE';
    const label = document.querySelector('#objective-card .objective-label');
    if (label) label.innerHTML = '<span class="pulse-dot"></span>OBJECTIVE';
  }

  /* ---------------- helpers over the game world ---------------- */
  function api() { return window.POLYGONE; }

  function groundY(x, z) {
    const P = api();
    return P && P.city && P.city.getTerrainHeight ? P.city.getTerrainHeight(x, z) : 0;
  }

  function placePlayer(x, z, yaw) {
    const P = api();
    if (!P) return;
    const y = groundY(x, z);
    P.player.pos.set(x, y, z);
    P.player.vel.set(0, 0, 0);
    P.player.vy = 0;
    P.player.yaw = yaw;
    P.player.pitch = 0;
    P.player.onGround = true;
    P.player.crouching = false;
    P.player.prone = false;
  }

  function clearActActors() {
    const P = api();
    if (!P) return;
    if (P.clearAllies) P.clearAllies();
    if (P.clearThugs) P.clearThugs();
  }

  /* Spawn a squad of hostile infiltrators around a point. */
  function spawnSquad(x, z, count, opts = {}) {
    const P = api();
    if (!P || !P.spawnThugs) return;
    P.spawnThugs(count, x, z);
    void opts;
  }

  /* ---------------- scenes ---------------- */
  /* Each scene: enter(data), update(dt, data), exit(data) */
  const scenes = [
    /* ---- SCENE 1: the lights die ---- */
    {
      id: 'home',
      title: 'QUIET BEFORE THE STATIC',
      area: () => 'BEAN HOUSE',
      focusRadius: 320,
      enter(data) {
        const P = api();
        campaign.sceneData = data || {};
        /* Stage at the neighbourhood south of downtown. */
        const origin = P.city.landmarks['Union Station'] || { x: 0, z: 900 };
        data.homeX = origin.x + 40;
        data.homeZ = origin.z - 70;
        P.city.setAreaFocus({ x: data.homeX, z: data.homeZ, radius: 320 });
        /* The surveyed map has no houses here, so the act lays out the street. */
        if (P.buildNeighbourhood) P.buildNeighbourhood(data.homeX, data.homeZ, 62);
        placePlayer(data.homeX, data.homeZ, Math.PI);
        P.applyWorldSettings({ dayNightMode: 'CUSTOM', startTimeMinutes: 8 * 60 + 10, weatherMode: 'CLEAR' });
        data.blackoutAt = 6;
        data.timer = 0;
        data.stage = 'inside';
        say('COLE BEANS', 'Ten days of leave. Ten days of quiet.', 4.5);
        setObjective('Check outside');
      },
      update(dt, data) {
        data.timer += dt;
        if (data.stage === 'inside' && data.timer >= data.blackoutAt) {
          data.stage = 'outside';
          const P = api();
          if (P && P.sound && P.sound.ui) P.sound.ui();
          showBannerLocal('POWER GRID DOWN', 'EVERY LIGHT IN THE CITY JUST WENT OUT');
          say('', 'The television dies. Every light in the house snaps off.', 4.5);
          setObjective('Get armed and reach the intersection');
          /* The street fills with panic. */
          spawnSquad(data.homeX + 26, data.homeZ - 18, 3);
        }
        if (data.stage === 'outside' && Math.hypot(
          (api().player.pos.x - (data.homeX + 26)),
          (api().player.pos.z - (data.homeZ - 18))) < 9) {
          data.stage = 'contact';
          advanceScene(data);
        }
      },
      exit() {}
    },

    /* ---- SCENE 2: hold the intersection ---- */
    {
      id: 'intersection',
      title: 'THE HEARTLAND LINE',
      area: () => 'MAIN AVENUE',
      focusRadius: 480,
      enter(data) {
        const P = api();
        const anchor = P.city.landmarks['Power & Light'] || { x: 0, z: -380 };
        data.lineX = anchor.x;
        data.lineZ = anchor.z + 40;
        P.city.setAreaFocus({ x: data.lineX, z: data.lineZ, radius: 480 });
        placePlayer(data.lineX - 6, data.lineZ + 10, -Math.PI / 2);
        /* Militia holds the line with you. */
        if (P.spawnAlliesNear) P.spawnAlliesNear(data.lineX, data.lineZ, 3);
        data.wave = 0;
        data.waveTimer = 2.5;
        data.spawned = 0;
        data.kills = 0;
        data.stage = 'fighting';
        showBannerLocal('THE HEARTLAND LINE', 'HOLD THE INTERSECTION WITH THE MILITIA');
        say('OFFICER MILLER', 'Marines! On leave! What the hell are we looking at?!', 5);
        setObjective('Hold the intersection — 0 / 8 infiltrators');
      },
      update(dt, data) {
        if (data.stage !== 'fighting') return;
        data.waveTimer -= dt;
        const P = api();
        if (data.waveTimer <= 0 && data.wave < 4) {
          data.waveTimer = 12;
          data.wave++;
          const squad = 2;
          spawnSquad(data.lineX + (Math.random() < 0.5 ? -70 : 70), data.lineZ + 30, squad);
          data.spawned += squad;
        }
        const alive = P.countHostiles ? P.countHostiles() : 0;
        /* Kills are cumulative: spawned so far minus still standing. */
        const killed = Math.max(0, data.spawned - alive);
        if (killed > data.kills) {
          data.kills = killed;
          setObjective('Hold the intersection — ' + Math.min(8, killed) + ' / 8 infiltrators');
        }
        if (data.wave >= 4 && alive === 0 && data.spawned >= 8) {
          data.stage = 'clear';
          setObjective('Intersection held');
          advanceScene(data);
        }
      },
      exit() {}
    },

    /* ---- SCENE 3: bring down the bird ---- */
    {
      id: 'gunbird',
      title: 'BREAKING THE ASSAULT',
      area: () => 'INTERSECTION BARRICADE',
      focusRadius: 480,
      enter(data) {
        const P = api();
        data.stage = 'armed';
        showBannerLocal('BREAKING THE ASSAULT', 'THE LAST GUNSHIP IS COMING BACK AROUND');
        say('RAY', 'We can\'t hold against that bird! We\'re dry!', 4.5);
        setObjective('Pick up the RPG and bring down the gunship');
        if (P.spawnRpgPickup) P.spawnRpgPickup(data.lineX + 10, data.lineZ - 6);
      },
      update(dt, data) {
        const P = api();
        if (data.stage === 'armed') {
          if (P.playerHasRocket && P.playerHasRocket()) {
            data.stage = 'flying';
            if (P.spawnGunship) data.gunship = P.spawnGunship(data.lineX + 120, data.lineZ - 120);
            setObjective('Destroy the gunship');
            say('LCPL DIAZ', 'Beans! Launcher — twelve o\'clock!', 4);
          }
          return;
        }
        if (data.stage === 'flying') {
          const alive = P.gunshipAlive ? P.gunshipAlive(data.gunship) : true;
          if (!alive) {
            data.stage = 'done';
            showBannerLocal('GUNSHIP DOWN', 'THE REMAINING INFILTRATORS ARE BREAKING CONTACT');
            say('RAY', 'Welcome home, Marine.', 4.5);
            if (P.clearHostiles) P.clearHostiles();
            advanceScene(data);
          }
        }
      },
      exit() {}
    },

    /* ---- SCENE 4: relief column ---- */
    {
      id: 'marines',
      title: 'SEMPER FI',
      area: () => 'MAIN AVENUE',
      focusRadius: 480,
      enter(data) {
        const P = api();
        data.stage = 'waiting';
        setObjective('Wait for the relief column');
        showBannerLocal('SEMPER FI', 'USMC RELIEF COLUMN INBOUND');
        if (P.spawnReliefColumn) P.spawnReliefColumn(data.lineX, data.lineZ + 80);
        data.timer = 10;
      },
      update(dt, data) {
        data.timer -= dt;
        if (data.timer <= 0 && data.stage === 'waiting') {
          data.stage = 'done';
          say('SSGT BROOKS', 'Beans? Corporal Cole Beans?', 4.5);
          setTimeout(() => say('SSGT BROOKS', 'Your leave\'s officially canceled, Corporal. You in?', 5), 3000);
          setTimeout(() => say('COLE BEANS', 'Lead the way, Staff Sergeant.', 4.5), 6500);
          setTimeout(() => {
            finishAct();
          }, 10000);
        }
      },
      exit() {}
    }
  ];

  function showBannerLocal(title, sub) {
    const P = api();
    if (P && P.showBanner) P.showBanner(title, sub);
  }

  function advanceScene(data) {
    /* Defer so the current update loop finishes cleanly. */
    setTimeout(() => {
      campaign.sceneIndex++;
      if (campaign.sceneIndex >= scenes.length) return;
      startScene(campaign.sceneIndex, data);
    }, 1200);
  }

  function startScene(index, data) {
    const scene = scenes[index];
    if (!scene) return;
    campaign.scene = scene;
    campaign.sceneIndex = index;
    campaign.sceneData = data || campaign.sceneData;
    if (scene.enter) scene.enter(campaign.sceneData);
    const P = api();
    if (P && P.notify) P.notify('ACT I', scene.title, 'money');
  }

  /* ---------------- act lifecycle ---------------- */
  function startAct1() {
    const P = api();
    if (!P || !P.city) return false;
    campaign.active = true;
    campaign.act = ACT1;
    campaign.complete = false;
    campaign.sceneIndex = 0;
    campaign.sceneData = {};
    /* Enter gameplay cleanly without the multiplayer / free-roam systems. */
    clearActActors();
    if (P.beginMission) P.beginMission();
    showBannerLocal('ACT I — HEARTLAND', 'KANSAS CITY, MISSOURI');
    startScene(0, campaign.sceneData);
    return true;
  }

  function finishAct() {
    const P0 = api();
    if (P0 && P0.clearMissionProps) P0.clearMissionProps();
    campaign.active = false;
    campaign.complete = true;
    clearSubtitle();
    showBannerLocal('ACT I COMPLETE', 'NEXT OPERATION: EASTERN UKRAINE');
    const P = api();
    if (P) {
      if (P.clearAllies) P.clearAllies();
      if (P.clearThugs) P.clearThugs();
      if (P.saveCampaignProgress) P.saveCampaignProgress({ act: 2, actLabel: 'ACT II — EASTERN UKRAINE' });
      if (P.endMission) P.endMission();
    }
  }

  function stopAct() {
    campaign.active = false;
    clearSubtitle();
    clearActActors();
  }

  /* Called from the main loop while the campaign is running. */
  function update(dt) {
    if (!campaign.active) return;
    campaign.sceneTimer += dt;
    if (campaign.subtitleTimer > 0) {
      campaign.subtitleTimer -= dt;
      if (campaign.subtitleTimer <= 0) clearSubtitle();
    }
    const scene = campaign.scene;
    if (scene && scene.update) scene.update(dt, campaign.sceneData);
  }

  KC.campaignStartAct1 = startAct1;
  KC.campaignStop = stopAct;
  KC.campaignUpdate = update;
  KC.campaignSay = say;
  KC.campaignScenes = scenes;
})();
