extends Node
const WeaponsData = preload("res://scripts/weapons_data.gd")
const NPCActor = preload("res://scripts/npc_actor.gd")
## Campaign — Act I: HEARTLAND (rescripted, asset-wired)
##
## Scene 1: THE STATIC BEFORE THE STORM — staged on ColesHouseInterior/marine_home_diorama.glb
## Scene 2: NEIGHBORHOOD BLACKOUT — staged on Coles Street assets (street base + 5 houses)
## Scene 3: HIGHWAY 78 RUN — passenger defense / crash transition
## Scene 4: HOLDING LAKE CITY — defensive sandbox
## Scene 5: CAVALRY OVER THE HEARTLAND — relief cinematic / act complete

signal objective_changed(title: String, detail: String)
signal subtitle(speaker: String, line: String)
signal banner(title: String, sub: String)

const ACT_LABEL := "ACT I — HEARTLAND"
const SAVE_PATH := "user://heartland_campaign.json"

# --- Scene 1 / 2 asset paths (res://) ---
const ASSET_MARINE_HOME := "res://assets/ColesHouseInterior/marine_home_diorama.glb"
const ASSET_STREET_BASE := "res://assets/Coles Street/Meshy_AI_independence_street_base_diorama_20261201_texture.glb"
const ASSET_HOUSE_RANCH := "res://assets/Coles Street/Meshy_AI_independence_ranch_house_20261201_texture.glb" # House #5 Mid-Century Ranch (Cole's house)
const ASSET_HOUSE_COTTAGE := "res://assets/Coles Street/Meshy_AI_independence_house_lowpoly_20261201_texture.glb" # House #1 White Siding Cottage with Porch
const ASSET_HOUSE_BUNGALOW := "res://assets/Coles Street/Meshy_AI_independence_brick_bungalow_20261201_texture.glb" # House #2 Red-Brick Craftsman Bungalow
const ASSET_HOUSE_COLONIAL := "res://assets/Coles Street/Meshy_AI_independence_two_story_colonial_20261201_texture.glb" # House #3 Two-Story Colonial
const ASSET_HOUSE_QUEEN_ANNE := "res://assets/Coles Street/Meshy_AI_independence_queen_anne_20261201_texture.glb" # House #4 Victorian Queen Anne with Turret

# Scene 2 asset manifest (user-facing list / wiring)
const SCENE2_ASSETS := [
	{"id": "house_1", "name": "House #1 — White Siding Cottage with Porch", "path": ASSET_HOUSE_COTTAGE, "role": "Neighbor cover house / porch sightline"},
	{"id": "house_2", "name": "House #2 — Red-Brick Craftsman Bungalow", "path": ASSET_HOUSE_BUNGALOW, "role": "Shotgun neighbor position / concrete retaining-wall flank lane"},
	{"id": "house_3", "name": "House #3 — Two-Story Colonial", "path": ASSET_HOUSE_COLONIAL, "role": "Upstairs allied rifle overwatch window"},
	{"id": "house_4", "name": "House #4 — Victorian Queen Anne with Turret", "path": ASSET_HOUSE_QUEEN_ANNE, "role": "Corner silhouette / end-of-block read"},
	{"id": "house_5", "name": "House #5 — Mid-Century Ranch", "path": ASSET_HOUSE_RANCH, "role": "Cole's house exterior / porch threshold / return-to-safe door"},
	{"id": "street", "name": "Street Diorama — 5-Lot Roadway & Terrain Base", "path": ASSET_STREET_BASE, "role": "Playable street shell, curb/driveway cover, cruiser skid, intersection approach"},
]

var world: Node3D
var world_manager: Node = null
var player: CharacterBody3D
var npc_manager: Node = null
var vehicle_manager: Node = null
var projectiles: Node = null
var audio: Node = null
var day_weather: Node = null
var cinematic: Node = null

var active := false
var complete := false
var scene_index := 0
var scene_data: Dictionary = {}
var objective := ""
var checkpoints: Array = []

var _scenes: Array = []
var _subtitle_timer := 0.0
var _mission_props: Array = []
var _scene_nodes: Array = [] # GLB instances / spawned set dressing
var _street_set: Dictionary = {}
var _home_interior: Node3D = null
var _advance_timer := -1.0
var _next_scene_idx := -1


func _ready() -> void:
	add_to_group("campaign")
	_scenes = [
		{"id": "home", "title": "THE STATIC BEFORE THE STORM", "enter": _enter_home, "update": _update_home},
		{"id": "street", "title": "NEIGHBORHOOD BLACKOUT", "enter": _enter_street, "update": _update_street},
		{"id": "highway", "title": "HIGHWAY 78 RUN", "enter": _enter_highway, "update": _update_highway},
		{"id": "lakecity", "title": "HOLDING LAKE CITY", "enter": _enter_lakecity, "update": _update_lakecity},
		{"id": "cavalry", "title": "CAVALRY OVER THE HEARTLAND", "enter": _enter_cavalry, "update": _update_cavalry},
	]


