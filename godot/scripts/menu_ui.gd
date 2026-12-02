extends CanvasLayer
const WeaponsData = preload("res://scripts/weapons_data.gd")
## Tabbed Main / Pause Menu (Campaign, Multiplayer, Loadout/Gunsmith, Settings).
##
## Hidden during headless boot so automated tests start straight into Act I;
## opens automatically in windowed interactive launch when no CLI MP flags are used,
## and toggles at any time with Esc / Tab.

signal start_campaign_requested
signal continue_campaign_requested
signal start_freeroam_requested
signal start_battlefield_requested(mode_id: String, map_id: String, ruleset_id: String, team: String)
signal host_mp_requested(port: int, callsign: String, team: String, mode_id: String, map_id: String, ruleset_id: String, max_players: int)
signal join_mp_requested(address: String, port: int, callsign: String, team: String)
signal disconnect_mp_requested
signal quit_game_requested

const FOV_CHOICES := [65.0, 70.0, 80.0, 90.0]
const SENS_CHOICES := [0.0014, 0.0022, 0.0034]
const AIM_ASSIST_OPTS := ["standard", "precision", "focusing", "off"]
const AIM_CURVE_OPTS := ["standard", "linear", "dynamic"]
const DEADZONE_OPTS := [0.05, 0.10, 0.15, 0.20]
const PAD_AXIS_OPTS := ["auto", "xpad", "alt"]
const BARREL_OPTS := ["none", "heavy_barrel"]
const MUZZLE_OPTS := ["none", "silencer", "muzzle_brake"]
const UNDER_OPTS := ["none", "grip", "angled_grip", "laser"]
const MAG_OPTS := ["none", "extmag", "fmj"]
const HAIR_STYLES := ["cap", "fade", "beanie", "hood", "afro", "mohawk", "long", "none"]
const OUTFIT_OPTS := ["jacket", "hoodie", "street_tee", "suit", "kc_jersey", "field_jacket", "utility_vest", "tactical"]
const ACC_OPTS := ["shades", "chain", "backpack", "bandana", "none"]
const CAMO_OPTS := ["woodland", "desert", "urban"]

var player: Node = null
var day_weather: Node = null
var audio: Node = null
var campaign: Node = null
var joypad_mapper: Node = null

var from_launch := false
var active_tab := "campaign"
var tab_containers: Dictionary = {}
var tab_buttons: Dictionary = {}
var buttons: Dictionary = {}

var _panel: PanelContainer
var _selected_mode := "conquest"
var _selected_map := "heartland"
var _selected_ruleset := "core"
var _selected_team := "blue"
var _skin_idx := 0
var _hair_style_idx := 0
var _hair_color_idx := 0
var _shirt_idx := 0
var _accent_idx := 0
var _pants_idx := 0
var _outfit_idx := 0
var _acc_idx := 0
var _camo_idx := 0
var _finish_idx := 0
var _optic_idx := 0
var _barrel_idx := 0
var _muzzle_idx := 0
var _under_idx := 0
var _mag_idx := 0
var _fov_idx := 1
var _sens_idx := 1
var _aim_assist_idx := 0
var _aim_curve_idx := 0
var _deadzone_idx := 1
var _pad_axis_idx := 0

var _status_label: Label
var _net_status_label: Label
var _save_info_label: Label
var _callsign_edit: LineEdit
var _ip_edit: LineEdit
var _port_edit: LineEdit
var _custom_map_edit: LineEdit
var _max_players: SpinBox
var _new_campaign_confirmation: ConfirmationDialog


func _ready() -> void:
	add_to_group("menu_ui")
	layer = 20
	visible = false
	_build_ui()


func _unhandled_input(event: InputEvent) -> void:
	if _new_campaign_confirmation and _new_campaign_confirmation.visible:
		return
	if event.is_action_pressed("menu_toggle") or event.is_action_pressed("pause"):
		toggle()
		get_viewport().set_input_as_handled()
	elif visible and event.is_action_pressed("ui_cancel"):
		if from_launch:
			_back_to_launch()
		else:
			close_menu()
		get_viewport().set_input_as_handled()


