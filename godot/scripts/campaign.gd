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

# Meshy exports each model normalized to roughly a 1-unit cube, so every asset
# needs its own real-world scale. These values put the houses at 5–9 m tall and
# spread the street terrain across one city block instead of one metre.
const SCALE_STREET := 60.0
const SCALE_RANCH := 10.0
const SCALE_COTTAGE := 9.0
const SCALE_BUNGALOW := 10.0
const SCALE_COLONIAL := 9.0
const SCALE_QUEEN_ANNE := 9.0
const SCALE_INTERIOR := 8.0
# The street diorama's flat roadway sits at ~42% of its vertical extent above
# the lowest vertex; the rest is the terrain slab underneath it.
const STREET_GROUND_RATIO := 0.42
const STREET_CENTER_OFFSET := 7.0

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
var _home_props: Dictionary = {}
var _street_lights: Array = []
var _lockbox: Node3D = null
var _lockbox_beacon: MeshInstance3D = null
var _street_props: Dictionary = {}
var _scene1_started := false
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
		if player.has_method("set_campaign_sidearm"):
			player.set_campaign_sidearm(false)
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
		if player.has_method("set_campaign_sidearm"):
			player.set_campaign_sidearm(false)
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


func _place_player(x: float, z: float, yaw: float = 0.0, ground_y: float = NAN) -> void:
	if player == null:
		return
	var gy := _ground_y(x, z) if is_nan(ground_y) else ground_y
	var y := gy + 0.15
	player.global_position = Vector3(x, y, z)
	player.velocity = Vector3.ZERO
	player.rotation.y = yaw
	player.set("_yaw", yaw)
	player.set("_pitch", 0.0)


func _street_ground() -> float:
	return float(_street_set.get("ground_y", NAN))


func _clear_scene_nodes() -> void:
	for n in _scene_nodes:
		if is_instance_valid(n):
			(n as Node).queue_free()
	_scene_nodes.clear()
	_street_set.clear()
	_home_interior = null
	_home_props.clear()
	_street_lights.clear()
	_lockbox = null
	_lockbox_beacon = null
	_street_props.clear()
	_scene1_started = false


func _clear_transient_actors() -> void:
	if npc_manager:
		npc_manager.clear_all()
	for p in _mission_props:
		if is_instance_valid(p):
			(p as Node).queue_free()
	_mission_props.clear()
	_street_props.clear()
	_lockbox = null
	_lockbox_beacon = null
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


func _spawn_asset(path: String, pos: Vector3, yaw: float = 0.0, scale: float = 1.0, ground_ratio: float = 0.0) -> Node3D:
	# pos.y is the surface the asset should stand on. ground_ratio selects which
	# part of the model's vertical bounds is its support plane (0 = AABB bottom).
	var node := _load_glb(path)
	node.position = Vector3(pos.x, 0.0, pos.z)
	node.rotation.y = yaw
	node.scale = Vector3.ONE * scale
	add_child(node)
	var aabb := _node_global_aabb(node)
	var support_y := aabb.position.y + aabb.size.y * clampf(ground_ratio, 0.0, 1.0)
	node.position.y += pos.y - support_y
	_scene_nodes.append(node)
	return node


func _add_scene_floor(center: Vector3, ground_y: float, size: Vector3) -> void:
	var body := StaticBody3D.new()
	body.name = "CampaignStreetFloor"
	body.collision_layer = 1
	body.collision_mask = 0
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	cs.shape = shape
	body.add_child(cs)
	body.position = Vector3(center.x, ground_y - size.y * 0.5, center.z)
	add_child(body)
	_scene_nodes.append(body)


# ------------------------------------------------------- scene prop helpers ----
func _mat(color: Color, emission: Color = Color(0, 0, 0), energy: float = 0.0, unshaded: bool = false, transparent: bool = false) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = color
	if energy > 0.0:
		m.emission_enabled = true
		m.emission = emission
		m.set("emission_energy_multiplier", energy)
	if unshaded:
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	if transparent:
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	return m


func _box_node(parent: Node3D, size: Vector3, pos: Vector3, mat: Material, rot: Vector3 = Vector3.ZERO) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = mat
	mi.position = pos
	mi.rotation = rot
	parent.add_child(mi)
	return mi


func _cyl_node(parent: Node3D, radius: float, height: float, pos: Vector3, mat: Material, rot: Vector3 = Vector3.ZERO) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = radius
	cm.bottom_radius = radius
	cm.height = height
	mi.mesh = cm
	mi.material_override = mat
	mi.position = pos
	mi.rotation = rot
	parent.add_child(mi)
	return mi


func _omni(parent: Node3D, pos: Vector3, color: Color, energy: float, rng: float) -> OmniLight3D:
	var l := OmniLight3D.new()
	l.position = pos
	l.light_color = color
	l.light_energy = energy
	l.omni_range = rng
	parent.add_child(l)
	return l


func _transform_aabb(aabb: AABB, xf: Transform3D) -> AABB:
	var pts := [
		aabb.position,
		aabb.position + Vector3(aabb.size.x, 0, 0),
		aabb.position + Vector3(0, aabb.size.y, 0),
		aabb.position + Vector3(0, 0, aabb.size.z),
		aabb.position + Vector3(aabb.size.x, aabb.size.y, 0),
		aabb.position + Vector3(aabb.size.x, 0, aabb.size.z),
		aabb.position + Vector3(0, aabb.size.y, aabb.size.z),
		aabb.position + aabb.size,
	]
	var out := AABB(xf * pts[0], Vector3.ZERO)
	for i in range(1, pts.size()):
		out = out.expand(xf * pts[i])
	return out


func _node_global_aabb(node: Node) -> AABB:
	var out := AABB()
	var has := false
	for child in node.get_children():
		if child is MeshInstance3D:
			var mi := child as MeshInstance3D
			if mi.mesh:
				var wa := _transform_aabb(mi.mesh.get_aabb(), mi.global_transform)
				if not has:
					out = wa
					has = true
				else:
					out = out.merge(wa)
		if child.get_child_count() > 0:
			var sub := _node_global_aabb(child)
			if sub.size.length_squared() > 0.0001:
				if not has:
					out = sub
					has = true
				else:
					out = out.merge(sub)
	return out


func _after(seconds: float, cb: Callable) -> void:
	if not is_inside_tree():
		return
	var t := get_tree().create_timer(maxf(0.01, seconds))
	t.timeout.connect(cb)


func _tween_node(node: Node3D, to_pos: Vector3, duration: float, free_after: bool = true) -> void:
	if not is_instance_valid(node):
		return
	var tw := node.create_tween()
	tw.tween_property(node, "position", to_pos, maxf(0.05, duration))
	if free_after:
		tw.tween_callback(node.queue_free)


func _set_interior_mode(inside: bool) -> void:
	if is_instance_valid(_home_interior):
		_home_interior.visible = inside
	var fb = _home_props.get("floor_body")
	if is_instance_valid(fb):
		(fb as StaticBody3D).set_deferred("collision_layer", 1 if inside else 0)
	# The street terrain is larger than the house footprint. Hide it while the
	# interior is active so its relief cannot poke through the floor/walls.
	var street = _street_set.get("street")
	if is_instance_valid(street):
		(street as Node3D).visible = not inside
	if _street_set.has("houses"):
		var houses: Dictionary = _street_set["houses"]
		var ranch = houses.get("ranch")
		if is_instance_valid(ranch):
			(ranch as Node3D).visible = not inside


