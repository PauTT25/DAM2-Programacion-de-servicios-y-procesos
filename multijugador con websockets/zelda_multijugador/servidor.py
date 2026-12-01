import asyncio
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import random
from pathlib import Path
import threading
import uuid
import webbrowser
import websockets

HOST = '0.0.0.0'
HTTP_PORT = 8000
WEBSOCKET_PORT = 8765
WORLD = [
'########################',
'#....T.............T...#',
'#..TTT.....~~~~...TT...#',
'#..........~~~~........#',
'#.....####.............#',
'#.....#..#......TT.....#',
'#.....#..#.............#',
'#.....####.....~~~~....#',
'#..............~~~~....#',
'#..TT..................#',
'#...........TT.........#',
'#....~~~~..............#',
'#....~~~~.......TT.....#',
'#......................#',
'#.......TT.............#',
'#......................#',
'########################',
]
players = {}
connections = {}
chat_times = {}
player_relics = {}
run_started_at = {}
run_times = {}
finished_players = set()
last_relic_move = {}
last_dash_at = {}
COLORS = ['#f97373', '#60a5fa', '#fbbf24', '#c084fc', '#34d399', '#fb923c']
FLOOR_CELLS = [(x + .5, y + .5) for y, row in enumerate(WORLD) for x, tile in enumerate(row) if tile == '.']
FLOOR_CELL_SET = set(FLOOR_CELLS)
RELIC_COUNT = 8
RELIC_MOVE_INTERVAL = 0.8
DASH_COOLDOWN = 3.0

def valid(x, y):
    tx, ty = int(x), int(y)
    return 0 <= ty < len(WORLD) and 0 <= tx < len(WORLD[0]) and WORLD[ty][tx] == '.'

def spawn():
    cells = [(x + .5, y + .5) for y, row in enumerate(WORLD) for x, tile in enumerate(row) if tile == '.']
    return random.choice(cells)

async def broadcast():
    if not connections:
        return
    now = asyncio.get_running_loop().time()

    async def send_state(pid, ws):
        state_players = []
        for player_id, player in players.items():
            state_player = {
                key: value for key, value in player.items()
                if key not in ('started_at', 'finished_at')
            }
            if player_id in finished_players:
                state_player['time_ms'] = run_times[player_id]
            else:
                state_player['time_ms'] = int((now - run_started_at[player_id]) * 1000)
            state_player['finished'] = player_id in finished_players
            state_players.append(state_player)
        data = json.dumps({
            'type': 'state',
            'players': state_players,
            'relics': player_relics[pid],
        }, ensure_ascii=False)
        await ws.send(data)

    await asyncio.gather(
        *(send_state(pid, ws) for pid, ws in list(connections.items())),
        return_exceptions=True,
    )

def move_relics(pid):
    occupied = {(relic['x'], relic['y']) for relic in player_relics[pid]}
    moved = False
    for relic in player_relics[pid]:
        current = (relic['x'], relic['y'])
        occupied.discard(current)
        x, y = int(relic['x']), int(relic['y'])
        candidates = [
            (x + dx + .5, y + dy + .5)
            for dx, dy in ((0, -1), (1, 0), (0, 1), (-1, 0))
            if (x + dx + .5, y + dy + .5) in FLOOR_CELL_SET
            and (x + dx + .5, y + dy + .5) not in occupied
        ]
        if candidates:
            relic['x'], relic['y'] = random.choice(candidates)
            moved = True
        occupied.add((relic['x'], relic['y']))
    return moved

def move_player(pid, direction, distance):
    player = players[pid]
    dx, dy = {'up': (0, -1), 'down': (0, 1), 'left': (-1, 0), 'right': (1, 0)}[direction]
    steps = max(1, round(distance / .13))
    for _ in range(steps):
        nx, ny = player['x'] + dx * .13, player['y'] + dy * .13
        if not valid(nx, player['y']) or not valid(player['x'], ny):
            break
        player['x'], player['y'] = nx, ny
    player['direction'] = direction
    collected = [
        relic for relic in player_relics[pid]
        if (player['x'] - relic['x']) ** 2 + (player['y'] - relic['y']) ** 2 < 0.36
    ]
    if collected:
        player['score'] += len(collected)
        relic_ids = {relic['id'] for relic in collected}
        player_relics[pid][:] = [
            relic for relic in player_relics[pid] if relic['id'] not in relic_ids
        ]
        if not player_relics[pid]:
            run_times[pid] = int((asyncio.get_running_loop().time() - run_started_at[pid]) * 1000)
            finished_players.add(pid)

async def game_loop():
    while True:
        await asyncio.sleep(.2)
        now = asyncio.get_running_loop().time()
        moved = False
        for pid in list(players):
            if pid in finished_players or now - run_started_at[pid] < 12:
                continue
            if now - last_relic_move[pid] >= RELIC_MOVE_INTERVAL:
                moved = move_relics(pid) or moved
                last_relic_move[pid] = now
        if moved:
            await broadcast()

async def broadcast_chat(message):
    data = json.dumps({'type': 'chat', 'message': message}, ensure_ascii=False)
    await asyncio.gather(*(ws.send(data) for ws in list(connections.values())), return_exceptions=True)

