extends CharacterBody3D
const WeaponsData = preload("res://scripts/weapons_data.gd")
const WeaponViewmodel = preload("res://scripts/weapon_viewmodel.gd")
const CharacterRig = preload("res://scripts/character_rig.gd")
const Drone = preload("res://scripts/drone.gd")
## First/third-person player controller with 1P viewmodel & 3P IK rig.
##
## Ported from js/game.js. Player loadout has Primary / Sidearm / Special
## slots, holstering (U) & instant-draw on slot keys (1-3), ADS & 3D optics,
## sprint/crouch/prone/slide/vault/lean, grenades (G), melee (X), flashlight (L),
## vehicle enter/exit (F), and 1P/3P camera toggle (V).

signal weapon_changed(weapon_name: String)
signal armed_changed(armed: bool)
signal hit_confirmed(killed: bool)
signal stance_changed(label: String)
signal damaged_from(source_pos: Vector3)

const WALK_SPEED := 5.2
const SPRINT_SPEED := 9.0
const CROUCH_SPEED := 2.6
const PRONE_SPEED := 1.2
const SLIDE_SPEED := 10.5
const JUMP_VELOCITY := 5.4
const MOUSE_SENSITIVITY := 0.0022
const PROFILE_PATH := "user://heartland_profile.json"
const LOADOUT_PATH := "user://loadouts.json"
const WEAPONS := WeaponsData.STREET_WEAPONS
const ZOOM_LEVELS := [1.0, 1.3, 1.8]
const LEAN_MAX_OFFSET := 0.42
const PRONE_HOLD_TIME := 0.34
const COVER_MIN_H := 0.5
const COVER_MAX_H := 1.5

@export var third_person := false
@export var camera_distance := 3.55

var world: Node3D = null
var world_manager: Node = null
var projectiles: Node = null
var audio: Node = null
var vehicle_manager: Node = null
var active_vehicle: Node = null
var cinematic_active := false

var team := "player"
var bf_mode := false
var ruleset := "core"
var health := 100.0
var max_health := 100.0
var armor := 50.0
var grenades := 3
var weapon_index := 0
var ammo: Array = []
var fire_cooldown := 0.0
var reload_timer := 0.0
var reloading := false
var melee_timer := 0.0
var footstep_timer := 0.0

## Weapons start stowed in Act I; pressing U or 1-3 draws them into hands.
var armed := false
var campaign_sidearm := false
var aiming := false
var ads_blend := 0.0
var crouching := false
var prone := false
var sprinting := false
var sliding := false
var slide_timer := 0.0
var lean_dir := 0.0
var lean_amount := 0.0
var in_cover := false
var cover_tucked := false
var cover_normal := Vector3.ZERO
var cover_top_y := 0.0
var muzzle_timer := 0.0
var bandaging := false
var bandage_timer := 0.0
var _crouch_held := false
var _crouch_hold_time := 0.0
var _crouch_hold_consumed := false
var flashlight_on := false
var base_fov := 70.0
var mouse_sensitivity := MOUSE_SENSITIVITY
var aim_assist_preset := "standard"
var aim_response_curve := "standard"
var stick_deadzone := 0.10
var pad_axis_mode := "auto"
var zoom_index := 0
var optic_id := "default"
var recoil_pitch := 0.0
var recoil_yaw := 0.0

var custom_cfg := {
	"skinIdx": 0, "hairStyle": "cap", "hairColorIdx": 0,
	"shirtIdx": 0, "accentIdx": 0, "pantsIdx": 0,
	"outfit": "jacket", "militaryPattern": "woodland",
	"weaponFinish": "default", "attachments": [],
}

var drone: CharacterBody3D = null
var tagged_enemies := {}
var _tag_clock := 0.0
var selected_loadout_slot := 0
var armor_loadout := "standard"
var slot_loadouts := [
	{"weaponFinish": "default", "attachments": [], "optic": "default"},
	{"weaponFinish": "default", "attachments": [], "optic": "default"},
	{"weaponFinish": "default", "attachments": [], "optic": "default"},
]

var _yaw := 0.0
var _prev_yaw := 0.0
var _rig_yaw := 0.0
var _pitch := 0.0
var _gravity := 16.0
var _bob_phase := 0.0
var _blast_shake := 0.0
var _cam_dist := 3.55
var _cam_shoulder := 0.68
## +1 = right shoulder (default over-shoulder view), -1 = left shoulder.
var shoulder_side := 1
var _slide_dir := Vector3.ZERO
var _aim_world_pt := Vector3.ZERO
var _damage_cooldown := 0.0
var _elapsed := 0.0
var _sprint_toggled := false
var _back_chord_used := false

@onready var head: Node3D = $Head
@onready var camera: Camera3D = $Head/Camera3D
@onready var col_shape: CollisionShape3D = $Collision

var viewmodel: WeaponViewmodel = null
var rig: CharacterRig = null
var flashlight: SpotLight3D = null


func _ready() -> void:
	add_to_group("player_group")
	collision_layer = 2
	collision_mask = 1 | 2 | 4
	floor_snap_length = 0.45
	floor_max_angle = deg_to_rad(50.0)
	wall_min_slide_angle = deg_to_rad(15.0)
	_prev_yaw = _yaw

	_init_ammo()
	if DisplayServer.get_name() != "headless":
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

	# 1P Viewmodel under Head/Camera3D
	viewmodel = get_node_or_null("Head/Camera3D/Viewmodel") as WeaponViewmodel
	if viewmodel == null:
		viewmodel = WeaponViewmodel.new()
		viewmodel.name = "Viewmodel"
		camera.add_child(viewmodel)

	# 3P Articulated CharacterRig under Player
	rig = get_node_or_null("Rig") as CharacterRig
	if rig == null:
		rig = CharacterRig.new()
		rig.name = "Rig"
		add_child(rig)
	_rebuild_rig()

	# Weapon-mounted tactical flashlight
	flashlight = SpotLight3D.new()
	flashlight.name = "Flashlight"
	flashlight.spot_range = 38.0
	flashlight.spot_angle = 26.0
	flashlight.light_energy = 3.2
	flashlight.light_color = Color(1.0, 0.96, 0.88)
	flashlight.visible = false
	camera.add_child(flashlight)

	_set_armed(false, true)
	load_loadout()
	_sync_weapon_visuals()


func _init_ammo() -> void:
	ammo = []
	var list := current_weapons_list()
	for i in range(list.size()):
		var slot_cfg: Dictionary = slot_loadouts[i]
		ammo.append(WeaponsData.get_magazine_capacity(list[i], slot_cfg.get("attachments", [])))


func current_weapons_list() -> Array:
	var list := WeaponsData.get_equippable_weapons(bf_mode, String(slot_loadouts[2].get("weapon", "rpg")))
	# Campaign Act I: Cole's personal M1911 replaces the generic 9mm in slot 0.
	if campaign_sidearm and not bf_mode and list.size() > 0:
		list[0] = WeaponsData.get_weapon(true, 0)
	return list


func set_campaign_sidearm(enabled: bool) -> void:
	if campaign_sidearm == enabled:
		return
	campaign_sidearm = enabled
	_init_ammo()
	_sync_weapon_visuals()
	weapon_changed.emit(String(current_weapon_spec().get("name", "")))


func set_special_weapon(choice: String) -> void:
	if choice not in ["rpg", "drone"]:
		return
	if is_instance_valid(drone):
		end_drone(false)
	slot_loadouts[2]["weapon"] = choice
	if ammo.size() == 3:
		ammo[2] = WeaponsData.get_magazine_capacity(current_weapons_list()[2])
	_rebuild_rig()
	_sync_weapon_visuals()


func current_weapon_spec() -> Dictionary:
	var list := current_weapons_list()
	return list[clampi(weapon_index, 0, list.size() - 1)]


func set_bf_mode(is_bf: bool, start_armed: bool = true) -> void:
	if is_instance_valid(drone):
		end_drone(false)
	bf_mode = is_bf
	weapon_index = clampi(weapon_index, 0, current_weapons_list().size() - 1)
	_init_ammo()
	if viewmodel:
		viewmodel.set_mode(bf_mode)
	_rebuild_rig()
	_set_armed(start_armed, false)
	_sync_weapon_visuals()