func open_menu(tab_id: String = "campaign") -> void:
	visible = true
	(buttons["resume"] as Button).visible = not from_launch
	(buttons["back"] as Button).visible = from_launch
	switch_tab(tab_id)
	refresh_campaign_save_state()
	if player:
		if buttons.has("aim_assist"):
			(buttons["aim_assist"] as Button).text = "AIM ASSIST: %s" % String(player.get("aim_assist_preset")).to_upper()
		if buttons.has("aim_curve"):
			(buttons["aim_curve"] as Button).text = "CURVE: %s" % String(player.get("aim_response_curve")).to_upper()
		if buttons.has("deadzone"):
			(buttons["deadzone"] as Button).text = "DEADZONE: %.2f" % float(player.get("stick_deadzone"))
		if buttons.has("pad_axes"):
			(buttons["pad_axes"] as Button).text = "PAD AXES: %s" % String(player.get("pad_axis_mode")).to_upper()
	if tab_buttons.has(active_tab):
		(tab_buttons[active_tab] as Button).grab_focus()
	if DisplayServer.get_name() != "headless":
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE


func close_menu() -> void:
	from_launch = false
	visible = false
	if DisplayServer.get_name() != "headless":
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func toggle() -> void:
	if visible:
		if from_launch:
			_back_to_launch()
		else:
			close_menu()
	else:
		open_menu(active_tab)


func switch_tab(tab_id: String) -> void:
	if not tab_containers.has(tab_id):
		return
	active_tab = tab_id
	for k in tab_containers.keys():
		var c: Control = tab_containers[k]
		c.visible = (k == tab_id)
	for k in tab_buttons.keys():
		var b: Button = tab_buttons[k]
		b.modulate = Color(1.0, 0.78, 0.30) if k == tab_id else Color(0.82, 0.88, 0.94)
	refresh_campaign_save_state()
	_refresh_status()


func refresh_campaign_save_state() -> void:
	if not buttons.has("continue_campaign"):
		return
	var cont_btn: Button = buttons["continue_campaign"]
	if campaign and campaign.has_method("load_saved_info"):
		var info: Dictionary = campaign.load_saved_info()
		if info.is_empty():
			cont_btn.disabled = true
			if _save_info_label:
				_save_info_label.text = "NO SAVED CAMPAIGN CHECKPOINT YET"
		else:
			cont_btn.disabled = false
			if _save_info_label:
				_save_info_label.text = "SAVED CHECKPOINT: SCENE %d · %s" % [int(info.get("scene_index", 0)) + 1, String(info.get("label", "ACT I"))]
	else:
		cont_btn.disabled = true


func set_network_status(txt: String) -> void:
	if _net_status_label:
		_net_status_label.text = txt


