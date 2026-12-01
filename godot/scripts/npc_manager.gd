extends Node3D
const NPCActor = preload("res://scripts/npc_actor.gd")
const CharacterRig = preload("res://scripts/character_rig.gd")
## Spawns and manages all allies, hostile infiltrators, cops, thugs, and civilians.

signal actor_killed(actor)

var world_manager: Node = null
var projectiles: Node = null
var audio: Node = null

var allies: Array = []
var hostiles: Array = []
var peds: Array = []
var corpses: Array = []

const ALLY_NAMES := ["LCPL DIAZ", "RAY", "MILLER", "CPL HAYES", "PFC VANCE", "SGT COLE"]
const HOSTILE_TAGS := ["KPASOF-1", "KPASOF-2", "KPASOF-3", "KPASOF-4", "KPASOF-5", "KPASOF-6", "KPASOF-7", "KPASOF-8"]


func _ground_y(x: float, z: float) -> float:
	if world_manager and world_manager.has_method("get_terrain_height"):
		return float(world_manager.get_terrain_height(x, z))
	return 0.0


func spawn_actor(opts: Dictionary) -> NPCActor:
	var a := NPCActor.new()
	var x := float(opts.get("x", 0.0))
	var z := float(opts.get("z", 0.0))
	var y := float(opts.get("y", _ground_y(x, z) + 0.08))
	a.position = Vector3(x, y, z)
	add_child(a)
	var full_opts := opts.duplicate(true)
	full_opts["projectiles"] = projectiles
	full_opts["audio"] = audio
	full_opts["world_manager"] = world_manager
	a.setup(full_opts)
	a.died.connect(_on_actor_died)
	if a.actor_type == "ally":
		allies.append(a)
	elif a.actor_type == "ped":
		peds.append(a)
	else:
		hostiles.append(a)
	return a


func spawn_allies_near(x: float, z: float, count: int = 3, militia: bool = true) -> Array:
	var spawned: Array = []
	for i in range(count):
		var ang := (float(i) / maxf(1.0, float(count))) * TAU
		var r := 5.0 + float(i) * 2.2
		var px := x + cos(ang) * r
		var pz := z + sin(ang) * r
		var a := spawn_actor({
			"type": "ally",
			"team": "player",
			"military": not militia,
			"militia": militia,
			"x": px, "z": pz,
			"callsign": ALLY_NAMES[i % ALLY_NAMES.size()],
			"weaponSlot": CharacterRig.SLOT_RIFLE,
		})
		spawned.append(a)
	return spawned


func spawn_hostiles(count: int, x: float, z: float, military: bool = true, doctrine: String = "pla") -> Array:
	var spawned: Array = []
	for i in range(count):
		var ang := randf_range(0.0, TAU)
		var r := randf_range(6.0, 14.0)
		var px := x + cos(ang) * r
		var pz := z + sin(ang) * r
		var a := spawn_actor({
			"type": "thug",
			"team": "enemy",
			"military": military,
			"doctrine": doctrine,
			"militaryPattern": "urban" if i % 2 == 0 else "desert",
			"x": px, "z": pz,
			"callsign": HOSTILE_TAGS[i % HOSTILE_TAGS.size()] if military else "",
			"weaponSlot": CharacterRig.SLOT_AK if military else CharacterRig.SLOT_PISTOL,
		})
		spawned.append(a)
	return spawned


func spawn_cops(count: int, x: float, z: float) -> Array:
	var spawned: Array = []
	for i in range(count):
		var ang := randf_range(0.0, TAU)
		var a := spawn_actor({
			"type": "cop",
			"team": "enemy",
			"military": false,
			"x": x + cos(ang) * 14.0,
			"z": z + sin(ang) * 14.0,
			"callsign": "KCPD",
			"weaponSlot": CharacterRig.SLOT_PISTOL,
		})
		spawned.append(a)
	return spawned


func spawn_peds_from_world(spots: Array, max_count: int = 24) -> void:
	clear_peds()
	if spots.is_empty():
		return
	var n := mini(max_count, spots.size())
	for i in range(n):
		var sp: Dictionary = spots[(i * 3) % spots.size()]
		spawn_actor({
			"type": "ped",
			"team": "neutral",
			"military": false,
			"x": float(sp["x"]),
			"z": float(sp["z"]),
		})


func scare_peds(at: Vector3, radius: float = 26.0) -> void:
	for p in peds:
		if is_instance_valid(p) and (p as NPCActor).alive:
			if (p as NPCActor).global_position.distance_to(at) <= radius:
				(p as NPCActor).scare(at)


func count_hostiles() -> int:
	var c := 0
	for h in hostiles:
		if is_instance_valid(h) and (h as NPCActor).alive:
			c += 1
	return c


func count_allies() -> int:
	var c := 0
	for a in allies:
		if is_instance_valid(a) and (a as NPCActor).alive:
			c += 1
	return c


func clear_allies() -> void:
	for a in allies:
		if is_instance_valid(a):
			if a.active_vehicle != null:
				a.leave_vehicle()
			(a as Node).queue_free()
	allies.clear()


func clear_hostiles() -> void:
	for h in hostiles:
		if is_instance_valid(h):
			if h.active_vehicle != null:
				h.leave_vehicle()
			(h as Node).queue_free()
	hostiles.clear()


func clear_peds() -> void:
	for p in peds:
		if is_instance_valid(p):
			(p as Node).queue_free()
	peds.clear()


func clear_all() -> void:
	for corpse in corpses:
		if is_instance_valid(corpse):
			corpse.queue_free()
	corpses.clear()
	clear_allies()
	clear_hostiles()
	clear_peds()


func _on_actor_died(actor: NPCActor) -> void:
	corpses.append(actor)
	actor_killed.emit(actor)
	allies.erase(actor)
	hostiles.erase(actor)
	peds.erase(actor)