func _landmark(lm_name: String) -> Vector3:
	if world and world.landmarks.has(lm_name):
		var a: Dictionary = world.landmarks[lm_name]
		return Vector3(float(a["x"]), 0.0, float(a["z"]))
	return Vector3.ZERO


func _schedule_advance(next_idx: int, delay: float) -> void:
	# Idempotent while a transition is already pending, otherwise per-frame
	# proximity checks would keep resetting the countdown and never fire.
	if _advance_timer > 0.0 and _next_scene_idx == next_idx:
		return
	_next_scene_idx = next_idx
	_advance_timer = delay


# ---------------------------------------------------------- Scene 1: HOME ----
func _scene_anchor() -> Vector3:
	# Stable open-lot anchor south of Union Station. The old +40/-70 offset put
	# the whole street set inside Union Station's 207 x 209 m collision volume,
	# which pushed the player below the diorama and made the street read as
	# "above". This spot is clear of buildings for >100 m and locally flat.
	var station := _landmark("Union Station")
	if station == Vector3.ZERO:
		station = Vector3(0, 0, 0)
	return Vector3(station.x - 2.0, 0.0, station.z + 245.0)


func _street_block_ground_y(anchor: Vector3) -> float:
	# The street is a single flat block. Pick the highest terrain under the
	# staging footprint so no part of the diorama is buried by a terrain rise.
	var probes := [
		anchor,
		Vector3(anchor.x - 10.0, 0.0, anchor.z - 8.0),
		Vector3(anchor.x + 12.0, 0.0, anchor.z - 8.0),
		Vector3(anchor.x - 10.0, 0.0, anchor.z + 12.0),
		Vector3(anchor.x + 12.0, 0.0, anchor.z + 12.0),
		Vector3(anchor.x + 21.0, 0.0, anchor.z + 2.0),
		Vector3(anchor.x + 10.0, 0.0, anchor.z + 28.0),
		Vector3(anchor.x - 20.0, 0.0, anchor.z + 10.0),
		Vector3(anchor.x - 28.0, 0.0, anchor.z + 15.0),
		Vector3(anchor.x + 28.0, 0.0, anchor.z + 15.0),
	]
	var gy := -INF
	for p in probes:
		gy = maxf(gy, _ground_y(p.x, p.z))
	return gy + 0.15


func _ensure_street_set(anchor: Vector3) -> Dictionary:
	# Idempotent: reuse existing street nodes if already spawned for this anchor.
	if not _street_set.is_empty() and is_instance_valid(_street_set.get("street")):
		return _street_set
	var base_y := _street_block_ground_y(anchor)
	var street_pos := Vector3(anchor.x, base_y, anchor.z + STREET_CENTER_OFFSET)
	var street := _spawn_asset(ASSET_STREET_BASE, street_pos, 0.0, SCALE_STREET, STREET_GROUND_RATIO)
	# Houses are placed on the street's flat plane. Their foundations all sit at
	# base_y, which keeps the block readable and the porch/door thresholds level.
	var houses := {
		"ranch": _spawn_asset(ASSET_HOUSE_RANCH, Vector3(anchor.x - 10.0, base_y, anchor.z - 8.0), PI, SCALE_RANCH),          # House #5 Cole's house
		"cottage": _spawn_asset(ASSET_HOUSE_COTTAGE, Vector3(anchor.x + 12.0, base_y, anchor.z - 8.0), PI, SCALE_COTTAGE),      # House #1
		"bungalow": _spawn_asset(ASSET_HOUSE_BUNGALOW, Vector3(anchor.x - 10.0, base_y, anchor.z + 12.0), 0.0, SCALE_BUNGALOW),   # House #2
		"colonial": _spawn_asset(ASSET_HOUSE_COLONIAL, Vector3(anchor.x + 12.0, base_y, anchor.z + 12.0), 0.0, SCALE_COLONIAL),   # House #3
		"queen_anne": _spawn_asset(ASSET_HOUSE_QUEEN_ANNE, Vector3(anchor.x + 21.0, base_y, anchor.z + 2.0), -PI * 0.5, SCALE_QUEEN_ANNE), # House #4
	}
	_street_set = {"street": street, "houses": houses, "anchor": anchor, "ground_y": base_y}
	_add_scene_floor(Vector3(anchor.x, 0.0, anchor.z + 5.0), base_y, Vector3(90.0, 1.0, 72.0))
	_build_street_lights(anchor)
	return _street_set


func _ensure_home_interior(anchor: Vector3) -> Node3D:
	if is_instance_valid(_home_interior):
		return _home_interior
	var base_y := _street_ground()
	if is_nan(base_y):
		base_y = _street_block_ground_y(anchor)
	var ip := Vector3(anchor.x - 10.0, base_y, anchor.z - 8.0)
	if _street_set.has("houses"):
		var houses: Dictionary = _street_set["houses"]
		var ranch = houses.get("ranch")
		if is_instance_valid(ranch):
			var ra := _node_global_aabb(ranch)
			ip = Vector3(ra.position.x + ra.size.x * 0.5, base_y, ra.position.z + ra.size.z * 0.5)
	# True continuity: the interior diorama occupies House #5's footprint and the
	# ranch shell is hidden while inside (see _set_interior_mode).
	_home_interior = _spawn_asset(ASSET_MARINE_HOME, ip, PI, SCALE_INTERIOR)
	# Align the interior footprint to the ranch footprint center, not just pivots.
	if _street_set.has("houses") and is_instance_valid(_street_set["houses"].get("ranch")):
		var ranch = _street_set["houses"]["ranch"]
		var ra := _node_global_aabb(ranch)
		var ia := _node_global_aabb(_home_interior)
		var dx := (ra.position.x + ra.size.x * 0.5) - (ia.position.x + ia.size.x * 0.5)
		var dz := (ra.position.z + ra.size.z * 0.5) - (ia.position.z + ia.size.z * 0.5)
		_home_interior.position.x += dx
		_home_interior.position.z += dz
	_build_home_props(_home_interior)
	_build_interior_floor(_home_interior)
	return _home_interior


func _build_interior_floor(home: Node3D) -> void:
	var aabb := _node_global_aabb(home)
	if aabb.size.length_squared() < 0.01:
		aabb = AABB(home.global_position - Vector3(3, 0, 3), Vector3(6, 0.2, 6))
	var body := StaticBody3D.new()
	body.name = "CampaignInteriorFloor"
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(maxf(4.0, aabb.size.x), 0.4, maxf(4.0, aabb.size.z))
	cs.shape = shape
	cs.position = Vector3(0, -0.22, 0)
	body.add_child(cs)
	home.add_child(body)
	# The scaled diorama parent must not scale the collision shape or its offset.
	body.scale = Vector3.ONE / home.scale
	body.global_position = Vector3(aabb.position.x + aabb.size.x * 0.5, aabb.position.y, aabb.position.z + aabb.size.z * 0.5)
	_home_props["floor_body"] = body


