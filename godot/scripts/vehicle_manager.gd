extends Node3D
const Vehicle = preload("res://scripts/vehicle.gd")
## Spawns and manages land, sea, and air vehicles across all maps.

var world_manager: Node = null
var projectiles: Node = null
var audio: Node = null

var vehicles: Array = []
var _counter := 0


func clear_all() -> void:
	for v in vehicles:
		if is_instance_valid(v):
			(v as Node).queue_free()
	vehicles.clear()
	_counter = 0


func spawn_vehicle(opts: Dictionary) -> Vehicle:
	var v := Vehicle.new()
	_counter += 1
	var k := String(opts.get("type", opts.get("style", "car")))
	v.name = "Vehicle_%s_%d" % [k, _counter]
	var x := float(opts.get("x", 0.0))
	var z := float(opts.get("z", 0.0))
	var gy := 0.0
	if world_manager and world_manager.has_method("get_terrain_height"):
		gy = float(world_manager.get_terrain_height(x, z))
	if k == "boat":
		gy = maxf(-0.15, gy)
	v.position = Vector3(x, gy + 0.35, z)
	v.rotation.y = float(opts.get("heading", 0.0))
	add_child(v)

	var full := opts.duplicate(true)
	full["world_manager"] = world_manager
	full["projectiles"] = projectiles
	full["audio"] = audio
	v.setup(full)
	vehicles.append(v)
	return v


func spawn_from_world(w: Node) -> void:
	clear_all()
	if w == null:
		return
	var parked: Array = w.get("parked_spots") if w.get("parked_spots") != null else []
	for spot in parked:
		spawn_vehicle(spot)
	var vspots: Array = w.get("vehicle_spots") if w.get("vehicle_spots") != null else []
	for spot in vspots:
		spawn_vehicle(spot)


func find_nearest(pos: Vector3, max_dist: float = 5.2) -> Vehicle:
	var best: Vehicle = null
	var best_d := max_dist
	for v in vehicles:
		if not is_instance_valid(v) or not (v as Vehicle).alive:
			continue
		var d := (v as Vehicle).global_position.distance_to(pos)
		if d < best_d:
			best_d = d
			best = v as Vehicle
	return best


func try_enter_nearest(player: Node) -> bool:
	if player == null or not (player is Node3D):
		return false
	var v := find_nearest((player as Node3D).global_position)
	if v == null:
		return false
	if player.has_method("enter_vehicle"):
		player.enter_vehicle(v)
		return true
	return false