func get_scene2_asset_manifest() -> Array:
	return SCENE2_ASSETS.duplicate(true)


func start_act1() -> void:
	active = true
	complete = false
	scene_index = 0
	scene_data = {}
	checkpoints.clear()
	_clear_mission_actors()
	if player:
		player.set_bf_mode(false, false)
		player.health = 100.0
		player.armor = 50.0
	go_to_scene(0)


func stop_act() -> void:
	active = false
	if cinematic and cinematic.has_method("stop"):
		cinematic.stop()
	_clear_mission_actors()


func go_to_scene(index: int) -> void:
	if index < 0 or index >= _scenes.size():
		return
	_advance_timer = -1.0
	scene_index = index
	var scene: Dictionary = _scenes[index]
	scene["enter"].call(scene_data)
	push_checkpoint(scene["id"], scene["title"])
	banner.emit(ACT_LABEL, scene["title"])


func push_checkpoint(id: String, label: String) -> void:
	var cp := {
		"id": id,
		"label": label,
		"position": player.global_position if player else Vector3.ZERO,
	}
	var updated := false
	for i in range(checkpoints.size()):
		if checkpoints[i]["id"] == id:
			checkpoints[i] = cp
			updated = true
			break
	if not updated:
		checkpoints.append(cp)
	save_progress()


func save_progress() -> void:
	var cp := latest_checkpoint()
	if cp.is_empty():
		return
	var p: Vector3 = cp.get("position", Vector3.ZERO)
	var payload := {
		"act": "act1",
		"scene_index": scene_index,
		"id": String(cp.get("id", "")),
		"label": String(cp.get("label", "")),
		"pos": [p.x, p.y, p.z],
	}
	var f := FileAccess.open(SAVE_PATH, FileAccess.WRITE)
	if f:
		f.store_string(JSON.stringify(payload))
		f.close()


func load_saved_info() -> Dictionary:
	if not FileAccess.file_exists(SAVE_PATH):
		return {}
	var f := FileAccess.open(SAVE_PATH, FileAccess.READ)
	if f == null:
		return {}
	var parsed = JSON.parse_string(f.get_as_text())
	f.close()
	if typeof(parsed) != TYPE_DICTIONARY:
		return {}
	var data: Dictionary = parsed
	if String(data.get("act", "act1")) != "act1":
		return {}
	var index: Variant = data.get("scene_index")
	if (typeof(index) != TYPE_INT and typeof(index) != TYPE_FLOAT) or float(index) != floorf(float(index)) or int(index) < 0 or int(index) >= _scenes.size():
		return {}
	return data


func has_saved_progress() -> bool:
	return not load_saved_info().is_empty()


func continue_act1() -> bool:
	var saved := load_saved_info()
	if saved.is_empty():
		return false
	active = true
	complete = false
	var idx := clampi(int(saved.get("scene_index", 0)), 0, _scenes.size() - 1)
	scene_data = {"resumed": true}
	checkpoints.clear()
	_clear_mission_actors()
	if player:
		player.set_bf_mode(false, false)
		player.health = 100.0
		player.armor = 50.0
		var pos_arr: Array = saved.get("pos", [])
		if pos_arr.size() == 3:
			player.global_position = Vector3(float(pos_arr[0]), float(pos_arr[1]), float(pos_arr[2]))
	go_to_scene(idx)
	return true


func clear_save() -> void:
	if FileAccess.file_exists(SAVE_PATH):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(SAVE_PATH))


func latest_checkpoint() -> Dictionary:
	return checkpoints[checkpoints.size() - 1] if checkpoints.size() > 0 else {}


func on_player_died() -> void:
	var cp := latest_checkpoint()
	if cp.is_empty():
		return
	_clear_mission_actors()
	scene_data["resumed"] = true
	if player:
		player.global_position = cp["position"]
		player.health = 100.0
		player.armor = 50.0
	go_to_scene(scene_index)
	banner.emit("CHECKPOINT", cp["label"])


func _process(delta: float) -> void:
	if not active:
		return
	if _subtitle_timer > 0.0:
		_subtitle_timer -= delta
	if _advance_timer > 0.0:
		_advance_timer -= delta
		if _advance_timer <= 0.0:
			go_to_scene(_next_scene_idx)
			return
	if scene_index < _scenes.size():
		_scenes[scene_index]["update"].call(delta, scene_data)


func say(speaker: String, line: String, seconds: float = 4.5) -> void:
	subtitle.emit(speaker, line)
	_subtitle_timer = seconds


func set_objective(text: String) -> void:
	objective = text
	objective_changed.emit("OBJECTIVE", text)


