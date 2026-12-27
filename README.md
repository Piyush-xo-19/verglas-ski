# VERGLAS

A cinematic downhill skiing game that runs in the browser (three.js, WebGL 2). Four kilometres of mountain, three lines that meet in a village, four events, and skis that are simulated rather than animated. Alone or with up to four friends on the same mountain. Plays on keyboard and mouse, controller or touch.

## Play

**Online:** https://verglas-ski.vercel.app. Every push to `main` deploys there.

**From disk:** download `verglas-offline.html` and double-click it. Everything is inside that one file and it needs no internet connection.

**From source:** the source version has to be served, because browsers block game files opened from disk.

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000`. That is enough for riding alone. To try co-op and the leaderboard on your own computer as well, start the game together with its small server (Node 22 or newer):

```bash
npm install && node tools/serve.mjs 8000
```

A current Chrome, Edge, Firefox or Safari with hardware acceleration is needed. Graphics start on Auto: while the game loads it times real frames and picks the most detail your graphics card can hold. The picture is shown at the resolution of the screen, capped on very large displays; on slower machines the scene is drawn smaller and rebuilt by temporal anti-aliasing. A quality picked by hand keeps its details and only draws fewer pixels when the card falls behind. Motion blur grows with speed. It is on from Medium graphics up, off when the system asks for reduced motion, and can be switched in Settings.

If the game runs slowly, open Settings: it names the graphics card in use and the frame rate. Laptops with two graphics chips often give the browser the weak one. On Windows, go to Settings, System, Display, Graphics, add your browser and choose High performance.

Trees, houses, walls, lift towers, rocks and the finish arch are solid. Bare rock in the snow takes your balance. If you lose the piste, an arrow at the top of the screen points the way back.

## Controls

| Action | Keyboard | Mouse | Xbox | PlayStation |
| --- | --- | --- | --- | --- |
| Lean into a turn | A / D or ← / → | Move left or right | Left stick | Left stick |
| Tuck, or push off with the poles when slow | W or ↑ | | RT | R2 |
| Snowplough when slow, hockey stop when fast | S or ↓ | | LT | L2 |
| Load the legs, release to jump | Space | Left button | A | ✕ |
| Spin and flip: load, lean, release at the lip | A / D and W / S | Move while holding the left button | Left stick | Left stick |
| Grabs | Q / E / F | | X / B / Y | □ / ○ / △ |
| Look around | J / L | Hold the right button | Right stick | Right stick |
| Look back | V | | LB | L1 |
| Change camera | C | Middle button | View | Create |
| Pause | Esc | | Menu | Options |
| Restart | R | | From the pause menu | From the pause menu |

The mouse takes over steering as soon as it is moved, and A or D takes it back. The lean stays where the mouse leaves it, shown by the marker at the bottom of the screen. Mouse speed is in Settings, where mouse steering can also be turned off. Phones get an on-screen stick and buttons.

## Events

- **Free ride:** the whole mountain, with things in the way: straw bales that burst, trees brought down by the wind, beams to duck under (hold the tuck) or clear, ice, timber galleries, a roof to jump from. Tricks, speed, near misses and obstacles score, and chaining them builds a combo.
- **Avalanche:** the slope above the hut lets go while you wait for the start. The same obstacles are in the way, the snow is behind you, and the clock shows how far. It gathers speed on its way down and spreads out ahead of itself on both sides, so stay near the middle of the run. Whoever is still in front of it at the village has got away; otherwise the metres count.
- **Downhill:** thirteen wide gates over 3.9 km. A clean tuck passes 150 km/h.
- **Giant slalom:** forty-four gates on the upper mountain. Each missed gate costs two seconds.

Every event runs on each of the three lines, at dawn, noon, golden hour or in a storm. Any run can be watched again from several cameras. Cameras are chase, drone, helmet and broadcast.

## 8000 m peaks and the Alps

**8000 m peaks and the Alps** on the title screen opens twenty real mountains: all fourteen eight-thousanders, and Mont Blanc, Monte Rosa, the Matterhorn, the Jungfrau, the Eiger and the Grossglockner. You start on the summit and follow a route that is climbed or skied there: the South Col route on Everest from the summit to base camp, the Bottleneck, the Shoulder and the south face on K2, the Diamir face on Nanga Parbat. The runs are 2.5 to 11 km long. The altitude on screen is the true one, and the air is as thin as it is up there.

What is measured:

- **Shape, everywhere:** Copernicus GLO-30, one height every 30 m, for each mountain and the ranges around it; summits and saddles are put back to their surveyed heights.
- **Shape, close up, on Mont Blanc, Monte Rosa, the Matterhorn, the Jungfrau and the Eiger:** the ground scanned from the air at 2 m (swissALTI3D, LiDAR HD), used at 4 m. The crevasses on these five are the ones in the scan. They stand where they were on the day of the flight; the way goes round those that lay open across it. Where the scan ends, at the Italian border, the 30 m heights take over.
- **Ground:** where there is rock, snow and blue ice, the colour of the rock, and the larger crevasses, read from Sentinel-2 satellite pictures of one clear day (10 m a pixel). The light and shade in the same pictures adds ribs, runnels and ice cliffs that the elevation model misses.
- **Line:** `tools/routes.py`, from climbing routes, summits, saddles and camps mapped in OpenStreetMap, and from the pictures. Between those points the line is approximate. On the summit ridges of Everest, Makalu, Manaslu, Broad Peak and Shishapangma it is moved, by up to 41 m, onto the crest in the elevation data.

What the game makes up: on the five scanned mountains, the shape of the snow underfoot and what is finer than about 4 m; on the others, everything finer than about 10 m: blocks and ledges, the walls of the couloirs, how narrow a famous ridge or gully is, most crevasses. On all of them the ropes, boot tracks and tents. Named places (`src/mountains.js`) stand at the altitudes that climbing and ski-descent accounts give. Where the measured ground has a hump or a wall on the line that comes from its 30 m grid, the line is eased by a few metres. It is a game, not a guide: do not use it to plan a tour.

Slopes are steeper than any piste. Brake early, side-slip, and turn where it is wide: skis hold on 50 degrees of snow and much less on ice. Crevasses across the line can be jumped or passed on the snow bridge. Rock does not make you fall here. Free ride only, alone for now, and not in the single-file version.

`tools/sources.py` downloads the open data, `tools/peaks.py` builds the mountains from it, `tools/portraits.py` renders the pictures of the menu in Blender and `tools/camp.py` the tents.

## World leaderboard

*World leaderboard* on the title screen shows the first hundred of every event on every line, and of each of the twenty mountains. After a run the results tell you where it would put you. Nothing is sent until you choose *Join*; from then on every run you finish alone counts, with your best result on each board. Others see your name, the colour of your suit, your result and your top speed. *Take my results down* removes all of it. Runs with friends are not on it, nor are runs from before you had this version.

How it works, and its limits:

- `server/scores.js` holds the rules, `api/scores.js` connects it to a private file in Vercel Blob. A few seconds into a run the game fetches a signed ticket; a result is taken only if at least as much real time has passed as the run is said to have lasted, and only if the numbers are possible on that course. The game runs in the player's browser and its source is open, so this stops made-up numbers, not a determined cheat.
- The free plan of Vercel Blob allows 2,000 writes a month. The server spends at most about 1,650 in any thirty days. When it has to save, new results are shown at once and written together a little later.
- Names are tidied and the worst words are refused (`server/names.js`). To hide a rider, put the id of the row into `server/hidden.js`.
- Of an address it only counts requests, in memory, to stop floods. Nothing about it is stored.
- On your own computer, `tools/serve.mjs` keeps a leaderboard of its own in `.scores.json`. Without a server, and in the single-file version, the game has none.

`node --test server/scores.test.js` checks the rules.

## Riding with friends

Choose *Ride with friends*, open a room and send the link. Whoever opens it stands next to you at the start hut; up to five can ride together. With a code instead of the link, use *Join by code*, which also works from a controller.

- **The host** (whoever has been in the room longest) picks the event, the line and the light, and starts for everybody. All countdowns end at the same moment. If the host leaves, the next one takes over.
- **Free ride:** the points of the team add up. There are extra points for riding side by side and for landing a trick while a friend is in the air too.
- **Downhill and giant slalom:** a gate counts as soon as anybody takes it. The time stops when the last one is down, plus two seconds for each gate that nobody took. Team bests are kept separately for each number of riders.
- **Avalanche:** it hunts whoever is last. If all of you get away, the time of the slowest counts, otherwise how far the team came on average.
- **On the snow:** friends are solid. Lean on each other and you both get pushed, run into somebody fast and you fall. Close behind another skier the air drags less.
- **Down or caught:** ride along with whoever is still on the way. Switch between friends and cameras; the results come when everybody is down.
- **Late or lost:** join a run that has already started, and in free ride use *Drop in beside* in the pause menu to get back to a friend. Pausing only stops you.

Each game simulates its own skier. Where he is goes to the others about twenty times a second, and they run the same physics in between, so a friend's turns, jumps and falls are real there too. The players connect to each other directly (WebRTC), as in most peer-to-peer games, which means that their devices exchange network addresses. Where a direct connection is not possible, the messages go through the server. The server only introduces the players of a room to each other and stores nothing but the room for as long as somebody is in it.

## Physics

The skier is stepped 240 times a second.

- **Edges:** the turn radius comes from the ski's sidecut and how far it is tipped, so more lean carves a tighter arc. Ask for more grip than the snow has and the skis skid.
- **Balance:** lean is set by speed and turn radius, the same way it is for a real skier.
- **Drag:** air resistance depends on stance. Powder, groomed snow and ice each have their own friction and grip.
- **Tuck:** less air to push, less snow to push aside, flatter skis, and on top of that a pull down the slope that is stronger than the real thing, so that it can be felt within a second. The bar under the speed fills while the tuck is held.
- **Air:** spin is set at take-off and nothing adds to it in flight. Tucking or grabbing speeds the rotation up and opening out slows it down.
- **Deep snow:** off the piste the skis sink, slow down and cut a trench with raised rims that stays in the snow.
- **Landings:** the legs absorb what they can. Land too hard, too crooked or too far over and the skier falls as a ragdoll.

The one helping hand is *Landing assist*, which gently lines the skis up with the direction of travel. It can be turned off in Settings.

## Layout

| Path | What |
| --- | --- |
| `src/` | Game code, plain ES modules with no build step |
| `src/dawn.js` | The loading screen: day breaks on the mountain as the game arrives |
| `src/village.js`, `src/kit.js`, `src/life.js` | The village: where its houses stand, how they are drawn in few passes, smoke, lights and people |
| `src/obstacles.js`, `src/solid.js` | What stands in the way, and everything a skier can run into |
| `src/slab.js` | The avalanche: how it moves and how its cloud is built |
| `src/reel.js` | The film behind the title: a rider in the village and the drone that follows him |
| `src/net.js`, `src/coop.js` | Connection between players; friends, team runs and results |
| `server/rooms.js`, `api/ws.js` | The co-op server: rooms and message passing over WebSocket, run as a Vercel Function |
| `assets/` | Packed skier, trees, terrain and textures |
| `tools/` | Blender and numpy scripts that generate everything in `assets/` |
| `tools/village.py`, `tools/things.py`, `tools/trim.py` | Blender: the houses, the obstacles and the painted sheet of wood, stone and tiles they share |
| `tools/dawn/` | Renders the pictures of the loading screen: the far range at first light and the skier on the ridge |
| `tools/ski.py` | The skis: shape, binding and print |
| `tools/fit.py` | Last touches to the clothes: no cloth running through itself, trousers stay under the jacket |
| `tools/pack.mjs` | Packs the skier and adds coarser versions of him for the distance |
| `tools/shade.py` | Lifts the baked shade of the jacket where its folds open up when he moves (`tools/poses.json`: poses taken from the running game) |
| `tools/serve.mjs` | Serves the game and the co-op server locally |
| `tools/single.mjs` | Builds `verglas-offline.html` (needs esbuild) |
| `tools/web.mjs` | Copies the game for hosts that will not serve `.bin` or `.glb` files |
| `build/stamp.mjs` | Run by Vercel at each deployment: puts content hashes on asset addresses so browsers can keep them |
| `vendor/` | three.js |

The models ship gzipped. After rebuilding one: `gzip -9 -n -c skier.glb > assets/skier.glb.bin`.

## Credits

The real mountains are built from open data:

- Elevation: Copernicus DEM GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme take no responsibility for how it is used here.
- Elevation of Monte Rosa, the Matterhorn, the Jungfrau and the Eiger, close up: swissALTI3D, source: [Federal Office of Topography swisstopo](https://www.swisstopo.admin.ch/en/free-geodata-ogd), the latest flight over each square kilometre, fetched in December 2026 and averaged onto 4 m.
- Elevation of Mont Blanc, close up: [LiDAR HD](https://www.data.gouv.fr/datasets/mnt-lidar-hd) terrain model, source: IGN, fetched in December 2026 and averaged onto 4 m, [Licence Ouverte 2.0](https://www.data.gouv.fr/pages/legal/licences/etalab-2.0).
- Ground: contains modified Copernicus Sentinel data 2021-2025, from the Sentinel-2 archive of Element 84 on AWS.
- Routes and places: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License, by way of [Overture Maps](https://overturemaps.org).

Everything else:

- [three.js](https://threejs.org), MIT licence
- Human body: MakeHuman / MPFB base mesh and morph targets, CC0
- Barlow and Barlow Condensed typefaces, SIL Open Font License (`assets/fonts/OFL.txt`)
- The outfit, skis, trees, rocks, mountain, textures, sound and music are generated by the code in this repository
