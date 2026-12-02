extends SceneTree

const Projectiles = preload("res://scripts/projectiles.gd")
const VehicleManager = preload("res://scripts/vehicle_manager.gd")
const DebrisPool = preload("res://scripts/debris_pool.gd")

class BlastTarget extends Node3D:
	var active_vehicle = null
	var health := 100.0
	func take_damage(amount: float, _point: Vector3, _zone: String) -> bool:
		health -= amount
		return health <= 0.0

func check_fx(pr: Node) -> void:
	assert(pr._fx.size() <= Projectiles.MAX_LIVE_FX)
	if is_instance_valid(pr._fx_root):
		assert(pr._fx_root.get_child_count() == pr._fx.size())
		var lights := 0
		for child in pr._fx_root.get_children():
			if child is OmniLight3D:
				lights += 1
		assert(lights <= Projectiles.MAX_EXPLOSION_LIGHTS)
	assert(pr._count_fx_kind("trail") <= Projectiles.MAX_ROCKET_TRAIL_PUFFS)

func _init() -> void:
	var world := Node3D.new()
	root.add_child(world)
	var camera := Camera3D.new()
	world.add_child(camera)
	camera.current = true
	var pr := Projectiles.new()
	world.add_child(pr)
	pr.set_physics_process(false)
	var manager := VehicleManager.new()
	world.add_child(manager)
	manager.projectiles = pr
	manager.set_process(false)
	await physics_frame

	# Many real rocket steps share a global puff budget, not a per-rocket one.
	for i in range(8):
		pr.spawn_rocket(Vector3(0, 20 + i, 0), Vector3.RIGHT, {"velocity": 10.0}, null, "player")
	for frame in range(12):
		pr._step_rockets(0.04)
		check_fx(pr)
	assert(pr._count_fx_kind("trail") == Projectiles.MAX_ROCKET_TRAIL_PUFFS)
	var smoke: Dictionary = pr._spawn_smoke_puff(Vector3(0, 20, 0), 0.4, true)
	assert(not smoke.is_empty())
	# Mid-priority impacts evict trails before smoke once full.
	for i in range(Projectiles.MAX_LIVE_FX - 1):
		pr._spawn_impact(Vector3.ZERO, 0xffffff, 1.0)
		check_fx(pr)
	assert(pr._count_fx_kind("trail") == 0)
	assert(is_instance_valid(smoke["node"]) and not smoke["node"].is_queued_for_deletion())

	pr.clear_all()
	for i in range(40):
		pr.spawn_explosion(Vector3(i % 5, 1, i / 5), 1.0)
		check_fx(pr)
	assert(pr._fx.size() == Projectiles.MAX_LIVE_FX)
	assert(pr._count_fx_kind("light") <= Projectiles.MAX_EXPLOSION_LIGHTS)
	var target := BlastTarget.new()
	world.add_child(target)
	target.position = Vector3(Projectiles.FX_MAX_DISTANCE + 50.0, 0, 0)
	target.add_to_group("damageable")
	var before: int = pr._fx.size()
	pr._detonate(target.global_position, 5.0, 20.0, null, "player")
	assert(target.health == 80.0 and pr._fx.size() == before, "far visual culling must not suppress damage")
	check_fx(pr)

	var created: Array = []
	for i in range(20):
		var v = manager.spawn_vehicle({"style": "car", "x": float(i * 3), "z": 0.0})
		created.append(v)
		assert(v.take_damage(9999.0))
		assert(manager.wrecks.size() <= VehicleManager.MAX_WRECKS)
		check_fx(pr)
	assert(manager.wrecks.size() == VehicleManager.MAX_WRECKS)
	assert(manager.vehicles.size() == VehicleManager.MAX_WRECKS)
	for i in range(8):
		assert(created[i].is_queued_for_deletion() and not created[i].visible)
	for i in range(8, 20):
		assert(manager.wrecks[i - 8] == created[i] and not created[i].is_queued_for_deletion())
	assert(pr._debris_pool.pieces.size() == DebrisPool.CAPACITY)
	assert(pr._debris_pool.get_child_count() == DebrisPool.CAPACITY)
	await process_frame
	for i in range(8):
		assert(not is_instance_valid(created[i]), "evicted wreck and its collider must be freed")
	pr._step_fx(10.0)
	assert(pr._fx.is_empty() and pr._fx_root.get_child_count() == 0)
	manager.clear_all()
	assert(manager.wrecks.is_empty() and manager.vehicles.is_empty())
	pr.clear_all()
	print("FX_BUDGET_CHECK OK: 40 blasts, 20 wrecks, 8 rockets; FIFO, priorities, culling, cleanup")
	quit(0)
