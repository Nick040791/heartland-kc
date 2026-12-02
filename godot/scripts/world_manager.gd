extends Node3D
const BFWorld = preload("res://scripts/bf_world.gd")
const ArenaWorld = preload("res://scripts/arena_world.gd")
## Unified map manager for the Missouri Riverfront and the Arena theatres.
## (Downtown KC and GTB were removed: they were too heavy to load.)

var active_map_id := "north_sea"
var active_world: Node3D = null

var bf_world: BFWorld = null
var arena_world: ArenaWorld = null


func switch_map(map_id: String) -> Node3D:
	active_map_id = map_id
	if bf_world and is_instance_valid(bf_world):
		bf_world.queue_free()
		bf_world = null
	if arena_world and is_instance_valid(arena_world):
		arena_world.queue_free()
		arena_world = null

	if map_id == "heartland":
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

	# Unknown map id: fall back to the default arena so the game always boots.
	return switch_map("north_sea")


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
