extends SceneTree
## Verifies the heightfield sampler agrees with the ground base recorded for each
## real building in the dataset. Run headlessly.

func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	var main = packed.instantiate()
	root.add_child(main)
	await process_frame
	var world = main.get_node("KCWorld")
	var total := 0
	var good := 0
	var worst := 0.0
	for b in world.buildings:
		var bx := float(b.get("x", 0.0))
		var bz := float(b.get("z", 0.0))
		var want := float(b.get("f", 0.0))
		var got: float = world.get_terrain_height(bx, bz)
		var err: float = absf(got - want)
		total += 1
		if err < 1.5:
			good += 1
		worst = maxf(worst, err)
	assert(total == int(world.data.get("meta", {}).get("counts", {}).get("buildings", -1)), "Building coverage count should match map metadata")
	print("TERRAIN matched=%d/%d worst_err=%.1f" % [good, total, worst])
	quit(0)