func _build_ui() -> void:
	var bg := ColorRect.new()
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	bg.color = Color(0.03, 0.04, 0.07, 0.82)
	add_child(bg)

	_panel = PanelContainer.new()
	_panel.set_anchors_preset(Control.PRESET_CENTER)
	_panel.offset_left = -450
	_panel.offset_right = 450
	_panel.offset_top = -290
	_panel.offset_bottom = 290
	_panel.custom_minimum_size = Vector2(900, 580)
	add_child(_panel)

	var margin := MarginContainer.new()
	margin.add_theme_constant_override("margin_left", 16)
	margin.add_theme_constant_override("margin_right", 16)
	margin.add_theme_constant_override("margin_top", 14)
	margin.add_theme_constant_override("margin_bottom", 14)
	_panel.add_child(margin)

	var root_vb := VBoxContainer.new()
	root_vb.add_theme_constant_override("separation", 10)
	margin.add_child(root_vb)

	var hdr := Label.new()
	hdr.text = "HEARTLAND 26 // MAIN MENU & TACTICAL COMMAND"
	hdr.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hdr.add_theme_font_size_override("font_size", 20)
	hdr.modulate = Color(1.0, 0.74, 0.25)
	root_vb.add_child(hdr)

	# Top navigation tabs
	var tab_row := HBoxContainer.new()
	root_vb.add_child(tab_row)
	for td in [
		["campaign", "CAMPAIGN"],
		["multiplayer", "MULTIPLAYER"],
		["loadout", "LOADOUT"],
		["settings", "SETTINGS"],
	]:
		var tid := String(td[0])
		var tb := _btn(tab_row, String(td[1]), Callable(self, "switch_tab").bind(tid))
		tab_buttons[tid] = tb

	# --------------------------------------------------------- TAB 1: CAMPAIGN
	var camp_vb := VBoxContainer.new()
	camp_vb.add_theme_constant_override("separation", 10)
	root_vb.add_child(camp_vb)
	tab_containers["campaign"] = camp_vb

	var camp_hdr := Label.new()
	camp_hdr.text = "ACT I: SHATTERED GRID — KANSAS CITY"
	camp_hdr.add_theme_font_size_override("font_size", 16)
	camp_vb.add_child(camp_hdr)

	var camp_row := HBoxContainer.new()
	camp_vb.add_child(camp_row)
	buttons["new_campaign"] = _btn(camp_row, "NEW ACT I CAMPAIGN", Callable(self, "_on_new_campaign"))
	buttons["continue_campaign"] = _btn(camp_row, "CONTINUE CAMPAIGN", Callable(self, "_on_continue_campaign"))
	buttons["freeroam"] = _btn(camp_row, "FREE-ROAM DOWNTOWN KC", Callable(self, "_on_freeroam"))

	_new_campaign_confirmation = ConfirmationDialog.new()
	_new_campaign_confirmation.title = "NEW CAMPAIGN"
	_new_campaign_confirmation.dialog_text = "Start a new campaign and overwrite the saved checkpoint?"
	_new_campaign_confirmation.confirmed.connect(_start_new_campaign)
	add_child(_new_campaign_confirmation)

	_save_info_label = Label.new()
	_save_info_label.modulate = Color(0.75, 0.88, 0.96)
	camp_vb.add_child(_save_info_label)

	# ------------------------------------------------------ TAB 2: MULTIPLAYER
	var mp_vb := VBoxContainer.new()
	mp_vb.add_theme_constant_override("separation", 8)
	root_vb.add_child(mp_vb)
	tab_containers["multiplayer"] = mp_vb

	var mp_hdr := Label.new()
	mp_hdr.text = "MODE, THEATRE (8 MAPS) & RULESET:"
	mp_vb.add_child(mp_hdr)

	var bf_modes := HBoxContainer.new()
	mp_vb.add_child(bf_modes)
	for m in ["conquest", "tdm", "ctf", "base_defense"]:
		buttons["mode_%s" % m] = _btn(bf_modes, m.to_upper(), Callable(self, "_pick_mode").bind(m))

	var bf_maps1 := HBoxContainer.new()
	mp_vb.add_child(bf_maps1)
	for mp in ["gtb", "heartland", "north_sea", "quarry"]:
		buttons["map_%s" % mp] = _btn(bf_maps1, "GTB URBAN" if mp == "gtb" else mp.to_upper(), Callable(self, "_pick_map").bind(mp))

	var bf_maps2 := HBoxContainer.new()
	mp_vb.add_child(bf_maps2)
	for mp in ["crossroads", "kharkiv", "guam", "yellow_sea"]:
		buttons["map_%s" % mp] = _btn(bf_maps2, mp.to_upper(), Callable(self, "_pick_map").bind(mp))

	var custom_map_row := HBoxContainer.new()
	mp_vb.add_child(custom_map_row)
	_custom_map_edit = _line_edit(custom_map_row, "Saved custom map name", "")
	buttons["custom_map"] = _btn(custom_map_row, "SELECT CUSTOM MAP", Callable(self, "_pick_custom_map"))

	var rules_row := HBoxContainer.new()
	mp_vb.add_child(rules_row)
	buttons["rules_core"] = _btn(rules_row, "CORE (100 HP)", Callable(self, "_pick_ruleset").bind("core"))
	buttons["rules_hardcore"] = _btn(rules_row, "HARDCORE (30 HP)", Callable(self, "_pick_ruleset").bind("hardcore"))
	buttons["team_blue"] = _btn(rules_row, "TEAM: BLUEFOR", Callable(self, "_pick_team").bind("blue"))
	buttons["team_red"] = _btn(rules_row, "TEAM: OPFOR", Callable(self, "_pick_team").bind("red"))

	var deploy_row := HBoxContainer.new()
	mp_vb.add_child(deploy_row)
	buttons["deploy_mp"] = _btn(deploy_row, "START MULTIPLAYER MATCH (BOTS / SOLO)", Callable(self, "_on_deploy_mp"))

	var net_hdr := Label.new()
	net_hdr.text = "ENET LAN / DIRECT IP SESSION:"
	mp_vb.add_child(net_hdr)

	var net_fields := HBoxContainer.new()
	mp_vb.add_child(net_fields)
	_callsign_edit = _line_edit(net_fields, "Callsign", "ROOKIE")
	_ip_edit = _line_edit(net_fields, "Host IP", "127.0.0.1")
	_port_edit = _line_edit(net_fields, "Port", "7777")
	var count_label := Label.new()
	count_label.text = "PLAYERS"
	net_fields.add_child(count_label)
	_max_players = SpinBox.new()
	_max_players.min_value = 2
	_max_players.max_value = 17 # ENet supports 16 remote peers plus the host.
	_max_players.value = 17
	_max_players.step = 1
	_max_players.tooltip_text = "Maximum players including the host"
	net_fields.add_child(_max_players)

	var net_btns := HBoxContainer.new()
	mp_vb.add_child(net_btns)
	buttons["host_mp"] = _btn(net_btns, "HOST MATCH", Callable(self, "_on_host_mp"))
	buttons["join_mp"] = _btn(net_btns, "JOIN MATCH", Callable(self, "_on_join_mp"))
	buttons["disconnect_mp"] = _btn(net_btns, "DISCONNECT", Callable(self, "_on_disconnect_mp"))
	buttons["editor"] = _btn(net_btns, "MAP EDITOR", Callable(self, "_open_editor"))

	_net_status_label = Label.new()
	_net_status_label.text = "OFFLINE // SINGLEPLAYER"
	_net_status_label.modulate = Color(0.75, 0.86, 0.96)
	mp_vb.add_child(_net_status_label)

	# ---------------------------------------------------------- TAB 3: LOADOUT
	var load_vb := VBoxContainer.new()
	load_vb.add_theme_constant_override("separation", 8)
	root_vb.add_child(load_vb)
	tab_containers["loadout"] = load_vb

	var c_lbl := Label.new()
	c_lbl.text = "CHARACTER APPEARANCE: FIXED MODEL (CUSTOMIZATION TEMPORARILY UNAVAILABLE)"
	load_vb.add_child(c_lbl)

	var char_row1 := HBoxContainer.new()
	load_vb.add_child(char_row1)
	buttons["skin"] = _btn(char_row1, "SKIN", Callable(self, "_cycle_skin"))
	buttons["hair_style"] = _btn(char_row1, "HAIR STYLE", Callable(self, "_cycle_hair_style"))
	buttons["hair_color"] = _btn(char_row1, "HAIR COLOR", Callable(self, "_cycle_hair_color"))
	buttons["outfit"] = _btn(char_row1, "OUTFIT", Callable(self, "_cycle_outfit"))
	buttons["accessory"] = _btn(char_row1, "ACCESSORY", Callable(self, "_cycle_accessory"))

	var char_row2 := HBoxContainer.new()
	load_vb.add_child(char_row2)
	buttons["shirt_color"] = _btn(char_row2, "SHIRT COLOR", Callable(self, "_cycle_shirt_color"))
	buttons["accent_color"] = _btn(char_row2, "ACCENT COLOR", Callable(self, "_cycle_accent_color"))
	buttons["pants_color"] = _btn(char_row2, "PANTS COLOR", Callable(self, "_cycle_pants_color"))
	buttons["camo"] = _btn(char_row2, "CAMO PATTERN", Callable(self, "_cycle_camo"))
	for key in ["skin", "hair_style", "hair_color", "outfit", "accessory", "shirt_color", "accent_color", "pants_color", "camo"]:
		(buttons[key] as Button).disabled = true

	var g_lbl := Label.new()
	g_lbl.text = "GUNSMITH (5 ATTACHMENT SLOTS + FINISH):"
	load_vb.add_child(g_lbl)

	var gun_row1 := HBoxContainer.new()
	load_vb.add_child(gun_row1)
	buttons["finish"] = _btn(gun_row1, "FINISH", Callable(self, "_cycle_finish"))
	buttons["optic"] = _btn(gun_row1, "OPTIC", Callable(self, "_cycle_optic"))
	buttons["barrel"] = _btn(gun_row1, "BARREL", Callable(self, "_cycle_barrel"))

	var gun_row2 := HBoxContainer.new()
	load_vb.add_child(gun_row2)
	buttons["muzzle"] = _btn(gun_row2, "MUZZLE", Callable(self, "_cycle_muzzle"))
	buttons["underbarrel"] = _btn(gun_row2, "UNDERBARREL", Callable(self, "_cycle_underbarrel"))
	buttons["magazine"] = _btn(gun_row2, "MAG / AMMO", Callable(self, "_cycle_magazine"))

	var loadout_row := HBoxContainer.new()
	load_vb.add_child(loadout_row)
	buttons["loadout_slot"] = _btn(loadout_row, "GUN SLOT: PRIMARY", Callable(self, "_cycle_loadout_slot"))
	buttons["special_weapon"] = _btn(loadout_row, "SPECIAL: RPG", Callable(self, "_cycle_special_weapon"))
	buttons["armor_loadout"] = _btn(loadout_row, "ARMOR: STANDARD", Callable(self, "_cycle_armor_loadout"))
	buttons["save_loadout"] = _btn(loadout_row, "SAVE LOADOUT", Callable(self, "_save_loadout"))

	# --------------------------------------------------------- TAB 4: SETTINGS
	var set_vb := VBoxContainer.new()
	set_vb.add_theme_constant_override("separation", 10)
	root_vb.add_child(set_vb)
	tab_containers["settings"] = set_vb

	var s_lbl := Label.new()
	s_lbl.text = "ENVIRONMENT, CONTROLS & AUDIO:"
	set_vb.add_child(s_lbl)

	var set_row1 := HBoxContainer.new()
	set_vb.add_child(set_row1)
	buttons["tod"] = _btn(set_row1, "TIME OF DAY [K]", Callable(self, "_cycle_tod"))
	buttons["weather"] = _btn(set_row1, "WEATHER [N]", Callable(self, "_cycle_weather"))
	buttons["mute"] = _btn(set_row1, "MUTE AUDIO", Callable(self, "_toggle_mute"))
	buttons["camera"] = _btn(set_row1, "1P / 3P CAM [V]", Callable(self, "_toggle_camera"))

	var set_row2 := HBoxContainer.new()
	set_vb.add_child(set_row2)
	buttons["fov"] = _btn(set_row2, "FOV: 70", Callable(self, "_cycle_fov"))
	buttons["sens"] = _btn(set_row2, "SENS: 0.0022", Callable(self, "_cycle_sens"))
	buttons["save_settings"] = _btn(set_row2, "SAVE PROFILE", Callable(self, "_save_profile"))

	var set_row3 := HBoxContainer.new()
	set_vb.add_child(set_row3)
	buttons["aim_assist"] = _btn(set_row3, "AIM ASSIST: STANDARD", Callable(self, "_cycle_aim_assist"))
	buttons["aim_curve"] = _btn(set_row3, "CURVE: STANDARD", Callable(self, "_cycle_aim_curve"))
	buttons["deadzone"] = _btn(set_row3, "DEADZONE: 0.10", Callable(self, "_cycle_deadzone"))
	buttons["pad_axes"] = _btn(set_row3, "PAD AXES: AUTO", Callable(self, "_cycle_pad_axes"))

	# ------------------------------------------------------------------ FOOTER
	var foot_row := HBoxContainer.new()
	root_vb.add_child(foot_row)
	buttons["resume"] = _btn(foot_row, "RESUME [TAB/ESC]", Callable(self, "close_menu"))
	buttons["back"] = _btn(foot_row, "BACK TO LAUNCH MENU", Callable(self, "_back_to_launch"))
	buttons["quit"] = _btn(foot_row, "QUIT GAME", Callable(self, "_on_quit"))

	_status_label = Label.new()
	_status_label.modulate = Color(0.55, 0.92, 0.82)
	_status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	root_vb.add_child(_status_label)

	switch_tab("campaign")


