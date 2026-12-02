extends RefCounted
## Weapon specs, optics, finishes, attachments, rulesets, and ballistic math.
##
## Ported from js/game.js (WEAPONS, BF_WEAPONS, OPTICS, ballistics) and
## js/multiplayer.js (CHAR_OPTIONS, WEAPON_FINISHES, WEAPON_OPTICS).

const RIG_PISTOL := 0
const RIG_RIFLE := 1
const RIG_SHOTGUN := 2
const RIG_SNIPER := 3
const RIG_RPG := 4
const RIG_SMG := 5
const RIG_LMG := 6
const RIG_DMR := 7
const RIG_AK := 8
const RIG_DRONE := 9

# Weapon id/type -> GLB; weapon_model_loader.gd normalizes these for the rig and viewmodel.
# The drone is equipment, not a firearm, and intentionally has no GLB.
const WEAPON_GLB_PATHS := {
	"pistol": "res://assets/weapons/sidearm/handguns/low-poly_g17.glb",
	"m1911": "res://assets/weapons/sidearm/handguns/low_poly_fsp_45.glb",
	"carbine": "res://assets/weapons/primary/carbines/Meshy_AI_low_poly_m4a1_rifle_20261202_texture.glb",
	"m4a1": "res://assets/weapons/primary/carbines/Meshy_AI_low_poly_m4a1_rifle_20261202_texture.glb",
	"ak47": "res://assets/weapons/primary/carbines/Meshy_AI_low_poly_ak47_rifle_20261202_texture.glb",
	"shotgun": "res://assets/weapons/primary/shotguns/Meshy_AI_low_poly_mossberg_590_20261202_texture.glb",
	"m870": "res://assets/weapons/primary/shotguns/Meshy_AI_low_poly_mossberg_590_20261202_texture.glb",
	"sniper": "res://assets/weapons/primary/sniper/low_poly_mosin_carbine.glb",
	"m24": "res://assets/weapons/primary/sniper/low_poly_mosin_carbine.glb",
	"mk14": "res://assets/weapons/primary/sniper/low_poly_mosin_carbine.glb",
	"smg": "res://assets/weapons/primary/carbines/Meshy_AI_low_poly_m4a1_rifle_20261202_texture.glb",
	"mp7": "res://assets/weapons/primary/carbines/Meshy_AI_low_poly_m4a1_rifle_20261202_texture.glb",
	"m249": "res://assets/weapons/primary/carbines/Meshy_AI_low_poly_m4a1_rifle_20261202_texture.glb",
	"rpg": "res://assets/weapons/special/launchers/low_poly_rpg_26.glb",
	"bf_rpg": "res://assets/weapons/special/launchers/low_poly_rpg_26.glb",
}

const DRONE_WEAPON := {"id": "drone", "name": "RECON DRONE", "rig_slot": RIG_DRONE, "mag": 1, "rate": 0.3, "reload": 0.0, "kind": "drone", "scoped": false}

## Convert a 24-bit 0xRRGGBB integer to a Godot 4 Color with alpha = 1.0.
## (Godot 4's Color(int) expects 0xRRGGBBAA, so 0xRRGGBB would yield R=0.)
static func hex(rgb: int, alpha: float = 1.0) -> Color:
	return Color(
		float((rgb >> 16) & 0xff) / 255.0,
		float((rgb >> 8) & 0xff) / 255.0,
		float(rgb & 0xff) / 255.0,
		alpha
	)


