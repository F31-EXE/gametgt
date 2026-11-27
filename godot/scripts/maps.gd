extends RefCounted
## Карты. Строится левая половина, правая — зеркало (честный баланс).
## build(id) возвращает словарь с описанием карты.

const WT = 16.0  # толщина стен в CQB

const INFO = {
	"forest": {"name": "Лес", "desc": "Открытый полигон: кусты, руины, длинные линии для снайпера."},
	"cqb": {"name": "CQB-полигон", "desc": "Здание: комнаты, коридоры, двери. Бой на короткой дистанции."},
}

var w := 2400.0
var h := 1500.0
var obst: Array = []    # {rect: Rect2, type: "wall"|"crate"|"tree"}
var bushes: Array = []  # {pos: Vector2, r: float}
var trees: Array = []   # {pos: Vector2, r: float}


func _add_rect(x: float, y: float, rw: float, rh: float, type: String = "wall") -> void:
	obst.append({"rect": Rect2(x, y, rw, rh), "type": type})
	if absf(x + rw / 2.0 - w / 2.0) > 1.0:
		obst.append({"rect": Rect2(w - x - rw, y, rw, rh), "type": type})


func _add_bush(x: float, y: float, r: float) -> void:
	bushes.append({"pos": Vector2(x, y), "r": r})
	if absf(x - w / 2.0) > 1.0:
		bushes.append({"pos": Vector2(w - x, y), "r": r})


func _add_tree(x: float, y: float, r: float) -> void:
	_add_rect(x - 11.0, y - 11.0, 22.0, 22.0, "tree")
	trees.append({"pos": Vector2(x, y), "r": r})
	if absf(x - w / 2.0) > 1.0:
		trees.append({"pos": Vector2(w - x, y), "r": r})


func _wall_v(x: float, y1: float, y2: float, doors: Array = []) -> void:
	var y = y1
	for d in doors + [[y2, y2]]:
		if d[0] > y:
			_add_rect(x, y, WT, d[0] - y)
		y = d[1]


func _wall_h(y: float, x1: float, x2: float, doors: Array = []) -> void:
	var x = x1
	for d in doors + [[x2, x2]]:
		if d[0] > x:
			_add_rect(x, y, d[0] - x, WT)
		x = d[1]


func build(id: String) -> Dictionary:
	obst.clear()
	bushes.clear()
	trees.clear()
	var flags: Array = []
	var spawn_x := 140.0
	var theme := id
	if id == "cqb":
		w = 1800.0
		h = 1100.0
		var c = 900.0
		_wall_v(200, 80, 1020, [[230, 310], [510, 590], [790, 870]])
		_wall_h(80, 200, c)
		_wall_h(1004, 200, c)
		_wall_v(440, 96, 1004, [[170, 250], [500, 600], [850, 930]])
		_wall_v(680, 96, 1004, [[250, 330], [510, 590], [770, 850]])
		_wall_h(380, 216, 850, [[290, 370], [540, 620]])
		_wall_h(720, 216, 850, [[290, 370], [540, 620]])
		for r in [[300, 150, 40, 40], [300, 860, 40, 40], [540, 440, 40, 40], [540, 620, 40, 40],
				[560, 180, 60, 30], [560, 890, 60, 30], [780, 470, 40, 40], [780, 590, 40, 40],
				[880, 530, 40, 40], [760, 160, 30, 60], [760, 880, 30, 60], [880, 200, 40, 40],
				[880, 860, 40, 40], [330, 520, 30, 60], [90, 380, 40, 40], [90, 680, 40, 40]]:
			_add_rect(r[0], r[1], r[2], r[3], "crate")
		flags = [{"name": "A", "pos": Vector2(c, 250)}, {"name": "B", "pos": Vector2(c, 550)}, {"name": "C", "pos": Vector2(c, 860)}]
		spawn_x = 90.0
	else:
		theme = "forest"
		w = 2400.0
		h = 1500.0
		# база
		_add_rect(260, 560, 30, 120); _add_rect(260, 820, 30, 120)
		_add_rect(80, 520, 140, 24); _add_rect(80, 956, 140, 24)
		# подходы
		_add_rect(420, 300, 160, 30); _add_rect(420, 1170, 160, 30)
		_add_rect(500, 650, 50, 50, "crate"); _add_rect(470, 800, 50, 50, "crate")
		_add_rect(650, 160, 40, 220); _add_rect(650, 1120, 40, 220)
		_add_rect(700, 560, 120, 40); _add_rect(700, 900, 120, 40)
		# руины у A и C
		_add_rect(880, 120, 40, 140); _add_rect(880, 1240, 40, 140)
		_add_rect(980, 330, 60, 60, "crate"); _add_rect(980, 1110, 60, 60, "crate")
		# центр
		_add_rect(1000, 620, 50, 50, "crate"); _add_rect(1000, 830, 50, 50, "crate")
		_add_rect(1120, 520, 80, 30); _add_rect(1120, 950, 80, 30)
		_add_rect(1170, 700, 30, 100, "crate")
		# кусты
		for b in [[380, 480, 55], [380, 1020, 55], [600, 470, 45], [600, 1030, 45], [820, 300, 60], [820, 1200, 60],
				[780, 750, 70], [1080, 220, 50], [1080, 1280, 50], [950, 520, 40], [950, 980, 40], [300, 200, 70], [300, 1300, 70]]:
			_add_bush(b[0], b[1], b[2])
		# деревья
		for t in [[90, 180, 80], [90, 1320, 80], [560, 90, 75], [560, 1410, 75], [370, 640, 60], [370, 860, 60],
				[860, 430, 65], [860, 1070, 65], [1020, 120, 70], [1020, 1380, 70], [250, 420, 55], [250, 1080, 55]]:
			_add_tree(t[0], t[1], t[2])
		flags = [{"name": "A", "pos": Vector2(1200, 230)}, {"name": "B", "pos": Vector2(1200, 750)}, {"name": "C", "pos": Vector2(1200, 1270)}]
	var base_w = spawn_x * 2.0 + (0.0 if theme == "cqb" else -20.0)
	return {
		"id": id, "theme": theme, "name": INFO[theme]["name"], "w": w, "h": h,
		"obst": obst.duplicate(), "bushes": bushes.duplicate(), "trees": trees.duplicate(), "flags": flags,
		"spawns": [Vector2(spawn_x, h / 2.0), Vector2(w - spawn_x, h / 2.0)], "base_w": base_w,
	}
