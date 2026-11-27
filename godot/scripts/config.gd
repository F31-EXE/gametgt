extends Node
## Глобальные данные игры: бойцы TGT, режимы, настройки матча.
## Подключён как автозагрузка «Config» (см. project.godot).

const TEAM_COLORS = [Color("#ff8a1f"), Color("#3fa0ff")]
const TEAM_NAMES = ["TGT", "Противник"]

# kit — механика способности; look — как боец выглядит, пока нет спрайта
const FIGHTERS = {
	"price": {
		"callsign": "Прайс", "role": "Снайпер", "weapon": "VSR-10, болтовка с прицелом", "kit": "bush",
		"speed": 150.0, "rof": 0.85, "spread": 0.008, "bb_speed": 900.0, "range": 950.0, "mag": 10, "reload": 2.4, "pellets": 1,
		"ability": "Живой куст", "ability_desc": "8 с маскировки: где бы ни стоял — он куст. Почти невидим, пока не двигается.", "cd": 16.0,
		"passive": "Гилли: неподвижный в кустах почти невидим.", "ghillie": true, "fov": 70.0, "view": 1050.0,
		"look": {"head": "hood", "beard": Color("#6b3f22")},
	},
	"molchun": {
		"callsign": "Молчун", "role": "Разведчик", "weapon": "MP5SD с глушителем", "kit": "recon",
		"speed": 172.0, "rof": 0.1, "spread": 0.07, "bb_speed": 500.0, "range": 470.0, "mag": 40, "reload": 1.5, "pellets": 1,
		"ability": "Разведка", "ability_desc": "Вся команда видит всех противников 6 с.", "cd": 15.0,
		"passive": "Тихий: выстрелы не выдают позицию. Гилли.", "silent": true, "ghillie": true, "fov": 110.0, "view": 700.0,
		"look": {"head": "boonie", "glasses": Color("#111111")},
	},
	"sheriff": {
		"callsign": "Шериф", "role": "Штурмовик CQB", "weapon": "M870, дробовик (3 шара)", "kit": "clown",
		"speed": 170.0, "rof": 0.6, "spread": 0.13, "bb_speed": 540.0, "range": 380.0, "mag": 8, "reload": 2.0, "pellets": 3,
		"ability": "Клоун", "ability_desc": "Ставит манекен в маске клоуна: противник стреляет по нему.", "cd": 14.0,
		"passive": "Три шара за выстрел: в комнатах смертелен.", "fov": 100.0, "view": 650.0,
		"look": {"head": "hair", "hair": Color("#3a2a1c"), "glasses": Color("#e08a2a")},
	},
	"turist": {
		"callsign": "Турист", "role": "Пулемётчик", "weapon": "РПК-74 с оптикой, бункер 150", "kit": "suppress",
		"speed": 138.0, "rof": 0.07, "spread": 0.11, "bb_speed": 520.0, "range": 580.0, "mag": 150, "reload": 3.8, "pellets": 1,
		"ability": "Шквал", "ability_desc": "4 с двойного темпа; шары рядом с врагом подавляют его.", "cd": 14.0,
		"passive": "Огромный бункер, подавление огнём.", "fov": 95.0, "view": 700.0,
		"look": {"head": "helmet", "goggles": true},
	},
	"ivanych": {
		"callsign": "Иваныч", "role": "Медик", "weapon": "АКС-74У, авто", "kit": "smoke",
		"speed": 162.0, "rof": 0.1, "spread": 0.08, "bb_speed": 510.0, "range": 480.0, "mag": 45, "reload": 1.6, "pellets": 1,
		"ability": "Дым", "ability_desc": "Дымовая граната: перекрывает обзор на 8 с.", "cd": 12.0,
		"passive": "Возвращает «хитованных» союзников в игру: подойти вплотную.", "medic": true, "fov": 100.0, "view": 650.0,
		"look": {"head": "hair", "hair": Color("#4a3524"), "glasses": Color("#e6c229")},
	},
	"koyot": {
		"callsign": "Койот", "role": "Штурмовик", "weapon": "M4A1, авто", "kit": "dash",
		"speed": 178.0, "rof": 0.09, "spread": 0.06, "bb_speed": 560.0, "range": 520.0, "mag": 30, "reload": 1.6, "pellets": 1,
		"ability": "Рывок", "ability_desc": "Резкий бросок вперёд и ускоренный огонь на 3 с.", "cd": 7.0,
		"passive": "Самый быстрый боец команды.", "fov": 100.0, "view": 680.0,
		"look": {"head": "helmet", "mask": true},
	},
	"stary": {
		"callsign": "Старый", "role": "Командир", "weapon": "HK416 с коллиматором", "kit": "lead",
		"speed": 155.0, "rof": 0.12, "spread": 0.04, "bb_speed": 600.0, "range": 580.0, "mag": 30, "reload": 1.8, "pellets": 1,
		"ability": "Ко мне!", "ability_desc": "Союзники рядом 6 с стреляют точнее, перезаряжаются вдвое быстрее и не подавляются.", "cd": 16.0,
		"passive": "Невозмутим: огонь противника его не подавляет.", "unshakable": true, "fov": 105.0, "view": 720.0,
		"look": {"head": "cap"},
	},
	"mityay": {
		"callsign": "Митяй", "role": "Гранатомётчик", "weapon": "АК-74М, авто", "kit": "grenade",
		"speed": 165.0, "rof": 0.1, "spread": 0.07, "bb_speed": 540.0, "range": 500.0, "mag": 30, "reload": 0.9, "pellets": 1,
		"ability": "Граната", "ability_desc": "Страйкбольная граната: разлёт шаров во все стороны.", "cd": 11.0,
		"passive": "Запасливый: перезарядка вдвое быстрее.", "fov": 100.0, "view": 660.0,
		"look": {"head": "hair", "hair": Color("#5a3a22")},
	},
	"vinodel": {
		"callsign": "Винодел", "role": "Связист", "weapon": "СВД (DMR), полуавтомат", "kit": "radio",
		"speed": 152.0, "rof": 0.35, "spread": 0.02, "bb_speed": 760.0, "range": 800.0, "mag": 20, "reload": 2.2, "pellets": 1,
		"ability": "Рация", "ability_desc": "Все союзники из мертвятника сразу в строй, «хитованным» +6 с ожидания медика.", "cd": 22.0,
		"passive": "Гилли: в кустах почти невидим.", "ghillie": true, "fov": 85.0, "view": 900.0,
		"look": {"head": "hair", "hair": Color("#5b4128"), "antenna": true},
	},
}
const FIGHTER_ORDER = ["price", "molchun", "sheriff", "turist", "ivanych", "koyot", "stary", "mityay", "vinodel"]