func _build_home_props(home: Node3D) -> void:
	var aabb := _node_global_aabb(home)
	var room := aabb.size
	if room.length_squared() < 0.01:
		room = Vector3(7.0, 2.6, 6.0)
	room = Vector3(clampf(room.x, 4.0, 12.0), clampf(room.y, 2.2, 4.0), clampf(room.z, 4.0, 12.0))
	var c := Vector3(aabb.position.x + aabb.size.x * 0.5, aabb.position.y, aabb.position.z + aabb.size.z * 0.5)
	if aabb.size.length_squared() < 0.01:
		c = home.global_position + Vector3(0, 1.3, 0)
	var root := Node3D.new()
	root.name = "CampaignHomeProps"
	home.add_child(root)
	# Keep hand-built props at world scale even though the GLB diorama is scaled.
	root.scale = Vector3.ONE / home.scale
	var local := func(world: Vector3) -> Vector3: return root.to_local(world)

	var dark := _mat(Color(0.09, 0.10, 0.12), Color.BLACK, 0.0, false)
	var wood := _mat(Color(0.34, 0.24, 0.15), Color.BLACK, 0.0, false)
	var cloth := _mat(Color(0.30, 0.34, 0.25), Color.BLACK, 0.0, false)
	var metal := _mat(Color(0.28, 0.30, 0.34), Color.BLACK, 0.0, false)
	var white := _mat(Color(0.82, 0.82, 0.78), Color.BLACK, 0.0, false)
	var glass := _mat(Color(0.55, 0.75, 0.85, 0.35), Color.BLACK, 0.0, false, true)
	var tv_mat := _mat(Color(0.015, 0.018, 0.022), Color(0.45, 0.65, 1.0), 1.7)
	var phone_mat := _mat(Color(0.02, 0.02, 0.025), Color(1.0, 1.0, 1.0), 0.0)
	var clock_mat := _mat(Color(0.02, 0.03, 0.02), Color(0.25, 1.0, 0.35), 1.5)
	var lamp_mat := _mat(Color(0.95, 0.86, 0.66), Color(1.0, 0.78, 0.45), 1.4, true)

	# TV + stand (1A pullback focus)
	var tv_pos: Vector3 = c + Vector3(0, 1.0, -room.z * 0.28)
	_box_node(root, Vector3(1.55, 0.92, 0.12), local.call(tv_pos), dark)
	_home_props["tv_screen_mat"] = tv_mat
	_box_node(root, Vector3(1.44, 0.80, 0.02), local.call(tv_pos + Vector3(0, 0, 0.071)), tv_mat)
	_box_node(root, Vector3(1.30, 0.38, 0.58), local.call(c + Vector3(0, 0.19, -room.z * 0.28)), wood)
	_home_props["tv_light"] = _omni(root, local.call(tv_pos + Vector3(0, 0, 0.9)), Color(0.45, 0.65, 1.0), 1.1, 4.5)

	# Coffee table + tabletop props
	var table_pos: Vector3 = c + Vector3(0, 0.36, 0.35)
	_box_node(root, Vector3(1.62, 0.08, 0.82), local.call(table_pos), wood)
	for sx in [-0.72, 0.72]:
		for sz in [-0.32, 0.32]:
			_box_node(root, Vector3(0.06, 0.34, 0.06), local.call(table_pos + Vector3(sx, -0.19, sz)), wood)
	_home_props["phone_screen_mat"] = phone_mat
	_box_node(root, Vector3(0.13, 0.015, 0.25), local.call(table_pos + Vector3(0.46, 0.05, 0.02)), dark)
	_box_node(root, Vector3(0.11, 0.003, 0.22), local.call(table_pos + Vector3(0.46, 0.059, 0.02)), phone_mat)
	_box_node(root, Vector3(0.11, 0.035, 0.055), local.call(table_pos + Vector3(0.20, 0.058, 0.04)), metal) # keys
	_box_node(root, Vector3(0.46, 0.15, 0.32), local.call(table_pos + Vector3(-0.42, 0.11, 0.02)), white) # bbq box
	_cyl_node(root, 0.055, 0.13, local.call(table_pos + Vector3(-0.08, 0.105, 0.02)), glass) # sweet tea

	# Recliner + garment bag
	var recl: Vector3 = c + Vector3(-1.35, 0.50, 1.05)
	_box_node(root, Vector3(0.86, 0.34, 0.80), local.call(recl), cloth)
	_box_node(root, Vector3(0.86, 0.72, 0.18), local.call(recl + Vector3(0, 0.42, 0.33)), cloth, Vector3(deg_to_rad(-10), 0, 0))
	_box_node(root, Vector3(0.70, 0.26, 0.42), local.call(recl + Vector3(0, 0.38, 0.08)), _mat(Color(0.12, 0.16, 0.30), Color.BLACK, 0.0, false))

	# Sea bag near front door
	_box_node(root, Vector3(0.76, 0.34, 0.44), local.call(c + Vector3(0.95, 0.17, room.z * 0.34)), _mat(Color(0.05, 0.06, 0.08), Color.BLACK, 0.0, false))

	# Kitchen counter, fridge, microwave clock
	var kx := c.x + room.x * 0.30
	var kz := c.z
	_box_node(root, Vector3(0.62, 0.92, maxf(2.2, room.z * 0.55)), local.call(Vector3(kx, c.y + 0.46, kz)), wood)
	_box_node(root, Vector3(0.90, 1.86, 0.78), local.call(Vector3(kx + 0.10, c.y + 0.93, kz - room.z * 0.24)), white)
	_home_props["fridge_clock_mat"] = clock_mat
	_box_node(root, Vector3(0.16, 0.05, 0.01), local.call(Vector3(kx + 0.10, c.y + 1.52, kz - room.z * 0.24 + 0.40)), clock_mat)
	_home_props["micro_clock_mat"] = clock_mat
	_box_node(root, Vector3(0.44, 0.26, 0.34), local.call(Vector3(kx - 0.05, c.y + 1.10, kz + room.z * 0.12)), dark)
	_box_node(root, Vector3(0.13, 0.035, 0.01), local.call(Vector3(kx - 0.05, c.y + 1.08, kz + room.z * 0.12 + 0.18)), clock_mat)
	_home_props["kitchen_light"] = _omni(root, local.call(Vector3(kx, c.y + 2.0, kz)), Color(0.85, 0.95, 0.90), 0.8, 4.0)

	# Floor lamp
	var lamp_pos: Vector3 = c + Vector3(-room.x * 0.30, 0, -room.z * 0.15)
	_cyl_node(root, 0.035, 1.55, local.call(lamp_pos + Vector3(0, 0.78, 0)), metal)
	_cyl_node(root, 0.17, 0.28, local.call(lamp_pos + Vector3(0, 1.63, 0)), lamp_mat)
	_home_props["lamp_light"] = _omni(root, local.call(lamp_pos + Vector3(0, 1.58, 0)), Color(1.0, 0.78, 0.48), 1.35, 6.0)

	# Front window + blinds and door frame
	var win_pos: Vector3 = c + Vector3(0, 1.55, room.z * 0.345)
	_box_node(root, Vector3(1.60, 1.10, 0.06), local.call(win_pos), _mat(Color(0.06, 0.07, 0.09), Color.BLACK, 0.0, false))
	_box_node(root, Vector3(1.48, 0.98, 0.02), local.call(win_pos + Vector3(0, 0, 0.035)), _mat(Color(0.10, 0.16, 0.24), Color(0.25, 0.38, 0.55), 0.35))
	var blinds: Array = []
	for i in range(9):
		var slat := _box_node(root, Vector3(1.46, 0.018, 0.055), local.call(win_pos + Vector3(0, 0.44 - float(i) * 0.11, 0.05)), _mat(Color(0.48, 0.46, 0.40), Color.BLACK, 0.0, false))
		blinds.append(slat)
	_home_props["blinds"] = blinds
	_box_node(root, Vector3(0.92, 2.05, 0.10), local.call(c + Vector3(0.95, 1.02, room.z * 0.36)), _mat(Color(0.26, 0.18, 0.11), Color.BLACK, 0.0, false))
	_home_props["door"] = c + Vector3(0.95, 0, room.z * 0.36)


