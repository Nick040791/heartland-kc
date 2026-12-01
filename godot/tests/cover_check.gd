extends SceneTree

func _report(tag: String, p: Node3D) -> void:
	var rig = p.rig
	var base: float = p.global_position.y
	print("COVER ", tag, " in_cover=", p.in_cover, " tucked=", p.cover_tucked,
		" head_y=", snappedf(rig.head_pivot.global_position.y - base, 0.01),
		" hip_y=", snappedf(rig.lower_body.global_position.y - base, 0.01),
		" lknee_y=", snappedf(rig.left_knee.global_position.y - base, 0.01),
		" cam_y=", snappedf(p.head.global_position.y - base, 0.01),
		" floor=", p.is_on_floor(), " dy=", snappedf(p.global_position.y, 0.01))

func _init() -> void:
	var main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(main)
	for i in range(120):
		await physics_frame
	var p = main.get_node("Player")
	p.cinematic_active = false
	var wall := StaticBody3D.new()
	var cs := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(6, 1.0, 0.4)
	cs.shape = box
	wall.add_child(cs)
	root.add_child(wall)
	var fwd: Vector3 = -p.global_transform.basis.z
	var ground_y: float = p.global_position.y
	wall.global_position = p.global_position + fwd * 1.0 + Vector3(0, 0.5, 0) + Vector3(0, 0, 0)
	if OS.get_environment("NOWALL") != "":
		wall.global_position += Vector3(0, -50, 0)
	wall.look_at(wall.global_position + fwd, Vector3.UP)
	for i in range(30):
		await physics_frame
	_report("standing", p)
	var rq := PhysicsRayQueryParameters3D.create(p.global_position + Vector3(0,3,0), p.global_position + Vector3(0,-5,0))
	rq.exclude = [p.get_rid()]
	var rh: Dictionary = p.get_world_3d().direct_space_state.intersect_ray(rq)
	for o in [Vector3(0,0,0), Vector3(0.3,0,0), Vector3(-0.3,0,0), Vector3(0,0,0.3), Vector3(0,0,-0.3)]:
		var r2 := PhysicsRayQueryParameters3D.create(p.global_position + o + Vector3(0,3,0), p.global_position + o + Vector3(0,-5,0))
		r2.exclude = [p.get_rid()]
		var h2: Dictionary = p.get_world_3d().direct_space_state.intersect_ray(r2)
		print("COVER ray ", o, " -> ", h2.get("position", Vector3.ZERO).y, " n=", h2.get("normal"))
	print("COVER terrain_h=", main.get_node("World").get_terrain_height(p.global_position.x, p.global_position.z) if main.has_node("World") else "noworld")
	print("COVER ground ray y=", rh.get("position", Vector3.ZERO).y, " collider=", rh.get("collider"))
	for i in range(120):
		await physics_frame
	_report("standing_later", p)
	p.crouching = true
	for i in range(90):
		await physics_frame
		if i % 6 == 0:
			print("COVER f", i, " y=", snappedf(p.global_position.y, 0.001), " h=", snappedf((p.col_shape.shape as CapsuleShape3D).height, 0.01), " cy=", snappedf(p.col_shape.position.y, 0.01), " vy=", snappedf(p.velocity.y,0.01))
	_report("crouch_cover", p)
	print("COVER ground_y=", snappedf(ground_y, 0.01), " player_y=", snappedf(p.global_position.y, 0.01))
	Input.action_press("aim")
	for i in range(60):
		await physics_frame
	_report("crouch_aim", p)
	quit(0)