const STREET_WEAPONS := [
	{
		"id": "pistol", "name": "9MM PISTOL", "slot": "01", "rig_slot": RIG_PISTOL,
		"mag": 12, "damage": 42.0, "rate": 0.17, "spread": 0.011, "ads_spread": 0.0035,
		"move_spread": 0.022, "range": 110.0, "falloff": 0.55, "velocity": 380.0,
		"damage_tiers": [[16.0, 40.0], [30.0, 30.0], [1e9, 22.0]],
		"hit_mults": {"head": 1.6, "upperTorso": 1.05, "lowerTorso": 1.0, "limb": 0.9},
		"penetration": 0.48, "recoil": 0.013, "recoil_h": 0.005, "reload": 1.25,
		"sound": "pistol", "pellets": 1, "scoped": false, "kind": "bullet", "blast_radius": 0.0,
	},
	{
		"id": "carbine", "name": "VECTOR CARBINE", "slot": "02", "rig_slot": RIG_RIFLE,
		"mag": 24, "damage": 55.0, "rate": 0.095, "spread": 0.007, "ads_spread": 0.002,
		"move_spread": 0.016, "range": 175.0, "falloff": 0.72, "velocity": 780.0,
		"damage_tiers": [[26.0, 28.0], [46.0, 23.0], [1e9, 19.0]],
		"hit_mults": {"head": 1.6, "upperTorso": 1.0, "lowerTorso": 1.0, "limb": 0.92},
		"penetration": 0.60, "recoil": 0.0085, "recoil_h": 0.0038, "reload": 1.6,
		"sound": "rifle", "pellets": 1, "scoped": false, "kind": "bullet", "blast_radius": 0.0,
	},
	{
		"id": "shotgun", "name": "PUMP SHOTGUN", "slot": "03", "rig_slot": RIG_SHOTGUN,
		"mag": 8, "damage": 240.0, "rate": 0.82, "spread": 0.026, "ads_spread": 0.018,
		"move_spread": 0.04, "range": 48.0, "falloff": 0.18, "velocity": 420.0,
		"damage_tiers": [[11.0, 200.0], [22.0, 112.0], [1e9, 56.0]],
		"hit_mults": {"head": 1.5, "upperTorso": 1.1, "lowerTorso": 1.0, "limb": 0.85},
		"penetration": 0.42, "recoil": 0.024, "recoil_h": 0.010, "reload": 2.2,
		"sound": "shotgun", "pellets": 8, "scoped": false, "kind": "bullet", "blast_radius": 0.0,
	},
	{
		"id": "sniper", "name": "SNIPER RIFLE", "slot": "04", "rig_slot": RIG_SNIPER,
		"mag": 5, "damage": 118.0, "rate": 0.85, "spread": 0.0012, "ads_spread": 0.0003,
		"move_spread": 0.010, "range": 300.0, "falloff": 0.88, "velocity": 1020.0,
		"damage_tiers": [[65.0, 90.0], [120.0, 80.0], [1e9, 72.0]],
		"hit_mults": {"head": 2.8, "upperTorso": 1.25, "lowerTorso": 1.0, "limb": 0.85},
		"penetration": 0.85, "recoil": 0.025, "recoil_h": 0.007, "reload": 2.6,
		"sound": "sniper", "pellets": 1, "scoped": true, "kind": "bullet", "blast_radius": 0.0,
	},
	{
		"id": "smg", "name": "MICRO-UZI SMG", "slot": "05", "rig_slot": RIG_SMG,
		"mag": 32, "damage": 34.0, "rate": 0.068, "spread": 0.010, "ads_spread": 0.003,
		"move_spread": 0.018, "range": 135.0, "falloff": 0.6, "velocity": 420.0,
		"damage_tiers": [[16.0, 26.0], [30.0, 20.0], [1e9, 16.0]],
		"hit_mults": {"head": 1.55, "upperTorso": 1.0, "lowerTorso": 1.0, "limb": 0.9},
		"penetration": 0.46, "recoil": 0.0085, "recoil_h": 0.0045, "reload": 1.45,
		"sound": "rifle", "pellets": 1, "scoped": false, "kind": "bullet", "blast_radius": 0.0,
	},
	{
		"id": "rpg", "name": "RPG-7 LAUNCHER", "slot": "06", "rig_slot": RIG_RPG,
		"mag": 1, "damage": 340.0, "rate": 1.35, "spread": 0.006, "ads_spread": 0.002,
		"move_spread": 0.02, "range": 240.0, "falloff": 1.0, "velocity": 58.0,
		"damage_tiers": [[1e9, 340.0]],
		"hit_mults": {"head": 1.0, "upperTorso": 1.0, "lowerTorso": 1.0, "limb": 1.0},
		"penetration": 1.0, "recoil": 0.05, "recoil_h": 0.012, "reload": 2.4,
		"sound": "rocket", "pellets": 1, "scoped": false, "kind": "rocket", "blast_radius": 8.5,
		"building_damage": 120.0,
	},
]

