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
        data.blackoutAt = 14;
        data.timer = 0;
        data.stage = 'intro';
        setObjective('Check outside');

        /* A rewind resumes into play instead of replaying the cinematic. */
        if (data.resumed) {
          data.stage = 'outside';
          data.dropDone = true;
          spawnSquad(data.homeX + 26, data.homeZ - 18, 3);
          placePlayer(data.homeX + 26, data.homeZ - 18, Math.PI);
          const PR = api();
          if (PR.stopCinematic) PR.stopCinematic();
          setObjective('Get armed and reach the intersection');
          return;
        }

        /* ---- OPENING CINEMATIC ----
           Establish the morning, then the blackout, then the helicopters
           dropping troops on the avenue two blocks away. */
        const P0 = api();
        const hx = data.homeX, hz = data.homeZ;
        const gy = (x, z) => (P0.city.getTerrainHeight ? P0.city.getTerrainHeight(x, z) : 0);
        const shots = [
          /* 1. The quiet neighbourhood, drifting over the rooflines. */
          {
            from: { x: hx + 62, y: gy(hx, hz) + 26, z: hz + 74, lookX: hx, lookY: gy(hx, hz) + 6, lookZ: hz },
            to:   { x: hx + 40, y: gy(hx, hz) + 20, z: hz + 50, lookX: hx, lookY: gy(hx, hz) + 5, lookZ: hz },
            duration: 4.0,
            onDone: () => playShot(1)
          },
          /* 2. The blackout: street level, lights dying. */
          {
            from: { x: hx - 16, y: gy(hx, hz) + 2.2, z: hz + 18, lookX: hx + 40, lookY: gy(hx, hz) + 4, lookZ: hz - 40 },
            to:   { x: hx - 10, y: gy(hx, hz) + 2.6, z: hz + 10, lookX: hx + 40, lookY: gy(hx, hz) + 6, lookZ: hz - 46 },
            duration: 3.8,
            onDone: () => {
              showBannerLocal('POWER GRID DOWN', 'EVERY LIGHT IN THE CITY JUST WENT OUT');
              say('', 'The television dies. Every light in the house snaps off.', 4);
              playShot(2);
            }
          },
          /* 3. Look up: the insertion flight crossing the skyline. */
          {
            from: { x: hx - 4, y: gy(hx, hz) + 4, z: hz + 12, lookX: hx + 90, lookY: gy(hx, hz) + 52, lookZ: hz - 70 },
            to:   { x: hx - 2, y: gy(hx, hz) + 4.4, z: hz + 10, lookX: hx + 60, lookY: gy(hx, hz) + 30, lookZ: hz - 60 },
            duration: 4.0,
            onDone: () => {
              say('COLE BEANS', "Those aren't ours.", 4);
              playShot(3);
            }
          },
          /* 4. The drop itself — troops on the ropes. */
          {
            from: { x: hx + 16, y: gy(hx, hz) + 5, z: hz - 2, lookX: hx + 26, lookY: gy(hx, hz) + 8, lookZ: hz - 18 },
            to:   { x: hx + 20, y: gy(hx, hz) + 4, z: hz - 6, lookX: hx + 26, lookY: gy(hx, hz) + 0.5, lookZ: hz - 18 },
            duration: 3.6,
            onDone: () => {
              const PP = api();
              if (PP.spawnInsertionFlight) {
                /* The flight is scripted to arrive during the cutscene. */
                data.flight = PP.spawnInsertionFlight({
                  x: hx + 26, z: hz - 18, count: 3, altitude: 42, speed: 15,
                  onLanded: () => {
                    data.dropDone = true;
                    data.stage = 'outside';
                    if (data.pendingFinish) { const f = data.pendingFinish; data.pendingFinish = null; f(); }
                  }
                });
              } else {
                data.stage = 'outside';
              }
              playShot(4);
            }
          },
          /* 5. Back to Beans, who has to move. */
          {
            from: { x: hx + 6, y: gy(hx, hz) + 3.2, z: hz + 8, lookX: hx, lookY: gy(hx, hz) + 1.6, lookZ: hz },
            to:   { x: hx + 10, y: gy(hx, hz) + 3.6, z: hz + 12, lookX: hx, lookY: gy(hx, hz) + 1.6, lookZ: hz - 4 },
            duration: 3.2,
            onDone: () => {
              const PP = api();
              /* Hold the letterbox until the troops are on the ground, so the
                 drop stays framed instead of snapping to the HUD mid-action. */
              setObjective('Get armed and reach the intersection');
              say('COLE BEANS', 'Get your sidearm. Move.', 3.5);
              const finish = () => { if (PP.stopCinematic) PP.stopCinematic(); };
              if (data.flight && !data.dropDone) {
                data.pendingFinish = finish;
              } else {
                finish();
              }
            }
          }
        ];
        function playShot(i) {
          const PP = api();
          if (PP.playCinematicShot) PP.playCinematicShot(shots[i]);
        }
        data.shots = shots;
        playShot(0);
      },
      update(dt, data) {
        data.timer += dt;
        /* The cutscene drives staging; once it clears, the drop is live. */
        if (data.stage !== 'outside') return;
        if (!data.reachedPrompted && Math.hypot(
          (api().player.pos.x - (data.homeX + 26)),
          (api().player.pos.z - (data.homeZ - 18))) < 9) {
          data.reachedPrompted = true;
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
    /* Every scene entry is a checkpoint: dying rewinds here, never to a
       free-roam or multiplayer spawn point. */
    if (P && P.pushCampaignCheckpoint) {
      const spawn = P.player.pos;
      P.pushCampaignCheckpoint({
        id: scene.id,
        sceneId: scene.id,
        sceneIndex: index,
        label: scene.title || scene.id.toUpperCase(),
        x: spawn.x,
        z: spawn.z,
        yaw: P.player.yaw,
        objective: campaign.objective,
        restore: () => {
          /* Replay the scene's staging so the encounter is intact. */
          if (scene.enter) scene.enter(campaign.sceneData);
        }
      });
    }
    if (P && P.notify) P.notify('ACT I', scene.title, 'money');
    if (P && P.notify) P.notify('CHECKPOINT', scene.title || 'SCENE REACHED', '');
  }

  /* Called by the engine after a campaign death so the act can rebuild the
     beat it had reached. */
  function rewindToCheckpoint(cp) {
    if (!cp || !cp.sceneId) return;
    const scene = scenes.find((sc) => sc.id === cp.sceneId);
    if (!scene) return;
    campaign.scene = scene;
    campaign.sceneIndex = scenes.indexOf(scene);
    /* Reset the shared scene data so the beat starts clean, keeping only the
       geography the act already resolved. */
    const kept = {
      homeX: campaign.sceneData.homeX,
      homeZ: campaign.sceneData.homeZ,
      lineX: campaign.sceneData.lineX,
      lineZ: campaign.sceneData.lineZ
    };
    campaign.sceneData = kept;
    /* Replaying an already-watched opening cutscene after a death would be
       punishing, so the opening scene resumes straight into play. */
    if (scene.id === 'home') {
      const P = api();
      campaign.sceneData.stage = 'outside';
      campaign.sceneData.dropDone = true;
      campaign.sceneData.resumed = true;
      if (P.buildNeighbourhood) P.buildNeighbourhood(kept.homeX, kept.homeZ, 62);
      const drop = { x: kept.homeX + 26, z: kept.homeZ - 18 };
      placePlayer(drop.x, drop.z, Math.PI);
      if (P.stopCinematic) P.stopCinematic();
      setObjective('Get armed and reach the intersection');
      spawnSquad(drop.x, drop.z, 3);
      return;
    }
    if (scene.enter) scene.enter(campaign.sceneData);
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
    /* A fresh act starts with no checkpoints from a previous run. */
    if (P.clearCampaignCheckpoints) P.clearCampaignCheckpoints();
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
  KC.campaignRewind = rewindToCheckpoint;
  KC.campaignSay = say;
  KC.campaignScenes = scenes;
})();
