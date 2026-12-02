extends Node3D
const WeaponsData = preload("res://scripts/weapons_data.gd")
const MuzzleFlashFX = preload("res://scripts/muzzle_flash_fx.gd")
const VIEWMODEL_DEPTH_SCALE := 0.16
const WeaponModelLoader = preload("res://scripts/weapon_model_loader.gd")
const CharacterViewmodelArms = preload("res://scripts/character_viewmodel_arms.gd")

# GLB key -> [rear z, top y] in viewmodel units (front z comes from the entry's muzzle).
const GLB_FIT := {
	"pistol": [0.15, 0.14], "m4a1": [0.49, 0.18], "ak47": [0.50, 0.18], "shotgun": [0.45, 0.15],
	"sniper": [0.50, 0.17], "smg": [0.35, 0.16], "rpg": [0.32, 0.12], "m249": [0.50, 0.18], "mk14": [0.50, 0.17],
}
const STREET_GLB := ["pistol", "m4a1", "shotgun", "sniper", "smg", "rpg"]
const BF_GLB := ["pistol", "m4a1", "ak47", "sniper", "rpg", "smg", "shotgun", "m249", "mk14"]
const GLB_SIZE_BOOST := 1.2
const HAND_COLORS := [0xc08a66, 0xd6a17a, 0x8c8068, 0xb98a63, 0x2b333e, 0x2b3328, 0x2a3326, 0x4b533e, 0x2f333c]
## First-person weapon viewmodel controller.
##
## Port of buildPistolView/buildRifleView/buildShotgunView/buildSniperView and
## buildBattlefield*View + updateWeaponView (js/game.js:2392-3778).
## Lives under Player/Head/Camera3D/Viewmodel.

var bf_mode := false
var weapon_index := 0
var street_models: Array = []   # 6 entries (Dictionary)
var bf_models: Array = []       # 9 legacy weapon visuals (Dictionary)
var knife_model: Node3D
var character_arms: Node3D

var _elapsed := 0.0
var _sprint_blend := 0.0
var _equip_blend := 0.0
var _lowered_blend := 0.0
var _sway_x := 0.0
var _sway_y := 0.0
var _muzzle_timer := 0.0

var _finish_id := "default"
var _attachments: Array = []
const SIGHT_DIR := "res://assets/weapons/attachments/sights/"
# key -> [glb, scale, pivot (model-space point placed on the aim point), yaw (eyepiece/rear end faces the shooter), see-through lens]
const SIGHT_GLBS := {
	"reddot": ["Meshy_AI_RedDot_HollowTube_LowPoly_20261202_texture.glb", 0.18, Vector3(0.0, 0.13, -0.065), PI * 0.5, false],
	"holo": ["Meshy_AI_HoloSight_LowPoly_20261202_texture.glb", 0.2, Vector3(0.0, 0.11, 0.0), PI * 0.5, false],
	"acog": ["Meshy_AI_ACOG_Sight_LowPoly_20261202_texture.glb", 0.26, Vector3(0.0, 0.08, 0.0), -PI * 0.5, true],
}
var _optic_id := "default"


func _ready() -> void:
	name = "Viewmodel"
	character_arms = CharacterViewmodelArms.new()
	add_child(character_arms)
	if not character_arms.setup():
		character_arms.queue_free()
		character_arms = null
	_build_all_models()
	set_weapon(0)
	visible = false


func _mat(color_hex: int, roughness: float = 0.5, metallic: float = 0.3, alpha: float = 1.0, unshaded: bool = false, additive: bool = false, emit_hex: int = -1) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = WeaponsData.hex(color_hex, alpha)
	m.roughness = roughness
	m.metallic = metallic
	if alpha < 0.99:
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		m.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	if additive:
		m.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	if unshaded:
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		m.cull_mode = BaseMaterial3D.CULL_DISABLED
	if emit_hex >= 0:
		m.emission_enabled = true
		m.emission = WeaponsData.hex(emit_hex)
		m.emission_energy_multiplier = 2.0
	return m


func _box(parent: Node3D, w: float, h: float, d: float, mat: Material, x: float, y: float, z: float, rx: float = 0.0, ry: float = 0.0, rz: float = 0.0) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = Vector3(w, h, d)
	mi.mesh = box
	mi.material_override = mat
	mi.position = Vector3(x, y, z)
	mi.rotation = Vector3(rx, ry, rz)
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mi)
	return mi


func _cyl(parent: Node3D, r: float, length: float, mat: Material, x: float, y: float, z: float, sides: int = 8) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = r
	cyl.bottom_radius = r
	cyl.height = length
	cyl.radial_segments = sides
	cyl.rings = 1
	mi.mesh = cyl
	mi.material_override = mat
	mi.position = Vector3(x, y, z)
	mi.rotation.x = PI * 0.5
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mi)
	return mi


func _add_muzzle_flash(parent: Node3D, pos: Vector3) -> Node3D:
	return MuzzleFlashFX.create_3d_flash(parent, pos, 1.0, true)


func _build_optic_sight(radius: float = 0.078, tube: float = 0.011, mount_h: float = 0.018, color_hex: int = 0xff3326, dot_size: float = 0.02) -> Dictionary:
	var g := Node3D.new()
	var frame := _mat(0x14171b, 0.5, 0.55)
	var rim_r := minf(tube, 0.0042)
	var ring := MeshInstance3D.new()
	var tor := TorusMesh.new()
	tor.inner_radius = maxf(0.01, radius - rim_r)
	tor.outer_radius = radius + rim_r
	tor.rings = 24
	tor.ring_segments = 8
	ring.mesh = tor
	ring.material_override = frame
	ring.rotation.x = PI * 0.5
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	g.add_child(ring)

	_box(g, radius * 0.55, mount_h, radius * 1.15, frame, 0.0, -(radius + rim_r) - mount_h * 0.5 + 0.003, -radius * 0.12)

	var glass := MeshInstance3D.new()
	var disk := CylinderMesh.new()
	disk.top_radius = maxf(0.01, radius - rim_r * 0.5)
	disk.bottom_radius = disk.top_radius
	disk.height = 0.001
	disk.radial_segments = 20
	disk.cap_bottom = false
	glass.mesh = disk
	var glass_mat := _mat(0xa9dcf3, 0.15, 0.0, 0.04, true, false)
	glass.material_override = glass_mat
	glass.rotation.x = PI * 0.5
	glass.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	g.add_child(glass)

	var dot := MeshInstance3D.new()
	var sp := SphereMesh.new()
	var d_rad := minf(dot_size * 0.18, 0.0038)
	sp.radius = d_rad
	sp.height = d_rad * 2.0
	sp.radial_segments = 10
	sp.rings = 6
	dot.mesh = sp
	var dot_mat := _mat(color_hex, 1.0, 0.0, 0.96, true, true, color_hex)
	dot_mat.emission_energy_multiplier = 2.8
	dot.material_override = dot_mat
	dot.position.z = 0.003
	dot.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	g.add_child(dot)

	return {"root": g, "glass": glass_mat, "dot": dot_mat, "radius": radius}


