extends CharacterBody2D
## Боец. Логику (ИИ, оружие) ведёт game.gd, здесь — данные и отрисовка.
## Если есть спрайт art/fighters/<id>.png (или art/enemies/<id>.png у противника) — рисуется он,
## иначе человечек рисуется кодом.

const UNIT_R = 14.0

var game = null
var team := 0
var fid := ""
var f: Dictionary = {}
var kit := ""
var callsign := ""
var is_player := false
var idx := 0

var angle := 0.0
var state := "alive"   # alive | down | out
var down_t := 0.0
var out_t := 0.0
var revive_p := 0.0
var ammo := 0
var reload_t := 0.0
var fire_cd := 0.0
var ability_cd := 0.0
var buff_t := 0.0
var dash_t := 0.0
var dash_dir := 0.0
var reveal_t := 0.0
var still_t := 0.0
var suppress_t := 0.0
var camo_t := 0.0
var lead_t := 0.0
var alert_t := 0.0
var alert_ang := 0.0
var flash_t := 0.0
var walk := 0.0
var shown := true

# ИИ
var path: Array = []
var path_t := 0.0
var goal = null
var goal_t := 0.0
var target = null
var react_t := 0.0
var strafe := 1.0
var strafe_t := 0.0
var bias := 0.0

var hits := 0
var outs := 0
var revives := 0

var sprite_tex: Texture2D = null
var camo_tex: Texture2D = null


func setup(p_game, p_team: int, p_fid: String, p_name: String, p_player: bool, p_idx: int) -> void:
	game = p_game
	team = p_team
	fid = p_fid
	f = Config.FIGHTERS[fid]
	kit = f["kit"]
	callsign = p_name
	is_player = p_player
	idx = p_idx
	ammo = f["mag"]
	ability_cd = randf_range(1.0, 4.0)
	angle = 0.0 if team == 0 else PI
	strafe = 1.0 if randf() < 0.5 else -1.0
	bias = randf_range(0.0, 400.0)
	walk = randf_range(0.0, 6.0)
	sprite_tex = Config.art(("fighters/" if team == 0 else "enemies/") + fid + ".png")
	camo_tex = game.camo_textures[team]
	texture_repeat = CanvasItem.TEXTURE_REPEAT_ENABLED
	collision_layer = 2
	collision_mask = 1
	motion_mode = CharacterBody2D.MOTION_MODE_FLOATING
	var shape = CollisionShape2D.new()
	var circle = CircleShape2D.new()
	circle.radius = UNIT_R
	shape.shape = circle
	add_child(shape)


func concealed() -> bool:
	return camo_t > 0.0 or game.in_bush(global_position)


func _process(_delta: float) -> void:
	modulate.a = 0.6 if state == "down" or (team == game.player_team() and concealed()) else 1.0
	queue_redraw()


# ---------------------------------------------------------------- отрисовка
func _ellipse(c: Vector2, rx: float, ry: float, n: int = 20) -> PackedVector2Array:
	var pts = PackedVector2Array()
	for i in n:
		var a = TAU * i / n
		pts.append(c + Vector2(cos(a) * rx, sin(a) * ry))
	return pts


func _camo_poly(pts: PackedVector2Array) -> void:
	var uvs = PackedVector2Array()
	for p in pts:
		uvs.append(p / 28.0)
	draw_colored_polygon(pts, Color.WHITE, uvs, camo_tex)


func _leafy(n: int, rx: float, ry: float, size: float, seed_v: float) -> void:
	var cols = [Color("#4a5a2e"), Color("#5f6e3a"), Color("#3c4a26"), Color("#6d6a44")]
	for i in n:
		var a = float(i) / n * TAU + seed_v
		draw_circle(Vector2(cos(a) * rx, sin(a) * ry), size * (0.7 + 0.3 * sin(i * 3.1)), cols[i % 4])


func _draw() -> void:
	if state == "out" or not shown:
		return
	# мягкая тень
	for i in 4:
		draw_circle(Vector2(4, 6), 18.0 - i * 3.0, Color(0, 0, 0, 0.09))
	draw_set_transform(Vector2.ZERO, angle, Vector2(1.25, 1.25))
	if sprite_tex:
		draw_texture_rect(sprite_tex, Rect2(-24, -24, 48, 48), false)
	else:
		_draw_soldier()
	draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)
	# повязка команды поверх спрайта, чтобы своих было легко отличить
	if sprite_tex:
		draw_arc(Vector2.ZERO, 17.0, angle + PI * 1.25, angle + PI * 1.55, 6, Config.TEAM_COLORS[team], 3.0)
	if flash_t > 0.0:
		draw_circle(Vector2.ZERO, 18.0, Color(1, 1, 1, flash_t * 2.4))
	if buff_t > 0.0 or lead_t > 0.0:
		var col = Color(0.49, 1, 0.54, 0.6) if lead_t > 0.0 else Color(1, 0.82, 0.35, 0.7)
		draw_arc(Vector2.ZERO, UNIT_R + 6, 0, TAU, 32, col, 2.0)
	if state == "down":
		var dt = float(game.cfg["down_time"])
		if dt > 0:
			draw_arc(Vector2.ZERO, UNIT_R + 7, -PI / 2, -PI / 2 + TAU * clampf(down_t / dt, 0, 1), 32, Color(1, 1, 1, 0.6), 2.0)
		if revive_p > 0:
			draw_arc(Vector2.ZERO, UNIT_R + 11, -PI / 2, -PI / 2 + TAU * (revive_p / 1.5), 32, Color("#7dff8a"), 4.0)
	if is_player and state == "alive":
		draw_arc(Vector2.ZERO, UNIT_R + 4, 0, TAU, 32, Color(1, 1, 1, 0.75), 2.0)
		var tip = Vector2.from_angle(angle) * (UNIT_R + 13)
		draw_colored_polygon(PackedVector2Array([tip, tip + Vector2.from_angle(angle + 2.6) * 7, tip + Vector2.from_angle(angle - 2.6) * 7]), Color(1, 1, 1, 0.85))


