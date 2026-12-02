extends SceneTree
const CharacterRig = preload("res://scripts/character_rig.gd")
const WeaponViewmodel = preload("res://scripts/weapon_viewmodel.gd")
const WeaponsData = preload("res://scripts/weapons_data.gd")

func _init() -> void:
	var r: CharacterRig = CharacterRig.new()
	root.add_child(r)
	r.build({"military": true, "skinIdx": 0})
	await physics_frame
	print("RIG built military=", r.military, " weapons=", r.weapon_models.size())
	print("RIG muzzle=", r.muzzle)

	# Verify 24-bit hex Color conversion fix (skinIdx=0 is 0xd6a17a -> R=0.839, A=1.0).
	var hand_mat: StandardMaterial3D = r.right_hand.material_override
	var dark_rgb := hand_mat.albedo_color
	assert(dark_rgb.a > 0.99, "Expected alpha=1.0, got %s" % dark_rgb)
	var civ: CharacterRig = CharacterRig.new()
	root.add_child(civ)
	civ.build({"military": false, "militia": true, "skinIdx": 0})
	await physics_frame
	var civ_hand_mat: StandardMaterial3D = civ.right_hand.material_override
	var skin_col := civ_hand_mat.albedo_color
	print("RIG civ_skin_color=", skin_col)
	assert(skin_col.r > 0.7 and skin_col.a > 0.99, "Color hex bug! Got %s" % skin_col)

	# Verify weapon visibility + 2-bone IK hand grip alignment for pistol & rifle.
	for slot in [CharacterRig.SLOT_PISTOL, CharacterRig.SLOT_RIFLE]:
		r.set_weapon(slot, true)
		r.set_pose({"aiming": 1.0, "walkPhase": 0.5, "speedRatio": 0.4, "hasWeapon": true, "weaponLowered": false})
		await process_frame
		assert(r.weapon_anchor.visible, "weapon_anchor should be visible when armed")
		assert(r.weapon_models[slot].visible, "slot %d should be visible" % slot)
		var right_grip_world: Vector3 = r.weapon_anchor.to_global(Vector3(0.0, -0.05, -0.02))
		var left_grip_world: Vector3 = r.weapon_anchor.to_global(Vector3(0.0, -0.04, -0.04 if slot == 0 else -0.20))
		var r_err: float = r.right_hand.global_position.distance_to(right_grip_world)
		var l_err: float = r.left_hand.global_position.distance_to(left_grip_world)
		print("RIG slot=", slot, " right_hand_err=", snappedf(r_err, 0.001), " left_hand_err=", snappedf(l_err, 0.001))
		assert(r_err < 0.12, "Right hand not gripping weapon! err=%f" % r_err)
		assert(l_err < 0.12, "Left hand not gripping weapon! err=%f" % l_err)

	# Three player slots map to legacy visual families; the remaining visuals are not equippable slots.
	assert(WeaponsData.get_equippable_weapons(false).size() == 3 and WeaponsData.get_equippable_weapons(true).size() == 3)
	assert(String(WeaponsData.get_equippable_weapons(false)[2]["id"]) == "rpg")
	# Verify 1P model catalog still contains extra visual variants for the weapon families.
	var vm: WeaponViewmodel = WeaponViewmodel.new()
	root.add_child(vm)
	await process_frame
	assert(vm.street_models.size() == 6, "Expected 6 street 1P viewmodels")
	assert(vm.bf_models.size() == 9, "Expected 9 BF 1P viewmodels")
	vm.set_mode(false)
	vm.set_weapon(1)
	vm.update_viewmodel(0.016, {"show": true, "ads_blend": 0.5, "speed_ratio": 0.3, "bob_phase": 1.0})
	assert(vm.visible and vm.street_models[1]["root"].visible, "1P Carbine viewmodel should be visible")
	print("RIG viewmodel street=6 bf=9 active_visible=true")
	quit(0)
