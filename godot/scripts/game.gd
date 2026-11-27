extends Node2D
## Матч: строит мир (земля, стены, свет), ведёт бойцов, шары, способности, ИИ и правила режимов.

signal finished(title: String, text: String)
signal quit_to_menu

const Maps = preload("res://scripts/maps.gd")
const UnitScript = preload("res://scripts/unit.gd")
const Drawer = preload("res://scripts/drawer.gd")
const HudScript = preload("res://scripts/hud.gd")

const UNIT_R = 14.0
const CELL = 20.0
const FLAG_R = 75.0
const REVIVE_TIME = 1.5
const NEAR_SENSE = 85.0
const HEAR_SHOT = 450.0
const SUN = Vector2(0.5, 0.7)

var cfg: Dictionary = {}
var mode: Dictionary = {}
var map: Dictionary = {}
var demo := false
var player_fid := ""

var units: Array = []
var player = null
var bullets: Array = []
var smokes: Array = []
var grenades: Array = []
var decoys: Array = []
var flags: Array = []
var texts: Array = []
var fx: Array = []
var feed: Array = []
var decals: PackedVector2Array = PackedVector2Array()
var decals_dirty := false
var score := [0, 0]
var score_acc := 0.0
var time_left := 0.0
var reveal := [0.0, 0.0]
var seen := [{}, {}]   # кого видит команда: {unit: true}
var paused := false
var over := false
var hit_mark := 0.0
var clock := 0.0
var shake := 0.0
var target_score := 0

var astar := AStarGrid2D.new()
var cols := 0
var rows := 0

var camo_textures: Array = []
var radial_tex: Texture2D
var camera: Camera2D
var hud
var cone_light: PointLight2D
var near_light: PointLight2D
var layer_decals
var layer_flags
var layer_fx
var layer_texts
var bush_nodes: Array = []
var tree_nodes: Array = []
var demo_focus = null
var demo_t := 0.0


func setup(p_cfg: Dictionary, p_fid: String, p_demo: bool) -> void:
	cfg = p_cfg
	player_fid = p_fid
	demo = p_demo
	if demo:
		cfg["mode"] = "points"
		cfg["fog"] = 0
		cfg["match_time"] = 0
		cfg["team_size"] = 5
		cfg["win_score"] = 100000
		cfg["down_time"] = 6
		cfg["respawn_time"] = 3
		cfg["friendly_fire"] = 0


func player_team() -> int:
	return 0


## разница углов в диапазоне [-PI, PI] (своя, чтобы работать и в Godot 4.2)
func adiff(from: float, to: float) -> float:
	return wrapf(to - from, -PI, PI)


# =================================================================== постройка мира
func _ready() -> void:
	mode = Config.MODES[cfg["mode"]]
	target_score = cfg["win_score"] if cfg["win_score"] > 0 else mode["def_score"]
	map = Maps.new().build(cfg["map"])
	time_left = float(cfg["match_time"]) if cfg["match_time"] > 0 else INF
	camo_textures = [_make_camo(Color("#5c6646"), [[Color("#4a5236"), 38, 3.2], [Color("#6f7a52"), 30, 2.6], [Color("#3b3f2a"), 26, 1.6], [Color("#7d7b58"), 14, 1.8], [Color("#2f3322"), 18, 0.9]], 7),
		_make_camo(Color("#b9a882"), [[Color("#8c7553"), 14, 6.0], [Color("#6e7553"), 12, 5.0], [Color("#d8cba6"), 10, 4.0], [Color("#9a8a62"), 12, 4.0], [Color("#4b3a26"), 22, 1.2]], 13)]
	radial_tex = _make_radial(64)
	_build_nav()
	_build_ground()
	_build_walls()
	_build_foliage()
	layer_decals = _proxy(-19, _draw_decals)
	layer_flags = _proxy(-18, _draw_flags)
	layer_fx = _proxy(5, _draw_fx)
	# надписи — на отдельном слое, чтобы темнота их не гасила
	var text_layer = CanvasLayer.new()
	text_layer.layer = 1
	text_layer.follow_viewport_enabled = true
	add_child(text_layer)
	layer_texts = Drawer.new()
	layer_texts.draw_fn = _draw_texts
	text_layer.add_child(layer_texts)

	for fl in map["flags"]:
		if mode["flags"].has(fl["name"]):
			flags.append({"name": fl["name"], "pos": fl["pos"], "prog": 0.0, "owner": -1})

	# команды: игрок + случайные бойцы TGT; у противника те же роли
	var others = Config.FIGHTER_ORDER.filter(func(k): return k != player_fid)
	others.shuffle()
	var roster = ([player_fid] + others).slice(0, int(cfg["team_size"]))
	var n = roster.size()
	for i in n:
		_spawn_unit(0, roster[i], Config.FIGHTERS[roster[i]]["callsign"], i == 0 and not demo, i, n)
	for j in n:
		_spawn_unit(1, roster[j], "Синий-%d" % (j + 1), false, j, n)
	player = units[0]
	if cfg["mode"] == "milsim":
		score = [n, n]

	camera = Camera2D.new()
	camera.zoom = Vector2.ONE * (1.45 if map["theme"] == "cqb" else 1.25)
	camera.position_smoothing_enabled = true
	camera.position_smoothing_speed = 2.0 if demo else 8.0
	camera.limit_left = -100
	camera.limit_top = -100
	camera.limit_right = int(map["w"]) + 100
	camera.limit_bottom = int(map["h"]) + 100
	camera.position = player.position
	add_child(camera)
	camera.make_current()

	_build_lights()

	if not demo:
		var hud_layer = CanvasLayer.new()
		hud_layer.layer = 10
		add_child(hud_layer)
		hud = HudScript.new()
		hud.game = self
		hud_layer.add_child(hud)
		Input.mouse_mode = Input.MOUSE_MODE_HIDDEN
		print("[TGT] матч начался: игрок — ", player.callsign, ", управление WASD + мышь")


func _exit_tree() -> void:
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE


func _proxy(z: int, fn: Callable):
	var d = Drawer.new()
	d.z_index = z
	d.draw_fn = fn
	add_child(d)
	return d


func _spawn_unit(team: int, fid: String, uname: String, is_pl: bool, i: int, n: int) -> void:
	var u = UnitScript.new()
	u.setup(self, team, fid, uname, is_pl, i)
	var sp: Vector2 = map["spawns"][team]
	u.position = sp + Vector2(randf_range(-20, 20), (i - (n - 1) / 2.0) * 36.0)
	add_child(u)
	units.append(u)


func _make_camo(base: Color, blots: Array, seed_v: int) -> Texture2D:
	var S = 64
	var img = Image.create(S, S, false, Image.FORMAT_RGBA8)
	img.fill(base)
	var rng = RandomNumberGenerator.new()
	rng.seed = seed_v
	for b in blots:
		for i in int(b[1]):
			var cx = rng.randf() * S
			var cy = rng.randf() * S
			var r = float(b[2]) * (0.5 + rng.randf())
			var stretch = 1.0 + rng.randf() * 0.8
			var ri = int(ceil(r * stretch)) + 1
			for dy in range(-ri, ri + 1):
				for dx in range(-ri, ri + 1):
					if (dx / stretch) * (dx / stretch) + dy * dy <= r * r:
						img.set_pixel(posmod(int(cx) + dx, S), posmod(int(cy) + dy, S), b[0])
	return ImageTexture.create_from_image(img)


func _make_radial(size: int) -> Texture2D:
	var g = Gradient.new()
	g.set_color(0, Color(1, 1, 1, 1))
	g.set_color(1, Color(1, 1, 1, 0))
	var t = GradientTexture2D.new()
	t.gradient = g
	t.width = size
	t.height = size
	t.fill = GradientTexture2D.FILL_RADIAL
	t.fill_from = Vector2(0.5, 0.5)
	t.fill_to = Vector2(1.0, 0.5)
	return t


func _make_cone_texture(fov_deg: float, view: float) -> Texture2D:
	# текстура света-конуса: смотрит вправо, мягкие края, плюс маленький круг вокруг бойца
	var S = 256
	var half = deg_to_rad(fov_deg) / 2.0
	var img = Image.create(S, S, false, Image.FORMAT_RGBA8)
	var c = S / 2.0
	var near_k = NEAR_SENSE / view
	for y in S:
		for x in S:
			var dx = x - c
			var dy = y - c
			var d = sqrt(dx * dx + dy * dy) / c
			var v = 0.0
			if d <= 1.0:
				var a = absf(atan2(dy, dx))
				var edge = clampf((half - a) / 0.09, 0.0, 1.0)
				v = edge * (1.0 - pow(d, 2.2))
				if d < near_k:
					v = maxf(v, 0.85 * (1.0 - d / near_k))
			img.set_pixel(x, y, Color(1, 1, 1, clampf(v, 0.0, 1.0)))
	return ImageTexture.create_from_image(img)