const BF_WEAPONS := [
	{
		"id": "m1911", "name": "M1911 .45 PISTOL", "slot": "01", "rig_slot": RIG_PISTOL,
		"mag": 8, "damage": 42.0, "rate": 0.20, "spread": 0.011, "ads_spread": 0.0032,
		"move_spread": 0.022, "range": 110.0, "falloff": 0.55, "velocity": 360.0,
		"damage_tiers": [[16.0, 42.0], [30.0, 32.0], [1e9, 24.0]],
		"hit_mults": {"head": 1.6, "upperTorso": 1.1, "lowerTorso": 1.0, "limb": 0.9},
		"penetration": 0.50, "recoil": 0.013, "recoil_h": 0.005, "reload": 1.4,
		"sound": "pistol", "pellets": 1, "scoped": false, "kind": "bullet", "blast_radius": 0.0,
	},
	{
		"id": "m4a1", "name": "M4A1 CARBINE", "slot": "02", "rig_slot": RIG_RIFLE,
		"mag": 30, "damage": 28.0, "rate": 0.075, "spread": 0.008, "ads_spread": 0.0018,
		"move_spread": 0.016, "range": 190.0, "falloff": 0.72, "velocity": 840.0,
		"damage_tiers": [[28.0, 28.0], [48.0, 23.0], [1e9, 19.0]],
		"hit_mults": {"head": 1.6, "upperTorso": 1.0, "lowerTorso": 1.0, "limb": 0.92},
		"penetration": 0.62, "recoil": 0.0085, "recoil_h": 0.0038, "reload": 1.7,
		"sound": "rifle", "pellets": 1, "scoped": false, "kind": "bullet", "blast_radius": 0.0,
	},
	{
		"id": "ak47", "name": "AK-47 ASSAULT RIFLE", "slot": "03", "rig_slot": RIG_AK,
		"mag": 30, "damage": 35.0, "rate": 0.107, "spread": 0.011, "ads_spread": 0.0035,
		"move_spread": 0.022, "range": 185.0, "falloff": 0.72, "velocity": 715.0,
		"damage_tiers": [[32.0, 35.0], [55.0, 30.0], [1e9, 26.0]],
		"hit_mults": {"head": 1.6, "upperTorso": 1.15, "lowerTorso": 1.0, "limb": 0.9},
		"penetration": 0.72, "recoil": 0.012, "recoil_h": 0.0045, "reload": 1.9,
		"sound": "rifle", "pellets": 1, "scoped": false, "kind": "bullet", "blast_radius": 0.0,
	},
	{
		"id": "m24", "name": "M24 MARKSMAN RIFLE", "slot": "04", "rig_slot": RIG_SNIPER,
		"mag": 5, "damage": 90.0, "rate": 0.85, "spread": 0.0012, "ads_spread": 0.0003,
		"move_spread": 0.010, "range": 300.0, "falloff": 0.88, "velocity": 1020.0,
		"damage_tiers": [[65.0, 90.0], [120.0, 80.0], [1e9, 72.0]],
		"hit_mults": {"head": 2.8, "upperTorso": 1.25, "lowerTorso": 1.0, "limb": 0.85},
		"penetration": 0.85, "recoil": 0.025, "recoil_h": 0.007, "reload": 2.6,
		"sound": "sniper", "pellets": 1, "scoped": true, "kind": "bullet", "blast_radius": 0.0,
	},
	{
		"id": "bf_rpg", "name": "RPG-7 ROCKET LAUNCHER", "slot": "05", "rig_slot": RIG_RPG,
		"mag": 3, "damage": 190.0, "rate": 0.9, "spread": 0.0, "ads_spread": 0.0,
		"move_spread": 0.0, "range": 220.0, "falloff": 0.72, "velocity": 46.0,
		"damage_tiers": [[1e9, 190.0]],
		"hit_mults": {"head": 1.0, "upperTorso": 1.0, "lowerTorso": 1.0, "limb": 1.0},
		"penetration": 1.0, "recoil": 0.065, "recoil_h": 0.02, "reload": 2.8,
		"sound": "rocket", "pellets": 1, "scoped": false, "kind": "rocket", "blast_radius": 9.5,
		"building_damage": 120.0,
	},
	{
		"id": "mp7", "name": "MP7A1 PDW", "slot": "06", "rig_slot": RIG_SMG,
		"mag": 40, "damage": 25.0, "rate": 0.063, "spread": 0.0065, "ads_spread": 0.0018,
		"move_spread": 0.012, "range": 145.0, "falloff": 0.62, "velocity": 620.0,
		"damage_tiers": [[16.0, 25.0], [28.0, 20.0], [1e9, 16.0]],
		"hit_mults": {"head": 1.55, "upperTorso": 1.0, "lowerTorso": 1.0, "limb": 0.9},
		"penetration": 0.52, "recoil": 0.0072, "recoil_h": 0.0035, "reload": 1.45,
		"sound": "rifle", "pellets": 1, "scoped": false, "kind": "bullet", "blast_radius": 0.0,
	},
	{
		"id": "m870", "name": "M870 BREACHER", "slot": "07", "rig_slot": RIG_SHOTGUN,
		"mag": 8, "damage": 208.0, "rate": 0.78, "spread": 0.024, "ads_spread": 0.015,
		"move_spread": 0.036, "range": 52.0, "falloff": 0.22, "velocity": 430.0,
		"damage_tiers": [[10.0, 208.0], [19.0, 120.0], [1e9, 56.0]],
		"hit_mults": {"head": 1.5, "upperTorso": 1.1, "lowerTorso": 1.0, "limb": 0.85},
		"penetration": 0.44, "recoil": 0.023, "recoil_h": 0.009, "reload": 2.0,
		"sound": "shotgun", "pellets": 8, "scoped": false, "kind": "bullet", "blast_radius": 0.0,
	},
	{
		"id": "m249", "name": "M249 SAW LMG", "slot": "08", "rig_slot": RIG_LMG,
		"mag": 75, "damage": 30.0, "rate": 0.08, "spread": 0.010, "ads_spread": 0.0026,
		"move_spread": 0.024, "range": 210.0, "falloff": 0.78, "velocity": 880.0,
		"damage_tiers": [[36.0, 30.0], [60.0, 25.0], [1e9, 22.0]],
		"hit_mults": {"head": 1.6, "upperTorso": 1.08, "lowerTorso": 1.0, "limb": 0.92},
		"penetration": 0.80, "recoil": 0.0105, "recoil_h": 0.005, "reload": 2.9,
		"sound": "rifle", "pellets": 1, "scoped": false, "kind": "bullet", "blast_radius": 0.0,
	},
	{
		"id": "mk14", "name": "MK14 EBR DMR", "slot": "09", "rig_slot": RIG_DMR,
		"mag": 15, "damage": 58.0, "rate": 0.24, "spread": 0.004, "ads_spread": 0.0008,
		"move_spread": 0.014, "range": 260.0, "falloff": 0.85, "velocity": 960.0,
		"damage_tiers": [[45.0, 58.0], [85.0, 48.0], [1e9, 42.0]],
		"hit_mults": {"head": 2.0, "upperTorso": 1.2, "lowerTorso": 1.0, "limb": 0.9},
		"penetration": 0.84, "recoil": 0.018, "recoil_h": 0.0055, "reload": 2.1,
		"sound": "sniper", "pellets": 1, "scoped": true, "kind": "bullet", "blast_radius": 0.0,
	},
]

