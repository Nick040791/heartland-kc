extends Node3D

const WorldManager = preload("res://scripts/world_manager.gd")
const Loader = preload("res://scripts/custom_map_loader.gd")
const Props = preload("res://scripts/destructible_props.gd")
const MESH_DIR := "res://assets/meshes"    # user-authored destructible meshes
const MESH_DIR_USER := "user://meshes"     # where new meshes can be dropped
const REGISTRY_PATH := "user://meshes/destructible_meshes.json"

var loader = Loader.new()
var manager: WorldManager
var world: Node3D
var base_map: String = Loader.DEFAULT_BASE_MAP
var props = null                       # the active world's DestructibleProps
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
# Destructible mesh registry: [{ "name": "crate", "path": "res://...glb", "hp": 200.0 }]
var mesh_registry: Array = []
# Editor-only tuning for the next placed destructible.
var d_hp := 200.0
var d_scale := 1.0
var d_color := Color(0.46, 0.44, 0.40)
var map_select: OptionButton
var mesh_select: OptionButton
var hp_spin: SpinBox
var scale_spin: SpinBox
var file_edit: LineEdit
var mesh_status: Label
var mesh_paths: Array = []

func _ready() -> void:
	if DisplayServer.get_name() != "headless":
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	manager = WorldManager.new()
	manager.name = "WorldManager"
	add_child(manager)
	world = manager.switch_map(base_map)
	props = world.get("props")
	object_root = Node3D.new()
	object_root.name = "Objects"
	add_child(object_root)
	camera = Camera3D.new()
	add_child(camera)
	_frame_camera()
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
	_load_mesh_registry()

func _build_ui() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	var crosshair := Label.new()
	crosshair.text = "+"
	crosshair.set_anchors_preset(Control.PRESET_CENTER)
	crosshair.mouse_filter = Control.MOUSE_FILTER_IGNORE
	layer.add_child(crosshair)

	var tabs := TabContainer.new()
	tabs.position = Vector2(10, 10)
	tabs.custom_minimum_size = Vector2(430, 0)
	tabs.size = Vector2(430, 520)
	layer.add_child(tabs)

	tabs.add_child(_build_editor_tab())
	tabs.add_child(_build_destructible_tab())


func _build_editor_tab() -> Control:
	var panel := PanelContainer.new()
	panel.name = "Editor"
	var v := VBoxContainer.new()
	panel.add_child(v)

	var header := Label.new()
	header.text = "MAP EDITOR"
	v.add_child(header)

	var map_row := HBoxContainer.new()
	v.add_child(map_row)
	var map_label := Label.new()
	map_label.text = "Map:"
	map_row.add_child(map_label)
	map_select = OptionButton.new()
	for m in Loader.BASE_MAPS:
		map_select.add_item(String(m).to_upper())
		map_select.set_item_metadata(map_select.item_count - 1, String(m))
		if String(m) == base_map:
			map_select.select(map_select.item_count - 1)
	map_select.item_selected.connect(_on_map_selected)
	map_row.add_child(map_select)

	var help := Label.new()
	help.text = "Right mouse: look | WASD + Space/C: fly\nClick: select | I/J/K/L: move | Q/E: rotate\nPgUp/Dn: height | +/-: scale | Delete\nCtrl-Z/Y: undo/redo"
	v.add_child(help)

	var kind_row := HBoxContainer.new()
	v.add_child(kind_row)
	kind = OptionButton.new()
	kind.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	for t in Loader.TYPES + Loader.DESTRUCTIBLE_TYPES:
		kind.add_item(_type_label(String(t)))
	kind_row.add_child(kind)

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
	return panel


