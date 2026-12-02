extends SceneTree
## Headless check for the layered low-poly explosion FX in
## scripts/projectiles.gd (fireball shells, smoke, shockwave, flash,
## particles, flash light, player blast shake) and their cleanup.

func _count_kind(fx: Array, kind: String) -> int:
	var n := 0
	for f in fx:
		if String(f.get("kind", "")) == kind:
			n += 1
	return n


func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	if packed == null:
		push_error("main.tscn failed to load")
		quit(1)
		return
	var main = packed.instantiate()
	root.add_child(main)
	main.menu_ui.close_menu()
	for i in range(6):
		await physics_frame
	# Advance only the effect under test; NPC combat can otherwise add new FX.
	main.process_mode = Node.PROCESS_MODE_DISABLED
	var player = main.get_node("Player")
	var projectiles = main.get_node("Projectiles")

	var at: Vector3 = player.global_position + Vector3(12.0, 0.5, 0.0)
	projectiles.spawn_explosion(at, 1.5)

	var kinds := {
		"fireball": _count_kind(projectiles._fx, "fireball"),
		"smoke": _count_kind(projectiles._fx, "smoke"),
		"shockwave": _count_kind(projectiles._fx, "shockwave"),
		"flash": _count_kind(projectiles._fx, "flash"),
		"particle": _count_kind(projectiles._fx, "particle"),
		"light": _count_kind(projectiles._fx, "light"),
	}
	print("CHECK explosion_kinds=", kinds)
	assert(kinds["fireball"] == 3, "expected 3 layered fireball shells")
	assert(kinds["smoke"] == 6, "expected 6 smoke plumes")
	assert(kinds["shockwave"] == 1, "expected 1 shockwave ring")
	assert(kinds["flash"] == 1, "expected 1 flash quad")
	assert(kinds["particle"] == 36, "expected 22 ember + 14 debris particles")
	assert(kinds["light"] == 1, "expected 1 flash light")

	# Every FX node must be alive, under the FX root, and shadow-free.
	var fx_root: Node3D = projectiles._fx_root
	assert(is_instance_valid(fx_root))
	for f in projectiles._fx:
		var n: Node3D = f["node"]
		assert(is_instance_valid(n) and not n.is_queued_for_deletion())
		assert(n.get_parent() == fx_root)
		if n is MeshInstance3D:
			assert(n.cast_shadow == GeometryInstance3D.SHADOW_CASTING_SETTING_OFF)

	# Player close to the blast must receive camera shake.
	assert(player._blast_shake > 0.0, "close player must get blast shake")
	var far_before: float = 0.0
	for p in get_nodes_in_group("player_group"):
		if (p as Node3D).global_position.distance_to(at) > 48.0:
			far_before = (p as Node3D).get("_blast_shake") if p.get("_blast_shake") != null else 0.0
	print("CHECK blast_shake=", player._blast_shake, " far=", far_before)

	# Step the FX forward; nodes must animate without errors and vanish.
	var smoke0: Node3D = null
	for f in projectiles._fx:
		if String(f.get("kind", "")) == "smoke":
			smoke0 = f["node"]
			break
	var smoke_pos0: Vector3 = smoke0.position if smoke0 else Vector3.ZERO
	for i in range(30):
		await process_frame
		projectiles._step_fx(1.0 / 60.0)
	assert(is_instance_valid(smoke0), "smoke plume must persist early")
	assert(smoke0.position.y > smoke_pos0.y - 0.001, "smoke must rise")
	for i in range(200):
		await process_frame
		projectiles._step_fx(1.0 / 60.0)
	assert(projectiles._fx.is_empty(), "all FX entries must expire, got %d" % projectiles._fx.size())

	# clear_all must be safe after FX expired and with live FX.
	projectiles.spawn_explosion(at, 0.8)
	assert(not projectiles._fx.is_empty())
	projectiles.clear_all()
	assert(projectiles._fx.is_empty())
	assert(projectiles._fx_root == null or not is_instance_valid(projectiles._fx_root))

	# Audio path: explosion sound is requested without a crash headless.
	var audio = main.get_node("AudioManager")
	assert(audio != null)
	audio.explosion(at, false)
	audio.explosion(at, true)

	print("EXPLOSION_FX_CHECK OK")
	quit(0)
