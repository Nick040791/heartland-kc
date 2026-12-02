extends Node3D
## Shared, bounded non-physics fragments; recycling never allocates per impact.
const CAPACITY := 48
var pieces: Array = []
var cursor := 0
var box_mesh := BoxMesh.new()
var concrete := StandardMaterial3D.new()
var metal := StandardMaterial3D.new()

func _ready() -> void:
	add_to_group("debris_pool")
	box_mesh.size = Vector3.ONE
	concrete.albedo_color = Color(0.35, 0.34, 0.31)
	metal.albedo_color = Color(0.22, 0.20, 0.17)
	for i in range(CAPACITY):
		var mesh := MeshInstance3D.new()
		mesh.mesh = box_mesh
		# Assign a material up front: a material-less mesh spams renderer
		# "!material" errors every frame even while hidden.
		mesh.material_override = concrete
		mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mesh.visible = false
		add_child(mesh)
		pieces.append({"node": mesh, "life": 0.0, "velocity": Vector3.ZERO, "chunk": null})

func clear_pool() -> void:
	for item in pieces:
		item["life"] = 0.0
		item["chunk"] = null
		item["node"].visible = false


func _notification(what: int) -> void:
	if what == NOTIFICATION_PREDELETE:
		remove_from_group("debris_pool")

func burst(at: Vector3, size: Vector3, count: int, is_metal: bool = false, chunk: Node3D = null) -> void:
	for i in range(mini(count, CAPACITY)):
		var item: Dictionary = pieces[cursor]
		cursor = (cursor + 1) % CAPACITY
		var mesh: MeshInstance3D = item["node"]
		mesh.global_position = at + Vector3(randf_range(-0.4, 0.4), randf_range(0.0, 0.8), randf_range(-0.4, 0.4))
		mesh.scale = size * randf_range(0.55, 1.0)
		mesh.rotation = Vector3(randf(), randf(), randf()) * PI
		mesh.material_override = metal if is_metal else concrete
		item["velocity"] = Vector3(randf_range(-3.0, 3.0), randf_range(2.0, 5.0), randf_range(-3.0, 3.0))
		item["life"] = 2.5
		item["chunk"] = weakref(chunk) if chunk != null else null
		mesh.visible = chunk == null or chunk.is_visible_in_tree()

func _process(dt: float) -> void:
	for item in pieces:
		if float(item["life"]) <= 0.0:
			continue
		item["life"] = maxf(0.0, float(item["life"]) - dt)
		var mesh: MeshInstance3D = item["node"]
		var ref: WeakRef = item["chunk"]
		var chunk = ref.get_ref() if ref != null else null
		mesh.visible = float(item["life"]) > 0.0 and (ref == null or (is_instance_valid(chunk) and chunk.is_visible_in_tree()))
		var velocity: Vector3 = item["velocity"]
		mesh.global_position += velocity * dt
		velocity.y -= 9.8 * dt
		item["velocity"] = velocity
		mesh.rotate_y(dt * 2.0)