func _build_lights() -> void:
	if int(cfg["fog"]) == 0:
		return
	var cm = CanvasModulate.new()
	cm.color = Color(0.17, 0.2, 0.17) if map["theme"] == "forest" else Color(0.16, 0.17, 0.2)
	add_child(cm)
	var pf = player.f
	cone_light = PointLight2D.new()
	cone_light.texture = _make_cone_texture(pf["fov"], pf["view"])
	cone_light.texture_scale = pf["view"] * 2.0 / 256.0
	cone_light.energy = 1.35
	cone_light.color = Color(1.0, 0.94, 0.82)
	cone_light.shadow_enabled = true
	cone_light.shadow_filter = Light2D.SHADOW_FILTER_PCF5
	cone_light.shadow_filter_smooth = 3.0
	add_child(cone_light)
	near_light = PointLight2D.new()
	near_light.texture = radial_tex
	near_light.texture_scale = 5.0
	near_light.energy = 0.35
	near_light.color = Color(0.8, 0.85, 1.0)
	add_child(near_light)


func _build_nav() -> void:
	cols = int(ceil(map["w"] / CELL))
	rows = int(ceil(map["h"] / CELL))
	astar.region = Rect2i(0, 0, cols, rows)
	astar.cell_size = Vector2(CELL, CELL)
	astar.diagonal_mode = AStarGrid2D.DIAGONAL_MODE_ONLY_IF_NO_OBSTACLES
	astar.update()
	for o in map["obst"]:
		var r: Rect2 = o["rect"].grow(UNIT_R + 2.0)
		var c0 = int(floor(r.position.x / CELL))
		var c1 = int(ceil(r.end.x / CELL))
		var r0 = int(floor(r.position.y / CELL))
		var r1 = int(ceil(r.end.y / CELL))
		for cy in range(maxi(r0, 0), mini(r1, rows)):
			for cx in range(maxi(c0, 0), mini(c1, cols)):
				if r.has_point(Vector2(cx * CELL + CELL / 2.0, cy * CELL + CELL / 2.0)):
					astar.set_point_solid(Vector2i(cx, cy), true)


func _cell(p: Vector2) -> Vector2i:
	return Vector2i(clampi(int(p.x / CELL), 0, cols - 1), clampi(int(p.y / CELL), 0, rows - 1))


func _nearest_free(c: Vector2i) -> Vector2i:
	if not astar.is_point_solid(c):
		return c
	for rad in range(1, 7):
		for dy in range(-rad, rad + 1):
			for dx in range(-rad, rad + 1):
				var n = c + Vector2i(dx, dy)
				if n.x >= 0 and n.y >= 0 and n.x < cols and n.y < rows and not astar.is_point_solid(n):
					return n
	return c


func free_point(p: Vector2) -> bool:
	return not astar.is_point_solid(_cell(p))


func find_path(a: Vector2, b: Vector2) -> Array:
	var pa = _nearest_free(_cell(a))
	var pb = _nearest_free(_cell(b))
	var raw = astar.get_point_path(pa, pb)
	var out: Array = []
	for p in raw:
		out.append(p + Vector2(CELL / 2.0, CELL / 2.0))
	if out.size() > 0:
		out.remove_at(0)
	if out.is_empty():
		out.append(b)
	return out


func _build_walls() -> void:
	var walls = _proxy(6, _draw_walls)
	walls.queue_redraw()
	for o in map["obst"]:
		var r: Rect2 = o["rect"]
		var body = StaticBody2D.new()
		body.collision_layer = 1
		body.collision_mask = 0
		body.position = r.get_center()
		var cs = CollisionShape2D.new()
		var rs = RectangleShape2D.new()
		rs.size = r.size
		cs.shape = rs
		body.add_child(cs)
		add_child(body)
		# тень от фонаря бойца
		var occ = LightOccluder2D.new()
		var poly = OccluderPolygon2D.new()
		var hw = r.size.x / 2.0
		var hh = r.size.y / 2.0
		poly.polygon = PackedVector2Array([Vector2(-hw, -hh), Vector2(hw, -hh), Vector2(hw, hh), Vector2(-hw, hh)])
		occ.occluder = poly
		occ.position = r.get_center()
		add_child(occ)


func _build_ground() -> void:
	var g = _proxy(-20, _draw_ground)
	g.queue_redraw()


func _build_foliage() -> void:
	var i = 0
	for b in map["bushes"]:
		i += 1
		var seed_v = i
		var r = b["r"]
		var d = _proxy(7, func(c): _draw_foliage(c, r, ["#1f3518", "#22391a", "#2c4a20", "#365a26", "#41692c", "#4f7a34", "#5f8b3c"], int(r * 1.4), seed_v))
		d.position = b["pos"]
		bush_nodes.append({"node": d, "data": b, "rustle": 0.0})
	for t in map["trees"]:
		i += 1
		var seed_v = i + 40
		var r = t["r"]
		var d = _proxy(9, func(c): _draw_foliage(c, r, ["#16260f", "#1c3013", "#243d18", "#2d4a1d", "#385a24", "#456b2b", "#557d33", "#6a9040"], int(r * 2), seed_v))
		d.position = t["pos"] + SUN * -6.0
		d.scale = Vector2.ONE * 1.15
		tree_nodes.append({"node": d, "data": t})


# =================================================================== видимость
func line_clear(a: Vector2, b: Vector2) -> bool:
	var space = get_world_2d().direct_space_state
	var q = PhysicsRayQueryParameters2D.create(a, b, 1)
	if not space.intersect_ray(q).is_empty():
		return false
	for s in smokes:
		if s["r"] > 20.0 and Geometry2D.segment_intersects_circle(a, b, s["pos"], s["r"] * 0.8) != -1.0:
			return false
	return true


func in_bush(p: Vector2) -> bool:
	for b in map["bushes"]:
		if p.distance_squared_to(b["pos"]) < pow(b["r"] * 0.85, 2):
			return true
	return false


func in_view_cone(obs, p: Vector2) -> bool:
	var d = obs.position.distance_to(p)
	if d < NEAR_SENSE:
		return true
	if int(cfg["fog"]) == 0:
		return d < 1100.0
	return d <= obs.f["view"] and absf(adiff(obs.angle, (p - obs.position).angle())) <= deg_to_rad(obs.f["fov"]) / 2.0


func can_see(obs, t) -> bool:
	if t.state == "out":
		return false
	if reveal[obs.team] > 0.0:
		return true
	var d = obs.position.distance_to(t.position)
	var heard = t.reveal_t > 0.0 and d < HEAR_SHOT
	if not heard and not in_view_cone(obs, t.position):
		return false
	if not line_clear(obs.position, t.position):
		return false
	if t.state != "alive" or t.reveal_t > 0.0:
		return true
	if t.concealed():
		var still = t.still_t > 0.6 and (t.f.get("ghillie", false) or t.camo_t > 0.0)
		return d < (35.0 if still else 110.0)
	return true


func _update_visibility() -> void:
	for team in 2:
		var set_ = {}
		for e in units:
			if e.team == team or e.state == "out":
				continue
			for m in units:
				if m.team == team and m.state == "alive" and can_see(m, e):
					set_[e] = true
					break
		seen[team] = set_


func player_sees(e) -> bool:
	if demo or int(cfg["fog"]) == 0 or reveal[0] > 0.0:
		return true
	if player.state == "out":
		return seen[0].has(e)
	return can_see(player, e)


# =================================================================== оружие и способности
func start_reload(u) -> void:
	if u.state != "alive" or u.reload_t > 0.0 or u.ammo == u.f["mag"]:
		return
	u.reload_t = u.f["reload"] * (0.5 if u.lead_t > 0.0 else 1.0)


func _spawn_bb(u, p: Vector2, a: float, speed: float, rng_: float, sup: bool = false) -> void:
	bullets.append({"pos": p, "prev": p, "vel": Vector2.from_angle(a) * speed, "travel": 0.0, "range": rng_, "team": u.team, "owner": u, "suppress": sup})