const MODES = {
	"points": {"name": "Захват точек", "desc": "Три точки A, B, C. Удерживаемая точка даёт 1 очко в секунду, хит даёт 3 очка.", "flags": ["A", "B", "C"], "hit_score": 3, "def_score": 300, "unit": "очков"},
	"koth": {"name": "Царь горы", "desc": "Одна точка в центре. Точка даёт 1 очко в секунду, хит даёт 3 очка.", "flags": ["B"], "hit_score": 3, "def_score": 150, "unit": "очков"},
	"tdm": {"name": "Командный бой", "desc": "Без точек. Каждый хит — 1 очко.", "flags": [], "hit_score": 1, "def_score": 30, "unit": "хитов"},
	"milsim": {"name": "Милсим", "desc": "Без респавна: кого не поднял медик, тот выбыл. Побеждает последняя команда.", "flags": [], "hit_score": 1, "def_score": 0, "unit": ""},
}
const DIFFICULTY = {
	"easy": {"name": "Новичок", "aim": 1.9, "react": 1.6},
	"normal": {"name": "Боец", "aim": 1.15, "react": 1.1},
	"hard": {"name": "Ветеран", "aim": 0.7, "react": 0.75},
}

# [ключ, подпись, [[значение, текст], ...]]
const SETTING_FIELDS = [
	["map", "Карта", [["forest", "Лес"], ["cqb", "CQB-полигон"]]],
	["mode", "Режим", [["points", "Захват точек"], ["koth", "Царь горы"], ["tdm", "Командный бой"], ["milsim", "Милсим"]]],
	["team_size", "Бойцов в команде", [[3, "3 × 3"], [4, "4 × 4"], [5, "5 × 5"], [6, "6 × 6"], [7, "7 × 7"], [8, "8 × 8"], [9, "9 × 9"]]],
	["difficulty", "Сложность противника", [["easy", "Новичок"], ["normal", "Боец"], ["hard", "Ветеран"]]],
	["win_score", "Цель", [[0, "по умолчанию"], [15, "15"], [30, "30"], [50, "50"], [100, "100"], [150, "150"], [300, "300"], [500, "500"]]],
	["match_time", "Время матча", [[180, "3 мин"], [360, "6 мин"], [600, "10 мин"], [0, "без лимита"]]],
	["down_time", "Ожидание медика", [[0, "нет, сразу в мертвятник"], [5, "5 с"], [10, "10 с"], [15, "15 с"]]],
	["respawn_time", "Мертвятник", [[3, "3 с"], [8, "8 с"], [15, "15 с"], [30, "30 с"]]],
	["friendly_fire", "Огонь по своим", [[0, "выкл"], [1, "вкл"]]],
	["fog", "Обзор", [[1, "конус взгляда"], [0, "вся карта"]]],
]
const DEFAULT_SETTINGS = {
	"map": "forest", "mode": "points", "team_size": 5, "difficulty": "normal", "win_score": 0,
	"match_time": 360, "down_time": 10, "respawn_time": 3, "friendly_fire": 0, "fog": 1,
}
const SETTINGS_PATH = "user://settings.cfg"

