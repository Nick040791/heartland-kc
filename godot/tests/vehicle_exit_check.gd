extends SceneTree

const Player = preload("res://scripts/player.gd")
const Vehicle = preload("res://scripts/vehicle.gd")


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var ground := StaticBody3D.new()
	var ground_shape := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(100.0, 1.0, 100.0)
	ground_shape.shape = box
	ground_shape.position.y = -0.5
	ground.add_child(ground_shape)
	root.add_child(ground)

	var player := Player.new()
	var collision := CollisionShape3D.new()
	collision.name = "Collision"
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.35
	capsule.height = 1.75
	collision.shape = capsule
	collision.position.y = 0.9
	player.add_child(collision)
	var head := Node3D.new()
	head.name = "Head"
	head.position.y = 1.62
	var camera := Camera3D.new()
	camera.name = "Camera3D"
	head.add_child(camera)
	player.add_child(head)
	root.add_child(player)

	for kind in ["tank", "humvee", "plane"]:
		var vehicle := Vehicle.new()
		vehicle.position = Vector3(0, 0.35, 0)
		vehicle.rotation.y = 0.6
		root.add_child(vehicle)
		vehicle.setup({"style": kind})
		player.global_position = Vector3(10, 0, 0)
		for i in range(50):
			await physics_frame
		var parked: Vector3 = vehicle.global_position
		player.enter_vehicle(vehicle)
		for i in range(5):
			await physics_frame
		player.exit_vehicle()
		if not collision.disabled:
			_fail(kind + ": collision restored before physics teleport")
			return
		for i in range(60):
			await physics_frame
		if collision.disabled or player.active_vehicle != null:
			_fail(kind + ": collision or driver state not restored")
			return
		if vehicle.global_position.distance_to(parked) > 0.15:
			_fail(kind + ": vehicle moved on exit: " + str(vehicle.global_position - parked))
			return
		if player.global_position.distance_to(vehicle.global_position) < vehicle._bounds_for_kind().x * 0.5 + capsule.radius:
			_fail(kind + ": player remains inside vehicle")
			return

		player.enter_vehicle(vehicle)
		await physics_frame
		player.exit_vehicle()
		player.enter_vehicle(vehicle)
		await physics_frame
		await physics_frame
		if player.active_vehicle != vehicle or not collision.disabled:
			_fail(kind + ": pending exit restored collision after re-entry")
			return
		player.exit_vehicle()
		await physics_frame
		await physics_frame
		vehicle.queue_free()
		await process_frame

	print("VEHICLE_EXIT_CHECK tank, humvee, plane and re-entry OK")
	quit(0)


func _fail(message: String) -> void:
	push_error("VEHICLE_EXIT_CHECK " + message)
	quit(1)
