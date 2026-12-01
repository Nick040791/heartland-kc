extends CanvasLayer
## Minimal HUD for the Godot port.
##
## Replaces the browser build's DOM overlay (index.html#hud). Objectives and
## subtitles are driven by the campaign script through signals.

var objective_label: Label
var subtitle_label: Label
var health_bar: ProgressBar
var ammo_label: Label

var _subtitle_timer := 0.0


func _ready() -> void:
	var root := Control.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)

	objective_label = Label.new()
	objective_label.position = Vector2(24, 22)
	objective_label.add_theme_font_size_override("font_size", 16)
	objective_label.modulate = Color(1.0, 0.69, 0.23)
	root.add_child(objective_label)

	health_bar = ProgressBar.new()
	health_bar.position = Vector2(24, 52)
	health_bar.size = Vector2(180, 12)
	health_bar.max_value = 100.0
	health_bar.value = 100.0
	health_bar.show_percentage = false
	root.add_child(health_bar)

	ammo_label = Label.new()
	ammo_label.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	ammo_label.position = Vector2(-160, -48)
	ammo_label.add_theme_font_size_override("font_size", 20)
	root.add_child(ammo_label)

	subtitle_label = Label.new()
	subtitle_label.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	subtitle_label.position = Vector2(-320, -120)
	subtitle_label.size = Vector2(640, 60)
	subtitle_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	subtitle_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	subtitle_label.add_theme_font_size_override("font_size", 17)
	subtitle_label.visible = false
	root.add_child(subtitle_label)


func _process(delta: float) -> void:
	if _subtitle_timer > 0.0:
		_subtitle_timer -= delta
		if _subtitle_timer <= 0.0:
			subtitle_label.visible = false


func show_objective(title: String, detail: String) -> void:
	objective_label.text = "%s // %s" % [title, detail]


func show_subtitle(speaker: String, line: String, seconds := 4.5) -> void:
	subtitle_label.text = ("%s: %s" % [speaker, line]) if speaker != "" else line
	subtitle_label.visible = true
	_subtitle_timer = seconds


func update_vitals(health: float, armor: float) -> void:
	health_bar.value = clampf(health, 0.0, 100.0)


func update_ammo(name: String, count: int, capacity: int, armed: bool) -> void:
	ammo_label.text = "%s  %d/%d%s" % [name, count, capacity, "" if armed else "  [HOLSTERED]"]
