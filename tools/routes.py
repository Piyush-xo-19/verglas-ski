"""The way down each mountain, in metres east and north of the reference point of tools/peaks.py.
Points were read from OpenStreetMap (peaks, saddles, mapped climbing routes) and from Sentinel-2 pictures laid over the elevation model.
'osm' takes over a mapped path between two places; between plain points the line looks for the snow and the fall line by itself."""
O = lambda a, b: ('osm', a, b)
ROUTES = {
    # South Col route: summit, South Summit, Balcony, South Col, Geneva Spur, Lhotse Face, Western Cwm, Khumbu Icefall, base camp
    'everest': [(20, -5), O((20, -5), (-6620, 1500))],
    # as skied in 2018: Bottleneck, Shoulder, Cesen spur, Messner's traverse, Polish line on the south face
    'k2': [(-200, 80), (-20, -140), (110, -400), (330, -690), (300, -960), (140, -1240), (-60, -1560), (-150, -1950), (-340, -2480), (-250, -2980), (60, -3500)],
    # Yalung face: Gangway, Great Shelf, the two icefalls
    'kangchenjunga': [(0, 50), (-250, -120), (-520, -400), (-760, -820), (-960, -1300), (-1550, -1350), (-2100, -1620), (-2600, -2100), (-2950, -2520), (-3150, -3000), (-3250, -3350), (-3440, -3660)],
    # Lhotse couloir, then the Lhotse Face and the Cwm to Camp 2
    'lhotse': [(-70, 30), (-330, 190), (-700, 440), (-950, 590), O((-950, 590), (-3050, 2030))],
    # north side of the summit, Makalu La, west slopes
    'makalu': [(-40, 180), (150, 300), (0, 620), (-300, 1050), (-700, 1520), (-1000, 2080), (-1080, 2350), (-1500, 2300), (-1950, 2430), (-2450, 2600), (-3100, 2350), (-3950, 1650), (-4300, 1150)],
    # north-west side
    'cho-oyu': [(-120, 270), (-420, 420), (-760, 720), (-920, 1150), (-1180, 1520), (-1330, 1900), (-1500, 2480), (-2100, 2700), (-3000, 2850), (-3900, 2950), (-4700, 2650)],
    # north-east ridge, North-East Col, glacier past the Eiger rock
    'dhaulagiri': [(200, -80), (600, 100), (980, 260), (1350, 540), (1650, 660), (2200, 900), (2850, 1080), (3600, 1450), (3550, 2150), (3100, 2900), (2500, 3600), (2100, 4200), (1650, 4750), (1400, 5250)],
    # north face, Dutch rib
    'annapurna': [(-50, -30), (280, 400), (480, 980), (600, 1380), (680, 1900), (650, 2450), O((650, 2450), (960, 5000))],
    # north-east face
    'manaslu': [(0, 40), (-110, 240), (-260, 420), (-560, 1020), (-760, 1700), (-820, 2520), (-300, 3120), (300, 3480), (900, 3750), (1500, 4150), (2300, 4300), (3300, 4550), (3950, 4750)],
    # Diamir face: Bazhin basin, Kinshofer
    'nanga-parbat': [(20, 120), (-300, 480), (-720, 980), (-1200, 1450), (-1750, 1880), (-2350, 2150), (-2900, 2250), (-3450, 2150), (-4300, 2050), (-5500, 2050)],
    # Gasherbrum La and the South Gasherbrum icefall
    'gasherbrum-1': [(100, 40), (-180, 330), (-420, 800), (-560, 1200), (-760, 1550), (-1200, 1880), (-1750, 1480), (-2250, 1130), O((-2250, 1130), (-3300, -2600))],
    # the mapped way from the col to the glacier
    'broad-peak': [(50, 150), (20, 350), (-20, 550), O((-20, 550), (-4050, -620))],
    # south-west ridge and the icefall
    'gasherbrum-2': [(0, -50), (300, -200), (230, -470), (-50, -780), (0, -1200), (50, -1700), (0, -2200), (-120, -2850), O((-300, -3050), (650, -6050))],
    # the ridge from the main summit, then across under the Central Summit and down the north side
    'shishapangma': [(230, -50), (90, 70), (30, 210), (60, 400), (60, 700), (150, 1050), (420, 1450), (800, 1800), (1200, 2400), (2050, 2650), (3000, 3300), (3450, 4300)],
    # Bosses ridge, Grand Plateau, Grands Mulets, La Jonction
    'mont-blanc': [(0, 0), O((0, 0), (-1000, 750)), O((-1150, 950), (-250, 3700)), O((-250, 3700), (650, 5480))],
    # west ridge, Sattel, Monte Rosa glacier, hut
    'monte-rosa': [(0, -20), O((0, -20), (-3850, 2050))],
    # east face, beside the Hoernli ridge
    'matterhorn': [(10, 10), (190, 190), (420, 230), (780, 230), (1150, 220), (1500, 60), (1950, 330), (2380, 680), (3000, 950), (3600, 1010), (4000, 1200)],
    # Rottal saddle, Jungfraufirn
    'jungfrau': [(-10, 0), (130, -270), (270, -430), (1350, -650), (2000, -650), (2800, -1300), (3800, -2600)],
    # west flank
    'eiger': [(10, 0), (-380, -60), (-760, -180), (-1080, -60), (-1350, -120), (-1650, -170), (-2100, -300), (-2750, -230)],
    # normal route, Koednitz glacier
    'grossglockner': [(0, 0), O((0, 0), (500, -480)), (260, -640), (-150, -750), (-420, -950), (-550, -1500), (-640, -2000), (-450, -2700)],
}
# the clear day whose satellite picture is used (in the Alps one in spring, when they are skied)
DAY = {'everest': '2025-11-17', 'k2': '2025-07-05', 'kangchenjunga': '2022-11-25', 'lhotse': '2025-11-17', 'makalu': '2023-11-13', 'cho-oyu': '2025-10-25', 'dhaulagiri': '2025-10-26', 'manaslu': '2025-10-26', 'nanga-parbat': '2023-06-09',
    'annapurna': '2025-10-26', 'gasherbrum-1': '2025-07-05', 'broad-peak': '2025-06-20', 'gasherbrum-2': '2025-07-05', 'shishapangma': '2022-10-17',
    'mont-blanc': '2022-04-14', 'monte-rosa': '2025-04-05', 'matterhorn': '2022-04-14', 'jungfrau': '2021-04-01', 'eiger': '2021-04-01', 'grossglockner': '2025-04-04'}
# where a run ends, metres from the top: beyond this the glacier lies almost flat, or the snow gives out, and one would walk
# where the way keeps to the very crest, from height to height: a mapped line and the elevation data lie up to some 60 m apart, and beside a ridge that is another place altogether
CREST = {'everest': (8848, 8455), 'makalu': (8485, 8390), 'manaslu': (8163, 8075), 'broad-peak': (8051, 8015), 'shishapangma': (8027, 7920)}
LEN = {'everest': 11300, 'makalu': 4700, 'cho-oyu': 5900, 'manaslu': 7450, 'nanga-parbat': 6300, 'annapurna': 4640, 'gasherbrum-1': 3950, 'gasherbrum-2': 2560, 'broad-peak': 4500, 'shishapangma': 4300, 'mont-blanc': 7600, 'matterhorn': 2500, 'jungfrau': 4350, 'grossglockner': 3560}
