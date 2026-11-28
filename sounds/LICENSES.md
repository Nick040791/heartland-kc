# Third-party audio assets — licenses & credit

Weapon recordings under `weapons/` (m1911, glock, quick-reload x2, shotgun, smg,
1911/PPQ near+mid, AR-15 near+mid, Mosin near+mid, Nova near+mid):
**The Free Firearm Sound Library** — recorded/created by Ben Jaszczak, Brian Nelson,
Kevin Heras, Matthew Nanney — CC0 1.0 (public domain). OGA page (preserved copy;
vendor site freefirearmsfx.com is defunct):
https://opengameart.org/content/the-free-firearm-sound-library
Pack: https://opengameart.org/sites/default/files/Prepared%20SFX%20Library.7z
(194 MB, download verified Nov 28 2026 — resumed after first fetch truncated).
Game ships OGG derivatives: per-gun single-shot extractions from the 96 kHz
multi-shot session WAVs (`<gun>-near/-mid.ogg`; first-shot onset + ~2 s echo tail,
48 kHz stereo) — these are the takes wired into all gun pools — plus the older
head-trimmed mp3 derivatives (`m1911.ogg`, `glock.ogg`, `shotgun.ogg`: same fix
for sample-start latency). Those head-trimmed files remain staged on disk for
provenance but are no longer wired into fire pools; smg.ogg survives only as the
pitched-down fallback layer for the sniper synth boom.

## CC0 1.0 (public domain — no attribution required, given anyway)

- `sfx/shotguncock.wav`, `sfx/gunreload1.wav`, `sfx/assaultriflereload1.wav`
  — dkl3g / Sp8cebat, opengameart.org (gun cocking / reload sounds packs)
- `sfx/qubodup-crash.ogg` — qubodup, opengameart.org (metal collision)
- `sfx/engine_loop_0..5.wav` — source WAVs (0.72–0.86s, mono 44.1 kHz) carry embedded
  INFO tag title "start up car with seat belt warning beep"; exact source page/pack
  not yet identified — license UNVERIFIED, see TODO. (A different OGA file,
  `engine-loop/engine-loop-1.wav` 4s/96 kHz, is also on disk at /tmp/sfx-src but is
  NOT the source of the in-game loops.)
- `sfx/splash_02.ogg`, `sfx/splash_08.ogg`, `sfx/splash_14.ogg`, `sfx/loop_rain.ogg`,
  `sfx/bfh1_glass_breaking_02.ogg`, `sfx/bfh1_metal_hit_02.ogg`, `sfx/bfh1_metal_hit_05.ogg`,
  `sfx/bfh1_metal_hit_06.ogg` — "Breaking/Fall/Glass/Hits", "Water" packs by rubberduck,
  opengameart.org, CC0 1.0 (+ full packs mirrored at /tmp/sfx-src during development)
- `sfx/footstep_01/07/13/20.ogg` — "Metal footsteps on concrete" by Thimras
  (https://opengameart.org/content/metal-footsteps-on-concrete), CC0 1.0
  (converted/wired from metal_steps_01/07/13/20.wav; full 7z at /tmp/sfx-src/metal_steps.7z)

## CC-BY 3.0 (attribution required)

- `sfx/explode.wav`, `sfx/explodemini.wav` — Sounds (c) Michel Baradari (apollo-music.de),
  hosted on opengameart.org, CC BY 3.0 http://creativecommons.org/licenses/by/3.0/
- `sfx/tire_skid.ogg` (converted from `tires_squal_loop.wav`) — "Car tire squeal skid loop"
  by audible-edge (Tom Haigh), submitted by qubodup, CC BY 3.0
  https://creativecommons.org/licenses/by/3.0/
  https://opengameart.org/content/car-tire-squeal-skid-loop

## No-sample categories (synth fallback still active)

- Thunder (storm lightning): no suitable CC0 sample staged — synth layers retained;
  recorded rain ambience (`sfx/loop_rain.ogg`) is wired via `setRainIntensity()`.
