# Destructible meshes

Drop your own `.glb`, `.gltf`, `.mesh`, `.tscn` or `.res` files here (or in
`user://meshes`) and they appear in the Map Editor's **Destructibles** tab.

Then in the editor:
1. Pick a base map (any arena or `heartland`).
2. Open the **Destructibles** tab, choose the mesh, set HP and scale.
3. Press **Place destructible** and click the world to drop it.

Custom destructibles register with the active map's destruction root, so
bullets (weapons with `building_damage`), RPG blasts and vehicle impacts
collapse them into rubble; the collider is disabled so you cannot fall through.