## Sight GLB centred on the legacy sight's position so ADS stays aligned with the aim dot.
func _make_sight_glb(key: String, at: Vector3, parent: Node3D, dot_mat: Material) -> Node3D:
	var cfg: Array = SIGHT_GLBS[key]
	var res := load(SIGHT_DIR + String(cfg[0])) as PackedScene
	if res == null:
		return null
	var holder := Node3D.new()
	holder.position = at
	holder.rotation.y = float(cfg[3])
	holder.scale = Vector3.ONE * float(cfg[1])
	var inst := res.instantiate() as Node3D
	inst.position = -(cfg[2] as Vector3)
	_prep_sight_node(inst, bool(cfg[4]))
	holder.add_child(inst)
	var dot := MeshInstance3D.new()
	var sp := SphereMesh.new()
	sp.radius = 0.016
	sp.height = 0.032
	sp.radial_segments = 8
	sp.rings = 4
	dot.mesh = sp
	dot.material_override = dot_mat
	dot.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	holder.add_child(dot)
	holder.visible = false
	parent.add_child(holder)
	return holder


func _prep_sight_node(n: Node, see_through: bool) -> void:
	if n is MeshInstance3D:
		var mi := n as MeshInstance3D
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		# Godot 4.0 logs renderer "!material" errors when per-surface override
		# materials are assigned to a freshly instanced GLB mesh. Sight meshes
		# are single-surface, so use a whole-mesh material_override instead.
		if mi.mesh != null and mi.mesh.get_surface_count() == 1:
			var m := mi.mesh.surface_get_material(0) as StandardMaterial3D
			if m != null and m.albedo_texture != null:
				var small := m.duplicate() as StandardMaterial3D
				small.albedo_texture = _small_texture(m.albedo_texture, see_through)
				if see_through:
					small.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_DEPTH_PRE_PASS
				mi.material_override = small
	for c in n.get_children():
		_prep_sight_node(c, see_through)


var _sight_tex_cache := {}


func _small_texture(tex: Texture2D, clear_lens: bool = false) -> Texture2D:
	var ck := tex.get_instance_id()
	if _sight_tex_cache.has(ck):
		return _sight_tex_cache[ck]
	var img := tex.get_image()
	if img == null:
		return tex
	if img.is_compressed():
		img.decompress()
	if maxi(img.get_width(), img.get_height()) > 256:
		img.resize(256, 256, Image.INTERPOLATE_BILINEAR)
	if clear_lens:
		img.convert(Image.FORMAT_RGBA8)
		for y in range(img.get_height()):
			for x in range(img.get_width()):
				var c := img.get_pixel(x, y)
				if c.b > c.r + 0.2 and c.b > c.g * 1.1:
					img.set_pixel(x, y, Color(c.r, c.g, c.b, 0.12))
	var out := ImageTexture.create_from_image(img)
	_sight_tex_cache[ck] = out
	return out


func _build_optic_scope(radius: float = 0.062, length: float = 0.30) -> Dictionary:
	var g := Node3D.new()
	var frame := _mat(0x14171b, 0.48, 0.60)
	for side in [-1.0, 1.0]:
		var collar := MeshInstance3D.new()
		var tor := TorusMesh.new()
		tor.inner_radius = maxf(0.01, radius - radius * 0.08)
		tor.outer_radius = radius + radius * 0.08
		tor.rings = 24
		tor.ring_segments = 8
		collar.mesh = tor
		collar.material_override = frame
		collar.rotation.x = PI * 0.5
		collar.position.z = side * (length * 0.5 - radius * 0.08)
		collar.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		g.add_child(collar)

	var tube := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = radius
	cyl.bottom_radius = radius
	cyl.height = length
	cyl.radial_segments = 20
	cyl.cap_top = false
	cyl.cap_bottom = false
	tube.mesh = cyl
	var tube_mat := _mat(0x14171b, 0.48, 0.60, 0.42)
	tube_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	tube.material_override = tube_mat
	tube.rotation.x = PI * 0.5
	tube.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	g.add_child(tube)

	var dot := MeshInstance3D.new()
	var sp := SphereMesh.new()
	sp.radius = 0.0034
	sp.height = 0.0068
	sp.radial_segments = 10
	sp.rings = 6
	dot.mesh = sp
	var dot_mat := _mat(0xff3326, 1.0, 0.0, 0.96, true, true, 0xff3326)
	dot_mat.emission_energy_multiplier = 2.8
	dot.material_override = dot_mat
	dot.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	g.add_child(dot)
	return {"root": g, "dot": dot_mat, "glass": tube_mat, "radius": radius}


func _build_all_models() -> void:
	street_models = [
		_build_pistol(false),
		_build_rifle(),
		_build_shotgun(false),
		_build_sniper(),
		_build_smg(false),
		_build_rpg(),
	]
	bf_models = [
		_build_pistol(true),
		_build_m4a1(),
		_build_ak47(),
		_build_sniper(),
		_build_rpg(),
		_build_smg(true),
		_build_shotgun(true),
		_build_lmg(),
		_build_dmr(),
	]

	for i in range(street_models.size()):
		_swap_glb(street_models[i], STREET_GLB[i])
	for i in range(bf_models.size()):
		_swap_glb(bf_models[i], BF_GLB[i])

	for i in range(street_models.size()):
		_attach_common_parts(street_models[i], i, false)
	for i in range(bf_models.size()):
		_attach_common_parts(bf_models[i], i, true)

	_apply_customization_all()
	_build_knife_model()