func _build_street_lights(anchor: Vector3) -> void:
	if not _street_lights.is_empty():
		return
	var base_y := _street_ground()
	if is_nan(base_y):
		base_y = _ground_y(anchor.x, anchor.z)
	for i in range(5):
		var p := Vector3(anchor.x - 22.0 + float(i) * 11.0, base_y, anchor.z + 15.0)
		var root := Node3D.new()
		root.name = "Streetlight%d" % i
		root.position = p
		add_child(root)
		_scene_nodes.append(root)
		var pole_mat := _mat(Color(0.16, 0.17, 0.18), Color.BLACK, 0.0, false)
		var bulb_mat := _mat(Color(1.0, 0.72, 0.40), Color(1.0, 0.62, 0.28), 2.0, true)
		_cyl_node(root, 0.055, 5.2, Vector3(0, 2.6, 0), pole_mat)
		_box_node(root, Vector3(0.55, 0.07, 0.16), Vector3(0.25, 5.16, 0), pole_mat)
		var bulb := _box_node(root, Vector3(0.30, 0.10, 0.18), Vector3(0.48, 5.08, 0), bulb_mat)
		var light := _omni(root, Vector3(0.48, 4.98, 0), Color(1.0, 0.62, 0.28), 2.2, 9.0)
		_street_lights.append({"light": light, "bulb": bulb, "mat": bulb_mat, "pos": p + Vector3(0.48, 5.0, 0)})


func _streetlight_off(index: int) -> void:
	if index < 0 or index >= _street_lights.size():
		return
	var entry: Dictionary = _street_lights[index]
	var light = entry.get("light")
	if is_instance_valid(light):
		(light as OmniLight3D).light_energy = 0.0
	var mat = entry.get("mat")
	if mat is StandardMaterial3D:
		(mat as StandardMaterial3D).emission_enabled = false
	if audio and audio.has_method("impact"):
		audio.impact(entry.get("pos", Vector3.ZERO))


func _build_lockbox(pos: Vector3) -> void:
	if is_instance_valid(_lockbox):
		return
	var root := Node3D.new()
	root.name = "ColeLockbox"
	root.position = pos
	add_child(root)
	_mission_props.append(root)
	var dark := _mat(Color(0.07, 0.08, 0.09), Color.BLACK, 0.0, false)
	var metal := _mat(Color(0.24, 0.27, 0.31), Color.BLACK, 0.0, false)
	var glow := _mat(Color(0.10, 0.40, 0.24), Color(0.15, 1.0, 0.45), 1.8, true)
	_box_node(root, Vector3(0.62, 0.34, 0.40), Vector3(0, 0.17, 0), dark)
	_box_node(root, Vector3(0.56, 0.26, 0.36), Vector3(0, 0.36, 0), metal)
	_box_node(root, Vector3(0.20, 0.10, 0.02), Vector3(0.12, 0.46, 0.19), glow)
	_lockbox_beacon = _box_node(root, Vector3(0.04, 0.04, 0.04), Vector3(0.12, 0.46, 0.21), glow)
	_omni(root, Vector3(0.12, 0.48, 0.30), Color(0.15, 1.0, 0.45), 0.7, 2.2)
	_lockbox = root


func _spawn_convoy_fx(anchor: Vector3) -> void:
	var gy := _street_ground()
	if is_nan(gy):
		gy = _ground_y(anchor.x, anchor.z)
	var root := Node3D.new()
	root.name = "ConvoyPassFX"
	add_child(root)
	_mission_props.append(root)
	var white := _mat(Color(0.72, 0.72, 0.68), Color.BLACK, 0.0, false)
	var dark := _mat(Color(0.035, 0.04, 0.045), Color.BLACK, 0.0, false)
	var tail := _mat(Color(0.60, 0.06, 0.04), Color(1.0, 0.10, 0.05), 1.6, true)
	# Two unmarked box trucks with headlights off, rolling east.
	for i in range(2):
		var truck := Node3D.new()
		truck.position = Vector3(anchor.x + 70.0, gy + 0.75, anchor.z + 20.0 + float(i) * 4.0)
		root.add_child(truck)
		_box_node(truck, Vector3(5.2, 2.2, 2.2), Vector3.ZERO, white)
		_box_node(truck, Vector3(1.4, 1.2, 2.0), Vector3(2.9, -0.35, 0), white)
		_box_node(truck, Vector3(0.35, 0.16, 0.16), Vector3(-2.4, -0.55, 0.8), tail)
		_tween_node(truck, Vector3(anchor.x - 90.0, gy + 0.75, anchor.z + 20.0 + float(i) * 4.0), 7.5 + float(i) * 0.6)
	# Drone swarm + low helicopter.
	for i in range(3):
		var drone := Node3D.new()
		drone.position = Vector3(anchor.x + 34.0, gy + 12.5 + float(i) * 1.2, anchor.z - 8.0 + float(i) * 3.0)
		root.add_child(drone)
		_box_node(drone, Vector3(0.7, 0.18, 0.7), Vector3.ZERO, dark)
		for sx in [-0.42, 0.42]:
			for sz in [-0.42, 0.42]:
				_box_node(drone, Vector3(0.22, 0.02, 0.05), Vector3(sx, 0.12, sz), dark)
		_box_node(drone, Vector3(0.06, 0.04, 0.06), Vector3(0, -0.08, 0), tail)
		_tween_node(drone, Vector3(anchor.x - 45.0, gy + 12.5 + float(i) * 1.2, anchor.z - 8.0 + float(i) * 3.0), 6.8 + float(i) * 0.5)
	var heli := Node3D.new()
	heli.position = Vector3(anchor.x + 46.0, gy + 16.0, anchor.z + 6.0)
	root.add_child(heli)
	_box_node(heli, Vector3(2.2, 1.2, 4.4), Vector3.ZERO, dark)
	_box_node(heli, Vector3(8.4, 0.08, 0.24), Vector3(0, 0.7, 0), dark)
	_box_node(heli, Vector3(0.10, 1.4, 0.18), Vector3(0.24, 0.2, 2.6), dark)
	_tween_node(heli, Vector3(anchor.x - 55.0, gy + 16.0, anchor.z + 6.0), 7.2)
	if audio and audio.has_method("set_engine"):
		audio.set_engine(true, Vector3(anchor.x + 10.0, gy + 10.0, anchor.z), 0.75)
		_after(7.0, func():
			if audio and audio.has_method("set_engine"):
				audio.set_engine(false)
		)


