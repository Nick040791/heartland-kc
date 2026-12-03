extends Control

func _ready() -> void:
	# Preserve existing command-line multiplayer quick launches.
	for arg in OS.get_cmdline_user_args():
		if arg == "--host" or arg.begins_with("--join=") or arg.begins_with("--mp-mode=") or arg.begins_with("--mp-map="):
			get_tree().change_scene_to_file("res://scenes/main.tscn")
			return
	if DisplayServer.get_name() != "headless":
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	var bg := ColorRect.new()
	bg.color = Color(0.035, 0.045, 0.06)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(bg)
	var center := CenterContainer.new()
	center.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(center)
	var list := VBoxContainer.new()
	list.custom_minimum_size = Vector2(360, 0)
	list.add_theme_constant_override("separation", 12)
	center.add_child(list)
	var title := Label.new()
	title.text = "HEARTLAND KC"
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.add_theme_font_size_override("font_size", 36)
	list.add_child(title)
	var first: Button = null
	for item in [["CAMPAIGN", "campaign"], ["MULTIPLAYER", "multiplayer"], ["MAP EDITOR", "editor"], ["SETTINGS", "settings"], ["QUIT", "quit"]]:
		var button := Button.new()
		button.text = item[0]
		button.custom_minimum_size.y = 42
		list.add_child(button)
		button.pressed.connect(_choose.bind(String(item[1])))
		if first == null:
			first = button
	first.grab_focus()

func _choose(choice: String) -> void:
	if choice == "quit":
		# The main menu never builds a world, so there is nothing to release.
		get_tree().quit()
	elif choice == "editor":
		get_tree().change_scene_to_file("res://scenes/map_editor.tscn")
	else:
		get_tree().root.set_meta("heartland_launch", choice)
		get_tree().change_scene_to_file("res://scenes/main.tscn")