# ----------------------------------------------------------- callbacks -------
func _on_new_campaign() -> void:
	if FileAccess.file_exists("user://heartland_campaign.json"):
		_new_campaign_confirmation.popup_centered()
	else:
		_start_new_campaign()


func _start_new_campaign() -> void:
	close_menu()
	start_campaign_requested.emit()


func _back_to_launch() -> void:
	get_tree().change_scene_to_file("res://scenes/main_menu.tscn")


func _open_editor() -> void:
	get_tree().change_scene_to_file("res://scenes/map_editor.tscn")


func _on_continue_campaign() -> void:
	if not campaign or not campaign.has_saved_progress():
		refresh_campaign_save_state()
		return
	close_menu()
	continue_campaign_requested.emit()


func _on_freeroam() -> void:
	close_menu()
	start_freeroam_requested.emit()


func _on_deploy_mp() -> void:
	close_menu()
	start_battlefield_requested.emit(_selected_mode, _selected_map, _selected_ruleset, _selected_team)


func _on_host_mp() -> void:
	var port := clampi(int(_port_edit.text), 1024, 65535)
	close_menu()
	host_mp_requested.emit(port, _callsign_edit.text, _selected_team, _selected_mode, _selected_map, _selected_ruleset, int(_max_players.value))


func _on_join_mp() -> void:
	var port := clampi(int(_port_edit.text), 1024, 65535)
	close_menu()
	join_mp_requested.emit(_ip_edit.text, port, _callsign_edit.text, _selected_team)


