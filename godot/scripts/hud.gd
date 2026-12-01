extends CanvasLayer
## Tactical HUD for HEARTLAND 26 (Godot 4 port).
##
## Replaces index.html#hud: objective card, BF ticket bar, announcements,
## crosshair + hitmarker, magnified scope lens, live 2D minimap, vitals,
## tactical pills, weapon & ammo readout, and campaign subtitles.

class MinimapControl extends Control:
	var player_pos := Vector3.ZERO
	var player_yaw := 0.0
	var zones: Array = []
	var allies: Array = []
	var hostiles: Array = []
	var tagged: Dictionary = {}
	var landmarks: Dictionary = {}
	var jammed := false

	func _draw() -> void:
		var r := size * 0.5
		var radius := minf(r.x, r.y)
		draw_circle(r, radius, Color(0.05, 0.07, 0.10, 0.85))
		draw_arc(r, radius - 1.5, 0.0, TAU, 40, Color(0.34, 0.90, 0.76, 0.6), 2.0)

		if jammed:
			return

		var scale := 0.28
		var rot := -player_yaw
		var to_map := func(wx: float, wz: float) -> Vector2:
			var dx := (wx - player_pos.x) * scale
			var dz := (wz - player_pos.z) * scale
			var rx := dx * cos(rot) - dz * sin(rot)
			var rz := dx * sin(rot) + dz * cos(rot)
			return r + Vector2(rx, rz)

		for a in landmarks.values():
			var p: Vector2 = to_map.call(float(a["x"]), float(a["z"]))
			if p.distance_to(r) < radius - 6.0:
				draw_rect(Rect2(p - Vector2(2, 2), Vector2(4, 4)), Color(1.0, 0.7, 0.23, 0.6))

		for z in zones:
			var p: Vector2 = to_map.call(float(z["x"]), float(z["z"]))
			var col := Color(0.29, 0.56, 0.85) if z["owner"] == "player" else (Color(0.85, 0.29, 0.29) if z["owner"] == "enemy" else Color(0.6, 0.64, 0.7))
			if p.distance_to(r) < radius - 4.0:
				draw_circle(p, 5.0, col)

		for al in allies:
			if is_instance_valid(al):
				var p: Vector2 = to_map.call((al as Node3D).global_position.x, (al as Node3D).global_position.z)
				if p.distance_to(r) < radius - 4.0:
					draw_circle(p, 3.0, Color(0.36, 0.77, 1.0))

		for hs in hostiles:
			if is_instance_valid(hs):
				var p: Vector2 = to_map.call((hs as Node3D).global_position.x, (hs as Node3D).global_position.z)
				if p.distance_to(r) < radius - 4.0:
					draw_circle(p, 3.0, Color(1.0, 0.32, 0.28))

		for target in tagged:
			if is_instance_valid(target):
				var p: Vector2 = to_map.call(target.global_position.x, target.global_position.z)
				if p.distance_to(r) < radius - 7.0:
					draw_arc(p, 6.0, 0.0, TAU, 12, Color(1.0, 0.85, 0.1), 2.0)

		# Player triangle pointing up
		var pts := PackedVector2Array([r + Vector2(0, -6), r + Vector2(4.5, 5), r + Vector2(-4.5, 5)])
		draw_colored_polygon(pts, Color(0.95, 0.98, 1.0))


class TankSight extends Control:
	func _draw() -> void:
		var center := size * 0.5
		var radius := minf(size.x, size.y) * 0.29
		var col := Color(0.65, 1.0, 0.72, 0.9)
		draw_arc(center, radius, 0.0, TAU, 64, col, 2.0, true)
		draw_line(center + Vector2(-60, 0), center + Vector2(60, 0), col, 2.0)
		draw_line(center + Vector2(0, -60), center + Vector2(0, 60), col, 2.0)
		for i in range(-2, 3):
			var x := float(i) * 20.0
			draw_line(center + Vector2(x, -6), center + Vector2(x, 6), col, 1.5)


