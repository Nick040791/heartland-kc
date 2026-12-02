extends Node3D
const WeaponsData = preload("res://scripts/weapons_data.gd")
const MuzzleFlashFX = preload("res://scripts/muzzle_flash_fx.gd")
const CharacterModel = preload("res://scripts/character_model.gd")
const LEG_SEG := 0.38
const SOLE_DROP := 0.0
const TOE_LEN := 0.13
const ARM_UPPER := 0.195
const ARM_LOWER := 0.213
## Articulated low-poly character rig with 2-bone analytical arm IK.
##
## Port of KC.buildCustomPersonMesh + KC.applyCharacterPose (js/multiplayer.js).
## Builds the R15-style skeleton — pelvis, spine, chest, head, two-segment
## arms and legs — and grips its chest-anchored weapons with both hands via IK.

const CHAR_OPTIONS := {
	"skins": [0xd6a17a, 0x9a6644, 0x5c3a28, 0xe8c39e, 0x8d5a3b, 0xc98d6b],
	"hairColors": [0x161312, 0x3b261a, 0x6b442a, 0xd4a953, 0xc8232c, 0x2fb899, 0xaab2bd],
	"shirtColors": [0xc8102e, 0x1d5bbf, 0x596a7c, 0x6c3b3b, 0x3e5e50, 0xd99b26, 0x4b3e66, 0x8b5b35],
	"accentColors": [0xffb13b, 0x57e6c2, 0xff5f8f, 0x65b8ff, 0x9df5c8],
	"pantsColors": [0x212938, 0x18191f, 0x3b3226, 0x2f4257, 0x4a4136],
	"militaryPatterns": {
		"woodland": {"armor": 0x2c3627, "shirt": 0x3c4d34},
		"desert": {"armor": 0x75684f, "shirt": 0xa28b64},
		"urban": {"armor": 0x3e484d, "shirt": 0x606a70},
	}
}

const SLOT_PISTOL := 0
const SLOT_RIFLE := 1
const SLOT_SHOTGUN := 2
const SLOT_SNIPER := 3
const SLOT_RPG := 4
const SLOT_SMG := 5
const SLOT_LMG := 6
const SLOT_DMR := 7
const SLOT_AK := 8
const SLOT_DRONE := 9
const WeaponModelLoader = preload("res://scripts/weapon_model_loader.gd")

# slot -> [weapon GLB key, muzzle z, rear z, top y] in the weapon frame (grip at origin, barrel -Z).
const GLB_SPECS := {
	0: ["pistol", -0.203, 0.024, 0.061],
	1: ["m4a1", -0.610, 0.244, 0.073],
	2: ["shotgun", -0.634, 0.244, 0.057],
	3: ["sniper", -0.756, 0.244, 0.057],
	4: ["rpg", -0.760, 0.120, 0.080],
	5: ["smg", -0.398, 0.146, 0.065],
	6: ["m249", -0.731, 0.244, 0.073],
	7: ["mk14", -0.699, 0.244, 0.057],
	8: ["ak47", -0.658, 0.244, 0.073],
}

const MUZZLE_OFFSETS := {
	SLOT_PISTOL: -0.203,
	SLOT_RIFLE: -0.610,
	SLOT_SHOTGUN: -0.634,
	SLOT_SNIPER: -0.756,
	SLOT_RPG: -0.760,
	SLOT_SMG: -0.398,
	SLOT_LMG: -0.731,
	SLOT_DMR: -0.699,
	SLOT_AK: -0.658,
}

# --- skeleton roots -----------------------------------------------------------
var lower_body: Node3D
var upper_body: Node3D
var chest: Node3D
var head_pivot: Node3D

# --- limbs --------------------------------------------------------------------
var left_arm: Node3D
var left_forearm: Node3D
var left_hand: MeshInstance3D
var right_arm: Node3D
var right_forearm: Node3D
var right_hand: MeshInstance3D
var left_leg: Node3D
var left_knee: Node3D
var right_leg: Node3D
var right_knee: Node3D
var left_leg_hitbox: Area3D
var right_leg_hitbox: Area3D

# --- weapons ------------------------------------------------------------------
var weapon_anchor: Node3D
var weapon_models: Array = []          # index -> Node3D
var weapon_finish_mats: Array = []     # index -> Array[StandardMaterial3D]
var weapon_original_cols: Array = []   # index -> Array[Color]
var weapon_attachments: Array = []     # index -> Dictionary[name -> Node3D]
var carried_slots: Array = []
var back_slot := SLOT_RIFLE
var chest_holster: Node3D
var chest_grenade: Node3D
var chest_utility: Node3D
var chest_knife: Node3D
var _weapon_transitions: Array = []
var _draw_blend := 1.0
var muzzle: Node3D
var muzzle_flash: Node3D

# --- state --------------------------------------------------------------------
var military := false
var militia := false
var weapon_index := SLOT_PISTOL
var armed := false
var aiming := false
var owner_actor: Node = null

# --- pose state ---------------------------------------------------------------
var walk_phase := 0.0
var speed_ratio := 0.0
var crouch_blend := 0.0
var cover_blend := 0.0
var prone_blend := 0.0
var aim_blend := 0.0
var blade_yaw := 0.0
var recoil_kick := 0.0
var _muzzle_timer := 0.0
var _breathe_t := 0.0
var character_model: Node3D


func build(opts: Dictionary = {}) -> void:
	for c in get_children():
		c.queue_free()
	military = bool(opts.get("military", false))
	militia = bool(opts.get("militia", false))
	owner_actor = opts.get("owner", owner_actor)
	_weapon_transitions.clear()
	carried_slots = opts.get("carriedSlots", [int(opts.get("weaponIndex", SLOT_PISTOL))] if bool(opts.get("drawn", false)) else []).duplicate()
	back_slot = int(opts.get("weaponIndex", SLOT_RIFLE))
	if back_slot == SLOT_PISTOL or back_slot == SLOT_RPG or back_slot == SLOT_DRONE:
		back_slot = SLOT_RIFLE if carried_slots.has(SLOT_RIFLE) else -1
	var cfg := _config_for(opts)
	var mats := _materials(cfg)
	_build_body(mats, cfg)
	_build_arms(mats)
	_build_legs(mats)
	character_model = CharacterModel.new()
	add_child(character_model)
	if character_model.setup(self):
		for body_part in [lower_body, upper_body]:
			for mesh in body_part.find_children("*", "MeshInstance3D", true, false):
				(mesh as MeshInstance3D).visible = false
	else:
		character_model.queue_free()
		character_model = null
	_build_chest_holster(mats, int(opts.get("grenades", 0)))
	_build_weapons(mats, cfg)
	_build_muzzle()
	_build_hitboxes()
	set_weapon(int(opts.get("weaponIndex", SLOT_PISTOL)), bool(opts.get("drawn", false)))
	set_pose({"dt": 0.016, "hasWeapon": armed, "weaponLowered": not armed})


func _config_for(opts: Dictionary) -> Dictionary:
	var rng := RandomNumberGenerator.new()
	rng.randomize()
	var skins: Array = CHAR_OPTIONS["skins"]
	var hair_cols: Array = CHAR_OPTIONS["hairColors"]
	var shirts: Array = CHAR_OPTIONS["shirtColors"]
	var accents: Array = CHAR_OPTIONS["accentColors"]
	var pants: Array = CHAR_OPTIONS["pantsColors"]
	var pattern: String = String(opts.get("militaryPattern", "woodland"))
	if not CHAR_OPTIONS["militaryPatterns"].has(pattern):
		pattern = "woodland"

	var outfits := ["hoodie", "jacket", "street_tee", "suit", "kc_jersey", "field_jacket"]
	var hairs := ["fade", "cap", "beanie", "hood", "afro", "long", "mohawk", "none"]
	var outfit := String(opts.get("outfit", ""))
	if outfit == "":
		if military:
			outfit = "tactical"
		elif militia:
			outfit = ["field_jacket", "utility_vest", "hoodie", "jacket"][rng.randi_range(0, 3)]
		else:
			outfit = outfits[rng.randi_range(0, outfits.size() - 1)]

	var hair_style := String(opts.get("hairStyle", ""))
	if hair_style == "":
		hair_style = "cap" if (military or militia) else hairs[rng.randi_range(0, hairs.size() - 1)]

	var shirt_val := int(shirts[int(opts.get("shirtIdx", rng.randi_range(0, shirts.size() - 1))) % shirts.size()])
	if opts.has("shirtColor"):
		shirt_val = int(opts["shirtColor"])
	elif militia:
		var militia_shirts := [0x4a5240, 0x3f4636, 0x5a5344, 0x37402f]
		shirt_val = militia_shirts[rng.randi_range(0, militia_shirts.size() - 1)]

	return {
		"skin": int(skins[int(opts.get("skinIdx", rng.randi_range(0, skins.size() - 1))) % skins.size()]),
		"hair": int(hair_cols[int(opts.get("hairColorIdx", rng.randi_range(0, hair_cols.size() - 1))) % hair_cols.size()]),
		"shirt": shirt_val,
		"accent": int(accents[int(opts.get("accentIdx", rng.randi_range(0, accents.size() - 1))) % accents.size()]),
		"pants": int(pants[int(opts.get("pantsIdx", rng.randi_range(0, pants.size() - 1))) % pants.size()]),
		"pattern": pattern,
		"outfit": outfit,
		"hairStyle": hair_style,
		"accessory": String(opts.get("accessory", "shades" if military else "none")),
		"weaponFinish": String(opts.get("weaponFinish", "default")),
		"attachments": opts.get("attachments", []),
		"armorLoadout": String(opts.get("armorLoadout", "standard")),
	}