# ----------------------------------------------------------------- helpers ----
func _ground_y(x: float, z: float) -> float:
	if world and world.has_method("get_terrain_height"):
		return float(world.get_terrain_height(x, z))
	return 0.0


func _place_player(x: float, z: float, yaw: float = 0.0) -> void:
	if player == null:
		return
	var y := _ground_y(x, z) + 0.15
	player.global_position = Vector3(x, y, z)
	player.velocity = Vector3.ZERO
	player.rotation.y = yaw
	player.set("_yaw", yaw)
	player.set("_pitch", 0.0)


func _clear_scene_nodes() -> void:
	for n in _scene_nodes:
		if is_instance_valid(n):
			(n as Node).queue_free()
	_scene_nodes.clear()
	_street_set.clear()
	_home_interior = null


func _clear_transient_actors() -> void:
	if npc_manager:
		npc_manager.clear_all()
	for p in _mission_props:
		if is_instance_valid(p):
			(p as Node).queue_free()
	_mission_props.clear()
	_clear_gunship()


func _clear_mission_actors() -> void:
	_clear_transient_actors()
	_clear_scene_nodes()


func _load_glb(path: String) -> Node3D:
	# Prefer imported resource; fall back to runtime GLTF parse for raw .glb files.
	if ResourceLoader.exists(path):
		var res := load(path)
		if res is PackedScene:
			var inst := (res as PackedScene).instantiate()
			if inst is Node3D:
				return inst as Node3D
			var wrap := Node3D.new()
			wrap.add_child(inst)
			return wrap
	var abs_path := ProjectSettings.globalize_path(path)
	if not FileAccess.file_exists(abs_path):
		push_warning("[Campaign] Missing asset: %s" % path)
		return _missing_asset_marker(path)
	var gltf := GLTFDocument.new()
	var state := GLTFState.new()
	var err := gltf.append_from_file(abs_path, state)
	if err != OK:
		push_warning("[Campaign] Failed to load GLB: %s (%s)" % [path, err])
		return _missing_asset_marker(path)
	var root := gltf.generate_scene(state)
	if root is Node3D:
		return root as Node3D
	var wrapper := Node3D.new()
	if root != null:
		wrapper.add_child(root)
	return wrapper


func _missing_asset_marker(path: String) -> Node3D:
	var n := Node3D.new()
	n.name = "MissingAsset"
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(2.0, 2.0, 2.0)
	mi.mesh = bm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(1.0, 0.2, 0.8)
	mi.material_override = mat
	n.add_child(mi)
	push_warning("[Campaign] Placeholder spawned for missing asset: %s" % path)
	return n


func _spawn_asset(path: String, pos: Vector3, yaw: float = 0.0, scale: float = 1.0) -> Node3D:
	var node := _load_glb(path)
	node.position = pos
	node.rotation.y = yaw
	node.scale = Vector3.ONE * scale
	add_child(node)
	_scene_nodes.append(node)
	return node


func _landmark(lm_name: String) -> Vector3:
	if world and world.landmarks.has(lm_name):
		var a: Dictionary = world.landmarks[lm_name]
		return Vector3(float(a["x"]), 0.0, float(a["z"]))
	return Vector3.ZERO


func _schedule_advance(next_idx: int, delay: float) -> void:
	_next_scene_idx = next_idx
	_advance_timer = delay


# ---------------------------------------------------------- Scene 1: HOME ----
func _scene_anchor() -> Vector3:
	# Stable Independence/city-edge anchor near Union Station for campaign staging.
	var station := _landmark("Union Station")
	if station == Vector3.ZERO:
		station = Vector3(0, 0, 0)
	return Vector3(station.x + 40.0, 0.0, station.z - 70.0)


func _ensure_street_set(anchor: Vector3) -> Dictionary:
	# Idempotent: reuse existing street nodes if already spawned for this anchor.
	if not _street_set.is_empty() and is_instance_valid(_street_set.get("street")):
		return _street_set
	var gy := _ground_y(anchor.x, anchor.z)
	var base_y := gy
	var street := _spawn_asset(ASSET_STREET_BASE, Vector3(anchor.x, base_y, anchor.z), 0.0, 1.0)
	# Place 5 houses around the street diorama. Offsets are staging defaults; tune in-editor to asset pivots.
	var houses := {
		"ranch": _spawn_asset(ASSET_HOUSE_RANCH, Vector3(anchor.x - 10.0, base_y, anchor.z - 8.0), PI, 1.0),          # House #5 Cole's house
		"cottage": _spawn_asset(ASSET_HOUSE_COTTAGE, Vector3(anchor.x + 12.0, base_y, anchor.z - 8.0), PI, 1.0),      # House #1
		"bungalow": _spawn_asset(ASSET_HOUSE_BUNGALOW, Vector3(anchor.x - 10.0, base_y, anchor.z + 12.0), 0.0, 1.0),   # House #2
		"colonial": _spawn_asset(ASSET_HOUSE_COLONIAL, Vector3(anchor.x + 12.0, base_y, anchor.z + 12.0), 0.0, 1.0),   # House #3
		"queen_anne": _spawn_asset(ASSET_HOUSE_QUEEN_ANNE, Vector3(anchor.x + 28.0, base_y, anchor.z + 2.0), -PI * 0.5, 1.0), # House #4
	}
	_street_set = {"street": street, "houses": houses, "anchor": anchor}
	return _street_set


