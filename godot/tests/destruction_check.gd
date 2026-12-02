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
	for i in range(40):
		city.buildings.append({"x": float(i * 30), "z": 0.0, "f": 0.0, "w": 10.0, "d": 10.0, "h": 18.0})
	city._build_buildings()
	var projectiles := Projectiles.new()
	root.add_child(projectiles)
	await physics_frame
	await physics_frame
	var first: Dictionary = city._building_chunks[0]["records"][0]
	var hit := Vector3(-5, 15, -2.5)
	city.process_mode = Node.PROCESS_MODE_DISABLED
	projectiles._detonate(hit, 1.0, 100.0, null, "player")
	assert(not first.has("damage"))
	city.process_mode = Node.PROCESS_MODE_INHERIT
	projectiles._detonate(hit, 1.0, 50.0, null, "player")
	assert(first["damage"]["removed"] == 0)
	projectiles._detonate(hit, 1.0, 50.0, null, "player")
	assert(first["damage"]["removed"] == 1)
	await physics_frame
	await physics_frame
	assert(ray(Vector3(-20, 15, -2.5), Vector3(-1, 15, -2.5)).is_empty(), "front section must open")
	assert(not ray(Vector3(-20, 15, 2.5), Vector3(-1, 15, 2.5)).is_empty(), "neighbor section remains")
	assert(not ray(Vector3(-20, 3, -2.5), Vector3(-1, 3, -2.5)).is_empty(), "lower section remains")
	if DisplayServer.get_name() != "headless":
		assert(first["facade"].get_instance_transform(first["instance"]).basis.x.length() == 0.0)
		assert(first["damage"]["mesh"].get_instance_transform(8).basis.x.length() == 0.0)
		assert(first["damage"]["mesh"].get_instance_transform(12).basis.x.length() == 0.0)
		assert(first["damage"]["mesh"].get_instance_transform(13).basis.x.length() > 0.0)
	city._damage_building(first, 5000.0, hit)
	assert(first["damage"]["removed"] == 8)
	city._damage_building(first, 5000.0, hit)
	assert(first["damage"]["removed"] == 8, "at least a third survives")
	await physics_frame
	await physics_frame
	var active := 0
	for col in first["damage"]["shapes"]:
		if not col.disabled: active += 1
	assert(active == 4)
	var chunk: Node3D = first["chunk"]
	city.view_distance = 1.0
	city.update_streaming(10000, 10000)
	assert(not chunk.visible)
	city._debris_pool._process(0.01)
	for item in city._debris_pool.pieces:
		if float(item["life"]) > 0.0: assert(not item["node"].visible)
	city.update_streaming(110, 110)
	assert(chunk.visible and first["damage"]["removed"] == 8)
	# Mounted heavy rounds route the shape owner back to the right building.
	var second: Dictionary = city._building_chunks[0]["records"][1]
	projectiles.spawn_bullet({"origin": Vector3(20, 15, -2.5), "dir": Vector3.RIGHT, "weapon": {"velocity": 400.0, "range": 100.0, "damage": 36.0, "building_damage": 100.0}})
	projectiles._step_bullets(0.05)
	assert(second.has("damage") and second["damage"]["removed"] == 1)
	# Stress 30 simultaneous blast effects and 39 independent buildings.
	var start := Time.get_ticks_msec()
	for i in range(1, 40):
		if i <= 30:
			projectiles._detonate(Vector3(i * 30 - 5, 15, -2.5), 1.0, 200.0, null, "player")
		else:
			city.damage_buildings_blast(Vector3(i * 30 - 5, 15, -2.5), 1.0, 200.0)
	assert(city._damaged_buildings == City.MAX_DAMAGED_BUILDINGS)
	await physics_frame
	await physics_frame
	# Sample physics-frame wall intervals under active blast FX. This broad
	# headless stall guard is not a GPU benchmark or a 60 FPS guarantee.
	var max_frame_us := 0
	for sample in range(20):
		var frame_start := Time.get_ticks_usec()
		await physics_frame
		max_frame_us = maxi(max_frame_us, Time.get_ticks_usec() - frame_start)
	print("STRESS max sampled physics-frame interval: %.1f ms" % (float(max_frame_us) / 1000.0))
	if DisplayServer.get_name() == "headless":
		assert(max_frame_us < 250000, "headless stress suffered a >250ms frame stall")
	var shapes := 0
	var instances := 0
	var undamaged := 0
	for bucket in city._building_chunks:
		for rec in bucket["records"]:
			if rec.has("damage"):
				shapes += rec["damage"]["shapes"].size()
				instances += rec["damage"]["mesh"].instance_count
			else:
				undamaged += 1
	assert(undamaged == 40 - City.MAX_DAMAGED_BUILDINGS)
	assert(shapes == City.MAX_DAMAGED_BUILDINGS * City.SECTION_COUNT)
	assert(instances == City.MAX_DAMAGED_BUILDINGS * (City.SECTION_COUNT + City.ROOF_SECTION_COUNT))
	assert(city._debris_pool.pieces.size() == 48)
	print("STRESS 30 blasts, %d section/roof instances, %d shapes: %d ms (headless; not a frame-time benchmark)" % [instances, shapes, Time.get_ticks_msec() - start])
	# Fresh city so the impact is not rejected by the cap.
	city.queue_free()
	await process_frame
	var crash_city := City.new()
	root.add_child(crash_city)
	for i in range(4):
		crash_city.buildings.append({"x": 0.0, "z": float(i * 30), "f": 0.0, "w": 10.0, "d": 10.0, "h": 18.0})
	crash_city._build_buildings()
	await physics_frame
	await physics_frame
	var jet := Vehicle.new()
	root.add_child(jet)
	jet.setup({"style": "plane", "projectiles": projectiles})
	jet.set_physics_process(false)
	jet.position = Vector3(-15, 12, -2.5)
	for i in range(20):
		jet.velocity = Vector3(80, 0, 0)
		jet._move_with_building_impacts()
		if not jet.alive: break
		await physics_frame
	assert(not jet.alive, "jet must crash into building via real slide collision")
	var crashed: Dictionary = crash_city._building_chunks[0]["records"][0]
	assert(crashed.has("damage") and crashed["damage"]["removed"] > 0)
	assert(is_instance_valid(jet.get_node("Mesh/Wreck")))
	assert(jet.get_node("WreckFlame").visible and jet.get_node("WreckSmoke").visible)
	var idx := 0
	for kind in ["tank", "heli", "car"]:
		idx += 1
		var v := Vehicle.new()
		root.add_child(v)
		v.position = Vector3(-15, 12, idx * 30 - 2.5)
		v.setup({"style": kind, "projectiles": projectiles})
		v.set_physics_process(false)
		if kind == "car":
			v.position.x = -6.1
			for step in range(5):
				v.velocity = Vector3(4, 0, 0)
				v._move_with_building_impacts()
				await physics_frame
			assert(v.health == v.max_health and not crash_city._building_chunks[0]["records"][idx].has("damage"), "low speed must not damage either")
			v.position.x = -15.0
		for step in range(30):
			v.velocity = Vector3(30, 0, 0)
			v._move_with_building_impacts()
			if v.health < v.max_health: break
			await physics_frame
		assert(v.health < v.max_health, "%s impact must damage vehicle" % kind)
		var damaged: Dictionary = crash_city._building_chunks[0]["records"][idx]
		assert(damaged.has("damage") and damaged["damage"]["removed"] > 0, "%s impact must damage building" % kind)
		if v.alive: assert(v.take_damage(9999.0))
		assert(v.get_node("Mesh/Wreck").get_child_count() == 3)
		assert(not (v.find_children("*", "CollisionShape3D", true, false)[0] as CollisionShape3D).disabled)
		v._physics_process(13.0)
		assert(not v.get_node("WreckFlame").visible)
	assert(projectiles._debris_pool.pieces.size() == 48)
	projectiles._debris_pool._process(3.0)
	for item in projectiles._debris_pool.pieces: assert(not item["node"].visible)
	print("DESTRUCTION_CHECK localized sections, caps, collision, streaming, crash and wrecks OK")
	quit()
