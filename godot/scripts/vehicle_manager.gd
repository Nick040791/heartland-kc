extends Node3D
const Vehicle = preload("res://scripts/vehicle.gd")
# Oldest wrecks are evicted; live vehicles are never counted.
const MAX_WRECKS := 12
## Spawns and manages land, sea, and air vehicles across all maps.

var world_manager: Node = null
var projectiles: Node = null
var audio: Node = null

var vehicles: Array = []
var wrecks: Array = []
var _counter := 0


func clear_all() -> void:
	for v in vehicles:
		if is_instance_valid(v):
			if is_instance_valid(v.driver) and v.driver.has_method("leave_vehicle"):
				v.driver.leave_vehicle()
			elif is_instance_valid(v.driver) and v.driver.has_method("exit_vehicle"):
				v.driver.exit_vehicle()
			v.disembark_passengers()
			(v as Node).queue_free()
	vehicles.clear()
	wrecks.clear()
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
	v.destroyed.connect(_on_vehicle_destroyed)
	vehicles.append(v)
	return v


func _on_vehicle_destroyed(vehicle: Vehicle) -> void:
	if vehicle.is_queued_for_deletion():
		return
	# Prune externally freed or queued vehicles before enforcing FIFO order.
	for i in range(wrecks.size() - 1, -1, -1):
		if not is_instance_valid(wrecks[i]) or wrecks[i].is_queued_for_deletion():
			wrecks.remove_at(i)
	wrecks.append(vehicle)
	while wrecks.size() > MAX_WRECKS:
		var old: Vehicle = wrecks.pop_front()
		vehicles.erase(old)
		if is_instance_valid(old):
			# Safe during physics callbacks: destruction is deferred to frame end.
			old.visible = false
			old.set_physics_process(false)
			old.remove_from_group("vehicle")
			old.remove_from_group("damageable")
			old.queue_free()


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


func find_nearest(pos: Vector3, max_dist: float = 5.2, vacant_only: bool = false) -> Vehicle:
	var best: Vehicle = null
	var best_d := max_dist
	for v in vehicles:
		if not is_instance_valid(v) or not (v as Vehicle).alive or (vacant_only and is_instance_valid(v.driver)):
			continue
		var d := (v as Vehicle).global_position.distance_to(pos)
		if d < best_d:
			best_d = d
			best = v as Vehicle
	return best


func try_enter_nearest(player: Node) -> bool:
	if player == null or not (player is Node3D):
		return false
	var v := find_nearest((player as Node3D).global_position, 5.2, true)
	if v == null or is_instance_valid(v.driver):
		return false
	if v.team != "" and v.team != String(player.get("team")):
		return false
	if player.has_method("enter_vehicle"):
		player.enter_vehicle(v)
		return true
	return false


var _boarding_timer := 0.0

func _process(delta: float) -> void:
	_boarding_timer -= delta
	if _boarding_timer > 0.0 or not is_inside_tree():
		return
	_boarding_timer = 1.0
	# Occupancy is local-only; do not run autonomous boarding in network matches.
	var mp := get_parent().get_node_or_null("Multiplayer")
	if mp and bool(mp.get("is_active")):
		return
	for actor in get_tree().get_nodes_in_group("npc"):
		if not is_instance_valid(actor) or not actor.alive or actor.actor_type == "ped" or actor.active_vehicle != null or actor.insertion or actor.ai_state == "hold" or actor._vehicle_retry > 0.0:
			continue
		var v := find_nearest(actor.global_position, 7.0)
		if v == null:
			continue
		if is_instance_valid(v.driver):
			v.board_passenger(actor)
		elif v.kind in ["car", "suv", "police", "humvee", "armored", "tank"] and actor.military and actor.has_vehicle_objective and actor.global_position.distance_to(actor.target_pos) > 40.0 and (v.team == "" or v.team == actor.team):
			var player_near := false
			for p in get_tree().get_nodes_in_group("player_group"):
				if p.global_position.distance_to(v.global_position) < 25.0:
					player_near = true
			if not player_near:
				actor.board_vehicle(v, true)