func _ensure_home_interior(anchor: Vector3) -> Node3D:
	if is_instance_valid(_home_interior):
		return _home_interior
	var gy := _ground_y(anchor.x, anchor.z)
	# Interior diorama staged at a dedicated offset (avoid overlap with ranch exterior on the street set).
	var ip := Vector3(anchor.x - 40.0, gy, anchor.z - 30.0)
	_home_interior = _spawn_asset(ASSET_MARINE_HOME, ip, PI, 1.0)
	return _home_interior


func _enter_home(data: Dictionary) -> void:
	_clear_mission_actors()
	data.clear()
	var anchor := _scene_anchor()
	data["anchor"] = anchor
	# Interior staging offset (marine_home_diorama.glb) - separate from street lot to avoid overlap.
	data["home_x"] = anchor.x - 40.0
	data["home_z"] = anchor.z - 30.0
	if world and world.has_method("set_area_focus"):
		world.set_area_focus({"x": anchor.x, "z": anchor.z, "radius": 320.0})
	if world and world.has_method("build_neighbourhood"):
		world.build_neighbourhood(anchor.x, anchor.z, 62.0)

	# Stage assets: interior for Scene 1A/2B, street+houses for Scene 1C/2C.
	_ensure_home_interior(anchor)
	_ensure_street_set(anchor)

	if day_weather and day_weather.has_method("apply_world_settings"):
		day_weather.apply_world_settings({"startTimeMinutes": 18 * 60 + 40, "weatherMode": "CLEAR"})

	_place_player(float(data["home_x"]), float(data["home_z"]) + 2.0, PI)
	set_objective("CHECK OUTSIDE")
	say("COLE BEANS", "Ten days of leave. Ten days of quiet.")
	data["timer"] = 0.0
	data["stage"] = "cinematic"
	data["blackout_done"] = false

	if bool(data.get("resumed", false)) or cinematic == null or DisplayServer.get_name() == "headless":
		data["stage"] = "outside"
		data["blackout_done"] = true
		if day_weather and day_weather.has_method("apply_world_settings"):
			day_weather.apply_world_settings({"startTimeMinutes": 21 * 60 + 30})
		set_objective("STEP OUTSIDE AND CHECK THE STREET")
		return

	var hx := float(data["home_x"])
	var hz := float(data["home_z"])
	var gy := _ground_y(hx, hz)
	var shots := [
		{
			# 1A: TV pullback / living room
			"from": Vector3(hx + 2.4, gy + 1.7, hz + 3.2),
			"to": Vector3(hx + 1.8, gy + 1.7, hz + 2.4),
			"from_look": Vector3(hx + 0.5, gy + 1.3, hz - 0.8),
			"to_look": Vector3(hx + 0.2, gy + 1.4, hz - 1.6),
			"duration": 4.0,
			"step": 0,
		},
		{
			# 1A: blackout / window approach
			"from": Vector3(hx - 0.8, gy + 1.7, hz + 1.8),
			"to": Vector3(hx - 1.2, gy + 1.7, hz + 0.8),
			"from_look": Vector3(hx - 2.0, gy + 1.5, hz - 3.0),
			"to_look": Vector3(hx - 2.0, gy + 1.5, hz - 4.0),
			"duration": 3.8,
			"step": 1,
		},
		{
			# 1C: exterior low street wide
			"from": Vector3(anchor.x - 2.0, gy + 0.8, anchor.z + 18.0),
			"to": Vector3(anchor.x + 2.0, gy + 1.2, anchor.z + 14.0),
			"from_look": Vector3(anchor.x + 10.0, gy + 2.0, anchor.z - 6.0),
			"to_look": Vector3(anchor.x + 18.0, gy + 3.5, anchor.z - 18.0),
			"duration": 4.2,
			"step": 2,
		},
	]
	data["shots"] = shots
	_play_shot_chain(shots, 0)


func _on_cinematic_step(step: int) -> void:
	if step == 1:
		banner.emit("POWER GRID DOWN", "EVERY LIGHT IN THE BLOCK JUST WENT OUT")
		say("", "The television dies. The refrigerator clunks dark. Every streetlight clicks out.", 4.0)
		if day_weather and day_weather.has_method("apply_world_settings"):
			day_weather.apply_world_settings({"startTimeMinutes": 21 * 60 + 30})
		scene_data["blackout_done"] = true
	elif step == 2:
		say("COLE BEANS", "That came from Lake City...", 3.2)
		set_objective("STEP OUTSIDE AND CHECK THE STREET")
		scene_data["stage"] = "outside"
		if cinematic and cinematic.has_method("stop"):
			cinematic.stop()


