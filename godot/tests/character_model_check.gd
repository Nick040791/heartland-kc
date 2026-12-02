extends SceneTree

const Rig = preload("res://scripts/character_rig.gd")
const NPCActor = preload("res://scripts/npc_actor.gd")


func _init() -> void:
	var rig := Rig.new()
	root.add_child(rig)
	rig.build({"military": true, "drawn": true, "weaponIndex": Rig.SLOT_RIFLE})
	await process_frame
	assert(rig.character_model != null, "Imported character model must load")
	var skeleton: Skeleton3D = rig.character_model.skeleton
	assert(skeleton != null and skeleton.get_bone_count() > 0)
	var meshes := rig.character_model.find_children("*", "MeshInstance3D", true, false)
	assert(meshes.size() == 1)
	var bounds: AABB = (meshes[0] as MeshInstance3D).custom_aabb
	assert(bounds.size.x >= 200.0 and bounds.size.y >= 200.0 and bounds.size.z >= 200.0, "Skinned mesh needs bounds in the armature's centimetre scale")
	assert(not (rig.right_hand as MeshInstance3D).visible, "Procedural body must be hidden")
	assert(rig.weapon_models[Rig.SLOT_RIFLE].visible, "Held equipment must remain visible")

	var hip_heights: Array[float] = []
	for pose in [
		{"hasWeapon": true, "aiming": true},
		{"hasWeapon": true, "aiming": true, "crouching": 1.0},
		{"hasWeapon": true, "aiming": true, "prone": 1.0},
	]:
		for i in range(60):
			rig.set_pose(pose)
		skeleton.force_update_all_bone_transforms()
		hip_heights.append(skeleton.to_global(skeleton.get_bone_global_pose(skeleton.find_bone("Hips")).origin).y)
		for pair in [["LeftHand", rig.left_hand], ["RightHand", rig.right_hand]]:
			var hand := skeleton.to_global(skeleton.get_bone_global_pose(skeleton.find_bone(pair[0])).origin)
			assert(hand.distance_to((pair[1] as Node3D).global_position) < 0.04, "Imported hands must follow the procedural weapon grips")
		var shoulder_amount: float = rig.aim_blend * (1.0 - rig.prone_blend)
		var grips := [
			["LeftHand", Vector3(shoulder_amount * 0.05, -0.04, -0.20)],
			["RightHand", Vector3(-shoulder_amount * 0.06, -0.05, -0.02)],
		]
		for grip in grips:
			var hand := skeleton.to_global(skeleton.get_bone_global_pose(skeleton.find_bone(grip[0])).origin)
			assert(hand.distance_to(rig.weapon_anchor.to_global(grip[1])) < 0.10, "Imported hands must reach the weapon")
		var left_upper := skeleton.to_global(skeleton.get_bone_global_pose(skeleton.find_bone("LeftUpLeg")).origin)
		var left_knee := skeleton.to_global(skeleton.get_bone_global_pose(skeleton.find_bone("LeftLeg")).origin)
		assert(rig.left_leg_hitbox.global_position.distance_to((left_upper + left_knee) * 0.5) < 0.01, "Leg hitbox must follow the imported thigh")
		if not pose.has("prone"):
			for toe in ["LeftToeBase", "RightToeBase"]:
				var toe_y := skeleton.to_global(skeleton.get_bone_global_pose(skeleton.find_bone(toe)).origin).y
				assert(toe_y > -0.02 and toe_y < 0.15, "Standing and crouched feet must remain near the ground")
	assert(hip_heights[0] > hip_heights[1] + 0.2 and hip_heights[1] > hip_heights[2] + 0.2, "Imported skeleton must follow crouch and prone")

	for slot in [Rig.SLOT_PISTOL, Rig.SLOT_RIFLE, Rig.SLOT_RPG]:
		rig.set_weapon(slot, true)
		for shoulder in [-1.0, 1.0]:
			for i in range(30):
				rig.set_pose({"hasWeapon": true, "aiming": true, "shoulderSide": shoulder})
			skeleton.force_update_all_bone_transforms()
			for side in ["Left", "Right"]:
				var hand_pose := skeleton.get_bone_global_pose(skeleton.find_bone(side + "Hand"))
				var finger_direction := (rig.weapon_anchor.global_transform.basis.inverse() * skeleton.global_transform.basis * hand_pose.basis.y).normalized()
				assert(finger_direction.dot(Vector3(0.0, -0.25, -1.0).normalized()) > 0.99, "Held hands must point along the weapon, not outward")

	rig.set_weapon(Rig.SLOT_RIFLE, false)
	for i in range(30):
		rig.set_pose({"hasWeapon": false})
	skeleton.force_update_all_bone_transforms()
	for side in ["Left", "Right"]:
		var hand_index := skeleton.find_bone(side + "Hand")
		var forearm_index := skeleton.find_bone(side + "ForeArm")
		var relative_basis := skeleton.get_bone_global_pose(forearm_index).basis.inverse() * skeleton.get_bone_global_pose(hand_index).basis
		assert(relative_basis.x.distance_to(skeleton.get_bone_rest(hand_index).basis.x) < 0.001, "Unarmed hands must return to the natural pose")

	for speed in [1.0, 1.3]:
		var max_bends := [0.0, 0.0]
		for i in range(120):
			rig.set_pose({"hasWeapon": false, "speedRatio": speed, "walkPhase": i * TAU / 60.0, "dt": 1.0 / 60.0})
			skeleton.force_update_all_bone_transforms()
			for side_index in range(2):
				var side: String = ["Left", "Right"][side_index]
				var hip := skeleton.get_bone_global_pose(skeleton.find_bone(side + "UpLeg")).origin
				var knee := skeleton.get_bone_global_pose(skeleton.find_bone(side + "Leg")).origin
				var ankle := skeleton.get_bone_global_pose(skeleton.find_bone(side + "Foot")).origin
				max_bends[side_index] = maxf(max_bends[side_index], (knee - hip).angle_to(ankle - knee))
		assert(max_bends[0] > deg_to_rad(55.0) and max_bends[1] > deg_to_rad(55.0), "Both knees must visibly bend during the gait")

	rig.build({"drawn": false})
	await process_frame
	assert(rig.character_model != null and rig.character_model.visible)
	assert(not rig.weapon_anchor.visible, "Unarmed character should not show a held weapon")
	var npc := NPCActor.new()
	root.add_child(npc)
	npc.setup({"type": "ped"})
	assert(npc.rig.character_model != null, "NPCs must use the imported model")
	print("CHARACTER_MODEL_CHECK import, NPC, poses, grips, hitboxes and rebuild OK")
	quit(0)