func try_fire(u) -> void:
	var f = u.f
	if u.state != "alive" or u.fire_cd > 0.0 or u.reload_t > 0.0 or u.dash_t > 0.0:
		return
	if u.ammo <= 0:
		start_reload(u)
		return
	var fast = u.buff_t > 0.0 and (u.kit == "dash" or u.kit == "suppress")
	u.fire_cd = f["rof"] * (0.55 if fast else 1.0)
	u.ammo -= 1
	var sup = 0.08 if u.suppress_t > 0.0 else 0.0
	var moving = (0.05 if f["rof"] > 0.3 else 0.02) if u.velocity.length() > 20.0 else 0.0
	var spread = (f["spread"] + sup + moving) * (0.6 if u.lead_t > 0.0 else 1.0)
	var muzzle = u.position + Vector2.from_angle(u.angle) * (UNIT_R + 10.0)
	for i in int(f["pellets"]):
		var a = u.angle + randf_range(-1.0, 1.0) * spread
		_spawn_bb(u, muzzle, a, f["bb_speed"] * randf_range(0.95, 1.05), f["range"] * randf_range(0.9, 1.05), u.kit == "suppress" and u.buff_t > 0.0)
	if not f.get("silent", false):
		_flash(muzzle, f["pellets"] > 1 or f["rof"] > 0.3)
	fx.append({"kind": "puff", "pos": muzzle, "vel": Vector2.from_angle(u.angle) * 40.0, "t": 0.0, "life": 0.35, "r": 4.0})
	u.reveal_t = 0.12 if f.get("silent", false) else 1.2
	u.camo_t = 0.0
	if u.ammo <= 0:
		start_reload(u)


func _flash(p: Vector2, big: bool) -> void:
	fx.append({"kind": "flash", "pos": p, "t": 0.0, "life": 0.06, "big": big})
	# вспышка реально подсвечивает темноту — выдаёт стрелка
	if int(cfg["fog"]) == 1:
		var l = PointLight2D.new()
		l.texture = radial_tex
		l.texture_scale = 3.5 if big else 2.5
		l.energy = 1.6
		l.color = Color(1.0, 0.8, 0.5)
		l.position = p
		add_child(l)
		get_tree().create_timer(0.06).timeout.connect(l.queue_free)


func _throw_to(u, aim: Vector2, max_d: float) -> Vector2:
	var t = aim
	if t.distance_to(u.position) > max_d:
		t = u.position + (t - u.position).normalized() * max_d
	return Vector2(clampf(t.x, 20, map["w"] - 20), clampf(t.y, 20, map["h"] - 20))


func use_ability(u, aim = null) -> bool:
	if u.state != "alive" or u.ability_cd > 0.0:
		return false
	var f = u.f
	var aim_p: Vector2 = aim if aim != null else u.position + Vector2.from_angle(u.angle) * 200.0
	match u.kit:
		"dash":
			var dir = u.velocity if u.velocity.length() > 10.0 else Vector2.from_angle(u.angle)
			u.dash_dir = dir.angle()
			u.dash_t = 0.2
			u.buff_t = 3.0
			_burst(u.position, Color(0.75, 0.7, 0.55, 0.6), 14, 120.0, 0.6)
		"recon":
			reveal[u.team] = 6.0
			fx.append({"kind": "ping", "pos": u.position, "t": 0.0, "life": 1.2})
		"suppress":
			u.buff_t = 4.0
		"bush":
			u.camo_t = 8.0
		"smoke":
			grenades.append({"kind": "smoke", "owner": u, "from": u.position, "pos": u.position, "to": _throw_to(u, aim_p, 380.0), "t": 0.0, "life": 0.6})
		"grenade":
			grenades.append({"kind": "bb", "owner": u, "from": u.position, "pos": u.position, "to": _throw_to(u, aim_p, 340.0), "t": 0.0, "life": 0.75})
		"clown":
			var p = _throw_to(u, aim_p, 160.0)
			if not free_point(p):
				p = u.position
			decoys.append({"pos": p, "team": u.team, "t": 7.0, "hp": 4, "angle": u.angle, "is_decoy": true, "state": "alive", "velocity": Vector2.ZERO})
		"lead":
			for m in units:
				if m.team == u.team and m.state == "alive" and m.position.distance_to(u.position) < 280.0:
					m.lead_t = 6.0
					m.suppress_t = 0.0
			fx.append({"kind": "ring", "pos": u.position, "t": 0.0, "life": 0.6, "r": 280.0})
		"radio":
			var n = 0
			for m in units:
				if m.team == u.team and m != u:
					if m.state == "out" and m.out_t != INF:
						m.out_t = 0.0
						n += 1
					elif m.state == "down":
						m.down_t += 6.0
						n += 1
			if u.team == 0:
				add_feed("%s: «База, приём!» (%d)" % [u.callsign, n], Config.TEAM_COLORS[0])
	u.ability_cd = f["cd"]
	if u.team == 0 and u.kit != "radio":
		add_feed("%s: «%s»" % [u.callsign, f["ability"]], Config.TEAM_COLORS[0])
	return true


func hit_unit(victim, shooter) -> void:
	var friendly = victim.team == shooter.team
	victim.state = "down"
	victim.down_t = float(cfg["down_time"])
	victim.revive_p = 0.0
	victim.reload_t = 0.0
	victim.velocity = Vector2.ZERO
	victim.camo_t = 0.0
	victim.buff_t = 0.0
	victim.dash_t = 0.0
	victim.flash_t = 0.25
	victim.outs += 1
	if not friendly:
		shooter.hits += 1
		if cfg["mode"] != "milsim":
			score[shooter.team] += mode["hit_score"]
	texts.append({"pos": victim.position + Vector2(0, -26), "text": "ХИТ (свой)!" if friendly else "ХИТ!", "t": 0.0, "life": 1.3, "color": Color.WHITE})
	add_feed("%s → %s%s" % [shooter.callsign, victim.callsign, " (по своим)" if friendly else ""], Color("#ff5b5b") if friendly else Config.TEAM_COLORS[shooter.team])
	_burst(victim.position, Color(1, 0.95, 0.8), 16, 180.0, 0.45)
	fx.append({"kind": "ring", "pos": victim.position, "t": 0.0, "life": 0.4, "r": 40.0})
	if victim.is_player:
		shake = 8.0
	if shooter.is_player:
		hit_mark = 0.25
	if float(cfg["down_time"]) <= 0.0:
		go_out(victim)


func go_out(u) -> void:
	u.state = "out"
	u.path = []
	u.down_t = 0.0
	u.visible = false
	u.collision_layer = 0
	if cfg["mode"] == "milsim":
		u.out_t = INF
		add_feed("%s выбыл" % u.callsign, Color(0.7, 0.7, 0.7))
	else:
		u.out_t = float(cfg["respawn_time"])


func respawn(u) -> void:
	var sp: Vector2 = map["spawns"][u.team]
	u.position = sp + Vector2(randf_range(-30, 30), randf_range(-150, 150))
	u.state = "alive"
	u.visible = true
	u.collision_layer = 2
	u.ammo = u.f["mag"]
	u.reload_t = 0.0
	u.path = []
	u.target = null
	u.buff_t = 0.0
	u.goal = null


func add_feed(text: String, color: Color) -> void:
	if demo:
		return
	feed.push_front({"text": text, "color": color, "t": 6.0})
	if feed.size() > 7:
		feed.pop_back()


func _burst(p: Vector2, color: Color, amount: int, speed: float, life: float) -> void:
	var ps = CPUParticles2D.new()
	ps.position = p
	ps.z_index = 8
	ps.one_shot = true
	ps.explosiveness = 1.0
	ps.amount = amount
	ps.lifetime = life
	ps.spread = 180.0
	ps.gravity = Vector2.ZERO
	ps.initial_velocity_min = speed * 0.3
	ps.initial_velocity_max = speed
	ps.damping_min = speed * 0.8
	ps.damping_max = speed * 1.6
	ps.scale_amount_min = 1.5
	ps.scale_amount_max = 3.0
	var g = Gradient.new()
	g.set_color(0, color)
	g.set_color(1, Color(color.r, color.g, color.b, 0.0))
	ps.color_ramp = g
	ps.emitting = true
	add_child(ps)
	get_tree().create_timer(life + 0.5).timeout.connect(ps.queue_free)


