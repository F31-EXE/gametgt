extends Control
## Интерфейс поверх игры: счёт, время, точки, команда, патроны, способность,
## лента событий, мини-карта, прицел, виньетка.

var game = null
var font: Font
var vignette: GradientTexture2D


func _ready() -> void:
	set_anchors_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	font = ThemeDB.fallback_font
	var g = Gradient.new()
	g.set_color(0, Color(0, 0, 0, 0))
	g.add_point(0.55, Color(0, 0, 0, 0))
	g.set_color(g.get_point_count() - 1, Color(0, 0, 0, 0.6))
	vignette = GradientTexture2D.new()
	vignette.gradient = g
	vignette.fill = GradientTexture2D.FILL_RADIAL
	vignette.fill_from = Vector2(0.5, 0.5)
	vignette.fill_to = Vector2(1.05, 0.5)
	vignette.width = 256
	vignette.height = 256


func _process(_delta: float) -> void:
	queue_redraw()


func _text(pos: Vector2, text: String, fs: int, color: Color, align: HorizontalAlignment = HORIZONTAL_ALIGNMENT_LEFT, width: float = -1.0) -> void:
	draw_string_outline(font, pos, text, align, width, fs, 4, Color(0, 0, 0, 0.55))
	draw_string(font, pos, text, align, width, fs, color)


func _panel(r: Rect2) -> void:
	var sb = StyleBoxFlat.new()
	sb.bg_color = Color(0.04, 0.05, 0.03, 0.78)
	sb.border_color = Color(1, 1, 1, 0.08)
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(8)
	draw_style_box(sb, r)