const OPTICS := {
	"iron": {"id": "iron", "name": "REFLEX OPEN", "zoom": 1.0, "overlay": "none", "color": 0xff3b2f},
	"holo": {"id": "holo", "name": "EOTECH HOLO", "zoom": 1.15, "overlay": "holo", "color": 0xff4b3a},
	"reddot": {"id": "reddot", "name": "AIMPOINT RED DOT", "zoom": 1.45, "overlay": "reddot", "color": 0x35ff7a},
	"acog": {"id": "acog", "name": "ACOG 2.5x PRISM", "zoom": 2.5, "overlay": "none", "color": 0xffb13b},
	"thermal_scope": {"id": "thermal_scope", "name": "FLIR THERMAL", "zoom": 3.0, "overlay": "none", "color": 0x57e6ff, "thermal": true},
	"mag": {"id": "mag", "name": "MARKSMAN 4-8x", "zoom": 5.5, "overlay": "lens", "color": 0xff3326},
}

const OPTIC_POOL := ["iron", "holo", "reddot", "acog", "thermal_scope", "mag"]

const WEAPON_FINISHES := [
	{"id": "default", "label": "FACTORY", "color": -1},
	{"id": "black", "label": "CARBON", "color": 0x252b2b},
	{"id": "tan", "label": "DESERT TAN", "color": 0xa38b64},
	{"id": "olive", "label": "FIELD OLIVE", "color": 0x566348},
	{"id": "steel", "label": "STEEL", "color": 0x929da2},
	{"id": "multicam", "label": "MULTICAM FDE", "color": 0x8c7f5a},
	{"id": "arctic", "label": "ARCTIC WHITE", "color": 0xd6dce2},
	{"id": "crimson", "label": "CRIMSON OPS", "color": 0x8e242a},
	{"id": "gold", "label": "GOLD PLATED", "color": 0xd4a63a},
]

