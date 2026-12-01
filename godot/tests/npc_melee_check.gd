extends SceneTree

const NPCActor = preload("res://scripts/npc_actor.gd")

class Target extends CharacterBody3D:
	var health := 200.0
	var team := "player"
	func take_damage(amount: float, _point: Vector3 = Vector3.ZERO, _zone: String = "torso") -> bool:
		health -= amount
		return health <= 0.0

func _init() -> void:
	var world := Node3D.new()
	root.add_child(world)
	var target := Target.new()
	world.add_child(target)
	target.add_to_group("player_group")
	target.position = Vector3(0, 0, -1.5)
	var npc = NPCActor.new()
	world.add_child(npc)
	npc.setup({"type": "thug", "team": "enemy", "military": true})
	npc.set_physics_process(false)
	await physics_frame
	npc._physics_process(0.05)
	assert(npc.melee_timer > 0.0, "Nearby enemy should draw knife")
	assert(not npc.rig.weapon_anchor.visible, "Gun hidden while knife is drawn")
	for i in range(4):
		await physics_frame
		npc._physics_process(0.08)
	assert(target.health == 145.0, "Knife should deal shared melee damage once")
	for i in range(6):
		await physics_frame
		npc._physics_process(0.08)
	assert(npc.melee_timer == 0.0 and npc.rig.weapon_anchor.visible, "Knife should re-sheath")
	assert(target.health == 145.0, "Attack must not repeat during cooldown")
	# A vehicle-layer barrier blocks a knife; a target that escapes before the
	# strike cannot be hit by the earlier wind-up.
	npc.global_position = Vector3.ZERO
	npc.velocity = Vector3.ZERO
	npc._melee_cooldown = 0.0
	var wall := StaticBody3D.new()
	wall.collision_layer = 2
	wall.position = Vector3(0, 1, -0.75)
	var collider := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(3, 3, 0.2)
	collider.shape = box
	wall.add_child(collider)
	world.add_child(wall)
	await physics_frame
	await physics_frame
	npc._physics_process(0.05)
	assert(npc.melee_timer == 0.0, "Vehicle-layer obstruction must block knife")
	wall.queue_free()
	await physics_frame
	await physics_frame
	npc.global_position = Vector3.ZERO
	npc._physics_process(0.05)
	assert(npc.melee_timer > 0.0)
	target.position = Vector3(0, 0, -8)
	for i in range(4):
		await physics_frame
		npc._physics_process(0.08)
	assert(target.health == 145.0, "Escaping during wind-up must avoid damage")
	world.queue_free()
	print("NPC_MELEE_CHECK draw_damage_sheath_los_escape=OK")
	quit()
