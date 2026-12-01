extends SceneTree
const Projectiles = preload("res://scripts/projectiles.gd")

class Target extends StaticBody3D:
	var health := 100.0
	var team := "enemy"
	func take_damage(amount: float, _point: Vector3, _zone: String) -> bool:
		health -= amount
		return health <= 0.0

func box(parent: Node3D, size: Vector3, pos: Vector3, layer: int) -> StaticBody3D:
	var body := StaticBody3D.new()
	body.position = pos
	body.collision_layer = layer
	var shape := CollisionShape3D.new()
	var shape_data := BoxShape3D.new()
	shape_data.size = size
	shape.shape = shape_data
	body.add_child(shape)
	parent.add_child(body)
	return body

func run_case(surface: String, thickness: float, penetration: float, with_wall: bool = true) -> Array:
	var scene := Node3D.new()
	root.add_child(scene)
	var shots := Projectiles.new()
	scene.add_child(shots)
	shots.set_physics_process(false)
	if with_wall:
		var wall := box(scene, Vector3(3, 3, thickness), Vector3(0, 0, -2), 1)
		wall.set_meta("surface_type", surface)
	var target := Target.new()
	target.position = Vector3(0, 0, -3)
	target.collision_layer = 4
	var shape := CollisionShape3D.new()
	var data := BoxShape3D.new()
	data.size = Vector3(1, 1, 0.2)
	shape.shape = data
	target.add_child(shape)
	scene.add_child(target)
	await physics_frame
	shots.spawn_bullet({"origin": Vector3.ZERO, "dir": Vector3(0, 0, -1), "weapon": {"damage": 50.0, "velocity": 100.0, "penetration": penetration}, "team": "player"})
	var exit_speed := 0.0
	for i in range(10):
		shots._step_bullets(0.01)
		if shots._bullets.size() > 0 and bool(shots._bullets[0].get("penetrated", false)):
			exit_speed = (shots._bullets[0]["vel"] as Vector3).length()
	var result := [target.health, exit_speed]
	scene.queue_free()
	await process_frame
	return result

func _init() -> void:
	var direct: Array = await run_case("wood", 0.2, 0.6, false)
	var wood: Array = await run_case("wood", 0.2, 0.6)
	var thin: Array = await run_case("wood", 0.05, 0.6)
	var concrete: Array = await run_case("concrete", 0.05, 0.9)
	var thick: Array = await run_case("wood", 0.6, 0.9)
	var metal: Array = await run_case("sheet_metal", 0.2, 0.46)
	assert(float(direct[0]) < float(thin[0]) and float(thin[0]) < float(wood[0]) and float(wood[0]) < 100.0, "thickness must reduce penetrating damage")
	assert(float(wood[1]) > 0.0 and float(wood[1]) < 100.0 and float(thin[1]) > float(wood[1]), "exit speed must decrease with thickness")
	assert(float(concrete[0]) == 100.0 and float(thick[0]) == 100.0 and float(metal[0]) == 100.0, "hard, thick or high-resistance cover must stop bullet")
	print("LIGHT_COVER_CHECK direct=", direct, " thin=", thin, " wood=", wood, " concrete=", concrete, " thick=", thick, " metal=", metal)
	quit()