func apply_ruleset(id: String) -> void:
	ruleset = id
	var rs: Dictionary = WeaponsData.MP_RULESETS.get(id, WeaponsData.MP_RULESETS["core"])
	max_health = float(rs["max_health"])
	health = max_health
	armor = float(rs["start_armor"])


func apply_customization(patch: Dictionary) -> void:
	for k in patch.keys():
		custom_cfg[k] = patch[k]
	var slot_cfg: Dictionary = slot_loadouts[clampi(selected_loadout_slot, 0, 2)]
	for key in ["weaponFinish", "attachments", "optic"]:
		if patch.has(key):
			slot_cfg[key] = patch[key].duplicate(true) if typeof(patch[key]) == TYPE_ARRAY else patch[key]
	if patch.has("optic"):
		optic_id = String(patch["optic"])
	_rebuild_rig()
	_sync_weapon_visuals()


func save_loadout() -> bool:
	var file := FileAccess.open(LOADOUT_PATH, FileAccess.WRITE)
	if file == null:
		return false
	file.store_string(JSON.stringify({"custom_cfg": custom_cfg, "slot_loadouts": slot_loadouts, "armor_loadout": armor_loadout, "optic_id": optic_id}))
	file.close()
	return true


func load_loadout() -> bool:
	if not FileAccess.file_exists(LOADOUT_PATH):
		return false
	var file := FileAccess.open(LOADOUT_PATH, FileAccess.READ)
	if file == null:
		return false
	var parsed = JSON.parse_string(file.get_as_text())
	file.close()
	if typeof(parsed) != TYPE_DICTIONARY:
		return false
	var data: Dictionary = parsed
	if typeof(data.get("custom_cfg")) == TYPE_DICTIONARY:
		for key in data["custom_cfg"].keys():
			custom_cfg[key] = data["custom_cfg"][key]
	if typeof(data.get("slot_loadouts")) == TYPE_ARRAY and data["slot_loadouts"].size() == 3:
		slot_loadouts = data["slot_loadouts"].duplicate(true)
	if String(slot_loadouts[2].get("weapon", "rpg")) not in ["rpg", "drone"]:
		slot_loadouts[2]["weapon"] = "rpg"
	if ammo.size() == 3:
		ammo[2] = WeaponsData.get_magazine_capacity(current_weapons_list()[2])
	armor_loadout = String(data.get("armor_loadout", armor_loadout))
	if armor_loadout not in ["standard", "light", "heavy"]:
		armor_loadout = "standard"
	optic_id = String(data.get("optic_id", optic_id))
	_rebuild_rig()
	_sync_weapon_visuals()
	return true


func apply_armor_loadout() -> void:
	var base_armor := 50.0 if not bf_mode else float(WeaponsData.MP_RULESETS.get(ruleset, WeaponsData.MP_RULESETS["core"])["start_armor"])
	var bonus := 0.0 if armor_loadout == "standard" else (15.0 if armor_loadout == "light" else 30.0)
	custom_cfg["armorLoadout"] = armor_loadout
	armor = minf(100.0, base_armor + bonus)
	_rebuild_rig()


func save_profile() -> void:
	var payload := {
		"custom_cfg": custom_cfg,
		"optic_id": optic_id,
		"base_fov": base_fov,
		"mouse_sensitivity": mouse_sensitivity,
		"third_person": third_person,
		"aim_assist_preset": aim_assist_preset,
		"aim_response_curve": aim_response_curve,
		"stick_deadzone": stick_deadzone,
		"pad_axis_mode": pad_axis_mode,
	}
	var f := FileAccess.open(PROFILE_PATH, FileAccess.WRITE)
	if f:
		f.store_string(JSON.stringify(payload))
		f.close()


func load_profile() -> bool:
	if not FileAccess.file_exists(PROFILE_PATH):
		return false
	var f := FileAccess.open(PROFILE_PATH, FileAccess.READ)
	if f == null:
		return false
	var parsed = JSON.parse_string(f.get_as_text())
	f.close()
	if typeof(parsed) != TYPE_DICTIONARY:
		return false
	var d: Dictionary = parsed
	if typeof(d.get("custom_cfg")) == TYPE_DICTIONARY:
		for k in (d["custom_cfg"] as Dictionary).keys():
			custom_cfg[k] = d["custom_cfg"][k]
	optic_id = String(d.get("optic_id", optic_id))
	base_fov = float(d.get("base_fov", base_fov))
	mouse_sensitivity = float(d.get("mouse_sensitivity", mouse_sensitivity))
	third_person = bool(d.get("third_person", third_person))
	aim_assist_preset = String(d.get("aim_assist_preset", aim_assist_preset))
	aim_response_curve = String(d.get("aim_response_curve", aim_response_curve))
	stick_deadzone = clampf(float(d.get("stick_deadzone", stick_deadzone)), 0.02, 0.25)
	pad_axis_mode = String(d.get("pad_axis_mode", pad_axis_mode))
	_rebuild_rig()
	_sync_weapon_visuals()
	return true


func clear_profile() -> void:
	if FileAccess.file_exists(PROFILE_PATH):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(PROFILE_PATH))


func _rebuild_rig() -> void:
	if rig == null:
		return
	var opts := custom_cfg.duplicate(true)
	opts["military"] = bf_mode
	opts["owner"] = self
	opts["drawn"] = armed
	opts["weaponIndex"] = int(current_weapon_spec()["rig_slot"])
	opts["grenades"] = grenades
	opts["carriedSlots"] = []
	for spec in current_weapons_list():
		var slot := int(spec["rig_slot"])
		if not opts["carriedSlots"].has(slot):
			opts["carriedSlots"].append(slot)
	rig.build(opts)
	_set_rig_hitboxes_enabled(active_vehicle == null)
	rig.visible = third_person and active_vehicle == null


func _set_rig_hitboxes_enabled(enabled: bool) -> void:
	if rig:
		for area in rig.find_children("*", "Area3D", true, false):
			(area as Area3D).collision_layer = 8 if enabled else 0


func _sync_weapon_visuals() -> void:
	var w := current_weapon_spec()
	var slot := int(w["rig_slot"])
	var slot_cfg: Dictionary = slot_loadouts[clampi(weapon_index, 0, 2)]
	if viewmodel:
		viewmodel.set_mode(bf_mode)
		viewmodel.set_weapon(WeaponsData.get_viewmodel_index(bf_mode, weapon_index))
		viewmodel.apply_customization(String(slot_cfg.get("weaponFinish", "default")), slot_cfg.get("attachments", []), String(slot_cfg.get("optic", optic_id)))
		viewmodel.visible = (not third_person) and armed and (not cinematic_active) and (active_vehicle == null) and String(w.get("kind", "")) != "drone"
	if rig:
		rig.set_weapon(slot, armed)
		if String(slot_loadouts[2].get("weapon", "rpg")) == "drone" and ammo.size() == 3 and ammo[2] <= 0:
			rig.weapon_models[CharacterRig.SLOT_DRONE].visible = false
		for slot_i in range(3):
			var spec: Dictionary = current_weapons_list()[slot_i]
			var cfg: Dictionary = slot_loadouts[slot_i]
			rig.apply_weapon_customization(String(cfg.get("weaponFinish", "default")), WeaponsData.rig_attachments(cfg.get("attachments", []), String(cfg.get("optic", "default"))), int(spec["rig_slot"]))
		rig.visible = third_person and active_vehicle == null


func unlock_rpg() -> void:
	# Campaign pickup must actually replace the drone with the launcher.
	if String(slot_loadouts[2].get("weapon", "rpg")) != "rpg":
		set_special_weapon("rpg")
	select_weapon(2, true)


func select_weapon(idx: int, draw_now: bool = true) -> void:
	var list := current_weapons_list()
	weapon_index = clampi(idx, 0, list.size() - 1)
	reloading = false
	if draw_now and not armed:
		_set_armed(true)
	_sync_weapon_visuals()
	weapon_changed.emit(String(current_weapon_spec()["name"]))