func _build_destructible_tab() -> Control:
	var panel := PanelContainer.new()
	panel.name = "Destructibles"
	var v := VBoxContainer.new()
	panel.add_child(v)

	var header := Label.new()
	header.text = "DESTRUCTIBLE MESHES"
	v.add_child(header)

	var help := Label.new()
	help.text = "Pick a mesh, tune HP/scale, then Place. Custom maps on any base map.\nDrop meshes in res://assets/meshes or user://meshes"
	help.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(help)

	var mesh_row := HBoxContainer.new()
	v.add_child(mesh_row)
	var ml := Label.new()
	ml.text = "Mesh:"
	mesh_row.add_child(ml)
	mesh_select = OptionButton.new()
	mesh_select.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mesh_select.item_selected.connect(_on_mesh_selected)
	mesh_row.add_child(mesh_select)

	var hp_row := HBoxContainer.new()
	v.add_child(hp_row)
	var hl := Label.new()
	hl.text = "HP:"
	hp_row.add_child(hl)
	hp_spin = SpinBox.new()
	hp_spin.min_value = 10.0
	hp_spin.max_value = 2000.0
	hp_spin.step = 10.0
	hp_spin.value = d_hp
	hp_spin.value_changed.connect(func(val): d_hp = float(val))
	hp_row.add_child(hp_spin)
	var sl := Label.new()
	sl.text = "  Scale:"
	hp_row.add_child(sl)
	scale_spin = SpinBox.new()
	scale_spin.min_value = 0.1
	scale_spin.max_value = 10.0
	scale_spin.step = 0.1
	scale_spin.value = d_scale
	scale_spin.value_changed.connect(func(val): d_scale = float(val))
	hp_row.add_child(scale_spin)

	var actions := HBoxContainer.new()
	v.add_child(actions)
	button(actions, "Place destructible", place_destructible)
	button(actions, "Register file…", register_mesh_file)

	file_edit = LineEdit.new()
	file_edit.placeholder_text = "res:// or user:// path to .glb/.mesh/.tscn"
	v.add_child(file_edit)
	mesh_status = Label.new()
	mesh_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	mesh_status.text = "No mesh selected."
	v.add_child(mesh_status)
	return panel


func _type_label(t: String) -> String:
	if t.begins_with("d_"):
		return "◆ " + t.substr(2).capitalize()
	return t.capitalize()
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
	manager.update_streaming(camera.position.x, camera.position.z)
	manager.update_world(delta)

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
					obj.position[1] = manager.get_terrain_height(obj.position[0], obj.position[2])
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
	if not (Loader.TYPES.has(type) or Loader.DESTRUCTIBLE_TYPES.has(type)): return
	checkpoint()
	if snap:
		pos.x = snappedf(pos.x, 1.0)
		pos.z = snappedf(pos.z, 1.0)
	pos.y = manager.get_terrain_height(pos.x, pos.z)
	var entry := {"type": type, "position": [pos.x, pos.y, pos.z], "rotation": 0.0, "scale": [1.0, 1.0, 1.0]}
	if Loader.DESTRUCTIBLE_TYPES.has(type):
		entry["hp"] = d_hp
	objects.append(entry)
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
	p[1] = manager.get_terrain_height(p[0], p[2])
	rebuild()

func rebuild() -> void:
	for child in object_root.get_children():
		object_root.remove_child(child)
		child.queue_free()
	for i in range(objects.size()):
		var node: Node3D = loader.create_object(object_root, objects[i], props)
		if i == selected:
			var tag := Label3D.new()
			tag.name = "Selection"
			tag.text = "▼ SELECTED"
			tag.billboard = BaseMaterial3D.BILLBOARD_ENABLED
			tag.no_depth_test = true
			var t_size: Vector3 = Loader.SIZES.get(objects[i].type, Loader.D_SIZE.get(objects[i].type, Vector3(1, 0.3, 1)))
			tag.position.y = t_size.y + 0.6
			node.add_child(tag)
	update_status()

func update_status() -> void:
	if not status: return
	var description := "None" if selected < 0 else "%d: %s" % [selected + 1, objects[selected].type]
	status.text = "Base: %s | Selected: %s | Grid: %s | Objects: %d" % [base_map, description, "1m" if snap else "off", objects.size()]