func _materials(cfg: Dictionary) -> Dictionary:
	var pattern: Dictionary = CHAR_OPTIONS["militaryPatterns"][cfg["pattern"]]
	var armor_col := WeaponsData.hex(int(pattern["armor"])) if military else WeaponsData.hex(0x1d2028)
	var shirt_col := WeaponsData.hex(int(pattern["shirt"])) if military else WeaponsData.hex(int(cfg["shirt"]))
	var pants_col := WeaponsData.hex(0x3a4030) if military else WeaponsData.hex(int(cfg["pants"]))
	var out := {}
	out["skin"] = _mat(WeaponsData.hex(int(cfg["skin"])), 0.85)
	out["shirt"] = _mat(shirt_col, 0.86)
	out["accent"] = _mat(WeaponsData.hex(int(cfg["accent"])), 0.62, 0.22)
	out["pants"] = _mat(pants_col, 0.9)
	out["hair"] = _mat(WeaponsData.hex(int(cfg["hair"])), 0.85)
	out["dark"] = _mat(WeaponsData.hex(0x16181f), 0.65, 0.28)
	out["armor"] = _mat(armor_col, 0.78, 0.18)
	out["steel"] = _mat(WeaponsData.hex(0x5c6470), 0.38, 0.62)
	out["wood"] = _mat(WeaponsData.hex(0x68462e), 0.88)
	out["lmg_box"] = _mat(WeaponsData.hex(0x3b4a32), 0.85)
	out["gold"] = _mat(WeaponsData.hex(0xffc44d), 0.28, 0.85)
	out["white"] = _mat(WeaponsData.hex(0xf0eadc), 0.75)
	out["visor"] = _mat(WeaponsData.hex(0x101820), 0.18, 0.85)
	return out


func _mat(color: Color, roughness: float, metallic: float = 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = roughness
	m.metallic = metallic
	return m


func _box(parent: Node3D, size: Vector3, mat: Material, pos: Vector3) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var mesh := BoxMesh.new()
	mesh.size = size
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)
	return mi


func _cyl(parent: Node3D, top: float, bottom: float, height: float, mat: Material, pos: Vector3, sides: int = 12) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var mesh := CylinderMesh.new()
	mesh.top_radius = top
	mesh.bottom_radius = bottom
	mesh.height = height
	mesh.radial_segments = sides
	mesh.rings = 1
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)
	return mi


func _sphere(parent: Node3D, radius: float, mat: Material, pos: Vector3, sc: Vector3 = Vector3.ONE) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var sp := SphereMesh.new()
	sp.radius = radius
	sp.height = radius * 2.0
	sp.radial_segments = 12
	sp.rings = 6
	mi.mesh = sp
	mi.material_override = mat
	mi.position = pos
	mi.scale = sc
	parent.add_child(mi)
	return mi


# ------------------------------------------------------------------- body ----
func _build_body(m: Dictionary, cfg: Dictionary) -> void:
	lower_body = Node3D.new()
	lower_body.name = "LowerBody"
	lower_body.position = Vector3(0, 0.78, 0)
	add_child(lower_body)

	upper_body = Node3D.new()
	upper_body.name = "UpperBody"
	upper_body.position = Vector3(0, 0.80, 0)
	add_child(upper_body)

	chest = Node3D.new()
	chest.name = "Chest"
	upper_body.add_child(chest)

	# Tapered athletic torso + abdomen + neck + belt (slim enough to clear x=+-0.26 shoulders).
	var torso := _cyl(chest, 0.200, 0.165, 0.44, m["shirt"], Vector3(0, 0.43, 0))
	torso.scale = Vector3(1.04, 1.0, 0.68)
	var abdomen := _cyl(chest, 0.165, 0.160, 0.20, m["shirt"], Vector3(0, 0.12, 0))
	abdomen.scale = Vector3(1.04, 1.0, 0.70)
	_cyl(chest, 0.082, 0.095, 0.15, m["dark"] if military else m["skin"], Vector3(0, 0.69, 0))
	var belt := _cyl(chest, 0.175, 0.175, 0.065, m["dark"], Vector3(0, 0.03, 0))
	belt.scale = Vector3(1.06, 1.0, 0.72)

	# Pelvis/hips on lower_body
	var hips := _cyl(lower_body, 0.175, 0.185, 0.20, m["pants"], Vector3(0, -0.02, 0))
	hips.scale = Vector3(1.06, 1.0, 0.72)

	var outfit: String = String(cfg["outfit"])
	if military or outfit == "tactical":
		var vest := _cyl(chest, 0.215, 0.185, 0.44, m["armor"], Vector3(0, 0.42, 0))
		vest.scale = Vector3(1.05, 1.0, 0.72)
		_box(chest, Vector3(0.24, 0.32, 0.045), m["armor"], Vector3(0, 0.43, -0.145))
		_box(chest, Vector3(0.24, 0.34, 0.055), m["armor"], Vector3(0, 0.43, 0.145))
		var gorget := _cyl(chest, 0.130, 0.175, 0.09, m["armor"], Vector3(0, 0.65, 0))
		gorget.scale = Vector3(1.04, 1.0, 0.72)
		for px in [-0.082, 0.0, 0.082]:
			_box(chest, Vector3(0.068, 0.13, 0.055), m["dark"], Vector3(px, 0.28, -0.17))
		# Hydration / tactical pack on back
		_box(chest, Vector3(0.22, 0.32, 0.10), m["armor"], Vector3(0, 0.43, 0.19))
		# Slim comms antenna + holster
		_cyl(chest, 0.006, 0.009, 0.44, m["dark"], Vector3(0.09, 0.74, 0.18), 6)
		_box(chest, Vector3(0.065, 0.13, 0.09), m["dark"], Vector3(0.19, 0.03, -0.02))
	elif outfit == "jacket":
		var collar := _cyl(chest, 0.15, 0.22, 0.12, m["accent"], Vector3(0, 0.64, 0.01))
		collar.scale = Vector3(1.1, 1.0, 0.74)
		_box(chest, Vector3(0.045, 0.58, 0.035), m["accent"], Vector3(0, 0.36, -0.165))
	elif outfit == "hoodie":
		_box(chest, Vector3(0.30, 0.18, 0.035), m["accent"], Vector3(0, 0.20, -0.155))
		_cyl(chest, 0.15, 0.19, 0.14, m["accent"], Vector3(0, 0.68, 0.10))
	elif outfit == "kc_jersey":
		var stripe := _cyl(chest, 0.248, 0.23, 0.09, m["accent"], Vector3(0, 0.50, 0))
		stripe.scale = Vector3(1.12, 1.0, 0.72)
		_box(chest, Vector3(0.18, 0.22, 0.035), m["accent"], Vector3(0, 0.38, -0.165))
	elif outfit == "suit":
		_box(chest, Vector3(0.14, 0.48, 0.035), m["white"], Vector3(0, 0.42, -0.158))
		_box(chest, Vector3(0.042, 0.38, 0.040), m["accent"], Vector3(0, 0.40, -0.165))
	elif outfit == "field_jacket" or outfit == "utility_vest":
		_box(chest, Vector3(0.32, 0.42, 0.06), m["shirt"] if outfit == "field_jacket" else m["armor"], Vector3(0, 0.39, -0.15))
		for px in [-0.10, 0.10]:
			_box(chest, Vector3(0.10, 0.10, 0.04), m["accent"], Vector3(px, 0.28, -0.185))

	var armor_loadout := String(cfg.get("armorLoadout", "standard"))
	if armor_loadout in ["light", "heavy"] and not military:
		_box(chest, Vector3(0.30, 0.39, 0.09), m["armor"], Vector3(0, 0.42, -0.18))
		for px in [-0.11, 0.11]:
			_box(chest, Vector3(0.10, 0.13, 0.07), m["dark"], Vector3(px, 0.28, -0.22))

	# Smooth sculpted Head (eliminating boxy pink gap + huge ears).
	head_pivot = Node3D.new()
	head_pivot.name = "Head"
	head_pivot.position = Vector3(0, 0.74, 0)
	chest.add_child(head_pivot)
	_sphere(head_pivot, 0.135, m["skin"], Vector3(0, 0.19, 0.0), Vector3(0.95, 1.08, 1.02))
	# Covered balaclava / chin for military, clean jaw for civilian
	var jaw_mat: Material = m["dark"] if military else m["skin"]
	var jaw := _cyl(head_pivot, 0.125, 0.095, 0.115, jaw_mat, Vector3(0, 0.095, -0.008), 10)
	jaw.scale = Vector3(0.95, 1.0, 1.04)
	if not military:
		for ox in [-0.045, 0.045]:
			_box(head_pivot, Vector3(0.028, 0.018, 0.015), m["dark"], Vector3(ox, 0.20, -0.128))
		_box(head_pivot, Vector3(0.022, 0.035, 0.024), m["skin"], Vector3(0, 0.175, -0.135))

	if armor_loadout == "heavy" and not military:
		_sphere(head_pivot, 0.153, m["armor"], Vector3(0, 0.30, 0.006), Vector3(1.02, 0.78, 1.10))
		_box(head_pivot, Vector3(0.22, 0.045, 0.04), m["dark"], Vector3(0, 0.23, -0.13))
	var hair_style: String = String(cfg["hairStyle"])
	if military:
		# Sleek PASGT/OPS-CORE helmet seated low over the brow (covers scalp cleanly)
		_sphere(head_pivot, 0.152, m["armor"], Vector3(0, 0.215, 0.006), Vector3(1.02, 0.86, 1.12))
		_cyl(head_pivot, 0.156, 0.160, 0.055, m["armor"], Vector3(0, 0.20, 0.008), 12)
		# Compact ear-pro cups flush against helmet sides
		for sx in [-0.145, 0.145]:
			_cyl(head_pivot, 0.042, 0.042, 0.032, m["dark"], Vector3(sx, 0.155, 0.005), 10).rotation.z = PI * 0.5
		# Front NVG shroud & sleek tinted goggles
		_box(head_pivot, Vector3(0.055, 0.048, 0.028), m["dark"], Vector3(0, 0.235, -0.158))
		_box(head_pivot, Vector3(0.21, 0.052, 0.035), m["visor"], Vector3(0, 0.185, -0.136))
	elif hair_style == "fade":
		var top := _cyl(head_pivot, 0.132, 0.138, 0.085, m["hair"], Vector3(0, 0.285, 0.006), 12)
		top.scale = Vector3(0.96, 1.0, 1.04)
	elif hair_style == "cap":
		var cap := _cyl(head_pivot, 0.155, 0.178, 0.12, m["hair"], Vector3(0, 0.33, 0.01), 7)
		cap.scale = Vector3(0.98, 1.0, 1.08)
		_box(head_pivot, Vector3(0.28, 0.028, 0.17), m["accent"], Vector3(0, 0.28, -0.21))
	elif hair_style == "beanie":
		var bn := _cyl(head_pivot, 0.13, 0.185, 0.18, m["hair"], Vector3(0, 0.35, 0.01), 7)
		bn.scale = Vector3(0.98, 1.0, 1.08)
		_cyl(head_pivot, 0.188, 0.188, 0.06, m["accent"], Vector3(0, 0.28, 0.01), 7)
	elif hair_style == "hood":
		_cyl(head_pivot, 0.19, 0.22, 0.38, m["hair"], Vector3(0, 0.21, 0.03), 7)
	elif hair_style == "afro":
		var fro := MeshInstance3D.new()
		var sp := SphereMesh.new()
		sp.radius = 0.24
		sp.height = 0.44
		sp.radial_segments = 7
		sp.rings = 4
		fro.mesh = sp
		fro.material_override = m["hair"]
		fro.position = Vector3(0, 0.35, 0.02)
		head_pivot.add_child(fro)
	elif hair_style == "mohawk":
		_box(head_pivot, Vector3(0.09, 0.18, 0.29), m["hair"], Vector3(0, 0.40, 0.01))
	elif hair_style == "long":
		_cyl(head_pivot, 0.16, 0.18, 0.12, m["hair"], Vector3(0, 0.34, 0), 7)
		_box(head_pivot, Vector3(0.28, 0.34, 0.10), m["hair"], Vector3(0, 0.16, 0.13))

	var acc: String = String(cfg["accessory"])
	if acc == "shades" and not military:
		_box(head_pivot, Vector3(0.31, 0.075, 0.05), m["dark"], Vector3(0, 0.205, -0.155))
	elif acc == "chain":
		var chain := MeshInstance3D.new()
		var tor := TorusMesh.new()
		tor.inner_radius = 0.11
		tor.outer_radius = 0.145
		tor.rings = 8
		tor.ring_segments = 4
		chain.mesh = tor
		chain.material_override = m["gold"]
		chain.rotation.x = PI * 0.45
		chain.position = Vector3(0, 0.62, -0.05)
		chest.add_child(chain)
	elif acc == "backpack" and not military:
		_box(chest, Vector3(0.36, 0.46, 0.20), m["dark"], Vector3(0, 0.38, 0.23))
		_box(chest, Vector3(0.28, 0.14, 0.22), m["accent"], Vector3(0, 0.45, 0.23))
	elif acc == "bandana":
		_cyl(head_pivot, 0.155, 0.135, 0.13, m["accent"], Vector3(0, 0.10, -0.01), 7)