func _on_disconnect_mp() -> void:
	disconnect_mp_requested.emit()


func _on_quit() -> void:
	quit_game_requested.emit()


func _pick_mode(m: String) -> void:
	_selected_mode = m
	_refresh_status()


func _pick_map(mp: String) -> void:
	_selected_map = mp
	_refresh_status()


func _pick_custom_map() -> void:
	var name := _custom_map_edit.text.strip_edges() if _custom_map_edit else ""
	var loader = load("res://scripts/custom_map_loader.gd").new()
	if not loader.valid_name(name) or loader.load_map(name).is_empty():
		set_network_status("CUSTOM MAP NOT FOUND — SAVE IT FROM MAP EDITOR FIRST")
		return
	_selected_map = "custom:" + name
	_refresh_status()


func _pick_ruleset(rs: String) -> void:
	_selected_ruleset = rs
	_refresh_status()


func _pick_team(tm: String) -> void:
	_selected_team = tm
	_refresh_status()


func _cycle_skin() -> void:
	_skin_idx = (_skin_idx + 1) % 6
	if player:
		player.apply_customization({"skinIdx": _skin_idx})
	_refresh_status()


func _cycle_hair_style() -> void:
	_hair_style_idx = (_hair_style_idx + 1) % HAIR_STYLES.size()
	if player:
		player.apply_customization({"hairStyle": HAIR_STYLES[_hair_style_idx]})
	_refresh_status()