func save_current() -> bool:
	loader.base_map = base_map
	var ok: bool = loader.save_map(name_edit.text.strip_edges(), objects)
	status.text = "Saved to user://maps/%s.json" % name_edit.text if ok else loader.error
	return ok

func load_current() -> bool:
	var data: Dictionary = loader.load_map(name_edit.text.strip_edges())
	if data.is_empty():
		status.text = loader.error
		return false
	checkpoint()
	var saved_base := String(data.get("base_map", base_map))
	if saved_base != base_map and Loader.BASE_MAPS.has(saved_base):
		base_map = saved_base
		loader.base_map = base_map
		for i in range(map_select.item_count):
			if String(map_select.get_item_metadata(i)) == base_map:
				map_select.select(i)
				break
		_switch_base_map()
	objects = data.objects.duplicate(true)
	selected = -1
	rebuild()
	status.text = "Loaded %s (base: %s)" % [name_edit.text, base_map]
	return true

func play_current() -> void:
	if not save_current(): return
	get_tree().root.set_meta("heartland_map", name_edit.text.strip_edges())
	get_tree().root.set_meta("heartland_launch", "play_custom")
	get_tree().change_scene_to_file("res://scenes/main.tscn")

func back() -> void:
	get_tree().change_scene_to_file("res://scenes/main_menu.tscn")


# ------------------------------------------------------------------ maps ----
func _on_map_selected(idx: int) -> void:
	var m := String(map_select.get_item_metadata(idx))
	if m == base_map:
		return
	base_map = m
	_switch_base_map()
	update_status()


func _switch_base_map() -> void:
	if manager == null:
		return
	loader.base_map = base_map
	world = manager.switch_map(base_map)
	props = world.get("props") if world != null else null
	_frame_camera()
	selected = -1
	rebuild()


# -------------------------------------------------------- mesh registry ----
func _load_mesh_registry() -> void:
	mesh_registry.clear()
	if FileAccess.file_exists(REGISTRY_PATH):
		var f := FileAccess.open(REGISTRY_PATH, FileAccess.READ)
		if f:
			var parsed = JSON.parse_string(f.get_as_text())
			f.close()
			if parsed is Array:
				for e in parsed:
					if e is Dictionary and e.get("path") != null:
						mesh_registry.append(e)
	# User art first, then the dedicated folder, then the existing prop models so
	# the picker is never empty before the user adds their own meshes.
	_scan_mesh_dir(MESH_DIR_USER, true)
	_scan_mesh_dir(MESH_DIR, false)
	_scan_mesh_dir("res://assets/weapons", false)
	_refresh_mesh_select()


## Recursively collect mesh files; `user_dir` entries are the user's own art.
func _scan_mesh_dir(dir_path: String, user_dir: bool) -> void:
	var d := DirAccess.open(dir_path)
	if d == null:
		return
	d.list_dir_begin()
	var entry := d.get_next()
	while entry != "":
		var full := dir_path.path_join(entry)
		if d.current_is_dir():
			if entry != "." and entry != "..":
				_scan_mesh_dir(full, user_dir)
		elif entry.get_extension().to_lower() in ["glb", "gltf", "mesh", "tscn", "res"]:
			if not _registry_has(full):
				mesh_registry.append({
					"name": entry.get_basename(),
					"path": full,
					"hp": 200.0,
					"user": user_dir,
				})
		entry = d.get_next()
	d.list_dir_end()


func _registry_has(path: String) -> bool:
	for e in mesh_registry:
		if String(e.get("path", "")) == path:
			return true
	return false


func _save_mesh_registry() -> void:
	var user_entries: Array = []
	for e in mesh_registry:
		if bool(e.get("user", false)):
			user_entries.append({"name": e.get("name", ""), "path": e.get("path", ""), "hp": e.get("hp", 200.0)})
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(MESH_DIR_USER))
	var f := FileAccess.open(REGISTRY_PATH, FileAccess.WRITE)
	if f:
		f.store_string(JSON.stringify(user_entries, "  "))
		f.close()


