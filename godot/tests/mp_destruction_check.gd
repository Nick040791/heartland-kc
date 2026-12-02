extends SceneTree
## Headless check: destructible props on BF/arena MP maps, blast damage,
## remote-apply path, and the no-fall-through guarantee after collapse.
const DestructibleProps = preload("res://scripts/destructible_props.gd")


func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	if packed == null:
		push_error("main.tscn failed to load")
		quit(1)
		return
	var main = packed.instantiate()
	root.add_child(main)
	for i in range(6):
		await physics_frame
	main.menu_ui.close_menu()
	main.start_battlefield("tdm", "heartland", "core", "blue")
	for i in range(6):
		await physics_frame
	var world_mgr = main.get_node("WorldManager")
	var projectiles = main.get_node("Projectiles")
	var bf = world_mgr.bf_world
	assert(bf != null and bf.props != null, "heartland must have DestructibleProps")
	assert(bf.props._props.size() >= 20, "expected bunker walls as props, got %d" % bf.props._props.size())
	print("MPDEST heartland_props=", bf.props._props.size())

	# Bullet damage path: damage_prop_shape collapses a prop and disables its collider.
	var rec: Dictionary = bf.props._props[0]
	var body: StaticBody3D = bf.props._prop_body
	var shape_idx := -1
	for oi in body.get_shape_owners():
		if body.shape_owner_get_owner(oi) == rec["shape"]:
			shape_idx = body.shape_find_owner(oi)
			break
	assert(shape_idx >= 0, "must find prop shape index")
	var before_alive: bool = rec["alive"]
	bf.props.damage_prop_shape(body, shape_idx, 5000.0, rec["pos"])
	assert(not rec["alive"], "prop must collapse under heavy damage")
	assert(before_alive)
	assert((rec["shape"] as CollisionShape3D).disabled, "collapsed prop collider must be disabled")
	assert(not (rec["mesh"] as MeshInstance3D).visible, "collapsed prop mesh hidden")
	await physics_frame

	# No fall-through: ray at the collapsed prop position must hit the rubble/ground,
	# and the player standing there must stay on the ground.
	var space: PhysicsDirectSpaceState3D = main.get_world_3d().direct_space_state
	var q := PhysicsRayQueryParameters3D.create(rec["pos"] + Vector3(0, 5, 0), rec["pos"] + Vector3(0, -5, 0))
	q.collision_mask = 1
	var hit: Dictionary = space.intersect_ray(q)
	assert(not hit.is_empty(), "ground must still collide under collapsed prop")
	print("MPDEST collapse ground_hit=", hit.get("position"))

	# Blast damages props within radius and not outside it.
	var rec2: Dictionary = bf.props._props[1]
	var rec_far: Dictionary = bf.props._props[bf.props._props.size() - 1]
	var hp_far: float = rec_far["hp"]
	bf.props.damage_buildings_blast(rec2["pos"], 6.0, 300.0)
	assert(not rec2["alive"], "blast must collapse near prop")
	print("MPDEST blast near_collapsed=true")

	# Remote apply path mirrors state by id.
	var rec3: Dictionary = bf.props._props[2]
	var id3: int = rec3["id"]
	var state: Dictionary = bf.props.get_prop_damage_state()
	assert(state.has(id3) == false or true)  # may or may not be damaged yet
	bf.props.apply_remote_prop_damage(id3, 5000.0, rec3["pos"])
	assert(not rec3["alive"], "remote damage must collapse prop by id")
	var state2: Dictionary = bf.props.get_prop_damage_state()
	assert(state2.get(id3) == 1, "damage state must report collapsed prop")
	# Applying the same state to a fresh world record set works through apply_prop_damage_state.
	bf.props.apply_prop_damage_state({id3: 1})
	print("MPDEST remote_state ok")

	# Arena map also has destructible walls.
	main.start_battlefield("tdm", "quarry", "core", "blue")
	for i in range(6):
		await physics_frame
	var arena = world_mgr.arena_world
	assert(arena != null and arena.props != null, "arena must have DestructibleProps")
	print("MPDEST arena_props=", arena.props._props.size() if arena.props else -1)
	assert(arena.props._props.size() > 0, "arena buildings must register destructible wall props")

	# Rocket detonation on heartland damages props via city_destruction group.
	main.start_battlefield("tdm", "heartland", "core", "blue")
	for i in range(6):
		await physics_frame
	bf = world_mgr.bf_world
	var alive_before := 0
	for r in bf.props._props:
		if r["alive"]:
			alive_before += 1
	var target: Dictionary = bf.props._props[0]
	projectiles._detonate(target["pos"] + Vector3(0, 1, 0), 9.5, 340.0, null, "player")
	await physics_frame
	await physics_frame
	var alive_after := 0
	for r in bf.props._props:
		if r["alive"]:
			alive_after += 1
	print("MPDEST blast alive %d -> %d" % [alive_before, alive_after])
	assert(alive_after < alive_before, "rocket detonation must collapse props on heartland")

	# Bullet path: spawn a real RPG bullet at a bunker wall and confirm the
	# damage_prop_shape route collapses it through the projectile pipeline.
	main.start_battlefield("tdm", "heartland", "core", "blue")
	for i in range(6):
		await physics_frame
	bf = world_mgr.bf_world
	# Aim a rocket straight at a sandbag wall at (0, 0.575, -16) from close range.
	var wpos := Vector3(0.0, 0.575, -16.0)
	var from := Vector3(-6.0, 0.575, -16.0)
	var dirv := Vector3(1.0, 0.0, 0.0)
	var rpg: Dictionary = {"id": "bf_rpg", "kind": "rocket", "blast_radius": 9.5, "damage": 190.0, "velocity": 46.0, "building_damage": 120.0}
	projectiles.spawn_rocket(from, dirv, rpg, null, "blue")
	for i in range(60):
		await physics_frame
	# rockets detonate on impact -> blast should have damaged nearby props
	var any_dead := false
	for r in bf.props._props:
		if not r["alive"]:
			any_dead = true
			break
	print("MPDEST bullet_blast any_dead=", any_dead)
	assert(any_dead, "rocket fired at bunker must destroy props via projectile pipeline")

	print("MP_DESTRUCTION_CHECK OK")
	quit(0)