func _shot_done(shots: Array, idx: int, step_idx: int) -> void:
	_on_cinematic_step(step_idx)
	if idx + 1 < shots.size():
		_play_shot_chain(shots, idx + 1)


func _play_shot_chain(shots: Array, idx: int) -> void:
	if idx >= shots.size() or not active:
		return
	var s: Dictionary = shots[idx].duplicate()
	var step_idx := int(s.get("step", idx))
	s["on_done"] = _shot_done.bind(shots, idx, step_idx)
	if cinematic and cinematic.has_method("play_shot"):
		cinematic.play_shot(s)
	else:
		_on_cinematic_step(step_idx)


func _update_home(delta: float, data: Dictionary) -> void:
	data["timer"] = float(data.get("timer", 0.0)) + delta
	if String(data.get("stage", "")) != "outside":
		return
	if player == null:
		return
	var anchor: Vector3 = data.get("anchor", _scene_anchor())
	# Player stepping onto porch/street triggers Scene 2.
	var porch := Vector2(anchor.x - 10.0, anchor.z - 4.0)
	var pp := Vector2(player.global_position.x, player.global_position.z)
	if pp.distance_to(porch) < 4.5 or data["timer"] > 18.0:
		_schedule_advance(1, 0.6)


# ----------------------------------------------- Scene 2: NEIGHBORHOOD BLACKOUT ----
# Asset list (Scene 2):
# 1. House #1 — White Siding Cottage with Porch        -> ASSET_HOUSE_COTTAGE
# 2. House #2 — Red-Brick Craftsman Bungalow           -> ASSET_HOUSE_BUNGALOW
# 3. House #3 — Two-Story Colonial                     -> ASSET_HOUSE_COLONIAL
# 4. House #4 — Victorian Queen Anne with Turret       -> ASSET_HOUSE_QUEEN_ANNE
# 5. House #5 — Mid-Century Ranch                      -> ASSET_HOUSE_RANCH (Cole's house)
# 6. Street Diorama — 5-Lot Roadway & Terrain Base     -> ASSET_STREET_BASE
# Scene 1 dependency: ASSET_MARINE_HOME (marine_home_diorama.glb) for interior arm-up beat.

func _enter_street(data: Dictionary) -> void:
	_clear_transient_actors()
	var anchor: Vector3 = data.get("anchor", _scene_anchor())
	data.clear()
	data["anchor"] = anchor
	data["stage"] = "arm_up"
	data["timer"] = 0.0
	data["skirmish_spawned"] = false
	data["skirmish_clear"] = false

	if world and world.has_method("set_area_focus"):
		world.set_area_focus({"x": anchor.x, "z": anchor.z, "radius": 360.0})
	# Keep continuity from Scene 1: reuse existing street/home assets if present.
	_ensure_home_interior(anchor)
	var street_set := _ensure_street_set(anchor)
	data["street_set"] = street_set

	if day_weather and day_weather.has_method("apply_world_settings"):
		day_weather.apply_world_settings({"startTimeMinutes": 21 * 60 + 45, "weatherMode": "CLEAR"})

	# Player starts at Cole's ranch-house porch threshold (House #5).
	_place_player(anchor.x - 10.0, anchor.z - 4.2, 0.0)
	if player:
		player.health = maxf(player.health, 100.0)
		if player.has_method("_set_armed"):
			player._set_armed(true, true)
		elif "armed" in player:
			player.armed = true

	set_objective("CHECK THE SAFE. ARM UP.")
	say("COLE BEANS", "M1911. Two mags. Enough to get to the street.", 3.8)
	banner.emit("NEIGHBORHOOD BLACKOUT", "INDEPENDENCE, MO — 18:42 CST")


