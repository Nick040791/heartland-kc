extends SceneTree
const BFWorld = preload("res://scripts/bf_world.gd")
const ArenaWorld = preload("res://scripts/arena_world.gd")
const CharacterRig = preload("res://scripts/character_rig.gd")
const WeaponViewmodel = preload("res://scripts/weapon_viewmodel.gd")
const Vehicle = preload("res://scripts/vehicle.gd")


func _has_trimesh(node: Node) -> bool:
	for col in node.find_children("*", "CollisionShape3D", true, false):
		if (col as CollisionShape3D).shape is ConcavePolygonShape3D:
			return true
	return false


var _failed := false


func _ok(cond: bool, msg: String) -> void:
	if not cond:
		_failed = true
		printerr("FAIL: ", msg)


func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	var main := packed.instantiate()
	root.add_child(main)
	await physics_frame
	await process_frame

	# 1. KCWorld rotated building MultiMesh orthogonality (zero shear) + trimesh ground
	var kc := main.get_node("KCWorld")
	var checked_bldg := 0
	for node in kc.find_children("*", "MultiMeshInstance3D", true, false):
		var mmi := node as MultiMeshInstance3D
		if mmi == null or mmi.multimesh == null:
			continue
		if not (mmi.name.begins_with("Facades_") or mmi.name == "Roofs"):
			continue
		var mm := mmi.multimesh
		var mmi_name := mmi.name
		var count := mini(mm.instance_count, 50)
		for i in range(count):
			var b := mm.get_instance_transform(i).basis
			var bx := b.x.normalized()
			var by := b.y.normalized()
			var bz := b.z.normalized()
			_ok(absf(bx.dot(by)) < 1e-3, "%s[%d] sheared XY" % [mmi_name, i])
			_ok(absf(bx.dot(bz)) < 1e-3, "%s[%d] sheared XZ" % [mmi_name, i])
			_ok(absf(by.dot(bz)) < 1e-3, "%s[%d] sheared YZ" % [mmi_name, i])
			checked_bldg += 1
	_ok(checked_bldg > 0, "No KCWorld MultiMesh building instances checked (children=%d)" % kc.get_child_count())
	_ok(_has_trimesh(kc), "KCWorld missing ConcavePolygonShape3D trimesh collider")

	var space: PhysicsDirectSpaceState3D = root.world_3d.direct_space_state
	for pt in [Vector2(0.0, 0.0), Vector2(18.0, -24.0), Vector2(-32.0, 14.0)]:
		var h: float = kc.get_terrain_height(pt.x, pt.y)
		var mh: float = kc._terrain_mesh_height(pt.x, pt.y)
		var q := PhysicsRayQueryParameters3D.create(Vector3(pt.x, h + 0.45, pt.y), Vector3(pt.x, h - 2.5, pt.y))
		q.collision_mask = 1
		var hit := space.intersect_ray(q)
		_ok(not hit.is_empty(), "KCWorld ray missed terrain at %s" % pt)
		if not hit.is_empty():
			_ok(absf(hit["position"].y - mh) <= 0.02, "KCWorld trimesh mismatch vs mesh: %f vs %f" % [hit["position"].y, mh])
			_ok(absf(hit["position"].y - h) <= 0.25, "KCWorld trimesh mismatch vs sampler: %f vs %f" % [hit["position"].y, h])
	print("CHECK 1 PASS: KCWorld orthogonal MultiMesh (%d checked) + trimesh == rendered triangles" % checked_bldg)

	# 2. BFWorld trimesh terrain + full-height watchtower posts + ArenaWorld trimesh
	var bf := BFWorld.new()
	root.add_child(bf)
	bf.build()
	await physics_frame
	_ok(_has_trimesh(bf), "BFWorld missing ConcavePolygonShape3D trimesh collider")
	for pt in [Vector2(0.0, 0.0), Vector2(45.0, -45.0), Vector2(58.0, -80.0)]:
		var bh: float = bf.get_terrain_height(pt.x, pt.y)
		var bq := PhysicsRayQueryParameters3D.create(Vector3(pt.x, bh + 0.45, pt.y), Vector3(pt.x, bh - 2.5, pt.y))
		bq.collision_mask = 1
		var bhit := space.intersect_ray(bq)
		_ok(not bhit.is_empty(), "BFWorld ray missed terrain at %s" % pt)
		if not bhit.is_empty():
			_ok(absf(bhit["position"].y - bh) <= 0.12, "BFWorld trimesh mismatch: %f vs %f" % [bhit["position"].y, bh])

	var tall_posts := 0
	for mi in bf.find_children("*", "MeshInstance3D", true, false):
		var m := mi as MeshInstance3D
		if m.mesh is BoxMesh:
			var sz := (m.mesh as BoxMesh).size
			if absf(sz.x - 0.32) < 0.01 and absf(sz.z - 0.32) < 0.01 and sz.y >= 8.5:
				tall_posts += 1
	_ok(tall_posts >= 4, "BFWorld watchtower corner posts should be >= 8.5m tall (got %d)" % tall_posts)
	bf.queue_free()

	var arena := ArenaWorld.new()
	root.add_child(arena)
	arena.build_map("crossroads")
	await physics_frame
	_ok(_has_trimesh(arena), "ArenaWorld missing ConcavePolygonShape3D trimesh collider")
	var ah: float = arena.get_terrain_height(12.0, 12.0)
	var aq := PhysicsRayQueryParameters3D.create(Vector3(12.0, ah + 0.45, 12.0), Vector3(12.0, ah - 2.5, 12.0))
	aq.collision_mask = 1
	var ahit := space.intersect_ray(aq)
	_ok(not ahit.is_empty() and absf(ahit["position"].y - ah) <= 0.05, "ArenaWorld trimesh mismatch")
	arena.build_map("kharkiv")
	await physics_frame
	var kh_bldgs: int = 0
	for spec in arena.def.get("buildings", []):
		var bx := float(spec["x"])
		var bz := float(spec["z"])
		var bw := float(spec["w"])
		var bd := float(spec["d"])
		var min_y: float = arena._footprint_min_y(bx, bz, bw * 0.5, bd * 0.5)
		var found_plinth := false
		for mi in arena.find_children("*", "MeshInstance3D", true, false):
			var m := mi as MeshInstance3D
			if m.mesh is BoxMesh:
				var sz := (m.mesh as BoxMesh).size
				if absf(m.position.x - bx) < 0.1 and absf(m.position.z - bz) < 0.1 and absf(sz.x - (bw + 0.2)) < 0.1 and absf(sz.z - (bd + 0.2)) < 0.1:
					_ok(m.position.y - sz.y * 0.5 <= min_y - 0.1, "Kharkiv building at (%f,%f) floats above slope" % [bx, bz])
					found_plinth = true
					break
		_ok(found_plinth, "Kharkiv building missing grounded plinth at (%f,%f)" % [bx, bz])
		kh_bldgs += 1
	_ok(kh_bldgs > 0, "Expected Kharkiv buildings")
	arena.queue_free()
	await process_frame
	print("CHECK 2 PASS: BFWorld (posts=%d), ArenaWorld trimesh & Kharkiv grounded plinths (%d)" % [tall_posts, kh_bldgs])

	# 3. CharacterRig connected proportions + Starburst 3D MuzzleFlashFX
	var rig_check := CharacterRig.new()
	root.add_child(rig_check)
	rig_check.build({"military": true, "skinIdx": 0})
	var vm_check := WeaponViewmodel.new()
	root.add_child(vm_check)
	await process_frame
	_ok(absf(rig_check.left_arm.position.x) <= 0.28, "Left shoulder detached: x=%f" % rig_check.left_arm.position.x)
	_ok(absf(rig_check.left_forearm.position.y + 0.30) < 0.02, "Elbow length mismatch: y=%f" % rig_check.left_forearm.position.y)
	_ok(rig_check.muzzle_flash != null and rig_check.muzzle_flash.get_child_count() >= 3, "3P starburst flash missing")
	var vm_flash: Node3D = vm_check.street_models[0].get("flash")
	_ok(vm_flash != null and vm_flash.get_child_count() >= 3, "1P starburst flash missing")
	vm_check.set_mode(false)
	vm_check.set_weapon(1)
	vm_check.update_viewmodel(0.016, {"show": true, "ads_blend": 0.0})
	var vm_root: Node3D = vm_check.street_models[1]["root"]
	_ok(vm_root.position.length() < 0.30, "1P viewmodel extends outside 0.35m collision capsule: %s" % vm_root.position)
	rig_check.queue_free()
	vm_check.queue_free()
	print("CHECK 3 PASS: Connected CharacterRig proportions & 1P/3P starburst MuzzleFlashFX")

	# 4. Player collision mask, 3P character turning (unarmed vs armed backpedal vs aiming), HUD & MenuUI sizing
	var player := main.get_node("Player")
	_ok(player.collision_mask == (1 | 2 | 4), "Player collision_mask expected 7, got %d" % player.collision_mask)
	player.third_person = true
	player.armed = false
	player.sprinting = false
	player.aiming = false
	player.muzzle_timer = 0.0
	player.fire_cooldown = 0.0
	player.velocity = Vector3(5.0, 0.0, 0.0)
	for _i in range(18):
		player._update_camera_and_rig(0.05)
	_ok(absf(player.rig.rotation.y) > 0.5, "Unarmed 3P character failed to turn into strafe velocity (rot.y=%f)" % player.rig.rotation.y)
	player.armed = true
	player.velocity = Vector3(0.0, 0.0, 5.0)
	for _i in range(18):
		player._update_camera_and_rig(0.05)
	_ok(absf(player.rig.rotation.y) < 0.15, "Armed 3P backpedal spun around instead of keeping rifle downrange (rot.y=%f)" % player.rig.rotation.y)
	player.aiming = true
	for _i in range(18):
		player._update_camera_and_rig(0.05)
	_ok(absf(player.rig.rotation.y) < 0.15, "3P character failed to align forward when aiming (rot.y=%f)" % player.rig.rotation.y)

	var hud := main.get_node("HUD")
	hud.update_bf_bar({"visible": true, "mode": "TDM", "map_id": "KHARKIV", "blue": 24, "red": 11, "sub_status": "TO 35"})
	_ok(hud.objective_box.offset_top >= 58.0, "HUD objective_box overlaps bf_bar (offset_top=%f)" % hud.objective_box.offset_top)
	_ok(hud.pills_box.offset_right <= -12.0, "HUD pills_box lacks right margin (offset_right=%f)" % hud.pills_box.offset_right)

	var menu := main.get_node("MenuUI")
	_ok(menu.is_in_group("menu_ui"), "MenuUI missing menu_ui group")
	_ok(menu._panel.custom_minimum_size.x <= 1280.0 and menu._panel.custom_minimum_size.y <= 720.0, "MenuUI panel exceeds 1280x720")
	print("CHECK 4 PASS: Player collision_mask=7, 3P unarmed turn / armed facing / aim align, HUD non-overlap, MenuUI fits 1280x720")

	# 5. Fighter Jet 3-axis flight (pitch, roll, yaw, climb)
	var jet := Vehicle.new()
	jet.position = Vector3(0.0, 12.0, 0.0)
	root.add_child(jet)
	jet.setup({"type": "plane", "style": "plane"})
	_ok(jet.collision_mask == (1 | 2 | 4), "Vehicle collision_mask expected 7, got %d" % jet.collision_mask)
	jet.on_driver_entered(player)
	jet._plane_throttle = 1.0
	jet._speed = 42.0
	Input.action_press("jump")
	Input.action_press("move_left")
	Input.action_press("lean_left")
	for _i in range(15):
		jet._physics_process(0.05)
	Input.action_release("jump")
	Input.action_release("move_left")
	Input.action_release("lean_left")
	_ok(absf(jet.rotation.x) > 0.15, "Jet failed to pitch (x=%f)" % jet.rotation.x)
	_ok(absf(jet.rotation.z) > 0.15, "Jet failed to roll (z=%f)" % jet.rotation.z)
	_ok(absf(jet.rotation.y) > 0.10, "Jet failed to yaw (y=%f)" % jet.rotation.y)
	_ok(jet.global_position.y > 12.5, "Jet failed to climb (y=%f)" % jet.global_position.y)
	jet.on_driver_exited()
	jet.queue_free()
	print("CHECK 5 PASS: Fighter Jet 3-axis pitch/roll/yaw & climb")

	# 6. Tank independent turret, barrel elevation, neutral steer, 1P/3P optics toggle
	var tank := Vehicle.new()
	tank.position = Vector3(20.0, 4.0, 20.0)
	root.add_child(tank)
	tank.setup({"type": "tank", "style": "tank"})
	tank.on_driver_entered(player)
	tank.handle_mouse_look(Vector2(180.0, -80.0), 0.0022)
	Input.action_press("move_left")
	for _i in range(15):
		tank._physics_process(0.05)
	Input.action_release("move_left")
	_ok(absf(tank.rotation.y) > 0.2, "Tank neutral steer failed (y=%f)" % tank.rotation.y)
	_ok(absf(tank._turret.rotation.y) > 0.15, "Tank turret failed to track independently (y=%f)" % tank._turret.rotation.y)
	_ok(tank._barrel_pivot.rotation.x > 0.05, "Tank barrel failed to elevate (x=%f)" % tank._barrel_pivot.rotation.x)
	var before_3p: bool = tank._third_person_cam
	tank.toggle_camera_mode()
	_ok(tank._third_person_cam != before_3p and tank._cam_cockpit.current, "Tank 1P gunner optics toggle failed")
	tank.on_driver_exited()
	tank.queue_free()
	print("CHECK 6 PASS: Tank neutral steer, turret slew, barrel elevation, 1P/3P optics")

	# 7. Long-scope mouse control, HUD MOUSE_FILTER_IGNORE, and Gamepad bindings/vehicle look
	_ok(hud.scope_root != null and hud.scope_root.mouse_filter == Control.MOUSE_FILTER_IGNORE, "HUD scope_root must ignore mouse events")
	for c in hud.find_children("*", "Control", true, false):
		_ok((c as Control).mouse_filter == Control.MOUSE_FILTER_IGNORE, "HUD control '%s' blocks mouse capture!" % c.name)

	player.apply_customization({"optic": "mag"})
	player.armed = true
	player.aiming = true
	player.ads_blend = 1.0
	player.third_person = false
	hud.scope_root.visible = true
	_ok(player._is_scoped_lens(), "Expected _is_scoped_lens() true with mag optic")
	var yaw0: float = player._yaw
	var pitch0: float = player._pitch
	player._apply_mouse_look(Vector2(150.0, -80.0))
	_ok(absf(player._yaw - yaw0) > 0.05, "Long scope failed to yaw with mouse")
	_ok(absf(player._pitch - pitch0) > 0.02, "Long scope failed to pitch with mouse")
	player.aiming = false
	player.ads_blend = 0.0
	hud.scope_root.visible = false

	var expected_axes := {
		"move_left": [0, -1.0], "move_right": [0, 1.0],
		"move_forward": [1, -1.0], "move_back": [1, 1.0],
		"aim": [4, 1.0], "fire": [5, 1.0],
	}
	for act in expected_axes.keys():
		var spec: Array = expected_axes[act]
		var ok_axis := false
		for ev in InputMap.action_get_events(act):
			if ev is InputEventJoypadMotion and ev.axis == int(spec[0]) and absf(ev.axis_value - float(spec[1])) < 0.1:
				ok_axis = true
				break
		_ok(ok_axis, "XInput axis mismatch for '%s'" % act)

	var expected_btns := {
		"jump": 0, "stance_crouch": 1, "reload": 2, "interact": 3,
		"cycle_zoom": 4, "menu_toggle": 6, "sprint": 7, "melee": 8,
		"lean_left": 9, "lean_right": 10, "cycle_optic": 11,
		"camera_toggle": 12, "weapon_prev": 13, "weapon_next": 14,
	}
	for act in expected_btns.keys():
		var want_btn := int(expected_btns[act])
		var has_pad := false
		for ev in InputMap.action_get_events(act):
			if ev is InputEventJoypadButton and ev.button_index == want_btn:
				has_pad = true
				break
		_ok(has_pad, "XInput button %d missing for '%s'" % [want_btn, act])

	menu.open_menu("campaign")
	_ok(menu.visible, "MenuUI failed to open")
	var cancel_ev := InputEventAction.new()
	cancel_ev.action = "ui_cancel"
	cancel_ev.pressed = true
	menu._unhandled_input(cancel_ev)
	_ok(not menu.visible, "MenuUI failed to close on ui_cancel (Xbox B)")

	var gp_tank := Vehicle.new()
	root.add_child(gp_tank)
	gp_tank.setup({"type": "tank", "style": "tank"})
	gp_tank.on_driver_entered(player)
	gp_tank.handle_gamepad_look(Vector2(0.8, -0.6), 0.25)
	for _i in range(10):
		gp_tank._physics_process(0.05)
	_ok(absf(gp_tank._turret.rotation.y) > 0.10 and gp_tank._barrel_pivot.rotation.x > 0.05, "Tank gamepad look failed")
	gp_tank.on_driver_exited()
	gp_tank.queue_free()

	var gp_jet := Vehicle.new()
	gp_jet.position = Vector3(0.0, 20.0, 0.0)
	root.add_child(gp_jet)
	gp_jet.setup({"type": "plane", "style": "plane"})
	gp_jet.on_driver_entered(player)
	gp_jet._plane_throttle = 1.0
	gp_jet._speed = 45.0
	gp_jet.handle_gamepad_look(Vector2(0.8, -0.6), 0.15)
	for _i in range(8):
		gp_jet._physics_process(0.05)
	_ok(absf(gp_jet.rotation.z) > 0.08 and absf(gp_jet.rotation.x) > 0.08, "Jet gamepad look failed (x=%f z=%f)" % [gp_jet.rotation.x, gp_jet.rotation.z])
	gp_jet.on_driver_exited()
	gp_jet.queue_free()
	print("CHECK 7 PASS: Long-scope mouse look, HUD MOUSE_FILTER_IGNORE, Gamepad bindings & vehicle stick look")

	main.queue_free()
	await process_frame
	if _failed:
		printerr("FEEL_AND_PHYSICS_CHECK FAIL")
		quit(1)
	else:
		print("FEEL_AND_PHYSICS_CHECK PASS")
		quit(0)
