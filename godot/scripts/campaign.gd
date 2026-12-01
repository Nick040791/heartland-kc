extends Node
const WeaponsData = preload("res://scripts/weapons_data.gd")
const NPCActor = preload("res://scripts/npc_actor.gd")
## Campaign — Act I: HEARTLAND
##
## Full port of js/campaign.js + Act I mission staging in js/game.js:
## 4 scenes (Quiet Before the Static -> The Heartland Line -> Breaking the Assault ->
## Semper Fi), opening 5-shot cinematic, helicopter fast-rope insertion, militia
## squad, RPG-7 pickup & orbiting gunship, USMC relief column, and checkpoints.

signal objective_changed(title: String, detail: String)
signal subtitle(speaker: String, line: String)
signal banner(title: String, sub: String)

const ACT_LABEL := "ACT I — HEARTLAND"
const SAVE_PATH := "user://heartland_campaign.json"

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
var _insertion_flights: Array = []
var _rpg_pickup: Dictionary = {}
var _gunship: Dictionary = {}
var _mission_props: Array = []
var _advance_timer := -1.0
var _next_scene_idx := -1


func _ready() -> void:
	add_to_group("campaign")
	_scenes = [
		{"id": "home", "title": "QUIET BEFORE THE STATIC", "enter": _enter_home, "update": _update_home},
		{"id": "intersection", "title": "THE HEARTLAND LINE", "enter": _enter_intersection, "update": _update_intersection},
		{"id": "gunbird", "title": "BREAKING THE ASSAULT", "enter": _enter_gunbird, "update": _update_gunbird},
		{"id": "marines", "title": "SEMPER FI", "enter": _enter_marines, "update": _update_marines},
	]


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
	# Older saves did not include an act ID. Reject malformed or future saves.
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
	_update_insertion_flights(delta)
	_update_mission_markers(delta)
	_update_gunship(delta)
	if scene_index < _scenes.size():
		_scenes[scene_index]["update"].call(delta, scene_data)


func say(speaker: String, line: String, seconds: float = 4.5) -> void:
	subtitle.emit(speaker, line)
	_subtitle_timer = seconds


func set_objective(text: String) -> void:
	objective = text
	objective_changed.emit("OBJECTIVE", text)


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


func _clear_mission_actors() -> void:
	if npc_manager:
		npc_manager.clear_all()
	for f in _insertion_flights:
		if is_instance_valid(f.get("node")):
			(f["node"] as Node).queue_free()
		for r in f.get("ropes", []):
			if is_instance_valid(r):
				(r as Node).queue_free()
	_insertion_flights.clear()
	for k in ["group", "beam", "ring"]:
		if is_instance_valid(_rpg_pickup.get(k)):
			(_rpg_pickup[k] as Node).queue_free()
	_rpg_pickup.clear()
	if is_instance_valid(_gunship.get("node")):
		(_gunship["node"] as Node).queue_free()
	_gunship.clear()
	for p in _mission_props:
		if is_instance_valid(p):
			(p as Node).queue_free()
	_mission_props.clear()


# ----------------------------------------------------------------- scenes ----
func _landmark(lm_name: String) -> Vector3:
	if world and world.landmarks.has(lm_name):
		var a: Dictionary = world.landmarks[lm_name]
		return Vector3(float(a["x"]), 0.0, float(a["z"]))
	return Vector3.ZERO