func _spawn_lakecity_flash(anchor: Vector3) -> void:
	var gy := _street_ground()
	if is_nan(gy):
		gy = _ground_y(anchor.x, anchor.z)
	# Language/Lake City direction: past the east treeline of the street base.
	var fire_pos := Vector3(anchor.x + 150.0, gy + 8.0, anchor.z - 72.0)
	var root := Node3D.new()
	root.name = "LakeCityFlash"
	add_child(root)
	_mission_props.append(root)
	var fire_mat := _mat(Color(1.0, 0.42, 0.10), Color(1.0, 0.50, 0.12), 6.0, true, true)
	var smoke_mat := _mat(Color(0.10, 0.09, 0.08, 0.45), Color.BLACK, 0.0, false, true)
	var sphere := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 1.0
	sm.height = 2.0
	sphere.mesh = sm
	sphere.material_override = fire_mat
	sphere.position = fire_pos
	root.add_child(sphere)
	var smoke := MeshInstance3D.new()
	smoke.mesh = SphereMesh.new()
	smoke.material_override = smoke_mat
	smoke.position = fire_pos + Vector3(0, 18.0, 0)
	smoke.scale = Vector3(10.0, 18.0, 10.0)
	root.add_child(smoke)
	var flash := _omni(root, fire_pos + Vector3(0, 12.0, 0), Color(1.0, 0.55, 0.20), 0.0, 260.0)
	var tw := root.create_tween()
	tw.tween_property(flash, "light_energy", 14.0, 0.12)
	tw.tween_property(flash, "light_energy", 3.0, 1.4)
	tw.tween_property(sphere, "scale", Vector3(9.0, 14.0, 9.0), 1.8)
	tw.parallel().tween_property(smoke, "scale", Vector3(18.0, 34.0, 18.0), 2.6)
	tw.parallel().tween_property(fire_mat, "albedo_color", Color(1.0, 0.42, 0.10, 0.0), 2.2)
	tw.parallel().tween_property(smoke_mat, "albedo_color", Color(0.10, 0.09, 0.08, 0.0), 2.8)
	tw.tween_callback(root.queue_free)
	if audio and audio.has_method("explosion"):
		audio.explosion(fire_pos)
	# Shockwave arrives three seconds later.
	_after(3.0, func(): _window_rattle(anchor))


func _window_rattle(anchor: Vector3) -> void:
	if audio and audio.has_method("impact"):
		if _street_set.has("houses"):
			var houses: Dictionary = _street_set["houses"]
			for k in houses.keys():
				var h = houses[k]
				if is_instance_valid(h):
					var p: Vector3 = (h as Node3D).global_position + Vector3(0, 1.6, 0)
					audio.impact(p, true)
		audio.impact(anchor + Vector3(0, 1.8, 0), true)
	if player:
		player.set("_blast_shake", 1.0)
		if player.has_method("shake_camera"):
			player.shake_camera(0.6)


func _tv_static_burst(count: int) -> void:
	var mat = _home_props.get("tv_screen_mat")
	if not (mat is StandardMaterial3D):
		return
	if count <= 0:
		(mat as StandardMaterial3D).emission_enabled = false
		(mat as StandardMaterial3D).albedo_color = Color(0.01, 0.012, 0.015)
		return
	var m := mat as StandardMaterial3D
	m.emission_enabled = true
	m.emission = Color(0.55, 0.62, 0.70)
	m.albedo_color = Color(0.25, 0.28, 0.32)
	m.set("emission_energy_multiplier", randf_range(1.5, 5.0))
	if audio and audio.has_method("impact") and count % 4 == 0:
		audio.impact(_home_interior.global_position if is_instance_valid(_home_interior) else Vector3.ZERO)
	_after(0.07, func(): _tv_static_burst(count - 1))


func _interior_center() -> Vector3:
	if is_instance_valid(_home_interior):
		var aabb := _node_global_aabb(_home_interior)
		if aabb.size.length_squared() > 0.01:
			return Vector3(aabb.position.x + aabb.size.x * 0.5, aabb.position.y, aabb.position.z + aabb.size.z * 0.5)
		return _home_interior.global_position
	return Vector3.ZERO


func _enter_home(data: Dictionary) -> void:
	var resumed := bool(data.get("resumed", false))
	_clear_mission_actors()
	data.clear()
	data["resumed"] = resumed
	_scene1_started = false
	var anchor := _scene_anchor()
	data["anchor"] = anchor
	if world and world.has_method("set_area_focus"):
		world.set_area_focus({"x": anchor.x, "z": anchor.z, "radius": 320.0})
	# The Coles Street diorama is the neighbourhood. The old procedural
	# build_neighbourhood() call added generic houses on the same lots and
	# collided with the authored street set.

	# Street first, then align the interior diorama to House #5's footprint.
	_ensure_street_set(anchor)
	_ensure_home_interior(anchor)
	_set_interior_mode(true)
	var ic := _interior_center()
	data["home_x"] = ic.x
	data["home_z"] = ic.z
	if day_weather and day_weather.has_method("apply_world_settings"):
		day_weather.apply_world_settings({"startTimeMinutes": 18 * 60 + 40, "weatherMode": "CLEAR"})

	var aabb := _node_global_aabb(_home_interior) if is_instance_valid(_home_interior) else AABB(ic, Vector3(7, 2.6, 6))
	var spawn := ic + Vector3(0, 0, aabb.size.z * 0.22)
	var base_y := _street_ground()
	if is_nan(base_y):
		base_y = aabb.position.y
	_place_player(spawn.x, spawn.z, PI, base_y)
	data["door_pos"] = Vector3(ic.x + 0.95, base_y, ic.z + aabb.size.z * 0.36)
	set_objective("CHECK OUTSIDE")
	say("COLE BEANS", "Ten days of leave. Ten days of quiet.")
	data["timer"] = 0.0
	data["beat_t"] = 0.0
	data["beat"] = 0
	data["stage"] = "cinematic"
	data["blackout_done"] = false
	data["cinematic_done"] = false
	data["outside_started"] = false

	if bool(data.get("resumed", false)) or cinematic == null or DisplayServer.get_name() == "headless":
		data["stage"] = "outside"
		data["blackout_done"] = true
		data["cinematic_done"] = true
		data["outside_started"] = true
		if day_weather and day_weather.has_method("apply_world_settings"):
			day_weather.apply_world_settings({"startTimeMinutes": 21 * 60 + 30})
		_set_interior_mode(false)
		var door_p: Vector3 = data.get("door_pos", Vector3(anchor.x - 10.0, 0.0, anchor.z - 4.2))
		_place_player(door_p.x, anchor.z - 4.2, 0.0, base_y)
		set_objective("STEP OUTSIDE AND CHECK THE STREET")
		return

	var room := aabb.size
	if room.length_squared() < 0.01:
		room = Vector3(7.0, 2.6, 6.0)
	room = Vector3(clampf(room.x, 4.0, 12.0), clampf(room.y, 2.2, 4.0), clampf(room.z, 4.0, 12.0))
	var gy := aabb.position.y
	var c := ic
	var shots := [
		{
			"from": Vector3(c.x + 1.5, gy + 1.20, c.z + 2.45),
			"to": Vector3(c.x + 1.0, gy + 1.22, c.z + 1.80),
			"from_look": Vector3(c.x, gy + 0.92, c.z - room.z * 0.28),
			"to_look": Vector3(c.x, gy + 0.95, c.z - room.z * 0.28),
			"duration": 4.0,
			"step": 0,
		},
		{
			"from": Vector3(c.x + 0.95, gy + 0.86, c.z + 1.05),
			"to": Vector3(c.x + 0.78, gy + 0.80, c.z + 0.82),
			"from_look": Vector3(c.x + 0.46, gy + 0.45, c.z + 0.37),
			"to_look": Vector3(c.x + 0.46, gy + 0.44, c.z + 0.37),
			"duration": 2.2,
			"step": 1,
		},
		{
			"from": Vector3(c.x + 0.25, gy + 1.25, c.z + 1.65),
			"to": Vector3(c.x + 0.70, gy + 1.20, c.z + 0.85),
			"from_look": Vector3(c.x + room.x * 0.30, gy + 1.10, c.z - room.z * 0.24),
			"to_look": Vector3(c.x + room.x * 0.30, gy + 1.05, c.z - room.z * 0.24),
			"duration": 2.2,
			"step": 2,
		},
		{
			"from": Vector3(c.x + 0.35, gy + 1.30, c.z + 1.25),
			"to": Vector3(c.x + 0.05, gy + 1.42, c.z + 0.70),
			"from_look": Vector3(c.x, gy + 1.52, c.z + room.z * 0.345),
			"to_look": Vector3(c.x + 4.0, gy + 1.60, c.z + room.z * 0.345 + 4.0),
			"duration": 3.2,
			"step": 3,
		},
		{
			"from": Vector3(anchor.x - 2.0, gy + 0.80, anchor.z + 18.0),
			"to": Vector3(anchor.x + 2.0, gy + 1.20, anchor.z + 14.0),
			"from_look": Vector3(anchor.x + 10.0, gy + 2.0, anchor.z - 6.0),
			"to_look": Vector3(anchor.x + 18.0, gy + 3.5, anchor.z - 18.0),
			"duration": 4.2,
			"step": 4,
		},
	]
	data["shots"] = shots
	_scene1_started = true
	_play_shot_chain(shots, 0)


