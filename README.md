# Гонки

Браузерна гра за мотивами «Гонок» Е. М. Виноградової для комп'ютера «Корвет». Сам на рекорд або до шести гравців у кімнаті за кодом.

Збірки немає: це статичні файли, їх віддає GitHub Pages. Локально: `python3 -m http.server`.

- `js/sim.js` рахує машину, `js/track.js` трасу, `js/render.js` малює
- `js/room.js` кімната, спільний заїзд, зіткнення; `js/link.js` зв'язок між гравцями (WebRTC, знайомство через Trystero)
- `js/main.js`, `js/lobby.js` екрани

Перевірки: `node test/sim.test.mjs`, `node test/room.test.mjs`. Поганий інтернет у браузері: `?lag=120&jitter=60&loss=10`.

Шрифт Px437 IBM VGA (VileR, CC BY-SA 4.0), Trystero (MIT).