## Replaces the procedural gun body with its GLB, keeping hands only as a fallback.
func _swap_glb(entry: Dictionary, key: String) -> void:
	var fit: Array = GLB_FIT[key]
	var muz: Vector3 = entry["muzzle"]
	var k := GLB_SIZE_BOOST
	var glb := WeaponModelLoader.build(key, muz.z * k, float(fit[0]) * k, float(fit[1]) * k)
	var root: Node3D = entry["root"]
	for c in root.get_children():
		if not (c is MeshInstance3D):
			continue
		var mat := (c as MeshInstance3D).material_override as StandardMaterial3D
		var is_hand := false
		if mat != null:
			for hx in HAND_COLORS:
				if mat.albedo_color.is_equal_approx(WeaponsData.hex(hx)):
					is_hand = true
		if (glb != null and not is_hand) or (is_hand and character_arms):
			(c as MeshInstance3D).visible = false
	if glb == null:
		return
	muz.z *= k
	entry["muzzle"] = muz
	(entry["flash"] as Node3D).position.z = muz.z
	root.add_child(glb)
	if key == "rpg":
		entry.erase("rocket")
	entry["glb"] = glb


func _build_knife_model() -> void:
	knife_model = Node3D.new()
	knife_model.name = "ViewmodelKnife"
	knife_model.visible = false
	add_child(knife_model)
	var blade := _mat(0xb9c3c4, 0.32, 0.72)
	var grip := _mat(0x252a2d, 0.72, 0.12)
	var knife := Node3D.new()
	knife.scale = Vector3.ONE * 3.0
	knife_model.add_child(knife)
	_box(knife, 0.035, 0.025, 0.24, blade, 0.0, 0.0, -0.07)
	_box(knife, 0.065, 0.035, 0.035, grip, 0.0, -0.005, 0.035)
	_box(knife, 0.04, 0.035, 0.11, grip, 0.0, 0.0, 0.105)


func _attach_common_parts(entry: Dictionary, index: int, is_bf: bool) -> void:
	var root: Node3D = entry["root"]
	root.visible = false
	add_child(root)

	# Off-hand support hand + sleeve.
	var glove_mat := _mat(0x8c8068 if is_bf else 0xb98a63, 0.92)
	var sleeve_mat := _mat(0x4b533e if is_bf else 0x2f333c, 0.92)
	var support := Node3D.new()
	var sz := 0.10 if index == 0 else (-0.44 if (is_bf and index == 4) else (-0.36 if (not is_bf and index == 5) else -0.54))
	var s_base := Vector3(-0.11, -0.15, sz)
	support.position = s_base
	if not character_arms:
		_box(support, 0.18, 0.15, 0.22, glove_mat, 0.0, 0.0, 0.0)
		_box(support, 0.19, 0.19, 0.48, sleeve_mat, -0.06, -0.12, 0.27, 0.12, -0.24, 0.0)
	root.add_child(support)
	entry["support_hand"] = support
	entry["support_base"] = s_base

	# Attachments.
	var dark_att := _mat(0x252b2b, 0.75, 0.45)
	var steel_att := _mat(0x626b75, 0.50, 0.65)
	var muz: Vector3 = entry["muzzle"]
	var sup := _cyl(root, 0.064, 0.32, dark_att, muz.x, muz.y, muz.z - 0.15, 6)
	var brk := _box(root, 0.11, 0.11, 0.18, steel_att, muz.x, muz.y, muz.z - 0.08)
	var hvb := _cyl(root, 0.058, 0.34, steel_att, muz.x, muz.y, muz.z + 0.12, 6)
	var scope_d := _build_optic_scope(0.062, 0.30)
	var scope_n: Node3D = scope_d["root"]
	scope_n.position = Vector3(0.0, 0.24, -0.2)
	root.add_child(scope_n)
	var acog_d := _build_optic_scope(0.068, 0.22)
	var acog_n: Node3D = acog_d["root"]
	acog_n.position = Vector3(0.0, 0.24, -0.2)
	acog_n.visible = false
	root.add_child(acog_n)

	if entry.has("sight"):
		var sight_d: Dictionary = entry["sight"]
		var s_root: Node3D = sight_d["root"]
		var sr := float(sight_d.get("radius", 0.08))
		scope_n.scale = Vector3(sr / 0.062, sr / 0.062, 1.0)
		scope_n.position = s_root.position + Vector3(0.0, 0.0, -0.15)
		acog_n.scale = Vector3(sr / 0.068, sr / 0.068, 1.0)
		acog_n.position = s_root.position + Vector3(0.0, 0.0, -0.09)

	var grip := _box(root, 0.105, 0.24, 0.11, dark_att, 0.0, -0.20, -0.56)
	var angled := _box(root, 0.10, 0.11, 0.24, dark_att, 0.0, -0.14, -0.54, 0.45)
	var laser_grp := Node3D.new()
	laser_grp.position = Vector3(0.125, 0.04, -0.50)
	_box(laser_grp, 0.075, 0.068, 0.18, dark_att, 0.0, 0.0, 0.0)
	var beam_mat := _mat(0xff2b2b, 1.0, 0.0, 0.55, true, true, 0xff2b2b)
	_cyl(laser_grp, 0.005, 1.2, beam_mat, 0.0, 0.0, -0.68, 4)
	root.add_child(laser_grp)
	var extmag := _box(root, 0.105, 0.20, 0.11, dark_att, 0.0, -0.30, -0.18)

	entry["attachments"] = {
		"silencer": sup, "muzzle_brake": brk, "heavy_barrel": hvb,
		"scope": scope_n, "grip": grip, "angled_grip": angled,
		"laser": laser_grp, "extmag": extmag,
	}
	entry["scope_dict"] = scope_d
	entry["acog_dict"] = acog_d

	var orig_cols: Array = []
	for fm in entry["finish_mats"]:
		orig_cols.append((fm as StandardMaterial3D).albedo_color)
	entry["orig_cols"] = orig_cols
	entry["is_rpg"] = (not is_bf and index == 5) or (is_bf and index == 4)
	entry["built_in_scope"] = (index == 3) or (is_bf and index == 8)
	if entry.has("sight") and not bool(entry["built_in_scope"]):
		var sg := {}
		for key in SIGHT_GLBS.keys():
			sg[key] = _make_sight_glb(key, entry["sight"]["root"].position, root, entry["sight"]["dot"])
		entry["sight_glbs"] = sg


