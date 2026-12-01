extends Node3D

const KCWorld = preload("res://scripts/kc_world.gd")
const Loader = preload("res://scripts/custom_map_loader.gd")
var loader = Loader.new()
var world: Node3D
var camera: Camera3D
var objects: Array = []
var selected := -1
var history: Array = []
var future: Array = []
var object_root: Node3D
var kind: OptionButton
var name_edit: LineEdit
var status: Label
var snap := true
var looking := false

func _ready() -> void:
	if DisplayServer.get_name() != "headless":
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	world = KCWorld.new()
	world.name = "KCWorld"
	add_child(world)
	world.build()
	object_root = Node3D.new()
	object_root.name = "Objects"
	add_child(object_root)
	camera = Camera3D.new()
	add_child(camera)
	camera.position = Vector3(0, world.get_terrain_height(0, -400) + 35.0, -380)
	camera.rotation_degrees.x = -35.0
	camera.far = 2500.0
	camera.current = true
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-55, -30, 0)
	sun.light_energy = 1.4
	add_child(sun)
	var environment := WorldEnvironment.new()
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.5, 0.62, 0.73)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.65, 0.7, 0.75)
	env.ambient_light_energy = 0.8
	environment.environment = env
	add_child(environment)
	_build_ui()

func _build_ui() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	var panel := PanelContainer.new()
	panel.position = Vector2(10, 10)
	panel.custom_minimum_size = Vector2(390, 0)
	layer.add_child(panel)
	var crosshair := Label.new()
	crosshair.text = "+"
	crosshair.set_anchors_preset(Control.PRESET_CENTER)
	crosshair.mouse_filter = Control.MOUSE_FILTER_IGNORE
	layer.add_child(crosshair)
	var v := VBoxContainer.new()
	panel.add_child(v)
	var header := Label.new()
	header.text = "KC MAP EDITOR"
	v.add_child(header)
	var help := Label.new()
	help.text = "Right mouse: look | WASD + Space/C: fly\nClick: select | I/J/K/L: move | Q/E: rotate\nPgUp/Dn: height | +/-: scale | Delete\nCtrl-Z/Y: undo/redo"
	v.add_child(help)
	kind = OptionButton.new()
	for t in Loader.TYPES:
		kind.add_item(String(t).capitalize())
	v.add_child(kind)
	var row := HBoxContainer.new()
	v.add_child(row)
	button(row, "Place at aim", place_at_aim)
	button(row, "Select next", select_next)
	button(row, "Delete", delete_selected)
	var row2 := HBoxContainer.new()
	v.add_child(row2)
	button(row2, "Undo", undo)
	button(row2, "Redo", redo)
	button(row2, "Grid: on/off", toggle_snap)
	button(row2, "Terrain snap", terrain_snap)
	name_edit = LineEdit.new()
	name_edit.text = "custom_map"
	name_edit.placeholder_text = "Map name"
	v.add_child(name_edit)
	var row3 := HBoxContainer.new()
	v.add_child(row3)
	button(row3, "Save", save_current)
	button(row3, "Load", load_current)
	button(row3, "Play", play_current)
	button(row3, "Main menu", back)
	status = Label.new()
	status.text = "No selection. Grid: 1m. Spawn marker sets test start."
	status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(status)

func button(parent: Node, title: String, action: Callable) -> void:
	var b := Button.new()
	b.text = title
	parent.add_child(b)
	b.pressed.connect(action)

func _process(delta: float) -> void:
	if looking:
		var move := Vector3.ZERO
		if Input.is_key_pressed(KEY_W): move -= camera.global_basis.z
		if Input.is_key_pressed(KEY_S): move += camera.global_basis.z
		if Input.is_key_pressed(KEY_A): move -= camera.global_basis.x
		if Input.is_key_pressed(KEY_D): move += camera.global_basis.x
		if Input.is_key_pressed(KEY_SPACE): move.y += 1
		if Input.is_key_pressed(KEY_C): move.y -= 1
		camera.position += move.normalized() * 35.0 * delta
	world.update_streaming(camera.position.x, camera.position.z)
	world.update_world(delta)

func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_RIGHT:
		looking = event.pressed
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED if looking else Input.MOUSE_MODE_VISIBLE
	elif event is InputEventMouseMotion and looking:
		camera.rotation.y -= event.relative.x * 0.003
		camera.rotation.x = clampf(camera.rotation.x - event.relative.y * 0.003, -1.5, 1.5)
	elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT and event.pressed:
		select_at(event.position)
	elif event is InputEventKey and event.pressed and not event.echo and not looking:
		if event.ctrl_pressed and event.keycode == KEY_Z:
			undo()
		elif event.ctrl_pressed and event.keycode == KEY_Y:
			redo()
		elif event.keycode == KEY_DELETE:
			delete_selected()
		elif selected >= 0:
			var key: int = event.keycode
			if key in [KEY_J, KEY_L, KEY_I, KEY_K, KEY_Q, KEY_E, KEY_EQUAL, KEY_MINUS, KEY_KP_ADD, KEY_KP_SUBTRACT, KEY_PAGEUP, KEY_PAGEDOWN]:
				checkpoint()
				var obj: Dictionary = objects[selected]
				var step := 1.0 if snap else 0.25
				if key == KEY_J: obj.position[0] -= step
				if key == KEY_L: obj.position[0] += step
				if key == KEY_I: obj.position[2] -= step
				if key == KEY_K: obj.position[2] += step
				if key == KEY_PAGEUP: obj.position[1] += step
				if key == KEY_PAGEDOWN: obj.position[1] -= step
				if key == KEY_Q: obj.rotation -= PI / 12.0
				if key == KEY_E: obj.rotation += PI / 12.0
				if key in [KEY_EQUAL, KEY_KP_ADD, KEY_MINUS, KEY_KP_SUBTRACT]:
					var factor := 1.1 if key in [KEY_EQUAL, KEY_KP_ADD] else 1.0 / 1.1
					for i in range(3): obj.scale[i] = clampf(float(obj.scale[i]) * factor, 0.1, 20.0)
				if key in [KEY_J, KEY_L, KEY_I, KEY_K]:
					obj.position[1] = world.get_terrain_height(obj.position[0], obj.position[2])
				rebuild()

