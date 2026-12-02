extends SceneTree
## Headless check for third-person shoulder/aim behaviors and foot grounding:
## 1. switch_shoulder action flips player.shoulder_side and the stance pill shows it
## 2. 3P camera pivot sits on the selected shoulder; lean overrides toward peek side
## 3. Rig head cheeks onto the shoulder and the weapon anchor moves to that side
## 4. Rig _ground_feet lifts the root when a boot sole is below the ground surface

const CharacterRig = preload("res://scripts/character_rig.gd")


func _make_static_box(parent: Node3D, pos: Vector3, sz: Vector3) -> StaticBody3D:
	var sb := StaticBody3D.new()
	sb.collision_layer = 1
	sb.collision_mask = 1
	sb.position = pos
	var col := CollisionShape3D.new()
	var bsh := BoxShape3D.new()
	bsh.size = sz
	col.shape = bsh
	sb.add_child(col)
	parent.add_child(sb)
	return sb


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
	var player = main.get_node("Player")
	var world_mgr = main.get_node("WorldManager")
	main.menu_ui.close_menu()
	main.start_battlefield("tdm", "heartland", "core", "blue")
	for i in range(6):
		await physics_frame
	main.get_node("NPCs").clear_all()

	var gy: float = world_mgr.get_terrain_height(75.0, -26.0)
	player.global_position = Vector3(75.0, gy + 0.05, -26.0)
	player.velocity = Vector3.ZERO
	player._yaw = 0.0
	player._pitch = 0.0
	player.third_person = true
	player._set_armed(true, true)
	await physics_frame
	await physics_frame

	# 1. Shoulder toggle flips side and shows in the stance pill.
	assert(player.shoulder_side == 1, "default shoulder must be right")
	assert("R SHOULDER" in player.get_stance_pill())
	player._unhandled_input(_mk_press("switch_shoulder"))
	assert(player.shoulder_side == -1, "switch_shoulder must flip to left")
	assert("L SHOULDER" in player.get_stance_pill())
	player._unhandled_input(_mk_press("switch_shoulder"))
	assert(player.shoulder_side == 1, "switch_shoulder must flip back to right")
	print("SHOULDER toggle_ok pill=", player.get_stance_pill())

	# 2. 3P camera pivot follows the shoulder side.
	for i in range(30):
		await process_frame
	var cam_pivot_x: float = player.camera.position.x
	assert(cam_pivot_x > 0.3, "right-shoulder camera pivot expected x>0.3, got %f" % cam_pivot_x)
	player.shoulder_side = -1
	for i in range(40):
		await process_frame
	assert(player.camera.position.x < -0.3, "left-shoulder camera pivot expected x<-0.3, got %f" % player.camera.position.x)
	print("SHOULDER camera_pivot_x=", player.camera.position.x)

	# Lean still pushes the camera pivot to the peeking side.
	player.shoulder_side = 1
	player.lean_dir = -1.0
	await process_frame
	await process_frame
	assert(player.camera.position.x < 0.0, "lean left must move pivot to left side, got %f" % player.camera.position.x)
	print("SHOULDER lean_pivot_x=", player.camera.position.x)
	player.lean_dir = 0.0

	# 3. Rig mirrors the shoulder: head yaw + weapon anchor lateral offset.
	var rig: CharacterRig = player.rig
	for i in range(30):
		await process_frame
	player.shoulder_side = -1
	await process_frame
	await process_frame
	for i in range(40):
		rig.set_pose({"dt": 1.0 / 30.0, "aiming": 1.0, "hasWeapon": true, "weaponLowered": false, "weaponIndex": 1, "pitch": 0.0, "shoulderSide": -1.0, "onGround": true})
	var head_yaw_l: float = rig.head_pivot.rotation.y
	var anchor_x_l: float = rig.weapon_anchor.position.x
	assert(anchor_x_l < 0.0, "left shoulder must move weapon anchor to -x, got %f" % anchor_x_l)
	for i in range(40):
		rig.set_pose({"dt": 1.0 / 30.0, "aiming": 1.0, "hasWeapon": true, "weaponLowered": false, "weaponIndex": 1, "pitch": 0.0, "shoulderSide": 1.0, "onGround": true})
	var head_yaw_r: float = rig.head_pivot.rotation.y
	var anchor_x_r: float = rig.weapon_anchor.position.x
	assert(anchor_x_r > 0.0, "right shoulder must move weapon anchor to +x, got %f" % anchor_x_r)
	# Head must lean toward the stock side relative to the other shoulder.
	assert(head_yaw_r > head_yaw_l, "head yaw must flip with shoulder (L=%f R=%f)" % [head_yaw_l, head_yaw_r])

	# Aim line: barrel must stay parallel to the camera ray in 3P aim.
	var cam: Camera3D = player.camera
	var cam_fwd: Vector3 = -cam.global_transform.basis.z
	for side in [1, -1]:
		player.shoulder_side = side
		Input.action_press("aim")
		for i in range(40):
			await process_frame
		var gun_fwd: Vector3 = -(rig.weapon_anchor.global_transform.basis.z)
		var ang: float = rad_to_deg(cam_fwd.angle_to(gun_fwd))
		print("AIM side=", side, " gun_vs_cam_deg=", snappedf(ang, 0.1))
		assert(ang < 3.0, "aim barrel must be within 3 deg of camera ray, got %f" % ang)
	Input.action_release("aim")
	print("SHOULDER rig head_yaw_L=", snappedf(head_yaw_l, 0.01), " head_yaw_R=", snappedf(head_yaw_r, 0.01), " anchor_x_L=", snappedf(anchor_x_l, 0.01), " anchor_x_R=", snappedf(anchor_x_r, 0.01))

	# 4. Foot grounding: place a raised box under one boot and confirm the rig
	# root lifts instead of letting the boot clip through.
	var r2: CharacterRig = CharacterRig.new()
	root.add_child(r2)
	r2.build({"military": true, "skinIdx": 0})
	await physics_frame
	var floor_y: float = world_mgr.get_terrain_height(90.0, -26.0)
	r2.global_position = Vector3(90.0, floor_y, -26.0)
	await physics_frame
	r2.set_pose({"dt": 1.0 / 60.0, "onGround": true, "hasWeapon": false, "weaponLowered": true})
	await physics_frame
	var base_rig_y: float = r2.global_position.y
	# 1.2m tall box under both boots; the rig root must lift onto it.
	_make_static_box(main, Vector3(90.0, floor_y + 0.6, -26.0), Vector3(1.2, 1.2, 1.2))
	for i in range(20):
		r2.set_pose({"dt": 1.0 / 60.0, "onGround": true, "hasWeapon": false, "weaponLowered": true})
		await physics_frame
	var lifted_y: float = r2.global_position.y
	print("FEET base_y=", snappedf(base_rig_y, 0.01), " lifted_y=", snappedf(lifted_y, 0.01))
	assert(lifted_y > base_rig_y + 0.3, "rig root must lift onto the raised box, got %f -> %f" % [base_rig_y, lifted_y])
	# Boot sole must be at/above the box top (1.2 above floor) minus a small epsilon.
	var sole_world: Vector3 = (r2.left_knee as Node3D).to_global(Vector3(0, -CharacterRig.LEG_SEG - 0.015, 0))
	print("FEET sole_y=", snappedf(sole_world.y, 0.01), " box_top=", snappedf(floor_y + 1.2, 0.01))
	assert(sole_world.y > floor_y + 1.2 - 0.35, "left boot sole must rest on/above the box, got %f" % sole_world.y)

	print("SHOULDER_FEEDBACK_CHECK OK")
	quit(0)


func _mk_press(action: String) -> InputEventAction:
	var ev := InputEventAction.new()
	ev.action = action
	ev.pressed = true
	return ev