const WEAPON_ATTACHMENTS := [
	"scope", "grip", "silencer", "extmag", "heavy_barrel",
	"muzzle_brake", "laser", "angled_grip", "fmj",
]

const MP_RULESETS := {
	"core": {"id": "core", "name": "CORE (100 HP)", "max_health": 100.0, "start_armor": 0.0, "regen_delay": 5.0, "regen_rate": 18.0},
	"hardcore": {"id": "hardcore", "name": "HARDCORE (30 HP)", "max_health": 30.0, "start_armor": 0.0, "regen_delay": 999.0, "regen_rate": 0.0},
}


const MELEE_RANGE := 2.2
const MELEE_DAMAGE := 55.0


# Shared proximity/team damage for the player and NPC knife attacks.
static func apply_melee(attacker: Node3D, target: Node3D, point: Vector3) -> Dictionary:
	if not is_instance_valid(attacker) or not is_instance_valid(target) or not target.has_method("take_damage"):
		return {"hit": false, "killed": false}
	if attacker.global_position.distance_to(target.global_position) > MELEE_RANGE or String(target.get("team")) == String(attacker.get("team")):
		return {"hit": false, "killed": false}
	return {"hit": true, "killed": bool(target.take_damage(MELEE_DAMAGE, point, "torso"))}


static func get_weapon(bf_mode: bool, index: int) -> Dictionary:
	var list: Array = BF_WEAPONS if bf_mode else STREET_WEAPONS
	return list[clampi(index, 0, list.size() - 1)]


## Player carries exactly one weapon in each tactical category.
static func get_equippable_weapons(bf_mode: bool, special: String = "rpg") -> Array:
	var list: Array = BF_WEAPONS if bf_mode else STREET_WEAPONS
	# Preserve the legacy default for NPCs and older saved loadouts.
	return [list[1], list[0], DRONE_WEAPON if special == "drone" else list[4 if bf_mode else 5]]


static func get_weapon_for_rig_slot(bf_mode: bool, rig_slot: int) -> Dictionary:
	var rig_to_index: Dictionary = ({RIG_PISTOL: 0, RIG_RIFLE: 1, RIG_AK: 2, RIG_SNIPER: 3, RIG_RPG: 4, RIG_SMG: 5, RIG_SHOTGUN: 6, RIG_LMG: 7, RIG_DMR: 8} if bf_mode else {RIG_PISTOL: 0, RIG_RIFLE: 1, RIG_SHOTGUN: 2, RIG_SNIPER: 3, RIG_SMG: 4, RIG_RPG: 5, RIG_LMG: 1, RIG_DMR: 3, RIG_AK: 1})
	return get_weapon(bf_mode, int(rig_to_index.get(rig_slot, 1)))


static func get_viewmodel_index(bf_mode: bool, player_slot: int) -> int:
	var indices: Array = [1, 0, 4] if bf_mode else [1, 0, 5]
	return int(indices[clampi(player_slot, 0, 2)])


static func get_player_slot_name(index: int) -> String:
	return ["PRIMARY", "SIDEARM", "SPECIAL"][clampi(index, 0, 2)]


# The low-poly third-person rig has one generic scope overlay, rather than
# the individual first-person optic models.
static func rig_attachments(attachments: Array, optic_id: String) -> Array:
	var result := attachments.duplicate()
	if optic_id != "default" and optic_id != "iron" and OPTIC_POOL.has(optic_id) and not result.has("scope"):
		result.append("scope")
	return result


static func get_magazine_capacity(weapon: Dictionary, attachments: Array = []) -> int:
	var base := int(weapon.get("mag", 12))
	if String(weapon.get("kind", "")) == "drone":
		return base
	if attachments.has("extmag"):
		return int(round(float(base) * 1.5))
	return base


static func get_range_multiplier(attachments: Array = []) -> float:
	var m := 1.0
	if attachments.has("silencer"):
		m *= 1.15
	if attachments.has("scope"):
		m *= 1.10
	if attachments.has("heavy_barrel"):
		m *= 1.20
	return m


