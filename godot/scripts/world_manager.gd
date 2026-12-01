extends Node3D
const BFWorld = preload("res://scripts/bf_world.gd")
const ArenaWorld = preload("res://scripts/arena_world.gd")
## Unified map manager for Downtown KC, Missouri Riverfront, and 6 Arena theatres.

var active_map_id := "kc_downtown"
var active_world: Node3D = null

var kc_world: Node3D = null
var bf_world: BFWorld = null
var arena_world: ArenaWorld = null


func register_kc_world(kc: Node3D) -> void:
	kc_world = kc
	active_world = kc
	active_map_id = "kc_downtown"


func switch_map(map_id: String) -> Node3D:
	active_map_id = map_id
	if kc_world:
		kc_world.visible = false
		kc_world.process_mode = Node.PROCESS_MODE_DISABLED
	if bf_world and is_instance_valid(bf_world):
		bf_world.queue_free()
		bf_world = null
	if arena_world and is_instance_valid(arena_world):
		arena_world.queue_free()
		arena_world = null

	if map_id == "kc_downtown" or map_id == "gtb":
		if kc_world:
			kc_world.visible = true
			kc_world.process_mode = Node.PROCESS_MODE_INHERIT
			kc_world.set_area_focus(null)
			if map_id == "gtb" and kc_world.has_method("build_mp_zones"):
				kc_world.build_mp_zones()
			elif kc_world.has_method("clear_mp_zones"):
				kc_world.clear_mp_zones()
			active_world = kc_world
			return kc_world
	elif map_id == "heartland":
		bf_world = BFWorld.new()
		bf_world.name = "BFWorld"
		add_child(bf_world)
		bf_world.build()
		active_world = bf_world
		return bf_world
	else:
		arena_world = ArenaWorld.new()
		arena_world.name = "ArenaWorld"
		add_child(arena_world)
		if arena_world.build_map(map_id):
			active_world = arena_world
			return arena_world

	active_world = kc_world
	return active_world


func get_terrain_height(x: float, z: float) -> float:
	if active_world and active_world.has_method("get_terrain_height"):
		return float(active_world.get_terrain_height(x, z))
	return 0.0


func update_world(dt: float) -> void:
	if active_world and active_world.has_method("update_world"):
		active_world.update_world(dt)


func update_streaming(px: float, pz: float, focus = null) -> void:
	if active_world and active_world.has_method("update_streaming"):
		active_world.update_streaming(px, pz, focus)
