extends Control
## Главное меню: настройки матча и выбор бойца. За ним идёт живой демо-бой.
## Запуск: кнопка «В БОЙ», клик по бойцу, клавиши 1–9 или Enter.

signal start_requested(fid: String)
signal map_changed

const Maps = preload("res://scripts/maps.gd")
const ORANGE = Color("#ff8a1f")
const MUTED = Color("#9aa18c")

var desc_label: Label
var chosen_label: Label
var chosen := "price"
var card_buttons := {}


func _ready() -> void:
	set_anchors_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE

	# левая панель с затемнением — справа виден демо-бой
	var panel = PanelContainer.new()
	panel.anchor_left = 0.0
	panel.anchor_top = 0.0
	panel.anchor_right = 0.0
	panel.anchor_bottom = 1.0
	panel.offset_right = 1080
	var sb = StyleBoxFlat.new()
	sb.bg_color = Color(0.03, 0.04, 0.03, 0.9)
	sb.set_content_margin_all(28)
	panel.add_theme_stylebox_override("panel", sb)
	add_child(panel)

	var scroll = ScrollContainer.new()
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	panel.add_child(scroll)
	var box = VBoxContainer.new()
	box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	box.add_theme_constant_override("separation", 10)
	scroll.add_child(box)

	var title = Label.new()
	title.text = "Команда TGT — страйкбол"
	title.add_theme_font_size_override("font_size", 42)
	box.add_child(title)
	box.add_child(_label("Попали шаром — «ХИТ!», поднимай руку и жди медика. TGT в «мхе», противник в мультикаме.", 15, MUTED))

	# большая кнопка запуска
	var start_row = HBoxContainer.new()
	start_row.add_theme_constant_override("separation", 16)
	box.add_child(start_row)
	var play = Button.new()
	play.text = "▶  В БОЙ"
	play.custom_minimum_size = Vector2(260, 56)
	play.add_theme_font_size_override("font_size", 24)
	var psb = StyleBoxFlat.new()
	psb.bg_color = ORANGE
	psb.set_corner_radius_all(8)
	play.add_theme_stylebox_override("normal", psb)
	var psh = psb.duplicate()
	psh.bg_color = ORANGE.lightened(0.15)
	play.add_theme_stylebox_override("hover", psh)
	play.add_theme_stylebox_override("pressed", psh)
	play.add_theme_color_override("font_color", Color(0.07, 0.07, 0.07))
	play.add_theme_color_override("font_hover_color", Color(0.07, 0.07, 0.07))
	play.pressed.connect(func(): _start(chosen))
	start_row.add_child(play)
	chosen_label = _label("", 16, Color.WHITE)
	chosen_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	chosen_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	start_row.add_child(chosen_label)

	box.add_child(_label("НАСТРОЙКИ МАТЧА", 15, MUTED))
	var grid = GridContainer.new()
	grid.columns = 5
	grid.add_theme_constant_override("h_separation", 12)
	grid.add_theme_constant_override("v_separation", 8)
	box.add_child(grid)
	for field in Config.SETTING_FIELDS:
		grid.add_child(_setting(field))
	desc_label = _label("", 14, Color(0.9, 0.91, 0.87))
	box.add_child(desc_label)

	box.add_child(_label("ВЫБЕРИ БОЙЦА (клик — сразу в бой, или клавиши 1–9, Enter — старт)", 15, MUTED))
	var cards = GridContainer.new()
	cards.columns = 3
	cards.add_theme_constant_override("h_separation", 10)
	cards.add_theme_constant_override("v_separation", 10)
	box.add_child(cards)
	for i in Config.FIGHTER_ORDER.size():
		cards.add_child(_card(Config.FIGHTER_ORDER[i], i + 1))
	box.add_child(_label("Управление: WASD — движение · мышь — прицел · ЛКМ — огонь · R — перезарядка · Q — способность · Пробел (когда «хит») — в мертвятник · Esc — пауза, в паузе M — выход в меню", 13, MUTED))

	_select(Config.FIGHTER_ORDER[0])
	_update_desc()