# ------------------------------------------------------------------- arms ----
func _build_arms(m: Dictionary) -> void:
	var made := _make_arm(m, -0.185)
	left_arm = made[0]
	left_forearm = made[1]
	left_hand = made[2]
	made = _make_arm(m, 0.185)
	right_arm = made[0]
	right_forearm = made[1]
	right_hand = made[2]


func _make_arm(m: Dictionary, x: float) -> Array:
	var shoulder := Node3D.new()
	shoulder.position = Vector3(x, 0.60, 0)
	chest.add_child(shoulder)
	var sleeve_mat: Material = m["armor"] if military else m["shirt"]
	_sphere(shoulder, 0.082, sleeve_mat, Vector3.ZERO, Vector3(1.0, 1.05, 1.0))

	var upper_len := ARM_UPPER
	var lower_len := ARM_LOWER
	_cyl(shoulder, 0.070, 0.058, upper_len, sleeve_mat, Vector3(0, -upper_len * 0.5, 0))
	if military:
		_cyl(shoulder, 0.078, 0.072, 0.12, m["armor"], Vector3(0, -0.06, 0))

	var elbow := Node3D.new()
	elbow.position = Vector3(0, -upper_len, 0)
	shoulder.add_child(elbow)
	_sphere(elbow, 0.058, m["dark"] if military else sleeve_mat, Vector3.ZERO)
	_cyl(elbow, 0.058, 0.044, lower_len, m["shirt"], Vector3(0, -lower_len * 0.5, 0))
	if not military:
		_cyl(elbow, 0.050, 0.048, 0.04, m["accent"], Vector3(0, -lower_len + 0.05, 0))
	var hand := _box(elbow, Vector3(0.072, 0.088, 0.078), m["dark"] if military else m["skin"], Vector3(0, -lower_len, 0))
	return [shoulder, elbow, hand]


# ------------------------------------------------------------------- legs ----
func _build_legs(m: Dictionary) -> void:
	var made := _make_leg(m, -0.115)
	left_leg = made[0]
	left_knee = made[1]
	made = _make_leg(m, 0.115)
	right_leg = made[0]
	right_knee = made[1]


## Raycasts both boot soles down; when a boot is sunk into ground/objects the
## rig root is lifted (and tilted toward the higher boot) so the soles rest on
## the surface instead of clipping through it.
func _ground_feet(on_ground: bool) -> void:
	if left_knee == null or right_knee == null:
		return
	if not on_ground:
		return
	var space := get_world_3d().direct_space_state if is_inside_tree() and get_world_3d() else null
	if space == null:
		return
	var q := PhysicsRayQueryParameters3D.new()
	q.collision_mask = 1
	var soles: Array = []
	var grounds: Array = []
	var hip_y := global_position.y
	for knee in [left_knee, right_knee]:
		var sole: Vector3 = (knee as Node3D).to_global(Vector3(0, -LEG_SEG - 0.015, 0))
		soles.append(sole)
		q.from = Vector3(sole.x, hip_y + 1.25, sole.z)
		q.to = Vector3(sole.x, hip_y - 1.2, sole.z)
		var hit := space.intersect_ray(q)
		grounds.append(float(hit["position"].y) if not hit.is_empty() else INF)
	var lift := 0.0
	var g_l: float = grounds[0]
	var g_r: float = grounds[1]
	for i in range(2):
		var g: float = grounds[i]
		if g == INF:
			continue
		var sole_y: float = (soles[i] as Vector3).y
		if g > sole_y + 0.02:
			lift = maxf(lift, g - sole_y)
	if lift > 0.0:
		global_position.y = lerpf(global_position.y, global_position.y + clampf(lift, 0.0, 0.5), 0.35)
	# Tilt the root toward the higher boot so both soles can touch down.
	if g_l != INF and g_r != INF:
		var diff := g_r - g_l
		if absf(diff) < 1.0 and absf(diff) > 0.01:
			rotation.x = lerpf(rotation.x, clampf(-diff * 0.30, -0.30, 0.30), 0.25)
			rotation.z = lerpf(rotation.z, clampf(diff * 0.30, -0.30, 0.30), 0.25)