func _enter_home(data: Dictionary) -> void:
	var station := _landmark("Union Station")
	var hx := station.x + 40.0
	var hz := station.z - 70.0
	data["home_x"] = hx
	data["home_z"] = hz
	data["home"] = Vector3(hx, 0.0, hz)
	if world and world.has_method("set_area_focus"):
		world.set_area_focus({"x": hx, "z": hz, "radius": 320.0})
	if world and world.has_method("build_neighbourhood"):
		world.build_neighbourhood(hx, hz, 62.0)
	if day_weather and day_weather.has_method("apply_world_settings"):
		day_weather.apply_world_settings({"startTimeMinutes": 8 * 60 + 10, "weatherMode": "CLEAR"})

	_place_player(hx, hz, PI)
	set_objective("CHECK OUTSIDE")
	say("COLE BEANS", "Ten days of leave. Ten days of quiet.")
	data["timer"] = 0.0
	data["drop_done"] = false
	data["reached"] = false

	if bool(data.get("resumed", false)):
		data["stage"] = "outside"
		data["drop_done"] = true
		if npc_manager:
			npc_manager.spawn_hostiles(3, hx + 26.0, hz - 18.0, true)
		_place_player(hx + 26.0, hz - 18.0, PI)
		if cinematic and cinematic.has_method("stop"):
			cinematic.stop()
		set_objective("GET ARMED AND REACH THE INTERSECTION")
		return

	data["stage"] = "cinematic"
	if cinematic == null or DisplayServer.get_name() == "headless":
		# In headless tests, skip camera animation and immediately stage the drop.
		data["stage"] = "outside"
		data["drop_done"] = true
		if npc_manager:
			npc_manager.spawn_hostiles(3, hx + 26.0, hz - 18.0, true)
		return

	var gy := _ground_y(hx, hz)
	var shots := [
		{
			"from": Vector3(hx + 62.0, gy + 26.0, hz + 74.0),
			"to": Vector3(hx + 40.0, gy + 20.0, hz + 50.0),
			"from_look": Vector3(hx, gy + 6.0, hz),
			"to_look": Vector3(hx, gy + 5.0, hz),
			"duration": 4.0,
			"step": 0,
		},
		{
			"from": Vector3(hx - 16.0, gy + 2.2, hz + 18.0),
			"to": Vector3(hx - 10.0, gy + 2.6, hz + 10.0),
			"from_look": Vector3(hx + 40.0, gy + 4.0, hz - 40.0),
			"to_look": Vector3(hx + 40.0, gy + 6.0, hz - 46.0),
			"duration": 3.8,
			"step": 1,
		},
		{
			"from": Vector3(hx - 4.0, gy + 4.0, hz + 12.0),
			"to": Vector3(hx - 2.0, gy + 4.4, hz + 10.0),
			"from_look": Vector3(hx + 90.0, gy + 52.0, hz - 70.0),
			"to_look": Vector3(hx + 60.0, gy + 30.0, hz - 60.0),
			"duration": 4.0,
			"step": 2,
		},
		{
			"from": Vector3(hx + 16.0, gy + 5.0, hz - 2.0),
			"to": Vector3(hx + 20.0, gy + 4.0, hz - 6.0),
			"from_look": Vector3(hx + 26.0, gy + 8.0, hz - 18.0),
			"to_look": Vector3(hx + 26.0, gy + 0.5, hz - 18.0),
			"duration": 3.6,
			"step": 3,
		},
		{
			"from": Vector3(hx + 6.0, gy + 3.2, hz + 8.0),
			"to": Vector3(hx + 10.0, gy + 3.6, hz + 12.0),
			"from_look": Vector3(hx, gy + 1.6, hz),
			"to_look": Vector3(hx, gy + 1.6, hz - 4.0),
			"duration": 3.2,
			"step": 4,
		},
	]
	scene_data["shots"] = shots
	_play_shot_chain(shots, 0)


func _on_cinematic_step(step: int) -> void:
	var hx := float(scene_data.get("home_x", 0.0))
	var hz := float(scene_data.get("home_z", 0.0))
	if step == 1:
		banner.emit("POWER GRID DOWN", "EVERY LIGHT IN THE CITY JUST WENT OUT")
		say("", "The television dies. Every light in the house snaps off.", 4.0)
		if day_weather and day_weather.has_method("apply_world_settings"):
			day_weather.apply_world_settings({"startTimeMinutes": 21 * 60 + 30})
	elif step == 2:
		say("COLE BEANS", "Those aren't ours.", 4.0)
	elif step == 3:
		_spawn_insertion_flight(hx + 26.0, hz - 18.0, 3, scene_data)
	elif step == 4:
		set_objective("GET ARMED [U] AND REACH THE INTERSECTION")
		say("COLE BEANS", "Get your sidearm. Move.", 3.5)
		scene_data["stage"] = "outside"
		if cinematic and cinematic.has_method("stop"):
			cinematic.stop()


func _play_shot_chain(shots: Array, idx: int) -> void:
	if idx >= shots.size() or not active:
		return
	var s: Dictionary = shots[idx].duplicate()
	var step_idx := int(s.get("step", idx))
	s["on_done"] = func():
		_on_cinematic_step(step_idx)
		if idx + 1 < shots.size():
			_play_shot_chain(shots, idx + 1)
	cinematic.play_shot(s)