func _cycle_hair_color() -> void:
	_hair_color_idx = (_hair_color_idx + 1) % 7
	if player:
		player.apply_customization({"hairColorIdx": _hair_color_idx})
	_refresh_status()


func _cycle_outfit() -> void:
	_outfit_idx = (_outfit_idx + 1) % OUTFIT_OPTS.size()
	if player:
		player.apply_customization({"outfit": OUTFIT_OPTS[_outfit_idx]})
	_refresh_status()


func _cycle_accessory() -> void:
	_acc_idx = (_acc_idx + 1) % ACC_OPTS.size()
	if player:
		player.apply_customization({"accessory": ACC_OPTS[_acc_idx]})
	_refresh_status()


func _cycle_shirt_color() -> void:
	_shirt_idx = (_shirt_idx + 1) % 8
	if player:
		player.apply_customization({"shirtIdx": _shirt_idx})
	_refresh_status()


func _cycle_accent_color() -> void:
	_accent_idx = (_accent_idx + 1) % 5
	if player:
		player.apply_customization({"accentIdx": _accent_idx})
	_refresh_status()


func _cycle_pants_color() -> void:
	_pants_idx = (_pants_idx + 1) % 5
	if player:
		player.apply_customization({"pantsIdx": _pants_idx})
	_refresh_status()