func _spawn_street_skirmish(anchor: Vector3, data: Dictionary) -> void:
	if bool(data.get("skirmish_spawned", false)):
		return
	data["skirmish_spawned"] = true
	var ix := anchor.x + 10.0
	var iz := anchor.z + 28.0  # intersection/T-junction end of street base
	data["intersection"] = Vector3(ix, 0.0, iz)

	if npc_manager:
		npc_manager.clear_hostiles()
		# 4-man DPRK RGB blocking team at intersection / between yards.
		var spawns := [
			Vector3(ix - 2.0, 0, iz - 2.0),
			Vector3(ix + 2.0, 0, iz + 1.0),
			Vector3(ix - 5.0, 0, iz - 6.0),
			Vector3(ix + 5.0, 0, iz - 5.0),
		]
		for i in range(spawns.size()):
			var p: Vector3 = spawns[i]
			npc_manager.spawn_actor({
				"type": "thug", "team": "enemy", "military": true,
				"x": p.x, "y": _ground_y(p.x, p.z) + 0.1, "z": p.z,
				"callsign": "RGB-%d" % (i + 1),
			})

		# Allied AI: Officer Miller behind cruiser, two armed neighbors.
		npc_manager.spawn_actor({
			"type": "ally", "team": "player", "military": false,
			"x": anchor.x + 2.0, "y": _ground_y(anchor.x + 2.0, anchor.z + 8.0) + 0.1, "z": anchor.z + 8.0,
			"callsign": "OFFICER MILLER",
		})
		# House #3 Two-Story Colonial upstairs overwatch (simulated at ground+offset position).
		npc_manager.spawn_actor({
			"type": "ally", "team": "player", "military": false,
			"x": anchor.x + 12.0, "y": _ground_y(anchor.x + 12.0, anchor.z + 10.0) + 0.1, "z": anchor.z + 10.0,
			"callsign": "NEIGHBOR RIFLE",
		})
		# House #2 Brick Bungalow retaining wall.
		npc_manager.spawn_actor({
			"type": "ally", "team": "player", "military": false,
			"x": anchor.x - 8.0, "y": _ground_y(anchor.x - 8.0, anchor.z + 10.0) + 0.1, "z": anchor.z + 10.0,
			"callsign": "NEIGHBOR SHOTGUN",
		})

	set_objective("CLEAR THE RGB BLOCKING TEAM")
	say("OFFICER MILLER", "Armed hostiles out of a white cargo van! They're blocking the feeder roads!", 4.5)


func _update_street(delta: float, data: Dictionary) -> void:
	data["timer"] = float(data.get("timer", 0.0)) + delta
	var anchor: Vector3 = data.get("anchor", _scene_anchor())
	var stage := String(data.get("stage", "arm_up"))

	if stage == "arm_up":
		# Arm-up beat inside marine_home_diorama; once player returns to porch/street, start skirmish.
		if player:
			var pp := Vector2(player.global_position.x, player.global_position.z)
			var porch := Vector2(anchor.x - 10.0, anchor.z - 3.5)
			if pp.distance_to(porch) < 3.0 or float(data["timer"]) > 8.0:
				data["stage"] = "skirmish"
				set_objective("MOVE TO THE INTERSECTION")
				say("", "Tires shriek. Red-blue strobes splash across the ranch house walls.", 3.0)
		return

	if stage == "skirmish":
		if not bool(data.get("skirmish_spawned", false)):
			_spawn_street_skirmish(anchor, data)
		var alive: int = npc_manager.count_hostiles() if npc_manager else 0
		if alive <= 0:
			data["stage"] = "clear"
			data["clear_timer"] = 0.0
			set_objective("GET IN THE CRUISER")
			banner.emit("INTERSECTION CLEAR", "LOOT THE TYPE 88 AND MOVE OUT")
			say("OFFICER MILLER", "They're sealing off every road to Lake City! Get in!", 4.5)
		return

	if stage == "clear":
		data["clear_timer"] = float(data.get("clear_timer", 0.0)) + delta
		if float(data["clear_timer"]) > 4.0:
			_schedule_advance(2, 0.8)


# --------------------------------------------------- Scene 3: HIGHWAY 78 RUN ----
func _enter_highway(data: Dictionary) -> void:
	_clear_mission_actors()
	data.clear()
	var start := _scene_anchor()
	# Highway staging east of the neighborhood toward Lake City.
	var hx := start.x + 220.0
	var hz := start.z - 40.0
	data["hx"] = hx
	data["hz"] = hz
	data["stage"] = "run"
	data["timer"] = 0.0
	data["kills"] = 0
	data["spawned"] = 0

	if world and world.has_method("set_area_focus"):
		world.set_area_focus({"x": hx, "z": hz, "radius": 520.0})
	if day_weather and day_weather.has_method("apply_world_settings"):
		day_weather.apply_world_settings({"startTimeMinutes": 22 * 60 + 5})

	_place_player(hx, hz, -PI * 0.5)
	if player and player.has_method("_set_armed"):
		player._set_armed(true, true)
	set_objective("SURVIVE THE HIGHWAY 78 AMBUSH")
	say("OFFICER MILLER", "Technical on our two o'clock! Keep 'em off my tires!", 4.0)
	banner.emit("HIGHWAY 78", "EASTBOUND TO LAKE CITY")