func _make_leg(m: Dictionary, x: float) -> Array:
	var hip := Node3D.new()
	hip.position = Vector3(x, -0.02, 0)
	lower_body.add_child(hip)
	_sphere(hip, 0.095, m["pants"], Vector3(0, -0.01, 0))
	var thigh_len := 0.38
	var shin_len := 0.38
	_cyl(hip, 0.098, 0.078, thigh_len, m["pants"], Vector3(0, -thigh_len * 0.5, 0))

	var knee := Node3D.new()
	knee.position = Vector3(0, -thigh_len, 0)
	hip.add_child(knee)
	_sphere(knee, 0.072, m["dark"] if military else m["pants"], Vector3.ZERO)
	_box(knee, Vector3(0.095, 0.08, 0.045), m["dark"], Vector3(0, -0.01, -0.068))
	_cyl(knee, 0.075, 0.058, shin_len, m["pants"], Vector3(0, -shin_len * 0.5, 0))
	var boot_col: Material = m["dark"] if military else m["accent"]
	_box(knee, Vector3(0.115, 0.095, 0.22), boot_col, Vector3(0, -shin_len + 0.03, -0.035))
	_box(knee, Vector3(0.122, 0.03, 0.235), m["dark"], Vector3(0, -shin_len - 0.015, -0.035))
	return [hip, knee]


# ---------------------------------------------------------------- weapons ----
func _build_weapons(m: Dictionary, cfg: Dictionary) -> void:
	weapon_anchor = Node3D.new()
	weapon_anchor.name = "WeaponAnchor"
	weapon_anchor.position = Vector3(0.10, 0.36, -0.28)
	weapon_anchor.scale = Vector3.ONE * 1.05
	weapon_anchor.rotation_order = EULER_ORDER_YXZ
	chest.add_child(weapon_anchor)

	weapon_models = []
	weapon_models.resize(10)
	weapon_finish_mats = []
	weapon_finish_mats.resize(10)
	weapon_original_cols = []
	weapon_original_cols.resize(10)
	weapon_attachments = []
	weapon_attachments.resize(10)

	# 0 — pistol
	var pistol := Node3D.new()
	var p_steel := (m["steel"] as StandardMaterial3D).duplicate()
	var p_dark := (m["dark"] as StandardMaterial3D).duplicate()
	_box(pistol, Vector3(0.048, 0.065, 0.25), p_steel, Vector3(0, 0.03, -0.11))
	var grip := _box(pistol, Vector3(0.044, 0.125, 0.07), p_dark, Vector3(0, -0.04, -0.02))
	grip.rotation.x = 0.22
	_box(pistol, Vector3(0.018, 0.025, 0.025), p_dark, Vector3(0, 0.075, -0.21))
	_box(pistol, Vector3(0.038, 0.025, 0.055), p_steel, Vector3(0, -0.11, -0.01))
	_reg_weapon(SLOT_PISTOL, pistol, [p_steel, p_dark])

	# 1 — carbine (M4A1)
	var rifle := Node3D.new()
	var r_dark := (m["dark"] as StandardMaterial3D).duplicate()
	var r_steel := (m["steel"] as StandardMaterial3D).duplicate()
	_box(rifle, Vector3(0.062, 0.095, 0.38), r_dark, Vector3(0, 0.01, -0.12))
	_box(rifle, Vector3(0.056, 0.068, 0.28), r_dark, Vector3(0, 0.015, -0.40))
	_barrel(rifle, 0.014, 0.24, r_steel, Vector3(0, 0.02, -0.62))
	_box(rifle, Vector3(0.044, 0.048, 0.11), r_dark, Vector3(0, 0.08, -0.10))
	var mag := _box(rifle, Vector3(0.042, 0.16, 0.065), r_steel, Vector3(0, -0.095, -0.18))
	mag.rotation.x = 0.2
	var r_grip := _box(rifle, Vector3(0.04, 0.11, 0.055), r_dark, Vector3(0, -0.075, 0.0))
	r_grip.rotation.x = 0.24
	_box(rifle, Vector3(0.052, 0.10, 0.24), r_dark, Vector3(0, -0.005, 0.18))
	_reg_weapon(SLOT_RIFLE, rifle, [r_dark, r_steel])

	# 2 — shotgun
	var shotgun := Node3D.new()
	var s_dark := (m["dark"] as StandardMaterial3D).duplicate()
	var s_steel := (m["steel"] as StandardMaterial3D).duplicate()
	var s_arm := (m["armor"] as StandardMaterial3D).duplicate()
	_box(shotgun, Vector3(0.064, 0.088, 0.34), s_dark, Vector3(0, 0.01, -0.10))
	_barrel(shotgun, 0.018, 0.56, s_steel, Vector3(0, 0.032, -0.50))
	_barrel(shotgun, 0.016, 0.44, s_dark, Vector3(0, -0.004, -0.44))
	_box(shotgun, Vector3(0.068, 0.068, 0.20), s_arm, Vector3(0, -0.008, -0.42))
	var s_stk := _box(shotgun, Vector3(0.054, 0.105, 0.28), s_dark, Vector3(0, -0.02, 0.18))
	s_stk.rotation.x = -0.08
	_reg_weapon(SLOT_SHOTGUN, shotgun, [s_dark, s_steel, s_arm])

	# 3 — sniper
	var sniper := Node3D.new()
	var sn_arm := (m["armor"] as StandardMaterial3D).duplicate()
	var sn_steel := (m["steel"] as StandardMaterial3D).duplicate()
	_box(sniper, Vector3(0.060, 0.085, 0.44), sn_arm, Vector3(0, 0.005, -0.14))
	_barrel(sniper, 0.016, 0.62, sn_steel, Vector3(0, 0.025, -0.62))
	_barrel(sniper, 0.028, 0.28, m["dark"], Vector3(0, 0.088, -0.14))
	_box(sniper, Vector3(0.056, 0.115, 0.28), sn_arm, Vector3(0, -0.015, 0.19))
	_box(sniper, Vector3(0.045, 0.10, 0.075), m["dark"], Vector3(0, -0.075, -0.18))
	_reg_weapon(SLOT_SNIPER, sniper, [sn_arm, sn_steel])

	# 4 — RPG
	var rpg := Node3D.new()
	var rpg_arm := (m["armor"] as StandardMaterial3D).duplicate()
	var tube := _barrel(rpg, 0.043, 0.67, rpg_arm, Vector3(0, 0.035, -0.24))
	tube.rotation.x = PI * 0.5
	var warhead := MeshInstance3D.new()
	var cone := CylinderMesh.new()
	cone.top_radius = 0.0
	cone.bottom_radius = 0.06
	cone.height = 0.18
	cone.radial_segments = 7
	warhead.mesh = cone
	warhead.material_override = rpg_arm
	warhead.rotation.x = -PI * 0.5
	warhead.position = Vector3(0, 0.035, -0.66)
	rpg.add_child(warhead)
	var rpg_grip := _box(rpg, Vector3(0.042, 0.11, 0.06), m["wood"], Vector3(0, -0.055, 0.04))
	rpg_grip.rotation.x = 0.2
	_box(rpg, Vector3(0.05, 0.07, 0.20), m["wood"], Vector3(0, -0.01, -0.29))
	_reg_weapon(SLOT_RPG, rpg, [rpg_arm])

	# 5 — SMG
	var smg := Node3D.new()
	var smg_dark := (m["dark"] as StandardMaterial3D).duplicate()
	var smg_steel := (m["steel"] as StandardMaterial3D).duplicate()
	_box(smg, Vector3(0.056, 0.082, 0.30), smg_dark, Vector3(0, 0.015, -0.10))
	_barrel(smg, 0.012, 0.22, smg_steel, Vector3(0, 0.025, -0.34))
	_box(smg, Vector3(0.036, 0.16, 0.048), smg_steel, Vector3(0, -0.09, -0.04))
	_box(smg, Vector3(0.046, 0.085, 0.16), m["armor"], Vector3(0, 0.01, 0.10))
	_reg_weapon(SLOT_SMG, smg, [smg_dark, smg_steel])

	# 6 — LMG
	var lmg := Node3D.new()
	var lmg_dark := (m["dark"] as StandardMaterial3D).duplicate()
	var lmg_arm := (m["armor"] as StandardMaterial3D).duplicate()
	_box(lmg, Vector3(0.082, 0.105, 0.42), lmg_dark, Vector3(0, 0.01, -0.14))
	_box(lmg, Vector3(0.072, 0.085, 0.28), lmg_arm, Vector3(0, 0.015, -0.44))
	_barrel(lmg, 0.018, 0.36, m["steel"], Vector3(0, 0.028, -0.72))
	_box(lmg, Vector3(0.11, 0.135, 0.14), m["lmg_box"], Vector3(0, -0.09, -0.18))
	_box(lmg, Vector3(0.064, 0.10, 0.24), lmg_dark, Vector3(0, -0.01, 0.18))
	_reg_weapon(SLOT_LMG, lmg, [lmg_dark, lmg_arm])

	# 7 — DMR
	var dmr := Node3D.new()
	var dmr_arm := (m["armor"] as StandardMaterial3D).duplicate()
	_box(dmr, Vector3(0.062, 0.088, 0.44), dmr_arm, Vector3(0, 0.008, -0.14))
	_barrel(dmr, 0.014, 0.48, m["steel"], Vector3(0, 0.026, -0.58))
	_barrel(dmr, 0.026, 0.24, m["dark"], Vector3(0, 0.085, -0.14))
	_box(dmr, Vector3(0.044, 0.125, 0.075), m["dark"], Vector3(0, -0.085, -0.17))
	_box(dmr, Vector3(0.054, 0.10, 0.24), dmr_arm, Vector3(0, -0.01, 0.18))
	_reg_weapon(SLOT_DMR, dmr, [dmr_arm])

	# 8 — AK-47
	var ak := Node3D.new()
	var ak_dark := (m["dark"] as StandardMaterial3D).duplicate()
	var ak_wood := (m["wood"] as StandardMaterial3D).duplicate()
	_box(ak, Vector3(0.064, 0.09, 0.32), ak_dark, Vector3(0, 0.01, -0.10))
	_box(ak, Vector3(0.065, 0.075, 0.25), ak_wood, Vector3(0, 0.01, -0.37))
	_box(ak, Vector3(0.052, 0.10, 0.25), ak_wood, Vector3(0, -0.01, 0.18))
	var ak_grip := _box(ak, Vector3(0.04, 0.10, 0.06), ak_wood, Vector3(0, -0.08, 0.01))
	ak_grip.rotation.x = 0.2
	var ak_mag := _box(ak, Vector3(0.045, 0.16, 0.10), m["steel"], Vector3(0, -0.10, -0.17))
	ak_mag.rotation.x = -0.25
	_barrel(ak, 0.013, 0.32, ak_dark, Vector3(0, 0.025, -0.65))
	_reg_weapon(SLOT_AK, ak, [ak_dark, ak_wood])

	# NPCs do not carry drones, so only build this model for equipped rigs.
	if carried_slots.has(SLOT_DRONE):
		var drone := Node3D.new()
		var drone_mat := (m["dark"] as StandardMaterial3D).duplicate()
		_box(drone, Vector3(0.20, 0.08, 0.24), drone_mat, Vector3.ZERO)
		for x in [-1.0, 1.0]:
			for z in [-1.0, 1.0]:
				_box(drone, Vector3(0.17, 0.025, 0.035), drone_mat, Vector3(x * 0.14, 0.0, z * 0.11))
				_box(drone, Vector3(0.13, 0.015, 0.13), drone_mat, Vector3(x * 0.21, 0.025, z * 0.11))
		_reg_weapon(SLOT_DRONE, drone, [drone_mat])

	# Build attachment overlays per weapon slot.
	for i in range(weapon_models.size()):
		var w: Node3D = weapon_models[i]
		if w == null:
			continue
		w.visible = false
		weapon_anchor.add_child(w)
		_apply_glb_model(w, i)
		var muz := float(MUZZLE_OFFSETS.get(i, -0.7))
		var att_dict := {}
		if i != SLOT_RPG and i != SLOT_DRONE:
			var sup := _barrel(w, 0.017, 0.12, m["dark"], Vector3(0, 0.025, muz - 0.05))
			var brk := _box(w, Vector3(0.029, 0.029, 0.052), m["steel"], Vector3(0, 0.025, muz - 0.02))
			var hvb := _barrel(w, 0.014, 0.14, m["steel"], Vector3(0, 0.025, muz + 0.06))
			var scp := _barrel(w, 0.02, 0.10, m["dark"], Vector3(0, 0.078, -0.078))
			var fg := _box(w, Vector3(0.026, 0.078, 0.033), m["dark"], Vector3(0, -0.052, -0.254))
			var ang := _box(w, Vector3(0.027, 0.033, 0.072), m["dark"], Vector3(0, -0.036, -0.247))
			ang.rotation.x = 0.45
			var las := _box(w, Vector3(0.023, 0.021, 0.052), m["dark"], Vector3(0.029, 0.025, -0.221))
			var ext := _box(w, Vector3(0.026, 0.065, 0.039), m["dark"], Vector3(0, -0.117, -0.013 if i == SLOT_PISTOL else -0.117))
			att_dict = {
				"silencer": sup, "muzzle_brake": brk, "heavy_barrel": hvb,
				"scope": scp, "grip": fg, "angled_grip": ang, "laser": las, "extmag": ext,
			}
			for node in att_dict.values():
				node.visible = false
		weapon_attachments[i] = att_dict

	apply_weapon_customization(String(cfg["weaponFinish"]), cfg["attachments"])