func _build_pistol(is_bf: bool) -> Dictionary:
	var g := Node3D.new()
	var dark := _mat(0x444b50 if is_bf else 0x252a32, 0.45, 0.5)
	var steel := _mat(0x73796f if is_bf else 0x77808c, 0.35, 0.6)
	var grip_mat := _mat(0x5a584a if is_bf else 0x22252c, 0.85, 0.05)
	var hand_mat := _mat(0x8c8068 if is_bf else 0xc08a66, 0.88)
	var sleeve_mat := _mat(0x4b533e if is_bf else 0x2b333e, 0.90)

	var slide := _box(g, 0.19, 0.165, 0.64, steel, 0.0, 0.045, -0.19)
	_box(g, 0.14, 0.04, 0.56, dark, 0.0, 0.135, -0.20)
	_box(g, 0.18, 0.085, 0.58, dark, 0.0, -0.025, -0.18)
	_cyl(g, 0.048, 0.20, steel, 0.0, 0.045, -0.54)
	_box(g, 0.175, 0.34, 0.22, grip_mat, 0.0, -0.18, 0.055, -0.17)
	var mag := _box(g, 0.065, 0.14, 0.12, dark, 0.0, -0.26, 0.09)
	var sight := _build_optic_sight(0.072, 0.009, 0.015, 0xff3326, 0.019)
	sight["root"].position = Vector3(0.0, 0.235, -0.18)
	g.add_child(sight["root"])
	# Trigger hand & sleeve
	_box(g, 0.18, 0.15, 0.21, hand_mat, 0.015, -0.22, 0.065, -0.08)
	_box(g, 0.20, 0.20, 0.44, sleeve_mat, 0.028, -0.33, 0.37, 0.10)

	var muzzle := Vector3(0.0, 0.045, -0.64)
	var flash := _add_muzzle_flash(g, muzzle)
	return {
		"root": g, "base_pos": Vector3(0.36, -0.26, -0.96), "ads_pos": Vector3(0.0, -0.155, -0.22),
		"base_rot": Vector3(0.02, 0.20, 0.02), "ads_rot": Vector3.ZERO, "scale": 0.66,
		"muzzle": muzzle, "flash": flash, "sight": sight, "slide": slide,
		"magazine": mag, "magazine_base": mag.position, "finish_mats": [steel, dark],
	}


func _build_rifle() -> Dictionary:
	var g := Node3D.new()
	var dark := _mat(0x252b33, 0.42, 0.3)
	var steel := _mat(0x7b8490, 0.34, 0.32)
	var grip_mat := _mat(0x20232a, 0.84, 0.05)
	var hand_mat := _mat(0xc08a66, 0.85)
	var sleeve_mat := _mat(0x2b333e, 0.90)

	_box(g, 0.22, 0.21, 0.80, steel, 0.0, 0.03, -0.30)
	_box(g, 0.16, 0.05, 0.72, dark, 0.0, 0.155, -0.31)
	_box(g, 0.21, 0.175, 0.50, dark, 0.0, 0.045, -0.72)
	_cyl(g, 0.044, 0.56, dark, 0.0, 0.045, -0.98)
	_box(g, 0.18, 0.25, 0.42, dark, 0.0, -0.02, 0.28)
	var mag := _box(g, 0.14, 0.34, 0.22, dark, 0.0, -0.20, -0.09)
	_box(g, 0.145, 0.29, 0.19, grip_mat, 0.0, -0.22, 0.05, -0.18)
	var sight := _build_optic_sight(0.084, 0.010, 0.018, 0xff3326, 0.02)
	sight["root"].position = Vector3(0.0, 0.275, -0.34)
	g.add_child(sight["root"])
	_box(g, 0.20, 0.20, 0.27, hand_mat, 0.008, -0.22, 0.08, -0.10)
	_box(g, 0.22, 0.23, 0.58, sleeve_mat, 0.035, -0.36, 0.46, 0.09)

	var muzzle := Vector3(0.0, 0.045, -1.36)
	var flash := _add_muzzle_flash(g, muzzle)
	return {
		"root": g, "base_pos": Vector3(0.39, -0.28, -1.08), "ads_pos": Vector3(0.0, -0.187, -0.16),
		"base_rot": Vector3(0.015, 0.17, 0.01), "ads_rot": Vector3.ZERO, "scale": 0.68,
		"muzzle": muzzle, "flash": flash, "sight": sight,
		"magazine": mag, "magazine_base": mag.position, "finish_mats": [steel, dark],
	}


func _build_m4a1() -> Dictionary:
	var g := Node3D.new()
	var metal := _mat(0x343a3b, 0.48, 0.55)
	var polymer := _mat(0x6f735b, 0.88, 0.05)
	var glove := _mat(0x8c8068, 0.95)
	var sleeve := _mat(0x4b533e, 0.92)

	_box(g, 0.19, 0.21, 0.36, polymer, 0.0, 0.015, 0.40)
	_box(g, 0.22, 0.20, 0.42, metal, 0.0, 0.045, -0.14)
	_box(g, 0.11, 0.24, 0.18, polymer, 0.0, -0.18, -0.08, -0.16)
	var mag := _box(g, 0.135, 0.32, 0.16, metal, 0.0, -0.22, -0.25, -0.08)
	_box(g, 0.19, 0.165, 0.48, metal, 0.0, 0.045, -0.56)
	_box(g, 0.12, 0.03, 0.80, metal, 0.0, 0.155, -0.34)
	_cyl(g, 0.042, 0.54, metal, 0.0, 0.045, -1.00)
	_box(g, 0.075, 0.075, 0.18, metal, 0.0, 0.045, -1.32)
	var sight := _build_optic_sight(0.084, 0.010, 0.018, 0xff3326, 0.02)
	sight["root"].position = Vector3(0.0, 0.26, -0.26)
	g.add_child(sight["root"])
	_box(g, 0.20, 0.18, 0.26, glove, 0.015, -0.18, 0.14)
	_box(g, 0.21, 0.21, 0.48, sleeve, 0.045, -0.34, 0.46, 0.08)

	var muzzle := Vector3(0.0, 0.045, -1.42)
	var flash := _add_muzzle_flash(g, muzzle)
	return {
		"root": g, "base_pos": Vector3(0.39, -0.28, -1.06), "ads_pos": Vector3(0.0, -0.177, -0.18),
		"base_rot": Vector3(0.015, 0.17, 0.01), "ads_rot": Vector3.ZERO, "scale": 0.68,
		"muzzle": muzzle, "flash": flash, "sight": sight,
		"magazine": mag, "magazine_base": mag.position, "finish_mats": [metal, polymer],
	}