func _scene1_timeline(data: Dictionary, delta: float) -> void:
	data["beat_t"] = float(data.get("beat_t", 0.0)) + delta
	var times := [2.0, 4.4, 6.6, 9.2, 11.4, 12.0, 14.0, 15.0]
	var beat := int(data.get("beat", 0))
	var t := float(data["beat_t"])
	while beat < times.size() and t >= float(times[beat]):
		_scene1_beat(beat, data)
		beat += 1
	data["beat"] = beat


func _scene1_beat(index: int, data: Dictionary) -> void:
	var anchor: Vector3 = data.get("anchor", _scene_anchor())
	var home_pos := _home_interior.global_position if is_instance_valid(_home_interior) else anchor
	if index == 0:
		# 1A: broadcast tears into static; EAS screams then cuts to silence.
		banner.emit("EMERGENCY ALERT", "BROADCAST SIGNAL LOST")
		say("", "The anchor's voice stutters into a metallic loop. The emergency tone screams, then cuts to dead silence.", 4.0)
		_tv_static_burst(18)
		_after(1.25, func():
			var tl = _home_props.get("tv_light")
			if is_instance_valid(tl):
				(tl as OmniLight3D).light_energy = 0.0
		)
	elif index == 1:
		# 1A: phone flares NO SERVICE, then bricks to black.
		var pm = _home_props.get("phone_screen_mat")
		if pm is StandardMaterial3D:
			(pm as StandardMaterial3D).emission_enabled = true
			(pm as StandardMaterial3D).emission = Color(1.0, 1.0, 1.0)
			(pm as StandardMaterial3D).albedo_color = Color(0.82, 0.86, 0.92)
			(pm as StandardMaterial3D).set("emission_energy_multiplier", 5.0)
		say("", "NO SERVICE", 2.2)
		_after(0.55, func():
			if pm is StandardMaterial3D:
				(pm as StandardMaterial3D).emission_enabled = false
				(pm as StandardMaterial3D).albedo_color = Color(0.01, 0.012, 0.015)
		)
		if audio and audio.has_method("impact"):
			audio.impact(home_pos)
	elif index == 2:
		# 1A: refrigerator compressor dies, microwave clock blinks out.
		for key in ["fridge_clock_mat", "micro_clock_mat"]:
			var m = _home_props.get(key)
			if m is StandardMaterial3D:
				(m as StandardMaterial3D).emission_enabled = false
		var kl = _home_props.get("kitchen_light")
		if is_instance_valid(kl):
			(kl as OmniLight3D).light_energy = 0.0
		if audio and audio.has_method("impact"):
			audio.impact(home_pos + Vector3(2.0, 1.0, 0), false)
		say("", "The refrigerator compressor dies with a dull clunk. The microwave clock blinks out.", 3.2)
	elif index == 3:
		# 1B/1C: total blackout, sodium lights click off in a line westward.
		var ll = _home_props.get("lamp_light")
		if is_instance_valid(ll):
			(ll as OmniLight3D).light_energy = 0.0
		var tl2 = _home_props.get("tv_light")
		if is_instance_valid(tl2):
			(tl2 as OmniLight3D).light_energy = 0.0
		if day_weather and day_weather.has_method("apply_world_settings"):
			day_weather.apply_world_settings({"startTimeMinutes": 21 * 60 + 30})
		for i in range(_street_lights.size()):
			_after(float(i) * 0.30, _streetlight_off.bind(i))
		banner.emit("POWER GRID DOWN", "EVERY LIGHT IN THE BLOCK JUST WENT OUT")
		say("", "One by one, the streetlights down the block click off in a straight line westward.", 3.6)
		data["blackout_done"] = true
	elif index == 4:
		# 1C: trucks/drone swarm/heli pass; switch to exterior shell.
		_set_interior_mode(false)
		_spawn_convoy_fx(anchor)
		say("COLE BEANS", "Trucks running dark. Drones over the power lines. That's not a power outage.", 4.0)
	elif index == 5:
		# 1C: Lake City fire pillar + delayed shockwave.
		_spawn_lakecity_flash(anchor)
		banner.emit("LAKE CITY AAP", "THE AMMUNITION PLANT IS HIT")
		say("", "A towering pillar of white-orange fire erupts over the ammunition plant.", 3.6)
	elif index == 6:
		# Shockwave already scheduled by _spawn_lakecity_flash.
		pass
	elif index == 7:
		set_objective("STEP OUTSIDE AND CHECK THE STREET")
		say("COLE BEANS", "That came from Lake City...", 3.2)


func _finish_scene1_cinematic() -> void:
	if String(scene_data.get("stage", "")) == "outside":
		return
	scene_data["stage"] = "outside"
	scene_data["cinematic_done"] = true
	scene_data["outside_started"] = true
	if not bool(scene_data.get("blackout_done", false)):
		_scene1_beat(3, scene_data)
		scene_data["blackout_done"] = true
	# Gameplay resumes inside House #5; Scene 2 begins at the lockbox.
	_set_interior_mode(true)
	set_objective("STEP OUTSIDE AND CHECK THE STREET")
	_schedule_advance(1, 1.2)