## Swaps the procedural boxes of a slot for its GLB model; keeps them if the asset is missing.
func _apply_glb_model(w: Node3D, slot: int) -> void:
	if not GLB_SPECS.has(slot):
		return
	var s: Array = GLB_SPECS[slot]
	var glb := WeaponModelLoader.build(String(s[0]), float(s[1]), float(s[2]), float(s[3]))
	if glb == null:
		for c in w.get_children():
			if c is MeshInstance3D:
				(c as MeshInstance3D).position *= 0.8 if slot == SLOT_RPG else 0.65
				(c as MeshInstance3D).scale *= 0.8 if slot == SLOT_RPG else 0.65
		return
	for c in w.get_children():
		if c is MeshInstance3D:
			(c as MeshInstance3D).visible = false
	w.add_child(glb)


func _reg_weapon(slot: int, node: Node3D, mats: Array) -> void:
	weapon_models[slot] = node
	weapon_finish_mats[slot] = mats
	var orig: Array = []
	for mat in mats:
		orig.append((mat as StandardMaterial3D).albedo_color)
	weapon_original_cols[slot] = orig


func apply_weapon_customization(finish_id: String, attachments: Array, only_slot: int = -1) -> void:
	var f_col := WeaponsData.finish_color(finish_id)
	for i in range(weapon_models.size()):
		if weapon_models[i] == null or (only_slot >= 0 and i != only_slot):
			continue
		var mats: Array = weapon_finish_mats[i]
		var origs: Array = weapon_original_cols[i]
		for k in range(mats.size()):
			var mat := mats[k] as StandardMaterial3D
			mat.albedo_color = WeaponsData.hex(f_col) if f_col >= 0 else origs[k]
		var att_dict: Dictionary = weapon_attachments[i]
		for att_name in att_dict.keys():
			var node: Node3D = att_dict[att_name]
			if i == SLOT_RPG:
				node.visible = false
			elif att_name == "muzzle_brake":
				node.visible = attachments.has("muzzle_brake") and not attachments.has("silencer")
			elif att_name == "scope":
				node.visible = attachments.has("scope") and i != SLOT_SNIPER and i != SLOT_DMR
			else:
				node.visible = attachments.has(att_name)


func _barrel(parent: Node3D, radius: float, length: float, mat: Material, pos: Vector3) -> MeshInstance3D:
	var mi := _cyl(parent, radius, radius, length, mat, pos, 6)
	mi.rotation.x = PI * 0.5
	return mi


func _build_muzzle() -> void:
	muzzle = Node3D.new()
	muzzle.name = "Muzzle"
	weapon_anchor.add_child(muzzle)
	muzzle_flash = MuzzleFlashFX.create_3d_flash(muzzle, Vector3.ZERO, 0.85, false)


func _build_chest_holster(m: Dictionary, grenade_count: int) -> void:
	chest_holster = Node3D.new()
	chest_holster.name = "ChestHolster"
	chest.add_child(chest_holster)
	chest_utility = Node3D.new()
	chest_utility.name = "ChestUtilityPouch"
	chest_utility.position = Vector3(-0.19, 0.20, -0.22)
	chest.add_child(chest_utility)
	_box(chest_utility, Vector3(0.13, 0.17, 0.08), m["dark"], Vector3.ZERO)
	_box(chest_utility, Vector3(0.14, 0.035, 0.09), m["armor"], Vector3(0, 0.035, -0.005))
	chest_utility.visible = military or militia
	chest_grenade = Node3D.new()
	chest_grenade.name = "ChestGrenade"
	chest_grenade.position = Vector3(0.13, 0.30, -0.21)
	chest_holster.add_child(chest_grenade)
	_cyl(chest_grenade, 0.035, 0.045, 0.12, m["dark"], Vector3.ZERO, 6)
	_box(chest_grenade, Vector3(0.025, 0.025, 0.025), m["metal"] if m.has("metal") else m["dark"], Vector3(0, 0.07, 0))
	chest_knife = Node3D.new()
	chest_knife.name = "ChestSheathedKnife"
	chest_knife.position = Vector3(-0.15, 0.24, -0.23)
	chest_holster.add_child(chest_knife)
	_box(chest_knife, Vector3(0.035, 0.025, 0.22), m["steel"], Vector3(0, 0, -0.055))
	_box(chest_knife, Vector3(0.12, 0.035, 0.035), m["dark"], Vector3(0, 0, 0.04))
	_box(chest_knife, Vector3(0.04, 0.035, 0.10), m["dark"], Vector3(0, 0, 0.105))
	set_grenade_count(grenade_count)


func set_grenade_count(count: int) -> void:
	if is_instance_valid(chest_grenade):
		chest_grenade.visible = count > 0


func _build_hitboxes() -> void:
	_add_hitbox(head_pivot, "head", 0.22, Vector3(0, 0.18, 0))
	_add_hitbox(chest, "torso", 0.34, Vector3(0, 0.36, 0))
	_add_hitbox(left_arm, "limb", 0.16, Vector3(0, -0.14, 0))
	_add_hitbox(right_arm, "limb", 0.16, Vector3(0, -0.14, 0))
	left_leg_hitbox = _add_hitbox(left_leg, "limb", 0.16, Vector3(0, -0.28, 0))
	right_leg_hitbox = _add_hitbox(right_leg, "limb", 0.16, Vector3(0, -0.28, 0))