func _current_optic_id() -> String:
	return String(slot_loadouts[clampi(weapon_index, 0, 2)].get("optic", optic_id))


func _is_scoped_lens(w: Dictionary = {}) -> bool:
	var spec := w if not w.is_empty() else current_weapon_spec()
	var optic := WeaponsData.optic_spec(_current_optic_id(), spec)
	return aiming and ads_blend > 0.82 and String(optic.get("overlay", "")) == "lens"


func _apply_mouse_look(rel: Vector2) -> void:
	if active_vehicle != null:
		if active_vehicle.has_method("handle_mouse_look"):
			active_vehicle.handle_mouse_look(rel, mouse_sensitivity)
		return
	var optic := WeaponsData.optic_spec(_current_optic_id(), current_weapon_spec())
	var total_zoom := maxf(1.0, float(optic.get("zoom", 1.0)) * ZOOM_LEVELS[zoom_index]) if aiming else 1.0
	var sens_scale := 1.0 / clampf(sqrt(total_zoom), 1.0, 4.0)
	_yaw -= rel.x * mouse_sensitivity * sens_scale
	_pitch = clampf(_pitch - rel.y * mouse_sensitivity * sens_scale, -1.45, 1.45)
	rotation.y = _yaw
	if viewmodel:
		viewmodel.add_mouse_sway(rel.x, rel.y)


func _read_right_stick(pads_override = null) -> Vector2:
	var pads: Array = Input.get_connected_joypads() if pads_override == null else pads_override
	if pads.is_empty():
		return Vector2.ZERO
	var raw := Vector2.ZERO
	for pid in pads:
		var rx := Input.get_joy_axis(pid, JOY_AXIS_RIGHT_X)
		var ry := Input.get_joy_axis(pid, JOY_AXIS_RIGHT_Y)
		var v := Vector2(rx, ry)
		if v.length_squared() > raw.length_squared():
			raw = v
	var mag := raw.length()
	var dz := clampf(stick_deadzone, 0.02, 0.25)
	if mag <= dz:
		return Vector2.ZERO
	var lin := clampf((mag - dz) / maxf(0.05, 1.0 - dz), 0.0, 1.0)
	var curved := WeaponsData.apply_aim_response_curve(lin, aim_response_curve)
	return (raw / mag) * curved


func _read_left_stick_mag() -> float:
	var raw := Vector2.ZERO
	for pid in Input.get_connected_joypads():
		var v := Vector2(Input.get_joy_axis(pid, JOY_AXIS_LEFT_X), Input.get_joy_axis(pid, JOY_AXIS_LEFT_Y))
		if v.length_squared() > raw.length_squared():
			raw = v
	var dz := clampf(stick_deadzone, 0.02, 0.25)
	var mag := raw.length()
	return clampf((mag - dz) / maxf(0.05, 1.0 - dz), 0.0, 1.0) if mag > dz else 0.0


func evaluate_aim_assist(targets_override: Array = []) -> Dictionary:
	var empty := {"target": null, "weight": 0.0, "slowdown_mult": 1.0, "dist": 0.0, "perp_dist": 1e9, "target_yaw": 0.0, "target_pitch": 0.0}
	var preset := WeaponsData.get_aim_assist_preset(aim_assist_preset)
	var bubble := float(preset.get("bubble_radius", 0.0))
	if String(preset.get("id", "off")) == "off" or bubble <= 0.0 or camera == null:
		return empty
	var list: Array = targets_override
	if list.is_empty() and get_tree():
		list = get_tree().get_nodes_in_group("npc")
	if list.is_empty():
		return empty

	var origin := camera.global_position
	var fwd := -camera.global_transform.basis.z
	var inner := float(preset.get("inner_radius", 0.42))
	var max_range := float(preset.get("max_range", 200.0))
	var max_slow := float(preset.get("max_slowdown", 0.52))
	var space := get_world_3d().direct_space_state if get_world_3d() else null

	var best = null
	var best_weight := -1.0
	var best_perp := 1e9
	var best_dist := 0.0
	var best_yaw := 0.0
	var best_pitch := 0.0

	for t in list:
		if not (t is Node3D) or not is_instance_valid(t):
			continue
		if t.get("alive") != null and not bool(t.get("alive")):
			continue
		var tgt_team := String(t.get("team") if t.get("team") != null else "")
		if tgt_team != "" and tgt_team == team:
			continue
		var cr := bool(t.get("crouching")) if t.get("crouching") != null else false
		var tp := (t as Node3D).global_position + Vector3(0.0, 0.85 if cr else 1.22, 0.0)
		var delta_v := tp - origin
		var d := delta_v.length()
		if d < 1.0 or d > max_range:
			continue
		var ndir := delta_v / d
		var dot := clampf(fwd.dot(ndir), -1.0, 1.0)
		if dot <= 0.25:
			continue
		var perp := d * sin(acos(dot))
		if perp > bubble:
			continue
		if space:
			var q := PhysicsRayQueryParameters3D.create(origin, tp)
			q.collision_mask = 1
			q.exclude = [get_rid()]
			if not space.intersect_ray(q).is_empty():
				continue
		var edge_t := clampf((perp - inner) / maxf(0.01, bubble - inner), 0.0, 1.0)
		var weight := 1.0 - edge_t * edge_t * (3.0 - 2.0 * edge_t)
		if weight > best_weight or (absf(weight - best_weight) < 1e-4 and perp < best_perp):
			best = t
			best_weight = weight
			best_perp = perp
			best_dist = d
			best_yaw = atan2(-ndir.x, -ndir.z)
			best_pitch = asin(clampf(ndir.y, -1.0, 1.0))

	if best == null:
		return empty
	return {
		"target": best,
		"weight": best_weight,
		"slowdown_mult": clampf(1.0 - max_slow * best_weight, 0.15, 1.0),
		"dist": best_dist,
		"perp_dist": best_perp,
		"target_yaw": best_yaw,
		"target_pitch": best_pitch,
	}


func apply_rotational_aim_assist(delta: float, right_stick: Vector2, left_mag: float, targets_override: Array = []) -> void:
	if left_mag <= 0.01 or active_vehicle != null:
		return
	var preset := WeaponsData.get_aim_assist_preset(aim_assist_preset)
	var raa := float(preset.get("raa_strength", 0.0))
	if String(preset.get("id", "off")) == "off" or raa <= 0.0:
		return
	var ev := evaluate_aim_assist(targets_override)
	if ev["target"] == null:
		return
	var d := float(ev["dist"])
	var w := float(ev["weight"])
	var range_scale := 1.0 if d <= 80.0 else clampf(1.0 - (d - 80.0) / 150.0, 0.25, 1.0)
	var max_step := deg_to_rad(float(preset.get("max_raa_deg", 18.0))) * range_scale * raa * w
	var yaw_diff := wrapf(float(ev["target_yaw"]) - _yaw, -PI, PI)
	var pitch_diff := float(ev["target_pitch"]) - _pitch
	var pushing_away := (-right_stick.x * yaw_diff < -0.02) or (-right_stick.y * pitch_diff < -0.02)
	var alpha := clampf(1.0 - exp(-delta * 9.5 * raa * w * left_mag), 0.0, 0.28) * (0.15 if pushing_away else 1.0)
	_yaw += clampf(yaw_diff * alpha, -max_step * delta * 6.0, max_step * delta * 6.0)
	rotation.y = _yaw
	_pitch = clampf(_pitch + clampf(pitch_diff * alpha, -max_step * delta * 4.5, max_step * delta * 4.5), -1.45, 1.45)


func _any_joy_button(btn: int) -> bool:
	for pid in Input.get_connected_joypads():
		if Input.is_joy_button_pressed(pid, btn):
			return true
	return false


func _menu_open() -> bool:
	for m in get_tree().get_nodes_in_group("menu_ui"):
		if bool(m.get("visible")):
			return true
	return false