class DamageOverlay extends Control:
	var strength := 0.0
	var bearing := 0.0
	var has_direction := false

	func _draw() -> void:
		if strength <= 0.0:
			return
		var center := size * 0.5
		# Translucent edge bands, fading inwards; independent of HUD mode.
		for i in range(8):
			var inset := float(i) * 7.0
			var alpha := strength * 0.055 * (1.0 - float(i) / 8.0)
			draw_rect(Rect2(Vector2(inset, inset), size - Vector2.ONE * inset * 2.0), Color(0.75, 0.0, 0.0, alpha), false, 14.0)
		if has_direction:
			var radii := center - Vector2(18, 18)
			var points := PackedVector2Array()
			for i in range(21):
				var angle := bearing - 0.22 + 0.44 * float(i) / 20.0
				points.append(center + Vector2(cos(angle) * radii.x, sin(angle) * radii.y))
			draw_polyline(points, Color(1.0, 0.15, 0.10, strength), 7.0, true)


var objective_box: PanelContainer
var objective_label: Label
var subtitle_label: Label
var banner_box: Control
var banner_title: Label
var banner_sub: Label
var bf_bar: Control
var bf_label: Label
var health_bar: ProgressBar
var armor_bar: ProgressBar
var ammo_box: PanelContainer
var ammo_label: Label
var pills_box: PanelContainer
var pills_label: Label
var prompt_label: Label
var clock_box: PanelContainer
var clock_label: Label
var compass_box: PanelContainer
var compass_label: Label
var damage_dir_label: Label
var damage_overlay: DamageOverlay
var vehicle_box: PanelContainer
var vehicle_label: Label
var tank_sight: TankSight
var crosshair_root: Control
var hitmarker_root: Control
var scope_root: Control
var minimap: MinimapControl

var hardcore_mode := false
var _drone_hud_timer := 0.0
var _drone_was_active := false
var _subtitle_timer := 0.0
var _banner_timer := 0.0
var _hitmarker_timer := 0.0
var _damage_dir_timer := 0.0


class ScopeOverlay extends Control:
	func _draw() -> void:
		var center := size * 0.5
		var radius := minf(size.x, size.y) * 0.42
		if radius <= 4.0:
			return
		var mask_col := Color(0.01, 0.015, 0.02, 0.96)
		# Dark aperture mask around the circular scope lens
		draw_rect(Rect2(Vector2.ZERO, Vector2(center.x - radius, size.y)), mask_col)
		draw_rect(Rect2(Vector2(center.x + radius, 0.0), Vector2(size.x - (center.x + radius), size.y)), mask_col)
		draw_rect(Rect2(Vector2(center.x - radius, 0.0), Vector2(radius * 2.0, center.y - radius)), mask_col)
		draw_rect(Rect2(Vector2(center.x - radius, center.y + radius), Vector2(radius * 2.0, size.y - (center.y + radius))), mask_col)
		draw_arc(center, radius * 1.24, 0.0, TAU, 96, mask_col, radius * 0.48, true)
		draw_arc(center, radius, 0.0, TAU, 96, Color(0.08, 0.10, 0.14, 0.98), 4.0, true)

		var line_col := Color(0.04, 0.05, 0.07, 0.92)
		# Fine crosshairs + thick outer duplex posts
		draw_line(Vector2(center.x - radius, center.y), Vector2(center.x + radius, center.y), line_col, 1.5)
		draw_line(Vector2(center.x, center.y - radius), Vector2(center.x, center.y + radius), line_col, 1.5)
		draw_line(Vector2(center.x - radius, center.y), Vector2(center.x - radius * 0.45, center.y), line_col, 4.5)
		draw_line(Vector2(center.x + radius * 0.45, center.y), Vector2(center.x + radius, center.y), line_col, 4.5)
		draw_line(Vector2(center.x, center.y + radius * 0.45), Vector2(center.x, center.y + radius), line_col, 4.5)
		# Mil-dot stadia ticks
		for k in range(1, 4):
			var d := radius * 0.12 * float(k)
			draw_line(Vector2(center.x - d, center.y - 5.0), Vector2(center.x - d, center.y + 5.0), line_col, 1.5)
			draw_line(Vector2(center.x + d, center.y - 5.0), Vector2(center.x + d, center.y + 5.0), line_col, 1.5)
			draw_line(Vector2(center.x - 5.0, center.y + d), Vector2(center.x + 5.0, center.y + d), line_col, 1.5)
		draw_circle(center, 2.6, Color(1.0, 0.22, 0.16, 0.95))