func _add_hitbox(parent: Node3D, part: String, radius: float, offset: Vector3) -> Area3D:
	if parent == null:
		return null
	var area := Area3D.new()
	area.collision_layer = 8   # layer 4: character hitboxes
	area.collision_mask = 0
	area.monitoring = false
	area.monitorable = true
	area.position = offset
	area.set_meta("hit_part", part)
	area.set_meta("owner_actor", owner_actor)
	var col := CollisionShape3D.new()
	var sp := SphereShape3D.new()
	sp.radius = radius
	col.shape = sp
	area.add_child(col)
	parent.add_child(area)
	return area


func set_owner_actor(actor: Node) -> void:
	owner_actor = actor
	for area in find_children("*", "Area3D", true, false):
		area.set_meta("owner_actor", actor)


func muzzle_position() -> Vector3:
	if muzzle == null:
		return global_position + Vector3(0, 1.3, 0)
	var offset := float(MUZZLE_OFFSETS.get(weapon_index, -0.7))
	return weapon_anchor.to_global(Vector3(0, 0.025, offset))


func set_weapon(index: int, drawn: bool = true) -> void:
	var next_slot := clampi(index, 0, weapon_models.size() - 1)
	var changed := next_slot != weapon_index or drawn != armed
	weapon_index = next_slot
	armed = drawn
	if drawn and not carried_slots.has(next_slot):
		carried_slots.append(next_slot)
	if next_slot != SLOT_PISTOL and next_slot != SLOT_RPG and next_slot != SLOT_DRONE and carried_slots.has(next_slot):
		back_slot = next_slot
	if changed:
		_weapon_transitions.clear()
	for i in range(weapon_models.size()):
		var w: Node3D = weapon_models[i]
		if w == null:
			continue
		var held := drawn and i == weapon_index and i != SLOT_DRONE
		var holstered := carried_slots.has(i) and not held and (i == SLOT_PISTOL or i == SLOT_RPG or i == SLOT_DRONE or i == back_slot)
		var was_visible := w.visible and w.is_inside_tree() and w.is_visible_in_tree()
		var old_global := w.global_position if was_visible else Vector3.ZERO
		var parent := weapon_anchor if held or not holstered else chest
		if w.get_parent() != parent:
			w.get_parent().remove_child(w)
			parent.add_child(w)
		w.visible = held or holstered
		var target := Vector3.ZERO
		if holstered:
			if i == SLOT_PISTOL:
				target = Vector3(0.20, 0.06, 0.02)
			elif i == SLOT_RPG or i == SLOT_DRONE:
				target = Vector3(0.13, 0.18 if i == SLOT_RPG else 0.33, 0.23 if i == SLOT_RPG else 0.31)
			else:
				target = Vector3(-0.09, 0.42, 0.27)
		w.position = target
		w.rotation = Vector3(-PI * 0.5 if i == SLOT_PISTOL else PI * 0.5, 0.0, (0.32 if i == SLOT_RPG else (-0.15 if i != SLOT_PISTOL else 0.0))) if holstered else Vector3.ZERO
		w.scale = Vector3.ONE
		if changed and was_visible and w.visible and parent.is_inside_tree():
			var start := parent.to_local(old_global)
			w.position = start
			_weapon_transitions.append({"node": w, "from": start, "to": target, "time": 0.0})
	if changed and drawn:
		_draw_blend = 0.65
	if weapon_anchor:
		weapon_anchor.visible = drawn
	if muzzle:
		muzzle.position = Vector3(0, 0.025, float(MUZZLE_OFFSETS.get(weapon_index, -0.7)))


func trigger_muzzle_flash(duration: float = 0.055) -> void:
	_muzzle_timer = duration
	if muzzle_flash:
		muzzle_flash.visible = true


func set_body_visible(vis: bool) -> void:
	visible = vis


