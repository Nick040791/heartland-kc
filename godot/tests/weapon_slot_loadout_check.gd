extends SceneTree

const WeaponsData = preload("res://scripts/weapons_data.gd")
const Rig = preload("res://scripts/character_rig.gd")
const LOADOUT_PATH := "user://loadouts.json"

func _init() -> void:
	var had_loadout := FileAccess.file_exists(LOADOUT_PATH)
	var original := FileAccess.get_file_as_string(LOADOUT_PATH) if had_loadout else ""
	var main = load("res://scenes/main.tscn").instantiate()
	root.add_child(main)
	for _i in range(5):
		await physics_frame
	var player = main.get_node("Player")
	assert(WeaponsData.get_equippable_weapons(false).size() == 3)
	assert(WeaponsData.get_equippable_weapons(true).size() == 3)
	assert(WeaponsData.get_weapon_for_rig_slot(false, Rig.SLOT_PISTOL)["id"] == "pistol")
	assert(WeaponsData.get_weapon_for_rig_slot(false, Rig.SLOT_RPG)["id"] == "rpg")
	assert(player.current_weapons_list().size() == 3 and player.ammo.size() == 3)
	assert(player.current_weapon_spec()["id"] == "carbine")
	player.select_weapon(1)
	assert(player.current_weapon_spec()["id"] == "pistol")
	player.select_weapon(2)
	assert(player.current_weapon_spec()["id"] == "rpg" and player.viewmodel.weapon_index == 5)
	assert(player.rig.weapon_models[Rig.SLOT_RPG].get_parent() == player.rig.weapon_anchor)
	player.select_weapon(0)
	assert(player.rig.weapon_models[Rig.SLOT_RPG].get_parent() == player.rig.chest)
	assert(player.rig.weapon_models[Rig.SLOT_RPG].visible, "special must stow across the back")
	assert(player.rig.weapon_models[Rig.SLOT_PISTOL].get_parent() == player.rig.chest, "sidearm must stow at the hip")
	assert(player.rig.chest_knife != null and player.rig.chest_knife.visible, "knife remains sheathed on chest rig")
	player.set_bf_mode(true, true)
	assert(player.current_weapons_list().size() == 3 and player.current_weapon_spec()["id"] == "m4a1")
	player.select_weapon(2)
	assert(player.current_weapon_spec()["id"] == "bf_rpg" and player.viewmodel.weapon_index == 4)
	player.selected_loadout_slot = 0
	player.apply_customization({"weaponFinish": "tan", "attachments": ["scope", "grip"], "optic": "holo"})
	player.armor_loadout = "heavy"
	assert(player.save_loadout())
	player.slot_loadouts[0] = {"weaponFinish": "default", "attachments": [], "optic": "default"}
	player.armor_loadout = "standard"
	assert(player.load_loadout())
	assert(player.slot_loadouts[0]["weaponFinish"] == "tan")
	assert(player.slot_loadouts[0]["attachments"] == ["scope", "grip"])
	assert(player.armor_loadout == "heavy")
	player.cinematic_active = false
	player.third_person = false
	player.melee_timer = 0.0
	player._try_melee()
	player.viewmodel.update_viewmodel(0.016, {"show": true, "knife_drawn": true, "melee_swing": 0.8})
	assert(player.viewmodel.knife_model.visible, "1P melee must draw the viewmodel knife")
	player.rig.set_pose({"knifeDrawn": true, "meleeProgress": 0.15, "meleeSwing": 0.8, "hasWeapon": true})
	assert(not player.rig.weapon_anchor.visible and player.rig.chest_knife.position != Vector3(-0.15, 0.24, -0.23), "3P melee should draw the sheathed knife")
	player.apply_armor_loadout()
	assert(player.armor >= 30.0, "heavy armor preset should affect armor value")
	main.queue_free()
	await process_frame
	if had_loadout:
		var restore := FileAccess.open(LOADOUT_PATH, FileAccess.WRITE)
		restore.store_string(original)
		restore.close()
	elif FileAccess.file_exists(LOADOUT_PATH):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(LOADOUT_PATH))
	print("WEAPON_SLOT_LOADOUT_CHECK three slots, back/hip/chest holsters, knife and persistence OK")
	quit()