func _input(event: InputEvent) -> void:
	if cinematic_active:
		return
	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		if not _menu_open():
			if is_instance_valid(drone):
				drone.look(event.relative, mouse_sensitivity)
			else:
				_apply_mouse_look(event.relative)


func _unhandled_input(event: InputEvent) -> void:
	if cinematic_active:
		return
	if is_instance_valid(drone):
		if event.is_action_pressed("interact"):
			end_drone(false)
		elif event.is_action_pressed("melee"):
			end_drone(true)
		elif event.is_action_pressed("aim"):
			tag_drone_target()
		return
	if event is InputEventMouseButton and event.pressed:
		if DisplayServer.get_name() != "headless" and Input.mouse_mode != Input.MOUSE_MODE_CAPTURED:
			if not _menu_open():
				Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

	if event is InputEventJoypadButton:
		var jb := event as InputEventJoypadButton
		if jb.button_index == JOY_BUTTON_BACK:
			# BACK doubles as switch_shoulder (see project.godot); chords with
			# other buttons are still tracked below for holster/DPad gestures.
			if jb.pressed:
				_back_chord_used = false
			return
		if jb.pressed and _any_joy_button(JOY_BUTTON_BACK):
			if jb.button_index == JOY_BUTTON_RIGHT_STICK and active_vehicle == null:
				_back_chord_used = true
				_set_armed(not armed)
				get_viewport().set_input_as_handled()
				return
			if jb.button_index in [JOY_BUTTON_DPAD_UP, JOY_BUTTON_DPAD_DOWN, JOY_BUTTON_DPAD_LEFT, JOY_BUTTON_DPAD_RIGHT]:
				_back_chord_used = true
				return
		if jb.pressed and jb.button_index == JOY_BUTTON_LEFT_STICK and active_vehicle == null:
			_sprint_toggled = not _sprint_toggled

	if event.is_action_pressed("interact"):
		if active_vehicle != null:
			exit_vehicle()
		elif vehicle_manager and vehicle_manager.has_method("try_enter_nearest"):
			vehicle_manager.try_enter_nearest(self)
		return

	if active_vehicle != null:
		if event.is_action_pressed("camera_toggle"):
			if active_vehicle.has_method("toggle_camera_mode"):
				active_vehicle.toggle_camera_mode()
			else:
				third_person = not third_person
		return

	if event is InputEventJoypadButton and event.pressed:
		var jb := event as InputEventJoypadButton
		if jb.button_index == JOY_BUTTON_RIGHT_SHOULDER and not aiming:
			_throw_grenade()
			return
		elif jb.button_index == JOY_BUTTON_LEFT_SHOULDER and not aiming:
			if in_cover and health < max_health:
				start_bandage()
			else:
				flashlight_on = not flashlight_on
				if flashlight:
					flashlight.visible = flashlight_on
			return
		elif jb.button_index == JOY_BUTTON_RIGHT_STICK and aiming:
			zoom_index = (zoom_index + 1) % ZOOM_LEVELS.size()
			return

	if event.is_action_pressed("lower_weapon"):
		_set_armed(not armed)
	elif event.is_action_pressed("reload"):
		_start_reload()
	elif event.is_action_pressed("camera_toggle"):
		third_person = not third_person
	elif event.is_action_pressed("switch_shoulder") and third_person:
		shoulder_side = -shoulder_side
	elif event.is_action_pressed("weapon_next"):
		if _is_scoped_lens():
			zoom_index = mini(ZOOM_LEVELS.size() - 1, zoom_index + 1)
		else:
			_cycle_weapon(1)
	elif event.is_action_pressed("weapon_prev"):
		if _is_scoped_lens():
			zoom_index = maxi(0, zoom_index - 1)
		else:
			_cycle_weapon(-1)
	elif event.is_action_pressed("stance_crouch"):
		if sprinting and velocity.length() > 5.5:
			sliding = true
			slide_timer = 0.55
			var flat_v := Vector3(velocity.x, 0.0, velocity.z)
			_slide_dir = flat_v.normalized() if flat_v.length_squared() > 0.01 else -transform.basis.z
			crouching = true
			prone = false
			in_cover = false
			cover_tucked = false
		else:
			_crouch_held = true
			_crouch_hold_time = 0.0
			_crouch_hold_consumed = false
	elif event.is_action_released("stance_crouch"):
		if _crouch_held and not _crouch_hold_consumed:
			if prone:
				prone = false
				crouching = true
			else:
				crouching = not crouching
				if not crouching:
					in_cover = false
					cover_tucked = false
		_crouch_held = false
	elif event.is_action_pressed("stance_prone"):
		prone = not prone
		crouching = false
		sliding = false
		in_cover = false
		cover_tucked = false
	elif event.is_action_pressed("bandage"):
		start_bandage()
	elif event.is_action_pressed("grenade"):
		_throw_grenade()
	elif event.is_action_pressed("melee"):
		_try_melee()
	elif event.is_action_pressed("flashlight"):
		flashlight_on = not flashlight_on
		if flashlight:
			flashlight.visible = flashlight_on
	elif event.is_action_pressed("cycle_optic"):
		var pool := WeaponsData.OPTIC_POOL
		var slot_cfg: Dictionary = slot_loadouts[clampi(weapon_index, 0, 2)]
		var cur := pool.find(String(slot_cfg.get("optic", optic_id)))
		optic_id = pool[(cur + 1) % pool.size()]
		slot_cfg["optic"] = optic_id
		_sync_weapon_visuals()
	elif event.is_action_pressed("cycle_zoom") and not (event is InputEventJoypadButton):
		zoom_index = (zoom_index + 1) % ZOOM_LEVELS.size()
	else:
		for i in range(3):
			if event.is_action_pressed("weapon_%d" % (i + 1)):
				if i < current_weapons_list().size():
					select_weapon(i, true)
				break