func _update_home(delta: float, data: Dictionary) -> void:
	data["timer"] = float(data.get("timer", 0.0)) + delta
	if String(data.get("stage", "")) != "outside":
		return
	if not bool(data.get("reached", false)) and player:
		var drop_p := Vector2(float(data.get("home_x", 0.0)) + 26.0, float(data.get("home_z", 0.0)) - 18.0)
		var pp := Vector2(player.global_position.x, player.global_position.z)
		if pp.distance_to(drop_p) < 9.0:
			data["reached"] = true
			data["stage"] = "contact"
			_schedule_advance(1, 1.2)


func _enter_intersection(data: Dictionary) -> void:
	var pl := _landmark("Power & Light")
	var lx := pl.x
	var lz := pl.z + 40.0
	data["line_x"] = lx
	data["line_z"] = lz
	data["line"] = Vector3(lx, 0.0, lz)
	if world and world.has_method("set_area_focus"):
		world.set_area_focus({"x": lx, "z": lz, "radius": 480.0})
	_place_player(lx - 6.0, lz + 10.0, -PI * 0.5)
	if npc_manager:
		npc_manager.clear_hostiles()
		npc_manager.clear_allies()
		# Civilian militia volunteers holding rifles!
		npc_manager.spawn_allies_near(lx, lz, 3, true)
	data["wave"] = 0
	data["timer"] = 2.5
	data["spawned"] = 0
	data["kills"] = 0
	data["stage"] = "fighting"
	set_objective("HOLD THE INTERSECTION — 0 / 8 INFILTRATORS")
	say("OFFICER MILLER", "Marines! On leave! What the hell are we looking at?!")


func _update_intersection(delta: float, data: Dictionary) -> void:
	if String(data.get("stage", "")) != "fighting":
		return
	data["timer"] = float(data.get("timer", 0.0)) - delta
	var lx := float(data.get("line_x", 0.0))
	var lz := float(data.get("line_z", 0.0))
	if float(data["timer"]) <= 0.0 and int(data["wave"]) < 4:
		data["timer"] = 12.0
		data["wave"] = int(data["wave"]) + 1
		var side := -70.0 if randf() < 0.5 else 70.0
		if npc_manager:
			npc_manager.spawn_hostiles(2, lx + side, lz + 30.0, true)
		data["spawned"] = int(data["spawned"]) + 2
	var alive: int = npc_manager.count_hostiles() if npc_manager else 0
	var killed := maxi(0, int(data["spawned"]) - alive)
	if killed > int(data["kills"]):
		data["kills"] = killed
		set_objective("HOLD THE INTERSECTION — %d / 8 INFILTRATORS" % mini(8, killed))
	if int(data["wave"]) >= 4 and alive == 0 and int(data["spawned"]) >= 8:
		data["stage"] = "clear"
		set_objective("INTERSECTION HELD")
		_schedule_advance(2, 1.2)


func _enter_gunbird(data: Dictionary) -> void:
	data["stage"] = "armed"
	set_objective("PICK UP THE RPG AND BRING DOWN THE GUNSHIP")
	say("RAY", "We can't hold against that bird! We're dry!")
	_spawn_rpg_pickup(float(data.get("line_x", 0.0)) + 10.0, float(data.get("line_z", 0.0)) - 6.0)


func _update_gunbird(_delta: float, data: Dictionary) -> void:
	var st := String(data.get("stage", ""))
	if st == "armed" and player:
		if not _rpg_pickup.is_empty() and not bool(_rpg_pickup.get("taken", false)):
			var pp := Vector2(player.global_position.x, player.global_position.z)
			var rp := Vector2(float(_rpg_pickup["x"]), float(_rpg_pickup["z"]))
			if pp.distance_to(rp) < 2.8:
				_rpg_pickup["taken"] = true
				for k in ["group", "beam", "ring"]:
					if is_instance_valid(_rpg_pickup.get(k)):
						(_rpg_pickup[k] as Node).queue_free()
				player.unlock_rpg()
				banner.emit("WEAPON", "RPG-7 ACQUIRED")
				_spawn_gunship(float(data.get("line_x", 0.0)) + 120.0, float(data.get("line_z", 0.0)) - 120.0)
				data["stage"] = "flying"
				set_objective("DESTROY THE GUNSHIP")
				say("LCPL DIAZ", "Beans! Launcher — twelve o'clock!")
	elif st == "flying":
		if _gunship.is_empty() or not bool(_gunship.get("alive", false)):
			data["stage"] = "done"
			banner.emit("GUNSHIP DOWN", "THE REMAINING INFILTRATORS ARE BREAKING CONTACT")
			say("RAY", "Welcome home, Marine.")
			if npc_manager:
				npc_manager.clear_hostiles()
			_schedule_advance(3, 1.5)