var settings: Dictionary = {}


func _ready() -> void:
	settings = DEFAULT_SETTINGS.duplicate()
	var cf = ConfigFile.new()
	if cf.load(SETTINGS_PATH) == OK:
		for field in SETTING_FIELDS:
			var key = field[0]
			if cf.has_section_key("match", key):
				var v = cf.get_value("match", key)
				for opt in field[2]:
					if typeof(opt[0]) == typeof(v) and opt[0] == v:
						settings[key] = v
	_setup_input()


func save_settings() -> void:
	var cf = ConfigFile.new()
	for key in settings:
		cf.set_value("match", key, settings[key])
	cf.save(SETTINGS_PATH)


func _add_key(action: String, keys: Array) -> void:
	if not InputMap.has_action(action):
		InputMap.add_action(action)
	for k in keys:
		var ev = InputEventKey.new()
		ev.physical_keycode = k
		InputMap.action_add_event(action, ev)


func _setup_input() -> void:
	_add_key("move_up", [KEY_W, KEY_UP])
	_add_key("move_down", [KEY_S, KEY_DOWN])
	_add_key("move_left", [KEY_A, KEY_LEFT])
	_add_key("move_right", [KEY_D, KEY_RIGHT])
	_add_key("reload", [KEY_R])
	_add_key("ability", [KEY_Q])
	_add_key("give_up", [KEY_SPACE])
	_add_key("pause", [KEY_ESCAPE])
	if not InputMap.has_action("fire"):
		InputMap.add_action("fire")
		var mb = InputEventMouseButton.new()
		mb.button_index = MOUSE_BUTTON_LEFT
		InputMap.action_add_event("fire", mb)


## Картинка из папки art, если она есть (иначе null — рисуем процедурно)
func art(path: String) -> Texture2D:
	var full = "res://art/" + path
	if ResourceLoader.exists(full):
		return load(full)
	return null