func _process(delta: float) -> void:
	_elapsed += delta
	_tag_clock += delta
	if _tag_clock >= 0.25:
		_tag_clock = 0.0
		for target in tagged_enemies.keys():
			if not is_instance_valid(target) or not bool(target.get("alive")) or float(tagged_enemies[target]) <= _elapsed:
				tagged_enemies.erase(target)
	if is_instance_valid(drone) and cinematic_active:
		end_drone(false)
	if is_instance_valid(drone):
		_damage_cooldown = maxf(0.0, _damage_cooldown - delta)
		return
	if cinematic_active:
		if viewmodel:
			viewmodel.visible = false
		return

	if active_vehicle != null:
		_damage_cooldown = maxf(0.0, _damage_cooldown - delta)
		if is_instance_valid(active_vehicle):
			global_position = (active_vehicle as Node3D).global_position
			var v_stick := _read_right_stick()
			if v_stick != Vector2.ZERO and active_vehicle.has_method("handle_gamepad_look"):
				active_vehicle.handle_gamepad_look(v_stick, delta)
		if viewmodel:
			viewmodel.visible = false
		if rig:
			rig.visible = false
		return

	fire_cooldown = maxf(0.0, fire_cooldown - delta)
	melee_timer = maxf(0.0, melee_timer - delta)
	muzzle_timer = maxf(0.0, muzzle_timer - delta)
	_damage_cooldown = maxf(0.0, _damage_cooldown - delta)
	recoil_pitch = lerpf(recoil_pitch, 0.0, 1.0 - exp(-delta * 13.0))
	recoil_yaw = lerpf(recoil_yaw, 0.0, 1.0 - exp(-delta * 13.0))

	# Hold crouch >= 0.34s toggles prone (tap handled on release)
	if _crouch_held and Input.is_action_pressed("stance_crouch"):
		_crouch_hold_time += delta
		if _crouch_hold_time >= PRONE_HOLD_TIME and not _crouch_hold_consumed:
			_crouch_hold_consumed = true
			if prone:
				prone = false
				crouching = false
				in_cover = false
			else:
				prone = true
				crouching = false
				sliding = false
				in_cover = false
			cover_tucked = false

	# Gamepad right-stick look across connected controllers with aim assist slowdown + RAA
	var stick := _read_right_stick()
	var left_mag := _read_left_stick_mag()
	if stick != Vector2.ZERO:
		var optic := WeaponsData.optic_spec(_current_optic_id(), current_weapon_spec())
		var total_zoom := maxf(1.0, float(optic.get("zoom", 1.0)) * ZOOM_LEVELS[zoom_index]) if aiming else 1.0
		var sens_scale := 1.0 / clampf(sqrt(total_zoom), 1.0, 4.0)
		var aa := evaluate_aim_assist()
		var slow := float(aa.get("slowdown_mult", 1.0))
		_yaw -= stick.x * 2.4 * sens_scale * slow * delta
		rotation.y = _yaw
		_pitch = clampf(_pitch - stick.y * 1.8 * sens_scale * slow * delta, -1.45, 1.45)
	if left_mag > 0.01:
		apply_rotational_aim_assist(delta, stick, left_mag)

	# Bandaging in cover
	if bandaging:
		if not in_cover or prone or aiming or Input.is_action_pressed("fire"):
			bandaging = false
		else:
			bandage_timer -= delta
			if bandage_timer <= 0.0:
				bandaging = false
				health = minf(max_health, health + 35.0)

	# Health regeneration per MP ruleset
	var rs: Dictionary = WeaponsData.MP_RULESETS.get(ruleset, WeaponsData.MP_RULESETS["core"])
	if _damage_cooldown <= 0.0 and health < max_health and float(rs["regen_rate"]) > 0.0:
		health = minf(max_health, health + float(rs["regen_rate"]) * delta)

	if reloading:
		reload_timer -= delta
		if reload_timer <= 0.0:
			reloading = false
			ammo[weapon_index] = _magazine_capacity()

	aiming = armed and not reloading and melee_timer <= 0.0 and Input.is_action_pressed("aim")
	ads_blend = lerpf(ads_blend, 1.0 if aiming else 0.0, 1.0 - exp(-delta * 14.0))

	var lean_l := Input.get_action_strength("lean_left")
	var lean_r := Input.get_action_strength("lean_right")
	if not aiming:
		if _any_joy_button(JOY_BUTTON_LEFT_SHOULDER) and not Input.is_key_pressed(KEY_Q):
			lean_l = 0.0
		if _any_joy_button(JOY_BUTTON_RIGHT_SHOULDER) and not Input.is_key_pressed(KEY_E):
			lean_r = 0.0
	var target_lean := lean_r - lean_l
	lean_dir = target_lean
	var allowed_lean := compute_allowed_lean(target_lean)
	lean_amount = lerpf(lean_amount, allowed_lean, 1.0 - exp(-delta * 14.0))
	cover_tucked = in_cover and (not aiming) and (not Input.is_action_pressed("fire")) and (muzzle_timer <= 0.0) and (absf(lean_amount) < 0.25)

	if Input.is_action_pressed("fire") and armed and not sprinting and not reloading and melee_timer <= 0.0 and fire_cooldown <= 0.0:
		_fire()

	_update_camera_and_rig(delta)


func add_blast_shake(amount: float) -> void:
	_blast_shake = maxf(_blast_shake, clampf(amount, 0.0, 2.1))


func start_bandage() -> bool:
	if not in_cover or not crouching or prone or health >= max_health or bandaging:
		return false
	bandaging = true
	bandage_timer = 2.0
	aiming = false
	return true


func compute_allowed_lean(desired: float) -> float:
	if absf(desired) < 0.001 or head == null:
		return 0.0
	var world_3d := get_world_3d()
	if world_3d == null:
		return desired
	var space := world_3d.direct_space_state
	var origin := head.global_position
	var side_dir := transform.basis.x * signf(desired)
	var max_reach := LEAN_MAX_OFFSET + 0.36
	var q := PhysicsRayQueryParameters3D.create(origin, origin + side_dir * max_reach)
	q.collision_mask = 1
	q.exclude = [get_rid()]
	var hit := space.intersect_ray(q)
	if hit.is_empty():
		return desired
	var avail := maxf(0.0, origin.distance_to(hit["position"]) - 0.36)
	var max_ratio := clampf(avail / LEAN_MAX_OFFSET, 0.0, 1.0)
	return clampf(desired, -max_ratio, max_ratio)


func get_hit_heights() -> Dictionary:
	if prone:
		return {"head": 0.55, "body": 0.35}
	if in_cover and cover_tucked:
		return {"head": 0.95, "body": 0.65}
	if in_cover and not cover_tucked:
		return {"head": 1.62, "body": 1.40}
	if crouching:
		return {"head": 1.35, "body": 0.85}
	return {"head": 1.65, "body": 1.15}


func get_stance_pill() -> String:
	var tag := "STAND"
	if sliding:
		tag = "SLIDING"
	elif lean_amount < -0.25:
		tag = "LEAN L"
	elif lean_amount > 0.25:
		tag = "LEAN R"
	elif in_cover:
		tag = "COVER"
	elif prone:
		tag = "PRONE"
	elif crouching:
		tag = "CROUCH"
	if third_person:
		tag += " · %s SHOULDER" % ("L" if shoulder_side < 0 else "R")
		tag += " · 3P"
	else:
		tag += " · 1P"
	return tag


func _physics_process(delta: float) -> void:
	if is_instance_valid(drone):
		velocity.x = 0.0
		velocity.z = 0.0
		velocity.y -= _gravity * delta
		move_and_slide()
		return
	if active_vehicle != null or cinematic_active:
		return

	if sliding:
		slide_timer -= delta
		if slide_timer <= 0.0:
			sliding = false

	var input_dir := Vector2(
		Input.get_action_strength("move_right") - Input.get_action_strength("move_left"),
		Input.get_action_strength("move_back") - Input.get_action_strength("move_forward")
	)
	var moving := input_dir.length() > 0.05
	if not moving or crouching or prone or aiming or sliding or reloading:
		_sprint_toggled = false
	sprinting = (Input.is_action_pressed("sprint") or _sprint_toggled) and moving and not crouching and not prone and not aiming and not sliding

	var speed := WALK_SPEED
	if sliding:
		speed = SLIDE_SPEED
	elif prone:
		speed = PRONE_SPEED
	elif crouching:
		speed = CROUCH_SPEED
	elif sprinting:
		speed = SPRINT_SPEED

	var direction := (transform.basis * Vector3(input_dir.x, 0.0, input_dir.y)).normalized()
	if sliding:
		var t := clampf(1.0 - slide_timer / 0.55, 0.0, 1.0)
		var slide_spd := lerpf(SLIDE_SPEED, 4.5, t)
		velocity.x = _slide_dir.x * slide_spd
		velocity.z = _slide_dir.z * slide_spd
		_bob_phase += delta * slide_spd * 0.5
	elif direction.length() > 0.01:
		var accel_rate := (15.0 if is_on_floor() else 4.5) * delta
		velocity.x = move_toward(velocity.x, direction.x * speed, speed * accel_rate)
		velocity.z = move_toward(velocity.z, direction.z * speed, speed * accel_rate)
		_bob_phase += delta * Vector2(velocity.x, velocity.z).length() * 1.45
		if is_on_floor():
			footstep_timer -= delta
			if footstep_timer <= 0.0:
				footstep_timer = 0.34 if sprinting else 0.48
				if audio and audio.has_method("footstep"):
					audio.footstep(global_position)
	else:
		var decel_rate := (18.0 if is_on_floor() else 2.5) * delta
		velocity.x = move_toward(velocity.x, 0.0, speed * decel_rate)
		velocity.z = move_toward(velocity.z, 0.0, speed * decel_rate)

	if not is_on_floor():
		velocity.y -= _gravity * delta
	elif Input.is_action_just_pressed("jump"):
		if prone:
			prone = false
		elif _try_vault():
			pass
		else:
			velocity.y = JUMP_VELOCITY

	# Contextual crouch cover + eye height & capsule for stance.
	update_cover(delta)
	var target_eye := 0.45 if prone else (0.88 if (in_cover and cover_tucked) else (1.56 if in_cover else (1.05 if crouching else 1.62)))
	head.position.y = lerpf(head.position.y, target_eye, 1.0 - exp(-delta * 14.0))
	if col_shape and col_shape.shape is CapsuleShape3D:
		var cap := col_shape.shape as CapsuleShape3D
		var th := 0.72 if prone else (1.15 if crouching else 1.75)
		cap.height = lerpf(cap.height, th, 1.0 - exp(-delta * 14.0))
		col_shape.position.y = cap.height * 0.5 + 0.02

	move_and_slide()