func _smoke_cloud(p: Vector2) -> Dictionary:
	var ps = CPUParticles2D.new()
	ps.position = p
	ps.z_index = 10
	ps.amount = 48
	ps.lifetime = 3.0
	ps.preprocess = 0.5
	ps.texture = radial_tex
	ps.emission_shape = CPUParticles2D.EMISSION_SHAPE_SPHERE
	ps.emission_sphere_radius = 55.0
	ps.spread = 180.0
	ps.gravity = Vector2(6, -3)
	ps.initial_velocity_min = 4.0
	ps.initial_velocity_max = 18.0
	ps.angular_velocity_min = -20.0
	ps.angular_velocity_max = 20.0
	ps.scale_amount_min = 1.8
	ps.scale_amount_max = 3.2
	var g = Gradient.new()
	g.set_color(0, Color(0.86, 0.88, 0.86, 0.0))
	g.add_point(0.25, Color(0.86, 0.88, 0.86, 0.5))
	g.set_color(g.get_point_count() - 1, Color(0.8, 0.82, 0.8, 0.0))
	ps.color_ramp = g
	ps.emitting = true
	add_child(ps)
	return {"pos": p, "r": 0.0, "t": 0.0, "life": 8.0, "node": ps}


# =================================================================== ИИ
func _choose_goal(u) -> Dictionary:
	if u.f.get("medic", false):
		var down = units.filter(func(o): return o.team == u.team and o.state == "down" and o.down_t > 2.0 and o.position.distance_to(u.position) < 650.0)
		if not down.is_empty():
			down.sort_custom(func(a, b): return a.position.distance_to(u.position) < b.position.distance_to(u.position))
			return {"pos": down[0].position, "revive": down[0]}
	var long_range = u.f["range"] > 750.0
	var W = map["w"]
	var H = map["h"]
	if flags.is_empty():
		var vis = seen[u.team].keys().filter(func(e): return e.state == "alive")
		for tries in 8:
			var g: Vector2
			if not vis.is_empty():
				vis.sort_custom(func(a, b): return a.position.distance_to(u.position) < b.position.distance_to(u.position))
				var e = vis[0]
				var off = 350.0 if long_range else 120.0
				var a = (u.position - e.position).angle() + randf_range(-0.6, 0.6)
				g = e.position + Vector2.from_angle(a) * off
			else:
				var toward = 1.0 if u.team == 0 else -1.0
				g = Vector2(W / 2.0 + toward * randf_range(-300.0, 150.0 if long_range else W * 0.38), randf_range(100.0, H - 100.0))
			g = Vector2(clampf(g.x, 40, W - 40), clampf(g.y, 40, H - 40))
			if free_point(g):
				return {"pos": g}
		return {"pos": Vector2(W / 2.0, H / 2.0)}
	var best = null
	var best_s = INF
	for i in flags.size():
		var fl = flags[i]
		var s = fl["pos"].distance_to(u.position)
		if fl["owner"] == u.team and absf(fl["prog"]) >= 100.0:
			s += 700.0
		s += ((u.idx + i) % 3) * 150.0 + u.bias * ((i + u.idx) % 2)
		if long_range and flags.size() > 1 and fl["name"] == "B":
			s += 250.0
		if s < best_s:
			best_s = s
			best = fl
	var off2 = 260.0 if long_range and map["theme"] == "forest" else 45.0
	var side = -1.0 if u.team == 0 else 1.0
	for tries in 8:
		var g2 = best["pos"] + Vector2(side * randf_range(off2 * 0.6, off2) + randf_range(-25, 25), randf_range(-off2 * 0.6, off2 * 0.6))
		if free_point(g2):
			return {"pos": g2}
	return {"pos": best["pos"]}


func _ai_ability(u, target, td: float) -> void:
	if u.ability_cd > 0.0:
		return
	match u.kit:
		"dash":
			if target and td < 380.0:
				u.velocity = Vector2.from_angle((_tpos(target) - u.position).angle() + u.strafe * 1.2) * 100.0
				use_ability(u)
		"suppress":
			if target:
				use_ability(u)
		"bush":
			if target and td > 350.0:
				use_ability(u)
		"recon":
			if not target and seen[u.team].is_empty() and reveal[u.team] <= 0.0:
				use_ability(u)
		"smoke":
			if target and ((u.goal and u.goal.has("revive")) or td < 300.0):
				use_ability(u, (u.position + _tpos(target)) / 2.0)
		"grenade":
			if target and td > 120.0 and td < 360.0:
				use_ability(u, _tpos(target))
		"clown":
			if target and not (target is Dictionary) and td < 450.0:
				use_ability(u, u.position + Vector2.from_angle(u.angle + 1.2 * u.strafe) * 120.0)
		"lead":
			if target:
				var near = 0
				for m in units:
					if m.team == u.team and m != u and m.state == "alive" and m.position.distance_to(u.position) < 280.0:
						near += 1
				if near >= 2:
					use_ability(u)
		"radio":
			var waiting = 0
			for m in units:
				if m.team == u.team and m != u and m.state != "alive" and m.out_t != INF:
					waiting += 1
			if waiting >= 2:
				use_ability(u)


func _tpos(t) -> Vector2:
	return t["pos"] if t is Dictionary else t.position


func _tvel(t) -> Vector2:
	return Vector2.ZERO if t is Dictionary else t.velocity


func _update_ai(u, dt: float) -> Vector2:
	var f = u.f
	var skill = Config.DIFFICULTY[cfg["difficulty"]] if u.team == 1 else {"aim": 1.0, "react": 1.0}
	var target = null
	var td = INF
	for e in seen[u.team]:
		if e.state != "alive":
			continue
		var d = u.position.distance_to(e.position)
		if d > f["range"] * 1.05 or d >= td:
			continue
		if not line_clear(u.position, e.position):
			continue
		td = d
		target = e
	for dc in decoys:
		if dc["team"] == u.team:
			continue
		var d2 = u.position.distance_to(dc["pos"])
		if d2 > minf(f["range"], 700.0) or d2 * 0.7 >= td:
			continue
		if not line_clear(u.position, dc["pos"]):
			continue
		td = d2
		target = dc
	if not _same_target(target, u.target):
		u.target = target
		u.react_t = (randf_range(0.3, 0.6) + (0.3 if u.suppress_t > 0.0 else 0.0)) * skill["react"]

	u.goal_t -= dt
	if u.goal == null or u.goal_t <= 0.0 or (u.goal.has("revive") and u.goal["revive"].state != "down"):
		u.goal = _choose_goal(u)
		u.goal_t = randf_range(3.0, 5.0)
		u.path = []
	if u.goal.has("revive"):
		u.goal["pos"] = u.goal["revive"].position
	u.path_t -= dt
	if u.path_t <= 0.0 or u.path.is_empty():
		u.path = find_path(u.position, u.goal["pos"])
		u.path_t = randf_range(1.2, 1.8)

	var mv = Vector2.ZERO
	while not u.path.is_empty() and u.path[0].distance_to(u.position) < 12.0:
		u.path.remove_at(0)
	var at_goal = u.goal["pos"].distance_to(u.position) < 30.0
	if not u.path.is_empty() and not at_goal:
		mv = u.path[0] - u.position

	if target != null:
		var tp = _tpos(target)
		var lead = td / f["bb_speed"]
		var aimp = tp + _tvel(target) * lead * 0.6
		var want = (aimp - u.position).angle()
		var err = (0.2 if u.suppress_t > 0.0 else 0.07) * skill["aim"] * (0.6 if u.lead_t > 0.0 else 1.0)
		u.angle += adiff(u.angle, want + sin(clock * 3.3 + u.bias) * err) * minf(1.0, dt * 8.0)
		u.strafe_t -= dt
		if u.strafe_t <= 0.0:
			u.strafe = -u.strafe
			u.strafe_t = randf_range(0.6, 1.4)
		if f["range"] > 750.0 or u.camo_t > 0.0:
			mv = Vector2.ZERO
		elif not u.goal.has("revive"):
			var perp = Vector2(-sin(want), cos(want)) * u.strafe
			var keep = -0.6 if td < f["range"] * 0.45 else 0.2
			var md = mv.normalized() if mv.length() > 0.0 else Vector2.ZERO
			mv = md * 0.3 + perp + Vector2.from_angle(want) * keep
		u.react_t -= dt
		if u.react_t <= 0.0 and absf(adiff(u.angle, want)) < 0.25:
			try_fire(u)
	else:
		var look := 0.0
		var has_look := false
		if u.alert_t > 0.0:
			look = u.alert_ang
			has_look = true
		else:
			var best = 900.0
			for e in seen[u.team]:
				var d3 = u.position.distance_to(e.position)
				if d3 < best:
					best = d3
					look = (e.position - u.position).angle()
					has_look = true
		if not has_look:
			look = mv.angle() if mv.length() > 1.0 else u.angle + sin(clock * 1.1 + u.bias) * 0.03
		u.angle += adiff(u.angle, look) * minf(1.0, dt * 6.0)
		if u.ammo < f["mag"] * 0.5:
			start_reload(u)
	_ai_ability(u, target, td)
	return mv