func _make_pill_style() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.05, 0.07, 0.11, 0.74)
	sb.corner_radius_top_left = 6
	sb.corner_radius_top_right = 6
	sb.corner_radius_bottom_left = 6
	sb.corner_radius_bottom_right = 6
	sb.content_margin_left = 10.0
	sb.content_margin_right = 10.0
	sb.content_margin_top = 4.0
	sb.content_margin_bottom = 4.0
	return sb


func _make_badge(parent: Control) -> PanelContainer:
	var p := PanelContainer.new()
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	p.add_theme_stylebox_override("panel", _make_pill_style())
	parent.add_child(p)
	return p


func _ready() -> void:
	var root := Control.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)

	objective_box = _make_badge(root)
	objective_box.anchor_left = 0.0
	objective_box.anchor_right = 0.0
	objective_box.anchor_top = 0.0
	objective_box.anchor_bottom = 0.0
	objective_box.offset_left = 18.0
	objective_box.offset_top = 18.0
	objective_label = Label.new()
	objective_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	objective_label.add_theme_font_size_override("font_size", 15)
	objective_label.modulate = Color(1.0, 0.74, 0.28)
	objective_box.add_child(objective_label)

	clock_box = _make_badge(root)
	clock_box.anchor_left = 1.0
	clock_box.anchor_right = 1.0
	clock_box.anchor_top = 0.0
	clock_box.anchor_bottom = 0.0
	clock_box.offset_left = -220.0
	clock_box.offset_right = -18.0
	clock_box.offset_top = 16.0
	clock_box.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	clock_label = Label.new()
	clock_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	clock_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	clock_label.add_theme_font_size_override("font_size", 14)
	clock_label.modulate = Color(0.84, 0.90, 0.98)
	clock_box.add_child(clock_label)

	# BF Top Bar
	bf_bar = PanelContainer.new()
	bf_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bf_bar.anchor_left = 0.5
	bf_bar.anchor_right = 0.5
	bf_bar.anchor_top = 0.0
	bf_bar.anchor_bottom = 0.0
	bf_bar.offset_left = -310.0
	bf_bar.offset_right = 310.0
	bf_bar.offset_top = 14.0
	bf_bar.offset_bottom = 50.0
	bf_bar.grow_horizontal = Control.GROW_DIRECTION_BOTH
	bf_bar.add_theme_stylebox_override("panel", _make_pill_style())
	bf_bar.visible = false
	root.add_child(bf_bar)
	bf_label = Label.new()
	bf_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bf_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	bf_label.add_theme_font_size_override("font_size", 15)
	bf_bar.add_child(bf_label)

	compass_box = _make_badge(root)
	compass_box.anchor_left = 0.5
	compass_box.anchor_right = 0.5
	compass_box.anchor_top = 0.0
	compass_box.anchor_bottom = 0.0
	compass_box.offset_left = -64.0
	compass_box.offset_right = 64.0
	compass_box.offset_top = 18.0
	compass_box.grow_horizontal = Control.GROW_DIRECTION_BOTH
	compass_label = Label.new()
	compass_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	compass_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	compass_label.add_theme_font_size_override("font_size", 13)
	compass_label.modulate = Color(0.90, 0.95, 1.0, 0.96)
	compass_label.text = "N  000°"
	compass_box.add_child(compass_label)

	damage_dir_label = Label.new()
	damage_dir_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	damage_dir_label.anchor_left = 0.5
	damage_dir_label.anchor_right = 0.5
	damage_dir_label.anchor_top = 0.5
	damage_dir_label.anchor_bottom = 0.5
	damage_dir_label.offset_left = -120.0
	damage_dir_label.offset_right = 120.0
	damage_dir_label.offset_top = -68.0
	damage_dir_label.offset_bottom = -40.0
	damage_dir_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	damage_dir_label.add_theme_font_size_override("font_size", 18)
	damage_dir_label.modulate = Color(1.0, 0.24, 0.20, 0.95)
	damage_dir_label.visible = false
	root.add_child(damage_dir_label)

	# Center Banner
	banner_box = PanelContainer.new()
	banner_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	banner_box.anchor_left = 0.5
	banner_box.anchor_right = 0.5
	banner_box.anchor_top = 0.0
	banner_box.anchor_bottom = 0.0
	banner_box.offset_left = -250.0
	banner_box.offset_right = 250.0
	banner_box.offset_top = 94.0
	banner_box.offset_bottom = 162.0
	banner_box.grow_horizontal = Control.GROW_DIRECTION_BOTH
	banner_box.visible = false
	root.add_child(banner_box)
	var bvb := VBoxContainer.new()
	bvb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	banner_box.add_child(bvb)
	banner_title = Label.new()
	banner_title.mouse_filter = Control.MOUSE_FILTER_IGNORE
	banner_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	banner_title.add_theme_font_size_override("font_size", 22)
	banner_title.modulate = Color(1.0, 0.78, 0.32)
	bvb.add_child(banner_title)
	banner_sub = Label.new()
	banner_sub.mouse_filter = Control.MOUSE_FILTER_IGNORE
	banner_sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	banner_sub.add_theme_font_size_override("font_size", 14)
	bvb.add_child(banner_sub)

	# Vitals + Minimap (bottom-left)
	health_bar = ProgressBar.new()
	health_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	health_bar.anchor_left = 0.0
	health_bar.anchor_right = 0.0
	health_bar.anchor_top = 1.0
	health_bar.anchor_bottom = 1.0
	health_bar.offset_left = 24.0
	health_bar.offset_right = 204.0
	health_bar.offset_top = -196.0
	health_bar.offset_bottom = -184.0
	health_bar.max_value = 100.0
	health_bar.value = 100.0
	health_bar.show_percentage = false
	health_bar.modulate = Color(0.32, 0.92, 0.56)
	root.add_child(health_bar)

	armor_bar = ProgressBar.new()
	armor_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	armor_bar.anchor_left = 0.0
	armor_bar.anchor_right = 0.0
	armor_bar.anchor_top = 1.0
	armor_bar.anchor_bottom = 1.0
	armor_bar.offset_left = 24.0
	armor_bar.offset_right = 204.0
	armor_bar.offset_top = -178.0
	armor_bar.offset_bottom = -168.0
	armor_bar.max_value = 100.0
	armor_bar.value = 50.0
	armor_bar.show_percentage = false
	armor_bar.modulate = Color(0.38, 0.72, 1.0)
	root.add_child(armor_bar)

	minimap = MinimapControl.new()
	minimap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	minimap.anchor_left = 0.0
	minimap.anchor_right = 0.0
	minimap.anchor_top = 1.0
	minimap.anchor_bottom = 1.0
	minimap.offset_left = 24.0
	minimap.offset_right = 164.0
	minimap.offset_top = -162.0
	minimap.offset_bottom = -22.0
	root.add_child(minimap)

	# Weapon & Pills (bottom-right, auto-growing left from right margin)
	pills_box = _make_badge(root)
	pills_box.anchor_left = 1.0
	pills_box.anchor_right = 1.0
	pills_box.anchor_top = 1.0
	pills_box.anchor_bottom = 1.0
	pills_box.offset_left = -560.0
	pills_box.offset_right = -18.0
	pills_box.offset_top = -86.0
	pills_box.offset_bottom = -58.0
	pills_box.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	pills_box.grow_vertical = Control.GROW_DIRECTION_BEGIN
	pills_label = Label.new()
	pills_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	pills_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	pills_label.add_theme_font_size_override("font_size", 13)
	pills_label.modulate = Color(0.75, 0.90, 1.0)
	pills_box.add_child(pills_label)

	ammo_box = _make_badge(root)
	ammo_box.anchor_left = 1.0
	ammo_box.anchor_right = 1.0
	ammo_box.anchor_top = 1.0
	ammo_box.anchor_bottom = 1.0
	ammo_box.offset_left = -420.0
	ammo_box.offset_right = -18.0
	ammo_box.offset_top = -52.0
	ammo_box.offset_bottom = -16.0
	ammo_box.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	ammo_box.grow_vertical = Control.GROW_DIRECTION_BEGIN
	ammo_label = Label.new()
	ammo_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ammo_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	ammo_label.add_theme_font_size_override("font_size", 19)
	ammo_box.add_child(ammo_label)

	# Prompt + Subtitles (bottom-center)
	prompt_label = Label.new()
	prompt_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	prompt_label.anchor_left = 0.5
	prompt_label.anchor_right = 0.5
	prompt_label.anchor_top = 1.0
	prompt_label.anchor_bottom = 1.0
	prompt_label.offset_left = -180.0
	prompt_label.offset_right = 180.0
	prompt_label.offset_top = -170.0
	prompt_label.offset_bottom = -142.0
	prompt_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	prompt_label.add_theme_font_size_override("font_size", 16)
	prompt_label.modulate = Color(0.35, 0.94, 0.78)
	prompt_label.visible = false
	root.add_child(prompt_label)

	subtitle_label = Label.new()
	subtitle_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	subtitle_label.anchor_left = 0.5
	subtitle_label.anchor_right = 0.5
	subtitle_label.anchor_top = 1.0
	subtitle_label.anchor_bottom = 1.0
	subtitle_label.offset_left = -340.0
	subtitle_label.offset_right = 340.0
	subtitle_label.offset_top = -120.0
	subtitle_label.offset_bottom = -56.0
	subtitle_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	subtitle_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	subtitle_label.add_theme_font_size_override("font_size", 17)
	subtitle_label.visible = false
	root.add_child(subtitle_label)

	vehicle_box = _make_badge(root)
	vehicle_box.anchor_left = 1.0
	vehicle_box.anchor_right = 1.0
	vehicle_box.anchor_top = 1.0
	vehicle_box.anchor_bottom = 1.0
	vehicle_box.offset_left = -430.0
	vehicle_box.offset_right = -18.0
	vehicle_box.offset_top = -170.0
	vehicle_box.offset_bottom = -92.0
	vehicle_box.visible = false
	vehicle_label = Label.new()
	vehicle_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	vehicle_label.add_theme_font_size_override("font_size", 16)
	vehicle_box.add_child(vehicle_label)
	_build_crosshair(root)
	_build_scope(root)
	tank_sight = TankSight.new()
	tank_sight.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tank_sight.set_anchors_preset(Control.PRESET_FULL_RECT)
	tank_sight.visible = false
	root.add_child(tank_sight)
	damage_overlay = DamageOverlay.new()
	damage_overlay.mouse_filter = Control.MOUSE_FILTER_IGNORE
	damage_overlay.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.add_child(damage_overlay)



