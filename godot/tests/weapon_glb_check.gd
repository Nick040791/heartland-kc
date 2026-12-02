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
		if node.find_child("GLB_*", false, false) == null:
			_fail("rig slot %d has no GLB" % slot)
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
	print("WEAPON_GLB viewmodel=OK")
	print("WEAPON_GLB PASS")
	quit(0)