func _enter_marines(data: Dictionary) -> void:
	data["wait"] = 0.0
	data["beat"] = 0
	set_objective("WAIT FOR THE RELIEF COLUMN")
	say("SSGT BROOKS", "Beans? Corporal Cole Beans?")
	_spawn_relief_column(float(data.get("line_x", 0.0)), float(data.get("line_z", 0.0)) + 80.0)


func _update_marines(delta: float, data: Dictionary) -> void:
	data["wait"] = float(data.get("wait", 0.0)) + delta
	var w := float(data["wait"])
	var beat := int(data.get("beat", 0))
	if w > 3.0 and beat == 0:
		data["beat"] = 1
		say("SSGT BROOKS", "Your leave's officially canceled, Corporal. You in?")
	elif w > 6.5 and beat == 1:
		data["beat"] = 2
		say("COLE BEANS", "Lead the way, Staff Sergeant.")
	elif w > 10.0 and not complete:
		complete = true
		active = false
		banner.emit("ACT I COMPLETE", "NEXT OPERATION: EASTERN UKRAINE")


func _schedule_advance(next_idx: int, delay: float) -> void:
	_next_scene_idx = next_idx
	_advance_timer = delay


# --------------------------------------------------- helicopter insertion ----
func _spawn_insertion_flight(tx: float, tz: float, count: int, data: Dictionary) -> void:
	var ang := PI * 0.75
	var sx := tx + cos(ang) * 160.0
	var sz := tz + sin(ang) * 160.0
	var y := _ground_y(tx, tz) + 34.0

	var heli := _build_heli_visual(0x191c20)
	heli["node"].position = Vector3(sx, y, sz)
	add_child(heli["node"])

	var roster: Array = []
	for i in range(count):
		var a := (float(i) / maxf(1.0, float(count))) * TAU
		var r := 6.0 + float(i % 3) * 2.2
		var ax := tx + cos(a) * r
		var az := tz + sin(a) * r
		if npc_manager:
			var act = npc_manager.spawn_actor({
				"type": "thug", "team": "enemy", "military": true,
				"x": ax, "y": y - 1.4, "z": az, "callsign": "KPASOF-%d" % (i + 1),
			})
			act.ai_state = "hold"
			act.insertion = true
			act.visible = false
			roster.append({
				"actor": act, "tx": ax, "tz": az,
				"delay": 0.35 + float(i) * 0.22,
				"dropped": false, "landed": false,
				"to_y": _ground_y(ax, az) + 0.14,
			})

	_insertion_flights.append({
		"node": heli["node"], "rotor": heli["rotor"], "tail": heli["tail"],
		"tx": tx, "tz": tz, "alt": 34.0, "speed": 18.0, "phase": 0.0,
		"state": "approach", "hold": 0.0, "drop_y": y,
		"roster": roster, "ropes": [], "data": data,
	})