func _build_crosshair(root: Control) -> void:
	crosshair_root = Control.new()
	crosshair_root.set_anchors_preset(Control.PRESET_CENTER)
	crosshair_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(crosshair_root)
	for pos in [Vector2(-1, -14), Vector2(-1, 6), Vector2(-14, -1), Vector2(6, -1)]:
		var sz := Vector2(2, 8) if pos.x == -1 else Vector2(8, 2)
		var border := ColorRect.new()
		border.color = Color(0.04, 0.05, 0.08, 0.78)
		border.position = pos - Vector2.ONE
		border.size = sz + Vector2(2, 2)
		border.mouse_filter = Control.MOUSE_FILTER_IGNORE
		crosshair_root.add_child(border)
		var tick := ColorRect.new()
		tick.color = Color(0.98, 0.99, 1.0, 0.92)
		tick.position = pos
		tick.size = sz
		tick.mouse_filter = Control.MOUSE_FILTER_IGNORE
		crosshair_root.add_child(tick)

	hitmarker_root = Control.new()
	hitmarker_root.visible = false
	hitmarker_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	crosshair_root.add_child(hitmarker_root)
	for ofs in [Vector2(-8, -8), Vector2(4, -8), Vector2(-8, 4), Vector2(4, 4)]:
		var hm := ColorRect.new()
		hm.color = Color(1.0, 0.9, 0.3)
		hm.position = ofs
		hm.size = Vector2(4, 4)
		hm.mouse_filter = Control.MOUSE_FILTER_IGNORE
		hitmarker_root.add_child(hm)