func _draw_soldier() -> void:
	var look = f["look"] if team == 0 else {"head": "helmet"}
	var moving = velocity.length() > 15.0
	var step = sin(walk) * (5.0 if moving else 0.0)
	# ботинки
	draw_colored_polygon(_ellipse(Vector2(-2 + step, 6), 4.5, 3.0, 10), Color("#2a2418"))
	draw_colored_polygon(_ellipse(Vector2(-2 - step, -6), 4.5, 3.0, 10), Color("#2a2418"))
	# гилли
	if (team == 0 and f.get("ghillie", false)) or camo_t > 0.0:
		_leafy(12, 9, 14, 5, idx)
	# привод
	var gun_len = 30.0 if f["range"] > 750 else (26.0 if f["mag"] >= 100 else 22.0)
	draw_rect(Rect2(2, 1, gun_len, 4), Color("#1b1b1b"))
	if f["mag"] >= 100:
		draw_rect(Rect2(9, 5, 8, 6), Color("#2b2b2b"))
	if f["range"] > 750:
		draw_rect(Rect2(8, 0, 8, 6), Color("#111111"))
	if f.get("silent", false):
		draw_rect(Rect2(gun_len - 2, 0.5, 8, 5), Color("#333333"))
	# торс в камуфляже
	var torso = _ellipse(Vector2(-1, 0), 8, 13)
	_camo_poly(torso)
	torso.append(torso[0])
	draw_polyline(torso, Color(0, 0, 0, 0.45), 1.0)
	# плитник с подсумками
	draw_rect(Rect2(-6, -8, 11, 16), Color("#55573c") if team == 0 else Color("#a8946a"))
	for i in 3:
		draw_rect(Rect2(1, -6 + i * 4.5, 3.5, 3.5), Color(0, 0, 0, 0.25))
	if f.get("medic", false) and team == 0:
		draw_rect(Rect2(-6, -1, 5, 2), Color("#ee3333"))
		draw_rect(Rect2(-4.5, -2.5, 2, 5), Color("#ee3333"))
	if look.get("antenna", false):
		draw_line(Vector2(-5, -9), Vector2(-13, -14), Color("#111111"), 1.2)
	# руки к приводу
	var arm = Color("#5c6646") if team == 0 else Color("#b9a882")
	draw_line(Vector2(0, 10), Vector2(9, 5), arm, 5.0)
	draw_line(Vector2(0, -10), Vector2(16, 2), arm, 5.0)
	draw_circle(Vector2(9, 5), 2.5, Color("#3b3828"))
	draw_circle(Vector2(16, 2.5), 2.5, Color("#3b3828"))
	# повязки на плечах
	draw_arc(Vector2(-1, 0), 11.5, PI * 1.25, PI * 1.55, 6, Config.TEAM_COLORS[team], 3.0)
	draw_arc(Vector2(-1, 0), 11.5, PI * 0.45, PI * 0.75, 6, Config.TEAM_COLORS[team], 3.0)
	# голова
	if look.has("beard"):
		draw_circle(Vector2(3, 0), 5.0, look["beard"])
	match look.get("head", "hair"):
		"helmet":
			_camo_poly(_ellipse(Vector2.ZERO, 7.5, 7.5, 16))
			draw_arc(Vector2.ZERO, 7.5, 0, TAU, 20, Color(0, 0, 0, 0.5), 1.2)
			draw_rect(Rect2(4.5, -2, 3, 4), Color("#222222"))
		"boonie":
			_camo_poly(_ellipse(Vector2.ZERO, 10, 10, 18))
			draw_arc(Vector2.ZERO, 10, 0, TAU, 24, Color(0, 0, 0, 0.4), 1.0)
			draw_arc(Vector2.ZERO, 6, 0, TAU, 18, Color(0, 0, 0, 0.4), 1.0)
			_leafy(5, 7, 7, 2.5, 1.0)
		"cap":
			draw_circle(Vector2(-0.5, 0), 7, Color("#6f6b4e"))
			draw_colored_polygon(_ellipse(Vector2(6.5, 0), 4, 6, 12), Color("#5c5940"))
		"hood":
			_leafy(8, 6, 6, 4.5, 0.4)
			draw_circle(Vector2.ZERO, 6, Color("#4a5a2e"))
		_:
			draw_circle(Vector2(0.5, 0), 6.5, Color("#d9a882"))
			draw_circle(Vector2(-1.5, 0), 5.5, look.get("hair", Color("#4a3524")))
	if look.has("glasses"):
		draw_arc(Vector2(0.5, 0), 6.3, -0.8, 0.8, 8, look["glasses"], 2.0)
	if look.get("goggles", false):
		draw_arc(Vector2.ZERO, 7.3, -0.9, 0.9, 8, Color("#3a4a3a"), 2.5)
	if look.get("mask", false):
		var m = PackedVector2Array([Vector2.ZERO])
		for i in 7:
			var a = -0.7 + 1.4 * i / 6.0
			m.append(Vector2(cos(a), sin(a)) * 8.0)
		draw_colored_polygon(m, Color("#3c4634"))
	# объём: светлее сверху-слева
	draw_set_transform(Vector2.ZERO, 0.0, Vector2(1.25, 1.25))
	draw_circle(Vector2(-4, -4), 6, Color(1, 0.96, 0.86, 0.08))