func _unhandled_key_input(event: InputEvent) -> void:
	var ke = event as InputEventKey
	if not visible or ke == null or not ke.pressed or ke.echo:
		return
	var k = ke.physical_keycode
	if k >= KEY_1 and k <= KEY_9:
		var i = k - KEY_1
		if i < Config.FIGHTER_ORDER.size():
			_start(Config.FIGHTER_ORDER[i])
			get_viewport().set_input_as_handled()
	elif k == KEY_ENTER or k == KEY_KP_ENTER:
		_start(chosen)
		get_viewport().set_input_as_handled()


func _start(fid: String) -> void:
	print("[TGT] старт матча, боец: ", fid)
	start_requested.emit(fid)


func _select(fid: String) -> void:
	chosen = fid
	var f = Config.FIGHTERS[fid]
	chosen_label.text = "Боец: «%s» — %s, %s" % [f["callsign"], f["role"], f["weapon"]]


func _label(text: String, fs: int, color: Color) -> Label:
	var l = Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", fs)
	l.add_theme_color_override("font_color", color)
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.custom_minimum_size = Vector2(200, 0)
	return l


func _setting(field: Array) -> Control:
	var key: String = field[0]
	var v = VBoxContainer.new()
	v.custom_minimum_size = Vector2(190, 0)
	var cap = Label.new()
	cap.text = field[1]
	cap.add_theme_font_size_override("font_size", 12)
	cap.add_theme_color_override("font_color", MUTED)
	v.add_child(cap)
	var ob = OptionButton.new()
	var opts: Array = field[2]
	for i in opts.size():
		ob.add_item(str(opts[i][1]), i)
		if typeof(opts[i][0]) == typeof(Config.settings[key]) and opts[i][0] == Config.settings[key]:
			ob.select(i)
	ob.item_selected.connect(_on_setting.bind(key, opts))
	v.add_child(ob)
	return v


func _on_setting(i: int, key: String, opts: Array) -> void:
	Config.settings[key] = opts[i][0]
	Config.save_settings()
	_update_desc()
	if key == "map":
		map_changed.emit()


func _update_desc() -> void:
	var m = Config.MODES[Config.settings["mode"]]
	var info = Maps.INFO[Config.settings["map"]]
	desc_label.text = "%s %s: %s" % [m["desc"], info["name"], info["desc"]]


func _card(id: String, num: int) -> Control:
	var f = Config.FIGHTERS[id]
	var btn = Button.new()
	btn.custom_minimum_size = Vector2(330, 120)
	btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
	btn.text = "%d. «%s» — %s\n%s\nQ: %s\n%s" % [num, f["callsign"], f["role"], f["weapon"], f["ability"], f["passive"]]
	btn.add_theme_font_size_override("font_size", 14)
	btn.clip_text = true
	var portrait = Config.art("portraits/" + id + ".png")
	if portrait:
		btn.icon = portrait
		btn.expand_icon = true
	var normal = StyleBoxFlat.new()
	normal.bg_color = Color(0.1, 0.13, 0.08, 0.95)
	normal.border_color = Color(0.2, 0.24, 0.17)
	normal.set_border_width_all(2)
	normal.set_corner_radius_all(8)
	normal.set_content_margin_all(10)
	var hover = normal.duplicate()
	hover.border_color = ORANGE
	btn.add_theme_stylebox_override("normal", normal)
	btn.add_theme_stylebox_override("hover", hover)
	btn.add_theme_stylebox_override("pressed", hover)
	btn.add_theme_stylebox_override("focus", hover)
	btn.mouse_entered.connect(_select.bind(id))
	btn.pressed.connect(_start.bind(id))
	card_buttons[id] = btn
	return btn