async def handler(ws):
    pid = uuid.uuid4().hex[:8]
    x, y = spawn()
    players[pid] = {'id': pid, 'name': 'Aventurero', 'x': x, 'y': y, 'color': random.choice(COLORS), 'direction': 'down', 'score': 0}
    connections[pid] = ws
    chat_times[pid] = 0
    player_relics[pid] = [
        {'id': str(i), 'x': cell_x, 'y': cell_y}
        for i, (cell_x, cell_y) in enumerate(random.sample(FLOOR_CELLS, RELIC_COUNT))
    ]
    run_started_at[pid] = asyncio.get_running_loop().time()
    last_relic_move[pid] = run_started_at[pid]
    last_dash_at[pid] = float('-inf')
    try:
        await ws.send(json.dumps({'type': 'welcome', 'id': pid, 'map': WORLD, 'relics': player_relics[pid]}))
        await broadcast()
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except (ValueError, TypeError):
                continue
            if not isinstance(msg, dict):
                continue
            p = players[pid]
            if msg.get('type') == 'name':
                p['name'] = str(msg.get('name', 'Aventurero')).strip()[:18] or 'Aventurero'
                await broadcast()
            elif msg.get('type') == 'chat':
                text = str(msg.get('text', '')).strip()[:240]
                now = asyncio.get_running_loop().time()
                if not text:
                    continue
                if now - chat_times[pid] < 0.6:
                    await ws.send(json.dumps({
                        'type': 'chat_error',
                        'message': 'Espera un instante antes de enviar otro mensaje.',
                    }, ensure_ascii=False))
                    continue
                chat_times[pid] = now
                await broadcast_chat({
                    'id': uuid.uuid4().hex[:8],
                    'name': p['name'],
                    'color': p['color'],
                    'text': text,
                })
            elif msg.get('type') == 'restart':
                player_relics[pid] = [
                    {'id': str(i), 'x': cell_x, 'y': cell_y}
                    for i, (cell_x, cell_y) in enumerate(random.sample(FLOOR_CELLS, RELIC_COUNT))
                ]
                p['score'] = 0
                run_started_at[pid] = asyncio.get_running_loop().time()
                last_relic_move[pid] = run_started_at[pid]
                last_dash_at[pid] = float('-inf')
                run_times.pop(pid, None)
                finished_players.discard(pid)
                await broadcast()
            elif msg.get('type') == 'move':
                direction = msg.get('direction')
                if direction not in ('up', 'down', 'left', 'right'):
                    continue
                if pid in finished_players:
                    continue
                move_player(pid, direction, .13)
                await broadcast()
            elif msg.get('type') == 'dash':
                if pid in finished_players:
                    continue
                now = asyncio.get_running_loop().time()
                if now - last_dash_at[pid] < DASH_COOLDOWN:
                    continue
                last_dash_at[pid] = now
                move_player(pid, p['direction'], .65)
                await broadcast()
    except websockets.ConnectionClosed:
        pass
    finally:
        connections.pop(pid, None)
        players.pop(pid, None)
        chat_times.pop(pid, None)
        player_relics.pop(pid, None)
        run_started_at.pop(pid, None)
        last_relic_move.pop(pid, None)
        last_dash_at.pop(pid, None)
        run_times.pop(pid, None)
        finished_players.discard(pid)
        await broadcast()

def start_http_server():
    class GamePageHandler(SimpleHTTPRequestHandler):
        def do_GET(self):
            requested_path = self.path.partition('?')[0]
            if requested_path not in ('/', '/index.html'):
                self.send_error(404)
                return
            self.path = '/index.html'
            super().do_GET()

        def do_HEAD(self):
            requested_path = self.path.partition('?')[0]
            if requested_path not in ('/', '/index.html'):
                self.send_error(404)
                return
            self.path = '/index.html'
            super().do_HEAD()

    handler = partial(
        GamePageHandler,
        directory=str(Path(__file__).resolve().parent),
    )
    server = ThreadingHTTPServer((HOST, HTTP_PORT), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server

async def main(open_browser=False):
    http_server = start_http_server()
    try:
        async with websockets.serve(handler, HOST, WEBSOCKET_PORT, max_size=2048):
            ticker = asyncio.create_task(game_loop())
            print(f'Página web: http://localhost:{HTTP_PORT}')
            print(f'WebSocket: ws://{HOST}:{WEBSOCKET_PORT}')
            if open_browser:
                webbrowser.open(f'http://localhost:{HTTP_PORT}')
            try:
                await asyncio.Future()
            finally:
                ticker.cancel()
                try:
                    await ticker
                except asyncio.CancelledError:
                    pass
    finally:
        http_server.shutdown()
        http_server.server_close()

if __name__ == '__main__':
    import argparse

    parser = argparse.ArgumentParser(description='Servidor multijugador Aventureros del bosque')
    parser.add_argument('--open', action='store_true', help='abrir el juego en el navegador')
    args = parser.parse_args()
    asyncio.run(main(open_browser=args.open))