func _draw() -> void:
	if game == null or game.units.is_empty():
		return
	var vs = size
	draw_texture_rect(vignette, Rect2(Vector2.ZERO, vs), false)
	var P = game.player
	var f = P.f
	var cx = vs.x / 2.0
	var tgt = Config.TEAM_COLORS[0]
	var enm = Config.TEAM_COLORS[1]

	# счёт
	_panel(Rect2(cx - 200, 10, 400, 62))
	_text(Vector2(cx - 260, 50), "TGT %d" % game.score[0], 28, tgt, HORIZONTAL_ALIGNMENT_RIGHT, 200)
	_text(Vector2(cx + 60, 50), "%d ПРОТ" % game.score[1], 28, enm, HORIZONTAL_ALIGNMENT_LEFT, 200)
	var t = maxf(0.0, game.time_left)
	var ts = "∞" if t == INF else "%d:%02d" % [int(t) / 60, int(t) % 60]
	_text(Vector2(cx - 50, 30), ts, 15, Color(0.87, 0.87, 0.87), HORIZONTAL_ALIGNMENT_CENTER, 100)
	var nf = game.flags.size()
	for i in nf:
		var fl = game.flags[i]
		var x = cx + (i - (nf - 1) / 2.0) * 24.0
		draw_rect(Rect2(x - 9, 40, 18, 18), Color(0.4, 0.4, 0.4) if fl["owner"] == -1 else Config.TEAM_COLORS[fl["owner"]])
		draw_string(font, Vector2(x - 9, 54), fl["name"], HORIZONTAL_ALIGNMENT_CENTER, 18, 12, Color(0.07, 0.07, 0.07))
	var goal_text = game.mode["name"] + ": бойцов в строю" if game.cfg["mode"] == "milsim" else "%s · до %d %s" % [game.mode["name"], game.target_score, game.mode["unit"]]
	_text(Vector2(cx - 200, 90), goal_text, 12, Color(0.6, 0.63, 0.55), HORIZONTAL_ALIGNMENT_CENTER, 400)
	if game.reveal[0] > 0.0:
		_text(Vector2(cx - 250, 112), "РАЗВЕДКА: противник отмечен (%d с)" % ceili(game.reveal[0]), 14, tgt, HORIZONTAL_ALIGNMENT_CENTER, 500)

	# команда
	var y = 120.0
	for u in game.units:
		if u.team != 0:
			continue
		_panel(Rect2(12, y - 16, 240, 22))
		var dot = Color("#7dff8a") if u.state == "alive" else (Color("#ffd25a") if u.state == "down" else Color("#ff5b5b"))
		draw_circle(Vector2(26, y - 5), 5, dot)
		var st = ""
		if u.state == "down":
			st = "  ХИТ %dс" % ceili(u.down_t)
		elif u.state == "out":
			st = "  выбыл" if u.out_t == INF else "  мертвятник"
		draw_string(font, Vector2(38, y), "%s (%s)%s" % [u.callsign, u.f["role"], st], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, Color(0.87, 0.87, 0.87))
		y += 24.0

	# лента событий
	var mm = _minimap(vs)
	var fy = mm.end.y + 26.0
	for fd in game.feed:
		var col: Color = fd["color"]
		col.a = minf(1.0, fd["t"])
		_text(Vector2(vs.x - 420, fy), fd["text"], 14, col, HORIZONTAL_ALIGNMENT_RIGHT, 404)
		fy += 19.0

	# боец, патроны, способность
	var y0 = vs.y - 96
	_panel(Rect2(12, y0, 380, 84))
	_text(Vector2(26, y0 + 26), "%s · %s" % [P.callsign, f["role"]], 19, tgt)
	draw_string(font, Vector2(26, y0 + 45), f["weapon"], HORIZONTAL_ALIGNMENT_LEFT, -1, 12, Color(0.6, 0.63, 0.55))
	var ammo_t = "…" if P.reload_t > 0.0 else str(P.ammo)
	_text(Vector2(26, y0 + 76), ammo_t, 28, Color.WHITE)
	var aw = font.get_string_size(ammo_t, HORIZONTAL_ALIGNMENT_LEFT, -1, 28).x
	draw_string(font, Vector2(32 + aw, y0 + 76), "/ %d" % f["mag"], HORIZONTAL_ALIGNMENT_LEFT, -1, 15, Color(0.6, 0.63, 0.55))
	var ar = Rect2(215, y0 + 52, 165, 26)
	var ab_ready = P.ability_cd <= 0.0
	var sb = StyleBoxFlat.new()
	sb.bg_color = tgt if ab_ready else Color(0.23, 0.25, 0.2)
	sb.set_corner_radius_all(5)
	draw_style_box(sb, ar)
	if not ab_ready:
		draw_rect(Rect2(ar.position, Vector2(ar.size.x * (1.0 - P.ability_cd / f["cd"]), ar.size.y)), Color(1, 0.54, 0.12, 0.45))
	var ab = "[Q] %s%s" % [f["ability"], "" if ab_ready else " %d" % ceili(P.ability_cd)]
	draw_string(font, Vector2(ar.position.x, ar.position.y + 18), ab, HORIZONTAL_ALIGNMENT_CENTER, ar.size.x, 14, Color(0.07, 0.07, 0.07) if ab_ready else Color(0.87, 0.87, 0.87))
	if P.camo_t > 0.0:
		draw_string(font, Vector2(ar.position.x, ar.position.y - 6), "маскировка %d с" % ceili(P.camo_t), HORIZONTAL_ALIGNMENT_CENTER, ar.size.x, 12, Color("#9fd27a"))

	# состояние игрока
	if P.state == "down":
		draw_rect(Rect2(0, vs.y / 2 - 52, vs.x, 92), Color(0, 0, 0, 0.5))
		_text(Vector2(0, vs.y / 2 - 10), "ХИТ! Подними руку", 32, Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER, vs.x)
		draw_string(font, Vector2(0, vs.y / 2 + 22), "Ждите медика: %.1f с · [Пробел] — уйти в мертвятник" % P.down_t, HORIZONTAL_ALIGNMENT_CENTER, vs.x, 17, Color.WHITE)
	elif P.state == "out":
		draw_rect(Rect2(0, vs.y / 2 - 40, vs.x, 72), Color(0, 0, 0, 0.5))
		var msg = "Вы выбыли. Команда продолжает бой…" if P.out_t == INF else "Мертвятник… выход через %.1f с" % P.out_t
		_text(Vector2(0, vs.y / 2 + 6), msg, 24, Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER, vs.x)

	if game.paused:
		draw_rect(Rect2(Vector2.ZERO, vs), Color(0, 0, 0, 0.6))
		_text(Vector2(0, vs.y / 2), "ПАУЗА", 40, Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER, vs.x)
		draw_string(font, Vector2(0, vs.y / 2 + 34), "Esc — продолжить · M — выйти в меню", HORIZONTAL_ALIGNMENT_CENTER, vs.x, 17, Color.WHITE)

	_crosshair()