func _cycle_camo() -> void:
	_camo_idx = (_camo_idx + 1) % CAMO_OPTS.size()
	if player:
		player.apply_customization({"militaryPattern": CAMO_OPTS[_camo_idx]})
	_refresh_status()


func _cycle_finish() -> void:
	_finish_idx = (_finish_idx + 1) % WeaponsData.WEAPON_FINISHES.size()
	var fid := String(WeaponsData.WEAPON_FINISHES[_finish_idx]["id"])
	if player:
		player.apply_customization({"weaponFinish": fid})
	_refresh_status()


func _cycle_optic() -> void:
	_optic_idx = (_optic_idx + 1) % WeaponsData.OPTIC_POOL.size()
	var oid := String(WeaponsData.OPTIC_POOL[_optic_idx])
	if player:
		player.apply_customization({"optic": oid})
	_refresh_status()


func _cycle_barrel() -> void:
	_barrel_idx = (_barrel_idx + 1) % BARREL_OPTS.size()
	_apply_gunsmith_slots()


func _cycle_muzzle() -> void:
	_muzzle_idx = (_muzzle_idx + 1) % MUZZLE_OPTS.size()
	_apply_gunsmith_slots()


func _cycle_underbarrel() -> void:
	_under_idx = (_under_idx + 1) % UNDER_OPTS.size()
	_apply_gunsmith_slots()


func _cycle_magazine() -> void:
	_mag_idx = (_mag_idx + 1) % MAG_OPTS.size()
	_apply_gunsmith_slots()


func _apply_gunsmith_slots() -> void:
	var atts: Array = []
	for sel in [BARREL_OPTS[_barrel_idx], MUZZLE_OPTS[_muzzle_idx], UNDER_OPTS[_under_idx], MAG_OPTS[_mag_idx]]:
		if sel != "none":
			atts.append(sel)
	if player:
		player.apply_customization({"attachments": atts})
	_refresh_status()


func _cycle_loadout_slot() -> void:
	if not player:
		return
	player.selected_loadout_slot = (int(player.selected_loadout_slot) + 1) % 3
	var label := WeaponsData.get_player_slot_name(int(player.selected_loadout_slot))
	(buttons["loadout_slot"] as Button).text = "GUN SLOT: %s" % label
	player._sync_weapon_visuals()
	_refresh_status()


func _cycle_special_weapon() -> void:
	if not player:
		return
	var current := String(player.slot_loadouts[2].get("weapon", "rpg"))
	player.set_special_weapon("drone" if current == "rpg" else "rpg")
	_refresh_status()


func _cycle_armor_loadout() -> void:
	if not player:
		return
	var choices := ["standard", "light", "heavy"]
	var index := choices.find(String(player.armor_loadout))
	player.armor_loadout = choices[(index + 1) % choices.size()]
	(buttons["armor_loadout"] as Button).text = "ARMOR: %s" % String(player.armor_loadout).to_upper()
	player.apply_armor_loadout()
	_refresh_status()


func _save_loadout() -> void:
	if player and player.save_loadout():
		(buttons["save_loadout"] as Button).text = "LOADOUT SAVED"
	_refresh_status()


func _cycle_tod() -> void:
	if day_weather:
		day_weather.cycle_time_of_day()
	_refresh_status()


func _cycle_weather() -> void:
	if day_weather:
		day_weather.cycle_weather()
	_refresh_status()


func _toggle_mute() -> void:
	if audio:
		audio.set_muted(not audio.muted)
	_refresh_status()


func _toggle_camera() -> void:
	if player:
		player.third_person = not player.third_person
	_refresh_status()


func _cycle_fov() -> void:
	_fov_idx = (_fov_idx + 1) % FOV_CHOICES.size()
	var fv := float(FOV_CHOICES[_fov_idx])
	if player:
		player.base_fov = fv
	if buttons.has("fov"):
		(buttons["fov"] as Button).text = "FOV: %d" % int(fv)
	_refresh_status()


