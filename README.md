# Solstice Canyon — Gate Runner

A golden-hour canyon slalom flight game for the browser. Thread twelve glowing
gates strung between desert mesas, mind your fuel and hull, then put the plane
down on the mesa-top strip before the light goes.

Three sorties: Canyon Dawn (calm), Storm Shelf (crosswind gusts), Dusk Finale
(tight gates, thin fuel). Keyboard + mouse or touch, synthesized engine audio,
no assets, no network — plain static files under `game/`.

Controls: mouse or A/D + arrow keys to bank and pitch, W/S throttle,
Shift boost, P pause, M mute, R restart, 1/2/3 pick a sortie on the title.

Serve `game/` with any static server and open `index.html`.
Hand-in: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.
