'use strict';

/* ============================================================
   polyGONE — Core Game Engine
   Features:
   - Selectable Time of Day & Light Dynamics (pooled point lights, shadows)
   - Toggleable Flashlight (1P & 3P volumetric cone)
   - Extended 81-Block Kansas City Map with Distance Culling
   - Weather System (Clear, Rain, Thunderstorm, Fog, Snow)
   - 1st Person & 3rd Person Camera (On-Foot & Vehicle)
   - Slower, Weightier 1st-Person Walking & Weapon Sway Animation
   - Shooter Movements: Crouch, Prone, Tactical Slide, Obstacle Vault, Lean L/R, ADS Aim, Variable Zoom
   - OBB Vehicle & Prop Collisions + Destructible Hydrants/Lamps/Benches
   - Smart NPC Sidewalk/Corner Navigation, Traffic Awareness & Whisker Pathing
   - Full XInput Gamepad Controller Support + Haptic Rumble
   - Customizable Character, Multiplayer Sessions & 45m Proximity Voice Chat
   ============================================================ */

/* ------------------------------------------------------------
   Save data migration: earlier builds shipped as HEARTLAND 26 and stored
   progress under the `heartland26_*` localStorage prefix. Copy each legacy
   value to its `polygone_*` key once, then drop the old key so the rebrand
   keeps saved settings, best cash, FOV, sensitivity and characters.
   Declared + invoked at the top of the file so it runs before the first
   loadControlBindings() / readStore('polygone_fov') call below.
   ------------------------------------------------------------ */
const LEGACY_STORAGE_MAP = [
  ['heartland26_control_bindings', 'polygone_control_bindings'],
  ['heartland26_fov', 'polygone_fov'],
  ['heartland26_world_settings', 'polygone_world_settings'],
  ['heartland26_best', 'polygone_best'],
  ['heartland26_muted', 'polygone_muted'],
  ['heartland26_sens', 'polygone_sens'],
  ['heartland26_char', 'polygone_char']
];

function migrateLegacyStorage() {
  try {
    for (const [legacyKey, currentKey] of LEGACY_STORAGE_MAP) {
      const legacyValue = localStorage.getItem(legacyKey);
      if (legacyValue == null) continue;
      if (localStorage.getItem(currentKey) == null) localStorage.setItem(currentKey, legacyValue);
      localStorage.removeItem(legacyKey);
    }
  } catch (error) {
    console.warn('Legacy save migration skipped:', error);
  }
}

migrateLegacyStorage();

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const dist2 = (x1, z1, x2, z2) => Math.hypot(x1 - x2, z1 - z2);
const $ = (id) => document.getElementById(id);

const GRAPHICS_PRESETS = {
  performance: { scale: 2.5, pixelRatio: 0.75, shadows: false, shadowRate: 0, weatherCount: 350, bloom: false },
  balanced: { scale: 1.75, pixelRatio: 1, shadows: true, shadowRate: 30, weatherCount: 700, bloom: true },
  quality: { scale: 1.75, pixelRatio: 2, shadows: true, shadowRate: 30, weatherCount: 1100, bloom: true }
};
let graphicsQuality = 'balanced';
try {
  const saved = localStorage.getItem('polygone_graphics_quality');
  if (Object.prototype.hasOwnProperty.call(GRAPHICS_PRESETS, saved)) graphicsQuality = saved;
  else if (saved !== null) console.warn('Unknown graphics quality:', saved);
} catch (error) {
  console.warn('Could not load graphics settings:', error);
}

const viewportEl = $('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
/* Authentic PS1-style WebGL RenderTarget + GLSL Bayer 15-bit Post-Processing */
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, GRAPHICS_PRESETS[graphicsQuality].pixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.domElement.style.width = '100%';
renderer.domElement.style.height = '100%';
renderer.shadowMap.enabled = GRAPHICS_PRESETS[graphicsQuality].shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
else renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.autoClear = false;
renderer.domElement.id = 'game-canvas';
viewportEl.appendChild(renderer.domElement);

function getPS1Size() {
  return {
    w: Math.max(420, Math.floor(window.innerWidth / GRAPHICS_PRESETS[graphicsQuality].scale)),
    h: Math.max(240, Math.floor(window.innerHeight / GRAPHICS_PRESETS[graphicsQuality].scale))
  };
}
const ps1Init = getPS1Size();
const ps1RT = new THREE.WebGLRenderTarget(ps1Init.w, ps1Init.h, {
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
  format: THREE.RGBAFormat,
  depthBuffer: true
});
const postScene = new THREE.Scene();
const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const postUniforms = {
  tDiffuse: { value: ps1RT.texture },
  uResolution: { value: new THREE.Vector2(ps1Init.w, ps1Init.h) },
  uTime: { value: 0 },
  uChroma: { value: 0 },
  uBloom: { value: GRAPHICS_PRESETS[graphicsQuality].bloom ? 1 : 0 },
  uScanlines: { value: 0.08 },
  uVisionMode: { value: 0 },
  uNightFactor: { value: 0.7 },
  uExposure: { value: 1.1 }
};
const postMat = new THREE.ShaderMaterial({
  depthTest: false,
  depthWrite: false,
  uniforms: postUniforms,
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: [
    'precision highp float;',
    'uniform sampler2D tDiffuse;',
    'uniform vec2 uResolution;',
    'uniform float uTime;',
    'uniform float uChroma;',
    'uniform float uBloom;',
    'uniform float uScanlines;',
    'uniform float uVisionMode;',
    'uniform float uNightFactor;',
    'uniform float uExposure;',
    'varying vec2 vUv;',
    '/* ACES approximation: the world pass renders into a linear HDR target with no',
    '   tone mapping or sRGB encoding, so both are applied here instead. */',
    'vec3 acesFilm(vec3 x){',
    '  const float a = 2.51; const float b = 0.03; const float c = 2.43;',
    '  const float d = 0.59; const float e = 0.14;',
    '  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);',
    '}',
    'vec3 linearToSRGB(vec3 c){',
    '  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(0.41666)) - 0.055, step(vec3(0.0031308), c));',
    '}',
    'float bayer4(vec2 p){',
    '  vec2 c = mod(floor(p), 4.0);',
    '  int x = int(c.x); int y = int(c.y);',
    '  int idx = y * 4 + x;',
    '  if (idx == 0) return 0.0/16.0;  if (idx == 1) return 8.0/16.0;  if (idx == 2) return 2.0/16.0;  if (idx == 3) return 10.0/16.0;',
    '  if (idx == 4) return 12.0/16.0; if (idx == 5) return 4.0/16.0;  if (idx == 6) return 14.0/16.0; if (idx == 7) return 6.0/16.0;',
    '  if (idx == 8) return 3.0/16.0;  if (idx == 9) return 11.0/16.0; if (idx == 10) return 1.0/16.0; if (idx == 11) return 9.0/16.0;',
    '  if (idx == 12) return 15.0/16.0;if (idx == 13) return 7.0/16.0; if (idx == 14) return 13.0/16.0;return 5.0/16.0;',
    '}',
    'void main(){',
    '  vec2 texel = 1.0 / uResolution;',
    '  vec2 pxUv = (floor(vUv * uResolution) + 0.5) * texel;',
    '  float ca = (uChroma * 0.0055) * length(vUv - 0.5) * 2.0;',
    '  vec3 col;',
    '  if (ca > 0.0001) {',
    '    col.r = texture2D(tDiffuse, clamp(pxUv + vec2(ca, 0.0), 0.001, 0.999)).r;',
    '    col.g = texture2D(tDiffuse, pxUv).g;',
    '    col.b = texture2D(tDiffuse, clamp(pxUv - vec2(ca, 0.0), 0.001, 0.999)).b;',
    '  } else {',
    '    col = texture2D(tDiffuse, pxUv).rgb;',
    '  }',
    '  float luminance = dot(col, vec3(0.299, 0.587, 0.114));',
    '  if (uVisionMode > 0.5 && uVisionMode < 1.5) {',
    '    float gain = mix(1.05, 2.25, uNightFactor);',
    '    vec3 nvg = vec3(luminance * 0.34, luminance * 1.55, luminance * 0.68) * gain;',
    '    float noise = fract(sin(dot(floor(pxUv * uResolution), vec2(12.9898, 78.233)) + uTime * 19.0) * 43758.5453) - 0.5;',
    '    col = clamp(nvg + noise * 0.035, 0.0, 1.0);',
    '  } else if (uVisionMode > 1.5) {',
    '    float heat = clamp(luminance * (0.95 + uNightFactor * 0.2), 0.0, 1.0);',
    '    vec3 thermal = mix(vec3(0.015, 0.035, 0.24), vec3(0.08, 0.42, 0.92), smoothstep(0.08, 0.36, heat));',
    '    thermal = mix(thermal, vec3(0.95, 0.18, 0.035), smoothstep(0.40, 0.68, heat));',
    '    thermal = mix(thermal, vec3(1.0, 0.86, 0.48), smoothstep(0.70, 0.96, heat));',
    '    col = thermal;',
    '  }',
    '  /* Subtle 4-tap highlight halation / bloom for muzzle flash, lights & neon */',
    '  if (uBloom > 0.5) {',
    '    vec3 b1 = texture2D(tDiffuse, clamp(pxUv + vec2(texel.x * 2.0, 0.0), 0.0, 1.0)).rgb;',
    '    vec3 b2 = texture2D(tDiffuse, clamp(pxUv - vec2(texel.x * 2.0, 0.0), 0.0, 1.0)).rgb;',
    '    vec3 b3 = texture2D(tDiffuse, clamp(pxUv + vec2(0.0, texel.y * 2.0), 0.0, 1.0)).rgb;',
    '    vec3 b4 = texture2D(tDiffuse, clamp(pxUv - vec2(0.0, texel.y * 2.0), 0.0, 1.0)).rgb;',
    '    vec3 bloom = max((b1 + b2 + b3 + b4) * 0.25 - vec3(0.68), vec3(0.0));',
    '    col += bloom * 0.42;',
    '  }',
    '  /* Scene-referred to display-referred: exposure, filmic curve, sRGB transfer. */',
    '  if (uVisionMode < 0.5) {',
    '    col = acesFilm(col * uExposure);',
    '    col = linearToSRGB(col);',
    '  }',
    '  /* Authentic PS1 4x4 Bayer Ordered Dithering + 15-bit RGB (32 levels/channel) */',
    '  float dither = (bayer4(vUv * uResolution) - 0.5) / 31.0;',
    '  col = floor(clamp(col + dither, 0.0, 1.0) * 31.0 + 0.5) / 31.0;',
    '  /* Subtle CRT scanline modulation & soft edge vignette */',
    '  float scan = 1.0 - uScanlines * (0.5 + 0.5 * sin(vUv.y * uResolution.y * 3.14159265 * 2.0));',
    '  vec2 vc = vUv * 2.0 - 1.0;',
    '  float vig = 1.0 - dot(vc, vc) * 0.10;',
    '  gl_FragColor = vec4(col * scan * vig, 1.0);',
    '}'
  ].join('\n')
});
postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05070d);
scene.fog = new THREE.FogExp2(0x070b14, 0.0042);

/* Far plane sized for the real Downtown KC map (~3.2 km) plus the skyline. */
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.08, 2400);
camera.rotation.order = 'YXZ';

/* ============================================================
   Time-of-Day Lighting & Flashlight
   ============================================================ */
const hemi = new THREE.HemisphereLight(0x51678e, 0x07070a, 0.7);
scene.add(hemi);
const ambient = new THREE.AmbientLight(0x24304a, 0.48);
scene.add(ambient);

const sunMoonLight = new THREE.DirectionalLight(0xb9ccff, 1.7);
sunMoonLight.position.set(78, 128, 52);
sunMoonLight.castShadow = true;
sunMoonLight.shadow.mapSize.set(1024, 1024);
sunMoonLight.shadow.camera.left = -150;
sunMoonLight.shadow.camera.right = 150;
sunMoonLight.shadow.camera.top = 150;
sunMoonLight.shadow.camera.bottom = -150;
sunMoonLight.shadow.camera.near = 5;
sunMoonLight.shadow.camera.far = 560;
sunMoonLight.shadow.bias = -0.00045;
sunMoonLight.shadow.normalBias = 0.03;
scene.add(sunMoonLight);
scene.add(sunMoonLight.target);

/* Vehicle Headlights */
const VEHICLE_HEADLIGHT_INTENSITY = 450;
const carLight = new THREE.SpotLight(0xfff1cc, 0, 140, 0.42, 0.48, 1);
carLight.position.set(0, 2, 0);
carLight.target.position.set(0, 0, -10);
scene.add(carLight);
scene.add(carLight.target);

/* Player Toggleable Flashlight */
const flashLight = new THREE.SpotLight(0xfff7e0, 0, 56, 0.44, 0.52, 1.35);
flashLight.position.set(0, 1.5, 0);
flashLight.target.position.set(0, 1.5, -10);
scene.add(flashLight);
scene.add(flashLight.target);

/* Dynamic Muzzle / Combat Flash Light */
const combatFlashLight = new THREE.PointLight(0xffb85c, 0, 18, 2);
scene.add(combatFlashLight);

/* Pool of 8 Dynamic Local PointLights for nearest streetlamps at night */
const LAMP_LIGHT_POOL_SIZE = 8;
const lampLightPool = [];
for (let i = 0; i < LAMP_LIGHT_POOL_SIZE; i++) {
  const pl = new THREE.PointLight(0xffbe73, 0, 24, 1.8);
  pl.position.set(0, -99, 0);
  scene.add(pl);
  lampLightPool.push(pl);
}

/* ---------- Dynamic Atmospheric Skysphere, Procedural Clouds, Stars, Sun & Moon ---------- */
const skyUniforms = {
  uTime: { value: 0 },
  uTopColor: { value: new THREE.Color(0.015, 0.035, 0.085) },
  uMidColor: { value: new THREE.Color(0.08, 0.14, 0.24) },
  uHorizonColor: { value: new THREE.Color(0.18, 0.22, 0.30) },
  uGlowColor: { value: new THREE.Color(0.95, 0.52, 0.24) },
  uSunDir: { value: new THREE.Vector3(0.4, 0.6, -0.5).normalize() },
  uMoonDir: { value: new THREE.Vector3(-0.4, 0.5, -0.6).normalize() },
  uSunGlow: { value: 0.45 },
  uCloudCover: { value: 0.42 },
  uNightFactor: { value: 0.3 }
};

const sky = new THREE.Mesh(
  new THREE.SphereGeometry(560, 36, 20),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: skyUniforms,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'varying vec3 vDir;',
      'uniform float uTime;',
      'uniform vec3 uTopColor;',
      'uniform vec3 uMidColor;',
      'uniform vec3 uHorizonColor;',
      'uniform vec3 uGlowColor;',
      'uniform vec3 uSunDir;',
      'uniform vec3 uMoonDir;',
      'uniform float uSunGlow;',
      'uniform float uCloudCover;',
      'uniform float uNightFactor;',
      'float hash(vec2 p){ p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.12); return fract(p.x * p.y); }',
      'float noise(vec2 p){',
      '  vec2 i = floor(p); vec2 f = fract(p);',
      '  f = f * f * (3.0 - 2.0 * f);',
      '  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);',
      '}',
      'float fbm(vec2 p){',
      '  float v = 0.0; float a = 0.52;',
      '  for(int i = 0; i < 4; i++){ v += a * noise(p); p = p * 2.07 + vec2(13.1, 7.7); a *= 0.5; }',
      '  return v;',
      '}',
      'void main(){',
      '  vec3 d = normalize(vDir);',
      '  float h = clamp(d.y, 0.0, 1.0);',
      '  /* 3-stop Rayleigh atmospheric gradient */',
      '  vec3 lowBand = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));',
      '  vec3 col = mix(lowBand, uTopColor, smoothstep(0.18, 0.85, pow(h, 0.72)));',
      '  /* Warm horizon atmospheric scatter + Mie solar aureole */',
      '  float horizBand = pow(1.0 - abs(d.y), 9.0);',
      '  col += uGlowColor * horizBand * (0.28 + uSunGlow * 0.42);',
      '  float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);',
      '  col += uGlowColor * pow(sunAmt, 10.0) * uSunGlow * 0.75;',
      '  float sunDisc = smoothstep(0.9985, 0.9994, sunAmt) * (1.0 - uNightFactor * 0.92) * (1.0 - uCloudCover * 0.45);',
      '  col += vec3(1.0, 0.96, 0.85) * sunDisc * 2.4;',
      '  /* Subtle moon halo at night */',
      '  float moonAmt = max(dot(d, normalize(uMoonDir)), 0.0);',
      '  col += vec3(0.45, 0.62, 0.92) * pow(moonAmt, 36.0) * uNightFactor * 0.65;',
      '  /* 2-layer drifting procedural clouds projected onto sky dome */',
      '  if (d.y > 0.015) {',
      '    vec2 skyUV = d.xz / (d.y + 0.14);',
      '    float c1 = fbm(skyUV * 0.55 + vec2(uTime * 0.0085, uTime * 0.0045));',
      '    float c2 = fbm(skyUV * 1.15 - vec2(uTime * 0.005, -uTime * 0.011));',
      '    float cloudRaw = c1 * 0.68 + c2 * 0.32;',
      '    float thresh = mix(0.58, 0.34, clamp(uCloudCover, 0.0, 1.0));',
      '    float cloudMask = smoothstep(thresh, thresh + 0.26, cloudRaw) * smoothstep(0.015, 0.16, d.y);',
      '    /* Directional cloud rim-lighting from sun / dusk glow / moonlight */',
      '    vec3 cloudLit = mix(vec3(0.96, 0.95, 0.93), uGlowColor * 1.35 + vec3(0.32, 0.24, 0.2), clamp(uSunGlow * 0.75, 0.0, 0.85));',
      '    cloudLit = mix(cloudLit, vec3(0.22, 0.30, 0.44), uNightFactor * 0.88);',
      '    vec3 cloudShade = mix(uMidColor * 0.72, vec3(0.06, 0.09, 0.15), uNightFactor * 0.85);',
      '    float sunRim = smoothstep(0.35, 0.85, c2) * 0.45 + pow(sunAmt, 4.0) * 0.55;',
      '    vec3 cloudCol = mix(cloudShade, cloudLit, clamp(sunRim * (1.0 - uCloudCover * 0.35), 0.12, 1.0));',
      '    col = mix(col, cloudCol, clamp(cloudMask * (0.68 + uCloudCover * 0.28), 0.0, 0.92));',
      '  }',
      '  /* Subtle distant Missouri prairie / bluff horizon silhouette */',
      '  float az = atan(d.z, d.x);',
      '  float ridge = 0.018 + 0.014 * sin(az * 5.0 + 0.7) + 0.009 * cos(az * 13.0 - 1.2) + 0.005 * sin(az * 27.0);',
      '  float ridgeMask = smoothstep(ridge + 0.006, ridge - 0.004, d.y) * step(-0.04, d.y);',
      '  vec3 ridgeCol = mix(uHorizonColor * 0.42, vec3(0.03, 0.04, 0.07), uNightFactor * 0.7);',
      '  col = mix(col, ridgeCol, ridgeMask * 0.72);',
      '  if (d.y < 0.0) {',
      '    col = mix(uHorizonColor * 0.58, uHorizonColor * 0.25, clamp(-d.y * 4.0, 0.0, 1.0));',
      '  }',
      '  gl_FragColor = vec4(col, 1.0);',
      '}'
    ].join('\n')
  })
);
sky.frustumCulled = false;
scene.add(sky);

let starsPoints = null;
{
  const starCount = 1300;
  const positions = new Float32Array(starCount * 3);
  const colors = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const a = rand(0, Math.PI * 2);
    const y = rand(0.055, 1);
    const r = Math.sqrt(1 - y * y);
    const radius = 475;
    positions[i * 3] = Math.cos(a) * r * radius;
    positions[i * 3 + 1] = y * radius;
    positions[i * 3 + 2] = Math.sin(a) * r * radius;
    const warmth = rand(0, 1);
    colors[i * 3] = lerp(0.58, 0.9, warmth);
    colors[i * 3 + 1] = lerp(0.7, 0.86, warmth);
    colors[i * 3 + 2] = lerp(0.92, 1, warmth);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  starsPoints = new THREE.Points(geo, new THREE.PointsMaterial({
    size: 1.55, vertexColors: true, transparent: true, opacity: 0.85,
    depthWrite: false, sizeAttenuation: true, fog: false, toneMapped: false
  }));
  starsPoints.frustumCulled = false;
  scene.add(starsPoints);
}

function makeCelestialTexture(isSun = false) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, isSun ? 10 : 14, 64, 64, 64);
  if (isSun) {
    g.addColorStop(0, 'rgba(255,252,235,1)');
    g.addColorStop(0.28, 'rgba(255,220,145,0.92)');
    g.addColorStop(0.55, 'rgba(255,165,65,0.28)');
    g.addColorStop(1, 'rgba(255,120,30,0)');
  } else {
    g.addColorStop(0, 'rgba(242,247,255,1)');
    g.addColorStop(0.24, 'rgba(220,234,255,0.96)');
    g.addColorStop(0.43, 'rgba(160,190,255,0.28)');
    g.addColorStop(1, 'rgba(80,110,200,0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return KC.makeCanvasTexture(c, false);
}

const moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({
  map: makeCelestialTexture(false), color: 0xffffff, transparent: true, opacity: 0.92,
  depthWrite: false, fog: false, toneMapped: false
}));
moonSprite.scale.set(44, 44, 1);
scene.add(moonSprite);

const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
  map: makeCelestialTexture(true), color: 0xffe6b0, transparent: true, opacity: 0.95,
  depthWrite: false, fog: false, toneMapped: false
}));
sunSprite.scale.set(62, 62, 1);
scene.add(sunSprite);

/* ---------- Globals ---------- */
const FX_GLOW_TEX = KC.makeGlowTexture(0.4);

let city = null;
/* Battlefield theatres are swapped in place (see js/maps.js), so every world
   mesh hangs off this group instead of the bare scene. */
const worldRoot = new THREE.Group();
worldRoot.name = 'worldRoot';
scene.add(worldRoot);
let bfMapId = null;
let activeVehicle = null;
let activeSeat = 'driver'; // 'driver' | 'gunner' | 'passenger'
let PLAYER_TEAM = 'blue';
let nearestCar = null;
let contractMarker = null;
let playerRig = null;
let gameTime = 0;
let menuTime = 0;
let hudTimer = 0;
let minimapTimer = 0;
let areaTimer = 0;
let cullTimer = 0;
let lampSortTimer = 0;

const cars = [];
const helis = [];
const planes = [];
const boats = [];
const peds = [];
const pedBubbles = [];
const interiors = [];
let activeInterior = null;
const attachmentPickups = [];
const entityTags = [];

function createTagSprite(text, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 160; canvas.height = 40;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 26px Rajdhani, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  /* Drop shadow for readability */
  ctx.fillStyle = 'rgba(0,0,0,0.85)';
  ctx.fillText(text, 82, 22);
  ctx.fillStyle = color;
  ctx.fillText(text, 80, 20);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.4, 0.35, 1);
  return { sprite, mat, tex };
}

function createIffSprite(label = 'ALLY', color = '#5bc4ff') {
  const canvas = document.createElement('canvas');
  canvas.width = 180; canvas.height = 68;
  const ctx = canvas.getContext('2d');
  /* Military friendly IFF diamond chevron + callsign */
  ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.beginPath();
  ctx.moveTo(90, 6);
  ctx.lineTo(106, 22);
  ctx.lineTo(90, 38);
  ctx.lineTo(74, 22);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(90, 12);
  ctx.lineTo(99, 22);
  ctx.lineTo(90, 32);
  ctx.lineTo(81, 22);
  ctx.closePath();
  ctx.fill();
  if (label) {
    ctx.font = 'bold 20px Rajdhani, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.88)';
    ctx.fillText(label, 92, 54);
    ctx.fillStyle = color;
    ctx.fillText(label, 90, 52);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, depthTest: false, toneMapped: false
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.45, 0.54, 1);
  return { sprite, mat, tex };
}

function ensureTag(entity, text, color, yOffset) {
  if (entity._tag) return entity._tag;
  const tag = createTagSprite(text, color);
  tag.sprite.position.set(0, yOffset, 0);
  if (entity.group) entity.group.add(tag.sprite);
  else scene.add(tag.sprite);
  entity._tag = tag;
  entityTags.push({ entity, tag, yOffset, isFriendlyIff: false });
  return tag;
}

function ensureFriendlyIff(entity, label = 'ALLY', yOffset = 2.18, color = '#5bc4ff') {
  if (entity._tag) return entity._tag;
  const tag = createIffSprite(label, color);
  tag.sprite.position.set(0, yOffset, 0);
  if (entity.group) entity.group.add(tag.sprite);
  else scene.add(tag.sprite);
  entity._tag = tag;
  entityTags.push({ entity, tag, yOffset, isFriendlyIff: true });
  return tag;
}

function removeEntityTag(entity) {
  if (!entity || !entity._tag) return;
  if (entity._tag.sprite.parent) entity._tag.sprite.parent.remove(entity._tag.sprite);
  entity._tag.mat.dispose();
  entity._tag.tex.dispose();
  entity._tag = null;
  const idx = entityTags.findIndex((t) => t.entity === entity);
  if (idx >= 0) entityTags.splice(idx, 1);
}

function updateVehicleTags(dt) {
  const allV = cars.concat(helis, planes, boats);
  for (const v of allV) {
    /* Determine if vehicle is occupied by player, friendly ally crew, or hostiles */
    const playerDriving = (activeVehicle === v);
    let enemyNear = false;
    for (const t of thugs) {
      if (!t.alive) continue;
      if (Math.hypot(t.group.position.x - v.x, t.group.position.z - v.z) < 4) { enemyNear = true; break; }
    }
    let allyNear = !!v.allyDriver || !!v.allyGunner;
    if (!allyNear && !playerDriving && !enemyNear) {
      for (const a of allies) {
        if (!a.alive) continue;
        if (Math.hypot(a.group.position.x - v.x, a.group.position.z - v.z) < 4.2) { allyNear = true; break; }
      }
    }
    const occupied = playerDriving || allyNear || enemyNear;
    if (!occupied || v.wrecked) {
      removeEntityTag(v);
      continue;
    }
    const isFriendly = playerDriving || (!enemyNear && allyNear);
    const desiredMode = playerDriving ? 'you' : isFriendly ? 'ally' : 'enemy';
    if (v._tag && v._tagMode !== desiredMode) removeEntityTag(v);
    if (!v._tag) {
      const yOff = v.type === 'heli' || v.type === 'plane' ? 2.8 : 2.2;
      const tag = isFriendly
        ? createIffSprite(playerDriving ? 'YOU' : 'ALLY VEH', '#5bc4ff')
        : createTagSprite('ENEMY', '#ff3b3b');
      const pos = v.group ? v.group.position : { x: v.x, y: 0, z: v.z };
      tag.sprite.position.set(pos.x, (pos.y || 0) + yOff, pos.z);
      scene.add(tag.sprite);
      v._tag = tag;
      v._tagMode = desiredMode;
      entityTags.push({ entity: v, tag, yOffset: yOff, isFriendlyIff: isFriendly, worldAnchored: true });
    } else {
      const pos = v.group ? v.group.position : { x: v.x, y: 0, z: v.z };
      const yOff = v.type === 'heli' || v.type === 'plane' ? 2.8 : 2.2;
      v._tag.sprite.position.set(pos.x, (pos.y || 0) + yOff, pos.z);
    }
  }
}

function updateEntityTags(dt) {
  const px = activeVehicle ? activeVehicle.x : player.pos.x;
  const pz = activeVehicle ? activeVehicle.z : player.pos.z;
  const ewJammed = G.gameMode === 'bf' && typeof mpMatch !== 'undefined' && mpMatch.ew && mpMatch.ew.active;
  for (const t of entityTags) {
    const e = t.entity;
    if (e.alive === false || e.wrecked === true || !e.group || !e.group.parent) {
      /* remove tag */
      if (t.tag.sprite.parent) t.tag.sprite.parent.remove(t.tag.sprite);
      t.tag.mat.dispose();
      t.tag.tex.dispose();
      t.entity._tag = null;
      continue;
    }
    const pos = e.group.position;
    const d = Math.hypot(pos.x - px, pos.z - pz);
    if (t.isFriendlyIff) {
      t.tag.mat.opacity = d < 95 ? 0.96 : clamp(1 - (d - 95) / 40, 0.28, 0.96);
      t.tag.sprite.visible = !ewJammed && d < 135;
    } else {
      t.tag.mat.opacity = d < 60 ? Math.max(0.25, 1.1 - d / 40) : 0;
      t.tag.sprite.visible = !ewJammed && d < 60 && d > 2;
    }
  }
  for (let i = entityTags.length - 1; i >= 0; i--) {
    const e = entityTags[i].entity;
    if (e.alive === false || e.wrecked === true || !e.group || !e.group.parent) {
      entityTags.splice(i, 1);
    }
  }
}

/* ============================================================
   WW3 Multiplayer Mode Engine, Blackout EW & Squad Doctrines
   ============================================================ */
const TACTICAL_DOCTRINES = {
  dprk: {
    id: 'dprk',
    name: 'DPRK INFILTRATORS',
    speedMult: 1.18,
    hpMult: 0.92,
    burstBonus: 0,
    accuracyBonus: 0,
    engageRange: 44,
    damageMult: 1.0,
    roles: ['flanker', 'assaulter', 'flanker', 'assaulter']
  },
  russia: {
    id: 'russia',
    name: 'RUSSIAN HEAVY',
    speedMult: 0.96,
    hpMult: 1.28,
    burstBonus: 2,
    accuracyBonus: -0.02,
    engageRange: 54,
    damageMult: 1.1,
    roles: ['assaulter', 'assaulter', 'marksman', 'flanker']
  },
  pla: {
    id: 'pla',
    name: 'PLA PRECISION',
    speedMult: 1.04,
    hpMult: 1.06,
    burstBonus: 1,
    accuracyBonus: 0.08,
    engageRange: 64,
    damageMult: 1.05,
    roles: ['marksman', 'flanker', 'assaulter', 'marksman']
  },
  coalition: {
    id: 'coalition',
    name: 'JOINT COALITION',
    speedMult: 1.06,
    hpMult: 1.08,
    burstBonus: 1,
    accuracyBonus: 0.04,
    engageRange: 58,
    damageMult: 1.02,
    roles: ['assaulter', 'flanker', 'marksman', 'defender']
  }
};

const mpMatch = {
  mode: 'conquest',
  ended: false,
  winner: null,
  scores: { player: 0, enemy: 0 },
  targetScore: 200,
  ctf: {
    playerFlag: { side: 'player', homeX: 0, homeZ: 0, x: 0, z: 0, state: 'at_base', carrier: null, dropTimer: 0, mesh: null, ring: null },
    enemyFlag: { side: 'enemy', homeX: 0, homeZ: 0, x: 0, z: 0, state: 'at_base', carrier: null, dropTimer: 0, mesh: null, ring: null }
  },
  defense: {
    wave: 1,
    maxWaves: 5,
    phase: 'prep',
    prepTimer: 6,
    waveTotal: 0,
    waveSpawned: 0,
    waveRemaining: 0,
    coreHp: 1000,
    coreMaxHp: 1000,
    corePos: { x: 0, z: 0 },
    coreMesh: null,
    coreRing: null,
    resupplyMesh: null,
    resupplyTimer: 0,
    doctrine: 'dprk',
    artilleryTimer: 12
  },
  tdm: { hvt: null, hvtTimer: 30 },
  ew: {
    active: false,
    timer: 42,
    duration: 0,
    jammerMesh: null,
    jammerHitMesh: null,
    jammerPos: null,
    jammerHp: 0,
    jammerMaxHp: 160
  }
};

function assignTacticalProfile(actor, doctrineId = 'coalition', role = null, squadId = 0) {
  if (!actor) return actor;
  const doc = TACTICAL_DOCTRINES[doctrineId] || TACTICAL_DOCTRINES.coalition;
  const roles = doc.roles || ['assaulter', 'flanker', 'marksman', 'defender'];
  const assignedRole = role || roles[Math.abs(squadId | 0) % roles.length];
  actor.doctrine = doc.id;
  actor.tacticalRole = assignedRole;
  actor.squadId = squadId | 0;
  actor.flankSign = (actor.squadId % 2 === 0) ? 1 : -1;
  actor.speed = clamp((actor.speed || 3.6) * doc.speedMult * (assignedRole === 'flanker' || assignedRole === 'runner' ? 1.08 : assignedRole === 'marksman' ? 0.94 : 1.0), 2.5, 5.2);
  if (typeof BF_WEAPONS !== 'undefined' && G && G.gameMode === 'bf') {
    const wepIdx = assignedRole === 'marksman' ? 3 : (doc.id === 'russia' || assignedRole === 'assaulter') ? 2 : 1;
    actor.weaponSpec = BF_WEAPONS[wepIdx] || BF_WEAPONS[1];
  }
  const basePool = (typeof getMpRuleset === 'function' && G && G.gameMode === 'bf')
    ? getMpRuleset().maxHealth
    : (actor.maxHp || 105);
  actor.maxHp = Math.round(basePool * doc.hpMult);
  actor.hp = actor.maxHp;
  actor.damage = Math.round((actor.damage || 22) * doc.damageMult);
  actor.accuracy = clamp((actor.accuracy || 0.42) + doc.accuracyBonus + (assignedRole === 'marksman' ? 0.08 : 0), 0.25, 0.78);
  actor.engageRange = doc.engageRange + (assignedRole === 'marksman' ? 10 : assignedRole === 'flanker' ? -4 : 0);
  actor.burstBonus = doc.burstBonus || 0;
  return actor;
}

function defaultMapEnemyDoctrine() {
  const mapId = (city && city.mapId) || (typeof currentBfMap === 'function' ? currentBfMap().id : 'heartland');
  if (mapId === 'quarry') return 'dprk';
  if (mapId === 'north_sea' || mapId === 'crossroads' || mapId === 'kharkiv') return 'russia';
  return 'pla';
}

function computeSquadObjective(team, actor) {
  if (!actor || !bfZones.length) return null;
  const own = team === 'player' ? 'player' : 'enemy';
  const opp = team === 'player' ? 'enemy' : 'player';
  const mode = mpMatch.mode || 'conquest';
  const pos = actor.group && actor.group.position ? actor.group.position : { x: 0, z: 0 };

  if (mode === 'base_defense') {
    const core = mpMatch.defense.corePos || (city && city.spawnPoints && city.spawnPoints.player[0]) || { x: 0, z: 0 };
    if (own === 'enemy') {
      const ang = ((actor.squadId || 0) % 5 - 2) * 0.45;
      return { x: core.x + Math.sin(ang) * 7, z: core.z + Math.cos(ang) * 7 };
    }
    const ringAng = ((actor.squadId || 0) % 6) * (Math.PI / 3);
    return { x: core.x + Math.cos(ringAng) * 16, z: core.z + Math.sin(ringAng) * 16 };
  }

  if (mode === 'ctf') {
    const myFlag = own === 'player' ? mpMatch.ctf.playerFlag : mpMatch.ctf.enemyFlag;
    const targetFlag = own === 'player' ? mpMatch.ctf.enemyFlag : mpMatch.ctf.playerFlag;
    if (actor.carryingFlag) {
      return { x: myFlag.homeX, z: myFlag.homeZ };
    }
    if (myFlag.state === 'carried' && actor.tacticalRole !== 'runner') {
      return { x: myFlag.x, z: myFlag.z };
    }
    if (myFlag.state === 'dropped') {
      return { x: myFlag.x, z: myFlag.z };
    }
    if (targetFlag.state === 'carried' && targetFlag.carrier && targetFlag.carrier !== 'player') {
      const cp = targetFlag.carrier.group ? targetFlag.carrier.group.position : { x: myFlag.homeX, z: myFlag.homeZ };
      return { x: cp.x, z: cp.z };
    }
    if (actor.tacticalRole === 'defender') {
      return { x: myFlag.homeX + ((actor.squadId % 2) ? 6 : -6), z: myFlag.homeZ };
    }
    return { x: targetFlag.x, z: targetFlag.z };
  }

  if (mode === 'tdm') {
    if (mpMatch.ew.active && mpMatch.ew.jammerPos && own === 'player' && actor.tacticalRole !== 'defender') {
      return { x: mpMatch.ew.jammerPos.x, z: mpMatch.ew.jammerPos.z };
    }
    if (mpMatch.tdm.hvt && mpMatch.tdm.hvt.alive && own === 'player') {
      const hp = mpMatch.tdm.hvt.group.position;
      return { x: hp.x, z: hp.z };
    }
    const center = bfZones[0] || { x: 0, z: 0 };
    const ftId = Math.floor(Math.abs(actor.squadId || 0) / 3);
    const laneSign = (ftId % 3) - 1; /* -1 left flank, 0 center, +1 right flank */
    const memberSlot = (Math.abs(actor.squadId || 0) % 3) - 1;
    const ft = typeof getFireteam === 'function' ? getFireteam(own, ftId) : null;
    if (ft && ft.contact && (!ft.contact.expiresAt || ft.contact.expiresAt > (typeof gameTime === 'number' ? gameTime : 0))) {
      return {
        x: ft.contact.x * 0.65 + (center.x + laneSign * 22 + memberSlot * 5) * 0.35,
        z: ft.contact.z * 0.65 + (center.z + (own === 'player' ? 10 : -10)) * 0.35
      };
    }
    return {
      x: center.x + laneSign * 24 + memberSlot * 5,
      z: center.z + (own === 'player' ? 12 : -12)
    };
  }

  /* Conquest: rally whole squads onto the highest-priority objective rather than wandering */
  if (actor.tacticalRole === 'defender') {
    const threatened = bfZones.filter((z) => z.owner === own && (z.contested || z.capturing === opp));
    if (threatened.length) return threatened[0];
    const owned = bfZones.filter((z) => z.owner === own);
    if (owned.length) return owned[Math.abs(actor.squadId || 0) % owned.length];
  }
  const notOwned = bfZones.filter((z) => z.owner !== own);
  if (!notOwned.length) return bfZones[0];
  const contested = notOwned.filter((z) => z.contested || z.capturing);
  const pool = contested.length ? contested : notOwned;
  const sorted = pool.slice().sort((a, b) => dist2(pos.x, pos.z, a.x, a.z) - dist2(pos.x, pos.z, b.x, b.z));
  return sorted[Math.abs(actor.squadId || 0) % Math.min(2, sorted.length)];
}

/* Coordinate groups of 3 soldiers into fireteams for Bounding Overwatch (Base-of-Fire + Maneuver) */
const squadBoard = Object.create(null);

function getFireteamId(actor) {
  return Math.floor(Math.abs((actor && actor.squadId) || 0) / 3);
}

function getFireteam(team = 'player', ftId = 0) {
  const key = team + ':' + ftId;
  if (!squadBoard[key]) {
    squadBoard[key] = {
      team,
      id: ftId,
      laneSign: (ftId % 3) - 1,
      boundParity: 0,
      phaseTimer: 4.8 + (ftId % 3) * 0.6,
      contact: null,
      suppressingCount: 0,
      memberCount: 0
    };
  }
  return squadBoard[key];
}

function resetSquadBoard() {
  for (const k of Object.keys(squadBoard)) delete squadBoard[k];
}

function reportFireteamContact(team, ftId, x, z, y = 1.2, entity = null, now = (typeof gameTime === 'number' ? gameTime : 0)) {
  const ft = getFireteam(team, ftId);
  const contact = { x, y, z, entity, time: now, expiresAt: now + 6.0 };
  ft.contact = contact;
  /* Relay contact to nearby sibling fireteams that currently lack an active threat */
  for (const key of Object.keys(squadBoard)) {
    const other = squadBoard[key];
    if (!other || other.team !== team || other === ft) continue;
    if (!other.contact || other.contact.expiresAt <= now) {
      other.contact = { ...contact, relayed: true };
    }
  }
  return ft.contact;
}

function assignFireteamRole(actor, ft = null) {
  if (!actor) return 'base_of_fire';
  if (actor.hp < (actor.maxHp || 100) * 0.45 || actor.aiState === 'reloading' || (actor.magAmmo ?? 12) <= 1) {
    return 'cover_retreat';
  }
  if (actor.tacticalRole === 'marksman' || actor.tacticalRole === 'defender') return 'base_of_fire';
  if (actor.tacticalRole === 'flanker' || actor.tacticalRole === 'runner') return 'maneuver';
  const parity = ft ? (ft.boundParity || 0) : 0;
  return (Math.abs(actor.squadId || 0) + parity) % 2 === 0 ? 'base_of_fire' : 'maneuver';
}

function updateSquadTactics(dt, now = (typeof gameTime === 'number' ? gameTime : 0)) {
  for (const key of Object.keys(squadBoard)) {
    const ft = squadBoard[key];
    ft.memberCount = 0;
    ft.suppressingCount = 0;
    if (ft.contact && ft.contact.expiresAt <= now) ft.contact = null;
    ft.phaseTimer -= dt;
    if (ft.phaseTimer <= 0) {
      ft.boundParity ^= 1;
      ft.phaseTimer = 4.8 + Math.random() * 1.6;
    }
  }
  if (typeof allies !== 'undefined') {
    for (let i = 0; i < allies.length; i++) {
      const a = allies[i];
      if (!a || !a.alive) continue;
      const ft = getFireteam('player', getFireteamId(a));
      ft.memberCount++;
      if (a.aiState === 'firing' || a.aiState === 'suppressing') ft.suppressingCount++;
    }
  }
  if (typeof thugs !== 'undefined') {
    for (let i = 0; i < thugs.length; i++) {
      const t = thugs[i];
      if (!t || !t.alive || !t.military) continue;
      const ft = getFireteam('enemy', getFireteamId(t));
      ft.memberCount++;
      if (t.aiState === 'firing' || t.aiState === 'suppressing') ft.suppressingCount++;
    }
  }
}
const bfZones = [];
let bfZoneLayout = null;
let bfSpawnLayout = null;
let bfScores = { player: 0, enemy: 0 };
let bfTickets = { player: 200, enemy: 200 };
let bfSelectedClass = 'assault';
let bfReinforceTimer = 14;
let bfConvoyTimer = 12;
let deployCamAngle = 0;
let rpRole = 'runner';
let rpMenuOpen = false;
const allies = [];

const BF_CLASSES = {
  assault: { name: 'ASSAULT', weapon: 1, armor: 60, grenades: 3, attachments: ['grip'] },
  recon: { name: 'RECON', weapon: 3, armor: 40, grenades: 2, attachments: ['scope', 'silencer'] },
  breacher: { name: 'BREACHER', weapon: 6, armor: 85, grenades: 4, attachments: ['laser', 'extmag'] },
  support: { name: 'SUPPORT', weapon: 7, armor: 100, grenades: 3, attachments: ['heavy_barrel', 'fmj'] },
  specops: { name: 'SPEC-OPS', weapon: 5, armor: 55, grenades: 3, attachments: ['silencer', 'laser'] },
  marksman: { name: 'MARKSMAN', weapon: 8, armor: 50, grenades: 2, attachments: ['scope', 'angled_grip'] },
  antiarmor: { name: 'ANTI-ARMOR', weapon: 4, armor: 70, grenades: 2, attachments: [] }
};

const RP_ROLES = {
  runner: { name: 'STREET RUNNER', cash: 500, armor: 50, weapon: 0, grenades: 3, attachments: [], friendlyCops: false, regenMult: 1.0 },
  officer: { name: 'POLICE OFFICER', cash: 600, armor: 100, weapon: 2, grenades: 2, attachments: ['grip'], friendlyCops: true, regenMult: 1.0 },
  medic: { name: 'FIELD MEDIC', cash: 550, armor: 65, weapon: 0, grenades: 2, attachments: [], friendlyCops: false, regenMult: 2.2 },
  hitman: { name: 'SYNDICATE HITMAN', cash: 750, armor: 50, weapon: 3, grenades: 3, attachments: ['silencer', 'scope'], friendlyCops: false, regenMult: 1.0 }
};

let interiorReturnPos = null;
const cops = [];
const thugs = [];
const keys = Object.create(null);
const DEFAULT_CONTROL_BINDINGS = {
  moveForward: { label: 'Move forward', category: 'MOVEMENT', key: 'KeyW', pad: { kind: 'axis', index: 1, direction: -1 } },
  moveBackward: { label: 'Move backward', category: 'MOVEMENT', key: 'KeyS', pad: { kind: 'axis', index: 1, direction: 1 } },
  moveLeft: { label: 'Move left', category: 'MOVEMENT', key: 'KeyA', pad: { kind: 'axis', index: 0, direction: -1 } },
  moveRight: { label: 'Move right', category: 'MOVEMENT', key: 'KeyD', pad: { kind: 'axis', index: 0, direction: 1 } },
  jump: { label: 'Jump / Vault / handbrake', category: 'MOVEMENT', key: 'Space', pad: { kind: 'button', index: 0 } },
  sprint: { label: 'Sprint / boost', category: 'MOVEMENT', key: 'ShiftLeft', pad: { kind: 'button', index: 10 } },
  crouch: { label: 'Crouch · Hold = Prone / vehicle seat', category: 'MOVEMENT', key: 'KeyC', pad: { kind: 'button', index: 1 } },
  leanLeft: { label: 'Lean left', category: 'MOVEMENT', key: 'KeyQ', pad: { kind: 'button', index: 4 } },
  leanRight: { label: 'Lean right', category: 'MOVEMENT', key: 'KeyE', pad: { kind: 'button', index: 5 } },
  lookLeft: { label: 'Look left', category: 'MOVEMENT', key: null, pad: { kind: 'axis', index: 2, direction: -1 } },
  lookRight: { label: 'Look right', category: 'MOVEMENT', key: null, pad: { kind: 'axis', index: 2, direction: 1 } },
  lookUp: { label: 'Look up', category: 'MOVEMENT', key: null, pad: { kind: 'axis', index: 3, direction: -1 } },
  lookDown: { label: 'Look down', category: 'MOVEMENT', key: null, pad: { kind: 'axis', index: 3, direction: 1 } },
  fire: { label: 'Fire', category: 'COMBAT', key: null, pad: { kind: 'button', index: 7 } },
  aim: { label: 'Aim', category: 'COMBAT', key: null, pad: { kind: 'button', index: 6 } },
  reload: { label: 'Reload', category: 'COMBAT', key: 'KeyR', pad: { kind: 'button', index: 2 } },
  grenade: { label: 'Throw grenade', category: 'COMBAT', key: 'KeyG', pad: { kind: 'button', index: 5, modifier: 8 } },
  melee: { label: 'Melee', category: 'COMBAT', key: 'KeyX', pad: { kind: 'button', index: 11 } },
  weaponReady: { label: 'Lower / raise weapon', category: 'COMBAT', key: 'KeyU', pad: { kind: 'button', index: 11, modifier: 8 } },
  weapon1: { label: 'Weapon slot 1', category: 'COMBAT', key: 'Digit1', pad: { kind: 'button', index: 4 } },
  weapon2: { label: 'Weapon slot 2', category: 'COMBAT', key: 'Digit2', pad: { kind: 'button', index: 5 } },
  weapon3: { label: 'Weapon slot 3', category: 'COMBAT', key: 'Digit3', pad: { kind: 'button', index: 4, modifier: 8 } },
  weapon4: { label: 'Weapon slot 4', category: 'COMBAT', key: 'Digit4', pad: { kind: 'button', index: 2, modifier: 8 } },
  weapon5: { label: 'Weapon slot 5', category: 'COMBAT', key: 'Digit5', pad: { kind: 'button', index: 3, modifier: 8 } },
  vehicleAim: { label: 'Vehicle aim', category: 'VEHICLES', key: null, pad: { kind: 'button', index: 4 } },
  vehicleFire: { label: 'Vehicle fire', category: 'VEHICLES', key: null, pad: { kind: 'button', index: 5 } },
  throttle: { label: 'Throttle / helicopter lift', category: 'VEHICLES', key: 'KeyW', pad: { kind: 'button', index: 7 } },
  brake: { label: 'Brake / helicopter lower', category: 'VEHICLES', key: 'KeyS', pad: { kind: 'button', index: 6 } },
  horn: { label: 'Vehicle horn', category: 'VEHICLES', key: 'KeyH', pad: { kind: 'button', index: 11 } },
  interact: { label: 'Interact', category: 'ACTIONS', key: 'KeyE', pad: { kind: 'axis', index: 2, direction: -1, modifier: 8 } },
  enterVehicle: { label: 'Enter / exit vehicle', category: 'ACTIONS', key: 'KeyF', pad: { kind: 'button', index: 3 } },
  flashlight: { label: 'Flashlight', category: 'ACTIONS', key: 'KeyL', pad: { kind: 'button', index: 12 } },
  camera: { label: 'Change camera', category: 'ACTIONS', key: 'KeyV', pad: { kind: 'button', index: 13 } },
  zoomIn: { label: 'Zoom in', category: 'ACTIONS', key: 'KeyB', pad: { kind: 'button', index: 15 } },
  zoomOut: { label: 'Zoom out', category: 'ACTIONS', key: null, pad: { kind: 'button', index: 14 } },
  opticCycle: { label: 'Cycle optic', category: 'ACTIONS', key: 'KeyP', pad: { kind: 'axis', index: 3, direction: -1, modifier: 8 } },
  nightVision: { label: 'Night vision', category: 'ACTIONS', key: 'KeyI', pad: { kind: 'button', index: 12, modifier: 8 } },
  thermal: { label: 'Thermal vision', category: 'ACTIONS', key: 'KeyO', pad: { kind: 'button', index: 13, modifier: 8 } },
  weather: { label: 'Cycle weather', category: 'ACTIONS', key: 'KeyN', pad: { kind: 'button', index: 14, modifier: 8 } },
  timeOfDay: { label: 'Advance time', category: 'ACTIONS', key: 'KeyK', pad: { kind: 'button', index: 15, modifier: 8 } },
  roleplayMenu: { label: 'Roleplay menu', category: 'ACTIONS', key: 'KeyH', pad: { kind: 'button', index: 1, modifier: 8 } },
  callCrew: { label: 'Call vehicle crew', category: 'ACTIONS', key: 'KeyZ', pad: { kind: 'button', index: 10, modifier: 8 } },
  mapOrMute: { label: 'Battlefield map / mute', category: 'ACTIONS', key: 'KeyM', pad: { kind: 'button', index: 9, modifier: 8 } },
  voiceMode: { label: 'Voice mode', category: 'ACTIONS', key: 'KeyY', pad: { kind: 'button', index: 6, modifier: 8 } },
  voicePushToTalk: { label: 'Push to talk', category: 'ACTIONS', key: 'KeyT', pad: { kind: 'button', index: 7, modifier: 8 } },
  gunsmith: { label: 'In-game Gunsmith', category: 'ACTIONS', key: 'Backquote', pad: { kind: 'axis', index: 3, direction: 1, modifier: 8 } },
  pause: { label: 'Pause', category: 'MENUS', key: 'Escape', pad: { kind: 'button', index: 9 } },
  uiConfirm: { label: 'Menu confirm', category: 'MENUS', key: 'Enter', pad: { kind: 'button', index: 0 } },
  uiBack: { label: 'Menu back', category: 'MENUS', key: 'Escape', pad: { kind: 'button', index: 1 } },
  uiUp: { label: 'Menu up', category: 'MENUS', key: 'ArrowUp', pad: { kind: 'button', index: 12 } },
  uiDown: { label: 'Menu down', category: 'MENUS', key: 'ArrowDown', pad: { kind: 'button', index: 13 } },
  uiLeft: { label: 'Menu left', category: 'MENUS', key: 'ArrowLeft', pad: { kind: 'button', index: 14 } },
  uiRight: { label: 'Menu right', category: 'MENUS', key: 'ArrowRight', pad: { kind: 'button', index: 15 } }
};

function isValidPadBinding(binding) {
  return binding === null || (binding && (binding.modifier === undefined ||
    (Number.isInteger(binding.modifier) && binding.modifier >= 0 && binding.modifier < 32 && binding.modifier !== binding.index)) && (
    (binding.kind === 'button' && Number.isInteger(binding.index) && binding.index >= 0 && binding.index < 32) ||
    (binding.kind === 'axis' && Number.isInteger(binding.index) && binding.index >= 0 && binding.index < 8 && (binding.direction === -1 || binding.direction === 1))
  ));
}

function loadControlBindings() {
  let saved = {};
  try {
    const stored = localStorage.getItem('polygone_control_bindings');
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) saved = parsed;
      else console.warn('Ignoring invalid saved control bindings.');
    }
  } catch (error) {
    console.warn('Could not load saved control bindings:', error);
  }
  return Object.fromEntries(Object.entries(DEFAULT_CONTROL_BINDINGS).map(([id, defaults]) => {
    const binding = saved[id] || {};
    const key = binding.key === null || (typeof binding.key === 'string' && binding.key.length <= 32)
      ? binding.key
      : defaults.key;
    const legacyHorn = id === 'horn' && binding.pad && binding.pad.kind === 'button' && binding.pad.index === 10 && binding.pad.modifier === undefined;
    const legacyDefault = legacyHorn || (defaults.pad && defaults.pad.modifier === 8 &&
      (binding.pad === null ||
        (id === 'voiceMode' && binding.pad && binding.pad.kind === 'button' && binding.pad.index === 8 && binding.pad.modifier === undefined) ||
        (id === 'interact' && binding.pad && binding.pad.kind === 'button' && binding.pad.index === 3 && binding.pad.modifier === undefined)));
    const pad = !legacyDefault && isValidPadBinding(binding.pad)
      ? (binding.pad && { ...binding.pad })
      : (defaults.pad && { ...defaults.pad });
    return [id, { ...defaults, key, pad }];
  }));
}

const controlBindings = loadControlBindings();

function saveControlBindings() {
  try {
    const saved = Object.fromEntries(Object.entries(controlBindings).map(([id, binding]) => [
      id,
      { key: binding.key, pad: binding.pad }
    ]));
    localStorage.setItem('polygone_control_bindings', JSON.stringify(saved));
  } catch (error) {
    console.error('Could not save control bindings:', error);
    notify('CONTROLS', 'INPUTS COULD NOT BE SAVED');
  }
}

function isControlDown(action) {
  const key = controlBindings[action] && controlBindings[action].key;
  return !!key && !!keys[key];
}

function hasControlKey(code, action) {
  return !!code && !!controlBindings[action] && controlBindings[action].key === code;
}

function formatControlKey(code) {
  if (!code) return 'UNBOUND';
  const named = { Space: 'SPACE', Escape: 'ESC', Enter: 'ENTER', Backspace: 'BACKSPACE', ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT' };
  if (named[code]) return named[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `NUM ${code.slice(6)}`;
  if (code.endsWith('Left')) return `L ${code.slice(0, -4).toUpperCase()}`;
  if (code.endsWith('Right')) return `R ${code.slice(0, -5).toUpperCase()}`;
  return code.toUpperCase();
}

let controllerLayoutPref = 'auto';
try {
  const savedPadLayout = localStorage.getItem('polygone_pad_prompts');
  if (savedPadLayout === 'auto' || savedPadLayout === 'xinput' || savedPadLayout === 'playstation') {
    controllerLayoutPref = savedPadLayout;
  }
} catch (err) {}

function getActiveControllerLayout() {
  if (controllerLayoutPref === 'xinput' || controllerLayoutPref === 'playstation') return controllerLayoutPref;
  return state && state.gamepadProfile === 'playstation' ? 'playstation' : 'xinput';
}

function setControllerLayoutPref(pref) {
  controllerLayoutPref = (pref === 'xinput' || pref === 'playstation') ? pref : 'auto';
  try { localStorage.setItem('polygone_pad_prompts', controllerLayoutPref); } catch (err) {}
  syncControllerPromptUI();
  if ($('controls-modal') && !$('controls-modal').classList.contains('hidden')) renderControlSettings();
  updateHUD();
}

function syncControllerPromptUI() {
  const layout = getActiveControllerLayout();
  const isPS = layout === 'playstation';
  const select = $('controller-layout');
  if (select && select.value !== controllerLayoutPref) select.value = controllerLayoutPref;
  const padEl = $('hud-gamepad');
  if (padEl) padEl.textContent = isPS ? '🎮 PLAYSTATION' : '🎮 XINPUT';
  const modeHint = $('mode-control-hint');
  if (modeHint) {
    modeHint.textContent = isPS
      ? 'NAVIGATE WITH MOUSE, ARROWS + ENTER, OR PLAYSTATION D-PAD / STICK + ✕ CONFIRM · ○ BACK'
      : 'NAVIGATE WITH MOUSE, ARROWS + ENTER, OR D-PAD / STICK + CONFIRM (A / ✕ · B / ○)';
  }
  const campHint = $('campaign-control-hint');
  if (campHint) {
    campHint.textContent = isPS
      ? 'MOUSE + KEYBOARD · PLAYSTATION (✕ CONFIRM · ○ BACK)'
      : 'MOUSE + KEYBOARD · XINPUT (A/B) · PLAYSTATION (✕/○)';
  }
}

function formatControlPad(binding, layout = getActiveControllerLayout()) {
  if (!binding) return 'UNBOUND';
  const buttons = layout === 'playstation'
    ? ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'SHARE', 'OPTIONS', 'L3', 'R3', 'D-PAD ↑', 'D-PAD ↓', 'D-PAD ←', 'D-PAD →']
    : ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'BACK', 'START', 'L3', 'R3', 'D-PAD ↑', 'D-PAD ↓', 'D-PAD ←', 'D-PAD →'];
  const modifier = binding.modifier === undefined ? '' : `${buttons[binding.modifier] || `BUTTON ${binding.modifier + 1}`} + `;
  if (binding.kind === 'axis') {
    const axis = ['LS X', 'LS Y', 'RS X', 'RS Y', 'AXIS 5', 'AXIS 6', 'AXIS 7', 'AXIS 8'][binding.index] || `AXIS ${binding.index + 1}`;
    return `${modifier}${axis} ${binding.direction < 0 ? '−' : '+'}`;
  }
  return modifier + (buttons[binding.index] || `BUTTON ${binding.index + 1}`);
}

function renderControlSettings() {
  const container = $('controls-bindings');
  if (!container) return;
  container.replaceChildren();
  let category = '';
  for (const [action, binding] of Object.entries(controlBindings)) {
    if (binding.category !== category) {
      category = binding.category;
      const heading = document.createElement('h3');
      heading.className = 'controls-category';
      heading.textContent = category;
      container.appendChild(heading);
    }
    const row = document.createElement('div');
    row.className = 'control-binding-row';
    const label = document.createElement('span');
    label.className = 'control-binding-name';
    label.textContent = binding.label;
    row.appendChild(label);

    for (const device of ['key', 'gamepad']) {
      const currentBinding = device === 'key' ? binding.key : binding.pad;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `control-bind-btn${pendingControlCapture && pendingControlCapture.action === action && pendingControlCapture.device === device ? ' listening' : ''}`;
      button.textContent = pendingControlCapture && pendingControlCapture.action === action && pendingControlCapture.device === device
        ? 'PRESS INPUT…'
        : device === 'key' ? formatControlKey(currentBinding) : formatControlPad(currentBinding);
      button.setAttribute('aria-label', `${binding.label}, ${device === 'key' ? 'keyboard' : 'controller'}: ${button.textContent}`);
      button.addEventListener('click', () => {
        pendingControlCapture = { action, device };
        renderControlSettings();
        const next = container.querySelector('.control-bind-btn[aria-label*="PRESS INPUT"]');
        if (next) next.focus();
      });
      row.appendChild(button);
    }
    container.appendChild(row);
  }
}

function openControlsModal() {
  const modal = $('controls-modal');
  if (!modal) return;
  controlsReturnFocus = document.activeElement;
  pendingControlCapture = null;
  modal.classList.remove('hidden');
  menuFocusScreen = null;
  syncControllerPromptUI();
  renderControlSettings();
  focusMenuDefault(modal);
  G.sound.ui();
}

function closeControlsModal() {
  const modal = $('controls-modal');
  if (!modal) return;
  modal.classList.add('hidden');
  pendingControlCapture = null;
  if (controlsReturnFocus && controlsReturnFocus.isConnected) focusMenuElement(controlsReturnFocus);
  controlsReturnFocus = null;
  menuFocusScreen = activeMenuScreen();
  G.sound.ui();
}

function resetControlBindings() {
  for (const [action, defaults] of Object.entries(DEFAULT_CONTROL_BINDINGS)) {
    controlBindings[action].key = defaults.key;
    controlBindings[action].pad = defaults.pad && { ...defaults.pad };
  }
  pendingControlCapture = null;
  saveControlBindings();
  renderControlSettings();
  notify('CONTROLS', 'DEFAULT INPUTS RESTORED');
}

const pointer = { locked: false, firing: false, aiming: false, sensitivity: 1.0 };
const DEFAULT_CAMERA_FOV = 60;
const storedCameraFov = Number.parseFloat(readStore('polygone_fov', String(DEFAULT_CAMERA_FOV)));
let cameraFov = clamp(Number.isFinite(storedCameraFov) ? storedCameraFov : DEFAULT_CAMERA_FOV, 55, 110);
const raycaster = new THREE.Raycaster();

function getCameraFov(reference = 75) {
  return clamp(cameraFov + reference - 75, 55, 110);
}

function syncCameraFovControls() {
  for (const [sliderId, outputId] of [['fov-slider', 'fov-value'], ['pause-fov-slider', 'pause-fov-value']]) {
    const slider = $(sliderId);
    const output = $(outputId);
    if (slider) slider.value = String(cameraFov);
    if (output) output.textContent = `${Math.round(cameraFov)}°`;
  }
}

function setCameraFov(value) {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed)) return;
  cameraFov = clamp(parsed, 55, 110);
  writeStore('polygone_fov', String(cameraFov));
  syncCameraFovControls();
}

const G = {
  gameMode: 'gtb',
  mpMode: 'conquest',
  mpRuleset: 'core',
  mode: 'menu',
  sound: new SoundEngine(),
  city: null,
  muted: false,
  loadError: null
};

const WEAPONS = [
  { name: '9MM PISTOL', slot: '01', mag: 12, damage: 42, rate: 0.17, spread: 0.011, adsSpread: 0.0035, moveSpread: 0.022, range: 110, falloff: 0.55, velocity: 380, damageTiers: [[16, 40], [30, 30], [Infinity, 22]], hitMults: { head: 1.6, upperTorso: 1.05, lowerTorso: 1.0, limb: 0.9 }, penetration: 0.48, recoil: 0.013, recoilH: 0.005, reload: 1.25, sound: 'pistol', headMult: 2.8, torsoMult: 0.88, limbMult: 0.45 },
  { name: 'VECTOR CARBINE', slot: '02', mag: 24, damage: 55, rate: 0.095, spread: 0.007, adsSpread: 0.002, moveSpread: 0.016, range: 175, falloff: 0.72, velocity: 780, damageTiers: [[26, 28], [46, 23], [Infinity, 19]], hitMults: { head: 1.6, upperTorso: 1.0, lowerTorso: 1.0, limb: 0.92 }, penetration: 0.60, recoil: 0.0085, recoilH: 0.0038, reload: 1.6, sound: 'rifle', headMult: 2.8, torsoMult: 0.95, limbMult: 0.50 },
  { name: 'PUMP SHOTGUN', slot: '03', mag: 8, damage: 240, rate: 0.82, spread: 0.026, adsSpread: 0.018, moveSpread: 0.04, range: 48, falloff: 0.18, velocity: 420, damageTiers: [[11, 200], [22, 112], [Infinity, 56]], hitMults: { head: 1.5, upperTorso: 1.1, lowerTorso: 1.0, limb: 0.85 }, penetration: 0.42, recoil: 0.024, recoilH: 0.010, reload: 2.2, sound: 'shotgun', headMult: 2.2, torsoMult: 0.95, limbMult: 0.65, pellets: 8 },
  { name: 'SNIPER RIFLE', slot: '04', mag: 5, damage: 118, rate: 0.85, spread: 0.0012, adsSpread: 0.0003, moveSpread: 0.010, range: 300, falloff: 0.88, velocity: 1020, damageTiers: [[65, 90], [120, 80], [Infinity, 72]], hitMults: { head: 2.8, upperTorso: 1.25, lowerTorso: 1.0, limb: 0.85 }, penetration: 0.85, recoil: 0.025, recoilH: 0.007, reload: 2.6, sound: 'sniper', headMult: 3.5, torsoMult: 0.96, limbMult: 0.55, scoped: true },
  { name: 'MICRO-UZI SMG', slot: '05', mag: 32, damage: 34, rate: 0.068, spread: 0.010, adsSpread: 0.003, moveSpread: 0.018, range: 135, falloff: 0.6, velocity: 420, damageTiers: [[16, 26], [30, 20], [Infinity, 16]], hitMults: { head: 1.55, upperTorso: 1.0, lowerTorso: 1.0, limb: 0.9 }, penetration: 0.46, recoil: 0.0085, recoilH: 0.0045, reload: 1.45, sound: 'rifle', headMult: 2.5, torsoMult: 0.92, limbMult: 0.50 },
  { name: 'RPG-7 LAUNCHER', slot: '06', mag: 1, damage: 340, rate: 1.35, spread: 0.006, adsSpread: 0.002, moveSpread: 0.02, range: 240, falloff: 1.0, velocity: 58, damageTiers: [[Infinity, 340]], hitMults: { head: 1, upperTorso: 1, lowerTorso: 1, limb: 1 }, penetration: 1.0, recoil: 0.05, recoilH: 0.012, reload: 2.4, sound: 'rocket', kind: 'rocket', blastRadius: 8.5, headMult: 1, torsoMult: 1, limbMult: 1 },
];

const BF_WEAPONS = [
  { ...WEAPONS[0], name: 'M1911 .45 PISTOL', mag: 8, damage: 42, rate: 0.20, spread: 0.011, adsSpread: 0.0032, range: 110, velocity: 360, damageTiers: [[16, 42], [30, 32], [Infinity, 24]], hitMults: { head: 1.6, upperTorso: 1.1, lowerTorso: 1.0, limb: 0.9 }, penetration: 0.50, reload: 1.4 },
  { ...WEAPONS[1], name: 'M4A1 CARBINE', mag: 30, damage: 28, rate: 0.075, spread: 0.008, adsSpread: 0.0018, range: 190, velocity: 840, damageTiers: [[28, 28], [48, 23], [Infinity, 19]], hitMults: { head: 1.6, upperTorso: 1.0, lowerTorso: 1.0, limb: 0.92 }, penetration: 0.62, reload: 1.7 },
  { ...WEAPONS[2], name: 'AK-47 ASSAULT RIFLE', mag: 30, damage: 35, rate: 0.107, spread: 0.011, adsSpread: 0.0035, moveSpread: 0.022, range: 185, velocity: 715, damageTiers: [[32, 35], [55, 30], [Infinity, 26]], hitMults: { head: 1.6, upperTorso: 1.15, lowerTorso: 1.0, limb: 0.9 }, penetration: 0.72, recoil: 0.012, reload: 1.9, pellets: 1 },
  { ...WEAPONS[3], name: 'M24 MARKSMAN RIFLE', mag: 5, damage: 90, rate: 0.85, velocity: 1020, damageTiers: [[65, 90], [120, 80], [Infinity, 72]], hitMults: { head: 2.8, upperTorso: 1.25, lowerTorso: 1.0, limb: 0.85 }, penetration: 0.85 },
  { name: 'RPG-7 ROCKET LAUNCHER', slot: '05', mag: 3, damage: 190, rate: 0.9, spread: 0, adsSpread: 0, moveSpread: 0, range: 220, falloff: 0.72, velocity: 46, damageTiers: [[Infinity, 190]], hitMults: { head: 1, upperTorso: 1, lowerTorso: 1, limb: 1 }, penetration: 1.0, recoil: 0.065, recoilH: 0.02, reload: 2.8, sound: 'rocket', headMult: 1, torsoMult: 1, limbMult: 1, kind: 'rocket', blastRadius: 9.5 },
  { name: 'MP7A1 PDW', slot: '06', mag: 40, damage: 25, rate: 0.063, spread: 0.0065, adsSpread: 0.0018, moveSpread: 0.012, range: 145, falloff: 0.62, velocity: 620, damageTiers: [[16, 25], [28, 20], [Infinity, 16]], hitMults: { head: 1.55, upperTorso: 1.0, lowerTorso: 1.0, limb: 0.9 }, penetration: 0.52, recoil: 0.0072, recoilH: 0.0035, reload: 1.45, sound: 'rifle', headMult: 2.6, torsoMult: 0.92, limbMult: 0.50 },
  { name: 'M870 BREACHER', slot: '07', mag: 8, damage: 208, rate: 0.78, spread: 0.024, adsSpread: 0.015, moveSpread: 0.036, range: 52, falloff: 0.22, velocity: 430, damageTiers: [[10, 208], [19, 120], [Infinity, 56]], hitMults: { head: 1.5, upperTorso: 1.1, lowerTorso: 1.0, limb: 0.85 }, penetration: 0.44, recoil: 0.023, recoilH: 0.009, reload: 2.0, sound: 'shotgun', headMult: 2.2, torsoMult: 0.95, limbMult: 0.65, pellets: 8 },
  { name: 'M249 SAW LMG', slot: '08', mag: 75, damage: 30, rate: 0.08, spread: 0.010, adsSpread: 0.0026, moveSpread: 0.024, range: 210, falloff: 0.78, velocity: 880, damageTiers: [[36, 30], [60, 25], [Infinity, 22]], hitMults: { head: 1.6, upperTorso: 1.08, lowerTorso: 1.0, limb: 0.92 }, penetration: 0.80, recoil: 0.0105, recoilH: 0.005, reload: 2.9, sound: 'rifle', headMult: 2.8, torsoMult: 0.98, limbMult: 0.55 },
  { name: 'MK14 EBR DMR', slot: '09', mag: 15, damage: 58, rate: 0.24, spread: 0.004, adsSpread: 0.0008, moveSpread: 0.014, range: 260, falloff: 0.85, velocity: 960, damageTiers: [[45, 58], [85, 48], [Infinity, 42]], hitMults: { head: 2.0, upperTorso: 1.2, lowerTorso: 1.0, limb: 0.9 }, penetration: 0.84, recoil: 0.018, recoilH: 0.0055, reload: 2.1, sound: 'sniper', headMult: 3.2, torsoMult: 0.98, limbMult: 0.55, scoped: true }
];

const MP_RULESETS = {
  core: { id: 'core', name: 'CORE (100 HP)', shortName: 'CORE', maxHealth: 100, startArmor: 0, regenDelay: 5.0, regenRate: 18 },
  hardcore: { id: 'hardcore', name: 'HARDCORE (30 HP)', shortName: 'HARDCORE', maxHealth: 30, startArmor: 0, regenDelay: 999, regenRate: 0 }
};

function getMpRuleset(id = null) {
  let key = id || (typeof G !== 'undefined' && G.mpRuleset);
  if (!key && typeof readStore === 'function') key = readStore('polygone_mp_ruleset', 'core');
  return MP_RULESETS[key] || MP_RULESETS.core;
}

function setMpRuleset(id) {
  const next = MP_RULESETS[id] ? id : 'core';
  if (typeof G !== 'undefined') G.mpRuleset = next;
  if (typeof writeStore === 'function') writeStore('polygone_mp_ruleset', next);
  if (typeof syncMultiplayerSetupUI === 'function') syncMultiplayerSetupUI();
  return MP_RULESETS[next];
}

/* Barrel/suppressor attachments extend discrete range drop-off thresholds cleanly without inflating base damage. */
function getRangeMultiplier(attachments = []) {
  const list = Array.isArray(attachments) ? attachments : [];
  return (list.includes('silencer') ? 1.15 : 1.0)
    * (list.includes('scope') ? 1.10 : 1.0)
    * (list.includes('heavy_barrel') ? 1.20 : 1.0);
}

function getBulletVelocity(weapon, attachments = []) {
  const list = Array.isArray(attachments) ? attachments : [];
  return Math.max(1, (weapon && weapon.velocity) || 800) * (list.includes('heavy_barrel') ? 1.18 : 1.0);
}

/* CoD step-function range damage lookup: flat max damage within each meter tier, discrete drop past threshold. */
function getTieredBaseDamage(weapon, distance = 0, attachments = []) {
  if (!weapon) return 0;
  const tiers = Array.isArray(weapon.damageTiers) && weapon.damageTiers.length
    ? weapon.damageTiers
    : [[Infinity, weapon.damage || 25]];
  const mult = getRangeMultiplier(attachments);
  const d = Math.max(0, distance);
  for (let i = 0; i < tiers.length; i++) {
    const threshold = tiers[i][0] === Infinity ? Infinity : tiers[i][0] * mult;
    if (d <= threshold) return tiers[i][1];
  }
  return tiers[tiers.length - 1][1];
}

/* Splits generic torso hits into upperTorso (chest) vs lowerTorso (stomach) by impact elevation. */
function resolveHitZone(rawPart, hitY = 1.2, targetBaseY = 0, crouching = false) {
  if (rawPart === 'head') return 'head';
  if (rawPart === 'limb') return 'limb';
  if (rawPart === 'upperTorso' || rawPart === 'lowerTorso') return rawPart;
  const chestThreshold = crouching ? 0.78 : 1.08;
  return (hitY - targetBaseY) >= chestThreshold ? 'upperTorso' : 'lowerTorso';
}

/* Core CoD impact formula: BaseDamage(Distance) * StoppingPower * HitboxMult * PenetrationModifier. */
function computeWeaponDamage({ weapon, distance = 0, zone = 'upperTorso', attachments = [], penetrated = false, stoppingPower = false }) {
  if (!weapon) return 0;
  const list = Array.isArray(attachments) ? attachments : [];
  const base = getTieredBaseDamage(weapon, distance, list);
  const hitMults = weapon.hitMults || { head: 1.6, upperTorso: 1.05, lowerTorso: 1.0, limb: 0.9 };
  const zoneMult = hitMults[zone] ?? hitMults.lowerTorso ?? 1.0;
  const spMult = stoppingPower ? 1.30 : 1.0;
  const basePen = weapon.penetration ?? 0.6;
  const penMult = penetrated ? Math.min(0.96, basePen * (list.includes('fmj') ? 1.35 : 1.0)) : 1.0;
  const pellets = Math.max(1, weapon.pellets || 1);
  return (base * spMult * zoneMult * penMult) / pellets;
}

/* Quantitative STK + base TTK + ballistic travel time calculator for any weapon/range/ruleset. */
function computeWeaponMetrics(weapon, distance = 0, zone = 'upperTorso', targetHealth = 100, attachments = [], stoppingPower = false) {
  const dmgPerShot = computeWeaponDamage({ weapon, distance, zone, attachments, penetrated: false, stoppingPower }) * Math.max(1, weapon.pellets || 1);
  const stk = Math.max(1, Math.ceil(Math.max(1, targetHealth) / Math.max(0.01, dmgPerShot)));
  const rate = Math.max(0.01, weapon.rate || 0.1);
  const rpm = 60 / rate;
  const ttkBaseMs = (stk - 1) * (60000 / rpm);
  const velocity = getBulletVelocity(weapon, attachments);
  const travelMs = (Math.max(0, distance) / velocity) * 1000;
  return {
    damage: dmgPerShot,
    stk,
    rpm,
    ttkBaseMs,
    travelMs,
    ttkActualMs: ttkBaseMs + travelMs
  };
}

function getWeaponSpec(index = state.weapon) {
  return (G.gameMode === 'bf' ? BF_WEAPONS : WEAPONS)[index];
}

function getWeaponAttachments(index = state.weapon) {
  const configured = KC.getWeaponCustomization(KC.charConfig, G.gameMode, index).attachments;
  return configured === null ? player.attachments : configured;
}

function getWeaponOpticSetting(index = state.weapon) {
  const configured = KC.getWeaponCustomization(KC.charConfig, G.gameMode, index);
  return (configured && configured.optic && configured.optic !== 'default') ? configured.optic : null;
}

function getMagazineCapacity(index = state.weapon) {
  const weapon = getWeaponSpec(index);
  return Math.round(weapon.mag * (getWeaponAttachments(index).includes('extmag') ? 1.5 : 1));
}

function weaponHasScope(weapon = getWeaponSpec(), index = state.weapon) {
  const savedOptic = (typeof KC !== 'undefined' && typeof G !== 'undefined') ? getWeaponOpticSetting(index) : null;
  const hasScopedOptic = savedOptic === 'acog' || savedOptic === 'thermal_scope' || savedOptic === 'mag';
  return !!weapon && (weapon.scoped || getWeaponAttachments(index).includes('scope') || hasScopedOptic);
}

const ZOOM_LEVELS = [1.25, 2.0, 3.2];

/* First-person optics & scopes: reticle style, color & ADS magnification. Select in Gunsmith or cycle with [P] */
const OPTICS = {
  iron: {
    id: 'iron', name: 'REFLEX OPEN', zoom: 1.0, desc: '1.0x',
    reticle: 'holo', overlay: 'none', spreadMult: 0.78, variable: false, color: 0x38ff8c
  },
  holo: {
    id: 'holo', name: 'EOTECH HOLO', zoom: 1.1, desc: '1.1x',
    reticle: 'holo', overlay: 'none', spreadMult: 0.72, variable: false, color: 0xffb13b
  },
  reddot: {
    id: 'reddot', name: 'AIMPOINT RED DOT', zoom: 1.45, desc: '1.45x',
    reticle: 'reddot', overlay: 'none', spreadMult: 0.66, variable: false, color: 0xff3326
  },
  acog: {
    id: 'acog', name: 'ACOG 2.5x PRISM', zoom: 2.5, desc: '2.5x',
    reticle: 'acog', overlay: 'none', spreadMult: 0.56, variable: false, color: 0x57e6c2, isScope: true
  },
  thermal_scope: {
    id: 'thermal_scope', name: 'FLIR THERMAL 3x', zoom: 3.0, desc: '3.0x',
    reticle: 'thermal', overlay: 'none', spreadMult: 0.52, variable: false, color: 0x62f4ff, isScope: true, thermalTint: true
  },
  mag: {
    id: 'mag', name: 'MARKSMAN 4-8x', zoom: 2.4, desc: '2.4-7.7x',
    reticle: 'lens', overlay: 'lens', spreadMult: 0.46, variable: true, color: 0xff3326, isScope: true
  }
};

function getOpticPool(weapon = getWeaponSpec(), index = state.weapon) {
  const pool = ['iron', 'holo', 'reddot', 'acog'];
  if (weaponHasScope(weapon, index)) pool.push('thermal_scope', 'mag');
  return pool;
}

function getOptic(weapon = getWeaponSpec(), index = state.weapon) {
  const pool = getOpticPool(weapon, index);
  if (pool.indexOf(player.opticId) === -1) {
    player.opticId = pool[pool.length - 1];
  }
  return OPTICS[player.opticId];
}

function getOpticZoom(weapon = getWeaponSpec()) {
  const optic = getOptic(weapon);
  const variable = optic.variable ? (ZOOM_LEVELS[player.zoomIndex] || 1.25) : 1;
  return Math.max(0.5, optic.zoom * variable);
}

const ATTACHMENTS = {
  scope: { name: 'LONG SCOPE', spreadMult: 0.5, zoomBonus: 1.5, color: 0x4a90d9 },
  grip: { name: 'VERT GRIP', recoilMult: 0.6, color: 0x57e6c2 },
  angled_grip: { name: 'ANGLED GRIP', recoilMult: 0.88, adsSpeedMult: 1.4, color: 0x67e8a8 },
  silencer: { name: 'SUPPRESSOR', flashHide: true, rangeMult: 1.15, soundMult: 0.5, color: 0x888888 },
  muzzle_brake: { name: 'MUZZLE BRAKE', recoilMult: 0.78, color: 0xaab4c0 },
  heavy_barrel: { name: 'HEAVY BARREL', rangeMult: 1.20, velocityMult: 1.18, color: 0x8ea4b8 },
  extmag: { name: 'EXT MAG', magBonus: 1.5, color: 0xffb13b },
  laser: { name: 'TAC LASER', hipSpreadMult: 0.72, color: 0xff4b4b },
  fmj: { name: 'FMJ ROUNDS', penMult: 1.35, vehicleMult: 1.25, color: 0xe6a157 }
};

const player = {
  pos: new THREE.Vector3(2, 0, 10),
  vel: new THREE.Vector3(),
  yaw: -2.35,
  pitch: 0,
  eye: 1.64,
  currentEye: 1.64,
  radius: 0.42,
  vy: 0,
  onGround: true,
  bob: 0,
  bobPhase: 0,
  footstep: 0,
  shake: 0,
  recoilPitch: 0,
  recoilYaw: 0,
  carLookYaw: 0,
  carLookPitch: 0,
  attachments: [],
  aimAssistEnabled: true,
  aimAssistPreset: 'standard',
  aimResponseCurve: 'standard',
  stickDeadzone: 0.05,
  /* New Shooter, Camera & 3P Animation state */
  cameraMode: '1p', // '1p' or '3p'
  crouching: false,
  prone: false,
  crouchPrevHeld: false,
  crouchHoldT: 0,
  crouchHoldUsed: false,
  crouchPressOrigin: 'stand',
  slideTimer: 0,
  slideDir: new THREE.Vector3(),
  lean: 0, // -1 left, 0 center, +1 right
  leanAmount: 0, // smoothed -1..+1
  aiming: false,
  adsBlend: 0,
  zoomIndex: 0,
  opticId: 'reddot',
  flashlightOn: false,
  prevYaw: -2.35,
  turnRate: 0,
  strafeAngle: 0,
  landingImpact: 0,
  vaultTimer: 0,
  cover: null
};

/* ============================================================
   Per-Game Time of Day & Weather Settings
   ============================================================ */
const WORLD_SETTINGS_OPTIONS = {
  dayNightModes: [
    { id: 'DAWN', label: 'DAWN (06:30)', time: 6 * 60 + 30 },
    { id: 'DAY', label: 'MIDDAY (12:30)', time: 12 * 60 + 30 },
    { id: 'DUSK', label: 'SUNSET (19:30)', time: 19 * 60 + 30 },
    { id: 'NIGHT', label: 'MIDNIGHT (00:00)', time: 0 },
    { id: 'CUSTOM_LOCKED', label: 'CUSTOM TIME' }
  ],
  weatherModes: [
    { id: 'CLEAR', label: 'CLEAR SKIES', weather: 'CLEAR' },
    { id: 'RAIN', label: 'RAIN', weather: 'RAIN' },
    { id: 'STORM', label: 'THUNDERSTORM', weather: 'STORM' },
    { id: 'FOG', label: 'DENSE FOG', weather: 'FOG' },
    { id: 'SNOW', label: 'MIDWEST SNOW', weather: 'SNOW' }
  ]
};

const DEFAULT_WORLD_SETTINGS = {
  dayNightMode: 'CUSTOM_LOCKED',
  startTimeMinutes: 19 * 60 + 30,
  weatherMode: 'CLEAR'
};

function normalizeWorldSettings(settings) {
  const saved = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  const validTimeMode = WORLD_SETTINGS_OPTIONS.dayNightModes.some(mode => mode.id === saved.dayNightMode);
  const validWeather = WORLD_SETTINGS_OPTIONS.weatherModes.some(mode => mode.id === saved.weatherMode);
  if (saved.dayNightMode != null && saved.dayNightMode !== 'DYNAMIC' && !validTimeMode) console.warn('Invalid time preset:', saved.dayNightMode);
  if (saved.weatherMode != null && saved.weatherMode !== 'DYNAMIC' && !validWeather) console.warn('Invalid weather preset:', saved.weatherMode);
  if (saved.startTimeMinutes != null && !Number.isFinite(saved.startTimeMinutes)) console.warn('Invalid time of day:', saved.startTimeMinutes);
  const dayNightMode = validTimeMode
    ? saved.dayNightMode : DEFAULT_WORLD_SETTINGS.dayNightMode;
  const weatherMode = validWeather
    ? saved.weatherMode : DEFAULT_WORLD_SETTINGS.weatherMode;
  const startTimeMinutes = Number.isFinite(saved.startTimeMinutes)
    ? Math.max(0, Math.min(1439, saved.startTimeMinutes)) : DEFAULT_WORLD_SETTINGS.startTimeMinutes;
  return { dayNightMode, startTimeMinutes, weatherMode };
}

function loadWorldSettings() {
  try {
    const raw = localStorage.getItem('polygone_world_settings');
    if (raw) {
      const saved = JSON.parse(raw);
      return normalizeWorldSettings(saved);
    }
  } catch (error) {
    console.warn('Could not load world settings:', error);
  }
  return { ...DEFAULT_WORLD_SETTINGS };
}

function saveWorldSettings(cfg) {
  try {
    localStorage.setItem('polygone_world_settings', JSON.stringify({ ...cfg, settingsVersion: 3 }));
  } catch (error) {
    console.warn('Could not save world settings:', error);
  }
}

const worldSettings = loadWorldSettings();

const state = {
  health: 100,
  armor: 50,
  cash: 500,
  wanted: 0,
  evadeTimer: 0,
  policeTimer: 1.5,
  lastPoliceCar: -99,
  weapon: 0,
  ammo: [12, 24, 8, 5, 32],
  fireTimer: 0,
  reloading: false,
  reloadTimer: 0,
  reloadClick: false,
  recoilPitch: 0,
  recoilYaw: 0,
  muzzleTimer: 0,
  stoppingPowerAmmo: 0,
  stoppingPowerCooldown: 0,
  weaponLowered: true,
  holstered: true,
  meleeTimer: 0,
  hornTimer: 0,
  kills: 0,
  contracts: 0,
  damageTimer: 99,
  damageFlash: 0,
  timeMinutes: 19 * 60 + 30,
  nightFactor: 0.7, // 0 = bright midday, 1 = deep night
  visionMode: 'off',
  weather: 'CLEAR', // 'CLEAR', 'RAIN', 'STORM', 'FOG', 'SNOW'
  lightningFlash: 0,
  thunderTimer: 12,
  bestCash: 0,
  firing: false,
  gamepadConnected: false,
  gamepadName: '',
  gamepadProfile: 'xinput',
  contract: {
    number: 1,
    reward: 1200,
    stage: 'travel',
    location: 'Kauffman Center',
    marker: null,
    cooldown: 0,
    remaining: 0,
    total: 0
  }
};

/* ============================================================
   Time-of-Day Lighting Engine
   ============================================================ */
const DAY_SKY_TOP = new THREE.Color(0x1f5ca8);
const DAY_SKY_HORIZON = new THREE.Color(0x8ec5fc);
const DUSK_SKY_TOP = new THREE.Color(0x131b38);
const DUSK_SKY_HORIZON = new THREE.Color(0xd96b38);
const NIGHT_SKY_TOP = new THREE.Color(0x010206);
const NIGHT_SKY_HORIZON = new THREE.Color(0x0b101c);

const workColorA = new THREE.Color();
const workColorB = new THREE.Color();

function updateDayNightCycle(dt) {
  const hours = state.timeMinutes / 60;
  /* Sun elevation angle: -1 at midnight (0h), 0 at 6h (dawn), +1 at 12h (noon), 0 at 18h (dusk) */
  const sunAngle = ((hours - 6) / 24) * Math.PI * 2;
  const sunElev = Math.sin(sunAngle);
  const sunAzim = Math.cos(sunAngle);

  const dayFactor = clamp((sunElev + 0.14) / 0.55, 0, 1);
  const nightFactor = 1 - dayFactor;
  const twilight = clamp(1 - Math.abs(sunElev) / 0.32, 0, 1);
  state.nightFactor = nightFactor;

  /* Weather darkening factor */
  const isStorm = state.weather === 'STORM';
  const isRain = state.weather === 'RAIN' || isStorm;
  const isFog = state.weather === 'FOG';
  const isSnow = state.weather === 'SNOW';
  const overcast = isStorm ? 0.58 : (isRain || isFog || isSnow) ? 0.35 : 0;

  /* Sky shader colors */
  workColorA.copy(NIGHT_SKY_TOP).lerp(DAY_SKY_TOP, dayFactor);
  if (twilight > 0) workColorA.lerp(DUSK_SKY_TOP, twilight * 0.65);
  if (overcast > 0) workColorA.lerp(new THREE.Color(0x1c222e), overcast);

  workColorB.copy(NIGHT_SKY_HORIZON).lerp(DAY_SKY_HORIZON, dayFactor);
  if (twilight > 0) workColorB.lerp(DUSK_SKY_HORIZON, twilight * 0.85);
  if (overcast > 0) workColorB.lerp(new THREE.Color(0x363e4d), overcast);

  if (state.lightningFlash > 0.01) {
    workColorA.lerp(new THREE.Color(0xdbe8ff), state.lightningFlash * 0.7);
    workColorB.lerp(new THREE.Color(0xffffff), state.lightningFlash * 0.8);
  }

  skyUniforms.uTime.value = gameTime;
  skyUniforms.uTopColor.value.copy(workColorA);
  skyUniforms.uMidColor.value.copy(workColorA).lerp(workColorB, 0.48);
  skyUniforms.uHorizonColor.value.copy(workColorB);
  skyUniforms.uGlowColor.value.setRGB(
    lerp(0.14, 0.98, twilight * 0.88 + dayFactor * 0.26),
    lerp(0.08, 0.52, twilight * 0.65 + dayFactor * 0.38),
    lerp(0.06, 0.24, dayFactor)
  );
  skyUniforms.uSunGlow.value = lerp(0.15, 0.92, twilight + dayFactor * 0.35);
  skyUniforms.uCloudCover.value = clamp(0.36 + overcast * 0.95, 0.22, 0.96);
  skyUniforms.uNightFactor.value = nightFactor;
  sky.position.copy(camera.position);
  if (starsPoints) starsPoints.position.copy(camera.position);

  /* Fog color & density */
  scene.background.copy(workColorB);
  scene.fog.color.copy(workColorB);
  let baseFog = isFog ? 0.012 : isStorm ? 0.0068 : isRain ? 0.0052 : isSnow ? 0.0058 : lerp(0.0034, 0.0020, dayFactor);
  /* The real Downtown KC map is roughly 3.5x larger than the legacy grid, so the
     same exponential density would swallow the skyline. Scale it to the map. */
  if (city && city.mapData && city.mapData.real) {
    /* Downtown KC is ~3.2 km across; keep the same visual falloff by scaling the
       exponential density with the actual map size rather than a magic number. */
    const half = Math.max(200, city.mapData.bounds || 900);
    baseFog = baseFog * (262 / half);
  }
  scene.fog.density = lerp(scene.fog.density, baseFog, Math.min(1, dt * 3));

  /* Sun & Moon positions */
  const orbitR = 360;
  const sx = -sunAzim * orbitR;
  const sy = sunElev * orbitR;
  const sz = -140;
  sunSprite.position.set(camera.position.x + sx, Math.max(-40, sy), camera.position.z + sz);
  sunSprite.material.opacity = clamp((sunElev + 0.08) * 3, 0, 0.95) * (1 - overcast * 0.8);
  skyUniforms.uSunDir.value.set(sx, Math.max(0.04, sy), sz).normalize();

  const mx = -sx * 0.85, my = Math.max(40, -sy * 0.85), mz = -260;
  moonSprite.position.set(camera.position.x + mx, my, camera.position.z + mz);
  moonSprite.material.opacity = clamp(nightFactor * 1.2 - 0.2, 0, 0.92) * (1 - overcast * 0.7);
  skyUniforms.uMoonDir.value.set(mx, my, mz).normalize();
  if (starsPoints) {
    starsPoints.material.opacity = clamp((nightFactor - 0.35) * 1.5, 0, 0.88) * (1 - overcast * 0.9);
  }

  /* Sync Animated Missouri River Water Shader with live Sky, Sun & Fog */
  if (city && city.waterUniforms) {
    const wu = city.waterUniforms;
    wu.uSkyColor.value.copy(workColorB).lerp(workColorA, 0.25);
    wu.uDeepColor.value.setRGB(
      lerp(0.025, 0.06, dayFactor),
      lerp(0.065, 0.17, dayFactor),
      lerp(0.11, 0.24, dayFactor)
    );
    wu.uShallowColor.value.setRGB(
      lerp(0.06, 0.16, dayFactor),
      lerp(0.15, 0.36, dayFactor),
      lerp(0.20, 0.42, dayFactor)
    );
    wu.uSunDir.value.copy(sunElev > -0.05 ? skyUniforms.uSunDir.value : skyUniforms.uMoonDir.value);
    wu.uSunColor.value.setRGB(
      lerp(0.42, 1.0, dayFactor),
      lerp(0.58, 0.86 - twilight * 0.25, dayFactor),
      lerp(0.85, 0.62 - twilight * 0.35, dayFactor)
    );
    wu.uFogColor.value.copy(scene.fog.color);
    wu.uFogDensity.value = scene.fog.density;
  }

  /* Directional Light & Player-Tracking Shadow Camera */
  const px = activeVehicle ? activeVehicle.x : player.pos.x;
  const pz = activeVehicle ? activeVehicle.z : player.pos.z;
  const snapX = Math.round(px / 8) * 8;
  const snapZ = Math.round(pz / 8) * 8;

  const activeDirX = sunElev > -0.05 ? sx * 0.35 : -sx * 0.28;
  const activeDirY = Math.max(65, Math.abs(sy) * 0.45 + 55);
  const activeDirZ = sunElev > -0.05 ? 65 : 52;
  sunMoonLight.position.set(snapX + activeDirX, activeDirY, snapZ + activeDirZ);
  sunMoonLight.target.position.set(snapX, 0, snapZ);
  sunMoonLight.target.updateMatrixWorld();

  const sunCol = new THREE.Color(0xfff1d6);
  const duskCol = new THREE.Color(0xff8e47);
  const moonCol = new THREE.Color(0xaec6ff);
  sunMoonLight.color.copy(moonCol).lerp(sunCol, dayFactor);
  if (twilight > 0) sunMoonLight.color.lerp(duskCol, twilight * 0.75);
  sunMoonLight.intensity = lerp(1.55, 3.1, dayFactor) * (1 - overcast * 0.4) + state.lightningFlash * 4.5;

  hemi.color.copy(new THREE.Color(0x637ba6)).lerp(new THREE.Color(0xaed4ff), dayFactor);
  hemi.groundColor.copy(new THREE.Color(0x1b2029)).lerp(new THREE.Color(0x464840), dayFactor);
  hemi.intensity = lerp(0.95, 1.45, dayFactor) + state.lightningFlash * 1.5;
  ambient.intensity = lerp(0.68, 1.05, dayFactor);

  /* City Emissive Windows, Streetlamps, Light Pools & Wet Roads */
  if (city) {
    const cityLightsOn = clamp((nightFactor - 0.22) * 1.6 + overcast * 0.5, 0, 1);
    const flicker = 0.97 + Math.sin(gameTime * 19) * 0.03;
    for (const mat of city.facadeMats) {
      mat.emissiveIntensity = cityLightsOn * 1.35 * flicker;
    }
    if (city.lampBulbMat) {
      city.lampBulbMat.color.setHex(cityLightsOn > 0.25 ? 0xffd39a : 0x55524d);
    }
    for (const g of city.lampGlows) {
      g.mat.opacity = g.baseOpacity * cityLightsOn;
    }
    for (const p of city.lightPools) {
      p.mat.opacity = p.baseOpacity * cityLightsOn;
    }
    for (const s of city.signs) {
      if (s.gmat) s.gmat.opacity = s.baseGlow * (0.25 + cityLightsOn * 0.95);
    }
    /* Wet road reflections during rain/storm */
    if (city.materials && city.materials.asphaltMat) {
      const targetRough = isRain ? 0.26 : isSnow ? 0.95 : 0.88;
      const targetMetal = isRain ? 0.45 : 0.06;
      city.materials.asphaltMat.roughness = lerp(city.materials.asphaltMat.roughness, targetRough, dt * 2);
      city.materials.asphaltMat.metalness = lerp(city.materials.asphaltMat.metalness, targetMetal, dt * 2);
    }

    /* Pooled Dynamic PointLights for nearest streetlamps */
    lampSortTimer += dt;
    if (lampSortTimer >= 0.35) {
      lampSortTimer = 0;
      if (cityLightsOn <= 0.08 || !city.streetLamps.length) {
        for (const pl of lampLightPool) pl.intensity = 0;
      } else {
        const lamps = city.streetLamps;
        const nearby = [];
        for (let i = 0; i < lamps.length; i++) {
          const l = lamps[i];
          if (l.broken) continue;
          const d2 = (l.x - px) * (l.x - px) + (l.z - pz) * (l.z - pz);
          if (d2 < 75 * 75) nearby.push({ l, d2 });
        }
        nearby.sort((a, b) => a.d2 - b.d2);
        for (let i = 0; i < LAMP_LIGHT_POOL_SIZE; i++) {
          const pl = lampLightPool[i];
          if (i < nearby.length) {
            const lamp = nearby[i].l;
            pl.position.set(lamp.x, lamp.y - 0.25, lamp.z);
            pl.intensity = 18 * cityLightsOn;
          } else {
            pl.intensity = 0;
          }
        }
      }
    }
  }

  /* Decay dynamic combat flash light */
  if (combatFlashLight.intensity > 0.05) {
    combatFlashLight.intensity *= Math.exp(-dt * 24);
  } else {
    combatFlashLight.intensity = 0;
  }
}

function toggleFlashlight() {
  if (G.mode !== 'playing') return;
  player.flashlightOn = !player.flashlightOn;
  G.sound.flashlight(player.flashlightOn);
  notify('GEAR', player.flashlightOn ? 'FLASHLIGHT ON [L]' : 'FLASHLIGHT OFF [L]');
  updateHUD();
}

/* ============================================================
   Weapon-Mounted Flashlight (spotlight only, no cone mesh)
   The beam leaves the barrel of the weapon actually in hand,
   not the player's chest or an invisible torch in the off-hand.
   ============================================================ */
const flashlightDir = new THREE.Vector3();
const flashlightMuzzle = new THREE.Vector3();
function updateFlashlight() {
  if (!player.flashlightOn || G.mode !== 'playing' || activeVehicle) {
    flashLight.intensity = 0;
    return;
  }
  flashLight.intensity = 68;
  camera.getWorldDirection(flashlightDir);

  let origin = null;
  if (player.cameraMode === '3p' && playerRig) {
    /* 3P: the muzzle flash sprite is parked on the live barrel tip for every weapon */
    const barrel = playerRig.muzzleFlash3P || playerRig.weaponAnchor;
    if (barrel) origin = barrel.getWorldPosition(flashlightMuzzle);
  } else {
    /* 1P: weaponScene shares the camera's origin/orientation, so the viewmodel muzzle
       converts straight into camera space and then into the world. */
    const activeGroups = G.gameMode === 'bf' ? battlefieldWeaponGroups : weaponGroups;
    const g = activeGroups[state.weapon];
    if (g && g.visible && weaponRoot.visible && g.userData.muzzle) {
      weaponRoot.updateMatrixWorld(true);
      origin = camera.localToWorld(g.localToWorld(g.userData.muzzle.clone()));
    } else {
      origin = camera.localToWorld(flashlightMuzzle.set(lerp(0.23, 0.0, player.adsBlend), -0.15, -0.85));
    }
  }
  if (!origin) origin = camera.position;

  flashLight.position.copy(origin);
  flashLight.target.position.copy(origin).addScaledVector(flashlightDir, 22);
  flashLight.target.updateMatrixWorld();
}

const visionMaterialVariants = new WeakMap();
const visionOriginalMaterials = new WeakMap();

function getVisionCharacterRoots() {
  const roots = [];
  if (playerRig && playerRig.group) roots.push(playerRig.group);
  for (const ped of peds) if (ped.group) roots.push(ped.group);
  for (const actors of [cops, thugs, allies]) {
    for (const actor of actors) if (actor.model && actor.model.group) roots.push(actor.model.group);
  }
  if (KC.multiplayer && KC.multiplayer.peers && typeof KC.multiplayer.peers.values === 'function') {
    for (const peer of KC.multiplayer.peers.values()) {
      if (peer.rig && peer.rig.group) roots.push(peer.rig.group);
    }
  }
  return roots;
}

function visionMaterialFor(source, mode) {
  let variants = visionMaterialVariants.get(source);
  if (!variants) {
    variants = {};
    visionMaterialVariants.set(source, variants);
  }
  if (variants[mode]) return variants[mode];

  const material = source.clone();
  const tint = mode === 'nvg' ? new THREE.Color(0x35ff88) : new THREE.Color(0xff4a18);
  if (material.emissive) {
    material.emissive.copy(tint);
    material.emissiveIntensity = mode === 'nvg' ? 0.9 : 1.45;
  } else if (material.color) {
    material.color.lerp(tint, mode === 'nvg' ? 0.62 : 0.78);
  }
  variants[mode] = material;
  return material;
}

function applyVisionToCharacter(root, mode) {
  if (!root || mode === 'off') {
    if (root) root.traverse((node) => {
      if (!node.isMesh) return;
      const original = visionOriginalMaterials.get(node);
      if (original) node.material = original;
    });
    return;
  }

  root.traverse((node) => {
    if (!node.isMesh) return;
    if (!visionOriginalMaterials.has(node)) visionOriginalMaterials.set(node, node.material);
    const original = visionOriginalMaterials.get(node);
    node.material = Array.isArray(original)
      ? original.map((material) => visionMaterialFor(material, mode))
      : visionMaterialFor(original, mode);
  });
}

function syncCharacterVision() {
  const mode = state.visionMode;
  for (const root of getVisionCharacterRoots()) applyVisionToCharacter(root, mode);
  for (const corpse of corpses) applyVisionToCharacter(corpse.group, 'off');
}

function registerVisionCharacter(root) {
  if (state.visionMode !== 'off') applyVisionToCharacter(root, state.visionMode);
}

function disposeVisionCharacter(root) {
  const disposed = new Set();
  root.traverse(node => {
    const original = visionOriginalMaterials.get(node);
    if (!original) return;
    const originals = Array.isArray(original) ? original : [original];
    const current = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of originals) {
      const variants = visionMaterialVariants.get(material);
      if (variants) {
        for (const variant of Object.values(variants)) {
          if (variant && !disposed.has(variant)) { variant.dispose(); disposed.add(variant); }
        }
        visionMaterialVariants.delete(material);
      }
    }
    for (const material of current) {
      if (material && !originals.includes(material) && !disposed.has(material)) {
        material.dispose();
        disposed.add(material);
      }
    }
    node.material = original;
    visionOriginalMaterials.delete(node);
  });
}

function toggleVisionMode(mode) {
  if (G.mode !== 'playing') return;
  state.visionMode = state.visionMode === mode ? 'off' : mode;
  postUniforms.uVisionMode.value = state.visionMode === 'nvg' ? 1 : state.visionMode === 'thermal' ? 2 : 0;
  syncCharacterVision();
  const label = state.visionMode === 'nvg' ? 'NIGHT VISION' : state.visionMode === 'thermal' ? 'THERMAL' : 'VISION FILTERS OFF';
  G.sound.ui();
  notify('OPTICS', label, state.visionMode === 'off' ? '' : 'money');
  updateHUD();
}

function cycleTimeOfDay() {
  applyWorldSettings({
    dayNightMode: 'CUSTOM_LOCKED',
    startTimeMinutes: (Math.round(state.timeMinutes) + 240) % 1440
  });
  const h = Math.floor(state.timeMinutes / 60);
  const label = h >= 6 && h < 10 ? 'DAWN' : h >= 10 && h < 17 ? 'DAYTIME' : h >= 17 && h < 21 ? 'DUSK' : 'NIGHT';
  notify('TIME', 'CLOCK ADVANCED // ' + formatClock(state.timeMinutes) + ' (' + label + ')');
  G.sound.ui();
}

function applyWorldSettings(newSettings = null, broadcast = true) {
  Object.assign(worldSettings, normalizeWorldSettings({ ...worldSettings, ...newSettings }));
  const dnObj = WORLD_SETTINGS_OPTIONS.dayNightModes.find((m) => m.id === worldSettings.dayNightMode);
  const wmObj = WORLD_SETTINGS_OPTIONS.weatherModes.find((w) => w.id === worldSettings.weatherMode);
  if (typeof dnObj.time === 'number') worldSettings.startTimeMinutes = dnObj.time;
  state.timeMinutes = worldSettings.startTimeMinutes;
  setWeather(wmObj.weather, false);

  saveWorldSettings(worldSettings);
  updateDayNightCycle(0);
  updateClock();
  syncWorldSettingsUI();
  if (broadcast && KC.multiplayer && KC.multiplayer.broadcastWorldSettings) {
    KC.multiplayer.broadcastWorldSettings(worldSettings);
  }
}

function syncWorldSettingsUI() {
  const dnObj = WORLD_SETTINGS_OPTIONS.dayNightModes.find((m) => m.id === worldSettings.dayNightMode);
  const wmObj = WORLD_SETTINGS_OPTIONS.weatherModes.find((w) => w.id === worldSettings.weatherMode);

  const setTxt = (id, txt) => { const el = $(id); if (el) el.textContent = txt; };
  setTxt('world-dn-mode-val', dnObj.label);
  setTxt('world-weather-mode-val', wmObj.label);
  setTxt('world-start-time-val', formatClock(worldSettings.startTimeMinutes));
  if ($('world-start-time-slider')) $('world-start-time-slider').value = String(Math.round(worldSettings.startTimeMinutes));

  setTxt('mp-dn-mode-val', dnObj.label);
  setTxt('mp-weather-mode-val', wmObj.label);
  setTxt('mp-start-time-val', formatClock(worldSettings.startTimeMinutes));
  if ($('mp-start-time-slider')) $('mp-start-time-slider').value = String(Math.round(worldSettings.startTimeMinutes));

  setTxt('pause-dn-mode-val', dnObj.label);
  setTxt('pause-weather-mode-val', wmObj.label);
  if ($('tod-slider')) $('tod-slider').value = String(Math.round(state.timeMinutes));
  setTxt('tod-value', formatClock(state.timeMinutes));

  const menuSummary = 'TIME: ' + formatClock(worldSettings.startTimeMinutes) + ' // WEATHER: ' + wmObj.label;
  setTxt('menu-world-status', menuSummary);
}

/* ============================================================
   Weather System (Clear, Rain, Storm, Fog, Snow)
   ============================================================ */
const WEATHER_TYPES = ['CLEAR', 'RAIN', 'STORM', 'FOG', 'SNOW'];
const WEATHER_COUNT = 1100;
const weatherPositions = new Float32Array(WEATHER_COUNT * 3);
const weatherVelocities = new Float32Array(WEATHER_COUNT);
for (let i = 0; i < WEATHER_COUNT; i++) {
  weatherPositions[i * 3] = rand(-24, 24);
  weatherPositions[i * 3 + 1] = rand(0, 26);
  weatherPositions[i * 3 + 2] = rand(-24, 24);
  weatherVelocities[i] = rand(0.8, 1.25);
}
const weatherGeo = new THREE.BufferGeometry();
weatherGeo.setAttribute('position', new THREE.BufferAttribute(weatherPositions, 3));
weatherGeo.setDrawRange(0, GRAPHICS_PRESETS[graphicsQuality].weatherCount);
const weatherMat = new THREE.PointsMaterial({
  color: 0xaec8ee, size: 0.16, transparent: true, opacity: 0.65,
  depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
});
const weatherParticles = new THREE.Points(weatherGeo, weatherMat);
weatherParticles.frustumCulled = false;
weatherParticles.visible = false;
scene.add(weatherParticles);

function setWeather(type, announce = true) {
  if (!WEATHER_TYPES.includes(type)) type = 'CLEAR';
  state.weather = type;
  const rainLevel = type === 'STORM' ? 1.0 : type === 'RAIN' ? 0.6 : 0;
  G.sound.setRainIntensity(rainLevel);
  if (announce && G.mode === 'playing') {
    notify('WEATHER', 'CONDITIONS // ' + type);
  }
  updateHUD();
}

function cycleWeather() {
  const idx = (WEATHER_TYPES.indexOf(state.weather) + 1) % WEATHER_TYPES.length;
  const nextW = WEATHER_TYPES[idx];
  applyWorldSettings({ weatherMode: nextW });
  notify('WEATHER', 'CONDITIONS // ' + nextW);
  G.sound.ui();
}

function updateWeather(dt) {
  if (state.lightningFlash > 0) {
    state.lightningFlash = Math.max(0, state.lightningFlash - dt * 3.8);
  }

  if (state.weather === 'STORM') {
    state.thunderTimer -= dt;
    if (state.thunderTimer <= 0) {
      state.thunderTimer = rand(7, 16);
      state.lightningFlash = 1.0;
      player.shake = Math.max(player.shake, 0.25);
      G.sound.thunder();
    }
  }

  const showPrecip = state.weather === 'RAIN' || state.weather === 'STORM' || state.weather === 'SNOW';
  weatherParticles.visible = showPrecip;
  if (!showPrecip) return;

  const isSnow = state.weather === 'SNOW';
  weatherMat.color.setHex(isSnow ? 0xf2f6ff : 0x9ab8e6);
  weatherMat.size = isSnow ? 0.22 : (state.weather === 'STORM' ? 0.19 : 0.14);
  weatherMat.opacity = isSnow ? 0.78 : (state.weather === 'STORM' ? 0.72 : 0.55);

  const cx = camera.position.x;
  const cy = camera.position.y;
  const cz = camera.position.z;
  const fallSpeed = isSnow ? 3.8 : (state.weather === 'STORM' ? 24 : 18);
  const windX = isSnow ? Math.sin(gameTime * 0.7) * 1.5 : (state.weather === 'STORM' ? 4.5 : 1.2);

  for (let i = 0; i < GRAPHICS_PRESETS[graphicsQuality].weatherCount; i++) {
    const i3 = i * 3;
    const v = weatherVelocities[i];
    weatherPositions[i3] += windX * v * dt;
    weatherPositions[i3 + 1] -= fallSpeed * v * dt;
    if (isSnow) weatherPositions[i3 + 2] += Math.cos(gameTime + i) * 0.8 * dt;

    /* Keep particles wrapped inside a 48m box centered around camera for zero wasted particles */
    if (weatherPositions[i3 + 1] < 0.05) {
      weatherPositions[i3 + 1] = cy + rand(12, 24);
      weatherPositions[i3] = cx + rand(-24, 24);
      weatherPositions[i3 + 2] = cz + rand(-24, 24);
    } else {
      if (weatherPositions[i3] - cx > 24) weatherPositions[i3] -= 48;
      else if (weatherPositions[i3] - cx < -24) weatherPositions[i3] += 48;
      if (weatherPositions[i3 + 2] - cz > 24) weatherPositions[i3 + 2] -= 48;
      else if (weatherPositions[i3 + 2] - cz < -24) weatherPositions[i3 + 2] += 48;
    }
  }
  weatherGeo.attributes.position.needsUpdate = true;
}

/* ---------- Particles & Visual Effects ---------- */
const MAX_PARTICLES = 640;
const particlePositions = new Float32Array(MAX_PARTICLES * 3);
const particleColors = new Float32Array(MAX_PARTICLES * 3);
const particleMeta = new Array(MAX_PARTICLES);
for (let i = 0; i < MAX_PARTICLES; i++) {
  particlePositions[i * 3 + 1] = -999;
  particleMeta[i] = { life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, gravity: 0 };
}
const particleGeo = new THREE.BufferGeometry();
particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
particleGeo.setAttribute('color', new THREE.BufferAttribute(particleColors, 3));
const particleSystem = new THREE.Points(particleGeo, new THREE.PointsMaterial({
  size: 0.17, vertexColors: true, transparent: true, opacity: 0.95,
  depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false
}));
particleSystem.frustumCulled = false;
scene.add(particleSystem);
let particleCursor = 0;
let particlesDirty = false;

function spawnParticles(x, y, z, color, count = 8, speed = 3, life = 0.5, gravity = 9) {
  const c = new THREE.Color(color);
  for (let i = 0; i < count; i++) {
    const idx = particleCursor++ % MAX_PARTICLES;
    const meta = particleMeta[idx];
    const theta = rand(0, Math.PI * 2);
    const phi = Math.acos(rand(-1, 1));
    const spd = speed * rand(0.25, 1);
    meta.life = life * rand(0.55, 1.25);
    meta.maxLife = meta.life;
    meta.vx = Math.sin(phi) * Math.cos(theta) * spd;
    meta.vy = Math.abs(Math.cos(phi)) * spd * rand(0.7, 1.35);
    meta.vz = Math.sin(phi) * Math.sin(theta) * spd;
    meta.gravity = gravity;
    particlePositions[idx * 3] = x + rand(-0.12, 0.12);
    particlePositions[idx * 3 + 1] = y + rand(-0.12, 0.12);
    particlePositions[idx * 3 + 2] = z + rand(-0.12, 0.12);
    const tint = rand(0.78, 1.22);
    particleColors[idx * 3] = clamp(c.r * tint, 0, 1);
    particleColors[idx * 3 + 1] = clamp(c.g * tint, 0, 1);
    particleColors[idx * 3 + 2] = clamp(c.b * tint, 0, 1);
  }
  particleGeo.attributes.position.needsUpdate = true;
  particleGeo.attributes.color.needsUpdate = true;
  particlesDirty = true;
}

const effects = [];

function addTracer(from, to, color = 0xffd08a, opacity = 0.8) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const length = dir.length();
  if (length < 0.01) return;
  const geo = new THREE.CylinderGeometry(0.014, 0.014, length, 4, 1, true);
  const mat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  scene.add(mesh);
  effects.push({ type: 'tracer', mesh, mat, life: 0.075, t: 0 });
}

function addImpactFlash(point, color = 0xffb13b, scale = 0.5) {
  const mat = new THREE.SpriteMaterial({
    map: FX_GLOW_TEX, color, transparent: true, opacity: 0.9,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  });
  const sprite = new THREE.Sprite(mat);
  sprite.position.copy(point);
  const s = 1.8 * scale;
  sprite.scale.set(s, s, 1);
  scene.add(sprite);
  effects.push({ type: 'flash', mesh: sprite, mat, life: 0.2, t: 0, baseScale: s });
}

function addShockwave(x, z, color = 0xff5b3a, scale = 2.2) {
  const mat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.6, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  });
  const mesh = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 24), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0.12, z);
  const s = scale * 0.4;
  mesh.scale.set(s, s, s);
  scene.add(mesh);
  effects.push({ type: 'shock', mesh, mat, life: 0.5, t: 0, scale });
}

/* Realistic Brass Shell Casing Ejection */
function ejectShellCasing(pos, rightVec) {
  const geo = new THREE.CylinderGeometry(0.011, 0.011, 0.045, 5);
  const mat = new THREE.MeshStandardMaterial({ color: 0xd9a843, metalness: 0.85, roughness: 0.25, flatShading: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(pos);
  mesh.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
  scene.add(mesh);
  effects.push({
    type: 'shell', mesh, mat, life: 1.6, t: 0,
    vx: rightVec.x * rand(1.4, 2.4) + rand(-0.35, 0.35),
    vy: rand(1.1, 1.9),
    vz: rightVec.z * rand(1.4, 2.4) + rand(-0.35, 0.35),
    rx: rand(-14, 14), rz: rand(-14, 14)
  });
}

/* Rising PS1 Low-Poly Gunsmoke Puff */
function spawnGunsmoke(pos, scale = 0.22, dark = false) {
  const geo = new THREE.DodecahedronGeometry(scale, 0);
  const mat = new THREE.MeshBasicMaterial({
    color: dark ? 0x262426 : 0xc6c2bc,
    transparent: true, opacity: dark ? 0.52 : 0.34, depthWrite: false
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(pos);
  scene.add(mesh);
  effects.push({
    type: 'smoke', mesh, mat, life: dark ? 1.15 : 0.55, t: 0,
    vx: rand(-0.35, 0.35), vy: dark ? rand(1.4, 2.6) : rand(0.55, 1.1), vz: rand(-0.35, 0.35),
    baseOpacity: dark ? 0.52 : 0.34
  });
}

/* Dramatic PS1 Low-Poly Layered Explosion */
function spawnExplosion(x, y, z, scale = 1.0) {
  const center = new THREE.Vector3(x, Math.max(0.3, y), z);
  /* Inner hot core & outer faceted fireball */
  const fbColors = [0xfff2a6, 0xff8a24, 0xd9381e];
  for (let i = 0; i < 3; i++) {
    const geo = new THREE.DodecahedronGeometry((0.55 + i * 0.35) * scale, 0);
    const mat = new THREE.MeshBasicMaterial({ color: fbColors[i], transparent: true, opacity: 0.92 - i * 0.14, toneMapped: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x + rand(-0.4, 0.4) * scale, center.y + rand(0, 0.5) * scale, z + rand(-0.4, 0.4) * scale);
    scene.add(mesh);
    effects.push({ type: 'fireball', mesh, mat, life: (0.42 + i * 0.14) * scale, t: 0, scale: (1.6 + i * 0.7) * scale });
  }
  /* Billowing dark smoke plumes */
  for (let i = 0; i < 6; i++) {
    spawnGunsmoke(new THREE.Vector3(x + rand(-1.2, 1.2) * scale, center.y + rand(0.2, 1.0) * scale, z + rand(-1.2, 1.2) * scale), rand(0.55, 0.95) * scale, true);
  }
  addShockwave(x, z, 0xff7b33, 4.2 * scale);
  addImpactFlash(center, 0xffb84d, 3.2 * scale);
  spawnParticles(x, center.y, z, 0xff9e38, 22, 9.5 * scale, 0.75, 14);
  spawnParticles(x, center.y + 0.3, z, 0x2b2826, 14, 6.2 * scale, 0.95, 6);
  combatFlashLight.position.set(x, center.y + 1.2, z);
  combatFlashLight.intensity = 55;
  const distToPlayer = dist2(x, z, player.pos.x, player.pos.z);
  if (distToPlayer < 48) {
    const k = clamp(1 - distToPlayer / 48, 0.12, 1);
    player.shake = Math.max(player.shake, 0.55 * k * scale);
    postUniforms.uChroma.value = Math.min(1.0, postUniforms.uChroma.value + 0.75 * k);
  }
}

function updateEffects(dt) {
  if (postUniforms.uChroma.value > 0.001) {
    postUniforms.uChroma.value = Math.max(0, postUniforms.uChroma.value - dt * 2.8);
  }
  if (particlesDirty) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const m = particleMeta[i];
      if (m.life <= 0) continue;
      m.life -= dt;
      if (m.life <= 0) {
        particlePositions[i * 3 + 1] = -999;
        continue;
      }
      m.vy -= m.gravity * dt;
      particlePositions[i * 3] += m.vx * dt;
      particlePositions[i * 3 + 1] += m.vy * dt;
      particlePositions[i * 3 + 2] += m.vz * dt;
      if (particlePositions[i * 3 + 1] < 0.04) {
        particlePositions[i * 3 + 1] = 0.04;
        m.vy *= -0.22;
        m.vx *= 0.72;
        m.vz *= 0.72;
      }
    }
    particleGeo.attributes.position.needsUpdate = true;
    let any = false;
    for (let i = 0; i < MAX_PARTICLES; i++) if (particleMeta[i].life > 0) { any = true; break; }
    particlesDirty = any;
  }

  /* Update broken hydrant water geysers */
  if (city && city.destructibleProps) {
    for (const p of city.destructibleProps) {
      if (p.broken && p.kind === 'hydrant' && p.geyserTimer > 0) {
        p.geyserTimer -= dt;
        if (Math.random() < 0.75) {
          spawnParticles(p.x, 0.35, p.z, 0x8ad8ff, 3, 5.8, 0.65, 11);
        }
      }
    }
  }

  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i];
    e.t += dt;
    const k = e.t / e.life;
    if (k >= 1) {
      scene.remove(e.mesh);
      if (!e.keepGeo && e.mesh.geometry) e.mesh.geometry.dispose();
      if (!e.keepMat && e.mat) e.mat.dispose();
      effects.splice(i, 1);
      continue;
    }
    if (e.type === 'tracer') {
      e.mat.opacity = (1 - k) * 0.85;
    } else if (e.type === 'flash') {
      e.mat.opacity = (1 - k) * 0.9;
      const s = e.baseScale * (1 + k * 0.8);
      e.mesh.scale.set(s, s, 1);
    } else if (e.type === 'shock') {
      const s = (0.4 + k * 1.5) * e.scale;
      e.mesh.scale.set(s, s, s);
      e.mat.opacity = (1 - k) * 0.55;
    } else if (e.type === 'shell' || e.type === 'debris') {
      e.vy -= (e.type === 'debris' ? 17 : 14) * dt;
      e.mesh.position.x += e.vx * dt;
      e.mesh.position.y += e.vy * dt;
      e.mesh.position.z += e.vz * dt;
      e.mesh.rotation.x += e.rx * dt;
      e.mesh.rotation.y += (e.ry || 0) * dt;
      e.mesh.rotation.z += e.rz * dt;
      const floorY = e.type === 'debris' ? 0.18 : 0.03;
      if (e.mesh.position.y < floorY) {
        e.mesh.position.y = floorY;
        e.vy = Math.abs(e.vy) * (e.type === 'debris' ? 0.32 : 0.35);
        e.vx *= 0.65; e.vz *= 0.65;
        e.rx *= 0.55; e.ry = (e.ry || 0) * 0.55; e.rz *= 0.55;
      }
      if (e.type === 'debris' && e.burning && Math.random() < dt * 7) {
        spawnParticles(e.mesh.position.x, e.mesh.position.y + 0.1, e.mesh.position.z, 0x262426, 1, 1.5, 0.5, -2.5);
      }
    } else if (e.type === 'smoke') {
      e.mesh.position.x += e.vx * dt;
      e.mesh.position.y += e.vy * dt;
      e.mesh.position.z += e.vz * dt;
      const s = 1 + k * 2.1;
      e.mesh.scale.set(s, s, s);
      e.mesh.rotation.y += dt * 1.4;
      e.mat.opacity = (1 - k) * e.baseOpacity;
    } else if (e.type === 'fireball') {
      const s = 0.4 + Math.pow(k, 0.45) * e.scale;
      e.mesh.scale.set(s, s, s);
      e.mesh.rotation.y += dt * 3.5;
      e.mesh.rotation.x += dt * 2.2;
      e.mat.opacity = (1 - k) * 0.92;
    }
  }
}

/* ============================================================
   1st-Person Weapon Viewmodels (Slower Walk Anim + ADS + Lean)
   ============================================================ */
const weaponScene = new THREE.Scene();
const weaponCamera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.01, 5);
const weaponRoot = new THREE.Group();
weaponRoot.visible = false;
weaponScene.add(weaponRoot);
weaponScene.add(new THREE.AmbientLight(0xc4d4ee, 1.7));
{
  const key = new THREE.DirectionalLight(0xffe2b3, 2.3);
  key.position.set(1, 2, 1.4);
  weaponScene.add(key);
  const rim = new THREE.DirectionalLight(0x6fa8ff, 1.25);
  rim.position.set(-1.2, 0.6, -1);
  weaponScene.add(rim);
}
const weaponGroups = [];
const battlefieldWeaponGroups = [];

function gunBox(parent, w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

function gunCylinder(parent, radius, length, mat, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 8), mat);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function addMuzzleFlash(parent, position) {
  const mat = new THREE.SpriteMaterial({
    map: FX_GLOW_TEX, color: 0xffc96e, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false
  });
  const sprite = new THREE.Sprite(mat);
  sprite.position.copy(position);
  sprite.scale.set(0.33, 0.33, 1);
  sprite.visible = false;
  parent.add(sprite);
  return sprite;
}

/* See-through low-poly red-dot / holo sight: hollow frame, transparent lens and an
   in-world reticle dot, so aiming down the sights keeps the target visible. */
function buildOpticSight(opts = {}) {
  const group = new THREE.Group();
  const radius = opts.radius || 0.078;
  const tube = opts.tube || 0.013;
  const frame = new THREE.MeshStandardMaterial({ color: 0x14171b, roughness: 0.5, metalness: 0.55, flatShading: true });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 4, 10), frame);
  group.add(ring);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.3, 0.012, radius * 1.6), frame);
  hood.position.set(0, radius + tube * 0.7, -radius * 0.25);
  group.add(hood);
  const mountHeight = Math.max(0.02, opts.mount || 0.05);
  const mount = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.6, mountHeight, radius * 1.2), frame);
  mount.position.set(0, -(radius + tube) - mountHeight / 2 + 0.004, -radius * 0.15);
  group.add(mount);
  const glass = new THREE.Mesh(
    new THREE.CircleGeometry(Math.max(0.01, radius - tube * 0.5), 14),
    new THREE.MeshBasicMaterial({
      color: 0xa9dcf3, transparent: true, opacity: 0.11,
      depthWrite: false, side: THREE.DoubleSide, toneMapped: false
    })
  );
  group.add(glass);
  const dot = new THREE.Sprite(new THREE.SpriteMaterial({
    map: FX_GLOW_TEX, color: opts.color || 0xff3326, transparent: true, opacity: 0.96,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  }));
  dot.scale.setScalar(opts.dotSize || 0.026);
  dot.position.z = 0.001;
  group.add(dot);
  group.userData = { glass, dot, radius };
  return group;
}

/* Weapon builders replace their whole userData object after adding meshes, so the sight lives
   on the group itself and setupWeapons mirrors it onto userData for the rendering paths. */
function getWeaponSight(group) {
  return (group && (group.userData.sight || group.sight)) || null;
}

function addOpticSight(parent, y, z, opts = {}) {
  const sight = buildOpticSight({ ...opts, z });
  sight.position.set(0, y, z);
  parent.add(sight);
  parent.sight = sight;
  return sight;
}

/* Hollow magnified scope for the "scope" attachment: open tube plus transparent
   lenses and a reticle dot, so it never shows as a solid block down the barrel. */
function buildOpticScope(opts = {}) {
  const group = new THREE.Group();
  const radius = opts.radius || 0.056;
  const length = opts.length || 0.3;
  const frame = new THREE.MeshStandardMaterial({ color: 0x14171b, roughness: 0.48, metalness: 0.6, flatShading: true });
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 10, 1, true), frame);
  tube.rotation.x = Math.PI / 2;
  group.add(tube);
  for (const side of [-1, 1]) {
    const collar = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.16, 4, 10), frame);
    collar.position.z = side * (length / 2 - radius * 0.1);
    group.add(collar);
  }
  const glassMat = new THREE.MeshBasicMaterial({
    color: 0x9fd4f0, transparent: true, opacity: 0.1,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false
  });
  for (const side of [-1, 1]) {
    const lens = new THREE.Mesh(new THREE.CircleGeometry(radius - 0.004, 14), glassMat);
    lens.position.z = side * (length / 2 - 0.004);
    group.add(lens);
  }
  const dot = new THREE.Sprite(new THREE.SpriteMaterial({
    map: FX_GLOW_TEX, color: 0xff3326, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  }));
  dot.scale.setScalar(0.022);
  group.add(dot);
  group.userData = { dot, radius };
  return group;
}

function buildPistolView() {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x252a32, roughness: 0.4, metalness: 0.3, flatShading: true });
  const steel = new THREE.MeshStandardMaterial({ color: 0x77808c, roughness: 0.32, metalness: 0.34, flatShading: true });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x22252c, roughness: 0.82, metalness: 0.05 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc08a66, roughness: 0.85 });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x2b333e, roughness: 0.9 });
  gunBox(g, 0.19, 0.165, 0.64, steel, 0, 0.045, -0.19);
  gunBox(g, 0.14, 0.04, 0.56, dark, 0, 0.135, -0.2);
  gunBox(g, 0.18, 0.085, 0.58, dark, 0, -0.025, -0.18);
  gunCylinder(g, 0.048, 0.2, steel, 0, 0.045, -0.54);
  gunBox(g, 0.036, 0.035, 0.04, dark, 0, 0.095, -0.51);
  gunBox(g, 0.028, 0.03, 0.03, steel, 0, 0.105, 0.09);
  gunBox(g, 0.14, 0.032, 0.035, dark, 0, 0.11, 0.045);
  /* Proportionate hollow red-dot sight snugly mounted on the slide rail */
  addOpticSight(g, 0.235, -0.18, { radius: 0.072, tube: 0.009, mount: 0.015, color: 0xff3326, dotSize: 0.019 });
  gunBox(g, 0.175, 0.34, 0.22, gripMat, 0, -0.18, 0.055, -0.17);
  gunBox(g, 0.065, 0.065, 0.16, dark, 0, -0.075, -0.13);
  gunBox(g, 0.18, 0.15, 0.21, skin, 0.015, -0.22, 0.065, -0.08);
  gunBox(g, 0.13, 0.12, 0.17, skin, -0.055, -0.255, 0.15, -0.32, 0.24, -0.12);
  for (let i = 0; i < 3; i++) {
    gunBox(g, 0.05, 0.038, 0.125, skin, 0.095, -0.14 - i * 0.048, -0.025, 0.03, 0, 0.08);
  }
  gunBox(g, 0.035, 0.085, 0.125, skin, -0.085, -0.17, -0.02, 0.1, 0, -0.2);
  gunBox(g, 0.2, 0.2, 0.44, sleeve, 0.028, -0.33, 0.37, 0.1);
  gunBox(g, 0.17, 0.18, 0.4, sleeve, -0.08, -0.36, 0.4, 0.18, 0.15, 0.05);
  const muzzle = new THREE.Vector3(0, 0.045, -0.64);
  const flash = addMuzzleFlash(g, muzzle);
  g.userData = {
    basePos: new THREE.Vector3(0.36, -0.26, -0.96),
    adsPos: new THREE.Vector3(0.0, -0.1551, -0.22),
    baseRot: new THREE.Euler(0.02, 0.2, 0.02),
    adsRot: new THREE.Euler(0.0, 0.0, 0.0),
    flash, muzzle, finishMaterials: [steel, dark]
  };
  g.position.copy(g.userData.basePos);
  g.rotation.copy(g.userData.baseRot);
  g.scale.setScalar(0.66);
  return g;
}

function buildRifleView() {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x252b33, roughness: 0.42, metalness: 0.3, flatShading: true });
  const steel = new THREE.MeshStandardMaterial({ color: 0x7b8490, roughness: 0.34, metalness: 0.32, flatShading: true });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x20232a, roughness: 0.84, metalness: 0.05 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc08a66, roughness: 0.85 });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x2b333e, roughness: 0.9 });
  gunBox(g, 0.22, 0.21, 0.8, steel, 0, 0.03, -0.3);
  gunBox(g, 0.16, 0.05, 0.72, dark, 0, 0.155, -0.31);
  gunBox(g, 0.21, 0.175, 0.5, dark, 0, 0.045, -0.72);
  gunCylinder(g, 0.044, 0.56, dark, 0, 0.045, -0.98);
  gunBox(g, 0.105, 0.085, 0.22, dark, 0, 0.045, -1.24);
  gunBox(g, 0.18, 0.25, 0.42, dark, 0, -0.02, 0.28);
  gunBox(g, 0.14, 0.34, 0.22, dark, 0, -0.2, -0.09);
  gunBox(g, 0.17, 0.26, 0.34, dark, 0, -0.17, -0.32);
  gunBox(g, 0.145, 0.29, 0.19, gripMat, 0, -0.22, 0.05, -0.18);
  /* Hollow optic sized to match the chunky carbine receiver */
  addOpticSight(g, 0.275, -0.34, { radius: 0.084, tube: 0.01, mount: 0.018, dotSize: 0.02 });
  gunBox(g, 0.2, 0.2, 0.27, skin, 0.008, -0.22, 0.08, -0.1);
  gunBox(g, 0.17, 0.17, 0.26, skin, -0.055, -0.26, 0.19, -0.35, 0.2, -0.18);
  gunBox(g, 0.22, 0.23, 0.58, sleeve, 0.035, -0.36, 0.46, 0.09);
  gunBox(g, 0.2, 0.21, 0.52, sleeve, -0.095, -0.39, 0.5, 0.15, 0.15, 0.06);
  const muzzle = new THREE.Vector3(0, 0.045, -1.36);
  const flash = addMuzzleFlash(g, muzzle);
  g.userData = {
    basePos: new THREE.Vector3(0.39, -0.28, -1.08),
    adsPos: new THREE.Vector3(0.0, -0.187, -0.16),
    baseRot: new THREE.Euler(0.015, 0.17, 0.01),
    adsRot: new THREE.Euler(0.0, 0.0, 0.0),
    flash, muzzle, finishMaterials: [steel, dark]
  };
  g.position.copy(g.userData.basePos);
  g.rotation.copy(g.userData.baseRot);
  g.scale.setScalar(0.68);
  return g;
}

function buildShotgunView() {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.55, metalness: 0.65, flatShading: true });
  const steel = new THREE.MeshStandardMaterial({ color: 0x3b404c, roughness: 0.38, metalness: 0.78, flatShading: true });
  const wood = new THREE.MeshStandardMaterial({ color: 0x623b24, roughness: 0.85, flatShading: true });
  const shellRed = new THREE.MeshStandardMaterial({ color: 0xb82424, roughness: 0.6, flatShading: true });
  const skin = new THREE.MeshStandardMaterial({ color: 0xd6a17a, roughness: 0.88, flatShading: true });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x2b3328, roughness: 0.88, flatShading: true });
  /* Heavy receiver & twin tubular barrel + underbarrel magazine */
  gunBox(g, 0.22, 0.24, 0.7, dark, 0, 0.02, -0.18);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.056, 1.12, 6), steel);
  barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.085, -0.98); g.add(barrel);
  const magTube = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.94, 6), dark);
  magTube.rotation.x = Math.PI / 2; magTube.position.set(0, -0.015, -0.9); g.add(magTube);
  /* See-through optic mounted cleanly on the receiver top */
  addOpticSight(g, 0.225, -0.22, { radius: 0.078, tube: 0.009, mount: 0.016, dotSize: 0.02 });
  /* Ribbed pump-action forend */
  gunBox(g, 0.2, 0.16, 0.46, wood, 0, -0.03, -0.86);
  /* Side-saddle red shells */
  for (let i = 0; i < 4; i++) gunBox(g, 0.036, 0.125, 0.05, shellRed, -0.12, 0.02, -0.08 - i * 0.08);
  /* Stock & grip */
  gunBox(g, 0.18, 0.25, 0.48, wood, 0, -0.08, 0.32, -0.18);
  gunBox(g, 0.05, 0.045, 0.05, steel, 0, 0.155, -1.48);
  /* Hands */
  gunBox(g, 0.2, 0.19, 0.26, skin, 0.01, -0.17, 0.12, -0.1);
  gunBox(g, 0.19, 0.18, 0.26, skin, -0.04, -0.12, -0.8, -0.15);
  gunBox(g, 0.22, 0.22, 0.56, sleeve, 0.055, -0.33, 0.48, 0.08);
  const muzzle = new THREE.Vector3(0, 0.085, -1.56);
  const flash = addMuzzleFlash(g, muzzle);
  g.userData = {
    basePos: new THREE.Vector3(0.38, -0.28, -0.96),
    adsPos: new THREE.Vector3(0.0, -0.153, -0.2),
    baseRot: new THREE.Euler(0.015, 0.16, 0.01),
    adsRot: new THREE.Euler(0.0, 0.0, 0.0),
    flash, muzzle, finishMaterials: [steel, dark, wood]
  };
  g.position.copy(g.userData.basePos);
  g.rotation.copy(g.userData.baseRot);
  g.scale.setScalar(0.68);
  return g;
}

function buildSniperView() {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.5, metalness: 0.72, flatShading: true });
  const olive = new THREE.MeshStandardMaterial({ color: 0x3b4734, roughness: 0.82, flatShading: true });
  const steel = new THREE.MeshStandardMaterial({ color: 0x4b5360, roughness: 0.35, metalness: 0.85, flatShading: true });
  const skin = new THREE.MeshStandardMaterial({ color: 0xd6a17a, roughness: 0.88, flatShading: true });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x2a3326, roughness: 0.88, flatShading: true });
  /* Precision Chassis & Heavy Fluted Barrel */
  gunBox(g, 0.21, 0.22, 1.02, olive, 0, -0.02, -0.22);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.054, 1.44, 6), steel);
  barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.06, -1.18); g.add(barrel);
  /* Heavy Muzzle Brake */
  gunBox(g, 0.12, 0.105, 0.22, dark, 0, 0.06, -1.9);
  /* Bolt handle */
  gunBox(g, 0.17, 0.04, 0.04, steel, 0.13, 0.06, -0.04);
  /* Hollow precision scope mounted proportionally over the chassis */
  gunBox(g, 0.11, 0.07, 0.38, dark, 0, 0.125, -0.34);
  const scope = buildOpticScope({ radius: 0.088, length: 0.44 });
  scope.position.set(0, 0.245, -0.44);
  g.add(scope);
  const scopeDot = scope.userData.dot;
  scopeDot.scale.setScalar(0.02);
  g.sight = scope;
  /* Folding Bipod Legs */
  gunBox(g, 0.042, 0.042, 0.38, dark, -0.1, -0.09, -0.98);
  gunBox(g, 0.042, 0.042, 0.38, dark, 0.1, -0.09, -0.98);
  /* Magazine, Grip & Hands */
  const magazine = gunBox(g, 0.13, 0.25, 0.22, dark, 0, -0.2, -0.26);
  gunBox(g, 0.145, 0.27, 0.18, dark, 0, -0.21, 0.09, -0.18);
  gunBox(g, 0.19, 0.19, 0.26, skin, 0.01, -0.21, 0.11, -0.1);
  gunBox(g, 0.22, 0.22, 0.56, sleeve, 0.045, -0.35, 0.47, 0.09);
  const muzzle = new THREE.Vector3(0, 0.06, -2.02);
  const flash = addMuzzleFlash(g, muzzle);
  g.userData = {
    basePos: new THREE.Vector3(0.39, -0.28, -1.04),
    adsPos: new THREE.Vector3(0.0, -0.1666, -0.2),
    baseRot: new THREE.Euler(0.012, 0.15, 0.008),
    adsRot: new THREE.Euler(0.0, 0.0, 0.0),
    flash, muzzle, magazine, finishMaterials: [olive, steel, dark]
  };
  g.position.copy(g.userData.basePos);
  g.rotation.copy(g.userData.baseRot);
  g.scale.setScalar(0.68);
  return g;
}

function makeBattlefieldCamoTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const colors = ['#313b2d', '#4b5039', '#242b25', '#675a3e', '#3c4534'];
  ctx.fillStyle = colors[0];
  ctx.fillRect(0, 0, 32, 32);
  for (let y = 0; y < 32; y += 4) {
    for (let x = 0; x < 32; x += 4) {
      ctx.fillStyle = colors[(x * 3 + y * 5 + (x * y) % 7) % colors.length];
      ctx.fillRect(x, y, 4, 4);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  return texture;
}

function buildBattlefieldPistolView(camo) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x444b50, roughness: 0.5, metalness: 0.58, flatShading: true });
  const slide = new THREE.MeshStandardMaterial({ color: 0x73796f, roughness: 0.4, metalness: 0.68, flatShading: true });
  const grip = new THREE.MeshStandardMaterial({ map: camo, color: 0xb9b7a5, roughness: 0.9, flatShading: true });
  const glove = new THREE.MeshStandardMaterial({ color: 0x8c8068, roughness: 0.95, flatShading: true });
  const slideMesh = gunBox(g, 0.185, 0.155, 0.58, slide, 0, 0.04, -0.18);
  gunBox(g, 0.175, 0.08, 0.54, metal, 0, -0.02, -0.17);
  gunBox(g, 0.135, 0.035, 0.46, metal, 0, 0.13, -0.21);
  gunCylinder(g, 0.042, 0.16, metal, 0, 0.04, -0.52);
  gunBox(g, 0.17, 0.22, 0.19, grip, 0, -0.13, 0.08, -0.16);
  const magazine = gunBox(g, 0.065, 0.14, 0.12, metal, 0, -0.26, 0.09);
  gunBox(g, 0.145, 0.04, 0.055, metal, 0, -0.02, 0.06);
  gunBox(g, 0.038, 0.038, 0.04, metal, 0, 0.13, -0.45);
  gunBox(g, 0.03, 0.035, 0.035, slide, 0, 0.13, 0.03);
  addOpticSight(g, 0.225, -0.2, { radius: 0.072, tube: 0.009, mount: 0.015, color: 0xff3326, dotSize: 0.019 });
  for (let i = 0; i < 4; i++) gunBox(g, 0.008, 0.075, 0.014, metal, 0.095, 0.05, 0.02 - i * 0.032, -0.25);
  gunBox(g, 0.19, 0.17, 0.23, glove, 0, -0.2, 0.21);
  gunBox(g, 0.2, 0.2, 0.38, glove, 0.035, -0.34, 0.42);
  const muzzle = new THREE.Vector3(0, 0.04, -0.6);
  const flash = addMuzzleFlash(g, muzzle);
  g.userData = { basePos: new THREE.Vector3(0.36, -0.26, -0.96), adsPos: new THREE.Vector3(0, -0.1485, -0.21), baseRot: new THREE.Euler(0.02, 0.2, 0.02), adsRot: new THREE.Euler(), flash, muzzle, magazine, slideMesh, finishMaterials: [metal, slide] };
  g.position.copy(g.userData.basePos);
  g.rotation.copy(g.userData.baseRot);
  g.scale.setScalar(0.66);
  return g;
}

function buildBattlefieldM4View(camo) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x343a3b, roughness: 0.48, metalness: 0.55, flatShading: true });
  const polymer = new THREE.MeshStandardMaterial({ map: camo, color: 0xc3c1a8, roughness: 0.88, flatShading: true });
  const glove = new THREE.MeshStandardMaterial({ color: 0x8c8068, roughness: 0.95, flatShading: true });
  gunBox(g, 0.19, 0.21, 0.36, polymer, 0, 0.015, 0.4);
  gunBox(g, 0.15, 0.15, 0.2, metal, 0, 0.02, 0.13);
  gunBox(g, 0.22, 0.2, 0.42, metal, 0, 0.045, -0.14);
  gunBox(g, 0.11, 0.24, 0.18, polymer, 0, -0.18, -0.08, -0.16);
  const magazine = gunBox(g, 0.135, 0.32, 0.16, metal, 0, -0.22, -0.25, -0.08);
  gunBox(g, 0.19, 0.165, 0.48, metal, 0, 0.045, -0.56);
  gunBox(g, 0.12, 0.03, 0.8, metal, 0, 0.155, -0.34);
  gunCylinder(g, 0.042, 0.54, metal, 0, 0.045, -1.0);
  gunBox(g, 0.075, 0.075, 0.18, metal, 0, 0.045, -1.32);
  /* Hollow red-dot sight scaled realistically to the M4A1 receiver */
  addOpticSight(g, 0.26, -0.26, { radius: 0.084, tube: 0.01, mount: 0.018, dotSize: 0.02 });
  gunBox(g, 0.17, 0.12, 0.36, polymer, 0, -0.15, -0.52);
  for (let i = 0; i < 5; i++) gunBox(g, 0.022, 0.032, 0.04, metal, 0.102, 0.045, -0.38 - i * 0.08);
  for (let i = 0; i < 4; i++) gunBox(g, 0.12, 0.022, 0.03, metal, 0, 0.12, -0.4 - i * 0.085);
  gunBox(g, 0.2, 0.045, 0.05, metal, 0, 0.015, 0.58);
  gunBox(g, 0.2, 0.18, 0.26, glove, 0.015, -0.18, 0.14);
  gunBox(g, 0.21, 0.21, 0.48, glove, 0.045, -0.34, 0.46, 0.08);
  const muzzle = new THREE.Vector3(0, 0.045, -1.42);
  const flash = addMuzzleFlash(g, muzzle);
  g.userData = { basePos: new THREE.Vector3(0.39, -0.28, -1.06), adsPos: new THREE.Vector3(0, -0.1768, -0.18), baseRot: new THREE.Euler(0.015, 0.17, 0.01), adsRot: new THREE.Euler(), flash, muzzle, magazine, finishMaterials: [metal] };
  g.position.copy(g.userData.basePos);
  g.rotation.copy(g.userData.baseRot);
  g.scale.setScalar(0.68);
  return g;
}

function buildBattlefieldAKView(camo) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x373a35, roughness: 0.52, metalness: 0.55, flatShading: true });
  const wood = new THREE.MeshStandardMaterial({ color: 0x67452b, roughness: 0.88, flatShading: true });
  const polymer = new THREE.MeshStandardMaterial({ map: camo, color: 0xb9b69f, roughness: 0.9, flatShading: true });
  const glove = new THREE.MeshStandardMaterial({ color: 0x8c8068, roughness: 0.95, flatShading: true });
  gunBox(g, 0.185, 0.2, 0.36, wood, 0, 0.01, 0.44, 0.05);
  gunBox(g, 0.22, 0.21, 0.44, metal, 0, 0.035, 0.02);
  gunBox(g, 0.17, 0.05, 0.4, metal, 0, 0.155, 0.02);
  gunBox(g, 0.19, 0.16, 0.42, wood, 0, 0.045, -0.38);
  gunBox(g, 0.11, 0.075, 0.38, wood, 0, 0.135, -0.38);
  gunBox(g, 0.075, 0.075, 0.4, metal, 0, 0.05, -0.76);
  gunCylinder(g, 0.04, 0.64, metal, 0, 0.05, -1.18);
  gunBox(g, 0.075, 0.08, 0.16, metal, 0, 0.05, -1.54);
  /* Proportionate AK rail sight mounted cleanly over the dust cover */
  addOpticSight(g, 0.275, -0.24, { radius: 0.084, tube: 0.01, mount: 0.018, dotSize: 0.02 });
  gunBox(g, 0.125, 0.24, 0.16, polymer, 0, -0.17, -0.01, -0.18);
  const magazine = new THREE.Group();
  magazine.position.set(0, -0.24, -0.18);
  gunBox(magazine, 0.135, 0.17, 0.2, metal, 0, 0, 0, -0.16);
  gunBox(magazine, 0.13, 0.18, 0.19, metal, 0, -0.15, 0.04, -0.4);
  g.add(magazine);
  gunBox(g, 0.045, 0.04, 0.14, metal, 0.12, 0.09, 0.03);
  gunBox(g, 0.17, 0.035, 0.045, metal, 0, 0.02, 0.6);
  gunBox(g, 0.2, 0.18, 0.29, glove, 0.01, -0.18, 0.12);
  gunBox(g, 0.22, 0.22, 0.5, glove, 0.045, -0.34, 0.47, 0.08);
  const muzzle = new THREE.Vector3(0, 0.05, -1.62);
  const flash = addMuzzleFlash(g, muzzle);
  g.userData = { basePos: new THREE.Vector3(0.39, -0.28, -1.08), adsPos: new THREE.Vector3(0, -0.1815, -0.19), baseRot: new THREE.Euler(0.015, 0.17, 0.01), adsRot: new THREE.Euler(), flash, muzzle, magazine, finishMaterials: [metal, wood] };
  g.position.copy(g.userData.basePos);
  g.rotation.copy(g.userData.baseRot);
  g.scale.setScalar(0.66);
  return g;
}

function buildBattlefieldRPGView(camo) {
  const g = new THREE.Group();
  const tube = new THREE.MeshStandardMaterial({ color: 0x343b32, roughness: 0.72, metalness: 0.35, flatShading: true });
  const warhead = new THREE.MeshStandardMaterial({ color: 0x6a6b55, roughness: 0.78, metalness: 0.2, flatShading: true });
  const grip = new THREE.MeshStandardMaterial({ map: camo, color: 0xb9b69f, roughness: 0.9, flatShading: true });
  const glove = new THREE.MeshStandardMaterial({ color: 0x8c8068, roughness: 0.95, flatShading: true });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 1.24, 7), tube);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.02, -0.38);
  g.add(barrel);
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.115, 0.18, 7), tube);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.02, -1.06);
  g.add(muzzle);
  const warheadShape = new THREE.Mesh(new THREE.ConeGeometry(0.145, 0.38, 7), warhead);
  warheadShape.rotation.x = -Math.PI / 2;
  warheadShape.position.set(0, 0.02, -1.28);
  g.add(warheadShape);
  gunBox(g, 0.13, 0.15, 0.44, grip, 0, -0.14, 0.06, -0.12);
  gunBox(g, 0.11, 0.18, 0.16, tube, 0, -0.22, 0.32, -0.22);
  gunBox(g, 0.1, 0.2, 0.15, grip, 0, -0.16, -0.5, -0.12);
  gunBox(g, 0.045, 0.09, 0.1, tube, 0, 0.15, -0.38);
  gunBox(g, 0.05, 0.11, 0.09, tube, 0, 0.14, -0.84);
  gunBox(g, 0.2, 0.18, 0.24, glove, 0.02, -0.21, 0.15);
  gunBox(g, 0.22, 0.22, 0.48, glove, 0.045, -0.35, 0.46, 0.08);
  const flash = addMuzzleFlash(g, new THREE.Vector3(0, 0.02, -1.4));
  g.userData = {
    basePos: new THREE.Vector3(0.4, -0.28, -1.08),
    adsPos: new THREE.Vector3(0, -0.18, -0.82),
    baseRot: new THREE.Euler(0.015, 0.17, 0.01),
    adsRot: new THREE.Euler(),
    flash, rocket: warheadShape,
    muzzle: new THREE.Vector3(0, 0.02, -1.4),
    finishMaterials: [tube, warhead]
  };
  g.position.copy(g.userData.basePos);
  g.rotation.copy(g.userData.baseRot);
  g.scale.setScalar(0.66);
  return g;
}

function buildBattlefieldSMGView(camo = null) {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d2128, roughness: 0.45, metalness: 0.45, flatShading: true });
  const bodyMat = camo
    ? new THREE.MeshStandardMaterial({ map: camo, color: 0xc2bfa8, roughness: 0.85, flatShading: true })
    : new THREE.MeshStandardMaterial({ color: 0x4b535e, roughness: 0.4, metalness: 0.35, flatShading: true });
  const polymer = new THREE.MeshStandardMaterial({ color: 0x262a31, roughness: 0.82, flatShading: true });
  gunBox(g, 0.21, 0.19, 0.62, bodyMat, 0, 0.035, -0.22);
  gunBox(g, 0.15, 0.045, 0.56, dark, 0, 0.145, -0.22);
  gunBox(g, 0.19, 0.14, 0.30, polymer, 0, 0.03, -0.62);
  gunCylinder(g, 0.038, 0.32, dark, 0, 0.04, -0.84);
  gunBox(g, 0.16, 0.18, 0.26, polymer, 0, 0.02, 0.20);
  gunBox(g, 0.13, 0.27, 0.16, polymer, 0, -0.18, 0.02, -0.18);
  const magazine = gunBox(g, 0.115, 0.34, 0.14, dark, 0, -0.24, -0.22, -0.08);
  addOpticSight(g, 0.255, -0.24, { radius: 0.074, tube: 0.009, mount: 0.016, dotSize: 0.019 });
  const muzzle = new THREE.Vector3(0, 0.04, -1.0);
  const flash = addMuzzleFlash(g, muzzle);
  g.userData = {
    basePos: new THREE.Vector3(0.36, -0.27, -0.96),
    adsPos: new THREE.Vector3(0.0, -0.1683, -0.18),
    baseRot: new THREE.Euler(0.015, 0.18, 0.01),
    adsRot: new THREE.Euler(0.0, 0.0, 0.0),
    flash, muzzle, magazine, finishMaterials: [bodyMat, dark]
  };
  g.position.copy(g.userData.basePos);
  g.rotation.copy(g.userData.baseRot);
  g.scale.setScalar(0.66);
  return g;
}

function buildBattlefieldShotgunView(camo = null) {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.48, metalness: 0.6, flatShading: true });
  const bodyMat = camo
    ? new THREE.MeshStandardMaterial({ map: camo, color: 0xbcb9a2, roughness: 0.86, flatShading: true })
    : new THREE.MeshStandardMaterial({ color: 0x3b404c, roughness: 0.4, metalness: 0.65, flatShading: true });
  const polymer = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.88, flatShading: true });
  const shellRed = new THREE.MeshStandardMaterial({ color: 0xb82424, roughness: 0.6, flatShading: true });
  gunBox(g, 0.23, 0.24, 0.72, bodyMat, 0, 0.02, -0.18);
  gunCylinder(g, 0.054, 1.10, dark, 0, 0.085, -0.98);
  gunCylinder(g, 0.048, 0.94, polymer, 0, -0.015, -0.90);
  gunBox(g, 0.21, 0.16, 0.44, dark, 0, -0.03, -0.84);
  for (let i = 0; i < 4; i++) gunBox(g, 0.038, 0.125, 0.05, shellRed, -0.125, 0.02, -0.08 - i * 0.08);
  gunBox(g, 0.18, 0.25, 0.46, polymer, 0, -0.07, 0.30, -0.16);
  addOpticSight(g, 0.23, -0.22, { radius: 0.078, tube: 0.009, mount: 0.016, dotSize: 0.02 });
  const muzzle = new THREE.Vector3(0, 0.085, -1.55);
  const flash = addMuzzleFlash(g, muzzle);
  g.userData = {
    basePos: new THREE.Vector3(0.38, -0.28, -0.96),
    adsPos: new THREE.Vector3(0.0, -0.1564, -0.20),
    baseRot: new THREE.Euler(0.015, 0.16, 0.01),
    adsRot: new THREE.Euler(0.0, 0.0, 0.0),
    flash, muzzle, finishMaterials: [bodyMat, dark, polymer]
  };
  g.position.copy(g.userData.basePos);
  g.rotation.copy(g.userData.baseRot);
  g.scale.setScalar(0.68);
  return g;
}

function buildBattlefieldLMGView(camo = null) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x262b30, roughness: 0.46, metalness: 0.58, flatShading: true });
  const olive = camo
    ? new THREE.MeshStandardMaterial({ map: camo, color: 0xb0ad94, roughness: 0.88, flatShading: true })
    : new THREE.MeshStandardMaterial({ color: 0x434f39, roughness: 0.85, flatShading: true });
  const ammoBoxMat = new THREE.MeshStandardMaterial({ color: 0x3b4d32, roughness: 0.86, flatShading: true });
  gunBox(g, 0.26, 0.23, 0.88, metal, 0, 0.03, -0.28);
  gunBox(g, 0.18, 0.055, 0.62, metal, 0, 0.165, -0.28);
  gunBox(g, 0.23, 0.18, 0.56, olive, 0, 0.035, -0.82);
  gunCylinder(g, 0.05, 0.64, metal, 0, 0.045, -1.24);
  gunBox(g, 0.19, 0.25, 0.42, olive, 0, -0.02, 0.30);
  gunBox(g, 0.14, 0.27, 0.18, metal, 0, -0.21, 0.05, -0.16);
  const magazine = gunBox(g, 0.28, 0.29, 0.32, ammoBoxMat, 0, -0.23, -0.26);
  gunBox(g, 0.044, 0.044, 0.36, metal, -0.11, -0.09, -0.96);
  gunBox(g, 0.044, 0.044, 0.36, metal, 0.11, -0.09, -0.96);
  addOpticSight(g, 0.285, -0.30, { radius: 0.082, tube: 0.01, mount: 0.018, dotSize: 0.02 });
  const muzzle = new THREE.Vector3(0, 0.045, -1.58);
  const flash = addMuzzleFlash(g, muzzle);
  g.userData = {
    basePos: new THREE.Vector3(0.41, -0.30, -1.06),
    adsPos: new THREE.Vector3(0.0, -0.1938, -0.18),
    baseRot: new THREE.Euler(0.015, 0.16, 0.01),
    adsRot: new THREE.Euler(0.0, 0.0, 0.0),
    flash, muzzle, magazine, finishMaterials: [metal, olive, ammoBoxMat]
  };
  g.position.copy(g.userData.basePos);
  g.rotation.copy(g.userData.baseRot);
  g.scale.setScalar(0.68);
  return g;
}

function buildBattlefieldDMRView(camo = null) {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b2026, roughness: 0.48, metalness: 0.65, flatShading: true });
  const chassis = camo
    ? new THREE.MeshStandardMaterial({ map: camo, color: 0xbfbca8, roughness: 0.85, flatShading: true })
    : new THREE.MeshStandardMaterial({ color: 0x5c6066, roughness: 0.45, metalness: 0.55, flatShading: true });
  gunBox(g, 0.22, 0.21, 0.98, chassis, 0, -0.01, -0.24);
  gunCylinder(g, 0.044, 1.24, dark, 0, 0.055, -1.08);
  gunBox(g, 0.12, 0.10, 0.20, dark, 0, 0.055, -1.72);
  gunBox(g, 0.18, 0.23, 0.44, dark, 0, -0.02, 0.34);
  const magazine = gunBox(g, 0.135, 0.27, 0.21, dark, 0, -0.20, -0.22);
  gunBox(g, 0.14, 0.26, 0.17, dark, 0, -0.20, 0.09, -0.16);
  gunBox(g, 0.11, 0.07, 0.36, dark, 0, 0.125, -0.34);
  const scope = buildOpticScope({ radius: 0.084, length: 0.40 });
  scope.position.set(0, 0.245, -0.40);
  g.add(scope);
  scope.userData.dot.scale.setScalar(0.02);
  g.sight = scope;
  const muzzle = new THREE.Vector3(0, 0.055, -1.84);
  const flash = addMuzzleFlash(g, muzzle);
  g.userData = {
    basePos: new THREE.Vector3(0.39, -0.28, -1.04),
    adsPos: new THREE.Vector3(0.0, -0.1666, -0.20),
    baseRot: new THREE.Euler(0.012, 0.15, 0.008),
    adsRot: new THREE.Euler(0.0, 0.0, 0.0),
    flash, muzzle, magazine, finishMaterials: [chassis, dark]
  };
  g.position.copy(g.userData.basePos);
  g.rotation.copy(g.userData.baseRot);
  g.scale.setScalar(0.68);
  return g;
}

function setupWeapons() {
  if (weaponGroups.length) return;
  const pistol = buildPistolView();
  const rifle = buildRifleView();
  const shotgun = buildShotgunView();
  const sniper = buildSniperView();
  const uzi = buildBattlefieldSMGView(null);
  const launcher = buildBattlefieldRPGView(makeBattlefieldCamoTexture());
  weaponGroups.push(pistol, rifle, shotgun, sniper, uzi, launcher);
  const camo = makeBattlefieldCamoTexture();
  battlefieldWeaponGroups.push(
    buildBattlefieldPistolView(camo),
    buildBattlefieldM4View(camo),
    buildBattlefieldAKView(camo),
    buildSniperView(),
    buildBattlefieldRPGView(camo),
    buildBattlefieldSMGView(camo),
    buildBattlefieldShotgunView(camo),
    buildBattlefieldLMGView(camo),
    buildBattlefieldDMRView(camo)
  );
  const glove = new THREE.MeshStandardMaterial({ color: 0x8c8068, roughness: 0.95, flatShading: true });
  const sleeve = new THREE.MeshStandardMaterial({ map: camo, color: 0xc3c1a8, roughness: 0.9, flatShading: true });
  const streetGlove = new THREE.MeshStandardMaterial({ color: 0xb98a63, roughness: 0.92, flatShading: true });
  const streetSleeve = new THREE.MeshStandardMaterial({ color: 0x2f333c, roughness: 0.94, flatShading: true });
  /* Off-hand support grip for EVERY viewmodel: Battlefield guns wear camo
     sleeves, Roleplay guns wear a plain dark jacket sleeve so both modes read
     as two-handed, matching recoil/support animation. */
  for (const [groups, gloveMat, sleeveMat] of [
    [weaponGroups, streetGlove, streetSleeve],
    [battlefieldWeaponGroups, glove, sleeve]
  ]) {
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      if (g.userData.supportHand) continue;
      const support = new THREE.Group();
      support.position.set(-0.11, -0.15, i === 0 ? 0.10 : (groups === battlefieldWeaponGroups && i === 4) ? -0.44 : i === 5 ? -0.36 : -0.54);
      gunBox(support, 0.18, 0.15, 0.22, gloveMat, 0, 0, 0);
      gunBox(support, 0.19, 0.19, 0.48, sleeveMat, -0.06, -0.12, 0.27, 0.12, -0.24);
      g.add(support);
      g.userData.supportHand = support;
      g.userData.supportBase = support.position.clone();
      if (g.userData.magazine) g.userData.magazineBase = g.userData.magazine.position.clone();
    }
  }
  for (const g of weaponGroups.concat(battlefieldWeaponGroups)) {
    g.visible = false;
    g.userData.originalFinishColors = g.userData.finishMaterials.map(material => material.color.getHex());
    const material = new THREE.MeshStandardMaterial({ color: 0x252b2b, roughness: 0.75, metalness: 0.45, flatShading: true });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x626b75, roughness: 0.5, metalness: 0.65, flatShading: true });
    const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.32, 6), material);
    suppressor.rotation.x = Math.PI / 2;
    suppressor.position.copy(g.userData.muzzle).add(new THREE.Vector3(0, 0, -0.15));
    const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.18), steelMat);
    muzzleBrake.position.copy(g.userData.muzzle).add(new THREE.Vector3(0, 0, -0.08));
    const heavyBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.062, 0.34, 6), steelMat);
    heavyBarrel.rotation.x = Math.PI / 2;
    heavyBarrel.position.copy(g.userData.muzzle).add(new THREE.Vector3(0, 0, 0.12));
    const scope = buildOpticScope({ radius: 0.062, length: 0.3 });
    scope.position.set(0, 0.24, -0.2);
    const acog = buildOpticScope({ radius: 0.068, length: 0.22 });
    acog.position.set(0, 0.24, -0.2);
    acog.visible = false;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.24, 0.11), material);
    grip.position.set(0, -0.2, -0.56);
    const angledGrip = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.11, 0.24), material);
    angledGrip.rotation.x = 0.45;
    angledGrip.position.set(0, -0.14, -0.54);
    const laserGroup = new THREE.Group();
    laserGroup.position.set(0.125, 0.04, -0.50);
    const laserBody = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.068, 0.18), material);
    const laserBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.005, 0.005, 1.2, 4),
      new THREE.MeshBasicMaterial({ color: 0xff2b2b, transparent: true, opacity: 0.55, toneMapped: false })
    );
    laserBeam.rotation.x = Math.PI / 2;
    laserBeam.position.z = -0.68;
    laserGroup.add(laserBody, laserBeam);
    const extmag = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.2, 0.11), material);
    extmag.position.set(0, -0.3, -0.18);
    g.add(suppressor, muzzleBrake, heavyBarrel, scope, acog, grip, angledGrip, laserGroup, extmag);
    g.userData.customAttachments = {
      silencer: suppressor,
      muzzle_brake: muzzleBrake,
      heavy_barrel: heavyBarrel,
      scope,
      grip,
      angled_grip: angledGrip,
      laser: laserGroup,
      extmag
    };
    g.userData.acogOptic = acog;
    const sight = getWeaponSight(g);
    if (sight) g.userData.sight = sight;
    /* Mount the scope on the same sight line as the red-dot sight so ADS zoom
       looks straight down the tube instead of into the side of the receiver. */
    if (sight && sight.position) {
      /* Widen the scope tube to the weapon's sight aperture without stretching it along
         the barrel: only the cross-section scales, and the rear lens sits at the sight plane. */
      const sightRadius = sight.userData.radius || 0.09;
      scope.scale.set(sightRadius / 0.062, sightRadius / 0.062, 1);
      scope.position.copy(sight.position);
      scope.position.z -= 0.15;
      acog.scale.set(sightRadius / 0.068, sightRadius / 0.068, 1);
      acog.position.copy(sight.position);
      acog.position.z -= 0.09;
    }
    weaponRoot.add(g);
  }
  applyWeaponViewCustomization();
  setupCarCockpit();
}

function applyWeaponViewCustomization() {
  for (const [mode, groups] of [['gtb', weaponGroups], ['bf', battlefieldWeaponGroups]]) {
    groups.forEach((group, index) => {
      const config = KC.getWeaponCustomization(KC.charConfig, mode, index);
      const finish = KC.WEAPON_FINISHES.find(item => item.id === config.finish);
      group.userData.finishMaterials.forEach((material, i) => {
        material.color.setHex(finish.color === null ? group.userData.originalFinishColors[i] : finish.color);
      });
      const attachments = config.attachments === null ? player.attachments : config.attachments;
      const builtInScope = index === 3 || (mode === 'bf' && index === 8);
      const isRpg = mode === 'bf' && index === 4;
      const scoped = attachments.includes('scope') && !builtInScope && !isRpg;
      const savedOptic = (config.optic && config.optic !== 'default') ? config.optic : null;
      const useAcogTube = !isRpg && !builtInScope && !scoped && (savedOptic === 'acog' || savedOptic === 'thermal_scope');
      for (const [name, mesh] of Object.entries(group.userData.customAttachments)) {
        if (isRpg) {
          mesh.visible = false;
        } else if (name === 'scope') {
          mesh.visible = scoped;
        } else if (name === 'muzzle_brake') {
          mesh.visible = attachments.includes('muzzle_brake') && !attachments.includes('silencer');
        } else {
          mesh.visible = attachments.includes(name);
        }
      }
      if (group.userData.acogOptic) group.userData.acogOptic.visible = useAcogTube;
      if (group.userData.sight) group.userData.sight.visible = !scoped && !useAcogTube;
    });
  }
}

function saveWeaponCustomization(index, config) {
  const mode = G.gameMode;
  const loadouts = KC.charConfig.weaponLoadouts;
  if (!loadouts || typeof loadouts !== 'object' || Array.isArray(loadouts)) KC.charConfig.weaponLoadouts = {};
  const modeLoadouts = KC.charConfig.weaponLoadouts[mode];
  if (!modeLoadouts || typeof modeLoadouts !== 'object' || Array.isArray(modeLoadouts)) KC.charConfig.weaponLoadouts[mode] = {};
  const prev = KC.charConfig.weaponLoadouts[mode][index] || {};
  const nextOptic = config.optic !== undefined ? config.optic : (prev.optic || 'default');
  KC.charConfig.weaponLoadouts[mode][index] = {
    finish: config.finish,
    optic: nextOptic,
    attachments: config.attachments
  };
  KC.saveCharConfig(KC.charConfig);
  if (index === state.weapon && nextOptic && nextOptic !== 'default' && OPTICS[nextOptic]) {
    player.opticId = nextOptic;
  }
  if (state.ammo[index] !== undefined) state.ammo[index] = Math.min(state.ammo[index], getMagazineCapacity(index));
  applyWeaponViewCustomization();
  rebuildPlayerRig();
  updateHUD();
}

/* ============================================================
   1st-Person Vehicle Dashboard & Cockpit Viewmodel
   ============================================================ */
const carCockpitRoot = new THREE.Group();
carCockpitRoot.visible = false;
weaponScene.add(carCockpitRoot);

const vehicleDashRoot = new THREE.Group();
vehicleDashRoot.visible = false;
weaponScene.add(vehicleDashRoot);

/* Authentic PS1 Tactical Aircraft / Gunship / Boat Cockpit */
const airCockpit = (() => {
  const g = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.72, metalness: 0.35, flatShading: true });
  const consoleMat = new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.65, metalness: 0.4, flatShading: true });
  const mfdGreen = new THREE.MeshBasicMaterial({ color: 0x246b4c, toneMapped: false });
  const mfdAmber = new THREE.MeshBasicMaterial({ color: 0xd99b26, toneMapped: false });
  const hudLineMat = new THREE.MeshBasicMaterial({ color: 0x57e6c2, toneMapped: false });

  /* Low glare-shield console (leaves full clear forward sightline) */
  const glareShield = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.24, 0.56), frameMat);
  glareShield.position.set(0, -0.44, -0.92);
  g.add(glareShield);
  const centerPod = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.14, 0.44), consoleMat);
  centerPod.position.set(0, -0.32, -0.95);
  g.add(centerPod);

  /* Dual Avionics MFD Displays + Artificial Horizon Bar */
  const leftMfd = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.14), mfdGreen);
  leftMfd.position.set(-0.34, -0.37, -0.635);
  leftMfd.rotation.x = -0.25;
  g.add(leftMfd);
  const rightMfd = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.14), mfdGreen);
  rightMfd.position.set(0.34, -0.37, -0.635);
  rightMfd.rotation.x = -0.25;
  g.add(rightMfd);
  const horizonPivot = new THREE.Group();
  horizonPivot.position.set(0, -0.33, -0.72);
  const horizonBar = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.012, 0.01), hudLineMat);
  horizonPivot.add(horizonBar);
  g.add(horizonPivot);
  /* Warning / status indicator LEDs */
  for (let i = -2; i <= 2; i++) {
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.016, 0.01), i === 0 ? mfdAmber : hudLineMat);
    led.position.set(i * 0.06, -0.275, -0.725);
    g.add(led);
  }

  /* Sloped Armored Canopy Frame Struts (outer left & right edges + top arch) */
  for (const sx of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1.05, 0.055), frameMat);
    strut.position.set(sx * 0.78, 0.06, -0.82);
    strut.rotation.z = sx * 0.24;
    strut.rotation.x = 0.28;
    g.add(strut);
  }
  const topBow = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.04, 0.055), frameMat);
  topBow.position.set(0, 0.50, -0.66);
  g.add(topBow);

  /* Animated Cyclic Flight Stick */
  const stickPivot = new THREE.Group();
  stickPivot.position.set(0, -0.62, -0.64);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.28, 6), frameMat);
  shaft.position.y = 0.14;
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.10, 0.055), consoleMat);
  grip.position.set(0, 0.27, 0.01);
  const triggerBtn = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.02), new THREE.MeshBasicMaterial({ color: 0xff3b3b, toneMapped: false }));
  triggerBtn.position.set(0, 0.30, 0.03);
  stickPivot.add(shaft, grip, triggerBtn);
  g.add(stickPivot);

  vehicleDashRoot.add(g);
  return { group: g, horizonPivot, stickPivot };
})();

let carCockpit = null;

function setupCarCockpit() {
  if (carCockpit) return;
  const g = new THREE.Group();

  const mb = KC.sharedMicroBump || null;
  const dashDark = new THREE.MeshStandardMaterial({ color: 0x161820, roughness: 0.72, metalness: 0.18, flatShading: true, bumpMap: mb, bumpScale: 0.015 });
  const dashSlate = new THREE.MeshStandardMaterial({ color: 0x222632, roughness: 0.65, metalness: 0.22, flatShading: true, bumpMap: mb, bumpScale: 0.012 });
  const trimAccent = new THREE.MeshStandardMaterial({ color: 0xffb13b, roughness: 0.35, metalness: 0.65, emissive: 0xff8a1f, emissiveIntensity: 0.25 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0x9aa4b4, roughness: 0.25, metalness: 0.8, flatShading: true });
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x1a1c24, roughness: 0.58, metalness: 0.15, flatShading: true, bumpMap: mb, bumpScale: 0.018 });
  const hoodMat = new THREE.MeshStandardMaterial({ color: 0xa32b2b, roughness: 0.3, metalness: 0.58, flatShading: true, bumpMap: mb, bumpScale: 0.008 });
  const policeHoodStripeMat = new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.4, metalness: 0.3, flatShading: true });
  const mirrorMat = new THREE.MeshStandardMaterial({ color: 0x1d2c3f, roughness: 0.12, metalness: 0.9, emissive: 0x0d1828, emissiveIntensity: 0.35 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd6a17a, roughness: 0.85, flatShading: true });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0xb82028, roughness: 0.85, flatShading: true });
  const needleRedMat = new THREE.MeshBasicMaterial({ color: 0xff4238, toneMapped: false });
  const needleTealMat = new THREE.MeshBasicMaterial({ color: 0x57e6c2, toneMapped: false });

  /* 1. Exterior Painted Car Hood visible out the front windshield (centered on car at x = +0.26) */
  const hoodGroup = new THREE.Group();
  const hoodMain = gunBox(hoodGroup, 1.56, 0.08, 1.25, hoodMat, 0.26, -0.27, -1.55, 0.045, 0, 0);
  const hoodDome = gunBox(hoodGroup, 0.56, 0.045, 1.05, hoodMat, 0.26, -0.235, -1.5, 0.045, 0, 0);
  const policeStripe = gunBox(hoodGroup, 0.64, 0.048, 1.12, policeHoodStripeMat, 0.26, -0.233, -1.52, 0.045, 0, 0);
  policeStripe.visible = false;
  /* Hood side fenders */
  gunBox(hoodGroup, 0.18, 0.06, 1.18, hoodMat, -0.44, -0.25, -1.52, 0.04, 0, -0.08);
  gunBox(hoodGroup, 0.18, 0.06, 1.18, hoodMat, 0.96, -0.25, -1.52, 0.04, 0, 0.08);
  g.add(hoodGroup);

  /* 2. Animated Windshield Wipers at base of windshield */
  const wiperL = new THREE.Group();
  wiperL.position.set(-0.22, -0.215, -0.94);
  gunBox(wiperL, 0.42, 0.014, 0.018, dashDark, 0.19, 0.01, 0, 0, 0, 0.05);
  const wiperR = new THREE.Group();
  wiperR.position.set(0.28, -0.215, -0.94);
  gunBox(wiperR, 0.42, 0.014, 0.018, dashDark, 0.19, 0.01, 0, 0, 0, 0.05);
  g.add(wiperL, wiperR);

  /* 3. Main Dashboard Cowling & Trim */
  gunBox(g, 1.85, 0.24, 0.44, dashDark, 0.24, -0.34, -0.82, -0.1, 0, 0);
  gunBox(g, 1.82, 0.05, 0.36, dashSlate, 0.24, -0.225, -0.84, 0.05, 0, 0);
  /* Glowing accent LED strip across dashboard */
  gunBox(g, 1.72, 0.012, 0.02, trimAccent, 0.24, -0.252, -0.66);

  /* AC Vents (left, center-left, center-right, far-right) */
  for (const vx of [-0.36, 0.17, 0.47, 0.88]) {
    gunBox(g, 0.11, 0.048, 0.03, chromeMat, vx, -0.24, -0.68);
    gunBox(g, 0.095, 0.034, 0.034, dashDark, vx, -0.24, -0.678);
  }

  /* 4. Driver Instrument Cluster Binnacle & Live Canvas Gauge Display (directly in front at x = -0.05) */
  const clusterX = -0.05;
  gunBox(g, 0.38, 0.145, 0.08, dashSlate, clusterX, -0.192, -0.755, -0.06, 0, 0);
  gunBox(g, 0.39, 0.022, 0.14, dashDark, clusterX, -0.118, -0.725, 0.06, 0, 0);

  const gaugeCanvas = document.createElement('canvas');
  gaugeCanvas.width = 512;
  gaugeCanvas.height = 220;
  const gaugeTex = KC.makeCanvasTexture(gaugeCanvas, true);
  const gaugeScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.33, 0.126),
    new THREE.MeshBasicMaterial({ map: gaugeTex, toneMapped: false })
  );
  gaugeScreen.position.set(clusterX, -0.192, -0.705);
  gaugeScreen.rotation.x = -0.06;
  g.add(gaugeScreen);

  /* Physical 3D rotating Tachometer (left) and Speedometer (right) Needles in front of gaugeScreen */
  const tachNeedlePivot = new THREE.Group();
  tachNeedlePivot.position.set(clusterX - 0.10, -0.20, -0.698);
  tachNeedlePivot.rotation.x = -0.06;
  gunBox(tachNeedlePivot, 0.006, 0.036, 0.004, needleTealMat, 0, 0.015, 0);
  g.add(tachNeedlePivot);

  const speedNeedlePivot = new THREE.Group();
  speedNeedlePivot.position.set(clusterX + 0.10, -0.20, -0.698);
  speedNeedlePivot.rotation.x = -0.06;
  gunBox(speedNeedlePivot, 0.006, 0.036, 0.004, needleRedMat, 0, 0.015, 0);
  g.add(speedNeedlePivot);

  /* 5. Center Console & Live Infotainment / Police MDT Screen (to the right at x = +0.32) */
  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(0.32, -0.23, -0.69);
  consoleGroup.rotation.y = -0.16;
  gunBox(consoleGroup, 0.29, 0.17, 0.06, dashSlate, 0, 0, 0, -0.12, 0, 0);
  gunBox(consoleGroup, 0.27, 0.15, 0.064, chromeMat, 0, 0, 0.002, -0.12, 0, 0);

  const navCanvas = document.createElement('canvas');
  navCanvas.width = 384;
  navCanvas.height = 220;
  const navTex = KC.makeCanvasTexture(navCanvas, true);
  const navScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.25, 0.132),
    new THREE.MeshBasicMaterial({ map: navTex, toneMapped: false })
  );
  navScreen.position.set(0, 0, 0.035);
  navScreen.rotation.x = -0.12;
  consoleGroup.add(navScreen);

  /* Hazard button & climate knobs below screen */
  const hazardMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b, toneMapped: false });
  gunBox(consoleGroup, 0.032, 0.022, 0.02, hazardMat, 0, -0.105, 0.03);
  for (const kx of [-0.075, 0.075]) {
    gunCylinder(consoleGroup, 0.016, 0.022, chromeMat, kx, -0.105, 0.03);
  }
  /* Lower gear shifter tunnel & stick */
  gunBox(consoleGroup, 0.22, 0.16, 0.38, dashDark, 0, -0.22, 0.14);
  gunCylinder(consoleGroup, 0.012, 0.11, chromeMat, -0.02, -0.12, 0.14);
  gunBox(consoleGroup, 0.042, 0.036, 0.055, leatherMat, -0.02, -0.08, 0.14);
  g.add(consoleGroup);

  const humveeInterior = new THREE.Group();
  const militaryPanel = new THREE.MeshStandardMaterial({ color: 0x454d3b, roughness: 0.9, metalness: 0.2, flatShading: true });
  const militaryDark = new THREE.MeshStandardMaterial({ color: 0x252b24, roughness: 0.88, metalness: 0.2, flatShading: true });
  gunBox(humveeInterior, 0.38, 0.20, 0.09, militaryPanel, 0.34, -0.23, -0.66);
  gunBox(humveeInterior, 0.28, 0.09, 0.025, militaryDark, 0.34, -0.19, -0.605);
  for (const x of [0.23, 0.30, 0.37, 0.44]) {
    gunBox(humveeInterior, 0.035, 0.025, 0.012, chromeMat, x, -0.19, -0.588);
  }
  gunBox(humveeInterior, 0.22, 0.16, 0.35, militaryDark, 0.34, -0.43, -0.53);
  gunBox(humveeInterior, 0.11, 0.045, 0.02, needleRedMat, 0.34, -0.30, -0.60);
  gunBox(humveeInterior, 0.08, 0.64, 0.09, militaryPanel, -0.52, 0.06, -0.69, -0.2, 0, -0.08);
  gunBox(humveeInterior, 0.08, 0.64, 0.09, militaryPanel, 1.0, 0.06, -0.75, -0.2, 0, 0.08);
  gunBox(humveeInterior, 0.055, 0.52, 0.08, militaryPanel, 0.25, 0.10, -0.83, -0.18);
  gunBox(humveeInterior, 1.5, 0.08, 0.12, militaryPanel, 0.24, 0.36, -0.70);
  humveeInterior.visible = false;
  g.add(humveeInterior);

  /* 6. Steering Column, 3-Spoke Steering Wheel & Driver Hands */
  const steeringCol = new THREE.Group();
  steeringCol.position.set(clusterX, -0.235, -0.52);
  steeringCol.rotation.x = 0.16;
  const colShaft = gunCylinder(steeringCol, 0.034, 0.16, dashDark, 0, -0.055, -0.06);
  colShaft.rotation.x = Math.PI / 2 - 0.52;
  /* Turn signal & wiper stalks behind wheel */
  gunBox(steeringCol, 0.09, 0.012, 0.014, dashSlate, -0.07, -0.025, -0.03, 0, 0, 0.15);
  gunBox(steeringCol, 0.09, 0.012, 0.014, dashSlate, 0.07, -0.025, -0.03, 0, 0, -0.15);

  const wheelPivot = new THREE.Group();
  steeringCol.add(wheelPivot);

  /* 8-segment low-poly octagonal steering wheel rim */
  const wheelRadius = 0.158;
  const segLen = wheelRadius * 0.84;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const rx = Math.cos(a) * wheelRadius;
    const ry = Math.sin(a) * wheelRadius;
    gunBox(wheelPivot, segLen, 0.02, 0.022, leatherMat, rx, ry, 0, 0, 0, a + Math.PI / 2);
  }
  /* 12-o'clock amber racing stripe on top of wheel rim */
  gunBox(wheelPivot, 0.026, 0.023, 0.025, trimAccent, 0, wheelRadius * 0.96, 0);

  /* Steering wheel center hub & 3 spokes (angled slightly down to leave upper gauge window completely open) */
  gunCylinder(wheelPivot, 0.038, 0.03, dashSlate, 0, -0.01, 0);
  gunCylinder(wheelPivot, 0.018, 0.034, trimAccent, 0, -0.01, 0.002);
  gunBox(wheelPivot, 0.12, 0.02, 0.016, chromeMat, -0.088, -0.028, -0.004, 0, 0, 0.22);
  gunBox(wheelPivot, 0.12, 0.02, 0.016, chromeMat, 0.088, -0.028, -0.004, 0, 0, -0.22);
  gunBox(wheelPivot, 0.024, 0.11, 0.016, chromeMat, 0, -0.088, -0.004);

  /* Driver's Left & Right Hands + Forearms gripping the steering wheel at 8:30 and 3:30 */
  gunBox(wheelPivot, 0.048, 0.062, 0.052, skinMat, -wheelRadius * 0.96, -0.025, 0.012, 0, 0, 0.12);
  gunBox(wheelPivot, 0.068, 0.068, 0.24, sleeveMat, -wheelRadius * 1.06, -0.09, 0.13, 0.35, -0.18, 0);
  gunBox(wheelPivot, 0.048, 0.062, 0.052, skinMat, wheelRadius * 0.96, -0.025, 0.012, 0, 0, -0.12);
  gunBox(wheelPivot, 0.068, 0.068, 0.24, sleeveMat, wheelRadius * 1.06, -0.09, 0.13, 0.35, 0.18, 0);

  g.add(steeringCol);

  /* 7. Windshield A-Pillars, Roof Header, Rearview Mirror & Left Side Mirror */
  gunBox(g, 0.065, 0.68, 0.085, dashDark, -0.54, 0.08, -0.72, -0.35, 0, -0.14);
  gunBox(g, 0.065, 0.68, 0.085, dashDark, 1.02, 0.08, -0.78, -0.35, 0, 0.14);
  gunBox(g, 1.75, 0.07, 0.14, dashDark, 0.24, 0.39, -0.68, 0.15, 0, 0);

  /* Top Rearview Mirror */
  gunBox(g, 0.02, 0.06, 0.02, dashDark, 0.26, 0.34, -0.66);
  gunBox(g, 0.23, 0.058, 0.026, dashSlate, 0.26, 0.305, -0.66, 0, -0.14, 0);
  gunBox(g, 0.215, 0.046, 0.028, mirrorMat, 0.26, 0.305, -0.658, 0, -0.14, 0);

  /* Left Exterior Side-View Mirror */
  const sideMirror = new THREE.Group();
  sideMirror.position.set(-0.63, -0.12, -0.82);
  sideMirror.rotation.y = 0.28;
  gunBox(sideMirror, 0.14, 0.085, 0.05, hoodMat, 0, 0, 0);
  gunBox(sideMirror, 0.12, 0.07, 0.054, mirrorMat, 0, 0, 0.004);
  gunBox(sideMirror, 0.06, 0.025, 0.03, dashDark, 0.08, -0.02, 0);
  g.add(sideMirror);

  carCockpitRoot.add(g);
  carCockpit = {
    group: g,
    hoodMat,
    policeStripe,
    consoleGroup,
    humveeInterior,
    skinMat,
    sleeveMat,
    wheelPivot,
    tachNeedlePivot,
    speedNeedlePivot,
    wiperL,
    wiperR,
    gaugeCanvas,
    gaugeTex,
    navCanvas,
    navTex,
    steerAngle: 0,
    wiperPhase: 0,
    canvasTimer: 0,
    lastCarColor: -1,
    lastIsPolice: null,
    lastIsHumvee: null
  };
}

function syncCockpitDriverColors() {
  if (!carCockpit || !KC.CHAR_OPTIONS || !KC.charConfig) return;
  const O = KC.CHAR_OPTIONS;
  const cfg = KC.charConfig;
  const skinHex = (O.skins[cfg.skinIdx] || O.skins[0]).hex;
  const shirtHex = (O.shirtColors[cfg.shirtColorIdx] || O.shirtColors[0]).hex;
  carCockpit.skinMat.color.setHex(skinHex);
  carCockpit.sleeveMat.color.setHex(shirtHex);
}

function drawCockpitCanvases(car) {
  if (!carCockpit || !car) return;
  const mph = Math.round(Math.abs(car.speed) * 2.237);
  const maxMph = Math.round((car.maxSpeed || 28) * 2.237);
  const speedRatio = clamp(Math.abs(car.speed) / Math.max(1, car.maxSpeed), 0, 1);
  const gear = car.speed < -0.4 ? 'R' : (mph === 0 ? 'N' : 'D' + clamp(1 + Math.floor(mph / 14), 1, 5));

  /* 1. Instrument Cluster Display */
  {
    const c = carCockpit.gaugeCanvas;
    const ctx = c.getContext('2d');
    const W = c.width, H = c.height;
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(255, 177, 59, 0.32)';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, W - 8, H - 8);

    /* Left Dial: RPM Tachometer */
    const lx = 104, ly = 128, r = 74;
    ctx.strokeStyle = 'rgba(87, 230, 194, 0.25)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(lx, ly, r, Math.PI * 0.8, Math.PI * 2.2);
    ctx.stroke();

    const rpmRatio = mph === 0 ? 0.12 : clamp(0.22 + ((mph % 16) / 16) * 0.55 + speedRatio * 0.25, 0.12, 0.98);
    ctx.strokeStyle = rpmRatio > 0.82 ? '#ff3b3b' : '#57e6c2';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(lx, ly, r, Math.PI * 0.8, Math.PI * (0.8 + rpmRatio * 1.4));
    ctx.stroke();

    ctx.fillStyle = '#8fa3b8';
    ctx.font = '700 16px Rajdhani, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RPM x1000', lx, ly + 44);

    /* Right Dial: Speedometer Arc */
    const rx = W - 104, ry = 128;
    ctx.strokeStyle = 'rgba(255, 177, 59, 0.22)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(rx, ry, r, Math.PI * 0.8, Math.PI * 2.2);
    ctx.stroke();

    ctx.strokeStyle = '#ffb13b';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(rx, ry, r, Math.PI * 0.8, Math.PI * (0.8 + speedRatio * 1.4));
    ctx.stroke();
    ctx.fillStyle = '#8fa3b8';
    ctx.fillText('MAX ' + maxMph, rx, ry + 44);

    /* Center Digital Speed & Gear Readout */
    ctx.fillStyle = '#f2e8d5';
    ctx.font = '400 72px Anton, Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(mph), W / 2, 108);

    ctx.fillStyle = '#ffb13b';
    ctx.font = '700 18px Rajdhani, sans-serif';
    ctx.fillText('MPH', W / 2, 132);

    /* Gear badge */
    ctx.fillStyle = gear === 'R' ? 'rgba(255,59,59,0.22)' : 'rgba(87,230,194,0.18)';
    ctx.fillRect(W / 2 - 34, 146, 68, 34);
    ctx.strokeStyle = gear === 'R' ? '#ff3b3b' : '#57e6c2';
    ctx.lineWidth = 2;
    ctx.strokeRect(W / 2 - 34, 146, 68, 34);
    ctx.fillStyle = gear === 'R' ? '#ff3b3b' : '#57e6c2';
    ctx.font = '700 24px Rajdhani, sans-serif';
    ctx.fillText(gear, W / 2, 171);

    carCockpit.gaugeTex.needsUpdate = true;
  }

  /* 2. Center Console Infotainment / Police MDT Screen */
  {
    const c = carCockpit.navCanvas;
    const ctx = c.getContext('2d');
    const W = c.width, H = c.height;
    ctx.fillStyle = car.isPolice ? '#08111e' : '#0b0e16';
    ctx.fillRect(0, 0, W, H);

    const accent = car.isPolice ? '#65b8ff' : '#ffb13b';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, W - 8, H - 8);

    ctx.fillStyle = accent;
    ctx.fillRect(4, 4, W - 8, 34);
    ctx.fillStyle = '#090b10';
    ctx.font = '700 19px Rajdhani, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(car.isPolice ? 'POLICE // 911 MDT TERMINAL' : 'POLYGONE NAV // 2026', 14, 27);

    const area = areaNameAt(car.x, car.z);
    ctx.fillStyle = '#f2e8d5';
    ctx.font = '700 26px Rajdhani, sans-serif';
    ctx.fillText(area, 16, 74);

    ctx.fillStyle = '#57e6c2';
    ctx.font = '600 18px Rajdhani, sans-serif';
    const dist = Math.round(contractDistance());
    ctx.fillText('TARGET: ' + (state.contract.location || 'KC').toUpperCase() + ' (' + dist + 'm)', 16, 104);

    /* Simulated GPS road grid lines on console display */
    ctx.strokeStyle = 'rgba(87, 230, 194, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 120, W - 32, 52);
    const barW = clamp((1 - dist / 240) * (W - 40), 18, W - 40);
    ctx.fillStyle = 'rgba(87, 230, 194, 0.28)';
    ctx.fillRect(20, 124, barW, 44);
    ctx.fillStyle = '#f2e8d5';
    ctx.font = '700 17px Rajdhani, sans-serif';
    ctx.fillText(car.isPolice ? 'CODE 3 · SIREN ACTIVE' : '♪ 104.9 JAZZ & BASS FM', 28, 152);

    ctx.fillStyle = 'rgba(242,232,213,0.6)';
    ctx.font = '600 16px Rajdhani, sans-serif';
    ctx.fillText(formatClock(state.timeMinutes) + ' · ' + state.weather + ' · HEADLIGHTS ON', 16, 200);

    carCockpit.navTex.needsUpdate = true;
  }
}

function updateCarCockpitView(dt) {
  if (!carCockpit) return;
  const isCar = !activeVehicle || !activeVehicle.type || activeVehicle.type === 'car';
  const isTank = !!activeVehicle && activeVehicle.style === 'tank';
  const show = G.mode === 'playing' && !!activeVehicle && player.cameraMode === '1p' && isCar && !isTank && activeSeat === 'driver';
  carCockpitRoot.visible = show;
  /* Tactical aircraft/boat/tank cockpit for heli, plane, boat & tank driver */
  const showDash = G.mode === 'playing' && !!activeVehicle && player.cameraMode === '1p' && (!isCar || isTank) && activeSeat === 'driver';
  vehicleDashRoot.visible = showDash;
  if (!show && !showDash) return;
  if (showDash && airCockpit) {
    const v = activeVehicle;
    const kbSteer = (isControlDown('moveLeft') ? 1 : 0) - (isControlDown('moveRight') ? 1 : 0) + gamepadState.steer;
    const vib = Math.sin(gameTime * 34) * 0.0018;
    airCockpit.horizonPivot.rotation.z = -(v.roll || 0);
    airCockpit.horizonPivot.position.y = -0.33 + clamp((v.pitch || 0) * 0.14, -0.05, 0.05);
    airCockpit.stickPivot.rotation.z = lerp(airCockpit.stickPivot.rotation.z, kbSteer * 0.25, 1 - Math.exp(-dt * 10));
    airCockpit.stickPivot.rotation.x = lerp(airCockpit.stickPivot.rotation.x, (v.pitch || 0) * 0.45, 1 - Math.exp(-dt * 10));
    airCockpit.group.position.set(0, vib, 0);
    airCockpit.group.rotation.set(clamp(-player.carLookPitch * 0.35, -0.2, 0.2), clamp(-player.carLookYaw * 0.25, -0.25, 0.25), 0);
    return;
  }

  const car = activeVehicle;
  const isHumvee = car.style === 'humvee';
  carCockpit.humveeInterior.visible = isHumvee;
  carCockpit.consoleGroup.visible = !isHumvee;
  /* Sync exterior hood paint color with the active vehicle */
  const desiredColor = car.isPolice ? 0x182030 : (car.color || 0xa32b2b);
  if (carCockpit.lastCarColor !== desiredColor || carCockpit.lastIsPolice !== car.isPolice || carCockpit.lastIsHumvee !== isHumvee) {
    carCockpit.lastCarColor = desiredColor;
    carCockpit.lastIsPolice = car.isPolice;
    carCockpit.lastIsHumvee = isHumvee;
    carCockpit.hoodMat.color.setHex(desiredColor);
    carCockpit.policeStripe.visible = !!car.isPolice;
    syncCockpitDriverColors();
    if (isHumvee) {
      carCockpit.sleeveMat.color.setHex(0x505c40);
      carCockpit.skinMat.color.setHex(0x252b24);
    }
  }

  /* Steering wheel & hands rotation */
  const kbSteer = (isControlDown('moveLeft') ? 1 : 0) - (isControlDown('moveRight') ? 1 : 0);
  const steerInput = clamp(kbSteer + gamepadState.steer, -1, 1);
  carCockpit.steerAngle = lerp(carCockpit.steerAngle, steerInput * 1.18, 1 - Math.exp(-dt * 12));
  carCockpit.wheelPivot.rotation.z = carCockpit.steerAngle;

  /* 3D Gauge Needles rotation */
  const speedRatio = clamp(Math.abs(car.speed) / Math.max(1, car.maxSpeed), 0, 1);
  const mph = Math.abs(car.speed) * 2.237;
  const rpmRatio = mph < 0.5 ? 0.12 : clamp(0.25 + ((mph % 16) / 16) * 0.55 + speedRatio * 0.2, 0.12, 0.98);
  carCockpit.tachNeedlePivot.rotation.z = lerp(1.85, -1.85, rpmRatio);
  carCockpit.speedNeedlePivot.rotation.z = lerp(1.85, -1.85, speedRatio);

  /* Animated Windshield Wipers during Rain or Storm */
  const raining = state.weather === 'RAIN' || state.weather === 'STORM';
  if (raining) {
    const wiperSpd = state.weather === 'STORM' ? 6.5 : 4.2;
    carCockpit.wiperPhase += dt * wiperSpd;
  } else {
    carCockpit.wiperPhase = lerp(carCockpit.wiperPhase, 0, dt * 5);
  }
  const wipeAngle = raining ? Math.abs(Math.sin(carCockpit.wiperPhase)) * 1.25 : 0;
  carCockpit.wiperL.rotation.z = wipeAngle;
  carCockpit.wiperR.rotation.z = wipeAngle;

  /* Keep 1P wheeled vehicle dashboard & steering wheel FIXED to the car chassis!
     Looking left/right/up/down rotates the driver's head without dragging the dash along. */
  const speedShake = Math.sin(gameTime * 28) * 0.0012 * clamp(Math.abs(car.speed) / 15, 0.15, 1.2);
  const accelPitch = ((isControlDown('throttle') || gamepadState.throttle > 0.1) ? -0.012 : 0) + ((isControlDown('brake') || gamepadState.brake > 0.1) ? 0.016 : 0);
  const camRoll = -steerInput * 0.016 * clamp(Math.abs(car.speed) / 10, 0, 1);
  const qHead = new THREE.Quaternion().setFromEuler(new THREE.Euler(clamp(player.carLookPitch, -0.55, 0.65), player.carLookYaw, camRoll, 'YXZ'));
  const qChassis = qHead.clone().invert();
  const qTilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(accelPitch, 0, -steerInput * 0.015 * speedRatio, 'YXZ'));
  carCockpit.group.quaternion.copy(qChassis).multiply(qTilt);
  carCockpit.group.position.set(0, speedShake, 0);
  if (Math.abs(weaponCamera.fov - camera.fov) > 0.05) {
    weaponCamera.fov = camera.fov;
    weaponCamera.updateProjectionMatrix();
  }

  carCockpit.canvasTimer += dt;
  if (carCockpit.canvasTimer >= 0.08) {
    carCockpit.canvasTimer = 0;
    drawCockpitCanvases(car);
  }
}

function updateWeaponView(dt) {
  /* Strict asset culling: don't show hand pistol inside vehicles with native weapon systems */
  const hasVehWep = !!activeVehicle && hasNativeWeapons(activeVehicle);
  const aimingInVehicle = !!activeVehicle && !hasVehWep && (player.aiming || pointer.aiming || pointer.firing || gamepadState.vehAim || gamepadState.vehFire || isControlDown('vehicleAim') || isControlDown('vehicleFire'));
  const activeWeaponGroups = G.gameMode === 'bf' ? battlefieldWeaponGroups : weaponGroups;
  const inactiveWeaponGroups = G.gameMode === 'bf' ? weaponGroups : battlefieldWeaponGroups;
  /* Never draw the viewmodel during a cutscene: the camera is elsewhere. */
  const show = G.mode === 'playing' && !cinematic.active && !player.holstered
    && player.cameraMode === '1p' && !player.climbing && !!activeWeaponGroups.length
    && (!activeVehicle || aimingInVehicle);
  const w = getWeaponSpec();
  const optic = getOptic(w);
  const useLensOptic = optic.overlay === 'lens';
  const scopedAiming = show && player.aiming && player.adsBlend > 0.88 && weaponHasScope(w) && useLensOptic;
  const scopeView = $('scope-view');
  if (scopeView) {
    scopeView.classList.toggle('hidden', !scopedAiming);
    scopeView.setAttribute('aria-hidden', String(!scopedAiming));
    if (scopedAiming) {
      const readout = scopeView.querySelector('.scope-readout');
      if (readout) readout.textContent = 'OPTIC // ' + optic.name + ' — [B] ADJUST ZOOM';
    }
  }
  /* Holo / red dot reticle overlays while ADS with non-magnified optics */
  const opticReticle = $('optic-reticle');
  /* Weapons with a real 3D optic aim through their own sight, so the flat HUD ring
     is only a fallback for iron-sight weapons. */
  const activeGroup = activeWeaponGroups[state.weapon];
  const activeSight = activeGroup && activeGroup.userData.sight;
  const activeAcog = activeGroup && activeGroup.userData.acogOptic;
  const activeScopeAtt = activeGroup && activeGroup.userData.customAttachments && activeGroup.userData.customAttachments.scope;
  const isRpg = G.gameMode === 'bf' && state.weapon === 4;
  const builtInScope = state.weapon === 3 || (G.gameMode === 'bf' && state.weapon === 8);
  const usingAcog = !!activeAcog && !isRpg && !builtInScope && (optic.id === 'acog' || optic.id === 'thermal_scope') && (!activeScopeAtt || !activeScopeAtt.visible);
  if (activeAcog && !isRpg && !builtInScope && (!activeScopeAtt || !activeScopeAtt.visible)) {
    activeAcog.visible = usingAcog;
    if (activeSight) activeSight.visible = !usingAcog;
  }
  const visibleOpticObj = (usingAcog ? activeAcog : (activeScopeAtt && activeScopeAtt.visible) ? activeScopeAtt : activeSight);
  if (visibleOpticObj && visibleOpticObj.userData) {
    if (visibleOpticObj.userData.dot && optic.color) visibleOpticObj.userData.dot.material.color.setHex(optic.color);
    if (visibleOpticObj.userData.glass) {
      visibleOpticObj.userData.glass.material.color.setHex(optic.thermalTint ? 0x3ec8ff : 0xa9dcf3);
      visibleOpticObj.userData.glass.material.opacity = optic.thermalTint ? 0.16 : 0.11;
    }
  }
  const usingSightModel = (!!activeSight && activeSight.visible) || usingAcog || (!!activeScopeAtt && activeScopeAtt.visible);
  const opticAiming = show && player.aiming && player.adsBlend > 0.35 && !useLensOptic && !usingSightModel;
  if (opticReticle) {
    opticReticle.classList.toggle('hidden', !opticAiming);
    opticReticle.setAttribute('aria-hidden', String(!opticAiming));
    if (opticAiming) opticReticle.setAttribute('data-optic', optic.reticle);
  }
  const scopeEl = $('scope-overlay');
  if (scopeEl) scopeEl.classList.add('hidden');
  weaponRoot.visible = show && !scopedAiming;
  if (!show || scopedAiming) {
    weaponRoot.rotation.set(0, 0, 0);
    state.recoilPitch *= Math.exp(-dt * 13);
    state.recoilYaw *= Math.exp(-dt * 13);
    return;
  }
  for (let i = 0; i < inactiveWeaponGroups.length; i++) inactiveWeaponGroups[i].visible = false;
  for (let i = 0; i < activeWeaponGroups.length; i++) activeWeaponGroups[i].visible = i === state.weapon;
  const g = activeWeaponGroups[state.weapon];
  if (!g) return;
  const ud = g.userData;
  const kick = clamp(state.recoilPitch / Math.max(0.001, w.recoil), 0, 2);
  const reloadProgress = state.reloading ? 1 - clamp(state.reloadTimer / w.reload, 0, 1) : 0;
  const dip = Math.sin(reloadProgress * Math.PI);

  /* Tactical 1P Weapon Handling: Sprint Lowering, Weighty Gait Sway, Mouse Inertia & Equip Raise */
  const horizSpd = Math.hypot(player.vel.x, player.vel.z);
  const speedRatio = clamp(horizSpd / 5.2, 0, 1.35);
  const isSprinting1P = (isControlDown('sprint') || gamepadState.sprint) && horizSpd > 5.0 && !player.aiming && !state.firing && !state.reloading && !player.crouching;
  player.sprintBlend = lerp(player.sprintBlend || 0, isSprinting1P ? 1 : 0, 1 - Math.exp(-dt * 11));
  player.equipBlend = Math.max(0, (player.equipBlend || 0) - dt * 3.8);
  player.swayX = lerp(player.swayX || 0, 0, 1 - Math.exp(-dt * 10));
  player.swayY = lerp(player.swayY || 0, 0, 1 - Math.exp(-dt * 10));

  const adsDamp = 1 - player.adsBlend * 0.82;
  const hipBlend = 1 - player.adsBlend;
  const idleBreatheY = Math.sin(gameTime * 2.1) * 0.0024 * adsDamp;
  const idleBreatheX = Math.cos(gameTime * 1.05) * 0.0016 * adsDamp;
  const walk = Math.sin(player.bobPhase * 0.55) * adsDamp;
  const walkY = Math.abs(Math.sin(player.bobPhase * 1.1)) * (0.0065 + player.sprintBlend * 0.009) * speedRatio * adsDamp;
  const gaitX = Math.cos(player.bobPhase * 0.55) * (0.0055 + player.sprintBlend * 0.011) * speedRatio * adsDamp;

  const sb = player.sprintBlend * (1 - player.adsBlend);
  const bx = lerp(ud.basePos.x, ud.adsPos.x, player.adsBlend) - sb * 0.11;
  const by = lerp(ud.basePos.y, ud.adsPos.y, player.adsBlend) - sb * 0.065;
  const bz = lerp(ud.basePos.z, ud.adsPos.z, player.adsBlend) + sb * 0.04;

  const rx = lerp(ud.baseRot.x, ud.adsRot.x, player.adsBlend) - sb * 0.22;
  const ry = lerp(ud.baseRot.y, ud.adsRot.y, player.adsBlend) + sb * 0.58;
  const rz = lerp(ud.baseRot.z, ud.adsRot.z, player.adsBlend) + sb * 0.28;
  const equipDip = player.equipBlend * player.equipBlend;
  player.loweredBlend = lerp(player.loweredBlend || 0, !activeVehicle && state.weaponLowered ? 1 : 0, 1 - Math.exp(-dt * 10));
  const lowered = player.loweredBlend;
  const meleeSwing = state.meleeTimer > 0 ? Math.sin((1 - state.meleeTimer / 0.6) * Math.PI) : 0;
  if (ud.magazineBase) {
    ud.magazine.position.copy(ud.magazineBase);
    ud.magazine.position.y -= dip * 0.18;
  }
  if (ud.slideMesh) ud.slideMesh.position.z = -0.18 + kick * 0.055;
  if (ud.rocket) ud.rocket.visible = state.ammo[state.weapon] > 0 || (state.reloading && reloadProgress > 0.55);
  if (ud.supportHand) {
    const support = ud.supportHand;
    support.position.copy(ud.supportBase);
    if (ud.magazineBase && state.reloading) {
      const reach = Math.min(1, dip * 2);
      support.position.lerp(new THREE.Vector3(ud.magazine.position.x - 0.09, ud.magazine.position.y - 0.04, ud.magazine.position.z), reach);
    } else if (ud.rocket && state.reloading) {
      support.position.lerp(new THREE.Vector3(-0.09, -0.07, -0.95), dip);
    }
    support.rotation.z = dip * 0.22;
  }

  /* Rotate ADS lean cant around the optical axis (weaponRoot) so the sight reticle stays locked on center screen. */
  weaponRoot.rotation.set(0, 0, -player.leanAmount * 0.14 * player.adsBlend);
  g.position.set(
    bx + gaitX + idleBreatheX + (player.swayX || 0) * adsDamp + player.leanAmount * 0.032 * hipBlend + meleeSwing * 0.12,
    by - dip * 0.28 - equipDip * 0.22 - walkY + idleBreatheY + (player.swayY || 0) * adsDamp - lowered * 0.20 + meleeSwing * 0.08,
    bz + kick * 0.085 + dip * 0.06 - meleeSwing * 0.24
  );
  g.rotation.set(
    rx - kick * 0.10 + dip * 0.62 - equipDip * 0.45 + walk * 0.005 + (player.swayY || 0) * 1.4 * adsDamp - lowered * 0.45 + meleeSwing * 0.28,
    ry + gaitX * 0.45 + dip * 0.18 + (player.swayX || 0) * 1.6 * adsDamp - meleeSwing * 0.60,
    rz + dip * 0.2 + gaitX * 0.18 - player.leanAmount * 0.18 * hipBlend - (player.swayX || 0) * 0.9 * adsDamp - meleeSwing * 0.40
  );

  const flash = ud.flash;
  flash.visible = state.muzzleTimer > 0;
  if (flash.visible) {
    const p = clamp(state.muzzleTimer / 0.055, 0, 1);
    flash.material.opacity = p * 0.95;
    const s = rand(0.26, 0.42);
    flash.scale.set(s, s, 1);
    flash.material.rotation = rand(0, 3.14);
  }
  state.recoilPitch *= Math.exp(-dt * 13);
  state.recoilYaw *= Math.exp(-dt * 13);

}

/* ============================================================
   Characters, Player 3P Rig, Vehicles, Combat
   ============================================================ */
const carHitMeshes = [];
const charTargets = [];
const corpses = [];

const SKIN_TONES = [0xd6a17a, 0x9a6644, 0x6e4732, 0xe3b992, 0x8d5a3b, 0xc98d6b, 0x523424, 0xefd0b3];
/* Hostile military call signs, used by campaign infiltrators and Battlefield. */
const HOSTILE_MILITARY_TAGS = ['KPASOF-1', 'KPASOF-2', 'KPASOF-3', 'KPASOF-4', 'KPASOF-5', 'KPASOF-6', 'KPASOF-7', 'KPASOF-8'];
const PLAYER_TAGS = ['OUTLAW', 'RUNNER', 'VIBE', 'NOVA', 'GHOST', 'REAPER', 'BLAZE', 'ECHO', 'RAVEN', 'VIPER', 'ONYX', 'PULSE', 'STORM', 'FURY', 'ZERO', 'APEX', 'NITRO', 'ROGUE', 'PHANTOM', 'SHADOW', 'TITAN', 'WRAITH', 'CIPHER', 'BOLT', 'FLUX'];
const SHIRT_COLORS = [
  0xc8102e, 0x1d5bbf, 0x596a7c, 0x6c3b3b, 0x3e5e50, 0xd99b26,
  0x4b3e66, 0x8b5b35, 0x3a3a44, 0x77525b, 0x246b57, 0xd8cdb8,
  0x2c425e, 0x9e3d22
];
const PANTS_COLORS = [0x25262e, 0x30323b, 0x3a342c, 0x1f2630, 0x2d2a33, 0x45536b, 0x5a4c3c];
const HAIR_COLORS = [0x1c1511, 0x34231a, 0x51382a, 0x0f0d0c, 0x7a5130, 0xb88b4a, 0x6b6c72, 0x8c2d23];

/* Shared low-poly detail materials for NPCs (performance-optimized) */
const NPC_EYE_WHITE_MAT = new THREE.MeshBasicMaterial({ color: 0xf5f2eb });
const NPC_PUPIL_MAT = new THREE.MeshBasicMaterial({ color: 0x111116 });
const NPC_SHADES_MAT = new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.2, metalness: 0.85 });
const NPC_GOLD_MAT = new THREE.MeshStandardMaterial({ color: 0xe6ad38, roughness: 0.35, metalness: 0.7 });
const NPC_WHITE_MAT = new THREE.MeshStandardMaterial({ color: 0xf0ece1, roughness: 0.85 });
const NPC_HIVIS_MAT = new THREE.MeshStandardMaterial({ color: 0xc8f032, roughness: 0.65, emissive: 0x303d05, emissiveIntensity: 0.35 });
const NPC_LEATHER_MAT = new THREE.MeshStandardMaterial({ color: 0x4a2f1d, roughness: 0.75 });
const NPC_PHONE_SCREEN_MAT = new THREE.MeshBasicMaterial({ color: 0x70e8ff, toneMapped: false });
const NPC_BAG_MAT = new THREE.MeshStandardMaterial({ color: 0xd98a2b, roughness: 0.8 });

function rebuildPlayerRig() {
  if (playerRig && playerRig.group) {
    scene.remove(playerRig.group);
    KC.disposeCharacterRig(playerRig);
  }
  playerRig = KC.buildCustomPersonMesh(KC.charConfig, { showNametag: false, military: G.gameMode === 'bf', defaultAttachments: player.attachments });
  registerVisionCharacter(playerRig.group);
  /* Draw the player's own weapon over the body so it stays readable in the third-person camera */
  playerRig.weaponAnchor.traverse(o => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    o.material.depthTest = false;
    o.renderOrder = 20;
    if (o.material.emissive) o.material.emissive.set(0x4a525e);
  });
  playerRig.group.visible = false;
  scene.add(playerRig.group);
  syncCockpitDriverColors();
}

function makePerson(opts = {}) {
  const type = opts.type || 'ped';
  const role = opts.role || (type === 'ped' ? KC.pick(['citizen', 'office', 'fan', 'bbq', 'worker', 'hipster', 'shopper']) : type);
  const isMilitary = !!opts.military || type === 'ally';
  /* Roleplay city NPCs are built on the articulated Battlefield character rig,
     dressed casually (hoodies, bombers, suits, jerseys, street tees). Soldiers
     keep the cheaper military proxy. Bail out before allocating the proxy parts. */
  if (!isMilitary && KC.buildCivilianMesh) {
    return KC.buildCivilianMesh({ ...opts, type, role });
  }
  /* Soldiers now use the same articulated rig as the player and multiplayer
     peers; the legacy proxy below is only a fallback if that builder is absent. */
  if (isMilitary && KC.buildMilitaryMesh) {
    return KC.buildMilitaryMesh({ ...opts, type, role, militia: opts.militia === true });
  }
  const group = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: opts.skin ?? KC.pick(SKIN_TONES), roughness: 0.9, flatShading: true });
  const isFriendly = type === 'ally' || opts.team === 'player' || opts.team === PLAYER_TEAM;
  const isBlueFaction = opts.team === 'player' || opts.team === 'blue' || (type === 'ally' && PLAYER_TEAM === 'blue');

  let shirtColor = opts.shirt;
  if (shirtColor == null) {
    if (type === 'cop') shirtColor = 0x243f66;
    else if (isMilitary) shirtColor = isFriendly ? 0x3b4d34 : 0x3c3735;
    else if (type === 'thug') shirtColor = 0x2a1f26;
    else if (role === 'fan') shirtColor = Math.random() < 0.6 ? 0xc8102e : 0x1d5bbf;
    else if (role === 'office') shirtColor = KC.pick([0x253244, 0x353942, 0xd8d4ca, 0x4a5b70]);
    else if (role === 'bbq') shirtColor = KC.pick([0x7a2620, 0x2a2729, 0x5c3828]);
    else if (role === 'worker') shirtColor = 0x2a394a;
    else shirtColor = KC.pick(SHIRT_COLORS);
  }
  const pantsColor = type === 'cop' ? 0x162030 : isMilitary ? (isFriendly ? 0x2f3b28 : 0x2c2928) : type === 'thug' ? 0x1b171c : (opts.pants ?? KC.pick(PANTS_COLORS));
  const hairColor = opts.hair ?? KC.pick(HAIR_COLORS);

  /* Procedural PS1 Camo Uniform Textures for Military Soldiers */
  let camoMap = null;
  if (isMilitary && KC.makeCamoTexture) {
    if (!KC._blueCamoTex) KC._blueCamoTex = KC.makeCamoTexture(['#3b4b32', '#263320', '#545c3c', '#1e241b']);
    if (!KC._redCamoTex) KC._redCamoTex = KC.makeCamoTexture(['#3c3836', '#262324', '#4f4844', '#1a181a']);
    camoMap = isBlueFaction ? KC._blueCamoTex : KC._redCamoTex;
  }

  const mb = KC.sharedMicroBump || null;
  const shirt = new THREE.MeshStandardMaterial({ color: camoMap ? 0xffffff : shirtColor, map: camoMap, roughness: 0.88, bumpMap: camoMap ? null : mb, bumpScale: 0.014, flatShading: true });
  const pants = new THREE.MeshStandardMaterial({ color: camoMap ? 0xd8d8d8 : pantsColor, map: camoMap, roughness: 0.92, bumpMap: camoMap ? null : mb, bumpScale: 0.016, flatShading: true });
  const shoe = new THREE.MeshStandardMaterial({ color: 0x131318, roughness: 0.78, flatShading: true });
  const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.92, flatShading: true });
  const accentColor = isMilitary ? (isBlueFaction ? 0x4a90d9 : 0xd94a4a) : type === 'thug' ? (opts.accent ?? 0xb5232b) : type === 'cop' ? 0xc9a53c : (role === 'fan' ? 0xffb81c : KC.pick([0xd99b26, 0xe0dfd5, 0xc8102e, 0x57e6c2]));
  const accent = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.55, metalness: type === 'cop' ? 0.5 : 0.12, flatShading: true });
  const mats = [skin, shirt, pants, shoe, accent, hairMat];

  /* Unified Skeletal Upper Body Group (Torso + Armor + Head/Helmet + Arms + Chest/Shoulder Weapon Anchor) */
  const upperBody = new THREE.Group();
  upperBody.position.y = 0.80;
  group.add(upperBody);

  /* Sculpted Anatomical PS1 Tapered Chest + Waist (relative to upperBody at y = 0.80) */
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.21, 0.54, 6), shirt);
  torso.scale.set(1.08, 1.0, 0.66);
  torso.position.y = 0.39;
  torso.castShadow = true;
  upperBody.add(torso);
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.20, 0.18, 6), shirt);
  waist.scale.set(1.05, 1.0, 0.68);
  waist.position.y = 0.06;
  upperBody.add(waist);

  /* Neck joint (tactical balaclava gaiter for military soldiers!) */
  const neckMat = isMilitary ? shoe : skin;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.098, 0.12, 6), neckMat);
  neck.position.y = 0.70;
  upperBody.add(neck);

  const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.23, 0.20, 6), pants);
  hips.scale.set(1.06, 1.0, 0.72);
  hips.position.y = 0.73;
  hips.castShadow = true;
  group.add(hips);

  /* Belt & tactical buckle detail */
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.06, 6), shoe);
  belt.scale.set(1.08, 1.0, 0.72);
  belt.position.y = 0.81;
  group.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.055, 0.025), NPC_GOLD_MAT);
  buckle.position.set(0, 0.81, -0.158);
  group.add(buckle);

  /* Articulated Head Pivot (relative to upperBody at y = 0.76 -> world y = 1.56) */
  const headPivot = new THREE.Group();
  headPivot.position.y = 0.76;
  upperBody.add(headPivot);

  /* Chiseled PS1 Faceted Head + Jawline */
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.135, 0.21, 7), skin);
  head.scale.set(0.95, 1.0, 1.06);
  head.position.y = 0.16;
  head.castShadow = true;
  headPivot.add(head);
  const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.138, 0.096, 0.11, 7), isMilitary ? shoe : skin);
  jaw.scale.set(0.95, 1.0, 1.05);
  jaw.position.set(0, 0.025, -0.01);
  headPivot.add(jaw);

  /* Facial Details (soldiers wear wrap-around tactical ballistic visor + balaclava instead of bare bright eyes!) */
  if (!isMilitary) {
    for (const side of [-1, 1]) {
      const eyeW = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.034, 0.014), NPC_EYE_WHITE_MAT);
      eyeW.position.set(side * 0.058, 0.16, -0.148);
      headPivot.add(eyeW);
      const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.028, 0.018), NPC_PUPIL_MAT);
      pupil.position.set(side * 0.057, 0.16, -0.151);
      headPivot.add(pupil);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.018, 0.018), hairMat);
      brow.position.set(side * 0.06, 0.195, -0.150);
      brow.rotation.z = side * (type === 'thug' ? -0.16 : 0.04);
      headPivot.add(brow);
    }
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.062, 4), skin);
    nose.rotation.x = -Math.PI * 0.42;
    nose.position.set(0, 0.115, -0.166);
    headPivot.add(nose);

    const mouthMat = new THREE.MeshBasicMaterial({ color: type === 'ped' && Math.random() < 0.35 ? 0xd8a88e : 0x3b1f1a });
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.018, 0.014), mouthMat);
    mouth.position.set(0, 0.048, -0.142);
    headPivot.add(mouth);
  }

  /* Optional Facial Hair */
  if (type !== 'cop' && !isMilitary && Math.random() < 0.30) {
    const beard = new THREE.Mesh(new THREE.CylinderGeometry(0.138, 0.095, 0.09, 7), hairMat);
    beard.position.set(0, 0.015, -0.02);
    headPivot.add(beard);
  }

  /* Optional Glasses */
  const hasGlasses = opts.glasses ?? (isMilitary ? false : type === 'cop' ? Math.random() < 0.55 : Math.random() < 0.28);
  if (hasGlasses) {
    const shadeBridge = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.02, 0.03), NPC_SHADES_MAT);
    shadeBridge.position.set(0, 0.17, -0.154);
    headPivot.add(shadeBridge);
    for (const sx of [-0.068, 0.068]) {
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.056, 0.022), NPC_SHADES_MAT);
      lens.position.set(sx, 0.158, -0.157);
      headPivot.add(lens);
    }
  }

  /* Role-Specific Headgear, Ballistic Armor & Clothing Layers */
  const armorMat = isMilitary ? new THREE.MeshStandardMaterial({ color: isFriendly ? 0x2f3b2a : 0x262528, roughness: 0.80, metalness: 0.18, flatShading: true }) : shoe;
  if (isMilitary) {
    const helmMat = new THREE.MeshStandardMaterial({ color: isFriendly ? 0x2b3827 : 0x232226, roughness: 0.72, metalness: 0.18, flatShading: true });
    const visorMat = new THREE.MeshStandardMaterial({ color: 0x0f1720, roughness: 0.18, metalness: 0.85, flatShading: true });
    const iffMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.55, emissive: accentColor, emissiveIntensity: 0.25, flatShading: true });
    /* Sculpted Rounded FAST / MICH Ballistic Helmet Dome */
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.192, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.60), helmMat);
    helmet.scale.set(1.0, 0.96, 1.12);
    helmet.position.set(0, 0.195, 0.01);
    helmet.castShadow = true;
    headPivot.add(helmet);
    /* Tactical Headset Earcups + ARC Rails */
    for (const sx of [-0.175, 0.175]) {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.105, 0.09), shoe);
      ear.position.set(sx, 0.145, 0.01);
      headPivot.add(ear);
    }
    /* Front NVG Shroud + Dual-Tube Night Vision Goggles */
    const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.065, 0.045), shoe);
    shroud.position.set(0, 0.26, -0.19);
    headPivot.add(shroud);
    for (const nx of [-0.044, 0.044]) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.09, 6), shoe);
      tube.rotation.x = Math.PI / 2 - 0.35;
      tube.position.set(nx, 0.29, -0.225);
      headPivot.add(tube);
    }
    /* Wrap-Around Dark Ballistic Goggles */
    const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.275, 0.072, 0.052), visorMat);
    goggles.position.set(0, 0.165, -0.158);
    headPivot.add(goggles);
    /* Subtle Matte Team IFF Helmet Patch (back & sides) */
    const iffPatch = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.045, 0.025), iffMat);
    iffPatch.position.set(0, 0.21, 0.205);
    headPivot.add(iffPatch);

    /* Heavy Modular SAPI Plate Carrier Armor + Gorget Collar + 3 Mag Pouches */
    const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.315, 0.255, 0.46, 6), armorMat);
    vest.scale.set(1.08, 1.0, 0.78);
    vest.position.set(0, 0.39, 0);
    vest.castShadow = true;
    upperBody.add(vest);
    const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.33, 0.06), armorMat);
    frontPlate.position.set(0, 0.42, -0.19);
    const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.35, 0.07), armorMat);
    backPlate.position.set(0, 0.42, 0.19);
    const gorget = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.22, 0.095, 6), armorMat);
    gorget.scale.set(1.08, 1.0, 0.78);
    gorget.position.set(0, 0.64, 0);
    upperBody.add(frontPlate, backPlate, gorget);
    for (const px of [-0.11, 0, 0.11]) {
      const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.065), shoe);
      pouch.position.set(px, 0.25, -0.22);
      upperBody.add(pouch);
    }
    /* Tactical Assault Pack + Comms Whip Antenna */
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.13), armorMat);
    pack.position.set(0, 0.40, 0.25);
    upperBody.add(pack);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.013, 0.56, 4), shoe);
    ant.position.set(0.10, 0.76, 0.24);
    upperBody.add(ant);
    /* Hip Holster */
    const holster = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.14, 0.10), shoe);
    holster.position.set(0.23, 0.01, -0.02);
    upperBody.add(holster);
  } else if (type === 'cop') {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.175, 0.10, 7), new THREE.MeshStandardMaterial({ color: 0x142238, roughness: 0.8, flatShading: true }));
    cap.position.set(0, 0.30, 0.01);
    headPivot.add(cap);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.025, 0.14), new THREE.MeshStandardMaterial({ color: 0x0d1624, roughness: 0.8, flatShading: true }));
    brim.position.set(0, 0.26, -0.18);
    headPivot.add(brim);
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.065, 0.02), accent);
    badge.position.set(-0.14, 0.49, -0.185);
    upperBody.add(badge);
    const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.295, 0.24, 0.46, 6), new THREE.MeshStandardMaterial({ color: 0x172234, roughness: 0.85, flatShading: true }));
    vest.scale.set(1.08, 1.0, 0.74);
    vest.position.y = 0.39;
    upperBody.add(vest);
  } else if (type === 'thug') {
    const bandana = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.125, 0.12, 7), accent);
    bandana.position.set(0, 0.05, -0.005);
    headPivot.add(bandana);
    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.15, 7), new THREE.MeshStandardMaterial({ color: 0x18141b, roughness: 1, flatShading: true }));
    hood.position.set(0, 0.28, 0.02);
    headPivot.add(hood);
    const chestStripe = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.27, 0.12, 6), accent);
    chestStripe.scale.set(1.08, 1.0, 0.70);
    chestStripe.position.set(0, 0.45, 0);
    upperBody.add(chestStripe);
  } else {
    /* Civilian Headgear & Hair Styles */
    const headStyle = opts.headStyle || (
      role === 'worker' ? 'hardhat' :
      role === 'musician' ? 'fedora' :
      role === 'fan' ? 'cap' :
      role === 'bbq' ? KC.pick(['cap', 'fade', 'afro']) :
      KC.pick(['fade', 'cap', 'beanie', 'fedora', 'cowboy', 'afro', 'ponytail', 'parted'])
    );

    if (headStyle === 'hardhat') {
      const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.13, 7), NPC_GOLD_MAT);
      dome.position.set(0, 0.30, 0);
      headPivot.add(dome);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 7), NPC_GOLD_MAT);
      brim.position.set(0, 0.25, -0.02);
      headPivot.add(brim);
    } else if (headStyle === 'cap') {
      const capMat = new THREE.MeshStandardMaterial({ color: role === 'fan' ? 0xc8102e : KC.pick([0xc8102e, 0x1d5bbf, 0x1c212b, 0xd99b26]), roughness: 0.75, flatShading: true });
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.175, 0.11, 7), capMat);
      crown.position.set(0, 0.29, 0.01);
      headPivot.add(crown);
      const bill = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.025, 0.14), capMat);
      bill.position.set(0, 0.25, -0.18);
      headPivot.add(bill);
    } else if (headStyle === 'fedora' || headStyle === 'cowboy') {
      const hatMat = new THREE.MeshStandardMaterial({ color: headStyle === 'cowboy' ? 0x6e492d : 0x232026, roughness: 0.8, flatShading: true });
      const brimR = headStyle === 'cowboy' ? 0.29 : 0.25;
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(brimR, brimR, 0.025, 8), hatMat);
      brim.position.set(0, 0.25, 0);
      headPivot.add(brim);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.14, 7), hatMat);
      crown.position.set(0, 0.33, 0);
      headPivot.add(crown);
    } else if (headStyle === 'beanie') {
      const beanieMat = new THREE.MeshStandardMaterial({ color: KC.pick([0x9e2a2b, 0x2b4c7e, 0x2e4a3b, 0xd98a2b]), roughness: 0.95, flatShading: true });
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.17, 7), beanieMat);
      top.position.set(0, 0.31, 0.01);
      headPivot.add(top);
    } else if (headStyle === 'afro') {
      const afro = new THREE.Mesh(new THREE.DodecahedronGeometry(0.23, 0), hairMat);
      afro.position.set(0, 0.30, 0.02);
      headPivot.add(afro);
    } else if (headStyle === 'ponytail') {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.10, 7), hairMat);
      top.position.set(0, 0.29, 0.01);
      headPivot.add(top);
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.03, 0.26, 5), hairMat);
      tail.position.set(0, 0.14, 0.20);
      tail.rotation.x = 0.28;
      headPivot.add(tail);
    } else {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.10, 7), hairMat);
      top.position.set(0, 0.29, 0.01);
      headPivot.add(top);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.08), hairMat);
      back.position.set(0, 0.18, 0.13);
      headPivot.add(back);
    }

    /* Civilian Torso Clothing Layers */
    if (role === 'office') {
      const dressShirt = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.32, 0.03), NPC_WHITE_MAT);
      dressShirt.position.set(0, 0.48, -0.17);
      upperBody.add(dressShirt);
      const tie = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.035), accent);
      tie.position.set(0, 0.45, -0.175);
      upperBody.add(tie);
    } else if (role === 'bbq') {
      const apron = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.54, 0.03), NPC_WHITE_MAT);
      apron.position.set(0, 0.24, -0.172);
      upperBody.add(apron);
    } else if (role === 'worker') {
      const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.295, 0.23, 0.48, 6), NPC_HIVIS_MAT);
      vest.scale.set(1.08, 1.0, 0.70);
      vest.position.set(0, 0.38, 0);
      upperBody.add(vest);
    } else if (role === 'fan') {
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.27, 0.12, 6), NPC_WHITE_MAT);
      stripe.scale.set(1.08, 1.0, 0.68);
      stripe.position.set(0, 0.40, 0);
      upperBody.add(stripe);
    }

    if (Math.random() < 0.25) {
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.16), NPC_LEATHER_MAT);
      pack.position.set(0, 0.38, 0.22);
      pack.castShadow = true;
      upperBody.add(pack);
    }
  }

  /* Sculpted Tapered PS1 Articulated Limbs */
  function limb(x, y, colorMat, length, radius, isArm, parentNode) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    if (isArm) {
      const deltoid = new THREE.Mesh(new THREE.DodecahedronGeometry(radius * 1.15, 0), colorMat);
      pivot.add(deltoid);
      if (isMilitary) {
        /* Armored Deltoid Shoulder Pauldron + Subtle Team IFF Patch */
        const pauldron = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.15, 0.16), armorMat);
        pauldron.position.set(x > 0 ? 0.025 : -0.025, -0.04, 0);
        pivot.add(pauldron);
        const patch = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.055, 0.075), accent);
        patch.position.set(x > 0 ? 0.098 : -0.098, -0.04, 0);
        pivot.add(patch);
      }
    }
    const upperLen = length * 0.52;
    const lowerLen = length * 0.52;
    const upperMesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.82, upperLen, 6), colorMat);
    upperMesh.position.y = -upperLen / 2;
    upperMesh.castShadow = true;
    pivot.add(upperMesh);

    const joint = new THREE.Group();
    joint.position.set(0, -upperLen + 0.02, 0);
    if (!isArm && isMilitary) {
      const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.095, 0.065), shoe);
      kneePad.position.set(0, -0.02, -0.08);
      joint.add(kneePad);
    }
    const lowerMesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.80, radius * 0.64, lowerLen, 6), colorMat);
    lowerMesh.position.y = -lowerLen / 2;
    lowerMesh.castShadow = true;
    joint.add(lowerMesh);

    if (isArm) {
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.11, 0.082), isMilitary ? shoe : skin);
      hand.position.y = -lowerLen + 0.02;
      joint.add(hand);
    } else {
      const shoeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.11, 0.25), shoe);
      shoeMesh.position.set(0, -lowerLen + 0.03, -0.04);
      joint.add(shoeMesh);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.152, 0.03, 0.265), isMilitary ? shoe : NPC_WHITE_MAT);
      sole.position.set(0, -lowerLen - 0.01, -0.04);
      joint.add(sole);
    }
    pivot.add(joint);
    parentNode.add(pivot);
    return { pivot, joint };
  }

  const leftArmObj = limb(-0.34, 0.61, shirt, 0.62, 0.076, true, upperBody);
  const rightArmObj = limb(0.34, 0.61, shirt, 0.62, 0.076, true, upperBody);
  const leftLegObj = limb(-0.145, 0.74, pants, 0.68, 0.102, false, group);
  const rightLegObj = limb(0.145, 0.74, pants, 0.68, 0.102, false, group);

  /* Chest/Shoulder-Anchored Tactical Weapon Mount (so rifles sit naturally in Low-Ready, Sprint & Shouldered Aim!) */
  let weaponAnchor = null;
  let heldProp = opts.prop || null;
  if (isMilitary) {
    weaponAnchor = new THREE.Group();
    weaponAnchor.position.set(0.09, 0.34, -0.28);
    upperBody.add(weaponAnchor);
    /* Detailed Low-Poly Tactical M4A1 / Assault Rifle pointing cleanly along -Z */
    const gunMat = new THREE.MeshStandardMaterial({ color: 0x1a1d23, roughness: 0.45, metalness: 0.72, flatShading: true });
    const steelGun = new THREE.MeshStandardMaterial({ color: 0x454c56, roughness: 0.38, metalness: 0.78, flatShading: true });
    const rec = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.092, 0.38), gunMat);
    rec.position.set(0, 0.01, -0.10);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.068, 0.26), gunMat);
    rail.position.set(0, 0.015, -0.38);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.017, 0.24, 5), steelGun);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(0, 0.02, -0.60);
    const optic = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.046, 0.11), gunMat);
    optic.position.set(0, 0.078, -0.09);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.16, 0.065), steelGun);
    mag.position.set(0, -0.095, -0.17);
    mag.rotation.x = 0.22;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 0.055), gunMat);
    grip.position.set(0, -0.072, 0.01);
    grip.rotation.x = 0.24;
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.095, 0.24), gunMat);
    stock.position.set(0, -0.005, 0.19);
    weaponAnchor.add(rec, rail, bar, optic, mag, grip, stock);
    heldProp = 'rifle';
  } else if (type === 'cop' || type === 'thug') {
    weaponAnchor = new THREE.Group();
    weaponAnchor.position.set(0.14, 0.34, -0.32);
    upperBody.add(weaponAnchor);
    const pSlide = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.065, 0.24), shoe);
    pSlide.position.set(0, 0.025, -0.10);
    const pGrip = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.12, 0.068), shoe);
    pGrip.position.set(0, -0.04, -0.02);
    pGrip.rotation.x = 0.22;
    weaponAnchor.add(pSlide, pGrip);
    heldProp = 'gun';
  } else if (!heldProp) {
    if (role === 'musician') heldProp = Math.random() < 0.5 ? 'sax' : 'guitar';
    else if (role === 'office') heldProp = Math.random() < 0.55 ? 'briefcase' : 'coffee';
    else if (role === 'shopper') heldProp = 'bag';
    else if (Math.random() < 0.52) heldProp = KC.pick(['coffee', 'phone', 'bag', 'briefcase']);
  }

  /* Attach Low-Poly Hand Props to Civilian Forearms */
  if (heldProp === 'coffee') {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.036, 0.12, 7), NPC_WHITE_MAT);
    cup.position.set(0, -0.34, -0.08);
    cup.rotation.x = -Math.PI / 2;
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.041, 0.05, 7), NPC_LEATHER_MAT);
    cup.add(sleeve);
    rightArmObj.joint.add(cup);
  } else if (heldProp === 'phone') {
    const phone = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.015, 0.11), NPC_PHONE_SCREEN_MAT);
    phone.position.set(0, -0.34, -0.07);
    rightArmObj.joint.add(phone);
  } else if (heldProp === 'briefcase') {
    const bcase = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.38), NPC_LEATHER_MAT);
    bcase.position.set(0.06, -0.44, 0);
    rightArmObj.joint.add(bcase);
  } else if (heldProp === 'bag') {
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.32, 0.26), NPC_BAG_MAT);
    bag.position.set(0.06, -0.45, 0);
    rightArmObj.joint.add(bag);
  } else if (heldProp === 'sax') {
    const horn = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.045, 0.42, 7), NPC_GOLD_MAT);
    tube.rotation.x = 0.45;
    horn.add(tube);
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.035, 0.16, 8), NPC_GOLD_MAT);
    bell.position.set(0, -0.14, -0.12);
    bell.rotation.x = -0.7;
    horn.add(bell);
    horn.position.set(-0.12, -0.28, -0.16);
    rightArmObj.joint.add(horn);
  } else if (heldProp === 'guitar') {
    const guitar = new THREE.Group();
    const bodyG = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.09), NPC_LEATHER_MAT);
    guitar.add(bodyG);
    const neckG = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.04), shoe);
    neckG.position.set(-0.22, 0.24, 0);
    neckG.rotation.z = 0.65;
    guitar.add(neckG);
    guitar.position.set(0, 1.05, -0.22);
    group.add(guitar);
  }

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.46, 10),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  group.add(shadow);

  const proxyMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  const bodyProxy = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6), proxyMat);
  bodyProxy.position.y = 1.05;
  bodyProxy.userData.part = 'torso';
  group.add(bodyProxy);
  const headProxy = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), proxyMat);
  headProxy.position.y = 1.72;
  headProxy.userData.part = 'head';
  group.add(headProxy);
  /* Limb proxies for extremity hits */
  const limbProxies = [];
  const limbProxy = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 4), proxyMat);
  for (const [lx, ly, lz] of [[-0.32, 1.05, 0], [0.32, 1.05, 0], [-0.14, 0.45, 0], [0.14, 0.45, 0]]) {
    const lp = limbProxy.clone();
    lp.position.set(lx, ly, lz);
    lp.userData.part = 'limb';
    group.add(lp);
    limbProxies.push(lp);
  }

  /* Pedestrians are built from ~50 primitives. Every limb pivots as a group, so
     the detail inside each joint can be merged by material without losing the
     animation. This keeps the crowd cheap on the large real map. */
  for (const joint of [upperBody, headPivot, hips]) {
    if (joint) mergeModelByMaterial(joint);
  }

  registerVisionCharacter(group);
  return {
    group, mats, upperBody, torso, hips, head: headPivot, weaponAnchor, role, heldProp,
    leftArm: leftArmObj.pivot, leftForearm: leftArmObj.joint,
    rightArm: rightArmObj.pivot, rightForearm: rightArmObj.joint,
    leftLeg: leftLegObj.pivot, leftKnee: leftLegObj.joint,
    rightLeg: rightLegObj.pivot, rightKnee: rightLegObj.joint,
    hitMeshes: [bodyProxy, headProxy].concat(limbProxies), shadow
  };
}

function addCharacterTargets(actor) {
  for (const m of actor.model.hitMeshes) {
    m.userData.actor = actor;
    charTargets.push(m);
  }
}

function removeCharacterTargets(actor) {
  for (const m of actor.model.hitMeshes) {
    const i = charTargets.indexOf(m);
    if (i >= 0) charTargets.splice(i, 1);
  }
}

/* ============================================================
   Cars & OBB Vehicle Physics
   ============================================================ */
const WHEEL_GEO = new THREE.CylinderGeometry(0.34, 0.34, 0.28, 10);
const HUB_GEO = new THREE.CylinderGeometry(0.16, 0.16, 0.3, 8);
const WHEEL_MAT = new THREE.MeshStandardMaterial({ color: 0x0d0d10, roughness: 0.9 });
const HUB_MAT = new THREE.MeshStandardMaterial({ color: 0x5c5d63, roughness: 0.4, metalness: 0.8 });
const GLASS_CAR_MAT = new THREE.MeshStandardMaterial({ color: 0x0b1118, roughness: 0.15, metalness: 0.8, emissive: 0x091018, emissiveIntensity: 0.3 });
const HEADLIGHT_MAT = new THREE.MeshBasicMaterial({ color: 0xfff0c8, toneMapped: false });
const TAILLIGHT_MAT = new THREE.MeshBasicMaterial({ color: 0xff2b1f, toneMapped: false });
const POLICE_RED = new THREE.MeshBasicMaterial({ color: 0xff1f1f, toneMapped: false });
const POLICE_BLUE = new THREE.MeshBasicMaterial({ color: 0x2b7bff, toneMapped: false });

/* Merge a model's static child meshes into one mesh per material. Vehicles and
   pedestrians are built from dozens of primitives; collapsing them takes the
   scene from ~13k draw calls to a few thousand and is the single biggest win on
   the much larger real Downtown KC map. */
function mergeModelByMaterial(group, opts = {}) {
  const keep = opts.keep || new Set();
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  const toRemove = [];
  group.traverse((node) => {
    if (!node.isMesh || keep.has(node)) return;
    if (node.userData && node.userData.noMerge) return;
    if (Array.isArray(node.material)) return;
    const geo = node.geometry;
    if (!geo || !geo.attributes || !geo.attributes.position) return;
    const local = new THREE.Matrix4().multiplyMatrices(inv, node.matrixWorld);
    const clone = geo.clone().applyMatrix4(local);
    if (!clone.attributes.normal) clone.computeVertexNormals();
    const key = node.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { material: node.material, geos: [] });
    buckets.get(key).geos.push(clone);
    toRemove.push(node);
  });
  for (const node of toRemove) node.parent && node.parent.remove(node);
  for (const { material, geos } of buckets.values()) {
    const merged = KC.mergeFlatGeometries(geos);
    geos.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function buildCar(color, opts = {}) {
  const group = new THREE.Group();
  const style = opts.police ? 'police' : (opts.style || KC.pick(['sedan', 'sedan', 'suv', 'pickup', 'van']));
  const isHumvee = style === 'humvee';
  const mb = KC.sharedMicroBump || null;
  const paint = new THREE.MeshStandardMaterial({
    color: isHumvee ? color : color,
    roughness: isHumvee ? 0.84 : 0.35,
    metalness: isHumvee ? 0.25 : 0.52,
    bumpMap: mb, bumpScale: 0.012, flatShading: true
  });
  const black = new THREE.MeshStandardMaterial({ color: 0x151519, roughness: 0.72, metalness: 0.25, flatShading: true });
  const chrome = new THREE.MeshStandardMaterial({ color: 0x8b95a5, roughness: 0.3, metalness: 0.8, flatShading: true });
  const bodyW = isHumvee ? 2.12 : 1.9;
  const body = new THREE.Mesh(new THREE.BoxGeometry(bodyW, isHumvee ? 0.62 : 0.56, 4.28), paint);
  body.position.y = isHumvee ? 0.72 : 0.63;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);
  /* Sculpted Hood + Sloped Front Nose */
  const hood = new THREE.Mesh(new THREE.BoxGeometry(bodyW - 0.12, 0.16, 1.32), paint);
  hood.position.set(0, isHumvee ? 1.08 : 0.94, -1.35);
  hood.rotation.x = isHumvee ? 0.03 : 0.06;
  hood.castShadow = true;
  group.add(hood);
  /* Recessed Front Radiator Grille */
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.28, 0.08), black);
  grille.position.set(0, isHumvee ? 0.84 : 0.68, -2.14);
  group.add(grille);
  for (let gx = -0.38; gx <= 0.38; gx += 0.19) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.24, 0.1), chrome);
    slat.position.set(gx, isHumvee ? 0.84 : 0.68, -2.15);
    group.add(slat);
  }
  const trunk = new THREE.Mesh(new THREE.BoxGeometry(bodyW - 0.12, 0.14, 0.9), paint);
  trunk.position.set(0, isHumvee ? 1.04 : 0.94, 1.55);
  group.add(trunk);
  const cabinH = isHumvee ? 0.68 : style === 'suv' ? 0.64 : (style === 'van' || style === 'armored' ? 0.92 : 0.54);
  const cabinL = isHumvee ? 2.35 : style === 'suv' ? 2.65 : (style === 'pickup' ? 1.35 : (style === 'van' || style === 'armored' ? 2.75 : 1.95));
  const cabinZ = isHumvee ? 0.22 : (style === 'suv' || style === 'van' || style === 'armored') ? 0.45 : (style === 'pickup' ? -0.15 : 0.1);
  const cabinMat = (style === 'van' || style === 'armored')
    ? new THREE.MeshStandardMaterial({ color: style === 'armored' ? 0x16243a : 0xeae4d7, roughness: 0.45, flatShading: true })
    : GLASS_CAR_MAT;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(isHumvee ? 1.92 : 1.66, cabinH, cabinL), cabinMat);
  cabin.position.set(0, (isHumvee ? 1.02 : 0.9) + cabinH / 2, cabinZ);
  cabin.castShadow = true;
  group.add(cabin);
  /* Slanted Front Windshield Frame */
  const ws = new THREE.Mesh(new THREE.BoxGeometry(isHumvee ? 1.88 : 1.62, cabinH * 0.95, 0.08), GLASS_CAR_MAT);
  ws.position.set(0, (isHumvee ? 1.02 : 0.9) + cabinH * 0.48, cabinZ - cabinL / 2 - 0.08);
  ws.rotation.x = isHumvee ? -0.22 : -0.36;
  group.add(ws);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(isHumvee ? 1.94 : 1.54, 0.10, cabinL * 0.92), style === 'armored' ? new THREE.MeshStandardMaterial({ color: 0xe6ad38, roughness: 0.4, flatShading: true }) : paint);
  roof.position.set(0, (isHumvee ? 1.04 : 0.92) + cabinH, cabinZ);
  roof.castShadow = true;
  group.add(roof);
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x17171b, roughness: 0.7, flatShading: true });
  for (const z of [-0.86, 0.9]) {
    for (const x of [-0.78, 0.78]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.52, 0.07), pillarMat);
      p.position.set(x, 1.18, z);
      group.add(p);
    }
  }
  /* Side Mirrors + Exhaust Pipe + Wheel Arches */
  for (const sx of [-1, 1]) {
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.12), black);
    mir.position.set(sx * (bodyW / 2 + 0.06), isHumvee ? 1.24 : 1.06, -0.68);
    group.add(mir);
    for (const wz of [-1.35, 1.35]) {
      const fender = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.88), black);
      fender.position.set(sx * (bodyW / 2 - 0.02), isHumvee ? 0.94 : 0.82, wz);
      group.add(fender);
    }
  }
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.32, 6), chrome);
  exhaust.rotation.x = Math.PI / 2;
  exhaust.position.set(0.56, 0.36, 2.18);
  group.add(exhaust);

  /* Military Humvee Exclusive Hardware: Heavy Bullbar, Slant-Back, Rotating Roof Gun Ring & Spare Tire */
  let turret = null;
  if (isHumvee) {
    const bull = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.44, 0.12), black);
    bull.position.set(0, 0.82, -2.26);
    group.add(bull);
    const slant = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.12, 1.05), paint);
    slant.position.set(0, 1.38, 1.65);
    slant.rotation.x = 0.52;
    group.add(slant);
    const turretRing = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.50, 0.16, 8), black);
    turretRing.position.set(0, 1.80, 0.25);
    group.add(turretRing);
    turret = new THREE.Group();
    turret.position.set(0, 1.92, 0.25);
    const gunShield = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.44, 0.08), paint);
    gunShield.position.set(0, 0.16, -0.34);
    turret.add(gunShield);
    const mgBody = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.65), black);
    mgBody.position.set(0, 0.14, -0.18);
    turret.add(mgBody);
    const mgBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.92, 6), black);
    mgBarrel.rotation.x = Math.PI / 2;
    mgBarrel.position.set(0, 0.16, -0.82);
    turret.add(mgBarrel);
    group.add(turret);
    const spare = new THREE.Mesh(WHEEL_GEO, WHEEL_MAT);
    spare.rotation.x = Math.PI / 2;
    spare.position.set(0, 0.98, 2.26);
    group.add(spare);
  }

  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.08, 0.22, 0.18), black);
  bumperF.position.set(0, 0.48, -2.18);
  group.add(bumperF);
  const bumperR = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.08, 0.22, 0.18), black);
  bumperR.position.set(0, 0.48, 2.18);
  group.add(bumperR);

  const wheels = [];
  const wheelScale = isHumvee ? 1.24 : 1.0;
  for (const z of [-1.35, 1.35]) {
    for (const x of [-(bodyW / 2 + 0.02), (bodyW / 2 + 0.02)]) {
      const wg = new THREE.Group();
      wg.position.set(x, isHumvee ? 0.44 : 0.4, z);
      const wheel = new THREE.Mesh(WHEEL_GEO, WHEEL_MAT);
      wheel.rotation.z = Math.PI / 2;
      wheel.scale.setScalar(wheelScale);
      wg.add(wheel);
      const hub = new THREE.Mesh(HUB_GEO, HUB_MAT);
      hub.rotation.z = Math.PI / 2;
      hub.scale.setScalar(wheelScale);
      wg.add(hub);
      group.add(wg);
      wheels.push(wg);
    }
  }

  for (const x of [-0.66, 0.66]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.13, 0.04), HEADLIGHT_MAT);
    hl.position.set(x, isHumvee ? 0.86 : 0.76, -2.16);
    group.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.11, 0.04), TAILLIGHT_MAT);
    tl.position.set(x, isHumvee ? 0.86 : 0.76, 2.16);
    group.add(tl);
  }

  let lightbar = null;
  let policeMats = null;
  if (opts.police) {
    lightbar = new THREE.Group();
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.08, 0.28), black);
    barBase.position.set(0, 1.54, 0.1);
    lightbar.add(barBase);
    const redMat = POLICE_RED.clone();
    const blueMat = POLICE_BLUE.clone();
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.09, 0.2), i % 2 === 0 ? redMat : blueMat);
      m.position.set(-0.37 + i * 0.25, 1.59, 0.1);
      lightbar.add(m);
    }
    group.add(lightbar);
    policeMats = [redMat, blueMat];
    const white = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.5, 1.9), new THREE.MeshStandardMaterial({ color: 0xd8d8d2, roughness: 0.5, flatShading: true }));
    white.position.set(0, 0.65, 0.1);
    group.add(white);
    for (const x of [-0.98, 0.98]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.26, 3.2), new THREE.MeshStandardMaterial({ color: 0x141e36, roughness: 0.5 }));
      stripe.position.set(x, 0.66, 0);
      group.add(stripe);
    }
  }

  group.traverse((o) => { if (o.isMesh) o.castShadow = o.castShadow !== false; });
  return { group, body, cabin, turret, wheels, lightbar, policeMats, paint, style };
}

/* ============================================================
   PS1 Low-Poly Main Battle Tank (M1A2 Abrams) — Heavy Armor
   Independently Rotating 120mm Turret + Roof Commander .50 Cal
   ============================================================ */
function buildTank(color = 0x5c5b46) {
  const group = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color, map: KC.makeCamoTexture(['#5a5944', '#464734', '#6b674d', '#383a2c']), roughness: 0.82, metalness: 0.28, flatShading: true });
  const darkArmor = new THREE.MeshStandardMaterial({ color: 0x262926, roughness: 0.85, metalness: 0.45, flatShading: true });
  const trackMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1d, roughness: 0.95, metalness: 0.25, flatShading: true });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b4044, roughness: 0.55, metalness: 0.65, flatShading: true });

  /* Main Heavy Composite Hull + Sloped Glacis Front */
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.96, 6.2), hullMat);
  body.position.set(0, 0.86, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const glacis = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.52, 1.55), hullMat);
  glacis.position.set(0, 0.88, -3.28);
  glacis.rotation.x = 0.42;
  group.add(glacis);

  const engineDeck = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.16, 1.95), darkArmor);
  engineDeck.position.set(0, 1.38, 1.85);
  group.add(engineDeck);

  /* Armored Track Pods, Skirts & Road Wheels */
  const wheels = [];
  for (const sx of [-1.52, 1.52]) {
    const track = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.82, 6.45), trackMat);
    track.position.set(sx, 0.45, 0);
    group.add(track);
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.58, 6.3), hullMat);
    skirt.position.set(sx + (sx < 0 ? -0.32 : 0.32), 0.78, 0);
    group.add(skirt);
    for (let wz = -2.35; wz <= 2.35; wz += 0.94) {
      const rw = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.52, 8), darkArmor);
      rw.rotation.z = Math.PI / 2;
      rw.position.set(sx, 0.34, wz);
      group.add(rw);
      wheels.push(rw);
    }
  }

  /* Headlights on Front Hull */
  for (const hx of [-1.18, 1.18]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.1), HEADLIGHT_MAT);
    hl.position.set(hx, 1.16, -3.15);
    group.add(hl);
  }

  /* Independently Rotating Sloped Abrams Turret */
  const turret = new THREE.Group();
  turret.position.set(0, 1.36, -0.15);

  const turretCore = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.78, 3.35), hullMat);
  turretCore.position.set(0, 0.42, 0.15);
  turretCore.castShadow = true;
  turret.add(turretCore);

  /* Sloped Composite Front Cheeks + Rear Bustle Rack */
  const cheek = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.66, 1.15), hullMat);
  cheek.position.set(0, 0.36, -1.55);
  cheek.rotation.x = 0.25;
  turret.add(cheek);

  const bustle = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.44, 0.85), darkArmor);
  bustle.position.set(0, 0.46, 2.08);
  turret.add(bustle);

  /* Elevating 120mm M256 Smoothbore Main Cannon + Bore Evacuator */
  const barrelPivot = new THREE.Group();
  barrelPivot.position.set(0, 0.42, -1.75);
  const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.44, 0.55), steelMat);
  barrelPivot.add(mantlet);
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.115, 4.4, 8), hullMat);
  tube.rotation.x = Math.PI / 2;
  tube.position.set(0, 0, -2.2);
  barrelPivot.add(tube);
  const evac = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.68, 8), darkArmor);
  evac.rotation.x = Math.PI / 2;
  evac.position.set(0, 0, -1.55);
  barrelPivot.add(evac);
  turret.add(barrelPivot);

  /* Commander Cupola & Roof-Mounted .50 Cal Gunner Pintle */
  const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.24, 8), darkArmor);
  cupola.position.set(0.55, 0.92, 0.35);
  turret.add(cupola);
  const roofGun = new THREE.Group();
  roofGun.position.set(0.55, 1.14, 0.35);
  const mgB = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.55), darkArmor);
  mgB.position.set(0, 0.04, -0.15);
  const mgBr = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.78, 6), darkArmor);
  mgBr.rotation.x = Math.PI / 2;
  mgBr.position.set(0, 0.06, -0.72);
  roofGun.add(mgB, mgBr);
  turret.add(roofGun);

  /* Whip Antennas */
  for (const ax of [-0.95, 0.95]) {
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 2.2, 4), darkArmor);
    ant.position.set(ax, 1.82, 1.65);
    turret.add(ant);
  }

  group.add(turret);
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group, body, cabin: turret, turret, barrel: barrelPivot, roofGun, wheels, lightbar: null, policeMats: [], paint: hullMat, style: 'tank' };
}

/* ============================================================
   Extended PS1 Military Vehicles: Attack Heli, Fighter Plane, Gunboat
   ============================================================ */
function buildHelicopter(color = 0x2d4234) {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.58, metalness: 0.35, flatShading: true });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x22282d, roughness: 0.65, metalness: 0.45, flatShading: true });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x102232, roughness: 0.15, metalness: 0.85, transparent: true, opacity: 0.78, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0x14161b, roughness: 0.65, metalness: 0.35, flatShading: true });
  /* Tapered Gunship Fuselage */
  const fuselage = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.38, 4.1), bodyMat);
  fuselage.position.y = 1.22;
  group.add(fuselage);
  const engineCowling = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.55, 2.5), accentMat);
  engineCowling.position.set(0, 2.08, 0.35);
  group.add(engineCowling);
  /* Sloped Armored Cockpit Canopy & Chin Gun Turret */
  const nose = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.1, 4), glassMat);
  nose.rotation.x = -Math.PI / 2;
  nose.rotation.z = Math.PI / 4;
  nose.scale.set(1.05, 1.0, 0.78);
  nose.position.set(0, 1.12, -2.85);
  group.add(nose);
  const chinTurret = new THREE.Group();
  chinTurret.position.set(0, 0.56, -2.15);
  const chinMount = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.22, 6), dark);
  chinTurret.add(chinMount);
  const chinBarrel = new THREE.Group();
  chinBarrel.position.set(0, -0.06, -0.1);
  const chinGun = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.35, 6), dark);
  chinGun.rotation.x = Math.PI / 2;
  chinGun.position.set(0, 0, -0.58);
  chinBarrel.add(chinGun);
  chinTurret.add(chinBarrel);
  group.add(chinTurret);
  /* Stub Weapon Wings + Twin Rocket Pods */
  const stubWings = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.18, 0.85), bodyMat);
  stubWings.position.set(0, 1.28, -0.2);
  group.add(stubWings);
  for (const sx of [-1.85, 1.85]) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.25, 7), accentMat);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(sx, 1.02, -0.35);
    group.add(pod);
    const nav = new THREE.Mesh(new THREE.SphereGeometry(0.11, 5, 4), new THREE.MeshBasicMaterial({ color: sx < 0 ? 0xff3b3b : 0x3bff7a, toneMapped: false }));
    nav.position.set(sx * 1.18, 1.3, -0.2);
    group.add(nav);
  }
  /* Tapered Tail Boom, Stabilizers & Vertical Fin */
  const tailBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.48, 3.8, 6), bodyMat);
  tailBoom.rotation.x = Math.PI / 2;
  tailBoom.position.set(0, 1.22, 3.65);
  group.add(tailBoom);
  const tailStab = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.1, 0.52), accentMat);
  tailStab.position.set(0, 1.28, 4.9);
  group.add(tailStab);
  const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.5, 0.85), bodyMat);
  tailFin.position.set(0, 1.75, 5.35);
  tailFin.rotation.x = -0.22;
  group.add(tailFin);
  /* Main 4-Blade Rotor Mast + Translucent Blur Disc */
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.42, 6), dark);
  mast.position.set(0, 2.48, 0);
  group.add(mast);
  const mainRotor = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.055, 0.28), dark);
  mainRotor.position.set(0, 2.66, 0);
  const mainRotor2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.055, 9.2), dark);
  mainRotor2.position.set(0, 2.66, 0);
  const blurDisc = new THREE.Mesh(new THREE.CircleGeometry(4.55, 16), new THREE.MeshBasicMaterial({ color: 0x101318, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
  blurDisc.rotation.x = -Math.PI / 2;
  blurDisc.position.set(0, 2.65, 0);
  const rotorHub = new THREE.Group();
  rotorHub.add(mainRotor, mainRotor2, blurDisc);
  group.add(rotorHub);
  const tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.55, 0.18), dark);
  tailRotor.position.set(0.28, 1.85, 5.45);
  group.add(tailRotor);
  /* Landing Skids & Struts */
  for (const sx of [-1.05, 1.05]) {
    const skid = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 4.4), dark);
    skid.position.set(sx, 0.30, 0.15);
    group.add(skid);
    for (const sz of [-1.35, 1.35]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.55, 0.09), dark);
      strut.position.set(sx, 0.55, sz);
      strut.rotation.z = sx < 0 ? -0.18 : 0.18;
      group.add(strut);
    }
  }
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff3b3b, toneMapped: false }));
  light.position.set(0, 2.52, 5.5);
  group.add(light);
  group.userData.rotorHub = rotorHub;
  group.userData.tailRotor = tailRotor;
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group, rotorHub, tailRotor, chinTurret, chinBarrel };
}

function buildPlane(color = 0x7b8590) {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.52, flatShading: true });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.6, metalness: 0.45, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0x16181e, roughness: 0.65, metalness: 0.35, flatShading: true });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x13283d, roughness: 0.12, metalness: 0.88, transparent: true, opacity: 0.78, flatShading: true });
  /* Tapered Military Fighter Fuselage */
  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.92, 6.8, 7), bodyMat);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.position.y = 1.05;
  group.add(fuselage);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.75, 2.1, 7), trimMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, 1.05, -4.45);
  group.add(nose);
  /* Swept Wings + Underwing Ordnance Pylons + Tip Lights */
  for (const sx of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.16, 1.75), bodyMat);
    wing.position.set(sx * 3.1, 1.02, 0.55);
    wing.rotation.y = sx * -0.26;
    group.add(wing);
    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.5, 6), trimMat);
    pylon.rotation.x = Math.PI / 2;
    pylon.position.set(sx * 2.8, 0.82, 0.45);
    group.add(pylon);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.12, 5, 4), new THREE.MeshBasicMaterial({ color: sx < 0 ? 0xff3b3b : 0x3bff7a, toneMapped: false }));
    tip.position.set(sx * 5.75, 1.04, 1.25);
    group.add(tip);
  }
  const tailWing = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.14, 1.05), bodyMat);
  tailWing.position.set(0, 1.28, 3.15);
  group.add(tailWing);
  const vTail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.85, 1.2), trimMat);
  vTail.position.set(0, 2.02, 3.15);
  vTail.rotation.x = -0.24;
  group.add(vTail);
  /* Bubble Cockpit Canopy */
  const cockpit = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.58, 2.2, 6), glassMat);
  cockpit.rotation.x = Math.PI / 2;
  cockpit.position.set(0, 1.62, -1.25);
  group.add(cockpit);
  /* Afterburner Nozzle Glow */
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.54, 0.6, 7), new THREE.MeshBasicMaterial({ color: 0xff8a24, toneMapped: false }));
  nozzle.rotation.x = Math.PI / 2;
  nozzle.position.set(0, 1.05, 3.55);
  group.add(nozzle);
  /* Dual-Blade Nose Prop */
  const prop = new THREE.Group();
  prop.position.set(0, 1.05, -5.52);
  prop.add(new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.4, 0.08), dark));
  prop.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.14, 0.08), dark));
  group.add(prop);
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group, prop };
}

function buildBoat(color = 0x3e4d5a) {
  const group = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.35, flatShading: true });
  const redStripe = new THREE.MeshStandardMaterial({ color: 0x7c2624, roughness: 0.7, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.65, metalness: 0.4, flatShading: true });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x102436, roughness: 0.12, metalness: 0.85, transparent: true, opacity: 0.8, flatShading: true });
  /* Patrol Gunboat V-Hull & Waterline Stripe */
  const hull = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.15, 6.8), hullMat);
  hull.position.y = 0.22;
  group.add(hull);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.88, 0.24, 6.85), redStripe);
  stripe.position.y = -0.18;
  group.add(stripe);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.65, 2.6, 4), hullMat);
  bow.rotation.x = -Math.PI / 2;
  bow.rotation.z = Math.PI / 4;
  bow.scale.set(1.2, 1.0, 0.55);
  bow.position.set(0, 0.24, -4.65);
  group.add(bow);
  /* Armored Wheelhouse Bridge & Sloped Windshield */
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1.45, 2.7), hullMat);
  cabin.position.set(0, 1.42, 0.65);
  group.add(cabin);
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.85, 0.12), glassMat);
  windshield.position.set(0, 1.75, -0.78);
  windshield.rotation.x = -0.32;
  group.add(windshield);
  /* Radar Mast + Dome + Bow Machine Gun Mount */
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 2.1, 6), dark);
  mast.position.set(0, 2.95, 1.25);
  group.add(mast);
  const radar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 0.24), new THREE.MeshStandardMaterial({ color: 0xd8dce0, roughness: 0.5, flatShading: true }));
  radar.position.set(0, 3.85, 1.25);
  group.add(radar);
  const bowMount = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.65, 6), dark);
  bowMount.position.set(0, 1.10, -2.55);
  group.add(bowMount);
  const turret = new THREE.Group();
  turret.position.set(0, 1.40, -2.55);
  const bowShield = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.38, 0.07), hullMat);
  bowShield.position.set(0, 0.08, -0.26);
  turret.add(bowShield);
  const bowRec = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.58), dark);
  bowRec.position.set(0, 0.04, -0.14);
  turret.add(bowRec);
  const bowGun = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, 1.15, 6), dark);
  bowGun.rotation.x = Math.PI / 2;
  bowGun.position.set(0, 0.05, -0.78);
  turret.add(bowGun);
  group.add(turret);
  /* Twin Outboard Engines */
  for (const ex of [-0.65, 0.65]) {
    const eng = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.95, 0.55), dark);
    eng.position.set(ex, 0.45, 3.58);
    group.add(eng);
  }
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group, turret };
}

function buildSpeedboat(color = 0xd94638) {
  const group = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.35, flatShading: true });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0xe6e2d8, roughness: 0.65, flatShading: true });
  const tubeMat = new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.82, flatShading: true });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xc8d2dc, roughness: 0.25, metalness: 0.85, flatShading: true });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x102a3d, roughness: 0.1, metalness: 0.9, transparent: true, opacity: 0.82, flatShading: true });

  /* Sleek V-hull & inflatable RHIB side pontoons */
  const hull = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.72, 5.4), hullMat);
  hull.position.y = 0.16;
  group.add(hull);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.16, 4.8), deckMat);
  deck.position.set(0, 0.56, 0.15);
  group.add(deck);
  for (const sx of [-1.14, 1.14]) {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 5.3, 8), tubeMat);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(sx, 0.36, 0.1);
    group.add(tube);
  }
  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.35, 2.2, 4), hullMat);
  bow.rotation.x = -Math.PI / 2;
  bow.rotation.z = Math.PI / 4;
  bow.scale.set(1.15, 1.0, 0.42);
  bow.position.set(0, 0.24, -3.75);
  group.add(bow);

  /* Center Console, Raked Sport Windshield & Roll Bar */
  const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.95, 1.25), deckMat);
  consoleBox.position.set(0, 0.98, -0.35);
  group.add(consoleBox);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.56, 0.1), glassMat);
  shield.position.set(0, 1.38, -0.95);
  shield.rotation.x = -0.52;
  group.add(shield);
  const arch = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.14, 0.16), chromeMat);
  arch.position.set(0, 2.05, 1.45);
  group.add(arch);
  for (const sx of [-0.95, 0.95]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.45, 6), chromeMat);
    leg.position.set(sx, 1.32, 1.45);
    group.add(leg);
  }
  /* Twin High-Output Outboards */
  for (const ex of [-0.52, 0.52]) {
    const eng = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.88, 0.48), tubeMat);
    eng.position.set(ex, 0.42, 2.86);
    group.add(eng);
  }
  /* Bow Pintle .50 Cal Mount (RHIB Assault Turret) */
  const bowPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.62, 6), tubeMat);
  bowPost.position.set(0, 0.92, -1.92);
  group.add(bowPost);
  const turret = new THREE.Group();
  turret.position.set(0, 1.24, -1.92);
  const mgBody = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.15, 0.54), tubeMat);
  mgBody.position.set(0, 0.04, -0.14);
  const mgBar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 0.92, 6), tubeMat);
  mgBar.rotation.x = Math.PI / 2;
  mgBar.position.set(0, 0.05, -0.72);
  turret.add(mgBody, mgBar);
  group.add(turret);

  /* Port/Starboard Nav Lights */
  const navL = new THREE.Mesh(new THREE.SphereGeometry(0.08, 5, 4), new THREE.MeshBasicMaterial({ color: 0xff3b3b, toneMapped: false }));
  navL.position.set(-0.98, 2.08, 1.45);
  const navR = new THREE.Mesh(new THREE.SphereGeometry(0.08, 5, 4), new THREE.MeshBasicMaterial({ color: 0x3bff7a, toneMapped: false }));
  navR.position.set(0.98, 2.08, 1.45);
  group.add(navL, navR);

  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group, turret };
}

const SCORCHED_WRECK_MAT = new THREE.MeshStandardMaterial({ color: 0x1a191c, roughness: 0.96, metalness: 0.2, flatShading: true });

function registerCarHitMeshes(v) {
  v.hitMeshes = [];
  v.detachableParts = [];
  v.group.traverse((o) => {
    if (!o.isMesh) return;
    o.userData.car = v;
    v.hitMeshes.push(o);
    carHitMeshes.push(o);
    /* Keep main body/fuselage/hull as the scorched chassis; everything else can break off! */
    if (o !== v.model.body && o !== v.group.children[0]) {
      v.detachableParts.push(o);
    }
  });
}

function detachVehiclePart(v, force = 6.5, burning = false) {
  if (!v || !v.detachableParts || !v.detachableParts.length) return;
  const idx = Math.floor(Math.random() * v.detachableParts.length);
  const part = v.detachableParts.splice(idx, 1)[0];
  if (!part || !part.parent || !part.visible) return;

  const wp = new THREE.Vector3();
  const wq = new THREE.Quaternion();
  const ws = new THREE.Vector3();
  part.updateWorldMatrix(true, false);
  part.matrixWorld.decompose(wp, wq, ws);

  /* Hide original part on the vehicle & spawn physical flying PS1 debris chunk */
  part.visible = false;
  const debrisMat = burning ? SCORCHED_WRECK_MAT : part.material;
  const debris = new THREE.Mesh(part.geometry, debrisMat);
  debris.position.copy(wp);
  debris.quaternion.copy(wq);
  debris.scale.copy(ws);
  debris.castShadow = true;
  scene.add(debris);

  const a = rand(0, Math.PI * 2);
  const spd = rand(force * 0.55, force * 1.25);
  effects.push({
    type: 'debris',
    mesh: debris,
    mat: debrisMat,
    keepGeo: true,
    keepMat: true,
    life: rand(6.5, 11.0),
    t: 0,
    vx: Math.cos(a) * spd,
    vy: rand(force * 0.55, force * 1.15),
    vz: Math.sin(a) * spd,
    rx: rand(-9, 9),
    ry: rand(-9, 9),
    rz: rand(-9, 9),
    burning
  });
}

let lastArmorBounceNote = 0;

function damageVehicle(v, amount, hitPoint = null, dmgType = 'explosive') {
  if (!v || v.wrecked) return;
  if (v.hp == null) { v.maxHp = 180; v.hp = 180; }
  const px = hitPoint ? hitPoint.x : v.x;
  const py = hitPoint ? hitPoint.y : ((v.y || 0) + 0.9);
  const pz = hitPoint ? hitPoint.z : v.z;

  /* Realistic Armor Immunity:
     - Heavy Armor (Tanks, APCs) & Light Armor (Humvees, Gunships, Jets, Patrol Gunboats)
       DEFLECT standard small-arms bullets with 0 hull damage!
     - Only heavy caliber (.50 cal / 20mm / 30mm), explosives, or anti-tank shells penetrate! */
  const tier = v.armorTier || 'none';
  if (tier !== 'none' && dmgType === 'small_arms') {
    spawnParticles(px, py, pz, 0xfff0b0, 5, 5.2, 0.22, 12);
    addImpactFlash(new THREE.Vector3(px, py, pz), 0xffe4a0, 0.42);
    G.sound.impact();
    if (gameTime - lastArmorBounceNote > 2.4 && v !== activeVehicle) {
      lastArmorBounceNote = gameTime;
      notify('ARMOR DEFLECTED', 'REQUIRES .50 CAL / EXPLOSIVE / ANTI-TANK', '');
    }
    return false;
  }

  let effAmount = amount;
  if (tier === 'heavy') {
    if (dmgType === 'heavy_cal') effAmount *= 0.35;
    else if (dmgType === 'antitank') effAmount *= 1.35;
  } else if (tier === 'armored') {
    if (dmgType === 'heavy_cal') effAmount *= 0.85;
    else if (dmgType === 'explosive' || dmgType === 'antitank') effAmount *= 1.15;
  }

  const prevRatio = v.hp / Math.max(1, v.maxHp);
  v.hp = Math.max(0, v.hp - effAmount);
  const nextRatio = v.hp / Math.max(1, v.maxHp);
  if (v === activeVehicle) {
    player.shake = Math.max(player.shake, clamp(0.3 + effAmount * 0.008, 0.3, 1.6));
  }

  spawnParticles(px, py, pz, 0xffd27a, 6, 4.5, 0.3, 10);

  /* Progressive destructible mesh break-off at damage thresholds */
  if ((prevRatio > 0.75 && nextRatio <= 0.75) || (prevRatio > 0.52 && nextRatio <= 0.52) || (prevRatio > 0.32 && nextRatio <= 0.32)) {
    detachVehiclePart(v, 5.8, nextRatio <= 0.38);
    detachVehiclePart(v, 4.8, false);
    G.sound.crash(0.55);
  }

  /* Catch engine fire below 38% HP */
  if (nextRatio <= 0.38 && !v.onFire && v.hp > 0) {
    v.onFire = true;
    v.fireWarned = false;
    dismountAllAllies(v);
    if (v === activeVehicle) {
      notify('CRITICAL', 'VEHICLE ON FIRE — BAIL OUT [F]!', 'danger');
    }
  }

  if (v.hp <= 0) {
    explodeVehicle(v);
  }
  return true;
}

function explodeVehicle(v) {
  if (!v || v.wrecked) return;
  v.wrecked = true;
  v.onFire = false;
  v.hp = 0;
  v.speed = 0;
  v.trafficSpeed = 0;
  v.wreckSmokeTimer = 22;

  const ex = v.x, ey = (v.y || 0) + 0.85, ez = v.z;
  dismountAllAllies(v);
  /* Eject player if inside exploding vehicle */
  if (v === activeVehicle) {
    exitCar();
    applyPlayerDamage(58);
  }

  /* Massive layered PS1 explosion */
  spawnExplosion(ex, ey, ez, 2.25);
  G.sound.crash(1.0);
  notify('DESTROYED', (v.type === 'heli' ? 'HELICOPTER' : v.type === 'plane' ? 'AIRCRAFT' : v.type === 'boat' ? 'GUNBOAT' : v.style === 'tank' ? 'MAIN BATTLE TANK' : v.style === 'humvee' ? 'HUMVEE' : 'VEHICLE') + ' DESTROYED!', 'money');

  /* Break apart: launch 7-10 burning vehicle parts tumbling through the air! */
  const burstParts = Math.min(10, Math.max(5, Math.floor((v.detachableParts?.length || 0) * 0.65)));
  for (let i = 0; i < burstParts; i++) {
    detachVehiclePart(v, rand(9.5, 15.5), true);
  }

  /* Char remaining chassis into a scorched burnt-out wreck */
  v.group.traverse((o) => {
    if (o.isMesh && o.visible) {
      o.material = SCORCHED_WRECK_MAT;
    }
  });
  v.group.rotation.z = (Math.random() < 0.5 ? -1 : 1) * rand(0.08, 0.2);
  v.group.rotation.x = rand(-0.08, 0.1);
  if (v.type === 'heli' || v.type === 'plane') {
    v.y = Math.min(v.y, 0.5);
    v.group.position.y = v.y;
  }

  /* Blast & shrapnel damage to nearby infantry + chain-reaction damage to nearby vehicles! */
  const blastR = 15;
  for (const list of [thugs, cops, peds]) {
    for (const a of list) {
      if (!a.alive) continue;
      const d = dist2(ex, ez, a.group.position.x, a.group.position.z);
      if (d < blastR) {
        damageActor(a, 240 * (1 - d / blastR), a.group.position.clone().setY(1.2), false, 'torso');
      }
    }
  }
  const pd = dist2(ex, ez, player.pos.x, player.pos.z);
  if (pd < blastR * 0.85) {
    applyPlayerDamage(75 * (1 - pd / (blastR * 0.85)));
  }
  /* Chain-reaction explosions on adjacent vehicles */
  const allV = cars.concat(helis, planes, boats);
  for (const ov of allV) {
    if (ov === v || ov.wrecked) continue;
    const vd = dist2(ex, ez, ov.x, ov.z);
    if (vd < 14) {
      damageVehicle(ov, 150 * (1 - vd / 14), null, 'explosive');
    }
  }
  suppressNearbyHostiles(ex, ez, ex, ez, 24);
}

function updateVehicleDestruction(dt) {
  const allV = cars.concat(helis, planes, boats);
  for (let i = 0; i < allV.length; i++) {
    const v = allV[i];
    if (v.wrecked) {
      if ((v.wreckSmokeTimer || 0) > 0) {
        v.wreckSmokeTimer -= dt;
        v.smokeTimer = (v.smokeTimer || 0) - dt;
        if (v.smokeTimer <= 0) {
          v.smokeTimer = 0.24;
          spawnGunsmoke(new THREE.Vector3(v.x + rand(-0.6, 0.6), (v.y || 0) + 1.1, v.z + rand(-0.6, 0.6)), rand(0.45, 0.72), true);
        }
      }
      continue;
    }
    if (v.onFire) {
      /* Burn down toward cook-off explosion */
      v.hp -= 22 * dt;
      v.smokeTimer = (v.smokeTimer || 0) - dt;
      if (v.smokeTimer <= 0) {
        v.smokeTimer = 0.085;
        const fx = -Math.sin(v.heading || 0), fz = -Math.cos(v.heading || 0);
        const ex = v.x + fx * 1.1, ey = (v.y || 0) + 1.05, ez = v.z + fz * 1.1;
        spawnParticles(ex, ey, ez, Math.random() < 0.55 ? 0xff7b1f : 0xffd24d, 4, 3.2, 0.42, -5.5);
        spawnGunsmoke(new THREE.Vector3(ex, ey + 0.35, ez), rand(0.35, 0.55), true);
      }
      if (v.hp <= 0) explodeVehicle(v);
    } else if (v.hp != null && v.maxHp && v.hp < v.maxHp * 0.72) {
      /* Light engine damage smoke */
      v.smokeTimer = (v.smokeTimer || 0) - dt;
      if (v.smokeTimer <= 0) {
        v.smokeTimer = 0.22;
        const fx = -Math.sin(v.heading || 0), fz = -Math.cos(v.heading || 0);
        spawnGunsmoke(new THREE.Vector3(v.x + fx * 1.2, (v.y || 0) + 0.95, v.z + fz * 1.2), 0.22, false);
      }
    }
  }
}

/* Exposed so the character rig builder (multiplayer.js) can reuse the merge. */
KC.mergeModelByMaterial = function (group, opts) { return mergeModelByMaterial(group, opts); };

function makeCarObject(spot) {
  const isTank = spot.style === 'tank';
  const isArmored = spot.style === 'armored';
  const model = isTank ? buildTank(spot.color) : buildCar(spot.color, { police: spot.kind === 'police', style: spot.style });
  /* Collapse the ~30 static body panels into one mesh per material. Wheels, the
     turret and the police lightbar stay separate because they animate. */
  {
    /* Wheels are baked into the body: at this distance a spinning tyre reads as
       noise, and keeping them separate costs four extra draw calls per car. The
       whole vehicle then collapses to one mesh per material. */
    const keep = new Set();
    for (const extra of [model.turret, model.barrel, model.roofGun, model.lightbar]) {
      if (!extra) continue;
      keep.add(extra);
      extra.traverse && extra.traverse((n) => { if (n.isMesh) keep.add(n); });
    }
    model.wheels = [];
    mergeModelByMaterial(model.group, { keep });
  }
  const isHumvee = spot.style === 'humvee' || model.style === 'humvee';
  const maxHp = isTank ? 650 : isArmored ? 420 : isHumvee ? 320 : spot.kind === 'police' ? 210 : 160;
  const armorTier = (isTank || isArmored) ? 'heavy' : isHumvee ? 'armored' : 'none';
  const car = {
    vehId: 'car_' + cars.length,
    model,
    group: model.group,
    x: spot.x,
    z: spot.z,
    heading: spot.heading,
    turretYaw: 0,
    speed: 0,
    maxSpeed: isTank ? 17.5 : spot.kind === 'police' ? 31 : isHumvee ? 26 : rand(24, 30),
    kind: spot.kind || 'parked',
    style: model.style,
    controlled: false,
    isPolice: spot.kind === 'police',
    color: spot.color,
    trafficSpeed: spot.speed || 0,
    laneHeading: spot.heading,
    lightPhase: rand(0, 10),
    halfW: isTank ? 1.93 : isHumvee ? 1.06 : 0.98,
    halfL: isTank ? 4.1 : 2.19,
    hp: maxHp,
    maxHp,
    armorTier,
    team: PLAYER_TEAM,
    hasDriverTurret: isTank,
    hasGunnerSeat: isHumvee || isTank,
    maxPassengers: isTank ? 1 : 2,
    driver: null,
    gunner: null,
    passengers: [],
    /* Seated LOW & deep INSIDE Tank commander cupola hatch / Humvee roof turret ring behind the gun shield! */
    seatOffsetGunner: isTank ? [0.55, 1.06, 0.44] : [0, 0.56, 0.44],
    seatOffsetPassenger: [0.55, 0.35, 0.45],
    onFire: false,
    wrecked: false
  };
  placeGroundCar(car);
  car.group.rotation.y = car.heading;
  scene.add(car.group);
  registerCarHitMeshes(car);
  cars.push(car);
  return car;
}

function makeHeliObject(spot) {
  const model = buildHelicopter(spot.color || 0x1a3a5c);
  const v = {
    vehId: 'heli_' + helis.length,
    type: 'heli', model, group: model.group,
    x: spot.x, z: spot.z, y: spot.y || 0.5,
    heading: spot.heading || 0, pitch: 0, roll: 0,
    speed: 0, verticalSpeed: 0, maxSpeed: 32,
    kind: spot.kind || 'parked', controlled: false,
    color: spot.color || 0x1a3a5c, halfW: 1.2, halfL: 2.4,
    rotorPhase: 0, hp: 320, maxHp: 320, armorTier: 'armored',
    team: PLAYER_TEAM,
    hasDriverTurret: true,
    hasGunnerSeat: true,
    maxPassengers: 2,
    driver: null, gunner: null, passengers: [],
    seatOffsetGunner: [0.72, 0.22, 0.25],
    seatOffsetPassenger: [-0.72, 0.22, 0.25],
    onFire: false, wrecked: false
  };
  v.group.position.set(v.x, v.y, v.z);
  v.group.rotation.y = v.heading;
  scene.add(v.group);
  registerCarHitMeshes(v);
  helis.push(v);
  return v;
}
function makePlaneObject(spot) {
  const model = buildPlane(spot.color || 0xd8d0c0);
  const v = {
    vehId: 'plane_' + planes.length,
    type: 'plane', model, group: model.group,
    x: spot.x, z: spot.z, y: spot.y || 2,
    heading: spot.heading || 0, pitch: 0, roll: 0,
    speed: 0, maxSpeed: 64,
    kind: spot.kind || 'parked', controlled: false,
    color: spot.color || 0xd8d0c0, halfW: 1.2, halfL: 3.4,
    propPhase: 0, hp: 260, maxHp: 260, armorTier: 'armored',
    team: PLAYER_TEAM,
    hasDriverTurret: true,
    hasGunnerSeat: false,
    maxPassengers: 1,
    driver: null, gunner: null, passengers: [],
    seatOffsetGunner: [0, 1.15, 0.6],
    seatOffsetPassenger: [0, 1.15, 0.95],
    onFire: false, wrecked: false
  };
  v.group.position.set(v.x, v.y, v.z);
  v.group.rotation.y = v.heading;
  scene.add(v.group);
  registerCarHitMeshes(v);
  planes.push(v);
  return v;
}
function makeBoatObject(spot) {
  const isSpeed = spot.boatKind === 'speedboat';
  const model = isSpeed ? buildSpeedboat(spot.color || 0xd94638) : buildBoat(spot.color || 0x3a4a58);
  const v = {
    vehId: 'boat_' + boats.length,
    type: 'boat', boatKind: isSpeed ? 'speedboat' : 'gunboat',
    model, group: model.group,
    x: spot.x, z: spot.z, y: -0.18,
    heading: spot.heading || 0, pitch: 0, roll: 0,
    speed: 0, maxSpeed: isSpeed ? 27 : 19,
    kind: spot.kind || 'parked', controlled: false,
    color: spot.color || 0x3a4a58, halfW: isSpeed ? 1.25 : 1.45, halfL: isSpeed ? 3.0 : 3.5,
    hp: isSpeed ? 150 : 260, maxHp: isSpeed ? 150 : 260,
    armorTier: isSpeed ? 'none' : 'armored',
    team: PLAYER_TEAM,
    hasDriverTurret: false,
    hasGunnerSeat: true,
    maxPassengers: 2,
    driver: null, gunner: null, passengers: [],
    seatOffsetGunner: isSpeed ? [0, 0.05, -1.35] : [0, 0.14, -2.05],
    seatOffsetPassenger: [0.55, 0.22, 1.1],
    onFire: false, wrecked: false
  };
  v.group.position.set(v.x, v.y, v.z);
  v.group.rotation.y = v.heading;
  scene.add(v.group);
  registerCarHitMeshes(v);
  boats.push(v);
  return v;
}

function vehicleSpawnFootprint(spot) {
  const type = spot.type || 'car';
  const tank = type === 'car' && spot.style === 'tank';
  const halfW = type === 'heli' ? 4.7 : type === 'plane' ? 6 : type === 'boat' ? 1.6 : tank ? 1.93 : spot.style === 'humvee' ? 1.06 : 0.98;
  const halfL = type === 'heli' ? 5.7 : type === 'plane' ? 5.7 : type === 'boat' ? 3.6 : tank ? 4.1 : 2.19;
  const y = type === 'car' ? groundHeightAt(spot.x, spot.z) + 0.03 : type === 'boat' ? -0.18 : (spot.y || (type === 'heli' ? 0.5 : 2));
  return { x: spot.x, z: spot.z, heading: spot.heading || 0, halfW, halfL, y, top: y + (type === 'heli' ? 3 : 2.5) };
}

function vehicleFootprintsOverlap(a, b) {
  const axes = (box) => {
    const c = Math.cos(box.heading), s = Math.sin(box.heading);
    return [{ x: c, z: -s }, { x: s, z: c }];
  };
  const aa = axes(a), ba = axes(b);
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const axis of [...aa, ...ba]) {
    const distance = Math.abs(dx * axis.x + dz * axis.z);
    const ar = a.halfW * Math.abs(aa[0].x * axis.x + aa[0].z * axis.z) + a.halfL * Math.abs(aa[1].x * axis.x + aa[1].z * axis.z);
    const br = b.halfW * Math.abs(ba[0].x * axis.x + ba[0].z * axis.z) + b.halfL * Math.abs(ba[1].x * axis.x + ba[1].z * axis.z);
    if (distance >= ar + br) return false;
  }
  return true;
}

function vehicleSpawnIsClear(spot) {
  const box = vehicleSpawnFootprint(spot);
  box.halfW += 0.3;
  box.halfL += 0.3;
  const radius = Math.hypot(box.halfW, box.halfL);
  if (Math.abs(box.x) + radius > KC.WORLD_LIMIT || Math.abs(box.z) + radius > KC.WORLD_LIMIT) return false;
  if (city && city.mapData && Number.isFinite(city.mapData.riverMaxX)) {
    const river = city.mapData.riverMaxX;
    const extentX = box.halfW * Math.abs(Math.cos(box.heading)) + box.halfL * Math.abs(Math.sin(box.heading));
    if (spot.type === 'boat' ? box.x + extentX > river : box.x - extentX < river) return false;
  }
  if (!spot.type || spot.type === 'car') {
    const c = Math.cos(box.heading), s = Math.sin(box.heading);
    for (const wx of [-box.halfW, box.halfW]) for (const wz of [-box.halfL, box.halfL]) {
      if (Math.abs(groundHeightAt(box.x + wx * c + wz * s, box.z - wx * s + wz * c) - (box.y - 0.03)) > 1.2) return false;
    }
  }
  const nearby = city ? city.getNearbyColliders(box.x, box.z, radius) : [];
  for (const c of nearby) {
    if (!c.active || box.y >= c.h || box.top <= (c.bottom || 0)) continue;
    const obstacle = { x: (c.minX + c.maxX) / 2, z: (c.minZ + c.maxZ) / 2, heading: 0, halfW: (c.maxX - c.minX) / 2, halfL: (c.maxZ - c.minZ) / 2 };
    if (vehicleFootprintsOverlap(box, obstacle)) return false;
  }
  for (const vehicle of [...cars, ...helis, ...planes, ...boats]) {
    const other = vehicleSpawnFootprint(vehicle);
    if (box.y < other.top && box.top > other.y && vehicleFootprintsOverlap(box, other)) return false;
  }
  return true;
}

function vehicleSpawnCanMove(spot) {
  if (!vehicleSpawnIsClear(spot)) return false;
  if (spot.type && spot.type !== 'car') return true;
  const heading = spot.heading || 0;
  const dx = Math.sin(heading) * 2.5, dz = Math.cos(heading) * 2.5;
  return vehicleSpawnIsClear({ ...spot, x: spot.x + dx, z: spot.z + dz }) ||
    vehicleSpawnIsClear({ ...spot, x: spot.x - dx, z: spot.z - dz });
}

function findVehicleSpawn(spot, maxDistance = 24) {
  if (vehicleSpawnCanMove(spot)) return spot;
  for (let radius = 3; radius <= maxDistance; radius += 3) {
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8;
      const candidate = { ...spot, x: spot.x + Math.cos(angle) * radius, z: spot.z + Math.sin(angle) * radius };
      if (vehicleSpawnCanMove(candidate)) return candidate;
    }
  }
  return null;
}

/* ============================================================
   Campaign set dressing
   The real map only contains surveyed buildings, so a residential
   block can be empty grass. Camp acts drop lightweight low-poly set
   pieces around their staging point instead of editing the survey data.
   ============================================================ */
const missionProps = [];
function clearMissionProps() {
  for (const p of missionProps) {
    if (p.parent) p.parent.remove(p);
    if (p.geometry) p.geometry.dispose();
  }
  missionProps.length = 0;
}

/* A small Kansas City residential street: brick bungalows, porches, fences. */
function buildNeighbourhood(cx, cz, radius = 60) {
  clearMissionProps();
  const brick = [
    new THREE.MeshStandardMaterial({ color: 0x8a4b37, roughness: 0.92 }),
    new THREE.MeshStandardMaterial({ color: 0x6d4230, roughness: 0.94 }),
    new THREE.MeshStandardMaterial({ color: 0x9a7d5c, roughness: 0.9 })
  ];
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x3a3238, roughness: 0.88 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.85 });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0x1b2733, roughness: 0.25, metalness: 0.5,
    emissive: 0xffc06a, emissiveIntensity: 0.18
  });
  const yardMat = new THREE.MeshStandardMaterial({ color: 0x3f5a37, roughness: 0.97 });
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x2f3138, roughness: 0.95 });

  const add = (mesh) => { scene.add(mesh); missionProps.push(mesh); return mesh; };

  /* The street itself runs east-west through the staging area. */
  const road = add(new THREE.Mesh(new THREE.PlaneGeometry(radius * 2.4, 11), asphalt));
  road.rotation.x = -Math.PI / 2;
  road.position.set(cx, groundHeightAt(cx, cz) + 0.04, cz);
  road.receiveShadow = true;

  const lots = [
    [-38, -26], [-12, -26], [14, -26], [38, -26],
    [-38, 26], [-12, 26], [14, 26], [38, 26]
  ];
  for (const [ox, oz] of lots) {
    const x = cx + ox, z = cz + oz;
    const y = groundHeightAt(x, z);
    const w = 9 + (Math.abs(ox) % 3), d = 8.5, h = 4.2 + (Math.abs(oz) % 2) * 0.7;

    const yard = add(new THREE.Mesh(new THREE.BoxGeometry(w + 7, 0.06, d + 8), yardMat));
    yard.position.set(x, y + 0.05, z);
    yard.receiveShadow = true;

    const body = add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), brick[Math.abs(ox + oz) % brick.length]));
    body.position.set(x, y + h / 2, z);
    body.castShadow = true;
    body.receiveShadow = true;

    const roof = add(new THREE.Mesh(new THREE.ConeGeometry(w * 0.78, 2.4, 4), roofMat));
    roof.rotation.y = Math.PI / 4;
    roof.position.set(x, y + h + 1.2, z);
    roof.castShadow = true;

    /* Porch facing the street. */
    const porchZ = oz > 0 ? z - d / 2 - 1.2 : z + d / 2 + 1.2;
    const porch = add(new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.22, 2.4), trimMat));
    porch.position.set(x, y + 0.55, porchZ);
    porch.receiveShadow = true;
    for (const px of [-1.9, 1.9]) {
      const post = add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.4, 0.18), trimMat));
      post.position.set(x + px, y + 1.75, porchZ + (oz > 0 ? 0.9 : -0.9));
    }

    /* Two lit windows and a door. */
    for (const wx of [-w * 0.26, w * 0.26]) {
      const win = add(new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.2, 0.12), windowMat));
      win.position.set(x + wx, y + 2.5, z + (oz > 0 ? -d / 2 - 0.08 : d / 2 + 0.08));
    }
    const door = add(new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.1, 0.14), trimMat));
    door.position.set(x, y + 1.1, z + (oz > 0 ? -d / 2 - 0.08 : d / 2 + 0.08));

    /* Register real collision so the player cannot walk through the house. */
    if (city) {
      if (city.addCollider) city.addCollider(x, z, w, d, y + h, 'building');
      else if (city.addColliderBox) city.addColliderBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2, y + h, 'building', y);
    }
  }
}

function spawnCars() {
  if (!city || city.noVehicles) return;
  for (const [spots, kind] of [[city.parkedSpots, 'parked'], [city.trafficSpots, 'traffic']]) {
    for (const spot of spots) {
      const safe = findVehicleSpawn({ ...spot, kind });
      if (safe) makeCarObject(safe);
      else console.warn('No clear vehicle spawn near', spot.x, spot.z, kind);
    }
  }
}
function spawnVehicles() {
  if (!city || city.noVehicles || !city.vehicleSpots) return;
  for (const spot of city.vehicleSpots) {
    const safe = findVehicleSpawn(spot);
    if (!safe) {
      console.warn('No clear vehicle spawn near', spot.x, spot.z, spot.type);
      continue;
    }
    if (safe.type === 'heli') makeHeliObject(safe);
    else if (safe.type === 'plane') makePlaneObject(safe);
    else if (safe.type === 'boat') makeBoatObject(safe);
    else if (safe.type === 'car') makeCarObject(safe);
  }
}

function spawnPoliceCarNear(x, z) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const a = rand(0, Math.PI * 2);
    const r = rand(32, 52);
    const px = clamp(x + Math.cos(a) * r, -KC.WORLD_LIMIT + 10, KC.WORLD_LIMIT - 10);
    const pz = clamp(z + Math.sin(a) * r, -KC.WORLD_LIMIT + 10, KC.WORLD_LIMIT - 10);
    const spot = { x: px, z: pz, heading: Math.atan2(-(x - px), -(z - pz)), color: 0x1a2230, kind: 'police', speed: 0 };
    if (!vehicleSpawnCanMove(spot)) continue;
    const car = makeCarObject(spot);
    car.kind = 'police';
    car.isPolice = true;
    return car;
  }
  return null;
}

/* ============================================================
   Enhanced Collision System (Spatial Grid + OBB Cars + Props)
   ============================================================ */

/* Check & resolve circle against a car's Oriented Bounding Box (OBB) */
function resolveCircleAgainstCar(x, z, r, car, feetY = null) {
  const carY = car.y || 0;
  if (feetY !== null && (feetY >= carY + 2.5 || feetY + 1.8 <= carY)) return null;
  const dx = x - car.x;
  const dz = z - car.z;
  const maxR = Math.hypot(car.halfW, car.halfL) + r;
  if (dx * dx + dz * dz > maxR * maxR) return null;

  const cos = Math.cos(car.heading);
  const sin = Math.sin(car.heading);
  /* Transform into car local space where forward is -Z */
  const localX = dx * cos - dz * sin;
  const localZ = dx * sin + dz * cos;

  const nx = clamp(localX, -car.halfW, car.halfW);
  const nz = clamp(localZ, -car.halfL, car.halfL);
  let lx = localX - nx;
  let lz = localZ - nz;
  const d2 = lx * lx + lz * lz;
  if (d2 >= r * r) return null;

  let d = Math.sqrt(d2);
  if (d < 0.0001) {
    const pushX = car.halfW - Math.abs(localX);
    const pushZ = car.halfL - Math.abs(localZ);
    if (pushX < pushZ) { lx = localX >= 0 ? 1 : -1; lz = 0; }
    else { lx = 0; lz = localZ >= 0 ? 1 : -1; }
    const overlap = Math.min(pushX, pushZ) + r + 0.015;
    const worldPushX = lx * cos + lz * sin;
    const worldPushZ = -lx * sin + lz * cos;
    return { x: x + worldPushX * overlap, z: z + worldPushZ * overlap, nx: worldPushX, nz: worldPushZ };
  }
  const overlap = r - d + 0.015;
  const pushLocalX = (lx / d) * overlap;
  const pushLocalZ = (lz / d) * overlap;
  const worldPushX = pushLocalX * cos + pushLocalZ * sin;
  const worldPushZ = -pushLocalX * sin + pushLocalZ * cos;
  return { x: x + worldPushX, z: z + worldPushZ, nx: worldPushX / overlap, nz: worldPushZ / overlap };
}

function groundHeightAt(x, z) {
  return city && city.getTerrainHeight ? city.getTerrainHeight(x, z) : 0;
}

function placeGroundCar(car) {
  car.y = groundHeightAt(car.x, car.z) + 0.03;
  car.group.position.set(car.x, car.y, car.z);
}

function collidesCircle(x, z, r, ignoreCars = false, ignoreCarObj = null, feetY = 0) {
  if (Math.abs(x) > KC.WORLD_LIMIT || Math.abs(z) > KC.WORLD_LIMIT) return true;
  const nearby = city ? city.getNearbyColliders(x, z, r + 2) : [];
  for (let i = 0; i < nearby.length; i++) {
    const c = nearby[i];
    if (!c.active || feetY + 1.8 <= (c.bottom || 0) || feetY >= c.h) continue;
    const nx = clamp(x, c.minX, c.maxX);
    const nz = clamp(z, c.minZ, c.maxZ);
    const dx = x - nx, dz = z - nz;
    if (dx * dx + dz * dz < r * r) return true;
  }
  if (!ignoreCars) {
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (car === ignoreCarObj) continue;
      if (resolveCircleAgainstCar(x, z, r, car, feetY)) return true;
    }
  }
  return false;
}

/* Smoothly push a circle out of static colliders AND vehicle OBBs.
   When `feetY` is supplied, static colliders whose top edge sits below
   feetY + clearSlack stop pushing — the body passes over their top edge
   (jump/vault clearance). Callers without feetY keep the old solid-XZ block. */
function resolveCircleWorld(x, z, r, includeCars = true, ignoreCarObj = null, feetY = null, clearSlack = 0.3) {
  let hitNormalX = 0, hitNormalZ = 0, didHit = false;
  const nearby = city ? city.getNearbyColliders(x, z, r + 3) : [];
  for (let i = 0; i < nearby.length; i++) {
    const c = nearby[i];
    if (!c.active) continue;
    if ((feetY === null ? 0 : feetY) + 1.8 <= (c.bottom || 0)) continue;
    if (feetY !== null && feetY >= c.h - clearSlack) continue; /* feet near/above the top edge → vault/jump over */
    const nx = clamp(x, c.minX, c.maxX);
    const nz = clamp(z, c.minZ, c.maxZ);
    let dx = x - nx, dz = z - nz;
    const d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      let d = Math.sqrt(d2);
      if (d < 0.0001) {
        const left = x - c.minX, right = c.maxX - x, up = z - c.minZ, down = c.maxZ - z;
        const m = Math.min(left, right, up, down);
        if (m === left) { dx = -1; dz = 0; }
        else if (m === right) { dx = 1; dz = 0; }
        else if (m === up) { dx = 0; dz = -1; }
        else { dx = 0; dz = 1; }
        const push = m + r + 0.01;
        x += dx * push;
        z += dz * push;
        hitNormalX = dx;
        hitNormalZ = dz;
        didHit = true;
        continue;
      }
      const push = r - d + 0.01;
      const pnx = dx / d, pnz = dz / d;
      x += pnx * push;
      z += pnz * push;
      hitNormalX = pnx;
      hitNormalZ = pnz;
      didHit = true;
    }
  }
  if (includeCars) {
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (car === ignoreCarObj) continue;
      const res = resolveCircleAgainstCar(x, z, r, car, feetY);
      if (res) {
        x = res.x;
        z = res.z;
        hitNormalX = res.nx;
        hitNormalZ = res.nz;
        didHit = true;
      }
    }
  }
  x = clamp(x, -KC.WORLD_LIMIT + r, KC.WORLD_LIMIT - r);
  z = clamp(z, -KC.WORLD_LIMIT + r, KC.WORLD_LIMIT - r);
  return { x, z, didHit, hitNormalX, hitNormalZ };
}

/* Find a vaultable obstacle blocking the player's near-front path.
   Qualifies when the obstacle's top edge is BELOW shoulder height:
   too short to fully block (rel < 0.5 → normal hop clears it) through
   waist/shoulder band (0.5..1.5). Anything taller cannot be vaulted.
   Returns { dirX, dirZ } aimed straight across the obstacle's near face. */
function findVaultObstacle(forwardX, forwardZ) {
  if (!city || !city.getNearbyColliders || player.slideTimer > 0 || player.prone || player.climbing) return null;
  const feetY = player.pos.y, px = player.pos.x, pz = player.pos.z;
  const reach = player.radius + 0.42;
  const nearby = city.getNearbyColliders(px, pz, player.radius + 1.2);
  let best = null;
  for (let i = 0; i < nearby.length; i++) {
    const c = nearby[i];
    if (!c.active || feetY + 1.8 <= (c.bottom || 0)) continue;
    const rel = c.h - feetY;
    if (rel < 0.5 || rel > 1.5) continue;
    const cx = clamp(px, c.minX, c.maxX), cz = clamp(pz, c.minZ, c.maxZ);
    let dx = px - cx, dz = pz - cz; /* from the obstacle's near face toward the player */
    let d = Math.sqrt(dx * dx + dz * dz);
    if (d < 0.0001) { /* standing over/inside the footprint → carry along the facing line */
      dx = -forwardX; dz = -forwardZ; d = 1;
    } else if (d > reach) continue; /* obstacle face too far away to vault */
    if ((-dx / d) * forwardX + (-dz / d) * forwardZ < 0.2) continue; /* face not in front of the player */
    if (!best || c.h < best.h) best = { dirX: -dx / d, dirZ: -dz / d, h: c.h }; /* lowest qualifying obstacle wins */
  }
  return best;
}

function updatePlayerCover(move, dt) {
  player.cover = null;
  if (!player.crouching || player.prone || !player.onGround || player.slideTimer > 0 ||
      player.vaultTimer > 0 || player.climbing || !city) return;
  const px = player.pos.x, pz = player.pos.z, feetY = player.pos.y;
  const nearby = city.getNearbyColliders(px, pz, player.radius + 1.2);
  let best = null;
  function consider(dx, dz) {
    const distance = Math.hypot(dx, dz);
    if (distance < 0.0001 || distance > player.radius + 0.38) return;
    const nx = dx / distance, nz = dz / distance;
    if (move.x * nx + move.z * nz > 0.3) return;
    if (!best || distance < best.distance) best = { nx, nz, distance };
  }
  for (const c of nearby) {
    if (!c.active || feetY + 1.8 <= (c.bottom || 0)) continue;
    const height = c.h - feetY;
    if (height < 0.5 || height > 1.5) continue;
    const x = clamp(px, c.minX, c.maxX), z = clamp(pz, c.minZ, c.maxZ);
    consider(px - x, pz - z);
  }
  for (const car of cars) {
    if (Math.abs(feetY - (car.y || 0)) > 1.5) continue;
    const dx = px - car.x, dz = pz - car.z;
    const cos = Math.cos(car.heading), sin = Math.sin(car.heading);
    const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
    const ox = lx - clamp(lx, -car.halfW, car.halfW);
    const oz = lz - clamp(lz, -car.halfL, car.halfL);
    consider(ox * cos + oz * sin, -ox * sin + oz * cos);
  }
  if (!best) return;
  const pull = Math.min(Math.max(0, best.distance - player.radius - 0.02), 2 * dt);
  const resolved = resolveCircleWorld(px - best.nx * pull, pz - best.nz * pull, player.radius, true, null, feetY);
  player.pos.x = resolved.x;
  player.pos.z = resolved.z;
  player.cover = best;
}

function isPlayerTuckedInCover() {
  return !!player.cover && !player.aiming && !state.firing && !(state.muzzleTimer > 0);
}

function playerHitHeight(head = false) {
  if (player.prone) return head ? 0.55 : 0.35;
  if (isPlayerTuckedInCover()) return head ? 0.95 : 0.65;
  if (player.cover) return head ? 1.62 : 1.4;
  if (player.crouching) return head ? 1.35 : 0.85;
  return head ? 1.65 : 1.15;
}

/* Destructible street furniture hit check for cars */
function checkDestructiblePropHit(car) {
  if (!city || !city.destructibleProps || Math.abs(car.speed) < 3.5) return;
  for (let i = 0; i < city.destructibleProps.length; i++) {
    const p = city.destructibleProps[i];
    if (p.broken) continue;
    const dx = p.x - car.x, dz = p.z - car.z;
    if (dx * dx + dz * dz < 2.35 * 2.35) {
      p.broken = true;
      if (p.collider) p.collider.active = false;
      if (p.lampObj) {
        p.lampObj.broken = true;
        if (p.lampObj.glow) p.lampObj.glow.visible = false;
        if (p.lampObj.poolMesh) p.lampObj.poolMesh.visible = false;
      }
      p.mesh.rotation.x = (Math.random() < 0.5 ? 1 : -1) * 1.38;
      p.mesh.rotation.z = rand(-0.6, 0.6);
      p.mesh.position.y = 0.18;
      car.speed *= 0.84;
      player.shake = Math.max(player.shake, 0.32);
      G.sound.crash(0.6);
      triggerGamepadRumble(0.45, 140);
      if (p.kind === 'hydrant') {
        p.geyserTimer = 8.5;
        G.sound.splash();
        spawnParticles(p.x, 0.7, p.z, 0x8ad8ff, 18, 6, 0.7, 10);
      } else {
        spawnParticles(p.x, 0.8, p.z, 0xffcf7a, 10, 4.5, 0.4, 10);
      }
    }
  }
}

function updateUnoccupiedAircraft(dt) {
  for (const v of helis.concat(planes)) {
    if (v.controlled || (v.driver && v.driver !== 'player') || v === activeVehicle) continue;

    const isHeli = v.type === 'heli';
    const groundY = (v.groundY ?? (isHeli ? 0.5 : 2)) + groundHeightAt(v.x, v.z);
    const horizontalSpeed = Math.hypot(v.vx || 0, v.vz || 0);
    if (Math.abs(v.y - groundY) < 0.05 && Math.abs(v.speed || 0) < 0.2 && horizontalSpeed < 0.2) continue;

    if (isHeli) {
      const drag = Math.exp(-dt * 1.6);
      v.vx = (v.vx || 0) * drag;
      v.vz = (v.vz || 0) * drag;
      v.x += v.vx * dt;
      v.z += v.vz * dt;
      v.y = Math.max(groundY, v.y - 5.2 * dt);
      v.verticalSpeed = v.y > groundY ? -5.2 : 0;
      v.speed = Math.hypot(v.vx, v.vz);
      v.rotorPhase = (v.rotorPhase || 0) + dt * (v.y > groundY ? 16 : 6);
      if (v.model.rotorHub) v.model.rotorHub.rotation.y = v.rotorPhase;
      if (v.model.tailRotor) v.model.tailRotor.rotation.x = v.rotorPhase * 1.6;
    } else {
      v.speed = (v.speed || 0) * Math.exp(-dt * 2.2);
      const fx = -Math.sin(v.heading), fz = -Math.cos(v.heading);
      const airLimit = KC.WORLD_LIMIT - 8;
      v.x = clamp(v.x + fx * v.speed * dt, -airLimit, airLimit);
      v.z = clamp(v.z + fz * v.speed * dt, -airLimit, airLimit);
      v.y = Math.max(groundY, v.y - 5 * dt);
      if (v.model.prop) v.model.prop.rotation.z += (5 + v.speed * 1.4) * dt * 6;
    }

    const level = 1 - Math.exp(-dt * 2);
    v.pitch = lerp(v.pitch || 0, 0, level);
    v.roll = lerp(v.roll || 0, 0, level);
    if (v.y <= groundY && Math.abs(v.speed || 0) < 0.2 && Math.hypot(v.vx || 0, v.vz || 0) < 0.2) {
      v.y = groundY;
      v.speed = 0;
      v.vx = 0;
      v.vz = 0;
      v.verticalSpeed = 0;
    }
    v.group.position.set(v.x, v.y, v.z);
    v.group.rotation.order = 'YXZ';
    v.group.rotation.set(v.pitch, v.heading, v.roll);
  }
}

function updateCars(dt) {
  updateUnoccupiedAircraft(dt);
  const px = activeVehicle ? activeVehicle.x : player.pos.x;
  const pz = activeVehicle ? activeVehicle.z : player.pos.z;

  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    if (car.controlled) continue;

    /* Distance cull distant cars (> 165m) */
    const distSq = (car.x - px) * (car.x - px) + (car.z - pz) * (car.z - pz);
    /* The real map is ~3.2 km wide, so vehicles stay visible much further out. */
    const carView = city && city.mapData && city.mapData.real ? 260 : 165;
    car.group.visible = distSq <= carView * carView;
    if (car.wrecked) continue;

    if (car.kind === 'traffic') {
      /* Civilian traffic uses the same probe-and-steer handling as Battlefield
         convoy drivers: look ahead, detour around blockers, and slide along
         walls instead of driving straight through them. */
      let fx = -Math.sin(car.heading), fz = -Math.cos(car.heading);
      const lookX = car.x + fx * 4.4, lookZ = car.z + fz * 4.4;
      let blocked = false;
      for (let j = 0; j < cars.length; j++) {
        if (i === j) continue;
        const other = cars[j];
        if ((other.x - lookX) * (other.x - lookX) + (other.z - lookZ) * (other.z - lookZ) < 3.4 * 3.4) {
          blocked = true;
          break;
        }
      }
      if (!blocked && !activeVehicle && (player.pos.x - lookX) * (player.pos.x - lookX) + (player.pos.z - lookZ) * (player.pos.z - lookZ) < 2.6 * 2.6) {
        blocked = true;
        if (Math.random() < dt * 0.45 && (!state.ambientHornTimer || state.ambientHornTimer <= 0)) {
          G.sound.horn();
          state.ambientHornTimer = 3.2;
        }
      }
      state.ambientHornTimer = Math.max(0, (state.ambientHornTimer || 0) - dt);

      const probeDist = 3.0 + Math.abs(car.speed) * 0.55;
      let targetSpeed = car.trafficSpeed;
      /* Probe at ~7Hz per car (staggered) instead of every frame: 11 whisker
         casts x every traffic car x 60fps is the expensive part. */
      car.probeTimer = (car.probeTimer || 0) - dt;
      if (car.probeTimer <= 0) {
        car.probeTimer = 0.12 + (i % 6) * 0.02;
        let detour = null;
        if (carProbeBlocked(car, car.heading, probeDist)) {
          for (const off of [0.45, -0.45, 0.85, -0.85, 1.3, -1.3, 1.85, -1.85, 2.5, -2.5]) {
            if (!carProbeBlocked(car, wrapAngleRad(car.heading + off), probeDist * 0.7)) { detour = off; break; }
          }
          if (detour === null) detour = 'stop';
        }
        if (detour === null) {
          /* Civilians stepping into the road: brake instead of driving through them */
          const ax = car.x - Math.sin(car.heading) * probeDist * 0.8;
          const az = car.z - Math.cos(car.heading) * probeDist * 0.8;
          for (const ped of peds) {
            if (!ped.alive) continue;
            const dx = ped.group.position.x - ax;
            const dz = ped.group.position.z - az;
            if (dx * dx + dz * dz < 3.2 * 3.2) { detour = 'stop'; break; }
          }
        }
        car.probeDetour = detour;
      }
      if (car.probeDetour === 'stop') {
        targetSpeed = 0;
      } else if (car.probeDetour != null) {
        car.heading = wrapAngleRad(car.heading + clamp(car.probeDetour, -1, 1) * dt * 1.8);
        targetSpeed *= 0.45;
      } else if (blocked) {
        targetSpeed = 0;
      } else {
        /* Drift back into the travel lane after a detour */
        const laneErr = wrapAngleRad((car.laneHeading != null ? car.laneHeading : car.heading) - car.heading);
        car.heading = wrapAngleRad(car.heading + clamp(laneErr, -0.5, 0.5) * dt * 1.1);
      }

      car.speed = lerp(car.speed, targetSpeed, Math.min(1, dt * 6));
      fx = -Math.sin(car.heading);
      fz = -Math.cos(car.heading);
      const nx = car.x + fx * car.speed * dt;
      const nz = car.z + fz * car.speed * dt;
      const res = resolveCircleWorld(nx, nz, 1.22, false, car, groundHeightAt(car.x, car.z));
      if (!res.didHit) {
        car.x = nx;
        car.z = nz;
      } else {
        car.speed *= 0.25;
      }
      const lim = KC.WORLD_LIMIT - 2;
      let wrapped = false;
      if (car.x > lim) { car.x = -lim; wrapped = true; }
      if (car.x < -lim) { car.x = lim; wrapped = true; }
      if (car.z > lim) { car.z = -lim; wrapped = true; }
      if (car.z < -lim) { car.z = lim; wrapped = true; }
      /* Re-based lane after a wrap so the car drives on from the new edge */
      if (wrapped) car.laneHeading = car.heading;
      placeGroundCar(car);
      car.group.rotation.y = car.heading;
      if (car.group.visible) {
        for (const w of car.model.wheels) w.rotation.x += car.speed * dt * 2.5;
      }
    } else if (car.isPolice && state.wanted >= 2 && distSq < 95 * 95 && distSq > 16 * 16) {
      /* Police cruiser actively pursues along clear vector */
      const targetAngle = Math.atan2(-(px - car.x), -(pz - car.z));
      let diff = targetAngle - car.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      car.heading += clamp(diff, -1.6 * dt, 1.6 * dt);
      const fx = -Math.sin(car.heading), fz = -Math.cos(car.heading);
      const nx = car.x + fx * 11 * dt, nz = car.z + fz * 11 * dt;
      if (!collidesCircle(nx, nz, 1.35, false, car)) {
        car.x = nx;
        car.z = nz;
        placeGroundCar(car);
        car.group.rotation.y = car.heading;
      }
    }

    if (car.isPolice && car.model.policeMats && car.group.visible) {
      car.lightPhase += dt * 7;
      const on = Math.sin(car.lightPhase) > 0;
      car.model.policeMats[0].color.setHex(on ? 0xff1f1f : 0x3a0808);
      car.model.policeMats[1].color.setHex(on ? 0x081c3a : 0x2b7bff);
    }
  }
}

/* ============================================================
   NPC Movement & Smart Steering / Whisker Pathfinding
   ============================================================ */
function moveWithCollision(actor, dx, dz, radius = 0.38) {
  const p = actor.group.position;
  const res = resolveCircleWorld(p.x + dx, p.z + dz, radius, true, null, groundHeightAt(p.x, p.z));
  p.x = res.x;
  p.z = res.z;
  return res.didHit;
}

const losRaycaster = new THREE.Raycaster();
function hasLineOfSight(from, to) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const dist = dir.length();
  if (dist < 0.1) return true;
  losRaycaster.set(from, dir.normalize());
  losRaycaster.far = dist - 0.2;
  if (losRaycaster.intersectObjects(city.rayMeshes, false).length) return false;
  /* Vehicles are solid cover; ignore any vehicle the shooter or target is inside/at */
  const hits = losRaycaster.intersectObjects(carHitMeshes, false);
  for (let i = 0; i < hits.length; i++) {
    const car = hits[i].object.userData.car;
    if (!car || car.wrecked && !car.group.visible) continue;
    const hl = car.halfL || 2.4, hw = car.halfW || 1.2;
    const cs = Math.cos(car.heading || 0), sn = Math.sin(car.heading || 0);
    const nearEnd = (p) => {
      const dx = p.x - car.x, dz = p.z - car.z;
      return p.y >= (car.y || 0) - 0.1 && p.y <= (car.y || 0) + 2.6 &&
        Math.abs(dx * cs - dz * sn) < hw && Math.abs(dx * sn + dz * cs) < hl;
    };
    if (nearEnd(from) || nearEnd(to)) continue;
    return false;
  }
  return true;
}

function headingToFace(from, to) {
  const dx = to.x - from.x, dz = to.z - from.z;
  return Math.atan2(-dx, -dz);
}

function animateWalk(model, phase, amount = 1, speedFactor = 1, crouching = false, scared = false) {
  const swing = Math.sin(phase) * 0.62 * amount;
  const crouchThigh = crouching ? 0.72 : 0;
  const crouchKnee = crouching ? -1.18 : 0;
  model.leftLeg.rotation.x = swing + crouchThigh;
  model.rightLeg.rotation.x = -swing + crouchThigh;
  if (model.leftKnee && model.rightKnee) {
    const lBend = Math.max(0, Math.cos(phase - 0.35)) * 0.92 * amount;
    const rBend = Math.max(0, Math.cos(phase + Math.PI - 0.35)) * 0.92 * amount;
    model.leftKnee.rotation.x = -lBend + crouchKnee;
    model.rightKnee.rotation.x = -rBend + crouchKnee;
  }
  if (scared) {
    /* Panicked civilian: hunched forward with arms raised shielding head */
    model.leftArm.rotation.x = 2.15 + Math.sin(phase * 1.4) * 0.25;
    model.rightArm.rotation.x = 2.15 - Math.sin(phase * 1.4) * 0.25;
    if (model.leftForearm) model.leftForearm.rotation.x = 1.1;
    if (model.rightForearm) model.rightForearm.rotation.x = 1.1;
    if (model.torso) model.torso.rotation.x = 0.24;
  } else {
    model.leftArm.rotation.x = -swing * 0.78;
    model.rightArm.rotation.x = swing * 0.78;
    if (model.leftForearm && model.rightForearm) {
      model.leftForearm.rotation.x = 0.22 + Math.max(0, -swing) * 0.52;
      model.rightForearm.rotation.x = 0.22 + Math.max(0, swing) * 0.52;
    }
    if (model.torso) model.torso.rotation.x = amount * 0.08 * speedFactor;
  }
  /* Prop-specific natural arm poses */
  if (model.heldProp === 'coffee' || model.heldProp === 'phone') {
    model.rightArm.rotation.x = 0.45 + Math.sin(phase * 0.5) * 0.08;
    if (model.rightForearm) model.rightForearm.rotation.x = 0.82;
  } else if (model.heldProp === 'sax') {
    model.rightArm.rotation.x = 0.95 + Math.sin(phase * 2.2) * 0.12;
    model.leftArm.rotation.x = 0.85 + Math.cos(phase * 2.2) * 0.1;
    if (model.rightForearm) model.rightForearm.rotation.x = 0.65;
    if (model.leftForearm) model.leftForearm.rotation.x = 0.65;
  } else if (model.heldProp === 'guitar') {
    model.leftArm.rotation.x = 0.72;
    model.rightArm.rotation.x = 0.65 + Math.sin(phase * 4.5) * 0.22;
    if (model.rightForearm) model.rightForearm.rotation.x = 0.55;
  }
  if (model.torso) {
    model.torso.rotation.y = -Math.sin(phase) * 0.11 * amount;
  }
  if (model.head) {
    model.head.rotation.y = Math.sin(phase * 0.45) * 0.14;
  }
  model.group.position.y = groundHeightAt(model.group.position.x, model.group.position.z) + 0.14 - (crouching ? 0.26 : 0) + Math.abs(Math.sin(phase)) * 0.034 * speedFactor;
}

/* ============================================================
   Tactical Combat NPC Animation System (Aim, Cover, Recoil, Flinch, Reload)
   ============================================================ */
function animateTacticalNPC(actor, dt, moving, speedRatio = 1) {
  const m = actor.model;
  if (!m) return;
  const wantCrouch = !!(actor.crouching || actor.aiState === 'in_cover' || actor.aiState === 'reloading');
  const wantAim = (actor.aiState === 'aiming' || actor.aiState === 'firing') ? 1 : 0;
  const reloading = actor.aiState === 'reloading';

  actor.crouchBlend = lerp(actor.crouchBlend || 0, wantCrouch ? 1 : 0, 1 - Math.exp(-dt * 9));
  actor.aimBlend = lerp(actor.aimBlend || 0, wantAim, 1 - Math.exp(-dt * 8.5));
  actor.recoilKick = Math.max(0, (actor.recoilKick || 0) - dt * 6.5);
  actor.flinchTimer = Math.max(0, (actor.flinchTimer || 0) - dt * 3.2);

  const cb = actor.crouchBlend;
  const ab = actor.aimBlend;
  const rk = actor.recoilKick;
  const fl = actor.flinchTimer;
  const breathe = Math.sin(gameTime * 2.5 + (actor.phase || 0)) * 0.015;
  const limpMult = actor.crippled ? 0.65 : 1.0;

  /* 1. Biomechanical Legs: Athletic Stride + Tactical Crouch Knee Flexion */
  const moveAmt = moving ? clamp(speedRatio, 0.2, 1.25) : 0;
  const isSprinting = moving && moveAmt > 1.05 && cb < 0.2 && ab < 0.3;
  const swing = Math.sin(actor.phase || 0) * (isSprinting ? 0.78 : 0.62) * moveAmt * limpMult;
  m.leftLeg.rotation.x = swing + cb * 0.85;
  m.rightLeg.rotation.x = -swing + cb * 0.78;
  if (m.leftKnee && m.rightKnee) {
    const lBend = Math.max(0, Math.cos((actor.phase || 0) - 0.35)) * (isSprinting ? 1.15 : 0.92) * moveAmt;
    const rBend = Math.max(0, Math.cos((actor.phase || 0) + Math.PI - 0.35)) * (isSprinting ? 1.15 : 0.92) * moveAmt;
    m.leftKnee.rotation.x = -lBend - cb * 1.32;
    m.rightKnee.rotation.x = -rBend - cb * 1.25;
  }

  /* 2. Unified Upper Body (Torso + Plate Carrier + Helmet + Arms + Rifle move cohesively!) */
  const upper = m.upperBody || m.torso;
  if (upper) {
    const sprintLean = moving ? (isSprinting ? 0.24 : 0.12) * moveAmt : 0;
    upper.rotation.order = 'YXZ';
    upper.rotation.x = sprintLean + cb * 0.22 - fl * 0.34 - rk * 0.08 + breathe * 0.4;
    upper.rotation.y = lerp(-Math.sin(actor.phase || 0) * 0.08 * moveAmt, 0.24, ab) + fl * 0.22;
    upper.position.y = (m.upperBody ? 0.80 : 1.19) + breathe * 0.4;
  }

  /* 3. Chest/Shoulder-Anchored Rifle & Two-Handed Soldier Arm Poses
     (Low-Ready Patrol -> High-Chest Sprint -> Shouldered Level Combat Aim -> Reload!) */
  const gaitBob = Math.cos((actor.phase || 0) * 2) * 0.014 * moveAmt;
  const isRifle = m.heldProp === 'rifle';
  let wx = 0.09, wy = 0.34 + gaitBob, wz = -0.28;
  let wrx = -0.32, wry = 0.52, wrz = -0.14;

  let rShX = 0.48, rShY = -0.20, rShZ = 0.08, rElX = 0.92;
  let lShX = 0.54, lShY = 0.58, lShZ = -0.05, lElX = 0.88;

  if (reloading) {
    const relCycle = Math.sin((actor.reloadTimer || 0) * 5.2);
    wx = 0.08; wy = 0.38; wz = -0.29;
    wrx = 0.24; wry = 0.58; wrz = 0.36;
    rShX = 0.65; rShY = -0.22; rElX = 0.85;
    lShX = 0.34 + relCycle * 0.45; lShY = 0.42 + relCycle * 0.20; lElX = 0.72 + relCycle * 0.35;
  } else {
    /* Low-Ready vs Tactical Sprint carry */
    const lowWx = isSprinting ? 0.03 : (isRifle ? 0.09 : 0.15);
    const lowWy = (isSprinting ? 0.36 : 0.34) + gaitBob;
    const lowWz = isSprinting ? -0.26 : -0.28;
    const lowWrx = isSprinting ? (-0.15 + Math.sin(actor.phase || 0) * 0.05) : (isRifle ? -0.32 : -0.38);
    const lowWry = isSprinting ? (0.76 + Math.sin(actor.phase || 0) * 0.09) : (isRifle ? 0.52 : 0.18);
    const lowWrz = isSprinting ? -0.24 : -0.14;

    /* Shouldered Combat Aim: rifle tucked in right shoulder pocket, barrel DEAD LEVEL at target! */
    const aimWx = isRifle ? 0.16 : 0.08;
    const aimWy = 0.49;
    const aimWz = (isRifle ? -0.32 : -0.43) + rk * 0.055;
    const aimWrx = rk * 0.14 - fl * 0.28;
    const aimWry = isRifle ? -0.18 : -0.05;
    const aimWrz = 0;

    wx = lerp(lowWx, aimWx, ab);
    wy = lerp(lowWy, aimWy, ab);
    wz = lerp(lowWz, aimWz, ab);
    wrx = lerp(lowWrx, aimWrx, ab);
    wry = lerp(lowWry, aimWry, ab);
    wrz = lerp(lowWrz, aimWrz, ab);

    const lowRShX = isSprinting ? (0.52 + Math.sin(actor.phase || 0) * 0.18) : 0.48;
    const lowLShX = isSprinting ? (0.58 - Math.sin(actor.phase || 0) * 0.18) : 0.54;
    const aimRShX = (isRifle ? 0.88 : 1.24) + rk * 0.12 - fl * 0.32;
    const aimLShX = (isRifle ? 0.96 : 1.22) + rk * 0.08 - fl * 0.25;

    rShX = lerp(lowRShX, aimRShX, ab);
    rShY = lerp(isSprinting ? -0.18 : -0.14, isRifle ? -0.14 : -0.12, ab);
    rShZ = lerp(-0.05, -0.06, ab);
    rElX = lerp(isSprinting ? 1.02 : 0.90, isRifle ? 0.72 : 0.24, ab);

    lShX = lerp(lowLShX, aimLShX, ab);
    lShY = lerp(isSprinting ? 0.42 : 0.38, isRifle ? 0.38 : 0.20, ab);
    lShZ = lerp(0.08, 0.08, ab);
    lElX = lerp(isSprinting ? 0.96 : 0.86, isRifle ? 0.58 : 0.26, ab);
  }

  m.rightArm.rotation.set(rShX, rShY, rShZ);
  if (m.rightForearm) m.rightForearm.rotation.x = rElX;
  m.leftArm.rotation.set(lShX, lShY, lShZ);
  if (m.leftForearm) m.leftForearm.rotation.x = lElX;

  if (m.weaponAnchor) {
    m.weaponAnchor.position.set(wx, wy, wz);
    m.weaponAnchor.rotation.order = 'YXZ';
    m.weaponAnchor.rotation.set(wrx, wry, wrz);
  }

  /* 4. Head Vigilant Scan on Patrol -> Cheek-Weld Focus When Aiming */
  if (m.head) {
    const scanY = Math.sin(gameTime * 1.1 + (actor.phase || 0)) * 0.24;
    m.head.rotation.y = lerp(scanY, -0.20, ab);
    m.head.rotation.x = lerp(0, 0.06, ab) - fl * 0.28 - rk * 0.06;
    m.head.rotation.z = lerp(0, -0.08, ab);
  }
  const limpBob = actor.crippled && moving ? Math.sin((actor.phase || 0) * 0.5) * 0.05 : 0;
  m.group.position.y = groundHeightAt(m.group.position.x, m.group.position.z) + 0.14 - cb * 0.34 + Math.abs(Math.sin(actor.phase || 0)) * 0.032 * moveAmt + limpBob;
}

/* Find tactical cover tucked behind corners/barriers/vehicles with anti-stack reservation & advance/flank modes */
function findCoverPosition(actor, threatX, threatZ, opts = {}) {
  if (!city) return null;
  const pos = actor.group ? actor.group.position : actor;
  const mode = opts.mode || 'defend';
  const flankSign = opts.flankSign || actor.flankSign || 1;
  const maxSearch = opts.maxSearch || 28;
  const mates = opts.teammates || (actor.type === 'ally' ? (typeof allies !== 'undefined' ? allies : []) : (typeof thugs !== 'undefined' ? thugs : []));
  const nearby = city.getNearbyColliders(pos.x, pos.z, maxSearch);
  const curThreatDist = Math.hypot(pos.x - threatX, pos.z - threatZ);
  const toThreatX = (threatX - pos.x) / Math.max(0.01, curThreatDist);
  const toThreatZ = (threatZ - pos.z) / Math.max(0.01, curThreatDist);
  const worldLim = (typeof KC !== 'undefined' && KC.WORLD_LIMIT) ? KC.WORLD_LIMIT : 260;

  let best = null, bestScore = 1e9;

  const isReserved = (cx, cz) => {
    for (let m = 0; m < mates.length; m++) {
      const other = mates[m];
      if (!other || other === actor || other.alive === false) continue;
      if (other.coverPos && Math.hypot(other.coverPos.x - cx, other.coverPos.z - cz) < 2.4) return true;
      const op = other.group ? other.group.position : other;
      if (Math.hypot(op.x - cx, op.z - cz) < 2.0) return true;
    }
    return false;
  };

  const evaluateCandidate = (cx, cz, extraPenalty = 0) => {
    if (Math.abs(cx) > worldLim - 10 || Math.abs(cz) > worldLim - 10) return;
    if (G && G.gameMode === 'bf' && cx < -134) return;
    if (collidesCircle(cx, cz, 0.45, false)) return;
    const distFromActor = dist2(pos.x, pos.z, cx, cz);
    if (distFromActor > maxSearch + 2) return;
    const candThreatDist = Math.hypot(cx - threatX, cz - threatZ);
    const blocked = typeof hasLineOfSight === 'function'
      ? !hasLineOfSight(new THREE.Vector3(cx, 1.05, cz), new THREE.Vector3(threatX, 1.45, threatZ))
      : true;
    const reservedPenalty = isReserved(cx, cz) ? 35 : 0;

    let score;
    if (mode === 'advance') {
      const gained = curThreatDist - candThreatDist;
      const forwardTerm = gained >= 1.5 ? -Math.min(18, gained) * 1.15 : 22;
      const tooClosePenalty = candThreatDist < 8 ? 30 : 0;
      score = distFromActor * 0.45 + forwardTerm + tooClosePenalty + (blocked ? 0 : 12) + reservedPenalty + extraPenalty;
    } else if (mode === 'flank') {
      const stepX = cx - pos.x, stepZ = cz - pos.z;
      const lateral = stepX * (-toThreatZ) + stepZ * toThreatX;
      const flankMatch = lateral * flankSign > 2.5 ? -Math.min(16, Math.abs(lateral)) : 18;
      const rangePenalty = (candThreatDist < 9 || candThreatDist > 42) ? 20 : 0;
      score = distFromActor * 0.4 + flankMatch + rangePenalty + (blocked ? 0 : 12) + reservedPenalty + extraPenalty;
    } else {
      score = distFromActor + (blocked ? 0 : 22) + reservedPenalty + extraPenalty;
    }

    if (score < bestScore) {
      bestScore = score;
      best = { x: cx, z: cz, blocked };
    }
  };

  for (let i = 0; i < nearby.length; i++) {
    const c = nearby[i];
    if (!c.active || c.tag === 'zone') continue;
    const dx = c.x - threatX, dz = c.z - threatZ;
    const dLen = Math.hypot(dx, dz);
    if (dLen < 3.5) continue;
    const nx = dx / dLen, nz = dz / dLen;
    const sideX = -nz, sideZ = nx;
    const halfSpan = Math.min(c.w, c.d) * 0.36;
    const baseX = c.x + nx * (c.w * 0.5 + 1.0);
    const baseZ = c.z + nz * (c.d * 0.5 + 1.0);
    evaluateCandidate(baseX, baseZ, 0);
    if (halfSpan >= 0.45) {
      evaluateCandidate(baseX + sideX * halfSpan, baseZ + sideZ * halfSpan, 1.5);
      evaluateCandidate(baseX - sideX * halfSpan, baseZ - sideZ * halfSpan, 1.5);
    }
  }

  /* Parked vehicles also serve as hard cover */
  if (typeof cars !== 'undefined') {
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (car.controlled || Math.abs(car.speed) > 1.5) continue;
      if (dist2(pos.x, pos.z, car.x, car.z) > maxSearch) continue;
      const dx = car.x - threatX, dz = car.z - threatZ;
      const dLen = Math.max(1, Math.hypot(dx, dz));
      evaluateCandidate(car.x + (dx / dLen) * 2.5, car.z + (dz / dLen) * 2.5, 4);
    }
  }
  return best;
}

/* Suppress targeted team near impact so exposed troops duck & sprint to hard cover without friendly fire */
function suppressTeamNear(targetTeam, ix, iz, threatX, threatZ, radius = 8.5) {
  const lists = targetTeam === 'player'
    ? [typeof allies !== 'undefined' ? allies : []]
    : [typeof thugs !== 'undefined' ? thugs : [], (G && G.gameMode !== 'bf' && typeof cops !== 'undefined') ? cops : []];
  for (const list of lists) {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a || !a.alive) continue;
      const pos = a.group ? a.group.position : a;
      const d = dist2(pos.x, pos.z, ix, iz);
      if (d < radius) {
        a.suppressedTimer = Math.max(a.suppressedTimer || 0, 2.4);
        a.flinchTimer = Math.max(a.flinchTimer || 0, 0.35);
        if (a.aiState !== 'seeking_cover' && a.aiState !== 'in_cover' && a.aiState !== 'reloading') {
          const cov = findCoverPosition(a, threatX, threatZ, { mode: 'defend', teammates: list });
          if (cov) {
            a.coverPos = cov;
            a.aiState = 'seeking_cover';
            a.stateTimer = 3.2;
          } else {
            a.crouching = true;
          }
        }
      }
    }
  }
  if (targetTeam === 'player' && typeof player !== 'undefined' && G && G.mode === 'playing' && !activeVehicle) {
    if (dist2(player.pos.x, player.pos.z, ix, iz) < 5.5) {
      player.shake = Math.max(player.shake || 0, 0.28);
    }
  }
}

function suppressNearbyHostiles(ix, iz, threatX, threatZ, radius = 9.5) {
  suppressTeamNear('enemy', ix, iz, threatX, threatZ, radius);
}

/* ---------------- Pedestrians with Intersection Turns, Social Groups & Proximity Recycling ---------------- */
function pedHeading(axis, dir) {
  if (axis === 'v') return dir > 0 ? Math.PI : 0;
  return dir > 0 ? -Math.PI / 2 : Math.PI / 2;
}

/* True on maps that ship real sidewalk data (Downtown Kansas City). */
function hasRealWalkSpots() {
  return !!(city && city.mapData && city.mapData.real && city.pedSpots && city.pedSpots.length);
}

/* Pick a real sidewalk spot near a reference point, preferring 20-90 m away. */
function pickWalkSpotNear(x, z, minD = 1, maxD = 1e9) {
  const spots = city.pedSpots;
  for (let i = 0; i < 24; i++) {
    const spot = spots[Math.floor(Math.random() * spots.length)];
    if (!spot) break;
    const d = dist2(spot.x, spot.z, x, z);
    if (d >= minD && d <= maxD) return { x: spot.x, z: spot.z };
  }
  const fallback = spots[Math.floor(Math.random() * spots.length)];
  return fallback ? { x: fallback.x, z: fallback.z } : { x, z };
}

const INNER_ROAD_LINES = [-64, -18, 28, 74];

function spawnStorefrontNpcs() {
  /* Storefront patrons are authored against the legacy city grid; on the real
     Downtown KC map they are replaced by pedestrians on actual sidewalks. */
  if (hasRealWalkSpots()) return;
  /* Notable Kansas City business storefront patrons, diners, commuters & jazz buskers */
  const spots = [
    /* Power & Light / Midland Theatre / Charlie Hustle */
    { x: 11.5, z: 9.5, heading: 0.7, role: 'fan', prop: 'coffee' },
    { x: 12.6, z: 10.4, heading: -2.3, role: 'hipster', prop: 'phone' },
    { x: 24.5, z: 16.2, heading: 0.4, role: 'office', prop: 'briefcase' },
    { x: 25.6, z: 16.8, heading: -2.6, role: 'shopper', prop: 'bag' },
    { x: -5.5, z: 16.5, heading: 0.2, role: 'musician', prop: 'sax' },
    /* H&R Block World HQ & Downtown Main St Streetcar Stop */
    { x: -11.4, z: 15.5, heading: 1.57, role: 'office', prop: 'coffee' },
    { x: -11.4, z: 17.2, heading: 1.57, role: 'citizen', prop: 'phone' },
    { x: -11.4, z: -29.5, heading: 1.57, role: 'office', prop: 'briefcase' },
    /* 18th & Vine: Arthur Bryant's BBQ, Gates Bar-B-Q & The Blue Room Jazz */
    { x: 93.5, z: 66.5, heading: 3.14, role: 'bbq', prop: 'coffee' },
    { x: 95.0, z: 66.5, heading: -1.2, role: 'fan', prop: 'bag' },
    { x: 108.5, z: 54.5, heading: 0, role: 'musician', prop: 'sax' },
    { x: 110.0, z: 55.2, heading: -1.8, role: 'hipster', prop: 'phone' },
    /* East Crossroads: The Roasterie KC, Green Lady Lounge, Town Topic 24H & Up-Down Arcade */
    { x: 131.5, z: -26.5, heading: 2.4, role: 'hipster', prop: 'coffee' },
    { x: 132.8, z: -25.8, heading: -0.8, role: 'office', prop: 'coffee' },
    { x: 148.5, z: -12.5, heading: 1.5, role: 'musician', prop: 'guitar' },
    { x: 147.2, z: -11.8, heading: -1.5, role: 'citizen', prop: 'phone' },
    /* Westport: Joe's KC Gas Station BBQ & Kelly's Westport Inn */
    { x: -38.5, z: 66.5, heading: 0.5, role: 'bbq', prop: 'bag' },
    { x: -37.2, z: 67.2, heading: -2.4, role: 'fan', prop: 'coffee' },
    { x: -24.5, z: 54.5, heading: 0.9, role: 'hipster', prop: 'phone' },
    /* Crown Center: Hallmark Cards HQ & Jack Stack BBQ */
    { x: 54.5, z: 98.5, heading: 0.3, role: 'shopper', prop: 'bag' },
    { x: 55.8, z: 99.0, heading: -2.5, role: 'office', prop: 'briefcase' },
    /* West Bottoms: Boulevard Brewing Co. */
    { x: -93.5, z: -26.5, heading: 0.6, role: 'worker', prop: 'coffee' },
    /* Country Club Plaza: Winstead's Diner */
    { x: -35.5, z: 168.5, heading: 2.8, role: 'shopper', prop: 'bag' },
    { x: -34.2, z: 169.0, heading: -0.5, role: 'citizen', prop: 'coffee' }
  ];

  for (const s of spots) {
    if (collidesCircle(s.x, s.z, 0.32)) continue;
    const model = makePerson({ type: 'ped', role: s.role, prop: s.prop });
    model.group.position.set(s.x, groundHeightAt(s.x, s.z) + 0.14, s.z);
    model.group.rotation.y = s.heading;
    scene.add(model.group);
    const ped = {
      type: 'ped', kind: 'ped', alive: true, hp: 30, model, group: model.group,
      axis: 'v', line: 28, side: 1, dir: 1, heading: s.heading,
      speed: 1.2, scared: 0, fleeX: 0, fleeZ: 0, turnCooldown: 0,
      phase: rand(0, 10), stationary: true, homeX: s.x, homeZ: s.z, baseHeading: s.heading
    };
    addCharacterTargets(ped);
    peds.push(ped);
  }
}

function spawnPeds(count = 82) {
  const real = hasRealWalkSpots();
  const focus = player.pos;
  for (let i = 0; i < count; i++) {
    let x, z, axis = 'v', line = 0, side = 1, dir = Math.random() < 0.5 ? 1 : -1, heading;
    if (real) {
      /* Real Downtown KC: spawn on actual sidewalks near the player. */
      const spot = pickWalkSpotNear(focus.x, focus.z, 0, 320);
      x = spot.x; z = spot.z;
      heading = rand(0, Math.PI * 2);
    } else {
      const innerBias = i < count * 0.68;
      axis = Math.random() < 0.5 ? 'v' : 'h';
      line = innerBias ? KC.pick(INNER_ROAD_LINES) : KC.pick(KC.ROAD_LINES);
      side = Math.random() < 0.5 ? 1 : -1;
      const along = innerBias ? rand(-95, 105) : rand(-170, 170);
      const offset = 5.75 + rand(-0.35, 0.35);
      x = axis === 'v' ? line + side * offset : along;
      z = axis === 'v' ? along : line + side * offset;
      heading = pedHeading(axis, dir);
    }
    if (collidesCircle(x, z, 0.35)) continue;
    const model = makePerson({ type: 'ped' });
    model.group.position.set(x, groundHeightAt(x, z) + 0.14, z);
    model.group.rotation.y = heading;
    scene.add(model.group);
    const ped = {
      type: 'ped', kind: 'ped', alive: true, hp: 30, model, group: model.group,
      axis, line, side, dir, heading, speed: rand(1.05, 1.65), scared: 0,
      fleeX: 0, fleeZ: 0, turnCooldown: 0, phase: rand(0, 10), stationary: false,
      realWalk: real
    };
    addCharacterTargets(ped);
    peds.push(ped);
  }
  spawnStorefrontNpcs();
}

/* Recycle distant roaming pedestrians back onto a sidewalk 32m-92m from the player */
function recyclePedNearPlayer(p, px, pz) {
  if (hasRealWalkSpots()) {
    const spot = pickWalkSpotNear(px, pz, 26, 96);
    p.scared = 0;
    p.heading = rand(0, Math.PI * 2);
    p.group.position.set(spot.x, groundHeightAt(spot.x, spot.z) + 0.14, spot.z);
    p.group.rotation.y = p.heading;
    p.group.visible = true;
    return;
  }
  for (let attempt = 0; attempt < 10; attempt++) {
    const axis = Math.random() < 0.5 ? 'v' : 'h';
    /* Pick a road line within 85m of the player's transverse coordinate */
    const refCoord = axis === 'v' ? px : pz;
    let bestLines = KC.ROAD_LINES.filter((l) => Math.abs(l - refCoord) < 88);
    if (!bestLines.length) bestLines = KC.ROAD_LINES;
    const line = KC.pick(bestLines);
    const side = Math.random() < 0.5 ? 1 : -1;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const alongBase = axis === 'v' ? pz : px;
    const alongOffset = (Math.random() < 0.5 ? 1 : -1) * rand(28, 86);
    const along = clamp(alongBase + alongOffset, -KC.WORLD_LIMIT + 10, KC.WORLD_LIMIT - 10);
    const x = axis === 'v' ? line + side * 5.75 : along;
    const z = axis === 'v' ? along : line + side * 5.75;
    const d = dist2(x, z, px, pz);
    if (d < 24 || d > 105) continue;
    if (collidesCircle(x, z, 0.36)) continue;
    p.axis = axis;
    p.line = line;
    p.side = side;
    p.dir = dir;
    p.heading = pedHeading(axis, dir);
    p.scared = 0;
    p.group.position.set(x, 0.14, z);
    p.group.rotation.y = p.heading;
    p.group.visible = true;
    return;
  }
}

function updatePeds(dt) {
  const px = activeVehicle ? activeVehicle.x : player.pos.x;
  const pz = activeVehicle ? activeVehicle.z : player.pos.z;

  for (let i = peds.length - 1; i >= 0; i--) {
    const p = peds[i];
    if (!p.alive) { peds.splice(i, 1); continue; }
    const pos = p.group.position;
    const distSq = (pos.x - px) * (pos.x - px) + (pos.z - pz) * (pos.z - pz);

    /* Recycle roaming pedestrians that drift >128m away back into a 30m-90m ring around the player */
    const recycleR = city && city.mapData && city.mapData.real ? 300 : 128;
    if (!p.stationary && G.mode === 'playing' && distSq > recycleR * recycleR) {
      recyclePedNearPlayer(p, px, pz);
      continue;
    }

    /* Distance cull distant pedestrians (> 150m) */
    /* Crowd draw distance is deliberately shorter than the scenery: 24 meshes per
       pedestrian makes them the biggest per-actor cost on the real map. */
    const pedView = city && city.mapData && city.mapData.real ? 130 : 150;
    p.group.visible = distSq <= pedView * pedView;
    /* The real map is ~3.2 km across, so distant peds stay simulated and simply
       stop being drawn rather than being frozen mid-stride. */
    if (distSq > (city && city.mapData && city.mapData.real ? 260 * 260 : 165 * 165)) continue;

    p.turnCooldown = Math.max(0, p.turnCooldown - dt);

    if (p.scared > 0) {
      /* Directional flee away from danger source + obstacle steering */
      p.scared -= dt;
      let fx = pos.x - p.fleeX, fz = pos.z - p.fleeZ;
      const fl = Math.hypot(fx, fz) || 1;
      fx /= fl; fz /= fl;
      const spd = 4.6;
      const blocked = moveWithCollision(p, fx * spd * dt, fz * spd * dt, 0.36);
      if (blocked) {
        /* Steer 90 degrees around obstacle */
        moveWithCollision(p, -fz * spd * dt, fx * spd * dt, 0.36);
      }
      p.heading = Math.atan2(-fx, -fz);
      p.group.rotation.y = lerp(p.group.rotation.y, p.heading, Math.min(1, dt * 10));
      p.phase += dt * 11;
      animateWalk(p.model, p.phase, 1.3, spd / 1.2, false, true);
      p.model.leftArm.rotation.x = 2.5 + Math.sin(p.phase * 2) * 0.3;
      p.model.rightArm.rotation.x = 2.5 + Math.cos(p.phase * 2) * 0.3;
      continue;
    }

    /* Stationary storefront patrons, diners & street performers */
    if (p.stationary) {
      p.phase += dt * 2.4;
      animateWalk(p.model, p.phase, 0.14, 0.25);
      p.group.rotation.y = p.baseHeading + Math.sin(p.phase * 0.45) * 0.22;
      /* Head tracking toward nearby player (social awareness) */
      if (p.model.head) {
        const dx = px - pos.x, dz = pz - pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 11 && d > 0.5) {
          const targetYaw = Math.atan2(-dx, -dz) - p.group.rotation.y;
          p.model.head.rotation.y = lerp(p.model.head.rotation.y, clamp(targetYaw, -0.9, 0.9), 1 - Math.exp(-dt * 3));
        } else {
          p.model.head.rotation.y = lerp(p.model.head.rotation.y, Math.sin(p.phase * 0.8) * 0.28, 1 - Math.exp(-dt * 2));
        }
      }
      if (p.model.heldProp !== 'sax' && p.model.heldProp !== 'guitar') {
        /* Social conversación hand gesture */
        p.model.leftArm.rotation.x = 0.25 + Math.max(0, Math.sin(p.phase * 1.3)) * 0.45;
        if (p.model.leftForearm) p.model.leftForearm.rotation.x = 0.55;
      }
      /* Wave when player is close */
      if (dist2(pos.x, pos.z, px, pz) < 5 && p.model.rightArm) {
        p.model.rightArm.rotation.x = -1.2 + Math.sin(p.phase * 4) * 0.4;
        if (p.model.rightForearm) p.model.rightForearm.rotation.x = 0.6;
      }
      /* Occasional chat bubble for storefront patrons */
      p.talkTimer = (p.talkTimer || 0) - dt;
      if (p.talkTimer <= 0 && pedBubbles.length < 8) {
        let partner = null;
        for (const q of peds) {
          if (q === p || !q.stationary || !q.alive) continue;
          if (dist2(pos.x, pos.z, q.group.position.x, q.group.position.z) < 3.6) { partner = q; break; }
        }
        const phrases = ['Hey!', 'Nice day.', 'Go Chiefs!', 'BBQ?', 'See ya.', 'Welcome to KC.', 'Watch it!', 'Howdy partner.', 'Good game.', 'Go Royals!'];
        if (partner) {
          spawnPedBubble(p, KC.pick(phrases));
          if (Math.random() < 0.7) spawnPedBubble(partner, KC.pick(phrases));
          p.talkTimer = rand(8, 16);
          partner.talkTimer = rand(8, 16);
        } else if (dist2(pos.x, pos.z, px, pz) < 16) {
          spawnPedBubble(p, KC.pick(phrases));
          p.talkTimer = rand(6, 14);
        } else {
          p.talkTimer = rand(10, 18);
        }
      }
      continue;
    }

    /* Normal sidewalk navigation with intersection turns & traffic waits */
    let speed = p.speed;
    const alongCoord = p.axis === 'v' ? pos.z : pos.x;

    /* At road intersections: check for oncoming cars or randomly turn 90 degrees onto cross street */
    for (let r = 0; r < KC.ROAD_LINES.length; r++) {
      const rl = KC.ROAD_LINES[r];
      const dLine = Math.abs(alongCoord - rl);
      if (dLine < 6.4 && dLine > 4.9) {
        /* Check if a moving car is passing through this intersection */
        for (let c = 0; c < cars.length; c++) {
          const car = cars[c];
          if (Math.abs(car.speed) > 1.5 && dist2(pos.x, pos.z, car.x, car.z) < 8.5) {
            speed = 0;
            break;
          }
        }
        /* 35% chance to turn onto the cross-street sidewalk */
        if (speed > 0 && p.turnCooldown <= 0 && Math.random() < 0.35) {
          p.turnCooldown = 6.0;
          p.axis = p.axis === 'v' ? 'h' : 'v';
          p.line = rl;
          p.side = Math.random() < 0.5 ? 1 : -1;
          p.dir = Math.random() < 0.5 ? 1 : -1;
          p.heading = pedHeading(p.axis, p.dir);
        }
        break;
      }
    }

    if (speed > 0) {
      let vx = 0, vz = 0;
      const targetSide = p.line + p.side * 5.75;
      if (p.axis === 'v') {
        vz = p.dir * speed;
        vx = clamp((targetSide - pos.x) * 2.5, -1.5, 1.5);
      } else {
        vx = p.dir * speed;
        vz = clamp((targetSide - pos.z) * 2.5, -1.5, 1.5);
      }
      /* Separation from player & other peds */
      const dPlayer = dist2(pos.x, pos.z, px, pz);
      if (dPlayer < 1.6 && dPlayer > 0.01) {
        vx += ((pos.x - px) / dPlayer) * 1.4;
        vz += ((pos.z - pz) / dPlayer) * 1.4;
      }
      moveWithCollision(p, vx * dt, vz * dt, 0.35);
      const lim = KC.WORLD_LIMIT - 4;
      if (pos.z > lim || pos.z < -lim || pos.x > lim || pos.x < -lim) {
        p.dir *= -1;
      }
      p.heading = Math.atan2(-vx, -vz);
      p.group.rotation.y = lerp(p.group.rotation.y, p.heading, Math.min(1, dt * 8));
      p.phase += dt * 5.5 * speed;
      animateWalk(p.model, p.phase, 1, speed / 1.2);
    } else {
      animateWalk(p.model, p.phase, 0.08, 0.1);
    }
  }
}

function spawnPedBubble(ped, text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(12,10,14,0.85)';
  ctx.fillRect(6, 6, 244, 84);
  ctx.strokeStyle = 'rgba(242,232,213,0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(6, 6, 244, 84);
  ctx.fillStyle = '#f2e8d5';
  ctx.font = 'bold 26px Rajdhani, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 48);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.2, 0.8, 1);
  sprite.position.set(ped.group.position.x, 2.35, ped.group.position.z);
  scene.add(sprite);
  const bubble = { sprite, mat, tex, life: 3.2, ped };
  pedBubbles.push(bubble);
  ped.bubble = bubble;
}

const vendorBubbles = [];
function updateVendorBubbles(dt) {
  if (!city || !city.vendorCarts) return;
  const px = activeVehicle ? activeVehicle.x : player.pos.x;
  const pz = activeVehicle ? activeVehicle.z : player.pos.z;
  for (const c of city.vendorCarts) {
    c.talkTimer = (c.talkTimer || 0) - dt;
    if (c.talkTimer <= 0 && dist2(c.x, c.z, px, pz) < 14 && vendorBubbles.length < 4) {
      const phrases = ['Fresh BBQ!', 'Cold brew here!', 'Hot ribs!', 'Best in town!', 'Come get it!'];
      const canvas = document.createElement('canvas');
      canvas.width = 256; canvas.height = 80;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'rgba(12,10,14,0.85)';
      ctx.fillRect(6, 6, 244, 68);
      ctx.strokeStyle = 'rgba(87,230,194,0.5)';
      ctx.lineWidth = 2;
      ctx.strokeRect(6, 6, 244, 68);
      ctx.fillStyle = '#57e6c2';
      ctx.font = 'bold 24px Rajdhani, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(KC.pick(phrases), 128, 40);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.set(2.4, 0.75, 1);
      sprite.position.set(c.x, 2.6, c.z);
      scene.add(sprite);
      vendorBubbles.push({ sprite, mat, tex, life: 2.8 });
      c.talkTimer = rand(5, 10);
    }
  }
  for (let i = vendorBubbles.length - 1; i >= 0; i--) {
    const b = vendorBubbles[i];
    b.life -= dt;
    if (b.life <= 0) {
      scene.remove(b.sprite); b.mat.dispose(); b.tex.dispose(); vendorBubbles.splice(i, 1); continue;
    }
    b.mat.opacity = Math.min(1, b.life * 1.6);
  }
}

function updatePedBubbles(dt) {
  for (let i = pedBubbles.length - 1; i >= 0; i--) {
    const b = pedBubbles[i];
    b.life -= dt;
    if (b.life <= 0 || !b.ped.alive) {
      scene.remove(b.sprite);
      b.mat.dispose();
      b.tex.dispose();
      pedBubbles.splice(i, 1);
      if (b.ped.bubble === b) b.ped.bubble = null;
      continue;
    }
    const pos = b.ped.group.position;
    b.sprite.position.set(pos.x, 2.35 + Math.sin((3.2 - b.life) * 2) * 0.06, pos.z);
    b.mat.opacity = Math.min(1, b.life * 1.6);
  }
}

function scarePeds(x, z, radius = 26) {
  for (const p of peds) {
    if (p.alive && dist2(p.group.position.x, p.group.position.z, x, z) < radius) {
      p.scared = rand(4.5, 8.5);
      p.fleeX = x;
      p.fleeZ = z;
    }
  }
}

/* ============================================================
   Hostiles (Cops / Thugs) with Whisker Pathing & Tactical Cover
   ============================================================ */
function makeHostile(type, x, z, extra = {}) {
  const model = makePerson({ type, ...extra });
  model.group.position.set(x, 0.14, z);
  scene.add(model.group);
  const actor = {
    type, kind: type, alive: true, model, group: model.group,
    hp: 100,
    maxHp: 100,
    speed: type === 'cop' ? 3.25 : (extra.military ? 3.55 : 3.35),
    fireTimer: rand(0.5, 1.1),
    shootCooldown: type === 'cop' ? rand(0.32, 0.45) : (extra.military ? rand(0.22, 0.34) : rand(0.35, 0.5)),
    damage: type === 'cop' ? 18 : (extra.military ? 22 : 16),
    accuracy: type === 'cop' ? 0.56 : (extra.military ? 0.60 : 0.48),
    phase: rand(0, 10),
    losTimer: 0,
    hasLos: false,
    crouching: false,
    aiState: 'patrol',
    aimTimer: 0,
    stateTimer: 0,
    coverPos: null,
    magAmmo: extra.military ? 15 : 10,
    burstLeft: 0,
    reloadTimer: 0,
    crouchBlend: 0,
    aimBlend: 0,
    recoilKick: 0,
    flinchTimer: 0,
    suppressedTimer: 0,
    bleeding: 0,
    crippled: false,
    strafe: Math.random() < 0.5 ? 1 : -1,
    strafeTimer: rand(1.5, 3.5),
    ...extra
  };
  actor.heading = headingToFace(actor.group.position, player.pos);
  actor.group.rotation.y = actor.heading;
  addCharacterTargets(actor);
  /* Uniformed infiltrators are named like a military element, not like street
     criminals; the call-sign list below is the free-roam gang pool. */
  actor.tag = extra.military ? KC.pick(HOSTILE_MILITARY_TAGS) : KC.pick(PLAYER_TAGS);
  if (type === 'cop') { cops.push(actor); ensureTag(actor, 'POLICE', '#65b8ff', 2.0); }
  else { thugs.push(actor); ensureTag(actor, actor.tag, '#ff3b3b', 2.0); }
  return actor;
}

function findClearSpotNear(cx, cz, minR = 3, maxR = 14) {
  for (let i = 0; i < 24; i++) {
    const a = rand(0, Math.PI * 2);
    const r = rand(minR, maxR);
    const px = clamp(cx + Math.cos(a) * r, -KC.WORLD_LIMIT + 10, KC.WORLD_LIMIT - 10);
    const pz = clamp(cz + Math.sin(a) * r, -KC.WORLD_LIMIT + 10, KC.WORLD_LIMIT - 10);
    if (G.gameMode === 'bf' && px < -134) continue; /* keep infantry out of deep river */
    if (!collidesCircle(px, pz, 0.55)) return { x: px, z: pz };
  }
  return { x: cx, z: cz };
}

function makeAlly(x, z, opts = {}) {
  /* militia: armed civil-defence volunteers — same skeleton as a soldier, street
     clothes instead of camouflage and plate carriers. */
  const model = makePerson({
    type: 'ally',
    military: true,
    militia: opts.militia === true,
    team: PLAYER_TEAM
  });
  model.group.position.set(x, 0.14, z);
  scene.add(model.group);
  const ally = {
    type: 'ally', kind: 'ally', alive: true, military: true, team: PLAYER_TEAM,
    model, group: model.group,
    hp: 110, maxHp: 110, speed: 3.65,
    fireTimer: rand(0.4, 0.9), shootCooldown: rand(0.22, 0.34),
    damage: 24, phase: rand(0, 10),
    targetZone: null, heading: 0,
    aiState: 'patrol', aimTimer: 0, stateTimer: 0,
    coverPos: null, magAmmo: 12, burstLeft: 0, reloadTimer: 0,
    crouchBlend: 0, aimBlend: 0, recoilKick: 0, flinchTimer: 0,
    suppressedTimer: 0, bleeding: 0, crippled: false,
    strafe: Math.random() < 0.5 ? 1 : -1, strafeTimer: rand(1.5, 3.2)
  };
  const squadId = Number.isFinite(opts.squadId) ? opts.squadId : allies.length;
  assignTacticalProfile(ally, opts.doctrine || 'coalition', opts.role || null, squadId);
  const iffLabels = { marksman: 'MKM', flanker: 'FLK', defender: 'DEF', runner: 'RUN', escort: 'ESC', assaulter: 'ASL' };
  ensureFriendlyIff(ally, iffLabels[ally.tacticalRole] || 'ALLY', 2.18, '#5bc4ff');
  allies.push(ally);
  return ally;
}

function clearAllies() {
  for (const a of allies) {
    removeEntityTag(a);
    if (a.group) scene.remove(a.group);
  }
  allies.length = 0;
}

function spawnBattlefieldAllies(count = 8) {
  if (!city || !city.zones) return;
  const friendlyZones = city.zones.filter((z) => z.owner === 'player');
  const origins = friendlyZones.length ? friendlyZones : [{ x: 120, z: 145 }];
  for (let i = 0; i < count; i++) {
    const z = origins[i % origins.length];
    const p = findClearSpotNear(z.x, z.z, 5, 15);
    makeAlly(p.x, p.z);
  }
}

function fireSuppressiveBurstShot(shooter, fromPos, targetPos, oppTeam, tracerColor) {
  const spread = 1.15;
  const to = new THREE.Vector3(
    targetPos.x + rand(-spread, spread),
    (targetPos.y || 0) + 1.25 + rand(-0.35, 0.35),
    targetPos.z + rand(-spread, spread)
  );
  addTracer(fromPos, to, tracerColor, 0.72);
  addImpactFlash(fromPos, 0xffe49c, 0.32);
  if (typeof G !== 'undefined' && G.sound && G.sound.shoot) G.sound.shoot('pistol');
  if (typeof suppressTeamNear === 'function') {
    suppressTeamNear(oppTeam, to.x, to.z, fromPos.x, fromPos.z, 8.5);
  }
}

function updateAllies(dt) {
  if (G.gameMode !== 'bf' || !allies.length) return;
  for (let i = allies.length - 1; i >= 0; i--) {
    const a = allies[i];
    if (!a.alive) {
      if (a.mountedVehicle) dismountAllyFromVehicle(a);
      if (mpMatch.mode === 'ctf' && a.carryingFlag) dropFlagAt(a.carryingFlag, a.group.position.x, a.group.position.z);
      removeEntityTag(a);
      scene.remove(a.group);
      allies.splice(i, 1);
      continue;
    }
    if (a.mountedVehicle) continue; /* Mounted gunners & passengers are driven by updateVehicleCrew(dt) */
    const pos = a.group.position;
    /* Auto-board player's vehicle if an open Gunner or Passenger seat is nearby (< 22m)! */
    if (activeVehicle && !activeVehicle.wrecked && activeSeat === 'driver') {
      const av = activeVehicle;
      const openSeat = (av.hasGunnerSeat && !av.gunner) || ((av.passengers?.length || 0) < (av.maxPassengers || 0));
      if (openSeat && Math.abs(av.speed || 0) < 9.5) {
        const vd = dist2(pos.x, pos.z, av.x, av.z);
        if (vd < 3.6) {
          if (mountAllyToVehicle(a, av)) continue;
        } else if (vd < 22) {
          const dx = (av.x - pos.x) / vd, dz = (av.z - pos.z) / vd;
          a.heading = Math.atan2(-dx, -dz);
          a.group.rotation.y = a.heading;
          pos.x += dx * a.speed * 1.25 * dt;
          pos.z += dz * a.speed * 1.25 * dt;
          a.phase = (a.phase || 0) + dt * 6;
          animateTacticalNPC(a, dt, true, 1.15);
          continue;
        }
      }
    }
    if (a.bleeding > 0) {
      a.hp -= a.bleeding * dt;
      if (Math.random() < dt * 2.5) spawnParticles(pos.x, 0.9, pos.z, 0x991018, 2, 1.2, 0.35, 10);
      if (a.hp <= 0) { a.alive = false; continue; }
    }
    a.suppressedTimer = Math.max(0, (a.suppressedTimer || 0) - dt);
    const effSpeed = a.speed * (a.crippled ? 0.55 : 1.0);
    const ft = getFireteam('player', getFireteamId(a));
    const ftRole = assignFireteamRole(a, ft);

    /* Find nearest living enemy soldier (prioritize Base Defense Core breachers or CTF carriers!) */
    let targetEnemy = null, bestD = a.engageRange ? a.engageRange + 14 : 72;
    const core = mpMatch.mode === 'base_defense' ? mpMatch.defense.corePos : null;
    for (const t of thugs) {
      if (!t.alive) continue;
      let scoreDist = dist2(pos.x, pos.z, t.group.position.x, t.group.position.z);
      if (scoreDist > bestD) continue;
      if (t.carryingFlag) scoreDist *= 0.45;
      else if (core && dist2(t.group.position.x, t.group.position.z, core.x, core.z) < 22) scoreDist *= 0.55;
      if (scoreDist < bestD) { bestD = dist2(pos.x, pos.z, t.group.position.x, t.group.position.z); targetEnemy = t; }
    }

    const sharedContact = (!targetEnemy && ft.contact && dist2(pos.x, pos.z, ft.contact.x, ft.contact.z) < 72)
      ? ft.contact
      : null;
    const contactPos = targetEnemy ? targetEnemy.group.position : sharedContact;
    const contactDist = targetEnemy ? bestD : (sharedContact ? dist2(pos.x, pos.z, sharedContact.x, sharedContact.z) : 999);

    let moving = false;
    let speedRatio = 1.0;

    if (a.aiState === 'reloading') {
      a.crouching = true;
      a.reloadTimer -= dt;
      if (a.reloadTimer <= 0) {
        a.magAmmo = 12;
        a.aiState = targetEnemy ? 'aiming' : 'patrol';
        a.aimTimer = rand(0.45, 0.7);
      }
    } else if (a.aiState === 'seeking_cover' && a.coverPos) {
      const cd = dist2(pos.x, pos.z, a.coverPos.x, a.coverPos.z);
      if (cd < 1.3 || (a.stateTimer -= dt) <= 0) {
        a.aiState = 'in_cover';
        a.stateTimer = ftRole === 'maneuver' ? rand(0.65, 1.15) : rand(1.1, 2.0);
        a.crouching = true;
      } else {
        const dx = (a.coverPos.x - pos.x) / cd, dz = (a.coverPos.z - pos.z) / cd;
        const dir = steerDirectionWhiskers(pos.x, pos.z, dx, dz, 1.5, a, cd);
        a.heading = Math.atan2(-dir.x, -dir.z);
        a.group.rotation.y = a.heading;
        pos.x += dir.x * effSpeed * 1.22 * dt;
        pos.z += dir.z * effSpeed * 1.22 * dt;
        a.crouching = false;
        moving = true;
        speedRatio = 1.2;
      }
    } else if (a.aiState === 'in_cover') {
      a.crouching = true;
      if (contactPos) {
        a.heading = headingToFace(pos, contactPos);
        a.group.rotation.y = a.heading;
      }
      a.stateTimer -= dt;
      if (a.stateTimer <= 0 && a.suppressedTimer <= 0.2) {
        a.crouching = false;
        if (targetEnemy) {
          a.aiState = 'aiming';
          a.aimTimer = rand(0.42, 0.68);
        } else if (sharedContact && ftRole === 'base_of_fire' && contactDist < 65) {
          a.aiState = 'suppressing';
          a.burstLeft = 4 + Math.floor(Math.random() * 2);
          a.fireTimer = 0.08;
        } else {
          a.aiState = 'patrol';
        }
      }
    } else if (ftRole === 'cover_retreat' && contactPos) {
      const cov = findCoverPosition(a, contactPos.x, contactPos.z, { mode: 'defend', teammates: allies });
      if (cov) {
        a.coverPos = cov;
        a.aiState = 'seeking_cover';
        a.stateTimer = 3.2;
      } else {
        a.crouching = true;
      }
    } else if (targetEnemy || sharedContact) {
      const tp = contactPos;
      const eRange = a.engageRange || 58;
      const idealStand = a.tacticalRole === 'marksman' ? 44 : a.tacticalRole === 'flanker' ? 28 : 38;
      const los = !!targetEnemy && bestD < eRange && hasLineOfSight(new THREE.Vector3(pos.x, (pos.y || 0) + 1.5, pos.z), new THREE.Vector3(tp.x, (tp.y || 0) + 1.35, tp.z));
      if (los) reportFireteamContact('player', ft.id, tp.x, tp.z, tp.y || 1.2, targetEnemy);
      a.heading = headingToFace(pos, tp);
      a.group.rotation.y = a.heading;

      if (a.aiState === 'suppressing') {
        a.crouching = true;
        a.fireTimer -= dt;
        if (a.fireTimer <= 0) {
          a.fireTimer = a.shootCooldown * 1.1;
          a.burstLeft--;
          a.magAmmo--;
          a.recoilKick = 0.85;
          const from = new THREE.Vector3(pos.x, (pos.y || 0) + 1.15, pos.z);
          fireSuppressiveBurstShot(a, from, tp, 'enemy', 0x7fd4ff);
          if (a.magAmmo <= 0) {
            a.aiState = 'reloading';
            a.reloadTimer = 1.75;
          } else if (a.burstLeft <= 0) {
            a.aiState = targetEnemy && los ? 'aiming' : 'in_cover';
            a.aimTimer = rand(0.45, 0.75);
            a.stateTimer = rand(0.8, 1.4);
          }
        }
      } else if (!los || contactDist > idealStand || (ftRole === 'maneuver' && ft.suppressingCount > 0 && contactDist > 16 && a.aiState === 'patrol')) {
        /* Base-of-Fire without direct LOS lays covering fire onto last known fireteam contact! */
        if (ftRole === 'base_of_fire' && contactDist < 65 && contactDist > 12 && ft.contact) {
          a.aiState = 'suppressing';
          a.burstLeft = 4 + Math.floor(Math.random() * 2);
          a.fireTimer = 0.08;
        } else if (a.suppressedTimer > 0.45) {
          const cov = findCoverPosition(a, tp.x, tp.z, { mode: 'defend', teammates: allies });
          if (cov) { a.coverPos = cov; a.aiState = 'seeking_cover'; a.stateTimer = 3.0; }
        } else {
          /* Maneuver element bounds from cover to cover along flanking/advance lanes */
          const boundMode = (a.tacticalRole === 'flanker' || ft.laneSign !== 0) ? 'flank' : 'advance';
          const nextCov = findCoverPosition(a, tp.x, tp.z, {
            mode: ftRole === 'base_of_fire' ? 'defend' : boundMode,
            flankSign: a.flankSign || ft.laneSign || 1,
            teammates: allies
          });
          if (nextCov && dist2(pos.x, pos.z, nextCov.x, nextCov.z) > 2.4 && Math.random() < 0.85) {
            a.coverPos = nextCov;
            a.aiState = 'seeking_cover';
            a.stateTimer = 3.4;
          } else {
            a.aiState = 'patrol';
            a.crouching = false;
            let dx = (tp.x - pos.x) / Math.max(0.01, contactDist), dz = (tp.z - pos.z) / Math.max(0.01, contactDist);
            const flankBias = (a.tacticalRole === 'flanker' || ftRole === 'maneuver') ? (a.flankSign || ft.laneSign || 1) * 0.62 : 0;
            if (flankBias && contactDist > 14 && contactDist < 48) {
              const ang = Math.atan2(dz, dx) + flankBias;
              dx = Math.cos(ang); dz = Math.sin(ang);
            }
            const dir = steerDirectionWhiskers(pos.x, pos.z, dx, dz, 1.65, a, contactDist);
            pos.x += dir.x * effSpeed * dt;
            pos.z += dir.z * effSpeed * dt;
            moving = true;
          }
        }
      } else {
        /* Base-of-Fire prefers shooting from cover first if exposed */
        if (ftRole === 'base_of_fire' && a.aiState !== 'aiming' && a.aiState !== 'firing' && bestD > 12 && (!a.coverPos || dist2(pos.x, pos.z, a.coverPos.x, a.coverPos.z) > 2.2) && Math.random() < 0.55) {
          const cov = findCoverPosition(a, tp.x, tp.z, { mode: 'defend', teammates: allies });
          if (cov) {
            a.coverPos = cov;
            a.aiState = 'seeking_cover';
            a.stateTimer = 2.8;
          }
        }
        /* Deliberate Take-Aim BEFORE Firing! */
        if (a.aiState !== 'seeking_cover' && a.aiState !== 'aiming' && a.aiState !== 'firing') {
          a.aiState = 'aiming';
          a.aimTimer = rand(0.42, 0.68);
          a.crouching = (a.tacticalRole === 'marksman' || ftRole === 'base_of_fire' || bestD < 26) && Math.random() < 0.6;
        }
        if (a.aiState === 'aiming') {
          a.aimTimer -= dt;
          if (a.aimTimer <= 0) {
            a.aiState = 'firing';
            a.burstLeft = (ftRole === 'base_of_fire' ? 3 : 2) + Math.floor(Math.random() * 2) + (a.burstBonus || 0);
            a.fireTimer = 0.05;
          }
        } else if (a.aiState === 'firing') {
          a.fireTimer -= dt;
          if (a.fireTimer <= 0) {
            a.fireTimer = a.shootCooldown;
            a.burstLeft--;
            a.magAmmo--;
            a.recoilKick = 1.0;
            const from = new THREE.Vector3(pos.x, (pos.y || 0) + (a.crouching ? 1.12 : 1.48), pos.z);
            const to = new THREE.Vector3(tp.x + rand(-0.35, 0.35), (tp.y || 0) + 1.35 + rand(-0.25, 0.25), tp.z + rand(-0.35, 0.35));
            addTracer(from, to, 0x7fd4ff, 0.75);
            addImpactFlash(from, 0xffe49c, 0.38);
            suppressTeamNear('enemy', to.x, to.z, pos.x, pos.z, 8.0);
            const effAcc = (a.accuracy || 0.56) * (a.suppressedTimer > 0 ? 0.62 : 1.0);
            if (Math.random() < effAcc) {
              const r = Math.random();
              const zone = r < 0.12 ? 'head' : r < 0.54 ? 'upperTorso' : r < 0.82 ? 'lowerTorso' : 'limb';
              const shotDmg = (G.gameMode === 'bf' && typeof computeWeaponDamage === 'function')
                ? computeWeaponDamage({ weapon: a.weaponSpec || BF_WEAPONS[1], distance: bestD, zone })
                : a.damage;
              targetEnemy.hp -= shotDmg;
              targetEnemy.flinchTimer = 0.35;
              spawnParticles(to.x, to.y, to.z, 0x9e1818, zone === 'head' ? 8 : 5, 2.8, 0.32, 10);
              if (targetEnemy.hp <= 0) killActor(targetEnemy, 'ally');
            }
            if (a.magAmmo <= 0) {
              a.aiState = 'reloading';
              a.reloadTimer = 1.75;
              const cov = findCoverPosition(a, tp.x, tp.z, { mode: 'defend', teammates: allies });
              if (cov) { a.coverPos = cov; }
            } else if (a.burstLeft <= 0) {
              /* Duck into cover or transition to next flanking bound */
              const cov = Math.random() < 0.68 ? findCoverPosition(a, tp.x, tp.z, { mode: ftRole === 'maneuver' ? 'advance' : 'defend', flankSign: a.flankSign || ft.laneSign || 1, teammates: allies }) : null;
              if (cov) {
                a.coverPos = cov;
                a.aiState = 'seeking_cover';
                a.stateTimer = 3.0;
              } else {
                a.aiState = 'aiming';
                a.aimTimer = rand(0.50, 0.90);
              }
            }
          }
        }
      }
    } else if (bfZones.length) {
      a.aiState = 'patrol';
      a.crouching = false;
      const obj = computeSquadObjective('player', a);
      if (obj) a.targetZone = obj;
      if (a.targetZone) {
        const zd = dist2(pos.x, pos.z, a.targetZone.x, a.targetZone.z);
        if (zd > (a.carryingFlag ? 2.5 : 7)) {
          const dx = (a.targetZone.x - pos.x) / zd, dz = (a.targetZone.z - pos.z) / zd;
          const dir = steerDirectionWhiskers(pos.x, pos.z, dx, dz, 1.65, a, zd);
          a.heading = Math.atan2(-dir.x, -dir.z);
          a.group.rotation.y = a.heading;
          pos.x += dir.x * effSpeed * (a.carryingFlag ? 1.08 : 1.0) * dt;
          pos.z += dir.z * effSpeed * (a.carryingFlag ? 1.08 : 1.0) * dt;
          moving = true;
        }
      }
    }

    const res = resolveCircleWorld(pos.x, pos.z, 0.38, true, null, groundHeightAt(pos.x, pos.z));
    pos.x = res.x; pos.z = res.z;
    a.phase += dt * (moving ? 8.6 * speedRatio : 1.4);
    animateTacticalNPC(a, dt, moving, speedRatio);
  }
}

function spawnCopAt(x, z) {
  return makeHostile('cop', x, z);
}

function spawnGangsters(count) {
  for (let i = 0; i < count; i++) {
    let px = 0, pz = 0;
    for (let attempt = 0; attempt < 30; attempt++) {
      px = rand(-KC.WORLD_LIMIT + 20, KC.WORLD_LIMIT - 20);
      pz = rand(-KC.WORLD_LIMIT + 20, KC.WORLD_LIMIT - 20);
      if (!collidesCircle(px, pz, 0.5)) break;
    }
    const t = makeHostile('thug', px, pz, { gangster: true });
    t.wanderX = px; t.wanderZ = pz;
    t.nextWander = rand(4, 9);
    t.randomShootTimer = rand(3, 8);
    t.group.rotation.y = rand(0, Math.PI * 2);
  }
}

function spawnBattlefieldEnemies(doctrineId = null) {
  if (!city || !city.zones) return;
  const enemyTeam = PLAYER_TEAM === 'blue' ? 'red' : 'blue';
  const doc = doctrineId || defaultMapEnemyDoctrine();
  let sq = 0;
  for (const z of city.zones) {
    if (z.owner === 'enemy') {
      for (let i = 0; i < 5; i++) {
        const p = findClearSpotNear(z.x, z.z, 5, 16);
        const h = makeHostile('thug', p.x, p.z, { military: true, team: enemyTeam, gangster: false });
        assignTacticalProfile(h, doc, null, sq++);
      }
    } else if (z.owner === 'neutral') {
      for (let i = 0; i < 2; i++) {
        const p = findClearSpotNear(z.x, z.z, 6, 16);
        const h = makeHostile('thug', p.x, p.z, { military: true, team: enemyTeam, gangster: false });
        assignTacticalProfile(h, doc, null, sq++);
      }
    }
  }
}

function setPlayerTeam(team) {
  PLAYER_TEAM = team === 'red' ? 'red' : 'blue';
}

function prepareBattlefieldTeams() {
  if (!city || !city.zones) return;
  if (!bfZoneLayout) {
    bfZoneLayout = city.zones.map((zone) => ({ zone, owner: zone.owner }));
    bfSpawnLayout = {
      player: city.spawnPoints.player.map((point) => ({ ...point })),
      enemy: city.spawnPoints.enemy.map((point) => ({ ...point }))
    };
  }
  const redPlayer = PLAYER_TEAM === 'red';
  const opposingTeam = redPlayer ? 'blue' : 'red';
  const colorForTeam = (team) => team === 'blue' ? 0x4a90d9 : 0xd94a4a;
  for (const { zone, owner } of bfZoneLayout) {
    zone.owner = redPlayer
      ? (owner === 'player' ? 'enemy' : owner === 'enemy' ? 'player' : owner)
      : owner;
    zone.progress = zone.owner === 'player' ? 1 : zone.owner === 'enemy' ? -1 : 0;
    zone.capturing = null;
    zone.contested = false;
    const color = zone.owner === 'neutral' ? 0x9aa4b2 : colorForTeam(zone.owner === 'player' ? PLAYER_TEAM : opposingTeam);
    if (zone.flag && zone.flag.material) zone.flag.material.color.setHex(color);
    if (zone.mesh && zone.mesh.material) zone.mesh.material.color.setHex(color);
    if (zone.ring && zone.ring.material) zone.ring.material.color.setHex(color);
  }
  city.spawnPoints.player = (redPlayer ? bfSpawnLayout.enemy : bfSpawnLayout.player).map((point) => ({ ...point }));
  city.spawnPoints.enemy = (redPlayer ? bfSpawnLayout.player : bfSpawnLayout.enemy).map((point) => ({ ...point }));
  city.enemySpawns = city.spawnPoints.enemy.slice();
}


/* ============================================================
   Campaign mission hooks (used by js/campaign.js)
   ============================================================ */
let missionAircraft = null;

/* Put the game into a clean, mission-owned state: no free-roam peds, no
   ambient police, no random events — only what the act spawns. */
/* ============================================================
   Campaign checkpoints
   Acts are linear, so dying rewinds to the last story beat rather
   than dumping the player at a free-roam or multiplayer spawn point.
   ============================================================ */
const campaignCheckpoints = [];

function pushCampaignCheckpoint(entry = {}) {
  const point = {
    id: entry.id || ('cp' + campaignCheckpoints.length),
    label: entry.label || 'CHECKPOINT',
    x: entry.x != null ? entry.x : player.pos.x,
    z: entry.z != null ? entry.z : player.pos.z,
    yaw: entry.yaw != null ? entry.yaw : player.yaw,
    sceneIndex: entry.sceneIndex != null ? entry.sceneIndex : null,
    sceneId: entry.sceneId || null,
    objective: entry.objective || '',
    /* Optional: restore the encounter exactly as the beat started. */
    restore: typeof entry.restore === 'function' ? entry.restore : null
  };
  /* Keep one checkpoint per scene; re-entering a scene replaces its entry. */
  const existing = campaignCheckpoints.findIndex((c) => c.sceneId && c.sceneId === point.sceneId);
  if (existing >= 0) campaignCheckpoints[existing] = point;
  else campaignCheckpoints.push(point);
  return point;
}

function latestCampaignCheckpoint() {
  return campaignCheckpoints.length ? campaignCheckpoints[campaignCheckpoints.length - 1] : null;
}

function clearCampaignCheckpoints() {
  campaignCheckpoints.length = 0;
}

/* Rewind to the last checkpoint after a campaign death. */
function respawnAtCampaignCheckpoint() {
  const cp = latestCampaignCheckpoint();
  if (!cp) return false;

  state.health = 100;
  state.armor = 50;
  state.bleeding = 0;
  state.bandageTimer = 0;
  state.damageTimer = 99;
  state.damageFlash = 0;
  state.reloading = false;
  state.fireTimer = 0;
  state.recoilPitch = 0;
  state.recoilYaw = 0;
  state.muzzleTimer = 0;
  state.firing = false;
  state.ammo = (G.gameMode === 'bf' ? BF_WEAPONS : WEAPONS).map((w, i) => getMagazineCapacity(i));
  pointer.firing = false;
  pointer.aiming = false;

  removeCorpses();
  clearThugs();
  clearInsertionFlights();
  despawnGunship();
  if (typeof clearMissionProps === 'function') clearMissionProps();

  const y = groundHeightAt(cp.x, cp.z);
  player.pos.set(cp.x, y, cp.z);
  player.vel.set(0, 0, 0);
  player.vy = 0;
  player.yaw = cp.yaw;
  player.pitch = 0;
  player.onGround = true;
  player.crouching = false;
  player.prone = false;
  player.sliding = 0;
  player.vaultTimer = 0;
  rebuildPlayerRig();

  $('damage-flash').style.opacity = '0';
  $('low-health').classList.remove('active');
  $('death-screen').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  $('start-screen').classList.add('hidden');
  G.mode = 'playing';

  /* Let the act rebuild its encounter from the beat it had reached. */
  if (KC.campaign && KC.campaignRewind) KC.campaignRewind(cp);

  updateHUD();
  updateArea();
  drawMinimap();
  updateWeaponView(0);
  showBanner('CHECKPOINT', cp.label);
  notify('MISSION', 'RESUMED FROM ' + cp.label, 'money');
  requestLock();
  return true;
}

function beginMission() {
  G.missionActive = true;
  clearThugs();
  clearAllies();
  removeCorpses();
  for (const p of peds) { if (p.group) scene.remove(p.group); }
  peds.length = 0;
  clearWanted(true);
  state.wanted = 0;
  state.health = 100;
  state.armor = 50;
  state.ammo = (G.gameMode === 'bf' ? BF_WEAPONS : WEAPONS).map((w, i) => getMagazineCapacity(i));
  state.reloading = false;
  state.firing = false;
  pointer.firing = false;
  pointer.aiming = false;
}

function endMission() {
  G.missionActive = false;
  despawnGunship();
}

/* Spawn a small fireteam of USMC allies around a point. */
function spawnAlliesNear(x, z, count = 3) {
  for (let i = 0; i < count; i++) {
    const a = (i / Math.max(1, count)) * Math.PI * 2;
    const r = 5 + i * 2.2;
    const px = x + Math.cos(a) * r;
    const pz = z + Math.sin(a) * r;
    if (collidesCircle(px, pz, 0.5)) continue;
    makeAlly(px, pz, { militia: true });
  }
}

function countHostiles() {
  let n = 0;
  for (const t of thugs) if (t.alive) n++;
  return n;
}

function clearHostiles() {
  clearThugs();
}

/* Drop a usable RPG at a point and give the player a strong nudge toward it. */
/* ============================================================
   Helicopter insertion
   Infiltrators should arrive the way the story says they do: fast-roping
   out of matte-black civil helicopters. Each trooper slides down a rope,
   lands, then joins the fight — so the threat is visible before contact.
   ============================================================ */
const insertionFlights = [];

function spawnInsertionFlight(opts = {}) {
  const {
    x = 0, z = 0, count = 3, altitude = 34, speed = 13,
    team = PLAYER_TEAM === 'blue' ? 'red' : 'blue',
    onLanded = null
  } = opts;
  if (!city) return null;

  /* Approach from upwind of the drop so the helicopter crosses the frame. */
  const angle = opts.angle != null ? opts.angle : Math.PI * 0.75;
  const startX = x + Math.cos(angle) * 210;
  const startZ = z + Math.sin(angle) * 210;
  const y = groundHeightAt(x, z) + altitude;

  const model = buildHelicopter(0x191c20);
  model.group.position.set(startX, y, startZ);
  scene.add(model.group);

  const flight = {
    model,
    group: model.group,
    x: startX, y, z: startZ,
    targetX: x, targetZ: z,
    altitude,
    speed,
    phase: 0,
    state: 'approach',
    hold: 0,
    dropPoint: { x, z, y },
    troops: [],
    onLanded,
    roster: []
  };

  /* Troopers ride in the airframe until the ropes drop. */
  const roster = [];
  for (let i = 0; i < count; i++) {
    const a = (i / Math.max(1, count)) * Math.PI * 2;
    const rr = 6 + (i % 3) * 2.2;
    const tx = x + Math.cos(a) * rr;
    const tz = z + Math.sin(a) * rr;
    const actor = makeHostile('thug', tx, tz, { military: true, team, gangster: false });
    actor.aiState = 'hold';
    actor.insertion = true;
    actor.group.visible = false;
    roster.push({ actor, tx, tz, delay: 0.35 + i * 0.22, dropped: false, landed: false,
                  rope: null, fromY: y, toY: groundHeightAt(tx, tz) + 0.14 });
  }
  flight.roster = roster;
  insertionFlights.push(flight);
  return flight;
}

function spawnRappelRope(flight, entry) {
  const ropeGeo = new THREE.CylinderGeometry(0.035, 0.035, 1, 4);
  const ropeMat = new THREE.MeshBasicMaterial({ color: 0x1a1c20, toneMapped: false });
  const rope = new THREE.Mesh(ropeGeo, ropeMat);
  const top = flight.group.position.y - 1.2;
  const bottom = entry.toY;
  rope.scale.y = Math.max(0.1, top - bottom);
  rope.position.set(entry.tx, (top + bottom) / 2, entry.tz);
  scene.add(rope);
  entry.rope = rope;
}

function updateInsertionFlights(dt) {
  for (let i = insertionFlights.length - 1; i >= 0; i--) {
    const f = insertionFlights[i];
    f.phase += dt;
    /* Rotors always turn so the approach reads as a live aircraft. */
    if (f.model.rotorHub) f.model.rotorHub.rotation.y = f.phase * 26;
    if (f.model.tailRotor) f.model.tailRotor.rotation.x = f.phase * 40;

    if (f.state === 'approach') {
      /* Fly in over the drop point, slowing as it arrives. */
      const dx = f.targetX - f.group.position.x;
      const dz = f.targetZ - f.group.position.z;
      const dist = Math.hypot(dx, dz);
      const heading = Math.atan2(-dx, -dz);
      f.group.rotation.y = heading;
      const step = Math.min(dist, f.speed * dt);
      if (dist > 0.01) {
        f.group.position.x += (dx / dist) * step;
        f.group.position.z += (dz / dist) * step;
      }
      /* Hold a constant height above the ground it is crossing. */
      f.group.position.y = groundHeightAt(f.group.position.x, f.group.position.z) + f.altitude;
      /* Bank into the turn for weight. */
      f.group.rotation.z = Math.sin(f.phase * 1.4) * 0.06;
      /* Arrive generously: the airframe hovers over the block, not a point. */
      if (dist < 12 || f.phase > 26) {
        f.state = 'hover';
        f.hold = 0;
        f.group.position.x = f.targetX;
        f.group.position.z = f.targetZ;
        f.group.position.y = groundHeightAt(f.targetX, f.targetZ) + f.altitude;
        f.dropPoint.y = f.group.position.y;
        for (const entry of f.roster) {
          entry.fromY = f.group.position.y - 1.4;
          spawnRappelRope(f, entry);
        }
      }
    } else if (f.state === 'hover') {
      f.hold += dt;
      /* Hover with a slow yaw so the ropes read against the skyline. */
      f.group.position.y = f.dropPoint.y + Math.sin(f.phase * 1.6) * 0.8;
      f.group.rotation.y += dt * 0.12;

      for (const entry of f.roster) {
        if (entry.dropped) continue;
        if (f.hold < entry.delay) continue;
        entry.dropped = true;
        entry.actor.group.visible = true;
        entry.actor.group.position.set(entry.tx, f.group.position.y - 1.4, entry.tz);
        entry.actor.group.rotation.y = Math.atan2(-(f.targetX - entry.tx), -(f.targetZ - entry.tz));
      }
      /* Slide the visible troopers down their ropes. */
      let allDown = true;
      for (const entry of f.roster) {
        if (!entry.dropped) { allDown = false; continue; }
        if (entry.landed) continue;
        allDown = false;
        const p = entry.actor.group.position;
        p.y = Math.max(entry.toY, p.y - 11 * dt);
        if (p.y <= entry.toY + 0.01) {
          entry.landed = true;
          entry.actor.insertion = false;
          entry.actor.aiState = 'patrol';
          entry.actor.fireTimer = rand(0.5, 1.1);
          if (entry.rope) { scene.remove(entry.rope); entry.rope.geometry.dispose(); entry.rope = null; }
          if (f.roster.every((e) => e.landed)) {
            /* Everyone is on the ground: the drop is live, not the departure. */
            if (f.onLanded) { const cb = f.onLanded; f.onLanded = null; cb(); }
          }
        }
      }
      if (allDown && f.hold > 2.5) {
        f.state = 'depart';
      }
    } else if (f.state === 'depart') {
      /* Climb out and away. */
      f.group.position.y += dt * 16;
      f.group.position.x -= Math.sin(f.group.rotation.y) * dt * 26;
      f.group.position.z -= Math.cos(f.group.rotation.y) * dt * 26;
      f.group.rotation.z = lerp(f.group.rotation.z, 0.22, dt * 2);
      if (f.group.position.y > f.dropPoint.y + 170) {
        for (const entry of f.roster) {
          if (entry.rope) { scene.remove(entry.rope); entry.rope.geometry.dispose(); }
        }
        scene.remove(f.group);
        insertionFlights.splice(i, 1);
        if (f.onLanded) { const cb = f.onLanded; f.onLanded = null; cb(); }
      }
    }
  }
}

function clearInsertionFlights() {
  for (const f of insertionFlights) {
    for (const entry of f.roster) {
      if (entry.rope) { scene.remove(entry.rope); entry.rope.geometry.dispose(); }
    }
    if (f.group.parent) scene.remove(f.group);
  }
  insertionFlights.length = 0;
}

function insertionBusy() {
  return insertionFlights.length > 0;
}

function spawnRpgPickup(x, z) {
  if (!city) return null;
  const y = groundHeightAt(x, z);
  const group = new THREE.Group();
  const tube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.075, 1.15, 8),
    new THREE.MeshStandardMaterial({ color: 0x3c4436, roughness: 0.75, metalness: 0.35, flatShading: true })
  );
  tube.rotation.z = Math.PI / 2;
  const warhead = new THREE.Mesh(
    new THREE.ConeGeometry(0.13, 0.34, 8),
    new THREE.MeshStandardMaterial({ color: 0x6a6b55, roughness: 0.8, flatShading: true })
  );
  warhead.rotation.z = -Math.PI / 2;
  warhead.position.x = -0.72;
  group.add(tube, warhead);
  group.position.set(x, y + 0.35, z);
  scene.add(group);

  /* A tall amber beam so the launcher is obvious in the middle of a firefight. */
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffb13b, transparent: true, opacity: 0.16, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.3, 18, 10, 1, true), beamMat);
  beam.position.set(x, y + 9, z);
  scene.add(beam);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.6, 2.1, 20),
    new THREE.MeshBasicMaterial({ color: 0xffb13b, transparent: true, opacity: 0.55, side: THREE.DoubleSide, toneMapped: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, y + 0.12, z);
  scene.add(ring);

  G.missionRpg = { group, beam, ring, x, z, taken: false };
  return G.missionRpg;
}

function updateMissionMarkers(dt) {
  const r = G.missionRpg;
  if (!r || r.taken) return;
  if (r.beam) r.beam.material.opacity = 0.12 + Math.sin(gameTime * 3) * 0.05;
  if (r.ring) {
    r.ring.rotation.z += dt * 1.2;
    const s = 1 + Math.sin(gameTime * 4) * 0.08;
    r.ring.scale.set(s, s, 1);
  }
}

function playerHasRocket() {
  if (G.missionRpg && !G.missionRpg.taken) {
    const d = dist2(player.pos.x, player.pos.z, G.missionRpg.x, G.missionRpg.z);
    if (d < 2.6) {
      G.missionRpg.taken = true;
      scene.remove(G.missionRpg.group);
      if (G.missionRpg.beam) scene.remove(G.missionRpg.beam);
      if (G.missionRpg.ring) scene.remove(G.missionRpg.ring);
      /* Battlefield loadout ships an RPG in slot 5; GTB unlocks it here. */
      if (G.gameMode === 'bf') switchWeapon(4);
      else {
        player.attachments.push('rocket');
        G.missionHasRocket = true;
      }
      notify('WEAPON', 'RPG-7 ACQUIRED', 'money');
      G.sound.money();
    }
  }
  if (G.missionHasRocket) return true;
  return G.gameMode === 'bf' && state.weapon === 4;
}

/* Low-flying gunship the act finale must destroy. */
function spawnGunship(x, z) {
  despawnGunship();
  const model = buildHelicopter(0x1d2026);
  const y = Math.max(28, groundHeightAt(x, z) + 34);
  model.group.position.set(x, y, z);
  scene.add(model.group);
  const craft = {
    model,
    group: model.group,
    x, y, z,
    radius: 26,
    angle: Math.atan2(z, x),
    hp: 3,
    alive: true,
    phase: 0
  };
  missionAircraft = craft;
  G.missionAircraft = craft;
  return craft;
}

function despawnGunship() {
  if (missionAircraft) {
    scene.remove(missionAircraft.group);
    missionAircraft = null;
    G.missionAircraft = null;
  }
}

function gunshipAlive(craft) {
  const c = craft || missionAircraft;
  if (!c) return false;
  return c.alive && c.hp > 0;
}

/* Circle the objective and take rocket hits. */
function updateMissionAircraft(dt) {
  const c = missionAircraft;
  if (!c || !c.alive) return;
  c.phase += dt;
  c.angle += dt * 0.32;
  const cx = c.x + Math.cos(c.angle) * c.radius;
  const cz = c.z + Math.sin(c.angle) * c.radius;
  const cy = c.y + Math.sin(c.phase * 1.7) * 2.2;
  c.group.position.set(cx, cy, cz);
  /* Aircraft nose runs along -Z, so face the tangent of the orbit. */
  const tx = -Math.sin(c.angle), tz = Math.cos(c.angle);
  c.group.rotation.y = Math.atan2(-tx, -tz);
  /* Keep the rotors turning so it reads as a live gunship. */
  c.rotorPhase = (c.rotorPhase || 0) + dt * 26;
  if (c.model && c.model.rotorHub) c.model.rotorHub.rotation.y = c.rotorPhase;
  if (c.model && c.model.tailRotor) c.model.tailRotor.rotation.x = c.rotorPhase * 1.6;

  /* Rocket proximity check: the player fires real projectiles, so detect any
     rocket that gets close enough to count as a hit. */
  for (const rocket of activePlayerRockets) {
    const rp = rocket.mesh.position;
    const d = Math.hypot(rp.x - cx, rp.y - cy, rp.z - cz);
    if (d < 9) {
      rocket.hitGunship = true;
      damageGunship(1, rp);
    }
  }
}

function damageGunship(amount, at) {
  const c = missionAircraft;
  if (!c || !c.alive) return;
  c.hp -= amount;
  spawnParticles(at ? at.x : c.group.position.x, at ? at.y : c.group.position.y,
    at ? at.z : c.group.position.z, 0xffb13b, 20, 5, 0.8, 5);
  G.sound.explosion();
  if (c.hp <= 0) {
    c.alive = false;
    spawnParticles(c.group.position.x, c.group.position.y, c.group.position.z, 0xff7b2a, 46, 9, 1.6, 4);
    addShockwave(c.group.position.x, c.group.position.z, 0xffb13b, 26);
    showBanner('GUNSHIP DOWN', 'THE ASSAULT BREAKS');
    despawnGunship();
  }
}

/* USMC relief column: an LAV and two JLTVs rolling up the avenue. */
function spawnReliefColumn(x, z) {
  G.missionColumn = [];
  const spots = [
    { x: x + 14, z: z + 30, heading: Math.PI },
    { x: x + 4, z: z + 44, heading: Math.PI },
    { x: x + 24, z: z + 44, heading: Math.PI }
  ];
  for (const spot of spots) {
    const v = makeCarObject({
      ...spot,
      kind: 'parked',
      style: 'humvee',
      color: 0x3d4a35
    });
    if (v) G.missionColumn.push(v);
  }
  /* Marines dismount. */
  for (let i = 0; i < 4; i++) {
    const px = x + 10 + i * 3, pz = z + 24 - i * 2;
    if (!collidesCircle(px, pz, 0.5)) makeAlly(px, pz);
  }
}

function spawnThugs(count, x, z, opts = {}) {
  /* Campaign infiltrators are uniformed soldiers, not street criminals, so they
     get the military rig and rifle carry the multiplayer NPCs use. */
  const military = opts.military === true || G.missionActive === true;
  for (let i = 0; i < count; i++) {
    let px = x, pz = z;
    for (let attempt = 0; attempt < 30; attempt++) {
      const a = rand(0, Math.PI * 2);
      const r = rand(7, 15);
      px = x + Math.cos(a) * r;
      pz = z + Math.sin(a) * r;
      if (!collidesCircle(px, pz, 0.5)) break;
    }
    const t = makeHostile('thug', px, pz, military
      ? { military: true, team: PLAYER_TEAM === 'blue' ? 'red' : 'blue', gangster: false }
      : {});
    t.group.rotation.y = headingToFace(t.group.position, player.pos);
  }
}

/* Whisker-ray steering: find clear movement angle around buildings & cars */
function steerDirectionWhiskers(x, z, dirX, dirZ, probeDist = 1.65, actor = null, targetDistance = Infinity) {
  const feetY = groundHeightAt(x, z);
  const clearPath = (dx, dz, length = probeDist) => {
    for (let distance = 0.15; ; distance += 0.4) {
      const sample = Math.min(distance, length);
      if (collidesCircle(x + dx * sample, z + dz * sample, 0.42, false, null, feetY)) return false;
      if (sample === length) break;
    }
    return true;
  };
  if (clearPath(dirX, dirZ, Math.min(targetDistance, actor && actor.pathDetour ? probeDist * 3 : probeDist))) {
    if (actor) actor.pathDetour = false;
    return { x: dirX, z: dirZ };
  }
  const baseAngle = Math.atan2(dirZ, dirX);
  const side = actor && actor.pathSide || 1;
  for (const sign of [side, -side]) {
    for (const offset of [0.65, 1.25, 1.85, 2.45]) {
      const a = baseAngle + offset * sign;
      const wx = Math.cos(a), wz = Math.sin(a);
      if (clearPath(wx, wz)) {
        if (actor) { actor.pathSide = sign; actor.pathDetour = true; }
        return { x: wx, z: wz };
      }
    }
  }
  return { x: 0, z: 0 };
}

function updateHostile(actor, dt, peersList) {
  if (!actor.alive) return;
  /* Hold the squad during authored shots so the cutscene stays composed and no
     one shoots the player while the camera is elsewhere. */
  if (cinematic.active && G.missionActive) return;
  const pos = actor.group.position;
  let target = activeVehicle ? activeVehicle.group.position : player.pos;
  let engagingHostile = false;
  actor.currentTarget = null;
  const ft = actor.military ? getFireteam('enemy', getFireteamId(actor)) : null;
  const ftRole = actor.military ? assignFireteamRole(actor, ft) : 'base_of_fire';
  if (actor.military) {
    /* Military OPFOR: coordinate squad objectives, share fireteam contacts, prioritize flag carriers,
       and assault the BLUEFOR Command Core in Base Defense! */
    const playerDist = dist2(pos.x, pos.z, player.pos.x, player.pos.z);
    let nearestAlly = null, allyDist = 56;
    for (const a of allies) {
      if (!a.alive) continue;
      const d = dist2(pos.x, pos.z, a.group.position.x, a.group.position.z);
      if (d < allyDist) { allyDist = d; nearestAlly = a; }
    }
    const detectRange = actor.engageRange || 52;
    if (G.mode === 'playing' && playerDist < detectRange && hasLineOfSight(new THREE.Vector3(pos.x, (pos.y || 0) + 1.45, pos.z), new THREE.Vector3(player.pos.x, player.pos.y + playerHitHeight(), player.pos.z))) {
      target = (activeVehicle ? activeVehicle.group.position : player.pos);
      engagingHostile = true;
      reportFireteamContact('enemy', ft.id, target.x, target.z, target.y || 1.2);
    } else if (nearestAlly) {
      target = { x: nearestAlly.group.position.x, z: nearestAlly.group.position.z };
      actor.currentTarget = { x: nearestAlly.group.position.x, z: nearestAlly.group.position.z, actor: nearestAlly };
      engagingHostile = true;
      if (allyDist < detectRange && hasLineOfSight(new THREE.Vector3(pos.x, (pos.y || 0) + 1.45, pos.z), new THREE.Vector3(target.x, 1.3, target.z))) {
        reportFireteamContact('enemy', ft.id, target.x, target.z, 1.2, nearestAlly);
      }
    } else if (ft && ft.contact && dist2(pos.x, pos.z, ft.contact.x, ft.contact.z) < 72 && mpMatch.mode !== 'base_defense') {
      target = { x: ft.contact.x, z: ft.contact.z };
      engagingHostile = true;
    } else if (mpMatch.mode === 'base_defense') {
      const cp = mpMatch.defense.corePos || { x: 0, z: 0 };
      target = { x: cp.x, z: cp.z };
      if (dist2(pos.x, pos.z, cp.x, cp.z) < 15.5) {
        actor.coreAttackTimer = (actor.coreAttackTimer || 0) - dt;
        if (actor.coreAttackTimer <= 0) {
          actor.coreAttackTimer = 1.1;
          damageDefenseCore(actor.damage * 0.45, pos);
        }
      }
    } else if (bfZones.length) {
      const obj = computeSquadObjective('enemy', actor);
      if (obj) actor.targetZone = obj;
      if (actor.targetZone) target = { x: actor.targetZone.x, z: actor.targetZone.z };
    }
  } else if (actor.gangster) {
    if (!actor.wanderX) { actor.wanderX = pos.x; actor.wanderZ = pos.z; actor.nextWander = rand(3, 7); actor.randomShootTimer = rand(4, 9); }
    actor.nextWander -= dt;
    if (actor.nextWander <= 0 || dist2(pos.x, pos.z, actor.wanderX, actor.wanderZ) < 1.5) {
      actor.wanderX = clamp(pos.x + rand(-30, 30), -KC.WORLD_LIMIT + 10, KC.WORLD_LIMIT - 10);
      actor.wanderZ = clamp(pos.z + rand(-30, 30), -KC.WORLD_LIMIT + 10, KC.WORLD_LIMIT - 10);
      actor.nextWander = rand(5, 12);
    }
    target = { x: actor.wanderX, z: actor.wanderZ };
  } else if (actor.type === 'cop') {
    /* Cops target nearest criminal (thug/gangster) if any, else player if wanted */
    let criminal = null, cDist = 60;
    for (const t of thugs) {
      if (!t.alive) continue;
      const d = dist2(pos.x, pos.z, t.group.position.x, t.group.position.z);
      if (d < cDist) { cDist = d; criminal = t; }
    }
    if (criminal) {
      target = { x: criminal.group.position.x, z: criminal.group.position.z };
      actor.currentTarget = { x: criminal.group.position.x, z: criminal.group.position.z, actor: criminal };
      engagingHostile = true;
    } else {
      actor.currentTarget = null;
      if (state.wanted > 0) {
        target = activeVehicle ? activeVehicle.group.position : player.pos;
        engagingHostile = true;
      } else {
        if (!actor.wanderX) { actor.wanderX = pos.x; actor.wanderZ = pos.z; actor.nextWander = rand(4, 8); }
        actor.nextWander -= dt;
        if (actor.nextWander <= 0 || dist2(pos.x, pos.z, actor.wanderX, actor.wanderZ) < 1.5) {
          actor.wanderX = clamp(pos.x + rand(-20, 20), -KC.WORLD_LIMIT + 10, KC.WORLD_LIMIT - 10);
          actor.wanderZ = clamp(pos.z + rand(-20, 20), -KC.WORLD_LIMIT + 10, KC.WORLD_LIMIT - 10);
          actor.nextWander = rand(5, 10);
        }
        target = { x: actor.wanderX, z: actor.wanderZ };
      }
    }
  } else {
    engagingHostile = true;
  }
  const tx = target.x, tz = target.z;
  const dx = tx - pos.x, dz = tz - pos.z;
  const dist = Math.hypot(dx, dz);
  const engageRange = actor.military ? (actor.engageRange || 52) : actor.type === 'cop' ? 38 : 34;

  /* Realistic bleeding trauma tick */
  if (actor.bleeding > 0) {
    actor.hp -= actor.bleeding * dt;
    if (Math.random() < dt * 2.8) spawnParticles(pos.x, 0.9, pos.z, 0x991018, 2, 1.2, 0.35, 10);
    if (actor.hp <= 0) { killActor(actor, 'bleed'); return; }
  }
  actor.suppressedTimer = Math.max(0, (actor.suppressedTimer || 0) - dt);
  const effSpeed = actor.speed * (actor.crippled ? 0.55 : 1.0);

  actor.losTimer -= dt;
  if (actor.losTimer <= 0) {
    actor.losTimer = 0.22 + Math.random() * 0.16;
    actor.hasLos = hasLineOfSight(
      new THREE.Vector3(pos.x, (pos.y || 0) + (actor.crouching ? 1.15 : 1.48), pos.z),
      new THREE.Vector3(tx, actor.currentTarget && actor.currentTarget.actor
        ? (actor.currentTarget.actor.group.position.y || 0) + 1.3
        : activeVehicle ? (activeVehicle.y || 0) + 1.0 : player.pos.y + playerHitHeight(), tz)
    );
  }

  let moveX = 0, moveZ = 0;
  let speedRatio = 1.0;

  if (actor.aiState === 'reloading') {
    actor.crouching = true;
    actor.reloadTimer -= dt;
    if (actor.reloadTimer <= 0) {
      actor.magAmmo = actor.military ? 15 : 10;
      actor.aiState = engagingHostile ? 'aiming' : 'patrol';
      actor.aimTimer = rand(0.5, 0.8);
    }
  } else if (actor.aiState === 'seeking_cover' && actor.coverPos) {
    const cd = dist2(pos.x, pos.z, actor.coverPos.x, actor.coverPos.z);
    if (cd < 1.35 || (actor.stateTimer -= dt) <= 0) {
      actor.aiState = 'in_cover';
      actor.stateTimer = rand(1.1, 2.2);
      actor.crouching = true;
    } else {
      const cdx = (actor.coverPos.x - pos.x) / cd, cdz = (actor.coverPos.z - pos.z) / cd;
      const steered = steerDirectionWhiskers(pos.x, pos.z, cdx, cdz, 1.55, actor, cd);
      moveX = steered.x * effSpeed * 1.18;
      moveZ = steered.z * effSpeed * 1.18;
      actor.crouching = false;
      speedRatio = 1.18;
    }
  } else if (actor.aiState === 'in_cover') {
    actor.crouching = true;
    actor.stateTimer -= dt;
    if (actor.stateTimer <= 0 && actor.suppressedTimer <= 0.25) {
      actor.crouching = false;
      if (engagingHostile && actor.hasLos && dist < engageRange) {
        /* Step slightly sideways to peek out of cover & take deliberate aim */
        actor.aiState = 'aiming';
        actor.aimTimer = rand(0.45, 0.72);
      } else if (actor.military && engagingHostile && ft && ft.contact && ftRole === 'base_of_fire' && dist < 64) {
        actor.aiState = 'suppressing';
        actor.burstLeft = 3 + Math.floor(Math.random() * 2);
        actor.fireTimer = 0.08;
      } else {
        actor.aiState = 'patrol';
      }
    }
  } else if (actor.military && ftRole === 'cover_retreat' && engagingHostile) {
    const cov = findCoverPosition(actor, tx, tz, { mode: 'defend', teammates: peersList });
    if (cov) {
      actor.coverPos = cov;
      actor.aiState = 'seeking_cover';
      actor.stateTimer = 3.2;
    } else {
      actor.crouching = true;
    }
  } else if (actor.military && actor.aiState === 'suppressing' && engagingHostile) {
    actor.crouching = true;
    actor.fireTimer -= dt;
    if (actor.fireTimer <= 0) {
      actor.fireTimer = actor.shootCooldown * 1.15;
      actor.burstLeft--;
      actor.magAmmo = (actor.magAmmo ?? 12) - 1;
      actor.recoilKick = 0.85;
      const from = new THREE.Vector3(pos.x, (pos.y || 0) + 1.12, pos.z);
      fireSuppressiveBurstShot(actor, from, { x: tx, y: 0, z: tz }, 'player', 0xffb46b);
      if (actor.magAmmo <= 0) {
        actor.aiState = 'reloading';
        actor.reloadTimer = 1.85;
      } else if (actor.burstLeft <= 0) {
        actor.aiState = actor.hasLos ? 'aiming' : 'in_cover';
        actor.aimTimer = rand(0.5, 0.8);
        actor.stateTimer = rand(0.8, 1.3);
      }
    }
  } else if (engagingHostile && !actor.gangster && actor.hasLos && dist < engageRange) {
    /* Deliberate Take-Aim Sequence BEFORE Firing! */
    if (actor.aiState !== 'aiming' && actor.aiState !== 'firing') {
      /* Base-of-Fire or exposed troops snap into nearby cover before engaging */
      const wantCoverChance = actor.military && ftRole === 'base_of_fire' ? 0.62 : 0.34;
      if (dist > 13 && Math.random() < wantCoverChance) {
        const cov = findCoverPosition(actor, tx, tz, { mode: 'defend', teammates: peersList });
        if (cov) {
          actor.coverPos = cov;
          actor.aiState = 'seeking_cover';
          actor.stateTimer = 3.2;
        }
      }
      if (actor.aiState !== 'seeking_cover') {
        actor.aiState = 'aiming';
        actor.aimTimer = rand(0.45, 0.74);
        actor.crouching = (dist < 24 || (actor.military && ftRole === 'base_of_fire')) && Math.random() < 0.56;
      }
    }
    if (actor.aiState === 'aiming') {
      /* Steady aiming stance — slight tactical side-step only if too close */
      if (dist < 7) {
        const dirX = dx / Math.max(0.001, dist), dirZ = dz / Math.max(0.001, dist);
        moveX = -dirX * effSpeed * 0.45;
        moveZ = -dirZ * effSpeed * 0.45;
      }
      actor.aimTimer -= dt;
      if (actor.aimTimer <= 0) {
        actor.aiState = 'firing';
        actor.burstLeft = actor.military ? ((ftRole === 'base_of_fire' ? 3 : 2) + Math.floor(Math.random() * 2) + (actor.burstBonus || 0)) : 2;
        actor.fireTimer = 0.04;
      }
    } else if (actor.aiState === 'firing') {
      actor.fireTimer -= dt;
      if (actor.fireTimer <= 0) {
        actor.fireTimer = actor.shootCooldown;
        actor.burstLeft--;
        actor.magAmmo = (actor.magAmmo ?? 12) - 1;
        actor.recoilKick = 1.0;
        hostileShoot(actor, dist);
        if (actor.magAmmo <= 0) {
          actor.aiState = 'reloading';
          actor.reloadTimer = 1.85;
          const cov = findCoverPosition(actor, tx, tz, { mode: 'defend', teammates: peersList });
          if (cov) actor.coverPos = cov;
        } else if (actor.burstLeft <= 0) {
          /* Seek cover or bound forward/flank between bursts */
          const covMode = (actor.military && ftRole === 'maneuver') ? 'advance' : 'defend';
          const cov = Math.random() < 0.65 ? findCoverPosition(actor, tx, tz, { mode: covMode, flankSign: actor.flankSign || (ft ? ft.laneSign : 1), teammates: peersList }) : null;
          if (cov) {
            actor.coverPos = cov;
            actor.aiState = 'seeking_cover';
            actor.stateTimer = 3.2;
          } else {
            actor.aiState = 'aiming';
            actor.aimTimer = rand(0.55, 0.95);
          }
        }
      }
    }
  } else {
    actor.aiState = 'patrol';
    actor.crouching = false;
    const desired = actor.type === 'cop' ? 16 : actor.tacticalRole === 'marksman' ? 28 : 14;
    if (actor.military && engagingHostile && ftRole === 'base_of_fire' && ft && ft.contact && dist < 62 && dist > 14) {
      actor.aiState = 'suppressing';
      actor.burstLeft = 3 + Math.floor(Math.random() * 2);
      actor.fireTimer = 0.1;
    } else if (actor.military && engagingHostile && ftRole === 'maneuver' && (!actor.hasLos || dist > desired + 3)) {
      const boundMode = (actor.tacticalRole === 'flanker' || (ft && ft.laneSign !== 0)) ? 'flank' : 'advance';
      const cov = findCoverPosition(actor, tx, tz, { mode: boundMode, flankSign: actor.flankSign || (ft ? ft.laneSign : 1), teammates: peersList });
      if (cov && dist2(pos.x, pos.z, cov.x, cov.z) > 2.4 && Math.random() < 0.8) {
        actor.coverPos = cov;
        actor.aiState = 'seeking_cover';
        actor.stateTimer = 3.4;
      }
    }
    if (actor.aiState === 'patrol') {
      let dirX = dx / Math.max(0.001, dist), dirZ = dz / Math.max(0.001, dist);
      if (actor.military && (actor.tacticalRole === 'flanker' || ftRole === 'maneuver') && engagingHostile && dist > 14 && dist < 48) {
        const ang = Math.atan2(dirZ, dirX) + (actor.flankSign || (ft ? ft.laneSign : 1) || 1) * 0.62;
        dirX = Math.cos(ang);
        dirZ = Math.sin(ang);
      }
      if (!actor.hasLos || dist > desired + 3) {
        const steered = steerDirectionWhiskers(pos.x, pos.z, dirX, dirZ, 1.7, actor, dist);
        moveX = steered.x * effSpeed;
        moveZ = steered.z * effSpeed;
      } else if (dist < desired - 4) {
        moveX = -dirX * effSpeed * 0.6;
        moveZ = -dirZ * effSpeed * 0.6;
      }
    }
  }

  /* Separation force so hostiles don't stack together */
  for (let i = 0; i < peersList.length; i++) {
    const other = peersList[i];
    if (other === actor || !other.alive) continue;
    const odx = pos.x - other.group.position.x;
    const odz = pos.z - other.group.position.z;
    const od2 = odx * odx + odz * odz;
    if (od2 < 1.6 * 1.6 && od2 > 0.001) {
      const od = Math.sqrt(od2);
      moveX += (odx / od) * 1.4;
      moveZ += (odz / od) * 1.4;
    }
  }

  const isMoving = Math.hypot(moveX, moveZ) > 0.25;
  if (isMoving) {
    moveWithCollision(actor, moveX * dt, moveZ * dt, 0.4);
    actor.phase += dt * 8.2 * speedRatio;
  } else {
    actor.phase += dt * 1.2;
  }
  if (actor.aiState === 'seeking_cover' && isMoving) {
    actor.heading = Math.atan2(-moveX, -moveZ);
  } else {
    actor.heading = headingToFace(pos, { x: tx, z: tz });
  }
  actor.group.rotation.y = actor.heading;
  animateTacticalNPC(actor, dt, isMoving, speedRatio);

  if (actor.gangster) {
    actor.randomShootTimer = (actor.randomShootTimer || 0) - dt;
    if (actor.randomShootTimer <= 0) {
      actor.randomShootTimer = rand(4, 10);
      randomGangShoot(actor);
    }
  }
}

function randomGangShoot(actor) {
  if (!actor.alive) return;
  const from = new THREE.Vector3(actor.group.position.x, 1.42, actor.group.position.z);
  const yaw = rand(0, Math.PI * 2);
  const pitch = rand(-0.05, 0.05);
  const dir = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  const end = from.clone().addScaledVector(dir, 60);
  const raycaster = new THREE.Raycaster(from, dir, 0, 60);
  const hits = raycaster.intersectObjects(city.rayMeshes.concat(carHitMeshes, charTargets), false);
  if (hits.length) end.copy(hits[0].point);
  /* Damage if hitting player */
  if (hits.length && hits[0].object.userData.actor === undefined && hits[0].object.userData.car === undefined) {
    /* hit wall, nothing */
  }
  if (hits.length && hits[0].object.userData.actor && hits[0].object.userData.actor === /*player*/ null) {}
  addTracer(from, end, 0xffb46b, 0.85);
  spawnParticles(from.x, from.y, from.z, 0xffcf7a, 4, 3, 0.2, 8);
  G.sound.policeShot();
  actor.model.rightArm.rotation.x = 1.45;
  setTimeout(() => { if (actor.model) actor.model.rightArm.rotation.x = 0.2; }, 120);
}

function updateCops(dt) {
  for (let i = cops.length - 1; i >= 0; i--) {
    const c = cops[i];
    if (!c.alive) { cops.splice(i, 1); continue; }
    updateHostile(c, dt, cops);
  }
}

function updateThugs(dt) {
  for (let i = thugs.length - 1; i >= 0; i--) {
    const t = thugs[i];
    if (!t.alive) { thugs.splice(i, 1); continue; }
    if (t.mountedVehicle) continue; /* Enemy convoy crews are driven by the vehicle AI */
    updateHostile(t, dt, thugs);
  }
}

function hostileShoot(actor, dist) {
  const ct = actor.currentTarget;
  const targetY = ct && ct.actor ? (ct.actor.group.position.y || 0) + 1.3 : (activeVehicle ? (activeVehicle.y || 0) + 1.1 : player.pos.y + playerHitHeight());
  const tx = ct && ct.actor ? ct.x : (activeVehicle ? activeVehicle.group.position.x : player.pos.x);
  const tz = ct && ct.actor ? ct.z : (activeVehicle ? activeVehicle.group.position.z : player.pos.z);
  const from = new THREE.Vector3(actor.group.position.x, (actor.group.position.y || 0) + (actor.crouching ? 1.1 : 1.42), actor.group.position.z);
  const to = new THREE.Vector3(tx, targetY, tz);
  if (!hasLineOfSight(from, to)) return;
  /* Crouching or sliding makes player harder to hit */
  const evasionPenalty = (player.prone ? 0.22 : (player.crouching ? 0.1 : 0)) + (player.slideTimer > 0 ? 0.16 : 0);
  const supMult = (actor.suppressedTimer || 0) > 0 ? 0.62 : 1.0;
  const hitChance = clamp((actor.accuracy - dist * 0.009 - evasionPenalty) * supMult, 0.12, 0.7);
  const hit = Math.random() < hitChance;
  if (!hit) {
    to.x += rand(-1.4, 1.4);
    to.y += rand(-0.4, 1.1);
    to.z += rand(-1.4, 1.4);
  }
  addTracer(from, to, actor.type === 'cop' ? 0xaed4ff : 0xffb46b, 0.7);
  addImpactFlash(to, actor.type === 'cop' ? 0xaed4ff : 0xffb46b, 0.45);
  spawnParticles(from.x, from.y, from.z, 0xffcf7a, 3, 2.4, 0.15, 4);
  if (actor.type === 'cop') G.sound.policeShot(); else G.sound.shoot('pistol');
  if (actor.military && G.gameMode === 'bf') suppressTeamNear('player', to.x, to.z, from.x, from.z, 7.5);
  if (hit) {
    const r = Math.random();
    const targetCrouched = ct && ct.actor ? !!ct.actor.crouching : (player.crouching || player.prone);
    const zone = targetCrouched
      ? (r < 0.16 ? 'head' : r < 0.70 ? 'upperTorso' : 'limb')
      : (r < 0.10 ? 'head' : r < 0.52 ? 'upperTorso' : r < 0.80 ? 'lowerTorso' : 'limb');
    const codDmg = (G.gameMode === 'bf' && typeof computeWeaponDamage === 'function')
      ? computeWeaponDamage({ weapon: actor.weaponSpec || BF_WEAPONS[1], distance: dist, zone })
      : actor.damage;
    if (ct && ct.actor && ct.actor.alive) {
      if (ct.actor.type === 'ally') {
        ct.actor.hp -= codDmg;
        spawnParticles(to.x, to.y, to.z, 0x9e1818, 4, 2.5, 0.3, 10);
        if (ct.actor.hp <= 0) {
          ct.actor.alive = false;
          spawnParticles(to.x, 1.1, to.z, 0x9e1818, 10, 4, 0.45, 11);
          if (G.gameMode === 'bf') {
            if (mpMatch.mode === 'tdm' && !mpMatch.ended) mpMatch.scores.enemy++;
            if (mpMatch.mode === 'ctf' && ct.actor.carryingFlag) dropFlagAt(ct.actor.carryingFlag, to.x, to.z);
          }
        }
      } else {
        damageActor(ct.actor, codDmg, to, zone === 'head', zone);
      }
    } else if (G.mode === 'playing') {
      const playerDmg = (G.gameMode === 'bf' && getMpRuleset().id !== 'hardcore') ? codDmg * 0.78 : codDmg;
      if (activeVehicle && !activeVehicle.wrecked) {
        const penetrated = damageVehicle(activeVehicle, codDmg * 1.15, to, 'small_arms');
        if (penetrated) applyPlayerDamage(playerDmg * 0.22);
      } else {
        applyPlayerDamage(playerDmg);
      }
    }
  } else if (G.sound.bulletWhiz) {
    const rightX = Math.cos(player.yaw), rightZ = -Math.sin(player.yaw);
    const dx = from.x - tx, dz = from.z - tz;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const pan = clamp((dx / len) * rightX + (dz / len) * rightZ, -1, 1);
    G.sound.bulletWhiz(pan);
  }
}

/* ============================================================
   Player Combat (ADS Spread Reduction, Dynamic Muzzle Light)
   ============================================================ */
function getShootTargets() {
  const targets = city.rayMeshes.concat(carHitMeshes, charTargets);
  if (mpMatch.ew.active && mpMatch.ew.jammerHitMesh) targets.push(mpMatch.ew.jammerHitMesh);
  if (G.gameMode === 'bf' && KC.multiplayer && KC.multiplayer.peers) {
    for (const peer of KC.multiplayer.peers.values()) {
      if (peer && peer.team !== PLAYER_TEAM && peer.rig && Array.isArray(peer.rig.hitMeshes)) {
        for (const hm of peer.rig.hitMeshes) targets.push(hm);
      }
    }
  }
  return targets;
}

const activeBullets = [];
const bulletRaycaster = new THREE.Raycaster();
const bulletBackRaycaster = new THREE.Raycaster();

function activateStoppingPower() {
  if (G.mode !== 'playing' || G.gameMode !== 'bf' || activeVehicle) return false;
  if (state.stoppingPowerAmmo > 0) {
    notify('FIELD UPGRADE', 'STOPPING POWER ACTIVE (' + state.stoppingPowerAmmo + ' RDS)', 'money');
    return false;
  }
  if (state.stoppingPowerCooldown > 0) {
    notify('FIELD UPGRADE', 'RECHARGING — ' + Math.ceil(state.stoppingPowerCooldown) + 'S', 'danger');
    return false;
  }
  const cap = getMagazineCapacity();
  state.stoppingPowerAmmo = cap;
  state.ammo[state.weapon] = cap;
  state.reloading = false;
  G.sound.reload(2);
  notify('FIELD UPGRADE', 'STOPPING POWER ROUNDS LOADED (+30% DMG)', 'money');
  updateHUD();
  return true;
}

function applyRemoteHit(msg) {
  if (!msg || G.mode !== 'playing' || G.gameMode !== 'bf') return;
  const dmg = Number(msg.damage) || 0;
  if (dmg <= 0) return;
  if (msg.zone === 'head') notify('INCOMING', 'HEADSHOT HIT', 'danger');
  else if (msg.penetrated) notify('INCOMING', 'WALLBANG HIT', 'danger');
  applyPlayerDamage(dmg);
}

function resolveBulletHit(h, bullet, originPos) {
  const w = bullet.weapon;
  const dist = bullet.distanceTraveled + originPos.distanceTo(h.point);
  const dmg = computeWeaponDamage({
    weapon: w,
    distance: dist,
    zone: 'upperTorso',
    attachments: bullet.attachments,
    penetrated: bullet.penetrated,
    stoppingPower: bullet.stoppingPower
  });
  if (h.object.userData.actor) {
    const actor = h.object.userData.actor;
    const rawPart = h.object.userData.part || 'torso';
    const zone = resolveHitZone(rawPart, h.point.y, actor.group ? actor.group.position.y : 0, !!actor.crouching);
    const zDmg = computeWeaponDamage({
      weapon: w,
      distance: dist,
      zone,
      attachments: bullet.attachments,
      penetrated: bullet.penetrated,
      stoppingPower: bullet.stoppingPower
    });
    damageActor(actor, zDmg, h.point, zone === 'head', zone);
    return true;
  }
  if (h.object.userData.peer) {
    const peer = h.object.userData.peer;
    const rawPart = h.object.userData.part || 'torso';
    const zone = resolveHitZone(rawPart, h.point.y, peer.y || 0, !!peer.crouching);
    const zDmg = computeWeaponDamage({
      weapon: w,
      distance: dist,
      zone,
      attachments: bullet.attachments,
      penetrated: bullet.penetrated,
      stoppingPower: bullet.stoppingPower
    });
    spawnParticles(h.point.x, h.point.y, h.point.z, 0xa80f22, zone === 'head' ? 14 : 7, 4.0, 0.45, 11);
    addImpactFlash(h.point, 0xb3122b, zone === 'head' ? 0.55 : 0.35);
    showHitmarker(false);
    G.sound.hitmark(false);
    if (KC.multiplayer && KC.multiplayer.broadcastPlayerHit) {
      KC.multiplayer.broadcastPlayerHit(peer.id, zDmg, zone, w.name, dist, bullet.penetrated);
    }
    return true;
  }
  if (h.object.userData.ewJammer) {
    spawnParticles(h.point.x, h.point.y, h.point.z, 0xff5b5b, 8, 4.5, 0.3, 10);
    addImpactFlash(h.point, 0xff4b4b, 0.55);
    G.sound.impact();
    showHitmarker(false);
    const jamDmg = dmg * (Array.isArray(bullet.attachments) && bullet.attachments.includes('fmj') ? 1.25 : 1.0);
    damageEwJammer(jamDmg);
    return true;
  }
  if (h.object.userData.car) {
    const hitCar = h.object.userData.car;
    spawnParticles(h.point.x, h.point.y, h.point.z, 0xffe08a, 7, 4.2, 0.28, 10);
    addImpactFlash(h.point, 0xffb13b, 0.55);
    G.sound.impact();
    const vehDmg = dmg * 0.72 * (Array.isArray(bullet.attachments) && bullet.attachments.includes('fmj') ? 1.25 : 1.0);
    const penetrated = damageVehicle(hitCar, vehDmg, h.point, 'small_arms');
    if (penetrated && !hitCar.wrecked) showHitmarker(hitCar.hp <= vehDmg);
    return true;
  }
  return false;
}

function stepBallisticBullet(bullet, dt) {
  const prevPos = bullet.pos.clone();
  bullet.vel.y -= bullet.gravity * dt;
  const speed = bullet.vel.length();
  const maxStep = Math.max(0.01, bullet.maxRange - bullet.distanceTraveled);
  const stepDist = Math.min(speed * dt, maxStep);
  if (stepDist <= 0.001) return false;
  const stepDir = bullet.vel.clone().normalize();
  bulletRaycaster.set(prevPos, stepDir);
  bulletRaycaster.far = stepDist;
  const hits = bulletRaycaster.intersectObjects(getShootTargets(), false);
  let h = null;
  for (let hi = 0; hi < hits.length; hi++) {
    if (bullet.distanceTraveled === 0 && hits[hi].distance < bullet.min3PDist) continue;
    h = hits[hi];
    break;
  }
  if (h) {
    bullet.hitEnd = h.point.clone();
    if (resolveBulletHit(h, bullet, prevPos)) {
      suppressNearbyHostiles(h.point.x, h.point.z, bullet.shooterPos.x, bullet.shooterPos.z, 9.5);
      return false;
    }
    const hitWater = G.gameMode === 'bf' && h.point.x < -145 && h.point.y < 0.2;
    if (hitWater) {
      spawnParticles(h.point.x, 0.1, h.point.z, 0xa8d8ff, 8, 4.5, 0.48, 11);
    } else {
      spawnParticles(h.point.x, h.point.y, h.point.z, 0xa8a49c, 5, 2.8, 0.36, 6);
      spawnParticles(h.point.x, h.point.y, h.point.z, 0xffd08a, 4, 4.0, 0.22, 12);
      addImpactFlash(h.point, 0xffb13b, 0.45);
    }
    G.sound.impact();
    /* Wall penetration through thin cover: probe 1.25m past impact and resume with weapon.penetration scalar. */
    const aboveGround = h.point.y - (typeof groundHeightAt === 'function' ? groundHeightAt(h.point.x, h.point.z) : 0);
    if (!bullet.penetrated && (bullet.weapon.penetration || 0) > 0 && aboveGround > 0.25 && city && city.rayMeshes) {
      const probeLen = 1.25;
      const exitProbe = h.point.clone().addScaledVector(stepDir, probeLen);
      bulletBackRaycaster.set(exitProbe, stepDir.clone().negate());
      bulletBackRaycaster.far = probeLen;
      const backHits = bulletBackRaycaster.intersectObjects(city.rayMeshes, false);
      if (backHits.length && backHits[0].distance > 0.15) {
        const thickness = probeLen - backHits[0].distance;
        if (thickness <= 1.1) {
          bullet.penetrated = true;
          bullet.distanceTraveled += originStepDist(prevPos, h.point);
          bullet.pos.copy(backHits[0].point).addScaledVector(stepDir, 0.18);
          spawnParticles(bullet.pos.x, bullet.pos.y, bullet.pos.z, 0xb8b2a6, 4, 2.4, 0.28, 6);
          return bullet.distanceTraveled < bullet.maxRange;
        }
      }
    }
    suppressNearbyHostiles(h.point.x, h.point.z, bullet.shooterPos.x, bullet.shooterPos.z, 9.5);
    return false;
  }
  bullet.pos.copy(prevPos).addScaledVector(stepDir, stepDist);
  bullet.distanceTraveled += stepDist;
  return bullet.distanceTraveled < bullet.maxRange && bullet.pos.y > -2;
}

function originStepDist(a, b) {
  return a.distanceTo(b);
}

function spawnBallisticBullet({ origin, dir, weapon, attachments, stoppingPower, min3PDist }) {
  const speed = getBulletVelocity(weapon, attachments);
  const bullet = {
    pos: origin.clone(),
    vel: dir.clone().multiplyScalar(speed),
    speed,
    gravity: 4.5,
    distanceTraveled: 0,
    maxRange: weapon.range || 180,
    weapon,
    attachments,
    penetrated: false,
    stoppingPower,
    min3PDist: min3PDist || 0,
    shooterPos: origin.clone()
  };
  /* Step an initial 18ms slice immediately so CQB (<~14m) feels snappy while preserving range travel time. */
  if (stepBallisticBullet(bullet, 0.018)) activeBullets.push(bullet);
  return bullet;
}

function updateBallisticBullets(dt) {
  if (!activeBullets.length) return;
  for (let i = activeBullets.length - 1; i >= 0; i--) {
    const alive = stepBallisticBullet(activeBullets[i], dt);
    if (!alive) activeBullets.splice(i, 1);
  }
}

const activePlayerRockets = [];
const playerRocketRaycaster = new THREE.Raycaster();
const playerRocketBodyGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.72, 6);
const playerRocketNoseGeo = new THREE.ConeGeometry(0.065, 0.22, 6);
const playerRocketFinGeo = new THREE.BoxGeometry(0.2, 0.045, 0.12);
const playerRocketBodyMat = new THREE.MeshStandardMaterial({ color: 0x4d5543, roughness: 0.72, metalness: 0.22, flatShading: true });
const playerRocketNoseMat = new THREE.MeshStandardMaterial({ color: 0x777663, roughness: 0.65, metalness: 0.32, flatShading: true });

function createPlayerRocketMesh() {
  const rocket = new THREE.Group();
  const body = new THREE.Mesh(playerRocketBodyGeo, playerRocketBodyMat);
  const nose = new THREE.Mesh(playerRocketNoseGeo, playerRocketNoseMat);
  nose.position.y = 0.45;
  rocket.add(body, nose);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(playerRocketFinGeo, playerRocketBodyMat);
    fin.position.y = -0.3;
    fin.rotation.y = i * Math.PI / 2;
    rocket.add(fin);
  }
  return rocket;
}

function launchPlayerRocket(w) {
  const direction = camera.getWorldDirection(new THREE.Vector3()).normalize();
  const start = camera.position.clone().addScaledVector(direction, 0.85);
  const mesh = createPlayerRocketMesh();
  mesh.position.copy(start);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
  scene.add(mesh);
  activePlayerRockets.push({
    mesh,
    velocity: direction.multiplyScalar(58).add(player.vel.clone().multiplyScalar(0.25)),
    life: w.range / 58,
    damage: w.damage,
    blastRadius: w.blastRadius
  });
  state.ammo[state.weapon]--;
  state.fireTimer = w.rate;
  state.muzzleTimer = 0.08;
  if (KC.multiplayer) KC.multiplayer.broadcastWeaponFire();
  state.recoilPitch += w.recoil;
  player.recoilPitch += w.recoil * 0.82;
  player.shake = Math.max(player.shake, 0.22);
  G.sound.shoot(w.sound);
  triggerGamepadRumble(0.7, 120);
  updateHUD();
}

function detonatePlayerRocket(rocket, point) {
  spawnExplosion(point.x, point.y, point.z, 1.45);
  G.sound.crash(0.9);
  const origin = new THREE.Vector3(point.x, Math.max(0.35, point.y), point.z);
  const radius = rocket.blastRadius;
  for (const list of [thugs, cops, allies]) {
    for (const actor of list) {
      if (!actor.alive) continue;
      const pos = actor.group.position;
      const distance = dist2(point.x, point.z, pos.x, pos.z);
      if (distance >= radius) continue;
      if (distance > 2.8 && !hasLineOfSight(origin, new THREE.Vector3(pos.x, 1.2, pos.z))) continue;
      const damage = rocket.damage * Math.pow(1 - distance / radius, 1.2);
      damageActor(actor, damage, new THREE.Vector3(pos.x, 1.2, pos.z), false, 'torso');
    }
  }
  const playerDistance = dist2(point.x, point.z, player.pos.x, player.pos.z);
  if (playerDistance < radius && (playerDistance < 2.8 || hasLineOfSight(origin, new THREE.Vector3(player.pos.x, 1.2, player.pos.z)))) {
    applyPlayerDamage(rocket.damage * 0.42 * Math.pow(1 - playerDistance / radius, 1.2));
  }
  for (const vehicle of cars.concat(helis, planes, boats)) {
    if (vehicle.wrecked) continue;
    const distance = dist2(point.x, point.z, vehicle.x, vehicle.z);
    if (distance >= radius + 2.5) continue;
    const damage = rocket.damage * 1.55 * Math.max(0.12, 1 - distance / (radius + 2.5));
    if (!vehicle.wrecked) showHitmarker(vehicle.hp <= damage);
    damageVehicle(vehicle, damage, new THREE.Vector3(vehicle.x, (vehicle.y || 0) + 0.8, vehicle.z), 'antitank');
  }
  if (mpMatch.ew.active && mpMatch.ew.jammerPos) {
    const jd = dist2(point.x, point.z, mpMatch.ew.jammerPos.x, mpMatch.ew.jammerPos.z);
    if (jd < radius + 2.5) damageEwJammer(rocket.damage * 1.4 * Math.max(0.2, 1 - jd / (radius + 2.5)));
  }
  suppressNearbyHostiles(point.x, point.z, player.pos.x, player.pos.z, radius * 2.3);
}

function updatePlayerRockets(dt) {
  for (let i = activePlayerRockets.length - 1; i >= 0; i--) {
    const rocket = activePlayerRockets[i];
    rocket.life -= dt;
    rocket.velocity.y -= 2.8 * dt;
    const start = rocket.mesh.position.clone();
    const end = start.clone().addScaledVector(rocket.velocity, dt);
    const segment = end.clone().sub(start);
    const segmentLength = segment.length();
    playerRocketRaycaster.set(start, segment.normalize());
    playerRocketRaycaster.far = segmentLength;
    const hits = playerRocketRaycaster.intersectObjects(getShootTargets(), false);
    let impact = hits.length ? hits[0].point : null;
    if (!impact && end.y <= 0.12) impact = new THREE.Vector3(end.x, 0.12, end.z);
    if (impact || rocket.life <= 0) {
      detonatePlayerRocket(rocket, impact || end);
      scene.remove(rocket.mesh);
      activePlayerRockets.splice(i, 1);
      continue;
    }
    rocket.mesh.position.copy(end);
    rocket.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), rocket.velocity.clone().normalize());
  }
}

function toggleWeaponReady() {
  if (G.mode !== 'playing' || activeVehicle || state.reloading || player.climbing) return;
  state.weaponLowered = !state.weaponLowered;
  if (state.weaponLowered) player.aiming = false;
  notify('WEAPON', state.weaponLowered ? 'WEAPON LOWERED' : 'WEAPON READY');
}

function tryMelee() {
  if (G.mode !== 'playing' || activeVehicle || player.climbing || state.reloading || state.meleeTimer > 0) return;
  state.meleeTimer = 0.6;
  const forward = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const origin = new THREE.Vector3(player.pos.x, player.pos.y + player.currentEye, player.pos.z);
  let target = null;
  let nearest = 2.0;
  for (const actor of thugs.concat(cops, peds, allies)) {
    if (!actor.alive || (G.gameMode === 'bf' && actor.team === PLAYER_TEAM)) continue;
    const pos = actor.group.position;
    const offset = new THREE.Vector3(pos.x - player.pos.x, 0, pos.z - player.pos.z);
    const distance = offset.length();
    if (distance < 0.01 || distance >= nearest || offset.dot(forward) / distance < 0.65) continue;
    const hitPoint = new THREE.Vector3(pos.x, pos.y + 1.1, pos.z);
    if (!hasLineOfSight(origin, hitPoint)) continue;
    target = actor;
    nearest = distance;
  }
  G.sound.melee(!!target);
  triggerGamepadRumble(target ? 0.4 : 0.15, 85);
  if (target) {
    const pos = target.group.position;
    damageActor(target, 55, new THREE.Vector3(pos.x, pos.y + 1.1, pos.z), false, 'torso');
  }
}

function tryShoot() {
  if (G.mode !== 'playing') return;
  if (!activeVehicle && (player.climbing || state.weaponLowered || state.meleeTimer > 0)) return;
  const canShootInVehicle = !!activeVehicle && !hasNativeWeapons(activeVehicle);
  if (activeVehicle && !canShootInVehicle) return;
  if (state.reloading) return;
  const w = getWeaponSpec();
  if (state.fireTimer > 0) return;
  if (state.ammo[state.weapon] <= 0) {
    startReload();
    return;
  }
  if (w.kind === 'rocket') {
    launchPlayerRocket(w);
    return;
  }
  state.ammo[state.weapon]--;
  const useStoppingPower = G.gameMode === 'bf' && state.stoppingPowerAmmo > 0;
  if (useStoppingPower) {
    state.stoppingPowerAmmo--;
    if (state.stoppingPowerAmmo === 0) state.stoppingPowerCooldown = 45;
  }
  state.fireTimer = w.rate;
  state.muzzleTimer = 0.055;
  if (KC.multiplayer) KC.multiplayer.broadcastWeaponFire();

  /* Crouch and ADS significantly tighten spread and recoil */
  const adsMult = lerp(1.0, 0.35, player.adsBlend);
  const crouchMult = player.prone ? 0.42 : (player.crouching ? 0.65 : 1.0);
  const speed = Math.hypot(player.vel.x, player.vel.z);
  const moveMult = 1 + clamp(speed / 5.2, 0, 1) * 1.6;
  const equipped = getWeaponAttachments();
  const hasScope = equipped.includes('scope');
  const hasGrip = equipped.includes('grip');
  const hasAngledGrip = equipped.includes('angled_grip');
  const hasMuzzleBrake = equipped.includes('muzzle_brake');
  const hasLaser = equipped.includes('laser');
  const hasFmj = equipped.includes('fmj');
  const hasSilencer = equipped.includes('silencer');
  const recoilMult = (hasGrip ? 0.6 : 1.0) * (hasMuzzleBrake ? 0.78 : 1.0) * (hasAngledGrip ? 0.88 : 1.0);
  /* ADS accuracy now scales with the equipped optic; scope attachment keeps its flat bonus */
  const opticSpread = player.adsBlend > 0.5 ? getOptic().spreadMult : 1.0;
  const spreadMult = Math.min(hasScope ? 0.5 : 1.0, opticSpread);
  const laserSpreadMult = hasLaser ? (player.adsBlend < 0.5 ? 0.72 : 0.88) : 1.0;
  const effRecoil = w.recoil * adsMult * crouchMult * recoilMult;
  const effSpread = (w.spread * adsMult * crouchMult * spreadMult * laserSpreadMult) * (activeVehicle ? 1.4 : moveMult);

  state.recoilPitch += effRecoil + rand(0, 0.004);
  state.recoilYaw += rand(-0.004, 0.004) * adsMult;
  player.recoilPitch += effRecoil * 0.82;
  player.recoilYaw += rand(-0.003, 0.003) * adsMult;
  player.shake = Math.max(player.shake, 0.11 * adsMult);

  G.sound.shoot(w.sound, hasSilencer);
  triggerGamepadRumble(state.weapon === 1 ? 0.38 : 0.25, 70);
  updateHUD();

  const origin = camera.position.clone();
  const pellets = w.pellets || 1;
  let lastEnd = origin.clone().addScaledVector(camera.getWorldDirection(new THREE.Vector3()), w.range);
  const min3PDist = (player.cameraMode === '3p' && !activeVehicle) ? Math.max(0.8, (player.camDist || 2.4) - 0.55) : 0;
  for (let pi = 0; pi < pellets; pi++) {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    /* Realistic buckshot choke: center pellets tight, outer pellets form pattern */
    const pSpread = pellets > 1 ? (pi === 0 ? effSpread * 0.35 : effSpread * 1.45) : effSpread;
    dir.x += rand(-1, 1) * pSpread;
    dir.y += rand(-1, 1) * pSpread;
    dir.z += rand(-1, 1) * pSpread;
    dir.normalize();
    if (G.gameMode === 'bf') {
      const b = spawnBallisticBullet({ origin, dir, weapon: w, attachments: equipped, stoppingPower: useStoppingPower, min3PDist });
      lastEnd = b.hitEnd ? b.hitEnd.clone() : origin.clone().addScaledVector(dir, Math.min(w.range, 95));
      continue;
    }
    raycaster.set(origin, dir);
    raycaster.far = w.range;
    const hits = raycaster.intersectObjects(getShootTargets(), false);
    let end = origin.clone().addScaledVector(dir, w.range);
    let h = null;
    for (let hi = 0; hi < hits.length; hi++) {
      if (hits[hi].distance < min3PDist) continue;
      h = hits[hi];
      break;
    }
    if (h) {
      end = h.point.clone();
      if (h.object.userData.actor) {
        const actor = h.object.userData.actor;
        const part = h.object.userData.part || 'torso';
        const head = part === 'head';
        const dist = origin.distanceTo(h.point);
        let falloff;
        if (pellets > 1) {
          /* Shotgun: lethal full stopping power within 11m, sharp falloff at range */
          falloff = dist <= 11 ? 1.0 : clamp(1 - ((dist - 11) / Math.max(1, w.range - 11)) * (1 - (w.falloff || 0.18)), w.falloff || 0.18, 1);
        } else {
          falloff = clamp(1 - (dist / w.range) * (1 - (w.falloff || 0.6)), w.falloff || 0.6, 1);
        }
        let partMult = 1.0;
        if (part === 'head') partMult = (w.headMult || 3.2);
        else if (part === 'torso') partMult = (w.torsoMult || 0.96);
        else if (part === 'limb') partMult = (w.limbMult || 0.48);
        /* Ultra-realistic lethality: any headshot is fatal; point-blank rifle/shotgun chest hits are fatal */
        if (part === 'head') partMult = Math.max(partMult, (130 * pellets) / Math.max(1, w.damage));
        else if (part === 'torso' && pellets === 1 && dist < 7.5 && state.weapon >= 1) partMult = Math.max(partMult, 1.85);
        const dmg = (w.damage / pellets) * partMult * falloff;
        damageActor(actor, dmg, h.point, head, part);
      } else if (h.object.userData.ewJammer) {
        spawnParticles(h.point.x, h.point.y, h.point.z, 0xff5b5b, 8, 4.5, 0.3, 10);
        addImpactFlash(h.point, 0xff4b4b, 0.55);
        G.sound.impact();
        showHitmarker(false);
        damageEwJammer((w.damage / pellets) * (hasFmj ? 1.25 : 1.0));
      } else if (h.object.userData.car) {
        const hitCar = h.object.userData.car;
        spawnParticles(h.point.x, h.point.y, h.point.z, 0xffe08a, 7, 4.2, 0.28, 10);
        addImpactFlash(h.point, 0xffb13b, 0.55);
        G.sound.impact();
        const vehDmg = (w.damage / pellets) * (pellets > 1 ? 0.65 : 0.72) * (hasFmj ? 1.25 : 1.0);
        const penetrated = damageVehicle(hitCar, vehDmg, h.point, 'small_arms');
        if (penetrated && !hitCar.wrecked) showHitmarker(hitCar.hp <= vehDmg);
      } else {
        /* Concrete dust & ricochet sparks (or water splash on river) */
        const hitWater = G.gameMode === 'bf' && h.point.x < -145 && h.point.y < 0.2;
        if (hitWater) {
          spawnParticles(h.point.x, 0.1, h.point.z, 0xa8d8ff, 8, 4.5, 0.48, 11);
        } else {
          spawnParticles(h.point.x, h.point.y, h.point.z, 0xa8a49c, 5, 2.8, 0.36, 6);
          spawnParticles(h.point.x, h.point.y, h.point.z, 0xffd08a, 4, 4.0, 0.22, 12);
          addImpactFlash(h.point, 0xffb13b, 0.45);
        }
        G.sound.impact();
      }
    }
    lastEnd = end;
  }

  let muzzle;
  if (player.cameraMode === '3p' && playerRig) {
    muzzle = new THREE.Vector3();
    playerRig.gunGroup.getWorldPosition(muzzle);
  } else {
    const mx = lerp(0.23, 0.0, player.adsBlend);
    muzzle = camera.localToWorld(new THREE.Vector3(mx, -0.15, -0.85));
  }
  addTracer(muzzle, lastEnd, hasSilencer ? 0x9aa8b8 : 0xffd08a, hasSilencer ? 0.35 : 0.88);
  combatFlashLight.position.copy(muzzle);
  combatFlashLight.intensity = hasSilencer ? 4 : 26;
  if (hasSilencer) state.muzzleTimer = 0.015;
  /* Eject spinning brass shell casing & subtle gunsmoke puff */
  const rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const breachPos = camera.localToWorld(new THREE.Vector3(lerp(0.24, 0.08, player.adsBlend), -0.14, -0.45));
  ejectShellCasing(breachPos, rightVec);
  spawnGunsmoke(muzzle, hasSilencer ? 0.11 : 0.18, false);
  postUniforms.uChroma.value = Math.min(0.45, postUniforms.uChroma.value + (state.weapon >= 2 ? 0.18 : 0.05));

  if (KC.multiplayer) KC.multiplayer.broadcastShot(muzzle, lastEnd, 0xffd08a);

  /* Tactical suppression: bullets landing near NPCs make them flinch, duck & seek cover */
  suppressNearbyHostiles(lastEnd.x, lastEnd.z, player.pos.x, player.pos.z, 9.5);
  if (G.gameMode === 'bf') reportFireteamContact('player', 0, lastEnd.x, lastEnd.z, lastEnd.y);

  if (!hasSilencer) {
    scarePeds(player.pos.x, player.pos.z, 24);
    const isOfficer = G.gameMode !== 'bf' && RP_ROLES[rpRole] && RP_ROLES[rpRole].friendlyCops;
    if (!isOfficer && state.wanted === 0 && cops.some((c) => c.alive && dist2(c.group.position.x, c.group.position.z, player.pos.x, player.pos.z) < 30)) {
      addWanted(1, 'POLICE WITNESSED GUNFIRE');
    }
  }
}

/* ============================================================
   Throwable Frag Grenades [G] with Physics & PS1 Explosions
   ============================================================ */
const activeGrenades = [];
function throwGrenade() {
  if (G.mode !== 'playing' || activeVehicle) return;
  if ((state.grenades ?? 3) <= 0) {
    notify('ORDNANCE', 'OUT OF FRAG GRENADES', 'danger');
    return;
  }
  state.grenades = (state.grenades ?? 3) - 1;
  const gEl = $('hud-grenades');
  if (gEl) gEl.textContent = 'GRENADE x' + state.grenades + ' [G]';
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  const start = camera.position.clone().addScaledVector(dir, 0.7);
  const mesh = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.11, 0),
    new THREE.MeshStandardMaterial({ color: 0x3b4a2e, roughness: 0.7, metalness: 0.35, flatShading: true })
  );
  mesh.position.copy(start);
  const blink = new THREE.Mesh(new THREE.SphereGeometry(0.04, 4, 4), new THREE.MeshBasicMaterial({ color: 0xff3b3b, toneMapped: false }));
  blink.position.y = 0.1;
  mesh.add(blink);
  scene.add(mesh);
  activeGrenades.push({
    mesh, blink,
    vx: dir.x * 18 + player.vel.x * 0.4,
    vy: dir.y * 16 + 4.8,
    vz: dir.z * 18 + player.vel.z * 0.4,
    fuse: 2.1
  });
  G.sound.ui();
  notify('ORDNANCE', 'FRAG OUT!', '');
}

function updateGrenades(dt) {
  for (let i = activeGrenades.length - 1; i >= 0; i--) {
    const g = activeGrenades[i];
    g.fuse -= dt;
    g.vy -= 18 * dt;
    const nx = g.mesh.position.x + g.vx * dt;
    const ny = g.mesh.position.y + g.vy * dt;
    const nz = g.mesh.position.z + g.vz * dt;
    if (collidesCircle(nx, nz, 0.18, false, null, ny)) {
      g.vx *= -0.45;
      g.vz *= -0.45;
    } else {
      g.mesh.position.x = nx;
      g.mesh.position.z = nz;
    }
    const floorY = groundHeightAt(g.mesh.position.x, g.mesh.position.z) + 0.12;
    if (ny < floorY) {
      g.mesh.position.y = floorY;
      g.vy = Math.abs(g.vy) * 0.38;
      g.vx *= 0.72;
      g.vz *= 0.72;
    } else {
      g.mesh.position.y = ny;
    }
    g.mesh.rotation.x += dt * 7;
    g.mesh.rotation.z += dt * 5;
    g.blink.visible = Math.floor(g.fuse * 10) % 2 === 0;
    if (g.fuse <= 0) {
      const p = g.mesh.position;
      const origin = new THREE.Vector3(p.x, Math.max(0.35, p.y + 0.25), p.z);
      spawnExplosion(p.x, p.y, p.z, 1.55);
      G.sound.crash(0.9);
      /* Realistic M67 Frag Grenade: 0-6m lethal blast, 6-16m LOS-checked shrapnel + bleeding */
      const killR = 6.0;
      const fragR = 16.5;
      for (const list of [thugs, cops, peds]) {
        for (const a of list) {
          if (!a.alive) continue;
          const ax = a.group.position.x, az = a.group.position.z;
          const d = dist2(p.x, p.z, ax, az);
          if (d >= fragR) continue;
          const exposed = hasLineOfSight(origin, new THREE.Vector3(ax, (a.group.position.y || 0) + (a.crouching ? 0.9 : 1.35), az));
          if (!exposed && d > 3.2) continue; /* Hard concrete/sandbag cover shields from shrapnel! */
          const dmg = d <= killR ? 220 : (155 * Math.pow(1 - (d - killR) / (fragR - killR), 1.35));
          const part = d <= killR ? 'torso' : 'limb';
          damageActor(a, dmg, new THREE.Vector3(ax, 1.2, az), false, part);
          if (a.alive) {
            a.bleeding = Math.max(a.bleeding || 0, 10.5);
            a.crippled = true;
          }
        }
      }
      /* Player fragmentation damage (respects hard cover & crouching!) */
      const pd = dist2(p.x, p.z, player.pos.x, player.pos.z);
      if (pd < fragR * 0.9) {
        const pExposed = hasLineOfSight(origin, new THREE.Vector3(player.pos.x, player.pos.y + playerHitHeight(), player.pos.z));
        if (pExposed || pd < 3.0) {
          const pDmg = pd <= killR ? 95 * (1 - pd / (killR * 1.4)) : 48 * (1 - (pd - killR) / (fragR * 0.9 - killR));
          applyPlayerDamage(Math.max(12, pDmg));
        }
      }
      /* Vehicle structural blast damage (can blow off parts, ignite, or detonate vehicles!) */
      const allV = cars.concat(helis, planes, boats);
      for (const v of allV) {
        if (v.wrecked) continue;
        const vd = dist2(p.x, p.z, v.x, v.z);
        if (vd < 13.5) {
          damageVehicle(v, 225 * (1 - vd / 13.5), new THREE.Vector3(v.x, (v.y || 0) + 0.8, v.z), 'explosive');
        }
      }
      if (mpMatch.ew.active && mpMatch.ew.jammerPos) {
        const jd = dist2(p.x, p.z, mpMatch.ew.jammerPos.x, mpMatch.ew.jammerPos.z);
        if (jd < 12) damageEwJammer(220 * (1 - jd / 12));
      }
      suppressNearbyHostiles(p.x, p.z, p.x, p.z, 22);
      scene.remove(g.mesh);
      activeGrenades.splice(i, 1);
    }
  }
}

function damageActor(actor, amount, point, headshot = false, part = 'torso') {
  if (!actor.alive) return;
  actor.hp -= amount;
  actor.flinchTimer = 0.45;
  /* Disrupt NPC aim on hit */
  if (actor.aiState === 'aiming' || actor.aiState === 'firing') {
    actor.aimTimer = Math.max(actor.aimTimer || 0, 0.42);
  }
  /* Realistic trauma: bleeding, crippling limb wounds & immediate cover-seeking */
  if (part === 'limb') {
    actor.crippled = true;
    actor.bleeding = Math.max(actor.bleeding || 0, 6.5);
  } else if (part === 'torso' || part === 'upperTorso' || part === 'lowerTorso') {
    actor.bleeding = Math.max(actor.bleeding || 0, 9.5);
  }
  spawnParticles(point.x, point.y, point.z, 0xa80f22, headshot ? 16 : 8, headshot ? 4.8 : 3.6, 0.52, 11);
  addImpactFlash(point, 0xb3122b, headshot ? 0.55 : 0.35);
  showHitmarker(false);
  G.sound.hitmark(false);
  actor.scared = 10;
  actor.fleeX = player.pos.x;
  actor.fleeZ = player.pos.z;
  if (actor.hp <= 0) {
    if (headshot) notify('BALLISTICS', 'HEADSHOT — INSTANT KILL', 'money');
    killActor(actor, headshot ? 'headshot' : 'shot');
  } else if (actor.type === 'thug' || actor.type === 'cop') {
    if (G.gameMode === 'bf' && actor.military) {
      reportFireteamContact('enemy', getFireteamId(actor), player.pos.x, player.pos.z, player.pos.y + 1.2);
    }
    /* Wounded combatant immediately breaks off & sprints for nearest hard cover */
    const cov = findCoverPosition(actor, player.pos.x, player.pos.z, { mode: 'defend' });
    if (cov) {
      actor.coverPos = cov;
      actor.aiState = 'seeking_cover';
      actor.stateTimer = 3.5;
    } else {
      actor.crouching = true;
    }
  }
}

function killActor(actor, cause = 'shot') {
  if (!actor.alive) return;
  actor.alive = false;
  /* Remove floating ID tag so it dies with the character */
  if (actor._tag) {
    if (actor._tag.sprite.parent) actor._tag.sprite.parent.remove(actor._tag.sprite);
    actor._tag.mat.dispose();
    actor._tag.tex.dispose();
    actor._tag = null;
    const ti = entityTags.findIndex((t) => t.entity === actor);
    if (ti >= 0) entityTags.splice(ti, 1);
  }
  removeCharacterTargets(actor);
  const p = actor.group.position;
  spawnParticles(p.x, 1.2, p.z, 0xa80f22, 16, 5, 0.6, 12);
  addShockwave(p.x, p.z, 0xb3122b, 2.2);
  showHitmarker(true);
  G.sound.hitmark(true);
  state.kills++;

  if (actor.type === 'ped') {
    addWanted(1, 'CIVILIAN KILLED');
    notify('CIVILIAN', 'CIVILIAN DOWN', 'danger');
    G.sound.scream();
    scarePeds(p.x, p.z, 30);
    if (activeVehicle && Math.abs(activeVehicle.speed) > 4) addWanted(1, 'HIT AND RUN');
  } else if (actor.type === 'cop') {
    addWanted(1, 'OFFICER DOWN');
    notify('POLICE', 'OFFICER DOWN', 'danger');
    G.sound.wanted();
    spawnWorldPickup(p.x, p.z, 'armor');
  } else if (actor.type === 'thug') {
    state.cash += actor.isHvt ? 180 : 60;
    notify('CASH', actor.isHvt ? 'HVT ELIMINATED  +$180' : (G.gameMode === 'bf' ? 'HOSTILE DOWN  +$60' : 'VIPER DOWN  +$60'), 'money');
    G.sound.money();
    spawnWorldPickup(p.x, p.z, Math.random() < 0.65 ? 'cash' : 'armor');
    if (G.gameMode === 'bf') {
      if (mpMatch.mode === 'tdm' && !mpMatch.ended) {
        mpMatch.scores.player += actor.isHvt ? 3 : 1;
        if (mpMatch.tdm.hvt === actor) mpMatch.tdm.hvt = null;
      }
      if (mpMatch.mode === 'ctf' && actor.carryingFlag) {
        dropFlagAt(actor.carryingFlag, p.x, p.z);
      }
      if (mpMatch.mode === 'base_defense') {
        mpMatch.defense.waveRemaining = Math.max(0, mpMatch.defense.waveRemaining - 1);
        if (actor.isBoss) notify('DEFENSE', 'AXIS COMMANDER ELIMINATED!', 'money');
      }
    }
    if (state.contract.stage === 'fight') {
      state.contract.remaining = Math.max(0, state.contract.remaining - 1);
      updateObjective();
      if (state.contract.remaining <= 0) completeContract();
    }
  }

  actor.group.rotation.z = Math.PI / 2;
  actor.group.position.y = 0.28;
  actor.group.position.x += rand(-0.3, 0.3);
  actor.group.position.z += rand(-0.3, 0.3);
  corpses.push({ group: actor.group, t: 8 });
  updateHUD();
}

function updateCorpses(dt) {
  for (let i = corpses.length - 1; i >= 0; i--) {
    const c = corpses[i];
    c.t -= dt;
    if (c.t < 1) c.group.position.y -= dt * 0.15;
    if (c.t <= 0) {
      scene.remove(c.group);
      corpses.splice(i, 1);
    }
  }
}

/* ============================================================
   3D Spinning World Pickups (Cash Bundles, Armor Vests & Health)
   ============================================================ */
const worldPickups = [];

function spawnWorldPickup(x, z, kind = 'cash', permanent = false) {
  const g = new THREE.Group();
  const isCash = kind === 'cash';
  const colorHex = isCash ? 0x6ee7a8 : 0x65b8ff;
  const ringMat = new THREE.MeshBasicMaterial({
    color: colorHex, transparent: true, opacity: 0.65, side: THREE.DoubleSide, toneMapped: false
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 14), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  g.add(ring);

  const itemGroup = new THREE.Group();
  itemGroup.position.y = 0.48;
  if (isCash) {
    const billMat = new THREE.MeshStandardMaterial({ color: 0x2e8b57, roughness: 0.6, emissive: 0x164a2c, emissiveIntensity: 0.35 });
    const bandMat = new THREE.MeshBasicMaterial({ color: 0xffd26a, toneMapped: false });
    const stack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.18, 0.26), billMat);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.19, 0.27), bandMat);
    itemGroup.add(stack, band);
  } else {
    const vestMat = new THREE.MeshStandardMaterial({ color: 0x2b6cb0, roughness: 0.45, metalness: 0.35, emissive: 0x153e6b, emissiveIntensity: 0.35 });
    const crossMat = new THREE.MeshBasicMaterial({ color: 0x57e6c2, toneMapped: false });
    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.22), vestMat);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.24), crossMat);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.24), crossMat);
    itemGroup.add(vest, crossH, crossV);
  }
  g.add(itemGroup);
  g.position.set(x, 0.14, z);
  scene.add(g);

  const pickup = { group: g, itemGroup, ring, x, z, kind, timer: permanent ? 9999 : 35, phase: rand(0, 6.28) };
  worldPickups.push(pickup);
  return pickup;
}

function clearWorldPickups() {
  for (const p of worldPickups) scene.remove(p.group);
  worldPickups.length = 0;
}

function spawnCityPickups() {
  clearWorldPickups();
  const spots = [
    { x: 0, z: 4, kind: 'cash' },
    { x: -12, z: 18, kind: 'armor' },
    { x: 18, z: 12, kind: 'cash' },
    { x: 40, z: 32, kind: 'cash' },
    { x: -34, z: 62, kind: 'armor' },
    { x: 92, z: 58, kind: 'cash' },
    { x: 128, z: -18, kind: 'armor' },
    { x: -8, z: -56, kind: 'cash' },
    { x: 48, z: 92, kind: 'armor' },
    { x: -88, z: -20, kind: 'cash' }
  ];
  for (const s of spots) {
    if (!collidesCircle(s.x, s.z, 0.4)) spawnWorldPickup(s.x, s.z, s.kind, true);
  }
}

/* ============================================================
   Building Interiors (enterable rooms)
   ============================================================ */
const INTERIOR_ORIGIN = { x: 5000, z: 5000 };

function buildInterior(name, theme = 'apartment') {
  const group = new THREE.Group();
  group.visible = false;
  const floorMat = new THREE.MeshStandardMaterial({ color: theme === 'shop' ? 0x3a3a42 : theme === 'warehouse' ? 0x2a2a30 : 0x4a3a30, roughness: 0.9 });
  const wallMat = new THREE.MeshStandardMaterial({ color: theme === 'shop' ? 0x5a5a62 : theme === 'warehouse' ? 0x3a3a42 : 0x6a5a4a, roughness: 0.85 });
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0x222228, roughness: 0.9 });
  const W = 12, D = 14, H = 3.2;
  /* Floor */
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 0);
  floor.receiveShadow = true;
  group.add(floor);
  /* Ceiling */
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, H, 0);
  group.add(ceil);
  /* Walls */
  const wallN = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.2), wallMat);
  wallN.position.set(0, H / 2, -D / 2);
  group.add(wallN);
  const wallS = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.2), wallMat);
  wallS.position.set(0, H / 2, D / 2);
  group.add(wallS);
  const wallE = new THREE.Mesh(new THREE.BoxGeometry(0.2, H, D), wallMat);
  wallE.position.set(W / 2, H / 2, 0);
  group.add(wallE);
  const wallW = new THREE.Mesh(new THREE.BoxGeometry(0.2, H, D), wallMat);
  wallW.position.set(-W / 2, H / 2, 0);
  group.add(wallW);
  /* Doorway cutout in south wall (visual only) */
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.4, 0.25), new THREE.MeshStandardMaterial({ color: 0x2a1a12, roughness: 0.7 }));
  doorFrame.position.set(0, 1.2, D / 2 - 0.05);
  group.add(doorFrame);

  /* Furniture based on theme */
  if (theme === 'shop') {
    /* Gun counter */
    const counter = new THREE.Mesh(new THREE.BoxGeometry(6, 1.0, 1.2), new THREE.MeshStandardMaterial({ color: 0x2a2218, roughness: 0.6 }));
    counter.position.set(0, 0.5, -4);
    group.add(counter);
    /* Display cases */
    for (const ox of [-4, 4]) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.6, 0.8), new THREE.MeshStandardMaterial({ color: 0x1a1a22, roughness: 0.4, metalness: 0.6 }));
      c.position.set(ox, 0.8, -5.5);
      group.add(c);
    }
    /* Shelves */
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(10, 2.2, 0.3), new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.7 }));
    shelf.position.set(0, 1.1, -6.5);
    group.add(shelf);
  } else if (theme === 'warehouse') {
    /* Crates */
    for (let i = 0; i < 6; i++) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), new THREE.MeshStandardMaterial({ color: KC.pick([0x5a4a30, 0x4a3a28, 0x6a5a38]), roughness: 0.9 }));
      crate.position.set(-4 + (i % 3) * 3.5, 0.8, -4 + Math.floor(i / 3) * 3.5);
      crate.rotation.y = rand(0, 0.5);
      group.add(crate);
    }
    /* Forklift */
    const fl = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 2.0), new THREE.MeshStandardMaterial({ color: 0xd98a26, roughness: 0.5 }));
    fl.position.set(4, 0.6, 4);
    group.add(fl);
  } else {
    /* Apartment: couch, table, bed */
    const couch = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.9, 1.2), new THREE.MeshStandardMaterial({ color: 0x3b4a6b, roughness: 0.85 }));
    couch.position.set(-3, 0.45, -4);
    group.add(couch);
    const table = new THREE.Mesh(new THREE.BoxGeometry(2, 0.1, 1.2), new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.7 }));
    table.position.set(2, 0.6, -2);
    group.add(table);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.6, 3.4), new THREE.MeshStandardMaterial({ color: 0x8a7a6a, roughness: 0.9 }));
    bed.position.set(4, 0.3, 4);
    group.add(bed);
    const tv = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.4, 0.15), new THREE.MeshStandardMaterial({ color: 0x111118, roughness: 0.3, metalness: 0.5 }));
    tv.position.set(-4, 1.6, -6.5);
    group.add(tv);
  }
  /* Light */
  const light = new THREE.PointLight(0xfff0d0, 1.6, 18, 2);
  light.position.set(0, 2.8, 0);
  group.add(light);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 4), new THREE.MeshBasicMaterial({ color: 0xfff0d0, toneMapped: false }));
  bulb.position.set(0, 2.9, 0);
  group.add(bulb);

  group.position.set(INTERIOR_ORIGIN.x, 0, INTERIOR_ORIGIN.z);
  scene.add(group);
  group.visible = false;
  return group;
}

const interiorDoors = [];
function spawnInteriors() {
  interiors.length = 0;
  interiorDoors.length = 0;
  const defs = [
    { name: 'Gun Shop Interior', theme: 'shop', door: { x: -6.5, z: 24.5 } },
    { name: 'Warehouse Interior', theme: 'warehouse', door: { x: 92, z: 60 } },
    { name: 'Apartment Interior', theme: 'apartment', door: { x: -8, z: -54 } }
  ];
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i];
    const g = buildInterior(d.name, d.theme);
    g.position.set(INTERIOR_ORIGIN.x + i * 30, 0, INTERIOR_ORIGIN.z);
    interiors.push({ group: g, name: d.name, theme: d.theme, origin: { x: g.position.x, z: g.position.z }, door: d.door });
    interiorDoors.push({ x: d.door.x, z: d.door.z, interiorIndex: i });
  }
}

function findNearestInteriorDoor() {
  if (activeVehicle || !interiorDoors.length) return null;
  let best = null, bestD = 2.6;
  for (const d of interiorDoors) {
    const dd = dist2(player.pos.x, player.pos.z, d.x, d.z);
    if (dd < bestD) { bestD = dd; best = d; }
  }
  return best;
}

function enterInterior(door) {
  if (!door || activeInterior !== null) return;
  const idx = door.interiorIndex;
  const interior = interiors[idx];
  if (!interior) return;
  interiorReturnPos = { x: player.pos.x, z: player.pos.z, yaw: player.yaw };
  activeInterior = interior;
  interior.group.visible = true;
  player.pos.set(interior.origin.x, 0, interior.origin.z + 4);
  player.yaw = Math.PI;
  G.sound.ui();
  notify('INTERIOR', 'ENTERED ' + interior.name.toUpperCase(), '');
  updateHUD();
}

function exitInterior() {
  if (!activeInterior) return;
  activeInterior.group.visible = false;
  if (interiorReturnPos) {
    player.pos.set(interiorReturnPos.x, 0, interiorReturnPos.z);
    player.yaw = interiorReturnPos.yaw;
  }
  activeInterior = null;
  interiorReturnPos = null;
  G.sound.ui();
  updateHUD();
}

function updateWorldPickups(dt) {
  const px = activeVehicle ? activeVehicle.x : player.pos.x;
  const pz = activeVehicle ? activeVehicle.z : player.pos.z;

  for (let i = worldPickups.length - 1; i >= 0; i--) {
    const p = worldPickups[i];
    p.timer -= dt;
    if (p.timer <= 0) {
      scene.remove(p.group);
      worldPickups.splice(i, 1);
      continue;
    }
    const d = dist2(p.x, p.z, px, pz);
    p.group.visible = d < 120;
    if (!p.group.visible) continue;

    p.phase += dt * 3.2;
    p.itemGroup.rotation.y = p.phase;
    p.itemGroup.position.y = 0.46 + Math.sin(p.phase * 1.4) * 0.09;

    /* Magnetic pull when within 3.6m */
    if (d < 3.6 && d > 0.1) {
      p.x = lerp(p.x, px, dt * 9);
      p.z = lerp(p.z, pz, dt * 9);
      p.group.position.set(p.x, 0.14, p.z);
    }
    if (d < 1.45) {
      if (p.kind === 'cash') {
        const amt = 85;
        state.cash += amt;
        notify('PICKUP', 'STREET STASH  +$' + amt, 'money');
        G.sound.money();
        spawnParticles(p.x, 0.8, p.z, 0x6ee7a8, 12, 3.5, 0.45, 4);
      } else {
        state.armor = Math.min(100, state.armor + 30);
        state.health = Math.min(100, state.health + 20);
        notify('PICKUP', 'TACTICAL VEST & MEDKIT (+30 ARMOR)', '');
        G.sound.ui();
        spawnParticles(p.x, 0.8, p.z, 0x65b8ff, 12, 3.5, 0.45, 4);
      }
      scene.remove(p.group);
      worldPickups.splice(i, 1);
      updateHUD();
    }
  }
}

function findNearestVendorCart() {
  if (activeVehicle || !city || !city.vendorCarts) return null;
  let best = null, bestD = 3.6;
  for (const c of city.vendorCarts) {
    const d = dist2(player.pos.x, player.pos.z, c.x, c.z);
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

function findNearestShop() {
  if (activeVehicle || !city || !city.shops) return null;
  let best = null, bestD = 4.0;
  for (const s of city.shops) {
    const d = dist2(player.pos.x, player.pos.z, s.x, s.z);
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

function findNearestAttachmentPickup() {
  if (activeVehicle || getWeaponSpec().kind === 'rocket' || !city || !city.attachmentPickups) return null;
  let best = null, bestD = 2.6;
  for (const p of city.attachmentPickups) {
    if (p.picked) continue;
    const d = dist2(player.pos.x, player.pos.z, p.x, p.z);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

function equipAcquiredAttachment(type) {
  if (getWeaponSpec().kind === 'rocket' || !KC.WEAPON_ATTACHMENTS.includes(type)) return false;
  if (getWeaponAttachments().includes(type)) return false;
  const config = KC.getWeaponCustomization(KC.charConfig, G.gameMode, state.weapon);
  if (config.attachments !== null) {
    saveWeaponCustomization(state.weapon, { ...config, attachments: [...config.attachments, type] });
  } else {
    player.attachments.push(type);
    rebuildPlayerRig();
  }
  return true;
}

function pickupAttachment(pickup) {
  if (!pickup || pickup.picked || getWeaponSpec().kind === 'rocket' || !KC.WEAPON_ATTACHMENTS.includes(pickup.type)) return;
  pickup.picked = true;
  if (pickup.mesh) { pickup.mesh.visible = false; }
  if (equipAcquiredAttachment(pickup.type)) {
    notify('ATTACHMENT', ATTACHMENTS[pickup.type].name + ' ACQUIRED', 'money');
  } else {
    notify('ATTACHMENT', ATTACHMENTS[pickup.type].name + ' (SPARE)', '');
  }
  G.sound.money();
  applyWeaponViewCustomization();
  updateHUD();
}

function updateAttachmentPickups(dt) {
  if (!city || !city.attachmentPickups) return;
  for (const p of city.attachmentPickups) {
    if (p.picked || !p.mesh) continue;
    p.mesh.rotation.y += dt * 1.8;
    p.mesh.position.y = 0.8 + Math.sin(gameTime * 2 + p.x) * 0.15;
  }
  /* Auto-pickup when close */
  const near = findNearestAttachmentPickup();
  if (near && dist2(player.pos.x, player.pos.z, near.x, near.z) < 1.6) {
    pickupAttachment(near);
  }
}

function buyShop(shop) {
  if (!shop) return;
  if (shop.type === 'gun') {
    if (state.cash < 400) { notify('SHOP', 'NEED $400 FOR NEW WEAPON', 'danger'); return; }
    state.cash -= 400;
    /* Unlock/upgrade: give carbine if not owned, else ammo */
    if (state.weapon !== 1) { state.weapon = 1; notify('SHOP', 'CARBINE ACQUIRED', 'money'); }
    else { state.ammo[1] = getMagazineCapacity(1); notify('SHOP', 'CARBINE RESTOCKED', 'money'); }
    state.ammo[state.weapon] = getMagazineCapacity();
    G.sound.money();
  } else if (shop.type === 'armor') {
    if (state.cash < 150) { notify('SHOP', 'NEED $150 FOR ARMOR', 'danger'); return; }
    state.cash -= 150;
    state.armor = 100;
    notify('SHOP', 'ARMOR REFILLED TO 100', 'money');
    G.sound.money();
  } else if (shop.type === 'ammo') {
    if (state.cash < 60) { notify('SHOP', 'NEED $60 FOR AMMO', 'danger'); return; }
    state.cash -= 60;
    state.ammo = WEAPONS.map((weapon, index) => getMagazineCapacity(index));
    notify('SHOP', 'ALL AMMO RESTOCKED', 'money');
    G.sound.money();
  }
  updateHUD();
}

function buyVendorBoost(cart) {
  if (!cart) return;
  if (state.cash < 25) {
    notify('VENDOR', 'NEED $25 FOR STREET BOOST', 'danger');
    return;
  }
  state.cash -= 25;
  state.health = Math.min(100, state.health + 40);
  state.armor = Math.min(100, state.armor + 25);
  state.streetBoostTimer = 15.0;
  G.sound.money();
  spawnParticles(player.pos.x, 1.2, player.pos.z, 0xffb13b, 16, 4.0, 0.55, 3);
  notify('STREET BOOST', cart.name.replace(' $25', '') + ' // +40 HP & SPEED BOOST!', 'money');
  updateHUD();
}

function applyPlayerDamage(amount) {
  if (G.mode !== 'playing') return;
  /* A cutscene must never kill the player: they cannot react while the camera
     is away from them. */
  if (cinematic.active) return;
  /* Post-deploy spawn shield: brief protection while you get your bearings */
  if (gameTime < (player.spawnShield || 0)) return;
  /* Deploy-cluster sanctuary: standing at a spawn point can't be shelled or camped */
  if (G.gameMode === 'bf' && city && city.spawnPoints && city.spawnPoints.player) {
    for (const s of city.spawnPoints.player) {
      if (dist2(player.pos.x, player.pos.z, s.x, s.z) < 8) return;
    }
  }
  state.damageTimer = 0;
  state.damageFlash = 1;
  player.shake = Math.max(player.shake, clamp(1.15 + amount * 0.01, 1.15, 2.1));
  postUniforms.uChroma.value = Math.min(1.0, postUniforms.uChroma.value + 0.58);
  G.sound.hurt();
  triggerGamepadRumble(0.65, 160);
  $('damage-flash').style.opacity = '1';
  let hpDmg = amount;
  if (state.armor > 0) {
    /* Realistic Kevlar ballistic plate: absorbs 75% energy, 25% blunt trauma bleed-through */
    const plateHit = amount * 0.75;
    const absorbed = Math.min(state.armor, plateHit);
    state.armor -= absorbed;
    hpDmg = amount - absorbed;
  } else if (amount >= 14 && Math.random() < 0.45 && !(state.bleeding > 0)) {
    /* Unarmored gunshot wound causes bleeding */
    state.bleeding = 1.8;
    state.bandageTimer = 0;
    notify('TRAUMA', 'BLEEDING! CROUCH [C] IN COVER TO BANDAGE', 'danger');
  }
  if (hpDmg > 0) state.health -= hpDmg;
  updateHUD();
  if (state.health <= 0) { state.bleeding = 0; die(); }
}

function startReload() {
  if (activeVehicle || player.climbing || state.reloading) return;
  const w = getWeaponSpec();
  if (state.ammo[state.weapon] >= getMagazineCapacity()) return;
  state.reloading = true;
  state.reloadTimer = w.reload;
  state.reloadClick = false;
  G.sound.reload(0);
  updateHUD();
}

function switchWeapon(index) {
  const weaponCount = (G.gameMode === 'bf' ? BF_WEAPONS : WEAPONS).length;
  if (activeVehicle || index === state.weapon || index < 0 || index >= weaponCount) return;
  state.weapon = index;
  const savedOptic = getWeaponOpticSetting(index);
  if (savedOptic && OPTICS[savedOptic]) player.opticId = savedOptic;
  applyWeaponViewCustomization();
  state.reloading = false;
  state.fireTimer = 0.18;
  player.equipBlend = 1.0;
  G.sound.ui();
  updateHUD();
  updateWeaponView(0);
}

function cycleZoom(dir = 1) {
  player.zoomIndex = (player.zoomIndex + dir + ZOOM_LEVELS.length) % ZOOM_LEVELS.length;
  G.sound.zoom();
  updateHUD();
}

/* Cycle between first-person optics (holo / red dot / magnified) */
function cycleOptic(dir = 1) {
  const pool = getOpticPool();
  const idx = pool.indexOf(player.opticId);
  player.opticId = pool[(idx + dir + pool.length) % pool.length];
  G.sound.zoom();
  updateHUD();
  updateWeaponView(0);
  showOpticSwitchUI();
}

let opticSwitchTimer = null;
function showOpticSwitchUI() {
  const panel = $('optic-switch');
  if (!panel) return;
  const list = $('optic-switch-list');
  if (list) {
    const pool = getOpticPool();
    const active = getOptic();
    list.innerHTML = pool.map((id) => {
      const optic = OPTICS[id];
      const activeCls = optic.id === active.id ? ' active' : '';
      const magTxt = optic.variable ? getOpticZoom().toFixed(1) + 'x' : optic.desc;
      return '<div class="optic-switch-row' + activeCls + '">' +
        '<span>' + optic.name + ( optic.variable ? ' <span class="optic-mag">[B] VAR</span>' : '' ) + '</span>' +
        '<span class="optic-mag">' + magTxt + '</span></div>';
    }).join('');
  }
  panel.classList.remove('hidden');
  panel.setAttribute('aria-hidden', 'false');
  if (opticSwitchTimer) clearTimeout(opticSwitchTimer);
  opticSwitchTimer = setTimeout(() => {
    panel.classList.add('hidden');
    panel.setAttribute('aria-hidden', 'true');
  }, 1600);
}

function toggleCameraMode() {
  player.cameraMode = player.cameraMode === '1p' ? '3p' : '1p';
  player.carLookYaw = 0;
  player.carLookPitch = 0;
  if (activeVehicle) {
    activeVehicle.group.visible = player.cameraMode === '3p';
  }
  G.sound.ui();
  notify('CAMERA', player.cameraMode === '3p' ? '3RD PERSON VIEW [V]' : '1ST PERSON VIEW [V]');
  updateHUD();
}

/* ============================================================
   Stance System: Tap-Crouch Toggle + Hold-to-Prone
   STAND  → tap C = CROUCH · hold C = PRONE (through crouch)
   CROUCH → tap C = STAND  · hold C = PRONE
   PRONE  → tap C = CROUCH · hold C = STAND
   Edge-driven per frame so keyboard (incl. Ctrl) and gamepad work.
   ============================================================ */
const PRONE_HOLD_TIME = 0.34;

function crouchControlHeld() {
  return !!isControlDown('crouch') || !!keys.ControlLeft || !!keys.ControlRight || !!gamepadState.crouch;
}

function resetStanceHold() {
  player.crouchPrevHeld = false;
  player.crouchHoldT = 0;
  player.crouchHoldUsed = false;
  player.crouchPressOrigin = 'stand';
}

function updateStanceHold(dt) {
  const rawHeld = crouchControlHeld();
  const actionable = G.mode === 'playing' && !activeVehicle;
  const speed = Math.hypot(player.vel.x, player.vel.z);
  const sprinting = isControlDown('sprint') || gamepadState.sprint;
  if (rawHeld && !player.crouchPrevHeld && actionable) {
    /* PRESS: from prone, step up to crouch first (keep holding to stand up) */
    player.crouchHoldT = 0;
    player.crouchHoldUsed = false;
    if (player.prone) {
      player.prone = false;
      player.crouching = true;
      player.slideTimer = 0;
      player.crouchPressOrigin = 'prone';
      G.sound.crouch(true);
      updateHUD();
    } else if (!player.crouching && sprinting && speed > 5.4 && player.onGround) {
      /* Tactical Slide! */
      player.crouchPressOrigin = 'slide';
      player.crouching = true;
      player.slideTimer = 0.62;
      player.slideDir.set(player.vel.x, 0, player.vel.z).normalize();
      G.sound.slide();
      updateHUD();
    } else if (!player.crouching) {
      player.crouchPressOrigin = 'stand';
      player.crouching = true;
      G.sound.crouch(true);
      updateHUD();
    } else {
      /* Already crouched: quick tap stands on release, holding drops prone */
      player.crouchPressOrigin = 'crouch';
    }
  } else if (!rawHeld && player.crouchPrevHeld && actionable) {
    /* RELEASE: clean tap while merely crouched toggles back to standing */
    if (player.crouchPressOrigin === 'crouch' && !player.crouchHoldUsed) {
      player.crouching = false;
      player.slideTimer = 0;
      G.sound.crouch(false);
      updateHUD();
    }
    player.crouchHoldT = 0;
    player.crouchHoldUsed = false;
  } else if (rawHeld && actionable && !player.crouchHoldUsed) {
    /* HOLD: promote the stance once the threshold is crossed */
    player.crouchHoldT += dt;
    if (player.crouchHoldT >= PRONE_HOLD_TIME) {
      if (player.crouchPressOrigin === 'prone') {
        /* Held long enough after leaving prone → stand all the way up */
        player.crouchHoldUsed = true;
        player.prone = false;
        player.crouching = false;
        player.slideTimer = 0;
        G.sound.crouch(false);
        updateHUD();
      } else if (player.onGround) {
        player.crouchHoldUsed = true;
        player.prone = true;
        player.slideTimer = 0;
        G.sound.crouch(true);
        updateHUD();
      } else {
        /* Airborne: park at the threshold and drop prone on landing */
        player.crouchHoldT = PRONE_HOLD_TIME;
      }
    }
  }
  player.crouchPrevHeld = rawHeld;
}

function updateWeaponState(dt) {
  state.fireTimer = Math.max(0, state.fireTimer - dt);
  state.meleeTimer = Math.max(0, state.meleeTimer - dt);
  state.muzzleTimer = Math.max(0, (state.muzzleTimer || 0) - dt);
  if (state.stoppingPowerAmmo <= 0 && state.stoppingPowerCooldown > 0) {
    state.stoppingPowerCooldown = Math.max(0, state.stoppingPowerCooldown - dt);
    if (state.stoppingPowerCooldown === 0 && G.gameMode === 'bf') {
      notify('FIELD UPGRADE', '[6] STOPPING POWER ROUNDS READY', 'money');
      updateHUD();
    }
  }
  if (state.reloading) {
    state.reloadTimer -= dt;
    if (!state.reloadClick && state.reloadTimer < getWeaponSpec().reload * 0.5) {
      state.reloadClick = true;
      G.sound.reload(1);
    }
    if (state.reloadTimer <= 0) {
      state.reloading = false;
      state.ammo[state.weapon] = getMagazineCapacity();
      G.sound.reload(2);
      updateHUD();
    }
  }
  const canShootInVehicle = !!activeVehicle && !hasNativeWeapons(activeVehicle);
  const firingInput = activeVehicle
    ? (pointer.firing || gamepadState.vehFire || isControlDown('vehicleFire'))
    : (pointer.firing || gamepadState.fire || isControlDown('fire'));
  if (firingInput && G.mode === 'playing' && (!activeVehicle || canShootInVehicle)) {
    tryShoot();
  }
}

function showHitmarker(kill) {
  const el = $('hitmarker');
  el.classList.remove('active', 'kill');
  void el.offsetWidth;
  if (kill) el.classList.add('kill');
  el.classList.add('active');
}

/* ============================================================
   Enter / Exit & Drive Vehicles (With Car-vs-Car & Wall Sliding)
   ============================================================ */
function findNearestVehicle() {
  if (activeVehicle) return null;
  let best = null, bestD = 7.5;
  const all = cars.concat(helis, planes, boats);
  for (const v of all) {
    if (v.wrecked) continue;
    const d = dist2(player.pos.x, player.pos.z, v.x, v.z);
    if (d < bestD) { bestD = d; best = v; }
  }
  return best;
}
function findNearestCar() { return findNearestVehicle(); }

function enterCar(car) {
  if (!car || activeVehicle || G.mode !== 'playing') return;
  const isCar = (car.type === 'car' || !car.type);
  if (isCar && car.kind === 'traffic') {
    car.kind = 'stolen';
    car.trafficSpeed = 0;
    addWanted(1, 'GRAND THEFT AUTO');
    notify('VEHICLE', 'VEHICLE STOLEN', 'danger');
    const d = makePerson({ type: 'ped' });
    d.group.position.set(car.x + 2.4, 0.14, car.z);
    d.group.rotation.y = car.heading + Math.PI / 2;
    scene.add(d.group);
    const runner = {
      type: 'ped', kind: 'ped', alive: true, hp: 30, model: d, group: d.group,
      axis: 'v', line: 0, side: 1, dir: 1, heading: 0, speed: 4.4,
      scared: 8, fleeX: car.x, fleeZ: car.z, turnCooldown: 0, phase: 0
    };
    addCharacterTargets(runner);
    peds.push(runner);
  }
  if (isCar && car.isPolice) addWanted(1, 'POLICE CRUISER STOLEN');
  /* Multi-seat team boarding: if a same-team teammate or ally is already driving/piloting,
     board as Gunner (if open) or Passenger! Reject boarding enemy-occupied vehicles. */
  const hasOtherDriver = !!car.driver && car.driver !== 'player';
  if (hasOtherDriver) {
    const driverTeam = (typeof car.driver === 'object' && car.driver.team) ? car.driver.team : (car.team || PLAYER_TEAM);
    if (driverTeam !== PLAYER_TEAM) {
      notify('VEHICLE', 'ENEMY OCCUPIED VEHICLE', 'danger');
      return;
    }
    if (car.hasGunnerSeat && !car.gunner) {
      activeSeat = 'gunner';
      car.gunner = 'player';
    } else if ((car.passengers?.length || 0) < (car.maxPassengers || 0)) {
      activeSeat = 'passenger';
      car.passengers.push('player');
    } else {
      notify('VEHICLE', 'VEHICLE CREW FULL', 'danger');
      return;
    }
  } else {
    activeSeat = 'driver';
    car.driver = 'player';
    car.team = PLAYER_TEAM;
    car.controlled = true;
    car.speed = 0;
  }

  activeVehicle = car;
  ensureVehicleWeapons(car);
  car.group.visible = player.cameraMode === '3p' || activeSeat !== 'driver';
  if (playerRig) playerRig.group.visible = false;
  state.firing = false;
  pointer.firing = false;
  pointer.aiming = false;
  player.aiming = false;
  player.crouching = false;
  player.prone = false;
  state.reloading = false;
  player.carLookYaw = 0;
  player.carLookPitch = 0;
  if (car.type === 'heli' || car.type === 'plane' || car.type === 'boat') {
    carCockpitRoot.visible = false;
    vehicleDashRoot.visible = player.cameraMode === '1p' && activeSeat === 'driver';
    G.sound.enterCar();
    if (activeSeat === 'driver') G.sound.startEngine();
    carLight.intensity = 0;
    updateCarCockpitView(0);
    updateHUD();
    updateVehicleReticle();
    const seatTag = activeSeat === 'gunner' ? 'GUNNER SEAT' : activeSeat === 'passenger' ? 'PASSENGER SEAT' : (car.type === 'heli' ? 'AH-64 GUNSHIP' : car.type === 'plane' ? 'F-26 SKYHAWK' : (car.boatKind === 'speedboat' ? 'ASSAULT RHIB' : 'PATROL GUNBOAT'));
    notify('VEHICLE', seatTag + ' · [Z] CREW · [F] EXIT', '');
    return;
  }
  G.sound.enterCar();
  if (activeSeat === 'driver') G.sound.startEngine();
  carLight.intensity = VEHICLE_HEADLIGHT_INTENSITY;
  syncCockpitDriverColors();
  drawCockpitCanvases(car);
  updateCarCockpitView(0);
  updateHUD();
  updateVehicleReticle();
  const seatLbl = activeSeat === 'gunner' ? 'MOUNTED GUNNER SEAT' : activeSeat === 'passenger' ? 'PASSENGER SEAT' : (car.style === 'tank' ? 'M1A2 ABRAMS MBT' : car.style === 'humvee' ? 'TACTICAL HUMVEE' : car.isPolice ? 'POLICE CRUISER' : 'VEHICLE ACQUIRED');
  notify('VEHICLE', seatLbl + ' · [Z] ALLY CREW · [C] SEAT · [F] EXIT', '');
}

function exitCar() {
  if (!activeVehicle) return;
  const car = activeVehicle;
  if (activeSeat === 'driver') {
    car.controlled = false;
    if (car.driver === 'player') car.driver = null;
    if (car.type !== 'heli' && car.type !== 'plane') car.speed = 0;
    dismountAllAllies(car);
  } else if (activeSeat === 'gunner') {
    if (car.gunner === 'player') car.gunner = null;
  } else if (activeSeat === 'passenger') {
    const pIdx = car.passengers.indexOf('player');
    if (pIdx >= 0) car.passengers.splice(pIdx, 1);
  }
  activeSeat = 'driver';
  restoreCrewModel(playerRig);
  car.group.visible = true;
  carCockpitRoot.visible = false;
  vehicleDashRoot.visible = false;
  const heading = car.heading;
  const side = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));
  const candidates = [
    { x: car.x + side.x * 2.6, z: car.z + side.z * 2.6 },
    { x: car.x - side.x * 2.6, z: car.z - side.z * 2.6 },
    { x: car.x + Math.sin(heading) * 3.8, z: car.z + Math.cos(heading) * 3.8 }
  ];
  let chosen = candidates[0];
  for (const c of candidates) {
    if (!collidesCircle(c.x, c.z, 0.5, false, car, groundHeightAt(c.x, c.z))) { chosen = c; break; }
  }
  player.pos.set(chosen.x, groundHeightAt(chosen.x, chosen.z), chosen.z);
  player.yaw = heading + player.carLookYaw;
  player.pitch = player.carLookPitch;
  player.carLookYaw = 0;
  player.carLookPitch = 0;
  pointer.firing = false;
  pointer.aiming = false;
  state.firing = false;
  activeVehicle = null;
  carLight.intensity = 0;
  if (weaponCamera.fov !== 58) {
    weaponCamera.fov = 58;
    weaponCamera.updateProjectionMatrix();
  }
  G.sound.stopEngine();
  updateHUD();
  updateVehicleReticle();
  updateWeaponView(0);
}

/* ============================================================
   Multi-Seat Crew System (Allied NPC Gunners, Passengers & Co-Op)
   ============================================================ */
function mountAllyToVehicle(ally, v) {
  if (!ally || !ally.alive || ally.mountedVehicle || !v || v.wrecked) return false;
  if (v.hasGunnerSeat && !v.gunner) {
    v.gunner = ally;
    ally.mountedVehicle = v;
    ally.mountedSeat = 'gunner';
    ally.gunnerCooldown = 0.25;
    notify('CREW', 'ALLY MOUNTED VEHICLE GUNNER SEAT', 'money');
    updateHUD();
    updateVehicleReticle();
    return true;
  }
  if ((v.passengers?.length || 0) < (v.maxPassengers || 0)) {
    v.passengers.push(ally);
    ally.mountedVehicle = v;
    ally.mountedSeat = 'passenger';
    notify('CREW', 'ALLY BOARDED AS PASSENGER', '');
    updateHUD();
    return true;
  }
  return false;
}

function wrapAngleRad(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function applyGunnerSeatPose(m, v, firing = false, aimPitch = 0) {
  if (!m) return;
  const enclosedHatch = v && (v.style === 'tank' || v.style === 'humvee');
  /* Hide personal rifle/pistol — gunner is operating the vehicle's mounted .50 cal turret! */
  if (m.weaponAnchor) m.weaponAnchor.visible = false;
  if (m.gunGroup) m.gunGroup.visible = false;
  if (m.shadow) m.shadow.visible = false;

  /* Tuck/hide legs inside enclosed hatches (Tank cupola & Humvee turret ring) so boots never poke through hull */
  if (m.leftLeg) m.leftLeg.visible = !enclosedHatch;
  if (m.rightLeg) m.rightLeg.visible = !enclosedHatch;
  if (m.hips) m.hips.visible = !enclosedHatch;
  if (m.lowerBody) m.lowerBody.visible = !enclosedHatch;

  if (!enclosedHatch && m.leftLeg && m.rightLeg) {
    const seated = v && v.type === 'heli';
    m.leftLeg.rotation.set(seated ? 1.35 : 0.12, 0, -0.06);
    m.rightLeg.rotation.set(seated ? 1.35 : 0.12, 0, 0.06);
    if (m.leftKnee && m.rightKnee) {
      m.leftKnee.rotation.x = seated ? -1.45 : -0.18;
      m.rightKnee.rotation.x = seated ? -1.45 : -0.18;
    }
  }

  /* Both hands gripping mounted .50 cal spade handles with pitch tracking + firing recoil vibration */
  const vib = firing ? Math.sin(gameTime * 55) * 0.06 : 0;
  const pitchAdj = clamp(aimPitch || 0, -0.35, 0.35);
  const upper = m.upperBody || m.torso;
  if (upper) {
    upper.rotation.order = 'YXZ';
    upper.rotation.set(0.14 - pitchAdj * 0.35 + vib * 0.5, 0, 0);
  }
  if (m.chestGroup) {
    m.chestGroup.rotation.set(0, 0, 0);
  }
  if (m.rightArm) m.rightArm.rotation.set(1.16 + pitchAdj * 0.55 + vib, -0.14, -0.05);
  if (m.rightForearm) m.rightForearm.rotation.x = 0.42;
  if (m.leftArm) m.leftArm.rotation.set(1.16 + pitchAdj * 0.55 + vib, 0.14, 0.05);
  if (m.leftForearm) m.leftForearm.rotation.x = 0.42;
  if (m.head || m.headPivot) {
    const hp = m.head || m.headPivot;
    hp.rotation.set(0.06 + pitchAdj * 0.45 + vib * 0.3, 0, 0);
  }
}

function restoreCrewModel(m) {
  if (!m) return;
  if (m.weaponAnchor) m.weaponAnchor.visible = true;
  if (m.gunGroup) m.gunGroup.visible = true;
  if (m.shadow) m.shadow.visible = true;
  if (m.leftLeg) m.leftLeg.visible = true;
  if (m.rightLeg) m.rightLeg.visible = true;
  if (m.hips) m.hips.visible = true;
  if (m.lowerBody) m.lowerBody.visible = true;
}

function getGunnerSeatWorldPos(v, aimYaw) {
  const off = v.seatOffsetGunner || [0, 0.56, 0.44];
  const vy = v.y != null ? v.y : 0.03;
  if (v.style === 'tank') {
    /* Tank commander hatch rotates WITH the tank turret (turret pivot is at local z = -0.15)
       and gunner orbits cleanly behind the cupola .50 cal along aimYaw! */
    const ty = (v.heading || 0) + (v.turretYaw || 0);
    const tc = Math.cos(ty), ts = Math.sin(ty);
    const hc = Math.cos(v.heading || 0), hs = Math.sin(v.heading || 0);
    const pivotX = v.x + (-0.15) * hs;
    const pivotZ = v.z + (-0.15) * hc;
    const cupX = pivotX + 0.55 * tc + 0.35 * ts;
    const cupZ = pivotZ - 0.55 * ts + 0.35 * tc;
    const ay = aimYaw != null ? aimYaw : ty;
    const backDist = 0.09;
    return new THREE.Vector3(
      cupX + Math.sin(ay) * backDist,
      vy + off[1],
      cupZ + Math.cos(ay) * backDist
    );
  }
  const cos = Math.cos(v.heading || 0), sin = Math.sin(v.heading || 0);
  if (v.style === 'humvee') {
    /* Orbit smoothly inside the Humvee turret ring (local z = 0.25) behind the armored gun shield at all 360° angles! */
    const ringX = v.x + 0.25 * sin;
    const ringZ = v.z + 0.25 * cos;
    const ay = aimYaw != null ? aimYaw : (v.heading || 0);
    const backDist = 0.19;
    return new THREE.Vector3(
      ringX + Math.sin(ay) * backDist,
      vy + off[1],
      ringZ + Math.cos(ay) * backDist
    );
  }
  return new THREE.Vector3(
    v.x + off[0] * cos + off[2] * sin,
    vy + off[1],
    v.z - off[0] * sin + off[2] * cos
  );
}

function getGunnerMuzzleWorldPos(v, gp, aimYaw) {
  const mFx = -Math.sin(aimYaw), mFz = -Math.cos(aimYaw);
  const vy = v.y != null ? v.y : (v.type === 'boat' ? -0.18 : 0.03);
  if (v.style === 'humvee') {
    const cos = Math.cos(v.heading || 0), sin = Math.sin(v.heading || 0);
    const ringX = v.x + 0.25 * sin, ringZ = v.z + 0.25 * cos;
    return new THREE.Vector3(ringX + mFx * 1.15, vy + 2.08, ringZ + mFz * 1.15);
  }
  if (v.style === 'tank') {
    return new THREE.Vector3(gp.x + mFx * 1.02, vy + 2.54, gp.z + mFz * 1.02);
  }
  if (v.type === 'boat') {
    const bowZ = v.boatKind === 'speedboat' ? -1.92 : -2.55;
    const cos = Math.cos(v.heading || 0), sin = Math.sin(v.heading || 0);
    const bx = v.x + bowZ * sin, bz = v.z + bowZ * cos;
    return new THREE.Vector3(bx + mFx * 1.12, vy + (v.boatKind === 'speedboat' ? 1.29 : 1.45), bz + mFz * 1.12);
  }
  if (v.type === 'heli') {
    return new THREE.Vector3(gp.x + mFx * 1.15, gp.y + 0.90, gp.z + mFz * 1.15);
  }
  return new THREE.Vector3(gp.x + mFx * 1.0, gp.y + 1.45, gp.z + mFz * 1.0);
}

function findGunnerTarget(v, gp, muzzleY, prevTarget, allVehicles) {
  const crewTeam = v.team || PLAYER_TEAM;
  const enemyCrew = G.gameMode === 'bf' && crewTeam !== PLAYER_TEAM;
  const maxRange = v.type === 'heli' ? 225 : 165;
  const maxOccRange = v.type === 'heli' ? 140 : 105;
  const candidates = [];

  /* 1. Enemy team NPCs (REDFOR soldiers in BF mode / armed hostiles in RP mode) */
  if (enemyCrew) {
    /* OPFOR crew: BLUEFOR soldiers & the player on foot are the hostiles */
    for (let i = 0; i < allies.length; i++) {
      const a = allies[i];
      if (!a.alive) continue;
      const p = a.group.position;
      const d = dist2(gp.x, gp.z, p.x, p.z);
      if (d <= maxRange) {
        candidates.push({ kind: 'npc', ref: a, x: p.x, y: p.y || 0, z: p.z, dist: d, bodyOff: 1.18, headOff: 1.56 });
      }
    }
    if (G.mode === 'playing' && !activeVehicle) {
      const d = dist2(gp.x, gp.z, player.pos.x, player.pos.z);
      if (d <= maxRange) {
        candidates.push({ kind: 'player', x: player.pos.x, y: player.pos.y || 0, z: player.pos.z, dist: d, bodyOff: playerHitHeight(), headOff: playerHitHeight(true) });
      }
    }
  } else {
    for (let i = 0; i < thugs.length; i++) {
      const t = thugs[i];
      if (!t.alive) continue;
      const p = t.group.position;
      const d = dist2(gp.x, gp.z, p.x, p.z);
      if (d <= maxRange) {
        candidates.push({ kind: 'npc', ref: t, x: p.x, y: p.y || 0, z: p.z, dist: d, bodyOff: 1.18, headOff: 1.56 });
      }
    }
    /* 2. Hostile cops in RP mode when player is wanted */
    if (G.gameMode !== 'bf' && state.wanted > 0) {
      for (let i = 0; i < cops.length; i++) {
        const c = cops[i];
        if (!c.alive) continue;
        const p = c.group.position;
        const d = dist2(gp.x, gp.z, p.x, p.z);
        if (d <= maxRange) {
          candidates.push({ kind: 'npc', ref: c, x: p.x, y: p.y || 0, z: p.z, dist: d, bodyOff: 1.18, headOff: 1.56 });
        }
      }
    }
  }
  /* 3. Enemy-team multiplayer peers */
  if (KC.multiplayer && KC.multiplayer.peers) {
    for (const [peerId, peer] of KC.multiplayer.peers.entries()) {
      if (!peer || peer.dead || !peer.team || peer.team === crewTeam) continue;
      const d = dist2(gp.x, gp.z, peer.x, peer.z);
      if (d <= maxRange) {
        candidates.push({ kind: 'peer', peerId, ref: peer, x: peer.x, y: peer.y || 0, z: peer.z, dist: d, bodyOff: 1.15, headOff: 1.52 });
      }
    }
  }
  /* 4. Hostile enemy-occupied vehicles */
  if (allVehicles) {
    for (let i = 0; i < allVehicles.length; i++) {
      const ov = allVehicles[i];
      if (!ov || ov === v || ov.wrecked || !ov.driver || !ov.team || ov.team === crewTeam) continue;
      const d = dist2(gp.x, gp.z, ov.x, ov.z);
      if (d <= maxRange) {
        candidates.push({ kind: 'vehicle', ref: ov, x: ov.x, y: ov.y != null ? ov.y : 0.03, z: ov.z, dist: d, bodyOff: 1.25, headOff: 1.85 });
      }
    }
  }

  if (!candidates.length) return null;

  /* Sort by sticky effective distance so closest/current target is tested for LOS first! */
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    c.score = c.dist * (c.ref === prevTarget ? 0.78 : 1.0);
  }
  candidates.sort((a, b) => a.score - b.score);

  const origin = new THREE.Vector3(gp.x, muzzleY, gp.z);
  const probe = new THREE.Vector3();
  let bestOccluded = null;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    /* Check chest LOS first, then head LOS (catches enemies peeking over sandbags/barriers!) */
    probe.set(c.x, c.y + c.bodyOff, c.z);
    if (hasLineOfSight(origin, probe)) {
      c.hasLOS = true;
      c.aimPart = 'body';
      c.aimY = c.y + c.bodyOff;
      return c;
    }
    probe.set(c.x, c.y + c.headOff, c.z);
    if (hasLineOfSight(origin, probe)) {
      c.hasLOS = true;
      c.aimPart = 'head';
      c.aimY = c.y + c.headOff;
      return c;
    }
    if (!bestOccluded && c.dist <= maxOccRange) {
      c.hasLOS = false;
      c.aimPart = 'body';
      c.aimY = c.y + c.bodyOff;
      bestOccluded = c;
    }
  }
  return bestOccluded;
}

function refreshGunnerTarget(target, v, gp, allVehicles) {
  if (!target) return null;
  const crewTeam = v.team || PLAYER_TEAM;
  const enemyCrew = G.gameMode === 'bf' && crewTeam !== PLAYER_TEAM;
  let pos;
  if (target.kind === 'player') {
    if (!enemyCrew || G.mode !== 'playing' || activeVehicle) return null;
    pos = player.pos;
  } else if (target.kind === 'npc') {
    const ref = target.ref;
    const eligible = enemyCrew ? allies.includes(ref) :
      thugs.includes(ref) || (G.gameMode !== 'bf' && state.wanted > 0 && cops.includes(ref));
    if (!ref || !ref.alive || !eligible) return null;
    pos = ref.group.position;
  } else if (target.kind === 'peer') {
    const peer = KC.multiplayer && KC.multiplayer.peers && KC.multiplayer.peers.get(target.peerId);
    if (peer !== target.ref || !peer || peer.dead || !peer.team || peer.team === crewTeam) return null;
    pos = peer;
  } else if (target.kind === 'vehicle') {
    const ref = target.ref;
    if (!ref || !allVehicles.includes(ref) || ref === v || ref.wrecked || !ref.driver || !ref.team || ref.team === crewTeam) return null;
    pos = ref;
  } else {
    return null;
  }
  const d = dist2(gp.x, gp.z, pos.x, pos.z);
  if (d > (v.type === 'heli' ? 225 : 165)) return null;
  const aimOffset = target.kind === 'player'
    ? playerHitHeight(target.aimPart === 'head')
    : target.aimY - target.y;
  if (target.kind === 'player') {
    target.bodyOff = playerHitHeight();
    target.headOff = playerHitHeight(true);
  }
  target.x = pos.x;
  target.y = pos.y != null ? pos.y : (target.kind === 'vehicle' ? 0.03 : 0);
  target.z = pos.z;
  target.dist = d;
  target.aimY = target.y + aimOffset;
  return target;
}

function getGunnerTarget(v, gunner, gp, muzzleY, allVehicles, dt) {
  if (gunner.gunnerSearchVehicle !== v) {
    gunner.gunnerSearchVehicle = v;
    gunner.gunnerSearchTimer = 0;
    gunner.gunnerCachedTarget = null;
  }
  gunner.gunnerSearchTimer = (gunner.gunnerSearchTimer || 0) - dt;
  const cached = refreshGunnerTarget(gunner.gunnerCachedTarget, v, gp, allVehicles);
  if (gunner.gunnerSearchTimer <= 0 || (gunner.gunnerCachedTarget && !cached)) {
    gunner.gunnerCachedTarget = findGunnerTarget(v, gp, muzzleY, gunner.gunnerTarget, allVehicles);
    gunner.gunnerSearchTimer = 0.16 + Math.random() * 0.06;
  } else {
    gunner.gunnerCachedTarget = cached;
  }
  return gunner.gunnerCachedTarget;
}

function dismountAllyFromVehicle(ally) {
  if (!ally || !ally.mountedVehicle) return;
  const v = ally.mountedVehicle;
  if (v.gunner === ally) v.gunner = null;
  const idx = v.passengers ? v.passengers.indexOf(ally) : -1;
  if (idx >= 0) v.passengers.splice(idx, 1);
  ally.mountedVehicle = null;
  ally.mountedSeat = null;
  restoreCrewModel(ally.model);
  const sideX = Math.cos(v.heading || 0), sideZ = -Math.sin(v.heading || 0);
  const off = (Math.random() < 0.5 ? 1 : -1) * ((v.halfW || 1.2) + 1.5);
  ally.group.position.set(v.x + sideX * off, 0.14, v.z + sideZ * off);
  ally.group.visible = true;
  if (v === activeVehicle) {
    updateHUD();
    updateVehicleReticle();
  }
}

function dismountAllAllies(v) {
  if (!v) return;
  if (v.gunner && v.gunner.type === 'ally') dismountAllyFromVehicle(v.gunner);
  if (v.passengers && v.passengers.length) {
    for (let i = v.passengers.length - 1; i >= 0; i--) {
      const p = v.passengers[i];
      if (p && p.type === 'ally') dismountAllyFromVehicle(p);
    }
  }
}

function callAllyCrewToVehicle(v) {
  if (!v || v.wrecked) return;
  const hasAllyCrew = (v.gunner && v.gunner.type === 'ally') || (v.passengers && v.passengers.some((p) => p && p.type === 'ally'));
  /* If vehicle already has an ally gunner (or full crew), pressing [Z] dismounts crew; otherwise mounts closest free ally! */
  const needsGunner = v.hasGunnerSeat && !v.gunner;
  const needsPass = (v.passengers?.length || 0) < (v.maxPassengers || 0);
  if (needsGunner || needsPass) {
    let best = null, bestD = 85;
    for (const a of allies) {
      if (!a.alive || a.mountedVehicle) continue;
      const d = dist2(v.x, v.z, a.group.position.x, a.group.position.z);
      if (d < bestD) { bestD = d; best = a; }
    }
    if (best) {
      mountAllyToVehicle(best, v);
      return;
    }
    /* In RP mode or if all allies are far/dead, spawn a fresh squad gunner if BF mode has tickets! */
    if (G.gameMode === 'bf' && allies.length < 10) {
      const a = makeAlly(v.x + 2, v.z + 2);
      mountAllyToVehicle(a, v);
      return;
    }
  }
  if (hasAllyCrew) {
    dismountAllAllies(v);
    notify('CREW', 'ALLY CREW DISMOUNTED', '');
  }
}

function switchPlayerSeat() {
  if (!activeVehicle || activeVehicle.wrecked) return;
  const v = activeVehicle;
  if (activeSeat === 'driver' && v.hasGunnerSeat && !v.gunner) {
    v.driver = null;
    v.controlled = false;
    v.speed = 0;
    v.gunner = 'player';
    activeSeat = 'gunner';
    carCockpitRoot.visible = false;
    vehicleDashRoot.visible = false;
    v.group.visible = true;
    notify('SEAT', 'SWITCHED TO MOUNTED GUNNER SEAT', '');
  } else if (activeSeat === 'gunner' && !v.driver) {
    v.gunner = null;
    v.driver = 'player';
    v.controlled = true;
    activeSeat = 'driver';
    restoreCrewModel(playerRig);
    if (playerRig) playerRig.group.visible = false;
    v.group.visible = player.cameraMode === '3p';
    notify('SEAT', 'SWITCHED TO DRIVER SEAT', '');
  } else {
    return;
  }
  updateHUD();
  updateVehicleReticle();
}

function updateVehicleCrew(dt) {
  const allV = cars.concat(helis, planes, boats);
  /* Sync multiplayer teammate occupancy on vehicles (same-team peers can share cars, tanks, helis, jets & boats!) */
  if (KC.multiplayer && KC.multiplayer.peers) {
    for (const v of allV) {
      if (v.driver && typeof v.driver === 'object' && v.driver.isPeer) v.driver = null;
      if (v.gunner && typeof v.gunner === 'object' && v.gunner.isPeer) v.gunner = null;
      if (v.passengers) {
        for (let i = v.passengers.length - 1; i >= 0; i--) {
          if (v.passengers[i] && typeof v.passengers[i] === 'object' && v.passengers[i].isPeer) v.passengers.splice(i, 1);
        }
      }
    }
    for (const [peerId, peer] of KC.multiplayer.peers.entries()) {
      if (!peer.inCar || !peer.vehId) continue;
      const v = allV.find((x) => x.vehId === peer.vehId);
      if (!v) continue;
      const crewObj = { isPeer: true, peerId, name: peer.char?.callsign || 'TEAMMATE', team: peer.team || PLAYER_TEAM };
      if (peer.seat === 'driver') {
        if (!v.driver) {
          v.driver = crewObj;
          v.team = crewObj.team;
        }
        if (v !== activeVehicle || activeSeat !== 'driver') {
          v.x = lerp(v.x, peer.x, Math.min(1, dt * 12));
          v.z = lerp(v.z, peer.z, Math.min(1, dt * 12));
          if (v.type === 'heli' || v.type === 'plane' || v.type === 'boat') v.y = lerp(v.y, peer.y || v.y, Math.min(1, dt * 12));
          v.heading = peer.yaw ?? v.heading;
          v.group.position.set(v.x, v.y != null ? v.y : 0.03, v.z);
          v.group.rotation.y = v.heading;
          if (v === activeVehicle) player.pos.set(v.x, (v.y || 0) + 1.0, v.z);
        }
      } else if (peer.seat === 'gunner' && !v.gunner) {
        v.gunner = crewObj;
      } else if (peer.seat === 'passenger') {
        v.passengers.push(crewObj);
      }
    }
  }

  /* Update mounted AI ally gunners & passengers */
  for (const v of allV) {
    if (v.wrecked) continue;
    const cos = Math.cos(v.heading || 0), sin = Math.sin(v.heading || 0);
    const toWorld = (off) => new THREE.Vector3(
      v.x + off[0] * cos + off[2] * sin,
      (v.y != null ? v.y : 0.03) + off[1],
      v.z - off[0] * sin + off[2] * cos
    );

    if (v.gunner && isNpcCrewMember(v.gunner)) {
      const a = v.gunner;
      if (!a.alive) {
        restoreCrewModel(a.model);
        v.gunner = null;
        if (a.mountedVehicle === v) { a.mountedVehicle = null; a.mountedSeat = null; }
        if (v === activeVehicle) { updateHUD(); updateVehicleReticle(); }
      } else {
        const baseYaw = v.style === 'tank' ? ((v.heading || 0) + (v.turretYaw || 0)) : (v.heading || 0);
        if (v.gunnerYaw == null) v.gunnerYaw = baseYaw;
        const seatAnchor = getGunnerSeatWorldPos(v, v.gunnerYaw);
        const muzzleProbeY = getGunnerMuzzleWorldPos(v, seatAnchor, v.gunnerYaw).y;

        /* Smart LOS-first target acquisition across all enemy team members (REDFOR, hostile cops, enemy peers & enemy vehicles) */
        a.gunnerCooldown = Math.max(0, (a.gunnerCooldown || 0) - dt);
        a.gunnerBurstPause = Math.max(0, (a.gunnerBurstPause || 0) - dt);
        const target = getGunnerTarget(v, a, seatAnchor, muzzleProbeY, allV, dt);
        a.gunnerTarget = target ? target.ref : null;

        let desiredYaw = baseYaw;
        let aimPitch = 0;
        let yawErr = 0;
        if (target) {
          desiredYaw = Math.atan2(-(target.x - seatAnchor.x), -(target.z - seatAnchor.z));
          const horizD = Math.max(0.5, target.dist);
          aimPitch = Math.atan2(target.aimY - muzzleProbeY, horizD);
        }

        /* Smooth, responsive turret slewing toward the tracked target */
        yawErr = wrapAngleRad(desiredYaw - v.gunnerYaw);
        const slewRate = v.type === 'heli' ? 6.8 : 5.6;
        const maxStep = slewRate * dt;
        v.gunnerYaw = wrapAngleRad(v.gunnerYaw + clamp(yawErr, -maxStep, maxStep));
        yawErr = wrapAngleRad(desiredYaw - v.gunnerYaw);

        /* Reposition gunner behind the gun shield along updated gunnerYaw & swivel vehicle's mounted turret */
        const gp = getGunnerSeatWorldPos(v, v.gunnerYaw);
        a.group.position.copy(gp);
        a.heading = v.gunnerYaw;
        a.group.rotation.y = v.gunnerYaw;
        a.group.visible = !(v === activeVehicle && player.cameraMode === '1p' && activeSeat === 'driver' && v.type !== 'heli');

        if (v.style === 'humvee' && v.model && v.model.turret) {
          v.model.turret.rotation.y = wrapAngleRad(v.gunnerYaw - (v.heading || 0));
        } else if (v.style === 'tank' && v.model && v.model.roofGun) {
          v.model.roofGun.rotation.y = wrapAngleRad(v.gunnerYaw - baseYaw);
        } else if (v.type === 'boat' && v.model && v.model.turret) {
          v.model.turret.rotation.y = wrapAngleRad(v.gunnerYaw - (v.heading || 0));
        } else if (v.type === 'heli' && v.model && v.model.chinTurret) {
          v.model.chinTurret.rotation.y = wrapAngleRad(v.gunnerYaw - (v.heading || 0));
          if (v.model.chinBarrel) v.model.chinBarrel.rotation.x = clamp(aimPitch, -0.75, 0.35);
        }

        let firedNow = false;
        if (target && target.hasLOS && Math.abs(yawErr) < 0.28 && a.gunnerBurstPause <= 0 && a.gunnerCooldown <= 0) {
          const from = getGunnerMuzzleWorldPos(v, gp, v.gunnerYaw);
          const to = new THREE.Vector3(target.x, target.aimY, target.z);
          if (hasLineOfSight(from, to)) {
            if (!a.gunnerBurstLeft || a.gunnerBurstLeft <= 0) {
              a.gunnerBurstLeft = 5 + Math.floor(Math.random() * 4);
            }
            a.gunnerBurstLeft--;
            a.gunnerCooldown = 0.135;
            if (a.gunnerBurstLeft <= 0) {
              a.gunnerBurstPause = rand(0.36, 0.56);
            }
            firedNow = true;

            const hitChance = clamp(0.78 - target.dist * 0.0032, 0.32, 0.78);
            const hit = Math.random() < hitChance;
            const end = to.clone();
            if (!hit) {
              const spread = clamp(0.55 + target.dist * 0.012, 0.55, 2.2);
              end.x += rand(-spread, spread);
              end.y += rand(-0.35, 0.65);
              end.z += rand(-spread, spread);
            }
            addTracer(from, end, 0xffd27a, 0.95);
            addImpactFlash(from, 0xffcc55, 0.62);
            if (KC.multiplayer) KC.multiplayer.broadcastShot(from, end, 0xffd27a);
            if (v === activeVehicle || dist2(gp.x, gp.z, player.pos.x, player.pos.z) < 80) {
              G.sound.shoot('rifle');
            }

            if (hit) {
              if (target.kind === 'npc' && target.ref && target.ref.alive) {
                if (v === activeVehicle) {
                  damageActor(target.ref, 64, end, false, 'torso');
                } else {
                  const enemy = target.ref;
                  enemy.hp -= 64;
                  enemy.flinchTimer = 0.4;
                  enemy.suppressedTimer = 2.0;
                  spawnParticles(end.x, end.y, end.z, 0xa80f22, 8, 3.6, 0.45, 10);
                  addImpactFlash(end, 0xb3122b, 0.35);
                  if (enemy.hp <= 0) {
                    killActor(enemy, 'ally');
                  } else {
                    const cov = findCoverPosition(enemy, gp.x, gp.z);
                    if (cov) { enemy.coverPos = cov; enemy.aiState = 'seeking_cover'; enemy.stateTimer = 3.0; }
                  }
                }
              } else if (target.kind === 'vehicle' && target.ref && !target.ref.wrecked) {
                damageVehicle(target.ref, 34, end, 'heavy_cal');
              } else if (target.kind === 'player') {
                applyPlayerDamage(38);
                player.shake = Math.max(player.shake, 0.6);
                spawnParticles(end.x, end.y, end.z, 0xa80f22, 7, 3.4, 0.42, 10);
              } else if (target.kind === 'peer') {
                addImpactFlash(end, 0xb3122b, 0.4);
                spawnParticles(end.x, end.y, end.z, 0xa80f22, 6, 3.2, 0.4, 10);
              }
            } else {
              /* Bullet impact flash & dust on near misses */
              addImpactFlash(end, 0xffb85c, 0.32);
              spawnParticles(end.x, Math.max(0.08, end.y), end.z, 0xc9b58e, 3, 2.2, 0.3, 6);
            }
          }
        }
        applyGunnerSeatPose(a.model, v, firedNow || a.gunnerCooldown > 0.06, aimPitch);
      }
    }

    /* Show Human Player seated cleanly inside the Gunner Seat in 3rd-Person view! */
    if (v === activeVehicle && activeSeat === 'gunner' && playerRig) {
      const showGunnerRig = G.mode === 'playing' && player.cameraMode === '3p';
      playerRig.group.visible = showGunnerRig;
      if (showGunnerRig) {
        const aimYaw = (v.heading || 0) + player.carLookYaw;
        const gp = getGunnerSeatWorldPos(v, aimYaw);
        playerRig.group.position.copy(gp);
        playerRig.group.rotation.y = aimYaw;
        if (v.style === 'tank' && v.model && v.model.roofGun) {
          v.model.roofGun.rotation.y = wrapAngleRad(player.carLookYaw - (v.turretYaw || 0));
        } else if (v.type === 'boat' && v.model && v.model.turret) {
          v.model.turret.rotation.y = player.carLookYaw;
        } else if (v.type === 'heli' && v.model && v.model.chinTurret) {
          v.model.chinTurret.rotation.y = player.carLookYaw;
          if (v.model.chinBarrel) v.model.chinBarrel.rotation.x = clamp(player.carLookPitch, -0.75, 0.35);
        }
        applyGunnerSeatPose(playerRig, v, pointer.firing || gamepadState.vehFire || isControlDown('vehicleFire'), player.carLookPitch);
      }
    }

    if (v.passengers && v.passengers.length) {
      for (let pi = v.passengers.length - 1; pi >= 0; pi--) {
        const p = v.passengers[pi];
        if (!p || (p.type !== 'ally' && !(G.gameMode === 'bf' && p.type === 'thug' && p.military))) continue;
        if (!p.alive) { v.passengers.splice(pi, 1); continue; }
        const pp = toWorld(v.seatOffsetPassenger || [0.58, 0.55, 0.45]);
        p.group.position.copy(pp);
        p.group.rotation.y = v.heading || 0;
        p.group.visible = v.type === 'boat' || v.type === 'heli';
      }
    }
  }
}

/* ============================================================
   BF NPC VEHICLE WARFARE — AI Drivers, Crews & Convoy Assaults
   (Battlefield mode only: both factions crew tanks/humvees/APCs,
    river gunboats & an attack helicopter, drive or fly toward
    contested sectors, and dismount to fight for the objectives!)
   ============================================================ */
const NPC_MILITARY_STYLES = { tank: true, humvee: true, armored: true };

function enemyTeamName() {
  return PLAYER_TEAM === 'blue' ? 'red' : 'blue';
}

function isNpcCrewMember(npc) {
  return npc && ((npc.type === 'ally') || (npc.type === 'thug' && npc.military));
}

function pickNpcAssaultZone(own, x, z) {
  /* own = 'player' | 'enemy' faction label. Mode-aware priority:
     - base_defense: OPFOR pushes BLUEFOR Command Core, allies patrol Core perimeter
     - ctf: vehicles push opposing flag or chase carried flag
     - tdm: vehicles push central plaza / active combat sector
     - conquest: contested sectors first, then closest unowned sector */
  if (mpMatch.mode === 'base_defense') {
    const core = mpMatch.defense.corePos || (bfZones.find((zo) => zo.owner === 'player') || bfZones[0]);
    if (core) return { name: 'COMMAND CORE', x: core.x, z: core.z, owner: 'player' };
  }
  if (mpMatch.mode === 'ctf') {
    const targetFlag = own === 'player' ? mpMatch.ctf.enemyFlag : mpMatch.ctf.playerFlag;
    if (targetFlag) return { name: own === 'player' ? 'OPFOR FLAG' : 'BLUEFOR FLAG', x: targetFlag.x, z: targetFlag.z };
  }
  if (mpMatch.mode === 'tdm' && bfZones.length) {
    return bfZones[0];
  }
  const notOwned = bfZones.filter((zo) => zo.owner !== own);
  if (!notOwned.length) return null;
  const contested = notOwned.filter((zo) => zo.contested || zo.capturing);
  const pool = contested.length ? contested : notOwned;
  let best = null, bestD = Infinity;
  for (const zo of pool) {
    const d = dist2(x, z, zo.x, zo.z);
    if (d < bestD) { bestD = d; best = zo; }
  }
  return best;
}

function mountNpcDriver(npc, v) {
  if (!npc || !npc.alive || npc.mountedVehicle || !v || v.wrecked || v.npcDriver || v.driver || v.controlled) return false;
  v.driver = npc;
  v.npcDriver = npc;
  v.speed = 0;
  v.team = npc.type === 'ally' ? PLAYER_TEAM : enemyTeamName();
  npc.mountedVehicle = v;
  npc.mountedSeat = 'driver';
  npc.group.visible = false;
  npc.crouching = false;
  npc.aiState = 'patrol';
  v.aiZone = null;
  return true;
}

function mountNpcCrew(npc, v) {
  if (!npc || !npc.alive || npc.mountedVehicle || !v || v.wrecked) return false;
  if (v.hasGunnerSeat && !v.gunner) {
    v.gunner = npc;
    npc.mountedVehicle = v;
    npc.mountedSeat = 'gunner';
    npc.gunnerCooldown = 0.3;
    npc.group.visible = true;
    return true;
  }
  if ((v.passengers?.length || 0) < (v.maxPassengers || 0)) {
    v.passengers.push(npc);
    npc.mountedVehicle = v;
    npc.mountedSeat = 'passenger';
    npc.group.visible = v.type === 'boat' || v.type === 'heli';
    return true;
  }
  return false;
}

function dismountNpcFromVehicle(npc, landedZone) {
  if (!npc || !npc.mountedVehicle) return;
  const v = npc.mountedVehicle;
  if (v.npcDriver === npc) { v.npcDriver = null; v.driver = null; v.speed = 0; }
  if (v.gunner === npc) v.gunner = null;
  const idx = v.passengers ? v.passengers.indexOf(npc) : -1;
  if (idx >= 0) v.passengers.splice(idx, 1);
  npc.mountedVehicle = null;
  npc.mountedSeat = null;
  if (!npc.alive) return; /* corpse is handled by the death path; just clear seat refs */
  npc.gunnerTarget = null;
  restoreCrewModel(npc.model);
  const spot = findClearSpotNear(v.x, v.z, 2.4, 7.5);
  /* Keep dismounting troops on dry land — river crews hop ashore onto the beach */
  if (G.gameMode === 'bf' && spot.x < -131) {
    for (let i = 0; i < 14; i++) {
      const cand = { x: rand(-130, -122), z: clamp(v.z + rand(-14, 14), -250, 250) };
      if (!collidesCircle(cand.x, cand.z, 0.55)) { spot.x = cand.x; spot.z = cand.z; break; }
    }
  }
  npc.group.position.set(spot.x, 0.14, spot.z);
  npc.group.visible = true;
  npc.aiState = 'patrol';
  npc.crouching = false;
  npc.hasLos = false;
  npc.losTimer = 0;
  if (landedZone) { npc.targetZone = landedZone; }
  if (v === activeVehicle) { updateHUD(); updateVehicleReticle(); }
}

function dismountNpcCrew(v, landedZone) {
  if (!v) return;
  const crew = [];
  if (v.npcDriver) crew.push(v.npcDriver);
  if (isNpcCrewMember(v.gunner)) crew.push(v.gunner);
  for (const p of (v.passengers || [])) {
    if (isNpcCrewMember(p)) crew.push(p);
  }
  /* Driver seat frees first, in order, so each soldier keeps a unique mount ref */
  for (const npc of crew) dismountNpcFromVehicle(npc, landedZone);
  if (!crew.some((c) => c === v.npcDriver) && v.npcDriver) { v.npcDriver = null; v.driver = null; v.speed = 0; }
}

function carProbeBlocked(v, yaw, probeDist) {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const px = v.x + fx * probeDist, pz = v.z + fz * probeDist;
  if (collidesCircle(px, pz, Math.max(1.6, (v.halfW || 1.1) + 0.8), false, v, groundHeightAt(v.x, v.z))) return true;
  /* Living infantry standing in the path -> brake instead of grinding through */
  const ax = v.x + fx * 3.1, az = v.z + fz * 3.1;
  for (const list of [allies, thugs]) {
    for (const a of list) {
      if (!a.alive || a.mountedVehicle) continue;
      const dx = a.group.position.x - ax, dz = a.group.position.z - az;
      if (dx * dx + dz * dz < 2.3 * 2.3) return true;
    }
  }
  if (!activeVehicle && G.mode !== 'deploying') {
    const dx = player.pos.x - ax, dz = player.pos.z - az;
    if (dx * dx + dz * dz < 2.6 * 2.6) return true;
  }
  return false;
}

function updateNpcDriverWeapons(dt, v, own) {
  /* Tank coaxial .50 sweeps nearby hostile infantry while the AI driver fights */
  if (v.style !== 'tank' || !v.model || !v.model.turret) return;
  v.coaxCooldown = Math.max(0, (v.coaxCooldown || 0) - dt);
  v.coaxBurstPause = Math.max(0, (v.coaxBurstPause || 0) - dt);
  const enemyDriver = own === 'enemy';
  let target = null, bestD = 46;
  if (enemyDriver) {
    for (const a of allies) {
      if (!a.alive) continue;
      const d = dist2(v.x, v.z, a.group.position.x, a.group.position.z);
      if (d < bestD) { bestD = d; target = a; }
    }
    if (!activeVehicle && G.mode === 'playing') {
      const d = dist2(v.x, v.z, player.pos.x, player.pos.z);
      if (d < bestD) { bestD = d; target = 'player'; }
    }
  } else {
    for (const t of thugs) {
      if (!t.alive) continue;
      const d = dist2(v.x, v.z, t.group.position.x, t.group.position.z);
      if (d < bestD) { bestD = d; target = t; }
    }
  }
  if (!target) {
    /* No fight nearby: sweep turret back to the hull-forward position */
    v.turretYaw = wrapAngleRad((v.turretYaw || 0) + clamp(wrapAngleRad(0 - (v.turretYaw || 0)), -1.6 * dt, 1.6 * dt));
    v.model.turret.rotation.y = v.turretYaw || 0;
    return;
  }
  const tx = target === 'player' ? player.pos.x : target.group.position.x;
  const tz = target === 'player' ? player.pos.z : target.group.position.z;
  const desired = Math.atan2(-(tx - v.x), -(tz - v.z));
  const localErr = wrapAngleRad(desired - v.heading - (v.turretYaw || 0));
  v.turretYaw = wrapAngleRad((v.turretYaw || 0) + clamp(localErr, -2.3 * dt, 2.3 * dt));
  v.model.turret.rotation.y = v.turretYaw || 0;

  if (Math.abs(localErr) > 0.12 || v.coaxCooldown > 0 || v.coaxBurstPause > 0 || bestD < 5) return;
  if (!(v.coaxBurstLeft > 0)) v.coaxBurstLeft = 5 + Math.floor(Math.random() * 4);
  const aimYaw = v.heading + (v.turretYaw || 0);
  const seat = getGunnerSeatWorldPos(v, aimYaw);
  const from = getGunnerMuzzleWorldPos(v, seat, aimYaw);
  const aimY = (target === 'player' ? player.pos.y + playerHitHeight() : (target.group.position.y || 0) + 1.2);
  const to = new THREE.Vector3(tx, aimY, tz);
  if (!hasLineOfSight(from, to)) return;
  v.coaxBurstLeft--;
  v.coaxCooldown = 0.14;
  if (v.coaxBurstLeft <= 0) v.coaxBurstPause = rand(0.5, 0.95);
  const hit = Math.random() < clamp(0.68 - bestD * 0.005, 0.25, 0.68);
  const end = to.clone();
  if (!hit) {
    end.x += rand(-1.5, 1.5); end.y += rand(-0.5, 0.9); end.z += rand(-1.5, 1.5);
  }
  addTracer(from, end, 0xffd27a, 0.95);
  addImpactFlash(from, 0xffcc55, 0.55);
  if (KC.multiplayer) KC.multiplayer.broadcastShot(from, end, 0xffd27a);
  if (dist2(v.x, v.z, player.pos.x, player.pos.z) < 85) G.sound.shoot('rifle');
  if (hit) {
    if (target === 'player') {
      applyPlayerDamage(34);
      player.shake = Math.max(player.shake, 0.55);
      spawnParticles(end.x, end.y, end.z, 0xa80f22, 6, 3.2, 0.4, 10);
    } else {
      const victim = target;
      victim.hp -= 64;
      victim.flinchTimer = 0.4;
      victim.suppressedTimer = 2.0;
      spawnParticles(end.x, end.y, end.z, 0xa80f22, 8, 3.6, 0.45, 10);
      if (victim.hp <= 0) killActor(victim, enemyDriver ? 'ally' : 'shot');
      else {
        const cov = findCoverPosition(victim, v.x, v.z);
        if (cov) { victim.coverPos = cov; victim.aiState = 'seeking_cover'; victim.stateTimer = 3.0; }
      }
    }
  } else {
    addImpactFlash(end, 0xffb85c, 0.3);
    spawnParticles(end.x, Math.max(0.08, end.y), end.z, 0xc9b58e, 3, 2.2, 0.3, 6);
  }
}

function updateNpcGroundVehicle(v, dt) {
  if (v.wrecked) {
    /* Wreck: free every NPC crew member so nobody stays mounted forever */
    dismountNpcCrew(v);
    return;
  }
  if (v.controlled) return;
  const drv = v.npcDriver;
  if (drv && !drv.alive) {
    /* Pilot/driver killed: the ride halts and the crew bail out to fight on foot */
    v.npcDriver = null; v.driver = null; v.speed = 0;
    dismountNpcCrew(v);
    return;
  }
  if (!drv) return;
  const own = (v.team || PLAYER_TEAM) === PLAYER_TEAM ? 'player' : 'enemy';
  updateNpcDriverWeapons(dt, v, own);

  let zone = v.aiZone;
  if (!zone || bfZones.indexOf(zone) < 0 || zone.owner === own) {
    zone = v.aiZone = pickNpcAssaultZone(own, v.x, v.z);
    if (!zone) { v.speed = 0; return; }
  }
  const d = dist2(v.x, v.z, zone.x, zone.z);
  if (d < 12.5) {
    /* Arrived at the objective: crew dismounts & assaults the sector on foot.
       The empty vehicle stays behind for anyone to capture or commandeer. */
    dismountNpcCrew(v, zone);
    if (dist2(v.x, v.z, player.pos.x, player.pos.z) < 190) {
      notify('CONQUEST', (own === 'player' ? 'ALLIED' : 'OPFOR') + ' SQUAD DISMOUNTED AT ' + zone.code, own === 'player' ? 'money' : 'danger');
    }
    return;
  }

  const isTank = v.style === 'tank';
  const turnRate = isTank ? 1.25 : 1.6;
  const cruise = clamp((v.maxSpeed || 24) * (isTank ? 0.52 : 0.6), 9, 19);
  let speed = cruise;
  const desiredYaw = Math.atan2(-(zone.x - v.x), -(zone.z - v.z));
  let steerErr = wrapAngleRad(desiredYaw - v.heading);
  const probeDist = 3.0 + speed * 0.26;
  v.unstickTimer = Math.max(0, (v.unstickTimer || 0) - dt * 0.5);
  v.reverseTimer = Math.max(0, (v.reverseTimer || 0) - dt);
  if (v.reverseTimer > 0) {
    /* Boxed in: back out while swinging the hull toward a new heading */
    speed = -4.5;
    steerErr = (v.unstickDir || 1) * 1.4;
  } else {
    if (Math.abs(steerErr) > 1.35) speed *= 0.5;
    if (carProbeBlocked(v, v.heading, probeDist)) {
      let detour = null;
      for (const off of [0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.3, -2.3, 3.03, -3.03]) {
        const testYaw = wrapAngleRad(v.heading + off);
        if (!carProbeBlocked(v, testYaw, probeDist * 0.72)) { detour = off; break; }
      }
      if (detour == null) {
        /* Wall corner: try near-reverse headings with a close probe to slip out */
        for (const off of [0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.3, -2.3, 3.03, -3.03]) {
          const testYaw = wrapAngleRad(v.heading + off);
          if (!carProbeBlocked(v, testYaw, probeDist * 0.4)) { detour = off; break; }
        }
      }
      if (detour != null) {
        speed *= 0.42;
        steerErr = detour;
      } else {
        speed = 0;
        v.unstickTimer += dt;
        if (d < 36 && v.unstickTimer > 1.0) {
          /* Siege: the objective is walled off — crew dismounts and storms it on foot */
          dismountNpcCrew(v, zone);
          if (dist2(v.x, v.z, player.pos.x, player.pos.z) < 190) {
            notify('ASSAULT', (own === 'player' ? 'ALLIED' : 'OPFOR') + ' INFANTRY STORMING ' + zone.code, own === 'player' ? 'money' : 'danger');
          }
          return;
        }
        if (v.unstickTimer > 1.4) {
          v.reverseTimer = 1.1;
          v.unstickDir = Math.random() < 0.5 ? 1 : -1;
          v.unstickTimer = 0;
        }
      }
    }
  }
  v.heading = wrapAngleRad(v.heading + clamp(steerErr, -turnRate * dt, turnRate * dt));
  v.speed = lerp(v.speed, speed, Math.min(1, dt * 4));
  const fx = -Math.sin(v.heading), fz = -Math.cos(v.heading);
  const desiredX = v.x + fx * v.speed * dt, desiredZ = v.z + fz * v.speed * dt;
  const resC = resolveCircleWorld(desiredX, desiredZ, 1.22, false, v, groundHeightAt(v.x, v.z));
  const resF = resolveCircleWorld(desiredX + fx * 0.95, desiredZ + fz * 0.95, 1.02, false, v, groundHeightAt(v.x, v.z));
  if (!resC.didHit && !resF.didHit) {
    v.x = desiredX; v.z = desiredZ;
  } else {
    v.x = resC.x; v.z = resC.z;
    v.speed *= 0.3;
  }
  placeGroundCar(v);
  v.group.rotation.y = v.heading;
  /* Keep the (hidden) driver's position on the hull so hostile targeting uses the vehicle, not a stale mount ghost */
  if (v.npcDriver) v.npcDriver.group.position.set(v.x, v.y + 0.11, v.z);
  if (v.group.visible && v.model && v.model.wheels) {
    for (const w of v.model.wheels) w.rotation.x += v.speed * dt * 2.5;
  }
  v.group.visible = dist2(v.x, v.z, activeVehicle ? activeVehicle.x : player.pos.x, activeVehicle ? activeVehicle.z : player.pos.z) <= 195;
}

const NPC_BOAT_LANE = { minX: -176, maxX: -150 };
function updateNpcBoat(v, dt) {
  if (v.wrecked) {
    /* Wreck: free every NPC crew member so nobody stays mounted forever */
    dismountNpcCrew(v);
    return;
  }
  const drv = v.npcDriver;
  if (drv && !drv.alive) {
    v.npcDriver = null; v.driver = null; v.speed = 0;
    dismountNpcCrew(v);
    return;
  }
  if (!drv) return;
  /* River gunboat patrol: slalom between random water lanes & shell the shore */
  if (!v.aiWaypoint || (dist2(v.x, v.z, v.aiWaypoint.x, v.aiWaypoint.z) < 9 && v.aiWaypoint.dwell <= 0)) {
    v.aiWaypoint = { x: rand(NPC_BOAT_LANE.minX, NPC_BOAT_LANE.maxX), z: rand(-200, 200), dwell: rand(2.5, 6) };
  }
  if (v.aiWaypoint.dwell > 0) {
    v.aiWaypoint.dwell -= dt;
    v.speed = lerp(v.speed, 0, Math.min(1, dt * 2.2));
    v.x += -Math.sin(v.heading) * v.speed * dt;
    v.z += -Math.cos(v.heading) * v.speed * dt;
    v.group.position.set(v.x, v.y || -0.18, v.z);
    v.group.rotation.y = v.heading;
    return;
  }
  const targetAngle = Math.atan2(-(v.aiWaypoint.x - v.x), -(v.aiWaypoint.z - v.z));
  const err = wrapAngleRad(targetAngle - v.heading);
  v.heading = wrapAngleRad(v.heading + clamp(err, -0.85 * dt, 0.85 * dt));
  const cruise = clamp((v.maxSpeed || 19) * 0.5, 6, 12);
  v.speed = lerp(v.speed, cruise, Math.min(1, dt * 1.6));
  v.x = clamp(v.x + -Math.sin(v.heading) * v.speed * dt, NPC_BOAT_LANE.minX - 2, NPC_BOAT_LANE.maxX);
  v.z = clamp(v.z + -Math.cos(v.heading) * v.speed * dt, -238, 238);
  v.group.position.set(v.x, v.y || -0.18, v.z);
  v.group.rotation.y = v.heading;
  if (v.model && v.model.turret && !v.gunner) v.model.turret.rotation.y = wrapAngleRad(0);
  /* Hidden driver rides the hull for targeting coherence */
  if (v.npcDriver) v.npcDriver.group.position.set(v.x, 0.14, v.z);
  /* Light bow wake while moving */
  v.wakeTimer = (v.wakeTimer || 0) - dt;
  if (Math.abs(v.speed) > 3 && v.wakeTimer <= 0) {
    v.wakeTimer = 0.09;
    const sternX = v.x + Math.sin(v.heading) * 2.4, sternZ = v.z + Math.cos(v.heading) * 2.4;
    spawnParticles(sternX, 0.02, sternZ, 0xdff4ff, 2, 1.6, 0.4, 4.5);
  }
}

function updateNpcHeli(v, dt) {
  if (v.wrecked) {
    /* Wreck: free every NPC crew member so nobody stays mounted forever */
    dismountNpcCrew(v);
    return;
  }
  if (v.controlled) return;
  const drv = v.npcDriver;
  if (drv && !drv.alive) {
    /* Pilot down: heli settles via unoccupied-aircraft physics, crew dismounts */
    v.npcDriver = null; v.driver = null;
    dismountNpcCrew(v);
    return;
  }
  if (!drv) return;
  const own = (v.team || PLAYER_TEAM) === PLAYER_TEAM ? 'player' : 'enemy';
  let zone = v.aiZone;
  if (!zone || bfZones.indexOf(zone) < 0 || (v.aiStage === 'cruise' && zone.owner === own)) {
    zone = v.aiZone = pickNpcAssaultZone(own, v.x, v.z);
    if (!zone) { v.aiStage = 'done'; }
  }
  const stage = v.aiStage || 'takeoff';
  const cruiseH = 16;
  if (stage === 'takeoff') {
    v.y = (v.y || 0.5) + 9.5 * dt;
    v.pitch = lerp(v.pitch || 0, 0, Math.min(1, dt * 3));
    if (v.y >= cruiseH) { v.y = cruiseH; v.aiStage = 'cruise'; }
  } else if (stage === 'cruise' && zone) {
    const dTarget = dist2(v.x, v.z, zone.x, zone.z);
    const desiredYaw = Math.atan2(-(zone.x - v.x), -(zone.z - v.z));
    const err = wrapAngleRad(desiredYaw - v.heading);
    v.heading = wrapAngleRad(v.heading + clamp(err, -1.1 * dt, 1.1 * dt));
    v.roll = lerp(v.roll || 0, clamp(-err * 0.45, -0.3, 0.3), Math.min(1, dt * 2));
    v.pitch = lerp(v.pitch || 0, 0.13, Math.min(1, dt * 2));
    const cruise = 21;
    v.speed = cruise;
    v.x = clamp(v.x + -Math.sin(v.heading) * cruise * dt, -250, 250);
    v.z = clamp(v.z + -Math.cos(v.heading) * cruise * dt, -250, 250);
    if (dTarget < zone.radius + 15) v.aiStage = 'land';
  } else if (stage === 'land' && zone) {
    /* Descend onto a clear LZ just off the flag, then the squad pours out */
    const lx = zone.x + Math.cos(v.heading) * 5.5, lz = zone.z - Math.sin(v.heading) * 5.5;
    v.x = lerp(v.x, lx, Math.min(1, dt * 1.2));
    v.z = lerp(v.z, lz, Math.min(1, dt * 1.2));
    v.pitch = lerp(v.pitch || 0, 0, Math.min(1, dt * 3));
    v.roll = lerp(v.roll || 0, 0, Math.min(1, dt * 3));
    v.speed = lerp(v.speed, 0, Math.min(1, dt * 3));
    v.y -= 4.4 * dt;
    if (v.y <= groundHeightAt(v.x, v.z) + 0.55) {
      v.y = groundHeightAt(v.x, v.z) + 0.55;
      v.aiStage = 'done';
      dismountNpcCrew(v, zone);
      v.speed = 0; v.vx = 0; v.vz = 0; v.verticalSpeed = 0;
      if (dist2(v.x, v.z, player.pos.x, player.pos.z) < 190) {
        notify('AIR ASSAULT', (own === 'player' ? 'ALLIED' : 'OPFOR') + ' HELO TROOPS DEPLOYED AT ' + zone.code, own === 'player' ? 'money' : 'danger');
      }
      return;
    }
  } else {
    /* done/idle */
    v.pitch = lerp(v.pitch || 0, 0, Math.min(1, dt * 3));
    v.roll = lerp(v.roll || 0, 0, Math.min(1, dt * 3));
    v.speed = Math.max(0, (v.speed || 0) - dt * 12);
  }
  v.rotorPhase = (v.rotorPhase || 0) + dt * 16;
  if (v.model.rotorHub) v.model.rotorHub.rotation.y = v.rotorPhase;
  if (v.model.tailRotor) v.model.tailRotor.rotation.x = v.rotorPhase * 1.6;
  /* Hidden pilot rides the hull for targeting coherence */
  if (v.npcDriver) v.npcDriver.group.position.set(v.x, v.y, v.z);
  v.group.position.set(v.x, v.y, v.z);
  v.group.rotation.order = 'YXZ';
  v.group.rotation.set(v.pitch || 0, v.heading, v.roll || 0);
}

function updateNpcVehicleDrivers(dt) {
  if (G.gameMode !== 'bf') return;
  if (!city || !city.zones) return;
  for (const v of cars) updateNpcGroundVehicle(v, dt);
  for (const v of boats) updateNpcBoat(v, dt);
  for (const v of helis) updateNpcHeli(v, dt);
}

/* ---------- Convoy & assault launchers ---------- */
function gatherNpcCrewPool(v, faction, want) {
  const src = faction === 'ally' ? allies : thugs;
  const pool = [];
  for (const a of src) {
    if (!a.alive || a.mountedVehicle) continue;
    const d = dist2(v.x, v.z, a.group.position.x, a.group.position.z);
    if (d < 46) pool.push({ a, d });
  }
  pool.sort((p, q) => p.d - q.d);
  return pool.slice(0, want).map((o) => o.a);
}

function spawnFreshNpcCrewAt(v, faction) {
  const p = findClearSpotNear(v.x + rand(-3, 3), v.z + rand(-3, 3), 2, 6);
  return faction === 'ally'
    ? makeAlly(p.x, p.z)
    : makeHostile('thug', p.x, p.z, { military: true, team: enemyTeamName(), gangster: false });
}

function crewNpcVehicle(v, faction, allowSurge = false) {
  const needDriver = !v.driver && !v.npcDriver;
  const openGunner = v.hasGunnerSeat && !v.gunner;
  const openPass = Math.max(0, (v.maxPassengers || 0) - (v.passengers?.length || 0));
  const want = (needDriver ? 1 : 0) + (openGunner ? 1 : 0) + openPass;
  let crew = gatherNpcCrewPool(v, faction, want);
  const src = faction === 'ally' ? allies : thugs;
  const living = src.filter((a) => a.alive).length;
  /* Air assaults are special-ops: they may surge slightly past the standing cap */
  const cap = (faction === 'ally' ? 13 : 18) + (allowSurge ? 4 : 0);
  const ticketOK = (faction === 'ally' ? bfTickets.player : bfTickets.enemy) > 25;
  let freshBudget = ticketOK ? Math.max(0, cap - living) : 0;
  freshBudget = Math.min(freshBudget, 4);
  while (crew.length < want && freshBudget > 0) {
    crew.push(spawnFreshNpcCrewAt(v, faction));
    freshBudget--;
  }
  if (!crew.length) return false;
  let mounted = 0;
  let idx = 0;
  if (needDriver && idx < crew.length) {
    if (mountNpcDriver(crew[idx], v)) mounted++;
    idx++;
  }
  while (idx < crew.length) {
    if (mountNpcCrew(crew[idx], v)) mounted++;
    idx++;
  }
  if (!mounted) return false;
  v.aiZone = pickNpcAssaultZone(faction === 'ally' ? 'player' : 'enemy', v.x, v.z);
  return true;
}

function countNpcDrivenVehicles() {
  let n = 0;
  for (const v of cars) if (v.npcDriver) n++;
  for (const v of boats) if (v.npcDriver) n++;
  for (const v of helis) if (v.npcDriver) n++;
  return n;
}

function removeUncrewedHull(v) {
  if (!v) return;
  if (v.hitMeshes) {
    for (let i = carHitMeshes.length - 1; i >= 0; i--) {
      if (v.hitMeshes.indexOf(carHitMeshes[i]) >= 0) carHitMeshes.splice(i, 1);
    }
  }
  scene.remove(v.group);
  const ci = cars.indexOf(v);
  if (ci >= 0) cars.splice(ci, 1);
}

/* Player-reserved hardware: FOB motorpark + east helipad (the west pad flies AI air assaults) */
const PLAYER_RESERVED_VEHICLES = [
  { x: 106, z: 132 }, { x: 134, z: 132 }, { x: 118, z: 122 },
  { x: 148, z: 134 }
];

function freeVehicleCandidates(faction) {
  const out = [];
  for (const v of cars) {
    if (v.wrecked || v.controlled || v.driver || v.npcDriver || isNpcCrewMember(v.gunner)) continue;
    if (v.passengers && v.passengers.length) continue;
    if (!NPC_MILITARY_STYLES[v.style]) continue;
    if (dist2(v.x, v.z, player.pos.x, player.pos.z) < 30) continue;
    if (faction === 'ally' && PLAYER_RESERVED_VEHICLES.some((r) => dist2(v.x, v.z, r.x, r.z) < 12)) continue;
    if (faction === 'enemy' && dist2(v.x, v.z, bfBasePoint('enemy').x, bfBasePoint('enemy').z) > 75) continue; /* OPFOR columns launch from their own camp */
    out.push(v);
  }
  return out;
}

/* Spawn/base anchor for a faction on whichever theatre is loaded */
function bfBasePoint(faction) {
  const sp = city && city.spawnPoints;
  const list = faction === 'ally' ? (sp && sp.player) : (sp && sp.enemy);
  return (list && list[0]) || { x: 0, z: 0 };
}

function spawnFreshConvoyVehicle(faction) {
  const base = bfBasePoint(faction);
  const bx = base.x;
  const bz = base.z;
  for (let i = 0; i < 26; i++) {
    const a = rand(0, Math.PI * 2);
    const r = rand(6, 20);
    const px = bx + Math.cos(a) * r, pz = bz + Math.sin(a) * r;
    const style = Math.random() < 0.45 ? 'tank' : (Math.random() < 0.6 ? 'humvee' : 'armored');
    const spot = { x: px, z: pz, heading: Math.atan2(-(-20 - px), -(0 - pz)), color: faction === 'enemy' ? 0x3f4338 : 0x4a5a3a, style, kind: 'parked' };
    if (vehicleSpawnCanMove(spot)) return makeCarObject(spot);
  }
  return null;
}

function launchNpcVehicleAssault(faction) {
  if (G.gameMode !== 'bf' || !bfZones.length || !city || city.noVehicles) return null;
  const tickets = faction === 'ally' ? bfTickets.player : bfTickets.enemy;
  if (tickets < 15) return null;
  let v = null;
  const candidates = freeVehicleCandidates(faction);
  if (candidates.length) {
    /* Try candidates until one actually crews up (some may sit near player spawns) */
    for (let i = candidates.length - 1; i >= 0; i--) {
      const idx = Math.floor(Math.random() * candidates.length);
      const cand = candidates.splice(idx, 1)[0];
      if (crewNpcVehicle(cand, faction)) { v = cand; break; }
    }
  }
  if (!v) {
    if ((faction === 'ally' ? bfTickets.player : bfTickets.enemy) > 40) v = spawnFreshConvoyVehicle(faction);
    if (v && !crewNpcVehicle(v, faction)) {
      /* Never park a hollow husk: yank the uncrewed fresh hull entirely */
      removeUncrewedHull(v);
      v = null;
    }
  }
  if (!v) return null;
  if (v.aiZone) {
    notify('ARMOR COLUMN', (faction === 'ally' ? 'ALLIED' : 'OPFOR') + ' VEHICLES PUSHING TOWARD ' + v.aiZone.code + ' · ' + v.aiZone.name, faction === 'ally' ? 'money' : 'danger');
  }
  return v;
}

function launchNpcHeliAssault(faction) {
  if (G.gameMode !== 'bf' || !city || city.noVehicles) return null;
  const tickets = faction === 'ally' ? bfTickets.player : bfTickets.enemy;
  if (tickets < 45) return null;
  /* Each faction lifts from its own air pad on the theatre it is fighting over */
  const pad = faction === 'ally' ? { x: 84, z: 152 } : { x: -88, z: -192 };
  const bx = pad.x;
  const bz = pad.z;
  const candidates = helis.filter((v) => !v.wrecked && !v.controlled && !v.npcDriver && !v.driver
    && !isNpcCrewMember(v.gunner) && !(v.passengers && v.passengers.length)
    && !PLAYER_RESERVED_VEHICLES.some((r) => dist2(v.x, v.z, r.x, r.z) < 14)
    && dist2(v.x, v.z, bx, bz) < 65
    && dist2(v.x, v.z, player.pos.x, player.pos.z) > 30);
  if (!candidates.length) return null;
  const v = KC.pick(candidates);
  if (!crewNpcVehicle(v, faction, true)) return null;
  if (v.aiZone) notify('AIR ASSAULT', (faction === 'ally' ? 'ALLIED' : 'OPFOR') + ' HELO SQUAD LIFTING TOWARD ' + v.aiZone.code + ' · ' + v.aiZone.name, faction === 'ally' ? 'money' : 'danger');
  return v;
}

function launchNpcBoatCrew(faction) {
  if (G.gameMode !== 'bf' || !city || city.noVehicles) return null;
  const tickets = faction === 'ally' ? bfTickets.player : bfTickets.enemy;
  if (tickets < 30) return null;
  const candidates = boats.filter((v) => !v.wrecked && !v.controlled && !v.npcDriver && !v.driver
    && !isNpcCrewMember(v.gunner) && !(v.passengers && v.passengers.length)
    && dist2(v.x, v.z, player.pos.x, player.pos.z) > 45);
  if (!candidates.length) return null;
  const v = KC.pick(candidates);
  if (!crewNpcVehicle(v, faction)) return null;
  return v;
}

function seedNpcVehicleWar() {
  if (G.gameMode !== 'bf' || !city || city.noVehicles) return;
  bfConvoyTimer = rand(20, 30);
  launchNpcVehicleAssault('enemy');
  launchNpcVehicleAssault('ally');
  launchNpcHeliAssault('enemy');
  launchNpcHeliAssault('ally');
  launchNpcBoatCrew('enemy');
  launchNpcBoatCrew('ally');
}


/* ============================================================
   Extended Vehicle Physics: Helicopter, Plane, Boat
   ============================================================ */
/* ============================================================
   Native Vehicle Weapon Systems + Tactical Gunner Reticle
   (Helis, Fighter Jets, Armed Humvees, Patrol Gunboats)
   ============================================================ */
const activeRockets = [];

const VEHICLE_WEAPONS = {
  tank: [
    { id: '120mm', name: '120MM M256 APFSDS/HE', short: '1·120MM', kind: 'cannon', dmgType: 'antitank', reticle: 'missile', cooldown: 2.2, ammoMax: 12, reloadTime: 4.5, dmg: 340, vehDmg: 420, splash: 13.0, spread: 0.003, explosiveImpact: true },
    { id: 'coax50', name: 'COAXIAL .50 CAL MG', short: '2·.50CAL', kind: 'cannon', dmgType: 'heavy_cal', reticle: 'gun', cooldown: 0.11, ammoMax: 90, reloadTime: 3.0, dmg: 85, vehDmg: 36, splash: 0, spread: 0.012 }
  ],
  heli: [
    { id: '30mm', name: '30MM M230 CHAIN GUN', short: '1·30MM', kind: 'cannon', dmgType: 'heavy_cal', reticle: 'gun', cooldown: 0.11, ammoMax: 60, reloadTime: 2.8, dmg: 95, vehDmg: 42, splash: 4.5, spread: 0.012 },
    { id: 'hydra', name: 'HYDRA 70 ROCKETS', short: '2·HYDRA', kind: 'rocket', dmgType: 'explosive', reticle: 'missile', cooldown: 0.42, ammoMax: 8, reloadTime: 4.4, blastR: 16.5, dmg: 220, vehDmg: 320, speedBonus: 48 }
  ],
  plane: [
    { id: '20mm', name: '20MM M61 VULCAN', short: '1·20MM', kind: 'cannon', dmgType: 'heavy_cal', reticle: 'gun', cooldown: 0.075, ammoMax: 120, reloadTime: 3.0, dmg: 85, vehDmg: 38, splash: 3.6, spread: 0.011 },
    { id: 'agm', name: 'AGM-65 MISSILES', short: '2·AGM', kind: 'rocket', dmgType: 'explosive', reticle: 'missile', cooldown: 0.95, ammoMax: 4, reloadTime: 5.4, blastR: 19.0, dmg: 260, vehDmg: 380, speedBonus: 62 }
  ],
  humvee: [
    { id: 'm2', name: 'M2 .50 CAL BROWNING', short: '1·.50CAL', kind: 'cannon', dmgType: 'heavy_cal', reticle: 'gun', cooldown: 0.115, ammoMax: 80, reloadTime: 3.2, dmg: 78, vehDmg: 34, splash: 0, spread: 0.015 },
    { id: 'mk19', name: 'MK19 40MM LAUNCHER', short: '2·40MM', kind: 'rocket', dmgType: 'explosive', reticle: 'missile', cooldown: 0.72, ammoMax: 6, reloadTime: 4.5, blastR: 12.0, dmg: 185, vehDmg: 220, speedBonus: 36 }
  ],
  boat: [
    { id: 'm2', name: 'M2 .50 CAL BROWNING', short: '1·.50CAL', kind: 'cannon', dmgType: 'heavy_cal', reticle: 'gun', cooldown: 0.115, ammoMax: 80, reloadTime: 3.2, dmg: 78, vehDmg: 34, splash: 0, spread: 0.015 },
    { id: 'mk19', name: 'MK19 40MM LAUNCHER', short: '2·40MM', kind: 'rocket', dmgType: 'explosive', reticle: 'missile', cooldown: 0.72, ammoMax: 6, reloadTime: 4.5, blastR: 12.0, dmg: 185, vehDmg: 220, speedBonus: 36 }
  ]
};

function getVehicleWeapons(v) {
  if (!v) return null;
  if (v.style === 'tank') return VEHICLE_WEAPONS.tank;
  if (v.type === 'heli') return VEHICLE_WEAPONS.heli;
  if (v.type === 'plane') return VEHICLE_WEAPONS.plane;
  if (v.type === 'boat') return VEHICLE_WEAPONS.boat;
  if (v.style === 'humvee') return VEHICLE_WEAPONS.humvee;
  return null;
}

function hasNativeWeapons(v) {
  return !!getVehicleWeapons(v);
}

/* Exact Driver vs Gunner Crosshair & Weapon Ownership Rule:
   - If the player IS in the gunner seat: player controls mounted weapons & sees crosshair.
   - If the player IS a passenger: no vehicle turret crosshair.
   - If the player IS the driver/pilot:
     * Vehicles with a dedicated Driver Turret (Tank, Attack Heli, Fighter Jet) KEEP driver crosshair even when a gunner occupies the gunner seat!
     * Vehicles with a single shared turret (Humvee, Patrol Gunboat, Speedboat) HIDE the driver crosshair & disable driver firing whenever an ally NPC or teammate player controls the gunner seat! */
function canDriverUseVehicleWeapons(v) {
  if (!v || !hasNativeWeapons(v)) return false;
  if (activeSeat === 'gunner') return true;
  if (activeSeat === 'passenger') return false;
  if (v.hasDriverTurret) return true;
  return !v.gunner;
}

function ensureVehicleWeapons(v) {
  const list = getVehicleWeapons(v);
  if (!list) return null;
  if (v.weaponIndex == null) v.weaponIndex = 0;
  if (!v.weaponAmmo || v.weaponAmmo.length !== list.length) {
    v.weaponAmmo = list.map((w) => w.ammoMax);
  }
  if (!v.weaponReload || v.weaponReload.length !== list.length) {
    v.weaponReload = list.map(() => 0);
  }
  if (!v.weaponCooldowns || v.weaponCooldowns.length !== list.length) {
    v.weaponCooldowns = list.map(() => 0);
  }
  if (v.reticleKick == null) v.reticleKick = 0;
  return list;
}

function switchVehicleWeapon(index) {
  if (!activeVehicle) return;
  const list = ensureVehicleWeapons(activeVehicle);
  if (!list) return;
  const next = ((index % list.length) + list.length) % list.length;
  if (next === activeVehicle.weaponIndex) return;
  activeVehicle.weaponIndex = next;
  G.sound.ui();
  notify('WEAPONS', list[next].name + ' SELECTED', '');
  updateSpeedHUD();
  updateVehicleReticle();
}

function reloadVehicleWeapon(v) {
  const list = ensureVehicleWeapons(v);
  if (!list) return;
  const idx = v.weaponIndex || 0;
  const spec = list[idx];
  if (v.weaponReload[idx] > 0 || v.weaponAmmo[idx] >= spec.ammoMax) return;
  v.weaponReload[idx] = spec.reloadTime;
  G.sound.reload();
  notify('WEAPONS', 'REARMING ' + spec.name + '...', '');
  updateSpeedHUD();
}

function fireSelectedVehicleWeapon(v) {
  const list = ensureVehicleWeapons(v);
  if (!list || v.wrecked || (v === activeVehicle && !canDriverUseVehicleWeapons(v))) return;
  const idx = v.weaponIndex || 0;
  const spec = list[idx];
  if ((v.weaponCooldowns[idx] || 0) > 0 || v.weaponReload[idx] > 0) return;
  if (v.weaponAmmo[idx] <= 0) {
    v.weaponReload[idx] = spec.reloadTime;
    G.sound.empty();
    return;
  }
  v.weaponAmmo[idx] -= 1;
  v.weaponCooldowns[idx] = spec.cooldown;
  v.reticleKick = 0.12;
  if (spec.kind === 'rocket') {
    fireAircraftRocket(v, spec);
  } else {
    fireAircraftCannon(v, spec);
  }
  if (v.weaponAmmo[idx] <= 0) {
    v.weaponReload[idx] = spec.reloadTime;
    notify('WEAPONS', spec.name + ' REARMING...', '');
  }
  updateSpeedHUD();
}

let vehicleReticleTimer = 0;
let vehicleReticleRange = '---M';
let vehicleReticleLocked = false;
const vehicleWorldPipPos = new THREE.Vector3();
let vehicleWorldPipValid = false;

function getVehicleMuzzlePos(v, sideSign = 0, isRocket = false) {
  if (v.style === 'tank') {
    const ty = (v.heading || 0) + (v.turretYaw || 0);
    const tfx = -Math.sin(ty), tfz = -Math.cos(ty);
    return new THREE.Vector3(v.x + tfx * 4.4, (v.y || 0) + 1.82, v.z + tfz * 4.4);
  }
  const fx = -Math.sin(v.heading), fz = -Math.cos(v.heading);
  const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
  const isGround = !v.type || v.type === 'car' || v.type === 'boat';
  const sideOff = isRocket
    ? (isGround ? sideSign * 0.35 : (v.type === 'plane' ? sideSign * 2.8 : sideSign * 1.85))
    : (isGround ? 0 : (v.type === 'plane' ? sideSign * 2.4 : sideSign * 0.55));
  const fwdOff = isRocket ? (isGround ? 1.1 : 2.0) : (isGround ? 0.65 : (v.type === 'plane' ? 2.8 : 2.9));
  const upOff = isRocket ? (isGround ? 2.15 : (v.type === 'plane' ? 0.75 : 0.95)) : (isGround ? (v.type === 'boat' ? 2.05 : 2.15) : (v.type === 'plane' ? 0.85 : 0.55));
  return new THREE.Vector3(
    v.x + fx * fwdOff + rx * sideOff,
    (v.y || 0) + upOff,
    v.z + fz * fwdOff + rz * sideOff
  );
}

function getVehicleAimPoint(v) {
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  /* Start ray slightly ahead of chase camera in 3P so it never clips behind vehicle */
  const start = camera.position.clone();
  raycaster.set(start, dir);
  raycaster.far = 260;
  const hits = raycaster.intersectObjects(getShootTargets(), false);
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    if (h.object.userData.car === v) continue;
    /* In 3P, ignore hits behind the vehicle plane */
    if (player.cameraMode === '3p' && h.distance < 4.5) continue;
    const isEnemy = (h.object.userData.actor && h.object.userData.actor.alive && h.object.userData.actor.type !== 'ally') ||
      (h.object.userData.car && !h.object.userData.car.wrecked);
    return { point: h.point.clone(), dist: h.distance, hit: h, locked: isEnemy };
  }
  return { point: start.addScaledVector(dir, 240), dist: 240, hit: null, locked: false };
}

function updateVehicleReticle() {
  const el = $('vehicle-reticle');
  const wpEl = $('vr-world-pip');
  if (!el) return;
  const show = G.mode === 'playing' && !!activeVehicle && canDriverUseVehicleWeapons(activeVehicle);
  el.classList.toggle('hidden', !show);
  if (!show) {
    if (wpEl) wpEl.classList.add('hidden');
    return;
  }

  const v = activeVehicle;
  const list = ensureVehicleWeapons(v);
  const idx = v.weaponIndex || 0;
  const spec = list[idx];
  const reloading = v.weaponReload[idx] > 0;
  const is3p = player.cameraMode === '3p';

  el.classList.toggle('mode-gun', spec.reticle === 'gun');
  el.classList.toggle('mode-missile', spec.reticle === 'missile');
  el.classList.toggle('vr-locked', vehicleReticleLocked);
  el.classList.toggle('vr-firing', (v.reticleKick || 0) > 0.02);
  el.classList.toggle('is-3p', is3p);

  const tagEl = $('vr-tag');
  const ammoEl = $('vr-ammo');
  const rangeEl = $('vr-range');
  if (tagEl) {
    tagEl.textContent = reloading ? (spec.name + ' · REARMING') : (vehicleReticleLocked ? (spec.name + ' · LOCK') : spec.name);
  }
  if (ammoEl) {
    ammoEl.textContent = reloading ? (Math.ceil(v.weaponReload[idx]) + 'S') : (v.weaponAmmo[idx] + '/' + spec.ammoMax);
  }
  if (rangeEl) {
    rangeEl.textContent = vehicleReticleRange;
  }

  /* Keep single unified center reticle crisp & zero-lag in both 1P and 3P (no lagging floating dot!) */
  if (wpEl) wpEl.classList.add('hidden');
}

function updateVehicleWeapons(dt, v) {
  const list = ensureVehicleWeapons(v);
  if (!list) return;
  v.reticleKick = Math.max(0, (v.reticleKick || 0) - dt);
  for (let i = 0; i < list.length; i++) {
    v.weaponCooldowns[i] = Math.max(0, (v.weaponCooldowns[i] || 0) - dt);
    if (v.weaponReload[i] > 0) {
      v.weaponReload[i] -= dt;
      if (v.weaponReload[i] <= 0) {
        v.weaponReload[i] = 0;
        v.weaponAmmo[i] = list[i].ammoMax;
        if (v === activeVehicle && i === v.weaponIndex) {
          notify('WEAPONS', list[i].name + ' READY', '');
        }
      }
    }
  }
  if ((pointer.firing || gamepadState.vehFire || isControlDown('vehicleFire')) && v === activeVehicle) {
    fireSelectedVehicleWeapon(v);
  }
  vehicleReticleTimer -= dt;
  if (vehicleReticleTimer <= 0 && v === activeVehicle) {
    vehicleReticleTimer = 0.05;
    const aim = getVehicleAimPoint(v);
    vehicleReticleLocked = aim.locked;
    vehicleReticleRange = aim.hit ? (Math.round(aim.dist) + 'M') : '---M';
  }
  if (v === activeVehicle) updateVehicleReticle();
}

function fireAircraftCannon(v, spec) {
  if (!v) return;
  const s = spec || (getVehicleWeapons(v) || VEHICLE_WEAPONS.heli)[0];
  v.cannonSide = -(v.cannonSide || 1);

  const muzzle = getVehicleMuzzlePos(v, v.cannonSide, false);
  const aim = getVehicleAimPoint(v);
  const dir = new THREE.Vector3();
  if (player.cameraMode === '3p') {
    dir.copy(aim.point).sub(muzzle).normalize();
  } else {
    camera.getWorldDirection(dir);
  }
  const sp = s.spread || 0.012;
  dir.x += rand(-sp, sp);
  dir.y += rand(-sp, sp);
  dir.z += rand(-sp, sp);
  dir.normalize();

  const rayOrigin = player.cameraMode === '3p' ? muzzle : camera.position;
  raycaster.set(rayOrigin, dir);
  raycaster.far = 260;
  const hits = raycaster.intersectObjects(getShootTargets(), false);
  let end = rayOrigin.clone().addScaledVector(dir, 260);
  let hit = null;
  for (let i = 0; i < hits.length; i++) {
    if (hits[i].object.userData.car === v) continue;
    hit = hits[i];
    break;
  }
  if (hit) {
    end = hit.point.clone();
    const dmgType = s.dmgType || 'heavy_cal';
    if (s.explosiveImpact) {
      spawnExplosion(end.x, Math.max(0.25, end.y), end.z, 1.95);
      G.sound.crash(0.95);
      const splashR = s.splash || 12.5;
      for (const list of [thugs, cops]) {
        for (const a of list) {
          if (!a.alive) continue;
          const d = dist2(end.x, end.z, a.group.position.x, a.group.position.z);
          if (d < splashR) damageActor(a, (s.dmg || 260) * (1 - d / splashR), a.group.position.clone().setY(1.2), false, 'torso');
        }
      }
      const allV = cars.concat(helis, planes, boats);
      for (const vv of allV) {
        if (vv.wrecked || vv === v) continue;
        const vd = dist2(end.x, end.z, vv.x, vv.z);
        if (vd < splashR) {
          const hitDmg = (s.vehDmg || 380) * (1 - vd / (splashR * 1.15));
          const pen = damageVehicle(vv, hitDmg, new THREE.Vector3(vv.x, (vv.y || 0) + 0.9, vv.z), dmgType);
          if (pen) showHitmarker(vv.hp <= 0);
        }
      }
      suppressNearbyHostiles(end.x, end.z, v.x, v.z, 24);
    } else if (hit.object.userData.actor) {
      damageActor(hit.object.userData.actor, s.dmg || 90, end, false, 'torso');
    } else if (hit.object.userData.car && hit.object.userData.car !== v) {
      const pen = damageVehicle(hit.object.userData.car, s.vehDmg || 40, end, dmgType);
      if (pen && !hit.object.userData.car.wrecked) showHitmarker(hit.object.userData.car.hp <= (s.vehDmg || 40));
      addImpactFlash(end, 0xff9e38, 0.85);
    } else {
      spawnParticles(end.x, end.y, end.z, 0xffc86b, 8, 5.5, 0.35, 10);
      addImpactFlash(end, 0xff9e38, 0.85);
      if ((s.splash || 0) > 0) {
        for (const a of thugs) {
          if (a.alive && dist2(end.x, end.z, a.group.position.x, a.group.position.z) < s.splash) {
            damageActor(a, 55, a.group.position.clone().setY(1.2), false, 'torso');
          }
        }
      }
      suppressNearbyHostiles(end.x, end.z, v.x, v.z, 12);
    }
  }
  addTracer(muzzle, end, 0xffc45c, 0.92);
  addImpactFlash(muzzle, 0xffd27a, 0.65);
  combatFlashLight.position.copy(muzzle);
  combatFlashLight.intensity = 28;
  player.shake = Math.max(player.shake, 0.08);
  /* Coax/chain guns get the rifle-take MG pop; the 120mm main gun gets a proper cannon boom */
  if (s.explosiveImpact) G.sound.tankCannon(); else G.sound.shoot('rifle');
}

function fireAircraftRocket(v, spec) {
  if (!v) return;
  const s = spec || (getVehicleWeapons(v) || VEHICLE_WEAPONS.heli)[1];
  v.rocketSide = -(v.rocketSide || 1);

  const start = getVehicleMuzzlePos(v, v.rocketSide, true);
  const dir = new THREE.Vector3();
  if (player.cameraMode === '3p') {
    const aim = getVehicleAimPoint(v);
    dir.copy(aim.point).sub(start).normalize();
  } else {
    camera.getWorldDirection(dir);
    dir.normalize();
  }

  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.09, 0.95, 6),
    new THREE.MeshStandardMaterial({ color: 0x3b4434, roughness: 0.6, flatShading: true })
  );
  mesh.position.copy(start);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.14, 5, 4), new THREE.MeshBasicMaterial({ color: 0xffa638, toneMapped: false }));
  flame.position.y = -0.52;
  mesh.add(flame);
  scene.add(mesh);

  activeRockets.push({
    mesh,
    owner: v,
    dir: dir.clone(),
    speed: Math.max(54, Math.abs(v.speed || 0) + (s.speedBonus || 48)),
    blastR: s.blastR || 16.5,
    dmg: s.dmg || 220,
    vehDmg: s.vehDmg || 320,
    life: 4.5,
    smokeTimer: 0
  });
  player.shake = Math.max(player.shake, 0.22);
  G.sound.shoot('rifle');
}

function updateAircraftRockets(dt) {
  for (let i = activeRockets.length - 1; i >= 0; i--) {
    const r = activeRockets[i];
    r.life -= dt;
    const step = r.speed * dt;
    raycaster.set(r.mesh.position, r.dir);
    raycaster.far = step + 0.6;
    const hits = raycaster.intersectObjects(getShootTargets(), false);
    let hit = null;
    for (let hIdx = 0; hIdx < hits.length; hIdx++) {
      if (hits[hIdx].object.userData.car === r.owner) continue;
      hit = hits[hIdx];
      break;
    }
    const nextPos = r.mesh.position.clone().addScaledVector(r.dir, step);
    const hitGround = nextPos.y <= 0.15;
    if (hit || hitGround || r.life <= 0) {
      const p = hit ? hit.point : nextPos;
      spawnExplosion(p.x, Math.max(0.25, p.y), p.z, 1.85);
      G.sound.impact();
      const blastR = r.blastR || 16.5;
      for (const list of [thugs, cops]) {
        for (const a of list) {
          if (!a.alive) continue;
          const d = dist2(p.x, p.z, a.group.position.x, a.group.position.z);
          if (d < blastR) damageActor(a, (r.dmg || 220) * (1 - d / blastR), a.group.position.clone().setY(1.2), false, 'torso');
        }
      }
      const allV = cars.concat(helis, planes, boats);
      for (const vv of allV) {
        if (vv.wrecked || vv === r.owner) continue;
        const vd = dist2(p.x, p.z, vv.x, vv.z);
        if (vd < blastR) {
          showHitmarker(vv.hp <= (r.vehDmg || 320) * (1 - vd / blastR));
          damageVehicle(vv, (r.vehDmg || 320) * (1 - vd / blastR), new THREE.Vector3(vv.x, (vv.y || 0) + 0.8, vv.z), 'explosive');
        }
      }
      suppressNearbyHostiles(p.x, p.z, p.x, p.z, 22);
      scene.remove(r.mesh);
      activeRockets.splice(i, 1);
      continue;
    }
    r.mesh.position.copy(nextPos);
    r.smokeTimer -= dt;
    if (r.smokeTimer <= 0) {
      r.smokeTimer = 0.035;
      spawnGunsmoke(nextPos, 0.24, false);
    }
  }
}

function updateDrivenHeli(dt, v) {
  v.cannonCooldown = Math.max(0, (v.cannonCooldown || 0) - dt);
  v.rocketCooldown = Math.max(0, (v.rocketCooldown || 0) - dt);
  v.vx = v.vx || 0;
  v.vz = v.vz || 0;
  v.yawVel = v.yawVel || 0;
  v.mouseYaw = v.mouseYaw || 0;
  v.mousePitch = v.mousePitch || 0;

  const forward = (isControlDown('moveForward') ? 1 : 0) - (isControlDown('moveBackward') ? 1 : 0) + gamepadState.moveY;
  const strafe = (isControlDown('moveRight') ? 1 : 0) - (isControlDown('moveLeft') ? 1 : 0);
  const upInput = (isControlDown('jump') || isControlDown('leanLeft') ? 1 : 0) - (isControlDown('sprint') || isControlDown('crouch') ? 1 : 0) + gamepadState.throttle - gamepadState.brake;

  /* Smooth mouse yaw + gentle return-to-center cyclic pitch */
  v.yawVel = lerp(v.yawVel, v.mouseYaw * 9.5 + gamepadState.steer * 1.15, 1 - Math.exp(-dt * 12));
  v.heading += v.yawVel * dt;
  v.mouseYaw *= Math.exp(-dt * 14);

  const airborne = v.y > 0.85;
  /* Rotor spin smoothly ramps up when collective or moving */
  const rotorSpd = airborne ? (18 + Math.abs(v.speed) * 0.45) : (upInput > 0 ? 14 : 6);
  v.rotorPhase += dt * rotorSpd;
  if (v.model.rotorHub) v.model.rotorHub.rotation.y = v.rotorPhase;
  if (v.model.tailRotor) v.model.tailRotor.rotation.x = v.rotorPhase * 1.6;

  /* Responsive Collective Vertical Lift with smooth Auto-Hover stabilization */
  if (upInput !== 0) {
    v.verticalSpeed += upInput * 16 * dt;
  } else {
    /* Auto-hover smoothly damps vertical drift to 0 */
    v.verticalSpeed *= Math.exp(-dt * 3.8);
  }
  v.verticalSpeed = clamp(v.verticalSpeed, -11, 13);
  v.y += v.verticalSpeed * dt;
  const groundY = groundHeightAt(v.x, v.z) + 0.6;
  if (v.y < groundY) { v.y = groundY; v.verticalSpeed = Math.max(0, v.verticalSpeed); }
  if (v.y > 190) { v.y = 190; v.verticalSpeed = Math.min(0, v.verticalSpeed); }

  /* 3D Momentum Cyclic Flight (W/S forward/reverse + Mouse Pitch assist + A/D circle-strafe!) */
  const fx = -Math.sin(v.heading), fz = -Math.cos(v.heading);
  const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
  const pitchDrive = airborne ? clamp(forward - v.mousePitch * 1.15, -1.1, 1.1) : forward * 0.25;
  const strafeDrive = airborne ? clamp(strafe, -1, 1) : 0;

  const accelF = 24;
  const accelS = 19;
  v.vx += (fx * pitchDrive * accelF + rx * strafeDrive * accelS) * dt;
  v.vz += (fz * pitchDrive * accelF + rz * strafeDrive * accelS) * dt;
  /* Natural aerodynamic air drag */
  const drag = Math.exp(-dt * (airborne ? 1.15 : 4.5));
  v.vx *= drag;
  v.vz *= drag;
  const horizSpd = Math.hypot(v.vx, v.vz);
  const maxSpd = v.maxSpeed || 32;
  if (horizSpd > maxSpd) {
    v.vx = (v.vx / horizSpd) * maxSpd;
    v.vz = (v.vz / horizSpd) * maxSpd;
  }
  v.speed = v.vx * fx + v.vz * fz;

  const nx = v.x + v.vx * dt;
  const nz = v.z + v.vz * dt;
  const lim = KC.WORLD_LIMIT - 8;
  if (Math.abs(nx) < lim) v.x = nx; else v.vx *= -0.35;
  if (Math.abs(nz) < lim) v.z = nz; else v.vz *= -0.35;

  /* Realistic visual nose pitch & lateral bank roll matching flight vector */
  const targetPitch = airborne ? clamp(-pitchDrive * 0.28 + v.mousePitch * 0.55, -0.45, 0.45) : 0;
  const targetRoll = airborne ? clamp(-strafeDrive * 0.36 + v.yawVel * 0.14, -0.52, 0.52) : 0;
  v.pitch = lerp(v.pitch || 0, targetPitch, 1 - Math.exp(-dt * 5.5));
  v.roll = lerp(v.roll || 0, targetRoll, 1 - Math.exp(-dt * 5.5));
  v.mousePitch *= Math.exp(-dt * 2.2);

  v.group.position.set(v.x, v.y, v.z);
  v.group.rotation.order = 'YXZ';
  v.group.rotation.set(v.pitch, v.heading, v.roll);
  player.pos.set(v.x, v.y - 0.6, v.z);
  G.sound.updateEngine(horizSpd + Math.abs(v.verticalSpeed) * 0.8 + (airborne ? 8 : 0), (forward || upInput > 0) ? 1 : 0);

  /* Onboard Gunship Weapons (Selected via [1]/[2] or Scroll, Fired with LMB) */
  updateVehicleWeapons(dt, v);
}

function updateDrivenPlane(dt, v) {
  v.cannonCooldown = Math.max(0, (v.cannonCooldown || 0) - dt);
  v.rocketCooldown = Math.max(0, (v.rocketCooldown || 0) - dt);
  if (v.throttle == null) v.throttle = 0;
  v.mouseRoll = v.mouseRoll || 0;
  v.mousePitch = v.mousePitch || 0;

  /* Persistent Jet Throttle: W ramps up to 100% Afterburner, S brakes down, holds cruise cleanly */
  const thrUp = (isControlDown('throttle') ? 1 : 0) + gamepadState.throttle;
  const thrDown = (isControlDown('brake') ? 1 : 0) + gamepadState.brake;
  if (thrUp > 0.05) v.throttle = clamp(v.throttle + dt * 0.58, 0, 1);
  if (thrDown > 0.05) v.throttle = clamp(v.throttle - dt * 0.72, 0, 1);

  const airborne = v.y > 2.2;
  const maxJetSpd = 64;
  const targetSpd = v.throttle * maxJetSpd;
  v.speed = lerp(v.speed, targetSpd, 1 - Math.exp(-dt * (thrDown > 0.05 ? 2.4 : 1.35)));
  if (!airborne && v.throttle < 0.05) v.speed = Math.max(0, v.speed - 14 * dt);

  /* Intuitive Mouse + Keyboard Bank/Roll & Pitch Flight Stick */
  const kbRoll = (isControlDown('moveLeft') ? 1 : 0) - (isControlDown('moveRight') ? 1 : 0) + gamepadState.steer + (gamepadState.lookX + (isControlDown('lookRight') ? 1 : 0) - (isControlDown('lookLeft') ? 1 : 0)) * 0.9;
  const kbPitch = (isControlDown('jump') || isControlDown('leanLeft') ? 1 : 0) - (isControlDown('sprint') || isControlDown('crouch') ? 1 : 0) + gamepadState.moveY - (gamepadState.lookY + (isControlDown('lookDown') ? 1 : 0) - (isControlDown('lookUp') ? 1 : 0)) * 0.9;

  const rollInput = clamp(kbRoll - v.mouseRoll * 4.2, -1.2, 1.2);
  const pitchInput = clamp(kbPitch + v.mousePitch * 3.8, -1.1, 1.1);
  v.mouseRoll *= Math.exp(-dt * 7.5);
  v.mousePitch *= Math.exp(-dt * 7.5);

  if (airborne) {
    /* Smooth coordinated banking: banking left/right smoothly carves a turn! */
    const targetRoll = clamp(rollInput * 0.88, -1.05, 1.05);
    v.roll = lerp(v.roll || 0, targetRoll, 1 - Math.exp(-dt * 5.2));
    /* Heading turns proportionally to bank angle + gentle rudder input */
    const turnRate = (v.roll * 1.15 + kbRoll * 0.35) * clamp(v.speed / 22, 0.35, 1.25);
    v.heading += turnRate * dt;

    /* Smooth aerodynamic pitch climb/dive (gentle nose drop only if stalling < 14 m/s) */
    const stallDrop = v.speed < 14 ? -(14 - v.speed) * 0.025 : 0;
    const desiredPitch = clamp((v.pitch || 0) + pitchInput * dt * 1.35 + stallDrop * dt, -0.78, 0.78);
    /* Subtle auto-leveling when pilot lets go of pitch stick */
    v.pitch = Math.abs(pitchInput) < 0.05 ? lerp(desiredPitch, 0, 1 - Math.exp(-dt * 0.65)) : desiredPitch;
  } else {
    /* On Runway: nosewheel steering + smooth liftoff once airspeed > 18 m/s! */
    v.roll = lerp(v.roll || 0, 0, 1 - Math.exp(-dt * 8));
    v.heading += kbRoll * dt * 1.15 * clamp(v.speed / 12, 0.2, 1);
    if (v.speed >= 18 && (pitchInput > 0.05 || v.throttle > 0.75)) {
      v.pitch = lerp(v.pitch || 0, Math.max(0.18, pitchInput * 0.36), 1 - Math.exp(-dt * 3.5));
    } else {
      v.pitch = lerp(v.pitch || 0, 0, 1 - Math.exp(-dt * 6));
    }
  }

  /* 3D Flight Vector */
  const fx = -Math.sin(v.heading) * Math.cos(v.pitch);
  const fy = Math.sin(v.pitch);
  const fz = -Math.cos(v.heading) * Math.cos(v.pitch);
  v.x += fx * v.speed * dt;
  v.y += fy * v.speed * dt;
  v.z += fz * v.speed * dt;
  const groundY = groundHeightAt(v.x, v.z) + 1.5;
  v.y = clamp(v.y, groundY, 220);

  /* Soft Airspace Turnback at Map Perimeter (never slam-stalls out of the sky!) */
  const airLim = KC.WORLD_LIMIT - 12;
  if (Math.abs(v.x) > airLim || Math.abs(v.z) > airLim) {
    const toCenter = Math.atan2(v.x, v.z);
    let diff = toCenter - v.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    v.heading += clamp(diff, -1.6 * dt, 1.6 * dt);
    v.x = clamp(v.x, -airLim - 8, airLim + 8);
    v.z = clamp(v.z, -airLim - 8, airLim + 8);
  }

  v.group.position.set(v.x, v.y, v.z);
  v.group.rotation.order = 'YXZ';
  v.group.rotation.set(v.pitch, v.heading, v.roll);
  if (v.model.prop) v.model.prop.rotation.z += (5 + v.speed * 1.4) * dt * 6;
  player.pos.set(v.x, v.y - 0.6, v.z);
  G.sound.updateEngine(v.speed * 0.9, v.throttle);

  /* Smooth touchdown vs hard dive impact */
  if (v.y <= groundY + 0.05 && v.pitch < -0.32 && v.speed > 26) {
    v.speed *= 0.45;
    v.pitch = 0;
    player.shake = Math.max(player.shake, 0.75);
    G.sound.crash(0.75);
  }

  /* Onboard Fighter Weapons (Selected via [1]/[2] or Scroll, Fired with LMB) */
  updateVehicleWeapons(dt, v);
}
function updateDrivenBoat(dt, v) {
  const throttle = Math.max(isControlDown('throttle') ? 1 : 0, gamepadState.throttle);
  const brake = Math.max(isControlDown('brake') ? 1 : 0, gamepadState.brake);
  const boost = (isControlDown('sprint') || gamepadState.sprint) && throttle > 0.1 ? 1.24 : 1.0;
  const steer = (isControlDown('moveLeft') ? 1 : 0) - (isControlDown('moveRight') ? 1 : 0) + gamepadState.steer;
  const accel = v.boatKind === 'speedboat' ? 14.5 : 9.2;
  if (throttle) v.speed += accel * boost * dt;
  if (brake) v.speed -= 11.5 * dt;
  if (!throttle && !brake) v.speed *= Math.exp(-dt * 1.45);
  v.speed = clamp(v.speed, -6, v.maxSpeed * boost);
  if (Math.abs(v.speed) > 0.35) {
    const turnRate = v.boatKind === 'speedboat' ? 1.65 : 1.22;
    v.heading += steer * dt * turnRate * Math.sign(v.speed);
  }
  const fx = -Math.sin(v.heading), fz = -Math.cos(v.heading);
  const nx = v.x + fx * v.speed * dt;
  const nz = v.z + fz * v.speed * dt;

  /* Keep watercraft inside the Missouri River channel (prevent driving up onto dry concrete!) */
  const inRiver = G.gameMode === 'bf'
    ? (nx <= -145 && nx >= -390 && Math.abs(nz) < 350)
    : (nz <= -198 && nz >= -435 && Math.abs(nx) < 310);
  if (inRiver) {
    v.x = nx;
    v.z = nz;
  } else {
    /* Gently slide along riverbank instead of getting stuck */
    if (G.gameMode === 'bf') {
      v.x = clamp(nx, -390, -145);
      v.z = clamp(nz, -350, 350);
    } else {
      v.x = clamp(nx, -310, 310);
      v.z = clamp(nz, -435, -198);
    }
    v.speed *= 0.65;
  }

  /* Dynamic wave buoyancy, bow planing lift at high speed, and crisp turn banking */
  const waterLevel = G.gameMode === 'bf' ? -0.16 : -0.22;
  const waveBob = Math.sin(gameTime * 2.1 + v.x * 0.12 + v.z * 0.08) * 0.11;
  const spdRatio = clamp(Math.abs(v.speed) / Math.max(1, v.maxSpeed), 0, 1.2);
  v.y = lerp(v.y, waterLevel + waveBob + spdRatio * 0.14, 1 - Math.exp(-dt * 5));
  v.pitch = lerp(v.pitch || 0, clamp(v.speed / Math.max(1, v.maxSpeed), -0.3, 1) * 0.11 + Math.cos(gameTime * 1.8 + v.x * 0.1) * 0.025, 1 - Math.exp(-dt * 4.5));
  v.roll = lerp(v.roll || 0, steer * 0.18 * spdRatio, 1 - Math.exp(-dt * 4.5));
  v.group.position.set(v.x, v.y, v.z);
  v.group.rotation.order = 'YXZ';
  v.group.rotation.set(v.pitch, v.heading, v.roll);
  player.pos.set(v.x, v.y + 1.2, v.z);
  G.sound.updateEngine(Math.abs(v.speed) * 1.1, throttle);

  /* Animated white foam wake & bow spray particles */
  v.wakeTimer = (v.wakeTimer || 0) - dt;
  if (Math.abs(v.speed) > 2.2 && v.wakeTimer <= 0) {
    v.wakeTimer = 0.055;
    const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    const sternX = v.x - fx * 3.1, sternZ = v.z - fz * 3.1;
    spawnParticles(sternX + rx * 0.65, waterLevel + 0.12, sternZ + rz * 0.65, 0xdff4ff, 2, 1.8 + spdRatio * 2.4, 0.45, 4.5);
    spawnParticles(sternX - rx * 0.65, waterLevel + 0.12, sternZ - rz * 0.65, 0xdff4ff, 2, 1.8 + spdRatio * 2.4, 0.45, 4.5);
  }
  if (v.model && v.model.turret && !v.gunner) {
    v.model.turret.rotation.y = player.carLookYaw;
  }
  updateVehicleWeapons(dt, v);
}
function updateDrivenCar(dt) {
  if (!activeVehicle) return;
  const v = activeVehicle;
  /* When riding as Gunner or Passenger in a teammate's vehicle, only run turret/weapons! */
  if (activeSeat !== 'driver') {
    if (activeSeat === 'gunner' && v.model) {
      if ((v.style === 'humvee' || v.type === 'boat') && v.model.turret) {
        v.model.turret.rotation.y = player.carLookYaw;
      } else if (v.style === 'tank' && v.model.roofGun) {
        v.model.roofGun.rotation.y = wrapAngleRad(player.carLookYaw - (v.turretYaw || 0));
      } else if (v.type === 'heli' && v.model.chinTurret) {
        v.model.chinTurret.rotation.y = player.carLookYaw;
        if (v.model.chinBarrel) v.model.chinBarrel.rotation.x = clamp(player.carLookPitch, -0.75, 0.35);
      }
    }
    if (hasNativeWeapons(v)) updateVehicleWeapons(dt, v);
    return;
  }
  if (v.type === 'heli') { updateDrivenHeli(dt, v); return; }
  if (v.type === 'plane') { updateDrivenPlane(dt, v); return; }
  if (v.type === 'boat') { updateDrivenBoat(dt, v); return; }
  const car = activeVehicle;
  const isTank = car.style === 'tank';
  const throttle = Math.max(isControlDown('throttle') ? 1 : 0, gamepadState.throttle);
  const brake = Math.max(isControlDown('brake') ? 1 : 0, gamepadState.brake);
  const kbSteer = (isControlDown('moveLeft') ? 1 : 0) - (isControlDown('moveRight') ? 1 : 0);
  const steer = clamp(kbSteer + gamepadState.steer, -1, 1);
  const handbrake = (isControlDown('jump') || gamepadState.jump) ? 1 : 0;
  const boosting = !isTank && (isControlDown('sprint') || gamepadState.sprint) && throttle > 0.1;

  const accel = isTank ? 8.5 : (boosting ? 20.5 : 14.0);
  const topSpeed = car.maxSpeed * (boosting ? 1.26 : 1.0);
  if (throttle > 0.05) car.speed += accel * throttle * dt;
  if (brake > 0.05) {
    if (car.speed > 0.5) car.speed -= 24 * brake * dt;
    else car.speed -= (isTank ? 6.5 : 8.5) * brake * dt;
  }
  if (throttle <= 0.05 && brake <= 0.05) car.speed *= 1 - 2.4 * dt;
  if (handbrake) car.speed *= 1 - 3.8 * dt;
  car.speed = clamp(car.speed, isTank ? -7 : -10, topSpeed);
  if (Math.abs(car.speed) < 0.05) car.speed = 0;

  if (boosting && car.speed > 8 && Math.random() < dt * 20) {
    const bx = car.x + Math.sin(car.heading) * 2.15;
    const bz = car.z + Math.cos(car.heading) * 2.15;
    spawnParticles(bx, 0.42, bz, 0xff8a1f, 2, 3.2, 0.18, 2);
  }

  if (isTank && Math.abs(steer) > 0.02) {
    /* Main Battle Tank neutral-steer: rotates cleanly in place or while rolling! */
    const dirSign = car.speed < -0.4 ? -1 : 1;
    car.heading += steer * dt * 1.05 * dirSign;
  } else if (Math.abs(steer) > 0.02 && Math.abs(car.speed) > 0.4) {
    const grip = handbrake ? 1.65 : 1.05;
    car.heading += steer * dt * 1.6 * grip * clamp(Math.abs(car.speed) / 9, 0.25, 1) * Math.sign(car.speed);
  }

  /* Rotating 3D Tank Turret + Elevating 120mm Barrel (and solo Humvee roof gun) */
  if (isTank && car.model && car.model.turret) {
    let diff = player.carLookYaw - (car.turretYaw || 0);
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    car.turretYaw = (car.turretYaw || 0) + clamp(diff, -2.4 * dt, 2.4 * dt);
    car.model.turret.rotation.y = car.turretYaw;
    if (car.model.barrel) car.model.barrel.rotation.x = clamp(player.carLookPitch, -0.18, 0.42);
  } else if (car.style === 'humvee' && car.model && car.model.turret && !car.gunner) {
    car.model.turret.rotation.y = player.carLookYaw;
  }

  /* Destructible street furniture checks */
  checkDestructiblePropHit(car);

  const fx = -Math.sin(car.heading), fz = -Math.cos(car.heading);
  const desiredX = car.x + fx * car.speed * dt;
  const desiredZ = car.z + fz * car.speed * dt;

  /* Two-circle capsule approximation for car OBB vs world & other cars */
  const frontX = desiredX + fx * 0.95, frontZ = desiredZ + fz * 0.95;
  const rearX = desiredX - fx * 0.95, rearZ = desiredZ - fz * 0.95;

  /* Check car-vs-car physical collision */
  let hitOtherCar = null;
  for (let i = 0; i < cars.length; i++) {
    const other = cars[i];
    if (other === car) continue;
    const hitF = resolveCircleAgainstCar(frontX, frontZ, 1.05, other, car.y || 0);
    const hitR = hitF || resolveCircleAgainstCar(rearX, rearZ, 1.05, other, car.y || 0);
    if (hitR) {
      hitOtherCar = { car: other, res: hitR };
      break;
    }
  }

  if (hitOtherCar) {
    const other = hitOtherCar.car;
    const impactSpeed = Math.abs(car.speed);
    /* Push the other car and deflect our car */
    other.x -= hitOtherCar.res.nx * clamp(impactSpeed * 0.06, 0.15, 0.9);
    other.z -= hitOtherCar.res.nz * clamp(impactSpeed * 0.06, 0.15, 0.9);
    const resolvedOther = resolveCircleWorld(other.x, other.z, 1.15, false, other, groundHeightAt(other.x, other.z));
    other.x = resolvedOther.x;
    other.z = resolvedOther.z;
    placeGroundCar(other);

    car.x += hitOtherCar.res.nx * 0.18;
    car.z += hitOtherCar.res.nz * 0.18;
    if (impactSpeed > 5) {
      player.shake = Math.max(player.shake, clamp(impactSpeed / 22, 0.25, 0.75));
      G.sound.crash(impactSpeed / 18);
      triggerGamepadRumble(0.7, 180);
      spawnParticles((car.x + other.x) * 0.5, 0.9, (car.z + other.z) * 0.5, 0xffcf7a, 10, 4.5, 0.35, 9);
    }
    car.speed *= -0.25;
  } else {
    /* World building/tree collision with smooth wall sliding */
    const resCenter = resolveCircleWorld(desiredX, desiredZ, 1.22, false, car, groundHeightAt(car.x, car.z));
    const resFront = resolveCircleWorld(frontX, frontZ, 1.02, false, car, groundHeightAt(car.x, car.z));
    if (!resCenter.didHit && !resFront.didHit) {
      car.x = desiredX;
      car.z = desiredZ;
    } else {
      const nx = resFront.didHit ? resFront.hitNormalX : resCenter.hitNormalX;
      const nz = resFront.didHit ? resFront.hitNormalZ : resCenter.hitNormalZ;
      /* Slide along wall tangent */
      const dot = fx * nx + fz * nz;
      car.x = resCenter.x;
      car.z = resCenter.z;
      if (Math.abs(car.speed) > 7 && Math.abs(dot) > 0.45) {
        player.shake = Math.max(player.shake, 0.55);
        G.sound.crash(Math.abs(car.speed) / 20);
        triggerGamepadRumble(0.65, 160);
        spawnParticles(car.x + fx * 1.4, 0.9, car.z + fz * 1.4, 0xffcf7a, 9, 4, 0.3, 9);
      }
      if (Math.abs(dot) > 0.72) {
        car.speed *= -0.2;
      } else {
        car.speed *= 0.78;
        car.heading += (fx * nz - fz * nx) * 0.12;
      }
    }
  }

  const lim = KC.WORLD_LIMIT - 3;
  car.x = clamp(car.x, -lim, lim);
  car.z = clamp(car.z, -lim, lim);
  placeGroundCar(car);
  car.group.rotation.y = car.heading;
  /* Ensure car mesh is visible in 3P driving and hidden in 1P cockpit view */
  car.group.visible = player.cameraMode === '3p';

  for (let wi = 0; wi < car.model.wheels.length; wi++) {
    const w = car.model.wheels[wi];
    w.rotation.x += car.speed * dt * 2.5;
    if (wi < 2 && !isTank) w.rotation.y = steer * 0.35;
  }

  player.pos.set(car.x, car.y - 0.03, car.z);
  G.sound.updateEngine(car.speed, throttle, boosting, !!handbrake, steer);
  if (hasNativeWeapons(car)) updateVehicleWeapons(dt, car);

  if (Math.abs(car.speed) > 4.2) {
    for (const p of peds) {
      if (p.alive && dist2(car.x, car.z, p.group.position.x, p.group.position.z) < 1.95) killActor(p, 'car');
    }
    for (const c of cops) {
      if (c.alive && dist2(car.x, car.z, c.group.position.x, c.group.position.z) < 1.95) killActor(c, 'car');
    }
    for (const t of thugs) {
      if (t.alive && dist2(car.x, car.z, t.group.position.x, t.group.position.z) < 1.95) killActor(t, 'car');
    }
  }
  if (isControlDown('horn') || gamepadState.horn) {
    if (!state.hornTimer || state.hornTimer <= 0) {
      G.sound.horn();
      state.hornTimer = 0.8;
    }
  }
  state.hornTimer = Math.max(0, (state.hornTimer || 0) - dt);
}

/* ============================================================
   Contracts & Wanted Level
   ============================================================ */
const CONTRACT_LOCATIONS = [
  'Kauffman Center', 'Union Station', 'Liberty Memorial', 'River Market',
  '18th & Vine', 'Westport', 'Crown Center', 'T-Mobile Center', 'Power & Light',
  'Bartle Hall', 'Berkley Riverfront', 'West Bottoms', 'Country Club Plaza',
  'East Crossroads', 'Columbus Park'
];

function removeContractMarker() {
  if (contractMarker) {
    scene.remove(contractMarker);
    contractMarker = null;
  }
  state.contract.marker = null;
}

function createContractMarker(name) {
  removeContractMarker();
  const lm = city.landmarks[name];
  if (!lm) return;
  const m = lm.marker;
  const group = new THREE.Group();
  group.position.set(m.x, 0.22, m.z);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffb13b, transparent: true, opacity: 0.11, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.6, 25, 12, 1, true), beamMat);
  beam.position.y = 12.5;
  group.add(beam);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffb13b, transparent: true, opacity: 0.7, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.55, 2.15, 28), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  group.add(ring);
  const diamond = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.55, 0),
    new THREE.MeshBasicMaterial({ color: 0xffc45c, toneMapped: false })
  );
  diamond.position.y = 2.9;
  group.add(diamond);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: city.glowTex, color: 0xffb13b, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  }));
  glow.position.y = 2.9;
  glow.scale.set(6, 6, 1);
  group.add(glow);
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(15, 15),
    new THREE.MeshBasicMaterial({
      map: city.poolTex, color: 0xffb13b, transparent: true, opacity: 0.28,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
    })
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.025;
  group.add(pool);
  group.userData.parts = { beam, beamMat, ring, ringMat, diamond, glow };
  scene.add(group);
  contractMarker = group;
  state.contract.marker = { x: m.x, z: m.z };
}

function startTravel(name) {
  removeContractMarker();
  state.contract.stage = 'travel';
  state.contract.location = name;
  state.contract.remaining = 0;
  state.contract.total = 0;
  createContractMarker(name);
  updateObjective();
}

function startFight() {
  if (state.contract.stage !== 'travel' || !state.contract.marker) return;
  const marker = state.contract.marker;
  state.contract.stage = 'fight';
  state.contract.total = Math.min(3 + Math.floor((state.contract.number - 1) / 2), 6);
  state.contract.remaining = state.contract.total;
  removeContractMarker();
  spawnThugs(state.contract.total, marker.x, marker.z);
  showBanner('CONTRACT ACTIVE', 'ELIMINATE THE VIPERS');
  notify('CONTRACT', 'VIPERS SPOTTED // ' + state.contract.location.toUpperCase(), 'danger');
  G.sound.wanted();
  updateObjective();
}

function completeContract() {
  if (state.contract.stage !== 'fight') return;
  state.contract.stage = 'cooldown';
  state.contract.cooldown = 7;
  state.cash += state.contract.reward;
  state.contracts++;
  state.health = Math.min(100, state.health + 25);
  state.armor = Math.min(100, state.armor + 25);
  showBanner('CONTRACT COMPLETE', '+$' + state.contract.reward.toLocaleString('en-US'));
  notify('PAYOUT', 'CONTRACT COMPLETE  +$' + state.contract.reward.toLocaleString('en-US'), 'money');
  G.sound.missionComplete();
  G.sound.money();
  spawnParticles(player.pos.x, 1.4, player.pos.z, 0x6ee7a8, 24, 4, 1.2, 3);
  updateObjective();
  updateHUD();
}

function nextContract() {
  const choices = CONTRACT_LOCATIONS.filter((n) => n !== state.contract.location && city.landmarks[n]);
  const next = choices.length ? KC.pick(choices) : 'Kauffman Center';
  state.contract.number++;
  state.contract.reward = 1200 + (state.contract.number - 1) * 600;
  startTravel(next);
  showBanner('NEW CONTRACT', next.toUpperCase());
  notify('CONTRACT', 'MEET THE CONTACT // ' + next.toUpperCase());
}

function buildCtfFlagMesh(colorHex) {
  const g = new THREE.Group();
  const matPole = new THREE.MeshStandardMaterial({ color: 0xd0d6de, roughness: 0.45, metalness: 0.6, flatShading: true });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.8, 6), matPole);
  pole.position.y = 1.9;
  const cloth = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.9, 0.08),
    new THREE.MeshBasicMaterial({ color: colorHex, toneMapped: false })
  );
  cloth.position.set(0.76, 3.25, 0);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(2.0, 2.35, 20),
    new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.68, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  g.add(pole, cloth, ring);
  g.userData.ring = ring;
  return g;
}

function buildDefenseCoreMesh() {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x263242, roughness: 0.55, metalness: 0.55, flatShading: true });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0x57e6c2, toneMapped: false });
  const base = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.2, 3.0), baseMat);
  base.position.y = 0.6;
  const tower = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), glowMat);
  tower.position.y = 2.65;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(3.2, 3.6, 24),
    new THREE.MeshBasicMaterial({ color: 0x57e6c2, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  g.add(base, tower, ring);
  g.userData.coreCrystal = tower;
  return g;
}

function buildEwJammerMesh() {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2a181a, roughness: 0.5, metalness: 0.5, flatShading: true });
  const redMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b, toneMapped: false });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.45, 3.6, 6), bodyMat);
  post.position.y = 1.8;
  const dish = new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.7, 8), redMat);
  dish.position.y = 3.9;
  const hitbox = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 4.4, 1.8),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitbox.position.y = 2.2;
  hitbox.userData.ewJammer = true;
  g.add(post, dish, hitbox);
  g.userData.hitMesh = hitbox;
  g.userData.dish = dish;
  return g;
}

function removeAndDisposeMesh(mesh) {
  if (!mesh) return;
  if (mesh.parent) mesh.parent.remove(mesh);
  if (typeof disposeObject3D === 'function') disposeObject3D(mesh);
}

function clearEwBlackout(destroyed = false) {
  const ew = mpMatch.ew;
  const wasActive = ew.active;
  ew.active = false;
  ew.jammerPos = null;
  ew.jammerHp = 0;
  ew.jammerHitMesh = null;
  removeAndDisposeMesh(ew.jammerMesh);
  ew.jammerMesh = null;
  const banner = $('ew-jam-banner');
  if (banner) banner.classList.add('hidden');
  const mmWrap = document.querySelector('.minimap-wrap');
  if (mmWrap) mmWrap.classList.remove('ew-jammed');
  if (wasActive && destroyed) {
    state.cash += 150;
    notify('EW COUNTERMEASURE', 'BLACKOUT JAMMER DESTROYED +$150 — GPS RESTORED', 'money');
    G.sound.missionComplete();
  } else if (wasActive) {
    notify('COMMS', 'GPS & IFF SIGNALS RESTORED', 'money');
  }
}

function triggerEwBlackout(reason = 'BLACKOUT EW PULSE DETECTED') {
  const ew = mpMatch.ew;
  if (ew.active || G.gameMode !== 'bf') return false;
  let jx = 0, jz = 0;
  if (city && city.ewRelayPos) {
    jx = city.ewRelayPos.x + 2.5;
    jz = city.ewRelayPos.z;
  } else if (bfZones.length) {
    jx = bfZones[0].x + 6;
    jz = bfZones[0].z;
  }
  const safe = typeof findClearSpotNear === 'function' ? findClearSpotNear(jx, jz, 1, 14) : { x: jx, z: jz };
  ew.active = true;
  ew.duration = 28;
  ew.jammerHp = ew.jammerMaxHp;
  ew.jammerPos = { x: safe.x, z: safe.z };
  if (typeof THREE !== 'undefined' && typeof scene !== 'undefined' && scene && scene.add) {
    const mesh = buildEwJammerMesh();
    const gy = typeof groundHeightAt === 'function' ? groundHeightAt(safe.x, safe.z) : 0;
    mesh.position.set(safe.x, gy, safe.z);
    scene.add(mesh);
    ew.jammerMesh = mesh;
    ew.jammerHitMesh = mesh.userData.hitMesh;
  }
  const banner = $('ew-jam-banner');
  if (banner) banner.classList.remove('hidden');
  const mmWrap = document.querySelector('.minimap-wrap');
  if (mmWrap) mmWrap.classList.add('ew-jammed');
  notify('CYBER WARFARE', reason + ' — DESTROY RED JAMMER BEACON!', 'danger');
  if (G.sound && G.sound.ui) G.sound.ui();
  return true;
}

function damageEwJammer(amount) {
  const ew = mpMatch.ew;
  if (!ew.active) return false;
  ew.jammerHp = Math.max(0, ew.jammerHp - amount);
  if (ew.jammerHp <= 0) {
    if (ew.jammerPos && typeof spawnExplosion === 'function') {
      spawnExplosion(ew.jammerPos.x, 1.5, ew.jammerPos.z, 1.2);
      G.sound.crash(0.75);
    }
    clearEwBlackout(true);
    return true;
  }
  return false;
}

function clearMultiplayerModeObjects() {
  clearEwBlackout(false);
  for (const side of ['playerFlag', 'enemyFlag']) {
    const f = mpMatch.ctf[side];
    removeAndDisposeMesh(f.mesh);
    f.mesh = null;
    f.carrier = null;
    f.state = 'at_base';
  }
  for (const a of allies) a.carryingFlag = null;
  for (const t of thugs) t.carryingFlag = null;
  player.carryingFlag = null;
  removeAndDisposeMesh(mpMatch.defense.coreMesh);
  removeAndDisposeMesh(mpMatch.defense.resupplyMesh);
  mpMatch.defense.coreMesh = null;
  mpMatch.defense.resupplyMesh = null;
  mpMatch.tdm.hvt = null;
}

function setConquestZoneRingVisibility(visible) {
  for (const z of bfZones) {
    const show = visible || z.owner === 'player' || z.owner === 'enemy';
    if (z.mesh) z.mesh.visible = show;
    if (z.ring) z.ring.visible = show;
    if (z.flag && z.flag.parent) z.flag.visible = visible;
  }
}

function dropFlagAt(flag, x, z) {
  if (!flag || flag.state !== 'carried') return;
  if (flag.carrier && typeof flag.carrier === 'object') flag.carrier.carryingFlag = null;
  if (flag.carrier === 'player') player.carryingFlag = null;
  flag.carrier = null;
  flag.state = 'dropped';
  flag.dropTimer = 18;
  flag.x = clamp(x, -KC.WORLD_LIMIT + 6, KC.WORLD_LIMIT - 6);
  flag.z = clamp(z, -KC.WORLD_LIMIT + 6, KC.WORLD_LIMIT - 6);
  if (flag.mesh) {
    const gy = typeof groundHeightAt === 'function' ? groundHeightAt(flag.x, flag.z) : 0;
    flag.mesh.position.set(flag.x, gy, flag.z);
    flag.mesh.scale.setScalar(1);
    if (flag.mesh.userData.ring) flag.mesh.userData.ring.visible = true;
  }
  notify('CTF', (flag.side === 'player' ? 'BLUEFOR' : 'OPFOR') + ' FLAG DROPPED!', flag.side === 'player' ? 'danger' : 'money');
}

function returnFlagHome(flag) {
  if (!flag) return;
  if (flag.carrier && typeof flag.carrier === 'object') flag.carrier.carryingFlag = null;
  if (flag.carrier === 'player') player.carryingFlag = null;
  flag.carrier = null;
  flag.state = 'at_base';
  flag.x = flag.homeX;
  flag.z = flag.homeZ;
  if (flag.mesh) {
    const gy = typeof groundHeightAt === 'function' ? groundHeightAt(flag.homeX, flag.homeZ) : 0;
    flag.mesh.position.set(flag.homeX, gy, flag.homeZ);
    flag.mesh.scale.setScalar(1);
    if (flag.mesh.userData.ring) flag.mesh.userData.ring.visible = true;
  }
}

function initMultiplayerModeState() {
  clearMultiplayerModeObjects();
  const mode = KC.getMpMode ? KC.getMpMode(G.mpMode).id : 'conquest';
  mpMatch.mode = mode;
  mpMatch.ended = false;
  mpMatch.winner = null;
  mpMatch.scores = { player: 0, enemy: 0 };
  mpMatch.ew.timer = 38;
  const respBtn = $('respawn-btn');
  if (respBtn) respBtn.innerHTML = 'WAKE UP <span>→</span>';

  const map = currentBfMap();
  setConquestZoneRingVisibility(mode === 'conquest');

  if (mode === 'tdm') {
    mpMatch.targetScore = (map.id === 'quarry' || map.id === 'north_sea') ? 25
      : (map.id === 'crossroads' || map.id === 'kharkiv') ? 35 : 50;
    mpMatch.tdm.hvt = null;
    mpMatch.tdm.hvtTimer = 24;
  } else if (mode === 'ctf') {
    mpMatch.targetScore = 3;
    const pBase = bfBasePoint('ally');
    const eBase = bfBasePoint('enemy');
    const setupFlag = (f, baseX, baseZ, side) => {
      f.side = side;
      f.homeX = baseX;
      f.homeZ = baseZ;
      f.x = baseX;
      f.z = baseZ;
      f.state = 'at_base';
      f.carrier = null;
      f.dropTimer = 0;
      const col = (side === 'player') ? (PLAYER_TEAM === 'blue' ? 0x4a90d9 : 0xd94a4a) : (PLAYER_TEAM === 'blue' ? 0xd94a4a : 0x4a90d9);
      const mesh = buildCtfFlagMesh(col);
      mesh.position.set(baseX, groundHeightAt(baseX, baseZ), baseZ);
      scene.add(mesh);
      f.mesh = mesh;
    };
    setupFlag(mpMatch.ctf.playerFlag, pBase.x + 5, pBase.z, 'player');
    setupFlag(mpMatch.ctf.enemyFlag, eBase.x - 5, eBase.z, 'enemy');
  } else if (mode === 'base_defense') {
    const d = mpMatch.defense;
    d.wave = 1;
    d.maxWaves = 5;
    d.phase = 'prep';
    d.prepTimer = 6;
    d.waveTotal = 0;
    d.waveSpawned = 0;
    d.waveRemaining = 0;
    d.coreHp = 1000;
    d.coreMaxHp = 1000;
    d.doctrine = 'dprk';
    d.artilleryTimer = 14;
    mpMatch.targetScore = 5;
    const base = bfBasePoint('ally');
    d.corePos = { x: base.x, z: base.z };
    const coreMesh = buildDefenseCoreMesh();
    coreMesh.position.set(base.x, groundHeightAt(base.x, base.z), base.z);
    scene.add(coreMesh);
    d.coreMesh = coreMesh;
    const supply = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.9, 1.0),
      new THREE.MeshStandardMaterial({ color: 0x57e6c2, emissive: 0x267565, emissiveIntensity: 0.7, flatShading: true })
    );
    supply.position.set(base.x + 4.5, groundHeightAt(base.x + 4.5, base.z) + 0.45, base.z);
    scene.add(supply);
    d.resupplyMesh = supply;
  } else {
    mpMatch.targetScore = map.tickets;
    if (bfZones.length) bfZones[0].isEwSector = true;
  }
}

function endMultiplayerMatch(winner, subtitle) {
  if (mpMatch.ended) return;
  mpMatch.ended = true;
  mpMatch.winner = winner;
  clearEwBlackout(false);
  const won = winner === 'player';
  showBanner(won ? 'VICTORY' : 'DEFEAT', subtitle || currentBfMap().name);
  notify('MATCH OVER', (won ? 'COALITION VICTORY — ' : 'OPFOR VICTORY — ') + subtitle, won ? 'money' : 'danger');
  if (won) G.sound.missionComplete();
  die();
  const dtEl = document.querySelector('.death-title');
  if (dtEl) dtEl.textContent = won ? 'VICTORY' : 'DEFEAT';
  const respBtn = $('respawn-btn');
  if (respBtn) respBtn.innerHTML = 'PLAY AGAIN <span>→</span>';
}

function damageDefenseCore(dmg, attackerPos = null) {
  const d = mpMatch.defense;
  if (mpMatch.ended || mpMatch.mode !== 'base_defense') return;
  d.coreHp = Math.max(0, d.coreHp - dmg);
  if (attackerPos && d.corePos) {
    addTracer(new THREE.Vector3(attackerPos.x, 1.4, attackerPos.z), new THREE.Vector3(d.corePos.x, 1.8, d.corePos.z), 0xff5b5b, 0.55);
    spawnParticles(d.corePos.x, 2.0, d.corePos.z, 0x57e6c2, 4, 2.5, 0.3, 8);
  }
  if (d.coreHp <= 0) {
    endMultiplayerMatch('enemy', 'COMMAND CORE DESTROYED');
  }
}

function updateElectronicWarfare(dt) {
  const ew = mpMatch.ew;
  if (ew.active) {
    ew.duration -= dt;
    if (ew.jammerMesh && ew.jammerMesh.userData.dish) {
      ew.jammerMesh.userData.dish.rotation.y += dt * 3.5;
    }
    if (ew.duration <= 0) clearEwBlackout(false);
    return;
  }
  if (G.mode !== 'playing') return;
  ew.timer -= dt;
  if (ew.timer <= 0) {
    if (mpMatch.mode === 'conquest') {
      const ewZone = bfZones.find((z) => z.isEwSector) || bfZones[0];
      if (ewZone && ewZone.owner === 'enemy') {
        triggerEwBlackout('BLACKOUT RELAY CAPTURED BY OPFOR');
        ew.timer = 48;
      } else {
        ew.timer = 20;
      }
    } else if (mpMatch.mode === 'tdm' || mpMatch.mode === 'ctf') {
      triggerEwBlackout('AXIS BLACKOUT EW JAMMER ACTIVE');
      ew.timer = 55;
    }
  }
}

function updateBattlefieldHUD() {
  const bar = $('bf-hud-bar');
  if (bar) bar.classList.toggle('hidden', G.gameMode !== 'bf' || G.mode === 'menu');
  const modeBadge = $('bf-mode-badge');
  const mode = mpMatch.mode || G.mpMode || 'conquest';
  if (modeBadge) {
    const modeInfo = KC.getMpMode ? KC.getMpMode(mode) : { shortName: 'CONQUEST' };
    modeBadge.textContent = modeInfo.shortName || 'CONQUEST';
  }
  if (G.gameMode !== 'bf') return;

  const bLbl = $('bf-blue-label'), rLbl = $('bf-red-label');
  const bNum = $('bf-blue-tickets'), rNum = $('bf-red-tickets');
  const bBar = $('bf-blue-bar'), rBar = $('bf-red-bar');
  const row = $('bf-flags-row');

  if (mode === 'base_defense') {
    const d = mpMatch.defense;
    const pct = Math.max(0, Math.round((d.coreHp / d.coreMaxHp) * 100));
    if (bLbl) bLbl.textContent = 'CORE HP';
    if (rLbl) rLbl.textContent = 'HOSTILES';
    if (bNum) bNum.textContent = pct + '%';
    if (rNum) rNum.textContent = d.phase === 'prep' ? 'PREP' : String(d.waveRemaining);
    if (bBar) bBar.style.width = pct + '%';
    if (rBar) rBar.style.width = clamp(d.waveTotal ? (d.waveRemaining / d.waveTotal) * 100 : 0, 0, 100) + '%';
    if (row) {
      const docName = (TACTICAL_DOCTRINES[d.doctrine] && TACTICAL_DOCTRINES[d.doctrine].name) || 'HOSTILES';
      row.innerHTML = '<span class="bf-mode-pill amber">WAVE ' + d.wave + '/' + d.maxWaves + ' · ' + docName + '</span>';
    }
    return;
  }

  if (mode === 'tdm' || mode === 'ctf') {
    const target = mpMatch.targetScore || (mode === 'ctf' ? 3 : 50);
    const blueScore = PLAYER_TEAM === 'blue' ? mpMatch.scores.player : mpMatch.scores.enemy;
    const redScore = PLAYER_TEAM === 'red' ? mpMatch.scores.player : mpMatch.scores.enemy;
    if (bLbl) bLbl.textContent = 'BLUEFOR';
    if (rLbl) rLbl.textContent = 'OPFOR';
    if (bNum) bNum.textContent = String(blueScore);
    if (rNum) rNum.textContent = String(redScore);
    if (bBar) bBar.style.width = clamp((blueScore / target) * 100, 0, 100) + '%';
    if (rBar) rBar.style.width = clamp((redScore / target) * 100, 0, 100) + '%';
    if (row) {
      if (mode === 'tdm') {
        const hvtTxt = (mpMatch.tdm.hvt && mpMatch.tdm.hvt.alive) ? ' · ⚡ HVT ACTIVE (+3)' : '';
        row.innerHTML = '<span class="bf-mode-pill amber">FIRST TO ' + target + hvtTxt + '</span>';
      } else {
        const pf = mpMatch.ctf.playerFlag, ef = mpMatch.ctf.enemyFlag;
        const stTxt = (f) => f.state === 'at_base' ? 'SAFE' : f.state === 'carried' ? 'TAKEN' : 'DROP';
        const pCls = pf.state === 'at_base' ? 'blue' : pf.state === 'carried' ? 'red' : 'amber';
        const eCls = ef.state === 'at_base' ? 'red' : ef.state === 'carried' ? 'blue' : 'amber';
        row.innerHTML = '<span class="bf-mode-pill ' + pCls + '">BLU FLAG: ' + stTxt(pf) + '</span>' +
          '<span class="bf-mode-pill ' + eCls + '">RED FLAG: ' + stTxt(ef) + '</span>';
      }
    }
    return;
  }

  /* Conquest HUD */
  if (bLbl) bLbl.textContent = 'BLUEFOR';
  if (rLbl) rLbl.textContent = 'OPFOR';
  const maxT = Math.max(1, currentBfMap().tickets || 200);
  const blueTickets = PLAYER_TEAM === 'blue' ? bfTickets.player : bfTickets.enemy;
  const redTickets = PLAYER_TEAM === 'red' ? bfTickets.player : bfTickets.enemy;
  if (bNum) bNum.textContent = Math.max(0, Math.ceil(blueTickets));
  if (rNum) rNum.textContent = Math.max(0, Math.ceil(redTickets));
  if (bBar) bBar.style.width = clamp((blueTickets / maxT) * 100, 0, 100) + '%';
  if (rBar) rBar.style.width = clamp((redTickets / maxT) * 100, 0, 100) + '%';
  if (row) {
    if (row.children.length !== bfZones.length || !row.children[0]?.classList?.contains('bf-flag-pill')) {
      row.innerHTML = '';
      for (const z of bfZones) {
        const d = document.createElement('span');
        d.className = 'bf-flag-pill';
        d.textContent = z.code || z.name[0];
        d.title = z.name + (z.label ? ' — ' + z.label : '') + (z.isEwSector ? ' [EW RELAY]' : '');
        row.appendChild(d);
      }
    }
    for (let i = 0; i < bfZones.length; i++) {
      const z = bfZones[i];
      const pill = row.children[i];
      if (!pill) continue;
      const ownerColor = z.owner === 'player'
        ? (PLAYER_TEAM === 'blue' ? 'player' : 'enemy')
        : z.owner === 'enemy'
          ? (PLAYER_TEAM === 'blue' ? 'enemy' : 'player')
          : 'neutral';
      pill.className = 'bf-flag-pill ' + ownerColor + (z.contested || z.capturing ? ' contested' : '') + (z.isEwSector ? ' ew-relay' : '');
    }
  }
}

function maintainSquads(minAllies = 9, minEnemies = 13, doctrine = null) {
  const enemyTeam = PLAYER_TEAM === 'blue' ? 'red' : 'blue';
  const doc = doctrine || defaultMapEnemyDoctrine();
  const livingEnemies = thugs.filter((t) => t.alive).length;
  if (livingEnemies < minEnemies) {
    const eZones = mpMatch.mode === 'conquest' ? bfZones.filter((z) => z.owner === 'enemy') : [];
    const src = eZones.length ? KC.pick(eZones) : bfBasePoint('enemy');
    const need = Math.min(4, minEnemies - livingEnemies);
    for (let i = 0; i < need; i++) {
      const p = findClearSpotNear(src.x, src.z, 5, 14);
      const h = makeHostile('thug', p.x, p.z, { military: true, team: enemyTeam, gangster: false });
      assignTacticalProfile(h, doc, mpMatch.mode === 'ctf' && i === 0 ? 'runner' : null, livingEnemies + i);
    }
  }
  const livingAllies = allies.filter((a) => a.alive).length;
  if (livingAllies < minAllies) {
    const pZones = mpMatch.mode === 'conquest' ? bfZones.filter((z) => z.owner === 'player') : [];
    const src = pZones.length ? KC.pick(pZones) : bfBasePoint('ally');
    const need = Math.min(3, minAllies - livingAllies);
    for (let i = 0; i < need; i++) {
      const p = findClearSpotNear(src.x, src.z, 5, 14);
      makeAlly(p.x, p.z, {
        role: mpMatch.mode === 'ctf' ? (i === 0 ? 'runner' : i === 1 ? 'escort' : 'defender') : null,
        squadId: livingAllies + i
      });
    }
  }
}

function updateConquestMode(dt, enemyTeam, playerColor, enemyColor, playerFaction, enemyFaction, px, pz) {
  let activeCaptureMsg = '';
  for (const z of bfZones) {
    let blueCount = (G.mode === 'playing' && dist2(px, pz, z.x, z.z) < z.radius) ? 1 : 0;
    for (const a of allies) {
      if (a.alive && dist2(a.group.position.x, a.group.position.z, z.x, z.z) < z.radius) blueCount++;
    }
    let redCount = 0;
    for (const t of thugs) {
      if (t.alive && dist2(t.group.position.x, t.group.position.z, z.x, z.z) < z.radius) redCount++;
    }
    z.contested = blueCount > 0 && redCount > 0;
    let capturing = null;
    if (blueCount > redCount) capturing = 'player';
    else if (redCount > blueCount) capturing = 'enemy';

    if (capturing) {
      z.capturing = capturing;
      const speed = 0.14 + Math.min(3, Math.abs(blueCount - redCount)) * 0.04;
      z.progress = clamp(z.progress + (capturing === 'player' ? 1 : -1) * dt * speed, -1, 1);
      if (z.progress >= 1 && z.owner !== 'player') {
        z.owner = 'player'; z.progress = 1;
        z.flag.material.color.setHex(playerColor);
        z.mesh.material.color.setHex(playerColor);
        if (z.ring) z.ring.material.color.setHex(playerColor);
        notify('CONQUEST', z.code + ' · ' + z.name + ' CAPTURED BY ' + playerFaction, 'money');
        G.sound.missionComplete();
      } else if (z.progress <= -1 && z.owner !== 'enemy') {
        z.owner = 'enemy'; z.progress = -1;
        z.flag.material.color.setHex(enemyColor);
        z.mesh.material.color.setHex(enemyColor);
        if (z.ring) z.ring.material.color.setHex(enemyColor);
        notify('CONQUEST', z.code + ' · ' + z.name + ' LOST TO ' + enemyFaction, 'danger');
      }
      if (G.mode === 'playing' && dist2(px, pz, z.x, z.z) < z.radius) {
        const pct = Math.round(Math.abs(z.progress) * 100);
        activeCaptureMsg = (capturing === 'player' ? 'SECURING ' : 'LOSING ') + z.name + ' (' + pct + '%)';
      }
    } else {
      z.capturing = null;
      if (z.owner === 'neutral') {
        if (z.progress > 0) z.progress = Math.max(0, z.progress - dt * 0.04);
        else if (z.progress < 0) z.progress = Math.min(0, z.progress + dt * 0.04);
      }
    }
  }

  bfReinforceTimer -= dt;
  if (bfReinforceTimer <= 0) {
    bfReinforceTimer = 14;
    if (bfTickets.enemy > 8 && bfTickets.player > 8) maintainSquads(9, 14);
  }

  const playerOwned = bfZones.filter((z) => z.owner === 'player').length;
  const enemyOwned = bfZones.filter((z) => z.owner === 'enemy').length;
  if (playerOwned > enemyOwned) bfTickets.enemy -= (playerOwned - enemyOwned) * dt * 0.25;
  if (enemyOwned > playerOwned) bfTickets.player -= (enemyOwned - playerOwned) * dt * 0.25;
  bfTickets.enemy -= playerOwned * dt * 0.05;
  bfTickets.player -= enemyOwned * dt * 0.05;

  if (bfTickets.enemy <= 0) {
    bfTickets.enemy = 0;
    endMultiplayerMatch('player', currentBfMap().name + ' SECURED');
  } else if (bfTickets.player <= 0) {
    bfTickets.player = 0;
    endMultiplayerMatch('enemy', 'ALLIED TICKETS DEPLETED');
  }

  const title = $('objective-title');
  const sub = $('objective-sub');
  if (title) title.textContent = activeCaptureMsg || ('CONQUEST · ' + currentBfMap().name);
  if (sub) sub.innerHTML = 'SECTORS ' + playerOwned + '/' + bfZones.length + ' · ' + PLAYER_TEAM.toUpperCase() + ' ' + Math.ceil(bfTickets.player) + ' vs ' + enemyTeam.toUpperCase() + ' ' + Math.ceil(bfTickets.enemy) + ' · [M] DEPLOY';
}

function updateTdmMode(dt) {
  bfReinforceTimer -= dt;
  if (bfReinforceTimer <= 0) {
    bfReinforceTimer = 8;
    maintainSquads(10, 14);
  }
  mpMatch.tdm.hvtTimer -= dt;
  if (mpMatch.tdm.hvtTimer <= 0 && (!mpMatch.tdm.hvt || !mpMatch.tdm.hvt.alive)) {
    mpMatch.tdm.hvtTimer = 38;
    const candidates = thugs.filter((t) => t.alive);
    if (candidates.length) {
      const pick = KC.pick(candidates);
      pick.isHvt = true;
      pick.maxHp = Math.round(pick.maxHp * 1.45);
      pick.hp = pick.maxHp;
      mpMatch.tdm.hvt = pick;
      notify('TDM INTEL', 'HIGH-VALUE TARGET MARKED (+3 KILLS / +$180)', 'money');
    }
  }
  if (mpMatch.scores.player >= mpMatch.targetScore) {
    endMultiplayerMatch('player', 'TDM KILL TARGET REACHED (' + mpMatch.scores.player + ')');
  } else if (mpMatch.scores.enemy >= mpMatch.targetScore) {
    endMultiplayerMatch('enemy', 'OPFOR REACHED ' + mpMatch.targetScore + ' KILLS');
  }
  const title = $('objective-title');
  const sub = $('objective-sub');
  if (title) title.textContent = 'TEAM DEATHMATCH // FIRST TO ' + mpMatch.targetScore;
  if (sub) sub.innerHTML = 'KILLS ' + mpMatch.scores.player + ' vs ' + mpMatch.scores.enemy + (mpMatch.tdm.hvt && mpMatch.tdm.hvt.alive ? ' · HVT ACTIVE (+3)' : '') + ' · [M] DEPLOY';
}

function updateCtfMode(dt, px, pz) {
  bfReinforceTimer -= dt;
  if (bfReinforceTimer <= 0) {
    bfReinforceTimer = 10;
    maintainSquads(10, 12);
  }

  const processFlag = (flag, enemyFlag, carrierSide) => {
    const isEnemyFlag = flag.side === 'enemy';
    if (flag.state === 'carried') {
      if (flag.carrier === 'player') {
        if (G.mode !== 'playing') { dropFlagAt(flag, px, pz); return; }
        flag.x = px; flag.z = pz;
        if (flag.mesh) {
          flag.mesh.position.set(px, (activeVehicle ? 1.8 : player.pos.y + 1.1), pz);
          flag.mesh.scale.setScalar(0.65);
        }
      } else if (flag.carrier && flag.carrier.alive) {
        const cp = flag.carrier.group.position;
        flag.x = cp.x; flag.z = cp.z;
        if (flag.mesh) {
          flag.mesh.position.set(cp.x, (cp.y || 0) + 1.2, cp.z);
          flag.mesh.scale.setScalar(0.65);
        }
      } else {
        dropFlagAt(flag, flag.x, flag.z);
      }
      /* Check capture at carrier's home base when home flag is safe */
      const home = enemyFlag;
      if (home.state === 'at_base' && dist2(flag.x, flag.z, home.homeX, home.homeZ) < 4.5) {
        mpMatch.scores[carrierSide]++;
        notify('CAPTURE THE FLAG', (carrierSide === 'player' ? 'BLUEFOR' : 'OPFOR') + ' CAPTURED THE FLAG! (' + mpMatch.scores[carrierSide] + '/' + mpMatch.targetScore + ')', carrierSide === 'player' ? 'money' : 'danger');
        if (carrierSide === 'player') { state.cash += 250; G.sound.missionComplete(); }
        returnFlagHome(flag);
      }
      return;
    }

    if (flag.state === 'dropped') {
      flag.dropTimer -= dt;
      if (flag.dropTimer <= 0) {
        returnFlagHome(flag);
        notify('CTF', (flag.side === 'player' ? 'BLUEFOR' : 'OPFOR') + ' FLAG AUTO-RETURNED', '');
        return;
      }
    }

    /* Check pickups / returns by friendly team or enemy team */
    const grabbers = isEnemyFlag
      ? (G.mode === 'playing' && !activeVehicle ? [{ isPlayer: true, x: px, z: pz }] : []).concat(allies.filter((a) => a.alive && !a.carryingFlag).map((a) => ({ actor: a, x: a.group.position.x, z: a.group.position.z })))
      : thugs.filter((t) => t.alive && !t.carryingFlag).map((t) => ({ actor: t, x: t.group.position.x, z: t.group.position.z }));

    for (const g of grabbers) {
      if (dist2(g.x, g.z, flag.x, flag.z) < 3.4) {
        flag.state = 'carried';
        flag.carrier = g.isPlayer ? 'player' : g.actor;
        if (g.isPlayer) player.carryingFlag = flag;
        else g.actor.carryingFlag = flag;
        if (flag.mesh && flag.mesh.userData.ring) flag.mesh.userData.ring.visible = false;
        notify('CTF', (isEnemyFlag ? 'BLUEFOR TOOK OPFOR FLAG!' : 'OPFOR TOOK BLUEFOR FLAG!'), isEnemyFlag ? 'money' : 'danger');
        break;
      }
    }

    if (flag.state === 'dropped') {
      const returners = isEnemyFlag
        ? thugs.filter((t) => t.alive).map((t) => ({ x: t.group.position.x, z: t.group.position.z }))
        : (G.mode === 'playing' ? [{ x: px, z: pz }] : []).concat(allies.filter((a) => a.alive).map((a) => ({ x: a.group.position.x, z: a.group.position.z })));
      for (const r of returners) {
        if (dist2(r.x, r.z, flag.x, flag.z) < 3.4) {
          returnFlagHome(flag);
          notify('CTF', (isEnemyFlag ? 'OPFOR' : 'BLUEFOR') + ' FLAG RETURNED TO BASE!', isEnemyFlag ? 'danger' : 'money');
          break;
        }
      }
    }
  };

  processFlag(mpMatch.ctf.enemyFlag, mpMatch.ctf.playerFlag, 'player');
  processFlag(mpMatch.ctf.playerFlag, mpMatch.ctf.enemyFlag, 'enemy');

  if (mpMatch.scores.player >= mpMatch.targetScore) {
    endMultiplayerMatch('player', 'ALL 3 ENEMY FLAGS CAPTURED');
  } else if (mpMatch.scores.enemy >= mpMatch.targetScore) {
    endMultiplayerMatch('enemy', 'OPFOR CAPTURED 3 FLAGS');
  }

  const title = $('objective-title');
  const sub = $('objective-sub');
  const pf = mpMatch.ctf.playerFlag, ef = mpMatch.ctf.enemyFlag;
  if (title) title.textContent = player.carryingFlag ? 'RETURN ENEMY FLAG TO HOME BASE!' : 'CAPTURE THE FLAG · ' + mpMatch.scores.player + ' - ' + mpMatch.scores.enemy;
  if (sub) sub.innerHTML = 'BLU FLAG: ' + pf.state.toUpperCase() + ' · RED FLAG: ' + ef.state.toUpperCase() + ' · FIRST TO ' + mpMatch.targetScore;
}

function updateBaseDefenseMode(dt, px, pz) {
  const d = mpMatch.defense;
  const enemyTeam = PLAYER_TEAM === 'blue' ? 'red' : 'blue';
  if (d.coreMesh && d.coreMesh.userData.coreCrystal) {
    d.coreMesh.userData.coreCrystal.rotation.y += dt * 1.6;
  }
  if (d.resupplyMesh) {
    d.resupplyMesh.rotation.y += dt * 1.4;
    d.resupplyTimer = Math.max(0, d.resupplyTimer - dt);
    if (G.mode === 'playing' && d.resupplyTimer <= 0 && dist2(px, pz, d.resupplyMesh.position.x, d.resupplyMesh.position.z) < 3.5) {
      d.resupplyTimer = 6.0;
      state.health = Math.min(100, state.health + 45);
      state.armor = Math.min(100, state.armor + 45);
      state.grenades = Math.max(state.grenades || 0, 3);
      state.ammo = BF_WEAPONS.map((w, idx) => getMagazineCapacity(idx));
      notify('RESUPPLY', 'AMMO, ARMOR & FRAGS REPLENISHED', 'money');
      G.sound.ui();
    }
  }

  if (d.phase === 'prep') {
    d.prepTimer -= dt;
    if (d.prepTimer <= 0) {
      const doctrines = ['dprk', 'russia', 'pla', 'russia', 'pla'];
      d.doctrine = doctrines[(d.wave - 1) % doctrines.length];
      d.phase = 'active';
      d.waveTotal = 6 + d.wave * 3;
      d.waveSpawned = 0;
      d.waveRemaining = d.waveTotal;
      maintainSquads(10, 0, d.doctrine);
      const docInfo = TACTICAL_DOCTRINES[d.doctrine];
      showBanner('WAVE ' + d.wave + ' // ' + docInfo.name, 'DEFEND THE COMMAND CORE');
      notify('BASE DEFENSE', 'WAVE ' + d.wave + ': ' + docInfo.name + ' INBOUND', 'danger');
      if (d.wave === 1 || d.wave === 3 || d.wave === 5) {
        triggerEwBlackout('WAVE ' + d.wave + ' CYBER BLACKOUT JAMMING ACTIVE');
      }
      /* Spawn wave vanguard */
      const outer = bfZones.filter((z) => z.owner !== 'player');
      const spawnSrc = outer.length ? outer : [bfBasePoint('enemy')];
      for (let i = 0; i < d.waveTotal; i++) {
        const s = spawnSrc[i % spawnSrc.length];
        const p = findClearSpotNear(s.x, s.z, 6, 18);
        const h = makeHostile('thug', p.x, p.z, { military: true, team: enemyTeam, gangster: false });
        assignTacticalProfile(h, d.doctrine, null, i);
        if (d.wave === d.maxWaves && i === 0) {
          h.isBoss = true;
          h.maxHp = 320;
          h.hp = 320;
          h.damage = Math.round(h.damage * 1.35);
        }
        d.waveSpawned++;
      }
    }
  } else {
    const aliveWave = thugs.filter((t) => t.alive).length;
    d.waveRemaining = aliveWave;
    if (d.wave >= 2 && !city?.noVehicles && d.artilleryTimer !== undefined) {
      d.artilleryTimer -= dt;
      if (d.artilleryTimer <= 0) {
        d.artilleryTimer = 14;
        if (countNpcDrivenVehicles() < 4) launchNpcVehicleAssault('enemy');
      }
    }
    if (aliveWave <= 0) {
      if (d.wave >= d.maxWaves) {
        endMultiplayerMatch('player', 'ALL 5 AXIS ASSAULT WAVES REPELLED');
        return;
      }
      d.wave++;
      d.phase = 'prep';
      d.prepTimer = 8;
      clearEwBlackout(false);
      state.cash += 300;
      notify('WAVE CLEARED', 'PREPARE FOR WAVE ' + d.wave + ' (+$300 · RESUPPLY AT CORE)', 'money');
      G.sound.missionComplete();
    }
  }

  const title = $('objective-title');
  const sub = $('objective-sub');
  if (title) title.textContent = d.phase === 'prep'
    ? ('WAVE ' + d.wave + ' IN ' + Math.ceil(d.prepTimer) + 's')
    : ('WAVE ' + d.wave + '/' + d.maxWaves + ' · ' + (TACTICAL_DOCTRINES[d.doctrine]?.name || 'ASSAULT'));
  if (sub) sub.innerHTML = 'CORE HP ' + Math.round(d.coreHp) + '/' + d.coreMaxHp + ' · HOSTILES ' + d.waveRemaining + ' · RESUPPLY AT FOB';
}

function updateBattlefield(dt) {
  if (G.gameMode !== 'bf' || mpMatch.ended) return;
  const enemyTeam = PLAYER_TEAM === 'blue' ? 'red' : 'blue';
  const playerColor = PLAYER_TEAM === 'blue' ? 0x4a90d9 : 0xd94a4a;
  const enemyColor = enemyTeam === 'blue' ? 0x4a90d9 : 0xd94a4a;
  const playerFaction = PLAYER_TEAM === 'blue' ? 'BLUEFOR' : 'OPFOR';
  const enemyFaction = enemyTeam === 'blue' ? 'BLUEFOR' : 'OPFOR';
  const px = activeVehicle ? activeVehicle.x : player.pos.x;
  const pz = activeVehicle ? activeVehicle.z : player.pos.z;

  updateElectronicWarfare(dt);
  updateSquadTactics(dt);

  /* Combined-arms NPC Vehicle War (crossroads & heartland) */
  if (mpMatch.mode !== 'base_defense') {
    bfConvoyTimer -= dt;
    if (bfConvoyTimer <= 0) {
      bfConvoyTimer = rand(15, 24);
      if (city && !city.noVehicles && countNpcDrivenVehicles() < 6) {
        launchNpcVehicleAssault('enemy');
        launchNpcVehicleAssault('ally');
        if (Math.random() < 0.45) launchNpcHeliAssault('enemy');
        if (Math.random() < 0.45) launchNpcHeliAssault('ally');
        if (Math.random() < 0.3) launchNpcBoatCrew('enemy');
        if (Math.random() < 0.3) launchNpcBoatCrew('ally');
      }
    }
  }

  if (mpMatch.mode === 'tdm') updateTdmMode(dt);
  else if (mpMatch.mode === 'ctf') updateCtfMode(dt, px, pz);
  else if (mpMatch.mode === 'base_defense') updateBaseDefenseMode(dt, px, pz);
  else updateConquestMode(dt, enemyTeam, playerColor, enemyColor, playerFaction, enemyFaction, px, pz);

  updateBattlefieldHUD();
}

function updateContract(dt) {
  if (state.contract.stage === 'cooldown') {
    state.contract.cooldown -= dt;
    if (state.contract.cooldown <= 0) nextContract();
  }
  if (contractMarker) {
    const parts = contractMarker.userData.parts;
    const t = gameTime;
    parts.diamond.rotation.y += dt * 1.8;
    parts.diamond.position.y = 2.9 + Math.sin(t * 2.1) * 0.18;
    parts.glow.material.opacity = 0.4 + Math.sin(t * 2.6) * 0.12;
    const s = 1 + Math.sin(t * 2.4) * 0.09;
    parts.ring.scale.set(s, s, s);
    parts.ringMat.opacity = 0.55 + Math.sin(t * 2.4) * 0.18;
    parts.beamMat.opacity = 0.08 + Math.sin(t * 1.7) * 0.025;
  }
}

function contractDistance() {
  const m = state.contract.marker;
  if (!m || !Number.isFinite(m.x) || !Number.isFinite(m.z)) return 0;
  const px = activeVehicle ? activeVehicle.x : player.pos.x;
  const pz = activeVehicle ? activeVehicle.z : player.pos.z;
  const d = dist2(px, pz, m.x, m.z);
  return Number.isFinite(d) ? d : 0;
}

function updateObjective() {
  const title = $('objective-title');
  const sub = $('objective-sub');
  if (!title || !sub) return;
  /* A running campaign act owns the objective card; free-roam contracts must
     not overwrite it every frame. */
  if (G.missionActive) {
    const label = document.querySelector('#objective-card .objective-label');
    if (label) label.innerHTML = '<span class="pulse-dot"></span>OBJECTIVE';
    if (KC.campaign && KC.campaign.objective) {
      title.textContent = KC.campaign.scene ? KC.campaign.scene.title : 'OBJECTIVE';
      sub.textContent = KC.campaign.objective;
    }
    return;
  }
  if (state.contract.stage === 'travel') {
    const d = Math.round(contractDistance());
    title.textContent = 'MEET THE CONTACT';
    sub.innerHTML = state.contract.location.toUpperCase() + ' <span class="objective-dist" id="objective-dist">' + d + ' m</span>';
  } else if (state.contract.stage === 'fight') {
    title.textContent = 'ELIMINATE THE VIPERS';
    sub.innerHTML = state.contract.remaining + ' HOSTILES REMAIN';
  } else {
    title.textContent = 'CONTRACT COMPLETE';
    sub.textContent = 'PAYOUT SECURED // NEW CONTRACT INBOUND';
  }
}

function updateObjectiveDistance() {
  if (state.contract.stage !== 'travel') return;
  const el = $('objective-dist');
  if (el) el.textContent = Math.round(contractDistance()) + ' m';
}

function updateWantedUI() {
  const stars = document.querySelectorAll('#stars .star');
  stars.forEach((s, i) => s.classList.toggle('lit', i < state.wanted));
  const w = $('wanted');
  if (w) w.classList.toggle('active', state.wanted > 0);
}

function addWanted(n = 1, reason = '') {
  if (G.mode !== 'playing') return;
  if (G.gameMode === 'bf') return;
  const before = state.wanted;
  state.wanted = clamp(state.wanted + n, 0, 5);
  state.evadeTimer = 0;
  if (state.wanted > before) {
    updateWantedUI();
    notify('WANTED', reason || 'CIVILIAN DISTURBANCE', 'danger');
    G.sound.wanted();
    G.sound.startSiren();
    if (state.wanted === 1 || state.wanted === 2) spawnCopResponse();
    state.policeTimer = 2.5;
  }
}

function removeCops() {
  for (const c of cops) {
    c.alive = false;
    removeCharacterTargets(c);
    scene.remove(c.group);
  }
  cops.length = 0;
}

function removePoliceCars() {
  for (let i = cars.length - 1; i >= 0; i--) {
    const car = cars[i];
    if (car.kind === 'police' && !car.controlled) {
      for (const m of car.hitMeshes || []) {
        const idx = carHitMeshes.indexOf(m);
        if (idx >= 0) carHitMeshes.splice(idx, 1);
      }
      scene.remove(car.group);
      cars.splice(i, 1);
    }
  }
}

function clearWanted(quiet = false) {
  const had = state.wanted > 0;
  state.wanted = 0;
  state.evadeTimer = 0;
  removeCops();
  removePoliceCars();
  G.sound.stopSiren();
  updateWantedUI();
  if (had && !quiet) notify('POLICE', 'YOU EVADED THE POLICE');
  if (had && !quiet) G.sound.clearWanted();
}

function spawnCopAtOpen(x, z) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const a = rand(0, Math.PI * 2);
    const r = rand(27, 46);
    const px = clamp(x + Math.cos(a) * r, -KC.WORLD_LIMIT + 8, KC.WORLD_LIMIT - 8);
    const pz = clamp(z + Math.sin(a) * r, -KC.WORLD_LIMIT + 8, KC.WORLD_LIMIT - 8);
    if (!collidesCircle(px, pz, 0.5)) return spawnCopAt(px, pz);
  }
  return null;
}

function spawnCopResponse() {
  if (G.mode !== 'playing') return;
  const alive = cops.filter((c) => c.alive).length;
  const desired = Math.min(6, state.wanted * 2);
  let need = Math.max(0, desired - alive);
  if (need <= 0) return;
  if (state.wanted >= 2 && gameTime - (state.lastPoliceCar || -99) > 22) {
    const car = spawnPoliceCarNear(player.pos.x, player.pos.z);
    if (car) {
      state.lastPoliceCar = gameTime;
      for (let i = 0; i < 2; i++) {
        const px = car.x + rand(-3, 3), pz = car.z + rand(-3, 3);
        if (!collidesCircle(px, pz, 0.5)) spawnCopAt(px, pz);
      }
      need -= 2;
      notify('POLICE', 'POLICE CRUISER INBOUND', 'danger');
    }
  }
  for (let i = 0; i < need; i++) spawnCopAtOpen(player.pos.x, player.pos.z);
  state.policeTimer = 6;
}

function updateWanted(dt) {
  if (state.wanted <= 0) return;
  let nearest = 999;
  for (const c of cops) {
    if (!c.alive) continue;
    const d = dist2(c.group.position.x, c.group.position.z, player.pos.x, player.pos.z);
    if (d < nearest) nearest = d;
  }
  if (nearest > 52) state.evadeTimer += dt;
  else state.evadeTimer = 0;
  if (state.evadeTimer > 14) {
    state.wanted--;
    state.evadeTimer = 0;
    updateWantedUI();
    if (state.wanted <= 0) {
      clearWanted(false);
    } else {
      notify('POLICE', 'WANTED LEVEL DECREASED', 'danger');
      G.sound.clearWanted();
    }
    return;
  }
  state.policeTimer -= dt;
  if (state.policeTimer <= 0) spawnCopResponse();
}

/* ============================================================
   XInput & PlayStation Controller (Gamepad API) Polling & Haptics
   ============================================================ */
const gamepadState = {
  moveX: 0,
  moveY: 0,
  lookX: 0,
  lookY: 0,
  fire: false,
  aim: false,
  sprint: false,
  crouch: false,
  jump: false,
  throttle: 0,
  brake: 0,
  steer: 0,
  horn: false,
  lean: 0,
  vehAim: false,
  vehFire: false,
  prevButtons: new Array(32).fill(false),
  prevTouchpad: false,
  previousActions: Object.create(null)
};
let pendingControlCapture = null;
let controlsReturnFocus = null;
let menuFocusScreen = null;
let menuNavigationRepeat = 0;

function detectGamepadProfile(gp) {
  if (!gp || !gp.id) return 'xinput';
  return /playstation|dualshock|dualsense|sony|054c|wireless controller/i.test(gp.id) ? 'playstation' : 'xinput';
}

/* Normalize raw non-standard Linux/Firefox DualShock 4 & DualSense reports into
   standard 16-button, 4-axis layout so XInput & PlayStation work identically. */
function normalizeGamepad(gp) {
  if (!gp || gp.mapping === 'standard' || detectGamepadProfile(gp) !== 'playstation') return gp;
  if (!gp.axes || gp.axes.length < 6) return gp;
  const rawBtns = gp.buttons || [];
  const rawAxes = gp.axes;
  const btn = (idx) => {
    const b = rawBtns[idx];
    return b ? { value: typeof b.value === 'number' ? b.value : (b.pressed ? 1 : 0), pressed: !!b.pressed } : { value: 0, pressed: false };
  };
  const triggerAxis = (axisIdx, btnIdx) => {
    const b = btn(btnIdx);
    const a = typeof rawAxes[axisIdx] === 'number' ? clamp((rawAxes[axisIdx] + 1) * 0.5, 0, 1) : 0;
    const val = Math.max(b.value, a);
    return { value: val, pressed: val > 0.55 || b.pressed };
  };
  const dpadX = typeof rawAxes[6] === 'number' ? rawAxes[6] : 0;
  const dpadY = typeof rawAxes[7] === 'number' ? rawAxes[7] : 0;
  const dpadBtn = (cond) => ({ value: cond ? 1 : 0, pressed: !!cond });
  const buttons = [
    btn(0), // Cross -> 0 (A)
    btn(1), // Circle -> 1 (B)
    btn(3), // Square -> 2 (X)
    btn(2), // Triangle -> 3 (Y)
    btn(4), // L1 -> 4 (LB)
    btn(5), // R1 -> 5 (RB)
    triggerAxis(2, 6), // L2 -> 6 (LT)
    triggerAxis(5, 7), // R2 -> 7 (RT)
    btn(8), // Share -> 8 (Back)
    btn(9), // Options -> 9 (Start)
    btn(11), // L3 -> 10
    btn(12), // R3 -> 11
    dpadBtn(dpadY < -0.5 || btn(14).pressed), // D-Pad Up -> 12
    dpadBtn(dpadY > 0.5 || btn(15).pressed),  // D-Pad Down -> 13
    dpadBtn(dpadX < -0.5 || btn(16).pressed), // D-Pad Left -> 14
    dpadBtn(dpadX > 0.5 || btn(17).pressed)   // D-Pad Right -> 15
  ];
  for (let i = 16; i < rawBtns.length; i++) buttons.push(btn(i));
  return {
    id: gp.id,
    index: gp.index,
    connected: gp.connected,
    mapping: 'standard',
    axes: [rawAxes[0] || 0, rawAxes[1] || 0, rawAxes[3] || 0, rawAxes[4] || 0],
    buttons,
    vibrationActuator: gp.vibrationActuator,
    hapticActuators: gp.hapticActuators
  };
}

function applyDeadzone(val, dz = 0.16) {
  if (Math.abs(val) < dz) return 0;
  return Math.sign(val) * ((Math.abs(val) - dz) / (1 - dz));
}

function triggerGamepadRumble(strength = 0.4, durationMs = 100) {
  if (!navigator.getGamepads) return;
  try {
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp) continue;
      if (gp.vibrationActuator && gp.vibrationActuator.playEffect) {
        gp.vibrationActuator.playEffect('dual-rumble', {
          startDelay: 0,
          duration: durationMs,
          weakMagnitude: clamp(strength, 0, 1),
          strongMagnitude: clamp(strength * 0.85, 0, 1)
        }).catch(() => {});
        break;
      }
      if (gp.hapticActuators && gp.hapticActuators[0] && gp.hapticActuators[0].pulse) {
        gp.hapticActuators[0].pulse(clamp(strength, 0, 1), durationMs);
        break;
      }
    }
  } catch (e) {}
}

function getStickDeadzone() {
  return (typeof player !== 'undefined' && Number.isFinite(player.stickDeadzone))
    ? clamp(player.stickDeadzone, 0.01, 0.2)
    : 0.05;
}

function getGamepadInputValue(gp, binding) {
  if (!binding || !gp) return 0;
  if (binding.kind === 'button') {
    const button = gp.buttons[binding.index];
    return button ? clamp(button.value || (button.pressed ? 1 : 0), 0, 1) : 0;
  }
  const axis = gp.axes[binding.index];
  if (typeof axis !== 'number') return 0;
  return clamp(applyDeadzone(axis, getStickDeadzone()) * binding.direction, 0, 1);
}

function gamepadActionValue(action, gp) {
  const binding = controlBindings[action] && controlBindings[action].pad;
  if (!binding || !gp) return 0;
  const modifierDown = getGamepadInputValue(gp, { kind: 'button', index: 8 }) > 0.55;
  if (binding.modifier !== undefined) {
    if (getGamepadInputValue(gp, { kind: 'button', index: binding.modifier }) <= 0.55) return 0;
  } else if (modifierDown && !action.startsWith('ui') &&
      (binding.kind === 'button' || (binding.kind === 'axis' && action.startsWith('look')))) {
    return 0;
  }
  return getGamepadInputValue(gp, binding);
}

function gamepadActionPressed(action, gp, threshold = 0.55) {
  return gamepadActionValue(action, gp) > threshold;
}

function gamepadActionJustPressed(action, gp, threshold = 0.55) {
  return gamepadActionPressed(action, gp, threshold) && !gamepadState.previousActions[action];
}

function captureKeyboardBinding(event) {
  if (!pendingControlCapture || pendingControlCapture.device !== 'key') return false;
  event.preventDefault();
  event.stopPropagation();
  if (event.code === 'Escape') {
    pendingControlCapture = null;
    renderControlSettings();
    return true;
  }
  const { action } = pendingControlCapture;
  controlBindings[action].key = event.code === 'Backspace' || event.code === 'Delete' ? null : event.code;
  pendingControlCapture = null;
  saveControlBindings();
  renderControlSettings();
  notify('CONTROLS', 'KEYBOARD INPUT SAVED');
  return true;
}

function rememberGamepadInputs(gp) {
  for (let i = 0; i < gamepadState.prevButtons.length; i++) {
    const button = gp && gp.buttons[i];
    gamepadState.prevButtons[i] = !!(button && button.pressed);
  }
  for (const action of Object.keys(controlBindings)) {
    const binding = controlBindings[action].pad;
    const heldBeforeModifier = gp && binding && binding.modifier !== undefined &&
      getGamepadInputValue(gp, binding) > 0.55 &&
      getGamepadInputValue(gp, { kind: 'button', index: binding.modifier }) <= 0.55;
    const blockedHeldButton = gp && binding && binding.kind === 'button' &&
      binding.modifier === undefined && !action.startsWith('ui') &&
      getGamepadInputValue(gp, { kind: 'button', index: 8 }) > 0.55 &&
      getGamepadInputValue(gp, binding) > 0.55;
    gamepadState.previousActions[action] = !!gp && (gamepadActionPressed(action, gp) || blockedHeldButton || heldBeforeModifier);
  }
}

function activeMenuScreen() {
  let active = null;
  let bestOrder = -Infinity;
  document.querySelectorAll('.screen').forEach((screen, index) => {
    if (screen.classList.contains('hidden') || !screen.getClientRects().length) return;
    const zIndex = Number.parseFloat(getComputedStyle(screen).zIndex) || 0;
    const order = zIndex * 1000 + index;
    if (order > bestOrder) {
      active = screen;
      bestOrder = order;
    }
  });
  return active;
}

function menuFocusables(screen) {
  if (!screen) return [];
  return Array.from(screen.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)'))
    .filter((element) => !element.closest('.hidden') && element.getClientRects().length > 0);
}

function focusMenuElement(element) {
  if (!element) return;
  document.querySelectorAll('.gamepad-focus').forEach((focused) => focused.classList.remove('gamepad-focus'));
  element.classList.add('gamepad-focus');
  element.focus({ preventScroll: true });
  if (element.scrollIntoView) element.scrollIntoView({ block: 'nearest' });
}

function focusMenuDefault(screen) {
  const preferredIds = {
    'mode-screen': (typeof lastTopMenuCardId === 'string' && lastTopMenuCardId) ? lastTopMenuCardId : 'menu-pick-campaign',
    'campaign-screen': 'campaign-continue-btn',
    'start-screen': 'start-btn',
    'pause-screen': 'resume-btn',
    'death-screen': 'respawn-btn'
  };
  let preferred = preferredIds[screen.id] ? $(preferredIds[screen.id]) : null;
  if (preferred && preferred.disabled && screen.id === 'campaign-screen') {
    preferred = $('campaign-new-btn');
  }
  const controls = menuFocusables(screen);
  focusMenuElement(preferred && controls.includes(preferred) ? preferred : controls[0]);
}

function moveMenuFocus(direction, screen = activeMenuScreen()) {
  const controls = menuFocusables(screen);
  if (!controls.length) return;
  const index = controls.indexOf(document.activeElement);
  const next = index < 0 ? (direction > 0 ? 0 : controls.length - 1) : (index + direction + controls.length) % controls.length;
  focusMenuElement(controls[next]);
}

function adjustMenuControl(direction) {
  const element = document.activeElement;
  if (element && element.tagName === 'SELECT' && element.options.length) {
    element.selectedIndex = (element.selectedIndex + direction + element.options.length) % element.options.length;
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  if (element && element.tagName === 'INPUT' && element.type === 'range') {
    const step = Number.parseFloat(element.step) || 1;
    const min = Number.parseFloat(element.min) || 0;
    const max = Number.parseFloat(element.max) || 100;
    element.value = String(clamp(Number.parseFloat(element.value) + direction * step, min, max));
    element.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  if (element && element.closest) {
    const row = element.closest('.char-selector');
    if (row) {
      const btns = row.querySelectorAll('.mini-btn');
      if (btns.length >= 2) {
        const targetBtn = direction < 0 ? btns[0] : btns[btns.length - 1];
        if (targetBtn && typeof targetBtn.click === 'function') {
          targetBtn.click();
          return true;
        }
      }
    }
  }
  return false;
}

function backOutOfMenu() {
  const screen = activeMenuScreen();
  if (!screen) return false;
  if (pendingControlCapture) {
    pendingControlCapture = null;
    renderControlSettings();
    return true;
  }
  if (screen.id === 'controls-modal') {
    closeControlsModal();
    return true;
  } else if (screen.id === 'world-modal') {
    screen.classList.add('hidden');
  } else if (screen.id === 'char-modal') {
    hideCharacterModal();
  } else if (screen.id === 'session-modal') {
    screen.classList.add('hidden');
  } else if (screen.id === 'rp-menu') {
    toggleRPMenu();
  } else if (screen.id === 'pause-screen') {
    resumeGame();
  } else if (screen.id === 'campaign-screen') {
    if (typeof showModeSelectScreen === 'function') showModeSelectScreen(true, 'campaign');
  } else if (screen.id === 'start-screen') {
    if (typeof showModeSelectScreen === 'function') showModeSelectScreen(true, 'multiplayer');
  } else if (screen.id === 'mode-screen') {
    /* Top-level main menu */
    return false;
  } else if (screen.id === 'death-screen' || screen.id === 'spawn-select') {
    toMenu();
  } else {
    return false;
  }
  G.sound.ui();
  return true;
}

function captureGamepadBinding(gp) {
  if (!pendingControlCapture || pendingControlCapture.device !== 'gamepad') return false;
  const modifier = getGamepadInputValue(gp, { kind: 'button', index: 8 }) > 0.55 ? 8 : undefined;
  for (let i = 0; i < gp.buttons.length; i++) {
    const button = gp.buttons[i];
    if (i !== 8 && button && button.value > 0.72 && !gamepadState.prevButtons[i]) {
      controlBindings[pendingControlCapture.action].pad = modifier === undefined
        ? { kind: 'button', index: i }
        : { kind: 'button', index: i, modifier };
      pendingControlCapture = null;
      saveControlBindings();
      renderControlSettings();
      notify('CONTROLS', 'CONTROLLER INPUT SAVED');
      return true;
    }
  }
  for (let i = 0; i < gp.axes.length; i++) {
    const axis = gp.axes[i];
    if (Math.abs(axis) > 0.65) {
      controlBindings[pendingControlCapture.action].pad = modifier === undefined
        ? { kind: 'axis', index: i, direction: axis < 0 ? -1 : 1 }
        : { kind: 'axis', index: i, direction: axis < 0 ? -1 : 1, modifier };
      pendingControlCapture = null;
      saveControlBindings();
      renderControlSettings();
      notify('CONTROLS', 'CONTROLLER AXIS SAVED');
      return true;
    }
  }
  return false;
}

function updateGamepadMenu(dt, gp, screen = activeMenuScreen()) {
  if (!screen) {
    menuFocusScreen = null;
    return false;
  }
  if (KC.multiplayer) KC.multiplayer.setPushToTalk(false);
  if (pendingControlCapture) {
    if (pendingControlCapture.device === 'gamepad' && captureGamepadBinding(gp)) rememberGamepadInputs(gp);
    else if (pendingControlCapture.device === 'key' && gamepadActionJustPressed('uiBack', gp)) backOutOfMenu();
    return true;
  }
  if (menuFocusScreen !== screen) {
    menuFocusScreen = screen;
    focusMenuDefault(screen);
  }

  /* Customizer extras: LB/L1 & RB/R1 switch tabs, Right Stick rotates 3D character preview */
  if (screen.id === 'char-modal' && gp && gp.buttons) {
    if (typeof screen._cycleTab === 'function') {
      const lbNow = !!(gp.buttons[4] && gp.buttons[4].pressed);
      const rbNow = !!(gp.buttons[5] && gp.buttons[5].pressed);
      const lbPrev = !!(gamepadState.prevButtons && gamepadState.prevButtons[4]);
      const rbPrev = !!(gamepadState.prevButtons && gamepadState.prevButtons[5]);
      if (lbNow && !lbPrev) screen._cycleTab(-1);
      else if (rbNow && !rbPrev) screen._cycleTab(1);
    }
    if (typeof screen._rotatePreview === 'function' && Math.abs(gamepadState.lookX) > 0.05) {
      screen._rotatePreview(gamepadState.lookX * 2.6 * dt);
    }
  }

  const up = gamepadActionPressed('uiUp', gp) || gamepadState.moveY > 0.65;
  const down = gamepadActionPressed('uiDown', gp) || gamepadState.moveY < -0.65;
  const left = gamepadActionPressed('uiLeft', gp) || gamepadState.moveX < -0.65;
  const right = gamepadActionPressed('uiRight', gp) || gamepadState.moveX > 0.65;
  if (!up && !down && !left && !right) {
    menuNavigationRepeat = 0;
  } else {
    menuNavigationRepeat = Math.max(0, menuNavigationRepeat - dt);
    if (menuNavigationRepeat === 0) {
      if (up) {
        moveMenuFocus(-1, screen);
        menuNavigationRepeat = 0.22;
      } else if (down) {
        moveMenuFocus(1, screen);
        menuNavigationRepeat = 0.22;
      } else if (left || right) {
        const direction = left ? -1 : 1;
        if (!adjustMenuControl(direction)) moveMenuFocus(direction, screen);
        menuNavigationRepeat = 0.22;
      }
    }
  }

  if (gamepadActionJustPressed('uiConfirm', gp)) {
    const element = document.activeElement;
    if (element && typeof element.click === 'function') element.click();
  } else if (gamepadActionJustPressed('uiBack', gp) || (screen.id === 'pause-screen' && gamepadActionJustPressed('pause', gp))) {
    backOutOfMenu();
  }
  return true;
}

function pollGamepad(dt) {
  if (!navigator.getGamepads) return;
  let rawGp = null;
  try {
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i].connected) { rawGp = pads[i]; break; }
    }
  } catch (e) { return; }

  const profile = detectGamepadProfile(rawGp);
  let gp = normalizeGamepad(rawGp);

  const wasConnected = state.gamepadConnected;
  const prevProfile = state.gamepadProfile;
  state.gamepadConnected = !!gp;
  if (gp) state.gamepadProfile = profile;
  if (gp && (!wasConnected || prevProfile !== profile)) {
    state.gamepadName = gp.id || (profile === 'playstation' ? 'PLAYSTATION CONTROLLER' : 'XINPUT CONTROLLER');
    notify(profile === 'playstation' ? 'PLAYSTATION' : 'XINPUT', 'CONTROLLER ONLINE');
    if (typeof syncControllerPromptUI === 'function') syncControllerPromptUI();
    updateHUD();
  } else if (!gp && wasConnected) {
    gamepadState.moveX = gamepadState.moveY = gamepadState.lookX = gamepadState.lookY = 0;
    gamepadState.fire = gamepadState.aim = gamepadState.sprint = gamepadState.crouch = gamepadState.jump = false;
    gamepadState.throttle = gamepadState.brake = gamepadState.steer = 0;
    gamepadState.vehAim = gamepadState.vehFire = gamepadState.horn = false;
    gamepadState.lean = 0;
    gamepadState.prevButtons.fill(false);
    gamepadState.prevTouchpad = false;
    gamepadState.previousActions = Object.create(null);
    if (KC.multiplayer) KC.multiplayer.setPushToTalk(false);
    if (typeof syncControllerPromptUI === 'function') syncControllerPromptUI();
    updateHUD();
    return;
  }
  if (!gp) return;

  const action = (name) => gamepadActionValue(name, gp);
  const pressed = (name) => gamepadActionPressed(name, gp);
  const justPressed = (name) => gamepadActionJustPressed(name, gp);

  gamepadState.moveX = action('moveRight') - action('moveLeft');
  gamepadState.moveY = action('moveForward') - action('moveBackward');
  gamepadState.steer = -gamepadState.moveX;
  gamepadState.lookX = action('lookRight') - action('lookLeft');
  gamepadState.lookY = action('lookDown') - action('lookUp');
  gamepadState.throttle = action('throttle');
  gamepadState.brake = action('brake');
  gamepadState.aim = activeVehicle ? pressed('vehicleAim') : pressed('aim');
  gamepadState.fire = activeVehicle ? pressed('vehicleFire') : pressed('fire');
  gamepadState.vehAim = pressed('vehicleAim');
  gamepadState.vehFire = pressed('vehicleFire');
  gamepadState.jump = pressed('jump');
  gamepadState.sprint = pressed('sprint');
  gamepadState.crouch = pressed('crouch');
  gamepadState.horn = pressed('horn');

  const menuScreen = activeMenuScreen();
  const menuVisible = !!menuScreen;
  const curvedPadX = typeof applyAimResponseCurve === 'function' ? applyAimResponseCurve(gamepadState.lookX, player.aimResponseCurve) : gamepadState.lookX;
  const curvedPadY = typeof applyAimResponseCurve === 'function' ? applyAimResponseCurve(gamepadState.lookY, player.aimResponseCurve) : gamepadState.lookY;
  const lookX = curvedPadX + (isControlDown('lookRight') ? 1 : 0) - (isControlDown('lookLeft') ? 1 : 0);
  const lookY = curvedPadY + (isControlDown('lookDown') ? 1 : 0) - (isControlDown('lookUp') ? 1 : 0);
  /* Right stick camera look with CoD Response Curve & Aim Slowdown friction inside target bubble */
  if (G.mode === 'playing' && !menuVisible && (Math.abs(lookX) > 0.001 || Math.abs(lookY) > 0.001)) {
    const isAiming = player.aiming || gamepadState.vehAim || isControlDown(activeVehicle ? 'vehicleAim' : 'aim');
    const slowdown = (!activeVehicle && typeof getCurrentLookSlowdown === 'function')
      ? getCurrentLookSlowdown(curvedPadX, curvedPadY)
      : 1.0;
    const lookSpeed = pointer.sensitivity * 2.55 * (isAiming ? 0.58 : 1.0) * slowdown;
    if (activeVehicle) {
      player.carLookYaw = clamp(player.carLookYaw - lookX * lookSpeed * dt, -2.5, 2.5);
      player.carLookPitch = clamp(player.carLookPitch - lookY * lookSpeed * dt, -0.55, 0.65);
    } else {
      player.yaw -= lookX * lookSpeed * dt;
      player.pitch = clamp(player.pitch - lookY * lookSpeed * dt, -1.38, 1.38);
    }
  }

  if (updateGamepadMenu(dt, gp, menuScreen)) {
    rememberGamepadInputs(gp);
    return;
  }

  if (activeVehicle) {
    gamepadState.lean = 0;
  } else if (gamepadState.aim) {
    gamepadState.lean = (pressed('leanRight') ? 1 : 0) - (pressed('leanLeft') ? 1 : 0);
  } else {
    gamepadState.lean = 0;
    if (justPressed('weapon1')) switchWeapon(0);
    if (justPressed('weapon2')) switchWeapon(1);
  }

  if (G.mode === 'playing') {
    if (justPressed('crouch')) {
      if (activeVehicle && activeVehicle.type !== 'heli' && activeVehicle.type !== 'plane') switchPlayerSeat();
      else if (activeVehicle && hasNativeWeapons(activeVehicle)) switchVehicleWeapon((activeVehicle.weaponIndex || 0) + 1);
      /* else: stance transitions handled by updateStanceHold (hold-to-prone aware) */
    }
    if (justPressed('reload')) {
      if (activeVehicle && canDriverUseVehicleWeapons(activeVehicle)) reloadVehicleWeapon(activeVehicle);
      else startReload();
    }
    if (justPressed('enterVehicle')) {
      if (activeVehicle || nearestCar) handleVehicleKey();
      else interact();
    }
    if (justPressed('interact') && !activeVehicle && !player.aiming) interact();
    if (justPressed('flashlight')) toggleFlashlight();
    if (justPressed('camera')) toggleCameraMode();
    if (justPressed('zoomOut')) {
      if (activeVehicle && hasNativeWeapons(activeVehicle)) switchVehicleWeapon(0);
      else cycleZoom(-1);
    }
    if (justPressed('zoomIn')) {
      if (activeVehicle && hasNativeWeapons(activeVehicle)) switchVehicleWeapon(1);
      else cycleZoom(1);
    }
    if (justPressed('opticCycle')) cycleOptic(1);
    if (justPressed('pause')) pauseGame();
    if (justPressed('voiceMode') && KC.multiplayer) KC.multiplayer.toggleVoiceMode();
    if (justPressed('nightVision')) toggleVisionMode('nvg');
    if (justPressed('thermal')) toggleVisionMode('thermal');
    if (justPressed('weather')) cycleWeather();
    if (justPressed('timeOfDay')) cycleTimeOfDay();
    if (justPressed('roleplayMenu')) toggleRPMenu();
    if (justPressed('callCrew') && activeVehicle) callAllyCrewToVehicle(activeVehicle);
    const touchpadPressed = !!(rawGp && rawGp.buttons && rawGp.buttons[17] && (rawGp.buttons[17].pressed || rawGp.buttons[17].value > 0.55));
    const touchpadJust = touchpadPressed && !gamepadState.prevTouchpad;
    gamepadState.prevTouchpad = touchpadPressed;
    if (justPressed('mapOrMute') || touchpadJust) {
      if (G.gameMode === 'bf') showSpawnSelect((base) => spawnAtBase(base));
      else toggleMute();
    }
    if (KC.multiplayer) KC.multiplayer.setPushToTalk(pressed('voicePushToTalk'));
    if (justPressed('weapon3')) switchWeapon(2);
    if (justPressed('weapon4')) switchWeapon(3);
    if (justPressed('weapon5')) switchWeapon(4);
    if (justPressed('grenade')) throwGrenade();
    if (justPressed('melee')) tryMelee();
    if (justPressed('weaponReady')) toggleWeaponReady();
  }

  rememberGamepadInputs(gp);
}

/* ============================================================
   Player Movement, Shooter Mechanics & 1P/3P Camera
   ============================================================ */
const AIM_ASSIST_PRESETS = {
  standard: { id: 'standard', name: 'STANDARD', bubbleRadius: 1.45, innerRadius: 0.42, maxSlowdown: 0.52, raaStrength: 1.0, maxRaaDeg: 18, maxRange: 200 },
  precision: { id: 'precision', name: 'PRECISION', bubbleRadius: 0.72, innerRadius: 0.34, maxSlowdown: 0.70, raaStrength: 0.12, maxRaaDeg: 4, maxRange: 200 },
  focusing: { id: 'focusing', name: 'FOCUSING', bubbleRadius: 1.08, innerRadius: 0.38, maxSlowdown: 0.80, raaStrength: 0.15, maxRaaDeg: 5, maxRange: 200 },
  off: { id: 'off', name: 'OFF', bubbleRadius: 0, innerRadius: 0, maxSlowdown: 0, raaStrength: 0, maxRaaDeg: 0, maxRange: 0 }
};

const AIM_RESPONSE_CURVES = {
  standard: { id: 'standard', name: 'STANDARD' },
  linear: { id: 'linear', name: 'LINEAR' },
  dynamic: { id: 'dynamic', name: 'DYNAMIC' }
};

const activeSmokeClouds = [];

function applyAimResponseCurve(val, curveId = 'standard') {
  const m = clamp(Math.abs(val || 0), 0, 1);
  if (m === 0) return 0;
  let curved = m;
  if (curveId === 'standard') {
    curved = Math.pow(m, 2.15);
  } else if (curveId === 'dynamic') {
    /* Reverse S-curve: crisp initial micro-corrections, flat steady mid-range, full outer ramp */
    curved = clamp(m + 0.13 * Math.sin(2 * Math.PI * m), 0, 1);
  }
  return Math.sign(val) * curved;
}

function getAimAssistPreset(id = null) {
  if (player && player.aimAssistEnabled === false && !id) return AIM_ASSIST_PRESETS.off;
  const key = id || (player && player.aimAssistPreset) || 'standard';
  return AIM_ASSIST_PRESETS[key] || AIM_ASSIST_PRESETS.standard;
}

function isRayObscuredBySmoke(origin, targetPos, clouds = activeSmokeClouds) {
  if (!clouds || !clouds.length) return false;
  const vx = targetPos.x - origin.x;
  const vy = targetPos.y - origin.y;
  const vz = targetPos.z - origin.z;
  const segLenSq = vx * vx + vy * vy + vz * vz;
  if (segLenSq < 0.001) return false;
  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    if (!c || (c.ttl !== undefined && c.ttl <= 0)) continue;
    const t = clamp(((c.x - origin.x) * vx + ((c.y ?? 1.2) - origin.y) * vy + (c.z - origin.z) * vz) / segLenSq, 0, 1);
    const px = origin.x + vx * t;
    const py = origin.y + vy * t;
    const pz = origin.z + vz * t;
    const r = c.radius || 4.2;
    const dSq = (px - c.x) * (px - c.x) + (py - (c.y ?? 1.2)) * (py - (c.y ?? 1.2)) + (pz - c.z) * (pz - c.z);
    if (dSq <= r * r) return true;
  }
  return false;
}

function evaluateAimAssist({ origin, forward, targets, preset, hasLosFn = null, smokeClouds = activeSmokeClouds }) {
  if (!preset || preset.id === 'off' || preset.bubbleRadius <= 0 || !targets || !targets.length) {
    return { target: null, weight: 0, slowdownMult: 1, dist: 0, perpDist: Infinity, targetYaw: 0, targetPitch: 0 };
  }
  let best = null;
  let bestWeight = -1;
  let bestPerp = Infinity;
  let bestDist = 0;
  let bestYaw = 0;
  let bestPitch = 0;

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!t || t.alive === false) continue;
    const tp = t.group ? t.group.position : t;
    const ty = (tp.y || 0) + (t.crouching ? 0.85 : 1.22);
    const dx = tp.x - origin.x;
    const dy = ty - origin.y;
    const dz = tp.z - origin.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1.0 || d > (preset.maxRange || 200)) continue;
    const ndx = dx / d, ndy = dy / d, ndz = dz / d;
    const dot = clamp(forward.x * ndx + forward.y * ndy + forward.z * ndz, -1, 1);
    if (dot <= 0.25) continue;
    const angle = Math.acos(dot);
    const perpDist = d * Math.sin(angle);
    if (perpDist > preset.bubbleRadius) continue;

    const targetPos = { x: tp.x, y: ty, z: tp.z };
    if (isRayObscuredBySmoke(origin, targetPos, smokeClouds)) continue;
    if (hasLosFn && !hasLosFn(origin, targetPos)) continue;

    const edgeT = clamp((perpDist - preset.innerRadius) / Math.max(0.01, preset.bubbleRadius - preset.innerRadius), 0, 1);
    const weight = 1 - edgeT * edgeT * (3 - 2 * edgeT);
    if (weight > bestWeight || (Math.abs(weight - bestWeight) < 1e-4 && perpDist < bestPerp)) {
      best = t;
      bestWeight = weight;
      bestPerp = perpDist;
      bestDist = d;
      bestYaw = Math.atan2(-ndx, -ndz);
      bestPitch = Math.asin(clamp(ndy, -1, 1));
    }
  }

  if (!best) return { target: null, weight: 0, slowdownMult: 1, dist: 0, perpDist: Infinity, targetYaw: 0, targetPitch: 0 };
  const slowdownMult = clamp(1 - preset.maxSlowdown * bestWeight, 0.15, 1.0);
  return {
    target: best,
    weight: bestWeight,
    slowdownMult,
    dist: bestDist,
    perpDist: bestPerp,
    targetYaw: bestYaw,
    targetPitch: bestPitch
  };
}

function getAimAssistTargets() {
  const list = thugs.concat(cops.filter((c) => G.gameMode !== 'bf'));
  if (G.gameMode === 'bf' && KC.multiplayer && KC.multiplayer.peers) {
    for (const peer of KC.multiplayer.peers.values()) {
      if (peer && peer.team !== PLAYER_TEAM) {
        list.push({ alive: true, crouching: !!peer.crouching, group: { position: { x: peer.x, y: peer.y || 0, z: peer.z } } });
      }
    }
  }
  return list;
}

function getCurrentLookSlowdown(stickX, stickY) {
  if (G.mode !== 'playing' || activeVehicle) return 1.0;
  if (Math.hypot(stickX || 0, stickY || 0) <= 0.001) return 1.0;
  const preset = getAimAssistPreset();
  if (preset.id === 'off' || typeof camera === 'undefined' || !camera) return 1.0;
  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd);
  const losCheck = typeof hasLineOfSight === 'function'
    ? (o, tp) => hasLineOfSight(o, new THREE.Vector3(tp.x, tp.y, tp.z))
    : null;
  const ev = evaluateAimAssist({
    origin: camera.position,
    forward: fwd,
    targets: getAimAssistTargets(),
    preset,
    hasLosFn: losCheck
  });
  return ev.slowdownMult;
}

function applyAimAssist(dt) {
  if (G.mode !== 'playing' || activeVehicle) return;
  const preset = getAimAssistPreset();
  if (preset.id === 'off' || preset.raaStrength <= 0) return;

  /* CoD Rotational Aim Assist triggers ONLY when left stick movement is active past deadzone */
  const leftMag = clamp(Math.hypot(gamepadState.moveX || 0, gamepadState.moveY || 0), 0, 1);
  if (leftMag <= 0.01) return;

  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd);
  const ev = evaluateAimAssist({
    origin: camera.position,
    forward: fwd,
    targets: getAimAssistTargets(),
    preset,
    hasLosFn: (o, tp) => hasLineOfSight(o, new THREE.Vector3(tp.x, tp.y, tp.z))
  });
  if (!ev.target) return;

  const rangeScale = ev.dist <= 80 ? 1.0 : clamp(1 - (ev.dist - 80) / 150, 0.25, 1.0);
  const maxStepRad = (preset.maxRaaDeg * Math.PI / 180) * rangeScale * preset.raaStrength * ev.weight;
  let yawDiff = Math.atan2(Math.sin(ev.targetYaw - player.yaw), Math.cos(ev.targetYaw - player.yaw));
  let pitchDiff = ev.targetPitch - player.pitch;

  const stickX = gamepadState.lookX || 0;
  const stickY = gamepadState.lookY || 0;
  const pushingAway = (stickX * yawDiff < -0.02) || (stickY * (-pitchDiff) < -0.02);
  const followAlpha = clamp(1 - Math.exp(-dt * 9.5 * preset.raaStrength * ev.weight * leftMag), 0, 0.28) * (pushingAway ? 0.15 : 1.0);

  const yawStep = clamp(yawDiff * followAlpha, -maxStepRad * dt * 6, maxStepRad * dt * 6);
  const pitchStep = clamp(pitchDiff * followAlpha, -maxStepRad * dt * 4.5, maxStepRad * dt * 4.5);
  player.yaw += yawStep;
  player.pitch = clamp(player.pitch + pitchStep, -1.38, 1.38);
}

function setAimAssistPreset(id) {
  const next = AIM_ASSIST_PRESETS[id] ? id : 'standard';
  player.aimAssistPreset = next;
  player.aimAssistEnabled = next !== 'off';
  writeStore('polygone_aim_preset', next);
  writeStore('poly_aimAssist', player.aimAssistEnabled ? '1' : '0');
  const sel = $('aim-assist-preset');
  if (sel) sel.value = next;
  const btn = $('pause-aimassist-btn');
  if (btn) btn.textContent = 'AIM ASSIST: ' + AIM_ASSIST_PRESETS[next].name;
}

function setAimResponseCurve(id) {
  const next = AIM_RESPONSE_CURVES[id] ? id : 'standard';
  player.aimResponseCurve = next;
  writeStore('polygone_aim_curve', next);
  const sel = $('aim-response-curve');
  if (sel) sel.value = next;
}

function setStickDeadzone(value) {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed)) return;
  player.stickDeadzone = clamp(parsed, 0.01, 0.2);
  writeStore('polygone_stick_deadzone', player.stickDeadzone.toFixed(2));
  const slider = $('stick-deadzone-slider');
  const output = $('stick-deadzone-value');
  if (slider) slider.value = player.stickDeadzone.toFixed(2);
  if (output) output.textContent = player.stickDeadzone.toFixed(2);
}

const PLAYER_SPRINT_SPEED = 9.0;

function updatePlayer(dt) {
  state.damageTimer += dt;
  /* Realistic bleeding trauma & crouch-in-cover bandaging */
  if (state.bleeding > 0 && G.mode === 'playing') {
    state.health -= state.bleeding * dt;
    if (player.crouching && state.damageTimer > 1.2) {
      state.bandageTimer = (state.bandageTimer || 0) + dt;
      if (state.bandageTimer >= 2.2) {
        state.bleeding = 0;
        state.bandageTimer = 0;
        notify('MEDICAL', 'WOUND BANDAGED — BLEEDING STOPPED', 'money');
        G.sound.ui();
      }
    } else {
      state.bandageTimer = 0;
    }
    if (Math.random() < dt * 3) updateHUD();
    if (state.health <= 0) { state.bleeding = 0; die(); return; }
  }
  const bfRules = G.gameMode === 'bf' ? getMpRuleset() : null;
  const maxHp = bfRules ? bfRules.maxHealth : 100;
  const regenDelay = bfRules ? bfRules.regenDelay : ((RP_ROLES[rpRole] && RP_ROLES[rpRole].regenMult > 1) ? 4.0 : 7.0);
  const regenRate = bfRules ? bfRules.regenRate : (5.5 * ((RP_ROLES[rpRole]) ? RP_ROLES[rpRole].regenMult : 1.0));
  if (!(state.bleeding > 0) && state.damageTimer > regenDelay && state.health < maxHp && G.mode === 'playing') {
    state.health = Math.min(maxHp, state.health + regenRate * dt);
    if (Math.random() < dt * 4) updateHUD();
  }
  player.shake *= Math.exp(-dt * 7);
  player.recoilPitch *= Math.exp(-dt * 9);
  player.recoilYaw *= Math.exp(-dt * 9);

  /* Periodic world distance culling */
  cullTimer += dt;
  if (cullTimer >= 0.16 && city && city.updateCulling) {
    cullTimer = 0;
    const cx = activeVehicle ? activeVehicle.x : player.pos.x;
    const cz = activeVehicle ? activeVehicle.z : player.pos.z;
    city.updateCulling(cx, cz);
    /* Chunked city geometry: hide whole blocks that are out of range or outside
       the campaign act's footprint. This is what keeps the 3.2 km map cheap. */
    if (city.updateChunks) city.updateChunks(cx, cz);
  }

  if (activeVehicle) {
    player.climbing = null;
    player.cover = null;
    if (playerRig) playerRig.group.visible = false;
    updateDrivenCar(dt);
    updateCameraCar(dt);
    nearestCar = null;
    return;
  }

  /* Aim Down Sights (ADS) state */
  player.aiming = !player.climbing && !state.reloading && !state.weaponLowered && state.meleeTimer <= 0 && (pointer.aiming || gamepadState.aim || isControlDown(activeVehicle ? 'vehicleAim' : 'aim'));
  const targetAds = player.aiming ? 1 : 0;
  const adsRate = getWeaponAttachments().includes('angled_grip') ? 21 : 15;
  player.adsBlend = lerp(player.adsBlend, targetAds, 1 - Math.exp(-dt * adsRate));

  /* Lean Left / Lean Right: Q/Z = left (-1), E/X = right (+1) */
  const nearInteractable = (state.contract.stage === 'travel' && state.contract.marker && contractDistance() < 7) || !!findNearestShop() || !!findNearestVendorCart() || !!findNearestInteriorDoor();
  const leanLeftKey = isControlDown('leanLeft');
  const leanRightKey = isControlDown('leanRight') && (!nearInteractable || player.aiming);
  const desiredLean = clamp((leanRightKey ? 1 : 0) - (leanLeftKey ? 1 : 0) + gamepadState.lean, -1, 1);

  /* Wall-clip check for leaning */
  let allowedLean = desiredLean;
  if (desiredLean !== 0) {
    const rightX = Math.cos(player.yaw), rightZ = -Math.sin(player.yaw);
    if (collidesCircle(player.pos.x + rightX * desiredLean * 0.45, player.pos.z + rightZ * desiredLean * 0.45, 0.28, false, null, player.pos.y)) {
      allowedLean = 0;
    }
  }
  player.lean = allowedLean;
  player.leanAmount = lerp(player.leanAmount, allowedLean, 1 - Math.exp(-dt * 12));

  /* Stance state machine: tap-toggle crouch, hold-to-prone, hold-from-prone to stand */
  updateStanceHold(dt);

  /* Eye height interpolation for prone / crouch / slide */
  const targetEye = player.slideTimer > 0 ? 0.82 : (player.prone ? 0.46 : (isPlayerTuckedInCover() ? 0.76 : (player.cover ? 1.3 : (player.crouching ? 1.04 : 1.64))));
  player.currentEye = lerp(player.currentEye, targetEye, 1 - Math.exp(-dt * 13));

  const forward = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const right = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  const kbF = (isControlDown('moveForward') ? 1 : 0) - (isControlDown('moveBackward') ? 1 : 0);
  const kbR = (isControlDown('moveRight') ? 1 : 0) - (isControlDown('moveLeft') ? 1 : 0);
  const f = clamp(kbF + gamepadState.moveY, -1, 1);
  const r = clamp(kbR + gamepadState.moveX, -1, 1);
  const inputMag = clamp(Math.hypot(f, r), 0, 1);
  const move = new THREE.Vector3().addScaledVector(forward, f).addScaledVector(right, r);
  const moving = move.lengthSq() > 0.001;
  if (moving) move.normalize();

  const sprint = (isControlDown('sprint') || gamepadState.sprint) && !player.aiming;
  if (sprint && player.crouching && player.slideTimer <= 0 && moving) {
    player.crouching = false;
    player.prone = false;
  }

  if (player.slideTimer > 0) {
    player.slideTimer -= dt;
    const slideSpd = 9.8 * clamp(player.slideTimer / 0.62, 0.3, 1);
    player.vel.x = player.slideDir.x * slideSpd;
    player.vel.z = player.slideDir.z * slideSpd;
  } else if (player.vaultTimer > 0) {
    /* Vault commitment: horizontal carry velocity holds until the obstacle is cleared */
  } else {
    let baseSpeed = 4.6;
    if (sprint) baseSpeed = PLAYER_SPRINT_SPEED;
    else if (player.prone) baseSpeed = 1.1;
    else if (player.crouching) baseSpeed = 2.65;
    else if (player.aiming) baseSpeed = 3.1;
    if (state.streetBoostTimer > 0) {
      state.streetBoostTimer = Math.max(0, state.streetBoostTimer - dt);
      baseSpeed *= 1.22;
    }
    const targetSpeed = moving ? baseSpeed * inputMag : 0;
    const response = 1 - Math.exp(-dt * 11);
    player.vel.x = lerp(player.vel.x, move.x * targetSpeed, response);
    player.vel.z = lerp(player.vel.z, move.z * targetSpeed, response);
    if (!moving) {
      player.vel.x *= 1 - dt * 8;
      player.vel.z *= 1 - dt * 8;
    }
  }

  const wasOnGround = player.onGround;
  const prevVy = player.vy;
  const ladders = city && city.watchtowerLadders ? city.watchtowerLadders : [];
  if (!player.climbing && player.onGround && Math.abs(f) > 0.2 && !state.reloading && state.meleeTimer <= 0) {
    for (const ladder of ladders) {
      const offsetZ = player.pos.z - ladder.z;
      const atBottom = player.pos.y < 0.3 && offsetZ >= 1.85 && offsetZ <= 3.0 && move.z < -0.3;
      const atTop = player.pos.y >= ladder.height - 0.05 && offsetZ >= 1.0 && offsetZ <= 2.1 && move.z > 0.3;
      if (Math.abs(player.pos.x - ladder.x) < 0.65 && (atBottom || atTop)) {
        player.climbing = ladder;
        player.climbDirection = Math.sign(f) * (atBottom ? 1 : -1);
        player.crouching = false;
        player.prone = false;
        player.slideTimer = 0;
        break;
      }
    }
  }
  if (player.climbing) {
    player.cover = null;
    const ladder = player.climbing;
    const climbSpeed = clamp(f * player.climbDirection, -1, 1) * 2.5;
    player.pos.x = ladder.x;
    player.pos.z = ladder.z + 2.3;
    player.pos.y = clamp(player.pos.y + climbSpeed * dt, 0, ladder.height);
    player.vel.set(0, 0, 0);
    player.vy = 0;
    player.onGround = false;
    player.bobPhase += dt * Math.abs(climbSpeed) * 2;
    if ((player.pos.y >= ladder.height && climbSpeed > 0) || (player.pos.y <= 0 && climbSpeed < 0)) {
      const reachedTop = player.pos.y >= ladder.height;
      player.pos.z = ladder.z + (reachedTop ? 1.35 : 3.0);
      player.onGround = true;
      player.climbing = null;
    }
  } else {
    /* Move & resolve against buildings, props, AND vehicle OBBs (feet-clearance lets jump/vault pass over low tops) */
    const standingOnTerrain = player.onGround && player.pos.y <= groundHeightAt(player.pos.x, player.pos.z) + 0.05;
    const desiredX = player.pos.x + player.vel.x * dt;
    const desiredZ = player.pos.z + player.vel.z * dt;
    const resolved = resolveCircleWorld(desiredX, desiredZ, player.radius, true, null, player.pos.y, player.vaultTimer > 0 ? 0.55 : 0.3);
    player.pos.x = resolved.x;
    player.pos.z = resolved.z;
    updatePlayerCover(move, dt);
    if ((isControlDown('jump') || gamepadState.jump) && player.onGround) {
      if (player.crouching) {
        player.crouching = false;
        player.prone = false;
        player.slideTimer = 0;
        player.cover = null;
      } else {
        const vault = findVaultObstacle(forward.x, forward.z);
        if (vault) {
          /* Vault: strong up-and-over impulse carried straight across the low obstacle's near face */
          player.vy = 7.0;
          player.onGround = false;
          player.vaultTimer = 0.62;
          const carry = Math.max(Math.hypot(player.vel.x, player.vel.z), 6.5);
          player.vel.x = vault.dirX * carry;
          player.vel.z = vault.dirZ * carry;
          G.sound.footstep(true);
          triggerGamepadRumble(0.22, 90);
        } else {
          player.vy = 5.4;
          player.onGround = false;
          G.sound.footstep();
        }
      }
    }
    if (player.onGround && standingOnTerrain) player.pos.y = groundHeightAt(player.pos.x, player.pos.z);
    const previousY = player.pos.y;
    player.vy -= 18 * dt;
    player.pos.y += player.vy * dt;
    let floorY = groundHeightAt(player.pos.x, player.pos.z);
    for (const ladder of ladders) {
      if (Math.abs(player.pos.x - ladder.x) <= ladder.halfSize &&
          Math.abs(player.pos.z - ladder.z) <= ladder.halfSize &&
          previousY >= ladder.height - 0.001 && player.pos.y <= ladder.height) {
        floorY = Math.max(floorY, ladder.height);
      }
    }
    if (player.pos.y <= floorY) {
      player.pos.y = floorY;
      player.vy = 0;
      player.onGround = true;
      player.vaultTimer = 0;
      if (!wasOnGround && prevVy < -1.8) {
        player.landingImpact = clamp(Math.abs(prevVy) / 7.5, 0.25, 1.0);
        G.sound.footstep();
      }
    } else {
      player.onGround = false;
    }
  }
  player.landingImpact = (player.landingImpact || 0) * Math.exp(-dt * 9);
  player.vaultTimer = Math.max(0, (player.vaultTimer || 0) - dt);

  /* Track turn rate & local strafe angle for 3rd-person torso lean and leg steering */
  const rawYawDelta = player.yaw - (player.prevYaw ?? player.yaw);
  player.prevYaw = player.yaw;
  player.turnRate = lerp(player.turnRate || 0, clamp(rawYawDelta / Math.max(0.001, dt), -8, 8), 0.3);
  const targetStrafeAngle = moving ? Math.atan2(-r, Math.abs(f) + 0.18) * (f < -0.1 ? -1 : 1) : 0;
  player.strafeAngle = lerp(player.strafeAngle || 0, targetStrafeAngle, 1 - Math.exp(-dt * 12));

  /* Slower, calmer, more realistic walking bob cadence */
  const speed = Math.hypot(player.vel.x, player.vel.z);
  if (speed > 0.35 && player.onGround && player.slideTimer <= 0) {
    player.bobPhase += dt * speed * 0.82;
    const bobAmp = player.aiming ? 0.008 : (player.prone ? 0.009 : (player.crouching ? 0.014 : 0.022));
    player.bob = Math.sin(player.bobPhase) * bobAmp * clamp(speed / 4.8, 0, 1.25);
    player.footstep -= dt;
    if (player.footstep <= 0) {
      G.sound.footstep(sprint);
      player.footstep = sprint ? 0.33 : (player.prone ? 0.66 : (player.crouching ? 0.56 : 0.46));
    }
  } else {
    player.bob *= 1 - dt * 8;
  }

  /* Update 3rd-person player character mesh & strict visibility */
  if (playerRig) {
    const show3P = G.mode === 'playing' && !activeVehicle && player.cameraMode === '3p';
    playerRig.group.visible = show3P;
    if (show3P) {
      playerRig.group.position.set(player.pos.x, player.pos.y + 0.14, player.pos.z);
      playerRig.group.rotation.y = player.yaw;
      const w = getWeaponSpec();
      const recoilKick = clamp(state.recoilPitch / Math.max(0.001, w.recoil), 0, 1.8);
      const reloadProgress = state.reloading ? (1 - clamp(state.reloadTimer / w.reload, 0, 1)) : 0;
      KC.applyCharacterPose(playerRig, {
        dt,
        walkPhase: player.bobPhase * 1.25,
        speedRatio: speed / 4.6,
        strafeAngle: player.strafeAngle,
        turnRate: player.turnRate,
        crouching: player.crouching,
        inCover: !!player.cover,
        prone: player.prone,
        sliding: player.slideTimer > 0,
        vaulting: player.vaultTimer > 0,
        onGround: player.onGround,
        vy: player.vy,
        landingImpact: player.landingImpact,
        lean: player.leanAmount,
        aiming: player.aiming || state.firing || state.muzzleTimer > 0,
        firing: state.muzzleTimer > 0,
        recoilKick,
        reloading: state.reloading,
        reloadProgress,
        weaponIndex: state.weapon,
        pitch: player.pitch,
        flashlightOn: player.flashlightOn,
        climbing: !!player.climbing,
        weaponLowered: state.weaponLowered || !!player.holstered,
        hasWeapon: !player.climbing && !player.holstered,
        meleeSwing: state.meleeTimer > 0 ? Math.sin((1 - state.meleeTimer / 0.6) * Math.PI) : 0
      });
    }
  }

  nearestCar = findNearestCar();
  applyAimAssist(dt);
  updateCameraOnFoot(dt, moving, r);
}

const camRaycaster = new THREE.Raycaster();

function updateCameraOnFoot(dt, moving, strafe) {
  const shake = player.shake;
  const sx = (Math.random() - 0.5) * shake * 0.028;
  const sy = (Math.random() - 0.5) * shake * 0.022;
  const rightX = Math.cos(player.yaw), rightZ = -Math.sin(player.yaw);
  const leanOffset = player.leanAmount * 0.42;

  const pitch = clamp(player.pitch + player.recoilPitch + sy * 0.5, -1.42, 1.42);
  const yaw = player.yaw + player.recoilYaw + sx * 0.5;
  const roll = -strafe * 0.01 - player.leanAmount * 0.14;

  const headX = player.pos.x + rightX * leanOffset + sx;
  const headY = player.pos.y + player.currentEye + player.bob + sy;
  const headZ = player.pos.z + rightZ * leanOffset;

  if (player.cameraMode === '1p') {
    camera.position.set(headX, headY, headZ);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(pitch, yaw, roll);
  } else {
    /* Smooth Spring-Damped 3rd-Person Over-the-Shoulder Tactical Camera */
    camera.rotation.order = 'YXZ';
    camera.rotation.set(pitch, yaw, roll * 0.45);
    const lookDir = new THREE.Vector3();
    camera.getWorldDirection(lookDir);

    const shoulderSide = player.lean < 0 ? -1 : 1;
    const targetShoulder = shoulderSide * lerp(0.60, 0.50, player.adsBlend);
    player.camShoulder = lerp(player.camShoulder ?? 0.60, targetShoulder, 1 - Math.exp(-dt * 12));
    const desiredArmDist = lerp(2.72, 2.0, player.adsBlend);
    const pivot = new THREE.Vector3(
      player.pos.x + rightX * (player.camShoulder + leanOffset * 0.45),
      headY + 0.14 + player.adsBlend * 0.04,
      player.pos.z + rightZ * (player.camShoulder + leanOffset * 0.45)
    );
    const desiredCam = pivot.clone().addScaledVector(lookDir, -desiredArmDist);

    /* Raycast from pivot to desiredCam against city.rayMeshes with smooth spring recovery */
    let allowedDist = desiredArmDist;
    const backDir = new THREE.Vector3().subVectors(desiredCam, pivot);
    const maxLen = backDir.length();
    if (maxLen > 0.05 && city) {
      camRaycaster.set(pivot, backDir.normalize());
      camRaycaster.far = maxLen;
      const hits = camRaycaster.intersectObjects(city.rayMeshes, false);
      if (hits.length > 0 && hits[0].distance < maxLen) {
        allowedDist = Math.max(0.45, hits[0].distance - 0.24);
      }
    }
    const prevDist = player.camDist ?? desiredArmDist;
    /* Snap inward quickly on wall hit, glide back out smoothly */
    const distRate = allowedDist < prevDist ? 24 : 9;
    player.camDist = lerp(prevDist, allowedDist, 1 - Math.exp(-dt * distRate));
    camera.position.copy(pivot).addScaledVector(lookDir, -player.camDist);
    camera.position.y = Math.max(0.35, camera.position.y);
  }

  /* Dynamic FOV for ADS + per-optic magnification */
  const baseFov = getCameraFov();
  const adsFov = baseFov / getOpticZoom();
  const targetFov = lerp(baseFov, adsFov, player.adsBlend);
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-dt * 12));
    camera.updateProjectionMatrix();
  }
  carLight.intensity = 0;
}

function updateCameraHeli(dt, v) {
  v.group.visible = player.cameraMode === '3p';
  const camYaw = v.heading + player.carLookYaw;
  const camPitch = clamp(player.carLookPitch, -0.65, 0.65);
  const shake = player.shake;
  const sx = (Math.random() - 0.5) * shake * 0.045;
  const sy = (Math.random() - 0.5) * shake * 0.04;
  const sz = (Math.random() - 0.5) * shake * 0.045;
  const shakeAngle = (Math.random() - 0.5) * shake * 0.035;
  const fx = -Math.sin(v.heading), fz = -Math.cos(v.heading);
  if (player.cameraMode === '1p') {
    /* Pilot cockpit seat behind sloped gunship canopy */
    camera.position.set(v.x + fx * 1.65 + sx, v.y + 1.38 + sy, v.z + fz * 1.65 + sz);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(clamp(camPitch + (v.pitch || 0) * 0.75 - 0.04 + shakeAngle, -0.85, 0.85), camYaw + shakeAngle, (v.roll || 0) * 0.65);
  } else {
    /* 3rd-Person Chase Camera behind Helicopter (elevated cleanly so center crosshair clears rotor/tail) */
    const backX = Math.sin(camYaw), backZ = Math.cos(camYaw);
    const dist = 11.4 + clamp(Math.abs(v.speed) / 14, 0, 2.2);
    camera.position.set(v.x + backX * dist + sx, Math.max(1.5, v.y + 5.1 - camPitch * 4.5) + sy, v.z + backZ * dist + sz);
    camera.lookAt(v.x - backX * 14.0, v.y + 2.1 + camPitch * 9.0, v.z - backZ * 14.0);
    camera.rotation.order = 'YXZ';
    camera.rotation.x += shakeAngle;
    camera.rotation.y += shakeAngle;
  }
  const opticZoom = (pointer.aiming || gamepadState.vehAim || isControlDown('vehicleAim')) ? 0.58 : 1.0;
  const targetFov = getCameraFov(player.cameraMode === '3p' ? 78 : 76) * opticZoom;
  if (Math.abs(camera.fov - targetFov) > 0.05) { camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-dt * 9)); camera.updateProjectionMatrix(); }
  carLight.intensity = 0;
}
function updateCameraPlane(dt, v) {
  v.group.visible = player.cameraMode === '3p';
  const camYaw = v.heading + player.carLookYaw;
  const camPitch = clamp((v.pitch || 0) + player.carLookPitch, -0.9, 0.9);
  const shake = player.shake;
  const sx = (Math.random() - 0.5) * shake * 0.045;
  const sy = (Math.random() - 0.5) * shake * 0.04;
  const sz = (Math.random() - 0.5) * shake * 0.045;
  const shakeAngle = (Math.random() - 0.5) * shake * 0.035;
  const fx = -Math.sin(v.heading), fz = -Math.cos(v.heading);
  if (player.cameraMode === '1p') {
    /* Fighter pilot bubble canopy eye level */
    camera.position.set(v.x + fx * 1.15 + sx, v.y + 1.72 + sy, v.z + fz * 1.15 + sz);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(camPitch + shakeAngle, camYaw + shakeAngle, (v.roll || 0) * 0.85);
  } else {
    /* 3rd-Person Fighter Chase Camera (elevated over tail for crisp forward gunnery) */
    const backX = Math.sin(camYaw), backZ = Math.cos(camYaw);
    const dist = 13.8 + clamp(v.speed / 16, 0, 3.2);
    camera.position.set(v.x + backX * dist + sx, Math.max(2.0, v.y + 5.2 - (v.pitch || 0) * 5.0) + sy, v.z + backZ * dist + sz);
    camera.lookAt(v.x - backX * 18.0, v.y + 2.2 + (v.pitch || 0) * 14.0, v.z - backZ * 18.0);
    camera.rotation.order = 'YXZ';
    camera.rotation.x += shakeAngle;
    camera.rotation.y += shakeAngle;
  }
  const opticZoom = (pointer.aiming || gamepadState.vehAim || isControlDown('vehicleAim')) ? 0.58 : 1.0;
  const targetFov = getCameraFov(player.cameraMode === '3p' ? 80 : 75) * opticZoom;
  if (Math.abs(camera.fov - targetFov) > 0.05) { camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-dt * 9)); camera.updateProjectionMatrix(); }
  carLight.intensity = 0;
}
function updateCameraBoat(dt, v) {
  v.group.visible = player.cameraMode === '3p';
  const camYaw = v.heading + player.carLookYaw;
  const camPitch = clamp(player.carLookPitch, -0.45, 0.45);
  const shake = player.shake;
  const sx = (Math.random() - 0.5) * shake * 0.045;
  const sy = (Math.random() - 0.5) * shake * 0.04;
  const sz = (Math.random() - 0.5) * shake * 0.045;
  const shakeAngle = (Math.random() - 0.5) * shake * 0.035;
  const fx = -Math.sin(v.heading), fz = -Math.cos(v.heading);
  if (player.cameraMode === '1p') {
    /* Patrol Gunboat armored wheelhouse bridge */
    camera.position.set(v.x + fx * 0.45 + sx, v.y + 1.92 + sy, v.z + fz * 0.45 + sz);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(camPitch + (v.pitch || 0) + shakeAngle, camYaw + shakeAngle, (v.roll || 0) * 0.45);
  } else {
    const backX = Math.sin(camYaw), backZ = Math.cos(camYaw);
    const dist = 9.5;
    camera.position.set(v.x + backX * dist + sx, v.y + 4.35 + sy, v.z + backZ * dist + sz);
    camera.lookAt(v.x - backX * 12.0, v.y + 1.85 + camPitch * 8.0, v.z - backZ * 12.0);
    camera.rotation.order = 'YXZ';
    camera.rotation.x += shakeAngle;
    camera.rotation.y += shakeAngle;
  }
  const opticZoom = (pointer.aiming || gamepadState.vehAim || isControlDown('vehicleAim')) ? 0.62 : 1.0;
  const targetFov = getCameraFov(78) * opticZoom;
  if (Math.abs(camera.fov - targetFov) > 0.05) { camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-dt * 9)); camera.updateProjectionMatrix(); }
  carLight.intensity = 0;
}
function updateCameraCar(dt) {
  if (!activeVehicle) return;
  const v = activeVehicle;
  if (v.type === 'heli') { updateCameraHeli(dt, v); return; }
  if (v.type === 'plane') { updateCameraPlane(dt, v); return; }
  if (v.type === 'boat') { updateCameraBoat(dt, v); return; }
  const car = activeVehicle;
  const isTank = car.style === 'tank';
  const terrainY = groundHeightAt(car.x, car.z);
  car.group.visible = player.cameraMode === '3p' || activeSeat !== 'driver';
  const shake = player.shake;
  const sx = (Math.random() - 0.5) * shake * 0.02;
  const sy = (Math.random() - 0.5) * shake * 0.02;
  const steer = (isControlDown('moveLeft') ? 1 : 0) - (isControlDown('moveRight') ? 1 : 0) + gamepadState.steer;

  const camYaw = car.heading + player.carLookYaw;
  const camPitch = clamp(player.carLookPitch + (Math.random() - 0.5) * shake * 0.02, -0.55, 0.65);

  if (player.cameraMode === '1p') {
    if (activeSeat === 'gunner') {
      const gp = getGunnerSeatWorldPos(car, camYaw);
      camera.position.set(gp.x + sx, gp.y + 1.68 + sy, gp.z);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(camPitch, camYaw, 0);
    } else if (isTank) {
      /* Tank Gunner/Driver Main Turret Optic */
      const ty = car.heading + (car.turretYaw || 0);
      const tfx = -Math.sin(ty), tfz = -Math.cos(ty);
      camera.position.set(car.x + tfx * 1.4 + sx, terrainY + 2.22 + sy, car.z + tfz * 1.4);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(camPitch, camYaw, 0);
    } else {
      const isTall = car.style === 'humvee' || car.style === 'suv' || car.style === 'van' || car.style === 'armored';
      const eyeY = isTall ? 1.56 : 1.32;
      const offset = new THREE.Vector3(-0.28, eyeY, -0.18).applyAxisAngle(new THREE.Vector3(0, 1, 0), car.heading);
      camera.position.set(car.x + offset.x + sx, terrainY + eyeY + sy, car.z + offset.z);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(camPitch, camYaw, -steer * 0.016 * clamp(Math.abs(car.speed) / 10, 0, 1));
    }
  } else {
    /* 3rd-Person Chase Camera behind vehicle (elevated above roof/turret for crisp aiming) */
    const backX = Math.sin(camYaw), backZ = Math.cos(camYaw);
    const dist = (isTank ? 9.2 : 6.5) + clamp(Math.abs(car.speed) / 12, 0, 1.5);
    const camY = isTank ? 4.25 : 3.05;
    camera.position.set(car.x + backX * dist + sx, terrainY + camY + sy, car.z + backZ * dist);
    camera.lookAt(car.x - backX * 14.0, terrainY + (isTank ? 2.4 : 1.85) + camPitch * 8.5, car.z - backZ * 14.0);
    camera.rotation.order = 'YXZ';
  }

  const vehicleAiming = pointer.aiming || gamepadState.vehAim || isControlDown('vehicleAim');
  const opticZoom = (vehicleAiming && hasNativeWeapons(car)) ? 0.62 : (vehicleAiming ? 0.78 : 1.0);
  const targetFov = getCameraFov(80) * opticZoom;
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-dt * 9));
    camera.updateProjectionMatrix();
  }
  const fx = -Math.sin(car.heading), fz = -Math.cos(car.heading);
  carLight.position.set(car.x + fx * 1.8, terrainY + 0.95, car.z + fz * 1.8);
  carLight.target.position.set(car.x + fx * 42, terrainY + 0.1, car.z + fz * 42);
  carLight.target.updateMatrixWorld();
  carLight.intensity = VEHICLE_HEADLIGHT_INTENSITY;
}

/* Real downtown centre the menu camera orbits; falls back to the origin. */
/* ============================================================
   Cutscene camera
   Story beats need more than a static viewpoint, so acts drive a
   small keyframed camera: position + look target, eased over time,
   with letterbox bars and the HUD suppressed.
   ============================================================ */
const cinematic = {
  active: false,
  bar: 0,
  target: 0,
  shot: null,
  time: 0,
  duration: 0,
  onDone: null,
  savedMode: null,
  shake: 0
};

let cinematicBars = null;
function ensureCinematicBars() {
  if (cinematicBars && cinematicBars.isConnected) return cinematicBars;
  cinematicBars = document.createElement('div');
  cinematicBars.id = 'cinematic-bars';
  cinematicBars.innerHTML = '<div class="cinema-bar cinema-bar-top"></div><div class="cinema-bar cinema-bar-bottom"></div>';
  document.body.appendChild(cinematicBars);
  return cinematicBars;
}

/* Play a camera move. shot = { from:{x,y,z,lookX,lookY,lookZ}, to:{...}, duration, shake } */
function playCinematicShot(shot) {
  cinematic.active = true;
  cinematic.shot = shot;
  cinematic.time = 0;
  cinematic.duration = Math.max(0.2, shot.duration || 3);
  cinematic.target = 1;
  cinematic.onDone = shot.onDone || null;
  cinematic.savedMode = G.mode;
  cinematic.shake = shot.shake || 0;
  ensureCinematicBars();
  $('hud').classList.add('hidden');
  $('pointer-hint').classList.add('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  if (G.mode !== 'playing' && G.mode !== 'deploying') G.mode = 'playing';
}

function stopCinematic() {
  cinematic.active = false;
  cinematic.shot = null;
  cinematic.target = 0;
  if (cinematicBars) cinematicBars.classList.remove('on');
  $('hud').classList.remove('hidden');
}

function updateCinematic(dt) {
  /* Letterbox bars ease in and out with the shot. */
  cinematic.bar = lerp(cinematic.bar, cinematic.target, 1 - Math.exp(-dt * 8));
  if (cinematicBars) {
    cinematicBars.classList.toggle('on', cinematic.bar > 0.01);
    cinematicBars.style.setProperty('--bar', cinematic.bar.toFixed(3));
  }
  const shot = cinematic.shot;
  if (!cinematic.active || !shot) return false;
  /* Authoritative while a shot plays: nothing else may reveal the HUD. */
  const hud = $('hud');
  if (hud && !hud.classList.contains('hidden')) hud.classList.add('hidden');

  cinematic.time += dt;
  const t = clamp(cinematic.time / cinematic.duration, 0, 1);
  /* Smoothstep so moves feel authored rather than linear. */
  const e = t * t * (3 - 2 * t);
  const a = shot.from, b = shot.to || shot.from;
  const px = lerp(a.x, b.x, e) + (cinematic.shake ? rand(-cinematic.shake, cinematic.shake) : 0);
  const py = lerp(a.y, b.y, e) + (cinematic.shake ? rand(-cinematic.shake, cinematic.shake) : 0);
  const pz = lerp(a.z, b.z, e);
  camera.position.set(px, py, pz);
  camera.lookAt(lerp(a.lookX, b.lookX, e), lerp(a.lookY, b.lookY, e), lerp(a.lookZ, b.lookZ, e));
  camera.rotation.order = 'YXZ';
  if (shot.fov && camera.fov !== shot.fov) {
    camera.fov = shot.fov;
    camera.updateProjectionMatrix();
  }
  carLight.intensity = 0;

  if (t >= 1) {
    cinematic.active = false;
    cinematic.shot = null;
    const done = cinematic.onDone;
    cinematic.onDone = null;
    if (done) done();
    else stopCinematic();
  }
  return true;
}

const POLY_CITY_HUB = { x: 0, z: -30 };

function updateMenuCamera(dt) {
  menuTime += dt;
  if (city && city.mapData && city.mapData.real) {
    /* Orbit the real downtown skyline: slow drift over the Power & Light core,
       with the Missouri riverfront on the far side. */
    const a = 1.9 + Math.sin(menuTime * 0.032) * 0.22;
    const r = 190;
    const cx = POLY_CITY_HUB.x, cz = POLY_CITY_HUB.z;
    camera.position.set(cx + Math.cos(a) * r, 74 + Math.sin(menuTime * 0.09) * 3.4, cz + Math.sin(a) * r);
    camera.lookAt(cx, 22, cz);
    camera.rotation.order = 'YXZ';
    if (camera.fov !== 64) {
      camera.fov = 64;
      camera.updateProjectionMatrix();
    }
    carLight.intensity = 0;
    return;
  }
  const a = 0.86 + Math.sin(menuTime * 0.035) * 0.14;
  const r = 112;
  camera.position.set(Math.cos(a) * r, 36 + Math.sin(menuTime * 0.11) * 1.6, Math.sin(a) * r);
  camera.lookAt(-10, 11, -25);
  camera.rotation.order = 'YXZ';
  if (camera.fov !== 62) {
    camera.fov = 62;
    camera.updateProjectionMatrix();
  }
  carLight.intensity = 0;
}

/* ============================================================
   HUD, Notifications, Extended Minimap
   ============================================================ */
function formatClock(minutes) {
  const total = Math.floor(minutes) % 1440;
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

function updateClock() {
  const el = $('clock');
  if (!el) return;
  const h = Math.floor(state.timeMinutes / 60) % 24;
  const period = h >= 6 && h < 18 ? 'DAY' : (h >= 18 && h < 21 ? 'DUSK' : 'NIGHT');
  el.textContent = formatClock(state.timeMinutes) + ' · ' + period + ' · ' + state.weather;
}

function areaNameAt(x, z) {
  if (!city || !city.mapData) return 'CITY CENTER';
  let bestLandmark = null;
  let bestLandmarkD = 30;
  for (const l of Object.values(city.landmarks)) {
    if (!l.marker) continue;
    const dd = dist2(x, z, l.marker.x, l.marker.z);
    if (dd < bestLandmarkD) { bestLandmarkD = dd; bestLandmark = l; }
  }
  if (bestLandmark) return bestLandmark.label || 'CITY CENTER';
  let best = null;
  let bestD = 48;
  for (const d of city.mapData.districts) {
    const dd = dist2(x, z, d.x, d.z);
    if (dd < bestD) { bestD = dd; best = d; }
  }
  return best ? best.name : 'CITY CENTER';
}

function updateArea() {
  if (!city) return;
  const px = activeVehicle ? activeVehicle.x : player.pos.x;
  const pz = activeVehicle ? activeVehicle.z : player.pos.z;
  const name = areaNameAt(px, pz);
  const area = $('area-name');
  const label = $('minimap-label');
  if (area) area.textContent = name;
  if (label) label.textContent = name;
}

let MM_EXTENT = 262;

let minimapBase = null;

function buildMinimap() {
  if (!city || !city.mapData) return;
  const size = 816;
  const s = size / (MM_EXTENT * 2);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  if (city.mapData.mode === 'bf') {
    /* Battlefield Theatre Tactical Minimap Base */
    ctx.fillStyle = city.mapData.bgColor || '#182115';
    ctx.fillRect(0, 0, size, size);
    /* Grid lines */
    ctx.strokeStyle = 'rgba(242,232,213,0.06)';
    ctx.lineWidth = 1;
    for (let g = 0; g <= size; g += size / 8) {
      ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(size, g); ctx.stroke();
    }
    /* Missouri River on West side */
    const riverX = (city.mapData.riverMaxX + MM_EXTENT) * s;
    const beachX = (city.mapData.beachMaxX + MM_EXTENT) * s;
    const waterGrad = ctx.createLinearGradient(0, 0, riverX, 0);
    waterGrad.addColorStop(0, '#071522');
    waterGrad.addColorStop(1, '#10283d');
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, 0, riverX, size);
    ctx.fillStyle = '#474130';
    ctx.fillRect(riverX, 0, beachX - riverX, size);
    ctx.strokeStyle = 'rgba(120,180,220,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(riverX, 0); ctx.lineTo(riverX, size); ctx.stroke();
    /* Paved Roads */
    ctx.strokeStyle = '#3a3d45';
    ctx.lineCap = 'butt';
    for (const r of (city.mapData.roads || [])) {
      ctx.lineWidth = Math.max(3, r.w * s);
      ctx.beginPath();
      ctx.moveTo((r.x1 + MM_EXTENT) * s, (r.z1 + MM_EXTENT) * s);
      ctx.lineTo((r.x2 + MM_EXTENT) * s, (r.z2 + MM_EXTENT) * s);
      ctx.stroke();
    }
    /* Airfield Runway */
    if (city.mapData.runway) {
      const rw = city.mapData.runway;
      const rx = (rw.x - rw.w / 2 + MM_EXTENT) * s;
      const rz = (rw.z - rw.d / 2 + MM_EXTENT) * s;
      ctx.fillStyle = '#2d3138';
      ctx.fillRect(rx, rz, rw.w * s, rw.d * s);
      ctx.strokeStyle = 'rgba(240,235,215,0.45)';
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo((rw.x + MM_EXTENT) * s, rz + 6);
      ctx.lineTo((rw.x + MM_EXTENT) * s, rz + rw.d * s - 6);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    /* Structures / Bunkers / Pier */
    ctx.fillStyle = '#52565e';
    for (const st of (city.mapData.structures || [])) {
      ctx.fillRect((st.x - st.w / 2 + MM_EXTENT) * s, (st.z - st.d / 2 + MM_EXTENT) * s, st.w * s, st.d * s);
    }
    minimapBase = c;
    return;
  }

  if (city.mapData.real) {
    /* Real Downtown Kansas City minimap: streets, parks, blocks and land. */
    ctx.fillStyle = '#0a0b10';
    ctx.fillRect(0, 0, size, size);

    for (const park of (city.mapData.parks || [])) {
      if (!park.points || park.points.length < 3) continue;
      ctx.beginPath();
      park.points.forEach(([x, z], i) => {
        const px = (x + MM_EXTENT) * s, pz = (z + MM_EXTENT) * s;
        i === 0 ? ctx.moveTo(px, pz) : ctx.lineTo(px, pz);
      });
      ctx.closePath();
      ctx.fillStyle = park.kind === 'pitch' ? '#1d2f26' : '#16281a';
      ctx.fill();
    }

    ctx.lineCap = 'butt';
    for (const r of (city.mapData.roads || [])) {
      if (!r.p || r.p.length < 2) continue;
      ctx.strokeStyle = r.w >= 2.6 ? '#3c4049' : '#2a2d35';
      ctx.lineWidth = Math.max(1.6, r.w * s);
      ctx.beginPath();
      r.p.forEach(([x, z], i) => {
        const px = (x + MM_EXTENT) * s, pz = (z + MM_EXTENT) * s;
        i === 0 ? ctx.moveTo(px, pz) : ctx.lineTo(px, pz);
      });
      ctx.stroke();
    }

    for (const b of (city.mapData.buildings || [])) {
      if (Math.abs(b.x) > MM_EXTENT || Math.abs(b.z) > MM_EXTENT) continue;
      const w = Math.max(1.2, b.w * s), d = Math.max(1.2, b.d * s);
      const alpha = Math.min(1, 0.28 + b.h / 40);
      ctx.fillStyle = b.name ? 'rgba(150,168,190,' + alpha.toFixed(2) + ')' : 'rgba(84,92,106,' + alpha.toFixed(2) + ')';
      ctx.fillRect((b.x - b.w / 2 + MM_EXTENT) * s, (b.z - b.d / 2 + MM_EXTENT) * s, w, d);
    }

    minimapBase = c;
    return;
  }

  ctx.fillStyle = '#08080c';
  ctx.fillRect(0, 0, size, size);

  const waterY = (city.mapData.water.maxZ + MM_EXTENT) * s;
  const waterGrad = ctx.createLinearGradient(0, 0, 0, waterY);
  waterGrad.addColorStop(0, '#07131f');
  waterGrad.addColorStop(1, '#0b1c2a');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, 0, size, waterY);
  ctx.strokeStyle = 'rgba(120,170,210,0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, waterY);
  ctx.lineTo(size, waterY);
  ctx.stroke();

  for (const b of city.mapData.blocks) {
    const bx = (b.x + MM_EXTENT) * s;
    const bz = (b.z + MM_EXTENT) * s;
    const bs = 30 * s;
    if (b.park) ctx.fillStyle = '#18271c';
    else if (b.landmark) ctx.fillStyle = '#29242a';
    else ctx.fillStyle = '#1b1b22';
    ctx.fillRect(bx - bs / 2, bz - bs / 2, bs, bs);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx - bs / 2, bz - bs / 2, bs, bs);
  }

  ctx.strokeStyle = '#37363d';
  ctx.lineWidth = 10 * s;
  ctx.lineCap = 'butt';
  for (const line of city.mapData.lines) {
    const p = (line + MM_EXTENT) * s;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  for (const l of Object.values(city.landmarks)) {
    const lx = (l.x + MM_EXTENT) * s;
    const lz = (l.z + MM_EXTENT) * s;
    ctx.fillStyle = 'rgba(255,177,59,0.78)';
    ctx.fillRect(lx - 3, lz - 3, 6, 6);
  }

  minimapBase = c;
}

function drawMinimap() {
  if (!minimapBase || !city) return;
  const canvas = $('minimap');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const cx = size / 2;
  const cy = size / 2;
  const radius = size / 2 - 3;
  const viewScale = G.gameMode === 'bf' ? 1.55 : 2.65;
  const px = activeVehicle ? activeVehicle.x : player.pos.x;
  const pz = activeVehicle ? activeVehicle.z : player.pos.z;
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#07070b';
  ctx.fillRect(0, 0, size, size);

  const drawSize = MM_EXTENT * 2 * viewScale;
  const left = cx - (px + MM_EXTENT) * viewScale;
  const top = cy - (pz + MM_EXTENT) * viewScale;
  ctx.drawImage(minimapBase, 0, 0, minimapBase.width, minimapBase.height, left, top, drawSize, drawSize);

  /* Battlefield Live Sector, Mode & EW Overlays on Minimap */
  const ewJammed = G.gameMode === 'bf' && mpMatch.ew && mpMatch.ew.active;
  if (G.gameMode === 'bf') {
    if (mpMatch.mode === 'conquest') {
      for (const z of bfZones) {
        const zx = cx + (z.x - px) * viewScale;
        const zz = cy + (z.z - pz) * viewScale;
        const zr = z.radius * viewScale;
        const playerColor = PLAYER_TEAM === 'blue' ? '#4a90d9' : '#d94a4a';
        const enemyColor = PLAYER_TEAM === 'blue' ? '#d94a4a' : '#4a90d9';
        const col = z.owner === 'player' ? playerColor : z.owner === 'enemy' ? enemyColor : '#9aa4b2';
        ctx.beginPath();
        ctx.arc(zx, zz, zr, 0, Math.PI * 2);
        ctx.fillStyle = z.owner === 'player' ? 'rgba(74,144,217,0.22)' : z.owner === 'enemy' ? 'rgba(217,74,74,0.22)' : 'rgba(160,170,185,0.16)';
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(z.code || z.name[0], zx, zz);
      }
    }
    for (const a of allies) {
      if (!a.alive) continue;
      if (ewJammed && Math.hypot(a.group.position.x - px, a.group.position.z - pz) > 24) continue;
      const ax = cx + (a.group.position.x - px) * viewScale;
      const az = cy + (a.group.position.z - pz) * viewScale;
      ctx.fillStyle = '#65b8ff';
      ctx.beginPath(); ctx.arc(ax, az, 3.2, 0, Math.PI * 2); ctx.fill();
    }
  }

  const vignette = ctx.createRadialGradient(cx, cy, radius * 0.38, cx, cy, radius);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(0.78, 'rgba(0,0,0,0.16)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.62)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, size, size);

  const yaw = activeVehicle ? activeVehicle.heading + player.carLookYaw : player.yaw;
  const ang = Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, 43, ang - 0.56, ang + 0.56);
  ctx.closePath();
  ctx.fillStyle = 'rgba(242,232,213,0.08)';
  ctx.fill();

  function blip(x, z, color, dotSize, shape) {
    let dx = (x - px) * viewScale;
    let dz = (z - pz) * viewScale;
    const d = Math.hypot(dx, dz);
    const max = radius - 12;
    let edge = false;
    if (d > max) {
      dx = (dx / d) * max;
      dz = (dz / d) * max;
      edge = true;
    }
    const bx = cx + dx;
    const by = cy + dz;
    ctx.save();
    ctx.translate(bx, by);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 7;
    if (shape === 'diamond') {
      ctx.rotate(Math.PI / 4);
      const q = edge ? 4.2 : 5.2;
      ctx.fillRect(-q, -q, q * 2, q * 2);
    } else if (shape === 'square') {
      const q = edge ? 2.4 : dotSize;
      ctx.fillRect(-q, -q, q * 2, q * 2);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, edge ? 2.8 : dotSize, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if (state.contract.stage === 'travel' && state.contract.marker) {
    blip(state.contract.marker.x, state.contract.marker.z, '#ffb13b', 4, 'diamond');
  }
  for (const c of cops) {
    if (!c.alive) continue;
    blip(c.group.position.x, c.group.position.z, '#ff3b3b', 3.2, 'dot');
  }
  for (const t of thugs) {
    if (!t.alive) continue;
    if (ewJammed) continue;
    blip(t.group.position.x, t.group.position.z, '#ff6a4a', 3.2, 'dot');
  }
  if (G.gameMode === 'bf') {
    if (mpMatch.mode === 'ctf') {
      const pf = mpMatch.ctf.playerFlag;
      const ef = mpMatch.ctf.enemyFlag;
      if (pf) {
        blip(pf.homeX, pf.homeZ, '#4a90d9', 3.6, 'square');
        blip(pf.x, pf.z, '#7be0ff', 4.6, 'diamond');
      }
      if (ef) {
        blip(ef.homeX, ef.homeZ, '#d94a4a', 3.6, 'square');
        blip(ef.x, ef.z, '#ff6464', 4.6, 'diamond');
      }
    } else if (mpMatch.mode === 'tdm' && mpMatch.tdm.hvt && mpMatch.tdm.hvt.alive && !ewJammed) {
      blip(mpMatch.tdm.hvt.group.position.x, mpMatch.tdm.hvt.group.position.z, '#ffb13b', 5.0, 'diamond');
    } else if (mpMatch.mode === 'base_defense' && mpMatch.defense.corePos) {
      const cp = mpMatch.defense.corePos;
      const cpx = cx + (cp.x - px) * viewScale;
      const cpz = cy + (cp.z - pz) * viewScale;
      ctx.beginPath();
      ctx.arc(cpx, cpz, 18 * viewScale, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(87,230,194,0.85)';
      ctx.lineWidth = 2;
      ctx.stroke();
      blip(cp.x, cp.z, '#57e6c2', 5.0, 'diamond');
    }
    if (ewJammed && mpMatch.ew.jammerPos) {
      const jp = mpMatch.ew.jammerPos;
      const jx = cx + (jp.x - px) * viewScale;
      const jz = cy + (jp.z - pz) * viewScale;
      ctx.beginPath();
      ctx.arc(jx, jz, 26, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,64,64,0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,80,80,0.75)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
      blip(jp.x, jp.z, '#ff4d4d', 4.8, 'diamond');
    }
  }
  for (const car of cars) {
    if (!car.isPolice || car.controlled) continue;
    blip(car.x, car.z, '#65b8ff', 3, 'square');
  }
  /* Watercraft & Aircraft icons on minimap */
  for (const b of boats) {
    if (b.wrecked || b.controlled) continue;
    blip(b.x, b.z, '#4de2ff', 3.4, 'diamond');
  }
  /* Multiplayer session peers on minimap */
  if (KC.multiplayer) {
    for (const peer of KC.multiplayer.peers.values()) {
      blip(peer.x, peer.z, peer.speaking ? '#57e6c2' : '#9df5c8', 3.6, 'dot');
    }
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ang + Math.PI / 2);
  ctx.fillStyle = '#f2e8d5';
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(6, 7);
  ctx.lineTo(0, 4);
  ctx.lineTo(-6, 7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  if (ewJammed) {
    ctx.fillStyle = 'rgba(18, 8, 12, 0.36)';
    ctx.fillRect(0, 0, size, size);
    const scanOff = Math.floor((performance.now() * 0.08) % 10);
    ctx.fillStyle = 'rgba(255, 72, 72, 0.14)';
    for (let y = scanOff; y < size; y += 10) ctx.fillRect(0, y, size, 2);
    ctx.fillStyle = '#ff6d6d';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('EW BLACKOUT', cx, size - 22);
  }

  ctx.restore();
  ctx.strokeStyle = ewJammed ? 'rgba(255,75,75,0.65)' : 'rgba(242,232,213,0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 1, 0, Math.PI * 2);
  ctx.stroke();
}

function updateSpeedHUD() {
  if (!activeVehicle) return;
  const v = activeVehicle;
  const mph = Math.round(Math.abs(v.speed) * 2.237);
  const speedEl = $('speed');
  const fillEl = $('speed-fill');
  const nameEl = $('vehicle-name');
  if (speedEl) speedEl.textContent = String(mph);
  const barPct = v.type === 'plane'
    ? clamp((v.throttle || 0) * 100, 0, 100)
    : clamp(Math.abs(v.speed) / Math.max(1, v.maxSpeed) * 100, 0, 100);
  if (fillEl) fillEl.style.width = barPct + '%';
  if (nameEl) {
    let label = v.isPolice ? 'POLICE CRUISER' : (v.style === 'tank' ? 'M1A2 ABRAMS MBT' : v.style === 'humvee' ? 'TACTICAL HUMVEE' : v.style === 'armored' ? 'ARMORED APC' : 'VULCAN GT');
    if (v.type === 'heli') label = G.gameMode === 'bf' ? 'AH-64 GUNSHIP' : 'POLICE HELI';
    else if (v.type === 'plane') label = G.gameMode === 'bf' ? 'F-26 SKYHAWK JET' : 'SKYHAWK';
    else if (v.type === 'boat') label = v.boatKind === 'speedboat' ? (G.gameMode === 'bf' ? 'ASSAULT RHIB' : 'RIVER RUNNER') : (G.gameMode === 'bf' ? 'PATROL GUNBOAT' : 'POLICE PATROL BOAT');
    const hullPct = v.maxHp ? Math.max(0, Math.round((v.hp / v.maxHp) * 100)) : 100;
    const armorTag = v.armorTier === 'heavy' ? ' [HEAVY ARMOR]' : v.armorTier === 'armored' ? ' [ARMORED]' : '';
    nameEl.textContent = v.onFire ? (label + ' · ON FIRE! ' + hullPct + '%') : (label + armorTag + ' · HULL ' + hullPct + '%');
  }
  const crewEl = $('vehicle-crew');
  if (crewEl) {
    const gLabel = v.gunner === 'player' ? 'YOU' : (v.gunner ? (v.gunner.name || 'BLUEFOR ALLY') : 'OPEN');
    const pCount = v.passengers ? v.passengers.length : 0;
    const seatStr = activeSeat.toUpperCase();
    crewEl.textContent = 'SEAT: ' + seatStr + (v.hasGunnerSeat ? (' · GUNNER: ' + gLabel) : '') + (pCount ? (' · PASS: ' + pCount) : '') + ' · [Z] CREW';
  }
  const vwBox = $('vehicle-weapons');
  const wList = ensureVehicleWeapons(v);
  const canUseWep = canDriverUseVehicleWeapons(v);
  if (vwBox) {
    vwBox.classList.toggle('hidden', !wList || !canUseWep);
    if (wList && canUseWep) {
      const idx = v.weaponIndex || 0;
      const spec = wList[idx];
      const reloading = v.weaponReload[idx] > 0;
      const vwName = $('vw-name');
      const vwAmmo = $('vw-ammo');
      const vwFill = $('vw-bar-fill');
      if (vwName) vwName.textContent = spec.name;
      if (vwAmmo) vwAmmo.textContent = reloading ? ('REARM ' + Math.ceil(v.weaponReload[idx]) + 'S') : (v.weaponAmmo[idx] + ' / ' + spec.ammoMax);
      if (vwFill) {
        const pct = reloading
          ? clamp((1 - v.weaponReload[idx] / spec.reloadTime) * 100, 0, 100)
          : clamp((v.weaponAmmo[idx] / Math.max(1, spec.ammoMax)) * 100, 0, 100);
        vwFill.style.width = pct + '%';
        vwFill.style.background = reloading ? 'var(--amber)' : (spec.reticle === 'missile' ? '#ffb84d' : 'var(--teal)');
      }
      for (let i = 0; i < 2; i++) {
        const slotEl = $('vw-slot-' + i);
        if (slotEl && wList[i]) {
          slotEl.textContent = wList[i].short;
          slotEl.classList.toggle('active', i === idx);
        }
      }
    }
  }
  const hdg = $('dash-hdg'); const alt = $('dash-alt'); const sp = $('dash-spd');
  if (hdg) hdg.textContent = String(Math.round(((v.heading * 180 / Math.PI) % 360 + 360) % 360));
  if (alt) alt.textContent = String(Math.round(v.y || 0)) + 'm';
  if (sp) sp.textContent = v.type === 'plane' ? ('THR ' + Math.round((v.throttle || 0) * 100) + '%') : String(mph);
  const hint = document.querySelector('#vehicle-hud .vehicle-exit');
  if (hint) {
    if (v.type === 'heli') {
      hint.innerHTML = '<span class="key">W/S</span> THRUST · <span class="key">A/D</span> STRAFE · <span class="key">SPACE/SHIFT</span> ALT · <span class="key">1/2</span> WEAPON · <span class="key">LMB</span> FIRE · <span class="key">RMB</span> OPTIC · <span class="key">F</span> EXIT';
    } else if (v.type === 'plane') {
      hint.innerHTML = '<span class="key">W/S</span> THROTTLE · <span class="key">MOUSE/AD</span> FLIGHT · <span class="key">1/2</span> WEAPON · <span class="key">LMB</span> FIRE · <span class="key">RMB</span> OPTIC · <span class="key">F</span> EXIT';
    } else if (wList) {
      hint.innerHTML = '<span class="key">WASD</span> DRIVE · <span class="key">1/2</span> WEAPON · <span class="key">LMB</span> FIRE · <span class="key">RMB</span> OPTIC · <span class="key">V</span> CAM · <span class="key">F</span> EXIT';
    } else {
      hint.innerHTML = '<span class="key">WASD</span> DRIVE · <span class="key">V</span> CAM · <span class="key">RMB</span> AIM · <span class="key">LMB</span> FIRE · <span class="key">F</span> EXIT';
    }
  }
}

function notify(tag, text, cls = '') {
  const box = $('notifications');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'notification' + (cls ? ' ' + cls : '');
  const tagEl = document.createElement('span');
  tagEl.className = 'note-tag';
  tagEl.textContent = tag;
  const textEl = document.createElement('span');
  textEl.textContent = text;
  el.appendChild(tagEl);
  el.appendChild(textEl);
  box.appendChild(el);
  while (box.children.length > 4) box.removeChild(box.firstChild);
  setTimeout(() => {
    if (el.parentNode) el.parentNode.removeChild(el);
  }, 4300);
}

function showBanner(title, sub) {
  const banner = $('banner');
  if (!banner) return;
  const t = $('banner-title');
  const s = $('banner-sub');
  if (t) t.textContent = title;
  if (s) s.textContent = sub;
  banner.classList.remove('show');
  void banner.offsetWidth;
  banner.classList.add('show');
}

function updateHUD() {
  if (!G.city) return;
  const maxHp = G.gameMode === 'bf' ? getMpRuleset().maxHealth : 100;
  const health = clamp(Math.ceil(state.health), 0, maxHp);
  const armor = clamp(Math.ceil(state.armor), 0, 100);
  const healthFill = $('health-fill');
  const armorFill = $('armor-fill');
  if (healthFill) {
    healthFill.style.width = ((health / Math.max(1, maxHp)) * 100) + '%';
    healthFill.classList.toggle('low', health < maxHp * 0.35);
  }
  if (armorFill) armorFill.style.width = armor + '%';
  if ($('health-num')) $('health-num').textContent = String(health);
  if ($('armor-num')) $('armor-num').textContent = String(armor);
  if ($('cash')) $('cash').textContent = KC.formatMoney(state.cash);

  updateWantedUI();
  updateClock();

  const weapon = getWeaponSpec();
  if ($('weapon-slot')) $('weapon-slot').textContent = weapon.slot;
  if ($('weapon-name')) $('weapon-name').textContent = weapon.name;
  if ($('ammo')) $('ammo').textContent = String(state.ammo[state.weapon]);
  if ($('reserve')) $('reserve').textContent = '∞';
  if ($('weapon-bar-fill')) $('weapon-bar-fill').style.width = clamp(state.ammo[state.weapon] / getMagazineCapacity() * 100, 0, 100) + '%';
  const slotNames = G.gameMode === 'bf'
    ? ['1·M1911', '2·M4A1', '3·AK-47', '4·M24', '5·RPG', '6·MP7', '7·M870', '8·M249', '9·MK14']
    : ['1·PISTOL', '2·CARBINE', '3·SHOTGUN', '4·SNIPER', '5·UZI'];
  for (let i = 0; i < 9; i++) {
    const slot = $('slot-' + (i + 1));
    if (!slot) continue;
    const activeInMode = i < slotNames.length;
    slot.classList.toggle('hidden', !activeInMode);
    slot.classList.toggle('active', activeInMode && state.weapon === i);
    if (activeInMode) slot.textContent = slotNames[i];
  }
  const reloadHint = $('reload-hint');
  if (reloadHint) {
    reloadHint.classList.toggle('reloading', state.reloading);
    reloadHint.textContent = state.reloading ? 'RELOADING...' : 'R // RELOAD · F2 // GUNSMITH';
  }
  const attEl = $('attachments');
  const equipped = getWeaponAttachments();
  if (attEl) {
    let txt = 'ATTACHMENTS: ' + (equipped.length ? equipped.map((a) => (ATTACHMENTS[a] ? ATTACHMENTS[a].name : a)).join(' · ') : 'NONE');
    if (G.gameMode === 'bf') {
      if (state.stoppingPowerAmmo > 0) txt += ' · ⚡ STOPPING POWER x' + state.stoppingPowerAmmo;
      else if (state.stoppingPowerCooldown <= 0) txt += ' · [0] STOPPING POWER READY';
      else txt += ' · SP ' + Math.ceil(state.stoppingPowerCooldown) + 'S';
    }
    attEl.textContent = txt;
  }

  /* Tactical status pills: Stance, Camera, Flashlight, Zoom, XInput */
  const stanceEl = $('hud-stance');
  if (stanceEl) {
    const stanceTxt = player.slideTimer > 0 ? 'SLIDING' : (player.prone ? 'PRONE' : (player.cover ? 'COVER' : (player.crouching ? 'CROUCH' : (player.lean < 0 ? 'LEAN L' : player.lean > 0 ? 'LEAN R' : 'STAND'))));
    stanceEl.textContent = stanceTxt + ' · ' + player.cameraMode.toUpperCase();
  }
  const flashEl = $('hud-flashlight');
  if (flashEl) {
    flashEl.textContent = 'FLASHLIGHT ' + (player.flashlightOn ? 'ON' : 'OFF') + ' [L]';
    flashEl.classList.toggle('active', player.flashlightOn);
  }
  const zoomEl = $('hud-zoom');
  if (zoomEl) {
    const opticNow = getOptic();
    const zVal = opticNow.variable ? getOpticZoom() : opticNow.zoom;
    zoomEl.textContent = (player.aiming ? 'ADS ' : 'ZOOM ') + zVal.toFixed(1) + 'x · ' + opticNow.name + ' [P]';
    zoomEl.classList.toggle('active', player.aiming);
  }
  const visionEl = $('hud-vision');
  if (visionEl) {
    visionEl.classList.toggle('hidden', state.visionMode === 'off');
    visionEl.classList.toggle('active', state.visionMode !== 'off');
    visionEl.textContent = state.visionMode === 'nvg' ? 'NIGHT VISION [I]' : 'THERMAL [O]';
  }
  const padEl = $('hud-gamepad');
  if (padEl) {
    padEl.classList.toggle('hidden', !state.gamepadConnected);
    padEl.textContent = getActiveControllerLayout() === 'playstation' ? '🎮 PLAYSTATION' : '🎮 XINPUT';
  }

  const weaponHud = $('weapon-hud');
  const vehicleHud = $('vehicle-hud');
  if (weaponHud) weaponHud.classList.toggle('hidden', !!activeVehicle);
  if (vehicleHud) vehicleHud.classList.toggle('hidden', !activeVehicle);
  if (activeVehicle) updateSpeedHUD();

  const crosshair = $('crosshair');
  if (crosshair) {
    /* Show personal weapon crosshair on foot AND inside unarmed wheeled vehicles (armed vehicles use #vehicle-reticle).
       Weapons with a real 3D optic keep their reticle in the sight itself, so the floating crosshair is redundant. */
    const sightGroups = G.gameMode === 'bf' ? battlefieldWeaponGroups : weaponGroups;
    const activeSight = sightGroups[state.weapon] && sightGroups[state.weapon].userData.sight;
    const hideCross = (!!activeVehicle && hasNativeWeapons(activeVehicle)) ||
      (G.mode === 'playing' && player.cameraMode === '1p' && player.aiming && weaponHasScope()) ||
      (G.mode === 'playing' && player.cameraMode === '1p' && !activeVehicle && !!activeSight && player.adsBlend > 0.35);
    crosshair.classList.toggle('hidden-cross', hideCross);
    const gap = (player.aiming || pointer.aiming) ? 4 : (player.prone ? 5 : (player.crouching ? 6 : 9));
    crosshair.style.setProperty('--gap', gap + 'px');
  }
  updateVehicleReticle();

  const playing = G.mode === 'playing';
  const missionNear = playing && !activeVehicle && state.contract.stage === 'travel' &&
    !!state.contract.marker && contractDistance() < 7;
  const vendorCart = playing && !activeVehicle && !missionNear && !activeInterior ? findNearestVendorCart() : null;
  const shop = playing && !activeVehicle && !missionNear && !activeInterior ? findNearestShop() : null;
  const door = playing && !activeVehicle && !activeInterior ? findNearestInteriorDoor() : null;
  const carDist = nearestCar ? dist2(player.pos.x, player.pos.z, nearestCar.x, nearestCar.z) : 999;
  const cartDist = vendorCart ? dist2(player.pos.x, player.pos.z, vendorCart.x, vendorCart.z) : 999;
  const shopDist = shop ? dist2(player.pos.x, player.pos.z, shop.x, shop.z) : 999;
  const preferShop = !!shop && shopDist <= carDist && shopDist <= cartDist;
  const preferVendor = !!vendorCart && cartDist <= carDist && !preferShop;
  const carNear = playing && !activeVehicle && !!nearestCar && !preferVendor && !preferShop;
  const missionPrompt = $('mission-prompt');
  const vehiclePrompt = $('vehicle-prompt');
  if (missionPrompt) missionPrompt.classList.toggle('hidden', !missionNear);
  const preferDoor = !!door && !preferShop && !preferVendor && !carNear;
  if (vehiclePrompt) {
    vehiclePrompt.classList.toggle('hidden', !((carNear || preferVendor || preferShop || preferDoor) && !missionNear));
    if (preferDoor) {
      vehiclePrompt.innerHTML = '<span class="key">E</span> ENTER BUILDING';
    } else if (preferShop) {
      vehiclePrompt.innerHTML = '<span class="key">E</span> ' + shop.name + ' (' + shop.type.toUpperCase() + ')';
    } else if (preferVendor) {
      vehiclePrompt.innerHTML = '<span class="key">E</span> ' + vendorCart.name;
    } else if (carNear) {
      const hasTeammateDriver = !!nearestCar.driver && nearestCar.driver !== 'player' && nearestCar.team === PLAYER_TEAM;
      const vLabel = nearestCar.type === 'heli' ? 'HELICOPTER' : nearestCar.type === 'plane' ? 'AIRCRAFT' : nearestCar.type === 'boat' ? (nearestCar.boatKind === 'speedboat' ? 'SPEEDBOAT' : 'PATROL GUNBOAT') : (nearestCar.style === 'tank' ? 'M1A2 TANK' : nearestCar.style === 'humvee' ? 'HUMVEE' : 'VEHICLE');
      const roleLabel = hasTeammateDriver ? ((nearestCar.hasGunnerSeat && !nearestCar.gunner) ? ' AS GUNNER' : ' AS PASSENGER') : '';
      vehiclePrompt.innerHTML = '<span class="key">F</span> ' + (hasTeammateDriver ? 'BOARD ' : 'ENTER ') + vLabel + roleLabel;
    }
  }

  const low = $('low-health');
  if (low) low.classList.toggle('active', playing && health < 35);
  const hint = $('pointer-hint');
  if (hint) hint.classList.toggle('hidden', !playing || pointer.locked || state.gamepadConnected);

  const hud = $('hud');
  if (hud) hud.classList.toggle('hidden', G.mode === 'menu' || G.mode === 'dead' || G.mode === 'deploying');
}

/* ============================================================
   Game Lifecycle
   ============================================================ */
function readStore(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value == null ? fallback : value;
  } catch (err) {
    return fallback;
  }
}

function writeStore(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (err) {}
}

function findSafeSpawn() {
  /* Prefer the map's own authored spawn point (real Downtown KC uses its
     Power & Light plaza), then fall back to scanning outward. */
  const authored = city && city.spawnPoints && city.spawnPoints.player;
  const list = [];
  if (authored && authored.length) {
    for (const p of authored) list.push([p.x, p.z]);
  }
  for (const [dx, dz] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [6, 6], [-6, 6], [6, -6], [-6, -6], [12, 0], [0, 12]]) {
    const base = list[0] || [2, 10];
    list.push([base[0] + dx, base[1] + dz]);
  }
  list.push([2, 10], [0, 17], [-5, 16], [8, 17], [5, 2], [24, 8], [-24, 8], [0, 24]);
  for (const c of list) {
    if (!collidesCircle(c[0], c[1], 0.55)) return { x: c[0], z: c[1] };
  }
  return { x: 2, z: 10 };
}

function resetPlayer(spawn) {
  player.pos.set(spawn.x, groundHeightAt(spawn.x, spawn.z), spawn.z);
  player.vel.set(0, 0, 0);
  player.yaw = -2.35;
  player.pitch = 0;
  player.vy = 0;
  player.climbing = null;
  player.onGround = true;
  player.bob = 0;
  player.bobPhase = 0;
  player.footstep = 0;
  player.shake = 0;
  player.recoilPitch = 0;
  player.recoilYaw = 0;
  player.carLookYaw = 0;
  player.carLookPitch = 0;
  player.crouching = false;
  player.prone = false;
  player.slideTimer = 0;
  player.crouchPrevHeld = false;
  player.crouchHoldT = 0;
  player.crouchHoldUsed = false;
  player.lean = 0;
  player.leanAmount = 0;
  player.aiming = false;
  player.holstered = true;
  state.weaponLowered = true;
  player.adsBlend = 0;
}

function removeCorpses() {
  for (const c of corpses) scene.remove(c.group);
  corpses.length = 0;
}

function clearThugs() {
  for (const t of thugs) {
    removeCharacterTargets(t);
    scene.remove(t.group);
  }
  thugs.length = 0;
}

function resetActors() {
  for (const arr of [peds, cops, thugs]) {
    for (const a of arr) {
      if (a.model) removeCharacterTargets(a);
      scene.remove(a.group);
    }
    arr.length = 0;
  }
  removeCorpses();
  if (G.gameMode !== 'bf') {
    spawnPeds(city && city.mapData && city.mapData.real ? 64 : 82);
    spawnGangsters(8);
  } else {
    spawnBattlefieldEnemies();
  }
  spawnCityPickups();
}

function resetCars() {
  if (activeVehicle) {
    activeVehicle.controlled = false;
    activeVehicle.group.visible = true;
    activeVehicle = null;
  }
  for (const car of cars) { car.group.visible = true; scene.remove(car.group); }
  for (const h of helis) scene.remove(h.group);
  for (const p of planes) scene.remove(p.group);
  for (const b of boats) scene.remove(b.group);
  cars.length = 0;
  helis.length = 0;
  planes.length = 0;
  boats.length = 0;
  carHitMeshes.length = 0;
  spawnCars();
  spawnVehicles();
}

function startGame() {
  if (!city || G.mode === 'starting') return;
  G.mode = 'starting';
  /* Safety net: a session may hand us a map the page has not built yet */
  if (G.gameMode === 'bf' && bfMapId !== currentBfMap().id) applyBfMap(currentBfMap().id);
  G.sound.init();
  G.sound.setMuted(G.muted);
  G.sound.stopEngine();
  G.sound.stopSiren();
  if (document.pointerLockElement) document.exitPointerLock();
  if (activeVehicle) activeVehicle.group.visible = true;
  activeVehicle = null;
  nearestCar = null;
  carLight.intensity = 0;
  pointer.firing = false;
  pointer.aiming = false;
  weaponRoot.visible = false;
  removeContractMarker();
  removeCorpses();
  resetCars();
  resetActors();
  rebuildPlayerRig();

  let spawn = findSafeSpawn();
  if (G.gameMode === 'bf' && city.spawnPoints) {
    prepareBattlefieldTeams();
    spawn = city.spawnPoints.player[0];
  }
  resetPlayer(spawn);
  gameTime = 0;
  menuTime = 0;
  hudTimer = 0;
  minimapTimer = 0;
  areaTimer = 0;
  state.health = 100;
  state.armor = 50;
  state.bleeding = 0;
  state.bandageTimer = 0;
  state.cash = 500;
  state.grenades = 3;
  state.wanted = 0;
  state.evadeTimer = 0;
  state.policeTimer = 1.5;
  state.lastPoliceCar = -99;
  state.weapon = 0;
  state.ammo = WEAPONS.map((w, index) => getMagazineCapacity(index));
  state.fireTimer = 0;
  state.reloading = false;
  state.reloadTimer = 0;
  state.reloadClick = false;
  state.recoilPitch = 0;
  state.recoilYaw = 0;
  state.muzzleTimer = 0;
  state.hornTimer = 0;
  state.kills = 0;
  state.contracts = 0;
  state.damageTimer = 99;
  state.damageFlash = 0;
  state.firing = false;
  state.contract = {
    number: 1,
    reward: 1200,
    stage: G.gameMode === 'bf' ? 'none' : 'travel',
    location: G.gameMode === 'bf' ? '' : 'Kauffman Center',
    marker: null,
    cooldown: 0,
    remaining: 0,
    total: 0
  };

  $('start-screen').classList.add('hidden');
  if ($('campaign-screen')) $('campaign-screen').classList.add('hidden');
  if ($('mode-screen')) $('mode-screen').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  $('death-screen').classList.add('hidden');
  if ($('rp-menu')) $('rp-menu').classList.add('hidden');
  rpMenuOpen = false;
  hideCharacterModal();
  if ($('session-modal')) $('session-modal').classList.add('hidden');
  if ($('world-modal')) $('world-modal').classList.add('hidden');
  $('damage-flash').style.opacity = '0';
  $('low-health').classList.remove('active');

  /* A joining client waits for the host's match settings. */
  applyWorldSettings(null, !KC.multiplayer || KC.multiplayer.sessionHost);

  const mpModeInfo = KC.getMpMode ? KC.getMpMode(G.mpMode) : { name: 'CONQUEST', shortName: 'CONQUEST' };
  const mpMapInfo = KC.getMpMap ? KC.getMpMap(G.gameMode === 'bf' ? (bfMapId || storedBfMapId()) : 'gtb') : { name: 'GTB — URBAN GRID' };

  camera.fov = getCameraFov();
  camera.updateProjectionMatrix();
  if (G.gameMode !== 'bf') {
    applyRPRole(rpRole, true);
    state.ammo = WEAPONS.map((weapon, index) => getMagazineCapacity(index));
    G.mode = 'playing';
    startTravel('Kauffman Center');
    updateWantedUI();
    updateClock();
    updateArea();
    updateHUD();
    drawMinimap();
    updateWeaponView(0);
    updateBattlefieldHUD();
    if (KC.multiplayer) KC.multiplayer.updateSessionUI();
    showBanner(mpModeInfo.name, mpMapInfo.name + ' // ' + (RP_ROLES[rpRole]?.name || 'STREET RUNNER'));
    notify('ROLEPLAY', 'PRESS [H] FOR EMOTES, SUPPLIES & RP ROLES', 'money');
    G.sound.ui();
  } else {
    const bfMap = currentBfMap();
    bfTickets = { player: bfMap.tickets, enemy: bfMap.tickets };
    bfReinforceTimer = 14;
    bfConvoyTimer = 10;
    activeBullets.length = 0;
    state.stoppingPowerAmmo = 0;
    state.stoppingPowerCooldown = 0;
    clearThugs();
    clearAllies();
    resetSquadBoard();
    prepareBattlefieldTeams();
    initMultiplayerModeState();
    if (mpMatch.mode !== 'base_defense') spawnBattlefieldEnemies();
    spawnBattlefieldAllies(10);
    seedNpcVehicleWar();
    G.mode = 'deploying';
    if (document.pointerLockElement) document.exitPointerLock();
    const roleBadge = $('rp-role-badge');
    if (roleBadge) roleBadge.classList.add('hidden');
    updateWantedUI();
    updateClock();
    updateArea();
    updateHUD();
    updateBattlefieldHUD();
    drawMinimap();
    updateWeaponView(0);
    if (KC.multiplayer) KC.multiplayer.updateSessionUI();
    showSpawnSelect((base) => spawnAtBase(base));
    const docLabel = (TACTICAL_DOCTRINES[defaultMapEnemyDoctrine()] && TACTICAL_DOCTRINES[defaultMapEnemyDoctrine()].name) || 'OPFOR';
    showBanner(mpModeInfo.name, bfMap.name + ' · VS ' + docLabel + ' // CHOOSE CLASS');
  }
}

function die() {
  if (G.mode !== 'playing') return;
  G.mode = 'dead';
  state.health = 0;
  state.armor = 0;
  state.firing = false;
  state.reloading = false;
  pointer.firing = false;
  pointer.aiming = false;
  if (document.pointerLockElement) document.exitPointerLock();
  G.sound.stopEngine();
  G.sound.stopSiren();
  if (activeVehicle) {
    activeVehicle.controlled = false;
    activeVehicle.group.visible = true;
    activeVehicle.speed = 0;
    activeVehicle = null;
  }
  carLight.intensity = 0;
  flashLight.intensity = 0;
  weaponRoot.visible = false;
  if (playerRig) playerRig.group.visible = false;
  state.damageFlash = 1;
  $('damage-flash').style.opacity = '1';
  if (G.gameMode === 'bf' && !mpMatch.ended) {
    if (mpMatch.mode === 'ctf' && player.carryingFlag) {
      const f = player.carryingFlag;
      player.carryingFlag = null;
      dropFlagAt(f, player.pos.x, player.pos.z);
    }
    if (mpMatch.mode === 'tdm') {
      mpMatch.scores.enemy = Math.min(mpMatch.targetScore, (mpMatch.scores.enemy || 0) + 1);
    } else if (mpMatch.mode === 'conquest') {
      bfTickets.player = Math.max(0, bfTickets.player - 1);
    }
    updateBattlefieldHUD();
  }
  const dtEl = document.querySelector('.death-title');
  if (dtEl) dtEl.textContent = G.gameMode === 'bf' ? 'KIA' : 'WASTED';

  /* Campaign: show which beat the player rewinds to instead of a free-roam
     money penalty, and never charge for a scripted story death. */
  const campaignDeath = G.missionActive && KC.campaign && KC.campaign.active;
  if (campaignDeath) {
    const cp = latestCampaignCheckpoint();
    const note = document.querySelector('.death-note');
    if (note && cp) {
      note.textContent = 'REWIND TO CHECKPOINT // ' + cp.label;
      note.classList.remove('hidden');
    }
    const respawnLabel = document.querySelector('#respawn-btn .btn-label') || $('respawn-btn');
    if (respawnLabel) respawnLabel.textContent = 'REWIND TO CHECKPOINT';
  }

  const oldBest = state.bestCash || 0;
  const fee = campaignDeath ? 0 : Math.min(100, state.cash);
  state.cash = Math.max(0, state.cash - fee);
  const isBest = state.cash > oldBest;
  state.bestCash = Math.max(oldBest, state.cash);
  writeStore('polygone_best', String(state.bestCash));

  $('death-cash').textContent = KC.formatMoney(state.cash);
  $('death-missions').textContent = String(state.contracts);
  $('death-kills').textContent = String(state.kills);
  $('new-best').classList.toggle('hidden', !isBest);
  $('pointer-hint').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  if ($('rp-menu')) $('rp-menu').classList.add('hidden');
  rpMenuOpen = false;
  $('death-screen').classList.remove('hidden');
  updateHUD();
  G.sound.hurt();
}

function respawn() {
  if (!city || G.mode !== 'dead') return;
  G.sound.init();
  G.sound.setMuted(G.muted);
  /* Campaign acts rewind to their own checkpoint; the free-roam and
     multiplayer spawn paths below are not used mid-story. */
  if (G.missionActive && KC.campaign && KC.campaign.active) {
    if (respawnAtCampaignCheckpoint()) return;
  }
  clearWanted(true);
  if (G.gameMode !== 'bf') clearThugs();
  removeCorpses();
  if (state.contract.stage === 'fight') {
    state.contract.stage = 'travel';
    state.contract.remaining = 0;
    state.contract.total = 0;
    createContractMarker(state.contract.location);
  } else if (state.contract.stage === 'travel' && !contractMarker) {
    createContractMarker(state.contract.location);
  }
  state.health = 100;
  state.armor = 50;
  state.damageTimer = 99;
  state.damageFlash = 0;
  state.wanted = 0;
  state.evadeTimer = 0;
  state.policeTimer = 1.5;
  state.lastPoliceCar = -99;
  state.reloading = false;
  state.fireTimer = 0;
  state.ammo = (G.gameMode === 'bf' ? BF_WEAPONS : WEAPONS).map((weapon, index) => getMagazineCapacity(index));
  state.recoilPitch = 0;
  state.recoilYaw = 0;
  state.muzzleTimer = 0;
  pointer.firing = false;
  pointer.aiming = false;
  $('damage-flash').style.opacity = '0';
  $('low-health').classList.remove('active');
  $('death-screen').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  $('start-screen').classList.add('hidden');
  updateWantedUI();
  updateHUD();
  updateArea();
  drawMinimap();
  updateWeaponView(0);
  if (G.gameMode === 'bf') {
    if (mpMatch.ended) {
      startGame();
      return;
    }
    if (mpMatch.mode === 'conquest' && (bfTickets.player <= 0 || bfTickets.enemy <= 0)) {
      bfTickets = { player: currentBfMap().tickets || 200, enemy: currentBfMap().tickets || 200 };
    }
    G.mode = 'deploying';
    if (document.pointerLockElement) document.exitPointerLock();
    showSpawnSelect((base) => spawnAtBase(base));
    showBanner('REDEPLOY', mpMatch.mode === 'base_defense' ? 'HOLD THE COMMAND CORE' : 'SELECT CONTROLLED SECTOR');
  } else {
    let spawn = findSafeSpawn();
    resetPlayer(spawn);
    G.mode = 'playing';
    updateObjective();
    showBanner('BACK IN THE GAME', 'THE CITY DOES NOT WAIT');
    notify('MEDICAL', 'PATCHED UP // ' + state.contract.location.toUpperCase());
    requestLock();
  }
}

function pauseGame() {
  if (G.mode !== 'playing') return;
  /* Pausing mid-cutscene would break the shot; ignore it until the act resumes. */
  if (cinematic.active) return;
  G.mode = 'paused';
  pointer.firing = false;
  pointer.aiming = false;
  weaponRoot.visible = false;
  if ($('rp-menu')) $('rp-menu').classList.add('hidden');
  rpMenuOpen = false;
  if (document.pointerLockElement) document.exitPointerLock();
  $('pause-cash').textContent = KC.formatMoney(state.cash);
  $('pause-wanted').textContent = state.wanted > 0 ? '★'.repeat(state.wanted) : 'CLEAR';
  syncWorldSettingsUI();
  $('pause-screen').classList.remove('hidden');
  $('pointer-hint').classList.add('hidden');
  G.sound.ui();
}

function resumeGame() {
  if (G.mode !== 'paused') return;
  G.mode = 'playing';
  $('pause-screen').classList.add('hidden');
  hideCharacterModal();
  if ($('session-modal')) $('session-modal').classList.add('hidden');
  if ($('world-modal')) $('world-modal').classList.add('hidden');
  $('pointer-hint').classList.toggle('hidden', pointer.locked);
  G.sound.init();
  G.sound.setMuted(G.muted);
  G.sound.ui();
  updateHUD();
  requestLock();
}

/* ============================================================
   Battlefield Tactical Deployment & Safe Clear Spawning
   ============================================================ */
function getOwnedSpawnBases() {
  if (G.gameMode !== 'bf' || !city) return [];
  const bases = [];
  for (const z of bfZones) {
    if (z.owner === 'player') {
      bases.push(z);
    }
  }
  if (bases.length === 0 && city.spawnPoints && city.spawnPoints.player && city.spawnPoints.player.length) {
    bases.push({ name: 'FOB HQ', code: 'HQ', label: 'ALLIED BASE', x: city.spawnPoints.player[0].x, z: city.spawnPoints.player[0].z, spawnOffsets: [[0, -6], [-8, 0], [8, 0]] });
  }
  return bases;
}

function findClearBaseSpawn(base) {
  const offsets = (base.spawnOffsets && base.spawnOffsets.length)
    ? base.spawnOffsets
    : [[0, -12], [12, 0], [-12, 0], [0, 12], [10, -10], [-10, -10], [10, 10], [-10, 10]];
  for (const [ox, oz] of offsets) {
    const sx = base.x + ox;
    const sz = base.z + oz;
    if (Math.abs(sx) > KC.WORLD_LIMIT - 5 || Math.abs(sz) > KC.WORLD_LIMIT - 5) continue;
    if (!collidesCircle(sx, sz, 0.9, false)) return { x: sx, z: sz };
  }
  for (let r = 8; r <= 60; r += 4) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const sx = base.x + Math.cos(a) * r;
      const sz = base.z + Math.sin(a) * r;
      if (Math.abs(sx) > KC.WORLD_LIMIT - 5 || Math.abs(sz) > KC.WORLD_LIMIT - 5) continue;
      if (collidesCircle(sx, sz, 0.9, false)) continue;
      /* also avoid vehicles */
      let nearVeh = false;
      const allV = cars.concat(helis, planes, boats);
      for (const v of allV) { if (Math.hypot(v.x - sx, v.z - sz) < 4) { nearVeh = true; break; } }
      if (nearVeh) continue;
      return { x: sx, z: sz };
    }
  }
  return { x: base.x, z: base.z };
}

function drawDeployMap() {
  const canvas = $('deploy-map');
  if (!canvas || !minimapBase || !city) return;
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const s = size / (MM_EXTENT * 2);
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(minimapBase, 0, 0, minimapBase.width, minimapBase.height, 0, 0, size, size);

  /* Draw live sectors */
  for (const z of bfZones) {
    const zx = (z.x + MM_EXTENT) * s;
    const zz = (z.z + MM_EXTENT) * s;
    const playerColor = PLAYER_TEAM === 'blue' ? '#4a90d9' : '#d94a4a';
    const enemyColor = PLAYER_TEAM === 'blue' ? '#d94a4a' : '#4a90d9';
    const playerFill = PLAYER_TEAM === 'blue' ? 'rgba(74,144,217,0.34)' : 'rgba(217,74,74,0.28)';
    const enemyFill = PLAYER_TEAM === 'blue' ? 'rgba(217,74,74,0.28)' : 'rgba(74,144,217,0.34)';
    const col = z.owner === 'player' ? playerColor : z.owner === 'enemy' ? enemyColor : '#9aa4b2';
    ctx.beginPath();
    ctx.arc(zx, zz, z.owner === 'player' ? 16 : 12, 0, Math.PI * 2);
    ctx.fillStyle = z.owner === 'player' ? playerFill : z.owner === 'enemy' ? enemyFill : 'rgba(154,164,178,0.20)';
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = z.owner === 'player' ? 2.5 : 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(z.code || z.name[0], zx, zz);
    ctx.font = '600 9px sans-serif';
    ctx.fillStyle = 'rgba(242,232,213,0.85)';
    ctx.fillText(z.name, zx, zz + 21);
  }
}

function updateDeployCamera(dt) {
  deployCamAngle += dt * 0.14;
  const r = Math.min(200, Math.max(120, MM_EXTENT * 0.72));
  camera.position.set(Math.cos(deployCamAngle) * r + 15, Math.min(92, r * 0.45), Math.sin(deployCamAngle) * r);
  camera.lookAt(0, 2, 0);
  camera.rotation.order = 'YXZ';
  if (camera.fov !== 58) {
    camera.fov = 58;
    camera.updateProjectionMatrix();
  }
}

function showSpawnSelect(onChoose) {
  const screen = $('spawn-select');
  const list = $('spawn-list');
  if (!screen || !list) { if (onChoose) onChoose(getOwnedSpawnBases()[0]); return; }
  G.mode = 'deploying';
  if (document.pointerLockElement) document.exitPointerLock();
  $('pointer-hint').classList.add('hidden');
  weaponRoot.visible = false;
  list.innerHTML = '';
  const bases = getOwnedSpawnBases();
  const deployNote = document.querySelector('#spawn-select .overlay-note');
  if (deployNote) {
    const faction = PLAYER_TEAM === 'blue' ? 'BLUEFOR' : 'OPFOR';
    deployNote.textContent = 'Click any ' + faction + ' sector on the tactical map or list to deploy. Press [M] in-game to redeploy.';
  }
  for (const b of bases) {
    const btn = document.createElement('button');
    btn.className = 'btn btn-secondary spawn-btn';
    btn.innerHTML = '<span><strong>[' + (b.code || 'HQ') + '] ' + b.name + '</strong>' + (b.label ? ' · ' + b.label : '') + '</span><span>DEPLOY →</span>';
    btn.addEventListener('click', () => {
      hideSpawnSelect();
      if (onChoose) onChoose(b);
    });
    list.appendChild(btn);
  }
  drawDeployMap();
  const mapCanvas = $('deploy-map');
  if (mapCanvas) {
    mapCanvas.onclick = (e) => {
      const rect = mapCanvas.getBoundingClientRect();
      const mx = (e.clientX - rect.left) * (mapCanvas.width / rect.width);
      const my = (e.clientY - rect.top) * (mapCanvas.height / rect.height);
      const s = mapCanvas.width / (MM_EXTENT * 2);
      for (const b of getOwnedSpawnBases()) {
        const zx = (b.x + MM_EXTENT) * s;
        const zz = (b.z + MM_EXTENT) * s;
        if (Math.hypot(mx - zx, my - zz) < 22) {
          hideSpawnSelect();
          if (onChoose) onChoose(b);
          return;
        }
      }
    };
  }
  screen.classList.remove('hidden');
}

function hideSpawnSelect() {
  const screen = $('spawn-select');
  if (screen) screen.classList.add('hidden');
}

function spawnAtBase(base) {
  if (!base) return;
  const safe = findClearBaseSpawn(base);
  const cls = BF_CLASSES[bfSelectedClass] || BF_CLASSES.assault;
  player.pos.set(safe.x, 0, safe.z);
  player.spawnShield = gameTime + 3.5; /* no spawn-killing: brief deploy protection */
  /* Face toward battle center (0, 0) */
  player.yaw = Math.atan2(safe.x, safe.z);
  player.pitch = 0;
  player.vel.set(0, 0, 0);
  player.vy = 0;
  player.onGround = true;
  state.health = getMpRuleset().maxHealth;
  state.armor = getMpRuleset().startArmor;
  state.stoppingPowerAmmo = 0;
  state.stoppingPowerCooldown = 0;
  state.bleeding = 0;
  state.bandageTimer = 0;
  state.grenades = cls.grenades;
  state.weapon = cls.weapon;
  player.attachments = cls.attachments.slice();
  const classOptic = getWeaponOpticSetting(cls.weapon);
  if (classOptic && OPTICS[classOptic]) player.opticId = classOptic;
  applyWeaponViewCustomization();
  rebuildPlayerRig();
  state.ammo = BF_WEAPONS.map((w, index) => getMagazineCapacity(index));
  state.damageTimer = 99;
  state.damageFlash = 0;
  state.firing = false;
  pointer.firing = false;
  state.reloading = false;
  if (activeVehicle) { activeVehicle.controlled = false; activeVehicle.group.visible = true; activeVehicle = null; }
  G.mode = 'playing';
  $('spawn-select').classList.add('hidden');
  $('start-screen').classList.add('hidden');
  $('death-screen').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  $('damage-flash').style.opacity = '0';
  $('low-health').classList.remove('active');
  const gEl = $('hud-grenades');
  if (gEl) gEl.textContent = 'GRENADE x' + state.grenades + ' [G]';
  camera.fov = getCameraFov();
  camera.updateProjectionMatrix();
  updateHUD();
  updateArea();
  updateClock();
  updateBattlefieldHUD();
  drawMinimap();
  showBanner('DEPLOYED // ' + cls.name, (base.code ? '[' + base.code + '] ' : '') + base.name + ' SECTOR');
  notify('BATTLEFIELD', cls.name + ' DEPLOYED AT ' + base.name, 'money');
  G.sound.ui();
  if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
  requestLock();
}

/* ============================================================
   polyGONE Roleplay Mode: Identity, Emotes & Field Supplies
   ============================================================ */
function applyRPRole(roleId, resetCash = false) {
  const r = RP_ROLES[roleId] || RP_ROLES.runner;
  rpRole = roleId in RP_ROLES ? roleId : 'runner';
  writeStore('poly_rpRole', rpRole);
  if (resetCash) state.cash = r.cash;
  state.armor = Math.max(state.armor, r.armor);
  state.weapon = r.weapon;
  state.grenades = r.grenades;
  player.attachments = r.attachments.slice();
  applyWeaponViewCustomization();
  for (let i = 0; i < Math.min(state.ammo.length, WEAPONS.length); i++) state.ammo[i] = Math.min(state.ammo[i], getMagazineCapacity(i));
  rebuildPlayerRig();
  const badge = $('rp-role-badge');
  if (badge) {
    badge.classList.toggle('hidden', G.gameMode === 'bf');
    badge.textContent = 'ROLE: ' + r.name;
  }
  const gEl = $('hud-grenades');
  if (gEl) gEl.textContent = 'GRENADE x' + state.grenades + ' [G]';
  document.querySelectorAll('.rp-role-opt').forEach((b) => {
    b.classList.toggle('active', b.dataset.role === rpRole);
  });
  updateHUD();
}

function toggleRPMenu() {
  /* The roleplay menu is free-roam only; a scripted act owns the screen. */
  if (G.missionActive) return;
  if (G.gameMode === 'bf') {
    if (G.mode === 'playing') showSpawnSelect((base) => spawnAtBase(base));
    return;
  }
  const el = $('rp-menu');
  if (!el) return;
  if (rpMenuOpen) {
    rpMenuOpen = false;
    el.classList.add('hidden');
    if (G.mode === 'paused') resumeGame();
    else requestLock();
  } else if (G.mode === 'playing') {
    rpMenuOpen = true;
    pointer.firing = false;
    pointer.aiming = false;
    if (document.pointerLockElement) document.exitPointerLock();
    el.classList.remove('hidden');
    G.sound.ui();
  }
}

function performRPAction(act) {
  const r = RP_ROLES[rpRole] || RP_ROLES.runner;
  if (act === 'wave') {
    notify('EMOTE', KC.charConfig.callsign + ' waves hello.', '');
  } else if (act === 'salute') {
    notify('EMOTE', KC.charConfig.callsign + ' snaps a crisp salute.', '');
  } else if (act === 'surrender') {
    notify('EMOTE', KC.charConfig.callsign + ' raises hands in surrender!', '');
    if (state.wanted > 0) { addWanted(0); state.evadeTimer += 3; }
  } else if (act === 'radio') {
    notify('RADIO', '[' + r.name + '] "All units, checking in from ' + ($('area-name')?.textContent || 'KC') + '."', 'money');
  } else if (act === 'medkit') {
    const cost = rpRole === 'medic' ? 50 : 150;
    if (state.cash < cost) { notify('SUPPLY', 'NEED $' + cost + ' FOR MEDKIT', 'danger'); return; }
    state.cash -= cost;
    state.health = Math.min(100, state.health + 55);
    state.bleeding = 0;
    notify('MEDICAL', 'MEDKIT APPLIED (+55 HP · BLEEDING STOPPED)', 'money');
    G.sound.money();
  } else if (act === 'armor') {
    if (state.cash < 200) { notify('SUPPLY', 'NEED $200 FOR KEVLAR VEST', 'danger'); return; }
    state.cash -= 200;
    state.armor = Math.min(100, state.armor + 50);
    notify('TACTICAL', 'KEVLAR PLATE EQUIPPED (+50 ARMOR)', 'money');
    G.sound.money();
  } else if (act === 'ammo') {
    if (state.cash < 100) { notify('SUPPLY', 'NEED $100 FOR AMMO RESUPPLY', 'danger'); return; }
    state.cash -= 100;
    state.ammo = WEAPONS.map((weapon, index) => getMagazineCapacity(index));
    state.grenades = Math.min(5, (state.grenades || 0) + 2);
    notify('SUPPLY', 'MAGAZINES & FRAGS RESTOCKED', 'money');
    G.sound.money();
  } else if (act === 'silencer') {
    if (getWeaponAttachments().includes('silencer')) { notify('TACTICAL', 'SUPPRESSOR ALREADY EQUIPPED'); return; }
    if (state.cash < 250) { notify('SUPPLY', 'NEED $250 FOR SUPPRESSOR', 'danger'); return; }
    state.cash -= 250;
    equipAcquiredAttachment('silencer');
    applyWeaponViewCustomization();
    notify('TACTICAL', 'SUPPRESSOR MOUNTED', 'money');
    G.sound.money();
  } else if (act.startsWith('role_')) {
    const nextRole = act.replace('role_', '');
    applyRPRole(nextRole, false);
    notify('IDENTITY', 'NOW OPERATING AS ' + RP_ROLES[nextRole].name, 'money');
  }
  updateHUD();
  if (rpMenuOpen) {
    rpMenuOpen = false;
    if ($('rp-menu')) $('rp-menu').classList.add('hidden');
    requestLock();
  }
}

function toMenu() {
  if (document.pointerLockElement) document.exitPointerLock();
  if (KC.multiplayer) KC.multiplayer.leaveSession();
  /* Leaving mid-act tears the mission down so nothing keeps ticking in the menu. */
  if (G.missionActive || (KC.campaign && KC.campaign.active)) {
    if (KC.campaignStop) KC.campaignStop();
    if (typeof endMission === 'function') endMission();
    if (typeof clearMissionProps === 'function') clearMissionProps();
    if (typeof despawnGunship === 'function') despawnGunship();
    if (typeof clearInsertionFlights === 'function') clearInsertionFlights();
    if (typeof stopCinematic === 'function') stopCinematic();
    G.missionHasRocket = false;
    G.missionRpg = null;
    G.missionAircraft = null;
    G.missionColumn = null;
  }
  G.mode = 'menu';
  rpMenuOpen = false;
  hideSpawnSelect();
  if ($('rp-menu')) $('rp-menu').classList.add('hidden');
  if ($('bf-hud-bar')) $('bf-hud-bar').classList.add('hidden');
  pointer.firing = false;
  pointer.aiming = false;
  weaponRoot.visible = false;
  if (playerRig) playerRig.group.visible = false;
  if (activeVehicle) {
    activeVehicle.controlled = false;
    activeVehicle.group.visible = true;
    activeVehicle.speed = 0;
    activeVehicle = null;
  }
  carLight.intensity = 0;
  flashLight.intensity = 0;
  G.sound.stopEngine();
  G.sound.stopSiren();
  removeCops();
  clearThugs();
  clearAllies();
  clearMultiplayerModeObjects();
  resetSquadBoard();
  activeBullets.length = 0;
  state.stoppingPowerAmmo = 0;
  state.stoppingPowerCooldown = 0;
  removeContractMarker();
  removeCorpses();
  removePoliceCars();
  updateWantedUI();
  state.damageFlash = 0;
  $('damage-flash').style.opacity = '0';
  $('low-health').classList.remove('active');
  $('hud').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  $('death-screen').classList.add('hidden');
  if ($('mode-screen')) $('mode-screen').classList.add('hidden');
  if ($('campaign-screen')) $('campaign-screen').classList.add('hidden');
  $('start-screen').classList.remove('hidden');
  focusMenuDefault($('start-screen'));
  $('pointer-hint').classList.add('hidden');
  menuTime = 0;
  G.sound.ui();
}

/* ============================================================
   Input & UI Wiring (Keyboard, Mouse, Character & Session Modals)
   ============================================================ */
function requestLock() {
  if (G.mode !== 'playing') return;
  if (document.pointerLockElement === renderer.domElement) return;
  try {
    const result = renderer.domElement.requestPointerLock();
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (err) {}
}

function toggleMute() {
  G.muted = !G.muted;
  G.sound.setMuted(G.muted);
  writeStore('polygone_muted', G.muted ? '1' : '0');
  notify('AUDIO', G.muted ? 'SOUND MUTED' : 'SOUND ONLINE');
}

function handleVehicleKey() {
  if (G.mode !== 'playing') return;
  if (activeVehicle) {
    exitCar();
    return;
  }
  if (activeInterior) return;
  const car = findNearestCar();
  if (car) {
    enterCar(car);
  }
}

function interact() {
  if (G.mode !== 'playing') return;
  if (activeInterior) {
    exitInterior();
    return;
  }
  if (activeVehicle) return;
  if (state.contract.stage === 'travel' && state.contract.marker && contractDistance() < 7) {
    startFight();
    return;
  }
  const door = findNearestInteriorDoor();
  if (door) {
    enterInterior(door);
    return;
  }
  const vendorCart = findNearestVendorCart();
  const shop = findNearestShop();
  const cartD = vendorCart ? dist2(player.pos.x, player.pos.z, vendorCart.x, vendorCart.z) : 999;
  const shopD = shop ? dist2(player.pos.x, player.pos.z, shop.x, shop.z) : 999;
  if (shop && shopD <= cartD) {
    buyShop(shop);
    return;
  }
  if (vendorCart) {
    buyVendorBoost(vendorCart);
    return;
  }
}

let closeCharacterCustomizer = null;
let openGunsmithModal = null;
function hideCharacterModal() {
  if (closeCharacterCustomizer) closeCharacterCustomizer();
  else if ($('char-modal')) $('char-modal').classList.add('hidden');
}

function wireCharacterModal() {
  const modal = $('char-modal');
  if (!modal) return;
  const O = KC.CHAR_OPTIONS;
  const cfg = KC.charConfig;
  const canvas = $('char-preview-canvas');
  const weaponSelect = $('custom-weapon');
  const finishSelect = $('custom-finish');
  const opticSelect = $('custom-optic');
  const statsBox = $('gunsmith-stats');
  const attachmentInputs = Array.from($('custom-attachments').querySelectorAll('input'));
  let tab = 'appearance';
  let previewRenderer = null;
  let previewScene = null;
  let previewCamera = null;
  let previewRig = null;
  let previewAngle = 0.3;
  let returnFocus = null;
  let dragX = null;
  let resumePlayingOnClose = false;

  const selectedWeapon = () => Number(weaponSelect.value) || 0;
  const renderPreview = () => {
    if (previewRenderer && previewScene && previewCamera) previewRenderer.render(previewScene, previewCamera);
  };
  const updatePreview = () => {
    if (!previewScene) return;
    if (previewRig) {
      previewScene.remove(previewRig.group);
      KC.disposeCharacterRig(previewRig);
    }
    previewRig = KC.buildCustomPersonMesh(cfg, { military: G.gameMode === 'bf', preview: true, defaultAttachments: player.attachments });
    previewRig.group.rotation.y = previewAngle;
    previewScene.add(previewRig.group);
    KC.applyCharacterPose(previewRig, { weaponIndex: selectedWeapon(), aiming: tab === 'weapons', hasWeapon: tab === 'weapons' });
    renderPreview();
  };
  const syncAppearance = () => {
    if ($('char-callsign')) $('char-callsign').value = cfg.callsign || 'Rookie';
    if ($('char-skin-val')) $('char-skin-val').textContent = (O.skins[cfg.skinIdx] || O.skins[0]).name;
    if ($('char-hair-val')) $('char-hair-val').textContent = (O.hairStyles.find((h) => h.id === cfg.hairStyle) || O.hairStyles[0]).label;
    if ($('char-haircol-val')) $('char-haircol-val').textContent = (O.hairColors[cfg.hairColorIdx] || O.hairColors[0]).name;
    if ($('char-outfit-val')) $('char-outfit-val').textContent = (O.outfits.find((o) => o.id === cfg.outfit) || O.outfits[0]).label;
    if ($('char-shirt-val')) $('char-shirt-val').textContent = (O.shirtColors[cfg.shirtColorIdx] || O.shirtColors[0]).name;
    if ($('char-accent-val')) $('char-accent-val').textContent = (O.accentColors[cfg.accentColorIdx] || O.accentColors[0]).name;
    if ($('char-pants-val')) $('char-pants-val').textContent = (O.pantsColors[cfg.pantsColorIdx] || O.pantsColors[0]).name;
    if ($('char-acc-val')) $('char-acc-val').textContent = (O.accessories.find((a) => a.id === cfg.accessory) || O.accessories[0]).label;
    $('char-camo-val').textContent = (O.militaryPatterns.find(item => item.id === cfg.militaryPattern) || O.militaryPatterns[0]).label;
    $('military-pattern-row').classList.toggle('hidden', G.gameMode !== 'bf');
    $('char-preview-tag').textContent = cfg.callsign || 'Rookie';
  };
  const renderGunsmithStats = (index, attachments, opticId) => {
    if (!statsBox) return;
    const weapon = (G.gameMode === 'bf' ? BF_WEAPONS : WEAPONS)[index];
    if (!weapon) { statsBox.innerHTML = ''; return; }
    const tiers = Array.isArray(weapon.damageTiers) ? weapon.damageTiers : [[Infinity, weapon.damage || 25]];
    const rMult = getRangeMultiplier(attachments);
    const tierTxt = tiers.map((t, i) => {
      const lim = t[0] === Infinity ? '+' : Math.round(t[0] * rMult) + 'm';
      return (i === 0 ? '0-' + lim : lim) + ': <b>' + t[1] + '</b>';
    }).join(' · ');
    const core = computeWeaponMetrics(weapon, 15, 'upperTorso', 100, attachments, false);
    const hc = computeWeaponMetrics(weapon, 15, 'upperTorso', 30, attachments, false);
    const vel = Math.round(getBulletVelocity(weapon, attachments));
    const cap = getMagazineCapacity(index);
    const penPct = Math.round(Math.min(0.96, (weapon.penetration || 0.5) * (attachments.includes('fmj') ? 1.35 : 1.0)) * 100);
    const opticName = opticId && opticId !== 'default' && OPTICS[opticId] ? OPTICS[opticId].name : 'DEFAULT';
    statsBox.innerHTML =
      '<div><span>DAMAGE TIERS</span><strong>' + tierTxt + '</strong></div>' +
      '<div><span>RPM // VELOCITY</span><strong>' + Math.round(core.rpm) + ' RPM · ' + vel + ' m/s</strong></div>' +
      '<div><span>CORE (100 HP)</span><strong>' + core.stk + ' STK · ' + Math.round(core.ttkBaseMs) + 'ms TTK</strong></div>' +
      '<div><span>HARDCORE / PEN</span><strong>' + hc.stk + ' STK · ' + penPct + '% PEN · ' + cap + ' RDS · ' + opticName + '</strong></div>';
  };
  const syncWeapon = () => {
    const index = selectedWeapon();
    const config = KC.getWeaponCustomization(cfg, G.gameMode, index);
    const attachments = config.attachments === null ? player.attachments : config.attachments;
    const isRpg = G.gameMode === 'bf' && index === 4;
    finishSelect.value = config.finish;
    if (opticSelect) {
      opticSelect.value = config.optic || 'default';
      opticSelect.disabled = isRpg;
    }
    for (const input of attachmentInputs) {
      input.checked = attachments.includes(input.value);
      input.disabled = isRpg;
    }
    $('custom-weapon-help').textContent = isRpg
      ? 'The RPG supports finishes but not attachments or optics.'
      : config.attachments === null
        ? 'Live changes apply immediately in-match. Attachments are free and saved per weapon.'
        : 'Saved custom Gunsmith build — changes apply live to your active weapon.';
    if (!isRpg && (index === 3 || (G.gameMode === 'bf' && index === 8))) {
      $('custom-weapon-help').textContent += ' Precision marksman chassis includes an integrated scope.';
    }
    renderGunsmithStats(index, attachments, config.optic);
  };
  const saveAppearance = () => {
    syncAppearance();
    KC.saveCharConfig(cfg);
    rebuildPlayerRig();
    updatePreview();
  };

  const cycleIdx = (key, len, dir) => {
    cfg[key] = ((Number.isInteger(cfg[key]) ? cfg[key] : 0) + dir + len) % len;
    G.sound.ui();
    saveAppearance();
  };
  const cycleId = (key, arr, dir) => {
    const idx = Math.max(0, arr.findIndex((x) => x.id === cfg[key]));
    cfg[key] = arr[(idx + dir + arr.length) % arr.length].id;
    G.sound.ui();
    saveAppearance();
  };

  const bindBtn = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
  const setTab = (next) => {
    tab = next;
    for (const button of modal.querySelectorAll('[data-custom-tab]')) {
      const active = button.dataset.customTab === tab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    for (const name of ['appearance', 'weapons', 'tag']) $('custom-' + name).classList.toggle('hidden', name !== tab);
    $('char-random-btn').classList.toggle('hidden', tab !== 'appearance');
    updatePreview();
  };
  const open = (initialTab = 'appearance', options = {}) => {
    const inGame = !!options.inGame || G.mode === 'playing';
    resumePlayingOnClose = inGame && G.mode === 'playing';
    if (resumePlayingOnClose) {
      G.mode = 'paused';
      state.firing = false;
      pointer.firing = false;
      pointer.aiming = false;
      player.aiming = false;
      if (document.pointerLockElement) document.exitPointerLock();
      $('pointer-hint').classList.add('hidden');
    }
    returnFocus = resumePlayingOnClose ? null : document.activeElement;
    modal.classList.remove('hidden');
    weaponSelect.replaceChildren();
    (G.gameMode === 'bf' ? BF_WEAPONS : WEAPONS).forEach((weapon, index) => {
      weaponSelect.add(new Option(weapon.name, String(index)));
    });
    weaponSelect.value = String(Math.min(state.weapon, weaponSelect.options.length - 1));
    syncAppearance();
    syncWeapon();
    try {
      previewRenderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true });
      previewRenderer.setPixelRatio(1);
      previewRenderer.setSize(220, 280, false);
      previewScene = new THREE.Scene();
      previewCamera = new THREE.PerspectiveCamera(36, 220 / 280, 0.1, 20);
      previewCamera.position.set(1.7, 1.45, -3.8);
      previewCamera.lookAt(0, 0.95, 0);
      previewScene.add(new THREE.AmbientLight(0xffffff, 0.8));
      const light = new THREE.DirectionalLight(0xffffff, 1.1);
      light.position.set(-2, 4, -3);
      previewScene.add(light);
    } catch (error) {
      console.error('Unable to initialize the character preview:', error);
      notify('CUSTOMIZE', '3D PREVIEW UNAVAILABLE', 'danger');
      if (previewRenderer) previewRenderer.dispose();
      previewRenderer = null;
      previewScene = null;
      previewCamera = null;
    }
    setTab(typeof initialTab === 'string' ? initialTab : 'appearance');
    menuFocusScreen = null;
    focusMenuDefault(modal);
    G.sound.ui();
  };
  openGunsmithModal = () => open('weapons', { inGame: G.mode === 'playing' });
  closeCharacterCustomizer = () => {
    modal.classList.add('hidden');
    if (previewRig) KC.disposeCharacterRig(previewRig);
    previewRig = null;
    if (previewRenderer) {
      previewRenderer.dispose();
    }
    previewRenderer = null;
    previewScene = null;
    previewCamera = null;
    dragX = null;
    if (resumePlayingOnClose) {
      resumePlayingOnClose = false;
      G.mode = 'playing';
      applyWeaponViewCustomization();
      rebuildPlayerRig();
      updateHUD();
      updateWeaponView(0);
      requestLock();
      return;
    }
    if (returnFocus && returnFocus.isConnected) focusMenuElement(returnFocus);
    returnFocus = null;
    menuFocusScreen = null;
  };
  bindBtn('open-char-btn', () => open('appearance'));
  bindBtn('pause-char-btn', () => open('appearance'));
  bindBtn('pause-gunsmith-btn', () => open('weapons'));
  bindBtn('deploy-gunsmith-btn', () => open('weapons'));
  bindBtn('close-char-btn', () => { hideCharacterModal(); G.sound.ui(); });
  modal.querySelectorAll('[data-custom-tab]').forEach(button => button.addEventListener('click', () => {
    setTab(button.dataset.customTab);
    G.sound.ui();
  }));
  KC.WEAPON_FINISHES.forEach(finish => finishSelect.add(new Option(finish.label, finish.id)));
  if (opticSelect && Array.isArray(KC.WEAPON_OPTICS)) {
    opticSelect.replaceChildren();
    KC.WEAPON_OPTICS.forEach(opt => opticSelect.add(new Option(opt.label, opt.id)));
    opticSelect.addEventListener('change', () => {
      const config = KC.getWeaponCustomization(cfg, G.gameMode, selectedWeapon());
      saveWeaponCustomization(selectedWeapon(), { ...config, optic: opticSelect.value });
      syncWeapon();
      updatePreview();
    });
  }
  weaponSelect.addEventListener('change', () => { syncWeapon(); updatePreview(); });
  finishSelect.addEventListener('change', () => {
    const config = KC.getWeaponCustomization(cfg, G.gameMode, selectedWeapon());
    saveWeaponCustomization(selectedWeapon(), { ...config, finish: finishSelect.value });
    syncWeapon();
    updatePreview();
  });
  for (const input of attachmentInputs) input.addEventListener('change', () => {
    const config = KC.getWeaponCustomization(cfg, G.gameMode, selectedWeapon());
    const attachments = attachmentInputs.filter(item => item.checked).map(item => item.value);
    saveWeaponCustomization(selectedWeapon(), { ...config, attachments });
    syncWeapon();
    updatePreview();
  });
  bindBtn('custom-weapon-reset', () => {
    saveWeaponCustomization(selectedWeapon(), { finish: 'default', optic: 'default', attachments: null });
    syncWeapon();
    updatePreview();
    G.sound.ui();
  });
  const rotatePreview = (amount) => {
    previewAngle += amount;
    if (previewRig) previewRig.group.rotation.y = previewAngle;
    renderPreview();
  };
  modal._rotatePreview = rotatePreview;
  modal._cycleTab = (dir) => {
    const order = ['appearance', 'weapons', 'tag'];
    const idx = (Math.max(0, order.indexOf(tab)) + dir + order.length) % order.length;
    setTab(order[idx]);
    G.sound.ui();
  };
  bindBtn('char-rotate-left', () => rotatePreview(-0.3));
  bindBtn('char-rotate-right', () => rotatePreview(0.3));
  canvas.addEventListener('pointerdown', event => { dragX = event.clientX; canvas.setPointerCapture(event.pointerId); });
  canvas.addEventListener('pointermove', event => {
    if (dragX === null) return;
    rotatePreview((event.clientX - dragX) * 0.01);
    dragX = event.clientX;
  });
  canvas.addEventListener('pointerup', () => { dragX = null; });
  canvas.addEventListener('pointercancel', () => { dragX = null; });

  if ($('char-callsign')) {
    $('char-callsign').addEventListener('input', (e) => {
      e.target.value = e.target.value.toUpperCase().slice(0, 14);
      cfg.callsign = e.target.value.trim() || 'Rookie';
      $('char-preview-tag').textContent = cfg.callsign;
      KC.saveCharConfig(cfg);
    });
  }

  bindBtn('skin-prev', () => cycleIdx('skinIdx', O.skins.length, -1));
  bindBtn('skin-next', () => cycleIdx('skinIdx', O.skins.length, 1));
  bindBtn('hair-prev', () => cycleId('hairStyle', O.hairStyles, -1));
  bindBtn('hair-next', () => cycleId('hairStyle', O.hairStyles, 1));
  bindBtn('haircol-prev', () => cycleIdx('hairColorIdx', O.hairColors.length, -1));
  bindBtn('haircol-next', () => cycleIdx('hairColorIdx', O.hairColors.length, 1));
  bindBtn('outfit-prev', () => cycleId('outfit', O.outfits, -1));
  bindBtn('outfit-next', () => cycleId('outfit', O.outfits, 1));
  bindBtn('shirt-prev', () => cycleIdx('shirtColorIdx', O.shirtColors.length, -1));
  bindBtn('shirt-next', () => cycleIdx('shirtColorIdx', O.shirtColors.length, 1));
  bindBtn('accent-prev', () => cycleIdx('accentColorIdx', O.accentColors.length, -1));
  bindBtn('accent-next', () => cycleIdx('accentColorIdx', O.accentColors.length, 1));
  bindBtn('pants-prev', () => cycleIdx('pantsColorIdx', O.pantsColors.length, -1));
  bindBtn('pants-next', () => cycleIdx('pantsColorIdx', O.pantsColors.length, 1));
  bindBtn('acc-prev', () => cycleId('accessory', O.accessories, -1));
  bindBtn('acc-next', () => cycleId('accessory', O.accessories, 1));
  bindBtn('camo-prev', () => cycleId('militaryPattern', O.militaryPatterns, -1));
  bindBtn('camo-next', () => cycleId('militaryPattern', O.militaryPatterns, 1));

  bindBtn('char-random-btn', () => {
    cfg.skinIdx = KC.randInt(0, O.skins.length - 1);
    cfg.hairStyle = KC.pick(O.hairStyles).id;
    cfg.hairColorIdx = KC.randInt(0, O.hairColors.length - 1);
    cfg.outfit = KC.pick(O.outfits).id;
    cfg.shirtColorIdx = KC.randInt(0, O.shirtColors.length - 1);
    cfg.accentColorIdx = KC.randInt(0, O.accentColors.length - 1);
    cfg.pantsColorIdx = KC.randInt(0, O.pantsColors.length - 1);
    cfg.accessory = KC.pick(O.accessories).id;
    cfg.militaryPattern = KC.pick(O.militaryPatterns).id;
    G.sound.ui();
    saveAppearance();
  });
}

function wireSessionModal() {
  const modal = $('session-modal');
  if (!modal || !KC.multiplayer) return;
  const mp = KC.multiplayer;
  const sessionList = $('session-list');
  const teamSelect = $('session-team-select');
  let selectedSession = null;
  let refreshTimer = null;

  const updateTeamOptions = () => {
    if (!teamSelect) return;
    const current = teamSelect.value;
    teamSelect.innerHTML = '';
    const options = G.gameMode === 'bf'
      ? [['blue', 'BLUEFOR'], ['red', 'OPFOR']]
      : Object.entries(RP_ROLES).map(([id, role]) => [id, role.name]);
    for (const [value, label] of options) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      teamSelect.appendChild(option);
    }
    const fallback = G.gameMode === 'bf' ? PLAYER_TEAM : rpRole;
    teamSelect.value = options.some(([value]) => value === current) ? current : fallback;
  };

  const applyTeamSelection = () => {
    const selected = teamSelect ? teamSelect.value : '';
    if (G.gameMode === 'bf') {
      setPlayerTeam(selected);
      mp.sessionTeam = PLAYER_TEAM;
      return;
    }
    rpRole = selected in RP_ROLES ? selected : 'runner';
    writeStore('poly_rpRole', rpRole);
    setPlayerTeam(rpRole === 'officer' ? 'red' : 'blue');
    mp.sessionTeam = PLAYER_TEAM;
    document.querySelectorAll('.rp-role-opt').forEach((button) => {
      button.classList.toggle('active', button.dataset.role === rpRole);
    });
  };

  const renderSessions = (sessions, error = '') => {
    if (!sessionList) return;
    sessionList.innerHTML = '';
    const active = (sessions || []).slice();
    selectedSession = active.find((session) => session.room === (selectedSession && selectedSession.room)) || null;
    const joinButton = $('join-listed-session-btn');
    if (joinButton) joinButton.disabled = !selectedSession || G.mode !== 'menu';
    const status = $('session-directory-status');
    if (!active.length) {
      const empty = document.createElement('div');
      empty.className = 'session-list-empty';
      empty.textContent = error
        ? 'SESSION DIRECTORY UNAVAILABLE · JOIN WITH A ROOM CODE OR TRY REFRESHING'
        : 'NO ACTIVE MULTIPLAYER SESSIONS FOUND';
      sessionList.appendChild(empty);
      if (status) status.textContent = error ? 'PEER-TO-PEER DISCOVERY MAY STILL BE CONNECTING' : 'CHECK BACK AFTER A HOST CREATES A SESSION';
      return;
    }
    if (status) status.textContent = active.length + ' ACTIVE MULTIPLAYER SESSION' + (active.length === 1 ? '' : 'S');
    for (const session of active) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'session-list-item' + (selectedSession && session.room === selectedSession.room ? ' selected' : '');
      const name = document.createElement('span');
      name.className = 'session-list-name';
      name.textContent = session.name;
      const details = document.createElement('span');
      details.className = 'session-list-meta';
      const teams = session.teams || { blue: 0, red: 0 };
      const modeLabel = KC.getMpMode ? KC.getMpMode(session.mpMode).shortName : 'CONQUEST';
      const mapInfo = KC.getMpMap ? KC.getMpMap(session.map || (session.mode === 'gtb' ? 'gtb' : 'heartland')) : { name: session.map || 'MAP' };
      details.textContent = modeLabel + ' · ' + mapInfo.name + ' · ' + (session.host || 'PLAYER') + ' · ' + (session.players || 1) + ' PLAYERS · BLUE ' + (teams.blue || 0) + ' / RED ' + (teams.red || 0);
      button.append(name, details);
      button.addEventListener('click', () => {
        selectedSession = session;
        renderSessions(sessions, error);
        G.sound.ui();
      });
      sessionList.appendChild(button);
    }
  };

  mp.onSessionsUpdated = renderSessions;

  const refreshSessions = () => {
    return mp.refreshSessions(null);
  };

  const openModal = (flow = 'browse') => {
    modal.classList.remove('hidden');
    const createField = document.querySelector('.session-create-field');
    const isMenu = G.mode === 'menu';
    const browsing = [
      teamSelect && teamSelect.closest('.session-join-as'),
      document.querySelector('.session-browser-header'),
      $('session-directory-status'),
      sessionList,
      $('join-listed-session-btn')
    ];
    if (createField) createField.classList.toggle('hidden', !isMenu);
    const modeField = $('session-mode-field');
    const modeSelect = $('session-mp-mode-select');
    if (modeField && modeSelect) {
      modeField.classList.toggle('hidden', !isMenu);
      if (!modeSelect.options.length && KC.MP_MODES) {
        for (const m of KC.MP_MODES) modeSelect.add(new Option(m.name, m.id));
        modeSelect.addEventListener('change', () => {
          if (typeof setMpMode === 'function') setMpMode(modeSelect.value);
          G.sound.ui();
        });
      }
      modeSelect.value = G.mpMode || 'conquest';
    }
    const mapField = $('session-map-field');
    if (mapField) {
      wireSessionMapPicker();
      mapField.classList.toggle('hidden', !isMenu);
    }
    for (const element of browsing) {
      if (element) element.classList.toggle('hidden', !isMenu);
    }
    if ($('session-code-input')) $('session-code-input').classList.toggle('hidden', !isMenu);
    if ($('join-session-btn')) $('join-session-btn').classList.toggle('hidden', !isMenu);
    updateTeamOptions();
    if ($('session-code-input')) $('session-code-input').value = mp.roomCode;
    if ($('session-voice-toggle')) $('session-voice-toggle').textContent = mp.voiceMode === 'open' ? 'VOICE: OPEN MIC (45m)' : 'VOICE: PUSH-TO-TALK [T] (45m)';
    mp.updateSessionUI();
    if (isMenu) refreshSessions();
    if (refreshTimer) clearInterval(refreshTimer);
    refreshTimer = isMenu ? setInterval(refreshSessions, 5000) : null;
    if (flow === 'create' && G.mode === 'menu' && $('session-name-input')) {
      $('session-name-input').value = '';
      setTimeout(() => $('session-name-input').focus({ preventScroll: true }), 0);
    } else {
      focusMenuDefault(modal);
    }
    G.sound.ui();
  };

  const closeModal = () => {
    modal.classList.add('hidden');
    if (refreshTimer) clearInterval(refreshTimer);
    refreshTimer = null;
    G.sound.ui();
  };

  if ($('start-btn')) $('start-btn').addEventListener('click', () => {
    if (G.mode !== 'menu') return;
    if (mp.roomCode !== 'POLYGONE-26' && !mp.session) {
      applyTeamSelection();
      startGame();
      if (G.gameMode !== 'bf') requestLock();
      return;
    }
    openModal('create');
  });
  if ($('mp-quickplay-btn')) $('mp-quickplay-btn').addEventListener('click', () => {
    if (G.mode !== 'menu') return;
    G.sound.init();
    G.sound.setMuted(G.muted);
    startGame();
    if (G.gameMode !== 'bf') requestLock();
  });
  if ($('join-game-btn')) $('join-game-btn').addEventListener('click', () => openModal('browse'));
  if ($('open-session-btn')) $('open-session-btn').addEventListener('click', () => openModal('browse'));
  if ($('pause-session-btn')) $('pause-session-btn').addEventListener('click', () => openModal('browse'));
  if ($('close-session-btn')) $('close-session-btn').addEventListener('click', closeModal);
  if ($('refresh-sessions-btn')) $('refresh-sessions-btn').addEventListener('click', refreshSessions);

  if ($('create-session-btn')) {
    $('create-session-btn').addEventListener('click', () => {
      if (G.mode !== 'menu') return;
      const name = $('session-name-input') ? $('session-name-input').value.trim() : '';
      if (!name) {
        notify('SESSION', 'ENTER A SESSION NAME TO CONTINUE', 'danger');
        if ($('session-name-input')) $('session-name-input').focus();
        return;
      }
      applyTeamSelection();
      try {
        const mapId = G.gameMode === 'bf' ? (bfMapId || storedBfMapId()) : 'gtb';
        mp.hostSession(name, G.gameMode, PLAYER_TEAM, mapId, G.mpMode || 'conquest');
        closeModal();
        startGame();
        if (G.gameMode !== 'bf') requestLock();
        notify('SESSION', 'HOSTING ' + name.toUpperCase());
      } catch (error) {
        notify('SESSION', error.message || 'COULD NOT CREATE SESSION', 'danger');
      }
    });
  }

  if ($('join-listed-session-btn')) {
    $('join-listed-session-btn').addEventListener('click', () => {
      if (G.mode !== 'menu' || !selectedSession) return;
      applyTeamSelection();
      try {
        mp.joinSession(selectedSession, PLAYER_TEAM);
        closeModal();
        startGame();
        if (G.gameMode !== 'bf') requestLock();
      } catch (error) {
        notify('SESSION', error.message || 'COULD NOT JOIN SESSION', 'danger');
      }
    });
  }

  if ($('join-session-btn')) {
    $('join-session-btn').addEventListener('click', () => {
      const code = $('session-code-input') ? $('session-code-input').value : 'POLYGONE-26';
      if (G.mode !== 'menu') return;
      applyTeamSelection();
      mp.joinRoom(code);
      closeModal();
      startGame();
      if (G.gameMode !== 'bf') requestLock();
      notify('SESSION', 'JOINED ROOM // ' + mp.roomCode);
      G.sound.ui();
    });
  }
  if ($('copy-invite-btn')) {
    $('copy-invite-btn').addEventListener('click', async () => {
      const code = $('session-code-input') ? $('session-code-input').value : mp.roomCode;
      if (code && code.trim().toUpperCase() !== mp.roomCode) {
        mp.joinRoom(code);
      }
      const res = await mp.copyInviteLink();
      const btn = $('copy-invite-btn');
      if (btn) {
        btn.textContent = '✓ LINK COPIED';
        setTimeout(() => { btn.textContent = '🔗 COPY LINK'; }, 1800);
      }
      notify('INVITE', 'COPIED JOIN URL // ' + res.url, 'money');
      G.sound.money();
    });
  }
  if ($('session-voice-toggle')) {
    $('session-voice-toggle').addEventListener('click', () => {
      const mode = mp.toggleVoiceMode();
      $('session-voice-toggle').textContent = mode === 'open' ? 'VOICE: OPEN MIC (45m)' : 'VOICE: PUSH-TO-TALK [T] (45m)';
      G.sound.ui();
    });
  }
}

function wireWorldSettingsModal() {
  const modal = $('world-modal');
  const O = WORLD_SETTINGS_OPTIONS;
  const bindBtn = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };

  const cycleSetting = (key, arr, dir) => {
    const idx = Math.max(0, arr.findIndex((x) => x.id === worldSettings[key]));
    worldSettings[key] = arr[(idx + dir + arr.length) % arr.length].id;
    G.sound.ui();
    applyWorldSettings();
  };

  const openModal = () => {
    if (!modal) return;
    modal.classList.remove('hidden');
    syncWorldSettingsUI();
    G.sound.ui();
  };

  bindBtn('open-world-btn', openModal);
  bindBtn('session-world-btn', openModal);
  bindBtn('pause-world-btn', openModal);
  bindBtn('close-world-btn', () => {
    if (modal) modal.classList.add('hidden');
    G.sound.ui();
  });

  /* World Settings Modal selectors */
  bindBtn('world-dn-prev', () => cycleSetting('dayNightMode', O.dayNightModes, -1));
  bindBtn('world-dn-next', () => cycleSetting('dayNightMode', O.dayNightModes, 1));
  bindBtn('world-weather-prev', () => cycleSetting('weatherMode', O.weatherModes, -1));
  bindBtn('world-weather-next', () => cycleSetting('weatherMode', O.weatherModes, 1));

  /* Multiplayer Setup inline selectors */
  bindBtn('mp-dn-prev', () => cycleSetting('dayNightMode', O.dayNightModes, -1));
  bindBtn('mp-dn-next', () => cycleSetting('dayNightMode', O.dayNightModes, 1));
  bindBtn('mp-weather-prev', () => cycleSetting('weatherMode', O.weatherModes, -1));
  bindBtn('mp-weather-next', () => cycleSetting('weatherMode', O.weatherModes, 1));
  bindBtn('mp-ruleset-prev', () => setMpRuleset(getMpRuleset().id === 'core' ? 'hardcore' : 'core'));
  bindBtn('mp-ruleset-next', () => setMpRuleset(getMpRuleset().id === 'core' ? 'hardcore' : 'core'));
  G.mpRuleset = readStore('polygone_mp_ruleset', 'core');

  /* Pause Screen inline selectors */
  bindBtn('pause-dn-prev', () => cycleSetting('dayNightMode', O.dayNightModes, -1));
  bindBtn('pause-dn-next', () => cycleSetting('dayNightMode', O.dayNightModes, 1));
  bindBtn('pause-weather-prev', () => cycleSetting('weatherMode', O.weatherModes, -1));
  bindBtn('pause-weather-next', () => cycleSetting('weatherMode', O.weatherModes, 1));

  for (const sliderId of ['world-start-time-slider', 'mp-start-time-slider']) {
    const startSlider = $(sliderId);
    if (startSlider) {
      startSlider.addEventListener('input', () => {
        const mins = parseFloat(startSlider.value) || 0;
        worldSettings.startTimeMinutes = mins;
        worldSettings.dayNightMode = 'CUSTOM_LOCKED';
        applyWorldSettings();
      });
    }
  }

  syncWorldSettingsUI();
}

const CAMPAIGN_SAVE_KEY = 'polygone_campaign_save';
let lastTopMenuCardId = 'menu-pick-campaign';

function storedGameMode() {
  return readStore('poly_gameMode', 'gtb') === 'bf' ? 'bf' : 'gtb';
}

function loadCampaignSave() {
  try {
    const raw = localStorage.getItem(CAMPAIGN_SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && Number.isFinite(parsed.act)) return parsed;
  } catch (err) {
    console.warn('Could not load campaign progress:', err);
  }
  return null;
}

function saveCampaignProgress(data = {}) {
  const existing = loadCampaignSave();
  const next = {
    act: Number.isFinite(data.act) ? data.act : (existing && existing.act) || 1,
    actLabel: typeof data.actLabel === 'string' ? data.actLabel : ((existing && existing.actLabel) || 'ACT I — SCRIPT PENDING'),
    startedAt: (existing && existing.startedAt) || Date.now(),
    updatedAt: Date.now()
  };
  writeStore(CAMPAIGN_SAVE_KEY, JSON.stringify(next));
  return next;
}

function clearCampaignSave() {
  try { localStorage.removeItem(CAMPAIGN_SAVE_KEY); } catch (err) {}
}

function syncCampaignScreen() {
  const save = loadCampaignSave();
  const continueBtn = $('campaign-continue-btn');
  const saveTitle = $('campaign-save-title');
  const saveMeta = $('campaign-save-meta');
  if (continueBtn) continueBtn.disabled = !save;
  if (saveTitle) {
    saveTitle.textContent = save ? (save.actLabel || 'ACT I — READY') : 'NO ACTIVE CAMPAIGN SAVE';
  }
  if (saveMeta) {
    saveMeta.textContent = save
      ? 'LAST UPDATED ' + new Date(save.updatedAt || save.startedAt || Date.now()).toLocaleDateString() + ' · SINGLE PLAYER SAVE READY'
      : 'Start a New Campaign to initialize your save file. Story acts will load once scripted.';
  }
}

function showModeSelectScreen(focus, preferKey = null) {
  const modeScreen = $('mode-screen');
  const startScreen = $('start-screen');
  const campaignScreen = $('campaign-screen');
  if (!modeScreen) return false;
  if (preferKey === 'campaign') lastTopMenuCardId = 'menu-pick-campaign';
  else if (preferKey === 'multiplayer') lastTopMenuCardId = 'menu-pick-multiplayer';
  else if (preferKey === 'settings') lastTopMenuCardId = 'menu-pick-settings';
  modeScreen.querySelectorAll('.mode-card').forEach((card) => {
    card.classList.toggle('active', card.id === lastTopMenuCardId);
  });
  modeScreen.classList.remove('hidden');
  if (startScreen) startScreen.classList.add('hidden');
  if (campaignScreen) campaignScreen.classList.add('hidden');
  syncControllerPromptUI();
  if (focus) focusMenuDefault(modeScreen);
  return true;
}

/* Launch a scripted campaign act. Builds the GTB world (if needed) and hands
   control to js/campaign.js, which owns the scenes. */
function launchCampaignAct(actNumber) {
  if (actNumber !== 1) {
    notify('CAMPAIGN', 'ACT ' + actNumber + ' IS NOT AVAILABLE YET', 'danger');
    return false;
  }
  if (!KC.campaignStartAct1) {
    notify('CAMPAIGN', 'CAMPAIGN SCRIPT NOT LOADED', 'danger');
    return false;
  }
  G.sound.init();
  G.sound.setMuted(G.muted);
  G.gameMode = 'gtb';
  writeStore('poly_gameMode', 'gtb');
  if (!city || city.gameMode !== 'gtb') {
    teardownWorld();
    city = buildGtbCity();
    G.city = city;
    spawnCars();
    spawnVehicles();
    buildMinimap();
    rebuildPlayerRig();
    applyWeaponViewCustomization();
    resetPlayer(city.spawnPoints && city.spawnPoints.player ? city.spawnPoints.player[0] : findSafeSpawn());
    updateMenuCamera(0);
  }
  for (const id of ['mode-screen', 'start-screen', 'campaign-screen']) {
    const el = $(id);
    if (el) el.classList.add('hidden');
  }
  setPlayerTeam('blue');
  state.health = 100;
  state.armor = 50;
  state.weapon = 0;
  state.ammo = WEAPONS.map((w, i) => getMagazineCapacity(i));
  state.bestCash = state.bestCash || 0;
  G.mode = 'playing';
  gameTime = 0;
  hideCharacterModal();
  if ($('session-modal')) $('session-modal').classList.add('hidden');
  if ($('world-modal')) $('world-modal').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('pointer-hint').classList.add('hidden');
  $('damage-flash').style.opacity = '0';
  $('low-health').classList.remove('active');
  if (document.pointerLockElement) document.exitPointerLock();
  saveCampaignProgress({ act: 1, actLabel: 'ACT I — HEARTLAND' });
  syncCampaignScreen();
  KC.campaignStartAct1();
  camera.fov = getCameraFov();
  camera.updateProjectionMatrix();
  updateHUD();
  drawMinimap();
  G.sound.ui();
  return true;
}

function showCampaignScreen(focus = true) {
  const modeScreen = $('mode-screen');
  const startScreen = $('start-screen');
  const campaignScreen = $('campaign-screen');
  if (!campaignScreen) return false;
  lastTopMenuCardId = 'menu-pick-campaign';
  if (modeScreen) modeScreen.classList.add('hidden');
  if (startScreen) startScreen.classList.add('hidden');
  campaignScreen.classList.remove('hidden');
  syncCampaignScreen();
  syncControllerPromptUI();
  if (focus) focusMenuDefault(campaignScreen);
  return true;
}

function showMultiplayerScreen(focus = true) {
  const modeScreen = $('mode-screen');
  const startScreen = $('start-screen');
  const campaignScreen = $('campaign-screen');
  if (!startScreen) return false;
  lastTopMenuCardId = 'menu-pick-multiplayer';
  if (modeScreen) modeScreen.classList.add('hidden');
  if (campaignScreen) campaignScreen.classList.add('hidden');
  startScreen.classList.remove('hidden');
  syncMultiplayerSetupUI();
  syncWorldSettingsUI();
  syncControllerPromptUI();
  if (focus) focusMenuDefault(startScreen);
  return true;
}

function wireCampaignScreen() {
  if (G.campaignScreenWired) return;
  const campaignScreen = $('campaign-screen');
  if (!campaignScreen) return;
  G.campaignScreenWired = true;

  const setNotice = (msg) => {
    const el = $('campaign-notice');
    if (el) el.textContent = msg;
  };

  if ($('campaign-back-btn')) {
    $('campaign-back-btn').addEventListener('click', () => {
      G.sound.ui();
      showModeSelectScreen(true, 'campaign');
    });
  }
  if ($('campaign-new-btn')) {
    $('campaign-new-btn').addEventListener('click', () => {
      G.sound.init();
      G.sound.setMuted(G.muted);
      G.sound.ui();
      if (launchCampaignAct(1)) return;
      saveCampaignProgress({ act: 1, actLabel: 'ACT I — HEARTLAND' });
      syncCampaignScreen();
      setNotice('CAMPAIGN SAVED. SELECT CONTINUE TO PLAY ACT I.');
    });
  }
  if ($('campaign-continue-btn')) {
    $('campaign-continue-btn').addEventListener('click', () => {
      const save = loadCampaignSave();
      if (!save) return;
      G.sound.init();
      G.sound.setMuted(G.muted);
      G.sound.ui();
      if (launchCampaignAct(save.act || 1)) return;
      setNotice('LOADED ' + (save.actLabel || 'ACT I') + '. THAT ACT IS NOT AVAILABLE YET.');
      notify('CAMPAIGN', 'LOADED ' + (save.actLabel || 'ACT I'));
    });
  }
  if ($('campaign-char-btn')) {
    $('campaign-char-btn').addEventListener('click', () => {
      const openCharBtn = $('open-char-btn');
      if (openCharBtn) openCharBtn.click();
    });
  }
  if ($('campaign-settings-btn')) {
    $('campaign-settings-btn').addEventListener('click', openControlsModal);
  }
  syncCampaignScreen();
}

function wireModeScreen() {
  if (G.modeScreenWired) return;
  const modeScreen = $('mode-screen');
  if (!modeScreen) return;
  G.modeScreenWired = true;

  wireCampaignScreen();

  const campaignCard = $('menu-pick-campaign');
  if (campaignCard) {
    campaignCard.addEventListener('click', () => {
      G.sound.init();
      G.sound.setMuted(G.muted);
      G.sound.ui();
      showCampaignScreen(true);
    });
  }

  const mpCard = $('menu-pick-multiplayer');
  if (mpCard) {
    mpCard.addEventListener('click', () => {
      G.sound.init();
      G.sound.setMuted(G.muted);
      G.sound.ui();
      showMultiplayerScreen(true);
    });
  }

  const settingsCard = $('menu-pick-settings');
  if (settingsCard) {
    settingsCard.addEventListener('click', () => {
      G.sound.init();
      G.sound.setMuted(G.muted);
      lastTopMenuCardId = 'menu-pick-settings';
      openControlsModal();
    });
  }

  const backBtn = $('mode-back-btn');
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      G.sound.ui();
      showModeSelectScreen(true, 'multiplayer');
    });
  }

  showModeSelectScreen(false, 'campaign');
}

function resizeGraphics() {
  const size = getPS1Size();
  ps1RT.setSize(size.w, size.h);
  postUniforms.uResolution.value.set(size.w, size.h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, GRAPHICS_PRESETS[graphicsQuality].pixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  weaponCamera.aspect = window.innerWidth / window.innerHeight;
  weaponCamera.updateProjectionMatrix();
}

function setGraphicsQuality(quality) {
  if (!Object.prototype.hasOwnProperty.call(GRAPHICS_PRESETS, quality)) {
    console.warn('Unknown graphics quality:', quality);
    return;
  }
  graphicsQuality = quality;
  const preset = GRAPHICS_PRESETS[quality];
  renderer.shadowMap.enabled = preset.shadows;
  renderer.shadowMap.needsUpdate = preset.shadows;
  lastShadowUpdate = -Infinity;
  postUniforms.uBloom.value = preset.bloom ? 1 : 0;
  weatherGeo.setDrawRange(0, preset.weatherCount);
  resizeGraphics();
  const select = $('graphics-quality');
  if (select) select.value = quality;
  try {
    localStorage.setItem('polygone_graphics_quality', quality);
  } catch (error) {
    console.warn('Could not save graphics settings:', error);
    notify('GRAPHICS', 'COULD NOT SAVE GRAPHICS SETTINGS', 'danger');
  }
}

function wireUI() {
  if (G.uiWired) return;
  G.uiWired = true;

  wireCharacterModal();
  wireSessionModal();
  wireWorldSettingsModal();
  wireModeScreen();
  const graphicsSelect = $('graphics-quality');
  if (graphicsSelect) {
    graphicsSelect.value = graphicsQuality;
    graphicsSelect.addEventListener('change', () => setGraphicsQuality(graphicsSelect.value));
  }
  const padLayoutSelect = $('controller-layout');
  if (padLayoutSelect) {
    padLayoutSelect.value = controllerLayoutPref;
    padLayoutSelect.addEventListener('change', () => {
      setControllerLayoutPref(padLayoutSelect.value);
      G.sound.ui();
    });
  }
  window.addEventListener('gamepadconnected', (event) => {
    const gp = event && event.gamepad;
    if (!gp) return;
    state.gamepadConnected = true;
    state.gamepadProfile = detectGamepadProfile(gp);
    state.gamepadName = gp.id || (state.gamepadProfile === 'playstation' ? 'PLAYSTATION CONTROLLER' : 'XINPUT CONTROLLER');
    syncControllerPromptUI();
    updateHUD();
  });
  window.addEventListener('gamepaddisconnected', () => {
    syncControllerPromptUI();
    updateHUD();
  });
  document.addEventListener('pointerdown', () => {
    document.querySelectorAll('.gamepad-focus').forEach((focused) => focused.classList.remove('gamepad-focus'));
  });
  syncControllerPromptUI();

  ['open-controls-btn', 'pause-controls-btn'].forEach((id) => {
    const button = $(id);
    if (button) button.addEventListener('click', openControlsModal);
  });
  if ($('close-controls-btn')) $('close-controls-btn').addEventListener('click', closeControlsModal);
  if ($('reset-controls-btn')) $('reset-controls-btn').addEventListener('click', resetControlBindings);

  document.querySelectorAll('#mp-mode-grid .mp-opt-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      G.sound.init();
      G.sound.setMuted(G.muted);
      setMpMode(btn.dataset.mpMode || 'conquest');
      G.sound.ui();
    });
  });

  document.querySelectorAll('#mp-map-grid .mp-opt-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      G.sound.init();
      G.sound.setMuted(G.muted);
      selectMultiplayerMap(btn.dataset.mpMap || 'heartland', { announce: false });
      G.sound.ui();
    });
  });

  document.querySelectorAll('.mp-team-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      setPlayerTeam(btn.dataset.team === 'red' ? 'red' : 'blue');
      syncMultiplayerSetupUI();
      G.sound.ui();
    });
  });

  setMpMode(readStore('poly_mpMode', KC.DEFAULT_MP_MODE || 'conquest'));
  syncMultiplayerSetupUI();

  /* Roleplay Identity Buttons on Start Screen */
  rpRole = readStore('poly_rpRole', 'runner');
  setPlayerTeam(rpRole === 'officer' ? 'red' : 'blue');
  document.querySelectorAll('.rp-role-opt').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.role === rpRole);
    btn.addEventListener('click', () => {
      rpRole = btn.dataset.role || 'runner';
      writeStore('poly_rpRole', rpRole);
      setPlayerTeam(rpRole === 'officer' ? 'red' : 'blue');
      document.querySelectorAll('.rp-role-opt').forEach((b) => b.classList.toggle('active', b === btn));
      G.sound.ui();
    });
  });

  /* Battlefield Combat Class Buttons */
  document.querySelectorAll('.bf-class-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.class === bfSelectedClass);
    btn.addEventListener('click', () => {
      bfSelectedClass = btn.dataset.class || 'assault';
      document.querySelectorAll('.bf-class-btn').forEach((b) => b.classList.toggle('active', b === btn));
      G.sound.ui();
    });
  });

  /* Roleplay Quick Action & Emote Menu [H] */
  document.querySelectorAll('.rp-act-btn').forEach((btn) => {
    btn.addEventListener('click', () => { performRPAction(btn.dataset.rp); });
  });
  if ($('close-rp-btn')) {
    $('close-rp-btn').addEventListener('click', () => { toggleRPMenu(); });
  }

  $('resume-btn').addEventListener('click', () => {
    if (G.mode !== 'paused') return;
    resumeGame();
  });
  $('pause-quit-btn').addEventListener('click', () => {
    if (G.mode === 'paused') toMenu();
  });
  /* Aim assist preset, response curve & deadzone controls */
  const aimOrder = ['standard', 'precision', 'focusing', 'off'];
  const savedLegacyAim = readStore('poly_aimAssist', '1') === '1';
  const savedPreset = readStore('polygone_aim_preset', savedLegacyAim ? 'standard' : 'off');
  setAimAssistPreset(savedPreset);
  setAimResponseCurve(readStore('polygone_aim_curve', 'standard'));
  setStickDeadzone(readStore('polygone_stick_deadzone', '0.05'));

  const aimPresetSelect = $('aim-assist-preset');
  if (aimPresetSelect) {
    aimPresetSelect.addEventListener('change', (e) => {
      setAimAssistPreset(e.target.value);
      G.sound.ui();
    });
  }
  const aimCurveSelect = $('aim-response-curve');
  if (aimCurveSelect) {
    aimCurveSelect.addEventListener('change', (e) => {
      setAimResponseCurve(e.target.value);
      G.sound.ui();
    });
  }
  const deadzoneSlider = $('stick-deadzone-slider');
  if (deadzoneSlider) {
    deadzoneSlider.addEventListener('input', (e) => setStickDeadzone(e.target.value));
  }
  const aimBtn = $('pause-aimassist-btn');
  if (aimBtn) {
    aimBtn.addEventListener('click', () => {
      const idx = aimOrder.indexOf(player.aimAssistPreset);
      const next = aimOrder[(idx + 1) % aimOrder.length];
      setAimAssistPreset(next);
      G.sound.ui();
    });
  }
  $('respawn-btn').addEventListener('click', () => {
    if (G.mode !== 'dead') return;
    respawn();
    if (G.gameMode !== 'bf') requestLock();
  });
  $('death-menu-btn').addEventListener('click', () => {
    if (G.mode === 'dead') toMenu();
  });

  const sens = $('sens');
  const sensValue = $('sens-value');
  syncCameraFovControls();
  for (const sliderId of ['fov-slider', 'pause-fov-slider']) {
    const slider = $(sliderId);
    if (slider) slider.addEventListener('input', () => setCameraFov(slider.value));
  }
  if (sens) {
    const stored = parseFloat(readStore('polygone_sens', '1'));
    pointer.sensitivity = clamp(Number.isFinite(stored) ? stored : 1, 0.4, 2);
    sens.value = String(pointer.sensitivity);
    if (sensValue) sensValue.textContent = pointer.sensitivity.toFixed(1);
    sens.addEventListener('input', () => {
      pointer.sensitivity = clamp(parseFloat(sens.value) || 1, 0.4, 2);
      if (sensValue) sensValue.textContent = pointer.sensitivity.toFixed(1);
      writeStore('polygone_sens', String(pointer.sensitivity));
    });
  }

  const todSlider = $('tod-slider');
  const todValue = $('tod-value');
  if (todSlider) {
    todSlider.addEventListener('input', () => {
      const mins = parseFloat(todSlider.value) || 0;
      worldSettings.startTimeMinutes = mins;
      worldSettings.dayNightMode = 'CUSTOM_LOCKED';
      if (todValue) todValue.textContent = formatClock(mins);
      applyWorldSettings();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (captureKeyboardBinding(e)) return;
    /* Handle Escape / Enter inside text inputs cleanly without blocking typing */
    if (e.target && (e.target.tagName === 'INPUT' && e.target.type === 'text' || e.target.tagName === 'TEXTAREA')) {
      if (e.code === 'Escape') {
        e.target.blur();
        backOutOfMenu();
        e.preventDefault();
      } else if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !e.repeat) {
        if (e.target.id === 'session-name-input' && $('create-session-btn')) $('create-session-btn').click();
        else if (e.target.id === 'session-code-input' && $('join-session-btn')) $('join-session-btn').click();
      }
      return;
    }

    const screen = activeMenuScreen();
    if (screen) {
      if (screen.id === 'char-modal' && (hasControlKey(e.code, 'gunsmith') || e.code === 'F2') && !e.repeat) {
        e.preventDefault();
        hideCharacterModal();
        return;
      }
      if (screen.id === 'rp-menu' && hasControlKey(e.code, 'roleplayMenu')) {
        e.preventDefault();
        if (!e.repeat) toggleRPMenu();
        return;
      }
      if (hasControlKey(e.code, 'uiBack') && backOutOfMenu()) {
        e.preventDefault();
        return;
      }
      const vertDir = hasControlKey(e.code, 'uiUp') ? -1 : hasControlKey(e.code, 'uiDown') ? 1 : 0;
      if (vertDir) {
        e.preventDefault();
        moveMenuFocus(vertDir, screen);
        return;
      }
      const horizDir = hasControlKey(e.code, 'uiLeft') ? -1 : hasControlKey(e.code, 'uiRight') ? 1 : 0;
      if (horizDir) {
        e.preventDefault();
        if (!adjustMenuControl(horizDir)) moveMenuFocus(horizDir, screen);
        return;
      }
      if (hasControlKey(e.code, 'uiConfirm') || e.code === 'NumpadEnter' || e.code === 'Space') {
        const controls = menuFocusables(screen);
        if (!controls.includes(document.activeElement)) focusMenuDefault(screen);
        const focused = document.activeElement;
        if (focused && typeof focused.click === 'function') {
          e.preventDefault();
          if (!e.repeat) focused.click();
        }
        return;
      }
      if (G.mode !== 'playing' || rpMenuOpen) return;
    }

    if (G.mode === 'menu') {
      if ((hasControlKey(e.code, 'uiConfirm') || e.code === 'NumpadEnter') && !e.repeat) {
        e.preventDefault();
        G.sound.init();
        G.sound.setMuted(G.muted);
        startGame();
        if (G.gameMode !== 'bf') requestLock();
      }
      return;
    }
    if (G.mode !== 'playing' || rpMenuOpen) return;
    if (['moveForward', 'moveBackward', 'moveLeft', 'moveRight', 'jump'].some((action) => hasControlKey(e.code, action))) e.preventDefault();
    keys[e.code] = true;
    if (hasControlKey(e.code, 'voicePushToTalk') && KC.multiplayer) {
      KC.multiplayer.setPushToTalk(true);
    }
    if (e.repeat) return;
    if (hasControlKey(e.code, 'mapOrMute')) {
      if (G.gameMode === 'bf') showSpawnSelect((base) => spawnAtBase(base));
      else toggleMute();
    } else if (hasControlKey(e.code, 'roleplayMenu')) {
      toggleRPMenu();
    } else if (hasControlKey(e.code, 'enterVehicle')) {
      handleVehicleKey();
    } else if (hasControlKey(e.code, 'interact')) {
      const canInteract = !!activeInterior || !!findNearestVendorCart() || !!findNearestShop() || !!findNearestInteriorDoor() || (state.contract.stage === 'travel' && state.contract.marker && contractDistance() < 7);
      if (canInteract && !player.aiming && !activeVehicle) interact();
    } else if (hasControlKey(e.code, 'reload')) {
      if (activeVehicle && canDriverUseVehicleWeapons(activeVehicle)) reloadVehicleWeapon(activeVehicle);
      else startReload();
    } else if (hasControlKey(e.code, 'grenade')) throwGrenade();
    else if (hasControlKey(e.code, 'melee')) tryMelee();
    else if (hasControlKey(e.code, 'weaponReady')) toggleWeaponReady();
    else if (hasControlKey(e.code, 'flashlight')) toggleFlashlight();
    else if (hasControlKey(e.code, 'camera')) toggleCameraMode();
    else if (hasControlKey(e.code, 'callCrew') && activeVehicle) callAllyCrewToVehicle(activeVehicle);
    else if (hasControlKey(e.code, 'crouch') || e.code === 'ControlLeft' || e.code === 'ControlRight') {
      /* Stance state machine lives in updateStanceHold (hold-to-prone aware) */
      if (activeVehicle && activeVehicle.type !== 'heli' && activeVehicle.type !== 'plane') switchPlayerSeat();
    } else if (hasControlKey(e.code, 'zoomIn')) cycleZoom(1);
    else if (hasControlKey(e.code, 'zoomOut')) cycleZoom(-1);
    else if (hasControlKey(e.code, 'opticCycle')) cycleOptic(1);
    else if (hasControlKey(e.code, 'nightVision')) toggleVisionMode('nvg');
    else if (hasControlKey(e.code, 'thermal')) toggleVisionMode('thermal');
    else if (hasControlKey(e.code, 'weather')) cycleWeather();
    else if (hasControlKey(e.code, 'timeOfDay')) cycleTimeOfDay();
    else if (hasControlKey(e.code, 'voiceMode') && KC.multiplayer) {
      const m = KC.multiplayer.toggleVoiceMode();
      notify('VOICE', m === 'open' ? 'OPEN MIC ENABLED (45m)' : 'PUSH-TO-TALK [T] (45m)');
    } else if (hasControlKey(e.code, 'weapon1')) {
      if (activeVehicle && canDriverUseVehicleWeapons(activeVehicle)) switchVehicleWeapon(0);
      else switchWeapon(0);
    } else if (hasControlKey(e.code, 'weapon2')) {
      if (activeVehicle && canDriverUseVehicleWeapons(activeVehicle)) switchVehicleWeapon(1);
      else switchWeapon(1);
    } else if (hasControlKey(e.code, 'weapon3')) switchWeapon(2);
    else if (hasControlKey(e.code, 'weapon4')) switchWeapon(3);
    else if (hasControlKey(e.code, 'weapon5')) switchWeapon(4);
    else if (e.code === 'Digit6' && G.gameMode === 'bf') switchWeapon(5);
    else if (e.code === 'Digit7' && G.gameMode === 'bf') switchWeapon(6);
    else if (e.code === 'Digit8' && G.gameMode === 'bf') switchWeapon(7);
    else if (e.code === 'Digit9' && G.gameMode === 'bf') switchWeapon(8);
    else if (e.code === 'Digit0' && G.gameMode === 'bf') activateStoppingPower();
    else if (hasControlKey(e.code, 'gunsmith') || e.code === 'F2') {
      if (typeof openGunsmithModal === 'function') openGunsmithModal();
    } else if (hasControlKey(e.code, 'pause')) pauseGame();
  });

  document.addEventListener('keyup', (e) => {
    keys[e.code] = false;
    if (hasControlKey(e.code, 'voicePushToTalk') && KC.multiplayer) {
      KC.multiplayer.setPushToTalk(false);
    }
  });

  window.addEventListener('blur', () => {
    for (const k of Object.keys(keys)) keys[k] = false;
    pointer.firing = false;
    pointer.aiming = false;
    resetStanceHold();
    if (KC.multiplayer) KC.multiplayer.setPushToTalk(false);
  });

  document.addEventListener('mousemove', (e) => {
    if (!pointer.locked || G.mode !== 'playing' || rpMenuOpen) return;
    const zoomScale = player.aiming ? (0.7 / getOpticZoom()) : 1.0;
    const sens = pointer.sensitivity * 0.0021 * zoomScale;
    if (activeVehicle && activeVehicle.type === 'heli' && activeSeat === 'driver') {
      activeVehicle.mouseYaw = clamp((activeVehicle.mouseYaw || 0) - e.movementX * sens * 2.4, -1.8, 1.8);
      activeVehicle.mousePitch = clamp((activeVehicle.mousePitch || 0) - e.movementY * sens * 1.15, -0.65, 0.65);
    } else if (activeVehicle && activeVehicle.type === 'plane' && activeSeat === 'driver') {
      activeVehicle.mouseRoll = clamp((activeVehicle.mouseRoll || 0) + e.movementX * sens * 2.2, -1.2, 1.2);
      activeVehicle.mousePitch = clamp((activeVehicle.mousePitch || 0) - e.movementY * sens * 2.1, -1.0, 1.0);
    } else if (activeVehicle) {
      const full360 = activeSeat === 'gunner' || activeVehicle.style === 'tank' || activeVehicle.type === 'boat';
      player.carLookYaw = full360 ? (player.carLookYaw - e.movementX * sens) : clamp(player.carLookYaw - e.movementX * sens, -2.5, 2.5);
      player.carLookPitch = clamp(player.carLookPitch - e.movementY * sens, -0.55, 0.65);
    } else {
      player.yaw -= e.movementX * sens;
      player.pitch = clamp(player.pitch - e.movementY * sens, -1.38, 1.38);
      /* Subtle tactile 1P weapon mouse inertia sway */
      player.swayX = clamp((player.swayX || 0) - e.movementX * 0.00018, -0.022, 0.022);
      player.swayY = clamp((player.swayY || 0) + e.movementY * 0.00015, -0.018, 0.018);
    }
  });

  document.addEventListener('mousedown', (e) => {
    if (G.mode !== 'playing' || rpMenuOpen) return;
    if (e.target && e.target.closest && e.target.closest('button, input, label, .modal-panel, .overlay-panel')) return;
    if (!pointer.locked) {
      requestLock();
      return;
    }
    const hasVehWep = !!activeVehicle && hasNativeWeapons(activeVehicle);
    if (e.button === 0) {
      pointer.firing = true;
      state.firing = true;
      if (hasVehWep) {
        if (canDriverUseVehicleWeapons(activeVehicle)) fireSelectedVehicleWeapon(activeVehicle);
      } else {
        tryShoot();
      }
    } else if (e.button === 2) {
      pointer.aiming = true;
      updateHUD();
    }
  });

  document.addEventListener('mouseup', (e) => {
    if (e.button === 0) {
      pointer.firing = false;
      state.firing = false;
    } else if (e.button === 2) {
      pointer.aiming = false;
      updateHUD();
    }
  });

  document.addEventListener('wheel', (e) => {
    if (G.mode !== 'playing' || rpMenuOpen) return;
    if (activeVehicle) {
      if (canDriverUseVehicleWeapons(activeVehicle)) {
        const wList = getVehicleWeapons(activeVehicle);
        if (wList && wList.length > 1) {
          const nextIdx = ((activeVehicle.weaponIndex || 0) + (e.deltaY > 0 ? 1 : wList.length - 1)) % wList.length;
          switchVehicleWeapon(nextIdx);
        }
      }
      return;
    }
    if (player.aiming) {
      cycleZoom(e.deltaY < 0 ? 1 : -1);
    } else {
      const weaponCount = (G.gameMode === 'bf' ? BF_WEAPONS : WEAPONS).length;
      const nextW = (state.weapon + (e.deltaY > 0 ? 1 : weaponCount - 1)) % weaponCount;
      switchWeapon(nextW);
    }
  }, { passive: true });

  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

  document.addEventListener('pointerlockchange', () => {
    pointer.locked = document.pointerLockElement === renderer.domElement;
    if (pointer.locked) {
      $('pointer-hint').classList.add('hidden');
    } else if (G.mode === 'playing' && !rpMenuOpen && !G.missionActive) {
      /* Campaign acts are story-driven and tolerate a free cursor (menus,
         subtitles, cutscenes) without dropping into the pause screen. */
      pauseGame();
    } else if (G.mode === 'playing' && G.missionActive) {
      $('pointer-hint').classList.toggle('hidden', false);
    }
  });

  document.addEventListener('pointerlockerror', () => {
    if (G.mode === 'playing' && !rpMenuOpen) $('pointer-hint').classList.remove('hidden');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && G.mode === 'playing' && !rpMenuOpen) pauseGame();
  });

  window.addEventListener('resize', resizeGraphics);
}

/* ============================================================
   Main Loop & Authentic PS1 Post-Processing Render Pipeline
   ============================================================ */
let updaterTime = 0;
const loopClock = new THREE.Clock();

function updateWorldUpdaters(dt) {
  if (!city) return;
  updaterTime += dt;
  for (const fn of city.updaters) fn(updaterTime);
}

function updateDamageFlash(dt) {
  if (state.damageFlash <= 0) return;
  state.damageFlash = Math.max(0, state.damageFlash - dt * 2.6);
  const el = $('damage-flash');
  if (el) el.style.opacity = state.damageFlash.toFixed(3);
}

function tickHUD(dt) {
  hudTimer += dt;
  if (hudTimer >= 0.11) {
    hudTimer = 0;
    updateHUD();
    updateObjectiveDistance();
  }
  if (activeVehicle) updateSpeedHUD();
  minimapTimer += dt;
  if (minimapTimer >= 1 / 18) {
    minimapTimer = 0;
    drawMinimap();
  }
  areaTimer += dt;
  if (areaTimer >= 0.7) {
    areaTimer = 0;
    updateArea();
  }
}

let lastShadowUpdate = -Infinity;

function renderFrame() {
  const now = performance.now();
  const preset = GRAPHICS_PRESETS[graphicsQuality];
  if (preset.shadows && now - lastShadowUpdate >= 1000 / preset.shadowRate) {
    renderer.shadowMap.needsUpdate = true;
    lastShadowUpdate = now;
  }
  /* 1. Render 3D world + 1st-person weapon into low-res PS1 WebGLRenderTarget */
  renderer.setRenderTarget(ps1RT);
  renderer.clear();
  renderer.render(scene, camera);
  if (G.mode === 'playing' && player.cameraMode === '1p' && (weaponRoot.visible || carCockpitRoot.visible || vehicleDashRoot.visible)) {
    renderer.clearDepth();
    renderer.render(weaponScene, weaponCamera);
  }
  /* 2. Apply GLSL PS1 4x4 Bayer Dithering + 15-bit Quantization + Bloom + Scanlines to screen */
  renderer.setRenderTarget(null);
  postUniforms.uTime.value = updaterTime;
  postUniforms.uNightFactor.value = state.nightFactor;
  postUniforms.uVisionMode.value = G.mode === 'playing'
    ? (state.visionMode === 'nvg' ? 1 : state.visionMode === 'thermal' ? 2 : 0)
    : 0;
  renderer.clear();
  renderer.render(postScene, postCamera);
}

function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(loopClock.getDelta(), 0.05);

  pollGamepad(dt);
  updateDayNightCycle(dt);
  updateWeather(dt);

  if (G.mode === 'menu') {
    updateMenuCamera(dt);
    updateCars(dt);
    updatePeds(dt);
    updatePedBubbles(dt);
    updateVendorBubbles(dt);
    updateAttachmentPickups(dt);
    updateVehicleTags(dt);
    updateEntityTags(dt);
    if (KC.multiplayer) KC.multiplayer.update(dt, null, state.nightFactor);
    updateEffects(dt);
    updateWorldUpdaters(dt);
    renderFrame();
    return;
  }

  if (G.mode === 'deploying') {
    gameTime += dt;
    updateDeployCamera(dt);
    updateAllies(dt);
    updateThugs(dt);
    updateNpcVehicleDrivers(dt);
    updateBattlefield(dt);
    updateEffects(dt);
    updateWorldUpdaters(dt);
    if (KC.multiplayer) KC.multiplayer.update(dt, null, state.nightFactor);
    drawDeployMap();
    renderFrame();
    return;
  }

  if (G.mode === 'playing') {
    gameTime += dt;
    /* A cutscene drives the camera itself; player movement still simulates. */
    const inCutscene = cinematic.active;
    updatePlayer(dt);
    if (inCutscene) updateCinematic(dt);
    updateWeaponState(dt);
    updateWeaponView(dt);
    updateFlashlight();
    updateCarCockpitView(dt);
    updateCars(dt);
    updatePeds(dt);
    updatePedBubbles(dt);
    updateVendorBubbles(dt);
    updateAttachmentPickups(dt);
    updateVehicleTags(dt);
    updateEntityTags(dt);
    updateCops(dt);
    updateThugs(dt);
    updateAllies(dt);
    updateGrenades(dt);
    updateBallisticBullets(dt);
    updatePlayerRockets(dt);
    updateMissionAircraft(dt);
    updateMissionMarkers(dt);
    updateInsertionFlights(dt);
    /* Campaign weapon pickups are proximity based. */
    if (G.missionActive) playerHasRocket();
    if (KC.campaignUpdate) KC.campaignUpdate(dt);
    updateAircraftRockets(dt);
    updateVehicleDestruction(dt);
    updateVehicleCrew(dt);
    updateNpcVehicleDrivers(dt);
    updateWanted(dt);
    updateContract(dt);
    updateBattlefield(dt);
    updateWorldPickups(dt);
    updateCorpses(dt);
    if (KC.multiplayer) {
      const px = activeVehicle ? activeVehicle.x : player.pos.x;
      const pz = activeVehicle ? activeVehicle.z : player.pos.z;
      KC.multiplayer.update(dt, {
        x: px,
        y: activeVehicle ? (activeVehicle.y || 0.14) : (player.pos.y + 0.14),
        z: pz,
        yaw: activeVehicle ? activeVehicle.heading : player.yaw,
        pitch: player.pitch,
        crouching: player.crouching,
        inCover: !!player.cover,
        prone: player.prone,
        sliding: player.slideTimer > 0,
        vaulting: player.vaultTimer > 0,
        onGround: player.onGround,
        lean: player.leanAmount,
        aiming: player.aiming,
        reloading: state.reloading,
        reloadProgress: state.reloading ? 1 - clamp(state.reloadTimer / getWeaponSpec().reload, 0, 1) : 0,
        gameMode: G.gameMode,
        climbing: !!player.climbing,
        weaponLowered: state.weaponLowered || !!player.holstered,
        meleeSwing: state.meleeTimer > 0 ? Math.sin((1 - state.meleeTimer / 0.6) * Math.PI) : 0,
        weaponIndex: state.weapon,
        defaultAttachments: player.attachments,
        flashlightOn: player.flashlightOn,
        inCar: !!activeVehicle,
        team: PLAYER_TEAM,
        vehId: activeVehicle ? activeVehicle.vehId : null,
        seat: activeVehicle ? activeSeat : null
      }, state.nightFactor);
    }
    updateEffects(dt);
    updateWorldUpdaters(dt);
    updateDamageFlash(dt);
    tickHUD(dt);
    renderFrame();
    return;
  }

  if (G.mode === 'dead') {
    if (KC.multiplayer) KC.multiplayer.update(dt, null, state.nightFactor);
    updateWeaponView(dt);
    updateEffects(dt * 0.45);
    updateWorldUpdaters(dt * 0.35);
    updateDamageFlash(dt);
    renderFrame();
    return;
  }

  if (G.mode === 'paused') {
    if (KC.multiplayer) KC.multiplayer.update(dt, null, state.nightFactor);
    updateWeaponView(dt);
    renderFrame();
    return;
  }

  renderFrame();
}

/* ============================================================
   Battlefield Theatre Selection & In-Place Map Swap
   ------------------------------------------------------------
   The session lobby picks a map (js/maps.js registry). Swapping
   theatres does not reload the page: every world mesh lives under
   worldRoot, so the old map is disposed and the new one is built
   in its place while the player sits in the menu.
   ============================================================ */
function storedBfMapId() {
  const known = (id) => !!id && (KC.BF_MAPS || []).some((m) => m.id === id);
  let urlMap = '';
  try { urlMap = new URLSearchParams(location.search).get('map') || ''; } catch (err) {}
  if (known(urlMap)) return urlMap;
  const saved = readStore('poly_bfMap', '');
  if (known(saved)) return saved;
  return KC.DEFAULT_BF_MAP;
}

function currentBfMap() {
  return KC.getBfMap(bfMapId || storedBfMapId());
}

let mpMapId = null;

function storedMpMapId() {
  const known = (id) => !!id && (KC.MP_MAPS || []).some((m) => m.id === id);
  let urlMap = '';
  try { urlMap = new URLSearchParams(location.search).get('map') || ''; } catch (err) {}
  if (known(urlMap)) return urlMap;
  const savedMp = readStore('poly_mpMap', '');
  if (known(savedMp)) return savedMp;
  const legacyMode = readStore('poly_gameMode', 'gtb');
  return legacyMode === 'bf' ? storedBfMapId() : 'gtb';
}

function currentMpMap() {
  return KC.getMpMap ? KC.getMpMap(mpMapId || storedMpMapId()) : currentBfMap();
}

function buildWorldCity(map) {
  /* World builders call scene.add(); route those through the swappable group */
  const proxy = { add(...objects) { for (const o of objects) worldRoot.add(o); } };
  KC.WORLD_LIMIT = map.limit;
  MM_EXTENT = map.mmExtent;
  bfMapId = map.id;
  mpMapId = map.id;
  return map.build(proxy);
}

function buildGtbCity() {
  const proxy = { add(...objects) { for (const o of objects) worldRoot.add(o); } };
  KC.WORLD_LIMIT = 260;
  const built = KC.buildCity(proxy);
  /* The real Downtown KC map is far larger than the legacy 30 m grid, so the
     minimap extent, world limit and minimap base all follow its true size. */
  if (built && built.mapData && built.mapData.real) {
    const half = built.mapData.bounds || KC.WORLD_LIMIT;
    KC.WORLD_LIMIT = half + 6;
    MM_EXTENT = half;
    minimapBase = null;
  } else {
    MM_EXTENT = 262;
  }
  mpMapId = 'gtb';
  return built;
}

function disposeObject3D(root, disposed = new Set()) {
  if (!root) return disposed;
  root.traverse((o) => {
    if (o.geometry && !disposed.has(o.geometry)) {
      disposed.add(o.geometry);
      o.geometry.dispose();
    }
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      if (!m || disposed.has(m)) continue;
      disposed.add(m);
      if (m.map && m.map.dispose) m.map.dispose();
      m.dispose();
    }
  });
  return disposed;
}

function disposeWorldRoot() {
  const disposed = new Set();
  for (let i = worldRoot.children.length - 1; i >= 0; i--) {
    const child = worldRoot.children[i];
    worldRoot.remove(child);
    disposeObject3D(child, disposed);
  }
}

function teardownWorld() {
  if (activeVehicle) {
    activeVehicle.controlled = false;
    activeVehicle.group.visible = true;
    activeVehicle = null;
  }
  carLight.intensity = 0;
  flashLight.intensity = 0;
  /* Grab every actor/vehicle/interior/bubble before arrays are cleared so GPU
     buffers are released cleanly when switching between GTB & Battlefield maps. */
  const bodies = [];
  for (const arr of [peds, cops, thugs, allies]) {
    for (const a of arr) if (a.group) bodies.push(a.group);
  }
  for (const c of corpses) if (c.group) bodies.push(c.group);
  for (const arr of [cars, helis, planes, boats]) {
    for (const v of arr) if (v.group) bodies.push(v.group);
  }
  for (const inter of interiors) {
    if (inter.group) bodies.push(inter.group);
  }
  clearWorldPickups();
  removeContractMarker();
  removePoliceCars();
  removeCops();
  removeCorpses();
  clearThugs();
  clearAllies();
  clearMultiplayerModeObjects();
  resetSquadBoard();
  activeBullets.length = 0;
  state.stoppingPowerAmmo = 0;
  state.stoppingPowerCooldown = 0;
  for (const a of peds) {
    if (a.model) removeCharacterTargets(a);
    scene.remove(a.group);
  }
  peds.length = 0;
  for (const b of pedBubbles) {
    scene.remove(b.sprite);
    if (b.mat) b.mat.dispose();
    if (b.tex) b.tex.dispose();
  }
  pedBubbles.length = 0;
  for (const car of cars) scene.remove(car.group);
  for (const heli of helis) scene.remove(heli.group);
  for (const plane of planes) scene.remove(plane.group);
  for (const boat of boats) scene.remove(boat.group);
  cars.length = 0;
  helis.length = 0;
  planes.length = 0;
  boats.length = 0;
  carHitMeshes.length = 0;
  interiors.length = 0;
  interiorDoors.length = 0;
  activeInterior = null;
  entityTags.length = 0;
  disposeWorldRoot();
  if (KC.clearCivilianMaterialCache) KC.clearCivilianMaterialCache();
  const disposed = new Set();
  for (const group of bodies) {
    scene.remove(group);
    disposeObject3D(group, disposed);
  }
  city = null;
  G.city = null;
  bfZones.length = 0;
  bfZoneLayout = null;
  bfSpawnLayout = null;
}

/* Swap theatres. Returns true when a rebuild actually happened. */
function applyBfMap(mapId, opts = {}) {
  const map = KC.getBfMap(mapId);
  if (!opts.force && city && city.gameMode === 'bf' && bfMapId === map.id) return false;
  if (G.mode === 'playing' && !opts.force) {
    /* Never pull the floor out from under a live match */
    notify('THEATRE', map.name + ' APPLIES NEXT MATCH', 'danger');
    return false;
  }
  const wasDeploying = G.mode === 'deploying';
  teardownWorld();
  city = buildWorldCity(map);
  G.city = city;
  writeStore('poly_bfMap', map.id);
  bfTickets = { player: map.tickets, enemy: map.tickets };
  bfScores = { player: 0, enemy: 0 };
  if (city.zones) for (const z of city.zones) bfZones.push(z);
  spawnCars();
  spawnVehicles();
  spawnBattlefieldEnemies();
  spawnBattlefieldAllies(8);
  buildMinimap();
  updateBattlefieldHUD();
  if (wasDeploying) showSpawnSelect((base) => spawnAtBase(base));
  if (opts.announce) notify('THEATRE', map.name + ' // ' + map.tag, 'money');
  return true;
}

function setMpMode(modeId) {
  const info = KC.getMpMode ? KC.getMpMode(modeId) : { id: 'conquest', name: 'CONQUEST' };
  G.mpMode = info.id;
  writeStore('poly_mpMode', info.id);
  const modeSelect = $('session-mp-mode-select');
  if (modeSelect && modeSelect.value !== info.id) modeSelect.value = info.id;
  syncMultiplayerSetupUI();
  updateBattlefieldHUD();
  return info;
}

function syncMultiplayerSetupUI() {
  const activeMode = KC.getMpMode ? KC.getMpMode(G.mpMode || readStore('poly_mpMode', 'conquest')) : { id: 'conquest', name: 'CONQUEST' };
  const activeMap = currentMpMap();
  const isBf = activeMap.worldMode === 'bf';

  document.querySelectorAll('#mp-mode-grid .mp-opt-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mpMode === activeMode.id);
  });
  document.querySelectorAll('#mp-map-grid .mp-opt-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mpMap === activeMap.id);
  });

  const weaponKeys = $('weapon-keys');
  if (weaponKeys) weaponKeys.textContent = isBf ? '1-9' : '1-5';
  const rpBar = $('menu-rp-role-bar');
  if (rpBar) rpBar.classList.toggle('hidden', isBf);
  const teamBar = $('mp-team-bar');
  if (teamBar) {
    teamBar.classList.toggle('hidden', !isBf);
    teamBar.querySelectorAll('.mp-team-opt').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.team === PLAYER_TEAM);
    });
  }

  const startLabel = document.querySelector('#start-btn .btn-label');
  if (startLabel) startLabel.textContent = 'HOST MATCH';
  const joinLabel = document.querySelector('#join-game-btn span:last-child');
  if (joinLabel) joinLabel.textContent = 'JOIN LOBBY';

  const ruleset = getMpRuleset();
  const rsVal = $('mp-ruleset-val');
  if (rsVal) rsVal.textContent = ruleset.name;
  const badge = $('mp-selected-badge');
  if (badge) badge.textContent = activeMode.name + ' · ' + activeMap.name;
  const summary = $('mp-match-summary');
  if (summary) summary.textContent = 'MODE: ' + activeMode.name + ' · ' + ruleset.name + ' // MAP: ' + activeMap.name;
}

function selectMultiplayerMap(mapId, opts = {}) {
  const map = KC.getMpMap ? KC.getMpMap(mapId) : { id: 'heartland', worldMode: 'bf', name: 'MISSOURI RIVERFRONT' };
  const prevWorldMode = G.gameMode;
  const targetWorldMode = map.worldMode === 'bf' ? 'bf' : 'gtb';
  mpMapId = map.id;
  writeStore('poly_mpMap', map.id);
  G.gameMode = targetWorldMode;
  writeStore('poly_gameMode', targetWorldMode);

  let changed = false;
  if (targetWorldMode === 'bf') {
    changed = applyBfMap(map.id, { ...opts, force: opts.force || prevWorldMode !== 'bf' || !city || city.gameMode !== 'bf' });
  } else if (opts.force || prevWorldMode !== 'gtb' || !city || city.gameMode === 'bf') {
    if (G.mode === 'playing' && !opts.force) {
      notify('MAP', map.name + ' APPLIES NEXT MATCH', 'danger');
    } else {
      teardownWorld();
      city = buildGtbCity();
      G.city = city;
      spawnCars();
      spawnVehicles();
      spawnPeds(city && city.mapData && city.mapData.real ? 64 : 82);
      spawnGangsters(8);
      spawnCityPickups();
      spawnInteriors();
      buildMinimap();
      updateBattlefieldHUD();
      changed = true;
    }
  }

  if (changed) {
    rebuildPlayerRig();
    applyWeaponViewCustomization();
    const spawn = targetWorldMode === 'bf' && city && city.spawnPoints ? city.spawnPoints.player[0] : findSafeSpawn();
    resetPlayer(spawn);
    if (G.mode === 'menu') updateMenuCamera(0);
  }
  syncSessionMapPicker();
  syncMultiplayerSetupUI();
  return changed;
}

function selectBfMap(mapId, opts = {}) {
  return selectMultiplayerMap(mapId, opts);
}

function syncSessionMapPicker() {
  const list = $('session-map-list');
  if (!list) return;
  const active = currentMpMap().id;
  list.querySelectorAll('.map-pick-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.map === active);
  });
  const note = $('session-map-status');
  if (note) {
    const map = currentMpMap();
    note.textContent = map.name + ' · ' + map.tag + ' · ' + map.blurb;
  }
}

function wireSessionMapPicker() {
  const list = $('session-map-list');
  if (!list || list.dataset.wired === '1') return;
  list.dataset.wired = '1';
  list.innerHTML = '';
  for (const map of (KC.MP_MAPS || KC.BF_MAPS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary map-pick-btn';
    btn.dataset.map = map.id;
    const title = document.createElement('strong');
    title.textContent = map.name;
    const sub = document.createElement('small');
    sub.textContent = map.tag + ' · ' + map.blurb;
    btn.append(title, sub);
    btn.addEventListener('click', () => {
      G.sound.ui();
      selectMultiplayerMap(map.id, { announce: false });
    });
    list.appendChild(btn);
  }
  syncSessionMapPicker();
}

function init() {
  const initialMap = KC.getMpMap ? KC.getMpMap(storedMpMapId()) : null;
  mpMapId = initialMap ? initialMap.id : (storedGameMode() === 'bf' ? storedBfMapId() : 'gtb');
  G.gameMode = initialMap ? initialMap.worldMode : readStore('poly_gameMode', 'gtb');
  writeStore('poly_gameMode', G.gameMode);
  writeStore('poly_mpMap', mpMapId);
  G.mpMode = (KC.getMpMode ? KC.getMpMode(readStore('poly_mpMode', KC.DEFAULT_MP_MODE || 'conquest')).id : 'conquest');
  rpRole = readStore('poly_rpRole', 'runner');
  const legacyAim = readStore('poly_aimAssist', '1') === '1';
  player.aimAssistPreset = readStore('polygone_aim_preset', legacyAim ? 'standard' : 'off');
  player.aimAssistEnabled = player.aimAssistPreset !== 'off';
  player.aimResponseCurve = readStore('polygone_aim_curve', 'standard');
  const storedDz = Number.parseFloat(readStore('polygone_stick_deadzone', '0.05'));
  player.stickDeadzone = Number.isFinite(storedDz) ? clamp(storedDz, 0.01, 0.2) : 0.05;
  const storedBest = parseInt(readStore('polygone_best', '0'), 10);
  state.bestCash = Number.isFinite(storedBest) ? storedBest : 0;
  const storedMuted = readStore('polygone_muted', '0') === '1';
  G.muted = storedMuted;
  G.sound.muted = storedMuted;
  G.sound.setMuted(storedMuted);

  if (G.gameMode === 'bf') {
    bfMapId = mpMapId === 'gtb' ? storedBfMapId() : mpMapId;
    city = buildWorldCity(KC.getBfMap(bfMapId));
  } else {
    city = buildGtbCity();
  }
  G.city = city;
  if (G.gameMode === 'bf') {
    bfZones.length = 0;
    if (city.zones) for (const z of city.zones) bfZones.push(z);
    bfScores = { player: 0, enemy: 0 };
    bfTickets = { player: currentBfMap().tickets, enemy: currentBfMap().tickets };
  }
  setupWeapons();
  rebuildPlayerRig();
  spawnCars();
  spawnVehicles();
  if (G.gameMode !== 'bf') {
    spawnPeds(city && city.mapData && city.mapData.real ? 64 : 82);
    spawnGangsters(8);
    spawnCityPickups();
    spawnInteriors();
  } else {
    /* Battlefield: military BLUEFOR & OPFOR squads, zero civilian downtown clutter */
    spawnBattlefieldEnemies();
    spawnBattlefieldAllies(8);
  }
  buildMinimap();
  if (KC.multiplayer) KC.multiplayer.init(scene, G.sound);
  const spawn = G.gameMode === 'bf' && city.spawnPoints ? city.spawnPoints.player[0] : findSafeSpawn();
  resetPlayer(spawn);
  applyWorldSettings(null, false);
  updateDayNightCycle(0.01);
  updateMenuCamera(0);
  updateClock();
  updateArea();
  updateWantedUI();
  updateBattlefieldHUD();
  $('hud').classList.add('hidden');
  $('pointer-hint').classList.add('hidden');
  wireUI();
  loopClock.start();
  requestAnimationFrame(loop);
  console.info('polyGONE PS1 Tactical Engine ready //', G.gameMode.toUpperCase(), '//', (city.zones ? city.zones.length + ' sectors' : 'Metropolis'), '//', cars.length, 'vehicles');
}

async function boot() {
  wireModeScreen();
  const btn = $('start-btn');
  const label = btn ? btn.querySelector('.btn-label') : null;
  if (btn) btn.disabled = true;
  if (label) label.textContent = 'BUILDING WORLD...';
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
  } catch (err) {}
  try {
    init();
    if (btn) btn.disabled = false;
    if (label) label.textContent = 'HOST MATCH';
  } catch (err) {
    G.loadError = err;
    console.error('polyGONE failed to initialize:', err);
    if (label) label.textContent = 'WORLD BUILD FAILED';
    if (btn) btn.disabled = true;
    if ($('mode-screen')) $('mode-screen').classList.add('hidden');
    if ($('start-screen')) $('start-screen').classList.remove('hidden');
  }
}

window.POLYGONE = {
  G,
  state,
  player,
  notify,
  setPlayerTeam,
  renderer,
  scene,
  camera,
  weaponRoot,
  carCockpitRoot,
  get carCockpit() { return carCockpit; },
  get playerRig() { return playerRig; },
  weaponScene,
  weaponCamera,
  weaponGroups,
  keys,
  pointer,
  gamepadState,
  get city() { return city; },
  get activeVehicle() { return activeVehicle; },
  get nearestCar() { return nearestCar; },
  get interiors() { return interiors; },
  get interiorDoors() { return interiorDoors; },
  get activeInterior() { return activeInterior; },
  get bfZones() { return bfZones; },
  get helis() { return helis; },
  get planes() { return planes; },
  get boats() { return boats; },
  get contractMarker() { return contractMarker; },
  get playerRig() { return playerRig; },
  get cars() { return cars; },
  get peds() { return peds; },
  get cops() { return cops; },
  get thugs() { return thugs; },
  get pedBubbles() { return pedBubbles; },
  spawnPedBubble,
  tryShoot,
  updatePlayer,
  updateDrivenCar,
  updateAttachmentPickups,
  findNearestAttachmentPickup,
  spawnAtBase,
  /* Campaign mission hooks */
  beginMission,
  endMission,
  buildNeighbourhood,
  clearMissionProps,
  spawnAlliesNear,
  countHostiles,
  clearHostiles,
  spawnInsertionFlight,
  insertionBusy,
  pushCampaignCheckpoint,
  clearCampaignCheckpoints,
  latestCampaignCheckpoint,
  respawnAtCampaignCheckpoint,
  clearInsertionFlights,
  playCinematicShot,
  stopCinematic,
  spawnRpgPickup,
  playerHasRocket,
  spawnGunship,
  gunshipAlive,
  spawnReliefColumn,
  showBanner,
  loadCampaignSave,
  saveCampaignProgress,
  clearCampaignSave,
  startAct1: () => launchCampaignAct(1),
  allies,
  thugs,
  damageGunship: (n, at) => damageGunship(n, at),
  pickupAttachment,
  updateBattlefield,
  interact,
  startReload,
  switchWeapon,
  toggleFlashlight,
  toggleVisionMode,
  registerVisionCharacter,
  disposeVisionCharacter,
  toggleCameraMode,
  updateStanceHold,
  resetStanceHold,
  cycleZoom,
  cycleOptic,
  cycleWeather,
  setWeather(type, announce = true) {
    if (!WEATHER_TYPES.includes(type)) {
      console.warn('Invalid weather:', type);
      return;
    }
    applyWorldSettings({ weatherMode: type });
    if (announce && G.mode === 'playing') notify('WEATHER', 'CONDITIONS // ' + type);
  },
  cycleTimeOfDay,
  worldSettings,
  WORLD_SETTINGS_OPTIONS,
  applyWorldSettings,
  applyBfMap,
  selectBfMap,
  selectMultiplayerMap,
  setMpMode,
  mpMatch,
  TACTICAL_DOCTRINES,
  computeSquadObjective,
  initMultiplayerModeState,
  triggerEwBlackout,
  clearEwBlackout,
  damageEwJammer,
  ensureFriendlyIff,
  updateEntityTags,
  MP_RULESETS,
  getMpRuleset,
  setMpRuleset,
  getRangeMultiplier,
  getBulletVelocity,
  getTieredBaseDamage,
  resolveHitZone,
  computeWeaponDamage,
  computeWeaponMetrics,
  PLAYER_SPRINT_SPEED,
  OPTICS,
  ATTACHMENTS,
  openGunsmith: () => openGunsmithModal && openGunsmithModal(),
  activateStoppingPower,
  applyRemoteHit,
  activeBullets,
  AIM_ASSIST_PRESETS,
  AIM_RESPONSE_CURVES,
  applyAimResponseCurve,
  evaluateAimAssist,
  setAimAssistPreset,
  setAimResponseCurve,
  setStickDeadzone,
  activeSmokeClouds,
  squadBoard,
  getFireteam,
  assignFireteamRole,
  reportFireteamContact,
  suppressTeamNear,
  findCoverPosition,
  loadCampaignSave,
  saveCampaignProgress,
  clearCampaignSave,
  get mpMode() { return G.mpMode || 'conquest'; },
  get mpMapId() { return mpMapId || storedMpMapId(); },
  get bfMapId() { return bfMapId || storedBfMapId(); },
  get bfMap() { return currentBfMap(); },
  syncWorldSettingsUI,
  addTracer,
  enterCar,
  exitCar,
  handleVehicleKey,
  findNearestVehicle,
  damageVehicle,
  switchVehicleWeapon,
  fireSelectedVehicleWeapon,
  canDriverUseVehicleWeapons,
  mountAllyToVehicle,
  dismountAllyFromVehicle,
  callAllyCrewToVehicle,
  switchPlayerSeat,
  npcWarDebug: {
    launchNpcVehicleAssault,
    launchNpcHeliAssault,
    launchNpcBoatCrew,
    crewNpcVehicle,
    freeVehicleCandidates,
    dismountNpcCrew,
    countNpcDrivenVehicles
  },
  throwGrenade,
  getActiveVehicle: () => activeVehicle,
  getActiveSeat: () => activeSeat,
  getAllies: () => allies,
  getHelis: () => helis,
  getPlanes: () => planes,
  getCars: () => cars,
  getEffects: () => effects,
  startGame,
  pauseGame,
  resumeGame,
  respawn,
  toMenu,
  die,
  addWanted,
  clearWanted,
  startTravel,
  startFight,
  nextContract,
  spawnCopResponse,
  spawnThugs,
  teleport(x, z) {
    if (!city) return;
    if (activeVehicle) {
      activeVehicle.x = x;
      activeVehicle.z = z;
      activeVehicle.group.position.set(x, 0.03, z);
      player.pos.set(x, 0, z);
    } else {
      player.pos.set(x, 0, z);
    }
  },
  setWanted(n) {
    state.wanted = clamp(n, 0, 5);
    state.evadeTimer = 0;
    updateWantedUI();
    if (state.wanted > 0) {
      G.sound.startSiren();
      spawnCopResponse();
    } else {
      clearWanted(true);
    }
  },
  giveCash(n) {
    state.cash += n;
    updateHUD();
  },
  setHealth(n) {
    state.health = clamp(n, 0, 100);
    updateHUD();
  },
  setTime(hours) {
    if (!Number.isFinite(hours)) {
      console.warn('Invalid time of day:', hours);
      return;
    }
    applyWorldSettings({
      dayNightMode: 'CUSTOM_LOCKED',
      startTimeMinutes: ((hours * 60) % 1440 + 1440) % 1440
    });
  }
};

/* Deprecated alias: earlier builds exposed the engine as window.HEARTLAND.
   Kept so old console snippets and integrations keep working. */
window.HEARTLAND = window.POLYGONE;

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
