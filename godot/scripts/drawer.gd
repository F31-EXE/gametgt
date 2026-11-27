extends Node2D
## Слой, который рисует себя через переданную функцию: draw_fn(canvas_item).
## Так game.gd держит всю отрисовку в одном месте и раскладывает её по слоям (z_index).

var draw_fn: Callable


func _draw() -> void:
	if draw_fn.is_valid():
		draw_fn.call(self)