func _build_ak47() -> Dictionary:
	var g := Node3D.new()
	var metal := _mat(0x373a35, 0.52, 0.55)
	var wood := _mat(0x67452b, 0.88)
	var glove := _mat(0x8c8068, 0.95)
	var sleeve := _mat(0x4b533e, 0.92)

	_box(g, 0.185, 0.20, 0.36, wood, 0.0, 0.01, 0.44, 0.05)
	_box(g, 0.22, 0.21, 0.44, metal, 0.0, 0.035, 0.02)
	_box(g, 0.19, 0.16, 0.42, wood, 0.0, 0.045, -0.38)
	_cyl(g, 0.04, 0.64, metal, 0.0, 0.05, -1.18)
	_box(g, 0.125, 0.24, 0.16, metal, 0.0, -0.17, -0.01, -0.18)
	var mag := _box(g, 0.135, 0.30, 0.20, metal, 0.0, -0.24, -0.18, -0.22)
	var sight := _build_optic_sight(0.084, 0.010, 0.018, 0xff3326, 0.02)
	sight["root"].position = Vector3(0.0, 0.275, -0.24)
	g.add_child(sight["root"])
	_box(g, 0.20, 0.18, 0.29, glove, 0.01, -0.18, 0.12)
	_box(g, 0.22, 0.22, 0.50, sleeve, 0.045, -0.34, 0.47, 0.08)

	var muzzle := Vector3(0.0, 0.05, -1.62)
	var flash := _add_muzzle_flash(g, muzzle)
	return {
		"root": g, "base_pos": Vector3(0.39, -0.28, -1.08), "ads_pos": Vector3(0.0, -0.181, -0.19),
		"base_rot": Vector3(0.015, 0.17, 0.01), "ads_rot": Vector3.ZERO, "scale": 0.66,
		"muzzle": muzzle, "flash": flash, "sight": sight,
		"magazine": mag, "magazine_base": mag.position, "finish_mats": [metal, wood],
	}


func _build_shotgun(is_bf: bool) -> Dictionary:
	var g := Node3D.new()
	var dark := _mat(0x1a1c22, 0.55, 0.65)
	var steel := _mat(0x3b404c, 0.38, 0.78)
	var wood := _mat(0x26292e if is_bf else 0x623b24, 0.85)
	var shell_red := _mat(0xb82424, 0.6)
	var hand := _mat(0x8c8068 if is_bf else 0xd6a17a, 0.88)
	var sleeve := _mat(0x4b533e if is_bf else 0x2b3328, 0.90)

	_box(g, 0.22, 0.24, 0.70, dark, 0.0, 0.02, -0.18)
	_cyl(g, 0.054, 1.12, steel, 0.0, 0.085, -0.98)
	_cyl(g, 0.048, 0.94, dark, 0.0, -0.015, -0.90)
	_box(g, 0.20, 0.16, 0.46, wood, 0.0, -0.03, -0.86)
	for i in range(4):
		_box(g, 0.036, 0.125, 0.05, shell_red, -0.12, 0.02, -0.08 - float(i) * 0.08)
	_box(g, 0.18, 0.25, 0.48, wood, 0.0, -0.08, 0.32, -0.18)
	var sight := _build_optic_sight(0.078, 0.009, 0.016, 0xff3326, 0.02)
	sight["root"].position = Vector3(0.0, 0.225, -0.22)
	g.add_child(sight["root"])
	_box(g, 0.20, 0.19, 0.26, hand, 0.01, -0.17, 0.12, -0.10)
	_box(g, 0.22, 0.22, 0.56, sleeve, 0.055, -0.33, 0.48, 0.08)

	var muzzle := Vector3(0.0, 0.085, -1.56)
	var flash := _add_muzzle_flash(g, muzzle)
	return {
		"root": g, "base_pos": Vector3(0.38, -0.28, -0.96), "ads_pos": Vector3(0.0, -0.153, -0.20),
		"base_rot": Vector3(0.015, 0.16, 0.01), "ads_rot": Vector3.ZERO, "scale": 0.68,
		"muzzle": muzzle, "flash": flash, "sight": sight,
		"finish_mats": [steel, dark, wood],
	}


func _build_sniper() -> Dictionary:
	var g := Node3D.new()
	var dark := _mat(0x16191e, 0.5, 0.72)
	var olive := _mat(0x3b4734, 0.82)
	var steel := _mat(0x4b5360, 0.35, 0.85)
	var hand := _mat(0xd6a17a, 0.88)
	var sleeve := _mat(0x2a3326, 0.88)

	_box(g, 0.21, 0.22, 1.02, olive, 0.0, -0.02, -0.22)
	_cyl(g, 0.048, 1.44, steel, 0.0, 0.06, -1.18)
	_box(g, 0.12, 0.105, 0.22, dark, 0.0, 0.06, -1.90)
	_box(g, 0.17, 0.04, 0.04, steel, 0.13, 0.06, -0.04)
	_box(g, 0.11, 0.07, 0.38, dark, 0.0, 0.125, -0.34)
	var scope := _build_optic_scope(0.088, 0.44)
	scope["root"].position = Vector3(0.0, 0.245, -0.44)
	g.add_child(scope["root"])
	var mag := _box(g, 0.13, 0.25, 0.22, dark, 0.0, -0.20, -0.26)
	_box(g, 0.145, 0.27, 0.18, dark, 0.0, -0.21, 0.09, -0.18)
	_box(g, 0.19, 0.19, 0.26, hand, 0.01, -0.21, 0.11, -0.10)
	_box(g, 0.22, 0.22, 0.56, sleeve, 0.045, -0.35, 0.47, 0.09)

	var muzzle := Vector3(0.0, 0.06, -2.02)
	var flash := _add_muzzle_flash(g, muzzle)
	return {
		"root": g, "base_pos": Vector3(0.39, -0.28, -1.04), "ads_pos": Vector3(0.0, -0.167, -0.20),
		"base_rot": Vector3(0.012, 0.15, 0.008), "ads_rot": Vector3.ZERO, "scale": 0.68,
		"muzzle": muzzle, "flash": flash, "sight": scope,
		"magazine": mag, "magazine_base": mag.position, "finish_mats": [olive, steel, dark],
	}