func _build_scope(root: Control) -> void:
	scope_root = ScopeOverlay.new()
	scope_root.set_anchors_preset(Control.PRESET_FULL_RECT)
	scope_root.visible = false
	scope_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(scope_root)


func _process(delta: float) -> void:
	if _subtitle_timer > 0.0:
		_subtitle_timer -= delta
		if _subtitle_timer <= 0.0:
			subtitle_label.visible = false
	if _banner_timer > 0.0:
		_banner_timer -= delta
		if _banner_timer <= 0.0:
			banner_box.visible = false
	if _hitmarker_timer > 0.0:
		_hitmarker_timer -= delta
		if _hitmarker_timer <= 0.0:
			hitmarker_root.visible = false
	if _damage_dir_timer > 0.0:
		_damage_dir_timer -= delta
		if damage_overlay:
			damage_overlay.strength = clampf(_damage_dir_timer / 0.7, 0.0, 1.0)
			damage_overlay.queue_redraw()
		if _damage_dir_timer <= 0.0 and damage_dir_label:
			damage_dir_label.visible = false


func set_hardcore_mode(enabled: bool) -> void:
	hardcore_mode = enabled
	minimap.visible = not enabled
	health_bar.visible = not enabled
	armor_bar.visible = not enabled
	ammo_label.visible = not enabled
	if ammo_box:
		ammo_box.visible = not enabled
	if compass_label:
		compass_label.visible = not enabled
	if compass_box:
		compass_box.visible = not enabled
	if enabled:
		crosshair_root.visible = false