func update_cover(dt: float) -> void:
	if not is_on_floor() or not crouching or prone or sliding or active_vehicle != null:
		in_cover = false
		cover_tucked = false
		return
	var space := get_world_3d().direct_space_state
	var probe_origin := global_position + Vector3(0.0, 0.55, 0.0)
	var best_dist := 99.0
	var best_pos := Vector3.ZERO
	var best_norm := Vector3.ZERO
	var best_top_y := 0.0

	for i in range(8):
		var ang := float(i) * (TAU / 8.0)
		var dir := Vector3(cos(ang), 0.0, sin(ang))
		var q := PhysicsRayQueryParameters3D.create(probe_origin, probe_origin + dir * 1.25)
		q.collision_mask = 1 | 2
		q.exclude = [get_rid()]
		var hit := space.intersect_ray(q)
		if hit.is_empty():
			continue
		var hpos: Vector3 = hit["position"]
		var hnorm: Vector3 = hit["normal"]
		var d := probe_origin.distance_to(hpos)
		if d >= best_dist:
			continue
		var flat_n := Vector3(hnorm.x, 0.0, hnorm.z)
		if flat_n.length_squared() < 0.01:
			continue
		flat_n = flat_n.normalized()
		var inset_pt := hpos - flat_n * 0.08
		var top_q := PhysicsRayQueryParameters3D.create(
			Vector3(inset_pt.x, global_position.y + 1.85, inset_pt.z),
			Vector3(inset_pt.x, global_position.y + 0.05, inset_pt.z)
		)
		top_q.collision_mask = 1 | 2
		top_q.exclude = [get_rid()]
		var top_hit := space.intersect_ray(top_q)
		if top_hit.is_empty():
			continue
		var rel_top: float = float(top_hit["position"].y) - global_position.y
		if rel_top >= COVER_MIN_H and rel_top <= COVER_MAX_H:
			best_dist = d
			best_pos = hpos
			best_norm = flat_n
			best_top_y = float(top_hit["position"].y)

	if best_dist < 1.25:
		in_cover = true
		cover_normal = best_norm
		cover_top_y = best_top_y
		if best_dist > 0.62:
			var desired_xz := Vector2(best_pos.x + cover_normal.x * 0.56, best_pos.z + cover_normal.z * 0.56)
			var cur_xz := Vector2(global_position.x, global_position.z)
			var next_xz := cur_xz.lerp(desired_xz, minf(1.0, dt * 8.0))
			global_position.x = next_xz.x
			global_position.z = next_xz.y
	else:
		in_cover = false
	cover_tucked = in_cover and (not aiming) and (not Input.is_action_pressed("fire")) and (muzzle_timer <= 0.0) and (absf(lean_amount) < 0.25)


func _try_vault() -> bool:
	var space := get_world_3d().direct_space_state
	var fwd := -transform.basis.z
	var low_q := PhysicsRayQueryParameters3D.create(global_position + Vector3(0, 0.65, 0), global_position + Vector3(0, 0.65, 0) + fwd * 1.15)
	low_q.exclude = [get_rid()]
	var low_hit := space.intersect_ray(low_q)
	if low_hit.is_empty():
		return false
	var high_q := PhysicsRayQueryParameters3D.create(global_position + Vector3(0, 1.65, 0), global_position + Vector3(0, 1.65, 0) + fwd * 1.25)
	high_q.exclude = [get_rid()]
	var high_hit := space.intersect_ray(high_q)
	if not high_hit.is_empty():
		return false
	velocity.y = 6.2
	velocity.x += fwd.x * 4.5
	velocity.z += fwd.z * 4.5
	return true


func _compute_aim_point() -> Vector3:
	if camera == null:
		return global_position + (-transform.basis.z) * 100.0
	var origin := camera.global_position
	var cam_fwd := -camera.global_transform.basis.z
	var space := get_world_3d().direct_space_state if get_world_3d() else null
	if space == null:
		return origin + cam_fwd * 180.0
	var q := PhysicsRayQueryParameters3D.create(origin, origin + cam_fwd * 320.0)
	q.collision_mask = 1 | 2 | 4 | 8
	q.exclude = [get_rid()]
	var hit := space.intersect_ray(q)
	if not hit.is_empty():
		return hit["position"]
	return origin + cam_fwd * 180.0