func _update_insertion_flights(dt: float) -> void:
	for i in range(_insertion_flights.size() - 1, -1, -1):
		var f: Dictionary = _insertion_flights[i]
		f["phase"] = float(f["phase"]) + dt
		var ph := float(f["phase"])
		if is_instance_valid(f["rotor"]):
			(f["rotor"] as Node3D).rotation.y = ph * 26.0
		if is_instance_valid(f["tail"]):
			(f["tail"] as Node3D).rotation.x = ph * 40.0
		var n: Node3D = f["node"]
		var st := String(f["state"])
		if st == "approach":
			var dx := float(f["tx"]) - n.position.x
			var dz := float(f["tz"]) - n.position.z
			var dist := Vector2(dx, dz).length()
			n.rotation.y = atan2(-dx, -dz)
			if dist > 0.01:
				var step := minf(dist, float(f["speed"]) * dt)
				n.position.x += (dx / dist) * step
				n.position.z += (dz / dist) * step
			n.position.y = _ground_y(n.position.x, n.position.z) + float(f["alt"])
			if dist < 12.0 or ph > 20.0:
				f["state"] = "hover"
				f["drop_y"] = n.position.y
				for entry in f["roster"]:
					var r_mesh := MeshInstance3D.new()
					var cyl := CylinderMesh.new()
					cyl.top_radius = 0.035
					cyl.bottom_radius = 0.035
					var top := n.position.y - 1.2
					var bot := float(entry["to_y"])
					cyl.height = maxf(0.2, top - bot)
					r_mesh.mesh = cyl
					r_mesh.position = Vector3(float(entry["tx"]), (top + bot) * 0.5, float(entry["tz"]))
					add_child(r_mesh)
					entry["rope"] = r_mesh
					f["ropes"].append(r_mesh)
		elif st == "hover":
			f["hold"] = float(f["hold"]) + dt
			var hold := float(f["hold"])
			var all_down := true
			for entry in f["roster"]:
				var act = entry["actor"]
				if not is_instance_valid(act):
					continue
				if not bool(entry["dropped"]):
					if hold < float(entry["delay"]):
						all_down = false
						continue
					entry["dropped"] = true
					act.visible = true
					act.global_position = Vector3(float(entry["tx"]), n.position.y - 1.4, float(entry["tz"]))
				if not bool(entry["landed"]):
					all_down = false
					act.global_position.y = maxf(float(entry["to_y"]), act.global_position.y - 11.0 * dt)
					if act.global_position.y <= float(entry["to_y"]) + 0.02:
						entry["landed"] = true
						act.insertion = false
						act.ai_state = "patrol"
						if is_instance_valid(entry.get("rope")):
							(entry["rope"] as Node).queue_free()
			if all_down and hold > 2.5:
				f["state"] = "depart"
				f["data"]["drop_done"] = true
		elif st == "depart":
			n.position.y += dt * 16.0
			n.position.x -= sin(n.rotation.y) * dt * 26.0
			n.position.z -= cos(n.rotation.y) * dt * 26.0
			if n.position.y > float(f["drop_y"]) + 150.0:
				n.queue_free()
				_insertion_flights.remove_at(i)


# ----------------------------------------------------------- RPG & gunship ----
func _spawn_rpg_pickup(x: float, z: float) -> void:
	var y := _ground_y(x, z)
	var grp := Node3D.new()
	grp.position = Vector3(x, y + 0.45, z)
	var tube := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.075
	cm.bottom_radius = 0.075
	cm.height = 1.15
	tube.mesh = cm
	tube.rotation.z = PI * 0.5
	grp.add_child(tube)
	add_child(grp)

	var beam_mat := StandardMaterial3D.new()
	beam_mat.albedo_color = WeaponsData.hex(0xffb13b, 0.22)
	beam_mat.emission_enabled = true
	beam_mat.emission = WeaponsData.hex(0xffb13b)
	beam_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	beam_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	var beam := MeshInstance3D.new()
	var bmesh := CylinderMesh.new()
	bmesh.top_radius = 0.9
	bmesh.bottom_radius = 1.3
	bmesh.height = 18.0
	beam.mesh = bmesh
	beam.material_override = beam_mat
	beam.position = Vector3(x, y + 9.0, z)
	add_child(beam)

	var ring := MeshInstance3D.new()
	var tor := TorusMesh.new()
	tor.inner_radius = 1.6
	tor.outer_radius = 2.1
	ring.mesh = tor
	ring.material_override = beam_mat
	ring.position = Vector3(x, y + 0.14, z)
	add_child(ring)

	_rpg_pickup = {"group": grp, "beam": beam, "ring": ring, "x": x, "z": z, "taken": false}


func _update_mission_markers(dt: float) -> void:
	if _rpg_pickup.is_empty() or bool(_rpg_pickup.get("taken", false)):
		return
	if is_instance_valid(_rpg_pickup.get("ring")):
		(_rpg_pickup["ring"] as Node3D).rotation.y += dt * 1.4
	if is_instance_valid(_rpg_pickup.get("group")):
		(_rpg_pickup["group"] as Node3D).rotation.y += dt * 1.2


func _spawn_gunship(x: float, z: float) -> void:
	var h := _build_heli_visual(0x1d2026)
	var y := maxf(28.0, _ground_y(x, z) + 34.0)
	h["node"].position = Vector3(x, y, z)
	add_child(h["node"])
	_gunship = {
		"node": h["node"], "rotor": h["rotor"], "tail": h["tail"],
		"x": x, "y": y, "z": z, "radius": 26.0, "angle": atan2(z, x),
		"hp": 3, "alive": true, "phase": 0.0,
	}