func _cycle_sens() -> void:
	_sens_idx = (_sens_idx + 1) % SENS_CHOICES.size()
	var sv := float(SENS_CHOICES[_sens_idx])
	if player:
		player.mouse_sensitivity = sv
	if buttons.has("sens"):
		(buttons["sens"] as Button).text = "SENS: %.4f" % sv
	_refresh_status()


func _cycle_aim_assist() -> void:
	_aim_assist_idx = (_aim_assist_idx + 1) % AIM_ASSIST_OPTS.size()
	var aid := String(AIM_ASSIST_OPTS[_aim_assist_idx])
	if player:
		player.aim_assist_preset = aid
	if buttons.has("aim_assist"):
		(buttons["aim_assist"] as Button).text = "AIM ASSIST: %s" % aid.to_upper()
	_refresh_status()


func _cycle_aim_curve() -> void:
	_aim_curve_idx = (_aim_curve_idx + 1) % AIM_CURVE_OPTS.size()
	var cid := String(AIM_CURVE_OPTS[_aim_curve_idx])
	if player:
		player.aim_response_curve = cid
	if buttons.has("aim_curve"):
		(buttons["aim_curve"] as Button).text = "CURVE: %s" % cid.to_upper()
	_refresh_status()


func _cycle_deadzone() -> void:
	_deadzone_idx = (_deadzone_idx + 1) % DEADZONE_OPTS.size()
	var dz := float(DEADZONE_OPTS[_deadzone_idx])
	if player:
		player.stick_deadzone = dz
	if buttons.has("deadzone"):
		(buttons["deadzone"] as Button).text = "DEADZONE: %.2f" % dz
	_refresh_status()


func _cycle_pad_axes() -> void:
	_pad_axis_idx = (_pad_axis_idx + 1) % PAD_AXIS_OPTS.size()
	var pmode := String(PAD_AXIS_OPTS[_pad_axis_idx])
	if player:
		player.pad_axis_mode = pmode
	if joypad_mapper and joypad_mapper.has_method("set_mode"):
		joypad_mapper.set_mode(pmode)
	if buttons.has("pad_axes"):
		(buttons["pad_axes"] as Button).text = "PAD AXES: %s" % pmode.to_upper()
	_refresh_status()


func _save_profile() -> void:
	if player and player.has_method("save_profile"):
		player.save_profile()
	_refresh_status()
	if _status_label:
		_status_label.text += "  [PROFILE SAVED]"


func _btn(parent: Control, label: String, cb: Callable) -> Button:
	var b := Button.new()
	b.text = label
	b.clip_text = true
	b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	b.pressed.connect(cb)
	parent.add_child(b)
	return b


func _line_edit(parent: Control, placeholder: String, initial: String) -> LineEdit:
	var le := LineEdit.new()
	le.placeholder_text = placeholder
	le.text = initial
	le.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	parent.add_child(le)
	return le


func _refresh_status() -> void:
	if player and buttons.has("special_weapon"):
		(buttons["special_weapon"] as Button).text = "SPECIAL: %s" % String(player.slot_loadouts[2].get("weapon", "rpg")).to_upper()
	if _status_label == null:
		return
	var fin := String(WeaponsData.WEAPON_FINISHES[_finish_idx]["label"])
	var opt := String(WeaponsData.OPTIC_POOL[_optic_idx]).to_upper()
	var bar := String(BARREL_OPTS[_barrel_idx]).to_upper()
	var muz := String(MUZZLE_OPTS[_muzzle_idx]).to_upper()
	var und := String(UNDER_OPTS[_under_idx]).to_upper()
	var mag := String(MAG_OPTS[_mag_idx]).to_upper()
	_status_label.text = "MP: %s on %s (%s · %s) | %s · %s | Slots: %s/%s/%s/%s" % [
		_selected_mode.to_upper(), _selected_map.to_upper(), _selected_ruleset.to_upper(), _selected_team.to_upper(),
		fin, opt, bar, muz, und, mag
	]