static func get_bullet_velocity(weapon: Dictionary, attachments: Array = []) -> float:
	var v := maxf(1.0, float(weapon.get("velocity", 800.0)))
	if attachments.has("heavy_barrel"):
		v *= 1.18
	return v


static func get_tiered_base_damage(weapon: Dictionary, distance: float = 0.0, attachments: Array = []) -> float:
	var tiers: Array = weapon.get("damage_tiers", [])
	if tiers.is_empty():
		return float(weapon.get("damage", 25.0))
	var mult := get_range_multiplier(attachments)
	var d := maxf(0.0, distance)
	for t in tiers:
		var thresh: float = float(t[0])
		if thresh >= 1e8 or d <= thresh * mult:
			return float(t[1])
	return float(tiers[tiers.size() - 1][1])


static func resolve_hit_zone(raw_part: String, hit_y: float = 1.2, base_y: float = 0.0, crouching: bool = false) -> String:
	if raw_part == "head" or raw_part == "limb" or raw_part == "upperTorso" or raw_part == "lowerTorso":
		return raw_part
	var chest_line := 0.78 if crouching else 1.15
	return "upperTorso" if (hit_y - base_y) >= chest_line else "lowerTorso"


static func compute_weapon_damage(
	weapon: Dictionary,
	distance: float = 0.0,
	zone: String = "upperTorso",
	attachments: Array = [],
	penetrated: bool = false,
	stopping_power: bool = false
) -> float:
	var base := get_tiered_base_damage(weapon, distance, attachments)
	var mults: Dictionary = weapon.get("hit_mults", {})
	var zone_mult := float(mults.get(zone, 1.0))
	var dmg := base * zone_mult
	if penetrated:
		var pen := float(weapon.get("penetration", 0.5))
		if attachments.has("fmj"):
			pen = minf(0.95, pen + 0.25)
		dmg *= pen
	if stopping_power:
		dmg *= 1.4
	return dmg


static func finish_color(finish_id: String) -> int:
	for f in WEAPON_FINISHES:
		if String(f["id"]) == finish_id:
			return int(f["color"])
	return -1


const AIM_ASSIST_PRESETS := {
	"standard": {"id": "standard", "name": "STANDARD", "bubble_radius": 1.45, "inner_radius": 0.42, "max_slowdown": 0.52, "raa_strength": 1.0, "max_raa_deg": 18.0, "max_range": 200.0},
	"precision": {"id": "precision", "name": "PRECISION", "bubble_radius": 0.72, "inner_radius": 0.34, "max_slowdown": 0.70, "raa_strength": 0.12, "max_raa_deg": 4.0, "max_range": 200.0},
	"focusing": {"id": "focusing", "name": "FOCUSING", "bubble_radius": 1.08, "inner_radius": 0.38, "max_slowdown": 0.80, "raa_strength": 0.15, "max_raa_deg": 5.0, "max_range": 200.0},
	"off": {"id": "off", "name": "OFF", "bubble_radius": 0.0, "inner_radius": 0.0, "max_slowdown": 0.0, "raa_strength": 0.0, "max_raa_deg": 0.0, "max_range": 0.0},
}

const AIM_RESPONSE_CURVES := {
	"standard": {"id": "standard", "name": "STANDARD"},
	"linear": {"id": "linear", "name": "LINEAR"},
	"dynamic": {"id": "dynamic", "name": "DYNAMIC"},
}


static func get_aim_assist_preset(id: String) -> Dictionary:
	return AIM_ASSIST_PRESETS.get(id, AIM_ASSIST_PRESETS["standard"])


static func apply_aim_response_curve(val: float, curve_id: String = "standard") -> float:
	var m := clampf(absf(val), 0.0, 1.0)
	if m <= 0.0:
		return 0.0
	var curved := m
	if curve_id == "standard":
		curved = pow(m, 2.15)
	elif curve_id == "dynamic":
		curved = clampf(m + 0.13 * sin(TAU * m), 0.0, 1.0)
	return signf(val) * curved


static func optic_spec(optic_id: String, weapon: Dictionary = {}) -> Dictionary:
	if optic_id == "default" or not OPTICS.has(optic_id):
		if bool(weapon.get("scoped", false)):
			return OPTICS["mag"]
		return OPTICS["iron"]
	return OPTICS[optic_id]