func _update_camera_and_rig(dt: float) -> void:
	# Explosion blast shake decays like the JS player.shake (js/game.js:13751).
	_blast_shake *= exp(-dt * 7.0)
	if _blast_shake < 0.001:
		_blast_shake = 0.0
	var shake_x := randf_range(-0.5, 0.5) * _blast_shake * 0.028
	var shake_y := randf_range(-0.5, 0.5) * _blast_shake * 0.022
	var pitch_total := clampf(_pitch + recoil_pitch + shake_y * 0.5, -1.42, 1.42)
	head.rotation.x = pitch_total
	head.rotation.y = recoil_yaw + shake_x * 0.5
	var horiz_spd := Vector2(velocity.x, velocity.z).length()
	var speed_ratio := horiz_spd / WALK_SPEED
	var turn_rate := wrapf(_yaw - _prev_yaw, -PI, PI) / maxf(dt, 0.001)
	_prev_yaw = _yaw

	var local_vel := transform.basis.inverse() * Vector3(velocity.x, 0.0, velocity.z)
	var raw_move_yaw := atan2(-local_vel.x, -local_vel.z) if horiz_spd > 0.35 else 0.0

	var w := current_weapon_spec()
	var reload_prog := 1.0 - clampf(reload_timer / maxf(0.1, float(w["reload"])), 0.0, 1.0) if reloading else 0.0
	var kick := clampf(recoil_pitch / maxf(0.001, float(w.get("recoil", 0.01))), 0.0, 2.0)
	var melee_sw := sin((1.0 - melee_timer / 0.6) * PI) if melee_timer > 0.0 else 0.0

	var optic := WeaponsData.optic_spec(_current_optic_id(), w)
	var is_scoped_lens := _is_scoped_lens(w)
	if third_person and not is_scoped_lens:
		camera.rotation.z = -lean_amount * 0.06
		# Leaning flips the camera to the peeking side (lean overrides the
		# shoulder toggle so the weapon clears the cover edge).
		var effective_side := shoulder_side
		if absf(lean_dir) > 0.05:
			effective_side = -1.0 if lean_dir < 0.0 else 1.0
		_cam_shoulder = lerpf(_cam_shoulder, effective_side * lerpf(0.68, 0.52, ads_blend), 1.0 - exp(-dt * 12.0))
		var desired_dist := lerpf(camera_distance, 1.95, ads_blend)
		var pivot := Vector3(_cam_shoulder + lean_amount * 0.25, 0.28 + ads_blend * 0.04, 0.0)
		var pivot_world := head.to_global(pivot)
		var back_dir_world := head.global_transform.basis.z
		var desired_world := pivot_world + back_dir_world * desired_dist

		var space := get_world_3d().direct_space_state
		var q := PhysicsRayQueryParameters3D.create(pivot_world, desired_world)
		q.collision_mask = 1
		q.exclude = [get_rid()]
		var hit := space.intersect_ray(q)
		var allowed := desired_dist
		if not hit.is_empty():
			allowed = maxf(0.85, pivot_world.distance_to(hit["position"]) - 0.24)
		var rate := 24.0 if allowed < _cam_dist else 9.0
		_cam_dist = lerpf(_cam_dist, allowed, 1.0 - exp(-dt * rate))
		camera.position = pivot + Vector3(shake_x, shake_y, _cam_dist)
	else:
		var bob_amt := 0.0 if is_scoped_lens else (clampf(speed_ratio, 0.0, 1.3) * (0.35 if aiming else 1.0) if is_on_floor() else 0.0)
		var bob_x := cos(_bob_phase * 0.5) * 0.018 * bob_amt
		var bob_y := sin(_bob_phase) * 0.022 * bob_amt
		camera.position = Vector3(lean_amount * LEAN_MAX_OFFSET + bob_x + shake_x, bob_y + shake_y, 0.0)
		camera.rotation.z = -lean_amount * (0.06 if is_scoped_lens else 0.10) + shake_x * 0.35

	_aim_world_pt = _compute_aim_point()

	# Dynamic FOV for sprint + zoom + optic magnification
	var sprint_boost := 6.0 if (sprinting and not aiming) else 0.0
	var ads_fov := base_fov / maxf(1.0, float(optic.get("zoom", 1.0)) * ZOOM_LEVELS[zoom_index])
	var target_fov := lerpf(base_fov + sprint_boost, ads_fov, ads_blend)
	camera.fov = lerpf(camera.fov, target_fov, 1.0 - exp(-dt * 12.0))

	if viewmodel:
		viewmodel.update_viewmodel(dt, {
			"show": (not third_person) and (armed or melee_timer > 0.0) and (not is_scoped_lens) and (not cinematic_active) and (active_vehicle == null) and (String(w.get("kind", "")) != "drone" or melee_timer > 0.0),
			"ads_blend": ads_blend,
			"speed_ratio": speed_ratio,
			"bob_phase": _bob_phase,
			"sprinting": sprinting,
			"reloading": reloading,
			"reload_progress": reload_prog,
			"recoil_kick": kick,
			"lean": lean_amount,
			"ammo": ammo[weapon_index] if weapon_index < ammo.size() else 0,
			"melee_swing": melee_sw,
			"knife_drawn": melee_timer > 0.0,
		})

	if rig:
		rig.visible = third_person and (not is_scoped_lens) and active_vehicle == null
		var face_aim := (not third_person) or (armed and not sprinting) or aiming or muzzle_timer > 0.0 or fire_cooldown > float(w["rate"]) * 0.4
		var target_rig_yaw := 0.0 if (face_aim or horiz_spd <= 0.35) else raw_move_yaw
		var yaw_diff := wrapf(target_rig_yaw - _rig_yaw, -PI, PI)
		_rig_yaw = wrapf(_rig_yaw + yaw_diff * (1.0 - exp(-dt * 12.0)), -PI, PI)
		rig.rotation.y = _rig_yaw
		var rel_strafe := wrapf(raw_move_yaw - _rig_yaw, -PI, PI) if horiz_spd > 0.35 else 0.0
		rig.set_grenade_count(grenades)
		rig.set_pose({
			"dt": dt,
			"walkPhase": _bob_phase,
			"speedRatio": speed_ratio,
			"strafeAngle": rel_strafe,
			"turnRate": turn_rate,
			"crouching": 1.0 if crouching else 0.0,
			"prone": 1.0 if prone else 0.0,
			"aiming": 1.0 if aiming else 0.0,
			"firing": fire_cooldown > float(w["rate"]) * 0.4,
			"reloading": reloading,
			"reloadProgress": reload_prog,
			"weaponIndex": int(w["rig_slot"]),
			"pitch": _pitch,
			"lean": lean_amount,
			"shoulderSide": shoulder_side,
			"inCover": in_cover and cover_tucked,
			"sliding": sliding,
			"onGround": is_on_floor(),
			"vy": velocity.y,
			"hasWeapon": armed,
			"weaponLowered": not armed,
			"meleeSwing": melee_sw,
			"knifeDrawn": melee_timer > 0.0,
			"meleeProgress": 1.0 - melee_timer / 0.6 if melee_timer > 0.0 else 0.0,
		})


# ---------------------------------------------------------------- weapons ----
func _set_armed(next: bool, silent: bool = false) -> void:
	armed = next
	if not armed:
		reloading = false
		aiming = false
	_sync_weapon_visuals()
	if not silent:
		armed_changed.emit(armed)


func _magazine_capacity() -> int:
	var slot_cfg: Dictionary = slot_loadouts[clampi(weapon_index, 0, 2)]
	return WeaponsData.get_magazine_capacity(current_weapon_spec(), slot_cfg.get("attachments", []))


func _current_attachments() -> Array:
	return slot_loadouts[clampi(weapon_index, 0, 2)].get("attachments", [])


func _cycle_weapon(dir: int) -> void:
	var list := current_weapons_list()
	select_weapon(wrapi(weapon_index + dir, 0, list.size()), true)


func _start_reload() -> void:
	if String(current_weapon_spec().get("kind", "")) == "drone":
		return
	if reloading or not armed:
		return
	if ammo[weapon_index] >= _magazine_capacity():
		return
	reloading = true
	var w := current_weapon_spec()
	reload_timer = float(w["reload"])
	if audio and audio.has_method("reload"):
		audio.reload("pistol" if int(w["rig_slot"]) == WeaponsData.RIG_PISTOL else "rifle", 0)


func _fire() -> void:
	if String(current_weapon_spec().get("kind", "")) == "drone":
		deploy_drone()
		return
	if ammo[weapon_index] <= 0:
		_start_reload()
		return
	var w := current_weapon_spec()
	ammo[weapon_index] -= 1
	fire_cooldown = float(w["rate"])
	muzzle_timer = 0.25
	cover_tucked = false

	var rec := float(w.get("recoil", 0.01))
	var rech := float(w.get("recoil_h", 0.004))
	if _current_attachments().has("grip"):
		rec *= 0.78
	if _current_attachments().has("muzzle_brake"):
		rec *= 0.82
		rech *= 0.75
	if prone:
		rec *= 0.62
		rech *= 0.62
	elif crouching:
		rec *= 0.78
		rech *= 0.78
	recoil_pitch = minf(0.18, recoil_pitch + rec)
	recoil_yaw += randf_range(-rech, rech)

	if viewmodel:
		viewmodel.trigger_fire()
	if rig:
		rig.kick(1.0)
		rig.trigger_muzzle_flash()
	if audio and audio.has_method("shoot"):
		audio.shoot(String(w["sound"]), global_position, _current_attachments().has("silencer"))

	var origin := camera.global_position
	var fwd := -camera.global_transform.basis.z
	if third_person and rig and not _is_scoped_lens(w):
		var aim_pt := _compute_aim_point()
		_aim_world_pt = aim_pt
		# Always fire from the muzzle along the line to the crosshair hit so the
		# 3P shooting line matches what the player sees (hip-fire at close range
		# still originates near the camera).
		var muz_pos := rig.muzzle_position()
		if muz_pos.distance_to(aim_pt) >= 0.6:
			origin = muz_pos
			fwd = (aim_pt - muz_pos).normalized()
		else:
			fwd = (aim_pt - origin).normalized()
	var spread := float(w.get("ads_spread" if aiming else "spread", 0.006))
	# Moving bleeds spread toward move_spread proportionally to speed instead of
	# snapping to the full penalty the moment any movement starts, so aiming
	# while moving stays usable (walking ≈ half penalty, sprinting ≈ full).
	var horiz_spd := Vector2(velocity.x, velocity.z).length()
	var move_frac := clampf((horiz_spd - 1.0) / maxf(1.0, SPRINT_SPEED - 1.0), 0.0, 1.0)
	if move_frac > 0.0:
		spread = lerpf(spread, float(w.get("move_spread", spread)), move_frac)
	if prone:
		spread *= 0.50
	elif crouching:
		spread *= 0.72

	if String(w.get("kind", "bullet")) == "rocket":
		if projectiles and projectiles.has_method("spawn_rocket"):
			projectiles.spawn_rocket(origin + fwd * 0.8, fwd, w, self, team)
			return

	var pellets := int(w.get("pellets", 1))
	for _p in range(pellets):
		var dir := (fwd + Vector3(randf_range(-spread, spread), randf_range(-spread, spread), randf_range(-spread, spread))).normalized()
		if projectiles and projectiles.has_method("spawn_bullet"):
			projectiles.spawn_bullet({
				"origin": origin + dir * 0.4,
				"dir": dir,
				"weapon": w,
				"attachments": _current_attachments(),
				"shooter": self,
				"team": team,
				"exclude": [get_rid()],
			})
		else:
			# Direct raycast fallback when run standalone in minimal test scenes.
			var space := get_world_3d().direct_space_state
			var q := PhysicsRayQueryParameters3D.create(origin, origin + dir * 200.0)
			q.exclude = [get_rid()]
			var hit := space.intersect_ray(q)
			if not hit.is_empty() and hit.get("collider") and hit["collider"].has_method("take_damage"):
				hit["collider"].take_damage(float(w["damage"]), hit["position"], "torso")



