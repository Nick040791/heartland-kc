extends RefCounted
## Procedural radial starburst 3D muzzle flash + dynamic OmniLight3D.
##
## Eliminates hard opaque square billboards by generating a soft 6-ray
## alpha-faded starburst ImageTexture + crossed axial flame plumes + hot core.

static func get_starburst_texture() -> ImageTexture:
	var img: Image = null
	if Engine.has_meta("muzzle_star_img"):
		img = Engine.get_meta("muzzle_star_img") as Image
	else:
		var size := 64
		img = Image.create(size, size, false, Image.FORMAT_RGBA8)
		var half := float(size - 1) * 0.5
		for y in range(size):
			var uy := (float(y) - half) / half
			for x in range(size):
				var ux := (float(x) - half) / half
				var r := sqrt(ux * ux + uy * uy)
				if r >= 0.96:
					img.set_pixel(x, y, Color(1.0, 0.72, 0.25, 0.0))
					continue
				var ang := atan2(uy, ux)
				var fall := pow(maxf(0.0, 1.0 - r / 0.96), 2.15)
				var rays := pow(maxf(0.0, 0.5 + 0.5 * cos(ang * 6.0)), 4.5) * fall
				var sub_rays := pow(maxf(0.0, 0.5 + 0.5 * cos(ang * 12.0 + 0.4)), 6.0) * fall * 0.55
				var core := exp(-r * r * 16.0)
				var alpha := clampf(core + rays * 0.85 + sub_rays * 0.45, 0.0, 1.0)
				var warm := clampf(core * 1.15, 0.0, 1.0)
				var col := Color(1.0, lerpf(0.62, 0.98, warm), lerpf(0.18, 0.86, warm), alpha)
				img.set_pixel(x, y, col)
		Engine.set_meta("muzzle_star_img", img)
	return ImageTexture.create_from_image(img)


static func create_3d_flash(parent: Node3D, pos: Vector3, scale_mult: float = 1.0, add_light: bool = true) -> Node3D:
	var root := Node3D.new()
	root.name = "MuzzleFlashFX"
	root.position = pos
	root.visible = false
	parent.add_child(root)

	var tex := get_starburst_texture()
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = tex
	mat.albedo_color = Color(1.0, 0.92, 0.75, 1.0)
	mat.emission_enabled = true
	mat.emission_texture = tex
	mat.emission = Color(1.0, 0.72, 0.28, 1.0)
	mat.emission_energy_multiplier = 2.6
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED

	# Frontal starburst disc
	var front := MeshInstance3D.new()
	var fq := QuadMesh.new()
	fq.size = Vector2(0.32 * scale_mult, 0.32 * scale_mult)
	front.mesh = fq
	front.material_override = mat
	front.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(front)

	# Crossed volumetric side plumes shooting forward (-Z)
	for rz in [-PI * 0.25, PI * 0.25]:
		var plume := MeshInstance3D.new()
		var pq := QuadMesh.new()
		pq.size = Vector2(0.38 * scale_mult, 0.18 * scale_mult)
		plume.mesh = pq
		plume.material_override = mat
		plume.position = Vector3(0.0, 0.0, -0.14 * scale_mult)
		plume.rotation = Vector3(0.0, PI * 0.5, rz)
		plume.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		root.add_child(plume)

	# Hot white core sphere
	var core := MeshInstance3D.new()
	var sp := SphereMesh.new()
	sp.radius = 0.036 * scale_mult
	sp.height = 0.072 * scale_mult
	sp.radial_segments = 8
	sp.rings = 4
	core.mesh = sp
	var cmat := StandardMaterial3D.new()
	cmat.albedo_color = Color(1.0, 0.97, 0.85, 0.95)
	cmat.emission_enabled = true
	cmat.emission = Color(1.0, 0.90, 0.60, 1.0)
	cmat.emission_energy_multiplier = 3.2
	cmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	cmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	cmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	core.material_override = cmat
	core.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(core)

	if add_light:
		var light := OmniLight3D.new()
		light.name = "MuzzleLight"
		light.light_color = Color(1.0, 0.78, 0.42)
		light.light_energy = 3.2 * scale_mult
		light.omni_range = 6.5 * scale_mult
		root.add_child(light)

	return root