func _build_smg(is_bf: bool) -> Dictionary:
	var g := Node3D.new()
	var dark := _mat(0x1d2128, 0.45, 0.45)
	var body := _mat(0x6b705a if is_bf else 0x4b535e, 0.4, 0.35)
	var polymer := _mat(0x262a31, 0.82)
	var hand := _mat(0x8c8068 if is_bf else 0xc08a66, 0.88)
	var sleeve := _mat(0x4b533e if is_bf else 0x2b333e, 0.90)

	_box(g, 0.21, 0.19, 0.62, body, 0.0, 0.035, -0.22)
	_box(g, 0.15, 0.045, 0.56, dark, 0.0, 0.145, -0.22)
	_box(g, 0.19, 0.14, 0.30, polymer, 0.0, 0.03, -0.62)
	_cyl(g, 0.038, 0.32, dark, 0.0, 0.04, -0.84)
	_box(g, 0.16, 0.18, 0.26, polymer, 0.0, 0.02, 0.20)
	_box(g, 0.13, 0.27, 0.16, polymer, 0.0, -0.18, 0.02, -0.18)
	var mag := _box(g, 0.115, 0.34, 0.14, dark, 0.0, -0.24, -0.22, -0.08)
	var sight := _build_optic_sight(0.074, 0.009, 0.016, 0xff3326, 0.019)
	sight["root"].position = Vector3(0.0, 0.255, -0.24)
	g.add_child(sight["root"])
	_box(g, 0.18, 0.17, 0.23, hand, 0.01, -0.19, 0.08, -0.10)
	_box(g, 0.20, 0.20, 0.44, sleeve, 0.035, -0.34, 0.42, 0.09)

	var muzzle := Vector3(0.0, 0.04, -1.00)
	var flash := _add_muzzle_flash(g, muzzle)
	return {
		"root": g, "base_pos": Vector3(0.36, -0.27, -0.96), "ads_pos": Vector3(0.0, -0.168, -0.18),
		"base_rot": Vector3(0.015, 0.18, 0.01), "ads_rot": Vector3.ZERO, "scale": 0.66,
		"muzzle": muzzle, "flash": flash, "sight": sight,
		"magazine": mag, "magazine_base": mag.position, "finish_mats": [body, dark],
	}


func _build_rpg() -> Dictionary:
	var g := Node3D.new()
	var tube := _mat(0x343b32, 0.72, 0.35)
	var warhead_m := _mat(0x6a6b55, 0.78, 0.2)
	var grip := _mat(0x68462e, 0.88)
	var glove := _mat(0x8c8068, 0.95)
	var sleeve := _mat(0x4b533e, 0.92)

	_cyl(g, 0.105, 1.24, tube, 0.0, 0.02, -0.38, 7)
	_cyl(g, 0.13, 0.18, tube, 0.0, 0.02, -1.06, 7)
	var wh := MeshInstance3D.new()
	var cone := CylinderMesh.new()
	cone.top_radius = 0.0
	cone.bottom_radius = 0.145
	cone.height = 0.38
	cone.radial_segments = 7
	wh.mesh = cone
	wh.material_override = warhead_m
	wh.rotation.x = -PI * 0.5
	wh.position = Vector3(0.0, 0.02, -1.28)
	wh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	g.add_child(wh)
	_box(g, 0.13, 0.15, 0.44, grip, 0.0, -0.14, 0.06, -0.12)
	_box(g, 0.10, 0.20, 0.15, grip, 0.0, -0.16, -0.50, -0.12)
	_box(g, 0.05, 0.11, 0.09, tube, 0.0, 0.14, -0.84)
	_box(g, 0.20, 0.18, 0.24, glove, 0.02, -0.21, 0.15)
	_box(g, 0.22, 0.22, 0.48, sleeve, 0.045, -0.35, 0.46, 0.08)

	var muzzle := Vector3(0.0, 0.02, -1.40)
	var flash := _add_muzzle_flash(g, muzzle)
	return {
		"root": g, "base_pos": Vector3(0.40, -0.28, -1.08), "ads_pos": Vector3(0.0, -0.18, -0.82),
		"base_rot": Vector3(0.015, 0.17, 0.01), "ads_rot": Vector3.ZERO, "scale": 0.66,
		"muzzle": muzzle, "flash": flash, "rocket": wh, "finish_mats": [tube, warhead_m],
	}


func _build_lmg() -> Dictionary:
	var g := Node3D.new()
	var metal := _mat(0x262b30, 0.46, 0.58)
	var olive := _mat(0x434f39, 0.85)
	var box_mat := _mat(0x3b4d32, 0.86)
	var glove := _mat(0x8c8068, 0.95)
	var sleeve := _mat(0x4b533e, 0.92)

	_box(g, 0.26, 0.23, 0.88, metal, 0.0, 0.03, -0.28)
	_box(g, 0.18, 0.055, 0.62, metal, 0.0, 0.165, -0.28)
	_box(g, 0.23, 0.18, 0.56, olive, 0.0, 0.035, -0.82)
	_cyl(g, 0.05, 0.64, metal, 0.0, 0.045, -1.24)
	_box(g, 0.19, 0.25, 0.42, olive, 0.0, -0.02, 0.30)
	_box(g, 0.14, 0.27, 0.18, metal, 0.0, -0.21, 0.05, -0.16)
	var mag := _box(g, 0.28, 0.29, 0.32, box_mat, 0.0, -0.23, -0.26)
	var sight := _build_optic_sight(0.082, 0.010, 0.018, 0xff3326, 0.02)
	sight["root"].position = Vector3(0.0, 0.285, -0.30)
	g.add_child(sight["root"])
	_box(g, 0.20, 0.18, 0.26, glove, 0.015, -0.20, 0.10)
	_box(g, 0.22, 0.22, 0.50, sleeve, 0.045, -0.35, 0.46, 0.08)

	var muzzle := Vector3(0.0, 0.045, -1.58)
	var flash := _add_muzzle_flash(g, muzzle)
	return {
		"root": g, "base_pos": Vector3(0.41, -0.30, -1.06), "ads_pos": Vector3(0.0, -0.194, -0.18),
		"base_rot": Vector3(0.015, 0.16, 0.01), "ads_rot": Vector3.ZERO, "scale": 0.68,
		"muzzle": muzzle, "flash": flash, "sight": sight,
		"magazine": mag, "magazine_base": mag.position, "finish_mats": [metal, olive, box_mat],
	}


