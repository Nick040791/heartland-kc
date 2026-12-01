extends SceneTree

func _init() -> void:
	var main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(main)
	for i in range(60):
		await physics_frame
	var pr = main.get_node("Projectiles") if main.has_node("Projectiles") else main.projectiles
	var p = main.get_node("Player")
	var before: int = pr._fx.size()
	pr.spawn_rocket(p.global_position + Vector3(0, 40, 0), Vector3.UP, {"velocity": 40.0, "damage": 1.0, "blast_radius": 1.0}, null, "player")
	for i in range(30):
		await physics_frame
	var trail: int = pr._fx.size() - before
	print("ROCKET_TRAIL puffs=", trail, " rockets=", pr._rockets.size())
	var ok: bool = trail >= 5 and trail < 60
	print("ROCKET_TRAIL ", "PASS" if ok else "FAIL")
	quit(0 if ok else 1)