func _same_target(a, b) -> bool:
	return is_same(a, b)


# =================================================================== цикл
func _unhandled_input(event: InputEvent) -> void:
	if demo or over:
		return
	if event.is_action_pressed("pause"):
		paused = not paused
	if paused:
		var ke = event as InputEventKey
		if ke and ke.pressed and ke.physical_keycode == KEY_M:
			quit_to_menu.emit()
		return
	if event.is_action_pressed("reload"):
		start_reload(player)
	if event.is_action_pressed("ability"):
		use_ability(player, get_global_mouse_position())
	if event.is_action_pressed("give_up") and player.state == "down":
		go_out(player)


func _move(u, dir: Vector2, dt: float) -> void:
	var speed = u.f["speed"]
	if u.suppress_t > 0.0:
		speed *= 0.6
	if u.reload_t > 0.0:
		speed *= 0.85
	if u.dash_t > 0.0:
		dir = Vector2.from_angle(u.dash_dir)
		speed = 1100.0
	if dir.length() > 0.0:
		dir = dir.normalized()
	var k = 1.0 if u.dash_t > 0.0 else minf(1.0, dt * 14.0)
	var v = u.velocity.lerp(dir * speed, k)
	# расталкивание с соседями
	for o in units:
		if o != u and o.state == "alive":
			var dv = u.position - o.position
			var d = dv.length()
			if d > 0.0 and d < UNIT_R * 2.0:
				v += dv / d * (UNIT_R * 2.0 - d) * 12.0
	u.velocity = v
	u.move_and_slide()
	var sp = u.velocity.length()
	u.walk += sp * dt * 0.08
	if sp < 15.0:
		u.still_t += dt
	else:
		u.still_t = 0.0


func _physics_process(dt: float) -> void:
	if paused or over:
		return
	clock += dt
	time_left -= dt
	reveal[0] = maxf(0.0, reveal[0] - dt)
	reveal[1] = maxf(0.0, reveal[1] - dt)
	_update_visibility()

	for u in units:
		u.fire_cd -= dt
		u.ability_cd = maxf(0.0, u.ability_cd - dt)
		u.buff_t = maxf(0.0, u.buff_t - dt)
		u.dash_t = maxf(0.0, u.dash_t - dt)
		u.reveal_t = maxf(0.0, u.reveal_t - dt)
		u.suppress_t = maxf(0.0, u.suppress_t - dt)
		u.camo_t = maxf(0.0, u.camo_t - dt * (3.0 if u.velocity.length() > 120.0 else 1.0))
		u.lead_t = maxf(0.0, u.lead_t - dt)
		u.alert_t = maxf(0.0, u.alert_t - dt)
		u.flash_t = maxf(0.0, u.flash_t - dt)
		if u.reload_t > 0.0:
			u.reload_t -= dt
			if u.reload_t <= 0.0:
				u.reload_t = 0.0
				u.ammo = u.f["mag"]
		if u.state == "down":
			u.down_t -= dt
			var medic = null
			for m in units:
				if m.team == u.team and m.f.get("medic", false) and m.state == "alive" and m != u and m.position.distance_to(u.position) < 36.0:
					medic = m
			if medic:
				u.revive_p += dt
				if u.revive_p >= REVIVE_TIME:
					u.state = "alive"
					medic.revives += 1
					texts.append({"pos": u.position + Vector2(0, -26), "text": "В ИГРЕ!", "t": 0.0, "life": 1.2, "color": Color("#7dff8a")})
					if u.team == 0:
						add_feed("%s вернул %s" % [medic.callsign, u.callsign], Color("#7dff8a"))
			else:
				u.revive_p = maxf(0.0, u.revive_p - dt * 0.5)
			if u.state == "down" and u.down_t <= 0.0:
				go_out(u)
			continue
		if u.state == "out":
			u.out_t -= dt
			if u.out_t <= 0.0:
				respawn(u)
			continue
		if u.is_player:
			var dir = Input.get_vector("move_left", "move_right", "move_up", "move_down")
			u.angle = (get_global_mouse_position() - u.position).angle()
			_move(u, dir, dt)
			if Input.is_action_pressed("fire"):
				try_fire(u)
		else:
			_move(u, _update_ai(u, dt), dt)

	_update_bullets(dt)
	_update_grenades(dt)
	_update_flags(dt)
	_update_effects(dt)
	_check_end()


func _update_bullets(dt: float) -> void:
	var space = get_world_2d().direct_space_state
	for b in bullets:
		b["prev"] = b["pos"]
		var step = b["vel"] * dt
		b["pos"] += step
		b["travel"] += step.length()
		if b["travel"] > b["range"] * 0.7:
			b["vel"] *= 1.0 - dt * 2.5   # хоп-ап «выдыхается»
		if b["travel"] > b["range"] or b["vel"].length() < 120.0:
			b["dead"] = true
			if randf() < 0.6:
				_add_decal(b["pos"])
			continue
		var p: Vector2 = b["pos"]
		if p.x < 0 or p.y < 0 or p.x > map["w"] or p.y > map["h"]:
			b["dead"] = true
			continue
		var q = PhysicsRayQueryParameters2D.create(b["prev"], b["pos"], 1)
		var hit = space.intersect_ray(q)
		if not hit.is_empty():
			b["dead"] = true
			_burst(hit["position"], Color(1, 0.95, 0.85), 4, 80.0, 0.2)
			if randf() < 0.5:
				_add_decal(hit["position"] - b["vel"].normalized() * 4.0)
			continue
		for dc in decoys:
			if dc["team"] == b["team"] or dc["t"] <= 0.0:
				continue
			if Geometry2D.segment_intersects_circle(b["prev"], b["pos"], dc["pos"], 13.0) != -1.0:
				b["dead"] = true
				dc["hp"] -= 1
				if dc["hp"] <= 0:
					dc["t"] = 0.0
					texts.append({"pos": dc["pos"] + Vector2(0, -20), "text": "Клоун лопнул", "t": 0.0, "life": 1.0, "color": Color("#ffb3d1")})
				break
		if b.get("dead", false):
			continue
		for u in units:
			if u.state != "alive" or u == b["owner"] or (u.team == b["team"] and int(cfg["friendly_fire"]) == 0):
				continue
			if Geometry2D.segment_intersects_circle(b["prev"], b["pos"], u.position, UNIT_R + 1.0) != -1.0:
				b["dead"] = true
				hit_unit(u, b["owner"])
				break
			if u.team != b["team"] and Geometry2D.segment_intersects_circle(b["prev"], b["pos"], u.position, 70.0 if b["suppress"] else 35.0) != -1.0:
				if not u.f.get("unshakable", false) and u.lead_t <= 0.0:
					u.suppress_t = maxf(u.suppress_t, 1.6 if b["suppress"] else 0.5)
				u.alert_t = 1.5
				u.alert_ang = (-b["vel"]).angle()
	bullets = bullets.filter(func(b): return not b.get("dead", false))


func _add_decal(p: Vector2) -> void:
	decals.append(p + Vector2(randf_range(-3, 3), randf_range(-3, 3)))
	if decals.size() > 4000:
		decals.remove_at(0)
	decals_dirty = true


func _update_grenades(dt: float) -> void:
	for g in grenades:
		g["t"] += dt
		var k = minf(1.0, g["t"] / g["life"])
		g["pos"] = g["from"].lerp(g["to"], k)
		if k < 1.0:
			continue
		g["dead"] = true
		if g["kind"] == "smoke":
			smokes.append(_smoke_cloud(g["to"]))
		else:
			for i in 30:
				_spawn_bb(g["owner"], g["to"], TAU * i / 30.0 + randf_range(-0.05, 0.05), randf_range(330, 420), randf_range(140, 190))
			fx.append({"kind": "ring", "pos": g["to"], "t": 0.0, "life": 0.35, "r": 60.0})
			_burst(g["to"], Color(0.7, 0.65, 0.5, 0.7), 20, 160.0, 0.7)
			_flash(g["to"], true)
			if not demo and g["to"].distance_to(player.position) < 400.0:
				shake = maxf(shake, 5.0)
	grenades = grenades.filter(func(g): return not g.get("dead", false))
	for s in smokes:
		s["t"] += dt
		s["r"] = minf(115.0, s["t"] * 160.0) * (maxf(0.0, s["life"] - s["t"]) if s["t"] > s["life"] - 1.0 else 1.0)
		if s["t"] > s["life"] - 2.5:
			s["node"].emitting = false
		if s["t"] >= s["life"]:
			s["node"].queue_free()
	smokes = smokes.filter(func(s): return s["t"] < s["life"])
	for d in decoys:
		d["t"] -= dt
	decoys = decoys.filter(func(d): return d["t"] > 0.0)