func _minimap(vs: Vector2) -> Rect2:
	var mw = 220.0
	var mh = mw * game.map["h"] / game.map["w"]
	var r = Rect2(vs.x - mw - 16, 16, mw, mh)
	var s = mw / game.map["w"]
	_panel(r.grow(5))
	draw_rect(r, Color("#4a4a46") if game.map["theme"] == "cqb" else Color("#34402a"))
	for o in game.map["obst"]:
		var orc: Rect2 = o["rect"]
		draw_rect(Rect2(r.position + orc.position * s, Vector2(maxf(orc.size.x * s, 1.0), maxf(orc.size.y * s, 1.0))), Color(0.6, 0.6, 0.6))
	for b in game.map["bushes"]:
		draw_circle(r.position + b["pos"] * s, b["r"] * s, Color("#1f3d18"))
	for fl in game.flags:
		draw_arc(r.position + fl["pos"] * s, 75.0 * s, 0, TAU, 24, Color(0.75, 0.75, 0.75) if fl["owner"] == -1 else Config.TEAM_COLORS[fl["owner"]], 2.0)
	for u in game.units:
		if u.state == "out":
			continue
		if u.team != 0 and not game.seen[0].has(u):
			continue
		draw_circle(r.position + u.position * s, 3.5 if u.is_player else 2.5, Color.WHITE if u.is_player else Config.TEAM_COLORS[u.team])
	# что видит камера
	var cam = game.camera
	var view = get_viewport_rect().size / cam.zoom
	var tl = cam.get_screen_center_position() - view / 2.0
	draw_rect(Rect2(r.position + tl * s, view * s), Color(1, 1, 1, 0.4), false, 1.0)
	return r


func _crosshair() -> void:
	var P = game.player
	if P.state != "alive" or game.over:
		return
	var f = P.f
	var m = get_local_mouse_position()
	var moving = 0.03 if P.velocity.length() > 20.0 else 0.0
	var spread = (f["spread"] + moving + (0.08 if P.suppress_t > 0.0 else 0.0)) * (0.6 if P.lead_t > 0.0 else 1.0)
	var screen_player = get_viewport().get_canvas_transform() * P.position
	var d = m.distance_to(screen_player)
	var gap = 5.0 + d * tan(spread)
	var col = Color("#ffd25a") if P.reload_t > 0.0 else Color(1, 1, 1, 0.92)
	for dir in [Vector2.RIGHT, Vector2.LEFT, Vector2.DOWN, Vector2.UP]:
		draw_line(m + dir * gap + Vector2(1, 1), m + dir * (gap + 9) + Vector2(1, 1), Color(0, 0, 0, 0.7), 2.0)
		draw_line(m + dir * gap, m + dir * (gap + 9), col, 2.0)
	draw_rect(Rect2(m - Vector2.ONE, Vector2(2, 2)), Color.WHITE)
	if game.hit_mark > 0.0:
		var hc = Color(1, 0.35, 0.24, game.hit_mark * 4.0)
		for dir in [Vector2(1, 1), Vector2(-1, 1), Vector2(1, -1), Vector2(-1, -1)]:
			draw_line(m + dir * 6, m + dir * 13, hc, 2.5)
	if P.reload_t > 0.0:
		draw_arc(m, gap + 15, -PI / 2, -PI / 2 + TAU * (1.0 - P.reload_t / f["reload"]), 32, Color("#ffd25a"), 3.0)