func _update_highway(delta: float, data: Dictionary) -> void:
	data["timer"] = float(data.get("timer", 0.0)) + delta
	var hx := float(data.get("hx", 0.0))
	var hz := float(data.get("hz", 0.0))
	var t := float(data["timer"])
	# Spawn two escort/pickup waves as a playable proxy for the passenger-defense beat.
	if t > 1.0 and int(data.get("spawned", 0)) == 0:
		data["spawned"] = 2
		if npc_manager:
			npc_manager.spawn_hostiles(2, hx + 70.0, hz - 10.0, true)
	elif t > 8.0 and int(data.get("spawned", 0)) == 2:
		data["spawned"] = 4
		if npc_manager:
			npc_manager.spawn_hostiles(2, hx + 90.0, hz + 12.0, true)
	var alive: int = npc_manager.count_hostiles() if npc_manager else 0
	if int(data.get("spawned", 0)) >= 4 and alive == 0:
		set_objective("HOLD ON — RPG IMPACT")
		say("OFFICER MILLER", "RPG—HOLD ON!", 2.0)
		_schedule_advance(3, 2.2)
	elif t > 24.0:
		_schedule_advance(3, 1.5)


# ------------------------------------------------- Scene 4: HOLDING LAKE CITY ----
var _gunship: Dictionary = {}

func _enter_lakecity(data: Dictionary) -> void:
	_clear_mission_actors()
	data.clear()
	var lc := _landmark("Lake City Army Ammunition Plant")
	if lc == Vector3.ZERO:
		var a := _scene_anchor()
		lc = Vector3(a.x + 520.0, 0.0, a.z - 120.0)
	data["lc"] = lc
	data["stage"] = "phase1"
	data["timer"] = 0.0
	data["phase1_spawned"] = false
	data["phase2_spawned"] = false
	data["phase3_spawned"] = false

	if world and world.has_method("set_area_focus"):
		world.set_area_focus({"x": lc.x, "z": lc.z, "radius": 560.0})
	if day_weather and day_weather.has_method("apply_world_settings"):
		day_weather.apply_world_settings({"startTimeMinutes": 22 * 60 + 20})

	_place_player(lc.x - 18.0, lc.z + 24.0, PI * 0.8)
	if player:
		player.health = 100.0
		player.armor = maxf(player.armor, 50.0)
		if player.has_method("_set_armed"):
			player._set_armed(true, true)

	if npc_manager:
		npc_manager.clear_all()
		npc_manager.spawn_allies_near(lc.x - 10.0, lc.z + 18.0, 4, true)

	set_objective("PHASE 1: KILL THE EW JAMMER TEAM")
	say("SERGEANT DANIELS", "Easy, Marine. You're on the line. Kill that jammer in the rail yard!", 4.8)
	banner.emit("LAKE CITY AAP", "HOLD THE PERIMETER")


func _spawn_lakecity_wave(center: Vector3, count: int, radius: float) -> void:
	if npc_manager == null:
		return
	for i in range(count):
		var a := (float(i) / maxf(1.0, float(count))) * TAU
		var x := center.x + cos(a) * radius
		var z := center.z + sin(a) * radius
		npc_manager.spawn_actor({
			"type": "thug", "team": "enemy", "military": true,
			"x": x, "y": _ground_y(x, z) + 0.1, "z": z,
			"callsign": "RGB-LC-%d" % (i + 1),
		})


func _update_lakecity(delta: float, data: Dictionary) -> void:
	data["timer"] = float(data.get("timer", 0.0)) + delta
	var lc: Vector3 = data.get("lc", Vector3.ZERO)
	var stage := String(data.get("stage", "phase1"))
	var alive: int = npc_manager.count_hostiles() if npc_manager else 0

	if stage == "phase1":
		if not bool(data.get("phase1_spawned", false)):
			data["phase1_spawned"] = true
			_spawn_lakecity_wave(lc + Vector3(-30, 0, -20), 4, 12.0)
		if alive <= 0:
			data["stage"] = "phase2"
			set_objective("PHASE 2: STOP THE GATE ASSAULT")
			say("SERGEANT DANIELS", "Armor at the main gate! Grab an AT4 and hit the engine bay!", 4.5)
		return

	if stage == "phase2":
		if not bool(data.get("phase2_spawned", false)):
			data["phase2_spawned"] = true
			_spawn_lakecity_wave(lc + Vector3(24, 0, 28), 5, 14.0)
		if alive <= 0:
			data["stage"] = "phase3"
			set_objective("PHASE 3: SURVIVE THE LAST STAND")
			say("SERGEANT DANIELS", "Last wave! Fall back to the loading dock!", 4.0)
		return

	if stage == "phase3":
		if not bool(data.get("phase3_spawned", false)):
			data["phase3_spawned"] = true
			_spawn_lakecity_wave(lc + Vector3(0, 0, -30), 6, 18.0)
			_spawn_gunship(lc.x + 40.0, lc.z - 40.0)
		_update_gunship(delta)
		var gunship_alive := not _gunship.is_empty() and bool(_gunship.get("alive", false))
		if alive <= 0 and not gunship_alive:
			data["stage"] = "done"
			_schedule_advance(4, 1.5)
		elif alive <= 0 and gunship_alive:
			set_objective("PHASE 3: BRING DOWN THE GUNSHIP")


