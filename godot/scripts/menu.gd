extends Control
## Главное меню: настройки матча и выбор бойца. За ним идёт живой демо-бой.

signal start_requested(fid: String)
signal map_changed

const Maps = preload("res://scripts/maps.gd")
const ORANGE = Color("#ff8a1f")
const MUTED = Color("#9aa18c")

var desc_label: Label


func _ready() -> void:
	set_anchors_preset(Control.PRESET_FULL_RECT)
	# затемнение слева направо, чтобы был виден бой на фоне
	var shade = TextureRect.new()
	var g = Gradient.new()
	g.set_color(0, Color(0.03, 0.04, 0.03, 0.94))
	g.add_point(0.55, Color(0.03, 0.04, 0.03, 0.72))
	g.set_color(g.get_point_count() - 1, Color(0.03, 0.04, 0.03, 0.3))
	var gt = GradientTexture2D.new()
	gt.gradient = g
	gt.fill_from = Vector2(0, 0)
	gt.fill_to = Vector2(1, 0)
	shade.texture = gt
	shade.stretch_mode = TextureRect.STRETCH_SCALE
	shade.set_anchors_preset(Control.PRESET_FULL_RECT)
	shade.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(shade)

	var scroll = ScrollContainer.new()
	scroll.set_anchors_preset(Control.PRESET_FULL_RECT)
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	add_child(scroll)
	var margin = MarginContainer.new()
	margin.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	for side in ["left", "right", "top", "bottom"]:
		margin.add_theme_constant_override("margin_" + side, 36)
	scroll.add_child(margin)
	var box = VBoxContainer.new()
	box.add_theme_constant_override("separation", 10)
	box.custom_minimum_size = Vector2(1000, 0)
	box.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	margin.add_child(box)

	var title = Label.new()
	title.text = "Команда TGT — страйкбол"
	title.add_theme_font_size_override("font_size", 46)
	title.add_theme_color_override("font_color", Color.WHITE)
	title.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.7))
	title.add_theme_constant_override("outline_size", 8)
	box.add_child(title)
	box.add_child(_label("Тактический шутер с видом сверху. Попали шаром — «ХИТ!», поднимай руку и жди медика. TGT в «мхе», противник в мультикаме.", 15, MUTED))

	box.add_child(_heading("НАСТРОЙКИ МАТЧА"))
	var grid = GridContainer.new()
	grid.columns = 5
	grid.add_theme_constant_override("h_separation", 12)
	grid.add_theme_constant_override("v_separation", 8)
	box.add_child(grid)
	for field in Config.SETTING_FIELDS:
		grid.add_child(_setting(field))
	desc_label = _label("", 14, Color(0.9, 0.91, 0.87))
	desc_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	box.add_child(desc_label)
	_update_desc()

	box.add_child(_heading("ВЫБЕРИ БОЙЦА — И В БОЙ"))
	var cards = GridContainer.new()
	cards.columns = 3
	cards.add_theme_constant_override("h_separation", 12)
	cards.add_theme_constant_override("v_separation", 12)
	box.add_child(cards)
	for id in Config.FIGHTER_ORDER:
		cards.add_child(_card(id))
	box.add_child(_label("WASD — движение · мышь — прицел · ЛКМ — огонь · R — перезарядка · Q — способность · Пробел (когда «хит») — в мертвятник · Esc — пауза", 13, MUTED))


func _label(text: String, fs: int, color: Color) -> Label:
	var l = Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", fs)
	l.add_theme_color_override("font_color", color)
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l


func _heading(text: String) -> Label:
	var l = _label(text, 15, MUTED)
	l.add_theme_constant_override("line_spacing", 4)
	return l


func _setting(field: Array) -> Control:
	var key: String = field[0]
	var v = VBoxContainer.new()
	v.custom_minimum_size = Vector2(185, 0)
	v.add_child(_label(field[1], 12, MUTED))
	var ob = OptionButton.new()
	var opts: Array = field[2]
	for i in opts.size():
		ob.add_item(str(opts[i][1]), i)
		if opts[i][0] == Config.settings[key]:
			ob.select(i)
	ob.item_selected.connect(func(i):
		Config.settings[key] = opts[i][0]
		Config.save_settings()
		_update_desc()
		if key == "map":
			map_changed.emit()
	)
	v.add_child(ob)
	return v


func _update_desc() -> void:
	var m = Config.MODES[Config.settings["mode"]]
	var info = Maps.INFO[Config.settings["map"]]
	desc_label.text = "%s %s: %s" % [m["desc"], info["name"], info["desc"]]


func _card(id: String) -> Control:
	var f = Config.FIGHTERS[id]
	var btn = Button.new()
	btn.custom_minimum_size = Vector2(325, 210)
	var normal = StyleBoxFlat.new()
	normal.bg_color = Color(0.1, 0.13, 0.08, 0.92)
	normal.border_color = Color(0.17, 0.2, 0.15)
	normal.set_border_width_all(2)
	normal.set_corner_radius_all(10)
	var hover = normal.duplicate()
	hover.border_color = ORANGE
	hover.bg_color = Color(0.14, 0.17, 0.1, 0.95)
	btn.add_theme_stylebox_override("normal", normal)
	btn.add_theme_stylebox_override("hover", hover)
	btn.add_theme_stylebox_override("pressed", hover)
	btn.add_theme_stylebox_override("focus", hover)
	btn.pressed.connect(func(): start_requested.emit(id))

	var row = HBoxContainer.new()
	row.set_anchors_preset(Control.PRESET_FULL_RECT)
	row.offset_left = 12
	row.offset_top = 10
	row.offset_right = -12
	row.offset_bottom = -10
	row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	row.add_theme_constant_override("separation", 10)
	btn.add_child(row)
	var portrait = Config.art("portraits/" + id + ".png")
	if portrait:
		var tr = TextureRect.new()
		tr.texture = portrait
		tr.custom_minimum_size = Vector2(96, 96)
		tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		tr.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
		tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
		row.add_child(tr)
	var col = VBoxContainer.new()
	col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	col.mouse_filter = Control.MOUSE_FILTER_IGNORE
	col.add_theme_constant_override("separation", 3)
	row.add_child(col)
	col.add_child(_label(f["role"].to_upper(), 12, ORANGE))
	col.add_child(_label("«%s»" % f["callsign"], 21, Color.WHITE))
	col.add_child(_label(f["weapon"], 12, MUTED))
	col.add_child(_label("Q · %s: %s" % [f["ability"], f["ability_desc"]], 13, Color(0.92, 0.92, 0.88)))
	col.add_child(_label("Пассивно: " + f["passive"], 12, MUTED))
	return btn