func _update_gunship(dt: float) -> void:
	if _gunship.is_empty() or not bool(_gunship.get("alive", false)):
		return
	_gunship["phase"] = float(_gunship["phase"]) + dt
	_gunship["angle"] = float(_gunship["angle"]) + dt * 0.32
	var a := float(_gunship["angle"])
	var ph := float(_gunship["phase"])
	var cx := float(_gunship["x"]) + cos(a) * float(_gunship["radius"])
	var cz := float(_gunship["z"]) + sin(a) * float(_gunship["radius"])
	var cy := float(_gunship["y"]) + sin(ph * 1.7) * 2.2
	var n: Node3D = _gunship["node"]
	n.position = Vector3(cx, cy, cz)
	n.rotation.y = atan2(sin(a), -cos(a))
	if is_instance_valid(_gunship["rotor"]):
		(_gunship["rotor"] as Node3D).rotation.y = ph * 26.0
	if is_instance_valid(_gunship["tail"]):
		(_gunship["tail"] as Node3D).rotation.x = ph * 40.0


func check_gunship_rocket_hit(pos: Vector3) -> bool:
	if _gunship.is_empty() or not bool(_gunship.get("alive", false)):
		return false
	var n: Node3D = _gunship["node"]
	if n.global_position.distance_to(pos) < 9.5:
		_gunship["hp"] = int(_gunship["hp"]) - 1
		if int(_gunship["hp"]) <= 0:
			_gunship["alive"] = false
			n.queue_free()
			banner.emit("GUNSHIP DOWN", "THE ASSAULT BREAKS")
		return true
	return false


func _spawn_relief_column(x: float, z: float) -> void:
	if vehicle_manager and vehicle_manager.has_method("spawn_vehicle"):
		for spot in [
			{"x": x + 14.0, "z": z + 30.0, "heading": PI, "style": "humvee", "color": 0x3d4a35},
			{"x": x + 4.0, "z": z + 44.0, "heading": PI, "style": "humvee", "color": 0x3d4a35},
			{"x": x + 24.0, "z": z + 44.0, "heading": PI, "style": "humvee", "color": 0x3d4a35},
		]:
			var v: Node = vehicle_manager.spawn_vehicle(spot)
			_mission_props.append(v)
	if npc_manager:
		for i in range(4):
			npc_manager.spawn_actor({
				"type": "ally", "team": "player", "military": true,
				"x": x + 10.0 + float(i) * 3.0, "z": z + 24.0 - float(i) * 2.0,
				"callsign": "USMC-%d" % (i + 1),
			})


func _build_heli_visual(col_hex: int) -> Dictionary:
	var root := Node3D.new()
	var mat := StandardMaterial3D.new()
	mat.albedo_color = WeaponsData.hex(col_hex)
	var dark := StandardMaterial3D.new()
	dark.albedo_color = WeaponsData.hex(0x14161b)
	var body := MeshInstance3D.new()
	var bmesh := BoxMesh.new()
	bmesh.size = Vector3(1.85, 1.38, 4.1)
	body.mesh = bmesh
	body.material_override = mat
	body.position.y = 1.22
	root.add_child(body)

	var tail_b := MeshInstance3D.new()
	var tmesh := CylinderMesh.new()
	tmesh.top_radius = 0.22
	tmesh.bottom_radius = 0.48
	tmesh.height = 3.8
	tail_b.mesh = tmesh
	tail_b.material_override = mat
	tail_b.rotation.x = PI * 0.5
	tail_b.position = Vector3(0, 1.22, 3.65)
	root.add_child(tail_b)

	var rotor_hub := Node3D.new()
	rotor_hub.position = Vector3(0, 2.66, 0)
	root.add_child(rotor_hub)
	for sz in [Vector3(9.2, 0.06, 0.28), Vector3(0.28, 0.06, 9.2)]:
		var blade := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = sz
		blade.mesh = bm
		blade.material_override = dark
		rotor_hub.add_child(blade)

	var tail_r := MeshInstance3D.new()
	var trm := BoxMesh.new()
	trm.size = Vector3(0.08, 1.55, 0.18)
	tail_r.mesh = trm
	tail_r.material_override = dark
	tail_r.position = Vector3(0.28, 1.85, 5.45)
	root.add_child(tail_r)
	return {"node": root, "rotor": rotor_hub, "tail": tail_r}