func _build_dmr() -> Dictionary:
	var g := Node3D.new()
	var dark := _mat(0x1b2026, 0.48, 0.65)
	var chassis := _mat(0x5c6066, 0.45, 0.55)
	var glove := _mat(0x8c8068, 0.95)
	var sleeve := _mat(0x4b533e, 0.92)

	_box(g, 0.22, 0.21, 0.98, chassis, 0.0, -0.01, -0.24)
	_cyl(g, 0.044, 1.24, dark, 0.0, 0.055, -1.08)
	_box(g, 0.12, 0.10, 0.20, dark, 0.0, 0.055, -1.72)
	_box(g, 0.18, 0.23, 0.44, dark, 0.0, -0.02, 0.34)
	var mag := _box(g, 0.135, 0.27, 0.21, dark, 0.0, -0.20, -0.22)
	_box(g, 0.14, 0.26, 0.17, dark, 0.0, -0.20, 0.09, -0.16)
	var scope := _build_optic_scope(0.084, 0.40)
	scope["root"].position = Vector3(0.0, 0.245, -0.40)
	g.add_child(scope["root"])
	_box(g, 0.20, 0.18, 0.26, glove, 0.01, -0.20, 0.11)
	_box(g, 0.22, 0.22, 0.52, sleeve, 0.045, -0.35, 0.46, 0.09)

	var muzzle := Vector3(0.0, 0.055, -1.84)
	var flash := _add_muzzle_flash(g, muzzle)
	return {
		"root": g, "base_pos": Vector3(0.39, -0.28, -1.04), "ads_pos": Vector3(0.0, -0.167, -0.20),
		"base_rot": Vector3(0.012, 0.15, 0.008), "ads_rot": Vector3.ZERO, "scale": 0.68,
		"muzzle": muzzle, "flash": flash, "sight": scope,
		"magazine": mag, "magazine_base": mag.position, "finish_mats": [chassis, dark],
	}


func set_mode(is_bf: bool) -> void:
	bf_mode = is_bf
	set_weapon(weapon_index)


func set_weapon(index: int) -> void:
	var list := bf_models if bf_mode else street_models
	weapon_index = clampi(index, 0, list.size() - 1)
	_equip_blend = 1.0
	for e in street_models:
		e["root"].visible = false
	for e in bf_models:
		e["root"].visible = false
	list[weapon_index]["root"].visible = true
	_apply_customization_all()


func apply_customization(finish_id: String, attachments: Array, optic_id: String) -> void:
	_finish_id = finish_id
	_attachments = attachments.duplicate()
	_optic_id = optic_id
	_apply_customization_all()


func _apply_customization_all() -> void:
	var f_col := WeaponsData.finish_color(_finish_id)
	var optic := WeaponsData.optic_spec(_optic_id)
	for e in street_models + bf_models:
		var mats: Array = e["finish_mats"]
		var origs: Array = e["orig_cols"]
		for k in range(mats.size()):
			var m := mats[k] as StandardMaterial3D
			m.albedo_color = WeaponsData.hex(f_col) if f_col >= 0 else origs[k]
		var is_rpg := bool(e.get("is_rpg", false))
		var built_in := bool(e.get("built_in_scope", false))
		var dot_optic := _optic_id == "default" or _optic_id == "reddot" or _optic_id == "holo" or _optic_id == "acog"
		var scoped := _attachments.has("scope") and not built_in and not is_rpg and not dot_optic
		var use_acog := not is_rpg and not built_in and not scoped and _optic_id == "thermal_scope"
		var atts: Dictionary = e["attachments"]
		for att_name in atts.keys():
			var node: Node3D = atts[att_name]
			if is_rpg:
				node.visible = false
			elif att_name == "scope":
				node.visible = scoped
			elif att_name == "muzzle_brake":
				node.visible = _attachments.has("muzzle_brake") and not _attachments.has("silencer")
			else:
				node.visible = _attachments.has(att_name)
		var acog_d: Dictionary = e["acog_dict"]
		acog_d["root"].visible = use_acog
		if e.has("sight"):
			var sight_d: Dictionary = e["sight"]
			sight_d["root"].visible = bool(e.get("built_in_scope", false)) and not scoped
			var show_key := "acog" if _optic_id == "acog" else ("holo" if _optic_id == "holo" else "reddot")
			var sgl: Dictionary = e.get("sight_glbs", {})
			for key in sgl.keys():
				var node: Node3D = sgl[key]
				if node != null:
					node.visible = dot_optic and key == show_key and not scoped and not use_acog and not is_rpg
			var dot_m: StandardMaterial3D = sight_d["dot"]
			var o_col := int(optic.get("color", 0xff3326))
			dot_m.albedo_color = WeaponsData.hex(o_col, 0.96)
			dot_m.emission = WeaponsData.hex(o_col)


func trigger_fire() -> void:
	_muzzle_timer = 0.055


func add_mouse_sway(rel_x: float, rel_y: float) -> void:
	_sway_x = clampf(_sway_x - rel_x * 0.0004, -0.035, 0.035)
	_sway_y = clampf(_sway_y + rel_y * 0.0004, -0.035, 0.035)


func get_active_entry() -> Dictionary:
	var list := bf_models if bf_mode else street_models
	return list[clampi(weapon_index, 0, list.size() - 1)]