func _update_flags(dt: float) -> void:
	for fl in flags:
		var n = [0, 0]
		for u in units:
			if u.state == "alive" and u.position.distance_to(fl["pos"]) < FLAG_R:
				n[u.team] += 1
		if n[0] > 0 and n[1] == 0:
			fl["prog"] = minf(100.0, fl["prog"] + 22.0 * mini(n[0], 3) * dt)
		elif n[1] > 0 and n[0] == 0:
			fl["prog"] = maxf(-100.0, fl["prog"] - 22.0 * mini(n[1], 3) * dt)
		var prev = fl["owner"]
		if fl["prog"] >= 100.0:
			fl["owner"] = 0
		elif fl["prog"] <= -100.0:
			fl["owner"] = 1
		elif (fl["owner"] == 0 and fl["prog"] <= 0.0) or (fl["owner"] == 1 and fl["prog"] >= 0.0):
			fl["owner"] = -1
		if prev != fl["owner"] and fl["owner"] != -1:
			add_feed("Точка %s: %s" % [fl["name"], Config.TEAM_NAMES[fl["owner"]]], Config.TEAM_COLORS[fl["owner"]])
	score_acc += dt
	while score_acc >= 1.0:
		score_acc -= 1.0
		for fl in flags:
			if fl["owner"] >= 0:
				score[fl["owner"]] += 1


func _update_effects(dt: float) -> void:
	hit_mark = maxf(0.0, hit_mark - dt)
	shake = maxf(0.0, shake - dt * 30.0)
	for e in fx:
		e["t"] += dt
		if e.has("vel"):
			e["pos"] += e["vel"] * dt
			e["vel"] *= 1.0 - dt * 3.0
	fx = fx.filter(func(e): return e["t"] < e["life"])
	for t in texts:
		t["t"] += dt
	texts = texts.filter(func(t): return t["t"] < t["life"])
	for fd in feed:
		fd["t"] -= dt
	feed = feed.filter(func(fd): return fd["t"] > 0.0)
	# кусты шуршат, когда через них идут
	for bn in bush_nodes:
		bn["rustle"] = maxf(0.0, bn["rustle"] - dt * 2.0)
		for u in units:
			if u.state == "alive" and u.velocity.length() > 30.0 and u.position.distance_to(bn["data"]["pos"]) < bn["data"]["r"]:
				bn["rustle"] = 1.0
		bn["node"].rotation = sin(clock * 1.3 + bn["data"]["pos"].x * 0.01) * 0.03 + sin(clock * 25.0) * 0.06 * bn["rustle"]
	# крона над своим бойцом становится прозрачной
	for tn in tree_nodes:
		var near = false
		for u in units:
			if u.team == 0 and u.state != "out" and (u.is_player or demo) and u.position.distance_to(tn["data"]["pos"]) < tn["data"]["r"] + 20.0:
				near = true
		tn["node"].modulate.a = lerpf(tn["node"].modulate.a, 0.3 if near else 1.0, minf(1.0, dt * 6.0))
		tn["node"].rotation = sin(clock * 0.8 + tn["data"]["pos"].x) * 0.025


func _check_end() -> void:
	if demo:
		return
	if cfg["mode"] == "milsim":
		score = [0, 0]
		for u in units:
			if u.state != "out":
				score[u.team] += 1
		if score[0] == 0 or score[1] == 0 or time_left <= 0.0:
			_end()
	elif score[0] >= target_score or score[1] >= target_score or time_left <= 0.0:
		_end()


func _end() -> void:
	over = true
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	var title = "Ничья"
	if score[0] > score[1]:
		title = "Победа TGT!"
	elif score[1] > score[0]:
		title = "Поражение"
	var lines = []
	lines.append("%s · %s" % [mode["name"], map["name"]])
	if cfg["mode"] == "milsim":
		lines.append("В строю: TGT %d, противник %d" % [score[0], score[1]])
	else:
		lines.append("Счёт %d : %d" % [score[0], score[1]])
	lines.append("")
	for u in units:
		if u.team == 0:
			var extra = ", поднял %d" % u.revives if u.f.get("medic", false) else ""
			lines.append("%s (%s): хитов %d, выбит %d%s" % [u.callsign, u.f["role"], u.hits, u.outs, extra])
	finished.emit(title, "\n".join(lines))


# =================================================================== камера, свет и видимость на экране
func _process(dt: float) -> void:
	if units.is_empty():
		return
	var P = player
	if demo:
		demo_t -= dt
		if demo_focus == null or demo_t <= 0.0 or demo_focus.state != "alive":
			var al = units.filter(func(u): return u.state == "alive")
			demo_focus = al.pick_random() if not al.is_empty() else P
			demo_t = 8.0
		camera.position = demo_focus.position
	else:
		var look = 0.45 if P.f["range"] > 750.0 else 0.28
		camera.position = P.position + (get_global_mouse_position() - P.position) * look
		camera.offset = Vector2(randf_range(-shake, shake), randf_range(-shake, shake))
	if cone_light:
		cone_light.position = P.position
		cone_light.rotation = P.angle
		cone_light.visible = P.state != "out"
		near_light.position = P.position
	for u in units:
		u.shown = u.team == 0 or player_sees(u)
	if decals_dirty:
		decals_dirty = false
		layer_decals.queue_redraw()
	layer_flags.queue_redraw()
	layer_fx.queue_redraw()
	layer_texts.queue_redraw()


# =================================================================== отрисовка слоёв
func _bezier(p0: Vector2, p1: Vector2, p2: Vector2, p3: Vector2, n: int = 24) -> PackedVector2Array:
	var pts = PackedVector2Array()
	for i in n + 1:
		var t = float(i) / n
		pts.append(p0.bezier_interpolate(p1, p2, p3, t))
	return pts


