extends Node2D
## Точка входа: меню с демо-боем на фоне → матч → экран итогов.

const GameScript = preload("res://scripts/game.gd")
const MenuScript = preload("res://scripts/menu.gd")

var game = null
var ui: CanvasLayer
var menu
var end_panel: PanelContainer
var end_title: Label
var end_text: Label


func _ready() -> void:
	randomize()
	ui = CanvasLayer.new()
	ui.layer = 20
	add_child(ui)
	menu = MenuScript.new()
	ui.add_child(menu)
	menu.start_requested.connect(_on_start)
	menu.map_changed.connect(_start_demo)
	_build_end_panel()
	_start_demo()


func _launch(fid: String, demo: bool) -> void:
	if game:
		game.queue_free()
		game = null
	game = GameScript.new()
	game.setup(Config.settings.duplicate(), fid, demo)
	game.finished.connect(_on_finished)
	add_child(game)


func _start_demo() -> void:
	_launch(Config.FIGHTER_ORDER.pick_random(), true)


func _on_start(fid: String) -> void:
	menu.visible = false
	_launch(fid, false)


func _on_finished(title: String, text: String) -> void:
	end_title.text = title
	end_text.text = text
	end_panel.visible = true


func _build_end_panel() -> void:
	end_panel = PanelContainer.new()
	end_panel.set_anchors_preset(Control.PRESET_CENTER)
	end_panel.custom_minimum_size = Vector2(560, 0)
	end_panel.grow_horizontal = Control.GROW_DIRECTION_BOTH
	end_panel.grow_vertical = Control.GROW_DIRECTION_BOTH
	var sb = StyleBoxFlat.new()
	sb.bg_color = Color(0.05, 0.06, 0.04, 0.94)
	sb.border_color = Color("#ff8a1f")
	sb.set_border_width_all(2)
	sb.set_corner_radius_all(12)
	sb.set_content_margin_all(28)
	end_panel.add_theme_stylebox_override("panel", sb)
	end_panel.visible = false
	ui.add_child(end_panel)
	var v = VBoxContainer.new()
	v.add_theme_constant_override("separation", 14)
	end_panel.add_child(v)
	end_title = Label.new()
	end_title.add_theme_font_size_override("font_size", 40)
	end_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	v.add_child(end_title)
	end_text = Label.new()
	end_text.add_theme_font_size_override("font_size", 16)
	end_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	v.add_child(end_text)
	var btn = Button.new()
	btn.text = "Ещё раунд"
	btn.add_theme_font_size_override("font_size", 20)
	btn.custom_minimum_size = Vector2(0, 48)
	btn.pressed.connect(_on_again)
	v.add_child(btn)


func _on_again() -> void:
	end_panel.visible = false
	menu.visible = true
	_start_demo()
