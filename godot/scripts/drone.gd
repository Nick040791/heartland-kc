extends CharacterBody3D
## Locally controlled disposable reconnaissance quadcopter.

const MAX_BATTERY := 90.0
const SPEED := 12.0
const CLIMB_SPEED := 6.0
const MAX_RANGE := 180.0
var battery := MAX_BATTERY
var pilot: Node = null
var menu: Node = null
var _pads: Array = []
var camera: Camera3D
var pitch := 0.0

func _ready() -> void:
	menu = get_tree().get_first_node_in_group("menu_ui")
	if is_instance_valid(pilot):
		_pads = Input.get_connected_joypads()
		Input.joy_connection_changed.connect(_on_joy_connection_changed)
	collision_layer = 0
	collision_mask = 1 | 2 | 4
	var shape := CollisionShape3D.new()
	var sphere := SphereShape3D.new()
	sphere.radius = 0.28
	shape.shape = sphere
	add_child(shape)
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.20, 0.23, 0.20)
	_add_box(Vector3(0.30, 0.12, 0.32), Vector3.ZERO, mat)
	for x in [-1.0, 1.0]:
		for z in [-1.0, 1.0]:
			_add_box(Vector3(0.27, 0.035, 0.05), Vector3(x * 0.22, 0.0, z * 0.16), mat)
			_add_box(Vector3(0.22, 0.02, 0.22), Vector3(x * 0.34, 0.04, z * 0.16), mat)
	camera = Camera3D.new()
	camera.position = Vector3(0, 0.02, -0.22)
	camera.cull_mask = camera.cull_mask & ~2
	add_child(camera)

func _on_joy_connection_changed(_device: int, _connected: bool) -> void:
	_pads = Input.get_connected_joypads()

func _add_box(size: Vector3, at: Vector3, mat: Material) -> void:
	var mesh := BoxMesh.new()
	mesh.size = size
	var instance := MeshInstance3D.new()
	instance.mesh = mesh
	instance.material_override = mat
	instance.position = at
	instance.layers = 2
	add_child(instance)

func look(relative: Vector2, sensitivity: float) -> void:
	rotation.y -= relative.x * sensitivity
	pitch = clampf(pitch - relative.y * sensitivity, -1.35, 1.35)
	camera.rotation.x = pitch

func flight_step(delta: float, horizontal: Vector2, vertical: float) -> void:
	if not is_inside_tree() or battery <= 0.0:
		return
	var input := horizontal.limit_length(1.0)
	var direction := transform.basis * Vector3(input.x, 0.0, input.y)
	velocity = Vector3(direction.x * SPEED, clampf(vertical, -1.0, 1.0) * CLIMB_SPEED, direction.z * SPEED)
	if is_instance_valid(pilot) and global_position.distance_to(pilot.global_position) >= MAX_RANGE and velocity.dot(global_position - pilot.global_position) > 0.0:
		velocity = Vector3.ZERO
	move_and_slide()
	battery = maxf(0.0, battery - delta)

func _physics_process(delta: float) -> void:
	if not is_instance_valid(pilot) or (is_instance_valid(menu) and menu.visible):
		return
	var stick: Vector2 = pilot._read_right_stick(_pads)
	if stick != Vector2.ZERO:
		rotation.y -= stick.x * 2.4 * delta
		pitch = clampf(pitch - stick.y * 1.8 * delta, -1.35, 1.35)
		camera.rotation.x = pitch
	var horizontal := Vector2(Input.get_action_strength("move_right") - Input.get_action_strength("move_left"), Input.get_action_strength("move_back") - Input.get_action_strength("move_forward"))
	var vertical := Input.get_action_strength("jump") - Input.get_action_strength("stance_crouch")
	flight_step(delta, horizontal, vertical)
	if battery <= 0.0:
		pilot.end_drone(false)