func _refresh_mesh_select() -> void:
	if mesh_select == null:
		return
	var prev := mesh_select.selected
	mesh_select.clear()
	mesh_paths.clear()
	for e in mesh_registry:
		mesh_paths.append(String(e.get("path", "")))
		var tag := "* " if bool(e.get("user", false)) else ""
		mesh_select.add_item(tag + String(e.get("name", "mesh")))
	if mesh_select.item_count > 0:
		mesh_select.select(clampi(prev, 0, mesh_select.item_count - 1))
		_on_mesh_selected(mesh_select.selected)


func _on_mesh_selected(idx: int) -> void:
	if idx < 0 or idx >= mesh_registry.size():
		return
	var e: Dictionary = mesh_registry[idx]
	hp_spin.value = float(e.get("hp", 200.0))
	d_hp = float(hp_spin.value)
	if mesh_status:
		mesh_status.text = "%s\nHP %.0f" % [String(e.get("path", "")), d_hp]


## Register a mesh by path (drag a file into user://meshes, or type a res:// path).
func register_mesh_file() -> void:
	var path := file_edit.text.strip_edges()
	if path == "" or not ResourceLoader.exists(path):
		mesh_status.text = "Mesh path not found: %s" % path
		return
	if _registry_has(path):
		mesh_status.text = "Already registered."
		return
	mesh_registry.append({"name": path.get_file().get_basename(), "path": path, "hp": 200.0, "user": path.begins_with("user://")})
	_save_mesh_registry()
	_refresh_mesh_select()
	mesh_select.select(mesh_select.item_count - 1)
	mesh_status.text = "Registered %s" % path


## Place the currently selected mesh as a destructible at the aim point.
func place_destructible() -> void:
	if mesh_select == null or mesh_select.selected < 0 or mesh_select.selected >= mesh_paths.size():
		mesh_status.text = "No mesh selected."
		return
	var path: String = mesh_paths[mesh_select.selected]
	var center := get_viewport().get_visible_rect().size / 2.0
	var from := camera.project_ray_origin(center)
	var direction := camera.project_ray_normal(center)
	var query := PhysicsRayQueryParameters3D.create(from, from + direction * 2000, 1)
	var hit := get_world_3d().direct_space_state.intersect_ray(query)
	var pos: Vector3 = hit.get("position", from + direction * 30.0)
	checkpoint()
	if snap:
		pos.x = snappedf(pos.x, 1.0)
		pos.z = snappedf(pos.z, 1.0)
	pos.y = manager.get_terrain_height(pos.x, pos.z)
	objects.append({
		"type": "d_mesh",
		"mesh": path,
		"hp": d_hp,
		"position": [pos.x, pos.y, pos.z],
		"rotation": 0.0,
		"scale": [d_scale, d_scale, d_scale],
	})
	selected = objects.size() - 1
	rebuild()
	mesh_status.text = "Placed %s (%d objects)" % [path.get_file(), objects.size()]


## Frames the active map so the whole playable area is visible on load.
func _frame_camera() -> void:
	var gy: float = manager.get_terrain_height(0, 0)
	if world == null:
		camera.position = Vector3(0, gy + 60, 90)
		camera.look_at(Vector3(0, gy, 0), Vector3.UP)
		return
	var span := 220.0
	if world != null and world.get("terrain_max") != null and world.get("terrain_min") != null:
		var lo: Vector2 = world.get("terrain_min")
		var hi: Vector2 = world.get("terrain_max")
		span = clampf(Vector2(hi.x - lo.x, hi.y - lo.y).length() * 0.5, 90.0, 900.0)
	var dist := maxf(span * 0.75, 70.0)
	camera.position = Vector3(0.0, gy + dist * 0.75, dist)
	camera.look_at(Vector3(0.0, gy, 0.0), Vector3.UP)