func _draw_ground(c: CanvasItem) -> void:
	var W = map["w"]
	var H = map["h"]
	var cy = H / 2.0
	var rng = RandomNumberGenerator.new()
	rng.seed = 12345
	if map["theme"] == "forest":
		c.draw_rect(Rect2(0, 0, W, H), Color("#3b4829"))
		var tones = [Color(0.27, 0.35, 0.17), Color(0.2, 0.26, 0.13), Color(0.33, 0.34, 0.2), Color(0.17, 0.23, 0.12), Color(0.35, 0.31, 0.2)]
		for i in 380:
			var p = Vector2(rng.randf() * W, rng.randf() * H)
			var r = rng.randf_range(40, 160)
			var col = tones[rng.randi() % 5]
			for k in 3:
				c.draw_circle(p, r * (1.0 - k * 0.3), Color(col.r, col.g, col.b, 0.12))
		# тропы
		var sx = map["spawns"][0].x
		var ex = map["spawns"][1].x
		var mx = W / 2.0
		var paths = [
			_bezier(Vector2(sx, cy), Vector2(600, cy), Vector2(800, 250), Vector2(mx, 230)),
			_bezier(Vector2(mx, 230), Vector2(W - 800, 250), Vector2(W - 600, cy), Vector2(ex, cy)),
			_bezier(Vector2(sx, cy), Vector2(600, cy), Vector2(800, H - 250), Vector2(mx, H - 230)),
			_bezier(Vector2(mx, H - 230), Vector2(W - 800, H - 250), Vector2(W - 600, cy), Vector2(ex, cy)),
			PackedVector2Array([Vector2(sx, cy), Vector2(ex, cy)]),
		]
		for layer in [[58.0, Color(0.38, 0.32, 0.22, 0.25)], [40.0, Color(0.44, 0.37, 0.25, 0.35)], [22.0, Color(0.49, 0.42, 0.28, 0.35)]]:
			for pth in paths:
				c.draw_polyline(pth, layer[1], layer[0], true)
		# трава пучками
		var lines = PackedVector2Array()
		var lcols = PackedColorArray()
		for i in 12000:
			var p = Vector2(rng.randf() * W, rng.randf() * H)
			var l = rng.randf_range(3, 8)
			var col = Color(rng.randf_range(0.31, 0.47), rng.randf_range(0.41, 0.55), rng.randf_range(0.2, 0.27), 0.55) if rng.randf() < 0.5 else Color(rng.randf_range(0.16, 0.24), rng.randf_range(0.24, 0.31), rng.randf_range(0.11, 0.16), 0.6)
			for k in 3:
				var a = -PI / 2.0 + rng.randf_range(-0.6, 0.6)
				lines.append(p)
				lines.append(p + Vector2.from_angle(a) * l)
				lcols.append(col)
		c.draw_multiline_colors(lines, lcols, 1.0)
		# листья, камни, цветы
		var leaf_cols = [Color(0.59, 0.43, 0.2, 0.55), Color(0.47, 0.31, 0.16, 0.5), Color(0.67, 0.55, 0.24, 0.45), Color(0.35, 0.27, 0.16, 0.5)]
		for i in 3000:
			c.draw_circle(Vector2(rng.randf() * W, rng.randf() * H), rng.randf_range(1.2, 2.8), leaf_cols[rng.randi() % 4])
		for i in 160:
			var p = Vector2(rng.randf() * W, rng.randf() * H)
			var r = rng.randf_range(3, 9)
			c.draw_circle(p + Vector2(2, 2), r, Color(0, 0, 0, 0.25))
			c.draw_circle(p, r, Color(rng.randf_range(0.43, 0.55), rng.randf_range(0.43, 0.53), rng.randf_range(0.39, 0.47)))
			c.draw_circle(p - Vector2(r, r) * 0.3, r * 0.35, Color(1, 1, 1, 0.18))
		for i in 400:
			c.draw_circle(Vector2(rng.randf() * W, rng.randf() * H), 1.3, Color(0.94, 0.94, 0.86, 0.8) if rng.randf() < 0.5 else Color(0.94, 0.82, 0.31, 0.8))
	else:
		c.draw_rect(Rect2(0, 0, W, H), Color("#2a2c2e"))
		for i in 4000:
			c.draw_rect(Rect2(rng.randf() * W, rng.randf() * H, rng.randf_range(1, 3), rng.randf_range(1, 3)), Color(1, 1, 1, rng.randf_range(0.02, 0.06)) if rng.randf() < 0.5 else Color(0, 0, 0, rng.randf_range(0.03, 0.08)))
		for x in [40.0, W - 40.0]:
			c.draw_dashed_line(Vector2(x, 0), Vector2(x, H), Color(0.9, 0.78, 0.27, 0.35), 4.0, 26.0)
		var b = Rect2(200, 80, W - 400, H - 160)
		c.draw_rect(b, Color("#67655d"))
		for i in 220:
			var p = Vector2(b.position.x + rng.randf() * b.size.x, b.position.y + rng.randf() * b.size.y)
			var r = rng.randf_range(30, 120)
			var col = Color(0.12, 0.11, 0.09, 0.06) if rng.randf() < 0.6 else Color(1, 0.98, 0.92, 0.03)
			for k in 3:
				c.draw_circle(p, r * (1.0 - k * 0.3), col)
		for i in 6000:
			c.draw_rect(Rect2(b.position.x + rng.randf() * b.size.x, b.position.y + rng.randf() * b.size.y, 1.5, 1.5), Color(1, 1, 1, rng.randf_range(0.03, 0.08)) if rng.randf() < 0.5 else Color(0, 0, 0, rng.randf_range(0.03, 0.09)))
		var x = b.position.x
		while x <= b.end.x:
			c.draw_line(Vector2(x, b.position.y), Vector2(x, b.end.y), Color(0, 0, 0, 0.22), 1.5)
			x += 80.0
		var y = b.position.y
		while y <= b.end.y:
			c.draw_line(Vector2(b.position.x, y), Vector2(b.end.x, y), Color(0, 0, 0, 0.22), 1.5)
			y += 80.0
		for i in 70:
			var p = Vector2(b.position.x + rng.randf() * b.size.x, b.position.y + rng.randf() * b.size.y)
			var crack = PackedVector2Array([p])
			var a = rng.randf() * TAU
			for k in 6:
				a += rng.randf_range(-0.7, 0.7)
				p += Vector2.from_angle(a) * rng.randf_range(6, 16)
				crack.append(p)
			c.draw_polyline(crack, Color(0.08, 0.07, 0.06, 0.45), 1.0)
		var font = ThemeDB.fallback_font
		for lab in [["1", 320, 240], ["2", 560, 240], ["3", 320, 900], ["4", 560, 900]]:
			c.draw_string(font, Vector2(lab[1] - 20, lab[2]), lab[0], HORIZONTAL_ALIGNMENT_CENTER, 40, 54, Color(1, 1, 1, 0.07))
			c.draw_string(font, Vector2(W - lab[1] - 20, lab[2]), lab[0], HORIZONTAL_ALIGNMENT_CENTER, 40, 54, Color(1, 1, 1, 0.07))
	# базы
	var bw = map["base_w"]
	var font2 = ThemeDB.fallback_font
	for t in 2:
		var x0 = 0.0 if t == 0 else W - bw
		var col = Config.TEAM_COLORS[t]
		c.draw_rect(Rect2(x0, cy - 220, bw, 440), Color(col.r, col.g, col.b, 0.12))
		c.draw_rect(Rect2(x0 + 2, cy - 220, bw - 4, 440), Color(col.r, col.g, col.b, 0.5), false, 3.0)
		c.draw_string(font2, Vector2(x0, cy + 245), "БАЗА TGT" if t == 0 else "БАЗА ПРОТ.", HORIZONTAL_ALIGNMENT_CENTER, bw, 18, Color(1, 1, 1, 0.3))
	# мягкие тени от солнца (несколько слоёв вместо размытия)
	for o in map["obst"]:
		var hgt = _height(o)
		if hgt <= 0.0:
			continue
		var r: Rect2 = o["rect"]
		for k in 3:
			var off = SUN * hgt * (0.8 + k * 0.15)
			var pts = PackedVector2Array([r.position, Vector2(r.end.x, r.position.y), r.end, Vector2(r.position.x, r.end.y),
				r.position + off, Vector2(r.end.x, r.position.y) + off, r.end + off, Vector2(r.position.x, r.end.y) + off])
			var hull = Geometry2D.convex_hull(pts)
			if hull.size() > 1:
				hull.remove_at(hull.size() - 1)
			c.draw_colored_polygon(hull, Color(0, 0, 0, 0.13))
	for t in map["trees"]:
		for k in 3:
			c.draw_circle(t["pos"] + SUN * 100.0, t["r"] * (1.05 - k * 0.12), Color(0, 0, 0, 0.11))
	for bsh in map["bushes"]:
		c.draw_circle(bsh["pos"] + Vector2(12, 16), bsh["r"], Color(0, 0, 0, 0.2))
	for t in map["trees"]:
		c.draw_circle(t["pos"], 11, Color("#3b2a1a"))
		c.draw_circle(t["pos"] - Vector2(2, 2), 7, Color("#4e3824"))


func _height(o) -> float:
	if o["type"] == "crate":
		return 34.0
	if o["type"] == "tree":
		return 0.0
	return 90.0 if map["theme"] == "cqb" else 60.0


func _draw_walls(c: CanvasItem) -> void:
	var cqb = map["theme"] == "cqb"
	for o in map["obst"]:
		if o["type"] == "tree":
			continue
		var r: Rect2 = o["rect"]
		if o["type"] == "crate":
			c.draw_rect(r, Color("#a8814a"))
			c.draw_rect(r.grow(-2), Color("#5e4524"), false, 2.5)
			c.draw_line(r.position + Vector2(3, 3), r.end - Vector2(3, 3), Color("#5e4524"), 2.5)
			for k in range(1, 4):
				var yy = r.position.y + r.size.y * k / 4.0
				c.draw_line(Vector2(r.position.x, yy), Vector2(r.end.x, yy), Color(0, 0, 0, 0.15), 1.0)
		else:
			c.draw_rect(r, Color("#cfcbc1") if cqb else Color("#bdb6a2"))
			# кромки: светлая сверху-слева, тёмная снизу-справа — ощущение высоты
			c.draw_line(r.position, Vector2(r.end.x, r.position.y), Color(1, 1, 1, 0.5), 2.0)
			c.draw_line(r.position, Vector2(r.position.x, r.end.y), Color(1, 1, 1, 0.35), 2.0)
			c.draw_line(Vector2(r.position.x, r.end.y), r.end, Color(0, 0, 0, 0.55), 3.0)
			c.draw_line(Vector2(r.end.x, r.position.y), r.end, Color(0, 0, 0, 0.45), 3.0)
		c.draw_rect(r, Color(0, 0, 0, 0.5), false, 1.0)