# ------------------------------------------- Scene 5: CAVALRY OVER HEARTLAND ----
func _enter_cavalry(data: Dictionary) -> void:
	_clear_transient_actors()
	_clear_gunship()
	var lc: Vector3 = data.get("lc", _landmark("Lake City Army Ammunition Plant"))
	if lc == Vector3.ZERO:
		var a := _scene_anchor()
		lc = Vector3(a.x + 520.0, 0.0, a.z - 120.0)
	data["lc"] = lc
	data["timer"] = 0.0
	data["beat"] = 0
	set_objective("LINK UP WITH THE USMC QRF")
	say("CAPT. HARPER", "Corporal Beans. Personnel flagged you as on leave in Independence.", 4.5)
	banner.emit("USMC QRF", "F/A-18s, VIPERS, AND OSPREYS OVERHEAD")
	if npc_manager:
		npc_manager.clear_hostiles()
		npc_manager.spawn_allies_near(lc.x - 8.0, lc.z + 20.0, 4, true)


func _update_cavalry(delta: float, data: Dictionary) -> void:
	data["timer"] = float(data.get("timer", 0.0)) + delta
	var t := float(data["timer"])
	var beat := int(data.get("beat", 0))
	if t > 3.5 and beat == 0:
		data["beat"] = 1
		say("COLE BEANS", "Leave's over, sir.", 2.8)
	elif t > 7.0 and beat == 1:
		data["beat"] = 2
		say("CAPT. HARPER", "Damn right it is. Grab a real kit and get on the bird.", 4.2)
	elif t > 11.0 and not complete:
		complete = true
		active = false
		banner.emit("ACT I COMPLETE", "TITLE CARD: SHATTERED GRID")
		set_objective("ACT I COMPLETE — SHATTERED GRID")


# ----------------------------------------------------------------- Gunship ----
func _spawn_gunship(x: float, z: float) -> void:
	_clear_gunship()
	var y := maxf(28.0, _ground_y(x, z) + 34.0)
	var root := Node3D.new()
	root.name = "CampaignGunship"
	var mat := StandardMaterial3D.new()
	mat.albedo_color = WeaponsData.hex(0x1d2026)
	var body := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(1.8, 1.2, 4.0)
	body.mesh = bm
	body.material_override = mat
	root.add_child(body)
	var rotor := MeshInstance3D.new()
	var rm := BoxMesh.new()
	rm.size = Vector3(8.0, 0.05, 0.25)
	rotor.mesh = rm
	rotor.material_override = mat
	rotor.position = Vector3(0, 1.2, 0)
	root.add_child(rotor)
	root.position = Vector3(x, y, z)
	add_child(root)
	_mission_props.append(root)
	_gunship = {"node": root, "rotor": rotor, "x": x, "y": y, "z": z, "radius": 26.0, "angle": 0.0, "hp": 3, "alive": true, "phase": 0.0}


func _update_gunship(dt: float) -> void:
	if _gunship.is_empty() or not bool(_gunship.get("alive", false)):
		return
	if not is_instance_valid(_gunship.get("node")):
		_gunship.clear()
		return
	_gunship["phase"] = float(_gunship.get("phase", 0.0)) + dt
	_gunship["angle"] = float(_gunship.get("angle", 0.0)) + dt * 0.32
	var a := float(_gunship["angle"])
	var ph := float(_gunship["phase"])
	var cx := float(_gunship["x"]) + cos(a) * float(_gunship["radius"])
	var cz := float(_gunship["z"]) + sin(a) * float(_gunship["radius"])
	var cy := float(_gunship["y"]) + sin(ph * 1.7) * 2.2
	var n: Node3D = _gunship["node"]
	n.position = Vector3(cx, cy, cz)
	n.rotation.y = atan2(sin(a), -cos(a))
	if is_instance_valid(_gunship.get("rotor")):
		(_gunship["rotor"] as Node3D).rotation.y = ph * 26.0


func _clear_gunship() -> void:
	if is_instance_valid(_gunship.get("node")):
		(_gunship["node"] as Node).queue_free()
	_gunship.clear()


func check_gunship_rocket_hit(pos: Vector3) -> bool:
	if _gunship.is_empty() or not bool(_gunship.get("alive", false)):
		return false
	var n = _gunship.get("node")
	if not is_instance_valid(n):
		_gunship.clear()
		return false
	if (n as Node3D).global_position.distance_to(pos) < 9.5:
		_gunship["hp"] = int(_gunship.get("hp", 1)) - 1
		if int(_gunship["hp"]) <= 0:
			_gunship["alive"] = false
			(n as Node).queue_free()
			banner.emit("GUNSHIP DOWN", "THE ASSAULT BREAKS")
		return true
	return false
