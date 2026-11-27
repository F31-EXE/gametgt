# Промпты для спрайтов TGT

Как пользоваться: возьмите тот же генератор, которым делали стикеры команды. Вставляйте **общий стиль** + **промпт конкретного спрайта**. Если генератор умеет брать картинку-образец, прикладывайте стикер бойца: так лицо и снаряжение будут узнаваемыми.

Промпты на английском: генераторы понимают его лучше.

---

## Технические требования (важно для игры)

| Что | Требование |
|---|---|
| Вид | **строго сверху** (top-down, bird's-eye), не изометрия и не сбоку |
| Направление | боец смотрит **вправо** (ствол направлен вправо, на 3 часа) |
| Фон | **прозрачный** PNG; если генератор не умеет, то однотонный ярко-зелёный (#00FF00), потом вырежем |
| Размер | 512×512, персонаж занимает центр, примерно 60% кадра |
| Свет | сверху-слева, мягкая тень **не рисовать**: тени игра добавит сама |
| Куда класть | имена файлов указаны у каждого промпта; игра подхватит их автоматически |

---

## Общий стиль (добавлять в начало каждого промпта)

```
Top-down video game sprite, strict bird's-eye view from directly above, character facing right,
cartoon sticker art style matching bold black outlines and cel shading, clean readable silhouette,
muted military colors, transparent background, centered, no shadow on ground, no text, 512x512
```

Камуфляж команд:
- **TGT**: `Russian "Moss" (Mokh) camouflage: olive-grey base with small irregular dark green and brown moss-like spots`
- **Противник**: `MultiCam camouflage: tan base with brown and green blotches and thin dark branches`

---

## Бойцы TGT → `godot/art/fighters/<id>.png`

### Прайс — снайпер → `price.png`
```
[общий стиль] Airsoft sniper seen from above, wearing a leafy ghillie hood covering head and shoulders,
glimpse of brown beard and glasses at the front of the head, Moss camouflage uniform,
long bolt-action sniper rifle with scope held forward pointing right.
```

### Молчун — разведчик → `molchun.png`
```
[общий стиль] Airsoft scout seen from above, boonie hat with leaves on top, dark sunglasses visible at front,
leafy ghillie shoulder pieces, Moss camouflage plate carrier with magazine pouches,
compact MP5SD submachine gun with long integral suppressor pointing right.
```

### Шериф — штурмовик CQB → `sheriff.png`
```
[общий стиль] Airsoft CQB fighter seen from above, short dark hair, orange shooting glasses,
Moss camouflage uniform and plate carrier, pump-action shotgun pointing right,
a small clown mask with rainbow hair clipped to the back of the vest.
```

### Турист — пулемётчик → `turist.png`
```
[общий стиль] Big muscular airsoft machine gunner seen from above, tactical helmet with goggles,
Moss camouflage with rolled-up sleeves showing muscular forearms, RPK light machine gun with optic
and box magazine pointing right, heavy plate carrier with many pouches.
```

### Иваныч — медик → `ivanych.png`
```
[общий стиль] Cheerful airsoft medic seen from above, short brown hair, yellow shooting glasses,
Moss camouflage plate carrier with a red cross patch on the back, scarf around neck,
short AKS-74U carbine pointing right, medical pouch on the side.
```

### Койот — штурмовик → `koyot.png`
```
[общий стиль] Airsoft assaulter seen from above, tactical helmet with "Б-Д" patch and full-face mesh mask,
Moss camouflage plate carrier with triple magazine pouch, carabiner on chest,
M4A1 carbine with carry handle pointing right.
```

### Старый — командир → `stary.png`
```
[общий стиль] Veteran airsoft commander seen from above, olive baseball cap with sunglasses on top,
grey beard visible at the front, cigarette, Moss camouflage short-sleeve shirt with tattooed forearm,
HK416 rifle with holographic sight pointing right, radio on the vest.
```

### Митяй — гранатомётчик → `mityay.png`
```
[общий стиль] Friendly airsoft grenadier seen from above, short tousled brown hair,
Moss camouflage plate carrier with three magazine pouches and airsoft grenades on the belt,
AK-74M rifle pointing right.
```

### Винодел — связист → `vinodel.png`
```
[общий стиль] Airsoft radio operator seen from above, short brown hair, heavy leafy ghillie jacket,
Moss camouflage plate carrier with a walkie-talkie radio and antenna, metal flask on the belt,
SVD-style long semi-auto rifle pointing right.
```

---

## Противник → `godot/art/enemies/<id>.png`

У противника те же роли, но он безликий: шлемы, маски, мультикам. Имена файлов те же (`price.png`, `turist.png`…), поэтому можно сделать один универсальный и скопировать под всеми именами.
```
[общий стиль] Generic airsoft opponent seen from above, tactical helmet and full mesh face mask,
MultiCam camouflage uniform and tan plate carrier, blue armband on the left shoulder,
[оружие роли: bolt-action sniper rifle / MP5SD / pump shotgun / RPK machine gun / AKS-74U / M4A1 / HK416 / AK-74M / SVD] pointing right.
```

---

## Окружение → `godot/art/env/`

| Файл | Промпт |
|---|---|
| `grass.png` | `Seamless tileable top-down texture of forest floor: short grass, fallen leaves, small twigs, muted greens and browns, game texture, 1024x1024` |
| `concrete.png` | `Seamless tileable top-down texture of old dusty concrete floor with cracks and stains, abandoned building, game texture, 1024x1024` |
| `crate.png` | `[общий стиль] Wooden military crate seen strictly from above, planks and metal corners, square` |
| `bush.png` | `[общий стиль] Dense green bush seen strictly from above, round leafy clump, layered leaves, highlights on top-left` |
| `tree.png` | `[общий стиль] Deciduous tree canopy seen strictly from above, large round leafy crown, varied greens, 1024x1024` |
| `wall.png` | `Seamless tileable top-down texture of a concrete wall top, grey, slightly worn edges, 256x256` |

## Предметы и эффекты → `godot/art/fx/`

| Файл | Промпт |
|---|---|
| `clown.png` | `[общий стиль] Training dummy seen from above wearing a white clown mask with red nose and rainbow curly wig` |
| `grenade.png` | `[общий стиль] Olive green airsoft grenade seen from above, small, 128x128` |
| `smoke.png` | `Soft white-grey smoke puff, game particle sprite, transparent background, 256x256` |

---

## Портреты для меню → `godot/art/portraits/<id>.png`

Здесь подойдут **ваши готовые стикеры**: просто сохраните их под именами `price.png`, `molchun.png`, `sheriff.png`, `turist.png`, `ivanych.png`, `koyot.png`, `stary.png`, `mityay.png`, `vinodel.png`.

## Если хочется анимации (потом)

Лист спрайтов 4×1 кадра 512×512 на одном PNG:
```
[общий стиль] Sprite sheet, 4 frames in a row, same character: idle, walk left foot, walk right foot, shooting with small recoil
```
