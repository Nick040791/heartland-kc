extends SceneTree
const CharacterRig = preload("res://scripts/character_rig.gd")
const WeaponViewmodel = preload("res://scripts/weapon_viewmodel.gd")
const WeaponsData = preload("res://scripts/weapons_data.gd")
const Loader = preload("res://scripts/weapon_model_loader.gd")

func _bounds(n: Node3D, xf: Transform3D, out: Array) -> void:
	var t := xf * n.transform
	if n is MeshInstance3D and (n as MeshInstance3D).mesh:
		out.append(t * (n as MeshInstance3D).get_aabb())
	for c in n.get_children():
		if c is Node3D:
			_bounds(c, t, out)

func _fail(msg: String) -> void:
	print("WEAPON_GLB FAIL ", msg)
	quit(1)

func _init() -> void:
	# 1. Every weapon id in the game resolves to a loadable GLB.
	for w in WeaponsData.STREET_WEAPONS + WeaponsData.BF_WEAPONS:
		var path := Loader.glb_path(String(w["id"]))
		if path == "" or not ResourceLoader.exists(path):
			_fail("no GLB for %s" % w["id"])
			return
	# 2. Normalized frame: muzzle at front_z (-Z), stock at rear_z, top at top_y, centered on X.
	for key in ["pistol", "m1911", "m4a1", "ak47", "shotgun", "sniper", "rpg", "smg", "m249", "mk14"]:
		var front := -0.25 if key in ["pistol", "m1911"] else -0.8
		var rear := 0.03 if key in ["pistol", "m1911"] else 0.3
		var n := Loader.build(key, front, rear, 0.1)
		if n == null:
			_fail("build failed " + key)
			return
		var boxes: Array = []
		_bounds(n, Transform3D.IDENTITY, boxes)
		var b: AABB = boxes[0]
		for a in boxes:
			b = b.merge(a)
		if absf(b.position.z - front) > 0.02 or absf(b.end.z - rear) > 0.02:
			_fail("%s z range %s" % [key, b])
			return
		if absf(b.end.y - 0.1) > 0.02 or absf(b.get_center().x) > 0.03:
			_fail("%s y/x frame %s" % [key, b])
			return
		if b.size.y < 0.03 or b.size.y > 0.6:
			_fail("%s height %s" % [key, b.size.y])
			return
		print("WEAPON_GLB ", key, " ok size=", b.size)
	# 3. Rig: each slot swaps in a GLB, muzzle point stays ahead of the grip, hand sits on the grip.
	var r: CharacterRig = CharacterRig.new()
	root.add_child(r)
	r.build({"military": true, "skinIdx": 0})
	await physics_frame
	for slot in CharacterRig.GLB_SPECS.keys():
		var node: Node3D = r.weapon_models[slot]
		var glb := node.find_child("GLB_*", false, false) as Node3D
		if glb == null:
			_fail("rig slot %d has no GLB" % slot)
			return
		var size: Vector3 = glb.get_meta("glb_size")
		var min_length := 0.17 if slot == CharacterRig.SLOT_PISTOL else 0.5
		var max_length := 0.30 if slot == CharacterRig.SLOT_PISTOL else 1.2
		if size.z < min_length or size.z > max_length:
			_fail("rig slot %d unrealistic weapon length %.2f" % [slot, size.z])
			return
		r.set_weapon(slot, true)
		var front: float = CharacterRig.GLB_SPECS[slot][1]
		if absf(r.muzzle.position.z - front) > 0.001:
			_fail("rig slot %d muzzle does not match model" % slot)
			return
	for slot in [CharacterRig.SLOT_PISTOL, CharacterRig.SLOT_RIFLE, CharacterRig.SLOT_AK]:
		r.set_weapon(slot, true)
		r.set_pose({"aiming": 1.0, "walkPhase": 0.5, "speedRatio": 0.4, "hasWeapon": true, "weaponLowered": false})
		for i in range(4):
			await physics_frame
		var grip: Vector3 = (r.weapon_models[slot] as Node3D).global_position
		var hand: Vector3 = r.right_hand.global_position
		if hand.distance_to(grip) > 0.25:
			_fail("slot %d hand %.2f m from grip" % [slot, hand.distance_to(grip)])
			return
		if r.muzzle.global_position.distance_to(grip) < 0.2:
			_fail("slot %d muzzle too close to grip" % slot)
			return
	print("WEAPON_GLB rig_slots_and_grip=OK")
	# 4. Viewmodel: GLB present in every entry; sight/flash/muzzle kept.
	var vm = WeaponViewmodel.new()
	root.add_child(vm)
	for bf in [false, true]:
		vm.set_mode(bf)
		var list: Array = vm.bf_models if bf else vm.street_models
		for e in list:
			if not e.has("glb"):
				_fail("viewmodel entry without GLB bf=%s" % bf)
				return
			if not e.has("flash") or not e.has("muzzle"):
				_fail("viewmodel entry lost muzzle/flash")
				return
	var arms: Node3D = vm.character_arms
	if arms == null:
		_fail("viewmodel character arms did not load")
		return
	var arm_meshes := arms.find_children("*", "MeshInstance3D", true, false)
	if arm_meshes.size() != 1:
		_fail("viewmodel must contain a single skinned arm mesh")
		return
	var arm_instance := arm_meshes[0] as MeshInstance3D
	var arrays := arm_instance.mesh.surface_get_arrays(0)
	var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	var bones: PackedInt32Array = arrays[Mesh.ARRAY_BONES]
	var weights: PackedFloat32Array = arrays[Mesh.ARRAY_WEIGHTS]
	var source_meshes := r.character_model.find_children("*", "MeshInstance3D", true, false)
	var source_arrays := (source_meshes[0] as MeshInstance3D).mesh.surface_get_arrays(0)
	if indices.is_empty() or indices.size() >= (source_arrays[Mesh.ARRAY_INDEX] as PackedInt32Array).size():
		_fail("viewmodel arm mesh was not filtered")
		return
	for vertex in indices:
		var weight_sum := 0.0
		for i in range(4):
			var j := vertex * 4 + i
			if weights[j] > 0.0 and String(arm_instance.skin.get_bind_name(bones[j])) not in arms.ARM_BONES:
				_fail("arm mesh retains non-arm weights")
				return
			weight_sum += weights[j]
		if absf(weight_sum - 1.0) > 0.001:
			_fail("arm mesh weights are not normalized")
			return
	for mode in [false, true]:
		vm.set_mode(mode)
		for slot in [0, 1, 4]:
			vm.set_weapon(slot)
			for state in [{"show": true}, {"show": true, "ads_blend": 1.0}, {"show": true, "reloading": true, "reload_progress": 0.5}, {"show": true, "sprinting": true}]:
				vm.update_viewmodel(1.0 / 60.0, state)
				var entry: Dictionary = vm.get_active_entry()
				if arms.get_parent() != entry["root"] or not arms.is_visible_in_tree():
					_fail("arms did not follow active weapon")
					return
				var skeleton: Skeleton3D = arms.skeleton
				skeleton.force_update_all_bone_transforms()
				var left_hand := skeleton.to_global(skeleton.get_bone_global_pose(skeleton.find_bone("LeftHand")).origin)
				var support: Node3D = entry["support_hand"]
				if left_hand.distance_to(support.global_position) > 0.001:
					_fail("support hand did not follow weapon animation")
					return
	vm.update_viewmodel(1.0 / 60.0, {"show": true, "knife_drawn": true, "melee_swing": 0.5})
	if arms.get_parent() != vm.knife_model or not arms.is_visible_in_tree() or not vm.knife_model.visible:
		_fail("knife must use visible character arms")
		return
	vm.update_viewmodel(1.0 / 60.0, {"show": true})
	if arms.get_parent() != vm.get_active_entry()["root"] or vm.knife_model.visible:
		_fail("arms did not return to weapon after melee")
		return
	vm.update_viewmodel(1.0 / 60.0, {"show": false})
	if arms.is_visible_in_tree():
		_fail("arms remain visible with viewmodel hidden")
		return
	print("WEAPON_GLB viewmodel=OK")
	print("WEAPON_GLB PASS")
	quit(0)
