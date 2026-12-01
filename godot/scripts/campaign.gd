extends Node
## Campaign — Act I: HEARTLAND
##
## Port of the browser build's js/campaign.js. Scenes own their spawns,
## objectives and the story beat that advances them, and each scene entry
## records a checkpoint so death rewinds to the last beat rather than a
## generic spawn point.

signal objective_changed(title: String, detail: String)
signal subtitle(speaker: String, line: String)
signal banner(title: String, sub: String)

const ACT_LABEL := "ACT I — HEARTLAND"

## Real Downtown KC landmark names, resolved from the map dataset at runtime.
var world: Node3D
var player: CharacterBody3D

var active := false
var complete := false
var scene_index := 0
var scene_data: Dictionary = {}
var objective := ""
var checkpoints: Array = []

var _scenes: Array = []
var _subtitle_timer := 0.0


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
	go_to_scene(0)


func go_to_scene(index: int) -> void:
	if index < 0 or index >= _scenes.size():
		return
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
	for i in range(checkpoints.size()):
		if checkpoints[i]["id"] == id:
			checkpoints[i] = cp
			return
	checkpoints.append(cp)


func latest_checkpoint() -> Dictionary:
	return checkpoints[checkpoints.size() - 1] if checkpoints.size() > 0 else {}


func on_player_died() -> void:
	var cp := latest_checkpoint()
	if cp.is_empty():
		return
	# Rewind: restore the player to the beat and rebuild the scene staging.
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
	if scene_index < _scenes.size():
		_scenes[scene_index]["update"].call(delta, scene_data)


func say(speaker: String, line: String, seconds := 4.5) -> void:
	subtitle.emit(speaker, line)
	_subtitle_timer = seconds


func set_objective(text: String) -> void:
	objective = text
	objective_changed.emit("OBJECTIVE", text)


# ----------------------------------------------------------------- scenes ----
func _landmark(name: String) -> Vector3:
	if world and world.landmarks.has(name):
		var a: Dictionary = world.landmarks[name]
		return Vector3(float(a["x"]), 0.0, float(a["z"]))
	return Vector3.ZERO


func _enter_home(data: Dictionary) -> void:
	var station := _landmark("Union Station")
	data["home"] = Vector3(station.x + 40.0, 0.0, station.z - 70.0)
	if player:
		player.global_position = data["home"]
	set_objective("CHECK OUTSIDE")
	say("COLE BEANS", "Ten days of leave. Ten days of quiet.")
	data["stage"] = "intro"
	data["timer"] = 0.0


func _update_home(delta: float, data: Dictionary) -> void:
	data["timer"] = float(data.get("timer", 0.0)) + delta
	if data.get("stage", "") == "intro" and data["timer"] > 6.0:
		data["stage"] = "outside"
		banner.emit("POWER GRID DOWN", "EVERY LIGHT IN THE CITY JUST WENT OUT")
		set_objective("GET ARMED AND REACH THE INTERSECTION")


func _enter_intersection(data: Dictionary) -> void:
	var pl := _landmark("Power & Light")
	data["line"] = Vector3(pl.x, 0.0, pl.z + 40.0)
	if player:
		player.global_position = data["line"] + Vector3(-6.0, 0.0, 10.0)
	data["wave"] = 0
	data["timer"] = 0.0
	data["spawned"] = 0
	data["kills"] = 0
	set_objective("HOLD THE INTERSECTION — 0 / 8 INFILTRATORS")
	say("OFFICER MILLER", "Marines! On leave! What the hell are we looking at?!")


func _update_intersection(delta: float, data: Dictionary) -> void:
	data["timer"] = float(data.get("timer", 0.0)) + delta
	if float(data["timer"]) > 12.0 and int(data["wave"]) < 4:
		data["timer"] = 0.0
		data["wave"] = int(data["wave"]) + 1
		data["spawned"] = int(data["spawned"]) + 2
		set_objective("HOLD THE INTERSECTION — %d / 8 INFILTRATORS" % mini(8, int(data["spawned"])))


func _enter_gunbird(_data: Dictionary) -> void:
	set_objective("PICK UP THE RPG AND BRING DOWN THE GUNSHIP")
	say("RAY", "We can't hold against that bird! We're dry!")


func _update_gunbird(_delta: float, _data: Dictionary) -> void:
	pass


func _enter_marines(_data: Dictionary) -> void:
	set_objective("WAIT FOR THE RELIEF COLUMN")
	say("SSGT BROOKS", "Beans? Corporal Cole Beans?")


func _update_marines(delta: float, data: Dictionary) -> void:
	data["wait"] = float(data.get("wait", 0.0)) + delta
	if float(data["wait"]) > 10.0 and not complete:
		complete = true
		active = false
		banner.emit("ACT I COMPLETE", "NEXT OPERATION: EASTERN UKRAINE")
