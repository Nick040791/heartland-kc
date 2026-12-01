extends SceneTree
const City = preload("res://scripts/kc_world.gd")
const Projectiles = preload("res://scripts/projectiles.gd")
const Vehicle = preload("res://scripts/vehicle.gd")

func ray(a: Vector3, b: Vector3) -> Dictionary:
	var q := PhysicsRayQueryParameters3D.create(a, b)
	q.collision_mask = 1
	return root.world_3d.direct_space_state.intersect_ray(q)

func _init() -> void:
	var city := City.new()
	root.add_child(city)
	city.buildings = [
		{"x": 0.0, "z": 0.0, "f": 0.0, "w": 10.0, "d": 10.0, "h": 20.0},
		{"x": 30.0, "z": 0.0, "f": 0.0, "w": 10.0, "d": 10.0, "h": 20.0},
	]
	city._build_buildings()
	var projectiles := Projectiles.new()
	root.add_child(projectiles)
	await physics_frame
	await physics_frame
	var records: Array = city._building_chunks[0]["records"]
	var first: Dictionary = records[0]
	var second: Dictionary = records[1]
	assert(not ray(Vector3(-20, 15, 0), Vector3(20, 15, 0)).is_empty())
	city.process_mode = Node.PROCESS_MODE_DISABLED
	projectiles._detonate(Vector3(-5, 15, 0), 2.0, 200.0, null, "player")
	assert(first["stage"] == 0, "inactive map must not be damaged")
	city.process_mode = Node.PROCESS_MODE_INHERIT
	projectiles._detonate(Vector3(-5, 15, 0), 2.0, 200.0, null, "player")
	assert(first["stage"] == 1 and second["stage"] == 0)
	# Godot 4.0 headless dummy renderer returns identity for MultiMesh reads.
	if DisplayServer.get_name() != "headless":
		assert(is_equal_approx(first["facade"].get_instance_transform(first["instance"]).basis.y.length(), 10.0))
		assert(is_equal_approx(first["roof"].get_instance_transform(first["roof_index"]).origin.y, 10.12))
	await physics_frame
	await physics_frame
	assert(ray(Vector3(-20, 15, 0), Vector3(20, 15, 0)).is_empty(), "upper collision removed")
	assert(not ray(Vector3(-20, 5, 0), Vector3(20, 5, 0)).is_empty(), "lower collision remains")
	var chunk: Node3D = first["chunk"]
	city.view_distance = 1.0
	city.update_streaming(10000, 10000)
	assert(not chunk.visible)
	city._debris_pool._process(0.01)
	for item in city._debris_pool.pieces:
		if float(item["life"]) > 0.0: assert(not item["node"].visible)
	city.update_streaming(110, 110)
	assert(chunk.visible and first["stage"] == 1)
	projectiles._detonate(Vector3(-5, 5, 0), 2.0, 200.0, null, "player")
	projectiles._detonate(Vector3(-5, 5, 0), 2.0, 200.0, null, "player")
	assert(first["stage"] == 2 and second["stage"] == 0)
	if DisplayServer.get_name() != "headless":
		assert(first["facade"].get_instance_transform(first["instance"]).basis.x.length() == 0.0)
		assert(first["roof"].get_instance_transform(first["roof_index"]).basis.x.length() == 0.0)
	await physics_frame
	await physics_frame
	assert(ray(Vector3(-20, 5, 0), Vector3(20, 5, 0)).is_empty(), "destroyed building collision removed")
	# A heavy projectile hits a different stable instance of the same chunk.
	projectiles.spawn_bullet({"origin": Vector3(20, 5, 0), "dir": Vector3.RIGHT, "weapon": {"velocity": 400.0, "range": 100.0, "damage": 36.0, "building_damage": 200.0}})
	projectiles._step_bullets(0.05)
	assert(second["stage"] == 1 and first["stage"] == 2, "heavy bullet identity")
	city._damage_building(second, 200.0, Vector3(25, 5, 0))
	await physics_frame
	await physics_frame
	assert(second["stage"] == 2 and second["shape"].disabled, "same-frame updates use latest state")
	assert(city._debris_pool.pieces.size() == 48)
	var v := Vehicle.new()
	root.add_child(v)
	v.position = Vector3(70, 0, 0)
	v.setup({"style": "car", "projectiles": projectiles})
	assert(v.take_damage(999.0))
	assert(not v.alive and v.get_node("Mesh").visible and (v.find_children("*", "CollisionShape3D", true, false)[0] as CollisionShape3D).disabled == false)
	assert(v.get_node("WreckFlame").visible and v.get_node("WreckSmoke").visible)
	assert((v._visual.get_child(0) as MeshInstance3D).visible, "main hull must remain")
	var hidden_parts := 0
	for child in v._visual.get_children():
		if child is MeshInstance3D and not child.visible: hidden_parts += 1
	assert(hidden_parts > 0 and hidden_parts <= 3, "destruction should fracture a few vehicle parts")
	assert(projectiles._debris_pool.pieces.size() == 48)
	for i in range(25): projectiles.spawn_fracture(v.global_position, Vector3.ONE, 4)
	assert(projectiles._debris_pool.pieces.size() == 48)
	projectiles._debris_pool._process(3.0)
	for item in projectiles._debris_pool.pieces: assert(not item["node"].visible)
	v._physics_process(13.0)
	assert(not v.get_node("WreckFlame").visible and v.get_node("Mesh").visible)
	print("DESTRUCTION_CHECK blast, heavy round, collision, streaming, pool and wreck OK")
	quit()