func _draw_foliage(c: CanvasItem, r: float, pal: Array, leaves: int, seed_v: int) -> void:
	var rng = RandomNumberGenerator.new()
	rng.seed = seed_v * 9301 + 49297
	var base = PackedVector2Array()
	for i in 18:
		var a = TAU * i / 18.0
		base.append(Vector2.from_angle(a) * r * (0.82 + 0.18 * rng.randf()))
	c.draw_colored_polygon(base, Color(pal[0]))
	for i in leaves:
		var a = rng.randf() * TAU
		var d = sqrt(rng.randf()) * r * 0.85
		var p = Vector2.from_angle(a) * d
		var lit = clampf(0.5 - (p.x * SUN.x + p.y * SUN.y) / (r * 1.6) + (rng.randf() - 0.5) * 0.4, 0.0, 0.999)
		var col = Color(pal[1 + int(lit * (pal.size() - 1))])
		c.draw_circle(p, r * (0.12 + rng.randf() * 0.14), col)
	for i in leaves / 3:
		var a = rng.randf() * TAU
		var d = rng.randf() * r * 0.42
		c.draw_circle(Vector2(-r * 0.2, -r * 0.25) + Vector2.from_angle(a) * d, 1.5 + rng.randf() * 2.5, Color(0.86, 0.94, 0.63, 0.18))


func _draw_decals(c: CanvasItem) -> void:
	for p in decals:
		c.draw_circle(p, 1.3, Color(0.96, 0.96, 0.92, 0.85))


func _draw_flags(c: CanvasItem) -> void:
	for fl in flags:
		var col = Color(1, 1, 1) if fl["owner"] == -1 else Config.TEAM_COLORS[fl["owner"]]
		c.draw_circle(fl["pos"], FLAG_R, Color(col.r, col.g, col.b, 0.1))
		c.draw_circle(fl["pos"], FLAG_R * 0.7, Color(col.r, col.g, col.b, 0.05))
		var segs = 24
		for i in segs:
			if i % 2 == 0:
				var a0 = TAU * i / segs + clock * 0.3
				c.draw_arc(fl["pos"], FLAG_R, a0, a0 + TAU / segs, 4, Color(col.r, col.g, col.b, 0.4), 2.0)
		var pc = Config.TEAM_COLORS[0] if fl["prog"] >= 0 else Config.TEAM_COLORS[1]
		var span = TAU * absf(fl["prog"]) / 100.0
		if span > 0.01:
			c.draw_arc(fl["pos"], FLAG_R, -PI / 2.0, -PI / 2.0 + (span if fl["prog"] >= 0 else -span), 48, pc, 5.0)


func _draw_fx(c: CanvasItem) -> void:
	for b in bullets:
		var col = Color(1, 0.8, 0.55, 0.45) if b["team"] == 0 else Color(0.6, 0.8, 1, 0.45)
		c.draw_line(b["pos"] - b["vel"] * 0.035, b["pos"], col, 2.5)
		c.draw_circle(b["pos"], 2.0, Color.WHITE)
	for d in decoys:
		var p: Vector2 = d["pos"]
		if not (demo or int(cfg["fog"]) == 0 or d["team"] == 0 or (in_view_cone(player, p) and line_clear(player.position, p))):
			continue
		var tex = Config.art("fx/clown.png")
		if tex:
			c.draw_set_transform(p, d["angle"], Vector2.ONE)
			c.draw_texture_rect(tex, Rect2(-24, -24, 48, 48), false)
			c.draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)
		else:
			c.draw_circle(p + Vector2(4, 5), 15, Color(0, 0, 0, 0.25))
			var rainbow = [Color("#ee3333"), Color("#ff8800"), Color("#ffdd00"), Color("#33cc33"), Color("#3399ff"), Color("#9933ff")]
			for i in 6:
				var a = d["angle"] + PI * 0.5 + i / 5.0 * PI
				c.draw_circle(p + Vector2.from_angle(a) * 6.5, 4.5, rainbow[i])
			c.draw_circle(p, 7.0, Color.WHITE)
			c.draw_circle(p + Vector2.from_angle(d["angle"]) * 6.0, 2.5, Color("#ee2222"))
	for g in grenades:
		var k = g["t"] / g["life"]
		var hgt = sin(k * PI) * 40.0
		c.draw_circle(g["pos"] + Vector2(3, 4), 4, Color(0, 0, 0, 0.3))
		c.draw_circle(g["pos"] - Vector2(0, hgt), 5, Color(0.8, 0.8, 0.8) if g["kind"] == "smoke" else Color("#556b2f"))
	for e in fx:
		var q = e["t"] / e["life"]
		match e["kind"]:
			"puff":
				c.draw_circle(e["pos"], e["r"] * (1.0 + q * 2.0), Color(0.72, 0.68, 0.58, 0.3 * (1.0 - q)))
			"flash":
				var rr = 22.0 if e["big"] else 14.0
				for k in 3:
					c.draw_circle(e["pos"], rr * (1.0 - k * 0.3), Color(1, 0.9, 0.7, 0.35 * (1.0 - q)))
			"ring":
				c.draw_arc(e["pos"], q * e["r"], 0, TAU, 40, Color(1, 0.95, 0.8, 1.0 - q), 3.0)
			"ping":
				c.draw_arc(e["pos"], q * 1400.0, 0, TAU, 96, Color(1, 0.54, 0.12, 1.0 - q), 4.0)


func _draw_texts(c: CanvasItem) -> void:
	var font = ThemeDB.fallback_font
	# имена бойцов и статусы
	for u in units:
		if u.state == "out" or not u.shown or u.is_player:
			continue
		var col = Color.WHITE if u.team == 0 else Config.TEAM_COLORS[1]
		if u.state == "down":
			c.draw_string_outline(font, u.position + Vector2(-60, -26), "ХИТ", HORIZONTAL_ALIGNMENT_CENTER, 120, 12, 3, Color(0, 0, 0, 0.7))
			c.draw_string(font, u.position + Vector2(-60, -26), "ХИТ", HORIZONTAL_ALIGNMENT_CENTER, 120, 12, Color.WHITE)
			continue
		c.draw_string_outline(font, u.position + Vector2(-60, -26), u.callsign, HORIZONTAL_ALIGNMENT_CENTER, 120, 11, 3, Color(0, 0, 0, 0.6))
		c.draw_string(font, u.position + Vector2(-60, -26), u.callsign, HORIZONTAL_ALIGNMENT_CENTER, 120, 11, col)
		if u.reload_t > 0.0:
			c.draw_string(font, u.position + Vector2(-60, 36), "перезарядка", HORIZONTAL_ALIGNMENT_CENTER, 120, 10, Color("#ffd25a"))
		elif u.suppress_t > 0.0 and u.team == 1:
			c.draw_string(font, u.position + Vector2(-60, 36), "подавлен", HORIZONTAL_ALIGNMENT_CENTER, 120, 10, Color(1, 1, 1, 0.75))
	# буквы точек
	for fl in flags:
		var col2 = Color(1, 1, 1, 0.9) if fl["owner"] == -1 else Config.TEAM_COLORS[fl["owner"]]
		c.draw_string_outline(font, fl["pos"] + Vector2(-30, 10), fl["name"], HORIZONTAL_ALIGNMENT_CENTER, 60, 30, 5, Color(0, 0, 0, 0.6))
		c.draw_string(font, fl["pos"] + Vector2(-30, 10), fl["name"], HORIZONTAL_ALIGNMENT_CENTER, 60, 30, col2)
	# всплывающие «ХИТ!»
	for t in texts:
		var q = t["t"] / t["life"]
		var sz = int(20 * (0.7 + 0.5 * minf(1.0, q / 0.15)))
		var p = t["pos"] - Vector2(80, q * 28.0)
		var col3: Color = t["color"]
		col3.a = 1.0 - q * q
		c.draw_string_outline(font, p, t["text"], HORIZONTAL_ALIGNMENT_CENTER, 160, sz, 5, Color(0, 0, 0, 0.7 * col3.a))
		c.draw_string(font, p, t["text"], HORIZONTAL_ALIGNMENT_CENTER, 160, sz, col3)
	# метки разведки
	if reveal[0] > 0.0 and not demo:
		for u in units:
			if u.team == 1 and u.state == "alive":
				var bob = sin(clock * 6.0) * 3.0
				c.draw_colored_polygon(PackedVector2Array([u.position + Vector2(-8, -42 + bob), u.position + Vector2(8, -42 + bob), u.position + Vector2(0, -32 + bob)]), Color(1, 0.24, 0.24, 0.9))