func show_damage_direction(player_pos: Vector3, player_yaw: float, source_pos: Vector3) -> void:
	if damage_dir_label == null:
		return
	var to_src := Vector2(source_pos.x - player_pos.x, source_pos.z - player_pos.z)
	_damage_dir_timer = 0.70
	damage_overlay.strength = 1.0
	damage_overlay.has_direction = to_src.length_squared() >= 0.01
	damage_overlay.queue_redraw()
	if not damage_overlay.has_direction:
		damage_dir_label.visible = false
		return
	to_src = to_src.normalized()
	var fwd := Vector2(-sin(player_yaw), -cos(player_yaw))
	var right := Vector2(cos(player_yaw), -sin(player_yaw))
	var fdot := to_src.dot(fwd)
	var rdot := to_src.dot(right)
	damage_overlay.bearing = atan2(-fdot, rdot)
	damage_overlay.queue_redraw()
	if absf(fdot) >= absf(rdot):
		damage_dir_label.text = "▲ INCOMING FRONT ▲" if fdot >= 0.0 else "▼ INCOMING REAR ▼"
	else:
		damage_dir_label.text = "▶ INCOMING RIGHT ▶" if rdot >= 0.0 else "◀ INCOMING LEFT ◀"
	damage_dir_label.visible = true
	_damage_dir_timer = 0.70