func deploy_drone() -> bool:
	if is_instance_valid(drone) or active_vehicle != null or cinematic_active or not armed or String(current_weapon_spec().get("kind", "")) != "drone" or ammo[2] <= 0:
		return false
	var craft := Drone.new()
	craft.name = "ReconDrone"
	craft.pilot = self
	get_parent().add_child(craft)
	craft.global_position = head.global_position - transform.basis.z * 1.5 + Vector3(0, 0.4, 0)
	craft.rotation.y = _yaw
	drone = craft
	ammo[2] -= 1
	velocity = Vector3.ZERO
	aiming = false
	craft.camera.current = true
	if rig:
		rig.visible = true
		rig.weapon_models[CharacterRig.SLOT_DRONE].visible = false
	if viewmodel:
		viewmodel.visible = false
	return true


func end_drone(detonate: bool) -> void:
	if not is_instance_valid(drone):
		return
	var craft := drone
	var at: Vector3 = craft.global_position
	drone = null
	craft.queue_free()
	if not cinematic_active:
		camera.current = true
	_sync_weapon_visuals()
	if detonate and projectiles and projectiles.has_method("_detonate"):
		projectiles._detonate(at, 6.0, 150.0, self, team)


func tag_drone_target() -> void:
	if not is_instance_valid(drone):
		return
	var cam: Camera3D = drone.camera
	var start := cam.global_position
	var query := PhysicsRayQueryParameters3D.create(start, start - cam.global_transform.basis.z * 250.0, 1 | 2 | 4 | 8)
	query.collide_with_areas = true
	query.exclude = [get_rid()]
	var hit := get_world_3d().direct_space_state.intersect_ray(query)
	if hit.is_empty():
		return
	var target: Node = hit["collider"]
	if target.has_meta("owner_actor"):
		target = target.get_meta("owner_actor")
	if is_instance_valid(target) and target.is_in_group("npc") and String(target.get("team")) == "enemy" and bool(target.get("alive")):
		tagged_enemies[target] = _elapsed + 15.0


func _throw_grenade() -> void:
	if grenades <= 0 or active_vehicle != null:
		return
	grenades -= 1
	var origin := camera.global_position + (-camera.global_transform.basis.z) * 0.7
	var dir := (-camera.global_transform.basis.z + Vector3(0.0, 0.18, 0.0)).normalized()
	if projectiles and projectiles.has_method("spawn_grenade"):
		projectiles.spawn_grenade(origin, dir, self, team)


func _try_melee() -> void:
	if melee_timer > 0.0 or active_vehicle != null:
		return
	melee_timer = 0.6
	var fwd := -transform.basis.z
	var origin := head.global_position
	var hit_any := false
	for n in get_tree().get_nodes_in_group("npc"):
		if not (n is Node3D) or not is_instance_valid(n):
			continue
		var d := (n as Node3D).global_position.distance_to(global_position)
		if d > WeaponsData.MELEE_RANGE:
			continue
		var to_n := ((n as Node3D).global_position - global_position).normalized()
		if to_n.dot(fwd) < 0.55:
			continue
		var result := WeaponsData.apply_melee(self, n, origin + fwd * d)
		if bool(result["hit"]):
			on_hit_confirmed(bool(result["killed"]))
			hit_any = true
			break
	if audio and audio.has_method("melee"):
		audio.melee(hit_any)


func on_hit_confirmed(killed: bool) -> void:
	hit_confirmed.emit(killed)


func enter_vehicle(v: Node) -> void:
	if not is_instance_valid(v) or not v.alive or is_instance_valid(v.driver) or (v.team != "" and v.team != team):
		return
	active_vehicle = v
	reloading = false
	aiming = false
	if col_shape:
		col_shape.disabled = true
	if rig:
		rig.visible = false
	_set_rig_hitboxes_enabled(false)
	if viewmodel:
		viewmodel.visible = false
	if v.has_method("on_driver_entered"):
		v.on_driver_entered(self)


func exit_vehicle() -> void:
	if active_vehicle == null:
		return
	var v := active_vehicle
	var exit_distance := 2.6
	if v.has_method("_bounds_for_kind"):
		var bounds: Vector3 = v._bounds_for_kind()
		exit_distance = maxf(exit_distance, bounds.x * 0.5 + 1.5)
	var exit_pos: Vector3 = (v as Node3D).global_position + (v as Node3D).global_transform.basis.x.normalized() * exit_distance + Vector3(0, 0.6, 0)
	var exit_yaw := (v as Node3D).rotation.y
	if v.has_method("on_driver_exited"):
		v.on_driver_exited()
	active_vehicle = null
	global_position = exit_pos
	_set_rig_hitboxes_enabled(true)
	_yaw = exit_yaw
	_prev_yaw = _yaw
	rotation.y = _yaw
	_pitch = 0.0
	velocity = Vector3.ZERO
	camera.current = true
	# Let the physics server receive the teleported transform before restoring the collider.
	await get_tree().physics_frame
	if col_shape and active_vehicle == null:
		col_shape.disabled = false


func take_damage(amount: float, point: Vector3 = Vector3.ZERO, _zone: String = "torso", source = null) -> bool:
	if cinematic_active:
		return false
	if amount <= 0.0:
		return false
	damaged_from.emit((global_position if point == Vector3.ZERO else point) if source == null else source)
	_damage_cooldown = float(WeaponsData.MP_RULESETS.get(ruleset, WeaponsData.MP_RULESETS["core"])["regen_delay"])
	if armor > 0.0:
		var absorbed := minf(armor, amount * 0.75)
		armor -= absorbed
		amount -= absorbed
	health -= amount
	if health <= 0.0:
		health = 0.0
		die()
		return true
	return false


func _leave_body() -> void:
	# The player respawns immediately; create a separate static rig at the death site.
	var body := CharacterRig.new()
	body.name = "PlayerBody"
	var container := get_tree().current_scene if get_tree().current_scene else get_parent()
	container.add_child(body)
	body.global_position = global_position + Vector3(0, 0.08, 0)
	body.global_rotation = Vector3(-PI * 0.48, rotation.y, 0)
	body.add_to_group("player_bodies")
	var opts := custom_cfg.duplicate(true)
	opts["military"] = bf_mode
	opts["drawn"] = armed
	opts["weaponIndex"] = int(current_weapon_spec()["rig_slot"])
	opts["grenades"] = grenades
	opts["carriedSlots"] = []
	for spec in current_weapons_list():
		var slot := int(spec["rig_slot"])
		if not opts["carriedSlots"].has(slot):
			opts["carriedSlots"].append(slot)
	body.build(opts)
	for area in body.find_children("*", "Area3D", true, false):
		(area as Area3D).collision_layer = 0


func die() -> void:
	if is_instance_valid(drone):
		end_drone(false)
	if active_vehicle != null:
		exit_vehicle()
	_leave_body()
	var campaign = get_tree().get_first_node_in_group("campaign")
	if campaign and campaign.get("active") and campaign.has_method("on_player_died"):
		campaign.on_player_died()
		return
	var modes = get_tree().get_first_node_in_group("modes")
	if modes and modes.has_method("on_player_died"):
		modes.on_player_died()
		return
	health = max_health
	armor = 50.0