func update_viewmodel(dt: float, st: Dictionary) -> void:
	_elapsed += dt
	var show := bool(st.get("show", false))
	visible = show
	if not show:
		rotation = Vector3.ZERO
		return

	var melee_swing := float(st.get("melee_swing", 0.0))
	var knife_drawn := bool(st.get("knife_drawn", false))
	knife_model.visible = knife_drawn
	var list := bf_models if bf_mode else street_models
	for i in range(list.size()):
		list[i]["root"].visible = (i == weapon_index) and not knife_drawn
	var other := street_models if bf_mode else bf_models
	for e in other:
		e["root"].visible = false

	var e := get_active_entry()
	var g: Node3D = e["root"]
	if knife_drawn:
		knife_model.position = (Vector3(0.36, -0.28, -1.05) + Vector3(0.07, melee_swing * 0.06, -melee_swing * 0.12)) * VIEWMODEL_DEPTH_SCALE
		knife_model.rotation = Vector3(0.9 - melee_swing * 0.35, 0.0, -0.45 + melee_swing * 0.8)
		knife_model.scale = Vector3.ONE * (0.68 * VIEWMODEL_DEPTH_SCALE)
	var ads := clampf(float(st.get("ads_blend", 0.0)), 0.0, 1.0)
	var speed_ratio := clampf(float(st.get("speed_ratio", 0.0)), 0.0, 1.35)
	var bob_phase := float(st.get("bob_phase", 0.0))
	var sprinting := bool(st.get("sprinting", false))
	var reloading := bool(st.get("reloading", false))
	var reload_prog := clampf(float(st.get("reload_progress", 0.0)), 0.0, 1.0)
	var recoil_kick := clampf(float(st.get("recoil_kick", 0.0)), 0.0, 2.0)
	var lean := clampf(float(st.get("lean", 0.0)), -1.0, 1.0)
	var ammo_count := int(st.get("ammo", 1))

	_sprint_blend = lerpf(_sprint_blend, 1.0 if (sprinting and ads < 0.2 and not reloading) else 0.0, 1.0 - exp(-dt * 11.0))
	_equip_blend = maxf(0.0, _equip_blend - dt * 3.8)
	_sway_x = lerpf(_sway_x, 0.0, 1.0 - exp(-dt * 10.0))
	_sway_y = lerpf(_sway_y, 0.0, 1.0 - exp(-dt * 10.0))
	_muzzle_timer = maxf(0.0, _muzzle_timer - dt)

	var dip := sin(reload_prog * PI) if reloading else 0.0
	var ads_damp := 1.0 - ads * 0.82
	var hip_blend := 1.0 - ads
	var idle_y := sin(_elapsed * 2.1) * 0.0024 * ads_damp
	var idle_x := cos(_elapsed * 1.05) * 0.0016 * ads_damp
	var walk := sin(bob_phase * 0.55) * ads_damp
	var walk_y := absf(sin(bob_phase * 1.1)) * (0.0065 + _sprint_blend * 0.009) * speed_ratio * ads_damp
	var gait_x := cos(bob_phase * 0.55) * (0.0055 + _sprint_blend * 0.011) * speed_ratio * ads_damp

	var sb := _sprint_blend * hip_blend
	var base_pos: Vector3 = e["base_pos"]
	var ads_pos: Vector3 = e["ads_pos"]
	var base_rot: Vector3 = e["base_rot"]
	var ads_rot: Vector3 = e["ads_rot"]
	var equip_dip := _equip_blend * _equip_blend

	var bx := lerpf(base_pos.x, ads_pos.x, ads) - sb * 0.11
	var by := lerpf(base_pos.y, ads_pos.y, ads) - sb * 0.065
	var bz := lerpf(base_pos.z, ads_pos.z, ads) + sb * 0.04
	var rx := lerpf(base_rot.x, ads_rot.x, ads) - sb * 0.22
	var ry := lerpf(base_rot.y, ads_rot.y, ads) + sb * 0.58
	var rz := lerpf(base_rot.z, ads_rot.z, ads) + sb * 0.28

	# Rotate lean cant around camera forward axis so reticle stays centered.
	rotation = Vector3(0.0, 0.0, -lean * 0.14 * ads)

	g.position = Vector3(
		bx + gait_x + idle_x + _sway_x * ads_damp + lean * 0.032 * hip_blend + melee_swing * 0.12,
		by - dip * 0.28 - equip_dip * 0.22 - walk_y + idle_y + _sway_y * ads_damp + melee_swing * 0.08,
		bz + recoil_kick * 0.085 + dip * 0.06 - melee_swing * 0.24
	) * VIEWMODEL_DEPTH_SCALE
	g.rotation_order = EULER_ORDER_YXZ
	g.rotation = Vector3(
		rx + recoil_kick * 0.10 - dip * 0.62 - equip_dip * 0.45 + walk * 0.005 + _sway_y * 1.4 * ads_damp + melee_swing * 0.28,
		ry + gait_x * 0.45 + dip * 0.18 + _sway_x * 1.6 * ads_damp - melee_swing * 0.60,
		rz + dip * 0.2 + gait_x * 0.18 - lean * 0.18 * hip_blend - _sway_x * 0.9 * ads_damp - melee_swing * 0.40
	)
	var sc := float(e.get("scale", 0.68)) * VIEWMODEL_DEPTH_SCALE
	g.scale = Vector3.ONE * sc

	if e.has("magazine") and e.has("magazine_base"):
		var mag: Node3D = e["magazine"]
		var mb: Vector3 = e["magazine_base"]
		mag.position = mb - Vector3(0.0, dip * 0.18, 0.0)
	if e.has("slide"):
		var sl: Node3D = e["slide"]
		sl.position.z = -0.19 + recoil_kick * 0.055
	if e.has("rocket"):
		var rk: Node3D = e["rocket"]
		rk.visible = ammo_count > 0 or (reloading and reload_prog > 0.55)
	if e.has("support_hand"):
		var sup: Node3D = e["support_hand"]
		var s_base: Vector3 = e["support_base"]
		sup.position = s_base
		if reloading and e.has("magazine"):
			var mag_p: Vector3 = (e["magazine"] as Node3D).position
			sup.position = s_base.lerp(Vector3(mag_p.x - 0.09, mag_p.y - 0.04, mag_p.z), minf(1.0, dip * 2.0))
		elif reloading and e.has("rocket"):
			sup.position = s_base.lerp(Vector3(-0.09, -0.07, -0.95), dip)
		sup.rotation.z = dip * 0.22

	if character_arms:
		var parent := knife_model if knife_drawn else g
		if character_arms.get_parent() != parent:
			character_arms.get_parent().remove_child(character_arms)
			parent.add_child(character_arms)
		character_arms.scale = Vector3.ONE * 2.0
		if knife_drawn:
			character_arms.pose(Vector3(0.0, -0.04, 0.30), Vector3(-100.0, 0.0, 0.0))
		else:
			var support: Node3D = e["support_hand"]
			character_arms.pose(Vector3(0.015, -0.20, 0.08), support.position)

	var flash: Node3D = e["flash"]
	flash.visible = _muzzle_timer > 0.0
	if flash.visible:
		var fs := randf_range(0.75, 1.25)
		flash.scale = Vector3(fs, fs, fs)
		flash.rotation.z = randf_range(0.0, TAU)