func show_objective(title: String, detail: String) -> void:
	objective_label.text = "%s // %s" % [title, detail]


func show_subtitle(speaker: String, line: String, seconds: float = 4.5) -> void:
	subtitle_label.text = ("%s: %s" % [speaker, line]) if speaker != "" else line
	subtitle_label.visible = true
	_subtitle_timer = seconds


func show_banner(title: String, sub: String, seconds: float = 3.2) -> void:
	banner_title.text = title
	banner_sub.text = sub
	banner_box.visible = true
	_banner_timer = seconds


func show_hitmarker(killed: bool) -> void:
	_hitmarker_timer = 0.16
	hitmarker_root.visible = true
	var col := Color(1.0, 0.25, 0.22) if killed else Color(1.0, 0.95, 0.65)
	for c in hitmarker_root.get_children():
		(c as ColorRect).color = col


func update_vitals(health: float, armor: float) -> void:
	health_bar.value = clampf(health, 0.0, 100.0)
	armor_bar.value = clampf(armor, 0.0, 100.0)


func update_ammo(wname: String, count: int, capacity: int, armed: bool, reloading: bool = false) -> void:
	if not armed:
		ammo_label.text = "%s  %d/%d  [HOLSTERED - U or 1-3]" % [wname, count, capacity]
	elif reloading:
		ammo_label.text = "%s  RELOADING..." % wname
	else:
		ammo_label.text = "%s  %d/%d" % [wname, count, capacity]


func update_tactical(stance_txt: String, grenades: int, flash_on: bool, optic_name: String, clock_txt: String, show_scope: bool, show_crosshair: bool, interact_hint: String = "") -> void:
	pills_label.text = "%s · GREN %d [G] · %s · %s [P] · SHOULDER [MMB] · [TAB] MENU" % [stance_txt, grenades, "LIGHT ON [L]" if flash_on else "LIGHT OFF [L]", optic_name]
	clock_label.text = clock_txt
	scope_root.visible = show_scope
	crosshair_root.visible = (not hardcore_mode) and show_crosshair and not show_scope
	prompt_label.visible = interact_hint != ""
	prompt_label.text = interact_hint


func update_bf_bar(data: Dictionary) -> void:
	var vis := bool(data.get("visible", false))
	bf_bar.visible = vis
	if objective_box:
		objective_box.offset_top = 60.0 if vis else 18.0
	if compass_box:
		compass_box.offset_top = 60.0 if vis else 18.0
	if not vis:
		return
	var mode_str := String(data.get("mode", "CONQUEST"))
	var map_str := String(data.get("map_id", "HEARTLAND"))
	var blue_val := int(data.get("blue", 200))
	var red_val := int(data.get("red", 200))
	var sub_str := String(data.get("sub_status", ""))
	var txt := ""
	if mode_str == "TDM":
		txt = "TDM (%s) | KILLS %d vs %d (%s)" % [map_str, blue_val, red_val, sub_str]
	elif mode_str == "CTF":
		txt = "CTF (%s) | CAPS %d vs %d (TO 3) | %s" % [map_str, blue_val, red_val, sub_str]
	elif mode_str == "BASE_DEFENSE":
		txt = "DEFENSE (%s) | CORE %d%% | HOSTILES %d | %s" % [map_str, blue_val, red_val, sub_str]
	else:
		txt = "CONQUEST (%s) | BLUE %d vs RED %d | %s" % [map_str, blue_val, red_val, sub_str]
	if bool(data.get("ew_jammed", false)):
		txt += "  [EW JAMMED]"
	var net_peers := int(data.get("net_peers", 0))
	if net_peers > 0:
		txt += "  |  NET %d ONLINE" % (1 + net_peers)
	bf_label.text = txt
	minimap.jammed = bool(data.get("ew_jammed", false))
	minimap.zones = data.get("zones", [])