func _on_cinematic_step(step: int) -> void:
	if step == 3:
		say("COLE BEANS", "The whole grid's gone.", 2.6)
	elif step == 4:
		_finish_scene1_cinematic()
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
	var stage := String(data.get("stage", ""))
	if stage == "cinematic":
		_scene1_timeline(data, delta)
		if cinematic and not cinematic.active:
			data["skip_t"] = float(data.get("skip_t", 0.0)) + delta
			if float(data["skip_t"]) > 0.5:
				_finish_scene1_cinematic()
		else:
			data["skip_t"] = 0.0
		return
	if stage != "outside":
		return
	if player == null:
		return
	var anchor: Vector3 = data.get("anchor", _scene_anchor())
	# Player stepping onto porch/street triggers Scene 2.
	var porch := Vector2(anchor.x - 10.0, anchor.z - 4.0)
	var pp := Vector2(player.global_position.x, player.global_position.z)
	if bool(data.get("cinematic_done", false)) and (pp.distance_to(porch) < 4.5 or float(data.get("timer", 0.0)) > 18.0):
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
	var resumed := bool(data.get("resumed", false))
	_clear_transient_actors()
	var anchor: Vector3 = data.get("anchor", _scene_anchor())
	data.clear()
	data["resumed"] = resumed
	data["anchor"] = anchor
	data["stage"] = "arm_up"
	data["timer"] = 0.0
	data["skirmish_spawned"] = false
	data["skirmish_clear"] = false
	data["lockbox_open"] = false

	if world and world.has_method("set_area_focus"):
		world.set_area_focus({"x": anchor.x, "z": anchor.z, "radius": 360.0})
	# Keep continuity from Scene 1: reuse existing street/home assets if present.
	_ensure_street_set(anchor)
	_ensure_home_interior(anchor)
	if day_weather and day_weather.has_method("apply_world_settings"):
		day_weather.apply_world_settings({"startTimeMinutes": 21 * 60 + 45, "weatherMode": "CLEAR"})
	if player:
		player.health = maxf(player.health, 100.0)

	if resumed:
		_set_interior_mode(false)
		var resumed_y := _street_ground()
		if is_nan(resumed_y):
			resumed_y = _ground_y(anchor.x - 10.0, anchor.z - 4.2)
		_place_player(anchor.x - 10.0, anchor.z - 4.2, 0.0, resumed_y)
		if player:
			if player.has_method("set_campaign_sidearm"):
				player.set_campaign_sidearm(true)
			if player.has_method("_set_armed"):
				player._set_armed(true, true)
		data["stage"] = "skirmish"
		set_objective("CLEAR THE RGB BLOCKING TEAM")
		say("OFFICER MILLER", "Armed hostiles out of a white cargo van! They're blocking the feeder roads!", 4.5)
		return

	# Start inside House #5 at the hall closet safe.
	_set_interior_mode(true)
	var aabb := _node_global_aabb(_home_interior) if is_instance_valid(_home_interior) else AABB(anchor, Vector3(7, 2.6, 6))
	var room := Vector3(clampf(aabb.size.x, 4.0, 12.0), clampf(aabb.size.y, 2.2, 4.0), clampf(aabb.size.z, 4.0, 12.0))
	var ic := _interior_center()
	var base_y := _street_ground()
	if is_nan(base_y):
		base_y = aabb.position.y
	var safe_pos := Vector3(ic.x - room.x * 0.22, base_y, ic.z - room.z * 0.18)
	var door_pos := Vector3(ic.x + 0.95, base_y, ic.z + room.z * 0.36)
	data["safe_pos"] = safe_pos
	data["door_pos"] = door_pos
	_build_lockbox(safe_pos)
	_place_player(ic.x - room.x * 0.10, ic.z - room.z * 0.10, PI, base_y)
	if player and player.has_method("_set_armed"):
		player._set_armed(false, true)

	set_objective("[F] OPEN THE LOCKBOX — M1911 .45 ACP")
	say("COLE BEANS", "Safe first. Then the street.", 3.0)
	banner.emit("NEIGHBORHOOD BLACKOUT", "INDEPENDENCE, MO — 18:42 CST")
	_build_street_scene_props(anchor)


func _build_street_scene_props(anchor: Vector3) -> void:
	if not _street_props.is_empty():
		return
	var gy := _street_ground()
	if is_nan(gy):
		gy = _ground_y(anchor.x, anchor.z)
	# Overturned SUV + fire at the T-intersection.
	var suv := Node3D.new()
	suv.name = "BurningSUV"
	suv.position = Vector3(anchor.x + 10.0, gy + 0.65, anchor.z + 28.0)
	suv.rotation.z = PI * 0.5
	add_child(suv)
	_mission_props.append(suv)
	var body := _mat(Color(0.16, 0.17, 0.18), Color.BLACK, 0.0, false)
	var fire_mat := _mat(Color(1.0, 0.42, 0.10), Color(1.0, 0.48, 0.12), 4.0, true, true)
	_box_node(suv, Vector3(4.2, 1.2, 1.9), Vector3.ZERO, body)
	_box_node(suv, Vector3(2.0, 0.9, 1.8), Vector3(0.5, 1.0, 0), body)
	var fire := _box_node(suv, Vector3(1.0, 1.2, 1.0), Vector3(-0.4, 1.3, 0), fire_mat)
	var fire_light := _omni(suv, Vector3(-0.4, 1.8, 0), Color(1.0, 0.48, 0.12), 2.4, 12.0)
	# Independence PD cruiser, engine block cover for Miller.
	var cruiser := Node3D.new()
	cruiser.name = "IndependenceCruiser"
	cruiser.position = Vector3(anchor.x - 2.0, gy + 0.0, anchor.z + 11.0)
	cruiser.rotation.y = -PI * 0.5
	add_child(cruiser)
	_mission_props.append(cruiser)
	var cop_mat := _mat(Color(0.10, 0.13, 0.19), Color.BLACK, 0.0, false)
	_box_node(cruiser, Vector3(4.6, 1.0, 1.9), Vector3(0, 0.65, 0), cop_mat)
	_box_node(cruiser, Vector3(2.3, 0.75, 1.8), Vector3(0.1, 1.35, 0), cop_mat)
	var red_mat := _mat(Color(0.25, 0.02, 0.02), Color(1.0, 0.05, 0.04), 3.5, true)
	var blue_mat := _mat(Color(0.02, 0.05, 0.25), Color(0.08, 0.18, 1.0), 3.5, true)
	var red := _box_node(cruiser, Vector3(0.5, 0.12, 0.8), Vector3(0.1, 1.78, -0.35), red_mat)
	var blue := _box_node(cruiser, Vector3(0.5, 0.12, 0.8), Vector3(0.1, 1.78, 0.35), blue_mat)
	# White utility van with open rear + smoke plume.
	var van := Node3D.new()
	van.name = "RGBUtilityVan"
	van.position = Vector3(anchor.x + 10.0, gy + 0.9, anchor.z + 22.0)
	add_child(van)
	_mission_props.append(van)
	var van_mat := _mat(Color(0.78, 0.78, 0.74), Color.BLACK, 0.0, false)
	_box_node(van, Vector3(5.0, 2.0, 2.1), Vector3.ZERO, van_mat)
	_box_node(van, Vector3(1.4, 1.1, 1.9), Vector3(2.8, -0.3, 0), van_mat)
	var smoke_mat := _mat(Color(0.55, 0.58, 0.60, 0.30), Color.BLACK, 0.0, false, true)
	for i in range(4):
		var puff := MeshInstance3D.new()
		var sm := SphereMesh.new()
		sm.radius = 1.0 + float(i) * 0.25
		sm.height = sm.radius * 2.0
		puff.mesh = sm
		puff.material_override = smoke_mat
		puff.position = Vector3(anchor.x + 10.0 + float(i) * 0.7, gy + 1.4 + float(i) * 0.5, anchor.z + 20.0 - float(i) * 0.4)
		add_child(puff)
		_mission_props.append(puff)
	# Transformer sparks three houses down.
	var tr := Node3D.new()
	tr.name = "TransformerSparks"
	tr.position = Vector3(anchor.x - 20.0, gy + 4.0, anchor.z + 10.0)
	add_child(tr)
	_mission_props.append(tr)
	var spark_mat := _mat(Color(0.75, 0.90, 1.0), Color(0.55, 0.82, 1.0), 4.0, true)
	_box_node(tr, Vector3(0.8, 0.7, 0.6), Vector3.ZERO, _mat(Color(0.18, 0.19, 0.21), Color.BLACK, 0.0, false))
	_box_node(tr, Vector3(0.1, 0.1, 0.1), Vector3(-0.35, -0.15, 0.25), spark_mat)
	_street_props = {
		"fire": fire, "fire_light": fire_light, "fire_mat": fire_mat,
		"red": red, "blue": blue, "red_mat": red_mat, "blue_mat": blue_mat,
		"sparks": tr, "spark_mat": spark_mat, "spark_light": _omni(tr, Vector3(0, -0.2, 0.3), Color(0.55, 0.82, 1.0), 2.0, 8.0),
	}