# ------------------------------------------------------------------- pose ----
## Drive the skeleton and lock both hands onto the weapon with 2-bone IK.
func set_pose(pose: Dictionary) -> void:
	var dt := float(pose.get("dt", 0.016))
	for i in range(_weapon_transitions.size() - 1, -1, -1):
		var transition: Dictionary = _weapon_transitions[i]
		transition["time"] = minf(1.0, float(transition["time"]) + dt / 0.22)
		var w: Node3D = transition["node"]
		w.position = (transition["from"] as Vector3).lerp(transition["to"], float(transition["time"]))
		if float(transition["time"]) >= 1.0:
			_weapon_transitions.remove_at(i)
	_draw_blend = minf(1.0, _draw_blend + dt * 2.5)
	if armed and weapon_models.size() > weapon_index:
		(weapon_models[weapon_index] as Node3D).scale = Vector3.ONE * _draw_blend
	walk_phase = float(pose.get("walkPhase", walk_phase))
	speed_ratio = clampf(float(pose.get("speedRatio", 0.0)), 0.0, 1.45)
	var strafe_angle := float(pose.get("strafeAngle", 0.0))
	var turn_rate := float(pose.get("turnRate", 0.0))
	var crouching_in := float(pose.get("crouching", 0.0))
	var prone_in := float(pose.get("prone", 0.0))
	var on_ground := bool(pose.get("onGround", true))
	var vy := float(pose.get("vy", 0.0))
	var lean := float(pose.get("lean", 0.0))
	var pitch := float(pose.get("pitch", 0.0))
	var firing := bool(pose.get("firing", false))
	var reloading := bool(pose.get("reloading", false))
	var reload_prog := clampf(float(pose.get("reloadProgress", 0.0)), 0.0, 1.0)
	var weapon_lowered := bool(pose.get("weaponLowered", not armed))
	var has_weapon := bool(pose.get("hasWeapon", armed))
	var melee_swing := float(pose.get("meleeSwing", 0.0))
	var knife_drawn := bool(pose.get("knifeDrawn", false))
	var melee_progress := clampf(float(pose.get("meleeProgress", 0.0)), 0.0, 1.0)
	var climbing := bool(pose.get("climbing", false))
	var in_cover_in := bool(pose.get("inCover", false))
	var sliding_in := bool(pose.get("sliding", false))
	var shoulder := signf(float(pose.get("shoulderSide", 1.0)))

	if pose.has("weaponIndex"):
		var wi := int(pose["weaponIndex"])
		if wi != weapon_index or has_weapon != armed:
			set_weapon(wi, has_weapon)

	if _muzzle_timer > 0.0:
		_muzzle_timer = maxf(0.0, _muzzle_timer - dt)
		if muzzle_flash:
			muzzle_flash.visible = _muzzle_timer > 0.0 and has_weapon

	_breathe_t += dt
	recoil_kick = maxf(0.0, recoil_kick - dt * 6.5)

	var aim_target := 1.0 if (bool(pose.get("aiming", false)) or firing or recoil_kick > 0.04) else 0.0
	aim_blend = lerpf(aim_blend, aim_target, minf(1.0, dt * 14.0 + 0.15))
	crouch_blend = lerpf(crouch_blend, crouching_in, 0.25)
	prone_blend = lerpf(prone_blend, prone_in, 0.22)
	cover_blend = lerpf(cover_blend, 1.0 if in_cover_in else 0.0, 0.2)

	var move_amt := minf(speed_ratio, 1.25)
	var is_sprinting := speed_ratio > 1.08 and aim_blend < 0.15 and crouch_blend < 0.2 and prone_blend < 0.2
	var is_long_gun := weapon_index != SLOT_PISTOL
	var blade_target := 0.30 if (has_weapon and not weapon_lowered and (aim_blend > 0.2 or is_long_gun)) else 0.0
	blade_yaw = lerpf(blade_yaw, blade_target, 0.22)

	# 1. Pelvis / spine Y & lean.
	var c_b := crouch_blend * (1.0 - prone_blend)
	var p_b := prone_blend
	# Deeper squat behind cover; hip height follows leg geometry so boots stay on the ground.
	var crouch_hip_l := 1.2 + cover_blend * 0.3
	var crouch_hip_r := 1.14 + cover_blend * 0.3
	var crouch_knee_l := 1.95 + cover_blend * 0.55
	var crouch_knee_r := 1.85 + cover_blend * 0.55
	var drop_l := LEG_SEG * cos(crouch_hip_l) + (LEG_SEG + SOLE_DROP) * cos(crouch_hip_l - crouch_knee_l)
	var drop_r := LEG_SEG * cos(crouch_hip_r) + (LEG_SEG + SOLE_DROP) * cos(crouch_hip_r - crouch_knee_r)
	# The boot toe dips below the sole line when the shin leans back.
	drop_l += TOE_LEN * maxf(0.0, -sin(crouch_hip_l - crouch_knee_l))
	drop_r += TOE_LEN * maxf(0.0, -sin(crouch_hip_r - crouch_knee_r))
	var crouch_hip_y := minf(drop_l, drop_r) + 0.06
	var stride_bounce := absf(sin(walk_phase)) * 0.032 * minf(1.0, move_amt) * (1.0 - p_b)
	var breathe := sin(_breathe_t * 2.1) * 0.008
	var prone_crawl := absf(sin(walk_phase)) * 0.025 * minf(1.0, move_amt) * p_b

	var upright_hip_y := lerpf(0.75, crouch_hip_y, c_b) + stride_bounce
	var target_hip_y := lerpf(upright_hip_y, 0.20 + prone_crawl, p_b)
	var target_spine_y := lerpf(upright_hip_y + 0.03 + breathe, 0.22 + prone_crawl + breathe, p_b)
	lower_body.position.y = lerpf(lower_body.position.y, target_hip_y, 0.35)
	upper_body.position.y = lerpf(upper_body.position.y, target_spine_y, 0.35)

	var lower_yaw := (clampf(strafe_angle * 0.65 * (1.0 - p_b), -0.78, 0.78) if (on_ground and move_amt > 0.1) else 0.0) - blade_yaw * 0.55 * (1.0 - aim_blend * 0.8)
	lower_body.rotation.y = lerpf(lower_body.rotation.y, lower_yaw, 0.28)
	lower_body.rotation.z = lerpf(lower_body.rotation.z, cos(walk_phase) * 0.045 * minf(1.0, move_amt), 0.25)
	lower_body.rotation.x = lerpf(lower_body.rotation.x, -1.5 * p_b + (0.45 if sliding_in else 0.0), 0.3)

	var forward_run_lean := (0.14 * minf(1.2, move_amt) if is_sprinting else 0.04 * minf(1.0, move_amt)) + c_b * (0.18 + cover_blend * 0.85)
	var aim_stance := aim_blend * (1.0 - p_b)
	# Aim stance (reference: two-handed shouldered rifle): chest squared to the
	# aim direction, spine pitched slightly into the stock, off-arm elbow out —
	# the whole upper body commits to the shot instead of just the head.
	var target_spine_x := lerpf(-forward_run_lean + recoil_kick * 0.14 + (0.35 if sliding_in else 0.0), -1.42 + recoil_kick * 0.05, p_b)
	target_spine_x += aim_stance * (0.16 - clampf(pitch, -0.6, 0.6) * 0.10)
	# Compensate the shouldered aim stance so the weapon barrel (chest-mounted)
	# stays parallel to the camera ray: pitch the spine up by the anchor's aim
	# lift and yaw it slightly toward the stock side.
	target_spine_x -= aim_stance * 0.16
	# Rotate the upper body around Y toward the stock side so the chest-mounted
	# barrel (offset laterally by the shoulder) ends up parallel to the aim ray.
	upper_body.rotation.y = lerpf(upper_body.rotation.y, aim_stance * shoulder * -0.22, 0.3)
	var target_spine_z := -lean * 0.32 - clampf(turn_rate * 0.08, -0.14, 0.14) + aim_stance * shoulder * 0.05
	upper_body.rotation.x = lerpf(upper_body.rotation.x, target_spine_x, 0.3)
	upper_body.rotation.z = lerpf(upper_body.rotation.z, target_spine_z, 0.3)

	var counter_twist := sin(walk_phase) * 0.07 * minf(1.0, move_amt) * (1.0 - aim_blend * 0.7)
	# When aiming in 3P the torso squares up to face the camera forward so the
	# weapon barrel (mounted on the chest) points along the crosshair ray.
	var aim_square := aim_blend * (1.0 - p_b)
	var chest_yaw_target := counter_twist + blade_yaw - (lower_yaw + blade_yaw * 0.55) * 0.35
	chest.rotation.y = lerpf(chest.rotation.y, lerpf(chest_yaw_target, 0.0, aim_square), 0.3)

	# 2. Head: tracks aim pitch like a normal human — upright, looking where the
	# player looks. The torso (not the head) cheeks toward the stock.
	var reload_wave := sin(reload_prog * PI) if reloading else 0.0
	var reload_head_pitch := -0.18 * reload_wave if reloading else 0.0
	if head_pivot:
		var aim_head := aim_blend * (1.0 - p_b)
		var target_head_x := clampf(1.05 * p_b + clampf(pitch, -0.6, 0.6) * 0.6, -0.4, 1.45) if p_b > 0.4 else clampf(pitch * 0.72 - target_spine_x * 0.45 + reload_head_pitch, -0.75, 0.75)
		head_pivot.rotation.x = lerpf(head_pivot.rotation.x, target_head_x, 0.3)
		var shoulder_cheek := shoulder * 0.14 * aim_head
		head_pivot.rotation.y = lerpf(head_pivot.rotation.y, -blade_yaw * 0.55 + shoulder_cheek, 0.28)
		head_pivot.rotation.z = lerpf(head_pivot.rotation.z, -0.06 * aim_blend - shoulder * 0.05 * aim_head, 0.25)
		var head_side: float = lerpf(head_pivot.position.x, shoulder * (0.02 + aim_head * 0.05), 0.3)
		head_pivot.position.x = head_side

	# 3. Legs & knees (note: +X swings leg forward toward -Z).
	var swing := sin(walk_phase) * (0.72 if is_sprinting else 0.55) * move_amt * (1.0 - p_b * 0.8)
	var l_hip_x := swing + c_b * crouch_hip_l - p_b * 0.15
	var r_hip_x := -swing + c_b * crouch_hip_r - p_b * 0.15
	var knee_gait := lerpf(1.50 if is_sprinting else 1.35, 0.92, maxf(c_b, p_b))
	var l_knee_x := -maxf(0.0, cos(walk_phase - 0.35)) * knee_gait * move_amt - c_b * crouch_knee_l
	var r_knee_x := -maxf(0.0, cos(walk_phase + PI - 0.35)) * knee_gait * move_amt - c_b * crouch_knee_r
	if not on_ground and not climbing:
		var air_lift := clampf(vy * 0.08, -0.3, 0.35)
		l_hip_x = 0.45 + air_lift
		r_hip_x = -0.25 + air_lift
		l_knee_x = -0.85
		r_knee_x = -0.45
	if left_leg:
		left_leg.rotation.x = lerpf(left_leg.rotation.x, l_hip_x, 0.35)
	if right_leg:
		right_leg.rotation.x = lerpf(right_leg.rotation.x, r_hip_x, 0.35)
	if left_knee:
		left_knee.rotation.x = lerpf(left_knee.rotation.x, l_knee_x, 0.35)
	if right_knee:
		right_knee.rotation.x = lerpf(right_knee.rotation.x, r_knee_x, 0.35)

	# 3b. Foot grounding: lift/tilt the rig root so boot soles rest on the
	# surface instead of clipping through ground or objects.
	_ground_feet(on_ground)

	# 4. Weapon stance target & arm posing.
	var arm_swing := sin(walk_phase) * (0.65 if is_sprinting else 0.35) * minf(1.2, move_amt)
	var gait_bob := cos(walk_phase * 2.0) * 0.015 * minf(1.0, move_amt)
	var wx := 0.11
	var wy := 0.35
	var wz := -0.27
	var wrx := -0.26
	var wry := 0.50
	var wrz := -0.14

	if p_b > 0.5 and has_weapon:
		var lift := clampf(pitch, -0.5, 0.6)
		wx = 0.08 if is_long_gun else 0.04
		wy = 0.88 if is_long_gun else 0.90
		wz = -0.20 + recoil_kick * 0.03
		wrx = PI * 0.5 + lift * 0.6 + recoil_kick * 0.08
		wry = 0.0
		wrz = reload_wave * 0.4 if reloading else 0.0
	elif reloading and has_weapon:
		wx = 0.08
		wy = 0.38
		wz = -0.29
		wrx = 0.24
		wry = 0.58
		wrz = 0.36
	elif has_weapon and not weapon_lowered and (aim_blend > 0.2 or firing or recoil_kick > 0.04):
		var kick_pitch := recoil_kick * 0.12
		var kick_back := recoil_kick * 0.045
		# Aim in 3P: raise the weapon to eye line and point the barrel along the
		# camera ray. The stock tucks onto the active shoulder so the muzzle
		# lines up with the crosshair instead of shooting off to the side.
		var shoulder_aim := shoulder * aim_blend * (1.0 - p_b)
		# The barrel must stay pointed along the rig's forward (-Z) so the visual
		# shooting line matches the crosshair; only the lateral stock position
		# moves to the active shoulder (the head cheeks onto it instead).
		if is_long_gun:
			wx = 0.13 + shoulder_aim * 0.16
			wy = 0.54 + aim_blend * 0.10
			wz = -0.34 + kick_back - aim_blend * 0.14
			if weapon_index == SLOT_RPG:
				wx = 0.17 + shoulder_aim * 0.14
				wy = 0.60 + aim_blend * 0.06
				wz = -0.14 + kick_back
			wrx = pitch * 0.55 + kick_pitch
			wry = 0.0
			wrz = 0.0
		else:
			wx = 0.11 + shoulder_aim * 0.14
			wy = 0.50 + aim_blend * 0.12
			wz = -0.44 + kick_back - aim_blend * 0.10
			wrx = pitch * 0.55 + kick_pitch * 1.25
			wry = 0.0
			wrz = 0.0
	elif has_weapon:
		if is_sprinting:
			wx = 0.04
			wy = 0.38 + gait_bob
			wz = -0.28
			wrx = -0.22 + sin(walk_phase) * 0.05
			wry = (0.58 + sin(walk_phase) * 0.08) if is_long_gun else (0.35 + sin(walk_phase) * 0.10)
			wrz = -0.18
		elif is_long_gun:
			wx = 0.11
			wy = 0.48 + gait_bob
			wz = -0.36
			wrx = -0.06 + pitch * 0.45
			wry = 0.04 + sin(walk_phase) * 0.03 * minf(1.0, move_amt)
			wrz = -0.04
		else:
			wx = 0.16
			wy = 0.40 + gait_bob
			wz = -0.34
			wrx = -0.16 + pitch * 0.40
			wry = 0.06
			wrz = -0.04

	if p_b <= 0.5 and cover_blend > 0.02:
		# Keep the weapon at high-ready instead of pitching into the dirt while hunched.
		var hunch := -target_spine_x * cover_blend
		wrx += hunch * 0.9
		wy += hunch * 0.3

	if has_weapon and p_b <= 0.5:
		# Shoulder the weapon over the active shoulder in third person so the
		# stock sits against it and the barrel clears the head when aiming.
		var shoulder_amt := maxf(aim_blend, 0.25) * (1.0 - c_b)
		wx = shoulder * maxf(absf(wx), 0.10) + shoulder * 0.06 * shoulder_amt
		wry += shoulder * 0.22 * shoulder_amt

	if has_weapon and weapon_lowered and not reloading and p_b <= 0.5:
		wx = 0.14
		wy = 0.22
		wz = -0.25
		wrx = -0.65
		wry = 0.35 if is_long_gun else 0.12
		wrz = -0.08
	if has_weapon and melee_swing > 0.0:
		wx += melee_swing * 0.10
		wz -= melee_swing * 0.20
		wrx += melee_swing * 0.35
		wry -= melee_swing * 0.75
		wrz -= melee_swing * 0.35

	if weapon_anchor:
		weapon_anchor.position = weapon_anchor.position.lerp(Vector3(wx, wy, wz), 0.42)
		weapon_anchor.rotation = Vector3(
			lerpf(weapon_anchor.rotation.x, wrx, 0.42),
			lerpf(weapon_anchor.rotation.y, wry, 0.42),
			lerpf(weapon_anchor.rotation.z, wrz, 0.42)
		)
		weapon_anchor.visible = has_weapon and not knife_drawn

	var draw_blend := 0.0
	if chest_knife:
		var stow := Vector3(-0.15, 0.24, -0.23)
		var draw_pos := Vector3(0.27, 0.10, -0.38)
		draw_blend = clampf(melee_progress / 0.22, 0.0, 1.0) if melee_progress < 0.22 else clampf((1.0 - melee_progress) / 0.28, 0.0, 1.0)
		chest_knife.position = stow.lerp(draw_pos, draw_blend) if knife_drawn else stow
		chest_knife.rotation = Vector3(-0.25, 0.0, -0.7 + melee_swing * 1.25) if knife_drawn else Vector3.ZERO
		chest_knife.visible = true

	if has_weapon and weapon_anchor and chest and not knife_drawn:
		_solve_arms_to_weapon(is_long_gun, reloading, reload_wave, shoulder * aim_blend * (1.0 - p_b))
	else:
		# Unarmed natural arm swing (+X swings -Y forward toward -Z).
		var r_sh_x := (2.45 + sin(walk_phase) * 0.3) if climbing else (2.5 if p_b > 0.5 else arm_swing)
		var l_sh_x := (2.45 - sin(walk_phase) * 0.3) if climbing else (2.5 if p_b > 0.5 else -arm_swing)
		var r_el_x := 0.5 if climbing else 0.22 + maxf(0.0, arm_swing) * 0.55
		var l_el_x := 0.5 if climbing else 0.22 + maxf(0.0, -arm_swing) * 0.55
		var l_sh_z := -0.28 if (not on_ground and not climbing) else 0.0
		var r_sh_z := 0.22 if (not on_ground and not climbing) else 0.0
		if knife_drawn:
			r_sh_x = lerpf(1.35, -0.25, draw_blend) + melee_swing * 0.7
			r_el_x = 0.55 + melee_swing * 0.7
		if right_arm:
			right_arm.rotation = Vector3(lerpf(right_arm.rotation.x, r_sh_x, 0.35), lerpf(right_arm.rotation.y, 0.0, 0.3), lerpf(right_arm.rotation.z, r_sh_z, 0.3))
		if left_arm:
			left_arm.rotation = Vector3(lerpf(left_arm.rotation.x, l_sh_x, 0.35), lerpf(left_arm.rotation.y, 0.0, 0.3), lerpf(left_arm.rotation.z, l_sh_z, 0.3))
		if right_forearm:
			right_forearm.rotation = Vector3(lerpf(right_forearm.rotation.x, r_el_x, 0.35), 0.0, 0.0)
		if left_forearm:
			left_forearm.rotation = Vector3(lerpf(left_forearm.rotation.x, l_el_x, 0.35), 0.0, 0.0)
	if character_model:
		character_model.update_pose()
		character_model.align_upper_body()