func update_minimap(pos: Vector3, yaw: float, landmarks: Dictionary, allies: Array, hostiles: Array) -> void:
	if compass_label:
		var deg := int(round(fposmod(rad_to_deg(-yaw), 360.0))) % 360
		var dirs := ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
		var card: String = dirs[int(floor((float(deg) + 22.5) / 45.0)) % 8]
		compass_label.text = "%s  %03d°" % [card, deg]
	minimap.player_pos = pos
	minimap.player_yaw = yaw
	minimap.landmarks = landmarks
	minimap.allies = allies
	minimap.hostiles = hostiles
	minimap.queue_redraw()


func update_vehicle(v: Node) -> void:
	var active := is_instance_valid(v) and bool(v.get("alive"))
	vehicle_box.visible = active
	tank_sight.visible = active and String(v.get("kind")) == "tank" and not bool(v.get("_third_person_cam"))
	if not active:
		return
	var kind := String(v.get("kind"))
	var speed := Vector3(v.velocity).length() * 3.6
	var hp := int(v.get("health"))
	var max_hp := int(v.get("max_health"))
	if kind == "heli" or kind == "plane":
		var throttle: float = v._plane_throttle if kind == "plane" else v._heli_lift
		var hdg := int(round(fposmod(rad_to_deg(-v.global_rotation.y), 360.0))) % 360
		vehicle_label.text = "%s  HP %d/%d\nALT %.0f m  SPD %.0f km/h\nPITCH %+.0f°  %s %+.0f%%  HDG %03d°" % [kind.to_upper(), hp, max_hp, v.global_position.y, speed, rad_to_deg(v.global_rotation.x + v._visual.rotation.x), "THR" if kind == "plane" else "LIFT", throttle * 100.0, hdg]
	elif kind == "tank":
		vehicle_label.text = "TANK  HP %d/%d  SPD %.0f km/h\nTURRET %+.0f°  MAIN: UNLIMITED  ZOOM %.1fx" % [hp, max_hp, speed, rad_to_deg(v._turret.rotation.y), 70.0 / v._cam_cockpit.fov if not v._third_person_cam else 1.0]
	else:
		var gear := "R" if v._speed < -0.5 else ("N" if absf(v._speed) < 0.5 else str(mini(4, 1 + int(absf(v._speed) / 7.0))))
		var rpm := 800 + int(absf(v._speed) * 115.0)
		vehicle_label.text = "%s  HP %d/%d\n%.0f km/h  GEAR %s  RPM ~%d" % [kind.to_upper(), hp, max_hp, speed, gear, rpm]


func update_drone(player: Node, delta: float) -> void:
	minimap.tagged = player.tagged_enemies
	var active := is_instance_valid(player.drone)
	if active != _drone_was_active:
		_drone_hud_timer = 0.0
	_drone_was_active = active
	if not active and (player.tagged_enemies.is_empty() or is_instance_valid(player.active_vehicle)):
		return
	vehicle_box.visible = true
	_drone_hud_timer -= delta
	if _drone_hud_timer > 0.0:
		return
	_drone_hud_timer = 0.2
	if not active:
		vehicle_label.text = "TAGGED ENEMIES: %d" % player.tagged_enemies.size()
		return
	var craft: Node3D = player.drone
	vehicle_label.text = "DRONE  BAT %d%%  ALT %.0f m  DIST %.0f m\nTAGGED %d  |  AIM: TAG  X: DETONATE  F: EXIT" % [int(100.0 * craft.battery / craft.MAX_BATTERY), craft.global_position.y, craft.global_position.distance_to(player.global_position), player.tagged_enemies.size()]