func checkpoint() -> void:
	history.append(objects.duplicate(true))
	if history.size() > 100: history.pop_front()
	future.clear()

func undo() -> void:
	if history.is_empty(): return
	future.append(objects.duplicate(true))
	objects = history.pop_back()
	selected = -1
	rebuild()

func redo() -> void:
	if future.is_empty(): return
	history.append(objects.duplicate(true))
	objects = future.pop_back()
	selected = -1
	rebuild()

func place_object(type: String, pos: Vector3) -> void:
	if not Loader.TYPES.has(type): return
	checkpoint()
	if snap:
		pos.x = snappedf(pos.x, 1.0)
		pos.z = snappedf(pos.z, 1.0)
	pos.y = world.get_terrain_height(pos.x, pos.z)
	objects.append({"type": type, "position": [pos.x, pos.y, pos.z], "rotation": 0.0, "scale": [1.0, 1.0, 1.0]})
	selected = objects.size() - 1
	rebuild()

func place_at_aim() -> void:
	var center := get_viewport().get_visible_rect().size / 2.0
	var from := camera.project_ray_origin(center)
	var direction := camera.project_ray_normal(center)
	var query := PhysicsRayQueryParameters3D.create(from, from + direction * 2000, 1)
	var hit := get_world_3d().direct_space_state.intersect_ray(query)
	var pos: Vector3 = hit.get("position", from + direction * 30.0)
	place_object(Loader.TYPES[kind.selected], pos)

func select_at(screen_pos: Vector2) -> void:
	var from := camera.project_ray_origin(screen_pos)
	var query := PhysicsRayQueryParameters3D.create(from, from + camera.project_ray_normal(screen_pos) * 2000, 1)
	var hit := get_world_3d().direct_space_state.intersect_ray(query)
	var collider: Node = hit.get("collider")
	if collider == null: return
	for i in range(object_root.get_child_count()):
		if object_root.get_child(i).is_ancestor_of(collider):
			selected = i
			rebuild()
			return

func select_next() -> void:
	if objects.is_empty(): return
	selected = (selected + 1) % objects.size()
	rebuild()

func delete_selected() -> void:
	if selected < 0 or selected >= objects.size(): return
	checkpoint()
	objects.remove_at(selected)
	selected = -1
	rebuild()

func toggle_snap() -> void:
	snap = not snap
	update_status()

func terrain_snap() -> void:
	if selected < 0: return
	checkpoint()
	var p: Array = objects[selected].position
	p[1] = world.get_terrain_height(p[0], p[2])
	rebuild()

func rebuild() -> void:
	for child in object_root.get_children():
		object_root.remove_child(child)
		child.queue_free()
	for i in range(objects.size()):
		var node: Node3D = loader.create_object(object_root, objects[i])
		if i == selected:
			var tag := Label3D.new()
			tag.name = "Selection"
			tag.text = "▼ SELECTED"
			tag.billboard = BaseMaterial3D.BILLBOARD_ENABLED
			tag.no_depth_test = true
			tag.position.y = (Loader.SIZES.get(objects[i].type, Vector3(1, 0.3, 1)) as Vector3).y + 0.6
			node.add_child(tag)
	update_status()

func update_status() -> void:
	if not status: return
	var description := "None" if selected < 0 else "%d: %s" % [selected + 1, objects[selected].type]
	status.text = "Selected: %s | Grid: %s | Objects: %d" % [description, "1m" if snap else "off", objects.size()]

func save_current() -> bool:
	var ok: bool = loader.save_map(name_edit.text.strip_edges(), objects)
	status.text = "Saved to user://maps/%s.json" % name_edit.text if ok else loader.error
	return ok

func load_current() -> bool:
	var data: Dictionary = loader.load_map(name_edit.text.strip_edges())
	if data.is_empty():
		status.text = loader.error
		return false
	checkpoint()
	objects = data.objects.duplicate(true)
	selected = -1
	rebuild()
	status.text = "Loaded %s" % name_edit.text
	return true

func play_current() -> void:
	if not save_current(): return
	get_tree().root.set_meta("heartland_map", name_edit.text.strip_edges())
	get_tree().root.set_meta("heartland_launch", "play_custom")
	get_tree().change_scene_to_file("res://scenes/main.tscn")

func back() -> void:
	get_tree().change_scene_to_file("res://scenes/main_menu.tscn")
