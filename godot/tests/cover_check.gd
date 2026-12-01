extends SceneTree
## Crouch/cover pose regression: boots stay on the ground and the head sits low behind a 1 m barrier.

func _bounds(n: Node, base: float, acc: Array) -> void:
	if n is MeshInstance3D and (n as MeshInstance3D).visible and (n as MeshInstance3D).mesh:
		var mi := n as MeshInstance3D
		var bb := mi.global_transform * mi.get_aabb()
		acc[0] = minf(acc[0], bb.position.y - base)
		acc[1] = maxf(acc[1], bb.end.y - base)
	for c in n.get_children():
		_bounds(c, base, acc)

func _measure(p: Node3D) -> Array:
	var base: float = p.global_position.y
	var head := [99.0, -99.0]
	_bounds(p.rig.head_pivot, base, head)
	var whole := [99.0, -99.0]
	_bounds(p.rig, base, whole)
	return [whole[0], head[1]]

func _init() -> void:
	var main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(main)
	for i in range(120):
		await physics_frame
	var p = main.get_node("Player")
	p.cinematic_active = false
	# Find open terrain so a building floor doesn't skew the result.
	var found := false
	for dx in range(-300, 301, 60):
		for dz in range(-300, 301, 60):
			if found:
				break
			var x: float = p.global_position.x + dx
			var z: float = p.global_position.z + dz
			p.global_position = Vector3(x, main.world.get_terrain_height(x, z) + 0.3, z)
			p.velocity = Vector3.ZERO
			for i in range(25):
				await physics_frame
			var sc = p.get_last_slide_collision()
			found = p.is_on_floor() and sc != null and String(sc.get_collider().name) == "GroundBody"
	var ok := found
	var wall := StaticBody3D.new()
	var cs := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(6, 1.0, 0.4)
	cs.shape = box
	wall.add_child(cs)
	root.add_child(wall)
	var fwd: Vector3 = -p.global_transform.basis.z
	wall.global_position = p.global_position + fwd * 1.0 + Vector3(0, 0.5, 0)
	wall.look_at(wall.global_position + fwd, Vector3.UP)
	for i in range(30):
		await physics_frame
	p.crouching = true
	for i in range(90):
		await physics_frame
	var m := _measure(p)
	print("COVER_CHECK open_ground=", found, " in_cover=", p.in_cover, " tucked=", p.cover_tucked,
		" rig_min=", snappedf(m[0], 0.01), " head_top=", snappedf(m[1], 0.01))
	ok = ok and p.in_cover and p.cover_tucked and m[0] >= -0.08 and m[1] <= 1.32
	print("COVER_CHECK ", "PASS" if ok else "FAIL")
	quit(0 if ok else 1)