func _solve_arms_to_weapon(is_long_gun: bool, reloading: bool, reload_wave: float, aim_shoulder: float = 0.0) -> void:
	var right_grip := Vector3(0.0, -0.05, -0.02)
	var support_grip := Vector3(0.0, -0.04, -0.20 if is_long_gun else -0.04)
	# Aim stance: the trigger hand hugs the stock side; the support hand drives
	# the foregrip from the opposite side, elbows dropped like a shouldered rifle.
	if aim_shoulder != 0.0 and not reloading:
		right_grip.x = -aim_shoulder * 0.06
		support_grip.x = aim_shoulder * 0.05
	if reloading:
		var reload_target := Vector3(0.0, -0.12 - reload_wave * 0.09, -0.18 if is_long_gun else -0.02)
		support_grip = support_grip.lerp(reload_target, reload_wave)

	var grips := [
		{"shoulder": right_arm, "point": right_grip},
		{"shoulder": left_arm, "point": support_grip},
	]
	var max_reach := ARM_UPPER + ARM_LOWER - 0.01
	for _iter in range(10):
		var adjusted := false
		for g in grips:
			var sh: Node3D = g["shoulder"]
			if sh == null:
				continue
			var target: Vector3 = weapon_anchor.transform * (g["point"] as Vector3)
			var offset: Vector3 = target - sh.position
			var dist := offset.length()
			if dist > max_reach:
				weapon_anchor.position -= offset * ((dist - max_reach) / dist)
				adjusted = true
		if not adjusted:
			break

	_grip_arm(right_arm, right_forearm, right_grip, 1.0, absf(aim_shoulder))
	_grip_arm(left_arm, left_forearm, support_grip, -1.0, absf(aim_shoulder))


func _grip_arm(shoulder: Node3D, elbow: Node3D, grip_local: Vector3, side: float, aim_stance_amt: float = 0.0) -> void:
	if shoulder == null or elbow == null:
		return
	var target: Vector3 = weapon_anchor.transform * grip_local
	var delta := target - shoulder.position
	var dist := minf(delta.length(), ARM_UPPER + ARM_LOWER - 0.001)
	if dist < 0.001:
		return
	var dir := delta / delta.length()
	var bend := Vector3(0.72, -0.52, 0.12) if side > 0.0 else Vector3(-0.78, -0.52, -0.18)
	if side < 0.0 and aim_stance_amt > 0.0:
		# Support elbow drops and flares outward in the shouldered aim stance.
		bend = bend.lerp(Vector3(-0.72, -0.62, -0.30), aim_stance_amt)
	bend -= dir * bend.dot(dir)
	if bend.length_squared() < 0.0001:
		bend = Vector3(side, 0.0, 0.0)
	else:
		bend = bend.normalized()
	var along := (ARM_UPPER * ARM_UPPER - ARM_LOWER * ARM_LOWER + dist * dist) / (2.0 * dist)
	var perp := sqrt(maxf(0.0, ARM_UPPER * ARM_UPPER - along * along))
	var elbow_offset := dir * along + bend * perp
	var sh_quat := _quat_from_to(Vector3.DOWN, elbow_offset.normalized())
	shoulder.quaternion = sh_quat
	var forearm_world := dir * dist - elbow_offset.normalized() * ARM_UPPER
	var forearm_local := (sh_quat.inverse() * forearm_world).normalized()
	elbow.quaternion = _quat_from_to(Vector3.DOWN, forearm_local)


static func _quat_from_to(from_v: Vector3, to_v: Vector3) -> Quaternion:
	var f := from_v.normalized()
	var t := to_v.normalized()
	var d := f.dot(t)
	if d > 0.9999:
		return Quaternion.IDENTITY
	if d < -0.9999:
		var axis := f.cross(Vector3.RIGHT)
		if axis.length_squared() < 0.001:
			axis = f.cross(Vector3.FORWARD)
		return Quaternion(axis.normalized(), PI)
	var c := f.cross(t)
	return Quaternion(c.x, c.y, c.z, 1.0 + d).normalized()


func kick(strength: float = 1.0) -> void:
	recoil_kick = clampf(recoil_kick + strength, 0.0, 2.0)