func _open_lockbox(data: Dictionary) -> void:
	if bool(data.get("lockbox_open", false)):
		return
	data["lockbox_open"] = true
	if is_instance_valid(_lockbox):
		_lockbox.visible = false
	if player:
		player.health = maxf(player.health, 100.0)
		if player.has_method("set_campaign_sidearm"):
			player.set_campaign_sidearm(true)
		if player.has_method("select_weapon"):
			player.select_weapon(0, true)
		if player.has_method("_set_armed"):
			player._set_armed(true, true)
		else:
			player.set("armed", true)
	if audio:
		if audio.has_method("reload"):
			audio.reload("pistol", 0)
		_after(0.85, func():
			if audio and audio.has_method("melee"):
				audio.melee(true)
		)
	banner.emit("M1911 .45 ACP", "7+1 · TWO SPARE MAGS")
	say("COLE BEANS", "M1911. Two spare mags. Enough to get to the street.", 4.0)
	set_objective("HEAD TO THE FRONT DOOR")
	data["stage"] = "to_porch"
	data["porch_t"] = 0.0


func _update_street_props(delta: float, data: Dictionary) -> void:
	if _street_props.is_empty():
		return
	data["prop_t"] = float(data.get("prop_t", 0.0)) + delta
	var t := float(data["prop_t"])
	var fl = _street_props.get("fire_light")
	if is_instance_valid(fl):
		(fl as OmniLight3D).light_energy = 2.0 + sin(t * 17.0) * 0.7 + randf() * 0.5
	var fm = _street_props.get("fire_mat")
	if fm is StandardMaterial3D:
		(fm as StandardMaterial3D).set("emission_energy_multiplier", 3.0 + sin(t * 13.0) * 1.2)
	var red_on := fmod(t, 0.8) < 0.4
	var rm = _street_props.get("red_mat")
	var bm = _street_props.get("blue_mat")
	if rm is StandardMaterial3D:
		(rm as StandardMaterial3D).set("emission_energy_multiplier", 4.0 if red_on else 0.1)
	if bm is StandardMaterial3D:
		(bm as StandardMaterial3D).set("emission_energy_multiplier", 0.1 if red_on else 4.0)
	var sl = _street_props.get("spark_light")
	if is_instance_valid(sl):
		(sl as OmniLight3D).light_energy = 0.0 if randf() < 0.35 else randf_range(1.0, 3.2)


func _spawn_street_skirmish(anchor: Vector3, data: Dictionary) -> void:
	if bool(data.get("skirmish_spawned", false)):
		return
	data["skirmish_spawned"] = true
	_build_street_scene_props(anchor)
	var gy := _street_ground()
	if is_nan(gy):
		gy = _ground_y(anchor.x, anchor.z)
	var ix := anchor.x + 10.0
	var iz := anchor.z + 28.0  # intersection/T-junction end of street base
	data["intersection"] = Vector3(ix, gy, iz)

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
				"x": p.x, "y": gy + 0.1, "z": p.z,
				"callsign": "RGB-%d" % (i + 1),
			})

		# Allied AI: Officer Miller behind cruiser, two armed neighbors.
		npc_manager.spawn_actor({
			"type": "ally", "team": "player", "military": false,
			"x": anchor.x + 2.0, "y": gy + 0.1, "z": anchor.z + 8.0,
			"callsign": "OFFICER MILLER",
		})
		# House #3 Two-Story Colonial upstairs overwatch (simulated at ground+offset position).
		npc_manager.spawn_actor({
			"type": "ally", "team": "player", "military": false,
			"x": anchor.x + 12.0, "y": gy + 0.1, "z": anchor.z + 10.0,
			"callsign": "NEIGHBOR RIFLE",
		})
		# House #2 Brick Bungalow retaining wall.
		npc_manager.spawn_actor({
			"type": "ally", "team": "player", "military": false,
			"x": anchor.x - 8.0, "y": gy + 0.1, "z": anchor.z + 10.0,
			"callsign": "NEIGHBOR SHOTGUN",
		})

	set_objective("CLEAR THE RGB BLOCKING TEAM")
	say("OFFICER MILLER", "Armed hostiles out of a white cargo van! They're blocking the feeder roads!", 4.5)


func _update_street(delta: float, data: Dictionary) -> void:
	data["timer"] = float(data.get("timer", 0.0)) + delta
	var anchor: Vector3 = data.get("anchor", _scene_anchor())
	var stage := String(data.get("stage", "arm_up"))
	_update_street_props(delta, data)

	if stage == "arm_up":
		if bool(data.get("lockbox_open", false)):
			data["stage"] = "to_porch"
			return
		if player:
			var safe: Vector3 = data.get("safe_pos", anchor)
			var pp := Vector2(player.global_position.x, player.global_position.z)
			var sp := Vector2(safe.x, safe.z)
			var near := pp.distance_to(sp) < 2.9
			if near:
				set_objective("[F] OPEN THE LOCKBOX — M1911 .45 ACP")
				if Input.is_action_just_pressed("interact"):
					_open_lockbox(data)
					return
			# Safety fallback so the beat cannot soft-lock a headless/odd input run.
			if float(data["timer"]) > 25.0:
				_open_lockbox(data)
		return

	if stage == "to_porch":
		data["porch_t"] = float(data.get("porch_t", 0.0)) + delta
		if player:
			var door: Vector3 = data.get("door_pos", anchor)
			var pp2 := Vector2(player.global_position.x, player.global_position.z)
			var dp := Vector2(door.x, door.z)
			if pp2.distance_to(dp) < 1.6 or float(data["porch_t"]) > 20.0:
				_set_interior_mode(false)
				var exit_y := _street_ground()
				if is_nan(exit_y):
					exit_y = _ground_y(door.x, anchor.z - 4.2)
				_place_player(door.x, anchor.z - 4.2, 0.0, exit_y)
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
	var resumed := bool(data.get("resumed", false))
	_clear_mission_actors()
	data.clear()
	data["resumed"] = resumed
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
	if player:
		if player.has_method("set_campaign_sidearm"):
			player.set_campaign_sidearm(true)
		if player.has_method("_set_armed"):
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
	var resumed := bool(data.get("resumed", false))
	_clear_mission_actors()
	data.clear()
	data["resumed"] = resumed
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
		if player.has_method("set_campaign_sidearm"):
			player.set_campaign_sidearm(true)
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
	var resumed := bool(data.get("resumed", false))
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
